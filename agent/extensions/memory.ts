/**
 * Memory extension — durable cross-session project memory for pi.
 *
 * Capture: compaction summaries already produced by pi (no extra LLM cost) + explicit memory_write.
 * Store:   append-only JSONL at ~/.pi/agent/memory/store.jsonl (gitignored, greppable).
 * Inject:  short dated digest into the system prompt once per session (stable → prompt-cache friendly).
 * Query:   memory_search tool, lexical + recency ranking (no embeddings, no index to go stale).
 *
 * Commands: /memory [query]  /memory seed
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const MEMORY_DIR = join(homedir(), ".pi", "agent", "memory");
const STORE_PATH = join(MEMORY_DIR, "store.jsonl");
const SESSIONS_DIR = join(homedir(), ".pi", "agent", "sessions");

const DIGEST_MAX_RECORDS = 8;
const DIGEST_MAX_CHARS = 2000;
const MAX_TEXT = 1200;

type Kind = "summary" | "trace" | "decision" | "fact" | "gotcha";

interface MemoryRecord {
  /** Dedupe key: "<sessionId>:<entryId>" for captured summaries, else generated. */
  key: string;
  ts: string;
  kind: Kind;
  /** Project directory the memory belongs to; null = global. */
  cwd: string | null;
  text: string;
}

// ---------------------------------------------------------------- store

function ensureDir() {
  if (!existsSync(MEMORY_DIR)) mkdirSync(MEMORY_DIR, { recursive: true });
}

function loadStore(): MemoryRecord[] {
  if (!existsSync(STORE_PATH)) return [];
  const records: MemoryRecord[] = [];
  for (const line of readFileSync(STORE_PATH, "utf-8").split("\n")) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line) as MemoryRecord);
    } catch {
      // ignore a torn trailing line
    }
  }
  return records;
}

function appendRecords(records: MemoryRecord[]) {
  if (records.length === 0) return;
  ensureDir();
  appendFileSync(STORE_PATH, records.map((r) => JSON.stringify(r) + "\n").join(""));
}

function newKey(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function clip(text: string, max = MAX_TEXT): string {
  const flat = text.replace(/\s+\n/g, "\n").trim();
  return flat.length <= max ? flat : flat.slice(0, max - 1).trimEnd() + "…";
}

// ---------------------------------------------------------------- ranking

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "then", "than", "into", "from", "when", "what",
  "which", "were", "was", "are", "but", "not", "you", "your", "add", "added", "use", "used",
  "using", "file", "files", "code", "also", "have", "has", "its", "out", "can", "should",
]);

function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const raw of text.toLowerCase().split(/[^a-z0-9_.\-/]+/)) {
    const t = raw.replace(/^[.\-/]+|[.\-/]+$/g, "");
    if (t.length > 2 && !STOP.has(t)) out.add(t);
  }
  return out;
}

function score(record: MemoryRecord, query: Set<string>): number {
  if (query.size === 0) return 0;
  const rec = tokens(record.text);
  let hits = 0;
  for (const t of query) if (rec.has(t)) hits++;
  return hits;
}

function recency(record: MemoryRecord): number {
  return Date.parse(record.ts) || 0;
}

function rank(records: MemoryRecord[], queryText: string, cwd: string | null, limit: number): MemoryRecord[] {
  const query = tokens(queryText);
  const scored = records.map((record) => ({
    record,
    hits: score(record, query),
    local: cwd !== null && record.cwd === cwd,
  }));
  const usable = query.size === 0 ? scored : scored.filter((s) => s.hits > 0);
  usable.sort((a, b) => b.hits - a.hits || Number(b.local) - Number(a.local) || recency(b.record) - recency(a.record));
  return usable.slice(0, limit).map((s) => s.record);
}

function day(ts: string): string {
  return ts.slice(0, 10);
}

function projectLabel(cwd: string | null): string {
  return cwd === null ? "global" : basename(cwd);
}

// ---------------------------------------------------------------- digest

function buildDigest(records: MemoryRecord[], cwd: string): string {
  const relevant = records.filter((r) => r.cwd === null || r.cwd === cwd);
  if (relevant.length === 0) return "";
  relevant.sort((a, b) => recency(b) - recency(a));

  const lines: string[] = ["Memory from earlier sessions (dated; verify against the repo before relying on it)."];
  let used = lines[0].length;
  let count = 0;
  for (const record of relevant) {
    if (count >= DIGEST_MAX_RECORDS) break;
    const line = `- [${day(record.ts)}] ${record.kind}: ${clip(record.text, 200).replace(/\n/g, " ")}`;
    if (used + line.length > DIGEST_MAX_CHARS) break;
    lines.push(line);
    used += line.length + 1;
    count++;
  }
  return count === 0 ? "" : lines.join("\n");
}

// ---------------------------------------------------------------- session capture

interface BranchEntry {
  type?: string;
  id?: string;
  timestamp?: string;
  summary?: string;
  message?: any;
}

function textOf(message: any): string {
  const content = message?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block: any) => (block?.type === "text" && typeof block.text === "string" ? block.text : ""))
    .join(" ")
    .trim();
}

interface Trace {
  firstPrompt: string;
  userTurns: number;
  files: string[];
}

function readTrace(branch: readonly BranchEntry[]): Trace {
  const trace: Trace = { firstPrompt: "", userTurns: 0, files: [] };
  for (const entry of branch) {
    if (entry?.type !== "message" || !entry.message) continue;
    if (entry.message.role === "user") {
      trace.userTurns++;
      const text = textOf(entry.message);
      if (!trace.firstPrompt && text && !text.startsWith("<")) trace.firstPrompt = text.replace(/\s+/g, " ");
      continue;
    }
    if (entry.message.role !== "assistant") continue;
    for (const block of entry.message.content ?? []) {
      if (block?.type !== "toolCall") continue;
      const input = block.input ?? block.arguments ?? {};
      if (block.name !== "edit" && block.name !== "write") continue;
      const path = typeof input.path === "string" ? input.path : "";
      if (path && !trace.files.includes(path)) trace.files.push(path);
    }
  }
  return trace;
}

function captureFromBranch(branch: readonly BranchEntry[], sessionId: string, cwd: string, seen: Set<string>): MemoryRecord[] {
  const out: MemoryRecord[] = [];
  for (const entry of branch) {
    if (entry?.type !== "compaction" || !entry.summary || !entry.id) continue;
    const key = `${sessionId}:${entry.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, ts: entry.timestamp ?? new Date().toISOString(), kind: "summary", cwd, text: clip(entry.summary) });
  }
  return out;
}

/**
 * Cheap session trace used when a session never compacted (the common case):
 * first ask + files touched. No model call, one line in the store.
 */
function traceRecord(branch: readonly BranchEntry[], sessionId: string, cwd: string, seen: Set<string>): MemoryRecord[] {
  const key = `${sessionId}:trace`;
  if (seen.has(key)) return [];
  const trace = readTrace(branch);
  if (trace.userTurns < 2 || !trace.firstPrompt) return [];
  seen.add(key);
  const files = trace.files.slice(0, 8).map((path) => basename(path));
  const text = `${clip(trace.firstPrompt, 180)}${files.length > 0 ? ` | touched: ${files.join(", ")}` : ""}`;
  return [{ key, ts: new Date().toISOString(), kind: "trace", cwd, text }];
}

function walkJsonl(dir: string): string[] {
  const files: string[] = [];
  if (!existsSync(dir)) return files;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkJsonl(path));
    else if (entry.name.endsWith(".jsonl")) files.push(path);
  }
  return files;
}

/** Mine every stored session for compaction summaries. Returns how many records were added. */
function seedFromSessions(): number {
  const seen = new Set(loadStore().map((r) => r.key));
  const add: MemoryRecord[] = [];
  for (const file of walkJsonl(SESSIONS_DIR)) {
    let cwd = "";
    let sessionId = "";
    for (const line of readFileSync(file, "utf-8").split("\n")) {
      if (!line.trim()) continue;
      let entry: BranchEntry & { cwd?: string };
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (entry.type === "session") {
        if (entry.cwd) cwd = entry.cwd;
        if (entry.id) sessionId = entry.id;
        continue;
      }
      if (!sessionId) sessionId = basename(file).replace(/\.jsonl$/, "");
      if (entry.type !== "compaction" || !entry.summary || !entry.id) continue;
      const key = `${sessionId}:${entry.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      add.push({ key, ts: entry.timestamp ?? new Date().toISOString(), kind: "summary", cwd: cwd || null, text: clip(entry.summary) });
    }
  }
  appendRecords(add);
  return add.length;
}

// ---------------------------------------------------------------- extension

export default function memoryExtension(pi: ExtensionAPI) {
  let records: MemoryRecord[] = [];
  let seen = new Set<string>();
  let digest = "";
  let sessionId = "";
  let cwd = "";

  function refresh(): void {
    digest = cwd ? buildDigest(records, cwd) : "";
  }

  function addRecords(next: MemoryRecord[]): void {
    if (next.length === 0) return;
    appendRecords(next);
    records.push(...next);
    for (const record of next) seen.add(record.key);
    refresh();
  }

  function capture(ctx: { sessionManager: { getBranch(): readonly any[]; getSessionId(): string } }, withTrace = false): void {
    const branch = ctx.sessionManager.getBranch();
    const id = ctx.sessionManager.getSessionId();
    const next = captureFromBranch(branch, id, cwd, seen);
    if (withTrace) next.push(...traceRecord(branch, id, cwd, seen));
    addRecords(next);
  }

  pi.on("session_start", async (_event, ctx) => {
    cwd = ctx.sessionManager.getCwd();
    sessionId = ctx.sessionManager.getSessionId();
    records = loadStore();
    seen = new Set(records.map((r) => r.key));
    capture(ctx);
    refresh();
  });

  // Auto-compaction can happen mid-session; capture as soon as the run settles.
  pi.on("agent_settled", async (_event, ctx) => {
    if (sessionId) capture(ctx);
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    if (sessionId) capture(ctx, true);
    records = [];
    seen = new Set();
    digest = "";
  });

  // Stable per session: recomputed only when memory changes, so the prompt prefix stays cacheable.
  pi.on("before_agent_start", (event) => {
    if (digest) event.systemPromptOptions.sections.memory = digest;
    else delete event.systemPromptOptions.sections.memory;
  });

  pi.registerTool({
    name: "memory_search",
    label: "Memory search",
    description:
      "Search durable memory captured from earlier sessions: past decisions, gotchas, facts, and compaction summaries. Use before re-deriving something that may already be known. Empty query returns most recent entries.",
    promptSnippet: "memory_search — search memory from earlier sessions",
    promptGuidelines: [
      "Search `memory_search` before asking the user to re-explain project history, prior decisions, or past failures.",
    ],
    parameters: Type.Object({
      query: Type.String({ description: "Keywords to look for. Empty string lists recent entries." }),
      limit: Type.Optional(Type.Number({ description: "Max results (default 5, max 20)" })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const limit = Math.min(Math.max(params.limit ?? 5, 1), 20);
      const current = records.length > 0 ? records : loadStore();
      const results = rank(current, params.query ?? "", ctx.sessionManager.getCwd(), limit);
      if (results.length === 0) {
        return { content: [{ type: "text", text: "No matching memory." }], details: undefined };
      }
      const text = results
        .map((r) => `[${day(r.ts)}] (${projectLabel(r.cwd)}) ${r.kind}: ${clip(r.text, 400)}`)
        .join("\n\n");
      return { content: [{ type: "text", text }], details: undefined };
    },
  });

  pi.registerTool({
    name: "memory_write",
    label: "Memory write",
    description:
      "Save a durable note that should survive this session: a decision and its rejected alternatives, a non-obvious fact about the project, or a gotcha that cost time. Keep it short and self-contained.",
    promptSnippet: "memory_write — save a durable decision/fact/gotcha",
    promptGuidelines: [
      "Call `memory_write` when a decision is settled, a non-obvious constraint is discovered, or a mistake should not be repeated.",
      "Prefer one short record per fact; include what was rejected and why.",
    ],
    parameters: Type.Object({
      text: Type.String({ description: "The memory, self-contained, 1-3 sentences." }),
      kind: Type.Optional(Type.String({ description: "decision | fact | gotcha (default decision)" })),
      scope: Type.Optional(Type.String({ description: "project (default) | global" })),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      const kind = (params.kind === "fact" || params.kind === "gotcha" ? params.kind : "decision") as Kind;
      const scope = params.scope === "global" ? null : ctx.sessionManager.getCwd();
      const record: MemoryRecord = {
        key: newKey("manual"),
        ts: new Date().toISOString(),
        kind,
        cwd: scope,
        text: clip(params.text),
      };
      if (!record.text) {
        return { content: [{ type: "text", text: "Empty memory ignored." }], details: undefined, isError: true };
      }
      addRecords([record]);
      return {
        content: [{ type: "text", text: `Saved ${kind} for ${projectLabel(scope)}: ${clip(record.text, 120)}` }],
        details: undefined,
      };
    },
  });

  pi.registerCommand("memory", {
    description: "Show, search, or seed cross-session memory",
    handler: async (args, ctx) => {
      const arg = (args ?? "").trim();
      const current = records.length > 0 ? records : loadStore();
      const localCwd = ctx.sessionManager.getCwd();

      if (arg === "seed") {
        const added = seedFromSessions();
        records = loadStore();
        seen = new Set(records.map((r) => r.key));
        refresh();
        ctx.ui.notify(`Seeded ${added} summaries. Total records: ${records.length}`, "info");
        return;
      }

      if (arg === "digest") {
        const output = digest || "(empty: no memory for this project yet)";
        if (ctx.hasUI) ctx.ui.notify(output, "info");
        else console.log(output);
        return;
      }

      const hits = arg
        ? rank(current, arg, localCwd, 10)
        : current
            .filter((r) => r.cwd === null || r.cwd === localCwd)
            .sort((a, b) => recency(b) - recency(a))
            .slice(0, 10);

      const lines = [
        `store: ${STORE_PATH}`,
        `records: ${current.length} (this project: ${current.filter((r) => r.cwd === localCwd).length})`,
        "",
        ...hits.map((r) => `[${day(r.ts)}] (${projectLabel(r.cwd)}) ${r.kind}: ${clip(r.text, 220)}`),
      ];
      const output = lines.join("\n");
      if (ctx.hasUI) ctx.ui.notify(output, "info");
      else console.log(output);
    },
  });
}

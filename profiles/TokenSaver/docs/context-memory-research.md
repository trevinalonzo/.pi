# Persistent Context / Memory for Sessions — Research & Plan

Status: research + recommendation. Date window: 2026.
Scope: keeping durable project context across pi sessions (and optionally across agents/tools).

**Implemented (Phase 0 + Phase 1):**
- `agent/extensions/memory.ts` — capture (compaction summaries + cheap session traces), JSONL store at `agent/memory/store.jsonl` (gitignored), dated digest injected at `before_agent_start`, tools `memory_search` / `memory_write`, commands `/memory`, `/memory seed`, `/memory digest`.
- `agent/skills/memory/SKILL.md` — ADR + PROGRESS.md conventions and when to search/write.
- Design choice: no SQLite, no embeddings. Lexical + recency ranking over a JSONL file. Session mining showed only **1 compaction entry** across 143 MB of sessions, so trace capture carries most of the value.
- Verified: extension loads, trace written on shutdown (2+ user turns), digest renders, `/memory` works in print mode.

---

## 1. What pi already gives you (unused capacity)

| Capability | Where | Memory relevance |
|---|---|---|
| Session JSONL tree, per-cwd | `~/.pi/agent/sessions/--<path>--/<ts>_<id>.jsonl` | Full transcript archive already on disk — 143 MB today. Zero-cost corpus. |
| Compaction summaries | `CompactionEntry` (see docs/compaction.md) | LLM-written, structured, iterative ("previous summary as context"). Free pre-digested memory. Currently thrown away at session end. |
| `context` / `context_with_system` hooks | extensions.md → "Choose an event by intent" | Filter / inject messages per provider request. |
| `before_agent_start` | same | Append prompt sections, add context before each run → digest injection point. |
| `session_start` / `session_shutdown` | same | Load digest / flush writes. |
| `turn_end`, `agent_before_settle` | same | Cheap incremental capture boundaries. |
| `pi.registerTool()` | extensions.md → Tools | Expose `memory_search` / `memory_write` to the model. |
| `pi.appendEntry()` | extensions.md → State | Durable non-context state inside the session. |
| MCP client | `~/.pi/agent/mcp.json` (already has blender) | Drop-in third-party memory servers. |
| Skills | `agent/skills/`, lazy-loaded | Memory *workflow*, near-zero token cost. |
| Packages | `pi install npm:...` | Distribute the whole thing. |

Takeaway: a memory layer is **~80% pi-native wiring**, not new infrastructure. Nothing needs a vector DB to start.

---

## 2. Landscape (what exists)

Three architectures, not ten:

1. **LLM-extracted fact stores** — mem0, Cognee. Write path runs an LLM to extract facts; retrieval is vector(+graph). Fast to adopt, but every ingest costs tokens and extraction quality becomes your failure mode.
2. **Temporal knowledge graphs** — Graphiti / Zep. Bi-temporal edges (`valid_at`/`invalid_at`) invalidate stale facts instead of accumulating them; retrieval is LLM-free. Cost: Neo4j/FalkorDB + extraction model. Heaviest.
3. **Plain-text + local index** — basic-memory (Markdown + wikilinks + SQLite index, AGPL-3.0), claude-mem (SQLite + FTS5 + optional Chroma, hook-driven auto-capture, now multi-agent but **not pi**), claude-mem-lite (single SQLite, FTS5+TF-IDF), Qdrant DIY.

Notes:
- All cross-vendor benchmarks (LOCOMO / LongMemEval / DMR) are vendor-published and mutually contested. Do not pick on benchmark numbers.
- Letta/MemGPT is an agent *runtime* that owns memory, not a shared store — wrong shape here.
- context rot (Chroma) + lost-in-the-middle: dumping more recalled text into the prompt measurably degrades reasoning. Volume is not the goal.

### Comparison

| Option | Stores | Retrieval | Backend | Pi fit | Weight | License |
|---|---|---|---|---|---|---|
| **Own extension (recommended)** | compaction summaries, decisions, session digests | FTS5 + grep + recency | SQLite/JSONL, local | native | ~500 LOC | yours |
| basic-memory | Markdown notes, wikilink graph | semantic + link traversal | files + SQLite | MCP drop-in | `uv tool install` | AGPL-3.0 |
| claude-mem | compressed observations of tool output | SQLite FTS5 + Chroma | SQLite + Chroma | **needs port** (hooks are CC-specific) | node + chroma | check |
| claude-mem-lite | episodes / decisions | FTS5 + TF-IDF | 1 SQLite file | MCP drop-in | very light | check |
| mem0 / OpenMemory | extracted facts | vector (+graph) | many / managed | MCP or API | medium | Apache-2 |
| Graphiti / Zep | entities+relations, bi-temporal | graph, no LLM at read | Neo4j/FalkorDB | MCP exists | heavy | Apache-2 (CE status: verify) |
| Qdrant MCP | chunks | dense+sparse hybrid | Qdrant binary | MCP drop-in | medium | Apache-2 |
| MCP "memory" reference server | key-value entities/relations | full-text-ish, weak | JSON file | MCP drop-in | trivial | MIT — **not recommended**, stale |

---

## 3. What actually works (evidence)

1. **Small, curated, git-tracked, lazily-loaded memory beats automated volume.** AGENTS.md/CLAUDE.md is the converged convention but has an always-on token cost and drift; task-success gains are inconsistent in independent evals.
2. **Append-only decision logs have the best signal-per-token** — the unique value is recording *rejected* options (ADR pattern).
3. **Handoff files work** (`PROGRESS.md` + git + tests as externalized state). Anthropic's long-running-agent guidance relies on this because compaction loses detail.
4. **Agentic grep beats a stale index at repo scale.** Cursor/Sourcegraph index for monorepos; Claude Code deliberately does not. Index staleness is the recurring bug.
5. **Memory stores earn their keep at corpus scale (many sessions, many repos), not single-repo scale.**
6. **Temporal validity is the one real graph innovation** — superseding facts, not accumulating them.

Failure modes to design against: stale memory asserted as fact, context bloat, duplicated truth (three copies of the same decision), write-path cost, and memory poisoning from stale tool output.

---

## 4. Recommendation

### Phase 0 — today, zero code (highest ROI)
- Keep `AGENTS.md` short and rule-shaped (already done).
- Add `docs/decisions/` append-only ADRs (dated files, include rejected options).
- Add `PROGRESS.md` handoff per active project, rewritten each session end.
- Skill `memory` that tells the agent when to read/write those three. Lazy-loaded → ~0 tokens until used.

### Phase 1 — own pi extension `memory` (the real answer)
Capture → store → retrieve, with **no LLM in the write path**:

```
on turn_end / session_shutdown   : append {session, cwd, summary?, tool-files, ts} → SQLite
on compaction (entry appended)   : reuse CompactionEntry summary as the session digest  ← the key trick
on before_agent_start            : inject ≤600-token digest (last N + FTS hits for the current prompt)
tool memory_search(query)        : SQLite FTS5 over summaries + decisions + file-touch index
tool memory_write(fact, scope)   : scope = global | project | session
```

Why this shape: pi already pays for high-quality summaries during compaction — capturing them is free. FTS5 over a few thousand summaries is instant and never goes stale in a way that misleads (recency + explicit dates mitigate). Skip embeddings until search quality provably fails.

Storage: `~/.pi/memory/memory.db` (gitignored) + optional per-project `docs/decisions/*.md` mirror so humans and `git diff` see it.

Guardrails: hard token cap on injection; every memory line carries a date + session id; decay old entries out of the digest; `memory_search` returns citations so the model can verify against the repo.

### Phase 2 — only if needed
- Cross-tool / phone / Obsidian-readable memory → add **basic-memory** over MCP (AGPL fine for personal use; blocker if redistributed).
- Cross-project semantic recall ("have I solved this before elsewhere?") → **mem0** via MCP, accept extraction cost.
- Facts that mutate over time (versions, ownership, infra) → **Graphiti**, only then.

### Do not
- Embed all session transcripts. Cost, staleness, and context rot with no proven gain.
- Put a large memory block in the system prompt permanently.
- Install the reference MCP `memory` server.

---

## 5. Implementation pointers

- Docs: `docs/extensions.md` (events: `session_start`, `before_agent_start`, `turn_end`, `context`, `session_shutdown`; `pi.registerTool`, `pi.appendEntry`), `docs/compaction.md` (CompactionEntry shape, hooks), `docs/session-format.md` (JSONL entry types for offline mining of the 143 MB backlog), `docs/mcp.md` (`pi mcp add`), `docs/skills.md`.
- Backlog mining: the existing session JSONL files are already a corpus — a one-off script over `~/.pi/agent/sessions/**` that extracts `CompactionEntry` summaries seeds the DB on day one.
- Ship as a pi package (`extensions/` + `skills/`) so it travels across machines with the `~/.pi` repo.

---

## 6. Unverified (flag before committing)

- Zep Community Edition deprecation status; Graphiti backend requirements.
- claude-mem storage details (SQLite+FTS5 confirmed; Chroma optional) and its license.
- mem0 star counts / benchmark figures quoted in 2026 blog posts (vendor-sourced).

Sources: github.com/basicmachines-co/basic-memory, github.com/thedotmack/claude-mem, github.com/sdsrss/claude-mem-lite, mem0.ai/blog/mem0-vs-zep, vectorize.io/articles/mem0-vs-zep, agents.md, adr.github.io, docs.cline.bot/prompting/cline-memory-bank, anthropic.com/engineering/effective-context-engineering-for-ai-agents, anthropic.com/engineering/effective-harnesses-for-long-running-agents, research.trychroma.com/context-rot.

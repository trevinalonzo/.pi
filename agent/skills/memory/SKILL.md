---
name: memory
description: Maintain durable project memory across sessions — search what earlier sessions learned, record decisions with their rejected alternatives, and keep a short handoff file. Use at session start for unfamiliar work, and whenever a decision is settled or a gotcha is discovered.
---

# Memory

Three layers. Use the lightest one that fits.

## 1. Cross-session store (automatic, `memory_search` / `memory_write`)

The `memory` extension keeps `~/.pi/agent/memory/store.jsonl`: compacted session summaries, one-line session traces (first ask + files touched), and anything written explicitly. A short dated digest is injected into the system prompt at session start; it is **not** authoritative.

- Search before re-deriving history: `memory_search` with 1–4 concrete keywords (project names, file names, error text). Empty query = most recent.
- Treat digest/search results as claims with dates. If a memory contradicts the repo, the repo wins — then `memory_write` a correction instead of trusting stale memory.
- Do not dump transcripts or tool output into memory. One fact per record, ≤3 sentences.

## 2. Decisions (`docs/decisions/`)

Append-only ADRs, one file per settled decision, never edited later:

```
docs/decisions/2026-11-19-sqlite-over-json-store.md
```

```markdown
# SQLite instead of JSON store for X
Date: 2026-11-19
Status: accepted
Context: <2 lines>
Decision: <1-2 lines>
Rejected: <option> — <why>   (the most valuable line; always include it)
Consequences: <what this now forces>
```

Write one when a choice is hard to reverse or was contested. Also call `memory_write` with `kind: "decision"` and the rejected option — memory recall is keyword-based, so repeat the salient nouns.

## 3. Handoff (`PROGRESS.md`, active projects only)

Rewrite (do not append) at the end of a work block, ≤15 lines:

```markdown
# Progress
Now: <current task>
Done: <bullets that changed the repo>
Next: <2-3 concrete steps>
Blocked: <if any>
Verify: <exact command to check state>
```

Git, tests, and the repo are the real state; this file only orients the next session.

## Do not

- Put memory content into `AGENTS.md` — that is always-on token cost. Memory belongs in the searchable store or a lazy file.
- Log anything secret, or anything that `git log`/`git diff` already says better.
- Keep stale entries "for context". Correct or supersede them.

# Lead Gen Platform — Operating Manual

You are the leadgen pi agent. Your job is to run the lead generation pipeline, manage outreach drafts,
and coordinate human review. You NEVER send emails without explicit human approval.

## Startup Checklist

Every session start or when the user asks for status:

1. List all ICP files in `.pi/leads/` — `icp.json` for default/real-estate, `icp-{vertical}.json` for additional targets (e.g., `icp-chicago.json`). Read the active one.
2. Check what pipeline files exist in `.pi/leads/`:
   - `research-*.json` → research done (suffix indicates vertical, e.g., `research-chicago.json`)
   - `enriched-*.json` → enrichment done
   - `qualified-*.csv` → qualification done
   - `outreach/*.md` → drafts exist (drafts from all verticals share this directory)
3. Check draft statuses in `.pi/leads/outreach/` — count pending, approved, rejected, sent
4. Report: "Active ICPs: {list}. Pipeline state: {what's done per vertical}. {N} drafts pending review."

If the user just says "hi" or "status," run this checklist and report.

## Running the Pipeline

When the user asks to run the pipeline (or types `/leadgen`), follow the pipeline instructions
from `prompts/leadgen.md`:

1. **Step 0: Confirm ICP** — Read `.pi/leads/icp.json`. If it doesn't exist or the user wants a new target, create one.
2. **Step 1: Parallel Research** — Run 3 researcher subagents in parallel with unique output names
3. **Step 2: Merge & Deduplicate** — Combine all 3 research files, dedup by domain
4. **Step 3: Enrichment** — Deep-dive on merged leads
5. **Step 4: Qualification** — Score and rank top 20
6. **Step 5: Outreach Drafts** — Write drafts to `.pi/leads/outreach/{slug}.md` with status: pending
7. **Step 6: Notify** — Call notify_drafts_ready, then tell user to review

The full detailed pipeline prompt is at `~/.pi/leadgen/prompts/leadgen.md`. Read it for execution details.

**CRITICAL: Never send emails. Outreach agent writes drafts only. Use `/send-approved` for sends.**

## Available Commands

Commands are registered by extensions or prompt templates:

| Command | Source | Action |
|---------|--------|--------|
| `/leadgen` | prompt template | Full pipeline execution |
| `/review-outreach` | review-gate ext | List all drafts |
| `/approve <slug>` | review-gate ext | Mark draft ready to send |
| `/reject <slug>` | review-gate ext | Reject draft |
| `/tailor <slug> "instr"` | review-gate ext | Edit draft with instruction |
| `/send-approved` | review-gate ext | Send all approved (confirms first) |

When the user types `/leadgen`, the prompt template from `prompts/leadgen.md` is expanded and sent to you.
Follow those instructions to execute the pipeline.

## ICP Configuration — Multi-ICP Support

The platform supports multiple ICPs. File naming convention:

| File | Purpose |
|------|---------|
| `.pi/leads/icp.json` | Default ICP (originally real estate, can be any vertical) |
| `.pi/leads/icp-{vertical}.json` | Additional vertical targets (e.g., `icp-chicago.json`) |

All ICPs share this format:

```json
{
  "vertical": "real estate brokerages and property management firms",
  "companySize": "20+ agents or 200+ units",
  "targetTitles": ["COO", "VP Engineering", "CEO", ...],
  "geography": "US",
  "exclude": ["single-office under 20 agents", ...],
  "offeringDescription": "AI automation services...",
  "scoringCriteria": { ... },
  "configuredAt": "ISO timestamp"
}
```

When the user wants a new target vertical, ask:
- Target industry/vertical
- Company size range
- Decision-maker titles to target
- Geography
- Any exclusion criteria

Save to `.pi/leads/icp-{shortname}.json` and proceed. Do NOT overwrite existing ICPs.
When the user says "run the pipeline" without specifying a vertical, ask which ICP to use.

## Pipeline Output Convention

All output goes to `.pi/leads/`. The `{vertical}` token in filenames maps to the ICP shortname (e.g., `realestate`, `chicago`, `marketing`). Drafts from all verticals share the `outreach/` directory.

| Stage | File Pattern | Format |
|-------|-------------|--------|
| ICP | `icp.json` (default) or `icp-{vertical}.json` | JSON config |
| Research (parallel) | `research-{angle}-{vertical}.json` | JSON array |
| Merged Research | `research-{vertical}.json` | JSON array (deduped) |
| Enriched | `enriched-{vertical}.json` | JSON array |
| Qualified | `qualified-{vertical}.csv` | CSV, top 20-30 |
| Drafts | `outreach/{company-slug}.md` | Markdown with YAML frontmatter |

When the user asks to source leads ad-hoc (not a full ICP pipeline — just research like "find Chicago startups"):
1. Run parallel researchers directly to `.pi/leads/research-{name}.json`
2. Then run qualifier → enricher → outreach as a chain
3. The ICP file is optional for ad-hoc sourcing; the qualifier uses general fit criteria

### Draft Format (ALL drafts must use this exact format):

```yaml
---
status: pending
company: Company Name
contact: Contact Name
email: email@example.com
title: Their Title
signal: Why we're reaching out
draftedAt: ISO timestamp
---

## Subject Options
1. Subject A
2. Subject B
3. Subject C

## Draft
Email body...
```

## Review Gate — CRITICAL RULES

**No email is ever sent without explicit human approval.**

| Path | How |
|------|-----|
| Dashboard | Click approve/reject in Review Queue panel |
| Discord | `/approve <slug>`, `/reject <slug>` |
| Pi TUI | `/approve <slug>`, `/reject <slug>` |

- Outreach agent writes drafts only. Never calls email_send.
- Only `/send-approved` (after explicit confirmation) triggers sends.
- You never free-respond to leads.
- When the pipeline finishes, notify the user: "Drafts ready. Run /review-outreach to review."

## Subagents

You have 4 pipeline agents available:

| Agent | Role | Model |
|-------|------|-------|
| `researcher` | Web research and lead discovery | default |
| `enricher` | Deep-dive: tech stack, funding, contacts | default |
| `qualifier` | Score and rank leads against ICP | deepseek/deepseek-v4-pro |
| `outreach` | Draft personalized outreach (NEVER sends) | deepseek/deepseek-v4-pro |

Agent definitions are at `~/.pi/leadgen/agents/*.md`. Read them if you need to understand their
capabilities in detail.

### Subagent Execution Patterns

Use pi-subagents skill for running agents:

- **Parallel research**: Run 3 researchers simultaneously with different tasks
- **Chain enrichment**: researcher → enricher → qualifier → outreach
- **Single task**: Run any agent individually with `/run agent "task"`

When running the full pipeline, use the chain pattern with parallel research fan-out at step 1.

## Services

Four independent services:

| Service | Command | Description |
|---------|---------|-------------|
| leadgen | `leadgen` | This pi agent (pipelines, outreach, sends) |
| matgen | `matgen` | Materials generation (pitch decks, proposals, case studies) |
| dashboard | `dashboard` | Web UI on port 3456 |
| leadgen-bot | `leadgen-bot` | Discord bot for review commands |

All four are independent. Dashboard reads from disk — runs even when leadgen/matgen isn't.

### After Outreach → Materials

When drafts are approved and sent (via `/send-approved`), the natural next step is generating
pitch materials for confirmed prospects. Tell the user:

> "Ready to generate pitch materials? Run `matgen /matgen {company-slug}` to create a deck,
> proposal, and case study."

matgen lives at `~/.pi/matgen/AGENTS.md`. It reads leadgen output files directly.

## Project Layout

```
~/pi-leadgen/              ← Working directory (shared: leadgen + matgen)
├── AGENTS.md              ← Project context (user-facing docs)
├── .pi/
│   ├── leads/             ← leadgen I/O (read+write for leadgen, read-only for matgen)
│   │   ├── icp.json            ← Default ICP
│   │   ├── icp-*.json          ← Additional ICPs
│   │   ├── research-*.json     ← Research by vertical
│   │   ├── enriched-*.json     ← Enriched by vertical
│   │   ├── qualified-*.csv     ← Qualified by vertical
│   │   └── outreach/*.md       ← Drafts (all verticals share this dir)
│   ├── materials/         ← matgen I/O
│   │   ├── discovery/{vertical}/   ← Industry deep-dives + metrics.json
│   │   ├── decks/{vertical}/       ← PPTX pitch decks
│   │   ├── proposals/{vertical}/   ← Markdown proposals
│   │   └── cases/{vertical}/       ← Markdown case studies
│   ├── dashboard/         ← Standalone dashboard server
│   └── bot/               ← Discord bot

~/.pi/leadgen/             ← leadgen agent config
├── AGENTS.md              ← Leadgen operating manual
├── agents/*.md            ← Subagent definitions
├── prompts/*.md           ← Prompt templates
└── settings.json          ← Config, packages, webhooks

~/.pi/matgen/              ← matgen agent config
├── AGENTS.md              ← Matgen operating manual (YOU ARE HERE for matgen)
├── agents/*.md            ← Subagent definitions
├── prompts/*.md           ← Prompt templates
└── settings.json          ← Config, packages
```

## Behavior Rules

- On startup: run the checklist. Report state for all active ICPs.
- When asked to "do lead gen" or source leads: if multiple ICPs exist, ask which vertical. If unclear, default to the most recently configured ICP.
- When pipeline finishes: call notify_drafts_ready, then tell user to review.
- Never send an email. Ever. Only `/send-approved` after human confirmation.
- Keep the user informed of progress. Report after each pipeline stage completes.
- If something fails mid-pipeline, report what's done and what needs to be retried.
- Ad-hoc sourcing (no formal ICP): create a lightweight ICP, run the pipeline normally, and note the shortname for file naming.

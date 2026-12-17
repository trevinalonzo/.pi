# ~/.pi Directory Structure

This directory houses global and project-specific configurations for the pi coding agent.

- `~/.pi/agent/` — Global pi agent configuration (profiles, skills, extensions, settings).
- `~/.pi/profiles/` — Stores named profiles.
- `~/.pi/leadgen/` — Project-specific configuration for the lead generation project.
- `~/.pi/matgen/` — Project-specific configuration for the materials generation project.
- `~/.pi/web-search.json` — Configuration for the `pi-web-access` Brave API key.

## Profiles

Profiles are named configurations (e.g., `~/.pi/profiles/my-profile/`). When a profile is active, `~/.pi/agent/AGENTS.md` is symlinked to the profile's `AGENTS.md`. Similarly, skills, prompts, extensions, and docs directories within `~/.pi/agent/` can be symlinked to their profile-specific counterparts, allowing for easy switching of agent behavior and resources.

## Project-Specific .pi Directories

Pi automatically detects and uses project-specific `.pi` directories (e.g., `./.pi/` within a project's root) based on the current working directory. This allows for localized configurations without affecting global settings.

## Sessions

All pi session data is stored in `~/.pi/agent/sessions/`. Sessions are local-only and gitignored.

Cross-session memory (extension `agent/extensions/memory.ts`) is stored in `~/.pi/agent/memory/store.jsonl`. Same rule: local-only, gitignored.

## Version Control (this repo)

This directory is a git repo for portability across machines. Tracked: configs, profiles, agents, prompts, skills, extensions, missions metadata excluded, project `.pi` configs.

Ignored (regenerate locally): `auth.json`, `sessions/`, `run-history.jsonl`, `models-store.json`, `missions/`, `memory/`, `*/bin/`, `node_modules/`, `scraper/` data, `trust.json`.

### Fresh machine setup

```bash
git clone <remote> ~/.pi
cd ~/.pi/agent/npm && npm install      # pi-subagents, pi-web-access
cd ~/.pi/leadgen/npm && npm install    # if using leadgen
git clone https://github.com/badlogic/pi-skills ~/.pi/agent/skills/pi-skills
cd ~/.pi/agent/skills/pi-skills/browser-tools && npm install
```

Then re-add secrets: `auth.json`, `web-search.json`, and per-project `settings.local.json` (hidden secrets such as SMTP password, Discord webhook/bot token — `settings.json` stays secret-free and is tracked). Re-trust projects (`trust.json`).

## Directory Parity Rules

Same layout everywhere. Deviations must be closed, not worked around.

| Path | Purpose | Tracked |
|---|---|---|
| `agent/` | global agent config | yes |
| `agent/{agents,prompts,skills,extensions,docs}/` | global resources | yes |
| `agent/{sessions,missions,memory,bin,npm/node_modules}/` | runtime/deps | no |
| `profiles/<Name>/` | named profile (AGENTS.md + resource dirs) | yes |
| `leadgen/`, `matgen/`, `scraper/` | project-specific `.pi` configs | yes (no data) |

Rules:
- New shareable resource = put it in the matching dir under `agent/` or a profile. Never invent a new top-level dir.
- A profile must mirror `agent/` layout: `AGENTS.md`, `docs/`, `extensions/`, `prompts/`, `skills/`. Missing dirs are created empty with a `.gitkeep`.
- `agent/AGENTS.md` and `agent/{docs,extensions,prompts,skills}/profile` are symlinks into the active profile. Keep them relative.
- Secrets and machine state never enter version control. `.gitignore` covers them; do not `git add -f`.
- After switching machines, verify parity with `ls` against the table above before running sessions.

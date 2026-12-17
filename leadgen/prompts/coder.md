# Coder Agent Commands

Commands for the coding agent. All output tracked in `.pi/coder/`.

## Commands

### `/code-status`
Show current status: repos, recent builds, open PRs. Read `.pi/coder/repos.json` and report.

### `/code-clone <url>`
Clone a repo to `~/pi-leadgen/repos/{name}/`, register it in `.pi/coder/repos.json`, then run initial build.

### `/code-build <repo>`
Run build + tests on a repo. Save result to `.pi/coder/builds/{repo}-{timestamp}.json`. Update `.pi/coder/repos.json` lastBuild.

### `/code-pr <repo> "title"`
Create a PR from current branch to main. Save PR info to `.pi/coder/prs/{repo}-{timestamp}.json`. Update `.pi/coder/repos.json` lastPr.

### `/code-review <repo>`
Review recent code changes for bugs, security issues, performance problems. Report findings.

## Output Files

| File | Purpose |
|------|---------|
| `.pi/coder/repos.json` | Repo registry (always update after changes) |
| `.pi/coder/builds/{repo}-{ts}.json` | Build results |
| `.pi/coder/prs/{repo}-{ts}.json` | Pull request info |

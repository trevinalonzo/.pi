---
name: orchestrated-delivery
description: The plan → parallel build → adversarial QA → fix → cold-review loop for delivering a feature or a quality bar with subagents. Use whenever a task is large enough to need more than one working session (a multi-file refactor, a visual/UX bar to hit, "keep going until it scores N"), when work must be split across parallel agents without collisions, or when a reviewer keeps finding the same class of defect. Covers recon that writes to files, the single design contract, one-writer-per-file rounds, gates that must be able to fail, verifying the shipped artifact instead of the source, acceptance auditing, and the final cold review with per-axis scoring.
---

# Orchestrated delivery

A repeatable loop for shipping work that is too big for one pass and too easy to
half-finish: recon → plan → parallel build rounds → adversarial QA → fix →
cold review → commit. Every step produces a **measurement**, not an opinion.

The failure modes this prevents, in order of how often they bite:

1. **Claiming a fix that the artifact does not contain.** The source is edited, the
   test suite is green, the shipped build is stale, and a reviewer photographs the
   old defect.
2. **A gate that cannot fail.** A check that asserts what the code already does, or
   a mock that hides the engine's real failure, passes forever.
3. **Parallel agents colliding on one file**, leaving a tree that is red for
   everybody and a mystery about who broke it.
4. **Unbounded measurement.** A 4-minute simulation run per hypothesis, multiplied
   by a sweep, inside a 45-minute agent budget — the lane times out mid-edit and
   hands back a broken tree.
5. **Reviewers judging stale evidence.** Screenshots from before the commit, so the
   review reports defects that are already fixed and misses the new ones.

---

## 0. Baseline before you touch anything

Run every gate the project has and record the numbers. If the baseline is not
green, that is the first task; do not stack changes on a red tree.

```
<build/lint>   <unit tests>   <integration tests>   <perf/budget gate>   <pacing/sim gate>
```

Write the commands into the plan so every later lane runs the same set.

## 1. Recon — parallel scouts, each writing a file

Launch independent investigators in parallel. Each one's job is a **document**, not
a chat reply:

- **Inventory scout** — what exists now, with `file:line` for every claim.
- **Constraint scout** — which tests, names, contracts, budgets and harness
  behaviours must not break. This is the single most valuable recon artifact.
- **Reference scout** — how comparable products solve the same problem, as
  one-line actionable conventions plus a "do not copy" list.
- **Feasibility scout** — proves the risky unknown end to end (a pipeline, an API,
  a build step) with one real example before you plan around it.

Rules:
- Each scout writes `/tmp/<topic>-recon/<lane>.md` and returns **only the path**.
  Long returns get truncated; files do not.
- Ask for numbers and line references, not prose.
- If a scout's tool cannot do the job (no web access, no engine), it must say so
  rather than fabricate.

## 2. Plan — one design contract, in the repo

Write `docs/<FEATURE>-PLAN.md` containing:

| section | contents |
| --- | --- |
| Goal | one sentence, plus the measurable bar ("visual score ≥ 8", "run ≤ 330 min") |
| Non-goals | what you are deliberately not doing, and why |
| Contracts | shared state shapes, action names, field names, units, ranges |
| Ownership | table of lane → files; **no file appears twice** |
| Gates | the exact commands, plus new gates this work must add |
| Staging | which lanes run in which round, and what unblocks what |

The contract exists so parallel lanes can build against a part that does not exist
yet. Anything not in the contract is a collision waiting to happen.

## 3. Build — rounds of one-writer lanes

- **One writer per file per round.** Parallelism comes from disjoint file sets,
  never from two agents negotiating a merge.
- **Sequence shared files.** If two lanes both need `Config` (or the equivalent
  singleton), one lane owns it that round and the other reads a published field.
- **Every lane ends with:** the gate list run **once each**, and a report of
  measured numbers (before → after), not adjectives.
- **Contract-first fetches:** a lane that needs another lane's field codes against
  the contract and guards the read (`nil` → hide the UI, never error), so the
  order of landing does not matter.
- **Stop conditions for a lane:** if a measurement contradicts the brief, report
  the contradiction with numbers and ask; do not silently substitute a different
  design. (The best lane outcomes in practice are "the brief is arithmetically
  impossible, here is the bound and the three measured alternatives".)

### Lane hygiene (hard-won)

- **One long-running tool at a time.** A simulation or build that takes minutes
  must be written to a file (`tool > /tmp/x.out 2>&1`) and read afterwards. Never
  pipe a long tool into `head` — the closed pipe kills it and looks like a hang.
- **Never sweep by looping a 4-minute run.** Cap exploratory variants (3), stop as
  soon as the target is met, and delete the sweep hook before handoff.
- **No scratch files in the repo.** Untracked probes under `tools/` get committed
  by accident; keep them in `/tmp` and delete them.
- **Kill stuck children.** A process at 0% CPU with a full pipe is dead; one at
  ~99% may simply be slow. Distinguish before restarting.

## 4. Verify the artifact, not the source

Before any review:

1. **Rebuild the shipped artifact** from the current tree and confirm its timestamp
   is newer than every source file it contains.
2. **Run the gates on that tree**, in one pass, and paste the numbers.
3. Only then take screenshots or measurements.

A review of a stale artifact produces phantom defects (already fixed) and hides
real ones (introduced after the build). If a reviewer reports a defect you believe
is fixed, first check the artifact's timestamp, not the reviewer.

## 5. QA — adversarial reviewers, fresh context, no edits

Run at least two reviewers in parallel with **independent context** (they must not
have seen your reasoning):

- **Spec reviewer** — adversarial, read-only: does the code do what the contract
  says, where does it contradict itself, what is unreachable, what documentation
  lies? Ask for `file:line` and for the *two states that flip* each behaviour.
- **Observational reviewer** — judges the executed result (live app, rendered
  build, screenshots), and must be told **which artifacts predate the change**.
- **Acceptance auditor** — for every acceptance criterion, exactly one line:
  `AC-n — PASS|FAIL|UNVERIFIED — evidence`, where evidence is `file:line`, a test
  name, or command output. FAIL must cite the line that proves it.

Give reviewers the numbers you already measured (pacing, budgets, counts) so they
spend their budget on judgement rather than re-running your simulation.

## 6. Gates must be able to fail

For every new gate, prove it bites:

- Re-introduce the defect (or `git stash` the fix) and watch the gate fail with a
  specific message.
- Keep that failure message; it becomes the regression test's contract.
- If a harness is a mock, make it raise like the engine does for the failures you
  have actually hit (missing member → raise, not `nil`; datatype identity via
  `typeof`, not `type`).

A green suite that has never been red is not evidence.

## 7. The fix loop, and when to stop

Each review becomes the next round's work list:

1. Take the reviewer's **single change for +1** literally; it is usually one number
   or one line.
2. Take the **honesty defects** first (a doc that contradicts the measurement, a
   panel that reports a losing action as break-even, a colour that means
   "recommended" on a destructive button). These cost the most trust.
3. Re-run gates, rebuild, commit.
4. Re-review with a fresh reviewer.

**Stop when:** the bar is met, or each new round's findings are no longer concrete
(no file:line, no measurement), or a finding is provably impossible under the
system's own invariants — in which case **document the bound** (the arithmetic
that forbids it, the measured stall it causes) instead of forcing it. A documented
ceiling with numbers is a better artifact than a silently fudged knob.

When you relax a gate, say so in the commit message and in the plan, with the
reason and the measurement that justifies it.

## 8. Cold review and close

- One **cold reviewer** with no context who reads the repo, runs the gates and
  scores each axis 1–10 with evidence, plus the top-5 remaining improvements.
- **Commit grouped, not per file** — one commit per coherent change with *what and
  why*; never commit scratch or generated build output that is gitignored.
- **Rebuild the artifact after the final commit.**
- **Write memory**: the decision and the rejected alternatives, the non-obvious
  constraints, and any gotcha that cost time. One short record per fact.

---

## Prompt patterns

**Scout**
> Read-only. Inventory `<area>` with `file:line` for every claim. Then list the
> concrete weaknesses with numbers. Then propose ONE alternative with numbers.
> Write the report to `/tmp/<topic>/<lane>.md` and return only that path.

**Executor**
> Read `docs/<PLAN>.md` (it is the contract) and `<recon paths>`. Edit ONLY
> `<files>`. Never rename `<protected instances>`. Contract for shared fields:
> `<field list>`. Run the gates once each, writing output to a file. Report
> measured numbers before/after and anything the contract got wrong.

**Reviewer**
> Strict review, read-only. Judge `<axis>` against the contract and the evidence
> in `<artifact paths>`. `<artifact>` was built at `<commit/time>`; the screenshots
> predate it, so read code for anything newer. For each finding give `file:line`
> and the two states that flip the behaviour. Finish with the single change that
> would move the score +1.

**Auditor**
> For every acceptance criterion output exactly one line: `AC-n — PASS|FAIL|
> UNVERIFIED — evidence`. FAIL names the `file:line`. No prose.

---

## Checklist before you call it done

- [ ] Baseline was green, and is green now, with numbers.
- [ ] One design contract in the repo; every shared field in it.
- [ ] One writer per file per round; no lane edited another's files.
- [ ] Every lane reported measurements, not adjectives.
- [ ] New gates were proven to fail against the old behaviour.
- [ ] The shipped artifact was rebuilt after the last change.
- [ ] Two independent reviewers + one acceptance audit, with evidence lines.
- [ ] Cold review scores recorded; remaining gaps documented rather than hidden.
- [ ] Grouped commits with what-and-why; tree clean; memory written.

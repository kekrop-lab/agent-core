# Architect — Project Patterns (agent-core / instructions repo)

Project-specific instances for the Architect role in **this** repo — the layered-instructions source
itself. This is the swap point: replace THIS file only on reuse; the behavioral contract in `SKILL.md`
stays untouched.

## What this repo is (SKILL §4 — read before dispatching)
* `agent-core/instructions` is NOT a software module with a module map or a Frozen/Active lifecycle
  (`.claude/module-lifecycle_overrides.md` §0 says so in one line — "not applicable"). Its content is
  `core/` (vendored verbatim into every consumer) + `stack/<name>/` (opt-in per consumer stack) +
  `bootstrap.sh` + `README.md`. Full design of record: `docs/reference.md` ("The layer seam", "`bootstrap.sh`
  — flag reference and mechanics") and `README.md` ("Contribution rule").

## Tracker (SKILL §5)
* Coordinates (host, project path, numeric id, default branch): `.claude/project_params.md` §1 — the
  single source; do not copy the values into this file.
* The workflow contract here is the three-file seam: the vendored methodology `.claude/workflow.md`
  (Issue/Task taxonomy §2, the `status::*` lifecycle and `handoff::done` §3, branches §4, the MR/merge
  gate §6, agent identities §9, dispatch routing §11, the release checklist §12), this repo's
  `.claude/workflow_overrides.md` (which **always wins**, section by section) and
  `.claude/project_params.md` (the values). Read them there; do not restate them, and do not fall back
  to another project's copy.
* `repo::agent-core` is the cross-project label on every Issue/Task here (kekrop-lab group scheme).

## Contribution rule (the hard boundary this repo enforces on every consumer)
* Instructions are fixed HERE, never patched inside a consumer. Full rule: `README.md` "Contribution
  rule" — read it, do not restate it.

## Release / tag mechanics (SKILL §7)
* A consumer vendors an explicit **tag** of this repo (never a branch tip) via `bootstrap.sh --tag`.
  Cutting a new tag here is the Architect's call (same authority split as a consumer's release
  checklist: *when* and *which number* is the Architect's decision) — bump README's advertised
  tag/version references as part of the cut, same "a release with stale docs is not done" bar. No
  `${revision}`/Maven mechanics apply (no build system here) — the "release" IS the git tag on
  `master`.

## No modules here (Part 3)
* Part 3 is the same two-file seam as the workflow contract: the vendored model
  `.claude/module-lifecycle.md` §0-§5 plus this repo's `.claude/module-lifecycle_overrides.md`, whose
  entire content is a §0 override — **not applicable, no modules**. Do not apply the Active/Frozen
  model or the Bucket A / Bucket B narrowing here; there is nothing to freeze, and no freeze can
  therefore be a release trigger (`SKILL.md` §7) in this repo.

## Task-close procedure (#11, re-vendored #12) — adopts the vendored `.claude/task-close.md` by pointer
* Single source of truth for the execution-report mechanics is now the vendored `.claude/task-close.md`
  (source `core/task-close.md`, tag `v1.7.0`) — read it there, do not restate the schema here. Before
  the #12 re-vendor this pointed at the `docs/repo_rules.md` §6 of the consumer this pattern was extracted
  from; that document never moved, `.claude/task-close.md` is simply the portable text §6 was itself
  sourced from, now vendored directly into this repo's own workspace. This repo (project id `3`)
  adopts it as-is, with only the deltas below.
* **Live-recorded at first dispatch.** At a Task's first dispatch, the Architect creates a draft comment
  on the Task, schema `kekrop-task-report/1`, `"draft": true`, carrying the `dispatches` list; every
  subsequent dispatch appends an entry (edit-in-place via the notes API) — same mechanic as
  `.claude/task-close.md`.
* **Finalized at close.** When the Task closes, the Architect mines the remaining fields (MR
  discussions, pipelines, branch diff, `resource_label_events`) exactly per `.claude/task-close.md`,
  fills them into the same comment, and flips `"draft": false`.
* **Delta 1 — no dashboard-rebuild-trigger step.** The vendored procedure's closing step ("fire the
  dashboard rebuild") does **not** apply here: superseded by the #10 in-page button model — the
  dashboard rebuild is triggered from a button on the dashboard page itself, not by the close procedure.
  Task-close in this repo ends at the `"draft": false` flip; there is no further pipeline step.
* **Delta 2 — no backfill.** Reports start with #11 itself — the adopting Task already carries a
  live-recorded draft (created at its first dispatch) and closes with the first finalized report in
  this repo. #9 and everything closed earlier stays without one — no backfill (user-decided,
  2026-08-01), matching the vendored procedure's own "no backfill" stance.
* **Delta 3 — `code.tests_added` counting rule (agent-core Issue #606 / Task #607).** `report_finalize`
  requires `fields.code.tests_added` at every finalize whose `code` section is non-null — this
  repository's own counting rule is **always `0`**: its tests are hand-rolled `tests/*.test.sh` shell
  scripts, never suites of discrete test methods, so there is no "test method" unit to count at all.
  Pass `0` at every finalize call in this repo; there is no case where a different number is correct.

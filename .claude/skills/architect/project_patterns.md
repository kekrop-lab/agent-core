# Architect — Project Patterns (agent-core / instructions repo)

Project-specific instances for the Architect role in **this** repo — the layered-instructions source
itself. This is the swap point: replace THIS file only on reuse; the behavioral contract in `SKILL.md`
stays untouched.

## What this repo is (`architect/SKILL.md#build-order` — read before dispatching)
* `agent-core/instructions` is NOT a software module with a module map or a Frozen/Active lifecycle
  (`.claude/module-lifecycle_overrides.md#applicability-override` says so in one line — "not applicable"). Its content is
  `core/` (vendored verbatim into every consumer) + `stack/<name>/` (opt-in per consumer stack) +
  `bootstrap.sh` + `README.md`. Full design of record: the `VEN-*` facts in `docs/vendoring/` (`bootstrap.sh`
  flag reference and mechanics) and `README.md#contribution-rule`.

## Tracker (`architect/SKILL.md#repo-ownership`)
* Coordinates (host, project path, numeric id, default branch): `.claude/project_params.md#tracker-coordinates` — the
  single source; do not copy the values into this file.
* The workflow contract here is the three-file seam: the vendored methodology `.claude/workflow.md`
  (Issue/Task taxonomy workflow.md#work-item-taxonomy, the `status::*` lifecycle and `handoff::done` workflow.md#status-lifecycle, branches workflow.md#branch-per-task, the MR/merge
  gate workflow.md#merge-gate, agent identities workflow.md#agent-identities, dispatch routing workflow.md#orchestrated-dispatch, the release checklist workflow.md#release-and-versioning), this repo's
  `.claude/workflow_overrides.md` (which **always wins**, section by section) and
  `.claude/project_params.md` (the values). Read them there; do not restate them, and do not fall back
  to another project's copy.
* `repo::agent-core` is the cross-project label on every Issue/Task here (kekrop-lab group scheme).

## Contribution rule (the hard boundary this repo enforces on every consumer)
* Instructions are fixed HERE, never patched inside a consumer. Full rule: `README.md` "Contribution
  rule" — read it, do not restate it.

## Release / tag mechanics (`architect/SKILL.md#release-readiness`)
* A consumer vendors an explicit **tag** of this repo (never a branch tip) via `bootstrap.sh --tag`.
  Cutting a new tag here is the Architect's call (same authority split as a consumer's release
  checklist: *when* and *which number* is the Architect's decision) — bump README's advertised
  tag/version references as part of the cut, same "a release with stale docs is not done" bar. No
  `${revision}`/Maven mechanics apply (no build system here) — the "release" IS the git tag on
  `master`.

## No modules here
* The module lifecycle is the opt-in `stack/modules` layer, which this repo does not select; its
  `.claude/module-lifecycle_overrides.md` (not imported) records a module-lifecycle_overrides.md#applicability-override override — **not applicable, no
  modules**. Do not apply the Active/Frozen model or the Bucket A / Bucket B narrowing here; there is
  nothing to freeze, and no freeze can therefore be a release trigger (`architect/SKILL.md#release-readiness`) in this repo.

## Task close (#11, #12) — carried by the tools since #702
* The close is carried by the tools: `report_finalize` mines and derives the report, `item_close` closes the
  Task, and each result names the next step; the rules of the two answers only the Architect gives are the
  parameter descriptions of `report_finalize`. The report schema and the data principles behind it are tool
  documentation (REP-SCHEMA-1..5 in `docs/report/schema.md`), not something to read at a close.
  (Until the re-vendor that follows #702 lands, the vendored `/close` text still describes the old procedure;
  where it disagrees with a tool's own result or parameter description, the tool wins.) This repo (project id `3`) adopts it as-is,
  with only what is stated below.
* **Live-recorded at first dispatch, finalized at close** — the mechanic is the tools' own (`report_open`,
  the dispatch declaration on the status transition, `report_finalize`); nothing to restate here.
* **This repository's close values are configuration, not prose:** `.claude/mcp-gitlab-config.json` declares
  `reworkCap` (`{"review": 3, "qa": 3}` — the vendored default, declared explicitly so the cap has one named
  source) and `testsAdded` (`{"fixed": 0}`: its tests are hand-rolled `tests/*.test.sh` shell scripts, never
  suites of discrete test methods, so there is no "test method" unit to count and no case where a different
  number is correct — `report_finalize` derives `code.tests_added` as `0` itself) and no `closeSteps`.
* **Former deltas, and why they are gone.** *No dashboard-rebuild step* (the dashboard rebuild is triggered from
  a button on the dashboard page itself, #10): no longer a delta — the close tools trigger no rebuild and this
  repo declares no `closeSteps`, so nothing here needs saying. *No backfill* (reports start with #11; earlier
  Tasks stay without one, user-decided 2026-08-01): no longer a delta here either — REP-SCHEMA-8
  states the no-backfill stance for every consumer.

## Docs layer (`stack/docs`)
* The layer is on here: file and route Tasks by kind as `.claude/workflow_overrides.md#dispatch-override`
  records (feature: Tech-Writer -> Coder -> Reviewer; bug: a new test naming the violated fact; chore:
  fact files only in Tech-Writer commits). Check a reported defect against the facts with
  `docs-facts.cjs find` / `show` before filing it as a bug.

## Size limits: never trim to fit (PROC-AUTH-10, PROC-AUTH-11)

* Never remove or shorten existing instruction text to fit a size limit (a `check-core-budget` core budget, a tool-description or
  hook-text ceiling in `scripts/core-budgets.json`, or any other size ceiling), and never raise a limit without the user's decision;
  this holds for your own edits and for an execution role's work you review or release.
* When a change, yours or one an execution role escalates by handoff question, hits a limit, ask the user. State: which limit, the measured
  size against it, what is being added and why it needs the room, and what could be cut instead, quoted, if anything. The user decides.
* Splitting an oversized fact into several facts with every sentence kept is the docs layer's prescribed fix (`docs-facts.md#limits`)
  and needs no question; dropping or shortening a fact's content to fit the fact body limit needs the user.

## CI-proven tests — never dispatch a local run of one

* A `tests/*.test.sh` carrying the header line `# ci-proven: real-bootstrap` performs a real `bootstrap.sh` install (3-43 min locally on this
  machine, under a minute in CI). `scripts/check-ci-proven-tests.sh` (a `cheap-gate` step) keeps the marker truthful; its header states the
  detection rule. The MR pipeline proves such a test.
* A dispatch prompt never asks a role to run a marked test locally: ask for the tests the change touches except marked ones, and name the
  MR pipeline job as the proof. The one exception is a Task whose subject is a marked test's own local behaviour; the prompt then says so,
  and the role runs it once per hypothesis.

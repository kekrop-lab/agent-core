<!-- VENDORED from agent-core@v1.14.0 — do not edit here; open a task in agent-core -->
# Task-Close Procedure & Execution Report

Portable, cross-stack procedure for closing a Task and minting its structured execution report.
Every consumer of this stack observes the same reporting schema and mined-data mechanics; this file
exists so the schema and rationale are not re-defined per project.

Project facts (tracker host, project ids, label ids, severity thread-tag wiring) never belong here
— they live in each consumer's own `project_patterns.md` (for role-specific bindings, e.g., the
Reviewer and QA thread-tag severity conventions), in `.claude/project_params.md` (for the tracker's
coordinates and label vocabulary) and in `.claude/workflow.md` §2/§3 (for the taxonomy and status
lifecycle themselves). Everything below is true regardless of which project you are working in.

## Overview

Closing a Task mints a **structured comment** on the Task itself, schema `kekrop-task-report/1`: a
short human-readable summary (table) followed by a fenced JSON block. The report is **dashboard-first**
— it is built from the JSON blocks alone, never by parsing the prose. Every report carries the parent
Issue identifier (or `null` if the Task is standalone) so per-Issue roll-ups need no guessing. The
schema reserves `"backfill": true` for a possible later change of mind, but the standing stance is
**NO backfill** — telemetry starts from adoption, older closed Tasks get no retroactive report.

## Schema Core (Illustrative)

```json
{
  "schema": "kekrop-task-report/1",
  "task": 42, "issue": 41, "branch": "task/42-slug", "mr": 7,
  "route": ["planning", "impl", "review", "verify"],
  "timing": {"created": "...", "closed": "...",
             "stage_seconds": {"impl": 2520, "review": 900},
             "awaiting_answer": {"parks": 1, "seconds": 5700}},
  "dispatches": [
    {"seq": 1, "role": "coder", "kind": "initial", "model": "sonnet",
     "started": "...", "ended": "...", "tokens": 180000}
  ],
  "review": {"cap": 3, "rounds": [
    {"round": 1, "threads": 7, "rejected": 1,
     "by_severity": {"blocker": 0, "major": 2, "minor": 5}}
  ]},
  "qa": {"cap": 3, "rounds": [
    {"round": 1, "bugs": 2, "red_tests": 2, "rejected": 0,
     "by_severity": {"blocker": 0, "major": 1, "minor": 1}}
  ]},
  "pipelines": [
    {"id": 1, "kind": "branch", "status": "success", "seconds": 59},
    {"id": 2, "kind": "mr", "status": "failed", "seconds": 41},
    {"id": 3, "kind": "mr", "status": "success", "seconds": 63}
  ],
  "code": {"commits": 5, "files_changed": 9, "loc_added": 210, "loc_removed": 40,
           "modules": ["<module>"], "tests_added": 7}
}
```

## Data Principles

**Raw-first principle.** The report stores **raw counts and per-event records, never derived
ratios/aggregates** — per-Issue roll-ups, cost, first-pass yield, trend lines are all computed
downstream by reporting tooling from these raw fields, not pre-computed into the comment. Every field
is either **mined at close** or **recorded live**, never both, and never guessed:

* **Mined at close, from the tracker itself — nothing tracked live for these.** When the Task closes,
  the Architect pulls:
  * MR discussions → per-round review/QA thread counts and `by_severity`, via severity thread-tag
    conventions (e.g., `[Blocker]` / `[Major]` / `[Minor]` for review, with project-specific bindings
    in the consumer's reviewer/QA `project_patterns.md`); threads are bucketed into `review.rounds` /
    `qa.rounds` entries by their creation timestamps against the reviewer/QA dispatch windows already
    recorded live in `dispatches` (one round per dispatch window, never a total).
  * Pipelines API → the `pipelines` list, one record per run (`id`/`kind`/`status`/`seconds`), never
    pre-aggregated into `runs`/`failed`/totals.
  * Task branch diff against its merge-base with the default branch → `commits` / `loc_added` /
    `loc_removed` / `modules` / `tests_added` (net-new test methods, a mechanical count off the diff).
  * Task's `resource_label_events` (status-change timestamps) → `stage_seconds` and `awaiting_answer`
    parks/`seconds`.

* **Recorded live — only the `dispatches` list.** Role, `kind` (`initial`/`rework`), model and tokens
  are known only to the orchestrating Architect at dispatch time, so they are captured **as they
  happen**: at the Task's **first dispatch** the Architect creates a draft comment on the Task carrying
  the schema with `"draft": true`; **every subsequent dispatch appends a new entry to `dispatches`**
  (edit-in-place via the GitLab notes API). In the manual `/clear`-per-role flow (no orchestrating
  session to observe tokens) `tokens` is `null` — an honest absence, never invented (see `AGENTS.md`
  Part 1 §3 zero-hallucination). Legacy/manual gaps anywhere in the schema stay `null` for the same
  reason.

* **At close, the Architect finalizes** the draft into the closing report: fills in every mined field,
  sets `mr`, and flips `"draft": false`.

* **The close does NOT trigger any dashboard rebuild.** Posting the finalized report is the last step
  of the close. Dashboard and reporting tooling mine the reports on their own schedule/trigger,
  independently of this procedure.

## Blocked-Label Sweep (Part of Every Task Close)

Closing a Task, the Architect audits `blocked` in **both directions**, each its own single global
query — neither walk follows a link graph, and neither depends on remembering which item to start the
walk from:

* **Stuck-label skew.** Query every **open** item carrying the `blocked` label (exact query per the
  consumer's `.claude/project_params.md` label vocabulary, e.g., `state=opened&labels=blocked`) and
  re-read each one's `depends-on:` field in the description; remove `blocked` from an item only where
  **every** referenced dependency is now closed.
* **Missing-label skew.** Query every **open** item with no label filter — a label-scoped query cannot
  see this skew by construction — and read its `depends-on:` field; where at least one referenced
  dependency is still open and the item does not already carry `blocked`, add the label (§3, §7 of
  `.claude/workflow.md`). This is the skew a stuck-label-only sweep leaves invisible: an item whose
  `blocked` was never applied at creation has no label for a label-scoped query to find.

This traversal is **link-discipline-independent and self-auditing on both skews**: an open item still
carrying `blocked` whose dependencies are all closed, or an open item with a live dependency and no
`blocked` label, is by definition a procedure violation, not a lookup miss. The global-query form
removes the dependence on remembering to start the walk from the right node, in either direction.

## Parent-Issue Closure Sweep (Part of Every Task Close)

After the Task is closed, the Architect checks whether it was its parent Issue's **last open child**.
If so, the Architect adds `issue::resolved` — the classifier the project's `issue::*` vocabulary
provides for a resolved Issue — to the parent, closes it too, and **names that closure explicitly in
the close report**.

* **Children are enumerated via the hierarchy widget, never REST `issues/<iid>/links`**
  (`field-notes.md` §1) — the REST link endpoint returns only `RELATED` links, never hierarchy
  children.
* **A Task with no parent, or a parent that still has open children left, means this step does nothing
  — silently.** That is the ordinary outcome for most Task closes, not a warning to raise.
* The label mutation is additive/subtractive only, like every other (`.claude/workflow.md` §3): add
  `issue::resolved`, never a full-set label replacement.

This sweep runs on **every** Task close, regardless of which gate closed it (`/close` or `/turnkey`) or
which argument shape that gate was given — it is a step of the close procedure itself, not a behaviour
owned by any one gate or mode. A gate's own file states only that it authorizes this consequence; the
mechanics live here, once.

## Per-Project Parameters

The following are defined in each consumer's own documentation, not here:

* **Tracker project ID and host** — the GitLab instance and project where Tasks live
  (`.claude/project_params.md`).
* **Severity thread-tag wiring** — the exact tag convention used in MR discussion threads to mark review
  and QA findings by severity (e.g., `[Blocker]`, `[Major]`, `[Minor]` for review; `[bug][Blocker]`
  for QA). Pinned in the Reviewer and QA `project_patterns.md` respectively.
* **Route and status taxonomy** — the ordered stages a Task traverses (`status::*` labels, allowed
  transitions), documented in `.claude/workflow.md` §3 plus any deviation in
  `.claude/workflow_overrides.md`.
* **Dashboard and reporting specifics** — whether a separate dashboard rebuild step exists, where
  reports are rendered, and any delta from this portable procedure (e.g., additional fields mined
  for that project's own reporting needs).

The portable procedure assumes a dispatcher (orchestrating Architect session) that tracks dispatch
moments and creates/updates the draft report comment live; a consumer that deviates from this (e.g.,
a manual-only workflow) records the delta and any gaps as `null` fields in the report per the
zero-hallucination principle.

<!-- VENDORED from agent-core@v1.27.0 — do not edit here; open a task in agent-core -->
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
     "by_severity": {"blocker": 0, "critical": 1, "major": 2, "minor": 4}}
  ]},
  "qa": {"cap": 3, "rounds": [
    {"round": 1, "bugs": 2, "red_tests": 2, "rejected": 0,
     "by_severity": {"blocker": 0, "critical": 0, "major": 1, "minor": 1}}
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
    conventions. The mined shapes are the canonical `[Severity: Blocker | Critical | Major | Minor]`
    and the bare `[Blocker]` / `[Critical]` / `[Major]` / `[Minor]` form, either one optionally carrying
    a `[bug]` prefix for QA; the level word is matched case-insensitively, not against one exact
    literal. Project-specific bindings (which of these forms a project's roles actually emit) live in
    the consumer's reviewer/QA `project_patterns.md`. Threads are bucketed into `review.rounds` /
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

## Adoption-Entry Recording (Part of Every Task Close)

Where a project keeps a per-release adoption-notes channel (`workflow.md` §12, step 9 — one file per
release naming what that release asks a consumer to decide, distinct from the prose release notes; a
project that keeps no such channel has nothing to record here and skips this section silently, same as a
project with no version file skips a checklist step it does not need), closing a Task asks one more
question before the JSON report is finalized: **did this Task introduce a consumer-facing knob** — a
value to set, a hook to fill in, a default that changed under a consumer, i.e. does a consumer now face a
choice they did not face before, or a default that changed under them? The answer, either way, is
recorded in the closing comment itself, outside the JSON fence, **because this is where the knowledge
actually exists**: the release checklist's release-notes step (`workflow.md` §12, step 9) later
**collects** this answer across every Task the reconciled milestone closed, it never re-derives it from a
diff or a tracker title — collection, not archaeology, is only possible if the answer is already written
down here, at the one moment someone actually knows it.

* **If yes,** the closing comment carries the entry text itself, already in the project's own fixed shape
  for such entries (typically: what appeared / who it concerns / what to decide / what happens if it is
  ignored) — drafted from whatever already documents the knob (the Coder's summary, the MR description,
  the Reviewer's approval thread), not invented fresh from a stale diff at release time, and not left as a
  title for the release step to expand later. **Where "what to decide" is only actionable by running
  something, that field carries the command itself, verbatim and ready to run — never a description of
  it** (the same requirement `workflow.md` §12 step 9 states for the release step's own collected
  entries): a field that says a new capability is available and leaves the reader to reconstruct the
  invocation has not been written, it has been announced.
* **If no,** the closing comment states so explicitly, in one line, with the reason (e.g. "no adoption
  entry: internal refactor, no consumer-facing knob introduced"). An omitted line reads as "not checked",
  not as "not needed" — the negative answer is written down exactly like the positive one, or the release
  step cannot tell a deliberate "none" from a skipped check.
* A Task with no merged MR — a pure tracker chore — carries neither line: the same rule as the milestone
  assignment it also skips (`workflow.md` §12), since nothing shipped for a consumer to face a choice
  about.

This is a **separate artifact from the JSON schema above by design, not an omission from it**: the schema
is mined mechanically and holds only raw counts and per-event records (Data Principles, above); an
adoption entry is authored prose, and the schema's raw-first principle does not apply to it — the same
distinction the release-notes step draws between the two artifacts it produces (`workflow.md` §12, step
9): release notes are prose for a reader about what changed, an adoption entry is a decision a consumer
must make.

## Follow-Ups Recording (Part of Every Task Close)

Closing a Task, the Architect records the follow-ups the Task produced during its run — Tasks created
directly, mid-run, via `workflow.md` §7's follow-up path (marker label, no milestone, `status::backlog`
+ `depends-on: none`, no invented label) and naming this Task as their origin. The answer, either way, is
recorded in the closing comment itself, outside the JSON fence, next to the adoption-entry answer above
— the same reasoning applies verbatim: the knowledge belongs to the Task that hit the loose end, and the
run-end collection (`workflow.md` §11) or a later release pass only **collects** what is written down
here, it never re-derives a follow-up list from a diff or the tracker's creation log.

* **If at least one follow-up was created,** the closing comment lists each by iid and a one-line
  subject.
* **If none was created,** the closing comment states so explicitly, in one line (e.g. "no follow-ups").
  An omitted line reads as "not checked", not as "none created" — the negative answer is written down
  exactly like the positive one, the same explicit-none rule the adoption-entry answer above already
  follows, or a later collection pass cannot tell a deliberate "none" from a skipped check.
* A Task with no dispatched execution role — a pure tracker chore closed by the Architect alone — carries
  no line either way: there was no run in which a loose end could have surfaced.

## Blocked-Label Sweep (Part of Every Task Close)

Closing a Task, the Architect audits `blocked` in **both directions**, each its own single global
query — neither walk follows a link graph, and neither depends on remembering which item to start the
walk from:

* **Stuck-label skew.** Query every **open** item carrying the `blocked` label (exact query per the
  consumer's `.claude/project_params.md` label vocabulary, e.g., `state=opened&labels=blocked`) and
  re-read each one's `depends-on:` field in the description; remove `blocked` from an item only where
  **every** referenced **bare iid** is now closed **and** the item names **no opaque reference**
  (`.claude/workflow.md` §7). The sweep never removes the label on account of an opaque reference — it
  cannot know whether that upstream has actually shipped, and guessing would silently mark a live
  cross-project dependency resolved.
* **Missing-label skew.** Query every **open** item with no label filter — a label-scoped query cannot
  see this skew by construction — and read its `depends-on:` field; where at least one referenced
  **bare iid** is still open and the item does not already carry `blocked`, add the label (§3, §7 of
  `.claude/workflow.md`). This is the skew a stuck-label-only sweep leaves invisible: an item whose
  `blocked` was never applied at creation has no label for a label-scoped query to find. **Consider only
  bare iids here.** TRAP: an open item that names an opaque reference and carries no `blocked` label is
  **not** a skew — it is the Architect having cleared it deliberately (`.claude/workflow.md` §3's
  hand-clear). A sweep that re-added the label there would undo that manual clear on every subsequent
  Task close, which is the same class of silent erasure this Task exists to remove, only mirrored.

This traversal is **link-discipline-independent and self-auditing on the bare-iid half of both skews**:
an open item still carrying `blocked` whose bare-iid dependencies are all closed and which names no
opaque reference, or an open item with a live bare-iid dependency and no `blocked` label, is by
definition a procedure violation, not a lookup miss. The global-query form removes the dependence on
remembering to start the walk from the right node, in either direction. **The opaque half is not covered
by this general invariant:** an open item that names an opaque reference and carries no `blocked` label
is never itself a procedure violation by this sentence's logic — whether it is a genuine skew or the
Architect's deliberate hand-clear is exactly what the Missing-label skew's TRAP paragraph above already
distinguishes, not something this closing sentence re-derives.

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
* **Severity thread-tag wiring** — which of the canonical `[Severity: Blocker | Critical | Major |
  Minor]` and bare `[Blocker]` / `[Critical]` / `[Major]` / `[Minor]` (optionally `[bug]`-prefixed for
  QA) forms a project's roles actually emit in MR discussion threads. A consumer pins the form its
  roles write, but mining accepts either shape — the binding narrows what is written, it does not
  define what is accepted. Pinned in the Reviewer and QA `project_patterns.md` respectively.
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

<!-- VENDORED from agent-core@v2.0.2 — do not edit here; open a task in agent-core -->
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
short human-readable summary (table) followed by a fenced JSON block. **The JSON Schema for this
document ships with the mcp-gitlab server** (`tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`,
lands at `.claude/tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json` in a consumer that has
vendored the `tooling` layer, since `kekrop-lab/agent-core/instructions`'s own Task #254) — the shape
below is illustrative prose, kept consistent with that file by hand; the schema file is the one place
the shape is actually defined, not re-derived per consumer. A consumer that has not vendored the
`tooling` layer has no such file and keeps reading the shape from this prose alone, exactly as before.
The report is **dashboard-first**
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
    {"seq": 1, "role": "coder", "kind": "initial", "model": {"family": "sonnet", "id": "sonnet-5"},
     "started": "...", "ended": "...",
     "input": 62, "output": 2794, "cache_read": 1944877, "cache_write": 76625,
     "cache_write_1h": 0, "tokens": 2024358}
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

**`dispatches[]` token fields, since `kekrop-lab/agent-core/instructions`'s own Task #245.** `input`
(fresh, uncached input tokens), `output`, `cache_read`, `cache_write` and `cache_write_1h` (the
1-hour-TTL subset of `cache_write`, priced 2x against the 5-minute-TTL default's 1.25x — carried
separately only because the source data has it and a local transcript does not survive forever; a
consumer that does not care ignores it and reads `cache_write` alone) are **additive** to schema
`kekrop-task-report/1` — no version bump, since a mining consumer already ignores fields it does not
recognize. `tokens` itself is **redefined**, within the same schema version rather than a new one, as
the measured total `input + output + cache_read + cache_write` (`cache_write` already includes
`cache_write_1h`; it is not summed again). This is a deliberate change of `tokens`' own meaning, not a
field added beside an unchanged one: the figure the schema recorded before this Task was never a billed
volume — measured, on one real dispatch (`kekrop-lab/agent-core/instructions`'s own Task #239, coder,
initial), at roughly 1/23rd of actual usage (`88,005` recorded vs. `2,024,358` measured: input 62,
output 2,794, cache_read 1,944,877, cache_write 76,625 — API pricing charges these four populations at
rates that differ by up to 50x, so a blended guess and a measured sum are not the same kind of number).
**The redefinition therefore needs its own disambiguator, since the additive fields' "no version bump"
rationale does not extend to it — an existing field a consumer already reads, not a new one it can
choose to ignore:** a consumer tells which of the two meanings a given `dispatches[]` entry's `tokens`
carries by checking whether the sibling `input`/`output`/`cache_read`/`cache_write` fields are present
on that same entry at all — their total absence marks a report that predates this redefinition (the
old, differently-scaled figure, never comparable to the new one); their presence — populated together,
or `null` together per the rule below — marks a report already using the new, measured meaning. Where
the split cannot be measured for a given dispatch, every one of these fields — including `tokens` — is
`null`, never the old, differently-scaled figure: a field that silently carries two incommensurable
meanings across entries is worse than an honest gap (`AGENTS.md` Part 1 §3, zero hallucination).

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

* **Recorded live — only `dispatches[]`'s `role`/`kind`/`model`/`started`/`ended`.** Role, `kind`
  (`initial`/`rework`), model and the dispatch window are known only to the orchestrating Architect at
  dispatch time, so they are captured **as they happen**: at the Task's **first dispatch** the Architect
  creates a draft comment on the Task carrying the schema with `"draft": true`; **every subsequent
  dispatch appends a new entry to `dispatches`** (edit-in-place via the GitLab notes API).
  **`role`/`kind`/`model`/`started` are known the moment a dispatch actually fires — before it returns —
  and are appended right then; `ended` genuinely is not known yet at that moment and MAY be left open
  (absent/`null`) rather than forcing the append to wait until the dispatch returns** (since
  `kekrop-lab/agent-core/instructions`'s own Task #302): waiting for `ended` before ever writing the entry
  re-creates the exact failure this live-capture beat exists to prevent — if the orchestrating session
  dies while the dispatch is still running, nothing was ever recorded at all. Once a dispatch returns, its
  entry's `ended` is closed in place — corrected, never re-appended as a second entry — the same tool
  operation that later merges in the measured token split (next bullet); a consumer that vendors the
  `tooling` layer performs both corrections with `report_patch_dispatch` (`docs/mcp-gitlab.md`), identified
  by the entry's own `seq`.

* **The token fields are not part of that live capture — they are measured after the fact, from the
  dispatched session's own local transcript.** The orchestrating Architect never observes the split at
  dispatch time: the Agent tool result it receives carries no token accounting at all, only the
  dispatched session's own text output. `input`/`output`/`cache_read`/`cache_write`/`cache_write_1h` and
  `tokens` (redefined above as their measured sum) are therefore populated by a separate, later
  measurement step that reads the dispatched session's local transcript, and merged into the entry already
  appended live for that same dispatch (never a new entry) — a consumer that vendors the `tooling` layer
  performs this merge with the same `report_patch_dispatch` mentioned above. Where no transcript can be
  measured for a dispatch (a legacy entry predating this capability, the manual `/clear`-per-role flow,
  a transcript that no longer exists locally), every one of these fields — including `tokens` — is
  `null`, an honest absence, never invented (see `AGENTS.md` Part 1 §3 zero-hallucination) and never the
  old, differently-scaled figure. Legacy/manual gaps anywhere else in the schema stay `null` for the
  same reason.

* **The measuring procedure — `tooling/mine-dispatch-tokens.cjs` (since
  `kekrop-lab/agent-core/instructions`'s own Task #246).** This portable model defines only which
  fields `dispatches[]` carries and where the values come from; a consumer that vendors the `tooling`
  layer gets the miner itself, not a re-derivation of this procedure per project.
  * **Attribution is EXACT, never time-window based.** The split lives in two LOCAL transcripts: the
    orchestrating session's own **parent** transcript, which ties a dispatched agent's `agentId` to the
    dispatch label the Architect actually used at dispatch time (`<role> · #<iid> · <subject>`,
    including a `rework r<N>` subject for rework) via a `<task-notification>` block; and that agent's
    own **sub-agent** transcript, keyed by the SAME `agentId`, which carries the token usage. A
    time-window match (bucketing by wall-clock overlap instead of the exact `agentId` join) is
    deliberately never used: a parallel dispatch round lands several different dispatches inside the
    same window, which a window match cannot tell apart.
  * **Dedup by `message.id`.** The same message can appear on more than one line of a sub-agent
    transcript — a partial/streaming checkpoint, then the final line carrying the completed usage — and
    summing every line inflates the totals. The miner keeps only the last usage record seen for a given
    `message.id` (transcript file order is chronological), never sums duplicates.
  * **Skip, never spread.** An agent the parent transcript's notifications cannot attribute to any
    `<role> · #<iid> · <subject>` label (a plain research subagent, a notification that never fires, a
    transcript the miner cannot find) is skipped for merging into a report — never folded into another
    dispatch's totals as a guessed remainder, and never silently dropped either: the miner reports it as
    a count (and lists its `agentId`), so an operator can see how much of the local transcript set was
    left unattributed rather than assuming every agent was accounted for.
  * **Raw counts only.** The miner emits `input`/`output`/`cache_read`/`cache_write`/`cache_write_1h`
    and each agent's own first/last timestamp — never a rate, a currency figure, or a cost estimate;
    that downstream computation, like every other in this file's Data Principles, stays outside the
    mined record.
  * **Ordering onto an existing report's `dispatches[]`.** Where a Task has more than one dispatch
    attributable to it in a session (an initial dispatch plus one or more reworks), the mined entries
    map onto the report's own `dispatches[]` list by **(role, kind, order) within the Task** — not by
    timestamp proximity to a guessed round boundary: the same `role`+`kind` pair can legitimately repeat
    (e.g. two rework rounds by the same role), so the position within that Task's own dispatch sequence,
    not a bare `role`+`kind` match, is what disambiguates which mined entry updates which existing
    entry.
  * **Machine-local, never a CI step.** These transcripts exist only on the machine that ran the
    dispatch (`~/.claude/projects/...` locally) and are never present in a CI job's own filesystem — the
    miner is a local, read-only, on-demand tool, run by the Architect on that machine at close time
    (or, for a backfill, over many sessions on that machine at once), never wired into a pipeline.

* **At close, the Architect finalizes** the draft into the closing report: fills in every mined field,
  sets `mr`, and flips `"draft": false`. **Finalizing refuses while any `dispatches[]` entry still has
  an open window (`ended` absent/`null`), naming the offending `seq`(s)** — since
  `kekrop-lab/agent-core/instructions`'s own Task #302, MR !331 review round 1: once `draft` flips to
  `false`, the tool that closes a window (`report_patch_dispatch`) refuses forever on an already-
  finalized report, so an entry left open past this point could never be closed again — the exact class
  of "known but nowhere to go" data this schema's Data Principles exist to prevent, simply relocated
  from append time to finalize time rather than fixed. Refusing here, instead of letting it through,
  keeps "finalized" meaning "complete" and turns an otherwise unfixable state into an actionable error
  at the one moment the Architect can still call `report_patch_dispatch` and close it.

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
If so, the Architect **removes the parent's current `issue::*` classifier and adds `issue::resolved`** —
the classifier the project's `issue::*` vocabulary provides for a resolved Issue — **in the same coupled
call**, closes the Issue too, and **names that closure explicitly in the close report**.

* **Children are enumerated via the hierarchy widget, never REST `issues/<iid>/links`** — the REST
  link endpoint returns only `RELATED` links, never hierarchy children.
* **A Task with no parent, or a parent that still has open children left, means this step does nothing
  — silently.** That is the ordinary outcome for most Task closes, not a warning to raise.
* **The label mutation is the same coupled remove+advance `.claude/workflow.md` §3's Task handoff
  mechanic already prescribes for a status-family transition**, applied to the Issue's `issue::*`
  family instead of a Task's `status::*` family: one call naming both a `remove_labels` value that is
  the Issue's prior `issue::*` classifier and an `add_labels` value of `issue::resolved`. **This is not
  the additive-only rule getting in the way:** that rule (`.claude/workflow.md` §3) forbids a full-set
  `labels=` replacement, which silently clobbers every other label already on the item — it does not
  forbid an explicit `remove_labels` naming exactly the classifier being superseded, which is exactly
  what a status-family transition needs. Adding `issue::resolved` without removing the Issue's prior
  `issue::backlog` / `issue::planned` leaves the Issue carrying two `issue::*` labels at once — the
  "exactly one `issue::*` per Issue" structural rule violated one Issue at a time. Never a full-set
  label replacement either way.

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

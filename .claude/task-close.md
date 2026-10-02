<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->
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
vendored the `tooling` layer) — the shape
below is illustrative prose, kept consistent with that file by hand; the schema file is the one place
the shape is actually defined, not re-derived per consumer. **The schema file is now the RUNTIME
authority for that shape, not merely a document kept consistent with the code by hand**
(`docs/decisions/task-close.md` carries the full decision record): every report write path
(`report_open`, `report_append_dispatch`, `report_patch_dispatch`,
`report_finalize`, `report_correct_mined_fields`, `report_correct_authored_text`,
`report_correct_dispatch_entry`, `report_correct_branch`) goes through ONE chokepoint, `tools/lib/report-persist.cjs`'s
`persistReport`, which validates the assembled document against the base schema — via
`tools/lib/report-schema-store.cjs`, itself validated through `schema-validate.cjs`'s own narrow-dialect
engine (the identical engine that already enforces every MCP tool's own `inputSchema`) — before
ever rendering or writing the note; a non-conforming document is refused, never persisted. A second
shipped schema document, `kekrop-task-report-1-finalized.schema.json`, composes onto the base file via
`allOf` + a local `$ref` and adds only a stricter `required` list — the completeness profile a report
must additionally satisfy once `draft` is `false`. A consumer that has not vendored the `tooling` layer
has no such file and keeps reading the shape from this prose alone, exactly as before.
The report is **dashboard-first**
— it is built from the JSON blocks alone, never by parsing the prose. Every report carries the parent
Issue identifier (or `null` if the Task is standalone) so per-Issue roll-ups need no guessing. The
schema reserves `"backfill": true` for a possible later change of mind, but the standing stance is
**NO backfill** — telemetry starts from adoption, older closed Tasks get no retroactive report.

**The report carries machine data and nothing else.** Every field the schema defines, mined or
live-recorded, is a number, a string drawn from a closed shape (a stage name, a status, a model id), or
a nested record built from those. `report_finalize`
**mines the six GitLab-side fields itself** (`route`/`timing`/`review`/`qa`/`pipelines`/`code` —
`resource_label_events`, MR discussions, the pipelines API, and a branch-diff compare, the same tracker
surfaces the "Mined at close" bullet below names) rather than accepting them as caller-computed
arguments — a decision that withdrew an earlier design under which this tool only *validated* what a
caller supplied and never computed anything itself; see `docs/decisions/task-close.md` for why that
earlier design held only as long as the mining lived genuinely outside this tool, and became the cause
of the very defect it was meant to prevent once "outside" turned out to mean an agent's own memory
rather than a verifiable computation. `report_finalize` validates every mined value's shape GENERICALLY
against the shipped JSON Schema (via `tools/lib/report-schema.cjs`'s `validateMinedFields`, which reads
each field's own sub-schema out of the loaded schema file rather than a second, hand-written mirror of
it) and **refuses** a call where one of them is prose instead of the structured shape the schema
declares — naming the offending field path, what was found, and what was expected — it does not repair
or coerce what it is given; it simply no longer trusts a caller to have computed the six GitLab-side
ones correctly in the first place. A declared, named list of sub-fields (`tools/lib/report-schema.cjs`'s
`AUTHORED_SUBFIELDS`) remains caller-supplied because they are not GitLab-side facts at all: `review.cap`/
`qa.cap` are a project's own configured rework-cap policy constant (prose in that project's own docs, not
readable from the tracker), and `code.tests_added` is a caller-authored fact for the identical reason no
portable, mechanical "test method" definition exists across every stack this schema serves — see the
"Mined at close" bullet below. `code.tests_added` is, additionally, REQUIRED at `report_finalize`: an
absent value is a named refusal, never a silently missing key.

**Completeness at close.** A valid SHAPE is not the same fact as a COMPLETE
report: the shipped schema's own `required` lists only prove a key is present, never that its value is
the genuine, mined fact rather than a null standing in for one. `docs/decisions/task-close.md` carries
the full decision record; the rules themselves, each with its own comment naming why the schema dialect
cannot express it (no conditional-required keyword, no arithmetic), stay hand-coded in
`tools/lib/report-schema.cjs`:
  - `route`/`timing`/`pipelines`/`code` — every field genuinely minable from data every Task has — must
    never stay `null`, at finalize time AND at close time: `report_finalize` REFUSES, naming the field,
    unless the caller's own `assertedFields` argument supplies `{value, reason}` for it — refused
    outright when mining already produced a real value, so this is an escape for GENUINELY missing
    data, never a way to override a measured one. The reason (never the value) is persisted as an
    additive `report.assertedFields` record. The SAME non-null check is repeated independently at close
    time, so a later correction tool cannot silently reopen the gap for one of these four fields after
    finalize.
  - `review`/`qa` may be `null` only when `dispatches[]` carries no non-`finalizeUpperBound` entry for
    that role — keyed off `finalizeUpperBound` specifically, never off bare `autoClosed` (see the
    `dispatches[]` entry `autoClosed` bullet below for why the two are no longer the same test) — the
    server verifies this itself, mechanically, from the report's own `dispatches[]`.
  - `mr` may be `null` only when `outcome` is present — a report with no merge request either records a
    decision (a Task can ship a decision instead of a diff) or is missing data.
  - the token-split presence rule stays exactly as it already was in SHAPE (a non-empty `dispatches[]`
    never persists all-null with no reason recorded) — its own WRITE PATH is now entirely server-side:
    `report_finalize` resolves an unmeasured entry itself and, only when it genuinely cannot, writes
    the machine-readable `tokensUnavailable` reason itself; see the measuring-procedure section below.
  These last three rules (review/qa, mr, the token-split) are a CLOSE-time gate, deliberately not a
  write-time one: `item_close`'s own Task arm is the one place they actually run
  (`tools/lib/report-schema.cjs`'s `validateFinalizedCompleteness`, reused by `item-close.cjs`'s own
  gate) — never inside `persistReport` itself, since `report_correct_mined_fields`'s own `outcome`
  correction target exists precisely to fix an interim "mr: null, no outcome yet" report AFTER it was
  finalized but BEFORE the Task closes; a write-time refusal on every persist would foreclose that
  workflow before it could begin. The route/timing/pipelines/code non-null rule above is DIFFERENT: it
  is enforced at BOTH points, since nothing about correcting one of those four fields back to `null`
  should ever be legitimate. **Closing a Task now refuses** when it carries no report at all, when that
  report is still a draft, when it fails the shape check above, or when it fails this completeness
  check — naming the missing step or field path either way (`item_close`'s own tool description carries
  the exact wording).

**Closing is also where the Task's last handoff is accepted.** `item_close`'s
Task arm removes `handoff::done` in the SAME request as the terminal `status::*` removal — this is not
merely stranded-label recovery, it is the documented terminal acceptance of the Reviewer's approving
handoff, never a `review -> review` self-loop or an uncoupled removal elsewhere
(`docs/decisions/task-close.md` records the two rejected alternatives). A Task legitimately carries
`handoff::done` at `status::review` for the whole span between approval and the close.

**Where the knowledge exists but has no structured field to hold
it — a narrative worth keeping about how a Task actually ran — it is written as an ordinary comment
posted next to the report, on the same Task** (`comment_post`). That channel already exists, costs
nothing, and carries no length limit;
the report itself is not the place for it, and no free-text field is ever added to the schema to hold
it either.

**Two maintenance tools operate on already-stored reports, outside this procedure — neither is wired
into any role's routine duties, any release-checklist step, or any slash command; both are
human-invoked, occasional, decision-gated.** A report that somehow drifted from this schema after being
written (e.g. hand-edited, or written by an older consumer that never enforced it) is detected with
`tooling/report-schema-normalize.cjs --check` (read-only; a consumer that has
vendored the `tooling` layer gets it at `.claude/tooling/report-schema-normalize.cjs`) — every NEW write
now goes through `persistReport`'s own schema gate, so drift can only ever be a historical fact from
before the schema became the runtime authority, never something a live write path can still produce.
Once a project
has deliberately decided to leave some already-drifted reports as accepted historical fact rather than
repair them, `--check` reads a checked-in baseline file by default and reports only drift SINCE that
accepted state — never the same unchanging headline forever, which trains readers to stop reading it.
The full, unfiltered picture stays one flag away (`--full`), and a baseline entry is only ever added by
a separate, explicit command (`--dump-baseline`) whose output is an ordinary file a maintainer reviews
and commits like any other change — see that script's own header for the full mechanism. Backfilling a
report's `dispatches[]` token split from a whole local transcript set, across every session it took to
produce them, is `tooling/backfill-dispatch-tokens.cjs`.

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
     "agent_id": "agent-a1b2c3", "session_id": "session-d4e5f6",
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
           "modules": ["<module>"], "tests_added": 7},
  "outcome": null,
  "assertedFields": null,
  "adoptionEntryText": "...", "followUpsText": "..."
}
```

**`assertedFields`.** Additive, optional — absent-as-null unless `report_finalize`'s own
`assertedFields` argument was actually used. Maps a field name (`route`/`timing`/`pipelines`/`code` —
see "Completeness at close" above) to `{reason}` — never the value itself, which lives in that field's
own top-level slot exactly like a mined one.

**`legacyAnswersUnrecoverable`.**
Additive, optional — absent (never `false`) on every report except the small set the one-off migration
above genuinely could not recover. A report migrated from the old prose format can carry a body with
literally only ONE of `adoptionEntryText`/`followUpsText`'s two paragraph markers (a shape
`report_finalize`'s own required-both write path can never produce), and the migration refuses to guess
which answer, if either, the surviving marker belongs to. Left unmigrated, such a report would read back
`adoptionEntryText: null, followUpsText: null` through `report_get` — silently indistinguishable from a
Task that simply never recorded an answer, the exact defect class this Task exists to remove, reproduced
one layer down. This project's own one-off migration — run once, directly against its own
already-existing reports, and never vendored to any consumer — instead wrote both fields `null` PLUS
this explicit `true` marker for exactly the notes it could not recover, and `report_get` surfaces it
unconditionally — a caller reads `legacyAnswersUnrecoverable` rather than having to re-derive the
distinction from the raw note body.

**`adoptionEntryText`/`followUpsText` — ordinary fields, not a surrounding prose paragraph.**
Both are `null`/absent until `report_finalize` runs (it requires both, non-empty, every time — see the Adoption-Entry / Follow-Ups Recording sections
below), then persist as plain strings inside this same fence, escaped exactly like any other string
value here. `report_finalize` still renders a matching prose paragraph beside the fence too, but that
rendering is write-only, for a human skimming the comment — nothing ever parses it back out again; a
consumer reads the two answers back from these two fields alone. This replaced an earlier design that
stored both answers ONLY as prose paragraphs outside the fence and parsed them back out by
position — closed here rather than patched further, because one sub-shape of that prose format was
proven mathematically indistinguishable from a different, legitimate report (see
`tooling/mcp-gitlab/tools/lib/report-schema.cjs`'s own decision record on `renderReportComment`).

**`outcome` — a Task can ship a decision instead of a diff.** A real Task can investigate, conclude,
and correctly write no code at all — see `docs/decisions/task-close.md`'s "Schema Core" section for the
motivating case. `code.commits: 0` on its own reads identically to a
mid-cycle milestone assignment that simply never shipped — a mistake the reconciliation guard
(`tooling/milestone-reconcile.sh`, this file's own "Per-Project Parameters" pointer to
`core/workflow.md` §12 step 8) exists to catch. `outcome` is what tells the two apart, **mechanically**,
from the Task's own finalized report — never a label (an `absorbed` outcome carries the absorbing
Task's own iid, and a label per iid is not an option) and never a status (this project's own status
family is single-valued, states a pipeline POSITION rather than an end REASON, and — where the project
keeps no terminal `status::*` at all — carries nowhere to record it once the Task closes). Additive and
optional — absent (read as `null`) on every report finalized before this field existed, no schema
version bump, the same "a mining consumer already ignores fields it does not recognize" reasoning the
`dispatches[]` token fields below already rely on. **Populated only when `code.commits` is `0`** — an
outcome justifies the ABSENCE of a diff, so it has nothing to justify once a diff exists, and
`report_finalize` refuses one supplied alongside a positive `code.commits`. Exactly two values:
`{"value": "no-change"}` (investigated, no code was needed) or
`{"value": "absorbed", "absorbedBy": <iid>}` (the code landed on another Task's branch). A Task that was
simply decided against never reaches this field at all: it has its milestone removed and so never lands
in the reconciliation guard's "milestoned but not merged" bucket to begin with — that existing mechanism
is not duplicated here. Whether a named `absorbedBy` iid actually merged in the same release range is
verified mechanically, by `tooling/milestone-reconcile-outcome.cjs`, never taken on the strength of the
claim alone: `outcome: absorbed` is the one value that makes a claim about ANOTHER Task's own work.

**`dispatches[]` token fields.** `input`
(fresh, uncached input tokens), `output`, `cache_read`, `cache_write` and `cache_write_1h` (the
1-hour-TTL subset of `cache_write`, priced 2x against the 5-minute-TTL default's 1.25x — carried
separately only because the source data has it and a local transcript does not survive forever; a
consumer that does not care ignores it and reads `cache_write` alone) are **additive** to schema
`kekrop-task-report/1` — no version bump, since a mining consumer already ignores fields it does not
recognize. `tokens` itself is **redefined**, within the same schema version rather than a new one, as
the measured total `input + output + cache_read + cache_write` (`cache_write` already includes
`cache_write_1h`; it is not summed again). This is a deliberate change of `tokens`' own meaning, not a
field added beside an unchanged one: the figure the schema recorded before this Task was never a billed
volume — API pricing charges the four `input`/`output`/`cache_read`/`cache_write` populations at rates
that differ by up to 50x, so a blended guess and a measured sum are not the same kind of number (see
`docs/decisions/task-close.md`'s "Schema Core" section for the measured evidence this redefinition is
based on). **The redefinition therefore needs its own disambiguator, since the additive fields' "no version bump"
rationale does not extend to it — an existing field a consumer already reads, not a new one it can
choose to ignore:** a consumer tells which of the two meanings a given `dispatches[]` entry's `tokens`
carries by checking whether the sibling `input`/`output`/`cache_read`/`cache_write` fields are present
on that same entry at all — their total absence marks a report that predates this redefinition (the
old, differently-scaled figure, never comparable to the new one); their presence — populated together,
or `null` together per the rule below — marks a report already using the new, measured meaning. Where
the split cannot be measured for a given dispatch, every one of these fields — including `tokens` — is
`null`, never the old, differently-scaled figure: a field that silently carries two incommensurable
meanings across entries is worse than an honest gap (`AGENTS.md` Part 1 §3, zero hallucination).

**`dispatches[]` entry `autoClosed`.**
Additive and optional, exactly like the token fields above — absent on every entry never closed
automatically. Present, and always `true` when present, on an entry this server closed WITHOUT an
explicit `report_patch_dispatch close:true` call — TWO distinct causes, told apart by the sibling
`finalizeUpperBound` field immediately below (an earlier version of this schema only ever produced one of
the two, so `autoClosed` alone used to be enough to identify it — it is not any more):
  - **`autoClosed: true` WITHOUT `finalizeUpperBound`** — the window was still open when the NEXT round
    opened (a status transition declaring a new dispatch, or another `report_append_dispatch` call for
    the same stage — see "A round's boundaries are its status transitions" below): `ended` is a REAL
    measurement, stamped at that next round's own start, never a guess.
  - **`autoClosed: true` WITH `finalizeUpperBound: true`** — the window was still open at FINALIZE time,
    with no next round left to bound it against: `ended` is `report_finalize`'s own clock, an honest
    UPPER BOUND, never a measured end — see `finalizeUpperBound`'s own bullet below for the full account,
    including why this superseded this schema's earlier "`ended` equal to `started`" zero-length answer.
The field itself is a fact about HOW the window closed, never a duration on its own; a mining
consumer that only ever checked `autoClosed` to decide whether to trust `ended - started` must now check
`finalizeUpperBound` too — see `finalizeUpperBound`'s own bullet. Its only other effect is on
round mining, described where that mining is defined below.

**`dispatches[]` entry `finalizeUpperBound`.** Additive and optional — present and
`true` ONLY on an entry `report_finalize` itself closed because it was still open at finalize time, with
no next round left to bound it against. Always accompanied by `autoClosed: true`. Superseded this
schema's own earlier answer to the same situation ("`ended` set equal to `started`", a zero-length
window) with an honest UPPER BOUND instead — `report_finalize`'s own clock at finalize time — because a
zero-length window silently corrupted token-mining boundary attribution downstream (a zero-length window
absorbs everything from its own `started` to the transcript's end, under `mine-dispatch-tokens.cjs`'s
half-open partition rule) FAR more than an honest gap would have; see `docs/decisions/task-close.md` for
the fuller account. A report finalized BEFORE this field existed may still carry the old shape
(`autoClosed: true`, `ended === started`, no `finalizeUpperBound` at all) — existing reports are never
rewritten, this is a going-forward change only. A mining consumer excludes any entry carrying this flag
from duration statistics, exactly as it already excluded the old zero-length shape.

**`dispatches[]` entry `closeDelayed`.** Additive and optional, the same shape as `autoClosed` above —
absent on every entry whose close was never delayed. A late close inflates the honestly server-stamped
`ended` with the delay itself rather than genuine work, whatever produced it: an MCP channel outage
between a dispatch returning and `report_patch_dispatch` next being reachable is one cause, measured live
at up to ~25 minutes of downtime standing in for ~4 minutes of actual work; the orchestrator simply not
closing the window promptly, because it was busy elsewhere, is another — with no channel problem at all,
and producing the identical corruption on the report. The anti-fabrication guarantee on `started`/`ended`
(below) is **preserved, not reopened**, to fix either: `ended` still stays a value only the tool's own
clock ever writes, never a caller-supplied timestamp. A `close: true` call may instead ALSO carry
`closeDelayed`, an object naming the CAUSE from a closed set (`channel-outage` / `orchestrator-delay` /
`other`) plus a mandatory non-empty `reason` — never inferred by the tool, which has no independent way
to know why a close was late, the same "caller-asserted, never silent" shape `tokensUnavailable`'s own
original design used before it became a server-computed field — persisted onto the entry so a mining
consumer can exclude that window from duration statistics
instead of averaging a lie, rather than being made caller-editable. Naming the cause from a closed set,
rather than a bare reason string, matters because a marker that only ever covered one of the known causes
teaches a reader to treat its absence as "the duration is fine" — exactly the wrong inference once a
second cause producing the identical corruption is known. Accepted only together with `close: true` in
the same call: the only moment an operator actually learns a close was late is exactly when the tool
becomes reachable again to close the window, so there is no legitimate standalone use for the marker on
an entry not being closed right now. The field makes the recorded window **readable as unreliable, never
editable** — the "Done when" bullet this field's own origin Issue named is satisfied by that distinction,
not by widening `started`/`ended`'s own uncorrectable guarantee. No AUTHORITATIVE, deterministic
mechanical verdict can catch an undermarked late close: the server sees only the instant
`report_patch_dispatch` is actually called, never the instant the dispatched sub-session actually
returned, so it has no independent ground truth to render a binding judgment on whether a given window's
duration is plausible — only the orchestrator, from the notification that woke it, ever knows that
instant, and this field can only ever be as honest as the caller who sets it. That narrower claim leaves
explicitly OPEN, not rejected, a separate and genuinely different class: a non-binding heuristic
detector — never blocking `report_finalize`, never rewriting `started`/`ended`/`closeDelayed` — that
flags an anomalously long window carrying no `closeDelayed` as a candidate for a human to look at.
Whether such a detector is worth building, and what signal would actually discriminate a genuine late
close from a genuinely long dispatch, is undecided; see `docs/decisions/task-close.md` for the reasoning
behind leaving it open rather than folding it into the impossibility claim above.

**Per-role time attribution: a role logs its own spent time, under its own identity; a write under the
closing identity is a marked fallback.** GitLab attributes a timelog to whichever identity actually made
the `add_spent_time` call — so for GitLab's own time report to show each role's work under that role's own
account, the role itself has to be the one making the call, not an orchestrator relaying it on the role's
behalf. The execution role's own end-of-dispatch signal therefore ALSO posts `add_spent_time` for every
one of its own `dispatches[]` windows not yet accounted for, under its own credential, and reports back
which window(s) it billed. **The role touches nothing else to do this** — in particular, it never edits
the report note itself: that note belongs to whichever identity opened it (ordinarily the closing/
orchestrating identity), and a note may only be edited by its own author. A role's signal is not refused
or retried over this — it simply never attempts the edit.

**The label add and the billing call are two separate network requests, and their order is a real,
load-bearing choice, not an implementation detail.** They cannot be made atomic, so "the label is present"
never *guarantees* "the time was billed" — that implication only ever holds in ONE direction, chosen by
which request goes first, never both. The signal marks its own tracker label FIRST, and only THEN attempts
its own billing call. This is deliberate, and closes a double-bill by construction rather than by
convention: a retried signal always checks its own label first and, finding it already present, never
attempts the billing call a second time — so a label PUT that itself fails leaves nothing billed at all,
and the natural retry (the label still absent) bills exactly once. The opposite order — bill first, label
second — was tried and rejected: it makes the SAME retry double-bill instead, because a label PUT failing
*after* a successful bill leaves the caller with no way to learn billing already happened, and the only
sane response to a failed call is to retry it.

**SUPERSEDED — kept for history, not deleted (see below for the current answer).** Reconciling a signal's
own history against tracker events (below) therefore has to look strictly further back than the instant
its own current call began, never at a value derived after its own label lands — otherwise it would
mistake its own just-added event for an earlier one and corrupt every first-ever signal, not only a
retried one. This "instant its own current call began" was, for one design generation, a value read from
the SIGNALLING PROCESS'S OWN clock, compared directly against a timestamp the tracker itself stamped on
its own event — an unstated, unmeasured assumption that the two clocks agree closely enough (within the
label request's own round trip) to compare at all, correct only on a deployment where both happen to run
on the same machine.

**Current answer: no clock comparison, of any kind, at all.** A signal reads its own Task's tracker
history ONCE, strictly BEFORE it makes its own current label-add request — never after, and never mixed
with a value derived from either process's own clock. "An earlier signal" then means nothing more than
"present in the snapshot read before this call changed anything" — a plain set-membership fact, decided
entirely by which events the tracker's own history already held at read time. This call's own about-to-be
-added event cannot possibly be in a snapshot taken before it exists, so it is excluded by construction,
never by a boundary two unsynchronized clocks could straddle the wrong way. The billing call still runs
strictly AFTER the label lands (the paragraph above, unchanged): reading history first and billing last
are two different steps and do not conflict — the read supplies data the later billing step consults, it
performs no mutation of its own and is never itself the operation whose ordering against the label matters.

**The shortfall this ordering accepts, and how it is recovered, rather than lost.** Billing-second means a
billing call can still fail genuinely — after its own label has already landed. When that happens, the
signal reports plainly, in its own result, that this window was NOT billed; the identity that owns the
report note never marks such a window as accounted for. Left there, this would silently defeat the
reconciliation described below: that window now carries a genuine tracker event inside its own span with
no successful bill behind it, exactly the shape reconciliation elsewhere reads as proof of an *earlier*
bill. The fix is a THIRD, distinct marker — neither "billed" nor its plain absence — recording that this
specific window's own billing attempt was made and genuinely failed. A reconciliation step that finds this
marker on a window never reads its own tracker event as proof of a prior bill; it treats the window as a
genuine, still-open shortfall and lets the fallback below recover it, under the closing identity's own
credential, exactly as it already recovers a window nobody ever attempted to bill at all.

**`dispatches[]` entry `timeLogged`.** Additive and optional — absent on every entry whose window's time
has never actually been placed on the report as accounted for. Shape: `{seconds, at}` — `seconds` is the
duration actually billed, `at` is the marking tool's own clock, stamped the instant the marker itself is
written — never a caller-supplied timestamp, the same guarantee `started`/`ended` already carry. This
marker is written ONLY by the identity that owns the report note — never by the signalling role itself —
at the moment it next acts on that role's handoff: the owning identity reads back, from the role's own
signal, exactly which window(s) were billed and places `timeLogged` for each. **A repeated signal against
a Task that already carries the requested label sends no redundant call of any kind, so replaying the
identical signal never double-bills.** That alone is not the whole of repeat-call protection, though — see
below for the hazard it does NOT cover.

A signal covers not only a role's current open window but every earlier CLOSED window of that same role
never yet marked as accounted for: a dispatch that died mid-round, re-dispatched later, is timed
retroactively at a LATER signal instead of being left permanently untimed, and only that role's own
entries are ever candidates — GitLab attributes a timelog to the authenticated caller, so a role never
bills another role's window this way.

**The hazard a bare "already marked?" check on a CLOSED candidate cannot resolve on its own, and why every
CLOSED candidate is reconciled against label-event history before being billed.** A window can be closed —
given a real `ended`, by an ordinary, already-documented mechanism (a status move that opens the next
round, or an additional round of the same stage) — by something OTHER than the identity that owns the
report note accepting the role's handoff. When that happens, the window carries no `timeLogged` marker at
all, yet it may already have been billed: the role's own earlier signal for that very window (an escalated
question is exactly such a signal — it bills the window while still open, then the window closes later,
once the escalation is resolved and the round moves on) already posted `add_spent_time` for it. A later
signal's own candidate list cannot tell that shape apart from the genuinely un-billed one (a dispatch that
died before ever signalling at all) by the marker alone — both read as "closed, unmarked". The fix: before
billing an already-CLOSED candidate, check the Task's own label-event history for a prior end-of-dispatch
signal from this same role landing inside that window's own span, and leave the window **unconfirmed**
— never billed — when one is found, or when that history cannot be read at all. Only a window with
no such signal in its own history is genuinely safe to bill. This reconciliation runs in exactly this one
shape wherever a CLOSED, unmarked candidate is about to be billed — the role's own end-of-dispatch signal
applies it to its own backfill candidates; the fallback below applies the identical technique a second
time, independently, for windows that never reach a role-side signal at all before the Task closes. **A
window carrying the distinct "billing attempt failed" marker (above) is the one exception to this whole
check:** its own tracker event is known, not merely suspected, to have landed with no successful bill
behind it, so this reconciliation is skipped for it entirely and it goes straight to billing — treating it
as "unconfirmed" over a fact already established would only ever repeat the loss the marker exists to
prevent.

**The identical hazard reaches a STILL-OPEN window too — through ordinary, already-documented behaviour,
not only through a window that has already closed.** A role that raises an ambiguity and is dispatched
onward to keep working the SAME stage, without an intervening status move, keeps working under the SAME
`dispatches[]` entry — nothing closes it, so the entry the role's later, ordinary end-of-dispatch signal
finds is not merely unmarked, it is the SAME open entry an EARLIER signal already billed once, from its own
start. Billing a still-open candidate from its own recorded start every time would double it exactly the
same way a bare "already marked?" check double-bills a closed one — the two are the same hazard wearing two
different shapes, and both need reconciliation, not only the closed one. The two shapes deliberately do
NOT take the same answer, though: an open window is never marked unconfirmed the way a closed one is —
doing so would permanently drop the ENTIRE remaining span of a round genuinely still in progress, and the
fallback below would never recover it either, since it would see the identical prior signal and treat the
window as already accounted for. Instead: before billing a still-open candidate, look for the LATEST prior
end-of-dispatch signal of this same role that already landed at or after this window's own recorded start;
if one exists, bill only the INCREMENT since that instant, never the window's full span again. **The
accepted trade, stated plainly:** if that EARLIER post itself had silently failed, billing from its own
instant forward loses that earlier slice permanently — nothing revisits it, because the evidence this
reconciliation reads is the signal itself, never the outcome of the post it triggered. This is the same
conservative direction taken everywhere in this design: never bill a window twice, accept billing one
narrower than the true span when, and only when, an earlier attempt cannot be confirmed to have failed.

**The fallback: a window whose own role billed it, or never got the chance to, but whose accounting was
never confirmed by the note's own owner.** The identity that owns the report note is not guaranteed to
ever act on a given handoff — the process making that decision can die, or a Task's own terminal round can
close without an intervening acceptance step at all — so a CLOSED window can reach the Task's own close
still unmarked either way: genuinely never billed by any identity, or billed by its own role with the
confirmation step simply never having run. These two are told apart, not guessed at, at close time, the
same way and for the same reason as above: a window whose own label-event history shows the role's
end-of-dispatch signal already landed inside that window's own span is left **unconfirmed** — its time
stays honestly unwritten rather than risking a second `add_spent_time` call for a window already billed —
while a window with no such signal at all is genuinely a confirmed dead end, and is written, under the
CLOSING identity's own credential, as a marked fallback: the timelog's own human-readable text says
plainly that this is another role's time, logged here because that role's own accounting was never
confirmed. This fallback write is itself the one place a TWO-PHASE lock still applies — `timeLoggedPending`
(the same `{seconds, at}` shape, written BEFORE the `add_spent_time` call, promoted to `timeLogged` only
after it lands) — because, unlike placing a marker from an already-confirmed fact, this write IS the
irreversible side effect and needs its own crash protection: an entry left `timeLoggedPending` with no
`timeLogged` is never re-POSTed by a later close attempt, only the promotion is retried, using the lock's
own already-known `seconds`. GitLab's own per-person breakdown is wrong for that one fallback entry as a
result — a stated, accepted trade, not an oversight — while the Task's own TOTAL `timeSpent` still becomes
correct either way; the real executing role is never lost, it stays on the entry itself. Never guessing
when neither shape above can be established with confidence is the same direction this whole mechanism
already takes: an honest gap is preferred over a risked double count. **What "time spent" measures either
way is wall-clock, not effort:** every figure this marker ever records is a dispatch window's own
`started`..`ended` span — queue time and any parked interval included, never only the time actually spent
working — so a project reading GitLab's own time-tracking totals off a Task should record that definition
somewhere a tracker reader meets it, not only where a reader of this code would.

## Data Principles

**Raw-first principle.** The report stores **raw counts and per-event records, never derived
ratios/aggregates** — per-Issue roll-ups, cost, first-pass yield, trend lines are all computed
downstream by reporting tooling from these raw fields, not pre-computed into the comment. Every field
is either **mined at close** or **recorded live**, never both, and never guessed:

* **Mined at close, from the tracker itself — nothing tracked live for these.** `report_finalize`
  itself mines these, directly from GitLab, the instant it runs — a consumer that vendors
  the `tooling` layer gets this mining built into the tool; a consumer that has not vendored it keeps
  computing these by hand, exactly as every consumer did before this mining existed:
  * MR discussions → per-round review/QA thread counts and `by_severity`, via severity thread-tag
    conventions. The mined shapes are the canonical `[Severity: Blocker | Critical | Major | Minor]`
    and the bare `[Blocker]` / `[Critical]` / `[Major]` / `[Minor]` form, either one optionally carrying
    a `[bug]` prefix for QA; the level word is matched case-insensitively, not against one exact
    literal. Project-specific bindings (which of these forms a project's roles actually emit) live in
    the consumer's reviewer/QA `project_patterns.md`. Threads are bucketed into `review.rounds` /
    `qa.rounds` entries by their creation timestamps against the reviewer/QA dispatch windows already
    recorded live in `dispatches` (one round per dispatch window, never a total) — **except a window
    `report_finalize` itself marked `finalizeUpperBound: true` (see the finalizing
    bullet below): that window was never actually worked, so it produces no `review.rounds` /
    `qa.rounds` element at all**, never a round of zeros standing in for a review/QA pass that never
    happened. A window `autoClosed: true` WITHOUT `finalizeUpperBound` — closed because the NEXT round's
    own opening act started (never a guess: the next
    round's own start genuinely is this round's own end) — is a REAL, live dispatch and DOES still mine a
    round; only the guessed-bound shape is excluded. A whole role never dispatched
    at all (its own `dispatches[]` role never appears) mines as `review`/`qa: null` — "this section does
    not apply", a different fact from a role that WAS dispatched and found zero threads (`rounds: []`).
    `review.cap`/`qa.cap` are the one sub-field mining does not touch — a project's own configured
    rework-cap constant is not a GitLab-side fact, so it stays caller-supplied.
  * Pipelines API → the `pipelines` list, one record per run (`id`/`kind`/`status`/`seconds`), never
    pre-aggregated into `runs`/`failed`/totals. `kind` is GitLab's own pipeline `source` field
    translated to this schema's closed `branch`/`mr` enum: `source === "merge_request_event"` mines as
    `"mr"`, every other source as `"branch"`.
  * Task branch diff against its merge-base with the default branch → `commits` / `loc_added` /
    `loc_removed` / `modules`, mechanically (added/removed unified-diff line counts, and each changed
    file's own top-level path segment). **`tests_added` ("net-new test methods, a mechanical count off
    the diff") is deliberately never mined** — no portable, mechanical definition of "test method"
    exists across every stack this schema serves (a project whose own test files are single hand-rolled
    scripts, never a suite of discrete methods, has no such unit to count at all); inventing a
    per-project heuristic here would be exactly the guessed fact this file's own "never guessed"
    sentence above forbids. It IS, however, a caller-authored fact `report_finalize` REQUIRES at finalize
    time (`tools/lib/report-schema.cjs`'s `AUTHORED_SUBFIELDS` declaration): an absent value is a named
    refusal, never a silently missing key, because "nobody counted" is no longer a representable
    state — the caller counts the test methods the diff adds and passes that number, or passes `0` when
    the project has none. **Which counting rule to apply is a per-project fact, never a portable one** —
    each consumer records its own rule in its own `project_patterns.md` (agent-core's own rule, always
    `0`, lives in `.claude/skills/architect/project_patterns.md`). `report_correct_mined_fields` remains
    the path for fixing an already-finalized report's `tests_added` after the fact — this stays
    unchanged.
  * Task's `resource_label_events` (status-change timestamps) → `route`, `stage_seconds` and
    `awaiting_answer` parks/`seconds`. A FULLY ELAPSED status segment (a label `add` paired with a
    later `remove` of the same name) contributes its measured span. **`timing.closed`, and the Task's
    own CURRENTLY ACTIVE segment at finalize time, are ALSO mined.** `report_finalize` reads the Task
    item's own `closed_at` when it is already closed at the moment finalize runs, and otherwise stamps
    its own clock: finalizing normally happens before the separate `item_close` step that actually
    closes the Task, so the true closing instant does not usually exist yet, and the tool's own clock
    is the closest available fact — off by no more than the few seconds between the two steps. The
    identical instant closes the Task's own still-open status segment too, so `stage_seconds` carries a
    real (if occasionally slightly early) figure for the final stage rather than omitting it.
    `timing.closed` is therefore populated on every report a current `report_finalize` produces; an
    older report with `closed` still absent needs `report_correct_mined_fields` to fill it in by hand.
  * **A mined number that comes back empty is written as `0`, never `null`.** Zero review rounds means
    `review.cap`/`review.rounds` entries carry `0` counts (or `rounds: []`), not `null` standing in for
    "nothing to report" — `null` there is refused by `report_finalize`'s own schema validation, naming
    the field path. This is narrower than, and does not extend to, the `dispatches[]` token-split
    carve-out described below: `input`/`output`/`cache_read`/`cache_write`/`cache_write_1h`/`tokens`
    stay genuinely nullable because "unmeasured" and "measured zero" are different facts there; no
    mined field has that same carve-out.

* **Recorded live — only `dispatches[]`'s `role`/`kind`/`model`/`agent_id`/`session_id`/`started`/`ended`.**
  Role, `kind` (`initial`/`rework`) and model are known only to the orchestrating Architect at dispatch
  time, so they
  are captured **as they happen**: at the Task's **first dispatch** the Architect creates a draft comment
  on the Task carrying the schema with `"draft": true`; **every subsequent dispatch appends a new entry to
  `dispatches`** (edit-in-place via the GitLab notes API). **`agent_id` is recorded the same live way, and
  is REQUIRED at append time — `report_append_dispatch` refuses an entry omitting it.** It is additive and
  optional on the DOCUMENT (a report finalized before this field existed carries none, no schema version
  bump — the identical already-established pattern this file's own "mined number that comes back empty"
  bullet and `closeDelayed` both already set) while being mandatory on this write path going forward; the
  two facts hold together, not in tension. The Architect already has it in hand at every dispatch — it is
  what the sub-session spawn/resume call itself returns — so recording it costs nothing beyond passing a
  value already read. **`session_id` is DIFFERENT: it is never caller input at all.** The MCP server derives
  it itself, from its own local session identifier — the same one that names its own transcript directory
  on disk — rather than trusting a value an orchestrating role types by hand: a role-typed value was
  measured, on a real Task, to carry a harness-shaped identifier naming no local session at all, identical
  across every dispatch regardless of which sub-session actually ran, silently defeating the agent-scoped
  join below. A caller that still supplies one is never refused for it — the value is simply ignored — and
  an unavailable identifier persists honestly as `null` rather than an invented value, with a named warning
  in the tool's own result. **That `null` is ITSELF ambiguous without one more fact, stated explicitly rather
  than left implicit: an entry whose `session_id` reads `null` because the server genuinely could not derive
  one also carries `session_id_unavailable: true` — additive, present only when true, absent on every entry
  finalized before this fact was ever recorded — DISTINCT from the older, unrelated shape of a report
  finalized before `session_id` existed at all (which also has no `agent_id`, and so is never reachable by
  the agent-scoped resolution below regardless).** This distinction exists for exactly one purpose, and the
  resolver applies it exactly that narrowly, never more broadly: an entry's own precise per-line journal
  match (an exact `agent_id`, and a `session_id` that is either a real recorded match or likewise `null` on
  both sides) is safe and stays fully available REGARDLESS of this marker — it is a per-line fact read
  directly off already-recorded data, never a filesystem search. Only the ONE genuinely risky lookup — a
  filesystem scan for "every local session this machine holds" that a merely-absent `session_id` would
  otherwise licence — is skipped when this marker is present, never the safe match. A measured regression,
  not a hypothetical one, is exactly what closing only the risky half and leaving the safe half open
  corrects for: an earlier, broader attempt that skipped BOTH halves for any marked entry threw away the
  safe match too, silently degrading a precise resolution to a weaker role/task join capable of picking the
  wrong dispatch entirely; the corrected, narrower rule now closes the widening hole without paying that
  cost. `report_finalize`'s own resolver (`tools/lib/token-split-resolve.cjs`) PREFERS this recorded pair,
  for any entry that has it, over the label-parsing/notification join it still uses, unchanged, as the
  fallback for an entry it cannot resolve this way — see that module's own "Step 0" for the exact
  mechanics, and its header for the honest limit this recorded pair alone does not close (one
  `agent_id` still serves every round of a resumed sub-session; only the pair with chronological order
  identifies a round, and only the local journal's own per-round delta computation turns that into a
  per-round number). **The dispatch window itself —
  `started`/`ended` — is stamped by the tool, never composed by hand** (see
  `docs/decisions/task-close.md`'s "Data Principles" section for why an earlier, weaker design was
  replaced): `report_append_dispatch` stamps `started` from its own clock, at the instant the call is
  handled, and `report_patch_dispatch` later stamps `ended` the same way; a caller-supplied `started` or
  `ended` is refused outright, the same way any other stray key on the entry is. `role`/`kind`/`model`
  are known the
  moment a dispatch actually fires — before it returns — and are appended right then, with the window left
  open (`ended` always `null` at append time) rather than forcing the append to wait until the dispatch
  returns: waiting for `ended` before ever
  writing the entry re-creates the exact failure this live-capture beat exists to prevent — if the
  orchestrating session dies while the dispatch is still running, nothing was ever recorded at all. Once a
  dispatch returns, its entry's `ended` is closed in place — corrected, never re-appended as a second
  entry, and stamped the same way `started` was (this tool's own clock, never a caller-supplied value) —
  the same tool operation that later merges in the measured token split (next bullet); a consumer that
  vendors the `tooling` layer requests both corrections with `report_patch_dispatch` (`docs/mcp-gitlab.md`,
  a boolean `close: true` to close the window), identified by the entry's own `seq`. A window already
  written wrongly, on a report already finalized, has no repair path at all: `started`/`ended` are
  stamped once, by the tool itself, and are never caller input and never correctable afterward (see
  above) — deliberately, not merely unimplemented, since a dispatch window is an eyewitness fact about
  an instant that can never be genuinely remeasured. This project's own pre-existing damage (found
  before that guarantee existed) was fixed once by a one-off backfill script, run directly against its
  own already-existing reports, deriving the true window from the tracker's own history
  (`resource_label_events`, `handoff::done`); that script was never vendored to any consumer and no
  longer exists — there is no equivalent capability for a consumer to reach for.

  **What "server-stamped" honestly measures, stated plainly rather than left to be inferred from the
  guarantee above:** `started`/`ended` are the instant the ORCHESTRATOR CALLED the tool that stamps
  them, never a direct observation of the round's own actual runtime — a status transition (or a bare
  `report_append_dispatch`/`report_patch_dispatch` call) is a moment the orchestrator CHOOSES to make,
  not a sensor reading of when a sub-session actually started consuming compute or actually returned.
  Measured directly on this project's own already-finalized reports: a stored window can be SHORTER
  than the real run it describes, not only longer — one dispatch's own recorded window measures a few
  seconds against a sub-session whose own transcript shows it genuinely ran closer to half a minute.
  This is a permanent property of stamping at the CALL, never a bug this schema tries to close — the
  server has no other clock to read from, and inventing one (capturing the harness's own reported
  duration, say) is new scope, not a repair of this one. The `closeDelayed` discussion above already
  names the identical fact for the CLOSE side specifically, to explain why no automated detector can
  catch an inflated window; this paragraph states the same fact once, generally, for both sides at
  once, so it is not left to be inferred only from that narrower context.

* **`role`/`kind`/`model` are correctable, unlike `started`/`ended` on the same entry — deliberately,
  and for the opposite reason.** They are the only three fields of a `dispatches[]` entry a human types
  by hand, at every single dispatch, so a typo is possible in a way it never is for a server-stamped
  timestamp; a correction tool reuses the same `corrections` array the mined-field and authored-text
  corrections already append to (see below), keyed under `dispatches[<seq>].<field>`, recording `at`
  (server-stamped), the caller's own `reason`, and both the superseded `from` value and the new `to`
  value for every field touched — the superseded value is retained, never dropped, the identical
  discipline the array already keeps for its other two kinds of entry. **This correction path applies to
  a draft report too, not only an already-finalized one — decided explicitly, not left implicit.** The
  reasoning that confines the mined-field and authored-text correction paths to an already-finalized
  report (below) does not carry over here: `role`/`kind`/`model` are written live, long before finalize,
  and the typo this path exists to fix is typically caught within minutes of the entry being appended,
  while the report is still open — requiring finalization first, before it could be corrected, would be
  the wrong shape for a mistake found that early. `started`/`ended` stay exactly as described above:
  permanently uncorrectable, for the opposite reason — an eyewitness fact about an instant, never a
  value a human typed. `seq` stays immutable and identifies the entry rather than describing it, and the
  six token-split fields keep their own separate path through `report_patch_dispatch`, with all of its
  own cross-field validation, rather than gaining a second, weaker way to reach the same fields.

* **The token fields are not part of that live capture — they are measured after the fact, from the
  dispatched session's own local transcript, and `report_finalize` now performs that measurement
  ITSELF, on every call, rather than depending on a separate step the Architect remembers to run.** The
  orchestrating Architect never observes the split at dispatch time: the Agent tool result it receives
  carries no token accounting at all, only the dispatched session's own text output.
  `input`/`output`/`cache_read`/`cache_write`/`cache_write_1h` and `tokens` (redefined above as their
  measured sum) are populated at finalize time, in order: (1) a durable local journal a `SubagentStop`
  hook appends to the instant each dispatch finishes (the numbers themselves, never merely a transcript
  path — a transcript is pruned by Claude Code itself on a rolling cycle, the journal line is not); (2)
  no journal line for a given entry → the dispatched session's own local transcript, read directly, the
  identical attribution the measuring-procedure bullets below describe; (3) neither → `report_finalize`
  writes a machine-readable reason itself (see the closed-set bullet further below) and finalizes
  regardless. This is merged into the entry already appended live for that same dispatch (never a new
  entry), exactly as the manual path always did — a consumer that vendors the `tooling` layer can still
  invoke `report_patch_dispatch` by hand (a pre-emptive backfill before finalize is even called, or a
  transcript the automatic resolution genuinely could not reach), but doing so is no longer required:
  `report_finalize` reaches the same data through the same underlying miner on its own. Where NEITHER
  the journal NOR the transcript can supply a real number for a dispatch (the transcript genuinely no
  longer exists locally, or the dispatch was interrupted before either ever captured anything), every one
  of the six token fields — including `tokens` — stays `null`, an honest absence, never invented (see
  `AGENTS.md` Part 1 §3 zero-hallucination) and never the old, differently-scaled figure; the report
  still finalizes, carrying the machine-readable reason described below instead. Legacy/manual gaps
  anywhere else in the schema stay `null` for the same reason.

* **The measuring procedure — `tooling/mine-dispatch-tokens.cjs`.** This portable model defines only which
  fields `dispatches[]` carries and where the values come from; a consumer that vendors the `tooling`
  layer gets the miner itself, not a re-derivation of this procedure per project. `report_finalize`'s own
  automatic resolution (described above) is built on this exact procedure, never a second one — its
  transcript-fallback step performs the identical attribution the bullets below describe, and its
  journal-first step (`tooling/dispatch-token-journal.cjs`) is a thin wrapper reusing this same miner's
  own per-transcript summation. Everything below still applies whether a human runs the miner by hand
  (a backfill, a manual pre-emptive merge) or `report_finalize` runs it internally.
  * **Attribution to an AGENT is EXACT, never a wall-clock guess.** The split lives in two LOCAL
    transcripts: the orchestrating session's own **parent** transcript, which ties a dispatched agent's
    `agentId` to the dispatch label the Architect actually used at dispatch time
    (`<role> · #<iid> · <subject>`, including a `rework r<N>` subject for rework) via a
    `<task-notification>` block; and that agent's own **sub-agent** transcript, keyed by the SAME
    `agentId`, which carries the token usage. This exact join — never bucketing by wall-clock overlap —
    is what decides WHICH agent a message belongs to: a parallel dispatch round lands several different
    dispatches inside the same window, which overlap alone can never tell apart.
  * **Attribution WITHIN one resumed agent's own timeline can be time-window based — a second, narrower
    question the join above does not answer.** Resuming an already-dispatched role across a Task's later
    rounds (`workflow.md`'s own dispatch section states this is the norm, not a deviation) means the
    SAME `agentId` can cover more than one round inside ONE continuous sub-agent
    transcript, with no round-boundary marker in the file at all — the exact join above still resolves
    the transcript to the right Task and role, but not to a SPECIFIC round within it.
    `tooling/backfill-dispatch-tokens.cjs` (introduced above) closes this gap by driving the miner with a
    "windows" file it builds itself from each report's own `dispatches[]` entries — each entry's own
    recorded `started` (and, where present, `ended`): the miner then PARTITIONS a resumed agent's own
    message timeline across those rounds, ordered by `started`, rather than re-implementing this logic a
    second time. A message belongs to the round whose own `started` was the last one at or before that
    message's own timestamp, never to an interval bounded above by `ended`, so a message produced between
    one round's own recorded close and the next round's own recorded start is still attributed to
    whichever round was actually live at that instant, rather than dropped. A round
    whose own recorded timing is unusable (missing, or a zero-length auto-closed window) still cuts its
    NEIGHBOURING rounds at its own boundary but is never itself a destination — a message that would have
    landed there is counted explicitly as unattributable for that stretch of the timeline, never folded
    into a neighbouring round's own number. This is still never a substitute for the exact join above: it
    only decides which of a SINGLE already-identified agent's own rounds a message belongs to.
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
  * **Known limitation, marked rather than silently wrong: one agentId is assumed to be one dispatch.**
    Resuming a role's own already-dispatched sub-session across a Task's later rounds (`workflow.md`
    §11's Mechanic, point 2 — the norm) breaks that assumption on purpose: the SAME `agentId` then spans
    every round it was resumed for, inside one continuous sub-agent transcript the miner cannot see a
    round boundary within. The single mined record it produces for that `agentId` carries the SUMMED
    usage of every resumed round, tagged with whichever round's label the agent's last notification
    happened to use — mapped onto the Ordering rule above, this fills the first same-`(role, kind)`
    report position with that inflated sum and correctly leaves the later position(s) `null`, never a
    guessed or spread value. A caller reading a report cannot tell the inflated case apart from a
    genuinely single-round one by the report alone; recovering the true per-round split, when it is
    worth the manual work, means re-slicing that `agentId`'s own raw per-message timestamps against each
    `dispatches[].started`/`ended` window by hand — time-window attribution would resolve this
    structurally (it needs no notion of "resumption" at all), and is deliberately not built into the
    miner itself: see `mine-dispatch-tokens.cjs`'s own header for the trade recorded there.

* **At close, the Architect finalizes** the draft into the closing report by calling `report_finalize`,
  which mines every GitLab-side field itself (see above), sets `mr`, and flips `"draft": false`.
  **Finalizing SWEEPS every `dispatches[]` entry whose window is
  still open (`ended` absent/`null`) instead of refusing** (`docs/decisions/task-close.md`'s "Data
  Principles" section covers the earlier, refusal-based design this replaced, and why its own
  underlying reason still holds unchanged):
  once `draft` flips to `false`, the tool that closes a window (`report_patch_dispatch`) refuses forever
  on an already-finalized report, so an entry left open past this point could never be closed again —
  only the way that fact is served changed, not the fact itself. Rather than turn it into a refusal that
  blocks the close, `report_finalize` now closes every still-open entry itself. **Superseding this
  bullet's own former answer:** it writes `ended` as THIS call's own clock — an honest
  UPPER BOUND, never the old `ended = started` zero-length window, which turned out to corrupt
  token-mining boundary attribution downstream far more than an honest gap would have — and marks the
  entry `autoClosed: true` PLUS `finalizeUpperBound: true` (a NEW, distinct marker from `autoClosed`
  alone — see that field's own bullet above), then proceeds with finalization. The list of bounded
  `seq`(s) is returned in the tool's result (field name `zeroedSeqs`, kept from the earlier design; its
  meaning is "bounded", not "zeroed", from this Task on), so the sweep is automatic but never silent: the
  rare case where it bounds a window a role genuinely worked in (every earlier round in the SAME stage is
  now closed automatically the instant the next one opens — see "A round's boundaries are its status
  transitions" below — so by the time THIS sweep ever runs, only the Task's very LAST round can still
  reach it) stays visible after the fact in the report itself, rather than dissolving into an ordinary
  closed entry indistinguishable from one honestly measured. The entry stays
  in `dispatches[]` exactly as before otherwise — the fact that a dispatch was attempted, and cut short,
  is never erased — and, per the round-bucketing bullet above, a `finalizeUpperBound` entry mines no
  `review.rounds` / `qa.rounds` element of its own (an `autoClosed` entry WITHOUT `finalizeUpperBound`
  still does — it is a real, live round).

* **A round's boundaries are its status transitions — entering a dispatchable
  stage without declaring the round is mechanically impossible, not merely discouraged.** `status_transition`/
  `handoff_accept` refuse to advance a Task INTO one of `policy.cjs`'s `DISPATCHABLE_TASK_STATUSES`
  (`status::impl`/`status::tests`/`status::review`/`status::verify`) unless the SAME call also declares
  either `dispatch` (role/kind/model/`agent_id` — `report_append_dispatch`'s own required entry shape;
  `session_id` is derived by the MCP server itself, never supplied here — see the "Recorded live" bullet
  below) or `notDispatching` (an explicit, non-empty reason nobody is), and unless the Task already
  carries an OPEN report (refusing, naming `report_open`, otherwise — the exact shape a real-world
  measurement once found: a real batch of Tasks with genuine commits and an empty `dispatches[]`,
  reconstructed by hand after the fact because nothing had recorded which case it was). The declaring
  call opens the round on the report
  itself — appending the dispatch entry, or recording the `notDispatching` declaration — auto-closing
  whatever the PREVIOUS round left open first, from this server's own clock, before the label ever moves
  (`tools/lib/round-boundary.cjs`). `report_append_dispatch` performs the identical auto-close on its own
  for the ONE case a status transition cannot cover: an additional round of the SAME
  stage, which has no transition to hang a declaration on. **The residual gap, named rather than
  designed away, the same discipline this project already applies to
  `tooling/check-status-transitions.cjs`'s own `unclassifiable` blind spot:** nothing forces that second
  `report_append_dispatch` call to actually happen — an additional round of the same stage can still go
  entirely undeclared. This is the accepted cost of leaving the status graph unchanged (no
  `status::impl -> status::impl` self-edge — GitLab emits no `resource_label_event` for a label added
  again onto an item that already carries it, so a self-edge round would be invisible to every miner that
  reads `route` from the event feed — and no round modelled as a separate entity, which would change a
  vendored transition table every consumer, not only this one, would then carry): smaller than what it
  buys — an empty `dispatches[]` and an unclosed window both become impossible — but real, and never to
  be described as closed.

**`notDispatched[]`** — additive, optional top-level array, absent entirely on a
report predating this field. One `{stage, reason, at}` entry per round-boundary call whose caller
declared `notDispatching` instead of `dispatch` — the legitimate "nobody is being dispatched this round"
case, recorded as a declaration rather than left as the silent, indistinguishable-from-forgotten gap the
bullet above describes. Appended only, never rewritten; `tools/lib/round-boundary.cjs`'s `openRound` is
the only writer.

* **Finalizing NEVER REFUSES over an unmeasured token split any more — it resolves what it can, and
  writes a machine-readable reason for the rest.** This is a deliberate reversal of an earlier design
  that DID refuse a non-empty `dispatches[]` whose every entry still carried an all-null split, and
  accepted a caller-supplied free-text `tokensUnavailable` reason as the one escape: that escape stopped
  describing an exception and became the standing way to close over an entry nobody had bothered to
  measure, including entries a later mining pass showed were fully recoverable the whole time
  (`docs/decisions/task-close.md` carries the measured record). The tool no longer takes the caller's
  word for "this cannot be measured" at all — that argument does not exist any more, and a call still
  passing one is refused outright, naming the replacement below. Instead, for every `dispatches[]` entry
  still carrying an all-null split at finalize time, `report_finalize` performs the three-step
  resolution described above itself (journal, then transcript) and, ONLY when neither step produced a
  real number, writes one value from a closed, machine-readable set onto the report's own
  `tokensUnavailable` field: the transcript was once locatable but no longer exists on disk (a
  permanent, legitimate end state — Claude Code's own transcript retention window, or a manual
  rotation); or neither the journal nor any local transcript ever attributed anything to this dispatch
  at all (the shape a genuinely interrupted dispatch takes — `SubagentStop` does not fire when a
  dispatch is killed mid-run, measured directly, so no journal line is ever written for it, though its
  transcript can still survive and be found by step two). A THIRD value in the same closed set names
  the opposite evidentiary shape from the first — the transcript(s) plainly still exist on disk, but
  the same attribution join simply never named this dispatch at all, so nothing can be tied to it
  without guessing; this is a genuinely distinct, evidenced condition from "nothing was ever found
  here", never written by the live resolution above (telling the two apart needs secondary,
  out-of-band correlation this tool deliberately does not attempt) and reserved for a human-directed
  retroactive repair that has already done that correlation. A FOURTH value in the same closed set
  exists for a Task with no `dispatches[]` entries at all — a fact `report_finalize` has never demanded
  a reason for and still does not (an empty `dispatches[]` has nothing to explain); that value is for a
  DIFFERENT, later repair path to use when populating one retroactively, never something this tool
  writes on its own. **Closing must never become harder than it already is:** a Task whose split is
  genuinely unrecoverable still finalizes and still closes — the server records why and proceeds,
  exactly the same "automatic, but never silent" shape the open-window sweep above already uses, with
  the difference that there is no longer a refusal in the automatic half at all, only a resolution
  attempt and an honest record of its outcome. A consumer that vendors the `tooling` layer gets all of
  this built into `report_finalize` itself (`tools/lib/token-split-resolve.cjs` for the resolution,
  `tools/lib/token-split-reason.cjs` for the closed set of reasons) — the underlying schema-level
  invariant this replaces (a non-empty `dispatches[]` never persists all-null with no reason recorded)
  is unchanged and still enforced at close time (`tools/lib/report-schema.cjs`'s
  `validateTokenSplitPresence`, reused by `validateFinalizedCompleteness`), it is simply satisfied by
  the tool's own measurement now rather than by a caller's assertion. A report finalized under the
  earlier design may still carry a free-text reason in this same field — those are historical fact, not
  rewritten by this change.

* **The measurement step is no longer a separate, executable step in the close procedure at all.**
  `.claude/commands/close.md` used to name `tooling/mine-dispatch-tokens.cjs` and
  `report_patch_dispatch` explicitly, as its own step between finalizing the report and closing the
  Task; that step is gone because `report_finalize` now performs the equivalent measurement itself, on
  the same call that fills in every other mined field. `.claude/commands/turnkey.md` and
  `.claude/commands/release-turnkey.md` inherit the same close procedure by reference and never restate
  or disagree with it.

* **Finalizing requires an explicit mined-fields answer** (see
  `docs/decisions/task-close.md`'s "Data Principles" section for the incident this closes: a malformed
  tool call once dropped the mined-fields argument entirely, and `report_finalize` accepted the call
  anyway, flipping `draft: false` with every mined field left `null` — a record indistinguishable
  from a Task that genuinely had nothing to mine). The fix is not merely "make the argument required": an
  empty object is exactly as silent as an omitted one, so it is refused the same way. `report_finalize`
  mines route/timing/review/qa/pipelines/code itself, from GitLab, on every call — a caller still passes
  the mined-field object either way (only the sub-fields `AUTHORED_SUBFIELDS` declares —
  `review.cap`/`qa.cap`/`code.tests_added` — are actually honoured; every other value is validated then
  discarded, and `code.tests_added` is additionally REQUIRED, named refusal on absence), and an omitted
  or empty answer is never treated as "nothing to report".
  `timing` in particular is minable from `resource_label_events`, which exist for every Task, including a
  pure tracker chore never dispatched to an execution role and with no branch ever grown — so there is no
  longer a Task this argument can honestly declare has nothing to mine, and no sentinel value stands in
  for that claim any more. A consumer that vendors the `tooling` layer gets this refusal built into
  `report_finalize` itself (`tools/lib/report-schema.cjs`'s own decision record carries the full
  reasoning); a consumer that closes Tasks by some other means adopts the same rule.

* **An already-finalized report's mined fields are correctable — deliberately, and differently from how
  `dispatches[]`'s `started`/`ended` are NOT** (the other half of the same incident above: once
  `report_finalize` has run, nothing could ever fix a wrong mined field before this — a second
  `report_finalize` call is refused, and `report_patch_dispatch` reaches `dispatches[]` only). The
  reasoning that makes a correction path SAFE here, where an earlier design deliberately made the
  SAME-shaped gap on `dispatches[]`'s `started`/`ended` permanent instead (kept permanent since,
  additionally closing off the CAUSE of a wrong value in the first place — see the "Recorded live"
  bullet above):
  `started`/`ended` are eyewitness facts about an instant that happened once and can never be remeasured
  once missed or wrongly observed, so "correcting" one is a second guess dressed up as data — exactly the
  risk that earlier design closed off. Every mined field, by
  contrast, is a COMPUTATION over tracker history that stays immutable once a Task is closed (MR
  discussion threads, the pipelines API, `resource_label_events`, the branch's own merged diff) —
  re-running the same computation later yields the same answer, so a mined value botched by a bad call is
  a recomputable fact, not a lost measurement. A consumer that vendors the `tooling` layer gets this as a
  DISTINCT tool, `report_correct_mined_fields`, never a second finalize and never a silent overwrite: it
  appends one entry to an additive, optional `corrections` array on the report (absent entirely on a
  report that predates this Task, no schema version bump — a mining consumer that does not recognize the
  key already ignores it, same as the `dispatches[]` token fields before it), recording `at`
  (server-stamped, never caller-supplied — a correction is always applied live), the caller's own
  `reason`, and — for every field the call touched — **both** the superseded `from` value and the new `to`
  value; the superseded value is retained, never dropped, because a correction record that kept only the
  new value would still be a silent overwrite wearing an audit-shaped label. `corrections` only ever
  grows: a correction is never itself corrected in place, and a mistaken correction is fixed by appending
  another one alongside it, the same append-only discipline `dispatches[]` already follows. This tool
  applies only to an already-finalized report (`draft: false`) — a report still open uses
  `report_finalize`/`report_append_dispatch` as before.

* **`adoptionEntryText`/`followUpsText` are correctable too, once finalized — through a SEPARATE tool
  from the mined-fields one above, never folded into it.** The mined-fields correction path exists
  because a mined value is a recomputable COMPUTATION over tracker history — the reasoning laid out in
  the bullet above. That reasoning does not carry over to these two fields at all: neither is computed
  from tracker history, both are AUTHORED PROSE the Architect writes at close time (see the
  Adoption-Entry Recording and Follow-Ups Recording sections below), from knowledge — the Coder's
  summary, the MR description, the Reviewer's own threads — that still exists after the fact.
  Correcting one is not re-running a computation, it is rewriting a sentence: a different kind of fact,
  correctable for a different reason. The permanence argument that keeps `dispatches[]`'s
  `started`/`ended` uncorrectable does not reach these fields either — an authored sentence is not an
  eyewitness fact about an instant that can never be remeasured, so nothing in that argument forbids
  fixing one. A single tool whose name names "mined fields" while also silently accepting authored
  prose would blur exactly the mined/authored/eyewitness distinction this section exists to draw, so
  the correction target for these two fields is its own, separate tool with its own name — never an
  added case inside the mined-fields one. The append-only MECHANISM is not duplicated for it: the
  correction is recorded into the SAME `corrections` array, in the identical `{at, reason, fields:
  {from, to}}` shape, appended the same way and never rewritten in place — only the reasoning for WHY a
  correction is safe here, and the tool a consumer calls to make one, differ from the mined-fields case.
  This tool, too, applies only to an already-finalized report — a report still open has both answers
  supplied fresh by `report_finalize` itself.

* **The close does NOT trigger any dashboard rebuild.** Posting the finalized report is the last step
  of the close. Dashboard and reporting tooling mine the reports on their own schedule/trigger,
  independently of this procedure.

## Adoption-Entry Recording (Part of Every Task Close)

Where a project keeps a per-release adoption-notes channel (`workflow.md` §12's adoption-notes-assembly
bullet — one file per release naming what that release asks a consumer to decide, distinct from the prose
release notes; a project that keeps no such channel has nothing to record here and skips this section
silently, same as a project with no version file skips a checklist step it does not need), closing a Task
asks one more question before the JSON report is finalized: **did this Task introduce a consumer-facing
knob** — a value to set, a hook to fill in, a default that changed under a consumer, i.e. does a consumer
now face a choice they did not face before, or a default that changed under them? The answer, either way,
is recorded in the closing comment itself — as an ordinary field (`adoptionEntryText`) INSIDE the JSON
fence, exactly like every other report field, never a surrounding prose paragraph parsed back out of the
comment — **because this is where the knowledge actually exists**: the release checklist's
adoption-notes-assembly bullet (`workflow.md` §12) later **collects** this answer across every Task closed
by the time the release branch's own pipeline goes green, it never re-derives it from a
diff or a tracker title — collection, not archaeology, is only possible if the answer is already written
down here, at the one moment someone actually knows it. **A consumer that vendors the `tooling` layer
reads this recorded answer back through `report_get`'s own `adoptionEntryText` field** (see
`docs/decisions/task-close.md`'s "Adoption-Entry Recording" section for the two-step history behind how
this became genuinely readable back at all). `report_get`
returns the answer unconditionally, `null` before the report is finalized. A consumer that closes Tasks
by some other means keeps the same guarantee by whatever mechanism records and re-reads that same
comment — the requirement is that a recorded answer be genuinely readable back, not merely written once.
A report already written the old way (the answer as a prose paragraph, absent from the fence) predates
this field's own move inside the JSON fence and belongs to this project's own report history from
before that change — `scripts/` has never been vendored to any consumer, so migrating such a report
was always a one-off procedure run once, directly against this project's own already-existing reports,
never a capability a consumer had or needs. The small legacy shape that migration genuinely could not
recover is marked `legacyAnswersUnrecoverable: true` rather than left silently unmigrated — see this
section's own `legacyAnswersUnrecoverable` entry above.

* **If yes,** the closing comment carries the entry text itself, already in the project's own fixed shape
  for such entries (typically: what appeared / who it concerns / what to decide / what happens if it is
  ignored) — drafted from whatever already documents the knob (the Coder's summary, the MR description,
  the Reviewer's approval thread), not invented fresh from a stale diff at release time, and not left as a
  title for the release step to expand later. **Where "what to decide" is only actionable by running
  something, that field carries the command itself, verbatim and ready to run — never a description of
  it** (the same requirement `workflow.md` §12's adoption-notes-assembly bullet states for the release
  step's own collected entries): a field that says a new capability is available and leaves the reader to
  reconstruct the invocation has not been written, it has been announced.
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
distinction the release checklist draws between the two artifacts it produces (`workflow.md` §12): release
notes are prose for a reader about what changed, an adoption entry is a decision a consumer must make.

## Follow-Ups Recording (Part of Every Task Close)

Closing a Task, the Architect records the loose ends the Task produced during its run — every item
created directly, mid-run, via `workflow.md` §7's fork (a child Task parented to the source Task's own
Issue, a `follow-up` Task, or a new Issue — see that section for which of the three a given loose end
takes) and naming this Task as their origin. The answer, either way, is
recorded in the closing comment itself — as an ordinary field (`followUpsText`) INSIDE the JSON fence,
next to the adoption-entry field above (see that section's own account of why) — the same
reasoning applies verbatim: the knowledge belongs to the Task that hit the loose end, and the run-end
collection (`workflow.md` §11) or a later release pass only **collects** what is written down here, it
never re-derives a follow-up list from a diff or the tracker's creation log. **A consumer that vendors
the `tooling` layer reads it back the same way the adoption-entry answer above is** — through
`report_get`'s own `followUpsText` field, `null` before the report is finalized.

* **If at least one loose end was created,** the closing comment lists each by iid, a one-line subject,
  and which of the three §7 shapes it took (child Task, `follow-up` Task, or new Issue).
* **If none was created,** the closing comment states so explicitly, in one line (e.g. "no follow-ups").
  An omitted line reads as "not checked", not as "none created" — the negative answer is written down
  exactly like the positive one, the same explicit-none rule the adoption-entry answer above already
  follows, or a later collection pass cannot tell a deliberate "none" from a skipped check.
* A Task with no dispatched execution role — a pure tracker chore closed by the Architect alone — carries
  no line either way: there was no run in which a loose end could have surfaced.

## Worktree Cleanup (Part of Every Task Close)

The local worktree half of branch cleanup (`.claude/workflow.md` §4: remove the worktree first, then
`git branch -d`, never `-D`, with `git fetch --prune` first where a stale remote-tracking ref blocks
the delete) needs an **object to act on** — and neither the Task's branch name nor a path recorded at
dispatch is a reliable one. A harness that materializes a worktree under `isolation: "worktree"` may
check it out on a placeholder branch of its own naming, never the Task branch itself, when the Task
branch is already held by another worktree (`field-notes.md` §7) — so a Task's own worktree cannot be
located by branch name at all — and its path is not knowable at the moment the dispatch call is made,
so recording it then is not available either.

**Identification needs THREE properties, all holding together — never two, and the first is not
observable from git at all:**

1. **The worktree's own sub-session is confirmed finished** — known only to the session actually
   closing the Task, from the Task's own tracker state (`handoff::done` observed, its work already
   pushed) and the Architect's own certainty that this worktree is not about to be reused for a rework
   round in place (`field-notes.md` §7). **This is the primary gate, never a caveat bolted onto the
   two git properties below.** A worktree whose sub-session has simply not committed anything YET
   satisfies both of those trivially: its HEAD is the default branch's own tip as of worktree creation
   (an ancestor by construction) and its tree is clean until the agent starts writing. Measured, not
   hypothetical: closing one Task, two still-running Coder worktrees dispatched for two other,
   unrelated Tasks both sat at a HEAD that became an ancestor of `master` the instant that Task's own
   merge landed, tree still clean — both satisfied properties 2 and 3 below while their sub-sessions
   were actively working. Only a missing property-1 confirmation stops that removal; nothing in
   properties 2/3 alone does.
   **Do not substitute a mechanical proxy for this knowledge.** `git worktree list --porcelain` marks a
   live harness worktree `locked <reason>` (`field-notes.md` §7) — but this was checked empirically,
   against a live dispatched worktree, rather than assumed from harness documentation, and it does
   **not** reliably track sub-session liveness: a Task's own worktree, genuinely still open with no `handoff::done` yet, was
   observed carrying no `locked` annotation at all, and the `pid` a `locked` reason records was the
   SAME across two distinct concurrently-dispatched worktrees, not a per-sub-session value. `locked`'s
   absence must therefore never be read as "safe to remove" — property 1 stays a fact only the closing
   session itself holds, not a `git worktree list` field.
2. its HEAD commit is already an ancestor of the default branch (its work has landed) —
   `git merge-base --is-ancestor <worktree HEAD> <default branch>` exiting 0, with the HEAD taken from
   `git worktree list --porcelain`'s own HEAD field; and
3. its own working tree is clean (`git status --porcelain`, run inside it, reports nothing).

Properties 2 and 3 are observable from git alone and independent of whatever the harness happened to
name the worktree or its branch — but on their own they identify a worktree that COULD be the one
already confirmed finished under property 1, never a substitute for confirming it.

* **Never `--force`, and never remove a worktree that does not meet ALL THREE properties.** A worktree
  whose sub-session is not confirmed finished, whose HEAD has not landed on the default branch, or that
  carries uncommitted changes, is **left in place** and reported by path — it may hold unrecovered or
  still-in-progress work. `git worktree remove` already refuses uncommitted changes on its own; this
  rule never papers over that refusal by forcing it.
* **A worktree meeting ALL THREE properties can still refuse removal — `locked`, inherited from the
  harness, is a reachable state on its own and is handled the same way as any other refusal: still no
  `--force`.** Measured, not hypothetical: at a separate, already-closed Task's own worktree cleanup,
  its worktree was clean, HEAD `256bbf4` an ancestor of `master`, and its Coder sub-session had already
  returned and the Task was closed — every property held — yet `git worktree remove` refused outright:
  `fatal: cannot remove a locked working tree, lock reason: claude agent agent-a0e284a0941cd1dc8 (pid
  27032)`. Leave it in place and report it
  by path exactly as for any other unremovable worktree, with a note that the lock is the harness's own
  bookkeeping rather than a sign of unfinished work — and that the harness has been observed removing
  such worktrees itself with no further action needed (both Reviewer worktrees from this same run
  vanished on their own).
* **The removal order itself is unchanged** — `.claude/workflow.md` §4 already states it in full;
  follow it as written, including the `git fetch --prune` step where a stale remote-tracking ref blocks
  the delete.
* **Verifiable, not aspirational.** After the Task closes, the Architect re-reads `git worktree list`
  and confirms it names no linked worktree meeting ALL THREE properties (2 and 3, AND ALSO confirmed
  finished under property 1) — the worktree that should have been removed and was not — and reports
  that check as part of the close, not merely performs the removal once and assumes it stuck. **This is
  a direct generalisation of the original two-property check, never its inversion:** a worktree meeting
  properties 2 and 3 while property 1 is NOT yet confirmed is exactly the legitimate case this Task
  protects (a genuinely concurrent Task's own worktree, landed and clean but not yet finished) and MUST
  remain unreported by this check — reporting it would fail every ordinary parallel dispatch and would,
  in effect, re-impose the unsafe two-property rule this Task withdraws. **A worktree already identified
  and reported under the `locked` bullet above is not a failure of this check** — it met all three
  properties and was already handled there; this step asks for nothing beyond the same by-path report
  that bullet already prescribes, not a second, alarmed one.
* **No standalone sweep.** This check and the removal it may trigger are the Architect's own step, at
  the point a Task actually closes — never a background sweep script polling `git worktree list` on its
  own schedule. Property 1 is exactly why: only the session actually closing a Task knows a given
  worktree's sub-session is truly done and not about to be reused for a rework round in place
  (`field-notes.md` §7); a background sweep would have to reinvent that same check — and no mechanical
  `git worktree list` field stands in for it, `locked` included (property 1 above) — or risk removing a
  worktree still in use. Nothing under `tooling/` is added for this.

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

Closing a Task means checking whether it was its parent Issue's **last open child** and, if so, closing
that Issue too — through the same coupled classifier transition described below.

**This DETECTION is mechanized, not a step performed from memory.** A consumer that vendors the
`tooling` layer gets it built into `item_close` itself: closing a Task through that tool reads the
parent's remaining children and acts on the three outcomes below in the same request, with no separate
step for the Architect to remember to run afterward. A consumer that closes Tasks by some other means
performs the same check by hand, at the same point in the procedure, following the same three rules.

* **Children are enumerated via the hierarchy widget, never REST `issues/<iid>/links`** — the REST
  link endpoint returns only `RELATED` links, never hierarchy children.
* **A Task with no parent means this step does nothing — silently.** That is the ordinary outcome for
  most Task closes, and it must stay silent: a line stating "checked, no parent" on every single close
  would be exactly the kind of noise nobody reads, trained to be ignored the same way any other
  always-fires notice is.
* **A parent that still has open children left is checked and reported, not passed over in total
  silence.** Nothing is done to the parent, but the close report (or the tool's own result, where the
  detection is mechanized) names what is still open — a checked-and-clean fact is worth stating exactly
  because the alternative, a step that silently does nothing whether it ran or not, is what let this
  sweep go missing unnoticed in the first place.
* **Where the parent DOES close, that closure is reported explicitly, never folded silently into the
  Task's own closure.** Closing an Issue is an event, not a side effect of closing one of its Tasks —
  and the closing report (or the tool's own result) states it as its own fact.
* **The label mutation is the same coupled remove+advance `.claude/workflow.md` §3's Task handoff
  mechanic already prescribes for a status-family transition**, applied to the Issue's `issue::*`
  family instead of a Task's `status::*` family: one call naming both a `remove_labels` value that is
  the Issue's prior `issue::*` classifier and an `add_labels` value of `issue::resolved`. **This is not
  the additive-only rule getting in the way:** that rule (`.claude/workflow.md` §3) forbids a full-set
  `labels=` replacement, which silently clobbers every other label already on the item — it does not
  forbid an explicit `remove_labels` naming exactly the classifier being superseded, which is exactly
  what a status-family transition needs. Adding `issue::resolved` without removing the Issue's prior
  `issue::backlog` / `issue::planned` leaves the Issue carrying two `issue::*` labels at once — the
  "exactly one `issue::*` per Issue" structural rule violated one Issue at a time. A consumer whose
  `item_close` performs the detection reuses the SAME coupled transition its own direct Issue-close arm
  already implements, rather than a second implementation of the same call.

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

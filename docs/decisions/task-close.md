# Decisions & History — `core/task-close.md`

Companion to `core/task-close.md`, mirroring its structure (`core/workflow.md` §8's rule: an instruction
states rules, not rationale — the decisions, alternatives weighed, and history behind those values live
here instead, per its own "task-number references" prohibition: this file is where such a number is
appropriate and allowed). Kept apart from this directory's other, topical documents. Nothing here is
read by any checker; a stale note here blocks no pipeline.

---

## Schema Core — field provenance (history only)

Task numbers and the one-line why behind each report-schema field, for orientation only — nothing here
is compared to the schema file by anything; the schema itself
(`tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`) is the one place the shape is actually
defined.

* `legacyAnswersUnrecoverable` — Task #350 rework r1.
* `adoptionEntryText`/`followUpsText` as ordinary fields inside the fence (replacing an earlier
  surrounding-prose-paragraph design) — Task #350; the design it replaced dates to Task #346.
* `outcome` — Task #347. The motivating case: this project's own Task #339 tested a hypothesis against
  a live instance and disproved it, confirming two other Tasks already worked; nothing was implemented,
  its branch was deleted, and its MR never merged — the concrete "a Task can ship a decision instead of
  a diff" case the field exists for.
* `dispatches[]` token fields (`input`/`output`/`cache_read`/`cache_write`/`cache_write_1h`) and the
  redefinition of `tokens` as their measured sum — Task #245. Measured evidence for the redefinition: on
  one real dispatch (this project's own Task #239, coder, initial), the schema's old `tokens` figure
  read `88,005` against a measured total of `2,024,358` — roughly 1/23rd of actual usage (input 62,
  output 2,794, cache_read 1,944,877, cache_write 76,625). API pricing charges these four populations at
  rates that differ by up to 50x, so a blended guess and a measured sum are not the same kind of number
  — the gap this measurement exists to demonstrate.
* `dispatches[]` entry `autoClosed` — Task #352.

## Data Principles — decision record

**Dispatch window (`started`/`ended`) never accepted as caller input — Task #349, superseding Task
#337's weaker "accept a caller value, cross-check it against a server clock" compromise.** The tool that
appends a `dispatches[]` entry stamps `started` from its own clock, at the instant the call is handled;
a caller-supplied `started` or `ended` is refused outright. This closes the cause of a wrong timestamp
at the source, rather than merely detecting one after the fact (see the "already-finalized report" entry
below for why THAT gap, on mined fields, was instead left correctable).

**The measuring procedure, `tooling/mine-dispatch-tokens.cjs` — Task #246.** Defines the model
`core/task-close.md`'s own "Data Principles" section describes (exact `agentId` attribution, dedup by
`message.id`, skip-never-spread, raw counts only, ordering onto an existing report).

**Finalizing SWEEPS an entry whose window is still open, instead of refusing — Task #352, superseding
Task #302's "refuse and name the offending `seq`(s)" (MR !331 review round 1).** Task #302's own
underlying reason still holds unchanged (a window left open past finalize could never be closed again);
only the way that fact is served changed, from a hard refusal that blocked the close to an automatic,
non-silent sweep (`autoClosed: true`, the zeroed `seq`(s) returned in the tool's own result).

**Finalizing REQUIRES an explicit mined-fields answer, never an omitted one — Task #344, caught on this
project's own close of Task #333.** A malformed tool call had dropped the mined-fields argument
entirely, and `report_finalize` accepted the call anyway, flipping `draft: false` with every mined field
left `null` — a record indistinguishable from a Task that genuinely had nothing to mine. The fix
introduced the literal sentinel string `"none"` as the one honest way to say a Task genuinely has
nothing to mine, since an empty object is exactly as silent as an omitted one and is refused the same
way.

**An already-finalized report's mined fields are correctable — also Task #344, the other half of the
Task #333 incident above.** Before this Task, nothing could ever fix a wrong mined field once
`report_finalize` had run. This is DELIBERATELY DIFFERENT from `dispatches[]`'s `started`/`ended`, which
Task #337 made permanent instead (kept permanent by Task #349, which additionally closed off the cause
of a wrong value in the first place, per the "Dispatch window" entry above) — `core/task-close.md`
itself states the reasoning for the asymmetry (a mined field is a recomputable COMPUTATION over tracker
history; `started`/`ended` are eyewitness facts about an instant that can never be remeasured), which is
why that reasoning stays in the instruction file rather than here.

**`adoptionEntryText`/`followUpsText` gain their own correction path, as a DISTINCT tool — Task #447,
caught on this project's own close of Task #427.** The first `report_finalize` call for #427 carried
the real adoption-entry and follow-ups answers and failed with `HTTP 400` (a raw NUL byte, copied
verbatim from a source file while quoting it, in the follow-ups text — GitLab rejects a note body
containing one). The call was retried with the placeholder text `"test"` to isolate the failing input,
succeeded, and the report finalized carrying `"test"` in both fields, with no tool able to fix it
afterwards: Task #344's own `report_correct_mined_fields` deliberately never touches either field (its
own header states so explicitly), a second `report_finalize` call is refused outright once `draft` is
already `false`, and `comment_update` refuses to edit the report comment's own note. The real answers
had to be posted as an ordinary durable comment next to the report — a workaround, not a repair, since
the release checklist's adoption-notes assembly reads `report_get`'s own `adoptionEntryText` field, not
an adjacent comment.

Three shapes were on the table: extend `report_correct_mined_fields` to also accept these two keys
(the audit mechanism is already built and would need no new module); a distinct tool, on the grounds
that "mined fields" is a coherent category and stretching it to cover authored prose muddies the name;
or arguing the gap is acceptable and recording why, closing the Task with `outcome: no-change`. The
Architect settled on the distinct tool: Task #344's own correction path is justified in
`core/task-close.md` on the ground that a mined field is a recomputable COMPUTATION over already-
immutable tracker history, and that ground does not reach `adoptionEntryText`/`followUpsText` at all —
both are AUTHORED PROSE, correctable because a sentence can be rewritten, not because a computation can
be re-run. A single tool whose name says "mined fields" while also accepting authored prose would blur
exactly the mined/authored/eyewitness distinction `core/task-close.md`'s Data Principles section spends
its own text establishing. `report_correct_authored_text` is the result: it appends to the SAME
`corrections[]` array, via a shared `appendCorrectionEntry` helper (`tooling/mcp-gitlab/tools/lib/
report-schema.cjs`) neither tool duplicates — the append-only mechanism is one thing, the tool that
decides WHETHER a given kind of correction is safe is another, and this Task keeps that second decision
correctly separated per field kind rather than folding it into one. Live repair of Task #427's own
report is the Architect's own follow-up step, once a session restart makes the new tool callable
(`tooling/mcp-gitlab/server.cjs` loads every tool module once at process startup, per
`.claude/field-notes.md`) — not part of this Task's own implementation.

**`dispatches[]`'s `role`/`kind`/`model` gain their own correction path, a THIRD tool sharing the same
`corrections[]` array — Task #470, caught on this project's own close of Task #469.** Task #469's
`seq1` was appended with `model.family: "opus"` while the dispatch actually ran on sonnet, caught
within a minute of the append and, before this Task, permanently unfixable: `report_patch_dispatch`
refuses any key outside `close` and the six token-split fields, `report_correct_mined_fields` reaches
only route/timing/review/qa/pipelines/code, and there was still no delete-entry operation. Modeled
directly on `report_correct_mined_fields` (mandatory non-empty `reason`, one appended `corrections[]`
entry per call, both `from` and `to` retained for every field touched) rather than invented fresh — the
append-only mechanism is the same one `report_correct_authored_text` (#447, above) already reuses,
keyed here under `dispatches[<seq>].<field>` so it can never collide with a mined-field or
authored-text key on the same array.

**The one deliberate deviation from `report_correct_mined_fields`: `report_correct_dispatch_entry`
applies to a draft report too, not only an already-finalized one — decided explicitly in Task #470
comment 21338, and not open for re-litigation by a future "harmonize with `report_correct_mined_fields`"
edit.** `report_correct_mined_fields` refuses a draft report because its own mined fields are not yet
committed to anything while the report is open — the ordinary path there is simply another
`report_finalize` call. That reasoning does not reach `role`/`kind`/`model`: those are written live, at
append time, long before finalize, and Task #470's own live case (the #469 `seq1` typo above) was found
on a **draft** report, one minute after the entry was appended — requiring finalization first, before a
typo could be fixed, would have been the wrong shape. `started`/`ended` stay exactly as Task #349 left
them (permanently uncorrectable), `seq` stays immutable, and the six token-split fields still move only
through `report_patch_dispatch`; the new tool refuses all of those outright by name rather than opening
a second, weaker path to any of them. `core/task-close.md` records the resulting rule directly (its
"Recorded live" bullet); this entry is only the history behind it, per this file's own routing rule.

## Mined-field validation gap and the `--check` blind spot — decision record (Issue #452, Task #453)

**The defect.** `kekrop-lab/dashboards/dashboard`'s own mine of this project's 610 finalized reports
found seven — Tasks 305-311 — carrying a **prose string** in fields the schema declares as structures:
`pipelines` (array-or-null), `review`/`qa`/`code` (object-or-null). Reading the live reports directly
(this Task's own sweep) found the damage extends to a **fifth** field Issue #452's own table did not
name: `route` (array-or-null) is prose-damaged on the same seven records too. The consumer's own crash
(`r.pipelines || []` passes a truthy string straight into `.forEach`) was the symptom, not the cause,
and was fixed on the consumer's own side (`dashboard#79`) — not this project's concern.

**Root cause — established from evidence, not inferred:** all seven predate `report_finalize`'s
mined-field type validation; there is no live bypass. `git log --follow` on
`tooling/mcp-gitlab/tools/lib/report-schema.cjs` finds the validation landed in commit `644a320`,
"report_finalize validates mined report fields, refuses prose (#321)", timestamped
`2026-08-27T16:09:04Z`. Every one of Tasks 305-311's own `resource_label_events` shows its report
finalized (`status::review` label removed at Task close) between `2026-08-26T19:40Z` and
`2026-08-26T22:13Z` — roughly a full day BEFORE that commit existed. No later report (i.e., any Task
closed after `644a320`) carries this same defect class anywhere in the tracker (confirmed by the fixed
`--check`, see below, run with no `--task` filter) — the validator has held since it landed. The other
two candidate write paths were read, not merely assumed clean: `report_correct_mined_fields` calls
`validateMinedFieldsCorrection` → the SAME per-field validators (`validateRoute`/`validateReview`/
`validateQa`/`validatePipelines`/`validateCode`) `report_finalize` uses, so it refuses a prose string
identically; `tooling/report-schema-normalize.cjs`'s own `--write` mode only ever DELETES a key
`additionalProperties: false` does not admit — it never sets, coerces or adds a value, so it cannot
introduce (or repair) a type-mismatch. No script under `scripts/` touches a report note at all.

**The `--check` blind spot this Task found and closed, in the same tool it was asked to trust.** Running
`tooling/report-schema-normalize.cjs --check` against the live tracker (as this Task's own instructions
required, treating its output as authoritative over Issue #452's table) initially found **zero** drift
on Tasks 305-311 — the exact seven records already known to be damaged. `pruneUnknownKeys` already
computed a `ctx.anomalies` array (`enum-violation`/`unexpected-null`/`date-only-timestamp`/
`missing-required`), but `--check` looked only at `ctx.removed` (prunable unknown keys) and silently
ignored `ctx.anomalies` — and none of those four anomaly kinds fires for "a string where the schema
declares an object/array-or-null" in the first place: a string is not `null`, is not an array, and
`typeof data === 'object'` is false for it, so the walk fell all the way through to `return data`,
reporting nothing at all. This Task added a fifth anomaly kind, `type-mismatch` (a value whose own JS
type matches none of `schema.type`'s declared alternatives), and wired `--check` to treat EITHER a
removable key OR any anomaly as drift — closing the detection gap in the same call this Task's own
instructions already trusted, before it could be used to draw the "authoritative" line the instructions
asked for. See `tests/report-schema-normalize.test.sh`'s `#452/#453 regression` cases (both the pure
`pruneUnknownKeys` case and the CLI end-to-end case built on the exact `pipelines` prose string from
Task 305's own damaged report) for the red-test-before-fix evidence.

**The fixed `--check`'s true, tracker-wide finding: exactly Tasks 305-311, and no others, carry this
defect class.** Filtering the fixed detector's full output to `type-mismatch` anomalies on the five
top-level mined-field names (`route`/`review`/`qa`/`pipelines`/`code`) returns precisely seven Tasks —
305 through 311, five fields each — matching the root-cause finding above exactly and no more. That
same fixed run also surfaces a large body of OTHER, unrelated drift across the tracker (legacy
`dispatches[].model` held as a bare string rather than the `{family, id}` object the schema has
required since #254; `unexpected-null` on `adoptionEntryText`/`followUpsText` on reports finalized
before #350 moved those fields inside the fence; `unexpected-null` on some `pipelines[].seconds`
entries; `missing-required` on a handful of very early `dispatches[]` entries predating #349's
server-stamped `started`; and pre-existing prunable stray keys — `dispatches[].round`/`.note`/
`.outcome`/`.aborted`, a top-level `follow_ups`, `review.rounds[].by_severity.untagged`/`unspecified`/
`observation`/`info`, `review.rounds[].mr`, `extra_mrs`, `verify` — already reachable via `ctx.removed`
even before this Task's own fix). **None of this is Issue #452/#453's defect class, and none of it is
this Task's own scope:** it lives in `dispatches` (this Task's own scope boundary explicitly excludes
touching `dispatches` on any report) or in fields `report_correct_mined_fields` does not cover at all
(`adoptionEntryText`/`followUpsText` are AUTHORED text, corrected only via the separate
`report_correct_authored_text` tool; the stray keys need the prune tool's own `--write` pass, a
different repair mechanism entirely). Consequently `tooling/report-schema-normalize.cjs --check` does
**not** read clean tracker-wide even after Tasks 305-311 are repaired — only the five-field
`route`/`review`/`qa`/`pipelines`/`code` defect class this Task exists to fix is fully accounted for.
Cleaning the rest is out of this Task's scope and is named as a follow-up candidate for the Architect,
not attempted here.

**The repair itself — blocked by a genuine permission floor, not attempted around it.**
`report_correct_mined_fields` is Architect-only (`role "coder" may not call tool
"report_correct_mined_fields" — not listed for this role, default posture is deny`, confirmed by
calling it directly). Per `.claude/field-notes.md` §6, "a permission floor is an escalation, not
grounds to borrow a stronger identity" — this Task mined and verified every corrected field value for
all seven Tasks (route from `resource_label_events`; review from each MR's own `[Severity: ...]`-tagged
discussion threads, bucketed by `status::review` label windows since `dispatches: []` on all seven
leaves no live dispatch window to bucket by instead — Task 307's own five sub-3-second `status::review`
windows never reached a real Reviewer dispatch, corroborated both by their own duration and by the
superseded prose's own account, and are excluded from its `review.rounds[]` rather than counted as
zero-thread rounds that never happened; qa is `null` on all seven, this project does not dispatch QA;
pipelines from the Pipelines API; code from `git diff --shortstat`/`git log --oneline` between each
Task's own merge commit's two parents, using `git merge-base` rather than the naive "other parent" once
Task #308 demonstrated the naive form can pick up an unrelated Task's own changes when merge order does
not match Task-number order) but could not execute the correction calls itself. The mined values are
recorded in this Task's own closing summary for the Architect to apply verbatim.

## `backfill-dispatch-tokens.cjs`: protected entries — decision record (Task #466)

**Origin.** Task #462's own backfill run over this project's tracker deliberately restricted its
`--write` pass to reports whose `dispatches[]` entries carried NO token fields at all, after a dry run
over Task #294 (six dispatches, every one a complete, live-measured six-field split) showed the tool's
own `(role, kind, order)` mapping disagreeing with the stored values by six- and three-fold on the two
positions it matched, and nulling the other four outright. Task #466 exists to work out WHICH side was
wrong before anyone runs this tool over a populated report again.

**Which side was wrong: the tool's mapping assumption, not the stored values — established from the
actual local transcripts, not from the mapping rule's own description.** Task #294's session transcript
(`ac4d701a-e9a4-4995-a4f5-bd66965780db.jsonl`, still on disk) carries only TWO distinct `agentId`
values for the whole Task — one for every "devops" notification, one for every "reviewer" one — despite
the report recording three dispatches per role (initial + two rework rounds each). The orchestrator
RESUMED the same sub-agent across all three rounds per role instead of spawning a fresh one, and the
dispatch subject text stayed "pointer convention" throughout — it never became "rework r1"/"rework r2"
— so every notification for that `agentId` decodes to `kind: "initial"`. Mining that single, resumed
transcript file end-to-end (`mine-dispatch-tokens.cjs --agent-id <the devops agentId>`) measured
`tokens: 40170136`, spanning `started` = the report's own seq1 `started` through `ended` = the report's
own seq5 `ended` — i.e., ONE mining unit covering all three "devops" rounds. Summing the report's own
three separately-recorded devops entries (`6865022 + 12638880 + 20666190 = 40170092`) reproduces that
measured total to within 44 tokens (plausibly a trailing turn after the last per-round measurement
point) — the reviewer side reproduces its own total EXACTLY (`4836257 + 4597221 + 7563610 = 16997088`,
matching the mined `16997088` bit-for-bit). The stored per-round values are correct, live measurements;
`mine-dispatch-tokens.cjs`'s foundational assumption — one `agentId` is one dispatch — breaks when an
orchestrator resumes a sub-agent across rounds instead of dispatching a fresh one per round, collapsing
several report-tracked rounds into a single, larger mining unit that can silently outrank a correct
smaller stored figure at whatever cursor position the `(role, kind, order)` rule happens to pair it
with.

**The fix: protect by entry completeness, not by report-level "nothing populated" scoping.** The
distinction the header now enforces is mechanically decidable per `dispatches[]` entry — all six token
fields present and non-null, or not — and is checked BEFORE consulting the mined cursor at all:
`isCompleteSplit()` gates skip-and-never-touch, matched or not. This is deliberately stronger than
merely gating the null-on-unattributed path (Task #466's own framing of the first defect alone): #294
proves a "matched" position is not trustworthy either, once the entry it would overwrite already
carries a complete split — the resumed-agent mining unit can and did present itself as a legitimate
match. Protecting at the report level (this project's actual 2026-09 backfill scoping rule: run only
over reports whose dispatches carry no token fields at all) is a strictly coarser version of the same
guarantee; the entry-level version subsumes it and additionally lets an otherwise-populated report with
one genuinely incomplete straggler entry be backfilled safely. The report-level rule that made the
2026-09 run safe is recorded in the tool's own header (never left standing only in this Task's tracker
comment) precisely because a safety rule that survives only in a Task comment is one session away from
being lost.

## Parent-Issue Closure Sweep — detection mechanized (Task #468)

**Origin.** Issues #459 and #460 sat open after every one of their child Tasks had closed — caught by
the project maintainer, not the Architect, and it had already been missed twice in the same run. The
sweep's own coupled classifier transition (Task #270 rework r1) had always been mechanized; the
**detection** half — was the just-closed Task its parent's last open child? — was only ever procedure
text in `core/task-close.md`, something the Architect had to remember to check by hand after every
single Task close.

**The fix.** `item_close`'s Task arm now performs the detection itself, in the same call that closes
the Task: it reads the parent's remaining children off the hierarchy widget (the same read
`work_item_children` already performs, never REST `issues/<iid>/links`) and acts on three outcomes —
no parent (silent, the ordinary case); a parent with another open child (left untouched, reported by
name); the Task was the last open child (the parent is closed through `closeIssueCoupled`, the exact
function the direct Issue-close arm already calls, not a second implementation of the same transition).

**The decision Task #468 named as its own to take: silent vs. explicit parent closure.** Settled as
EXPLICIT — a `parent` key is always present in the Task's own `item_close` result once a parent exists
and was checked, on both the "left open" and the "closed" outcomes, never folded silently into the
Task's own `closed: true`. The reasoning: closing an Issue is an event, not a side effect of closing one
of its Tasks, and this very Task exists because an ABSENT closure went unnoticed for an hour — a result
that can state a closure which DID happen is exactly what would have made the absent one visible sooner
too. The no-parent case is the one outcome that stays silent (no `parent` key at all), on the opposite
argument: it is the ordinary result for most Task closes, and a field that fires on every single close
saying nothing happened is exactly the kind of notice a reader learns to stop reading.

**What stayed the Architect's own step.** The tool acts only on tracker facts it can read mechanically
(open/closed state of a parent's own children); it does not touch worktree cleanup, the blocked-label
sweep, or any of `core/task-close.md`'s other close-time procedures, none of which this Task's scope
named.

## Adoption-Entry Recording — decision record

**`report_get`'s own `adoptionEntryText` field became genuinely readable back in two steps.** Task #346
first made the answer readable back at all, from a prose paragraph beside the JSON fence, parsed out by
position. Task #350 moved the answer INSIDE the fence instead, as an ordinary field — closing a residual
gap Task #346's own anchoring fix could narrow but never fully close (one sub-shape of the old prose
format was proven mathematically indistinguishable from a different, legitimate report; see
`tooling/mcp-gitlab/tools/lib/report-schema.cjs`'s own decision record for the proof). The
`followUpsText` field next to it was moved the same way, in the same Task #350, for the same reason.

## Sub-session resumption and the one-agentId-one-dispatch assumption — decision record (Task #467)

**Resuming a role's own already-dispatched sub-session across a Task's rework rounds is the norm
(`core/workflow.md` §11's Mechanic, point 2), and the miner's attribution model was built before that
practice was named.** `tooling/mine-dispatch-tokens.cjs` ties usage to a dispatch by `agentId`, one
`agentId` per finished `<task-notification>` label — an assumption that a resumed round breaks on
purpose: the same `agentId` then spans every round it was resumed for, inside one continuous sub-agent
transcript with no visible internal round boundary.

**The choice: keep agentId-based attribution as the default, mark the resumed case as a known,
detectable limitation, do not rearchitect to time-window slicing.** Both options were weighed:

* **Time-window attribution** — bucket a resumed agent's own raw per-message timestamps against each
  report `dispatches[]` entry's own server-stamped `started`/`ended` window, instead of matching whole
  mined dispatches by `(role, kind, order)`. It structurally solves the resumed case: it needs no notion
  of "resumption" at all, works identically whether an `agentId` covers one round or several, and each
  report entry already carries the window it would bucket against.
* **agentId-based attribution (kept).** Exact for the overwhelmingly common case — a genuinely
  single-round dispatch, where matching by `agentId` and matching by time window agree completely — and
  it is what already ships, tested, with a table-driven oracle (`tests/mine-dispatch-tokens*.test.sh` /
  `tests/backfill-dispatch-tokens.test.sh`) built around it.

**Why time-window lost.** Rearchitecting the miner's attribution model is a strictly larger and riskier
change than documenting a known limitation on the one case that breaks: a timestamp-bucketing rewrite
introduces its own new failure mode — a message landing on the wrong side of a round boundary at the
exact instant a round handed off — that is *harder* to verify than the case it would close, because
there is no server-stamped ground truth for which side of a boundary an individual assistant turn
belongs on (only the report's own coarse `started`/`ended` windows exist, and those are round-level, not
message-level). The resumed-sum defect this decision responds to was found and fully corrected by
inspecting local transcripts by hand, precisely because the mechanical signature is easy to state and
check (a `(role, kind)` report group whose first entry carries a value and whose later entries are
null) and easy to distinguish from an honest, unrelated attribution gap (cross-checking whether that
first entry's own `agentId` genuinely interleaves with the OTHER role's dispatch for the same Task). A
one-off audit that is cheap to run by hand is not sufficient grounds to accept a structurally riskier
miner for routine use. `tooling/mine-dispatch-tokens.cjs` and `tooling/backfill-dispatch-tokens.cjs`
both carry this limitation in their own headers now, and `core/task-close.md`'s "measuring procedure"
section states it for a reader of the methodology.

**The audit this decision came out of, and its numbers, are `docs/token-split-backfill-audit-run.md`**
— kept separate from this decision record the same way `docs/dispatch-model-kind-repair-run.md` is kept
separate from its own neighbouring decision document: this file is the design reasoning, that one is
the numbers from the one time it was actually run.

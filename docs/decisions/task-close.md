# Decisions & History — the execution report (`docs/task-report.md`)

Companion to `docs/task-report.md` (the file was `core/task-close.md`, a vendored Task-close procedure, until the
close became carried by the tools; entries below that say `core/task-close.md` mean that text, which now lives in
`docs/task-report.md` and the tools' own descriptions), mirroring its structure (`docs/instruction-authoring.md`'s rule: an instruction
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

**`report_finalize` mines the six GitLab-side fields itself, withdrawing the earlier
"validates, never computes" principle — Task #477.** Before this Task, `core/task-close.md` stated
plainly that `report_finalize` "validates the mined fields ... it does not repair or coerce what it is
given" — the Architect (or, in practice, the agent orchestrating a Task's close) computed
`route`/`timing`/`review`/`qa`/`pipelines`/`code` by hand, from its own reading of the tracker, and
passed the result in as `fields`. That principle held exactly as long as "outside this tool" genuinely
meant "computed by a separate, verifiable process" — a script, a second tool call, anything a defect
could be traced through. It did not: in every real close this project ran, "outside" meant an agent's
own memory of the Task's history, re-derived from context on the spot, with no artifact to check it
against. The defect that motivated this Task was exactly that gap — a Task's report shipped GitLab-side
figures the Architect had reconstructed from memory rather than measured, and nothing in the tool chain
could tell a correctly-measured report from a misremembered one; both validate identically, since
`report_finalize`'s own schema check only ever asked "is this shaped like a mined field", never "was
this actually mined". Moving the computation INSIDE `report_finalize` (`tooling/mcp-gitlab/tools/lib/
report-mining.cjs`) closes that gap the same way Task #349 closed the equivalent one for `dispatches[]`
`started`/`ended` (see below): by making the tool the sole source of the value, rather than trusting a
caller — human or agent — to have computed it correctly and just checking its shape.

**What stayed caller-supplied, and why — the same Task.** `review.cap`/`qa.cap` (a project's own
configured rework-cap policy constant, prose in that project's docs, not a GitLab-side fact) and
`code.tests_added` (no portable, mechanical "test method" unit exists across every stack this schema
serves) are not mined by this change — inventing either would replace one guessed fact with another,
which is not what this Task exists to fix. `timing.closed` and a Task's own currently-active status
segment (`stage_seconds`/`awaiting_answer.seconds`) are left absent by `report_finalize` itself for a
related but distinct reason: they are not YET knowable at the moment finalize normally runs (before the
separate `item_close` step), not facts nobody can compute — filled in later, once genuinely known, via
`report_correct_mined_fields`. **Superseded by Task #478, immediately below:** both are now mined too,
by stamping the same closing-instant approximation rather than waiting for a correction call.
**Superseded in part by Issue #606 / Task #607, at the end of this file:** `code.tests_added` stays
NEVER mined (that half of this paragraph is unchanged), but it gains a genuine AUTHORING path at
`report_finalize` itself and becomes REQUIRED there — before Task #607 the only way to record it was
`report_correct_mined_fields`, a POST-finalize correction of a value that was never actually wrong.

**`fields: "none"` withdrawn from `report_finalize`, and `timing.closed`/the still-open status segment
mined by the tool itself — Task #478, the second of three Tasks under Issue #476.** Once Task #477 made
mining unconditional, "this Task has nothing to mine" stopped being a claim `fields: "none"` could
honestly assert on behalf of a caller: `timing` in particular is minable from `resource_label_events`,
which exist for every Task, including a pure tracker chore that never grew a branch. `"none"` is refused
outright now (`validateMinedFields`), and `report_finalize` mines every one of its six fields
unconditionally, on every call — there is no longer a code path in which finalizing without computing
them is even possible.

`timing.closed` is stamped by `report_finalize` itself: the Task item's own REST `closed_at` when GitLab
already reports it `state: "closed"` at that moment, otherwise the call's own clock
(`new Date().toISOString()`). The SAME resolved instant also closes the Task's own currently-active
status segment (`mineTiming`'s `closedAt` parameter) — the identical "not yet knowable at finalize time"
gap the paragraph above named for both fields, closed the same way for both rather than leaving one
still absent beside the other. The two differ from the item's true closing instant by, at most, the gap
between `commands/close.md` finalizing the report (step 3) and closing the item (step 5) — measured on
this project's own live pipeline (below) at 4-34 seconds, never minutes.

**What filled `closed` on the ~607 pre-existing reports that already carry it — identified from
evidence, not inferred.** Before this Task, `report_finalize` never computed `timing.closed` at all
(Task #477 explicitly left it out of its own scope, and no earlier version of the tool computed
`timing` in any form); a report carrying it was populated because the closing Architect included it,
by hand, inside the caller-supplied `fields.timing` object at the ORIGINAL `report_finalize` call —
`core/task-close.md`'s former "computed elsewhere ... by the Architect's own tracker reads" principle
this file's own "Data Principles" entry above already describes. Two directly measured examples confirm
the mechanism, rather than merely being consistent with it:
* Task #477's own report: `timing.closed: "2026-09-03T17:52:40.000Z"`. That Task's own
  `resource_label_events` record its actual closing act (the `status::review` label removed, together
  with `handoff::done`) at `"2026-09-03T17:53:14.723Z"` — 34 seconds AFTER the value the report carries.
  The recorded report carries no `corrections[]` entry for `timing` at all, ruling out a later
  `report_correct_mined_fields` repair as the source.
* Task #479's own report: `timing.closed: "2026-09-03T16:20:40.000Z"`, against an actual closing act
  (the same `status::review`/`handoff::done` removal) at `"2026-09-03T16:20:44.311Z"` — 4 seconds later.
  Same absence of any `corrections[]` entry.

Both values are hand-typed, not machine-read, on two further, independent grounds beyond the timing
gap itself: (1) both carry SECOND precision only (`.000` milliseconds), unlike every genuinely
API-sourced timestamp in the same reports (`timing.created`, every `dispatches[].started`/`ended`),
which all carry real sub-second precision down to the millisecond; (2) both values are chronologically
EARLIER than the tracker's own record of the actual closing event, which a value read back FROM the
tracker after closing could never be. Both facts are exactly what `report_finalize`'s own new stamp
(this Task) now automates mechanically: a value taken from "now" at finalize time (`commands/close.md`
step 3), a few seconds before the Task is actually closed (step 5). This finding closes the "whatever
fills `closed` on the other 607 reports is doing it some other way" question Issue #476 posed —
recoverable from the tracker's own evidence, not a guess, and not the SAME mechanism (a
`resource_label_events`-derived correction) speculated about before this Task's own investigation.

**Why the still-open status segment is mined too, rather than left as a separate, undecided gap.** Issue
#476 named `timing.closed` and the still-open segment's own `stage_seconds` contribution as two
instances of the identical "not yet knowable at finalize time" cause, and left the second one an open
question for this Task to decide rather than a settled scope boundary. Once `report_finalize` computes a
closing-instant approximation for `timing.closed` anyway, withholding it from the one other field that
needs the exact same instant would be an inconsistent half-measure — the same reasoning, applied to only
one of its two instances, for no reason connected to the reasoning itself. `mineTiming`'s own `closedAt`
parameter therefore closes BOTH: `timing.closed` directly, and any segment still open at mining time
(ordinarily the Task's own current status, occasionally a still-open `awaiting-answer` park) as ending at
that same instant. `mineTiming` stays callable with no second argument at all — every existing caller
keeps working, with both fields left exactly as absent as before this Task, the same backward-compatible
shape `report_correct_mined_fields`'s own additive fields already establish.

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

**`outageDelayed` — an additive, caller-asserted marker for a dispatch window whose close was
delayed by an MCP channel outage, never a caller-supplied timestamp — Task #484, caught on this
project's own `/turnkey 442, 476` run, where the MCP channel dropped mid-run.** `report_patch_dispatch`
stamps `ended` from its own clock at the instant the call is handled — deliberately, so `started`/`ended`
can never be caller-fabricated (Task #349, above). But closing a window still requires that same
channel: when it is down, the window closes not when the dispatched sub-session actually returned, but
when the channel comes back up. Measured on the run that surfaced this: Task #479 `seq 2` (reviewer)
recorded `15:49:12Z → 16:14:35Z` (~25 minutes) against an actual sub-session duration of 232884 ms
(~3m53s); Task #477 `seq 1` (coder) recorded `15:30:12Z → 16:13:27Z` (~43 minutes) against an actual
1642435 ms (~27m22s). Both figures sat in finalized/draft reports as fact, and the corruption is not
random — it is correlated with runs that went wrong, since those are exactly the runs with an outage, so
the data is worst precisely where someone would look to understand what happened.

**Three shapes were weighed; shape 1 was chosen.**
1. *(chosen)* An `autoClosed`-style additive marker: the entry keeps its honest, server-stamped `ended`;
   a separate, additive field records that the close was delayed by an outage, so a consumer can exclude
   that window from duration statistics instead of averaging a lie.
2. *(rejected)* A server-side close-on-reconnect, stamped from the last observed liveness rather than
   the reconnect instant. Rejected as not honestly implementable: the server has no independent
   knowledge of when the sub-session actually returned — it would be inventing a timestamp from a signal
   it does not have, the same defect Task #349 closed, wearing a server-side badge.
3. *(rejected)* A caller-supplied `ended` plus a stored reason, the same shape `tokensUnavailable` (Task
   #479) uses for an unmeasurable *value*. Rejected because it reopens exactly the hole Task #349 closed:
   a caller-supplied timestamp for a quantity the server is specifically designed to measure itself.
   `tokensUnavailable` is not a counter-example — a reason string for an *unmeasurable* quantity is a
   different thing from a caller-supplied *value* for a quantity the server can and does measure on its
   own. The goal — letting a consumer tell an outage-delayed window from a genuinely long one — is fully
   achieved by shape 1's marker, without any caller ever supplying a timestamp.

`started`/`ended` stay exactly as Task #349 left them: permanently uncorrectable, never caller input.
This Task makes the resulting duration figure **readable as unreliable**, never editable —
`outageDelayed` is accepted by `report_patch_dispatch` only together with `close: true` in the same call
(the only moment an operator actually learns the channel was down), and is modeled explicitly on two
existing shapes at once: `autoClosed`'s additive-and-optional-on-the-entry carrying (a fact about HOW the
window closed), and `tokensUnavailable`'s caller-asserted-reason-string carrying (never inferred, never
silent). `core/task-close.md` records the resulting rule directly, beside its existing `autoClosed`
paragraph; this entry is only the history and the rejected alternatives behind it, per this file's own
routing rule.

The two already-recorded inflated entries above (Task #479 `seq 2`, Task #477 `seq 1`) are left exactly
as they are — historical fact, not retro-edited by this Task. Whether they are ever repaired is a
separate, per-class backfill decision (Task #480's own scope), not this Task's.

## `outageDelayed` generalises into `closeDelayed` — Task #485, caught on Task #484's own closing report

**Why the narrower spelling did not survive contact.** Task #484 shipped `outageDelayed` for exactly one
cause — an MCP channel outage between a dispatch returning and `report_patch_dispatch` next being
reachable. Hours later, closing #484 itself surfaced a second cause producing the byte-for-byte identical
symptom, on #484's OWN report: `seq 3` (reviewer) recorded `16:38:50Z → 17:53:39Z`, a 75-minute window,
against a measured actual sub-session duration of 151814 ms (~2m32s). The MCP channel was healthy
throughout — there was no outage to assert `outageDelayed` for. The window simply stayed open for ~72
minutes after the Reviewer returned, because the Architect was mid-run on a sibling Task and closed it
only when it came back around to finalize this one. A marker spelled for one cause cannot be raised for
the other, and — worse than merely missing that one entry — a reader who learns "no `outageDelayed`
present" to mean "the duration is fine" draws exactly the wrong inference the moment a second cause with
no marker exists at all.

**The correction to this Task's own framing, decided by the Architect before dispatch (recorded in full
on Task #485 itself, summarised here only for continuity with the entry above): the "write the
procedure" option was never actually available.** The procedure this Task's own second candidate answer
proposed — close a dispatch's window the instant the sub-session returns — already exists, verbatim, as
this project's own `core/workflow.md` §11 round-loop instruction, and had already failed three times in
the very run that produced #484's own inflated `seq 3`. Restating a rule that already lives in the one
place the orchestrating role reads, and already failed there, fixes nothing; a second copy of it anywhere
else is exactly the instruction-drift this repository's CI exists to prevent. The chosen answer is
therefore schema-side generalisation, not a rewritten procedure.

**The shape: `cause` from a closed set, plus a mandatory `reason` — not a wider free-text string.** Three
candidate cause values were named directly in Task #485's own text: `channel-outage` (the #484 case),
`orchestrator-delay` (the case that motivated this Task), and `other` (an escape valve for a cause neither
of the first two names, so the closed set never blocks an honest report of something unanticipated).
`reason` stays mandatory and non-empty even for the two named causes, not only for `other` — the point of
a caller-asserted marker is that it cannot be raised silently, and a bare enum value with no supporting
account would degrade back toward that. The two-key `{cause, reason}` object reuses `report_finalize`'s
own `outcome` argument shape (`{value, ...}` — a closed-set fact plus companion detail) rather than
inventing a third validation style on the same schema.

**The third decided point — whether anything mechanical can catch an undermarked late close — has a
narrower negative answer than an earlier revision of this record stated, and the narrowing is itself
recorded here (MR !525 review round 1, Major finding): no AUTHORITATIVE, deterministic mechanical
VERDICT is possible — not "no mechanical check of any kind is possible".** The earlier text over-reached:
its own justification only ever proved the narrower claim, and a limit written wider than what was proved
reads as "this whole category is closed forever", which stops the next person from looking again — worse
than recording nothing.

**What the narrower claim rests on, unchanged from the earlier text.** The token-split refusal this
Task's own instructions used as the target shape catches a MISSING measurement structurally: it can see,
from the persisted report alone, that every token field on every entry is `null`, and refuse to finalize
on that basis with no judgment about what the true figure should have been. A late-close check has no
equivalent structural fact to test for an AUTHORITATIVE verdict. The only two instants that matter — when
the dispatched sub-session actually returned, and when `report_patch_dispatch`'s `close: true` call was
actually made — are known to two different parties: the orchestrator learns the first from the
notification that wakes it (this Task's own text says so explicitly), and the server stamps the second
itself, from its own clock, the moment the call is handled (#349). The server has no independent access
to the first instant at all — not a stale copy, not a derivable proxy, nothing — so any rule that would
REFUSE or REWRITE a fact on this basis ("refuse a window open longer than N minutes", "require
`closeDelayed` past some threshold") would not be checking a fact, it would be guessing a plausible
duration and treating the guess as ground truth: exactly the dishonesty this same decision record's own
#349 entry above already rejected once, in the opposite direction (a caller-supplied timestamp merely
"not impossible on its face"), now reappearing as a server-supplied plausibility judgment standing in for
a fact instead of a caller-supplied value standing in for one. There is no shape of an AUTHORITATIVE check
that stays honest, so none is added: `closeDelayed` remains, for that purpose, a caller-asserted account
of a fact only the orchestrator can ever know, the same epistemic boundary `tokensUnavailable` (#479)
already accepts for a token split no server can independently measure either.

**Left explicitly OPEN, not rejected: a non-binding heuristic detector.** The class the rejection above
does not reach is a detector that never stands as a verdict at all — it never blocks `report_finalize`,
never refuses a call, and never rewrites `started`/`ended`/`closeDelayed` — it only flags an entry whose
window looks anomalously long relative to some signal (token-to-duration ratio, distribution against a
Task's own or the project's own history, or another signal not yet identified) and carries no
`closeDelayed`, as a candidate for a human to look at. This is not quite the "boundary vs. detector" shape
`workflow.md` §10 and `reviewer/SKILL.md` §5 describe for the hook layer — there, a detector's own
incompleteness is harmless specifically because a separate BOUNDARY guard still enforces the property
regardless, and no such boundary exists or could exist here (that is exactly what the narrower claim above
establishes). What DOES carry over from those sections is the narrower, still-load-bearing principle: a
guard whose job is to POINT, never to ADJUDICATE, does not need to be complete, authoritative, or backed
by ground truth to be worth having — the standard this decision measures a late-close detector against is
"does it plausibly help a human look sooner", not "is it correct". Whether building one is worth the cost,
where it would live (this MCP server's own mining tooling is the natural candidate, since it already reads
`dispatches[]` for other purposes), and what signal would actually discriminate a genuine late close from
a genuinely long dispatch are all undecided — this Task does not settle them, and they are named here so
the question stays visible rather than silently closed by the narrower claim above.

`started`/`ended` stay exactly as Task #349 left them: permanently uncorrectable, never caller input. This
Task, like #484, makes the resulting duration figure **readable as unreliable**, never editable. The two
already-recorded `outageDelayed`-shaped entries from #484's own history (Task #479 `seq 2`, Task #477
`seq 1`) and the newly-identified `seq 3` on #484's own report are left exactly as they are — historical
fact, not retro-edited by this Task; whether they are ever repaired is Task #480's own per-class backfill
decision, unchanged by this Task.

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

## The report schema becomes the runtime authority; close-time completeness — decision record

**Before this Task, the shipped JSON Schema was documentation, never enforcement.** Every check on the
write path was a hand-written mirror in `tools/lib/report-schema.cjs`, kept "consistent by hand" with
the schema file — two sources of truth for one shape, free to drift silently, and the schema's only
actual runtime consumer was a human-invoked, occasional maintenance script that ran on already-stored
notes. This Task closes that gap: the schema file is validated at runtime, on every report write, and a
non-conforming document is refused before it is ever persisted.

**The engine reused, not reinvented.** The MCP server already had a small, self-contained JSON-Schema-
subset validator enforcing every tool's own `inputSchema` before its handler ever runs. Extending that
SAME validator's dialect (a handful of keywords the report schema needs and the tool-argument schemas
never did: an exact-value constraint, a numeric lower bound, a string minimum length, a schema-shaped
"every other key" constraint, a way to compose one schema on top of another, and a way to point at
another schema file by name) and pointing it at the report schema too was strictly less machinery than
building a second, parallel validation engine — and it means the two surfaces (a tool call's arguments,
a report document) are provably held to the same standard of rigor, not two independently-maintained
ones.

**One chokepoint, not seven independent write paths.** Every tool that ever creates or updates the
report note now goes through a single `persistReport` function: validate, then render, then write. A
tool forgetting to validate before writing is no longer a reachable state.

**A finalized report needs a STRICTER bar than a draft one, expressed as one more schema document
composing onto the first, never a second copy of the shape.** The base schema states the shape once; a
sibling schema references it and adds only the stricter `required` list a finalized report must satisfy.

**Shape is not the same fact as completeness, and this is where a first pass at this Task under-
delivered, before an Architect-and-user audit widened it back to the original ask.** A schema's
`required` list only proves a KEY is present — it says nothing about whether the value behind that key
is the genuine, mined fact rather than a null standing in for one. The first version of this work only
auto-refused a `null` mined value for one field (the field this repository's own mining code happens to
document as sometimes genuinely un-minable — no default branch to diff against, no MR either), while
leaving the other three minable fields free to be `null` through both finalize and close, reasoning
that those three are null far more often in this repository's own SYNTHETIC TEST FIXTURES (which never
populate a fake label-event history) than in real production use. That reasoning was correct about the
MECHANISM but wrong as a ground for the DECISION: the user's own binding requirement was unconditional
over every field the finalized profile requires, and "a test fixture would need updating" is a cost to
pay, never a reason to narrow a product guarantee. The audit also found the narrowing was not even
theoretical — this project's own shipped test suite already had a "valid finalize succeeds" case that
finalized with two of those three fields left `null` and asserted success, demonstrating live the exact
gap the guarantee was supposed to close. The fix: every one of the four minable fields the finalized
profile requires is now held to the identical rule — refuse if still `null` after mining, unless the
caller's own explicit escalation argument supplies a value and a reason for exactly that field, refused
outright if mining already produced a real value (the escalation exists for genuinely missing data,
never as a way to override a measured one) — and the fixtures that used to rely on the gap were given
real synthetic label-event history (or a direct escalation) instead of being left to exploit it.

**Why the completeness rules split into two different enforcement points, not one.** Three of the
completeness rules (review/qa null only when the role was never dispatched; the merge request null
only when a no-diff-outcome explains its absence; the token-split presence rule) are enforced ONLY at
Task-close time, deliberately not on every write: an already-shipped correction workflow exists
precisely to fix an interim "finalized without an outcome yet" report AFTER it was written but BEFORE
the Task closes, and a write-time refusal on every persist would foreclose that workflow before it
could ever begin — there would be nothing left to correct. The fourth rule (the four minable fields
must never be `null`) is different in kind, not merely degree: nothing about correcting one of those
four fields back to a silent `null` is ever legitimate, so that rule is enforced at BOTH points — once
at finalize time (so the gap is never created), and independently again at close time (so a later,
otherwise-legitimate correction tool cannot silently reopen it). Collapsing all four rules onto one
enforcement point would have meant either blocking the outcome-correction workflow that already ships,
or leaving the one rule that has no legitimate exception exploitable through it.

## Task #544 — the 21 zero-dispatch Tasks: cause established, recoverability measured per-Task

**Population:** Tasks #305-#311, #321, #325, #326, #362, #363, #388-#390, #392-#394, #397-#399 — a real
branch and 1-9 commits each, `dispatches[]` empty. Investigated per Issue #537 item 4; this Task's own
brief was investigation only, not repair (a competing vocabulary would pre-empt sibling Task #540's own
closed-set design for "unmeasurable" reasons).

**Cause, established from evidence, not inferred:** `report_open` (call it at first dispatch) was
already documented in this very file since Task #254 (2026-08-23). The obligation to also call
`report_append_dispatch`/`report_patch_dispatch` **per round, live**, was NOT wired into the actual
round-loop procedure (`core/workflow.md` §11) until Task #365, commit `64b7078` (2026-08-29 03:29
+0500) — six days later; that commit's own message states the gap plainly: the obligation "was stated
only in task-close.md ... read at close, not in the loop that has to execute it every round." Before
that, whether an orchestrating session actually called `report_append_dispatch` depended entirely on
that session's own diligence in re-reading close-time prose, with no live-loop prompt forcing it.

Direct measurement against the surviving local orchestrating-session transcripts (`.jsonl`,
`~/.claude/projects/C--dev-agent-core/`, all still on disk — the population is 8-11 days old as of
2026-09-06, well inside the harness's own transcript retention, contrary to this Task's own prior
"probably already cleaned" assumption) confirms the mechanism directly, not just the timing:

* Session `aed7f1ca-aaf5-44d7-a716-60962a2d2a9f` (2026-08-26 19:10-23:09 UTC) called `report_open` for
  #305-#311 (7/7) and `report_append_dispatch` for **zero** of them.
* Session `6e07adc0-5bb7-4482-ad09-bc9481eef341` (2026-08-27) called `report_open` for 15 Tasks
  including #321/#325/#326, and DID call `report_append_dispatch` for 12 of those 15 (#322-#324,
  #327-#334, #337) — but not for #321, #325 or #326. The omission is therefore a per-Task lapse within
  an otherwise-compliant session, not a session-wide blind spot — evidence against "the session never
  knew", for evidence toward "an unenforced, easy-to-skip manual step".
* Session `0513286e-ffa4-41cd-9953-a7c4d7f48bf3` (2026-08-28 21:22 - 2026-08-28 23:01 UTC) opened
  #362/#363/#364/#365 and called `report_append_dispatch` only for #364/#365 — #365 being the very Task
  that then wired the fix into §11, hours later (03:29 +0500 = 2026-08-28 22:29 UTC, inside this same
  session's own window).
* Session `bcce871e-81ca-42ca-b971-b7189617dcd8` (2026-08-29 16:39-20:32 UTC) opened reports for
  #388-#390/#392-#399 and called `report_append_dispatch` for **none** of them, **even though the §365
  fix had already landed and been re-vendored** (`.claude/` re-vendored to v2.0.5 at 2026-08-28 22:54:33
  UTC, before this session started) — this session's own context still carried v2.0.6 by the time it
  ran. This batch has a second, distinct, SELF-DOCUMENTED cause on top: Task #388's own `report_finalize`
  call (in the same session, same message flow as its own `report_open`) states outright — *"this report
  was opened at close rather than at first dispatch, so `dispatches[]` is empty and the timing/review
  fields are absent rather than measured."* The scaffolding for this batch was created retroactively at
  close time, in one sweep, not live during dispatch at all — a second, independent failure mode landing
  in the same date window as the first, not one root cause covering all 21.

**Recoverability, measured per-Task with `tooling/mine-dispatch-tokens.cjs --session <path> --all`
(never assumed):**

* **#305, #306, #307, #308, #309, #310, #311, #321, #325, #326, #362, #363 — RECOVERABLE, and
  recovered as a measurement (not yet written back — out of this Task's own investigation-only scope).**
  The three sessions above still hold, in their own `subagents/` directories, every sub-agent transcript
  for these dispatches, and the parent transcript's own `<task-notification>` join resolves cleanly. Full
  role/kind/model and five-way token split were mined for all of them — e.g. Task #305: `coder/initial`
  (input 62, output 1159, cache_read 1,783,941, cache_write 72,252, tokens 1,857,414,
  2026-08-26T19:34:49.534Z-19:37:55.450Z) and `reviewer/initial` (input 22, output 382, cache_read
  659,539, cache_write 76,846, tokens 736,789, 19:38:27.328Z-19:40:07.565Z). #321/#325/#326 and
  #362/#363 mined identically clean, full role/kind breakdowns for every round including rework.
* **#388, #389, #390, #392, #393, #394, #397, #398, #399 — NOT cleanly recoverable by the same, exact
  method.** `--all` on session `bcce871e` finds 0 attributed dispatches and 36 unattributed ones (no
  `<task-notification>` join resolves for any of them) — this session ran hours after Tasks #356/#358
  (worktree-isolated continuous scheduling) landed, and the notification shape this tool parses may not
  be what that new round loop emitted; not established further, since establishing it would mean
  attempting a reconstruction this Task's own brief rules out. A courser check (grepping the 36
  sub-agent transcripts for each Task's own branch name, e.g. `task/388-fence-heredoc-process-
  substitution`) DOES find matching files — so the underlying data is not gone — but a branch-name
  grep hit is not an exact join (a transcript can cite a branch name in passing, as unrelated work
  citing prior art, without being a dispatch FOR that Task — measured directly elsewhere in this same
  investigation, e.g. many unrelated sub-agent transcripts mention "#305" as cited context, not as their
  own dispatch). Reconstructing this batch's records with confidence needs a dedicated, careful pass
  outside this Task's own scope, not a plausible-fill guess this Task is explicitly told to avoid.

**The 8 legitimate zero-dispatch Tasks (#76, #348, #391, #395, #396, #474, #515, #521) — confirmed
untouched, verified by `report_get`, not merely trusted from the Issue's own list.** #76 and #521 both
carry `branch: null`, `mr: null`, `code.commits: 0` — genuinely never dispatched. #391 is the interesting
case: it DOES carry a real branch and MR (`task/391-settings-hooks-existence-check`, MR !431) and WAS
dispatched to a Coder — but its own report already carries `"outcome":{"value":"absorbed","absorbedBy":
392}`, `code.commits: 0`: the approved work landed on **Task #392's** branch instead, so #391's own diff
is genuinely, permanently zero. This is precisely the shape #543's oracle needs to keep separating from
the 21 above — a Task can be dispatched, reviewed and merged-in-substance while still correctly reporting
zero commits of its own, and the `outcome` field already exists to say so machine-readably. None of the
8 were modified by this investigation.

**Recommendation for the still-open half (recording, not done here) — is it #540's own vocabulary,
applied one level up?** Yes, in substance, with one necessary adjustment. #540 is designing a closed,
machine-computed set of reasons for why a token split is missing on an EXISTING `dispatches[]` entry —
and this Task's own dispatch prompt already names "no `dispatches[]` entry to measure at all" as one of
the cases that vocabulary is meant to cover. But that reason has no home to be recorded IN today: there
is no `dispatches[]` entry to attach it to when the array is empty, and `dispatches` is not one of the
fields `report_correct_mined_fields` can touch (its own `fields` argument covers only
route/timing/review/qa/pipelines/code — verified by reading `tools/report_correct_mined_fields.cjs`'s
own tool description) — nor is `outcome` usable here, since it is gated on `code.commits === 0`, the
opposite of this population (1-9 real commits each). Concretely:
* **Field:** a new, additive, optional REPORT-level field, sibling to `tokensUnavailable` and `outcome`
  in `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json` — e.g. `dispatchesUnavailable:
  {"reason": <one of #540's own closed-vocabulary values, specifically its "no entry to measure" member>}`
  — never a free-text field the agent fills in (the same lesson #537 §2 already drew about
  `tokensUnavailable`'s drift into a standing excuse).
* **Where:** report-level, not nested under a `dispatches[]` entry, because by definition no entry
  exists for it to live inside.
* **Write path:** NOT `report_finalize` (these 12 unresolved Tasks are already finalized) and not a new
  argument on `report_correct_mined_fields` (that tool's per-field validation assumes a MINED value with
  a real shape to check against; "no entry ever existed and none will be recovered" is a meta-fact about
  the array itself, not a value within it). The closer precedent is `report_correct_branch` — a small,
  single-purpose correction tool scoped to exactly one field, with its own validation and its own
  `corrections[]` entry, applicable to an already-finalized report. A same-shaped dedicated tool (or a
  narrowly-special-cased branch inside `report_correct_mined_fields`, mirroring how it already
  special-cases `outcome`) is the two candidate shapes; which one is the Architect's call, not decided
  here.
* **Oracle side:** `report-completeness-oracle.cjs`'s existing `report-zero-dispatches-real-diff` class
  (confirmed present via its own `--self-test-only` mode, 22/22 cases passing at time of writing) would
  then read this new field to distinguish "investigated, confirmed unrecoverable" from "not yet looked
  at" — exactly the disambiguation this Task's own "Done when" asks for, without a second vocabulary.

No file diff was needed to reach this verdict beyond this record; the 12 still-open Tasks above are left
exactly as `report-completeness-oracle.cjs` already found them, pending the Architect's decision on the
field/write-path shape above and, separately, a dedicated attempt (if the Architect wants one) at
reconstructing the `bcce871e` batch by a non-exact method.

**The mirrors that used to duplicate the schema by hand are gone, not merely narrowed.** Every
per-field shape check the schema itself can already express (an object's own key set, a number's lower
bound, a string's non-emptiness, an enum's closed set) is now DERIVED from the loaded schema file at
module-load time, via the same generic validator the persist chokepoint uses — never a second,
hand-written copy of the same fact. What remains hand-coded is exactly the set of rules the schema
dialect genuinely cannot express on its own: cross-field arithmetic (a token split's sum, a upper bound
tied to a sibling field), a conditional-required relationship between two fields, and the completeness
rules above, each carrying its own comment naming why it could not simply be pushed into the schema
file instead.

---

## `tokensUnavailable` stops being a caller argument; `report_finalize` resolves the split itself

**The escape hatch stopped describing an exception.** The original design (the token-split-presence
rule above) refused to finalize a non-empty `dispatches[]` whose every entry carried an all-null split
UNLESS the caller supplied a free-text `tokensUnavailable` reason — designed for a genuinely
unmeasurable case (a rotated-away transcript, a session that crashed before any accounting was ever
written). In practice it became the standing way past the refusal: four Tasks closed asserting the
split "could not be measured", worded as a standing property of the orchestration path rather than a
one-off accident. Measured directly against the local transcripts still on disk for all four: every one
of them had a complete, mineable five-way split the whole time — `tooling/mine-dispatch-tokens.cjs`
recovered it in seconds. The tool was asking the party it could not verify to certify its own
un-measurability, and taking the answer on faith.

**What was considered and rejected: narrowing the escape's wording, or requiring a reason from a fixed
enum the caller still chose.** Either would still leave the actual determination — "is this genuinely
unmeasurable" — in the hands of the one party with an incentive not to have to run the miner. The
premise this decision explicitly discards is "the server cannot measure this itself" — that premise was
true only because nothing had ever wired the measurement INTO the server's own write path; it was never
a structural limit.

**The chosen design: measure it first, from data the server can reach on its own, and reserve the
reason field for when that measurement genuinely comes up empty.** Two data sources are locally
available and were not previously read at finalize time: a durable per-dispatch journal a
`SubagentStop` hook now appends to the instant a dispatch finishes (the numbers themselves, immune to
Claude Code's own transcript-retention cleanup), and the dispatched session's own local transcript
directly, using the identical attribution `tooling/mine-dispatch-tokens.cjs` already performs for a
manual run. `report_finalize` tries the journal, then the transcript, and only writes a reason when
NEITHER produced a number — at which point the reason is chosen by the server itself, from a closed,
machine-readable set (`tools/lib/token-split-reason.cjs`), never accepted as caller prose. The
`tokensUnavailable` ARGUMENT is removed outright, not merely deprecated: a call still passing one is
refused, naming the replacement, so a caller written against the old contract fails loudly instead of
having its input silently ignored.

**One measured limit shapes the design, not an assumption: `SubagentStop` does not fire for an
interrupted dispatch.** Probed directly — a `TaskStop`-killed sub-agent produced `PreToolUse` and
`PostToolUse` events and no `SubagentStop` at all, while its transcript survived with its usage records
intact. A journal-only design would therefore have a permanent, structural gap for exactly the dispatch
shape most likely to need this reasoning in the first place (a crashed or interrupted run) — the
transcript fallback step is mandatory for that reason, never an optional nicety layered on for
completeness.

**The closed-set reason values distinguish "gone" from "never captured" from "nothing to capture",
because collapsing them costs a real distinction.** A transcript that once existed and was found by a
journal/notification match, but is no longer on disk, is a different, PERMANENT fact from a dispatch
neither source ever attributed anything to at all (which may or may not still be recoverable by some
other means later) — and both are different again from a Task that never dispatched anything and so has
no split to explain in the first place. Three sibling Tasks under the same Issue consume this
vocabulary for three different purposes (a per-entry gate, a retroactive population for zero-dispatch
Tasks, a repair of the four Tasks that motivated this whole investigation) — a single freeform string
could not have served any of them without being re-parsed first.

**Closing must never become harder as a side effect of closing this gap.** The refusal this design
removes existed to stop a Task from closing AS IF it had been measured; nothing about fixing that
should introduce a NEW way for a Task to become unclosable over data that genuinely cannot be produced
again. `report_finalize` therefore never refuses over the token split any more, in either direction — it
resolves what it can and records, honestly, what it cannot.

**Out of scope, deliberately: rewriting what is already on disk.** Reports closed under the old design
still carry whatever free-text reason (or measured split) they were given; this decision changes the
write path going forward only. Repairing the specific four Tasks whose stated "unmeasurable" claim was
demonstrably false, narrowing the per-report presence check to per-entry granularity, and populating a
reason for the Tasks that never recorded any dispatches at all are each their own, later, separate
Task — building on the reason vocabulary this decision defines, never re-deriving it.

---

## A round's boundaries are its status transitions — Task #558, superseding/absorbing #555 and #556

**The cause, once more.** A round's record lived in separate calls — open the window
(`report_append_dispatch`), close it (`report_patch_dispatch`) — either of which could simply not happen.
Task #544 (above) is the worst-observed form: 27 Tasks with real commits and a completely empty
`dispatches[]`. The completeness oracle catches this after the fact; nothing had ever prevented it.

**The three-way fork, and why option 1 ("no new vocabulary") was chosen over the other two, stated here
so it is not re-litigated.** The Task text as filed asked whether a round needed its OWN entity, separate
from `status::*`, or a self-edge (`status::impl -> status::impl`) added to the graph, or neither. Both
alternatives were rejected for concrete, measured reasons, not merely on taste:
  - **A `status::impl -> status::impl` self-edge is invisible to the mining this schema exists to
    support.** GitLab emits NO `resource_label_event` when a label already on an item is added again —
    verified against this GitLab CE instance's own behaviour, the same class of empirical check
    `field-notes.md` §1 already records for label deletion/rename. `tooling/check-status-transitions.cjs`
    and every `route` miner reads history from that event feed; a self-edge round would simply never
    appear there, defeating the entire "the mined route tells the truth" premise this schema was built
    on.
  - **A round modelled as its own entity changes a VENDORED transition table every consumer carries, for
    a fact that belongs to THIS project's own accounting, not to the portable methodology.**
    `tooling/check-status-transitions.cjs`'s `ALLOWED_TRANSITIONS` and `policy.cjs`'s `TASK_GRAPH` (which
    binds to it by `require`) ship to every consumer of the `tooling` layer. Widening either to
    accommodate a concept — "how many times has the Task been at this stage" — that is orthogonal to
    "where is the Task right now" would impose that widening on every consumer, whether or not they ever
    needed it.
  - **Option 1 costs exactly one honest gap (see below), and the alternative each of the other two
    options costs is worse, not merely different.** A self-edge is silently unobservable; a separate
    round entity is a vendored-graph change with no portable justification. Declaring the round AT the
    transition — no new graph vocabulary, only new REQUIRED arguments on two already-Architect-only
    tools — buys the actual guarantee (no dispatchable stage is ever entered with nothing declared, no
    report window survives a Task's own close) at the cost of one class of undeclared round this decision
    names explicitly rather than hides.

**A consequence, not a design goal, worth stating so nobody "fixes" it by adding a fictitious edge back
in:** the lap through `status::review` every extra Coder round used to have to perform (entering `review`
and immediately leaving again, purely so SOME transition existed to hang the round declaration on)
disappears on its own under this design — an extra round of the SAME stage no longer needs a status
change at all, because `report_append_dispatch` now performs the identical auto-close
(`autoCloseOpenWindowsForNewRound`) that a status transition performs, without touching `status::`. Those
fictitious segments already sitting in closed reports' mined `route` arrays are historical fact, never
rewritten by this Task.

**Why the finalize-time sweep changed from a zero-length window to an upper bound, a decision independent
of the fork above.** The original #352 sweep (superseded here) wrote `ended = started` — a deliberately
honest "nothing to measure" zero. Once round-open auto-close (this Task) started closing MOST forgotten
windows with a REAL timestamp (the next round's own start) rather than leaving them all for the
finalize-time sweep, the sweep itself became reachable ONLY for a Task's genuinely LAST round — the one
case where a zero-length window is actively misleading for token-mining boundary attribution
(`tools/lib/window-usability.cjs`'s own header: a zero-length window absorbs every trailing transcript
message under the half-open partition rule). An honest upper bound (`report_finalize`'s own clock,
flagged `finalizeUpperBound: true`, distinct from the real-measurement `autoClosed: true` shape) is a
strictly better answer to the ONE case that still reaches this sweep, and costs nothing the zero-length
answer did not already cost (both are already-known-imprecise placeholders for data that cannot be
recovered).

**The residual gap, stated once more, here, for the same reason `check-status-transitions.cjs`'s own
`unclassifiable` blind spot is stated in its own file rather than left to be discovered:** an additional
round of the SAME stage still has no MANDATORY trigger — `report_append_dispatch`, called directly, is
the only place that records it, and nothing forces that call to happen. Closing this residual gap would
require exactly the self-edge or separate-entity vocabulary this decision rejected above; it is the
accepted, named cost of that rejection, not an oversight.

## Closing accepts the Task's terminal handoff — decision record (agent-core Task #559)

**The capability was already there, unnamed.** `item_close`'s Task arm (Task #302 gap 2) has removed
`handoff::done` in the SAME PUT as the terminal `status::*` removal since that fix landed — but its own
header framed the sweep as recovery for a label GitLab would otherwise strand on an already-closed
Task, never as the terminal acceptance of a handoff. The Reviewer's approving `handoff::done` — the last
one of a Task's life — was therefore accepted by this sweep all along, with no stage move at all; this
Task's whole scope is naming that fact where the next reader will find it, plus pinning it with a test,
not building anything new.

**Two alternatives were named and rejected, on the same grounds Task #558 already established for a
different question with the same shape (see above):**

1. **A `status::review -> status::review` self-loop.** Rejected for exactly the reason Task #558's own
   decision record already gives for a self-edge in general: GitLab emits NO `resource_label_event` when
   a label already on an item is added again (verified empirically against this GitLab CE instance,
   `field-notes.md` §1's own class of check) — the round would be invisible to
   `tooling/check-status-transitions.cjs` and to every `route` miner reading that same event feed,
   defeating the premise those tools are built on. It also asks a single PUT to name one label in both
   `add_labels` and `remove_labels` at once — undefined behaviour on this API, not merely inelegant.
2. **An uncoupled `handoff::done` removal added to `handoff_accept`, with no status move.** Rejected
   because it blunts a guard that already exists for a good reason:
   `tooling/check-status-transitions.cjs`'s `handoff_without_advance` finding is precisely "a
   `handoff::done`/`handoff::answered` REMOVE event in an action carrying no `status::*` event at all" —
   the mechanical signature of the coupled mechanic breaking. A legitimate uncoupled removal would be
   indistinguishable from that breakage in the event stream alone, so adding one would cost the finding
   its meaning for every Task, not only the terminal case it was meant to serve.

**Why the chosen answer needs no exception anywhere.** `item_close`'s Task arm always carries a
`status::*` REMOVE event (the terminal step itself) — `check-status-transitions.cjs`'s own header
already states that a status REMOVE alone counts as the coupled mechanic honoured, precisely because
closing legitimately removes the current status with nothing added. Coupling the `handoff::done` removal
into that SAME PUT costs the checker nothing new to learn; pinned by
`tests/check-status-transitions.test.sh`'s dedicated fixture and by
`tests/mcp-gitlab-item-close-handoff-terminal.test.sh`'s property test on `item_close` itself.

**The accepted consequence, stated rather than hidden.** Between the Reviewer's approval and the merge,
a Task sits at `status::review` still carrying `handoff::done` — the Architect's handoff inbox therefore
shows it as unaccepted for that whole span, which is accurate: it IS unaccepted until the close.
"Approved" vs. "needs rework" is read off the MR's own `review::approved` label, where that fact already
lives, never off the Task's status or handoff state. Every non-terminal handoff (`review -> verify`,
`review -> impl` rework, `verify -> impl`, and parking to `status::awaiting-answer`) is unaffected and
keeps using `handoff_accept` exactly as before.

## Structured tail list (`followUps`) — decision record (agent-core Task #575)

**The problem `followUpsText` alone could not answer.** Walking an Issue's own tails already works with
no new machinery — `work_item_children` on the Issue, then `report_get` on each closed child. What comes
back for "which tails did this Task produce" was `followUpsText`, free prose: it reads fine and collects
into nothing a caller can iterate. `followUps` — `[{iid, shape}]`, additive and optional exactly like
`adoptionEntryText`/`followUpsText` were — is the machine-checkable sibling; `followUpsText` remains the
prose answering WHY, unchanged.

**Which loose-end shape gets a `followUps` entry, and why the third does not (`core/workflow.md` §7's
own three-way fork).** `shape` is restricted to `"task"` (a `follow-up` Task, §7's Q2-yes branch) and
`"issue"` (a new Issue, §7's Q2-no branch) — deliberately EXCLUDING an ordinary child Task (§7's Q1-yes
branch). That edge is already live and structurally discoverable through the hierarchy widget (the
child's own `parent` field) the moment it is created, and stays correct automatically as the child is
re-parented or closed; a flat list recorded once, at THIS Task's own close time, would need to be kept in
step with that by hand and would go stale the moment it drifted. `followUps` exists only for the two
shapes that have no other structural link back to their origin beyond a plain `#N` reference inside their
own description.

**Same correction tool as `followUpsText`, not a dedicated one.** The AUTHORED/MINED split this file's own
Data Principles section draws is about WHO writes a field and WHY (an Architect's own decision at close
time vs. a computation re-runnable over immutable tracker history), never about whether the value happens
to be a string. `followUps` is exactly as authored as `followUpsText` — decided once, at the same moment,
by the same role. `report_correct_authored_text` (Task #447) therefore grew a third named field rather
than a fourth tool: `tools/lib/report-schema.cjs`'s `AUTHORED_TEXT_FIELDS` now dispatches per-field
(`validateFollowUpsValue` for `followUps`, the unchanged `validateNonEmptyString` for its two string
siblings) while the append-only correction mechanism (`appendCorrectionEntry`) stays exactly as shared as
it already was.

**No agreement check between `followUps` and `followUpsText`, deliberately.** They answer different
questions — a free-text explanation vs. a machine-checkable identifier list — and mechanically
cross-checking prose against a list would mean parsing prose to enforce agreement, the exact guessing this
file's own Data Principles reject everywhere else. Silently letting them diverge is still a real risk, but
it is a human-review concern (the Architect reads both at close time), not one this schema layer can close
without inventing prose-parsing it does not otherwise do.

**Empty is not absent, mechanically, not just by convention.** `report_finalize`'s own `followUps`
argument is OPTIONAL and checked via `hasOwnProperty`, never `!== undefined`: an omitted call leaves the
key genuinely absent on the persisted document (the same shape a report predating this field already has,
so no existing report ever needs rewriting); an explicit `[]` is written as a real, present, empty array —
the honest "this Task produced no tails" answer, distinguishable from "nobody ever checked", the identical
three-state discipline `adoptionEntryText`/`followUpsText` already established for their own null-vs-absent
split (Task #490/#496 above). Proven round-tripped, both ways, by
`tests/mcp-gitlab-report-follow-up-list.test.sh`.

**The walk's own inherent limit, stated rather than papered over.** Only a CLOSED child carries a
FINALIZED report, so walking an open Issue's own tails necessarily shows only the tails of whatever part
of the work has already finished — a Task that has not closed has not finished producing tails. Nothing in
this Task tries to work around that; the field's own schema description says so directly.

## The all-null sweep moves from "once, at close" to "every report-touching call" — decision record
## (agent-core Task #602, depends-on Task #600)

**The problem this closes.** Before this Task, `resolveTokenSplit` (Task #540) had exactly one caller —
`report_finalize` — meaning a `dispatches[]` entry's token split got exactly one chance, ever, to resolve,
at the very end of a Task's whole life. That is the worst possible moment: Claude Code prunes local
transcripts on a rolling cycle, so the single attempt is the one most likely to find the file already
gone. `report_append_dispatch`, `report_patch_dispatch`, `status_transition`/`handoff_accept`'s own
round-open, and `handoff_signal` now all sweep the same report's `dispatches[]` as a side effect of their
own ordinary write — the measurement happens as data becomes available, not only once at the end.

**Why a side effect, never a new tool or argument.** The owner's own restated acceptance criterion: "an
implementation that is correct but requires anyone to remember to invoke it does not pass." Every one of
the five call sites already writes the report for its own unrelated reason; the sweep rides that same
write, so there is nothing for an execution role, or the Architect, to remember.

**Why `handoff_signal` needed a dedicated read-then-persist helper
(`sweepAndPersistTokenSplit`) while the other four did not.** `report_append_dispatch`/`report_patch_
dispatch`/`round-boundary.cjs`'s own `openRound` (shared by `status_transition` and `handoff_accept`) each
already fetch and persist a report as their OWN primary job — calling `resolveTokenSplit` on the same
in-hand `dispatches[]` before the existing persist call costs nothing extra. `handoff_signal` does
neither; it only reads the report today to compute a timelog (`recordSpentTime`). The alternative —
folding the sweep into `recordSpentTime` itself — was rejected: that function's own contract (never fails
the handoff, reports failure inline) is already exercised and tested; a second, unrelated concern sharing
its one read would make a future change to either harder to reason about for no real savings (a second
GitLab read is a REST call, not the expensive local-file read this Task exists to make affordable).

**Scoped to the "label genuinely just added" branch, mirroring `#568`'s own doctrine, not the Task's own
literal text.** `handoff_signal` is idempotent — a duplicate/repeated call against an already-signalled
Task makes no redundant label write and no redundant timelog. The sweep follows the identical rule: it
never re-reads or re-writes the report on a duplicate call either. This is a narrower scope than "every
`handoff_signal` call" read literally, but it is the same scope `#568`'s own timelog write already
established as correct for this exact tool, for the exact same reason (a duplicate call carries no new
information to sweep).

**Why the incremental cache stores DEDUPED PER-MESSAGE DATA, never pre-bucketed PER-WINDOW totals** —
stated plainly because the Task's own text describes "per-window totals" and a reader comparing the two
should not conclude one was forgotten. A dispatches[] window's own boundary set changes on almost every
call that would trigger a sweep in the first place — `report_append_dispatch` appends a fresh window,
`status_transition`'s round-open does too. Caching a bucketing result KEYED to one window configuration
would invalidate on nearly every sweep call, forcing a full re-read anyway and defeating the entire point.
Per-message data is bucketing-INDEPENDENT: re-bucketing an in-memory Map of a few hundred-to-few-thousand
already-deduped messages against a freshly-changed window list is a cheap, purely in-process computation
(`bucketMessages()`, extracted from `mine-dispatch-tokens.cjs`'s own `bucketAgentMessages()` for exactly
this reuse), never a file read. This is what actually delivers the accumulated per-window totals the
Task's own text asks for — computed fresh, correctly, from a cache that never goes stale when the ONE
thing that changes between sweeps (dispatches[]'s own window set) changes. See
`tooling/transcript-message-cache.cjs`'s own header for the full mechanic (the offset/size invariant, why
it always sits immediately after a complete line, the atomicity of the cache write, and why the message.id
dedupe set makes a re-read of the same tail idempotent).

**Residual nulls: widening `TRANSCRIPT_GONE`'s own classification, not inventing a fifth closed-set
value.** The Task's own "Residual nulls" requirement asks that an all-null entry, after this change, means
one honest thing — no transcript for that dispatch exists on this machine any more — and that this reason
stay distinct from `DISPATCH_INTERRUPTED_UNREADABLE`. `token-split-reason.cjs`'s closed set already drew
that exact distinction (`TRANSCRIPT_GONE` vs. `DISPATCH_INTERRUPTED_UNREADABLE`) at Task #540 — what was
missing was correctness of CLASSIFICATION, not a missing category. `resolveTokenSplit`'s own Step 3 used
to check only `transcriptMatchesForTask`'s notification-derived candidates for "found but gone"; a
transcript this call knew about ONLY through the journal's own `agent_transcript_path` (Step 0.5's/Step
2's journal-derived candidates) was invisible to that check, so a since-deleted, journal-only-discovered
transcript was misclassified as `DISPATCH_INTERRUPTED_UNREADABLE` — the "nothing was ever found here at
all" story, which is false for that entry. `resolveTokenSplit` now tracks `missingTranscriptSeqs`
(Step 0.5, agent-scoped) and `missingTranscriptRoles` (Step 2, role-scoped) — every seq/role for which at
least one candidate transcript was discovered but none survive — and Step 3's classification consults all
three sources together. A brand-new closed-set value was rejected: the distinction this Task needs already
exists in `token-split-reason.cjs`'s own vocabulary (`TRANSCRIPT_GONE`'s own doc comment already reads "a
legitimate, PERMANENT end state — the data once existed and is now gone"); the defect was that the check
computing it was too narrow to reach every source of that same fact, not that the fact needed a fifth
name. This is distinct from Task #600's own already-merged fix (the cross-project `agent_id` keying,
listed as this Task's `depends-on`) — #600 closed a DANGEROUS misattribution (silently folding a foreign
project's numbers onto this report); this widening closes a MISCLASSIFICATION (an honest null, labelled
with the wrong of two already-existing honest reasons).

**Alternative rejected: caching a whole-transcript `mineUsage()`-style total instead of per-message
data.** Would have been simpler to write, but the ONLY caller `tooling/transcript-message-cache.cjs`
needs to serve (`tools/lib/token-split-resolve.cjs`'s Step 0.5/Step 2) needs a per-MESSAGE, per-window
bucketing, not a whole-transcript sum — a cached scalar total cannot be re-bucketed against a changed
window list at all, forcing the exact re-read-on-every-window-change failure mode the per-window-totals
alternative above already rules out, just one level further removed.

### Rework round 1 (Reviewer, MR !645): a still-open window was never excluded from bucketing

**The gap.** The first round of this Task built Step 0.5's and Step 2's own `windows` argument to
`bucketAgentMessagesCached()` straight from a dispatches[] entry's `{seq, role, kind, started, ended}` —
including a window whose own `ended` was still `null`. `mine-dispatch-tokens.cjs`'s own partition rule
keys purely on `started` (`ended` is carried for display, never an upper cut), so a still-open window
sitting chronologically last in its own (agent_id) or (role) group would silently absorb every message
from its own `started` onward, including real usage a genuinely still-running dispatch had already
written. The most direct path: `report_append_dispatch` itself appends an entry with `ended: null` by
construction and sweeps the SAME report in the SAME call. Because a measured entry is NEVER re-measured,
a wrong number here would freeze PERMANENTLY.

**The fix: reuse `tools/lib/window-usability.cjs`'s `isUsableWindow`, never a local `ended !== null`
check.** Both steps now mark a window `excluded: true` (`bucketMessages()`'s own EXCLUDED WINDOWS
mechanism, already shipped for a different unusable-window shape — see this file's own "Mined-field
validation gap" section's sibling reasoning) whenever `isUsableWindow` says the window is not usable:
either `ended` is still `null`, OR it is a GUESSED bound (`finalizeUpperBound: true`, or the legacy
`autoClosed` + `ended === started` shape). An excluded window still fully participates in the partition
walk as a BOUNDARY — a still-running round's own real-time messages can never bleed backward into an
earlier, already-closed round either — it is simply never a bucketing TARGET. "Has an `ended`" and "is
genuinely measurable" are deliberately not the same predicate (the same distinction Task #604's own
review made from the other direction, about its close-time backfill trusting a `finalizeUpperBound`
window as genuinely closed) — reusing `isUsableWindow` gets both exclusions for free, from the one place
that already owns the rule, rather than a third hand-rolled copy that would inevitably drift from it.

**The accepted consequence: a round NEVER explicitly closed stays unmeasurable, even at
`report_finalize` time.** Before this fix, `resolveTokenSplit` ran BEFORE `report_finalize`'s own
`sweepOpenDispatchWindows`, so an entry that nobody ever patch-closed (the crashed-session case Task #540
was originally built around) still had `ended: null` at resolution time — and the OLD code, never
checking `ended` at all, measured it anyway from the live transcript, trusting that "the Task is closing,
so the dispatch must be done." That assumption is now BUILT OUT structurally rather than merely
documented for the four new sweep call sites, and `resolveTokenSplit` is one shared function — so the
identical exclusion now also applies at `report_finalize` time, for the identical reason: a genuinely
still-open window at THAT moment is not distinguishable, by this function, from a window mid-dispatch at
an intermediate sweep. Re-ordering `report_finalize.cjs` to close via `sweepOpenDispatchWindows` BEFORE
calling `resolveTokenSplit` does not recover the old behaviour either — that closes with
`finalizeUpperBound: true`, itself one of `isUsableWindow`'s two excluded shapes. The window's own
`ended` timestamp still gets written honestly (`sweepOpenDispatchWindows` is untouched by this fix — it
never read the token fields to begin with); only the TOKEN SPLIT for a round nobody ever verifiably
closed now stays a recorded reason instead of a number nobody can stand behind. Three existing fixtures
(`tests/mcp-gitlab-report-token-split-refusal.test.sh` cases 2 and 13's own round 3;
`tests/mcp-gitlab-report-token-split-cross-project.test.sh` case 1) were exploiting exactly the old,
now-closed assumption — each now explicitly closes its round via `report_patch_dispatch({close: true})`
before finalizing, the disciplined shape production always should use, rather than relying on
`report_finalize`'s own former, structurally-unsafe leniency.

**The new test proving this directly.**
`tests/mcp-gitlab-report-token-split-open-window-guard.test.sh` builds a real synthetic sub-agent
transcript straddling a still-open window's own `started`, with real, non-trivial usage numbers written
past it, and calls `resolveTokenSplit` directly — proving the open window stays all-null while its closed
sibling in the same agent group still resolves from only its own bounded slice, and the open window's own
real usage never bleeds into either entry. The `MCP_GITLAB_CLAUDE_PROJECTS_DIR` isolation overrides added
elsewhere in this Task's own first round only prove no candidate is found on the real machine those files
run on — they never exercised this specific exclusion rule, which needs a transcript that genuinely
exists and genuinely carries data.

## Issue #606 / Task #607: `code.tests_added` gains an authoring path, and becomes required

**The contradiction Issue #606 reported.** `code.tests_added` was, by design, the one sub-field of
`code` this module never mines (see the "Data Principles" entry above and `report-mining.cjs`'s own
header: no portable, mechanical "test method" definition exists across every stack this schema
serves) — so the caller was meant to be its only source. But `report_finalize` rebuilt the whole `code`
object from mining and discarded any caller-supplied value for it, `tests_added` included, at the exact
same `fieldsToApply` assembly that already carved out `review.cap`/`qa.cap` for the identical reason
(neither is a GitLab-side fact mining can read). The field designated for the caller to author was the
one field the caller could not write. `report_correct_mined_fields` worked as a second call after
finalize, but every ordinary close then needed two calls, and the second polluted `corrections[]` with a
"repair" of a value that was never wrong — the array's own value is that every entry names a genuine
mistake, and a reader auditing it later cannot tell this ceremony apart from a real one without reading
every `reason` string. It also did not scale to the obvious downstream use (a dashboard tile summing
`code.tests_added` across reports read `0` for a day whose work included 43 net-new `@Test` methods,
which is how the consumer noticed at all).

**The decision (Architect + user, 2026-09-12): the declared-list variant, not a point fix.**
`review.cap`/`qa.cap` already existed as a caller-authored carve-out, but expressed nowhere as data —
only as `report-finalize.cjs`'s own bespoke `withCap()` helper, applied by name to `review`/`qa`. A
single `if` for `tests_added` alone was considered and rejected: the next field needing the same
carve-out would simply reproduce this Issue a third time. `tools/lib/report-schema.cjs` now exports one
explicit map, `AUTHORED_SUBFIELDS` (`{review: ['cap'], qa: ['cap'], code: ['tests_added']}`), and a
generic `mergeAuthoredSubfields`/`applyAuthoredSubfields` pair that walks it — `report-finalize.cjs`'s
own `fieldsToApply` assembly is now one call to `applyAuthoredSubfields(mined, callerFields)`, replacing
`withCap()` entirely. Adding a fourth such field later is a line in that map, never a new special case in
handler code.

**`code.tests_added` becomes REQUIRED at `report_finalize`, not merely accepted.** An absent value is a
named refusal (`code-tests-added-required`), naming what the caller must do: count the test methods the
Task's own diff adds, and pass `0` when the project has none. This directly answers the open question
Issue #606's own filing raised (whether an omitted `tests_added` should stay absent, meaning "nobody
counted", or be written as `0`, meaning "counted, none found") by removing the ambiguous state itself:
"nobody counted" is no longer representable at all once the value is required, so the two meanings can no
longer be confused. `validateTestsAddedRequired` also carries a `code === null` skip branch, but that is
DEFENSIVE, not a path `report_finalize`'s own call order can actually reach: `validateAssertableFieldsPresent`
runs immediately before it and already refuses a still-null `code` outright, so by the time this check runs
`code` is always a real object. The skip branch exists so the function stays correct if it is ever called
from a different order, or directly — never a caller-facing behaviour this Task relies on.

**Deliberately DISTINCT from `CARRY_FORWARD_MERGE_KEYS`/`mergePreservingOmittedKeys` (#528, above), which
this module already had before this Task.** Those two exist for `report_correct_mined_fields` — a
POST-finalize repair path that must not silently drop `code.tests_added` when a correction supplies a
partial `code` object. `AUTHORED_SUBFIELDS` is for `report_finalize` itself, the AUTHORING path at
first-write time. The two mechanisms answer different questions and stay apart on purpose: `#528` fixed
the correction path years before this Issue existed, and fixing it a second time was never going to fix
the authoring gap this Issue actually reports.

**Not treated as a breaking change; no backfill.** The human consumer never sees the difference, and the
agent that calls `report_finalize` adapts on its next vendoring. Existing finalized reports — here or in
any consumer — are left exactly as they are, `corrections[]` ceremony entries included; a consumer runs
its own backfill Task after re-vendoring if it wants one. The decision not to mine `tests_added` at all
stands, unchanged: no heuristic for counting test methods is introduced anywhere in the portable layer.
*How* to count is a per-project fact, recorded in that project's own `project_patterns.md` —
agent-core's own answer, always `0`, lives in `.claude/skills/architect/project_patterns.md`.

## Task #610: per-role time attribution — the role-side lock is withdrawn, not repaired

**The defect, split out of Task #609.** `handoff_signal`'s own `recordSpentTime` (introduced by #568,
widened by #603) persisted a `timeLoggedPending`/`timeLogged` marker onto the Task's own report note
BEFORE/AFTER every `add_spent_time` POST, via `persistReport` -> `updateNote`. That note is always
created by the Architect-only `report_open`; GitLab's Notes API permits only a note's own AUTHOR to edit
it, so under any execution role's own identity that `updateNote` call was an unconditional `HTTP 403` —
measured live, twice, on this project's own tracker, on Task #610 itself. Because the lock write happened
BEFORE the `add_spent_time` POST, the 403 blocked the POST from ever being reached: no role's own time
was ever actually billed under its own identity, contrary to what #568's own header had claimed since it
was written. Every timelog that ever did land came from the Architect's own close-time backfill (#604),
so GitLab's own per-person time report showed every role's work under one account — the exact
non-personalization defect this Task exists to fix.

**Step one, measured before any design was chosen: does GitLab expose a way to read a window's identity
back out of an existing timelog?** The Task's own original framing proposed a dedup scheme that read
existing timelogs and matched on their own `summary` text (`dispatches[seq=N]`, the shape #609 introduced)
before writing a new one — replacing the lock-by-note-edit with a "check the target itself" read. Measured
directly against this project's own live tracker (Tasks #603/#604, both of which recorded rich `summary`
strings on every `add_spent_time` call): the REST Notes API's own system note for a spent-time entry reads
only `"added 15m 6s of time spent at <timestamp> UTC"` — the custom `summary` text is not present in it at
all, on either Task, despite both calls having passed one. Measured via `comments_list`, a tool already
permitted to the Coder role, reading `n.body` verbatim off GitLab's own REST Notes payload with no
truncation in between (confirmed by reading `tools/comments-list.cjs`'s own source) — this is GitLab's own
answer, not an assumption. GraphQL's `Timelog.summary` field is documented, Free-tier GitLab API surface
that could in principle carry it, but no MCP tool in this project's own family exposes a GraphQL read of
timelogs, and this project's own tooling doctrine (`tooling/mcp-gitlab/context.cjs`'s own header:
"an operation a role genuinely needs and this tool family does not cover is a finding to raise ... never a
silent fallback to a raw ... call that routes around the fence") forecloses building an ad-hoc GraphQL
client to check it from inside a dispatched session. The dedup-by-reading-timelogs design named in the
Task's own original text is therefore DEAD: no tool-backed channel exists today to read a window's
identity back out of a GitLab timelog. The Coder escalated (`kekrop-task-park/1`, recorded on Task #610
itself) rather than inventing a scheme or falling back to the same broken lock.

**The decision (user, 2026-09-12): withdraw the lock entirely — option 3, neither of the two alternatives
the escalation itself offered.** The two alternatives named in the escalation (build a new GraphQL-backed
tool; move the lock onto a role-authored comment instead of the report note) were both rejected: the first
needs a live-shape verification channel a Coder session does not have (`scripts/contract-check.cjs`,
Architect/CI-only); the second still adds a NEW mechanism (a servicing comment per Task) where the real
fix is to remove one. The mechanics decided instead:
1. The role writes ONLY its own spent time, under its own identity, and touches nothing else — the
   attempted report-note edit is deleted outright, not replaced with a safer edit. Removing the one call
   that always 403s is what makes the POST actually reachable for the first time.
2. The role reports, in its own tool result, which `dispatches[]` window(s) (`{seq, seconds}`) it billed.
3. The Architect places the `timeLogged` marker itself, from that same reported list, when it next accepts
   the role's handoff (`handoff_accept`'s own new `loggedWindows` argument, `tools/lib/logged-windows.cjs`)
   — it owns the report note, so writing to it never 403s, and it is the only reader of the marker besides
   `close-time-backfill.cjs` at close.
4. Repeat-call protection needed no new mechanism: `handoff_signal`'s own existing `alreadySignalled` check
   (a repeated signal against a Task that already carries the requested label sends no redundant call at
   all) already covers it — a second lock, on top of an idempotent label check, would have been a second
   mechanism answering the same question.

**The residual hole, closed inside this same Task rather than deferred, per the decision's own
instruction to measure rather than pick on taste.** A marker written only at `handoff_accept` time is not
guaranteed to ever land for a given round: the orchestrating session can die before ever calling it, and a
Task's own TERMINAL round is accepted by `item_close` instead (which sweeps `handoff::done` but places no
time-log marker at all — confirmed by reading that tool's own source, not assumed). Once a role's own
billing genuinely succeeds (the whole point of this Task), an unmarked-but-closed window reaching
`close-time-backfill.cjs` can now mean either "never billed by anyone" (the original #603 target case,
which must keep being recovered) or "billed by its own role, the marker just never landed" (this Task's
own new hole) — and blindly billing every unmarked window again would double-count the second case.

**What was actually measured to close it, and the two candidate answers weighed.** The Task's own
instruction offered two shapes: reconcile the close-time write against what is already recorded, or mark
such a window unconfirmed and never add it silently. A per-window reconciliation against GitLab's own
`add_spent_time` history was ruled out first, on the SAME evidence step one already produced: the REST
Notes surface never carries the identifying `summary` text back, so there is no per-window fact to
reconcile against there. What GitLab DOES expose, and what `close-time-backfill.cjs` already has a client
for, is the SAME `resource_label_events` feed `handoff-accept.cjs`'s own `fetchHandoffSignalTimestamp`
already reads for a different purpose: an immutable, real-timestamped record of every `handoff::done`
add/remove. Since `handoff_signal`'s own billing attempt ALWAYS runs in the same call that adds
`handoff::done`, a `handoff::done` "add" event landing inside a window's own `[started, ended]` span is
direct, measured evidence that the window's own role already had its one chance to bill itself — not a
guess. `close-time-backfill.cjs` now checks this feed once per close-time-backfill call (never once per
window) before ever billing a fresh candidate:
* an "add" event found inside the window's own span -> `unconfirmed: true`, never billed;
* no matching event, feed genuinely readable -> unchanged, safe to backfill (the original #603 case: the
  round died before ever adding `handoff::done` at all, so its role never had a chance to bill itself, and
  the reconciliation check correctly finds nothing there);
* the feed itself could not be read at all -> every fresh candidate this call would otherwise have billed
  is marked `unconfirmed: true` instead — the identical "never silently over-count, an honest under-count
  is the accepted trade" direction this same module's own two-phase lock already established for its own
  fallback POST.
This answer was chosen over the aggregate-reconciliation alternative specifically because it checks a fact
GitLab actually records, rather than needing to guess a per-window figure GitLab's own API was already
measured, in this same Task, never to expose.

**What stayed exactly as it was.** `close-time-backfill.cjs`'s own fallback write (the genuinely-dead-end
case) keeps its two-phase `timeLoggedPending`/`timeLogged` lock verbatim — that write IS still an
irreversible `add_spent_time` POST made under the Architect's own identity, and still needs its own crash
protection; nothing about this Task changes that half. The 255-character summary limit and its own test
(#609) are untouched. Backfilling attribution for already-closed Tasks, and any change to how the report
itself records the real executing role, were both named out of this Task's own scope and are not touched
here.

## Task #610 rework round 1: the fix's own second double-billing path, Reviewer-caught (MR !653)

**The finding.** The first round's own acceptance decision (move marking authority from the role to
`handoff_accept`) protected every window `handoff_accept` itself closes, but left unprotected any window
closed by a DIFFERENT tool — `status_transition`'s own park-resume path chief among them, a normal,
`workflow.md` §11-documented escalation flow, not an edge case. Traced end to end: a role escalates a
question (`handoff_signal(kind:"question")`), which bills its own still-open window under
`recordSpentTime`'s "just added the label" branch (this fires for EITHER `kind`, not only `"done"`); the
Architect parks the Task, then resumes it, and `status_transition`'s own round-declaration gate
(`round-boundary.cjs`'s `openRound`) auto-closes that same window with a REAL `ended` — but
`status_transition` carries no `loggedWindows` argument, so the window stays unmarked; the same role later
signals `done`, and `recordSpentTime`'s own candidate filter (role matches, no `timeLogged`/
`timeLoggedPending`) cannot tell "closed because this role's own earlier signal already billed it" apart
from the legitimate #603 case ("closed because a dead dispatch never got the chance to signal at all") —
so it re-bills the window, for a span that fully CONTAINS the one already POSTed. `handoff_accept`'s own
marker write lands only afterward, from the role's own (already doubled) report, and cannot undo a POST
GitLab already accepted. `close-time-backfill.cjs`'s own reconciliation (the fix this same Task's first
round shipped) does not catch it either: by Task close the window already carries `timeLogged` (from that
same wrong `handoff_accept` call), so it is filtered out of THAT function's own candidate list entirely —
the double POST already happened earlier, inside `recordSpentTime`'s own backfill step, which the first
round never extended with any equivalent reconciliation.

**Why this genuinely contradicted what the first round's own text claimed.** `core/task-close.md`'s
"Repeat-call protection needs no separate lock of its own" paragraph, as the first round wrote it, argued
that the label's own idempotency was the whole of repeat-call protection and that a report-note marker
protected against "a DIFFERENT hazard entirely" (meaning only the close-time fallback case). That framing
missed this exact path: the label IS idempotent per call, but two DIFFERENT signals — a `"question"` and a
later `"done"` — never collide on that idempotency check at all, since they add two DIFFERENT labels. The
paragraph is corrected in the same round as this entry; see `core/task-close.md`'s own rewritten section
for the current, accurate account.

**The fix taken: the Reviewer's own primary solution, not the noted alternative.** Extend
`recordSpentTime`'s own backfill loop with the IDENTICAL reconciliation `close-time-backfill.cjs` already
performs at Task close — before billing an already-CLOSED candidate, check the Task's own
`resource_label_events` feed for a label-add event already landing inside that window's own
`[started, ended]` span, and leave the window `unconfirmed` (never billed) when one is found, or when that
feed cannot be read at all. The one genuine difference from the close-time check, not an inconsistency:
`recordSpentTime` fires on EITHER `kind`'s own "just added the label" branch, so it must check for a prior
`handoff::question` OR `handoff::done` add — checking `handoff::done` alone (close-time-backfill's own
sufficient answer, since a Task carrying an open question is not yet closable at all) would miss exactly
the question-then-park-then-done sequence this rework exists to close. The Reviewer's own noted
alternative — give `status_transition`'s park-resume path a `loggedWindows` argument too, the same shape
`handoff_accept` now has — was considered and explicitly NOT taken, on the Reviewer's own reasoning,
repeated in the dispatch that commissioned this rework: it still depends on the orchestrating session
knowing what to pass at exactly that call, the identical fragility the whole Task #610 redesign exists to
remove (an orchestrator that forgets, or never learns, what a role billed leaves the same gap open again
under a different name).

**Extracted into one shared module rather than duplicated.** The feed read and the interval test used to
live only inside `close-time-backfill.cjs`. Both that module and `handoff-signal.cjs` now ask the
identical question of the identical feed, differing only in which label name(s) count as "a billing
attempt already happened here" — `tools/lib/label-event-reconcile.cjs` is the one place that logic lives,
parameterized by the label-name set each caller passes, so the two can never independently drift apart on
what "reconciled" means the way the first round's un-extracted, single-purpose helper would have invited
if copied verbatim into a second file.

**Checked for other windows the same reasoning leaves unprotected, per the reworking instruction, rather
than stopping at the one traced path.** `report_append_dispatch`'s own same-stage auto-close
(`round-boundary.cjs`'s `autoCloseOpenWindowsForNewRound`, the one case a status transition itself cannot
cover — see `core/task-close.md`'s "A round's boundaries are its status transitions") closes a window the
identical way, with no `handoff_accept` call anywhere near it either. The fix above already covers this
case too, structurally, without any additional code: the reconciliation is keyed on "was a label-add event
already inside this window's own span", never on which tool did the closing, so it protects every window
closed by ANY non-`handoff_accept` tool alike, not only the one the Reviewer's own trace named.
`report_finalize`'s own open-window sweep needs no such protection at all — a window it closes carries
`finalizeUpperBound: true`, which `tools/lib/window-usability.cjs`'s `isUsableWindow` already excludes from
candidacy, in both callers, before either reconciliation step is ever reached.

**SUPERSEDED by rework round 2, immediately below: the still-OPEN window's own hazard was claimed
"unreachable through the documented workflow" here — that claim was wrong, and the Reviewer showed exactly
which two already-documented behaviours compose to reach it, using no misbehaviour and no undocumented
deviation at all.** The paragraph that used to stand here argued escalating a question is documented to
always route through a park, and resuming from a park is documented to always open a fresh round, so a
later `"done"` signal was assumed to always land on a NEW `dispatches[]` entry. That premise is not
correct: `core/workflow.md` §11 itself documents a THIRD path — the Architect deciding a question does not
name a genuine ambiguity, dispatching the SAME role onward, at the SAME stage, WITHOUT parking at all — and
that same document's own round-loop section states plainly that nothing FORCES the second
`report_append_dispatch` call that would open a fresh entry for a continuing round of the same stage (an
already-accepted, NAMED cost of that design, not a bug). Composed, the two mean the SAME `dispatches[]`
entry can stay open across both a `"question"` signal and a later `"done"` signal for the SAME round — see
the "Task #610 rework round 2" entry below for the fix.

## Task #610 rework round 2: the still-open window's own hazard, reachable and now closed

**The trace, using only already-documented, sanctioned behaviour.** A role is dispatched into a
dispatchable status; `dispatches[]` gets a fresh entry, `started = T0`, `ended = null`. The role hits an
ambiguity and signals `"question"` at `T1` — `recordSpentTime`'s own "just added the label" branch fires
for either `kind` (unchanged since #568), billing the still-open entry as `[T0, T1]`; the entry stays open,
unmarked (this role's own signal never touches the report note at all, by this Task's own first-round
design). Per `core/workflow.md` §11 itself, the Architect can decide the question does not name a genuine
ambiguity and dispatch the SAME role onward at the SAME stage WITHOUT parking — no `status_transition` call
happens, so `round-boundary.cjs`'s own `openRound`/`autoCloseOpenWindowsForNewRound` never runs, and the
entry never closes. The Architect re-dispatches the same role to continue the same stage; per that same
document's own round-loop section, nothing forces the second `report_append_dispatch` call that would open
a fresh entry for this continuing round — if that call is skipped (an accepted, named cost of the
round-boundary design, not a bug), the role's continuing work runs under the EXACT SAME still-open entry.
The role finishes and signals `"done"` at `T3`. Before this round, `recordSpentTime`'s own reconciliation
was gated on `!isOpen` — a still-open candidate was never reconciled at all, on the stated assumption that
an open window "can never have been billed before ... this is necessarily its first signal". That
assumption is exactly what this path breaks: the entry billed once already, at `T1`, is still open, so the
`"done"` signal re-bills the WHOLE `[T0, T3]` span — an interval that fully CONTAINS the `[T0, T1]` already
posted — a real double bill reached through two documented behaviours composing, no misbehaviour required.

**The fix taken: the Reviewer's own option (a), not option (b).** Two shapes were on the table for a
still-open candidate once a prior signal of this same role is found landing at or after its own recorded
`started`:
  (a) *(chosen)* bill only from that PRIOR SIGNAL'S OWN instant forward — an incremental measurement —
      rather than from `started` again.
  (b) *(rejected)* mark the window `unconfirmed`, mirroring the closed case's own answer.
(b) was rejected on a reason specific to the open case, not a preference stated in the abstract: an
`unconfirmed` CLOSED window is a candidate `close-time-backfill.cjs` (or a later signal) can still recover
later; an `unconfirmed` OPEN window is not — the entire remaining span of a round genuinely still in
progress would go permanently unbilled, and `close-time-backfill.cjs`'s own reconciliation would decline it
too, once it eventually closes, for the identical reason (it would see the SAME label-add event and treat
the window as already accounted for). Accurate per-role time is this Task's entire point; (a) achieves it
without ever double-billing, because each signal only ever claims the span that signal itself has not yet
claimed. `tools/lib/label-event-reconcile.cjs` gained one new primitive for this, `latestLabelEventSince`
(find the LATEST qualifying event at or after a given instant, no upper bound needed — see below for why),
alongside the round-1 `hasLabelEventWithin` it did not replace; both callers keep sharing this one module,
never a second copy.

**The accepted trade, stated plainly, per the coordinator's own instruction not to leave it implicit.** If
the EARLIER post — the one this reconciliation now trusts as "already billed" — had itself silently failed
(`add_spent_time` throwing, caught and reported as `failed: true` in that earlier call's own result, with
no further retry ever scheduled), billing from that prior event forward LOSES the earlier slice
permanently: nothing downstream ever re-attempts `[T0, T1]` again, because the evidence this reconciliation
reads is the LABEL event alone, never the POST's own outcome — a label add and its own `add_spent_time`
call are two separate steps in `recordSpentTime`, and only the first is ever recorded on the feed this
reconciliation reads. This is the SAME conservative direction already taken everywhere else in this design:
never bill a window twice, accept billing one narrower than the true span rather than risk a double count.

**SUPERSEDED by rework round 3, at the end of this file: the ordering choice made here (billing BEFORE the
label PUT) opened a DIFFERENT double-bill, on a label-PUT failure after a successful bill.** The paragraph
that used to stand here argued `latestLabelEventSince` trusts every timestamp it is handed to have already
happened, strictly before "now" — true only if the caller fetches the feed BEFORE adding its own current
call's own label — and moved `recordSpentTime` to run BEFORE `wi.patchIssue` in the handler for exactly
that reason, wrapped in its own `try`/`catch` so the label add would stay unconditional even if
`recordSpentTime` ever threw. That reasoning about the FEED-READ ordering was correct as far as it went,
but the code change it produced left the label PUT itself genuinely unwrapped and reachable AFTER a
successful bill — a failure there surfaced as a refused call with the billing result never handed back to
the caller, and the ONLY sane response, retrying, then double-billed the same window on the very next
attempt. Round 3 reverts the CALL order back to label-first, billing-second, and solves the feed-read
problem this paragraph was actually trying to solve a different way — a timestamp boundary, not a call
order — see the "Task #610 rework round 3" entry below for the full account.

**Checked, per the coordinator's own instruction, whether the same open-window reasoning leaves anything
else unguarded — it does not, as far as this round's own review can establish.** The reconciliation this
round adds runs for EVERY open candidate `recordSpentTime` considers, keyed on "was a prior signal of this
same role already recorded", never on which specific documented path produced the still-open, already-billed
shape — so it protects the traced `"question"`-then-`"done"`-without-parking path and any other sequence of
two-or-more signals against the same still-open entry alike, by construction, not by enumeration. The two
other window-closing paths named in round 1 (`status_transition`'s park-resume, `report_append_dispatch`'s
own same-stage auto-close) both produce a CLOSED window, already covered by round 1's own reconciliation;
this round's own fix is the still-OPEN counterpart to that same coverage, not a new category of gap.
Nothing else in this codebase calls `add_spent_time` for a `dispatches[]` window under a role's own
identity outside `recordSpentTime` itself, so there is no third call site this reasoning could have missed.

## Task #610 rework round 3: round 2's own ordering fix reopened a different double-bill (MR !653)

**Parked twice on this exact question; the user's own decision, recorded verbatim, is what this round
implements.** The Architect parked at the review round-limit (`core/workflow.md` §11) once this defect was
found, asked which of two fixes to take, and got: revert the call order back to label-first/billing-second,
teach the reconciliation to ignore the current call's own label event by a timestamp boundary instead of by
fetch-ordering, and cover the resulting shortfall with the ALREADY-BUILT Architect fallback rather than
inventing a second mechanism. That is exactly what shipped; nothing here is this Coder's own invention.

**The regression, traced by the Reviewer against MR !653's own round 2 commit.** Round 2 moved
`recordSpentTime` to run BEFORE `wi.patchIssue` in the handler, so its own feed read could never see the
current call's just-added label event — but left the label PUT itself completely unwrapped:

```js
let spentTime;
try {
  spentTime = await recordSpentTime(client, projectId, a.taskIid, role);
} catch (e) { spentTime = { attempted: false, reason: ... }; }
await wi.patchIssue(client, projectId, a.taskIid, { addLabels: [label] });   // not wrapped
```

1. A role signals at `T0`. `recordSpentTime` runs first, finds no prior event for this role (genuinely the
   first signal), and successfully POSTs `add_spent_time` for `[started, T0]` — GitLab is now billed.
2. `wi.patchIssue` (the label PUT) then throws — a transient network error, a timeout, anything. This
   propagates straight out of the async handler; `context.cjs`'s own `asToolResult` only ever recognizes
   `GitlabRequestError`/`GitlabVerificationError` and turns it into a refused, `isError:true` result. The
   caller sees a FAILED `handoff_signal` call, with no indication `add_spent_time` already landed —
   `spentTime`'s own result never reaches the caller, since the whole call errors out before its own
   `return` statement.
3. The label was never added, so `alreadySignalled` still reads `false` on a retry. The natural, expected
   response to a failed tool call — the label genuinely isn't there — is to retry the SAME call.
4. On retry, `recordSpentTime` runs again, fetches `resource_label_events` again, and finds NOTHING —
   because the label PUT never actually landed in step 2, so no event exists to reconcile against. It bills
   the FULL `[started, now]` span again — a genuine double bill of the `[started, T0]` interval already
   POSTed in step 1.

Before round 2, this exact sequence was safe (`patchIssue` ran first, so its own failure meant
`recordSpentTime` never ran at all, and a retry started clean); the reordering that fixed round 2's own
issue introduced this one, because the reconciliation's only evidence of "did I already bill this" is the
label-event feed, and that feed is only populated AFTER the now-unprotected `patchIssue` call. Neither of
the round 1/round 2 fixtures (the "3a4"/"3a5" blocks in `tests/mcp-gitlab-status.test.sh`) exercised this —
both assume `patchIssue` succeeds every time.

**The choice, and why it wasn't the Reviewer's own minimal suggestion.** The Reviewer's own first proposal
(wrap the label PUT, surface "billed, label not added" as a normal, non-error result, and trust the caller
not to blindly retry) was raised and set aside by the Architect in favour of a second option that removes
the dependency on caller behaviour entirely: revert to label-first, billing-second. A double bill on retry
then cannot happen BY CONSTRUCTION — a retry checks `alreadySignalled` before ever reaching
`recordSpentTime` again, so a label PUT failure genuinely means nothing was billed, full stop, regardless
of what any caller does next. The user's own reasoning for preferring this, recorded verbatim: "у роли нет
ни одного долговечного места, куда она могла бы записать «я это окно уже оплатила»" (the role has no
durable place of its own to record "I already billed this window") — the FIRST fix (label-first) already
gives it one for free: the label ITSELF, read back by `alreadySignalled`, IS that durable record, and no
second mechanism needs inventing to get it.

**Reintroducing, and then re-solving, round 2's own original problem.** Reverting the call order brings
back exactly the hazard round 2 existed to fix: `recordSpentTime`'s own feed read now runs AFTER the label
PUT, so it would see this SAME call's own just-added event and mistake it for an earlier signal. Round 2's
own fix was fetch-ORDERING (read the feed before the label exists at all); that specific mechanism cannot
survive the reversion, because the label now genuinely does exist by the time the read happens. The
replacement is a TIMESTAMP boundary instead: `entryMs`, `Date.now()` read at the very top of the handler —
before the label PUT, before any GitLab call at all — is a value every event this call could possibly
produce is guaranteed to land at or after, and every genuinely earlier signal's own event is guaranteed to
have landed strictly before. Filtering the fetched timestamps to `< entryMs` before ever handing them to
`hasLabelEventWithin`/`latestLabelEventSince` therefore excludes exactly this call's own event, and nothing
else, regardless of what order the label PUT and the feed read now run in relative to each other.

**The shortfall this reordering re-accepts is the SAME one round 1 already built a recovery path for — not
a new mechanism.** With label-first restored, a billing POST that fails still leaves a genuine label-add
event behind (the label landed first). Left alone, `close-time-backfill.cjs`'s own reconciliation (and
`handoff-signal.cjs`'s own closed-candidate reconciliation) would read that event as proof of a successful
bill and leave the window `unconfirmed` FOREVER — a real, permanent loss, not the accepted, recoverable
under-count this design trades for safety everywhere else. **Measured before choosing a fix, per this
Task's own repeated instruction not to guess:** GitLab's REST Notes API creates a genuine, per-role-attributed
system note for a successful `add_spent_time` call (confirmed on this project's own Tasks #603/#604 during
the ORIGINAL round of this Task), which raised a real alternative — reconcile against ACTUAL billing
evidence (a timelog note) instead of the label-event PROXY the existing design already uses. That approach
was considered and set aside for two reasons, not because it doesn't work: (1) the Task's own park answer
explicitly frames this as extending "the existing fallback" (`close-time-backfill.cjs`) via a mechanism
"already built in this task" — the Architect-placed marker, not a new evidence source; matching a label
event to a timelog note by proximate timestamp, to tell a genuine bill apart from an unrelated one in the
same span, is also a strictly more fragile check than an explicit, Architect-attested fact; (2) it would
have meant reconciling against TWO different GitLab feeds (label events AND notes) instead of one, for a
question the existing design already has a clean, established answer to: let the identity that already
knows the fact (the Architect, from the role's own reported result) record it, the same way it already
records "billed" via `loggedWindows`.

**The fix taken: a third, distinct report-schema marker, `timeLogAttemptFailed`, written only by
`handoff_accept`.** `handoff-signal.cjs`'s own result now names, alongside `loggedWindows` (windows
genuinely billed), a parallel `failedWindows` (`{seq, reason}`) — a window whose label landed but whose own
`add_spent_time` POST failed. The orchestrating session passes this straight through to `handoff_accept`'s
own new `failedWindows` argument, which writes `timeLogAttemptFailed` (`{at, reason}`) for each one, in the
SAME persist call as `loggedWindows` — never `timeLogged`, since nothing was actually billed. Both
`close-time-backfill.cjs` and `handoff-signal.cjs`'s own closed-candidate reconciliation check this marker
FIRST, before ever consulting the label-event feed: an entry carrying it skips the "is there a label event
in this span" question entirely (the answer is known, not inferred) and is billed as a genuine, fresh
candidate — the closing identity's own marked fallback, exactly as `core/task-close.md`'s own "another
role's time" wording already covers for the ORIGINAL #603/#604 case. No new billing mechanism, no second
lock — the two-phase `timeLoggedPending`/`timeLogged` lock `close-time-backfill.cjs` already carries for
its own irreversible POST is untouched and still the only lock in this whole design; `timeLogAttemptFailed`
is a plain, single-write fact, never promoted or reverted, because it records something that already
happened and cannot un-happen.

**Why this needed a schema change, and where.** The base document schema
(`tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`) validates every `dispatches[]` entry's own
field set with `additionalProperties: false` — `persistReport`'s own write-time validation refused the
first version of this fix outright, naming `dispatches[0].timeLogAttemptFailed` as an unrecognized field,
caught immediately by this round's own regression test rather than shipped broken. `timeLogAttemptFailed`
is declared there as its own object (`{reason?, at}`), mirroring `timeLogged`'s own shape, and the
finalized-completeness schema (`kekrop-task-report-1-finalized.schema.json`) needed no matching edit — it
composes the base schema via `allOf` + `$ref` and only widens the `required` list, never redeclaring a
property's own shape.

**Regressions checked, not merely assumed to still hold.** The full `tests/mcp-gitlab-*.test.sh` sweep (65
files) was re-run clean after every change in this round, including both round 1's own "3a4" fixture
(question -> park -> resume -> done) and round 2's own "3a5" fixture (question -> done against the same
still-open entry) — neither weakened. The "3a5" fixture's own injected label-event timestamp needed moving
from `afterQ2Q1` (captured right after the first signal's whole call already completed) to `beforeQ2Q1`
(captured before it started): on this test's own effectively zero-latency loopback stub, `afterQ2Q1` and
the second signal's own `entryMs` could land in the SAME millisecond, and the new "exclude at-or-after"
boundary then excluded a genuinely earlier event on the tie — an artifact of the stub's own speed, never a
property of a real GitLab round trip's latency, and never a weakening of what the fixture actually proves.
Two new regressions were added: a label PUT forced to fail once (nothing billed; the retry bills exactly
once) in `tests/mcp-gitlab-status.test.sh`, and `handoff_accept`'s own new `failedWindows` argument marking
`timeLogAttemptFailed` (never `timeLogged`) in the same file, plus a full end-to-end
`close-time-backfill.cjs` case (a closed window carrying both the marker AND a genuine `handoff::done`
label event inside its own span, billed exactly once despite that event) in `tests/mcp-gitlab-report.test.sh`.

## Task #610 rework round 4: round 3's own `entryMs` boundary was an unstated, unmeasured cross-process
## clock-sync assumption (MR !653) — the clock comparison is removed, not tuned

**Found by the Reviewer, re-verifying round 3 in full — not a regression in the traced scenario itself.**
Round 3's own fix (above) was re-checked against exactly the retry-after-partial-failure sequence it was
built for, confirmed correct, and its own threads resolved. Reviewing further, the Reviewer traced a
DIFFERENT hazard sitting underneath the fix, in the mechanism round 3 introduced to replace round 2's own
fetch-ordering: `entryMs = Date.now()`, read at the top of the handler, compared directly against
`created_at` on GitLab's own `resource_label_events` feed to decide which fetched timestamps count as
"genuinely earlier" than the current call.

**The gap, stated plainly.** `entryMs` is this MCP server's own process clock. `created_at` is a value
GitLab's own server stamps, on GitLab's own clock. Comparing the two directly is only ever correct if the
two clocks agree closely enough — within the label PUT's own round trip, no more — and nothing in round
3's code or its own documentation ever named or checked that condition. On this project's own tracker,
GitLab runs on `localhost`; the two clocks are the same clock, so the assumption never manifested. But
`tooling/mcp-gitlab/**` (this module included) is vendored, unmodified, into every consumer of this
repository's `tooling` layer (`AGENTS.md`, "Which copy an agent obeys") — and a consumer's own GitLab is
not, in general, on the same machine as the MCP server process. For such a consumer, this was a live,
unmeasured bug from the moment round 3 shipped.

**The concrete failure mode — silent, not loud, and hits the common case.** If the calling host's local
clock reads even slightly AHEAD of GitLab's own (more than the label PUT's own round trip is enough — tens
of milliseconds), this call's OWN just-created label event can carry a `created_at` that is `< entryMs` —
i.e., it reads as an event that landed BEFORE this call began, exactly the shape the still-open
reconciliation treats as "a prior signal already billed part of this window". The still-open path is the
FIRST-EVER signal against a window far more often than it is a genuine repeat, so this is not an edge
case: it is the ordinary path, silently mis-detected as its own predecessor, billing near-zero for a window
that was never billed before at all. The opposite direction (GitLab's clock ahead of the caller's, wrongly
including a genuinely-current event as "earlier" the OTHER way) requires a skew on the order of real
inter-round intervals — minutes to hours — to produce an actual double bill, and is far less likely in
practice; the reviewed risk is the near-zero silent under-count, not a double count.

**The Reviewer's own first proposal — a safety margin — was examined and rejected.** Treat only
`created_at < entryMs - marginMs` as "confirmed earlier", and anything inside the margin as `unconfirmed`
(the same fail-safe answer an unreadable feed already gets). This does not fix the defect, it relocates it:
this call's own just-added event, by construction, lands close to `entryMs` — inside any margin wide
enough to matter — so EVERY first-ever signal would now read as `unconfirmed` and never bill at all. That
is strictly worse than round 3's own bug: round 3 silently under-billed on a specific, narrow clock-skew
condition; the margin fix would silently under-bill (in fact, refuse to bill anything) on EVERY call,
unconditionally, defeating the entire Task.

**The fix taken instead: remove the clock comparison, don't tune it.** The Architect proposed, and the
user approved, reading the tracker's own label-event history ONCE, strictly BEFORE this call's own label
add — restoring round 2's own fetch-BEFORE-label ordering for the READ specifically, while keeping round
3's own label-first, bill-second ORDER for the actual billing call intact, unchanged. These are not the
same requirement and do not conflict: round 2's own defect was that billing itself ran before the label
landed (so a label-PUT failure after a successful bill left nothing for a retry to detect); round 3 fixed
that by moving BILLING after the label. The reconciliation READ, in contrast, has no side effect of its
own and was never the operation that needed to follow the label — only to precede it, so this call's own
about-to-be-created event cannot possibly be among what it read. Doing both at once — read first, mutate
the label second, bill third — needs no clock of any kind: "earlier" becomes "present in a set captured
before anything changed", a fact settled entirely by ordering, never by comparing two timestamps from two
different clocks.

**Why this is not merely "round 2 again".** Round 2's OWN failure mode (the reason round 3 existed at all)
was that its billing call ran before the label PUT, so a label-PUT failure after a successful bill left the
caller with no way to learn billing had happened, and a retry would re-bill blind. This round's fix reads
the tracker's history before the label PUT, same as round 2 did — but STILL bills only after the label
lands, exactly as round 3 established. The label-PUT-failure hazard round 2 introduced therefore cannot
recur: nothing is billed until after the label already exists, so a label-PUT failure still means nothing
was billed, in this round exactly as in round 3.

**What changed in the code, concretely.** The handler now fetches the label-event snapshot once, before
its own `wi.patchIssue` label PUT, and passes that already-fetched snapshot straight into the billing
function as a plain value — no clock reading, no timestamp filter, no parameter carrying "the instant this
call began" at all. The billing function itself no longer performs the fetch and no longer accepts or
derives any clock value; it trusts the snapshot it is handed exactly as given, the same shape
`tools/lib/label-event-reconcile.cjs`'s own primitives (`hasLabelEventWithin`/`latestLabelEventSince`)
already expected of their caller, restated as the module's own current contract (the header and the
`latestLabelEventSince` doc comment both described round 2's fetch-ordering mechanism, which round 3 had
already replaced without updating either — a Reviewer-flagged non-blocking finding closed in the same
round: both now state the actual, current requirement, not a superseded one).

**Regressions checked, not merely assumed to still hold.** The full `tests/mcp-gitlab-*.test.sh` sweep (65
files) was re-run clean after this round's own change. Round 1's own "3a4" fixture (question -> park ->
resume -> done) and round 3's own "3a6"/"3a7" fixtures were unaffected by this round's edit and re-verified
passing unchanged. Round 2's own "3a5" fixture needed one adjustment: its injected label-event timestamp
had been moved from a wall-clock reading captured AFTER the first signal's whole call completed to one
captured BEFORE it started, specifically to dodge a tie against round 3's own `entryMs` boundary on this
test's effectively zero-latency loopback stub (confirmed against round 3's own decision-record entry above
before touching it — the move really was for that reason, not assumed). With the clock boundary gone
entirely in this round, that tie can no longer occur under any circumstance, so the timestamp was moved
back to the more realistic "captured after the call completed" reading. A new regression, "3a8" in
`tests/mcp-gitlab-status.test.sh`, pins the exact defect this round closes: a still-open window's
FIRST-EVER signal, with the stub configured to simulate GitLab auto-recording that same call's own label
PUT as a `resource_label_events` row carrying a `created_at` earlier than any local wall-clock reading
taken around the call (the dangerous skew direction) — and asserts the window is billed IN FULL, never
near-zero, because the reconciliation snapshot was read before that row could possibly have existed.

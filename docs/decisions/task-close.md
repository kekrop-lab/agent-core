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

## Adoption-Entry Recording — decision record

**`report_get`'s own `adoptionEntryText` field became genuinely readable back in two steps.** Task #346
first made the answer readable back at all, from a prose paragraph beside the JSON fence, parsed out by
position. Task #350 moved the answer INSIDE the fence instead, as an ordinary field — closing a residual
gap Task #346's own anchoring fix could narrow but never fully close (one sub-shape of the old prose
format was proven mathematically indistinguishable from a different, legitimate report; see
`tooling/mcp-gitlab/tools/lib/report-schema.cjs`'s own decision record for the proof). The
`followUpsText` field next to it was moved the same way, in the same Task #350, for the same reason.

# Decisions & History — a sanctioned repair path for dispatches model/kind (Task 461, Issue 459)

Companion decision record for Task 461, filed from Issue 459 (kekrop-lab/dashboards/dashboard, mining
every project's execution reports). This document records the shape chosen for the repair capability
and why the other two candidates were set aside — the code changes themselves are
tooling/report-schema-normalize.cjs (new --repair mode) and
tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json (widened to accept the historically honest
null shapes that mode can now produce). Nothing here is read by any checker; a stale note here blocks
no pipeline.

## The problem

dispatches model changed shape from a bare family-name string to an object with family and id. Reports
written before that change still carry the string. Separately, dispatches kind gained a two-value
initial/rework enum after some reports had already used a wider, informal vocabulary. On an
already-finalized report neither can be brought to schema through any existing path — every candidate
tool is closed by its own explicit design: report_patch_dispatch never touches model/kind and refuses
outright on a finalized report; report_correct_mined_fields reaches only
route/timing/review/qa/pipelines/code, never dispatches; report_correct_authored_text covers only the
two prose answers; comment_update refuses a report note outright; and report-schema-normalize.cjs,
before this Task, stated as a hard contract that it deletes unknown keys and repairs nothing else at
all. Group-wide (Issue 459's own 2026-09-02 measurement): 1616 dispatches carry model as a string, 43
as null, and 14 carry a kind outside the enum, across five repositories. This repository alone holds
812 of the string cases and 32 of the null cases.

## The shape — three candidates, two set aside

Issue 459 named three plausible shapes and left the choice to the Task with the code in front of it.

1. A separate, one-off vendored migration script, on the precedent of the earlier timing prose
   migration this repository has run before. CORRECTED (MR !499 review round 1): the first version of
   this document claimed that precedent "does not exist as a committed artifact to follow" and named
   scripts/migrate-report-adoption-followups.cjs as the only migration-shaped tool ever committed here.
   Both claims were false. Three one-off migration/backfill scripts existed as committed artifacts:
   scripts/backfill-dispatch-windows.cjs (Task #349, repaired dispatch started/ended timing windows),
   scripts/backfill-report-mined-fields.cjs (Task #321, re-mined and repaired six reports' own
   route/timing/review/qa/pipelines/code fields — almost certainly the exact "earlier timing prose
   migration" Issue #459's own text points at), and scripts/migrate-report-adoption-followups.cjs
   (Task #350). All three were retired in commit 0b0bd2d, "Retire three spent one-off GitLab-API
   scripts (Task #434)", once each had verifiably finished its fixed, one-off scope — authored the same
   day as this Task's own first commit, roughly 14 hours earlier. So the precedent genuinely existed,
   and is genuinely retired rather than absent. Set aside anyway, on the reasoning that survives without
   the false claim: a fresh script would have to duplicate roughly 250 lines of already-built,
   already-tested machinery report-schema-normalize.cjs already owns end to end — discovering every
   finalized report, same-host PAT resolution, the fence-splice write path, the two-part post-write
   verification, the flush-before-write log discipline, and the dry-run-by-default posture itself — for
   no offsetting benefit over extending the existing tool. That each prior migration was itself a
   one-off, retired once its own fixed scope was done, is in fact a second, independent point in favor
   of extending report-schema-normalize.cjs rather than adding a fourth one-off script to the pile: a
   dedicated tool this project already keeps around and re-invokes (report-schema-normalize.cjs itself)
   is the better home for a capability a consumer project may need to run more than once, across more
   than one Task, rather than a single retire-after-use script in the style of the three above.
2. Widen report_correct_mined_fields to reach dispatches. Set aside, on two grounds. First,
   architectural: that tool's own name and its mined-field set exist specifically for values computed
   by mining already-immutable tracker history — dispatches is the opposite, live-captured dispatch
   metadata the Architect records as it happens, never mined. Second, and decisive for a repair at this
   scale: the tool operates on exactly one Task per call, with no bulk-discovery and no dry-run concept
   of its own — applying it to 1616 dispatches spread across roughly 212 reports in this repository
   alone would mean hundreds of individual, Architect-only calls, with no preview before the first of
   them actually writes.
3. A narrow, explicit repair mode on report-schema-normalize.cjs. Chosen. It reuses every piece of
   existing, tested machinery listed under option 1 without duplicating any of it, exposed as a new
   top-level mode mutually exclusive with the script's other modes. The cost of this choice is paid
   explicitly: this script's own header used to state, as an unqualified hard contract, that no value
   is ever changed and no out-of-enum value is ever repaired. That was true of the prune walk it always
   described, and stays true of it in isolation, but is no longer true of the whole file. The header is
   rewritten to describe two clearly separated capabilities — the unchanged prune walk, and the new,
   narrow, closed-vocabulary repair mode — so the boundary of the exception is stated exactly rather
   than left implied. See tooling/report-schema-normalize.cjs's own header, "THE REPAIR MODE", for the
   boundary as shipped.

## Why the repair mode is not built on the generic schema walk

pruneUnknownKeys derives what to do at every level from the schema itself — right for deleting a key no
version of the schema has ever admitted, but the wrong shape for this job. A generic "the schema says X,
so coerce toward X" walk would have to guess how to turn an arbitrary string into an arbitrary declared
shape for any future drifted field, which is the falsification this Task refuses to introduce. The
repair mode is instead a fixed, hand-written, closed-vocabulary decode of exactly two named fields,
expressed as two small lookup tables (MODEL_FAMILY_NAMES/MODEL_FAMILY_UNKNOWN_VALUES and
KIND_REWORK_SYNONYMS in tooling/report-schema-normalize.cjs) — anything outside those tables is left
completely alone and reported under UNREPAIRED, never coerced toward the nearest bucket.

## dispatches model — the decode table, and why it never invents

A bare-string model decodes as follows; an already-object or already-null model is left completely
untouched either way (a null model is a different, unrelated anomaly this Task's own scope never asked
to be fixed — there is nothing recorded to decode from a null):

* sonnet / opus / haiku / fable (a name from the current model-family enum, policy.cjs's own
  MODEL_FAMILIES) decodes to the same family name, id null. The family survives exactly, because the
  legacy string named it exactly — this decodes a prior encoding, it does not invent a value. The id
  was never recorded in the legacy shape at all and is NEVER invented, under any circumstance.
* default / inherit — measured at 9 and 8 occurrences group-wide (Issue 459) — named no specific family
  at all; they described a group-wide dispatch-time default, not a family choice. They decode to family
  null, id null: honestly unknown on both axes, never a guessed name. Proved by test, not by
  inspection — tests/report-schema-normalize.test.sh's repairModelField cases assert exactly this for
  both values.
* Any other string — not observed in the corpus this Task measured, but a consumer's own data is not
  this script's to assume — is left completely untouched and reported under UNREPAIRED. The decode
  table is closed; it is never "any string that looks like a family name."

This repair mode intentionally does not touch the schema's separate, pre-existing null-model anomaly
class (model recorded as the literal null, 43 occurrences group-wide, 32 in this repository —
docs/report-schema-drift-classes.md section 5.3). There is nothing encoded in a null to decode; leaving
it as an anomaly the prune walk already reports is the accurate, non-inventive answer for that distinct
shape.

## dispatches kind — the rule, and why three of eight stay unrepaired

Issue 459 named eight retired, out-of-enum kind values found group-wide: resume, verify, recheck,
qa-rework, fix, followup, verify-fix, reverify. docs/task-report.md's own "Recorded live" section states
the field's actual semantics precisely: at dispatch time the Architect records whether a dispatch is a
Task's first (initial) or "an initial dispatch plus one or more reworks" — there is no third category
the field was ever designed to hold; a rework round is dispatched under a "rework round N" label, and
a Task's first dispatch is always its initial. This repository's own drift-classes analysis
(docs/report-schema-drift-classes.md section 5.10) found exactly one instance of this class in this
project's own corpus — Task 193's "followup" — described there as a third, now-retired dispatch-kind
vocabulary word.

THE RULE (converged on across MR !499 review rounds 1-2 — stated here as a rule, not a list, so the
next person adding a retired synonym applies it directly instead of re-deriving it). A retired kind
value decodes losslessly to rework only when at least one of two conditions holds:

1. Its own morphology carries an explicit again-or-prior marker — a literal re- prefix denoting
   repetition (recheck, reverify, and qa-rework, whose second half is itself re-work), or a compound
   whose own object names an already-completed prior action (verify-fix — you can only verify a fix
   that already exists); or
2. It is corroborated by a real, confirmed record in this project's own corpus showing the value
   actually described a non-first dispatch (followup — Task 193's occurrence, confirmed by report_get
   to be a genuine post-review rework dispatch).

A value that fails both is left completely untouched and reported under UNREPAIRED, never guessed —
specifically a value that names an action, or a role's entire job, generically enough that it could
describe a Task's ENTIRE, SOLE purpose (its first-ever dispatch) as plausibly as a later round, with no
re-/prior-object marker of its own and no corroborating record either way.

Applying the rule: five of the eight pass and decode losslessly to rework — recheck, qa-rework,
followup, verify-fix, reverify. Three fail and are deliberately left unrepaired.

Resume names a dispatch that continued interrupted work — a park-and-resume, most plausibly — but says
nothing about which round was interrupted, and carries no re-/prior-object marker of its own that would
say so. A Task can be parked mid-way through its still-open first attempt (properly initial when
resumed) exactly as plausibly as mid-way through a later rework round (properly rework when resumed);
nothing recorded anywhere in a report, and nothing this Task found in any commit history or prior
documentation, mechanically distinguishes the two per instance.

Fix fails the rule the same way. CORRECTED (MR !499 review round 1): the first version of this document
grouped fix with the synonyms above on the reasoning that it "presupposes prior work already exists to
act on." That reasoning does not actually hold for fix specifically: recheck/reverify/verify-fix/
qa-rework all carry an explicit re-/prior-object marker, but fix does not — a kind::bug Task's very
first dispatch is routinely, literally, "fix the bug." Nothing about the word fix on its own
distinguishes "first dispatch that fixes the reported defect" from "a later round that fixes what
review found." This project's own corpus has zero occurrences of fix as a kind value to check the claim
against either way, so the semantic argument cannot be corroborated against real local data the way
followup can, which makes the weakness of the semantic argument itself the whole issue, not a data
check that happened to come back clean.

Verify fails the rule the identical way. CORRECTED (MR !499 review round 2): the first rework of this
document left verify in the decode table even after removing fix for exactly this same reasoning,
applied inconsistently. Verify carries no re-/prior-object marker — unlike recheck/reverify/verify-fix/
qa-rework, it names the bare action with no repetition or prior-object encoded in it at all — and it is
this project's own canonical verb for QA's WHOLE job (qa/SKILL.md, workflow.md's own "QA's own verify
pass" language), not merely a "check it again" word. A Task whose entire scope is "verify X" could
plausibly have had its first-ever dispatch tagged kind: "verify" before the two-value enum existed,
describing the role's action rather than the round number. This project's own corpus carries zero
verify occurrences to corroborate or refute the claim either way (docs/report-schema-drift-classes.md
section 5.10 finds only the one followup instance) — the same disqualifying condition that excluded
fix.

Five decodes and three reported is a better answer than six and two, for the same reason seven and one
was already worse than six and two: a wrong decode rewrites history, a reported value costs nothing but
a line in the tool's own output. Guessing "initial" or "rework" for resume, fix, or verify FROM THE WORD
ALONE would be exactly the falsification manifesto.md section 3 rules out, the identical reasoning that
keeps default/inherit as null rather than a guessed family.

**Superseded by the next section.** The sentence that used to close this section here claimed the
repair mode "leaves every resume, fix, and verify value completely untouched and reports each under
UNREPAIRED" — true of THE RULE described above (a closed, VALUE-only vocabulary), but no longer true of
the tool as a whole: none of the three is actually left unrepaired any more. See "dispatches kind —
resume/verify/fix decoded by position, not value" immediately below.

## dispatches kind — resume/verify/fix decoded by position, not value (Task #500, extended by Task #519)

The word-only rule above is not disputed by what follows — it settles correctly, on its own terms, that
none of "resume"/"verify"/"fix" can be decoded from the WORD alone. What changed is the evidence
consulted, not the verdict on the word: agent-core Task #500 (2026-09-04), ruling on decision #16 of
Task #481's own class table, found that decision #16 never actually asks the word to answer — it asks
the entry's POSITION in the report's own `dispatches[]` array, evidence the word-only rule above
structurally never had access to. `tooling/report-schema-normalize.cjs`'s `repairKindFieldPositional`
(consulted FIRST by `repairDispatches`, before the word-only `repairKindField` ever runs) decodes:

* `"resume"` → always `"rework"`. The two-value enum never records a round NUMBER, only the fact of
  being a repeat — a resume is, by definition, never a Task's first dispatch, regardless of which round
  was interrupted.
* `"verify"` → `"initial"` when it is the FIRST entry for that dispatch's own `role`, anywhere in the
  report's `dispatches[]` array (in array order); `"rework"` otherwise. Reading "first entry for this
  role" straight off the report's own recorded array is not a new inference layered on top of the
  record — it already sits in the record, unlike the word itself.

**Task #519 (2026-09-05) extends the identical positional rule to `"fix"`.** The standing objection to
decoding "fix" recorded above — the word names an action generic enough to be a `kind::bug` Task's very
first dispatch, "fix the bug", with no again-or-prior marker of its own — remains correct, and is not
relitigated here: it is exactly why the word-only rule above still refuses "fix", unchanged. It is also
exactly why the positional rule applies instead: the positional rule never reads the word at all, so an
objection about what the word alone can or cannot mean has nothing to bind. `"fix"` now decodes on the
identical rule as `"verify"` — `"initial"` when it is the first entry for its own `role` in the report's
`dispatches[]`, `"rework"` otherwise — for the same reason `"verify"` does: the report's own array
position is real, already-recorded evidence the word was never asked to supply.

No baseline entry is needed for any of the three: each becomes a schema-valid `"initial"`/`"rework"`
value once repaired, not a tolerated exception recorded alongside the schema.

**Group-wide measurement, before any write (Task #519, 2026-09-05).** `tooling/report-schema-normalize.cjs
--check --full`, run against every project in the `kekrop-lab` group (`agent-core/instructions`,
`dashboards/dashboard`, `dnd-helper/back/core`, `kekrop-framework/back/core`, `infra`), found exactly
ONE `dispatches[].kind` enum-violation group-wide: `kekrop-framework/back/core` Task #165,
`dispatches[9].kind = "fix"` — the same occurrence #518 had already named and left untouched as outside
its own scope. `--full` walks every field of every report (never stopping at a report's first schema
failure the way `inventory-report-gaps.cjs`'s own classification does), so this is an exhaustive count,
not one merely consistent with no masking having been found. Zero further `"fix"`, `"resume"` or
`"verify"` occurrences exist anywhere in the group as of this measurement — `"resume"`/`"verify"` in
`kekrop-framework/back/core` were already repaired by Task #500's own run
(docs/group-report-form-repair-run.md).

## The schema change this repair required

Writing a repaired entry honestly (id null for every repaired model; family null for the 17
default/inherit cases) would have produced a shape the schema, as it stood, refused to call valid:
model.id was declared a non-empty string with no null allowed, and model.family's enum excluded null
entirely. Left unfixed, every repaired record would have re-surfaced as fresh --check drift forever —
worse than before the repair, since it would look identical to a record nobody had ever looked at.
tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json is therefore widened: model.family and
model.id both now accept null (family's enum explicitly lists null as a member). This is deliberately
narrower than it looks — it only changes what report-schema-normalize.cjs's own structural walk
considers valid; the JSON schema file is otherwise not loaded or consulted by anything else at runtime
(tools/lib/report-schema.cjs hand-mirrors the rules it enforces on write and never reads this file at
all — confirmed by inspection). The live write path stays exactly as strict as before:
report_append_dispatch's own validation (policy.cjs's validateModel) still refuses a null or
unrecognized family, or a null or empty id, for any new dispatch — the nullability this Task adds
exists solely so a historically-repaired record can validate cleanly, never to loosen what a live
dispatch may record going forward. This is the identical schema/policy split this project already draws
for dispatches[].ended (nullable at the schema level, closed only by a later, tool-owned mechanism) and
is not a new pattern.

The baseline mechanism (Task #454's --check/--dump-baseline: a per-project, per-Task-iid file of
already-accepted drift tokens) was weighed as an alternative to widening the schema, and this document's
first version never considered it — a gap raised in MR !499 review round 1. Concretely: after a
--repair --write pass, re-running --dump-baseline would fold the resulting id-null/family-null anomaly
tokens into the repairing project's own committed baseline file, leaving model.family/model.id exactly
as strict as before for every future --check run on a Task the baseline does not name. That IS a real
advantage over schema widening, and a more precise one than this document first credited: a baseline
entry is keyed by exact Task iid and path, so it only forgives the specific ~212 reports this repository
actually repairs — a brand-new dispatch on a brand-new Task that somehow reached family:null (through a
bug in an entirely different layer; see below) would still be flagged, where a globally widened schema
can no longer distinguish that case from an accepted legacy repair at all. Rejected anyway, on three
grounds:

1. **The mechanism's own documented purpose is the wrong shape for this fact.** The baseline's own
   header describes it as memory for "real historical facts a repair would either fabricate or destroy"
   — drift a maintainer deliberately chose to LEAVE AS IS rather than fix. A freshly repaired
   {family: null, id: null} is the opposite case: it is not tolerated brokenness, it is the intended,
   permanent, correct representation of an honestly-unknown legacy fact. Recording it as accepted DRIFT
   says "this is wrong but we live with it" when the true statement is "the schema was wrong to forbid
   this." Using the baseline for a value the repair mode itself produces on purpose is manufacturing
   drift and then filing it as tolerated, rather than fixing the rule that made it look like drift in
   the first place.
2. **A schema-portable fact belongs in the schema, not five separate project-owned files.** The
   family-less/id-less legacy shape is not particular to this repository — it exists identically
   wherever a pre-#254 report was ever written, which Issue #459 already measured across five
   repositories. Baselining would mean each of those five consuming projects independently rediscovers
   and re-solves the identical "how do I keep --check clean after repairing" problem in its own
   baseline file, where the schema is the one piece of vendored, portable knowledge every consumer
   already inherits identically.
3. **Baselining imposes a mandatory, easy-to-forget follow-up step that schema widening does not.**
   --dump-baseline's own header requires a full review-then-commit cycle, not a single mechanical
   command, before its output takes effect — and skipping that step after a --repair --write pass means
   the very next --check run reports the just-repaired records as FRESH drift, making a successful
   repair look like new breakage. Schema widening needs no such follow-up, in this repository or any
   other that vendors the tool: a repaired record simply validates.

The Reviewer's own risk is real and is named rather than dismissed: a widened schema can no longer
distinguish a deliberately repaired null from a null a live bug produced by some other path. It costs
less than it first appears to, though — the schema file is not the write-time gate at all (see above:
report_append_dispatch's validateModel, a hand-written, independent check in policy.cjs, still refuses
a null or unrecognized family and a null or empty id for every new dispatch, regardless of anything this
schema file declares). The only thing this widening actually relaxes is what the PERIODIC,
human-invoked --check audit flags after the fact — a real but second, redundant layer behind the one
that actually gates a live write, not the only thing standing between a bug and a corrupted report.

## What stays permanently out of reach, on purpose

started/ended are never read, referenced, or touched by the repair mode, under any flag, at any point.
docs/task-report.md's own argument — a dispatch window is an eyewitness fact about an instant that can
never be genuinely remeasured once missed — is accepted in full here and is not eroded by this Task's
proximity to the rest of dispatches[]; nothing about this Task's own reasoning (a closed, mechanical
decode of two categorical fields) extends to a temporal fact with no closed vocabulary to decode it
from.

## Scope note

This Task ships the capability and proves it on a dry run against the fake-GitLab test fixture
(tests/report-schema-normalize.test.sh) only. Running --repair --write over this repository's own 812
model-as-string dispatches is deliberately Task 460's job, which depends on this one.

### REP-DECODE-1 — Legacy model and kind values on finalized reports are repaired by a narrow mode of report-schema-normalize
- **kind:** info

Early reports hold `dispatches[].model` as a bare family string and `kind` in a wider informal vocabulary; no other tool can reach either on a finalized report.
Decision: a `--repair` mode on `tooling/report-schema-normalize.cjs`, mutually exclusive with its other modes, which reuses its discovery, same-host token resolution, write path, post-write verification and dry-run posture.
Rejected: a fourth one-off script, which would duplicate that machinery and retire after one use; and widening `report_correct_mined_fields` to `dispatches`, which is live-captured metadata and not mined, works on one Task per call, and has no preview.

### REP-DECODE-2 — The repair is a closed-vocabulary decode of exactly two fields and writes only with --write
- **kind:** req

Model and kind are decoded through fixed lookup tables (`MODEL_FAMILY_NAMES`, `MODEL_FAMILY_UNKNOWN_VALUES`, `KIND_REWORK_SYNONYMS`), not by a generic walk that coerces toward the schema.
Anything outside the tables is left untouched and reported under `UNREPAIRED`, never coerced to the nearest bucket.
Without `--write` the mode only reports.

### REP-DECODE-3 — A bare-string model decodes to a family with a null id, and unknown defaults to nulls
- **kind:** req

`sonnet`, `opus`, `haiku` and `fable` (the current family enum) decode to `{family: <same>, id: null}`; the id was never recorded in the legacy shape and is never invented.
`default` and `inherit` named no family and decode to `{family: null, id: null}`.
Any other string is untouched and reported as `UNREPAIRED`.
A model that is already an object, or already `null`, is untouched: a `null` holds nothing to decode.

### REP-DECODE-4 — Retired kind words decode to rework only when the word itself or a confirmed record shows a repeat
- **kind:** req

The rule: a retired value decodes to `rework` when it carries a re- prefix, or a compound whose object is an already completed action, or is corroborated by a confirmed non-first dispatch in the corpus.
By the word alone `recheck`, `qa-rework`, `followup`, `verify-fix` and `reverify` decode to `rework`.
`resume`, `fix` and `verify` fail the word-only rule: each could name a Task's first dispatch, since "fix the bug" or "verify X" can be a whole first dispatch, and guessing from the word alone would rewrite history.

### REP-DECODE-5 — resume, verify and fix decode by their position in the dispatches array, consulted before the word rule
- **kind:** req

`repairKindFieldPositional` runs first: `resume` is always `rework`, since a resume is never a Task's first dispatch and the enum records only repetition.
`verify` and `fix` become `initial` when the entry is the first one for its own `role` in `dispatches[]` array order, and `rework` otherwise.
The word-only objection stands unchanged; the positional rule never reads the word, so the report's own recorded array supplies evidence the word could not.
A repaired value is schema-valid, so no baseline entry is needed.

### REP-DECODE-6 — The schema accepts a null family and a null id so a repaired record validates
- **kind:** info

`model.family` (enum listing `null`) and `model.id` accept `null` in `kekrop-task-report-1.schema.json`; otherwise every repaired record would reappear as fresh `--check` drift.
The live write gate stays strict: `validateModel` in `policy.cjs` still refuses an unrecognized or `null` family and a `null` or empty id for a new dispatch.
Rejected, a baseline file for the repaired nulls: the baseline is memory for drift deliberately left as is, while a repaired `{family: null, id: null}` is the correct permanent form of an unknown legacy fact; it is a portable fact that belongs in the vendored schema, not in each project's file; and it adds a review-and-commit step whose omission makes a repair look like new breakage.

### REP-DECODE-7 — The repair never reads or changes started or ended
- **kind:** req

Under no flag does the repair mode touch a dispatch window: it is an eyewitness fact about an instant with no closed vocabulary to decode it from, while model and kind are categorical fields with one.

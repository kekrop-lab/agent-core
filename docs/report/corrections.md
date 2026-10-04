### REP-CORR-1 — Every correction is appended to an append-only corrections array that keeps the superseded value
- **kind:** req

`corrections` is an additive optional array, absent on a report that predates it.
Each entry records `at` (stamped by the server, never the caller), the caller's `reason`, and for every field touched both the superseded `from` value and the new `to` value, in the shape `{at, reason, fields: {from, to}}`.
The array only grows: a correction is never itself edited in place, and a mistaken one is fixed by appending another.
The mechanism is shared (`appendCorrectionEntry` in `tools/lib/report-schema.cjs`); each tool decides whether its own kind of correction is safe.

### REP-CORR-2 — Mined fields are correctable after finalize because they are recomputable, unlike a dispatch window
- **kind:** info

A mined field is a computation over tracker history that stays immutable once the Task is closed, so re-running it gives the same answer and a botched value is a recomputable fact, not a lost measurement.
`started` and `ended` are eyewitness facts about one instant and can never be remeasured, so correcting one would be a second guess presented as data.
A second `report_finalize` on a finalized report is refused, so without a correction tool a wrong mined field had no repair at all.

### REP-CORR-3 — report_correct_mined_fields fixes a finalized report's mined fields, one appended entry per call
- **kind:** req

It applies only to an already-finalized report (`draft: false`) and reaches `route`, `timing`, `review`, `qa`, `pipelines` and `code`, plus `outcome` through a separate optional argument.
Each value goes through the same per-field validators `report_finalize` uses, so a prose string is refused identically.
A partial `code` object does not drop `code.tests_added`: `CARRY_FORWARD_MERGE_KEYS` carries omitted keys forward.
It is Architect-only; a role without that permission records the values it mined and escalates instead of borrowing another identity.

### REP-CORR-4 — report_correct_authored_text rewrites the authored answers of a finalized report
- **kind:** req

It corrects `adoptionEntryText`, `followUpsText` and `followUps` and applies only to an already-finalized report; a report still open has the answers supplied fresh by `report_finalize`.
Each field is validated by its own shape: the non-empty-string check for the two text fields and `validateFollowUpsValue` for `followUps`.
The correction is recorded in the same `corrections` array.

### REP-CORR-5 — Authored text has its own correction tool because it is a rewritten sentence, not a recomputation
- **kind:** info

The mined-field reasoning does not reach `adoptionEntryText` and `followUpsText`: neither is computed from tracker history, both are authored at close from knowledge that outlives the Task.
A tool named for mined fields that also accepts prose would blur the mined, authored and eyewitness distinction, so the target is a separate tool; the third field `followUps` joined it rather than getting a fourth tool, since who writes a field, not its type, decides the split.
The origin was a close whose follow-ups text carried a raw NUL byte (HTTP 400) and was retried with placeholder text that then became permanent.

### REP-CORR-6 — report_correct_dispatch_entry fixes role, kind and model on a draft or finalized report
- **kind:** req

It requires a non-empty `reason` and appends one `corrections` entry per call keyed `dispatches[<seq>].<field>`, with `at`, `reason`, `from` and `to` for every field touched.
It refuses `started`, `ended`, `seq` and the six token-split fields outright by name; the token fields keep their own path through `report_patch_dispatch`.
It applies to a draft too, which no other mined-field correction does.

### REP-CORR-7 — role, kind and model are correctable for the opposite reason that started and ended are not
- **kind:** info

They are the only three entry fields a human types at every dispatch, so a typo is possible in a way it never is for a server-stamped timestamp.
The draft case is deliberate and not to be harmonised with `report_correct_mined_fields`: the typo is typically caught within minutes of the append, while the report is still open, and requiring finalization first would be the wrong shape.

### REP-CORR-8 — report_correct_branch repairs a stored branch on a draft or finalized report and re-mines what depended on it
- **kind:** req

It is the only way to repair an already-stored `branch`, and it is not limited to finalized reports: a report whose finalize was refused with `code-diff-unreadable` is still a draft and would otherwise be unrepairable.
The value passes the same `validateBranchArgument` as `report_open`, which refuses empty or whitespace text and a case- and whitespace-insensitive `"null"` or `"none"`; `null` is a legitimate target meaning the Task never had a branch.
On a finalized report it re-mines `code` and `pipelines`, so a correction cannot leave a report whose branch contradicts its diff.

### REP-SCHEMA-1 — Closing a Task leaves one structured report comment on it, built from its JSON block alone
- **kind:** info

The comment has schema `kekrop-task-report/1`: a short human-readable summary table followed by a fenced JSON block.
The report is dashboard-first: consumers build everything from the JSON blocks, never by parsing the prose.
Every report carries the parent Issue identifier, or `null` for a standalone Task, so per-Issue roll-ups need no guessing.
The tools that write it are `report_open`, `report_append_dispatch`, `report_patch_dispatch`, `report_finalize`, the `report_correct_*` family and `item_close`; `report_get` reads it.

### REP-SCHEMA-2 — The shipped JSON Schema files are the single definition of the report shape
- **kind:** info

`tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json` is the base schema; a consumer that vendored the `tooling` layer has it under `.claude/tooling/mcp-gitlab/schemas/`.
The prose in these facts is illustrative and kept consistent with the file by hand; the schema file is the runtime authority, not a document kept consistent with the code.
A consumer that has not vendored the `tooling` layer has no such file and reads the shape from prose alone.

### REP-SCHEMA-3 — Every report write is validated against the base schema before it is rendered or stored
- **kind:** req

`report_open`, `report_append_dispatch`, `report_patch_dispatch`, `report_finalize`, `report_correct_mined_fields`, `report_correct_authored_text`, `report_correct_dispatch_entry` and `report_correct_branch` all go through one chokepoint, `persistReport` in `tools/lib/report-persist.cjs`.
It validates the assembled document against the base schema, then renders, then writes; a non-conforming document is refused and never persisted.

### REP-SCHEMA-4 — The schema is enforced by the engine that already checks tool arguments, with hand-coded rules only where the dialect cannot express them
- **kind:** info

Decision: extend the narrow-dialect validator that enforces every MCP tool's `inputSchema` (exact-value, numeric lower bound, string minimum length, schema-valued "every other key", composition, reference to another schema file) rather than build a second engine.
Both surfaces, a tool call and a report document, are then held to the same rigour.
Per-field shape checks are derived from the loaded schema at module load, never mirrored by hand.
Hand-coded rules remain only for what the dialect cannot express (cross-field arithmetic, conditional-required, close-time completeness), each with a comment naming why.

### REP-SCHEMA-5 — A finalized report must additionally satisfy a stricter completeness profile
- **kind:** info
- **depends:** REP-CLOSE-2

`kekrop-task-report-1-finalized.schema.json` composes onto the base file with `allOf` and a local `$ref` and adds only a stricter `required` list that applies once `draft` is `false`.
The shape is stated once, in the base file.
A key required by the profile may still hold `null` where the base schema allows it; `required` proves a key is present, not that its value is a genuine mined fact (see REP-CLOSE-2).

### REP-SCHEMA-6 — The report stores raw counts and per-event records, never derived ratios, and every field is mined or recorded live, never both
- **kind:** info
- **depends:** REP-DISP-1, REP-MINE-1

Per-Issue roll-ups, cost, first-pass yield and trend lines are computed downstream by reporting tooling from the raw fields.
Each field is either mined at close from the tracker (REP-MINE-1) or recorded live (`dispatches[]` fields, REP-DISP-1), and is never guessed.

### REP-SCHEMA-7 — The report carries machine data only; a narrative about how a Task ran goes in an ordinary comment
- **kind:** info

Every field is a number, a string from a closed shape (a stage name, a status, a model id) or a nested record of those.
Knowledge with no structured field is posted with `comment_post` as an ordinary comment next to the report on the same Task.
No free-text field is ever added to the schema for it.

### REP-SCHEMA-8 — Telemetry starts from adoption; older closed Tasks get no retroactive report
- **kind:** info

The schema reserves `"backfill": true` for a possible later change of mind, but the standing stance is no backfill.

### REP-SCHEMA-9 — The top-level fields are fixed, and optional fields are additive without a version bump
- **kind:** info
- **depends:** REP-DISP-22

Required by the base schema: `schema`, `task`, `issue`, `branch`, `mr`, `dispatches`, `draft`; the finalized profile adds `route`, `timing`, `review`, `qa`, `pipelines`, `code`.
Optional and additive: `outcome`, `assertedFields`, `adoptionEntryText`, `followUpsText`, `followUps`, `notDispatched`, `legacyAnswersUnrecoverable`, `tokensUnavailable`, `dispatchesUnavailable`, `corrections`.
A dispatch entry also carries the optional, additive `modelOverride {reason, declared {family, id}, pinned, at}`, present only on an entry whose declared model was let through by `overrideModel` (REP-DISP-22); it is server-built and absent on every other entry.
An additive field needs no schema version bump because a mining consumer ignores keys it does not recognize; an absent optional field reads as `null`.

### REP-SCHEMA-10 — The two close-time answers are ordinary string fields inside the JSON fence
- **kind:** req
- **depends:** MCPT-35

`adoptionEntryText` and `followUpsText` are `null` or absent until `report_finalize` runs; it requires both, non-empty, every time, except that `adoptionEntryText` may be omitted where MCPT-35 says so (the report then holds the fixed not-applicable marker, not `null`).
They persist as plain strings in the same fence as every other field.
The prose paragraph `report_finalize` renders beside the fence is write-only for a human; nothing parses it back, and `report_get` reads the answers from the two fields alone.

### REP-SCHEMA-11 — The answers live inside the fence because a prose-paragraph format cannot be read back unambiguously
- **kind:** info

Both answers are stored in the fenced JSON, not as prose paragraphs outside it parsed back by position.
A sub-shape of the prose format is indistinguishable from a different, legitimate report.

### REP-SCHEMA-12 — A report migrated from the old prose format can mark that its answers are unrecoverable
- **kind:** info

`legacyAnswersUnrecoverable` is absent, never `false`, on every report except the few whose old body held only one of the two paragraph markers.
For those the one-off migration wrote both answer fields `null` plus an explicit `true`, because it refused to guess which answer the surviving marker belonged to.
`report_get` surfaces the flag unconditionally, so a caller can tell "unrecoverable" from "never recorded".

### REP-SCHEMA-13 — followUps lists the tails a Task produced as a machine-checkable list
- **kind:** req

`followUps` is an optional `[{iid, shape}]` where `shape` is `"task"` (a `follow-up` Task) or `"issue"` (a new Issue); an ordinary child Task is never listed, because the hierarchy widget already links it.
`report_finalize`'s `followUps` argument is optional and checked by presence: omitted leaves the key absent, an explicit `[]` is persisted as a present empty array meaning "no tails".
No check compares `followUps` with `followUpsText`; keeping them in agreement is a human-review concern.

### REP-SCHEMA-14 — Walking an Issue's tails shows only the finished part of its work
- **kind:** info

Only a closed child Task carries a finalized report, so the walk (`work_item_children`, then `report_get` per closed child) shows the tails of finished work only.
The schema description of `followUps` states this limit; nothing works around it.

### REP-SCHEMA-15 — outcome records that a Task shipped a decision instead of a diff, and only when no commits exist
- **kind:** req

`outcome` is optional and is populated only when `code.commits` is `0`; `report_finalize` refuses one supplied alongside a positive `code.commits`.
Exactly two values exist: `{"value": "no-change"}` (investigated, no code needed) and `{"value": "absorbed", "absorbedBy": <iid>}` (the code landed on another Task's branch).
`report_correct_mined_fields` can correct it after finalize through a separate `outcome` argument.

### REP-SCHEMA-16 — outcome tells a shipped decision from a never-shipped milestone assignment mechanically
- **kind:** info

`code.commits: 0` alone reads like a milestone assignment that never shipped, which `tooling/milestone-reconcile.sh` exists to catch.
The distinction lives in the finalized report, not in a label (an `absorbed` outcome names an iid, so a label per iid is impossible) and not in a status (a status states a pipeline position, not an end reason, and may not exist after close).
A Task decided against loses its milestone and never reaches the reconciliation guard.
`tooling/milestone-reconcile-outcome.cjs` verifies that an `absorbedBy` Task actually merged in the same release range, instead of trusting the claim.

### REP-SCHEMA-17 — assertedFields records only the reason for a value that mining could not supply
- **kind:** info

`assertedFields` is optional and absent unless `report_finalize`'s own `assertedFields` argument was used.
It maps `route`, `timing`, `pipelines` or `code` to `{reason}`; the value itself lives in that field's normal top-level slot, exactly like a mined one.

### REP-SCHEMA-18 — Report tool text holds no project facts
- **kind:** info

Tracker host, project ids, label ids and severity thread-tag wiring never appear in the tools' text.
They live in each consumer's `project_patterns.md` (role bindings such as the Reviewer and QA severity tags), `.claude/project_params.md` (tracker coordinates, label vocabulary), `.claude/mcp-gitlab-config.json`, and `.claude/workflow.md` sections 2 and 3 (taxonomy and status lifecycle).

### REP-SCHEMA-19 — dispatchesUnavailable marks an empty dispatches array whose absence was investigated and is unrecoverable
- **kind:** info
- **depends:** REP-TOKEN-4

`dispatchesUnavailable` is `{"reason": ...}`, additive and optional, absent-as-null on a report predating it, with no schema version bump.
It is set only when `dispatches` is empty and a real dispatch happened but no local record of it (journal, parent-session notification, sub-agent transcript join) can be attributed any more; never a default for an ordinary decision-only Task.
`reason` is one of the closed set of REP-TOKEN-4, not a second vocabulary; `validateDispatchesUnavailable` also checks that `dispatches` is empty, which the JSON file does not express.
No tool in this repository writes it: `report_finalize` and the other live write paths do not. The schema and `validateDispatchesUnavailable` accept it on a stored report.

### REP-SCHEMA-20 — The report schemas accept a null or absent `followUpsText` and `adoptionEntryText`, while the write gates still refuse to write a null
- **kind:** req

The base document schema types `followUpsText` as string or `null` and describes what `null` means; neither it nor the finalized-completeness profile lists `followUpsText` in `required`. A finalized report validates against both with `followUpsText: null`, with both `followUpsText` and `adoptionEntryText` null, and with no `followUpsText` key at all, so the historical finalized reports need no data edit.
`null` means nobody ever answered the follow-ups question, which is not the same as the absent key of a report that predates the field.
`report_finalize` still refuses a null `followUpsText` argument, and `report_correct_authored_text` still refuses a null `followUpsText` or `adoptionEntryText` value; each refusal names the field.

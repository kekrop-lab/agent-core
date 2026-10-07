### REP-DECODE-6 — The schema accepts a null family and a null id for a legacy dispatch model
- **kind:** info

`model.family` (enum listing `null`) and `model.id` accept `null` in `kekrop-task-report-1.schema.json`: early reports held `dispatches[].model` as a bare family string with no recorded id, and an unknown legacy fact is stored as `{family: null, id: null}` rather than an invented value.
The live write gate stays strict: `validateModel` in `policy.cjs` still refuses an unrecognized or `null` family and a `null` or empty id for a new dispatch.

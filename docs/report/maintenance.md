### REP-MAINT-1 — Report maintenance tools are human-invoked, occasional and decision-gated
- **kind:** info

`tooling/report-schema-normalize.cjs` and `tooling/backfill-dispatch-tokens.cjs` operate on already-stored reports outside the close procedure.
Neither is wired into any role's routine duties, release-checklist step or slash command.
Every new write is gated by `persistReport`, so drift can only be a historical fact from before the schema became the runtime authority.

### REP-MAINT-2 — report-schema-normalize --check reports drift read-only, by default only since the accepted baseline
- **kind:** req

`--check` changes nothing; by default it reads a checked-in baseline file and reports only drift since that accepted state, so an unchanging headline does not train readers to stop reading.
`--full` shows the unfiltered picture.
A baseline entry is added only by the separate `--dump-baseline` command, whose output is an ordinary file a maintainer reviews and commits.

### REP-MAINT-3 — --check treats a removable unknown key or any anomaly as drift, including a type mismatch
- **kind:** req

Anomaly kinds are `enum-violation`, `unexpected-null`, `date-only-timestamp`, `missing-required` and `type-mismatch`.
`type-mismatch` is a value whose own JavaScript type matches none of the alternatives of `schema.type`, for example a string where an object or array-or-null is declared.
Without that kind a prose string in a structured field went unreported, because the walk fell through to `return data` for a string.

### REP-MAINT-4 — The prune write mode only deletes keys the schema does not admit
- **kind:** info

`--write` in the prune mode deletes a key that `additionalProperties: false` does not admit and never sets, coerces or adds a value, so it can neither introduce nor repair a type mismatch.
Prose in a structured field is repaired through `report_correct_mined_fields`, not through the prune tool.

### REP-MAINT-5 — A Task with real commits and an empty dispatches array is a detectable defect class
- **kind:** info

`tooling/report-completeness-oracle.cjs` has a class `report-zero-dispatches-real-diff` for it; a Task that legitimately ships zero commits of its own carries an `outcome` instead (REP-SCHEMA-15).
The per-round `report_append_dispatch` call used to be a step nothing enforced; round-boundary declaration (REP-DISP-8) now makes an empty array impossible for a dispatchable stage.

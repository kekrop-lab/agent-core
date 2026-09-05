# Group-wide route/timing/pipelines re-mining — this run's own numbers (Task #501)

Record of `tooling/remine-report-fields.cjs`, run with `--write`, against the three GitLab-lab
projects a fresh `tooling/inventory-report-gaps.cjs --group` run showed still carrying the three
gap classes named on Task #501: `pipelines[].seconds: must be of type integer`, `timing:
finalized-field-missing`, `route: finalized-field-missing`. Enabled by the one-off §7 override
recorded on Issue #480 (2026-09-04, comments 2026-09-04 13:22 and 13:31) and by Task #499's own
prior measurement (all four other projects writable under `architect.pat`, every report note
authored by `kekrop-architect`, byte-identical round-trip verified) — this run did not re-measure
that. Credentials: `architect.pat` (falling back to `agent.pat`), exactly as
`tooling/remine-report-fields.cjs` already resolves internally — never `coder.pat` (its own header,
"CREDENTIALS"; Task #491's coder.pat-first widening stays reverted). No second implementation was
written; every mine/persist call below runs through the same `report_finalize`/
`report_correct_mined_fields` code paths (`tools/lib/report-mining.cjs`,
`tools/lib/report-schema.cjs`'s `applyMinedFieldsCorrection`, `tools/lib/report-persist.cjs`'s
`persistReport`) the MCP server itself uses.

## Fresh measurement vs. the Task's own table

A fresh `node tooling/inventory-report-gaps.cjs --host <base-url> --group kekrop-lab` run (2026-09-04,
after Task #500 landed) confirmed the Task's own numbers exactly, per class:

| Class | Task #501's table | This run's fresh measurement | iids |
|---|---|---|---|
| `pipelines[].seconds: must be of type integer` | 20 (KF 19, DND 1) | 20 (KF 19, DND 1) | KF: 232, 233, 241, 242, 243, 245, 247, 249, 250, 251, 253, 256, 264, 266, 276, 277, 278, 280, 281; DND: 58 |
| `timing: finalized-field-missing` | 3 (KF 2, DASH 1) | 3 (KF 2, DASH 1) | KF: 293, 294; DASH: 76 |
| `route: finalized-field-missing` | 2 (DASH) | 2 (DASH) | DASH: 75, 87 |

No discrepancy — the fresh count agreed with the Task's own table in every project and every class,
so nothing below is a correction to those numbers, only to which individual reports actually
accepted the write (see "Refusals" below).

## Per-project, per-class result

Legend: **R** = mined and written (dry run first, then `--write`, both matched), **U** = correctly
refused, with reason, report left completely untouched.

### `kekrop-lab/kekrop-framework/back/core`

* `pipelines[].seconds`: **18/19 R** — Tasks 232, 233, 241, 242, 245, 247, 249, 250, 251, 253, 256,
  264, 266, 276, 277, 278, 280, 281. Each report's `pipelines[]` was re-mined whole from that
  branch's own `GET /pipelines` + per-pipeline `duration`, validated, then persisted through
  `applyMinedFieldsCorrection`/`persistReport`.
* `timing`: **2/2 R** — Tasks 293, 294, re-mined from `resource_label_events` (created/closed,
  per-stage `status::*` seconds, park seconds) plus the Task's own `closed_at`.
* **1 refusal: Task 243 (`pipelines[].seconds`), U.** Dry run failed the candidate document's own
  schema check: `field "code.files_changed" must be of type integer — got null`. This is NOT a
  defect in the re-mined `pipelines` value — it is a second, unrelated, ALREADY-PRESENT violation on
  the same live report (`code.files_changed: null`), masked behind the `pipelines[].seconds`
  failure the schema's single-first-refusal contract had been reporting instead.
  `validateFinalizedReport` validates the WHOLE candidate document, so persisting a correct
  `pipelines` value while `code.files_changed` stays `null` would still leave the document
  schema-invalid overall — `persistReport` correctly refuses rather than writing a
  still-broken document. Task 243's report was left completely untouched: no `pipelines` write, no
  partial correction. `code: finalized-field-missing` is explicitly out of scope for #501 (it belongs
  to Issue #480's own residual report, #503) — this is the layered-unmasking finding the Task's own
  dispatch warned to expect and report, not to route around.

### `kekrop-lab/dnd-helper/back/core`

* `pipelines[].seconds`: **1/1 R** — Task 58.

### `kekrop-lab/dashboards/dashboard`

* `timing`: **1/1 R (standalone)** — Task 76.
* `route` + `timing` + `pipelines`: **2/2 R (cascade)** — Tasks 75 and 87. Each of these two
  reports' `route` field was `null` (the class named on #501), but once mined, the SAME report's
  `timing` and `pipelines` were ALSO still `null` — masked behind the `route` failure the same way
  Task 243 above was masked. `route`/`timing`/`pipelines` are all three explicitly in scope for
  #501, so the script's own per-field auto-detection (never asked which field on the command line)
  mined and persisted all three together for each of these two tasks in one write; nothing
  out-of-scope was touched to make this possible.

## A second layer surfaced by fixing the first (not repaired, not in scope)

Re-running the group inventory after all writes (see "Re-validation" below) showed that Tasks 75
and 87 in `dashboards/dashboard`, now schema-valid for the first time, entered the CLOSE-GATE check
pool (`validateFinalizedCompleteness`, the bar `item_close` applies, strictly narrower than the base
schema) and were flagged there as `code: finalized-field-missing` (2). This is the identical
out-of-scope class already named for Task 243 above, now unmasked on a different pair of reports by
this same run's own repair — expected, per the Task's own warning that "an earlier gap being filled
routinely unmasks the next one." Nothing was done about it; it is named here so #503's residual
report finds it already surfaced rather than rediscovering it.

## Re-validation (measured, not asserted)

A second fresh `tooling/inventory-report-gaps.cjs --host <base-url> --group kekrop-lab` run, after
every write above, confirmed the repair:

* `pipelines[].seconds: must be of type integer` — `kekrop-lab/dnd-helper/back/core`: gone (was 1,
  now 0). `kekrop-lab/kekrop-framework/back/core`: down from 19 to 1, and the one remaining iid is
  exactly `[243]` — the documented refusal above, nothing else regressed onto this class.
* `timing: finalized-field-missing` — gone from both `kekrop-framework/back/core` and
  `dashboards/dashboard` close-gate classes (was KF 2 + DASH 1, now 0 in both).
* `route: finalized-field-missing` — gone from `dashboards/dashboard`'s close-gate classes (was 2,
  now 0).
* `schema_valid` counts rose exactly as the writes predict: `kekrop-framework/back/core` 85 → 103
  (+18, the 18 pipelines writes; Task 243 correctly excluded), `dnd-helper/back/core` 41 → 42 (+1,
  Task 58). `dashboards/dashboard`'s `schema_valid` count (63) did not move, because `route`/`timing`
  were already schema-nullable before this run — only the close-gate bar, not the base schema,
  needed them; Tasks 75/87 were already counted schema-valid before this run and stayed so.
* No other class on any of the three touched projects, or on the two untouched projects
  (`kekrop-lab/infra`, `kekrop-lab/agent-core/instructions`), changed count between the two
  inventory runs.

## Command shape used (per project, `--write` shown; dry run is the identical command without
`--write`, run first and compared against the fresh counts above before any write)

```
node tooling/remine-report-fields.cjs --host <base-url> --project kekrop-lab/kekrop-framework/back/core \
    --task 232 --task 233 --task 241 --task 242 --task 245 --task 247 --task 249 --task 250 --task 251 \
    --task 253 --task 256 --task 264 --task 266 --task 276 --task 277 --task 278 --task 280 --task 281 \
    --task 293 --task 294 --write

node tooling/remine-report-fields.cjs --host <base-url> --project kekrop-lab/dnd-helper/back/core \
    --task 58 --write

node tooling/remine-report-fields.cjs --host <base-url> --project kekrop-lab/dashboards/dashboard \
    --task 75 --task 76 --task 87 --write
```

Task 243 (`kekrop-lab/kekrop-framework/back/core`) is deliberately absent from the KF command above —
including it in a `--write` run would have hit the same schema refusal the dry run already reported,
and `remine-report-fields.cjs` hard-stops the whole run on the first write-time failure; running the
other 18 KF tasks in the SAME invocation as 243 was avoided for exactly that reason, not because the
script cannot be pointed at 243 at all.

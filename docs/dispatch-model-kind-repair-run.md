# Dispatch model/kind repair — this project's own run (Task #463)

Record of the one time `tooling/report-schema-normalize.cjs --repair` was actually run, with
`--write`, against this project's own 378 finalized `kekrop-task-report/1` reports. The capability
itself, the decode rule, and why it is shaped the way it is are `docs/decisions/dispatch-model-kind-legacy-decode.md`
(Task #461) — this document is the numbers, not the design. Filed from Issue #459/#460, closing
this project's own share of #460.

## Before

Total dispatches this project's reports carry: **1330** (Issue #460's own count, the same pool the
sibling token-split backfill Task runs against).

* **812** dispatches carried `dispatches[].model` as a bare legacy string.
* **32** carried it as the literal `null`.
* **1** dispatch (Task #193's third one) carried `dispatches[].kind` outside the `["initial","rework"]`
  enum — the value `"followup"`.
* The remaining **486** dispatches already carried a schema-valid `{family, id}` model and an in-enum
  `kind` — nothing to repair.

Independently re-derived, not merely read off the repair tool's own summary: a `--check --full` pass
(the unrelated PRUNE walk, a different code path from `--repair`) found exactly **812**
`type-mismatch` anomalies on a `dispatches[].model` path and exactly **32** `unexpected-null`
anomalies on the same path, before anything was written — matching the `--repair` dry run's own
`model_repaired=812` count exactly, from a codepath that shares nothing with it but the schema file
and the discovered report set.

## The dry run (mandatory first step — non-negotiable per Issue #459)

```
node tooling/report-schema-normalize.cjs --host <host> --project kekrop-lab/agent-core/instructions --repair
...
REPAIR: reports_seen=378 reports_with_repairs=212 model_repaired=812 kind_repaired=1 unrepaired=0 notes_written=0 write=false
DRY RUN: nothing was written to GitLab. Re-run with --write to apply.
```

Full per-Task list and per-value `{task, noteId, path, from, to}` entries were captured to a repair
log before the write pass ever ran (813 entries: 812 model + 1 kind).

## The four invariants — checked against the dry-run log, not assumed

* **`default`/`inherit` end with no family.** 17 of the 812 decoded model strings were `default`/`inherit`;
  every one decoded to `{family: null, id: null}` — zero of them were assigned a guessed family. Checked
  by scanning every logged change's `to.family` for the 17 `from: "default"`/`from: "inherit"` entries.
* **No `id` is invented anywhere.** Every one of the 812 logged model changes has `to.id === null` —
  checked across the full log, not sampled.
* **`resume`, `fix`, `verify` are untouched.** `unrepaired=0` for the whole project: none of those three
  values, nor any other out-of-table string, appears anywhere in this project's own `dispatches[].kind`
  corpus. Cross-checked against `docs/report-schema-drift-classes.md` §5.10, which found only the one
  `"followup"` occurrence (Task #193) in this project's history — consistent with the tool's own zero
  unrepaired count.
* **Nothing already-correct was overwritten.** Structural, not merely observed: `repairModelField`/
  `repairKindField` only ever act on a bare string (`model`) or an out-of-enum string (`kind`) — an
  already-`{family,id}`-shaped model or an already-`initial`/`rework` kind returns `{changed: false}`
  before either lookup table is even consulted, so there is no path in this tool by which a value that
  already named a family (or already sat in the enum) is reachable at all, let alone changeable. The
  dry-run log's own `from`/`to` pairs, one per changed path, are the enforcement trail: nothing appears
  in the log unless it was one of the 813 defective entries above. This project's own `--write` log is
  byte-for-byte identical (`JSON.stringify` equal) to the dry-run log produced beforehand — the write
  pass changed exactly, and only, what the dry run said it would.

No tool defect and nothing refused for a wrong reason turned up in this run — the finding this Task
was authorized to make instead is a clean bill: the capability behaved exactly as
`docs/decisions/dispatch-model-kind-legacy-decode.md` describes it, on this project's own live data.

## The write pass

```
node tooling/report-schema-normalize.cjs --host <host> --project kekrop-lab/agent-core/instructions --repair --write
...
REPAIR: reports_seen=378 reports_with_repairs=212 model_repaired=812 kind_repaired=1 unrepaired=0 notes_written=212 write=true
```

212 report notes written, 212 write-verify checks passed (each write re-fetches and re-parses the note,
comparing the live fence against what was sent), zero errors, zero hard stops.

## After — re-verified independently, not read off the repair tool's own count

A second `--check --full` pass, run fresh after the write:

* `type-mismatch` on `dispatches[].model`: **0** (was 812).
* `unexpected-null` on `dispatches[].model`: **32** (unchanged — nothing in a `null` to decode, exactly
  as designed).
* `enum-violation` on `dispatches[].kind`: **0** (was 1 — Task #193's `"followup"` now reads `"rework"`).
* Total schema anomalies project-wide: **280** (was 1093) — the 813 resolved here account for the whole
  drop; every remaining anomaly is unrelated to `dispatches[].model`/`.kind` (the pre-existing, deliberately
  untouched drift `docs/report-schema-drift-classes.md` already catalogued).

Family breakdown of the 812 decoded strings: `sonnet` 623, `opus` 124, `fable` 26, `haiku` 22, and 17
honestly `null` (the `default`/`inherit` cases).

## The dashboard-facing figure — this is what the work was for

Not "our `--check` is clean" (a schema-shape claim about our own records) but what a dashboard reading
this project's dispatch history actually sees:

| | before | after |
|---|---|---|
| Dispatches with a readable, named model family | 486 (36.5%) | **1281 (96.3%)** |
| Dispatches with no attributable family | 844 (63.5%) | **49 (3.7%)** |

The 49 that remain unreadable, and stay that way permanently — not a defect this or any future run
of this tool can close, because there is nothing recorded to decode:

* **32** — the report recorded `model: null` outright: no dispatch-time value was ever captured for that
  entry. An honest "never measured" gap, not a defect to paper over (`docs/decisions/dispatch-model-kind-legacy-decode.md`'s
  own reasoning for why this class is out of `--repair`'s reach on purpose).
* **17** — the legacy string named `"default"`/`"inherit"`: a group-wide dispatch-time default, not a
  specific model choice. The string never encoded a family in the first place, so decoding it into one
  now would be exactly the fabrication `manifesto.md` §3 rules out — these are the same honest-null shape
  as the 32 above, reached from a different legacy encoding.

## Scope note

Nothing under `core/`, `stack/`, or `tooling/` changed in this Task — the capability itself shipped in
#461. This Task is the sanctioned run against this project's own live tracker data, plus this record of
it.

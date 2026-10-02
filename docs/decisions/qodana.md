# Decisions & History — `stack/java/qodana.md`

Companion to `stack/java/qodana.md`, mirroring its structure (`docs/instruction-authoring.md`'s rule: an
instruction states rules, not rationale — the decisions, alternatives weighed, and history behind those
values live here instead, per its own "task-number references" prohibition: this file is where such a
number is appropriate and allowed). Kept apart from this directory's other, topical documents. Nothing
here is read by any checker; a stale note here blocks no pipeline.

---

## `invocations[].exitCode` triage table — provenance

The three `exitCode` cases (`0` / `255` / anything else) documented in `stack/java/qodana.md` were added
by Task #224, filed from the consumer project `kekrop-lab/dnd-helper/back/core`'s own #60/#61/#62 runs
— that project's own tracker; none of these four numbers resolve inside this repository. That Task's own
preamble states every case below it was measured directly on `jetbrains/qodana-jvm-community:2026.2`
during those runs, not reasoned about from documentation. `stack/java/qodana.md` reports that filing
project's recorded observation as-is; it is not a re-measurement performed for this repository's own
docs.

## `qodana.yaml`'s `baseline:` key is rejected at config load — provenance

Measured against `jetbrains/qodana-jvm-community:2026.2` (Task #223): setting a `baseline:` key in
`qodana.yaml` fails the run before a single inspection runs, with `Unexpected keys in qodana.yaml:
[baseline]`. An earlier version of `stack/java/qodana.md` told a consumer to record deferrals under that
key; that guidance was wrong and was withdrawn once this was measured.

# Repairing the three residual schema-gap reports — this run's own numbers (Task #511)

Record of the one time `tooling/repair-511-schema-gaps.cjs` was run, with `--write`, against the three
`kekrop-task-report/1` reports left over after Task #509's group-wide deletion sweep — the same three
`docs/group-unrepairable-reports-deletion-run.md` "Untouched residual" section named as out of that
Task's own scope. This document is the numbers, the per-iid repair and its authorizing decision — not
the design, which lives in the script's own header comment.

**STATUS: COMPLETE.** All three reports repaired and re-verified; a fresh group-wide inventory reports
zero schema-gap classes.

## Scope — 3 reports, one Task each, all in agent-core/instructions

The user's decisions of 2026-09-05 (Task #511's own English body):

| Task | Class | Decision |
|---:|---|---|
| #60 | `dispatches[].aborted: is not a recognized argument` | Drop the stray key, exactly as #507 dropped `round`/`aborted`/`verify` elsewhere. |
| #14 | `review.rounds[].by_severity: must be of type object` | Recount whatever invalid content is there as `major`. |
| #6 | `review.rounds[].by_severity.info: is not a recognized argument` | Fold the unrecognized `info` level into `major`. |

Principle behind the last two, stated once in Task #511's own English body: an unknown or structurally
broken severity is neither dropped nor zeroed — it becomes `major`. Under-reporting a review finding is
worse than over-reporting it.

## Method

1. Fresh iid list taken from `tooling/inventory-report-gaps.cjs --host http://localhost:8929 --project
   kekrop-lab/agent-core/instructions` (single-project run — the group-wide run below confirmed the
   three residual gaps are all in this one project, matching Task #511's own dispatch context) — never
   from the Task description. All three iids (`#60`, `#14`, `#6`) matched the three named classes
   exactly, one each; no fourth gap turned up.
2. Every target was re-classified LIVE, immediately before any write, against the exact class
   `tooling/repair-511-schema-gaps.cjs`'s own `TARGETS` table names, using
   `inventory-report-gaps.cjs`'s own exported `classifyReportAgainstSchema` — never a second,
   hand-rolled copy of that logic. All three verified clean on the dry run.
3. The repaired value was computed per target (see "Per-iid repair" below) and re-classified again
   BEFORE any write was attempted, confirming the fix actually resolves the gap (`ok:true`).
4. `--write` persists one report at a time, in table order, via this repository's own
   `tools/lib/report-persist.cjs` `persistReport` chokepoint (Task #486 decision 2 — the same
   validate/render/write path every official `report_*` MCP tool goes through), then re-fetches and
   re-classifies to confirm the note now reads back with no schema gap. No hard stop was needed — all
   three writes succeeded and re-verified clean on the first attempt.

Credentials: `architect.pat`, falling back to `agent.pat` — the identical resolution
`delete-unrepairable-reports.cjs`/`remine-report-fields.cjs`/`report-schema-normalize.cjs` already use;
Task #491's `coder.pat`-first widening was deliberately never repeated. This run resolved `architect.pat`.

## Per-iid repair

**Task #60 (note 5850) — dropped the stray `aborted` key.**

`dispatches[3]` (seq 4, `reviewer`/`rework`) carried `"aborted": "parked by user before any action;
re-dispatch reviewer verification on resume"` — a key the schema does not define at all. Removed
outright, nothing else on the entry touched.

**Task #14 (note 4711) — recounted both `by_severity: null` rounds as `major`.**

Both `review.rounds[]` entries carried `by_severity: null` (the schema requires an object, or absence —
never `null`). Neither round's own `threads` count had anywhere else to go once `by_severity` itself
carried nothing, so the round's own `threads` count became `major` in full:

| Round | `threads` | `by_severity` before | `by_severity` after |
|---:|---:|---|---|
| 1 | 2 | `null` | `{"blocker":0,"major":2,"minor":0}` |
| 2 | 0 | `null` | `{"blocker":0,"major":0,"minor":0}` |

**Task #6 (note 4635) — folded round 1's `info: 2` into `major`.**

`review.rounds[0].by_severity` carried `{"blocker":1,"major":0,"minor":1,"info":2}` — `info` is not a
level the schema recognizes. Folded into `major` and removed:

| Round | `by_severity` before | `by_severity` after |
|---:|---|---|
| 1 | `{"blocker":1,"major":0,"minor":1,"info":2}` | `{"blocker":1,"major":2,"minor":1}` |
| 2 | `{"blocker":0,"major":0,"minor":0}` (already valid, no `info`) | unchanged |

## Final confirmation — fresh `inventory-report-gaps.cjs` runs, 2026-09-05

Single-project run (`--project kekrop-lab/agent-core/instructions`) after the repair:
`schema_valid=404` out of `reports_found=404` — every report now schema-valid, and none of the three
named classes (or any other schema-gap class) appears in the output.

Group-wide run (`--group kekrop-lab`) after the repair, across all five adopted projects
(agent-core/instructions, dashboards/dashboard, dnd-helper/back/core, infra, kekrop-framework/back/core):
every project reports `schema_valid` equal to its own `reports_found` — zero schema-gap `TABLE` lines
anywhere in the run. Only the two unrelated, pre-existing classes remain, neither a schema gap and
neither in this Task's scope: `closed-task-no-report` (a Task closed with no report note at all — a
valid, already-accounted-for state) and, on agent-core only, `CLOSE_GATE class=dispatches[].tokens:
token-split-unmeasured count=3` (a close-gate completeness gap, a different bar entirely — see
`report-persist.cjs`'s own header, "TWO DELIBERATELY DIFFERENT BARS, NEVER CONFLATED").

## Done

* All three residual schema-gap reports (`#60`, `#14`, `#6`) repaired and re-verified.
* This document names each repaired report, its class, the exact before/after value, and its
  authorizing decision.
* The final inventory runs above confirm zero schema-gap classes remain, both single-project and
  group-wide.
* `tooling/repair-511-schema-gaps.cjs` is deleted in the very next commit — the run it existed to
  perform is finished, and nothing of the one-off repair channel survives on `master` (the same
  discipline #509/#504 already applied to their own one-off scripts).

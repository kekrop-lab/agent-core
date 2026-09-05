# Group-wide unrepairable-report deletion — this run's own numbers (Task #509)

Record of the one time `tooling/delete-unrepairable-reports.cjs` was run, with `--write`, against the
group-wide list of 26 `kekrop-task-report/1` notes the user decided cannot be repaired — the
`kekrop-task-park/1` answer on Task #503 (comment 23007, 2026-09-04): "удалить отчёт" for six schema/
close-gate classes. This document is the numbers, the per-project residual list, and the ONE genuine
finding this run surfaced mid-flight — not the design, which lives in the script's own header comment.

**STATUS: COMPLETE.** All 26 decided notes plus the one orphaned draft (see "The stop" and "Orphaned
draft" below) are deleted and verified. The run happened in two passes (8 deletions, a hard stop on
`#278`'s orphaned draft, a coordinator decision, then the remaining 18 — 17 targets plus the orphan) —
both passes and the decision in between are kept below rather than rewritten into a single narrative,
since the STOP itself is part of this Task's own record.

## Scope — 26 notes, not 25

Task #509's own English-body table undercounted the `dispatches[].started: is required but missing`
class by one (8, not 9): agent-core `#278` is a 9th occurrence, present in `repair-492.cjs`'s own
residual list from 2026-09-04 (`docs/dispatch-windows-token-split-repair-run.md`) but never re-tallied
into that table. Confirmed in-scope by the coordinator's 2026-09-05 follow-up: the decision was taken
BY CLASS, not by a fixed iid list. The combined `dispatches[].started` class (both sub-shapes together)
totals **13**, not the **12** the 2026-09-04 park-question first tallied — see "A second, smaller
undercount" below for that separate, one-off discrepancy.

| Class | Count | Where |
|---|---:|---|
| `dispatches[].started: is required but missing` | 9 | agent-core |
| `dispatches[].started: must be of type string` | 4 | agent-core 3, dnd-helper 1 |
| `code: finalized-field-missing` | 8 | agent-core 6, dashboard 2 |
| `mr: finalized-mr-null` | 3 | infra 2, kekrop-framework 1 |
| `qa: finalized-qa-null` | 1 | dnd-helper |
| `review: finalized-review-null` | 1 | kekrop-framework |
| **Total** | **26** | |

Of these, **13 were schema-valid before deletion** (the four close-gate classes: `code`/`mr`/`qa`/
`review`) — deleting them lowers the group's schema-valid count before `closed-task-no-report` absorbs
them, exactly as Decision №1 already declared valid (see Task #509's own description).

## A second, smaller undercount, found while writing this document

The 2026-09-04 park-question (comment 22810 on #503) tallied `dispatches[].started` at **12** (AC 11 +
DND 1). The fresh 2026-09-05 inventory this run verified against shows AC 9 (missing) + AC 3 + DND 1
(not-a-string) = **13** for the same combined class, one more than the 2026-09-04 tally — the same
`#278` unmasking accounts for the whole difference (12 -> 13 is exactly +1, the same +1 the table above
already states). No further discrepancy was found in any of the other five classes; every one of them
matched the 2026-09-04/2026-09-05 figures exactly (see the script's own `VERIFY OK` output, one line
per target, and `report-gap-inventory.json` from this Task's own fresh group run for the full iid
lists).

## Method

1. Fresh iid lists were taken from `tooling/inventory-report-gaps.cjs --host http://localhost:8929
   --group kekrop-lab` (read-only), never from Task #509's own description table.
2. Every one of the 26 targets was re-classified LIVE, immediately before any write, against the exact
   class `tooling/delete-unrepairable-reports.cjs`'s own `TARGETS` table names — using
   `inventory-report-gaps.cjs`'s own exported `classifyReportAgainstSchema`/`classifyAgainstCloseGate`,
   never a second, hand-rolled copy of that logic. All 26 verified clean on both the first dry run and
   a second dry run taken after fast-forwarding the branch onto a newer `origin/master`.
3. `--write` deletes one note at a time, in table order, and re-lists the Task's notes immediately
   after each delete to confirm no `kekrop-task-report/1`-tagged note remains — never a bare 2xx read as
   proof. A HARD STOP on the first mismatch (verify OR post-delete re-list) leaves every prior deletion
   already verified and does not touch anything further.

Credentials: `architect.pat`, falling back to `agent.pat` — the identical resolution
`remine-report-fields.cjs`/`report-schema-normalize.cjs` already use; Task #491's coder.pat-first
widening was deliberately never repeated. This run resolved `architect.pat`.

## The stop — agent-core #278 carries a SECOND, unexpected report-schema note

Deleting `#278`'s finalized report note (id `15748`, the one this run's own verify phase found and
classified) succeeded — but the post-delete re-list still found a `kekrop-task-report/1`-tagged note,
under a DIFFERENT id (`15721`). `report_get 278` (MCP) confirms it: an unfinalized DRAFT
(`"draft": true`), branch `task/278-tokenizer-backslash`, `mr: 308`, three `dispatches[]` entries with
`tokens: null` on every one — evidently an orphaned `report_open` note from an earlier, interrupted
dispatch cycle on this Task (`#278` is CLOSED, `kind::bug`, milestone `v2.0.0`, closed long before this
Issue's own line of work began), never visible to any tooling before now because `findReportNote`
always returns the newest schema-tagged note first, and the finalized one (now deleted) always
shadowed it.

**This note was never part of the closed decision list** — it carries no finalized content to classify
against any of the six named classes, and deleting it was not authorized by the original list. The
script's own post-delete verify caught this correctly and hard-stopped before touching it, exactly as
designed.

**The coordinator's decision (2026-09-05): delete it too.** The user's decision was "this Task's report
goes away", not "one specific note goes away"; leaving an unfinalized draft behind the deleted finalized
report would turn "no report" (a valid state, Decision №1) into a NEW, worse gap — a closed Task
carrying a dangling draft report nobody ever finalized. This is a direct consequence of the decision
already taken, not a new one. Recorded verbatim below, before deletion, per the same discipline as every
other target in this run — once the note is gone, this record is the only evidence it existed.

**Note 15721, agent-core #278 — full content, before deletion:**

* **Author:** `kekrop-architect` (id 3)
* **Created:** `2026-08-23T19:54:55.993Z`
* **Updated:** `2026-08-24T03:33:51.730Z`
* **Note id:** `15721` (`noteable_type: Issue`, `noteable_iid: 278`, `project_id: 3`)
* **Raw body** (verbatim):

  ~~~
  Execution report (draft, live-recorded at first dispatch).

  ```json
  {"schema": "kekrop-task-report/1", "draft": true, "task": 278, "issue": null, "branch": "task/278-tokenizer-backslash", "mr": 308, "route": ["impl", "review"], "dispatches": [{"seq": 1, "role": "devops", "kind": "initial", "model": "sonnet", "tokens": null}, {"seq": 2, "role": "devops", "kind": "initial", "model": "sonnet", "tokens": null}, {"seq": 3, "role": "reviewer", "kind": "initial", "model": "sonnet", "tokens": null}]}
  ```
  ~~~

Deleted by `tooling/delete-unrepairable-reports.cjs`'s own `ORPHAN_TARGETS` entry (verified by exact
note id, never `findReportNote`'s newest-match search — the very mechanism that hid this note) once this
record was committed.

## A wider finding, out of this Task's own scope (per the coordinator, 2026-09-05)

`findReportNote` (and, downstream, `inventory-report-gaps.cjs`) only ever sees the NEWEST
`kekrop-task-report/1`-tagged note on a Task — a second, older, shadowed note (like `#278`'s draft
above) is invisible to every existing tool and to the group inventory alike. This was discovered
exactly once, by exactly this mechanism (deleting a Task's newest report note and re-listing), and
nothing in this run swept the group looking for more. **Out of scope for #509 by the coordinator's own
instruction** — a separate Task covers it. Named here only as a fact this run surfaced, not as
something #509 measured or fixed group-wide.

**Successfully deleted and verified (8 of 26), all agent-core, all
`dispatches[].started: is required but missing`, all previously schema-invalid:**

| Task | Note id (deleted) | Decision |
|---:|---:|---|
| #228 | 14198 | #503 comment 23007 (2026-09-04 park answer) — class authorized for deletion, routed to #509 |
| #254 | 14827 | same |
| #255 | 14918 | same |
| #257 | 14807 | same |
| #259 | 15294 | same |
| #267 | 14961 | same |
| #274 | 15574 | same |
| #276 | 15649 | same |

**`#278`'s finalized report was correctly deleted first (note `15748`); its orphaned draft (`15721`,
recorded verbatim above) was deleted in the second pass below, once the coordinator's decision made it
in-scope.**

**Second pass — the remaining 17 targets plus the orphan, deleted and verified 2026-09-05, after the
coordinator's decision on `#278`'s orphaned draft:**

| Task | Note id (deleted) | Class | Decision |
|---:|---:|---|---|
| agent-core #278 (orphan) | 15721 | draft report, not a schema/close-gate class | coordinator, 2026-09-05 — see "The stop" above |
| agent-core #81 | 6926 | `dispatches[].started: must be of type string` | #503 comment 23007 |
| agent-core #82 | 6935 | same | same |
| agent-core #83 | 6930 | same | same |
| dnd-helper #57 | 13576 | same | same |
| agent-core #24 | 4971 | `code: finalized-field-missing` | same |
| agent-core #32 | 5262 | same | same |
| agent-core #34 | 6085 | same | same |
| agent-core #316 | 16847 | same | same |
| agent-core #318 | 16880 | same | same |
| agent-core #319 | 16951 | same | same |
| dashboard #75 | 19987 | same | same |
| dashboard #87 | 21640 | same | same |
| infra #3 | 9044 | `mr: finalized-mr-null` | same |
| infra #10 | 9106 | same | same |
| kekrop-framework #231 | 8645 | same | same |
| dnd-helper #15 | 13961 | `qa: finalized-qa-null` | same |
| kekrop-framework #211 | 4061 | `review: finalized-review-null` | same |

Every one of the 17 re-verified clean against its expected class immediately before its own delete (the
same live-reclassify-then-delete-then-relist discipline as the first pass); no second anomaly of
`#278`'s shape turned up anywhere in this pass.

## Final confirmation — fresh `inventory-report-gaps.cjs --group` run, 2026-09-05

All six decided classes are at **zero**, group-wide (no `TABLE`/`CLOSE_GATE` line for any of them in
the fresh run's own output — absence, not a printed `count=0`, is this tool's own "nothing left" signal):

| Class | Before | After |
|---|---:|---:|
| `dispatches[].started: is required but missing` | 9 | **0** |
| `dispatches[].started: must be of type string` | 4 | **0** |
| `code: finalized-field-missing` | 8 | **0** |
| `mr: finalized-mr-null` | 3 | **0** |
| `qa: finalized-qa-null` | 1 | **0** |
| `review: finalized-review-null` | 1 | **0** |

**`closed-task-no-report`, per project — up by exactly 26, the decided deletions (the orphan draft was
never separately counted, since it was always shadowed by its Task's own finalized note):**

| Project | Before | After |
|---|---:|---:|
| infra | 1 | 3 |
| dashboard | 1 | 3 |
| agent-core | 7 | 25 |
| dnd-helper | 0 | 2 |
| kekrop-framework | 113 | 115 |
| **Total** | **122** | **148** |

**Schema-valid count — the 13 previously-valid reports this run deleted, named:** agent-core `#24, #32,
#34, #316, #318, #319`; dashboard `#75, #87`; infra `#3, #10`; kekrop-framework `#231, #211`;
dnd-helper `#15`. Group-wide schema-valid dropped from **648 to 636** (raw totals; both figures also
carry unrelated concurrent tracker activity from other Tasks running in parallel during this run — the
same "the population grows while this measures it" caveat `docs/group-report-final-residual.md` and
`docs/dispatch-windows-token-split-repair-run.md` already recorded for this project — so the raw -12
is not exactly -13; this run's OWN accountable effect is precisely -13, the 13 reports named above).

**Untouched residual, out of #509's scope, still visible in the final run** — three unrelated,
pre-existing gaps on agent-core, none of them any of the six decided classes: `dispatches[].aborted`
(1, `#60` — the genuine, decision-less occurrence #507's rework deliberately left alone) and
`review.rounds[].by_severity`/`by_severity.info` (1 each, `#14`/`#6`) — none authorized for deletion or
repair by any decision this Task carries.

## Done

* All 26 decided notes, plus the one orphaned draft, deleted and verified (27 notes total).
* This document names every deleted iid with its class (or, for the orphan, the reason) and its
  authorizing decision, and records the orphaned draft's full content before it was deleted.
* The final inventory run above confirms the six classes at zero and states the `closed-task-no-report`
  and schema-valid movement plainly.
* `tooling/delete-unrepairable-reports.cjs` is deleted in the very next commit — the run it existed to
  perform is finished, and nothing of the one-off deletion channel survives on `master` (the same
  discipline #504 already checked and closed for the earlier one-off overrides in this line).

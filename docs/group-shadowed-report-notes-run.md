# Group-wide report-gap inventory plus the shadowed-note blind spot (Task #510, Stage 1)

Read-only measurement only, per Task #510's own scope. Not one write was made against any project, at
any point, by either run below. Two runs, against the live instance at the time of this Task:

1. `node tooling/inventory-report-gaps.cjs --host http://localhost:8929 --group kekrop-lab` — the
   ordinary, already-existing group-wide sweep (current state, post-#509's deletions — these numbers are
   NOT reused from any earlier run).
2. `node tooling/measure-shadowed-report-notes.cjs --host http://localhost:8929 --group kekrop-lab` — a
   new, read-only, no-write-path-at-all tool this Task adds and keeps (Stage 2 will need it again),
   answering the one question the tool above cannot: does any Task carry MORE than one
   `kekrop-task-report/1`-shaped note? Built directly on `tooling/mcp-gitlab/gitlab.cjs`'s own client and
   on the SAME `extractReport()` function `findReportNote` itself calls — never a second, hand-rolled
   schema detector.

## 1. Combined table — problem, count

Every row except the last one is exactly what `inventory-report-gaps.cjs` already reports today, computed
(as it always has been) by reading only the FIRST note per Task that its own candidate filter accepts.
**The last row is the class that filter is blind to — see §2 for what that means for every row above it.**

| # | Problem | Group total | `kekrop-lab/infra` | `dashboards/dashboard` | `agent-core/instructions` | `dnd-helper/back/core` | `kekrop-framework/back/core` |
|---|---|---|---|---|---|---|---|
| 1 | Tasks seen (Task-type work items, `state=all`) | 797 | 17 | 72 | 429 | 55 | 224 |
| 2 | Closed Tasks seen | 788 | 17 | 68 | 428 | 51 | 224 |
| 3 | Reports found (one candidate note per Task) | 640 | 14 | 65 | 403 | 49 | 109 |
| 4 | Schema-valid | 637 | 14 | 65 | 400 | 49 | 109 |
| 5 | Schema-gap (schema-invalid candidate) | 3 | 0 | 0 | 3 | 0 | 0 |
| 6 | Close-gate refusal (schema-valid, but `item_close`'s own gate would still refuse) | 0 | 0 | 0 | 0 | 0 | 0 |
| 7 | Schema-valid but implausible (Task #487's own pattern) | 0 | 0 | 0 | 0 | 0 | 0 |
| 8 | `closed-task-no-report` (closed, no candidate note at all) | 148 | 3 | 3 | 25 | 2 | 115 |
| 9 | `legacy-no-fence` (markers present, no parseable fence) | 0 | 0 | 0 | 0 | 0 | 0 |
| 10 | `discovery-error` (≥2 candidate notes, already ambiguous today) | 0 | 0 | 0 | 0 | 0 | 0 |
| 11 | **Shadowed-note Tasks — carries MORE THAN ONE `kekrop-task-report/1`-shaped note, of any draft/final state (the class rows 1-10 cannot see at all)** | **24** | 0 | 0 | 0 | 8 | 16 |

Row 3's own schema-gap classes (row 5, all three on `agent-core/instructions`, one Task each):
`dispatches[].aborted: is not a recognized argument`, `review.rounds[].by_severity: must be of type object`,
`review.rounds[].by_severity.info: is not a recognized argument`.

Checks: row 2 − row 3 = 148 = row 8, on every single project (3, 3, 25, 2, 115) — every closed Task
without a report is accounted for and nothing is double-counted. Row 3 = row 4 + row 5 (640 = 637 + 3).

## 2. The shadowed-note row, in full — what it means for rows 1-10 above

**Every one of rows 3-10 above was computed by reading only the FIRST (in practice: the only) note a raw
regex filter accepts — a literal `"schema":"kekrop-task-report/1"` AND a literal `"draft":false` in the
SAME note's body.** `measure-shadowed-report-notes.cjs` re-examines every Task's FULL note history with
`extractReport()` (parses every fenced block, accepts the first one whose parsed JSON carries the report
schema, regardless of its own `draft` value) — the identical function `findReportNote` itself calls. A
Task carrying more than one such note is genuinely ambiguous to every current reader, because none of
them checks for a second match at all.

**All 24 shadowed Tasks found are the SAME shape Task #278 was (the one that surfaced this Task in the
first place): exactly one finalized note (`draft:false`) plus one orphaned draft (`draft:true`) left by an
interrupted `report_open`.** Per-Task detail (note id / draft / created):

| Project | Task | draft note (id, created) | final note (id, created) |
|---|---|---|---|
| `dnd-helper/back/core` | #34 | 12385, 2026-08-20T09:03 | 12767, 2026-08-20T13:31 |
| `dnd-helper/back/core` | #49 | 13276, 2026-08-21T04:11 | 13367, 2026-08-21T04:35 |
| `dnd-helper/back/core` | #50 | 13374, 2026-08-21T04:36 | 13426, 2026-08-21T04:55 |
| `dnd-helper/back/core` | #51 | 13428, 2026-08-21T04:56 | 13462, 2026-08-21T05:06 |
| `dnd-helper/back/core` | #52 | 13277, 2026-08-21T04:11 | 13370, 2026-08-21T04:35 |
| `dnd-helper/back/core` | #54 | 13278, 2026-08-21T04:11 | 13372, 2026-08-21T04:35 |
| `dnd-helper/back/core` | #55 | 13375, 2026-08-21T04:42 | 13410, 2026-08-21T04:51 |
| `dnd-helper/back/core` | #56 | 13514, 2026-08-21T05:53 | 13521, 2026-08-21T06:01 |
| `kekrop-framework/back/core` | #157 | 1921, 2026-07-24T11:09 | 1927, 2026-07-24T11:41 |
| `kekrop-framework/back/core` | #238 | 9588, 2026-08-16T12:06 | 9636, 2026-08-16T13:03 |
| `kekrop-framework/back/core` | #241 | 9839, 2026-08-16T17:05 | 9853, 2026-08-16T17:12 |
| `kekrop-framework/back/core` | #242 | 9855, 2026-08-16T17:14 | 9946, 2026-08-16T18:01 |
| `kekrop-framework/back/core` | #243 | 9950, 2026-08-16T18:02 | 10045, 2026-08-16T18:54 |
| `kekrop-framework/back/core` | #244 | 10048, 2026-08-16T18:55 | 10458, 2026-08-17T11:53 |
| `kekrop-framework/back/core` | #246 | 9955, 2026-08-16T18:10 | 10466, 2026-08-17T11:57 |
| `kekrop-framework/back/core` | #247 | 9858, 2026-08-16T17:14 | 9900, 2026-08-16T17:38 |
| `kekrop-framework/back/core` | #248 | 10477, 2026-08-17T11:59 | 10543, 2026-08-17T12:52 |
| `kekrop-framework/back/core` | #253 | 9922, 2026-08-16T17:45 | 9932, 2026-08-16T17:54 |
| `kekrop-framework/back/core` | #262 | 11031, 2026-08-18T13:28 | 11510, 2026-08-19T05:03 |
| `kekrop-framework/back/core` | #266 | 11991, 2026-08-19T16:01 | 12042, 2026-08-19T18:07 |
| `kekrop-framework/back/core` | #277 | 11909, 2026-08-19T14:11 | 11985, 2026-08-19T16:00 |
| `kekrop-framework/back/core` | #278 | 11910, 2026-08-19T14:11 | 11965, 2026-08-19T15:35 |
| `kekrop-framework/back/core` | #280 | 12056, 2026-08-19T18:08 | 12082, 2026-08-19T18:32 |
| `kekrop-framework/back/core` | #281 | 12057, 2026-08-19T18:08 | 12097, 2026-08-19T18:40 |

Full JSON detail (every note id/draft/created, plus per-project totals) is this run's own `--out` file,
not reproduced a second time here.

## 3. Does any shadowed note change an existing count? — No. Zero Tasks would flip.

**Zero.** For all 24 shadowed Tasks, the ordinary inventory's own candidate filter (`"schema":...` AND a
literal `"draft":false`) already, correctly, finds exactly the ONE finalized note and classifies it exactly
as it would if the orphaned draft did not exist at all — the draft never satisfies that filter, so it was
always silently skipped, never silently and WRONGLY chosen. None of rows 3-10 in §1's table would read any
differently with the shadow removed. `measure-shadowed-report-notes.cjs`'s own cross-check
(`closedAllDraftsCount`) — the one shape that COULD flip a verdict (a Task whose shadowed notes are ALL
drafts, so the ordinary filter finds nothing and a closed Task mis-reads as `closed-task-no-report`) —
found **zero** such Tasks in this run.

**One caveat, named rather than left implicit:** `findReportNote` (the live MCP tool, as opposed to the
ordinary inventory's own regex filter) searches newest-first and would ALSO happen to return the correct
finalized note for all 24 of these Tasks today — because in every single one, the orphaned draft is
chronologically OLDER than the final report (an interrupted `report_open`, followed later by a fresh
`report_open` → `report_finalize` pair). That is a fact about today's 24 occurrences, not a guarantee: the
underlying defect Task #510 exists to name — `findReportNote` never checks whether a second match exists at
all — is still real regardless of this run's own zero-impact outcome, and nothing prevents a future
occurrence where the ordering differs.

## 4. Adjacent finding, out of this Task's own scope — named, not measured further

While cross-checking `measure-shadowed-report-notes.cjs`'s own `tasksWithAnyReportNote` totals against the
ordinary inventory's `reportsFound` (646 vs. 640, a 6-Task gap), 5 of those 6 turned out to be a DIFFERENT,
older defect, never a second shadowed-note case: **`agent-core/instructions` #76, `kekrop-framework/back/core`
#165, #186, #187, #188** each carry exactly ONE report-shaped note (never two — not a shadow) whose parsed
JSON carries no `draft` key at all — a legacy report predating that field entirely (#76 is independently
confirmed as a pre-workflow, Architect-executed Task from 2026-08-07, its own description in the old,
pre-`kekrop-depends-on` prose format). The ordinary inventory's literal `"draft":false` filter finds nothing
on these, so all 5 currently read as `closed-task-no-report` even though a real, single, finalized-looking
report note exists. This is a distinct class from the one this Task was asked to measure (a SINGLE note,
never a second one, so `measure-shadowed-report-notes.cjs`'s own `shadowed` list correctly does not carry
it) and was not investigated further, expanded into its own count, or fixed — named here only so it is not
silently dropped. The 6th Task of the 6 is `agent-core/instructions` #510 itself — this Task's own
in-progress draft report, open, not yet finalized, not a defect of any kind.

## 5. What Stage 2 still has to decide (not this Task's call)

Per Task #510's own scope: whether `findReportNote` should refuse outright on a genuine duplicate rather
than silently picking one, and whether the 24 orphaned drafts found here should be deleted (the same
one-off-script question #509 already answered once for a different class). Neither is decided or acted on
here. `tooling/measure-shadowed-report-notes.cjs` is kept, unchanged in shape, for that decision to be
re-run against by whichever Task takes it up.

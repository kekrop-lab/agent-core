# Time tracking — what GitLab's own `timeSpent` means here

Moved verbatim out of `.claude/project_params.md` §11 (Task #709), which keeps the one-line definition.
Read this page before changing the timelog writers (`handoff_signal`, `report_finalize`'s close-time
backfill, `time_tracking_*`) or reading a Task's `timeSpent` figure.

Not a `workflow.md`-mapped section — a project-side definition, not vendored process. Recorded so a
reader looking at this project's own `timeSpent`/timelog figures on a Task (`glab`/the GitLab UI, or
`report_get`'s own mined `timing`) finds the definition where they meet the number, not only in
`docs/task-report.md`'s own `dispatches[]` entry documentation or in `tooling/mcp-gitlab/`'s source.

Not a `workflow.md`-mapped section — a project-side definition, not vendored process. Recorded here so a
reader looking at this project's own `timeSpent`/timelog figures on a Task (`glab`/the GitLab UI, or
`report_get`'s own mined `timing`) finds the definition where they meet the number, not only in
`docs/task-report.md`'s own `dispatches[]` entry documentation or in `tooling/mcp-gitlab/`'s source.

* **The figure is wall clock, never execution time.** Every second GitLab's own time tracking records for
  a Task on this project comes from one or more `dispatches[]` window spans — a role's own `started` to
  its `ended` (the moment of its handoff, or, for the one exception below, the moment the Task was
  closed). That span is measured start-to-finish: **queue time and any parked interval
  (`status::awaiting-answer`) are included**, never subtracted out. A round that sat queued for an hour
  before a sub-session actually started working reads as an hour of "time spent" the same as an hour of
  genuine work — this is a measurement of elapsed wall clock, not of effort, and the two can differ by a
  lot on a real Task here.
* **Who writes it, and under which identity.** Ordinarily, the executing role's own `handoff_signal` call
  writes the timelog for its own window(s), under that role's own GitLab identity (§7's "Agent
  identities") — every `add_spent_time` POST is attributed to whichever PAT actually made the call. **One
  confirmed, deliberate exception:** a role whose LAST dispatch on a Task died, with no later round ever
  opened to backfill it, is caught at Task close instead — `report_finalize`'s own close-time backfill
  writes that window under the ARCHITECT's own identity (the calling MCP process's own PAT — this tool is
  Architect-only, so no other identity is ever involved), because GitLab attributes a timelog to the
  authenticated caller and no other identity is available to make that call at close time. The real
  executing role is never lost — it stays on the `dispatches[]` entry itself and is restated, in plain
  words, in that one timelog's own `summary` — but GitLab's own per-person time breakdown is wrong for
  that one entry as a direct, accepted consequence: the Task's TOTAL `timeSpent` becomes correct at the
  cost of one mislabeled contributor line. This trade is stated here rather than hidden.
* **The Architect's own time is the one named, accepted gap.** No tool on this project writes a timelog
  for the Architect's own working time, and none is derived from status-transition wall clock as a stand-in
  for it — that gap is tracked on this project's own parent Issue for this Task family, not invented a
  number here.
* **Idempotency, so re-closing (or a retried close) never double-counts.** Every window this project ever
  logs — by its own role's signal or by the close-time backfill above — carries a `timeLogged` marker
  (`docs/task-report.md`'s own documentation of the two-phase `timeLoggedPending`/`timeLogged` lock) the
  instant its `add_spent_time` POST is known to have landed. A Task whose every window is already marked
  makes no further spend call at all, at any later close attempt.

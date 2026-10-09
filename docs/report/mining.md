### REP-MINE-1 — report_finalize mines the six GitLab-side fields itself on every call
- **kind:** req

`route`, `timing`, `review`, `qa`, `pipelines` and `code` are computed by `report_finalize` from `resource_label_events`, MR discussions, the pipelines API and a branch-diff compare (`tools/lib/report-mining.cjs`).
A caller never supplies them as computed arguments, and there is no code path that finalizes without mining.
A consumer that has not vendored the `tooling` layer computes them by hand.

### REP-MINE-2 — Mining moved inside report_finalize because validating a caller's value could not tell a measured one from a remembered one
- **kind:** info
- **depends:** REP-DISP-3

The earlier principle was "validate, never compute".
It held only while "outside the tool" meant a verifiable process; in practice it meant an agent's memory of the Task, and a misremembered report and a measured one validated identically because the check asked only whether the value was shaped like a mined field.
The tool is now the sole source of the value, the same way it is for `started` and `ended` (REP-DISP-3).

### REP-MINE-3 — report_finalize refuses a missing or empty mined-fields answer and honours only the declared authored sub-fields
- **kind:** req

The mined-fields object is required: an omitted one and an empty `{}` are refused the same way, and the old `"none"` sentinel is refused too, since `timing` is minable for every Task.
Only the sub-fields declared in `AUTHORED_SUBFIELDS` (`review.cap`, `qa.cap`, `code.tests_added`) are taken from the caller; every other caller value is validated and then discarded.
An omitted or empty answer is never read as "nothing to report".

### REP-MINE-4 — report_finalize refuses a mined value that is prose where the schema declares a structure
- **kind:** req

It validates each mined value's shape generically against the shipped schema (`validateMinedFields` in `tools/lib/report-schema.cjs` reads each field's sub-schema from the loaded file).
A violation is refused naming the field path, what was found and what was expected.
It never repairs or coerces what it is given.

### REP-MINE-5 — Review and QA threads are mined through severity thread tags
- **kind:** req

The mined tag shapes are the canonical `[Severity: Blocker | Critical | Major | Minor]` and the bare `[Blocker]`, `[Critical]`, `[Major]`, `[Minor]`, either optionally carrying a `[bug]` prefix for QA.
The level word is matched case-insensitively.
Which form a project's roles emit is declared in that project's Reviewer and QA `project_patterns.md`.
`by_severity` counts come from these tags.

### REP-MINE-6 — Threads are bucketed into one review or QA round per dispatch window
- **kind:** req

Thread creation timestamps are matched against the reviewer or QA windows already recorded in `dispatches`; one round per window, never a total.
A window marked `finalizeUpperBound: true` was never worked and produces no round; a window `autoClosed: true` without it is a real round and does produce one.
A role never dispatched mines `review` or `qa` as `null` ("does not apply"); a dispatched role with no threads mines `rounds: []`.
`review.cap` and `qa.cap` are the project's configured rework cap and are not mined.

### REP-MINE-7 — pipelines is one record per run with a closed kind
- **kind:** req

Each record is `{id, kind, status, seconds}`; nothing is pre-aggregated into counts or totals.
`kind` is `"mr"` when GitLab's pipeline `source` is `merge_request_event` and `"branch"` for every other source.

### REP-MINE-8 — code counts are mined from the Task branch diff against its merge-base with the default branch
- **kind:** req

`commits`, `loc_added`, `loc_removed` and `modules` are computed mechanically: added and removed unified-diff line counts, and the top-level path segment of each changed file.
An unreadable diff (for example a bogus branch value) is refused with `code-diff-unreadable`, never recorded as a false zero.

### REP-MINE-9 — code.tests_added is never mined, is required at finalize, and is derived from the project's declared counting rule
- **kind:** req

An absent `code.tests_added` is refused (`code-tests-added-required`); the caller counts the test methods the diff adds, or passes `0` when the project has none.
When the project declares `testsAdded` in its config (`{"fixed": <n>}` or a `{pattern, paths}` regex pair counted over the MR's added diff lines), `report_finalize` derives the value itself and it overrides the caller's.
The declaration for this repository is `{"fixed": 0}`.

### REP-MINE-10 — The authored sub-fields are a declared map, not a special case in handler code
- **kind:** info
- **depends:** REP-CORR-3

No portable, mechanical definition of "test method" exists across every stack, so mining it would replace one guessed fact with another.
Decision: `AUTHORED_SUBFIELDS` (`{review: [cap], qa: [cap], code: [tests_added]}`) with a generic `applyAuthoredSubfields` replaced a bespoke `withCap()` helper; a new carve-out is one line in the map.
Requiring the value removes the ambiguous "nobody counted" state.
This is deliberately distinct from `CARRY_FORWARD_MERGE_KEYS`, which protects `tests_added` on the post-finalize correction path (REP-CORR-3).

### REP-MINE-11 — timing is mined from the Task's label events, with the closing instant stamped by the tool
- **kind:** req

A fully elapsed status segment (a label add paired with a later remove) contributes its measured span to `stage_seconds`; `awaiting_answer` carries parks and seconds.
`timing.closed` is the Task's `closed_at` when it is already closed, otherwise `report_finalize`'s own clock.
The same instant ends the Task's still-open status segment, so the final stage has a real, possibly slightly early, `stage_seconds` figure.
`timing.closed` is therefore populated on every report a current `report_finalize` produces.

### REP-MINE-12 — The closing instant is an approximation because finalize runs before the Task is closed
- **kind:** info

`report_finalize` normally runs before `item_close`, so the true closing instant does not yet exist; the tool's clock is the closest fact, off by the few seconds between the two steps.
Withholding it from the open segment while using it for `timing.closed` would have been an inconsistent half-measure, so one `closedAt` parameter of `mineTiming` closes both.
`mineTiming` stays callable without it, leaving both fields absent as before.

### REP-MINE-13 — A mined number that comes back empty is written as zero, never null
- **kind:** req
- **depends:** REP-TOKEN-1

Zero review rounds means `rounds: []` or `0` counts; `null` there is refused by `report_finalize`'s schema validation, naming the field path.
Only the token-split fields of `dispatches[]` stay nullable, because "unmeasured" and "measured zero" are different facts there (REP-TOKEN-1); no mined field has that carve-out.

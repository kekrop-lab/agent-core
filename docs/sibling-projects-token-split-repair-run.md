# Sibling-project token-split repair — measurement and plan (Task #546)

Record of the measurement performed for Task #546 (Issue #537, suggestions 5 and 6) against the four
projects outside this one: `kekrop-lab/kekrop-framework/back/core`, `kekrop-lab/dashboards/dashboard`,
`kekrop-lab/dnd-helper/back/core`, `kekrop-lab/infra`. Every read below (GitLab and local transcript)
was performed from this project's own Coder worktree, credentials `architect.pat` falling back to
`agent.pat` (the existing maintenance-script family's own rule — `tooling/report-completeness-oracle.cjs`'s
own header, `tooling/apply-measured-token-splits.cjs`'s own header), under the maintainer's explicit,
Issue-#537-scoped exception to `workflow.md` §7's cross-project boundary (quoted on Task #546's own
description). **Nothing was written to any of the four projects' trackers.** `tooling/apply-measured-
token-splits.cjs` is Classified `architect-only` and was never invoked past its own exported pure
functions (`buildWindowsFileObject`, `mergeWindowedContribution`, `finalizeWindowedMap`,
`resolveAllTargets`) plus `mine-dispatch-tokens.cjs` as a read-only subprocess — the identical
reproduction discipline `docs/residual-token-split-repair-run.md` (Task #545) already established for
this project's own residual, applied here to four more. The After section, and every actual write, is
the Architect's own act.

## 1 — Measured with the oracle, per project (`tooling/report-completeness-oracle.cjs`)

| Project | tasks w/ finalized report | `entry-complete` | `entry-unmeasured-no-reason` | `entry-legacy-scalar-no-split` | `report-mixed` | `report-fully-unmeasured` |
|---|---:|---:|---:|---:|---:|---:|
| `kekrop-framework/back/core` | 113 | 452 | **39** | **23** | 15 | 4 |
| `dashboards/dashboard` | 65 | 193 | **7** | **14** | 6 | 5 |
| `dnd-helper/back/core` | 49 | 123 | 0 | 0 | 0 | 0 |
| `infra` | 14 | 58 | 0 | 0 | 0 | 0 |

**The two reported-zero projects are CONFIRMED zero by the oracle, not merely re-asserted.**
`dnd-helper/back/core` and `infra` both come back `RECONCILE ... fully_unmeasured=0 mixed=0
incomplete_population=0` — every dispatch entry on both projects is `entry-complete`. The 26-fold
under-report Issue #537 measured on THIS project (the old inventory's per-report `every()` collapse)
does not reproduce here because there is nothing for it to hide: both projects' own dispatch population
is genuinely, fully measured.

**Independently reproduced, not resting on one identity's own read.** The Architect re-ran
`report-completeness-oracle.cjs` against all four projects separately, with `architect.pat` — the
credential this Coder session also used, but a genuinely separate process run, at a separate time, and
the one credential the Reviewer itself does not hold. Every figure matched exactly: `kekrop-framework/
back/core` 39 `entry-unmeasured-no-reason` + 23 `entry-legacy-scalar-no-split`; `dashboards/dashboard`
7 + 14; `dnd-helper/back/core` 123 entries all `entry-complete`, `incomplete_population=0`; `infra` 58
all `entry-complete`, `incomplete_population=0`. The "confirmed zero" claims for the two reported-zero
projects are therefore independently reproduced, not merely read once and trusted.

**39 + 23 = 62 for `kekrop-framework/back/core`, 7 + 14 = 21 for `dashboards/dashboard` — exactly the two
totals Task #546's own description names**, confirming the description's "62" and "21" each silently
conflated two distinct oracle classes (truly-null entries and legacy-scalar-only entries) into one
figure, the same conflation Issue #537 already named as the dashboard inventory's own defect, one level
up.

**Location of the 37 legacy-scalar entries: 23 in `kekrop-framework/back/core`, 14 in
`dashboards/dashboard`, 0 in `dnd-helper/back/core` or `infra`. 23 + 14 = 37 exactly.**

## 2 — Per-Task breakdown (from the oracle's own per-entry classification)

### `kekrop-framework/back/core` — 15 `report-mixed` + 4 `report-fully-unmeasured`

| Task | closed_at | unmeasured seq(s) (no reason) | legacy-scalar seq(s) |
|---:|---|---|---|
| 295 | 2026-08-30 | 6, 7 | — |
| 278 | 2026-08-19 | 7 | — |
| 273 | 2026-08-19 | 3, 4 | — |
| 265 | 2026-08-19 | 2 | — |
| 264 | 2026-08-19 | 7 | — |
| 263 | 2026-08-19 | 5, 6 | — |
| 259 | 2026-08-18 | 4 | — |
| 251 | 2026-08-17 | 3, 5, 7, 8 | — |
| 249 | 2026-08-17 | 6, 7 | — |
| 248 | 2026-08-17 | 3, 4, 5, 6 | — |
| 246 | 2026-08-17 | 3, 4, 6, 7, 8, 9 | — |
| 245 | 2026-08-17 | 3, 5, 6, 7 | — |
| 243 | 2026-08-16 | 3, 4 | — |
| 242 | 2026-08-16 | 2, 4, 5, 6, 7 | — |
| 233 | 2026-08-13 | 3 | — |
| 188 | 2026-07-27 | — | 1, 2 |
| 187 | 2026-07-27 | — | 1, 2, 3, 4, 5 |
| 186 | 2026-07-27 | 1 | 2, 3, 4, 5, 6, 7 |
| 165 | 2026-07-25 | — | 1–10 |

39 unmeasured-no-reason seqs, 23 legacy-scalar seqs — tallies exactly against the oracle's own totals.

### `dashboards/dashboard` — 6 `report-mixed` + 5 `report-fully-unmeasured`

| Task | closed_at | unmeasured seq(s) (no reason) | legacy-scalar seq(s) |
|---:|---|---|---|
| 74 | 2026-09-02 | 2 | — |
| 50 | 2026-08-21 | 1 | — |
| 40 | 2026-08-21 | 2 | — |
| 36 | 2026-08-21 | 2 | — |
| 22 | 2026-08-20 | 4 | — |
| 20 | 2026-08-20 | 5 | — |
| 7 | 2026-08-06 | — | 1 |
| 6 | 2026-08-06 | 4 | 1, 2, 3, 5 |
| 4 | 2026-08-06 | — | 1 |
| 3 | 2026-08-06 | — | 1, 2 |
| 2 | 2026-08-06 | — | 1–6 |

7 unmeasured-no-reason seqs, 14 legacy-scalar seqs — tallies exactly against the oracle's own totals.

## 3 — Recovery attempt: re-mine with the SAME windowed logic Task #545 used

Reproduced directly against local Claude Code transcripts, using `apply-measured-token-splits.cjs`'s
own exported pure functions (`buildWindowsFileObject`, `mergeWindowedContribution`,
`finalizeWindowedMap`, `resolveAllTargets`) plus `mine-dispatch-tokens.cjs --all --windows-file` as a
subprocess — never the restricted CLI's own network/write path. Local transcript directories used (both
candidates the user named for `kekrop-framework`, verified rather than assumed — see below):

* `kekrop-framework/back/core`: `~/.claude/projects/C--dev-Java-framework-kekrop-framework/` (cwd
  `C:\dev\Java-framework\kekrop-framework`, 306 session files, earliest genuine `"timestamp"`
  **2026-08-08T17:42:40.783Z**) **and** `~/.claude/projects/C--dev-kekrop-framework-back/` (cwd
  `C:\dev\kekrop-framework-back` — the project moved directories at some point; both hold real sessions
  for this same GitLab project and were scanned together, 15 files, earliest **2026-08-30T18:20:17Z**).
* `dashboards/dashboard`: `~/.claude/projects/C--dev-dashboard/` (cwd `C:\dev\dashboard`, 251 files,
  earliest genuine `"timestamp"` **2026-08-08T17:47:55.544Z**).
* `dnd-helper/back/core` / `infra`: not scanned — the oracle already confirmed zero unmeasured entries
  on both, so there is nothing to re-mine.

### `kekrop-framework/back/core` — 19 targets, all 39 unmeasured + all 23 legacy-scalar seqs checked

`node repro-mine.cjs ... --target 233 242 243 245 246 248 249 251 259 263 264 265 273 278 295`
(the 15 report-mixed Tasks, all closed after the earliest local transcript):

**Scanned 40 sessions; 64 attributed (task,seq) windows found; 39 unattributed candidate transcripts.**

* **1 RECOVERABLE**: **Task #251 seq7** — `unattributed-time-match`, session
  `991acb09-5972-4367-b510-97699c68255f`, agentId `a8ace8ee102e05df2`, **tokens=3,977,708**.
* **37 stay UNRESOLVED** — no attributed window, no unattributed candidate anywhere in either
  transcript directory: #233 seq3; #242 seq2,4,5,6,7; #243 seq3,4; #245 seq3,5,6,7; #246
  seq3,4,6,7,8,9; #248 seq3,4,5,6; #249 seq6,7; #251 seq3,5,8; #259 seq4; #263 seq5,6; #264 seq7; #265
  seq2; #273 seq3,4; #278 seq7; **#295 seq6,7**. (1 + 37 = 38; #186 seq1, below, is the 39th.)

`node repro-mine.cjs ... --target 165 --target 186 --target 187 --target 188`
(the 4 report-fully-unmeasured Tasks, all closed **2026-07-24 to 2026-07-27, before this machine's
earliest surviving transcript of either kind, 2026-08-08**): **Scanned 40 sessions; 0 attributed
windows; 39 unattributed candidates — every one of #165's 10, #186's 7 (1 unmeasured-no-reason + 6
legacy-scalar), #187's 5 (legacy-scalar), #188's 2 (legacy-scalar) resolves `unresolved`.** This is not
merely consistent with the closed-before-earliest-transcript deduction — it is the SAME tool
independently confirming it: with literally no local session predating 2026-08-08, no window and no
unattributed candidate can ever exist for a dispatch that ran in July.

**Total for `kekrop-framework/back/core`: 1 recovered, 38 unrecoverable — 39 unmeasured-no-reason
entries accounted for exactly.** All 23 legacy-scalar entries are unrecoverable by the identical
evidentiary fact (pre-dates the earliest local transcript).

### `dashboards/dashboard` — 11 targets, all 7 unmeasured + all 14 legacy-scalar seqs checked

`node repro-mine.cjs ... --target 20 22 36 40 50 74` (closed 2026-08-20 to 2026-09-02, after the
earliest local transcript): **Scanned 46 sessions; 17 attributed windows; 21 unattributed candidates.**

* **1 RECOVERABLE**: **Task #50 seq1** — `unattributed-time-match`, session
  `6e668d00-de63-4792-90a3-33fc3a9412e6`, agentId `a6e44f3c21f8c335f`, **tokens=243,892**.
* **5 stay UNRESOLVED**: #20 seq5; #22 seq4; #36 seq2; #40 seq2; #74 seq2.

`node repro-mine.cjs ... --target 2 3 4 6 7` (closed 2026-08-06, before the earliest local transcript
2026-08-08T17:47:55Z): **Scanned 46 sessions; 0 attributed windows; 21 unattributed candidates — every
one of #2's 6, #3's 2, #4's 1, #6's 5 (4 legacy-scalar + seq4 unmeasured-no-reason), #7's 1 resolves
`unresolved`.**

**Total for `dashboards/dashboard`: 1 recovered, 6 unrecoverable — 7 unmeasured-no-reason entries
accounted for exactly.** All 14 legacy-scalar entries are unrecoverable by the identical evidentiary
fact.

## 4 — A second, independent finding: one already-measured entry carries a WRONG value

The same windowed re-mine re-checks every ALREADY-measured entry too (Task #545's own precedent found
5 such cases on this project). **`kekrop-framework/back/core` Task #295 seq4 disagrees**:

| Task/seq | Stored (current) | Windowed re-mine | Via |
|---|---:|---:|---|
| #295 seq4 | 11,984,091 | **6,436,454** | `windowed`, session `b109f618-9c31-4af3-ab2d-d0c2b7a6fb88`, agentId `acf1cf8079b0c7f22` |

**This report carries zero `corrections[]` entries** (confirmed by direct read) — it has never been
touched by any repair pass, backfill or otherwise. The stored value is exactly what `report_finalize`'s
own live capture wrote at close time (2026-08-30). Seq4 (`devops`/`rework`) is immediately followed by
seq6 (`devops`/`rework`, `autoClosed: true`, zero-length window, started the instant seq4 ended) — the
identical shape Task #545's own "Mistake 2" named: a zero-duration `autoClosed` window with no trustworthy
end time absorbing trailing messages that rightfully belong to the entry after it, when the mining logic
in use has no `isUsableWindow()` concept. `report_finalize`'s own LIVE resolution path
(`tools/lib/token-split-resolve.cjs`) does not carry the `window-usability.cjs` fix `apply-measured-
token-splits.cjs` gained in Task #545 — so this is not a backfill artifact, it is the SAME live-capture
defect Issue #537 describes for `agent-core`, reproducing naturally on a sibling project. No other
already-measured entry disagreed across either project's re-mine.

## 5 — Was a token-split backfill ever run? Answered from evidence, not inference

Read every `corrections[]` entry on all 19 `kekrop-framework/back/core` targets and all 11
`dashboards/dashboard` targets directly (`report_get`-equivalent read via `listNotes`/`findReportNote`).

**No token-split-specific correction exists on ANY of the 30 reports checked, on either project.**
Every `corrections[]` entry present (2–3 per report on most of them, zero on others — #295, #36, #40,
#50, #74) is one of exactly two `code`-field remining passes this project's own maintenance history
produced: Task #493/#508 (`report_finalize`'s own mining path via `resource_label_events`/the pipelines
API) and Task #525/#528 (`remine-report-fields.cjs --remine-code`, plus its own round-2 fix). Not one
correction anywhere touches `dispatches[]`, `tokens`, or any of the five split fields.

**Answer: no token-split backfill has ever been run against either `kekrop-framework/back/core` or
`dashboards/dashboard`.** What Issue #537 could not determine from the mined dataset alone is settled
here by direct inspection: the residual on both projects is its **honest, untouched, live-capture
residue** — the same standing defect Issue #537 already diagnosed for `agent-core` itself (a report
closing with some entries measured and others silently null, or a `SubagentStop`/journal gap for a
dispatch that ran before Task #539/#540 existed) — never masked, inflated, or partially patched by a
prior pass on either sibling project.

## 6 — The 37 legacy-scalar entries: does the oracle see them, and what is the honest repair?

**The oracle sees them and classifies them distinctly** (`entry-legacy-scalar-no-split`, never conflated
with `entry-unmeasured-no-reason`) — confirmed directly in §1/§2 above. They pass
`validateTokenSplitPresence` today exactly as Task #546's own description predicts: that check only
tests whether ALL SIX `TOKEN_FIELDS` (`input`/`output`/`cache_read`/`cache_write`/`cache_write_1h`/
`tokens`) are null — a legacy-scalar entry has `tokens` set, so it is never `allUnmeasured` and never
trips that gate.

**All 37 are categorically unrecoverable from local transcripts** — every one of the 7 Tasks that carry
them (`kekrop-framework/back/core` #165, #186, #187, #188; `dashboards/dashboard` #2, #3, #4, #6, #7)
closed BEFORE either project's own earliest surviving local session transcript (§3 above), confirmed
both by date arithmetic and by the mining tool itself returning zero attributed windows and zero
unattributed candidates when actually run against them. No five-way split can ever be produced for these
37 from this machine's own data — not a plausible fill, not an average (Task #546's own instruction),
because there is no data left to derive one from, honest or otherwise. The `tokens` scalar total itself
is real and already correct; only the breakdown beneath it is gone.

**A genuine tooling gap, found while checking whether the existing repair path can even RECORD that
fact: `apply-measured-token-splits.cjs`'s own `--mark-unresolved` mode cannot write a
`tokensUnavailable` reason on a report whose UNMEASURED entries are ALL legacy-scalar-shaped.**
`applyMeasuredSplitCorrection`'s own gate is `stillUnmeasuredSeqs = patched.filter(isEntryUnmeasured)`,
and `isEntryUnmeasured` requires ALL SIX `TOKEN_FIELDS` — `tokens` included — to be null/absent; a
legacy-scalar entry always has `tokens` set, so it never counts as "still unmeasured" by this check, and
`--mark-unresolved` silently no-ops when `stillUnmeasuredSeqs.length === 0`. Concretely:

* **Tasks #165, #187, #188 (`kekrop-framework`) and #2, #3, #4, #7 (`dashboard`) — every entry on these
  7 reports is legacy-scalar-shaped, none are plain-null.** `--mark-unresolved` cannot write a reason on
  any of these 7 reports at all today; there is no existing write path that records "this report's split
  is permanently unrecoverable" when the report's own residue is scalar-only.
* **Task #186 (`kekrop-framework`) and #6 (`dashboard`) escape this only because each ALSO carries one
  genuinely all-null entry in the same report** (#186 seq1, #6 seq4) — `--mark-unresolved` fires because
  of THAT entry, and the resulting report-level `tokensUnavailable` field then covers the legacy-scalar
  siblings too, but only as a side effect of the field being report-level, never because the tool
  actually recognized the legacy-scalar entries as needing an answer.

**The honest repair, given this gap:** for the 9 reports that need SOME write (#186, #6, plus every
mixed report with a genuinely-unresolved plain-null entry — see §7's plan below), `--mark-unresolved
dispatch-interrupted-unreadable` is applied normally. For the 7 reports that are legacy-scalar-only
(#165, #187, #188, #2, #3, #4, #7), no existing tool can record a reason today — the two honest options
are (a) leave them exactly as they are, the scalar total standing alone with no report-level annotation,
which is accurate but leaves the report looking untouched rather than investigated, or (b) extend
`isEntryUnmeasured`'s definition (or add a sibling check) so a legacy-scalar-only entry can also earn a
recorded reason. This Task does not decide between them — it is a genuine design choice under Issue
#537, named here rather than silently worked around, per this Task's own "no averages, no plausible
fills" instruction extended to "no invented write path either."

## 7 — Plan for the Architect's own `--write` pass

**`kekrop-framework/back/core`** — one run, all report-mixed/fully-unmeasured-with-a-null-entry targets:

```
node tooling/apply-measured-token-splits.cjs --host <host> --project kekrop-lab/kekrop-framework/back/core \
  --target 233 --target 242 --target 243 --target 245 --target 246 --target 248 --target 249 \
  --target 251 --target 259 --target 263 --target 264 --target 265 --target 273 --target 278 \
  --target 295 --target 186 \
  --transcripts-dir <path to C--dev-Java-framework-kekrop-framework> \
  --transcripts-dir <path to C--dev-kekrop-framework-back> \
  --mark-unresolved 233=dispatch-interrupted-unreadable --mark-unresolved 242=dispatch-interrupted-unreadable \
  --mark-unresolved 243=dispatch-interrupted-unreadable --mark-unresolved 245=dispatch-interrupted-unreadable \
  --mark-unresolved 246=dispatch-interrupted-unreadable --mark-unresolved 248=dispatch-interrupted-unreadable \
  --mark-unresolved 249=dispatch-interrupted-unreadable --mark-unresolved 251=dispatch-interrupted-unreadable \
  --mark-unresolved 259=dispatch-interrupted-unreadable --mark-unresolved 263=dispatch-interrupted-unreadable \
  --mark-unresolved 264=dispatch-interrupted-unreadable --mark-unresolved 265=dispatch-interrupted-unreadable \
  --mark-unresolved 273=dispatch-interrupted-unreadable --mark-unresolved 278=dispatch-interrupted-unreadable \
  --mark-unresolved 186=dispatch-interrupted-unreadable --mark-unresolved 295=dispatch-interrupted-unreadable \
  --write
```

This single run: writes #251 seq7's recovered split; corrects #295 seq4's wrong stored value (§4) in the
same pass, then marks its own still-unresolved seq6/seq7 via the `--mark-unresolved 295=...` entry above;
marks every other Task's remaining unresolved entries. #165, #187, #188 are deliberately NOT included —
per §6, no `--mark-unresolved` call against them can write anything (all-legacy-scalar reports), so
running the tool against them would be a no-op that only costs a scan.

**`dashboards/dashboard`** — one run:

```
node tooling/apply-measured-token-splits.cjs --host <host> --project kekrop-lab/dashboards/dashboard \
  --target 20 --target 22 --target 36 --target 40 --target 50 --target 74 --target 6 \
  --transcripts-dir <path to C--dev-dashboard> \
  --mark-unresolved 20=dispatch-interrupted-unreadable --mark-unresolved 22=dispatch-interrupted-unreadable \
  --mark-unresolved 36=dispatch-interrupted-unreadable --mark-unresolved 40=dispatch-interrupted-unreadable \
  --mark-unresolved 74=dispatch-interrupted-unreadable --mark-unresolved 6=dispatch-interrupted-unreadable \
  --write
```

Writes #50 seq1's recovered split; marks every other Task's remaining unresolved entries. #2, #3, #4,
#7 are deliberately NOT included for the same reason as #165/#187/#188 above.

**Re-run `tooling/report-completeness-oracle.cjs`** against both projects afterward — done when
`entry-unmeasured-no-reason` reaches 0 on both (the 7 all-legacy-scalar reports will still show
`entry-legacy-scalar-no-split` > 0; per §6 that is the honest end state until/unless a follow-up Task
extends the write path).

**`dnd-helper/back/core` and `infra`: nothing to plan.** Both confirmed zero unmeasured, zero
legacy-scalar, by direct oracle measurement (§1).

## 8 — A third population: `report-zero-dispatches-real-diff` (added to this Task's scope by the
coordinator, group-wide, after this document's own first version)

The same oracle runs (§1) also report a class this document's own first version never mentioned: a
FINALIZED report with a real diff (`code.commits > 0`) and `dispatches[]` completely empty, with no
`dispatchesUnavailable` reason recorded — the exact class Task #544 measured and repaired on THIS
project (Issue #537 item 4) and explicitly left untouched on the sibling projects, deferring to this
Task by name (Task #544's own description: *"Plus `dnd-helper/back/core` #35, #36, #42 and
`kekrop-framework/back/core` #217, #254 (those two projects are Task #546's scope, not this one's)"*).

| Project | `report-zero-dispatches-real-diff` count | Tasks |
|---|---:|---|
| `kekrop-framework/back/core` | 2 | #217, #254 |
| `dashboards/dashboard` | 0 | — |
| `dnd-helper/back/core` | 3 | #35, #36, #42 |
| `infra` | 0 | — |
| **Total** | **5** | — |

Every one of these 5 iids came directly from the oracle's own per-Task `reportCls ===
"report-zero-dispatches-real-diff"` classification (re-derived from the same saved oracle JSON §1's
table is built from) — not copied from Task #544's own description, though the two lists agree exactly.

### Method — `restore-missing-dispatches.cjs`'s own exact `<task-notification>` join, read-only

Read `docs/decisions/task-close.md`'s own "Task #544" record first, per this Task's own instruction — it
is the worked example this section follows: measure recoverability per-Task with the EXACT join
(`mine-dispatch-tokens.cjs --session <path> --all`, no `--windows-file` — there is no existing entry yet
to window against), before ever reaching for a courser method. Reproduced here using
`restore-missing-dispatches.cjs`'s own exported pure functions (`scanForMissingDispatches`,
`buildRestoredDispatches`) — never its CLI/write path, which is Classified `architect-only`.

**Exact join: 0 attributed dispatches for all 5 targets, on both projects.**

```
kekrop-framework/back/core — scanned 40 sessions (21 with no subagents/ dir, contributing zero):
  #217: 0 attributed candidates
  #254: 0 attributed candidates
dnd-helper/back/core — scanned 49 sessions (26 with no subagents/ dir, contributing zero):
  #35: 0 attributed candidates
  #36: 0 attributed candidates
  #42: 0 attributed candidates
```

This is the same shape Task #544's own record found for its own `bcce871e…`-session batch (the 9
Tasks whose exact join also resolved to zero) — the exact join resolving to zero is not, by itself,
proof the underlying data is gone; that record's own explicit next step is a courser check (grep the
branch name across every local sub-agent transcript) before concluding anything, precisely because "the
join found nothing" and "nothing happened" are different claims.

### Courser check, extended past Task #544's own stopping point — and a different answer

Task #544's own courser check stopped at "a branch-name grep hit confirms the data is not gone" without
determining whether a hit is the Task's OWN dispatch or merely later work citing it as context (its own
caveat: *"a branch-name grep hit is not an exact join ... a transcript can cite a branch name in
passing"*). This Task's own instruction is to establish recoverability, so that ambiguity had to be
resolved rather than left standing. For each of the 5 Tasks: grep every local sub-agent transcript for
the Task's own branch name, then, for every hit, read that hit's own session-level timestamp range
against the Task's own `closed_at` — a hit whose session ran entirely AFTER the Task already closed
cannot be that Task's own dispatch, whatever it says.

* **`kekrop-framework/back/core` #254** (branch `task/254-agent-core-v1220-adoption`, closed
  2026-08-17T11:10:59Z): 6 branch-name hits, in 2 sessions — one entirely on 2026-08-17T11:34–11:37 (23
  minutes AFTER #254 closed), the other entirely on 2026-08-30 (13 days after). Neither can be #254's
  own dispatch.
* **`kekrop-framework/back/core` #217** (branch `task/217-repo-labels`, closed 2026-08-01T12:10:26Z):
  no local session anywhere on this machine covers 2026-08-01 at all — the earliest surviving transcript
  of either kind is 2026-08-08T17:42:40Z (§3). No branch-name grep is even meaningful here; there is
  categorically nothing to search.
* **`dnd-helper/back/core` #35/#36/#42**: branch-name hits exist for all three, but every one of them
  resolves to a SIBLING Task's own dispatch running in the SAME orchestrating session as #35/#36/#42's
  own close — e.g. #35's 6 hits are the 2 sub-agent transcripts of session `2a60f709`'s own `coder`/
  `reviewer` dispatch **for Task #31**, which merely mentions `task/35-milestone-policy` in passing
  (reading `project_params.md`'s own recent history). None of the 3 Tasks has a single hit that is its
  OWN dispatch.

**Direct evidence, not inference: every one of #254/#35/#36/#42's own local ORCHESTRATING session (the
one whose own timestamp range covers that Task's open-to-close window) parsed message-by-message for
every `tool_use` block, with zero `Agent`/`Task`-shaped dispatch calls naming that Task anywhere in it.**
What each session DOES show, in the exact window, is the Architect's own direct tool sequence — `git
checkout -b <task-branch> origin/master`, `Edit`/`Write` against the target file(s) directly, a commit,
a push through the credential recipe, an MR opened and merged, the Task closed — with no `Agent`/`Task`
tool call for that Task anywhere in the session. Concretely, per Task (window covering its own
`closed_at`, tool calls listed in order):

* **#254** (session `53bc4a31…`, 2026-08-17T10:48–11:12): `git checkout -b task/254-…`, direct
  `Read`/edits against `.claude`/`docs` files (12 files changed, matching `code.files_changed: 12`),
  commit, push. Zero dispatch calls anywhere in the session (checked exhaustively, not only the window).
* **#35** (session `2a60f709…`, window 2026-08-14T12:43–12:52): `git checkout -b task/35-milestone-
  policy origin/master`, `Edit .claude/project_params.md` directly, commit, push via the credential
  recipe, MR opened, merged, Task closed. The session's own 2 `Agent` dispatches (both `#31`) run later,
  12:54–12:55, after #35 already closed.
* **#36** (session `cabe6a4d…`, window 2026-08-15T15:07–15:14): identical shape — `Write temp_md/
  t36-desc.md`, `Edit .claude/project_params.md` directly, commit, push, MR, merge, close, a
  `PushNotification` confirming *"Task #36 created, merged and closed"*. The session's own 3 `Agent`
  dispatches are all `#31`, both before and after this window.
* **#42** (session `402a51e7…`, window 2026-08-20T05:53–06:19): `git checkout -b task/42-…
  origin/master`, direct `python`/`Write` edits to `docs/architecture.md` and `docs/user-module.md`
  (matching `code.modules: ["docs"]`), commit, push, MR merged, closed. The session's own 4 `Agent`
  dispatches are all `#33`.

**Disposition: #254, #35, #36, #42 are not unrecoverable — there is nothing to recover. `dispatches[]`
is EMPTY because no role was ever dispatched; the Architect executed the diff directly.** This is the
exact same LEGITIMATE shape `report-zero-dispatches-legitimate` already recognizes for #76/#348/#391/
etc. — a Task whose real work never went through a dispatched role — except the oracle's own rule for
that class requires `code.commits === 0` (aimed at "nothing was ever touched"), which wrongly excludes
a Task where the Architect touched the diff directly. This is a genuine gap in the oracle's own
classification, found by evidence, not a defect in these 4 reports.

**#217 is different in kind, not degree: no local evidence survives to determine which shape it is.**
Unlike the other 4, there is no session, no sub-agent transcript, nothing at all covering 2026-08-01 on
this machine — the same categorical absence §3 and §6 already established for the pre-2026-08-08
population on this same project. It is PARSIMONIOUS, given that 4 of 5 Tasks in this exact class turn
out to be direct-Architect-execution, to guess #217 is the same — but guessing is exactly what this
Task's own "no averages, no plausible fills" instruction forbids. #217 is recorded as genuinely
unrecoverable (no evidence either way), not as a confirmed instance of the same pattern.

### A genuine gap in the closed vocabulary, found while checking what CAN be written

`restore-missing-dispatches.cjs`'s own `--mark-unavailable <iid>=<reason>` reuses `tools/lib/
token-split-reason.cjs`'s closed set (`transcript-gone`, `dispatch-interrupted-unreadable`,
`attribution-unresolvable`, `no-dispatches`) for the sibling `dispatchesUnavailable` field. Of these,
**`no-dispatches` is the one whose own docstring already anticipates exactly this shape** — "a report
carrying `NO_DISPATCHES` reads as 'this Task genuinely never dispatched anything', never confusable with
a Task that dispatched work and simply could not have its split measured" — and its own header names
this population by number: "#544's own retroactive repair of the 27 zero-dispatch Tasks needs to write
a DISTINCT, equally machine-readable marker for that population." `validateDispatchesUnavailable`
(`tools/mcp-gitlab/tools/lib/report-schema.cjs`) places no constraint on `code.commits`, so writing
`no-dispatches` on a report that also carries a real diff is not refused by the schema — it is exactly
the case that value exists for, confirmed here by direct transcript evidence rather than assumed from
the field's own name.

**#217 earns a different reason: `dispatch-interrupted-unreadable`** — the same "nothing was ever found
here, whatever the actual cause turns out to be" reason this document already used for the pre-transcript
population in §3/§6, and the one Task #544 itself chose for its own analogous #6/#14/#60 residual on this
project. Writing `no-dispatches` for #217 would be an unearned guess dressed as a fact; writing
`dispatch-interrupted-unreadable` states exactly what was found (nothing) and nothing more.

### Plan for the Architect's own write

```
node tooling/restore-missing-dispatches.cjs --host <host> --project kekrop-lab/kekrop-framework/back/core \
  --mark-unavailable 254=no-dispatches --mark-unavailable 217=dispatch-interrupted-unreadable \
  --write

node tooling/restore-missing-dispatches.cjs --host <host> --project kekrop-lab/dnd-helper/back/core \
  --mark-unavailable 35=no-dispatches --mark-unavailable 36=no-dispatches --mark-unavailable 42=no-dispatches \
  --write
```

No `--restore` call for any of the 5 — there is nothing to restore for #254/#35/#36/#42 (no dispatch ever
occurred, so no dispatch record can be reconstructed), and #217 has no local transcript to restore from
either. `dashboards/dashboard` and `infra` need no write here — the oracle found zero
`report-zero-dispatches-real-diff` reports on either (table above).

**Correction (this document's own first version was wrong here, caught in rework round 2): no widening
of the oracle is needed.** The paragraph originally here proposed widening `report-zero-dispatches-
legitimate` (`code.commits === 0`) to also recognize a `no-dispatches` reason regardless of commit count.
The Reviewer verified directly against `classifyDispatchesForReport`'s own source and its own built-in
self-test table (`report-completeness-oracle.cjs`'s `--self-test-only` mode) that this already exists as
its own distinct class: once a report carries a well-formed `dispatchesUnavailable` (any of the four
closed-set reasons, `no-dispatches` included), `classifyDispatchesForReport` reclassifies it from
`report-zero-dispatches-real-diff` to `report-zero-dispatches-real-diff-explained` — a class Task #544
built for exactly this shape
(investigated and recorded, as distinct from never-yet-looked-at). Writing `dispatchesUnavailable` on
#254/#35/#36/#42/#217 (below) already produces the correct end state on the next oracle run; no follow-up
Task is filed for this.

## 9 — Summary tally

| Project | unmeasured (no reason) | recoverable | unrecoverable (mined, no local evidence) | legacy-scalar (categorically unrecoverable) |
|---|---:|---:|---:|---:|
| `kekrop-framework/back/core` | 39 | 1 (#251 seq7) | 38 (37 mined-unresolved + 1 pre-dates-transcript: #186 seq1) | 23 |
| `dashboards/dashboard` | 7 | 1 (#50 seq1) | 6 (5 mined-unresolved + 1 pre-dates-transcript: #6 seq4) | 14 |
| `dnd-helper/back/core` | 0 | 0 | 0 | 0 |
| `infra` | 0 | 0 | 0 | 0 |
| **Total** | **46** | **2** | **44** | **37** |

Plus one independent correction found in passing: `kekrop-framework/back/core` #295 seq4's already-stored
value is wrong and needs replacing with the windowed re-mine's value (§4) — not part of the 46/37 counts
above, an additional, distinct repair.

**A separate, third population (§8), not part of the 46/37 counts above either:** 5
`report-zero-dispatches-real-diff` reports group-wide (`kekrop-framework/back/core` #217/#254,
`dnd-helper/back/core` #35/#36/#42) — 4 of the 5 (#254/#35/#36/#42) are legitimate direct-Architect-
execution Tasks needing `dispatchesUnavailable: {reason: "no-dispatches"}`, and 1 (#217) is genuinely
unrecoverable, needing `dispatchesUnavailable: {reason: "dispatch-interrupted-unreadable"}`. Neither
`dashboards/dashboard` nor `infra` carries any.

## After

Both `--write` passes (§7 and §8) ran from the main checkout, `errors=0` on every run.

### `kekrop-framework/back/core` (§7's own 16 targets, plus `--allow-overwrite 295`)

The plan's own command ran exactly as written, with one addition the plan itself could not have named:
**`--allow-overwrite 295`**. This document's own §7 plan predates Task #549 merging; without that flag
the run now REFUSES to touch #295 seq4 rather than silently correcting an already-measured entry (the
refuse-by-default behaviour #549 was built for — the Architect confirmed this with a dry run first).
With the flag: **#251 seq7's recovered split was written, #295 seq4's wrong stored value (§4) was
corrected under the explicit flag, and every other target's remaining unresolved entries were marked
`dispatch-interrupted-unreadable`.**

**One warning surfaced, recorded rather than omitted:** the run emitted `WARN: overlap in session
f3ecbe82…` for Task #245 (agentId `af2dc78c19e263ef4`, `chosenSeq: 2`, `conflictSeqs: [5,7]`) — a
malformed windows-file shape the miner surfaces rather than silently resolving. **Nothing was written
for #245 as a result** — it received only the same `dispatch-interrupted-unreadable` mark every other
still-unresolved target in this run received, so no bad number reached the tracker — but the warning
itself is part of this run's own record, not a silent pass.

### `dashboards/dashboard` (§7's own 7 targets, unchanged)

Ran exactly as planned: **#50 seq1's recovered split was written, and every other target's remaining
unresolved entries were marked `dispatch-interrupted-unreadable`.**

### The five `report-zero-dispatches-real-diff` reports (§8's own plan, via `restore-missing-
dispatches.cjs --mark-unavailable --write`)

All five wrote `dispatchesUnavailable` exactly as planned: `kekrop-framework/back/core` **#254 =
`no-dispatches`**, **#217 = `dispatch-interrupted-unreadable`**; `dnd-helper/back/core` **#35, #36, #42 =
`no-dispatches`**.

### The oracle, re-run after both write passes, all four projects

```
kekrop-framework/back/core   entry-complete 453  entry-unmeasured-with-reason 38  entry-legacy-scalar-no-split 23
dashboards/dashboard         entry-complete 194  entry-unmeasured-with-reason  6  entry-legacy-scalar-no-split 14
dnd-helper/back/core         entry-complete 123                                    incomplete_population 0
infra                        entry-complete  58                                    incomplete_population 0
```

**`entry-unmeasured-no-reason` is absent from all four projects' output, and so is the unexplained
`report-zero-dispatches-real-diff` class** (every one of the five reclassified to
`report-zero-dispatches-real-diff-explained` once `dispatchesUnavailable` was written — confirming §8's
own correction above, not merely asserting it). **The only thing left group-wide is the 37 legacy-scalar
entries (23 + 14, matching §1/§6 exactly) — Task #550's own scope by design, not a miss.** A surviving
non-zero `entry-legacy-scalar-no-split` count on either project is the correct, expected end state of
THIS Task, not an open gap.

### The group-wide picture, one line of numbers

Including this project (Task #545's own already-closed residual) alongside the four siblings this Task
measured and repaired:

| Project | `entry-complete` | `entry-unmeasured-with-reason` | `entry-legacy-scalar-no-split` | unexplained (`entry-unmeasured-no-reason` / unexplained `report-zero-dispatches-real-diff`) |
|---|---:|---:|---:|---:|
| `agent-core/instructions` (Task #545) | 1367 | 252 | 0 | 0 |
| `kekrop-framework/back/core` | 453 | 38 | 23 | 0 |
| `dashboards/dashboard` | 194 | 6 | 14 | 0 |
| `dnd-helper/back/core` | 123 | 0 | 0 | 0 |
| `infra` | 58 | 0 | 0 | 0 |

**Zero unexplained gaps across all five projects — Issue #537's own actual Definition of Done — reached
by measurement, not by assumption.** The 37 legacy-scalar entries (23 + 14) are the one deliberately
surviving, explained non-zero figure: recorded here as what Task #550 (depending on Task #549) inherits,
not as this Task's own unfinished work.

Pending the Architect's own `--write` passes (§7's `apply-measured-token-splits.cjs` plan and §8's
`restore-missing-dispatches.cjs` plan). This section is intentionally left for those writes.

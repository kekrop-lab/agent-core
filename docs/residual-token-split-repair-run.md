# Residual token-split repair — this project's own two Issue #537 populations (Task #545)

Record of the measurement, execution, and remaining plan this Task produced — suggestions 1 and 3 of
Issue #537's own residual after Task #542 (the four false-`tokensUnavailable`-claim Tasks) and Task #540
(the 61-report `tokensUnavailable` population). This Task's own title and "Done when" name TWO
populations: the 15 mixed reports (Population 1, below — measured, fixed, and EXECUTED as of rework
round 2) and "the all-null reports without any recorded reason" project-wide (Population 2, its own
section further down — measured and planned; execution still pending). Every WRITE against GitLab in
this document is the Architect's own act: the tool this Task built
(`tooling/apply-measured-token-splits.cjs`'s new `--mark-unresolved` mode) is Classified `architect-only`
(Task #547) and cannot execute — not even a dry run — from a dispatched Coder session's own isolated
worktree.

# Population 1 — the 15 mixed reports (Issue #537's own named list)

## CORRECTED — this document's own first version was wrong on two counts, both caught in rework round 1

The Architect ran the plan below as an actual dry run of `apply-measured-token-splits.cjs --target
<all 14>` from the main checkout, and its own printed output (`Scanned 129 session(s); 55 attributed
(task,seq) window(s) found`) directly contradicted this document's original "Method" section. Both
mistakes are named here, not silently replaced, per this Task's own rework instruction — the whole
point of Issue #537 is that a wrong number must never quietly become a right one.

**Mistake 1 — the notification-join measurement was run WITHOUT the tool's own windowed mode.** The
first pass ran `mine-dispatch-tokens.cjs --session <path> --all` with no `--windows-file` argument, which
only reports a dispatch attributable via ONE session-level `<task-notification>` label per agentId — it
never performs the per-MESSAGE time-partition bucketing `apply-measured-token-splits.cjs` itself relies
on. Every one of #313/#315/#320's own coder/reviewer agentIds is a RESUMED session serving BOTH the
`initial` round and a later `rework` round under the identical agentId — a single notification names
that agentId once, so the plain `--all` join can only ever attribute its WHOLE lifetime usage to one
label, never split it across rounds. Only `--all --windows-file <path>` (built from the report's own
`dispatches[]` boundaries, the exact input `buildWindowsForReport`/`buildWindowsFileObject` already
compute) performs that per-round split — and the first pass never built or passed one. Reproduced
directly, using only agent-facing tools (`mine-dispatch-tokens.cjs` as a subprocess) plus
`apply-measured-token-splits.cjs`'s own exported PURE functions (never its CLI/network/write path,
still off-limits to this session): with a correctly-built windows-file, **55 attributed (task,seq)
windows are found — the identical count the Architect's own dry run reported** — and 12 of the 14
entries this document originally called `dispatch-interrupted-unreadable` resolve `via: "windowed"`.

**Mistake 2 (found only once mistake 1 was fixed) — `apply-measured-token-splits.cjs` had no "usable
window" concept at all, and was about to write 7 unearned numbers.** `tooling/backfill-dispatch-
tokens.cjs` deliberately treats a zero-length `autoClosed` window (`ended === started`) as UNUSABLE —
included in the windows-file only as a boundary marker (`excluded: true`), never a bucketing target.
**Correction (Reviewer, round 2 — a non-blocking finding on the round-1 text this replaces): `ended ===
started` is a BOOKKEEPING artifact of `report_finalize`'s own sweep, never evidence that the round did
not run.** The sweep sets `ended` equal to the already-recorded `started` because it never captured a
real `ended` timestamp before finalize ran — it says nothing about whether a sub-agent process actually
executed, for how long, or whether it produced real usage; report_finalize's own close can legitimately
happen after real work, before that work's own completion was ever recorded back onto the entry. The
window is excluded from bucketing for a narrower, purely evidentiary reason: its own TRUE end time is
unknown, so the half-open partition rule has no trustworthy right edge to cut at for it, and no message
can be safely attributed to it without guessing — never because "nothing ran" is something this rule (or
this document) can actually assert. `apply-measured-token-splits.cjs` never carried this concept
(confirmed by grep: zero occurrences of
`excluded` before this fix), so under the miner's half-open `[started_N, started_{N+1})` boundary rule
(`ended` is never the upper cut) a zero-length window still absorbed every message from its own
`started` onward — and, being routinely the LAST window in its own (role, kind) partition, absorbed
everything trailing in the transcript. This is precisely the "plausible-but-wrong-number" defect class
Issue #537 exists to eliminate, and it was about to happen to exactly the 7 zero-duration entries this
document's first version had called permanently unrecoverable: #450 seq6, #451 seq5, #454 seq8, #456
seq4, #457 seq6, #458 seq4, #463 seq2 — every one of them came back `via: "windowed"` with a real,
non-zero, entirely plausible token count once the windows-file was built correctly (mistake 1's own
fix), which is what actually surfaced this second, independent defect.

**Fixed, not merely documented.** `tools/lib/window-usability.cjs` is a new shared module — the ONE
definition of `isUsableWindow()`, extracted out of `backfill-dispatch-tokens.cjs` (its original and only
home, Task #469 round 3) byte-for-byte, so the two callers can never drift apart on this question again.
`apply-measured-token-splits.cjs`'s `buildWindowsForReport` now marks `excluded: true` for exactly the
same shape `backfill-dispatch-tokens.cjs` already excluded — reusing the identical predicate, not a
second copy of it. Re-measured with the fix in place: all 7 zero-duration entries correctly return to
`unresolved` (one of them, #457 seq6, by losing its only apparent candidate to #461 seq2's own
nearer-matching claim — the joint nearest-gap assignment working exactly as designed), and nothing else
in the 55-window population changed. `backfill-dispatch-tokens.cjs`'s own test suite
(`tests/backfill-dispatch-tokens.test.sh`) still passes unmodified after the extraction — the shared
predicate's behaviour for its original caller is unchanged.

## Before — measured by direct walk, never by the close-gate's own per-report `every()`

`tooling/report-completeness-oracle.cjs --task <iid>` (agent-facing, read-only) run against all 15
reports Issue #537 named (#121, #123, #193, #313, #315, #320, #450, #451, #454, #456, #457, #458, #461,
#463, #516):

| | count |
|---|---:|
| reports `report-clean` (already fully measured) | 1 (#516 — repaired in full by Task #542's own live `--write` pass before this Task ran) |
| reports `report-mixed` (still carry at least one unmeasured entry) | 14 |
| `dispatches[]` entries classified `entry-unmeasured-no-reason` | **17**, across the 14 mixed reports |

Per-report unmeasured `dispatches[]` seq numbers (from the oracle's own `entryClasses`, cross-checked
against each report's own `dispatches[]` via `report_get`):

| Task | Unmeasured seq(s) | role/kind | duration |
|---:|---|---|---|
| 121 | 1 | devops/initial | 08:28:35–08:42:57 (real) |
| 123 | 1 | coder/initial | 12:37:43–12:39:48 (real) |
| 193 | 3 | coder/rework | 04:26:00–04:26:14 (real, 14s) |
| 313 | 3, 4 | coder/rework, reviewer/rework | real (6m30s, 1m30s) |
| 315 | 3, 4 | coder/rework, reviewer/rework | real (3m30s, 6m30s) |
| 320 | 2 | coder/rework | real (7m) |
| 450 | 6 | reviewer/rework | 0s (`autoClosed` sweep artifact) |
| 451 | 5 | reviewer/rework | 0s (`autoClosed` sweep artifact) |
| 454 | 8 | reviewer/rework | 0s (`autoClosed` sweep artifact) |
| 456 | 4 | reviewer/rework | 0s (`autoClosed` sweep artifact) |
| 457 | 2, 6 | runner/rework, reviewer/rework | real (4s), 0s (`autoClosed`) |
| 458 | 4 | reviewer/rework | 0s (`autoClosed` sweep artifact) |
| 461 | 2 | reviewer/initial | real (~20m37s) |
| 463 | 2 | reviewer/initial | 0s (`autoClosed` sweep artifact) |

## Method (corrected) — re-mine with the SAME windowed logic the write pass itself uses

Reproduced directly against the real local transcripts (`~/.claude/projects/C--dev-agent-core/`,
94 sessions with a `subagents/` directory — the Architect's own dry run reports "Scanned 129 session(s)"
because its own loop counts every `*.jsonl` file unconditionally before checking for a sibling
`subagents/` directory; this reproduction's own tally only counts sessions that actually had one to
scan, a cosmetic difference in what gets counted "scanned", never in what gets mined — the substantive
number, 55 attributed windows, matches exactly either way), using `apply-measured-token-splits.cjs`'s
own exported pure
functions (`buildWindowsFileObject`, `mergeWindowedContribution`, `finalizeWindowedMap`,
`resolveAllTargets`) plus `mine-dispatch-tokens.cjs --all --windows-file` as a subprocess — the identical
two ingredients `apply-measured-token-splits.cjs`'s own CLI combines internally, run here without ever
invoking that CLI's network/write path:

1. **Windowed (parent-session-notification) match**, now correctly built from every report's OWN
   `dispatches[]` boundaries: **55 attributed (task,seq) windows found**, matching the Architect's own
   dry-run output exactly.
2. **Unresolved after step 1** are checked against the unattributed-candidate time-window match (phase
   2 — every local sub-agent transcript with no parent-session-notification tie, checked for `[started,
   ended]` overlap, resolved jointly by nearest-start-gap when more than one entry's window could claim
   the same candidate).
3. Anything still unresolved after both steps is genuinely unrecoverable from this machine's local data.

### Result — the 17 originally-unmeasured entries, split three ways

**8 are RECOVERABLE — a real measured value exists:**

| Task/seq | Via | Source | tokens |
|---|---|---|---:|
| #121 seq1 | unattributed-time-match | session `63154ce6…`, agentId `a12dccce1ef26765f` | 8,792,449 |
| #123 seq1 | unattributed-time-match | session `57849d4c…`, agentId `a1d24006d227a0ff2` | 1,337,695 |
| #313 seq3 | windowed | session `18f92abf…`, agentId `a6ea42a77613a69c4` (resumed) | 6,768,566 |
| #313 seq4 | windowed | session `18f92abf…`, agentId `a8389635bbcc23bea` (resumed) | 466,113 |
| #315 seq3 | windowed | session `18f92abf…`, agentId `a04d4e544bda64f6e` (resumed) | 1,412,632 |
| #315 seq4 | windowed | session `18f92abf…`, agentId `a3ff04c3cc3f1fea6` (resumed) | 1,196,217 |
| #320 seq2 | windowed | session `18f92abf…`, agentId `a68e38e004514a9e7` (resumed) | 1,290,786 |
| #461 seq2 | unattributed-time-match | session `2c2b4607…`, agentId `a95448014d2a74618` | 3,093,308 |

**9 stay UNRESOLVED — no journal entry, no parent-session notification, and no unattributed candidate
transcript anywhere across every local session, `dispatch-interrupted-unreadable`:**

#193 seq3, #450 seq6, #451 seq5, #454 seq8, #456 seq4, #457 seq2, #457 seq6, #458 seq4, #463 seq2.

Every one of the 7 zero-duration `autoClosed` entries among these (all but #193 seq3 and #457 seq2, both
real-duration) is now correctly excluded from bucketing by the window-usability fix above — before that
fix, all 7 would have resolved `via: "windowed"` with a plausible-looking non-zero value, none of it
earned. #457 seq6 additionally has exactly one time-overlapping local candidate
(agentId `a95448014d2a74618`), but the joint nearest-gap assignment correctly awards it to #461 seq2
instead (24s gap to #461's own declared start vs. 30s to #457 seq6's zero-length marker) — verified by
measurement, not assumed.

**Tally: 8 recoverable + 9 unresolved = 17**, matching the Before section's own total exactly.

### A second, independent finding — 5 ALREADY-MEASURED entries carry a WRONG value

The correctly-built windowed re-mine does not stop at the 17 originally-null entries: it also
re-computes every ALREADY-measured entry's own window, and 5 of them disagree with their currently-
stored value — every one of them arithmetically exact, never a coincidence:

| Task/seq | Stored (wrong) | Corrected | Rework seq it was split with | Rework value | Sum check |
|---|---:|---:|---|---:|---|
| #313 seq1 | 9,984,225 | 3,215,659 | seq3 | 6,768,566 | 3,215,659 + 6,768,566 = 9,984,225 ✓ |
| #313 seq2 | 3,325,230 | 2,859,117 | seq4 | 466,113 | 2,859,117 + 466,113 = 3,325,230 ✓ |
| #315 seq1 | 9,021,890 | 7,609,258 | seq3 | 1,412,632 | 7,609,258 + 1,412,632 = 9,021,890 ✓ |
| #315 seq2 | 6,877,412 | 5,681,195 | seq4 | 1,196,217 | 5,681,195 + 1,196,217 = 6,877,412 ✓ |
| #320 seq1 | 3,743,311 | 2,452,525 | seq2 | 1,290,786 | 2,452,525 + 1,290,786 = 3,743,311 ✓ |

Every stored value equals the sum of the two corrected halves, and the same agentId served both rounds
in each case (a resumed session). **Root cause: the earlier Task #492 repair** (`docs/dispatch-windows-
token-split-repair-run.md`) filled `#313`/`#315`/`#320`'s `initial`-round entries by assigning a resumed
agentId's WHOLE-TRANSCRIPT lifetime usage to its FIRST round, because that repair predates the windowed
partition rule (#469) and had no `--windows-file` boundary to divide by — it did the best division
available to it at the time, and Issue #537's own `dispatch-interrupted-unreadable` residual for these
Tasks' `rework` rounds is a direct consequence: the `initial` round's own stored value already included
what rightfully belonged to the `rework` round, so the `rework` round looked unrecoverable rather than
merely un-split. Every other already-measured entry across the 14 reports (38 of 43) is confirmed
UNCHANGED by the windowed re-mine — this is not a wholesale re-measurement, it is 5 specific, arithmetically-verified corrections.

## Plan — what the Architect's `--write` pass still needs to do

1. `node tooling/apply-measured-token-splits.cjs --host <host> --project
   kekrop-lab/agent-core/instructions --target 121 --target 123 --target 193 --target 313 --target 315
   --target 320 --target 450 --target 451 --target 454 --target 456 --target 457 --target 458 --target
   461 --target 463 --transcripts-dir <local transcripts dir> --write` — ONE run, all 14 targets: writes
   the 8 recoverable entries above AND the 5 arithmetic corrections to already-measured entries, folded
   into each report's own single `corrections[]` entry.
2. In the SAME run, `--mark-unresolved <iid>=dispatch-interrupted-unreadable` for the 8 reports that
   still carry an unresolved entry after step 1's own writes: `--mark-unresolved 193=dispatch-interrupted-unreadable
   --mark-unresolved 450=dispatch-interrupted-unreadable --mark-unresolved 451=dispatch-interrupted-unreadable
   --mark-unresolved 454=dispatch-interrupted-unreadable --mark-unresolved 456=dispatch-interrupted-unreadable
   --mark-unresolved 457=dispatch-interrupted-unreadable --mark-unresolved 458=dispatch-interrupted-unreadable
   --mark-unresolved 463=dispatch-interrupted-unreadable` (#457 carries TWO unresolved entries, seq2 and
   seq6 — one `--mark-unresolved` per report still covers both, since `tokensUnavailable` is a single
   report-level field). #121, #123, #313, #315, #320, #461 need no marking — every one of their own
   entries is either already measured or recovered by step 1.
3. Re-run `tooling/report-completeness-oracle.cjs` against all 15 iids afterward — done when it reports
   zero `entry-unmeasured-no-reason` across this population (Task #543's own Definition of Done for
   this Task).

## After — EXECUTED (the Architect's own `--write` pass, rework round 2)

The plan above ran exactly as written, from the main checkout, `--write` over all 14 targets in one
run, `errors=0`:

* **13 dispatch entries received a measured split** — the 8 recoverable entries from the Result table
  above (#121 seq1, #123 seq1, #461 seq2 via unattributed-time-match; #313 seq3/seq4, #315 seq3/seq4,
  #320 seq2 via windowed) AND the 5 arithmetic corrections to already-measured entries from the second
  finding above (#313 seq1/seq2, #315 seq1/seq2, #320 seq1 — the #492 overwrites), folded into each
  report's own single `corrections[]` entry alongside the newly-measured ones on the same report.
* **8 reports received `tokensUnavailable: dispatch-interrupted-unreadable`**, covering their own 9
  still-unresolved entries between them: #193, #450, #451, #454, #456, #457 (covering both its own
  unresolved seq2 and seq6 in the one report-level field), #458, #463.
* #121, #123, #313, #315, #320, #461 needed no marking — every one of their own entries was either
  already measured or recovered by the write above.

This closes Population 1 (the 15 mixed reports Issue #537 named) in full: every one of its 60
`dispatches[]` entries across the 14 mixed reports (#516 was already clean before this Task) now carries
either a measured split or a recorded reason.

---

# Population 2 — the project-wide all-null-report residual (Task #545's own second half)

This Task's own title and "Done when" name TWO populations, not one: "15 mixed reports **and the
unexplained all-null ones**". Population 1 above (the 15 mixed reports) was the whole of this document's
own first two rework rounds; Population 2 — every OTHER finalized report on this project carrying an
unmeasured entry with no recorded reason, regardless of whether it also happens to be one of the 15 — was
never measured until the Architect ran `report-completeness-oracle.cjs` **project-wide** (no `--task`
filter) after Population 1's own write pass above, exactly the check this Task's own "Done when" already
named as the closing measurement.

## Before

`tooling/report-completeness-oracle.cjs --host <host> --project kekrop-lab/agent-core/instructions`
(project-wide, no `--task` filter), run AFTER Population 1's own write pass:

```
entry-unmeasured-no-reason count=18
```

Every one of the 18 sits in a Task Population 1 never touched — four Tasks nobody has addressed under
Issue #537 at all:

| Task | Unmeasured entries | Closed |
|---:|---:|---|
| #6 | 8 (seq1-8) | 2026-08-02T12:37:45Z |
| #14 | 4 (seq1-4) | 2026-08-02T14:29:58Z |
| #60 | 5 (seq1-5) | 2026-08-05T17:16:28Z |
| #509 | 1 (seq1) | 2026-09-04T20:27:31.930Z |

8 + 4 + 5 + 1 = 18, matching the oracle's own count exactly.

## Method — the SAME re-mine-first discipline, with the reason chosen per Task on its own evidence

Reproduced the Architect's own dry run the identical way Population 1's own rework used —
`apply-measured-token-splits.cjs`'s exported pure functions plus `mine-dispatch-tokens.cjs --all
--windows-file` as a subprocess, never the restricted CLI/write path — against all 4 Tasks in one
combined windows-file: **3 attributed (task,seq) windows found**, matching the Architect's own dry run
exactly. Reconciled in full, naming what each one is rather than quoting the count alone (the same
discipline the rest of this document already applies to every other figure):

* **The 3 attributed windows are #509's own seq2, seq3, and seq4 — every one of them ALREADY
  measured**, and each resolves `alreadyCorrect` (its own windowed re-mine agrees exactly with the
  value already stored; nothing for this run to write). #6, #14, and #60 contribute ZERO attributed
  windows between them — the identical fact their own `dispatch-interrupted-unreadable` reason already
  rests on (no local session transcript names any of their 17 entries at all, notification-join or
  otherwise). Full per-seq resolution of the combined dry run:

  ```
  #6    seq1-8   all unresolved (no attributed window, no unattributed candidate)
  #14   seq1-4   all unresolved (no attributed window, no unattributed candidate)
  #60   seq1-5   all unresolved (no attributed window, no unattributed candidate)
  #509  seq2     alreadyCorrect (attributed window)
  #509  seq3     alreadyCorrect (attributed window)
  #509  seq4     alreadyCorrect (attributed window)
  #509  seq1     toWrite / unattributed-time-match
  ```

* **#509 seq1 — RECOVERABLE**, `unattributed-time-match`: session `782d941b-7258-486b-bbbe-63a185c89056`,
  agentId `a84164d9642977cff`, tokens=608,234. This is a DIFFERENT resolution mechanism from the 3
  attributed windows above — the parent-session notification join that produces an "attributed window"
  never named seq1 at all (that is precisely why it needed phase 2's own unattributed-candidate
  time-window search, rather than resolving in phase 1 the way seq2-4 did). #509's own report already
  names WHY seq1 stands apart from seq2-4 — its own `closeDelayed: {cause: "orchestrator-delay", reason:
  "The orchestrating session ended while this dispatch was still open ... a fresh dispatch is appended
  instead"}` — a genuinely different dispatch attempt from seq2, not a duplicate, which is exactly why it
  needed its own local-transcript search rather than inheriting seq2's own already-measured value.
* **#6 seq1-8, #14 seq1-4, #60 seq1-5 (17 entries) — checked individually, not assumed uniform.**

**Per-Task correlation, not a blanket answer (Task #544's own precedent for this exact kind of check):**
the deciding observation is whether ANY local session transcript covers a Task's own dispatch window at
all — not merely whether THIS Task's own notification is found in one (that would only rule out
`attribution-unresolvable` for a session that exists), but whether a session covering that TIME even
exists on this machine, which rules out `transcript-gone` too (that value requires the join to have
actually SUCCEEDED once, pointing at a file now missing — there is no join to succeed if no session
transcript from that era exists to search). Measured directly: the EARLIEST genuine `"timestamp"` value
in ANY `*.jsonl` file across EVERY local Claude Code project directory on this machine (not only this
project's own `C--dev-agent-core`, checked explicitly in case an early checkout used a different local
path — none did) is **`2026-08-07T20:19:49.170Z`**. #6 closed 2026-08-02T12:37:45Z, #14 closed
2026-08-02T14:29:58Z, #60 closed 2026-08-05T17:16:28Z — all three closed 2 to 6 days BEFORE this
machine's own earliest surviving session transcript. There is categorically no parent-session transcript
for any of their own dispatch windows to search at all, let alone a `subagents/` sibling directory to
check — the strongest, most direct evidentiary support `token-split-reason.cjs`'s own vocabulary
distinguishes for `DISPATCH_INTERRUPTED_UNREADABLE` ("NEITHER the journal NOR any local parent-session
transcript attributes anything to this dispatch at all"), and specifically NOT `TRANSCRIPT_GONE` (which
requires attribution to have SUCCEEDED — a notification actually found, naming the Task, pointing at a
now-missing file; no notification can ever be found in a parent session that itself never existed on
this machine) and NOT `ATTRIBUTION_UNRESOLVABLE` (which requires the parent session and its own
`subagents/` siblings to be "demonstrably still on disk" — the opposite of what is true here).

**Every one of #6's 8 entries, #14's 4 entries, and #60's 5 entries earns `dispatch-interrupted-
unreadable`, on this one shared piece of evidence** (the machine's own earliest surviving transcript
postdates all three Tasks' own closes) rather than 17 separate per-entry investigations — the evidence
is Task-level (no session from that era exists at all), so it applies uniformly to every entry those
three Tasks carry, not because "the last batch got that reason" but because the SAME underlying fact
(no local transcript predates 2026-08-07T20:19:49Z) independently determines all 17.

## Plan — what the Architect's `--write` pass still needs to do

1. `node tooling/apply-measured-token-splits.cjs --host <host> --project
   kekrop-lab/agent-core/instructions --target 509 --transcripts-dir <local transcripts dir> --write` —
   writes #509 seq1's own measured split (tokens=608,234, re-derived by the miner at write time, not
   copied from this document).
2. `--mark-unresolved 6=dispatch-interrupted-unreadable --mark-unresolved
   14=dispatch-interrupted-unreadable --mark-unresolved 60=dispatch-interrupted-unreadable` — one call
   per report (`tokensUnavailable` is report-level, covering all of that report's own unmeasured entries
   in one write), each on `--target 6`/`--target 14`/`--target 60` respectively (no local transcript
   exists to re-mine for any of them, so no `--transcripts-dir` scan can change their outcome — the flag
   is still required by the script's own CLI shape, but no candidate will ever be found for these three).
3. Re-run `tooling/report-completeness-oracle.cjs` project-wide (no `--task` filter) afterward — done
   when it reports `entry-unmeasured-no-reason count=0` for the whole project, closing this Task's own
   "Done when" in full, not only Population 1's own slice of it.

## After — EXECUTED (the Architect's own `--write` pass, rework round 3)

The plan above ran exactly as written, from the main checkout, `errors=0`:

* **#509 seq1 received its measured split** via `unattributed-time-match`, **tokens=608,234** — the
  identical value this document's own reproduction and the Architect's own dry run both produced
  independently, re-derived by the miner at write time, not copied from this document.
* **#6, #14, and #60 each received `tokensUnavailable: dispatch-interrupted-unreadable`**, covering
  their own 17 entries between them (8 + 4 + 5).

This closes Population 2 in full: every one of the 18 entries this population's own "Before" measured
now carries either a measured split or a recorded reason.

---

# Project-wide end state — the oracle, after BOTH write passes

`node tooling/report-completeness-oracle.cjs --host <host> --project kekrop-lab/agent-core/instructions`
(project-wide, no `--task` filter), run after Population 2's own write pass, verbatim:

```
tasks_seen=464  tasks_with_finalized_report=438  shadowed_tasks=0  multiple_finalized_notes=0
ENTRY_CLASS  entry-complete                              1367
ENTRY_CLASS  entry-unmeasured-with-reason                 252
REPORT_CLASS report-clean                                 352
REPORT_CLASS report-zero-dispatches-legitimate              9
REPORT_CLASS report-mixed                                   8
REPORT_CLASS report-zero-dispatches-real-diff-explained      9
REPORT_CLASS report-fully-unmeasured                       60
RECONCILE    fully_unmeasured=60  mixed=8  incomplete_population=68
```

**The `entry-unmeasured-no-reason` class is absent from this output entirely — this Task's own
Definition of Done for this project, met by measurement, not by assumption.** The whole arc, so a reader
sees the trajectory rather than only the final zero:

| When | `entry-unmeasured-no-reason` | Scope of that reading |
|---|---:|---|
| Before this Task (Population 1's own "Before") | 17 | SCOPED — `--task` filter over the 15 reports Issue #537 named only; Population 2 was not yet known to exist |
| After Population 1's own `--write` pass | 18 | PROJECT-WIDE — the FIRST unfiltered run this Task made. Population 1's own 17 are gone from this count (all closed); the 18 shown here is Population 2's own FULL count, invisible until an unfiltered run was ever made — an unrelated population, not "17 plus one more" |
| After Population 2's own `--write` pass | **0** | PROJECT-WIDE — Population 2's own 18 entries closed; nothing else project-wide was ever left unmeasured-with-no-reason |

**The surviving `incomplete_population=68` (60 `report-fully-unmeasured` + 8 `report-mixed`) is the
honest END STATE, not an unexplained gap.** `report-mixed`/`report-fully-unmeasured` describe
measured-vs-unmeasured, never explained-vs-unexplained — a report lands in one of these two classes the
instant it carries even one entry that is not `entry-complete`, whether that entry is a recorded-reason
`entry-unmeasured-with-reason` or a genuinely silent `entry-unmeasured-no-reason`. Every entry across all
68 of these reports is now the former, never the latter (252 `entry-unmeasured-with-reason` project-wide,
`entry-unmeasured-no-reason` at zero) — a recorded, machine-readable reason from `tools/lib/token-split-
reason.cjs`'s own closed set on every one, not silence. This 68 is NOT this Task's own population: this
Task's own 11 reports sit inside it (8 from Population 1, now `report-mixed` — each carries a genuine mix
of measured and `dispatch-interrupted-unreadable` entries; 3 from Population 2, now
`report-fully-unmeasured` — #6/#14/#60 carry no measured entry at all), alongside the much larger,
already-closed 61-report `tokensUnavailable` population Tasks #540/#542 finished before this Task ever
started. Reading `68` as a failure here would be exactly the "plausible-looking number" mistake Issue
#537 exists to prevent, in the opposite direction: the number that actually matters,
`entry-unmeasured-no-reason`, is the one that reached zero.

## Final tally — the whole of Task #545, both populations

**14 entries recovered (a real measured split) vs. 26 entries recorded-unrecoverable
(`dispatch-interrupted-unreadable`), across 11 reports, both populations combined:**

| | Population 1 (15 mixed reports) | Population 2 (project-wide all-null residual) | Total |
|---|---:|---:|---:|
| Reports touched | 14 (#516 already clean before this Task) | 4 | 18 |
| Entries recovered (measured split written) | 13 (8 newly recovered + 5 arithmetic corrections to the #492 overwrites) | 1 (#509 seq1) | **14** |
| Entries recorded-unrecoverable (`dispatch-interrupted-unreadable`) | 9, across 8 reports | 17, across 3 reports (#6, #14, #60) | **26**, across 11 reports |

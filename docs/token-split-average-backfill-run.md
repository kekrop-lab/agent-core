# Token-split average backfill — method, populations and commands (Task #552)

Plan for the Architect's own dry-run-then-write pass, for the LAST Task under Issue #537. Written by a
dispatched Coder session, which holds no write-capable credential for this repair-tool family (`tooling/
apply-token-split-averages.cjs`, `tooling/apply-legacy-scalar-token-split.cjs` are both Classified
`architect-only` and are refused — including a dry run — from a dispatched worktree, per `docs/
decisions/tooling-execution-contexts.md`'s "Architect-only execution tier"). **Two different sourcing
paths feed the three lists below, and they are not interchangeable — see §5.0, rework r2, for why one of
them turned out to understate its own population by an order of magnitude.** `kekrop-lab/kekrop-
framework/back/core` and `kekrop-lab/dashboards/dashboard` (§5.2/§5.3) are derived from `docs/
sibling-projects-token-split-repair-run.md` (Task #546) and independently confirmed against a live
`report-completeness-oracle.cjs` run the Architect performed directly. `kekrop-lab/agent-core/
instructions` (§5.1) is NOT derived from `docs/residual-token-split-repair-run.md` (Task #545) at all any
more — it is the Architect's own live oracle output, pasted verbatim into this document, cross-checked
against a live dry run of `apply-token-split-averages.cjs` run over exactly that list. The **After**
section is intentionally left for the Architect's own write pass, the same convention `docs/residual-
token-split-repair-run.md` and `docs/sibling-projects-token-split-repair-run.md` already established.

## 1 — The decision this pass executes, quoted in full (Task #552's own description)

Part one, verbatim: *«Если не восстановимо — запиши средние значения. Это моё решение. Оно твердо и не
изменится».* ("If it cannot be recovered, write average values. This is my decision. It is firm and will
not change.")

Part two, verbatim, stated later and BOUNDING part one — never a softening of it: *«Усреднение — это
только для нашего репо и для бэкфилла. После того, как мы починим подсчет токенов — оно уже будет не
нужно. И если вдруг там не получится записать токены — то тогда там будет null, а не среднее. Но это
только после всех починок».* ("Averaging is only for our repo and for the backfill. Once we fix the
token counting it will no longer be needed. And if tokens genuinely cannot be recorded there, it will be
null, not an average. But that is only after all the fixes.")

**What this pass does NOT do, stated as plainly as what it does:** it does not change
`report_finalize`, it does not retire any value from `tools/lib/token-split-reason.cjs`'s closed
vocabulary, and it does not authorize averaging for any Task or project outside the three named
populations below. A genuinely unresolvable dispatch on a FRESH report, once the counting fixes
(#548/#550/#551/#554) have landed, still records `null` plus its reason — exactly as today.

## 2 — The method, decided and defended (not inherited from Task #508)

**Population: (project, role, kind), never role alone.** Task #508's own original script grouped its
measured corpus by role only, blending an `initial` round and its own immediately-following `rework`
round into one mean. `dispatches[].kind` is not incidental variation — on this project's own measured
history (`docs/residual-token-split-repair-run.md`) an initial round and its own rework round can differ
by an order of magnitude or more. Blending them produces a number implausible for either shape. This
pass groups by `(role, kind)` instead — see `tooling/mcp-gitlab/tools/lib/token-split-average-corpus.cjs`'s
own header, "WHY A GROUP IS (project, role, kind)", for the full argument. Corpus scope stays
PROJECT-ONLY, unchanged from Task #508's own defended reason: a blended, cross-project average would mix
each project's own distinct codebase/review shape into the others'.

**From which measured entries:** every `dispatches[]` entry on the SAME project's own closed Tasks whose
finalized report carries a full, complete six-field split (`input`/`output`/`cache_read`/`cache_write`/
`cache_write_1h`/`tokens`, all non-null) — and, critically, that was never ITSELF a computed fill from an
earlier pass (Task #508's own rework-r1 contamination fix, generalized to both markers this Task adds —
see §4 below). `tokens` is never averaged directly: it is recomputed as
`input + output + cache_read + cache_write` from the rounded components, so a written average still
satisfies the same invariant a real measurement does.

**The small-sample rule — a hard floor, not a hedge.** `MIN_SAMPLE_SIZE = 5`. A `(role, kind)` group
with fewer than 5 measured entries gets **no average at all** — it is reported by name (Task, seq, role,
kind, the group's own actual `n`) in the SAME "skipped" shape a genuinely empty group already used, never
degraded to a lower-confidence number nobody asked for. 5 was chosen because a sample of 1-4 lets one
atypical dispatch swing the mean by its own entire value with nothing to counterbalance it — a worse
epistemic position than the honest `dispatch-interrupted-unreadable` state this backfill exists to
improve on — while a materially higher floor (e.g. 20) would leave a role this project genuinely uses
rarely (`runner`, `tech-writer`) without an average forever, on any project, defeating the backfill for
exactly the population that most needs it. See `tools/lib/token-split-average-corpus.cjs`'s own header,
"WHY A MINIMUM SAMPLE SIZE EXISTS, AND WHY IT IS 5", for the full defence.

**The legacy-scalar entries get a different, strictly better branch — separate code, never the same
target check.** A legacy-scalar entry (Task #550's own `isLegacyScalarOnly` shape) already carries a
REAL, measured `tokens` grand total; only its five-way breakdown is missing. Filling it with a plain
average would discard a real number the project already has in favour of a synthetic one it does not
need. `tooling/apply-legacy-scalar-token-split.cjs` instead splits the KNOWN total proportionally, by
the SAME `(role, kind)` group's average RATIOS (never its raw values), using the largest-remainder
method so the four written fields sum to EXACTLY the known total — never approximated. `tokens` itself
is never touched by this script. This is a genuinely separate code path (a separate file, sharing only
the corpus/averaging library both scripts build on), never a second branch bolted onto the plain-average
script's own target check — see that script's own header, "WHY THIS IS A SEPARATE SCRIPT".

## 3 — How an averaged value stays identifiable (the condition that makes this reversible)

Every value either script writes carries a distinct, greppable `corrections[]` marker — never the same
one, and never silently indistinguishable from a real measurement at the field level, the exact
Task #508 gap this pass closes (that pass produced 106 such records with nothing telling them apart from
a measurement):

* **Plain average** (`apply-token-split-averages.cjs`): `COMPUTED AVERAGE, NOT A MEASUREMENT`, naming
  the seq, role, kind, and the sample size (`n`) the mean was drawn from.
* **Legacy-scalar ratio split** (`apply-legacy-scalar-token-split.cjs`): `LEGACY-SCALAR RATIO SPLIT, NOT
  A MEASUREMENT`, naming the seq, role, kind, the known total preserved exactly, and the resulting
  per-field split.

`tooling/report-completeness-oracle.cjs` (Task #543's own Definition-of-Done instrument) now detects
both markers directly — via the SAME marker-detection function (`seqSetForMarker`) both scripts already
use to keep a computed fill out of their own corpus, never a second, independently-typed detector — and
classifies accordingly, at BOTH levels:

* **Entry level:** `entry-averaged` / `entry-legacy-scalar-averaged`, never folded into plain
  `entry-complete`.
* **Report level:** a report where every entry is covered (real or computed) but NOT every entry is a
  real measurement reads as `report-clean-with-averages` — kept out of plain `report-clean`, so that
  class never widens to mean anything other than "every entry here is a real measurement".

A future maintainer asking "which of these numbers were real" gets an answer from the classification
itself, not only from reading a `corrections[]` reason string by hand.

## 4 — Every shipped header corrected (no stale "no averages, ever" claim left standing)

* `tooling/apply-token-split-averages.cjs` — its own header now states the unlock is bounded TWICE
  (Task #508's original 70 reports, and this Task's own three named populations below), never a standing
  permission, and restates the go-forward rule (null + reason, never an average, once the counting fixes
  land) as unchanged and prominent.
* `tooling/apply-measured-token-splits.cjs` — its own header used to assert `apply-token-split-
  averages.cjs` "must stay [bound to Task #508]", which this Task's own second, separately-named
  decision would have made stale. Corrected to say the averaging script's scope is bound by EXPLICIT,
  named decisions (now two), never a general permission — while restating that THIS script (the
  measured-value one) is and stays unaffected either way.
* `tooling/restore-missing-dispatches.cjs` and `tooling/remine-report-fields.cjs` — their own
  `NO AVERAGES, NO PLAUSIBLE FILLS` headers were checked and left UNCHANGED on purpose: neither is about
  the token-split populations this Task covers. `restore-missing-dispatches.cjs` answers a categorically
  different question (an EMPTY `dispatches[]` array on a report with a real diff — nothing to average a
  breakdown of at all); `remine-report-fields.cjs`'s rule is about `route`/`timing`/`pipelines`/`code`
  mining, a different field family entirely, where "average" has no defensible meaning (there is no
  plausible "average pipeline duration" to substitute for one GitLab genuinely never measured). Widening
  either would be exactly the "no evidence this rule needs to change" mistake Issue #537 warns against in
  the other direction.

## 5 — The three populations and their per-project commands

All three populations already carry a recorded reason today (`dispatch-interrupted-unreadable`, or — for
the legacy-scalar entries — nothing yet, since no existing tool could write one for an all-legacy-scalar
report before this Task, per `docs/sibling-projects-token-split-repair-run.md` §6). This pass converts
them, never re-measures whether they are recoverable — that question is already closed.

### 5.0 — Derivation method (read this before trusting any list below — rework r2 supersedes rework r1's own method note)

**Rework r1's mistake (kept here, not deleted, because the lesson from r2 below is bigger and this one
is still real): §5.3's first version listed `dashboards/dashboard --target 50` as a plain-average
target, derived from `docs/sibling-projects-token-split-repair-run.md` §2's own "Before" table alone**
(the per-Task list of seqs that were unmeasured-no-reason BEFORE that Task's own write pass ran). That
table is the wrong source for "what still needs averaging today": §3 of the SAME document records that
Task #50 seq1 was RECOVERED by a genuine measurement during that pass, and §7's own "After" section
confirms it was written. Fixed by reading the document's own "After" section instead of "Before", with
an arithmetic reconciliation — correct for `kekrop-framework/back/core` and `dashboards/dashboard`
(§5.2/§5.3 below still use it), but this method has a SECOND, larger failure mode r2 below found on the
third project.

**Rework r2's mistake, the one that actually matters here, stated as plainly as the fix.** §5.1's
rework-r1 version derived `kekrop-lab/agent-core/instructions`'s own population from `docs/residual-
token-split-repair-run.md`'s own "After" sections too — reading them correctly, by the r1 method, and
still landing on the WRONG number: 11 Tasks, 26 entries, against an ACTUAL live-measured population of
**69 Tasks, 253 entries** — an order of magnitude off. The r1 method was not merely mis-executed here; it
was aimed at the wrong SOURCE from the start. Task #552's own description names this project's
population as *"26 entries already carrying a recorded reason (Task #545)"* — that sentence describes
the entries Task #545 ITSELF produced, never a claim that #545 is this project's ONLY source of such
entries. This project accumulated the rest earlier, through the Task #540/#542-era passes and the
61-report `tokensUnavailable` population before those — history `docs/residual-token-split-repair-
run.md` documents for its OWN scope but was never asked to enumerate exhaustively, because closing its
own two named populations was that Task's whole job. Reading it as "the project's total current
population" was the error — a predecessor repair-Task's own run record describes what THAT Task did, not
a standing census of "everything this project currently carries with a recorded reason"; only a fresh
census can answer that question, and a fresh census means a live oracle run, not a document.

**The rule now, replacing rework r1's own rule above:** every list in §5.1–§5.3 is the LIVE
`report-completeness-oracle.cjs` output the Architect ran directly against all three projects (2026-09-06,
this rework round), for `kekrop-lab/agent-core/instructions` additionally cross-checked against a live
dry run of `apply-token-split-averages.cjs` over exactly the oracle's own 69-Task list (`targets=69
errors=0`) — never a predecessor document's own scope, and never a document's own "After" section taken
as if it were a present-tense census. `kekrop-framework/back/core` and `dashboards/dashboard`'s own lists
were independently reconfirmed against this SAME live oracle run and came back identical to the
document-derived lists rework r1 already produced (no change needed for either) — the document-derived
method was not universally wrong, it was wrong specifically where a predecessor Task's own scope was
narrower than "this project's total population", which happened to be true only for `agent-core/
instructions`. A dispatched Coder session still holds no credential the oracle or the write-capable
scripts will accept (`architect.pat`/`agent.pat` only, Coder deliberately excluded) — every number in
§5.1 below is the Architect's own pasted output, not independently re-derivable by this session; the
arithmetic reconciliation is still shown so a reader can verify the ARITHMETIC without needing the
credential, even though the SOURCE FACTS themselves came from the Architect.

### 5.1 — This project (`kekrop-lab/agent-core/instructions`), 253 entries, 69 Tasks (live oracle run, rework r2 — NOT Task #545's own 26)

**Derivation — the live oracle output, verbatim, `entry-unmeasured-with-reason` class, `iid:entries`:**

```
4:7 6:8 7:4 8:4 14:4 17:2 18:5 19:4 20:4 21:4 22:4 23:4 25:6 26:4 27:4 28:4 29:4 30:1
33:9 40:4 41:6 42:4 43:2 44:5 45:4 46:4 48:2 49:4 50:2 51:4 60:5 66:4 67:4 68:7 69:4
71:5 72:4 73:4 74:4 75:8 78:2 79:4 84:4 85:2 87:3 88:2 90:5 91:2 92:3 94:4 95:2 96:2
99:4 101:4 109:2 116:7 118:5 119:2 120:4 125:4 193:1 450:1 451:1 454:1 456:1 457:2
458:1 463:1 548:1
```

**Arithmetic reconciliation:** 69 `iid:entries` pairs listed — counting them directly: 18 in row 1
(`4,6,7,8,14,17,18,19,20,21,22,23,25,26,27,28,29,30`) + 17 in row 2
(`33,40,41,42,43,44,45,46,48,49,50,51,60,66,67,68,69`) + 17 in row 3
(`71,72,73,74,75,78,79,84,85,87,88,90,91,92,94,95,96`) + 17 in row 4
(`99,101,109,116,118,119,120,125,193,450,451,454,456,457,458,463,548`) = 69 Tasks exactly. Summing the
`:entries` values the same way: row 1 = 77, row 2 = 74, row 3 = 60, row 4 = 42; 77+74+60+42 = **253**,
matching the oracle's own stated total exactly. None of these 69 carries a legacy-scalar entry — this
project's own residual is exclusively the plain-average shape (Task #550's population is confined to the
two sibling projects — see §5.2/§5.3 below).

**Confirmed against a live dry run of this Task's own script, not merely the oracle's read-only count.**
The Architect ran `apply-token-split-averages.cjs` (no `--write`) over exactly these 69 targets from the
main checkout: `targets=69 errors=0`, **252 of 253 entries planned for fill, 1 named skip** — the dry run
independently agrees with the oracle's own 253 to within the ONE entry this pass cannot average at all
(see below), never silently absorbing it into a rounder-looking number.

**The measured corpus, per `(role, kind)`, exactly as the dry run printed it:**

| role | kind | n | tokens (sum) |
|---|---|---:|---:|
| coder | initial | 276 | 14,099,202 |
| reviewer | initial | 321 | 4,062,779 |
| coder | rework | 239 | 10,671,151 |
| reviewer | rework | 235 | 3,142,537 |
| devops | initial | 40 | 12,895,078 |
| devops | rework | 41 | 11,183,621 |
| tech-writer | rework | 27 | 1,883,307 |
| tech-writer | initial | 17 | 2,473,614 |

Every one of these 8 cells clears `MIN_SAMPLE_SIZE=5` comfortably — `tech-writer/initial` is the
smallest, at `n=17`, still more than 3× the floor. `smallSamples` came back EMPTY on this run: not one
existing cell was too small. The `MIN_SAMPLE_SIZE` mechanism's OTHER job — refusing to average a cell
that does not exist at all — is what actually fires here: **the single skip is `#457` seq2,
`role="runner" kind="rework"`, reason `no measured corpus for role="runner" kind="rework" on this
project`.** This project has never dispatched Runner at all (`AGENTS.md` Part 2 §3: "Runner has had no
work here so far") — the cell is ABSENT, not small, a distinct fact `computeGroupAverages` already
represents distinctly (a zero-entry group is excluded from both `averages` and `smallSamples`, never
counted as a "sample too small" case). This is worth a sentence on its own because it corrects a
specific expectation stated earlier in this Task's own thread: the binding constraint on this project
turned out to be an ABSENT cell (zero MEASURED `(runner, rework)` entries), not a SMALL one (a
rare-but-used role falling short of the floor) — the reasoning that a rare role is where this bites
held; which specific role did not.

**Correction (Task #557, after this Task closed):** the reason quoted above — "this project has never
dispatched Runner at all" — is itself false, and the `AGENTS.md`/`workflow_overrides.md` sentence it
quoted has since been corrected to match. The local Claude Code transcript shows `#457` seq2 was a
genuine, one-off, non-isolated Runner probe dispatch (2026-09-02) — the same measurement
`field-notes.md` §7 already records — never an unused role. This does not change the averaging
conclusion above: that one entry still carries no MEASURED token split
(`dispatch-interrupted-unreadable`), so the `(runner, rework)` cell is still genuinely empty and still
the single named skip — only the stated REASON for the absence was wrong, not the absence itself.

**End figures for this project, stated separately, never as one "covered" number:** of the 253 entries
in the `entry-unmeasured-with-reason` population, **252 will be averaged** (a `COMPUTED AVERAGE, NOT A
MEASUREMENT` fill) and **1 will remain skipped** (named, with its own reason, never silently dropped or
degraded) — on top of whatever this project's own `entry-complete` count already is (the corpus table
above; a live oracle re-run after `--write` states the post-pass total exactly, see §6).

```
node tooling/apply-token-split-averages.cjs --host <host> --project kekrop-lab/agent-core/instructions \
  --target 4 --target 6 --target 7 --target 8 --target 14 --target 17 --target 18 --target 19 \
  --target 20 --target 21 --target 22 --target 23 --target 25 --target 26 --target 27 --target 28 \
  --target 29 --target 30 --target 33 --target 40 --target 41 --target 42 --target 43 --target 44 \
  --target 45 --target 46 --target 48 --target 49 --target 50 --target 51 --target 60 --target 66 \
  --target 67 --target 68 --target 69 --target 71 --target 72 --target 73 --target 74 --target 75 \
  --target 78 --target 79 --target 84 --target 85 --target 87 --target 88 --target 90 --target 91 \
  --target 92 --target 94 --target 95 --target 96 --target 99 --target 101 --target 109 --target 116 \
  --target 118 --target 119 --target 120 --target 125 --target 193 --target 450 --target 451 \
  --target 454 --target 456 --target 457 --target 458 --target 463 --target 548
# (dry run first, as this family's own convention prescribes — the Architect's own dry run already ran
# clean once, per the derivation above: targets=69 errors=0, 252 filled, 1 named skip. Re-running it
# immediately before --write costs nothing and confirms nothing drifted between rounds.)

node tooling/apply-token-split-averages.cjs --host <host> --project kekrop-lab/agent-core/instructions \
  --target 4 --target 6 --target 7 --target 8 --target 14 --target 17 --target 18 --target 19 \
  --target 20 --target 21 --target 22 --target 23 --target 25 --target 26 --target 27 --target 28 \
  --target 29 --target 30 --target 33 --target 40 --target 41 --target 42 --target 43 --target 44 \
  --target 45 --target 46 --target 48 --target 49 --target 50 --target 51 --target 60 --target 66 \
  --target 67 --target 68 --target 69 --target 71 --target 72 --target 73 --target 74 --target 75 \
  --target 78 --target 79 --target 84 --target 85 --target 87 --target 88 --target 90 --target 91 \
  --target 92 --target 94 --target 95 --target 96 --target 99 --target 101 --target 109 --target 116 \
  --target 118 --target 119 --target 120 --target 125 --target 193 --target 450 --target 451 \
  --target 454 --target 456 --target 457 --target 458 --target 463 --target 548 \
  --write
```

### 5.2 — `kekrop-lab/kekrop-framework/back/core`, 38 plain-average entries + 23 legacy-scalar entries

**Derivation.** `docs/sibling-projects-token-split-repair-run.md`'s own §9 summary tally states
"`kekrop-framework/back/core` | 39 | 1 (#251 seq7) | 38 (37 mined-unresolved + 1 pre-dates-transcript:
#186 seq1) | 23" — of the ORIGINAL 39 unmeasured-no-reason entries, exactly ONE (`#251` seq7) was
recovered by mining; **38 genuinely remain**, not 39. §3's own per-seq unresolved list names all 37 of
the mined-unresolved ones explicitly: `#233 seq3; #242 seq2,4,5,6,7; #243 seq3,4; #245 seq3,5,6,7; #246
seq3,4,6,7,8,9; #248 seq3,4,5,6; #249 seq6,7; #251 seq3,5,8; #259 seq4; #263 seq5,6; #264 seq7; #265
seq2; #273 seq3,4; #278 seq7; #295 seq6,7`, plus `#186 seq1` (pre-dates-transcript, named separately in
the same section) for the 38th. The After section confirms the write pass actually executed exactly this
outcome: "`#251` seq7's recovered split was written, `#295` seq4's wrong stored value was corrected...,
and every other target's remaining unresolved entries were marked `dispatch-interrupted-unreadable`" —
`#251` itself is NOT excluded from the target list (its OWN seq7 was recovered, but its seq3/5/8 remain
unresolved and still need averaging), and the #245 session-overlap `WARN` in the same section resulted
in `#245` receiving the SAME `dispatch-interrupted-unreadable` mark as every other still-unresolved
target, never a partial recovery.

**Arithmetic reconciliation:** the 16 distinct Task iids named across the 37-seq list plus `#186` are
`233, 242, 243, 245, 246, 248, 249, 251, 259, 263, 264, 265, 273, 278, 295, 186` — 16 Tasks. Summing each
Task's own seq count from the list above (1+5+2+4+6+4+2+3+1+2+1+1+2+1+2 = 37) plus `#186`'s own 1 = 38,
matching the §9 total exactly. **This document's own first version already had this list right** — the
rework-r1 correction (§5.3 below) applies only to the dashboard list; this section is kept unchanged,
restated here with its own arithmetic shown, per this Task's own "show the derivation" instruction.

**Plain average** (16 Tasks — the same 16 `docs/sibling-projects-token-split-repair-run.md` §7 already
executed a `dispatch-interrupted-unreadable` write pass over; `#165/#187/#188` are deliberately EXCLUDED
here — see the legacy-scalar command below, they carry no plain-unmeasured entry at all):

```
node tooling/apply-token-split-averages.cjs --host <host> --project kekrop-lab/kekrop-framework/back/core \
  --target 233 --target 242 --target 243 --target 245 --target 246 --target 248 --target 249 \
  --target 251 --target 259 --target 263 --target 264 --target 265 --target 273 --target 278 \
  --target 186 --target 295

node tooling/apply-token-split-averages.cjs --host <host> --project kekrop-lab/kekrop-framework/back/core \
  --target 233 --target 242 --target 243 --target 245 --target 246 --target 248 --target 249 \
  --target 251 --target 259 --target 263 --target 264 --target 265 --target 273 --target 278 \
  --target 186 --target 295 \
  --write
```

**Legacy-scalar ratio split — derivation.** Unlike the plain-average population above, NONE of the 37
legacy-scalar entries (either project) were ever candidates for mining recovery: §6 of the sibling
document states directly, for all 7 legacy-scalar-carrying Tasks group-wide, "categorically unrecoverable
from local transcripts — every one of the 7 Tasks that carry them ... closed BEFORE either project's own
earliest surviving local session transcript", confirmed both by date arithmetic and by the mining tool
itself returning zero candidates when actually run against them. There is therefore no "Before vs.
After" recovery gap to re-check for this population the way the plain-average lists above needed (the
§5.3 rework-r1 correction below is a plain-average-only fix, for exactly this reason) — the per-Task seq
breakdown in §2 of that document IS the current, unrecovered state, unchanged since. 4
Tasks: `#165` all 10 seqs, `#186` seq 2-7 (6 entries), `#187` all 5 seqs, `#188` both seqs — 10+6+5+2 =
23 entries total, matching §1's own "23 in kekrop-framework/back/core" tally exactly:

```
node tooling/apply-legacy-scalar-token-split.cjs --host <host> --project kekrop-lab/kekrop-framework/back/core \
  --target 165 --target 186 --target 187 --target 188

node tooling/apply-legacy-scalar-token-split.cjs --host <host> --project kekrop-lab/kekrop-framework/back/core \
  --target 165 --target 186 --target 187 --target 188 \
  --write
```

`#186` deliberately appears in BOTH commands — it carries one plain-unmeasured entry (seq1) AND six
legacy-scalar entries (seq2-7); each script only ever touches the shape it targets, so running both
against the same Task is the correct, non-conflicting way to close it in full. Order between the two
commands does not matter — each script's own corpus scan excludes the OTHER script's computed fills via
the shared marker-exclusion rule, so a fill written by one never contaminates the other's corpus
regardless of which runs first.

### 5.3 — `kekrop-lab/dashboards/dashboard`, 6 plain-average entries + 14 legacy-scalar entries (CORRECTED, rework r1)

**Derivation — this is the list the Reviewer's own Major finding corrected.** `docs/sibling-projects-
token-split-repair-run.md`'s own §9 summary tally: "`dashboards/dashboard` | 7 | 1 (#50 seq1) | 6 (5
mined-unresolved + 1 pre-dates-transcript: #6 seq4) | 14" — of the ORIGINAL 7 unmeasured-no-reason
entries, exactly ONE (`#50` seq1) was recovered by mining; **6 genuinely remain**, not 7. §3 names the 5
mined-unresolved ones explicitly ("5 stay UNRESOLVED: `#20` seq5; `#22` seq4; `#36` seq2; `#40` seq2;
`#74` seq2"), and the report-fully-unmeasured mining pass names the 6th ("`#6`'s 5 (4 legacy-scalar +
seq4 unmeasured-no-reason) ... resolves `unresolved`" — i.e. `#6` seq4 specifically, the ONE
plain-unmeasured entry on that otherwise all-legacy-scalar report). The After section confirms this
outcome directly: "`#50` seq1's recovered split was written, and every OTHER target's remaining
unresolved entries were marked `dispatch-interrupted-unreadable`" — `#50` is written OUT of the
residual by that same sentence, never left carrying the reason. The project-wide oracle re-run in the
same document's own §"After" table reports `entry-unmeasured-with-reason 6` for `dashboards/dashboard`,
not 7 — the live, machine-measured confirmation of the same fact.

**Arithmetic reconciliation:** `20, 22, 36, 40, 74` (1 entry each, the 5 mined-unresolved) plus `6` (its
own seq4) = 6 Tasks, 6 entries — matching the §9 tally exactly. `50` is NOT a target for this script at
all — it already carries a complete, real, measured six-field split and running `apply-token-split-
averages.cjs --target 50` today would be a harmless no-op (`reportHasAnyUnmeasuredTarget` finds nothing
to fill), but naming it in a live `--write` command the Architect is about to run against real data is
exactly the "plausible-but-wrong number" class this Issue exists to catch, per the Reviewer's own
finding — dropped here rather than left as an inert-but-wrong entry.

**Plain average** (6 Tasks, corrected — `#50` dropped, see derivation above):

```
node tooling/apply-token-split-averages.cjs --host <host> --project kekrop-lab/dashboards/dashboard \
  --target 20 --target 22 --target 36 --target 40 --target 74 --target 6

node tooling/apply-token-split-averages.cjs --host <host> --project kekrop-lab/dashboards/dashboard \
  --target 20 --target 22 --target 36 --target 40 --target 74 --target 6 \
  --write
```

**Legacy-scalar ratio split — derivation.** Same reasoning as §5.2's own legacy-scalar derivation above:
§6 of the sibling document's "categorically unrecoverable" finding covers this project's own legacy-
scalar-carrying Tasks too (`#2, #3, #4, #6, #7`, all closed 2026-08-06, before this project's own
earliest surviving local transcript 2026-08-08T17:47:55Z) — no mining recovery ever touched this
population, so §2's own per-Task breakdown is still the current state. 5 Tasks: `#2` all 6 seqs, `#3`
both seqs, `#4` its one seq, `#6` seq 1/2/3/5 (4 entries — its 5th dispatch, seq4, is the PLAIN-unmeasured
entry already accounted for in the plain-average list above, never double-counted here), `#7` its one
seq — 6+2+1+4+1 = 14 entries total, matching §1's own "14 in dashboards/dashboard" tally exactly:

```
node tooling/apply-legacy-scalar-token-split.cjs --host <host> --project kekrop-lab/dashboards/dashboard \
  --target 2 --target 3 --target 4 --target 6 --target 7

node tooling/apply-legacy-scalar-token-split.cjs --host <host> --project kekrop-lab/dashboards/dashboard \
  --target 2 --target 3 --target 4 --target 6 --target 7 \
  --write
```

`#6` appears in both commands for the identical reason `#186` does in §5.2.

## 6 — Verification after every write pass above

Re-run `tooling/report-completeness-oracle.cjs` against all three projects (the `--group kekrop-lab`
mode covers all of them in one call). **State the end figures separately — measured / averaged / still
skipped — never as one "covered" number**, per this Task's own instruction; folding them together is
exactly the kind of collapse that let Task #508's own 106 unmarked averages, and this very document's
own two mis-derived populations, go unnoticed as long as they did.

**`kekrop-lab/agent-core/instructions` — the one project with a real, live-measured figure already, not
merely an expectation:**

* **Measured (`entry-complete`, unaffected by this pass):** whatever the oracle already reports before
  `--write` — this pass adds nothing to this count and removes nothing from it.
* **Averaged (`entry-averaged`, NEW after `--write`):** **252** — every one of the 253 entries in §5.1's
  own population EXCEPT the one named skip.
* **Still skipped (`entry-unmeasured-with-reason`, survives `--write` unchanged for this one entry):**
  **1** — `#457` seq2, `role="runner" kind="rework"`, an ABSENT cell (zero MEASURED `(runner, rework)`
  entries on this project — **corrected by Task #557:** the entry is a genuine one-off Runner probe
  dispatch, not evidence Runner was never used here; only its token split was never measured), never a
  small one. `entry-unmeasured-no-reason` stays at 0 (unchanged — this entry
  already carries `dispatch-interrupted-unreadable`; the plain-average script never touches a report's own
  `tokensUnavailable` field, so this one entry keeps exactly the reason it already had, never a second,
  competing one).

**`kekrop-lab/kekrop-framework/back/core` and `kekrop-lab/dashboards/dashboard` — expectations, not yet
measured this way; state the ACTUAL dry-run corpus/skip figures here once the Architect has them, the
same way §5.1 now does:**

* `entry-legacy-scalar-no-split` reaches 0 on both — UNLESS a `(role, kind)` group's sample is too small
  or absent to clear `MIN_SAMPLE_SIZE`, in which case the surviving count is exactly the entries the
  printed dry-run output names as "sample too small" or "no corpus" before `--write` is ever run; that is
  the deliberate, honest end state this pass produces, not a gap. §5.1's own experience above is the
  concrete proof this can genuinely happen (1 of 253) even on a project with a large, comfortably-sized
  corpus — these two smaller sibling projects deserve the identical live check, not an assumption of
  zero skips just because agent-core's own skip count was small.
* `entry-averaged` and `entry-legacy-scalar-averaged` appear as NEW, non-zero counts on both, up to 38 +
  23 (`kekrop-framework/back/core`) and 6 + 14 (`dashboards/dashboard`) respectively, LESS however many
  entries their own dry runs name as skipped — fill in the exact figures here once measured, the same way
  §5.1 replaced its own estimate with a measured one.

## After — EXECUTED (the Architect's own dry-run-then-write pass, rework r3)

All six commands in §5.1-§5.3 ran exactly as planned, `errors=0` on every one.

### The write itself — filled, per pass, exactly matching §5's own stated counts

| Pass | Project | Filled | Skipped |
|---|---|---:|---|
| Plain average | `kekrop-lab/agent-core/instructions` | 252 | 1 — `#457` seq2, `role="runner" kind="rework"`, absent cell |
| Plain average | `kekrop-lab/kekrop-framework/back/core` | 38 | 0 |
| Plain average | `kekrop-lab/dashboards/dashboard` | 6 | 0 |
| Legacy-scalar ratio split | `kekrop-lab/kekrop-framework/back/core` | 23 | 0 |
| Legacy-scalar ratio split | `kekrop-lab/dashboards/dashboard` | 14 | 0 |

**333 entries filled, 1 named skip** — exactly the 334-entry total §5's own populations named, no more
and no fewer.

### The small-sample rule fired on live data, not merely in theory (§5.1's own single skip is not the
only proof of this — record both)

The Architect also dry-ran the two sibling-project plain-average targets before writing them (the item
§6 above had left open): `kekrop-framework/back/core` 0 skips, `dashboards/dashboard` 0 skips, for
EXACTLY the targets named in §5.2/§5.3 — matching this document's own expectation. But
`dashboards/dashboard`'s own full corpus scan (every `(role, kind)` group on that project, not only the
groups this pass's own targets happened to need) reports **`qa/initial` n=3** and **`devops/rework`
n=3** — both refused with `sample too small — n=3 < MIN_SAMPLE_SIZE — no average`. Neither cell was
needed by any of this pass's own 10 distinct targets on that project (§5.3's own 6 plain-average plus 5
legacy-scalar Tasks, `#6` shared between the two), so it changed nothing about what got written — but it
is the difference between a rule that works and a rule nobody has seen work: two
distinct, non-Runner, non-agent-core cells, on a genuinely different project, independently hit the
same floor this document's method section (§2) only argued for in the abstract.

### The oracle, re-run group-wide across every `kekrop-lab` project this Issue ever touched

```
agent-core/instructions     complete 1196   averaged 457   legacy-scalar-averaged  0   unmeasured-with-reason 1
kekrop-framework/back/core  complete  211   averaged 280   legacy-scalar-averaged 23   unmeasured-with-reason 0
dashboards/dashboard        complete  194   averaged   6   legacy-scalar-averaged 14   unmeasured-with-reason 0
dnd-helper/back/core        complete  121   averaged   2   legacy-scalar-averaged  0   unmeasured-with-reason 0
infra                       complete   58   averaged   0   legacy-scalar-averaged  0   unmeasured-with-reason 0
```

**Group-wide totals, the three figures stated separately, never folded into one "covered" number:**

* **Measured (`entry-complete`):** 1196 + 211 + 194 + 121 + 58 = **1780**.
* **Averaged, plain (`entry-averaged`):** 457 + 280 + 6 + 2 + 0 = **745**.
* **Averaged, legacy-scalar ratio split (`entry-legacy-scalar-averaged`):** 0 + 23 + 14 + 0 + 0 = **37**.
  Kept as its own, separate figure from the 745 above rather than folded in — per this Task's own "the
  legacy-scalar entries get a different, strictly better branch" distinction (§2): a plain average and a
  ratio split over a real, already-measured total are not the same epistemic act, and the two counts
  stay visibly apart here too, exactly as they stay apart in `corrections[]` and in the oracle's own two
  distinct classes.
* **Still unmeasured, with a reason (`entry-unmeasured-with-reason`):** 1 + 0 + 0 + 0 + 0 = **1** — the
  single `#457` seq2 skip, unchanged.

### The finding this Task's own distinguishability requirement actually surfaced — read this before
trusting any `entry-complete` figure quoted for this project or `kekrop-framework/back/core` before
today

**Before this pass, `agent-core/instructions` reported 1367 `entry-complete` and `kekrop-framework/
back/core` reported 453. They now report 1196 and 211 — drops of roughly 171 and 242 respectively (413
combined), plus a further 2 on `dnd-helper/back/core`, a project this pass never touched at all.**
Nothing was un-measured by this pass, and nothing broke: those entries were ALREADY averaged, by the
Task #508-era pass (Issue #480's own decision №23 reversal, the one this Task's own header comments cite
throughout) — and were being silently counted as real measurements because, before this Task's
provenance widening (§3), nothing in `report-completeness-oracle.cjs`'s own classification could tell a
computed average apart from `entry-complete` at all. `apply-token-split-averages.cjs`'s own
`corrections[]` marker text (`COMPUTED AVERAGE, NOT A MEASUREMENT`) is UNCHANGED from that original
Task #508 pass — every one of those old entries already carried it, sitting there unread by any
classifier until this Task's `seqSetForMarker`-based provenance check (§3) started looking for it. The
`dnd-helper/back/core` figure is the sharpest proof this is a classification fix, not a side effect of
today's own write pass: that project was never a target of ANY command in §5, on any project list, at
any point in this Task's history — its own 2 newly-visible `entry-averaged` entries were sitting there,
mismarked as `entry-complete`, from Task #508's own original run, found only because the SAME oracle
re-run swept every `kekrop-lab` project, not only the three this Task's own populations named.

**The honest group-wide figure, stated once, plainly: 1780 measured, 745 averaged, 37 legacy-scalar
ratio-split, 1 unmeasured-with-reason — 2563 dispatch entries accounted for, every one of them in
exactly one class, none double-counted.** The "measured" number is 413 lower than anyone auditing only
`agent-core/instructions` and `kekrop-framework/back/core` would have reported yesterday, because
yesterday's number was wrong — it counted 413 computed averages as real measurements, the exact #508
defect Issue #537 exists to end, made visible for the first time by the same distinguishability
requirement (§3) this Task was asked to satisfy going forward. This is not a regression to explain away;
it is this Task's own single most valuable result, larger than the 334-entry backfill it was dispatched
to perform.

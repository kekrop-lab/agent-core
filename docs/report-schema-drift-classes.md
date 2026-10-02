# Report-schema drift — per-class breakdown (Task #454, stage 1)

**Status: analysis only.** Per the dispatch for this Task's first stage, nothing here repairs, prunes,
or otherwise mutates a single stored report — this document only classifies the drift
`tooling/report-schema-normalize.cjs --check` finds, dates each class against the commit that actually
introduced the rule it violates, and names which instrument (if any) could act on it. The
repair/prune/accept decision per class is the Architect's own, in a follow-up dispatch.

## 1. This run's own numbers vs. the dispatch's headline figures

Command run: `node tooling/report-schema-normalize.cjs --host http://localhost:8929 --project
kekrop-lab/agent-core/instructions --check` (read-only; no note was written, nothing was logged to
disk).

| Figure | Headline (dispatch) | This run | Delta |
|---|---:|---:|---:|
| `reports_seen` | 366 | 368 | +2 |
| `reports_drifted` | 225 | 218 | -7 |
| `keys_found` | 132 | 132 | 0 |
| `anomalies_found` | 1131 | 1096 | -35 |

**The deltas are not a discrepancy — they are the expected effect of Task #453, merged to `master`
between the headline figures being computed and this run** (`a45b30e Merge branch
'task/453-repair-mined-field-reports' into 'master'`, already on this branch's own base). Task #453
repaired exactly Tasks 305-311 — seven reports, five mined fields each (`route`/`review`/`qa`/
`pipelines`/`code` held as a prose string instead of the schema's declared structure) — via
`report_correct_mined_fields` (`docs/decisions/task-close.md`, "Mined-field validation gap and the
`--check` blind spot" entry). 7 reports x 5 fields = exactly 35 anomalies, and exactly 7 fewer drifted
reports: **-7 reports_drifted, -35 anomalies_found, `keys_found` unchanged** (that repair never touched
a removable key) — matches this run's own delta exactly, field for field. `reports_seen` grew by 2
because two further Tasks were finalized on the tracker in the interim (ordinary project activity, not
a discovery-error artifact — this run's own error stream is empty).

**None of what follows is Issue #452/#453's own defect class** — that one is already fixed. Everything
below is the *other*, unrelated drift `docs/decisions/task-close.md` already named as "a follow-up
candidate for the Architect, not attempted [t]here" — this Task is that follow-up's first stage.

## 2. Method

* `pruneUnknownKeys`'s own two buckets are kept separate throughout: `ctx.removed` (a key
  `additionalProperties: false` does not admit at all — the *unknown-key* classes, S4) and
  `ctx.anomalies` (a value present under a *known* key but shaped wrong — enum/null/type/required/
  timestamp violations — the *anomaly* classes, S5). A "class" is `kind:path`, with every array index in
  the path normalized to `[]` (e.g. `dispatches[0].round` and `dispatches[7].round` are the same class,
  `unknown-key:dispatches[].round`) — grouping by literal indexed path would fragment one real defect
  shape into dozens of rows.
* **Dating a class** used two independent kinds of evidence, never one alone:
  1. **The schema's own git history** (`git log -p -- tooling/mcp-gitlab/schemas/
     kekrop-task-report-1.schema.json`, cross-checked against `tools/lib/report-schema.cjs` and
     `tools/report-append-dispatch.cjs`) — when a `required`/`enum`/`additionalProperties` constraint
     that a class violates actually entered the schema, and a `git log -S` sweep across every `.cjs`
     under `tooling/` for `round`/`note`/`outcome`/`aborted` as literal source-code strings, which finds
     no code, at any commit, that CONSTRUCTS a `dispatches[]` entry naming those keys by name. **This
     method has a known blind spot, found by this MR's own Reviewer round 1: `git log -S` on a literal
     key name cannot see a generic pass-through (`Object.assign({seq}, entry)` copying an entire
     caller-supplied object with no per-key allow-list) — that shape never names the key in source at
     all, so the sweep is silent about it by construction.** Where that blind spot actually applies to a
     specific class, it is named explicitly in that class's own section (S4.1) rather than left folded
     into a blanket "no tool has ever produced this" claim.
  2. **The report note's own `created_at`/`updated_at`** (fetched live per Task, via the identical
     discovery + same-host PAT resolution `report-schema-normalize.cjs` itself uses — see this file's
     own "CREDENTIALS" header), read against the commit timestamps in (1). A rule cannot be violated by
     a record that was written before the rule existed; conversely a record written well after a rule
     landed, still carrying the disallowed shape, is a different fact (S4.2, S5.7) and is named as such
     rather than folded into "predates the rule". **This read needs a same-host PAT the Reviewer role
     does not hold, so it is a credential-backed read only this document's own author performed — it has
     not been independently reproduced by a second party.** In particular, the single most load-bearing
     figure in this document — the 40-second cluster of `updated_at` values (`2026-08-22T15:33:47Z`-
     `15:34:26Z`) that Cohort A's whole "one bulk write, before the schema existed" conclusion rests on —
     is, as of this writing, unverified by anyone other than this document's own author. A reader relying
     on Cohort A's dating should treat that specific figure as reported, not corroborated.
* This is stage-1 analysis: nothing here was written back to any note, and no `--log` file was produced
  (`--check` never writes one).

## 3. Class table (12 unknown-key + 14 anomaly classes, 1228 total occurrences)

| Class | Occurrences | Distinct reports | Cohort (S4/S5) | Rule introduced | Predates the rule? |
|---|---:|---:|---|---|---|
| `unknown-key:dispatches[].round` | 87 | 24 | B | schema day 1 (`2241b1c`, 2026-08-22T21:54Z) — never a valid key at any point | Mixed — see S4.2 |
| `unknown-key:dispatches[].note` | 25 | 10 | A + B | schema day 1 — never a valid key | Mixed — see S4.2 |
| `unknown-key:follow_ups` | 5 | 5 | A | schema day 1 — never a valid key | Yes |
| `unknown-key:review.rounds[].mr` | 4 | 1 | A | schema day 1 — never a valid key | Yes |
| `unknown-key:dispatches[].outcome` | 3 | 2 | A | schema day 1 — never a valid key | Yes |
| `unknown-key:review.rounds[].by_severity.untagged` | 2 | 1 | A | `58af6b4` (2026-08-20T17:51Z, 4-level severity unification) predates it too | Yes (doubly) |
| `unknown-key:review.rounds[].by_severity.unspecified` | 1 | 1 | A | same as above | Yes (doubly) |
| `unknown-key:dispatches[].aborted` | 1 | 1 | A | schema day 1 — never a valid key | Yes |
| `unknown-key:review.rounds[].by_severity.observation` | 1 | 1 | A | `58af6b4` — same as above | Yes (doubly) |
| `unknown-key:verify` | 1 | 1 | A | schema day 1 — `verify` never a top-level property at any point | Yes |
| `unknown-key:review.rounds[].by_severity.info` | 1 | 1 | A | `58af6b4` — same as above | Yes (doubly) |
| `unknown-key:extra_mrs` | 1 | 1 | A | schema day 1 — never a valid key | Yes |
| `type-mismatch:dispatches[].model` | 812 | 212 | A + B | schema day 1 (`model` required-object since `2241b1c`) | Mixed — see S5.1 |
| `missing-required:dispatches[].started` | 162 | 36 | B | `aa28005` (`#349`, 2026-08-28T11:17Z, server-stamped `started`) closed the loophole; the field was already `required` in the schema since day 1 | Predates the *enforcement*; the schema's own `required` entry predates every one of these too |
| `unexpected-null:dispatches[].model` | 32 | 13 | A | schema day 1 (`model` typed object-only, no `null`) | Yes |
| `unexpected-null:adoptionEntryText` | 25 | 25 | C | `08ee544` (`#350`, 2026-08-28T11:21Z) | Yes — deliberately, see S5.4 |
| `unexpected-null:followUpsText` | 25 | 25 | C | `08ee544` — same reports as above | Yes — deliberately |
| `unexpected-null:dispatches[].started` | 17 | 3 | A | schema day 1 (`started` typed string-only) | Yes |
| `unexpected-null:pipelines[].seconds` | 7 | 5 | A (2) + D (3) | schema day 1 (`seconds` typed integer-only) | Mixed — see S5.7 |
| `unexpected-null:code.tests_added` | 4 | 4 | A | schema day 1 | Yes |
| `unexpected-null:branch` | 3 | 3 | A | schema day 1 (`branch` required string since inception) | Yes |
| `unexpected-null:code.loc_added` | 2 | 2 | A | schema day 1 | Yes |
| `unexpected-null:code.loc_removed` | 2 | 2 | A | schema day 1 | Yes |
| `unexpected-null:code.modules` | 2 | 2 | A | schema day 1 | Yes |
| `unexpected-null:review.rounds[].by_severity` | 2 | 1 | A | schema day 1 | Yes |
| `enum-violation:dispatches[].kind` | 1 | 1 | A | schema day 1 (`enum: ["initial","rework"]`) | Yes |

Totals: unknown-key occurrences 132 (12 classes, 45 distinct reports); anomaly occurrences 1096 (14
classes, 218 distinct reports); the union of both sets is exactly 218 (`reports_drifted`) — every
unknown-key-bearing report also carries at least one anomaly, confirming S4/S5's own point that these
are largely the SAME underlying legacy records, not two independent populations.

## 4. Unknown-key classes, by cohort

### 4.1 Cohort A — the pre-tool corpus (bulk-backfilled 2026-08-22T15:33:47Z-15:34:26Z)

`follow_ups`, `review.rounds[].mr`, `dispatches[].outcome`, `review.rounds[].by_severity.{untagged,
unspecified,observation,info}`, `dispatches[].aborted`, `verify`, `extra_mrs`, and the OLDER half of
`dispatches[].round`/`.note` all land on reports whose note `created_at` runs 2026-08-02 through
2026-08-20 — but whose `updated_at` is packed into a **40-second window**, `2026-08-22T15:33:47Z` to
`2026-08-22T15:34:26Z`, regardless of how far apart the `created_at` values themselves are (verified
directly: tasks 4, 5, 6, 14, 16, 24, 32, 34, 36, 37, 38, 39, 53-63, 77, 80-83, 98, 103-107, 111, 115,
117, 166, 183-184, 193, 195, 204-209, 220 all show this identical pattern). **This specific read is not
independently corroborated — see S2's own caveat before treating it as settled.** **This is one bulk
write event**, roughly 6.5 hours before the `kekrop-task-report/1` schema was ever committed (`2241b1c`,
author date `2026-08-22T21:54:17Z`) — every report it touched was necessarily written against **no
schema at all**, since none existed yet. The illustrative "Schema Core" in `docs/task-report.md` itself
carried a matching bug at that exact moment: it showed `"model": "sonnet"` (a bare string) until
`d02d3ff` (same rollout, `2026-08-22T22:31:26Z`) corrected it to `{"family": "sonnet", "id": "..."}` —
consistent with whatever process performed this bulk write following the *same* pre-correction
convention that was standing practice at the time. **These reports genuinely predate the rule** — they
sit ~6.5 hours before `2241b1c`, so the question of whether some later version of the tool *could* have
written this shape does not even arise for them.

**A narrower, corrected claim about the tool's own code, since the broader one does not hold.** This
document originally stated that no version of any tool in this repository's history has ever accepted
or written these keys. That is false as an absolute claim, and this MR's own Reviewer round 1 found the
counterexample: at `2241b1c` itself (the schema's day-0 commit, author date `2026-08-22T21:54:17Z`),
`report-append-dispatch.cjs` built the persisted entry as `Object.assign({ seq: nextSeq }, entry)` — a
generic pass-through of the ENTIRE caller-supplied object, with no `additionalProperties: false` on the
input shape and no unknown-key rejection in `validateDispatchEntry` at that revision. In that state, a
caller supplying `entry.round`/`entry.note`/`entry.outcome`/`entry.aborted` would have had it persisted
verbatim. The loophole closed same-day, `d02d3ff` ("Fix rework round 1: whitelist dispatch-entry
fields", author date `2026-08-22T22:31:26Z`, part of the same Task #254 rollout) — roughly **37 minutes**
after `2241b1c`, replacing the pass-through with the field-by-field `buildDispatchEntry` this document's
later sections describe. The corrected, narrower claim: no version of the tool's own code has been
FOUND to construct these keys itself, and a `git log -S` sweep on literal key names cannot detect a
generic pass-through in the first place (it never names the key in source) — so this method's silence on
"round"/"note"/"outcome"/"aborted" is not proof no code path ever wrote them, only that no code path
NAMES them. **This does not change Cohort A's own dating** — every report in this section predates even
`2241b1c` by ~6.5 hours, so the 37-minute pass-through window (which only existed AFTER `2241b1c`) is not
a candidate explanation for any of them; it matters for Cohort B instead (S4.2), where the timing window
genuinely overlaps. These reports remain historically accurate records of what this project's own
report-keeping convention looked like before Task #254 formalized it — that conclusion rests on the
timestamp evidence, not on the (now-corrected) claim about tool code.

Example, Task #6's `verify` block (never a schema property at any version): `{"by": "architect",
"rounds": [{"round": 1, "threads": 1}, ..., {"round": 4, "threads": 1, "over_cap_user_authorized":
true}]}` — a real record of a self-verification pass and a round that exceeded the review cap with
explicit user authorization. Task #5's `extra_mrs: [12]` plus `review.rounds[].mr: 10`/`12` per round —
a real record that this Task's review continued on a **second** merge request beyond the one the
schema's singular `mr` field can name. Task #60's `dispatches[].aborted: "parked by user before any
action; re-dispatch reviewer verification on resume"` (paired with that same entry's `model: null`) — a
real, internally-consistent record of a dispatch that was parked before it ever ran.

### 4.2 Cohort B — the rollout-day corpus (2026-08-22T11:26Z-2026-08-23T18:34Z)

The **younger** half of `dispatches[].round` (tasks 224, 228, 241, 249, 251, 252, 254, 255, 257,
259-277) and `dispatches[].note` (tasks 223, 254, 257, 267) sit on reports whose notes were each
created **individually** (not in the 40-second cluster above) across roughly 31 hours spanning the
schema's own birth: from `2026-08-22T11:26Z` (task 223, ~10.5 hours *before* `2241b1c`) through
`2026-08-23T18:34Z` (task 277, ~20.5 hours *after* the same-day hardening commits `d02d3ff`/`0de9e95`,
author-dated `2026-08-22T22:31Z`/`22:44Z`, which is when `buildDispatchEntry` first became the ONLY code
path that can construct a persisted dispatch entry — and it has never once written `round`/`note` at any
revision).

This class is genuinely mixed, and the split matters to the Architect's later decision:

* Tasks 223 and (most of) 224-228, created before `2241b1c` even landed, predate the rule the identical
  way S4.1's cohort does.
* Tasks in the 250s-277 range, created hours *after* `d02d3ff`/`0de9e95` had already closed the
  `Object.assign({seq}, entry)` pass-through loophole in the **source**, still carry the same shape.
  Since no historical tool revision could have written it, the most likely explanation consistent with
  this project's own documented mechanic is `field-notes.md` S12's stale-`require()`-cache effect: a fix
  landing in the repository takes hold only once the process that had already loaded the old module is
  restarted, and a dispatched sub-session shares its parent's already-established connections rather
  than triggering that restart itself. This is offered as the best-supported explanation available from
  the evidence on hand (commit timestamps plus the note-creation timestamps), not as an independently
  provable fact — there is no commit or log that dates a live server-process restart. Either way, these
  particular records were **not** written through the schema-validated tool at any point it existed in
  hardened form, so "postdates the rule as landed in the repository, but was not produced by the
  rule-enforcing code path" is the accurate statement for them — not a clean "predates" or "postdates".

## 5. Anomaly classes

### 5.1 `type-mismatch:dispatches[].model` (812 occurrences / 212 reports — by far the largest class)

Spans Tasks 4 through 278 — essentially the entire early history of this project's execution reports.
The schema has required `model` to be an object (`{"family": ..., "id": ...}`) since its very first
commit (`2241b1c`); `buildDispatchEntry` has never, at any revision, been able to persist `model` as a
bare string (it always reads `entry.model.family`/`entry.model.id`). Every affected report was therefore
authored outside the tool, matching S4.1/S4.2's cohorts exactly (confirmed: the 212 affected reports are
a superset of, and largely coincide with, Cohorts A and B). Example, Task #5: `"model": "sonnet"` and
`"model": "opus"` on every one of its 8 dispatch entries. **The specific model id (`"id"` — e.g.
`sonnet-5` vs. an older/newer point release) was never recorded at all** for any of these 212 reports;
only the family name survives.

### 5.2 `missing-required:dispatches[].started` (162 / 36 — Cohort B only)

Every one of the 36 affected reports is inside Cohort B's 223-278 band and, per report, EVERY one of
its own dispatch entries lacks `started` outright (not merely null — the key itself is absent). The
schema declared `started` `required` on `dispatches[]` items since day 1, but nothing enforced a
caller's actual compliance until `#349` (`aa28005`) made the server stamp it itself, removing `started`
from the caller-input surface entirely. These 36 reports were written before that enforcement — by the
same non-tool channel S4.2 describes, since `buildDispatchEntry` at every revision (`0de9e95` onward)
read `started` from either the caller (`entry.started`, pre-#349) or its own clock (`nowIso()`,
post-#349) and never leaves it absent.

### 5.3 `unexpected-null:dispatches[].model` (32 / 13 — Cohort A)

The `null`-shaped sibling of S5.1: 13 reports (tasks 14, 53-62, 77, 117, 195, all inside Cohort A's
40-second bulk-write window) have `model` set to the JSON literal `null` rather than a string or object.
Task #60's occurrence pairs with that same entry's `aborted` note (S4.1) — a dispatch that never ran has
no model to report, and `null` there is at least self-consistent, unlike the bare-string cases in S5.1.

### 5.4 `unexpected-null:adoptionEntryText` / `unexpected-null:followUpsText` (25 + 25 / 25 reports — Cohort C)

The SAME 25 reports for both fields (tasks 131, 135, 138, 142, 196-201, 225, 227, 229-239, 245-247).
`08ee544` (`#350`, author date `2026-08-28T11:21:47Z`) moved these two answers into the JSON fence as
required-shape (non-nullable) `string` fields; a one-off migration ran roughly 2-3 minutes *before* that
commit (every one of these 25 reports shows `updated_at` at `2026-08-28T11:19:3xZ`) to backfill the
fence onto every already-finalized report. **This is not an accident — it is the already-documented,
deliberate outcome of that migration's own rework round** (`c31104c`, "mark unrecoverable legacy notes
explicitly"): each of these 25 reports also carries `"legacyAnswersUnrecoverable": true` (verified on
Task #247's own report), the migration's own honest marker that the pre-#350 prose format for that
specific note carried only ONE of the two paragraph markers, never both, so neither answer could be
safely recovered by machine. The schema types both fields as `string`-only (no `null` in `type`) even
though `legacyAnswersUnrecoverable` is documented as the deliberate exception to that — a small,
already-known schema/data mismatch, not a fresh defect this Task discovered.

### 5.5 `unexpected-null:dispatches[].started` (17 / 3 — Cohort A: tasks 81, 82, 83)

Distinct from S5.2 (absent vs. explicit `null`): all three reports sit inside Cohort A's bulk-write
window, every dispatch entry on them has both `started` and `ended` set to the literal `null` — no
timestamp was ever recoverable for these dispatches at backfill time.

### 5.6 `unexpected-null:code.{tests_added,loc_added,loc_removed,modules}` (4+2+2+2 — Cohort A)

Tasks 14, 36, 38, 39, 111, 183, 184 — all inside Cohort A. The schema's own description states "An
unmeasured count here ... is 0, never null" for this exact object, but these reports (again, all
bulk-written before the schema existed to state that convention) hold `null` instead. Task #111:
`{"commits": 4, "files_changed": 5, "loc_added": 170, "loc_removed": 9, "modules": null, "tests_added":
null}` — the commit/file/LOC counts were measured, but whether any test was added, and which modules
were touched, were never captured for this report.

### 5.7 `unexpected-null:pipelines[].seconds` (7 / 5 — split Cohort A (2) + Cohort D (3))

* Tasks 98, 107 — Cohort A, bulk-written before the schema existed; predates the rule.
* Tasks 294, 298, 299 — **created 2026-08-26, updated 2026-08-28T11:19Z (the SAME `#350` migration
  pass as S5.4, which round-trips every report's fence without repairing pre-existing values)**. These
  three reports were created several days *after* the schema (`seconds: integer`, no `null`) had been
  stable and enforced. **Corrected in rework round 1 — the original text here was factually wrong.** It
  claimed a cancelled pipeline "genuinely never completed, so no duration exists to report." This MR's
  own Reviewer round 1 checked all three pipeline ids directly via `pipeline_get`, and re-confirmed
  independently for this correction: pipeline 2879 (Task #294) is `status: "canceled"`, `duration: 2926`
  seconds; pipeline 2890 (Task #298) is `status: "canceled"`, `duration: 730` seconds; pipeline 2880
  (Task #299) is `status: "success"` — not cancelled at all — `duration: 92` seconds. **A real,
  measurable duration exists for all three pipelines, right now, retrievable by a single `pipeline_get`
  call each; none of them is a case where "no duration exists."** This is not "an honest null from a
  pipeline that never completed" — Task #299's own pipeline completed successfully — it is a live,
  reproducible gap in whatever mined `pipelines[].seconds` onto these three reports: the duration was
  available at mining time (and remains available now) and was recorded as `null` instead of the real
  number. This is the ONE class in this whole breakdown that **postdates every rule it violates** and is
  not explained by any historical migration or cancellation — it is current, not historical, and the
  correct value for each of the three is already known (2926 / 730 / 92 seconds respectively) rather than
  needing to be reconstructed.

### 5.8 `unexpected-null:branch` (3 / 3 — Cohort A: tasks 24, 32, 34)

`branch` has been a `required`, non-nullable string since the schema's first commit. All three reports
sit inside Cohort A's bulk-write window and show `"branch": null` (Task #24 additionally shows `"mr":
null` on the same report) — the branch name (and, for #24, the MR iid) were never recorded and are not
mechanically recoverable from the report itself.

### 5.9 `unexpected-null:review.rounds[].by_severity` (2 / 1 — Cohort A: task 14)

Same cohort, same story: the whole `by_severity` object is `null` rather than an object with (at least)
zeroed buckets.

### 5.10 `enum-violation:dispatches[].kind` (1 / 1 — Cohort A: task 193)

`kind` has only ever allowed `"initial"`/`"rework"`. Task #193's third dispatch entry carries `"kind":
"followup"` — a third, now-retired dispatch-kind vocabulary word (`report_append_dispatch`'s own header
mentions this exact retired shape: "a kind of resume/verify/recheck" was once possible; `followup` is a
fourth instance of the same retired practice, all from before the two-value enum was fixed). This report
sits inside Cohort A's bulk-write window.

## 6. Instrument matrix — what could act on each class, if a decision to act is made

| Class family | Instrument that could act | Why |
|---|---|---|
| Every `unknown-key:*` class (S4) | `tooling/report-schema-normalize.cjs --write` (the detector's own prune pass) | These are keys `additionalProperties: false` does not admit anywhere in the schema; the prune pass is the ONLY instrument built to delete such a key, logging the removed value first (`--log`). No MCP report tool can reach a `dispatches[]`/`review.rounds[]` element or a stray top-level key at all. |
| `type-mismatch:dispatches[].model`, `unexpected-null:dispatches[].model`, `missing-required`/`unexpected-null:dispatches[].started`, `enum-violation:dispatches[].kind` | **None** | `dispatches[]` is explicitly out of scope for `report_correct_mined_fields` (mined fields are `route`/`timing`/`review`/`qa`/`pipelines`/`code` only — never `dispatches`) and for `report_correct_authored_text` (`adoptionEntryText`/`followUpsText` only). `report_patch_dispatch` refuses outright on an already-finalized report. The prune pass only DELETES a key `additionalProperties: false` forbids; `model`/`started`/`kind` are all KNOWN keys under a wrong value, not unknown ones, so the prune walk leaves them untouched by construction (confirmed: the `--check` output above reports them as `anomalies`, never inside `paths=[]`). No tool in this family can COERCE, ADD, or REPAIR a value — by explicit design (`report-schema-normalize.cjs`'s own header: "Nothing else is ever touched ... Fixing any of them would mean guessing"). |
| `unexpected-null:adoptionEntryText`, `unexpected-null:followUpsText` | `report_correct_authored_text` | These are the two authored-prose fields this tool exists to correct — but only if a decision is made that `legacyAnswersUnrecoverable: true` should be overridden with a guessed answer, which is exactly the falsification this stage's own instructions warn against. |
| `unexpected-null:pipelines[].seconds`, `unexpected-null:code.*`, `unexpected-null:review.rounds[].by_severity` | `report_correct_mined_fields` | These sit under `pipelines`/`code`/`review`, all mined-field names the tool accepts, but the two groups differ sharply in how ready a repair actually is. **Cohort D's three `pipelines[].seconds` reports (tasks 294/298/299) need no remeasurement at all — corrected in rework round 1**: `pipeline_get` already returns the real, current duration for every one of the three pipelines (2926 / 730 / 92 seconds — verified independently, see S5.7), so this is the one sub-case in the whole document where the exact value to write is already known and a repair via `report_correct_mined_fields` would be a same-day mechanical fix, not a research project. Cohort A's `code.*`/`by_severity` cases are the opposite: they would need the original measurement re-derived from data that may or may not still exist (e.g. `git log`/pipeline history from early August), with no guarantee of success. |

## 7. What would be LOST by pruning or overwriting — per class family

* **`follow_ups`, `extra_mrs`, `review.rounds[].mr`** — real facts with no schema-defined home at all.
  `extra_mrs`/`review.rounds[].mr` record that a Task's review continued on a SECOND merge request
  (Task #5: `mr: 10` plus `extra_mrs: [12]`, with rounds 3-4 tagged `"mr": 12`) — pruning would erase the
  only record that round 3/4 happened on a different MR than round 1/2. `follow_ups` records whatever a
  closing role once wrote for a Task's own follow-up list before `followUpsText` existed as the
  sanctioned field — pruning removes that list outright, with no reconstruction path (the schema has no
  field to move it into; `followUpsText` is a distinct, human-authored answer added at a LATER close,
  never retroactively backfilled for these Tasks).
* **`dispatches[].round`, `.note`, `.outcome`, `.aborted`** — per-dispatch narrative context: which
  rework round a dispatch belonged to (`round`), free-text operator notes (`note`), and — the two
  richest examples found — WHY an irregular dispatch happened at all: Task #60's `aborted: "parked by
  user before any action; re-dispatch reviewer verification on resume"`, Task #115's `outcome:
  "escalated: adoption/ location vs the vendored core layer; v1.15.0 scope"`, and Task #166's `outcome:
  "terminated on API error; no commit, no thread reply, no tracker mutation"` / `"retry of seq 3, same
  round"`. Pruning these erases the only surviving explanation for why those specific dispatch windows
  look the way they do (a null model, a suspiciously short duration, a retried `seq`) — the schema has
  nowhere else to put this kind of note.
* **`review.rounds[].by_severity.{untagged,unspecified,observation,info}`** — real per-round thread
  counts under a severity vocabulary that predates the 4-level canonical scale (`#218`). Pruning drops
  those counts from the round's own total silently (the `by_severity` object's OTHER keys survive, but
  `threads` itself is a separately-recorded top-level count on the round and is unaffected either way) —
  the information lost is specifically "how many threads were tagged with this now-retired severity
  word", not recoverable from anything else in the report.
* **`verify`** (Task #6 only) — a whole self-verification record: who verified (`architect`), how many
  threads per round, and an explicit `over_cap_user_authorized: true` flag documenting that round 4
  exceeded the review cap with the user's own authorization. Pruning removes the only record that this
  authorization ever happened.
* **`dispatches[].model` (string) / (null), `.started`/`kind` violations** — nothing here is prunable
  (S6), so the loss question is about a hypothetical future OVERWRITE instead: coercing a bare
  `"sonnet"` into `{"family": "sonnet", "id": "?"}` would have to GUESS the `id` (no report in this whole
  corpus records a model id for these entries) — exactly the falsification this stage's own dispatch
  instructions rule out. The `family` name itself is never at risk; the specific point-release id is
  unrecoverable either way, pruned or not.
* **`unexpected-null:code.*`/`branch`** (Cohort A) — no information is lost by leaving these as-is
  (there is nothing to prune — they are known keys holding `null`), and neither can be silently repaired
  without either a genuine remeasurement (git/pipeline history, where it still exists) or an explicit
  `report_correct_mined_fields` decision naming the reconstructed value and reason.
* **`unexpected-null:pipelines[].seconds`** (Cohort D: tasks 294/298/299) — different from the above,
  corrected in rework round 1: nothing here is even uncertain. The real duration for all three pipelines
  is already retrievable via `pipeline_get` (2926 / 730 / 92 seconds) right now — there is no
  remeasurement question, only whether a decision is made to run `report_correct_mined_fields` with the
  already-known value.

## 8. Summary for the Architect

* 218 of this project's 368 finalized execution reports (roughly 59%) carry at least one schema
  deviation; the great majority (Cohort A, ~192 reports) are artifacts of a single bulk write on
  2026-08-22 between 15:33:47Z and 15:34:26Z (**not independently corroborated — S2**) that fenced this
  project's own pre-#254 (pre-schema)
  reports into the new JSON shape using a report-keeping convention that simply predates the schema by
  roughly 6.5 hours — these are historically accurate records, not corrupted ones.
* A second, smaller band (Cohort B, tasks 223-277) straddles the schema's own introduction and, for its
  younger half, cannot be explained by any tool revision ever accepting the shape it carries — the
  likely mechanism is a stale, not-yet-restarted `mcp-gitlab` server process (`field-notes.md` S12), not
  a data-entry error by a human or agent.
* One class only — `unexpected-null:pipelines[].seconds` on tasks 294/298/299 — genuinely postdates
  every rule it violates and reflects a still-live gap in pipeline-duration mining, not history. **This
  is the one class the Architect's own decision earmarks for actual repair, and — corrected in rework
  round 1 after this MR's Reviewer checked all three pipelines directly — it needs no remeasurement at
  all: `pipeline_get` already returns the real duration for every one of the three (2926 / 730 / 92
  seconds), so a repair here is a same-day mechanical `report_correct_mined_fields` call, not research.**
* No instrument in this stack can repair a `dispatches[]`-level type/required/enum violation at all
  (S6) — only the unknown-key classes are prunable; of the fourteen anomaly classes, `pipelines[].seconds`
  on Cohort D is correctable immediately with an already-known value, `code.*`/`by_severity` on Cohort A
  are correctable only contingent on a genuine remeasurement that may or may not still be possible, and
  `adoptionEntryText`/`followUpsText` are correctable only via an explicit decision to override
  `legacyAnswersUnrecoverable`'s own null.

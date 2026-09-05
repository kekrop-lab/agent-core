# Group-wide execution-report backfill — the final residual (Task #503, Issue #480)

Read-only close-out of the whole backfill line (#481, #490-#502): one more full
`tooling/inventory-report-gaps.cjs --host http://localhost:8929 --group kekrop-lab` run, against the
checkout at `01cb4c9` (task/503's own branch tip, which already includes #500/#501/#502), and the
resulting residual sorted into the three reasons the user asked for. **Not one write was made by this
Task, anywhere, at any point** — every number below comes from that one read-only run plus the already
-recorded Task/comment history it is cross-checked against.

## 1. Group totals, before and after

"Before" is the group figure `#494`'s own park comment (2026-09-04, comment 22535) recorded — the state
after #481/#490/#491/#492/#493/#496 but before #500/#501/#502. "After" is this Task's own measurement.

| | before (#494, 2026-09-04) | after (#503, this run) |
|---|---|---|
| Reports found | 647 | 657 |
| Schema-valid | 517 (79.9%) | 593 (90.3%) |
| Schema-valid but the close gate would still refuse | 94 of 517 (18.2%) | 81 of 593 (13.7%) |
| Cleanly closeable (schema-valid AND passes the close gate) | 423 | 512 |

**A documentation discrepancy, named rather than silently resolved:** Task #503's and Issue #480's own
description text quote the baseline as "648 reports, 518 schema-valid" — one higher on both counts than
the 647/517 the park comment's own table (and its own per-project row sum: 407+62+111+51+16=647,
363+24+73+41+16=517) actually shows. The park comment is the primary source (it is the actual measured
table, not a paraphrase of one), so 647/517 is what this report's own before/after arithmetic uses
throughout. The 648/518 figure is not reconciled by anything in the Task chain and is flagged here rather
than quietly adopted or dropped.

Universe check: 779 closed Tasks group-wide, 657 carry a report note, 122 do not
(`closed-task-no-report` — see §3, a valid state, not counted as "missing"). 657 − 593 = 64 schema
-invalid reports; 593 valid reports, 81 of which the close gate would still refuse; 593 − 81 = 512 reports
that are both schema-valid and closeable outright. 64 + 81 = 145 reports still need a human decision or a
tool before the dashboard would count them clean.

## 2. Per-project, before and after

| Project | Before (found / valid) | After (found / valid) | Moved by |
|---|---|---|---|
| `agent-core/instructions` | 407 / 363 | 412 / 369 | #502 (token restore, +6 valid; +5 found from newly-closed Tasks in the interim) |
| `dashboards/dashboard` | 62 / 24 | 67 / 63 | **The `+5` found delta is fully accounted for, measured, not derived:** before #500, `legacy-no-fence` held exactly five reports — iids **2, 3, 4, 6, 7** — and is empty after. A pre-fence comment has no JSON fence to parse, so the tool filed those five under `legacy-no-fence`, a discovery class, never as a report at all; `#500`'s `--fix-legacy-fence` rewrote the rendering (never the JSON inside — this Task made no write anywhere) into the current fenced form, and only then did they become parseable and enter `reportsFound`. So the accurate statement is **five already-existing reports stopped being unreadable**, not five new reports appearing — nothing was created, #503 is read-only and #500 never touched the JSON, only the comment's own rendering. The same mechanism, plus `#500`'s 38 legacy-`model` repairs in the same project, also explains most of the schema-valid jump from 24 to 63. `#501` (route/timing mined) and `#502` (token class fully closed) account for the rest. |
| `kekrop-framework/back/core` | 111 / 73 | 111 / 103 | #500 (model/qa/review/kind form repairs), #501 (pipelines seconds, timing), #502 (49 of 50 token gaps closed) |
| `dnd-helper/back/core` | 51 / 41 | 51 / 42 | #500 (one `model` repair), #502 (token restore) |
| `infra` | 16 / 16 | 16 / 16 | unchanged — its one class (`mr: finalized-mr-null`) is a close-gate class, not a schema-gap one, so it was never in `#500`/`#501`/`#502`'s scope and none of the three touched it |

`dashboard` and `kekrop-framework` account for nearly the whole group-wide jump (24→63 and 73→103) —
consistent with the run history: no repair had ever reached either project before #500/#501/#502, so
this is the first time either one moved at all.

## 3. Deliberate non-targets — not defects of this run

* **`closed-task-no-report` — 122 group-wide** (infra 1, dashboard 1, agent-core 7, kekrop-framework 113,
  dnd-helper 0). Decision №1 (recorded on #481) already declared this a valid state. Unchanged from the
  647/517 baseline's own implicit total (779 closed Tasks − 657 reports = 122, exact match) — confirmed,
  not merely assumed.
* **`dispatches[].started`, both shapes** (missing key, and present-but-`null`/wrong-type) — deferred by
  the user's own pending decision on #494 (three options: accept forever invalid / add a `tokensUnavailable`
  -shaped escape field / delete the unrestorable entries). Not resolved by this Task, and not a new defect
  — see §4 for the residual and the one nuance the group-wide view adds to it that #494 could not have
  known, since #494 only ever measured agent-core.

## 4. Findings — counts that moved without an already-recorded repair explaining them

The inventory validator returns the **first** schema refusal per report, so repairing an earlier-in-schema
class routinely unmasks the next one. This run reproduces that pattern group-wide, and each instance below
is a genuine finding, not an artifact to reconcile away:

* **`dashboard` #75/#87 — `code: finalized-field-missing` (2), never seen before this run.** These two
  reports were `legacy-no-fence` before #500 rewrote their comment into fenced form; only then did the
  schema/close-gate machinery see their JSON at all, and both turned out to be missing `code`. Already
  named by #501's own follow-up text — an explained unmasking, not a silent movement.
* **`kekrop-framework` — `qa: finalized-qa-null` never surfaced group-wide before, and `dnd-helper` #15
  now shows it.** This is a **new finding this Task is the first to record**: dnd-helper #15's own
  `dispatches[]` carries a real `qa`-role entry (`role: "qa"`, a genuine dispatch that ran), yet the
  top-level `qa` summary is `null` — the identical shape `review: finalized-review-null` already has on
  kekrop-framework #211 (a real `reviewer` dispatch, `review: null` at the top level). Neither Task #500's
  nor #481's decision tables ever named `qa: finalized-qa-null` as a class — it was invisible until
  something upstream of it (most likely #502's token restore, since dnd-helper #15's own token split is
  now filled) stopped masking it. It needs exactly the same kind of decision `review: finalized-review-null`
  already needs (§5) — grouping the two together here rather than treating dnd-helper's as an orphan.
* **`kekrop-framework` #243 — `pipelines[].seconds` and `code.files_changed: null` are two gaps on ONE
  report, and the validator can only ever show one at a time.** #501 already found and reported this: its
  own mining tool recovered #243's pipeline duration and tried to persist it, and `persistReport` refused
  the whole document because `code.files_changed` is separately `null` and out of #501's own scope. Because
  the schema-invalid check runs before the close-gate check, and `pipelines[].seconds` sits earlier in the
  schema than `code`, this run's own table still shows #243 only under `pipelines[].seconds: must be of
  type integer` — its `code.files_changed: null` gap is real but currently invisible to a bare class count,
  exactly the masking effect this section exists to flag. See §5 for what actually closes it.

## 5. The full residual — 64 schema-invalid + 81 close-gate-invalid, sorted into the three reasons

**Reason key** — 1: no data, nowhere to get it; 2: data exists, no decision taken; 3: data exists,
decision taken, no batch tool implements it.

### Reason 1 — no data, nowhere to get it

| Class | Project (count) | Group total | What would close it |
|---|---|---|---|
| `dispatches[].tokens: token-split-unmeasured` | agent-core (17), kekrop-framework (49), dnd-helper (2) | **68** | Every one of these had its local Claude Code transcript checked by #502 and confirmed gone from this machine — the honest outcome `mine-dispatch-tokens.cjs` itself predicts when a session rotated away. `tokensUnavailable` is the schema's own escape field for exactly this, but it is written **only** by `report_finalize`, which refuses once a report is already finalized (every one of these 68 already is). Closing this needs a **decision**: whether to reopen the kind of one-off write-bypass script #492 used and then deleted (user-authorized once already, on #480/#492) — not new data, not a new tool design, a decision to re-run a known mechanism. |
| `dispatches[].started` — agent-core's 11 specifically (8 missing + 3 present-but-null, iids 228/254/255/257/267/274/276/278/81/82/83) | agent-core only | **11** | #492 already ran transcript-mining against these and could not recover them — genuinely exhausted, not merely untried. Compounding fact, true for the whole `started` class group-wide (see next row): **no MCP tool can ever write `started`/`ended` on an already-appended `dispatches[]` entry, even where a value is known** — `report_patch_dispatch` and `report_correct_dispatch_entry` both explicitly refuse those two fields by name. The only route that ever touched `started` (#492) was a one-off script writing the raw note directly, outside every standing tool, under one-off authorization, since deleted. All of #81/#82/#83 predate windowed dispatch tracking entirely (2026-08-07 reports, `started: null` on every entry) — there is no schema-side notion of "measured start time" to even recover for them. |

### Reason 2 — data exists, no decision taken

| Class | Project (count) | Group total | What would close it |
|---|---|---|---|
| `dispatches[].started` — kekrop-framework (2, iids 226/228) + dnd-helper (8, iids 23/24/25/26/46/47/57/59) | KF, dnd-helper | **10** | **Distinct from agent-core's 11 above, and this is a finding worth stating on its own: nobody has ever run transcript-mining against these 10 at all.** #502 explicitly scoped `started` out of its own run for all four sibling projects ("this Task restores tokens and leaves every `started` exactly as it is... deliberately"), deferring uniformly to #494 rather than measuring per-project data availability. Whether these 10 are genuinely unrecoverable (like agent-core's 11) or simply never checked is unmeasured. Even if a transcript is found, the same tool-absence noted above still applies — no standing MCP tool can write the value once found, only a re-authorized one-off script (precedent already set by #492). |
| `dispatches[].round` — extra/unrecognized key | agent-core (18) | **18** | The mechanical prune tool already exists and is already used for other decided keys (`tooling/report-schema-normalize.cjs --write`'s PRUNE sweep) — this needs a **decision** that `round` is safe to discard (vs. a value someone might want preserved in another form), not new tooling. Decision №9/12/15/22 covered `note`/`follow_ups`/`outcome`/`extra_mrs` specifically; `round` was never on that list. |
| `dispatches[].aborted` — extra/unrecognized key | dashboard (1, iid 50) | **1** | Same mechanism and same gap as `round` above — the prune tool exists, the key was never decided. |
| `verify` — extra/unrecognized top-level key | agent-core (1, iid 6) | **1** | Same mechanism again — one report, never decided. |
| `dispatches[].model: must be of type object` (i.e. `model: null`) | agent-core (13), kekrop-framework (2), dnd-helper (1) | **16** | Decision №2 (#481) only covers the legacy bare-string shape (`"sonnet"` → object) and #500 already applied it everywhere. A `null` model carries no family to preserve and was deliberately left unrepaired rather than invented. Whether this is recoverable from the same local transcripts tokens/started are mined from has never been attempted — an open question, not a closed "impossible". |
| `pipelines[].kind` not in enum — 4 undecided values (`default-branch`, `dashboard`, `tag`, `pages-rebuild`) | dashboard (3, iids 9/14/17), kekrop-framework (3, iids 142/210/223) | **6** | Decision №10 mapped only the one observed bad value, `"master"` → `"branch"`, and #500 already applied that. These four different values were never decided — no tool guesses a mapping on its own initiative. |
| `mr: finalized-mr-null` | infra (2, iids 3/10), kekrop-framework (1, iid 231) | **3** | Per-iid judgment call, not a batch operation: either the MR genuinely exists and was never recorded (`report_correct_mined_fields` fixes that), or the Task shipped no diff and needs an explicit `outcome` (`{"value":"no-change"}` or `"absorbed"`). infra #3's own sample (`branch: null`, `code.commits: 0`) reads like the latter case, but that read still needs someone to confirm it per report, never assumed. |
| `code: finalized-field-missing` | agent-core (6, iids 24/32/34/316/318/319), dashboard (2, iids 75/87) | **8** (+1 masked — see below) | Never decided (surfaced only after #490/#492/#493 unmasked it, per #480's own 2026-09-04 override comment). `report_finalize` already mines this same field from GitLab unconditionally — the mining path exists, only a per-class decision to run it (and, per #495's own ruling, a rule for `commits`/`files_changed` specifically: those two are never zero-filled) is missing. |
| `review: finalized-review-null` | kekrop-framework (1, iid 211) | **1** | New in this run's own vocabulary (surfaced by #500's own review-presence fix). #211's `dispatches[]` carries a real `reviewer` entry; the top-level `review` summary was simply never filled. Recomputable per-iid via `report_correct_mined_fields` once someone confirms what that round's actual outcome was — no batch tool, and confirming the right value is a judgment call, not a mechanical read. |
| `qa: finalized-qa-null` | dnd-helper (1, iid 15) | **1** | **New finding, §4** — identical shape to `review: finalized-review-null` above (a real `qa`-role dispatch, `qa: null` at the top level). Never named in any prior decision table. Same closing path as `review` above: `report_correct_mined_fields`, per-iid, once the actual QA outcome is confirmed. |
| `by_severity.*: null` at the round level, and top-level `model: null` if that is a field distinct from `dispatches[].model` | not separately counted | **unmeasured** | The schema currently treats a fully-null `by_severity` as a legitimate value — it never fails the validator, so this inventory run (which only reports schema/close-gate REFUSALS) has no count to give. It remains an open policy question named in #500's own follow-up text (no decision taken on whether that is the permanent state or something worth backfilling from GitLab discussion history) — zero effect on the schema-valid/close-gate figures in §1-§2 either way. |

### Reason 3 (and its one hybrid case)

No pure reason-3 residual survives this run — every class where a batch tool already exists
(`report-schema-normalize.cjs --write`'s prune sweep for `round`/`aborted`/`verify`; `remine-report-fields.cjs`
for `route`/`timing`/`pipelines`) is blocked on a decision somewhere (reason 2), not on tooling. The one
genuinely mixed case:

| Report | What blocks it | What closes it |
|---|---|---|
| `kekrop-framework` #243 — `pipelines[].seconds: must be of type integer` (1) | Its OWN class already has both a decision (mine pipeline duration from the pipeline's own `duration`, exactly what `remine-report-fields.cjs` does) and the tool that implements it — `#501` tried exactly this and the write was refused, transitively, by the CO-RESIDENT `code.files_changed: null` gap on the same document (`persistReport` validates the whole report, not one field at a time). | **Nothing new.** Once `code: finalized-field-missing` (the table entry directly above) gets a decision for kekrop-framework's own reports, re-running `remine-report-fields.cjs --host ... --project kekrop-lab/kekrop-framework/back/core --task 243` closes this report in the same pass, at zero additional tooling cost. It is listed here on its own only because the group class-count table (§5, reason 2 above) cannot show it under `pipelines[].seconds` AND `code: finalized-field-missing` at once — the same first-refusal masking §4 already names. |

## 6. What this leaves for the user's "how to reach 100%" decision

Nothing here recommends a specific choice — that is explicitly the next step, not this Task's. What is
now on the table, grouped by what kind of decision each needs:

* **One decision reopens the largest single block (68 reports):** whether to re-authorize a one-off
  `tokensUnavailable`-writing bypass script, the same shape #492 already used once and deleted.
* **One decision (or a schema change) settles `dispatches[].started` for good** — the three options
  #494's own park comment already laid out (accept / add an escape field / delete the entry), now known
  to also gate 10 never-yet-attempted sibling-project cases (kekrop-framework 2, dnd-helper 8) on top of
  agent-core's already-exhausted 11.
* **Five small, independent decisions, each closing a cheap, already-tooled class once made:** `round`/
  `aborted`/`verify` key pruning (20 reports total, one prune-sweep invocation once decided), the four
  undecided `pipelines[].kind` values (6 reports), `mr: finalized-mr-null` (3, per-iid judgment),
  `code: finalized-field-missing` (8 explicit + kekrop-framework #243 riding along for free once decided),
  and `review`/`qa: finalized-*-null` (2, same per-iid mining path).
* **One class (`dispatches[].model: null`, 16 reports) and one un-countable policy question
  (`by_severity: null`) are open questions about whether more data is even recoverable**, not yet
  reduced to a decision at all.

## Read-only attestation

Every number in this document comes from a single `tooling/inventory-report-gaps.cjs --host
http://localhost:8929 --group kekrop-lab` run (read-only by construction — no PUT/POST/PATCH/DELETE code
path exists in that script at all) against this Task's own branch tip (`01cb4c9`), cross-checked against
the already-recorded Task #499/#500/#501/#502 history and Architect verification comments. No report, on
any of the five projects, was modified by this Task.

# Group-wide report form repair — this run's own numbers (Task #500)

**Follow-up round (same Task, after Architect review, comment on #500 2026-09-04):** two findings
this document originally reported as "conflict, not resolved" / "not repaired" were, on review, both
decided classes the shipped tool simply could not yet express — see "Follow-up round" below for what
changed and why neither is a new decision. Everything else in this document is unchanged from the
first pass.

Record of `tooling/report-schema-normalize.cjs --repair` / `--fix-legacy-fence`, run with `--write`,
against the four projects Task #491 did not already cover, plus agent-core's own residual instances of
a decided class the class table (Task #481's comments of 2026-09-04, applied here per the one-off §7
override recorded on Issue #480 2026-09-04) still listed. Enabled entirely by that override; nothing
here decides a new class — every repair below applies a rule the user already decided, `report_
schema-normalize.cjs --repair`/`--fix-legacy-fence` already implement, or (`--fix-legacy-fence`, the
pipelines[].kind master->branch decode, and qa/review presence) this Task's own dispatch had to add to
that same tool, following its existing conventions, before it could apply here at all. Credentials:
`architect.pat` (falling back to `agent.pat`), exactly as the tool already resolves — never `coder.pat`.

Per-class table copied from Task #500's own description, for reference:

| Class | Group count (as dispatched) | Decision |
|---|---|---|
| `dispatches[].model` bare string/legacy | 54 (DASH 38, AC 13, KF 2, DND 1) | #2 — decode to `{family,id}`; `null` stays refused |
| unrecognized keys (`note`/`follow_ups`/`outcome`/`extra_mrs`) | 2 remaining | #9/12/15/22 — remove the key |
| `pipelines[].kind` not in enum | 6 (KF) | #10 — `"master"` → `"branch"` only |
| `dispatches[].kind` not in enum | 2 (KF) | #16 — `"resume"`→`"rework"`; `"verify"`→first-entry rule |
| `qa` missing | 5 (KF) | #7 — add `qa: null` |
| `review` missing | 2 (KF) | #17 — add `review: null` |
| `code.tests_added`/`.loc_added`/`.modules` wrong type | as found | #13/14/18 — zero-fill/empty-array; `commits`/`files_changed` excluded |
| `by_severity.unspecified`/`.untagged`/`.observation` | as found | #19-21 — fold into `major` |
| `legacy-no-fence` | 5 (DASH) | #11 — rewrite the fence tag only |

## Tool changes this Task made (all in `tooling/report-schema-normalize.cjs`, plus its own test file)

The dispatch's own premise — "it already implements this whole repair vocabulary" — held for
`dispatches[].model`/`.kind`, `qa` presence, `code`'s zero-fill and `by_severity` folding (all shipped
by #461/#491/#495). It did **not** yet hold for three of the classes this project's own table lists,
because they never occurred in agent-core and so were never built:

* **`repairMissingReview`** — `review` key absence, the literal mirror of `repairMissingQa` (decision #17).
* **`repairPipelineKind`** — a closed `{master: 'branch'}` map applied per `pipelines[]` entry (decision
  #10); any other out-of-enum value is left alone and reported through `unrepaired`, never guessed at.
* **`--fix-legacy-fence`**, a fourth top-level mode alongside `--repair`/`--check`/`--clear-dispatch-
  tokens`: a pre-#350 report note fences its JSON under the schema name itself
  (`` ```kekrop-task-report/1 ``) instead of `` ```json ``, which is why `inventory-report-gaps.cjs`
  buckets it as a DISCOVERY-level gap, invisible to `--repair`'s own note discovery. The repair is
  exactly what decision #11 describes and nothing more: the fence's own info string is rewritten to
  `json`; the JSON text between the delimiters is never reparsed or reserialized, carried over
  byte-for-byte. A tag other than the one known legacy value is refused by name, never guessed at.

All three are additive, closed-vocabulary, dry-run-by-default, following the exact conventions already
established for `repairModelField`/`repairKindField` (same log-before-write discipline, same
write-verify hard stop on mismatch). `tests/report-schema-normalize.test.sh` gained pure-function and
end-to-end cases for all three (dry run, `--write`, and the unrecognized-value refusal path for each);
existing fixtures that omitted `qa`/`review` were given an explicit `review: null` alongside their
existing `qa: null` so the widened vocabulary does not silently touch a fixture built for a different
assertion. A real, load-bearing bug in the first draft of `--fix-legacy-fence`'s own write-verify byte
check (comparing the OLD legacy-tagged fence's outside-bytes against the NEW `` ```json ``-tagged one,
which mismatches by construction, purely because the two tags differ in length) was caught by these
tests before any real write was attempted, and fixed to compute the expected outside-fence bytes from
the intended NEW body's own fence position instead.

## Per-project, per-class result

Legend: **R** = repaired and written, **U** = correctly refused (`unrepaired`, with reason), byte-safe
write-verify passed on every write below (re-fetched, re-parsed, deep-equal, outside-fence bytes
byte-identical).

### `kekrop-lab/dashboards/dashboard`

1. `--fix-legacy-fence --write`: **5/5 R** — Tasks #2, #3, #4, #6, #7 (exactly the 5 the table names).
   Log: `{task, noteId, from_tag:"kekrop-task-report/1", to_tag:"json"}` × 5.
2. `--repair --write` (run second, so the 5 just-defenced reports are now discoverable too):
   **43 reports touched, 140 `dispatches[].model` entries repaired** (38 already-discoverable + 5
   newly-defenced, at various dispatch counts per report — the "38" in the table counts REPORTS under
   this class, not individual dispatch entries; `--repair` fixes every entry per report in one pass).
   Family breakdown of the 140: `sonnet` 118, `haiku` 15, `opus` 7.
   Tasks touched: #2, #3, #4, #6, #7, #9-#17, #19-#22, #25, #26, #35-#45, #49-#55, #57, #60-#63.
   **3 `pipelines[].kind` = `"default-branch"` refused** (Tasks #9, #14, #17) — not in decision #10's
   closed vocabulary (only `"master"`→`"branch"` is decided); reported, never guessed at. **This is a
   finding, not a repair**: a further, undecided out-of-enum pipeline-kind value.

### `kekrop-lab/kekrop-framework/back/core`

`--repair --write`: **15 reports touched, 20 changes written**:

* `qa` added as `null`: **6** (Tasks #149, #158, #204, #205, #210, #211) — **one more than the table's
  "5"**. Task #210 was masked behind its own (also-decided) `pipelines[3].kind: "master"` failure in
  the inventory's first-failure-only view; fixing both in the same pass surfaced it. This is the same
  "layered unmasking, not a regression" shape already recorded for agent-core's own #491/#495/#496 runs
  — reported here as a **finding**, not silently absorbed into "5".
* `review` added as `null`: **2** (Tasks #207, #211 — #211 got both `qa` and `review` in the same write).
* `pipelines[].kind` `"master"`→`"branch"`: **6** (Tasks #141, #142, #143, #144, #145, #210) — matches
  the table exactly.
* `code.loc_added`/`code.loc_removed` zero-filled: **3 reports** (Tasks #242, #243, #253) — not broken
  out per-project in the table (`"as found"`), but the same already-decided rule (#13/14).

Full write log (20 entries):

```json
[
  {"task":253,"noteId":9932,"path":"code.loc_added","from":null,"to":0},
  {"task":253,"noteId":9932,"path":"code.loc_removed","from":null,"to":0},
  {"task":243,"noteId":10045,"path":"code.loc_added","from":null,"to":0},
  {"task":243,"noteId":10045,"path":"code.loc_removed","from":null,"to":0},
  {"task":242,"noteId":9946,"path":"code.loc_added","from":null,"to":0},
  {"task":242,"noteId":9946,"path":"code.loc_removed","from":null,"to":0},
  {"task":211,"noteId":4061,"path":"qa","to":null},
  {"task":211,"noteId":4061,"path":"review","to":null},
  {"task":210,"noteId":4027,"path":"qa","to":null},
  {"task":210,"noteId":4027,"path":"pipelines[3].kind","from":"master","to":"branch"},
  {"task":207,"noteId":3842,"path":"review","to":null},
  {"task":205,"noteId":3841,"path":"qa","to":null},
  {"task":204,"noteId":3840,"path":"qa","to":null},
  {"task":158,"noteId":1945,"path":"qa","to":null},
  {"task":149,"noteId":1732,"path":"qa","to":null},
  {"task":145,"noteId":1602,"path":"pipelines[1].kind","from":"master","to":"branch"},
  {"task":144,"noteId":1543,"path":"pipelines[2].kind","from":"master","to":"branch"},
  {"task":143,"noteId":1542,"path":"pipelines[2].kind","from":"master","to":"branch"},
  {"task":142,"noteId":1563,"path":"pipelines[7].kind","from":"master","to":"branch"},
  {"task":141,"noteId":1522,"path":"pipelines[4].kind","from":"master","to":"branch"}
]
```

**Refused, all correctly, and all findings against the table's own text (see "Discrepancies" below):**

* `dispatches[].model = null`: **9** (Tasks #179 ×7, #180 ×2) — the table's "KF 2" for this class counts
  REPORTS (2), not individual entries; both are the honest-`null` shape decision #2 explicitly excludes.
* `dispatches[].kind` **not repaired at all** — **6 instances refused**, not 2: `"resume"` (Tasks #204
  ×1, #205 ×1, #207 ×1) and `"verify"` (Tasks #284, #289 — one entry each). **This directly conflicts
  with the table's own decision #16 text** ("resume"→"rework", "verify"→first-entry rule) — see
  "Discrepancies" below. Nothing was touched for this class.
* `pipelines[].kind` further out-of-vocabulary values, beyond `"master"`: `"dashboard"` (Task #142 ×2),
  `"tag"` (Task #223 ×1), `"pages-rebuild"` (Task #210 ×1) — **4 more findings**, none in decision #10's
  closed vocabulary.
* `code.files_changed = null`: **1** (Task #243) — correctly excluded per #495 round 2's own decision
  (never zero-filled, `commits`/`files_changed` stay reported-only).

### `kekrop-lab/dnd-helper/back/core`

Dry run only — **nothing to write**. The single `dispatches[].model` class (Task #31, table count 1)
is `model: null` on both of its two dispatch entries — the honest-null shape, correctly refused, not a
repairable bare string. One further finding: `pipelines[2].kind = "tag"` on Task #58 — not in decision
#10's vocabulary, correctly refused.

### `kekrop-lab/agent-core/instructions`

Dry run only — **nothing to write**. All 13 `dispatches[].model` reports the table names (Tasks #14,
#53, #54, #56, #57, #58, #59, #60, #61, #62, #77, #117, #195 — 13 tasks, matching the table exactly)
carry `model: null`, already correctly deferred by decision #2's own text ("NOT invented, ... reported
as unrepaired"). One further, already-known finding: Task #14 also carries two `review.rounds[].
by_severity: null` entries — a different, undecided state from the fold-eligible `unspecified`/
`untagged`/`observation` keys (#19-21 fold a real `by_severity` object's retired counters; `null`
itself was never in that decision).

### `kekrop-lab/infra`

Not touched at all. Its only class (`mr: finalized-mr-null`) is on the explicit out-of-scope list.

## Discrepancies against the dispatched class table — reported, not silently resolved

1. **`qa` missing was 6, not 5** (kekrop-framework) — layered unmasking (Task #210), described above.
   Applied anyway: decision #7 is an unconditional "key absent → add `null`" rule, not scoped to a
   specific enumerated iid list, so a 6th report matching the identical absent-key state is the same
   decided repair, not a new one.
2. **`dispatches[].kind`: the shipped tool's closed vocabulary conflicts with the table's decision #16
   text.** ~~The table says `"resume"`→`"rework"` unconditionally and `"verify"`→a first-entry-dependent
   value. The ALREADY-SHIPPED `repairKindField` (Task #491, its own header comment citing MR !499's
   review rounds) deliberately excludes both `"resume"` and `"verify"` by name~~ **RESOLVED in the
   follow-up round below — not a conflict, an unimplemented decision.** `repairKindField`'s own
   objection (the WORD alone cannot tell a first pass from a repeat) is correct on its own terms, but
   decision #16 never asks the word — it asks the entry's POSITION in the report, which
   `repairKindField`'s value-only signature structurally could not see. See "Follow-up round" below.
3. **New, undecided out-of-enum values found in the group's live data, none in decision #10's closed
   vocabulary**: `pipelines[].kind` = `"default-branch"` (dashboard, ×3), `"dashboard"` (kekrop-framework,
   ×2), `"tag"` (kekrop-framework ×1, dnd-helper ×1), `"pages-rebuild"` (kekrop-framework ×1). All
   refused, all reported here; none touched.
4. **A brand-new unrecognized key surfaced on dashboard after the legacy-fence fix**:
   `dispatches[].aborted` (1 instance) — not one of the four named keys decision #9/12/15/22 covers
   (`note`/`follow_ups`/`outcome`/`extra_mrs`). Left untouched; the generic prune sweep was deliberately
   never run in this Task (it would also remove agent-core's own undecided `round`/`verify` top-level
   keys, neither named by the table).
5. **A new close-gate-level gap surfaced by the `review` presence fix**: kekrop-framework now shows
   `review: finalized-review-null` (1, a report whose honestly-null `review` fails the STRICTER
   finalized-completeness profile, a different, deeper check than base-schema validity). Structurally
   identical to the already-deferred `mr: finalized-mr-null`/`code: finalized-field-missing` classes —
   not touched, not decided here, belongs with the residual report on #503.
6. **The "unrecognized keys: note/follow_ups/outcome/extra_mrs, 2 remaining" class.** ~~Not repaired at
   all in this run. Only `dispatches[].note` (1, agent-core) is currently present among those four
   names~~ **`dispatches[].note` REPAIRED in the follow-up round below, scoped by name — see there.**
   `follow_ups`/`outcome`/`extra_mrs` are still absent everywhere measured, so decision #9 is the only
   one of the four with anything to apply.

## Follow-up round: two decisions the shipped tool could not yet express

The Architect's own comment on Task #500 (2026-09-04, following review of this document's first pass)
ruled that both items below were **decisions already made, not conflicts to resolve** — the shipped
tool's own objection was correct on its own terms, it simply answered a different question than the
one the decision actually asked. Full reasoning: the comment itself, and the two functions' own header
comments in `tooling/report-schema-normalize.cjs`.

### `dispatches[].kind`: `repairKindFieldPositional`, a position-aware companion rule

`repairKindField`'s existing exclusion of `"resume"`/`"verify"` stands, unchanged, for what it was
built to answer: neither word, taken alone, says whether an entry is a Task's first dispatch. Decision
#16 never asks the word, though — it asks the entry's **position** in the report's own `dispatches[]`,
evidence `repairKindField`'s one-value signature never had access to. A new function,
`repairKindFieldPositional(kind, index, dispatches, role)`, is consulted FIRST inside
`repairDispatches`, for `"resume"`/`"verify"` only; every other `kind` value still falls through to
`repairKindField`'s own unchanged rule:

* `"resume"` → always `"rework"` (the enum is binary, and a resume is never a first dispatch by
  definition — "which round" is unknown, but the enum never records round numbers anyway).
* `"verify"` → `"initial"` when it is the FIRST entry for that same `role`, anywhere in the report's
  `dispatches[]`; `"rework"` otherwise.
* The five morphological synonyms (`recheck`/`qa-rework`/`followup`/`verify-fix`/`reverify`) are
  untouched — they solve a different problem, correctly, and stay `repairKindField`'s own.
* `"fix"` and any other unrecognized string stay excluded and reported — no decision names them.

`tests/report-schema-normalize.test.sh` gained a dedicated case proving the position rule specifically:
the SAME `"verify"` string resolves to `"initial"` when it is that role's first entry and to `"rework"`
when it is not, in side-by-side scenarios (plus a cross-role-independence case: an earlier, DIFFERENT
role's own dispatch never counts toward "first entry for THIS role"), alongside pure-function cases for
`repairKindFieldPositional` itself and updated e2e/unit fixtures for the two pre-existing tests that had
encoded the now-superseded "resume stays unrepaired" behavior.

**Applied to `kekrop-lab/kekrop-framework/back/core` (`--repair --write`): 5 reports touched, 6 kind
entries repaired** (Task #204 carried two):

```json
[
  {"task":289,"noteId":13012,"path":"dispatches[2].kind","from":"verify","to":"initial"},
  {"task":284,"noteId":12610,"path":"dispatches[3].kind","from":"verify","to":"rework"},
  {"task":207,"noteId":3842,"path":"dispatches[1].kind","from":"resume","to":"rework"},
  {"task":205,"noteId":3841,"path":"dispatches[3].kind","from":"resume","to":"rework"},
  {"task":204,"noteId":3840,"path":"dispatches[1].kind","from":"resume","to":"rework"},
  {"task":204,"noteId":3840,"path":"dispatches[4].kind","from":"resume","to":"rework"}
]
```

Task #289's `"verify"` decoded to `"initial"` (it IS that role's first entry in its own report); Task
#284's decoded to `"rework"` (it is NOT) — the position rule's two branches both actually exercised on
live data, not only in the test fixture. The 4 `pipelines[].kind = "dashboard"` refusals on Task #142
are unaffected and unchanged (still correctly out of decision #10's vocabulary).

### `dispatches[].note`: removed by name, decision #9

A new closed-vocabulary rule, `repairRemoveDecidedDispatchKeys` (list: `['note']`, deliberately a
single-name list — adding a second name is a future decision, not an inference), removes ONLY that one
key from a dispatch entry when present, leaving every other key — decided or not — untouched. This is
NOT the generic prune sweep: a new e2e case proves an UNDECIDED sibling key (`round`) on the same entry
survives a `--repair --write` pass unchanged, while `note` is removed.

**Applied to `kekrop-lab/agent-core/instructions`, scoped to Task #223 (the one report carrying this
key), `--repair --task 223 --write`:**

```json
[{"task":223,"noteId":14111,"path":"dispatches[1].note","from":"resumed after park"}]
```

`dispatches[].round` (×18, unchanged) and the top-level `verify` key (×1, unchanged) on other reports —
both still genuinely undecided — were never touched, confirmed by the fresh inventory below.

## Re-validated by re-running the inventory, not asserted

Fresh `tooling/inventory-report-gaps.cjs --group kekrop-lab`, run after EVERY write in this document,
first pass and follow-up round alike:

| Project | schema_valid before (first pass) | after first pass | after follow-up round |
|---|---|---|---|
| dashboards/dashboard | 24 / 62 | 63 / 67 | 63 / 67 (unchanged this round) |
| kekrop-framework/back/core | 73 / 111 | 80 / 111 | **85 / 111** (+5, the kind decodes) |
| dnd-helper/back/core | 41 / 51 | 41 / 51 | 41 / 51 (unchanged — nothing writable) |
| agent-core/instructions | 365 / 409 | 365 / 409 | **366 / 409** (+1, the `note` removal) |
| infra | 16 / 16 | 16 / 16 | 16 / 16 (unchanged — out of scope) |

Every decided class this run could apply is gone from its project's own gap-class table afterward
(`dispatches[].model` on dashboard: 0, was 38; `qa`/`pipelines[].kind`/`dispatches[].kind` on
kekrop-framework: 0, was 5/6/2 (5 by the follow-up round, the resume/verify class having grown to 5
distinct reports by the time the position rule reached it — see the follow-up round's own count above);
`legacy-no-fence` on dashboard: 0, was 5; `dispatches[].note` on agent-core: 0, was 1) — the remaining
entries in each project's post-run table are exactly the findings enumerated above, plus the classes
this Task was told not to touch (`round`×18/`verify`×1 on agent-core, unchanged both rounds).

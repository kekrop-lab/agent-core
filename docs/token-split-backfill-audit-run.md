# Token-split backfill — the resumption-contamination audit (Task #467)

Record of the audit performed against the 2026-09-02 live run of `tooling/backfill-dispatch-tokens.cjs`
(scoped to the 187 finalized reports with no token split at all, `notes_updated=99`, per Task #462's own
report). The design reasoning behind the audit's own scope and the decision it feeds is
`docs/decisions/task-close.md`'s "Sub-session resumption and the one-agentId-one-dispatch assumption"
entry — this document is the numbers and the per-Task list, not the design.

## What was scoped to the backfill

The write ran over exactly the 187 Task iids whose reports carried **no token split at all** on every
`dispatches[]` entry (a throwaway lister's provably-safe subset, per Task #462's own report) —
`464 458 457 456 455 454 453 451 450 449 447 446 445 444 443 441 440 439 438 437 436 435 434 432 431
430 429 428 427 425 423 405 404 403 402 401 400 387 386 385 384 382 381 380 379 378 376 375 374 373 372
371 370 369 368 367 366 365 364 361 360 359 358 357 356 355 354 350 349 347 346 345 344 343 342 341 340
339 338 337 336 335 334 333 332 331 330 329 328 327 324 323 322 320 317 315 314 313 312 125 120 119 118
117 116 115 111 109 107 106 105 104 103 101 99 98 96 95 94 92 91 90 88 87 85 84 83 82 81 80 79 78 77 74
73 72 71 69 68 67 66 63 62 61 60 59 58 57 56 54 53 51 50 49 48 46 45 44 43 42 41 40 39 38 37 36 33 30 29
28 27 26 25 23 22 21 20 19 18 17 16 14 8 7 6 5 4`. 99 of these 187 changed on write (the rest genuinely
had no attributable local transcript left, the honest outcome the tool's own header predicts).

## Method

The mechanical signature named by Task #467's own description is a `(role, kind)` report group whose
first entry carries a value and whose later entries are `null`. Checking this required two independent
reads, cross-checked against each other rather than either taken alone:

1. **Read the CURRENT `dispatches[]` array of all 187 candidate reports** via the `report_get` MCP tool
   — the state the 2026-09-02 write actually left them in.
2. **Independently re-derive, from this machine's own local Claude Code transcripts, which `agentId`s
   were genuinely resumed across more than one round** — not merely re-notified in a burst (the same
   `<task-notification>` block appears twice in one parent-transcript line, once as a `queue-operation`
   and once as a `user`-typed `message.content`, milliseconds apart; collapsed as one event) — but
   resumed across a REAL round boundary: this `agentId`'s own notification timestamps span a period
   during which the OTHER role's own dispatch for the SAME Task was itself running (its notifications
   fall strictly between two of this `agentId`'s own). That interleaving is the observable proxy for "a
   review round happened while this role's own sub-session was still open, and it was then resumed
   rather than re-dispatched fresh" — the exact mechanic Task #467 legalizes going forward.

A report position matching the mechanical signature, backed by a genuinely-interleaved `agentId` for
that role, is the resumption-contamination defect. A report position that is merely `null` with no
non-null sibling in its own group (an honest, unrelated attribution gap — the local transcript for that
round is simply gone) is not this defect and was left untouched.

## Findings

**99 backfilled reports audited. 6 affected. 12 dispatch entries need correction (all 12: set back to
`null`, not recomputed — see "Why not recomputed" below).**

Every affected report is from the SAME 2026-09-02 run, the SAME pair of roles (`coder` + `reviewer`),
the SAME shape: one real dispatched round, immediately followed by one or more rounds where the
Architect kept sending the same already-open sub-session another message instead of dispatching fresh —
the resumption practice Task #467 legalizes — with the dispatch's own subject text never updated to say
"rework r&lt;N&gt;", so the miner's `kind` classification stayed `"initial"` for the WHOLE resumed span.
The single mined dispatch this produces per role therefore carries the SUM of every round that role was
resumed for, landing in that role's lone `kind: "initial"` report position; the role's own `kind:
"rework"` position(s) correctly found no mined counterpart and are already `null` — no correction
needed there, only on the inflated `"initial"` entry itself.

| Task | MR  | Role       | Affected `seq` | Currently holds | Correction |
|-----:|-----|------------|----------------:|------------------|------------|
| 450  | 492 | coder      | 1               | real (inflated)  | set all six fields + `tokens` to `null` |
| 450  | 492 | reviewer   | 2               | real (inflated)  | set all six fields + `tokens` to `null` |
| 451  | 495 | coder      | 1               | real (inflated)  | set all six fields + `tokens` to `null` |
| 451  | 495 | reviewer   | 3               | real (inflated)  | set all six fields + `tokens` to `null` |
| 454  | 496 | coder      | 1               | real (inflated)  | set all six fields + `tokens` to `null` |
| 454  | 496 | reviewer   | 2               | real (inflated)  | set all six fields + `tokens` to `null` |
| 456  | 497 | coder      | 1               | real (inflated)  | set all six fields + `tokens` to `null` |
| 456  | 497 | reviewer   | 2               | real (inflated)  | set all six fields + `tokens` to `null` |
| 457  | 500 | coder      | 1               | real (inflated)  | set all six fields + `tokens` to `null` |
| 457  | 500 | reviewer   | 4               | real (inflated)  | set all six fields + `tokens` to `null` |
| 458  | 498 | coder      | 1               | real (inflated)  | set all six fields + `tokens` to `null` |
| 458  | 498 | reviewer   | 2               | real (inflated)  | set all six fields + `tokens` to `null` |

Every already-`null` sibling entry on these same six reports (the `kind: "rework"` positions, and every
`autoClosed: true` entry) is already correct and needs no change — they are not part of this correction.

**The other 93 audited-and-changed reports (99 minus the 6 above) were checked and found clean**: every
`(role, kind)` group with more than one entry on them carries genuinely distinct, non-null values per
entry (each round used its own `agentId` — a true fresh dispatch per round, the pre-#467 default), or
every entry in a repeated group is honestly `null` (no resumption, no attributable local transcript for
that round at all — the tool's own documented shortfall, not this defect). None of the 88 reports the
2026-09-02 run left untouched (still fully empty — no local transcript survives) needed auditing at all:
an all-`null` report has nothing a sum could hide in.

## Why not recomputed

A correct per-round split IS computable from local transcripts, by bucketing the resumed `agentId`'s own
raw per-message timestamps against the report's OWN `dispatches[].started`/`ended` windows (the
time-window approach `docs/decisions/task-close.md`'s companion entry weighs and declines to build into
the miner itself). It was deliberately not done here for the twelve entries above: a hand-built,
one-off re-slice for twelve specific entries carries exactly the same boundary-precision risk that
decision names for the miner in general, with no independent way to verify the recomputed split against
anything the tracker already recorded (the ORIGINAL per-round windows were never separately measured —
that is the whole reason the sum landed in one entry in the first place). Setting the twelve entries back
to `null` is the same choice `backfill-dispatch-tokens.cjs` itself already makes for every other
unattributable position: an honest gap over a plausible-looking number recomputed by a method with no
way to check its own boundary.

**Applying tool — a gap discovered, then closed.** `report_patch_dispatch` was tried first, directly,
against Task #450 seq 1, and refused with `dispatch-patch-empty` ("patch must set \"close: true\"
and/or a full token split — a patch touching neither is refused, there is nothing to apply") before
ever reaching the report's own `draft` state at all — the SAME validation an all-null patch would hit
on ANY report, finalized or not, because a patch whose six fields are all `null` is, by construction,
indistinguishable to that tool from a patch that touches nothing. Even past that: every one of these
twelve entries lives on an ALREADY-FINALIZED report (`draft: false`, the ordinary state of a closed
Task), and `report_patch_dispatch` refuses outright on a finalized report regardless of patch shape
(`report-already-finalized`) — the identical gap `tooling/report-schema-normalize.cjs`'s own header
already named for `dispatches[].model`/`kind`: no existing tool reaches `dispatches[]` on a finalized
report at all. `report_correct_mined_fields` does not help either — it reaches
route/timing/review/qa/pipelines/code, never `dispatches[]`.

**The fix: `report-schema-normalize.cjs --clear-dispatch-tokens`**, a third mode alongside `--check`/
`--repair`, added for exactly this gap (see this script's own header, "THE CLEAR-DISPATCH-TOKENS
MODE", and `docs/decisions/task-close.md`'s decision entry for the design). It requires an explicit,
non-empty `--entries <task>:<seq>[,...]` list — never an inferred "looks empty" heuristic, so the
refusal an all-null `report_patch_dispatch` call correctly raises is never weakened or routed around —
and sets exactly the named entries' six token fields to `null`, dry-run by default, with the same
log-before-write/re-fetch-and-verify safety net `--repair` already has. 34 table-driven cases (19 pure
unit, 15 end-to-end against a fake GitLab fixture) cover it in `tests/report-schema-normalize.test.sh`.

**Command to apply the twelve entries in the table above** (dry run first, as the tool's own
convention prescribes):

```
node tooling/report-schema-normalize.cjs --host <base-url> --project kekrop-lab/agent-core/instructions \
    --clear-dispatch-tokens --entries 450:1,450:2,451:1,451:3,454:1,454:2,456:1,456:2,457:1,457:4,458:1,458:2

node tooling/report-schema-normalize.cjs --host <base-url> --project kekrop-lab/agent-core/instructions \
    --clear-dispatch-tokens --entries 450:1,450:2,451:1,451:3,454:1,454:2,456:1,456:2,457:1,457:4,458:1,458:2 \
    --write
```

**Why the Architect runs this, not the Coder who built it.** Two independent reasons, either one
sufficient on its own: (1) this script resolves its credential from `GITLAB_TOKEN`, falling back to a
same-host `architect.pat`/`agent.pat` file read — the Coder role must never read another role's PAT
file (a fail-stop, not a style preference) and has no sanctioned channel of its own to hand this script
a working token for a bare, non-`git`/`glab` invocation; (2) every one of these six report notes was
authored by the Architect (`report_open` is Architect-only), and GitLab's own Notes API only allows a
note's original author to edit it — a `kekrop-coder`-credentialed `PUT` against a `kekrop-architect`
-authored note would fail regardless of which token supplied it. The twelve `{task, seq}` pairs above,
run through the command shown, are exactly what the Architect needs to apply this.

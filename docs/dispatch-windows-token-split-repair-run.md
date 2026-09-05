# Dispatch windows / token-split repair — this project's own run (Task #492)

Record of the one time `tooling/repair-492.cjs` was run, with `--write`, against the 39 + 62 Task
iids Task #481's `report-gap-inventory.json` named for classes 3+6 (`dispatches[].started` missing)
and 23 (`dispatches[].tokens` all-null). The decision authorizing this one-off bypass (why neither
`report_patch_dispatch` nor `report_finalize` could do this ordinarily, and the guard rails the
bypass had to keep) is the `kekrop-task-park/1` answer recorded on Task #492 itself — this document
is the numbers and the per-Task residual list, not the design.

## Scope

Read straight from the committed `report-gap-inventory.json`, never a free sweep:

* **Classes 3+6** (`dispatches[].started`: required-but-missing, 36 reports; must-be-a-string, 3
  reports — 39 total): `81 82 83 223 224 228 240 241 244 249 250 251 252 253 254 255 256 257 258 259
  260 261 262 263 264 265 266 267 268 269 270 271 272 273 274 275 276 277 278`.
* **Class 23** (`dispatches[].tokens`: token-split-unmeasured, 62 reports): `4 7 8 17 18 19 20 21 22
  23 25 26 27 28 29 30 33 40 41 42 43 44 45 46 48 49 50 51 66 67 68 69 71 72 73 74 75 78 79 84 85 87
  88 90 91 92 94 95 96 99 101 109 116 118 119 120 125 313 314 315 317 320`.

## Method

Two independent pieces, in the same MR, in this order:

1. **A permanent fix, `tooling/mine-dispatch-tokens.cjs`**, teaching the miner an OLD
   dispatch-notification format still on disk for early dispatches (`"<verb> #<iid> <subject>"`,
   e.g. `"Implement #315 fence oracle"`, `"Review #313 MR !347"` — no role of its own). Role is
   recovered from the SAME parent transcript's own `"tool_use"/"Agent"` block (joined by
   `<tool-use-id>`), restricted to a known dispatched-role set (`coder`, `devops`, `reviewer`, `qa`,
   `tech-writer`, `runner`) so an Architect housekeeping sub-agent call is never mistaken for a real
   dispatch. Covered by two new table-driven cases in `tests/mine-dispatch-tokens.test.sh`.
2. **A temporary repair script, `tooling/repair-492.cjs`** (deleted in the commit right after this
   one — nothing of the one-off bypass survives on `master`). For every target report:
   * `dispatches[].started`/`.ended` are filled ONLY where the current value is missing/null, from
     `mine-dispatch-tokens.cjs --all`'s own per-agentId `started`/`ended`, matched by the SAME
     `(role, kind)` positional cursor `backfill-dispatch-tokens.cjs` already uses as its own
     diagnostic — used here as the PRIMARY rule, since these entries carry no window of their own to
     key a `--windows-file` run off.
   * A `(task, role, kind)` group is filled ONLY when the number of matching mined dispatches across
     every local transcript EXACTLY equals the number of report entries in that group — a mismatch
     means the pairing would be a guess, and the WHOLE group is left untouched.
   * `dispatches[].{input,output,cache_read,cache_write,cache_write_1h,tokens}` are filled the same
     way, only where the entry's own six fields are ALL null, under the identical exact-count rule.
   * `tokensUnavailable` (report-level) is set only when, AFTER the fill above, every `dispatches[]`
     entry in that report is still all-null — the identical "entirely null" test
     `report-schema.cjs`'s own `validateTokenSplitPresence` applies, never a per-entry marker.
   * Nothing is ever averaged, estimated, or back-computed from a neighbouring value.

Transcript source: every local Claude Code session transcript for this project on the machine that
ran this repair (140 files, 100 with at least one sub-agent), mined via
`node tooling/mine-dispatch-tokens.cjs --session <path> --all` per file (`spawnSync`, no shell) — the
already-reviewed miner, never re-implemented.

## Why the Architect ran the `--write` pass, not the Coder who built it

GitLab's Notes API only lets a note's ORIGINAL AUTHOR edit it. Every report note on this project is
created by `report_open`, an Architect-only tool, so every target note is Architect-authored
regardless of which role later runs a repair over it. Measured directly against Task #4's own note:
a `kekrop-coder`-credentialed `PUT` failed `HTTP 403` unconditionally, no partial write (the note was
byte-unchanged on refetch) — the identical wall `docs/token-split-backfill-audit-run.md` already
recorded for an earlier repair over this same report family. `repair-492.cjs`'s own header documents
this; the Architect ran `--role architect --write` after reviewing the Coder's dry run.

## Dry run vs. the write pass — identical counts, independently confirming the run

The Coder's dry run (no `--write`, read-only) and the Architect's `--write` pass (same script, same
inputs, `--role architect`) produced the SAME per-class counts, as they must — the script computes
the whole repair before ever touching the network, and `--write` only decides whether to send it:

| | reports_full | reports_partial | reports_none | entries_total | entries_filled |
|---|---:|---:|---:|---:|---:|
| Class 3+6 | 27 | 6 | 6 | 180 | 122 |
| Class 23 | 2 | 3 | 57 | 241 | 10 |

Write pass: `notes_written=95`, `write_failures=0`, every write round-trip-verified by the shared
`gitlab.cjs` client (PUT, then GET-back-and-compare — never a bare 2xx treated as proof).

## Independent verification — a fresh `inventory-report-gaps.cjs --project 3` run, before vs. after

Run independently of `repair-492.cjs`'s own accounting, against the LIVE state immediately before
and immediately after the write pass (this project's own report population had grown since Task
#481's original inventory snapshot — concurrent Tasks closed more reports in the meantime, so the
"before" counts below are larger than this run's own 39/62 scope, which is expected: this repair only
ever touches the 101 Task iids named above):

| Gap class | Before | After |
|---|---:|---:|
| `dispatches[].started: is required but missing` | 36 | 8 |
| `dispatches[].tokens: token-split-unmeasured` | 79 | 26 |
| schema-valid reports | 350 | 360 |

## A movement that looks like a regression and is not one: `dispatches[].round`

A new gap class, `dispatches[].round: is not a recognized argument`, appeared at count **18** after
the write: `#224, #241, #249, #251, #252, #259, #260, #261, #262, #263, #264, #269, #270, #271, #272,
#273, #275, #277`. All 18 are a subset of the 36 reports that previously failed on `started`.

**This is a pre-existing, previously-masked defect, not something this run introduced.** Two
independent pieces of evidence:

* `repair-492.cjs` has no code path that writes a `round` key at all — the only occurrences of the
  string in the script are its own round-trip-verification step and this fact's own documentation;
  it fills `started`/`ended`/the six token fields and `tokensUnavailable`, nothing else.
* `inventory-report-gaps.cjs` reports exactly ONE schema-gap class per report (measured on the
  PRE-run inventory: 0 of 404 reports appeared in more than one class). A report failing on
  `started` never got far enough to report a SECOND violation on the same pass. Filling `started`
  simply let each entry's next already-present error surface — the identical masking effect
  `docs/dispatch-model-kind-repair-run.md` and the token-split/`code` counts from Task #493's own
  close already recorded for this project's report population.

The 18 reports' own `round` violation is therefore a genuine, freshly-VISIBLE gap, not a new one —
recorded here rather than left for someone to trip over, and out of scope for this repair (the
park-answer's own two invariants say nothing about `dispatches[].round`).

## Residual — per class, per report, with the reason it could not be recovered

**Class 3+6 — 6 of 39 reports fully unrecovered, 6 partially:**

| Task | Reason |
|---:|---|
| 81, 82, 83 | zero local-transcript mentions of this Task at all (predates what this machine stores locally) |
| 254, 257, 276 | at least one `(role, kind)` group has a mined-vs-needed count mismatch (2 vs 1, 3 vs 1, 3 vs 6, etc. — pairing would be a guess); the WHOLE group left untouched |
| 228, 255, 259, 267, 274, 278 | partially recovered — at least one `(role, kind)` group matched exactly and was filled, at least one other group in the same report had a count mismatch and was left untouched |

**Class 23 — 57 of 62 reports fully unrecovered, 3 partially, 2 fully recovered:**

* **Fully recovered (2):** `314, 317` — both entries in each report matched exactly.
* **Partially recovered (3):** `313, 315, 320` — the `initial`-round entries matched exactly and were
  filled (this is the old-notification-format fix in action: these three, plus 314/317, are exactly
  the five reports whose early dispatch used the pre-label format); the `rework`-round entries have
  zero mined matches (no local transcript for that specific round) and stayed null.
* **Fully unrecovered, `tokensUnavailable` now set (57):** zero local-transcript mentions of the Task
  at all — `4, 7, 8, 17, 18, 19, 20, 21, 22, 23, 25, 26, 27, 28, 29, 30, 33, 40, 41, 42, 43, 44, 45,
  46, 48, 49, 50, 51, 66, 67, 68, 69, 71, 72, 73, 74, 75, 78, 79, 84, 85, 87, 88, 90, 91, 92, 94, 95,
  96, 99, 101, 109, 116, 118, 119, 120, 125`.

Nothing above was averaged, estimated, or back-computed — every filled value came straight from a
local transcript's own recorded timestamps or token usage; every residual stayed exactly as it was,
with the reason it could not be recovered named next to it rather than folded into a plausible-looking
number. This is the input the eventual decision on the class 3+6 residual (§ Task #481's own comment,
"the choice will be exactly one of three: accept these as permanently invalid, give `started` its own
honest escape like `tokensUnavailable`, or delete the dispatch entries") is meant to be made against.

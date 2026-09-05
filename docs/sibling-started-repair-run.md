# Sibling-project `dispatches[].started`/`.ended` repair — this run's own numbers (Task #505)

Record of the one time `tooling/repair-505-started.cjs` was run, with `--write`, against the
`dispatches[].started` gap class on `kekrop-framework` and `dnd-helper` — the two sibling projects
whose own `started` residual the group-wide token-split repair (#502) explicitly scoped OUT and never
attempted. Enabled by the one-off §7 override recorded on Issue #480 (2026-09-04, 13:22 UTC and
13:31 UTC comments). This document is the numbers and the per-report residual, not the design — the
design and its guard rails live in the script's own header comment.

## Why this Task exists, restated once because it is the reason the two projects below are treated
## differently from `agent-core`

`agent-core`'s own remaining 11 `started` entries are an EXHAUSTED residual: Task #492 already mined
them once, from this same machine's own transcripts, and recovered nothing further. `kekrop-framework`'s
2 and `dnd-helper`'s 8 were, before this run, simply UNMEASURED — Task #502's own description says so
directly ("this Task restores tokens and leaves every `started` exactly as it is... deliberately"),
deferring the whole class uniformly to #494 without ever checking whether either sibling project's local
transcripts could actually supply it. This run is that check.

## Scope

Task iids taken from a FRESH `tooling/inventory-report-gaps.cjs --host http://localhost:8929 --group
kekrop-lab` run's own `schemaGapClasses` (both `dispatches[].started: is required but missing` and
`dispatches[].started: must be of type string`), never from the stale counts named in earlier Task
descriptions — the same discipline #502 already applied. The fresh run found the identical iid lists
Task #503's own residual report (2026-09-04) had already named, confirming nothing shifted in the
interim:

* `kekrop-framework/back/core` — 2 reports: `226, 228`.
* `dnd-helper/back/core` — 8 reports: `23, 24, 25, 26, 46, 47, 57, 59`.

`dispatches[].tokens` (already closed by #502) and every other gap class are untouched by this run —
this script writes `started`/`.ended` only, nothing else.

## Method (pointer, not restated)

Per project: fetch each target Task's finalized report note (`architect.pat`, falling back to
`agent.pat` — never `coder.pat`), mine every local transcript under this project's own transcript
directory/ies via `tooling/mine-dispatch-tokens.cjs --session <path> --all` (spawnSync, no shell — the
already-reviewed miner, never re-implemented), group both the mined dispatches and the report's own
`dispatches[]` entries by `(role, kind)`, and fill `started`/`.ended` on an entry ONLY where (a) that
field is currently missing/null on the entry itself, AND (b) the mined-group size for that
`(task, role, kind)` EXACTLY equals the report's own group size — any mismatch refuses the WHOLE group
rather than guessing a pairing. This is Task #492's own position-cursor method, not #502's windows-file
method: a windows-file needs an EXISTING `started`/`ended` pair to build its own windows from, which is
circular for the exact field this run exists to fill. See `tooling/repair-505-started.cjs`'s own header
for the full design and guard rails.

**Local transcript directories used, per project** (`~/.claude/projects/<dir>`, this machine only —
matches #502's own precedent exactly):

| GitLab project | Local transcript directory/ies | Sessions found |
|---|---|---:|
| `kekrop-lab/dnd-helper/back/core` | `C--dev-dnd-helper-back` | 55 |
| `kekrop-lab/kekrop-framework/back/core` | `C--dev-kekrop-framework-back` + `C--dev-Java-framework-kekrop-framework` (checkout moved mid-history — both mined) | 45 |

## Result, per project

| Project | Target reports | Entries with a gap | Entries filled | Entries refused | Reports changed | Notes written |
|---|---:|---:|---:|---:|---:|---:|
| `dnd-helper` | 8 | 19 | 18 | 1 | 8 | 8 |
| `kekrop-framework` | 2 | 4 | 4 | 0 | 2 | 2 |
| **Total** | **10** | **23** | **22** | **1** | **10** | **10** |

Every one of the 10 target reports was changed and every write succeeded — `notes_written` equals
`reports_fetched` for both projects, zero `write_failures`. Both `started` and `.ended` were filled
together on every recovered entry (they were null in the same places, exactly as the Task's own
description predicted); no entry that already carried a value was touched.

## Why nothing was ever a guess

Every fill above came from an exact `(task, role, kind)` group-size match between the report's own
entries and this run's own mined transcript dispatches — the identical safety rule #492 already used.
The one refusal (`dnd-helper` #57, `tech-writer|rework`, seq 2) is a genuine 0-mined-vs-1-needed case:
zero local transcript activity attributed to that specific round, so it is left exactly as it was, with
the reason recorded rather than paired by position with any other entry. Nothing here was averaged,
estimated, or back-computed from a neighbouring field.

## Independent verification — a fresh `inventory-report-gaps.cjs --group` run, before vs. after

| Project | `dispatches[].started` gap before | after | schema-valid before | after |
|---|---:|---:|---:|---:|
| `dnd-helper` | 8 | 1 | 42 | 49 |
| `kekrop-framework` | 2 | 0 | 103 | 105 |

`kekrop-framework`'s `started` gap closes completely (2 → 0), moving both reports to schema-valid.
`dnd-helper`'s drops from 8 to 1 (the one genuine refusal above), moving 7 reports to schema-valid — the
`+7` delta (42 → 49) matches this run's own `reports changed` count for the 7 fully-recovered reports
exactly (task #57 stays schema-invalid on this class, since it still carries one unfilled entry).

## The residual — now a measurement, not an assumption

| Project | Report / entry | State |
|---|---|---|
| `dnd-helper` | #57, `dispatches[].started`/`.ended` seq 2 (`tech-writer`, `rework` round) | **Exhausted — mining ran, nothing available.** Every other `(role, kind)` group on this same report matched and was filled; this one specific round found zero attributed transcript activity on this machine. |

No other residual remains in either sibling project for this class. Combined with `agent-core`'s
already-exhausted 11 (Task #492) and this run's own 1, the group-wide `dispatches[].started` residual is
now **12 entries, all measured as exhausted (mining ran, nothing available) rather than merely
deferred-and-unmeasured** — the distinction this Task existed to establish. The decision on what to do
with that residual (accept as permanently invalid / add an honest escape field the way `tokensUnavailable`
exists for tokens / delete the entries) stays exactly where it was left on #494 — this Task only makes
sure the residual it is eventually decided about is a measured one, per its own "Done when".

## Read-only-except-for-the-authorized-write attestation

The only network writes this run performed are the 10 `updateNote` calls named above, each byte-safe
round-trip-verified by `gitlab.cjs`'s own client before this script ever reports success. Every other
step (fetch, mine, compute) is read-only. No token appeared on any command line or in any committed
file; credential resolution was `architect.pat` (used throughout this run — `agent.pat` was never
needed as a fallback).

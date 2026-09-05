# Group-wide token-split repair — this run's own numbers (Task #502)

Record of the one time `tooling/repair-502-token-splits.cjs` was run, with `--write`, against the
`dispatches[].tokens: token-split-unmeasured` close-gate class on the four OTHER projects under the
`kekrop-lab` group plus this project's own residual — enabled by the one-off §7 override recorded on
Issue #480 (2026-09-04 13:22 UTC and 13:31 UTC comments). This document is the numbers and the
per-project residual list, not the design — the design and its guard rails live in the script's own
header comment.

**Scope, and the one deliberate difference from Task #492:** token split ONLY.
`dispatches[].started`/`.ended` are read (to build `mine-dispatch-tokens.cjs`'s own windows-file) but
never written — the decision on the `started` residual stays deferred on Task #494, exactly as Task
#502's own description requires. `tokensUnavailable` is measured, never written (see "Post-run residual
needing tokensUnavailable" below).

## Baseline vs. a fresh count — a finding, not reconciled away

Task #502's own description carried a group residual of 79 (`kekrop-framework` 41, `agent-core` 26,
`dashboard` 9, `dnd-helper` 3), measured at an earlier point in this Issue's own run. A FRESH
`tooling/inventory-report-gaps.cjs --group kekrop-lab` run, taken immediately before this repair, found
**89** instead:

| Project | Task #502's stated baseline | Fresh count (this run's own input) |
|---|---:|---:|
| `kekrop-lab/dashboards/dashboard` | 9 | 9 |
| `kekrop-lab/agent-core/instructions` | 26 | 27 |
| `kekrop-lab/dnd-helper/back/core` | 3 | 3 |
| `kekrop-lab/kekrop-framework/back/core` | 41 | 50 |

The `agent-core`/`kekrop-framework` growth is consistent with the masking effect already documented on
Issue #480 (2026-09-04 08:42 UTC comment) and Task #500's own close: the schema validator returns the
FIRST failing field only, so fixing one class (Task #500's form repairs, landed moments before this run)
routinely unmasks a next one that was hiding behind it — a report that used to fail on
`dispatches[].model`/`qa`/`review` before ever reaching the token-split check now reaches it and is
counted. This run used the FRESH 89-report list, per Task #502's own instruction, never the stale 79.

## Method (pointer, not restated)

Per project: fetch each target Task's finalized report note (architect.pat, falling back to agent.pat —
never coder.pat), build a `mine-dispatch-tokens.cjs --windows-file` boundary from that report's OWN
`dispatches[]` `started`/`ended` values (already-complete entries marked `excluded: true`, so their own
timeframe cannot bleed into a neighbouring entry's count), mine every local transcript under this
project's own transcript director(y/ies), and write back ONLY the entries where the windowed mining
matched exactly. All of this is `tooling/backfill-dispatch-tokens.cjs`'s own OFFLINE-mode compute path
(`--reports-file`/`--write-out`) — reused, not reimplemented — invoked as a subprocess from this Task's
own script, never touching the network itself; the actual GitLab read/write goes through
`tooling/mcp-gitlab/gitlab.cjs`'s vetted client (architect/agent credential resolution, byte-safe
round-trip verification), the same mechanism Task #492/#499 already established. See
`tooling/repair-502-token-splits.cjs`'s own header for the full design and guard rails.

**Local transcript directories used, per project** (`~/.claude/projects/<dir>`, this machine only —
another machine could carry a different, non-overlapping set):

| GitLab project | Local transcript directory/ies | Sessions found |
|---|---|---:|
| `kekrop-lab/dashboards/dashboard` | `C--dev-dashboard` | 43 |
| `kekrop-lab/agent-core/instructions` | `C--dev-agent-core` | 139 |
| `kekrop-lab/dnd-helper/back/core` | `C--dev-dnd-helper-back` | 55 |
| `kekrop-lab/kekrop-framework/back/core` | `C--dev-kekrop-framework-back` + `C--dev-Java-framework-kekrop-framework` (checkout moved mid-history — both mined) | 45 (6 + 39) |

## Result, per project

| Project | Target reports | Entries measured | Entries filled | Entries left null | Reports changed | Notes written |
|---|---:|---:|---:|---:|---:|---:|
| `dashboard` | 9 | 28 | 28 | 0 | 9 | 9 |
| `agent-core` | 27 | 99 | 21 | 78 | 10 | 10 |
| `dnd-helper` | 3 | 5 | 3 | 2 | 1 | 1 |
| `kekrop-framework` | 50 | 215 | 2 | 213 | 1 | 1 |
| **Total** | **89** | **347** | **54** | **293** | **21** | **21** |

`dashboard` is the one project where every single target report's transcript still exists locally and
matched exactly — full recovery, 0 residual. `kekrop-framework` is the opposite extreme: only Task #298
(both its `reviewer` entries) matched anything at all; every other one of its 49 remaining target Tasks'
`coder`/`devops`/`reviewer`/`qa`/`tech-writer` entries found zero local transcript activity in their own
recorded time window. This is a measurement, not a defect in the script: `kekrop-framework`'s own two
local transcript directories together hold only 45 sessions total, evidently not covering most of these
Tasks' own dispatch history on this machine — exactly the "another project's transcripts may simply not
exist on this machine" case Task #502's own description names, reproduced here as the dominant outcome
for this one project rather than a scattered exception.

## Why nothing was ever a guess

Every fill above came from `mine-dispatch-tokens.cjs`'s own windows-file mode — a dispatch entry's
mined value is keyed to its OWN `(task, seq)` window, built from that entry's own recorded
`started`/`ended`, never a position cursor across a `(role, kind)` group the way Task #492's own
simpler method (no windows-file, `started` itself still missing at that point) had to use. This is
stricter than a group-count safety check: there is no ambiguity to refuse in the first place, because
each entry's own window is either matched (its recorded timeframe holds mined usage) or not (it holds
none) — never "matched to the wrong sibling entry". Nothing here was averaged, estimated, or
back-computed from a neighbouring field.

## Post-run residual — needing `tokensUnavailable`, never written by this run

`tokensUnavailable` is written by `report_finalize` only, and it refuses once a report is already
finalized — every report this Task touches is long finalized. Task #502's own instructions are explicit:
measure this count, do not resurrect Task #492's one-off bypass script for it, and do not write a
permanent one. The counts below are every target report whose `dispatches[]` entries are ALL still null
after this run — the set that would need `tokensUnavailable`, if and when the user authorizes writing
it:

| Project | Reports needing `tokensUnavailable` |
|---|---:|
| `dashboard` | 0 |
| `agent-core` | 17 — `#5, #16, #36, #37, #38, #39, #63, #80, #98, #103, #104, #105, #106, #107, #111, #115, #462` |
| `dnd-helper` | 2 — `#8, #9` |
| `kekrop-framework` | 49 — `#141, #143, #144, #145, #147, #148, #149, #150, #151, #157, #158, #159, #160, #161, #162, #163, #164, #166, #167, #168, #169, #170, #171, #172, #173, #174, #175, #181, #182, #183, #184, #185, #189, #190, #194, #195, #196, #199, #201, #202, #203, #204, #205, #206, #207, #212, #220, #222, #224` |
| **Total** | **68** |

## Independent verification — a fresh `inventory-report-gaps.cjs --group` run, before vs. after

| Project | `token-split-unmeasured` before | after | `schemaValidCount` before | after |
|---|---:|---:|---:|---:|
| `dashboard` | 9 | 0 | 63 | 63 |
| `agent-core` | 27 | 17 | 367 | 367 |
| `dnd-helper` | 3 | 2 | 41 | 42 |
| `kekrop-framework` | 50 | 49 | 85 | 103 |

The `dashboard`/`agent-core` deltas (9→0, 27→17) match this run's own `notes_written` exactly (9, 10).
`dnd-helper`'s `schemaValidCount` moved 41→42 with only 1 note written by this run — a schema-class
report became valid independently in between the two inventory runs, not caused by this repair
(this run touches only `closeGateClasses`, never `schemaGapClasses`). `kekrop-framework`'s
`schemaValidCount` moved 85→103 (+18) between the two runs despite this repair writing only ONE note
there — concurrent work on that project's own reports plainly landed between the "before" and "after"
inventory snapshots. Both movements are reported here exactly as found, never reconciled to make this
run look like the sole cause.

## Note on tooling reuse — flagged for the Architect, not resolved unilaterally

`tooling/backfill-dispatch-tokens.cjs` carries its own explicit self-classification marker,
`Classified human-only, Task #318 — no self-resolving PAT-file fallback here on purpose`
(`docs/decisions/tooling-execution-contexts.md`'s own table). This run's script,
`tooling/repair-502-token-splits.cjs` (itself `Classified agent-facing`), invokes
`backfill-dispatch-tokens.cjs` as a child process, but ONLY its OFFLINE mode (`--reports-file`/
`--write-out`) — the mode that needs no `GITLAB_TOKEN` and makes no network call at all, i.e. exactly
the axis the `human-only` marker's own stated reason ("no self-resolving PAT-file fallback") is about
in the first place; every actual GitLab read/write in this run goes through this Task's own script and
`gitlab.cjs`'s architect/agent-resolving client, never through `backfill-dispatch-tokens.cjs` itself.
Whether reusing an already-reviewed human-only tool's pure-local compute path this way, from a one-off
agent-facing wrapper under an explicit Issue-level override, is the accepted shape or needs its own
decision is left here for the Architect — this run did not treat the question as already settled.

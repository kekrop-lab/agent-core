# Group-wide decided-key removal and null-model fill — this run's own numbers (Task #507)

Record of the one time `tooling/report-schema-normalize.cjs` was run, with `--write`, against exactly
two of #503's residual classes — decisions #3/#4/#10/#11 on the #503 residual table
(`docs/group-report-final-residual.md` §5) — enabled by a **fresh** one-off §7 cross-project
authorization the user gave after Task #504 closed the previous grant (Issue #480). This document is
the numbers, the per-project residual list and one genuine finding this run's own second half unmasked
— not the design, which lives in the script's own header comment ("THE FILL-DECIDED-MODEL MODE" /
"THE REPAIR MODE" / `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` / `TOP_LEVEL_DECIDED_REMOVE_KEYS`).

**Scope, and nothing beyond it.** Two classes only:

1. Three decided keys removed — `dispatches[].round`, `dispatches[].aborted`, top-level `verify` — but
   **not all three the same way**, after a correction made in this Task's own rework r1 (see "Correction
   (rework r1)" below): `round` and `verify` are structural leftovers with no content of their own and
   are removed BY NAME, wherever found, via `--repair --write`'s closed-list removal
   (`DISPATCH_ENTRY_DECIDED_REMOVE_KEYS = ['note', 'round']` and the new, parallel
   `TOP_LEVEL_DECIDED_REMOVE_KEYS = ['verify']`); `aborted` can carry meaningful per-instance prose, so it
   is removed only from the ONE, explicitly named `(task, seq)` the decision actually covers, via a new,
   sixth CLI mode, `--remove-decided-key --key aborted --entries <task>:<seq>`.
2. `dispatches[].model: null` set to `{"family": "sonnet", "id": null}` — a value **set by user
   decision, not measured or recovered from any source** — via a new, fifth CLI mode,
   `--fill-decided-model`, added to `report-schema-normalize.cjs` this Task specifically because folding
   this into `repairModelField`'s own closed vocabulary would have applied the decision silently to every
   future null model too, with no per-report record that it was decided rather than recovered. Every
   report this mode touches gets exactly one `corrections[]` entry appended, naming the filled
   `dispatches[<seq>].model` path(s) and a reason stating "set by user decision ... not measured or
   recovered from any source" — visible in the data itself, not only in this Task's own description.

Every other class on #503's residual — `dispatches[].started` (both shapes), `dispatches[].tokens:
token-split-unmeasured`, the four undecided `pipelines[].kind` values, `mr: finalized-mr-null`,
`code: finalized-field-missing`, `review`/`qa: finalized-*-null`, `by_severity: null` — is untouched.

## Correction (rework r1) — `aborted` pulled out of the blanket closed list

The FIRST version of this run put `aborted` on `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` alongside `round`,
applying the removal by key name, wherever found — exactly like `note`/`round`. That was wrong. The
decision on this class was taken against a count of ONE (`dashboard` #50, value the plain boolean
`true`), the only occurrence visible at decision time. `agent-core` #60's own `dispatches[3].aborted`
(value a human-written prose incident note — see "A genuine finding" below) was masked behind that same
report's `dispatches[].model: null` gap and was never seen by whoever made the decision; it is not part
of what was decided, and treating the two occurrences as the same fact because they share a key name is
exactly the substitution this whole line of work exists to remove (`manifesto.md` §3). Left as a blanket
rule, the very next unscoped `--repair --write` — run by anyone, for any reason, including this Task's
own future self — would have silently deleted #60's note too.

**The fix:** `aborted` is no longer on `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` at all.
`report-schema-normalize.cjs` gained a new, sixth mode instead, `--remove-decided-key --key <name>
--entries <task>:<seq>[,...]` — the identical "explicit, caller-named, never inferred" shape
`--fill-decided-model` already established for exactly this reason, reused rather than reinvented, and a
new closed vocabulary of its own (`SCOPED_DECIDED_REMOVE_KEYS = ['aborted']`) so a caller cannot name an
arbitrary field by typo. `note`/`round`/`verify` stay on the blanket, name-based lists — they are
structural leftovers of an older report form, never observed to carry content a decision could leave
un-reviewed by naming the key alone. **`dashboard` #50's own live removal, performed in the run described
below, needed no re-doing**: it targeted exactly the one occurrence the decision covers, the same
outcome the new scoped mode would have produced — only the MECHANISM changed, not the result. `agent-core`
#60 stays completely untouched, in the residual, as a class with no decision (see "A genuine finding"
below) — a future decision on it goes through `--remove-decided-key`, never a blanket
`--repair --write`.

## Method

Iid lists were taken from a **fresh** `tooling/inventory-report-gaps.cjs --host http://localhost:8929
--group kekrop-lab` run (read-only by construction), never from the counts printed in this Task's own
description — every one of those counts matched the fresh run exactly (see "Counts confirmed" below).
For the null-model fill, the exact `seq`(s) carrying `model: null` on each of the 16 reports were read
directly — the 13 `agent-core` reports via the `report_get` MCP tool (this session's own project), the
3 sibling-project reports (`kekrop-framework` #179/#180, `dnd-helper` #31) via a small, read-only,
throw-away Node script mirroring `report-schema-normalize.cjs`'s own credential resolution
(architect.pat, falling back to agent.pat, never coder.pat, same-host check against `origin`, token
never on argv or printed) — never guessed from array position alone, though in every case the `seq`
turned out to equal `index + 1`.

Before writing anything, both classes were run **dry** first (`--repair` / `--fill-decided-model`, no
`--write`) against exactly the target Tasks, and the printed `paths=[...]`/`seqs=[...]` were inspected to
confirm each dry run would touch **only** the two decided fields — zero `model`/`kind`/`qa`/`review`/
`pipeline_kind`/`code` changes from `--repair`'s OTHER, already-established closed-vocabulary rules,
and zero `not_null`/`missing` refusals from `--fill-decided-model` — before the matching `--write` run.
Every write was verified by `report-schema-normalize.cjs`'s own re-fetch-and-deep-equal check (never a
bare 200 read as success).

## Counts confirmed — the fresh run agreed with this Task's own description on every number

| Class | Project (count) | Group total (Task description) | Fresh inventory (this run) |
|---|---|---:|---:|
| `dispatches[].round` | `agent-core` | 18 | 18 |
| `dispatches[].aborted` | `dashboard` | 1 | 1 |
| `verify` (top-level) | `agent-core` | 1 | 1 |
| `dispatches[].model: null` | `agent-core` (13), `kekrop-framework` (2), `dnd-helper` (1) | 16 | 16 |

No disagreement to report on the counts themselves.

## What was removed — decided keys

| Project | Task (report) iids | Entries removed | Removed key(s) |
|---|---|---:|---|
| `agent-core/instructions` | 224, 241, 249, 251, 252, 259, 260, 261, 262, 263, 264, 269, 270, 271, 272, 273, 275, 277 | 54 (`dispatches[].round`, 2-7 per report) | `dispatches[].round` |
| `agent-core/instructions` | 6 | 1 | top-level `verify` |
| `dashboards/dashboard` | 50, `seq: 1` | 1 (`dispatches[0].aborted`, value `true`) | `dispatches[].aborted` |

19 reports written on `agent-core` in one `--repair --write` invocation (55 total key removals: 54
`round` + 1 `verify`), 1 report written on `dashboard` in a second invocation. Every write verified.
**`dashboard` #50's own removal was performed before the "Correction (rework r1)" below landed, using
what was then the blanket `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` mechanism — it targeted exactly the one
`(task, seq)` the decision covers, the identical outcome the corrected, scoped `--remove-decided-key`
mode now represents; the write itself needed no redoing, only the tool's own mechanism did.**

## What was filled — the decided null-model value

`{"family": "sonnet", "id": null}`, plus one `corrections[]` entry per report.

| Project | Task (report) iids | `seq`(s) filled |
|---|---|---|
| `agent-core/instructions` | 14 | 2, 4 |
| | 53 | 2, 4 |
| | 54 | 2, 4 |
| | 56 | 2, 4 |
| | 57 | 2 |
| | 58 | 2, 4 |
| | 59 | 2, 5 |
| | 60 | 2, 4, 5 |
| | 61 | 2, 4 |
| | 62 | 2, 4 |
| | 77 | 1, 2, 3, 4, 5, 6 (every dispatch on this report) |
| | 117 | 1, 3, 4, 6 |
| | 195 | 1, 3 |
| `kekrop-framework/back/core` | 179 | 1, 2, 3, 4, 5, 6, 7 (every dispatch on this report) |
| | 180 | 1, 2 |
| `dnd-helper/back/core` | 31 | 1, 2 |

32 + 9 + 2 = **43 entries filled across 16 reports** — coincidentally the exact "43 null occurrences
group-wide" figure `docs/decisions/dispatch-model-kind-legacy-decode.md` recorded back when Issue #459
first measured this class (before any of it was repaired), a consistency check this run did not go
looking for but is worth naming.

## A fresh inventory confirms both classes at zero — for the SPECIFIC instances authorized

Post-write `tooling/inventory-report-gaps.cjs --group kekrop-lab` run:

* `dispatches[].round` — **0** everywhere (was 18 on `agent-core`).
* `dispatches[].aborted` (the specific `dashboard` #50 occurrence, value `true`) — **0** on `dashboard`.
* top-level `verify` — **0** everywhere (was 1 on `agent-core` #6).
* `dispatches[].model: must be of type object` (null) — **0** everywhere (was 13 + 2 + 1 = 16).

## A genuine finding this run's own second half unmasked — reported, not silently fixed

Fixing an earlier-in-schema class routinely unmasks the next one (the masking effect
`docs/group-report-final-residual.md` §4 already names group-wide) — this run reproduces it on
`agent-core` specifically, on exactly the reports this run itself touched:

* **`agent-core` #259** (one of the 18 `round`-repaired reports) now shows `dispatches[].started: is
  required but missing` — it simply moved into the ALREADY-KNOWN, already-deferred `started` class
  (`docs/group-report-final-residual.md` §5, Reason 1/2), which now lists 9 agent-core iids instead of
  8. Not a new decision.
* **`agent-core` #14** (one of the 16 model-filled reports — the very report Task #495's own header
  comments already cite as the flagship `by_severity: null` example) now shows `review.rounds[].
  by_severity: must be of type object` — the ALREADY-KNOWN, already-flagged open policy question
  (`docs/group-report-final-residual.md` §5, "`by_severity.*: null` at the round level... It remains an
  open policy question"). Not a new decision.
* **`agent-core` #6** (the `verify`-repaired report) now shows `review.rounds[].by_severity.info: is not
  a recognized argument` — a stray `info` key inside one round's `by_severity` object. **This is a
  genuinely NEW class, never named in any prior decision table** — distinct from the three retired
  counters (`unspecified`/`untagged`/`observation`) `repairBySeverityFold` already knows how to fold.
  Left completely untouched; needs its own decision.
* **`agent-core` #60** (one of the 16 model-filled reports) now shows `dispatches[].aborted: is not a
  recognized argument` on `dispatches[3]` (`seq: 4`) — a SECOND, previously-masked `aborted` occurrence,
  distinct from the one this Task was authorized to remove (`dashboard` #50, value the boolean `true`).
  **Its value is materially different and was never seen by whoever decided "the `dashboard` #50
  `aborted` occurrence is safe to discard": `"parked by user before any action; re-dispatch reviewer
  verification on resume"` — a human-written incident note, not a stray flag.** This is exactly the
  finding that drove the "Correction (rework r1)" above: `aborted` was pulled out of the blanket,
  name-based `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` precisely so a future unscoped `--repair --write`
  cannot reach #60 by accident any more. Left completely untouched by this Task, and stays that way — it
  goes into the residual **as a class with no decision**, not as a pending "obvious" fix; closing it
  needs its own explicit `(task, seq)` decision through `--remove-decided-key`, never an inference from
  the `dashboard` #50 count.

None of these four were touched by this Task, in either the removal pass or the fill pass — the dry-run
confirmation before each `--write` (see "Method" above) already proved neither pass would reach them
*before* they existed as findings at all; they surfaced only in the POST-write inventory, which this
section reports rather than reconciles away.

## Credential discipline

`report-schema-normalize.cjs`'s own `resolveToken()` already tries `architect.pat` then `agent.pat`
only (never `coder.pat`) for every write in this run. The one read-only helper this run also used (to
resolve `dispatches[].model` `seq` values on the two sibling-project reports `report_get` cannot reach)
mirrors the identical order. The token was never placed on any command line and never printed.

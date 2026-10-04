### REP-TOKEN-1 — Each dispatch entry carries a measured token split, or all of it is null
- **kind:** req

The fields are `input`, `output`, `cache_read`, `cache_write` and `cache_write_1h` (the one-hour-TTL subset of `cache_write`), plus `tokens`, the measured total `input + output + cache_read + cache_write`; `cache_write_1h` is not added again.
All six are `null` together when the split cannot be measured, never an older differently-scaled figure.
They are additive to schema `kekrop-task-report/1`, so no version bump.

### REP-TOKEN-2 — tokens was redefined from a blended guess to a measured sum, and its meaning is told apart by the sibling fields
- **kind:** info

The earlier figure was never a billed volume: API pricing charges the four populations at rates up to 50 times apart.
A consumer tells the meanings apart by whether `input`, `output`, `cache_read` and `cache_write` exist on the same entry: total absence marks a report that predates the redefinition, and presence (populated or `null` together) marks the measured meaning.
`cache_write_1h` is carried separately only because the source has it and a local transcript does not survive forever.

### REP-TOKEN-3 — report_finalize measures the token split itself, from a journal first and a transcript second
- **kind:** req

For every entry still all-null it tries, in order, (1) the durable local journal a `SubagentStop` hook appends to when a dispatch finishes, which holds the numbers and not just a transcript path, then (2) the dispatched session's own local transcript with the same attribution as the miner, then (3) writes a machine-readable reason (REP-TOKEN-4) and finalizes regardless.
The result is merged into the entry appended live, never a new entry.
`report_patch_dispatch` can still be used by hand for a pre-emptive backfill.

### REP-TOKEN-4 — tokensUnavailable is chosen by the server from a closed set and is never caller input
- **kind:** req

A `report_finalize` call that still passes `tokensUnavailable` is refused, naming the replacement.
The closed set (`tools/lib/token-split-reason.cjs`): `transcript-gone` (once locatable, now deleted), `dispatch-interrupted-unreadable` (neither journal nor transcript ever attributed anything), `attribution-unresolvable` (transcripts exist but the join never named this dispatch; reserved for a human-directed retroactive repair) and `no-dispatches` (for a later repair path populating a Task with no entries; never written by `report_finalize`).
An empty `dispatches[]` needs no reason.

### REP-TOKEN-5 — The free-text unmeasurable escape was replaced because it became a standing excuse
- **kind:** info

Under the earlier design a caller-supplied reason let a Task close over an all-null split; four Tasks asserted "cannot be measured" and every one had a complete mineable split on disk.
The tool had been asking the party it could not verify to certify its own un-measurability; "the server cannot measure this" was never a structural limit, because nothing had wired the measurement into its write path.
The closed set separates "gone", "never captured" and "nothing to capture", which one freeform string could not serve.
Reports closed under the old design keep their reasons; only the write path changed.

### REP-TOKEN-6 — Closing never becomes harder over an unrecoverable token split
- **kind:** req

`report_finalize` never refuses over the split, in either direction: it resolves what it can and records a reason for the rest.
The schema invariant is unchanged and enforced at close: a non-empty `dispatches[]` never persists all-null with no reason recorded (`validateTokenSplitPresence`, reused by `validateFinalizedCompleteness`); it is now satisfied by the tool's own measurement rather than a caller's assertion.

### REP-TOKEN-7 — The transcript fallback is mandatory because SubagentStop does not fire for an interrupted dispatch
- **kind:** info

Measured directly: a `TaskStop`-killed sub-agent produced pre- and post-tool events and no `SubagentStop`, while its transcript survived with usage intact.
A journal-only design would therefore have a permanent gap for exactly the crashed or interrupted dispatches that most need a reason.

### REP-TOKEN-8 — The miner attributes usage to an agent by an exact join, never by wall-clock overlap
- **kind:** req

The orchestrating session's parent transcript ties an `agentId` to the dispatch label `<role> · #<iid> · <subject>` (a `rework r<N>` subject for rework) through a `<task-notification>` block; the agent's own sub-agent transcript, keyed by the same `agentId`, carries the usage.
Overlap alone cannot tell apart the several dispatches a parallel round lands in one window.
The miner is `tooling/mine-dispatch-tokens.cjs`; `report_finalize` and `tooling/dispatch-token-journal.cjs` reuse its per-transcript summation, never a second procedure.

### REP-TOKEN-9 — The miner counts each message once and never folds an unattributable agent into another dispatch
- **kind:** req

It keeps only the last usage record seen for a `message.id`, because a partial checkpoint and the final line can both appear in a transcript.
An agent that no `<role> · #<iid> · <subject>` label attributes is skipped for merging, and reported as a count with its `agentId` list, never spread into another dispatch's totals and never silently dropped.
It emits raw counts (the five fields and each agent's first and last timestamp) and never a rate, currency figure or cost estimate.

### REP-TOKEN-10 — Mined entries map onto a report's dispatches by role, kind and order within the Task
- **kind:** req

The position within the Task's own dispatch sequence disambiguates repeated `role`+`kind` pairs, such as two rework rounds by one role; timestamp proximity to a guessed round boundary is not used.

### REP-TOKEN-11 — One resumed agent's messages are partitioned across its rounds by each round's recorded start
- **kind:** req

`tooling/backfill-dispatch-tokens.cjs` builds a windows file from a report's own `dispatches[]` and drives the miner with it.
A message belongs to the round whose `started` was the last at or before the message's timestamp; `ended` is never an upper cut, so a message between one round's close and the next round's start is not dropped.
A round whose timing is unusable (missing, or a zero-length auto-closed window) still cuts its neighbours but is never a destination; its messages are counted as unattributable.

### REP-TOKEN-12 — Without a windows file a resumed agent's rounds collapse into one summed record
- **kind:** info

Resuming a role's sub-session across rounds is the norm, so one `agentId` can span several rounds in one transcript with no internal boundary.
The single mined record then carries the summed usage under the last label, which fills the first same-`(role, kind)` position with an inflated sum and leaves later ones `null`; a report alone cannot show this.
Decision: keep `agentId` attribution as the default and mark the limit, rather than rewrite the miner to time-window slicing, which adds a boundary-misattribution failure mode with no per-message ground truth to verify against.

### REP-TOKEN-13 — The miner and backfill run only on the machine that holds the transcripts, never in CI
- **kind:** req

Transcripts live under `~/.claude/projects/...` on the machine that ran the dispatch and are absent from a CI job's filesystem.
The miner is a local, read-only, on-demand tool, never wired into a pipeline.

### REP-TOKEN-14 — The backfill never touches an entry whose token split is already complete
- **kind:** req

`isCompleteSplit()` skips any entry with all six token fields present and non-null, matched or not, before the mined cursor is consulted.
Decision: a resumed agent's collapsed mining unit can present itself as a legitimate match and silently outrank a correct smaller stored figure; entry-level protection subsumes the earlier report-level rule (run only over reports with no token fields) and also lets a report with one incomplete entry be backfilled safely.

### REP-TOKEN-15 — The all-null sweep runs on every report-touching call, not once at close
- **kind:** req

`report_append_dispatch`, `report_patch_dispatch`, the round-open of `status_transition` and `handoff_accept`, and `handoff_signal` each sweep the report's `dispatches[]` through `resolveTokenSplit` as a side effect of their own write.
`handoff_signal` does so only when its label was genuinely just added; a duplicate call re-reads and re-writes nothing.
Decision: a single attempt at close is the worst moment, since Claude Code prunes transcripts on a rolling cycle, and a side effect leaves nothing for anyone to remember.

### REP-TOKEN-16 — A window that is still open or only guess-bounded is never a bucketing target
- **kind:** req

`isUsableWindow` (`tools/lib/window-usability.cjs`) excludes a window whose `ended` is `null`, or whose bound is guessed (`finalizeUpperBound: true`, or the legacy `autoClosed` with `ended === started`).
An excluded window still acts as a partition boundary, so a running round's messages never bleed into an earlier closed round.
A measured entry is never re-measured, so a wrong number would freeze; the accepted consequence is that a round never explicitly closed stays unmeasurable even at `report_finalize` time.

### REP-TOKEN-17 — Residual all-null entries are classified by whether any known transcript is gone
- **kind:** req

`resolveTokenSplit` tracks `missingTranscriptSeqs` (agent-scoped step) and `missingTranscriptRoles` (role-scoped step), including transcripts known only through the journal's `agent_transcript_path`, and classifies an entry with a vanished transcript as `transcript-gone`, not `dispatch-interrupted-unreadable`.
No fifth reason was added: the vocabulary already drew the distinction, and the defect was a check too narrow to reach every source of the same fact.

### REP-TOKEN-18 — The incremental transcript cache stores deduplicated per-message data, not per-window totals
- **kind:** info

`tooling/transcript-message-cache.cjs` keeps per-message records because the window set changes on almost every call that sweeps, which would invalidate a cache keyed to one window configuration; re-bucketing an in-memory set against the new windows (`bucketMessages()`) is cheap.
A cached scalar total cannot be re-bucketed against a changed window list at all.

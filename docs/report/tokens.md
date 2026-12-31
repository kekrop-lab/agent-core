### REP-TOKEN-1 — Each dispatch entry carries a measured token split, or all of it is null
- **kind:** req

The fields are `input`, `output`, `cache_read`, `cache_write` and `cache_write_1h` (the one-hour-TTL subset of `cache_write`), plus `tokens`, the measured total `input + output + cache_read + cache_write`; `cache_write_1h` is not added again.
All six are `null` together when the split cannot be measured, never an older differently-scaled figure.
They are additive to schema `kekrop-task-report/1`, so no version bump.

### REP-TOKEN-2 — tokens is a measured sum, and its meaning is told apart by the sibling fields
- **kind:** info

`tokens` is a measured sum, not a billed volume: API pricing charges the four populations at rates up to 50 times apart.
A consumer tells the meanings apart by whether `input`, `output`, `cache_read` and `cache_write` exist on the same entry: total absence marks a report that predates the redefinition, and presence (populated or `null` together) marks the measured meaning.
`cache_write_1h` is carried separately only because the source has it and a local transcript does not survive forever.

### REP-TOKEN-3 — report_finalize measures the token split itself, from a journal first and a transcript second
- **kind:** req
- **depends:** REP-TOKEN-4

For every entry still all-null it tries, in order, (1) the durable local journal a `SubagentStop` hook appends to when a dispatch finishes, which holds the numbers and not just a transcript path, then (2) the dispatched session's own local transcript with the same attribution as the miner, then (3) writes a machine-readable reason (REP-TOKEN-4) and finalizes regardless.
The result is merged into the entry appended live, never a new entry.
`report_patch_dispatch` can still be used by hand for a pre-emptive backfill.

### REP-TOKEN-4 — tokensUnavailable is chosen by the server from a closed set and is never caller input
- **kind:** req

A `report_finalize` call that passes `tokensUnavailable` is refused, naming the replacement.
The closed set (`tools/lib/token-split-reason.cjs`): `transcript-gone` (once locatable, now deleted), `dispatch-interrupted-unreadable` (neither journal nor transcript ever attributed anything), `attribution-unresolvable` (transcripts exist but the join never named this dispatch; reserved for a human-directed retroactive repair) and `no-dispatches` (for a Task with no entries; never written by `report_finalize`).
An empty `dispatches[]` needs no reason.

### REP-TOKEN-5 — The unmeasurable reason is a closed set, not free text, because free text becomes a standing excuse
- **kind:** info

A caller-supplied free-text reason is not accepted for an all-null split: it would ask the party the tool cannot verify to certify its own un-measurability, though the server measures the split from the transcript on disk.
The closed set separates "gone", "never captured" and "nothing to capture", which one freeform string cannot serve.
Stored reports keep the reasons they carry.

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

### REP-TOKEN-12 — Without a windows file a resumed agent's rounds collapse into one summed record
- **kind:** info
- **depends:** PROC-PLATFORM-6

A later round is often a resume of the same sub-session (PROC-PLATFORM-6), so one `agentId` can span several rounds in one transcript with no internal boundary.
The single mined record then carries the summed usage under the last label, which fills the first same-`(role, kind)` position with an inflated sum and leaves later ones `null`; a report alone cannot show this.
Decision: keep `agentId` attribution as the default and mark the limit, rather than rewrite the miner to time-window slicing, which adds a boundary-misattribution failure mode with no per-message ground truth to verify against.

### REP-TOKEN-13 — The miner runs only on the machine that holds the transcripts, never in CI
- **kind:** req

Transcripts live under `~/.claude/projects/...` on the machine that ran the dispatch and are absent from a CI job's filesystem.
The miner is a local, read-only, on-demand tool, never wired into a pipeline.

### REP-TOKEN-15 — The all-null sweep runs on every report-touching call, not once at close
- **kind:** req

`report_append_dispatch`, `report_patch_dispatch`, the round-open of `status_transition` and `handoff_accept`, and `handoff_signal` each sweep the report's `dispatches[]` through `resolveTokenSplit` as a side effect of their own write.
`handoff_signal` does so only when its label was genuinely just added; a duplicate call re-reads and re-writes nothing.
Decision: a single attempt at close is the worst moment, since Claude Code prunes transcripts on a rolling cycle, and a side effect leaves nothing for anyone to remember.

### REP-TOKEN-16 — A window that is still open or only guess-bounded is never a bucketing target
- **kind:** req
- **depends:** REP-DISP-24

`isUsableWindow` (`tools/lib/window-usability.cjs`) excludes a window whose `ended` is `null`, or whose bound is guessed (`finalizeUpperBound: true`, or the legacy `autoClosed` with `ended === started`), or which carries the clock-step-back marker of REP-DISP-24 (a clamped zero-length window).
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

### REP-TOKEN-19 — The transcript message cache answers exactly what one cold full read of the append-only transcript would
- **kind:** req

`getMessagesIncremental` keeps one sidecar next to each transcript and reads only the tail past its stored offset. After any sequence of appends its answer equals a single cold full read made at the end (`dedupMessages` of `mine-dispatch-tokens.cjs`); a later line for an already-seen `message.id` overwrites it and never sums, so 55 replaces 5.
A trailing line without its newline is not counted until the newline arrives. A transcript that shrank is read in full again and drops the stale entries. A transcript that does not exist throws, never an invented empty answer.

### REP-TOKEN-20 — The transcript message cache changes only the cost of a sweep, never its answer
- **kind:** req

A cold read opens the transcript once; a warm sweep over an unchanged transcript opens it zero times, counted by the module's test-only open counter and not inferred from timing, and returns the cold answer. Ten consecutive warm sweeps are identical to one.
Deleting the sidecar changes nothing but cost: the answer is the same and a real open is paid again. `bucketAgentMessagesCached` returns the same `byWindow` and `unbucketed` as the uncached `bucketAgentMessages` over the same transcript and windows.

### REP-TOKEN-21 — An agent's history is the context of its last model request
- **kind:** req
- **depends:** MCP-REP-8

The history of a `dispatches[]` entry's agent is input plus cache read plus cache write of the last model request in its local sub-agent transcript, never a sum over requests; a record with all three at zero is not a request.
The transcript is found as the token split finds an entry's own agent: by the entry's `agent_id`, through the journal's `agent_transcript_path` for that agent or the `agent-<id>.jsonl` file of the entry's own session under the transcript root (MCP-REP-8). Exactly one existing file is required; none or several is not measurable.

### REP-TOKEN-22 — A history record gives the size, the threshold and where the next round goes
- **kind:** req
- **depends:** PROC-PLATFORM-6, REP-TOKEN-21

The record is `{seq, role, agentId, historyTokens, thresholdTokens, nextRound, unmeasuredReason}`: the entry's `seq`, `role` and `agent_id`, the history (REP-TOKEN-21), the constant `300000` with no setting to change it, and `nextRound`, `"resume"` for a history of at most the threshold and `"fresh"` above it (PROC-PLATFORM-6).
When the history cannot be measured (no readable report, no entry, no `agent_id`, not exactly one transcript, no request in it), `historyTokens` is `null`, `nextRound` is `"resume"` and `unmeasuredReason` says why in words; a value the report does not give (`seq`, `role`, `agentId`) is `null`. A measured record has `unmeasuredReason: null`.

### REP-TOKEN-23 — The measurement script's rounds: first, resumed, and later ones done fresh
- **kind:** req
- **depends:** SCR-17

A transcript counts when `agentType` in its `agent-<id>.meta.json` is `coder`, `tech-writer`, `reviewer` or `devops`. Its first user prompt opens round 1; each later one starting `The coordinator sent a message` opens the next. Tool results, compaction summaries, notifications and reminders open none; a round with no request is not counted.
Merge-only is judged without that header line or backticks, case ignored: the prompt's first 260 characters hold `merge-only`, `merge only`, `mergeOnly`, `merge round` or `only merges the default branch`, not after `not` or `not a`. Or all of: no line starts `Rework round <number>`; a sentence in those characters starts with merging `master`, `main`, the default branch or `it` (`the`, `current`, `origin/`, `git`, a leading `fetch` allowed) and holds no `then` or `first`; the prompt says `nothing else` or `no other change`.
Round 1 with a `Rework round <number>` line, or merge-only, is a later round done fresh; later prompts open resumed rounds.

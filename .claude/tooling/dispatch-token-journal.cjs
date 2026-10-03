#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * dispatch-token-journal — the ONE implementation of the durable local
 * dispatch-token-journal format (Task #539, Issue #537's SETTLED design).
 * A `SubagentStop` hook writes to it the instant a dispatch finishes
 * (`tooling/hooks/subagent-token-journal.cjs`); `report_finalize` will read
 * it, falling back to the transcript directly when a Task has no entry
 * (Task #540 — the sibling half of #537, out of scope here). This module is
 * the ONLY place either side may parse/build a journal line — a second
 * hand-rolled reader on the server side would be exactly the "two
 * implementations of one format" defect this repository already refuses
 * for `remine-report-fields.cjs` vs. `report-mining.cjs`.
 *
 * WHY THIS FILE LIVES DIRECTLY UNDER `tooling/`, NOT UNDER `tooling/hooks/`
 * OR `tooling/mcp-gitlab/`. Both consumers need it: the hook
 * (`tooling/hooks/subagent-token-journal.cjs`) and, next Task,
 * `tooling/mcp-gitlab/tools/report-finalize.cjs`. Those two directories
 * have no reach into each other today, and inventing one would be a new,
 * narrower coupling for no reason — `tooling/remine-report-fields.cjs`
 * already sets the precedent for "a sibling helper directly under
 * `tooling/` reaches into `mcp-gitlab/tools/lib/*.cjs` via a plain relative
 * `require()`", and `report-finalize.cjs` itself already reaches OUT of its
 * own `tools/` directory the same way (`require('../gitlab.cjs')`). A file
 * sitting directly under `tooling/` is therefore the one location both a
 * hook (`../dispatch-token-journal.cjs` from `tooling/hooks/`) and an MCP
 * tool module (`../../dispatch-token-journal.cjs` from
 * `tooling/mcp-gitlab/tools/`) reach with a plain relative `require()`,
 * with no new directory and no cross-tree coupling invented for this Task
 * alone.
 *
 * WHY THE NUMBERS, NEVER MERELY A PATH (Issue #537's own load-bearing
 * decision, restated here because it drives this file's own field list).
 * Claude Code prunes its own transcripts on a ~30 day cycle; a journal line
 * that stored only `agent_transcript_path` would decay exactly as fast as
 * the data it points at. Every journal line therefore carries the five
 * measured numbers themselves — `agent_transcript_path` is kept too, but
 * only as provenance for a human tracing a line back to its source, never
 * as something a reader needs to re-open to get a real value.
 *
 * ONE JOURNAL PER CLAUDE-CODE PROJECT DIRECTORY, DERIVED FROM THE
 * TRANSCRIPT PATH, NEVER FROM `cwd`. A dispatch's own worktree gives every
 * sub-session a different `cwd` (`isolation: "worktree"`, `core/
 * field-notes.md` §7) — deriving the journal's own location from `cwd`
 * would fragment one project's dispatch history across every worktree it
 * was ever dispatched into. `agent_transcript_path` itself is stable
 * regardless of worktree: Claude Code always writes
 * `<project-dir>/<session-id>/subagents/agent-<agentId>.jsonl`, where
 * `<project-dir>` is the SAME `~/.claude/projects/<sanitized-checkout-path>`
 * directory the TOP-LEVEL session (never the dispatched sub-session's own
 * worktree) already owns — see `docs/tooling-authoring.md` §1's own account of why
 * a dispatched sub-session's hooks and transcripts alike are anchored to the
 * top-level session's own project directory, not to whatever worktree a
 * dispatch prompt hands the sub-session. `journalPathForTranscript()` below
 * therefore walks three directories up from the transcript path
 * (`subagents` -> `<session-id>` -> `<project-dir>`) and places the journal
 * as a sibling of every session this project's local machine has ever
 * dispatched — a fixed, user-level location, never inside this (or any)
 * working copy.
 *
 * REUSE FOR THE MINING ITSELF: `mineTranscriptUsage()` below is a thin
 * wrapper over `tooling/mine-dispatch-tokens.cjs`'s own exported
 * `mineUsage()` — the exact same message.id dedup, the exact same five-field
 * sum, byte-for-byte, that tool already uses for every Architect-run backfill
 * and cross-check. This is what makes the Task's own cross-check
 * requirement ("the summed numbers match what mine-dispatch-tokens.cjs
 * reports for the same dispatch") true by construction rather than by two
 * copies happening to agree today.
 *
 * SCHEMA. Every journal line is one JSON object, one per appended line
 * (JSONL), carrying a `schema` marker (`JOURNAL_SCHEMA` below) so a future
 * reader can tell shapes apart across a format change instead of guessing.
 * Fields: `schema`, `ts` (when this line was appended, ISO 8601),
 * `session_id`, `agent_id`, `agent_type`, `description` (the raw dispatch
 * label the harness reports, MEASURED ALWAYS NULL — see "DEFECT 1" below —
 * kept in the schema only because `parseDispatchLabel()` is still a correct
 * parser for the shape a caller-repaired or future-harness line might
 * legitimately carry it in), `task` (the iid parsed out of that label, or
 * `null` when `description` itself is `null`/does not match the "<role> ·
 * #<iid> · <subject>" shape — never guessed), `role`/`kind` (parsed the
 * same way, both `null` on no match), `started`/`ended` (this ROUND's own
 * first/last usage-bearing timestamp — see "DEFECT 2" below for what that
 * means for `started` on every stop after the agent's first — or `null`
 * when the transcript carried no usage at all), the five token numbers
 * (`input`, `output`, `cache_read`, `cache_write`, `cache_write_1h`, ALSO
 * this round's own, not the transcript's running total — "DEFECT 2"), and
 * `agent_transcript_path` (provenance only, see above).
 *
 * DEFECT 1 — `description`/`task`/`role`/`kind` ARE STRUCTURALLY
 * UNATTRIBUTABLE FROM INSIDE THIS HOOK, MEASURED, NOT MERELY UNTESTED
 * (Task #548). This file's own header used to claim the `SubagentStop`
 * payload carries `description` as "the raw dispatch label" — that claim
 * was never verified against a real dispatch and is FALSE: measured
 * directly against every one of 47 real `SubagentStop` payloads this
 * project's own local journal recorded on 2026-09-06, `description` was
 * `null` on all 47. The natural next guess — read the label out of the
 * PARENT session's own `<task-notification>` block instead, the same one
 * `tooling/mine-dispatch-tokens.cjs`'s `parseNotifications()` already
 * parses — is ALSO measured closed, for a reason worth stating plainly
 * rather than merely asserting: that notification is appended to the
 * PARENT transcript strictly AFTER this hook has already run to
 * completion. Measured directly on a real dispatch: the hook's own
 * journal-append timestamp for one stop was `14:51:28.141Z`; the matching
 * `<task-notification>` block landed in the parent transcript at
 * `14:51:28.628Z` — half a second LATER. A hook that tried to open and
 * search the parent transcript for its own not-yet-written notification
 * would find nothing, every time, by construction, not by bad luck on one
 * measurement. Real attribution is therefore NEVER possible from inside
 * this hook, at write time, for either source — it can only ever happen
 * LATER, at `report_finalize` time, by joining this journal's own
 * `agent_id` (always present, measured, the one identifier the hook
 * genuinely does receive) against the PARENT session's `<task-notification>`
 * blocks once they DO exist on disk — exactly what
 * `tooling/mcp-gitlab/tools/lib/token-split-resolve.cjs`'s own journal step
 * does (Task #548). `description`/`task`/`role`/`kind` staying `null` on
 * every real journal line is therefore the CORRECT, honest state for this
 * format to be in — not a bug for a future hook change to keep chasing.
 *
 * DEFECT 2 — A ROUND'S OWN USAGE, NOT THE TRANSCRIPT'S RUNNING TOTAL
 * (Task #548). `mineTranscriptUsage()` necessarily re-mines the WHOLE
 * sub-agent transcript on every stop (there is no cheaper way to read a
 * JSONL file's own running total) — for an agent resumed across several
 * rounds this made every earlier version of this file's own journal line
 * report a MONOTONICALLY GROWING cumulative total, not that round's own
 * spend, and `started` pinned to the transcript's very first message
 * instead of the round's own start. Measured directly, one real Coder's
 * five stops in a row: 27,051,338 -> 59,639,032 -> 79,159,601 -> 90,003,683
 * -> 100,102,863 — the LAST stop alone "reporting" the whole four-round
 * total. `deriveRoundUsage()` below fixes this at append time, using
 * nothing but the journal's OWN prior history for the SAME `agent_id`
 * (never needing the attribution this file's own "DEFECT 1" section just
 * ruled out as unavailable at this point): each round's own usage is
 * `this stop's cumulative total MINUS the agent's own previous stop's
 * cumulative total`, and `started` becomes the previous stop's own `ended`
 * (the genuine round boundary) rather than the transcript's first message.
 * The agent's very first stop has no previous entry to subtract, so its
 * own round usage is simply the freshly-mined cumulative total as-is —
 * correct by construction, since there is nothing earlier to have already
 * counted.
 *
 * DEFECT 3 — A LOST JOURNAL LINE SILENTLY FOLDS ITS ROUND INTO THE NEXT ONE,
 * AND THAT IS **UNDETECTABLE FROM THIS FILE'S OWN DATA ALONE** (Task #548
 * rework r1, found in review of the DEFECT 2 fix itself). `deriveRoundUsage()`
 * finds "the previous entry" by taking the LAST journal line already on disk
 * for the same `agent_id` — if a round's own append never lands (the hook's
 * own "THE HOOK NEVER FAILS A DISPATCH" contract explicitly swallows an
 * append failure, e.g. disk full/permission error; `readJournalEntries()`
 * also documents silently skipping a malformed/corrupted line), the NEXT
 * successful stop's "previous entry" is not the immediately-preceding round
 * but an OLDER one, and its own delta silently absorbs the missing round's
 * tokens — a plausible-looking, MEASURED-shaped number attributed to the
 * wrong round, worse than the DEFECT 2 cumulative-total bug it replaces
 * (that one was obviously wrong on inspection; this one is not).
 *
 * WHY NEITHER `ts`, `session_id`, `agent_id`, NOR `started`/`ended` CAN
 * DETECT THIS, EVEN IN PRINCIPLE, FROM THIS FILE ALONE. Every one of those
 * fields is populated FROM the journal's own prior entries — the identical
 * self-referential data a gap already removed evidence from. A per-agent
 * sequence counter, or any other field derived only from "whatever this
 * agent_id's journal already contains", would count 1, 2, 3, ... with
 * perfect-looking continuity across a gap too, precisely because it is
 * built the same way `deriveRoundUsage()` itself is: from what survived,
 * never from what did not. The actual missing round's own transcript
 * messages are still sitting in the SAME growing sub-agent transcript file,
 * indistinguishable from the surrounding round's own messages — there is no
 * marker separating one `SubagentStop` event's own messages from the next
 * inside the transcript's own content, only the (now-missing) journal line
 * that would have recorded the boundary. This is a genuine, permanent blind
 * spot for this file's own write side — not a gap this module can close by
 * reading harder.
 *
 * WHERE THE ACTUAL GUARD LIVES INSTEAD, AND WHY IT CAN ONLY LIVE THERE.
 * `tooling/mcp-gitlab/tools/lib/token-split-resolve.cjs`'s own `resolveTokenSplit`
 * (its "GAP GUARD", Task #548 rework r1) cross-checks the number of local
 * journal entries it attributes to a (Task, role) against that role's own
 * TOTAL `dispatches[]` entry count — a count that comes from GitLab, via
 * `report_append_dispatch`, written once per REAL round regardless of
 * whether this file's own journal ever recorded it, and therefore
 * genuinely independent of any local journal loss. A mismatch there catches
 * a lost journal line WHENEVER the loss changes that role's own total
 * count; this file's own `deriveRoundUsage()` has no access to that
 * independent count at all (it runs at `SubagentStop` time, inside a hook
 * that talks to no tracker) and could never perform that check itself.
 *
 * THE COUNT CROSS-CHECK IS NECESSARY, NOT SUFFICIENT — A KNOWN RESIDUAL,
 * STATED HERE RATHER THAN LEFT FOR A READER TO ASSUME AWAY (Task #548
 * rework r2, a Reviewer finding promoted by the Architect on this exact
 * Task's own "Done when": an undetectable hole must be SAID, not implied
 * closed). A coincidental LOSS-PLUS-DUPLICATE for the SAME role — one
 * round's append silently failing (this file's own paragraph above) at the
 * same time a different round's append for that role fires twice (a
 * genuine `SubagentStop` double-fire, or any other cause) — leaves that
 * role's own journal-entry count numerically UNCHANGED: one entry missing,
 * one entry extra, net zero. The count cross-check cannot see this; it
 * would trust the role and let the (now-misaligned) positional match
 * proceed, silently attributing one round's usage to another — the exact
 * DEFECT 3 class, simply not closed by this specific guard. This is not a
 * gap the guard failed to anticipate; it is a shape the guard's own
 * evidence (a single integer) is structurally unable to distinguish from a
 * healthy role, the same way this file's own fields could never distinguish
 * a genuine first stop from a stop with real predecessors silently missing.
 * No further guard is proposed for it here — an accepted, currently
 * undetectable-from-available-data residual, not a defect left open by
 * oversight.
 *
 * NO CI WIRING. Pure local library, no network, no GitLab token — required
 * only by a hook (runs on this machine, at dispatch end) and, next Task, by
 * an MCP tool module (runs inside this machine's own MCP server process).
 * Never a pipeline step, same posture as `mine-dispatch-tokens.cjs` itself.
 *
 * Classified agent-facing, Task #539 — a role invokes this module's
 * functions directly (via `node -e`/a small script) to inspect or repair
 * the local journal the same way it already uses `mine-dispatch-tokens.cjs`;
 * see docs/decisions/tooling-execution-contexts.md.
 *
 * CROSS-PROJECT SAFETY — RECORDED SAFE (agent-core Task #601, Issue #595,
 * auditing the SAME bare-Task-iid cross-project join agent-core Task #600
 * fixed in `tools/lib/token-split-resolve.cjs` for every other tool that
 * touches a local dispatch journal). Every function this file exports —
 * `journalPathForTranscript`, `appendJournalLine`, `readJournalEntries` —
 * takes an explicit single path (a transcript path or a journal path)
 * supplied by its own caller; this module never enumerates
 * `~/.claude/projects`, or any directory at all, on its own (no
 * `readdirSync` over a projects root anywhere here). And per DEFECT 1 above,
 * a real journal line's own `task`/`role`/`kind` are `null` on essentially
 * every line this file itself ever writes — this module performs NO
 * Task-iid join of any kind, so there is nothing here for a second GitLab
 * project's own overlapping numbering to collide with; that attribution
 * happens entirely downstream, in `token-split-resolve.cjs`, which is where
 * #600's own guard lives.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { mineUsage, LABEL_RE, REWORK_RE } = require(path.join(__dirname, 'mine-dispatch-tokens.cjs'));

const JOURNAL_FILENAME = 'dispatch-token-journal.jsonl';
const JOURNAL_SCHEMA = 'dispatch-token-journal/1';

/**
 * Derives the journal path for the SAME Claude Code project directory a
 * given sub-agent transcript path belongs to — three directories up from
 * `<project-dir>/<session-id>/subagents/agent-<agentId>.jsonl` (see this
 * file's own header, "ONE JOURNAL PER CLAUDE-CODE PROJECT DIRECTORY").
 * Throws on a non-string/empty input — never guesses a location for a value
 * that cannot possibly be a real transcript path.
 */
function journalPathForTranscript(agentTranscriptPath) {
  if (typeof agentTranscriptPath !== 'string' || agentTranscriptPath.trim() === '') {
    throw new Error('journalPathForTranscript: agentTranscriptPath must be a non-empty string');
  }
  const projectDir = path.dirname(path.dirname(path.dirname(agentTranscriptPath)));
  return path.join(projectDir, JOURNAL_FILENAME);
}

/**
 * Parses the harness's own raw dispatch label ("<role> · #<iid> · <subject>",
 * the SAME shape `mine-dispatch-tokens.cjs`'s LABEL_RE already matches
 * against the parent-transcript notification) into `{role, task, kind}`.
 * Returns all three `null` when `description` is not a string, or does not
 * match the label shape at all — never a guess. `kind` is `'rework'` when
 * the subject starts with "rework r<N>" (case-insensitive), `'initial'`
 * otherwise, `null` only alongside an unmatched label.
 */
function parseDispatchLabel(description) {
  if (typeof description !== 'string') return { role: null, task: null, kind: null };
  const m = LABEL_RE.exec(description);
  if (!m) return { role: null, task: null, kind: null };
  const [, role, iid, subject] = m;
  return {
    role: role.toLowerCase(),
    task: Number(iid),
    kind: REWORK_RE.test(subject) ? 'rework' : 'initial',
  };
}

/**
 * Mines the five token numbers (plus started/ended) from ONE sub-agent
 * transcript file — a thin, non-duplicating wrapper over
 * `mine-dispatch-tokens.cjs`'s own `mineUsage()` (see this file's own
 * header, "REUSE FOR THE MINING ITSELF"). Throws whatever `mineUsage()`
 * itself throws (e.g. the file does not exist) — the caller (the hook)
 * decides how to handle that, never this module.
 */
function mineTranscriptUsage(agentTranscriptPath) {
  return mineUsage(agentTranscriptPath);
}

/**
 * Recovers ONE round's own usage from `usage` — a freshly-mined WHOLE
 * sub-agent transcript total, always cumulative-to-date for a resumed
 * agent — given `previousEntry`, the SAME agent's own last journal entry
 * (already read back via `readJournalEntries`, filtered to this `agent_id`
 * by the caller), or `null` when this is that agent's first stop. See this
 * file's own header, "DEFECT 2", for the measured problem this closes and
 * why it needs nothing beyond the journal's own prior history for the same
 * `agent_id` (never the attribution "DEFECT 1" rules out at this point).
 *
 * Each of the five token fields is `max(0, thisStop - previousStop)` —
 * clamped at zero rather than trusted uncritically: a genuine per-field
 * DECREASE between two stops of the same agent has never been measured and
 * would point at transcript truncation/rotation, never a real negative
 * spend, so it is floored rather than propagated as a nonsensical negative
 * journal entry. `started` becomes `previousEntry.ended` when one exists
 * (the genuine boundary between the two rounds) — the freshly-mined
 * `usage.started` otherwise, which is correct exactly once, on the agent's
 * very first stop, when there IS no earlier round to draw a boundary
 * against. `ended` is always the freshly-mined `usage.ended` — this stop's
 * own true end, unaffected by any of the above.
 */
function deriveRoundUsage(previousEntry, usage) {
  const cur = usage && typeof usage === 'object' ? usage : {};
  const hasPrevious = previousEntry && typeof previousEntry === 'object';

  function delta(field) {
    const currentValue = typeof cur[field] === 'number' ? cur[field] : 0;
    const previousValue = hasPrevious && typeof previousEntry[field] === 'number' ? previousEntry[field] : 0;
    return Math.max(0, currentValue - previousValue);
  }

  return {
    input: delta('input'),
    output: delta('output'),
    cache_read: delta('cache_read'),
    cache_write: delta('cache_write'),
    cache_write_1h: delta('cache_write_1h'),
    started: hasPrevious && typeof previousEntry.ended === 'string' ? previousEntry.ended : (cur.started != null ? cur.started : null),
    ended: cur.ended != null ? cur.ended : null,
  };
}

/**
 * Builds one journal-line object — see this file's own header, "SCHEMA",
 * for the full field list. `usage` is the object `mineTranscriptUsage()`
 * returns (or any object shaped the same way); every one of its five token
 * fields defaults to `0` and `started`/`ended` default to `null` when
 * `usage` itself is absent, so a caller can still build a well-formed
 * (all-zero) line rather than crash on a transcript that mined no usage at
 * all.
 */
function buildJournalEntry({ ts, sessionId, agentId, agentType, description, agentTranscriptPath, usage } = {}) {
  const label = parseDispatchLabel(description);
  return {
    schema: JOURNAL_SCHEMA,
    ts: typeof ts === 'string' && ts !== '' ? ts : new Date().toISOString(),
    session_id: typeof sessionId === 'string' ? sessionId : null,
    agent_id: typeof agentId === 'string' ? agentId : null,
    agent_type: typeof agentType === 'string' ? agentType : null,
    description: typeof description === 'string' ? description : null,
    task: label.task,
    role: label.role,
    kind: label.kind,
    started: usage && usage.started != null ? usage.started : null,
    ended: usage && usage.ended != null ? usage.ended : null,
    input: usage && typeof usage.input === 'number' ? usage.input : 0,
    output: usage && typeof usage.output === 'number' ? usage.output : 0,
    cache_read: usage && typeof usage.cache_read === 'number' ? usage.cache_read : 0,
    cache_write: usage && typeof usage.cache_write === 'number' ? usage.cache_write : 0,
    cache_write_1h: usage && typeof usage.cache_write_1h === 'number' ? usage.cache_write_1h : 0,
    agent_transcript_path: typeof agentTranscriptPath === 'string' ? agentTranscriptPath : null,
  };
}

/**
 * Appends ONE journal line (JSON + `\n`) to `journalPath`, creating every
 * missing parent directory first. Throws on a bad argument or a genuine
 * filesystem failure — the hook script is the one place that catches this
 * and swallows it (Task #539 item 5: "the hook never fails a dispatch");
 * this module itself never silently drops a write failure.
 */
function appendJournalLine(journalPath, entry) {
  if (typeof journalPath !== 'string' || journalPath.trim() === '') {
    throw new Error('appendJournalLine: journalPath must be a non-empty string');
  }
  if (!entry || typeof entry !== 'object') {
    throw new Error('appendJournalLine: entry must be an object');
  }
  fs.mkdirSync(path.dirname(journalPath), { recursive: true });
  fs.appendFileSync(journalPath, JSON.stringify(entry) + '\n', 'utf8');
}

/**
 * Reads every line of `journalPath` back into an array of parsed objects.
 * Returns `[]` when the file does not exist at all — an absent journal is
 * not an error, it simply means no dispatch has ever appended to it yet.
 * A malformed line (partial write, disk corruption) is silently skipped,
 * never thrown — this module only refuses to crash on it; what a consumer
 * does about a skipped line is that consumer's own decision (Task #540,
 * out of scope here).
 */
function readJournalEntries(journalPath) {
  if (typeof journalPath !== 'string' || journalPath.trim() === '') {
    throw new Error('readJournalEntries: journalPath must be a non-empty string');
  }
  if (!fs.existsSync(journalPath)) return [];
  const text = fs.readFileSync(journalPath, 'utf8');
  const entries = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // Skipped, not thrown — see this function's own doc comment above.
    }
  }
  return entries;
}

module.exports = {
  JOURNAL_FILENAME,
  JOURNAL_SCHEMA,
  journalPathForTranscript,
  parseDispatchLabel,
  mineTranscriptUsage,
  deriveRoundUsage,
  buildJournalEntry,
  appendJournalLine,
  readJournalEntries,
};

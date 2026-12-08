#!/usr/bin/env node
// VENDORED from agent-core@v2.51.0 — do not edit here; open a task in agent-core
/*
 * subagent-token-journal — a `SubagentStop` hook (Task #539, Issue #537's
 * SETTLED design). The instant a dispatch finishes, the harness hands this
 * hook `agent_transcript_path` — an absolute path straight to the just-
 * finished sub-agent's own transcript, probed empirically against this
 * project's own real dispatches (Issue #537's SETTLED section): no
 * directory walk, no `.meta.json`, no label parsing needed to find the
 * file. This hook sums that transcript's own token usage and appends ONE
 * line to a durable local journal — see `tooling/dispatch-token-journal.cjs`
 * (the ONE shared implementation of the journal format, both the write side
 * here and the read side `report_finalize` will grow in the sibling Task)
 * for the journal's own location rule, schema and every field this hook
 * writes.
 *
 * USE `SubagentStop`'s `agent_transcript_path`, NEVER `PostToolUse`'s
 * `outputFile` — Issue #537's own probe found the latter pointing at a
 * DIFFERENT session's directory. This hook is deliberately keyed on the one
 * field the probe confirmed correct.
 *
 * THE HOOK NEVER FAILS A DISPATCH (Task #539 item 5). Every failure mode —
 * malformed/absent stdin JSON, a missing `agent_transcript_path`, a
 * transcript file that no longer exists (rotated away, deleted mid-run), a
 * truncated/corrupt JSON line inside an otherwise-readable transcript (that
 * one line is silently skipped by `mineUsage()`'s own per-line try/catch,
 * inherited unchanged from `mine-dispatch-tokens.cjs`), a journal directory
 * that cannot be created, a full disk — is caught and swallowed, with
 * NOTHING written to stderr (a stderr write here could itself surface as an
 * error to the orchestrating session, which this hook must never risk) and
 * `process.exit(0)` either way. A measurement aid must never become a way
 * for a dispatch to fail. The ONE thing this design checks loudly is a
 * SEPARATE, deliberately different mechanism: `scripts/contract-check.cjs`
 * (the expensive tier, release/tag pipeline) asserts against real on-disk
 * transcript data that the shape this hook depends on has not moved — see
 * that script's own "local sub-agent transcript shape" section.
 *
 * MEASURED LIMIT, NOT CLOSED HERE (Issue #537's SETTLED section):
 * `SubagentStop` does not fire at all when a dispatch is interrupted
 * (probed directly with `TaskStop`) — the transcript survives with its
 * usage intact, so a resumed/interrupted dispatch's own journal line is
 * produced later, by the transcript-fallback half of the sibling Task
 * (#540), never by this hook.
 *
 * Wiring contract: Claude Code pipes one JSON object on stdin for a
 * `SubagentStop` event — `agent_id`, `agent_transcript_path`, `agent_type`,
 * plus `session_id`/`cwd`/`transcript_path`/`description` this hook does
 * not (and, for `description`, CANNOT — see next paragraph) use for
 * attribution. No stdout/stderr output and no exit code this hook could
 * produce is interpreted as blocking — this event has already happened;
 * there is nothing left to allow or deny.
 *
 * `description` DOES NOT CARRY THE DISPATCH LABEL — MEASURED, Task #548,
 * superseding this file's own earlier (never-verified) claim that it did.
 * Across every one of 47 real `SubagentStop` payloads this project's own
 * local journal recorded in one day, `description` was `null` on all 47.
 * Reading the label out of the PARENT session's own `<task-notification>`
 * instead is ALSO closed, and for a reason worth restating here rather than
 * only in the journal module: that notification is written to the parent
 * transcript strictly AFTER this hook has already finished running (measured
 * gap: ~0.5s on a real stop) — it does not exist yet at the moment this
 * process is invoked, by construction, not by timing luck. See
 * `../dispatch-token-journal.cjs`'s own header, "DEFECT 1", for the full
 * measurement and for where attribution actually happens instead (later, at
 * `report_finalize` time, joined by `agent_id` — the one identifier this
 * hook DOES reliably receive and journal).
 *
 * THIS ROUND'S OWN USAGE, NOT THE TRANSCRIPT'S RUNNING TOTAL (Task #548).
 * `mineTranscriptUsage()` re-mines the WHOLE sub-agent transcript on every
 * stop, which is always cumulative-to-date for a resumed agent — this hook
 * therefore reads the journal's own prior entries for the SAME `agent_id`
 * (already on disk, from this agent's earlier stops) and passes the most
 * recent one into `deriveRoundUsage()` to recover this round's own spend
 * before ever building the journal line. See `../dispatch-token-journal.cjs`'s
 * own header, "DEFECT 2", for the measured problem and the fix's own
 * reasoning.
 *
 * Zero LLM-token runtime cost: pure local file I/O, no network call, no
 * model invocation — same constraint as every other hook in this family.
 */

'use strict';

const fs = require('fs');
const path = require('path');

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  let payload;
  try {
    payload = JSON.parse(readStdin());
  } catch {
    return; // malformed/absent input — nothing to journal, nothing to report
  }
  if (!payload || typeof payload !== 'object') return;

  const agentTranscriptPath = payload.agent_transcript_path;
  if (typeof agentTranscriptPath !== 'string' || agentTranscriptPath === '') return;

  const journal = require(path.join(__dirname, '..', 'dispatch-token-journal.cjs'));

  const agentId = typeof payload.agent_id === 'string' && payload.agent_id !== '' ? payload.agent_id : null;
  const journalPath = journal.journalPathForTranscript(agentTranscriptPath);

  // DEFECT 2 fix: this round's own usage, not the transcript's running
  // total — see this file's own header. Only ever looked up by `agent_id`;
  // with no `agent_id` at all there is no reliable prior-stop identity to
  // subtract against, so this stop's own mined total is used as-is (the
  // same, correct behaviour as an agent's genuine first stop).
  const previousEntry = agentId
    ? journal.readJournalEntries(journalPath).filter((e) => e && e.agent_id === agentId).pop() || null
    : null;
  const cumulativeUsage = journal.mineTranscriptUsage(agentTranscriptPath);
  const roundUsage = journal.deriveRoundUsage(previousEntry, cumulativeUsage);

  const entry = journal.buildJournalEntry({
    sessionId: typeof payload.session_id === 'string' ? payload.session_id : null,
    agentId,
    agentType: typeof payload.agent_type === 'string' ? payload.agent_type : null,
    // DEFECT 1 (see this file's own header): `description` never carries a
    // usable label in this harness — passed through as-is (always `null`,
    // measured) rather than guessed at.
    description: typeof payload.description === 'string' ? payload.description : null,
    agentTranscriptPath,
    usage: roundUsage,
  });
  journal.appendJournalLine(journalPath, entry);
}

try {
  main();
} catch {
  // Fail silent on any unexpected error — see this file's own header, "THE
  // HOOK NEVER FAILS A DISPATCH": no stderr, no non-zero exit, ever.
}
process.exit(0);

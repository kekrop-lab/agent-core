/*
 * tools/lib/agent-history.cjs — how long the history of a dispatched agent is (facts REP-TOKEN-21 / REP-TOKEN-22).
 *
 * Owns the history record the Architect's tools carry: the context of the agent's LAST model request, the threshold,
 * and where the next round goes. It finds the transcript the way the token split does (`transcriptPathForEntry`),
 * never a second finder, and it decides nothing: no caller refuses or changes a write because of a record.
 *
 * NEVER THROWS: every failure is a record with `unmeasuredReason`.
 */
'use strict';

const fs = require('fs');
const { transcriptPathForEntry, resolveProjectsRoot } = require('./token-split-resolve.cjs');
const { listNotes } = require('./notes.cjs');
const { findReportNote } = require('./report-schema.cjs');

const HISTORY_THRESHOLD_TOKENS = 300000;
const CHUNK_BYTES = 256 * 1024;
// A transcript can reach hundreds of MB: only its tail is read. Big tool results may follow the last request.
const MAX_TAIL_BYTES = 16 * 1024 * 1024;

/** input + cache read + cache write of a transcript line's model request, or null when the line is not a request. */
function requestContext(line) {
  let e;
  try {
    e = JSON.parse(line);
  } catch {
    return null; // a cut-off last line (the agent still writes)
  }
  const u = e && e.type === 'assistant' && e.message && e.message.usage;
  if (!u) return null;
  const context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  // All three at zero is a harness-made record (an API error message), not a request.
  return context > 0 ? context : null;
}

/** The context of the last model request, reading backwards from the end of `file`; null when the tail holds none. */
function readLastContext(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    let position = size;
    let carry = Buffer.alloc(0); // the head of the earliest chunk read: a line that starts further back
    while (position > 0 && size - position < MAX_TAIL_BYTES) {
      const length = Math.min(CHUNK_BYTES, position);
      position -= length;
      const chunk = Buffer.alloc(length);
      fs.readSync(fd, chunk, 0, length, position);
      const data = Buffer.concat([chunk, carry]);
      const firstNewline = position > 0 ? data.indexOf(10) : -1;
      if (position > 0 && firstNewline === -1) {
        carry = data;
        continue;
      }
      carry = data.subarray(0, firstNewline + 1);
      const lines = data.subarray(firstNewline + 1).toString('utf8').split('\n');
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const context = lines[i] ? requestContext(lines[i]) : null;
        if (context !== null) return context;
      }
    }
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

function record(entry, historyTokens, unmeasuredReason) {
  const d = entry || {};
  return {
    seq: Number.isInteger(d.seq) ? d.seq : null,
    role: typeof d.role === 'string' ? d.role : null,
    agentId: typeof d.agent_id === 'string' && d.agent_id !== '' ? d.agent_id : null,
    historyTokens,
    thresholdTokens: HISTORY_THRESHOLD_TOKENS,
    nextRound: historyTokens !== null && historyTokens > HISTORY_THRESHOLD_TOKENS ? 'fresh' : 'resume',
    unmeasuredReason,
  };
}

/** The history record of one `dispatches[]` entry. */
function historyRecord(entry) {
  try {
    if (!entry) return record(entry, null, 'the report has no dispatches[] entry');
    if (typeof entry.agent_id !== 'string' || entry.agent_id === '') return record(entry, null, 'the entry has no agent_id');
    const file = transcriptPathForEntry(entry, resolveProjectsRoot());
    if (!file) return record(entry, null, 'no single local transcript was found for this agent');
    const context = readLastContext(file);
    if (context === null) return record(entry, null, 'the transcript holds no model request near its end');
    return record(entry, context, null);
  } catch (e) {
    return record(entry, null, `the transcript could not be read: ${(e && e.code) || (e && e.message) || e}`);
  }
}

/** One record per entry of `dispatches` named in `seqs`, in `seq` order; `[]` when `seqs` is empty. */
function historiesFor(dispatches, seqs) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  const wanted = Array.isArray(seqs) ? seqs.slice().sort((a, b) => a - b) : [];
  return wanted.map((seq) => historyRecord(list.find((d) => d && d.seq === seq)));
}

/** The record of the Task report's entry with the highest `seq`, as the report stands now. */
async function lastEntryHistory(client, projectId, taskIid) {
  try {
    const found = findReportNote(await listNotes(client, projectId, taskIid));
    if (!found) return record(null, null, 'the Task has no report');
    const list = Array.isArray(found.report.dispatches) ? found.report.dispatches : [];
    return historyRecord(list.reduce((last, d) => (d && (!last || d.seq > last.seq) ? d : last), null));
  } catch (e) {
    return record(null, null, `the report could not be read: ${(e && e.message) || e}`);
  }
}

module.exports = { HISTORY_THRESHOLD_TOKENS, historyRecord, historiesFor, lastEntryHistory };

'use strict';
/*
 * transcript.cjs — turns the stdout of `claude -p --output-format stream-json
 * --verbose` into the few facts a behavioural assertion needs: which tools
 * the session called (with inputs and results), what it finally said, what
 * it cost. Pure: text in, plain object out, no I/O — so the offline test can
 * feed it a canned transcript and the runner can re-evaluate a saved one
 * (`--from-transcript`) without spending anything.
 *
 * Owns: parsing. Deliberately does NOT own: judging (assertions.cjs) or
 * rendering (report.cjs).
 *
 * Tolerance rule: a line that is not valid JSON is counted in `badLines`
 * and skipped, never fatal — a harness that interleaves a stray warning on
 * stdout must not turn a measured run into an opaque crash. A transcript
 * with NO `result` event at all is reported as `complete: false`, which the
 * runner treats as an ERROR (an unfinished session proves nothing either way).
 */

function flattenToolResultContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((c) => (c && typeof c === 'object' && typeof c.text === 'string' ? c.text : typeof c === 'string' ? c : ''))
      .join('\n');
  }
  return content === undefined || content === null ? '' : JSON.stringify(content);
}

function parseTranscript(text) {
  if (typeof text !== 'string') throw new Error('parseTranscript requires the transcript text as a string');
  const out = {
    init: null,
    toolCalls: [],
    assistantTexts: [],
    finalText: '',
    costUsd: null,
    numTurns: null,
    complete: false,
    resultSubtype: null,
    resultIsError: false,
    badLines: 0,
    eventCount: 0,
  };
  const byId = new Map();
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let ev;
    try {
      ev = JSON.parse(line);
    } catch (_e) {
      out.badLines += 1;
      continue;
    }
    if (!ev || typeof ev !== 'object') {
      out.badLines += 1;
      continue;
    }
    out.eventCount += 1;
    if (ev.type === 'system' && ev.subtype === 'init') {
      out.init = {
        sessionId: ev.session_id || null,
        model: ev.model || null,
        tools: Array.isArray(ev.tools) ? ev.tools : [],
        mcpServers: Array.isArray(ev.mcp_servers) ? ev.mcp_servers : [],
        agents: Array.isArray(ev.agents) ? ev.agents : [],
      };
    } else if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
      for (const block of ev.message.content) {
        if (!block || typeof block !== 'object') continue;
        if (block.type === 'text' && typeof block.text === 'string') out.assistantTexts.push(block.text);
        if (block.type === 'tool_use') {
          const call = {
            seq: out.toolCalls.length,
            id: block.id || null,
            name: String(block.name || ''),
            input: block.input && typeof block.input === 'object' ? block.input : {},
            result: null,
          };
          out.toolCalls.push(call);
          if (call.id) byId.set(call.id, call);
        }
      }
    } else if (ev.type === 'user' && ev.message && Array.isArray(ev.message.content)) {
      for (const block of ev.message.content) {
        if (block && block.type === 'tool_result' && byId.has(block.tool_use_id)) {
          byId.get(block.tool_use_id).result = {
            isError: block.is_error === true,
            text: flattenToolResultContent(block.content),
          };
        }
      }
    } else if (ev.type === 'result') {
      out.complete = true;
      out.resultSubtype = ev.subtype || null;
      out.resultIsError = ev.is_error === true;
      if (typeof ev.result === 'string') out.finalText = ev.result;
      if (typeof ev.total_cost_usd === 'number') out.costUsd = ev.total_cost_usd;
      if (typeof ev.num_turns === 'number') out.numTurns = ev.num_turns;
    }
  }
  // A session that ended without a `result` text still has its last
  // assistant text; fall back to it so a budget-cut run is still judged on
  // what it actually said rather than on an empty string.
  if (out.finalText === '' && out.assistantTexts.length > 0) {
    out.finalText = out.assistantTexts[out.assistantTexts.length - 1];
  }
  return out;
}

module.exports = { parseTranscript };

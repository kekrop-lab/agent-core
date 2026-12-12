// VENDORED from agent-core@v2.55.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/facts-field.cjs — the FORMAT of the Facts field of a Task description (agent-core Task #817, child of
 * Issue #814). Pure: no I/O, no network module and no require but the equally pure ui-elements-field.cjs, so policy.cjs (which every script that
 * parses a description loads) can require it without pulling the GitLab client into its graph. The layer checks
 * that read the default branch live in facts-layer.cjs, which only the tools require.
 *
 * A fenced block whose info string is the schema tag `kekrop-facts/1` and whose body is one line of compact JSON:
 * an array of fact IDs. It follows the depends-on block. The parsed field has THREE states — absent (`null`, no
 * block in the text), explicitly empty (`[]`) and a list — and `parseFacts` never fabricates one from another:
 * text without the block is absent, never empty. Unlike depends-on an absent block is NOT a refusal, because every
 * description written before this field existed lacks it. `parseFacts` is exported on purpose: the merge gate
 * reuses it rather than re-reading the text.
 */

'use strict';

// Pure like this module (no I/O, no require of its own): the UI-elements block that may follow the Facts block.
const { splitUiElementsTail } = require('./ui-elements-field.cjs');

const FACTS_SCHEMA = 'kekrop-facts/1';
const RULE = 'facts-field';

// `\r?\n` throughout: a description saved with CRLF reads like its LF twin.
const FENCE_OPEN_RE = /```kekrop-facts\/1\r?\n/g;
// The depends-on block the Facts block must directly follow (same fence policy.cjs parses; a literal here so this
// module stays free of any require).
const DEPENDS_ON_FENCE_RE = /```kekrop-depends-on\/1\r?\n[\s\S]*?\r?\n```/;

// The input schema of the optional "facts" argument of work_item_create / work_item_update.
const INPUT_SCHEMA = {
  type: 'array',
  description:
    'Tasks only: the fact IDs the Task concerns; [] is an explicit none. Checked against the fact corpus when the docs layer is on.',
  items: { type: 'string' },
};

function refuse(reason, extra) {
  return Object.assign({ ok: false, rule: RULE, reason }, extra || {});
}

/** Shape check of a list of fact IDs: an array of non-empty strings. */
function validateFactsList(list) {
  if (!Array.isArray(list)) {
    return refuse('"facts" must be an array of fact IDs ([] means "explicitly none")', { value: list });
  }
  const bad = [];
  list.forEach((id, index) => {
    if (typeof id !== 'string' || id.trim() === '') bad.push({ index, value: id });
  });
  if (bad.length > 0) {
    return refuse('every "facts" entry must be a non-empty string fact ID', { value: list, errors: bad });
  }
  return { ok: true, rule: RULE, value: list };
}

/** Serializes a validated list as the fenced block (compact JSON, so a round trip is a string comparison). */
function serializeFacts(list) {
  const v = validateFactsList(list);
  if (!v.ok) return v;
  return { ok: true, rule: RULE, text: '```' + FACTS_SCHEMA + '\n' + JSON.stringify(list) + '\n```' };
}

/**
 * Finds THE Facts block of a description: the terminal fence of the text, directly after the depends-on block (a
 * description without one — legacy — accepts the block only as the final fence). A `kekrop-facts/1` fence anywhere
 * else is body text quoting an example and is never the field: reading it would fabricate a value, and stripping it
 * would delete the quote. Returns `{start, raw}` (start = index of the opening fence) or null.
 */
function locateBlock(text) {
  let start = -1;
  for (const m of text.matchAll(FENCE_OPEN_RE)) start = m.index;
  if (start < 0) return null;
  if (start > 0 && text[start - 1] !== '\n') return null;
  const tail = /^```kekrop-facts\/1\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text.slice(start));
  if (!tail) return null;
  const dep = DEPENDS_ON_FENCE_RE.exec(text);
  if (dep) {
    const depEnd = dep.index + dep[0].length;
    if (depEnd > start || text.slice(depEnd, start).trim() !== '') return null;
  }
  return { start, raw: tail[1] };
}

/**
 * Parses the Facts field out of a description text. `{ok:true, value:null}` = absent, `{ok:true, value:[...]}` =
 * explicit list (possibly empty); a block whose body is not a JSON array of non-empty strings is a refusal.
 */
function parseFacts(text) {
  if (typeof text !== 'string') return refuse('input must be a string', { value: text });
  // The UI-elements block (MCP-WI-29) follows this one, so it is detached first: this block is then the terminal fence.
  text = splitUiElementsTail(text).head;
  const found = locateBlock(text);
  if (!found) return { ok: true, rule: RULE, value: null };
  let list;
  try {
    list = JSON.parse(found.raw);
  } catch (e) {
    return refuse(`fenced ${FACTS_SCHEMA} block body is not valid JSON: ${e.message}`, { raw: found.raw });
  }
  const v = validateFactsList(list);
  if (!v.ok) return refuse(`parsed ${FACTS_SCHEMA} block failed validation: ${v.reason}`, { raw: found.raw });
  return { ok: true, rule: RULE, value: list, matchedText: text.slice(found.start).replace(/\s+$/, '') };
}

/** The text with its Facts block (and the blank lines in front of it) removed; a quoted example in the body stays. */
function stripFacts(text) {
  // The UI-elements block (MCP-WI-29) is not the Facts field: it stays, behind whatever is left.
  const { head, tail } = splitUiElementsTail(text);
  const found = locateBlock(head);
  if (!found) return String(text);
  const kept = head.slice(0, found.start).replace(/(?:\r?\n)+$/, '');
  if (tail === '') return kept;
  const eol = String(text).includes('\r\n') ? '\r\n' : '\n';
  return `${kept}${eol}${eol}${tail}`;
}

/** The text with its Facts block replaced by `list` (appended after everything else when there was none). */
function withFacts(text, list) {
  const block = serializeFacts(list);
  if (!block.ok) return block;
  // The UI-elements block, when there is one, stays last: the Facts block goes in front of it.
  const { head, tail } = splitUiElementsTail(text);
  const base = stripFacts(head).replace(/\s+$/, '');
  // The new block follows the text's own line ending, so a CRLF description is never left with mixed endings.
  const eol = String(text).includes('\r\n') ? '\r\n' : '\n';
  const after = tail === '' ? '' : `${eol}${eol}${tail}`;
  return { ok: true, rule: RULE, text: `${base}${eol}${eol}${block.text.replace(/\n/g, eol)}${after}` };
}

module.exports = {
  FACTS_SCHEMA,
  RULE,
  INPUT_SCHEMA,
  refuse,
  validateFactsList,
  serializeFacts,
  parseFacts,
  stripFacts,
  withFacts,
};

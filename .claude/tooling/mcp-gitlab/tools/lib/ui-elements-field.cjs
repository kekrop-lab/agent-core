// VENDORED from agent-core@v2.39.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/ui-elements-field.cjs — the FORMAT of the UI-elements field of a Task description (agent-core Task #1014,
 * child of Issue #1003; MCP-WI-29). The `stack/ui` twin of facts-field.cjs and shaped like it. Pure: no I/O and no
 * require of any kind, so policy.cjs and facts-field.cjs can require it without pulling the GitLab client into their
 * graph. The checks that read the default branch live in ui-stale-guard.cjs, which only the tools require.
 *
 * A fenced block whose info string is the schema tag `kekrop-ui-elements/1` and whose body is one line of compact
 * JSON: an array of palette element IDs. It is the terminal fence of the description and follows the depends-on
 * block, or the Facts block when both are present. The parsed field has THREE states — absent (`null`), explicitly
 * empty (`[]`) and a list — and `parseUiElements` never fabricates one from another. An absent block is no refusal:
 * every description written before this field existed lacks it.
 */

'use strict';

const UI_ELEMENTS_SCHEMA = 'kekrop-ui-elements/1';
const RULE = 'ui-elements-field';

// `\r?\n` throughout: a description saved with CRLF reads like its LF twin.
const FENCE_OPEN_RE = /```kekrop-ui-elements\/1\r?\n/g;
const DEPENDS_ON_FENCE_RE = /```kekrop-depends-on\/1\r?\n[\s\S]*?\r?\n```/;
// What may sit between the depends-on block and this one: nothing, or the Facts block.
const FACTS_FENCE_ONLY_RE = /^\s*```kekrop-facts\/1\r?\n[\s\S]*?\r?\n```\s*$/;

const INPUT_SCHEMA = {
  type: 'array',
  description: 'Tasks only: palette element IDs the Task brings up to date; [] is an explicit none.',
  items: { type: 'string' },
};

function refuse(reason, extra) {
  return Object.assign({ ok: false, rule: RULE, reason }, extra || {});
}

/** Shape check of a list of element IDs: an array of non-empty strings. */
function validateUiElementsList(list) {
  if (!Array.isArray(list)) {
    return refuse('"uiElements" must be an array of palette element IDs ([] means "explicitly none")', { value: list });
  }
  const bad = [];
  list.forEach((id, index) => {
    if (typeof id !== 'string' || id.trim() === '') bad.push({ index, value: id });
  });
  if (bad.length > 0) {
    return refuse('every "uiElements" entry must be a non-empty string element ID', { value: list, errors: bad });
  }
  return { ok: true, rule: RULE, value: list };
}

function serializeUiElements(list) {
  const v = validateUiElementsList(list);
  if (!v.ok) return v;
  return { ok: true, rule: RULE, text: '```' + UI_ELEMENTS_SCHEMA + '\n' + JSON.stringify(list) + '\n```' };
}

/**
 * Finds THE block of a description: the terminal fence of the text, directly after the depends-on block or the Facts
 * block (a description without a depends-on block — legacy — accepts it as the final fence). A fence anywhere else is
 * body text quoting an example and is never the field. Returns `{start, raw}` or null.
 */
function locateBlock(text) {
  let start = -1;
  for (const m of text.matchAll(FENCE_OPEN_RE)) start = m.index;
  if (start < 0) return null;
  if (start > 0 && text[start - 1] !== '\n') return null;
  const tail = /^```kekrop-ui-elements\/1\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text.slice(start));
  // The body of a fence holds no fence: a lazy match must never swallow another block into its own body.
  if (!tail || tail[1].includes('```')) return null;
  const dep = DEPENDS_ON_FENCE_RE.exec(text);
  if (dep) {
    const depEnd = dep.index + dep[0].length;
    if (depEnd > start) return null;
    const between = text.slice(depEnd, start);
    if (between.trim() !== '' && !FACTS_FENCE_ONLY_RE.test(between)) return null;
  }
  return { start, raw: tail[1] };
}

/** `{ok:true, value:null}` = absent, `{ok:true, value:[...]}` = explicit list; an unreadable block is a refusal. */
function parseUiElements(text) {
  if (typeof text !== 'string') return refuse('input must be a string', { value: text });
  const found = locateBlock(text);
  if (!found) return { ok: true, rule: RULE, value: null };
  let list;
  try {
    list = JSON.parse(found.raw);
  } catch (e) {
    return refuse(`fenced ${UI_ELEMENTS_SCHEMA} block body is not valid JSON: ${e.message}`, { raw: found.raw });
  }
  const v = validateUiElementsList(list);
  if (!v.ok) return refuse(`parsed ${UI_ELEMENTS_SCHEMA} block failed validation: ${v.reason}`, { raw: found.raw });
  return { ok: true, rule: RULE, value: list, matchedText: text.slice(found.start).replace(/\s+$/, '') };
}

/** The text with its block (and the blank lines in front of it) removed; a quoted example in the body stays. */
function stripUiElements(text) {
  const t = String(text);
  const found = locateBlock(t);
  return found ? t.slice(0, found.start).replace(/(?:\r?\n)+$/, '') : t;
}

/**
 * The text split into the part before its block and the block as written (`tail`, '' when there is none). The Facts
 * field sits before this block, so its writer detaches the tail, edits the head and puts the tail back.
 */
function splitUiElementsTail(text) {
  const t = String(text);
  const found = locateBlock(t);
  if (!found) return { head: t, tail: '' };
  return { head: t.slice(0, found.start).replace(/(?:\r?\n)+$/, ''), tail: t.slice(found.start).replace(/\s+$/, '') };
}

/** The text with its block replaced by `list` (appended after everything else when there was none). */
function withUiElements(text, list) {
  const block = serializeUiElements(list);
  if (!block.ok) return block;
  const base = stripUiElements(text).replace(/\s+$/, '');
  const eol = String(text).includes('\r\n') ? '\r\n' : '\n';
  return { ok: true, rule: RULE, text: `${base}${eol}${eol}${block.text.replace(/\n/g, eol)}` };
}

module.exports = {
  UI_ELEMENTS_SCHEMA,
  RULE,
  INPUT_SCHEMA,
  refuse,
  validateUiElementsList,
  serializeUiElements,
  parseUiElements,
  stripUiElements,
  splitUiElementsTail,
  withUiElements,
};

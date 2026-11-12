// VENDORED from agent-core@v2.29.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/requirements-field.cjs — the FORMAT of the requirement field of an Issue description (agent-core Task
 * #974, child of Issue #973). The Issue-side twin of facts-field.cjs (the Task's Facts field) and shaped like it. Pure:
 * no I/O and no require of any kind, so policy.cjs (which every script that parses a description loads) can require
 * it without pulling the GitLab client into its graph. The layer checks that read the default branch live in
 * requirements-layer.cjs, which only the tools require.
 *
 * A fenced block whose info string is the schema tag `kekrop-requirements/1` and whose body is one line of compact
 * JSON: an array of requirement IDs. It follows the depends-on block. The parsed field has THREE states — absent
 * (`null`, no block in the text), explicitly empty (`[]`, "this Issue delivers no requirement") and a list — and
 * `parseRequirements` never fabricates one from another: text without the block is absent, never empty. An absent
 * block is NOT a refusal here, because every Issue written before this field existed lacks it; `item_close` is what
 * turns an absent field into a refusal, and only where the requirements layer is configured.
 *
 * Why a second module instead of generalizing facts-field.cjs: the two fields are disjoint by item type (a Task
 * never carries this one, an Issue never carries the Facts one) and each locates ITS terminal fence by its own
 * schema tag, so neither parser can read the other's block; keeping them apart leaves the Facts parser, which the
 * merge gate reuses, untouched.
 */

'use strict';

const REQUIREMENTS_SCHEMA = 'kekrop-requirements/1';
const RULE = 'requirements-field';

// `\r?\n` throughout: a description saved with CRLF reads like its LF twin.
const FENCE_OPEN_RE = /```kekrop-requirements\/1\r?\n/g;
// The depends-on block the requirement block must directly follow (same fence policy.cjs parses; a literal here so
// this module stays free of any require).
const DEPENDS_ON_FENCE_RE = /```kekrop-depends-on\/1\r?\n[\s\S]*?\r?\n```/;

// The input schema of the optional "requirements" argument of work_item_create / work_item_update /
// sibling_issue_create.
const INPUT_SCHEMA = {
  type: 'array',
  description: 'Issues only: requirement IDs the Issue delivers; [] is an explicit none.',
  items: { type: 'string' },
};

function refuse(reason, extra) {
  return Object.assign({ ok: false, rule: RULE, reason }, extra || {});
}

/** Shape check of a list of requirement IDs: an array of non-empty strings. */
function validateRequirementsList(list) {
  if (!Array.isArray(list)) {
    return refuse('"requirements" must be an array of requirement IDs ([] means "explicitly none")', { value: list });
  }
  const bad = [];
  list.forEach((id, index) => {
    if (typeof id !== 'string' || id.trim() === '') bad.push({ index, value: id });
  });
  if (bad.length > 0) {
    return refuse('every "requirements" entry must be a non-empty string requirement ID', { value: list, errors: bad });
  }
  return { ok: true, rule: RULE, value: list };
}

/** Serializes a validated list as the fenced block (compact JSON, so a round trip is a string comparison). */
function serializeRequirements(list) {
  const v = validateRequirementsList(list);
  if (!v.ok) return v;
  return { ok: true, rule: RULE, text: '```' + REQUIREMENTS_SCHEMA + '\n' + JSON.stringify(list) + '\n```' };
}

/**
 * Finds THE requirement block of a description: the terminal fence of the text, directly after the depends-on block
 * (a description without one — legacy — accepts the block only as the final fence). A `kekrop-requirements/1` fence
 * anywhere else is body text quoting an example and is never the field: reading it would fabricate a value, and
 * stripping it would delete the quote. Returns `{start, raw}` (start = index of the opening fence) or null.
 */
function locateBlock(text) {
  let start = -1;
  for (const m of text.matchAll(FENCE_OPEN_RE)) start = m.index;
  if (start < 0) return null;
  if (start > 0 && text[start - 1] !== '\n') return null;
  const tail = /^```kekrop-requirements\/1\r?\n([\s\S]*?)\r?\n```\s*$/.exec(text.slice(start));
  if (!tail) return null;
  const dep = DEPENDS_ON_FENCE_RE.exec(text);
  if (dep) {
    const depEnd = dep.index + dep[0].length;
    if (depEnd > start || text.slice(depEnd, start).trim() !== '') return null;
  }
  return { start, raw: tail[1] };
}

/**
 * Parses the requirement field out of a description text. `{ok:true, value:null}` = absent, `{ok:true, value:[...]}`
 * = explicit list (possibly empty); a block whose body is not a JSON array of non-empty strings is a refusal.
 */
function parseRequirements(text) {
  if (typeof text !== 'string') return refuse('input must be a string', { value: text });
  const found = locateBlock(text);
  if (!found) return { ok: true, rule: RULE, value: null };
  let list;
  try {
    list = JSON.parse(found.raw);
  } catch (e) {
    return refuse(`fenced ${REQUIREMENTS_SCHEMA} block body is not valid JSON: ${e.message}`, { raw: found.raw });
  }
  const v = validateRequirementsList(list);
  if (!v.ok) return refuse(`parsed ${REQUIREMENTS_SCHEMA} block failed validation: ${v.reason}`, { raw: found.raw });
  return { ok: true, rule: RULE, value: list, matchedText: text.slice(found.start).replace(/\s+$/, '') };
}

/** The text with its requirement block (and the blank lines in front of it) removed; a quoted example stays. */
function stripRequirements(text) {
  const t = String(text);
  const found = locateBlock(t);
  return found ? t.slice(0, found.start).replace(/(?:\r?\n)+$/, '') : t;
}

/** The text with its requirement block replaced by `list` (appended after everything else when there was none). */
function withRequirements(text, list) {
  const block = serializeRequirements(list);
  if (!block.ok) return block;
  const base = stripRequirements(text).replace(/\s+$/, '');
  // The new block follows the text's own line ending, so a CRLF description is never left with mixed endings.
  const eol = String(text).includes('\r\n') ? '\r\n' : '\n';
  return { ok: true, rule: RULE, text: `${base}${eol}${eol}${block.text.replace(/\n/g, eol)}` };
}

module.exports = {
  REQUIREMENTS_SCHEMA,
  RULE,
  INPUT_SCHEMA,
  refuse,
  validateRequirementsList,
  serializeRequirements,
  parseRequirements,
  stripRequirements,
  withRequirements,
};

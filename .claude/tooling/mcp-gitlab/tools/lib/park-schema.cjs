// VENDORED from agent-core@v2.41.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/park-schema.cjs — validation and rendering for the
 * `kekrop-task-park/1` question/answer comment `core/workflow.md` documents
 * (the "comment channel" section). Never auto-discovered as a tool (see
 * gitlab-context.cjs's header for why a file under tools/lib/ is invisible
 * to server.cjs's scan).
 *
 * One recognizable shape covers both directions (`workflow.md`'s own
 * wording) — `kind: "question"` or `kind: "answer"` — so a reader cannot
 * tell, and does not need to tell, whether an answer came through the
 * browser or through chat. This module renders exactly the two illustrative
 * shapes `workflow.md` shows, nothing more: it does not invent a schema of
 * its own for a document `workflow.md` already specifies.
 */

'use strict';

const { ROLES } = require('../../policy.cjs');
const { resolveCommunicationLanguage } = require('./language-config.cjs');

const PARK_SCHEMA = 'kekrop-task-park/1';
const PARK_KINDS = ['question', 'answer'];

// Same fenced-block shape `report-schema.cjs`'s own JSON_FENCE_RE uses (the
// schema tag lives INSIDE the JSON body, not the fence's info string) — one
// instance per module rather than a shared export, the same way each schema
// module already owns its own `ok`/`refuse` pair.
// Park comments always carry their JSON as ONE line (JSON.stringify), at a
// line start, in both the old bare-fence shape and the new <details> shape.
// A single-line, line-anchored match cannot swallow a later fence the way a
// lazy multi-line match could when the user's prose has an unbalanced fence.
// The prose is user text and may hold a forged block, so extractPark takes
// the LAST schema-tagged fence: the real block is always the final one.
// CRLF is accepted (a note edited in the GitLab UI on Windows): `$` under /m
// stops only before "\n", so the closing fence is checked by lookahead.
const JSON_FENCE_RE = /^```json\r?\n([^\r\n]*)\r?\n```(?=\r?$)/gm;

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

/**
 * Validates a `park_ask` call's own fields: `role` (who asked — an execution
 * role, or "architect" for a park raised with no sub-session involved,
 * `workflow.md`'s own wording), `stage` (the `status::*` label the Task is
 * being parked FROM, so a later resume knows where to restore it) and `text`
 * (the question itself, non-empty).
 */
function validateAskArgs({ role, stage, text } = {}) {
  if (!ROLES.includes(role)) {
    return refuse('park-ask-role', `"${role}" is not a recognized role`, { role, allowed: ROLES });
  }
  if (typeof stage !== 'string' || !stage.startsWith('status::')) {
    return refuse('park-ask-stage', `"${stage}" is not a status::* label — stage must name the exact stage parked from`, {
      stage,
    });
  }
  if (typeof text !== 'string' || text.trim() === '') {
    return refuse('park-ask-text', 'text is required and must be a non-empty string', { text });
  }
  return ok('park-ask', { role, stage, text });
}

/**
 * Validates a `park_answer` call's own fields: `text` (the answer, non-empty)
 * and `recordedFromChat` (boolean; when true, the rendered comment carries
 * `"recorded_from_chat": true` so a reader never mistakes an
 * Architect-authored transcription for the user's own words, verbatim from
 * the browser).
 */
function validateAnswerArgs({ text, recordedFromChat } = {}) {
  if (typeof text !== 'string' || text.trim() === '') {
    return refuse('park-answer-text', 'text is required and must be a non-empty string', { text });
  }
  if (recordedFromChat !== undefined && typeof recordedFromChat !== 'boolean') {
    return refuse('park-answer-flag', '"recordedFromChat" must be a boolean when given', { recordedFromChat });
  }
  return ok('park-answer', { text, recordedFromChat: recordedFromChat === true });
}

/**
 * Extracts the LAST ```json fenced block from `text` that parses as JSON
 * and carries `schema === PARK_SCHEMA` — the same "search every fence, keep
 * only the one tagged for this schema" discipline `report-schema.cjs`'s own
 * `extractReport` uses, needed here so a caller (`comment-update.cjs`) can
 * tell a `kekrop-task-park/1` question/answer note apart from an ordinary
 * free-prose comment before mutating it. LAST, not first: the user's text
 * precedes the real block and could quote a forged one.
 */
function extractPark(text) {
  const hit = findParkFence(text);
  return hit ? hit.park : null;
}

/**
 * Same scan as `extractPark`, but also returns where the winning (last)
 * fence starts: `{ park, index }`, or null. `report-schema.cjs` compares that
 * index with its own fences to tell a park note quoting a report fence from a
 * report note quoting a park fence.
 */
function findParkFence(text) {
  if (typeof text !== 'string') return null;
  JSON_FENCE_RE.lastIndex = 0;
  let match;
  let found = null;
  // eslint-disable-next-line no-cond-assign -- draining every fence in one pass is the point
  while ((match = JSON_FENCE_RE.exec(text)) !== null) {
    let parsed;
    try {
      parsed = JSON.parse(match[1]);
    } catch (_ignored) {
      continue;
    }
    if (parsed && parsed.schema === PARK_SCHEMA) found = { park: parsed, index: match.index };
  }
  return found;
}

// Header wording per recognized communication_language. Anything else
// (including an absent config) falls back to English, manifesto.md section 0.
const HEADERS = {
  en: {
    question: (role, stage) => `Parked — question from ${role} (stage ${stage}).`,
    answer: () => 'Parked — answer.',
    recorded: ' Recorded from chat by the Architect.',
  },
  ru: {
    question: (role, stage) => `Парковка — вопрос от ${role} (этап ${stage}).`,
    answer: () => 'Парковка — ответ.',
    recorded: ' Записано Архитектором из чата.',
  },
};

function headersFor(language) {
  const lang = language !== undefined ? language : resolveCommunicationLanguage().normalized;
  const base = typeof lang === 'string' ? lang.toLowerCase().split(/[-_]/)[0] : 'en';
  return HEADERS[base] || HEADERS.en;
}

// The prose is emitted verbatim (code spans and fences must render as the
// author wrote them); tools never read it, and a forged block in it loses to
// the real one by position (extractPark takes the last). Only layout can
// suffer, so one tidy step: an odd number of line-start fences would leave a
// code block open over the <details> element, so a closing fence is appended.
function closeOpenFence(text) {
  const fences = (text.match(/^ {0,3}(```|~~~)/gm) || []).length;
  return fences % 2 === 1 ? `${text}\n\`\`\`` : text;
}

// JSON.stringify never emits a raw newline, so the object cannot close its
// own fence; "<" becomes the equivalent JSON escape so a literal "</details>"
// in the text is inert inside the block. The parsed object is identical.
function jsonLine(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function compose(header, text, obj) {
  return (
    `${header}\n\n${closeOpenFence(text)}\n\n` +
    `<details>\n<summary>${PARK_SCHEMA}</summary>\n\n` +
    `\`\`\`json\n${jsonLine(obj)}\n\`\`\`\n\n</details>`
  );
}

function renderQuestion({ taskIid, role, stage, text, asked, language }) {
  const obj = { schema: PARK_SCHEMA, kind: 'question', task: taskIid, role, stage, asked, text };
  return compose(headersFor(language).question(role, stage), text, obj);
}

function renderAnswer({ taskIid, text, answered, recordedFromChat, language }) {
  const obj = { schema: PARK_SCHEMA, kind: 'answer', task: taskIid, answered, text };
  if (recordedFromChat) obj.recorded_from_chat = true;
  const h = headersFor(language);
  return compose(h.answer() + (recordedFromChat ? h.recorded : ''), text, obj);
}

module.exports = {
  PARK_SCHEMA,
  PARK_KINDS,
  validateAskArgs,
  validateAnswerArgs,
  extractPark,
  findParkFence,
  renderQuestion,
  renderAnswer,
};

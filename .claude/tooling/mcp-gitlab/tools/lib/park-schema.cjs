// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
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

const PARK_SCHEMA = 'kekrop-task-park/1';
const PARK_KINDS = ['question', 'answer'];

// Same fenced-block shape `report-schema.cjs`'s own JSON_FENCE_RE uses (the
// schema tag lives INSIDE the JSON body, not the fence's info string) — one
// instance per module rather than a shared export, the same way each schema
// module already owns its own `ok`/`refuse` pair.
const JSON_FENCE_RE = /```json\n([\s\S]*?)\n```/g;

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
 * Extracts the first ```json fenced block from `text` that parses as JSON
 * and carries `schema === PARK_SCHEMA` — the same "search every fence, keep
 * only the one tagged for this schema" discipline `report-schema.cjs`'s own
 * `extractReport` uses, needed here so a caller (`comment-update.cjs`) can
 * tell a `kekrop-task-park/1` question/answer note apart from an ordinary
 * free-prose comment before mutating it.
 */
function extractPark(text) {
  if (typeof text !== 'string') return null;
  JSON_FENCE_RE.lastIndex = 0;
  let match;
  // eslint-disable-next-line no-cond-assign -- draining every fence in one pass is the point
  while ((match = JSON_FENCE_RE.exec(text)) !== null) {
    let parsed;
    try {
      parsed = JSON.parse(match[1]);
    } catch (_ignored) {
      continue;
    }
    if (parsed && parsed.schema === PARK_SCHEMA) return parsed;
  }
  return null;
}

function renderQuestion({ taskIid, role, stage, text, asked }) {
  const obj = { schema: PARK_SCHEMA, kind: 'question', task: taskIid, role, stage, asked, text };
  return `Parked — question from ${role}.\n\n\`\`\`json\n${JSON.stringify(obj)}\n\`\`\``;
}

function renderAnswer({ taskIid, text, answered, recordedFromChat }) {
  const obj = { schema: PARK_SCHEMA, kind: 'answer', task: taskIid, answered, text };
  if (recordedFromChat) obj.recorded_from_chat = true;
  return `Parked — answer.\n\n\`\`\`json\n${JSON.stringify(obj)}\n\`\`\``;
}

module.exports = {
  PARK_SCHEMA,
  PARK_KINDS,
  validateAskArgs,
  validateAnswerArgs,
  extractPark,
  renderQuestion,
  renderAnswer,
};

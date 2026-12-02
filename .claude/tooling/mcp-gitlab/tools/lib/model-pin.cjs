// VENDORED from agent-core@v2.43.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/model-pin.cjs — the declaration-time model check (agent-core Task #811; facts REP-DISP-19 and
 * REP-DISP-21).
 *
 * WHY. `dispatch.model` of status_transition / handoff_accept and `entry.model` of report_append_dispatch used to
 * be taken on trust: during the v2.11.3 release every one of 75 entries carried the Architect's own model while the
 * role sub-agents ran on the model their agent definition pins. This module resolves the role's pinned model from
 * `.claude/agents/<role>.md` (the file the Agent tool spawns from, frontmatter `model:`) and compares its FAMILY
 * with the declared one.
 *
 * THE DECISION (pure given the agents directory), `evaluate({role, model, overrideModel})`:
 *   - declared family equals the pinned family          -> ok, status "verified";
 *   - no agent definition / no `model:` / an alias that names no known family (e.g. "inherit")
 *                                                       -> ok, status "unverified" (never a false refusal, REP-DISP-21);
 *   - families differ, no override                      -> refused (rule "dispatch-model-mismatch") naming the role, the
 *                                                          declared model and the pinned model;
 *   - families differ, valid `overrideModel`            -> ok, status "overridden", and a server-built `modelOverride`
 *                                                          record the caller writes onto the entry (never silent).
 * An `overrideModel` given while the families agree (or cannot be compared) is ignored and records nothing — the
 * same "ignored otherwise" shape as `overrideCap`.
 *
 * THE OVERRIDE ARGUMENT: `overrideModel: {reason}` — a non-empty reason naming the user's instruction or the
 * workflow_overrides.md section that makes the declared model legitimate. Recorded on the entry as
 * `modelOverride: {reason, declared: {family, id}, pinned, at}`.
 *
 * WHERE THE AGENTS DIRECTORY IS: `MCP_GITLAB_AGENTS_DIR` verbatim when set (a test fixture needs it — the same
 * "explicit override wins outright" idiom as MCP_GITLAB_CLAUDE_PROJECTS_DIR), else `<cwd>/.claude/agents`.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { MODEL_FAMILIES } = require('../../policy.cjs');
const { nowIso } = require('./report-schema.cjs');

const OVERRIDE_MODEL_SCHEMA = {
  type: 'object',
  description:
    'The recorded way past a refused dispatch model (family differs from the role\'s pinned "model:"). ' +
    '"reason" names the user\'s instruction or the workflow_overrides.md section. Recorded on the entry as ' +
    '"modelOverride".',
  properties: { reason: { type: 'string', minLength: 1 } },
  required: ['reason'],
  additionalProperties: false,
};

function resolveAgentsDir() {
  const override = process.env.MCP_GITLAB_AGENTS_DIR;
  if (typeof override === 'string' && override.trim() !== '') return path.resolve(override);
  return path.resolve(process.cwd(), '.claude', 'agents');
}

/** The family a model string (alias such as "sonnet", or a full id) names, or null when it names none of the known families. */
function familyOfModelString(value) {
  if (typeof value !== 'string') return null;
  const lower = value.toLowerCase();
  return MODEL_FAMILIES.find((f) => lower.includes(f)) || null;
}

/** The `model:` value of a markdown file's leading frontmatter block, or null. */
function frontmatterModel(text) {
  const lines = String(text).split(/\r?\n/);
  if (lines[0] === undefined || lines[0].trim() !== '---') return null;
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].trim() === '---') return null;
    const m = lines[i].match(/^model:\s*(.*?)\s*$/);
    if (m) {
      const value = m[1].replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '').trim();
      return value === '' ? null : value;
    }
  }
  return null;
}

/**
 * `{pinned: true, alias, family}` or `{pinned: false, reason}`. A role name that is not a plain token (path
 * separators, dots) is never turned into a path.
 */
function pinnedModelFor(role) {
  if (typeof role !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(role)) {
    return { pinned: false, reason: `role "${role}" is not a plain role name` };
  }
  const file = path.join(resolveAgentsDir(), `${role}.md`);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    return { pinned: false, reason: `no agent definition for role "${role}" (.claude/agents/${role}.md)` };
  }
  const alias = frontmatterModel(text);
  if (alias === null) return { pinned: false, reason: `the agent definition of role "${role}" pins no "model:"` };
  const family = familyOfModelString(alias);
  if (family === null) {
    return { pinned: false, reason: `the "model: ${alias}" of role "${role}" names no known model family` };
  }
  return { pinned: true, alias, family };
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

function evaluate({ role, model, overrideModel } = {}) {
  const pin = pinnedModelFor(role);
  if (!pin.pinned) {
    return { ok: true, verification: { status: 'unverified', reason: `${pin.reason}; the declared model could not be verified` } };
  }
  const declaredFamily = model && model.family;
  if (declaredFamily === pin.family) {
    return { ok: true, verification: { status: 'verified', pinned: pin.alias } };
  }
  const declared = `${declaredFamily}/${model && model.id}`;
  if (overrideModel === undefined || overrideModel === null) {
    return refuse(
      'dispatch-model-mismatch',
      `role "${role}" is declared with model ${declared}, but its agent definition (.claude/agents/${role}.md) pins ` +
        `model "${pin.alias}" — declare the pinned model, or pass "overrideModel": {"reason": ...} naming the user's ` +
        `instruction or the workflow_overrides.md section that makes ${declared} legitimate (recorded on the entry)`,
      { role, declared: { family: declaredFamily, id: model && model.id }, pinned: pin.alias },
    );
  }
  const reason = overrideModel && typeof overrideModel === 'object' ? overrideModel.reason : undefined;
  if (typeof reason !== 'string' || reason.trim() === '') {
    return refuse('dispatch-model-override-invalid', '"overrideModel.reason" must be a non-empty string', { role });
  }
  return {
    ok: true,
    verification: { status: 'overridden', pinned: pin.alias },
    modelOverride: { reason, declared: { family: declaredFamily, id: model.id }, pinned: pin.alias, at: nowIso() },
  };
}

module.exports = { OVERRIDE_MODEL_SCHEMA, resolveAgentsDir, familyOfModelString, frontmatterModel, pinnedModelFor, evaluate };

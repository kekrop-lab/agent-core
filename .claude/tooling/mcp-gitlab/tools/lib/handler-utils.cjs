// VENDORED from agent-core@v2.11.2 — do not edit here; open a task in agent-core
/*
 * tools/lib/handler-utils.cjs — the small result-shaping helpers every
 * report/park/comment tool handler in this family (#254) shares, so each
 * tool file itself stays focused on its own business rule. Never
 * auto-discovered as a tool (see gitlab-context.cjs's header for why a file
 * under tools/lib/ is invisible to server.cjs's scan).
 */

'use strict';

const { createClient } = require('../../gitlab.cjs');
const { resolveContext, GitlabContextError } = require('./gitlab-context.cjs');

function errorResult(text) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: ${text}` }] };
}

function okResult(obj) {
  return { isError: false, content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] };
}

/**
 * Wraps an async handler body with the shared "resolve connection context,
 * build a client, catch anything that escapes as a refused tool result
 * rather than an uncaught exception" plumbing. `body(client, ctx, args)` does
 * the tool's own work and returns/resolves to a `{content, isError}` result
 * directly.
 */
function withClient(body) {
  return async function handler(args) {
    try {
      const ctx = resolveContext();
      const client = createClient({ host: ctx.host, role: ctx.role, secretsDir: ctx.secretsDir });
      return await body(client, ctx, args || {});
    } catch (e) {
      // A GitLab-shaped failure (missing PAT, a request/verification error
      // gitlab.cjs already scrubbed of the token, or this module's own
      // missing-env-var refusal) is surfaced to the calling agent as a
      // refused tool RESULT, never a transport-level exception — the same
      // "a refused precondition is a tool result" doctrine server.cjs states
      // for a business-rule refusal, extended here to a network/config
      // precondition the agent can equally act on (fix the env, retry).
      if (e instanceof GitlabContextError) return errorResult(e.message.replace(/^ERROR:\s*/, ''));
      if (e && typeof e.message === 'string') return errorResult(e.message);
      throw e;
    }
  };
}

module.exports = { errorResult, okResult, withClient };

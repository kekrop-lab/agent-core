// VENDORED from agent-core@v2.0.11 — do not edit here; open a task in agent-core
/*
 * tools/health.cjs — the trivial, GitLab-free tool this Task (#250) ships
 * so `server.cjs`'s own oracle (`tests/mcp-gitlab-server.test.sh`) has one
 * real, registered tool to list, call successfully, and refuse — without
 * pulling in anything GitLab-specific, which is explicitly out of this
 * Task's scope (that is #249/#251 and later Tasks' concern).
 *
 * Deliberately dependency-free and synchronous, matching the auto-discovery
 * shape `server.cjs`'s own header documents: a plain `module.exports`
 * object with `name`, `description`, `inputSchema` and `handler`.
 */

'use strict';

module.exports = {
  name: 'health',
  description:
    'Trivial health check. Requires the boolean argument "ok" to be true; ' +
    'anything else (missing, false, or a non-boolean) is a refused ' +
    'precondition returned as a tool result, not a transport error.',
  inputSchema: {
    type: 'object',
    properties: {
      ok: {
        type: 'boolean',
        description: 'Must be exactly true for the call to succeed.',
      },
    },
    required: ['ok'],
    additionalProperties: false,
  },
  handler(args) {
    if (!args || args.ok !== true) {
      return {
        isError: true,
        content: [{ type: 'text', text: 'ERROR: health refused: "ok" must be boolean true.' }],
      };
    }
    return {
      isError: false,
      content: [{ type: 'text', text: 'OK: health check passed.' }],
    };
  },
};

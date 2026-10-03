// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/health.cjs — the trivial, GitLab-free tool this Task (#250) ships
 * so `server.cjs`'s own oracle (`tests/mcp-gitlab-server.test.sh`) has one
 * real, registered tool to list, call successfully, and refuse — without
 * pulling in anything GitLab-specific, which is explicitly out of this
 * Task's scope (that is #249/#251 and later Tasks' concern).
 *
 * Deliberately dependency-free and synchronous, matching the auto-discovery
 * shape `server.cjs`'s own header documents: a plain `module.exports`
 * object with `name`, `description`, `inputSchema` and `handler` — NO
 * `require()` of any other file in this repository, on purpose:
 * `tests/mcp-gitlab-project-config.test.sh` builds a minimal tools
 * directory containing ONLY a copy of this ONE file (never its
 * neighbours), to prove the server can start against a genuinely tiny tool
 * set; a `require()` reaching outside this file breaks that fixture the
 * moment it is copied alone.
 *
 * agent-core Task #613: on a successful call, also reports the identifier
 * this server itself derives for a dispatch entry's `session_id` — the ONE
 * measurable, permanent channel proving the server's own process actually
 * sees `CLAUDE_CODE_SESSION_ID`, rather than a one-off Bash-tool probe that
 * would only prove a CHILD of the calling shell inherits it (a different
 * process entirely — docs/tooling-authoring.md §3). The derivation itself is
 * DELIBERATELY INLINED here, duplicating `tools/lib/session-id.cjs`'s own
 * canonical `deriveSessionId()` (the function every persistence path
 * actually calls) rather than requiring that file — see this file's own
 * "dependency-free" paragraph above for why importing anything, however
 * small, is not a free choice here. Keep the two in sync by hand if either
 * ever changes; there is no third place either one delegates to.
 */

'use strict';

module.exports = {
  name: 'health',
  description:
    'A tool missing from your prompt is not an outage: ToolSearch for it, then call this; only a failed ' +
    'health call (or a call attempt that itself errors) is evidence the channel is down. ' +
    'Trivial health check. Requires the boolean argument "ok" to be true; ' +
    'anything else (missing, false, or a non-boolean) is a refused ' +
    'precondition returned as a tool result, not a transport error. On success, ' +
    'the result also names the session_id this server itself derives for a ' +
    'dispatch entry (agent-core Task #613) — "sessionId" the value read from ' +
    'this process\'s own CLAUDE_CODE_SESSION_ID, or null plus a non-empty ' +
    '"sessionIdWarning" when that variable is absent/empty in this process\'s ' +
    'own environment.',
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
    // Inlined copy of tools/lib/session-id.cjs's own deriveSessionId() — see
    // this file's own header for why it is not required in instead.
    const rawSessionId = process.env.CLAUDE_CODE_SESSION_ID;
    const sessionId = typeof rawSessionId === 'string' && rawSessionId.trim().length > 0 ? rawSessionId : null;
    const warning =
      sessionId !== null
        ? null
        : 'CLAUDE_CODE_SESSION_ID is absent/empty in this MCP server\'s own process environment.';
    return {
      isError: false,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            status: 'OK: health check passed.',
            sessionId,
            sessionIdWarning: warning,
          }),
        },
      ],
    };
  },
};

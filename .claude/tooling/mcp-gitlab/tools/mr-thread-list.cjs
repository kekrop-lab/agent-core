// VENDORED from agent-core@v2.20.1 — do not edit here; open a task in agent-core
/*
 * tools/mr-thread-list.cjs — the "mr_thread_list" tool (#287, child of the
 * mcp-gitlab server Issue #248). Reads EVERY discussion thread on one MR:
 * per thread, its id and, per note, the author, created-at, body, the
 * resolvable/resolved flags, and — for a DiffNote — its diff position
 * (new_path/new_line). This is the READ half `mr_thread_reply` and
 * `mr_thread_resolve` need (both require a `discussionId` that, before this
 * tool, only `mr_thread_create` ever produced, and only for its own caller
 * in its own session) — and the rework-list read `workflow.md` §6
 * describes ("the unresolved threads ARE the rework list").
 *
 * PAGINATION IS MANDATORY (#287's own scope line) — `tools/lib/mr-support.cjs`'s
 * `fetchAllPages` already exists and `mr_discussions` already uses it for
 * this same endpoint; a single-page read would silently truncate a long
 * review, this repository's own recurring failure shape (three separate
 * regressions in one week — #286, #289, and this Task's own gap — were all
 * "a test agreed with the bug"; `tests/mcp-gitlab-mr-thread-list.test.sh`
 * proves pagination genuinely happens by seeding more discussions than one
 * GitLab page holds).
 *
 * NORMALIZED SHAPE, NOT GitLab's raw discussions document — a deliberate
 * choice, not the only one this Task's own dispatch text left open (it
 * named the alternative explicitly: return the raw shape unchanged). Every
 * other tool in this family that shapes a result at all (work_item_get,
 * work_item_list, mr_discussions's own computed counts) returns the
 * server's own vocabulary rather than a raw REST/GraphQL document
 * verbatim — this repository's own recent history (#286, #289) is raw
 * vocabulary leaking into a place that then quietly disagrees with it, and
 * a normalized shape means a future change to GitLab's own response shape
 * lands in this one adapter, not in every consumer. `mr_get` is the one
 * deliberate full-passthrough exception in this family (#255's own
 * choice) — this tool is not that shape.
 *
 * mine-severity.cjs's own raw-shape reader (the `GET .../discussions`
 * document — historically fetched by hand via `glab api`, adoption/v1.27.0.md's
 * own documented recipe, and the shape `tests/mine-severity.test.sh`'s own
 * fixtures still use) stays live and UNCHANGED: this tool's own shape is a
 * NEW, second input mine-severity.cjs now ALSO accepts, auto-detected from
 * the document's own top-level structure (an object carrying `threads`,
 * versus a bare array) — see mine-severity.cjs's own header for the
 * adapter and why both paths stay live, and its own `--counts`/default
 * usage block for how to feed it either shape. Feed this tool's own JSON
 * payload — the second line of the tool result's text, `{mrIid, threads:
 * [...]}` — straight to `node tooling/mine-severity.cjs [--counts] <file>`;
 * no flag is needed, the adapter recognizes the shape on its own.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 *
 * Read-only: routed into policy.cjs's READ_TOOLS (reachable by every role —
 * a Coder must read its own rework list, a Reviewer must find its own
 * threads to resolve, the Architect must mine them) in the SAME commit that
 * adds this module, per server.cjs's own tool-registry rule.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { fetchAllPages } = require('./lib/mr-support.cjs');

module.exports = {
  name: 'mr_thread_list',
  description:
    'Reads every discussion thread on one MR, paginated. Returns {mrIid, threads: [{id, notes: [{author, ' +
    'createdAt, body, resolvable, resolved, position}]}]} — position is {newPath, newLine} for a DiffNote, ' +
    'otherwise null. This is the read half mr_thread_reply/mr_thread_resolve need (their discussionId) and ' +
    'the rework list workflow.md §6 describes.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to inspect.' },
    },
    required: ['mrIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('"mrIid" must be a positive integer.');

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const discussions = await fetchAllPages(client, ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}/discussions`));

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292.
      const threads = discussions.map((d) => ({
        id: (d && d.id) || null,
        notes: (Array.isArray(d && d.notes) ? d.notes : []).map((n) => ({
          author: (n && n.author && n.author.username) || null,
          createdAt: (n && n.created_at) || null,
          body: (n && typeof n.body === 'string') ? n.body : '',
          resolvable: !!(n && n.resolvable === true),
          resolved: !!(n && n.resolved === true),
          position:
            n && n.type === 'DiffNote' && n.position
              ? { newPath: n.position.new_path, newLine: n.position.new_line }
              : null,
        })),
      }));

      return {
        isError: false,
        content: [
          {
            type: 'text',
            text: `OK: mr_thread_list read ${threads.length} discussion(s) on !${a.mrIid}.\n${JSON.stringify({ mrIid: a.mrIid, threads })}`,
          },
        ],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_thread_list refused: ${reason}` }] };
}

// VENDORED from agent-core@v2.40.0 — do not edit here; open a task in agent-core
/*
 * tools/branch-compare.cjs — diff stats and commit list between two refs,
 * for the close report (#257's own Scope line: "branch_compare (diff stats
 * and commit list for the close report)"). Thin pass-through over GitLab's
 * own compare endpoint, reshaped to just the fields a report needs — never
 * the raw unified-diff text (`diffs[].diff`), which this tool deliberately
 * drops: mining that text is Out of scope for this Task ("Mining logic —
 * the close procedure keeps its own scripts; this Task exposes raw reads").
 *
 * GitLab documents no truncation signal for the compare endpoint and cuts its list on files, lines and bytes, so the
 * changed-path list ALWAYS comes from the tree diff of the merge base and the target commit (tools/lib/repo-tree.cjs);
 * the compare supplies the commit list. `filesSource` states that source (Task #1168). A tree that cannot be read
 * completely is a tool refusal, never a short list.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { readCompareChangedPaths } = require('./lib/repo-tree.cjs');

module.exports = {
  name: 'branch_compare',
  description: 'Compares two refs: the commit list and a per-file changed-path summary (never raw diff text).',
  inputSchema: {
    type: 'object',
    properties: {
      from: { type: 'string', description: 'Base ref (branch, tag, or commit sha).' },
      to: { type: 'string', description: 'Target ref (branch, tag, or commit sha).' },
    },
    required: ['from', 'to'],
    additionalProperties: false,
  },
  async handler(args) {
    const from = args && args.from;
    const to = args && args.to;
    if (typeof from !== 'string' || from.trim() === '') {
      return ctxLib.refusedResult('branch_compare requires a non-empty "from"');
    }
    if (typeof to !== 'string' || to.trim() === '') {
      return ctxLib.refusedResult('branch_compare requires a non-empty "to"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, '/repository/compare'),
        query: { from, to },
      });
      const json = res.json || {};
      const commits = Array.isArray(json.commits)
        ? json.commits.map((c) => ({
            id: c.id,
            shortId: c.short_id,
            title: c.title,
            message: c.message,
            authorName: c.author_name,
            authoredDate: c.authored_date,
          }))
        : [];
      const rawDiffs = (await readCompareChangedPaths(client, projectId, from, to)).diffs;
      const filesSource = 'tree-diff';
      const diffs = rawDiffs.map((d) => ({
        oldPath: d.old_path,
        newPath: d.new_path,
        newFile: !!d.new_file,
        deletedFile: !!d.deleted_file,
        renamedFile: !!d.renamed_file,
      }));
      return ctxLib.textResult({ from, to, commitCount: commits.length, commits, filesChanged: diffs.length, filesSource, diffs });
    });
  },
};

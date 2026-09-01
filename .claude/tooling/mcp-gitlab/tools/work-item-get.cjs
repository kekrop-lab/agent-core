// VENDORED from agent-core@v2.0.10 — do not edit here; open a task in agent-core
/*
 * tools/work-item-get.cjs — `work_item_get` (#252). Returns PARSED
 * structure, never a raw GitLab payload for a caller to parse by hand
 * (#252's own Scope line): description split into its two parts,
 * depends-on as an array, labels split by family, parent, milestone,
 * children. Read-only — routed via policy.cjs's READ_TOOLS, reachable by
 * every role.
 *
 * PERMANENTLY tolerant of the pre-#263 legacy item format (#263) — never a
 * migration bridge to be deleted later. `dependsOn` is `{format, entries,
 * raw}`, not a bare array: `format` is `'new'` for a real fenced
 * kekrop-depends-on/1 block, `'legacy-list'`/`'legacy-none'` for a
 * mechanically parseable pre-#263 line, `'legacy-prose'` for one that is
 * not, or `'absent'` when the item carries no depends-on text at all —
 * `'legacy-none'`'s genuine `entries: []` and `'absent'`'s `entries: null`
 * are never conflated (absent and empty are different facts). See
 * `work-items.cjs`'s own `shapeWorkItem` header for the full shape.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');

module.exports = {
  name: 'work_item_get',
  description:
    'Reads one Task or Issue by iid and returns it PARSED: description split into its two parts (summary + ' +
    'english) plus legacy/language-block flags, depends-on reported as {format, entries, raw} — permanently ' +
    'tolerant of the pre-#263 legacy item format, never fabricating a value where none exists (absent vs. an ' +
    'explicit "none" are distinct formats) — labels split by family (kind/status/repo/blocked/others), parent, ' +
    'milestone, children — never a raw markdown description or an unparsed label array.',
  inputSchema: {
    type: 'object',
    properties: { iid: { type: 'integer' } },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const iid = args && args.iid;
    if (!Number.isInteger(iid) || iid <= 0) {
      return ctxLib.refusedResult('work_item_get requires a positive integer "iid"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, iid);
      if (!node) return ctxLib.refusedResult(`work item #${iid} does not exist on this project`);
      return ctxLib.textResult(wi.shapeWorkItem(node));
    });
  },
};

// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/label-create.cjs — the "label_create" tool (#261). Creates exactly
 * ONE user label (e.g. "module::server") — never a label inside a
 * structural family (kind::, status::, issue::, repo::, or a fixed
 * signalling label: handoff::done, qa::passed, review::approved, blocked,
 * follow-up). Those come only from `labels_ensure` and the vocabulary it
 * enforces; this tool refuses to create one, naming the family, rather
 * than silently going through with it.
 *
 * A name collision against an existing label of ANY kind is likewise a
 * refusal naming the conflict, never a silent overwrite — creation is the
 * only operation this tool performs, there is no delete or rename here,
 * ever (field-notes.md §1: deleting a label anonymizes its history,
 * renaming rewrites it retroactively).
 *
 * A "module::*" name is refused when this project's own config declares
 * `"noModules": true` (#684) — the project-owned, machine-readable way a
 * project with no module map says so (policy.cjs's validateProjectConfig;
 * docs/mcp-gitlab.md). Undeclared (the key absent, null or false) means
 * allowed, byte-for-byte as before. The check runs before any network call.
 *
 * The structural-family check and the GitLab I/O both live in
 * `../labels.cjs`, shared with `labels-ensure.cjs`, so neither tool module
 * duplicates the other's copy of the vocabulary.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { createUserLabel } = require('../labels.cjs');

module.exports = {
  name: 'label_create',
  description:
    'Creates ONE user label (e.g. "module::foo"). Refuses when the name belongs to a structural family ' +
    '(kind::, status::, issue::, repo::, or a fixed signalling label) — those come only from labels_ensure — ' +
    'and refuses on a name collision with any existing label rather than overwriting it. There is no delete or ' +
    'rename tool: both would corrupt or rewrite a label\'s history (field-notes.md §1). Create a label only ' +
    'after the user has agreed to that specific label, and verify it does not already exist first. Refuses a ' +
    '"module::*" name when this project\'s config declares it has no modules.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'The new label\'s name, e.g. "module::server". Never a structural-family name.' },
      color: { type: 'string', description: 'A "#RRGGBB" hex colour.' },
      description: { type: 'string', description: 'Optional label description.' },
    },
    required: ['name', 'color'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (typeof a.name !== 'string' || a.name.trim() === '') return refusal('"name" is required.');
    if (typeof a.color !== 'string' || a.color.trim() === '') return refusal('"color" is required.');

    // #684: a project that declares it has no modules (config "noModules":
    // true) never legitimately needs a module::* label. Case-insensitive,
    // matching createUserLabel's own collision comparison, so a case-varied
    // spelling cannot slip past.
    if (a.name.trim().toLowerCase().startsWith('module::') && ctxLib.getProjectConfig().noModules === true) {
      return refusal(
        `(no-modules) "${a.name.trim()}" is a module::* label, and this project's config declares it has no modules ` +
          '("noModules": true) — no module::* label is created here.',
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const result = await createUserLabel(client, projectId, {
        name: a.name,
        color: a.color,
        description: typeof a.description === 'string' ? a.description : '',
      });

      if (!result.ok) {
        return refusal(`(${result.rule}) ${result.reason}`);
      }
      return {
        isError: false,
        content: [{ type: 'text', text: `OK: label_create created "${result.name}".` }],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: label_create refused: ${reason}` }] };
}

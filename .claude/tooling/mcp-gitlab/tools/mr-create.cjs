// VENDORED from agent-core@v2.40.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-create.cjs — the "mr_create" tool (#255, child of the mcp-gitlab
 * server Issue #248). Creates one merge request.
 *
 * DRAFT IS SET BY THE SERVER, NEVER REQUESTED BY THE CALLER (#255's own
 * Scope line). The `draft` input argument is advisory only and its value is
 * completely IGNORED for behaviour: this tool ALWAYS prefixes the title with
 * "Draft: " (unless already "Draft:"/"WIP:"-prefixed) before sending it to
 * GitLab, and refuses to report success if the created MR does not actually
 * come back marked `draft: true` — a caller cannot get a non-draft MR out of
 * this tool by passing `draft:false`, by omitting `draft`, or by pre-writing
 * a title GitLab would not itself recognize as a draft title.
 *
 * SOURCE/TARGET VALIDATED AGAINST THE BRANCH NAMING RULES: `sourceBranch`
 * must match this project's task-branch pattern, its release-branch
 * pattern, the shipped re-vendor default (every consumer's own
 * `tooling/apply.sh` re-vendor branch, chore/agent-core-vX.Y.Z — #312), or
 * a pattern this project has declared under its own config's
 * `naming["extra-branches"]` (delegated to policy.cjs's single shared
 * validateBranchName, never a second copy — see tools/lib/mr-support.cjs's
 * own header).
 *
 * DESCRIPTION ASSEMBLED FROM PARTS, never accepted as a single opaque
 * pre-rendered string — see tools/lib/mr-support.cjs's composeMrDescription
 * for the shape and why it is NOT policy.cjs's Issue/Task-only
 * renderDescription.
 *
 * CLOSING-KEYWORD REFUSAL on the FINAL title+description (after the Draft
 * prefix is applied), reusing tooling/closing-keyword-guard.sh's own keyword
 * rule (tools/lib/closing-keywords.cjs) rather than a second copy of the
 * list — workflow.md §6: "Reference every tracker item as plain #<iid> ...
 * never Closes/Fixes/Resolves/Implements."
 *
 * Byte safety and the mandatory post-write verification (gitlab.cjs's own
 * invariants 2-4) are delegated to its `verify` mechanic; this
 * tool adds invariant 1 (refusing a NUL byte) itself, since gitlab.cjs's
 * `verify` only compares text it is told to compare, and NUL is a use case
 * nothing in this family supports.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { composeMrDescription, validateSourceBranchName, checkEnglishOnly } = require('./lib/mr-support.cjs');
const { checkClosingKeywords } = require('./lib/closing-keywords.cjs');

const DRAFT_PREFIX_RE = /^(draft:|wip:)/i;

function ensureDraftTitle(title) {
  return DRAFT_PREFIX_RE.test(title.trim()) ? title : `Draft: ${title}`;
}

function containsNul(value) {
  return typeof value === 'string' && value.indexOf(String.fromCharCode(0)) !== -1;
}

module.exports = {
  name: 'mr_create',
  description:
    'Creates one merge request, ALWAYS as a Draft (the "draft" argument is ignored; a caller cannot obtain a ' +
    'non-draft MR). sourceBranch must match this project\'s task-branch or release-branch naming pattern, the ' +
    'shipped re-vendor default (chore/agent-core-vX.Y.Z), or a project-declared naming["extra-branches"] ' +
    'pattern. The description is assembled from validated parts (why + optional refs). Refuses when an open MR ' +
    'already exists for sourceBranch (naming its iid and URL), when the final title or description carries a ' +
    'closing-keyword reference (Closes/Fixes/Resolves/Implements #N; use plain "#N"), or a letter of a ' +
    'non-Latin script (MR text is English).',
  inputSchema: {
    type: 'object',
    properties: {
      sourceBranch: {
        type: 'string',
        description: 'Must match this project\'s task-branch or release-branch naming pattern.',
      },
      targetBranch: { type: 'string', description: 'Usually the repository\'s default branch.' },
      title: {
        type: 'string',
        description: 'MR title, English only. The server always creates the MR as a Draft regardless of this value.',
      },
      description: {
        type: 'object',
        description: 'Description assembled from parts, English only (a non-Latin-script letter is refused) — no language header, no depends-on block.',
        properties: {
          why: { type: 'string', description: 'The required English body — why this MR exists.' },
          refs: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Optional bare iids to mention, rendered as a trailing "Refs: #N, #M" line.',
          },
        },
        required: ['why'],
        additionalProperties: false,
      },
      draft: {
        type: 'boolean',
        description: 'Advisory only — its value is IGNORED. The server always creates this MR as a Draft regardless (workflow.md §6).',
      },
    },
    required: ['sourceBranch', 'targetBranch', 'title', 'description'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (typeof a.sourceBranch !== 'string' || a.sourceBranch.trim() === '') return refusal('"sourceBranch" is required.');
    if (typeof a.targetBranch !== 'string' || a.targetBranch.trim() === '') return refusal('"targetBranch" is required.');
    if (typeof a.title !== 'string' || a.title.trim() === '') return refusal('"title" is required.');

    // #577: naming["extra-branches"] (this project's own config,
    // context.cjs's getProjectConfig()) is passed through here so a
    // project-declared extra pattern is actually reachable on the MR path
    // too, not only branch_create's — see mr-support.cjs's own
    // validateSourceBranchName header for why the config read lives here
    // rather than in that (deliberately pure/no-I-O) file. #578 made an
    // absent/invalid project config fatal at server startup, so
    // getProjectConfig() always returns a valid config object by the time
    // this handler runs; when that config declares no "naming" block at
    // all, validateBranchName tolerates the missing/null/empty value and
    // falls back to its own "nothing extra" default, byte-identical to
    // before this Task.
    const projectConfig = ctxLib.getProjectConfig();
    const naming = projectConfig.naming;
    const branchResult = validateSourceBranchName(a.sourceBranch, naming);
    if (!branchResult.ok) return refusal(`(${branchResult.rule}) ${branchResult.reason}`);

    const descResult = composeMrDescription(a.description || {});
    if (!descResult.ok) return refusal(`(${descResult.rule}) ${descResult.reason}`);

    const finalTitle = ensureDraftTitle(a.title);

    if (containsNul(finalTitle) || containsNul(descResult.text)) {
      return refusal('title/description must not contain a NUL byte.');
    }

    // #692: MR title and description are English — a non-Latin-script letter
    // refuses the create before anything is sent.
    const englishResult = checkEnglishOnly({ title: finalTitle, description: descResult.text });
    if (!englishResult.ok) return refusal(`(${englishResult.rule}) ${englishResult.reason}`);

    const closingResult = checkClosingKeywords({ title: finalTitle, description: descResult.text });
    if (!closingResult.ok) return refusal(`(${closingResult.rule}) ${closingResult.reason}`);

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      // MCPT-21: one open MR per source branch. state=opened keeps a branch
      // whose MRs are all merged/closed creatable; one row is enough to refuse.
      const existing = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, '/merge_requests'),
        query: { source_branch: a.sourceBranch, state: 'opened', per_page: 1 },
      });
      const open = Array.isArray(existing.json) ? existing.json.find((m) => m.source_branch === a.sourceBranch) : null;
      if (open) {
        return refusal(
          `(open-mr-exists) an open merge request already exists for source branch ${a.sourceBranch}: ` +
            `!${open.iid} — ${open.web_url || ''} — use it, never open a second.`,
        );
      }

      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, '/merge_requests'),
        body: {
          source_branch: a.sourceBranch,
          target_branch: a.targetBranch,
          title: finalTitle,
          description: descResult.text,
          remove_source_branch: true,
        },
        verify: {
          expected: descResult.text,
          refetch: {
            method: 'GET',
            path: (writeJson) => ctxLib.projectPath(projectId, `/merge_requests/${writeJson.iid}`),
            extract: (json) => json.description,
          },
        },
      });

      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #289 rework r3, line 181.
      if (res.json.draft !== true) {
        return refusal(
          `GitLab did not mark the created MR (!${res.json.iid}) as a draft — refusing to report success for a ` +
            'non-draft MR (workflow.md §6: the implementing role MUST NOT mark an MR ready).',
        );
      }

      return {
        isError: false,
        content: [
          {
            type: 'text',
            text:
              `OK: mr_create created !${res.json.iid} (draft) — ${res.json.web_url || ''}\n` +
              JSON.stringify({ iid: res.json.iid, draft: res.json.draft, source_branch: res.json.source_branch, target_branch: res.json.target_branch }),
          },
        ],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_create refused: ${reason}` }] };
}

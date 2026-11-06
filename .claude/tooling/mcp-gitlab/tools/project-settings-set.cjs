// VENDORED from agent-core@v2.20.7 — do not edit here; open a task in agent-core
/*
 * tools/project-settings-set.cjs — `project_settings_set` (#627, child of
 * Issue #626). The write counterpart `project_settings_get.cjs` never had:
 * that tool can read a project's own live merge-gate/branch settings, but
 * nothing in this family could CORRECT one — the release plan's merge-gate-settings step
 * had a re-check with no repair path when the live value disagreed with
 * `project_params.md`, and the concrete blocker this Task exists to close
 * is `only_allow_merge_if_pipeline_succeeds` needing to be turned on for
 * project 3 with no tool able to do it (this Task's own "Proof of work").
 *
 * NARROW BY DESIGN, MIRRORING THE GETTER — never a generic "PUT any project
 * field" pass-through. This tool accepts EXACTLY the five fields the getter
 * reads that are also safe to flip from here:
 *   mergeMethod, squashOption, removeSourceBranchAfterMerge,
 *   onlyAllowMergeIfPipelineSucceeds, onlyAllowMergeIfAllDiscussionsAreResolved
 * `default_branch` IS DELIBERATELY OUT OF THE FIELD SET (this Task's own
 * instruction, not an oversight to "complete the symmetry" with the getter):
 * changing a project's default branch has a different blast radius —
 * protected-branch rules, every open MR's own target — and is not reachable
 * through a merge-gate setter; a dedicated tool for that operation, if ever
 * needed, is its own Task with its own review of that blast radius.
 *
 * EVERY FIELD OPTIONAL, AT LEAST ONE REQUIRED — only what the caller names
 * is sent in the PUT body; an absent field is left completely untouched,
 * never re-sent at its current value (which would need a read first just to
 * echo it back) and never defaulted. An unrecognized key is refused by
 * `additionalProperties: false` at the schema layer (`schema-validate.cjs`,
 * #304) before this handler ever runs — the same discipline every other
 * tool in this family already applies. A call naming none of the five is
 * refused here, before any network call, mirroring `milestone_update.cjs`'s
 * own "nothing to update" refusal for its own optional-field pair.
 *
 * VALUES VALIDATED AGAINST GITLAB'S OWN VOCABULARY BEFORE ANY REQUEST:
 * `mergeMethod` one of merge/rebase_merge/ff, `squashOption` one of
 * never/always/default_on/default_off — the identical vocab
 * `scripts/contract-check.cjs`'s own `violationsForRestProjectSettings`
 * already pins for the getter's read of these same fields, reused here
 * rather than re-derived a second time — and the three booleans are checked
 * as exact booleans, not merely truthy. A wrong string or a non-boolean is
 * refused HERE, before any network call, never discovered as a live 400.
 *
 * BEFORE -> AFTER, NEVER "REQUEST DID NOT 4XX" ALONE (this Task's own
 * instruction: "report success from what the read-back actually shows,
 * never from the write request's own status code alone"). This handler
 * reads the full five-field settings shape ONCE BEFORE the write and ONCE
 * AFTER, and compares the AFTER read-back against what was actually
 * requested, field by field — not the PUT response body, and not merely a
 * non-error status code. DELIBERATELY NOT ROUTED THROUGH `gitlab.cjs`'s own
 * `client.rest({verify: ...})` mechanic, the same divergence
 * `item-unschedule.cjs`'s own header already records for its field: that
 * mechanic's `performVerification()` only ever compares a STRING against a
 * re-fetched string (`gitlab.cjs`: "verify.expected must be the exact
 * string that was sent") — a wrong shape for three of this tool's five
 * fields, which are booleans, not text. A hand-rolled multi-field compare
 * over a second plain GET is simpler than forcing a string-shaped mechanism
 * onto boolean fields, and this way EVERY field — string or boolean — is
 * verified the same way, in the same pass, rather than splitting the five
 * fields across two different verification mechanics for no reason a
 * caller would ever see. A mismatch is a `GitlabVerificationError` (the
 * same class `gitlab.cjs`'s own mandatory check throws) naming the before
 * state, what was requested, the after state, and exactly which field(s)
 * disagreed — caught by `ctxLib.asToolResult` into a normal refused result,
 * never a silent "the PUT returned 200 so it must have worked".
 *
 * ARCHITECT-ONLY, SAME AS THE GETTER (workflow.md §3: a project's own
 * merge-gate/branch settings are shared project state, not a fact any
 * execution role's own Task work needs to change). Routed into
 * `policy.cjs`'s `ARCHITECT_ONLY_TOOLS` in the SAME commit that adds this
 * module, immediately alongside `project_settings_get` — no non-Architect
 * role's `ROLE_TOOL_MATRIX` entry names it, and it is absent from
 * `READ_TOOLS` (it is a write).
 *
 * NEVER EXERCISED AGAINST A REAL PROJECT FROM THIS TASK'S OWN BRANCH — per
 * this Task's own instruction, turning `only_allow_merge_if_pipeline_
 * succeeds` on for project 3 is the Architect's own post-merge act, not
 * something this Task performs itself; this module is proven only against
 * `tests/mcp-gitlab-project-settings.test.sh`'s own local stub server.
 *
 * RESTART TRAP (adoption/v2.0.3.md): a freshly vendored MCP tool is not
 * visible to an already-running server — the live session that exercises
 * this tool against project 3 needs its own server restart first.
 */

'use strict';

const ctxLib = require('../context.cjs');
const gitlab = require('../gitlab.cjs');

// Same vocabulary scripts/contract-check.cjs's own violationsForRestProjectSettings
// already pins for the getter's read of these same two fields (GitLab's own
// publicly documented REST API enum, Projects API "Edit project").
const MERGE_METHOD_VOCAB = ['merge', 'rebase_merge', 'ff'];
const SQUASH_OPTION_VOCAB = ['never', 'always', 'default_on', 'default_off'];

// One row per settable field: the camelCase input key this tool's own
// inputSchema names, the snake_case wire field GitLab's PUT/GET both use,
// and how to validate a caller-supplied value for it. Kept as a single
// table so the schema, the validation loop, the PUT body and the before/
// after read-back all walk the identical five-row list rather than
// maintaining four separate hand-written copies of the same field names.
const FIELDS = [
  { key: 'mergeMethod', wire: 'merge_method', kind: 'enum', vocab: MERGE_METHOD_VOCAB },
  { key: 'squashOption', wire: 'squash_option', kind: 'enum', vocab: SQUASH_OPTION_VOCAB },
  { key: 'removeSourceBranchAfterMerge', wire: 'remove_source_branch_after_merge', kind: 'boolean' },
  { key: 'onlyAllowMergeIfPipelineSucceeds', wire: 'only_allow_merge_if_pipeline_succeeds', kind: 'boolean' },
  { key: 'onlyAllowMergeIfAllDiscussionsAreResolved', wire: 'only_allow_merge_if_all_discussions_are_resolved', kind: 'boolean' },
];

// Reads the same five-field shape project_settings_get.cjs itself returns
// (camelCase keys) off a raw GET /projects/:id response body — used for both
// the before-read and the after-read-back, so the two are directly
// comparable and directly comparable to project_settings_get's own output.
function readSettings(p) {
  const out = {};
  for (const f of FIELDS) out[f.key] = p ? p[f.wire] : undefined;
  return out;
}

module.exports = {
  name: 'project_settings_set',
  description:
    'Writes this project\'s own live merge-gate settings — the Architect-only write counterpart to ' +
    'project_settings_get. Fields: mergeMethod, squashOption, removeSourceBranchAfterMerge, ' +
    'onlyAllowMergeIfPipelineSucceeds, onlyAllowMergeIfAllDiscussionsAreResolved — the same five fields the ' +
    'getter reads, minus default_branch (deliberately out of scope: a different blast radius, not reachable ' +
    'here). Every field optional, at least one required; only what is named is sent, an absent field is left ' +
    'untouched and an unrecognized key is refused. Values are validated against GitLab\'s own vocabulary before ' +
    'any request. Reads the settings once before the write and once after, and reports success from what that ' +
    'read-back actually shows — never from the write request\'s own status code alone; a field that fails to ' +
    'land is refused, naming the before/requested/after values.',
  inputSchema: {
    type: 'object',
    properties: {
      mergeMethod: {
        type: 'string',
        description: `One of ${MERGE_METHOD_VOCAB.join('/')}. Optional — omit to leave unchanged.`,
      },
      squashOption: {
        type: 'string',
        description: `One of ${SQUASH_OPTION_VOCAB.join('/')}. Optional — omit to leave unchanged.`,
      },
      removeSourceBranchAfterMerge: { type: 'boolean', description: 'Optional — omit to leave unchanged.' },
      onlyAllowMergeIfPipelineSucceeds: { type: 'boolean', description: 'Optional — omit to leave unchanged.' },
      onlyAllowMergeIfAllDiscussionsAreResolved: { type: 'boolean', description: 'Optional — omit to leave unchanged.' },
    },
    required: [],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const requested = FIELDS.filter((f) => Object.prototype.hasOwnProperty.call(a, f.key));

    if (requested.length === 0) {
      return ctxLib.refusedResult(
        'project_settings_set requires at least one of mergeMethod/squashOption/removeSourceBranchAfterMerge/' +
          'onlyAllowMergeIfPipelineSucceeds/onlyAllowMergeIfAllDiscussionsAreResolved — nothing named to change',
      );
    }

    for (const f of requested) {
      const v = a[f.key];
      if (f.kind === 'enum') {
        if (typeof v !== 'string' || !f.vocab.includes(v)) {
          return ctxLib.refusedResult(
            `project_settings_set "${f.key}" must be one of ${JSON.stringify(f.vocab)}, got ${JSON.stringify(v)}`,
          );
        }
      } else if (typeof v !== 'boolean') {
        return ctxLib.refusedResult(`project_settings_set "${f.key}" must be an exact boolean, got ${JSON.stringify(v)}`);
      }
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const path = ctxLib.projectPath(projectId);

      const beforeRes = await client.rest({ method: 'GET', path });
      const before = readSettings(beforeRes.json || {});

      const body = {};
      for (const f of requested) body[f.wire] = a[f.key];

      // No `verify` here, deliberately — see this module's own header
      // ("BEFORE -> AFTER, NEVER 'REQUEST DID NOT 4XX' ALONE") for why the
      // built-in string-only mechanic does not fit three boolean fields and
      // this handler verifies all five the same way, by hand, below.
      await client.rest({ method: 'PUT', path, body });

      const afterRes = await client.rest({ method: 'GET', path });
      const after = readSettings(afterRes.json || {});

      const mismatches = requested
        .filter((f) => after[f.key] !== a[f.key])
        .map((f) => ({ field: f.key, requested: a[f.key], observed: after[f.key] }));

      if (mismatches.length > 0) {
        throw new gitlab.GitlabVerificationError(
          'project_settings_set sent a write but the read-back after the write does not show the requested value ' +
            `for ${mismatches.map((m) => m.field).join(', ')} — refusing to report success from the write ` +
            `request's own status code alone. before=${JSON.stringify(before)}, requested=${JSON.stringify(
              Object.fromEntries(requested.map((f) => [f.key, a[f.key]])),
            )}, after=${JSON.stringify(after)}, mismatches=${JSON.stringify(mismatches)}`,
          { expected: JSON.stringify(mismatches.map((m) => m.requested)), actual: JSON.stringify(mismatches.map((m) => m.observed)) },
        );
      }

      return ctxLib.textResult({ before, after, changed: requested.map((f) => f.key) });
    });
  },
};

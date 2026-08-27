// VENDORED from agent-core@v2.0.1 — do not edit here; open a task in agent-core
/*
 * tools/mr-merge.cjs — the "mr_merge" tool (#256, child of the mcp-gitlab
 * server Issue #248). The merge gate as one refusable call: every applicable
 * leg is checked by the machine at call time — head pipeline green,
 * approval label(s) present, zero unresolved threads (COUNTED, never read
 * off `blocking_discussions_resolved`), no closing
 * keyword in EITHER channel GitLab scans (title/description AND every
 * commit message in the range), and an explicit full 40-character `sha`
 * read from the MR itself. Un-drafting happens INSIDE this call, only after
 * every other leg has already passed — never a separate step a caller could
 * forget (this Task's own "Why": Issue #243's own run, where the
 * closing-keyword leg fired once and was caught only because a separate
 * guard script happened to be run first).
 *
 * ARCHITECT-ONLY (workflow.md §6: "marking an MR ready and merging it is the
 * Architect's own action"). Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in
 * the SAME commit that adds this module — server.cjs's own tool-registry
 * doc comment ("Route the new tool name in the SAME commit that adds its
 * module") — and deliberately absent from every non-Architect role's own
 * ROLE_TOOL_MATRIX entry.
 *
 * WHICH LEGS APPLY COMES FROM THE CALLER, NEVER A HARDCODED LIST (#256's own
 * Scope line): `requireQaPassed` is a REQUIRED boolean argument — this
 * module has no opinion of its own on whether a project's route includes a
 * QA pass, and refuses to guess a default. A project with no QA route calls
 * this with `requireQaPassed:false`; one that does, `true`.
 *
 * EVERY LEG IS CHECKED BEFORE ANY MUTATION. A single failing leg refuses the
 * whole call, naming exactly that leg (`rule`) and the reason — nothing is
 * un-drafted and nothing is merged unless every applicable leg already
 * passed. Legs are evaluated in a fixed order (state, pipeline, approval,
 * unresolved threads, closing keywords, sha) and the first failure refuses
 * immediately; this is "each leg checked in isolation" from this Task's own
 * Oracle line, not "every leg batch-reported at once".
 *
 * SOURCE-BRANCH REMOVAL AND LOCAL GIT CLEANUP ARE REPORTED, NEVER PERFORMED
 * (Out of scope: "Anything git-side": the remote branch
 * may already be gone if the project/MR is configured to remove it on
 * merge, and the LOCAL branch always needs its own cleanup regardless).
 * This tool's success result surfaces whatever GitLab's own merge response
 * reports for source-branch removal and says so in plain words — it never
 * probes whether the branch still exists and never runs `git` itself.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 * This matters MORE here than in any sibling tool: mr_merge is
 * Architect-only, so a caller that could still smuggle in an arbitrary
 * "role" would defeat that narrowing entirely.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { fetchAllPages, countUnresolvedDiscussions, checkClosingKeywordsInCommits } = require('./lib/mr-support.cjs');
const { checkClosingKeywords } = require('./lib/closing-keywords.cjs');
const policy = require('../policy.cjs');

// Same un-drafting prefix mr-update.cjs/mr-create.cjs already recognise —
// stripped (never merely matched) here, since this tool is the one place
// that actually removes it.
const DRAFT_STRIP_RE = /^(draft:|wip:)\s*/i;
const SHA_RE = /^[0-9a-f]{40}$/i;
const NUL = String.fromCharCode(0);

function containsNul(value) {
  return typeof value === 'string' && value.indexOf(NUL) !== -1;
}

function refusal(rule, reason, extra) {
  const payload = Object.assign({ rule, reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_merge refused (${rule}): ${reason}\n${JSON.stringify(payload)}` }] };
}

module.exports = {
  name: 'mr_merge',
  description:
    'The merge gate as one refusable call (Architect-only): checks head pipeline green, review::approved (and ' +
    'qa::passed when requireQaPassed:true), zero unresolved threads COUNTED (never blocking_discussions_resolved), ' +
    'no closing keyword in the MR title/description or any commit message in the range, and an explicit full ' +
    'sha read from the MR itself — then un-drafts (if needed) and merges, all inside one call. Refuses naming the ' +
    'first failing leg; nothing is mutated unless every applicable leg already passed. Source-branch removal and ' +
    'local git cleanup are reported, never performed.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to merge.' },
      requireQaPassed: {
        type: 'boolean',
        description:
          'Whether this project\'s route includes a QA pass (the qa::passed leg applies) — REQUIRED, never assumed: ' +
          'comes from the caller\'s own knowledge of the project\'s route, not a hardcoded default.',
      },
    },
    required: ['mrIid', 'requireQaPassed'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('args', '"mrIid" must be a positive integer.');
    if (typeof a.requireQaPassed !== 'boolean') {
      return refusal('args', '"requireQaPassed" is required and must be a boolean — this project\'s route is never assumed.');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const basePath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);

      let mr;
      try {
        const res = await client.rest({ method: 'GET', path: basePath });
        mr = res.json;
        // New field read here? scripts/contract-check.cjs's
        // violationsForRest* / violationsForWorkItems* must be re-derived
        // (see that file's own header) — #289 rework r3, line 513.
      } catch (err) {
        return refusal('mr-state', `could not fetch MR !${a.mrIid}: ${err.message}`);
      }

      // ---- leg: MR must still be open ---------------------------------
      if (mr.state !== 'opened') {
        return refusal('mr-state', `MR !${a.mrIid} is not open (state: "${mr.state}") — nothing to merge.`);
      }

      // ---- leg: head pipeline green -------------------------------------
      const pipeline = mr.head_pipeline;
      if (!pipeline || typeof pipeline !== 'object') {
        return refusal('pipeline', `MR !${a.mrIid} has no head pipeline reported — cannot confirm green.`);
      }
      if (pipeline.status !== 'success') {
        return refusal(
          'pipeline',
          `MR !${a.mrIid}'s head pipeline status is "${pipeline.status}", not "success".`,
          { pipelineId: pipeline.id, status: pipeline.status },
        );
      }

      // ---- leg: approval label(s) ----------------------------------------
      const labels = Array.isArray(mr.labels) ? mr.labels : [];
      const reviewerLabel = policy.APPROVAL_LABEL_BY_ROLE.reviewer;
      if (!labels.includes(reviewerLabel)) {
        return refusal('approval', `MR !${a.mrIid} is missing the "${reviewerLabel}" label.`, { labels });
      }
      if (a.requireQaPassed) {
        const qaLabel = policy.APPROVAL_LABEL_BY_ROLE.qa;
        if (!labels.includes(qaLabel)) {
          return refusal(
            'approval',
            `MR !${a.mrIid} is missing the "${qaLabel}" label — this project's route requires a QA pass.`,
            { labels },
          );
        }
      }

      // ---- leg: zero unresolved threads, COUNTED -----
      let discussions;
      try {
        discussions = await fetchAllPages(client, `${basePath}/discussions`);
      } catch (err) {
        return refusal('unresolved-threads', `could not fetch MR !${a.mrIid}'s discussions: ${err.message}`);
      }
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292.
      const discussionReport = countUnresolvedDiscussions(discussions);
      if (discussionReport.unresolvedCount > 0) {
        return refusal(
          'unresolved-threads',
          `MR !${a.mrIid} has ${discussionReport.unresolvedCount} unresolved discussion thread(s) — counted from the ` +
            'discussions list, never read off blocking_discussions_resolved.',
          { discussionReport },
        );
      }

      // ---- leg: no closing keyword in EITHER channel ----------------------
      const titleDescResult = checkClosingKeywords({ title: mr.title, description: mr.description });
      if (!titleDescResult.ok) {
        return refusal('closing-keyword', `MR !${a.mrIid}: ${titleDescResult.reason}`, { field: titleDescResult.field });
      }
      let commits;
      try {
        commits = await fetchAllPages(client, `${basePath}/commits`);
      } catch (err) {
        return refusal('closing-keyword', `could not fetch MR !${a.mrIid}'s commits: ${err.message}`);
      }
      const commitsResult = checkClosingKeywordsInCommits(commits);
      if (!commitsResult.ok) {
        return refusal('closing-keyword', `MR !${a.mrIid}: ${commitsResult.reason}`, { commit: commitsResult.commit });
      }

      // ---- leg: explicit full 40-character sha, read from the MR itself --
      const sha = mr.sha;
      if (typeof sha !== 'string' || !SHA_RE.test(sha)) {
        return refusal('sha', `MR !${a.mrIid}'s own "sha" field is missing or not a full 40-character sha: ${JSON.stringify(sha)}.`);
      }

      // =====================================================================
      // Every applicable leg passed. From here on this call mutates GitLab —
      // un-draft first (only if needed), then merge.
      // =====================================================================

      let undrafted = false;
      if (mr.draft === true) {
        const newTitle = String(mr.title || '').trim().replace(DRAFT_STRIP_RE, '');
        if (containsNul(newTitle)) {
          return refusal('undraft', 'the un-drafted title would contain a NUL byte.');
        }
        let undraftRes;
        try {
          undraftRes = await client.rest({
            method: 'PUT',
            path: basePath,
            body: { title: newTitle },
            verify: { expected: newTitle, refetch: { method: 'GET', path: basePath, extract: (json) => json.title } },
          });
        } catch (err) {
          return refusal('undraft', `GitLab rejected un-drafting MR !${a.mrIid}: ${err.message}`);
        }
        if (undraftRes.json.draft !== false) {
          return refusal(
            'undraft',
            `GitLab still reports MR !${a.mrIid} as draft after removing the Draft/WIP prefix — refusing to merge.`,
          );
        }
        undrafted = true;
      }

      let mergeRes;
      try {
        mergeRes = await client.rest({ method: 'PUT', path: `${basePath}/merge`, body: { sha } });
      } catch (err) {
        return refusal('merge', `GitLab rejected the merge of MR !${a.mrIid}: ${err.message}`);
      }

      const merged = mergeRes.json || {};
      // Reported, never performed (Out of scope: "Anything git-side"): whatever
      // GitLab's own response says about
      // source-branch removal, surfaced as-is — this tool never checks
      // whether the remote branch still exists and never touches the local
      // one.
      const sourceBranchRemovalFlag =
        merged.force_remove_source_branch !== undefined ? merged.force_remove_source_branch : merged.remove_source_branch;

      return {
        isError: false,
        content: [
          {
            type: 'text',
            text:
              `OK: mr_merge merged !${a.mrIid} (state: ${merged.state}, merge_commit_sha: ${merged.merge_commit_sha}, ` +
              `undrafted: ${undrafted}, sourceBranchRemovalFlag: ${sourceBranchRemovalFlag}). Local branch cleanup and ` +
              'confirming the remote branch is actually gone are NOT performed by this tool (git-side, out of scope) — ' +
              'check before assuming either way.',
          },
        ],
      };
    });
  },
};

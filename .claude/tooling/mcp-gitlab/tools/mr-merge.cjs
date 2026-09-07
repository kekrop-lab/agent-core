// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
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
 * not-applicable-diff, unresolved threads, closing keywords, sha) and the
 * first failure refuses immediately; this is "each leg checked in isolation"
 * from this Task's own Oracle line, not "every leg batch-reported at once".
 *
 * REVIEW::NOT-APPLICABLE — CHECKED, NEVER TAKEN ON TRUST (#516). The
 * approval leg accepts EITHER `policy.APPROVAL_LABEL_BY_ROLE.reviewer`
 * (review::approved) OR `policy.REVIEW_NOT_APPLICABLE_LABEL`
 * (review::not-applicable) — the Architect-only carve-out for a
 * measurement-only MR, where the entire value of the diff is a measurement
 * no independent re-run could add anything to
 * (`.claude/workflow_overrides.md` §6/§11). Honouring the second label on
 * trust would make it a self-signed waiver of the merge gate, so whenever it
 * is the label actually satisfying this leg (review::approved absent),
 * mr_merge ADDITIONALLY compares the MR's own changed paths — mined the same
 * way `report-mining.cjs`'s own `code` field is, from `mr.diff_refs.base_sha`/
 * `head_sha` via `GET .../repository/compare`, never the branch name (stays
 * correct after the branch is deleted post-merge) — against
 * `REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES`/`_EXACT` below, and refuses, naming
 * the first offending path, the moment one is found under `tooling/`,
 * `core/`, `stack/`, or is `bootstrap.sh` itself. A measurement MR
 * legitimately carries only records produced by running existing scripts —
 * a baseline file, a measured population under `docs/`, the MR's own text —
 * so this check is what keeps the label from becoming a general escape
 * hatch. These are THIS repository's own directories (agent-core dogfoods
 * its own tooling, `AGENTS.md` Part 2 §1) — a shipped default hardcoded the
 * identical way `DEFAULT_REVENDOR_BRANCH_PATTERN` above already is, not a
 * per-project config choice.
 *
 * TRUNCATION DEFENSE ON `repository/compare` (#516 rework r1). GitLab's own
 * compare endpoint reports no "overflow"/truncation flag of its own (unlike
 * `GET /merge_requests/:iid/changes`, which does) — a sufficiently large
 * diff can be silently cut down to fewer files than were actually changed,
 * and a path under `tooling/`/`core/`/`stack/` could land past that cut,
 * making this leg wrongly report "clean". Before trusting `cmp.diffs` as
 * exhaustive, this leg cross-checks `diffs.length` against the MR's own
 * `changes_count` (a field already live on the single-GET MR resource this
 * tool fetches earlier — `contract-check.cjs`'s own `rest-merge-request`
 * contract point live-verifies it is present there, never guessed) and
 * refuses the leg outright if the two disagree, if `changes_count` itself
 * is missing, or if it reports GitLab's own overflow shape (a trailing
 * "+", e.g. "1000+") — the one case where GitLab admits it stopped
 * counting. This is the ONLY thing standing between "genuinely
 * unspoofable" and a silent bypass on a large enough MR, so it refuses
 * rather than guesses whenever the count cannot be confirmed.
 *
 * Footnote (Task #524): `diffs[]` entries also carry their own
 * `collapsed`/`too_large` flags (Task #524, `report-mining.cjs`'s
 * `diffBodyOmitted`) — irrelevant to this leg's own file-count check, but
 * the earlier claim above ("no flag of its own") is incomplete without this
 * pointer.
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
 *
 * RE-VENDOR EXEMPTION (#313, following #312's DEFAULT_REVENDOR_BRANCH_PATTERN):
 * the `approval` leg (review::approved, and qa::passed when requireQaPassed
 * is true) is skipped WHEN, AND ONLY WHEN, the MR's own source_branch
 * matches `policy.cjs`'s DEFAULT_REVENDOR_BRANCH_PATTERN — imported here,
 * never re-spelled, so there is exactly one place this project's re-vendor
 * branch shape is written down. WHY the carve-out exists, not just that it
 * does: a re-vendor MR's diff is machine-generated by bootstrap.sh's own
 * apply.sh (a VENDORED-header bump plus the regenerated
 * .claude/instructions.yml manifest) — there is no reviewer to earn the
 * label from, and hand-adding it anyway signs "reviewed" on a diff nobody
 * reviewed, which is worse than not requiring the label at all. Every other
 * leg — MR state, green head pipeline, zero unresolved threads, no closing
 * keyword, explicit full sha — stays exactly as it is for a re-vendor MR
 * too: this exemption narrows WHO must have signed off, never whether the
 * diff itself is sound.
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

// #516: the "executable logic" surface review::not-applicable's own check
// refuses a diff touching — see this module's own header. A path prefix
// check, not a glob library: this project's own path separator is always
// "/" (GitLab's REST/GraphQL responses, never a local filesystem path).
const REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES = ['tooling/', 'core/', 'stack/'];
const REVIEW_NOT_APPLICABLE_LOGIC_EXACT = ['bootstrap.sh'];

/** True when `p` (a diff's own new_path/old_path) is executable logic review::not-applicable may never skip past. */
function pathTouchesLogic(p) {
  if (typeof p !== 'string' || p === '') return false;
  if (REVIEW_NOT_APPLICABLE_LOGIC_EXACT.includes(p)) return true;
  return REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES.some((prefix) => p.startsWith(prefix));
}

function refusal(rule, reason, extra) {
  const payload = Object.assign({ rule, reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_merge refused (${rule}): ${reason}\n${JSON.stringify(payload)}` }] };
}

module.exports = {
  name: 'mr_merge',
  description:
    'The merge gate as one refusable call (Architect-only): checks head pipeline green, review::approved OR ' +
    'review::not-applicable (and qa::passed when requireQaPassed:true), zero unresolved threads COUNTED (never ' +
    'blocking_discussions_resolved), no closing keyword in the MR title/description or any commit message in the ' +
    'range, and an explicit full sha read from the MR itself — then un-drafts (if needed) and merges, all inside ' +
    'one call. review::not-applicable is CHECKED, never taken on trust: when it is the label satisfying the leg, ' +
    'this call additionally refuses if the MR\'s own changed paths touch executable logic (tooling/, core/, ' +
    'stack/, bootstrap.sh) — a measurement-only MR legitimately carries only records produced by running existing ' +
    'scripts — and refuses outright if the MR\'s own changes_count disagrees with (or cannot confirm) the ' +
    'repository/compare diffs array it just trusted, since that endpoint can silently truncate a very large diff. ' +
    'The review::approved/review::not-applicable and qa::passed legs are skipped for a re-vendor MR ' +
    '(source branch matching policy.cjs\'s DEFAULT_REVENDOR_BRANCH_PATTERN) — a bootstrap.sh/apply.sh vendor diff ' +
    'has no reviewer to earn the label from, and hand-adding it would sign "reviewed" on a diff nobody reviewed; ' +
    'every other leg still applies to it. Refuses naming the first failing leg; nothing is mutated unless every ' +
    'applicable leg already passed. Source-branch removal and local git cleanup are reported, never performed.',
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
      // Skipped entirely for a re-vendor MR (source branch matching
      // policy.cjs's DEFAULT_REVENDOR_BRANCH_PATTERN, imported not
      // re-spelled — see this module's own header, #313): a
      // bootstrap.sh/apply.sh vendor diff has no reviewer to earn
      // review::approved from, and the same reasoning covers qa::passed
      // when requireQaPassed is true.
      const labels = Array.isArray(mr.labels) ? mr.labels : [];
      const isRevendorMr = policy.DEFAULT_REVENDOR_BRANCH_PATTERN.test(String(mr.source_branch || ''));
      // #516: accepts review::approved OR review::not-applicable — see this
      // module's own header for why the second one is a CHECKED carve-out,
      // never taken on trust, and REVIEW_NOT_APPLICABLE_LOGIC_PREFIXES/_EXACT
      // above for what it is checked against.
      let usedNotApplicable = false;
      if (!isRevendorMr) {
        const reviewerLabel = policy.APPROVAL_LABEL_BY_ROLE.reviewer;
        const notApplicableLabel = policy.REVIEW_NOT_APPLICABLE_LABEL;
        const hasApproved = labels.includes(reviewerLabel);
        const hasNotApplicable = labels.includes(notApplicableLabel);
        if (!hasApproved && !hasNotApplicable) {
          return refusal(
            'approval',
            `MR !${a.mrIid} carries neither "${reviewerLabel}" nor "${notApplicableLabel}".`,
            { labels },
          );
        }
        usedNotApplicable = !hasApproved && hasNotApplicable;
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
      }

      // ---- leg: review::not-applicable is CHECKED against the diff, never
      // taken on trust (#516) ----------------------------------------------
      if (usedNotApplicable) {
        const diffRefs = mr.diff_refs || {};
        const baseSha = diffRefs.base_sha;
        const headSha = diffRefs.head_sha;
        if (!baseSha || !headSha) {
          return refusal(
            'not-applicable-diff',
            `MR !${a.mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but has no diff_refs.base_sha/head_sha ` +
              'to check its changed paths against.',
          );
        }
        let cmp;
        try {
          const cmpRes = await client.rest({
            method: 'GET',
            path: ctxLib.projectPath(projectId, '/repository/compare'),
            query: { from: baseSha, to: headSha },
          });
          cmp = cmpRes.json || {};
        } catch (err) {
          return refusal(
            'not-applicable-diff',
            `could not compare MR !${a.mrIid}'s own base/head shas to check its changed paths: ${err.message}`,
          );
        }
        const diffs = Array.isArray(cmp.diffs) ? cmp.diffs : [];

        // #516 rework r1: `cmp.diffs` is never trusted as exhaustive on its
        // own — see this module's own "TRUNCATION DEFENSE" header comment
        // for why. Cross-check it against the MR's own changes_count
        // (already fetched above, on the single-GET MR resource) BEFORE
        // scanning it for an offending path.
        const changesCountRaw = mr.changes_count;
        if (typeof changesCountRaw !== 'string' || changesCountRaw === '') {
          return refusal(
            'not-applicable-diff',
            `MR !${a.mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but its own "changes_count" is missing ` +
              "or not a string — cannot confirm repository/compare's diffs array is not silently truncated.",
            { changesCount: changesCountRaw },
          );
        }
        if (/\+\s*$/.test(changesCountRaw.trim())) {
          return refusal(
            'not-applicable-diff',
            `MR !${a.mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but its own changes_count reports ` +
              `"${changesCountRaw}" — GitLab itself is reporting an overflow this large, so repository/compare's ` +
              'diffs array cannot be trusted as exhaustive.',
            { changesCount: changesCountRaw },
          );
        }
        const changesCountNum = Number(changesCountRaw);
        if (!Number.isFinite(changesCountNum) || changesCountNum !== diffs.length) {
          return refusal(
            'not-applicable-diff',
            `MR !${a.mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but repository/compare returned ` +
              `${diffs.length} changed file(s) while the MR's own changes_count reports "${changesCountRaw}" — ` +
              'refusing rather than trusting a possibly truncated file list.',
            { diffsLength: diffs.length, changesCount: changesCountRaw },
          );
        }

        for (const d of diffs) {
          const candidatePaths = [d && d.new_path, d && d.old_path].filter((p) => typeof p === 'string' && p !== '');
          const offending = candidatePaths.find((p) => pathTouchesLogic(p));
          if (offending) {
            return refusal(
              'not-applicable-diff',
              `MR !${a.mrIid} carries "${policy.REVIEW_NOT_APPLICABLE_LABEL}" but its diff touches "${offending}" — ` +
                'executable logic (tooling/, core/, stack/, bootstrap.sh) is never exempt from review; the label ' +
                'is only for a measurement-only diff.',
              { path: offending },
            );
          }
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

// VENDORED from agent-core@v2.51.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/release-plan-checks.cjs — the READ half of release_plan (agent-core Task #705): for every step
 * that can be checked against the host, the GitLab reads that decide whether it is done, and the evidence
 * line that says why. Steps and their order live in release-plan-steps.cjs; the tool is tools/release-plan.cjs.
 * READ-ONLY by construction: every request here is a GET, and nothing in this file can mutate anything.
 * Never auto-discovered as a tool (a file under tools/lib/ is invisible to server.cjs's scan).
 *
 * A check returns { state, evidence, instruction? } with state one of "done" | "pending" | "manual" | "not-applicable".
 *   - "not-applicable": the fact the step compares is not measurable on this project (executed-tests only); the
 *     evidence names which side and why, so it is never a silent "done".
 *   - "pending": the host says the step is not done; `instruction` (optional) replaces the step's own text
 *     when the host's answer calls for something more specific (e.g. "the pipeline is still running: wait").
 *   - "manual": the tool cannot decide; a check degrades to this rather than guess (an absent adoption-notes
 *     file is also what a release with no entries looks like). A GitLab failure while checking degrades a
 *     step to "manual" with the failure as evidence, so one unreadable fact never hides the rest of the plan.
 * Every fact is fetched at most once per call (memoized), however many steps read it.
 *
 * WHICH PIPELINES COUNT AS "THE RELEASE BRANCH'S". This project family runs branch pipelines for a branch
 * with no open MR and merge-request pipelines (ref refs/merge-requests/<iid>/head) once one is open, and the
 * CI jobs of the two differ; a branch-only lookup would never see a job that runs only on the MR. The
 * candidates are therefore the union of the pipelines of ref <release branch> and of the newest MR whose
 * source branch is it, newest first, restricted to the branch's head commit while the branch still exists
 * (a pipeline for an older commit proves nothing about what would be released).
 *
 * New field read here? scripts/contract-check.cjs's violationsForRest* / violationsForWorkItems* must be
 * re-derived (see that file's own header).
 */

'use strict';

const ctxLib = require('../../context.cjs');
const { restPaginated, GitlabRequestError, GitlabVerificationError } = require('../../gitlab.cjs');
const { SETTINGS_KEYS, expand, resolvePlan, isStepNotApplicable } = require('./release-plan-steps.cjs');
const { isSelectedStrict } = require('./ui-stale-guard.cjs');

const LIST_OPTS = { perPage: 20, maxPages: 1, onExhaustion: 'return' };

// GitLab pipeline status -> what the plan should say about it.
const RUNNING = new Set(['created', 'waiting_for_resource', 'preparing', 'pending', 'running', 'scheduled']);
const AWAITING_ACTION = new Set(['manual', 'blocked']);

const SETTING_FIELD = {
  mergeMethod: 'merge_method',
  squashOption: 'squash_option',
  removeSourceBranchAfterMerge: 'remove_source_branch_after_merge',
  onlyAllowMergeIfPipelineSucceeds: 'only_allow_merge_if_pipeline_succeeds',
  onlyAllowMergeIfAllDiscussionsAreResolved: 'only_allow_merge_if_all_discussions_are_resolved',
};

const SEMVER_TAG = /^v(\d+)\.(\d+)\.(\d+)$/;
const semverParts = (tag) => {
  const m = SEMVER_TAG.exec(tag);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
// Numeric component order: v2.10.0 is above v2.9.0, which a string comparison gets backwards.
const compareSemver = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

const short = (sha) => (typeof sha === 'string' ? sha.slice(0, 8) : String(sha));

/**
 * The ONE reader of GET /pipelines/:id/test_report_summary, shared by release_plan's executed-tests step
 * (via facts.testCount) and pipeline_get's testSummary (MCPT-27). Returns { summary: { total, success,
 * failed, skipped, error } } or { reason } (a report that is absent, empty or without an integer total.count).
 * A 404 is "absent"; any other failure throws, and each caller degrades in its own way.
 * GitLab serves the counts under total.{count,success,failed,skipped,error}; a count it omits reads as 0.
 */
async function readTestReportSummary(client, projectId, pipelineId) {
  const reqPath = ctxLib.projectPath(projectId, `/pipelines/${pipelineId}/test_report_summary`);
  const res = await ctxLib.probeStatus(() => client.rest({ method: 'GET', path: reqPath }), 404, null);
  if (!res) return { reason: `pipeline #${pipelineId} has no test report (the host answers 404)` };
  const total = res.json && typeof res.json === 'object' ? res.json.total : null;
  const count = total && typeof total === 'object' ? total.count : undefined;
  if (!Number.isInteger(count) || count < 0) return { reason: `pipeline #${pipelineId}'s test report carries no integer total.count (got ${JSON.stringify(count)})` };
  // GitLab answers 0, never an error, when no report was uploaded: "no report" and "zero tests" look the same.
  if (count === 0) return { reason: `pipeline #${pipelineId} reports 0 tests (no JUnit report uploaded, or it expired)` };
  const n = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);
  return { summary: { total: count, success: n(total.success), failed: n(total.failed), skipped: n(total.skipped), error: n(total.error) } };
}

/**
 * Builds the memoized fact reader for one release_plan call. `vars` = { version, tag, branch, default }.
 */
function createFacts(client, projectId, vars) {
  const memo = new Map();
  const once = (key, fn) => {
    if (!memo.has(key)) memo.set(key, fn());
    return memo.get(key);
  };
  const path = (suffix) => ctxLib.projectPath(projectId, suffix);
  const getOrNull = async (reqPath, query) => {
    const res = await ctxLib.probeStatus(() => client.rest({ method: 'GET', path: reqPath, query }), 404, null);
    return res;
  };
  const list = (reqPath, query) => restPaginated(client, reqPath, query, LIST_OPTS);

  const facts = {
    vars,
    milestone: () =>
      once('milestone', async () => {
        const rows = await list(path('/milestones'), { title: vars.tag });
        return rows.find((m) => m.title === vars.tag) || null;
      }),
    milestoneItems: (milestone) =>
      once('milestoneItems', () => restPaginated(client, path(`/milestones/${milestone.id}/issues`), undefined, { perPage: 100, maxPages: 5 })),
    branch: () =>
      once('branch', async () => {
        const res = await getOrNull(path(`/repository/branches/${encodeURIComponent(vars.branch)}`));
        return res ? res.json : null;
      }),
    tag: () =>
      once('tag', async () => {
        const res = await getOrNull(path(`/repository/tags/${encodeURIComponent(vars.tag)}`));
        return res ? res.json : null;
      }),
    release: () =>
      once('release', async () => {
        const res = await getOrNull(path(`/releases/${encodeURIComponent(vars.tag)}`));
        return res ? res.json : null;
      }),
    project: () => once('project', async () => (await client.rest({ method: 'GET', path: path('') })).json || {}),
    // The ref a file read should use: the release branch while it exists, else the tag, else nothing to read.
    contentRef: () =>
      once('contentRef', async () => {
        if (await facts.branch()) return vars.branch;
        if (await facts.tag()) return vars.tag;
        return null;
      }),
    fileText: async (filePath, ref) => {
      const res = await getOrNull(path(`/repository/files/${encodeURIComponent(filePath)}/raw`), { ref });
      return res ? res.text || '' : null;
    },
    // The release MR once merged (target = the default branch): the proof the branch was cut and shipped even
    // when the host deleted the source branch on merge.
    releaseMrMerged: () =>
      once('releaseMrMerged', async () => {
        const merged = await facts.mergeRequests(vars.branch, 'merged');
        return merged.find((mr) => !mr.target_branch || mr.target_branch === vars.default) || null;
      }),
    mergeRequests: (sourceBranch, state) =>
      once(`mrs:${sourceBranch}:${state}`, () => list(path('/merge_requests'), { source_branch: sourceBranch, state, order_by: 'created_at', sort: 'desc' })),
    // Newest first. See the file header for why this is a union and why it is bound to the head commit.
    branchPipelines: (branchName) =>
      once(`pipelines:${branchName}`, async () => {
        const byRef = await list(path('/pipelines'), { ref: branchName, order_by: 'id', sort: 'desc' });
        const mrs = await list(path('/merge_requests'), { source_branch: branchName, state: 'all', order_by: 'created_at', sort: 'desc' });
        const viaMr = mrs.length > 0 ? await list(path(`/merge_requests/${mrs[0].iid}/pipelines`)) : [];
        const seen = new Set();
        const all = [];
        for (const p of byRef.concat(viaMr)) {
          if (seen.has(p.id)) continue;
          seen.add(p.id);
          all.push(p);
        }
        all.sort((a, b) => b.id - a.id);
        const head = branchName === vars.branch ? await facts.branch() : null;
        const headSha = head && head.commit ? head.commit.id : null;
        return headSha ? all.filter((p) => p.sha === headSha) : all;
      }),
    // Every tag of the project, any order; the caller picks by semver, never by the host's string order.
    tags: () => once('tags', () => restPaginated(client, path('/repository/tags'), { search: '^v' }, { perPage: 100, maxPages: 10 })),
    // The newest SUCCESSFUL pipelines listed with ref=<branch>. Listing by ref keeps working after the host deleted
    // the branch (verified live), which is what lets a release be compared against its predecessor's branch.
    successPipelinesByRef: (ref) =>
      once(`successPipelines:${ref}`, async () => {
        const rows = await list(path('/pipelines'), { ref, status: 'success', order_by: 'id', sort: 'desc' });
        return rows.slice().sort((a, b) => b.id - a.id);
      }),
    // total.count of one pipeline's test report: { count } or { reason } (a report that is absent, empty or without
    // an integer count). A 404 is "absent"; any other failure throws and degrades the step to manual.
    testCount: (pipelineId) =>
      once(`testCount:${pipelineId}`, async () => {
        const r = await readTestReportSummary(client, projectId, pipelineId);
        return r.reason ? { reason: r.reason } : { count: r.summary.total };
      }),
    // The probe's verdict artifact of one job, as text. A 404 (expired or never uploaded) is NOT swallowed: the caller
    // treats an unreadable verdict as a read failure, never as "no probe".
    jobArtifactText: (jobId, artifactPath) =>
      once(`artifact:${jobId}:${artifactPath}`, async () => {
        const res = await client.rest({ method: 'GET', path: path(`/jobs/${jobId}/artifacts/${artifactPath}`) });
        return typeof res.text === 'string' ? res.text : '';
      }),
    tagPipelines: () => once('tagPipelines', () => list(path('/pipelines'), { ref: vars.tag, order_by: 'id', sort: 'desc' })),
    jobs: (pipelineId) => once(`jobs:${pipelineId}`, () => restPaginated(client, path(`/pipelines/${pipelineId}/jobs`), undefined, { perPage: 100, maxPages: 5 })),
  };
  return facts;
}

// The verified-tree probe job (shipped as java-verified-tree-probe) and its plain-file verdict artifact.
const PROBE_JOB = /(^|-)verified-tree-probe$/;
const PROBE_ARTIFACT = 'verified-tree.env';

/**
 * Which pipeline's tests count for one side of executed-tests. A pipeline whose heavy jobs were short-circuited by a
 * verified-tree verdict uploads no JUnit reports, so its own count is a false low; the verdict names the evidence
 * pipeline that actually ran them. The decision is read from the probe's artifact only, never from job logs.
 * Returns { counted } (a pipeline id) or { manual } (a read failure: never a silent fall-back to the selected count).
 */
async function resolveCountedPipeline(facts, selected) {
  const jobs = await facts.jobs(selected.id);
  const probe = jobs.find((j) => typeof j.name === 'string' && PROBE_JOB.test(j.name));
  if (!probe) return { counted: selected.id };
  let text;
  try {
    text = await facts.jobArtifactText(probe.id, PROBE_ARTIFACT);
  } catch (e) {
    if (e instanceof GitlabRequestError || e instanceof GitlabVerificationError) {
      return { manual: `pipeline #${selected.id}: the verified-tree probe job "${probe.name}" (#${probe.id}) has no readable ${PROBE_ARTIFACT} (${e.message}); verify by hand` };
    }
    throw e;
  }
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(VERIFIED_TREE_[A-Z_]+)=(.*?)\s*$/.exec(line);
    if (m) env[m[1]] = m[2];
  }
  if (!env.VERIFIED_TREE_VERDICT) {
    return { manual: `pipeline #${selected.id}: ${PROBE_ARTIFACT} of probe job "${probe.name}" (#${probe.id}) carries no VERIFIED_TREE_VERDICT; verify by hand` };
  }
  if (env.VERIFIED_TREE_VERDICT !== 'verified') return { counted: selected.id };
  // A nonce other than the selected pipeline's id means the file is not this pipeline's verdict: its heavy jobs ran in full.
  if (env.VERIFIED_TREE_NONCE !== String(selected.id)) return { counted: selected.id };
  const evidence = env.VERIFIED_TREE_EVIDENCE_PIPELINE;
  if (!/^\d+$/.test(evidence || '')) {
    return { manual: `pipeline #${selected.id}: a verified verdict names evidence pipeline ${JSON.stringify(evidence === undefined ? null : evidence)}, which is not a numeric pipeline id; verify by hand` };
  }
  return { counted: Number(evidence) };
}

// ---------------------------------------------------------------------------------------------------------
// Built-in checkable steps. Each takes (facts, ctx) where ctx = { config (the releasePlan block), vars }.
// ---------------------------------------------------------------------------------------------------------

const BUILTIN_CHECKS = {
  async 'milestone-work-complete'(facts) {
    const m = await facts.milestone();
    if (!m) return { state: 'pending', evidence: `no milestone titled "${facts.vars.tag}" exists on the project` };
    const items = await facts.milestoneItems(m);
    const open = items.filter((it) => it.state === 'opened');
    if (open.length > 0) {
      return { state: 'pending', evidence: `milestone ${m.title} (${m.state}) has ${open.length} open item(s): ${open.map((it) => `#${it.iid}`).join(', ')}` };
    }
    return { state: 'done', evidence: `milestone ${m.title} (${m.state}) holds ${items.length} item(s), none open` };
  },

  async 'cut-branch'(facts) {
    const b = await facts.branch();
    if (b) return { state: 'done', evidence: `branch ${facts.vars.branch} exists at ${short(b.commit && b.commit.id)}` };
    if ((await facts.releaseMrMerged()) || (await facts.tag())) return { state: 'done', evidence: `branch ${facts.vars.branch} is gone, but its release MR is merged or tag ${facts.vars.tag} exists, so it was cut and shipped` };
    return { state: 'pending', evidence: `branch ${facts.vars.branch} does not exist` };
  },

  async 'docs-actualized'(facts) {
    const ref = await facts.contentRef();
    if (!ref) return { state: 'manual', evidence: `no ${facts.vars.branch} branch and no ${facts.vars.tag} tag to read the README from` };
    const text = await facts.fileText('README.md', ref);
    if (text === null) return { state: 'manual', evidence: `no README.md at the repository root on ${ref}` };
    const token = new RegExp(`(^|[^0-9.])${facts.vars.version.replace(/\./g, '\\.')}([^0-9.]|$)`);
    if (token.test(text)) return { state: 'done', evidence: `README.md on ${ref} mentions ${facts.vars.version} (a README that names it is evidence, not proof that every version-referencing document is actualized)` };
    return { state: 'manual', evidence: `README.md on ${ref} does not mention ${facts.vars.version}; confirm it (and every other version-referencing document) is actualized, or that this project keeps the version elsewhere` };
  },

  async 'merge-gate-settings'(facts, ctx) {
    const p = await facts.project();
    const live = {};
    for (const key of SETTINGS_KEYS) live[key] = p[SETTING_FIELD[key]];
    const expected = ctx.config.expectedSettings;
    const declared = expected ? Object.keys(expected).filter((k) => SETTINGS_KEYS.includes(k)) : [];
    if (declared.length === 0) {
      return { state: 'manual', evidence: `live settings: ${JSON.stringify(live)}; no "expectedSettings" declared in the project config, so compare them to project_params.md by hand` };
    }
    const drift = declared.filter((k) => live[k] !== expected[k]);
    if (drift.length > 0) {
      return { state: 'pending', evidence: `live settings drift from the declared ones: ${drift.map((k) => `${k} expected ${JSON.stringify(expected[k])}, host answers ${JSON.stringify(live[k])}`).join('; ')}` };
    }
    return { state: 'done', evidence: `${declared.length} declared setting(s) match the host: ${JSON.stringify(live)}` };
  },

  async 'expensive-tier'(facts) {
    const b = await facts.branch();
    if (!b) {
      if ((await facts.releaseMrMerged()) || (await facts.tag())) return { state: 'done', evidence: `branch ${facts.vars.branch} is gone after its release MR merged (or tag ${facts.vars.tag} exists); nothing further runs on it` };
      return { state: 'pending', evidence: `branch ${facts.vars.branch} does not exist, so it has no pipeline` };
    }
    const pipes = await facts.branchPipelines(facts.vars.branch);
    if (pipes.length === 0) return { state: 'pending', evidence: `no pipeline exists for head commit ${short(b.commit && b.commit.id)} of ${facts.vars.branch}; push or re-run the pipeline` };
    const p = pipes[0];
    const label = `pipeline #${p.id} (${p.source || 'unknown source'}) for ${short(p.sha)} is ${p.status}`;
    if (p.status === 'success') return { state: 'done', evidence: label };
    if (RUNNING.has(p.status)) return { state: 'pending', evidence: label, instruction: `The release branch pipeline is still running: wait for it with pipeline_wait on pipelineId ${p.id} (repeat the call until it returns a terminal status). The release MR does not open before it is green.` };
    if (AWAITING_ACTION.has(p.status)) return { state: 'pending', evidence: label, instruction: `Pipeline #${p.id} rests in "${p.status}": it needs a deliberate act (play its manual jobs with job_play), waiting will not move it.` };
    return { state: 'pending', evidence: label };
  },

  // The executed test count of the release branch pipeline against the previous release's. A green pipeline shows
  // the tests that ran passed, not that the tests which should have run did; this is the once-per-release look.
  async 'executed-tests'(facts) {
    const waits = 'it waits for expensive-tier';
    const b = await facts.branch();
    if (!b && !((await facts.releaseMrMerged()) || (await facts.tag()))) {
      return { state: 'pending', evidence: `branch ${facts.vars.branch} does not exist, so it has no pipeline; ${waits}` };
    }
    // Branch gone after its release MR merged: the same pipelines are still listed by ref, so read them as before.
    const pipes = await facts.branchPipelines(facts.vars.branch);
    if (pipes.length === 0) return { state: 'pending', evidence: `no pipeline exists for ${facts.vars.branch}; ${waits}` };
    const cur = pipes[0];
    if (cur.status !== 'success') return { state: 'pending', evidence: `pipeline #${cur.id} for ${short(cur.sha)} is ${cur.status}; ${waits}` };
    const notMeasurable = (why) => ({ state: 'not-applicable', evidence: `test count not measurable: ${why}` });

    // Per side: the pipeline actually counted (the selected one, or the verified-tree evidence pipeline that replaces it).
    const side = async (name, selected) => {
      const r = await resolveCountedPipeline(facts, selected);
      if (r.manual) return { manual: `${name} side: ${r.manual}` };
      const t = await facts.testCount(r.counted);
      const followed = r.counted !== selected.id;
      if (t.reason) {
        return { reason: `${name} side: ${followed ? `selected pipeline #${selected.id}, verified-tree evidence pipeline #${r.counted}: ` : ''}${t.reason}` };
      }
      return { count: t.count, counted: r.counted, followed, selected: selected.id };
    };
    const note = (x) => (x.followed ? ` (followed verified-tree evidence from #${x.selected} to #${x.counted})` : '');

    const mine = await side('release branch', cur);
    if (mine.manual) return { state: 'manual', evidence: mine.manual };
    if (mine.reason) return notMeasurable(mine.reason);

    const target = semverParts(facts.vars.tag);
    const previous = (await facts.tags())
      .map((t) => ({ name: t.name, parts: semverParts(t.name) }))
      .filter((t) => t.parts && compareSemver(t.parts, target) < 0)
      .sort((x, y) => compareSemver(y.parts, x.parts))[0];
    if (!previous) return notMeasurable(`baseline side: no vA.B.C tag below ${facts.vars.tag} exists, so there is no previous release`);

    const prevBranch = `chore/release-${previous.name}`;
    const basePipes = await facts.successPipelinesByRef(prevBranch);
    if (basePipes.length === 0) return notMeasurable(`baseline side: no successful pipeline is listed for ${prevBranch} (the branch of ${previous.name})`);
    const base = basePipes[0];
    const theirs = await side('baseline', base);
    if (theirs.manual) return { state: 'manual', evidence: theirs.manual };
    if (theirs.reason) return notMeasurable(theirs.reason);

    const counts =
      `${mine.count} test(s) in pipeline #${mine.counted} (${facts.vars.branch})${note(mine)} against ${theirs.count} in pipeline #${theirs.counted} (${prevBranch}, release ${previous.name})${note(theirs)}; ` +
      "counting basis: GitLab test_report_summary total.count, i.e. every JUnit test case uploaded by the pipeline's jobs (passed, failed, skipped and errored), not the sum of Maven's console `Tests run` lines";
    if (mine.count >= theirs.count) return { state: 'done', evidence: counts };
    return { state: 'manual', evidence: `fewer tests than the previous release: ${counts}` };
  },

  async 'adoption-notes'(facts, ctx) {
    const tpl = ctx.config.adoptionNotesPath;
    if (!tpl) return { state: 'manual', evidence: 'the project config declares no "adoptionNotesPath"; decide whether this project keeps an adoption-notes channel (if not, record this step under "notApplicable")' };
    const ref = await facts.contentRef();
    const file = expand(tpl, facts.vars);
    if (!ref) return { state: 'manual', evidence: `no ${facts.vars.branch} branch and no ${facts.vars.tag} tag to look for ${file} on` };
    const text = await facts.fileText(file, ref);
    if (text !== null) {
      return {
        state: 'manual',
        evidence: `${file} exists on ${ref} (${text.length} characters); existence does not show every recorded entry made it in`,
        instruction: `Run tooling/milestone-reconcile-adoption.sh against milestone ${facts.vars.tag}: this step is not done while its undercount check blocks, unless every entry it reports missing is explicitly justified (several entries consolidated into one section is the ordinary cause). Then confirm this step with confirmed.`,
      };
    }
    return { state: 'manual', evidence: `${file} is absent on ${ref}: either no Task recorded an adoption entry (the normal case) or it is not assembled yet; milestone-reconcile-adoption.sh tells which` };
  },

  async 'release-mr-merged'(facts) {
    const merged = await facts.releaseMrMerged();
    if (merged) return { state: 'done', evidence: `!${merged.iid} (${facts.vars.branch} -> ${merged.target_branch || facts.vars.default}) is merged` };
    const opened = await facts.mergeRequests(facts.vars.branch, 'opened');
    if (opened.length > 0) {
      const mr = opened[0];
      return { state: 'pending', evidence: `!${mr.iid} is open${mr.draft ? ' (Draft)' : ''}`, instruction: `The release MR !${mr.iid} is open: repeat-call mr_merge until it merges (it un-drafts it itself and waits on a running pipeline).` };
    }
    return { state: 'pending', evidence: `no merge request from ${facts.vars.branch} exists` };
  },

  async 'milestone-reconciled'(facts) {
    const m = await facts.milestone();
    if (!m) return { state: 'pending', evidence: `no milestone titled "${facts.vars.tag}" exists on the project` };
    if (m.state === 'closed') return { state: 'done', evidence: `milestone ${m.title} is closed (the reconcile script's lists cannot be read from the host, so run it and confirm it was clean)` };
    return { state: 'pending', evidence: `milestone ${m.title} is ${m.state}` };
  },

  async 'tag-and-release'(facts) {
    const tag = await facts.tag();
    const release = await facts.release();
    if (!tag && !release) return { state: 'pending', evidence: `neither tag ${facts.vars.tag} nor a Release for it exists` };
    if (tag && !release) {
      return {
        state: 'pending',
        evidence: `tag ${facts.vars.tag} exists but no Release object does`,
        instruction: `Tag ${facts.vars.tag} already exists without a Release. Attach one with release_create (attachToExistingTag: true) and the reviewed notes, and check by hand that the publish target was not seeded from the tag message: the tag pipeline already ran with no Release to read.`,
      };
    }
    const annotated = tag && typeof tag.message === 'string' && tag.message.trim() !== '';
    if (tag && !annotated) {
      return { state: 'pending', evidence: `tag ${facts.vars.tag} is lightweight (no message) although its Release exists`, instruction: 'A lightweight tag cannot be annotated in place and a published tag is never moved: put this to the user.' };
    }
    const len = typeof release.description === 'string' ? release.description.length : 0;
    return { state: 'done', evidence: `annotated tag ${facts.vars.tag} and its Release exist (notes: ${len} characters)` };
  },

  async publish(facts) {
    const pipes = await facts.tagPipelines();
    if (pipes.length === 0) return { state: 'pending', evidence: `no pipeline exists for ref ${facts.vars.tag} yet` };
    const p = pipes[0];
    const label = `pipeline #${p.id} on ${facts.vars.tag} is ${p.status}`;
    if (p.status === 'success') return { state: 'done', evidence: label };
    if (RUNNING.has(p.status)) return { state: 'pending', evidence: label, instruction: `The ${facts.vars.tag} pipeline is still running: wait with pipeline_wait on pipelineId ${p.id}.` };
    return { state: 'pending', evidence: label };
  },
};

// ---------------------------------------------------------------------------------------------------------
// Project-declared check kinds (an added step's "check").
// ---------------------------------------------------------------------------------------------------------

const CUSTOM_CHECKS = {
  async 'pipeline-job'(facts, check) {
    const ref = check.ref ? expand(check.ref, facts.vars) : facts.vars.branch;
    const pipes = ref === facts.vars.branch ? await facts.branchPipelines(ref) : await list404(facts, ref);
    if (pipes.length === 0) return { state: 'pending', evidence: `no pipeline found for ${ref}` };
    // Newest pipeline that actually contains the job: a job that runs only on MR pipelines is absent from a
    // branch pipeline, which is not the same fact as the job having failed.
    for (const p of pipes) {
      const jobs = await facts.jobs(p.id);
      const job = jobs.find((j) => j.name === check.job);
      if (!job) continue;
      const label = `job "${check.job}" in pipeline #${p.id} (${p.source || 'unknown source'}) is ${job.status}`;
      return job.status === 'success' ? { state: 'done', evidence: label } : { state: 'pending', evidence: label };
    }
    return { state: 'pending', evidence: `job "${check.job}" is absent from the ${pipes.length} newest pipeline(s) of ${ref}` };
  },

  async 'mr-merged'(facts, check) {
    const source = expand(check.sourceBranch, facts.vars);
    const merged = await facts.mergeRequests(source, 'merged');
    if (merged.length > 0) return { state: 'done', evidence: `!${merged[0].iid} (${source} -> ${merged[0].target_branch}) is merged` };
    const opened = await facts.mergeRequests(source, 'opened');
    if (opened.length > 0) return { state: 'pending', evidence: `!${opened[0].iid} (${source}) is open, not merged` };
    return { state: 'pending', evidence: `no merge request from ${source} exists` };
  },
};

// Pipelines of an arbitrary ref (a tag, say), newest first.
async function list404(facts, ref) {
  if (ref === facts.vars.tag) return facts.tagPipelines();
  return facts.branchPipelines(ref);
}

/**
 * Evaluates one step. Returns { state, evidence, instruction? }; a GitlabRequestError while checking degrades
 * the step to "manual" (see the file header). Manual-kind steps never reach here.
 */
async function evaluateStep(step, facts, ctx) {
  try {
    if (step.custom) return await CUSTOM_CHECKS[step.check.kind](facts, step.check);
    return await BUILTIN_CHECKS[step.id](facts, ctx);
  } catch (e) {
    if (e instanceof GitlabRequestError || e instanceof GitlabVerificationError) {
      return { state: 'manual', evidence: `could not be checked (${e.message}); verify by hand` };
    }
    throw e;
  }
}

const VERSION_PATTERN = /^v?(\d+\.\d+\.\d+)$/;

/**
 * The whole plan for one version: resolves the project's step list, evaluates every applicable step against
 * the host, applies the caller's `confirmed` manual steps, and names the next action.
 * Throws a plain Error on an invalid `version` (the tool turns that into a refusal).
 *   opts = { client, projectId, version, defaultBranch, releasePlan (the config block or undefined),
 *            confirmed (ids the caller says it has done), explain (ids whose instruction to include) }
 */
async function buildPlan(opts) {
  const m = VERSION_PATTERN.exec(String(opts.version || '').trim());
  if (!m) throw new Error(`release_plan requires "version" as X.Y.Z or vX.Y.Z, got ${JSON.stringify(opts.version)}`);
  const vars = { version: m[1], tag: `v${m[1]}`, branch: `chore/release-v${m[1]}`, default: opts.defaultBranch };
  const config = opts.releasePlan && typeof opts.releasePlan === 'object' ? opts.releasePlan : {};
  // The whole built-in list is resolved first so a move/after/before naming ui-board-reviewed stays valid in every project (MCP-PLAN-24);
  // the step is then dropped where stack/ui is not selected (MCP-PLAN-21). An unreadable source refuses, never drops (MCP-PLAN-22).
  let uiSelected;
  try {
    uiSelected = await isSelectedStrict(opts.client, opts.projectId, opts.defaultBranch);
  } catch (e) {
    throw new Error(`release_plan could not read the layer selection of .claude/instructions.yml at ${opts.defaultBranch} (${e && e.message ? e.message : e}); refusing rather than leaving out or adding the ui-board-reviewed step`);
  }
  const steps = resolvePlan(config).filter((s) => uiSelected || s.id !== 'ui-board-reviewed');
  const confirmed = Array.isArray(opts.confirmed) ? opts.confirmed : [];
  const explain = Array.isArray(opts.explain) ? opts.explain : [];
  const unknown = confirmed.concat(explain).filter((id) => !steps.some((s) => s.id === id));
  if (unknown.length > 0) throw new Error(`release_plan names unknown step id(s) ${unknown.map((u) => JSON.stringify(u)).join(', ')} (this project's steps: ${steps.map((s) => s.id).join(', ')})`);

  const facts = createFacts(opts.client, opts.projectId, vars);
  const notApplicable = config.notApplicable || {};
  const ctx = { config, vars };
  const rows = [];
  for (const step of steps) {
    const row = { id: step.id, title: expand(step.title, vars), instruction: expand(step.instruction, vars) };
    if (isStepNotApplicable(config, step.id)) {
      rows.push(Object.assign(row, { state: 'not-applicable', evidence: `recorded as not applicable by this project: ${notApplicable[step.id]}` }));
      continue;
    }
    if (step.kind === 'manual') {
      rows.push(Object.assign(row, { state: 'manual', evidence: 'cannot be checked by the tool; do it, then confirm it with `confirmed`' }));
      continue;
    }
    const r = await evaluateStep(step, facts, ctx);
    if (r.instruction) row.instruction = r.instruction;
    rows.push(Object.assign(row, { state: r.state, evidence: r.evidence }));
  }

  // The caller's own word for a manual step is the ONLY thing that moves it to done. There is deliberately no
  // implication from other steps: the host orders nothing here (a release MR merges on a green pipeline, a tag is
  // created without checking any of the list), so a "later step is done" fact says nothing about an earlier one.
  const ignored = [];
  for (const id of confirmed) {
    const row = rows.find((r) => r.id === id);
    if (row.state === 'manual') {
      row.state = 'done';
      row.evidence = `confirmed by the caller on this call (${row.evidence})`;
    } else {
      ignored.push({ id, state: row.state, reason: 'only a manual step can be confirmed; the plan reports this one from the host / the project config' });
    }
  }

  const outstanding = rows.find((r) => r.state === 'pending' || r.state === 'manual');
  const counts = { done: 0, pending: 0, manual: 0, 'not-applicable': 0 };
  rows.forEach((r) => {
    counts[r.state] += 1;
  });
  const result = {
    version: vars.version,
    tag: vars.tag,
    releaseBranch: vars.branch,
    defaultBranch: vars.default,
    summary: counts,
    steps: rows.map((r, i) => {
      const out = { order: i + 1, id: r.id, state: r.state, title: r.title, evidence: r.evidence };
      if (explain.includes(r.id)) out.instruction = r.instruction;
      return out;
    }),
    next: null,
    nextAction: `Release ${vars.tag} is complete: every step is done or recorded as not applicable.`,
  };
  if (outstanding) {
    const suffix = outstanding.state === 'manual' ? ' This step cannot be verified by the tool: once it is done, call release_plan again with confirmed including this step id.' : '';
    result.next = { id: outstanding.id, state: outstanding.state, title: outstanding.title, evidence: outstanding.evidence, instruction: outstanding.instruction };
    result.nextAction = `Step ${rows.indexOf(outstanding) + 1} "${outstanding.id}": ${outstanding.instruction}${suffix}`;
  }
  if (ignored.length > 0) result.ignoredConfirmations = ignored;
  return result;
}

module.exports = { readTestReportSummary, createFacts, evaluateStep, buildPlan, BUILTIN_CHECKS };

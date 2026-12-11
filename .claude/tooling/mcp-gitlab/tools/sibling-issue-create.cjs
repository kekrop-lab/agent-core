// VENDORED from agent-core@v2.54.0 — do not edit here; open a task in agent-core
/*
 * tools/sibling-issue-create.cjs — `sibling_issue_create` (#322). The one
 * cross-project WRITE workflow.md §7 grants the Architect: creating a NEW
 * Issue in a DIFFERENT project's tracker, with labels set only at creation
 * and limited to `kind::`, `repo::*` and the target graph's own entry
 * state — parent, milestone and any `module::*` there, plus every
 * transition OUT of that entry state, stay that project's own Architect's
 * call, never this tool's.
 *
 * ENTRY STATE (#419, parent Issue #408): this tool creates only Issues (see
 * "ISSUE ONLY" below), so exactly one entry-state value is ever involved —
 * but it is read LIVE from `policy.ISSUE_GRAPH.entryStates[0]`, never
 * hardcoded as the literal string `"issue::backlog"`, so the two stay in
 * step if that graph ever changes. Setting it here is not this project
 * usurping the receiving Architect's own call: `core/workflow.md` §2 names
 * `issue::backlog` the sole entry state for ANY Issue on ANY project running
 * this same methodology — a constant, not a judgment call — and it is the
 * only value that keeps §2's own "exactly one `issue::*` label, never zero"
 * invariant true the instant the item lands. Before this, an item created by
 * this tool carried NO `issue::*` label at all, a state §2 declares
 * impossible, with nothing to notice or sweep it. Everything that remains a
 * genuine judgment call — parent, milestone, `module::*`, and every
 * transition OUT of `issue::backlog` — is still made by the receiving
 * project's own Architect, at intake, exactly as before.
 *
 * ROLE ENFORCEMENT — WHAT ACTUALLY RUNS, CORRECTED AGAIN (#334, the systemic
 * fix landing): `server.cjs`'s `handleToolsCall` now calls `policy.cjs`'s
 * `checkToolPermission`, keyed on `MCP_GITLAB_ROLE`, BEFORE any tool's own
 * handler runs — the general gate this module's own prior header paragraph
 * (written for #322 rework round 1) said did not exist yet. This tool's name
 * IS listed in `ARCHITECT_ONLY_TOOLS` and appears in NO role's own
 * `ROLE_TOOL_MATRIX` entry and NOT in `READ_TOOLS`, so the systemic gate now
 * refuses every non-Architect role before this handler is ever reached, the
 * same as it does for `mr_merge`/`status_transition`/every other
 * Architect-only tool. `checkCallerRole()` below — this module's own
 * in-handler defense-in-depth, added on #322 rework round 1 BEFORE #334
 * existed — is REDUNDANT now, not a competing mechanism: the systemic gate
 * is the real fix and runs first, ahead of this handler ever starting; this
 * check simply never fires for a role the systemic gate would not already
 * have refused. Left in place deliberately, as harmless depth for the one
 * tool in this family that mutates a THIRD-PARTY project's tracker — the
 * Reviewer's own advice on #334: do NOT copy this pattern into any other
 * tool as a stand-in for the systemic fix, since N hand-rolled per-tool
 * checks would drift from `policy.cjs` independently of each other and
 * reproduce the exact false comfort this whole gap was about. The
 * Architect's OWN PAT is what `context.cjs`'s `getClient()` already reads
 * (the session's `MCP_GITLAB_ROLE` is "architect" here, same as for every
 * other tool this session calls) — no dedicated cross-project token, no
 * second credential family.
 *
 * WHY THE TARGET IS A FULL PATH, NEVER A NUMERIC ID OR A URL: a full path
 * ("group/subgroup/project") is what an Architect actually has in hand —
 * the same string this project's own `repo::*` labels and `project_params.md`
 * already use to name a sibling — and GitLab's own REST `GET /projects/:id`
 * accepts a URL-ENCODED full path in place of the numeric id, one lookup,
 * no URL parsing.
 *
 * HOW THIS TOOL PROVES THE TARGET EXISTS AND IS REACHABLE, BEFORE CREATING
 * ANYTHING (a decision this Task's own dispatch left to the implementer):
 * a single `GET /projects/<url-encoded targetPath>` resolves the numeric id,
 * the canonical `path_with_namespace` (used for every GraphQL call below,
 * rather than trusting the caller's own string to already be canonical) AND
 * — #360 — the `default_branch`, needed to read the target's own committed
 * `.mcp.json` off that branch below, at no extra round trip, in one round
 * trip total, before any mutation. A 404 here is refused honestly as "not
 * found, or not reachable with this PAT" — GitLab itself answers a
 * nonexistent project and one this token cannot even READ with the
 * identical 404, never distinguishing the two to an unauthorized caller, so
 * this tool does not pretend to know which one it is either.
 *
 * WHAT HAPPENS WHEN THE TARGET IS READABLE BUT NOT WRITABLE (the second
 * half of that same implementer decision): GitLab's Owner-of-the-group PAT
 * this tool runs under can read every project in the group by construction
 * (this Task's own Scope, decision 2), so a write refusal here is expected
 * to be rare, not the common case — but a project OUTSIDE the group, or a
 * permission narrower than "reachable at all", is a real shape a caller can
 * hit. `resolveTargetProject`'s 404 handling above already covers "cannot
 * even read it"; a project this PAT CAN read but genuinely cannot WRITE to
 * only surfaces once the create mutation itself is attempted, so
 * `createSiblingIssue` below catches exactly that (a bare 403, or a GraphQL
 * top-level error whose text names a permission problem — GitLab returns
 * mutation-level permission failures as top-level `errors[]` with HTTP 200,
 * never a REST-shaped 403, so both shapes are checked) and rewrites it into
 * a refusal that NAMES the cause ("can read, cannot write") instead of
 * surfacing GitLab's own opaque error text raw.
 *
 * "DOES THE TARGET VENDOR agent-core?" — answered from the tracker alone,
 * never by reading the sibling's own WORKING TREE (a checkout on this
 * machine may not even exist — §7 grants no such access; `.mcp.json` is
 * read differently, over the ordinary GitLab API, see below). It is
 * answered in two parts now, not one:
 *   1. LABEL VOCABULARY: every mandatory `kind::*` name (`policy.KIND_VALUES`,
 *      the same portable set this project's own `work_item_create` already
 *      checks the CALLER's `kind` argument against) must already exist on
 *      the target — `resolveTargetVocabulary` below.
 *   2. `repo::*` RESOLUTION (#360, replacing the original #322 design,
 *      which never worked — not one successful call since it landed):
 *      NEVER inferred by counting the target's own `repo::*` labels. A
 *      `repo::*` label is GROUP-level by construction (`workflow.md` §2;
 *      `provision-tracker.sh`'s "WHAT IS DELIBERATELY NOT PROVISIONED"
 *      block), so `GET /projects/:id/labels` (whose
 *      `include_ancestor_groups` defaults to true) returns EVERY `repo::*`
 *      in the group on EVERY project in it, never just the target's own —
 *      a count-based "exactly one" check refuses every call, 100% of the
 *      time. Instead this tool reads the target's own DECLARATION: its
 *      committed `.mcp.json` (tracked in git, read here over the ordinary
 *      GitLab API — an API read `workflow.md` §7 permits, never a
 *      working-tree read, and NOT "simply unreachable from here" as an
 *      earlier version of this header once claimed), specifically the
 *      `MCP_GITLAB_REPO_LABEL` value every `mcpServers.*.env` block carries
 *      (`bootstrap.sh --mcp-repo-label`). Every entry that declares the key
 *      must agree, or this refuses rather than picking one. The existence
 *      check against the target's own label set is KEPT, but demoted to
 *      VALIDATION (catching a renamed or stale label), never the discovery
 *      mechanism itself. See `resolveTargetProject`, `fetchTargetMcpJson`
 *      and `resolveDeclaredRepoLabel` below for the actual mechanics. (Nor
 *      does `repo::*` use the target's own full project path, as that same
 *      earlier header version also claimed — the project that hosts the
 *      instructions has a full path of its own, and its `repo::*` label is
 *      the unrelated, shorter `repo::agent-core`.)
 *
 * ENGLISH BODY, NO LANGUAGE BLOCK: this tool always renders with
 * `summaryLanguage: 'en'` and `summary === english` — the one shape
 * `policy.renderDescription` accepts with no `**XX:**`/`---` header at all
 * (see that function's own header) — because this project cannot know the
 * target's own `communication_language`; the receiving project's own
 * Architect adds its own language block when it takes the Issue into work
 * (that hand-off is a DIFFERENT Task's own scope, not this tool's).
 * `dependsOn` is always the explicit empty list: a freshly filed sibling
 * Issue depends on nothing yet — this tool never invents a dependency, and
 * the fenced `kekrop-depends-on/1` block `renderDescription` still appends
 * is exactly the same "[] means none, written explicitly" convention every
 * other item this family creates already carries.
 *
 * ISSUE ONLY: the work-item type is resolved by NAME ("Issue") from the
 * target's own `workItemTypes`, never accepted as a caller argument and
 * never the shared `wi.fetchWorkItemTypeIds` helper (which additionally
 * requires a "Task" type id to exist on the SAME project — a real
 * requirement for this project's own `work_item_create`, but an unrelated
 * and unnecessary one for a tool that only ever creates an Issue). A parent
 * is never offered as an argument either — filing a Task-shaped, parented,
 * statused item into a sibling tracker is structurally impossible through
 * this tool, not merely prohibited by instruction text.
 *
 * NO OTHER CROSS-PROJECT OPERATION IS ADDED HERE OR ANYWHERE ELSE BY THIS
 * TASK. This is the one write; reading it back, commenting on it, changing
 * its labels later, or closing it are all still absent from this whole
 * tool family, on purpose (#322's own Scope, item 9) — this module makes a
 * handful of REST reads (project existence/default_branch, labels, and —
 * #360 — the target's own committed `.mcp.json`) and one GraphQL mutation
 * (create) plus the one REST PATCH every create-then-label flow in this
 * family already uses (`wi.patchIssue`, reused as-is — it takes a
 * `projectId` as a plain argument, not from session context, so it already
 * works cross-project with no change of its own).
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const labelsLib = require('../labels.cjs');
const requirementsField = require('./lib/requirements-field.cjs');
const { GitlabRequestError } = require('../gitlab.cjs');

// The one entry-state label this tool ever sets, read LIVE from
// `policy.ISSUE_GRAPH` rather than hardcoded — see file header, "ENTRY
// STATE" (#419). This tool creates only Issues, so exactly one entry-state
// value is ever involved, but taking it from index 0 of the graph's own
// `entryStates` (never a literal `'issue::backlog'` string) is what keeps
// this in step should that graph ever change.
const ENTRY_STATE_LABEL = policy.ISSUE_GRAPH.entryStates[0];

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

/**
 * Defense-in-depth for THIS tool alone (file header). REDUNDANT-BUT-HARMLESS
 * as of #334: `server.cjs`'s own systemic gate (`checkToolPermission`, called
 * from `handleToolsCall` before ANY tool's handler runs) already refuses
 * every non-Architect role for this Architect-only tool, so this check now
 * never actually fires on a call the systemic gate would not already have
 * stopped. Left in place rather than deleted: it protects this one
 * cross-project-write tool even in a future world where the systemic gate
 * regresses, and removing it buys nothing. Reads the acting role the SAME
 * way the rest of this server does — `MCP_GITLAB_ROLE`, the env var
 * `context.cjs`'s own `resolveContext()` reads for every other tool —
 * rather than `resolveContext()`/`getClient()` itself, which THROWS on a
 * missing/invalid role (a deployment-misconfiguration shape, per
 * `context.cjs`'s own header) instead of returning the refusal-shaped
 * `{ok:false, rule, reason}` this check needs to hand back to
 * `ctxLib.refusedResult`. Never grants anything `FULL_ACCESS_ROLES`/
 * `checkToolPermission` do not already grant the Architect — this only
 * narrows every OTHER role out, same as the systemic gate now already does.
 */
function checkCallerRole() {
  const role = process.env.MCP_GITLAB_ROLE;
  if (role !== 'architect') {
    return refuse(
      'sibling-issue-create-architect-only',
      `sibling_issue_create is Architect-only — refused for role ${JSON.stringify(role || null)}. This is an ` +
        'in-handler defense-in-depth check for this one cross-project-write tool, redundant with (but never a ' +
        'substitute for) the systemic server-side permission gate every Architect-only tool now goes through.',
      { role: role || null },
    );
  }
  return ok('sibling-issue-create-architect-only');
}

// Scoped to "Issue" alone — see file header for why this is NOT
// `wi.fetchWorkItemTypeIds` (that helper also requires a "Task" type id on
// the same project, an unrelated requirement this Issue-only tool must not
// inherit). No process-lifetime cache: this tool is a rare, one-off,
// cross-project call, never a hot path worth memoizing across an unbounded
// set of target projects the way the local project's own type ids are.
const ISSUE_TYPE_ID_QUERY = `
query SiblingIssueTypeId($fullPath: ID!) {
  project(fullPath: $fullPath) {
    workItemTypes {
      nodes { id name }
    }
  }
}`;

/** Resolves the target project's numeric id and canonical full path from a caller-given path, in ONE round trip — see file header for the existence/reachability reasoning. */
async function resolveTargetProject(client, targetPath) {
  let json;
  try {
    const res = await client.rest({ method: 'GET', path: `/projects/${encodeURIComponent(targetPath)}` });
    json = res.json;
  } catch (e) {
    if (e instanceof GitlabRequestError && e.statusCode === 404) {
      return refuse(
        'target-project',
        `target project "${targetPath}" was not found — or exists but is not reachable with the Architect's own ` +
          'PAT (GitLab answers a nonexistent project and one this token cannot read with the identical 404, never ' +
          'distinguishing the two to an unauthorized caller)',
        { targetPath },
      );
    }
    throw e;
  }
  const projectId = json && json.id;
  const fullPath = json && json.path_with_namespace;
  const defaultBranch = json && json.default_branch;
  if (!Number.isInteger(projectId) || typeof fullPath !== 'string' || fullPath.trim() === '') {
    return refuse(
      'target-project',
      `GitLab returned no usable "id"/"path_with_namespace" for "${targetPath}" — unexpected response shape`,
      { targetPath },
    );
  }
  if (typeof defaultBranch !== 'string' || defaultBranch.trim() === '') {
    return refuse(
      'target-project',
      `target project "${targetPath}" reports no usable "default_branch" (an empty repository has none) — ` +
        'cannot read its committed ".mcp.json" without one',
      { targetPath },
    );
  }
  return ok('target-project', { projectId, fullPath, defaultBranch });
}

/** Answers "does the target vendor agent-core?" from its own mandatory kind::* label vocabulary (file header, part 1). repo::* resolution is a SEPARATE step below (part 2) — never derived from this same label listing. */
async function resolveTargetVocabulary(client, projectId, targetPath, kind) {
  const existing = await labelsLib.fetchExistingLabelNames(client, projectId);

  const missingKind = policy.KIND_VALUES.map((k) => `kind::${k}`).filter((name) => !existing.has(name));
  if (missingKind.length > 0) {
    return refuse(
      'target-vendors-agent-core',
      `target project "${targetPath}" does not appear to vendor agent-core — missing its mandatory kind::* ` +
        `labels: ${missingKind.join(', ')}`,
      { targetPath, missingKind },
    );
  }

  // A layer kind (VEN-KIND-10) is not part of the mandatory vocabulary a target is recognised by, and this
  // tool never creates a label in the target: the target must already carry `kind::<name>`.
  if (!policy.KIND_VALUES.includes(kind) && !existing.has(`kind::${kind}`)) {
    return refuse(
      'target-kind-label',
      `target project "${targetPath}" carries no label "kind::${kind}" and this tool never creates a label in ` +
        'another project; the target must provision it first (it selects the layer that declares the kind)',
      { targetPath, missingLabel: `kind::${kind}` },
    );
  }

  return ok('target-vocabulary', { existingLabels: existing });
}

const MCP_JSON_PATH = '.mcp.json';
const REPO_LABEL_ENV_KEY = 'MCP_GITLAB_REPO_LABEL';

/**
 * Reads the target's own committed `.mcp.json` off its default branch, over
 * the ordinary GitLab API (file header, part 2) — never the sibling's own
 * working tree, which may not even exist on this machine. A 404 here means
 * the target carries no such file at the root of that branch; anything else
 * that is not usable JSON with an `mcpServers` object is refused as
 * malformed, before this tool ever tries to read a value out of it.
 */
async function fetchTargetMcpJson(client, projectId, defaultBranch, targetPath) {
  let res;
  try {
    res = await client.rest({
      method: 'GET',
      path: `/projects/${projectId}/repository/files/${encodeURIComponent(MCP_JSON_PATH)}/raw`,
      query: { ref: defaultBranch },
    });
  } catch (e) {
    if (e instanceof GitlabRequestError && e.statusCode === 404) {
      return refuse(
        'target-mcp-json-missing',
        `target project "${targetPath}" carries no "${MCP_JSON_PATH}" at the root of its default branch ` +
          `(${defaultBranch}) — it must declare its own ${REPO_LABEL_ENV_KEY} there (bootstrap.sh ` +
          '--mcp-repo-label) before sibling_issue_create can resolve which repo::* label to set',
        { targetPath, defaultBranch },
      );
    }
    throw e;
  }
  if (!res.json || typeof res.json !== 'object' || Array.isArray(res.json) || typeof res.json.mcpServers !== 'object' || res.json.mcpServers === null) {
    return refuse(
      'target-mcp-json-malformed',
      `target project "${targetPath}"'s "${MCP_JSON_PATH}" is not valid JSON, or carries no "mcpServers" object`,
      { targetPath },
    );
  }
  return ok('target-mcp-json', { mcpJson: res.json });
}

/**
 * Resolves the single repo::* label the target itself declares, from every
 * `mcpServers.*.env` entry that carries `MCP_GITLAB_REPO_LABEL` (file
 * header, part 2, requirements 1-4 of #360's own dispatch) — never a count
 * over the target's own label listing. Refuses when: no entry declares the
 * key at all; entries that do declare it disagree; or the agreed value does
 * not look like a `repo::*` name. Does NOT check the value against the
 * target's own label set — that is a SEPARATE validation step the caller
 * performs afterward (requirement 3: existence-check kept, but as
 * validation, never discovery).
 */
function resolveDeclaredRepoLabel(mcpJson, targetPath) {
  const servers = mcpJson.mcpServers || {};
  const declared = [];
  for (const serverSpec of Object.values(servers)) {
    const env = serverSpec && typeof serverSpec === 'object' ? serverSpec.env : null;
    const value = env && typeof env === 'object' ? env[REPO_LABEL_ENV_KEY] : undefined;
    if (typeof value === 'string' && value.trim() !== '') {
      declared.push(value.trim());
    }
  }

  if (declared.length === 0) {
    return refuse(
      'target-repo-label-undeclared',
      `target project "${targetPath}"'s "${MCP_JSON_PATH}" declares ${REPO_LABEL_ENV_KEY} in no ` +
        '"mcpServers.*.env" entry — run "bootstrap.sh --mcp-repo-label repo::<name>" there',
      { targetPath },
    );
  }

  const distinct = Array.from(new Set(declared));
  if (distinct.length > 1) {
    return refuse(
      'target-repo-label-mismatch',
      `target project "${targetPath}"'s "${MCP_JSON_PATH}" declares disagreeing ${REPO_LABEL_ENV_KEY} values ` +
        `across its "mcpServers.*.env" entries: ${distinct.join(', ')} — fix it there before this tool can ` +
        'pick one',
      { targetPath, values: distinct },
    );
  }

  const [repoLabel] = distinct;
  if (!wi.REPO_LABEL_RE.test(repoLabel)) {
    return refuse(
      'target-repo-label-invalid',
      `target project "${targetPath}"'s declared ${REPO_LABEL_ENV_KEY} value "${repoLabel}" is not a "repo::" ` +
        'name',
      { targetPath, repoLabel },
    );
  }

  return ok('target-repo-label-declared', { repoLabel });
}

/** Resolves the target's own "Issue" work-item type id by name — never "Task", never a caller argument (file header). */
async function resolveIssueTypeId(client, fullPath, targetPath) {
  const res = await client.graphql({ query: ISSUE_TYPE_ID_QUERY, variables: { fullPath } });
  const nodes = (res.data && res.data.project && res.data.project.workItemTypes && res.data.project.workItemTypes.nodes) || [];
  const issueType = nodes.find((n) => n && n.name === 'Issue');
  if (!issueType || typeof issueType.id !== 'string' || issueType.id.trim() === '') {
    return refuse(
      'target-issue-type',
      `target project "${targetPath}" reports no "Issue" work-item type — cannot create one there`,
      { targetPath },
    );
  }
  return ok('target-issue-type', { typeId: issueType.id });
}

// Recognizes a GitLab-reported write-permission failure by TEXT, since a
// mutation-level permission refusal comes back as a top-level GraphQL
// `errors[]` entry with HTTP 200 (never a REST-shaped 403) — see file
// header. Deliberately loose (case-insensitive substring), the same
// tolerance labels.cjs's own LABEL_NAME_TAKEN_RE already uses for a
// different GitLab-reported condition it cannot match on status code alone.
const WRITE_PERMISSION_DENIED_RE = /permission|not authorized|access denied/i;

module.exports = {
  name: 'sibling_issue_create',
  description:
    'Architect-only: creates a NEW Issue in a DIFFERENT project\'s tracker — the first of the two cross-project ' +
    'exceptions (the second is the opt-in group_variable_* tools, ancestor groups only). Target named by full path (e.g. "group/subgroup/project"); "kind" is a required ' +
    'argument from the portable set; repo::* is read from the target project\'s own committed ".mcp.json" ' +
    'declaration (MCP_GITLAB_REPO_LABEL), never inferred from its label listing and never supplied as an ' +
    'argument (refused on no declaration, disagreeing declarations, or a value absent from the target\'s own ' +
    'labels); the created Issue also carries its type\'s own entry state (read live from the target graph, ' +
    'never a literal), the one label this tool sets that is NOT one of kind::/repo::; the body is always ' +
    'English with no language block. Returns the new Issue\'s iid and web URL.',
  inputSchema: {
    type: 'object',
    properties: {
      targetPath: {
        type: 'string',
        description: 'Full path of the target project, e.g. "kekrop-lab/dashboards/dashboard" — never a numeric id or a URL.',
      },
      kind: { type: 'string', description: policy.kindParamDescription() },
      title: { type: 'string' },
      english: {
        type: 'string',
        description:
          'The English body. Rendered with no language block and an explicit empty depends-on list — a ' +
          'freshly filed sibling Issue depends on nothing yet.',
      },
      requirements: requirementsField.INPUT_SCHEMA,
    },
    required: ['targetPath', 'kind', 'title', 'english'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    // Defense-in-depth, ahead of every other check and before any network
    // call (file header + checkCallerRole's own doc comment) — the one gate
    // that actually runs on the live server for this specific tool today.
    const roleCheck = checkCallerRole();
    if (!roleCheck.ok) return ctxLib.refusedResult(roleCheck.reason, roleCheck);

    if (typeof a.targetPath !== 'string' || a.targetPath.trim() === '') {
      return ctxLib.refusedResult('sibling_issue_create requires a non-empty "targetPath" (the target project\'s full path)');
    }

    const kindCheck = policy.validateKind(a.kind);
    if (!kindCheck.ok) return ctxLib.refusedResult(kindCheck.reason, kindCheck);

    if (typeof a.title !== 'string' || a.title.trim() === '') {
      return ctxLib.refusedResult('sibling_issue_create requires a non-empty "title"');
    }
    if (typeof a.english !== 'string' || a.english.trim() === '') {
      return ctxLib.refusedResult('sibling_issue_create requires a non-empty "english" body');
    }

    // English-only, no language block, no dependency (file header) — built
    // and validated up front, before any network call, exactly like every
    // other tool in this family renders its description before touching
    // the wire.
    // The requirement field (MCP-STAT-18) is carried into the filed Issue's body, syntax-checked only: the target's
    // requirement corpus is not readable from this project, so the target's own work_item_update / item_close judge
    // the IDs.
    if (a.requirements !== undefined && a.requirements !== null) {
      const requirementsShape = requirementsField.validateRequirementsList(a.requirements);
      if (!requirementsShape.ok) return ctxLib.refusedResult(requirementsShape.reason, requirementsShape);
    }
    const renderCheck = policy.renderDescription({
      summary: a.english,
      summaryLanguage: 'en',
      english: a.english,
      dependsOn: [],
      requirements: a.requirements,
    });
    if (!renderCheck.ok) return ctxLib.refusedResult(renderCheck.reason, renderCheck);

    return ctxLib.asToolResult(async () => {
      const { client } = ctxLib.getClient();

      const targetCheck = await resolveTargetProject(client, a.targetPath);
      if (!targetCheck.ok) return ctxLib.refusedResult(targetCheck.reason, targetCheck);
      const { projectId, fullPath, defaultBranch } = targetCheck;

      const vocabCheck = await resolveTargetVocabulary(client, projectId, fullPath, a.kind);
      if (!vocabCheck.ok) return ctxLib.refusedResult(vocabCheck.reason, vocabCheck);
      const { existingLabels } = vocabCheck;

      const mcpJsonCheck = await fetchTargetMcpJson(client, projectId, defaultBranch, fullPath);
      if (!mcpJsonCheck.ok) return ctxLib.refusedResult(mcpJsonCheck.reason, mcpJsonCheck);

      const declaredCheck = resolveDeclaredRepoLabel(mcpJsonCheck.mcpJson, fullPath);
      if (!declaredCheck.ok) return ctxLib.refusedResult(declaredCheck.reason, declaredCheck);
      const { repoLabel } = declaredCheck;

      // Requirement 3 (file header, part 2): the existence check against the
      // target's own label set is KEPT, but only as VALIDATION now — it
      // catches a declared label that was renamed or went stale on the
      // target, never the discovery mechanism itself (that is
      // resolveDeclaredRepoLabel above).
      if (!existingLabels.has(repoLabel)) {
        return ctxLib.refusedResult(
          `target project "${fullPath}" declares ${REPO_LABEL_ENV_KEY}="${repoLabel}" in its "${MCP_JSON_PATH}" ` +
            'but does not itself carry that label (renamed or stale) — fix the label there, or re-run ' +
            '"bootstrap.sh --mcp-repo-label" to match',
          { targetPath: fullPath, repoLabel, rule: 'target-repo-label-missing' },
        );
      }

      const typeCheck = await resolveIssueTypeId(client, fullPath, fullPath);
      if (!typeCheck.ok) return ctxLib.refusedResult(typeCheck.reason, typeCheck);
      const { typeId } = typeCheck;

      let createResult;
      try {
        createResult = await wi.createWorkItem(client, { fullPath, typeId, title: a.title });
      } catch (e) {
        if (e instanceof GitlabRequestError && (e.statusCode === 403 || WRITE_PERMISSION_DENIED_RE.test(e.message))) {
          return ctxLib.refusedResult(
            `the Architect's own PAT can read project "${fullPath}" but appears to lack write access to create ` +
              `an Issue there (GitLab: ${e.message})`,
            { targetPath: fullPath, rule: 'sibling-issue-write-permission' },
          );
        }
        throw e;
      }
      if (!createResult.ok) return ctxLib.refusedResult(createResult.reason, createResult);

      const kindLabel = `kind::${a.kind}`;
      await wi.patchIssue(client, projectId, createResult.iid, {
        description: renderCheck.text,
        addLabels: [kindLabel, repoLabel, ENTRY_STATE_LABEL],
      });

      const issueRes = await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${createResult.iid}` });
      const webUrl = issueRes.json && issueRes.json.web_url;

      return ctxLib.textResult({
        iid: createResult.iid,
        webUrl: webUrl || null,
        targetPath: fullPath,
        kind: kindLabel,
        repoLabel,
        status: ENTRY_STATE_LABEL,
      });
    });
  },
};

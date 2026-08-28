// VENDORED from agent-core@v2.0.4 — do not edit here; open a task in agent-core
/*
 * tools/sibling-issue-create.cjs — `sibling_issue_create` (#322). The one
 * cross-project WRITE workflow.md §7 grants the Architect: creating a NEW
 * Issue in a DIFFERENT project's tracker, with labels set only at creation
 * and limited to `kind::` and `repo::*` — status, parent, milestone and any
 * `module::*` there stay that project's own Architect's call, never this
 * tool's.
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
 * a single `GET /projects/<url-encoded targetPath>` resolves the numeric id
 * AND the canonical `path_with_namespace` (used for every GraphQL call
 * below, rather than trusting the caller's own string to already be
 * canonical) in one round trip, before any mutation. A 404 here is refused
 * honestly as "not found, or not reachable with this PAT" — GitLab itself
 * answers a nonexistent project and one this token cannot even READ with
 * the identical 404, never distinguishing the two to an unauthorized
 * caller, so this tool does not pretend to know which one it is either.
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
 * never by reading the sibling's own working tree (§7 grants no such
 * access; `.claude/instructions.yml` would be more direct evidence but is
 * simply unreachable from here). The check is the target's own LABEL
 * VOCABULARY: every mandatory `kind::*` name (`policy.KIND_VALUES`, the
 * same portable set this project's own `work_item_create` already checks
 * the CALLER's `kind` argument against) must already exist there, AND
 * exactly one `repo::*` label must be present — zero or more than one is a
 * refusal, never a guess at which one is "the" repo label.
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
 * tool family, on purpose (#322's own Scope, item 9) — this module makes
 * exactly one REST read (existence + labels) and one GraphQL mutation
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
const { GitlabRequestError } = require('../gitlab.cjs');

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
  if (!Number.isInteger(projectId) || typeof fullPath !== 'string' || fullPath.trim() === '') {
    return refuse(
      'target-project',
      `GitLab returned no usable "id"/"path_with_namespace" for "${targetPath}" — unexpected response shape`,
      { targetPath },
    );
  }
  return ok('target-project', { projectId, fullPath });
}

/** Answers "does the target vendor agent-core?" from its own label vocabulary alone (file header) and resolves the single repo::* to set. */
async function resolveTargetVocabulary(client, projectId, targetPath) {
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

  const repoMatches = Array.from(existing).filter((name) => wi.REPO_LABEL_RE.test(name));
  if (repoMatches.length !== 1) {
    return refuse(
      'target-repo-label',
      `target project "${targetPath}" carries ${repoMatches.length} repo::* label(s) — exactly one is required ` +
        'to resolve which repo::* to set on the new Issue',
      { targetPath, repoMatches },
    );
  }

  return ok('target-vocabulary', { repoLabel: repoMatches[0] });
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
    'Architect-only: creates a NEW Issue in a DIFFERENT project\'s tracker — the one cross-project write ' +
    'workflow.md §7 grants. Target named by full path (e.g. "group/subgroup/project"); "kind" is a required ' +
    'argument from the portable set; repo::* is read from the target project\'s own labels, never supplied ' +
    '(refused on zero or more than one match); the body is always English with no language block. Returns the ' +
    'new Issue\'s iid and web URL.',
  inputSchema: {
    type: 'object',
    properties: {
      targetPath: {
        type: 'string',
        description: 'Full path of the target project, e.g. "kekrop-lab/dashboards/dashboard" — never a numeric id or a URL.',
      },
      kind: { type: 'string', description: 'One of the portable kind:: values (chore/feature/bug).' },
      title: { type: 'string' },
      english: {
        type: 'string',
        description:
          'The English body. Rendered with no language block and an explicit empty depends-on list — a ' +
          'freshly filed sibling Issue depends on nothing yet.',
      },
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
    const renderCheck = policy.renderDescription({
      summary: a.english,
      summaryLanguage: 'en',
      english: a.english,
      dependsOn: [],
    });
    if (!renderCheck.ok) return ctxLib.refusedResult(renderCheck.reason, renderCheck);

    return ctxLib.asToolResult(async () => {
      const { client } = ctxLib.getClient();

      const targetCheck = await resolveTargetProject(client, a.targetPath);
      if (!targetCheck.ok) return ctxLib.refusedResult(targetCheck.reason, targetCheck);
      const { projectId, fullPath } = targetCheck;

      const vocabCheck = await resolveTargetVocabulary(client, projectId, fullPath);
      if (!vocabCheck.ok) return ctxLib.refusedResult(vocabCheck.reason, vocabCheck);
      const { repoLabel } = vocabCheck;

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
        addLabels: [kindLabel, repoLabel],
      });

      const issueRes = await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${createResult.iid}` });
      const webUrl = issueRes.json && issueRes.json.web_url;

      return ctxLib.textResult({
        iid: createResult.iid,
        webUrl: webUrl || null,
        targetPath: fullPath,
        kind: kindLabel,
        repoLabel,
      });
    });
  },
};

#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/sibling-issue-create.cjs — the
# "sibling_issue_create" tool (#322): the one cross-project WRITE
# workflow.md §7 grants the Architect, filing a NEW Issue into a DIFFERENT
# project's tracker. Same shape and spirit as tests/mcp-gitlab-work-items.test.sh
# and tests/mcp-gitlab-labels-provision.test.sh: deliberately at the
# repository ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Picked up
# automatically by the shared tests-core CI job's own
# tests/mcp-gitlab-*.test.sh glob — no .gitlab-ci.yml edit needed.
#
# REWRITTEN FOR #360: the tool never worked at all — it required the
# target's own GET /projects/:id/labels response to carry EXACTLY ONE
# repo::* label, but that endpoint includes ancestor GROUP labels by
# default, and repo::* is deliberately group-level (workflow.md §2), so
# every real target reports >=2 and every call refused. The rewritten tool
# reads the target's own DECLARATION instead — its committed ".mcp.json",
# specifically MCP_GITLAB_REPO_LABEL on every "mcpServers.*.env" block — and
# keeps the existence check against the target's labels only as VALIDATION.
# The old case 6 ("two repo::* labels is refused") is GONE — it encoded the
# defect as intended behaviour; a target now legitimately reports many
# repo::* labels and that alone is no longer refused.
#
# UPDATED FOR #419: the created Issue now also carries its type's own entry
# state (`issue::backlog`, read live from `policy.ISSUE_GRAPH.entryStates[0]`
# rather than hardcoded), alongside `kind::` and `repo::` — case 13's happy
# path below asserts THREE labels now, not two, and the tool's own result
# object carries a "status" field naming it. This is the receiving side's
# arriving-state fact, not a judgment call (workflow.md §2's "exactly one
# issue::* label, never zero" invariant) — see the tool's own file header.
#
# Self-contained: NO real network call and NO real GitLab token. The whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), modelling several "sibling" projects by full
# path, each with its own /projects/:id GET (id + path_with_namespace +
# default_branch), /projects/:id/labels GET, and — new for #360 — a
# /projects/:id/repository/files/.mcp.json/raw GET keyed on the project's
# own default_branch via the "ref" query param. A throwaway PAT file is
# written into a scratch directory; connection facts go through the
# environment (MCP_GITLAB_HOST/ROLE/PROJECT_ID/SECRETS_DIR), never a
# "tools/call" argument, matching every other tool in this family
# (context.cjs). MCP_GITLAB_PROJECT_ID is set to a value this tool never
# reads — sibling_issue_create resolves its OWN target project id from
# "targetPath" on every call, never from the session's own local project.
#
# Cases (per #322's own Scope item 10 plus the two questions its own
# dispatch left to the implementer, rework round 1's cases 1b/1c, and #360's
# own rewrite of the repo::* resolution mechanism and its own required
# coverage list):
#   1. policy.cjs's own checkToolPermission still refuses every
#      non-Architect role and allows the Architect, asserted directly
#      against that pure function — proves the FUNCTION works, not that
#      anything on the live server calls it (it does not: server.cjs never
#      require()s policy.cjs, see this tool's own file header).
#   1b. The actual, live enforcement point: this tool's OWN handler refuses
#      a non-Architect MCP_GITLAB_ROLE outright, before any network call,
#      naming the "sibling-issue-create-architect-only" rule and the
#      refused role — the in-handler defense-in-depth check this rework
#      round added (this tool's own file header, checkCallerRole()).
#   1c. The same handler-level gate lets the Architect role through: a call
#      refused for an unrelated reason (an unresolvable targetPath) still
#      carries THAT rule ("target-project"), never the architect-only one.
#   2. kind:: outside the portable set is refused BEFORE any network call
#      (proven by pointing "targetPath" at a path the stub would 404 on —
#      the call never reaches the stub at all, or the assertion below would
#      have failed on a network-shaped refusal instead).
#   3. An unresolvable targetPath (the stub reports 404) is refused, naming
#      the "target-project" rule and stating honestly that 404 does not
#      distinguish "does not exist" from "not reachable with this PAT" —
#      this is the implementer's own answer to "how does the tool prove the
#      target exists and is reachable before creating anything": one GET,
#      before any mutation, and a 404 refused rather than guessed at.
#   4. A target missing the mandatory kind::* vocabulary is refused, naming
#      "target-vendors-agent-core" — the "does this target vendor
#      agent-core" check answered from label vocabulary alone, never a file
#      read. Checked BEFORE any ".mcp.json" read, so it never even reaches
#      the stub's repository-files route.
#   5. A target with NO ".mcp.json" at the root of its default branch (the
#      stub's repository-files route 404s) is refused, naming
#      "target-mcp-json-missing" and pointing at "bootstrap.sh
#      --mcp-repo-label".
#   6. A target whose ".mcp.json" is not usable JSON (or carries no
#      "mcpServers" object) is refused, naming "target-mcp-json-malformed".
#   7. A target whose ".mcp.json" declares MCP_GITLAB_REPO_LABEL in NO
#      "mcpServers.*.env" entry is refused, naming
#      "target-repo-label-undeclared".
#   8. A target whose ".mcp.json" entries DISAGREE on MCP_GITLAB_REPO_LABEL
#      is refused, naming "target-repo-label-mismatch" and listing both
#      distinct values.
#   9. A target whose agreed MCP_GITLAB_REPO_LABEL value is not a "repo::"
#      name is refused, naming "target-repo-label-invalid".
#   10. A target whose agreed MCP_GITLAB_REPO_LABEL value IS a well-formed
#      "repo::" name but is ABSENT from the target's own label listing
#      (renamed/stale) is refused, naming "target-repo-label-missing" — the
#      existence check, now VALIDATION rather than discovery (requirement 3).
#   11. A target reporting TWO group-level repo::* labels in its own
#      /labels listing (ancestor-group visibility, the exact shape that
#      broke every call before #360) is NO LONGER a refusal on that basis
#      alone — proven by the happy-path target itself carrying two repo::*
#      labels and still succeeding, resolving the one its own ".mcp.json"
#      actually declares.
#   12. A target the stub reports as readable but whose GraphQL create
#      mutation reports a write-permission failure (GitLab's own shape: a
#      top-level GraphQL error, HTTP 200, never a REST 403) is refused
#      naming "sibling-issue-write-permission" and stating the cause
#      explicitly ("can read ... but appears to lack write access") rather
#      than surfacing GitLab's own raw error text alone — the implementer's
#      own answer to "what happens when the identity cannot write". No PUT
#      is sent to the stub for this case — refused before any label/
#      description write.
#   13. Happy path against the properly-vendored target: repo::* resolved
#      from its own ".mcp.json" declaration (multiple agreeing
#      "mcpServers.*.env" entries), validated present in its own label
#      listing (which also carries a SECOND, unrelated repo::* label — case
#      11 above); the created Issue carries EXACTLY the "kind::" label, the
#      "repo::" label AND the entry-state label "issue::backlog" (#419 — read
#      live from ISSUE_GRAPH, never hardcoded; parent, milestone, module::
#      and every transition OUT of that entry state stay the receiving
#      project's own Architect's call, never this tool's), its description
#      round-trips through policy.renderDescription with NO language header
#      (english-only) and an explicit empty depends-on block, and the
#      tool's own result carries the created iid and the stub's own web_url
#      verbatim.
#
# Usage: sh tests/mcp-gitlab-sibling-issue-create.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-STAT-7 — sibling_issue_create files an Issue in another project with limited labels
#   MCP-STAT-8 — the repo label is read from the sibling's committed .mcp.json
#   MCP-STAT-9 — each refusal names what to fix
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"
TOOL="$TOOLS_DIR/sibling-issue-create.cjs"
POLICY_MODULE="$MCP_DIR/policy.cjs"

[ -f "$TOOL" ] || { echo "ERROR: sibling_issue_create tool not found at $TOOL" >&2; exit 1; }
[ -f "$POLICY_MODULE" ] || { echo "ERROR: policy module not found at $POLICY_MODULE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-sibling-issue-create-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolPath = process.env.TOOL_PATH;
const policyModulePath = process.env.POLICY_MODULE_PATH;
const workDir = process.env.WORK_DIR;

const policy = require(policyModulePath);
const tool = require(toolPath);

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-sibling-issue-1234567890\n', 'utf8');

const LOCAL_PROJECT_ID = 1; // never read by this tool — see file header

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// ---- stub GitLab: several sibling projects, keyed by full path ----------
const GOOD_PATH = 'kekrop-lab/dashboards/dashboard';
const NO_VENDOR_PATH = 'kekrop-lab/no-vendor/project';
const NO_MCP_JSON_PATH = 'kekrop-lab/no-mcp-json/project';
const MALFORMED_MCP_JSON_PATH = 'kekrop-lab/malformed-mcp-json/project';
const UNDECLARED_PATH = 'kekrop-lab/undeclared-repo-label/project';
const MISMATCH_PATH = 'kekrop-lab/mismatch-repo-label/project';
const INVALID_VALUE_PATH = 'kekrop-lab/invalid-repo-label/project';
const STALE_LABEL_PATH = 'kekrop-lab/stale-repo-label/project';
const NO_WRITE_PATH = 'kekrop-lab/no-write/project';
const MISSING_PATH = 'kekrop-lab/does-not-exist/project';

const DEFAULT_BRANCH = 'main';

// Builds one ".mcp.json"-shaped object, agreeing on MCP_GITLAB_REPO_LABEL
// across every named server entry — the ordinary, well-formed shape
// bootstrap.sh --mcp-repo-label produces (MCP-REG-2..6).
function mcpJsonAgreeing(repoLabel, serverNames) {
  const mcpServers = {};
  for (const name of serverNames) {
    mcpServers[name] = {
      command: 'node',
      args: ['tooling/mcp-gitlab/server.cjs'],
      env: {
        MCP_GITLAB_HOST: 'http://localhost:8929',
        MCP_GITLAB_PROJECT_ID: '999',
        MCP_GITLAB_ROLE: name.replace('mcp-gitlab-', ''),
        MCP_GITLAB_REPO_LABEL: repoLabel,
      },
    };
  }
  return { mcpServers };
}

const PROJECTS = {
  [GOOD_PATH]: {
    id: 50,
    defaultBranch: DEFAULT_BRANCH,
    // TWO repo::* labels visible (ancestor-group shape, case 11) — no
    // longer a refusal on its own; the tool must resolve "repo::dashboard"
    // from the ".mcp.json" declaration below, never by counting these.
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change', 'repo::dashboard', 'repo::some-other-project', 'status::backlog'],
    mcpJson: mcpJsonAgreeing('repo::dashboard', ['mcp-gitlab-architect', 'mcp-gitlab-coder']),
  },
  [NO_VENDOR_PATH]: {
    id: 51,
    defaultBranch: DEFAULT_BRANCH,
    labels: ['repo::no-vendor'], // no kind::* at all — refused before any ".mcp.json" read
    mcpJson: null,
  },
  [NO_MCP_JSON_PATH]: {
    id: 52,
    defaultBranch: DEFAULT_BRANCH,
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change', 'repo::no-mcp-json'],
    mcpJson: undefined, // marks "no file at all" — the stub 404s the raw route
  },
  [MALFORMED_MCP_JSON_PATH]: {
    id: 53,
    defaultBranch: DEFAULT_BRANCH,
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change', 'repo::malformed'],
    mcpJsonRawOverride: 'this is not valid JSON at all {{{',
  },
  [UNDECLARED_PATH]: {
    id: 54,
    defaultBranch: DEFAULT_BRANCH,
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change', 'repo::undeclared'],
    mcpJson: { mcpServers: { 'mcp-gitlab-architect': { command: 'node', args: [], env: { MCP_GITLAB_HOST: 'x' } } } },
  },
  [MISMATCH_PATH]: {
    id: 55,
    defaultBranch: DEFAULT_BRANCH,
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change', 'repo::mismatch-a', 'repo::mismatch-b'],
    mcpJson: {
      mcpServers: {
        'mcp-gitlab-architect': { command: 'node', args: [], env: { MCP_GITLAB_REPO_LABEL: 'repo::mismatch-a' } },
        'mcp-gitlab-coder': { command: 'node', args: [], env: { MCP_GITLAB_REPO_LABEL: 'repo::mismatch-b' } },
      },
    },
  },
  [INVALID_VALUE_PATH]: {
    id: 56,
    defaultBranch: DEFAULT_BRANCH,
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change'],
    mcpJson: {
      mcpServers: {
        'mcp-gitlab-architect': { command: 'node', args: [], env: { MCP_GITLAB_REPO_LABEL: 'not-a-repo-label' } },
      },
    },
  },
  [STALE_LABEL_PATH]: {
    id: 57,
    defaultBranch: DEFAULT_BRANCH,
    // Well-formed repo::* value declared, but the target does NOT actually
    // carry that label itself (renamed/stale) — case 10.
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change', 'repo::something-else'],
    mcpJson: mcpJsonAgreeing('repo::stale', ['mcp-gitlab-architect']),
  },
  [NO_WRITE_PATH]: {
    id: 58,
    defaultBranch: DEFAULT_BRANCH,
    labels: ['kind::chore', 'kind::feature', 'kind::bug', 'kind::change', 'repo::no-write'],
    mcpJson: mcpJsonAgreeing('repo::no-write', ['mcp-gitlab-architect']),
  },
};
const PROJECT_BY_ID = {};
for (const [fullPath, proj] of Object.entries(PROJECTS)) {
  PROJECT_BY_ID[proj.id] = { fullPath, items: new Map() };
}

const ISSUE_TYPE_GID = 'gid://gitlab/WorkItems::Type/8';
let nextIid = 500;

const issuePutRequests = [];
const mcpJsonRequests = [];

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};

  if (q.indexOf('workItemTypes') !== -1) {
    return { data: { project: { workItemTypes: { nodes: [{ id: ISSUE_TYPE_GID, name: 'Issue' }] } } } };
  }

  if (q.indexOf('workItemCreate(') !== -1) {
    const input = variables.input || {};
    if (input.namespacePath === NO_WRITE_PATH) {
      // GitLab's own shape for a mutation-level permission refusal: a
      // TOP-LEVEL "errors" array, HTTP 200, never a REST-shaped 403 (file
      // header of the tool under test explains why this must be matched by
      // TEXT, not status code).
      return {
        errors: [
          { message: 'The resource that you are attempting to access does not exist or you don\'t have permission to perform this action' },
        ],
      };
    }
    if (input.workItemTypeId !== ISSUE_TYPE_GID) {
      return { data: { workItemCreate: { workItem: null, errors: ['unknown workItemTypeId'] } } };
    }
    const proj = PROJECT_BY_ID[PROJECTS[GOOD_PATH].id];
    const iid = nextIid++;
    const gid = 'gid://gitlab/WorkItem/' + iid;
    proj.items.set(iid, { iid, gid, title: input.title, description: '', labels: new Set(), state: 'opened' });
    return { data: { workItemCreate: { workItem: { id: gid, iid: String(iid), title: input.title }, errors: [] } } };
  }

  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    function sendRaw(status, text, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, extraHeaders));
      res.end(text);
    }

    if (req.method === 'POST' && pathname === '/api/graphql') {
      send(200, handleGraphQL(parsedBody));
      return;
    }

    const projectByPathMatch = pathname.match(/^\/api\/v4\/projects\/([^/]+)$/);
    if (req.method === 'GET' && projectByPathMatch) {
      const decoded = decodeURIComponent(projectByPathMatch[1]);
      const proj = PROJECTS[decoded];
      if (!proj) {
        send(404, { message: '404 Project Not Found' });
        return;
      }
      send(200, { id: proj.id, path_with_namespace: decoded, default_branch: proj.defaultBranch });
      return;
    }

    const labelsMatch = pathname.match(/^\/api\/v4\/projects\/(\d+)\/labels$/);
    if (req.method === 'GET' && labelsMatch) {
      const projectId = Number(labelsMatch[1]);
      const entry = Object.values(PROJECTS).find((p) => p.id === projectId);
      const page = Number(url.searchParams.get('page') || '1');
      const names = entry ? entry.labels : [];
      const batch = page === 1 ? names : [];
      // TASK #343: this discovery read goes through
      // fetchExistingLabelNames/restPaginated, which now reads X-Next-Page
      // rather than the response's own length to decide "last page" — this
      // fixture is genuinely single-page, so it always reports empty.
      send(200, batch.map((name) => ({ name })), { 'X-Next-Page': '' });
      return;
    }

    // #360: the target's own committed ".mcp.json", read at its own
    // default_branch via the "ref" query param — GitLab's raw-file
    // endpoint, never the sibling's own working tree.
    const mcpJsonMatch = pathname.match(/^\/api\/v4\/projects\/(\d+)\/repository\/files\/([^/]+)\/raw$/);
    if (req.method === 'GET' && mcpJsonMatch) {
      const projectId = Number(mcpJsonMatch[1]);
      const decodedFile = decodeURIComponent(mcpJsonMatch[2]);
      const entry = Object.values(PROJECTS).find((p) => p.id === projectId);
      const ref = url.searchParams.get('ref');
      mcpJsonRequests.push({ projectId, decodedFile, ref });
      if (decodedFile !== '.mcp.json' || !entry || entry.defaultBranch !== ref) {
        send(404, { message: '404 File Not Found' });
        return;
      }
      if (Object.prototype.hasOwnProperty.call(entry, 'mcpJsonRawOverride')) {
        sendRaw(200, entry.mcpJsonRawOverride);
        return;
      }
      if (entry.mcpJson === undefined || entry.mcpJson === null) {
        send(404, { message: '404 File Not Found' });
        return;
      }
      sendRaw(200, JSON.stringify(entry.mcpJson));
      return;
    }

    const issueMatch = pathname.match(/^\/api\/v4\/projects\/(\d+)\/issues\/(\d+)$/);
    if (issueMatch) {
      const projectId = Number(issueMatch[1]);
      const iid = Number(issueMatch[2]);
      const proj = PROJECT_BY_ID[projectId];
      const item = proj && proj.items.get(iid);
      if (req.method === 'GET') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
          return;
        }
        send(200, {
          iid: item.iid,
          title: item.title,
          description: item.description,
          state: item.state,
          web_url: 'http://stub.invalid/' + proj.fullPath + '/-/issues/' + item.iid,
        });
        return;
      }
      if (req.method === 'PUT') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
          return;
        }
        issuePutRequests.push({ projectId, iid, body: parsedBody });
        if (typeof parsedBody.description === 'string') item.description = parsedBody.description;
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        }
        send(200, { iid: item.iid, title: item.title, description: item.description });
        return;
      }
    }

    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function baseArgs(overrides) {
  return Object.assign(
    {
      targetPath: GOOD_PATH,
      kind: 'bug',
      title: 'A sibling issue',
      english: 'A plain English body naming no dependency at all.',
    },
    overrides || {},
  );
}

async function main() {
  const port = await listen();
  const host = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(LOCAL_PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // ===== Case 1: policy.cjs's own checkToolPermission (a pure function,
  // never called by the live server — see this tool's own file header)
  // still refuses every non-Architect role and allows the Architect.
  for (const role of ['coder', 'devops', 'tech-writer', 'reviewer', 'qa', 'runner']) {
    const perm = policy.checkToolPermission(role, 'sibling_issue_create', baseArgs(), {});
    assertTrue(
      'permission-refused-' + role,
      perm.ok === false && perm.rule === 'permission',
      JSON.stringify(perm),
    );
  }
  const architectPerm = policy.checkToolPermission('architect', 'sibling_issue_create', baseArgs(), {});
  assertTrue('permission-architect-allowed', architectPerm.ok === true, JSON.stringify(architectPerm));

  // ===== Case 1b: the ACTUAL, live enforcement point — this tool's own
  // handler refuses a non-Architect MCP_GITLAB_ROLE outright, before any
  // network call (checkCallerRole() in the tool under test). Switched for
  // this one call only, then restored to ROLE ('architect') before every
  // other case in this file relies on it.
  process.env.MCP_GITLAB_ROLE = 'coder';
  const handlerNonArchitect = await tool.handler(baseArgs());
  process.env.MCP_GITLAB_ROLE = ROLE;
  assertTrue(
    'handler-refuses-non-architect-role',
    handlerNonArchitect.isError === true &&
      /"rule":"sibling-issue-create-architect-only"/.test(textOf(handlerNonArchitect)) &&
      /"coder"/.test(textOf(handlerNonArchitect)),
    JSON.stringify(handlerNonArchitect),
  );

  // ===== Case 1c: the SAME handler-level gate lets the Architect role
  // through — a call refused for an UNRELATED reason (an unresolvable
  // targetPath) must carry THAT rule, never the architect-only one, proving
  // the gate does not block the Architect itself.
  const handlerArchitectPastGate = await tool.handler(baseArgs({ targetPath: MISSING_PATH }));
  assertTrue(
    'handler-allows-architect-role',
    handlerArchitectPastGate.isError === true && /"rule":"target-project"/.test(textOf(handlerArchitectPastGate)),
    JSON.stringify(handlerArchitectPastGate),
  );

  // ===== Case 2: kind:: outside the portable set is refused BEFORE any
  // network call — targetPath deliberately points at the 404 path, so a
  // network-shaped refusal here would prove the ordering wrong, not right.
  const invalidKind = await tool.handler(baseArgs({ targetPath: MISSING_PATH, kind: 'not-a-real-kind' }));
  assertTrue(
    'invalid-kind-refused-before-network',
    invalidKind.isError === true && /not an accepted kind:: value/.test(textOf(invalidKind)),
    JSON.stringify(invalidKind),
  );

  // ===== Case 3: unresolvable targetPath -> "target-project", naming the
  // 404-does-not-distinguish reasoning.
  const missingTarget = await tool.handler(baseArgs({ targetPath: MISSING_PATH }));
  assertTrue(
    'missing-target-refused',
    missingTarget.isError === true && /"rule":"target-project"/.test(textOf(missingTarget)) && /not reachable/.test(textOf(missingTarget)),
    JSON.stringify(missingTarget),
  );

  // ===== Case 4: missing kind::* vocabulary -> "target-vendors-agent-core",
  // refused before any ".mcp.json" read is ever attempted.
  const mcpJsonRequestsBeforeNoVendor = mcpJsonRequests.length;
  const noVendor = await tool.handler(baseArgs({ targetPath: NO_VENDOR_PATH }));
  assertTrue(
    'no-vendor-refused',
    noVendor.isError === true && /"rule":"target-vendors-agent-core"/.test(textOf(noVendor)),
    JSON.stringify(noVendor),
  );
  assertTrue(
    'no-vendor-no-mcp-json-read',
    mcpJsonRequests.length === mcpJsonRequestsBeforeNoVendor,
    'the kind::* vendor check must refuse before any ".mcp.json" read is attempted',
  );

  // ===== Case 5: no ".mcp.json" at the target's default branch ->
  // "target-mcp-json-missing".
  const noMcpJson = await tool.handler(baseArgs({ targetPath: NO_MCP_JSON_PATH }));
  assertTrue(
    'no-mcp-json-refused',
    noMcpJson.isError === true &&
      /"rule":"target-mcp-json-missing"/.test(textOf(noMcpJson)) &&
      /mcp-repo-label/.test(textOf(noMcpJson)),
    JSON.stringify(noMcpJson),
  );

  // ===== Case 6: ".mcp.json" is not usable JSON -> "target-mcp-json-malformed".
  const malformedMcpJson = await tool.handler(baseArgs({ targetPath: MALFORMED_MCP_JSON_PATH }));
  assertTrue(
    'malformed-mcp-json-refused',
    malformedMcpJson.isError === true && /"rule":"target-mcp-json-malformed"/.test(textOf(malformedMcpJson)),
    JSON.stringify(malformedMcpJson),
  );

  // ===== Case 7: MCP_GITLAB_REPO_LABEL declared in no entry ->
  // "target-repo-label-undeclared".
  const undeclared = await tool.handler(baseArgs({ targetPath: UNDECLARED_PATH }));
  assertTrue(
    'undeclared-repo-label-refused',
    undeclared.isError === true && /"rule":"target-repo-label-undeclared"/.test(textOf(undeclared)),
    JSON.stringify(undeclared),
  );

  // ===== Case 8: entries disagree -> "target-repo-label-mismatch", naming
  // both distinct values.
  const mismatch = await tool.handler(baseArgs({ targetPath: MISMATCH_PATH }));
  assertTrue(
    'mismatch-repo-label-refused',
    mismatch.isError === true &&
      /"rule":"target-repo-label-mismatch"/.test(textOf(mismatch)) &&
      /repo::mismatch-a/.test(textOf(mismatch)) &&
      /repo::mismatch-b/.test(textOf(mismatch)),
    JSON.stringify(mismatch),
  );

  // ===== Case 9: agreed value is not a "repo::" name ->
  // "target-repo-label-invalid".
  const invalidValue = await tool.handler(baseArgs({ targetPath: INVALID_VALUE_PATH }));
  assertTrue(
    'invalid-repo-label-value-refused',
    invalidValue.isError === true && /"rule":"target-repo-label-invalid"/.test(textOf(invalidValue)),
    JSON.stringify(invalidValue),
  );

  // ===== Case 10: well-formed declared value absent from the target's own
  // labels (renamed/stale) -> "target-repo-label-missing" — the existence
  // check, now VALIDATION rather than discovery.
  const staleLabel = await tool.handler(baseArgs({ targetPath: STALE_LABEL_PATH }));
  assertTrue(
    'stale-repo-label-refused',
    staleLabel.isError === true &&
      /"rule":"target-repo-label-missing"/.test(textOf(staleLabel)) &&
      /repo::stale/.test(textOf(staleLabel)),
    JSON.stringify(staleLabel),
  );

  // ===== Case 12: readable but not writable -> "sibling-issue-write-permission",
  // naming the cause explicitly, and no PUT sent at all.
  const putCountBeforeNoWrite = issuePutRequests.length;
  const noWrite = await tool.handler(baseArgs({ targetPath: NO_WRITE_PATH }));
  assertTrue(
    'no-write-refused',
    noWrite.isError === true &&
      /"rule":"sibling-issue-write-permission"/.test(textOf(noWrite)) &&
      /can read/.test(textOf(noWrite)) &&
      /lack write access/.test(textOf(noWrite)),
    JSON.stringify(noWrite),
  );
  assertTrue(
    'no-write-sent-no-put',
    issuePutRequests.length === putCountBeforeNoWrite,
    'a write-permission refusal must send no label/description PUT at all',
  );

  // ===== Case 13 (+ case 11 folded in): happy path against the
  // properly-vendored target, which itself carries TWO repo::* labels
  // (case 11) — no longer a refusal on its own; the tool resolves the one
  // its own ".mcp.json" actually declares.
  const happy = await tool.handler(baseArgs({ kind: 'feature', title: 'Malformed report comments', english: 'The dashboard could not file this Issue itself; see the originating discussion.' }));
  assertTrue('happy-not-error', happy.isError === false, JSON.stringify(happy));
  if (happy.isError === false) {
    const body = jsonOf(happy);
    assertTrue('happy-has-iid', Number.isInteger(body.iid), JSON.stringify(body));
    assertTrue(
      'happy-web-url',
      body.webUrl === 'http://stub.invalid/' + GOOD_PATH + '/-/issues/' + body.iid,
      JSON.stringify(body),
    );
    assertTrue('happy-target-path', body.targetPath === GOOD_PATH, JSON.stringify(body));
    assertTrue('happy-kind-label', body.kind === 'kind::feature', JSON.stringify(body));
    assertTrue('happy-repo-label', body.repoLabel === 'repo::dashboard', JSON.stringify(body));
    // #419: the entry-state label the tool now also sets — read live from
    // ISSUE_GRAPH here too (never a literal), so this assertion tracks the
    // graph rather than encoding "issue::backlog" a second time by hand.
    const expectedEntryLabel = policy.ISSUE_GRAPH.entryStates[0];
    assertTrue('happy-status-label', body.status === expectedEntryLabel, JSON.stringify(body));

    const proj = PROJECT_BY_ID[PROJECTS[GOOD_PATH].id];
    const stored = proj.items.get(body.iid);
    assertTrue('happy-stored-item-exists', !!stored, 'stub never recorded the created item');
    if (stored) {
      const labelSet = Array.from(stored.labels).sort();
      assertTrue(
        'happy-labels-exactly-kind-repo-and-entry-state',
        labelSet.length === 3 &&
          labelSet.includes('kind::feature') &&
          labelSet.includes('repo::dashboard') &&
          labelSet.includes(expectedEntryLabel),
        JSON.stringify(labelSet) + ' — must be exactly kind::/repo::/the entry state, nothing else (workflow.md §7)',
      );
      const rendered = policy.renderDescription({
        summary: 'The dashboard could not file this Issue itself; see the originating discussion.',
        summaryLanguage: 'en',
        english: 'The dashboard could not file this Issue itself; see the originating discussion.',
        dependsOn: [],
      });
      assertTrue('happy-description-render-ok', rendered.ok === true, JSON.stringify(rendered));
      assertTrue(
        'happy-description-matches-english-only-render',
        stored.description === rendered.text,
        'stored: ' + JSON.stringify(stored.description) + ' vs expected: ' + JSON.stringify(rendered.text),
      );
      assertTrue(
        'happy-description-no-language-header',
        !/^\*\*[A-Za-z]{2,}:\*\*/.test(stored.description),
        'the rendered body must carry no language header at all — english-only, per this tool\'s own scope',
      );
    }
  }

  // ===== Case 13b (MCP-STAT-18): the optional requirement field is written into the filed Issue's body, [] included,
  // checked for syntax only (the target's requirement corpus is not readable from the calling project), and an omitted
  // list leaves the field absent.
  const goodProj = PROJECT_BY_ID[PROJECTS[GOOD_PATH].id];
  const requirementsBody = 'Implement the export requirement here.';
  const withList = await tool.handler(baseArgs({ title: 'Carries the field', english: requirementsBody, requirements: ['NFR-TOK-6', 'FR-EXP-1'] }));
  assertTrue('MCP-STAT-18: field-list-created', withList.isError === false, JSON.stringify(withList));
  if (withList.isError === false) {
    const stored = goodProj.items.get(jsonOf(withList).iid);
    const expected = policy.renderDescription({ summary: requirementsBody, summaryLanguage: 'en', english: requirementsBody, dependsOn: [], requirements: ['NFR-TOK-6', 'FR-EXP-1'] });
    assertTrue('MCP-STAT-18: field-list-block-written-in-order', stored.description === expected.text && /```kekrop-requirements\/1\n\["NFR-TOK-6","FR-EXP-1"\]\n```$/.test(stored.description), JSON.stringify(stored.description));
    assertTrue('MCP-STAT-18: field-list-parses-back', JSON.stringify(policy.parseDescription(stored.description).requirements) === '["NFR-TOK-6","FR-EXP-1"]', stored.description);
  }
  const withEmpty = await tool.handler(baseArgs({ title: 'Delivers none', english: requirementsBody, requirements: [] }));
  assertTrue('MCP-STAT-18: explicit-empty-created', withEmpty.isError === false, JSON.stringify(withEmpty));
  if (withEmpty.isError === false) {
    const stored = goodProj.items.get(jsonOf(withEmpty).iid);
    assertTrue('MCP-STAT-18: explicit-empty-block-written', /```kekrop-requirements\/1\n\[\]\n```$/.test(stored.description), JSON.stringify(stored.description));
    assertTrue('MCP-STAT-18: explicit-empty-parses-as-empty-not-absent', JSON.stringify(policy.parseDescription(stored.description).requirements) === '[]', stored.description);
  }
  const withoutField = await tool.handler(baseArgs({ title: 'Silent on the field', english: requirementsBody }));
  assertTrue('MCP-STAT-18: omitted-created', withoutField.isError === false, JSON.stringify(withoutField));
  if (withoutField.isError === false) {
    const stored = goodProj.items.get(jsonOf(withoutField).iid);
    assertTrue('MCP-STAT-18: omitted-writes-no-block', !/kekrop-requirements/.test(stored.description), JSON.stringify(stored.description));
    assertTrue('MCP-STAT-18: omitted-parses-as-absent', policy.parseDescription(stored.description).requirements === null, stored.description);
  }
  // Syntax only: a bad entry is refused before any network call or creation, and no docs config of the target is read.
  const sizeBeforeBad = goodProj.items.size;
  const badEntry = await tool.handler(baseArgs({ title: 'Bad field', english: requirementsBody, requirements: ['FR-1', ''] }));
  assertTrue('MCP-STAT-18: blank-entry-refused', badEntry.isError === true && /requirements-field|non-empty/.test(textOf(badEntry)), JSON.stringify(badEntry));
  const notArray = await tool.handler(baseArgs({ title: 'Bad field', english: requirementsBody, requirements: 'FR-1' }));
  assertTrue('MCP-STAT-18: non-array-refused', notArray.isError === true, JSON.stringify(notArray));
  assertTrue('MCP-STAT-18: refusals-create-nothing', goodProj.items.size === sizeBeforeBad, 'items grew');
  assertTrue(
    'MCP-STAT-18: target-requirement-corpus-never-read',
    mcpJsonRequests.every((r) => r.decodedFile === '.mcp.json'),
    JSON.stringify(mcpJsonRequests.filter((r) => r.decodedFile !== '.mcp.json')),
  );

  // ===== Case 14 (VEN-KIND-10): a layer kind of the CALLING project's selected layers is accepted, and the
  // target must already carry its kind:: label — the tool never creates a label in the target.
  const layerDir = path.join(workDir, 'layer-kind-project');
  fs.mkdirSync(path.join(layerDir, '.claude', 'stack', 'ui'), { recursive: true });
  fs.writeFileSync(path.join(layerDir, '.claude', 'instructions.yml'), '# layers: core,tooling,stack/ui\n');
  fs.writeFileSync(
    path.join(layerDir, '.claude', 'stack', 'ui', 'layer.json'),
    JSON.stringify({ kinds: [{ name: 'design', follows: 'feature', route: ['coder'] }] }),
  );
  const startCwd = process.cwd();
  try {
    process.chdir(layerDir);
    const itemsBefore = PROJECT_BY_ID[PROJECTS[GOOD_PATH].id].items.size;
    const noLabel = await tool.handler(baseArgs({ kind: 'design', title: 'Design the card', english: 'A design Issue for the card.' }));
    assertTrue(
      'VEN-KIND-10: layer-kind-refused-without-target-label',
      noLabel.isError === true &&
        /"rule":"target-kind-label"/.test(textOf(noLabel)) &&
        /kind::design/.test(textOf(noLabel)) &&
        PROJECT_BY_ID[PROJECTS[GOOD_PATH].id].items.size === itemsBefore,
      JSON.stringify(noLabel),
    );
    PROJECTS[GOOD_PATH].labels.push('kind::design');
    const withLabel = await tool.handler(baseArgs({ kind: 'design', title: 'Design the card', english: 'A design Issue for the card.' }));
    assertTrue(
      'VEN-KIND-10: layer-kind-accepted-with-target-label',
      withLabel.isError === false && jsonOf(withLabel).kind === 'kind::design',
      JSON.stringify(withLabel),
    );
    process.chdir(workDir);
    const notSelected = await tool.handler(baseArgs({ kind: 'design', title: 'Design the card', english: 'A design Issue for the card.' }));
    assertTrue(
      'VEN-KIND-10: layer-kind-refused-when-layer-not-selected',
      notSelected.isError === true && /core declaration/.test(textOf(notSelected)),
      JSON.stringify(notSelected),
    );
  } finally {
    process.chdir(startCwd);
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-sibling-issue-create.test.sh cases passed (policy.checkToolPermission refuses ' +
      'non-Architect + allows Architect, the tool\'s OWN handler refuses non-Architect and allows Architect ' +
      'through its in-handler role gate, invalid-kind refused before any network call, unresolvable target ' +
      'refused, missing-kind::-vocabulary refused before any .mcp.json read, .mcp.json missing/malformed ' +
      'refused, MCP_GITLAB_REPO_LABEL undeclared/mismatched/invalid-value/stale-label all refused, ' +
      'readable-but-not-writable refused with no PUT sent, happy path resolving repo::* from .mcp.json against ' +
      'a target carrying TWO repo::* labels: kind::/repo::/entry-state-only labels (#419, entry state read live ' +
      'from ISSUE_GRAPH), english-only depends-on:[] description round trip, iid + web_url + status returned)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOL_PATH="$TOOL" POLICY_MODULE_PATH="$POLICY_MODULE" WORK_DIR="$WORK_DIR" node "$RUNNER"

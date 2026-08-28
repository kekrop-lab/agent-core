#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/sibling-issue-create.cjs — the
# "sibling_issue_create" tool (#322): the one cross-project WRITE
# workflow.md §7 grants the Architect, filing a NEW Issue into a DIFFERENT
# project's tracker. Same shape and spirit as tests/mcp-gitlab-work-items.test.sh
# and tests/mcp-gitlab-labels-provision.test.sh: deliberately at the
# repository ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Picked up
# automatically by the shared mcp-gitlab-test CI job's own
# tests/mcp-gitlab-*.test.sh glob — no .gitlab-ci.yml edit needed.
#
# Self-contained: NO real network call and NO real GitLab token. The whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), modelling FIVE distinct "sibling" projects by
# full path — a properly-vendored one, one missing the mandatory kind::*
# vocabulary, one with zero repo::* labels, one with two repo::* labels, and
# one that is readable but whose GraphQL mutation reports a write-permission
# failure — plus one full path the stub knows nothing about at all (a 404).
# A throwaway PAT file is written into a scratch directory; connection facts
# go through the environment (MCP_GITLAB_HOST/ROLE/PROJECT_ID/SECRETS_DIR),
# never a "tools/call" argument, matching every other tool in this family
# (context.cjs). MCP_GITLAB_PROJECT_ID is set to a value this tool never
# reads — sibling_issue_create resolves its OWN target project id from
# "targetPath" on every call, never from the session's own local project.
#
# Cases (per #322's own Scope item 10 plus the two questions its own
# dispatch left to the implementer — named below where each is answered;
# rework round 1 corrects case 1 below and adds cases 1b/1c):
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
#      read.
#   5. A target with ZERO repo::* labels is refused, naming
#      "target-repo-label" and reporting 0 matches.
#   6. A target with TWO repo::* labels is refused, naming
#      "target-repo-label" and reporting 2 matches.
#   7. A target the stub reports as readable but whose GraphQL create
#      mutation reports a write-permission failure (GitLab's own shape: a
#      top-level GraphQL error, HTTP 200, never a REST 403) is refused
#      naming "sibling-issue-write-permission" and stating the cause
#      explicitly ("can read ... but appears to lack write access") rather
#      than surfacing GitLab's own raw error text alone — the implementer's
#      own answer to "what happens when the identity cannot write". No PUT
#      is sent to the stub for this case — refused before any label/
#      description write.
#   8. Happy path against the properly-vendored target: the created Issue
#      carries EXACTLY the "kind::" and "repo::" labels (no issue::backlog,
#      no status of any kind — workflow.md §7's own "status ... is the
#      receiving project's own Architect's call", never this tool's), its
#      description round-trips through policy.renderDescription with NO
#      language header (english-only) and an explicit empty depends-on
#      block, and the tool's own result carries the created iid and the
#      stub's own web_url verbatim.
#
# Usage: sh tests/mcp-gitlab-sibling-issue-create.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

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
# (field-notes.md §3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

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

// ---- stub GitLab: five sibling projects, keyed by full path -------------
const GOOD_PATH = 'kekrop-lab/dashboards/dashboard';
const NO_VENDOR_PATH = 'kekrop-lab/no-vendor/project';
const NO_REPO_PATH = 'kekrop-lab/no-repo/project';
const TWO_REPO_PATH = 'kekrop-lab/two-repo/project';
const NO_WRITE_PATH = 'kekrop-lab/no-write/project';
const MISSING_PATH = 'kekrop-lab/does-not-exist/project';

const PROJECTS = {
  [GOOD_PATH]: { id: 50, labels: ['kind::chore', 'kind::feature', 'kind::bug', 'repo::dashboard', 'status::backlog'] },
  [NO_VENDOR_PATH]: { id: 51, labels: ['repo::no-vendor'] }, // no kind::* at all
  [NO_REPO_PATH]: { id: 52, labels: ['kind::chore', 'kind::feature', 'kind::bug'] }, // zero repo::*
  [TWO_REPO_PATH]: { id: 53, labels: ['kind::chore', 'kind::feature', 'kind::bug', 'repo::a', 'repo::b'] },
  [NO_WRITE_PATH]: { id: 54, labels: ['kind::chore', 'kind::feature', 'kind::bug', 'repo::no-write'] },
};
const PROJECT_BY_ID = {};
for (const [fullPath, proj] of Object.entries(PROJECTS)) {
  PROJECT_BY_ID[proj.id] = { fullPath, items: new Map() };
}

const ISSUE_TYPE_GID = 'gid://gitlab/WorkItems::Type/8';
let nextIid = 500;

const issuePutRequests = [];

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
      send(200, { id: proj.id, path_with_namespace: decoded });
      return;
    }

    const labelsMatch = pathname.match(/^\/api\/v4\/projects\/(\d+)\/labels$/);
    if (req.method === 'GET' && labelsMatch) {
      const projectId = Number(labelsMatch[1]);
      const entry = Object.values(PROJECTS).find((p) => p.id === projectId);
      const page = Number(url.searchParams.get('page') || '1');
      const names = entry ? entry.labels : [];
      const batch = page === 1 ? names : [];
      // TASK #343: this repo::* discovery read goes through
      // fetchExistingLabelNames/restPaginated, which now reads X-Next-Page
      // rather than the response's own length to decide "last page" — this
      // fixture is genuinely single-page, so it always reports empty.
      send(200, batch.map((name) => ({ name })), { 'X-Next-Page': '' });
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
    invalidKind.isError === true && /not in the portable kind:: set/.test(textOf(invalidKind)),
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

  // ===== Case 4: missing kind::* vocabulary -> "target-vendors-agent-core".
  const noVendor = await tool.handler(baseArgs({ targetPath: NO_VENDOR_PATH }));
  assertTrue(
    'no-vendor-refused',
    noVendor.isError === true && /"rule":"target-vendors-agent-core"/.test(textOf(noVendor)),
    JSON.stringify(noVendor),
  );

  // ===== Case 5: zero repo::* labels -> "target-repo-label", 0 matches.
  const noRepo = await tool.handler(baseArgs({ targetPath: NO_REPO_PATH }));
  assertTrue(
    'no-repo-label-refused',
    noRepo.isError === true && /"rule":"target-repo-label"/.test(textOf(noRepo)) && /carries 0 repo/.test(textOf(noRepo)),
    JSON.stringify(noRepo),
  );

  // ===== Case 6: two repo::* labels -> "target-repo-label", 2 matches.
  const twoRepo = await tool.handler(baseArgs({ targetPath: TWO_REPO_PATH }));
  assertTrue(
    'two-repo-labels-refused',
    twoRepo.isError === true && /"rule":"target-repo-label"/.test(textOf(twoRepo)) && /carries 2 repo/.test(textOf(twoRepo)),
    JSON.stringify(twoRepo),
  );

  // ===== Case 7: readable but not writable -> "sibling-issue-write-permission",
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

  // ===== Case 8: happy path.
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

    const proj = PROJECT_BY_ID[PROJECTS[GOOD_PATH].id];
    const stored = proj.items.get(body.iid);
    assertTrue('happy-stored-item-exists', !!stored, 'stub never recorded the created item');
    if (stored) {
      const labelSet = Array.from(stored.labels).sort();
      assertTrue(
        'happy-labels-exactly-kind-and-repo',
        labelSet.length === 2 && labelSet.includes('kind::feature') && labelSet.includes('repo::dashboard'),
        JSON.stringify(labelSet) + ' — no issue::backlog/status label may be set (workflow.md §7)',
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

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-sibling-issue-create.test.sh cases passed (policy.checkToolPermission refuses ' +
      'non-Architect + allows Architect, the tool\'s OWN handler refuses non-Architect and allows Architect ' +
      'through its in-handler role gate, invalid-kind refused before any network call, unresolvable target ' +
      'refused, missing-kind::-vocabulary refused, zero/two repo::* refused, readable-but-not-writable refused ' +
      'with no PUT sent, happy path: kind::/repo::-only labels, english-only depends-on:[] description round ' +
      'trip, iid + web_url returned)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOL_PATH="$TOOL" POLICY_MODULE_PATH="$POLICY_MODULE" WORK_DIR="$WORK_DIR" node "$RUNNER"

#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the seven Architect-only registry/job-token/cleanup-policy tools
# (#1114): container_registry_get/_set, job_token_allowlist_list/_add/_remove,
# registry_cleanup_policy_get/_set (tooling/mcp-gitlab/tools/*.cjs). Before
# them the Architect had no tool to read or write a project's Container
# Registry access level, its CI/CD job token inbound allowlist or its registry
# cleanup policy; glab/curl are fenced, so a human had to use the UI.
#
# Same shape and spirit as tests/mcp-gitlab-project-settings.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*), run against the WORKING TREE copy of the tool modules,
# never a vendored one.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module, and a
# throwaway PAT file in a scratch directory. The tool modules are require()d
# and their handler(args) invoked directly; the schema-level refusals call
# tooling/mcp-gitlab/schema-validate.cjs's own validateToolArgs().
#
# Picked up by the shared tests-core CI job via its tests/mcp-gitlab-*.test.sh
# glob — no CI job or list edit is needed.
#
# Stub projects: 1 is mutable; 3 is STICKY (every write answers 2xx but is
# never applied, the live disagreement the read-back exists to catch); 2 and
# any unknown id answer 404; 4 answers 404 to every allowlist write (an
# unknown target, the instance's own reason).
#
# Usage: sh tests/mcp-gitlab-registry-settings.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-ADM-29 — container_registry_get reads the one field, no arguments
#   MCP-ADM-30 — container_registry_set validates, then verifies by read-back
#   MCP-ADM-31 — job_token_allowlist_list returns every entry, read across pages
#   MCP-ADM-32 — add/remove change exactly one target; duplicate/absent refused
#   MCP-ADM-33 — a write is successful only when the read-back shows the expected state
#   MCP-ADM-34 — registry_cleanup_policy_get returns the policy fields and nothing else
#   MCP-ADM-35 — registry_cleanup_policy_set sends only named fields, validated first
#   MCP-ADM-36 — the seven tools are served to the Architect only
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
MCP_GITLAB_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-registry-settings-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const mcpGitlabDir = process.env.MCP_GITLAB_DIR;
const workDir = process.env.WORK_DIR;

let failCount = 0;
const failures = [];

function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}
function eq(label, got, want) {
  assertTrue(label, JSON.stringify(got) === JSON.stringify(want), 'got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
}
const loadTool = (f) => require(path.join(toolsDir, f));
const textOf = (r) => r.content[0].text;

// ---- stub server state ------------------------------------------------------
const requestLog = []; // { method, path, body }

const NOISY_PROJECT = {
  id: 1,
  name: 'instructions',
  path_with_namespace: 'kekrop-lab/agent-core/instructions',
  visibility: 'private',
  default_branch: 'master',
  merge_method: 'merge',
  namespace: { id: 1, path: 'agent-core' },
  statistics: { commit_count: 1234 },
  container_registry_access_level: 'private',
  container_expiration_policy: {
    enabled: false,
    cadence: '7d',
    keep_n: 10,
    older_than: '30d',
    name_regex: null,
    name_regex_keep: null,
    next_run_at: '2026-12-01T00:00:00.000Z',
  },
};
const clone = (o) => JSON.parse(JSON.stringify(o));

const PROJECTS = { 1: clone(NOISY_PROJECT), 3: clone(NOISY_PROJECT), 4: clone(NOISY_PROJECT) };
const ALLOW = {
  1: {
    projects: [
      { id: 10, path_with_namespace: 'kekrop-lab/a', name: 'a' },
      { id: 11, path_with_namespace: 'kekrop-lab/b', name: 'b' },
      { id: 12, path_with_namespace: 'kekrop-lab/c', name: 'c' },
    ],
    // GitLab's documented groups_allowlist entry is {id, web_url, name} — no
    // full_path. The name differs from the path on purpose, so the path can
    // only come from web_url.
    groups: [{ id: 20, web_url: 'http://127.0.0.1/groups/kekrop-lab', name: 'The Lab' }],
  },
  3: { projects: [{ id: 10, path_with_namespace: 'kekrop-lab/a' }], groups: [] },
  4: { projects: [], groups: [] },
};
const PAGE_SIZE = 2; // deliberately below the client's per_page, to force a multi-page walk

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch (e) {
      body = null;
    }
    requestLog.push({ method: req.method, path: p, body });

    const send = (status, payload, headers) => {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
      res.end(status === 204 ? undefined : JSON.stringify(payload));
    };
    if (body === null) return send(400, { message: 'stub: bad JSON body' });

    const projectMatch = /^\/api\/v4\/projects\/(\d+)$/.exec(p);
    if (projectMatch) {
      const id = Number(projectMatch[1]);
      if (!PROJECTS[id]) return send(404, { message: '404 Project Not Found' });
      if (req.method === 'GET') return send(200, PROJECTS[id]);
      if (req.method === 'PUT') {
        if (id === 3) return send(200, PROJECTS[id]); // STICKY: 200, never applied
        const attrs = body.container_expiration_policy_attributes;
        for (const k of Object.keys(body)) {
          if (k !== 'container_expiration_policy_attributes') PROJECTS[id][k] = body[k];
        }
        if (attrs) Object.assign(PROJECTS[id].container_expiration_policy, attrs);
        return send(200, PROJECTS[id]);
      }
    }

    const listMatch = /^\/api\/v4\/projects\/(\d+)\/job_token_scope\/(allowlist|groups_allowlist)(?:\/(\d+))?$/.exec(p);
    if (listMatch) {
      const id = Number(listMatch[1]);
      const kind = listMatch[2] === 'allowlist' ? 'projects' : 'groups';
      const target = listMatch[3] ? Number(listMatch[3]) : null;
      if (!ALLOW[id]) return send(404, { message: '404 Project Not Found' });
      const list = ALLOW[id][kind];
      if (req.method === 'GET' && target === null) {
        const page = Number(u.searchParams.get('page') || '1');
        const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
        const more = page * PAGE_SIZE < list.length;
        return send(200, slice, { 'X-Next-Page': more ? String(page + 1) : '' });
      }
      if (req.method === 'POST' && target === null) {
        if (id === 4) return send(404, { message: '404 Target Not Found' });
        const newId = kind === 'projects' ? body.target_project_id : body.target_group_id;
        if (id !== 3) {
          list.push(kind === 'projects' ? { id: newId, path_with_namespace: 'kekrop-lab/new' + newId } : { id: newId, web_url: 'http://127.0.0.1/groups/grp' + newId, name: 'Group ' + newId });
        }
        return send(201, { source_project_id: id, target_project_id: newId });
      }
      if (req.method === 'DELETE' && target !== null) {
        if (id !== 3) {
          const i = list.findIndex((e) => e.id === target);
          if (i >= 0) list.splice(i, 1);
        }
        return send(204);
      }
    }
    return send(404, { message: 'not found in stub: ' + req.method + ' ' + p });
  });
});

const listen = () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const useProject = (id) => { process.env.MCP_GITLAB_PROJECT_ID = String(id); };
const mark = () => requestLog.length;
const since = (m) => requestLog.slice(m);
const methods = (m) => since(m).map((r) => r.method);

async function main() {
  const port = await listen();
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  useProject(1);

  const schemaValidate = require(path.join(mcpGitlabDir, 'schema-validate.cjs'));
  const policy = require(path.join(mcpGitlabDir, 'policy.cjs'));

  const regGet = loadTool('container-registry-get.cjs');
  const regSet = loadTool('container-registry-set.cjs');
  const alList = loadTool('job-token-allowlist-list.cjs');
  const alAdd = loadTool('job-token-allowlist-add.cjs');
  const alRemove = loadTool('job-token-allowlist-remove.cjs');
  const polGet = loadTool('registry-cleanup-policy-get.cjs');
  const polSet = loadTool('registry-cleanup-policy-set.cjs');
  const all = [regGet, regSet, alList, alAdd, alRemove, polGet, polSet];

  // ---- every schema is one the server accepts at startup --------------------
  const names = ['container_registry_get', 'container_registry_set', 'job_token_allowlist_list', 'job_token_allowlist_add', 'job_token_allowlist_remove', 'registry_cleanup_policy_get', 'registry_cleanup_policy_set'];
  eq('tool-names', all.map((t) => t.name), names);
  for (const t of all) {
    try {
      schemaValidate.assertSchemaSupported(t.inputSchema, t.name, '');
    } catch (e) {
      fail('schema-supported-' + t.name, e && e.message);
    }
    assertTrue('no-additional-props-' + t.name, t.inputSchema.additionalProperties === false, 'must refuse unknown properties');
  }

  // ---- MCP-ADM-36: Architect-only, absent from every other role's matrix ----
  for (const n of names) {
    assertTrue('architect-only-' + n, policy.ARCHITECT_ONLY_TOOLS && policy.ARCHITECT_ONLY_TOOLS.includes(n), n + ' is not in ARCHITECT_ONLY_TOOLS');
    for (const role of ['coder', 'devops', 'reviewer', 'qa', 'runner', 'tech-writer']) {
      const verdict = policy.checkToolPermission(role, n, {}, {});
      assertTrue('role-denied-' + role + '-' + n, verdict.ok === false && verdict.rule === 'permission', n + ' must be refused for ' + role + ': ' + JSON.stringify(verdict));
    }
    assertTrue('architect-allowed-' + n, policy.checkToolPermission('architect', n, {}, {}).ok === true, n + ' must be allowed for the architect');
    assertTrue('not-a-read-tool-' + n, !policy.READ_TOOLS || !policy.READ_TOOLS.includes(n), n + ' must not be a READ_TOOLS member');
  }

  // ---- container_registry_get (MCP-ADM-29) ----------------------------------
  let m = mark();
  let r = await regGet.handler({});
  assertTrue('reg-get-ok', r.isError === false, JSON.stringify(r));
  eq('reg-get-exact-field', JSON.parse(textOf(r)), { container_registry_access_level: 'private' });
  eq('reg-get-one-get', methods(m), ['GET']);
  assertTrue('reg-get-extra-arg-refused', schemaValidate.validateToolArgs(regGet, { x: 1 }).ok === false, 'an argument must be refused');

  // ---- container_registry_set (MCP-ADM-30, MCP-ADM-33) ------------------------
  m = mark();
  r = await regSet.handler({ container_registry_access_level: 'public' });
  assertTrue('reg-set-bad-vocab-refused', r.isError === true && textOf(r).indexOf('container_registry_access_level') !== -1, JSON.stringify(r));
  r = await regSet.handler({});
  assertTrue('reg-set-missing-refused', r.isError === true, JSON.stringify(r));
  eq('reg-set-refusals-no-network', since(m).length, 0);
  assertTrue('reg-set-required-in-schema', schemaValidate.validateToolArgs(regSet, {}).ok === false, 'the schema must require the level');

  r = await regSet.handler({ container_registry_access_level: 'enabled' });
  assertTrue('reg-set-ok', r.isError === false, JSON.stringify(r));
  eq('reg-set-before-after', (({ before, after }) => ({ before, after }))(JSON.parse(textOf(r))), { before: 'private', after: 'enabled' });
  eq('reg-set-get-put-get', methods(m), ['GET', 'PUT', 'GET']);
  eq('reg-set-body-only-level', since(m)[1].body, { container_registry_access_level: 'enabled' });

  useProject(3);
  r = await regSet.handler({ container_registry_access_level: 'disabled' });
  assertTrue('reg-set-mismatch-refused', r.isError === true, 'a write whose read-back disagrees must be refused: ' + JSON.stringify(r));
  for (const s of ['before=', 'requested=', 'after=']) assertTrue('reg-set-mismatch-' + s, textOf(r).indexOf(s) !== -1, 'refusal lacks ' + s + ': ' + textOf(r));
  useProject(2);
  m = mark();
  r = await regSet.handler({ container_registry_access_level: 'enabled' });
  assertTrue('reg-set-unreachable-refused', r.isError === true, JSON.stringify(r));
  assertTrue('reg-set-unreachable-no-put', methods(m).indexOf('PUT') === -1, 'no write after a failed before-read');
  useProject(1);

  // ---- job_token_allowlist_list (MCP-ADM-31) ----------------------------------
  m = mark();
  r = await alList.handler({});
  assertTrue('al-list-ok', r.isError === false, JSON.stringify(r));
  eq('al-list-entries', JSON.parse(textOf(r)).entries, [
    { kind: 'project', id: 10, path: 'kekrop-lab/a' },
    { kind: 'project', id: 11, path: 'kekrop-lab/b' },
    { kind: 'project', id: 12, path: 'kekrop-lab/c' },
    { kind: 'group', id: 20, path: 'kekrop-lab' },
  ]);
  assertTrue('al-list-all-pages', since(m).filter((x) => /\/allowlist$/.test(x.path)).length === 2, 'the projects list must be read across both pages: ' + JSON.stringify(since(m).map((x) => x.path)));
  assertTrue('al-list-reads-only', methods(m).every((x) => x === 'GET'), 'the list must never write');
  for (const e of JSON.parse(textOf(r)).entries) {
    assertTrue('al-list-path-defined-' + e.kind + e.id, typeof e.path === 'string' && e.path !== '', 'every entry needs a non-empty path: ' + JSON.stringify(e));
  }
  useProject(4);
  r = await alList.handler({});
  eq('al-list-empty', JSON.parse(textOf(r)), { entries: [] });
  assertTrue('al-list-empty-not-error', r.isError === false, JSON.stringify(r));
  // Group path derivation: nested web_url path, also under a relative URL root; a display name is never a path.
  ALLOW[4].groups = [{ id: 50, web_url: 'http://127.0.0.1/groups/a/b', name: 'B' }, { id: 51, web_url: 'http://127.0.0.1/gitlab/groups/a/b', name: 'B' }];
  r = await alList.handler({});
  eq('al-list-group-path-derivation', JSON.parse(textOf(r)).entries.map((e) => e.path), ['a/b', 'a/b']);
  for (const [id, group] of [[52, { id: 52, name: 'OnlyName' }], [53, { id: 53 }], [54, { id: 54, web_url: 'http://127.0.0.1/some/other', name: 'X' }]]) {
    ALLOW[4].groups = [group];
    r = await alList.handler({});
    assertTrue('al-list-group-no-path-refused-' + id, r.isError === true && new RegExp(String(id)).test(textOf(r)), 'an entry with no derivable path must be refused, never named by its display name: ' + JSON.stringify(r));
  }
  ALLOW[4].groups = [];
  ALLOW[4].projects = [{ id: 60, name_with_namespace: 'Lab / Project' }];
  r = await alList.handler({});
  assertTrue('al-list-project-no-path-refused', r.isError === true && /60/.test(textOf(r)), 'a project with only a display name must be refused: ' + JSON.stringify(r));
  ALLOW[4].projects = [];
  useProject(1);

  // ---- add / remove validation (MCP-ADM-32), no network -----------------------
  m = mark();
  for (const tool of [alAdd, alRemove]) {
    r = await tool.handler({});
    assertTrue('al-neither-refused-' + tool.name, r.isError === true && /exactly one/.test(textOf(r)), JSON.stringify(r));
    r = await tool.handler({ targetProjectId: 5, targetGroupId: 6 });
    assertTrue('al-both-refused-' + tool.name, r.isError === true && /exactly one/.test(textOf(r)), JSON.stringify(r));
    r = await tool.handler({ targetGroupId: 0 });
    assertTrue('al-zero-refused-' + tool.name, r.isError === true && /targetGroupId/.test(textOf(r)), JSON.stringify(r));
    r = await tool.handler({ targetProjectId: 'abc' });
    assertTrue('al-nonint-refused-' + tool.name, r.isError === true && /targetProjectId/.test(textOf(r)), JSON.stringify(r));
    assertTrue('al-extra-arg-refused-' + tool.name, schemaValidate.validateToolArgs(tool, { targetGroupId: 5, other: 1 }).ok === false, 'unknown key must be refused');
  }
  eq('al-validation-no-network', since(m).length, 0);

  // ---- add: one group, one project, duplicate refused ---------------------------
  m = mark();
  r = await alAdd.handler({ targetGroupId: 30 });
  assertTrue('al-add-group-ok', r.isError === false, JSON.stringify(r));
  let out = JSON.parse(textOf(r));
  assertTrue('al-add-group-listed', out.after.some((e) => e.kind === 'group' && e.id === 30), JSON.stringify(out.after));
  eq('al-add-group-others-unchanged', out.after.length, out.before.length + 1);
  const post = since(m).filter((x) => x.method === 'POST');
  eq('al-add-group-one-post', post.map((x) => [x.path, x.body]), [['/api/v4/projects/1/job_token_scope/groups_allowlist', { target_group_id: 30 }]]);
  r = await alAdd.handler({ targetProjectId: 31 });
  assertTrue('al-add-project-ok', r.isError === false, JSON.stringify(r));
  assertTrue('al-add-project-listed', JSON.parse(textOf(r)).after.some((e) => e.kind === 'project' && e.id === 31), textOf(r));

  m = mark();
  r = await alAdd.handler({ targetGroupId: 30 });
  assertTrue('al-add-duplicate-refused', r.isError === true && /already/.test(textOf(r)) && /30/.test(textOf(r)), JSON.stringify(r));
  assertTrue('al-add-duplicate-no-write', methods(m).every((x) => x === 'GET'), 'a duplicate add must not write');

  // ---- remove: one entry, absent refused, others untouched ----------------------
  m = mark();
  r = await alRemove.handler({ targetProjectId: 11 });
  assertTrue('al-remove-ok', r.isError === false, JSON.stringify(r));
  out = JSON.parse(textOf(r));
  assertTrue('al-remove-gone', !out.after.some((e) => e.kind === 'project' && e.id === 11), JSON.stringify(out.after));
  eq('al-remove-others-unchanged', out.after.length, out.before.length - 1);
  eq('al-remove-one-delete', since(m).filter((x) => x.method === 'DELETE').map((x) => x.path), ['/api/v4/projects/1/job_token_scope/allowlist/11']);
  m = mark();
  r = await alRemove.handler({ targetProjectId: 11 });
  assertTrue('al-remove-absent-refused', r.isError === true && /not on the allowlist/.test(textOf(r)) && /11/.test(textOf(r)), JSON.stringify(r));
  assertTrue('al-remove-absent-no-write', methods(m).every((x) => x === 'GET'), 'an absent remove must not write');
  // A project id and a group id are different entries: 20 is a group, never a project.
  r = await alRemove.handler({ targetProjectId: 20 });
  assertTrue('al-remove-kind-distinct', r.isError === true, JSON.stringify(r));

  // ---- instance reason for an unknown target, and a disagreeing read-back -------
  useProject(4);
  r = await alAdd.handler({ targetGroupId: 999 });
  assertTrue('al-add-unknown-refused', r.isError === true && /404/.test(textOf(r)), 'the instance\'s own refusal must surface: ' + JSON.stringify(r));
  useProject(3);
  r = await alAdd.handler({ targetGroupId: 40 });
  assertTrue('al-add-mismatch-refused', r.isError === true, 'an add the read-back does not show must be refused: ' + JSON.stringify(r));
  for (const s of ['before=', 'requested=', 'after=']) assertTrue('al-add-mismatch-' + s, textOf(r).indexOf(s) !== -1, 'refusal lacks ' + s + ': ' + textOf(r));
  r = await alRemove.handler({ targetProjectId: 10 });
  assertTrue('al-remove-mismatch-refused', r.isError === true && textOf(r).indexOf('after=') !== -1, 'a remove the read-back does not show must be refused: ' + JSON.stringify(r));
  useProject(1);

  // ---- registry_cleanup_policy_get (MCP-ADM-34) --------------------------------
  m = mark();
  r = await polGet.handler({});
  assertTrue('pol-get-ok', r.isError === false, JSON.stringify(r));
  eq('pol-get-fields', JSON.parse(textOf(r)), { enabled: false, cadence: '7d', keep_n: 10, older_than: '30d', name_regex: null, name_regex_keep: null });
  eq('pol-get-one-get', methods(m), ['GET']);
  const savedPolicy = PROJECTS[4].container_expiration_policy;
  delete PROJECTS[4].container_expiration_policy.keep_n;
  useProject(4);
  r = await polGet.handler({});
  assertTrue('pol-get-omitted-absent', !Object.prototype.hasOwnProperty.call(JSON.parse(textOf(r)), 'keep_n'), 'an omitted field must stay absent: ' + textOf(r));
  PROJECTS[4].container_expiration_policy = savedPolicy;
  useProject(1);

  // ---- registry_cleanup_policy_set (MCP-ADM-35, MCP-ADM-33) ---------------------
  m = mark();
  const bad = [
    [{}, 'nothing named'],
    [{ cadence: '2d' }, 'cadence'],
    [{ keep_n: 7 }, 'keep_n'],
    [{ older_than: '1d' }, 'older_than'],
    [{ enabled: 'yes' }, 'enabled'],
    [{ name_regex: '' }, 'name_regex'],
    [{ name_regex_keep: 5 }, 'name_regex_keep'],
  ];
  for (const [args, label] of bad) {
    r = await polSet.handler(args);
    assertTrue('pol-set-refused-' + label, r.isError === true, JSON.stringify(r));
    if (label !== 'nothing named') assertTrue('pol-set-names-field-' + label, textOf(r).indexOf(label) !== -1, textOf(r));
  }
  eq('pol-set-refusals-no-network', since(m).length, 0);
  assertTrue('pol-set-unknown-key-refused', schemaValidate.validateToolArgs(polSet, { cadence: '7d', bogus: 1 }).ok === false, 'unrecognized key must be refused');

  m = mark();
  r = await polSet.handler({ enabled: true, keep_n: 25 });
  assertTrue('pol-set-ok', r.isError === false, JSON.stringify(r));
  out = JSON.parse(textOf(r));
  eq('pol-set-changed', out.changed.slice().sort(), ['enabled', 'keep_n']);
  assertTrue('pol-set-before-after', out.before.enabled === false && out.after.enabled === true && out.before.keep_n === 10 && out.after.keep_n === 25, textOf(r));
  eq('pol-set-untouched-field', out.after.cadence, '7d');
  eq('pol-set-get-put-get', methods(m), ['GET', 'PUT', 'GET']);
  eq('pol-set-body-only-named', since(m)[1].body, { container_expiration_policy_attributes: { enabled: true, keep_n: 25 } });

  useProject(3);
  r = await polSet.handler({ cadence: '14d' });
  assertTrue('pol-set-mismatch-refused', r.isError === true && /cadence/.test(textOf(r)), 'a field that fails to land must be refused: ' + JSON.stringify(r));
  for (const s of ['before=', 'requested=', 'after=']) assertTrue('pol-set-mismatch-' + s, textOf(r).indexOf(s) !== -1, 'refusal lacks ' + s + ': ' + textOf(r));
  useProject(1);

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-registry-settings.test.sh cases passed (container_registry_get/_set: exact field, vocabulary ' +
      'refusal with no network call, GET-PUT-GET with a before/after shape, a sticky read-back refused; ' +
      'job_token_allowlist_list/_add/_remove: multi-page read of groups and projects, exactly-one-target refusals, ' +
      'duplicate add and absent remove refused without a write, an unknown target refused with the instance reason, ' +
      'a disagreeing read-back refused; registry_cleanup_policy_get/_set: exact fields, omitted field absent, ' +
      'per-field validation with no network call, only named fields sent, a sticky read-back refused; ' +
      'all seven Architect-only)\n',
  );
}

main().catch((e) => {
  // Close the stub too, or the open listener keeps the process alive after a crash.
  server.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" MCP_GITLAB_DIR="$MCP_GITLAB_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"

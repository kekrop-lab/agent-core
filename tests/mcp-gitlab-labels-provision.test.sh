#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/labels.cjs and its two tool modules,
# tools/labels-ensure.cjs ("labels_ensure") and tools/label-create.cjs
# ("label_create") (#261, child of the mcp-gitlab server Issue #248). Same
# shape and spirit as tests/mcp-gitlab-client.test.sh and
# tests/mcp-gitlab-server.test.sh: deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
# Runs against the WORKING TREE copy of tooling/mcp-gitlab/, not a vendored
# one. Its test file is picked up by the shared `tests-core` CI job
# (#250) with no further wiring — this Task adds no CI job and edits
# neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) and a throwaway PAT file is written into a scratch
# directory, exactly like tests/mcp-gitlab-client.test.sh's own stub. The
# actual assertions live in a small Node runner for the same reason that
# file gives: byte/JSON-level checks are the wrong job for POSIX sh+curl.
#
# Four cases, per #261's own Oracle line, plus rework-round additions
# (MR !279 round 1, Major + Critical — client-side "same name" was
# case-sensitive, and a POST-caught collision threw instead of refusing; MR
# !279 round 2, Major — the case-insensitive collision pre-check in
# `createUserLabel` itself was untested against a genuine non-structural
# label):
#   1. labels_ensure against an EMPTY stub project: creates every one of the
#      19 mandatory labels plus one requested repo::* label, and nothing
#      else — asserted both from the tool's own JSON report and from what
#      the stub actually received.
#   2. Idempotency: calling labels_ensure a SECOND time against the now
#      fully-populated stub creates nothing (created=[], alreadyExisted =
#      every label) and issues NO further POST at all — an already-present
#      label is left completely untouched, never re-sent.
#   3. label_create refuses every structural-family name it is tried
#      against (kind::, status::, issue::, repo::, and the fixed signalling
#      names) without ever calling POST, then succeeds for a genuine user
#      label ("module::server") and refuses a SECOND attempt at that same
#      name as a name collision.
#   3a. label_create ALSO refuses CASE-VARIED structural look-alikes
#      ("Kind::Chore", "Status::Review", "BLOCKED", "REPO::agent-core",
#      "Handoff::Done") the exact same way — without ever calling POST —
#      because this module's own policy treats a case-varied near-duplicate
#      of a structural name as the same confusion it exists to prevent, even
#      though GitLab itself treats case-varied label names as distinct
#      (measured live against this instance, MR !279 round 2).
#   3d. label_create ALSO refuses a case-varied, whitespace-padded collision
#      against a genuine NON-STRUCTURAL user label ("  MODULE::SERVER  "
#      after "module::server") — without ever calling POST, and without
#      touching the original label. Unlike 3a, this exercises
#      `createUserLabel`'s OWN collision pre-check (not
#      `isStructuralLabelName`), the gap a mutation test proved untested in
#      MR !279 round 2 (reverting that pre-check's normalization to a bare
#      `===` left the whole suite green until this case was added).
#   3b. label_create honours a collision GitLab itself catches at POST time
#      — one the client-side pre-check could not have seen, because the
#      stub's own GET label list never lists the name being created — as
#      the SAME refuse('name-collision', ...) shape a pre-check collision
#      already produces, never an uncaught transport-level error. Models
#      the race a pre-check-then-POST can never close atomically.
#   4. "No delete, no rename, ever" is asserted against the SERVER'S OWN
#      advertised tool list (a real server.cjs subprocess, its real,
#      unmodified tools/ directory, driven over stdio) — never by probing
#      for a runtime error. labels_ensure and label_create are both
#      present. A DENYLIST is checked against EVERY advertised tool name
#      (fails CLOSED by default), exempting only the known-legitimate
#      delete/remove/rename-shaped names on record (branch_delete), each
#      with a one-line reason at the exemption site (#593: milestone_rename
#      was removed from this exemption set the same change it was removed
#      from the server — its replacement, milestone_update, does not match
#      the dangerous-name pattern at all, so it needs no exemption). This
#      replaced an inclusion scan over "tool modules that
#      require labels.cjs", which failed OPEN against a future
#      label-destroying tool that does not reuse labels.cjs (MR !282 round
#      3, proven with a throwaway tools/label-purge.cjs exporting
#      `label_delete` that requires ../gitlab.cjs directly).
#
# Usage: sh tests/mcp-gitlab-labels-provision.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-WI-16 — label_create refuses structural names and collisions
#   MCP-MR-37 — review::bug-confirmed is in the label vocabulary; labels_ensure creates only it in an already provisioned project
#   MCPT-15 - labels_ensure creates every missing mandatory label and touches no existing one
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
LABELS_MODULE="$MCP_DIR/labels.cjs"
ENSURE_TOOL="$MCP_DIR/tools/labels-ensure.cjs"
CREATE_TOOL="$MCP_DIR/tools/label-create.cjs"
SERVER="$MCP_DIR/server.cjs"

[ -f "$LABELS_MODULE" ] || { echo "ERROR: labels module not found at $LABELS_MODULE" >&2; exit 1; }
[ -f "$ENSURE_TOOL" ] || { echo "ERROR: labels_ensure tool not found at $ENSURE_TOOL" >&2; exit 1; }
[ -f "$CREATE_TOOL" ] || { echo "ERROR: label_create tool not found at $CREATE_TOOL" >&2; exit 1; }
[ -f "$SERVER" ] || { echo "ERROR: server script not found at $SERVER" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-labels-provision-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# agent-core Task #578: MCP_GITLAB_PROJECT_CONFIG is now mandatory for the
# REAL server.cjs subprocess this file drives (line ~452). This file is not
# about project-config behaviour at all, so a single minimal, valid fixture
# is exported here, once.
PROJECT_CONFIG_FIXTURE="$WORK_DIR/project-config.json"
cat > "$PROJECT_CONFIG_FIXTURE" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 1,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": {},
  "naming": {}
}
EOF
MCP_GITLAB_PROJECT_CONFIG="$PROJECT_CONFIG_FIXTURE"
export MCP_GITLAB_PROJECT_CONFIG

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (the python-c-backtick hint's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way tests/mcp-gitlab-client.test.sh's own runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const labelsModulePath = process.env.LABELS_MODULE_PATH;
const ensureToolPath = process.env.ENSURE_TOOL_PATH;
const createToolPath = process.env.CREATE_TOOL_PATH;
const serverPath = process.env.SERVER_PATH;
const workDir = process.env.WORK_DIR;

const labels = require(labelsModulePath);
const ensureTool = require(ensureToolPath);
const createTool = require(createToolPath);

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const TOKEN = 'test-stub-token-do-not-use-1234567890';
// A real policy.cjs ROLES value — labels_ensure/label_create now resolve
// role/host/projectId/secretsDir (and labels_ensure's own repo::* label)
// from the session's own environment (../context.cjs), never a
// "tools/call" argument (#258, session identity).
const ROLE = 'coder';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), TOKEN + '\n', 'utf8');

let failCount = 0;
const failures = [];

function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}

function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

// ---- stub GitLab server -------------------------------------------------
// State: a Map of label name -> {name, color, description}, plus a running
// count of every POST this stub has ever received (used to assert that an
// idempotent second run, and every refused label_create attempt, issue NO
// further write call at all).
let existingLabels = new Map();
let postCount = 0;
const PROJECT_ID = 1;

// A name the stub deliberately NEVER lists in its GET response (so
// labels.cjs's own pre-check sees a clean slate) but ALWAYS rejects on POST
// as already taken — modelling a race a pre-check-then-POST can never close
// atomically (another writer created the same name in the window between
// the GET and this POST). See Case 3b below.
const RACE_COLLISION_NAME = 'race::server-caught-collision';

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;

    if (req.method === 'GET' && pathname === `/api/v4/projects/${PROJECT_ID}/labels`) {
      const page = Number(urlObj.searchParams.get('page') || '1');
      const perPage = Number(urlObj.searchParams.get('per_page') || '100');
      const all = Array.from(existingLabels.values());
      const start = (page - 1) * perPage;
      const batch = all.slice(start, start + perPage);
      // TASK #343: fetchExistingLabelNames delegates onto gitlab.cjs's
      // restPaginated, which now reads X-Next-Page (never batch length) to
      // decide "last page" — computed fresh from the current label count on
      // every request, since existingLabels can grow mid-test.
      const totalPages = Math.max(1, Math.ceil(all.length / perPage));
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'X-Next-Page': page < totalPages ? String(page + 1) : '',
      });
      res.end(JSON.stringify(batch));
      return;
    }

    if (req.method === 'POST' && pathname === `/api/v4/projects/${PROJECT_ID}/labels`) {
      postCount += 1;
      let parsed = {};
      try {
        parsed = JSON.parse(bodyText);
      } catch (e) {
        parsed = {};
      }
      if (existingLabels.has(parsed.name) || parsed.name === RACE_COLLISION_NAME) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ message: ['Title has already been taken'] }));
        return;
      }
      const created = { id: existingLabels.size + 1, name: parsed.name, color: parsed.color, description: parsed.description };
      existingLabels.set(parsed.name, created);
      res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(created));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ message: 'not found in stub' }));
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();
  const host = 'http://127.0.0.1:' + port;
  // Connection facts (plus labels_ensure's own repo::* label) go through the
  // environment now (../context.cjs), never a "tools/call" argument (#258)
  // — "baseArgs" stays an empty object purely so every existing
  // "Object.assign({}, baseArgs, {...})" call site below keeps working
  // unchanged.
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_REPO_LABEL = 'repo::agent-core';
  // #684: label_create now reads the project config (a module::* name is
  // checked against "noModules"), cached once per process like the server's
  // own main() does at startup.
  require(path.join(path.dirname(labelsModulePath), 'context.cjs')).loadAndCacheProjectConfig();
  const baseArgs = {};

  const totalMandatory = labels.mandatoryLabelSpecs().length;

  // ---- Case 1: labels_ensure against an empty project -------------------
  const run1 = await ensureTool.handler(Object.assign({}, baseArgs, {}));
  assertTrue('run1-not-error', run1.isError === false, 'run1 unexpectedly refused: ' + JSON.stringify(run1));
  const run1Report = JSON.parse(run1.content[0].text.split('\n')[1]);
  assertTrue(
    'run1-created-all-mandatory-plus-repo',
    run1Report.created.length === totalMandatory + 1,
    'expected ' + (totalMandatory + 1) + ' created, got ' + run1Report.created.length + ': ' + JSON.stringify(run1Report.created),
  );
  assertTrue('run1-already-existed-empty', run1Report.alreadyExisted.length === 0, 'expected no pre-existing labels on a fresh stub');
  assertTrue('run1-total-includes-repo', run1Report.total === totalMandatory + 1, 'total=' + run1Report.total);
  assertTrue('run1-repo-label-created', existingLabels.has('repo::agent-core'), 'repo::agent-core was not created on the stub');
  for (const spec of labels.mandatoryLabelSpecs()) {
    assertTrue('run1-stub-has-' + spec.name, existingLabels.has(spec.name), spec.name + ' missing from stub after run1');
  }
  assertTrue('MCP-POL-9: run1-provisioned-kind-change', existingLabels.has('kind::change'), 'kind::change missing from stub after run1');
  const postCountAfterRun1 = postCount;
  assertTrue(
    'run1-post-count-matches-created',
    postCountAfterRun1 === totalMandatory + 1,
    'expected ' + (totalMandatory + 1) + ' POSTs, stub received ' + postCountAfterRun1,
  );

  // ---- Case 2: idempotency — a second run creates nothing, POSTs nothing
  const run2 = await ensureTool.handler(Object.assign({}, baseArgs, {}));
  assertTrue('run2-not-error', run2.isError === false, 'run2 unexpectedly refused: ' + JSON.stringify(run2));
  const run2Report = JSON.parse(run2.content[0].text.split('\n')[1]);
  assertTrue('run2-created-nothing', run2Report.created.length === 0, 'run2 created: ' + JSON.stringify(run2Report.created));
  assertTrue(
    'run2-already-existed-all',
    run2Report.alreadyExisted.length === totalMandatory + 1,
    'run2 alreadyExisted count=' + run2Report.alreadyExisted.length,
  );
  assertTrue(
    'run2-issued-no-post',
    postCount === postCountAfterRun1,
    'idempotent second run issued ' + (postCount - postCountAfterRun1) + ' additional POST(s)',
  );

  // ---- Case 2b: MCP-POL-9 — a project that already has the other kind labels gets just kind::change
  existingLabels.delete('kind::change');
  const run3 = await ensureTool.handler(Object.assign({}, baseArgs, {}));
  assertTrue('MCP-POL-9: run3-not-error', run3.isError === false, JSON.stringify(run3));
  const run3Report = JSON.parse(run3.content[0].text.split('\n')[1]);
  assertTrue(
    'MCP-POL-9: run3-creates-only-kind-change',
    run3Report.created.length === 1 && run3Report.created[0] === 'kind::change',
    'created=' + JSON.stringify(run3Report.created),
  );
  for (const name of ['kind::chore', 'kind::feature', 'kind::bug']) {
    assertTrue('MCP-POL-9: run3-already-existed-' + name, run3Report.alreadyExisted.includes(name), JSON.stringify(run3Report.alreadyExisted));
  }
  assertTrue('MCP-POL-9: run3-kind-change-back-on-stub', existingLabels.has('kind::change'), 'kind::change not re-created');

  // ---- Case 2c: MCP-MR-37 — a project provisioned before review::bug-confirmed gets only that label
  assertTrue('MCP-MR-37: catalogue-has-bug-confirmed', labels.mandatoryLabelSpecs().some((s) => s.name === 'review::bug-confirmed'), 'review::bug-confirmed is not in the mandatory catalogue');
  existingLabels.delete('review::bug-confirmed');
  const postsBeforeRun4 = postCount;
  const run4 = await ensureTool.handler(Object.assign({}, baseArgs, {}));
  assertTrue('MCP-MR-37: run4-not-error', run4.isError === false, JSON.stringify(run4));
  const run4Report = JSON.parse(run4.content[0].text.split('\n')[1]);
  assertTrue(
    'MCP-MR-37: run4-creates-only-bug-confirmed',
    run4Report.created.length === 1 && run4Report.created[0] === 'review::bug-confirmed' && postCount === postsBeforeRun4 + 1,
    'created=' + JSON.stringify(run4Report.created) + ' posts=' + (postCount - postsBeforeRun4),
  );
  assertTrue('MCP-MR-37: run4-bug-confirmed-back-on-stub', existingLabels.has('review::bug-confirmed'), 'review::bug-confirmed not re-created');

  // ---- Case 3a: label_create refuses every structural-family name -------
  const structuralNames = [
    'kind::extra',
    'status::backlog',
    'issue::backlog',
    'repo::other-project',
    'handoff::done',
    'handoff::answered',
    'handoff::question', // #567
    'qa::passed',
    'review::approved',
    'review::not-applicable',
    'blocked',
    'follow-up',
  ];
  for (const name of structuralNames) {
    const before = postCount;
    const wasPresentBefore = existingLabels.has(name);
    // eslint-disable-next-line no-await-in-loop
    const res = await createTool.handler(Object.assign({}, baseArgs, { name, color: '#123456' }));
    assertTrue('refuse-structural-' + name + '-is-error', res.isError === true, 'expected refusal for ' + name);
    assertTrue(
      'refuse-structural-' + name + '-names-family',
      /structural/i.test(res.content[0].text),
      'refusal did not name the structural family: ' + res.content[0].text,
    );
    assertTrue(
      'refuse-structural-' + name + '-no-post',
      postCount === before,
      'a refused structural-family create still issued a POST for ' + name,
    );
    // A refusal must never change the stub's state either way: a name
    // already provisioned by run1 (e.g. status::backlog) stays present, and
    // one that was never mandatory (e.g. kind::extra, repo::other-project)
    // stays absent.
    assertTrue(
      'refuse-structural-' + name + '-state-unchanged',
      existingLabels.has(name) === wasPresentBefore,
      'refusing to create ' + name + ' changed its presence on the stub',
    );
  }

  // ---- Case 3a-bis: label_create ALSO refuses CASE-VARIED structural ----
  // ---- look-alikes (MR !279, Major) — a client-side "same name" check
  // ---- narrower than the server's own let these slip through as ordinary
  // ---- user labels; they must be refused exactly like their canonical
  // ---- spelling, and without ever calling POST either.
  const caseVariedStructuralNames = ['Kind::Chore', 'Status::Review', 'BLOCKED', 'REPO::agent-core', 'Handoff::Done'];
  for (const name of caseVariedStructuralNames) {
    const before = postCount;
    // eslint-disable-next-line no-await-in-loop
    const res = await createTool.handler(Object.assign({}, baseArgs, { name, color: '#123456' }));
    assertTrue('refuse-case-varied-' + name + '-is-error', res.isError === true, 'expected refusal for ' + name);
    assertTrue(
      'refuse-case-varied-' + name + '-names-family',
      /structural/i.test(res.content[0].text),
      'refusal did not name the structural family: ' + res.content[0].text,
    );
    assertTrue(
      'refuse-case-varied-' + name + '-no-post',
      postCount === before,
      'a refused case-varied structural-family create still issued a POST for ' + name,
    );
    assertTrue(
      'refuse-case-varied-' + name + '-not-created',
      !existingLabels.has(name),
      'a refused case-varied structural-family create still appears on the stub as ' + name,
    );
  }

  // ---- Case 3b: label_create succeeds for a genuine user label ----------
  const userLabelResult = await createTool.handler(
    Object.assign({}, baseArgs, { name: 'module::server', color: '#00FF00', description: 'server module' }),
  );
  assertTrue('user-label-created', userLabelResult.isError === false, 'unexpected refusal: ' + JSON.stringify(userLabelResult));
  assertTrue('user-label-on-stub', existingLabels.has('module::server'), 'module::server missing from stub after creation');

  // ---- Case 3c: label_create refuses a name collision on retry ----------
  const collisionResult = await createTool.handler(
    Object.assign({}, baseArgs, { name: 'module::server', color: '#FFFFFF', description: 'different colour' }),
  );
  assertTrue('collision-is-error', collisionResult.isError === true, 'expected a name-collision refusal');
  assertTrue(
    'collision-names-conflict',
    /already exists/i.test(collisionResult.content[0].text),
    'refusal did not name the collision: ' + collisionResult.content[0].text,
  );
  assertTrue(
    'collision-does-not-overwrite',
    existingLabels.get('module::server').color === '#00FF00',
    'a refused collision retry silently overwrote the existing label\'s colour',
  );

  // ---- Case 3d: label_create refuses a CASE-VARIED, WHITESPACE-PADDED -----
  // ---- collision against a genuine NON-STRUCTURAL user label (MR !279,
  // ---- Major, round 2) — the case-varied loop above (3a-bis) only ever
  // ---- exercises structural-family look-alikes, refused earlier by
  // ---- `isStructuralLabelName` without ever reaching this function's own
  // ---- collision pre-check; this is the first case that actually drives
  // ---- `createUserLabel`'s own `name.trim().toLowerCase()` comparison
  // ---- (labels.cjs ~line 434) against a name it must catch on its own.
  // ---- Confirmed live on this GitLab instance (Reviewer, MR !279): the
  // ---- server itself does NOT collapse case (two case-varied POSTs both
  // ---- answered 201) — so a regression here creates a real, server-visible
  // ---- duplicate-looking label that neither GitLab nor this suite's other
  // ---- cases would ever catch.
  const caseVariedCollisionName = '  MODULE::SERVER  ';
  const beforeCaseVariedCollision = postCount;
  const caseVariedCollisionResult = await createTool.handler(
    Object.assign({}, baseArgs, { name: caseVariedCollisionName, color: '#111111', description: 'case-varied duplicate attempt' }),
  );
  assertTrue(
    'case-varied-collision-is-error',
    caseVariedCollisionResult.isError === true,
    'expected a name-collision refusal for a case-varied/whitespace-padded duplicate of "module::server", got: ' +
      JSON.stringify(caseVariedCollisionResult),
  );
  assertTrue(
    'case-varied-collision-names-conflict',
    /already exists/i.test(caseVariedCollisionResult.content[0].text),
    'refusal did not name the collision: ' + caseVariedCollisionResult.content[0].text,
  );
  assertTrue(
    'case-varied-collision-no-post',
    postCount === beforeCaseVariedCollision,
    'a refused case-varied collision still issued a POST',
  );
  assertTrue(
    'case-varied-collision-not-added',
    !existingLabels.has(caseVariedCollisionName),
    'a refused case-varied collision still appears on the stub under its own casing',
  );
  assertTrue(
    'case-varied-collision-does-not-overwrite',
    existingLabels.get('module::server').color === '#00FF00',
    'a refused case-varied collision silently overwrote the existing label\'s colour',
  );

  // ---- Case 3b (server-caught collision, MR !279 Critical): a collision --
  // GitLab itself catches on POST, one the client-side pre-check could not
  // have seen because the stub's own GET label list never lists this name
  // — must come back as the SAME refuse('name-collision', ...) shape a
  // pre-check collision already produces, never an uncaught
  // GitlabRequestError reaching the caller as a transport-level failure.
  assertTrue(
    'race-name-not-precheck-visible',
    !existingLabels.has(RACE_COLLISION_NAME),
    'test setup: the race-collision name must stay invisible to the pre-check GET',
  );
  const raceResult = await createTool.handler(Object.assign({}, baseArgs, { name: RACE_COLLISION_NAME, color: '#654321' }));
  assertTrue(
    'race-collision-is-error',
    raceResult.isError === true,
    'expected a name-collision refusal for a collision the pre-check could not see, got: ' + JSON.stringify(raceResult),
  );
  assertTrue(
    'race-collision-names-conflict',
    /already exists/i.test(raceResult.content[0].text),
    'refusal did not name the collision: ' + raceResult.content[0].text,
  );
  assertTrue(
    'race-collision-not-added',
    !existingLabels.has(RACE_COLLISION_NAME),
    'a refused server-caught collision still appears created on the stub',
  );

  server.close();

  // ---- Case 4: no delete/rename tool exists — checked against the -------
  // ---- SERVER'S OWN advertised tool list, never a runtime error ---------
  const listRequest = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }) + '\n';
  // tools/list is role-filtered (#731); this case scans the WHOLE registry, which only the full-access architect is served.
  const spawned = spawnSync(process.execPath, [serverPath], { input: listRequest, encoding: 'utf8', env: Object.assign({}, process.env, { MCP_GITLAB_ROLE: 'architect' }) });
  assertTrue('server-subprocess-clean-exit', spawned.status === 0, 'server.cjs exited ' + spawned.status + ', stderr: ' + spawned.stderr);
  let toolsListFrame = null;
  try {
    toolsListFrame = JSON.parse(spawned.stdout.trim().split('\n')[0]);
  } catch (e) {
    fail('server-subprocess-stdout-parses', 'could not parse tools/list frame: ' + spawned.stdout);
  }
  const toolNames =
    toolsListFrame && toolsListFrame.result && Array.isArray(toolsListFrame.result.tools)
      ? toolsListFrame.result.tools.map((t) => t.name)
      : [];
  assertTrue('advertised-tools-include-labels-ensure', toolNames.includes('labels_ensure'), 'advertised tools: ' + JSON.stringify(toolNames));
  assertTrue('advertised-tools-include-label-create', toolNames.includes('label_create'), 'advertised tools: ' + JSON.stringify(toolNames));

  // #261's own guarantee is scoped to LABELS ("never destroy a label"), but
  // this case checks EVERY tool the server advertises, not just the ones
  // that happen to require labels.cjs today (MR !282 round 3): an inclusion
  // scan over "modules that require labels.cjs" fails OPEN against a future
  // label-destroying tool that simply does not reuse that module (proven by
  // the Reviewer's own throwaway tools/label-purge.cjs, which exports
  // `label_delete` and requires ../gitlab.cjs directly). A denylist over
  // EVERY advertised name fails CLOSED instead: any new delete/remove/
  // rename-shaped name is refused by default unless explicitly exempted
  // below, one line per exemption, naming the reason it is legitimate.
  const dangerousNamePattern = /delete|remove|rename/i;
  // Exemptions — deliberate, reviewed, one line each. Adding a name here
  // must feel like a decision, not a formality.
  const exemptDangerousNames = new Set([
    'branch_delete', // branch cleanup after merge — correct, unrelated to labels
    'label_remove', // #253: unassigns a USER label from one item (add_labels/remove_labels), never deletes or
    // renames the label object itself — the label keeps existing and keeps its history; refuses every
    // structural family up front (tools/lib/user-label-guard.cjs), so it can never touch what labels_ensure
    // provisions either.
    'tag_delete', // #288: deletes a repository TAG, unrelated to labels — Architect-only, closes the
    // tag-deletion gap the #280 coverage audit found (the v2.0.0 withdrawal needed it and had none)
    'release_delete', // #288: deletes a project RELEASE object (never the underlying tag — its own header),
    // unrelated to labels — Architect-only, same #280 §5.2 gap as tag_delete above
    'runner_delete', // #906: deletes one CI RUNNER by id, unrelated to labels — Architect and DevOps, refuses a runner
    // outside the call's scope (pinned project / named ancestor group) before deleting anything
    'variable_delete', // #901: deletes one project CI/CD VARIABLE (read-back verified), unrelated to labels —
    // Architect and DevOps
    'group_variable_delete', // #901: deletes one group CI/CD VARIABLE (read-back verified), unrelated to labels —
    // Architect-only, behind groupWrites and the ancestor-group guard
    'work_item_link_remove', // #645: removes one RELATED link between two work items, unrelated to labels —
    // Architect-only, refuses non-relates_to/depends-on-mirrored links before ever deleting anything
    'job_token_allowlist_remove', // #1114: removes exactly one group or project entry from the project's CI/CD job
    // token inbound allowlist, unrelated to labels — Architect-only, refuses an absent entry before writing,
    // confirmed by a read-back (MCP-ADM-32)
  ]);
  const dangerousTools = toolNames.filter((n) => dangerousNamePattern.test(n) && !exemptDangerousNames.has(n));
  assertTrue(
    'no-unexempted-delete-rename-tool-advertised',
    dangerousTools.length === 0,
    'the server advertises a delete/remove/rename-shaped tool with no exemption on record: ' + JSON.stringify(dangerousTools),
  );

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-labels-provision.test.sh cases passed (mandatory-family creation + idempotency, ' +
      'refused structural-family create incl. case-varied look-alikes, refused name collision incl. ' +
      'case-varied/whitespace-padded against a non-structural label and server-caught (pre-check-invisible), ' +
      'no delete/rename tool advertised)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

LABELS_MODULE_PATH="$LABELS_MODULE" ENSURE_TOOL_PATH="$ENSURE_TOOL" CREATE_TOOL_PATH="$CREATE_TOOL" \
  SERVER_PATH="$SERVER" WORK_DIR="$WORK_DIR" node "$RUNNER"

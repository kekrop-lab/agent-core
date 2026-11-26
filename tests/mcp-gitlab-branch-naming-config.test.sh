#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #577: naming["extra-branches"] from this
# project's own machine-readable config (context.cjs's getProjectConfig(),
# wired by dependency Task #565) actually reaches the ONE shared branch-name
# validator (policy.cjs's validateBranchName, #312) at BOTH call sites that
# check a branch name — tools/branch-create.cjs and tools/lib/mr-support.cjs
# (the mr_create path) — not merely one of the two. Before this Task,
# `validateBranchName` had taken a `naming` argument since #312, but neither
# call site ever supplied it: a project-declared fourth pattern was
# documented (both tools' own descriptions, and the comment directly above
# mr-support.cjs's validateSourceBranchName) but UNREACHABLE.
#
# Same shape and spirit as tests/mcp-gitlab-project-config.test.sh: at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*) —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Runs against the WORKING TREE copies of
# tooling/mcp-gitlab/tools/branch-create.cjs, tools/mr-create.cjs,
# tools/lib/mr-support.cjs and context.cjs, never a vendored one. Picked up
# automatically by the shared tests-core CI job's own
# `tests/mcp-gitlab-*.test.sh` glob — no .gitlab-ci.yml edit needed.
#
# Self-contained: no real network call, no real GitLab token — a stub HTTP
# GitLab server is started in-process per scenario (Node stdlib `http`,
# loopback, ephemeral port) and a throwaway PAT file is written into a
# scratch secrets directory, the same recipe every other tests/mcp-gitlab-*
# file already uses.
#
# THREE SCENARIOS, each its OWN node subprocess (context.cjs's own project
# config cache is process-lifetime — #565's own design — so the three can
# only be told apart across separate processes, exactly the same reason
# tests/mcp-gitlab-project-config.test.sh's own Scenario 1 uses one `node -e`
# per branch instead of one shared process):
#
#   A. Config PRESENT, declaring a FOURTH pattern (never one of the three
#      shipped defaults: task/<iid>-<slug>, chore/release-vX.Y.Z,
#      chore/agent-core-vX.Y.Z). A branch name matching ONLY that fourth
#      pattern is accepted by BOTH branch_create and mr_create — this is the
#      red-first case: on the code as it stood before this Task, neither
#      tool ever saw `naming` at all, so this branch was refused by both,
#      matching none of the three defaults. Also checks the refusal message
#      for an entirely non-matching name now enumerates the declared pattern
#      as "extra-branch[0]" (#312's own "enumerate every pattern actually
#      tried" requirement) — the Task's own Notes line asks this to be
#      checked explicitly, since it is what a confused caller actually
#      reads.
#   B. Config ABSENT (MCP_GITLAB_PROJECT_CONFIG unset entirely) — since
#      agent-core Task #578, this is now FATAL at the same priming call a
#      real server.cjs's own main() makes at startup: this scenario proves
#      loadAndCacheProjectConfig() throws, naming the env var, and stops
#      there — it never goes on to call branchCreate/mrCreate the way
#      Scenario A/C do, because a real server process never would either.
#      The "no widening" coverage this scenario used to provide for the
#      absent-config path is now Scenario C's alone (config present, no
#      extra-branches key) — the only shape "absent" can still take once a
#      config is mandatory.
#   C. Config PRESENT but "naming" carries no "extra-branches" key at all
#      (`naming: {}`) — the OTHER shape the Task's own "Done when" names
#      ("absent OR carrying no extra-branches"). Same three assertions as
#      Scenario B: a config file existing at all must not, by itself, widen
#      what is accepted.
#
# Usage: sh tests/mcp-gitlab-branch-naming-config.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCPT-4 (branch_create accepts a declared extra pattern)
#   MCPT-21 (mr_create accepts the same declared pattern)
#   MCP-CONF-7 (naming is an optional config block)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

for f in branch-create.cjs mr-create.cjs; do
  [ -f "$TOOLS_DIR/$f" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/$f" >&2; exit 1; }
done
[ -f "$TOOLS_DIR/lib/mr-support.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/mr-support.cjs" >&2; exit 1; }
[ -f "$MCP_DIR/context.cjs" ] || { echo "ERROR: context.cjs not found at $MCP_DIR/context.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-branch-naming-config-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_contains <label> <needle> <haystack>
assert_contains() {
  A_LABEL="$1"
  A_NEEDLE="$2"
  A_HAYSTACK="$3"

  case "$A_HAYSTACK" in
    *"$A_NEEDLE"*) return 0 ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected haystack to contain: $A_NEEDLE
  actual haystack (truncated): $(printf '%.400s' "$A_HAYSTACK")"
}

# =====================================================================
# Fixtures — a valid project config declaring the fourth pattern, and one
# with "naming" present but empty (no "extra-branches" key at all).
# =====================================================================

# Never one of the three shipped defaults (task/<iid>-<slug>,
# chore/release-vX.Y.Z, chore/agent-core-vX.Y.Z) — a plain "feature/<slug>"
# branch name matches none of them.
EXTRA_PATTERN_CONFIG="$WORK_DIR/extra-pattern-config.json"
cat > "$EXTRA_PATTERN_CONFIG" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 1,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": { "architect": { "username": "probe-architect", "patFile": ".claude/secrets/gitlab/architect.pat" } },
  "naming": { "extra-branches": ["^feature/[a-z0-9-]+$"] }
}
EOF

NO_EXTRA_CONFIG="$WORK_DIR/no-extra-config.json"
cat > "$NO_EXTRA_CONFIG" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 1,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": { "architect": { "username": "probe-architect", "patFile": ".claude/secrets/gitlab/architect.pat" } },
  "naming": {}
}
EOF

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (the python-c-backtick hint's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way every other tests/mcp-gitlab-*.test.sh runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const mcpDir = process.env.MCP_DIR;
const workDir = process.env.WORK_DIR;
const scenario = process.env.SCENARIO; // "A" | "B" | "C"
const configPath = process.env.PROJECT_CONFIG_PATH; // "" means unset

const ctx = require(path.join(mcpDir, 'context.cjs'));
const branchCreate = require(path.join(toolsDir, 'branch-create.cjs'));
const mrCreate = require(path.join(toolsDir, 'mr-create.cjs'));

let failCount = 0;
const failures = [];

function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}

function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

// ---- secrets + stub GitLab server -----------------------------------------
const secretsDir = path.join(workDir, 'secrets-' + scenario);
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');

const PROJECT_ID = 1;
let nextMrIid = 500;
const mrs = new Map();

function draftFromTitle(title) {
  return /^draft:|^wip:/i.test(String(title || '').trim());
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    let parsed = {};
    try {
      parsed = bodyText ? JSON.parse(bodyText) : {};
    } catch (e) {
      parsed = {};
    }
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;
    const method = req.method;

    function json(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }

    if (method === 'POST' && pathname === `/api/v4/projects/${PROJECT_ID}/repository/branches`) {
      const branch = urlObj.searchParams.get('branch');
      const ref = urlObj.searchParams.get('ref');
      json(201, { name: branch, commit: { id: 'stub-commit-sha-for-' + ref } });
      return;
    }

    // mr_create's open-MR-exists pre-check (MCPT-21): no MR is open here.
    if (method === 'GET' && pathname === `/api/v4/projects/${PROJECT_ID}/merge_requests`) {
      json(200, []);
      return;
    }

    if (method === 'POST' && pathname === `/api/v4/projects/${PROJECT_ID}/merge_requests`) {
      const iid = nextMrIid;
      nextMrIid += 1;
      const mr = {
        id: iid,
        iid,
        title: parsed.title,
        description: parsed.description,
        source_branch: parsed.source_branch,
        target_branch: parsed.target_branch,
        state: 'opened',
        draft: draftFromTitle(parsed.title),
        diff_refs: { base_sha: 'base-sha-1', head_sha: 'head-sha-1', start_sha: 'start-sha-1' },
        web_url: `http://127.0.0.1/mr/${iid}`,
      };
      mrs.set(iid, mr);
      json(201, mr);
      return;
    }

    const mrGetMatch = pathname.match(new RegExp(`^/api/v4/projects/${PROJECT_ID}/merge_requests/(\\d+)$`));
    if (mrGetMatch && method === 'GET') {
      const iid = Number(mrGetMatch[1]);
      const mr = mrs.get(iid);
      if (!mr) return json(404, { message: 'not found in stub' });
      return json(200, mr);
    }

    json(404, { message: 'not found in stub: ' + method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // Mirrors server.cjs's own main(): loadAndCacheProjectConfig() runs
  // exactly once per process, BEFORE any "tools/call" — here, before either
  // handler below is ever invoked. configPath === '' models
  // MCP_GITLAB_PROJECT_CONFIG genuinely unset (Scenario B) — since
  // agent-core Task #578, that is now FATAL, exactly like server.cjs's own
  // main() would find at real startup.
  if (configPath) {
    process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  } else {
    delete process.env.MCP_GITLAB_PROJECT_CONFIG;
  }
  let loadErr = null;
  try {
    ctx.loadAndCacheProjectConfig();
  } catch (e) {
    loadErr = e;
  }

  if (scenario === 'B') {
    // ---- Scenario B: config absent -> loadAndCacheProjectConfig() throws,
    // and this runner stops here — a real server never reaches a
    // "tools/call" past this point either, so branchCreate/mrCreate are
    // never invoked in this scenario any more.
    assertTrue(
      'B-absent-config-throws',
      loadErr instanceof Error,
      'expected loadAndCacheProjectConfig() to throw when MCP_GITLAB_PROJECT_CONFIG is unset, it did not',
    );
    if (loadErr) {
      assertTrue('B-absent-config-names-env-var', /MCP_GITLAB_PROJECT_CONFIG/.test(loadErr.message), loadErr.message);
    }
    server.close();
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n');
      process.stderr.write('ERROR: ' + failCount + ' failing case(s) in scenario ' + scenario + '\n');
      process.exitCode = 1;
      return;
    }
    process.stdout.write('SCENARIO-' + scenario + '-OK\n');
    return;
  }

  // Scenarios A and C both expect the load itself to have succeeded.
  if (loadErr) throw loadErr;

  const FOURTH_PATTERN_BRANCH = 'feature/naming-into-validator';
  const GENUINE_TASK_BRANCH = 'task/577-naming-into-validator';
  const MATCHES_NOTHING_BRANCH = 'totally-unconventional-branch-name';

  if (scenario === 'A') {
    // ---- Scenario A: config declares a fourth pattern -------------------
    const branchRes = await branchCreate.handler({ name: FOURTH_PATTERN_BRANCH, ref: 'main' });
    assertTrue(
      'A-branch-create-accepts-fourth-pattern',
      branchRes.isError === false,
      'branch_create refused a name matching the declared naming["extra-branches"] pattern: ' + JSON.stringify(branchRes),
    );

    const mrRes = await mrCreate.handler({
      sourceBranch: FOURTH_PATTERN_BRANCH,
      targetBranch: 'main',
      title: 'Exercise the fourth naming pattern',
      description: { why: 'Proves mr_create also reaches naming["extra-branches"].' },
    });
    assertTrue(
      'A-mr-create-accepts-fourth-pattern',
      mrRes.isError === false,
      'mr_create refused a sourceBranch matching the declared naming["extra-branches"] pattern: ' + JSON.stringify(mrRes),
    );

    // The refusal message for a name matching NOTHING (not even the fourth
    // pattern) must enumerate the declared pattern as "extra-branch[0]" —
    // #312's own "every pattern actually tried" contract, now reachable.
    const nothingMatchesRes = await branchCreate.handler({ name: MATCHES_NOTHING_BRANCH, ref: 'main' });
    assertTrue('A-nothing-matches-refused', nothingMatchesRes.isError === true, JSON.stringify(nothingMatchesRes));
    const nothingMatchesText = nothingMatchesRes.content[0].text;
    assertTrue(
      'A-refusal-enumerates-extra-branch-label',
      nothingMatchesText.indexOf('extra-branch[0]') !== -1,
      nothingMatchesText,
    );
    assertTrue(
      'A-refusal-enumerates-extra-branch-source',
      nothingMatchesText.indexOf('feature') !== -1,
      nothingMatchesText,
    );
  } else {
    // ---- Scenario C only now (naming present, no extra-branches key): a
    // config existing at all must not, by itself, widen what is accepted.
    // This is the only surviving shape "absent-like" behaviour can still
    // take once a config is mandatory (agent-core Task #578) — Scenario B
    // above no longer reaches this code at all.
    const label = 'C-no-extra-branches';

    const fourthPatternRes = await branchCreate.handler({ name: FOURTH_PATTERN_BRANCH, ref: 'main' });
    assertTrue(
      label + '-fourth-pattern-still-refused',
      fourthPatternRes.isError === true,
      'a branch matching only the (undeclared-here) fourth pattern was accepted: ' + JSON.stringify(fourthPatternRes),
    );
    const refusalText = fourthPatternRes.content[0].text;
    assertTrue(label + '-refusal-names-task-branch', refusalText.indexOf('task-branch') !== -1, refusalText);
    assertTrue(label + '-refusal-names-release-branch', refusalText.indexOf('release-branch') !== -1, refusalText);
    assertTrue(label + '-refusal-names-re-vendor-branch', refusalText.indexOf('re-vendor-branch') !== -1, refusalText);
    assertTrue(
      label + '-refusal-never-names-extra-branch',
      refusalText.indexOf('extra-branch') === -1,
      'refusal text unexpectedly mentions extra-branch, byte-identical-to-before is broken: ' + refusalText,
    );

    const genuineTaskBranchRes = await branchCreate.handler({ name: GENUINE_TASK_BRANCH, ref: 'main' });
    assertTrue(
      label + '-genuine-task-branch-still-accepted',
      genuineTaskBranchRes.isError === false,
      JSON.stringify(genuineTaskBranchRes),
    );

    const mrGenuineRes = await mrCreate.handler({
      sourceBranch: GENUINE_TASK_BRANCH,
      targetBranch: 'main',
      title: 'Exercise the baseline task-branch pattern',
      description: { why: 'Proves mr_create baseline stays byte-identical too.' },
    });
    assertTrue(label + '-mr-create-genuine-task-branch-still-accepted', mrGenuineRes.isError === false, JSON.stringify(mrGenuineRes));
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s) in scenario ' + scenario + '\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('SCENARIO-' + scenario + '-OK\n');
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner (scenario ' + scenario + '): ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

# =====================================================================
# Run each scenario in its OWN process — see file header for why.
# =====================================================================

run_scenario() {
  # <label> <scenario-letter> <config-path-or-empty>
  R_LABEL="$1"
  R_SCENARIO="$2"
  R_CONFIG_PATH="$3"
  set +e
  R_OUT="$(TOOLS_DIR="$TOOLS_DIR" MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" SCENARIO="$R_SCENARIO" PROJECT_CONFIG_PATH="$R_CONFIG_PATH" node "$RUNNER" 2>&1)"
  R_RC=$?
  set -e
  printf '%s\n' "$R_OUT"
  if [ "$R_RC" -ne 0 ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$R_LABEL]: scenario exited non-zero (rc=$R_RC) — see output above"
  fi
  assert_contains "$R_LABEL-marker" "SCENARIO-${R_SCENARIO}-OK" "$R_OUT"
}

run_scenario "scenario-A-fourth-pattern-declared" "A" "$EXTRA_PATTERN_CONFIG"
run_scenario "scenario-B-config-absent" "B" ""
run_scenario "scenario-C-naming-present-no-extra-branches" "C" "$NO_EXTRA_CONFIG"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab-branch-naming-config.test.sh cases passed (naming[\"extra-branches\"] reaches BOTH branch_create and mr_create's source-branch check via context.cjs's getProjectConfig(); a declared fourth pattern is accepted by both and enumerated as extra-branch[0] in a non-matching refusal; config carrying no extra-branches key stays byte-identical to before #577 — same three defaults, same refusal enumeration, no extra-branch text; and, since agent-core Task #578, a genuinely absent config now makes loadAndCacheProjectConfig() throw, naming the env var, before either handler is ever invoked)"

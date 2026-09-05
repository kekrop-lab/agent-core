#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/measure-shadowed-report-notes.cjs's own
# pure, network-free classifier (Task #510, Stage 1). Same shape and spirit
# as tests/inventory-report-gaps-classify.test.sh: deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*) —
# consumers vendor the tool, never this repository's test of it; nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Runs against the WORKING TREE copy of
# tooling/measure-shadowed-report-notes.cjs, not a vendored one.
# Self-contained: no token, no network, no GitLab API call.
#
# Covers classifyShadowImpact(finalizedCount) — the ONLY pure logic this
# script's own header names as its "IMPACT CLASSIFICATION" — the three
# shapes a shadowed Task (more than one kekrop-task-report/1-shaped note)
# can fall into, per this file's own header: zero finalized notes among the
# matches (the shape that can flip an existing ordinary-inventory verdict),
# exactly one (no verdict change, an invisible orphaned-draft defect only),
# or two-or-more (already visible as the ordinary inventory's own
# discovery-error class).
#
# Usage: sh tests/measure-shadowed-report-notes.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/measure-shadowed-report-notes.cjs"

[ -f "$MODULE" ] || { echo "ERROR: module not found at $MODULE" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/measure-shadowed-report-notes-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# node_call <js-expression-file-basename-in-$WORK_DIR>
# The caller has already written a small .cjs snippet to $WORK_DIR/<name>.cjs
# that requires $MODULE (via process.env.MODULE) and prints exactly one
# JSON-encoded result line to stdout.
node_call() {
  MODULE="$MODULE" node "$WORK_DIR/$1.cjs"
}

# =====================================================================
# classifyShadowImpact(finalizedCount) — the three shapes a shadowed Task
# can fall into.
# =====================================================================

cat > "$WORK_DIR/impact-zero.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.classifyShadowImpact(0).impact);
EOF
RESULT="$(node_call impact-zero)"
assert_eq "classifyShadowImpact(0): all shadowed notes are drafts -> all-notes-are-drafts" 'all-notes-are-drafts' "$RESULT"

cat > "$WORK_DIR/impact-one.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.classifyShadowImpact(1).impact);
EOF
RESULT="$(node_call impact-one)"
assert_eq "classifyShadowImpact(1): one finalized note -> exactly-one-finalized-note" 'exactly-one-finalized-note' "$RESULT"

cat > "$WORK_DIR/impact-two.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.classifyShadowImpact(2).impact);
EOF
RESULT="$(node_call impact-two)"
assert_eq "classifyShadowImpact(2): two finalized notes -> multiple-finalized-notes" 'multiple-finalized-notes' "$RESULT"

cat > "$WORK_DIR/impact-many.cjs" <<'EOF'
const m = require(process.env.MODULE);
console.log(m.classifyShadowImpact(5).impact);
EOF
RESULT="$(node_call impact-many)"
assert_eq "classifyShadowImpact(5): five finalized notes -> still multiple-finalized-notes" 'multiple-finalized-notes' "$RESULT"

cat > "$WORK_DIR/impact-detail-nonempty.cjs" <<'EOF'
const m = require(process.env.MODULE);
const r = m.classifyShadowImpact(0);
console.log(JSON.stringify({ hasDetail: typeof r.detail === 'string' && r.detail.length > 0 }));
EOF
RESULT="$(node_call impact-detail-nonempty)"
assert_eq "classifyShadowImpact: every verdict carries a non-empty explanatory detail string" '{"hasDetail":true}' "$RESULT"

# =====================================================================
# CLI E2E — the default --out location (Task #532). A plain invocation
# (no --out) run with the repository ROOT as cwd — the exact shape this
# script's own Usage block documents (`node tooling/measure-shadowed-
# report-notes.cjs ...`) — must NOT write shadowed-report-notes.json into
# the working tree any more; it must land in a fresh directory outside it
# (core/field-notes.md §13, Task #529). This is proven against the REAL
# CLI entry point (a spawned subprocess), never against defaultOutPath()
# in isolation, so a regression back to the old repo-root-relative default
# fails THIS assertion, not merely a unit check of the helper function.
# A minimal local http fixture stands in for the GitLab REST surface this
# single-project sweep needs (one project, zero Tasks — the entire
# question here is "where does the result land", not the sweep logic
# itself, which the classifier cases above already cover).
# =====================================================================

cat > "$WORK_DIR/cli-default-out.cjs" <<'CLIEOF'
'use strict';

const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

const TARGET = process.argv[2];
const REPO_ROOT = path.resolve(process.argv[3]);

let FAIL_COUNT = 0;
const FAILURES = [];

function checkOk(label, cond, detail) {
  if (cond) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]${detail !== undefined ? ': ' + detail : ''}`);
}

function makeSecretsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-shadowed-secrets-'));
  fs.writeFileSync(path.join(dir, 'architect.pat'), 'fake-architect-token\n', 'utf8');
  return dir;
}

function startFakeGitlab() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      // The only endpoint this run's own zero-Task single-project sweep
      // ever calls: GET /projects/:id/issues (restPaginated), answered
      // as an immediately-exhausted single empty page.
      if (/^\/api\/v4\/projects\/[^/]+\/issues$/.test(u.pathname)) {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Next-Page': '' });
        res.end('[]');
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{}');
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

function runCli(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TARGET, ...args], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

// True when `child` resolves to a path strictly INSIDE `parent`.
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function main() {
  const secretsDir = makeSecretsDir();
  const fake = await startFakeGitlab();

  const legacyOut = path.join(REPO_ROOT, 'shadowed-report-notes.json');
  try { fs.unlinkSync(legacyOut); } catch (e) { /* fine — it shouldn't exist */ }

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fixture-project', '--secrets-dir', secretsDir],
    REPO_ROOT,
  );

  checkOk('default --out: clean run exits 0 (zero Tasks, nothing shadowed)', r.status === 0, JSON.stringify(r));
  checkOk(
    'default --out: does NOT write the old repo-root-relative shadowed-report-notes.json (Task #532)',
    !fs.existsSync(legacyOut),
    legacyOut,
  );

  const m = /WROTE: (.+)$/m.exec(r.stdout);
  checkOk('default --out: stdout names the actual path this run wrote to', Boolean(m), r.stdout);
  if (m) {
    const wrote = m[1].trim();
    checkOk('default --out: the reported path actually exists', fs.existsSync(wrote), wrote);
    checkOk(
      'default --out: the reported path is OUTSIDE the repository working tree',
      !isInside(REPO_ROOT, wrote),
      wrote,
    );
    // Best-effort cleanup of the script's own scratch directory — never
    // asserted on, since a leftover OS-temp dir is not this test's own
    // failure mode.
    try { fs.rmSync(path.dirname(wrote), { recursive: true, force: true }); } catch (e) { /* best-effort */ }
  }

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }

  if (FAIL_COUNT > 0) {
    process.stdout.write(FAILURES.join('\n') + '\n');
    process.stderr.write(`FAILED: ${FAIL_COUNT} case(s)\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('SUBOK: default --out lands outside the repository working tree (Task #532)\n');
}

main().catch((e) => {
  process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
  process.exitCode = 1;
});
CLIEOF

if ! node "$WORK_DIR/cli-default-out.cjs" "$MODULE" "$REPO_ROOT"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [default --out CLI E2E]: see node output above"
fi

# =====================================================================
# Report
# =====================================================================

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo "FAILED: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all measure-shadowed-report-notes.cjs classifier table-driven cases passed (classifyShadowImpact zero/one/two/many + non-empty detail)"

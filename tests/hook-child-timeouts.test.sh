#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the rule "every child process a hook waits on synchronously
# carries an explicit timeout" (#876). Runs tests/lib/hook-child-timeouts-scan.cjs
# over every tooling/hooks/*.cjs and fails naming file:line for each call
# (every exec*/spawn*/fork form reached through any require("child_process") binding)
# whose inline options object lacks `timeout`. An options object passed by
# variable cannot be inspected and fails closed. The one detached child
# (version-check.cjs background refresh) is exempt through an explicit
# `hook-child-timeout: allow` comment at its call site, never by file name.
# The scanner is also driven against synthetic fixtures so a scanner that
# silently stopped matching cannot pass the real-tree check vacuously.
#
# Usage: sh tests/hook-child-timeouts.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero with the findings.
#
# Docs facts (docs/tooling) checked here:
#   TOOL-HOOKS-26 - every synchronously awaited hook child process carries an explicit timeout
#   TOOL-HOOKS-27 - on a timeout a hook takes the failure direction its call site documents
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCAN="$SCRIPT_DIR/lib/hook-child-timeouts-scan.cjs"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCAN" ] || { echo "ERROR: scanner not found at $SCAN" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/hook-child-timeouts-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]:
$2"
}

# fixture_case <name> <expected-exit> <expected-pattern-or-empty> ; fixture body on stdin
fixture_case() {
  F="$WORK_DIR/$1.cjs"
  cat > "$F"
  set +e
  OUT="$(cd "$WORK_DIR" && node "$SCAN" "$1.cjs" 2>&1)"
  RC=$?
  set -e
  [ "$RC" -eq "$2" ] || fail "$1" "  expected exit $2, got $RC; output: $OUT"
  if [ -n "$3" ]; then
    printf '%s' "$OUT" | grep -q -- "$3" || fail "$1" "  expected output matching [$3], got [$OUT]"
  fi
}

fixture_case inline-ok 0 "" <<'JS'
const { execFileSync } = require('child_process');
execFileSync('tool', ['status'], { timeout: 5 });
JS

fixture_case multiline-ok 0 "" <<'JS'
const { execFileSync } = require('child_process');
execFileSync('tool', ['status'], {
  encoding: 'utf8',
  // a comment
  timeout: T,
});
JS

fixture_case shorthand-ok 0 "" <<'JS'
const cp = require('child_process');
const timeout = 5;
cp.execSync('x', { timeout });
JS

fixture_case missing-fails 1 "missing-fails.cjs:2:" <<'JS'
const { spawnSync } = require('child_process');
spawnSync('tool', ['status'], { encoding: 'utf8' });
JS

fixture_case no-options-fails 1 "no-options-fails.cjs:2:" <<'JS'
const { execSync } = require('child_process');
execSync('ls');
JS

fixture_case variable-options-fails-closed 1 "variable-options-fails-closed.cjs:3:" <<'JS'
const { execFileSync } = require('child_process');
const opts = { timeout: 5 };
execFileSync('tool', [], opts);
JS

fixture_case qualified-missing-fails 1 "qualified-missing-fails.cjs:2:" <<'JS'
const childProcess = require('child_process');
childProcess.execFileSync('tool', [], {
  encoding: 'utf8',
});
JS

fixture_case timeout-only-in-comment-fails 1 "timeout-only-in-comment-fails.cjs:2:" <<'JS'
const { execFileSync } = require('child_process');
execFileSync('tool', [], { /* timeout: 5 */ encoding: 'utf8' });
JS

fixture_case regex-with-backtick-does-not-hide-violation 1 "regex-with-backtick-does-not-hide-violation.cjs:3:" <<'JS'
const { execSync } = require('child_process');
const t = 'x'.replace(/`/g, '');
execSync('ls', { encoding: 'utf8' });
JS

fixture_case allow-marker-ok 0 "" <<'JS'
const { spawn } = require('child_process');
// hook-child-timeout: allow detached, never waited on
spawn('node', [], { detached: true });
JS

fixture_case mention-in-prose-ignored 0 "" <<'JS'
// execFileSync('tool') in a comment, 'spawnSync(' in a string, and a regex .exec(x)
const s = 'execSync(';
/a/.exec(s);
JS

# --- template literals: nesting tracked, code inside ${ } still checked ----
fixture_case nested-template-before-violation 1 "nested-template-before-violation.cjs:3:" <<'JS'
const { execSync } = require('child_process');
const a = `x ${ `"` } y`;
execSync("ls", {});
JS

fixture_case quoted-backtick-in-interpolation 1 "quoted-backtick-in-interpolation.cjs:3:" <<'JS'
const { execSync } = require('child_process');
const a = `x ${ "`" } y`;
execSync("ls", {});
JS

fixture_case call-inside-interpolation 1 "call-inside-interpolation.cjs:2:" <<'JS'
const { execSync } = require('child_process');
const a = `${ execSync("ls", {}) }`;
JS

fixture_case call-with-timeout-inside-interpolation-ok 0 "" <<'JS'
const { execSync } = require('child_process');
const a = `${ execSync("ls", { timeout: 5 }) } and ${ `${ 1 }` } done`;
JS

# --- every way of reaching child_process --------------------------------
fixture_case inline-require-call 1 "inline-require-call.cjs:1:" <<'JS'
require('child_process').execSync('ls');
JS

fixture_case inline-require-call-ok 0 "" <<'JS'
require('node:child_process').execSync('ls', { timeout: 5 });
JS

fixture_case other-module-alias 1 "other-module-alias.cjs:2:" <<'JS'
const cp = require('child_process');
cp.execSync('ls');
JS

fixture_case other-module-alias-ok 0 "" <<'JS'
const proc = require('node:child_process');
proc.spawnSync('ls', [], { timeout: 5 });
JS

fixture_case renamed-destructuring 1 "renamed-destructuring.cjs:2:" <<'JS'
const { execSync: run } = require('child_process');
run('ls');
JS

fixture_case renamed-destructuring-ok 0 "" <<'JS'
const { execSync: run } = require('child_process');
run('ls', { timeout: 5 });
JS

fixture_case bare-exec-async 1 "bare-exec-async.cjs:2:" <<'JS'
const { exec } = require('child_process');
exec('ls', () => {});
JS

fixture_case bare-execfile-async 1 "bare-execfile-async.cjs:2:" <<'JS'
const { execFile } = require('child_process');
execFile('ls', [], () => {});
JS

fixture_case promisified-execfile 1 "promisified-execfile.cjs:3:" <<'JS'
const { promisify } = require('util');
const { execFile } = require('child_process');
const run = promisify(execFile);
JS

fixture_case promisified-alias-member 1 "promisified-alias-member.cjs:3:" <<'JS'
const util = require('util');
const cp = require('child_process');
const run = util.promisify(cp.exec);
JS

fixture_case promisified-allow-marker-ok 0 "" <<'JS'
const { promisify } = require('util');
const { execFile } = require('child_process');
// hook-child-timeout: allow every caller passes its own bound (test fixture)
const run = promisify(execFile);
JS

fixture_case function-passed-as-value 1 "function-passed-as-value.cjs:2:" <<'JS'
const { execSync } = require('child_process');
const f = execSync;
JS

fixture_case module-alias-passed-on 1 "module-alias-passed-on.cjs:2:" <<'JS'
const cp = require('child_process');
helper(cp);
JS

fixture_case module-alias-indexed 1 "module-alias-indexed.cjs:2:" <<'JS'
const cp = require('child_process');
cp['execSync']('ls');
JS

fixture_case unfollowable-require 1 "unfollowable-require.cjs:1:" <<'JS'
helper(require('child_process'));
JS

# --- the timeout key ------------------------------------------------------
fixture_case nested-timeout-does-not-count 1 "nested-timeout-does-not-count.cjs:2:" <<'JS'
const { execSync } = require('child_process');
execSync('ls', { env: { timeout: 1 } });
JS

fixture_case timeout-undefined-fails 1 "timeout-undefined-fails.cjs:2:" <<'JS'
const { execSync } = require('child_process');
execSync('ls', { timeout: undefined });
JS

fixture_case timeout-null-fails 1 "timeout-null-fails.cjs:2:" <<'JS'
const { execSync } = require('child_process');
execSync('ls', { timeout: null });
JS

fixture_case quoted-timeout-key-ok 0 "" <<'JS'
const { execSync } = require('child_process');
execSync('ls', { 'timeout': 5 });
JS

fixture_case spread-options-without-timeout-fails 1 "spread-options-without-timeout-fails.cjs:2:" <<'JS'
const { execSync } = require('child_process');
execSync('ls', { ...base });
JS

# --- unseen routes: dynamic import() and require as a bare value ---------
fixture_case dynamic-import-literal 1 "dynamic-import-literal.cjs:1:" <<'JS'
import('child_process').then((m) => m.execSync('ls'));
JS

fixture_case dynamic-import-variable 1 "dynamic-import-variable.cjs:2:" <<'JS'
const x = 'child_process';
import(x);
JS

fixture_case require-aliased-as-value 1 "require-aliased-as-value.cjs:1:" <<'JS'
const r = require; r('child_process');
JS

fixture_case require-passed-as-argument 1 "require-passed-as-argument.cjs:1:" <<'JS'
fn(require);
JS

fixture_case import-with-allow-marker-ok 0 "" <<'JS'
// hook-child-timeout: allow loads a pure-data module, never child_process (test fixture)
import('./data.mjs');
JS

fixture_case require-relative-ok 0 "" <<'JS'
const x = require('./x');
JS

fixture_case require-non-literal-call-ok 0 "" <<'JS'
const name = './x';
const x = require(name);
const main = require.main;
JS

fixture_case import-require-words-in-prose-ignored 0 "" <<'JS'
// import('child_process') and const r = require; in a comment
const a = "import(x) and fn(require)";
const b = `use require here ${ 1 } import( there`;
const c = obj.import(1);
JS

# --- the real tree --------------------------------------------------------
set +e
REAL="$(cd "$REPO_ROOT" && node "$SCAN" tooling/hooks/*.cjs 2>&1)"
RC=$?
set -e
[ "$RC" -eq 0 ] || fail "tooling/hooks" "$REAL"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: every synchronous child-process call in tooling/hooks/*.cjs carries an explicit timeout (scanner fixtures cover template nesting, every require/alias/rename/promisify form, and the timeout-key rules)"
  exit 0
fi

echo "FAILED: $FAIL_COUNT case(s):" >&2
printf '%s\n' "$FAILURES" >&2
exit 1

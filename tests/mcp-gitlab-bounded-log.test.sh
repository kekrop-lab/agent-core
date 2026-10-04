#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/bounded-log.cjs and tooling/mcp-gitlab/
# log-redact.cjs (Task #498 — "Give the MCP GitLab server a bounded log, so
# a crash and a refusal both leave evidence"). Same shape and spirit as
# tests/mcp-gitlab-server.test.sh and its siblings: at the repository ROOT,
# outside every vendored layer, running against the WORKING TREE copies of
# both modules — never a subprocess of the real server (field-notes.md
# §12's caution about a running session's stale, require()-cached module
# registry does not apply here at all: every check below is its own fresh
# `node harness.cjs` invocation, exactly like every other table-driven
# oracle in this directory already is).
#
# Scenarios:
#   1. appendBounded() writes a line to a fresh file, then a second line
#      appends rather than clobbers.
#   2. THE CAP, PROVEN BY WRITING PAST IT (Task #498's own requirement:
#      "prove the cap with an oracle that writes past it, not with prose").
#      Many small lines are appended, well past maxBytes*maxFiles' worth of
#      raw content — the test then sums the byte size of every file the
#      rotation scheme could have left behind (<file> plus every
#      <file>.1..<file>.(maxFiles-1)) and asserts that sum never exceeds the
#      documented ceiling, and that no file numbered maxFiles or higher
#      exists at all (the oldest generation is actually deleted, not merely
#      renamed indefinitely).
#   3. A single line larger than the whole per-file cap is truncated rather
#      than written whole (which would blow the cap) or silently dropped.
#   4. NEVER THROWS, even when the directory cannot be created at all (a
#      path component that is itself a plain FILE, not a directory) — this
#      Task's "a logging failure must never take the server down" hard
#      requirement, proven at the unit level here (the process-level proof
#      is tests/mcp-gitlab-supervisor.test.sh).
#   5. log-redact.cjs: a value held by a secret-shaped env var (name
#      matching token/secret/password/credential/pat) is replaced with the
#      redaction marker wherever it appears in text, and text carrying no
#      such value is returned unchanged. Longest-value-first ordering: a
#      value that is a substring of a longer secret value is not left as a
#      readable residue once the longer one is redacted.
#
# Usage: sh tests/mcp-gitlab-bounded-log.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-DIAG-10 — size rotation with a fixed cap per file
#   MCP-DIAG-11 — appendBounded never throws
#   MCP-DIAG-13 — redaction of secret-shaped environment values
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOUNDED_LOG="$REPO_ROOT/tooling/mcp-gitlab/bounded-log.cjs"
LOG_REDACT="$REPO_ROOT/tooling/mcp-gitlab/log-redact.cjs"

[ -f "$BOUNDED_LOG" ] || { echo "ERROR: bounded-log.cjs not found at $BOUNDED_LOG" >&2; exit 1; }
[ -f "$LOG_REDACT" ] || { echo "ERROR: log-redact.cjs not found at $LOG_REDACT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-bounded-log-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/harness.cjs" <<'HARNESSEOF'
'use strict';
const fs = require('fs');
const path = require('path');

const boundedLogPath = process.argv[2];
const logRedactPath = process.argv[3];
const workDir = process.argv[4];

const boundedLog = require(boundedLogPath);
const logRedact = require(logRedactPath);

let failCount = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failCount++;
}

// ---------------------------------------------------------------------
// 1. Basic append behaviour.
// ---------------------------------------------------------------------
const basicFile = path.join(workDir, 'basic', 'stream.log');
const r1 = boundedLog.appendBounded(basicFile, 'first line');
check('append-1-ok', r1.ok === true);
const r2 = boundedLog.appendBounded(basicFile, 'second line');
check('append-2-ok', r2.ok === true);
const basicContent = fs.readFileSync(basicFile, 'utf8');
check('append-both-lines-present-in-order', basicContent === 'first line\nsecond line\n');

// ---------------------------------------------------------------------
// 2. THE CAP, PROVEN BY WRITING PAST IT.
// ---------------------------------------------------------------------
const capFile = path.join(workDir, 'cap', 'stream.log');
const maxBytes = 1024; // small, deliberately, so the oracle runs fast
const maxFiles = 4;
const totalCap = maxBytes * maxFiles;
const line = 'x'.repeat(64); // 65 bytes with the trailing newline
const linesToWrite = 400; // ~26KB of raw content — roughly 25x the cap

for (let i = 0; i < linesToWrite; i++) {
  const res = boundedLog.appendBounded(capFile, `${i}:${line}`, { maxBytes, maxFiles });
  if (!res.ok) {
    check(`cap-write-${i}-ok`, false);
    break;
  }
}

function sumRotatedFileSizes(baseFile, maxN) {
  let total = 0;
  let count = 0;
  for (let n = 0; n <= maxN + 2; n++) {
    const p = n === 0 ? baseFile : `${baseFile}.${n}`;
    try {
      const st = fs.statSync(p);
      total += st.size;
      count++;
    } catch {
      // does not exist — fine
    }
  }
  return { total, count };
}

const { total: capTotal, count: capFileCount } = sumRotatedFileSizes(capFile, maxFiles + 2);
check(
  `cap-total-bytes-within-ceiling (total=${capTotal}, ceiling=${totalCap})`,
  capTotal <= totalCap,
);
check(`cap-file-count-within-maxFiles (count=${capFileCount}, maxFiles=${maxFiles})`, capFileCount <= maxFiles);
check('cap-no-generation-beyond-maxFiles-minus-1-exists', !fs.existsSync(`${capFile}.${maxFiles}`));
check('cap-active-file-exists', fs.existsSync(capFile));

// ---------------------------------------------------------------------
// 3. A single oversized line is truncated, not written whole or dropped.
// ---------------------------------------------------------------------
const oversizeFile = path.join(workDir, 'oversize', 'stream.log');
const oversizeMaxBytes = 256;
const hugeLine = 'y'.repeat(10000);
const r3 = boundedLog.appendBounded(oversizeFile, hugeLine, { maxBytes: oversizeMaxBytes, maxFiles: 3 });
check('oversize-append-still-ok', r3.ok === true);
const oversizeContent = fs.readFileSync(oversizeFile, 'utf8');
check('oversize-content-bounded-by-maxBytes', Buffer.byteLength(oversizeContent, 'utf8') <= oversizeMaxBytes);
check('oversize-content-carries-truncation-marker', oversizeContent.includes('[truncated]'));
check('oversize-content-is-not-the-whole-huge-line', oversizeContent.length < hugeLine.length);

// ---------------------------------------------------------------------
// 4. NEVER THROWS — a directory that cannot possibly be created (a path
//    component that is itself a plain file, not a directory).
// ---------------------------------------------------------------------
const blockerFile = path.join(workDir, 'blocker-is-a-file');
fs.writeFileSync(blockerFile, 'not a directory');
const impossiblePath = path.join(blockerFile, 'nested', 'stream.log');
let threw = false;
let r4;
try {
  r4 = boundedLog.appendBounded(impossiblePath, 'this can never be written');
} catch {
  threw = true;
}
check('never-throws-on-impossible-directory', threw === false);
check('never-throws-returns-ok-false', Boolean(r4) && r4.ok === false);
check('never-throws-returns-an-error-message', Boolean(r4) && typeof r4.error === 'string' && r4.error.length > 0);

// ---------------------------------------------------------------------
// 5. log-redact.cjs — secret redaction.
// ---------------------------------------------------------------------
const fakeEnv = {
  MCP_GITLAB_TEST_TOKEN: 'sekrit-abcdefghijklmnop-0000',
  MCP_GITLAB_TEST_TOKEN_SHORT_PREFIX: 'sekrit-abcdefghijklmnop', // substring of the value above
  SOME_HARMLESS_VAR: 'nothing-secret-here',
  PATH: '/usr/bin:/bin', // secret-shaped key name ("\bpat\b" does NOT match "PATH")
};

const withSecret = `line before sekrit-abcdefghijklmnop-0000 line after`;
const redacted = logRedact.redactSecrets(withSecret, fakeEnv);
check('redact-removes-the-secret-value', !redacted.includes('sekrit-abcdefghijklmnop-0000'));
check('redact-inserts-the-marker', redacted.includes(logRedact.REDACTION_MARKER));
// Longest-value-first: the longer secret consumes the shorter one's own
// text in the same pass, so no readable residue of it survives either.
check('redact-longest-first-leaves-no-residue-of-the-substring-secret', !redacted.includes('sekrit-abcdefghijklmnop'));
check('redact-exact-expected-output', redacted === `line before ${logRedact.REDACTION_MARKER} line after`);

const withoutSecret = 'nothing sensitive in this line at all';
check('redact-leaves-harmless-text-unchanged', logRedact.redactSecrets(withoutSecret, fakeEnv) === withoutSecret);

check(
  'redact-never-throws-on-non-string-input',
  logRedact.redactSecrets(undefined, fakeEnv) === undefined && logRedact.redactSecrets(null, fakeEnv) === null,
);

if (failCount > 0) {
  process.exit(1);
}
console.log('HARNESS-ALL-PASS');
HARNESSEOF

set +e
HARNESS_OUTPUT="$(node "$WORK_DIR/harness.cjs" "$BOUNDED_LOG" "$LOG_REDACT" "$WORK_DIR" 2>&1)"
HARNESS_EXIT=$?
set -e

printf '%s\n' "$HARNESS_OUTPUT"

if [ "$HARNESS_EXIT" -ne 0 ]; then
  echo "FAIL: bounded-log/log-redact harness reported failures (see PASS/FAIL lines above)" >&2
  exit 1
fi

case "$HARNESS_OUTPUT" in
  *HARNESS-ALL-PASS*) : ;;
  *) echo "FAIL: harness did not print HARNESS-ALL-PASS" >&2; exit 1 ;;
esac

echo "OK: bounded-log.cjs rotation/cap/truncation/never-throws + log-redact.cjs secret redaction all passed"

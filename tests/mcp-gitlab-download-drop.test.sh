#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the partial-file cleanup of client.download() (#942): a connection that drops BEFORE the
# write stream's open has completed must leave no partial file behind. fs.WriteStream.destroy() does not
# cancel a pending open, so the file appears after destroy() returns unless the cleanup waits for the
# stream's `close`. The race is made deterministic by holding fs.open back (what a WriteStream calls to
# open its file) while the stub server drops the socket right after the headers.
#
# Needs node; no network, no token (a throwaway PAT file). Picked up by the tests/mcp-gitlab-* glob.
#
# Docs facts (docs/mcp) checked here:
#   MCPT-37 - job_artifact_get with path streams one artifact file and without path unpacks the whole archive
#
# Usage: sh tests/mcp-gitlab-download-drop.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-download-drop-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'cd /; rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const repoRoot = process.env.REPO_ROOT;
const workDir = process.env.WORK_DIR;
const gitlab = require(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'gitlab.cjs'));

let failCount = 0;
const failures = [];
function check(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const sockets = new Set();
const srv = http.createServer((req, res) => {
  // Headers and a first chunk, then the connection dies 20 ms later.
  res.writeHead(200, { 'Content-Length': '100000' });
  res.write(Buffer.alloc(5000, 1));
  setTimeout(() => req.socket.destroy(), 20);
});
srv.on('connection', (sk) => { sockets.add(sk); sk.on('close', () => sockets.delete(sk)); });

srv.listen(0, '127.0.0.1', async () => {
  const realOpen = fs.open;
  try {
    const secretsDir = path.join(workDir, 'secrets');
    fs.mkdirSync(secretsDir, { recursive: true });
    fs.writeFileSync(path.join(secretsDir, 'coder.pat'), 'test-stub-token-1234567890\n', 'utf8');
    const client = gitlab.createClient({ host: 'http://127.0.0.1:' + srv.address().port, role: 'coder', secretsDir, timeoutMs: 1000 });
    const dest = path.join(workDir, 'drop-early');

    // Hold the open back 300 ms so the drop is certain to precede its completion.
    fs.open = (...a) => { setTimeout(() => realOpen.apply(fs, a), 300); };
    let err = null;
    try { await client.download({ path: '/drop-early', destFile: dest }); } catch (e) { err = e; } finally { fs.open = realOpen; }
    // Let a (wrongly) late-created file show up before looking.
    await new Promise((r) => setTimeout(r, 600));
    check('MCPT-37 a connection dropped before the write stream opened rejects', err !== null, 'no error');
    check('MCPT-37 a dropped download leaves no partial file when the drop precedes the stream open', !fs.existsSync(dest));
  } catch (e) {
    failCount += 1;
    failures.push('FAIL [harness]: ' + (e && e.stack ? e.stack : e));
  } finally {
    fs.open = realOpen;
    for (const sk of sockets) sk.destroy();
    srv.close();
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n' + failCount + ' case(s) failed\n');
      process.exit(1);
    }
    caseGuard.reached();
    process.stdout.write('OK: mcp-gitlab-download-drop oracle passed (a drop before the write stream opens leaves no partial file)\n');
    process.exit(0);
  }
});
NODE_EOF

REPO_ROOT="$REPO_ROOT" WORK_DIR="$WORK_DIR" node "$RUNNER"

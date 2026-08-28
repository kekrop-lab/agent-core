#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the transport-selection path in
# scripts/backfill-dispatch-windows.cjs (#349, MR !386 review thread 2).
#
# WHY THIS EXISTS. scripts/backfill-dispatch-windows.cjs's own header says
# its live-mode conventions (transportFor()/apiRequest(), credential
# resolution, pagination) are "deliberately copied from
# [scripts/backfill-report-mined-fields.cjs] rather than reinvented ... the
# shared helpers below are therefore duplicated, not imported." That sibling
# script needed a dedicated CI-wired test
# (tests/backfill-report-mined-fields-transport.test.sh, #321 rework round
# 3) precisely because its own --self-test-only mode never touches the
# network path at all -- a twelve-case offline suite proving nothing about
# the one path that actually talks to a server. This file closes the exact
# same gap for scripts/backfill-dispatch-windows.cjs, which reproduced that
# same defect shape by copying the transport code without copying its test
# (Reviewer's own finding, MR !386). Same technique, same cases, a new
# target file -- deliberately NOT a shared/imported helper module: see this
# script's own header for why the duplication itself is accepted, matching
# tooling/sync-instructions.sh/tooling/closing-keyword-guard.sh's identical
# credential-resolution duplication.
#
# HOW. transportFor() and apiRequest() are extracted BYTE-FOR-BYTE out of
# the REAL scripts/backfill-dispatch-windows.cjs, by anchor-line range (the
# same technique tests/backfill-report-mined-fields-transport.test.sh,
# tests/bootstrap-target-resolution.test.sh and
# tests/bootstrap-mcp-json.test.sh already use for a script with no
# module.exports of its own), never a hand-copied lookalike -- a future edit
# to either function is exercised by this oracle automatically, or the
# extraction fails loudly because the anchor lines moved.
#
# Cases (identical in shape to the sibling oracle, since the code under test
# is the identical code, copied):
#   1. apiRequest() against a real http:// server on 127.0.0.1 (Node's own
#      `http` module, ephemeral port) -- a GET that completes and returns
#      the expected JSON, and a PUT that completes and whose request body
#      actually arrived at the server.
#   2. transportFor() picks the `https` module for an `https://` host -- no
#      real TLS listener (asserted by reference identity against
#      `require('https')`, not by making a call).
#   3. transportFor() picks the `http` module for an `http://` host, the
#      same way, by reference identity.
#   4. transportFor() refuses an unsupported scheme (`ftp://...`) by name --
#      never silently falls through to `https`.
#   5. transportFor() refuses a bare host with no scheme at all, the same
#      way (`new URL()` parses the part before the first `:` as the
#      protocol, so this is a distinct case from #4, not a duplicate).
#
# Usage: sh tests/backfill-dispatch-windows-transport.test.sh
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
TARGET="$REPO_ROOT/scripts/backfill-dispatch-windows.cjs"

[ -f "$TARGET" ] || { echo "ERROR: target script not found at $TARGET" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/backfill-dispatch-windows-transport-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# --- Extract transportFor() + apiRequest() out of the REAL script, by
# anchor-line range. Anchored on two literal, load-bearing lines rather than
# a line-number range, so an unrelated edit above this block does not
# silently desync the extraction.
START_MARK='function transportFor(host) {'
END_MARK='async function listNotesLive(host, projectPathEncoded, taskIid, token) {'
START_LINE="$(grep -n -F -x "$START_MARK" "$TARGET" | head -1 | cut -d: -f1 || true)"
END_ANCHOR_LINE="$(grep -n -F -x "$END_MARK" "$TARGET" | head -1 | cut -d: -f1 || true)"
[ -n "$START_LINE" ] && [ -n "$END_ANCHOR_LINE" ] || {
  echo "ERROR: could not locate transportFor()/apiRequest() in $TARGET -- has it been reshaped?" >&2
  exit 1
}
# The blank line between apiRequest()'s closing brace and the
# listNotesLive() anchor line puts the closing brace itself two lines above
# the anchor.
END_LINE=$((END_ANCHOR_LINE - 2))

EXTRACTED_FILE="$WORK_DIR/transport-extracted.cjs"
{
  echo "'use strict';"
  echo "const http = require('http');"
  echo "const https = require('https');"
  sed -n "${START_LINE},${END_LINE}p" "$TARGET"
  echo "module.exports = { transportFor, apiRequest, http, https };"
} > "$EXTRACTED_FILE"

node --check "$EXTRACTED_FILE" || {
  echo "ERROR: the extracted transportFor()/apiRequest() snippet is not valid JavaScript -- has $TARGET been reshaped?" >&2
  exit 1
}

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (field-notes.md §3's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way tests/mcp-gitlab-client.test.sh's own runner is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');

const extractedPath = process.env.EXTRACTED_PATH;
const { transportFor, apiRequest, http: extractedHttp, https: extractedHttps } = require(extractedPath);

let failCount = 0;
function fail(label, detail) {
  failCount += 1;
  console.log('FAIL [' + label + ']: ' + detail);
}
function pass(label) {
  console.log('PASS ' + label);
}

async function main() {
  // --- Cases 2-3: transportFor() picks the right module by reference
  // identity, no real listener needed for the https case.
  try {
    const picked = transportFor('https://gitlab.example.invalid');
    if (picked === extractedHttps) pass('transportFor: https:// host picks the https module');
    else fail('transportFor: https:// host picks the https module', 'picked module is not require("https")');
  } catch (err) {
    fail('transportFor: https:// host picks the https module', 'threw unexpectedly: ' + err.message);
  }

  try {
    const picked = transportFor('http://127.0.0.1:1');
    if (picked === extractedHttp) pass('transportFor: http:// host picks the http module');
    else fail('transportFor: http:// host picks the http module', 'picked module is not require("http")');
  } catch (err) {
    fail('transportFor: http:// host picks the http module', 'threw unexpectedly: ' + err.message);
  }

  // --- Case 4: unsupported scheme is refused by name, never a silent
  // fall-through to https.
  try {
    transportFor('ftp://example.invalid');
    fail('transportFor: ftp:// scheme is refused', 'expected a throw, got none');
  } catch (err) {
    if (/unsupported --host scheme/.test(err.message) && /ftp:/.test(err.message)) {
      pass('transportFor: ftp:// scheme is refused');
    } else {
      fail('transportFor: ftp:// scheme is refused', 'wrong message: ' + err.message);
    }
  }

  // --- Case 5: a bare host with no scheme at all is refused the same way.
  try {
    transportFor('localhost:8929');
    fail('transportFor: bare host with no scheme is refused', 'expected a throw, got none');
  } catch (err) {
    if (/unsupported --host scheme/.test(err.message)) {
      pass('transportFor: bare host with no scheme is refused');
    } else {
      fail('transportFor: bare host with no scheme is refused', 'wrong message: ' + err.message);
    }
  }

  // --- Case 1: apiRequest() against a real http:// server on 127.0.0.1 --
  // a GET that completes, and a PUT whose body actually arrives.
  let receivedPutBody = null;
  let receivedPutContentType = null;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyText = Buffer.concat(chunks).toString('utf8');
      if (req.method === 'GET' && req.url === '/api/v4/notes/1') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ id: 1, body: 'hello from the stub' }));
        return;
      }
      if (req.method === 'PUT' && req.url === '/api/v4/notes/1') {
        receivedPutContentType = req.headers['content-type'];
        try {
          receivedPutBody = JSON.parse(bodyText);
        } catch (e) {
          receivedPutBody = null;
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ id: 1, ok: true }));
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ message: 'not found in stub' }));
    });
  });

  await new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', (err) => (err ? reject(err) : resolve()));
  });
  const port = server.address().port;
  const host = 'http://127.0.0.1:' + port;

  try {
    const getRes = await apiRequest({ host: host, method: 'GET', urlPath: '/notes/1', token: 'test-stub-token' });
    if (getRes.status === 200 && getRes.json && getRes.json.body === 'hello from the stub') {
      pass('apiRequest: GET against a real http:// server completes');
    } else {
      fail(
        'apiRequest: GET against a real http:// server completes',
        'unexpected result: status=' + getRes.status + ' json=' + JSON.stringify(getRes.json),
      );
    }
  } catch (err) {
    fail('apiRequest: GET against a real http:// server completes', 'threw: ' + (err.stack || err.message));
  }

  try {
    const putRes = await apiRequest({
      host: host,
      method: 'PUT',
      urlPath: '/notes/1',
      token: 'test-stub-token',
      body: { body: 'repaired report text' },
    });
    if (
      putRes.status === 200 &&
      receivedPutBody &&
      receivedPutBody.body === 'repaired report text' &&
      receivedPutContentType === 'application/json'
    ) {
      pass('apiRequest: PUT against a real http:// server completes and the body arrives');
    } else {
      fail(
        'apiRequest: PUT against a real http:// server completes and the body arrives',
        'status=' + putRes.status + ' receivedPutBody=' + JSON.stringify(receivedPutBody) +
          ' contentType=' + receivedPutContentType,
      );
    }
  } catch (err) {
    fail(
      'apiRequest: PUT against a real http:// server completes and the body arrives',
      'threw: ' + (err.stack || err.message),
    );
  }

  await new Promise((resolve) => server.close(resolve));

  if (failCount > 0) {
    console.log(failCount + ' case(s) failed -- see FAIL lines above.');
    process.exitCode = 1;
    return;
  }
  console.log(
    'OK: transportFor()/apiRequest() pick the right transport by --host scheme (http:// completes real ' +
      'GET+PUT calls, https:// picks the https module, an unsupported or missing scheme is refused by name)',
  );
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
NODE_EOF

EXTRACTED_PATH="$EXTRACTED_FILE" node "$RUNNER"

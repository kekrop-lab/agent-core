#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/post-mr-note.sh (#800, the docs fact for the script): it posts an MR note from a
# file and verifies the stored body byte for byte. Every case runs the REAL script as a child process
# with a stub `curl` first on PATH (the stub is a few lines of sh handing over to a node fake that
# plays GitLab's discussions/notes endpoints); no network, no real token, no real GitLab. The stub
# records every call, so a case can assert that a refused body made NO request at all.
#
# Cases: a plain post with a CRLF body is normalised to LF before it is sent and verifies; a UTF-8
# body round-trips; a NUL byte is rejected up front with no request; an anchored post must come back
# as a DiffNote (a plain note is an ERROR); a rejected request (HTTP 400) is an ERROR; a stored body
# that differs from the file is an ERROR (only GitLab's two known changes, trailing newlines and CR
# stripped, are allowed); --verify-existing posts nothing; --discussion-id posts a reply.
#
# Lives at the repository root, outside every vendored layer; wired as its own CI job
# (post-mr-note-test). Needs sh, node, mktemp, cmp, tr (coreutils).
#
# Docs facts (docs/tooling) checked here:
#   TLS-13 - post-mr-note.sh posts an MR note from a file and verifies the stored body byte for byte
#
# Usage: sh tests/post-mr-note.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed, exit non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/post-mr-note.sh"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/post-mr-note-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
  - $1"; }

# --- the fake GitLab: sh shim on PATH -> node fake ---------------------------------------------
mkdir -p "$WORK_DIR/bin" "$WORK_DIR/state"
cat > "$WORK_DIR/fake-curl.cjs" <<'NODE_EOF'
'use strict';
// Plays the three endpoints post-mr-note.sh calls. State lives in files under FAKE_STATE so the next
// curl process (a fresh one per call) sees what the previous one stored.
const fs = require('fs');
const path = require('path');
const state = process.env.FAKE_STATE;
const args = process.argv.slice(2);
let out = null;
let method = 'GET';
let dataFile = null;
let url = '';
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '-o') { out = args[i + 1]; i += 1; }
  else if (a === '-w') { i += 1; }
  else if (a === '-X') { method = args[i + 1]; i += 1; }
  else if (a === '--data-binary') { dataFile = args[i + 1].replace(/^@/, ''); i += 1; }
  else if (a === '-K') { i += 1; }
  else if (!a.startsWith('-')) { url = a; }
}
fs.appendFileSync(path.join(state, 'calls.log'), method + ' ' + url + '\n');
function read(name, dflt) {
  const p = path.join(state, name);
  return fs.existsSync(p) ? fs.readFileSync(p, 'utf8').trim() : dflt;
}
let code = 200;
let body = '{}';
if (method === 'POST') {
  const payloadText = fs.readFileSync(dataFile, 'utf8');
  fs.writeFileSync(path.join(state, 'last-payload.json'), payloadText);
  const payload = JSON.parse(payloadText);
  // GitLab strips trailing newlines from a stored note body.
  fs.writeFileSync(path.join(state, 'stored-body.txt'), payload.body.replace(/\n+$/, ''));
  code = Number(read('post-code', '201'));
  const type = read('note-type', payload.position ? 'DiffNote' : 'null');
  const typeJson = type === 'null' ? 'null' : '"' + type + '"';
  body = code === 201
    ? '{"id":"0a1b2c","notes":[{"id":4242,"type":' + typeJson + '}]}'
    : '{"message":"rejected"}';
} else if (/\/notes\/\d+$/.test(url)) {
  const override = path.join(state, 'get-body.txt');
  const storedPath = path.join(state, 'stored-body.txt');
  const raw = fs.existsSync(override) ? fs.readFileSync(override, 'utf8') : (fs.existsSync(storedPath) ? fs.readFileSync(storedPath, 'utf8') : '');
  body = JSON.stringify({ id: 4242, body: raw });
} else {
  body = '{"diff_refs":{"base_sha":"aaaa","start_sha":"bbbb","head_sha":"cccc"}}';
}
if (out) fs.writeFileSync(out, body);
process.stdout.write(String(code));
NODE_EOF
cat > "$WORK_DIR/bin/curl" <<EOF
#!/bin/sh
# Drain the token config the real call pipes on stdin.
cat >/dev/null
exec node "$WORK_DIR/fake-curl.cjs" "\$@"
EOF
chmod +x "$WORK_DIR/bin/curl"

# run_note <args...>: sets RC and OUT (stdout+stderr); the fake's state is reset by reset_state.
reset_state() { rm -f "$WORK_DIR"/state/*; }
run_note() {
  set +e
  OUT="$(PATH="$WORK_DIR/bin:$PATH" FAKE_STATE="$WORK_DIR/state" GITLAB_TOKEN=test-token-123 \
    sh "$SCRIPT" --host http://gitlab.invalid --project grp/proj --mr-iid 7 "$@" 2>&1)"
  RC=$?
  set -e
}
calls() { cat "$WORK_DIR/state/calls.log" 2>/dev/null || true; }
expect() { # <label> <want-rc> [substring]
  [ "$RC" -eq "$2" ] || fail "$1: expected exit $2, got $RC: $OUT"
  if [ $# -ge 3 ]; then
    case "$OUT" in *"$3"*) ;; *) fail "$1: output lacks '$3': $OUT" ;; esac
  fi
}

# 1. plain post, CRLF source with trailing blank lines and non-ASCII text: verifies, and the request
#    body carries no CR byte.
reset_state
printf 'caf\303\251 line one\r\nline two\r\n\r\n' > "$WORK_DIR/body1.txt"
run_note --body-file "$WORK_DIR/body1.txt"
expect "plain post verifies" 0 "post-verify passed"
if grep -q "$(printf '\r')" "$WORK_DIR/state/last-payload.json" 2>/dev/null; then
  fail "plain post: the request body still carries a CR byte"
fi
case "$(calls)" in
  *"POST http://gitlab.invalid/api/v4/projects/grp%2Fproj/merge_requests/7/discussions"*"GET http://gitlab.invalid/api/v4/projects/grp%2Fproj/merge_requests/7/notes/4242"*) ;;
  *) fail "plain post: expected one POST to discussions then a re-fetch of notes/4242, saw: $(calls)" ;;
esac

# 2. a NUL byte is rejected up front: ERROR, exit 1, no request at all.
reset_state
printf 'before\000after\n' > "$WORK_DIR/body-nul.txt"
run_note --body-file "$WORK_DIR/body-nul.txt"
expect "NUL byte rejected" 1 "NUL byte"
[ -z "$(calls)" ] || fail "NUL byte: a request was made: $(calls)"

# 3. anchored post: the note must come back as a DiffNote.
reset_state
printf 'inline finding\n' > "$WORK_DIR/body3.txt"
run_note --body-file "$WORK_DIR/body3.txt" --new-path src/a.txt --new-line 12
expect "anchored post verifies as DiffNote" 0 "type DiffNote"
grep -q '"new_line":12' "$WORK_DIR/state/last-payload.json" || fail "anchored post: the payload lacks the position"
reset_state
printf 'plain' > "$WORK_DIR/state/note-type"
run_note --body-file "$WORK_DIR/body3.txt" --new-path src/a.txt --new-line 12
expect "anchored post answered as a plain note" 1 "not DiffNote"

# 4. a rejected request (HTTP 400) is an ERROR.
reset_state
printf '400' > "$WORK_DIR/state/post-code"
run_note --body-file "$WORK_DIR/body3.txt"
expect "rejected request" 1 "failed with HTTP 400"

# 5. a stored body that differs from the file (beyond trailing newlines and CR) is an ERROR.
reset_state
printf 'sent text\n' > "$WORK_DIR/body5.txt"
printf 'sent tex' > "$WORK_DIR/state/get-body.txt"
run_note --body-file "$WORK_DIR/body5.txt"
expect "stored body differs" 1 "post-verify FAILED"

# 6. --verify-existing re-checks a stored note and posts nothing.
reset_state
printf 'existing note' > "$WORK_DIR/state/get-body.txt"
printf 'existing note\n' > "$WORK_DIR/body6.txt"
run_note --body-file "$WORK_DIR/body6.txt" --verify-existing 4242
expect "verify-existing matches" 0 "post-verify passed"
case "$(calls)" in *POST*) fail "verify-existing: a POST was made: $(calls)" ;; esac

# 7. --discussion-id posts a reply into that discussion.
reset_state
run_note --body-file "$WORK_DIR/body3.txt" --discussion-id 0a1b2c
expect "reply verifies" 0 "created reply note"
case "$(calls)" in *"POST http://gitlab.invalid/api/v4/projects/grp%2Fproj/merge_requests/7/discussions/0a1b2c/notes"*) ;; *) fail "reply: expected a POST to discussions/0a1b2c/notes, saw: $(calls)" ;; esac

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAIL: $FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: post-mr-note.sh oracle passed (CRLF body normalised and verified, UTF-8 round trip, NUL byte rejected with no request, anchored post must be a DiffNote, rejected request, mismatching stored body, --verify-existing posts nothing, --discussion-id reply)"

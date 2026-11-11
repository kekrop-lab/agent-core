#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/git-credential-agent.sh (#264) — the read-only git
# credential helper that replaces pushing with the token in the command
# line. Every case runs the REAL script, never a re-implementation, against
# throwaway scratch state built fresh for this run.
#
# Case groups:
#   1. The get/store/erase protocol, direct invocation, no git process
#      involved: a known host answers, an unknown host is refused,
#      store/erase are silent no-ops (exit 0, no output, #1043) that never touch the PAT file, a missing PAT
#      file is refused.
#   1b. By-user mode (Task #1042): `<host> --by-user <secrets-dir> <op>` reads
#      <secrets-dir>/<user>.pat for the username= line git sends (agent.pat
#      fallback), answers `username=<user>`, and refuses a username that is
#      not a plain role name (no path traversal), a missing username, an
#      empty or absent PAT, a wrong host; store and erase stay silent no-ops.
#   2. The token never shows up in a traced command line for the explicit-file
#      invocation (`git -c credential.helper= -c
#      credential.helper='!"<helper>" "<host>" "<pat-file>"' push origin
#      <branch>`) — asserted by scanning `set -x` xtrace output.
#   3. An end-to-end push against a local throwaway git repository — no
#      network beyond 127.0.0.1, no real GitLab — proving the credential
#      helper is genuinely exercised (a wrong token is rejected) and that
#      the tracking ref updates on success, using
#      tests/fixtures/git-credential-agent/smart-http-bridge.cjs (a
#      minimal Basic-Auth-gated implementation of git's smart-HTTP
#      receive-pack protocol via `git receive-pack --stateless-rpc`,
#      test-only infrastructure, not a shipped tool).
#
# Usage: sh tests/git-credential-agent.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-7 - the credential helper answers the credential protocol from a role's PAT file
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HELPER="$REPO_ROOT/tooling/git-credential-agent.sh"
BRIDGE="$SCRIPT_DIR/fixtures/git-credential-agent/smart-http-bridge.cjs"

[ -f "$HELPER" ] || { echo "ERROR: helper not found at $HELPER" >&2; exit 1; }
[ -f "$BRIDGE" ] || { echo "ERROR: bridge fixture not found at $BRIDGE" >&2; exit 1; }

TMPDIR=$(mktemp -d)
BRIDGE_PID=""
cleanup() {
  [ -n "$BRIDGE_PID" ] && kill "$BRIDGE_PID" 2>/dev/null || true
  rm -rf "$TMPDIR"
}
trap cleanup EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# ---------------------------------------------------------------------------
# Case group 1
# ---------------------------------------------------------------------------
PAT_FILE="$TMPDIR/valid.pat"
printf 'glpat-testtoken-0001\n' > "$PAT_FILE"

expected_get=$(printf 'username=token\npassword=%s' 'glpat-testtoken-0001')
# Stderr of the known-host call is captured (not just discarded) so a stray
# diagnostic the helper writes on its success path — e.g. a debug line
# appended after the token is already read — is caught here too, not only
# on stdout: the token must appear on NEITHER stream.
GET_OK_ERR="$TMPDIR/get-ok.err"
get_ok=$(printf 'protocol=http\nhost=localhost:8929\n\n' | sh "$HELPER" 'localhost:8929' "$PAT_FILE" get 2>"$GET_OK_ERR")
[ "$get_ok" = "$expected_get" ] || fail "get/known-host: expected [$expected_get], got [$get_ok]"
if grep -F 'glpat-testtoken-0001' "$GET_OK_ERR" >/dev/null 2>&1; then
  fail "get/known-host: token leaked on stderr: $(cat "$GET_OK_ERR")"
fi

if out=$(printf 'protocol=http\nhost=evil.example\n\n' | sh "$HELPER" 'localhost:8929' "$PAT_FILE" get 2>/dev/null); then
  fail "get/unknown-host: expected non-zero exit, got success with output: $out"
elif [ -n "$out" ]; then
  fail "get/unknown-host: expected empty stdout on refusal, got: $out"
fi

# Lookalike hosts: a substring/prefix/port-differing relative of the
# configured host must be refused exactly like an unrelated one — strict
# equality, never a loose match. Each case below pins one specific way a
# `!=` comparison could be weakened into something a lookalike host slips
# through.
#
# 1. Incoming host is a strict PREFIX of the configured one (missing the
#    port entirely). Would slip through a mutant that accepts whenever the
#    configured host STARTS WITH the incoming host
#    (`case "$expected_host" in "$host"*) ... `).
if out=$(printf 'protocol=http\nhost=localhost\n\n' | sh "$HELPER" 'localhost:8929' "$PAT_FILE" get 2>/dev/null); then
  fail "get/lookalike-prefix-host: expected non-zero exit, got success with output: $out"
elif [ -n "$out" ]; then
  fail "get/lookalike-prefix-host: expected empty stdout on refusal, got: $out"
fi

# 2. Configured host appears as a SUBSTRING of the incoming one, with
#    unrelated text on both sides. Would slip through a mutant that accepts
#    whenever the incoming host CONTAINS the configured one
#    (`case "$host" in *"$expected_host"*) ... `).
if out=$(printf 'protocol=http\nhost=evil-localhost:8929.evil.example\n\n' | sh "$HELPER" 'localhost:8929' "$PAT_FILE" get 2>/dev/null); then
  fail "get/lookalike-substring-host: expected non-zero exit, got success with output: $out"
elif [ -n "$out" ]; then
  fail "get/lookalike-substring-host: expected empty stdout on refusal, got: $out"
fi

# 3. Same hostname, DIFFERENT port. Would slip through a mutant that
#    compares only the part before the colon and ignores the port.
if out=$(printf 'protocol=http\nhost=localhost:9999\n\n' | sh "$HELPER" 'localhost:8929' "$PAT_FILE" get 2>/dev/null); then
  fail "get/lookalike-port-host: expected non-zero exit, got success with output: $out"
elif [ -n "$out" ]; then
  fail "get/lookalike-port-host: expected empty stdout on refusal, got: $out"
fi

# store / erase are silent no-ops (#1043): exit 0, empty stdout AND stderr, the PAT file is neither changed nor
# deleted, and no file appears beside it (the helper never writes). Captured output goes to a subdirectory, so the
# before/after listing of $TMPDIR sees only what the helper itself might create.
mkdir "$TMPDIR/silent-out"
before_content=$(cat "$PAT_FILE")
before_listing=$(ls -A "$TMPDIR")
silent_op() { # <name> <request-body> <helper args...>
  name=$1 input=$2
  shift 2
  printf '%b' "$input" | sh "$HELPER" "$@" >"$TMPDIR/silent-out/stdout" 2>"$TMPDIR/silent-out/stderr" || fail "$name: expected exit 0, got $?"
  if [ -s "$TMPDIR/silent-out/stdout" ]; then fail "$name: expected empty stdout, got: $(cat "$TMPDIR/silent-out/stdout")"; fi
  if [ -s "$TMPDIR/silent-out/stderr" ]; then fail "$name: expected empty stderr, got: $(cat "$TMPDIR/silent-out/stderr")"; fi
}
silent_op store 'protocol=http\nhost=localhost:8929\nusername=token\npassword=newtoken\n\n' 'localhost:8929' "$PAT_FILE" store
silent_op erase 'protocol=http\nhost=localhost:8929\n\n' 'localhost:8929' "$PAT_FILE" erase
# A request for a host the helper is not configured for is a silent no-op too (nothing is read or answered), as is an empty stdin.
silent_op store-other-host 'protocol=http\nhost=evil.example\n\n' 'localhost:8929' "$PAT_FILE" store
silent_op store-empty-stdin '' 'localhost:8929' "$PAT_FILE" store
if [ "$before_content" != "$(cat "$PAT_FILE")" ]; then fail "store/erase: PAT file content changed"; fi
if [ "$before_listing" != "$(ls -A "$TMPDIR")" ]; then fail "store/erase: a file was created or removed"; fi

if out=$(printf 'protocol=http\nhost=localhost:8929\n\n' | sh "$HELPER" 'localhost:8929' "$TMPDIR/missing.pat" get 2>/dev/null); then
  fail "get/missing-pat-file: expected non-zero exit, got success"
fi

# An empty PAT file, an unknown operation and a wrong argument count each exit 1 with one ERROR line on
# stderr (the usage for a wrong count), empty stdout, and never print the token.
: > "$TMPDIR/empty.pat"
refused_case() { # <name> <pat-file> <operation>
  err=$(printf 'protocol=http\nhost=localhost:8929\n\n' | sh "$HELPER" 'localhost:8929' "$2" "$3" 2>&1 >"$TMPDIR/vout") && fail "get/$1: expected non-zero exit"
  [ ! -s "$TMPDIR/vout" ] || fail "get/$1: expected empty stdout"
  case "$err" in ERROR:*) ;; *) fail "get/$1: expected an ERROR: line on stderr, got: $err" ;; esac
  case "$err" in *glpat-testtoken-0001*) fail "get/$1: a diagnostic printed the token" ;; esac
}
refused_case empty-pat "$TMPDIR/empty.pat" get
refused_case unknown-op "$PAT_FILE" fetch
err=$(printf '\n' | sh "$HELPER" 'localhost:8929' "$PAT_FILE" 2>&1 >/dev/null) && fail "wrong-arg-count: expected non-zero exit"
case "$err" in *Usage:*) ;; *) fail "wrong-arg-count: expected the usage on stderr, got: $err" ;; esac

# CR and LF are stripped from the token (a PAT file saved with CRLF endings).
printf 'glpat-crlf-0002\r\n' > "$TMPDIR/crlf.pat"
got=$(printf 'protocol=http\nhost=localhost:8929\n\n' | sh "$HELPER" 'localhost:8929' "$TMPDIR/crlf.pat" get)
[ "$got" = "$(printf 'username=token\npassword=glpat-crlf-0002')" ] || fail "get/crlf-pat: CR/LF not stripped from the token, got: $got"

# ---------------------------------------------------------------------------
# Case group 1b — by-user mode (Task #1042): `<host> --by-user <secrets-dir> <op>` reads <secrets-dir>/<user>.pat for the
# username= line git sends, falling back to agent.pat; a username that is not a plain role name is refused.
# ---------------------------------------------------------------------------
BU_DIR="$TMPDIR/by-user-pats"
mkdir -p "$BU_DIR"
printf 'glpat-coder-0003\n' > "$BU_DIR/coder.pat"
printf 'glpat-agent-0004\r\n' > "$BU_DIR/agent.pat"
: > "$BU_DIR/empty-role.pat"
# A decoy OUTSIDE the secrets directory: a path built from `../decoy` would read it.
printf 'glpat-decoy-0005\n' > "$TMPDIR/decoy.pat"

by_user_get() { # <username-line-or-empty> <host> -> stdout; status via $?
  if [ -n "$1" ]; then
    printf 'protocol=http\nhost=%s\n%s\n\n' "$2" "$1" | sh "$HELPER" 'localhost:8929' --by-user "$BU_DIR" get 2>"$TMPDIR/bu.err"
  else
    printf 'protocol=http\nhost=%s\n\n' "$2" | sh "$HELPER" 'localhost:8929' --by-user "$BU_DIR" get 2>"$TMPDIR/bu.err"
  fi
}

got=$(by_user_get 'username=coder' 'localhost:8929') || fail "by-user/own-pat: unexpected failure: $(cat "$TMPDIR/bu.err")"
[ "$got" = "$(printf 'username=coder\npassword=glpat-coder-0003')" ] || fail "by-user/own-pat: got [$got]"
got=$(by_user_get 'username=tech-writer' 'localhost:8929') || fail "by-user/agent-fallback: unexpected failure: $(cat "$TMPDIR/bu.err")"
[ "$got" = "$(printf 'username=tech-writer\npassword=glpat-agent-0004')" ] || fail "by-user/agent-fallback: got [$got]"

by_user_refused() { # <label> <username-line-or-empty> <host>
  if out=$(by_user_get "$2" "$3"); then
    fail "by-user/$1: expected non-zero exit, got success with output: $out"
  elif [ -n "$out" ]; then
    fail "by-user/$1: expected empty stdout on refusal, got: $out"
  fi
  case "$(cat "$TMPDIR/bu.err")" in ERROR:*) ;; *) fail "by-user/$1: expected an ERROR: line on stderr, got: $(cat "$TMPDIR/bu.err")" ;; esac
  case "$(cat "$TMPDIR/bu.err")" in *glpat-*) fail "by-user/$1: a diagnostic printed a token" ;; esac
}
by_user_refused wrong-host 'username=coder' 'evil.example'
by_user_refused no-username-line '' 'localhost:8929'
by_user_refused empty-username 'username=' 'localhost:8929'
by_user_refused empty-pat-file 'username=empty-role' 'localhost:8929'
# Path traversal and other non-role names: refused, and the decoy outside the directory is never read.
by_user_refused traversal-dotdot 'username=../decoy' 'localhost:8929'
by_user_refused traversal-dotdot-only 'username=..' 'localhost:8929'
by_user_refused slash 'username=a/b' 'localhost:8929'
by_user_refused backslash 'username=a\b' 'localhost:8929'
by_user_refused dot 'username=coder.pat' 'localhost:8929'
by_user_refused colon 'username=C:coder' 'localhost:8929'
by_user_refused space 'username=co der' 'localhost:8929'
# No file for the user and no agent.pat at all -> refused.
NO_AGENT_DIR="$TMPDIR/by-user-no-agent"
mkdir -p "$NO_AGENT_DIR"
if out=$(printf 'protocol=http\nhost=localhost:8929\nusername=coder\n\n' | sh "$HELPER" 'localhost:8929' --by-user "$NO_AGENT_DIR" get 2>/dev/null); then
  fail "by-user/no-pat-at-all: expected non-zero exit, got success with output: $out"
fi
# store / erase are silent no-ops in by-user mode too and touch nothing.
by_user_listing=$(ls -A "$BU_DIR")
for op in store erase; do
  silent_op "by-user/$op" 'protocol=http\nhost=localhost:8929\nusername=coder\npassword=x\n\n' 'localhost:8929' --by-user "$BU_DIR" "$op"
done
if [ "$(cat "$BU_DIR/coder.pat")" != "glpat-coder-0003" ]; then fail "by-user: store/erase changed the PAT file"; fi
if [ "$by_user_listing" != "$(ls -A "$BU_DIR")" ]; then fail "by-user: store/erase created or removed a file"; fi
# `--by-user` without its directory is a 3-argument call: the explicit-file mode, and no file is named `--by-user`.
err=$(printf 'protocol=http\nhost=localhost:8929\n\n' | sh "$HELPER" 'localhost:8929' --by-user get 2>&1 >/dev/null) && fail "by-user/missing-dir: expected a non-zero exit"
case "$err" in ERROR:*) ;; *) fail "by-user/missing-dir: expected an ERROR: line on stderr, got: $err" ;; esac

# ---------------------------------------------------------------------------
# Case group 2 — token absent from a traced command line
# ---------------------------------------------------------------------------
TRACE_REPO="$TMPDIR/trace-repo"
mkdir -p "$TRACE_REPO"
git init -q -b main "$TRACE_REPO"
git -C "$TRACE_REPO" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
git -C "$TRACE_REPO" remote add origin "http://127.0.0.1:1/bogus.git"
TRACE_LOG="$TMPDIR/trace.log"
# The push itself is expected to fail (nothing listens on port 1) — only
# the traced command line matters here, not whether the push succeeds.
(
  cd "$TRACE_REPO"
  set -x
  git -c credential.helper= -c credential.helper="!\"$HELPER\" \"127.0.0.1:1\" \"$PAT_FILE\"" push origin main
) >/dev/null 2>"$TRACE_LOG" || true
if grep -F 'glpat-testtoken-0001' "$TRACE_LOG" >/dev/null 2>&1; then
  fail "traced command line leaked the token: $(cat "$TRACE_LOG")"
fi

# ---------------------------------------------------------------------------
# Case group 3 — end-to-end push against a local throwaway git repository
# ---------------------------------------------------------------------------
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required for the end-to-end push case" >&2; exit 1; }

REMOTE_DIR="$TMPDIR/remote.git"
git init -q --bare "$REMOTE_DIR"

REAL_TOKEN="e2e-secret-token-9999"
REAL_PAT="$TMPDIR/e2e.pat"
printf '%s\n' "$REAL_TOKEN" > "$REAL_PAT"
WRONG_PAT="$TMPDIR/e2e-wrong.pat"
WRONG_TOKEN="wrong-token-0000"
printf '%s\n' "$WRONG_TOKEN" > "$WRONG_PAT"

BRIDGE_LOG="$TMPDIR/bridge.log"
node "$BRIDGE" "$REMOTE_DIR" "$REAL_TOKEN" >"$BRIDGE_LOG" 2>&1 &
BRIDGE_PID=$!

PORT=""
i=0
while [ "$i" -lt 30 ]; do
  if [ -s "$BRIDGE_LOG" ]; then
    PORT=$(sed -n 's/^LISTENING //p' "$BRIDGE_LOG" | head -n1)
    [ -n "$PORT" ] && break
  fi
  i=$((i + 1))
  sleep 1
done
[ -n "$PORT" ] || { echo "ERROR: bridge server did not report a port: $(cat "$BRIDGE_LOG")" >&2; exit 1; }

WORK_DIR="$TMPDIR/work"
mkdir -p "$WORK_DIR"
git init -q -b main "$WORK_DIR"
git -C "$WORK_DIR" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m "e2e commit"
git -C "$WORK_DIR" remote add origin "http://127.0.0.1:$PORT/remote.git"

# Wrong token: the push must fail — proves the bridge (and therefore the
# credential helper feeding it) is genuinely exercised, not bypassed.
if git -C "$WORK_DIR" -c credential.helper= -c credential.helper="!\"$HELPER\" \"127.0.0.1:$PORT\" \"$WRONG_PAT\"" push origin main >"$TMPDIR/wrong-push.log" 2>&1; then
  fail "e2e: push with the wrong token unexpectedly succeeded"
fi
# The helper is genuinely exercised here (unlike case group 2, where the
# connection fails before git ever asks it anything): its own captured
# output — the only stream it can actually write to in this path — must
# never contain either the real or the wrong token.
if grep -F "$REAL_TOKEN" "$TMPDIR/wrong-push.log" >/dev/null 2>&1; then
  fail "e2e: wrong-push.log leaked the real token"
fi
if grep -F "$WRONG_TOKEN" "$TMPDIR/wrong-push.log" >/dev/null 2>&1; then
  fail "e2e: wrong-push.log leaked the wrong token"
fi

# Real token: the push must succeed and the tracking ref must update, both
# locally (git status -sb reads clean) and on the remote bare repository.
if ! git -C "$WORK_DIR" -c credential.helper= -c credential.helper="!\"$HELPER\" \"127.0.0.1:$PORT\" \"$REAL_PAT\"" push origin main >"$TMPDIR/right-push.log" 2>&1; then
  fail "e2e: push with the correct token failed: $(cat "$TMPDIR/right-push.log")"
else
  work_head=$(git -C "$WORK_DIR" rev-parse HEAD)
  tracking_ref=$(git -C "$WORK_DIR" rev-parse origin/main 2>/dev/null || echo "MISSING")
  remote_ref=$(git -C "$REMOTE_DIR" rev-parse refs/heads/main 2>/dev/null || echo "MISSING")
  [ "$tracking_ref" = "$work_head" ] || fail "e2e: origin/main tracking ref did not update (got $tracking_ref, expected $work_head)"
  [ "$remote_ref" = "$work_head" ] || fail "e2e: remote bare repository ref did not update (got $remote_ref, expected $work_head)"
fi
if grep -F "$REAL_TOKEN" "$TMPDIR/right-push.log" >/dev/null 2>&1; then
  fail "e2e: right-push.log leaked the real token"
fi

kill "$BRIDGE_PID" 2>/dev/null || true
BRIDGE_PID=""

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: all git-credential-agent.sh cases passed (get/store/erase protocol + host refusal + by-user mode with agent.pat fallback and plain-role-name check + token absent from traced command line + end-to-end push against a local throwaway git repository)"

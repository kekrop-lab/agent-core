#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the skip-if-present switch of the image-build template (core/ci/container-image-build.yml) and for its
# registry-disabled branch. It RUNS the template's own script, cut out of the fragment with every `/kaniko` path
# pointed at a scratch directory, against a stub builder (`/kaniko/executor` records its argument vector) and a
# fake project registry that answers like a GitLab one: a token endpoint that wants the job credentials as Basic,
# and manifests that want the bearer token it issued. So what is asserted is what the job really does: asks the
# registry, and builds or does not build.
#
# Docs facts checked here:
#   TOOL-IMG-13  the job asks the project registry whether `<name>:<tag>` exists: present it exits 0 and builds
#                nothing; absent (and on any answer it cannot read) it builds and pushes
#   TOOL-IMG-15  with the Container Registry disabled (`CI_REGISTRY_IMAGE` empty) the job fails with exit 1 and ONE
#                line that says to enable the Container Registry in the project settings, and builds nothing
#   VEN-CTR-2    the skip-if-present switch: set, the check runs; unset, the job always builds and asks nothing
#   VEN-CTR-4    the check uses the tools of the builder image and no privileged mode, no socket
#
# The check runs `wget` (the builder image's busybox one). When the host has none, a small node program with the
# same command line stands in for it, so the test runs anywhere; the real busybox `wget` of the builder image is
# proven by the live probe jobs of the merge request pipeline. Lives at the repository ROOT, outside every vendored
# layer; picked up by the tests-core CI job. Needs sh, awk, sed, grep, base64, tr, node; no network, no token.
#
# Usage: sh tests/container-image-presence.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
FRAGMENT="$SCRIPT_DIR/../core/ci/container-image-build.yml"
[ -f "$FRAGMENT" ] || { echo "ERROR: $FRAGMENT not found" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
SERVER_PIDS=""
cleanup() {
  for pid in $SERVER_PIDS; do kill "$pid" 2>/dev/null || true; done
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}
assert_eq() {
  CASES=$((CASES + 1))
  [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"
}
assert_has() {
  CASES=$((CASES + 1))
  case "$2" in *"$3"*) ;; *) fail "$1" "expected [$3] in: $2" ;; esac
}
assert_lacks() {
  CASES=$((CASES + 1))
  case "$2" in *"$3"*) fail "$1" "did not expect [$3] in: $2" ;; *) ;; esac
}

# ---- the template's script, pointed at a scratch /kaniko with a stub executor ---------------------------
SCRIPT_FILE="$WORK_DIR/template-script.sh"
awk '/^  script:/ {s=1; next} s && /^    - \|/ {b=1; next} b {sub(/^      /, ""); print}' "$FRAGMENT" \
  | sed "s#/kaniko#$WORK_DIR/kaniko#g" > "$SCRIPT_FILE"
[ -s "$SCRIPT_FILE" ] || { echo "ERROR: could not cut the script out of $FRAGMENT" >&2; exit 1; }
mkdir -p "$WORK_DIR/kaniko"
cat > "$WORK_DIR/kaniko/executor" <<'STUB'
#!/bin/sh
# Stub builder: records that it ran and its argument vector, one argument per line.
dir="$(dirname "$0")"
: > "$dir/built"
for a in "$@"; do printf '%s\n' "$a" >> "$dir/built"; done
STUB
chmod +x "$WORK_DIR/kaniko/executor"

# ---- wget: the host's own, else a node stand-in with the busybox command line and output ------------------
BIN_DIR="$WORK_DIR/bin"
mkdir -p "$BIN_DIR"
if ! command -v wget >/dev/null 2>&1; then
  cat > "$WORK_DIR/wget-shim.cjs" <<'SHIM'
// Stand-in for busybox `wget -S -q -T N -O FILE --header 'K: V' URL`: GET over plain HTTP, status line on stderr
// with -S, exit 1 with busybox's message on a 4xx/5xx or when nothing answers. An https URL never connects
// (no TLS here), exactly like a plain-HTTP registry seen by the real tool: no status line at all.
'use strict';
const http = require('http');
const fs = require('fs');
const a = process.argv.slice(2);
let show = false;
let out = null;
let url = '';
const headers = {};
for (let i = 0; i < a.length; i++) {
  const x = a[i];
  if (x === '-S') show = true;
  else if (x === '-q') continue;
  else if (x === '-T') i++;
  else if (x === '-O') out = a[++i];
  else if (x === '--header') {
    const v = a[++i];
    const k = v.indexOf(':');
    headers[v.slice(0, k).trim()] = v.slice(k + 1).trim();
  } else url = x;
}
if (!/^http:\/\//.test(url)) {
  process.stderr.write('wget: error getting response: Connection reset by peer\n');
  process.exit(1);
}
http.get(url, { headers }, (res) => {
  const chunks = [];
  res.on('data', (d) => chunks.push(d));
  res.on('end', () => {
    if (show) process.stderr.write(`  HTTP/1.1 ${res.statusCode} ${res.statusMessage}\n`);
    if (res.statusCode >= 400) {
      process.stderr.write(`wget: server returned error: HTTP/1.1 ${res.statusCode} ${res.statusMessage}\n`);
      process.exit(1);
    }
    const body = Buffer.concat(chunks);
    if (out === '-') process.stdout.write(body);
    // MSYS rewrites /dev/null to nul in the argv of a Windows program: both mean "no file"
    else if (out && out !== '/dev/null' && out !== 'nul') fs.writeFileSync(out, body);
  });
}).on('error', (e) => {
  process.stderr.write(`wget: can't connect to remote host: ${e.message}\n`);
  process.exit(1);
});
SHIM
  printf '#!/bin/sh\nexec node "%s" "$@"\n' "$WORK_DIR/wget-shim.cjs" > "$BIN_DIR/wget"
  chmod +x "$BIN_DIR/wget"
fi

# ---- the fake project registry -------------------------------------------------------------------------
# argv: <mode> <port file> <log file>; mode `bearer` answers like GitLab (token endpoint, manifests behind the token),
# mode `basic` has no token endpoint and takes the job credentials as Basic on the manifest itself. The tags that exist
# are `grp/proj/agent-core-base:1`. Every request is appended to the log as `METHOD PATH AUTH-KIND ACCEPT-GIVEN`.
cat > "$WORK_DIR/registry.cjs" <<'SERVER'
'use strict';
const http = require('http');
const fs = require('fs');
const [mode, portFile, logFile] = process.argv.slice(2);
const BASIC = `Basic ${Buffer.from('gitlab-ci-token:job-secret').toString('base64')}`;
const TOKEN = 'issued-token';
const TAGS = new Set(['grp/proj/agent-core-base:1']);
const kind = (h) => (h || '').split(' ')[0] || 'none';
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  fs.appendFileSync(logFile, `${req.method} ${url.pathname} ${kind(req.headers.authorization)} ${req.headers.accept ? 'accept' : 'no-accept'}\n`);
  if (url.pathname === '/jwt/auth') {
    if (mode !== 'bearer') { res.writeHead(404); return res.end(); }
    if (req.headers.authorization !== BASIC) { res.writeHead(401); return res.end('{}'); }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ token: TOKEN, access_token: TOKEN }));
  }
  const allowed = mode === 'bearer' ? `Bearer ${TOKEN}` : BASIC;
  if (req.headers.authorization !== allowed) {
    res.writeHead(401, { 'content-type': 'application/json' });
    return res.end('{"errors":[{"code":"UNAUTHORIZED"}]}');
  }
  const m = /^\/v2\/(.+)\/manifests\/(.+)$/.exec(url.pathname);
  if (m && TAGS.has(`${m[1]}:${m[2]}`)) {
    res.writeHead(200, { 'content-type': 'application/vnd.oci.image.index.v1+json' });
    return res.end('{}');
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end('{"errors":[{"code":"MANIFEST_UNKNOWN"}]}');
});
server.listen(0, '127.0.0.1', () => fs.writeFileSync(portFile, String(server.address().port)));
// A safety net: a registry nobody stopped ends itself.
setTimeout(() => process.exit(0), 180000).unref();
SERVER

# start_registry <mode>: sets PORT and LOG
start_registry() {
  _pf="$WORK_DIR/port.$1"
  LOG="$WORK_DIR/log.$1"
  : > "$LOG"
  node "$WORK_DIR/registry.cjs" "$1" "$_pf" "$LOG" &
  SERVER_PIDS="$SERVER_PIDS $!"
  _n=0
  while [ ! -s "$_pf" ]; do
    _n=$((_n + 1))
    [ "$_n" -lt 100 ] || { echo "ERROR: the fake registry ($1) did not start" >&2; exit 1; }
    sleep 0.1
  done
  PORT="$(cat "$_pf")"
}

# run_job <name> [VAR=value ...]: runs the script; OUT = stdout+stderr, RC = exit code, BUILT = yes|no, VECTOR = the
# argument vector the stub builder recorded. The defaults describe an enabled registry at 127.0.0.1:$PORT.
run_job() {
  _name="$1"
  shift
  rm -f "$WORK_DIR/kaniko/built"
  RC=0
  OUT="$(env -i PATH="$BIN_DIR:$PATH" \
    CI_REGISTRY="127.0.0.1:$PORT" CI_SERVER_URL="http://127.0.0.1:$PORT" \
    CI_REGISTRY_USER="gitlab-ci-token" CI_REGISTRY_PASSWORD="job-secret" CI_REGISTRY_IMAGE="127.0.0.1:$PORT/grp/proj" \
    CI_PROJECT_DIR="/builds/grp/proj" IMAGE_BUILD_DOCKERFILE="Dockerfile" IMAGE_BUILD_CONTEXT="/builds/grp/proj" \
    IMAGE_BUILD_IMAGE="127.0.0.1:$PORT/grp/proj/agent-core-base" IMAGE_BUILD_TAG="1" \
    IMAGE_BUILD_DIGEST_FILE="" IMAGE_BUILD_CACHE_REPO="" IMAGE_BUILD_SKIP_IF_PRESENT="1" \
    "$@" sh "$SCRIPT_FILE" 2>&1)" || RC=$?
  if [ -f "$WORK_DIR/kaniko/built" ]; then BUILT=yes; VECTOR="$(cat "$WORK_DIR/kaniko/built")"; else BUILT=no; VECTOR=""; fi
}

# ---- 1. a GitLab-like registry: present, absent, switch unset, wrong credentials -------------------------
start_registry bearer
BEARER_LOG="$LOG"

run_job present
assert_eq "TOOL-IMG-13 present: exits 0" "0" "$RC"
assert_eq "TOOL-IMG-13 present: the builder never runs" "no" "$BUILT"
assert_has "TOOL-IMG-13 present: says so" "$OUT" "present: 127.0.0.1:$PORT/grp/proj/agent-core-base:1"
assert_lacks "TOOL-IMG-13 present: does not say it builds" "$OUT" "building"
LOG_TEXT="$(cat "$BEARER_LOG")"
assert_has "TOOL-IMG-13 present: the pull token is asked for with the job credentials as Basic" "$LOG_TEXT" "GET /jwt/auth Basic "
assert_has "TOOL-IMG-13 present: the manifest is read with the issued bearer token and an Accept header" "$LOG_TEXT" "GET /v2/grp/proj/agent-core-base/manifests/1 Bearer accept"
assert_lacks "TOOL-IMG-13 present: nothing is pushed or written" "$LOG_TEXT" "POST"
assert_lacks "TOOL-IMG-13 present: the credentials never reach a log line" "$OUT" "job-secret"

run_job absent IMAGE_BUILD_TAG="probe-77"
assert_eq "TOOL-IMG-13 absent: exits 0 after the build" "0" "$RC"
assert_eq "TOOL-IMG-13 absent: the builder runs" "yes" "$BUILT"
assert_has "TOOL-IMG-13 absent: says it builds" "$OUT" "absent: 127.0.0.1:$PORT/grp/proj/agent-core-base:probe-77"
assert_has "TOOL-IMG-13 absent: the destination is the checked tag" "$VECTOR" "127.0.0.1:$PORT/grp/proj/agent-core-base:probe-77"
assert_has "TOOL-IMG-13 absent: the answer of the registry is named" "$OUT" "answer [404]"

: > "$BEARER_LOG"
run_job switch-unset IMAGE_BUILD_SKIP_IF_PRESENT=""
assert_eq "VEN-CTR-2 switch unset: the builder runs although the tag exists" "yes" "$BUILT"
assert_eq "VEN-CTR-2 switch unset: the registry is not asked at all" "" "$(cat "$BEARER_LOG")"

run_job wrong-credentials CI_REGISTRY_PASSWORD="not-the-secret"
assert_eq "TOOL-IMG-13 an answer it cannot read (401): builds, never skips" "yes" "$BUILT"
assert_has "TOOL-IMG-13 an answer it cannot read: names the answer" "$OUT" "answer [401]"

# ---- 2. a registry that takes Basic on the manifest, no token endpoint -------------------------------------
start_registry basic
run_job basic-present
assert_eq "TOOL-IMG-13 Basic registry, present: exits 0" "0" "$RC"
assert_eq "TOOL-IMG-13 Basic registry, present: the builder never runs" "no" "$BUILT"
assert_has "TOOL-IMG-13 Basic registry: the manifest is read with Basic credentials" "$(cat "$LOG")" "GET /v2/grp/proj/agent-core-base/manifests/1 Basic accept"
run_job basic-absent IMAGE_BUILD_TAG="2"
assert_eq "TOOL-IMG-13 Basic registry, absent: builds" "yes" "$BUILT"

# ---- 3. nothing answers: builds (a build is always correct) ----------------------------------------------
run_job unreachable CI_REGISTRY="127.0.0.1:1" CI_SERVER_URL="http://127.0.0.1:1" CI_REGISTRY_IMAGE="127.0.0.1:1/grp/proj" IMAGE_BUILD_IMAGE="127.0.0.1:1/grp/proj/agent-core-base"
assert_eq "TOOL-IMG-13 no answer at all: builds" "yes" "$BUILT"
assert_has "TOOL-IMG-13 no answer at all: says there was none" "$OUT" "answer [none]"

# ---- 4. the Container Registry is disabled: one line, exit 1, nothing built ----------------------------------
: > "$BEARER_LOG"
run_job disabled CI_REGISTRY_IMAGE="" CI_REGISTRY="" CI_REGISTRY_USER="" CI_REGISTRY_PASSWORD="" IMAGE_BUILD_IMAGE="/agent-core-base"
assert_eq "TOOL-IMG-15 registry disabled: exit 1" "1" "$RC"
assert_eq "TOOL-IMG-15 registry disabled: exactly one line of output" "1" "$(printf '%s\n' "$OUT" | grep -c .)"
assert_has "TOOL-IMG-15 registry disabled: the line says to enable the Container Registry in the project settings" "$OUT" "enable the Container Registry in the project settings"
assert_eq "TOOL-IMG-15 registry disabled: the builder never runs, no fallback to another registry" "no" "$BUILT"
assert_eq "TOOL-IMG-15 registry disabled: no registry is asked" "" "$(cat "$BEARER_LOG")"
# the variables a disabled registry leaves unset altogether (the job runs under set -u)
RC=0
rm -f "$WORK_DIR/kaniko/built"
OUT="$(env -i PATH="$BIN_DIR:$PATH" IMAGE_BUILD_IMAGE="/agent-core-base" IMAGE_BUILD_TAG="1" IMAGE_BUILD_DOCKERFILE="Dockerfile" IMAGE_BUILD_CONTEXT="/x" \
  IMAGE_BUILD_DIGEST_FILE="" IMAGE_BUILD_CACHE_REPO="" IMAGE_BUILD_SKIP_IF_PRESENT="1" sh "$SCRIPT_FILE" 2>&1)" || RC=$?
assert_eq "TOOL-IMG-15 registry variables unset altogether: exit 1" "1" "$RC"
assert_eq "TOOL-IMG-15 registry variables unset altogether: still the one line" "1" "$(printf '%s\n' "$OUT" | grep -c .)"
assert_has "TOOL-IMG-15 registry variables unset altogether: the same message" "$OUT" "enable the Container Registry in the project settings"
# without the switch the job does not run this check (it always builds; the template of VEN-CTR-2 has no other duty)
run_job disabled-switch-unset CI_REGISTRY_IMAGE="" IMAGE_BUILD_SKIP_IF_PRESENT=""
assert_eq "VEN-CTR-2 switch unset and registry disabled: the job still goes straight to the build" "yes" "$BUILT"

# a destination outside the project registry is refused up front, not asked about somewhere else
run_job foreign-destination IMAGE_BUILD_IMAGE="other.invalid/grp/proj/agent-core-base"
assert_eq "TOOL-IMG-13 a destination outside the project registry: exit 1" "1" "$RC"
assert_has "TOOL-IMG-13 a destination outside the project registry: names it" "$OUT" "other.invalid/grp/proj/agent-core-base"
assert_eq "TOOL-IMG-13 a destination outside the project registry: nothing built" "no" "$BUILT"

# ---- VEN-CTR-4: the check needs nothing the builder image lacks --------------------------------------------
BODY="$(grep -v '^[[:space:]]*#' "$FRAGMENT")"
assert_lacks "VEN-CTR-4 the template installs no tool for the check" "$BODY" "apk add"
assert_lacks "VEN-CTR-4 the template names no privileged mode" "$BODY" "privileged"
assert_lacks "VEN-CTR-4 the template names no Docker socket" "$BODY" "docker.sock"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT of $CASES container-image-presence case(s)" >&2
  exit 1
fi
echo "OK: container image presence - $CASES cases (present exits 0 without a build, absent and any unreadable answer build, a Basic registry, no registry answering, the switch unset asks nothing, a disabled Container Registry is one line and exit 1, a destination outside the project registry is refused)"

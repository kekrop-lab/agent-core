#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the sync script's own run: its branch switch, what a failed or a
# second run leaves, and how the token reaches git and curl (Task #1488). What
# apply.sh does by hand: tests/sync-bump-branch.test.sh.
#
# It runs the REAL tooling/sync-instructions.sh with the REAL git and curl
# against a small HTTP server on 127.0.0.1 that speaks git's smart protocol
# (git upload-pack / receive-pack) and the three REST calls, and refuses every
# request without the token. `git` and `curl` are wrapped only to record their
# arguments. Nothing leaves the machine and no real token is read.
#
# Lives at the repository root, outside every vendored layer. Needs bash, git,
# curl, node, awk, sed. CI job: tests-core-curl (.gitlab-ci.yml), whose image has curl.
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-SYNC-24 (a second run opens the missing merge request)
#   VEN-SYNC-26 (no local branch but the bump branch moves; no ignored file is overwritten or committed)
#   VEN-SYNC-29 (the token is in no argument, no git config, no leftover file)
#   VEN-SYNC-30 (the token only for its own host, past the machine's credential helpers)
#   VEN-SYNC-31 (refused before the working copy changes; a switch that leaves dirt is undone)
#   TLS-15 (docs/tooling) - the sync script resolves the token and hands it to git and curl
#
# Usage: bash tests/sync-bump-branch-script.test.sh
# Exit: 0 and one OK line; otherwise a FAIL block per failed case, non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APPLY="$REPO_ROOT/tooling/apply.sh"
SYNC="$REPO_ROOT/tooling/sync-instructions.sh"

. "$SCRIPT_DIR/lib/sync-bump-branch.sh"

for need in git curl node; do
  command -v "$need" >/dev/null 2>&1 || { echo "ERROR: this test needs $need, which is not on PATH" >&2; REPORTED=1; exit 1; }
done

TOKEN=tok-SECRET-123
SERVED="$WORK_DIR/served"
mkdir -p "$SERVED/g" "$SERVED/ac"
git init -q "$WORK_DIR/ac-work"
cp -R "$SOURCE"/. "$WORK_DIR/ac-work"/
git -C "$WORK_DIR/ac-work" add -A
git -C "$WORK_DIR/ac-work" commit -q -m v1.1.0
git -C "$WORK_DIR/ac-work" tag v1.1.0
git clone -q --bare "$WORK_DIR/ac-work" "$SERVED/ac/instructions.git"

cat > "$WORK_DIR/server.cjs" <<'SERVER'
const http = require("http");
const fs = require("fs");
const zlib = require("zlib");
const { spawn, execFileSync } = require("child_process");
const [root, portFile, logFile, token] = process.argv.slice(2);
const basic = "Basic " + Buffer.from("oauth2:" + token).toString("base64");
let otherPort = 0;
function log(line) { fs.appendFileSync(logFile, line + "\n"); }
const pkt = (s) => (s.length + 4).toString(16).padStart(4, "0") + s;
function handle(where, req, res) {
  const url = new URL(req.url, "http://x");
  log(`${where} ${req.method} ${url.pathname} auth=${req.headers.authorization || "-"}`);
  if (where === "other") { res.writeHead(401, { "WWW-Authenticate": 'Basic realm="o"' }); return res.end(); }
  if (url.pathname.startsWith("/moved/")) {
    res.writeHead(302, { Location: `http://127.0.0.1:${otherPort}${req.url.slice(6)}` });
    return res.end();
  }
  if (url.pathname.startsWith("/api/v4/")) {
    if (req.headers["private-token"] !== token) { res.writeHead(401); return res.end("{}"); }
    const branch = url.pathname.match(/repository\/branches\/(.+)$/);
    if (branch) {
      let sha;
      try {
        sha = execFileSync("git", ["--git-dir", `${root}/g/p.git`, "rev-parse", "--verify", "refs/heads/" + decodeURIComponent(branch[1])]).toString().trim();
      } catch { res.writeHead(404); return res.end("{}"); }
      res.writeHead(200); return res.end(JSON.stringify({ commit: { id: sha } }));
    }
    if (req.method === "POST" && fs.existsSync(`${root}/fail-post`)) { res.writeHead(422); return res.end("{}"); }
    if (req.method === "POST") { res.writeHead(201); return res.end('{"iid":5}'); }
    res.writeHead(200); return res.end("[]");
  }
  if (req.headers.authorization !== basic) {
    res.writeHead(401, { "WWW-Authenticate": 'Basic realm="git"' });
    return res.end();
  }
  const m = url.pathname.match(/^\/(.+?\.git)\/(info\/refs|git-upload-pack|git-receive-pack)$/);
  if (!m) { res.writeHead(404); return res.end(); }
  const [, repo, what] = m;
  const service = what === "info/refs" ? url.searchParams.get("service") : what;
  const args = [service.replace("git-", ""), "--stateless-rpc"];
  if (what === "info/refs") args.push("--advertise-refs");
  args.push(`${root}/${repo}`);
  res.writeHead(200, { "Content-Type": `application/x-${service}-${what === "info/refs" ? "advertisement" : "result"}` });
  if (what === "info/refs") res.write(pkt(`# service=${service}\n`) + "0000");
  const child = spawn("git", args, { stdio: ["pipe", "pipe", "inherit"] });
  child.stdout.pipe(res);
  child.stdin.on("error", () => {});
  if (what === "info/refs") child.stdin.end();
  else (req.headers["content-encoding"] === "gzip" ? req.pipe(zlib.createGunzip()) : req).pipe(child.stdin);
}
const other = http.createServer((q, s) => handle("other", q, s));
const main = http.createServer((q, s) => handle("main", q, s));
other.listen(0, "127.0.0.1", () => {
  otherPort = other.address().port;
  main.listen(0, "127.0.0.1", () => fs.writeFileSync(portFile, String(main.address().port)));
});
// The test kills it; this only bounds a server whose test was killed outright, far past any run of it.
setTimeout(() => process.exit(0), 3600000);
SERVER
node "$WORK_DIR/server.cjs" "$SERVED" "$WORK_DIR/port" "$WORK_DIR/http.log" "$TOKEN" &
SERVER_PID=$!
tries=0
while [ ! -s "$WORK_DIR/port" ]; do
  tries=$((tries + 1))
  [ "$tries" -lt 100 ] || { echo "ERROR: the fixture server did not start" >&2; exit 1; }
  sleep 0.2
done
HOST="http://127.0.0.1:$(cat "$WORK_DIR/port")"

# Argument recorders around the real binaries.
SHIM="$WORK_DIR/shim"
mkdir -p "$SHIM"
for bin in git curl; do
  printf '#!/bin/sh\nprintf "%s %%s\\n" "$*" >> "%s/argv.log"\nexec "%s" "$@"\n' "$bin" "$WORK_DIR" "$(command -v "$bin")" > "$SHIM/$bin"
  chmod +x "$SHIM/$bin"
done
# A credential helper of the machine, and an askpass: neither may be asked for the token's own host.
printf '#!/bin/sh\necho "$*" >> "%s/helper.log"\n[ "$1" != get ] || printf "username=machine\\npassword=machine-pw\\n"\n' "$WORK_DIR" > "$WORK_DIR/machine-helper"
printf '#!/bin/sh\necho "$*" >> "%s/askpass.log"\necho nope\n' "$WORK_DIR" > "$WORK_DIR/askpass"
chmod +x "$WORK_DIR/machine-helper" "$WORK_DIR/askpass"
git config --file "$GIT_CONFIG_GLOBAL" credential.helper "$WORK_DIR/machine-helper"

# served_consumer <name> <source path> -> $D, its origin served at $HOST/g/p.git
served_consumer() {
  consumer "$1" "$HOST/$2"
  rm -rf "$SERVED/g/p.git"
  git clone -q --bare "$D" "$SERVED/g/p.git"
  git -C "$SERVED/g/p.git" config http.receivepack true
}
run_sync() {
  local dir="$1" token="$2"
  kill -0 "$SERVER_PID" 2>/dev/null || { echo "ERROR: the fixture server is gone" >&2; exit 1; }
  : > "$WORK_DIR/argv.log"; : > "$WORK_DIR/http.log"; : > "$WORK_DIR/helper.log"; : > "$WORK_DIR/askpass.log"
  rm -rf "$WORK_DIR/tmp"; mkdir -p "$WORK_DIR/tmp"
  RC=0
  OUT="$(cd "$dir" && env -u AGENT_CORE_LAYERS -u AGENT_CORE_CI_SERVER_URL -u AGENT_CORE_SYNC_DRY_RUN \
    PATH="$SHIM:$PATH" TMPDIR="$WORK_DIR/tmp" GIT_ASKPASS="$WORK_DIR/askpass" NO_PROXY=127.0.0.1 no_proxy=127.0.0.1 \
    CI_SERVER_URL="$HOST" CI_API_V4_URL="$HOST/api/v4" CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
    AGENT_CORE_TAG="${TAG_VAR-v1.1.0}" AGENT_CORE_SYNC_TOKEN="$token" \
    bash "$SYNC" 2>&1 </dev/null)" || RC=$?
}
ENCODED="$(printf 'oauth2:%s' "$TOKEN" | base64)"

# a whole run, the tag resolved from the source: clone, ls-remote, fetch, push and the REST calls
served_consumer http ac/instructions.git
TAG_VAR="" run_sync "$D" "$TOKEN"
assert_eq "http: exit" 0 "$RC"
[ "$RC" -eq 0 ] || fail "http: output" "$OUT"
assert_contains "http: the merge request is opened" "Opened bump-MR" "$OUT"
assert_eq "http: the branch is pushed" "$(git -C "$D" rev-parse "$BRANCH")" "$(git -C "$SERVED/g/p.git" rev-parse "$BRANCH")"
ARGV="$(cat "$WORK_DIR/argv.log")"
assert_contains "http: arguments were recorded" "git " "$ARGV"
assert_contains "http: curl arguments were recorded" "curl " "$ARGV"
assert_absent "http: no token in any argument" "$TOKEN" "$ARGV"
assert_absent "http: no encoded token in any argument" "$ENCODED" "$ARGV"
assert_absent "http: no token in the git config" "$TOKEN" "$(cat "$D/.git/config")"
assert_eq "http: nothing left behind" "" "$(ls -A "$WORK_DIR/tmp")"
assert_eq "http: the machine's helper is not asked" "" "$(cat "$WORK_DIR/helper.log")"

# a refused token ends the run, with no prompt and no other credential
served_consumer refused ac/instructions.git
run_sync "$D" wrong-token
[ "$RC" -ne 0 ] || fail "refused token: exit" "the sync succeeded"
assert_eq "refused token: the machine's helper is not asked" "" "$(cat "$WORK_DIR/helper.log")"
assert_eq "refused token: no prompt" "" "$(cat "$WORK_DIR/askpass.log")"

# a redirect to another host gets no token
served_consumer moved moved/ac/instructions.git
run_sync "$D" "$TOKEN"
[ "$RC" -ne 0 ] || fail "redirect: exit" "the sync succeeded"
HTTP_LOG="$(cat "$WORK_DIR/http.log")"
assert_contains "redirect: the other host was reached" "other GET" "$HTTP_LOG"
assert_eq "redirect: no credential there" "" "$(grep '^other ' "$WORK_DIR/http.log" | grep -v 'auth=-$' || true)"

# --- VEN-SYNC-31: what the sync script's own switch could take ---
on_feature() { # <name>: a served consumer standing on a feature branch with a commit
  served_consumer "$1" ac/instructions.git
  git -C "$D" checkout -q -b feature/x
  commit_file "$D" feature.txt >/dev/null
}
pushed() { git -C "$SERVED/g/p.git" branch --list "$BRANCH"; }

on_feature s-exposed
echo /.env > "$D/.gitignore"; git -C "$D" add .gitignore; git -C "$D" commit -q -m ignore
echo SECRET=1 > "$D/.env"
run_sync "$D" "$TOKEN"
assert_eq "VEN-SYNC-31 sync, exposed .env: exit" 1 "$RC"
assert_contains "sync, exposed .env: named" ".env" "$OUT"
assert_eq "sync, exposed .env: kept" SECRET=1 "$(cat "$D/.env")"
assert_eq "sync, exposed .env: nothing pushed" "" "$(pushed)"
assert_untouched "sync, exposed .env" feature/x

on_feature s-hooked
printf '#!/bin/sh\necho made > made-by-hook.txt\n' > "$D/.git/hooks/post-checkout"
chmod +x "$D/.git/hooks/post-checkout"
run_sync "$D" "$TOKEN"
assert_eq "sync, dirt after the switch: exit" 1 "$RC"
assert_contains "sync, dirt after the switch: named" "made-by-hook.txt" "$OUT"
assert_contains "sync, dirt after the switch: back" "You are back on feature/x" "$OUT"
assert_untouched "sync, dirt after the switch" feature/x

# commits left behind on a detached HEAD are named
served_consumer s-detached ac/instructions.git
git -C "$D" checkout -q --detach
LOST="$(commit_file "$D" loose.txt)"
run_sync "$D" "$TOKEN"
assert_eq "sync, detached: exit" 0 "$RC"
assert_contains "sync, detached: the commit left behind is named" "$(git -C "$D" rev-parse --short "$LOST")" "$OUT"

# hooks of the consumer see no token; a push hook can still ask for it (git LFS)
on_feature s-hooks
for hook in post-checkout reference-transaction pre-commit pre-push; do
  printf '#!/bin/sh\n{ echo "HOOK %s"; env; } >> "%s/hook.log"\n' "$hook" "$WORK_DIR" > "$D/.git/hooks/$hook"
  chmod +x "$D/.git/hooks/$hook"
done
printf 'printf "protocol=http\\nhost=%s\\n\\n" | git credential fill > "%s/filled.log" 2>/dev/null\n' "${HOST#http://}" "$WORK_DIR" >> "$D/.git/hooks/pre-push"
: > "$WORK_DIR/hook.log"
run_sync "$D" "$TOKEN"
assert_eq "hooks: exit" 0 "$RC"
[ "$RC" -eq 0 ] || fail "hooks: output" "$OUT"
HOOKS="$(cat "$WORK_DIR/hook.log")"
assert_contains "hooks: the push hook ran" "HOOK pre-push" "$HOOKS"
assert_contains "hooks: the checkout hook ran" "HOOK post-checkout" "$HOOKS"
assert_absent "hooks: no token in any hook's environment" "$TOKEN" "$HOOKS"
assert_contains "hooks: a push hook can still authenticate" "password=$TOKEN" "$(cat "$WORK_DIR/filled.log")"
assert_eq "hooks: nothing left behind" "" "$(ls -A "$WORK_DIR/tmp")"

# submodules through the sync script
with_served_submodule() {
  with_submodule "$1"
  git -C "$D" remote set-url origin "$D.git"
  sed -i "s#^\# source:.*#\# source: $HOST/ac/instructions.git#" "$D/.claude/instructions.yml"
  git -C "$D" commit -q -am source
  rm -rf "$SERVED/g/p.git"
  git clone -q --bare "$D" "$SERVED/g/p.git"
  git -C "$SERVED/g/p.git" config http.receivepack true
  git -C "$D" checkout -q -b feature/x
  commit_file "$D/lib" two >/dev/null
  git -C "$D" commit -q -am moved
}
again_sync() {
  run_sync "$D" "$TOKEN"
  assert_eq "$1, second run: exit" 0 "$RC"
  [ "$RC" -eq 0 ] || fail "$1, second run: output" "$OUT"
}
NEW_SYNC="$SYNC"
for script in new v2.70.0; do
  [ "$script" = new ] || SYNC="$REPO_ROOT/tests/fixtures/sync-instructions-v2.70.0.sh"
  with_served_submodule "s-sub-$script"
  PINNED="$(git -C "$D" rev-parse main:lib)"
  run_sync "$D" "$TOKEN"
  assert_eq "$script sync, moved submodule: exit" 0 "$RC"
  [ "$RC" -eq 0 ] || fail "$script sync, moved submodule: output" "$OUT"
  assert_eq "$script sync, moved submodule: not pushed" "$PINNED" "$(git -C "$SERVED/g/p.git" rev-parse "$BRANCH:lib")"
  [ "$script" != new ] || again_sync "VEN-SYNC-26 success, submodule moved"
done
# the old script drives the new apply.sh, which refuses before anything moves
on_feature s-old-exposed
git -C "$D" remote set-url origin "$D.git"
echo /.env > "$D/.gitignore"; git -C "$D" add .gitignore; git -C "$D" commit -q -m ignore
echo SECRET=1 > "$D/.env"
run_sync "$D" "$TOKEN"
[ "$RC" -ne 0 ] || fail "v2.70.0 sync, exposed .env: exit" "the sync succeeded"
assert_eq "v2.70.0 sync, exposed .env: kept" SECRET=1 "$(cat "$D/.env")"
assert_eq "v2.70.0 sync, exposed .env: nothing pushed" "" "$(pushed)"
assert_untouched "v2.70.0 sync, exposed .env" feature/x
SYNC="$NEW_SYNC"

# --- the sync script, run again after every ending that leaves the user on the bump branch ----
# lagging <name> moved|added: a served consumer on a feature branch whose submodule will lag
lagging() {
  if [ "$2" = moved ]; then with_served_submodule "$1"; return; fi
  on_feature "$1"
  git -C "$D" submodule --quiet add "$SUB" libs/lib 2>/dev/null
  git -C "$D" commit -q -m lib
}
for kind in moved added; do
  if [ "$kind" = added ]; then
    lagging "s2-ok-$kind" "$kind"
    run_sync "$D" "$TOKEN"
    ran_ok "success, submodule $kind"
    again_sync "VEN-SYNC-26 success, submodule $kind"
  fi

  lagging "s2-push-$kind" "$kind"
  printf '#!/bin/sh\nexit 1\n' > "$SERVED/g/p.git/hooks/pre-receive"; chmod +x "$SERVED/g/p.git/hooks/pre-receive"
  run_sync "$D" "$TOKEN"
  [ "$RC" -ne 0 ] || fail "refused push, $kind: exit" "the sync succeeded"
  assert_contains "refused push, $kind: the way back" "To go back: git checkout feature/x" "$OUT"
  rm "$SERVED/g/p.git/hooks/pre-receive"
  again_sync "refused push, submodule $kind"

  lagging "s2-post-$kind" "$kind"
  : > "$SERVED/fail-post"
  run_sync "$D" "$TOKEN"
  [ "$RC" -ne 0 ] || fail "refused merge request, $kind: exit" "the sync succeeded"
  rm "$SERVED/fail-post"
  again_sync "VEN-SYNC-24 refused merge request, submodule $kind"
  assert_contains "VEN-SYNC-24 refused merge request, submodule $kind: opened" "Opened bump-MR" "$OUT"
done

on_feature s2-badhook
failing_hook
run_sync "$D" "$TOKEN"
[ "$RC" -ne 0 ] || fail "sync, failing post-checkout: exit" "the sync succeeded"
assert_contains "sync, failing post-checkout: back" "You are back on feature/x" "$OUT"
assert_untouched "sync, failing post-checkout" feature/x
rm "$D/.git/hooks/post-checkout"
again_sync "sync, failing post-checkout"

on_feature s2-commit
printf '#!/bin/sh\nexit 1\n' > "$D/.git/hooks/pre-commit"; chmod +x "$D/.git/hooks/pre-commit"
run_sync "$D" "$TOKEN"
[ "$RC" -ne 0 ] || fail "sync, failed commit: exit" "the sync succeeded"
rm "$D/.git/hooks/pre-commit"
assert_contains "sync, failed commit: back" "You are back on feature/x" "$OUT"
assert_eq "sync, failed commit: clean" "" "$(git -C "$D" status --porcelain)"
assert_no_discard "sync, failed commit" "$OUT"
again_sync "sync, failed commit"
echo note > "$D/my-notes.txt"
run_sync "$D" "$TOKEN"
assert_eq "sync, edits on the bump branch: exit" 1 "$RC"
assert_contains "sync, edits on the bump branch: named" "my-notes.txt" "$OUT"
assert_contains "sync, edits on the bump branch: keeping is offered" "git stash push -u" "$OUT"
assert_no_discard "sync, edits on the bump branch" "$OUT"
assert_eq "sync, edits on the bump branch: kept" note "$(cat "$D/my-notes.txt")"

# both the current script and the one of v2.70.0 drive the new apply.sh through a failure and a second run
for script in new v2.70.0; do
  [ "$script" = new ] || SYNC="$REPO_ROOT/tests/fixtures/sync-instructions-v2.70.0.sh"
  for how in vendoring commit; do
    served_consumer "s3-$how-$script" ac/instructions.git
    commit_file "$D" local.cfg >/dev/null
    git -C "$D" push -q origin main
    git -C "$D" push -q "$SERVED/g/p.git" main
    git -C "$D" checkout -q -b feature/x
    git -C "$D" update-index --assume-unchanged local.cfg
    echo HIDDEN > "$D/local.cfg"
    if [ "$how" = commit ]; then
      printf '#!/bin/sh\necho "hook refuses" >&2\nexit 1\n' > "$D/.git/hooks/pre-commit"; chmod +x "$D/.git/hooks/pre-commit"
      STUB_MORE=1 run_sync "$D" "$TOKEN"
      rm "$D/.git/hooks/pre-commit"
    else
      STUB_MORE=1 STUB_FAIL=1 run_sync "$D" "$TOKEN"
    fi
    [ "$RC" -ne 0 ] || fail "$script sync, failed $how: exit" "the sync succeeded"
    case "$how" in vendoring) died="stub bootstrap fails" ;; *) died="hook refuses" ;; esac
    assert_contains "$script sync, failed $how: it died there" "$died" "$OUT"
    assert_eq "$script sync, failed $how: back" feature/x "$(head_of "$D")"
    assert_eq "$script sync, failed $how: clean" "" "$(git -C "$D" status --porcelain --untracked-files=all)"
    assert_eq "$script sync, failed $how: no bump branch" "" "$(git -C "$D" branch --list "$BRANCH")"
    assert_eq "$script sync, failed $how: the hidden edit is kept" HIDDEN "$(cat "$D/local.cfg")"
    assert_no_discard "$script sync, failed $how" "$OUT"
    again_sync "$script sync, failed $how"
  done
done
SYNC="$NEW_SYNC"

# the same through the sync script: it leads back too
for sig in $SIGNALS; do
  on_feature "s4-$sig"
  : > "$WORK_DIR/sync.pid"
  RC=0
  OUT="$(cd "$D" && env -u AGENT_CORE_LAYERS -u AGENT_CORE_CI_SERVER_URL -u AGENT_CORE_SYNC_DRY_RUN \
    TMPDIR="$WORK_DIR/tmp" NO_PROXY=127.0.0.1 no_proxy=127.0.0.1 STUB_SIGNAL="$sig" STUB_SIGNAL_PID_FILE="$WORK_DIR/sync.pid" \
    CI_SERVER_URL="$HOST" CI_API_V4_URL="$HOST/api/v4" CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
    AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_TOKEN="$TOKEN" \
    bash -c 'echo $$ > "$1"; exec bash "$2"' _ "$WORK_DIR/sync.pid" "$SYNC" 2>&1 </dev/null)" || RC=$?
  [ "$RC" -ne 0 ] || fail "sync, $sig: exit" "the sync succeeded"
  assert_contains "sync, $sig: back" "You are back on feature/x" "$OUT"
  assert_untouched "sync, $sig" feature/x
  assert_eq "sync, $sig: clean" "" "$(git -C "$D" status --porcelain --untracked-files=all)"
  again_sync "sync, $sig"
done

# someone switches branches while the sync runs: left there, and told where that is
for theirs in theirs feature/x; do
  on_feature "s5-${theirs%/*}"
  switch="$theirs"
  [ "$theirs" != theirs ] || switch=1
  STUB_PERSON_SWITCHED="$switch" run_sync "$D" "$TOKEN"
  [ "$RC" -ne 0 ] || fail "sync, switched to $theirs: exit" "the sync succeeded"
  assert_eq "VEN-SYNC-26 sync, switched to $theirs: stays" "$theirs" "$(head_of "$D")"
  assert_contains "sync, switched to $theirs: named" "you are on $theirs and are left there" "$OUT"
  assert_absent "sync, switched to $theirs: no other branch claimed" "You are on $BRANCH" "$OUT"
  assert_absent "sync, switched to $theirs: not moved back" "You are back on" "$OUT"
done

# an unfinished bump branch that cannot bring the tag: the printed advice works
served_consumer s2-stuck ac/instructions.git
run_sync "$D" "$TOKEN"
ran_ok "cannot bring the tag, the first sync"
rm -rf "$WORK_DIR/merger"; git clone -q "$SERVED/g/p.git" "$WORK_DIR/merger"
git -C "$WORK_DIR/merger" merge -q --no-ff -m merge "origin/$BRANCH"
git -C "$WORK_DIR/merger" revert --no-edit -m 1 HEAD >/dev/null
git -C "$WORK_DIR/merger" push -q origin main
git -C "$D" commit -q --allow-empty -m person
run_sync "$D" "$TOKEN"
assert_eq "cannot bring the tag: exit" 1 "$RC"
assert_contains "cannot bring the tag: leave the branch first" "git checkout main" "$OUT"
git -C "$D" checkout -q main
git -C "$D" branch -q -D "$BRANCH"
git -C "$SERVED/g/p.git" branch -q -D "$BRANCH"
again_sync "cannot bring the tag"

finish "sync bump branch through the sync script -- keeps the user's work; the token reaches git and curl outside their arguments and only for its own host"

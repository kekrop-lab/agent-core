# shellcheck shell=bash
# Shared by tests/sync-bump-branch.test.sh and tests/sync-bump-branch-script.test.sh: scratch consumers, the
# stub agent-core source and the assertions. The test sets SCRIPT_DIR, REPO_ROOT, APPLY and SYNC first.

WORK_DIR="$(mktemp -d)"
SERVER_PID=""
REPORTED=0
OUT=""
RC=""
# A test that dies early still says what had failed and what the last run of the sync printed.
cleanup() {
  local rc=$?
  if [ "$rc" != 0 ] && [ "$REPORTED" = 0 ]; then
    { echo "ERROR: the test ended early (exit $rc). The last run of the sync (exit ${RC:-none}) printed:"
      printf '%s\n' "$OUT"
      echo "$FAIL_COUNT failure(s) before that:$FAILURES"; } >&2
  fi
  [ -z "$SERVER_PID" ] || { kill "$SERVER_PID" 2>/dev/null || true; wait "$SERVER_PID" 2>/dev/null || true; }
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT
trap 'exit 143' TERM

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$2" = "$3" ] || fail "$1" "expected '$2' -- got '$3'"; }
assert_contains() { case "$3" in *"$2"*) ;; *) fail "$1" "expected to contain: $2 -- got: $3" ;; esac; }
assert_absent() { case "$3" in *"$2"*) fail "$1" "expected NOT to contain: $2 -- got: $3" ;; esac; }
assert_no_discard() {
  case "$2" in
    *"reset --hard"*|*"git clean"*|*"checkout -- ."*|*"restore ."*) fail "$1: advises or runs a discard" "$2" ;;
  esac
}

export GIT_CONFIG_NOSYSTEM=1
export GIT_CONFIG_GLOBAL="$WORK_DIR/gitconfig"
printf '[core]\n\tautocrlf = false\n[init]\n\tdefaultBranch = main\n[protocol "file"]\n\tallow = always\n' > "$GIT_CONFIG_GLOBAL"
export GIT_AUTHOR_NAME=oracle GIT_AUTHOR_EMAIL=oracle@example.invalid
export GIT_COMMITTER_NAME=oracle GIT_COMMITTER_EMAIL=oracle@example.invalid

# The stub "agent-core clone" of both parts.
SOURCE="$WORK_DIR/source"
mkdir -p "$SOURCE/tooling" "$SOURCE/core"
echo core > "$SOURCE/core/a.md"
cp "$APPLY" "$SOURCE/tooling/apply.sh"
cat > "$SOURCE/bootstrap.sh" <<'STUB'
#!/usr/bin/env bash
set -eu
target=""; layers=""; tag=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="$2" ;; --layers) layers="$2" ;; --tag) tag="$2" ;; --source-url) url="$2" ;; esac
  shift 2
done
mkdir -p "$target/.claude"
[ -n "$url" ] || url="$(sed -n 's/^# source: //p' "$target/.claude/instructions.yml")"
# Like bootstrap.sh, names what it wrote.
wrote() {
  local sum=gone
  [ -n "${AGENT_CORE_WRITTEN_FILE:-}" ] || return 0
  [ ! -f "$target/$1" ] || { sum="$(sha256sum < "$target/$1")"; sum="${sum%% *}"; }
  printf '%s\t%s\n' "$sum" "$1" >> "$AGENT_CORE_WRITTEN_FILE"
}
printf '# source: %s\n# tag: %s\n# layers: %s\n' "$url" "$tag" "$layers" > "$target/.claude/instructions.yml"
wrote .claude/instructions.yml
echo "vendored at $tag" > "$target/.claude/seed.txt"
wrote .claude/seed.txt
[ -z "${STUB_DROP_IGNORE:-}" ] || { : > "$target/.gitignore"; wrote .gitignore; }
[ -z "${STUB_MORE:-}" ] || { mkdir -p "$target/.claude/new"; echo n > "$target/.claude/new/tool.txt"; rm -f "$target/.claude/gone.txt"
  wrote .claude/new/tool.txt; wrote .claude/gone.txt; }
# What a person (and the running session) does meanwhile, outside the sync paths and under them.
if [ -n "${STUB_PERSON:-}" ]; then
  echo token=abc > "$target/src-new.txt"; echo mine >> "$target/app.txt"
  echo session > "$target/.claude/settings.local.json"
  echo answers >> "$target/.claude/project_params.md"
fi
[ -z "${STUB_PERSON_WROTE:-}" ] || echo mine >> "$target/.claude/seed.txt"
case "${STUB_PERSON_SWITCHED:-}" in
  '') ;;
  1) git -C "$target" checkout -q -b theirs ;;
  *) git -C "$target" checkout -q "$STUB_PERSON_SWITCHED" ;;
esac
[ -z "${STUB_IGNORED_LOG:-}" ] || { mkdir -p "$target/.claude/logs"; echo x > "$target/.claude/logs/run.log"; }
[ -z "${STUB_PERSON_STAGED:-}" ] || { echo mine >> "$target/app.txt"; git -C "$target" add app.txt; }
# Ctrl-C or a timeout: the script, its caller when given, and this process get the signal.
if [ -n "${STUB_SIGNAL:-}" ]; then
  trap - INT TERM
  [ -z "${STUB_SIGNAL_PID_FILE:-}" ] || kill "-$STUB_SIGNAL" "$(cat "$STUB_SIGNAL_PID_FILE")"
  kill "-$STUB_SIGNAL" "$PPID"
  kill "-$STUB_SIGNAL" $$
fi
[ -z "${STUB_LOCK:-}" ] || : > "$target/.git/index.lock"
[ -z "${STUB_FAIL:-}" ] || { echo "stub bootstrap fails" >&2; exit 7; }
STUB

BRANCH=chore/agent-core-v1.1.0
# consumer <name> [source url] -> $D, vendored at v1.0.0, with a bare $D.git as its origin
consumer() {
  D="$WORK_DIR/c-$1"
  mkdir -p "$D/.claude"
  git init -q "$D"
  printf '# source: %s\n# tag: v1.0.0\n# layers: core,tooling\n' "${2:-https://example.invalid/ac.git}" > "$D/.claude/instructions.yml"
  echo "vendored at v1.0.0" > "$D/.claude/seed.txt"
  git -C "$D" add -A
  git -C "$D" commit -q -m seed
  git clone -q --bare "$D" "$D.git"
  git -C "$D" remote add origin "$D.git"
}
commit_file() { echo "$2" > "$1/$2"; git -C "$1" add -f "$2"; git -C "$1" commit -q -m "$2"; git -C "$1" rev-parse HEAD; }
# apply <dir> [VAR=value ...] -> OUT, RC
apply() {
  local dir="$1"; shift
  RC=0
  OUT="$(env -u AGENT_CORE_REPORT_BASE -u AGENT_CORE_REPORT_FROM -u AGENT_CORE_LAYERS -u AGENT_CORE_SYNC_DRY_RUN "$@" \
    bash "$APPLY" --target "$dir" --tag v1.1.0 --source "$SOURCE" 2>&1)" || RC=$?
}
parent_of_bump() { git -C "$1" rev-parse --verify --quiet "$BRANCH^" || true; }

# ran_ok <case>: the run just made had to succeed
ran_ok() { [ "$RC" = 0 ] || fail "$1: exit $RC" "$OUT"; }
finish() { # <what the OK line says>
  REPORTED=1
  if [ "$FAIL_COUNT" -ne 0 ]; then
    echo "$FAIL_COUNT failure(s):$FAILURES" >&2
    exit 1
  fi
  echo "OK: $1"
}
bump_files() { { git -C "$1" diff --name-only "$BRANCH^" "$BRANCH" 2>/dev/null || true; } | tr '\n' ' '; }
head_of() { git -C "$1" symbolic-ref --short HEAD; }
assert_untouched() { # <case> <branch the user stood on>
  assert_eq "$1: still on $2" "$2" "$(head_of "$D")"
  assert_eq "$1: no bump branch" "" "$(git -C "$D" branch --list "$BRANCH")"
}
# <name>: main holds lib at its first commit
SUB="$WORK_DIR/sub"
git init -q "$SUB"
commit_file "$SUB" one >/dev/null
with_submodule() { # <name>: main holds lib at its first commit
  consumer "$1"
  git -C "$D" submodule --quiet add "$SUB" lib 2>/dev/null
  git -C "$D" commit -q -m lib
  git -C "$D" push -q origin main
}
failing_hook() { printf '#!/bin/sh\nexit 1\n' > "$D/.git/hooks/post-checkout"; chmod +x "$D/.git/hooks/post-checkout"; }
# A signal ignored on entry cannot be trapped.
SIGNALS="TERM"
case "$(trap -p INT)" in *"''"*) ;; *) SIGNALS="INT TERM" ;; esac

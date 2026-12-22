#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the layout-file half of tooling/instructions-drift.sh (check 3): the guard compares the `appRoot`
# value of .claude/project-layout.json with the `# app-root:` line of .claude/instructions.yml, and the file is
# project-owned (never a file-list drift). Every case drives the REAL guard end to end against a throwaway git
# repository, in the way both real call sites run it (from the repository root).
#
# Runs in the Alpine test group beside tests/instructions-drift.test.sh, so the awk the value extraction depends on
# is the BusyBox one a consumer's drift job runs on. Needs git, sha256sum and sh/awk; no node (the guard needs none).
#
# Docs facts (docs/tooling/app-root.md) checked here, by ID:
#   TOOL-ROOT-11 (the file is not file-list drift: committed or untracked, any layer selection)
#   TOOL-ROOT-15 (added, changed and removed values fail with the message of the fact; agreement adds no output)
#   TOOL-ROOT-16 (CRLF and any JSON spacing tolerated, an unextractable value counts as none, form is not judged,
#                 no node command in the script)
#   TOOL-ROOT-2  (a project without the file or with "." gets the same report and exit code)
#
# Usage: sh tests/project-layout-drift.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case (expected vs. actual).
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GUARD="$REPO_ROOT/tooling/instructions-drift.sh"

[ -f "$GUARD" ] || { echo "ERROR: guard script not found at $GUARD" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v sha256sum >/dev/null 2>&1 || { echo "ERROR: sha256sum not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0

assert_eq() {
  CASES=$((CASES + 1))
  [ "$3" = "$2" ] && return 0
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]:
  expected [$2]
  got      [$3]"
}

assert_contains() {
  CASES=$((CASES + 1))
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    | /')"
}

git_commit() {
  ( cd "$1" \
    && git -c core.autocrlf=false -c user.name=layout-drift-test -c user.email=test@example.invalid add -A \
    && git -c core.autocrlf=false -c user.name=layout-drift-test -c user.email=test@example.invalid -c commit.gpgsign=false \
         commit -q -m "$2" )
}

# build_fixture <dir> [<app-root line value>]: one vendored file, a manifest that lists it and, when the second
# argument is given, the `# app-root:` header line. The layout file is written by each case.
build_fixture() {
  mkdir -p "$1/.claude"
  printf 'vendored content\n' > "$1/.claude/vendored-one.md"
  BF_HASH="$(sha256sum "$1/.claude/vendored-one.md" | awk '{print $1}')"
  {
    echo "# fixture manifest"
    echo "# layers: core,tooling"
    if [ $# -ge 2 ]; then echo "# app-root: $2"; fi
    printf '%s  .claude/vendored-one.md\n' "$BF_HASH"
  } > "$1/.claude/instructions.yml"
  ( cd "$1" && git -c core.autocrlf=false init -q )
}

run_guard() {
  GUARD_RC=0
  GUARD_OUT="$(cd "$1" && sh "$GUARD" 2>&1)" || GUARD_RC=$?
}

# fixture <name> [<line value>] -> FX (the directory), with the layout file content passed to write_layout
fixture() {
  FX="$WORK_DIR/$1"
  shift
  build_fixture "$FX" "$@"
}
write_layout() { printf '%s' "$1" > "$FX/.claude/project-layout.json"; }

# --- no file, no line: the baseline every other output is compared with (TOOL-ROOT-2).
fixture baseline
git_commit "$FX" base
run_guard "$FX"
assert_eq "baseline: exit code" "0" "$GUARD_RC"
assert_contains "baseline: success line" "$GUARD_OUT" "OK: vendored hashes and file list match"
BASELINE_OUT="$GUARD_OUT"

# --- "." and an absent key are the same as no file: same report, same code (TOOL-ROOT-2, -15).
for content in '{ "appRoot": "." }' '{}'; do
  N=$((${N:-0} + 1)); fixture "root-spelling-$N"
  write_layout "$content"
  git_commit "$FX" base
  run_guard "$FX"
  assert_eq "root spelling $content: exit code" "0" "$GUARD_RC"
  assert_eq "root spelling $content: same report as no file" "$BASELINE_OUT" "$GUARD_OUT"
done

# --- added: the file names a value and the manifest has no line.
fixture added
write_layout '{ "appRoot": "app" }'
git_commit "$FX" base
run_guard "$FX"
assert_eq "added: exit code" "1" "$GUARD_RC"
assert_contains "added: names the file" "$GUARD_OUT" ".claude/project-layout.json"
assert_contains "added: names the manifest line" "$GUARD_OUT" "# app-root:"
assert_contains "added: file value" "$GUARD_OUT" "file: app"
assert_contains "added: recorded value is none" "$GUARD_OUT" "recorded: none"
assert_contains "added: says to sync again at the same tag" "$GUARD_OUT" "run the sync again at the same tag"

# --- agreement: the file and the line match; nothing is added to the output (a different one-line value).
fixture agree app
write_layout '{ "appRoot": "app" }'
git_commit "$FX" base
run_guard "$FX"
assert_eq "agree: exit code" "0" "$GUARD_RC"
assert_eq "agree: output identical to the run without the feature" "$BASELINE_OUT" "$GUARD_OUT"

# --- removed: the manifest has a line and the file is absent, has no key or names ".".
fixture removed-file app
git_commit "$FX" base
run_guard "$FX"
assert_eq "removed (no file): exit code" "1" "$GUARD_RC"
assert_contains "removed (no file): file value is none" "$GUARD_OUT" "file: none"
assert_contains "removed (no file): recorded value" "$GUARD_OUT" "recorded: app"
assert_contains "removed (no file): says to sync again" "$GUARD_OUT" "run the sync again at the same tag"
for content in '{}' '{ "appRoot": "." }'; do
  N=$((${N:-0} + 1)); fixture "removed-key-$N" app
  write_layout "$content"
  git_commit "$FX" base
  run_guard "$FX"
  assert_eq "removed ($content): exit code" "1" "$GUARD_RC"
  assert_contains "removed ($content): file value is none" "$GUARD_OUT" "file: none"
  assert_contains "removed ($content): recorded value" "$GUARD_OUT" "recorded: app"
done

# --- changed: both present, different.
fixture changed app
write_layout '{ "appRoot": "apps/web" }'
git_commit "$FX" base
run_guard "$FX"
assert_eq "changed: exit code" "1" "$GUARD_RC"
assert_contains "changed: file value" "$GUARD_OUT" "file: apps/web"
assert_contains "changed: recorded value" "$GUARD_OUT" "recorded: app"

# --- TOOL-ROOT-16: CRLF and any spacing; no value extracted = none; form is not judged.
fixture crlf-spacing app
printf '{\r\n  "appRoot"\r\n    :\r\n  "app"\r\n}\r\n' > "$FX/.claude/project-layout.json"
git_commit "$FX" base
run_guard "$FX"
assert_eq "crlf and spacing: exit code" "0" "$GUARD_RC"

fixture compact app
write_layout '{"appRoot":"app"}'
git_commit "$FX" base
run_guard "$FX"
assert_eq "compact JSON: exit code" "0" "$GUARD_RC"

fixture unextractable
write_layout '{ "appRoot": 5 }'
git_commit "$FX" base
run_guard "$FX"
assert_eq "a non-string value counts as none (no line): exit code" "0" "$GUARD_RC"
assert_eq "a non-string value counts as none: same report" "$BASELINE_OUT" "$GUARD_OUT"

fixture unextractable-vs-line app
write_layout 'not json at all'
git_commit "$FX" base
run_guard "$FX"
assert_eq "an unparseable file against a recorded line: exit code" "1" "$GUARD_RC"
assert_contains "an unparseable file counts as none" "$GUARD_OUT" "file: none"

fixture form-not-judged ../escape
write_layout '{ "appRoot": "../escape" }'
git_commit "$FX" base
run_guard "$FX"
assert_eq "an ill-formed value that agrees is not the guard's business: exit code" "0" "$GUARD_RC"

# --- TOOL-ROOT-11: the file is project-owned, committed or untracked, with only core and tooling selected.
fixture committed app
write_layout '{ "appRoot": "app" }'
git_commit "$FX" base
run_guard "$FX"
assert_eq "committed layout file with its line is not file-list drift" "0" "$GUARD_RC"
assert_eq "committed layout file: the tracked file is really there" ".claude/project-layout.json" "$(git -C "$FX" ls-files -- .claude/project-layout.json)"
fixture untracked app
git_commit "$FX" base
write_layout '{ "appRoot": "app" }'
run_guard "$FX"
assert_eq "untracked layout file with its line: exit code" "0" "$GUARD_RC"
fixture committed-root
write_layout '{ "appRoot": "." }'
git_commit "$FX" base
run_guard "$FX"
assert_eq "committed layout file naming the root, no line: not file-list drift" "0" "$GUARD_RC"
assert_eq "committed layout file naming the root: same report as without it" "$BASELINE_OUT" "$GUARD_OUT"

# --- TOOL-ROOT-16: the guard needs no node. No command line of the script (comments aside) runs node.
NODE_LINES="$(grep -v '^[[:space:]]*#' "$GUARD" | grep -c -E '(^|[^A-Za-z0-9_./-])node([^A-Za-z0-9_-]|$)' || true)"
assert_eq "the guard script runs no node" "0" "$NODE_LINES"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAIL: $FAIL_COUNT of $CASES checks failed" >&2
  exit 1
fi
echo "OK: layout file vs manifest line in the drift guard: $CASES checks (added, changed, removed, agreement, spacing, project-owned, no node)"

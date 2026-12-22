#!/bin/bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/app-root.md and the vendoring facts it extends): bootstrap.sh and the
# `appRoot` setting of .claude/project-layout.json, driven END TO END through the REAL bootstrap.sh against a small
# SYNTHETIC source repository (`--source <scratch repo> --tag <tag>`), never a reimplementation of it.
#
#   TOOL-ROOT-2   a target without the file, or with "." or an empty object, gets the same tree: the whole target
#                 tree is compared byte for byte against the run without the file (the layout file itself aside)
#   TOOL-ROOT-3   a bad file stops the run with exit 1, an ERROR naming the file and the key, and never falls back
#   TOOL-ROOT-4   the refused forms of a value (a sample; the whole table is tests/project-layout.test.sh)
#   TOOL-ROOT-5   .claude, docs and .git, any case, refused; segments ending with a dot refused (TOOL-ROOT-4)
#   TOOL-ROOT-6   bootstrap checks the form only: the directory need not exist
#   TOOL-ROOT-11  bootstrap never writes, seeds, rewrites, removes or lists the file
#   TOOL-ROOT-12  the preflight reads and validates the file; a refusal writes nothing, a tag that predates the
#                 module still works for a target without the file and refuses a target with one
#   TOOL-ROOT-13  `# app-root: <value>` after `# layers:` for a non-root value, none for the root;
#                 `sha256sum -c --strict` still verifies the manifest
#   TOOL-ROOT-14  the line is regenerated on every run: unchanged -> byte-identical, changed -> rewritten,
#                 removed key, `.` or removed file -> gone
#   TOOL-ROOT-17  `@app-root/` of a fragment becomes `<value>/` in the managed block, in every fragment of every
#                 selected layer; a path without the token is never changed; the vendored copy keeps the token
#   TOOL-ROOT-18  no `@app-root/` reaches .gitlab-ci.yml, whatever the value
#   TOOL-ROOT-19  for the repository root the block equals the one spliced with every token deleted (a fixture layer
#                 rendered with "." and with "app")
#   TOOL-ROOT-23  a fragment line ending with `# @app-root-only`: removed for the root, kept without the comment for a
#                 non-root value, the vendored copy keeps the marker (the function itself: tests/bootstrap-app-root-marker.test.sh)
#   TOOL-CIFRAG-5 a fragment without a token is spliced verbatim under every value
#   VEN-BOOT-16   the manifest with the extra header line is still a sha256sum-compatible file
#
# Needs git, bash, node, sha256sum on PATH; no network.
#
# Usage: bash tests/bootstrap-app-root.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case (name, expected vs. actual).
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v sha256sum >/dev/null 2>&1 || { echo "ERROR: sha256sum not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0

assert_eq() {
  CASES=$((CASES + 1))
  if [ "$3" = "$2" ]; then return 0; fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]:
  expected [$2]
  got      [$3]"
}

assert_contains() {
  CASES=$((CASES + 1))
  if text_has "$2" "$3"; then return 0; fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    | /')"
}

# tree_digest <dir>: one "sha256  path" line per file, sorted by path, with the git metadata and the layout file left
# out. Built from find + sha256sum only: the group image has coreutils but no diffutils, so `diff -r -x` is not
# available there. A changed file shows as a different hash, a missing or an extra file as a missing or extra line.
tree_digest() {
  (cd "$1" && find . -name .git -prune -o -type f ! -name project-layout.json -exec sha256sum {} + | sort -k2)
}

# assert_same_tree <label> <dir A> <dir B>: the whole trees are byte-identical, apart from the git metadata and
# the layout file itself (the one thing that differs by construction).
assert_same_tree() {
  CASES=$((CASES + 1))
  local da db d rc=0
  da="$(tree_digest "$2")"
  db="$(tree_digest "$3")"
  if [ -n "$da" ] && [ "$da" = "$db" ]; then return 0; fi
  d="$(diff <(printf '%s\n' "$da") <(printf '%s\n' "$db") 2>&1)" || rc=$?
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: target trees differ (an empty tree counts as a failure too):
$(printf '%s\n' "$d" | sed -n '1,20p' | sed 's/^/    | /')"
}

yesno() { if "$@" >/dev/null 2>&1; then echo yes; else echo no; fi; }

commit_all() {
  git -C "$1" add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid \
    GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
    git -C "$1" -c commit.gpgsign=false commit -q --allow-empty -m "$2"
}

# ---------------------------------------------------------------------------
# The synthetic source repository: two tags. `v-old` has no tooling/project-layout.cjs (a tag that predates the
# module), `v-new` ships the real one. Both carry the same fragments.
# ---------------------------------------------------------------------------
SRC="$WORK_DIR/src"
mkdir -p "$SRC/core" "$SRC/tooling/hooks" "$SRC/tooling/ci" "$SRC/stack/ftest/ci" "$SRC/tooling/mcp-gitlab/tools/lib"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false

# The real files bootstrap.sh loads from the target after the CI wiring step (see tests/bootstrap-vendoring-ci-fragments.test.sh).
cp "$REPO_ROOT/tooling/deep-equal.cjs" "$SRC/tooling/deep-equal.cjs"
cp "$REPO_ROOT/tooling/hooks/gitlab-host-discovery.cjs" "$SRC/tooling/hooks/gitlab-host-discovery.cjs"
cp "$REPO_ROOT/tooling/mcp-gitlab/policy.cjs" "$SRC/tooling/mcp-gitlab/policy.cjs"
cp "$REPO_ROOT/tooling/check-status-transitions.cjs" "$SRC/tooling/check-status-transitions.cjs"
cp "$REPO_ROOT/tooling/layer-roles.cjs" "$SRC/tooling/layer-roles.cjs"
for lib in release-plan-steps facts-field ui-elements-field requirements-field token-types; do
  cp "$REPO_ROOT/tooling/mcp-gitlab/tools/lib/$lib.cjs" "$SRC/tooling/mcp-gitlab/tools/lib/$lib.cjs"
done

printf '# Plain note\n' > "$SRC/core/note.md"
printf '# ftest layer\n' > "$SRC/stack/ftest/index.md"

# A fragment of a layer with the token at several places (a command, an option value, two on one line) and paths
# without it, which must never change. A second one in another layer proves "every fragment of every selected layer".
cat > "$SRC/stack/ftest/ci/ftest-app.yml" <<'EOF'
ftest-build:
  stage: verify
  script:
    - cd @app-root/src
    - npm run build --prefix=@app-root/dist
    - cp @app-root/a @app-root/b
    - echo "plain path: app/src and src/ stay as they are"
    - echo "an email-like a@app-root and a bare @app-root word"
    - echo marked-line @app-root/opt   # @app-root-only
EOF
cat > "$SRC/tooling/ci/tooling-app.yml" <<'EOF'
tooling-app-check:
  stage: verify
  script:
    - test -d @app-root/design
EOF
# A fragment with no token at all: the same bytes under every value (TOOL-CIFRAG-5).
cat > "$SRC/stack/ftest/ci/ftest-plain.yml" <<'EOF'
ftest-plain:
  stage: verify
  script:
    - echo no token here
EOF
commit_all "$SRC" "old tag: no layout module"
git -C "$SRC" tag v-old
cp "$REPO_ROOT/tooling/project-layout.cjs" "$SRC/tooling/project-layout.cjs"
commit_all "$SRC" "new tag: the layout module"
git -C "$SRC" tag v-new

LAYERS="core,tooling,stack/ftest"

# new_target <name> [<layout file content>]: a fresh git repository; the layout file is written before the run.
new_target() {
  # The same directory name in every case (a parent per case): the seeded CLAUDE.md names the target directory.
  NT="$WORK_DIR/$1/target"
  mkdir -p "$NT"
  git -C "$NT" init -q
  git -C "$NT" config core.autocrlf false
  if [ $# -ge 2 ]; then
    mkdir -p "$NT/.claude"
    printf '%s' "$2" > "$NT/.claude/project-layout.json"
  fi
}

run_bootstrap() {
  # $1 = target, $2 = tag; sets RUN_RC / RUN_OUT
  RUN_RC=0
  RUN_OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$LAYERS" --tag "$2" --source "$SRC" 2>&1)" || RUN_RC=$?
}

manifest_of() { cat "$1/.claude/instructions.yml"; }
app_root_lines() { grep -c '^# app-root:' "$1/.claude/instructions.yml" || true; }

# ---------------------------------------------------------------------------
# The repository root: no file, an empty object and "." all give the same tree (TOOL-ROOT-2, -13, -19).
# ---------------------------------------------------------------------------
new_target t-nofile
run_bootstrap "$NT" v-new
assert_eq "nofile: exit code" "0" "$RUN_RC"
if [ "$RUN_RC" != 0 ]; then printf '%s\n' "$RUN_OUT" | sed 's/^/    | /' >&2; fi
T_NOFILE="$NT"
assert_eq "ROOT-11: bootstrap creates no layout file" "no" "$(yesno test -e "$T_NOFILE/.claude/project-layout.json")"
assert_eq "ROOT-13: no app-root line for the repository root" "0" "$(app_root_lines "$T_NOFILE")"
CI_NOFILE="$(cat "$T_NOFILE/.gitlab-ci.yml")"
assert_eq "ROOT-18: no token in the block" "no" "$(text_has "$CI_NOFILE" '@app-root/' && echo yes || echo no)"
assert_contains "ROOT-19: the token is deleted for the repository root" "$CI_NOFILE" "    - cd src
    - npm run build --prefix=dist
    - cp a b"
assert_contains "ROOT-19: the other layer's fragment too" "$CI_NOFILE" "    - test -d design"
assert_contains "ROOT-17: a path without the token is never changed" "$CI_NOFILE" 'plain path: app/src and src/ stay as they are'
assert_contains "ROOT-17: a text near the token that is not the token is never changed" "$CI_NOFILE" 'an email-like a@app-root and a bare @app-root word'
# The block is the one spliced from the same fragments with every token deleted, comment lines included.
EXPECTED_FRAGMENT="$(sed '/# @app-root-only$/d; s|@app-root/||g' "$SRC/stack/ftest/ci/ftest-app.yml")"
assert_eq "ROOT-23: a line ending with the marker is removed for the repository root" "no" "$(text_has "$CI_NOFILE" 'marked-line' && echo yes || echo no)"
assert_eq "ROOT-23: no line of the root block ends with the marker" "0" "$(grep -c '# @app-root-only$' "$T_NOFILE/.gitlab-ci.yml" || true)"
assert_contains "ROOT-19: the block holds the fragment with every token deleted, verbatim" "$CI_NOFILE" "$EXPECTED_FRAGMENT"
assert_contains "CIFRAG-5: the identifying comment names the fragment" "$CI_NOFILE" "# --- CI fragment from layer 'stack/ftest': stack/ftest/ci/ftest-app.yml (spliced verbatim) ---"
assert_eq "VEN-BOOT-16: the manifest verifies" "ok" "$(cd "$T_NOFILE" && sha256sum -c --strict .claude/instructions.yml >/dev/null 2>&1 && echo ok || echo bad)"

new_target t-dot '{ "appRoot": "." }'
run_bootstrap "$NT" v-new
assert_eq "dot: exit code" "0" "$RUN_RC"
assert_same_tree "ROOT-2/19: \".\" gives the whole tree of a run without the file" "$T_NOFILE" "$NT"
assert_eq "ROOT-11: the layout file is left byte for byte" '{ "appRoot": "." }' "$(cat "$NT/.claude/project-layout.json")"
assert_eq "ROOT-11: the layout file is not listed in the manifest" "no" "$(grep -q '  \.claude/project-layout\.json$' "$NT/.claude/instructions.yml" && echo yes || echo no)"

new_target t-empty-object '{}'
run_bootstrap "$NT" v-new
assert_eq "empty object: exit code" "0" "$RUN_RC"
assert_same_tree "ROOT-2/19: an absent key gives the whole tree of a run without the file" "$T_NOFILE" "$NT"

# A tag that predates the module still works for a target without the file, with the same managed block.
new_target t-oldtag
run_bootstrap "$NT" v-old
assert_eq "old tag, no file: exit code" "0" "$RUN_RC"
assert_eq "ROOT-12: a tag that predates the module gives the same managed block" "$CI_NOFILE" "$(sed "s/agent-core@v-old/agent-core@v-new/" "$NT/.gitlab-ci.yml")"

# ---------------------------------------------------------------------------
# A non-root value (TOOL-ROOT-13, -14, -17, -18, -6, -11), then the same target re-synced with other files.
# ---------------------------------------------------------------------------
LAYOUT_APP='{ "appRoot": "app" }'
new_target t-app "$LAYOUT_APP"
run_bootstrap "$NT" v-new
T_APP="$NT"
assert_eq "app: exit code (the app directory does not exist: only the form is checked, ROOT-6)" "0" "$RUN_RC"
if [ "$RUN_RC" != 0 ]; then printf '%s\n' "$RUN_OUT" | sed 's/^/    | /' >&2; fi
CI_APP="$(cat "$T_APP/.gitlab-ci.yml")"
assert_contains "ROOT-17: the token becomes <value>/ in a command" "$CI_APP" "    - cd app/src"
assert_contains "ROOT-17: ... in an option value" "$CI_APP" "    - npm run build --prefix=app/dist"
assert_contains "ROOT-17: ... twice on a line" "$CI_APP" "    - cp app/a app/b"
assert_contains "ROOT-17: ... in the fragment of another layer" "$CI_APP" "    - test -d app/design"
assert_contains "ROOT-17: a path without the token is never changed" "$CI_APP" 'plain path: app/src and src/ stay as they are'
assert_contains "ROOT-17: a text near the token that is not the token is never changed" "$CI_APP" 'an email-like a@app-root and a bare @app-root word'
assert_eq "ROOT-18: no token of a fragment reaches .gitlab-ci.yml" "no" "$(text_has "$CI_APP" '@app-root/' && echo yes || echo no)"
assert_contains "ROOT-23: a marked line is kept for app without the comment and the spaces, its token replaced" "$CI_APP" "    - echo marked-line app/opt
"
assert_eq "ROOT-23: no line of the app block ends with the marker" "0" "$(grep -c '# @app-root-only$' "$T_APP/.gitlab-ci.yml" || true)"
assert_eq "ROOT-23: the vendored fragment keeps the marker" "yes" "$(grep -q '@app-root/opt   # @app-root-only$' "$T_APP/.claude/stack/ftest/ci/ftest-app.yml" && echo yes || echo no)"
assert_eq "ROOT-17: the vendored fragment keeps the token" "yes" "$(grep -q 'cd @app-root/src' "$T_APP/.claude/stack/ftest/ci/ftest-app.yml" && echo yes || echo no)"
assert_contains "ROOT-17: the vendored fragment holds the tag's file text, token included" "$(cat "$T_APP/.claude/stack/ftest/ci/ftest-app.yml")" "$(cat "$SRC/stack/ftest/ci/ftest-app.yml")"
assert_eq "CIFRAG-5: a fragment without a token has the same text under every value" \
  "$(awk '/^ftest-plain:/{p=1} p&&/^$/{exit} p' <<<"$CI_NOFILE")" "$(awk '/^ftest-plain:/{p=1} p&&/^$/{exit} p' <<<"$CI_APP")"
assert_eq "ROOT-13: exactly one app-root line" "1" "$(app_root_lines "$T_APP")"
assert_eq "ROOT-13: the line follows # layers:" "$(grep '^# layers:' "$T_NOFILE/.claude/instructions.yml")
# app-root: app" "$(grep -A1 '^# layers:' "$T_APP/.claude/instructions.yml")"
assert_eq "VEN-BOOT-16: the manifest still verifies" "ok" "$(cd "$T_APP" && sha256sum -c --strict .claude/instructions.yml >/dev/null 2>&1 && echo ok || echo bad)"
assert_eq "ROOT-13: the manifest differs from the root one by the line and the changed block only" \
  "$(manifest_of "$T_NOFILE")" "$(manifest_of "$T_APP" | grep -v '^# app-root:')"
assert_eq "ROOT-11: the layout file is left byte for byte" "$LAYOUT_APP" "$(cat "$T_APP/.claude/project-layout.json")"
assert_eq "ROOT-11: the layout file is not listed in the manifest" "no" "$(grep -q '  \.claude/project-layout\.json$' "$T_APP/.claude/instructions.yml" && echo yes || echo no)"
assert_eq "ROOT-6: bootstrap created no application directory" "no" "$(yesno test -e "$T_APP/app")"

# TOOL-ROOT-14: an unchanged file leaves the manifest and the block byte-identical.
cp "$T_APP/.claude/instructions.yml" "$WORK_DIR/manifest-app-1"
cp "$T_APP/.gitlab-ci.yml" "$WORK_DIR/ci-app-1"
run_bootstrap "$T_APP" v-new
assert_eq "re-run: exit code" "0" "$RUN_RC"
assert_eq "ROOT-14: an unchanged file leaves the manifest byte-identical" "yes" "$(cmp -s "$WORK_DIR/manifest-app-1" "$T_APP/.claude/instructions.yml" && echo yes || echo no)"
assert_eq "ROOT-14: ... and .gitlab-ci.yml" "yes" "$(cmp -s "$WORK_DIR/ci-app-1" "$T_APP/.gitlab-ci.yml" && echo yes || echo no)"

# A changed value rewrites the line and the paths.
printf '%s' '{ "appRoot": "apps/web" }' > "$T_APP/.claude/project-layout.json"
run_bootstrap "$T_APP" v-new
assert_eq "changed: exit code" "0" "$RUN_RC"
assert_eq "ROOT-14: a changed value rewrites the line (one line, the new value)" "# app-root: apps/web" "$(grep '^# app-root:' "$T_APP/.claude/instructions.yml")"
assert_contains "ROOT-14: ... and the paths of the block" "$(cat "$T_APP/.gitlab-ci.yml")" "    - cd apps/web/src"
assert_eq "ROOT-14: ... and nothing of the old value is left" "no" "$(text_has "$(cat "$T_APP/.gitlab-ci.yml")" 'cd app/src' && echo yes || echo no)"
assert_eq "VEN-BOOT-16: the rewritten manifest verifies" "ok" "$(cd "$T_APP" && sha256sum -c --strict .claude/instructions.yml >/dev/null 2>&1 && echo ok || echo bad)"

# The line is never carried forward: a removed key, ".", a removed file each bring the root manifest back.
for how in 'key' 'dot' 'file'; do
  printf '%s' '{ "appRoot": "app" }' > "$T_APP/.claude/project-layout.json"
  run_bootstrap "$T_APP" v-new
  assert_eq "removed ($how): the line is back before the step" "1" "$(app_root_lines "$T_APP")"
  case "$how" in
    key) printf '%s' '{}' > "$T_APP/.claude/project-layout.json" ;;
    dot) printf '%s' '{ "appRoot": "." }' > "$T_APP/.claude/project-layout.json" ;;
    file) rm -f "$T_APP/.claude/project-layout.json" ;;
  esac
  run_bootstrap "$T_APP" v-new
  assert_eq "removed ($how): exit code" "0" "$RUN_RC"
  assert_eq "ROOT-14: removed ($how): the line is gone" "0" "$(app_root_lines "$T_APP")"
  assert_eq "ROOT-14: removed ($how): the manifest is the root one" "$(manifest_of "$T_NOFILE")" "$(manifest_of "$T_APP")"
  assert_eq "ROOT-14: removed ($how): the block is the root one" "$CI_NOFILE" "$(cat "$T_APP/.gitlab-ci.yml")"
done

# ---------------------------------------------------------------------------
# Refusals: exit 1, an ERROR naming the file and the key, nothing written (TOOL-ROOT-3, -4, -5, -12).
# ---------------------------------------------------------------------------
refuse() {
  # $1 = label, $2 = file content, $3 = a needle the message must hold besides the file name
  new_target "bad-$1" "$2"
  local before after
  before="$(cd "$NT" && find . -path ./.git -prune -o -type f -print | sort)"
  run_bootstrap "$NT" v-new
  after="$(cd "$NT" && find . -path ./.git -prune -o -type f -print | sort)"
  assert_eq "ROOT-3: $1: exit code" "1" "$RUN_RC"
  assert_contains "ROOT-3: $1: ERROR names the file" "$RUN_OUT" "ERROR: .claude/project-layout.json"
  assert_contains "ROOT-3: $1: message holds the key or value" "$RUN_OUT" "$3"
  assert_contains "ROOT-12: $1: says nothing was written" "$RUN_OUT" "Nothing has been written"
  assert_eq "ROOT-12: $1: the target holds exactly what it held before" "$before" "$after"
  assert_eq "ROOT-12: $1: no manifest and no CI file written" "nono" "$(yesno test -e "$NT/.claude/instructions.yml")$(yesno test -e "$NT/.gitlab-ci.yml")"
}
refuse empty '' 'JSON'
refuse truncated '{' 'JSON'
refuse array '[]' 'object'
refuse unknown-key '{ "root": "app" }' '"root"'
refuse not-a-string '{ "appRoot": 1 }' 'appRoot'
refuse absolute '{ "appRoot": "/app" }' '"/app"'
refuse trailing-slash '{ "appRoot": "app/" }' '"app/"'
refuse dotdot '{ "appRoot": "a/../b" }' '"a/../b"'
refuse backslash '{ "appRoot": "app\\web" }' 'appRoot'
refuse space '{ "appRoot": "my app" }' '"my app"'
refuse dollar '{ "appRoot": "a$b" }' 'a$b'
refuse empty-value '{ "appRoot": "" }' 'appRoot'
refuse docs '{ "appRoot": "docs/app" }' '"docs/app"'
refuse docs-case '{ "appRoot": "Docs" }' '"Docs"'
refuse claude '{ "appRoot": ".claude" }' '".claude"'
refuse git-dir '{ "appRoot": ".git/x" }' '".git/x"'
refuse trailing-dot '{ "appRoot": "docs." }' '"docs."'
refuse escaped-slash '{"appRoot":"app\/web"}' 'backslash'
refuse unicode-escape '{"appRoot":"ap\u0070"}' 'backslash'
refuse repeated-key '{"appRoot":"a","appRoot":"b"}' 'more than once'

# A bad file on an already synced target leaves it exactly as it was.
new_target t-resync
run_bootstrap "$NT" v-new
cp -R "$NT" "$WORK_DIR/t-resync-before"
printf '%s' '{ "appRoot": 5 }' > "$NT/.claude/project-layout.json"
cp "$NT/.claude/project-layout.json" "$WORK_DIR/t-resync-before/.claude/project-layout.json"
run_bootstrap "$NT" v-new
assert_eq "ROOT-12: a bad file on a synced target: exit code" "1" "$RUN_RC"
assert_same_tree "ROOT-12: a bad file on a synced target leaves the whole tree untouched" "$WORK_DIR/t-resync-before" "$NT"

# A tag that predates the module cannot validate a file: refused, nothing written.
new_target t-oldtag-file "$LAYOUT_APP"
run_bootstrap "$NT" v-old
assert_eq "ROOT-12: an old tag with a layout file: exit code" "1" "$RUN_RC"
assert_contains "ROOT-12: an old tag with a layout file: names the missing module" "$RUN_OUT" "tooling/project-layout.cjs is missing at tag v-old"
assert_eq "ROOT-12: an old tag with a layout file: nothing written" "no" "$(yesno test -e "$NT/.claude/instructions.yml")"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAIL: $FAIL_COUNT of $CASES checks failed" >&2
  exit 1
fi
echo "OK: bootstrap appRoot: $CASES checks (root byte-identity, app value in manifest and CI block, re-sync, refusals, old tag)"

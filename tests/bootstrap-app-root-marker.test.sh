#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Fast oracle for the `# @app-root-only` marker of a CI fragment line (TOOL-ROOT-23) and the byte-identity of the
# repository-root block (TOOL-ROOT-19, TOOL-CIFRAG-5, VEN-WIRE-3).
#
# Why this file exists next to tests/bootstrap-app-root.test.sh: that one drives a real install (CI-proven). This one
# extracts the REAL wire_gitlab_ci() from bootstrap.sh by anchor (the technique of tests/bootstrap-ci-stage-plan.test.sh,
# never a hand-copied lookalike) and splices a scratch source repository's fragment under three values of the
# application root: unset, empty and `app`. Seconds, no network. Lives at the repository root, outside every vendored
# layer; run by the `core` test group of CI.
#
# Facts checked, by ID:
#   TOOL-ROOT-23  a line ending with the marker: kept without the comment and the spaces before it for a non-root value,
#                 removed with its line break for the root; no line of the result ends with the marker; the marker is read
#                 at the end of a line only (a line with it elsewhere, or with other trailing text, is never touched)
#   TOOL-ROOT-19  for the root the block is byte-identical to the one spliced from a fragment that has no marker line and
#                 no token (the same file path at another tag), for an unset and an empty value alike
#   TOOL-CIFRAG-5 a fragment without a marker or a token is spliced with the same bytes under every value
#
# Needs bash, git, sed, cmp. Usage: bash tests/bootstrap-app-root-marker.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"
[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-app-root-marker-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] && return 0; fail "$1" "expected \"$2\", got \"$3\""; }
assert_has() { case "$3" in *"$2"*) return 0 ;; esac; fail "$1" "expected to contain \"$2\" - got: $3"; }
assert_lacks() { case "$3" in *"$2"*) fail "$1" "expected NOT to contain \"$2\" - got: $3" ;; esac; }
assert_same_file() { cmp -s "$2" "$3" && return 0; fail "$1" "$3 differs from $2"; }

# --- extraction of the real functions (same anchors as tests/bootstrap-ci-stage-plan.test.sh) ---------------
extract_fn() { # <anchor> <outfile>
  local anchor="$1" outfile="$2" start end
  start="$(grep -n -F -x "$anchor" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
  [ -n "$start" ] || { echo "ERROR: could not locate '$anchor' in $BOOTSTRAP_SH - has it been reshaped?" >&2; exit 1; }
  end="$(awk -v s="$start" 'NR > s && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
  [ -n "$end" ] || { echo "ERROR: could not locate the end of '$anchor'" >&2; exit 1; }
  sed -n "${start},${end}p" "$BOOTSTRAP_SH" >> "$outfile"
  printf '\n' >> "$outfile"
}
FNS="$WORK_DIR/fns.sh"
MARK_START="$(grep -n -F -x 'CI_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$MARK_START" ] || { echo "ERROR: could not locate CI_BEGIN in $BOOTSTRAP_SH" >&2; exit 1; }
CS_START="$(grep -n -F -x 'ci_strip_managed_block() {' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$CS_START" ] || { echo "ERROR: could not locate ci_strip_managed_block()" >&2; exit 1; }
CS_END="$(awk -v s="$CS_START" 'NR > s && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
sed -n "${MARK_START},${CS_END}p" "$BOOTSTRAP_SH" > "$FNS"
extract_fn 'ci_declared_stages() {' "$FNS"
extract_fn 'detect_ci_stage() {' "$FNS"
extract_fn 'ci_content_without_project_hooks() {' "$FNS"
extract_fn 'plan_ci_stages() {' "$FNS"
extract_fn 'ci_fragment_stages() {' "$FNS"
extract_fn 'seed_ci_project_hooks() {' "$FNS"
extract_fn 'wire_gitlab_ci() {' "$FNS"

# --- the scratch source repository: one fragment path, three tags -------------------------------------------------
SRC="$WORK_DIR/src"
FRAG="stack/ftest/ci/ftest-marker.yml"
PLAIN="stack/ftest/ci/ftest-plain.yml"
EDGE="stack/ftest/ci/ftest-edge.yml"
mkdir -p "$SRC/stack/ftest/ci"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
commit_tag() {
  git -C "$SRC" add -A
  GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
    git -C "$SRC" -c commit.gpgsign=false commit -q --allow-empty -m "$1"
  git -C "$SRC" tag "$1"
}
cat > "$SRC/$PLAIN" <<'EOF'
ftest-plain:
  stage: verify
  script:
    - echo no marker and no token
EOF
# The fragment under test: marked lines in the middle and as the LAST line (no trailing newline after it), one with
# the token, one with extra spaces before the marker, lookalikes that must stay, and a plain token line.
printf '%s\n' \
  'ftest-mvn:' \
  '  stage: verify' \
  '  script:' \
  '    - echo first' \
  '    - MAVEN_CLI_OPTS="$MAVEN_CLI_OPTS -f @app-root/pom.xml"   # @app-root-only' \
  '    - mvn $MAVEN_CLI_OPTS verify' \
  '    - echo "a # @app-root-only inside text"' \
  '    - echo "ends with more text" # @app-root-only extra' \
  '    - echo "no space#@app-root-only"' \
  '    - cd @app-root/target' \
  '    - echo last # @app-root-only' > "$SRC/$FRAG"
printf '%s' '    - echo tail # @app-root-only' >> "$SRC/$FRAG"
# The fragment as a project without any application-root support has it: no marked line, no token (the fact's
# "spliced from the same fragments with every token deleted and every app-root-only line removed").
printf '%s\n' \
  'ftest-mvn:' \
  '  stage: verify' \
  '  script:' \
  '    - echo first' \
  '    - mvn $MAVEN_CLI_OPTS verify' \
  '    - echo "a # @app-root-only inside text"' \
  '    - echo "ends with more text" # @app-root-only extra' \
  '    - echo "no space#@app-root-only"' \
  '    - cd target' > "$WORK_DIR/expected-root.frag"
# The edge fragment: what counts as a marker. A CRLF line, a tab before the `#`, a marked line inside a block scalar,
# a line that is only the marker (after indentation), and the LAST line of the fragment with a CR and no line break
# are markers; `x# @app-root-only` (no space or tab before the `#`) and a marker at column 0 are not. Written with
# printf so the carriage returns are real bytes whatever the platform's editor does.
printf '%s\n' \
  'ftest-edge:' \
  '  stage: verify' \
  '  script:' > "$SRC/$EDGE"
printf '    - echo crlf # @app-root-only\r\n' >> "$SRC/$EDGE"
printf '    - echo tab\t# @app-root-only\n' >> "$SRC/$EDGE"
printf '%s\n' \
  '    - |' \
  '      echo in-block # @app-root-only' \
  '      echo after-block' \
  '      echo "x"# @app-root-only' \
  '    # @app-root-only' \
  '# @app-root-only' \
  '    - echo keep' >> "$SRC/$EDGE"
printf '    - echo last # @app-root-only\r' >> "$SRC/$EDGE"
printf '%s\n' \
  'ftest-edge:' \
  '  stage: verify' \
  '  script:' \
  '    - |' \
  '      echo after-block' \
  '      echo "x"# @app-root-only' \
  '# @app-root-only' \
  '    - echo keep' > "$WORK_DIR/expected-edge.frag"
# tag v-marked carries the marked fragment; v-plain the same path as the root expectation.
commit_tag v-marked
cp "$WORK_DIR/expected-root.frag" "$SRC/$FRAG"
cp "$WORK_DIR/expected-edge.frag" "$SRC/$EDGE"
commit_tag v-plain

# run_wire <tag> <name> [APP_ROOT_VALUE...]: a fresh consumer with a .gitlab-ci.yml of its own, then wire_gitlab_ci.
# With a third argument (even empty) APP_ROOT_VALUE is set to it; without one the variable stays undefined, as in a
# harness that runs the function alone.
run_wire() {
  local tag="$1" name="$2" t="$WORK_DIR/$2"
  mkdir -p "$t"
  printf 'my-own-job:\n  stage: verify\n  script:\n    - echo mine\n' > "$t/.gitlab-ci.yml"
  RC=0
  OUT="$(TARGET="$t" TAG="$tag" SOURCE_REPO="$SRC" HAS_VALUE="$#" VALUE="${3-}" FRAG="$FRAG" PLAIN="$PLAIN" EDGE="$EDGE" \
    bash -c '
      set -eu
      . "'"$FNS"'"
      if [ "$HAS_VALUE" -ge 3 ]; then APP_ROOT_VALUE="$VALUE"; fi
      CI_FRAGMENT_PATHS=("$FRAG" "$PLAIN" "$EDGE"); CI_FRAGMENT_LAYERS=(stack/ftest stack/ftest stack/ftest); CI_PROJECT_HOOKS=()
      wire_gitlab_ci
    ' 2>&1)" || RC=$?
  RESULT="$t/.gitlab-ci.yml"
}
# marker_lines <file>: lines that still read as a marker (a space or tab, then the comment, an optional CR, the end).
marker_lines() {
  local n=0 line cr
  cr="$(printf '\r')"
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%"$cr"}"
    case "$line" in *[[:space:]]"# @app-root-only") n=$((n + 1)) ;; esac
  done < "$1"
  echo "$n"
}
plain_section() { awk -v p="$PLAIN" 'index($0, "(spliced verbatim)") && index($0, p) { on=1; print; next } on && /^# --- CI fragment from layer / { exit } on { print }' "$1"; }

run_wire v-marked unset;  assert_eq "unset value: exit code" "0" "$RC"; cp "$RESULT" "$WORK_DIR/r.unset"
run_wire v-marked empty "";  assert_eq "empty value: exit code" "0" "$RC"; cp "$RESULT" "$WORK_DIR/r.empty"
run_wire v-marked app "app"; assert_eq "app value: exit code" "0" "$RC"; cp "$RESULT" "$WORK_DIR/r.app"
run_wire v-plain plain-unset; assert_eq "plain fragment: exit code" "0" "$RC"; cp "$RESULT" "$WORK_DIR/r.plain"

# TOOL-ROOT-19 / TOOL-ROOT-23: the root block is the block of the fragment without any application-root text.
# The identifying comment names the same path; the block header names the tag it was written at, so that one word is
# made equal before the whole file compares.
sed 's/agent-core@v-plain/agent-core@TAG/' "$WORK_DIR/r.plain" > "$WORK_DIR/r.plain.n"
sed 's/agent-core@v-marked/agent-core@TAG/' "$WORK_DIR/r.unset" > "$WORK_DIR/r.unset.n"
sed 's/agent-core@v-marked/agent-core@TAG/' "$WORK_DIR/r.empty" > "$WORK_DIR/r.empty.n"
assert_same_file "ROOT-19: unset value gives the block of the marker-free fragment" "$WORK_DIR/r.plain.n" "$WORK_DIR/r.unset.n"
assert_same_file "ROOT-19: an empty value gives the same block" "$WORK_DIR/r.plain.n" "$WORK_DIR/r.empty.n"
assert_eq "ROOT-23: no line of the root block ends with the marker" "0" "$(marker_lines "$WORK_DIR/r.unset")"
assert_eq "ROOT-23: no token in the root block" "0" "$(grep -c '@app-root/' "$WORK_DIR/r.unset" || true)"

# Non-root: kept lines lose the comment and the spaces before it, the token is replaced.
APP="$(cat "$WORK_DIR/r.app")"
assert_eq "ROOT-23: no line of the app block ends with the marker" "0" "$(marker_lines "$WORK_DIR/r.app")"
assert_has "ROOT-23: the marked line is kept with the token replaced and the comment and spaces gone" \
  '    - MAVEN_CLI_OPTS="$MAVEN_CLI_OPTS -f app/pom.xml"
    - mvn $MAVEN_CLI_OPTS verify' "$APP"
assert_has "ROOT-23: the last marked line is kept without its comment" '    - echo last
' "$APP"
assert_has "ROOT-23: the final line of the fragment (no trailing newline) is kept without its comment" '    - echo tail
' "$APP"
assert_lacks "ROOT-23: the trailing space of a removed comment does not stay" '    - echo tail ' "$APP"
assert_has "ROOT-17: a plain token line is replaced as before" '    - cd app/target' "$APP"
assert_has "ROOT-23: the marker inside text stays" '    - echo "a # @app-root-only inside text"' "$APP"
assert_has "ROOT-23: the marker followed by text stays" '    - echo "ends with more text" # @app-root-only extra' "$APP"
assert_has "ROOT-23: the marker without a space before it stays" '    - echo "no space#@app-root-only"' "$APP"

# Root: the marked lines are gone and nothing else of the fragment moved.
ROOTTXT="$(cat "$WORK_DIR/r.unset")"
assert_lacks "ROOT-23: a marked line is removed for the root" 'echo last' "$ROOTTXT"
assert_lacks "ROOT-23: the final marked line is removed for the root" 'echo tail' "$ROOTTXT"
assert_lacks "ROOT-23: the option line is removed for the root" '-f ' "$ROOTTXT"
assert_has "ROOT-23: the neighbours of a removed line are joined with no blank line left" '    - echo first
    - mvn $MAVEN_CLI_OPTS verify' "$ROOTTXT"

# TOOL-CIFRAG-5: a fragment without marker or token has the same bytes under every value.
plain_section "$WORK_DIR/r.unset" > "$WORK_DIR/p.unset"
plain_section "$WORK_DIR/r.app" > "$WORK_DIR/p.app"
assert_eq "CIFRAG-5: the plain fragment section is not empty" "yes" "$([ -s "$WORK_DIR/p.unset" ] && echo yes || echo no)"
assert_same_file "CIFRAG-5: the plain fragment has the same bytes for the root and for app" "$WORK_DIR/p.unset" "$WORK_DIR/p.app"

# What counts as a marker (the edge fragment), root and app. $'...' keeps the carriage returns as real bytes.
CR=$'\r'
# The end of a CRLF line that the splice rewrites. A text-mode sed (Git Bash) drops its CR, so the tool at hand is
# probed, not the operating system: two bytes back from `z CR LF` mean the CR was dropped; anything else expects it.
CRLF_END=$'\r\n'
if [ "$(printf 'x\r\n' | sed 's/x/z/' | wc -c)" -eq 2 ]; then CRLF_END=$'\n'; fi
EDGE_ROOT="$(cat "$WORK_DIR/r.unset")"
for what in crlf tab in-block "last" ; do
  assert_lacks "ROOT-23: edge [$what] is removed for the root" "echo $what" "$EDGE_ROOT"
done
assert_has "ROOT-23: root: the block scalar keeps its unmarked lines in order" $'    - |\n      echo after-block\n      echo "x"# @app-root-only\n# @app-root-only\n    - echo keep' "$EDGE_ROOT"
assert_lacks "ROOT-23: root: a line that is only the marker (indented) is gone" $'"x"# @app-root-only\n    # @app-root-only' "$EDGE_ROOT"
assert_has "ROOT-23: app: a CRLF marker is kept without its comment, the CR stays" "    - echo crlf$CRLF_END"$'    - echo tab\n    - |' "$APP"
assert_has "ROOT-23: app: a tab before the marker goes with the comment" $'    - echo tab\n' "$APP"
assert_has "ROOT-23: app: the marker inside a block scalar" $'      echo in-block\n      echo after-block\n' "$APP"
assert_has "ROOT-23: app: the only-marker line becomes an empty line, a marker at column 0 and x# stay" $'      echo "x"# @app-root-only\n\n# @app-root-only\n    - echo keep\n' "$APP"
assert_has "ROOT-23: app: the last line of a fragment, CR and no line break, is kept without the comment" "    - echo last$CRLF_END" "$APP"
assert_eq "ROOT-23: no line of the app block reads as a marker (CR counted)" "0" "$(marker_lines "$WORK_DIR/r.app")"

# A second run leaves each file unchanged (the block is regenerated, never stacked).
cp "$WORK_DIR/r.app" "$WORK_DIR/app.before"
RC=0; TARGET="$WORK_DIR/app" TAG=v-marked SOURCE_REPO="$SRC" FRAG="$FRAG" PLAIN="$PLAIN" EDGE="$EDGE" bash -c '
  set -eu; . "'"$FNS"'"; APP_ROOT_VALUE=app
  CI_FRAGMENT_PATHS=("$FRAG" "$PLAIN" "$EDGE"); CI_FRAGMENT_LAYERS=(stack/ftest stack/ftest stack/ftest); CI_PROJECT_HOOKS=()
  wire_gitlab_ci' >/dev/null 2>&1 || RC=$?
assert_eq "re-run: exit code" "0" "$RC"
assert_same_file "re-run: the second run writes the same file" "$WORK_DIR/app.before" "$WORK_DIR/app/.gitlab-ci.yml"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: bootstrap-app-root-marker.test.sh - a line ending with # @app-root-only is kept without the comment for a non-root value and removed for the root, lookalikes stay, the root block equals the marker-free one, and a plain fragment has the same bytes under every value"

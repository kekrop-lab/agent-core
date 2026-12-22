#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the Java layer with the reactor in the application root (docs/tooling/app-root-java.md, the facts
# TOOL-ROOT-20 to TOOL-ROOT-36). Two halves, no network, no real Maven:
#   1. the REAL scripts stack/java/tooling/{dependency-check,agent-layers-sync,qodana-local}.sh against a stub `mvn`
#      (and stub `jar`, `java`, `docker`) that records its working directory and argument line, for an application in
#      `app/` and for the repository root;
#   2. the REAL CI fragments stack/java/ci/*.yml rendered by the REAL wire_gitlab_ci() of bootstrap.sh (extracted by
#      anchor, the technique of tests/bootstrap-ci-stage-plan.test.sh), whose script lines are then run against the
#      same stub.
# Why it lives at the repository root: it is this repository's own oracle, never vendored. Picked up by the `core`
# test group of CI; needs bash, git, awk, sed, cmp and a coreutils baseline (no diffutils, no real Maven).
# The one real Maven run on a two-module fixture (the `.mvn/` lookup of the info fact) is a one-time check recorded in the merge request.
#
# Facts checked, by ID:
#   TOOL-ROOT-20  both scripts read the first `# app-root:` line of the manifest (CRLF tolerated, no node); no file or
#                 no line is the repository root; the reading function is the same text in both scripts
#   TOOL-ROOT-21  an empty value, `.` and values outside the layout form stop agent-layers-sync.sh with exit 1 and
#                 dependency-check.sh with exit 2, naming the manifest and the line, before any Maven call
#   TOOL-ROOT-22  for the repository root the Java part of the block is the text of the fragments without application
#                 root text, and each script runs the same command line in the same directory with the same output
#   TOOL-ROOT-24  java-verify: one app-root-only line appends `-f <value>/pom.xml` to MAVEN_CLI_OPTS, no `cd`, Maven
#                 started in the repository root
#   TOOL-ROOT-25  file options keep their meaning relative to the repository root; an own `-f` stays in force
#   TOOL-ROOT-27  coverage line, artifact globs and merge request filter find the files below `app/`
#   TOOL-ROOT-28  --pom defaults to <value>/pom.xml, an explicit --pom wins, a missing default is `pom not found`
#   TOOL-ROOT-29  the agent layers are written below the repository root's .claude/stack, the check job line is the same
#   TOOL-ROOT-30  dependency-check.sh adds `-f <value>/pom.xml` after the `--` arguments to both Maven calls
#   TOOL-ROOT-31  the report directory defaults to <value>/target, the job artifact path carries the token
#   TOOL-ROOT-32  qodana-local.sh and the java-qodana job do not read the application root
#   TOOL-ROOT-33  the verified-tree probe and skip lines are the same text for every value
#   TOOL-ROOT-35  no script of the layer passes a suppression file path
#   TOOL-ROOT-36  stack/java/README.md names the setting once, in the java-verify section
#
# Usage: bash tests/java-app-root-scripts.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"
JT="$REPO_ROOT/stack/java/tooling"
DC="$JT/dependency-check.sh"
SYNC="$JT/agent-layers-sync.sh"
QL="$JT/qodana-local.sh"
for f in "$BOOTSTRAP_SH" "$DC" "$SYNC" "$QL"; do
  [ -f "$f" ] || { echo "ERROR: $f not found" >&2; exit 1; }
done

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/java-app-root-scripts-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { CASES=$((CASES + 1)); [ "$3" = "$2" ] && return 0; fail "$1" "expected \"$2\", got \"$3\""; }
assert_has() { CASES=$((CASES + 1)); case "$3" in *"$2"*) return 0 ;; esac; fail "$1" "expected to contain \"$2\" - got: $3"; }
assert_lacks() { CASES=$((CASES + 1)); case "$3" in *"$2"*) fail "$1" "expected NOT to contain \"$2\" - got: $3" ;; esac; }
assert_same_file() { CASES=$((CASES + 1)); cmp -s "$2" "$3" && return 0; fail "$1" "$3 differs from $2"; }

# ---------------------------------------------------------------------------
# Stubs. The stub mvn logs one line per call, "mvn[<cwd>] <args>", to $MVN_LOG; it answers the two goals of
# agent-layers-sync.sh the way a real Maven would (an output file per module, a zip in the output directory).
# ---------------------------------------------------------------------------
BIN="$WORK_DIR/bin"
mkdir -p "$BIN"
cat > "$BIN/mvn" <<'EOF'
#!/bin/sh
printf 'mvn[%s] %s\n' "$(pwd)" "$*" >> "$MVN_LOG"
for a in "$@"; do
  case "$a" in
    -DoutputFile=*)
      f="${a#-DoutputFile=}"
      f="$(printf '%s' "$f" | sed 's/\${project.groupId}__\${project.artifactId}/com.example__my-lib/')"
      printf '   com.example:my-lib:jar:1.0:compile\n' > "$f" ;;
    -DoutputDirectory=*)
      d="${a#-DoutputDirectory=}"
      printf 'zip' > "$d/my-lib-1.0-agent-layer.zip" ;;
  esac
done
exit 0
EOF
cat > "$BIN/jar" <<'EOF'
#!/bin/sh
# jar xf <zip>: the unpacked layer is one index.md and the file it names.
printf '| role | file |\n|---|---|\n| coder | a.md |\n' > index.md
printf 'rule\n' > a.md
EOF
cat > "$BIN/java" <<'EOF'
#!/bin/sh
case "$*" in *--marker-only*) echo MARKER_ABSENT ;; *) echo OK ;; esac
EOF
chmod +x "$BIN/mvn" "$BIN/jar" "$BIN/java"
MVN_LOG="$WORK_DIR/mvn.log"
export MVN_LOG

pwd_of() { (cd "$1" && pwd); }
# A manifest holding the given extra lines (a printf format with \n), written with LF or CRLF endings.
write_manifest() { # <dir> <lines...>
  local d="$1"; shift
  mkdir -p "$d/.claude"
  : > "$d/.claude/instructions.yml"
  local l
  for l in "# tag: v9.9.9" "# layers: core,tooling,stack/java" "$@"; do
    printf '%s\n' "$l" >> "$d/.claude/instructions.yml"
  done
}

# ---------------------------------------------------------------------------
# TOOL-ROOT-20: one reading function, the same text in both scripts.
# ---------------------------------------------------------------------------
fn_text() { awk '/^# --- read_app_root:/ { on = 1 } on { print } /^# --- end read_app_root ---$/ { on = 0 }' "$1"; }
fn_text "$DC" > "$WORK_DIR/fn.dc"
fn_text "$SYNC" > "$WORK_DIR/fn.sync"
assert_eq "ROOT-20: the reading function is present in dependency-check.sh" "yes" "$([ -s "$WORK_DIR/fn.dc" ] && echo yes || echo no)"
assert_same_file "ROOT-20: the reading function is the same text in both scripts" "$WORK_DIR/fn.dc" "$WORK_DIR/fn.sync"
assert_eq "ROOT-20: neither script needs node for it" "0" "$(grep -c 'node ' "$WORK_DIR/fn.dc" || true)"

# ---------------------------------------------------------------------------
# dependency-check.sh (TOOL-ROOT-20, -21, -22, -25, -30, -31, -35)
# ---------------------------------------------------------------------------
DCD="$WORK_DIR/dc"
mkdir -p "$DCD" "$WORK_DIR/nvd"
printf '<settings/>\n' > "$DCD/s.xml"
# dc_run <args...>: runs from $DCD with the stub on PATH; DC_RC, DC_OUT, DC_LOG (the stub log of this run).
dc_run() {
  : > "$MVN_LOG"
  DC_RC=0
  DC_OUT="$(cd "$DCD" && PATH="$BIN:$PATH" env -u DEPENDENCY_CHECK_REPORT_DIR -u DEPENDENCY_CHECK_SETTINGS bash "$DC" --data-dir "$WORK_DIR/nvd" "$@" 2>&1)" || DC_RC=$?
  DC_LOG="$(cat "$MVN_LOG")"
}
CWD_DC="$(pwd_of "$DCD")"

# No manifest at all: the command line of the repository root.
rm -rf "$DCD/.claude" "$DCD/target" "$DCD/app"
dc_run
assert_eq "ROOT-22: no manifest: exit 0 (green)" "0" "$DC_RC"
BASE_LOG="$DC_LOG"; BASE_OUT="$DC_OUT"
assert_eq "ROOT-22: two Maven calls, both in the current directory" "2" "$(printf '%s\n' "$BASE_LOG" | grep -c "^mvn\[$CWD_DC\] " || true)"
assert_has "ROOT-30: the repository root adds no -f to the evaluation call" "mvn[$CWD_DC] -B -q help:evaluate -Dexpression=dependency-check.version -DforceStdout
" "$BASE_LOG"
assert_lacks "ROOT-30: the repository root adds no -f to the aggregate call" " -f " "$BASE_LOG"
assert_has "ROOT-31: the repository root's report directory is target" "-Dodc.outputDirectory=$(cd "$DCD/target" && { pwd -W 2>/dev/null || pwd; })" "$BASE_LOG"
assert_eq "ROOT-31: ... and the directory exists" "yes" "$([ -d "$DCD/target" ] && echo yes || echo no)"

# A manifest without the line, and one with a line for other settings: byte-identical log and output.
rm -rf "$DCD/target"
write_manifest "$DCD" "# agent-layers: com.example:my-lib"
dc_run
assert_eq "ROOT-22: a manifest without the line: same Maven log (command lines and directories)" "$BASE_LOG" "$DC_LOG"
assert_eq "ROOT-22: ... same output lines, same exit status" "$BASE_OUT" "$DC_OUT"

# A non-root value.
rm -rf "$DCD/target"
write_manifest "$DCD" "# app-root: app"
dc_run
assert_eq "ROOT-30: app: exit 0" "0" "$DC_RC"
EVAL_APP="$(printf '%s\n' "$DC_LOG" | sed -n 1p)"
AGG_APP="$(printf '%s\n' "$DC_LOG" | sed -n 2p)"
assert_eq "ROOT-30: the evaluation call gets -f <value>/pom.xml last, started in the current directory" \
  "mvn[$CWD_DC] -B -q help:evaluate -Dexpression=dependency-check.version -DforceStdout -f app/pom.xml" "$EVAL_APP"
case "$AGG_APP" in
  "mvn[$CWD_DC] -B --no-transfer-progress org.owasp:dependency-check-maven:12.2.2:aggregate -DfailBuildOnCVSS=7 -DskipTestScope=true -DnvdApiKeyEnvironmentVariable=NVD_API_KEY -DdataDirectory="*" -Dodc.outputDirectory="*"/app/target -f app/pom.xml") CASES=$((CASES + 1)) ;;
  *) fail "ROOT-30/31: the aggregate call: -f last, report directory <value>/target" "$AGG_APP" ;;
esac
assert_eq "ROOT-31: the report directory app/target exists" "yes" "$([ -d "$DCD/app/target" ] && echo yes || echo no)"
assert_eq "ROOT-31: the root's target is not created" "no" "$([ -d "$DCD/target" ] && echo yes || echo no)"
assert_has "ROOT-31: the report path is printed under app/target" "/app/target/dependency-check-report.html" "$DC_OUT"
assert_eq "ROOT-22: the printed command and the report path are the only differences of the output" \
  "$(printf '%s\n' "$BASE_OUT" | grep -v '^REPORT:' | grep -v '^dependency-check: mvn ')" "$(printf '%s\n' "$DC_OUT" | grep -v '^REPORT:' | grep -v '^dependency-check: mvn ')"

# Arguments after `--` come first: an own -f wins (Maven 3.9 uses the first one).
dc_run -- -f own/pom.xml -Pfoo
assert_has "ROOT-30: an -f after -- stays before the added one (evaluation call)" "-DforceStdout -f own/pom.xml -Pfoo -f app/pom.xml" "$DC_LOG"
assert_eq "ROOT-30: ... and in the aggregate call" "2" "$(printf '%s\n' "$DC_LOG" | grep -c -- ' -f own/pom.xml -Pfoo -f app/pom.xml$' || true)"

# An explicit report directory wins and stays relative to the current directory; settings stay relative as well.
dc_run --report-dir out/reports --settings s.xml
assert_has "ROOT-31: --report-dir wins" "/out/reports -f app/pom.xml" "$DC_LOG"
assert_has "ROOT-25: --settings stays a path relative to the current directory" " -s s.xml " "$DC_LOG"
rm -rf "$DCD/out"
: > "$MVN_LOG"
DC_RC=0
DC_OUT="$(cd "$DCD" && PATH="$BIN:$PATH" DEPENDENCY_CHECK_REPORT_DIR=envout bash "$DC" --data-dir "$WORK_DIR/nvd" 2>&1)" || DC_RC=$?
assert_has "ROOT-31: DEPENDENCY_CHECK_REPORT_DIR wins" "/envout -f app/pom.xml" "$(cat "$MVN_LOG")"
rm -rf "$DCD/envout"

# CRLF manifest, a nested value, the first line wins.
printf '# tag: v9.9.9\r\n# layers: core\r\n# app-root: apps/web\r\n' > "$DCD/.claude/instructions.yml"
dc_run
assert_has "ROOT-20: a CRLF manifest is read, nested value" " -f apps/web/pom.xml" "$DC_LOG"
assert_has "ROOT-31: ... report directory apps/web/target" "/apps/web/target -f apps/web/pom.xml" "$DC_LOG"
write_manifest "$DCD" "# app-root: first" "# app-root: second"
dc_run
assert_has "ROOT-20: the first line wins" " -f first/pom.xml" "$DC_LOG"
assert_lacks "ROOT-20: ... never the second" "second" "$DC_LOG"
rm -rf "$DCD/app" "$DCD/apps" "$DCD/first"

# Refused values: exit 2, the manifest and the line named, no Maven call, nothing created.
bad_dc() { # <label> <raw line>
  printf '# tag: v9.9.9\n%s\n' "$2" > "$DCD/.claude/instructions.yml"
  dc_run
  assert_eq "ROOT-21: dependency-check refuses [$1]: exit 2" "2" "$DC_RC"
  assert_has "ROOT-21: [$1] names the manifest" ".claude/instructions.yml" "$DC_OUT"
  assert_has "ROOT-21: [$1] names the line" "# app-root: " "$DC_OUT"
  assert_has "ROOT-21: [$1] says to run the sync again at the same tag" "again at the same tag" "$DC_OUT"
  assert_eq "ROOT-21: [$1] makes no Maven call" "" "$DC_LOG"
}
bad_dc "empty" "# app-root:"
bad_dc "dot" "# app-root: ."
bad_dc "leading slash" "# app-root: /app"
bad_dc "trailing slash" "# app-root: app/"
bad_dc "dotdot" "# app-root: a/../b"
bad_dc "space" "# app-root: my app"
bad_dc "trailing dot" "# app-root: app."
bad_dc "double slash" "# app-root: a//b"
bad_dc "dollar" '# app-root: a$b'
assert_eq "ROOT-21: a refused value creates no directory" "no" "$([ -e "$DCD/target" ] && echo yes || echo no)"

# ---------------------------------------------------------------------------
# agent-layers-sync.sh (TOOL-ROOT-20, -21, -22, -28, -29)
# ---------------------------------------------------------------------------
SYD="$WORK_DIR/sy"
mkdir -p "$SYD/.claude/stack/java/tooling" "$SYD/app" "$SYD/other"
: > "$SYD/.claude/stack/java/tooling/AgentLayerCheck.java"
printf '<project/>\n' > "$SYD/pom.xml"
printf '<project/>\n' > "$SYD/app/pom.xml"
printf '<project/>\n' > "$SYD/other/pom.xml"
CWD_SY="$(pwd_of "$SYD")"
# sy_run <args...>: sync mode from $SYD; SY_RC, SY_OUT, SY_LOG.
sy_run() {
  : > "$MVN_LOG"
  rm -rf "$SYD/.claude/stack/my-lib"
  SY_RC=0
  SY_OUT="$(cd "$SYD" && PATH="$BIN:$PATH" bash "$SYNC" "$@" 2>&1)" || SY_RC=$?
  SY_LOG="$(cat "$MVN_LOG")"
}
AL="# agent-layers: com.example:my-lib"

rm -f "$SYD/.claude/instructions.yml"
write_manifest "$SYD" "$AL"
sy_run
assert_eq "ROOT-22: sync without a line: exit 0" "0" "$SY_RC"
SY_BASE_LOG="$SY_LOG"; SY_BASE_OUT="$SY_OUT"
assert_has "ROOT-28: the repository root's default pom is ./pom.xml, Maven in the current directory" "mvn[$CWD_SY] -B -f ./pom.xml dependency:list" "$SY_LOG"
assert_has "ROOT-29: the layer lands below the repository root's .claude/stack" "yes" "$([ -f "$SYD/.claude/stack/my-lib/index.md" ] && echo yes || echo no)"

write_manifest "$SYD" "$AL" "# app-root: app"
sy_run
assert_eq "ROOT-28: sync with app: exit 0" "0" "$SY_RC"
assert_eq "ROOT-28: both Maven calls use -f app/pom.xml in the current directory" "2" "$(printf '%s\n' "$SY_LOG" | grep -c "^mvn\[$CWD_SY\] -B -f app/pom.xml dependency:" || true)"
assert_eq "ROOT-29: the layer is written below the repository root's .claude/stack/<artifactId>" "yes" "$([ -f "$SYD/.claude/stack/my-lib/index.md" ] && echo yes || echo no)"
assert_eq "ROOT-29: nothing is written into the application root's .claude" "no" "$([ -e "$SYD/app/.claude" ] && echo yes || echo no)"
assert_eq "ROOT-22: the output of the sync is the same for app and root" "$SY_BASE_OUT" "$SY_OUT"

sy_run --pom other/pom.xml
assert_has "ROOT-28: an explicit --pom wins for a non-root value" "-B -f other/pom.xml dependency:list" "$SY_LOG"
assert_lacks "ROOT-28: ... and the default is not used" "app/pom.xml" "$SY_LOG"

rm -f "$SYD/app/pom.xml"
sy_run
assert_eq "ROOT-28: a missing default pom: exit 1" "1" "$SY_RC"
assert_has "ROOT-28: ... the existing error naming the path" "ERROR: pom not found: app/pom.xml" "$SY_OUT"
printf '<project/>\n' > "$SYD/app/pom.xml"

# --manifest names the file the value is read from.
printf '# tag: v9.9.9\n# layers: core\n%s\n# app-root: other\n' "$AL" > "$SYD/custom.yml"
sy_run --manifest custom.yml
assert_has "ROOT-20: the sync reads the file --manifest names" "-B -f other/pom.xml dependency:list" "$SY_LOG"
rm -f "$SYD/custom.yml"

# CRLF.
printf '# tag: v9.9.9\r\n# layers: core\r\n# agent-layers: com.example:my-lib\r\n# app-root: app\r\n' > "$SYD/.claude/instructions.yml"
sy_run
assert_has "ROOT-20: a CRLF manifest is read" "-B -f app/pom.xml dependency:list" "$SY_LOG"

# Refused values: exit 1, before any Maven call, also when no agent layer is listed.
bad_sy() { # <label> <raw line>
  printf '# tag: v9.9.9\n# layers: core\n%s\n%s\n' "$AL" "$2" > "$SYD/.claude/instructions.yml"
  sy_run
  assert_eq "ROOT-21: sync refuses [$1]: exit 1" "1" "$SY_RC"
  assert_has "ROOT-21: [$1] names the manifest" ".claude/instructions.yml" "$SY_OUT"
  assert_has "ROOT-21: [$1] names the line" "# app-root: " "$SY_OUT"
  assert_has "ROOT-21: [$1] says to run the sync again at the same tag" "again at the same tag" "$SY_OUT"
  assert_eq "ROOT-21: [$1] makes no Maven call" "" "$SY_LOG"
}
bad_sy "empty" "# app-root:"
bad_sy "dot" "# app-root: ."
bad_sy "dotdot" "# app-root: ../x"
bad_sy "backslash" '# app-root: a\b'
printf '# tag: v9.9.9\n# app-root: /abs\n' > "$SYD/.claude/instructions.yml"
sy_run
assert_eq "ROOT-21: a bad value is refused even with no agent layer listed" "1" "$SY_RC"

# --check job line (TOOL-ROOT-29): static, in the rendered fragments below.

# ---------------------------------------------------------------------------
# The fragments, rendered by the real wire_gitlab_ci().
# ---------------------------------------------------------------------------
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
for fn in 'ci_declared_stages() {' 'detect_ci_stage() {' 'ci_content_without_project_hooks() {' 'plan_ci_stages() {' 'ci_fragment_stages() {' 'seed_ci_project_hooks() {' 'wire_gitlab_ci() {'; do
  extract_fn "$fn" "$FNS"
done

# The scratch source repository: the working-tree fragments under tag v-app, and the same files with every token
# deleted and every app-root-only line removed - "the text the fragments carry without any application-root
# support" (TOOL-ROOT-22) - under tag v-bare.
SRC="$WORK_DIR/src"
FRAGS="agent-layers-sync dependency-check java-verify qodana verified-tree-probe"
mkdir -p "$SRC/stack/java/ci"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
commit_tag() {
  git -C "$SRC" add -A
  GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
    git -C "$SRC" -c commit.gpgsign=false commit -q --allow-empty -m "$1"
  git -C "$SRC" tag "$1"
}
for f in $FRAGS; do
  [ -f "$REPO_ROOT/stack/java/ci/$f.yml" ] || { echo "ERROR: stack/java/ci/$f.yml missing" >&2; exit 1; }
  cp "$REPO_ROOT/stack/java/ci/$f.yml" "$SRC/stack/java/ci/$f.yml"
done
commit_tag v-app
for f in $FRAGS; do
  sed '/# @app-root-only$/d; s|@app-root/||g' "$REPO_ROOT/stack/java/ci/$f.yml" > "$SRC/stack/java/ci/$f.yml"
done
commit_tag v-bare
FRAG_PATHS_S=""
for f in $FRAGS; do FRAG_PATHS_S="$FRAG_PATHS_S stack/java/ci/$f.yml"; done

# render <tag> <name> [value]: the .gitlab-ci.yml of a fresh consumer in $WORK_DIR/<name>/.gitlab-ci.yml.
render() {
  local tag="$1" name="$2" t="$WORK_DIR/$2"
  mkdir -p "$t"
  printf 'my-own-job:\n  stage: verify\n  script:\n    - echo mine\n' > "$t/.gitlab-ci.yml"
  local rc=0 out
  out="$(TARGET="$t" TAG="$tag" SOURCE_REPO="$SRC" HAS_VALUE="$#" VALUE="${3-}" PATHS_S="$FRAG_PATHS_S" \
    bash -c '
      set -eu
      . "'"$FNS"'"
      if [ "$HAS_VALUE" -ge 3 ]; then APP_ROOT_VALUE="$VALUE"; fi
      read -r -a CI_FRAGMENT_PATHS <<<"$PATHS_S"
      CI_FRAGMENT_LAYERS=(); for _ in "${CI_FRAGMENT_PATHS[@]}"; do CI_FRAGMENT_LAYERS+=(stack/java); done
      CI_PROJECT_HOOKS=()
      wire_gitlab_ci
    ' 2>&1)" || rc=$?
  [ "$rc" = 0 ] || { echo "ERROR: rendering $name failed: $out" >&2; exit 1; }
}
render v-app r-unset
render v-app r-empty ""
render v-app r-app "app"
render v-bare r-bare
render v-app r-nested "apps/web"
# The block header names the tag it was written at; that one word is made equal before the files compare.
for n in r-unset r-empty r-app r-bare r-nested; do sed 's/agent-core@v-[a-z]*/agent-core@TAG/' "$WORK_DIR/$n/.gitlab-ci.yml" > "$WORK_DIR/$n.norm"; done
assert_same_file "ROOT-22: with no value the Java part of the block is the text of the fragments without application root text" "$WORK_DIR/r-bare.norm" "$WORK_DIR/r-unset.norm"
assert_same_file "ROOT-22: ... also for an empty value (the repository root)" "$WORK_DIR/r-bare.norm" "$WORK_DIR/r-empty.norm"
assert_eq "ROOT-22: no token and no marker reaches any block" "0" "$(cat "$WORK_DIR"/r-*/.gitlab-ci.yml | grep -c '@app-root/\|# @app-root-only$' || true)"

# section <file> <fragment name>: the lines of one spliced fragment, identifying comment included.
section() {
  awk -v p="stack/java/ci/$2.yml" '
    /^# --- CI fragment from layer / { on = (index($0, p " (spliced verbatim)") > 0) }
    on { print }' "$1"
}
APPCI="$WORK_DIR/r-app/.gitlab-ci.yml"
ROOTCI="$WORK_DIR/r-unset/.gitlab-ci.yml"

# TOOL-ROOT-24: java-verify.
section "$APPCI" java-verify > "$WORK_DIR/jv.app"
section "$ROOTCI" java-verify > "$WORK_DIR/jv.root"
assert_has "ROOT-24: the app-root-only line appends -f <value>/pom.xml right before the one mvn line" \
  '    - MAVEN_CLI_OPTS="$MAVEN_CLI_OPTS -f app/pom.xml"
    - mvn $MAVEN_CLI_OPTS verify' "$(cat "$WORK_DIR/jv.app")"
assert_eq "ROOT-24: the job runs no cd" "0" "$(grep -c '^ *- cd ' "$WORK_DIR/jv.app" || true)"
assert_eq "ROOT-24: one mvn line" "1" "$(grep -c '^    - mvn ' "$WORK_DIR/jv.app" || true)"
assert_eq "ROOT-22: the root block has no MAVEN_CLI_OPTS assignment line" "0" "$(grep -c '^    - MAVEN_CLI_OPTS=' "$WORK_DIR/jv.root" || true)"
assert_has "ROOT-24: the nested value is used as it is" '-f apps/web/pom.xml"' "$(cat "$WORK_DIR/r-nested/.gitlab-ci.yml")"
for glob in '- "**/target/site/jacoco/"' "- '**/pom.xml'" "- '**/.mvn/**/*'" "- '**/settings*.xml'" "JAVA_VERIFY_SOURCE_INPUT: \"**/src/**/*\""; do
  assert_eq "ROOT-27: the glob [$glob] is the same text for the root and for app" \
    "$(grep -cF -- "$glob" "$WORK_DIR/jv.root" || true)" "$(grep -cF -- "$glob" "$WORK_DIR/jv.app" || true)"
  assert_eq "ROOT-27: the glob [$glob] is present" "yes" "$([ "$(grep -cF -- "$glob" "$WORK_DIR/jv.app" || true)" -ge 1 ] && echo yes || echo no)"
done

# Run the script lines of the rendered job against the stub: command line and directory.
run_verify_lines() { # <section file> <MAVEN_CLI_OPTS> -> VL_LOG (the stub log)
  local f="$1" opts="$2" lines
  lines="$(grep -E '^    - (MAVEN_CLI_OPTS=|mvn \$MAVEN_CLI_OPTS verify$)' "$f" | sed 's/^    - //')"
  : > "$MVN_LOG"
  ( cd "$WORK_DIR" && PATH="$BIN:$PATH" MAVEN_CLI_OPTS="$opts" sh -eu -c "$lines" )
  VL_LOG="$(cat "$MVN_LOG")"
}
CWD_W="$(pwd_of "$WORK_DIR")"
run_verify_lines "$WORK_DIR/jv.app" "-B -e --no-transfer-progress -s settings.xml"
assert_eq "ROOT-24/25: app: the command line is the root one with -f added, a file option untouched, started in the repository root" \
  "mvn[$CWD_W] -B -e --no-transfer-progress -s settings.xml -f app/pom.xml verify" "$VL_LOG"
run_verify_lines "$WORK_DIR/jv.app" "-B -f own/pom.xml"
assert_eq "ROOT-25: an -f of the project stays first, the added one after it" "mvn[$CWD_W] -B -f own/pom.xml -f app/pom.xml verify" "$VL_LOG"
run_verify_lines "$WORK_DIR/jv.root" "-B -e --no-transfer-progress -s settings.xml"
assert_eq "ROOT-22: root: the unchanged command line in the same directory" "mvn[$CWD_W] -B -e --no-transfer-progress -s settings.xml verify" "$VL_LOG"

# The coverage lines find every jacoco.csv below app/.
JC="$WORK_DIR/jc"
mkdir -p "$JC/app/a/target/site/jacoco" "$JC/app/b/target/site/jacoco" "$JC/app/.mvn" "$JC/app/src/main/java" "$JC/app/target/site/jacoco"
for m in a b; do printf 'GROUP,PACKAGE,CLASS,INSTRUCTION_MISSED,INSTRUCTION_COVERED\ng,p,c,10,30\n' > "$JC/app/$m/target/site/jacoco/jacoco.csv"; done
cov_lines="$(awk '/^      JACOCO_CSVS=/ { on = 1 } on { print } on && /^      fi$/ { exit }' "$WORK_DIR/jv.app" | sed 's/^      //')"
assert_eq "ROOT-27: the coverage line counts the modules of app/" "Total 75.00% instructions covered" "$(cd "$JC" && sh -eu -c "$cov_lines")"
# The merge request filter globs match files below app/ (bash globstar stands in for GitLab's glob engine).
: > "$JC/app/pom.xml"; : > "$JC/app/.mvn/maven.config"; : > "$JC/app/settings.xml"; : > "$JC/app/src/main/java/A.java"
glob_hits() { ( cd "$JC" && shopt -s globstar dotglob nullglob && set -- $1 && echo "$#" ); }
assert_eq "ROOT-27: **/pom.xml matches app/pom.xml" "1" "$(glob_hits '**/pom.xml')"
assert_eq "ROOT-27: **/.mvn/**/* matches a file of app/.mvn" "1" "$(glob_hits '**/.mvn/**/*')"
assert_eq "ROOT-27: **/settings*.xml matches app/settings.xml" "1" "$(glob_hits '**/settings*.xml')"
assert_eq "ROOT-27: **/src/**/* matches the sources below app/" "1" "$(glob_hits '**/src/**/*.java')"

# TOOL-ROOT-29: the check job line, the same for every value.
section "$APPCI" agent-layers-sync > "$WORK_DIR/al.app"; section "$ROOTCI" agent-layers-sync > "$WORK_DIR/al.root"
assert_same_file "ROOT-29: the java-agent-layers-check job is the same text for root and app" "$WORK_DIR/al.root" "$WORK_DIR/al.app"
assert_has "ROOT-29: ... and runs the script with --check and no application-root argument" "    - bash .claude/stack/java/tooling/agent-layers-sync.sh --check" "$(cat "$WORK_DIR/al.app")"

# TOOL-ROOT-31: the artifact path.
section "$APPCI" dependency-check > "$WORK_DIR/dep.app"; section "$ROOTCI" dependency-check > "$WORK_DIR/dep.root"
assert_has "ROOT-31: app: the artifact path is <value>/target/dependency-check-report.*" "      - app/target/dependency-check-report.*" "$(cat "$WORK_DIR/dep.app")"
assert_has "ROOT-31: root: the artifact path is target/dependency-check-report.*" "      - target/dependency-check-report.*" "$(cat "$WORK_DIR/dep.root")"
assert_has "ROOT-30: the job calls the script with no application-root argument" "    - bash .claude/stack/java/tooling/dependency-check.sh" "$(cat "$WORK_DIR/dep.app")"

# TOOL-ROOT-32, -33: the Qodana and probe jobs are the same text for every value.
for f in qodana verified-tree-probe; do
  section "$APPCI" $f > "$WORK_DIR/$f.app"; section "$ROOTCI" $f > "$WORK_DIR/$f.root"
  assert_eq "ROOT-32/33: the $f fragment section is not empty" "yes" "$([ -s "$WORK_DIR/$f.app" ] && echo yes || echo no)"
  assert_same_file "ROOT-32/33: the $f fragment is the same text for root and app" "$WORK_DIR/$f.root" "$WORK_DIR/$f.app"
done
assert_has "ROOT-33: the probe job line" "    - sh .claude/tooling/verified-tree-probe.sh --out verified-tree.env" "$(cat "$WORK_DIR/verified-tree-probe.app")"
assert_has "ROOT-32: the Qodana results directory is the repository root's" '--results-dir "$CI_PROJECT_DIR/qodana"' "$(cat "$WORK_DIR/qodana.app")"
assert_has "ROOT-33: the skip line a heavy job runs" 'sh .claude/tooling/verified-tree-skip.sh "$CI_JOB_NAME"' "$(cat "$WORK_DIR/qodana.app")"

# ---------------------------------------------------------------------------
# TOOL-ROOT-32 / -35: qodana-local.sh never reads the setting; no script passes a suppression path.
# ---------------------------------------------------------------------------
for s in "$QL" "$REPO_ROOT/tooling/verified-tree-probe.sh" "$REPO_ROOT/tooling/verified-tree-skip.sh"; do
  assert_eq "ROOT-32/33: $(basename "$s") does not mention the application root" "0" "$(grep -ci 'app-root\|appRoot\|project-layout' "$s" || true)"
done
assert_eq "ROOT-35: no Java script passes a suppression file" "0" "$(grep -ci 'suppressionFile\|-Dsuppress\|dependency-check-suppressions' "$DC" "$SYNC" "$QL" | awk -F: '{ n += $NF } END { print n + 0 }')"

# qodana-local.sh run with and without the setting in the manifest: the same docker command line (the scan copy
# lives in a temp directory whose random name is made equal).
QP="$WORK_DIR/qp"
mkdir -p "$QP/src" "$QP/.claude"
printf 'version: "1.0"\n' > "$QP/qodana.yaml"
echo "class A {}" > "$QP/src/A.java"
git init --quiet "$QP"
cat > "$BIN/docker" <<'EOF'
#!/bin/sh
case "${1:-}" in inspect|rm) exit 0 ;; esac
for a in "$@"; do printf 'ARG=%s\n' "$a"; done > "$FAKE_LOG"
exit 0
EOF
chmod +x "$BIN/docker"
ql_run() { # <name>
  local rc=0 out
  out="$(cd "$QP" && PATH="$BIN:$PATH" FAKE_LOG="$WORK_DIR/ql.$1.log" QODANA_IMAGE=fake/qodana:1 QODANA_LOCAL_CACHE_ROOT="$WORK_DIR/qcache" bash "$QL" 2>&1)" || rc=$?
  printf '%s\n' "$rc" > "$WORK_DIR/ql.$1.rc"
  printf '%s\n' "$out" | sed 's/[A-Za-z0-9._-]*qodana-local[A-Za-z0-9._-]*/<TMP>/g; s/run\.[A-Za-z0-9]*/run.X/g' > "$WORK_DIR/ql.$1.out"
  sed -i 's/[A-Za-z0-9._-]*qodana-local[A-Za-z0-9._-]*/<TMP>/g; s/run\.[A-Za-z0-9]*/run.X/g' "$WORK_DIR/ql.$1.log" 2>/dev/null || : > "$WORK_DIR/ql.$1.log"
}
rm -f "$QP/.claude/instructions.yml"
git -C "$QP" add -A >/dev/null 2>&1 || true
ql_run none
printf '# tag: v9.9.9\n# app-root: app\n' > "$QP/.claude/instructions.yml"
git -C "$QP" add -A >/dev/null 2>&1 || true
ql_run app
assert_eq "ROOT-32: qodana-local.sh: the docker command line is the same with an application root" "$(cat "$WORK_DIR/ql.none.log")" "$(cat "$WORK_DIR/ql.app.log")"
assert_eq "ROOT-32: ... and the exit status" "$(cat "$WORK_DIR/ql.none.rc")" "$(cat "$WORK_DIR/ql.app.rc")"
assert_eq "ROOT-32: the docker stub was reached" "yes" "$([ -s "$WORK_DIR/ql.app.log" ] && echo yes || echo no)"

# ---------------------------------------------------------------------------
# TOOL-ROOT-36: the README names the setting once, in the java-verify section.
# ---------------------------------------------------------------------------
README="$REPO_ROOT/stack/java/README.md"
VSEC="$(awk '/^## Parameterizing `java-verify`/ { on = 1; next } /^## / { on = 0 } on { print }' "$README")"
assert_has "ROOT-36: the section of java-verify names the layout file" '.claude/project-layout.json' "$VSEC"
assert_has "ROOT-36: ... the key" '`appRoot`' "$VSEC"
assert_has "ROOT-36: ... Maven started in the repository root with -f" '-f <value>/pom.xml' "$VSEC"
assert_has "ROOT-36: ... file options relative to the repository root" 'relative to the repository root' "$VSEC"
assert_has "ROOT-36: ... the manifest line the scripts read" '`# app-root:`' "$VSEC"
assert_eq "ROOT-36: the setting is named once in the README" "1" "$(grep -c 'project-layout.json' "$README" || true)"
assert_eq "ROOT-36: no other document of the Java layer names it" "0" "$(grep -l 'appRoot\|project-layout' "$REPO_ROOT"/stack/java/*.md | grep -v '/README.md$' | wc -l | tr -d ' ')"
assert_has "ROOT-32: the README says plainly that Qodana scans the repository root" "Qodana scans the repository root" "$(cat "$README")"
assert_has "ROOT-32: ... that the subfolder import was not measured" "was not measured" "$(cat "$README")"
assert_has "ROOT-32: ... and what to look at" "dependency-resolution check" "$(cat "$README")"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: java-app-root-scripts.test.sh - $CASES checks (the Java scripts and fragments for an application in app/ and for the repository root, stub mvn: command lines, directories, paths, refusals)"

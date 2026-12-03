#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the opt-in OWASP Dependency-Check of stack/java (agent-core Task #841, parent Issue #840),
# the facts in docs/vendoring/dependency-check.md. Three parts, none of them touching the network:
#
#   Part A - the REAL bootstrap.sh vendors the working-tree copy of stack/java into scratch consumers
#     (a scratch clone of this repository with stack/java overlaid from the working tree, so an
#     uncommitted edit is what is tested). Asserts the job is spliced, that EVERY one of its `rules:`
#     cases requires $JAVA_DEPENDENCY_CHECK == "true", that there are exactly two (release-branch push, tag
#     push) and no merge_request_event case, each otherwise the matching java-qodana case,
#     the extends order, the seeded (and never overwritten) project hook, the cache and the always-on
#     report artifact, and that a consumer without stack/java gets neither job nor hook.
#   Part B - text checks on the fragment, the script and the parent pom.xml: the command line lives in
#     the script only, carries the CVSS 7 gate, the parent manages the plugin inertly, no key value.
#   Part C - the REAL stack/java/tooling/dependency-check.sh driven with a STUB `mvn` on PATH: the
#     arguments it builds, the GREEN / RED / no-verdict outcomes and exit codes, the cache outside the
#     working tree, and that no suppressions file is ever created or edited.
#
# A fragment with the opt-in condition removed from any one case turns Part A red (shown in the MR).
# The real scan against the NVD is NOT run here (too slow for CI): it is a one-time manual run on
# tests/fixtures/java-depcheck-micro/.
#
# Lives at the repository root, outside every vendored layer, and is picked up by the
# tests-core CI job. Needs git, bash, awk, sed, grep on PATH; no network, no mvn.
#
# Usage: bash tests/java-dependency-check.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-DEPCHK-1 (every rules: case requires the opt-in; no job, no hook without stack/java)
#   VEN-DEPCHK-2 (exactly two cases: release-branch push, tag push; no merge_request_event case)
#   VEN-DEPCHK-3 (extends order; the hook is seeded, never touched once present)
#   VEN-DEPCHK-4 (NVD cache; report artifact when: always)
#   VEN-DEPCHK-5 (-DfailBuildOnCVSS=7 on the command line)
#   VEN-DEPCHK-6 (the command line is written once, in the script; the job calls the script)
#   VEN-DEPCHK-7 (parent pluginManagement entry, inert)
#   VEN-DEPCHK-8 (dependency-check.version property)
#   VEN-DEPCHK-9 (the key by variable name only)
#   VEN-DEPCHK-10 (flags/env, verdict, report path, exit codes)
#   VEN-DEPCHK-11 (no suppression entry is written or edited)
#   VEN-DEPCHK-12 (fallback plugin version equals the parent's default; project value and explicit setting win)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
FRAGMENT="$REPO_ROOT/stack/java/ci/dependency-check.yml"
QODANA="$REPO_ROOT/stack/java/ci/qodana.yml"
DC_SCRIPT="$REPO_ROOT/stack/java/tooling/dependency-check.sh"
POM="$REPO_ROOT/pom.xml"

for f in "$BOOTSTRAP_SH" "$FRAGMENT" "$QODANA" "$DC_SCRIPT" "$POM"; do
  [ -f "$f" ] || { echo "ERROR: not found: $f" >&2; exit 1; }
done
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

assert_eq() {
  [ "$3" = "$2" ] && return 0
  fail "$1" "expected [$2] got [$3]"
}

assert_has() {
  case "$2" in *"$3"*) return 0 ;; esac
  fail "$1" "expected to contain [$3], got: ${2:0:400}"
}

assert_lacks() {
  case "$2" in *"$3"*) fail "$1" "must not contain [$3]"; return 0 ;; esac
}

# job_body <file> <key> - every line after the column-0 `<key>:` line up to the next column-0 mapping key.
job_body() {
  awk -v k="$2:" '
    $0 == k { on = 1; next }
    on && /^[A-Za-z_.][A-Za-z0-9_.-]*:/ { exit }
    on { print }
  ' "$1"
}

# rules_ifs <job-body-text> - the `- if:` lines of the job's own rules: block, one per line.
rules_ifs() {
  printf '%s\n' "$1" | awk '/^  rules:/ && !done { on = 1; next } on && /^  [a-z]/ { on = 0; done = 1 } on && /^    - if:/ { print }'
}

# no_comments <file> - the file without whole-line comments, so a prose mention is never counted as code.
no_comments() { grep -v '^[[:space:]]*#' "$1" || true; }

GIT_ID=(-c user.name=oracle -c user.email=oracle@example.invalid -c commit.gpgsign=false -c core.autocrlf=false)

# ======================= Part A - bootstrap into scratch consumers =======================
SRC="$WORK_DIR/src"
git clone -q --no-hardlinks "$REPO_ROOT" "$SRC" 2>/dev/null
rm -rf "$SRC/stack/java"
cp -R "$REPO_ROOT/stack/java" "$SRC/stack/java"
git -C "$SRC" add -A >/dev/null 2>&1
git -C "$SRC" "${GIT_ID[@]}" commit -q -m "scratch: overlay the working-tree stack/java" 2>/dev/null || true

# vendor <target> <layers> -> BS_OUT, BS_RC
vendor() {
  BS_RC=0
  BS_OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$SRC" 2>&1)" || BS_RC=$?
}

CI_BEGIN_LINE="$(grep -m1 -E '^CI_BEGIN=' "$BOOTSTRAP_SH")"
CI_END_LINE="$(grep -m1 -E '^CI_END=' "$BOOTSTRAP_SH")"
eval "$CI_BEGIN_LINE"
eval "$CI_END_LINE"
[ -n "${CI_BEGIN:-}" ] && [ -n "${CI_END:-}" ] || { echo "ERROR: CI_BEGIN/CI_END not found in bootstrap.sh" >&2; exit 1; }

# --- consumer 1: stack/java vendored
T1="$WORK_DIR/consumer-java"
mkdir -p "$T1"
git -C "$T1" -c init.defaultBranch=main init -q
vendor "$T1" "core,tooling,stack/java"
assert_eq "A1 bootstrap with stack/java: exit" "0" "$BS_RC"
[ "$BS_RC" = 0 ] || printf '%s\n' "$BS_OUT" | sed 's/^/    | /' >&2

CI1="$T1/.gitlab-ci.yml"
CI1_TEXT="$(cat "$CI1" 2>/dev/null || true)"
assert_eq "VEN-DEPCHK-1 job java-dependency-check is spliced" "1" "$(printf '%s\n' "$CI1_TEXT" | grep -c '^java-dependency-check:' || true)"
assert_eq "VEN-DEPCHK-1 the vendored script lands in the consumer" "yes" "$([ -f "$T1/.claude/stack/java/tooling/dependency-check.sh" ] && echo yes || echo no)"

JOB1="$(job_body "$CI1" java-dependency-check)"
IFS1_ALL="$(rules_ifs "$JOB1")"
# The exclusion rule of the on-demand API pipeline stands first (UI-WEB-142), exactly; the cases of VEN-DEPCHK-1 and VEN-DEPCHK-2 are the rules after it.
EXCLUDE_IF="    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'"
assert_eq "VEN-DEPCHK-2 UI-WEB-142 the first rule of the job is the exclusion rule, exactly" "$EXCLUDE_IF" "$(printf '%s\n' "$IFS1_ALL" | sed -n 1p)"
IFS1="$(printf '%s\n' "$IFS1_ALL" | sed 1d)"
CASE_COUNT="$(printf '%s\n' "$IFS1" | grep -c '^    - if:' || true)"
assert_eq "VEN-DEPCHK-2 exactly two rules: cases" "2" "$CASE_COUNT"
assert_lacks "VEN-DEPCHK-2 no merge_request_event case" "$IFS1" "merge_request_event"

# VEN-DEPCHK-1: EVERY case carries the opt-in (a case without it makes the job exist for a non-opted-in consumer).
OPT_IN='$JAVA_DEPENDENCY_CHECK == "true"'
N=0
while IFS= read -r line; do
  [ -n "$line" ] || continue
  N=$((N + 1))
  assert_has "VEN-DEPCHK-1 rules: case $N requires the opt-in" "$line" "$OPT_IN"
done <<EOF
$IFS1
EOF

# VEN-DEPCHK-2: with the opt-in removed, the two cases are java-qodana's release-branch push case and tag case, in
# order. java-qodana keeps its three cases (the middle one is the merge request, which this job omits).
QJOB="$(job_body "$QODANA" java-qodana)"
QIFS_ALL="$(rules_ifs "$QJOB")"
assert_eq "VEN-DEPCHK-2 UI-WEB-142 the first rule of java-qodana is the exclusion rule, exactly" "$EXCLUDE_IF" "$(printf '%s\n' "$QIFS_ALL" | sed -n 1p)"
QIFS="$(printf '%s\n' "$QIFS_ALL" | sed 1d)"
assert_eq "VEN-DEPCHK-2 java-qodana still has three cases (comparison anchor)" "3" "$(printf '%s\n' "$QIFS" | grep -c '^    - if:' || true)"
STRIPPED="$(printf '%s\n' "$IFS1" | sed "s/\$JAVA_DEPENDENCY_CHECK == \"true\" && //")"
EXPECTED="$(printf '%s\n' "$QIFS" | grep -v 'merge_request_event')"
assert_eq "VEN-DEPCHK-2 the cases are java-qodana's push and tag cases once the opt-in is removed" "$EXPECTED" "$STRIPPED"
assert_has "VEN-DEPCHK-2 case 1 is the release-branch push" "$(printf '%s\n' "$IFS1" | sed -n 1p)" '$CI_COMMIT_BRANCH =~ /^chore\/release-v'
assert_has "VEN-DEPCHK-2 case 2 is the tag push" "$(printf '%s\n' "$IFS1" | sed -n 2p)" '$CI_COMMIT_TAG =~ /^v'

# VEN-DEPCHK-3: extends order, and the seeded hook outside the managed block.
assert_eq "VEN-DEPCHK-3 extends order" "  extends: [.java-dependency-check-defaults, .java-dependency-check-project]" \
  "$(grep -m1 '^  extends:' <<<"$JOB1")"
OUTSIDE="$(printf '%s\n' "$CI1_TEXT" | awk -v b="$CI_BEGIN" -v e="$CI_END" 'index($0, b) { skip = 1 } !skip { print } index($0, e) { skip = 0 }')"
INSIDE="$(printf '%s\n' "$CI1_TEXT" | awk -v b="$CI_BEGIN" -v e="$CI_END" 'index($0, b) { on = 1 } on { print } index($0, e) { on = 0 }')"
assert_has "VEN-DEPCHK-3 the hook is seeded outside the managed block" "$OUTSIDE" ".java-dependency-check-project:"
assert_lacks "VEN-DEPCHK-3 the managed block does not carry the hook" "$INSIDE" "
.java-dependency-check-project:"
assert_has "VEN-DEPCHK-3 the job itself sits inside the managed block" "$INSIDE" "java-dependency-check:"
assert_eq "VEN-DEPCHK-3 the hook is defined once" "1" "$(printf '%s\n' "$CI1_TEXT" | grep -c '^\.java-dependency-check-project:' || true)"

# VEN-DEPCHK-4: NVD cache and the always-on report artifact.
assert_has "VEN-DEPCHK-4 the defaults carry a cache of the NVD data" "$(job_body "$CI1" .java-dependency-check-defaults)" ".dependency-check-data"
DEFAULTS_CACHE="$(job_body "$CI1" .java-dependency-check-defaults | awk '/^  cache:/&&!done{on=1;next} on&&/^  [a-z]/{on=0;done=1} on')"
assert_has "VEN-DEPCHK-4 the cache is saved when: always (also on a red run)" "$DEFAULTS_CACHE" "when: always"
assert_has "VEN-DEPCHK-4 the cache holds the Maven repository too" "$DEFAULTS_CACHE" ".m2/repository"
assert_has "VEN-DEPCHK-4 the report artifact is uploaded when: always" "$(printf '%s\n' "$JOB1" | awk '/^  artifacts:/&&!done{on=1;next} on&&/^  [a-z]/{on=0;done=1} on')" "when: always"

# VEN-DEPCHK-3 (second half): an existing hook is never touched; a re-run neither duplicates nor rewrites it.
T2="$WORK_DIR/consumer-hooked"
mkdir -p "$T2"
git -C "$T2" -c init.defaultBranch=main init -q
cat > "$T2/.gitlab-ci.yml" <<'EOF'
stages: [verify]

.java-dependency-check-project:
  variables:
    JAVA_DEPENDENCY_CHECK: "true"
    DEPENDENCY_CHECK_IMAGE: "example/maven:fixture"
EOF
HOOK_BEFORE="$(sed -n '/^\.java-dependency-check-project:/,$p' "$T2/.gitlab-ci.yml")"
vendor "$T2" "core,tooling,stack/java"
assert_eq "VEN-DEPCHK-3 bootstrap with an existing hook: exit" "0" "$BS_RC"
assert_eq "VEN-DEPCHK-3 the existing hook is defined once" "1" "$(grep -c '^\.java-dependency-check-project:' "$T2/.gitlab-ci.yml" || true)"
assert_has "VEN-DEPCHK-3 the existing hook text is untouched" "$(cat "$T2/.gitlab-ci.yml")" "$HOOK_BEFORE"

# VEN-DEPCHK-1 (last sentence): a consumer without stack/java gets neither the job nor the hook.
T3="$WORK_DIR/consumer-nojava"
mkdir -p "$T3"
git -C "$T3" -c init.defaultBranch=main init -q
vendor "$T3" "core,tooling"
assert_eq "VEN-DEPCHK-1 bootstrap without stack/java: exit" "0" "$BS_RC"
assert_eq "VEN-DEPCHK-1 no dependency-check text at all without stack/java" "0" "$(cat "$T3/.gitlab-ci.yml" 2>/dev/null | grep -c 'dependency-check' || true)"
assert_eq "VEN-DEPCHK-1 no vendored script without stack/java" "no" "$([ -e "$T3/.claude/stack/java/tooling/dependency-check.sh" ] && echo yes || echo no)"

# ======================= Part B - text checks =======================
FRAG_CODE="$(no_comments "$FRAGMENT")"
SCRIPT_CODE="$(no_comments "$DC_SCRIPT")"

# VEN-DEPCHK-6 / 5: the Maven command line is in the script, once; the fragment repeats none of it.
assert_eq "VEN-DEPCHK-6 the plugin coordinate appears once in the script" "1" "$(printf '%s\n' "$SCRIPT_CODE" | grep -c 'org.owasp:dependency-check-maven' || true)"
assert_eq "VEN-DEPCHK-5 the script passes -DfailBuildOnCVSS from the one gate constant" "1" "$(printf '%s\n' "$SCRIPT_CODE" | grep -c 'DfailBuildOnCVSS=\$CVSS_GATE' || true)"
assert_eq "VEN-DEPCHK-5 the gate constant is 7" "1" "$(printf '%s\n' "$SCRIPT_CODE" | grep -c '^CVSS_GATE=7$' || true)"
assert_eq "VEN-DEPCHK-6 the fragment carries no mvn command" "0" "$(printf '%s\n' "$FRAG_CODE" | grep -c -E '(^|[[:space:]])mvn[[:space:]]' || true)"
assert_eq "VEN-DEPCHK-6 the fragment carries no plugin coordinate or gate" "0" "$(printf '%s\n' "$FRAG_CODE" | grep -c -E 'dependency-check-maven|failBuildOnCVSS' || true)"
assert_eq "VEN-DEPCHK-6 the fragment calls the vendored script" "1" "$(printf '%s\n' "$FRAG_CODE" | grep -c 'bash \.claude/stack/java/tooling/dependency-check\.sh$' || true)"

# VEN-DEPCHK-7: the parent manages the plugin, with the shared values, inside pluginManagement, with no phase.
PM_START="$(grep -n -m1 '<pluginManagement>' "$POM" | cut -d: -f1)"
PM_END="$(grep -n -m1 '</pluginManagement>' "$POM" | cut -d: -f1)"
ENTRY="$(awk '/<plugin>/ { buf = ""; on = 1 } on { buf = buf $0 "\n" } /<\/plugin>/ { if (on && buf ~ /<artifactId>dependency-check-maven<\/artifactId>/) { printf "%s", buf; exit } on = 0 }' "$POM")"
ENTRY_LINE="$(grep -n -m1 '<artifactId>dependency-check-maven</artifactId>' "$POM" | cut -d: -f1)"
[ -n "$ENTRY" ] || fail "VEN-DEPCHK-7 plugin entry" "no dependency-check-maven <plugin> in pom.xml"
if [ -n "$ENTRY_LINE" ] && [ -n "$PM_START" ] && [ -n "$PM_END" ]; then
  [ "$ENTRY_LINE" -gt "$PM_START" ] && [ "$ENTRY_LINE" -lt "$PM_END" ] || fail "VEN-DEPCHK-7 plugin entry" "dependency-check-maven is not inside pluginManagement"
fi
assert_has "VEN-DEPCHK-7 groupId" "$ENTRY" "<groupId>org.owasp</groupId>"
assert_has "VEN-DEPCHK-7 goal aggregate" "$ENTRY" "<goal>aggregate</goal>"
assert_has "VEN-DEPCHK-7 failBuildOnCVSS 7" "$ENTRY" "<failBuildOnCVSS>7</failBuildOnCVSS>"
assert_has "VEN-DEPCHK-7 skipTestScope" "$ENTRY" "<skipTestScope>true</skipTestScope>"
assert_has "VEN-DEPCHK-7 suppressionFile" "$ENTRY" "<suppressionFile>dependency-check-suppressions.xml</suppressionFile>"
assert_has "VEN-DEPCHK-7 the key by variable name" "$ENTRY" "<nvdApiKeyEnvironmentVariable>"
assert_lacks "VEN-DEPCHK-7 inert: no phase binding" "$ENTRY" "<phase>"
assert_lacks "VEN-DEPCHK-7 no suppression content or skip in the parent" "$ENTRY" "<skip>"

# VEN-DEPCHK-8: the version property, with a value, read by the managed plugin.
assert_eq "VEN-DEPCHK-8 the property has a value" "1" "$(grep -c '<dependency-check\.version>[0-9][0-9.]*</dependency-check\.version>' "$POM" || true)"
assert_has "VEN-DEPCHK-8 the plugin takes its version from the property" "$ENTRY" '<version>${dependency-check.version}</version>'
assert_has "VEN-DEPCHK-8 the property comment says why the default is below 13.x" "$(grep -B12 '<dependency-check\.version>' "$POM")" "rejects every NVD call"

# VEN-DEPCHK-12 drift guard: the script's fallback equals the parent's property default.
POM_DC_VERSION="$(sed -n 's#.*<dependency-check\.version>\([0-9][0-9.]*\)</dependency-check\.version>.*#\1#p' "$POM" | sed -n 1p)"
SCRIPT_DC_VERSION="$(sed -n 's/^DEFAULT_PLUGIN_VERSION=\([0-9][0-9.]*\)$/\1/p' "$DC_SCRIPT" | sed -n 1p)"
[ -n "$POM_DC_VERSION" ] || fail "VEN-DEPCHK-12 drift guard" "no dependency-check.version value found in pom.xml"
assert_eq "VEN-DEPCHK-12 the script's fallback equals the parent's dependency-check.version" "$POM_DC_VERSION" "$SCRIPT_DC_VERSION"

# VEN-DEPCHK-9: no key value anywhere in the shipped files (a UUID-shaped token is what an NVD key looks like).
for f in "$POM" "$FRAGMENT" "$DC_SCRIPT"; do
  assert_eq "VEN-DEPCHK-9 no key-shaped value in $(basename "$f")" "0" \
    "$(grep -c -E '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}' "$f" || true)"
done
assert_eq "VEN-DEPCHK-9 the script never passes the key value (-DnvdApiKey=)" "0" "$(printf '%s\n' "$SCRIPT_CODE" | grep -c 'DnvdApiKey=' || true)"
assert_eq "VEN-DEPCHK-9 the fragment sets no variable that holds a key value" "0" "$(printf '%s\n' "$FRAG_CODE" | grep -c -E '^[[:space:]]+NVD_API_KEY:' || true)"

# VEN-DEPCHK-11: neither the script nor the job has any code that touches a suppressions file.
assert_eq "VEN-DEPCHK-11 no suppression handling in the script code" "0" "$(printf '%s\n' "$SCRIPT_CODE" | grep -c -i 'suppress' || true)"
assert_eq "VEN-DEPCHK-11 no suppression handling in the fragment code" "0" "$(printf '%s\n' "$FRAG_CODE" | grep -c -i 'suppress' || true)"

# ======================= Part C - the script with a stub mvn =======================
STUB_DIR="$WORK_DIR/stub"
mkdir -p "$STUB_DIR"
cat > "$STUB_DIR/mvn" <<'EOF'
#!/usr/bin/env bash
# Stub mvn: records one argument per line, then behaves as STUB_MODE says.
for a in "$@"; do
  # The version probe (help:evaluate) answers with STUB_EVAL and is never recorded as the scan call.
  case "$a" in help:evaluate) printf '%s\n' "${STUB_EVAL:-}"; exit 0 ;; esac
done
printf '%s\n' "$@" > "$STUB_ARGS"
case "${STUB_MODE:-green}" in
  green) echo "[INFO] BUILD SUCCESS"; exit 0 ;;
  red) echo "[ERROR] One or more dependencies were identified with vulnerabilities that have a CVSS score greater than or equal to '7.0': "; exit 1 ;;
  broken) echo "[ERROR] Error updating the NVD Data"; exit 1 ;;
esac
EOF
chmod +x "$STUB_DIR/mvn"

# run_dc <mode> [script args...] -> DC_OUT, DC_RC; runs in a scratch project dir with a scratch HOME / cache.
run_dc() {
  local mode="$1"; shift
  DC_RC=0
  DC_OUT="$(cd "$PROJ" && env -u NVD_API_KEY -u DEPENDENCY_CHECK_DATA_DIR -u DEPENDENCY_CHECK_SETTINGS -u DEPENDENCY_CHECK_NVD_KEY_VAR \
    -u DEPENDENCY_CHECK_REPORT_DIR \
    PATH="$STUB_DIR:$PATH" STUB_ARGS="$STUB_ARGS_FILE" STUB_MODE="$mode" HOME="$WORK_DIR/home" XDG_CACHE_HOME="$WORK_DIR/cache" \
    bash "$DC_SCRIPT" "$@" 2>&1)" || DC_RC=$?
}
PROJ="$WORK_DIR/proj"
STUB_ARGS_FILE="$WORK_DIR/stub-args.txt"
mkdir -p "$PROJ" "$WORK_DIR/home"
# A consumer-owned suppressions file: it must come out of every run byte for byte as it went in.
printf '<suppressions/>\n' > "$PROJ/dependency-check-suppressions.xml"
SUPP_SUM_BEFORE="$(cksum < "$PROJ/dependency-check-suppressions.xml")"

: > "$STUB_ARGS_FILE"
run_dc green
assert_eq "VEN-DEPCHK-10 green run: exit 0" "0" "$DC_RC"
assert_has "VEN-DEPCHK-10 green run: verdict line" "$DC_OUT" "VERDICT: GREEN"
assert_has "VEN-DEPCHK-10 green run: report path" "$DC_OUT" "REPORT: "
assert_has "VEN-DEPCHK-10 green run: report path names the report file" "$DC_OUT" "dependency-check-report.html"
ARGS="$(cat "$STUB_ARGS_FILE")"
assert_has "VEN-DEPCHK-5 the gate is on the command line" "$ARGS" "-DfailBuildOnCVSS=7"
assert_has "VEN-DEPCHK-6 the aggregate goal is invoked" "$ARGS" "org.owasp:dependency-check-maven"
assert_has "VEN-DEPCHK-6 the aggregate goal is invoked (goal)" "$ARGS" ":aggregate"
assert_has "VEN-DEPCHK-9 the key variable defaults to a NAME" "$ARGS" "-DnvdApiKeyEnvironmentVariable=NVD_API_KEY"
assert_has "VEN-DEPCHK-10 the NVD cache is under the cache directory" "$ARGS" "cache/agent-core/dependency-check-data"
assert_lacks "VEN-DEPCHK-10 the NVD cache is outside the working tree" "$(printf '%s\n' "$ARGS" | grep 'DdataDirectory=')" "/proj/"
assert_eq "VEN-DEPCHK-10 the unset key variable is reported, not its value" "yes" \
  "$(text_has "$DC_OUT" 'NVD_API_KEY is not set' && echo yes || echo no)"

run_dc red
assert_eq "VEN-DEPCHK-10 red run: exit 1" "1" "$DC_RC"
assert_has "VEN-DEPCHK-10 red run: verdict line" "$DC_OUT" "VERDICT: RED"
assert_has "VEN-DEPCHK-10 red run: report path" "$DC_OUT" "REPORT: "

run_dc broken
assert_eq "VEN-DEPCHK-10 a run that did not complete: exit 2" "2" "$DC_RC"
assert_lacks "VEN-DEPCHK-10 a run that did not complete prints no verdict" "$DC_OUT" "VERDICT:"

# VEN-DEPCHK-12: version precedence. No project value (stub prints nothing): the fallback, never an unpinned plugin.
run_dc green
assert_has "VEN-DEPCHK-12 fallback: the plugin is pinned to the parent's default" "$(cat "$STUB_ARGS_FILE")" "org.owasp:dependency-check-maven:$POM_DC_VERSION:aggregate"
assert_has "VEN-DEPCHK-12 fallback: the source is reported" "$DC_OUT" "(fallback default)"
# An undefined property makes Maven print a sentence, not a version: still the fallback.
STUB_EVAL="null object or invalid expression" run_dc green
assert_has "VEN-DEPCHK-12 an unresolved property falls back" "$(cat "$STUB_ARGS_FILE")" "dependency-check-maven:$POM_DC_VERSION:aggregate"
# The project's own (possibly redeclared) property wins over the fallback.
STUB_EVAL="13.0.0" run_dc green
assert_has "VEN-DEPCHK-12 the project's dependency-check.version is used" "$(cat "$STUB_ARGS_FILE")" "dependency-check-maven:13.0.0:aggregate"
assert_has "VEN-DEPCHK-12 the project's value: the source is reported" "$DC_OUT" "(the project's dependency-check.version)"
# An explicit setting wins over both.
STUB_EVAL="13.0.0" DEPENDENCY_CHECK_PLUGIN_VERSION="11.1.1" run_dc green
assert_has "VEN-DEPCHK-12 DEPENDENCY_CHECK_PLUGIN_VERSION wins" "$(cat "$STUB_ARGS_FILE")" "dependency-check-maven:11.1.1:aggregate"

# Flags and environment variables: settings file, key variable NAME, plugin version, data dir, extra mvn args.
printf '<settings/>\n' > "$WORK_DIR/settings.xml"
run_dc green --settings "$WORK_DIR/settings.xml" --nvd-key-var MY_NVD_KEY --plugin-version 9.9.9 --data-dir "$WORK_DIR/nvd" -- -f other-pom.xml
assert_eq "VEN-DEPCHK-10 flags run: exit" "0" "$DC_RC"
ARGS="$(cat "$STUB_ARGS_FILE")"
assert_has "VEN-DEPCHK-10 --settings reaches mvn" "$ARGS" "settings.xml"
assert_has "VEN-DEPCHK-10 --nvd-key-var reaches mvn as a name" "$ARGS" "-DnvdApiKeyEnvironmentVariable=MY_NVD_KEY"
assert_has "VEN-DEPCHK-10 --plugin-version pins the plugin" "$ARGS" "org.owasp:dependency-check-maven:9.9.9:aggregate"
assert_has "VEN-DEPCHK-10 --data-dir reaches mvn" "$ARGS" "nvd"
assert_has "VEN-DEPCHK-10 arguments after -- reach mvn" "$ARGS" "other-pom.xml"
assert_has "VEN-DEPCHK-5 the gate stays on the command line with flags" "$ARGS" "-DfailBuildOnCVSS=7"

DC_RC=0
DC_OUT="$(cd "$PROJ" && PATH="$STUB_DIR:$PATH" STUB_ARGS="$STUB_ARGS_FILE" DEPENDENCY_CHECK_NVD_KEY_VAR=ENV_NVD_KEY HOME="$WORK_DIR/home" XDG_CACHE_HOME="$WORK_DIR/cache" bash "$DC_SCRIPT" 2>&1)" || DC_RC=$?
assert_eq "VEN-DEPCHK-10 the key variable name is also an environment variable: exit" "0" "$DC_RC"
assert_has "VEN-DEPCHK-10 the key variable name from the environment" "$(cat "$STUB_ARGS_FILE")" "-DnvdApiKeyEnvironmentVariable=ENV_NVD_KEY"

# A key value pasted where a variable NAME belongs is refused before mvn runs.
: > "$STUB_ARGS_FILE"
run_dc green --nvd-key-var "0a1b2c3d-1111-2222-3333-444455556666"
assert_eq "VEN-DEPCHK-9 a key value in place of a name: exit 2" "2" "$DC_RC"
assert_has "VEN-DEPCHK-9 a key value in place of a name: message" "$DC_OUT" "NAME of an environment variable"
assert_eq "VEN-DEPCHK-9 a key value in place of a name: mvn never ran" "0" "$(wc -c < "$STUB_ARGS_FILE" | tr -d ' ')"
assert_lacks "VEN-DEPCHK-9 the refused value is not echoed back" "$DC_OUT" "0a1b2c3d"

# VEN-DEPCHK-11: the consumer's suppressions file is unchanged and no other suppressions file appeared.
assert_eq "VEN-DEPCHK-11 the suppressions file is untouched" "$SUPP_SUM_BEFORE" "$(cksum < "$PROJ/dependency-check-suppressions.xml")"
assert_eq "VEN-DEPCHK-11 no other suppressions file was created" "1" "$(find "$PROJ" -iname '*suppress*' | wc -l | tr -d ' ')"

# ======================= Report =======================
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: java-dependency-check is spliced with exactly two rules: cases (release-branch push, tag push; no merge_request_event) requiring JAVA_DEPENDENCY_CHECK, extends its defaults then the seeded project hook, absent without stack/java; the one command line lives in dependency-check.sh with the CVSS 7 gate; the parent manages the plugin inertly; the script yields GREEN/RED/no-verdict and never touches a suppressions file"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1

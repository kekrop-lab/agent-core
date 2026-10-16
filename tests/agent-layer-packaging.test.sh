#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# End-to-end oracle for the PRODUCER side of stack/java/agent-layer.md
# (agent-core Task #657, parent Issue #656): a real `mvn package`, against a
# REAL, throwaway fixture module that takes NO agent-core `<parent>` and
# resolves NO agent-core Maven artifact at all -- the whole point of #656's
# "Decision". Drives the REAL vendored files
# (stack/java/agent-layer-assembly.xml, stack/java/tooling/AgentLayerCheck.java)
# -- ACTUALLY STAMPED the way bootstrap.sh's own vendoring loop would stamp
# them (via vendor_files()/stamp_vendored_file() below, agent-core Task #657
# rework round 1), never the raw, never-stamped source copies -- through the
# REAL plugins (maven-enforcer-plugin, exec-maven-plugin, maven-assembly-plugin),
# never a hand-rolled simulation of what Maven would do -- the one property this
# file exists to prove (a broken layer genuinely fails `mvn package`, naming
# what is wrong with a clear message either way; a valid one genuinely
# produces the zip with the expected entries and classifier) has no honest
# oracle other than a real build.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) -- this repository's own table-driven test convention.
#
# NOT self-contained/offline, like its sibling tests/agent-layers-sync.test.sh
# -- `maven-enforcer-plugin`/`exec-maven-plugin`/`maven-assembly-plugin` are
# themselves Maven plugins that must be resolved before they can run; this
# uses the ambient local Maven repository (never a throwaway one of its own)
# since it installs nothing of its own into it, only resolves ordinary
# released plugin versions -- the same live-network posture
# tests/agent-layers-sync.test.sh already accepts, extended here for the
# identical reason.
#
# Needs on PATH, beyond every table-driven oracle in this directory's own
# bash/coreutils baseline: `mvn` and a JDK's `jar` (the actual subjects --
# AgentLayerCheck.java itself is run via `java <file>.java` source-launch,
# so no compiler is needed for IT specifically, but the fixture library
# module's own jar packaging and this file's own zip-content assertions
# need `jar`).
#
# Usage: bash tests/agent-layer-packaging.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else -- see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
ASSEMBLY_DESCRIPTOR="$REPO_ROOT/stack/java/agent-layer-assembly.xml"
CHECK_SCRIPT="$REPO_ROOT/stack/java/tooling/AgentLayerCheck.java"

[ -f "$ASSEMBLY_DESCRIPTOR" ] || { echo "ERROR: assembly descriptor not found at $ASSEMBLY_DESCRIPTOR" >&2; exit 1; }
[ -f "$CHECK_SCRIPT" ] || { echo "ERROR: AgentLayerCheck.java not found at $CHECK_SCRIPT" >&2; exit 1; }
command -v mvn >/dev/null 2>&1 || { echo "ERROR: mvn not found on PATH" >&2; exit 1; }
command -v jar >/dev/null 2>&1 || { echo "ERROR: jar not found on PATH (JDK tool)" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# ---------------------------------------------------------------------------
# fixture_pom <exec-descriptor-prefix-property> -- the ready-to-paste
# producer fragment stack/java/agent-layer.md documents, written verbatim
# (no <parent>, no agent-core coordinate anywhere): maven-enforcer-plugin
# checks both vendored paths exist at validate (before anything else runs),
# exec-maven-plugin runs AgentLayerCheck.java at prepare-package (before
# packaging), then maven-assembly-plugin attaches the zip at package, all
# three referencing the vendored files by the SAME
# ${maven.multiModuleProjectDirectory}-relative path a real consumer's own
# pom.xml would use.
# ---------------------------------------------------------------------------
write_fixture_pom() {
  FP_POM_PATH="$1"
  FP_GROUP="$2"
  FP_ARTIFACT="$3"
  cat > "$FP_POM_PATH" <<EOF
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>$FP_GROUP</groupId>
  <artifactId>$FP_ARTIFACT</artifactId>
  <version>1.0.0</version>
  <packaging>jar</packaging>

  <properties>
    <maven.compiler.source>11</maven.compiler.source>
    <maven.compiler.target>11</maven.compiler.target>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>

  <build>
    <plugins>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-enforcer-plugin</artifactId>
        <version>3.5.0</version>
        <executions>
          <execution>
            <id>agent-layer-vendored-files-exist</id>
            <phase>validate</phase>
            <goals><goal>enforce</goal></goals>
            <configuration>
              <rules>
                <requireFilesExist>
                  <files>
                    <file>\${maven.multiModuleProjectDirectory}/.claude/stack/java/agent-layer-assembly.xml</file>
                    <file>\${maven.multiModuleProjectDirectory}/.claude/stack/java/tooling/AgentLayerCheck.java</file>
                  </files>
                </requireFilesExist>
              </rules>
              <fail>true</fail>
            </configuration>
          </execution>
        </executions>
      </plugin>
      <plugin>
        <groupId>org.codehaus.mojo</groupId>
        <artifactId>exec-maven-plugin</artifactId>
        <version>3.5.0</version>
        <executions>
          <execution>
            <id>agent-layer-check</id>
            <phase>prepare-package</phase>
            <goals><goal>exec</goal></goals>
            <configuration>
              <executable>java</executable>
              <arguments>
                <argument>\${maven.multiModuleProjectDirectory}/.claude/stack/java/tooling/AgentLayerCheck.java</argument>
                <argument>\${project.basedir}/src/agent-layer</argument>
              </arguments>
            </configuration>
          </execution>
        </executions>
      </plugin>
      <plugin>
        <groupId>org.apache.maven.plugins</groupId>
        <artifactId>maven-assembly-plugin</artifactId>
        <version>3.7.1</version>
        <executions>
          <execution>
            <id>agent-layer-package</id>
            <phase>package</phase>
            <goals><goal>single</goal></goals>
            <configuration>
              <descriptors>
                <descriptor>\${maven.multiModuleProjectDirectory}/.claude/stack/java/agent-layer-assembly.xml</descriptor>
              </descriptors>
            </configuration>
          </execution>
        </executions>
      </plugin>
    </plugins>
  </build>
</project>
EOF
}

# ---------------------------------------------------------------------------
# Extract the REAL header_for() (Part A/B) and the REAL header-stamping
# block out of the REAL bootstrap.sh, by anchor line range -- the identical
# technique tests/bootstrap-header-for-extension-coverage.test.sh and
# tests/bootstrap-header-stamp-nul-safe.test.sh already use for the same
# functions, never a hand-copied lookalike. This lets vendor_files() below
# deliver the SAME bytes a real `bootstrap.sh` vendoring run would produce
# for agent-layer-assembly.xml and AgentLayerCheck.java -- proving those two
# files still parse/run once actually stamped (agent-core Task #657 rework
# round 1), rather than exercising the raw, never-stamped source copies.
# ---------------------------------------------------------------------------
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }

HEADER_TEXT_LINE_TEXT='HEADER_TEXT="VENDORED from agent-core@$TAG — do not edit here; open a task in agent-core"'
HEADER_TEXT_LINE_NO="$(grep -n -F -x "$HEADER_TEXT_LINE_TEXT" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEADER_TEXT_LINE_NO" ] || { echo "ERROR: could not locate the HEADER_TEXT assignment in $BOOTSTRAP_SH — has it been reshaped?" >&2; exit 1; }
HEADER_FOR_PART_A_FILE="$WORK_DIR/header-for-part-a.sh"
sed -n "${HEADER_TEXT_LINE_NO}p" "$BOOTSTRAP_SH" > "$HEADER_FOR_PART_A_FILE"

HEADER_FOR_START='header_for() {'
HEADER_FOR_START_LINE="$(grep -n -F -x "$HEADER_FOR_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEADER_FOR_START_LINE" ] || { echo "ERROR: could not locate header_for() in $BOOTSTRAP_SH — has it been reshaped?" >&2; exit 1; }
HEADER_FOR_END_LINE="$(awk -v start="$HEADER_FOR_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$HEADER_FOR_END_LINE" ] || { echo "ERROR: could not locate the end of header_for() in $BOOTSTRAP_SH — has it been reshaped?" >&2; exit 1; }
HEADER_FOR_PART_B_FILE="$WORK_DIR/header-for-part-b.sh"
sed -n "${HEADER_FOR_START_LINE},${HEADER_FOR_END_LINE}p" "$BOOTSTRAP_SH" > "$HEADER_FOR_PART_B_FILE"

STAMP_START_MARK='    if [ -z "$HEADER" ]; then'
STAMP_END_ANCHOR_MARK='    # Carry the source file'"'"'s executable bit across (the drift guard and the'
STAMP_START_LINE="$(grep -n -F -x "$STAMP_START_MARK" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
STAMP_END_ANCHOR_LINE="$(grep -n -F -x "$STAMP_END_ANCHOR_MARK" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$STAMP_START_LINE" ] && [ -n "$STAMP_END_ANCHOR_LINE" ] || { echo "ERROR: could not locate the header-stamping block in $BOOTSTRAP_SH — has it been reshaped?" >&2; exit 1; }
STAMP_END_LINE=$((STAMP_END_ANCHOR_LINE - 1))
STAMP_SNIPPET_FILE="$WORK_DIR/stamp-snippet.sh"
sed -n "${STAMP_START_LINE},${STAMP_END_LINE}p" "$BOOTSTRAP_SH" > "$STAMP_SNIPPET_FILE"

# stamp_vendored_file <src-path-arg> <raw-file> <dest-file> -- runs the REAL
# header_for() to get $HEADER for <src-path-arg>'s extension, then runs the
# REAL stamping block with SRC_PATH/RAW_TMP/HEADER/DEST_ABS set exactly the
# way bootstrap.sh's own sync loop sets them, writing the actual vendored
# bytes to <dest-file>.
stamp_vendored_file() {
  SVF_SRC_PATH_ARG="$1"
  SVF_RAW="$2"
  SVF_DEST="$3"
  SVF_HEADER="$(TAG="v9.9.9-test" bash -c '
    set -eu
    . "'"$HEADER_FOR_PART_A_FILE"'"
    . "'"$HEADER_FOR_PART_B_FILE"'"
    header_for "$1"
  ' _ "$SVF_SRC_PATH_ARG")"
  if [ -z "$SVF_HEADER" ]; then
    cat "$SVF_RAW" > "$SVF_DEST"
  else
    (
      SRC_PATH="$SVF_SRC_PATH_ARG"
      RAW_TMP="$SVF_RAW"
      HEADER="$SVF_HEADER"
      DEST_ABS="$SVF_DEST"
      # shellcheck disable=SC1090
      . "$STAMP_SNIPPET_FILE"
    )
  fi
}

vendor_files() {
  VF_ROOT="$1"
  mkdir -p "$VF_ROOT/.claude/stack/java/tooling"
  stamp_vendored_file "stack/java/agent-layer-assembly.xml" "$ASSEMBLY_DESCRIPTOR" "$VF_ROOT/.claude/stack/java/agent-layer-assembly.xml"
  stamp_vendored_file "stack/java/tooling/AgentLayerCheck.java" "$CHECK_SCRIPT" "$VF_ROOT/.claude/stack/java/tooling/AgentLayerCheck.java"
}

# The fixed-string log matcher is text_has (tests/lib/text-match.sh, sourced above):
# never `printf '%s' "$log" | grep -qF ...` under pipefail -- see that file's WHY.

# assert_exit <name> <expected-exit> <actual-exit>
assert_exit() {
  AE_NAME="$1"
  AE_EXPECTED="$2"
  AE_ACTUAL="$3"
  if [ "$AE_EXPECTED" -eq "$AE_ACTUAL" ]; then
    echo "  ok: $AE_NAME (exit $AE_ACTUAL)"
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$AE_NAME]: expected exit=$AE_EXPECTED, actual exit=$AE_ACTUAL"
  fi
}

# ===========================================================================
# Case 1: a minimal library module with NO agent-core <parent> and NO
# agent-core Maven coordinate anywhere builds and attaches the zip, using
# only the vendored files referenced by path.
# ===========================================================================

VALID_ROOT="$WORK_DIR/valid"
mkdir -p "$VALID_ROOT/src/agent-layer"
vendor_files "$VALID_ROOT"
write_fixture_pom "$VALID_ROOT/pom.xml" "com.example" "my-lib"
cat > "$VALID_ROOT/src/agent-layer/index.md" <<'EOF'
<!-- agent-core-min-version: v2.8.0 -->
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF
cat > "$VALID_ROOT/src/agent-layer/overview.md" <<'EOF'
Fixture content.
EOF

set +e
mvn -q -f "$VALID_ROOT/pom.xml" package
VALID_EXIT=$?
set -e
assert_exit "valid layer: mvn package succeeds with no agent-core <parent>" 0 "$VALID_EXIT"

if ! grep -q "<parent>" "$VALID_ROOT/pom.xml" && ! grep -q "agent-core" "$VALID_ROOT/pom.xml"; then
  echo "  ok: fixture pom.xml itself carries no <parent> and no agent-core coordinate"
else
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [fixture pom must carry no agent-core coupling]: it does"
fi

ZIP_PATH="$VALID_ROOT/target/my-lib-1.0.0-agent-layer.zip"
if [ -f "$ZIP_PATH" ]; then
  # `jar tf` on a native Windows JDK prints CRLF line endings even under
  # Git Bash; strip \r unconditionally -- a no-op on the Linux CI image this
  # job actually runs on, verified empirically while writing this test.
  ENTRIES="$(jar tf "$ZIP_PATH" | tr -d '\r' | sort)"
  EXPECTED_ENTRIES="$(printf 'index.md\noverview.md\n')"
  if [ "$ENTRIES" = "$EXPECTED_ENTRIES" ]; then
    echo "  ok: zip has classifier agent-layer and exactly the expected entries at its own root"
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [zip entries]: expected exactly [index.md, overview.md] at the zip root, got: $ENTRIES"
  fi
else
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [zip attached]: $ZIP_PATH does not exist after a successful build"
fi

# ===========================================================================
# Case 2: a broken layer (a file the role table names is not actually
# present) fails `mvn package` -- the AgentLayerCheck step runs BEFORE
# packaging, so the build never reaches the assembly step at all.
# ===========================================================================

BROKEN_ROOT="$WORK_DIR/broken"
mkdir -p "$BROKEN_ROOT/src/agent-layer"
vendor_files "$BROKEN_ROOT"
write_fixture_pom "$BROKEN_ROOT/pom.xml" "com.example" "my-lib"
cat > "$BROKEN_ROOT/src/agent-layer/index.md" <<'EOF'
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF
# overview.md deliberately NOT created.

set +e
BROKEN_LOG="$(mvn -q -f "$BROKEN_ROOT/pom.xml" package 2>&1)"
BROKEN_EXIT=$?
set -e
assert_exit "broken layer: mvn package fails" 1 "$BROKEN_EXIT"

if text_has "$BROKEN_LOG" "names file(s) not present under"; then
  echo "  ok: the failure names exactly what is wrong (missing overview.md), before packaging ever ran"
else
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [broken layer error message]: expected AgentLayerCheck's own error in the build log, got:
$BROKEN_LOG"
fi

if [ ! -f "$BROKEN_ROOT/target/my-lib-1.0.0-agent-layer.zip" ]; then
  echo "  ok: no zip was attached for the broken layer"
else
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [broken layer]: a zip was attached despite the check failing"
fi

# ===========================================================================
# Case 3: the documented .mvn/ requirement, measured directly -- a
# multi-module reactor with NO .mvn/ at its true root, built by pointing
# straight at the module's own pom.xml (the shape a CI job commonly uses,
# `-f <module>/pom.xml`, or `cd <module> && mvn`), resolves
# ${maven.multiModuleProjectDirectory} to the MODULE's own directory instead
# of the true root -- so maven-enforcer-plugin's requireFilesExist rule, run
# at validate (the earliest phase), fails the build with its own clear,
# actionable message before exec-maven-plugin ever gets a chance to
# mis-launch AgentLayerCheck.java as a class name (the reviewer-round-1 fix:
# the failure used to be an opaque ClassNotFoundException naming neither
# "agent-layer" nor ".mvn/" anywhere -- this case asserts the MESSAGE, not
# only the exit code, so a regression back to that opaque failure is
# actually caught). Adding an EMPTY .mvn/ directory at the true root, with
# nothing else changed, fixes it.
# ===========================================================================

MULTI_ROOT="$WORK_DIR/multi"
mkdir -p "$MULTI_ROOT/lib/src/agent-layer"
vendor_files "$MULTI_ROOT"
cat > "$MULTI_ROOT/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.example</groupId>
  <artifactId>root</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <modules><module>lib</module></modules>
</project>
EOF
write_fixture_pom "$MULTI_ROOT/lib/pom.xml.tmp" "com.example" "my-lib"
{
  head -n 3 "$MULTI_ROOT/lib/pom.xml.tmp"
  cat <<'PARENT'
  <parent>
    <groupId>com.example</groupId>
    <artifactId>root</artifactId>
    <version>1.0.0</version>
  </parent>
PARENT
  tail -n +4 "$MULTI_ROOT/lib/pom.xml.tmp"
} > "$MULTI_ROOT/lib/pom.xml"
rm -f "$MULTI_ROOT/lib/pom.xml.tmp"
cat > "$MULTI_ROOT/lib/src/agent-layer/index.md" <<'EOF'
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF
cat > "$MULTI_ROOT/lib/src/agent-layer/overview.md" <<'EOF'
Fixture content.
EOF

set +e
NO_MVN_DIR_LOG="$(mvn -q -f "$MULTI_ROOT/lib/pom.xml" package 2>&1)"
NO_MVN_DIR_EXIT=$?
set -e
assert_exit "multi-module, no .mvn/, built via -f lib/pom.xml: fails" 1 "$NO_MVN_DIR_EXIT"

if text_has "$NO_MVN_DIR_LOG" "Some required files are missing" \
  && text_has "$NO_MVN_DIR_LOG" "agent-layer-assembly.xml" \
  && text_has "$NO_MVN_DIR_LOG" "AgentLayerCheck.java"; then
  echo "  ok: the failure is maven-enforcer-plugin's own clear message, naming both missing vendored paths"
else
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [no .mvn/ error message]: expected maven-enforcer-plugin's 'Some required files are missing' message naming both vendored paths, got:
$NO_MVN_DIR_LOG"
fi

if text_has "$NO_MVN_DIR_LOG" "ClassNotFoundException"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [no .mvn/ error message]: the opaque ClassNotFoundException the enforcer rule exists to prevent is still present in the log:
$NO_MVN_DIR_LOG"
else
  echo "  ok: no opaque ClassNotFoundException reached the log -- the enforcer rule fails first"
fi

mkdir -p "$MULTI_ROOT/.mvn"
set +e
mvn -q -f "$MULTI_ROOT/lib/pom.xml" package
WITH_MVN_DIR_EXIT=$?
set -e
assert_exit "multi-module, WITH an empty .mvn/ at the true root: same command now succeeds" 0 "$WITH_MVN_DIR_EXIT"

# ===========================================================================
# Verdict
# ===========================================================================

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: agent-layer producer packaging works end to end with no agent-core <parent>, against ACTUALLY-STAMPED vendored files (real mvn package: a valid layer builds and attaches the classifier-agent-layer zip with exactly its expected entries; a broken layer fails before packaging, naming what is wrong; and the documented .mvn/ requirement for a module-relative build is reproduced -- maven-enforcer-plugin's own clear 'Some required files are missing' message, never the opaque ClassNotFoundException it replaces -- and fixed by adding an empty .mvn/ at the true root)"

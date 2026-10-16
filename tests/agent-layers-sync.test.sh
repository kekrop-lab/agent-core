#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for stack/java/tooling/agent-layers-sync.sh (agent-core
# Task #652, parent Issue #650, Half 2). Drives the REAL script end-to-end
# against a REAL, throwaway local Maven repository and REAL `pom.xml`
# fixtures — never a hand-rolled reimplementation of Maven's own dependency
# resolution, since the one property this script exists to prove
# ("the version THIS BUILD resolves, dependency management/BOM/parent/
# properties included, never a text grep of pom.xml") can only be proven by
# actually asking a real Maven, not by simulating what it would say.
#
# Deliberately at the repository ROOT, outside every vendored layer
# (core/, tooling/, stack/*) — this repository's own table-driven test
# convention (tests/mcp-gitlab-*.test.sh, instructions-drift.test.sh, ...):
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow.
#
# NOT self-contained/offline, unlike most of this directory's other table-
# driven oracles — stated plainly rather than presented as something it is
# not: `mvn dependency:list`/`dependency:copy` are
# themselves Maven PLUGINS that must be resolved before they can run, and a
# throwaway local repository (this file's own $M2REPO, isolated per run so a
# local developer's real ~/.m2/repository is never touched) starts out
# holding none of them — the first run genuinely needs live connectivity to
# Maven Central. This is the same live-network posture this repository
# already accepts for publish-maven-parent/contract-check in its own
# .gitlab-ci.yml, extended here to a THIRD job for the identical reason: the
# property under test (real Maven dependency resolution) has no honest
# offline substitute. The fixture library itself (com.example:my-lib, a
# throwaway groupId that does not exist on Central) is always resolved from
# $M2REPO alone, never fetched remotely — only the tooling plugins that
# operate on it need the network.
#
# Needs on PATH, beyond every table-driven oracle in this directory's own
# `bash`/coreutils baseline: `mvn` (the actual subject), `jar` (a JDK
# tool — this stack layer already assumes a JDK, stack/java/README.md,
# "Prerequisites"; used here ONLY to build this file's own throwaway zip/jar
# fixtures, exactly the way the real agent-layers-sync.sh itself uses `jar
# xf` rather than `unzip` to extract one, per that script's own header), and
# `java` at JDK 11+ (agent-core Task #658 — the real script now delegates
# every layer's own structural/marker validation to AgentLayerCheck.java,
# run via this file's own STAMPED copy, see "Stamping" below).
#
# Usage: bash tests/agent-layers-sync.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-STK-3 - agent-layers-sync.sh syncs third-party agent-layer zips into .claude/stack/<artifactId>/
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SYNC_SCRIPT="$REPO_ROOT/stack/java/tooling/agent-layers-sync.sh"
CHECK_SCRIPT="$REPO_ROOT/stack/java/tooling/AgentLayerCheck.java"
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"

[ -f "$SYNC_SCRIPT" ] || { echo "ERROR: sync script not found at $SYNC_SCRIPT" >&2; exit 1; }
[ -f "$CHECK_SCRIPT" ] || { echo "ERROR: AgentLayerCheck.java not found at $CHECK_SCRIPT" >&2; exit 1; }
[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v mvn >/dev/null 2>&1 || { echo "ERROR: mvn not found on PATH" >&2; exit 1; }
command -v jar >/dev/null 2>&1 || { echo "ERROR: jar not found on PATH (JDK tool -- see this file's own header)" >&2; exit 1; }
command -v java >/dev/null 2>&1 || { echo "ERROR: java not found on PATH (JDK 11+ required -- see this file's own header)" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

M2REPO="$WORK_DIR/m2repo"
mkdir -p "$M2REPO"
# Optional plugin cache (agent-core Task #859). The isolated $M2REPO starts
# empty every run, so the first real `mvn dependency:list` downloads the
# dependency/resolver plugin stack from Maven Central (measured: the single
# slowest call of the run). When AGENT_LAYERS_SYNC_TEST_M2_SEED names a
# directory, its content is copied into $M2REPO first, and -- only after a
# fully green run -- the Central-sourced part of $M2REPO is written back to
# it (CI persists that directory via `cache:`). Unset or empty/absent
# directory = a COLD run, which must pass identically (it is the default).
# Staleness cannot make a case pass: the seed holds only immutable released
# Central artifacts, every fixture (all under com/example) is pruned from the
# seed on the way in and excluded on the way out and is written fresh each
# run, and failed-download markers are never saved.
M2_SEED="${AGENT_LAYERS_SYNC_TEST_M2_SEED:-}"
if [ -n "$M2_SEED" ] && [ -d "$M2_SEED" ]; then
  cp -R "$M2_SEED/." "$M2REPO/"
  rm -rf "$M2REPO/com/example"
fi
# settings.xml's own <localRepository> value is read as plain FILE CONTENT by
# a native mvn/java process, never as a command-line argument -- so, unlike
# every path this file passes as a CLI argument (Git Bash/MSYS mangles those
# automatically at the process-exec boundary), a POSIX-shaped path written
# here verbatim resolves wrong on a Windows/Git-Bash dev machine (silently
# installing into some OTHER, unrelated directory instead of $M2REPO,
# confirmed empirically while writing this file). `cygpath -m`, when present
# (Git Bash only; absent and unnecessary on the Linux CI image this job
# actually runs on), converts to the equivalent native path.
M2REPO_FOR_SETTINGS="$M2REPO"
command -v cygpath >/dev/null 2>&1 && M2REPO_FOR_SETTINGS="$(cygpath -m "$M2REPO")"
SETTINGS_XML="$WORK_DIR/settings.xml"
cat > "$SETTINGS_XML" <<EOF
<settings xmlns="http://maven.apache.org/SETTINGS/1.0.0">
  <localRepository>$M2REPO_FOR_SETTINGS</localRepository>
</settings>
EOF

# ---------------------------------------------------------------------------
# Stamping (agent-core Task #658) -- the real sync script now runs
# AgentLayerCheck.java at a vendored path, and bootstrap.sh stamps a `//
# VENDORED ...` header onto every vendored `.java` file. Exercise a STAMPED
# copy of it, the way a real consumer's own `.claude/stack/java/tooling/
# AgentLayerCheck.java` would actually read, never the raw source file --
# the identical technique tests/agent-layer-packaging.test.sh already uses,
# extracting the REAL header_for() and header-stamping block out of the REAL
# bootstrap.sh by anchor line range, never a hand-copied lookalike.
# ---------------------------------------------------------------------------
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

STAMPED_CHECK="$WORK_DIR/AgentLayerCheck.java"
STAMPED_HEADER="$(TAG="v9.9.9-test" bash -c '
  set -eu
  . "'"$HEADER_FOR_PART_A_FILE"'"
  . "'"$HEADER_FOR_PART_B_FILE"'"
  header_for "$1"
' _ "stack/java/tooling/AgentLayerCheck.java")"
(
  SRC_PATH="stack/java/tooling/AgentLayerCheck.java"
  RAW_TMP="$CHECK_SCRIPT"
  HEADER="$STAMPED_HEADER"
  DEST_ABS="$STAMPED_CHECK"
  # shellcheck disable=SC1090
  . "$STAMP_SNIPPET_FILE"
)
[ -f "$STAMPED_CHECK" ] || { echo "ERROR: stamping AgentLayerCheck.java produced no file at $STAMPED_CHECK" >&2; exit 1; }

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  if [ "$3" = "$2" ]; then return 0; fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]:
  expected [$2]
  got      [$3]"
}

# assert_contains <label> <haystack> <needle>
assert_contains() {
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    | /')"
}

# ---------------------------------------------------------------------------
# Fixture helpers
# ---------------------------------------------------------------------------

# m2_install <file> <groupId> <artifactId> <version> <ext> <classifier|""> <genPom yes|no>
# Writes a throwaway artifact straight into $M2REPO in the exact on-disk
# layout `maven-install-plugin:install-file` produces (artifact file,
# optional generated pom, `_remote.repositories` marking each file as
# locally installed) -- verified byte-for-byte on shape against a real
# install-file run (agent-core Task #859). Why not call install-file: each
# call launches a whole Maven JVM (~1.5 s warm, a plugin download on the
# first), and this file builds ~30 fixtures -- ~45 s of the job's ~150 s was
# fixture plumbing, not the property under test. Only the FIXTURES are
# written directly; every call that exercises the subject (the sync script's
# own `mvn dependency:list`/`dependency:copy`) still runs a REAL Maven.
m2_install() {
  local file="$1" g="$2" a="$3" v="$4" ext="$5" cls="$6" genpom="$7" dir base
  dir="$M2REPO/${g//.//}/$a/$v"
  base="$a-$v"
  mkdir -p "$dir"
  if [ -n "$cls" ]; then
    cp "$file" "$dir/$base-$cls.$ext"
    printf '%s\n' "$base-$cls.$ext>=" >> "$dir/_remote.repositories"
  else
    cp "$file" "$dir/$base.$ext"
    printf '%s\n' "$base.$ext>=" >> "$dir/_remote.repositories"
  fi
  if [ "$genpom" = yes ]; then
    cat > "$dir/$base.pom" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<project xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 https://maven.apache.org/xsd/maven-4.0.0.xsd" xmlns="http://maven.apache.org/POM/4.0.0"
    xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <modelVersion>4.0.0</modelVersion>
  <groupId>$g</groupId>
  <artifactId>$a</artifactId>
  <version>$v</version>
  <description>POM was created from install:install-file</description>
</project>
EOF
    printf '%s\n' "$base.pom>=" >> "$dir/_remote.repositories"
  fi
}

# install_lib_jar <groupId> <artifactId> <version>
# Installs a throwaway, content-free jar+generated-pom for <g:a:v> into
# $M2REPO — the ordinary (non-agent-layer) artifact a consumer's pom.xml
# depends on.
install_lib_jar() {
  local g="$1" a="$2" v="$3" src jarfile
  src="$(mktemp -d)"
  printf 'throwaway jar content for %s:%s:%s\n' "$g" "$a" "$v" > "$src/marker.txt"
  jarfile="$(mktemp -u).jar"
  ( cd "$src" && jar cf "$jarfile" . )
  m2_install "$jarfile" "$g" "$a" "$v" jar "" yes
  rm -rf "$src" "$jarfile"
}

# install_agent_layer_zip <groupId> <artifactId> <version> <indexContent>
#                         [<extraFileName> <extraFileContent>]
# Installs a throwaway agent-layer zip (index.md holding <indexContent>) for
# <g:a:v> into $M2REPO, classifier `agent-layer`, type `zip` -- the Format
# Contract agent-core Issue #650 defines. The optional <extraFileName>/
# <extraFileContent> pair (agent-core Task #658) writes a SECOND file into
# the same zip -- needed the moment <indexContent> embeds a real role table
# (every AgentLayerCheck.java full-mode case below does, now that the sync
# script enforces file-completeness too): the table's own named file must
# actually be present, or the WHOLE layer is a named hard error, never just
# the marker.
install_agent_layer_zip() {
  local g="$1" a="$2" v="$3" content="$4" extra_name="${5:-}" extra_content="${6:-}" src zipfile
  src="$(mktemp -d)"
  printf '%s\n' "$content" > "$src/index.md"
  if [ -n "$extra_name" ]; then
    printf '%s\n' "$extra_content" > "$src/$extra_name"
  fi
  zipfile="$(mktemp -u).zip"
  ( cd "$src" && jar cf "$zipfile" . )
  m2_install "$zipfile" "$g" "$a" "$v" zip agent-layer no
  rm -rf "$src" "$zipfile"
}

# write_consumer_pom <dir> <managedVersion>
# A pom.xml where com.example:my-lib's version lives ONLY inside
# <dependencyManagement> -- the <dependencies> entry itself carries no
# <version> tag at all, so a naive text scan of ITS OWN block would find
# nothing. This is the fixture that makes "resolved through dependency
# management, never a text grep of pom.xml" a real, falsifiable assertion.
write_consumer_pom() {
  local dir="$1" version="$2"
  cat > "$dir/pom.xml" <<EOF
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.consumer</groupId>
  <artifactId>consumer</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>my-lib</artifactId>
        <version>$version</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>my-lib</artifactId>
    </dependency>
  </dependencies>
</project>
EOF
}

# write_manifest <dir> <agentLayersValue> <layersValue> [tag]
# <tag>, when given (e.g. "v2.9.0"), is written as this fixture manifest's
# own '# tag:' line -- the agent-core-min-version marker cases below (agent-
# core Task #653) need one; every pre-existing case omits the 4th argument
# and gets exactly the same manifest shape as before this Task.
write_manifest() {
  local dir="$1" agent_layers="$2" layers="$3" tag="${4:-}"
  mkdir -p "$dir/.claude"
  {
    echo "# instructions.yml -- agent-layers-sync.test.sh fixture manifest"
    if [ -n "$tag" ]; then
      echo "# tag: $tag"
    fi
    echo "# layers: $layers"
    if [ -n "$agent_layers" ]; then
      echo "# agent-layers: $agent_layers"
    fi
  } > "$dir/.claude/instructions.yml"
}

# write_single_dep_consumer_pom <dir> <artifactId> <version>
# Like write_consumer_pom, but parameterized over the artifactId -- reused
# by the agent-core-min-version marker cases below (agent-core Task #653),
# each of which needs its OWN artifactId so one case's marker requirement
# can never leak into another via a shared dependency-management version.
# Same dependency-management-only shape as write_consumer_pom (the
# <dependencies> entry itself carries no <version> tag).
write_single_dep_consumer_pom() {
  local dir="$1" artifact="$2" version="$3"
  cat > "$dir/pom.xml" <<EOF
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.consumer</groupId>
  <artifactId>consumer</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>$artifact</artifactId>
        <version>$version</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>$artifact</artifactId>
    </dependency>
  </dependencies>
</project>
EOF
}

# run_sync <consumerDir> [extra args...]
# Sets RUN_RC and RUN_OUT.
run_sync() {
  local dir="$1"; shift
  RUN_RC=0
  RUN_OUT="$(bash "$SYNC_SCRIPT" \
    --manifest "$dir/.claude/instructions.yml" \
    --pom "$dir/pom.xml" \
    --target-root "$dir/.claude/stack" \
    --settings "$SETTINGS_XML" \
    --agent-layer-check "$STAMPED_CHECK" \
    "$@" 2>&1)" || RUN_RC=$?
}

# run_sync_from_dir <consumerDir> [extra args...]
# Like run_sync, but changes the shell's own cwd to <consumerDir> FIRST and
# passes --pom/--manifest/--target-root as paths RELATIVE to it -- the
# realistic shape a consumer's own CI job actually runs in (repository root
# as cwd), and the only shape in which Maven's own .mvn/maven.config
# discovery (a directory walk the launcher performs from ITS OWN cwd, never
# from -f's target) can apply at all. Needed for the -q/.mvn/maven.config
# and -Dstyle.color=always cases below; every earlier case's own fixture
# never depends on cwd, so run_sync (which never cd's) was fine for them.
# Sets RUN_RC and RUN_OUT, same as run_sync.
run_sync_from_dir() {
  local dir="$1"; shift
  RUN_RC=0
  RUN_OUT="$(
    cd "$dir" && bash "$SYNC_SCRIPT" \
      --manifest .claude/instructions.yml \
      --pom pom.xml \
      --target-root .claude/stack \
      --settings "$SETTINGS_XML" \
      --agent-layer-check "$STAMPED_CHECK" \
      "$@" 2>&1
  )" || RUN_RC=$?
}

# FIXTURE_ROLE_TABLE — a minimal, genuinely valid `stack/<name>/index.md`
# role table shape (agent-core Task #658): the real sync script now runs
# AgentLayerCheck.java's FULL structural check (not just its marker check),
# so every index.md fixture below that is meant to sync SUCCESSFULLY needs a
# role table naming at least one file, and that file must actually be
# present in the same zip -- `install_agent_layer_zip`'s own optional
# <extraFileName>/<extraFileContent> pair supplies it. Reused verbatim by
# every case that has no reason to test the table's own shape (that is
# tests/agent-layer-check.test.sh's job); cases 14-25/26 below build their
# own table variants where the table's OWN shape is what is under test.
FIXTURE_ROLE_TABLE=$'\n\n| role | file | when |\n|---|---|---|\n| coder | info.md | always |'
FIXTURE_ROLE_TABLE_FILE="info.md"
FIXTURE_ROLE_TABLE_FILE_CONTENT="fixture companion file"

# =====================================================================
# Case 1: absent/empty list = no-op — three shapes, none of them may write
# anything under .claude/stack/.
# =====================================================================
CASE1_NO_MANIFEST="$WORK_DIR/case1-no-manifest"
mkdir -p "$CASE1_NO_MANIFEST"
write_consumer_pom "$CASE1_NO_MANIFEST" "1.0.0"
run_sync "$CASE1_NO_MANIFEST"
assert_eq "case1a: exit code (manifest file absent entirely)" "0" "$RUN_RC"
assert_contains "case1a: no-op message" "$RUN_OUT" "nothing to sync"
assert_eq "case1a: no .claude/stack/ created" "absent" "$([ -d "$CASE1_NO_MANIFEST/.claude/stack" ] && echo present || echo absent)"

CASE1_NO_LINE="$WORK_DIR/case1-no-line"
mkdir -p "$CASE1_NO_LINE"
write_consumer_pom "$CASE1_NO_LINE" "1.0.0"
write_manifest "$CASE1_NO_LINE" "" "core,tooling,stack/java"
run_sync "$CASE1_NO_LINE"
assert_eq "case1b: exit code (no agent-layers: line at all)" "0" "$RUN_RC"
assert_contains "case1b: no-op message" "$RUN_OUT" "nothing to sync"
assert_eq "case1b: no .claude/stack/ created" "absent" "$([ -d "$CASE1_NO_LINE/.claude/stack" ] && echo present || echo absent)"

CASE1_EMPTY_LINE="$WORK_DIR/case1-empty-line"
mkdir -p "$CASE1_EMPTY_LINE/.claude"
write_consumer_pom "$CASE1_EMPTY_LINE" "1.0.0"
{
  echo "# instructions.yml -- agent-layers-sync.test.sh fixture manifest"
  echo "# layers: core,tooling,stack/java"
  echo "# agent-layers:   "
} > "$CASE1_EMPTY_LINE/.claude/instructions.yml"
run_sync "$CASE1_EMPTY_LINE"
assert_eq "case1c: exit code (agent-layers: line present but blank)" "0" "$RUN_RC"
assert_contains "case1c: no-op message" "$RUN_OUT" "nothing to sync"

# =====================================================================
# Case 2: version resolved through dependency management, never a text
# grep of pom.xml — see write_consumer_pom()'s own comment for the fixture
# shape this actually tests.
# =====================================================================
MY_LIB_INDEX_CONTENT="my-lib agent-layer v1$FIXTURE_ROLE_TABLE"
install_lib_jar com.example my-lib 1.0.0
install_agent_layer_zip com.example my-lib 1.0.0 "$MY_LIB_INDEX_CONTENT" "$FIXTURE_ROLE_TABLE_FILE" "$FIXTURE_ROLE_TABLE_FILE_CONTENT"

CASE2_DIR="$WORK_DIR/case2-dependency-management"
mkdir -p "$CASE2_DIR"
write_consumer_pom "$CASE2_DIR" "1.0.0"
write_manifest "$CASE2_DIR" "com.example:my-lib" "core,tooling,stack/java"
run_sync "$CASE2_DIR"
assert_eq "case2: exit code" "0" "$RUN_RC"
assert_contains "case2: resolved version named in output" "$RUN_OUT" "com.example:my-lib:1.0.0"
assert_eq "case2: index.md content matches the version-1.0.0 zip" "$MY_LIB_INDEX_CONTENT" "$(cat "$CASE2_DIR/.claude/stack/my-lib/index.md" 2>/dev/null || echo MISSING)"

# =====================================================================
# Case 3: stale file removed on version change — v1's own file
# (v1-only.md) must NOT survive a bump to v2, and v2's own new file
# (v2-only.md) must appear. Same pom.xml SHAPE as case 2 (managed
# version only), just a different managed value -- proving the resolver
# is re-consulted on every run, never cached against the old text.
# =====================================================================
# Each version's own role table names ITS OWN extra file (v1-only.md /
# v2-only.md respectively) -- already present in the same zip, so no THIRD
# companion file is needed to satisfy AgentLayerCheck.java's full-mode
# completeness check (agent-core Task #658).
V1_TABLE=$'\n\n| role | file | when |\n|---|---|---|\n| coder | v1-only.md | always |'
V2_TABLE=$'\n\n| role | file | when |\n|---|---|---|\n| coder | v2-only.md | always |'

V1_SRC="$WORK_DIR/case3-v1-src"
mkdir -p "$V1_SRC"
printf '%s\n' "v1 index$V1_TABLE" > "$V1_SRC/index.md"
printf 'only in v1\n' > "$V1_SRC/v1-only.md"
V1_ZIP="$WORK_DIR/case3-v1.zip"
( cd "$V1_SRC" && jar cf "$V1_ZIP" . )
m2_install "$V1_ZIP" com.example stale-lib 1.0.0 zip agent-layer no
install_lib_jar com.example stale-lib 1.0.0

V2_SRC="$WORK_DIR/case3-v2-src"
mkdir -p "$V2_SRC"
printf '%s\n' "v2 index$V2_TABLE" > "$V2_SRC/index.md"
printf 'only in v2\n' > "$V2_SRC/v2-only.md"
V2_ZIP="$WORK_DIR/case3-v2.zip"
( cd "$V2_SRC" && jar cf "$V2_ZIP" . )
m2_install "$V2_ZIP" com.example stale-lib 2.0.0 zip agent-layer no
install_lib_jar com.example stale-lib 2.0.0

CASE3_DIR="$WORK_DIR/case3-stale-removal"
mkdir -p "$CASE3_DIR"
cat > "$CASE3_DIR/pom.xml" <<EOF
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.consumer</groupId>
  <artifactId>consumer</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>stale-lib</artifactId>
        <version>1.0.0</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>stale-lib</artifactId>
    </dependency>
  </dependencies>
</project>
EOF
write_manifest "$CASE3_DIR" "com.example:stale-lib" "core,tooling,stack/java"
run_sync "$CASE3_DIR"
assert_eq "case3a: exit code (initial sync at 1.0.0)" "0" "$RUN_RC"
assert_eq "case3a: v1-only.md present" "yes" "$([ -f "$CASE3_DIR/.claude/stack/stale-lib/v1-only.md" ] && echo yes || echo no)"

sed -i 's/<version>1.0.0<\/version>/<version>2.0.0<\/version>/' "$CASE3_DIR/pom.xml"
run_sync "$CASE3_DIR"
assert_eq "case3b: exit code (re-sync after bump to 2.0.0)" "0" "$RUN_RC"
assert_contains "case3b: resolved version named in output" "$RUN_OUT" "com.example:stale-lib:2.0.0"
assert_eq "case3b: v1-only.md removed (stale)" "no" "$([ -f "$CASE3_DIR/.claude/stack/stale-lib/v1-only.md" ] && echo yes || echo no)"
assert_eq "case3b: v2-only.md present (new)" "yes" "$([ -f "$CASE3_DIR/.claude/stack/stale-lib/v2-only.md" ] && echo yes || echo no)"
assert_eq "case3b: index.md content updated to v2" "v2 index$V2_TABLE" "$(cat "$CASE3_DIR/.claude/stack/stale-lib/index.md" 2>/dev/null || echo MISSING)"

# =====================================================================
# Case 4: missing zip = named hard error -- and independence: a second,
# healthy artifact in the SAME run still syncs.
# =====================================================================
install_lib_jar com.example no-agent-layer-lib 1.0.0
# Deliberately no install_agent_layer_zip call for it -- no agent-layer zip
# is ever published for this one.

CASE4_DIR="$WORK_DIR/case4-missing-zip"
mkdir -p "$CASE4_DIR"
cat > "$CASE4_DIR/pom.xml" <<EOF
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.consumer</groupId>
  <artifactId>consumer</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>my-lib</artifactId>
        <version>1.0.0</version>
      </dependency>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>no-agent-layer-lib</artifactId>
        <version>1.0.0</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>my-lib</artifactId>
    </dependency>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>no-agent-layer-lib</artifactId>
    </dependency>
  </dependencies>
</project>
EOF
write_manifest "$CASE4_DIR" "com.example:my-lib,com.example:no-agent-layer-lib" "core,tooling,stack/java"
run_sync "$CASE4_DIR"
assert_eq "case4: exit code (one artifact has no agent-layer zip)" "1" "$RUN_RC"
assert_contains "case4: named hard error" "$RUN_OUT" "com.example:no-agent-layer-lib"
assert_contains "case4: healthy sibling still synced" "$RUN_OUT" "Synced com.example:my-lib:1.0.0"
assert_eq "case4: healthy sibling's content actually landed" "$MY_LIB_INDEX_CONTENT" "$(cat "$CASE4_DIR/.claude/stack/my-lib/index.md" 2>/dev/null || echo MISSING)"

# =====================================================================
# Case 5: name collision with an agent-core stack/<name> layer refused —
# BEFORE any Maven resolution is even attempted (the collision is never
# declared as an ordinary <dependency> at all, proving the refusal is a
# pure preflight, never something that only fires after a failed resolve).
# =====================================================================
CASE5_DIR="$WORK_DIR/case5-name-collision"
mkdir -p "$CASE5_DIR"
write_consumer_pom "$CASE5_DIR" "1.0.0"
write_manifest "$CASE5_DIR" "com.example:java" "core,tooling,stack/java"
run_sync "$CASE5_DIR"
assert_eq "case5: exit code (artifactId 'java' collides with stack/java)" "1" "$RUN_RC"
assert_contains "case5: collision named" "$RUN_OUT" "collides with this project's own agent-core stack/java layer"
assert_eq "case5: nothing written under .claude/stack/" "absent" "$([ -d "$CASE5_DIR/.claude/stack" ] && echo present || echo absent)"

# =====================================================================
# Case 6: --check red on drift, green when in step.
# =====================================================================
CASE6_DIR="$WORK_DIR/case6-check-mode"
mkdir -p "$CASE6_DIR"
write_consumer_pom "$CASE6_DIR" "1.0.0"
write_manifest "$CASE6_DIR" "com.example:my-lib" "core,tooling,stack/java"
run_sync "$CASE6_DIR"
assert_eq "case6a: exit code (real sync before checking)" "0" "$RUN_RC"

run_sync "$CASE6_DIR" --check
assert_eq "case6b: exit code (--check, freshly in sync)" "0" "$RUN_RC"
assert_contains "case6b: green message" "$RUN_OUT" "OK: every agent-layer artifact"
assert_eq "case6b: --check wrote nothing (content still the synced original)" "$MY_LIB_INDEX_CONTENT" "$(cat "$CASE6_DIR/.claude/stack/my-lib/index.md" 2>/dev/null || echo MISSING)"

printf 'hand-edited, never synced\n' > "$CASE6_DIR/.claude/stack/my-lib/index.md"
run_sync "$CASE6_DIR" --check
assert_eq "case6c: exit code (--check, hand-edited drift present)" "1" "$RUN_RC"
assert_contains "case6c: DRIFT reported" "$RUN_OUT" "DRIFT: com.example:my-lib:1.0.0"
assert_contains "case6c: differing path named" "$RUN_OUT" "index.md"
assert_eq "case6c: --check left the hand edit untouched (never writes)" "hand-edited, never synced" "$(cat "$CASE6_DIR/.claude/stack/my-lib/index.md")"

# =====================================================================
# Case 7: a REAL multi-module reactor (root <packaging>pom</packaging> with
# <modules>) where the listed artifact is declared in a NON-LAST module
# (moduleA, first of three) — the exact shape that silently produced a
# false "not a dependency of the build" error before this file's own fix:
# `dependency:list` runs once per reactor module and, with a fixed
# -DoutputFile, only the LAST module's own (empty) answer would have
# survived. Reuses com.example:my-lib:1.0.0, already installed for case 2.
# =====================================================================
CASE7_DIR="$WORK_DIR/case7-reactor-non-last-module"
mkdir -p "$CASE7_DIR/moduleA" "$CASE7_DIR/moduleB" "$CASE7_DIR/moduleC"
cat > "$CASE7_DIR/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.reactor7</groupId>
  <artifactId>reactor7-root</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <modules>
    <module>moduleA</module>
    <module>moduleB</module>
    <module>moduleC</module>
  </modules>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>my-lib</artifactId>
        <version>1.0.0</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
</project>
EOF
cat > "$CASE7_DIR/moduleA/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactor7</groupId>
    <artifactId>reactor7-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>moduleA</artifactId>
  <packaging>pom</packaging>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>my-lib</artifactId>
    </dependency>
  </dependencies>
</project>
EOF
for m in moduleB moduleC; do
  cat > "$CASE7_DIR/$m/pom.xml" <<EOF
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactor7</groupId>
    <artifactId>reactor7-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>$m</artifactId>
  <packaging>pom</packaging>
</project>
EOF
done
write_manifest "$CASE7_DIR" "com.example:my-lib" "core,tooling,stack/java"
run_sync "$CASE7_DIR"
assert_eq "case7: exit code (dependency declared only in the FIRST of three modules)" "0" "$RUN_RC"
assert_contains "case7: resolved version named in output" "$RUN_OUT" "com.example:my-lib:1.0.0"
assert_eq "case7: content actually landed" "$MY_LIB_INDEX_CONTENT" "$(cat "$CASE7_DIR/.claude/stack/my-lib/index.md" 2>/dev/null || echo MISSING)"
assert_eq "case7: no leftover per-module output file anywhere under the reactor" "0" "$(find "$CASE7_DIR" -name '.agent-layers-dependency-list.tmp' | wc -l | tr -d '[:space:]')"

# =====================================================================
# Case 8: a multi-module reactor where TWO modules resolve DIFFERENT
# versions of the SAME listed artifact — a hard error naming both
# versions and both modules, never a silent pick. Needs a second real
# version, my-lib:2.0.0, installed here (case 2's own install only covers
# 1.0.0).
# =====================================================================
install_lib_jar com.example my-lib 2.0.0

CASE8_DIR="$WORK_DIR/case8-reactor-conflicting-versions"
mkdir -p "$CASE8_DIR/moduleX" "$CASE8_DIR/moduleY"
cat > "$CASE8_DIR/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.reactor8</groupId>
  <artifactId>reactor8-root</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <modules>
    <module>moduleX</module>
    <module>moduleY</module>
  </modules>
</project>
EOF
cat > "$CASE8_DIR/moduleX/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactor8</groupId>
    <artifactId>reactor8-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>moduleX</artifactId>
  <packaging>pom</packaging>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>my-lib</artifactId>
      <version>1.0.0</version>
    </dependency>
  </dependencies>
</project>
EOF
cat > "$CASE8_DIR/moduleY/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactor8</groupId>
    <artifactId>reactor8-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>moduleY</artifactId>
  <packaging>pom</packaging>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>my-lib</artifactId>
      <version>2.0.0</version>
    </dependency>
  </dependencies>
</project>
EOF
write_manifest "$CASE8_DIR" "com.example:my-lib" "core,tooling,stack/java"
run_sync "$CASE8_DIR"
assert_eq "case8: exit code (moduleX wants 1.0.0, moduleY wants 2.0.0)" "1" "$RUN_RC"
assert_contains "case8: CONFLICTING named" "$RUN_OUT" "com.example:my-lib resolves to CONFLICTING versions"
assert_contains "case8: version 1.0.0 named" "$RUN_OUT" "1.0.0 (module moduleX)"
assert_contains "case8: version 2.0.0 named" "$RUN_OUT" "2.0.0 (module moduleY)"
assert_eq "case8: nothing written under .claude/stack/" "absent" "$([ -d "$CASE8_DIR/.claude/stack" ] && echo present || echo absent)"

# =====================================================================
# Case 9: "listed artifact is not a dependency of the build" — a plain
# single-module pom.xml where the '# agent-layers:' entry names an
# artifact with NO matching <dependency> anywhere in pom.xml at all
# (distinct from case 4's "declared but no agent-layer zip published"
# branch: this is the dependency:list-comes-back-empty branch).
# =====================================================================
CASE9_DIR="$WORK_DIR/case9-not-a-dependency"
mkdir -p "$CASE9_DIR"
write_consumer_pom "$CASE9_DIR" "1.0.0"
write_manifest "$CASE9_DIR" "com.example:never-declared" "core,tooling,stack/java"
run_sync "$CASE9_DIR"
assert_eq "case9: exit code (artifact never declared as a <dependency>)" "1" "$RUN_RC"
assert_contains "case9: named hard error" "$RUN_OUT" "com.example:never-declared is not a dependency of the build"
assert_eq "case9: nothing written under .claude/stack/" "absent" "$([ -d "$CASE9_DIR/.claude/stack" ] && echo present || echo absent)"

# build_reactor7_shaped_fixture <dir>
# The same 2-module reactor shape used to originally reproduce the
# console-scraping fragility: root <packaging>pom</packaging> with
# <modules>moduleA, moduleB</modules>, com.example:my-lib declared ONLY in
# moduleA (the first, non-last module) via dependencyManagement in the
# root -- proves the file-based rewrite stays reactor-aware (never just the
# console-scraping fix's OWN narrow repro) at the same time as proving each
# of the two console-format failure modes below.
build_reactor_fixture_dependency_in_module_a() {
  local dir="$1"
  mkdir -p "$dir/moduleA" "$dir/moduleB"
  cat > "$dir/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.reactorcfg</groupId>
  <artifactId>reactorcfg-root</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <modules>
    <module>moduleA</module>
    <module>moduleB</module>
  </modules>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>my-lib</artifactId>
        <version>1.0.0</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
</project>
EOF
  cat > "$dir/moduleA/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactorcfg</groupId>
    <artifactId>reactorcfg-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>moduleA</artifactId>
  <packaging>pom</packaging>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>my-lib</artifactId>
    </dependency>
  </dependencies>
</project>
EOF
  cat > "$dir/moduleB/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactorcfg</groupId>
    <artifactId>reactorcfg-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>moduleB</artifactId>
  <packaging>pom</packaging>
</project>
EOF
}

# =====================================================================
# Case 10: a consumer's own `.mvn/maven.config` carrying `-q`/`--quiet` --
# a common, ordinary convention, not an edge case (Reviewer repro #1). The
# earlier console-scraping approach produced ZERO bytes of console output
# under this exact condition and silently misreported a genuine dependency
# as absent. The file-based rewrite must resolve correctly regardless: the
# output file is written by the plugin itself, never read from the
# console.
# =====================================================================
CASE10_DIR="$WORK_DIR/case10-quiet-maven-config"
build_reactor_fixture_dependency_in_module_a "$CASE10_DIR"
mkdir -p "$CASE10_DIR/.mvn"
printf -- '-q\n' > "$CASE10_DIR/.mvn/maven.config"
write_manifest "$CASE10_DIR" "com.example:my-lib" "core,tooling,stack/java"
run_sync_from_dir "$CASE10_DIR"
assert_eq "case10: exit code (.mvn/maven.config carries -q)" "0" "$RUN_RC"
assert_contains "case10: resolved version named in output" "$RUN_OUT" "com.example:my-lib:1.0.0"
assert_eq "case10: content actually landed" "$MY_LIB_INDEX_CONTENT" "$(cat "$CASE10_DIR/.claude/stack/my-lib/index.md" 2>/dev/null || echo MISSING)"

# =====================================================================
# Case 11: forced ANSI colour, `-Dstyle.color=always` (Reviewer repro #2)
# -- injects escape codes INSIDE the reactor execution banner the earlier
# console-scraping approach matched on. The file-based rewrite never reads
# that banner at all (module identity comes from the output file's own
# path), so this must resolve correctly too.
# =====================================================================
CASE11_DIR="$WORK_DIR/case11-forced-ansi-colour"
build_reactor_fixture_dependency_in_module_a "$CASE11_DIR"
mkdir -p "$CASE11_DIR/.mvn"
printf -- '-Dstyle.color=always\n' > "$CASE11_DIR/.mvn/maven.config"
write_manifest "$CASE11_DIR" "com.example:my-lib" "core,tooling,stack/java"
run_sync_from_dir "$CASE11_DIR"
assert_eq "case11: exit code (-Dstyle.color=always via .mvn/maven.config)" "0" "$RUN_RC"
assert_contains "case11: resolved version named in output" "$RUN_OUT" "com.example:my-lib:1.0.0"
assert_eq "case11: content actually landed" "$MY_LIB_INDEX_CONTENT" "$(cat "$CASE11_DIR/.claude/stack/my-lib/index.md" 2>/dev/null || echo MISSING)"

# =====================================================================
# Case 12: Maven produced NO resolution data at all (exits 0, but writes no
# output file anywhere) -- a DISTINCT hard error ("could not resolve
# dependencies: ...", a build/tooling problem) from case 9's "genuinely not
# a dependency" -- collapsing the two would tell a consumer debugging a
# real tooling problem that their pom.xml is wrong instead. A genuinely
# degenerate Maven install/tooling failure is exactly what this simulates:
# a fake `mvn` on PATH that exits 0 without ever writing the output file,
# ahead of the real one for this one invocation only.
# =====================================================================
FAKE_MVN_DIR="$WORK_DIR/fake-mvn-noop"
mkdir -p "$FAKE_MVN_DIR"
cat > "$FAKE_MVN_DIR/mvn" <<'EOF'
#!/usr/bin/env bash
# Fake mvn for case 12: exits 0, writes no output file at all -- simulating
# a genuinely degenerate Maven/tooling failure mode with no honest way to
# reproduce it through a real Maven invocation.
echo "[INFO] fake mvn: pretending dependency:list succeeded with nothing to show"
exit 0
EOF
chmod +x "$FAKE_MVN_DIR/mvn"

CASE12_DIR="$WORK_DIR/case12-no-resolution-data"
mkdir -p "$CASE12_DIR"
write_consumer_pom "$CASE12_DIR" "1.0.0"
write_manifest "$CASE12_DIR" "com.example:my-lib" "core,tooling,stack/java"
RUN_RC=0
RUN_OUT="$(PATH="$FAKE_MVN_DIR:$PATH" bash "$SYNC_SCRIPT" \
  --manifest "$CASE12_DIR/.claude/instructions.yml" \
  --pom "$CASE12_DIR/pom.xml" \
  --target-root "$CASE12_DIR/.claude/stack" \
  --settings "$SETTINGS_XML" \
  --agent-layer-check "$STAMPED_CHECK" 2>&1)" || RUN_RC=$?
assert_eq "case12: exit code (mvn exits 0 but writes no output file anywhere)" "1" "$RUN_RC"
assert_contains "case12: distinct 'could not resolve dependencies' error" "$RUN_OUT" "could not resolve dependencies"
case "$RUN_OUT" in
  *"is not a dependency of the build"*)
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [case12: must NOT collapse into the 'not a dependency' error]: got:
$(printf '%s\n' "$RUN_OUT" | sed 's/^/    | /')"
    ;;
esac
assert_eq "case12: nothing written under .claude/stack/" "absent" "$([ -d "$CASE12_DIR/.claude/stack" ] && echo present || echo absent)"

# =====================================================================
# Case 13: the module that actually owns the listed dependency has its own
# <build><directory> overridden to an ABSOLUTE path OUTSIDE this reactor's
# own tree entirely (a real, if less common, convention -- a shared
# build-output cache, a monorepo flattening builds to one location). The
# earlier ${project.build.directory}-based collector silently never found
# this module's own output file (it searched the reactor's own tree only)
# and fell through to a false "not a dependency" error. The rewrite must
# resolve correctly regardless, since it never looks anywhere a module's
# own <build> configuration controls at all.
# =====================================================================
CASE13_DIR="$WORK_DIR/case13-external-build-directory"
CASE13_OUTSIDE_DIR="$WORK_DIR/case13-external-build-directory-OUTSIDE-tree"
mkdir -p "$CASE13_DIR/moduleA" "$CASE13_DIR/moduleB" "$CASE13_OUTSIDE_DIR"
cat > "$CASE13_DIR/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>test.reactor13</groupId>
  <artifactId>reactor13-root</artifactId>
  <version>1.0.0</version>
  <packaging>pom</packaging>
  <modules>
    <module>moduleA</module>
    <module>moduleB</module>
  </modules>
  <dependencyManagement>
    <dependencies>
      <dependency>
        <groupId>com.example</groupId>
        <artifactId>my-lib</artifactId>
        <version>1.0.0</version>
      </dependency>
    </dependencies>
  </dependencyManagement>
</project>
EOF
cat > "$CASE13_DIR/moduleA/pom.xml" <<EOF
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactor13</groupId>
    <artifactId>reactor13-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>moduleA</artifactId>
  <packaging>pom</packaging>
  <build>
    <directory>$CASE13_OUTSIDE_DIR</directory>
  </build>
  <dependencies>
    <dependency>
      <groupId>com.example</groupId>
      <artifactId>my-lib</artifactId>
    </dependency>
  </dependencies>
</project>
EOF
cat > "$CASE13_DIR/moduleB/pom.xml" <<'EOF'
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <parent>
    <groupId>test.reactor13</groupId>
    <artifactId>reactor13-root</artifactId>
    <version>1.0.0</version>
  </parent>
  <artifactId>moduleB</artifactId>
  <packaging>pom</packaging>
</project>
EOF
write_manifest "$CASE13_DIR" "com.example:my-lib" "core,tooling,stack/java"
run_sync "$CASE13_DIR"
assert_eq "case13: exit code (dependency's own module has an external <build><directory>)" "0" "$RUN_RC"
assert_contains "case13: resolved version named in output" "$RUN_OUT" "com.example:my-lib:1.0.0"
assert_eq "case13: content actually landed" "$MY_LIB_INDEX_CONTENT" "$(cat "$CASE13_DIR/.claude/stack/my-lib/index.md" 2>/dev/null || echo MISSING)"
assert_eq "case13: nothing leaked into the module's own external build directory" "0" "$(find "$CASE13_OUTSIDE_DIR" -type f | wc -l | tr -d '[:space:]')"

# =====================================================================
# Cases 14-21: agent-core-min-version marker enforcement (agent-core Task
# #653) -- stack/java/agent-layer.md's own "Compatibility marker" contract,
# checked BEFORE the zip is ever applied to disk (sync mode) or judged
# in-sync (--check mode), in both modes alike. Case 2 above already doubles
# as the "no marker at all -- nothing to check" regression (my-lib's own
# index.md carries none); not repeated here.
# =====================================================================
MINVER_TABLE=$'\n# Minver Test Layer\n\n| role | file | when |\n|---|---|---|\n| coder | overview.md | always |'

# --- Case 14: consumer tag EQUALS the marker's required minimum ---------
install_lib_jar com.example minver-equal 1.0.0
install_agent_layer_zip com.example minver-equal 1.0.0 "<!-- agent-core-min-version: v2.9.0 -->$MINVER_TABLE" overview.md overview

CASE14_DIR="$WORK_DIR/case14-minver-equal"
mkdir -p "$CASE14_DIR"
write_single_dep_consumer_pom "$CASE14_DIR" minver-equal 1.0.0
write_manifest "$CASE14_DIR" "com.example:minver-equal" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE14_DIR"
assert_eq "case14: exit code (consumer tag v2.9.0 equals marker's required v2.9.0)" "0" "$RUN_RC"
assert_contains "case14: synced" "$RUN_OUT" "Synced com.example:minver-equal:1.0.0"

# --- Case 15: consumer tag HIGHER than the marker's minimum -- the
# numeric-vs-lexical pass direction: a lexical string compare would read
# "2.10.0" < "2.9.0" (since '1' < '9') and wrongly refuse this. -----------
install_lib_jar com.example minver-higher 1.0.0
install_agent_layer_zip com.example minver-higher 1.0.0 "<!-- agent-core-min-version: v2.9.0 -->$MINVER_TABLE" overview.md overview

CASE15_DIR="$WORK_DIR/case15-minver-higher-numeric-vs-lexical"
mkdir -p "$CASE15_DIR"
write_single_dep_consumer_pom "$CASE15_DIR" minver-higher 1.0.0
write_manifest "$CASE15_DIR" "com.example:minver-higher" "core,tooling,stack/java" "v2.10.0"
run_sync "$CASE15_DIR"
assert_eq "case15: exit code (consumer tag v2.10.0 satisfies marker's v2.9.0 minimum -- numeric, not lexical)" "0" "$RUN_RC"
assert_contains "case15: synced" "$RUN_OUT" "Synced com.example:minver-higher:1.0.0"

# --- Case 16: consumer tag LOWER than the marker's minimum -- the
# numeric-vs-lexical fail direction: a lexical string compare would read
# "2.9.0" > "2.10.0" and wrongly allow this. ------------------------------
install_lib_jar com.example minver-lower 1.0.0
install_agent_layer_zip com.example minver-lower 1.0.0 "<!-- agent-core-min-version: v2.10.0 -->$MINVER_TABLE" overview.md overview

CASE16_DIR="$WORK_DIR/case16-minver-lower-numeric-vs-lexical"
mkdir -p "$CASE16_DIR"
write_single_dep_consumer_pom "$CASE16_DIR" minver-lower 1.0.0
write_manifest "$CASE16_DIR" "com.example:minver-lower" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE16_DIR"
assert_eq "case16: exit code (consumer tag v2.9.0 is below marker's v2.10.0 minimum -- numeric, not lexical)" "1" "$RUN_RC"
assert_contains "case16: required version named" "$RUN_OUT" "requires agent-core-min-version v2.10.0"
assert_contains "case16: consumer tag named" "$RUN_OUT" "pinned to agent-core v2.9.0"
assert_eq "case16: nothing written under .claude/stack/" "absent" "$([ -d "$CASE16_DIR/.claude/stack" ] && echo present || echo absent)"

# --- Case 17: malformed marker (missing the required leading 'v') -------
install_lib_jar com.example minver-malformed 1.0.0
install_agent_layer_zip com.example minver-malformed 1.0.0 "<!-- agent-core-min-version: 2.9.0 -->$MINVER_TABLE" overview.md overview

CASE17_DIR="$WORK_DIR/case17-minver-malformed"
mkdir -p "$CASE17_DIR"
write_single_dep_consumer_pom "$CASE17_DIR" minver-malformed 1.0.0
write_manifest "$CASE17_DIR" "com.example:minver-malformed" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE17_DIR"
assert_eq "case17: exit code (marker missing its required leading 'v')" "1" "$RUN_RC"
assert_contains "case17: malformed error named" "$RUN_OUT" "malformed agent-core-min-version marker"
assert_eq "case17: nothing written under .claude/stack/" "absent" "$([ -d "$CASE17_DIR/.claude/stack" ] && echo present || echo absent)"

# --- Case 18: manifest carries no parsable '# tag:' line while the
# artifact declares a marker -----------------------------------------------
install_lib_jar com.example minver-notag 1.0.0
install_agent_layer_zip com.example minver-notag 1.0.0 "<!-- agent-core-min-version: v2.9.0 -->$MINVER_TABLE" overview.md overview

CASE18_DIR="$WORK_DIR/case18-minver-no-consumer-tag"
mkdir -p "$CASE18_DIR"
write_single_dep_consumer_pom "$CASE18_DIR" minver-notag 1.0.0
write_manifest "$CASE18_DIR" "com.example:minver-notag" "core,tooling,stack/java"
run_sync "$CASE18_DIR"
assert_eq "case18: exit code (manifest has no '# tag:' line at all)" "1" "$RUN_RC"
assert_contains "case18: missing-pin error named" "$RUN_OUT" "carries no parsable '# tag:' line"
assert_eq "case18: nothing written under .claude/stack/" "absent" "$([ -d "$CASE18_DIR/.claude/stack" ] && echo present || echo absent)"

# --- Case 19: marker declared AT/AFTER the role table's own header row --
MINVER_AFTER_HEADER=$'# Minver After Header\n\n| role | file | when |\n|---|---|---|\n| coder | overview.md | always |\n<!-- agent-core-min-version: v2.9.0 -->'
install_lib_jar com.example minver-afterheader 1.0.0
install_agent_layer_zip com.example minver-afterheader 1.0.0 "$MINVER_AFTER_HEADER" overview.md overview

CASE19_DIR="$WORK_DIR/case19-minver-after-header"
mkdir -p "$CASE19_DIR"
write_single_dep_consumer_pom "$CASE19_DIR" minver-afterheader 1.0.0
write_manifest "$CASE19_DIR" "com.example:minver-afterheader" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE19_DIR"
assert_eq "case19: exit code (marker declared after the role table's header row)" "1" "$RUN_RC"
assert_contains "case19: position error named" "$RUN_OUT" "must appear before the role table header row, not after"
assert_eq "case19: nothing written under .claude/stack/" "absent" "$([ -d "$CASE19_DIR/.claude/stack" ] && echo present || echo absent)"

# --- Case 20: marker declared more than once -----------------------------
MINVER_DUPLICATE=$'<!-- agent-core-min-version: v2.9.0 -->\n<!-- agent-core-min-version: v2.9.0 -->'"$MINVER_TABLE"
install_lib_jar com.example minver-duplicate 1.0.0
install_agent_layer_zip com.example minver-duplicate 1.0.0 "$MINVER_DUPLICATE" overview.md overview

CASE20_DIR="$WORK_DIR/case20-minver-duplicate"
mkdir -p "$CASE20_DIR"
write_single_dep_consumer_pom "$CASE20_DIR" minver-duplicate 1.0.0
write_manifest "$CASE20_DIR" "com.example:minver-duplicate" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE20_DIR"
assert_eq "case20: exit code (marker declared twice)" "1" "$RUN_RC"
assert_contains "case20: duplicate error named" "$RUN_OUT" "at most one is allowed"
assert_eq "case20: nothing written under .claude/stack/" "absent" "$([ -d "$CASE20_DIR/.claude/stack" ] && echo present || echo absent)"

# --- Case 21: a version bump whose new marker the consumer no longer
# satisfies leaves the PREVIOUSLY synced directory completely untouched --
# never partially replaced, never removed. ---------------------------------
MINVER_UNTOUCHED_V1_CONTENT="minver-untouched agent-layer v1 (no marker)$FIXTURE_ROLE_TABLE"
install_lib_jar com.example minver-untouched 1.0.0
install_agent_layer_zip com.example minver-untouched 1.0.0 "$MINVER_UNTOUCHED_V1_CONTENT" "$FIXTURE_ROLE_TABLE_FILE" "$FIXTURE_ROLE_TABLE_FILE_CONTENT"
install_lib_jar com.example minver-untouched 2.0.0
install_agent_layer_zip com.example minver-untouched 2.0.0 "<!-- agent-core-min-version: v9.9.9 -->$MINVER_TABLE" overview.md overview

CASE21_DIR="$WORK_DIR/case21-minver-untouched-on-block"
mkdir -p "$CASE21_DIR"
write_single_dep_consumer_pom "$CASE21_DIR" minver-untouched 1.0.0
write_manifest "$CASE21_DIR" "com.example:minver-untouched" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE21_DIR"
assert_eq "case21a: exit code (initial sync at 1.0.0, no marker)" "0" "$RUN_RC"
assert_eq "case21a: index.md content matches v1" "$MINVER_UNTOUCHED_V1_CONTENT" "$(cat "$CASE21_DIR/.claude/stack/minver-untouched/index.md" 2>/dev/null || echo MISSING)"

sed -i 's/<version>1.0.0<\/version>/<version>2.0.0<\/version>/' "$CASE21_DIR/pom.xml"
run_sync "$CASE21_DIR"
assert_eq "case21b: exit code (2.0.0's marker requires v9.9.9, this consumer is pinned to v2.9.0)" "1" "$RUN_RC"
assert_contains "case21b: required version named" "$RUN_OUT" "requires agent-core-min-version v9.9.9"
assert_eq "case21b: previously-synced index.md left COMPLETELY untouched" "$MINVER_UNTOUCHED_V1_CONTENT" "$(cat "$CASE21_DIR/.claude/stack/minver-untouched/index.md" 2>/dev/null || echo MISSING)"

# --- Case 22: --check mode goes red on the SAME condition plain sync
# blocks on (agent-core Task #653 rework round 1, MR !699 review) -- a
# lower consumer tag, checked directly with --check, never synced first.
# Reuses com.example:minver-lower:1.0.0 (marker v2.10.0), already installed
# for case 16. ---------------------------------------------------------
CASE22_DIR="$WORK_DIR/case22-minver-check-mode-red"
mkdir -p "$CASE22_DIR"
write_single_dep_consumer_pom "$CASE22_DIR" minver-lower 1.0.0
write_manifest "$CASE22_DIR" "com.example:minver-lower" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE22_DIR" --check
assert_eq "case22: exit code (--check, consumer tag below the marker's minimum)" "1" "$RUN_RC"
assert_contains "case22: required version named" "$RUN_OUT" "requires agent-core-min-version v2.10.0"
assert_eq "case22: --check wrote nothing under .claude/stack/" "absent" "$([ -d "$CASE22_DIR/.claude/stack" ] && echo present || echo absent)"

# --- Case 23: --check mode stays green when the marker requirement is
# satisfied AND the artifact is already in sync (mirrors case 6's own
# before/after --check pattern). Reuses case 14's own directory, already
# synced there in plain mode. -------------------------------------------
run_sync "$CASE14_DIR" --check
assert_eq "case23: exit code (--check, marker satisfied and already in sync)" "0" "$RUN_RC"
assert_contains "case23: per-artifact green line" "$RUN_OUT" "OK: com.example:minver-equal:1.0.0 -- $CASE14_DIR/.claude/stack/minver-equal already matches"
assert_contains "case23: overall green message" "$RUN_OUT" "OK: every agent-layer artifact"

# --- Case 24 (parity for Fix 1 -- rework round 1): ordinary prose that
# merely MENTIONS the marker's own term, without starting with its exact
# prefix, is never treated as a marker attempt at all -- accepted, exactly
# like the packaging-side validator's own `startsWith` test. -------------
MINVER_PROSE_MENTION=$'<!-- see docs for the agent-core-min-version format -->'"$MINVER_TABLE"
install_lib_jar com.example minver-prose 1.0.0
install_agent_layer_zip com.example minver-prose 1.0.0 "$MINVER_PROSE_MENTION" overview.md overview

CASE24_DIR="$WORK_DIR/case24-minver-prose-mention-accepted"
mkdir -p "$CASE24_DIR"
write_single_dep_consumer_pom "$CASE24_DIR" minver-prose 1.0.0
write_manifest "$CASE24_DIR" "com.example:minver-prose" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE24_DIR"
assert_eq "case24: exit code (a comment merely mentioning the term is not a marker attempt)" "0" "$RUN_RC"
assert_contains "case24: synced" "$RUN_OUT" "Synced com.example:minver-prose:1.0.0"

# --- Case 25 (parity for Fix 2 -- rework round 1): a tight, differently-
# spaced role-table header ("|role|file|when|", no interior spaces) still
# marks the table boundary, exactly like packaging's own generic
# starts-with-`|`-ends-with-`|` test -- a marker declared after it is
# rejected, never silently let through by a literal-header-text match that
# never fires on this spacing. --------------------------------------------
MINVER_TIGHT_HEADER_AFTER=$'# Tight Header Test Layer\n\n|role|file|when|\n|---|---|---|\n|coder|overview.md|always|\n<!-- agent-core-min-version: v2.9.0 -->'
install_lib_jar com.example minver-tightheader 1.0.0
install_agent_layer_zip com.example minver-tightheader 1.0.0 "$MINVER_TIGHT_HEADER_AFTER" overview.md overview

CASE25_DIR="$WORK_DIR/case25-minver-tight-header-after-rejected"
mkdir -p "$CASE25_DIR"
write_single_dep_consumer_pom "$CASE25_DIR" minver-tightheader 1.0.0
write_manifest "$CASE25_DIR" "com.example:minver-tightheader" "core,tooling,stack/java" "v2.9.0"
run_sync "$CASE25_DIR"
assert_eq "case25: exit code (marker after a tight, differently-spaced role-table header)" "1" "$RUN_RC"
assert_contains "case25: position error named" "$RUN_OUT" "must appear before the role table header row, not after"
assert_eq "case25: nothing written under .claude/stack/" "absent" "$([ -d "$CASE25_DIR/.claude/stack" ] && echo present || echo absent)"

# =====================================================================
# Case 26 (agent-core Task #658): a role table names a file the zip does
# NOT actually contain -- newly rejected on the consumer side now that the
# sync delegates FULL structural validation (not just the marker) to
# AgentLayerCheck.java. No marker, no consumer tag needed: the structural
# failure is reported before validate_layer() ever reaches the marker-only
# call at all.
# =====================================================================
MISSING_FILE_TABLE=$'\n\n| role | file | when |\n|---|---|---|\n| coder | overview.md | always |'
install_lib_jar com.example missing-file-lib 1.0.0
# Deliberately no extraFileName/extraFileContent argument -- overview.md is
# named by the table but never actually written into the zip.
install_agent_layer_zip com.example missing-file-lib 1.0.0 "missing file layer$MISSING_FILE_TABLE"

CASE26_DIR="$WORK_DIR/case26-role-table-missing-file"
mkdir -p "$CASE26_DIR"
write_single_dep_consumer_pom "$CASE26_DIR" missing-file-lib 1.0.0
write_manifest "$CASE26_DIR" "com.example:missing-file-lib" "core,tooling,stack/java"
run_sync "$CASE26_DIR"
assert_eq "case26: exit code (role table names a file not present in the zip)" "1" "$RUN_RC"
assert_contains "case26: named hard error" "$RUN_OUT" "names file(s) not present under"
assert_eq "case26: nothing written under .claude/stack/" "absent" "$([ -d "$CASE26_DIR/.claude/stack" ] && echo present || echo absent)"

# =====================================================================
# Report
# =====================================================================
if [ "$FAIL_COUNT" -eq 0 ]; then
  if [ -n "$M2_SEED" ]; then
    mkdir -p "$M2_SEED"
    ( cd "$M2REPO" && tar cf - --exclude=./com/example --exclude='*.lastUpdated' \
        --exclude='resolver-status.properties' . ) | ( cd "$M2_SEED" && tar xf - )
  fi
  echo "OK: all agent-layers-sync.sh table-driven cases passed (absent/empty-list no-op, version resolved via dependency management never a pom.xml text grep, stale file removed on version bump, missing agent-layer zip is a named hard error while a sibling artifact still syncs, name collision with an agent-core stack/<name> layer refused before any resolution, --check red on drift and green in step and never writes, a REAL multi-module reactor resolves a dependency declared only in a non-last module, conflicting versions across two reactor modules is a named hard error citing both versions and modules, an artifact absent from every <dependency> at all is the named 'not a dependency of the build' hard error, resolution stays correct under a consumer's own .mvn/maven.config carrying -q and under forced -Dstyle.color=always, Maven producing no resolution data at all is its own distinct 'could not resolve dependencies' hard error never collapsed into 'not a dependency', a module with its own <build><directory> overridden to an absolute path OUTSIDE the reactor's own tree still resolves correctly with nothing leaked into that external directory, and every layer validation (agent-core Task #658) now runs against a REAL, ACTUALLY-STAMPED copy of the shared AgentLayerCheck.java -- the same program the producer's own build runs, never a second hand-ported bash re-implementation -- checked before any write in both sync and --check modes: full structural completeness (a role table naming a file the zip does not actually contain is a newly-rejected named hard error) AND the agent-core-min-version marker, satisfied at an equal consumer tag, satisfied and blocked respectively at a numeric-vs-lexical v2.10.0-vs-v2.9.0 pair proving the comparison stays numeric never lexical, a malformed marker missing its leading 'v', a manifest with no parsable '# tag:' line, a marker declared at/after the role table's own header row, a marker declared more than once, a version bump whose new marker the consumer no longer satisfies leaves the previously-synced directory completely untouched, --check itself goes red on a below-minimum tag and stays green once already in sync, ordinary prose merely mentioning the marker's own term is accepted as no marker at all, and a tight differently-spaced role-table header still marks the boundary so a marker declared after it is still rejected)"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1

#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# agent-layers-sync — consumer-side sync for third-party "agent-layer"
# artifacts (agent-core Task #652, parent Issue #650). A library that ships
# its own agent rules (framework-specific conventions no portable place fits
# — see #650's "Decision") publishes them as a separate Maven artifact next
# to its jar: same groupId:artifactId:version, classifier `agent-layer`, type
# `zip`, zip root shaped exactly like a `stack/<name>/index.md` role table
# (the "Format contract" in agent-core Issue #650). This script is that
# format's consumer-side half: for every artifact declared on the
# `# agent-layers:` line of `.claude/instructions.yml`, it resolves the
# version THIS BUILD actually resolves (dependency management, BOMs, parent
# and properties included — never a text grep of pom.xml), downloads that
# version's `agent-layer` zip through the consumer's own Maven repository
# access, and replaces `.claude/stack/<artifactId>/` with its contents
# wholesale. Results are meant to be committed to git (agent-core Issue #650,
# Half 2) so a rule change is visible in ordinary review, exactly like any
# other vendored content — this script only ever writes the working tree, it
# never runs `git add`/`git commit` itself.
#
# `.claude/instructions.yml`'s `# agent-layers:` line (agent-core Task #652,
# item 1) is the ONLY input this script reads from that file, and the ONLY
# thing bootstrap.sh's own manifest regeneration is required to carry forward
# untouched across every re-vendor — it is consumer-owned data living inside
# a file bootstrap.sh otherwise fully regenerates, not something bootstrap.sh
# computes. There is no `bootstrap.sh --agent-layers` flag: the line is a
# plain edit to `.claude/instructions.yml` (never hashed, never fenced — see
# that file's own generated header, and `tooling/instructions-drift.sh`'s
# `is_project_owned()`, which excludes the manifest FROM ITSELF), made by
# hand or by whatever workflow a consumer already uses to bump a pom.xml
# dependency version. Format: comma-separated `groupId:artifactId` pairs, no
# version — `com.example:my-lib,com.example:another-lib`. Absent, or present
# but empty, is this feature turned off: this script becomes a silent no-op
# and nothing else in a consumer's tree is affected.
#
# Coexistence with agent-core's own vendoring machinery (item 4 of #652,
# verified by tests/agent-layers-*.test.sh, never merely assumed):
#   * bootstrap.sh's own prune step (the "stale file" sweep in bootstrap.sh)
#     only ever removes a path that was listed in a PREVIOUS run's manifest —
#     a file this script writes under .claude/stack/<artifactId>/ is never
#     listed there (it is not part of any agent-core layer), so it is never a
#     prune candidate, by construction, with nothing in bootstrap.sh that
#     needs to know this script exists.
#   * tooling/instructions-drift.sh's file-list check (check 2) excludes any
#     .claude/stack/<name>/ subtree whose <name> is NOT itself a prefix
#     already present in the manifest — i.e. every directory THIS script
#     writes, since none of them is ever an agent-core stack/<name> layer by
#     definition (see that guard's own header/is_project_owned() for the
#     derivation).
#   * the name-collision refusal below (Phase 1) is what keeps that guard's
#     distinction meaningful: an artifactId this consumer's own `# layers:`
#     line already names as a `stack/<name>` layer (e.g. `java`) is refused
#     up front, before any network call, so this script can never overwrite a
#     genuinely vendored agent-core layer directory.
#
# Requires: bash (arrays, `read -ra`), mvn on PATH (resolves against the
# consumer's own repository configuration — the same access `java-verify`
# already uses), `jar` on PATH (this stack layer's own README already lists
# a JDK as a prerequisite; `jar xf` needs nothing this project does not
# already assume, unlike `unzip`, which a bare JDK image does not ship), and
# `java` on PATH at JDK 11+ (for the JEP 330 single-file source-launch below —
# the same floor stack/java/tooling/AgentLayerCheck.java itself documents).
#
# Layer validation (agent-core Task #658, parent Issue #656, superseding Task
# #653's own bash re-implementation below): before an artifact's zip is ever
# applied to disk (sync mode) or judged in-sync (--check mode), this script
# runs `.claude/stack/java/tooling/AgentLayerCheck.java` (default path,
# overridable via --agent-layer-check) against the resolved zip's own
# unpacked contents — the SAME single-file program the producer's own build
# runs (stack/java/agent-layer.md), never a second, hand-ported
# reimplementation of its parsing/validation logic. Full mode reports the
# layer's own structural completeness (index.md present, its role table
# names at least one file, every named file actually present) AND the
# optional `agent-core-min-version` compatibility marker's own shape/position
# (format and position rule: stack/java/agent-layer.md, "Compatibility
# marker") in one pass; a failure on EITHER front is a named hard error,
# verbatim from AgentLayerCheck.java, never silently ignored. `--marker-only`
# mode then reports ONLY the marker's value (already known well-formed, since
# full mode above already validated it) so this script can compare it against
# THIS CONSUMER's own agent-core version — the `# tag:` line of $MANIFEST,
# the same pin tooling/instructions-drift.sh already relies on — which stays
# HERE, in this script, since it is consumer-side knowledge AgentLayerCheck.java
# has no way to know. No marker at all: nothing further to check. A marker
# whose required minimum this consumer's tag does not meet, or one present
# while $MANIFEST carries no parsable `# tag:` line at all, is likewise a
# named hard error.
#
# Usage: see usage() below, or run with -h/--help.
# ---------------------------------------------------------------------------
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: agent-layers-sync.sh [--check] [--manifest FILE] [--pom FILE]
                             [--target-root DIR] [--settings FILE]
                             [--agent-layer-check FILE]

Syncs every third-party "agent-layer" artifact declared on the
`# agent-layers:` line of .claude/instructions.yml (groupId:artifactId,
comma-separated, no version) into .claude/stack/<artifactId>/ — the version
is resolved from whatever Maven actually resolves for THIS build (dependency
management, BOMs, parent and properties included), never grepped out of a
pom.xml as text.

  --check        Change nothing on disk. Still resolves and downloads every
                 listed artifact's zip (there is no other way to know what
                 "in sync" means); exits non-zero and names every
                 artifact/file that differs from what is already on disk.
  --manifest     Path to instructions.yml. Default: .claude/instructions.yml
  --pom          Path to the consumer's own root pom.xml. Default: the pom.xml
                 of the application root (`# app-root:` line of the manifest),
                 else ./pom.xml. Maven starts in the current directory either
                 way, with `-f <pom>`.
  --target-root  Where each artifact unpacks to <target-root>/<artifactId>/.
                 Default: .claude/stack
  --settings     Passed straight through to every `mvn -s <file>` call, for
                 the consumer's own repository/credential configuration.
  --agent-layer-check
                 Path to AgentLayerCheck.java, the shared single-file program
                 that validates every resolved layer (agent-core Task #658).
                 Default: .claude/stack/java/tooling/AgentLayerCheck.java

Absent, or present but empty, `# agent-layers:` line: this feature is off,
exit 0, nothing else happens.

Exit: 0 when every listed artifact is in sync (or the list is absent/empty
or the manifest itself does not exist); non-zero, naming every failing
artifact and why, otherwise. This includes a layer that fails
AgentLayerCheck.java's own structural check (missing index.md, an empty role
table, or a role table naming a file the zip does not actually contain) or
its agent-core-min-version marker check (stack/java/agent-layer.md) --
either a marker AgentLayerCheck.java itself cannot trust, or one whose
required minimum this consumer's own $MANIFEST `# tag:` pin does not meet --
checked before the artifact's zip is ever applied to disk or judged in-sync,
in both modes.
EOF
}

MANIFEST=".claude/instructions.yml"
POM=""
POM_SET=0
TARGET_ROOT=".claude/stack"
SETTINGS=""
AGENT_LAYER_CHECK=".claude/stack/java/tooling/AgentLayerCheck.java"
CHECK_MODE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK_MODE=1; shift ;;
    --manifest) MANIFEST="$2"; shift 2 ;;
    --pom) POM="$2"; POM_SET=1; shift 2 ;;
    --target-root) TARGET_ROOT="$2"; shift 2 ;;
    --settings) SETTINGS="$2"; shift 2 ;;
    --agent-layer-check) AGENT_LAYER_CHECK="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

# --- read_app_root: the text between these two lines is identical in agent-layers-sync.sh and dependency-check.sh ---
# (each script must work alone in a consumer, so they cannot share a file; tests/java-app-root-scripts.test.sh
# compares the two copies). It reads the `# app-root:` line of a manifest with sh-level tools and no node, because
# a Java image need not hold node. Sets APP_ROOT: empty for the repository root (no file, no line), else the
# validated value. A value outside the form of the layout file (non-empty `/`-separated segments of
# [A-Za-z0-9._-], none of them `.`, `..` or ending in a dot, and not the single value `.`) is refused with a
# message naming the manifest line; the caller picks its own exit status. The value is never used in a path unless
# it passed the check, and a bad one never falls back to the repository root.
read_app_root() {
  local manifest="$1" line value
  APP_ROOT=""
  [ -f "$manifest" ] || return 0
  line="$(awk '/^#[[:space:]]*app-root:/ { sub(/\r$/, ""); print; exit }' "$manifest")"
  [ -n "$line" ] || return 0
  value="$(printf '%s\n' "$line" | sed 's/^#[[:space:]]*app-root:[[:space:]]*//')"
  if ! printf '%s\n' "$value" | LC_ALL=C awk -F/ '
        { ok = ($0 != "" && $0 != ".")
          for (i = 1; i <= NF; i++) {
            s = $i
            if (s == "" || s == "." || s == ".." || s ~ /\.$/ || s !~ /^[A-Za-z0-9._-]+$/) ok = 0
          }
          exit !ok }'; then
    echo "ERROR: $manifest: the line '# app-root: $value' is not a valid application root (a relative path of segments from [A-Za-z0-9._-], never empty, '.' or a path with a '.', '..' or trailing-dot segment) -- run the sync of the instructions again at the same tag" >&2
    return 1
  fi
  APP_ROOT="$value"
}
# --- end read_app_root ---

# ---------------------------------------------------------------------------
# Phase 0 — read the manifest. Absent file, absent line, or an empty line are
# all the same answer: this feature is off, nothing to do, never an error.
# ---------------------------------------------------------------------------
if [ ! -f "$MANIFEST" ]; then
  echo "No $MANIFEST found -- nothing to sync."
  exit 0
fi

# The application root decides only the default of --pom: the layers are still written below the current
# directory's .claude/. A bad `# app-root:` line stops the run before any Maven call.
read_app_root "$MANIFEST" || exit 1
if [ "$POM_SET" = 0 ]; then
  if [ -n "$APP_ROOT" ]; then POM="$APP_ROOT/pom.xml"; else POM="./pom.xml"; fi
fi
MVN_OPTS=(-B -f "$POM")
[ -n "$SETTINGS" ] && MVN_OPTS+=(-s "$SETTINGS")

AGENT_LAYERS_RAW="$(awk '
  /^#[[:space:]]*agent-layers:/ {
    sub(/^#[[:space:]]*agent-layers:[[:space:]]*/, "")
    print
    exit
  }
' "$MANIFEST")"

if [ -z "$AGENT_LAYERS_RAW" ]; then
  echo "No '# agent-layers:' entry in $MANIFEST (or it is empty) -- nothing to sync."
  exit 0
fi

LAYERS_RAW="$(awk '
  /^#[[:space:]]*layers:/ {
    sub(/^#[[:space:]]*layers:[[:space:]]*/, "")
    print
    exit
  }
' "$MANIFEST")"

# This consumer's own agent-core version pin (agent-core Task #653) -- read
# once, here, regardless of whether any listed artifact actually declares an
# agent-core-min-version marker; CONSUMER_TAG stays empty (never guessed)
# when $MANIFEST carries no `# tag:` line at all, or one that does not match
# the `vX.Y.Z` shape exactly -- validate_layer() below is what turns an
# empty value into a hard error, and only for an artifact that actually
# needs it.
TAG_RAW="$(awk '
  /^#[[:space:]]*tag:/ {
    sub(/^#[[:space:]]*tag:[[:space:]]*/, "")
    print
    exit
  }
' "$MANIFEST")"
CONSUMER_TAG=""
if [[ "$TAG_RAW" =~ ^v([0-9]+\.[0-9]+\.[0-9]+)[[:space:]]*$ ]]; then
  CONSUMER_TAG="${BASH_REMATCH[1]}"
fi

# ---------------------------------------------------------------------------
# Phase 1 — parse and validate EVERY entry before a single byte is written or
# a single network call is made (same "nothing has been written yet"
# discipline bootstrap.sh's own preflight already applies to a layer/CI-
# fragment problem). A malformed entry, or an artifactId colliding with an
# agent-core stack/<name> layer this consumer's own `# layers:` line already
# names, refuses the WHOLE run rather than silently skipping just that one
# entry.
# ---------------------------------------------------------------------------
RESERVED_NAMES=()
IFS=',' read -ra RAW_LAYER_TOKENS <<< "$LAYERS_RAW"
for tok in "${RAW_LAYER_TOKENS[@]}"; do
  tok="$(printf '%s' "$tok" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  case "$tok" in
    stack/*) RESERVED_NAMES+=("${tok#stack/}") ;;
  esac
done

ENTRY_GROUPS=()
ENTRY_ARTIFACTS=()
PARSE_FAILED=0

IFS=',' read -ra RAW_ENTRY_TOKENS <<< "$AGENT_LAYERS_RAW"
for tok in "${RAW_ENTRY_TOKENS[@]}"; do
  tok="$(printf '%s' "$tok" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
  [ -n "$tok" ] || continue

  case "$tok" in
    *:*:*)
      echo "ERROR: malformed '# agent-layers:' entry (expected exactly one ':', groupId:artifactId): [$tok]" >&2
      PARSE_FAILED=1
      continue
      ;;
    *:*)
      g="${tok%%:*}"
      a="${tok#*:}"
      ;;
    *)
      echo "ERROR: malformed '# agent-layers:' entry (expected groupId:artifactId): [$tok]" >&2
      PARSE_FAILED=1
      continue
      ;;
  esac

  if [ -z "$g" ] || [ -z "$a" ]; then
    echo "ERROR: malformed '# agent-layers:' entry (empty groupId or artifactId): [$tok]" >&2
    PARSE_FAILED=1
    continue
  fi

  COLLIDES=0
  for reserved in "${RESERVED_NAMES[@]:-}"; do
    [ -n "$reserved" ] || continue
    if [ "$a" = "$reserved" ]; then
      echo "ERROR: agent-layer artifactId '$a' collides with this project's own agent-core stack/$reserved layer -- refusing (would overwrite $TARGET_ROOT/$a/, which stack/$reserved already vendors there)" >&2
      COLLIDES=1
      break
    fi
  done
  if [ "$COLLIDES" = 1 ]; then
    PARSE_FAILED=1
    continue
  fi

  ENTRY_GROUPS+=("$g")
  ENTRY_ARTIFACTS+=("$a")
done

if [ "$PARSE_FAILED" = 1 ]; then
  echo "ERROR: refusing to sync anything -- fix the '# agent-layers:' line in $MANIFEST first." >&2
  exit 1
fi

if [ "${#ENTRY_GROUPS[@]}" -eq 0 ]; then
  echo "'# agent-layers:' line in $MANIFEST parsed to zero valid entries -- nothing to sync."
  exit 0
fi

command -v mvn >/dev/null 2>&1 || { echo "ERROR: mvn not found on PATH" >&2; exit 1; }
command -v jar >/dev/null 2>&1 || { echo "ERROR: jar not found on PATH (this stack layer assumes a JDK -- see stack/java/README.md)" >&2; exit 1; }
command -v java >/dev/null 2>&1 || { echo "ERROR: java not found on PATH (JDK 11+ required -- needed to run $AGENT_LAYER_CHECK, see this script's own header)" >&2; exit 1; }
[ -f "$POM" ] || { echo "ERROR: pom not found: $POM" >&2; exit 1; }
[ -f "$AGENT_LAYER_CHECK" ] || { echo "ERROR: AgentLayerCheck.java not found at $AGENT_LAYER_CHECK -- see --agent-layer-check" >&2; exit 1; }

# One scratch directory for the WHOLE run, entirely OUTSIDE the consumer's
# own tree, never searched into -- every reactor module's own
# `mvn dependency:list` answer is written directly HERE, one file per
# module, at a path THIS SCRIPT controls end to end. This is deliberately
# NOT `${project.build.directory}` (an earlier version of this function): a
# module is free to redirect its OWN build directory anywhere at all (an
# absolute path outside the project tree, a shared build-output cache, ...),
# which silently defeated that approach's own tree search -- collecting
# from a fixed, self-chosen absolute path removes that failure mode
# entirely rather than narrowing it, and removes the O(tree size) recursive
# `find` besides. Cleaned up unconditionally on exit; nothing under here
# ever survives a run, successful or not.
DEP_LIST_DIR="$(mktemp -d)"
trap 'rm -rf "$DEP_LIST_DIR"' EXIT
# The JVM sees this path as a plain command-line argument value embedded
# inside a larger -D string (not a whole argument on its own), a shape
# Git Bash/MSYS's own automatic POSIX-to-Windows argv rewriting does not
# reliably reach (verified empirically while fixing this) -- resolved to
# its native Windows form up front via cygpath, exactly like this script's
# own test suite already does for its --settings file content. A no-op,
# and cygpath simply absent, on any non-Windows host.
DEP_LIST_DIR_FOR_MVN="$DEP_LIST_DIR"
command -v cygpath >/dev/null 2>&1 && DEP_LIST_DIR_FOR_MVN="$(cygpath -m "$DEP_LIST_DIR")"

# version_lt <a> <b> — numeric SemVer (major.minor.patch) comparison,
# agent-core Task #653; each of <a>/<b> WITHOUT its leading 'v', already
# validated by every call site as exactly \d+\.\d+\.\d+. Returns 0 (true,
# "a < b") on a genuinely lower version, 1 otherwise — field by field,
# numeric, never lexical: v2.10.0 must compare GREATER than v2.9.0, which a
# plain string comparison ('2.10.0' < '2.9.0' lexically, since '1' < '9')
# would get backwards.
version_lt() {
  local a="$1" b="$2"
  local a_major a_minor a_patch b_major b_minor b_patch
  IFS='.' read -r a_major a_minor a_patch <<< "$a"
  IFS='.' read -r b_major b_minor b_patch <<< "$b"
  if [ "$a_major" -ne "$b_major" ]; then [ "$a_major" -lt "$b_major" ]; return; fi
  if [ "$a_minor" -ne "$b_minor" ]; then [ "$a_minor" -lt "$b_minor" ]; return; fi
  [ "$a_patch" -lt "$b_patch" ]
}

# validate_layer <coord> <version> <layer-dir> — agent-core Task #658, parent
# Issue #656 "Decision" point 3, superseding this script's own former
# check_min_version() (agent-core Task #653, rework round 1) with two calls
# into $AGENT_LAYER_CHECK -- the SAME single-file program the producer's own
# build runs (agent-core Task #657) -- so the layer's structural/marker
# validation lives in exactly one implementation, never twice (a Groovy
# validator on the producer side, a hand-ported bash re-implementation of it
# here). This script no longer parses index.md itself at all.
#
# Full mode validates <layer-dir>'s own structural completeness (index.md
# present, its role table names at least one file, every named file actually
# present under <layer-dir>) AND the optional `agent-core-min-version`
# marker's own shape/duplication/position (stack/java/agent-layer.md,
# "Compatibility marker") in one pass; a failure on EITHER front is a named
# hard error, reported here verbatim from AgentLayerCheck.java's own single
# "ERROR: ..." line. --marker-only mode then reports ONLY the marker's value
# (already known well-formed, since full mode above already checked it) so
# THIS function can compare it against $CONSUMER_TAG (this consumer's own
# agent-core pin, Phase 0 above) -- that comparison is consumer-side
# knowledge AgentLayerCheck.java has no way to perform, and stays here.
# No marker at all (MARKER_ABSENT): nothing further to check, success.
# Echoes its own ERROR line(s) and returns non-zero on any violation; never
# aborts the whole run itself -- sync_one's own caller decides that, exactly
# like every other error branch in this file.
validate_layer() {
  local coord="$1" version="$2" layer_dir="$3"
  local full_out marker_out required_version

  if ! full_out="$(java "$AGENT_LAYER_CHECK" "$layer_dir" 2>&1)"; then
    # $full_out is AgentLayerCheck.java's own single "ERROR: ..." line --
    # strip its leading "ERROR: " before re-wrapping, so the line this
    # script prints carries exactly one "ERROR:" prefix, like every sibling
    # hard-error branch in this file, never "ERROR: ... -- ERROR: ...".
    echo "ERROR: $coord:$version -- ${full_out#ERROR: }" >&2
    return 1
  fi

  if ! marker_out="$(java "$AGENT_LAYER_CHECK" "$layer_dir" --marker-only 2>&1)"; then
    # Unreachable in practice -- full mode above already validated the
    # marker the same way -- but never assumed; report verbatim rather than
    # swallow it (same double-prefix fix as the full-mode branch above).
    echo "ERROR: $coord:$version -- ${marker_out#ERROR: }" >&2
    return 1
  fi

  case "$marker_out" in
    MARKER_ABSENT)
      return 0
      ;;
    MARKER_VERSION=*)
      required_version="${marker_out#MARKER_VERSION=}"
      if [ -z "$CONSUMER_TAG" ]; then
        echo "ERROR: $coord:$version declares agent-core-min-version v$required_version, but $MANIFEST carries no parsable '# tag:' line to compare it against -- fix the manifest (re-run bootstrap.sh, or add one by hand), then re-sync" >&2
        return 1
      fi
      if version_lt "$CONSUMER_TAG" "$required_version"; then
        echo "ERROR: $coord:$version requires agent-core-min-version v$required_version, but this consumer is pinned to agent-core v$CONSUMER_TAG (see $MANIFEST's own '# tag:' line) -- re-vendor agent-core to at least v$required_version, then re-sync this artifact" >&2
        return 1
      fi
      return 0
      ;;
    *)
      echo "ERROR: $coord:$version -- $AGENT_LAYER_CHECK --marker-only produced unexpected output: $marker_out" >&2
      return 1
      ;;
  esac
}

OVERALL_FAILED=0

# sync_one <groupId> <artifactId> — resolves, fetches, and either applies or
# checks one artifact. Sets OVERALL_FAILED=1 on any problem and returns
# (never aborts the whole run) so one bad/unreachable artifact never hides
# the verdict on every other one.
sync_one() {
  local group="$1" artifact="$2" coord="$1:$2"

  # `dependency:list` is NOT an aggregator mojo: pointed at a multi-module
  # reactor's own aggregator pom.xml (<modules>...</modules>, the ordinary
  # shape of a real Java project), Maven runs it ONCE PER REACTOR MODULE, in
  # build order. A FIXED `-DoutputFile` path would make every module's own
  # invocation overwrite the SAME file (default appendOutput=false) -- only
  # the LAST-built module's own listing would survive, silently hiding a
  # dependency declared in any earlier module.
  #
  # Console-output scraping is NOT the fix: it depends on the exact
  # wording/formatting of Maven's own INFO log, which breaks silently --
  # producing the SAME misleading "not a dependency" text, not a loud
  # failure -- under `-q`/`.mvn/maven.config`, forced ANSI colour, a
  # different locale, or a future Maven version's own log-format change
  # (verified empirically against a real Maven 3.9.12 install).
  #
  # `-DoutputFile='${project.build.directory}/<name>'` (a Maven property
  # reference Maven interpolates per module, an EARLIER version of this
  # function) is not the fix either: a module is free to redirect its OWN
  # `<build><directory>` anywhere at all, including an absolute path
  # OUTSIDE this project's own tree (a shared build-output cache, a
  # monorepo flattening builds to one location) -- silently defeating a
  # tree search for the resulting file and reintroducing the exact same
  # false "not a dependency" outcome through a different door. Verified
  # empirically while fixing this.
  #
  # The actual fix: this script writes EVERY module's own answer into
  # $DEP_LIST_DIR -- a scratch directory THIS SCRIPT created and controls
  # end to end (see its own top-level comment) -- via an ABSOLUTE output
  # path, one file per module, the file NAME itself (never the directory)
  # interpolated per module by Maven's own property resolution
  # (${project.groupId}__${project.artifactId}, always defined, never
  # redirectable by a module's own <build> configuration the way
  # project.build.directory is). No module can ever place its own answer
  # outside where this script looks, because this script never looks
  # anywhere a module controls at all -- and no tree search is needed
  # either, just a plain listing of $DEP_LIST_DIR's own (flat, small)
  # contents.
  find "$DEP_LIST_DIR" -mindepth 1 -maxdepth 1 -type f -exec rm -f {} + 2>/dev/null || true

  local mvn_out
  if ! mvn_out="$(mvn "${MVN_OPTS[@]}" dependency:list \
        -DincludeGroupIds="$group" -DincludeArtifactIds="$artifact" \
        -Dsort=true "-DoutputFile=$DEP_LIST_DIR_FOR_MVN/"'${project.groupId}__${project.artifactId}.txt' 2>&1)"; then
    echo "ERROR: $coord -- 'mvn dependency:list' failed while resolving this build's own dependency graph:" >&2
    printf '%s\n' "$mvn_out" | sed 's/^/  /' >&2
    OVERALL_FAILED=1
    return
  fi

  local -a result_files=()
  while IFS= read -r found_file; do
    [ -n "$found_file" ] && result_files+=("$found_file")
  done < <(find "$DEP_LIST_DIR" -mindepth 1 -maxdepth 1 -type f 2>/dev/null)

  # Maven exited 0 but wrote NOTHING anywhere -- a distinct failure from
  # "genuinely not a dependency" (below): this means the resolution itself
  # could not be observed at all (an unexpected reactor shape, a build tool
  # problem), never a statement about $coord's own presence in the build.
  # Collapsing this into "not a dependency" would tell a consumer debugging
  # a real tooling problem that their pom.xml is wrong instead.
  if [ "${#result_files[@]}" -eq 0 ]; then
    echo "ERROR: $coord -- could not resolve dependencies: 'mvn dependency:list' exited 0 but wrote no output file for any reactor module -- this is a build/tooling problem, not a statement about whether $coord is a real dependency" >&2
    OVERALL_FAILED=1
    return
  fi

  # Every discovered file is named <groupId>__<artifactId>.txt for the
  # module that produced it -- the artifactId half (after the first "__")
  # doubles as that module's identity for the error messages below, with no
  # dependency on any log-format wording, banner, or filesystem layout.
  local current_module version file_line trimmed result_file base
  local -a seen_modules=() seen_versions=()
  for result_file in "${result_files[@]}"; do
    base="$(basename "$result_file")"
    base="${base%.txt}"
    current_module="${base#*__}"
    while IFS= read -r file_line; do
      trimmed="$(printf '%s' "$file_line" | sed -E 's/^[[:space:]]+//')"
      case "$trimmed" in
        "${group}:${artifact}:"*)
          # dependency:list's own line shape:
          # group:artifact:type:version[:classifier]:scope[ -- extra text]
          # -- the coordinate prefix itself is never colour-escaped
          # (verified empirically), so this parse is sound even under
          # -Dstyle.color=always.
          version="$(printf '%s\n' "$trimmed" | awk -F: '{print $4}' | tr -d '[:space:]')"
          [ -n "$version" ] || continue
          seen_modules+=("$current_module")
          seen_versions+=("$version")
          ;;
      esac
    done < "$result_file"
    rm -f "$result_file"
  done

  if [ "${#seen_versions[@]}" -eq 0 ]; then
    echo "ERROR: $coord is not a dependency of the build resolved from $POM -- add it as a <dependency> first; this tool never invents a version (checked dependency management, BOMs, parent and properties included, via 'mvn dependency:list' itself over every reactor module's own output file, never a text grep of pom.xml)" >&2
    OVERALL_FAILED=1
    return
  fi

  # Every module that resolved this coordinate must agree on ONE version --
  # a genuinely differing version across modules (a dependencyManagement
  # override in one submodule but not another, say) is never silently
  # picked between; it is a hard, named error.
  version="${seen_versions[0]}"
  local i conflict=0
  for i in "${!seen_versions[@]}"; do
    if [ "${seen_versions[$i]}" != "$version" ]; then
      conflict=1
      break
    fi
  done
  if [ "$conflict" = 1 ]; then
    echo "ERROR: $coord resolves to CONFLICTING versions across this reactor -- never guessed between them:" >&2
    for i in "${!seen_versions[@]}"; do
      echo "  ${seen_versions[$i]} (module ${seen_modules[$i]})" >&2
    done
    echo "  fix the dependencyManagement/BOM so every module agrees on one version, then re-run." >&2
    OVERALL_FAILED=1
    return
  fi

  local copy_dir zip_file
  copy_dir="$(mktemp -d)"
  if ! mvn_out="$(mvn "${MVN_OPTS[@]}" dependency:copy \
        -Dartifact="${group}:${artifact}:${version}:zip:agent-layer" \
        -DoutputDirectory="$copy_dir" 2>&1)"; then
    echo "ERROR: $coord:$version has no 'agent-layer' zip artifact available through this build's own repository access ('mvn dependency:copy' failed):" >&2
    printf '%s\n' "$mvn_out" | sed 's/^/  /' >&2
    rm -rf "$copy_dir"
    OVERALL_FAILED=1
    return
  fi

  zip_file="$(find "$copy_dir" -maxdepth 1 -type f -name '*.zip' | head -n1)"
  if [ -z "$zip_file" ] || [ ! -f "$zip_file" ]; then
    echo "ERROR: $coord:$version -- 'mvn dependency:copy' reported success but wrote no .zip file under $copy_dir" >&2
    rm -rf "$copy_dir"
    OVERALL_FAILED=1
    return
  fi

  # Unpack into a scratch dir first, never straight into the target: a
  # failure partway through must never leave a half-replaced tree.
  local extract_dir target_dir
  extract_dir="$(mktemp -d)"
  ( cd "$extract_dir" && jar xf "$zip_file" )
  target_dir="$TARGET_ROOT/$artifact"

  # Layer validation (agent-core Task #658) -- checked BEFORE the zip's
  # contents are ever applied to disk (sync mode) or judged in-sync (--check
  # mode), in both modes alike, so a violation blocks the write and turns
  # --check red without ever touching $target_dir either way.
  if ! validate_layer "$coord" "$version" "$extract_dir"; then
    rm -rf "$extract_dir" "$copy_dir"
    OVERALL_FAILED=1
    return
  fi

  if [ "$CHECK_MODE" = 1 ]; then
    if [ ! -d "$target_dir" ]; then
      echo "DRIFT: $coord:$version -- $target_dir does not exist yet (never synced)" >&2
      OVERALL_FAILED=1
    else
      local diff_out
      diff_out="$(diff -rq "$extract_dir" "$target_dir" 2>&1 || true)"
      if [ -n "$diff_out" ]; then
        echo "DRIFT: $coord:$version -- $target_dir differs from the resolved agent-layer zip:" >&2
        printf '%s\n' "$diff_out" | sed 's/^/  /' >&2
        OVERALL_FAILED=1
      else
        echo "OK: $coord:$version -- $target_dir already matches"
      fi
    fi
    rm -rf "$extract_dir" "$copy_dir"
  else
    rm -rf "$target_dir"
    mkdir -p "$TARGET_ROOT"
    mv "$extract_dir" "$target_dir"
    rm -rf "$copy_dir"
    echo "Synced $coord:$version into $target_dir"
  fi
}

for i in "${!ENTRY_GROUPS[@]}"; do
  sync_one "${ENTRY_GROUPS[$i]}" "${ENTRY_ARTIFACTS[$i]}"
done

if [ "$OVERALL_FAILED" = 1 ]; then
  if [ "$CHECK_MODE" = 1 ]; then
    echo "ERROR: at least one agent-layer artifact is out of sync with $MANIFEST's own '# agent-layers:' line -- see DRIFT lines above; re-run without --check to fix." >&2
  else
    echo "ERROR: at least one agent-layer artifact failed to sync -- see ERROR lines above." >&2
  fi
  exit 1
fi

echo "OK: every agent-layer artifact in $MANIFEST's '# agent-layers:' line is in sync."

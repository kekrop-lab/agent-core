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
# already uses), and `jar` on PATH (this stack layer's own README already
# lists a JDK as a prerequisite; `jar xf` needs nothing this project does not
# already assume, unlike `unzip`, which a bare JDK image does not ship).
#
# agent-core-min-version enforcement (agent-core Task #653): before an
# artifact's zip is ever applied to disk (sync mode) or judged in-sync
# (--check mode), this script reads the `<!-- agent-core-min-version:
# vX.Y.Z -->` marker from the resolved zip's own `index.md` (format and
# position rule: stack/java/agent-layer.md, "Compatibility marker") and, if
# present, compares it against THIS CONSUMER's own agent-core version — the
# `# tag:` line of $MANIFEST, the same pin tooling/instructions-drift.sh
# already relies on. No marker at all: nothing to check. A marker whose
# consumer tag is too low, a malformed/duplicated/misplaced marker (only
# reachable for a layer not built through agent-core's own parent-POM
# packaging check), or a marker present while $MANIFEST carries no parsable
# `# tag:` line at all, are each a named hard error, never silently ignored.
#
# Usage: see usage() below, or run with -h/--help.
# ---------------------------------------------------------------------------
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: agent-layers-sync.sh [--check] [--manifest FILE] [--pom FILE]
                             [--target-root DIR] [--settings FILE]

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
  --pom          Path to the consumer's own root pom.xml. Default: ./pom.xml
  --target-root  Where each artifact unpacks to <target-root>/<artifactId>/.
                 Default: .claude/stack
  --settings     Passed straight through to every `mvn -s <file>` call, for
                 the consumer's own repository/credential configuration.

Absent, or present but empty, `# agent-layers:` line: this feature is off,
exit 0, nothing else happens.

Exit: 0 when every listed artifact is in sync (or the list is absent/empty
or the manifest itself does not exist); non-zero, naming every failing
artifact and why, otherwise. This includes an agent-core-min-version marker
(stack/java/agent-layer.md) whose required minimum this consumer's own
$MANIFEST `# tag:` pin does not meet -- checked before the artifact's zip is
ever applied to disk or judged in-sync, in both modes.
EOF
}

MANIFEST=".claude/instructions.yml"
POM="./pom.xml"
TARGET_ROOT=".claude/stack"
SETTINGS=""
CHECK_MODE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --check) CHECK_MODE=1; shift ;;
    --manifest) MANIFEST="$2"; shift 2 ;;
    --pom) POM="$2"; shift 2 ;;
    --target-root) TARGET_ROOT="$2"; shift 2 ;;
    --settings) SETTINGS="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

MVN_OPTS=(-B -f "$POM")
[ -n "$SETTINGS" ] && MVN_OPTS+=(-s "$SETTINGS")

# ---------------------------------------------------------------------------
# Phase 0 — read the manifest. Absent file, absent line, or an empty line are
# all the same answer: this feature is off, nothing to do, never an error.
# ---------------------------------------------------------------------------
if [ ! -f "$MANIFEST" ]; then
  echo "No $MANIFEST found -- nothing to sync."
  exit 0
fi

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
# the `vX.Y.Z` shape exactly -- check_min_version() below is what turns an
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
[ -f "$POM" ] || { echo "ERROR: pom not found: $POM" >&2; exit 1; }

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

# check_min_version <coord> <version> <indexMdPath> — agent-core Task #653
# (rework round 1, MR !699 review threads). Enforces the
# `agent-core-min-version` marker (stack/java/agent-layer.md, "Compatibility
# marker") against $CONSUMER_TAG (this consumer's own agent-core pin, Phase 0
# above). Detection MIRRORS THE PACKAGING-SIDE VALIDATOR EXACTLY (the
# `agent-layer-package` Groovy execution in this repository's own root
# `pom.xml`, `indexFile.eachLine`) — same tests, same order, on purpose, so
# there is never a case where packaging accepts a layer and this script
# rejects it, or vice versa:
#   * a (whitespace-trimmed) line counts as a marker ATTEMPT only when it
#     STARTS WITH the literal `<!-- agent-core-min-version:` prefix — never
#     a substring match anywhere in the line, so ordinary prose or an
#     unrelated comment that merely mentions the term is never treated as a
#     marker attempt at all (silently ignored, exactly like packaging).
#   * the role table's own boundary is the FIRST (trimmed) line that both
#     STARTS WITH `|` AND ENDS WITH `|` — the same generic shape packaging
#     tests, never a literal match against the canonical
#     `| role | file | when |` header text, so a differently-spaced header
#     (e.g. `|role|file|when|`) still marks the boundary instead of
#     silently disabling the position check.
# No marker-shaped line anywhere in <indexMdPath>: nothing to check,
# success. A marker this script cannot trust — declared more than once, or
# (once exactly one is declared) not matching the required
# `<!-- agent-core-min-version: vX.Y.Z -->` form exactly, or positioned
# at/after the table boundary — is a named hard error, checked in that same
# order packaging itself checks them (duplicate, then format, then
# position); this can only happen for a layer not built through agent-core's
# own parent-POM packaging check (which already rejects all three shapes
# before publish), never silently passed through. Echoes its own ERROR
# line(s) and returns non-zero on any violation; never aborts the whole run
# itself — sync_one's own caller decides that, exactly like every other
# error branch in this file.
check_min_version() {
  local coord="$1" version="$2" index_md="$3"

  [ -f "$index_md" ] || return 0

  local -a marker_lines=() marker_line_nums=()
  local table_started=0 marker_after_table_started=0
  local raw_line trimmed line_no=0

  while IFS= read -r raw_line || [ -n "$raw_line" ]; do
    line_no=$((line_no + 1))
    trimmed="$(printf '%s' "$raw_line" | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')"
    if [[ "$trimmed" == '<!-- agent-core-min-version:'* ]]; then
      marker_lines+=("$trimmed")
      marker_line_nums+=("$line_no")
      [ "$table_started" = 1 ] && marker_after_table_started=1
    elif [[ "$trimmed" == '|'* && "$trimmed" == *'|' ]]; then
      table_started=1
    fi
  done < "$index_md"

  [ "${#marker_lines[@]}" -eq 0 ] && return 0

  if [ "${#marker_lines[@]}" -gt 1 ]; then
    echo "ERROR: $coord:$version -- agent-core-min-version marker declared more than once (${#marker_lines[@]}x) -- at most one is allowed (stack/java/agent-layer.md)" >&2
    return 1
  fi

  local trimmed_marker="${marker_lines[0]}" required_version
  if [[ "$trimmed_marker" =~ ^\<!--\ agent-core-min-version:\ v([0-9]+\.[0-9]+\.[0-9]+)\ --\>$ ]]; then
    required_version="${BASH_REMATCH[1]}"
  else
    echo "ERROR: $coord:$version -- malformed agent-core-min-version marker (expected exactly '<!-- agent-core-min-version: vX.Y.Z -->'): [$trimmed_marker]" >&2
    return 1
  fi

  if [ "$marker_after_table_started" = 1 ]; then
    echo "ERROR: $coord:$version -- agent-core-min-version marker declared AT OR AFTER the role table's own header row (index.md line ${marker_line_nums[0]}), in violation of stack/java/agent-layer.md's position rule: [$trimmed_marker]" >&2
    return 1
  fi

  if [ -z "$CONSUMER_TAG" ]; then
    echo "ERROR: $coord:$version declares agent-core-min-version v$required_version, but $MANIFEST carries no parsable '# tag:' line to compare it against -- fix the manifest (re-run bootstrap.sh, or add one by hand), then re-sync" >&2
    return 1
  fi

  if version_lt "$CONSUMER_TAG" "$required_version"; then
    echo "ERROR: $coord:$version requires agent-core-min-version v$required_version, but this consumer is pinned to agent-core v$CONSUMER_TAG (see $MANIFEST's own '# tag:' line) -- re-vendor agent-core to at least v$required_version, then re-sync this artifact" >&2
    return 1
  fi

  return 0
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

  # agent-core-min-version enforcement (agent-core Task #653) -- checked
  # BEFORE the zip's contents are ever applied to disk (sync mode) or judged
  # in-sync (--check mode), in both modes alike, so a violation blocks the
  # write and turns --check red without ever touching $target_dir either way.
  if ! check_min_version "$coord" "$version" "$extract_dir/index.md"; then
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

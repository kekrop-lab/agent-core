#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# dependency-check — the ONE place the OWASP Dependency-Check Maven command line
# is written down. The vendored `java-dependency-check` CI job
# (.claude/stack/java/ci/dependency-check.yml) calls this script and repeats no
# part of the command, so a CI run and a run on a developer machine cannot drift
# apart: change the invocation here and both change.
#
# What it does: runs the plugin's `aggregate` goal against the Maven project in the
# current directory, prints a GREEN or RED verdict and the path of the HTML report,
# and exits non-zero when the gate fails.
#
# The CVSS gate is passed EXPLICITLY (-DfailBuildOnCVSS=7 below), never left to the
# parent POM: a consumer that opts in without inheriting agent-core-parent would
# otherwise get the plugin's own default of 11, which never fails, and be silently
# green. When agent-core-parent is inherited, its pluginManagement entry carries the
# same value, so the two agree.
#
# Triage is the consumer's decision. This script never creates or edits an entry of
# a suppressions file: a finding is fixed by an upgrade, or suppressed by hand.
#
# Requires: bash (Git Bash on Windows is supported), mvn and a JDK on PATH.
#
# Usage:
#   dependency-check.sh [--settings <file>] [--nvd-key-var <NAME>] [--data-dir <dir>]
#                       [--report-dir <dir>] [--plugin-version <version>]
#                       [-- <extra mvn arguments>]
#
#   --settings <file>          Maven settings file (mvn -s). Env: DEPENDENCY_CHECK_SETTINGS.
#                              Default: none, Maven's own settings resolution applies.
#   --nvd-key-var <NAME>       NAME of the environment variable holding the NVD API key
#                              (the name, never the key). Env: DEPENDENCY_CHECK_NVD_KEY_VAR.
#                              Default: NVD_API_KEY. The variable may be unset: the run
#                              still works, but the first NVD download is slow and rate-limited.
#   --data-dir <dir>           NVD database cache, kept OUTSIDE the working tree. Env:
#                              DEPENDENCY_CHECK_DATA_DIR. Default: the user cache directory
#                              (XDG_CACHE_HOME, else ~/.cache) under agent-core/dependency-check-data.
#   --report-dir <dir>         Where the report is written. Env: DEPENDENCY_CHECK_REPORT_DIR.
#                              Default: target, or <app-root>/target when .claude/instructions.yml
#                              of the current directory records a `# app-root:` line (relative to
#                              the current directory either way).
#   --plugin-version <version> Pin the dependency-check-maven version. Env:
#                              DEPENDENCY_CHECK_PLUGIN_VERSION. Without it the version is the
#                              project's own dependency-check.version property (inherited from
#                              agent-core-parent or redeclared), else DEFAULT_PLUGIN_VERSION below,
#                              the parent's default. Maven is never left to pick the newest release:
#                              13.x rejects every NVD call made without an API key.
#   --                         Everything after it is passed to mvn unchanged (e.g. -f other-pom.xml).
#                              With an application root, both mvn calls get `-f <app-root>/pom.xml`
#                              AFTER these arguments, so an -f given here still wins.
#
# Exit: 0 green (no finding at or above CVSS 7); 1 red (the gate failed); 2 the
# check did not complete (bad usage, no mvn, NVD download failed, ...) — no verdict.
# ---------------------------------------------------------------------------
set -euo pipefail

# The gate value lives here and nowhere else in this script.
CVSS_GATE=7

# Fallback plugin version for a project in which no dependency-check.version resolves (it does not
# inherit agent-core-parent and did not declare the property). It must equal the property of the same
# name in the parent pom.xml: the default is deliberately below the newest 13.x line, because 13.x
# rejects every NVD call made without an API key (observed on 13.0.0).
DEFAULT_PLUGIN_VERSION=12.2.2

usage() {
  sed -n '/^# Usage:/,/^# Exit:/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

die() {
  echo "ERROR: $*" >&2
  exit 2
}

SETTINGS="${DEPENDENCY_CHECK_SETTINGS:-}"
NVD_KEY_VAR="${DEPENDENCY_CHECK_NVD_KEY_VAR:-NVD_API_KEY}"
DATA_DIR="${DEPENDENCY_CHECK_DATA_DIR:-}"
REPORT_DIR="${DEPENDENCY_CHECK_REPORT_DIR:-}"
PLUGIN_VERSION="${DEPENDENCY_CHECK_PLUGIN_VERSION:-}"
EXTRA_ARGS=()

while [ $# -gt 0 ]; do
  case "$1" in
    --settings|--nvd-key-var|--data-dir|--report-dir|--plugin-version)
      [ $# -ge 2 ] || die "$1 needs a value"
      case "$1" in
        --settings) SETTINGS="$2" ;;
        --nvd-key-var) NVD_KEY_VAR="$2" ;;
        --data-dir) DATA_DIR="$2" ;;
        --report-dir) REPORT_DIR="$2" ;;
        --plugin-version) PLUGIN_VERSION="$2" ;;
      esac
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    --) shift; EXTRA_ARGS=("$@"); break ;;
    *) usage >&2; die "unknown argument: $1" ;;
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

# The application root comes from the manifest of the current directory (where the CI job runs), not from node
# tooling: the job image is the project's own. Read before any Maven call; a bad value is "no verdict".
read_app_root ".claude/instructions.yml" || exit 2
if [ -z "$REPORT_DIR" ]; then
  if [ -n "$APP_ROOT" ]; then REPORT_DIR="$APP_ROOT/target"; else REPORT_DIR="target"; fi
fi
# Maven starts in the current directory for every value; only a non-root value adds -f, after the arguments
# given after `--` (two -f: Maven 3.9 uses the first, so a caller's own -f wins).
APP_ROOT_MVN_ARGS=()
[ -z "$APP_ROOT" ] || APP_ROOT_MVN_ARGS=(-f "$APP_ROOT/pom.xml")

command -v mvn >/dev/null 2>&1 || die "mvn not found on PATH"

# A key pasted where a variable NAME belongs would end up in a process list and a
# log; an identifier check refuses it (a real key carries characters no variable name can).
case "$NVD_KEY_VAR" in
  ''|[0-9]*|*[!A-Za-z0-9_]*)
    die "--nvd-key-var must be the NAME of an environment variable (letters, digits, underscore), not its value"
    ;;
esac

if [ -n "$SETTINGS" ] && [ ! -f "$SETTINGS" ]; then
  die "Maven settings file not found: $SETTINGS"
fi

if [ -z "$DATA_DIR" ]; then
  CACHE_BASE="${XDG_CACHE_HOME:-${HOME:-}/.cache}"
  [ -n "${XDG_CACHE_HOME:-}${HOME:-}" ] || die "neither XDG_CACHE_HOME nor HOME is set: pass --data-dir"
  DATA_DIR="$CACHE_BASE/agent-core/dependency-check-data"
fi

# Absolute paths in the form mvn itself understands: on Git Bash `pwd -W` gives a drive-letter
# path, which MSYS never rewrites inside a -D argument; elsewhere plain `pwd` is already native.
abs_dir() {
  mkdir -p "$1"
  (cd "$1" && { pwd -W 2>/dev/null || pwd; })
}
DATA_DIR="$(abs_dir "$DATA_DIR")"
REPORT_DIR="$(abs_dir "$REPORT_DIR")"

if [ -z "${!NVD_KEY_VAR:-}" ]; then
  echo "WARNING: \$$NVD_KEY_VAR is not set: the NVD download runs without an API key: the first one takes over an hour and can be rejected with HTTP 429. Create a free NVD API key and export it under that name." >&2
fi

# Version precedence: explicit flag or variable, then the project's own dependency-check.version
# (an inheriting project, or one that declares the property itself), then the fallback above.
if [ -z "$PLUGIN_VERSION" ]; then
  EVAL_CMD=(mvn -B -q)
  [ -z "$SETTINGS" ] || EVAL_CMD+=(-s "$SETTINGS")
  EVAL_CMD+=(help:evaluate -Dexpression=dependency-check.version -DforceStdout)
  [ "${#EXTRA_ARGS[@]}" -eq 0 ] || EVAL_CMD+=("${EXTRA_ARGS[@]}")
  [ "${#APP_ROOT_MVN_ARGS[@]}" -eq 0 ] || EVAL_CMD+=("${APP_ROOT_MVN_ARGS[@]}")
  # A failed evaluation (no pom, help plugin unreachable) is not an error: the fallback applies. An
  # undefined property prints a placeholder sentence, so only a bare version-shaped token is accepted.
  EVALUATED="$("${EVAL_CMD[@]}" 2>/dev/null | tail -n 1 | tr -d '\r' || true)"
  case "$EVALUATED" in
    ''|[!0-9]*|[0-9]*[!0-9.]*) PLUGIN_VERSION="$DEFAULT_PLUGIN_VERSION"; VERSION_SOURCE="fallback default" ;;
    *) PLUGIN_VERSION="$EVALUATED"; VERSION_SOURCE="the project's dependency-check.version" ;;
  esac
else
  VERSION_SOURCE="explicit setting"
fi
echo "dependency-check: plugin version $PLUGIN_VERSION ($VERSION_SOURCE)"

COORDINATE="org.owasp:dependency-check-maven:$PLUGIN_VERSION:aggregate"

# THE invocation. Gate values are explicit on purpose (see the header).
MVN_CMD=(mvn -B --no-transfer-progress)
[ -z "$SETTINGS" ] || MVN_CMD+=(-s "$SETTINGS")
MVN_CMD+=(
  "$COORDINATE"
  "-DfailBuildOnCVSS=$CVSS_GATE"
  "-DskipTestScope=true"
  "-DnvdApiKeyEnvironmentVariable=$NVD_KEY_VAR"
  "-DdataDirectory=$DATA_DIR"
  "-Dodc.outputDirectory=$REPORT_DIR"
)
[ "${#EXTRA_ARGS[@]}" -eq 0 ] || MVN_CMD+=("${EXTRA_ARGS[@]}")
[ "${#APP_ROOT_MVN_ARGS[@]}" -eq 0 ] || MVN_CMD+=("${APP_ROOT_MVN_ARGS[@]}")

LOG="$(mktemp)"
trap 'rm -f "$LOG"' EXIT

echo "dependency-check: ${MVN_CMD[*]}"
# set -e is off for the pipeline only: a red run exits non-zero by design, and mvn's own exit
# status (PIPESTATUS, not tee's) is what the verdict below is built from.
set +e
"${MVN_CMD[@]}" 2>&1 | tee "$LOG"
RC="${PIPESTATUS[0]}"
set -e

REPORT="$REPORT_DIR/dependency-check-report.html"

if [ "$RC" -eq 0 ]; then
  echo "VERDICT: GREEN - no dependency with a finding of CVSS $CVSS_GATE or higher."
  echo "REPORT: $REPORT"
  exit 0
fi

# Not every non-zero exit is a verdict: a failed NVD download or a broken pom also exits non-zero.
# The plugin's own gate message is what tells the two apart.
if grep -q "CVSS score greater than or equal to" "$LOG"; then
  echo "VERDICT: RED - at least one dependency has a finding of CVSS $CVSS_GATE or higher."
  echo "REPORT: $REPORT"
  exit 1
fi

echo "ERROR: dependency-check did not complete (mvn exit $RC); no verdict. See the output above." >&2
exit 2

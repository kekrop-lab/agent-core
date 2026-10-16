#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# qodana-local — runs the Qodana IDE-inspection gate locally, with the same
# `qodana scan` invocation as the vendored `java-qodana` CI job
# (stack/java/ci/qodana.yml), instead of a hand-copied `docker run` recipe.
#
# Requires: bash, docker on PATH (the Qodana image is run in a container),
# and coreutils + grep + awk + sed. No jq/python/node: the SARIF report is
# read with a small tokenizer so a Java-stack consumer needs nothing extra.
# Works under Git Bash on Windows (see MSYS_NO_PATHCONV below).
#
# Usage:
#   QODANA_IMAGE=<pinned image> qodana-local.sh [options]
#   qodana-local.sh --check-sarif <file>
#
# Options (each also an environment variable; the flag wins):
#   --image <ref>             QODANA_IMAGE      REQUIRED, no default: the
#                             consumer's own pin, the same value as in its CI
#                             configuration. Never a tag or :latest fallback.
#   --baseline <path>         QODANA_BASELINE   optional; threaded to
#                             `qodana scan --baseline` exactly like the CI job,
#                             omitted entirely when empty. A relative path is
#                             resolved against the project directory.
#   --project-dir <dir>       QODANA_PROJECT_DIR  default: current directory.
#   --cache-root <dir>        QODANA_LOCAL_CACHE_ROOT  default:
#                             ${XDG_CACHE_HOME:-$HOME/.cache}/qodana. Cache,
#                             results and JDK directories live in a per-project
#                             subdirectory of it, and it must be outside the
#                             project directory.
#   --maven-settings <file>   QODANA_MAVEN_SETTINGS  optional; mounted read-only
#                             as /root/.m2/settings.xml so a consumer's private
#                             registry credentials/mirrors reach the bootstrap
#                             step. The file is the consumer's; never vendored.
#   --check-sarif <file>      only read a SARIF report and print the verdict;
#                             no docker, no image needed. This is the same step
#                             the full run ends with.
#
# Exit status: 0 green, 1 red, 2 error (a failed analysis, an unreadable
# report, or invalid input). Red and error are therefore distinguishable.
#
# The script reads the consumer's qodana.yaml and baseline and never writes
# either: a deferral is recorded by the consumer, outside this script.
# ---------------------------------------------------------------------------
set -eu

PROG="qodana-local"

die() {
  echo "ERROR: $*" >&2
  exit 2
}

# --- SARIF reading ---------------------------------------------------------
# Tokenizes the JSON (strings, punctuation, scalars) and walks it with a
# depth/key stack, so only runs[].invocations[].exitCode and runs[].results[]
# are looked at; nothing nested deeper (e.g. a property bag with its own
# "results" key) can be miscounted. LC_ALL=C keeps grep byte-oriented, so a
# non-UTF-8 byte in a message cannot abort the scan.
# Prints: "<invocations> <missing-exitCode> <results> <depth-at-end> <codes>".
sarif_summary() {
  LC_ALL=C grep -oE '"([^"\\]|\\.)*"|[][{}:,]|[^][{}:,"[:space:]]+' "$1" | LC_ALL=C awk '
    BEGIN { d = 0; pend = ""; prev = ""; inv = 0; miss = 0; res = 0; codes = "" }
    {
      t = $0
      if (t == "{" || t == "[") {
        d++; nm[d] = pend; pend = ""
        # runs[] is root{runs[ run{ ; run children are at depth 4, their
        # elements at depth 5.
        if (t == "{" && d == 5 && nm[2] == "runs") {
          if (nm[4] == "invocations") { inv++; miss++ }
          else if (nm[4] == "results") { res++ }
        }
      } else if (t == "}" || t == "]") {
        d--; pend = ""
      } else if (t == ",") {
        pend = ""
      } else if (t == ":") {
        pend = prev; gsub(/^"|"$/, "", pend)
      } else if (substr(t, 1, 1) == "\"") {
        prev = t
      } else {
        if (d == 5 && nm[2] == "runs" && nm[4] == "invocations" && pend == "exitCode") {
          codes = codes (codes == "" ? "" : ",") t; miss--
        }
        pend = ""
      }
    }
    END { printf "%d %d %d %d %s\n", inv, miss, res, d, (codes == "" ? "-" : codes) }
  '
}

# check_sarif <file>: prints the verdict line, returns 0 green / 1 red / 2 error.
# The exit codes are read BEFORE the result count is trusted: a failed or
# crashed analysis can leave an empty `results` array that reads exactly like
# a clean scan.
check_sarif() {
  local file="$1" summary inv miss res depth codes code has255
  if [ ! -f "$file" ] || [ ! -r "$file" ]; then
    echo "$PROG: error (SARIF report missing or unreadable: $file)"
    return 2
  fi
  summary="$(sarif_summary "$file")" || summary=""
  if [ -z "$summary" ]; then
    echo "$PROG: error (SARIF report could not be read: $file)"
    return 2
  fi
  read -r inv miss res depth codes <<EOF
$summary
EOF
  if [ "$depth" -ne 0 ]; then
    echo "$PROG: error (SARIF report is not well-formed JSON: $file)"
    return 2
  fi
  if [ "$inv" -eq 0 ]; then
    echo "$PROG: error (SARIF report has no invocations, so no exitCode to trust: $file)"
    return 2
  fi
  if [ "$miss" -ne 0 ]; then
    echo "$PROG: error (an invocation in the SARIF report has no numeric exitCode: $file)"
    return 2
  fi
  has255=0
  for code in $(echo "$codes" | tr ',' ' '); do
    case "$code" in
      0) ;;
      255) has255=1 ;;
      *)
        echo "$PROG: error (analysis failed, SARIF invocation exitCode $code; the $res result(s) are not trustworthy)"
        return 2
        ;;
    esac
  done
  # 255 is the failure-threshold gate result: red, never an execution error.
  if [ "$has255" -eq 1 ]; then
    echo "$PROG: red (failure threshold tripped, exitCode 255, $res finding(s))"
    return 1
  fi
  if [ "$res" -gt 0 ]; then
    echo "$PROG: red ($res finding(s), exitCode 0)"
    return 1
  fi
  echo "$PROG: green (0 findings, exitCode 0)"
  return 0
}

# --- argument parsing --------------------------------------------------------
IMAGE="${QODANA_IMAGE:-}"
BASELINE="${QODANA_BASELINE:-}"
PROJECT_DIR="${QODANA_PROJECT_DIR:-}"
CACHE_ROOT="${QODANA_LOCAL_CACHE_ROOT:-}"
MAVEN_SETTINGS="${QODANA_MAVEN_SETTINGS:-}"
CHECK_ONLY=""

while [ $# -gt 0 ]; do
  case "$1" in
    --image|--baseline|--project-dir|--cache-root|--maven-settings|--check-sarif)
      [ $# -ge 2 ] || die "option $1 needs a value"
      case "$1" in
        --image) IMAGE="$2" ;;
        --baseline) BASELINE="$2" ;;
        --project-dir) PROJECT_DIR="$2" ;;
        --cache-root) CACHE_ROOT="$2" ;;
        --maven-settings) MAVEN_SETTINGS="$2" ;;
        --check-sarif) CHECK_ONLY="$2" ;;
      esac
      shift 2
      ;;
    -h|--help)
      sed -n '3,/^# ----/{/^# ----/!p;}' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *) die "unknown argument: $1" ;;
  esac
done

if [ -n "$CHECK_ONLY" ]; then
  rc=0
  check_sarif "$CHECK_ONLY" || rc=$?
  exit "$rc"
fi

# --- preconditions (all before any docker call) -------------------------------
[ -n "$IMAGE" ] || die "QODANA_IMAGE is not set (pass --image or export QODANA_IMAGE: the same pinned community image as the CI job; there is no default)"
command -v docker >/dev/null 2>&1 || die "docker not found on PATH"

[ -n "$PROJECT_DIR" ] || PROJECT_DIR="$(pwd)"
[ -d "$PROJECT_DIR" ] || die "project directory not found: $PROJECT_DIR"
PROJECT_DIR="$(cd "$PROJECT_DIR" && pwd)"

if [ -z "$CACHE_ROOT" ]; then
  [ -n "${XDG_CACHE_HOME:-}" ] || [ -n "${HOME:-}" ] || die "neither XDG_CACHE_HOME nor HOME is set; pass --cache-root"
  CACHE_ROOT="${XDG_CACHE_HOME:-$HOME/.cache}/qodana"
fi
mkdir -p "$CACHE_ROOT"
CACHE_ROOT="$(cd "$CACHE_ROOT" && pwd)"
case "$CACHE_ROOT/" in
  "$PROJECT_DIR"/*) die "cache root $CACHE_ROOT is inside the project directory $PROJECT_DIR; it must be outside the working tree" ;;
esac

if [ -n "$MAVEN_SETTINGS" ]; then
  [ -f "$MAVEN_SETTINGS" ] || die "Maven settings file not found: $MAVEN_SETTINGS"
fi

# --baseline is a path the container reads; map a project-relative or
# project-absolute path to the in-container mount and refuse anything else
# (a path outside the mount would be invisible to the container).
BASELINE_ARG=""
if [ -n "$BASELINE" ]; then
  case "$BASELINE" in
    "$PROJECT_DIR"/*) BASELINE_ARG="/data/project/${BASELINE#"$PROJECT_DIR"/}" ;;
    /*|[A-Za-z]:*) die "baseline $BASELINE is not inside the project directory $PROJECT_DIR" ;;
    *) BASELINE_ARG="/data/project/${BASELINE#./}" ;;
  esac
  [ -f "$PROJECT_DIR/${BASELINE_ARG#/data/project/}" ] || die "baseline file not found: $BASELINE"
fi

# Per-project directory: basename for readability, a checksum of the full path
# so two checkouts with the same name never share a cache.
SLUG="$(basename "$PROJECT_DIR")-$(printf '%s' "$PROJECT_DIR" | cksum | cut -d' ' -f1)"
WORK="$CACHE_ROOT/$SLUG"
mkdir -p "$WORK/cache" "$WORK/results" "$WORK/jdks"
REPORT="$WORK/results/report/index.html"
SARIF="$WORK/results/qodana.sarif.json"

# A SARIF left by an earlier run would be trusted as this run's result if the
# new run died before writing one.
rm -f "$SARIF"

# --save-report is what makes the browsable report/index.html exist.
# CI_PROJECT_DIR is set inside the container because a consumer's qodana.yaml
# bootstrap step may read it (it is always set in the CI job this mirrors).
# No QODANA_TOKEN: the run stays offline, like the CI job.
SETTINGS_MOUNT=()
if [ -n "$MAVEN_SETTINGS" ]; then
  SETTINGS_MOUNT=(-v "$(cd "$(dirname "$MAVEN_SETTINGS")" && pwd)/$(basename "$MAVEN_SETTINGS"):/root/.m2/settings.xml:ro")
fi
SCAN_ARGS=(--results-dir /data/results --cache-dir /data/cache --save-report)
if [ -n "$BASELINE_ARG" ]; then
  SCAN_ARGS+=(--baseline "$BASELINE_ARG")
fi

# MSYS_NO_PATHCONV=1: under Git Bash, MSYS would rewrite POSIX-looking
# container-side paths in the command line before docker sees them, which
# makes the linter unpack its JBR SDK into the working tree. It is a no-op
# elsewhere.
DOCKER_EXIT=0
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$PROJECT_DIR:/data/project" \
  -v "$WORK/cache:/data/cache" \
  -v "$WORK/results:/data/results" \
  -v "$WORK/jdks:/root/.jdks" \
  ${SETTINGS_MOUNT[@]+"${SETTINGS_MOUNT[@]}"} \
  -e CI_PROJECT_DIR=/data/project \
  "$IMAGE" \
  "${SCAN_ARGS[@]}" || DOCKER_EXIT=$?

# The docker exit status is deliberately not the verdict: the SARIF
# invocations[].exitCode is (255 = threshold tripped is a gate result, not a
# crash). A docker failure that left no SARIF surfaces as the missing-report
# error below.
RC=0
check_sarif "$SARIF" || RC=$?
if [ "$RC" -eq 2 ] && [ "$DOCKER_EXIT" -ne 0 ]; then
  echo "$PROG: docker run exited with status $DOCKER_EXIT"
fi
if [ -f "$REPORT" ]; then
  echo "$PROG: report: $REPORT"
else
  echo "$PROG: report: not produced (expected at $REPORT)"
fi
exit "$RC"

#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# qodana-local — runs the Qodana IDE-inspection gate locally, with the same
# `qodana scan` invocation as the vendored `java-qodana` CI job
# (stack/java/ci/qodana.yml), instead of a hand-copied `docker run` recipe.
#
# The analysed tree is a DISPOSABLE COPY of the working tree, never the live
# directory: the files `git ls-files --cached --others --exclude-standard` lists
# (tracked plus untracked non-ignored), with their current working-tree
# content, so uncommitted edits are analysed while ignored build output
# (target/, ignored .idea files) is not, exactly as in a fresh CI checkout. The
# container mounts only that copy, so the linter cannot write into the live
# tree; the copy is removed on every exit path (success, finding, error,
# interrupt). The project must therefore be a git working tree (else exit 2).
#
# Every run mounts a NEW, EMPTY cache directory as /data/cache, inside the
# per-run directory (outside the working tree), and removes it with the copy on
# every exit path. A cache is never reused and no option keeps one: a warm cache
# can carry an IDE project model naming modules that no longer exist, which
# inflates the module count in the report. The price is a slower run. The
# results directory is overwritten each run, and the JDK directory
# ($WORK/jdks, mounted as /root/.jdks) persists: it holds downloaded JDKs, not a
# project model, so it changes no verdict. A $WORK/cache directory left by an
# earlier version of this script is no longer used or written; it may be deleted
# (the script does not delete it).
#
# Requires: bash, git, tar, docker on PATH (the Qodana image is run in a
# container), and coreutils + grep + awk + sed. No jq/python/node: the SARIF report is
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
#                             resolved against the project directory and must
#                             be a file that lands in the copy (tracked, or
#                             untracked and not ignored).
#   --project-dir <dir>       QODANA_PROJECT_DIR  default: current directory;
#                             must be a git working tree. The cache key is
#                             derived from this real directory.
#   --cache-root <dir>        QODANA_LOCAL_CACHE_ROOT  default:
#                             ${XDG_CACHE_HOME:-$HOME/.cache}/qodana. Results
#                             and JDK directories live in a per-project
#                             subdirectory of it, and it must be outside the
#                             project directory.
#   --maven-settings <file>   QODANA_MAVEN_SETTINGS  optional; mounted read-only
#                             as /root/.m2/settings.xml so a consumer's private
#                             registry credentials/mirrors reach the bootstrap
#                             step. The file is the consumer's; never vendored.
#                             Do NOT pass it when the consumer's qodana.yaml
#                             `bootstrap:` step itself writes
#                             /root/.m2/settings.xml: the read-only mount would
#                             collide with that write. Such a consumer omits this
#                             option and takes its registry credentials and host
#                             from the env file below.
#   --env-file <file>         QODANA_ENV_FILE  optional; passed to `docker run`
#                             as `--env-file <absolute path>` so registry
#                             credentials reach the container. The script never
#                             reads, echoes or logs a value from the file and
#                             never puts one on the command line: only the path
#                             appears. The registry host is one more variable in
#                             this same file (there is no separate host flag).
#                             A missing or unreadable file is refused (exit 2)
#                             before docker runs. The file is the consumer's;
#                             never vendored.
#   --check-sarif <file>      only read a SARIF report and print the verdict;
#                             no docker, no image needed. Reads the finding
#                             count only; it does not check dependency
#                             resolution (use --check-results for the verdict).
#   --check-results <dir>     only read a results directory and print the full
#                             verdict: the dependency-resolution check below,
#                             then the SARIF step on <dir>/qodana.sarif.json.
#                             No docker, no image needed. This is the same step
#                             the full run ends with, and the one the java-qodana
#                             CI job calls on its results directory.
#   --allow-no-libraries      QODANA_ALLOW_NO_LIBRARIES  declare that the project
#                             has no Maven dependency, so an empty library list
#                             is not refused. Takes no value; the variable is
#                             `true`, `false`, empty or unset (any other value
#                             is refused, exit 2), and it is not read when the
#                             flag is given. Off by default. Works in the full
#                             run and with --check-results. It lifts only the
#                             empty-list refusal below.
#
# Exit status: 0 green, 1 red, 2 error (a failed analysis, an unreadable
# report, unresolved dependencies, an empty library list, or invalid input).
# Red and error are therefore distinguishable.
#
# Dependency resolution is checked whenever a SARIF report exists, before the
# finding count is trusted: if the Maven project import left even one library
# unresolved, the verdict is error (exit 2) with a diagnosis naming the number
# of unresolved libraries, whatever the SARIF says, because unresolved symbols
# make the findings (false "unused" by the thousand) and equally an empty result
# list worthless. Signal: <results>/projectStructure/Maven.json, one
# "unresolved": <bool> per library; it turns true on a degraded import
# (reproduced on jetbrains/qodana-jvm-community:2026.2). If that file is missing
# or is not a project model, the verdict is error too ("cannot confirm
# dependency resolution"), never a silent pass. A project model listing no
# library at all is the error verdict too (the Maven import probably failed as a
# whole), unless --allow-no-libraries declares a dependency-free project. The
# check runs on the results directory alone, so the CI job runs this script in
# --check-results mode.
#
# When docker run leaves no SARIF report (exit 2), the script prints one
# diagnosis line with its next step, from what Docker reported about the
# stopped container (State.OOMKilled, State.ExitCode), never a guess:
#   - OOM kill reported: the container hit its own memory ceiling; raise the
#     Docker/VM memory limit (retrying unchanged fails again).
#   - no OOM kill, and the docker run client itself ended by a signal (status
#     above 128) while the container status is not above 128: an external
#     kill; free host memory and retry. A container status above 128 alone
#     does not show who sent the signal, so it is "undetermined".
#   - anything else, or docker inspect unavailable: the cause could not be
#     determined; the raw status and both next steps are printed.
# For that the container runs without --rm, under a unique name, and the script
# removes it itself on every exit path. A run that produces a SARIF prints no
# diagnosis. The exit code stays 2 in every case.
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

# host_path <path>: the form docker must receive for a host-side path. Under Git
# Bash (cygpath on PATH) that is the native Windows path; anywhere else the path
# is returned unchanged, byte for byte. Only a path is ever passed, never a value.
host_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s\n' "$1"
  fi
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

# --- dependency-resolution check (VEN-QOD-11, 12, 16, 17) ----------------------
# A run whose Maven project import left a library unresolved evidences nothing:
# every symbol from that library is unknown to the inspections, so findings
# (thousands of false "unused") AND an empty result list are both untrustworthy.
# Signal, chosen by reproduction on jetbrains/qodana-jvm-community:2026.2 (a
# project whose only dependency could not be downloaded): the project model
# <results-dir>/projectStructure/Maven.json carries one "unresolved": <bool>
# per library, and flips to true for it, while the run still ended with a
# green SARIF (exitCode 0, 0 results). The log line "Roots ... of the library
# 'Maven: ...' ... were not resolved" (log/idea.log) is the same fact in prose;
# the flag is read instead because it is structured data, not message text.
# An import that fails as a whole leaves "libraries": [] with nothing to flag, so
# an empty list is refused too unless ALLOW_NO_LIBRARIES is true.
# Returns 0, printing nothing, when the list passes; prints the error line and
# returns 2 when a library is unresolved, the list is empty and not declared so,
# or the file is missing/unreadable/not a project model (a run that cannot
# confirm resolution is not passed as green).
check_dependencies() {
  local file="$1" n
  if [ ! -f "$file" ] || [ ! -r "$file" ]; then
    echo "$PROG: error (cannot confirm dependency resolution: project model missing or unreadable: $file)"
    return 2
  fi
  # LC_ALL=C: byte-oriented, so a non-UTF-8 byte in a library name cannot abort grep.
  if ! LC_ALL=C grep -q '"libraries"' "$file"; then
    echo "$PROG: error (cannot confirm dependency resolution: no \"libraries\" list in the project model: $file)"
    return 2
  fi
  n="$(LC_ALL=C grep -oE '"unresolved"[[:space:]]*:[[:space:]]*true' "$file" | wc -l | tr -d '[:space:]')"
  if [ "$n" -gt 0 ]; then
    echo "$PROG: error (dependency resolution incomplete: $n Maven librar$([ "$n" -eq 1 ] && echo y || echo ies) unresolved, so the analysis evidences nothing about the code, neither its findings nor their absence. Next step: re-run; the cause is outside the code, typically a registry or network problem during the project import)"
    return 2
  fi
  # Whitespace is dropped first, so the layout of the JSON does not matter. A
  # library name cannot fake the match: a quote inside a string is escaped.
  if [ "$ALLOW_NO_LIBRARIES" != "true" ] &&
    LC_ALL=C tr -d '[:space:]' <"$file" | LC_ALL=C grep -q '"libraries":\[\]'; then
    echo "$PROG: error (cannot confirm dependency resolution: the project model lists no library, so the Maven import probably failed as a whole. Next step: check the import, for example whether the container has /root/.m2/settings.xml; a project with no Maven dependency passes --allow-no-libraries or sets QODANA_ALLOW_NO_LIBRARIES=true)"
    return 2
  fi
  return 0
}

# check_results <results-dir>: the full verdict of a run. When a SARIF report
# exists, dependency resolution is checked BEFORE check_sarif trusts the finding
# count; with no SARIF, check_sarif reports the missing report as before. The
# CI job java-qodana calls this very mode (VEN-QOD-13), so both surfaces share
# one implementation.
check_results() {
  local dir="${1%/}" rc=0
  if [ -f "$dir/qodana.sarif.json" ]; then
    check_dependencies "$dir/projectStructure/Maven.json" || rc=$?
    [ "$rc" -eq 0 ] || return "$rc"
  fi
  check_sarif "$dir/qodana.sarif.json"
}

# --- argument parsing --------------------------------------------------------
IMAGE="${QODANA_IMAGE:-}"
BASELINE="${QODANA_BASELINE:-}"
PROJECT_DIR="${QODANA_PROJECT_DIR:-}"
CACHE_ROOT="${QODANA_LOCAL_CACHE_ROOT:-}"
MAVEN_SETTINGS="${QODANA_MAVEN_SETTINGS:-}"
ENV_FILE="${QODANA_ENV_FILE:-}"
CHECK_ONLY=""
CHECK_MODE=""
ALLOW_NO_LIBRARIES=""

while [ $# -gt 0 ]; do
  case "$1" in
    --allow-no-libraries)
      ALLOW_NO_LIBRARIES=true
      shift
      ;;
    --image|--baseline|--project-dir|--cache-root|--maven-settings|--env-file|--check-sarif|--check-results)
      [ $# -ge 2 ] || die "option $1 needs a value"
      case "$1" in
        --image) IMAGE="$2" ;;
        --baseline) BASELINE="$2" ;;
        --project-dir) PROJECT_DIR="$2" ;;
        --cache-root) CACHE_ROOT="$2" ;;
        --maven-settings) MAVEN_SETTINGS="$2" ;;
        --env-file) ENV_FILE="$2" ;;
        --check-sarif) CHECK_ONLY="$2"; CHECK_MODE=sarif ;;
        --check-results) CHECK_ONLY="$2"; CHECK_MODE=results ;;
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

# The flag wins, so the variable is read (and validated) only without it.
if [ -z "$ALLOW_NO_LIBRARIES" ]; then
  case "${QODANA_ALLOW_NO_LIBRARIES:-}" in
    true) ALLOW_NO_LIBRARIES=true ;;
    ""|false) ALLOW_NO_LIBRARIES=false ;;
    *) die "QODANA_ALLOW_NO_LIBRARIES must be true, false or empty, got: $QODANA_ALLOW_NO_LIBRARIES" ;;
  esac
fi

if [ -n "$CHECK_ONLY" ]; then
  rc=0
  if [ "$CHECK_MODE" = "results" ]; then
    check_results "$CHECK_ONLY" || rc=$?
  else
    check_sarif "$CHECK_ONLY" || rc=$?
  fi
  exit "$rc"
fi

# --- preconditions (all before any docker call) -------------------------------
[ -n "$IMAGE" ] || die "QODANA_IMAGE is not set (pass --image or export QODANA_IMAGE: the same pinned community image as the CI job; there is no default)"
command -v docker >/dev/null 2>&1 || die "docker not found on PATH"

[ -n "$PROJECT_DIR" ] || PROJECT_DIR="$(pwd)"
[ -d "$PROJECT_DIR" ] || die "project directory not found: $PROJECT_DIR"
PROJECT_DIR="$(cd "$PROJECT_DIR" && pwd)"
# The disposable copy is built from `git ls-files`, so a directory git does not
# know cannot be scanned.
command -v git >/dev/null 2>&1 || die "git not found on PATH (needed to build the disposable copy)"
git -C "$PROJECT_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "project directory is not a git working tree: $PROJECT_DIR (the analysed copy is built with git ls-files)"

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
# Readability is tested (-r), the file is never opened here: its values are
# secrets and nothing of them may reach this script's output.
if [ -n "$ENV_FILE" ]; then
  { [ -f "$ENV_FILE" ] && [ -r "$ENV_FILE" ]; } || die "env file not found or not readable: $ENV_FILE"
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
mkdir -p "$WORK/results" "$WORK/jdks"
REPORT="$WORK/results/report/index.html"
SARIF="$WORK/results/qodana.sarif.json"

# --- disposable copy -----------------------------------------------------------
# Everything per-run lives in one unique directory under the per-project work
# directory (outside the working tree, checked above): the copy, the file lists
# and the tar archive. cleanup() removes it on every exit path. Extend
# cleanup() for any further per-run resource; do not add a second EXIT trap.
# The directory is unique per run so a concurrent run of the same project can
# never delete this run's mounted copy.
RUN_DIR=""
CONTAINER=""
cleanup() {
  if [ -n "$CONTAINER" ]; then
    docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  fi
  [ -z "$RUN_DIR" ] || rm -rf "$RUN_DIR" 2>/dev/null || true
}
# Bash runs the EXIT trap on INT/TERM too (measured: tests/qodana-local.test.sh
# SIGTERM cases), so this one trap covers every exit path but SIGKILL.
trap cleanup EXIT
# Directories a hard-killed (SIGKILL) run left behind: a day old is far past
# any live run.
find "$WORK" -maxdepth 1 -name 'run.*' -type d -mtime +0 -exec rm -rf {} + 2>/dev/null || true

RUN_DIR="$(mktemp -d "$WORK/run.XXXXXX")" || die "could not create a work directory under $WORK"
COPY="$RUN_DIR/copy"
mkdir -p "$COPY"
# Fresh, empty cache for this run only; removed with RUN_DIR by cleanup().
CACHE_DIR="$RUN_DIR/cache"
mkdir "$CACHE_DIR" || die "could not create the cache directory $CACHE_DIR"
# Every stage is its own command, so a failure of any one is fatal: a pipe
# would report only its last stage and Qodana could scan an empty or partial
# copy and end green.
# git's list is NUL-separated, so any name is read safely; the list handed to
# tar is newline-separated because BusyBox tar (Alpine) has no --null. A name
# containing a newline is therefore refused, not mis-copied.
git -C "$PROJECT_DIR" ls-files -z --cached --others --exclude-standard >"$RUN_DIR/all.list" ||
  die "git ls-files failed in $PROJECT_DIR; the disposable copy cannot be built"
# A tracked file deleted in the working tree is still listed by --cached; skip
# it rather than let tar fail. -e is false for a dangling symlink, so test -L too.
while IFS= read -r -d '' f; do
  case "$f" in
    *$'\n'*) die "a file name containing a newline cannot be copied: $f" ;;
  esac
  if [ -e "$PROJECT_DIR/$f" ] || [ -L "$PROJECT_DIR/$f" ]; then
    # The ./ prefix keeps GNU tar from reading a name such as -x or --foo as
    # an option; GNU, bsdtar and BusyBox tar all accept it.
    printf './%s\n' "$f"
  fi
done <"$RUN_DIR/all.list" >"$RUN_DIR/copy.list" ||
  die "could not filter the file list for the disposable copy"
# --no-recursion: the list is exact (a submodule path is copied as an empty
# directory, not with its whole tree, ignored files included).
tar -C "$PROJECT_DIR" --no-recursion -T "$RUN_DIR/copy.list" -cf "$RUN_DIR/copy.tar" ||
  die "could not archive the files of $PROJECT_DIR for the disposable copy"
tar -C "$COPY" -xf "$RUN_DIR/copy.tar" ||
  die "could not extract the disposable copy of $PROJECT_DIR"
rm -f "$RUN_DIR/copy.tar" "$RUN_DIR/all.list" "$RUN_DIR/copy.list"
if [ -n "$BASELINE_ARG" ] && [ ! -f "$COPY/${BASELINE_ARG#/data/project/}" ]; then
  die "baseline $BASELINE is not tracked by git and is ignored, so it is not in the analysed copy"
fi

# A SARIF left by an earlier run would be trusted as this run's result if the
# new run died before writing one.
rm -f "$SARIF"
# Same for the project model: a Maven.json left by an earlier (healthy) run
# would vouch for dependency resolution of this one.
rm -rf "$WORK/results/projectStructure"

# --save-report is what makes the browsable report/index.html exist.
# CI_PROJECT_DIR is set inside the container because a consumer's qodana.yaml
# bootstrap step may read it (it is always set in the CI job this mirrors).
# No QODANA_TOKEN: the run stays offline, like the CI job.
SETTINGS_MOUNT=()
if [ -n "$MAVEN_SETTINGS" ]; then
  SETTINGS_MOUNT=(-v "$(host_path "$(cd "$(dirname "$MAVEN_SETTINGS")" && pwd)/$(basename "$MAVEN_SETTINGS")"):/root/.m2/settings.xml:ro")
fi
ENV_FILE_ARG=()
if [ -n "$ENV_FILE" ]; then
  # Absolute path, as for --maven-settings; only the path reaches docker.
  ENV_FILE_ARG=(--env-file "$(host_path "$(cd "$(dirname "$ENV_FILE")" && pwd)/$(basename "$ENV_FILE")")")
fi
SCAN_ARGS=(--results-dir /data/results --cache-dir /data/cache --save-report)
if [ -n "$BASELINE_ARG" ]; then
  SCAN_ARGS+=(--baseline "$BASELINE_ARG")
fi

# MSYS_NO_PATHCONV=1: under Git Bash, MSYS would rewrite POSIX-looking
# container-side paths in the command line before docker sees them, which
# makes the linter unpack its JBR SDK into the working tree. It is a no-op
# elsewhere. With conversion off, docker.exe also receives host paths verbatim,
# and an MSYS-form one (/tmp/..., /c/...) is wrong for it: --env-file is opened
# by the docker CLI on the Windows filesystem, and a -v source under an
# MSYS-only root is resolved inside the Docker Desktop VM (an empty directory).
# So every host-side path below goes through host_path explicitly.
DOCKER_EXIT=0
# No --rm: the stopped container must still exist for docker inspect below. It
# is named so cleanup() can find and remove it, on every exit path.
CONTAINER="qodana-local-$$-${RANDOM:-0}"
MSYS_NO_PATHCONV=1 docker run --name "$CONTAINER" \
  -v "$(host_path "$COPY"):/data/project" \
  -v "$(host_path "$CACHE_DIR"):/data/cache" \
  -v "$(host_path "$WORK/results"):/data/results" \
  -v "$(host_path "$WORK/jdks"):/root/.jdks" \
  ${SETTINGS_MOUNT[@]+"${SETTINGS_MOUNT[@]}"} \
  ${ENV_FILE_ARG[@]+"${ENV_FILE_ARG[@]}"} \
  -e CI_PROJECT_DIR=/data/project \
  "$IMAGE" \
  "${SCAN_ARGS[@]}" || DOCKER_EXIT=$?

# The docker exit status is deliberately not the verdict: the SARIF
# invocations[].exitCode is (255 = threshold tripped is a gate result, not a
# crash). A docker failure that left no SARIF surfaces as the missing-report
# error below.
RC=0
check_results "$WORK/results" || RC=$?
if [ "$RC" -eq 2 ] && [ "$DOCKER_EXIT" -ne 0 ]; then
  echo "$PROG: docker run exited with status $DOCKER_EXIT"
fi
# Diagnosis only when no SARIF exists. It states what Docker reported about the
# stopped container (read before the EXIT trap removes it), nothing more.
if [ ! -f "$SARIF" ]; then
  INSPECT="$(docker inspect --format '{{.State.OOMKilled}} {{.State.ExitCode}}' "$CONTAINER" 2>/dev/null)" || INSPECT=""
  OOM_STATE=""
  CONTAINER_EXIT=""
  read -r OOM_STATE CONTAINER_EXIT <<EOF || true
$INSPECT
EOF
  case "$OOM_STATE:$CONTAINER_EXIT" in
    true:[0-9]*|false:[0-9]*) ;;
    *) OOM_STATE=""; CONTAINER_EXIT="" ;;
  esac
  if [ "$OOM_STATE" = "true" ]; then
    echo "$PROG: diagnosis: container OOM-killed (Docker reports State.OOMKilled true, container exit status $CONTAINER_EXIT): it hit its own memory ceiling. Next step: raise the Docker/VM memory limit; retrying unchanged will fail again."
  elif [ "$OOM_STATE" = "false" ] && [ "$DOCKER_EXIT" -gt 128 ] && [ "$CONTAINER_EXIT" -le 128 ]; then
    # Observed: the docker run client ended by a signal while the container
    # itself did not (no OOM kill, status not above 128). A container status
    # above 128 is NOT enough: it does not show who sent the signal.
    echo "$PROG: diagnosis: external kill (the docker run client ended by a signal, status $DOCKER_EXIT; Docker reports no OOM kill and container exit status $CONTAINER_EXIT). Next step: free host memory and retry."
  else
    echo "$PROG: diagnosis: cause could not be determined (docker run status $DOCKER_EXIT; container state: ${INSPECT:-not available from docker inspect}). Next steps: if the container hit its memory ceiling, raise the Docker/VM memory limit; if it was killed from outside, free host memory and retry."
  fi
fi
if [ -f "$REPORT" ]; then
  echo "$PROG: report: $REPORT"
else
  echo "$PROG: report: not produced (expected at $REPORT)"
fi
exit "$RC"

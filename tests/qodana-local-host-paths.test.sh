#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Regression oracle for stack/java/tooling/qodana-local.sh (Task #919, parent
# Issue #918): under Git Bash on Windows the script ran docker with
# MSYS_NO_PATHCONV=1 and handed it host paths in MSYS form (/tmp/..., /c/...).
# docker.exe then failed to open `--env-file /tmp/x.env` and resolved a `-v`
# source under /tmp inside the Docker Desktop VM (an empty directory). Every
# host-side path docker receives (the --env-file value and the source half of
# every -v mount) must therefore go through `cygpath -w` when cygpath exists,
# and stay byte-identical when it does not.
#
# Fakes: a `cygpath` mapping /x to C:\fake\x, and a `docker` recording its
# argv one argument per line. Case 1 has the fake cygpath first on PATH, case 2
# a PATH with no cygpath at all (tools re-exposed through wrappers, so a real
# MSYS cygpath further down PATH cannot leak in).
#
# Separate file from tests/qodana-local.test.sh so the bug has its own
# (test file, fact) pair. Deliberately at the repository ROOT, outside every
# vendored layer. Runs against the WORKING TREE copy of the script (override
# with QODANA_LOCAL_SCRIPT). Picked up by the `tests-core` CI job; needs bash,
# git, tar, find, grep, awk, sed, cksum only.
#
# Usage: bash tests/qodana-local-host-paths.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero with the failed cases.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-QOD-14 - `qodana-local.sh` passes a consumer's env file to the container as `docker run --env-file <absolute path>`, and never touches its values
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SUBJECT="${QODANA_LOCAL_SCRIPT:-$REPO_ROOT/stack/java/tooling/qodana-local.sh}"
[ -f "$SUBJECT" ] || { echo "ERROR: qodana-local.sh not found at $SUBJECT" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/qodana-hostpath-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}
assert_contains() { # name haystack needle
  case "$2" in *"$3"*) ;; *) fail "$1" "expected output to contain '$3', got: $2" ;; esac
}

# Fake cygpath: /x -> C:\fake\x (slashes flipped), the shape `cygpath -w` yields.
FAKE_CYG="$WORK_DIR/fakecyg"
mkdir -p "$FAKE_CYG"
cat >"$FAKE_CYG/cygpath" <<'STUB'
#!/bin/sh
[ "$1" = "-w" ] || { echo "fake cygpath: only -w is supported" >&2; exit 1; }
printf 'C:\\fake%s\n' "$2" | sed 's|/|\\|g'
STUB
chmod +x "$FAKE_CYG/cygpath"

# Fake docker: records `run` argv one argument per line, plus the variable the
# script sets for it. The results mount source is a converted path the stub
# cannot open, so no SARIF is written: the script ends in its error verdict,
# which is fine, only the recorded argv is asserted.
FAKE_DOCKER="$WORK_DIR/fakedocker"
mkdir -p "$FAKE_DOCKER"
cat >"$FAKE_DOCKER/docker" <<'STUB'
#!/bin/sh
case "$1" in
  run) ;;
  *) exit 1 ;;
esac
{ echo "MSYS_NO_PATHCONV=${MSYS_NO_PATHCONV:-}"; for a in "$@"; do echo "ARG=$a"; done; } >"$FAKE_LOG"
exit 0
STUB
chmod +x "$FAKE_DOCKER/docker"

# A PATH without cygpath: wrappers for every tool the script needs, resolved
# from the current PATH, in one directory that is the whole PATH of case 2.
NOCYG="$WORK_DIR/nocyg"
mkdir -p "$NOCYG"
for t in bash sh git tar find grep awk sed cksum cut tr wc mkdir rm mktemp basename dirname cat sort cp head tail date sleep env ls; do
  real="$(command -v "$t" 2>/dev/null || true)"
  case "$real" in
    /*) printf '#!/bin/sh\nexec "%s" "$@"\n' "$real" >"$NOCYG/$t"; chmod +x "$NOCYG/$t" ;;
  esac
done
cp "$FAKE_DOCKER/docker" "$NOCYG/docker"
BASH_BIN="$(command -v bash)"

# Project (a git tree), env file, Maven settings, cache root.
PROJ="$WORK_DIR/proj"
mkdir -p "$PROJ"
git -C "$PROJ" init -q
echo x >"$PROJ/a.txt"
mkdir -p "$WORK_DIR/in" "$WORK_DIR/cache"
printf 'REGISTRY_TOKEN=hostpath-sentinel\n' >"$WORK_DIR/in/reg.env"
echo "<settings/>" >"$WORK_DIR/in/settings.xml"
IN_ABS="$(cd "$WORK_DIR/in" && pwd)"
CACHE_ABS="$(cd "$WORK_DIR/cache" && pwd)"

# conv <mode> <path>: what the script must hand docker for a host path.
conv() {
  if [ "$1" = fake ]; then printf 'C:\\fake%s' "$2" | sed 's|/|\\|g'; else printf '%s' "$2"; fi
}

run_case() { # <mode: fake|none>
  local mode="$1" path_val log slug_dir copy_src cache_src rc=0
  FAKE_LOG="$WORK_DIR/argv.$mode"
  export FAKE_LOG
  rm -f "$FAKE_LOG"
  rm -rf "$CACHE_ABS"/*
  if [ "$mode" = fake ]; then
    path_val="$FAKE_CYG:$FAKE_DOCKER:$PATH"
  else
    path_val="$NOCYG"
  fi
  # A non-normalised input path: docker must get the resolved absolute one.
  PATH="$path_val" QODANA_IMAGE=fake/image:1 "$BASH_BIN" "$SUBJECT" \
    --project-dir "$PROJ" --cache-root "$CACHE_ABS" \
    --maven-settings "$IN_ABS/../in/settings.xml" --env-file "$IN_ABS/../in/reg.env" \
    >"$WORK_DIR/out.$mode" 2>&1 || rc=$?
  if [ ! -f "$FAKE_LOG" ]; then
    fail "$mode: docker run reached" "no argv recorded; script output: $(cat "$WORK_DIR/out.$mode")"
    return 0
  fi
  log="$(cat "$FAKE_LOG")"
  slug_dir="$(ls -d "$CACHE_ABS"/*/ | head -n 1)"
  slug_dir="${slug_dir%/}"

  assert_contains "$mode: MSYS_NO_PATHCONV kept" "$log" "MSYS_NO_PATHCONV=1"
  assert_contains "$mode: --env-file value" "$log" "ARG=--env-file
ARG=$(conv "$mode" "$IN_ABS/reg.env")"
  assert_contains "$mode: maven settings source" "$log" "ARG=$(conv "$mode" "$IN_ABS/settings.xml"):/root/.m2/settings.xml:ro"
  assert_contains "$mode: results source" "$log" "ARG=$(conv "$mode" "$slug_dir/results"):/data/results"
  assert_contains "$mode: jdks source" "$log" "ARG=$(conv "$mode" "$slug_dir/jdks"):/root/.jdks"
  # Copy and cache live in a per-run directory with a random name: check the
  # converted prefix; the container half is fixed.
  copy_src="$(printf '%s\n' "$log" | sed -n 's/^ARG=\(.*\):\/data\/project$/\1/p')"
  cache_src="$(printf '%s\n' "$log" | sed -n 's/^ARG=\(.*\):\/data\/cache$/\1/p')"
  case "$copy_src" in "$(conv "$mode" "$slug_dir")"*) ;; *) fail "$mode: copy source" "got '$copy_src'" ;; esac
  case "$cache_src" in "$(conv "$mode" "$slug_dir")"*) ;; *) fail "$mode: cache source" "got '$cache_src'" ;; esac
  # Container-side values stay POSIX.
  assert_contains "$mode: container env CI_PROJECT_DIR" "$log" "ARG=CI_PROJECT_DIR=/data/project"
  # VEN-QOD-14: only the path reaches docker and the output, never a value.
  case "$log$(cat "$WORK_DIR/out.$mode")" in
    *hostpath-sentinel*) fail "$mode: env value leaked" "sentinel found in argv or output" ;;
  esac
}

run_case fake
run_case none

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILED: $FAIL_COUNT case(s)$FAILURES" >&2
  exit 1
fi
echo "OK: qodana-local.sh converts host paths for docker with cygpath -w (--env-file and every -v source) and leaves them unchanged without cygpath (VEN-QOD-14)"

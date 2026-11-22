#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for fact VEN-WIRE-13: the two CI jobs bootstrap.sh GENERATES (`instructions-drift`,
# `sync-instructions`) run on the base image (`image: $AGENT_CORE_BASE_IMAGE`) and install nothing, and the
# Dockerfile of that image (scripts/docker/agent-core-base/Dockerfile) holds every package the script each job runs declares
# in its `# apk-deps:` header line. Origin: a script once gained a hard `git` dependency while its generated job's
# own package list still said only `coreutils`; this file is the mechanism that keeps the script's declared needs and
# the image apart from drifting silently.
#
# DECISIONS (recorded here, not re-litigated):
#
#   1. STATIC COMPARISON, NOT A DOCKER RUN. The oracle reads the Dockerfile text and the script headers and compares
#      them; it never boots the image. A package a script declares but the Dockerfile does not install is a failure,
#      a package the image holds beyond the declared ones is not (other jobs run on the base image too).
#
#   2. THE SCRIPT IS THE SOURCE of its declared dependency set (the machine-readable `# apk-deps:` line in
#      tooling/instructions-drift.sh and tooling/sync-instructions.sh); the Dockerfile is the other side. Both are
#      extracted from the REAL files by anchor, every run - never from a pasted copy.
#
#   3. SCOPE: ONLY THE TWO JOBS bootstrap.sh GENERATES. The jobs of the layer fragments are covered by
#      tests/layer-ci-node-image.test.sh and tests/ci-tool-images.test.sh.
#
# `nodejs` is the apk name of Node; the base image takes Node from its `FROM node:<version>-alpine` line, so that
# FROM line satisfies a declared `nodejs`.
#
# Needs only sh + busybox-shipped grep/sed/awk/sort/cut/tr/mktemp. No bash, no docker, no network, no token.
#
# Usage: sh tests/generated-ci-job-deps.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-WIRE-13 (each fixed job runs on the base image and installs nothing; the image holds what the script declares)

# Execution-evidence marker: records that this file started running, before anything else.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP="$REPO_ROOT/bootstrap.sh"
DRIFT_SCRIPT="$REPO_ROOT/tooling/instructions-drift.sh"
SYNC_SCRIPT="$REPO_ROOT/tooling/sync-instructions.sh"
BASE_DOCKERFILE="$REPO_ROOT/scripts/docker/agent-core-base/Dockerfile"

for f in "$BOOTSTRAP" "$DRIFT_SCRIPT" "$SYNC_SCRIPT" "$BASE_DOCKERFILE"; do
  [ -f "$f" ] || { echo "ERROR: $f not found" >&2; exit 1; }
done

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/generated-ci-job-deps-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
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
  fail "$1" "expected [$2], got [$3]"
}

assert_contains() {
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  fail "$1" "expected [$3] among: $2"
}

# job_lines <file> <anchor-literal> <window-lines>: the window after the anchor line (the generated job's echo lines).
job_lines() {
  JL_START="$(grep -n -F "$2" "$1" | head -1 | cut -d: -f1)"
  if [ -z "$JL_START" ]; then
    echo "ERROR: anchor [$2] not found in $1" >&2
    exit 1
  fi
  sed -n "${JL_START},$((JL_START + $3))p" "$1"
}

# image_packages <Dockerfile>: one package per line, sorted: every word after `apk add` (flags dropped) on the
# RUN lines, plus `nodejs` when the image is `FROM node:`.
image_packages() {
  {
    # A RUN continued with a trailing backslash is joined into one line first.
    awk '{ if (sub(/\\$/, "")) { printf "%s ", $0 } else { print } }' "$1" \
      | sed -n 's/^RUN .*apk add[[:space:]]*\(.*\)$/\1/p' | tr ' ' '\n' | sed '/^-/d; /^$/d'
    if grep -q '^FROM node:' "$1"; then echo nodejs; fi
  } | sort -u
}

# declared_apk_deps <script-file>: the `# apk-deps:` header line as one package per line, sorted.
declared_apk_deps() {
  DAD_LINE="$(grep '^# apk-deps:' "$1" | head -1)"
  if [ -z "$DAD_LINE" ]; then
    echo "ERROR: no '# apk-deps:' header line found in $1" >&2
    exit 1
  fi
  printf '%s\n' "$DAD_LINE" | sed 's/^# apk-deps: *//' | tr ',' '\n' | sed 's/^ *//; s/ *$//; /^$/d' | sort -u
}

# missing_from_image <image pkgs> <declared pkgs>: the declared packages the image lacks, one per line.
missing_from_image() {
  printf '%s\n' "$1" > "$WORK_DIR/.img"
  printf '%s\n' "$2" > "$WORK_DIR/.decl"
  awk 'NR==FNR{seen[$0]=1;next} !($0 in seen)' "$WORK_DIR/.img" "$WORK_DIR/.decl"
}

IMAGE_PKGS="$(image_packages "$BASE_DOCKERFILE")"

# Cases 1 and 2: each generated job runs on the variable, installs nothing, and the image has what its script declares.
for case_def in "instructions-drift:$DRIFT_SCRIPT" "sync-instructions:$SYNC_SCRIPT"; do
  job="${case_def%%:*}"
  script="${case_def#*:}"
  lines="$(job_lines "$BOOTSTRAP" "echo \"$job:\"" 10)"
  assert_contains "$job runs on the base image variable" "$lines" 'image: \$AGENT_CORE_BASE_IMAGE'
  case "$lines" in
    *"apk add"*) fail "$job installs nothing" "the generated job still has an apk add line" ;;
  esac
  missing="$(missing_from_image "$IMAGE_PKGS" "$(declared_apk_deps "$script")")"
  assert_eq "$job: the base image holds every declared package" "" "$missing"
done

# Case 3 (the historical defect on synthetic fixtures): a Dockerfile without git for a script declaring coreutils, git
# is detected and names git.
FAKE_DOCKERFILE="$WORK_DIR/Dockerfile"
{
  echo 'FROM alpine:3.20'
  echo 'RUN apk add --no-cache coreutils'
} > "$FAKE_DOCKERFILE"
FAKE_SCRIPT="$WORK_DIR/fake.sh"
{
  echo '#!/bin/sh'
  echo '# apk-deps: coreutils, git'
} > "$FAKE_SCRIPT"
fake_missing="$(missing_from_image "$(image_packages "$FAKE_DOCKERFILE")" "$(declared_apk_deps "$FAKE_SCRIPT")")"
assert_eq "case-history: the missing package is named" "git" "$fake_missing"

# Case 4: a Dockerfile that installs a superset passes (the image may hold more).
{
  echo 'FROM alpine:3.20'
  echo 'RUN apk add --no-cache bash git \'
  echo '    coreutils curl'
} > "$FAKE_DOCKERFILE"
assert_eq "an image with more packages than declared passes" "" "$(missing_from_image "$(image_packages "$FAKE_DOCKERFILE")" "$(declared_apk_deps "$FAKE_SCRIPT")")"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: bootstrap.sh's generated instructions-drift/sync-instructions jobs run on \$AGENT_CORE_BASE_IMAGE with no apk add, the base image Dockerfile holds every package the two scripts declare in their apk-deps lines, and the oracle catches a Dockerfile without git for a script declaring it"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1

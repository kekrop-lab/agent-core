#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# End-to-end oracle for the opt-in container layer as handled by bootstrap.sh: REAL
# `bootstrap.sh --tag HEAD --source <fixture repo>` runs against scratch consumer repositories, the fixture
# source carrying the REAL core (with the template core/ci/container-image-build.yml) and the REAL stack/container layer of this working tree. The template's own command line
# is tests/container-layer.test.sh; this file keeps to what only a real run shows: two full runs.
#
# Facts covered (docs/vendoring/container-layer.md):
#   VEN-CTR-1   the template is a file of core and is spliced into the managed block of .gitlab-ci.yml of every consumer,
#               the layer selected or not; selected through --layers the layer lands its documentation (index.md,
#               README.md) and no second copy of the template; a consumer that does not select it receives none of
#               its text but still has the hidden job
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core-coreutils CI job
# (the drift guard needs GNU sha256sum). Needs bash, git, node and GNU coreutils on PATH; no network.
#
# Usage: bash tests/container-layer-bootstrap.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
SHA_VERSION_TEXT="$(sha256sum --version 2>&1 || true)"
case "$SHA_VERSION_TEXT" in *GNU*) true ;; *) false ;; esac \
  || { echo "ERROR: GNU coreutils sha256sum required (the drift guard runs sha256sum -c --strict)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/container-layer-bootstrap-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }
exists() { [ -e "$1" ] && echo yes || echo no; }

# The shared fixture source (core, tooling, a few role layers) plus the REAL container layer.
SRC="$WORK_DIR/src"
make_role_source "$SRC"
cp -R "$REPO_ROOT/stack/container" "$SRC/stack/container"
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "container layer"

new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
# run <target> [bootstrap args...]: sets OUT and RC; the caller asserts.
run() {
  local t="$1"
  shift
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$t" --tag HEAD --source "$SRC" "$@" 2>&1)" || RC=$?
}
drift() { ( cd "$1" && sh .claude/tooling/instructions-drift.sh 2>&1 ); }

# ---- selected: the layer lands and its fragment is spliced (VEN-CTR-1) ---------------------------------
new_target with
run "$T" --layers stack/container
assert_eq "selected: bootstrap exits 0" "0" "$RC"
for f in index.md README.md; do
  assert_eq "selected: .claude/stack/container/$f lands" "yes" "$(exists "$T/.claude/stack/container/$f")"
done
CI_TEXT="$(cat "$T/.gitlab-ci.yml")"
assert_eq "selected: the layer ships no second copy of the template" "no" "$(exists "$T/.claude/stack/container/ci")"
assert_eq "selected: the template is a file of core, vendored once" "yes" "$(exists "$T/.claude/ci/container-image-build.yml")"
assert_eq "selected: the hidden job is defined exactly once in .gitlab-ci.yml" "1" "$(grep -c '^\.container-image-build:' "$T/.gitlab-ci.yml")"
assert_has "selected: hidden job spliced into .gitlab-ci.yml" "$CI_TEXT" ".container-image-build:"
assert_has "selected: builder pin spliced" "$CI_TEXT" "martizih/kaniko:v1.29.1-debug"
BLOCK="$(awk '/>>> agent-core managed block/ {b=1} b {print} /<<< agent-core managed block/ {b=0}' "$T/.gitlab-ci.yml")"
assert_has "selected: the job sits inside the managed block" "$BLOCK" ".container-image-build:"
assert_has "selected: drift guard is green" "$(drift "$T")" "OK"

# ---- not selected: none of its text (VEN-CTR-1) --------------------------------------------------------
new_target without
run "$T" --layers stack/fixplain
assert_eq "not selected: bootstrap exits 0" "0" "$RC"
assert_eq "not selected: no .claude/stack/container" "no" "$(exists "$T/.claude/stack/container")"
assert_eq "not selected: the template still reaches the consumer through core (the shipped build jobs extend it)" "1" "$(grep -c '^\.container-image-build:' "$T/.gitlab-ci.yml")"
assert_has "not selected: the base image build job extends it" "$(cat "$T/.gitlab-ci.yml")" "extends: .container-image-build"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT container-layer bootstrap case(s)" >&2
  exit 1
fi
echo "OK: container layer bootstrap - the template of core is spliced into the managed block once, selected or not; the selected layer lands its documentation and no second copy; an unselected layer leaves no text of its own"

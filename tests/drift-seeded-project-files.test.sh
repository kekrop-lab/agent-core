#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Class oracle (agent-core Task #762, Issue #760): every project-owned file bootstrap.sh seeds into
# a consumer must be classified project-owned by tooling/instructions-drift.sh (is_project_owned()),
# for every layer combination. A seeded file the guard does not know is reported as an orphan
# vendored file ("file-list drift") on a tree that is in fact correct.
#
# Method: REAL `bootstrap.sh --tag HEAD --source <repo>` runs against scratch consumers, one per
# layer combination; the layers come from the stack/ directory listing (never a hand-kept list):
# core,tooling alone, each stack/<name> alone, and all of them together. The consumer is committed
# to its scratch git repo (the guard's file-list leg reads `git ls-files`) and the SOURCE copy of
# the guard runs on it. The seeded set is DERIVED, never listed here: the tracked files under
# .claude/ that the generated manifest does not list. On a red run that set is printed so the
# unclassified entry is visible.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the
# tests-core-coreutils CI job. Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/drift-seeded-project-files.test.sh
#        DRIFT_SH=<path> bash tests/drift-seeded-project-files.test.sh   (run a mutated guard copy)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-SEED-6 (seeded files are outside the drift guard)
#   VEN-SYNC-4 (the guard reports no orphan on a correct tree)
#   TOOL-TEST-17 (the project-written .claude/weakened-tests.json on the same trees, and across a re-sync)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
# DRIFT_SH is overridable so a mutation proof can point at a mutated copy of the guard.
DRIFT_SH="${DRIFT_SH:-$REPO_ROOT/tooling/instructions-drift.sh}"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -f "$DRIFT_SH" ] || { echo "ERROR: drift guard not found at $DRIFT_SH" >&2; exit 1; }
[ -d "$REPO_ROOT/stack" ] || { echo "ERROR: stack/ not found" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
# The guard's check 1 is `sha256sum -c --strict`; BusyBox lacks --strict, so without GNU coreutils the
# guard stops before is_project_owned() and the red would look like a drift finding.
# Captured first, never piped to `grep -q`: with pipefail the early-closing reader made this a flaky SIGPIPE red.
SHA_VERSION_TEXT="$(sha256sum --version 2>&1 || true)"
case "$SHA_VERSION_TEXT" in *GNU*) true ;; *) false ;; esac \
  || { echo "ERROR: GNU coreutils sha256sum required (the guard runs sha256sum -c --strict)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/drift-seeded-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }

# Layer combinations, derived from the stack/ directory: base alone, base + each stack layer, all.
COMBOS="core,tooling"
ALL="core,tooling"
for d in "$REPO_ROOT"/stack/*/; do
  [ -d "$d" ] || continue
  s="$(basename "$d")"
  COMBOS="$COMBOS core,tooling,stack/$s"
  ALL="$ALL,stack/$s"
done
[ "$ALL" != "core,tooling" ] || { echo "ERROR: no stack/<name> layer found under $REPO_ROOT/stack" >&2; exit 1; }
COMBOS="$COMBOS $ALL"

commit_all() { # $1 = repository, $2 = message
  (
    cd "$1"
    git add -A >/dev/null 2>&1
    GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
      git commit -q -m "$2" >/dev/null 2>&1
  )
}
OWN_FILE=".claude/weakened-tests.json"
OWN_TEXT='{ "testFiles": ["tests/**"] }'
# The fixture is a valid config of the check, proved by the check's own reader.
node -e 'require(require("path").resolve(process.argv[1])).parseConfig(process.argv[2])' "$REPO_ROOT/tooling/weakened-tests.cjs" "$OWN_TEXT" \
  || { echo "ERROR: the fixture $OWN_TEXT is not a valid $OWN_FILE" >&2; exit 1; }

n=0
for layers in $COMBOS; do
  n=$((n + 1))
  T="$WORK_DIR/c$n"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$T" --layers "$layers" --tag HEAD --source "$REPO_ROOT" 2>&1)" || RC=$?
  if [ "$RC" -ne 0 ]; then
    fail "bootstrap ($layers)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 10)"
    continue
  fi
  commit_all "$T" seed
  # The seeded set: tracked files under .claude/ that the manifest does not list.
  MANIFEST_PATHS="$(awk 'NF >= 2 && $1 !~ /^#/ { print $2 }' "$T/.claude/instructions.yml" | sed 's|^\*||' | sort -u)"
  TRACKED="$(cd "$T" && git ls-files .claude | sort -u)"
  SEEDED="$(comm -23 <(printf '%s\n' "$TRACKED") <(printf '%s\n' "$MANIFEST_PATHS") | grep -v '^$' || true)"
  if [ -z "$SEEDED" ]; then
    fail "seeded set ($layers)" "derived an empty seeded set; the derivation is broken"
    continue
  fi
  GRC=0
  GOUT="$(cd "$T" && sh "$DRIFT_SH" 2>&1)" || GRC=$?
  if [ "$GRC" -ne 0 ]; then
    fail "drift guard ($layers)" "exit $GRC; seeded set: $(printf '%s' "$SEEDED" | tr '\n' ' ') -- $(printf '%s' "$GOUT" | tail -n 12)"
  fi

  # A file the project writes itself, never seeded (TOOL-TEST-17): untracked, then committed.
  if [ -e "$T/$OWN_FILE" ] || grep -q "$OWN_FILE" "$T/.claude/instructions.yml"; then
    fail "own file ($layers)" "bootstrap.sh wrote or listed $OWN_FILE"
  fi
  printf '%s\n' "$OWN_TEXT" > "$T/$OWN_FILE"
  for state in untracked committed; do
    [ "$state" = untracked ] || commit_all "$T" own
    GRC=0
    GOUT="$(cd "$T" && sh "$DRIFT_SH" 2>&1)" || GRC=$?
    [ "$GRC" -eq 0 ] || fail "own file $state ($layers)" "exit $GRC: $(printf '%s' "$GOUT" | tail -n 12)"
  done
  # Once is enough for a re-sync: it leaves the committed file as the project wrote it.
  if [ "$n" -eq 1 ]; then
    RC=0
    OUT="$(bash "$BOOTSTRAP_SH" --target "$T" --layers "$layers" --tag HEAD --source "$REPO_ROOT" 2>&1)" || RC=$?
    [ "$RC" -eq 0 ] || fail "re-sync with $OWN_FILE" "rc=$RC: $(printf '%s' "$OUT" | tail -n 10)"
    [ "$(cat "$T/$OWN_FILE" 2>/dev/null)" = "$OWN_TEXT" ] || fail "re-sync with $OWN_FILE" "the file was changed or removed"
    GRC=0
    GOUT="$(cd "$T" && sh "$DRIFT_SH" 2>&1)" || GRC=$?
    [ "$GRC" -eq 0 ] || fail "drift guard after re-sync" "exit $GRC: $(printf '%s' "$GOUT" | tail -n 12)"
  fi
done

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: instructions-drift.sh passes on a fresh consumer for every layer combination ($n bootstraps: core,tooling; each stack/<name>; all together) -- every file bootstrap.sh seeds under .claude/ is classified project-owned"
  exit 0
fi
printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1

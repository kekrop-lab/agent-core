#!/bin/bash
# ---------------------------------------------------------------------------
# Oracle for the managed CI block of a project that selects the UI layers (docs/ui/app-root-ci.md; facts UI-ROOT-22, UI-ROOT-23 on top of
# the token and marker rules of the vendoring facts): the REAL wire_gitlab_ci() and the discovery of fragments are extracted from bootstrap.sh by
# anchor (never a hand-copied lookalike, the technique of tests/bootstrap-ci-stage-plan.test.sh) and run over the REAL fragments of
# every set of UI layers (ui; ui + ui-web; ui + ui-react-native; ui + ui-web + ui-react-native; ui + ui-web + angular; ui + ui-web + react), read from the
# commit HEAD of this repository, once for the repository root and once for the application root `app`. The fragment part of each
# written block is compared byte for byte with the fragments rendered from the facts (tests/lib/app-root-render.cjs, which this keeps
# honest): for the root every token deleted and every marked line left out, for `app` every token replaced and the marker stripped;
# for `app` the written block is read again for the rule of UI-ROOT-23. It is a real run of the function, but not of the whole
# bootstrap.sh, so it is seconds, not minutes.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/coreutils.list,
# the group that has bash, git and awk). Needs bash, git, node. Reads the committed tree: a change not yet committed is not seen.
#
# Usage: bash tests/ui-app-root-block.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: UI-ROOT-22, UI-ROOT-23
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0

# --- extraction of the real functions -------------------------------------------------------------------
extract_fn() { # <anchor> <outfile>
  local anchor="$1" outfile="$2" start end
  start="$(grep -n -F -x "$anchor" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
  [ -n "$start" ] || { echo "ERROR: could not locate '$anchor' in $BOOTSTRAP_SH - has it been reshaped?" >&2; exit 1; }
  end="$(awk -v s="$start" 'NR > s && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
  [ -n "$end" ] || { echo "ERROR: could not locate the end of '$anchor'" >&2; exit 1; }
  sed -n "${start},${end}p" "$BOOTSTRAP_SH" >> "$outfile"
  printf '\n' >> "$outfile"
}
FNS="$WORK_DIR/fns.sh"
MARK_START="$(grep -n -F -x 'CI_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$MARK_START" ] || { echo "ERROR: could not locate CI_BEGIN in $BOOTSTRAP_SH" >&2; exit 1; }
CS_START="$(grep -n -F -x 'ci_strip_managed_block() {' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$CS_START" ] || { echo "ERROR: could not locate ci_strip_managed_block()" >&2; exit 1; }
CS_END="$(awk -v s="$CS_START" 'NR > s && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
sed -n "${MARK_START},${CS_END}p" "$BOOTSTRAP_SH" > "$FNS"
for fn in 'ci_declared_stages() {' 'detect_ci_stage() {' 'ci_content_without_project_hooks() {' 'plan_ci_stages() {' 'ci_fragment_stages() {' \
  'seed_ci_project_hooks() {' 'discover_ci_fragments() {' 'discover_ci_fragment_hooks() {' 'wire_gitlab_ci() {'; do
  extract_fn "$fn" "$FNS"
done

# render <name> <app root value, empty for the repository root> <layer>...: writes $WORK_DIR/<name>/.gitlab-ci.yml
render() {
  local name="$1" value="$2" layers="" l
  shift 2
  for l in "$@"; do layers="$layers $l"; done
  mkdir -p "$WORK_DIR/$name"
  : > "$WORK_DIR/$name/.gitlab-ci.yml"
  TARGET="$WORK_DIR/$name" TAG=HEAD SOURCE_REPO="$REPO_ROOT" APP_ROOT_VALUE="$value" LAYERS_S="$layers" \
    bash -c '
      set -eu
      . "'"$FNS"'"
      read -r -a LAYER_ARR <<<"$LAYERS_S"
      CI_FRAGMENT_PATHS=(); CI_FRAGMENT_LAYERS=(); CI_PROJECT_HOOKS=()
      discover_ci_fragments
      discover_ci_fragment_hooks
      wire_gitlab_ci
    ' > "$WORK_DIR/$name/out.txt" 2>&1 || { echo "ERROR: wire_gitlab_ci failed for $name:" >&2; cat "$WORK_DIR/$name/out.txt" >&2; exit 1; }
}

compare() { # <name> <value or .> <layer>...
  local name="$1" value="$2" out rc=0
  shift 2
  CASES=$((CASES + 1))
  out="$(node "$SCRIPT_DIR/lib/ui-app-root-block-cases.cjs" "$WORK_DIR/$name/.gitlab-ci.yml" "$REPO_ROOT" "$value" "$@" 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$name]: $out"
  fi
}

i=0
for set in "stack/ui" "stack/ui stack/ui-web" "stack/ui stack/ui-react-native" "stack/ui stack/ui-web stack/ui-react-native" "stack/ui stack/ui-web stack/angular" "stack/ui stack/ui-web stack/react"; do
  i=$((i + 1))
  # shellcheck disable=SC2086  # the set is a word list of layer paths
  render "root$i" "" $set
  # shellcheck disable=SC2086
  compare "root$i" "." $set
  # shellcheck disable=SC2086
  render "app$i" "app" $set
  # shellcheck disable=SC2086
  compare "app$i" "app" $set
done

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT of $CASES case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: the block written by the real wire_gitlab_ci() for every set of UI layers equals the rendered fragments for the repository root (every token deleted, every marked line left out) and for app (every token replaced, the marker stripped, every literal path below app/ or exempt) - $CASES blocks"

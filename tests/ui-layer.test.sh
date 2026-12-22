#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the shipped shape of the shared `stack/ui` layer (agent-core Task #923; facts UI-LAY-3
# and UI-LNK-15), and for its bootstrap wiring: REAL `bootstrap.sh --tag HEAD --source <repo>` runs
# against scratch consumer repositories.
#
#   A — the source tree: the files at the fixed paths, the script requires only Node core modules,
#       the CI fragment defines `ui-linkage-check` (verify stage, pinned node image, runs
#       `check`, interruptible, no rules: filter, `ui-` prefix).
#   B — a consumer WITHOUT the layer gets nothing.
#   C — a consumer WITH the layer: files vendored and listed in the manifest, the job spliced into
#       the managed block of .gitlab-ci.yml, the job's own command green on an empty project and red
#       on a stale declaration; deselecting the layer removes job and tree.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/). `--tag HEAD` reads the COMMITTED tree, so uncommitted edits are not
# seen by section B and C. Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/ui-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
LAYER="$REPO_ROOT/stack/ui"
FRAGMENT="$LAYER/ci/ui-linkage.yml"
SCRIPT="$LAYER/tooling/ui-linkage.cjs"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -d "$LAYER" ] || { echo "ERROR: stack/ui not found" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
exists() { [ -e "$1" ] && echo yes || echo no; }

# ---- A: the source tree ----------------------------------------------------------------
for f in palette.md index.md README.md tooling/ui-linkage.cjs ci/ui-linkage.yml tooling/prettier.config.cjs tooling/prettierignore.txt; do
  assert_eq "UI-LAY-3 shipped file stack/ui/$f" "yes" "$(exists "$LAYER/$f")"
done

# Node core only: every require() names a built-in module, or a sibling module of the same shipped layer, the
# entity discovery and the application root of the project layout file (UI-LAY-3: no dependency to install; a sibling file is no install).
REQUIRES="$(grep -o "require('[^']*')" "$SCRIPT" | sort -u | tr '\n' ' ')"
assert_eq "UI-LAY-3 the script requires only fs, path and the siblings ui-entities.cjs and ui-root.cjs" "require('./ui-entities.cjs') require('./ui-root.cjs') require('fs') require('path') " "$REQUIRES"
assert_eq "UI-LAY-3 the script spawns no process and opens no network connection" "0" "$(grep -c "child_process\|require('https\?')\|require('net')" "$SCRIPT" || true)"

# Top-level keys of the fragment: exactly one job, named with the layer's prefix.
TOP="$(grep -E '^[^[:space:]#]' "$FRAGMENT" | tr '\n' ' ')"
assert_eq "UI-LNK-15 the fragment defines exactly the job ui-linkage-check" "ui-linkage-check: " "$TOP"
case "$TOP" in ui-*) ;; *) fail "UI-LNK-15 the job name carries the ui- prefix" "$TOP" ;; esac
BODY="$(grep -vE '^[[:space:]]*#' "$FRAGMENT")"
# A here-string, not `printf | grep -q`: grep -q exits at its first match and pipefail would turn the
# writer's SIGPIPE into a false failure (tests/lib/text-match.sh).
has_line() { grep -qxF "$1" <<<"$BODY"; }
has_line "  stage: verify" || fail "UI-LNK-15 stage" "not verify"
has_line "  interruptible: true" || fail "UI-LNK-15 interruptible" "missing"
has_line '  image: $AGENT_CORE_BASE_IMAGE' || fail "UI-LNK-15 image" "not the base image variable"
assert_eq "UI-LNK-15 no package is installed at runtime" "0" "$(grep -c 'apk add' <<<"$BODY" || true)"
has_line "    - node .claude/stack/ui/tooling/ui-linkage.cjs check" || fail "UI-LNK-15 command" "missing"
assert_eq "UI-LNK-15 no allow_failure, only or except: blocking on every pipeline but the on-demand one" "0" "$(printf '%s\n' "$BODY" | grep -cE '^[[:space:]]+(allow_failure|only|except):' || true)"
assert_eq "UI-LNK-15 UI-WEB-142 the rules of the job are the exclusion rule, then when: on_success, exactly" "  rules:
    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'
      when: never
    - when: on_success" "$(printf '%s\n' "$BODY" | awk '/^ui-linkage-check:/ { on = 1; next } on && /^[^[:space:]#]/ { on = 0 } on && /^  rules:/ { r = 1; print; next } on && r && /^    / { print; next } { r = 0 }')"

# ---- B: a consumer without the layer ----------------------------------------------------
new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
run() { # <target> <layers>
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$REPO_ROOT" 2>&1)" || RC=$?
  [ "$RC" -eq 0 ] || fail "bootstrap exit ($1 / $2)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 15)"
}
job_count() { grep -c '^ui-linkage-check:' "$1/.gitlab-ci.yml" || true; }

new_target nolayer
run "$T" "core,tooling"
assert_eq "UI-LAY-3 no layer directory without the layer" "no" "$(exists "$T/.claude/stack/ui")"
assert_eq "UI-LNK-15 no CI job without the layer" "0" "$(job_count "$T")"

# ---- C: a consumer with the layer ---------------------------------------------------------
new_target withlayer
run "$T" "core,tooling,stack/ui"
for f in palette.md index.md README.md tooling/ui-linkage.cjs ci/ui-linkage.yml tooling/prettier.config.cjs tooling/prettierignore.txt; do
  assert_eq "UI-LAY-3 vendored .claude/stack/ui/$f" "yes" "$(exists "$T/.claude/stack/ui/$f")"
  assert_eq "UI-LAY-3 manifest lists $f" "1" "$(grep -c "\.claude/stack/ui/$f\$" "$T/.claude/instructions.yml" || true)"
done
assert_eq "UI-LNK-15 the job is in .gitlab-ci.yml" "1" "$(job_count "$T")"
BLOCK="$(awk 'index($0, "agent-core managed block") { c++ } c == 1 { print } index($0, "agent-core managed block") && c == 2 { exit }' "$T/.gitlab-ci.yml")"
case "$BLOCK" in *"ui-linkage-check:"*) ;; *) fail "UI-LNK-15 the job sits inside the managed block" "$BLOCK" ;; esac
assert_eq "UI-LNK-15 UI-WEB-142 in the consumer's .gitlab-ci.yml the rules of the job are the exclusion rule, then when: on_success, exactly" "  rules:
    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'
      when: never
    - when: on_success" "$(awk '/^ui-linkage-check:/ { on = 1; next } on && /^[^[:space:]#]/ { on = 0 } on && /^  rules:/ { r = 1; print; next } on && r && /^    / { print; next } { r = 0 }' "$T/.gitlab-ci.yml")"

# The job's own command, run from the consumer root as the job runs it.
JOB_OUT="$(cd "$T" && node .claude/stack/ui/tooling/ui-linkage.cjs check 2>&1)" && JOB_RC=0 || JOB_RC=$?
assert_eq "UI-LAY-3 the vendored script runs green on a consumer with no palette (exit)" "0" "$JOB_RC"
assert_eq "UI-LAY-3 the vendored script prints the OK line" "ui-linkage: OK (0 elements, 0 components)" "$JOB_OUT"
mkdir -p "$T/src"
printf '// implements DS-GHOST@1\n' > "$T/src/c.ts"
JOB_OUT="$(cd "$T" && node .claude/stack/ui/tooling/ui-linkage.cjs check 2>&1)" && JOB_RC=0 || JOB_RC=$?
assert_eq "UI-LNK-15 the job command is red on a declaration naming no element" "1" "$JOB_RC"

# Deselecting the layer drops the job and the vendored tree.
run "$T" "core,tooling"
assert_eq "UI-LNK-15 deselecting removes the job" "0" "$(job_count "$T")"
assert_eq "UI-LAY-3 deselecting removes the vendored tree" "no" "$(exists "$T/.claude/stack/ui")"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: the stack/ui layer ships its palette contract, Node-core-only linkage script and blocking ui-linkage-check fragment at the fixed paths, bootstrap vendors them and splices the job only when the layer is selected, the vendored command is green on an empty project and red on a stale declaration, and deselecting removes job and tree"

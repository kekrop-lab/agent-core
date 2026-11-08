#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the shipped shape of the `stack/ui-react-native` layer and its bootstrap wiring (agent-core Task #932;
# facts UI-RN-2, UI-RN-17, UI-RN-28, UI-RN-40): REAL `bootstrap.sh --tag HEAD --source <repo>` runs against scratch
# consumer repositories.
#
#   A — the source tree: the manifest `stack/ui-react-native/layer.json` has the single requirement `stack/ui` and
#       no `roles` key; the files at their fixed paths; the layer adds no locale check.
#   B — selecting `stack/ui-react-native` alone pulls `stack/ui` in (one announcement line), vendors both layers,
#       lists every file in the manifest, stamps the TypeScript templates with a header, splices the five jobs of the
#       layer and the two jobs of stack/ui (linkage and locale: this layer adds no locale job of its own) into the
#       managed block, seeds one project hook per job of the layer, and the vendored scripts run from the consumer's
#       root.
#   C — a selection that keeps `stack/ui-react-native` and drops the vendored `stack/ui` is refused, the target
#       untouched; deselecting both removes jobs and trees.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/). `--tag HEAD` reads the COMMITTED tree, so uncommitted edits are not seen by
# sections B and C. Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/ui-rn-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
LAYER="$REPO_ROOT/stack/ui-react-native"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -d "$LAYER" ] || { echo "ERROR: stack/ui-react-native not found" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-rn-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
exists() { [ -e "$1" ] && echo yes || echo no; }

FILES="README.md index.md style.md layer.json templates/storybook-main.ts templates/storybook-preview.ts ci/ui-rn-tokens.yml ci/ui-rn-lint.yml ci/ui-rn-screenshots.yml ci/ui-rn-a11y.yml ci/ui-rn-emulator.yml tooling/ui-rn-config.cjs tooling/ui-rn-tokens.cjs tooling/eslint.config.cjs tooling/ui-rn-style-rules.cjs tooling/ui-rn-lint.cjs tooling/ui-rn-screenshots.cjs tooling/ui-rn-screenshots-job.sh tooling/ui-rn-a11y.cjs tooling/ui-rn-a11y-job.sh a11y.md tooling/ui-rn-renderer.cjs tooling/ui-rn-samples.cjs tooling/ui-rn-emulator.cjs tooling/ui-rn-emulator-job.sh"
JOBS="ui-react-native-tokens ui-react-native-lint ui-react-native-screenshots ui-react-native-screenshots-release ui-react-native-a11y ui-react-native-a11y-release ui-react-native-emulator-release"

# ---- A: the source tree ----------------------------------------------------------------
for f in $FILES; do
  assert_eq "UI-RN-28 shipped file stack/ui-react-native/$f" "yes" "$(exists "$LAYER/$f")"
done
MANIFEST="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(Object.keys(m).join(",")+"|"+JSON.stringify(m.requires))' "$LAYER/layer.json")"
assert_eq "UI-RN-2 the manifest has the key requires with the single entry stack/ui, the key projectFiles (UI-LAY-6), and no roles" 'requires,projectFiles|["stack/ui"]' "$MANIFEST"
assert_eq "UI-RN-40 the layer adds no locale check, no locale format and no locale job" "0" "$(find "$LAYER" -iname '*locale*' | wc -l | tr -d ' ')"

# ---- B: selecting the layer pulls stack/ui in ---------------------------------------------
new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
run() { # <target> <layers>
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$REPO_ROOT" 2>&1)" || RC=$?
}
ok_run() { run "$1" "$2"; [ "$RC" -eq 0 ] || fail "bootstrap exit ($1 / $2)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 15)"; }
job_count() { grep -c "^$2:" "$1/.gitlab-ci.yml" || true; }

new_target rn
ok_run "$T" "core,tooling,stack/ui-react-native"
case "$OUT" in *"Layer stack/ui auto-included: required by stack/ui-react-native"*) ;; *) fail "UI-RN-2 one line names the auto-included stack/ui and its requirer" "$OUT" ;; esac
assert_eq "UI-RN-2 the announcement is printed once" "1" "$(printf '%s\n' "$OUT" | grep -c 'auto-included' || true)"
case "$OUT" in *"no header_for() case"*) fail "UI-RN-17 every vendored extension has a header case" "$OUT" ;; esac
for f in $FILES; do
  assert_eq "UI-RN-28 vendored .claude/stack/ui-react-native/$f" "yes" "$(exists "$T/.claude/stack/ui-react-native/$f")"
  assert_eq "UI-RN-28 manifest lists ui-react-native/$f" "1" "$(grep -c "\.claude/stack/ui-react-native/$f\$" "$T/.claude/instructions.yml" || true)"
done
for f in palette.md locale.md tooling/ui-linkage.cjs tooling/ui-affected.cjs tooling/ui-locale.cjs tooling/ui-pseudo-locale.js tooling/ui-png.cjs tooling/ui-browser.cjs tooling/ui-files.cjs tooling/ui-tokens-source.cjs tooling/ui-screenshots-core.cjs tooling/ui-a11y-core.cjs tooling/ui-a11y-fixtures.cjs tooling/ui-screens.cjs tooling/ui-playwright-preflight.sh ci/ui-linkage.yml ci/ui-locale.yml; do
  assert_eq "UI-RN-2 stack/ui is vendored with the React Native layer: $f" "yes" "$(exists "$T/.claude/stack/ui/$f")"
done
assert_eq "UI-RN-2 the layers line records the effective set" "1" "$(grep -c '^# layers:.*stack/ui-react-native' "$T/.claude/instructions.yml" || true)"
assert_eq "UI-RN-2 the layers line records stack/ui too" "1" "$(grep -c '^# layers:.*stack/ui\b' "$T/.claude/instructions.yml" || true)"
for f in storybook-main.ts storybook-preview.ts; do
  assert_eq "UI-RN-17 the TypeScript template $f is stamped with a // header" "1" "$(head -n 1 "$T/.claude/stack/ui-react-native/templates/$f" | grep -c '^// ' || true)"
done
for j in $JOBS ui-linkage-check ui-locale-check; do
  assert_eq "UI-RN-28 UI-RN-40 the job $j is in .gitlab-ci.yml" "1" "$(job_count "$T" "$j")"
done
for j in $JOBS; do
  assert_eq "UI-RN-28 the hook .$j-project is seeded once" "1" "$(grep -c "^\.$j-project:" "$T/.gitlab-ci.yml" || true)"
done
BLOCK="$(awk 'index($0, "agent-core managed block") { c++ } c == 1 { print } index($0, "agent-core managed block") && c == 2 { exit }' "$T/.gitlab-ci.yml")"
for j in $JOBS; do
  case "$BLOCK" in *"$j:"*) ;; *) fail "UI-RN-28 the job $j sits inside the managed block" "$BLOCK" ;; esac
done
assert_eq "UI-RN-40 the layer defines no locale job of its own: the locale job is the one of stack/ui" "1" "$(grep -c '^ui-locale-check:' "$T/.gitlab-ci.yml" || true)"
# the vendored tools run from the consumer root as the jobs run them
JOB_OUT="$(cd "$T" && node .claude/stack/ui/tooling/ui-locale.cjs check 2>&1)" && JOB_RC=0 || JOB_RC=$?
assert_eq "UI-RN-40 the vendored locale check is green on a consumer with no locale files (exit)" "0" "$JOB_RC"
assert_eq "UI-RN-40 the vendored locale check prints the OK line" "ui-locale: OK (0 locales, 0 keys)" "$JOB_OUT"
GLOB_OUT="$(cd "$T" && node .claude/stack/ui-react-native/tooling/ui-rn-lint.cjs globs 2>&1)" && GLOB_RC=0 || GLOB_RC=$?
assert_eq "UI-RN-10 the vendored lint runner resolves its sibling and stack/ui from the vendored paths (exit)" "0" "$GLOB_RC"
assert_eq "UI-RN-10 the vendored lint runner prints the globs" "design/style/**/*.styles.ts
design/style/**/*.styles.ios.ts
design/style/**/*.styles.android.ts
src/**/*.styles.ts
src/**/*.styles.ios.ts
src/**/*.styles.android.ts" "$GLOB_OUT"
TOK_OUT="$(cd "$T" && node .claude/stack/ui-react-native/tooling/ui-rn-tokens.cjs build 2>&1)" && TOK_RC=0 || TOK_RC=$?
assert_eq "UI-RN-7 the vendored token build runs from the consumer root (exit)" "0" "$TOK_RC"
assert_eq "UI-RN-7 the vendored token build writes the file" "ui-rn-tokens: wrote design/style/tokens.ts (0 tokens)" "$TOK_OUT"
SKIP_OUT="$(cd "$T" && node .claude/stack/ui-react-native/tooling/ui-rn-emulator.cjs viewport 2>&1)" && SKIP_RC=0 || SKIP_RC=$?
assert_eq "UI-RN-3 the vendored emulator script runs from the consumer root (exit)" "0" "$SKIP_RC"
assert_eq "UI-RN-3 and reads the default viewport" "390x844" "$SKIP_OUT"

# ---- C: orphaning is refused, deselecting removes everything ---------------------------------------
run "$T" "stack/ui-react-native"
assert_eq "UI-RN-2 a selection that keeps stack/ui-react-native and drops the vendored stack/ui is refused" "0" "$([ "$RC" -ne 0 ] && echo 0 || echo "$RC")"
assert_eq "UI-RN-2 the refusal leaves the vendored stack/ui in place" "yes" "$(exists "$T/.claude/stack/ui/palette.md")"
run "$T" "core,tooling"
[ "$RC" -eq 0 ] || fail "deselect exit" "rc=$RC: $(printf '%s' "$OUT" | tail -n 10)"
assert_eq "UI-RN-28 deselecting removes the layer's jobs" "0" "$(job_count "$T" ui-react-native-tokens)"
assert_eq "UI-RN-28 deselecting removes the emulator job" "0" "$(job_count "$T" ui-react-native-emulator-release)"
assert_eq "UI-RN-28 deselecting removes the vendored tree" "no" "$(exists "$T/.claude/stack/ui-react-native")"

new_target nolayer
ok_run "$T" "core,tooling"
assert_eq "UI-RN-2 no layer directory without the layer" "no" "$(exists "$T/.claude/stack/ui-react-native")"
assert_eq "UI-RN-28 no React Native job without the layer" "0" "$(job_count "$T" ui-react-native-screenshots)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: the stack/ui-react-native layer requires stack/ui through its manifest, bootstrap pulls it in with one announcement, vendors both trees, stamps the TypeScript templates, splices the layer's jobs and the stack/ui jobs and seeds one hook per job of the layer, refuses to drop stack/ui while stack/ui-react-native stays, and deselecting removes jobs and trees"

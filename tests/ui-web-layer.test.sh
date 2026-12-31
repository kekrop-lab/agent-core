#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the shipped shape of the `stack/ui-web` layer and its bootstrap wiring (agent-core Task #931;
# facts UI-WEB-2, UI-WEB-20, UI-WEB-23, UI-WEB-24): REAL `bootstrap.sh --tag HEAD --source <repo>` runs against
# scratch consumer repositories.
#
#   A — the source tree: the manifest `stack/ui-web/layer.json` has the single requirement `stack/ui` and no
#       `roles` key; the files at their fixed paths; the README documents the headless-browser install.
#   B — selecting `stack/ui-web` alone pulls `stack/ui` in (one announcement line), vendors both layers, lists
#       every file in the manifest, stamps the TypeScript template with a header, splices the web jobs and the
#       two jobs of stack/ui (linkage and locale: the web layer adds no locale job of its own) into the
#       managed block, and seeds one project hook per web job.
#   C — a selection that keeps `stack/ui-web` and drops the vendored `stack/ui` is refused, the target
#       untouched; deselecting both removes jobs and trees.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/). `--tag HEAD` reads the COMMITTED tree, so uncommitted edits are not seen by
# sections B and C. Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/ui-web-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
LAYER="$REPO_ROOT/stack/ui-web"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -d "$LAYER" ] || { echo "ERROR: stack/ui-web not found" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-web-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
exists() { [ -e "$1" ] && echo yes || echo no; }

FILES="README.md index.md style.md a11y.md layer.json templates/storybook-preview.ts ci/ui-web-tokens.yml ci/ui-web-stylelint.yml ci/ui-web-format.yml ci/ui-web-icons.yml ci/ui-web-screenshots.yml ci/ui-web-screenshots-ondemand.yml ci/ui-web-a11y.yml ci/ui-web-image.yml ci/ui-web-board.yml images/agent-core-ui-web/Dockerfile tooling/ui-web-a11y.cjs tooling/ui-web-a11y-job.sh tooling/ui-web-config.cjs tooling/ui-web-tokens.cjs tooling/ui-web-icons.cjs tooling/stylelint.config.cjs tooling/ui-web-stylelint.cjs tooling/ui-web-shot.cjs tooling/ui-web-screenshots.cjs tooling/ui-web-screenshots-job.sh tooling/ui-web-renderer.cjs"

# ---- A: the source tree ----------------------------------------------------------------
for f in $FILES; do
  assert_eq "UI-WEB-23 shipped file stack/ui-web/$f" "yes" "$(exists "$LAYER/$f")"
done
MANIFEST="$(node -e 'const m=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(Object.keys(m).join(",")+"|"+JSON.stringify(m.requires))' "$LAYER/layer.json")"
assert_eq "UI-WEB-2 the manifest has the key requires with the single entry stack/ui, the key projectFiles (UI-LAY-6), and no roles" 'requires,projectFiles|["stack/ui"]' "$MANIFEST"
README="$(cat "$LAYER/README.md")"
case "$README" in *"npx playwright install chromium"*) ;; *) fail "UI-WEB-20 the README gives the browser install command" "missing" ;; esac
case "$README" in *"install-deps chromium"*) ;; *) fail "UI-WEB-20 the README lists what Linux needs beyond the command" "missing" ;; esac
case "$README" in *Windows*macOS*Linux*) ;; *) fail "UI-WEB-20 the README names the three systems" "missing" ;; esac
assert_eq "UI-WEB-24 the layer adds no locale check, no locale format and no locale job" "0" "$(find "$LAYER" -iname '*locale*' | wc -l | tr -d ' ')"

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

new_target web
ok_run "$T" "core,tooling,stack/ui-web"
case "$OUT" in *"Layer stack/ui auto-included: required by stack/ui-web"*) ;; *) fail "UI-WEB-2 one line names the auto-included stack/ui and its requirer" "$OUT" ;; esac
assert_eq "UI-WEB-2 the announcement is printed once" "1" "$(printf '%s\n' "$OUT" | grep -c 'auto-included' || true)"
case "$OUT" in *"no header_for() case"*) fail "UI-WEB-23 every vendored extension has a header case" "$OUT" ;; esac
for f in $FILES; do
  assert_eq "UI-WEB-23 vendored .claude/stack/ui-web/$f" "yes" "$(exists "$T/.claude/stack/ui-web/$f")"
  assert_eq "UI-WEB-23 manifest lists ui-web/$f" "1" "$(grep -c "\.claude/stack/ui-web/$f\$" "$T/.claude/instructions.yml" || true)"
done
for f in palette.md locale.md tooling/ui-linkage.cjs tooling/ui-affected.cjs tooling/ui-locale.cjs tooling/ui-pseudo-locale.js tooling/ui-png.cjs tooling/ui-browser.cjs tooling/ui-files.cjs tooling/ui-tokens-source.cjs tooling/ui-screenshots-core.cjs tooling/ui-a11y-core.cjs tooling/ui-a11y-fixtures.cjs tooling/ui-open.cjs tooling/ui-screens.cjs tooling/ui-playwright-preflight.sh ci/ui-linkage.yml ci/ui-locale.yml; do
  assert_eq "UI-WEB-2 stack/ui is vendored with the web layer: $f" "yes" "$(exists "$T/.claude/stack/ui/$f")"
done
assert_eq "UI-WEB-2 the layers line records the effective set" "1" "$(grep -c '^# layers:.*stack/ui-web' "$T/.claude/instructions.yml" || true)"
assert_eq "UI-WEB-2 the layers line records stack/ui too" "1" "$(grep -c '^# layers:.*stack/ui\b' "$T/.claude/instructions.yml" || true)"
assert_eq "UI-WEB-16 the TypeScript template is stamped with a // header" "1" "$(head -n 1 "$T/.claude/stack/ui-web/templates/storybook-preview.ts" | grep -c '^// ' || true)"
for j in ui-web-tokens ui-web-stylelint ui-web-icons ui-web-format ui-web-screenshots ui-web-screenshots-release ui-web-screenshots-ondemand ui-web-a11y ui-web-a11y-release ui-web-board ui-web-board-release ui-web-image-build ui-linkage-check ui-locale-check; do
  assert_eq "UI-WEB-23 UI-WEB-24 the job $j is in .gitlab-ci.yml" "1" "$(job_count "$T" "$j")"
done
for h in .ui-web-tokens-project .ui-web-stylelint-project .ui-web-icons-project .ui-web-format-project .ui-web-screenshots-project .ui-web-screenshots-release-project .ui-web-screenshots-ondemand-project .ui-web-a11y-project .ui-web-a11y-release-project .ui-web-image-build-project .ui-web-board-project .ui-web-board-release-project; do
  assert_eq "UI-WEB-23 the hook $h is seeded once" "1" "$(grep -c "^$h:" "$T/.gitlab-ci.yml" || true)"
done
BLOCK="$(awk 'index($0, "agent-core managed block") { c++ } c == 1 { print } index($0, "agent-core managed block") && c == 2 { exit }' "$T/.gitlab-ci.yml")"
case "$BLOCK" in *"ui-web-screenshots-release:"*) ;; *) fail "UI-WEB-23 the web jobs sit inside the managed block" "$BLOCK" ;; esac
assert_eq "UI-WEB-24 the layer defines no locale job of its own: the locale job is the one of stack/ui" "1" "$(grep -c '^ui-locale-check:' "$T/.gitlab-ci.yml" || true)"
# the vendored tools run from the consumer root as the jobs run them
JOB_OUT="$(cd "$T" && node .claude/stack/ui/tooling/ui-locale.cjs check 2>&1)" && JOB_RC=0 || JOB_RC=$?
assert_eq "UI-WEB-24 the vendored locale check is green on a consumer with no locale files (exit)" "0" "$JOB_RC"
assert_eq "UI-WEB-24 the vendored locale check prints the OK line" "ui-locale: OK (0 locales, 0 keys)" "$JOB_OUT"
SEL_OUT="$(cd "$T" && node .claude/stack/ui-web/tooling/ui-web-stylelint.cjs globs 2>&1)" && SEL_RC=0 || SEL_RC=$?
# a consumer with no screen entity has no screen stylesheet directory (stack/ui entity discovery), so no screen glob follows
assert_eq "UI-WEB-13 the vendored runner resolves its sibling and stack/ui from the vendored paths" "design/style/**/*.css
src/**/*.css" "$SEL_OUT"

# ---- B2: an upgrade removes what stack/ui-web shipped before the engine moved to stack/ui (UI-LAY-5) --------------
# A consumer synced at the earlier tag has ui-web-png.cjs and ui-web-browser.cjs in its manifest. The previous manifest is
# simulated: the two files are planted and listed with their hash, then the sync runs again; the prune of the previous
# manifest's paths (TOOL-VEND-5) deletes them, and a file of the consumer's own beside them stays.
for f in ui-web-png.cjs ui-web-browser.cjs; do
  printf '// shipped by the earlier tag\n' > "$T/.claude/stack/ui-web/tooling/$f"
  printf '%s  %s\n' "$(cd "$T" && sha256sum ".claude/stack/ui-web/tooling/$f" | awk '{ print $1 }')" ".claude/stack/ui-web/tooling/$f" >> "$T/.claude/instructions.yml"
done
printf '// the consumer own helper\n' > "$T/.claude/stack/ui-web/tooling/ui-web-own.cjs"
ok_run "$T" "core,tooling,stack/ui,stack/ui-web"
assert_eq "UI-LAY-5 an upgrade deletes ui-web-png.cjs from stack/ui-web" "no" "$(exists "$T/.claude/stack/ui-web/tooling/ui-web-png.cjs")"
assert_eq "UI-LAY-5 an upgrade deletes ui-web-browser.cjs from stack/ui-web" "no" "$(exists "$T/.claude/stack/ui-web/tooling/ui-web-browser.cjs")"
assert_eq "UI-LAY-5 the prune is reported for both" "2" "$(printf '%s\n' "$OUT" | grep -c 'Removed stale vendored file.*ui-web-\(png\|browser\)\.cjs' || true)"
assert_eq "UI-LAY-5 a file of the consumer's own is untouched" "// the consumer own helper" "$(cat "$T/.claude/stack/ui-web/tooling/ui-web-own.cjs")"
assert_eq "UI-LAY-5 ui-png.cjs is in stack/ui, where the web layer now finds it" "yes" "$(exists "$T/.claude/stack/ui/tooling/ui-png.cjs")"
assert_eq "UI-LAY-5 ui-browser.cjs is in stack/ui, where the web layer now finds it" "yes" "$(exists "$T/.claude/stack/ui/tooling/ui-browser.cjs")"
assert_eq "UI-LAY-5 the manifest no longer lists the two files" "0" "$(grep -c 'ui-web-\(png\|browser\)\.cjs' "$T/.claude/instructions.yml" || true)"
rm -f "$T/.claude/stack/ui-web/tooling/ui-web-own.cjs"

# ---- C: orphaning is refused, deselecting removes everything ---------------------------------------
run "$T" "stack/ui-web"
assert_eq "UI-WEB-2 a selection that keeps stack/ui-web and drops the vendored stack/ui is refused" "0" "$([ "$RC" -ne 0 ] && echo 0 || echo "$RC")"
assert_eq "UI-WEB-2 the refusal leaves the vendored stack/ui in place" "yes" "$(exists "$T/.claude/stack/ui/palette.md")"
run "$T" "core,tooling"
[ "$RC" -eq 0 ] || fail "deselect exit" "rc=$RC: $(printf '%s' "$OUT" | tail -n 10)"
assert_eq "UI-WEB-23 deselecting removes the web jobs" "0" "$(job_count "$T" ui-web-tokens)"
assert_eq "UI-WEB-23 deselecting removes the vendored tree" "no" "$(exists "$T/.claude/stack/ui-web")"

new_target nolayer
ok_run "$T" "core,tooling"
assert_eq "UI-WEB-2 no layer directory without the layer" "no" "$(exists "$T/.claude/stack/ui-web")"
assert_eq "UI-WEB-23 no web job without the layer" "0" "$(job_count "$T" ui-web-screenshots)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: the stack/ui-web layer requires stack/ui through its manifest, bootstrap pulls it in with one announcement, vendors both trees, stamps the TypeScript template, splices the web jobs and the stack/ui jobs and seeds one hook per web job, refuses to drop stack/ui while stack/ui-web stays, and deselecting removes jobs and trees"

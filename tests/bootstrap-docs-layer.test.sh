#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Table-driven oracle for the opt-in `stack/docs` layer's bootstrap wiring (agent-core Task #740):
# REAL `bootstrap.sh --tag HEAD --source <repo>` runs against scratch consumer repositories.
#
#   A — a consumer WITHOUT the layer: no layer directory, no hook entry, no CI job, no config.
#   B — a consumer WITH the layer: the layer's files are vendored and listed in the manifest; the
#       PostToolUse hook is wired on Edit|Write|MultiEdit; `.claude/docs-facts.json` is seeded
#       with the contract defaults and carries no VENDORED header; the blocking `docs-facts-check`
#       job sits inside the managed block of .gitlab-ci.yml; tooling/check-hooks-wired.cjs is
#       green on that consumer. A second sync neither duplicates the hook or the job nor
#       overwrites an edited `.claude/docs-facts.json`.
#   C — deselecting the layer: the job, the hook entry and the vendored layer tree are gone; the
#       project-owned config stays.
#   D — the job's own command, run as the job runs it: red on a consumer with an empty docs/,
#       green after `init` on a well-formed corpus.
#   E — check-hooks-wired.cjs against synthetic fixtures: a stack-layer hook that is wired and on
#       disk passes (and its `tooling/hooks/` tail is NOT read as a source-anchor reference); a
#       vendored-but-unwired one is reported as an orphan; a wired-but-absent one is reported
#       missing.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the
# tests-core-coreutils CI job. A real bootstrap run is slow, so each is made once and reused.
# Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/bootstrap-docs-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
HOOKS_WIRED="$REPO_ROOT/tooling/check-hooks-wired.cjs"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -d "$REPO_ROOT/stack/docs" ] || { echo "ERROR: stack/docs not found" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-docs-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
exists() { [ -e "$1" ] && echo yes || echo no; }

new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
run() { # <target> <layers>: sets OUT and RC
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$REPO_ROOT" 2>&1)" || RC=$?
  [ "$RC" -eq 0 ] || fail "bootstrap exit ($1 / $2)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 15)"
}
# hook_entries <target>: the PostToolUse commands that mention docs-facts-impact, with their matchers.
hook_entries() {
  node -e '
    const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const out = [];
    for (const g of (s.hooks && s.hooks.PostToolUse) || []) {
      for (const h of g.hooks || []) {
        if (typeof h.command === "string" && h.command.includes("docs-facts-impact.cjs")) out.push(g.matcher + " => " + h.command);
      }
    }
    process.stdout.write(out.join("\n"));
  ' "$1/.claude/settings.json"
}
job_count() { grep -c '^docs-facts-check:' "$1/.gitlab-ci.yml" || true; }

# ---- A: no layer -----------------------------------------------------------------
new_target nolayer
run "$T" "core,tooling"
assert_eq "A1 no layer directory" "no" "$(exists "$T/.claude/stack/docs")"
assert_eq "A1 no config seeded" "no" "$(exists "$T/.claude/docs-facts.json")"
assert_eq "A1 no CI job" "0" "$(job_count "$T")"
assert_eq "A1 no hook entry" "" "$(hook_entries "$T")"

# ---- B: with the layer ---------------------------------------------------------
new_target withlayer
run "$T" "core,tooling,stack/docs"
for f in docs-facts.md index.md README.md tooling/docs-facts.cjs tooling/hooks/docs-facts-impact.cjs ci/docs-facts.yml templates/docs-facts.json; do
  assert_eq "B1 vendored .claude/stack/docs/$f" "yes" "$(exists "$T/.claude/stack/docs/$f")"
  assert_eq "B1 manifest lists $f" "1" "$(grep -c "\.claude/stack/docs/$f\$" "$T/.claude/instructions.yml" || true)"
done
assert_eq "B1 manifest records the layer" "1" "$(grep -c '^# layers: .*stack/docs' "$T/.claude/instructions.yml" || true)"
assert_eq "B1 the seeded config is NOT in the manifest" "0" "$(grep -c '\.claude/docs-facts\.json$' "$T/.claude/instructions.yml" || true)"

EXPECT_HOOK='Edit|Write|MultiEdit => node "$CLAUDE_PROJECT_DIR/.claude/stack/docs/tooling/hooks/docs-facts-impact.cjs"'
assert_eq "B2 the hook is wired on Edit|Write|MultiEdit" "$EXPECT_HOOK" "$(hook_entries "$T")"

assert_eq "B3 config seeded" "yes" "$(exists "$T/.claude/docs-facts.json")"
assert_eq "B3 config carries no VENDORED header" "0" "$(grep -c "VENDORED from agent-core" "$T/.claude/docs-facts.json" || true)"
DEFAULTS="$(node -e '
  const c = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  process.stdout.write(JSON.stringify(c));
' "$T/.claude/docs-facts.json")"
assert_eq "B3 config holds the contract defaults" \
  '{"docsPaths":["docs"],"testPaths":[],"lockPath":"docs/facts.lock","baseRef":"origin/HEAD","limits":{"factsPerFile":50,"bodyLines":10,"bodyChars":1000},"coverageThreshold":100,"translationPath":"docs-translated","translationChunk":40,"consistency":{"maxFactsPerPack":200,"maxContextFacts":50},"search":{"maxTocLines":500,"maxResults":20,"maxDepth":3}}' \
  "$DEFAULTS"

assert_eq "B4 the CI job is in .gitlab-ci.yml" "1" "$(job_count "$T")"
CI_TEXT="$(cat "$T/.gitlab-ci.yml")"
assert_has "B4 the job runs check over the vendored script" "$CI_TEXT" "node .claude/stack/docs/tooling/docs-facts.cjs check"
BLOCK="$(awk 'index($0, "agent-core managed block") { c++ } c == 1 { print } index($0, "agent-core managed block") && c == 2 { exit }' "$T/.gitlab-ci.yml")"
assert_has "B4 the job sits inside the managed block" "$BLOCK" "docs-facts-check:"
assert_eq "B4 UI-WEB-142 the rules of the job are the exclusion rule, then when: on_success, exactly: no other filter (runs on every pipeline but the on-demand one)" "  rules:
    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'
      when: never
    - when: on_success" "$(awk '/^docs-facts-check:/ { on = 1; next } on && /^[^[:space:]#]/ { on = 0 } on && /^  rules:/ { r = 1; print; next } on && r && /^    / { print; next } { r = 0 }' "$T/.gitlab-ci.yml")"

# The whole check is green here (#744): the two gitlab fences are vendored but deliberately
# un-wired without a committed .mcp.json, and the check treats that as expected. Section E proves
# the positive and negative layer-hook cases in isolation.
HW_OUT="$(cd "$T" && node "$HOOKS_WIRED" 2>&1)" && HW_RC=0 || HW_RC=$?
assert_eq "B5 check-hooks-wired is green on the bootstrapped consumer (exit code)" "0" "$HW_RC"
case "$HW_OUT" in
  *FOUND:*) fail "B5 check-hooks-wired reports no finding" "$HW_OUT" ;;
esac

# The drift guard (source copy, as agent-core runs it) is green on the bootstrapped consumer: the
# seeded .claude/docs-facts.json is project-owned, not an orphan vendored file (#762). The file-list
# leg reads `git ls-files`, so the consumer is committed first.
(
  cd "$T"
  git add -A >/dev/null 2>&1
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    git commit -q -m seed >/dev/null 2>&1
)
DRIFT_RC=0
DRIFT_OUT="$(cd "$T" && sh "$REPO_ROOT/tooling/instructions-drift.sh" 2>&1)" || DRIFT_RC=$?
assert_eq "B7 the drift guard is green on the bootstrapped consumer (exit code)" "0" "$DRIFT_RC"
[ "$DRIFT_RC" -eq 0 ] || fail "B7 drift guard output" "$(printf '%s' "$DRIFT_OUT" | tail -n 12)"

# Re-sync: an edited config survives; nothing is duplicated.
node -e '
  const fs = require("fs"); const f = process.argv[1];
  const c = JSON.parse(fs.readFileSync(f, "utf8")); c.testPaths = ["tests"]; c.coverageThreshold = 80;
  fs.writeFileSync(f, JSON.stringify(c, null, 2) + "\n");
' "$T/.claude/docs-facts.json"
BEFORE_CFG="$(cat "$T/.claude/docs-facts.json")"
run "$T" "core,tooling,stack/docs"
assert_has "B6 a re-sync reports the config as left alone" "$OUT" "docs-facts.json already exists"
assert_eq "B6 the edited config is byte-identical" "$BEFORE_CFG" "$(cat "$T/.claude/docs-facts.json")"
assert_eq "B6 the job is not duplicated" "1" "$(job_count "$T")"
assert_eq "B6 the hook entry is not duplicated" "$EXPECT_HOOK" "$(hook_entries "$T")"

# ---- C: deselect ------------------------------------------------------------------
run "$T" "core,tooling"
assert_eq "C1 the job is gone" "0" "$(job_count "$T")"
assert_eq "C1 the hook entry is gone" "" "$(hook_entries "$T")"
assert_eq "C1 the vendored hook file is gone" "no" "$(exists "$T/.claude/stack/docs/tooling/hooks/docs-facts-impact.cjs")"
assert_eq "C1 the vendored script is gone" "no" "$(exists "$T/.claude/stack/docs/tooling/docs-facts.cjs")"
assert_eq "C1 the project-owned config stays" "$BEFORE_CFG" "$(cat "$T/.claude/docs-facts.json")"
HW_OUT="$(cd "$T" && node "$HOOKS_WIRED" 2>&1)" && HW_RC=0 || HW_RC=$?
case "$HW_OUT" in
  *docs-facts-impact*|*stack/docs*|*stack\\docs*) fail "C2 check-hooks-wired reports nothing about the layer after deselecting" "$HW_OUT" ;;
esac

# ---- D: the job's own command, as the job runs it --------------------------------
new_target job
run "$T" "core,tooling,stack/docs"
JOB_CMD="$(awk '/^docs-facts-check:/ { on = 1; next } on && /^[^[:space:]#]/ { on = 0 } on && /docs-facts\.cjs check/ { sub(/^[[:space:]]*-[[:space:]]*/, ""); print; exit }' "$T/.gitlab-ci.yml")"
assert_eq "D0 the job command is the vendored check" "node .claude/stack/docs/tooling/docs-facts.cjs check" "$JOB_CMD"
mkdir -p "$T/docs"
: > "$T/docs/.gitkeep"
JOB_RC=0
JOB_OUT="$(cd "$T" && eval "$JOB_CMD" 2>&1)" || JOB_RC=$?
assert_eq "D1 an empty docs/ turns the job red" "1" "$JOB_RC"
printf '### TST-1 — First fact\n- **kind:** info\n\nThe first thing that is true.\n\n### TST-2 — Second fact\n- **kind:** info\n- **depends:** TST-1\n\nThe second thing, which rests on the first.\n' > "$T/docs/facts.md"
INIT_RC=0
INIT_OUT="$(cd "$T" && node .claude/stack/docs/tooling/docs-facts.cjs init 2>&1)" || INIT_RC=$?
assert_eq "D2 init succeeds on a well-formed corpus" "0" "$INIT_RC"
JOB_RC=0
JOB_OUT="$(cd "$T" && eval "$JOB_CMD" 2>&1)" || JOB_RC=$?
assert_eq "D3 the job is green after init" "0" "$JOB_RC"

# ---- E: check-hooks-wired against stack-layer fixtures ---------------------------
E="$WORK_DIR/e1"; mkdir -p "$E/main-hooks" "$E/stack/docs/tooling/hooks"
: > "$E/main-hooks/base.cjs"; : > "$E/stack/docs/tooling/hooks/layer-hook.cjs"
printf '{ "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \\"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/base.cjs\\"" } ] } ], "PostToolUse": [ { "matcher": "Edit", "hooks": [ { "type": "command", "command": "node \\"$CLAUDE_PROJECT_DIR/.claude/stack/docs/tooling/hooks/layer-hook.cjs\\"" } ] } ] } }\n' > "$E/settings.json"
RC=0; OUT="$(node "$HOOKS_WIRED" --settings "$E/settings.json" --hooks-dir "$E/main-hooks" --source-hooks-dir "$E/none" --stack-dir "$E/stack" 2>&1)" || RC=$?
assert_eq "E1 a wired stack-layer hook passes (and is not read as a source-anchor reference)" "0" "$RC"
assert_has "E1 both anchors reported" "$OUT" "stack-layer hook path(s) for docs"
assert_has "E1 the main anchor is still checked as vendored" "$OUT" "OK: 1 hook path(s) referenced"

: > "$E/stack/docs/tooling/hooks/unwired.cjs"
RC=0; OUT="$(node "$HOOKS_WIRED" --settings "$E/settings.json" --hooks-dir "$E/main-hooks" --source-hooks-dir "$E/none" --stack-dir "$E/stack" 2>&1)" || RC=$?
assert_eq "E2 a vendored-but-unwired stack-layer hook fails" "1" "$RC"
assert_has "E2 reported as an orphan" "$OUT" "orphan_on_disk	unwired.cjs"
rm -f "$E/stack/docs/tooling/hooks/unwired.cjs" "$E/stack/docs/tooling/hooks/layer-hook.cjs"
RC=0; OUT="$(node "$HOOKS_WIRED" --settings "$E/settings.json" --hooks-dir "$E/main-hooks" --source-hooks-dir "$E/none" --stack-dir "$E/stack" 2>&1)" || RC=$?
assert_eq "E3 a wired-but-absent stack-layer hook fails" "1" "$RC"
assert_has "E3 reported as missing" "$OUT" "missing_on_disk	layer-hook.cjs"
rm -rf "$E/stack"
RC=0; OUT="$(node "$HOOKS_WIRED" --settings "$E/settings.json" --hooks-dir "$E/main-hooks" --source-hooks-dir "$E/none" --stack-dir "$E/stack" 2>&1)" || RC=$?
assert_eq "E4 a reference to a layer whose tree is absent fails" "1" "$RC"
assert_has "E4 reported as missing" "$OUT" "missing_on_disk	layer-hook.cjs"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: the stack/docs layer vendors its files, wires its PostToolUse hook and its blocking docs-facts-check job, seeds .claude/docs-facts.json once and never overwrites it, removes job and hook on deselect, goes red on an empty docs/ and green after init, and check-hooks-wired covers a stack-layer hook in both directions"
  exit 0
fi
printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1

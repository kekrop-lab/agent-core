#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #728 — the Architect core reaches the main session as an OUTPUT STYLE, and
# bootstrap.sh wires that choice into a consumer's .claude/settings.json without ever overriding the
# consumer's own. Runs the REAL bootstrap.sh end to end (--source this repository, --tag HEAD, so it
# vendors the COMMITTED state of core/ and tooling/) into throwaway targets, and pins:
#
#   1. key absent            -> "outputStyle": "architect" is set, the style file is vendored with its
#                               frontmatter intact, with the /neighbour command it points to, and no
#                               warning is printed;
#   2. key == "architect"    -> left untouched (file byte-identical across the run), no warning;
#   3. key == another style  -> left untouched, and a loud warning naming the Architect core as NOT active,
#                               the value found and both ways out comes after the wiring output (end-of-run block);
#   4. a legacy SessionStart entry that printed the old payload, or one printing the style source file (a
#      stand-in until the style is vendored) -> removed, outputStyle set, every other SessionStart entry kept,
#      and no payload file is vendored any more.
#
# Why it lives at the repo root, outside every vendored layer: it tests this repository's own release
# machinery. CI picks it up through the tests-core job in .gitlab-ci.yml. Needs bash, git
# and node; no token, no network beyond the local --source read.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-CORE-6 (cases 1, 2, 3: the key is set only when absent)
#   VEN-CORE-7 (case 3: the end-of-run warning naming the value found and both ways out)
#   VEN-CORE-8 (cases 4, 5, 6: a retired Architect-core SessionStart entry is removed, every other one stays)
# Usage: bash tests/bootstrap-output-style.test.sh
# Exit: 0 and one OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-output-style-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# run_bootstrap <name> [settings-json-text] — fresh target; seeds .claude/settings.json when text is given.
# Leaves the target in $WORK_DIR/<name>/ and the run's combined output in $OUT; fails the whole test if the
# run itself exits non-zero (a warning must never turn a sync red).
run_bootstrap() {
  local name="$1" seed="${2-}"
  TARGET="$WORK_DIR/$name"
  mkdir -p "$TARGET/.claude"
  if [ -n "$seed" ]; then printf '%s' "$seed" > "$TARGET/.claude/settings.json"; fi
  local rc=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$TARGET" --tag HEAD --source "$REPO_ROOT" --layers core,tooling \
    --source-url "file://$REPO_ROOT" 2>&1)" || rc=$?
  if [ "$rc" -ne 0 ]; then
    echo "ERROR: bootstrap.sh exited $rc for case $name" >&2
    printf '%s\n' "$OUT" >&2
    exit 1
  fi
}

# json_get <file> <js-expression over s> — prints the expression's value (undefined -> empty).
json_get() {
  node -e 'const s = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const v = eval(process.argv[2]); process.stdout.write(v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));' "$1" "$2"
}

WARN_HEAD="WARNING: the Architect core is NOT active in this project."

# --- 1. key absent -------------------------------------------------------
run_bootstrap absent '{"model":"sonnet"}'
[ "$(json_get "$TARGET/.claude/settings.json" 's.outputStyle')" = "architect" ] \
  || fail "absent: outputStyle set" "got: $(json_get "$TARGET/.claude/settings.json" 's.outputStyle')"
[ "$(json_get "$TARGET/.claude/settings.json" 's.model')" = "sonnet" ] \
  || fail "absent: the consumer's other keys survive" "model changed"
case "$OUT" in *"$WARN_HEAD"*) fail "absent: no warning" "the warning was printed for an absent key" ;; esac
STYLE="$TARGET/.claude/output-styles/architect.md"
[ -f "$STYLE" ] || fail "absent: style file vendored" "missing $STYLE"
if [ -f "$STYLE" ]; then
  [ "$(sed -n 1p "$STYLE")" = "---" ] || fail "absent: frontmatter opens the file" "line 1 is: $(sed -n 1p "$STYLE")"
  grep -q '^name: architect$' "$STYLE" || fail "absent: frontmatter names the style" "no 'name: architect' line"
  grep -q '^keep-coding-instructions: true$' "$STYLE" || fail "absent: default prompt kept" "no 'keep-coding-instructions: true' line"
  grep -q '^# Role: Architect' "$STYLE" || fail "absent: the whole core is the body" "no '# Role: Architect' heading"
fi
# The vendored copy is the source plus the one VENDORED header line bootstrap.sh inserts after the frontmatter.
cmp -s <(sed '/^<!-- VENDORED from agent-core@/d' "$TARGET/.claude/commands/neighbour.md") <(git -C "$REPO_ROOT" show HEAD:core/commands/neighbour.md) \
  || fail "absent: /neighbour vendored" ".claude/commands/neighbour.md is missing or differs from the source"
grep -qF 'run `/neighbour`' "$STYLE" || fail "absent: the Architect core points to /neighbour" "no pointer in $STYLE"
[ ! -e "$TARGET/.claude/tooling/hooks/architect-default.txt" ] \
  || fail "absent: no payload file vendored" "architect-default.txt is still vendored"
HOOK_TEXT="$(json_get "$TARGET/.claude/settings.json" 's.hooks')"
case "$HOOK_TEXT" in *architect-default*) fail "absent: no hook prints the core" "settings.json still names architect-default" ;; esac

# Second run on the same target: idempotent, still silent about warnings, file value-stable.
BEFORE="$(cat "$TARGET/.claude/settings.json")"
OUT_FIRST="$OUT"
OUT="$(bash "$BOOTSTRAP_SH" --target "$TARGET" --tag HEAD --source "$REPO_ROOT" --layers core,tooling --source-url "file://$REPO_ROOT" 2>&1)"
[ "$(cat "$TARGET/.claude/settings.json")" = "$BEFORE" ] || fail "absent: second run is a no-op on settings.json" "file changed"
case "$OUT" in *"$WARN_HEAD"*) fail "absent: second run prints no warning" "warning printed" ;; esac
case "$OUT_FIRST" in *'output style: set "outputStyle" to "architect"'*) ;; *) fail "absent: the first run says it set the key" "no 'output style: set' line" ;; esac

# --- 2. key already "architect" -----------------------------------------
SEED2='{
    "outputStyle":   "architect",
  "agentPushNotifEnabled": false
}
'
run_bootstrap same "$SEED2"
[ "$(json_get "$TARGET/.claude/settings.json" 's.outputStyle')" = "architect" ] || fail "same: value kept" "outputStyle changed"
[ "$(json_get "$TARGET/.claude/settings.json" 's.agentPushNotifEnabled')" = "false" ] || fail "same: another own key kept" "agentPushNotifEnabled changed"
case "$OUT" in *"$WARN_HEAD"*) fail "same: no warning" "warning printed although the style is already the Architect's" ;; esac
case "$OUT" in *'output style: set'*) fail "same: not reported as set" "reported setting a key that was already there" ;; esac

# --- 3. key set to a different style ------------------------------------
# AGENT_CORE_WARNINGS_FILE is how tooling/apply.sh collects the end-of-run warnings to repeat them last.
export AGENT_CORE_WARNINGS_FILE="$WORK_DIR/collected-warnings.txt"
: > "$AGENT_CORE_WARNINGS_FILE"
run_bootstrap other '{"outputStyle":"Explanatory","model":"opus"}'
case "$(cat "$AGENT_CORE_WARNINGS_FILE")" in *"$WARN_HEAD"*) ;; *) fail "other: the warning is also appended to AGENT_CORE_WARNINGS_FILE" "file: $(cat "$AGENT_CORE_WARNINGS_FILE")" ;; esac
unset AGENT_CORE_WARNINGS_FILE
[ "$(json_get "$TARGET/.claude/settings.json" 's.outputStyle')" = "Explanatory" ] \
  || fail "other: the consumer's style is never overwritten" "got: $(json_get "$TARGET/.claude/settings.json" 's.outputStyle')"
case "$OUT" in *"$WARN_HEAD"*) ;; *) fail "other: warning printed" "no '$WARN_HEAD' in the output" ;; esac
case "$OUT" in *'"outputStyle": "Explanatory"'*) ;; *) fail "other: warning names the value found" "no '\"outputStyle\": \"Explanatory\"' in the output" ;; esac
case "$OUT" in *'1. Switch: set "outputStyle": "architect"'*) ;; *) fail "other: warning names choice 1 (switch)" "choice 1 missing" ;; esac
case "$OUT" in *'2. Keep your own style'*) ;; *) fail "other: warning names choice 2 (merge into a project-owned style)" "choice 2 missing" ;; esac
# Position, not "last": other end-of-run notices may follow it. It must come after wire_mcp_json's own
# output (its ".mcp.json:" lines), i.e. in the end-of-run block.
POS="$(printf '%s\n' "$OUT" | awk -v h="$WARN_HEAD" 'index($0, ".mcp.json:") { m = NR } index($0, h) { w = NR } END { print (m > 0 && w > m) ? "yes" : "no" }')"
[ "$POS" = "yes" ] || fail "other: the warning follows the wiring output" "warning is not after the .mcp.json lines"
# The style file is vendored regardless — the consumer needs it for either choice.
[ -f "$TARGET/.claude/output-styles/architect.md" ] || fail "other: style file still vendored" "missing"

# --- 4. a legacy hook entry that printed the old payload ----------------
SEED4='{
  "hooks": {
    "SessionStart": [
      {"hooks": [{"type": "command", "shell": "bash", "command": "cat \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/architect-default.txt\""}]},
      {"matcher": "startup", "hooks": [{"type": "command", "command": "echo consumer-own-hook"}]}
    ]
  }
}
'
run_bootstrap legacy "$SEED4"
SS="$(json_get "$TARGET/.claude/settings.json" 's.hooks.SessionStart')"
case "$SS" in *architect-default*) fail "legacy: the payload hook is removed" "still present: $SS" ;; esac
case "$SS" in *consumer-own-hook*) ;; *) fail "legacy: a consumer's own SessionStart hook survives" "gone: $SS" ;; esac
case "$SS" in *version-check.cjs*) ;; *) fail "legacy: the other shipped SessionStart hooks stay wired" "version-check.cjs missing: $SS" ;; esac
[ "$(json_get "$TARGET/.claude/settings.json" 's.outputStyle')" = "architect" ] || fail "legacy: outputStyle set" "not set"
case "$OUT" in *"removed the SessionStart entry that printed the Architect core"*) ;; *) fail "legacy: the removal is reported" "no removal line" ;; esac

# --- 5. the stand-in hook that prints the style SOURCE file (a project bridging until it can vendor it) ---
# No outputStyle key: the re-sync must remove the stand-in, set the key, keep every other SessionStart hook.
SEED5='{
  "hooks": {
    "SessionStart": [
      {"hooks": [{"type": "command", "shell": "bash", "command": "cat \"$CLAUDE_PROJECT_DIR/core/output-styles/architect.md\""}]},
      {"matcher": "startup", "hooks": [{"type": "command", "command": "echo consumer-own-hook"}]}
    ]
  }
}
'
run_bootstrap bridge "$SEED5"
SS="$(json_get "$TARGET/.claude/settings.json" 's.hooks.SessionStart')"
case "$SS" in *output-styles/architect.md*) fail "bridge: the stand-in hook is removed" "still present: $SS" ;; esac
case "$SS" in *consumer-own-hook*) ;; *) fail "bridge: a consumer's own SessionStart hook survives" "gone: $SS" ;; esac
case "$SS" in *version-check.cjs*) ;; *) fail "bridge: the shipped SessionStart hooks stay wired" "version-check.cjs missing: $SS" ;; esac
[ "$(json_get "$TARGET/.claude/settings.json" 's.outputStyle')" = "architect" ] || fail "bridge: outputStyle set once the stand-in is gone" "not set"
case "$OUT" in *"removed the SessionStart entry that printed the Architect core"*) ;; *) fail "bridge: the removal is reported" "no removal line" ;; esac

# --- 6. consumer hooks that merely mention the style path are NOT ours and must survive -----------------
SEED6='{
  "hooks": {
    "SessionStart": [
      {"hooks": [{"type": "command", "command": "node scripts/check-style.cjs .claude/output-styles/architect.md"}]},
      {"hooks": [{"type": "command", "command": "cat \"$CLAUDE_PROJECT_DIR/my-output-styles/architect.md\""}]},
      {"hooks": [{"type": "command", "command": "cat \"$CLAUDE_PROJECT_DIR/.claude/output-styles/architect.md\""}]},
      {"hooks": [{"type": "command", "command": "cat \"$CLAUDE_PROJECT_DIR/core/output-styles/architect.md\" | head -n 3"}]},
      {"hooks": [{"type": "command", "command": "cat \"$CLAUDE_PROJECT_DIR/docs/architect-default.txt\""}]}
    ]
  }
}
'
run_bootstrap keep "$SEED6"
SS="$(json_get "$TARGET/.claude/settings.json" 's.hooks.SessionStart')"
for needle in 'check-style.cjs' 'my-output-styles/architect.md' '.claude/output-styles/architect.md' '| head -n 3' 'docs/architect-default.txt'; do
  case "$SS" in *"$needle"*) ;; *) fail "keep: a consumer hook mentioning the style path survives ($needle)" "gone: $SS" ;; esac
done
case "$OUT" in *"removed the SessionStart entry that printed the Architect core"*) fail "keep: no removal is reported" "a removal line was printed" ;; esac

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo "" >&2
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: bootstrap.sh delivers the Architect core as an output style — sets outputStyle only when absent (style file vendored, default prompt kept), leaves an existing architect untouched, never overwrites another style and ends its run with a loud warning naming both ways out, and removes a legacy SessionStart entry that printed the old payload while keeping every other SessionStart hook"

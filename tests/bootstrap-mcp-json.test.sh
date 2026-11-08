#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for Task #290's step 6 in bootstrap.sh: generating and
# merging a target's own .mcp.json from its GitLab coordinates.
#
# Three pieces of REAL bootstrap.sh text are extracted and exercised directly
# (the same anchor/heredoc-boundary-extraction technique already established
# by tests/bootstrap-target-resolution.test.sh and
# tests/sync-instructions-layers.test.sh — never a hand-copied lookalike, so
# a later reshaping of the real script is caught here instead of this file
# quietly testing a stale copy of itself):
#
#   Part A — the --mcp-host/--mcp-project-id pairing preflight check (one
#   given without the other is a usage error, not a silent partial guess).
#
#   Part B — mcp_extract_param_row() + the coordinate-resolution block:
#   flags win over .claude/project_params.md §1; a `<...>` placeholder row
#   (or a missing file) counts as absent, never guessed past; --mcp-server-path
#   falls back to the ordinary consumer path.
#
#   Part C — the embedded Node script (the MCP_NODE_EOF heredoc) that
#   generates/merges the actual .mcp.json: role list read from the vendored
#   policy.cjs (never a second hardcoded copy), merge-not-clobber discipline
#   (a consumer's own unrelated mcpServers entry, and an existing entry's own
#   customized command/args, both survive untouched), and — the specific
#   regression this file locks — an idempotent re-run against a
#   HAND-FORMATTED .mcp.json (single-line `args` array, the exact shape this
#   repository's own committed .mcp.json uses) must report "already up to
#   date (unchanged)" and leave the file BYTE-IDENTICAL, not merely
#   value-identical: a first version of this step compared
#   `JSON.stringify(data, null, 2) === original` (TEXT equality), which
#   reformatted every entry's `args` array into a multi-line shape on every
#   single run even when nothing had changed — caught only by this
#   repository's OWN rehearsal against a scratch copy of its own .mcp.json,
#   never by an earlier, narrower case that always fed already-multi-line
#   input. Fixed by comparing parsed VALUES (deepEqual) instead of
#   serialized text. The merge_js heredoc ITSELF stays agnostic about
#   MCP_GITLAB_PROJECT_CONFIG's own default — it merely sets the key when its
#   own "projectConfig" argument is non-empty, exactly like
#   MCP_GITLAB_REPO_LABEL/MCP_GITLAB_SECRETS_DIR — so Part C's own cases below
#   test that pass-through directly, by argument, the same way #565's
#   original oracle did.
#
#   Part D — the ONE-LINE default computation
#   (`MCP_PROJECT_CONFIG="${MCP_PROJECT_CONFIG_ARG:-.claude/mcp-gitlab-config.json}"`,
#   agent-core Task #578, decision 2) that sits BETWEEN the CLI flag parsing
#   and Part C's own merge_js call in the real script: --mcp-project-config
#   omitted resolves to the default path; given, it wins verbatim. This is
#   the piece that actually makes MCP_GITLAB_PROJECT_CONFIG unconditional on
#   every generated/refreshed entry — Part C alone, by construction, could
#   never prove that, since it only ever sees whatever value it is handed.
#
# Deliberately does NOT invoke bootstrap.sh end-to-end (that is what a real
# rehearsal on a throwaway consumer is for, not a fast per-commit oracle) —
# each part below runs only the specific extracted fragment against
# purpose-built fixtures.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-BOOT-10 (the --mcp-host/--mcp-project-id pair rule and the coordinate precedence)
# Usage: bash tests/bootstrap-mcp-json.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-CONF-5 — MCP_GITLAB_PROJECT_CONFIG defaults to the seeded config path on every entry
#   MCP-REG-3 — bootstrap.sh generates .mcp.json from the vendored ROLES
#   MCP-REG-4 — an entry is written for every role
#   MCP-REG-5 — --mcp-host and --mcp-project-id are a pair
#   MCP-REG-6 — every entry carries the connection env vars and the project-config variable
#   MCP-REG-7 — the flags are optional once project_params.md section 1 is filled
#   MCP-REG-8 — the step skips with an explanation when no coordinates are available
#   MCP-REG-9 — an existing .mcp.json is merged and never clobbered
#   MCP-REG-10 — generation reports the two-pass NOT-yet-armed reminder
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"
POLICY_CJS_SRC="$REPO_ROOT/tooling/mcp-gitlab/policy.cjs"
# policy.cjs itself require()s tooling/check-status-transitions.cjs (its own
# ALLOWED_TRANSITIONS source, see policy.cjs's own header) — a fixture that
# copies policy.cjs alone fails to load with a real, unrelated require()
# error, never reaching the SKIPPED/created path this file actually tests.
CHECK_STATUS_TRANSITIONS_SRC="$REPO_ROOT/tooling/check-status-transitions.cjs"
# Task #303 rework round 2 — the mcp_merge_js heredoc now ALSO requires the
# real tooling/deep-equal.cjs UNCONDITIONALLY once ROLES has resolved (no
# ran/armed gate: `tooling` is always the effective layer set for a real
# bootstrap.sh run, so this file is always present in a real target by the
# time the merge reaches its deep-value comparison — see mcp_merge_js's own
# header comment at that require site for the full "why unconditional"
# rationale). Copied into every make_target() fixture below the SAME way
# policy.cjs/check-status-transitions.cjs already are, for the identical
# reason: a real bootstrap run vendors this file into every target
# regardless of which case is under test, so a fixture that omits it is not
# a faithful stand-in for a real target.
DEEP_EQUAL_SRC="$REPO_ROOT/tooling/deep-equal.cjs"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
RELEASE_PLAN_STEPS_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs"
[ -f "$RELEASE_PLAN_STEPS_SRC" ] || { echo "ERROR: release-plan-steps.cjs not found at $RELEASE_PLAN_STEPS_SRC" >&2; exit 1; }
FACTS_FIELD_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/facts-field.cjs"
[ -f "$FACTS_FIELD_SRC" ] || { echo "ERROR: facts-field.cjs not found at $FACTS_FIELD_SRC" >&2; exit 1; }
UI_ELEMENTS_FIELD_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/ui-elements-field.cjs"
[ -f "$UI_ELEMENTS_FIELD_SRC" ] || { echo "ERROR: ui-elements-field.cjs not found at $UI_ELEMENTS_FIELD_SRC" >&2; exit 1; }
REQUIREMENTS_FIELD_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/requirements-field.cjs"
[ -f "$REQUIREMENTS_FIELD_SRC" ] || { echo "ERROR: requirements-field.cjs not found at $REQUIREMENTS_FIELD_SRC" >&2; exit 1; }
TOKEN_TYPES_SRC="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/token-types.cjs"
[ -f "$TOKEN_TYPES_SRC" ] || { echo "ERROR: token-types.cjs not found at $TOKEN_TYPES_SRC" >&2; exit 1; }
[ -f "$POLICY_CJS_SRC" ] || { echo "ERROR: policy.cjs not found at $POLICY_CJS_SRC" >&2; exit 1; }
[ -f "$CHECK_STATUS_TRANSITIONS_SRC" ] || { echo "ERROR: check-status-transitions.cjs not found at $CHECK_STATUS_TRANSITIONS_SRC" >&2; exit 1; }
[ -f "$DEEP_EQUAL_SRC" ] || { echo "ERROR: deep-equal.cjs not found at $DEEP_EQUAL_SRC" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-mcp-json-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

assert_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*) return 0 ;;
  esac
  fail "$label" "expected output to contain \"$needle\" — got: $haystack"
}

assert_not_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*) fail "$label" "expected output NOT to contain \"$needle\" — got: $haystack" ;;
  esac
}

assert_eq() {
  local label="$1" expected="$2" got="$3"
  [ "$got" = "$expected" ] && return 0
  fail "$label" "expected \"$expected\", got \"$got\""
}

# === Part A — --mcp-host / --mcp-project-id pairing preflight ==============
PREFLIGHT_START='if { [ -n "$MCP_HOST_ARG" ] && [ -z "$MCP_PROJECT_ID_ARG" ]; } || \'
PREFLIGHT_END_ECHO='  echo "ERROR: --mcp-host and --mcp-project-id must be given together (or not at all)" >&2'
PREFLIGHT_START_LINE="$(grep -n -F -x "$PREFLIGHT_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
PREFLIGHT_ECHO_LINE="$(grep -n -F -x "$PREFLIGHT_END_ECHO" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$PREFLIGHT_START_LINE" ] && [ -n "$PREFLIGHT_ECHO_LINE" ] || {
  echo "ERROR: could not locate the --mcp-host/--mcp-project-id pairing preflight in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PREFLIGHT_END_LINE=$((PREFLIGHT_ECHO_LINE + 2))
PREFLIGHT_SNIPPET_FILE="$WORK_DIR/preflight-snippet.sh"
sed -n "${PREFLIGHT_START_LINE},${PREFLIGHT_END_LINE}p" "$BOOTSTRAP_SH" > "$PREFLIGHT_SNIPPET_FILE"
[ "$(tail -1 "$PREFLIGHT_SNIPPET_FILE")" = "fi" ] || {
  echo "ERROR: extracted preflight snippet does not end with a bare 'fi' — extraction is desynced, has bootstrap.sh been reshaped?" >&2
  cat "$PREFLIGHT_SNIPPET_FILE" >&2
  exit 1
}

# run_preflight <mcp-host-arg> <mcp-project-id-arg>
# Prints "0" (allowed) or the captured exit code (rejected) on stdout.
run_preflight() {
  local host_arg="$1" pid_arg="$2" rc
  (
    MCP_HOST_ARG="$host_arg"
    MCP_PROJECT_ID_ARG="$pid_arg"
    # shellcheck disable=SC1090
    . "$PREFLIGHT_SNIPPET_FILE"
  ) >/dev/null 2>&1 && rc=0 || rc=$?
  printf '%s' "$rc"
}

assert_eq "preflight: both given — allowed" "0" "$(run_preflight "http://x" "1")"
assert_eq "preflight: neither given — allowed (falls back to project_params.md)" "0" "$(run_preflight "" "")"
assert_eq "preflight: host only — rejected" "1" "$(run_preflight "http://x" "")"
assert_eq "preflight: project id only — rejected" "1" "$(run_preflight "" "1")"

# === Part B — coordinate resolution (flags vs. project_params.md §1) =======
RESOLVE_START='mcp_extract_param_row() {'
RESOLVE_END='MCP_SERVER_PATH="${MCP_SERVER_PATH_ARG:-.claude/tooling/mcp-gitlab/supervisor.cjs}"'
RESOLVE_START_LINE="$(grep -n -F -x "$RESOLVE_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
RESOLVE_END_LINE="$(grep -n -F -x "$RESOLVE_END" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$RESOLVE_START_LINE" ] && [ -n "$RESOLVE_END_LINE" ] || {
  echo "ERROR: could not locate the coordinate-resolution snippet in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
RESOLVE_SNIPPET_FILE="$WORK_DIR/resolve-snippet.sh"
sed -n "${RESOLVE_START_LINE},${RESOLVE_END_LINE}p" "$BOOTSTRAP_SH" > "$RESOLVE_SNIPPET_FILE"

# run_resolve <target-dir> <mcp-host-arg> <mcp-project-id-arg> <mcp-server-path-arg>
# Prints "MCP_HOST|MCP_PROJECT_ID|MCP_COORD_SOURCE|MCP_SERVER_PATH".
run_resolve() {
  local target="$1" host_arg="$2" pid_arg="$3" server_path_arg="$4"
  (
    TARGET="$target"
    MCP_HOST_ARG="$host_arg"
    MCP_PROJECT_ID_ARG="$pid_arg"
    MCP_SERVER_PATH_ARG="$server_path_arg"
    # shellcheck disable=SC1090
    . "$RESOLVE_SNIPPET_FILE"
    printf '%s|%s|%s|%s' "$MCP_HOST" "$MCP_PROJECT_ID" "$MCP_COORD_SOURCE" "$MCP_SERVER_PATH"
  )
}

PPM_DIR_FILLED="$WORK_DIR/ppm-filled"
mkdir -p "$PPM_DIR_FILLED/.claude"
cat > "$PPM_DIR_FILLED/.claude/project_params.md" <<'EOF'
| GitLab host (base URL, no trailing `/api`) | `http://localhost:8929` |
| Numeric project id | `3` |
EOF

PPM_DIR_PLACEHOLDER="$WORK_DIR/ppm-placeholder"
mkdir -p "$PPM_DIR_PLACEHOLDER/.claude"
cat > "$PPM_DIR_PLACEHOLDER/.claude/project_params.md" <<'EOF'
| GitLab host (base URL, no trailing `/api`) | `<https://gitlab.example.com>` |
| Numeric project id | `<123>` |
EOF

PPM_DIR_MISSING="$WORK_DIR/ppm-missing"
mkdir -p "$PPM_DIR_MISSING"

assert_eq "resolve: flags win over a filled project_params.md" \
  "http://flag-host|99|--mcp-host / --mcp-project-id flags|.claude/tooling/mcp-gitlab/supervisor.cjs" \
  "$(run_resolve "$PPM_DIR_FILLED" "http://flag-host" "99" "")"

assert_eq "resolve: no flags, falls back to a filled project_params.md" \
  "http://localhost:8929|3|.claude/project_params.md §1|.claude/tooling/mcp-gitlab/supervisor.cjs" \
  "$(run_resolve "$PPM_DIR_FILLED" "" "" "")"

assert_eq "resolve: no flags, placeholder rows count as absent — none" \
  "||none|.claude/tooling/mcp-gitlab/supervisor.cjs" \
  "$(run_resolve "$PPM_DIR_PLACEHOLDER" "" "" "")"

assert_eq "resolve: no flags, no project_params.md at all — none" \
  "||none|.claude/tooling/mcp-gitlab/supervisor.cjs" \
  "$(run_resolve "$PPM_DIR_MISSING" "" "" "")"

assert_eq "resolve: --mcp-server-path overrides the default" \
  "http://flag-host|99|--mcp-host / --mcp-project-id flags|custom/path.cjs" \
  "$(run_resolve "$PPM_DIR_FILLED" "http://flag-host" "99" "custom/path.cjs")"

# === Part C — the embedded merge_js (MCP_NODE_EOF heredoc) =================
HEREDOC_START_LINE="$(grep -n -F "cat > \"\$mcp_merge_js\" <<'MCP_NODE_EOF'" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
HEREDOC_END_LINE="$(grep -n -x 'MCP_NODE_EOF' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEREDOC_START_LINE" ] && [ -n "$HEREDOC_END_LINE" ] || {
  echo "ERROR: could not locate the mcp_merge_js MCP_NODE_EOF heredoc in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
MERGE_JS_FILE="$WORK_DIR/mcp-merge.cjs"
sed -n "$((HEREDOC_START_LINE + 1)),$((HEREDOC_END_LINE - 1))p" "$BOOTSTRAP_SH" > "$MERGE_JS_FILE"
node --check "$MERGE_JS_FILE" || {
  echo "ERROR: the extracted mcp_merge_js script is not valid JavaScript — has the heredoc been reshaped?" >&2
  exit 1
}

# === Part D — the ONE-LINE MCP_PROJECT_CONFIG default computation
# (agent-core Task #578, decision 2) =========================================
PROJECT_CONFIG_DEFAULT_LINE_NO="$(grep -n -F 'MCP_PROJECT_CONFIG="${MCP_PROJECT_CONFIG_ARG:-.claude/mcp-gitlab-config.json}"' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$PROJECT_CONFIG_DEFAULT_LINE_NO" ] || {
  echo "ERROR: could not locate the MCP_PROJECT_CONFIG default-computation line in $BOOTSTRAP_SH — has it been reshaped or the default value changed?" >&2
  exit 1
}
PART_D_FILE="$WORK_DIR/part-d.sh"
sed -n "${PROJECT_CONFIG_DEFAULT_LINE_NO}p" "$BOOTSTRAP_SH" > "$PART_D_FILE"

# resolve_project_config <mcp-project-config-arg>
# Runs the REAL extracted default-computation line and prints the resulting
# MCP_PROJECT_CONFIG value — "" for the ARG models an omitted --mcp-project-config
# flag (MCP_PROJECT_CONFIG_ARG's own shell default, set near bootstrap.sh's
# own argument-parsing block).
resolve_project_config() {
  local arg="$1"
  MCP_PROJECT_CONFIG_ARG="$arg" bash -c '
    set -eu
    . "'"$PART_D_FILE"'"
    printf "%s" "$MCP_PROJECT_CONFIG"
  '
}

# make_target <name> [mcp-json-content]
# Builds a scratch target directory carrying the REAL, current policy.cjs at
# .claude/tooling/mcp-gitlab/policy.cjs (so this oracle always tests against
# the actual role list, never a second hand-typed copy of it) and the REAL
# deep-equal.cjs at .claude/tooling/ (Task #303 rework round 2 — the merge
# reaches an unconditional require for it once ROLES has resolved), optionally
# seeded with an existing .mcp.json. Prints the absolute directory path.
make_target() {
  local name="$1" mcp_json="${2:-}" dir
  dir="$WORK_DIR/target-$name"
  rm -rf "$dir"
  mkdir -p "$dir/.claude/tooling/mcp-gitlab"
  cp "$POLICY_CJS_SRC" "$dir/.claude/tooling/mcp-gitlab/policy.cjs"
  cp "$CHECK_STATUS_TRANSITIONS_SRC" "$dir/.claude/tooling/check-status-transitions.cjs"
  cp "$DEEP_EQUAL_SRC" "$dir/.claude/tooling/deep-equal.cjs"
  # policy.cjs builds its role set from layer-roles.cjs (the core roles plus the roles of selected layers).
  cp "$REPO_ROOT/tooling/layer-roles.cjs" "$dir/.claude/tooling/layer-roles.cjs"
  # policy.cjs also require()s tools/lib/release-plan-steps.cjs at load (its releasePlan config validation);
  # a real bootstrap run vendors that file with the rest of tooling/, so the fixture must carry it too.
  mkdir -p "$dir/.claude/tooling/mcp-gitlab/tools/lib"
  cp "$RELEASE_PLAN_STEPS_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs"
  # Likewise tools/lib/facts-field.cjs (the Facts block format policy.cjs renders and parses).
  cp "$FACTS_FIELD_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/facts-field.cjs"
  # And tools/lib/ui-elements-field.cjs (the UI-elements block format, required by facts-field.cjs).
  cp "$UI_ELEMENTS_FIELD_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/ui-elements-field.cjs"
  # And tools/lib/requirements-field.cjs (the Issue requirement block format, required by policy.cjs the same way).
  cp "$REQUIREMENTS_FIELD_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/requirements-field.cjs"
  # And tools/lib/token-types.cjs (the token type table policy.cjs narrows DevOps by).
  cp "$TOKEN_TYPES_SRC" "$dir/.claude/tooling/mcp-gitlab/tools/lib/token-types.cjs"
  if [ -n "$mcp_json" ]; then
    printf '%s' "$mcp_json" > "$dir/.mcp.json"
  fi
  printf '%s' "$dir"
}

# run_merge <target-dir> <host> <project-id> <repo-label> <secrets-dir> <project-config> <server-path> <coord-source>
# Runs the real extracted script against <target-dir>/.mcp.json. Prints
# stdout+stderr; the run's exit code is left in $LAST_MERGE_EXIT_FILE (a
# file, not a shell variable — every call site below captures this
# function's own stdout via $(...), a subshell boundary a plain variable
# assignment inside it would not survive, same reasoning as
# tests/bootstrap-target-resolution.test.sh's run_arming_check()).
# <project-config> (Task #565) sits between <secrets-dir> and <server-path>,
# the exact positional slot wire_mcp_json's own invocation line in
# bootstrap.sh passes $MCP_PROJECT_CONFIG_ARG at — every call site below was
# updated in the SAME commit that inserted it there, never left stale.
LAST_MERGE_EXIT_FILE="$WORK_DIR/last-merge-exit"
run_merge() {
  local dir="$1" host="$2" pid="$3" label="$4" secrets="$5" project_config="$6" server_path="$7" coord="$8" out rc
  out="$(node "$MERGE_JS_FILE" "$dir/.mcp.json" "$dir" "$host" "$pid" "$label" "$secrets" "$project_config" "$server_path" "$coord" 2>&1)" && rc=0 || rc=$?
  printf '%s' "$rc" > "$LAST_MERGE_EXIT_FILE"
  printf '%s' "$out"
}
last_merge_exit() { cat "$LAST_MERGE_EXIT_FILE"; }

roles_in() {
  node -e '
    const fs = require("fs");
    const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    console.log(Object.keys(d.mcpServers || {}).sort().join(","));
  ' "$1"
}

# --- Case: no determinable host/project id — SKIPPED, no file written -----
T1="$(make_target no-coords)"
OUT1="$(run_merge "$T1" "" "" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "none")"
assert_contains "no coords: reports SKIPPED" "SKIPPED" "$OUT1"
assert_eq "no coords: exits 0 (a legitimate non-fatal outcome)" "0" "$(last_merge_exit)"
if [ -f "$T1/.mcp.json" ]; then
  fail "no coords: must not create .mcp.json at all" "file exists after a coords-less run"
fi

# --- Case: policy.cjs missing entirely — SKIPPED, exits 0 ------------------
T2="$WORK_DIR/target-no-policy"
mkdir -p "$T2/.claude/tooling/mcp-gitlab"
OUT2="$(run_merge "$T2" "http://x" "1" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "policy.cjs missing: reports SKIPPED naming the load failure" "SKIPPED" "$OUT2"
assert_eq "policy.cjs missing: exits 0 (not adopted yet is not a failure)" "0" "$(last_merge_exit)"

# --- Case: policy.cjs exports no usable ROLES list --------------------------
T3="$WORK_DIR/target-empty-roles"
mkdir -p "$T3/.claude/tooling/mcp-gitlab"
echo 'module.exports = { ROLES: [] };' > "$T3/.claude/tooling/mcp-gitlab/policy.cjs"
OUT3="$(run_merge "$T3" "http://x" "1" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "empty ROLES: reports SKIPPED" "SKIPPED" "$OUT3"
assert_eq "empty ROLES: exits 0" "0" "$(last_merge_exit)"

# --- Case: fresh creation — one entry per role, correct env, default path --
T4="$(make_target fresh)"
OUT4="$(run_merge "$T4" "http://localhost:8929" "3" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "fresh: reports created" "created with 7 role entries" "$OUT4"
assert_contains "fresh: prints the two-pass NOT-yet-armed reminder" "NOT yet armed" "$OUT4"
assert_eq "fresh: exits 0" "0" "$(last_merge_exit)"
assert_eq "fresh: seven mcp-gitlab-<role> entries, alphabetical" \
  "mcp-gitlab-architect,mcp-gitlab-coder,mcp-gitlab-devops,mcp-gitlab-qa,mcp-gitlab-reviewer,mcp-gitlab-runner,mcp-gitlab-tech-writer" \
  "$(roles_in "$T4/.mcp.json")"
CODER_ENTRY="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["mcp-gitlab-coder"]))' "$T4/.mcp.json")"
assert_contains "fresh: coder entry uses the default consumer server path" '".claude/tooling/mcp-gitlab/supervisor.cjs"' "$CODER_ENTRY"
assert_contains "fresh: coder entry carries the resolved host" '"MCP_GITLAB_HOST":"http://localhost:8929"' "$CODER_ENTRY"
assert_contains "fresh: coder entry carries the resolved project id" '"MCP_GITLAB_PROJECT_ID":"3"' "$CODER_ENTRY"
assert_contains "fresh: coder entry's role matches its own key" '"MCP_GITLAB_ROLE":"coder"' "$CODER_ENTRY"
assert_not_contains "fresh: no repo label set when none was given" "MCP_GITLAB_REPO_LABEL" "$CODER_ENTRY"
assert_not_contains "fresh: no secrets dir set when none was given" "MCP_GITLAB_SECRETS_DIR" "$CODER_ENTRY"

# --- Case: --mcp-server-path is honoured on a NEWLY created entry ----------
T5="$(make_target fresh-custom-path)"
run_merge "$T5" "http://localhost:8929" "3" "" "" "" "custom/path/server.cjs" "flags" >/dev/null
CODER_ENTRY_5="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["mcp-gitlab-coder"]))' "$T5/.mcp.json")"
assert_contains "custom server path: honoured on a fresh entry" '"custom/path/server.cjs"' "$CODER_ENTRY_5"

# --- Case: merge into an existing .mcp.json — unrelated entry and a role's
# own customized command/args both survive untouched; only env is refreshed.
EXISTING_MCP='{
  "mcpServers": {
    "my-other-server": {"command": "node", "args": ["some/other.js"], "env": {"FOO": "bar"}},
    "mcp-gitlab-coder": {"command": "custom-node", "args": ["custom/path/server.cjs"], "env": {"MCP_GITLAB_HOST": "http://old-host", "MCP_GITLAB_PROJECT_ID": "1", "MCP_GITLAB_ROLE": "coder"}}
  }
}'
T6="$(make_target merge)"
printf '%s' "$EXISTING_MCP" > "$T6/.mcp.json"
OUT6="$(run_merge "$T6" "http://localhost:8929" "3" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "merge: 6 created (coder already existed), 1 refreshed" "6 entries created, 1 existing entries refreshed" "$OUT6"
OTHER_ENTRY_6="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["my-other-server"]))' "$T6/.mcp.json")"
assert_eq "merge: unrelated entry survives byte-for-byte (as parsed values)" \
  '{"command":"node","args":["some/other.js"],"env":{"FOO":"bar"}}' "$OTHER_ENTRY_6"
CODER_ENTRY_6="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["mcp-gitlab-coder"]))' "$T6/.mcp.json")"
assert_contains "merge: existing entry's own command survives" '"command":"custom-node"' "$CODER_ENTRY_6"
assert_contains "merge: existing entry's own args survive" '"custom/path/server.cjs"' "$CODER_ENTRY_6"
assert_contains "merge: existing entry's env IS refreshed to the new host" '"MCP_GITLAB_HOST":"http://localhost:8929"' "$CODER_ENTRY_6"
assert_contains "merge: existing entry's env IS refreshed to the new project id" '"MCP_GITLAB_PROJECT_ID":"3"' "$CODER_ENTRY_6"

# --- Case: --mcp-repo-label / --mcp-secrets-dir are set only when given, and
# an unset override never DELETES a value already sitting there.
# MCP_GITLAB_PROJECT_CONFIG is passed here by ARGUMENT (never through the
# real CLI default), proving merge_js's own pass-through in isolation — see
# Part D below for the real, unconditional default the bash wrapper supplies
# when --mcp-project-config is genuinely omitted.
T7="$(make_target repo-label)"
run_merge "$T7" "http://localhost:8929" "3" "repo::demo" "custom-secrets-dir" ".claude/mcp-gitlab-config.json" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags" >/dev/null
CODER_ENTRY_7="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["mcp-gitlab-coder"]))' "$T7/.mcp.json")"
assert_contains "repo label: set on a fresh entry when given" '"MCP_GITLAB_REPO_LABEL":"repo::demo"' "$CODER_ENTRY_7"
assert_contains "secrets dir: set on a fresh entry when given" '"MCP_GITLAB_SECRETS_DIR":"custom-secrets-dir"' "$CODER_ENTRY_7"
assert_contains "project config: set on a fresh entry when given by argument" '"MCP_GITLAB_PROJECT_CONFIG":".claude/mcp-gitlab-config.json"' "$CODER_ENTRY_7"
# Re-run with repo-label/secrets-dir omitted — must not delete what run 1 just
# set. project-config is passed again here (a real run always computes SOME
# value via Part D, never an empty one — see Part D's own cases below for the
# "omitted flag" shape) so this stays a same-value refresh, not a deletion
# probe for this key.
run_merge "$T7" "http://localhost:8929" "3" "" "" ".claude/mcp-gitlab-config.json" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags" >/dev/null
CODER_ENTRY_7B="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["mcp-gitlab-coder"]))' "$T7/.mcp.json")"
assert_contains "repo label: an omitted override never deletes a value set earlier" '"MCP_GITLAB_REPO_LABEL":"repo::demo"' "$CODER_ENTRY_7B"
assert_contains "secrets dir: an omitted override never deletes a value set earlier" '"MCP_GITLAB_SECRETS_DIR":"custom-secrets-dir"' "$CODER_ENTRY_7B"
assert_contains "project config: stays set across a re-run" '"MCP_GITLAB_PROJECT_CONFIG":".claude/mcp-gitlab-config.json"' "$CODER_ENTRY_7B"
# Fresh entry, merge_js itself handed an EMPTY project-config argument (never
# reachable through the real CLI, which always computes a default via Part D
# — this proves merge_js's own pass-through stays agnostic, the precondition
# Part D's unconditional default relies on).
T7C="$(make_target no-project-config)"
run_merge "$T7C" "http://localhost:8929" "3" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags" >/dev/null
CODER_ENTRY_7C="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["mcp-gitlab-coder"]))' "$T7C/.mcp.json")"
assert_not_contains "project config: merge_js itself sets no key when handed an empty argument" "MCP_GITLAB_PROJECT_CONFIG" "$CODER_ENTRY_7C"

# --- Part D's own cases: the default-computation line, standalone ----------
assert_eq "project config default: --mcp-project-config omitted resolves to the seeded default path" \
  ".claude/mcp-gitlab-config.json" "$(resolve_project_config "")"
assert_eq "project config default: --mcp-project-config given wins verbatim" \
  "custom/path/config.json" "$(resolve_project_config "custom/path/config.json")"

# --- Composed proof: Part D's default feeds straight into Part C (merge_js)
# — the actual, real shape a genuine bootstrap.sh run with NO
# --mcp-project-config flag produces: MCP_GITLAB_PROJECT_CONFIG DOES appear,
# defaulting to .claude/mcp-gitlab-config.json, on a FRESH entry.
T7D="$(make_target project-config-real-default)"
run_merge "$T7D" "http://localhost:8929" "3" "" "" "$(resolve_project_config "")" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags" >/dev/null
CODER_ENTRY_7D="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).mcpServers["mcp-gitlab-coder"]))' "$T7D/.mcp.json")"
assert_contains "project config: unconditional in a real run with no flag (agent-core Task #578)" \
  '"MCP_GITLAB_PROJECT_CONFIG":".claude/mcp-gitlab-config.json"' "$CODER_ENTRY_7D"

# --- Case: idempotent re-run — identical coordinates, second call reports
# "already up to date (unchanged)" and does not touch the file again.
T8="$(make_target idempotent)"
run_merge "$T8" "http://localhost:8929" "3" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags" >/dev/null
CONTENT_AFTER_RUN1="$(cat "$T8/.mcp.json")"
OUT8="$(run_merge "$T8" "http://localhost:8929" "3" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "idempotent: second identical run reports unchanged" "already up to date (unchanged)" "$OUT8"
assert_not_contains "idempotent: second run's report does not repeat the two-pass reminder" "NOT yet armed" "$OUT8"
if [ "$(cat "$T8/.mcp.json")" != "$CONTENT_AFTER_RUN1" ]; then
  fail "idempotent: file must stay byte-identical across a no-op re-run" "content changed between run 1 and run 2"
fi

# --- Case: the specific regression this file exists to lock — a
# HAND-FORMATTED .mcp.json (single-line `args` array, the exact shape THIS
# repository's own committed .mcp.json uses) whose values already match the
# resolved coordinates must be reported unchanged and left BYTE-IDENTICAL —
# not merely value-identical. A version of this step comparing
# `JSON.stringify(data, null, 2) === original` (serialized TEXT) instead of
# parsed VALUES reformats the array onto multiple lines here and reports
# "updated" even though nothing about the configuration actually changed.
HAND_FORMATTED_MCP='{
  "mcpServers": {
    "mcp-gitlab-coder": {
      "command": "node",
      "args": ["tooling/mcp-gitlab/supervisor.cjs"],
      "env": {
        "MCP_GITLAB_HOST": "http://localhost:8929",
        "MCP_GITLAB_PROJECT_ID": "3",
        "MCP_GITLAB_ROLE": "coder"
      }
    }
  }
}'
T9="$WORK_DIR/target-hand-formatted"
mkdir -p "$T9/.claude/tooling/mcp-gitlab"
echo 'module.exports = { ROLES: ["coder"] };' > "$T9/.claude/tooling/mcp-gitlab/policy.cjs"
cp "$DEEP_EQUAL_SRC" "$T9/.claude/tooling/deep-equal.cjs"
printf '%s' "$HAND_FORMATTED_MCP" > "$T9/.mcp.json"
ORIGINAL_BYTES_T9="$(cat "$T9/.mcp.json")"
OUT9="$(run_merge "$T9" "http://localhost:8929" "3" "" "" "" "tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "self-shaped .mcp.json: reports unchanged, not reformatted-as-updated" "already up to date (unchanged)" "$OUT9"
assert_not_contains "self-shaped .mcp.json: must not claim entries were created/refreshed" "entries created" "$OUT9"
if [ "$(cat "$T9/.mcp.json")" != "$ORIGINAL_BYTES_T9" ]; then
  fail "self-shaped .mcp.json: file bytes must survive a no-op self-re-vendor unweakened" \
    "the single-line args array (or any other byte) was rewritten even though no value changed"
fi

# --- Case: an existing .mcp.json that is not valid JSON — refused, not
# clobbered; the file on disk is left exactly as it was.
T10="$(make_target invalid-json)"
printf '%s' '{not valid json' > "$T10/.mcp.json"
ORIGINAL_T10="$(cat "$T10/.mcp.json")"
OUT10="$(run_merge "$T10" "http://localhost:8929" "3" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "invalid JSON: refuses rather than overwriting" "refusing to overwrite" "$OUT10"
assert_eq "invalid JSON: exits non-zero" "1" "$(last_merge_exit)"
assert_eq "invalid JSON: file on disk is untouched" "$ORIGINAL_T10" "$(cat "$T10/.mcp.json")"

# --- Case: an existing .mcp.json that parses but is not a JSON object -------
T11="$(make_target not-an-object)"
printf '%s' '[1,2,3]' > "$T11/.mcp.json"
OUT11="$(run_merge "$T11" "http://localhost:8929" "3" "" "" "" ".claude/tooling/mcp-gitlab/supervisor.cjs" "flags")"
assert_contains "not an object: refuses rather than overwriting" "refusing to overwrite" "$OUT11"
assert_eq "not an object: exits non-zero" "1" "$(last_merge_exit)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all bootstrap-mcp-json.test.sh table-driven cases passed (--mcp-host/--mcp-project-id pairing preflight + coordinate resolution: flags / project_params.md §1 / placeholder-as-absent / missing-file + merge_js: SKIPPED outcomes + fresh creation + custom server path + merge preserves unrelated entries and existing command/args + repo-label/secrets-dir optionality + idempotent re-run + hand-formatted .mcp.json survives a no-op self-re-vendor byte-identical + invalid/non-object .mcp.json refused + agent-core Task #578: the MCP_PROJECT_CONFIG default-computation line standalone (omitted -> .claude/mcp-gitlab-config.json, given -> wins verbatim) and composed with the real merge_js, proving MCP_GITLAB_PROJECT_CONFIG lands unconditionally on a fresh entry even with no --mcp-project-config flag at all)"

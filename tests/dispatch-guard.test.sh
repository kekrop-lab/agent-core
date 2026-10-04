#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/hooks-inventory.md): TOOL-HOOKS-13 (label, role, isolation) and
# TOOL-HOOKS-14 (the MCP liveness verdict, driven through tests/lib/dispatch-guard-liveness-cases.cjs).
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/dispatch-guard.cjs (Task #586, child of #585) —
# the PreToolUse hook, matcher `Agent`, that denies a role dispatch whose
# `subagent_type` is one of the six execution roles (`coder`, `qa`,
# `reviewer`, `devops`, `runner`, `tech-writer`) AND at least one of: its
# `description` does not match the `core/workflow.md` §11 dispatch-label
# grammar (three admissible keys: `#<iid>`, `!<mr>`, `release vX.Y.Z`); the
# role named inside `description` disagrees with `subagent_type`; or
# `isolation` is not exactly the string `"worktree"`. Every other
# `subagent_type` is allowed untouched, whatever its label or isolation —
# see that hook's own header comment for the full contract.
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Agent","tool_input":{...}}` JSON payload on stdin and
# asserting the verdict by inspecting stdout: `allow()` writes nothing and
# exits 0; `deny()` writes a JSON body (with `"permissionDecision":"deny"`)
# and ALSO exits 0 — the exit code is never the signal, same convention
# `tests/vendored-file-write-fence.test.sh` already establishes for this
# hook family. Every payload is a literal JSON string built directly in this
# script — the U+00B7 MIDDLE DOT separator is spelled `·` inside the
# JSON text, never a raw UTF-8 byte in the shell script itself, so this file
# carries no non-ASCII byte and the payload survives whatever codepage the
# shell happens to be running under (the encoding traps `after-command-hints.cjs` hints at).
#
# Fixtures: the eight measured drift labels named in Issue #585's own
# description (labels this project's real transcripts actually produced
# before this hook existed) are reproduced verbatim as deny cases, each
# paired with a plausible execution-role `subagent_type` and a valid
# `isolation: "worktree"` — proving the grammar leg alone is enough to catch
# every one of them, with nothing else about the payload at fault.
#
# Usage: sh tests/dispatch-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-LIVE-1 — a dispatch is refused when the role's server is positively dead
#   MCP-LIVE-3 — liveness is decided by probing the pids in the supervisor log
#   MCP-LIVE-4 — an unreadable or absent log never causes a refusal
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/dispatch-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

# Hermetic: leg 4 (#695) reads the project's own MCP supervisor logs. Point it
# at an empty scratch project so these grammar/isolation cases never depend on
# whatever servers happen to be running on the machine running them.
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/dispatch-guard.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT
CLAUDE_PROJECT_DIR="$WORK_DIR"
export CLAUDE_PROJECT_DIR
unset MCP_GITLAB_LOG_DIR
# Rule-hit journal writes (denies are journalled) stay inside the scratch dir too.
RULE_HIT_JOURNAL_DIR="$WORK_DIR"
export RULE_HIT_JOURNAL_DIR

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# ---------------------------------------------------------------------------
# Case runner — $1 = label, $2 = raw JSON payload text, $3 = expected
# (allow|deny). The payload is fed on stdin exactly as-is; no shell
# interpolation of untrusted content happens here, every payload below is a
# literal authored in this file.
# ---------------------------------------------------------------------------
run_case() {
  label="$1"; json="$2"; expected="$3"
  output="$(printf '%s' "$json" | node "$HOOK" 2>&1)"
  case "$expected" in
    deny)
      case "$output" in
        *'"permissionDecision":"deny"'*) : ;;
        *) fail "$label: expected deny, got: [$output]" ;;
      esac
      ;;
    allow)
      [ -z "$output" ] || fail "$label: expected allow (empty output), got: [$output]"
      ;;
    *)
      fail "$label: bad expected value '$expected' in test itself" ;;
  esac
}

# ---------------------------------------------------------------------------
# Cases — allowed: each of the three grammar keys, on a role dispatch that
# otherwise satisfies every leg.
# ---------------------------------------------------------------------------
run_case "grammar-key-task-iid/allow" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"coder","description":"coder · #123 · engineering bar","isolation":"worktree"}}' \
  allow

run_case "grammar-key-mr-iid/allow" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"reviewer","description":"reviewer · !456 · rework r1","isolation":"worktree"}}' \
  allow

run_case "grammar-key-release/allow" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"tech-writer","description":"tech-writer · release v1.2.3 · assemble notes","isolation":"worktree"}}' \
  allow

# ---------------------------------------------------------------------------
# Cases — denied: the eight measured drift labels from Issue #585's own
# description, verbatim, each paired with a plausible role and valid
# isolation — the grammar leg alone catches every one.
# ---------------------------------------------------------------------------
run_case "drift-label-implement-task-578/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"coder","description":"Implement Task 578","isolation":"worktree"}}' \
  deny

run_case "drift-label-review-task-578/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"reviewer","description":"Review Task 578","isolation":"worktree"}}' \
  deny

run_case "drift-label-release-step-2/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"tech-writer","description":"Release step 2: actualize docs","isolation":"worktree"}}' \
  deny

run_case "drift-label-assemble-adoption-notes/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"tech-writer","description":"Assemble adoption notes v2.1.0","isolation":"worktree"}}' \
  deny

run_case "drift-label-review-release-mr/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"reviewer","description":"Review release MR !624","isolation":"worktree"}}' \
  deny

run_case "drift-label-rework-r1-adoption-notes/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"tech-writer","description":"Rework r1 on adoption notes","isolation":"worktree"}}' \
  deny

run_case "drift-label-assemble-release-notes/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"tech-writer","description":"Assemble release notes v2.1.0","isolation":"worktree"}}' \
  deny

run_case "drift-label-self-re-vendor/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"devops","description":"Self-re-vendor .claude at v2.1.0","isolation":"worktree"}}' \
  deny

# ---------------------------------------------------------------------------
# Cases — denied: role/subagent_type mismatch, missing description, missing
# isolation, and a wrong isolation value (both a plausible-looking string and
# a boolean).
# ---------------------------------------------------------------------------
run_case "role-mismatch/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"coder","description":"reviewer · #123 · engineering bar","isolation":"worktree"}}' \
  deny

run_case "description-missing/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"coder","isolation":"worktree"}}' \
  deny

run_case "isolation-missing/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"coder","description":"coder · #123 · engineering bar"}}' \
  deny

run_case "isolation-wrong-string/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"coder","description":"coder · #123 · engineering bar","isolation":"yes"}}' \
  deny

run_case "isolation-boolean-true/deny" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"coder","description":"coder · #123 · engineering bar","isolation":true}}' \
  deny

# ---------------------------------------------------------------------------
# Cases — allowed: every non-execution-role subagent_type, regardless of
# label or isolation — this project's §11 conventions bind role dispatches,
# nothing else.
# ---------------------------------------------------------------------------
run_case "non-role-explore/allow" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"Explore","description":"whatever, no grammar at all","isolation":false}}' \
  allow

run_case "non-role-general-purpose/allow" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"general-purpose","description":"garbage"}}' \
  allow

run_case "non-role-claude/allow" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":"claude"}}' \
  allow

# ---------------------------------------------------------------------------
# Cases — allowed: fail-open on every unexpected shape.
# ---------------------------------------------------------------------------
run_case "wrong-tool-name/allow" \
  '{"tool_name":"Bash","tool_input":{"subagent_type":"coder","description":"garbage","isolation":"nope"}}' \
  allow

run_case "malformed-json/allow" \
  'this is not json at all' \
  allow

run_case "tool-input-not-object/allow" \
  '{"tool_name":"Agent","tool_input":"oops"}' \
  allow

run_case "tool-input-missing/allow" \
  '{"tool_name":"Agent"}' \
  allow

run_case "subagent-type-not-string/allow" \
  '{"tool_name":"Agent","tool_input":{"subagent_type":123,"description":"garbage"}}' \
  allow

run_case "subagent-type-missing/allow" \
  '{"tool_name":"Agent","tool_input":{"description":"garbage","isolation":"nope"}}' \
  allow

# Leg 4 (#695) — dead/live MCP server evidence, in a Node harness (see its header).
node "$SCRIPT_DIR/lib/dispatch-guard-liveness-cases.cjs" "$HOOK" "$REPO_ROOT/tooling/hooks/mcp-server-liveness.cjs" \
  || fail "leg-4 liveness cases failed (details above)"

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: dispatch-guard.cjs refuses a role dispatch whose MCP server is provably dead (every logged launch has no live child; any live launch, no log or an unreadable one allows), denies a role (coder/qa/reviewer/devops/runner/tech-writer) Agent dispatch whose label misses the §11 grammar, whose label names a different role than subagent_type, or whose isolation is not exactly \"worktree\", allows every non-role subagent_type regardless of label/isolation, and fails open on every unexpected payload shape"

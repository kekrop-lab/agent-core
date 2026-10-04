#!/bin/sh
# ---------------------------------------------------------------------------
# Fact checked here (docs/tooling/hooks-inventory.md): TOOL-HOOKS-12 -- a Skill
# call is denied when the transcript already carries another role's banner.
#
# Oracle for tooling/hooks/session-hygiene.cjs, the PreToolUse hook on the
# `Skill` tool. Every case runs the REAL hook under Node, feeding it a
# `{"tool_name":"Skill","tool_input":{"skill":...},"transcript_path":...}`
# payload built with JSON.stringify, against a throwaway JSONL transcript.
# The verdict is read from stdout: allow() writes nothing, deny() writes a
# JSON body with `"permissionDecision":"deny"`; both exit 0, so the exit code
# is never the signal.
#
# What the cases pin (the fact's own sentences):
#   * a role skill invoked after a banner of a DIFFERENT role is denied with
#     the canonical one-session-one-role block (names both roles);
#   * the same role's banner never denies; a non-role skill passes untouched
#     whatever the transcript holds;
#   * the decision rests on the banner marker alone: a placeholder token
#     (`[Claude Log | X]`) is not a role banner, and a banner inside a
#     non-assistant entry is not scanned;
#   * the hook fails open on any unexpected shape (unparsable stdin, a
#     missing or unreadable transcript path, a malformed transcript line).
#
# Scratch journal directory: RULE_HIT_JOURNAL_DIR points at the work dir so a
# deny never writes into this repository's own rule-hit journal.
#
# Usage: sh tests/session-hygiene.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else -- see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/session-hygiene.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT
RULE_HIT_JOURNAL_DIR="$WORK_DIR/journal"
export RULE_HIT_JOURNAL_DIR

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# transcript <out-file> <entry-type> <text>: one-entry JSONL transcript.
transcript() {
  node -e '
    const fs = require("fs");
    const entry = {
      type: process.argv[2],
      message: { content: [{ type: "text", text: process.argv[3] }] },
    };
    fs.writeFileSync(process.argv[1], JSON.stringify(entry) + "\n");
  ' "$1" "$2" "$3"
}

CODER_T="$WORK_DIR/coder.jsonl"
transcript "$CODER_T" assistant "[Claude Log | Coder] Starting work..."
TW_T="$WORK_DIR/techwriter.jsonl"
transcript "$TW_T" assistant "[Claude Log | TechWriter] Starting work..."
PLACEHOLDER_T="$WORK_DIR/placeholder.jsonl"
transcript "$PLACEHOLDER_T" assistant "Every role prints [Claude Log | X] once, and [Claude Log | <Role>] in the docs."
USER_BANNER_T="$WORK_DIR/user-banner.jsonl"
transcript "$USER_BANNER_T" user "[Claude Log | Coder] pasted by the user, not an assistant banner"
EMPTY_T="$WORK_DIR/empty.jsonl"
: > "$EMPTY_T"
MALFORMED_T="$WORK_DIR/malformed.jsonl"
printf 'not json at all\n' > "$MALFORMED_T"
cat "$CODER_T" >> "$MALFORMED_T"

payload_for() {
  # $1 = skill, $2 = transcript path
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Skill",
      tool_input: { skill: process.argv[1] },
      transcript_path: process.argv[2],
    }));
  ' "$1" "$2"
}

run_case() {
  # $1 = label, $2 = skill, $3 = transcript, $4 = allow|deny
  label="$1"; skill="$2"; tpath="$3"; expected="$4"
  output="$(payload_for "$skill" "$tpath" | node "$HOOK" 2>&1)"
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
  esac
}

# Cases -- denied: another role's banner is already in the transcript.
run_case "other-role-banner/reviewer-after-coder" reviewer "$CODER_T" deny
run_case "other-role-banner/architect-after-coder" architect "$CODER_T" deny
run_case "other-role-banner/tech-writer-after-coder" tech-writer "$CODER_T" deny
run_case "other-role-banner/coder-after-techwriter" coder "$TW_T" deny

# The deny body is the canonical one-session-one-role block naming both roles.
DENY_OUT="$(payload_for reviewer "$CODER_T" | node "$HOOK" 2>&1)"
case "$DENY_OUT" in
  *"session role conflict"*"Coder"*"Reviewer"*) : ;;
  *) fail "deny-message: expected the role-conflict block naming Coder and Reviewer, got: [$DENY_OUT]" ;;
esac

# Cases -- allowed.
run_case "same-role-banner/coder-after-coder" coder "$CODER_T" allow
run_case "same-role-banner/tech-writer-after-techwriter" tech-writer "$TW_T" allow
run_case "non-role-skill/loop-after-coder-banner" loop "$CODER_T" allow
run_case "placeholder-token/not-a-role-banner" reviewer "$PLACEHOLDER_T" allow
run_case "non-assistant-entry/user-text-not-scanned" reviewer "$USER_BANNER_T" allow
run_case "empty-transcript/allowed" reviewer "$EMPTY_T" allow

# Cases -- fail open on any unexpected shape.
run_case "missing-transcript-path/fails-open" reviewer "$WORK_DIR/does-not-exist.jsonl" allow
run_case "malformed-line-skipped/later-banner-still-read" reviewer "$MALFORMED_T" deny
UNPARSABLE_OUT="$(printf 'not json' | node "$HOOK" 2>&1)"
[ -z "$UNPARSABLE_OUT" ] || fail "unparsable-stdin: expected allow (empty output), got: [$UNPARSABLE_OUT]"
NO_PATH_OUT="$(node -e 'process.stdout.write(JSON.stringify({tool_name:"Skill",tool_input:{skill:"reviewer"}}))' | node "$HOOK" 2>&1)"
[ -z "$NO_PATH_OUT" ] || fail "no-transcript-path: expected allow (empty output), got: [$NO_PATH_OUT]"

if [ "$FAILED" -eq 0 ]; then
  echo "OK: session-hygiene.cjs denies a role skill after another role's banner (canonical block naming both roles), allows the same role, a non-role skill, a placeholder token, a non-assistant entry, and fails open on unparsable stdin, a missing transcript path and a malformed transcript line"
  exit 0
fi
exit 1

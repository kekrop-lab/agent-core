#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/commit-identity-guard.cjs (Task #376) — the
# PreToolUse Bash hook that denies a `git commit` invocation whose
# statically-known `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/
# `GIT_COMMITTER_EMAIL` are missing, or set to a username/email pair not
# actually recorded together in a fixture `.claude/project_params.md` §7
# table — read live from that file, never a second hand-copied table.
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."},"cwd":"..."}` payload
# on stdin — built with `JSON.stringify()` itself (never hand-rolled
# escaping), the same convention `tests/worktree-isolation-guard.test.sh`
# and `tests/hook-tokenizers.test.sh` already establish for this hook
# family — and asserts the verdict by inspecting stdout: `allow()` writes
# nothing and exits 0; `deny()` writes a JSON body (with
# `"permissionDecision":"deny"`) and ALSO exits 0 — the exit code is never
# the signal here.
#
# Fixture: a throwaway `.claude/project_params.md` under a scratch
# `mktemp -d` PROJECT_DIR, never this repository's own working tree — carries
# a §7 pipe-table (Coder + Reviewer + Tech-Writer rows) plus an inline
# `` `name` / `email` `` bullet (the Architect row's own real shape), AND
# decoy `` `name` / `email` `` text outside the §7 section (in §6 and §8) to
# prove the section-boundary slicing actually excludes it.
#
# Usage: sh tests/commit-identity-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/commit-identity-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# See tests/worktree-isolation-guard.test.sh's own header, "Windows note" —
# the `cwd` field this hook reads must arrive in NATIVE form on a Windows
# host, never MSYS (`/c/dev/...`), since it is handed straight to Node's own
# `fs`/`path` modules.
to_native_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1"
  fi
}

# ---------------------------------------------------------------------------
# Fixture: a project directory carrying a throwaway .claude/project_params.md
# with a §7 agent-identity table.
# ---------------------------------------------------------------------------
PROJECT_DIR="$WORK_DIR/project"
mkdir -p "$PROJECT_DIR/.claude"
cat > "$PROJECT_DIR/.claude/project_params.md" <<'EOF'
# Project Parameters — fixture

## 6. Decoy section

This section must NEVER be read by the hook's §7 parser, even though it
carries text shaped exactly like a real identity row: `decoy-user` /
`decoy-user@example.invalid`.

## 7. Agent identities (`workflow.md` §9)

**Mode:** per-role fixture.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `test-coder` | `test-coder@example.local` | `.claude/secrets/gitlab/coder.pat` |
| Reviewer | `test-reviewer` | `test-reviewer@example.local` | `.claude/secrets/gitlab/reviewer.pat` |
| Tech-Writer | `test-techwriter` | `test-techwriter@example.local` | `.claude/secrets/gitlab/tech-writer.pat` |

* **Architect:** `test-architect` / `test-architect@example.local`, PAT
  `.claude/secrets/gitlab/architect.pat`.

## 8. Decoy section after

This section must NEVER be read by the hook's §7 parser either: `decoy-user2`
/ `decoy-user2@example.invalid`.
EOF

PROJECT_DIR_CWD="$(to_native_path "$PROJECT_DIR")"

EMPTY_DIR="$WORK_DIR/no-params"
mkdir -p "$EMPTY_DIR/.claude"
EMPTY_DIR_CWD="$(to_native_path "$EMPTY_DIR")"

# ---------------------------------------------------------------------------
# Case runner
# ---------------------------------------------------------------------------
payload_for() {
  # $1 = command, $2 = cwd
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: process.argv[1] },
      cwd: process.argv[2],
    }));
  ' "$1" "$2"
}

run_case() {
  # $1 = label, $2 = command, $3 = cwd, $4 = expected (allow|deny)
  label="$1"; cmd="$2"; cwd="$3"; expected="$4"
  output="$(payload_for "$cmd" "$cwd" | node "$HOOK" 2>&1)"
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
# Cases — allowed: a real recorded identity, every var present and correctly
# paired.
# ---------------------------------------------------------------------------
run_case "direct-prefix/coder/valid" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "export-then-commit/reviewer/valid" \
  'export GIT_AUTHOR_NAME="test-reviewer" GIT_AUTHOR_EMAIL="test-reviewer@example.local" GIT_COMMITTER_NAME="test-reviewer" GIT_COMMITTER_EMAIL="test-reviewer@example.local" && git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "architect-inline-row/valid" \
  'GIT_AUTHOR_NAME="test-architect" GIT_AUTHOR_EMAIL="test-architect@example.local" GIT_COMMITTER_NAME="test-architect" GIT_COMMITTER_EMAIL="test-architect@example.local" git commit -m "chore"' \
  "$PROJECT_DIR_CWD" allow

# Tech-Writer row is the one row whose GitLab username and PAT file name
# diverge by design (`kekrop-techwriter` vs `tech-writer.pat` in the real
# `.claude/project_params.md` §7 — mirrored here as `test-techwriter` /
# `.claude/secrets/gitlab/tech-writer.pat`) — the exact row whose
# misattribution (commit af6ef89, Task #376) motivated this oracle. Confirm
# the parser still allows the CORRECT pairing for this row, not merely
# denies the wrong one (the "wrong-domain/techwriter-bug-reproduction" deny
# case below).
run_case "direct-prefix/techwriter/valid" \
  'GIT_AUTHOR_NAME="test-techwriter" GIT_AUTHOR_EMAIL="test-techwriter@example.local" GIT_COMMITTER_NAME="test-techwriter" GIT_COMMITTER_EMAIL="test-techwriter@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "amend/valid" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit --amend -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "sh-c-wrapped/valid" \
  'sh -c "GIT_AUTHOR_NAME=\"test-coder\" GIT_AUTHOR_EMAIL=\"test-coder@example.local\" GIT_COMMITTER_NAME=\"test-coder\" GIT_COMMITTER_EMAIL=\"test-coder@example.local\" git commit -F msg.txt"' \
  "$PROJECT_DIR_CWD" allow

run_case "non-commit-git-command" \
  "git status" "$PROJECT_DIR_CWD" allow

run_case "non-git-command" \
  "npm install" "$PROJECT_DIR_CWD" allow

run_case "missing-project-params-fails-open" \
  'git commit -m "chore"' "$EMPTY_DIR_CWD" allow

# ---------------------------------------------------------------------------
# Cases — denied: missing, wrong-domain, or cross-role identity.
# ---------------------------------------------------------------------------
run_case "no-identity-vars-at-all" \
  'git commit -m "chore"' "$PROJECT_DIR_CWD" deny

run_case "wrong-domain/techwriter-bug-reproduction" \
  'GIT_AUTHOR_NAME="test-techwriter" GIT_AUTHOR_EMAIL="test-techwriter@wrong-domain" GIT_COMMITTER_NAME="test-techwriter" GIT_COMMITTER_EMAIL="test-techwriter@wrong-domain" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "cross-role-mismatch/username-from-one-email-from-another" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-reviewer@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "committer-only-wrong" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@wrong-domain" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

# Cross-paired variant of the "cross-role-mismatch" case above, for the
# Tech-Writer row specifically: its own valid username combined with a
# different row's valid email must still be denied, not merely a
# wrong-domain email (Task #376 rework — regression-locks the pairing rule
# for the exact row the af6ef89 misattribution involved).
run_case "cross-role-mismatch/techwriter-name-with-coder-email" \
  'GIT_AUTHOR_NAME="test-techwriter" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-techwriter" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "partial-vars/author-only" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "decoy-section-identity-not-honored" \
  'GIT_AUTHOR_NAME="decoy-user" GIT_AUTHOR_EMAIL="decoy-user@example.invalid" GIT_COMMITTER_NAME="decoy-user" GIT_COMMITTER_EMAIL="decoy-user@example.invalid" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: commit-identity-guard.cjs allows a git commit whose GIT_AUTHOR_*/GIT_COMMITTER_* match a §7 row (direct prefix, export+&&, sh -c-wrapped, --amend, the Architect's own inline row), fails open when project_params.md/§7 is absent, and denies a missing, wrong-domain, cross-role-mismatched, partially-set, or decoy-section identity"

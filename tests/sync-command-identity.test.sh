#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the commit identity of the local /sync-instructions command
# (Tasks #1164, #1186): step 2 resolves ONE identity - the inline
# GIT_AUTHOR_NAME / GIT_AUTHOR_EMAIL pair when both are set and non-empty, else
# the identity section 7 of .claude/project_params.md declares (DevOps row in
# per-role mode, the single row in solo mode, read through identity-table.cjs),
# else `git config user.name/user.email` - and refuses a half pair, no identity
# at all, and an exported committer pair that differs from the resolved author.
#
# Extracts the REAL step-2 block out of tooling/commands/sync-instructions.md
# (from its "# --- 2. Commit identity" marker through the line that exports the
# result) and runs it in a fresh bash, in a scratch git repository with a
# scratch HOME and no system/global git config, under mktemp -d (never this
# working tree). The block is never copied into this file.
#
# Lives at the repository root, outside every vendored layer. Needs bash, git,
# awk. CI job: tests-core (.gitlab-ci.yml).
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-SYNC-18 (the command takes the sync commit identity from the inline GIT_AUTHOR pair, else project_params section 7, else git config)
#   VEN-SYNC-19 (the command refuses a half inline pair and a mismatching committer pair, and never writes git config)
# Usage: bash tests/sync-command-identity.test.sh
# Optional: COMMAND_MD=<path to a sync-instructions.md> to run another copy.
# Exit: 0 and one OK line; otherwise a FAIL block per failed case, non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
COMMAND_MD="${COMMAND_MD:-$REPO_ROOT/tooling/commands/sync-instructions.md}"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$2" = "$3" ] || fail "$1" "expected '$2' -- got '$3'"; }
assert_contains() { case "$3" in *"$2"*) ;; *) fail "$1" "expected to contain: $2 -- got: $3" ;; esac; }

# --- extract the real step-2 block ------------------------------------------
BLOCK="$WORK_DIR/step2.sh"
awk '
  /^# --- 2\. Commit identity/ { on = 1 }
  on { print }
  on && /^export GITLAB_USER_NAME GITLAB_USER_EMAIL$/ { exit }
' "$COMMAND_MD" > "$BLOCK"
[ -s "$BLOCK" ] && grep -q '^export GITLAB_USER_NAME GITLAB_USER_EMAIL$' "$BLOCK" || {
  echo "ERROR: could not extract the step-2 block from $COMMAND_MD" >&2
  exit 1
}

# --- scratch repository + isolated git config -------------------------------
HOME_DIR="$WORK_DIR/home"
REPO="$WORK_DIR/repo"
mkdir -p "$HOME_DIR" "$REPO"
git init -q "$REPO"
# The block reads section 7 through the vendored reader at this path, as in a
# consumer; the source copy of the reader (and its one dependency) is installed.
mkdir -p "$REPO/.claude/tooling/hooks"
cp "$REPO_ROOT/tooling/hooks/identity-table.cjs" "$REPO_ROOT/tooling/hooks/native-path.cjs" "$REPO/.claude/tooling/hooks/"
PARAMS_FILE="$REPO/.claude/project_params.md"

# set_params <per-role|per-role-no-devops|solo|unfilled|none>: writes the scratch section 7.
set_params() {
  rm -f "$PARAMS_FILE"
  case "$1" in
    none) ;;
    per-role) cat > "$PARAMS_FILE" <<'P'
## 7. Agent identities

**Mode:** per-role.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `coder-x` | `coder-x@p.invalid` | `.claude/secrets/gitlab/coder.pat` |
| DevOps | `devops-x` | `devops-x@p.invalid` | `.claude/secrets/gitlab/devops.pat` |
| Reviewer | `reviewer-x` | `reviewer-x@p.invalid` | `.claude/secrets/gitlab/reviewer.pat` |

## 8. Next
P
      ;;
    solo) cat > "$PARAMS_FILE" <<'P'
## 7. Agent identities

**Mode:** solo.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Solo | `solo-x` | `solo-x@p.invalid` | `.claude/secrets/gitlab/agent.pat` |
P
      ;;
    per-role-no-devops) cat > "$PARAMS_FILE" <<'P'
## 7. Agent identities

**Mode:** per-role.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `coder-x` | `coder-x@p.invalid` | `.claude/secrets/gitlab/coder.pat` |
| DevOps | `<devops-user>` | `<devops-email>` | `.claude/secrets/gitlab/devops.pat` |
P
      ;;
    unfilled) cat > "$PARAMS_FILE" <<'P'
## 7. Agent identities

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| DevOps | `<devops-user>` | `<devops-email>` | `.claude/secrets/gitlab/devops.pat` |
P
      ;;
  esac
}
set_params none

# run_case <config-name|-> <config-email|-> [VAR=value ...]
# Runs the block as the command does (set -euo pipefail), prints the resolved
# pair on stdout as "NAME|EMAIL" and leaves stderr and the exit code in
# $OUT/$ERR/$RC. git config is set per case in the scratch repo only.
run_case() {
  local cname="$1" cemail="$2"
  shift 2
  git -C "$REPO" config --unset user.name 2>/dev/null || true
  git -C "$REPO" config --unset user.email 2>/dev/null || true
  [ "$cname" = "-" ] || git -C "$REPO" config user.name "$cname"
  [ "$cemail" = "-" ] || git -C "$REPO" config user.email "$cemail"
  RC=0
  OUT="$(cd "$REPO" && env -u GIT_AUTHOR_NAME -u GIT_AUTHOR_EMAIL -u GIT_COMMITTER_NAME -u GIT_COMMITTER_EMAIL \
    HOME="$HOME_DIR" XDG_CONFIG_HOME="$HOME_DIR" GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null "$@" \
    bash -c 'set -euo pipefail; . "$1"; printf "%s|%s" "$GITLAB_USER_NAME" "$GITLAB_USER_EMAIL"' _ "$BLOCK" 2>"$WORK_DIR/err")" || RC=$?
  ERR="$(cat "$WORK_DIR/err")"
}

# 1. inline pair B over git config A -> B (the defect: it resolved A)
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME="Role B" GIT_AUTHOR_EMAIL="b@role.invalid"
assert_eq "inline-over-config rc" 0 "$RC"
assert_eq "inline-over-config identity" "Role B|b@role.invalid" "$OUT"

# 2. git config only -> A
run_case "Cfg A" "a@cfg.invalid"
assert_eq "config-only rc" 0 "$RC"
assert_eq "config-only identity" "Cfg A|a@cfg.invalid" "$OUT"

# 3. neither source -> refusal naming both sources
run_case - -
assert_eq "neither rc" 1 "$RC"
assert_contains "neither names inline" "1. the inline GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL" "$ERR"
assert_contains "neither names section 7" "2. the identity section 7 of .claude/project_params.md" "$ERR"
assert_contains "neither names git config" "3. git config user.name / user.email" "$ERR"

# 3b. git config with only a name (no e-mail) is not an identity
run_case "Cfg A" -
assert_eq "config-half rc" 1 "$RC"

# 4. half inline pair -> refusal naming the missing variable, never mixed with git config
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME="Role B"
assert_eq "half-name-only rc" 1 "$RC"
assert_contains "half-name-only names missing" "GIT_AUTHOR_NAME is set but GIT_AUTHOR_EMAIL is missing" "$ERR"
assert_eq "half-name-only no output" "" "$OUT"

run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_EMAIL="b@role.invalid"
assert_eq "half-email-only rc" 1 "$RC"
assert_contains "half-email-only names missing" "GIT_AUTHOR_EMAIL is set but GIT_AUTHOR_NAME is missing" "$ERR"

# 5. committer differing from the resolved author -> refusal naming both pairs
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME="Role B" GIT_AUTHOR_EMAIL="b@role.invalid" \
  GIT_COMMITTER_NAME="Other C" GIT_COMMITTER_EMAIL="c@other.invalid"
assert_eq "committer-differs rc" 1 "$RC"
assert_contains "committer-differs names author" "Role B <b@role.invalid>" "$ERR"
assert_contains "committer-differs names committer" "Other C <c@other.invalid>" "$ERR"

# 5b. only one committer variable differs (each independently)
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME="Role B" GIT_AUTHOR_EMAIL="b@role.invalid" GIT_COMMITTER_NAME="Other C"
assert_eq "committer-name-differs rc" 1 "$RC"
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME="Role B" GIT_AUTHOR_EMAIL="b@role.invalid" GIT_COMMITTER_EMAIL="c@other.invalid"
assert_eq "committer-email-differs rc" 1 "$RC"

# 5c. committer differing from the git-config-resolved author is refused too
run_case "Cfg A" "a@cfg.invalid" GIT_COMMITTER_NAME="Other C" GIT_COMMITTER_EMAIL="c@other.invalid"
assert_eq "committer-vs-config rc" 1 "$RC"

# 6. committer equal to the author -> proceeds
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME="Role B" GIT_AUTHOR_EMAIL="b@role.invalid" \
  GIT_COMMITTER_NAME="Role B" GIT_COMMITTER_EMAIL="b@role.invalid"
assert_eq "committer-equal rc" 0 "$RC"
assert_eq "committer-equal identity" "Role B|b@role.invalid" "$OUT"

# 7. a fully empty inline pair falls through to git config
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME= GIT_AUTHOR_EMAIL=
assert_eq "empty-pair rc" 0 "$RC"
assert_eq "empty-pair identity" "Cfg A|a@cfg.invalid" "$OUT"

# 8. section 7, per-role: the DevOps row wins over git config and other rows
set_params per-role
run_case "Cfg A" "a@cfg.invalid"
assert_eq "per-role rc" 0 "$RC"
assert_eq "per-role identity" "devops-x|devops-x@p.invalid" "$OUT"
assert_eq "never writes git config" "Cfg A|a@cfg.invalid" "$(git -C "$REPO" config user.name)|$(git -C "$REPO" config user.email)"

# 8b. the inline pair still wins over section 7
run_case "Cfg A" "a@cfg.invalid" GIT_AUTHOR_NAME="Role B" GIT_AUTHOR_EMAIL="b@role.invalid"
assert_eq "inline-over-section7 rc" 0 "$RC"
assert_eq "inline-over-section7 identity" "Role B|b@role.invalid" "$OUT"

# 8c. a half inline pair is refused, never completed from section 7
run_case - - GIT_AUTHOR_NAME="Role B"
assert_eq "half-over-section7 rc" 1 "$RC"
assert_contains "half-over-section7 names missing" "GIT_AUTHOR_EMAIL is missing" "$ERR"

# 8d. a committer differing from the section-7 author is refused
run_case - - GIT_COMMITTER_NAME="Other C" GIT_COMMITTER_EMAIL="c@other.invalid"
assert_eq "committer-vs-section7 rc" 1 "$RC"
assert_contains "committer-vs-section7 names author" "devops-x <devops-x@p.invalid>" "$ERR"

# 9. section 7, solo: its one row, with no git config at all
set_params solo
run_case - -
assert_eq "solo rc" 0 "$RC"
assert_eq "solo identity" "solo-x|solo-x@p.invalid" "$OUT"

# 10. section 7 present but unfilled: falls back to git config
set_params unfilled
run_case "Cfg A" "a@cfg.invalid"
assert_eq "unfilled rc" 0 "$RC"
assert_eq "unfilled falls back to git config" "Cfg A|a@cfg.invalid" "$OUT"

# 10b. unfilled section 7 and no git config: refusal naming all three sources
run_case - -
assert_eq "unfilled-no-config rc" 1 "$RC"
assert_contains "unfilled-no-config names inline" "1. the inline GIT_AUTHOR_NAME" "$ERR"
assert_contains "unfilled-no-config names section 7" "2. the identity section 7" "$ERR"
assert_contains "unfilled-no-config names git config" "3. git config" "$ERR"

# 10c. per-role with an unfilled DevOps row and one other filled row: the
#      single-row rule is solo-only, so git config wins, never the other role
set_params per-role-no-devops
run_case "Cfg A" "a@cfg.invalid"
assert_eq "per-role-no-devops rc" 0 "$RC"
assert_eq "per-role-no-devops falls back to git config" "Cfg A|a@cfg.invalid" "$OUT"
run_case - -
assert_eq "per-role-no-devops-no-config rc" 1 "$RC"

# 11. no project_params.md at all: falls back to git config
set_params none
run_case "Cfg A" "a@cfg.invalid"
assert_eq "no-params rc" 0 "$RC"
assert_eq "no-params identity" "Cfg A|a@cfg.invalid" "$OUT"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "$FAIL_COUNT assertion(s) failed" >&2
  exit 1
fi
echo "OK: sync-instructions command resolves its commit identity per VEN-SYNC-18 and VEN-SYNC-19"

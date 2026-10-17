#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/credentials.md): TOOL-CRED-7 (reset then helper, dry-run, every role) and
# TOOL-CRED-8 (the two-step remedy text with the denied push's own arguments).
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/push-credential-guard.cjs (Task #449, its
# PAT-ownership leg removed at Task #455 — see that hook's own header,
# "REMOVED, DELIBERATELY") — the PreToolUse Bash hook that denies a
# resolved `git push` invocation unless its own command line carries BOTH
# halves of the read-only credential-helper recipe (`core/field-notes.md`
# §7): a leading `-c credential.helper=` reset (empty value), THEN a `-c
# credential.helper='!...'` entry naming a PAT file. Fires for EVERY
# session, the Architect's own included — see that hook's own header,
# "THE ARCHITECT IS NOT CARVED OUT".
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."},"cwd":"...",
# "transcript_path":"..."}` payload on stdin — built with `JSON.stringify()`
# itself (never hand-rolled escaping), the same convention
# `tests/git-bans-guard.test.sh` already establishes for this hook family —
# and asserts the verdict by inspecting stdout: `allow()` writes nothing and
# exits 0; `deny()` writes a JSON body (with `"permissionDecision":"deny"`)
# and ALSO exits 0 — the exit code is never the signal here.
#
# No scratch git repository is needed — this hook never
# touches the filesystem or spawns `git` itself and does not care which
# checkout `cwd` names; `cwd` is still included in every payload for shape
# parity with the sibling oracles, but this hook never reads it. A
# throwaway transcript file (`banner_transcript()` below — the fixture
# recipe originated at Task #356 in the since-removed isolation hook's own
# test) stands in for the shared transcript. This hook no longer reads it
# for anything (Task #879): the remedy always prints the generic
# `<role>.pat (or agent.pat)` placeholder, and the fixtures pin that it does
# so whichever banner the transcript carries.
#
# Usage: sh tests/push-credential-guard.test.sh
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
HOOK="$REPO_ROOT/tooling/hooks/push-credential-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# ---------------------------------------------------------------------------
# Fixtures: throwaway single-entry JSONL transcripts (the recipe
# originated at Task #356 in the since-removed isolation hook's own test —
# see this file's own header comment).
# ---------------------------------------------------------------------------
banner_transcript() {
  # $1 = role token, $2 = output file
  node -e '
    const fs = require("fs");
    const role = process.argv[1];
    const out = process.argv[2];
    const entry = {
      type: "assistant",
      message: { content: [{ type: "text", text: "[Claude Log | " + role + "] Starting work..." }] },
    };
    fs.writeFileSync(out, JSON.stringify(entry) + "\n");
  ' "$1" "$2"
}

CODER_TRANSCRIPT="$WORK_DIR/coder-transcript.jsonl"
banner_transcript Coder "$CODER_TRANSCRIPT"

ARCHITECT_TRANSCRIPT="$WORK_DIR/architect-transcript.jsonl"
banner_transcript Architect "$ARCHITECT_TRANSCRIPT"

EMPTY_TRANSCRIPT="$WORK_DIR/empty-transcript.jsonl"
: > "$EMPTY_TRANSCRIPT"

# ---------------------------------------------------------------------------
# Case runner
# ---------------------------------------------------------------------------
payload_for() {
  # $1 = command, $2 = transcript_path
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: process.argv[1] },
      cwd: process.argv[2],
      transcript_path: process.argv[3],
    }));
  ' "$1" "$WORK_DIR" "$2"
}

run_case() {
  # $1 = label, $2 = command, $3 = transcript, $4 = expected (allow|deny)
  label="$1"; cmd="$2"; transcript="$3"; expected="$4"
  output="$(payload_for "$cmd" "$transcript" | node "$HOOK" 2>&1)"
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

# `run_case`, but additionally asserts the deny message contains a given
# substring — used to pin the recipe-missing message's own wording and its
# ready-to-paste remedy shape.
run_case_deny_contains() {
  # $1 = label, $2 = command, $3 = transcript, $4 = substring expected in the deny message
  label="$1"; cmd="$2"; transcript="$3"; needle="$4"
  output="$(payload_for "$cmd" "$transcript" | node "$HOOK" 2>&1)"
  case "$output" in
    *'"permissionDecision":"deny"'*) : ;;
    *) fail "$label: expected deny, got: [$output]" ;;
  esac
  case "$output" in
    *"$needle"*) : ;;
    *) fail "$label: expected deny message to contain [$needle], got: [$output]" ;;
  esac
}

# `run_case`, but additionally asserts the deny message does NOT contain a
# given substring — the negative counterpart to run_case_deny_contains,
# needed to pin an ABSENCE (Task #449 rework round 2: the worktree-absent
# literal PAT path form must never resurface in ANY deny message text, not
# only be missing from the remedy command specifically).
run_case_deny_not_contains() {
  # $1 = label, $2 = command, $3 = transcript, $4 = substring that must NOT appear
  label="$1"; cmd="$2"; transcript="$3"; needle="$4"
  output="$(payload_for "$cmd" "$transcript" | node "$HOOK" 2>&1)"
  case "$output" in
    *'"permissionDecision":"deny"'*) : ;;
    *) fail "$label: expected deny, got: [$output]" ;;
  esac
  case "$output" in
    *"$needle"*) fail "$label: expected deny message to NOT contain [$needle], got: [$output]" ;;
    *) : ;;
  esac
}

# ---------------------------------------------------------------------------
# Cases — the recipe-completeness leg (role-independent: fires identically
# whether or not the acting role can be resolved).
# ---------------------------------------------------------------------------
run_case "bare-push/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" deny
run_case "bare-push/no-banner" \
  "git push origin HEAD:task/1-x" "$EMPTY_TRANSCRIPT" deny
run_case "reset-only-no-helper/coder" \
  "git -c credential.helper= push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" deny
run_case "helper-only-no-reset/coder" \
  'git -c credential.helper='"'"'!"tooling/git-credential-agent.sh" "gitlab.example.com" ".claude/secrets/gitlab/coder.pat"'"'"' push origin HEAD:task/1-x' \
  "$CODER_TRANSCRIPT" deny
run_case "helper-before-reset-wrong-order/coder" \
  'git -c credential.helper='"'"'!"tooling/git-credential-agent.sh" "gitlab.example.com" ".claude/secrets/gitlab/coder.pat"'"'"' -c credential.helper= push origin HEAD:task/1-x' \
  "$CODER_TRANSCRIPT" deny
run_case "chain/&&-joined-bare-push/coder" \
  'echo hi && git push origin HEAD:task/1-x' "$CODER_TRANSCRIPT" deny
run_case "chain/;-joined-bare-push/coder" \
  'echo hi ; git push origin HEAD:task/1-x' "$CODER_TRANSCRIPT" deny
run_case "sh-c-wrapped-bare-push/coder" \
  'sh -c "git push origin HEAD:task/1-x"' "$CODER_TRANSCRIPT" deny
run_case "env-wrapped-bare-push/coder" \
  "env git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" deny
run_case "bare-push/architect-not-carved-out" \
  "git push origin HEAD:task/1-x" "$ARCHITECT_TRANSCRIPT" deny
run_case "dry-run-still-a-push-attempt/coder" \
  "git push --dry-run origin HEAD:task/1-x" "$CODER_TRANSCRIPT" deny
run_case_deny_contains "distinct-message/recipe-missing/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  "no explicit credential configuration"

# ---------------------------------------------------------------------------
# Ready-to-paste remedy's own shape (Task #449 rework round 1; REWORKED at
# Task #458 into a TWO-STEP remedy — see push-credential-guard.cjs's own
# header, "READY-TO-PASTE REMEDY"). The single-command `$SECRETS_DIR/<role>.pat`
# form this remedy used to print does not run from inside a dispatched
# worktree either — a DIFFERENT layer, the harness's own worktree-isolation
# sandbox, refuses ANY command that captures a `git` invocation via `$(...)`
# substitution, even a bare assignment with no push attached
# (TOOL-CRED-5 records the measurement). So the
# remedy must never emit a `$SECRETS_DIR` reference or a `$(` substitution at
# all, and must instead print TWO SEPARATE commands: a standalone
# `git rev-parse` step to resolve the checkout root, then a push command with
# the PAT-file argument spelled out as a `<checkout-root>/...` template for
# the caller to fill in. missingRecipeMessage() is the only call site left
# after Task #455 removed the PAT-ownership leg (and its own
# wrongPatMessage()), so both a resolvable and an unresolvable role are
# pinned here against that one message.
# ---------------------------------------------------------------------------
run_case_deny_contains "remedy-shape/recipe-missing/resolve-step-present/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  'run `git rev-parse --path-format=absolute --git-common-dir` and take its PARENT directory as `<checkout-root>`'
run_case_deny_contains "remedy-shape/recipe-missing/generic-placeholder/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  '<checkout-root>/.claude/secrets/gitlab/<role>.pat (or agent.pat)'
run_case_deny_contains "remedy-shape/recipe-missing/generic-placeholder/no-banner" \
  "git push origin HEAD:task/1-x" "$EMPTY_TRANSCRIPT" \
  '<checkout-root>/.claude/secrets/gitlab/<role>.pat (or agent.pat)'
# Task #879 repro: inside a dispatched sub-session the transcript's last
# assistant banner is the orchestrating Architect's, so a remedy naming a
# resolved role's file would tell the dispatched role to push with the
# Architect's PAT (exempt from the commit-ownership leg: a silent push under
# the Architect's identity). The remedy must stay generic.
run_case_deny_contains "remedy-generic/architect-banner/placeholder" \
  "git push origin HEAD:x" "$ARCHITECT_TRANSCRIPT" \
  '<role>.pat (or agent.pat)'
run_case_deny_not_contains "remedy-generic/architect-banner/no-architect-pat" \
  "git push origin HEAD:x" "$ARCHITECT_TRANSCRIPT" \
  'architect.pat'
run_case_deny_not_contains "remedy-generic/coder-banner/no-coder-pat" \
  "git push origin HEAD:x" "$CODER_TRANSCRIPT" \
  'coder.pat'
run_case_deny_contains "remedy-shape/recipe-missing/push-step-shape/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  'then run `git -c credential.helper= -c credential.helper='"'"'!\".claude/tooling/git-credential-agent.sh\" \"<host>[:<port>]\" \"<checkout-root>/.claude/secrets/gitlab/<role>.pat (or agent.pat)\"'"'"' push origin HEAD:task/1-x` with `<checkout-root>` replaced by that literal path.'

# Whole-message negative pins (Task #449 rework round 2's own discipline,
# extended at Task #458): the recipe-missing message may never print a
# `$SECRETS_DIR` reference, or a `$(` command substitution, anywhere in its
# own output text — either shape is refused by the worktree-isolation
# sandbox from inside a dispatched worktree (this hook's own header), so
# printing either one here would hand a denied role a remedy that fails
# again, by a different layer.
run_case_deny_not_contains "no-dollar-secrets-dir-anywhere/recipe-missing/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  '$SECRETS_DIR'
run_case_deny_not_contains "no-command-substitution-anywhere/recipe-missing/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  '$('

# ---------------------------------------------------------------------------
# Cases — allowed: the full, correctly-ordered recipe, own-role PAT or the
# shared agent.pat fallback, and everything this hook must NOT stand in the
# way of.
# ---------------------------------------------------------------------------
run_case "full-recipe/coder-own-pat" \
  'git -c credential.helper= -c credential.helper='"'"'!"tooling/git-credential-agent.sh" "gitlab.example.com" ".claude/secrets/gitlab/coder.pat"'"'"' push origin HEAD:task/1-x' \
  "$CODER_TRANSCRIPT" allow
run_case "full-recipe/agent-pat-fallback" \
  'git -c credential.helper= -c credential.helper='"'"'!"tooling/git-credential-agent.sh" "gitlab.example.com" ".claude/secrets/gitlab/agent.pat"'"'"' push origin HEAD:task/1-x' \
  "$CODER_TRANSCRIPT" allow
run_case "full-recipe/architect-own-pat" \
  'git -c credential.helper= -c credential.helper='"'"'!"tooling/git-credential-agent.sh" "gitlab.example.com" ".claude/secrets/gitlab/architect.pat"'"'"' push origin HEAD:task/1-x' \
  "$ARCHITECT_TRANSCRIPT" allow
run_case "full-recipe/role-unresolvable-still-allowed" \
  'git -c credential.helper= -c credential.helper='"'"'!"tooling/git-credential-agent.sh" "gitlab.example.com" ".claude/secrets/gitlab/reviewer.pat"'"'"' push origin HEAD:task/1-x' \
  "$EMPTY_TRANSCRIPT" allow
run_case "non-push-git-command/coder" \
  "git status" "$CODER_TRANSCRIPT" allow
run_case "non-git-command/coder" \
  "npm install" "$CODER_TRANSCRIPT" allow
run_case "non-git-command-with-push-word/coder" \
  "echo git push origin" "$CODER_TRANSCRIPT" allow

# ---------------------------------------------------------------------------
# Here-doc BODY recursion — the same class git-bans-guard.cjs
# already closes for its own subject: a
# `sh <<EOF ... EOF` invocation feeds its script from stdin, never via `-c`,
# so a bare `git push` hidden inside such a body must still be caught.
# ---------------------------------------------------------------------------
run_case "heredoc/unquoted-delim-bare-push/coder" \
  "$(printf 'sh <<EOF\ngit push origin HEAD:task/1-x\nEOF')" "$CODER_TRANSCRIPT" deny
run_case "heredoc/quoted-delim-bare-push/coder" \
  "$(printf "sh <<'EOF'\ngit push origin HEAD:task/1-x\nEOF")" "$CODER_TRANSCRIPT" deny
run_case "heredoc/quoted-delim-prose-body-allowed/coder" \
  "$(printf "sh <<'EOF'\nThis is just some text, not a command.\nEOF")" "$CODER_TRANSCRIPT" allow

# ---------------------------------------------------------------------------
# Documentation-authoring false positive (Task #471) — a Bash heredoc used to
# WRITE a document (never to run one, unlike the `sh <<EOF` cases above) is
# denied all the same when its own body quotes a `git push` recipe, because
# the guard recurses into every heredoc BODY regardless of what the outer
# command is (`cat >`, not only `sh`/`bash`). This is the exact shape that
# blocked the v2.0.13 adoption-notes file (`core/field-notes.md` §7's own
# "document that merely quotes this recipe" bullet) and is pinned here so a
# future change never silently makes that documented behaviour untrue.
# ---------------------------------------------------------------------------
run_case "heredoc/doc-authoring-quotes-bare-push/coder" \
  "$(printf "cat > /tmp/adoption-notes.md <<'EOF'\nNever run a bare push like \`git push origin HEAD:task/1-x\` — use the credential helper recipe instead.\nEOF")" \
  "$CODER_TRANSCRIPT" deny

# ---------------------------------------------------------------------------
# Refusal-carried recipes (Task #698) — the deny message is the one home of
# the push recipes, each printed only where relevant to the refused command.
# ---------------------------------------------------------------------------
# Secrets-directory resolution: plain literal, never a variable/substitution.
run_case_deny_contains "recipe/secrets-dir-literal-rule/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  'Spell every path as a plain literal'
run_case_deny_contains "recipe/agent-pat-retry/coder" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  'retry once with `agent.pat`'
# Placeholder-branch route: printed for a push with no explicit refspec ...
run_case_deny_contains "recipe/placeholder-branch-fetch/bare-push" \
  "git push" "$CODER_TRANSCRIPT" \
  'git fetch origin <task-branch>'
run_case_deny_contains "recipe/placeholder-branch-checkout-b/push-origin-only" \
  "git push origin" "$CODER_TRANSCRIPT" \
  'git checkout -b <local-name> origin/<task-branch>'
run_case_deny_contains "recipe/placeholder-branch-refspec/bare-push" \
  "git push" "$CODER_TRANSCRIPT" \
  'push by explicit refspec `HEAD:<task-branch>`'
run_case_deny_contains "recipe/placeholder-branch-never-bare/bare-push" \
  "git push" "$CODER_TRANSCRIPT" \
  'never a bare `git push`'
run_case_deny_contains "recipe/placeholder-branch-no-reach-into-other-worktree/bare-push" \
  "git push" "$CODER_TRANSCRIPT" \
  'never reach into the other worktree'
run_case_deny_contains "recipe/placeholder-branch-divergence-stop/bare-push" \
  "git push" "$CODER_TRANSCRIPT" \
  'a mismatch means someone else pushed: STOP'
# ... and NOT for a push that already names a refspec.
run_case_deny_not_contains "recipe/placeholder-branch-absent/explicit-refspec" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  'git fetch origin <task-branch>'
# Heredoc-authoring rule: only when the refused text sits inside a heredoc.
run_case_deny_contains "recipe/heredoc-note/doc-authoring" \
  "$(printf "cat > /tmp/notes.md <<'EOF'\ngit push origin HEAD:task/1-x\nEOF")" "$CODER_TRANSCRIPT" \
  'Write such a document with the `Edit`/`Write` tool, never through a Bash here-doc'
run_case_deny_contains "recipe/heredoc-note-two-step/doc-authoring" \
  "$(printf "cat > /tmp/notes.md <<'EOF'\ngit push origin HEAD:task/1-x\nEOF")" "$CODER_TRANSCRIPT" \
  '`: > path/to/file.md`'
run_case_deny_not_contains "recipe/heredoc-note-absent/plain-push" \
  "git push origin HEAD:task/1-x" "$CODER_TRANSCRIPT" \
  'here-doc body'
# A nested sh -c push is NOT a heredoc: no heredoc note either.
run_case_deny_not_contains "recipe/heredoc-note-absent/sh-c-push" \
  'sh -c "git push origin HEAD:task/1-x"' "$CODER_TRANSCRIPT" \
  'here-doc body'

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
# This exact line is a DECLARED FACT, not free text: the ci-job-facts registry
# (scripts/registry/ci-job-facts.json) declares it verbatim as this job's own successSignature.
# Reword it here and forget to update that declaration and
# scripts/check-ci-params-drift.cjs goes red on the next run (#471 rework r1's
# own defect) — run that checker locally after touching this line.
echo "OK: push-credential-guard.cjs denies a git push (direct, &&/;-chained, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike) missing either half of the credential-helper recipe or carrying the two halves out of order, for every resolved role including the Architect and an unresolvable one alike, with a ready-to-paste remedy that always prints the generic <role>.pat (or agent.pat) placeholder (never a resolved role's own file, so never architect.pat) and never the worktree-absent literal .claude/secrets/gitlab/ path; denies a heredoc used to AUTHOR a document whose own body merely quotes a bare push (the documented Task #471 false positive, never a bug to route around); and allows the full recipe regardless of which PAT file it names (the PAT-ownership leg was removed at Task #455 — see the hook's own header), an ordinary git push wrapped in --dry-run, and any non-push/non-git command, and carries in its deny message the plain-literal path rule, the placeholder-branch route (only for a push naming no explicit refspec) and the heredoc-authoring rule (only for a refused push inside a heredoc body)"

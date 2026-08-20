#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/hooks/shell-tokenize.cjs (the shared
# tokenizer both tooling/hooks/glab-identity.cjs and
# tooling/hooks/bash-host-guard.cjs consume) — see #203 (the here-doc
# regression, the reproduction and the v1.23.0-allow / v1.25.0-deny table)
# and #204 (the shared module + here-doc awareness this file is the proof
# of work for).
#
# Same shape and spirit as tests/closing-keyword-guard.test.sh: deliberately
# at the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — consumers vendor the hooks, never this repository's test of
# them; nothing here is added to .claude/instructions.yml and the drift
# manifest does not grow. Self-contained: no token, no network, no GitLab
# API call. Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."}}` payload on stdin —
# built with `JSON.stringify()` itself (never hand-rolled escaping), so an
# embedded newline (the whole point of a here-doc case) round-trips exactly
# the way it would from a real Bash tool call — and asserts the verdict
# (allow vs deny) by inspecting stdout: both hooks call `process.exit(0)`
# on EITHER verdict (a deny communicates via a JSON body on stdout, not via
# a non-zero exit code), so the exit code itself is never the signal here.
#
# tooling/hooks/bash-host-guard.cjs is platform-gated: it fires only when
# `process.platform === 'win32'` and otherwise allows immediately, before
# even reading stdin (see that hook's own header). On a non-Windows host
# this file honours that gate rather than fighting it: every
# bash-host-guard case's expectation degrades to "allow" automatically, so
# this oracle stays correct (not merely silent) on a future Linux CI runner
# — the platform gate is real, documented production behaviour, not a test
# artifact to route around.
#
# Usage: sh tests/hook-tokenizers.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, hook, what was fed, and the hook's actual output) and exits
# non-zero.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GLAB_HOOK="$REPO_ROOT/tooling/hooks/glab-identity.cjs"
FIND_HOOK="$REPO_ROOT/tooling/hooks/bash-host-guard.cjs"

[ -f "$GLAB_HOOK" ] || { echo "ERROR: hook script not found at $GLAB_HOOK" >&2; exit 1; }
[ -f "$FIND_HOOK" ] || { echo "ERROR: hook script not found at $FIND_HOOK" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

HOST_PLATFORM="$(node -e 'process.stdout.write(process.platform)')"

FAIL_COUNT=0
FAILURES=""

# payload_for <command-text>
# Builds the {"tool_name":"Bash","tool_input":{"command":"..."}} JSON a
# PreToolUse hook actually receives on stdin, via JSON.stringify() itself —
# never hand-rolled escaping — so embedded newlines, quotes and backslashes
# in <command-text> round-trip exactly as a real Bash tool call would send
# them.
# Off win32, bash-host-guard.cjs allows before it ever reads stdin (its own
# platform gate, documented in this file's own header above), so the child
# can close the pipe while this node -e process is still writing — a no-op
# error sink on stdout swallows the resulting EPIPE instead of letting it
# print an unhandled-exception stack into the trace; it is cosmetic only,
# the JSON payload itself is unchanged.
payload_for() {
  node -e 'process.stdout.on("error", () => {}); process.stdout.write(JSON.stringify({tool_name:"Bash",tool_input:{command:process.argv[1]}}))' "$1"
}

# assert_case <label> <hook-path> <fed-command> <expect: allow|deny> <actual-output>
assert_case() {
  A_LABEL="$1"
  A_HOOK="$2"
  A_INPUT="$3"
  A_EXPECT="$4"
  A_OUTPUT="$5"

  A_SAW_DENY=0
  printf '%s' "$A_OUTPUT" | grep -q '"permissionDecision":"deny"' && A_SAW_DENY=1

  case "$A_EXPECT" in
    deny)
      [ "$A_SAW_DENY" -eq 1 ] && return 0
      ;;
    allow)
      [ "$A_SAW_DENY" -eq 0 ] && return 0
      ;;
    *)
      echo "ERROR: bad expectation '$A_EXPECT' in test table" >&2
      exit 2
      ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL] ($A_HOOK): expected $A_EXPECT, fed:
$(printf '%s\n' "$A_INPUT" | sed 's/^/    | /')
  got output:
$(printf '%s\n' "$A_OUTPUT" | sed 's/^/    /')"
}

# run_glab_case <name> <command-text> <expect: allow|deny>
# glab-identity.cjs is NOT platform-gated — the expectation holds on every
# host.
run_glab_case() {
  CASE_NAME="$1"
  CASE_CMD="$2"
  CASE_EXPECT="$3"

  set +e
  CASE_OUTPUT="$(payload_for "$CASE_CMD" | node "$GLAB_HOOK" 2>&1)"
  set -e

  assert_case "glab: $CASE_NAME" "$GLAB_HOOK" "$CASE_CMD" "$CASE_EXPECT" "$CASE_OUTPUT"
}

# run_find_case <name> <command-text> <expect-on-win32: allow|deny>
# bash-host-guard.cjs fires only on Windows; off Windows every case's
# effective expectation is "allow" regardless of the column below, per this
# file's header comment.
run_find_case() {
  CASE_NAME="$1"
  CASE_CMD="$2"
  CASE_EXPECT_WIN32="$3"

  CASE_EXPECT="$CASE_EXPECT_WIN32"
  [ "$HOST_PLATFORM" = "win32" ] || CASE_EXPECT="allow"

  set +e
  CASE_OUTPUT="$(payload_for "$CASE_CMD" | node "$FIND_HOOK" 2>&1)"
  set -e

  assert_case "find: $CASE_NAME" "$FIND_HOOK" "$CASE_CMD" "$CASE_EXPECT" "$CASE_OUTPUT"
}

# =====================================================================
# glab-identity.cjs cases
# =====================================================================

# --- #203's own reproduction: a here-doc prose line beginning with "glab"
# --- must be allowed, in all three delimiter shapes.
run_glab_case "heredoc-bare-delim-prose-glab" \
  "$(printf 'python - <<PY\nused to slip past the guard and run under whatever identity the shared\nglab config held. Now held to the same rule.\nPY')" \
  allow

run_glab_case "heredoc-quoted-delim-prose-glab" \
  "$(printf "python - <<'PY'\nglab prose line, not a command\nPY\necho after")" \
  allow

run_glab_case "heredoc-dash-variant-prose-glab" \
  "$(printf '%s' 'python - <<-PY
	glab prose line under a tab-indented terminator
	PY
echo after')" \
  allow

# --- #198's own genuine two-line tokenless call must STAY denied — the
# --- here-doc fix must not weaken the newline-boundary fix that came before
# --- it.
run_glab_case "two-line-tokenless-still-denied" \
  "$(printf 'glab api projects\nglab api user')" \
  deny

# --- round-2 cases (Task #90 rework history) — unaffected by #204, kept in
# --- this table so a future tokenizer change cannot silently regress them.
run_glab_case "assign-via-command-substitution" \
  'GITLAB_TOKEN=$(cat .claude/secrets/gitlab/coder.pat) glab api projects/3' \
  allow

run_glab_case "export-then-later-call" \
  "$(printf 'export GITLAB_TOKEN=$(cat .claude/secrets/gitlab/coder.pat)\nglab api user')" \
  allow

run_glab_case "prefix-does-not-carry-across-chain" \
  'GITLAB_TOKEN=x glab api a && glab api b' \
  deny

# --- rework r1 (MR !238): the only case in this table that can actually
# --- distinguish a real `\n` segment boundary from a regression collapsing
# --- it back into one segment (exactly the class #198 fixed) — the sibling
# --- `&&` case above cannot: a mutation that drops the `\n`-boundary still
# --- passes `two-line-tokenless-still-denied` vacuously, because a single
# --- collapsed segment starting with the unsatisfied `glab` token still
# --- reads as `deny` by coincidence. This case's first segment carries a
# --- satisfying `GITLAB_TOKEN=x` prefix, so only a genuine newline boundary
# --- keeps the second, unsatisfied `glab api b` segment from being folded
# --- into it.
run_glab_case "prefix-does-not-carry-across-newline" \
  "$(printf 'GITLAB_TOKEN=x glab api a\nglab api b')" \
  deny

run_glab_case "version-flag-allowed" \
  'glab --version' \
  allow

run_glab_case "config-get-allowed" \
  'glab config get host' \
  allow

# --- rework r1 (MR !238): a here-string (`<<<word`, a bash extension
# --- distinct from a here-doc — see shell-tokenize.cjs's own header) must
# --- NOT be misread as opening a real here-doc whose body then swallows a
# --- following, genuinely tokenless `glab` call. Before the fix, a failed
# --- here-doc parse at `<<<` consumed only the first `<` as literal text,
# --- leaving the second and third `<` to be re-examined as a fresh "<<"
# --- pair on the next loop iteration — which then parsed successfully
# --- against the here-string's own word as if it were a real delimiter.
run_glab_case "here-string-not-mistaken-for-heredoc" \
  "$(printf 'cat foo.txt <<<somefile\nglab api user')" \
  deny

run_glab_case "here-string-quoted-word-not-mistaken-for-heredoc" \
  "$(printf "cat foo.txt <<<'some word'\nglab api user")" \
  deny

# =====================================================================
# bash-host-guard.cjs cases (expectation column is "on win32"; see
# run_find_case's own comment for the off-Windows degradation)
# =====================================================================

run_find_case "heredoc-body-line-beginning-find-root" \
  "$(printf "python - <<PY\nfind / used to look like a command, it is prose\nPY")" \
  allow

run_find_case "heredoc-quoted-delim-body-find-root" \
  "$(printf "python - <<'FF'\nfind / prose line\nFF\necho after")" \
  allow

run_find_case "real-find-root-denied" \
  'find /' \
  deny

run_find_case "indirect-cd-root-find-dot-denied" \
  'cd / && find .' \
  deny

run_find_case "scoped-find-allowed" \
  'find /c/dev/agent-core -name "*.md"' \
  allow

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all hook-tokenizers.test.sh table-driven cases passed (glab-identity.cjs + bash-host-guard.cjs, shared shell-tokenize.cjs, host platform: $HOST_PLATFORM)"

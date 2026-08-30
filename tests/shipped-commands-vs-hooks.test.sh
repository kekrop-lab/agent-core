#!/bin/sh
# ---------------------------------------------------------------------------
# Test oracle for the seam #315 found empty: NOTHING in tests/ read
# core/commands/*.md or tooling/commands/*.md before this file — the
# ```bash blocks this repository actually SHIPS to every consumer never ran
# through the very PreToolUse hooks that same bootstrap.sh vendors alongside
# them (tests/hook-tokenizers.test.sh exercises those hooks only against
# hand-written sample strings, never the real shipped commands).
#
# What this file does:
#   1. Globs core/commands/*.md and tooling/commands/*.md — NEVER a
#      hardcoded file list, so a command added later is covered automatically
#      (the same "add a file, not a job" discipline tests/mcp-gitlab-*.test.sh
#      already follows for its own directory).
#   2. Extracts every ```bash fenced block out of each file, in order.
#   3. Feeds each block to every Bash-matcher PreToolUse hook this oracle can
#      MEANINGFULLY exercise with the minimal `{tool_name, tool_input:
#      {command}}` payload it builds (.claude/settings.json's own
#      "matcher": "Bash" hooks list — NOT gitlab-secrets-file-fence.cjs,
#      which sits on the Read|Write|Edit|Glob|Grep matcher instead):
#      glab-identity.cjs, bash-host-guard.cjs, gitlab-fence.cjs,
#      commit-message-guard.cjs, commit-identity-guard.cjs (#376),
#      git-bans-guard.cjs (#381) — as a real
#      hook payload on stdin. The
#      payload shape and the allow/deny verdict check (grep the raw hook
#      stdout for the literal substring `"permissionDecision":"deny"`,
#      exactly as `assert_case()` in tests/hook-tokenizers.test.sh already
#      does — every hook here calls `process.exit(0)` on EITHER verdict, so
#      the exit code is never the signal) are copied from that same sibling
#      file's `payload_for()` / `assert_case()` idiom, not reinvented.
#      **`worktree-isolation-guard.cjs` (#356), also wired on the Bash
#      matcher, is deliberately NOT in this list** — it never even reaches
#      its own git-subcommand check without a `transcript_path` naming an
#      active EXECUTION role (see that hook's own header), a field this
#      harness's minimal payload never supplies on purpose (a shipped
#      command file has no real dispatched-role transcript to simulate
#      here), so adding it to this list would only ever assert "allow",
#      which is not a check. That hook has its own dedicated oracle instead
#      (`tests/worktree-isolation-guard.test.sh`), fixture-built exactly for
#      the fields it actually reads.
#   4. Fails red on any `deny`, printing the offending command file, which
#      block (1-indexed), which hook denied it, and that hook's own
#      `permissionDecisionReason` text.
#   5. Substitutes the literal `$ARGUMENTS` placeholder text the command
#      files carry with a benign literal BEFORE feeding a block anywhere —
#      that placeholder is Claude Code's own slash-command substitution
#      syntax, never something a real shell sees, so a block is only
#      testable "as written" once it stands in for a plausible value.
#
# Extraction and the $ARGUMENTS substitution run in Node (`extract_blocks_count`
# below), not awk/sed: a fence body can carry backticks, quotes and
# backslashes a shell-level state machine would have to re-escape by hand
# (see e.g. tooling/commands/sync-instructions.md's own `node -e` blocks) —
# splitting the file into lines and comparing each trimmed line against the
# literal fence markers in JS needs none of that. This is the SAME "trust
# Node, not a hand-rolled parser" idiom hook-tokenizers.test.sh already uses
# for its own JSON payload construction, extended one step further.
#
# What this oracle does NOT catch (#315's own empirical finding, verified
# independently by the Architect): a `glab`/`curl` call nested inside a
# `$(...)`/backtick command substitution (e.g. `TOKEN="$(glab auth status
# --show-token)"`, the exact shape both tooling/commands/sync-instructions.md
# and sync-instructions-turnkey.md use throughout) is invisible to
# gitlab-fence.cjs / glab-identity.cjs — their own header comments name this
# a deliberate, accepted gap ("nested inside a `$(...)`/backtick command
# substitution... is invisible to it... the substitution is opaque to the
# tokenizer, by design", tooling/hooks/gitlab-fence.cjs's "known, accepted
# gaps" paragraph). This oracle is therefore green today even though both
# files still call `glab` directly — it proves what the wired hooks actually
# catch, not an idealized "no glab anywhere" property. Do not over-trust a
# green run here as proof a command file never calls `glab`/`curl`.
#
# Same shape and spirit as tests/hook-tokenizers.test.sh: deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*) —
# consumers vendor the hooks and the command files, never this repository's
# test of the seam between them; nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. No token, no
# network, no real GitLab API call — every case runs the REAL hook script
# under Node, feeding it a JSON payload on stdin and inspecting stdout for
# the verdict, exactly like every hook-tokenizers.test.sh case already does.
#
# Usage: sh tests/shipped-commands-vs-hooks.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (file, block, hook, the fed command, and the hook's own reason text)
# and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GLAB_HOOK="$REPO_ROOT/tooling/hooks/glab-identity.cjs"
FIND_HOOK="$REPO_ROOT/tooling/hooks/bash-host-guard.cjs"
FENCE_HOOK="$REPO_ROOT/tooling/hooks/gitlab-fence.cjs"
COMMIT_MSG_HOOK="$REPO_ROOT/tooling/hooks/commit-message-guard.cjs"
COMMIT_IDENTITY_HOOK="$REPO_ROOT/tooling/hooks/commit-identity-guard.cjs"
GIT_BANS_HOOK="$REPO_ROOT/tooling/hooks/git-bans-guard.cjs"

[ -f "$GLAB_HOOK" ] || { echo "ERROR: hook script not found at $GLAB_HOOK" >&2; exit 1; }
[ -f "$FIND_HOOK" ] || { echo "ERROR: hook script not found at $FIND_HOOK" >&2; exit 1; }
[ -f "$FENCE_HOOK" ] || { echo "ERROR: hook script not found at $FENCE_HOOK" >&2; exit 1; }
[ -f "$COMMIT_MSG_HOOK" ] || { echo "ERROR: hook script not found at $COMMIT_MSG_HOOK" >&2; exit 1; }
[ -f "$COMMIT_IDENTITY_HOOK" ] || { echo "ERROR: hook script not found at $COMMIT_IDENTITY_HOOK" >&2; exit 1; }
[ -f "$GIT_BANS_HOOK" ] || { echo "ERROR: hook script not found at $GIT_BANS_HOOK" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/shipped-commands-vs-hooks-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# extract_blocks_count <md-file-abs> <out-dir>
# Writes each ```bash fenced block in <md-file-abs> to
# <out-dir>/block-N.sh (1-indexed), substituting every literal "$ARGUMENTS"
# placeholder occurrence with a benign literal. Prints the block count.
extract_blocks_count() {
  node -e '
    const fs = require("fs");
    const path = require("path");
    const [mdFile, outDir] = process.argv.slice(1);
    const PLACEHOLDER = "$ARGUMENTS";
    const REPLACEMENT = "v9.9.9-oracle-test-arg";
    const text = fs.readFileSync(mdFile, "utf8");
    const lines = text.split(/\r?\n/);
    let inBlock = false;
    let current = [];
    const blocks = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!inBlock && trimmed === "```bash") {
        inBlock = true;
        current = [];
        continue;
      }
      if (inBlock && trimmed === "```") {
        inBlock = false;
        blocks.push(current.join("\n"));
        continue;
      }
      if (inBlock) current.push(line);
    }
    fs.mkdirSync(outDir, { recursive: true });
    blocks.forEach((b, i) => {
      const substituted = b.split(PLACEHOLDER).join(REPLACEMENT);
      fs.writeFileSync(path.join(outDir, "block-" + (i + 1) + ".sh"), substituted);
    });
    process.stdout.write(String(blocks.length));
  ' "$1" "$2"
}

# payload_for_file <block-file>
# Builds the {"tool_name":"Bash","tool_input":{"command":"..."}} JSON a
# PreToolUse hook actually receives on stdin — same shape as
# tests/hook-tokenizers.test.sh's own payload_for(), but reading the command
# text out of a FILE (via Node's own fs.readFileSync, never a shell argv or
# command-substitution round trip) since a shipped block can carry quotes,
# backticks and backslashes a shell-level argv pass would have to re-escape.
payload_for_file() {
  node -e '
    const fs = require("fs");
    const cmd = fs.readFileSync(process.argv[1], "utf8");
    process.stdout.write(JSON.stringify({ tool_name: "Bash", tool_input: { command: cmd } }));
  ' "$1"
}

# hook_deny_reason <raw-hook-stdout>
# Extracts the hook's own permissionDecisionReason text for reporting only
# (the allow/deny verdict itself is decided by the grep substring check
# below, mirroring tests/hook-tokenizers.test.sh's assert_case() exactly).
hook_deny_reason() {
  node -e '
    let raw = "";
    try { raw = require("fs").readFileSync(0, "utf8"); } catch {}
    try {
      const parsed = JSON.parse(raw);
      const reason = parsed && parsed.hookSpecificOutput && parsed.hookSpecificOutput.permissionDecisionReason;
      process.stdout.write(String(reason || raw));
    } catch {
      process.stdout.write(raw);
    }
  '
}

# --- discover every shipped command file — glob, never a hardcoded list ---
COMMAND_FILES="$(cd "$REPO_ROOT" && find core/commands tooling/commands -maxdepth 1 -name '*.md' 2>/dev/null | LC_ALL=C sort)"

[ -n "$COMMAND_FILES" ] || {
  echo "ERROR: no command files found under core/commands/ or tooling/commands/ — did the glob break?" >&2
  exit 1
}

TESTED_FILES=0
TOTAL_BLOCKS=0

# Word-splitting on $COMMAND_FILES (deliberately unquoted) is safe here:
# every path find() reports is a plain relative filename with no spaces or
# glob-active characters — same "no pipe into while, no subshell" discipline
# tests/hook-tokenizers.test.sh relies on for accumulating FAIL_COUNT across
# iterations in plain /bin/sh (a `... | while read` loop runs in a subshell
# and would silently lose every FAIL_COUNT/FAILURES update).
for RELFILE in $COMMAND_FILES; do
  TESTED_FILES=$((TESTED_FILES + 1))
  MDFILE="$REPO_ROOT/$RELFILE"
  SAFE_NAME="$(printf '%s' "$RELFILE" | tr '/' '_')"
  OUT_DIR="$WORK_DIR/extracted/$SAFE_NAME"

  BLOCK_COUNT="$(extract_blocks_count "$MDFILE" "$OUT_DIR")"

  BLOCK_I=1
  while [ "$BLOCK_I" -le "$BLOCK_COUNT" ]; do
    BLOCK_FILE="$OUT_DIR/block-$BLOCK_I.sh"
    TOTAL_BLOCKS=$((TOTAL_BLOCKS + 1))

    for HOOK_LABEL in glab-identity bash-host-guard gitlab-fence commit-message-guard commit-identity-guard git-bans-guard; do
      case "$HOOK_LABEL" in
        glab-identity) HOOK_PATH="$GLAB_HOOK" ;;
        bash-host-guard) HOOK_PATH="$FIND_HOOK" ;;
        gitlab-fence) HOOK_PATH="$FENCE_HOOK" ;;
        commit-message-guard) HOOK_PATH="$COMMIT_MSG_HOOK" ;;
        commit-identity-guard) HOOK_PATH="$COMMIT_IDENTITY_HOOK" ;;
        git-bans-guard) HOOK_PATH="$GIT_BANS_HOOK" ;;
      esac

      # CLAUDE_PROJECT_DIR pinned to REPO_ROOT for every hook call: these
      # command files ship FROM this repository, and gitlab-fence.cjs's own
      # curl/wget host-discovery leg reads THIS repository's committed
      # .mcp.json via git HEAD (see tests/hook-tokenizers.test.sh's own
      # run_fence_case() comment) — the same anchor a real dispatched
      # session in this working copy would have.
      set +e
      HOOK_OUTPUT="$(payload_for_file "$BLOCK_FILE" | CLAUDE_PROJECT_DIR="$REPO_ROOT" node "$HOOK_PATH" 2>&1)"
      set -e

      SAW_DENY=0
      printf '%s' "$HOOK_OUTPUT" | grep -q '"permissionDecision":"deny"' && SAW_DENY=1

      if [ "$SAW_DENY" -eq 1 ]; then
        REASON="$(printf '%s' "$HOOK_OUTPUT" | hook_deny_reason)"

        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$RELFILE block $BLOCK_I] ($HOOK_LABEL): denied
  command fed:
$(sed 's/^/    | /' "$BLOCK_FILE")
  hook's own reason:
$(printf '%s\n' "$REASON" | sed 's/^/    /')"
      fi
    done

    BLOCK_I=$((BLOCK_I + 1))
  done
done

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed ($TESTED_FILES command file(s), $TOTAL_BLOCKS bash block(s) checked)" >&2
  exit 1
fi

echo "OK: every shipped bash block in core/commands/*.md and tooling/commands/*.md passes every Bash-matcher PreToolUse hook ($TESTED_FILES command file(s), $TOTAL_BLOCKS bash block(s) checked)"

#!/bin/sh
# ---------------------------------------------------------------------------
# Test oracle for #424/#425: Claude Code's slash-command preprocessor treats
# a `!` immediately followed by a backtick-quoted span as its bash-execution
# directive and expands it while LOADING the command file, before the body is
# ever read as instructions (see tooling/commands/sync-instructions-turnkey.md
# line 117's own history: `!`<iid>`` was evaluated as a shell command at load
# time, aborting the whole invocation before its first step). This is a
# DIFFERENT defect class from the one tests/shipped-commands-vs-hooks.test.sh
# already covers — that file asks whether a shipped ```bash block, once
# extracted and run, passes the wired Bash PreToolUse hooks; this file asks
# whether the RAW MARKDOWN TEXT itself (outside any fenced block, in ordinary
# prose) contains the two-character trigger sequence the preprocessor expands
# before the file is ever treated as instructions at all. Neither file
# subsumes the other.
#
# What this file does:
#   1. Globs core/commands/*.md and tooling/commands/*.md — NEVER a
#      hardcoded file list, so a command added later is covered automatically
#      (the same glob tests/shipped-commands-vs-hooks.test.sh already uses;
#      this is the complete set of files that land in a consumer's own
#      .claude/commands/).
#   2. Scans every line of every file for a `!` immediately followed by a
#      backtick (the literal two-character sequence `!` + "`"), regardless of
#      what precedes or follows it on the line.
#   3. Fails red on any occurrence, printing the offending file, the
#      1-indexed line number, and the offending line's own text.
#
# Scope boundary, deliberate (Task #425's own scope note): this lints the
# bash-execution directive only. It does NOT flag `@path` file-reference
# tokens or `$ARGUMENTS`/`$1` substitutions — `$ARGUMENTS` is legitimately
# used by these very files, and a bare `@word` rule would false-positive on
# ordinary prose. Measured empirically before writing this file:
# `grep -rnoE '(^|[[:space:]])@[A-Za-z0-9_./-]+' core/commands/ tooling/commands/`
# returns nothing, so there is no live second defect to close here.
#
# Extraction runs in Node (`scan_file` below), not awk/sed: matching a
# literal two-character sequence needs nothing more, but the file also needs
# to print the exact 1-indexed line and its text, which is trivial line-by-
# line in JS and avoids re-deriving POSIX line-numbering awk from scratch —
# the same "trust Node, not a hand-rolled parser" idiom
# tests/shipped-commands-vs-hooks.test.sh already uses for its own block
# extraction.
#
# Same shape and spirit as tests/shipped-commands-vs-hooks.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — consumers vendor the command files, never this
# repository's own lint of them; nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. No token, no
# network, no real GitLab API call — plain text scanning only, needs nothing
# beyond node on PATH.
#
# Usage: sh tests/shipped-commands-preprocessor.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every offending
# file/line/text and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-SEAM-16 (no exclamation mark directly followed by a backtick)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

# --- discover every shipped command file — glob, never a hardcoded list ---
COMMAND_FILES="$(cd "$REPO_ROOT" && find core/commands tooling/commands -maxdepth 1 -name '*.md' 2>/dev/null | LC_ALL=C sort)"

[ -n "$COMMAND_FILES" ] || {
  echo "ERROR: no command files found under core/commands/ or tooling/commands/ — did the glob break?" >&2
  exit 1
}

# scan_file <md-file-abs> <rel-path>
# Prints one "LINE\tTEXT" pair per offending line (a "!" immediately
# followed by a backtick), or nothing on a clean file.
scan_file() {
  node -e '
    const fs = require("fs");
    const [mdFile] = process.argv.slice(1);
    const text = fs.readFileSync(mdFile, "utf8");
    const lines = text.split(/\r?\n/);
    lines.forEach((line, i) => {
      if (line.indexOf("!`") !== -1) {
        process.stdout.write((i + 1) + "\t" + line + "\n");
      }
    });
  ' "$1"
}

FAIL_COUNT=0
FAILURES=""
TESTED_FILES=0

# Word-splitting on $COMMAND_FILES (deliberately unquoted) is safe here:
# every path find() reports is a plain relative filename with no spaces or
# glob-active characters — same discipline
# tests/shipped-commands-vs-hooks.test.sh relies on for accumulating
# FAIL_COUNT across iterations in plain /bin/sh (a `... | while read` loop
# runs in a subshell and would silently lose every FAIL_COUNT/FAILURES
# update).
for RELFILE in $COMMAND_FILES; do
  TESTED_FILES=$((TESTED_FILES + 1))
  MDFILE="$REPO_ROOT/$RELFILE"

  HITS="$(scan_file "$MDFILE")"
  [ -n "$HITS" ] || continue

  # NOTE: the read target is named HIT_LINE, never LINENO — LINENO is a
  # shell-special variable (current script line, live-updated by the
  # interpreter itself in bash) and silently discards whatever `read` just
  # assigned to it, which is exactly the bug this comment now prevents from
  # reappearing (measured directly while developing this file: the reported
  # line number tracked this script's OWN execution position, not the
  # offending line in the scanned file, until the variable was renamed).
  while IFS="$(printf '\t')" read -r HIT_LINE LINETEXT; do
    [ -n "$HIT_LINE" ] || continue
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$RELFILE:$HIT_LINE]: contains \"!\`\" — Claude Code's slash-command preprocessor
  will expand this as a bash-execution directive while LOADING the file
  line text:
    | $LINETEXT"
  done <<EOF
$HITS
EOF
done

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT offending line(s) found ($TESTED_FILES command file(s) checked)" >&2
  exit 1
fi

echo "OK: no shipped command file in core/commands/*.md or tooling/commands/*.md contains a preprocessor-triggering bang-backtick sequence ($TESTED_FILES command file(s) checked)"

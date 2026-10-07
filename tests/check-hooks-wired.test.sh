#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/check-hooks-wired.cjs — the tool that
# proves every hook path .claude/settings.json's own "command" strings name
# actually exists under its OWN anchor's real hooks directory, and that
# every file on disk there is reachable from one of those references,
# directly or through a same-directory require() chain. Two anchors are
# possible (#392, see that script's own header): the VENDORED anchor
# (.claude/tooling/hooks/, every downstream consumer's shape) and the
# SOURCE anchor (bare tooling/hooks/, this repository's OWN shape after its
# hooks were repointed to run from source, AGENTS.md Part 2 §1) — which one
# is ACTIVE is decided from evidence (whether any "command" string
# references the source anchor at all), never hardcoded.
#
# Every case below drives the REAL tool end-to-end via --settings/
# --hooks-dir[/--source-hooks-dir], against synthetic fixtures built fresh
# per case under a scratch WORK_DIR — never this repository's own real
# .claude/settings.json, .claude/tooling/hooks/ or tooling/hooks/. Modeled
# directly on tests/check-tests-wired.test.sh's own run_case() idiom: a
# fixture pair (settings.json content + a set of hook files, some carrying
# their own require() lines) written to disk, the real tool invoked against
# it, exit code and output pattern both asserted. Cases 1-11 exercise the
# original vendored-only-mode behaviour (unchanged by #392 — see that
# script's own header for why it must stay exactly unchanged for every
# consumer); Cases 12-17 exercise source-execution mode and the regression
# it must never introduce (a vacuous or spuriously-failing check once
# .claude/settings.json stops referencing the vendored tree at all).
#
# Same shape and spirit as every sibling in this directory: deliberately at
# the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — tooling/check-hooks-wired.cjs itself IS vendored (it asserts a
# fact any consumer's own .claude/settings.json <-> .claude/tooling/hooks/
# seam shares, not a fact specific to this repository — see that script's
# own header), but this oracle of it is not: nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Usage: sh tests/check-hooks-wired.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-3 - check-hooks-wired.cjs proves every hook path exists and every hook file is reachable
# ---------------------------------------------------------------------------
# Execution-evidence marker: records that this file started running, before
# anything else — see tests/lib/mark-ran.sh for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/check-hooks-wired.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: guard script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-hooks-wired-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# assert_output <label> <pattern> <actual-output>
# Plain literal grep -F by default; prefix the pattern "RE:" for grep -E.
assert_output() {
  O_LABEL="$1"
  O_PATTERN="$2"
  O_ACTUAL="$3"

  case "$O_PATTERN" in
    RE:*)
      O_PAT="${O_PATTERN#RE:}"
      if ! printf '%s\n' "$O_ACTUAL" | grep -qE "$O_PAT"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$O_LABEL]: expected to match [$O_PAT], got:
$(printf '%s\n' "$O_ACTUAL" | sed 's/^/    | /')"
      fi
      ;;
    *)
      if ! printf '%s\n' "$O_ACTUAL" | grep -qF "$O_PATTERN"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$O_LABEL]: expected to contain [$O_PATTERN], got:
$(printf '%s\n' "$O_ACTUAL" | sed 's/^/    | /')"
      fi
      ;;
  esac
}

# run_case <name> <settings-json-file> <hooks-dir> <expected-rc> <pattern...>
# Invokes the real tool against a fixture already built by the caller
# (settings-json-file and hooks-dir are absolute paths the case itself
# prepared), asserts the exit code, then asserts every remaining argument as
# an output-containment pattern (assert_output, one call per pattern).
run_case() {
  R_NAME="$1"
  R_SETTINGS="$2"
  R_HOOKS_DIR="$3"
  R_EXPECT_RC="$4"
  shift 4

  R_RC=0
  R_OUT="$(node "$SCRIPT" --settings "$R_SETTINGS" --hooks-dir "$R_HOOKS_DIR" 2>&1)" || R_RC=$?

  assert_eq "$R_NAME: exit code" "$R_EXPECT_RC" "$R_RC"

  for R_PATTERN in "$@"; do
    assert_output "$R_NAME: output" "$R_PATTERN" "$R_OUT"
  done
}

# run_case_src <name> <settings-json-file> <hooks-dir> <source-hooks-dir>
#              <expected-rc> <pattern...>
# Same as run_case above, but also passes --source-hooks-dir — for the
# source-execution-mode cases (#392) below, which need both anchors' own
# fixture directories addressable at once.
run_case_src() {
  RS_NAME="$1"
  RS_SETTINGS="$2"
  RS_HOOKS_DIR="$3"
  RS_SRC_HOOKS_DIR="$4"
  RS_EXPECT_RC="$5"
  shift 5

  RS_RC=0
  RS_OUT="$(node "$SCRIPT" --settings "$RS_SETTINGS" --hooks-dir "$RS_HOOKS_DIR" --source-hooks-dir "$RS_SRC_HOOKS_DIR" 2>&1)" || RS_RC=$?

  assert_eq "$RS_NAME: exit code" "$RS_EXPECT_RC" "$RS_RC"

  for RS_PATTERN in "$@"; do
    assert_output "$RS_NAME: output" "$RS_PATTERN" "$RS_OUT"
  done
}

# =====================================================================
# Case 1 — a clean, fully-wired tree: two hooks referenced, both on disk,
# nothing orphaned. Passes with the right counts.
# =====================================================================
C1_DIR="$WORK_DIR/case1"
mkdir -p "$C1_DIR/hooks"
cat > "$C1_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/alpha.cjs\"" } ] },
      { "matcher": "Write|Edit", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/beta.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C1_DIR/hooks/alpha.cjs"
: > "$C1_DIR/hooks/beta.cjs"
run_case "clean-tree-passes" "$C1_DIR/settings.json" "$C1_DIR/hooks" 0 \
  "RE:^OK: 2 hook path\(s\) referenced" \
  "2 file(s) on disk each reachable"

# =====================================================================
# Case 2 — a hook referenced in settings.json but absent on disk: the
# Task's own named defect shape (a hook wired ahead of its own vendored
# payload). Reported missing_on_disk, hard failure.
# =====================================================================
C2_DIR="$WORK_DIR/case2"
mkdir -p "$C2_DIR/hooks"
cat > "$C2_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/ghost.cjs\"" } ] }
    ]
  }
}
EOF
run_case "referenced-but-missing-reported" "$C2_DIR/settings.json" "$C2_DIR/hooks" 1 \
  "FOUND: missing_on_disk	ghost.cjs"

# =====================================================================
# Case 3 — the symmetric case: a file sits on disk under
# .claude/tooling/hooks/ but nothing references it, directly or through a
# require() chain. Reported orphan_on_disk, same severity as case 2.
# =====================================================================
C3_DIR="$WORK_DIR/case3"
mkdir -p "$C3_DIR/hooks"
cat > "$C3_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/wired.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C3_DIR/hooks/wired.cjs"
: > "$C3_DIR/hooks/forgotten.cjs"
run_case "unreferenced-on-disk-reported-orphan" "$C3_DIR/settings.json" "$C3_DIR/hooks" 1 \
  "FOUND: orphan_on_disk	forgotten.cjs"

# =====================================================================
# Case 4 — a require()d helper module is NOT a false orphan: a directly
# wired hook require()s a sibling file that .claude/settings.json never
# names directly. The transitive edge must clear it.
# =====================================================================
C4_DIR="$WORK_DIR/case4"
mkdir -p "$C4_DIR/hooks"
cat > "$C4_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/main.cjs\"" } ] }
    ]
  }
}
EOF
printf '%s\n' "const helper = require('./helper.cjs');" > "$C4_DIR/hooks/main.cjs"
: > "$C4_DIR/hooks/helper.cjs"
run_case "required-helper-not-a-false-orphan" "$C4_DIR/settings.json" "$C4_DIR/hooks" 0 \
  "RE:^OK: 1 hook path\(s\) referenced"

# =====================================================================
# Case 5 — the same reachability holds across a multi-hop chain (A wires,
# A requires B, B requires C — C is never named directly by settings.json
# or by the directly-wired hook, only by an intermediate).
# =====================================================================
C5_DIR="$WORK_DIR/case5"
mkdir -p "$C5_DIR/hooks"
cat > "$C5_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/a.cjs\"" } ] }
    ]
  }
}
EOF
printf '%s\n' "const b = require('./b.cjs');" > "$C5_DIR/hooks/a.cjs"
printf '%s\n' "const c = require('./c.cjs');" > "$C5_DIR/hooks/b.cjs"
: > "$C5_DIR/hooks/c.cjs"
run_case "multi-hop-require-chain-clears" "$C5_DIR/settings.json" "$C5_DIR/hooks" 0 \
  "RE:^OK: 1 hook path\(s\) referenced"

# =====================================================================
# Case 6 — a non-.cjs file (e.g. a plain text file a "cat" command reads,
# the shape a text payload has) is checked the same way as any other
# referenced path: present on disk clears it, with no require() scan attempted
# against it, since it is never treated as a Node module.
# =====================================================================
C6_DIR="$WORK_DIR/case6"
mkdir -p "$C6_DIR/hooks"
cat > "$C6_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "SessionStart": [
      { "hooks": [ { "type": "command", "command": "cat \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/notes.txt\"" } ] }
    ]
  }
}
EOF
: > "$C6_DIR/hooks/notes.txt"
run_case "non-cjs-referenced-file-clears" "$C6_DIR/settings.json" "$C6_DIR/hooks" 0 \
  "RE:^OK: 1 hook path\(s\) referenced"

# =====================================================================
# Case 7 — the "command" walk is not hardcoded to hooks.PreToolUse: a
# reference sitting at an arbitrary, differently-shaped key (the same
# structural position .claude/settings.json's own top-level
# "subagentStatusLine" holds) is still found and checked.
# =====================================================================
C7_DIR="$WORK_DIR/case7"
mkdir -p "$C7_DIR/hooks"
cat > "$C7_DIR/settings.json" <<'EOF'
{
  "someWhollyDifferentTopLevelKey": {
    "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/status-line.cjs\""
  }
}
EOF
: > "$C7_DIR/hooks/status-line.cjs"
run_case "unmatcher-shaped-command-key-still-found" "$C7_DIR/settings.json" "$C7_DIR/hooks" 0 \
  "RE:^OK: 1 hook path\(s\) referenced"

# =====================================================================
# Case 8 — both directions can fire in the same run: a missing reference
# and an orphan are independent findings, both reported together.
# =====================================================================
C8_DIR="$WORK_DIR/case8"
mkdir -p "$C8_DIR/hooks"
cat > "$C8_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/ghost2.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C8_DIR/hooks/forgotten2.cjs"
run_case "missing-and-orphan-both-reported" "$C8_DIR/settings.json" "$C8_DIR/hooks" 1 \
  "FOUND: missing_on_disk	ghost2.cjs" \
  "FOUND: orphan_on_disk	forgotten2.cjs"

# =====================================================================
# Case 9 — the same hook path referenced more than once (two different
# matchers naming the same file, or a duplicate wiring mistake) is deduped,
# never double-counted or double-reported.
# =====================================================================
C9_DIR="$WORK_DIR/case9"
mkdir -p "$C9_DIR/hooks"
cat > "$C9_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/shared.cjs\"" } ] },
      { "matcher": "Write|Edit", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/shared.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C9_DIR/hooks/shared.cjs"
run_case "duplicate-reference-deduped" "$C9_DIR/settings.json" "$C9_DIR/hooks" 0 \
  "RE:^OK: 1 hook path\(s\) referenced"

# =====================================================================
# Case 10 — a malformed settings.json is a hard error (exit 2, distinct
# from the ordinary 0/1 pass/fail contract) — never silently skipped or
# treated as "zero hooks referenced".
# =====================================================================
C10_DIR="$WORK_DIR/case10"
mkdir -p "$C10_DIR/hooks"
printf '%s' '{ not valid json' > "$C10_DIR/settings.json"
run_case "malformed-settings-json-hard-error" "$C10_DIR/settings.json" "$C10_DIR/hooks" 2 \
  "is not valid JSON"

# =====================================================================
# Case 11 — a hooks directory that does not exist at all is also a hard
# error (exit 2) — never silently treated as "nothing on disk, zero
# findings".
# =====================================================================
C11_DIR="$WORK_DIR/case11"
mkdir -p "$C11_DIR"
cat > "$C11_DIR/settings.json" <<'EOF'
{ "hooks": {} }
EOF
run_case "missing-hooks-dir-hard-error" "$C11_DIR/settings.json" "$C11_DIR/does-not-exist" 2 \
  "hooks directory not found"

# =====================================================================
# Case 12 — source-execution mode (#392): every "command" string references
# the bare SOURCE anchor (tooling/hooks/, no .claude/ prefix — this
# repository's OWN .claude/settings.json shape after its hooks were
# repointed to run from source, AGENTS.md Part 2 §1). The SOURCE fixture
# dir is fully wired and clean; the VENDORED fixture dir sits there with an
# unreferenced file that would be a false orphan_on_disk if this tool ever
# ran the ordinary vendored-tree orphan check against it in this mode. It
# must not: a clean pass, checked against the SOURCE tree only.
# =====================================================================
C12_DIR="$WORK_DIR/case12"
mkdir -p "$C12_DIR/vendored-hooks" "$C12_DIR/source-hooks"
cat > "$C12_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/tooling/hooks/alpha.cjs\"" } ] },
      { "matcher": "Write|Edit", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/tooling/hooks/beta.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C12_DIR/source-hooks/alpha.cjs"
: > "$C12_DIR/source-hooks/beta.cjs"
: > "$C12_DIR/vendored-hooks/never-orphan-checked-here.cjs"
run_case_src "source-mode-clean-pass-vendored-tree-untouched" \
  "$C12_DIR/settings.json" "$C12_DIR/vendored-hooks" "$C12_DIR/source-hooks" 0 \
  "RE:^OK: 2 hook path\(s\) referenced" \
  "source tree" \
  "2 file(s) on disk each reachable"

# =====================================================================
# Case 13 — source-execution mode, missing_on_disk leg: a source-anchor
# reference absent from the source fixture dir is reported exactly like
# the ordinary vendored-anchor case (Case 2), just against the SOURCE tree.
# =====================================================================
C13_DIR="$WORK_DIR/case13"
mkdir -p "$C13_DIR/vendored-hooks" "$C13_DIR/source-hooks"
cat > "$C13_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/tooling/hooks/ghost-src.cjs\"" } ] }
    ]
  }
}
EOF
run_case_src "source-mode-missing-on-disk-reported" \
  "$C13_DIR/settings.json" "$C13_DIR/vendored-hooks" "$C13_DIR/source-hooks" 1 \
  "FOUND: missing_on_disk	ghost-src.cjs"

# =====================================================================
# Case 14 — source-execution mode, orphan_on_disk leg: a file sitting under
# the SOURCE fixture dir but never referenced is reported — the symmetric
# check runs against the SOURCE tree in this mode, not the vendored one.
# =====================================================================
C14_DIR="$WORK_DIR/case14"
mkdir -p "$C14_DIR/vendored-hooks" "$C14_DIR/source-hooks"
cat > "$C14_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/tooling/hooks/wired-src.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C14_DIR/source-hooks/wired-src.cjs"
: > "$C14_DIR/source-hooks/forgotten-src.cjs"
run_case_src "source-mode-orphan-on-disk-reported" \
  "$C14_DIR/settings.json" "$C14_DIR/vendored-hooks" "$C14_DIR/source-hooks" 1 \
  "FOUND: orphan_on_disk	forgotten-src.cjs"

# =====================================================================
# Case 15 — a LEFTOVER vendored-anchor reference alongside an active
# source-anchor one (a partial-migration mistake: one command string
# repointed to source, another forgotten) is still checked for existence
# against the vendored tree — never silently dropped just because
# source-execution mode is active.
# =====================================================================
C15_DIR="$WORK_DIR/case15"
mkdir -p "$C15_DIR/vendored-hooks" "$C15_DIR/source-hooks"
cat > "$C15_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/tooling/hooks/main-src.cjs\"" } ] },
      { "matcher": "Write|Edit", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/old.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C15_DIR/source-hooks/main-src.cjs"
run_case_src "source-mode-leftover-vendored-ref-missing-reported" \
  "$C15_DIR/settings.json" "$C15_DIR/vendored-hooks" "$C15_DIR/source-hooks" 1 \
  "FOUND: missing_on_disk	old.cjs"

# =====================================================================
# Case 16 — the same leftover vendored-anchor reference, but it DOES
# resolve on disk: a clean pass, AND the vendored tree's own OTHER,
# unreferenced file is still never orphan-checked in this mode (mirrors
# Case 12's own guarantee, this time with a real leftover reference present
# rather than none at all).
# =====================================================================
C16_DIR="$WORK_DIR/case16"
mkdir -p "$C16_DIR/vendored-hooks" "$C16_DIR/source-hooks"
cat > "$C16_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/tooling/hooks/main-src.cjs\"" } ] },
      { "matcher": "Write|Edit", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/still-here.cjs\"" } ] }
    ]
  }
}
EOF
: > "$C16_DIR/source-hooks/main-src.cjs"
: > "$C16_DIR/vendored-hooks/still-here.cjs"
: > "$C16_DIR/vendored-hooks/never-orphan-checked-here-either.cjs"
run_case_src "source-mode-leftover-vendored-ref-resolves-clean-pass" \
  "$C16_DIR/settings.json" "$C16_DIR/vendored-hooks" "$C16_DIR/source-hooks" 0

# =====================================================================
# Case 17 — regression lock for the exact defect #392 measured: with ZERO
# references of EITHER anchor at all (e.g. every hook command deleted from
# settings.json) and the vendored tree still full of real files, this must
# NEVER read as a vacuous pass ("nothing referenced, nothing to check") —
# it must still report every real vendored file orphan_on_disk, exactly as
# it always did before source-execution mode existed. Source-execution
# mode is never entered here (sourceRefs is empty), so this exercises the
# plain vendored-only branch, unchanged.
# =====================================================================
C17_DIR="$WORK_DIR/case17"
mkdir -p "$C17_DIR/hooks"
cat > "$C17_DIR/settings.json" <<'EOF'
{ "hooks": {} }
EOF
: > "$C17_DIR/hooks/orphaned-by-total-wiring-loss.cjs"
run_case "zero-refs-either-anchor-still-fails-never-vacuous" \
  "$C17_DIR/settings.json" "$C17_DIR/hooks" 1 \
  "FOUND: orphan_on_disk	orphaned-by-total-wiring-loss.cjs"

# =====================================================================
# Cases 18-20 (#744) — the GitLab fence hooks are wired by bootstrap.sh only when the project's
# committed .mcp.json names a determinable host. Fixtures: a hooks dir holding the REAL
# gitlab-host-discovery.cjs (the predicate the tool must reuse, not re-implement), two fence files
# that require it (as the real ones do), plus a scratch git repo as --project-dir.
# =====================================================================
fence_fixture() {
  FF_DIR="$1"
  mkdir -p "$FF_DIR/hooks" "$FF_DIR/project"
  cp "$REPO_ROOT/tooling/hooks/gitlab-host-discovery.cjs" "$FF_DIR/hooks/gitlab-host-discovery.cjs"
  printf "require('./gitlab-host-discovery.cjs');\n" > "$FF_DIR/hooks/gitlab-fence.cjs"
  printf "require('./gitlab-host-discovery.cjs');\n" > "$FF_DIR/hooks/gitlab-secrets-file-fence.cjs"
  : > "$FF_DIR/hooks/alpha.cjs"
  cat > "$FF_DIR/settings.json" <<'EOF'
{
  "hooks": {
    "PreToolUse": [
      { "matcher": "Bash", "hooks": [ { "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/alpha.cjs\"" } ] }
    ]
  }
}
EOF
  ( cd "$FF_DIR/project" && git -c init.defaultBranch=main init -q )
}

# run_case_proj <name> <fixture-dir> <expected-rc> <pattern...>
run_case_proj() {
  RP_NAME="$1"
  RP_DIR="$2"
  RP_EXPECT_RC="$3"
  shift 3

  RP_RC=0
  RP_OUT="$(node "$SCRIPT" --settings "$RP_DIR/settings.json" --hooks-dir "$RP_DIR/hooks" --project-dir "$RP_DIR/project" 2>&1)" || RP_RC=$?

  assert_eq "$RP_NAME: exit code" "$RP_EXPECT_RC" "$RP_RC"

  for RP_PATTERN in "$@"; do
    assert_output "$RP_NAME: output" "$RP_PATTERN" "$RP_OUT"
  done
}

# Case 18 — no committed .mcp.json: both fence hooks vendored and unwired is the EXPECTED state
# (bootstrap.sh does not arm them); the discovery helper they require is not an orphan either.
C18_DIR="$WORK_DIR/case18"
fence_fixture "$C18_DIR"
run_case_proj "no-mcp-json-unwired-fence-hooks-expected" "$C18_DIR" 0 \
  "RE:^OK: 1 hook path\(s\) referenced"

# Case 19 — a committed .mcp.json naming exactly one host arms the fence: the same unwired files are
# now a real defect (bootstrap should have wired them).
C19_DIR="$WORK_DIR/case19"
fence_fixture "$C19_DIR"
cat > "$C19_DIR/project/.mcp.json" <<'EOF'
{ "mcpServers": { "mcp-gitlab-coder": { "command": "node", "env": { "MCP_GITLAB_HOST": "https://gitlab.example.test" } } } }
EOF
( cd "$C19_DIR/project" && git add .mcp.json && git -c user.name=t -c user.email=t@t.invalid commit -q -m mcp )
run_case_proj "host-naming-mcp-json-unwired-fence-hooks-fail" "$C19_DIR" 1 \
  "FOUND: orphan_on_disk	gitlab-fence.cjs" \
  "FOUND: orphan_on_disk	gitlab-secrets-file-fence.cjs"

# Case 20 — the exemption is exactly the two fence files: with no .mcp.json, any other unwired file
# is still an orphan.
C20_DIR="$WORK_DIR/case20"
fence_fixture "$C20_DIR"
: > "$C20_DIR/hooks/stray.cjs"
run_case_proj "no-mcp-json-other-orphan-still-fails" "$C20_DIR" 1 \
  "FOUND: orphan_on_disk	stray.cjs"

# =====================================================================
# Summary
# =====================================================================
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all check-hooks-wired.cjs table-driven cases passed (clean-tree + missing-reference + orphan + required-helper + multi-hop + non-cjs + unmatcher-shaped-key + both-directions + dedup + malformed-json + missing-hooks-dir + source-mode clean-pass/missing/orphan + source-mode leftover-vendored-ref missing/resolves + zero-refs-either-anchor never vacuous + gitlab fence hooks unwired without/with a host-naming .mcp.json)"
  exit 0
fi

echo "FAILED: $FAIL_COUNT case(s):" >&2
printf '%s\n' "$FAILURES" >&2
exit 1

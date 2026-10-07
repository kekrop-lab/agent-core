#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the "restart the session" notice of the sync path (Task #706):
# tooling/apply.sh prints a notice between RESTART_NOTICE_*_MARKER lines when
# the sync commit changed the vendored MCP server, the vendored hooks or
# .claude/settings.json — files a running Claude Code session never re-reads —
# and prints nothing at all otherwise; tooling/sync-instructions.sh scrapes
# that block into the bump-MR description.
#
# Runs the REAL tooling/apply.sh against scratch git repositories under
# mktemp -d (never this working tree). Only bootstrap.sh is stubbed: apply.sh's
# --source points at a scratch directory whose bootstrap.sh just copies a
# fixture tree into the target, so what the vendoring "changes" is fully
# controlled and no network or real tag is needed. The scrape/composition half
# extracts the REAL scrape_restart_block()/append_restart_section() out of
# tooling/sync-instructions.sh by text range and sources them (same technique
# as tests/sync-instructions-layers.test.sh) and feeds them apply.sh's real
# output.
#
# Lives at the repository root, outside every vendored layer: never vendored,
# never in .claude/instructions.yml. Needs bash, git, grep, awk, sed.
# CI job: restart-notice-test (.gitlab-ci.yml).
#
# Usage: bash tests/sync-restart-notice.test.sh
# Exit: 0 and one OK line; otherwise a FAIL block per failed case, non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REG-15 — the sync prints a restart notice when the MCP server files changed
#   TLS-1 - apply.sh prints the restart notice between its markers
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APPLY="$REPO_ROOT/tooling/apply.sh"
SYNC="$REPO_ROOT/tooling/sync-instructions.sh"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

BEGIN="=== agent-core restart notice ==="
END="=== end agent-core restart notice ==="

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_contains() { case "$3" in *"$2"*) ;; *) fail "$1" "expected to contain: $2 -- got: $3" ;; esac; }
assert_absent() { case "$3" in *"$2"*) fail "$1" "expected NOT to contain: $2 -- got: $3" ;; esac; }

# The stub "agent-core clone": apply.sh only needs a bootstrap.sh in --source.
SOURCE="$WORK_DIR/source"
mkdir -p "$SOURCE"
cat > "$SOURCE/bootstrap.sh" <<'STUB'
#!/usr/bin/env bash
# Test stub: vendor = copy the fixture tree named by FIXTURE_DIR into --target.
set -eu
target=""
while [ $# -gt 0 ]; do
  case "$1" in --target) target="$2"; shift 2 ;; *) shift 2 ;; esac
done
cp -R "$FIXTURE_DIR"/. "$target"/
# Like the real bootstrap.sh: an end-of-run warning is printed AND appended to the file apply.sh names.
if [ -n "${STUB_WARN:-}" ]; then
  printf "%s
" "$STUB_WARN"
  printf "%s
" "$STUB_WARN" >> "$AGENT_CORE_WARNINGS_FILE"
fi
# Failure injection: record the warnings-file path apply.sh handed over, then fail like a broken vendoring.
if [ -n "${STUB_FAIL:-}" ]; then
  printf "%s\n" "$AGENT_CORE_WARNINGS_FILE" > "$STUB_PATH_RECORD"
  exit 7
fi
STUB

# run_sync <case-name> <file>...  — each file is created (non-empty content) in
# a fixture tree, a fresh target repo gets synced by the real apply.sh, and its
# stdout lands in $OUT.
run_sync() {
  local name="$1"; shift
  local fixture="$WORK_DIR/$name-fixture" target="$WORK_DIR/$name-target" f
  mkdir -p "$fixture" "$target"
  for f in "$@"; do
    mkdir -p "$fixture/$(dirname "$f")"
    echo "synced $name" > "$fixture/$f"
  done
  git -C "$target" init -q
  echo base > "$target/README.md"
  git -C "$target" add -A
  GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    git -C "$target" commit -q -m base
  OUT="$(FIXTURE_DIR="$fixture" GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
    GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    bash "$APPLY" --target "$target" --tag v9.9.9 --layers core --source "$SOURCE" 2>&1)" \
    || fail "$name" "apply.sh exited non-zero: $OUT"
}

# 1. MCP tool module -> notice, lists exactly that file, not the markdown one.
run_sync tool .claude/tooling/mcp-gitlab/tools/x.cjs .claude/field-notes.md
assert_contains tool-begin "$BEGIN" "$OUT"
assert_contains tool-end "$END" "$OUT"
assert_contains tool-restart "RESTART THE CLAUDE CODE SESSION" "$OUT"
assert_contains tool-listed "- .claude/tooling/mcp-gitlab/tools/x.cjs" "$OUT"
assert_absent tool-md-not-listed "- .claude/field-notes.md" "$OUT"
TOOL_OUT="$OUT"

# 2. Hook -> notice.
run_sync hook .claude/tooling/hooks/some-guard.cjs
assert_contains hook-listed "- .claude/tooling/hooks/some-guard.cjs" "$OUT"

# 3. settings.json -> notice.
run_sync settings .claude/settings.json
assert_contains settings-listed "- .claude/settings.json" "$OUT"

# 3a. Output style (part of the system prompt, built once at session start) -> notice.
run_sync style .claude/output-styles/architect.md
assert_contains style-listed "- .claude/output-styles/architect.md" "$OUT"

# 3b. Root .mcp.json (server registration) -> notice; a look-alike -> silent.
run_sync mcpjson .mcp.json
assert_contains mcpjson-listed "- .mcp.json" "$OUT"
run_sync mcpjson-bak .mcp.json.bak sub/.mcp.json
assert_absent mcpjson-bak-begin "$BEGIN" "$OUT"

# 4. Markdown plus a tooling script outside server/hooks -> nothing at all.
run_sync md .claude/field-notes.md .claude/workflow.md .claude/tooling/apply.sh
assert_absent md-begin "$BEGIN" "$OUT"
assert_absent md-restart "RESTART" "$OUT"
assert_contains md-synced "Committed on chore/agent-core-v9.9.9" "$OUT"

# 5. A sibling path that merely shares a prefix is not a hook/settings file.
run_sync lookalike .claude/settings.json.bak .claude/tooling/hooks-notes.md
assert_absent lookalike-begin "$BEGIN" "$OUT"

# 5b. End-of-run warnings printed by bootstrap are repeated as apply.sh's own final output, after the
# restart notice and every other step; no warning means no block.
export STUB_WARN="WARNING: stub end-of-run warning"
run_sync warned .claude/settings.json
unset STUB_WARN
assert_contains warn-block "=== agent-core warnings" "$OUT"
TAIL_ALL="$(printf '%s
' "$OUT" | awk '/=== agent-core warnings/ { on = 1 } on')"
assert_contains warn-repeated "WARNING: stub end-of-run warning" "$TAIL_ALL"
AFTER_RESTART="$(printf '%s
' "$OUT" | awk -v e="$END" 'index($0, e) { on = 1; next } on')"
assert_contains warn-after-restart "=== agent-core warnings" "$AFTER_RESTART"
run_sync unwarned .claude/settings.json
assert_absent warn-none "=== agent-core warnings" "$OUT"

# 5c. A failing bootstrap: the exit code is preserved, the warnings collected so far are still shown, and
# the temp file apply.sh made for them does not outlive the run.
FAILTGT="$WORK_DIR/fail-target"; mkdir -p "$FAILTGT" "$WORK_DIR/fail-fixture"
git -C "$FAILTGT" init -q
echo base > "$FAILTGT/README.md"
git -C "$FAILTGT" add -A
GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
  git -C "$FAILTGT" commit -q -m base
FAIL_RC=0
FAIL_OUT="$(FIXTURE_DIR="$WORK_DIR/fail-fixture" STUB_FAIL=1 STUB_WARN="WARNING: stub warning before failure" \
  STUB_PATH_RECORD="$WORK_DIR/recorded-path" GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid \
  GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
  bash "$APPLY" --target "$FAILTGT" --tag v9.9.9 --layers core --source "$SOURCE" 2>&1)" || FAIL_RC=$?
[ "$FAIL_RC" -eq 7 ] || fail fail-rc "expected the stub bootstrap exit code 7 preserved, got $FAIL_RC"
FAIL_WARN_BLOCK="$(printf '%s\n' "$FAIL_OUT" | awk '/=== agent-core warnings/ { on = 1 } on')"
assert_contains fail-warnings "WARNING: stub warning before failure" "$FAIL_WARN_BLOCK"
RECORDED="$(cat "$WORK_DIR/recorded-path" 2>/dev/null || true)"
[ -n "$RECORDED" ] || fail fail-recorded "the stub never recorded the warnings-file path"
[ -z "$RECORDED" ] || [ ! -e "$RECORDED" ] || fail fail-leak "warnings temp file still exists after a failed run: $RECORDED"

# 6. sync-instructions.sh: the REAL scrape/composition carries the block into
# the MR description, and leaves it untouched when there is no block.
eval "$(sed -n '/^scrape_restart_block() {/,/^}/p;/^append_restart_section() {/,/^}/p' "$SYNC")"
RESTART_NOTICE_BEGIN_MARKER="$BEGIN"
RESTART_NOTICE_END_MARKER="$END"
BLOCK="$(scrape_restart_block "$TOOL_OUT")"
assert_contains scrape-file "- .claude/tooling/mcp-gitlab/tools/x.cjs" "$BLOCK"
assert_absent scrape-no-marker "$BEGIN" "$BLOCK"
DESC="$(append_restart_section "base description" "$BLOCK")"
assert_contains desc-heading "## Restart the Claude Code session after merging" "$DESC"
assert_contains desc-file "- .claude/tooling/mcp-gitlab/tools/x.cjs" "$DESC"
assert_contains desc-base "base description" "$DESC"
run_sync md2 .claude/field-notes.md
EMPTY_BLOCK="$(scrape_restart_block "$OUT")"
[ -z "$EMPTY_BLOCK" ] || fail scrape-empty "markdown-only apply output scraped a block: $EMPTY_BLOCK"
DESC2="$(append_restart_section "base description" "$EMPTY_BLOCK")"
[ "$DESC2" = "base description" ] || fail desc-unchanged "description changed without a block: $DESC2"

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT failure(s):$FAILURES" >&2
  exit 1
fi
echo "OK: sync restart notice -- server/hook/settings changes print and carry into the MR description; markdown-only syncs stay silent (6 case groups)"

#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/assemble-cores.cjs — see #713.
#
# Drives the REAL script end-to-end. Cases that mutate sources run against a scratch copy of
# scripts/agent-heads + core/skills (via --repo-root), never the real tree; the first case runs
# --check over the real tree, which is the same check the assemble-cores CI job runs.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-CORE-3 (cases 2, 3, 6, 7: --check names every stale output and writes nothing)
# Usage: sh tests/assemble-cores.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise every failed case is listed, exit non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/assemble-cores.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: assembler not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/assemble-cores-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
  - $1"
}

# new_fixture <name>: a fresh scratch tree holding the real heads and role texts.
new_fixture() {
  FX="$WORK_DIR/$1"
  mkdir -p "$FX/scripts" "$FX/core"
  cp -R "$REPO_ROOT/scripts/agent-heads" "$FX/scripts/agent-heads"
  cp -R "$REPO_ROOT/core/skills" "$FX/core/skills"
}

# run_asm <root> [args...]: sets RC and OUT (stdout+stderr).
run_asm() {
  RA_ROOT="$1"; shift
  set +e
  OUT="$(node "$SCRIPT" --repo-root "$RA_ROOT" "$@" 2>&1)"
  RC=$?
  set -e
}

# 1. The real tree is assembled (what CI enforces).
set +e
REAL_OUT="$(node "$SCRIPT" --check 2>&1)"; REAL_RC=$?
set -e
[ "$REAL_RC" -eq 0 ] || fail "real tree: --check expected 0, got $REAL_RC: $REAL_OUT"

# 2. --check on a never-assembled tree reports every output missing.
new_fixture fresh
run_asm "$FX" --check
[ "$RC" -eq 1 ] || fail "fresh: --check expected 1, got $RC"
case "$OUT" in *"core/agents/coder.md (missing)"*"core/output-styles/architect.md (missing)"*) ;; *) fail "fresh: missing outputs not named: $OUT" ;; esac
# A check run writes nothing (VEN-CORE-3): the outputs it named as missing are still absent.
[ ! -e "$FX/core/agents/coder.md" ] || fail "fresh: --check must not write an output"

# 3. write, then check is clean and a second write changes nothing.
run_asm "$FX"
[ "$RC" -eq 0 ] || fail "write: expected 0, got $RC: $OUT"
run_asm "$FX" --check
[ "$RC" -eq 0 ] || fail "write then check: expected 0, got $RC: $OUT"

# 4. The assembled coder file carries the role text and no leftover marker or frontmatter of the source.
CODER="$FX/core/agents/coder.md"
grep -q '^# Role: Coder' "$CODER" || fail "assembled coder.md lacks the role text"
grep -q 'ASSEMBLE:ROLE_CORE' "$CODER" && fail "assembled coder.md still carries the marker"
[ "$(grep -c '^name: ' "$CODER")" -eq 1 ] || fail "assembled coder.md should carry exactly one frontmatter name line"
grep -q '^# Role: Architect' "$FX/core/output-styles/architect.md" || fail "architect output style lacks the Architect text"
ARCH="$FX/core/output-styles/architect.md"
[ "$(sed -n 1p "$ARCH")" = "---" ] || fail "architect output style must open with its frontmatter"
grep -q "^name: architect$" "$ARCH" || fail "architect output style lacks name: architect"
grep -q "^keep-coding-instructions: true$" "$ARCH" || fail "architect output style must keep the default coding prompt"

# 5. No assembled start text tells the role to read a SKILL.md or AGENTS.md file.
for f in "$FX"/core/agents/*.md "$FX/core/output-styles/architect.md"; do
  if grep -E -q 'read `\.claude/skills/[a-z-]+/SKILL\.md`|read `\.claude/AGENTS\.md`|, `\.claude/AGENTS\.md`,' "$f"; then
    fail "$(basename "$f"): still carries a SKILL.md/AGENTS.md read step"
  fi
done

# 6. A source edit without reassembly is caught (the whole point of the CI job).
printf '\nA freshly added rule.\n' >> "$FX/core/skills/coder/SKILL.md"
run_asm "$FX" --check
[ "$RC" -eq 1 ] || fail "stale skill: expected 1, got $RC"
case "$OUT" in *"core/agents/coder.md"*) ;; *) fail "stale skill: coder.md not named: $OUT" ;; esac
case "$OUT" in *"core/agents/qa.md"*) fail "stale skill: unrelated qa.md wrongly named" ;; esac
run_asm "$FX"
grep -q 'A freshly added rule.' "$CODER" || fail "reassembly did not pick the new rule up"

# 7. A hand edit of an assembled output is caught.
printf 'hand edit\n' >> "$FX/core/agents/devops.md"
run_asm "$FX" --check
[ "$RC" -eq 1 ] || fail "hand edit: expected 1, got $RC"
case "$OUT" in *"core/agents/devops.md"*) ;; *) fail "hand edit: devops.md not named: $OUT" ;; esac
run_asm "$FX"

# 8. CRLF checkout (core.autocrlf) of outputs does not make --check fail.
sed 's/$/\r/' "$FX/core/agents/qa.md" > "$FX/qa.crlf" && mv "$FX/qa.crlf" "$FX/core/agents/qa.md"
run_asm "$FX" --check
[ "$RC" -eq 0 ] || fail "crlf output: expected 0, got $RC: $OUT"

# 9. A head without the marker fails loudly (exit 2), never emits a core-less file.
grep -v 'ASSEMBLE:ROLE_CORE' "$FX/scripts/agent-heads/runner.md" > "$FX/runner.head" && mv "$FX/runner.head" "$FX/scripts/agent-heads/runner.md"
run_asm "$FX" --check
[ "$RC" -eq 2 ] || fail "no marker: expected 2, got $RC: $OUT"
case "$OUT" in *"ASSEMBLE:ROLE_CORE"*) ;; *) fail "no marker: message does not name the marker: $OUT" ;; esac

# 10. A role text with no frontmatter fails loudly.
new_fixture nofm
printf '# Role: Coder\nbody\n' > "$FX/core/skills/coder/SKILL.md"
run_asm "$FX"
[ "$RC" -eq 2 ] || fail "no frontmatter: expected 2, got $RC: $OUT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAIL: $FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: assemble-cores oracle passed"

#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Table-driven oracle for the opt-in `stack/modules` layer (agent-core Task #729) and for the
# module-lifecycle state check at the very end of bootstrap.sh (warn_modules_layer_state).
#
#   Part A — the warning's decision table. The REAL function text is extracted from bootstrap.sh
#     (anchor/range extraction, the technique tests/bootstrap-mcp-json.test.sh uses — never a
#     hand-copied lookalike) and run against hand-built target directories: loud, naming the exact
#     --layers, for every shape of "the project shows signs of modules" (an old-default override file,
#     the same file with its section 0 only inside an HTML comment, a filled module map); silent when
#     the project declared no modules (an active section 0, or "noModules": true), when the map still
#     holds only placeholders, and when the layer is selected; and the dangling `@module-lifecycle.md`
#     import in both layer states. Also asserts the call is there once, after the wiring of .mcp.json.
#   Part B — three REAL `bootstrap.sh --tag HEAD --source <repo>` runs against scratch targets (a real
#     run is slow, so only the end-to-end claims are made this way): a fresh consumer WITHOUT the layer
#     receives no module-lifecycle file, no override file and no module text in its AGENTS.md; a planted
#     old-default override then makes the real run end with the warning; a fresh consumer WITH the layer
#     gets the role files, the index and the override template vendored, the override seeded once and
#     left alone by a re-sync.
#   Part C — the layer's own shape: every file index.md routes to exists, every role file names the
#     override seam, the AGENTS.md template carries no module text, the old files are gone.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the
# tests-core CI job. Needs bash, git and node on PATH; no network.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-MOD-4 (Part B: the override file is seeded once, only with the layer selected)
#   VEN-MOD-6 (Part A: the dangling @module-lifecycle.md import warning)
#   VEN-MOD-7 (Part A: the signs-of-modules warning and its silencing conditions)
#   VEN-MOD-13, VEN-MOD-14, VEN-MOD-15, VEN-MOD-16, VEN-MOD-17 (Part C: architect.md carries section 6
#     with its five rules and keeps sections 0 to 5)
# Usage: bash tests/bootstrap-modules-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"
LAYER_DIR="$REPO_ROOT/stack/modules"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -d "$LAYER_DIR" ] || { echo "ERROR: stack/modules not found at $LAYER_DIR" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-modules-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output unexpectedly has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }
exists() { [ -e "$1" ] && echo yes || echo no; }

WARN_HEAD="module rules are NOT active"
DANGLING="still imports @module-lifecycle.md"

# ---- Part A: the warning's decision table --------------------------------------
FUNC_TEXT="$(awk '/^warn_modules_layer_state\(\) \{$/ { on = 1 } on { print } on && /^\}$/ { exit }' "$BOOTSTRAP_SH")"
[ -n "$FUNC_TEXT" ] || { echo "ERROR: warn_modules_layer_state() not found in bootstrap.sh" >&2; exit 1; }
eval "$FUNC_TEXT"

assert_eq "A0 the check is called exactly once" "1" "$(grep -c '^warn_modules_layer_state$' "$BOOTSTRAP_SH")"
# Position, not "last": other end-of-run notices may sit between wire_mcp_json and this call.
# line_of <pattern>: the number of the line of bootstrap.sh it matches. A line it cannot find is a named failure.
line_of() {
  local found
  found="$(grep -n "$1" "$BOOTSTRAP_SH" | cut -d: -f1)" || true
  [ -n "$found" ] || { echo "ERROR: A0: no line of bootstrap.sh matches $1" >&2; return 1; }
  printf '%s\n' "$found"
}
CALL_LINE="$(line_of '^warn_modules_layer_state$')"
WIRE_LINE="$(line_of '^journaled \.mcp\.json wire_mcp_json$')"
assert_eq "A0 the call comes after wire_mcp_json" "yes" "$([ "$CALL_LINE" -gt "$WIRE_LINE" ] && echo yes || echo no)"

# scenario <name>: a scratch target with a minimal .claude/ tree; sets TARGET.
scenario() {
  TARGET="$WORK_DIR/$1"
  mkdir -p "$TARGET/.claude/skills/architect"
  printf '# AGENTS\n' > "$TARGET/.claude/AGENTS.md"
  printf '## Document set of record\n\n* `<x>`\n' > "$TARGET/.claude/skills/architect/project_patterns.md"
  printf '{\n  "noModules": false\n}\n' > "$TARGET/.claude/mcp-gitlab-config.json"
}
# check <layers>: runs the real function, sets OUT (stderr+stdout).
LAYERS="core,tooling"
TAG="vTEST"
check() { LAYERS="$1"; OUT="$(warn_modules_layer_state 2>&1)"; }

# The shape the previous release seeded by default: "has modules, no deviations", the real section 0
# only inside an HTML comment.
old_default_override() {
  cat > "$TARGET/.claude/module-lifecycle_overrides.md" <<'EOF'
# Module Lifecycle Overrides

## No project-specific deviations

This project has modules and follows the vendored model as written.

<!--
## 0. Applicability — override

**Not applicable — this project has no modules** (`<reason>`): §1-§5 are inert here.
-->
EOF
}

scenario fresh
check "core,tooling"
assert_eq "A1 a fresh project with nothing says nothing" "" "$OUT"

scenario old
old_default_override
check "core,tooling"
assert_has "A2 old-default override warns" "$OUT" "$WARN_HEAD"
assert_has "A2 names the exact layers" "$OUT" "--layers core,tooling,stack/modules"
assert_has "A2 names the tag" "$OUT" "vTEST"
assert_has "A2 names the sign" "$OUT" "module-lifecycle_overrides.md exists"
assert_has "A2 names the way out" "$OUT" '"noModules": true'
check "core,tooling,stack/java"
assert_has "A2b keeps every selected layer in the printed command" "$OUT" "--layers core,tooling,stack/java,stack/modules"
check "core,tooling,stack/modules"
assert_eq "A2c silent once the layer is selected" "" "$OUT"

scenario active0
cat > "$TARGET/.claude/module-lifecycle_overrides.md" <<'EOF'
# Module Lifecycle Overrides

## 0. Applicability — override

**Not applicable — this project has no modules** (a single deployable): every other rule is inert here.
EOF
check "core,tooling"
assert_eq "A3 an active section 0 silences" "" "$OUT"

scenario active0amend
cat > "$TARGET/.claude/module-lifecycle_overrides.md" <<'EOF'
# Module Lifecycle Overrides

## 0. (amend) Applicability — override

Replaces **Not applicable**: this project has no modules (a single deployable).
EOF
check "core,tooling"
assert_eq "A3b an active `## 0. (amend)` section silences like a plain section 0" "" "$OUT"

scenario nomod
old_default_override
printf '{\n  "noModules": true\n}\n' > "$TARGET/.claude/mcp-gitlab-config.json"
check "core,tooling"
assert_eq "A4 \"noModules\": true silences the signs" "" "$OUT"

scenario map
printf '\n## Module map\n\n* server — the HTTP service; Active\n' >> "$TARGET/.claude/skills/architect/project_patterns.md"
check "core,tooling"
assert_has "A5 a filled module map warns" "$OUT" "$WARN_HEAD"
assert_has "A5 names the sign" "$OUT" 'carries a filled "Module map"'

scenario placeholders
printf '\n## Module map\n\n* `<module>` — `<what it is responsible for>`\n\n## Next\n\n* real bullet, no placeholder\n' >> "$TARGET/.claude/skills/architect/project_patterns.md"
check "core,tooling"
assert_eq "A6 a placeholder-only map (and a filled bullet in a LATER section) stays silent" "" "$OUT"

scenario dangling
printf '@module-lifecycle.md\n' >> "$TARGET/.claude/AGENTS.md"
check "core,tooling"
assert_has "A7 a dangling import warns" "$OUT" "$DANGLING"
assert_lacks "A7 but not the no-layer warning without a sign" "$OUT" "$WARN_HEAD"
check "core,tooling,stack/modules"
assert_has "A7b a dangling import warns with the layer selected too" "$OUT" "$DANGLING"
printf '# vendored\n' > "$TARGET/.claude/module-lifecycle.md"
check "core,tooling"
assert_eq "A7c an import that still resolves is not dangling" "" "$OUT"

# ---- Part B: three real bootstrap runs ------------------------------------------
new_target() {
  T="$WORK_DIR/$1"
  mkdir -p "$T"
  ( cd "$T" && git -c init.defaultBranch=main init -q )
}
run() { # <target> <layers>: sets OUT and RC
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$1" --layers "$2" --tag HEAD --source "$REPO_ROOT" 2>&1)" || RC=$?
  [ "$RC" -eq 0 ] || fail "bootstrap exit ($1 / $2)" "rc=$RC: $(printf '%s' "$OUT" | tail -n 15)"
}

new_target nolayer
run "$T" "core,tooling"
assert_eq "B1 no vendored module-lifecycle.md" "no" "$(exists "$T/.claude/module-lifecycle.md")"
assert_eq "B1 no layer directory" "no" "$(exists "$T/.claude/stack/modules")"
assert_eq "B1 no override file seeded" "no" "$(exists "$T/.claude/module-lifecycle_overrides.md")"
assert_eq "B1 no module-lifecycle text in the seeded AGENTS.md" "0" "$(grep -c "module-lifecycle" "$T/.claude/AGENTS.md" || true)"
assert_lacks "B1 a fresh project gets no module warning" "$OUT" "$WARN_HEAD"

# A planted old-default override: the real run must END with the loud warning.
TARGET="$T"
old_default_override
run "$T" "core,tooling"
assert_has "B2 the real run warns" "$OUT" "$WARN_HEAD"
assert_has "B2 the real run names the exact layers" "$OUT" "--layers core,tooling,stack/modules"
# Position, not "last": the warning comes after wire_mcp_json's own output (its ".mcp.json:" lines).
POS="$(printf '%s\n' "$OUT" | awk -v h="$WARN_HEAD" 'index($0, ".mcp.json:") { m = NR } index($0, h) { w = NR } END { print (m > 0 && w > m) ? "yes" : "no" }')"
assert_eq "B2 the warning follows the wiring output" "yes" "$POS"

new_target withlayer
run "$T" "core,tooling,stack/modules"
for f in index.md coder.md review-closure.md architect.md freeze.md README.md templates/module-lifecycle_overrides.md; do
  assert_eq "B3 vendored .claude/stack/modules/$f" "yes" "$(exists "$T/.claude/stack/modules/$f")"
  assert_eq "B3 manifest lists $f" "1" "$(grep -c "\.claude/stack/modules/$f\$" "$T/.claude/instructions.yml" || true)"
done
assert_eq "B3 manifest records the layer" "1" "$(grep -c '^# layers: .*stack/modules' "$T/.claude/instructions.yml" || true)"
assert_eq "B3 override file seeded" "yes" "$(exists "$T/.claude/module-lifecycle_overrides.md")"
assert_has "B3 seeded override is the no-deviations shape" "$(cat "$T/.claude/module-lifecycle_overrides.md")" "No project-specific deviations"
assert_eq "B3 the seeded override carries no VENDORED header" "0" "$(grep -c "VENDORED from agent-core" "$T/.claude/module-lifecycle_overrides.md" || true)"
assert_eq "B3 no vendored module-lifecycle.md" "no" "$(exists "$T/.claude/module-lifecycle.md")"
assert_lacks "B3 no module warning" "$OUT" "$WARN_HEAD"
printf '\n## 3. Freezing a Module — override\n\nExtra criterion.\n' >> "$T/.claude/module-lifecycle_overrides.md"
run "$T" "core,tooling,stack/modules"
assert_has "B4 a re-sync leaves the override alone" "$OUT" "module-lifecycle_overrides.md already exists"
assert_eq "B4 the override edit survived" "1" "$(grep -c "Extra criterion" "$T/.claude/module-lifecycle_overrides.md")"
assert_lacks "B4 no module warning with the layer selected" "$OUT" "$WARN_HEAD"

# ---- Part C: the layer's own shape -------------------------------------------
INDEX_FILES="$(awk -F'|' 'NF > 3 { gsub(/^[ \t]+|[ \t]+$/, "", $3); if ($3 != "file" && $3 !~ /^-+$/) print $3 }' "$LAYER_DIR/index.md" | sort -u)"
[ -n "$INDEX_FILES" ] || fail "C1 index rows" "index.md routes to no file"
for f in $INDEX_FILES; do
  assert_eq "C1 index.md routes to an existing file: $f" "yes" "$(exists "$LAYER_DIR/$f")"
done
for role in coder reviewer qa architect; do
  assert_eq "C2 index.md names role $role" "yes" "$(grep -q "^| $role |" "$LAYER_DIR/index.md" && echo yes || echo no)"
done
for f in coder.md review-closure.md architect.md freeze.md; do
  assert_has "C3 $f points at the override file" "$(cat "$LAYER_DIR/$f")" ".claude/module-lifecycle_overrides.md"
done
assert_eq "C4 universal AGENTS.md template carries no module-lifecycle text" "0" "$(grep -ci "module-lifecycle\|module lifecycle" "$REPO_ROOT/core/templates/AGENTS.md" || true)"
assert_eq "C5 old model file is gone" "no" "$(exists "$REPO_ROOT/core/module-lifecycle.md")"
assert_eq "C5 old overrides template is gone" "no" "$(exists "$REPO_ROOT/core/templates/module-lifecycle_overrides.md")"
ARCH="$(cat "$LAYER_DIR/architect.md")"
assert_eq "C6 architect.md section 6 carries five rules" "5" "$(grep -c '^\* §6 ' "$LAYER_DIR/architect.md")"
assert_has "C6 section 6 applies before status::ready of a module-creating Task and of a new-concern Task" "$ARCH" 'Before `status::ready` of the Task that creates a module, and of a Task that brings into an existing module'
assert_has "C6 section 6 names source module and package or own" "$ARCH" "name the module and package it takes the concern from, or record that the module owns it"
assert_has "C6 section 6 names the design of record" "$ARCH" 'project_params.md#document-set-of-record'
assert_has "C6 section 6 builds a missing record with the user" "$ARCH" "build it with the user at the first Task this section applies to"
assert_has "C6 section 6 makes a private implementation the user decision" "$ARCH" "only implementation is private to another module is a design decision for the user"
assert_has "C6 section 6 adds a row per new concern" "$ARCH" "adds a row to the record"
for n in 0 1 2 3 4 5; do
  assert_eq "C6 architect.md keeps section $n" "yes" "$(grep -q "^\* §$n " "$LAYER_DIR/architect.md" && echo yes || echo no)"
done

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: the stack/modules layer vendors per role, seeds its override once and never overwrites it, and bootstrap.sh warns loudly (naming the exact --layers) on signs of modules without the layer — an old-default override, a commented-out section 0, a filled module map — while staying silent for an active section 0, noModules:true, a placeholder-only map and a selected layer, and flags a dangling @module-lifecycle.md import"
  exit 0
fi
printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1

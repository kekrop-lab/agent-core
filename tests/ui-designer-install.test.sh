#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# Oracle for the install of the Designer role by the real bootstrap: ONE `bootstrap.sh --tag HEAD --source
# <scratch copy of the working tree>` run with the layer `stack/ui` against a scratch consumer, then the
# installed hook run in the consumer's own layout. The fast cases (manifest, tool set, banner, kind, index
# rows, and the absence of the role without the layer) are in tests/ui-designer-layer.test.sh and
# tests/ui-designer-hook.test.sh; a real run is slow, so this file makes it once.
#
#   A  the role's skill, agent definition and patterns template land where a core role's do, the hook and the
#      manifest stay with the layer, all five listed in the drift manifest, the seeded project_patterns.md has
#      its preamble stripped and its placeholders left
#   B  the hook is wired in the installed agent's frontmatter and nowhere else (not in settings.json)
#   C  the role set and the kinds the consumer sees: the Designer and kind `design`
#   D  the installed hook, in the consumer's layout, allows a design path and refuses a component logic path
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/coreutils.list
# (the bootstrap writes GNU sha256sum manifests). Needs bash, git and node on PATH; no network.
#
# Usage: bash tests/ui-designer-install.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/ui/designer.md):
#   UI-DSG-2 — a project that selects the layer gets the Designer's skill, agent definition and patterns template
#              where a core role's are installed
#   UI-DSG-24 — the reviewer row and its paragraph are installed with the layer
#   UI-DSG-6 — the installed hook allows a write inside the design directory
#   UI-DSG-7 — and refuses a component logic path
#   UI-DSG-8 — the hook is wired in the Designer agent definition alone, never in settings.json
#   UI-DSG-10 — the consumer accepts the kind `design` while the layer is selected
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
BOOTSTRAP_SH="$REPO_ROOT/bootstrap.sh"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-designer-install-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
exists() { [ -e "$1" ] && echo yes || echo no; }

# The scratch source: the working-tree copy of core/, tooling/ and stack/ui, committed.
SRC="$WORK_DIR/src"
mkdir -p "$SRC/stack"
cp -R "$REPO_ROOT/core" "$SRC/core"
cp -R "$REPO_ROOT/tooling" "$SRC/tooling"
cp -R "$REPO_ROOT/stack/ui" "$SRC/stack/ui"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid \
  GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "fixture source"

T="$WORK_DIR/consumer"
mkdir -p "$T"
( cd "$T" && git -c init.defaultBranch=main init -q )
RC=0
OUT="$(bash "$BOOTSTRAP_SH" --target "$T" --layers core,tooling,stack/ui --tag HEAD --source "$SRC" 2>&1)" || RC=$?
# Nothing below means anything after a failed install: stop here with the tail of its output.
if [ "$RC" -ne 0 ]; then
  printf '%s\n' "$OUT" | tail -n 30
  echo "FAIL: ui-designer-install.test.sh (bootstrap exit $RC)"
  exit 1
fi

# ---- A: the files ----------------------------------------------------------------------------
assert_eq "A1 UI-DSG-2 skill" "yes" "$(exists "$T/.claude/skills/designer/SKILL.md")"
assert_eq "A1 UI-DSG-2 agent definition" "yes" "$(exists "$T/.claude/agents/designer.md")"
assert_eq "A1 UI-DSG-2 patterns template" "yes" "$(exists "$T/.claude/templates/project_patterns/designer.md")"
assert_eq "A1 the hook stays at its layer path" "yes" "$(exists "$T/.claude/stack/ui/hooks/designer-write-boundary.cjs")"
assert_eq "A1 the manifest is vendored with the layer" "yes" "$(exists "$T/.claude/stack/ui/layer.json")"
assert_eq "A1 the role files are not also copied under the layer" "no" "$(exists "$T/.claude/stack/ui/roles")"
for f in .claude/skills/designer/SKILL.md .claude/agents/designer.md .claude/templates/project_patterns/designer.md \
         .claude/stack/ui/hooks/designer-write-boundary.cjs .claude/stack/ui/layer.json; do
  assert_eq "A2 the drift manifest lists $f once" "1" "$(grep -c "  $f\$" "$T/.claude/instructions.yml" || true)"
done
assert_eq "A2 UI-DSG-24 the reviewer row for a kind::design merge request is installed with the layer" "1" \
  "$(grep -c '^| reviewer | design.md | on-demand: when reviewing the merge request of a `kind::design` Task' "$T/.claude/stack/ui/index.md" || true)"
assert_eq "A2 UI-DSG-24 and the paragraph it routes to" "1" "$(grep -c 'id: review-diff' "$T/.claude/stack/ui/design.md" || true)"
assert_eq "A2 UI-DSG-24..28 and the installed section holds the whole checklist" "9" "$(grep -c '^[0-9]\. \*\*' "$T/.claude/stack/ui/design.md" || true)"
SEEDED="$T/.claude/skills/designer/project_patterns.md"
assert_eq "A3 project_patterns.md is seeded" "yes" "$(exists "$SEEDED")"
assert_eq "A3 its template preamble is stripped" "0" "$(grep -c 'Fill-in template' "$SEEDED" || true)"
[ "$(grep -c '<' "$SEEDED" || true)" -gt 0 ] || fail "A3 the placeholders are left to fill" "no <...> in the seeded file"

# ---- B: the wiring -----------------------------------------------------------------------------
WIRED="$(node -e '
  const { frontmatterPreToolUse } = require(process.argv[1] + "/tooling/layer-roles.cjs");
  const items = frontmatterPreToolUse(require("fs").readFileSync(process.argv[2], "utf8"));
  process.stdout.write(items.map((i) => i.matcher + " => " + i.commands.join("|")).join("\n"));
' "$REPO_ROOT" "$T/.claude/agents/designer.md")"
assert_eq "B1 UI-DSG-8 one frontmatter entry in the installed agent" \
  'Write|Edit|MultiEdit|NotebookEdit => node "$CLAUDE_PROJECT_DIR/.claude/stack/ui/hooks/designer-write-boundary.cjs"' "$WIRED"
assert_eq "B2 UI-DSG-8 settings.json does not name the hook" "0" "$(grep -c 'designer-write-boundary' "$T/.claude/settings.json" || true)"
assert_eq "B3 no other installed agent definition names the hook" "1" "$(grep -rl 'designer-write-boundary' "$T/.claude/agents" | wc -l | tr -d ' ')"

# ---- C: the role set and the kinds ------------------------------------------------------------------
ROLES="$(node "$T/.claude/tooling/layer-roles.cjs" roles --project "$T" --only layer)"
assert_eq "C1 UI-DSG-2 the consumer's layer roles (the layer also ships the Translator)" "designer translator" "$(printf '%s' "$ROLES" | tr '\n' ' ' | sed 's/ $//')"
KINDS="$(node -e '
  const lr = require(process.argv[1] + "/tooling/layer-roles.cjs");
  const policy = require(process.argv[1] + "/tooling/mcp-gitlab/policy.cjs");
  process.stdout.write(lr.kindsOfConsumer(process.argv[2], policy.KIND_VALUES).filter((k) => k.name === "design").map((k) => k.name + ":" + k.follows + ":" + k.route.join(">")).join(","));
' "$T/.claude" "$T")"
assert_eq "C2 UI-DSG-10 the consumer accepts kind design" "design:chore:designer>reviewer" "$KINDS"

# ---- D: the installed hook ----------------------------------------------------------------------------
HOOK="$T/.claude/stack/ui/hooks/designer-write-boundary.cjs"
# Run from the consumer root with CLAUDE_PROJECT_DIR empty, so the hook's project root is its cwd (no path
# translation between a POSIX shell and a native node).
hook_says() { # <path relative to the project root>
  ( cd "$T" && printf '{"tool_name":"Write","tool_input":{"file_path":"%s"}}' "$1" | CLAUDE_PROJECT_DIR= node "$HOOK" )
}
assert_eq "D1 UI-DSG-6 a design path is allowed" "" "$(hook_says "design/login/index.html")"
case "$(hook_says "src/field.ts")" in
  *'"permissionDecision":"deny"'*) ;;
  *) fail "D2 UI-DSG-7 a component logic path is refused" "no deny for src/field.ts" ;;
esac

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES"
  echo "FAIL: ui-designer-install.test.sh ($FAIL_COUNT case(s))"
  exit 1
fi
echo "OK: ui-designer-install.test.sh -- the Designer is installed, wired in its agent frontmatter alone, and its hook binds the design boundary (UI-DSG-2, UI-DSG-6, UI-DSG-7, UI-DSG-8, UI-DSG-10)"

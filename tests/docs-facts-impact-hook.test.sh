#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for stack/docs/tooling/hooks/docs-facts-impact.cjs (Task #739), the PostToolUse hook of
# the opt-in `stack/docs` layer. Contract of record: stack/docs/docs-facts.md.
#
# Invokes the REAL hook as a subprocess with stdin JSON shaped like a real PostToolUse payload,
# never through the live session (core/field-notes.md §12), against scratch fixture repositories
# whose lock is built by the REAL docs-facts.cjs. Cases: a non-docs path is silent; a docs edit
# with stale dependents delivers the parcel as hookSpecificOutput.additionalContext; a docs edit
# with nothing stale is silent; a script failure is reported and the hook still exits 0;
# plus the asset-file case (an edit of a path recorded in the lock fires the hook), the config-driven docs-path decision (custom docsPaths, the lock file itself, non-.md,
# no config), the other edit tools, and unparsable stdin.
#
# Deliberately at the repository ROOT, outside every vendored layer: consumers vendor the hook,
# never this repository's test of it. Runs the WORKING-TREE copies.
#
# The VEN-STK-17 cases build real throwaway git repositories (and one linked worktree).
# Needs: node and git (both present in the agent-core-ci image); no network, no token.
# Usage: sh tests/docs-facts-impact-hook.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-STK-2 - docs-facts-impact.cjs hands a docs edit's stale facts back to the agent
#   VEN-STK-17 - docs-facts-impact.cjs warns, after an edit, when the worktree's uncommitted changes mix fact files with other files
#   VEN-STK-18 - the other paths of the mixed-commit hint are the paths MCP-MR-41 counts as code
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/stack/docs/tooling/hooks/docs-facts-impact.cjs"
FACTS="$REPO_ROOT/stack/docs/tooling/docs-facts.cjs"
[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
[ -f "$FACTS" ] || { echo "ERROR: docs-facts.cjs not found at $FACTS" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/docs-facts-hook-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
N=0
D=""
OUT=""
RC=0

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2
--- output (rc=$RC) ---
$OUT
-----------------------"
}
assert_rc0() { CASES=$((CASES + 1)); [ "$RC" -eq 0 ] || fail "$1" "hook must always exit 0, got $RC"; }
assert_silent() { CASES=$((CASES + 1)); [ -z "$OUT" ] || fail "$1" "expected no output"; }
assert_contains() { CASES=$((CASES + 1)); case "$OUT" in *"$2"*) ;; *) fail "$1" "output lacks: $2" ;; esac; }
assert_not_contains() { CASES=$((CASES + 1)); case "$OUT" in *"$2"*) fail "$1" "output unexpectedly contains: $2" ;; esac; }

# The hook decides from the payload's own paths, so they must be paths node understands: on a
# Windows git-bash host that is the mixed-style form `pwd -W`, elsewhere plain `pwd`.
native() { (cd "$1" && { pwd -W 2>/dev/null || pwd; }); }

# fresh: new fixture repo in $D with a real lock; DN is its native path
fresh() {
  N=$((N + 1))
  D="$WORK_DIR/case$N"
  mkdir -p "$D/docs" "$D/.claude"
  printf '{}\n' > "$D/.claude/docs-facts.json"
  cat > "$D/docs/a.md" <<'EOF'
### R-A-1 — First
- **kind:** info

First rule text.

### R-A-2 — Second
- **kind:** info
- **depends:** R-A-1

Second rule text.
EOF
  node "$FACTS" --root "$D" init >/dev/null
  DN="$(native "$D")"
}

# hook <tool> <file_path>: run the hook with a PostToolUse-shaped payload
hook() {
  PAYLOAD="{\"session_id\":\"s\",\"hook_event_name\":\"PostToolUse\",\"cwd\":\"$DN\",\"tool_name\":\"$1\",\"tool_input\":{\"file_path\":\"$2\"},\"tool_response\":{\"success\":true}}"
  OUT="$(printf '%s' "$PAYLOAD" | node "$HOOK" 2>&1)" && RC=0 || RC=$?
}

# ------------------------------------------------ non-docs path: silent
fresh
printf 'x\n' > "$D/README.md"
hook Edit "$DN/README.md"
assert_rc0 "non-docs path"; assert_silent "non-docs path"

# ------------------------------------------------ docs edit, stale dependents: parcel delivered
fresh
sed 's/First rule text\./First rule text, changed./' "$D/docs/a.md" > "$D/docs/a.tmp" && mv "$D/docs/a.tmp" "$D/docs/a.md"
hook Edit "$DN/docs/a.md"
assert_rc0 "stale parcel"
assert_contains "stale parcel: hook output channel" '"hookSpecificOutput"'
assert_contains "stale parcel: event name" '"hookEventName":"PostToolUse"'
assert_contains "stale parcel: additionalContext" '"additionalContext"'
assert_contains "stale parcel: changed fact" 'R-A-1'
assert_contains "stale parcel: after text" 'First rule text, changed.'
assert_contains "stale parcel: dependent" 'R-A-2'
# the delivered text is valid JSON carrying the parcel
CASES=$((CASES + 1))
printf '%s' "$OUT" | node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8")); if(!/IMPACT:/.test(j.hookSpecificOutput.additionalContext)) process.exit(1)' || fail "stale parcel: JSON" "stdout is not the expected JSON with the IMPACT parcel"
# every other edit tool takes the same path
for t in Write MultiEdit; do
  hook "$t" "$DN/docs/a.md"
  assert_contains "stale parcel via $t" 'R-A-1'
done
# a relative file_path resolves against the payload cwd
hook Edit "docs/a.md"
assert_contains "relative path" 'R-A-1'
# a tool that is not an edit tool stays silent even on a docs file
hook Read "$DN/docs/a.md"
assert_silent "non-edit tool"

# ------------------------------------------------ docs edit, nothing stale: silent
fresh
hook Edit "$DN/docs/a.md"
assert_rc0 "clean docs edit"; assert_silent "clean docs edit"
# a whitespace-only edit does not change a fingerprint (§4.1)
printf '\n\n' >> "$D/docs/a.md"
hook Edit "$DN/docs/a.md"
assert_silent "whitespace-only edit"

# ------------------------------------------------ script failure: reported, never blocking
fresh
rm "$D/docs/facts.lock"
hook Edit "$DN/docs/a.md"
assert_rc0 "missing lock"
assert_contains "missing lock: reported" 'lock file is missing'
assert_contains "missing lock: says the check did not complete" 'did not complete'
fresh
printf '{ not json\n' > "$D/.claude/docs-facts.json"
hook Write "$DN/docs/a.md"
assert_rc0 "invalid config"
assert_contains "invalid config: reported" 'not valid JSON'

# ------------------------------------------------ the docs-path decision comes from the config
fresh
mkdir -p "$D/handbook" "$D/handbook-old"
printf '{ "docsPaths": ["handbook"], "lockPath": "handbook/facts.lock" }\n' > "$D/.claude/docs-facts.json"
printf '### R-H-1 — Handbook\n- **kind:** info\n\nHandbook text.\n' > "$D/handbook/h.md"
rm "$D/docs/a.md"
node "$FACTS" --root "$D" init >/dev/null
printf '### R-H-1 — Handbook\n- **kind:** info\n\nHandbook text, changed.\n' > "$D/handbook/h.md"
hook Edit "$DN/handbook/h.md"
assert_contains "custom docsPaths: delivered" 'R-H-1'
printf 'x\n' > "$D/docs/other.md"
hook Edit "$DN/docs/other.md"
assert_silent "custom docsPaths: docs/ is not governed any more"
printf 'x\n' > "$D/handbook-old/o.md"
hook Edit "$DN/handbook-old/o.md"
assert_silent "sibling directory sharing a name prefix"
hook Edit "$DN/handbook/facts.lock"
assert_silent "the lock file itself"
printf 'x\n' > "$D/handbook/pic.txt"
hook Edit "$DN/handbook/pic.txt"
assert_silent "non-md file under a docs path"

# ------------------------------------------------ the default lock path is excluded too
fresh
hook Edit "$DN/docs/facts.lock"
assert_silent "default lock file"

# ------------------------------------------------ asset edit: a recorded asset is part of the fact
fresh
mkdir -p "$D/docs/assets" "$D/ui"
printf '### R-M-1 — Mockup\n- **kind:** req\n- **assets:** docs/assets/m.png, ui/m2.svg, https://example.com/x\n\nMockup-backed rule.\n\n### R-M-2 — Dependent\n- **kind:** info\n- **depends:** R-M-1\n\nDependent text.\n' > "$D/docs/m.md"
printf 'old-bytes' > "$D/docs/assets/m.png"
printf 'svg-old' > "$D/ui/m2.svg"
node "$FACTS" --root "$D" init >/dev/null
printf 'new-bytes' > "$D/docs/assets/m.png"
hook Edit "$DN/docs/assets/m.png"
assert_rc0 "asset edit"
assert_contains "asset edit: output channel" '"additionalContext"'
assert_contains "asset edit: names the asset path" 'docs/assets/m.png'
assert_contains "asset edit: fact stale through the asset" 'R-M-1'
assert_contains "asset edit: old/new hash arrow" ' -> '
assert_contains "asset edit: dependent" 'R-M-2'
assert_contains "asset edit: tells which file was edited" 'your edit of docs/assets/m.png'
# an asset outside every docsPaths directory is recorded in the lock all the same
printf 'svg-new' > "$D/ui/m2.svg"
hook Write "$DN/ui/m2.svg"
assert_contains "asset outside docs paths" 'ui/m2.svg'
# a relative path resolves against the payload cwd
hook Edit "docs/assets/m.png"
assert_contains "asset edit: relative path" 'R-M-1'
# an unchanged asset (same bytes) leaves nothing stale: silent
fresh
mkdir -p "$D/docs/assets"
printf '### R-M-1 — Mockup\n- **kind:** req\n- **assets:** docs/assets/m.png\n\nMockup-backed rule.\n' > "$D/docs/m.md"
printf 'same' > "$D/docs/assets/m.png"
node "$FACTS" --root "$D" init >/dev/null
hook Edit "$DN/docs/assets/m.png"
assert_rc0 "unchanged asset"; assert_silent "unchanged asset"
# a file that is neither a governed doc nor a recorded asset stays silent
printf 'other' > "$D/docs/assets/unrecorded.png"
hook Edit "$DN/docs/assets/unrecorded.png"
assert_silent "unrecorded file beside an asset"
# a missing or broken lock stays silent for a non-doc file (only the doc path reports it)
rm "$D/docs/facts.lock"
hook Edit "$DN/docs/assets/m.png"
assert_rc0 "asset edit, no lock"; assert_silent "asset edit, no lock"
printf '{ broken' > "$D/docs/facts.lock"
hook Edit "$DN/docs/assets/m.png"
assert_rc0 "asset edit, broken lock"; assert_silent "asset edit, broken lock"

# ------------------------------------------------ no config at all (layer not adopted): silent
fresh
rm "$D/.claude/docs-facts.json"
hook Edit "$DN/docs/a.md"
assert_rc0 "no config"; assert_silent "no config"

# ------------------------------------------------ root detection
# a worktree root (a .git entry) bounds the walk: a worktree without the config checked out must
# not climb into the enclosing main checkout, which does have one
fresh
mkdir -p "$D/wt/docs"
printf 'gitdir: elsewhere\n' > "$D/wt/.git"
printf '### R-W-1 — Worktree\n- **kind:** info\n\nWorktree text.\n' > "$D/wt/docs/w.md"
hook Edit "$DN/wt/docs/w.md"
assert_rc0 "worktree without config"; assert_silent "worktree without config"
# ... and with the config present in the worktree it is used
mkdir -p "$D/wt/.claude"
printf '{}\n' > "$D/wt/.claude/docs-facts.json"
node "$FACTS" --root "$D/wt" init >/dev/null
printf '### R-W-1 — Worktree\n- **kind:** info\n\nWorktree text, changed.\n' > "$D/wt/docs/w.md"
hook Edit "$DN/wt/docs/w.md"
assert_contains "worktree with config" 'R-W-1'
assert_not_contains "worktree with config: not the enclosing tree" 'R-A-1'
# the outermost config wins over a nested one inside the same tree
fresh
mkdir -p "$D/docs/sub/.claude"
printf '{}\n' > "$D/docs/sub/.claude/docs-facts.json"
printf '### I-S-1 — Nested\n- **kind:** info\n\nNested text.\n' > "$D/docs/sub/x.md"
node "$FACTS" --root "$D" init >/dev/null
sed 's/First rule text\./First rule text, changed./' "$D/docs/a.md" > "$D/docs/a.tmp" && mv "$D/docs/a.tmp" "$D/docs/a.md"
hook Edit "$DN/docs/sub/x.md"
assert_contains "nested config does not capture the edit" 'R-A-1'

# ------------------------------------------------ truncation: bounded body, marker names the real script
fresh
: > "$D/docs/a.md"
BODY="$(printf 'w%.0s' $(seq 1 900))"
i=1
while [ "$i" -le 30 ]; do
  printf '### I-T-%s — Big %s\n- **kind:** info\n\n%s\n\n' "$i" "$i" "$BODY" >> "$D/docs/a.md"
  i=$((i + 1))
done
node "$FACTS" --root "$D" init >/dev/null
sed 's/^w/x/' "$D/docs/a.md" > "$D/docs/a.tmp" && mv "$D/docs/a.tmp" "$D/docs/a.md"
hook Edit "$DN/docs/a.md"
assert_rc0 "truncation"
assert_contains "truncation: marker" '(truncated; run \"node '
assert_contains "truncation: names the real script" 'docs-facts.cjs impact'
assert_not_contains "truncation: no literal placeholder" '<docs-facts.cjs>'
CASES=$((CASES + 1))
[ "${#OUT}" -lt 21500 ] || fail "truncation: bounded" "delivered output is ${#OUT} chars"

# ------------------------------------------------ timeout: reported, exit 0, bounded
fresh
STUB="$WORK_DIR/stub$N"
mkdir -p "$STUB/hooks"
cp "$HOOK" "$STUB/hooks/docs-facts-impact.cjs"
printf 'setTimeout(function () {}, 60000);\n' > "$STUB/docs-facts.cjs"
PAYLOAD="{\"cwd\":\"$DN\",\"tool_name\":\"Edit\",\"tool_input\":{\"file_path\":\"$DN/docs/a.md\"}}"
OUT="$(printf '%s' "$PAYLOAD" | DOCS_FACTS_HOOK_TIMEOUT_MS=500 node "$STUB/hooks/docs-facts-impact.cjs" 2>&1)" && RC=0 || RC=$?
assert_rc0 "timeout"
assert_contains "timeout: reported" 'timed out after 0.5 s'
assert_contains "timeout: says the check did not happen" 'did not happen'

# ------------------------------------------------ VEN-STK-17: mixed uncommitted set
# gfresh: a fresh fixture committed in a real git repository (baseline = docs, config, lock)
gfresh() {
  fresh
  git -C "$D" init -q
  git -C "$D" add -A 2>/dev/null
  git -C "$D" -c user.name=t -c user.email=t@example.invalid -c commit.gpgsign=false commit -q -m base
}
edit_fact() { printf '\nExtra line.\n' >> "$D/docs/a.md"; }

# mixed: fact file + other file; the edit of a NON-docs file speaks and names both sets
gfresh
edit_fact
printf 'x\n' > "$D/README.md"
hook Edit "$DN/README.md"
assert_rc0 "mixed"
assert_contains "mixed: channel" '"additionalContext"'
assert_contains "mixed: names the fact file" 'docs/a.md'
assert_contains "mixed: names the other file" 'README.md'
assert_contains "mixed: says fact files first" 'Commit the fact files alone first'
assert_not_contains "mixed: lock is in neither set" 'facts.lock'
CASES=$((CASES + 1))
printf '%s' "$OUT" | node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8")); if(!/mix fact files/.test(j.hookSpecificOutput.additionalContext)) process.exit(1)' || fail "mixed: JSON" "stdout is not the expected JSON with the hint"
# staged changes count the same as unstaged ones
git -C "$D" add -A 2>/dev/null
hook Edit "$DN/README.md"
assert_contains "mixed, staged" 'Commit the fact files alone first'
# an edit of a fact file with a stale parcel: one output carrying the parcel AND the hint
hook Edit "$DN/docs/a.md"
assert_contains "mixed + parcel: parcel" 'R-A-2'
assert_contains "mixed + parcel: hint" 'Commit the fact files alone first'
# the lock changing beside the fact file is not "other"
gfresh
edit_fact
node "$FACTS" --root "$D" accept R-A-1 >/dev/null
hook Edit "$DN/docs/a.md"
assert_not_contains "facts and lock only" 'Commit the fact files alone first'
# facts only: silent on an edit of an unchanged non-docs file
gfresh
edit_fact
hook Edit "$DN/README.md"
assert_rc0 "facts only"; assert_silent "facts only"
# no fact file, other files only: silent
gfresh
printf 'x\n' > "$D/README.md"
printf 'x\n' > "$D/other.txt"
hook Edit "$DN/README.md"
assert_rc0 "non-facts only"; assert_silent "non-facts only"
# a rename of a fact file out of docs counts as a fact-file change
gfresh
mkdir -p "$D/src"
git -C "$D" mv docs/a.md src/a.md.old
printf 'x\n' > "$D/README.md"
hook Edit "$DN/README.md"
assert_contains "renamed fact file" 'docs/a.md'
# the translation tree is neither fact nor other
gfresh
edit_fact
mkdir -p "$D/docs-translated/ru"
printf 'x\n' > "$D/docs-translated/ru/a.md"
hook Edit "$DN/docs-translated/ru/a.md"
assert_silent "translation tree is not other"
# VEN-STK-18 (MCP-MR-41): a non-Markdown file under a docs directory and a linked lock copy are not "other"; the guards below stay other
gfresh_cfg() {
  fresh
  printf '%s\n' "$1" > "$D/.claude/docs-facts.json"
  git -C "$D" init -q
  git -C "$D" add -A 2>/dev/null
  git -C "$D" -c user.name=t -c user.email=t@example.invalid -c commit.gpgsign=false commit -q -m base
}
LINKED_CFG='{ "linkedRepositories": [{ "project": "g/other", "branch": "main", "copyPath": "docs/linked/other.lock" }, { "project": "g/two", "branch": "main", "copyPath": "vendor/two.lock" }] }'
gfresh_cfg "$LINKED_CFG"
edit_fact
mkdir -p "$D/docs/new" "$D/docs/linked" "$D/vendor"
printf '' > "$D/docs/new/.gitkeep"
printf '{}\n' > "$D/docs/linked/other.lock"
printf '{}\n' > "$D/vendor/two.lock"
hook Edit "$DN/docs/a.md"
assert_not_contains "gitkeep and linked copies are not other" 'Commit the fact files alone first'
hook Edit "$DN/vendor/two.lock"
assert_silent "linked copy outside docs, edit of it"
# a sibling of a copy and a non-Markdown file outside every docs path are still other
printf 'x\n' > "$D/vendor/other.lock"
hook Edit "$DN/vendor/other.lock"
assert_contains "sibling of a linked copy is other" 'vendor/other.lock'
assert_not_contains "sibling: the copy itself is not named" 'two.lock'
gfresh_cfg "$LINKED_CFG"
edit_fact
printf 'x\n' > "$D/src.txt"
printf '' > "$D/docs/.gitkeep"
hook Edit "$DN/src.txt"
assert_contains "non-md outside docs is other" 'src.txt'
assert_not_contains "non-md under docs is not named" '.gitkeep'
# docsPaths "." keeps every non-Markdown file as other
gfresh_cfg '{ "docsPaths": ["."], "lockPath": "facts.lock" }'
printf '\nExtra line.\n' >> "$D/docs/a.md"
printf '' > "$D/docs/.gitkeep"
hook Edit "$DN/docs/.gitkeep"
assert_contains "root docs path: non-md is other" 'docs/.gitkeep'
# a merge in progress: silent
gfresh
edit_fact
printf 'x\n' > "$D/README.md"
git -C "$D" rev-parse HEAD > "$D/.git/MERGE_HEAD"
hook Edit "$DN/README.md"
assert_rc0 "merge in progress"; assert_silent "merge in progress"
# outside a git worktree: silent
fresh
edit_fact
printf 'x\n' > "$D/README.md"
hook Edit "$DN/README.md"
assert_rc0 "no git"; assert_silent "no git"
# lists are bounded
gfresh
edit_fact
i=1
while [ "$i" -le 9 ]; do printf 'x\n' > "$D/f$i.txt"; i=$((i + 1)); done
hook Edit "$DN/f1.txt"
assert_contains "bounded list" '(+4 more)'
assert_not_contains "bounded list: the sixth file is not named" 'f6.txt'
# a linked worktree (the real dispatch layout: `.git` is a file) speaks; MERGE_HEAD in ITS git dir silences it
gfresh
WT="$WORK_DIR/wt$N"
git -C "$D" worktree add -q -b task/x "$WT" HEAD
D="$WT"
DN="$(native "$WT")"
edit_fact
printf 'x\n' > "$D/README.md"
hook Edit "$DN/README.md"
assert_contains "linked worktree" 'Commit the fact files alone first'
GD="$(sed -n 's/^gitdir: //p' "$D/.git")"
printf 'x\n' > "$GD/MERGE_HEAD"
hook Edit "$DN/README.md"
assert_silent "linked worktree, merge in progress"

# ------------------------------------------------ unparsable / empty stdin: silent, exit 0
OUT="$(printf 'not json' | node "$HOOK" 2>&1)" && RC=0 || RC=$?
assert_rc0 "garbage stdin"; assert_silent "garbage stdin"
OUT="$(printf '' | node "$HOOK" 2>&1)" && RC=0 || RC=$?
assert_rc0 "empty stdin"; assert_silent "empty stdin"

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT of $CASES assertions failed:$FAILURES" >&2
  exit 1
fi
echo "OK: docs-facts-impact hook - $CASES assertions: non-docs path silent, stale parcel delivered as additionalContext (all edit tools, relative path), clean edit silent, script failures reported without blocking, config-driven docs paths and lock exclusion, edits of lock-recorded asset files delivering the parcel (unrecorded files and bad locks silent), the VEN-STK-17 mixed-commit hint (silent when not mixed, in a merge, or outside a repository), unadopted project and bad stdin silent"

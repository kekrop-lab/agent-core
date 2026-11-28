#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for stack/docs/tooling/docs-facts.cjs (Task #738), the checker of the
# opt-in `stack/docs` layer; its specification of record is stack/docs/docs-facts.md.
#
# Every case builds a small fixture repository under a scratch directory (a docs/ tree, a tests/
# tree, optionally a .claude/docs-facts.json and a git history) and runs the REAL script against it
# with --root. Each `check` failure class is driven red (and the message asserted) and then back to
# green by undoing the defect, so a class never passes merely because the checker fails for some
# unrelated reason. Also covered: the staleness table (incl. the two-level chain A -> B -> C), the
# lock's exact serialisation, accept/init semantics, coverage boundaries and whole-token matching,
# config overrides of both limits, and `impact`'s before/after text from git.
#
# Assets (Task #750): malformed `assets:` lines, a missing/dir/governed asset, the raw-bytes hash in the
# lock, a changed asset file or asset set staling the fact, its dependents and its test references until
# accepted, links never stale or fetched, asset files never parsed as docs or searched as tests, show,
# and lock validation of the new field.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/, tooling/, stack/*):
# consumers vendor the script, never this repository's test of it, so nothing here is added to
# .claude/instructions.yml. Runs the WORKING-TREE copy of the script.
#
# Needs: node and git (both present in the agent-core-ci image); no network, no token.
# Usage: sh tests/docs-facts.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-STK-1 - docs-facts.cjs is the checker CLI with one exit-code contract
#   VEN-STK-7 - check fails a body mention of an existing fact that depends omits
#   VEN-STK-8 - check ignores an ID-shaped token naming no fact, and a fact's mention of itself
#   VEN-STK-9 - depends cycles are allowed; staleness stays one hop; impact, accept, show --deps terminate
#   VEN-STK-10 - check still fails a fact that lists itself in depends
#   VEN-STK-11 - while a mention entry is missing, init, impact and accept still run and only check reports it
#   VEN-STK-12 - check fails a tracker reference or a date outside a code span in a fact
#   VEN-STK-13 - check fails a test-file name in a fact, code spans included
#   VEN-STK-14 - the fact-content failures have no ignore list, config switch or soft mode
#   VEN-STK-15 - a file name is test-shaped when its stem matches one of four clauses
#   UI-DSG-36 - with stack/ui selected, docs-facts check fails a repo-file asset inside the design directory or the design subfolder of an entity
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/stack/docs/tooling/docs-facts.cjs"
[ -f "$SCRIPT" ] || { echo "ERROR: docs-facts.cjs not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/docs-facts-test.XXXXXX")"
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

assert_rc() { # name expected
  CASES=$((CASES + 1))
  [ "$RC" -eq "$2" ] || fail "$1" "expected exit $2, got $RC"
}
assert_contains() { # name needle
  CASES=$((CASES + 1))
  case "$OUT" in *"$2"*) ;; *) fail "$1" "output lacks: $2" ;; esac
}
assert_not_contains() { # name needle
  CASES=$((CASES + 1))
  case "$OUT" in *"$2"*) fail "$1" "output unexpectedly contains: $2" ;; esac
}
assert_eq() { # name expected actual
  CASES=$((CASES + 1))
  [ "$2" = "$3" ] || fail "$1" "expected [$2] got [$3]"
}

run() { # args to the script
  OUT="$(node "$SCRIPT" --root "$D" "$@" 2>&1)" && RC=0 || RC=$?
}

# red: the command must fail and name the defect; green: it must pass.
expect_red() { # name needle
  run check
  assert_rc "$1 (red)" 1
  assert_contains "$1 (red message)" "$2"
}
expect_green() { # name
  run check
  assert_rc "$1 (green)" 0
  assert_contains "$1 (green ok line)" "OK:"
}

problem_count() {
  printf '%s\n' "$OUT" | sed -n 's/^FAIL: \([0-9]*\) problem.*/\1/p'
}

# fresh: a new empty fixture repo in $D
fresh() {
  N=$((N + 1))
  D="$WORK_DIR/case$N"
  mkdir -p "$D/docs" "$D/tests" "$D/.claude"
  printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
}

# base: the standard three-fact, two-file corpus with its lock
base() {
  fresh
  cat > "$D/docs/a.md" <<'EOF'
### R-A-1 — First
- **kind:** req

First rule text.

### R-A-2 — Second
- **kind:** req
- **depends:** R-A-1

Second rule text.

### I-A-3 — Background
- **kind:** info

Some background.
EOF
  cat > "$D/docs/b.md" <<'EOF'
### R-B-1 — Third
- **kind:** req
- **depends:** R-A-2

Third rule text.
EOF
  printf 'covers R-A-1 and R-A-2 [R-B-1]\n' > "$D/tests/t.test.txt"
  run init
}

# ---------------------------------------------------------------- green baseline, usage
base
assert_rc "init" 0
expect_green "baseline"
assert_contains "baseline coverage line" "coverage: 3/3 req facts (100.0%)"
run bogus; assert_rc "unknown command" 2
run accept; assert_rc "accept without IDs" 2
run check extra; assert_rc "check with an argument" 2

# ---------------------------------------------------------------- lock format
base
EXPECTED='{
  "facts": {
    "I-A-3": {
      "depends": {},
      "fingerprint": "FP"
    },'
case "$(cat "$D/docs/facts.lock")" in
  '{
  "facts": {
    "I-A-3": {
      "depends": {},
      "fingerprint": "'*) CASES=$((CASES + 1)) ;;
  *) OUT="$(cat "$D/docs/facts.lock")"; fail "lock layout" "keys must be sorted, 2-space indent: $EXPECTED" ;;
esac
OUT="$(cat "$D/docs/facts.lock")"
case "$OUT" in *'"tests": {'*'"version": 1'*) CASES=$((CASES + 1)) ;; *) fail "lock has tests and version" "missing keys" ;; esac
assert_eq "lock ends with one newline" "1" "$(tail -c 1 "$D/docs/facts.lock" | wc -l | tr -d ' ')"
assert_eq "lock last two bytes" "}" "$(tail -c 2 "$D/docs/facts.lock" | head -c 1)"
cp "$D/docs/facts.lock" "$WORK_DIR/lock.before"
run init
assert_eq "init is idempotent" "$(cat "$WORK_DIR/lock.before")" "$(cat "$D/docs/facts.lock")"
# fingerprint: 16 lowercase hex = sha256 prefix of the whitespace-collapsed body
WANT="$(printf 'First rule text.' | sha256sum | cut -c1-16)"
case "$(cat "$D/docs/facts.lock")" in *"\"fingerprint\": \"$WANT\""*) CASES=$((CASES + 1)) ;; *) OUT="$(cat "$D/docs/facts.lock")"; fail "fingerprint is sha256/16 of the normalised body" "no $WANT" ;; esac

# ---------------------------------------------------------------- config errors
base
printf '{ "docsPaths": ["nodocs"] }\n' > "$D/.claude/docs-facts.json"
expect_red "missing docs dir" 'docsPaths directory "nodocs" does not exist'
printf '{ "testPaths": ["tests"], "wat": 1 }\n' > "$D/.claude/docs-facts.json"
expect_red "unknown config key" 'unknown key "wat"'
printf '{ "testPaths": ["tests"], "limits": { "bodyLines": 0 } }\n' > "$D/.claude/docs-facts.json"
expect_red "limit out of range" 'limits.bodyLines must be an integer >= 1'
printf '{ "testPaths": "tests" }\n' > "$D/.claude/docs-facts.json"
expect_red "wrong type" 'testPaths must be an array'
printf '{ "testPaths": ["tests"], "coverageThreshold": 101 }\n' > "$D/.claude/docs-facts.json"
expect_red "threshold out of range" 'coverageThreshold must be a number between 0 and 100'
printf '{ "testPaths": ["nowhere"] }\n' > "$D/.claude/docs-facts.json"
expect_red "missing test dir" 'testPaths directory "nowhere" does not exist'
printf '{ not json\n' > "$D/.claude/docs-facts.json"
expect_red "invalid config JSON" 'is not valid JSON'
run impact; assert_rc "config error fails impact too" 1
printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
expect_green "config restored"
# lockPath contradictions and repo escapes, each red then green
printf '{ "testPaths": ["tests"], "lockPath": "docs/x.md" }\n' > "$D/.claude/docs-facts.json"
expect_red "lockPath *.md under docsPaths" 'would be governed as a docs file'
printf '{ "testPaths": ["tests"], "lockPath": "docs/x.lock" }\n' > "$D/.claude/docs-facts.json"
run init; expect_green "lockPath with another extension"
printf '{ "testPaths": ["tests"], "lockPath": "docs" }\n' > "$D/.claude/docs-facts.json"
expect_red "lockPath is a directory" 'lockPath "docs" is a directory'
printf '{ "testPaths": ["tests"], "docsPaths": ["../x"] }\n' > "$D/.claude/docs-facts.json"
expect_red "docsPaths escaping the repo" 'must be a repo-root-relative path inside the repository'
printf '{ "testPaths": ["tests"], "lockPath": "/abs/x.lock" }\n' > "$D/.claude/docs-facts.json"
expect_red "absolute lockPath" 'must be a repo-root-relative path inside the repository'
printf '{ "testPaths": ["C:/x"] }\n' > "$D/.claude/docs-facts.json"
expect_red "drive-letter path" 'must be a repo-root-relative path inside the repository'
printf '{ "testPaths": ["tests\\\\sub"] }\n' > "$D/.claude/docs-facts.json"
expect_red "backslash separator" 'must use "/" separators'
printf '{ "testPaths": [""] }\n' > "$D/.claude/docs-facts.json"
expect_red "empty path entry" 'must be a non-empty string path'
printf '{ "docsPaths": [] }\n' > "$D/.claude/docs-facts.json"
expect_red "empty docsPaths" 'docsPaths must be a non-empty array'
printf '{ "testPaths": ["tests"], "lockPath": "docs/facts.lock", "baseRef": "" }\n' > "$D/.claude/docs-facts.json"
expect_red "empty baseRef" 'baseRef must be a non-empty git ref string'
printf '{ "testPaths": ["tests"], "limits": { "wat": 1 } }\n' > "$D/.claude/docs-facts.json"
expect_red "unknown limits key" 'unknown key "limits.wat"'
printf '{ "testPaths": ["tests"], "limits": { "bodyChars": 1.5 } }\n' > "$D/.claude/docs-facts.json"
expect_red "non-integer limit" 'limits.bodyChars must be an integer >= 1'
printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
rm -f "$D/docs/x.lock"
run init; expect_green "config restored again"

# ---------------------------------------------------------------- parser failure classes
base
cp "$D/docs/a.md" "$WORK_DIR/a.orig"
{ printf 'Stray prose before the first fact.\n\n'; cat "$WORK_DIR/a.orig"; } > "$D/docs/a.md"
expect_red "prose outside facts" 'a.md:1: content outside a fact block'
assert_eq "prose outside facts is the only problem" "1" "$(problem_count)"
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "prose removed"

printf '## Free-standing heading\n\n' | cat - "$WORK_DIR/a.orig" > "$D/docs/a.md"
expect_red "free-standing heading before the first fact" 'a.md:1: free-standing heading "## Free-standing heading"'
assert_eq "heading before the first fact is the only problem" "1" "$(problem_count)"
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "heading removed"
# any ATX heading level, after a fact, is an error with its own line number
for H in '# Title' '## Section Two' '#### Sub' '###### Deep'; do
  { cat "$WORK_DIR/a.orig"; printf '\n%s\n' "$H"; } > "$D/docs/a.md"
  expect_red "heading after the last fact: $H" "a.md:17: free-standing heading \"$H\""
  assert_eq "heading after the last fact is the only problem: $H" "1" "$(problem_count)"
  cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "heading '$H' removed"
done
# between two facts; the following fact keeps its fingerprint
{ sed -n '1,5p' "$WORK_DIR/a.orig"; printf '## Section Two\n\n'; sed -n '6,$p' "$WORK_DIR/a.orig"; } > "$D/docs/a.md"
expect_red "heading between two facts" 'a.md:6: free-standing heading "## Section Two"'
assert_eq "heading between facts is the only problem" "1" "$(problem_count)"
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "heading between facts removed"
# a heading-like line without the space is ordinary body text
printf '\n#hashtag and ##x\n' >> "$D/docs/a.md"
run check
assert_not_contains "'#' without a space is not a heading" 'free-standing heading'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
# init refuses a corpus with a free-standing heading
{ cat "$WORK_DIR/a.orig"; printf '\n## S\n'; } > "$D/docs/a.md"
run init; assert_rc "init refuses a free-standing heading" 1
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\357\273\277' | cat - "$WORK_DIR/a.orig" > "$D/docs/a.md"
expect_red "byte-order mark" 'byte-order mark'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "BOM removed"

printf '\n### R-A-9 — No kind\nBody without metadata.\n' >> "$D/docs/a.md"
expect_red "missing kind" 'must be "- **kind:** req" or "- **kind:** info"'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Bad kind\n- **kind:** feature\n\nBody.\n' >> "$D/docs/a.md"
expect_red "invalid kind value" 'kind must be exactly "req" or "info"'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### r-a-9 — Bad ID\n- **kind:** info\n\nBody.\n' >> "$D/docs/a.md"
expect_red "invalid ID" 'malformed fact heading'
assert_eq "malformed heading is the only problem" "1" "$(problem_count)"
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 - Hyphen not em dash\n- **kind:** info\n\nBody.\n' >> "$D/docs/a.md"
expect_red "heading without an em dash" 'malformed fact heading'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Empty body\n- **kind:** info\n\n' >> "$D/docs/a.md"
expect_red "empty body" 'fact R-A-9 has an empty body'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Repeat\n- **kind:** info\n- **kind:** req\n\nBody.\n' >> "$D/docs/a.md"
expect_red "repeated kind in the metadata zone" 'out of position'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Late depends\n- **kind:** info\n- **assets:** docs/assets/m.png\n- **depends:** R-A-1\n\nBody.\n' >> "$D/docs/a.md"
expect_red "depends after assets" 'out of position'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Dup dep\n- **kind:** info\n- **depends:** R-A-1, R-A-1\n\nBody.\n' >> "$D/docs/a.md"
expect_red "duplicate depends entry" 'more than once'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Empty dep\n- **kind:** info\n- **depends:** R-A-1,\n\nBody.\n' >> "$D/docs/a.md"
expect_red "empty depends entry" 'empty entry'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Late kind\n- **kind:** info\n\nBody line.\n- **kind:** req\n\nstays body text\n' >> "$D/docs/a.md"
run check
assert_not_contains "kind: inside the body is ordinary text" 'out of position'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "parser defects removed"

# the metadata list shape: old bare lines refused, blank line mandatory and exactly one
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Old shape\nkind: info\ndepends: R-A-1\n\nBody.\n' >> "$D/docs/a.md"
expect_red "old bare kind: line is refused" 'write the metadata as a bold-key list ("- **kind:** req"'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Old order\n- **kind:** info\ndepends: R-A-1\n\nBody.\n' >> "$D/docs/a.md"
expect_red "old bare depends: line after a new kind item is refused" 'write the metadata as a bold-key list'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — No blank\n- **kind:** info\nBody right after the list.\n' >> "$D/docs/a.md"
expect_red "missing blank line between metadata and body" 'needs exactly one blank line'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Two blanks\n- **kind:** info\n\n\nBody.\n' >> "$D/docs/a.md"
expect_red "two blank lines between metadata and body" 'more than one blank line'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Depends first\n- **depends:** R-A-1\n- **kind:** info\n\nBody.\n' >> "$D/docs/a.md"
expect_red "depends item before kind" 'must be "- **kind:** req"'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
printf '\n### R-A-9 — Repeated depends\n- **kind:** info\n- **depends:** R-A-1\n- **depends:** R-A-2\n\nBody.\n' >> "$D/docs/a.md"
expect_red "repeated depends item" 'metadata item out of position'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "list-shape defects removed"
# a pure reformat of the metadata (extra spaces after the key) leaves the corpus clean against the existing lock
sed 's/^- \*\*kind:\*\* /- **kind:**   /' "$WORK_DIR/a.orig" > "$D/docs/a.md"
expect_green "metadata reformat leaves check clean against the existing lock"
cp "$WORK_DIR/a.orig" "$D/docs/a.md"
# consumer upgrade path: a lock written by the pre-change (old bare-line) parser over this very corpus, kept
# verbatim, with the facts converted to the new shape. The fingerprints below are literal old-parser output;
# if the fingerprint ever started covering the metadata lines, every fact here would turn stale.
cat > "$D/docs/facts.lock" <<'EOF'
{
  "facts": {
    "I-A-3": {
      "depends": {},
      "fingerprint": "d0e8959cf5813e3e",
      "kind": "info"
    },
    "R-A-1": {
      "depends": {},
      "fingerprint": "97f8211faae08492",
      "kind": "req"
    },
    "R-A-2": {
      "depends": {
        "R-A-1": "97f8211faae08492"
      },
      "fingerprint": "f1836abfbf7e8a75",
      "kind": "req"
    },
    "R-B-1": {
      "depends": {
        "R-A-2": "f1836abfbf7e8a75"
      },
      "fingerprint": "c94fa09340ed5942",
      "kind": "req"
    }
  },
  "tests": {
    "tests/t.test.txt": {
      "R-A-1": "97f8211faae08492",
      "R-A-2": "f1836abfbf7e8a75",
      "R-B-1": "c94fa09340ed5942"
    }
  },
  "version": 1
}
EOF
expect_green "a lock written over old-shape facts stays clean after the facts are converted"


# ---------------------------------------------------------------- structural failure classes
base
cat > "$D/docs/dup.md" <<'EOF'
### R-A-1 — Same ID elsewhere
- **kind:** info

Different body.
EOF
expect_red "duplicate ID across files" 'duplicate ID R-A-1'
rm "$D/docs/dup.md"; expect_green "duplicate removed"

cp "$D/docs/b.md" "$WORK_DIR/b.orig"
sed 's/depends:[*][*] R-A-2/depends:** R-A-2, R-NOPE-9/' "$WORK_DIR/b.orig" > "$D/docs/b.md"
expect_red "dangling depends" 'depends on R-NOPE-9, which names no fact'
assert_eq "dangling depends is the only problem" "1" "$(problem_count)"
cp "$WORK_DIR/b.orig" "$D/docs/b.md"; expect_green "dangling removed"

cp "$D/docs/a.md" "$WORK_DIR/a.orig"
{ printf '### R-A-1 — First\n- **kind:** req\n- **depends:** R-B-1\n\nFirst rule text.\n'; sed -n '5,$p' "$WORK_DIR/a.orig"; } > "$D/docs/a.md"
# VEN-STK-9: this was the "dependency cycle" case (R-A-1 -> R-B-1 -> R-A-2 -> R-A-1); cycles are allowed now,
# so the new edge is only a dependency that was added, cleared by accepting the fact.
run check
assert_not_contains "a depends cycle is no check error" 'dependency cycle'
assert_contains "the new edge is an ordinary added dependency" 'R-A-1: dependency R-B-1 was added'
run accept R-A-1; expect_green "three-fact cycle (inverted old case) is green once accepted"
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; run accept R-A-1; expect_green "cycle removed"
# VEN-STK-10: a fact listing itself stays an error even though cycles through other facts are allowed.
sed 's/depends:[*][*] R-A-1/depends:** R-A-2/' "$WORK_DIR/a.orig" > "$D/docs/a.md"
expect_red "self dependency" 'depends on itself'
assert_contains "self dependency names file, line and fact" 'docs/a.md:8: fact R-A-2 depends on itself'
cp "$WORK_DIR/a.orig" "$D/docs/a.md"; expect_green "self dependency removed"

# ---------------------------------------------------------------- limits
fresh
i=1
: > "$D/docs/big.md"
while [ "$i" -le 51 ]; do
  printf '### INFO-%s — Fact %s\n- **kind:** info\n\nBody %s.\n\n' "$i" "$i" "$i" >> "$D/docs/big.md"
  i=$((i + 1))
done
run init; assert_rc "init allows an over-limit file" 0
expect_red "51 facts in a file" '51 facts exceed the limit of 50 per file'
assert_eq "file limit is the only problem" "1" "$(problem_count)"
printf '{ "testPaths": ["tests"], "limits": { "factsPerFile": 51 } }\n' > "$D/.claude/docs-facts.json"
expect_green "factsPerFile override"
printf '{ "testPaths": ["tests"], "limits": { "factsPerFile": 50 } }\n' > "$D/.claude/docs-facts.json"
expect_red "factsPerFile explicit 50" '51 facts exceed'
head -n 245 "$D/docs/big.md" > "$WORK_DIR/big50"
cp "$WORK_DIR/big50" "$D/docs/big.md"
run init; expect_green "exactly 50 facts passes"

fresh
{
  printf '### LONG-1 — Eleven lines\n- **kind:** info\n\n'
  i=1; while [ "$i" -le 11 ]; do printf 'line %s\n' "$i"; i=$((i + 1)); done
} > "$D/docs/long.md"
run init
expect_red "11-line body" 'fact LONG-1 body is 11 lines'
assert_eq "line limit is the only problem" "1" "$(problem_count)"
printf '{ "testPaths": ["tests"], "limits": { "bodyLines": 11 } }\n' > "$D/.claude/docs-facts.json"
expect_green "bodyLines override"
printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
{ printf '### LONG-1 — Ten lines\n- **kind:** info\n\n'; i=1; while [ "$i" -le 10 ]; do printf 'line %s\n' "$i"; i=$((i + 1)); done; } > "$D/docs/long.md"
run init; expect_green "10-line body is within the limit"
# blank interior lines count; leading/trailing blanks do not
{ printf '### LONG-1 — Blanks\n- **kind:** info\n\n\na\n'; i=1; while [ "$i" -le 10 ]; do printf '\n'; i=$((i + 1)); done; printf 'b\n\n\n'; } > "$D/docs/long.md"
run init; expect_red "blank interior lines count as lines" 'body is 12 lines'

fresh
CH="$(awk 'BEGIN{for(i=0;i<1001;i++)printf "x"}')"
printf '### CHR-1 — Chars\n- **kind:** info\n\n%s\n' "$CH" > "$D/docs/c.md"
run init
expect_red "1001-character body" 'body is 1 lines / 1001 characters'
printf '{ "testPaths": ["tests"], "limits": { "bodyChars": 1001 } }\n' > "$D/.claude/docs-facts.json"
expect_green "bodyChars override"
CH="$(awk 'BEGIN{for(i=0;i<1000;i++)printf "x"}')"
printf '{ "testPaths": ["tests"] }\n' > "$D/.claude/docs-facts.json"
printf '### CHR-1 — Chars\n- **kind:** info\n\n%s\n' "$CH" > "$D/docs/c.md"
run init; expect_green "1000-character body is within the limit"
# characters are code points, line breaks count one (CRLF or LF alike)
printf '### CHR-1 — Chars\r\n- **kind:** info\r\n\r\n\xc3\xa9\xc3\xa9\r\n\xc3\xa9\r\n' > "$D/docs/c.md"
printf '{ "testPaths": ["tests"], "limits": { "bodyChars": 4 } }\n' > "$D/.claude/docs-facts.json"
run init
expect_green "3 code points + 1 break = 4 characters, CRLF parsed as LF"

# ---------------------------------------------------------------- staleness table
base
cp "$D/docs/a.md" "$WORK_DIR/a.orig"
sed 's/First rule text\./First rule text, changed./' "$WORK_DIR/a.orig" > "$D/docs/a.md"
expect_red "changed fact (A)" 'R-A-1 is a changed fact'
assert_contains "dependent B is stale through its dependency" 'R-A-2: dependency R-A-1 changed'
assert_not_contains "C is not yet stale (chain stops at unchanged B)" 'R-B-1: dependency'
assert_contains "test reference to the changed fact is stale" 'test reference to R-A-1'
run accept R-A-1 R-A-2
assert_rc "accept A and B" 0
expect_green "chain cleared by accepting A and B (B unchanged, so C never became stale; accept re-records A's test reference)"

# changing B makes C stale
sed 's/Second rule text\./Second rule text, now different./' "$D/docs/a.md" > "$WORK_DIR/a.new"
cp "$WORK_DIR/a.new" "$D/docs/a.md"
expect_red "B changed" 'R-A-2 is a changed fact'
assert_contains "C stale" 'R-B-1: dependency R-A-2 changed'
run accept R-A-2 R-B-1
expect_green "chain accepted at both levels"

# whitespace-only edits keep the fingerprint
base
sed 's/First rule text\./  First   rule\ttext.  /' "$D/docs/a.md" > "$WORK_DIR/a.ws"
cp "$WORK_DIR/a.ws" "$D/docs/a.md"
expect_green "whitespace-only edit is not a change"
# a title rename is not a change
sed 's/R-A-1 — First/R-A-1 — Renamed/' "$D/docs/a.md" > "$WORK_DIR/a.rn"
cp "$WORK_DIR/a.rn" "$D/docs/a.md"
expect_green "title rename is not a change"
# CRLF line endings are accepted and keep every fingerprint
sed 's/$/\r/' "$D/docs/a.md" > "$WORK_DIR/a.crlf"
cp "$WORK_DIR/a.crlf" "$D/docs/a.md"
expect_green "CRLF file"
# the lock records each fact's kind, written by init and accept
base
case "$(cat "$D/docs/facts.lock")" in
  *'"kind": "req"'*'"kind": "info"'*|*'"kind": "info"'*'"kind": "req"'*) CASES=$((CASES + 1)) ;;
  *) OUT="$(cat "$D/docs/facts.lock")"; fail "init writes kind" "lock lacks kind entries" ;;
esac
assert_eq "lock holds one kind per fact" "4" "$(grep -c '"kind"' "$D/docs/facts.lock")"
# a kind change makes the fact stale until accepted (it changes what coverage counts)
sed '/R-A-2/{n;s/kind:[*][*] req/kind:** info/;}' "$D/docs/a.md" > "$WORK_DIR/a.k"
cp "$WORK_DIR/a.k" "$D/docs/a.md"
expect_red "req -> info is stale" "stale: R-A-2 is a kind changed fact"
run impact
assert_rc "impact on a kind change" 0
assert_contains "impact names the kind change" "R-A-2 (docs/a.md:6) [kind changed]"
assert_contains "impact shows the old and new kind" "kind: req -> info"
assert_not_contains "a kind change touches no other fact" "R-A-1 ("
run accept R-A-2
assert_rc "accept the kind change" 0
expect_green "req -> info accepted"
assert_contains "and leaves coverage 2/2" "coverage: 2/2"
case "$(cat "$D/docs/facts.lock")" in *'"kind": "info"'*) CASES=$((CASES + 1)) ;; *) fail "accept re-records kind" "no info kind" ;; esac
# body AND kind changed together: still one entry, with the kind line; a body-only change has none
base
sed '/R-A-2/{n;s/kind:[*][*] req/kind:** info/;}; s/^Second rule text\.$/Second rule text, revised./' "$D/docs/a.md" > "$WORK_DIR/a.k"
cp "$WORK_DIR/a.k" "$D/docs/a.md"
run impact
assert_contains "body+kind change is [changed]" "R-A-2 (docs/a.md:6) [changed]"
assert_contains "body+kind change shows the kind line" "kind: req -> info"
base
sed 's/^Second rule text\.$/Second rule text, revised./' "$D/docs/a.md" > "$WORK_DIR/a.k"
cp "$WORK_DIR/a.k" "$D/docs/a.md"
run impact
assert_contains "body-only change is [changed]" "R-A-2 (docs/a.md:6) [changed]"
assert_not_contains "body-only change has no kind line" "kind: req ->"
# the other direction (kind-only change, accepted and then reverted)
base
sed '/R-A-2/{n;s/kind:[*][*] req/kind:** info/;}' "$D/docs/a.md" > "$WORK_DIR/a.k"
cp "$WORK_DIR/a.k" "$D/docs/a.md"
run accept R-A-2
sed '/R-A-2/{n;s/kind:[*][*] info/kind:** req/;}' "$D/docs/a.md" > "$WORK_DIR/a.k"
cp "$WORK_DIR/a.k" "$D/docs/a.md"
expect_red "info -> req is stale" "R-A-2 is a kind changed fact"
run accept R-A-2; expect_green "info -> req accepted"
# a lock without a kind is malformed (the lock format has it)
base
sed '/"kind"/d; s/"fingerprint": \("[0-9a-f]*"\),/"fingerprint": \1/' "$D/docs/facts.lock" > "$WORK_DIR/lock.nokind"
cp "$WORK_DIR/lock.nokind" "$D/docs/facts.lock"
expect_red "lock without kind" 'kind must be "req" or "info", got undefined'
run init; expect_green "init rewrites a kind-less lock"
printf '{ "version": 1, "facts": {"R-A-1": {"fingerprint": "0123456789abcdef", "depends": {}, "kind": "maybe"}}, "tests": {} }\n' > "$D/docs/facts.lock"
expect_red "unknown kind in lock" 'kind must be "req" or "info", got "maybe"'
run init; expect_green "init repairs it"

# changed depends set (dependency added, then removed)
base
sed 's/^- [*][*]depends:[*][*] R-A-1$/- **depends:** R-A-1, I-A-3/' "$D/docs/a.md" > "$WORK_DIR/a.d"
cp "$WORK_DIR/a.d" "$D/docs/a.md"
expect_red "dependency added" 'R-A-2: dependency I-A-3 was added'
run accept R-A-2; expect_green "accepted"
sed 's/^- [*][*]depends:[*][*] R-A-1, I-A-3$/- **depends:** I-A-3/' "$D/docs/a.md" > "$WORK_DIR/a.d2"
cp "$WORK_DIR/a.d2" "$D/docs/a.md"
expect_red "dependency removed" 'R-A-2: dependency R-A-1 was removed'

# new fact
base
printf '\n### R-A-4 — Fresh\n- **kind:** info\n\nBrand new.\n' >> "$D/docs/a.md"
expect_red "new fact" 'R-A-4 is a new fact'
run accept R-A-4; expect_green "new fact accepted"

# new test reference, stale test reference, removed test reference (orphan)
base
printf 'also I-A-3 here\n' >> "$D/tests/t.test.txt"
expect_red "new test reference" 'test reference to I-A-3 (new reference)'
run accept I-A-3; expect_green "reference accepted via the fact ID"
printf 'covers R-A-1 only\n' > "$D/tests/t.test.txt"
expect_red "removed references are orphans" 'orphan: lock records a test reference to R-A-2 that no longer exists'
assert_contains "and coverage drops" 'uncovered req facts: R-A-2, R-B-1'
rm "$D/tests/t.test.txt"
printf 'covers R-A-1 and R-A-2 [R-B-1]\n' > "$D/tests/t2.test.txt"
expect_red "test file renamed leaves an orphan and a new reference" 'orphan'
run accept R-A-1 R-A-2 R-B-1 I-A-3; expect_green "renamed test file accepted"

# orphan facts
base
cp "$D/docs/b.md" "$WORK_DIR/b.orig"
rm "$D/docs/b.md"
expect_red "removed fact is an orphan" 'orphan: lock has an entry for R-B-1'
run accept R-B-1; assert_rc "accept drops the orphan" 0
expect_green "orphan cleared by accept of the named ID"
run accept R-NOT-1; assert_rc "accept of an unknown ID refuses" 1
assert_contains "names the unknown ID" 'unknown ID(s): R-NOT-1'

# accept of a not-stale fact is a no-op
base
cp "$D/docs/facts.lock" "$WORK_DIR/lock.before"
run accept R-A-1
assert_rc "accept of a clean fact" 0
assert_contains "reports no change" 'no change'
assert_eq "lock bytes unchanged" "$(cat "$WORK_DIR/lock.before")" "$(cat "$D/docs/facts.lock")"
# a refused accept writes nothing
sed 's/First rule text\./Edited./' "$D/docs/a.md" > "$WORK_DIR/a.e"; cp "$WORK_DIR/a.e" "$D/docs/a.md"
run accept R-A-1 R-NOT-1
assert_eq "refused accept leaves the lock alone" "$(cat "$WORK_DIR/lock.before")" "$(cat "$D/docs/facts.lock")"

# malformed / missing lock; init starts over
base
printf '{ "version": 2, "facts": {}, "tests": {} }\n' > "$D/docs/facts.lock"
expect_red "wrong lock version" 'lock file is malformed (version must be the integer 1'
printf 'not json' > "$D/docs/facts.lock"
expect_red "lock not JSON" 'lock file is malformed'
printf '{ "version": 1, "facts": {"R-A-1": {"fingerprint": "XYZ", "depends": {}}}, "tests": {} }\n' > "$D/docs/facts.lock"
expect_red "bad fingerprint in lock" 'not a 16-hex fingerprint'
printf '{ "version": 1, "facts": {}, "tests": {}, "extra": 1 }\n' > "$D/docs/facts.lock"
expect_red "unknown lock key" 'unknown key "extra"'
run accept R-A-1; assert_rc "accept refuses a malformed lock" 1
run init; expect_green "init starts over"
rm "$D/docs/facts.lock"
expect_red "missing lock" 'lock file is missing'
run init; expect_green "init recreates it"

# init refuses a corpus it cannot read
base
printf 'prose\n' | cat - "$D/docs/a.md" > "$WORK_DIR/a.p"; cp "$WORK_DIR/a.p" "$D/docs/a.md"
cp "$D/docs/facts.lock" "$WORK_DIR/lock.before"
run init; assert_rc "init refuses unparseable docs" 1
assert_eq "and keeps the old lock" "$(cat "$WORK_DIR/lock.before")" "$(cat "$D/docs/facts.lock")"

# custom lockPath
base
printf '{ "testPaths": ["tests"], "lockPath": "meta/x.lock" }\n' > "$D/.claude/docs-facts.json"
expect_red "lock at the old path is now missing" 'meta/x.lock: lock file is missing'
run init; expect_green "init writes the configured lockPath"
[ -f "$D/meta/x.lock" ] && CASES=$((CASES + 1)) || fail "lockPath honoured" "meta/x.lock not written"

# ---------------------------------------------------------------- moves keep links valid
base
cp "$D/docs/facts.lock" "$WORK_DIR/lock.before"
cat "$D/docs/b.md" >> "$D/docs/a.md"; rm "$D/docs/b.md"
expect_green "a fact moved to another file"
assert_eq "the lock is untouched by a move" "$(cat "$WORK_DIR/lock.before")" "$(cat "$D/docs/facts.lock")"
mkdir -p "$D/docs/sub"; cp "$D/docs/a.md" "$D/docs/sub/moved.md"; rm "$D/docs/a.md"
expect_green "all facts moved into a subdirectory"

# ---------------------------------------------------------------- coverage
base
printf 'only R-A-1 and R-A-2\n' > "$D/tests/t.test.txt"
run init
expect_red "coverage below 100" 'coverage 66.7% is below the threshold 100%; uncovered req facts: R-B-1'
printf '{ "testPaths": ["tests"], "coverageThreshold": 66.6 }\n' > "$D/.claude/docs-facts.json"
expect_green "threshold just under the figure"
printf '{ "testPaths": ["tests"], "coverageThreshold": 66.7 }\n' > "$D/.claude/docs-facts.json"
expect_red "threshold just over the figure" 'below the threshold 66.7%'
printf '{ "testPaths": ["tests"], "coverageThreshold": 0 }\n' > "$D/.claude/docs-facts.json"
expect_green "threshold 0 accepts zero coverage"

# whole-token matching
base
printf 'R-A-10 XR-A-1 R-A-1-b r-a-1 R-A-2, (R-B-1)\n' > "$D/tests/t.test.txt"
run init
expect_red "near-miss tokens do not cover" 'uncovered req facts: R-A-1'
assert_not_contains "punctuation around a token is fine" 'R-A-2,'
assert_contains "R-A-2 and R-B-1 covered" 'coverage: 2/3'
# a token naming no fact is ignored (no lock entry for it)
case "$(cat "$D/docs/facts.lock")" in *'R-A-10'*) fail "unknown token ignored" "R-A-10 reached the lock" ;; *) CASES=$((CASES + 1)) ;; esac

# empty testPaths names the key
base
printf '{}\n' > "$D/.claude/docs-facts.json"
expect_red "empty testPaths with req facts" 'set "testPaths" in .claude/docs-facts.json'
printf '{ "coverageThreshold": 0 }\n' > "$D/.claude/docs-facts.json"
run init; expect_green "empty testPaths with threshold 0"

# zero req facts passes with empty testPaths
fresh
printf '{}\n' > "$D/.claude/docs-facts.json"
printf '### I-1 — Only info\n- **kind:** info\n\nText.\n' > "$D/docs/i.md"
run init
expect_green "zero req facts"
assert_contains "reads as 100%" 'coverage: 0/0 req facts (100%)'

# docs, lock, .git and .claude are never searched even when a test path overlaps them
base
printf '{ "testPaths": ["tests", "docs", ".claude"] }\n' > "$D/.claude/docs-facts.json"
mkdir -p "$D/.claude/inner"; printf 'R-A-2\n' > "$D/.claude/inner/x.txt"
printf 'bin\0R-A-1 R-A-2 R-B-1\n' > "$D/tests/blob.bin"
printf 'only R-A-1 here\n' > "$D/tests/t.test.txt"
run init
expect_red "docs/.claude/binary files are not searched" 'uncovered req facts: R-A-2, R-B-1'

# ---------------------------------------------------------------- impact
base
run impact
assert_rc "impact on a clean corpus" 0
assert_eq "impact prints nothing when nothing is stale" "" "$OUT"
sed 's/First rule text\./Edited text./' "$D/docs/a.md" > "$WORK_DIR/a.e"; cp "$WORK_DIR/a.e" "$D/docs/a.md"
run impact
assert_rc "impact with changes still exits 0" 0
assert_contains "impact names the changed fact with file:line" 'R-A-1 (docs/a.md:1) [changed]'
assert_contains "no git history: no before text" '(no before text)'
assert_contains "after text" '    Edited text.'
assert_contains "dependent with its text" 'R-A-2 (docs/a.md:6): dependency R-A-1 changed'
assert_contains "dependent text shown" '    Second rule text.'
assert_contains "stale test reference with file:line and text" 'tests/t.test.txt:1: covers R-A-1 and R-A-2 [R-B-1]'

# before text comes from git (merge base of baseRef and HEAD)
base
(
  cd "$D"
  git init -q -b main . 2>/dev/null || git init -q .
  git config core.autocrlf false
  git add -A
  git -c user.name=t -c user.email=t@t commit -q -m base
)
sed 's/First rule text\./Edited text./' "$D/docs/a.md" > "$WORK_DIR/a.e"; cp "$WORK_DIR/a.e" "$D/docs/a.md"
printf '\n### R-A-7 — Added\n- **kind:** info\n\nNew fact body.\n' >> "$D/docs/a.md"
run impact
assert_rc "impact in a git repository" 0
assert_contains "before text from HEAD" '  before:
    First rule text.'
assert_contains "after text" '  after:
    Edited text.'
assert_contains "a new fact has no before text" 'R-A-7 (docs/a.md:'
assert_contains "new fact marker" '[new]'
# moved fact is still found by ID in the old revision
cat "$D/docs/b.md" >> "$D/docs/a.md"; rm "$D/docs/b.md"
sed 's/Third rule text\./Third, edited./' "$D/docs/a.md" > "$WORK_DIR/a.m"; cp "$WORK_DIR/a.m" "$D/docs/a.md"
run impact
assert_contains "moved fact: before text found in the other file" '    Third rule text.'
# baseRef resolving to an older commit supplies the merge-base text
(
  cd "$D"
  git add -A
  git -c user.name=t -c user.email=t@t commit -q -m second
)
run impact
assert_contains "after committing, HEAD is the fallback baseline" '    Third, edited.'
printf '{ "testPaths": ["tests"], "baseRef": "no-such-ref" }\n' > "$D/.claude/docs-facts.json"
run impact
assert_rc "unresolvable baseRef falls back to HEAD" 0
assert_contains "fallback still gives before text" '    Edited text.'

# impact refuses an unreadable corpus
base
printf 'prose\n' | cat - "$D/docs/a.md" > "$WORK_DIR/a.p"; cp "$WORK_DIR/a.p" "$D/docs/a.md"
run impact
assert_rc "impact refuses unreadable docs" 1
assert_contains "and says why" 'content outside a fact block'

# impact lists orphans
base
rm "$D/docs/b.md"
run impact
assert_contains "orphan section" 'ORPHANS'
assert_contains "orphan named" 'R-B-1 (fact gone)'

# determinism: two runs print identical output
base
sed 's/First rule text\./Edited text./' "$D/docs/a.md" > "$WORK_DIR/a.e"; cp "$WORK_DIR/a.e" "$D/docs/a.md"
run impact; FIRST="$OUT"; run impact
assert_eq "impact output is deterministic" "$FIRST" "$OUT"

# ---------------------------------------------------------------- translation (Task #743)
tr_all() { # writes a translations file covering the given IDs into $WORK_DIR/tr.json
  printf '{' > "$WORK_DIR/tr.json"
  SEP=""
  for id in "$@"; do printf '%s"%s": "RU %s"' "$SEP" "$id" "$id" >> "$WORK_DIR/tr.json"; SEP=","; done
  printf '}\n' >> "$WORK_DIR/tr.json"
}
assert_file() { # name path
  CASES=$((CASES + 1))
  [ -f "$2" ] || fail "$1" "missing file: $2"
}
assert_no_file() { # name path
  CASES=$((CASES + 1))
  [ ! -e "$2" ] || fail "$1" "unexpected path: $2"
}
printf '{}\n' > "$WORK_DIR/empty.json"
TD=docs-translated/ru

base
run translate-plan ru
assert_rc "plan on a fresh corpus" 0
assert_contains "plan header counts every fact" "4 to translate (4 listed), 0 to drop, 0 to move"
assert_contains "plan lists a fact with file and why" "FACT R-A-1 (docs/a.md) [new]"
assert_contains "plan carries the English body" "    First rule text."
assert_contains "plan lists the other file's fact" "FACT R-B-1 (docs/b.md) [new]"
run translate-plan ru; FIRST="$OUT"; run translate-plan ru
assert_eq "plan output is deterministic" "$FIRST" "$OUT"

tr_all R-A-1 R-A-2 I-A-3 R-B-1
run translate-apply ru "$WORK_DIR/tr.json"
assert_rc "apply" 0
assert_contains "apply summary" "4 translated, 0 dropped, 2 file(s) written"
assert_file "translation mirrors the source layout (a)" "$D/$TD/docs/a.md"
assert_file "translation mirrors the source layout (b)" "$D/$TD/docs/b.md"
OUT="$(cat "$D/$TD/docs/a.md")"
assert_contains "generated header present" "<!-- GENERATED by docs-facts.cjs translate-apply; language: ru; source: docs/a.md."
assert_contains "entry carries ID and title" "### R-A-1 — First"
assert_contains "entry carries the source fingerprint" "source: "
assert_contains "entry carries the translated text" "RU R-A-1"
cp "$D/$TD/docs/a.md" "$WORK_DIR/a.tr1"
run translate-plan ru
assert_contains "after apply the plan is empty" "0 to translate (0 listed), 0 to drop, 0 to move"
assert_not_contains "after apply no fact is listed" "FACT "
run translate-apply ru "$WORK_DIR/tr.json"
assert_contains "re-apply writes nothing" "0 file(s) written"
assert_eq "re-apply is idempotent on disk" "$(cat "$WORK_DIR/a.tr1")" "$(cat "$D/$TD/docs/a.md")"
expect_green "check ignores a fresh translation tree"
run init; assert_rc "init ignores the translation tree" 0

# changing one fact's body plans exactly that fact
sed 's/Second rule text\./Second, edited./' "$D/docs/a.md" > "$WORK_DIR/a.e"; cp "$WORK_DIR/a.e" "$D/docs/a.md"
run translate-plan ru
assert_contains "one changed fact planned" "1 to translate (1 listed), 0 to drop, 0 to move"
assert_contains "it is the changed one" "FACT R-A-2 (docs/a.md) [changed]"
assert_not_contains "others are not planned" "FACT R-A-1"
run init
expect_green "check stays green with a stale translation"
printf '{"R-A-2": {"title": "Vtoroe", "body": "RU edited"}}\n' > "$WORK_DIR/tr1.json"
run translate-apply ru "$WORK_DIR/tr1.json"
assert_contains "object form translated" "1 translated"
OUT="$(cat "$D/$TD/docs/a.md")"
assert_contains "translated title written" "### R-A-2 — Vtoroe"
assert_contains "untouched entries kept" "RU R-A-1"
run translate-plan ru
assert_contains "plan empty again" "0 to translate"

# deleting a fact plans its drop; deleting a whole source file removes its translation file
printf '### R-B-2 — Replacement\n- **kind:** info\n\nNew.\n' > "$D/docs/b.md"
run translate-plan ru
assert_contains "drop planned" "DROP R-B-1"
assert_contains "replacement planned as new" "FACT R-B-2 (docs/b.md) [new]"
run translate-apply ru "$WORK_DIR/empty.json"
assert_contains "drop applied" "1 dropped"
OUT="$(cat "$D/$TD/docs/b.md" 2>/dev/null || true)"
assert_not_contains "dropped fact gone from the tree" "R-B-1"
run translate-plan ru
assert_not_contains "no drop left" "DROP "
rm "$D/docs/b.md"
run translate-apply ru "$WORK_DIR/empty.json"
assert_no_file "translation of a deleted source file is removed" "$D/$TD/docs/b.md"

# moving a fact between files moves it in the translation
base
tr_all R-A-1 R-A-2 I-A-3 R-B-1
run translate-apply ru "$WORK_DIR/tr.json"
cat "$D/docs/b.md" >> "$D/docs/a.md"; rm "$D/docs/b.md"
run translate-plan ru
assert_contains "move planned" "MOVE R-B-1: docs/b.md -> docs/a.md"
assert_contains "no re-translation for a pure move" "0 to translate"
run translate-apply ru "$WORK_DIR/empty.json"
assert_rc "apply with an empty batch fixes layout" 0
assert_no_file "old translation file gone" "$D/$TD/docs/b.md"
OUT="$(cat "$D/$TD/docs/a.md")"
assert_contains "moved fact now lives in the translated a.md" "RU R-B-1"
run translate-plan ru
assert_contains "plan empty after the move" "0 to translate (0 listed), 0 to drop, 0 to move"

# chunking: translationChunk caps the listed facts, the remainder is reported
base
printf '{ "testPaths": ["tests"], "translationChunk": 2 }\n' > "$D/.claude/docs-facts.json"
run translate-plan ru
assert_contains "chunk cap applied" "4 to translate (2 listed)"
assert_contains "remainder reported" "REMAINING: 2 more"
assert_not_contains "third fact held back" "FACT R-B-1"
tr_all R-A-1 R-A-2
run translate-apply ru "$WORK_DIR/tr.json"
run translate-plan ru
assert_contains "next chunk is the rest" "2 to translate (2 listed)"
assert_contains "and it is the remaining fact" "FACT I-A-3 (docs/a.md)"

# a translation tree under a docs path is ignored by check: not parsed, not searched
base
printf '{ "testPaths": ["tests"], "translationPath": "docs/tr" }\n' > "$D/.claude/docs-facts.json"
tr_all R-A-1 R-A-2 I-A-3 R-B-1
run translate-apply ru "$WORK_DIR/tr.json"
assert_rc "apply into a tree under the docs path" 0
assert_file "tree lives under docs/" "$D/docs/tr/ru/docs/a.md"
expect_green "check ignores a translation tree under a docs path"
assert_contains "fact count unchanged" "OK: 4 facts in 2 file(s)"
# the same tree under a searched test path must not count as test references either
base
printf '{ "testPaths": ["tests"], "translationPath": "tests/tr" }\n' > "$D/.claude/docs-facts.json"
rm "$D/tests/t.test.txt"
tr_all R-A-1 R-A-2 I-A-3 R-B-1
run translate-apply ru "$WORK_DIR/tr.json"
assert_file "tree lives under tests/" "$D/tests/tr/ru/docs/a.md"
run init
expect_red "files under translationPath are not searched as tests" "below the threshold"
printf '{ "testPaths": ["tests"], "translationPath": "docs/tr", "docsPaths": ["docs/tr/ru"] }\n' > "$D/.claude/docs-facts.json"
expect_red "docsPaths inside translationPath" "lies inside translationPath"

# config validation
base
printf '{ "translationChunk": 0 }\n' > "$D/.claude/docs-facts.json"
expect_red "translationChunk below 1" "translationChunk must be an integer >= 1"
printf '{ "translationChunk": "5" }\n' > "$D/.claude/docs-facts.json"
expect_red "translationChunk wrong type" "translationChunk must be an integer >= 1"
printf '{ "translationPath": "../out" }\n' > "$D/.claude/docs-facts.json"
expect_red "translationPath escaping the repo" "translationPath entry"
printf '{ "translationPath": "." }\n' > "$D/.claude/docs-facts.json"
expect_red "translationPath is the root" "not the root itself"

# argument / input validation: nothing is written on a bad batch
base
run translate-plan; assert_rc "plan without a language" 2
run translate-plan "../x"; assert_rc "plan with a bad language" 1
assert_contains "bad language named" "must be a code like"
run translate-apply ru; assert_rc "apply without a file" 2
printf '{"R-ZZ-9": "x"}\n' > "$WORK_DIR/bad1.json"
run translate-apply ru "$WORK_DIR/bad1.json"
assert_rc "unknown ID refused" 1
assert_contains "unknown ID named" "R-ZZ-9: names no fact"
printf '{"R-A-1": "ok", "R-A-2": ""}\n' > "$WORK_DIR/bad2.json"
run translate-apply ru "$WORK_DIR/bad2.json"
assert_rc "empty body refused" 1
assert_no_file "a refused batch writes nothing" "$D/docs-translated"
printf '{"R-A-1": "line\\n### sneaky"}\n' > "$WORK_DIR/bad3.json"
run translate-apply ru "$WORK_DIR/bad3.json"
assert_rc "a heading-like line in a translation refused" 1
run translate-apply ru "$WORK_DIR/nope.json"
assert_rc "missing input file refused" 1
tr_all R-A-1
run translate-apply ru "$WORK_DIR/tr.json"
sed -i '1d' "$D/$TD/docs/a.md"
run translate-plan ru
assert_rc "a hand-broken translation file is refused" 1
assert_contains "and says to delete it" "delete it and run translate-plan again"

# a title-only rename plans exactly that fact (Reviewer thread); the lock fingerprint is not involved
base
tr_all R-A-1 R-A-2 I-A-3 R-B-1
run translate-apply ru "$WORK_DIR/tr.json"
run init
sed 's/^### R-A-2 — Second$/### R-A-2 — Second renamed/' "$D/docs/a.md" > "$WORK_DIR/a.t"; cp "$WORK_DIR/a.t" "$D/docs/a.md"
run check
assert_rc "a title rename is not stale in the lock" 0
run translate-plan ru
assert_contains "title-only rename plans one fact" "1 to translate (1 listed), 0 to drop, 0 to move"
assert_contains "marked as a title change" "FACT R-A-2 (docs/a.md) [title changed]"
assert_not_contains "no other fact planned" "FACT R-A-1"
printf '{"R-A-2": "RU R-A-2 same"}\n' > "$WORK_DIR/t1.json"
run translate-apply ru "$WORK_DIR/t1.json"
run translate-plan ru
assert_contains "after apply the plan is empty" "0 to translate (0 listed), 0 to drop, 0 to move"
OUT="$(cat "$D/$TD/docs/a.md")"
assert_contains "string form carries the renamed English title" "### R-A-2 — Second renamed"

# DROP / MOVE lines are capped by translationChunk; apply still handles all of them
base
printf '{ "testPaths": ["tests"], "translationChunk": 1 }\n' > "$D/.claude/docs-facts.json"
tr_all R-A-1 R-A-2 I-A-3 R-B-1
run translate-apply ru "$WORK_DIR/tr.json"
cat "$D/docs/b.md" >> "$D/docs/a.md"; rm "$D/docs/b.md"
sed '/^### I-A-3/,$d' "$D/docs/a.md" > "$WORK_DIR/a.d"
printf '### R-B-1 — Third\n- **kind:** req\n- **depends:** R-A-2\n\nThird rule text.\n' >> "$WORK_DIR/a.d"
cp "$WORK_DIR/a.d" "$D/docs/a.md"
run translate-plan ru
assert_contains "counts stay complete" "0 to translate (0 listed), 1 to drop, 1 to move"
printf '### R-A-1 — First\n- **kind:** req\n\nFirst rule text.\n\n### R-A-9 — Nine\n- **kind:** info\n\nNine.\n\n### R-A-8 — Eight\n- **kind:** info\n\nEight.\n' > "$D/docs/a.md"
printf '### R-B-1 — Third\n- **kind:** req\n\nThird rule text.\n' > "$D/docs/b.md"
printf '### R-C-1 — C1\n- **kind:** info\n\nC1.\n\n### R-C-2 — C2\n- **kind:** info\n\nC2.\n' > "$D/docs/c.md"
tr_all R-A-1 R-A-9 R-A-8 R-B-1 R-C-1 R-C-2
run translate-apply ru "$WORK_DIR/tr.json"
cat "$D/docs/c.md" >> "$D/docs/b.md"; rm "$D/docs/c.md"
printf '### R-A-1 — First\n- **kind:** req\n\nFirst rule text.\n' > "$D/docs/a.md"
run translate-plan ru
assert_contains "drops capped" "... and 1 more DROP"
assert_contains "header counts complete" "0 to translate (0 listed), 2 to drop, 2 to move"
assert_contains "moves capped" "... and 1 more MOVE"
run translate-apply ru "$WORK_DIR/empty.json"
assert_contains "apply handled every drop" "2 dropped"
run translate-plan ru
assert_contains "everything settled" "0 to translate (0 listed), 0 to drop, 0 to move"

# apply never deletes or overwrites anything but generated .md files
base
tr_all R-A-1 R-A-2 I-A-3 R-B-1
run translate-apply ru "$WORK_DIR/tr.json"
printf 'keep me\n' > "$D/$TD/README.txt"
rm "$D/docs/b.md"
run translate-apply ru "$WORK_DIR/empty.json"
assert_file "a foreign file under the language dir survives" "$D/$TD/README.txt"
assert_no_file "the orphaned generated file is removed" "$D/$TD/docs/b.md"
assert_no_file "no temp file left behind" "$D/$TD/docs/a.md.tmp-$$"

# ---------------------------------------------------------------- consistency scopes and packs (#742)
fresh
mkdir -p "$D/docs/auth" "$D/docs/billing/sub"
printf '### R-ROOT-1 — Root\n- **kind:** req\n\nRoot rule.\n' > "$D/docs/root.md"
printf '### R-AU-1 — Auth one\n- **kind:** req\n\nAuth one text.\n\n### R-AU-2 — Auth two\n- **kind:** info\n- **depends:** R-AU-1\n\nAuth two text.\n' > "$D/docs/auth/a.md"
printf '### R-BI-1 — Bill one\n- **kind:** req\n- **depends:** R-AU-2\n\nBill one text.\n' > "$D/docs/billing/b.md"
printf '### R-BI-2 — Bill nested\n- **kind:** req\n\nBill nested text.\n' > "$D/docs/billing/sub/c.md"
run scopes
assert_rc "scopes ok" 0
assert_contains "root files form a scope of their own" "docs	1 file(s)	1 fact(s)	1 pack(s)"
assert_contains "first-level folder scope" "docs/auth	1 file(s)	2 fact(s)	1 pack(s)"
assert_contains "nested folder belongs to its first-level scope" "docs/billing	2 file(s)	2 fact(s)	1 pack(s)"
assert_not_contains "no scope for a nested folder" "docs/billing/sub"
run scopes extra; assert_rc "scopes with an argument" 2

# pack: neighbours in both directions, marked as context
run pack docs/auth
assert_rc "pack ok" 0
assert_contains "pack header" "PACK docs/auth: 2 fact(s), 1 context fact(s)"
assert_contains "pack holds scope facts" "### R-AU-1 — Auth one"
assert_contains "pack holds bodies" "Auth two text."
assert_contains "dependent from another scope is context" "- **context:** docs/billing/b.md; depends on R-AU-2"
assert_not_contains "unrelated fact is absent" "R-ROOT-1"
run pack docs/billing
assert_contains "dependency from another scope is context" "- **context:** docs/auth/a.md; dependency of R-BI-1"
assert_contains "context section marker" "CONTEXT (outside this pack"
run pack docs/billing; FIRST="$OUT"; run pack docs/billing
assert_eq "pack output is deterministic" "$FIRST" "$OUT"
run pack docs/nope; assert_rc "unknown scope" 1; assert_contains "unknown scope named" 'unknown scope "docs/nope"'
run pack; assert_rc "pack without scope" 2
run pack docs/auth --part 2; assert_rc "part beyond the count" 1

# oversized scope is split by file, never inside a file
fresh
printf '{ "testPaths": ["tests"], "consistency": { "maxFactsPerPack": 2 } }\n' > "$D/.claude/docs-facts.json"
mkdir -p "$D/docs/big"
printf '### R-X-1 — One\n- **kind:** req\n\nOne.\n\n### R-X-2 — Two\n- **kind:** req\n\nTwo.\n' > "$D/docs/big/a.md"
printf '### R-X-3 — Three\n- **kind:** req\n- **depends:** R-X-1\n\nThree.\n' > "$D/docs/big/b.md"
printf '### R-X-4 — Four\n- **kind:** req\n\nFour.\n\n### R-X-5 — Five\n- **kind:** req\n\nFive.\n\n### R-X-6 — Six\n- **kind:** req\n\nSix.\n' > "$D/docs/big/c.md"
run scopes
assert_contains "oversized scope is split" "docs/big	3 file(s)	6 fact(s)	3 pack(s)"
run pack docs/big; assert_rc "split scope needs --part" 1; assert_contains "part hint" "--part 1..3"
run pack docs/big --part 1
assert_contains "part 1 holds the first file" "R-X-2"
assert_not_contains "part 1 stops at the file boundary" "FILE docs/big/b.md"
run pack docs/big --part 2
assert_contains "part 2 header" "PACK docs/big part 2/3: 1 fact(s), 1 context fact(s)"
assert_contains "same-scope fact in another part is context" "- **context:** docs/big/a.md; dependency of R-X-3"
run pack docs/big --part 3
assert_contains "an over-cap file is a pack of its own" "R-X-6"
assert_not_contains "and holds no other file's facts" "FILE docs/big/b.md"

# context cap: a hub fact with more dependents than maxContextFacts
fresh
printf '{ "testPaths": ["tests"], "consistency": { "maxContextFacts": 2 } }\n' > "$D/.claude/docs-facts.json"
mkdir -p "$D/docs/hub" "$D/docs/spoke"
printf '### R-H-1 — Hub\n- **kind:** req\n\nHub.\n' > "$D/docs/hub/h.md"
printf '### R-S-1 — S1\n- **kind:** req\n- **depends:** R-H-1\n\nS1.\n\n### R-S-2 — S2\n- **kind:** req\n- **depends:** R-H-1\n\nS2.\n\n### R-S-3 — S3\n- **kind:** req\n- **depends:** R-H-1\n\nS3.\n\n### R-S-4 — S4\n- **kind:** req\n- **depends:** R-H-1\n\nS4.\n' > "$D/docs/spoke/s.md"
run pack docs/hub
assert_rc "capped pack ok" 0
assert_contains "context count equals the cap" "PACK docs/hub: 1 fact(s), 2 context fact(s)"
assert_contains "truncation line" "CONTEXT truncated: 2 of 4 shown; omitted: R-S-3, R-S-4"
assert_contains "first IDs in order are shown" "### R-S-2 — S2"
assert_not_contains "omitted facts carry no body" "S3."
run pack docs/hub; FIRST="$OUT"; run pack docs/hub
assert_eq "capped pack is deterministic" "$FIRST" "$OUT"
run pack docs/spoke
assert_not_contains "no truncation line when nothing is cut" "CONTEXT truncated"

# over-cap single file: scopes and pack refuse, naming the file
fresh
mkdir -p "$D/docs/m"
printf '{ "testPaths": ["tests"], "limits": { "factsPerFile": 1 } }\n' > "$D/.claude/docs-facts.json"
printf '### R-M-1 — One\n- **kind:** req\n\nOne.\n\n### R-M-2 — Two\n- **kind:** req\n\nTwo.\n' > "$D/docs/m/big.md"
run scopes; assert_rc "scopes refuses a limit error" 1; assert_contains "scopes names the file" "docs/m/big.md"
run pack docs/m; assert_rc "pack refuses a limit error" 1; assert_contains "pack names the file" "docs/m/big.md"
printf '### R-M-1 — One\n- **kind:** req\n\nOne.\n' > "$D/docs/m/big.md"
run scopes; assert_rc "scopes passes once within limits" 0

# consistency config validation
fresh; printf '{ "consistency": { "maxFactsPerPack": 0 } }\n' > "$D/.claude/docs-facts.json"
printf '### R-Y-1 — Y\n- **kind:** req\n\nY.\n' > "$D/docs/y.md"
run scopes; assert_rc "maxFactsPerPack 0 rejected" 1; assert_contains "maxFactsPerPack message" "consistency.maxFactsPerPack must be an integer >= 1"
printf '{ "consistency": { "maxContextFacts": 0 } }\n' > "$D/.claude/docs-facts.json"
run scopes; assert_rc "maxContextFacts 0 rejected" 1; assert_contains "maxContextFacts message" "consistency.maxContextFacts must be an integer >= 1"
printf '{ "consistency": { "bogus": 1 } }\n' > "$D/.claude/docs-facts.json"
run scopes; assert_rc "unknown consistency key rejected" 1; assert_contains "unknown consistency key named" 'consistency.bogus'
printf '{ "consistency": 5 }\n' > "$D/.claude/docs-facts.json"
run scopes; assert_contains "consistency must be an object" "consistency must be an object"
printf '{}\n' > "$D/.claude/docs-facts.json"
run scopes; assert_rc "defaults give a scope" 0

# ---------------------------------------------------------------- search: toc / find / show
fresh
mkdir -p "$D/docs/auth" "$D/docs/billing"
printf '### R-AU-1 — Login rule\n- **kind:** req\n\nA user logs in with a password.\n\n### R-AU-2 — Session\n- **kind:** req\n- **depends:** R-AU-1\n\nA session ends after one hour.\n' > "$D/docs/auth/a.md"
printf '### R-BI-1 — Invoice\n- **kind:** req\n- **depends:** R-AU-2\n\nAn invoice lists the Login of the payer.\n\n### I-BI-2 — Money\n- **kind:** info\n- **depends:** R-BI-1, R-AU-1\n\nAmounts are in cents.\n' > "$D/docs/billing/b.md"
printf '### R-A0-1 — Root\n- **kind:** info\n\nLogin is optional at the root.\n' > "$D/docs/root.md"

# toc: areas -> files -> IDs and titles, no bodies
run toc
assert_rc "toc ok" 0
assert_contains "toc area line" "AREA docs/auth (1 file(s), 2 fact(s))"
assert_contains "toc file line" "  FILE docs/auth/a.md"
assert_contains "toc fact line" "    R-AU-2 — Session"
assert_not_contains "toc has no bodies" "A session ends"
assert_not_contains "toc is not truncated by default" "TOC truncated"
run toc; FIRST="$OUT"; run toc
assert_eq "toc is deterministic" "$FIRST" "$OUT"
run toc docs/billing
assert_contains "toc of one area" "I-BI-2 — Money"
assert_not_contains "toc of one area omits others" "R-AU-1"
run toc docs/nope; assert_rc "toc unknown area" 1; assert_contains "toc unknown area named" 'unknown area "docs/nope"'
run toc a b; assert_rc "toc with two arguments" 2
# toc cap: truncated, the line says how to narrow and names the cut areas
printf '{ "search": { "maxTocLines": 4 } }\n' > "$D/.claude/docs-facts.json"
run toc
assert_rc "capped toc ok" 0
assert_contains "truncation line" 'TOC truncated: 4 of 11 lines shown; narrow with "toc <area>"; areas cut: docs/auth, docs/billing'
assert_not_contains "lines past the cap are cut" "R-BI-1"
run toc docs
assert_not_contains "a small area fits the cap" "TOC truncated"
printf '{}\n' > "$D/.claude/docs-facts.json"

# find: all words, case-insensitive, title hits first then ID
run find login
assert_rc "find ok" 0
assert_contains "find header" 'FIND "login": 3 match(es), 3 shown'
assert_eq "find ranks title hits first, then by ID" "R-AU-1 — Login rule (docs/auth/a.md:1)" "$(printf '%s\n' "$OUT" | sed -n 2p)"
assert_eq "find body hits follow in ID order" "R-A0-1 — Root (docs/root.md:1)" "$(printf '%s\n' "$OUT" | sed -n 3p)"
run find LOGIN payer
assert_contains "all words must match, any case" "1 match(es)"
assert_contains "the matching fact is listed" "R-BI-1 — Invoice"
run find login nothinghere
assert_contains "no match" "0 match(es), 0 shown"
assert_rc "no match is still success" 0
run find; assert_rc "find without words" 2
run find ""; assert_rc "find with an empty word" 2; assert_contains "empty word named" "must not be empty"
run find login "  "; assert_rc "find with a whitespace word" 2
run find login; FIRST="$OUT"; run find login
assert_eq "find is deterministic" "$FIRST" "$OUT"
printf '{ "search": { "maxResults": 2 } }\n' > "$D/.claude/docs-facts.json"
run find login
assert_contains "capped header" 'FIND "login": 3 match(es), 2 shown'
assert_contains "more-results line" "... 1 more result(s); add words to narrow"
assert_not_contains "result past the cap is cut" "R-BI-1"
printf '{}\n' > "$D/.claude/docs-facts.json"

# show: the fact, dependencies to depth N each once, direct dependents by ID
run show R-BI-1
assert_rc "show ok" 0
assert_contains "show heading" "FACT R-BI-1 — Invoice (docs/billing/b.md:1)"
assert_contains "show kind" "- **kind:** req"
assert_contains "show depends" "- **depends:** R-AU-2"
assert_contains "show body" "An invoice lists the Login of the payer."
assert_not_contains "depth 0 shows no dependency" "DEPENDENCY"
assert_contains "dependents by ID only" "DEPENDENTS (direct): I-BI-2"
assert_not_contains "dependents carry no body" "Amounts are in cents."
run show R-BI-1 --deps 1
assert_contains "depth 1 shows the direct dependency" "DEPENDENCY (depth 1) R-AU-2 — Session (docs/auth/a.md:6)"
assert_not_contains "depth 1 stops there" "R-AU-1 — Login rule"
run show R-BI-1 --deps 2
assert_contains "depth 2 reaches further" "DEPENDENCY (depth 2) R-AU-1 — Login rule"
run show I-BI-2 --deps 3
assert_eq "each dependency once (diamond)" "1" "$(printf '%s\n' "$OUT" | grep -c 'R-AU-1 — Login rule')"
assert_contains "no dependents" "DEPENDENTS (direct): none"
run show R-AU-1; assert_contains "dependents sorted" "DEPENDENTS (direct): I-BI-2, R-AU-2"
run show R-AU-1; FIRST="$OUT"; run show R-AU-1
assert_eq "show is deterministic" "$FIRST" "$OUT"
run show R-NOPE-1; assert_rc "show unknown ID" 1; assert_contains "unknown ID named" 'unknown fact "R-NOPE-1"'
run show; assert_rc "show without ID" 2
run show R-AU-1 --deps; assert_rc "--deps without a value" 2
run show R-AU-1 --deps x; assert_rc "--deps not an integer" 2
run show R-AU-1 R-AU-2; assert_rc "show with two IDs" 2
run show R-BI-1 --deps 4
assert_rc "--deps over the config max" 1
assert_contains "max named" "search.maxDepth = 3"
printf '{ "search": { "maxDepth": 4 } }\n' > "$D/.claude/docs-facts.json"
run show R-BI-1 --deps 4; assert_rc "raised maxDepth allows it" 0
printf '{ "search": { "maxResults": 1 } }\n' > "$D/.claude/docs-facts.json"
run show I-BI-2 --deps 2
assert_not_contains "dependencies past the cap are cut" "DEPENDENCY (depth 2)"
assert_contains "dependency cap line" "more dependenc(ies) not shown"
run show R-AU-1
assert_contains "dependents cap" "DEPENDENTS (direct): I-BI-2, ... (1 more)"
printf '{}\n' > "$D/.claude/docs-facts.json"

# search refuses an unreadable corpus, and works without a lock
printf '### R-BAD-1 — Bad\nno kind line\n' > "$D/docs/bad.md"
run find login; assert_rc "find refuses a structure error" 1; assert_contains "find names the file" "docs/bad.md"
run toc; assert_rc "toc refuses a structure error" 1
run show R-AU-1; assert_rc "show refuses a structure error" 1
rm "$D/docs/bad.md"
run find login; assert_rc "search needs no lock" 0

# search config validation
for KV in 'maxTocLines' 'maxResults' 'maxDepth'; do
  printf '{ "search": { "%s": 0 } }\n' "$KV" > "$D/.claude/docs-facts.json"
  run toc; assert_rc "search.$KV 0 rejected" 1; assert_contains "search.$KV message" "search.$KV must be an integer >= 1"
done
printf '{ "search": { "bogus": 1 } }\n' > "$D/.claude/docs-facts.json"
run toc; assert_rc "unknown search key rejected" 1; assert_contains "unknown search key named" 'search.bogus'
printf '{ "search": 5 }\n' > "$D/.claude/docs-facts.json"
run toc; assert_contains "search must be an object" "search must be an object"
printf '{}\n' > "$D/.claude/docs-facts.json"
run toc; assert_rc "defaults give a toc" 0

# ---------------------------------------------------------------- assets: design mockups (Task #750)
# write_a: docs/a.md with an optional extra metadata line (argument 1) directly after R-A-1's kind line.
write_a() {
  {
    printf '### R-A-1 — First\n- **kind:** req\n'
    # $1, when given, is one metadata item written as "assets: <entries>"; it goes into the list, before the blank line
    [ -z "$1" ] || printf -- '- **%s:**%s\n' "${1%%:*}" "${1#*:}"
    printf '\nFirst rule text.\n\n### R-A-2 — Second\n- **kind:** req\n- **depends:** R-A-1\n\nSecond rule text.\n\n### I-A-3 — Background\n- **kind:** info\n\nSome background.\n'
  } > "$D/docs/a.md"
}
# fhash: first 16 hex of the SHA-256 of a file's raw bytes, computed independently of the script.
fhash() {
  node -e 'const c=require("crypto"),fs=require("fs");process.stdout.write(c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex").slice(0,16))' "$1"
}
# lockkeys: the sorted keys of one fact's lock entry.
lockkeys() {
  node -e 'const l=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(Object.keys(l.facts[process.argv[2]]).join(","))' "$D/docs/facts.lock" "$1"
}
URL1='https://www.figma.com/file/abc/x'
# assetbase: the standard corpus, R-A-1 carrying a repo-file asset and an external link, then init.
assetbase() {
  base
  mkdir -p "$D/docs/assets"
  printf 'MOCK\000\r\nv1\000' > "$D/docs/assets/m.png"
  printf 'MOCK2\000v1' > "$D/docs/assets/n.png"
  write_a "assets: docs/assets/m.png, $URL1"
  run init
}

assetbase
assert_rc "assetbase init" 0
expect_green "asset corpus"
H_M="$(fhash "$D/docs/assets/m.png")"
LOCK_TEXT="$(cat "$D/docs/facts.lock")"
OUT="$LOCK_TEXT"
assert_contains "lock records the raw-bytes hash of the repo asset" "\"docs/assets/m.png\": \"$H_M\""
assert_not_contains "lock never records an external link" "figma"
assert_eq "an asset-bearing fact's entry carries assets" "assets,depends,fingerprint,kind" "$(lockkeys R-A-1)"
assert_eq "a fact without assets has no assets key" "depends,fingerprint,kind" "$(lockkeys R-A-2)"
run check; assert_contains "asset facts count as ordinary facts" "OK: 4 facts in 2 file(s)"

# show prints the entries as written (links included); a fact without any prints no line.
run show R-A-1
assert_rc "show an asset fact" 0
assert_contains "show prints assets" "- **assets:** docs/assets/m.png, $URL1"
run show R-A-2
assert_not_contains "show prints no assets line for a fact without any" "- **assets:**"

# ---- parse rules: each defect red with its message, then green again
bad_assets() { # name line needle
  write_a "$2"
  expect_red "$1" "$3"
  assert_contains "$1 names file and line" "docs/a.md:3:"
}
bad_assets "assets: empty value" "assets:" "assets: has an empty value"
bad_assets "assets: empty entry" "assets: docs/assets/m.png,, docs/assets/n.png" "assets: has an empty entry"
bad_assets "assets: trailing comma" "assets: docs/assets/m.png," "assets: has an empty entry"
bad_assets "assets: duplicate path" "assets: docs/assets/m.png, docs/assets/m.png" "assets: lists docs/assets/m.png more than once"
bad_assets "assets: duplicate path after normalisation" "assets: docs/assets/m.png, docs/assets/./m.png" "more than once"
bad_assets "assets: duplicate link" "assets: $URL1, $URL1" "more than once"
bad_assets "assets: unsupported scheme" "assets: ftp://host/file.png" "unsupported scheme"
bad_assets "assets: backslash path" 'assets: docs\assets\m.png' 'must use "/" separators'
bad_assets "assets: absolute path" "assets: /etc/passwd" "repo-root-relative"
bad_assets "assets: escaping path" "assets: ../outside.png" "repo-root-relative"
bad_assets "assets: directory entry" "assets: docs/assets/" "names a directory"
bad_assets "assets: link with whitespace" "assets: https://host/a b" "not a usable link"
bad_assets "assets: bare scheme" "assets: https://" "not a usable link"
write_a "assets: docs/assets/m.png, $URL1"
expect_green "assets parse errors undone"

# position: after kind, after depends when present; anything else is out of position.
cat > "$D/docs/a.md" <<'EOF'
### R-A-1 — First
- **kind:** req
- **assets:** docs/assets/m.png

First rule text.

### R-A-2 — Second
- **kind:** req
- **assets:** docs/assets/n.png
- **depends:** R-A-1

Second rule text.

### I-A-3 — Background
- **kind:** info

Some background.
EOF
expect_red "assets before depends is out of position" 'metadata item out of position'
cat > "$D/docs/a.md" <<'EOF'
### R-A-1 — First
- **kind:** req
- **assets:** docs/assets/m.png
- **assets:** docs/assets/n.png

First rule text.

### R-A-2 — Second
- **kind:** req
- **depends:** R-A-1

Second rule text.

### I-A-3 — Background
- **kind:** info

Some background.
EOF
expect_red "a repeated assets line is out of position" 'metadata item out of position'
cat > "$D/docs/a.md" <<'EOF'
### R-A-1 — First
- **assets:** docs/assets/m.png
- **kind:** req

First rule text.

### R-A-2 — Second
- **kind:** req
- **depends:** R-A-1

Second rule text.

### I-A-3 — Background
- **kind:** info

Some background.
EOF
expect_red "assets before kind" 'must be "- **kind:** req" or "- **kind:** info"'
cat > "$D/docs/a.md" <<'EOF'
### R-A-1 — First
kind: req
assets: docs/assets/m.png

First rule text.

### R-A-2 — Second
- **kind:** req
- **depends:** R-A-1

Second rule text.

### I-A-3 — Background
- **kind:** info

Some background.
EOF
expect_red "the old bare metadata shape is refused, naming the new shape" 'write the metadata as a bold-key list ("- **kind:** req"'
# once the body started, an assets item is ordinary text and defines nothing
cat > "$D/docs/a.md" <<'EOF'
### R-A-1 — First
- **kind:** req

First rule text.
- **assets:** docs/assets/does-not-exist.png

### R-A-2 — Second
- **kind:** req
- **depends:** R-A-1

Second rule text.

### I-A-3 — Background
- **kind:** info

Some background.
EOF
run init
run check
assert_rc "an assets item in the body is body text" 0
assert_eq "a body line defines no assets" "depends,fingerprint,kind" "$(lockkeys R-A-1)"
write_a "assets: docs/assets/m.png, $URL1"
run init

# ---- repo files are checked: missing / not a file / governed doc / lock
rm "$D/docs/assets/m.png"
expect_red "missing asset file" "docs/a.md:3: fact R-A-1: asset docs/assets/m.png does not exist as a file"
run init; assert_rc "init refuses a missing asset" 1; assert_contains "init names the asset" "docs/assets/m.png"
run accept R-A-1; assert_rc "accept refuses a missing asset" 1; assert_contains "accept names the asset" "docs/assets/m.png"
run impact; assert_rc "impact refuses a missing asset" 1; assert_contains "impact names the asset" "docs/assets/m.png"
run show R-A-1; assert_rc "search still works with a missing asset" 0
mkdir "$D/docs/assets/m.png"
expect_red "a directory is not an asset file" "does not exist as a file"
rmdir "$D/docs/assets/m.png"
printf 'MOCK\000\r\nv1\000' > "$D/docs/assets/m.png"
expect_green "asset file restored"
write_a "assets: docs/b.md"
expect_red "an asset naming a governed docs file" "is a governed docs file or the lock"
write_a "assets: docs/facts.lock"
expect_red "an asset naming the lock" "is a governed docs file or the lock"
write_a "assets: docs/assets/m.png, $URL1"
expect_green "assets restored"

# ---- a changed asset file makes the fact, its dependents and its test references stale until accepted
H_OLD="$(fhash "$D/docs/assets/m.png")"
printf 'MOCK\000\r\nv2\000' > "$D/docs/assets/m.png"
H_NEW="$(fhash "$D/docs/assets/m.png")"
[ "$H_OLD" != "$H_NEW" ] || { echo "ERROR: fixture hashes must differ" >&2; exit 1; }
expect_red "changed asset file" "asset docs/assets/m.png changed ($H_OLD -> $H_NEW)"
assert_contains "the fact itself is stale" "stale: R-A-1:"
assert_contains "its dependent is stale" "stale: R-A-2: dependency R-A-1 changed"
assert_contains "its test reference is stale" "test reference to R-A-1"
assert_not_contains "the chain stops at the dependent, as for a body change" "stale: R-B-1"
run impact
assert_rc "impact on a changed asset" 0
assert_contains "impact lists the fact" "R-A-1 (docs/a.md:1): asset docs/assets/m.png changed ($H_OLD -> $H_NEW)"
assert_contains "impact lists the dependent" "R-A-2 (docs/a.md:"
assert_contains "impact lists the test reference" "STALE TEST REFERENCES"
run accept R-A-1
assert_rc "accept the asset-stale fact" 0
run check
assert_rc "dependents stay stale after accepting only the fact" 1
assert_contains "dependent still stale" "stale: R-A-2: dependency R-A-1 changed"
assert_not_contains "fact re-recorded" "stale: R-A-1:"
assert_not_contains "test reference re-recorded" "test reference to R-A-1"
run accept R-A-2
expect_green "accepted fact and dependent"
OUT="$(cat "$D/docs/facts.lock")"
assert_contains "accept re-records the new asset hash" "\"docs/assets/m.png\": \"$H_NEW\""
# putting the old bytes back is a change again (against the new lock), and accept clears it
printf 'MOCK\000\r\nv1\000' > "$D/docs/assets/m.png"
expect_red "reverting the asset is a change too" "asset docs/assets/m.png changed ($H_NEW -> $H_OLD)"
run accept R-A-1 R-A-2
expect_green "accepted again"

# a body change together with an asset change shows both in impact
printf 'MOCK\000\r\nv3\000' > "$D/docs/assets/m.png"
sed 's/First rule text\./First rule text, revised./' "$D/docs/a.md" > "$D/docs/a.md.new" && mv "$D/docs/a.md.new" "$D/docs/a.md"
run impact
assert_contains "changed fact listed" "R-A-1 (docs/a.md:1) [changed]"
assert_contains "its asset change listed too" "  asset docs/assets/m.png changed ("
expect_red "body and asset change" "R-A-1 is a changed fact (asset docs/assets/m.png changed ("
run accept R-A-1 R-A-2
expect_green "body and asset change accepted"

# ---- the asset set: added, removed, replaced
write_a "assets: docs/assets/m.png, docs/assets/n.png, $URL1"
expect_red "an asset added" "asset docs/assets/n.png was added ($(fhash "$D/docs/assets/n.png"))"
run accept R-A-1 R-A-2; expect_green "added asset accepted"
write_a "assets: docs/assets/n.png"
expect_red "an asset removed" "asset docs/assets/m.png was removed (was $(fhash "$D/docs/assets/m.png"))"
run impact; assert_contains "impact lists the removed asset" "asset docs/assets/m.png was removed"
run accept R-A-1 R-A-2; expect_green "removed asset accepted"
write_a "assets: docs/assets/m.png"
expect_red "an asset replaced by another" "asset docs/assets/m.png was added"
assert_contains "the replaced one is listed as removed" "asset docs/assets/n.png was removed"
run accept R-A-1 R-A-2; expect_green "replaced asset accepted"
# the last repo asset dropped: the lock entry loses its assets key again
write_a ""
expect_red "all assets removed" "asset docs/assets/m.png was removed"
run accept R-A-1 R-A-2; expect_green "no assets accepted"
assert_eq "an entry without assets has no assets key again" "depends,fingerprint,kind" "$(lockkeys R-A-1)"

# ---- external links are recorded, never fetched, hashed or stale
write_a "assets: $URL1"
run init
expect_green "link-only fact"
assert_eq "a link-only fact has no assets key in the lock" "depends,fingerprint,kind" "$(lockkeys R-A-1)"
write_a "assets: https://unreachable.invalid:1/other-design, http://127.0.0.1:1/never-fetched"
expect_green "changing, adding and replacing links is never stale and never fetched"
run impact; assert_rc "impact has nothing for links" 0; assert_eq "impact is empty for a link change" "" "$OUT"
run show R-A-1
assert_contains "show lists links" "- **assets:** https://unreachable.invalid:1/other-design, http://127.0.0.1:1/never-fetched"
run accept R-A-1
assert_eq "accepting a link-only change leaves the lock unchanged" "depends,fingerprint,kind" "$(lockkeys R-A-1)"

# ---- asset files are never searched as tests, and never parsed as docs, wherever they lie
cat > "$D/docs/c.md" <<'EOF'
### R-C-1 — Mockup-backed rule
- **kind:** req
- **assets:** tests/assets/c.svg

Rule that has a mockup under the tests directory.
EOF
mkdir -p "$D/tests/assets"
printf '<svg><!-- R-C-1 --></svg>\n' > "$D/tests/assets/c.svg"
run init
run check
assert_rc "an asset under testPaths is not a test" 1
assert_contains "the fact stays uncovered" "uncovered req facts: R-C-1"
OUT="$(cat "$D/docs/facts.lock")"
assert_not_contains "the asset is no test reference in the lock" "tests/assets/c.svg\": {"
# the same file, no longer an asset, IS searched: the differential that proves the exclusion is the cause
printf '### R-C-1 — Mockup-backed rule\n- **kind:** req\n\nRule that has a mockup under the tests directory.\n' > "$D/docs/c.md"
run init
expect_green "the same file as a plain test file covers the fact"
cat > "$D/docs/c.md" <<'EOF'
### R-C-1 — Mockup-backed rule
- **kind:** req
- **assets:** tests/assets/c.svg

Rule that has a mockup under the tests directory.
EOF
run init
printf 'covers R-C-1\n' > "$D/tests/c.test.txt"
run init
expect_green "a real test covers the asset-backed fact"
# a text asset that looks like a facts file is not parsed as docs (outside the docs path it is simply not governed)
mkdir -p "$D/assets-outside"
printf '### not a fact\nfree text\n' > "$D/assets-outside/notes.txt"
printf '### R-C-1 — Mockup-backed rule\n- **kind:** req\n- **assets:** tests/assets/c.svg, assets-outside/notes.txt\n\nRule that has a mockup under the tests directory.\n' > "$D/docs/c.md"
run init
expect_green "a non-markdown asset with heading-like text is never parsed"
# a changed asset under the tests directory makes the fact stale like any other
printf '<svg><!-- R-C-1 changed --></svg>\n' > "$D/tests/assets/c.svg"
expect_red "a changed asset under testPaths" "asset tests/assets/c.svg changed"
run accept R-C-1; expect_green "accepted"

# ---- lock validation of the new field
base_lock_assets() { # json value for facts.R-A-1.assets
  assetbase
  write_a "assets: docs/assets/m.png"
  run init
  node -e 'const fs=require("fs");const f=process.argv[1];const l=JSON.parse(fs.readFileSync(f,"utf8"));l.facts["R-A-1"].assets=JSON.parse(process.argv[2]);fs.writeFileSync(f,JSON.stringify(l,null,2)+"\n")' "$D/docs/facts.lock" "$1"
}
base_lock_assets '"x"'
expect_red "lock assets not an object" "facts.R-A-1.assets must be an object"
base_lock_assets '["docs/assets/m.png"]'
expect_red "lock assets an array" "facts.R-A-1.assets must be an object"
base_lock_assets '{"docs/assets/m.png":"zz"}'
expect_red "lock asset hash malformed" "facts.R-A-1.assets.docs/assets/m.png is not a 16-hex fingerprint"
base_lock_assets '{"":"0123456789abcdef"}'
expect_red "lock asset with an empty path" "empty path key"
base_lock_assets '{"docs/assets/m.png":"0123456789abcdef"}'
expect_red "lock asset hash that differs from the file" "asset docs/assets/m.png changed (0123456789abcdef"
run init; expect_green "init starts over from a bad lock"

# ---------------------------------------------------------------- mention implies depends, cycles allowed
# All fixtures here are `info` facts, so coverage never enters the problem counts.
put() { # file under docs/, content on stdin
  cat > "$D/docs/$1"
}

# VEN-STK-7: a body mention of an existing fact must be listed in depends
fresh
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.

### I-M-2 — Two
- **kind:** info

First line.
Second line builds on I-M-1, twice: I-M-1.
EOF
run init; assert_rc "init is not blocked by a missing mention" 0
expect_red "mention missing from depends" 'docs/m.md:10: fact I-M-2 mentions I-M-1 in its body but does not list it in depends'
assert_eq "the mention is reported once, as the only problem" "1" "$(problem_count)"
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.

### I-M-2 — Two
- **kind:** info
- **depends:** I-M-1

First line.
Second line builds on I-M-1, twice: I-M-1.
EOF
expect_red "adding the entry makes the fact stale until accepted" 'I-M-2: dependency I-M-1 was added'
assert_not_contains "no mention problem remains" 'mentions I-M-1'
run accept I-M-2; expect_green "mention recorded in depends"
# a code span counts like any other text; two missing IDs are two problems, each named
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.

### I-M-2 — Two
- **kind:** info

Uses the identifier `I-M-1` in code.

### I-M-3 — Three
- **kind:** info

Names (I-M-1) and I-M-2.
EOF
run init
expect_red "mention inside a code span" 'docs/m.md:9: fact I-M-2 mentions I-M-1'
assert_contains "second fact, first missing ID" 'docs/m.md:14: fact I-M-3 mentions I-M-1'
assert_contains "second fact, second missing ID" 'docs/m.md:14: fact I-M-3 mentions I-M-2'
assert_eq "three missing entries are three problems" "3" "$(problem_count)"
# a mention that sits in a different file is found too, and a title is not the body
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.
EOF
put n.md <<'EOF'
### I-N-1 — About I-M-1 in the title only
- **kind:** info

Another file names I-M-1.
EOF
run init
expect_red "mention across files" 'docs/n.md:4: fact I-N-1 mentions I-M-1'
assert_eq "the title mention adds no problem" "1" "$(problem_count)"

# VEN-STK-11: a missing mention is reported by check alone: impact, accept and init keep working, so the missing
# entries can be added and accepted fact by fact (contract: what stops the lock commands).
fresh
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.

### I-M-2 — Two
- **kind:** info

Builds on I-M-1.
EOF
run init; assert_rc "init with a missing mention" 0
sed 's/^Plain text\.$/Plain text, revised./' "$D/docs/m.md" > "$WORK_DIR/m.new"
cp "$WORK_DIR/m.new" "$D/docs/m.md"
run check
assert_rc "check is red" 1
assert_contains "check reports the mention" 'docs/m.md:9: fact I-M-2 mentions I-M-1'
assert_contains "check also reports the stale fact" 'I-M-1 is a changed fact'
run impact
assert_rc "impact works with a missing mention" 0
assert_contains "impact delivers the parcel" 'I-M-1 (docs/m.md:1) [changed]'
assert_not_contains "impact does not report the mention" 'mentions'
run accept I-M-1
assert_rc "accept works with a missing mention" 0
assert_contains "accept confirms" 'accepted: I-M-1'
run check
assert_eq "only the mention is left for check" "1" "$(problem_count)"
assert_contains "and it is the mention" 'fact I-M-2 mentions I-M-1'
run init; assert_rc "init works again with a missing mention" 0
sed '/^### I-M-2/{n;s/$/\n- **depends:** I-M-1/;}' "$D/docs/m.md" > "$WORK_DIR/m.fix"
cp "$WORK_DIR/m.fix" "$D/docs/m.md"
run accept I-M-2; expect_green "entry added and accepted"

# VEN-STK-11, the refusal half: on a corpus they cannot read reliably init, impact and accept refuse
# (exit 1) and leave the lock as it was. A depends entry naming no fact and a duplicate ID are two of
# the causes; the parser-violation and asset causes are pinned by the cases that refuse a free-standing
# heading and a missing asset above.
refuses() { # name: init, impact and accept I-M-1 each refuse and the lock stays byte-identical
  before="$(cat "$D/docs/facts.lock")"
  run init; assert_rc "$1: init refuses" 1; assert_contains "$1: init names the reason" 'the docs cannot be read reliably'
  run impact; assert_rc "$1: impact refuses" 1; assert_contains "$1: impact names the reason" 'the docs cannot be read reliably'
  run accept I-M-1; assert_rc "$1: accept refuses" 1; assert_contains "$1: accept names the reason" 'the docs cannot be read reliably'
  assert_eq "$1: the lock is unchanged by the refusals" "$before" "$(cat "$D/docs/facts.lock")"
}
fresh
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.

### I-M-2 — Two
- **kind:** info
- **depends:** I-M-1

Second.
EOF
run init; assert_rc "init of the refusal fixture" 0
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.

### I-M-2 — Two
- **kind:** info
- **depends:** I-M-1, I-M-9

Second.
EOF
expect_red "depends entry naming no fact" 'depends on I-M-9, which names no fact'
refuses "depends entry naming no fact"
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Plain text.

### I-M-2 — Two
- **kind:** info
- **depends:** I-M-1

Second.
EOF
put n.md <<'EOF'
### I-M-1 — Same ID elsewhere
- **kind:** info

Different body.
EOF
expect_red "duplicate ID" 'duplicate ID I-M-1'
refuses "duplicate ID"

# VEN-STK-8: ID-shaped tokens naming no fact, and a fact's own ID, are ignored
fresh
put m.md <<'EOF'
### I-M-1 — One
- **kind:** info

Hashes use SHA-256 and text is UTF-8; the removed I-GONE-9 and I-M-10 name nothing, nor does I-M-1-X.

### I-M-2 — Two
- **kind:** info

This fact, I-M-2, names itself and SHA-256 again.
EOF
run init
expect_green "tokens that name no fact and a self mention"
assert_not_contains "no mention problem is reported" 'mentions'

# VEN-STK-9: cycles through other facts are allowed, of any length
fresh
put c.md <<'EOF'
### I-C-1 — Left
- **kind:** info
- **depends:** I-C-2

Pairs with I-C-2.

### I-C-2 — Right
- **kind:** info
- **depends:** I-C-1

Pairs with I-C-1.
EOF
put d.md <<'EOF'
### I-D-1 — First
- **kind:** info
- **depends:** I-D-2

Leads to I-D-2.

### I-D-2 — Second
- **kind:** info
- **depends:** I-D-3

Leads to I-D-3.

### I-D-3 — Third
- **kind:** info
- **depends:** I-D-1

Leads back to I-D-1.
EOF
printf '{ "testPaths": ["tests"], "search": { "maxDepth": 5 } }\n' > "$D/.claude/docs-facts.json"
run init; assert_rc "init over two cycles" 0
expect_green "a two-fact and a three-fact cycle"
assert_not_contains "no cycle error" 'cycle'
# two-fact cycle: a body change makes exactly the changed fact and its direct dependent stale
sed 's/^Pairs with I-C-2\.$/Pairs with I-C-2, revised./' "$D/docs/c.md" > "$WORK_DIR/c.new"
cp "$WORK_DIR/c.new" "$D/docs/c.md"
expect_red "change in a two-fact cycle" 'I-C-1 is a changed fact'
assert_contains "the partner is stale through its dependency" 'I-C-2: dependency I-C-1 changed'
assert_eq "exactly the two facts are stale" "2" "$(problem_count)"
run impact
assert_rc "impact on a cycle terminates" 0
assert_contains "impact counts one changed and one dependent item" 'IMPACT: 1 changed/new fact(s), 1 other stale item(s), 0 orphan(s)'
assert_eq "impact lists the changed fact once" "1" "$(printf '%s\n' "$OUT" | grep -c '^I-C-1 (docs/c.md')"
assert_eq "impact lists the stale partner once" "1" "$(printf '%s\n' "$OUT" | grep -c '^I-C-2 (docs/c.md')"
run accept I-C-2
assert_rc "accept the partner without any body change" 0
run check
assert_contains "the changed fact is still the only open item" 'I-C-1 is a changed fact'
assert_eq "accepting the partner leaves one problem" "1" "$(problem_count)"
run accept I-C-1
assert_rc "accept the changed fact" 0
expect_green "no further fact turns stale after both accepts"
run impact
assert_eq "impact is empty afterwards" "" "$OUT"
# three-fact ring I-D-1 -> I-D-2 -> I-D-3 -> I-D-1: change of I-D-1 stales it and the fact that lists it (I-D-3)
sed 's/^Leads to I-D-2\.$/Leads to I-D-2, revised./' "$D/docs/d.md" > "$WORK_DIR/d.new"
cp "$WORK_DIR/d.new" "$D/docs/d.md"
expect_red "change in a three-fact ring" 'I-D-1 is a changed fact'
assert_contains "the direct dependent is stale" 'I-D-3: dependency I-D-1 changed'
assert_not_contains "the middle fact is not stale" 'I-D-2'
assert_eq "exactly two of the three are stale, not the whole ring" "2" "$(problem_count)"
run accept I-D-3; run accept I-D-1
expect_green "ring settled by accepting the two stale facts"
# show --deps terminates on a cycle and lists each fact once
run show I-C-1 --deps 5
assert_rc "show --deps 5 on a two-fact cycle" 0
assert_eq "the partner is listed once, the fact itself never as a dependency" "1" "$(printf '%s\n' "$OUT" | grep -c '^DEPENDENCY (depth')"
assert_contains "the partner is the dependency" 'DEPENDENCY (depth 1) I-C-2'
run show I-D-1 --deps 5
assert_rc "show --deps 5 on a three-fact ring" 0
assert_eq "each other fact of the ring once" "2" "$(printf '%s\n' "$OUT" | grep -c '^DEPENDENCY (depth')"
assert_contains "depth 2 reaches the third fact" 'DEPENDENCY (depth 2) I-D-3'
assert_contains "dependents are listed once" 'DEPENDENTS (direct): I-D-3'

# VEN-STK-10 beside a cycle: the self-dependency is still the only error
put e.md <<'EOF'
### I-E-1 — Alone
- **kind:** info
- **depends:** I-E-1

Self-referencing.
EOF
run init
expect_red "self dependency next to cycles" 'docs/e.md:3: fact I-E-1 depends on itself'
assert_not_contains "a self dependency is not reported as a cycle" 'cycle'

# VEN-STK-12, VEN-STK-13, VEN-STK-14, VEN-STK-15: the fact-content failures. fc_fact writes one info fact whose body is
# the given text in a fresh fixture, with two test files present under tests/, then runs init and check.
fc_fact() { # title body
  fresh
  printf '### I-F-1 — %s\n- **kind:** info\n\n%s\n' "$1" "$2" > "$D/docs/f.md"
  : > "$D/tests/XTest.java"
  : > "$D/tests/reference.json"
  run init
  run check
}
fc_red() { # name title body rule token line
  fc_fact "$2" "$3"
  assert_rc "$1 (red)" 1
  assert_contains "$1 (names file, line, fact, rule and token)" "docs/f.md:$6: fact I-F-1 breaks $4: $5"
  assert_eq "$1 (one problem)" "1" "$(problem_count)"
}
fc_green() { # name title body
  fc_fact "$2" "$3"
  assert_rc "$1 (green)" 0
  assert_contains "$1 (green ok line)" "OK:"
}

# rule 1: tracker references
fc_red "tracker #N in body" "Title" "See #123 for it." fact-content-tracker-ref '#123' 4
fc_red "tracker !N in body" "Title" "See !45 for it." fact-content-tracker-ref '!45' 4
fc_red "tracker #N in title" "Fix #7" "Body text." fact-content-tracker-ref '#7' 1
fc_red "tracker issue URL" "Title" "See https://gl.example/g/p/-/issues/9 now." fact-content-tracker-ref 'https://gl.example/g/p/-/issues/9' 4
fc_red "tracker MR URL" "Title" "See https://gl.example/g/p/-/merge_requests/9 now." fact-content-tracker-ref 'https://gl.example/g/p/-/merge_requests/9' 4
fc_green "tracker-like tokens are no hits" "Title" 'Language C#1, entity &#123; and a mark # alone, plus a bang! and !x.'
fc_green "tracker ref in an inline code span" "Title" 'The input `Fixes #1` is closing.'
fc_green "tracker URL in a double-backtick span" "Title" 'Quote ``see /-/issues/4 ` here`` ends.'
fc_red "tracker ref after an unmatched backtick" "Title" 'A ` then #5 stays text.' fact-content-tracker-ref '#5' 4
fc_green "tracker ref in a fenced block" "Title" '```
Fixes #1
```'
fc_red "tracker ref after a closed fence" "Title" '```
code
```
Then #8.' fact-content-tracker-ref '#8' 7
fc_green "clean fact has no tracker hit" "Title" "Plain requirement text."

# rule 2: dates
fc_red "date in body" "Title" "Decided on 2026-10-10 by us." fact-content-date 2026-10-10 4
fc_red "date in title" "Since 2026-01-02" "Body text." fact-content-date 2026-01-02 1
fc_red "date at a sentence end" "Title" "Done by 2026-10-10." fact-content-date 2026-10-10 4
fc_green "date in an inline code span" "Title" 'The format is `2026-10-10`.'
fc_green "date in a fenced block" "Title" '```
2026-10-10
```'
fc_green "date-shaped parts are no hits" "Title" 'Versions 2026-10-100, 12026-10-10 and 2026-10 pass.'

# rule 3: test-file names (full basename always, stem only when it contains "test")
fc_red "test basename in body" "Title" "Covered by XTest.java today." fact-content-test-name XTest.java 4
fc_red "test basename in title" "About XTest.java" "Body text." fact-content-test-name XTest.java 1
fc_red "test stem containing test" "Title" "The XTest class checks it." fact-content-test-name XTest 4
fc_green "full basename of a non-test-shaped fixture is no hit" "Title" "See reference.json here."
fc_red "test basename inside a code span" "Title" 'Run `XTest.java` here.' fact-content-test-name XTest.java 4
fc_red "test basename inside a fenced block" "Title" '```
XTest.java
```' fact-content-test-name XTest.java 5
fc_green "stem without test is no hit" "Title" "A reference to the journal of reference is fine."
fc_red "test basename ends a sentence" "Title" "Covered by XTest.java." fact-content-test-name XTest.java 4
fc_red "test stem ends a sentence" "Title" "Uses the XTest." fact-content-test-name XTest 4
fc_red "test name followed by dots" "Title" "Covered by XTest.java..." fact-content-test-name XTest.java 4
fc_green "sentence-final longer tokens are no hits" "Title" "See MyXTest.java. Also XTest.javax."
fc_red "fence closed only by the same marker" "Title" '```
~~~
```
Then #8.' fact-content-tracker-ref '#8' 7
fc_green "tilde line inside a backtick fence stays content" "Title" '```
~~~
Fixes #1
```'
fc_green "longer fence is closed only by an equal or longer run" "Title" '````
```
Fixes #1
````'
fc_red "shorter run does not close a longer fence, end closes it" "Title" '````
```
````
Then #8.' fact-content-tracker-ref '#8' 7
fc_green "case differs: xtest is no hit" "Title" "The xtest.java and xtest words."
fc_green "longer token is no hit" "Title" "MyXTest.java and XTest.javax are other tokens."
# VEN-STK-15: the test-shaped stem clauses. fc_tf writes a fixture file next to the usual ones and a fact
# whose body is the given text; fc_tred expects the one hit, fc_tgreen expects a clean run.
fc_tf() { # fixture-file title body
  fresh
  printf '### I-F-1 — %s
- **kind:** info

%s
' "$2" "$3" > "$D/docs/f.md"
  : > "$D/tests/XTest.java"
  : > "$D/tests/$1"
  run init
  run check
}
fc_tred() { # name fixture-file body token
  fc_tf "$2" "Title" "$3"
  assert_rc "$1 (red)" 1
  assert_contains "$1 (names the token)" "docs/f.md:4: fact I-F-1 breaks fact-content-test-name: $4"
  assert_eq "$1 (one problem)" "1" "$(problem_count)"
}
fc_tgreen() { # name fixture-file body
  fc_tf "$2" "Title" "$3"
  assert_rc "$1 (green)" 0
  assert_contains "$1 (green ok line)" "OK:"
}
# clause 1: Test (capital T, lowercase rest) anywhere
fc_tred "clause 1: Test inside a stem, full basename" FooTestBar.java "See FooTestBar.java here." FooTestBar.java
fc_tred "clause 1: Test inside a stem, stem" FooTestBar.java "See FooTestBar here." FooTestBar
fc_tgreen "clause 1: no Test in the stem" Footer.java "See Footer.java and Footer here."
# the former case-insensitive rule: TEST preceded by a letter is no longer a hit
fc_tgreen "clause 1 and 2: MyTESTcase is no hit" MyTESTcase.java "The MyTESTcase class and MyTESTcase.java."
# clause 2: test/TEST at a word edge
fc_tred "clause 2: test_foo" test_foo.py "See test_foo.py here." test_foo.py
fc_tred "clause 2: foo_test" foo_test.go "See foo_test here." foo_test
fc_tred "clause 2: foo.test from foo.test.js" foo.test.js "See foo.test here." foo.test
fc_tred "clause 2: testFoo" testFoo.js "See testFoo here." testFoo
fc_tred "clause 2: TEST_DATA" TEST_DATA.txt "See TEST_DATA here." TEST_DATA
fc_tgreen "clause 2: latest is no hit" latest.yaml "The latest word and latest.yaml and latest."
fc_tgreen "clause 2: contest is no hit" contest.txt "The contest word and contest.txt."
fc_tgreen "clause 2: attestation is no hit" attestation.txt "The attestation word and attestation.txt."
fc_tgreen "clause 2: testing is no hit" testing.md "The testing word and testing.md."
fc_tgreen "clause 2: foo_tests is no hit" foo_tests.rs "The foo_tests word and foo_tests.rs."
# clause 3: suffix IT after a lowercase letter or a digit
fc_tred "clause 3: CorsIT" CorsIT.java "See CorsIT here." CorsIT
fc_tred "clause 3: Http2IT" Http2IT.java "See Http2IT.java here." Http2IT.java
fc_tgreen "clause 3: AUDIT is no hit" AUDIT.java "The AUDIT word and AUDIT.java."
fc_tgreen "clause 3: LIMIT is no hit" LIMIT.java "The LIMIT word and LIMIT.java."
fc_tgreen "clause 3: IT alone is no hit" IT.java "The IT word and IT.java."
# clause 4: suffix Spec, or spec after ".", "_" or "-"
fc_tred "clause 4: FooSpec" FooSpec.java "See FooSpec here." FooSpec
fc_tred "clause 4: foo.spec from foo.spec.ts" foo.spec.ts "See foo.spec here." foo.spec
fc_tred "clause 4: foo_spec from foo_spec.rb" foo_spec.rb "See foo_spec here." foo_spec
fc_tred "clause 4: api-spec stays a hit" api-spec.yaml "See api-spec.yaml here." api-spec.yaml
fc_tgreen "clause 4: SpecialPermission is no hit" SpecialPermission.java "The SpecialPermission word and SpecialPermission.java."
# a basename with no extension: the stem is the whole basename
fc_tred "no extension: test-shaped FooTest is a hit" FooTest "See FooTest here." FooTest
fc_tgreen "no extension: Makefile is no hit" Makefile "The Makefile word."
# a dotfile has no extension either: its stem is the whole basename
fc_tred "dotfile: .test is a hit" .test "See .test here." .test
fc_tgreen "dotfile: .gitignore is no hit" .gitignore "The .gitignore file."
# fixtures that are not test-shaped stay legal names
fc_tgreen "pom.xml fixture is no hit" pom.xml "The pom.xml file and pom word."

# no testPaths: rule 3 checks nothing
fresh
printf '{}\n' > "$D/.claude/docs-facts.json"
printf '### I-F-1 — T\n- **kind:** info\n\nCovered by XTest.java and XTest.\n' > "$D/docs/f.md"
: > "$D/tests/XTest.java"
run init; run check
assert_rc "no testPaths (green)" 0
# a binary test file is skipped by the coverage scan, so its name is not read
fresh
printf '### I-F-1 — T\n- **kind:** info\n\nSee Bin.dat here.\n' > "$D/docs/f.md"
printf 'a\0b' > "$D/tests/Bin.dat"
run init; run check
assert_rc "binary test file name is not read (green)" 0

# VEN-STK-14: no config switch, every hit listed in one run, other commands keep working
fresh
printf '{ "testPaths": ["tests"], "ignoreFactContent": true }\n' > "$D/.claude/docs-facts.json"
run check
assert_rc "no config switch for fact content" 1
fc_fact "Title" "See #123 and 2026-10-10 and XTest.java here."
assert_eq "all three rules reported in one run" "3" "$(problem_count)"
run accept I-F-1
assert_rc "accept still works beside fact-content hits" 0

# ---------------------------------------------------------------- UI-DSG-36: design-directory assets with stack/ui
# With stack/ui in the `# layers:` line, a repo-file asset in the design directory or in the design subfolder of an
# entity folder fails check, naming the fact ID, the path and the fix; without stack/ui, or outside both places,
# nothing is judged.
uibase() { # layers-line asset-entry: the standard corpus, R-A-1 carrying the asset, then init
  base
  mkdir -p "$D/design" "$D/mock" "$D/docs/assets" "$D/designer"
  for f in design/m.png design/palette/e.json Design/case.png mock/m.png docs/assets/m.png designer/m.png \
    src/ui/base/inputs/text-field/design/text-field.json src/ui/base/inputs/text-field/design/samples/default.html \
    src/ui/base/inputs/text-field/text-field.ts src/ui/blocks/forms/login/design/login.css \
    src/features/shop/blocks/row/design/row.json src/features/shop/screens/home/design/home.css \
    src/app/layouts/main/design/main.css src/ui/base/inputs/design/group.json src/ui/inputs/text-field/design/x.json \
    src/features/shop/pages/list/design/list.css src/features/shop/screens/home/sub/design/deep.css \
    src/ui/base/inputs/text-field/design2/near.css UI/base/x/design/y.json; do
    mkdir -p "$D/$(dirname "$f")"; printf 'X%s' "$f" > "$D/$f"
  done
  if [ -n "$1" ]; then printf '# layers: %s\nfiles:\n' "$1" > "$D/.claude/instructions.yml"; fi
  write_a "assets: $2"
  run init
}
UI_LAYERS='core,tooling,stack/docs,stack/ui'

uibase "$UI_LAYERS" "design/m.png"
assert_rc "ui asset: init still runs" 0
expect_red "ui asset in the default design directory" "fact R-A-1: asset design/m.png"
assert_contains "ui asset: names the fix" "fix: remove design/m.png from the assets of R-A-1"
assert_contains "ui asset: names file and line" "docs/a.md:3:"
write_a "assets: docs/assets/m.png"; run init
expect_green "ui asset: removed from the fact (green)"

uibase "$UI_LAYERS" "Design/case.png"
expect_red "ui asset: directory compare is case-insensitive" "asset Design/case.png"

uibase "$UI_LAYERS" "docs/assets/m.png, designer/m.png, $URL1"
expect_green "ui asset: outside both places, a sibling with the same prefix and a link are not judged"

uibase "$UI_LAYERS" "mock/m.png"
expect_green "ui asset: a directory that is not configured is not judged"
printf '{ "designDir": "mock" }\n' > "$D/.claude/ui-design.json"
expect_red "ui asset in a configured designDir" "fact R-A-1: asset mock/m.png"
printf '{ "designDir": "mock/" }\n' > "$D/.claude/ui-design.json"
expect_red "ui asset: designDir with a trailing slash" "asset mock/m.png"

# the design subfolder of an entity folder, recognised by the path alone in each of the five shapes of UI-ENT-2
for _asset in src/ui/base/inputs/text-field/design/text-field.json src/ui/base/inputs/text-field/design/samples/default.html \
  src/ui/blocks/forms/login/design/login.css src/features/shop/blocks/row/design/row.json \
  src/features/shop/screens/home/design/home.css src/app/layouts/main/design/main.css; do
  uibase "$UI_LAYERS" "$_asset"
  expect_red "ui asset in the design subfolder of an entity: $_asset" "fact R-A-1: asset $_asset"
  assert_contains "ui asset in an entity design subfolder: names the fix ($_asset)" "fix: remove $_asset from the assets of R-A-1"
done
uibase "$UI_LAYERS" "SRC/UI/BASE/INPUTS/TEXT-FIELD/DESIGN/X.json"
mkdir -p "$D/SRC/UI/BASE/INPUTS/TEXT-FIELD/DESIGN"; printf 'X' > "$D/SRC/UI/BASE/INPUTS/TEXT-FIELD/DESIGN/X.json"; run init
expect_red "ui asset: the entity design subfolder is compared case-insensitively" "asset SRC/UI/BASE/INPUTS/TEXT-FIELD/DESIGN/X.json"
# not an entity design subfolder: the code of an entity, a group folder, a folder of no shape, the old pages folder,
# a screen one level too deep, a design-like sibling, a path outside src
for _asset in src/ui/base/inputs/text-field/text-field.ts src/ui/base/inputs/design/group.json src/ui/inputs/text-field/design/x.json \
  src/features/shop/pages/list/design/list.css src/features/shop/screens/home/sub/design/deep.css \
  src/ui/base/inputs/text-field/design2/near.css UI/base/x/design/y.json; do
  uibase "$UI_LAYERS" "$_asset"
  expect_green "ui asset outside every entity design subfolder is not judged: $_asset"
done

# the directories of the old layout and the keys of ui-linkage.json are no off-limits place any more (UI-DSG-36)
uibase "$UI_LAYERS" "mock/m.png"
printf '{ "palette": "mock", "screenStyles": "mock" }\n' > "$D/.claude/ui-linkage.json"
expect_green "ui asset: no key of ui-linkage.json names an off-limits directory"
printf '{ nope\n' > "$D/.claude/ui-linkage.json"
expect_green "ui asset: an unreadable ui-linkage.json is not read here"

# config refused by the Designer write boundary: check fails naming the file and the key
uibase "$UI_LAYERS" "docs/assets/m.png"
expect_green "ui config: defaults"
printf '{ "designDir": "." }\n' > "$D/.claude/ui-design.json"
expect_red "ui config: designDir at the repo root" ".claude/ui-design.json: \"designDir\""
printf '{ "bogus": 1 }\n' > "$D/.claude/ui-design.json"
expect_red "ui config: unknown key" ".claude/ui-design.json: unknown key \"bogus\""
printf '{ not json' > "$D/.claude/ui-design.json"
expect_red "ui config: unreadable file" ".claude/ui-design.json: unreadable"
rm "$D/.claude/ui-design.json"

# no stack/ui: the same assets produce no finding, with the manifest absent, without the layer, or with a lookalike layer
uibase "" "design/m.png, design/palette/e.json"
expect_green "no manifest: design-directory assets are not judged"
printf '{ "bogus": 1 }\n' > "$D/.claude/ui-design.json"
expect_green "no manifest: a refused ui config is not read"
uibase "core,tooling,stack/docs" "design/m.png, design/palette/e.json"
expect_green "no stack/ui in the layers line: not judged"
uibase "core,tooling,stack/docs,stack/ui-web" "design/m.png"
expect_green "a layer that only starts with stack/ui is not stack/ui"
printf '# layers: core, stack/ui ,stack/docs\n' > "$D/.claude/instructions.yml"
expect_red "stack/ui found with whitespace around the entries" "asset design/m.png"

# ---------------------------------------------------------------- report
if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT of $CASES assertions" >&2
  exit 1
fi
echo "OK: docs-facts.cjs - $CASES assertions: parser/structure/limit failure classes red then green, staleness table and the A->B->C chain, lock format, accept/init, coverage boundaries and whole-token matching, config overrides, impact before/after text, consistency scopes and packs, translate-plan/translate-apply, lock kind and kind staleness, toc/find/show search with caps, assets (design mockups): parse rules, repo files hashed and checked, changed asset and asset set stale with dependents and test references, links never stale, asset files never docs or tests, mention implies depends (missing entry red, unknown tokens and self mentions ignored), depends cycles allowed with one-hop staleness and terminating impact/accept/show --deps, self dependency still red, fact content (tracker references and dates outside code spans, test-shaped file names everywhere per the four stem clauses, no switch), design-directory assets refused with stack/ui (default and configured directories, refused config, no finding without stack/ui or outside)"

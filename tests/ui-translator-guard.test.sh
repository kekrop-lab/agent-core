#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the Translator's write-boundary hook, stack/ui/tooling/ui-translator-guard.cjs (agent-core Task #930,
# Issue #920): the hook is run directly with hook payloads on standard input, against scratch projects.
#
# Cases:
#   A  allowed targets: a file under the locale directory at any depth, a glossary path, a spelling that folds to
#      one of them, an absolute spelling of the same file; exit 0 and no output
#   B  refused targets: code, the two configs, docs, a sibling directory of the locale directory, the locale
#      directory itself, a path outside the repository, `..` tricks, a glossary path with a suffix; exit 2 and
#      one line on standard error naming the path and the allowed locations
#   C  payloads the hook cannot read: not JSON, empty, no path, a path of the wrong type, NotebookEdit without
#      its notebook_path; never allowed
#   D  the locale directory comes from .claude/ui-locale.json with the check's own default; other keys of it do
#      not matter; an unusable file refuses every write and names itself
#   E  .claude/ui-translator.json: absent or invalid refuses every write (locale files included) naming the
#      file and the reason; an empty glossary is valid
#   F  the project root: the git top of the payload cwd (the cwd itself when no .git ancestor), else CLAUDE_PROJECT_DIR,
#      else the process working directory (a payload without a cwd)
#   H  a linked git worktree: the root is the top of the git working tree holding the payload cwd, not CLAUDE_PROJECT_DIR
#   G  case: compared without regard to case exactly when the file system is case-insensitive
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list. Needs
# sh and node on PATH; no network; git only to build a linked worktree for case H.
#
# Usage: sh tests/ui-translator-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/ui/translator.md):
#   UI-TRN-6   only locale files and glossary files may be written
#   UI-TRN-8   one blocking message, fail closed on an unreadable payload
#   UI-TRN-9   the target is compared after resolution against the project root
#   UI-TRN-10  .claude/ui-translator.json has the one required key glossary
#   UI-TRN-11  a missing or invalid .claude/ui-translator.json refuses every write
#   UI-TRN-12  the locale directory is read from .claude/ui-locale.json with the check's defaults
#   UI-TRN-23  an unusable localeDir (non-string, empty, absolute, backslash, escaping, root-equal) refuses every write
#   UI-TRN-25  the project root is the git top of the payload cwd (a linked worktree included), else CLAUDE_PROJECT_DIR, else the process cwd
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
GUARD="$REPO_ROOT/stack/ui/tooling/ui-translator-guard.cjs"

[ -f "$GUARD" ] || { echo "ERROR: hook not found at $GUARD" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-translator-guard-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
# Absolute paths travel inside the JSON payloads, which no shell translates: on a Windows shell use the
# drive-letter form of the scratch directory (`pwd -W`), which both the shell and node understand.
WORK_DIR="$(cd "$WORK_DIR" && { pwd -W 2>/dev/null || pwd; })"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $2" ;; esac; }

# new_project <name> <translator-config-or-NONE> <locale-config-or-NONE>: sets P
new_project() {
  P="$WORK_DIR/$1"
  # A git entry, as every real project has: the projects lie below the temporary directory, whose scratch allowance
  # would otherwise open every path of them.
  mkdir -p "$P/.git" "$P/.claude" "$P/locales" "$P/src" "$P/docs"
  [ "$2" = NONE ] || printf '%s\n' "$2" > "$P/.claude/ui-translator.json"
  [ "$3" = NONE ] || printf '%s\n' "$3" > "$P/.claude/ui-locale.json"
}
GLOSSARY_CFG='{"glossary": ["docs/glossary.csv", "docs/terms/glossary.md"]}'

# guard <project> <stdin-text>: sets RC, OUT (stdout) and ERR (stderr); CLAUDE_PROJECT_DIR is the project.
guard() {
  RC=0
  ERR_FILE="$WORK_DIR/err.txt"
  OUT="$(printf '%s' "$2" | CLAUDE_PROJECT_DIR="$1" node "$GUARD" 2>"$ERR_FILE")" || RC=$?
  ERR="$(cat "$ERR_FILE")"
}
# write_payload <tool> <path>: a payload for the given tool with the target in the key that tool uses.
payload() {
  case "$1" in
    NotebookEdit) printf '{"tool_name":"NotebookEdit","tool_input":{"notebook_path":"%s","new_source":"x"}}' "$2" ;;
    *) printf '{"tool_name":"%s","tool_input":{"file_path":"%s","content":"x"}}' "$1" "$2" ;;
  esac
}
allowed() { # <case> <project> <tool> <path>
  guard "$2" "$(payload "$3" "$4")"
  assert_eq "$1 exit ($3 $4)" "0" "$RC"
  assert_eq "$1 no stdout ($3 $4)" "" "$OUT"
  assert_eq "$1 no stderr ($3 $4)" "" "$ERR"
}
refused() { # <case> <project> <tool> <path>
  guard "$2" "$(payload "$3" "$4")"
  assert_eq "$1 exit ($3 $4)" "2" "$RC"
  assert_eq "$1 no stdout ($3 $4)" "" "$OUT"
  assert_eq "$1 exactly one stderr line ($3 $4)" "1" "$(printf '%s\n' "$ERR" | wc -l | tr -d ' ')"
  assert_has "$1 the message names the refused path ($3 $4)" "$ERR" "$4"
  assert_has "$1 the message names the allowed locations ($3 $4)" "$ERR" "files under locales/"
}

# ---- A: allowed targets -------------------------------------------------------------------------------
new_project a "$GLOSSARY_CFG" NONE
mkdir -p "$WORK_DIR/outside/.git" "$WORK_DIR/elsewhere/.git" # other checkouts beside the project
for tool in Write Edit MultiEdit; do
  allowed "A1 a locale file" "$P" "$tool" "locales/en.json"
done
allowed "A2 a namespaced locale file" "$P" Write "locales/de/common.json"
allowed "A2 a deep new directory" "$P" Write "locales/new/deep/x.json"
allowed "A3 the first glossary path" "$P" Edit "docs/glossary.csv"
allowed "A3 the second glossary path" "$P" Write "docs/terms/glossary.md"
allowed "A4 a leading ./" "$P" Edit "./locales/en.json"
allowed "A4 a .. that folds back into the locale directory" "$P" Edit "locales/de/../en.json"
allowed "A4 a .. that folds onto a glossary path" "$P" Edit "locales/../docs/glossary.csv"
allowed "A5 an absolute spelling of a locale file" "$P" Write "$P/locales/fr.json"
allowed "A5 an absolute spelling of a glossary file" "$P" Edit "$P/docs/glossary.csv"
allowed "A6 NotebookEdit targets notebook_path" "$P" NotebookEdit "locales/n.ipynb"

# ---- B: refused targets -------------------------------------------------------------------------------
for tool in Write Edit MultiEdit NotebookEdit; do
  refused "B1 code" "$P" "$tool" "src/app.ts"
done
refused "B2 .. out of the locale directory" "$P" Edit "locales/../src/app.ts"
refused "B2 .. out of the repository" "$P" Edit "../outside/locales/en.json"
refused "B3 a sibling directory with the same prefix" "$P" Write "locales-old/en.json"
refused "B3 a sibling directory with the locale directory as a prefix of its name" "$P" Write "localesX/en.json"
refused "B4 the locale directory itself" "$P" Write "locales"
refused "B4 the locale directory with a trailing slash" "$P" Write "locales/"
refused "B5 the translator config" "$P" Edit ".claude/ui-translator.json"
refused "B5 the locale config" "$P" Edit ".claude/ui-locale.json"
refused "B5 the settings" "$P" Edit ".claude/settings.json"
refused "B6 another document" "$P" Edit "docs/other.md"
refused "B6 a glossary path with a suffix" "$P" Edit "docs/glossary.csv.bak"
refused "B6 the directory of a glossary file" "$P" Edit "docs"
refused "B7 an absolute path outside the repository" "$P" Write "$WORK_DIR/elsewhere/locales/en.json"
refused "B7 an absolute path to code" "$P" Write "$P/src/app.ts"
guard "$P" "$(payload NotebookEdit src/n.ipynb)"
assert_eq "B8 NotebookEdit of a notebook outside the boundary" "2" "$RC"

# ---- C: payloads the hook cannot read ---------------------------------------------------------------
cannot_read() { # <case> <stdin-text>
  guard "$P" "$2"
  assert_eq "$1 exit" "2" "$RC"
  assert_eq "$1 no stdout" "" "$OUT"
  assert_eq "$1 exactly one stderr line" "1" "$(printf '%s\n' "$ERR" | wc -l | tr -d ' ')"
}
cannot_read "C1 not JSON" 'this is not json'
cannot_read "C1 truncated JSON" '{"tool_name":"Write","tool_input":{"file_path":"locales/en.json"'
cannot_read "C2 empty stdin" ''
cannot_read "C3 no target at all" '{"tool_name":"Write","tool_input":{}}'
cannot_read "C3 no tool_input" '{"tool_name":"Write"}'
cannot_read "C3 an empty path" '{"tool_name":"Write","tool_input":{"file_path":""}}'
cannot_read "C4 a path that is no string" '{"tool_name":"Write","tool_input":{"file_path":5}}'
cannot_read "C4 a JSON array" '[]'
cannot_read "C4 null" 'null'
cannot_read "C5 NotebookEdit with file_path only" '{"tool_name":"NotebookEdit","tool_input":{"file_path":"locales/n.ipynb"}}'
guard "$P" '{"tool_name":"Write","tool_input":{}}'
assert_has "C6 the no-path message says what is missing" "$ERR" "names no write target"
guard "$P" 'nope'
assert_has "C6 the not-JSON message says so" "$ERR" "not valid JSON"

# ---- D: the locale directory ---------------------------------------------------------------------------
new_project d1 "$GLOSSARY_CFG" '{"localeDir": "i18n/strings", "sourceLocale": "de", "usagePatterns": "not even an array"}'
allowed "D1 the configured locale directory" "$P" Write "i18n/strings/de.json"
allowed "D1 any depth below it" "$P" Write "i18n/strings/fr/common.json"
refused_in() { # <case> <project> <path> <expected allowed text>
  guard "$2" "$(payload Write "$3")"
  assert_eq "$1 exit" "2" "$RC"
  assert_has "$1 the allowed location is the configured directory" "$ERR" "$4"
}
refused_in "D1 the default directory is no longer allowed" "$P" "locales/en.json" "files under i18n/strings/"
allowed "D1 other keys of the file do not matter for the glossary" "$P" Edit "docs/glossary.csv"
new_project d2 "$GLOSSARY_CFG" '{}'
allowed "D2 an empty object means the default" "$P" Write "locales/en.json"
new_project d3 "$GLOSSARY_CFG" NONE
allowed "D3 an absent file means the default" "$P" Write "locales/en.json"
for bad in '{"localeDir": "."}' '{"localeDir": "./"}' '{"localeDir": "locales/.."}' '{"localeDir": "a/../.."}' '{"localeDir": "C:/abs"}' '{"localeDir": 5}' '{"localeDir": ""}' '{"localeDir": "/abs"}' '{"localeDir": "../up"}' '{"localeDir": "a\\b"}' '{ not json' '[]' '"text"'; do
  new_project d4 "$GLOSSARY_CFG" "$bad"
  for target in "locales/en.json" "docs/glossary.csv" "src/app.ts"; do
    guard "$P" "$(payload Write "$target")"
    assert_eq "D4 unusable locale config $bad refuses $target" "2" "$RC"
    assert_has "D4 and names the file ($bad)" "$ERR" ".claude/ui-locale.json"
    case "$bad" in *localeDir*) assert_has "D4 and the key ($bad)" "$ERR" "localeDir" ;; esac
  done
done

# ---- E: the translator config -----------------------------------------------------------------------
config_refuses() { # <case> <config text or NONE>
  new_project e "$2" NONE
  for target in "locales/en.json" "docs/glossary.csv"; do
    guard "$P" "$(payload Write "$target")"
    assert_eq "$1 refuses $target" "2" "$RC"
    assert_eq "$1 no stdout" "" "$OUT"
    assert_eq "$1 exactly one stderr line" "1" "$(printf '%s\n' "$ERR" | wc -l | tr -d ' ')"
    assert_has "$1 names the file" "$ERR" ".claude/ui-translator.json"
  done
}
config_refuses "E1 absent file" NONE
config_refuses "E2 not JSON" '{ not json'
config_refuses "E3 a JSON array" '[]'
config_refuses "E3 a JSON string" '"glossary"'
config_refuses "E4 no glossary key" '{}'
config_refuses "E5 glossary is no array" '{"glossary": "docs/glossary.csv"}'
config_refuses "E5 glossary is null" '{"glossary": null}'
config_refuses "E6 an entry that is no string" '{"glossary": [1]}'
config_refuses "E6 an empty entry" '{"glossary": [""]}'
config_refuses "E6 a blank entry" '{"glossary": ["  "]}'
config_refuses "E7 a .. segment" '{"glossary": ["docs/../x.csv"]}'
config_refuses "E7 a leading .." '{"glossary": ["../x.csv"]}'
config_refuses "E7 an absolute path" '{"glossary": ["/etc/x.csv"]}'
config_refuses "E7 a drive path" '{"glossary": ["C:/x.csv"]}'
config_refuses "E7 a backslash" '{"glossary": ["docs\\x.csv"]}'
config_refuses "E7 a trailing slash" '{"glossary": ["docs/"]}'
config_refuses "E8 an invalid entry among valid ones" '{"glossary": ["docs/ok.csv", 7]}'
config_refuses "E9 an unknown key" '{"glossary": [], "glosary": []}'
guard "$P" "$(payload Write locales/en.json)"
assert_has "E10 the message gives the reason" "$ERR" "unknown key"
new_project e11 '{"glossary": []}' NONE
allowed "E11 an empty glossary is valid: locale files stay writable" "$P" Write "locales/en.json"
refused "E11 an empty glossary allows no other file" "$P" Edit "docs/glossary.csv"

# ---- F: the project root ------------------------------------------------------------------------------
new_project f "$GLOSSARY_CFG" NONE
rm -rf "$P/.git" # F2: a payload cwd with no .git ancestor is the root itself
mkdir -p "$WORK_DIR/other-cwd"
RC=0
OUT="$(cd "$WORK_DIR/other-cwd" && printf '%s' "$(payload Write locales/en.json)" | CLAUDE_PROJECT_DIR="$P" node "$GUARD" 2>"$WORK_DIR/err.txt")" || RC=$?
assert_eq "F1 a payload without a cwd falls back to CLAUDE_PROJECT_DIR, not the process working directory" "0" "$RC"
RC=0
OUT="$(cd "$WORK_DIR/other-cwd" && printf '{"tool_name":"Write","cwd":"%s","tool_input":{"file_path":"locales/en.json"}}' "$P" | env -u CLAUDE_PROJECT_DIR node "$GUARD" 2>"$WORK_DIR/err.txt")" || RC=$?
assert_eq "F2 the payload cwd is the root when it has no .git ancestor (the cwd itself), with no CLAUDE_PROJECT_DIR" "0" "$RC"
RC=0
OUT="$(cd "$WORK_DIR/other-cwd" && printf '{"tool_name":"Write","cwd":"%s","tool_input":{"file_path":"locales/en.json"}}' "$WORK_DIR/other-cwd" | env -u CLAUDE_PROJECT_DIR node "$GUARD" 2>"$WORK_DIR/err.txt")" || RC=$?
assert_eq "F3 a root with no translator config refuses" "2" "$RC"

# ---- H: a role dispatched into a linked worktree (CLAUDE_PROJECT_DIR is the MAIN checkout) ----------------
# The root is the top of the git working tree holding the payload cwd (a .git directory or file), not CLAUDE_PROJECT_DIR.
new_project h "$GLOSSARY_CFG" NONE
rm -rf "$P/.git"
MAIN="$P"
WT="$WORK_DIR/linked-wt"
git_t() { git -c user.name=t -c user.email=t@example.invalid -c commit.gpgsign=false "$@"; }
git_t -C "$MAIN" init -q
git_t -C "$MAIN" add -A
git_t -C "$MAIN" commit -q -m init
git_t -C "$MAIN" worktree add -q "$WT" -b wt-branch
mkdir -p "$WT/locales/de"
# guard_in <cwd> <path>: the main checkout is CLAUDE_PROJECT_DIR; the payload cwd is <cwd>.
guard_in() {
  RC=0
  OUT="$(printf '{"tool_name":"Write","cwd":"%s","tool_input":{"file_path":"%s"}}' "$1" "$2" | CLAUDE_PROJECT_DIR="$MAIN" node "$GUARD" 2>"$WORK_DIR/err.txt")" || RC=$?
  ERR="$(cat "$WORK_DIR/err.txt")"
}
guard_in "$WT" "$WT/locales/en.json"
assert_eq "UI-TRN-25 H1 the locale directory of the worktree is allowed" "0" "$RC"
guard_in "$WT" "locales/en.json"
assert_eq "UI-TRN-25 H2 a relative path resolves against the worktree top" "0" "$RC"
guard_in "$WT/locales/de" "$WT/docs/glossary.csv"
assert_eq "UI-TRN-25 H3 cwd in a subdirectory still roots at the worktree top" "0" "$RC"
guard_in "$WT" "$WT/src/app.ts"
assert_eq "UI-TRN-25 H4 outside the allowed area of the worktree is refused" "2" "$RC"
guard_in "$WT" "$MAIN/locales/en.json"
assert_eq "UI-TRN-25 H5 the locale directory of the main checkout is refused" "2" "$RC"
guard_in "$WT/locales" "$MAIN/locales/en.json"
assert_eq "UI-TRN-25 H6 the root is never derived from the target" "2" "$RC"

# ---- G: case --------------------------------------------------------------------------------------------
# Whether the file system under the scratch directory is case-insensitive is measured, not assumed.
: > "$WORK_DIR/CaseProbe"
if [ -e "$WORK_DIR/caseprobe" ]; then EXPECT=0; else EXPECT=2; fi
guard "$P" "$(payload Write Locales/EN.json)"
assert_eq "G1 a different spelling of the case is allowed exactly on a case-insensitive file system" "$EXPECT" "$RC"
guard "$P" "$(payload Edit DOCS/Glossary.csv)"
assert_eq "G2 the same for a glossary path" "$EXPECT" "$RC"
guard "$P" "$(payload Write LocalesX/en.json)"
assert_eq "G3 a sibling directory is refused whatever the case" "2" "$RC"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi
echo "OK: ui-translator-guard (allowed, refused, unreadable payloads, locale directory, glossary config, root, case) all as the facts state"

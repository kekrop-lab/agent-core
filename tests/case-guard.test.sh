#!/usr/bin/env bash
# tests/case-guard.test.sh — Task #1029: oracle for SCR-15, the summary guard of the Node case files under
# tests/lib/. A case file counts as failed from its start and passes only once it reaches its own summary, so
# one that stops before it (an await on a promise that never settles with nothing else holding the event loop,
# or a plain early return) exits non-zero, where Node alone would exit 0 and leave the remaining checks
# unrun. Fixture case files in a scratch directory use the real guard (tests/lib/case-guard.cjs) and the real
# tests/lib/ui-assert.cjs; their exit status is read directly, through a .test.sh-style wrapper, and through
# the real scripts/ci-run-test-group.sh (no "OK: test group" line). A static case holds every standalone
# tests/lib/*-cases.cjs to the guard, so a new case file without it fails here.
# Usage: bash tests/case-guard.test.sh
# Exit : 0 when every case passed, 1 otherwise.
# Clean-success signature (last line): OK: case-guard ...

# Execution-evidence marker (Task #333) - see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
set -u

REPO="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
RUNNER="$REPO/scripts/ci-run-test-group.sh"
LIB="$REPO/tests/lib"
[ -f "$RUNNER" ] && [ -f "$LIB/case-guard.cjs" ] || { echo "ERROR: runner or guard not found under $REPO" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
FAILS=0
fail() { FAILS=$((FAILS + 1)); echo "FAIL [$1]: $2"; }
has() { case "$3" in *"$2"*) ;; *) fail "$1" "missing '$2' in: $(printf '%s' "$3" | tail -n 12)" ;; esac; }
hasnt() { case "$3" in *"$2"*) fail "$1" "unexpected '$2' in: $(printf '%s' "$3" | tail -n 12)" ;; esac; }

mkdir -p "$W/t"
# The fixtures load copies of the real helpers by a relative path (an absolute shell path is not one Node resolves
# on every platform).
cp "$LIB/case-guard.cjs" "$LIB/ui-assert.cjs" "$LIB/read-text.cjs" "$W/t/"
case_file() { # case_file <name> <body> - a fixture case file loading the real guard and the real ui-assert
  printf "'use strict';\nconst { reached } = require('./case-guard.cjs');\nconst { check, finish } = require('./ui-assert.cjs');\n%s\n" "$2" > "$W/t/$1.cjs"
  printf 'exec node "%s/t/%s.cjs"\n' "$W" "$1" > "$W/t/$1.test.sh"
}

# The summary is reached through the guard alone (a case file without ui-assert's finish()).
case_file ok "check('a', true); reached(); console.log('summary');"
# A hang before the summary: nothing holds the loop once the pending promise is all that is left.
case_file hang "(async () => { check('a', true); await new Promise(() => {}); reached(); console.log('summary'); })();"
# An early natural exit: the main returns before the checks that follow it.
case_file early "(async () => { check('a', true); return; check('b', true); reached(); console.log('summary'); })();"
# The same two through ui-assert's finish(), the summary of 18 of the case files.
# A deliberate skip (no browser) calls reached() before it returns and stays green.
case_file skip "(async () => { console.log('SKIP: no browser'); reached(); return; })();"
case_file ui-ok "check('a', true); finish('fixture');"
case_file ui-hang "(async () => { check('a', true); await new Promise(() => {}); finish('fixture'); })();"
case_file ui-early "(async () => { check('a', true); return; finish('fixture'); })();"
# A real failure is never masked: an explicit exit(1), a failure recorded before the summary, a failed finish().
case_file exit1 "check('a', true); process.exit(1);"
case_file recorded "check('a', true); process.exitCode = 1; reached(); console.log('summary');"
case_file ui-fail "check('a', false, 'boom'); finish('fixture');"

node_rc() { RC=0; OUT="$(node "$W/t/$1.cjs" 2>&1)" || RC=$?; }

# 1 exit status of the case file itself
for n in ok ui-ok skip; do
  node_rc "$n"
  [ "$RC" -eq 0 ] || fail "$n status" "rc=$RC: $OUT"
done
for n in hang early ui-hang ui-early; do
  node_rc "$n"
  [ "$RC" -ne 0 ] || fail "$n status" "a case file that stops before its summary exited 0"
  hasnt "$n summary" "summary" "$OUT"
  hasnt "$n ok line" "OK:" "$OUT"
done
for n in exit1 recorded ui-fail; do
  node_rc "$n"
  [ "$RC" -eq 1 ] || fail "$n status" "a real failure must exit 1, got rc=$RC"
done

# 2 the .test.sh wrapper is red
for n in hang early ui-hang ui-early; do
  RC=0; (cd "$W" && sh "t/$n.test.sh" >/dev/null 2>&1) || RC=$?
  [ "$RC" -ne 0 ] || fail "$n wrapper" "the .test.sh of a case file that stops before its summary exited 0"
done
RC=0; (cd "$W" && sh "t/ok.test.sh" >/dev/null 2>&1) || RC=$?
[ "$RC" -eq 0 ] || fail "ok wrapper" "rc=$RC"

# 3 the CI group is red: no "OK: test group" line, the file is named
run_group() { # run_group <list-content> - runs the real runner in $W, output in $OUT, status in $RC
  printf '%s\n' "$1" > "$W/list"
  RC=0
  OUT="$(cd "$W" && TEST_GROUP_JUNIT="$W/j.xml" bash "$RUNNER" demo "$W/list" 2>&1)" || RC=$?
}
run_group "sh t/ok.test.sh"
[ "$RC" -eq 0 ] || fail "group ok" "rc=$RC"
has "group ok line" "OK: test group demo - 1 test file(s) passed" "$OUT"
for n in hang early ui-hang ui-early; do
  run_group "sh t/ok.test.sh
sh t/$n.test.sh"
  [ "$RC" -eq 1 ] || fail "group $n" "rc=$RC"
  hasnt "group $n" "OK: test group" "$OUT"
  has "group $n names" "  FAILED: t/$n.test.sh" "$OUT"
done

# 4 every standalone case file is held to the guard (the two modules are loaded by guarded case files). The check
# reads an actual require() of the guard, directly or through ui-assert.cjs; a mention in a comment does not count.
loads_guard() { grep -v '^[[:space:]]*\(//\|\*\|/\*\)' "$1" | grep -Eq "require\(['\"]\./(case-guard|ui-assert)\.cjs['\"]\)"; }
printf "// uses ./ui-assert.cjs and case-guard.cjs\n/* require('./ui-assert.cjs') */\n// const g = require('./case-guard.cjs');\nconsole.log('no guard');\n" > "$W/t/commented-cases.cjs"
loads_guard "$W/t/commented-cases.cjs" && fail "static fixture" "a case file that only mentions the guard in comments passed the class check"
printf "'use strict';\nconst { finish } = require('./ui-assert.cjs');\n" > "$W/t/real-cases.cjs"
loads_guard "$W/t/real-cases.cjs" || fail "static fixture" "a real require of ui-assert.cjs was not recognised"
for f in "$LIB"/*-cases.cjs; do
  b="$(basename "$f")"
  case "$b" in ui-a11y-dialog-cases.cjs|ui-install-cases.cjs) continue ;; esac
  loads_guard "$f" || fail "static $b" "a standalone case file must require tests/lib/case-guard.cjs (or ui-assert.cjs, which does)"
done

if [ "$FAILS" -ne 0 ]; then echo "$FAILS case(s) failed"; exit 1; fi
echo "OK: case-guard - a Node case file that stops before its summary (a hang, an early return) exits non-zero, so its .test.sh and its CI group are red, a real failure still exits 1, and every standalone tests/lib/*-cases.cjs loads the guard (SCR-15)"

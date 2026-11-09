#!/usr/bin/env bash
# tests/inline-harness-guard.test.sh — Task #1032: oracle for SCR-15 and SCR-16 on the INLINE Node harnesses of
# the tests/*.test.sh files (a heredoc fed to node, a `node -e` string, a module the test writes and runs).
# tests/case-guard.test.sh covers the standalone tests/lib/*-cases.cjs files; this file covers the rest.
#
# A harness that stops before its summary (an await on a promise that never settles with nothing else holding the
# event loop, or an early return) makes Node exit 0 with the remaining checks never run, so a test that relies on
# the exit status alone passes silently. The fix is tests/lib/case-guard.cjs: the harness requires it through
# $CASE_GUARD (an absolute path the test exports) and calls reached() at its summary.
#   1 per shape (heredoc, node -e, generated module) fixtures prove: an unguarded harness that hangs or returns
#     early exits 0 (the defect, the control); the guarded one exits non-zero; the summary, a deliberate skip and
#     a real failure (exit 1, a recorded exitCode, a rejection) behave as the contract says.
#   2 the fixtures' .test.sh files are red through the real scripts/ci-run-test-group.sh too, with no
#     "OK: test group" line (SCR-16).
#   3 the static class check (tests/lib/inline-harness-scan.cjs): a new unguarded async inline harness fails,
#     a comment that merely mentions the guard does not count, and every real tests/*.test.sh passes it.
# Usage: bash tests/inline-harness-guard.test.sh
# Exit : 0 when every case passed, 1 otherwise.
# Clean-success signature (last line): OK: inline-harness-guard ...

# Execution-evidence marker (Task #333) - see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
set -u

REPO="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
RUNNER="$REPO/scripts/ci-run-test-group.sh"
LIB="$REPO/tests/lib"
GUARD="$LIB/case-guard.cjs"
SCAN="$LIB/inline-harness-scan.cjs"
[ -f "$RUNNER" ] && [ -f "$GUARD" ] && [ -f "$SCAN" ] || { echo "ERROR: runner, guard or scanner not found under $REPO" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
FAILS=0
fail() { FAILS=$((FAILS + 1)); echo "FAIL [$1]: $2"; }
has() { case "$3" in *"$2"*) ;; *) fail "$1" "missing '$2' in: $(printf '%s' "$3" | tail -n 12)" ;; esac; }
hasnt() { case "$3" in *"$2"*) fail "$1" "unexpected '$2' in: $(printf '%s' "$3" | tail -n 12)" ;; esac; }

# Fixture bodies. Double quotes only, so one body fits every shape (a node -e string is single-quoted).
G='const g = require(process.env.CASE_GUARD);'
B_OK='(async () => { await null; g.reached(); console.log("OK: fixture summary"); })();'
B_HANG='(async () => { await new Promise(() => {}); g.reached(); console.log("OK: fixture summary"); })();'
B_EARLY='(async () => { await null; return; g.reached(); console.log("OK: fixture summary"); })();'
B_SKIP='(async () => { await null; console.log("SKIP: prerequisite absent"); g.reached(); return; })();'
B_EXIT1='(async () => { await null; process.exit(1); })();'
B_RECORDED='(async () => { await null; process.exitCode = 1; g.reached(); console.log("OK: fixture summary"); })();'
B_REJECT='(async () => { await null; throw new Error("boom"); })();'
# The same hang and early return with no guard at all: the control that shows the defect.
U_HANG='(async () => { await new Promise(() => {}); console.log("OK: fixture summary"); })();'
U_EARLY='(async () => { await null; return; console.log("OK: fixture summary"); })();'

# mk <shape> <name> <body>: writes $W/<shape>-<name>.test.sh whose last command runs the harness, as the real
# tests do, so the script's exit status is Node's.
mk() {
  t="$W/$1-$2.test.sh"
  printf 'export CASE_GUARD="%s"\n' "$GUARD" > "$t"
  case "$1" in
    heredoc) printf "node - <<'JS'\n%s\nJS\n" "$3" >> "$t" ;;
    eval) printf "node -e '%s'\n" "$3" >> "$t" ;;
    module) printf "cat > \"%s/%s-%s.cjs\" <<'JS'\n%s\nJS\nnode \"%s/%s-%s.cjs\"\n" "$W" "$1" "$2" "$3" "$W" "$1" "$2" >> "$t" ;;
  esac
}
run() { RC=0; OUT="$(cd "$W" && sh "$1" 2>&1)" || RC=$?; }

SHAPES="heredoc eval module"
for s in $SHAPES; do
  mk $s ok "$G $B_OK"
  mk $s hang "$G $B_HANG"
  mk $s early "$G $B_EARLY"
  mk $s skip "$G $B_SKIP"
  mk $s exit1 "$G $B_EXIT1"
  mk $s recorded "$G $B_RECORDED"
  mk $s reject "$G $B_REJECT"
  mk $s u-hang "$U_HANG"
  mk $s u-early "$U_EARLY"
done

# 1 exit status of each fixture, per shape
for s in $SHAPES; do
  for n in ok skip; do
    run "$s-$n.test.sh"
    [ "$RC" -eq 0 ] || fail "$s $n" "rc=$RC: $OUT"
  done
  has "$s ok summary" "OK: fixture summary" "$(run "$s-ok.test.sh"; printf '%s' "$OUT")"
  for n in hang early; do
    run "$s-$n.test.sh"
    [ "$RC" -ne 0 ] || fail "$s $n" "a harness that stops before its summary exited 0 (SCR-15)"
    hasnt "$s $n summary" "OK: fixture summary" "$OUT"
  done
  for n in u-hang u-early; do
    run "$s-$n.test.sh"
    [ "$RC" -eq 0 ] || fail "$s $n control" "the unguarded control no longer exits 0 (rc=$RC), so the fixture does not show the defect"
  done
  run "$s-exit1.test.sh"
  [ "$RC" -eq 1 ] || fail "$s exit1" "an explicit exit(1) must stay 1, got rc=$RC"
  run "$s-recorded.test.sh"
  [ "$RC" -eq 1 ] || fail "$s recorded" "a recorded failure must stay 1, got rc=$RC"
  run "$s-reject.test.sh"
  [ "$RC" -ne 0 ] || fail "$s reject" "a rejection must fail, got rc=0"
done

# 2 the CI group is red: no "OK: test group" line, the file is named (SCR-16)
run_group() { # run_group <list-content> - runs the real runner in $W, output in $OUT, status in $RC
  printf '%s\n' "$1" > "$W/list"
  RC=0
  OUT="$(cd "$W" && TEST_GROUP_JUNIT="$W/j.xml" bash "$RUNNER" demo "$W/list" 2>&1)" || RC=$?
}
for s in $SHAPES; do
  run_group "sh $s-ok.test.sh"
  [ "$RC" -eq 0 ] || fail "group $s ok" "rc=$RC"
  has "group $s ok line" "OK: test group demo - 1 test file(s) passed" "$OUT"
  for n in hang early; do
    run_group "sh $s-ok.test.sh
sh $s-$n.test.sh"
    [ "$RC" -eq 1 ] || fail "group $s $n" "rc=$RC"
    hasnt "group $s $n" "OK: test group" "$OUT"
    has "group $s $n names" "  FAILED: $s-$n.test.sh" "$OUT"
  done
done

# 3 the static class check
scan_text() { printf '%s\n' "$1" > "$W/scan.test.sh"; SOUT="$(node "$SCAN" "$W/scan.test.sh" 2>&1)" && SRC=0 || SRC=$?; }
HDR='export CASE_GUARD="x/case-guard.cjs"'
# an unguarded async generated module, heredoc and node -e are each reported
scan_text "$HDR
cat > \"\$HARNESS\" <<'JS'
(async () => { await null; })();
JS
node \"\$HARNESS\""
[ "$SRC" -eq 1 ] || fail "scan module" "an unguarded async generated module was not reported"
scan_text "$HDR
node - <<'JS'
(async () => { await null; })();
JS"
[ "$SRC" -eq 1 ] || fail "scan heredoc" "an unguarded async heredoc was not reported"
scan_text "$HDR
node -e '
(async () => { await null; })();
'"
[ "$SRC" -eq 1 ] || fail "scan node-e" "an unguarded async node -e was not reported"
# the harness is the file that node later runs, whatever the target is called and whichever way it is written:
# a bare name, a variable, a target with a .cjs name but the redirection after the heredoc, and tee
UNG='(async () => { await null; })();'
GRD='const g = require(process.env.CASE_GUARD); (async () => { await null; g.reached(); })();'
ev_check() { # ev_check <label> <heredoc-line> <run-line>
  scan_text "$HDR
$2
$UNG
JS
$3"
  [ "$SRC" -eq 1 ] || fail "scan evasion $1" "an unguarded async module written by '$2' and run by '$3' was not reported"
  scan_text "$HDR
$2
$GRD
JS
$3"
  [ "$SRC" -eq 0 ] || fail "scan evasion $1 guarded" "a guarded module was reported: $SOUT"
}
ev_check bare-name "cat > \"\$WORK_DIR/cases\" <<'JS'" "node \"\$WORK_DIR/cases\""
ev_check plain-var "cat > \"\$CASES\" <<'JS'" "node \$CASES"
ev_check redirect-last "cat <<'JS' > \"\$X.cjs\"" "node \"\$X.cjs\" --arg"
ev_check tee "tee \"\$OUT_FILE\" <<'JS' >/dev/null" "node \"\$OUT_FILE\""
# a heredoc node never runs is not a harness, whatever its text
scan_text "$HDR
cat > \"\$CASES\" <<'JS'
$UNG
JS
cp \"\$CASES\" /dev/null"
[ "$SRC" -eq 0 ] || fail "scan not run" "a file node never runs was reported: $SOUT"
# a guarded one passes
scan_text "$HDR
cat > \"\$HARNESS\" <<'JS'
const g = require(process.env.CASE_GUARD);
(async () => { await null; g.reached(); })();
JS
node \"\$HARNESS\""
[ "$SRC" -eq 0 ] || fail "scan guarded" "a guarded harness was reported: $SOUT"
# a comment that merely mentions the guard does not count
scan_text "$HDR
cat > \"\$HARNESS\" <<'JS'
// const g = require(process.env.CASE_GUARD); g.reached();
(async () => { await null; })();
JS
node \"\$HARNESS\""
[ "$SRC" -eq 1 ] || fail "scan comment" "a guard mentioned only in a comment counted as armed"
# the require without the call, and the call without the require, are not armed either
scan_text "$HDR
cat > \"\$HARNESS\" <<'JS'
const g = require(process.env.CASE_GUARD);
(async () => { await null; })();
JS
node \"\$HARNESS\""
[ "$SRC" -eq 1 ] || fail "scan require only" "a require without reached() counted as armed"
scan_text "$HDR
cat > \"\$HARNESS\" <<'JS'
(async () => { await null; g.reached(); })();
JS
node \"\$HARNESS\""
[ "$SRC" -eq 1 ] || fail "scan call only" "reached() without the require counted as armed"
# a harness that requires the guard in a test that never exports it would read undefined
scan_text "cat > \"\$HARNESS\" <<'JS'
const g = require(process.env.CASE_GUARD);
(async () => { await null; g.reached(); })();
JS
node \"\$HARNESS\""
[ "$SRC" -eq 1 ] || fail "scan no export" "a test that never exports CASE_GUARD passed"
# a synchronous harness (async only in a comment or a string) needs no guard
scan_text "cat > \"\$HARNESS\" <<'JS'
// await would go here
const words = new Set([\"await\", \"async\"]);
console.log(words.size);
JS
node \"\$HARNESS\""
[ "$SRC" -eq 0 ] || fail "scan sync" "a synchronous harness was reported: $SOUT"
# a heredoc that is not Node (a config file) is not a harness
scan_text "cat > \"\$CFG\" <<'EOF'
async: true
EOF"
[ "$SRC" -eq 0 ] || fail "scan non-node heredoc" "a non-Node heredoc was reported: $SOUT"

# every real test file passes the class check
SOUT="$(cd "$REPO" && node "$SCAN" tests/*.test.sh 2>&1)" && SRC=0 || SRC=$?
[ "$SRC" -eq 0 ] || fail "scan repo" "an async inline harness is not guarded: $SOUT"

if [ "$FAILS" -ne 0 ]; then echo "$FAILS case(s) failed"; exit 1; fi
echo "OK: inline-harness-guard - an inline Node harness (heredoc, node -e, generated module) that stops before its summary exits non-zero, so its .test.sh and its CI group are red, a real failure still fails, the unguarded control exits 0, and every async inline harness under tests/ is guarded (SCR-15, SCR-16)"

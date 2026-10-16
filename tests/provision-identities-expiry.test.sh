#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Targets expiry_date() in tooling/provision-identities.sh (WORKING TREE copy). Covers fact VEN-PROV-9:
# the token expiry date is computed portably under GNU, BSD and BusyBox `date`, with no extra package
# (Task #789: BusyBox `date` has neither GNU `-d "+N days"` nor BSD `-v`, so the mint leg broke on alpine).
# The function is run with a stub `date` on PATH that supports ONLY `+%s` (the one form all three
# implementations share) and fails on every other form, so any `-d`/`-v` use turns the test red.
# Lives at the repo root, outside every vendored layer, so it is never shipped to consumers.
# CI: second script line of job tests-core-curl (bash). No network, no token.
# Usage: bash tests/provision-identities-expiry.test.sh
# Exit:  0 all cases pass (prints one OK line); 1 otherwise.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# PROVISION_SCRIPT lets a mutation check point the test at a deliberately broken copy.
TARGET="${PROVISION_SCRIPT:-$REPO_ROOT/tooling/provision-identities.sh}"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }

# Stub `date`: answers `-u +%s` with $STUB_EPOCH, refuses everything else like BusyBox does.
mkdir -p "$WORK_DIR/bin"
cat > "$WORK_DIR/bin/date" <<'STUB'
#!/bin/sh
if [ "$*" = "-u +%s" ]; then echo "$STUB_EPOCH"; exit 0; fi
echo "date: unsupported form: $*" >&2
exit 1
STUB
chmod +x "$WORK_DIR/bin/date"

# Pull just the function out of the script: sourcing the whole script would run it.
sed -n '/^expiry_date() {$/,/^}$/p' "$TARGET" > "$WORK_DIR/fn.sh"
[ -s "$WORK_DIR/fn.sh" ] || { echo "ERROR: expiry_date() not found in $TARGET" >&2; exit 1; }

# run_case <name> <epoch> <ttl-days> <want YYYY-MM-DD>
run_case() {
  local got
  got="$(PATH="$WORK_DIR/bin:$PATH" STUB_EPOCH="$2" TOKEN_TTL_DAYS="$3" \
    bash -c '. "$1"; expiry_date' _ "$WORK_DIR/fn.sh" 2>&1)" || true
  [ "$got" = "$4" ] || fail "VEN-PROV-9 $1" "epoch $2 + $3 days: got '$got', want '$4'"
}

# 1767225600 = 2026-01-01T00:00:00Z; 1782777599 = 2026-06-29T23:59:59Z
run_case "default ttl"          1767225600 365 "2027-01-01"
run_case "zero ttl"             1767225600 0   "2026-01-01"
run_case "end of day stays UTC" 1782777599 1   "2026-06-30"
run_case "leap day"             1709078400 1   "2024-02-29"   # base 2024-02-28
run_case "after leap day"       1709078400 2   "2024-03-01"
run_case "year boundary"        1798588800 1   "2026-12-31"   # base 2026-12-30
run_case "year rollover"        1798588800 2   "2027-01-01"
run_case "century non-leap"     4102444800 59  "2100-03-01"   # base 2100-01-01; 2100 is not a leap year
run_case "century eve"          4102444800 58  "2100-02-28"
run_case "epoch origin"         0          1   "1970-01-02"
# 2000 is divisible by 400, so it IS a leap year despite being a century (epoch = 2000-02-28).
run_case "400-year leap day"    951696000  1   "2000-02-29"
run_case "after 400-year leap"  951696000  2   "2000-03-01"

# --token-ttl-days validation (VEN-PROV-9): the script's own validation block, run in a subshell
# in front of expiry_date(), the way the script runs them. Prints the expiry or the error.
sed -n '/^# --token-ttl-days feeds shell arithmetic/,/at most 9 digits/p' "$TARGET" > "$WORK_DIR/val.sh"
[ -s "$WORK_DIR/val.sh" ] || { echo "ERROR: --token-ttl-days validation block not found in $TARGET" >&2; exit 1; }
MARK="$WORK_DIR/injected"

# run_ttl <name> <ttl> <want>   (want = YYYY-MM-DD, or REFUSED: exit 1 + named error, no expiry)
run_ttl() {
  local out rc=0
  out="$(PATH="$WORK_DIR/bin:$PATH" STUB_EPOCH=1767225600 TOKEN_TTL_DAYS="$2" \
    bash -c '. "$1"; . "$2"; expiry_date' _ "$WORK_DIR/val.sh" "$WORK_DIR/fn.sh" 2>&1)" || rc=$?
  if [ "$3" = REFUSED ]; then
    { [ "$rc" -eq 1 ] && text_has "$out" "--token-ttl-days must be a non-negative integer"; } \
      || fail "VEN-PROV-9 ttl $1" "ttl '$2': want exit 1 + named error, got rc=$rc out='$out'"
  else
    [ "$rc" -eq 0 ] && [ "$out" = "$3" ] || fail "VEN-PROV-9 ttl $1" "ttl '$2': want '$3', got rc=$rc out='$out'"
  fi
}
run_ttl "non-numeric"    abc   REFUSED
run_ttl "negative"       -5    REFUSED
run_ttl "expression"     1+1   REFUSED
run_ttl "empty"          ""    REFUSED
run_ttl "command in arithmetic" "a[\$(touch $MARK)]" REFUSED
[ ! -e "$MARK" ] || fail "VEN-PROV-9 ttl injection" "a command inside --token-ttl-days was executed"
run_ttl "leading zero 08" 08   "2026-01-09"   # 2026-01-01 + 8, decimal not octal
run_ttl "leading zeros 0" 000  "2026-01-01"
run_ttl "plain zero"      0    "2026-01-01"
out="$(PATH="$WORK_DIR/bin:$PATH" STUB_EPOCH=1767225600 TOKEN_TTL_DAYS=12345678901 \
  bash -c '. "$1"' _ "$WORK_DIR/val.sh" 2>&1)" && rc=0 || rc=$?
{ [ "$rc" -eq 1 ] && text_has "$out" "too large"; } \
  || fail "VEN-PROV-9 ttl too large" "want exit 1 + 'too large', got rc=$rc out='$out'"

# Cross-check against the host's real `date` when it is GNU (the usual dev box / CI with coreutils).
if date -u -d "+400 days" +%Y-%m-%d >/dev/null 2>&1; then
  real="$(date -u -d "+400 days" +%Y-%m-%d)"
  now_epoch="$(date -u +%s)"  # taken before PATH is shadowed
  got="$(PATH="$WORK_DIR/bin:$PATH" STUB_EPOCH="$now_epoch" TOKEN_TTL_DAYS=400 \
    bash -c '. "$1"; expiry_date' _ "$WORK_DIR/fn.sh" 2>&1)" || true
  [ "$got" = "$real" ] || fail "VEN-PROV-9 vs GNU date" "got '$got', GNU date says '$real'"
fi

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  exit 1
fi
echo "OK: VEN-PROV-9 — expiry_date() yields correct YYYY-MM-DD (leap day, 400-year leap, year and century boundaries) and refuses a malformed --token-ttl-days, using only 'date -u +%s'"

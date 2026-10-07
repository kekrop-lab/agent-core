#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle proving that the two CI jobs bootstrap.sh GENERATES
# (`instructions-drift`, `sync-instructions`) install exactly the apk
# packages the vendored script each one runs actually needs — the gap named
# by agent-core Task #384. Origin: review of #378 found the guard had gained
# a hard dependency on `git` while its generated job's own `apk add` line
# still said only `coreutils` — caught by eye (Architect, then Reviewer), not
# by anything mechanical. This file is the mechanism that closes that gap.
#
# THREE DECISIONS THE ARCHITECT PINNED FOR #384 (recorded here, not
# re-litigated):
#
#   1. STATIC COMPARISON, NOT A DOCKER SMOKE RUN. This oracle compares each
#      generated job's `apk add` package list against the dependencies the
#      script that job runs actually DECLARES — it never boots the job's own
#      alpine image and runs the script inside it. A smoke run would be the
#      more honest check (it would catch a declared-but-actually-unneeded
#      package too, which a static list comparison cannot), but nothing in
#      this repository's test suite uses docker today, and adding that
#      dependency is an architectural decision far larger than this Task.
#      This is a deliberate, narrower check, not the best conceivable one.
#
#   2. THE SCRIPT'S DECLARED DEPENDENCY SET IS MACHINE-READABLE, AND THE
#      SCRIPT IS THE SOURCE. This file never hand-maintains a second copy of
#      either script's package list — that would reproduce exactly the
#      two-places-drift #384 exists to end. Instead, tooling/instructions-drift.sh
#      and tooling/sync-instructions.sh each carry a new, fixed-format header
#      line, `# apk-deps: pkg1, pkg2, ...` (formalizing a dependency set each
#      script's header already named in prose beforehand), and this oracle
#      extracts BOTH that line and bootstrap.sh's own generated `apk add`
#      line from the REAL files, by anchor, every run — never a pasted
#      lookalike of either. A change to either side is picked up here
#      automatically on the next run; only a genuine drift between them can
#      still land silently, and that is exactly the historical case
#      case-history-378 below reproduces and proves this oracle catches.
#
#   3. SCOPE: ONLY THE TWO JOBS bootstrap.sh GENERATES. Every other CI job
#      already has scripts/check-ci-params-drift.cjs watching its own
#      `apk add`-vs-`ci-job-facts` agreement; widening this file to any of
#      those jobs would duplicate that coverage for no reason. Both
#      generated jobs are covered below; no others are in scope.
#
# BOUNDARY: this oracle never changes what either generated job does, and
# never touches tooling/instructions-drift.sh's own LOGIC — the only edits
# #384 made to either vendored script were the two new `# apk-deps:` header
# lines above, which this file reads but never writes.
#
# Extraction technique, same idiom as this directory's other bootstrap.sh
# oracles (bootstrap-target-resolution-test, bootstrap-mcp-json-test,
# sync-instructions-layers-test): pull the REAL text out of the REAL source
# files by anchor/line-window, never a hand-copied duplicate.
#
# Needs only sh + coreutils/busybox-shipped grep/sed/awk/sort/cut/tr/mktemp —
# already assumed by every sibling oracle in this directory (see
# tooling/instructions-drift.sh's own header, "sh + coreutils ... + awk +
# git only") — plus mkdir. No bash, no docker, no network, no token.
#
# Usage: sh tests/generated-ci-job-deps.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (label, package sets, and the exact missing/undeclared packages) and
# exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-WIRE-13 (each fixed job installs exactly the packages its script declares)

# Execution-evidence marker: records that this file started running, before
# anything else — see tests/lib/mark-ran.sh for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP="$REPO_ROOT/bootstrap.sh"
DRIFT_SCRIPT="$REPO_ROOT/tooling/instructions-drift.sh"
SYNC_SCRIPT="$REPO_ROOT/tooling/sync-instructions.sh"

[ -f "$BOOTSTRAP" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP" >&2; exit 1; }
[ -f "$DRIFT_SCRIPT" ] || { echo "ERROR: instructions-drift.sh not found at $DRIFT_SCRIPT" >&2; exit 1; }
[ -f "$SYNC_SCRIPT" ] || { echo "ERROR: sync-instructions.sh not found at $SYNC_SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/generated-ci-job-deps-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# assert_contains <label> <haystack> <needle>
assert_contains() {
  C_LABEL="$1"
  C_HAYSTACK="$2"
  C_NEEDLE="$3"

  case "$C_HAYSTACK" in
    *"$C_NEEDLE"*) return 0 ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$C_LABEL]: expected [$C_NEEDLE] among:
$(printf '%s\n' "$C_HAYSTACK" | sed 's/^/    | /')"
}

# extract_bootstrap_apk_line <file> <anchor-literal> <window-lines>
# Locates <anchor-literal> (a literal, non-regex string — e.g.
# 'echo "instructions-drift:"') in <file>, then greps the next
# <window-lines> lines for the job's own `apk add --no-cache ...` echo line.
# A structural failure here (anchor or apk-add line not found at all) means
# THIS oracle's own anchors are stale against bootstrap.sh's real shape —
# a hard stop, not a soft test-case failure.
extract_bootstrap_apk_line() {
  EBAL_FILE="$1"
  EBAL_ANCHOR="$2"
  EBAL_WINDOW="$3"

  EBAL_START="$(grep -n -F "$EBAL_ANCHOR" "$EBAL_FILE" | head -1 | cut -d: -f1)"
  if [ -z "$EBAL_START" ]; then
    echo "ERROR: anchor [$EBAL_ANCHOR] not found in $EBAL_FILE" >&2
    exit 1
  fi
  EBAL_END=$((EBAL_START + EBAL_WINDOW))
  EBAL_LINE="$(sed -n "${EBAL_START},${EBAL_END}p" "$EBAL_FILE" | grep -F 'apk add --no-cache' | head -1)"
  if [ -z "$EBAL_LINE" ]; then
    echo "ERROR: no 'apk add --no-cache' line found within $EBAL_WINDOW lines after anchor [$EBAL_ANCHOR] in $EBAL_FILE" >&2
    exit 1
  fi
  printf '%s\n' "$EBAL_LINE"
}

# packages_from_apk_line <apk-add-echo-line>
# Pulls the package list out of a line shaped like
# `    echo "    - apk add --no-cache coreutils git >/dev/null"` and prints
# it as one package per line, sorted, deduplicated.
packages_from_apk_line() {
  PFAL_LINE="$1"
  printf '%s\n' "$PFAL_LINE" \
    | sed -n 's/.*apk add --no-cache \(.*\) >\/dev\/null.*/\1/p' \
    | tr ' ' '\n' \
    | sed '/^$/d' \
    | sort -u
}

# declared_apk_deps <script-file>
# Reads that script's own `# apk-deps: pkg1, pkg2, ...` header line and
# prints the package list, one per line, sorted, deduplicated. A missing
# line is a hard stop (see extract_bootstrap_apk_line's comment above for
# why): every script this oracle targets is expected to carry one.
declared_apk_deps() {
  DAD_FILE="$1"
  DAD_LINE="$(grep '^# apk-deps:' "$DAD_FILE" | head -1)"
  if [ -z "$DAD_LINE" ]; then
    echo "ERROR: no '# apk-deps:' header line found in $DAD_FILE" >&2
    exit 1
  fi
  printf '%s\n' "$DAD_LINE" \
    | sed 's/^# apk-deps: *//' \
    | tr ',' '\n' \
    | sed 's/^ *//; s/ *$//' \
    | sed '/^$/d' \
    | sort -u
}

# compare_apk_deps <boot-pkgs (newline list)> <script-pkgs (newline list)>
# Pure comparison — never exits, never returns non-zero, so it is always
# safe to call directly under `set -e`. Sets CMP_EQUAL ("yes"/"no"),
# CMP_MISSING (declared by the script but absent from the job's own apk add
# — the #378 defect shape) and CMP_EXTRA (installed by the job but not
# declared by the script), each a newline list.
compare_apk_deps() {
  CAD_BOOT="$1"
  CAD_SCRIPT="$2"

  if [ "$CAD_BOOT" = "$CAD_SCRIPT" ]; then
    CMP_EQUAL="yes"
    CMP_MISSING=""
    CMP_EXTRA=""
    return 0
  fi

  CMP_EQUAL="no"
  printf '%s\n' "$CAD_BOOT" > "$WORK_DIR/.cad_boot"
  printf '%s\n' "$CAD_SCRIPT" > "$WORK_DIR/.cad_script"
  # Set difference via awk (never `comm`: this oracle's own CI image,
  # agent-core-ci:1, deliberately ships bare busybox with no coreutils —
  # see Dockerfile.ci's own header — and awk is the one set-membership tool
  # already assumed everywhere in this toolchain).
  CMP_MISSING="$(awk 'NR==FNR{seen[$0]=1;next} !($0 in seen)' "$WORK_DIR/.cad_boot" "$WORK_DIR/.cad_script")"
  CMP_EXTRA="$(awk 'NR==FNR{seen[$0]=1;next} !($0 in seen)' "$WORK_DIR/.cad_script" "$WORK_DIR/.cad_boot")"
}

# assert_apk_deps_equal <label> <boot-pkgs> <script-pkgs>
# The positive-case assertion: fails loudly, with the full set diff, unless
# the two package lists are identical.
assert_apk_deps_equal() {
  AADE_LABEL="$1"
  AADE_BOOT="$2"
  AADE_SCRIPT="$3"

  compare_apk_deps "$AADE_BOOT" "$AADE_SCRIPT"
  if [ "$CMP_EQUAL" = "yes" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AADE_LABEL]: generated apk add packages do not match the script's declared apk-deps
  apk add packages:        $(printf '%s' "$AADE_BOOT" | tr '\n' ' ')
  script's apk-deps:       $(printf '%s' "$AADE_SCRIPT" | tr '\n' ' ')
  missing from apk add:    $(printf '%s' "$CMP_MISSING" | tr '\n' ' ')
  undeclared by the script: $(printf '%s' "$CMP_EXTRA" | tr '\n' ' ')"
}

# =====================================================================
# Case 1: instructions-drift — the real bootstrap.sh-generated job vs. the
# real tooling/instructions-drift.sh's own declared apk-deps.
# =====================================================================
DRIFT_BOOT_LINE="$(extract_bootstrap_apk_line "$BOOTSTRAP" 'echo "instructions-drift:"' 8)"
DRIFT_BOOT_PKGS="$(packages_from_apk_line "$DRIFT_BOOT_LINE")"
DRIFT_SCRIPT_PKGS="$(declared_apk_deps "$DRIFT_SCRIPT")"
assert_apk_deps_equal "instructions-drift job vs. tooling/instructions-drift.sh" "$DRIFT_BOOT_PKGS" "$DRIFT_SCRIPT_PKGS"

# =====================================================================
# Case 2: sync-instructions — same comparison, the sibling job/script pair.
# =====================================================================
SYNC_BOOT_LINE="$(extract_bootstrap_apk_line "$BOOTSTRAP" 'echo "sync-instructions:"' 8)"
SYNC_BOOT_PKGS="$(packages_from_apk_line "$SYNC_BOOT_LINE")"
SYNC_SCRIPT_PKGS="$(declared_apk_deps "$SYNC_SCRIPT")"
assert_apk_deps_equal "sync-instructions job vs. tooling/sync-instructions.sh" "$SYNC_BOOT_PKGS" "$SYNC_SCRIPT_PKGS"

# =====================================================================
# Case 3 (case-history-378): the historical defect this Task exists to
# catch mechanically, reproduced on synthetic fixtures rather than by
# mutating the real repository files — a script declaring `git` as required
# while its generated job's `apk add` line installs only `coreutils`.
# Proves this oracle's own comparison, not just its two real-world call
# sites above, actually goes red on that exact shape.
# =====================================================================
FAKE_BOOTSTRAP="$WORK_DIR/fake-bootstrap.sh"
{
  echo '    echo "fake-drift-job:"'
  echo '    echo "  stage: verify"'
  echo '    echo "  image: alpine:3.20"'
  echo '    echo "  script:"'
  echo '    echo "    - apk add --no-cache coreutils >/dev/null"'
  echo '    echo "    - sh .claude/tooling/fake-drift.sh"'
} > "$FAKE_BOOTSTRAP"

FAKE_SCRIPT="$WORK_DIR/fake-drift.sh"
{
  echo '#!/bin/sh'
  echo '# fake script reproducing the #378 historical defect: this header'
  echo '# declares git as required, but the fake job above only installs'
  echo '# coreutils.'
  echo '# apk-deps: coreutils, git'
} > "$FAKE_SCRIPT"

FAKE_BOOT_LINE="$(extract_bootstrap_apk_line "$FAKE_BOOTSTRAP" 'echo "fake-drift-job:"' 8)"
FAKE_BOOT_PKGS="$(packages_from_apk_line "$FAKE_BOOT_LINE")"
FAKE_SCRIPT_PKGS="$(declared_apk_deps "$FAKE_SCRIPT")"
compare_apk_deps "$FAKE_BOOT_PKGS" "$FAKE_SCRIPT_PKGS"
assert_eq "case-history-378: mismatch detected" "no" "$CMP_EQUAL"
assert_contains "case-history-378: missing package named (git)" "$CMP_MISSING" "git"
assert_eq "case-history-378: no false extra package reported" "" "$CMP_EXTRA"

# =====================================================================
# Report
# =====================================================================
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: bootstrap.sh's generated instructions-drift/sync-instructions apk add lines match tooling/instructions-drift.sh's and tooling/sync-instructions.sh's own declared apk-deps, and the oracle itself catches the #378 historical defect shape (a script declaring git while its job installs only coreutils)"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1

#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-task-numbers.sh — the mechanical
# guard behind PROC-AUTH-2 and PROC-AUTH-3 (docs/process/instruction-authoring.md): "a vendored instruction file carries no
# task-number references" rule.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — scripts/check-task-numbers.sh itself is
# project-specific and never vendored either (see its own header for why it
# lives in scripts/, not tooling/: it scans core/, stack/ AND tooling/,
# directories that exist only in THIS repository), so there is no consumer
# to keep this oracle separate from in the first place; nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
#
# Every case drives the REAL script end-to-end via --repo, against a
# synthetic fixture tree built fresh per case under a scratch WORK_DIR —
# never this repository's own real core/, stack/ or tooling/ (the
# check-task-numbers CI job is the one that runs the real script against the
# real tree; this oracle only proves the tool's own logic).
#
# Usage: sh tests/check-task-numbers.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expectation, and the guard's actual output) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker: records that this file started running, before
# anything else — see tests/lib/mark-ran.sh for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GUARD="$REPO_ROOT/scripts/check-task-numbers.sh"

[ -f "$GUARD" ] || { echo "ERROR: guard script not found at $GUARD" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-task-numbers-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# run_case <name> <file-content> <caught|not-caught>
# Writes <file-content> to a fresh scratch repo's core/case.md and runs the
# real guard over it. (core/ is exercised here; the dedicated
# structural cases below exercise stack/ and the two together.)
run_case() {
  CASE_NAME="$1"
  CASE_CONTENT="$2"
  CASE_EXPECT="$3"

  CASE_REPO="$WORK_DIR/repo-$CASE_NAME"
  rm -rf "$CASE_REPO"
  mkdir -p "$CASE_REPO/core"
  printf '%s\n' "$CASE_CONTENT" > "$CASE_REPO/core/case.md"

  set +e
  CASE_OUTPUT="$(sh "$GUARD" --repo "$CASE_REPO" 2>&1)"
  CASE_RC=$?
  set -e

  assert_case "$CASE_NAME" "$CASE_CONTENT" "$CASE_EXPECT" "$CASE_RC" "$CASE_OUTPUT"
}

# assert_case <label> <what-was-fed> <caught|not-caught> <rc> <output>
assert_case() {
  A_LABEL="$1"
  A_INPUT="$2"
  A_EXPECT="$3"
  A_RC="$4"
  A_OUTPUT="$5"

  A_SAW_FOUND=0
  printf '%s\n' "$A_OUTPUT" | grep -q '^FOUND:' && A_SAW_FOUND=1

  case "$A_EXPECT" in
    caught)
      if [ "$A_RC" -ne 0 ] && [ "$A_SAW_FOUND" -eq 1 ]; then
        return 0
      fi
      ;;
    not-caught)
      if [ "$A_RC" -eq 0 ] && [ "$A_SAW_FOUND" -eq 0 ]; then
        return 0
      fi
      ;;
    *)
      echo "ERROR: bad expectation '$A_EXPECT' in test table" >&2
      exit 2
      ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected $A_EXPECT, fed [$A_INPUT], guard exited $A_RC:
$(printf '%s\n' "$A_OUTPUT" | sed 's/^/    /')"
}

# --- MUST be caught (PROC-AUTH-2: a vendored instruction file carries no tracker number) ---
run_case "task-word-bare"        "See Task #254 for context."                        caught
run_case "parenthesized"         "(#345) superseding #337's compromise."             caught
run_case "start-of-line"         "#12 is the earliest reference in this doc."        caught
run_case "backtick-wrapped"      'the field is \`#87\` in the old schema.'           caught
# Punctuation-glued real references — ordinary English, not a URL/path: a
# colon or hyphen immediately before "#" is not "path-like" and must not be
# excluded (the over-broad boundary class an earlier Task narrowed).
run_case "colon-glued"           "note:#254 is glued after colon"                    caught
run_case "hyphen-glued"          "seen-#276 glued after hyphen"                      caught

# --- MUST NOT be caught (false-positive exclusions) ----------------------
run_case "shebang-only"          "#!/bin/sh"                                         not-caught
run_case "url-fragment-no-slash" "Visit https://example.com/page#87 for details."    not-caught
run_case "url-fragment-trailing-slash" "See https://example.com/docs/#12 instead."   not-caught
run_case "placeholder-token"     "Bare iid (\`#<n>\`) resolves mechanically."        not-caught
run_case "placeholder-iid-token" "role · #<iid> · subject"                           not-caught
run_case "exemption-marker"      "Odd rule needs #999 <!-- task-number-guard: allow -->" not-caught
run_case "clean-prose"           "Nothing here references any tracker item at all."  not-caught
# Accepted false negative, documented in the guard's own header: a bare
# "<file>.<ext>#<digits>" anchor is alnum-glued exactly like a genuine
# file-anchor reference (and unlike any idiomatic English tracker mention,
# which always has at least one separating character) — this guard always
# reads it as an anchor, never as a tracker citation.
run_case "file-anchor-glued"     "see workflow.md#8 for details"                     not-caught

# --- Structural checks (not table-driven caught/not-caught) --------------

# Neither core/ nor stack/ present under --repo: a hard, non-silent error.
NOVENDOR_REPO="$WORK_DIR/repo-no-vendor-dir"
rm -rf "$NOVENDOR_REPO"
mkdir -p "$NOVENDOR_REPO"
set +e
NOVENDOR_OUTPUT="$(sh "$GUARD" --repo "$NOVENDOR_REPO" 2>&1)"
NOVENDOR_RC=$?
set -e
if [ "$NOVENDOR_RC" -eq 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [structural: no-vendor-dir]: expected a non-zero error; guard exited $NOVENDOR_RC:
$(printf '%s\n' "$NOVENDOR_OUTPUT" | sed 's/^/    /')"
fi

# core/ present but no *.md files in it, and no stack/ at all: a hard,
# non-silent error rather than a silently-vacuous OK.
NOMD_REPO="$WORK_DIR/repo-no-md"
rm -rf "$NOMD_REPO"
mkdir -p "$NOMD_REPO/core"
echo "not markdown" > "$NOMD_REPO/core/case.txt"
set +e
NOMD_OUTPUT="$(sh "$GUARD" --repo "$NOMD_REPO" 2>&1)"
NOMD_RC=$?
set -e
if [ "$NOMD_RC" -eq 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [structural: no-md-files]: expected a non-zero error; guard exited $NOMD_RC:
$(printf '%s\n' "$NOMD_OUTPUT" | sed 's/^/    /')"
fi

# stack/ ALONE (no core/ at all) carrying a genuine tracker reference: the
# guard's own generalization target. This is the exact shape
# stack/java/qodana.md's own five occurrences had before they were cleared —
# a reference living under stack/, never under core/ — and the exact shape
# the pre-widening guard (which only ever looked under core/) silently
# missed: a repo with a clean core/ and an offending stack/ file used to
# come back OK. Proves the recursive walk reaches stack/<name>/**/*.md
# exactly the way it reaches core/**/*.md.
STACKONLY_REPO="$WORK_DIR/repo-stack-only"
rm -rf "$STACKONLY_REPO"
mkdir -p "$STACKONLY_REPO/core" "$STACKONLY_REPO/stack/java"
echo "clean core file, nothing to report." > "$STACKONLY_REPO/core/clean.md"
printf '%s\n' "See Task #224 for the qodana image evidence." > "$STACKONLY_REPO/stack/java/qodana.md"
set +e
STACKONLY_OUTPUT="$(sh "$GUARD" --repo "$STACKONLY_REPO" 2>&1)"
STACKONLY_RC=$?
set -e
STACKONLY_SAW_FOUND=0
printf '%s\n' "$STACKONLY_OUTPUT" | grep -q '^FOUND:' && STACKONLY_SAW_FOUND=1
if [ "$STACKONLY_RC" -eq 0 ] || [ "$STACKONLY_SAW_FOUND" -ne 1 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [structural: stack-reference-caught]: expected the guard to catch a task-number reference living under stack/ alongside a clean core/; guard exited $STACKONLY_RC:
$(printf '%s\n' "$STACKONLY_OUTPUT" | sed 's/^/    /')"
fi

# tooling/ is scanned on the SAME prose-vs-code axis as core/ and stack/:
# a *.md file under it is caught exactly like one under core/ or stack/ (the
# two real files this shape covers are tooling/commands/sync-instructions.md
# and tooling/commands/sync-instructions-turnkey.md, which bootstrap.sh lands
# in a consumer as its own .claude/commands/*.md — genuine prose); a
# *.sh/*.cjs file under it is never scanned at all, however many "#<digits>"
# tokens it carries — the guard's own *.md filter is what keeps it off code,
# not a tooling/-specific exclusion, and this repository's own tooling/ tree
# carries ~945 such citations in *.cjs/*.sh by established convention
# (coder/project_patterns.md) that this guard must never flag.
TOOLING_REPO="$WORK_DIR/repo-tooling"
rm -rf "$TOOLING_REPO"
mkdir -p "$TOOLING_REPO/core" "$TOOLING_REPO/tooling/commands" "$TOOLING_REPO/tooling/hooks"
echo "clean core file, nothing to report." > "$TOOLING_REPO/core/clean.md"
printf '%s\n' "See Task #139 for the new-layer detection this covers." > "$TOOLING_REPO/tooling/commands/sync-instructions.md"
printf '%s\n' "// #386 — fail CLOSED, not open at the recursion bound." > "$TOOLING_REPO/tooling/hooks/example-guard.cjs"
set +e
TOOLING_OUTPUT="$(sh "$GUARD" --repo "$TOOLING_REPO" 2>&1)"
TOOLING_RC=$?
set -e
TOOLING_SAW_MD_HIT=0
printf '%s\n' "$TOOLING_OUTPUT" | grep -q '^FOUND:.*sync-instructions\.md' && TOOLING_SAW_MD_HIT=1
TOOLING_SAW_CJS_HIT=0
printf '%s\n' "$TOOLING_OUTPUT" | grep -q '^FOUND:.*example-guard\.cjs' && TOOLING_SAW_CJS_HIT=1
if [ "$TOOLING_RC" -eq 0 ] || [ "$TOOLING_SAW_MD_HIT" -ne 1 ] || [ "$TOOLING_SAW_CJS_HIT" -ne 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [structural: tooling-md-caught-cjs-not]: expected the guard to catch the reference in tooling/commands/sync-instructions.md and ignore the one in tooling/hooks/example-guard.cjs; guard exited $TOOLING_RC:
$(printf '%s\n' "$TOOLING_OUTPUT" | sed 's/^/    /')"
fi

# A clean multi-file, multi-subdirectory tree spanning BOTH core/ and
# stack/: exactly one OK line naming every file, no FOUND lines, exit 0 —
# proves the recursive find() walk actually reaches a nested file under
# either root, not just a flat core/*.md.
MULTI_REPO="$WORK_DIR/repo-multi"
rm -rf "$MULTI_REPO"
mkdir -p "$MULTI_REPO/core/skills/architect" "$MULTI_REPO/stack/java"
echo "top-level clean file." > "$MULTI_REPO/core/one.md"
echo "nested clean file." > "$MULTI_REPO/core/skills/architect/SKILL.md"
echo "clean stack-layer file." > "$MULTI_REPO/stack/java/qodana.md"
set +e
MULTI_OUTPUT="$(sh "$GUARD" --repo "$MULTI_REPO" 2>&1)"
MULTI_RC=$?
set -e
MULTI_SAW_OK=0
printf '%s\n' "$MULTI_OUTPUT" | grep -q '^OK:' && MULTI_SAW_OK=1
if [ "$MULTI_RC" -ne 0 ] || [ "$MULTI_SAW_OK" -ne 1 ] \
   || ! printf '%s\n' "$MULTI_OUTPUT" | grep -q '^OK: no task-number references found in 3 '; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [structural: multi-file-clean]: expected a clean OK naming 3 scanned files across core/ and stack/; guard exited $MULTI_RC:
$(printf '%s\n' "$MULTI_OUTPUT" | sed 's/^/    /')"
fi

# Binary *.md (a NUL byte): grep reports it with its own text; the finding line must still carry the
# "<path>:" prefix every other finding has.
BIN_REPO="$WORK_DIR/repo-binary"
mkdir -p "$BIN_REPO/core"
printf 'a\000 see #12\n' > "$BIN_REPO/core/bin.md"
set +e
BIN_OUTPUT="$(sh "$GUARD" --repo "$BIN_REPO" 2>&1)"
BIN_RC=$?
set -e
if [ "$BIN_RC" -ne 1 ] || ! printf '%s\n' "$BIN_OUTPUT" | grep -qF "FOUND: $BIN_REPO/core/bin.md:"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [binary-md-prefixed]: expected a finding line starting with 'FOUND: <path>:'; guard exited $BIN_RC:
$(printf '%s\n' "$BIN_OUTPUT" | sed 's/^/    /')"
fi

# The exemption marker exempts a LINE's content only: a scanned path that itself spells the marker must not
# hide a finding. Skipped where the file system cannot hold such a name (Windows rejects "<", ">" and "?").
MARK_REPO="$WORK_DIR/repo-marker-path"
MARK_DIR="$MARK_REPO/core/<!-- task-number-guard: allow -->"
if mkdir -p "$MARK_DIR" 2>/dev/null; then
  printf 'See Task #254 here.\n' > "$MARK_DIR/x.md"
  set +e
  MARK_OUTPUT="$(sh "$GUARD" --repo "$MARK_REPO" 2>&1)"
  MARK_RC=$?
  set -e
  if [ "$MARK_RC" -ne 1 ] || ! printf '%s\n' "$MARK_OUTPUT" | grep -qF 'x.md:1:See Task #254 here.'; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [marker-in-path-not-exempt]: a path spelling the exemption marker hid a finding; guard exited $MARK_RC:
$(printf '%s\n' "$MARK_OUTPUT" | sed 's/^/    /')"
  fi
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-task-numbers.sh table-driven cases passed (bare/parenthesized/start-of-line/backtick-wrapped/colon-glued/hyphen-glued references caught + shebang/URL-fragment/placeholder-token/exemption-marker/clean-prose/file-anchor-glued excluded + no-vendor-dir/no-md-files structural errors + a stack/-only reference caught alongside a clean core/ + a tooling/ *.md reference caught while a tooling/ *.cjs reference is never scanned + recursive multi-file clean scan spanning core/ and stack/)"

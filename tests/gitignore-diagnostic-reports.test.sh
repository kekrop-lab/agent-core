#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for this repository's own root `.gitignore` (Task #530) — the
# `report.*.json` entry that ignores a Node.js diagnostic report at any
# depth, so an ad-hoc `--report-directory` writing one into the working tree
# cannot be swept into a commit by a routine `git add -A` the way it was in
# the incident that prompted this Task. Also covers the dedicated
# `report-gap-inventory.json` / `report-gap-inventory-group.json` entry
# added by Task #581, once that pair's earlier "neighbouring legitimate
# .json file, must NOT be caught" role in this same file no longer applied.
#
# Every case is proven against the REAL `.git/info/exclude`-equivalent — a
# throwaway `git init`-ed scratch repo carrying an EXACT COPY of this
# repository's own root `.gitignore` (never a hand-typed excerpt, so a future
# edit to the real file is exercised as-is) — via `git check-ignore -q`, the
# same tool git itself consults before `git add`. Nothing here hand-parses
# the glob; git is the oracle.
#
# The candidate filenames are not invented: `report.20260905.213311.47648.0.001.json`
# is the literal name a real `node -e "process.report.writeReport()"` wrote
# on this machine (Node v24.15.0) — confirmed to be the SAME shape whether
# triggered by the default call, `--report-on-fatalerror`, or
# `--report-on-signal`, and unaffected by `--report-compact` (that flag only
# changes the JSON layout inside the file, never the name). `--report-filename`
# was also verified to accept an arbitrary name/extension (e.g. `custom.txt`)
# carrying the identical `environmentVariables`-bearing JSON body — this
# oracle's own "not ignored" cases below include one shaped like that, to
# keep the coverage gap this implies visible rather than silently assumed
# away by only ever testing the shape that happens to be caught.
#
# Usage: sh tests/gitignore-diagnostic-reports.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
GITIGNORE="$REPO_ROOT/.gitignore"

[ -f "$GITIGNORE" ] || { echo "ERROR: .gitignore not found at $GITIGNORE" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/gitignore-diagnostic-reports-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

CASE_REPO="$WORK_DIR/repo"
mkdir -p "$CASE_REPO"
git init -q "$CASE_REPO"
cp "$GITIGNORE" "$CASE_REPO/.gitignore"

FAIL_COUNT=0
FAILURES=""

# assert_ignored <relative-path>
# Plants an empty file at <relative-path> (creating parent directories as
# needed) inside the scratch repo and asserts `git check-ignore -q` claims
# it (exit 0).
assert_ignored() {
  REL="$1"
  PARENT="$(dirname -- "$REL")"
  [ "$PARENT" = "." ] || mkdir -p "$CASE_REPO/$PARENT"
  : > "$CASE_REPO/$REL"

  set +e
  (cd "$CASE_REPO" && git check-ignore -q -- "$REL")
  RC=$?
  set -e

  if [ "$RC" -ne 0 ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [expect ignored: $REL] git check-ignore exit=$RC (expected 0)"
  fi
}

# assert_not_ignored <relative-path>
# Same planting, but asserts `git check-ignore -q` does NOT claim it
# (non-zero exit) — proves the pattern does not over-match a neighbouring
# legitimate .json file.
assert_not_ignored() {
  REL="$1"
  PARENT="$(dirname -- "$REL")"
  [ "$PARENT" = "." ] || mkdir -p "$CASE_REPO/$PARENT"
  : > "$CASE_REPO/$REL"

  set +e
  (cd "$CASE_REPO" && git check-ignore -q -- "$REL")
  RC=$?
  set -e

  if [ "$RC" -eq 0 ]; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [expect NOT ignored: $REL] git check-ignore exit=0 (expected non-zero)"
  fi
}

# --- Node's own default report shape (verified empirically, see header) ---

# At the repository root — the exact incident shape: an ad-hoc
# `--report-directory` with no `--report-filename` writes here.
assert_ignored "report.20260905.213311.47648.0.001.json"

# The same shape, several directories deep — `--report-directory` can point
# anywhere inside the working tree, not only the root.
assert_ignored "sub/dir/report.20260906.010101.123.4.005.json"

# Different digit widths for pid/tid/sequence — the pattern must not be
# accidentally anchored to today's specific field widths.
assert_ignored "a/b/c/report.20991231.235959.9.99.999.json"

# --- Neighbouring legitimate JSON must NOT be caught ---

# A generic, unrelated JSON file at the root.
assert_not_ignored "results.json"

# report-gap-inventory.json / report-gap-inventory-group.json used to be
# tracked root-level files here, cited as the neighbouring "hyphenated, not
# Node's dot-separated report shape" case this entry must not catch. Task
# #581 untracked both (one-shot `tooling/inventory-report-gaps.cjs` output,
# not durable state — see the .gitignore's own comment) and gave them their
# own dedicated ignore entry, so they are now expected IGNORED, not merely
# left alone by the unrelated "report.*.json" entry this file otherwise
# tests. This "report-*" case still checks a different entry than the
# Node-diagnostic "report.*.json" cases above it.
assert_ignored "report-gap-inventory.json"
assert_ignored "report-gap-inventory-group.json"

# "report.json" alone (no timestamp/pid/tid/seq segments at all) is too
# short to match "report.*.json" (that requires content strictly between
# the two literal ".json"-adjacent dots) — a plain report.json some other
# tool might legitimately emit is not caught by this Node-shaped entry.
assert_not_ignored "report.json"

# A custom --report-filename (verified empirically: Node accepts ANY name
# and extension there, e.g. "custom.txt", and still writes the identical
# environmentVariables-bearing JSON body) is NOT of the default shape and
# is deliberately NOT caught by this entry — the gap the .gitignore change
# knowingly leaves open (see the .gitignore comment and Task #530's own
# record for why a stronger, content-based stop was considered and not
# built in this Task).
assert_not_ignored "custom-diagnostic.txt"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: .gitignore's report.*.json entry claims Node's default diagnostic-report shape at any depth and leaves neighbouring legitimate .json files alone, and its dedicated report-gap-inventory*.json entry claims those two root files"
  exit 0
fi

echo "FAILED: $FAIL_COUNT case(s)" >&2
printf '%s\n' "$FAILURES" >&2
exit 1

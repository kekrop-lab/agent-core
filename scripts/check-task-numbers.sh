#!/bin/sh
# ---------------------------------------------------------------------------
# task-numbers guard — the mechanical check behind rule PROC-AUTH-2 (docs/process/instruction-authoring.md)
# that a vendored instruction file carries no task-number references: a
# consumer has its own tracker and its own numbering, so a bare "#254" left
# in a shipped *.md file resolves to nothing over there.
#
# Modelled on tooling/closing-keyword-guard.sh's own shape (a conservative,
# documented heuristic; a plain FOUND/OK report; a --repo override for a
# scratch checkout) — but this check is NOT itself vendored: it scans the
# vendored layers this repository ships to consumers, core/, stack/ AND
# tooling/, directories that exist only in THIS repository (the source of the
# instructions), never in a consumer that has merely vendored them. It lives
# in scripts/ for that reason, the same tier as scripts/check-ci-params-
# drift.cjs and scripts/check-contract-coverage.cjs (real checks over this
# repository's own tree, never shipped onward).
#
# Scan scope is cut on the prose-vs-code axis, not the tree axis: the *.md
# filter below (never the root list) is what keeps this guard on prose a
# consumer reads as contract — a comment inside a vendored *.sh/*.cjs script
# is not prose, nobody proof-reads it, the consumer just runs the file, so an
# internal tracker number there costs the consumer nothing while giving the
# maintainer real defect provenance (coder/project_patterns.md). tooling/ is
# included in VENDOR_DIRS below for the same reason core/ and stack/ already
# were: it too ships to consumers (bootstrap.sh lands its two *.md files,
# e.g. tooling/commands/sync-instructions.md, as the consumer's own
# .claude/commands/*.md) — only its *.md files are prose; its ~945
# tracker-number citations in *.cjs/*.sh files are the accepted, established
# convention and stay out of this guard's reach by the *.md filter alone,
# deliberately, not by an exclusion list.
#
# What it flags: a bare "#<digits>" token — the shape a GitLab task/issue
# reference always takes ("Task #254", "(#347)", "superseding #337"), INCLUDING
# one glued directly onto ordinary punctuation ("note:#254", "seen-#276") —
# anywhere in a *.md file under core/, stack/ OR tooling/. Ordinary English
# punctuation immediately before the "#" (a colon, hyphen, space, paren,
# quote, backtick, or line start) is never treated as "path-like" — only an
# actual path/URL/anchor character is.
#
# What it deliberately excludes, by pattern rather than a hand-maintained
# allowlist — narrowly, to what a shebang or a genuine URL/path fragment
# actually looks like, never a blanket punctuation-boundary class:
#   * A shebang ("#!...") never matches at all — no digit immediately
#     follows the "#".
#   * A URL/path fragment or file-anchor ("...page#87", "http://h/x#12",
#     "workflow.md#8") is excluded specifically when the "#" is glued
#     directly onto an alphanumeric character or a "/" — the shape of a
#     filename, extension or path segment carrying its own fragment, never a
#     tracker mention (which in ordinary English prose is always set off by
#     at least one non-alnum, non-"/" character, even if that's just a colon
#     or hyphen).
#
# Known, accepted false negative (never "fixed" by widening this further):
# a bare `<file>.<ext>#<digits>` anchor — e.g. "workflow.md#8" — reads
# identically to a genuine file-anchor reference and a hypothetical glued
# tracker mention with no punctuation at all ("issue#254"); this guard always
# treats that shape as an anchor, since the former is common in this
# repository's own prose and the latter is not idiomatic English. A genuine
# glued-alnum tracker mention that needs to be caught must be rewritten with
# even one separating character (a space, colon, or hyphen already suffices).
#
# A rare legitimate case this heuristic still cannot exclude is never
# "fixed" by weakening the pattern above: mark the line with the literal,
# greppable exemption comment "<!-- task-number-guard: allow -->" instead —
# an explicit exception, never a silent or bulk carve-out. (No line in this
# repository currently needs it: a format-documentation example that would
# otherwise trip this guard, core/workflow.md §7's `depends-on` bare-iid
# grammar, is written using the placeholder token "#<n>" instead — a form
# this pattern never matches at all, since no digit follows the "#" — so the
# exemption marker was not needed there.)
#
# Usage:
#   sh scripts/check-task-numbers.sh [--repo <path>]
#
#   --repo   optional, default ".". Scan <repo>/core/**/*.md,
#            <repo>/stack/**/*.md and <repo>/tooling/**/*.md instead of
#            ./core/**/*.md, ./stack/**/*.md and ./tooling/**/*.md — a
#            scratch checkout the oracle test builds for itself, mirroring
#            closing-keyword-guard.sh's own --repo flag. Whichever of the
#            three directories actually exists under --repo is scanned; it
#            is an error only when NONE is present, or when the ones present
#            carry no *.md file at all.
#
# Prints one "FOUND: <path>:<line>:<text>" line per offending occurrence
# (skipping any line carrying the exemption marker above), then a single
# summary ERROR line and a non-zero exit when at least one was found. Prints
# a single OK line and exits 0 on a clean scan.
# ---------------------------------------------------------------------------
set -eu

REPO="."

usage() {
  sed -n '/^# Usage:/,/^# a single OK line/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --repo) REPO="$2"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "ERROR: unrecognized argument '$1'" >&2; usage ;;
  esac
done

# The vendored layers this repository ships to consumers — core/ always,
# stack/<name>/ opt-in per stack, tooling/ for its two *.md files (its
# *.cjs/*.sh files are excluded by the *.md filter below, not by this list —
# see the header comment). Scan whichever of these actually exists under
# --repo (a scratch fixture routinely builds only a subset).
VENDOR_DIRS="core stack tooling"

EXEMPT_MARKER='<!-- task-number-guard: allow -->'

# A tracker-shaped "#<digits>" NOT immediately preceded by a URL/path/anchor
# character (alnum or "/") — see header comment: ordinary punctuation (colon,
# hyphen, space, paren, quote, backtick) or line start is a genuine tracker
# citation, only alnum/"/" is path-like. The boundary character (or line
# start) is included in the match on purpose, so the printed hit still reads
# naturally.
HIT_RE='(^|[^[:alnum:]/])#[0-9]+'

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-task-numbers.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT
FILES_LIST="$WORK_DIR/files"
HITS_FILE="$WORK_DIR/hits"
: > "$FILES_LIST"
: > "$HITS_FILE"

# find, not a shell glob: *.md under each vendored root needs to reach every
# nesting depth, and a bare shell glob does not recurse. Scoped to a small,
# already-known set of subtrees — never the filesystem-wide search
# field-notes.md warns against.
FOUND_ANY_DIR=0
for d in $VENDOR_DIRS; do
  DIR_PATH="$REPO/$d"
  [ -d "$DIR_PATH" ] || continue
  FOUND_ANY_DIR=1
  find "$DIR_PATH" -type f -name '*.md' >> "$FILES_LIST"
done

if [ "$FOUND_ANY_DIR" -eq 0 ]; then
  echo "ERROR: none of '$REPO/core', '$REPO/stack', '$REPO/tooling' is a directory" >&2
  exit 1
fi

sort -o "$FILES_LIST" "$FILES_LIST"

FILE_COUNT="$(wc -l < "$FILES_LIST" | tr -d ' ')"
if [ "$FILE_COUNT" -eq 0 ]; then
  echo "ERROR: no *.md files found under '$REPO/core', '$REPO/stack' or '$REPO/tooling'" >&2
  exit 1
fi

# One grep -l over ALL files finds which of them hit at all (a per-file
# three-process pipeline costs ~60 ms per process start on Windows x 87 files);
# on a clean tree that is the only process. Only the files it lists are then
# read line by line: grep -n of that single file (so grep's own text for a
# binary file, "Binary file <path> matches", is kept), the exemption marker
# dropped from the grep output of that file alone (never from the path), and
# every surviving line prefixed with the file path by printf, which leaves
# "&", "\" and "#" in a path as they are.
set --
while IFS= read -r f; do
  [ -z "$f" ] && continue
  set -- "$@" "$f"
done < "$FILES_LIST"
if [ $# -gt 0 ]; then
  grep -lE "$HIT_RE" "$@" /dev/null 2>/dev/null | while IFS= read -r f; do
    grep -nE "$HIT_RE" "$f" 2>/dev/null | grep -vF "$EXEMPT_MARKER" | while IFS= read -r l || [ -n "$l" ]; do
      printf '%s:%s\n' "$f" "$l"
    done >> "$HITS_FILE" || true
  done || true
fi

HIT_COUNT="$(wc -l < "$HITS_FILE" | tr -d ' ')"

if [ "$HIT_COUNT" -gt 0 ]; then
  sed 's/^/FOUND: /' "$HITS_FILE"
  echo ""
  echo "ERROR: $HIT_COUNT task-number reference(s) found in $FILE_COUNT scanned .md file(s) under '$REPO/core', '$REPO/stack' and/or '$REPO/tooling' (PROC-AUTH-2: a vendored instruction file carries no task-number references) — restate the rule without the number, move the rationale to docs/, delete it if it carries nothing, or mark a genuine exception on that line with '$EXEMPT_MARKER'." >&2
  exit 1
fi

echo "OK: no task-number references found in $FILE_COUNT .md file(s) scanned under '$REPO/core', '$REPO/stack' and/or '$REPO/tooling'"

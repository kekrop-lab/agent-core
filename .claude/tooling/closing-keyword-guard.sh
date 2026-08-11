#!/bin/sh
# VENDORED from agent-core@v1.14.1 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# closing-keyword guard — the mechanical pre-merge check behind
# core/workflow.md §6 / core/field-notes.md §5: a closing keyword ("Closes
# #N", "Fixes #N", "Resolves #N", ...) auto-closes whatever tracker item it
# names the moment it lands on the default branch, through EITHER of the two
# channels GitLab scans independently — the MR's title/description, and any
# commit message merged onto that branch. The merge commit's own
# `%{issues}` template placeholder only *displays* references already found
# this way; it is not itself the channel through which closing happens. A
# description-only check is not enough on its own: a run that checks the MR
# description faithfully can still ship a closing keyword that was copied
# into a commit message instead — the failure mode this script exists to
# stop from recurring as a matter of habit rather than a mechanical check.
#
# This script covers the commit-message channel only (a habit/eyeball check
# already covers the MR description, and a description is a single string a
# human reads in one place anyway). It is deliberately independent of any
# tracker/API call — pure `git log` plus a keyword+reference regex — so it
# runs identically for any consumer of this vendored `tooling/` layer,
# against any git host.
#
# What it is NOT: a re-implementation of GitLab's own closing-keyword parser
# (the exact keyword list, cross-project "group/project#N" refs, "and"/comma
# separated lists, full-text URL references, ...). It is a deliberately
# conservative heuristic tuned to the one shape that actually caused the
# incident this script exists for — a closing keyword immediately (within a
# short span) followed by an item reference on the same line, allowing for
# an optional "owner/repo" prefix on the reference. A hit is always worth a
# human look; the absence of a hit is not a formal proof that no exotic
# GitLab-recognized phrasing exists, and the script's own header says so
# rather than overclaiming.
#
# Usage:
#   sh tooling/closing-keyword-guard.sh --default-branch <branch> [--ref <ref>] [--repo <path>]
#
#   --default-branch  required. The branch closing keywords must never
#                      target early — normally the repository's own default
#                      branch (a project fact, project_params.md §1), passed
#                      as a local or remote-tracking ref the checkout already
#                      has (e.g. "master" or "origin/master").
#   --ref              optional, default "HEAD". The tip of the branch being
#                      scanned — normally the task branch about to be
#                      proposed/merged.
#   --repo              optional, default ".". Run `git` against this working
#                      copy instead of the current directory (e.g. a scratch
#                      clone used to rehearse the guard without touching a
#                      real, pushed branch).
#
# Scans every commit reachable from --ref but not from --default-branch
# (`git log <default-branch>..<ref>`) — i.e. exactly the commits the branch
# would contribute if merged — for a closing keyword followed, within the
# same line, by an item reference. Prints every hit (short sha + the
# offending line) and exits non-zero if any are found; prints a single OK
# line and exits 0 on a clean range, including the degenerate case of zero
# commits in range.
# ---------------------------------------------------------------------------
set -eu

DEFAULT_BRANCH=""
REF="HEAD"
REPO="."

usage() {
  echo "Usage: $0 --default-branch <branch> [--ref <ref>] [--repo <path>]" >&2
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --default-branch) DEFAULT_BRANCH="$2"; shift 2 ;;
    --ref) REF="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "ERROR: unrecognized argument '$1'" >&2; usage ;;
  esac
done

if [ -z "$DEFAULT_BRANCH" ]; then
  echo "ERROR: --default-branch is required" >&2
  usage
fi

if [ ! -d "$REPO" ]; then
  echo "ERROR: --repo '$REPO' is not a directory" >&2
  exit 1
fi

# GitLab's own closing-keyword vocabulary (case-insensitive): the three verb
# families it recognizes (close/fix/resolve), each in its four inflections.
KEYWORD_RE='(close|closes|closed|closing|fix|fixes|fixed|fixing|resolve|resolves|resolved|resolving)'
# An item reference: a plain "#123", optionally prefixed with a cross-project
# "owner/repo" path (GitLab's own cross-project closing-reference form).
REF_RE='([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#[0-9]+'
# Keyword, then up to 20 characters of connective filler ("the ", ": ", ",
# and " ...) on the SAME line, then a reference. The short window is what
# keeps this a "keyword directly targeting a reference" check rather than a
# match on any commit that happens to mention both a verb and a hash number
# somewhere in an unrelated sentence.
HIT_RE="\\b${KEYWORD_RE}\\b.{0,20}${REF_RE}"

RANGE="${DEFAULT_BRANCH}..${REF}"

COMMITS_FILE="$(mktemp 2>/dev/null || echo /tmp/closing-keyword-guard-commits.$$)"
trap 'rm -f "$COMMITS_FILE"' EXIT

if ! git -C "$REPO" log --format=%H "$RANGE" > "$COMMITS_FILE" 2>/dev/null; then
  echo "ERROR: 'git log $RANGE' failed in '$REPO' — check that both --default-branch and --ref resolve there" >&2
  exit 1
fi

COMMIT_COUNT="$(wc -l < "$COMMITS_FILE" | tr -d ' ')"

if [ "$COMMIT_COUNT" -eq 0 ]; then
  echo "OK: no commits in $RANGE — nothing to scan"
  exit 0
fi

HIT_COUNT=0
while IFS= read -r sha; do
  [ -z "$sha" ] && continue
  # Scan line-by-line: a hit requires the keyword and the reference on the
  # SAME line, matching how this pattern actually appears in a real commit
  # message subject/body line.
  MATCHES="$(git -C "$REPO" log -1 --format=%B "$sha" | grep -inE "$HIT_RE" || true)"
  if [ -n "$MATCHES" ]; then
    HIT_COUNT=$((HIT_COUNT + 1))
    SHORT="$(git -C "$REPO" rev-parse --short "$sha")"
    echo "FOUND: commit $SHORT carries a closing-keyword reference:"
    printf '%s\n' "$MATCHES" | sed 's/^/    /'
  fi
done < "$COMMITS_FILE"

if [ "$HIT_COUNT" -gt 0 ]; then
  echo ""
  echo "ERROR: $HIT_COUNT commit(s) in $RANGE carry a closing-keyword reference — rewrite the offending message(s) (reference the item as plain #N instead) before this branch may merge." >&2
  exit 1
fi

echo "OK: no closing-keyword references found in $COMMIT_COUNT commit(s) in $RANGE"

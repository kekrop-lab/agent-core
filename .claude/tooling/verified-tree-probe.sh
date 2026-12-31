#!/bin/sh
# VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# verified-tree-probe.sh - the verified-tree probe of a release tag pipeline and of a release
# merge request pipeline.
#
# Asks the GitLab API whether the tree this pipeline is about to verify was ALREADY verified
# green by another pipeline (tag case: the release merge request's pipeline; release merge request
# case: the release branch's push pipeline of the same commit), and writes a verdict FILE a heavy job can
# consume with tooling/verified-tree-skip.sh. The probe is a pure READER: it never mutates anything
# and NEVER fails the pipeline - every API error, missing MR, red pipeline, missing job or tree
# mismatch is the verdict "not-verified" with a one-line reason, so a probe that cannot decide
# costs nothing but the full run of the heavy jobs.
#
# "Verified" needs ALL of (tag case):
#   1. a merged merge request exists whose source branch is chore/release-<tag> and whose target
#      is the default branch;
#   2. the newest pipeline OF THAT MERGE REQUEST (source merge_request_event, ref refs/merge-requests/<iid>/head) for its final head commit has status `success`;
#   3. the tag commit's tree equals the head commit's tree (git: fetch the head, compare the two trees);
#   4. at least one job named in VERIFIED_TREE_JOBS ran in that pipeline and has status `success`;
#   5. all of it was read without an API error.
# The declared jobs are judged one by one: one that is missing, skipped or failed there is left out of
# VERIFIED_TREE_JOBS_VERIFIED (it runs in full, the log line names it) and the others stay verified.
# Jobs have different `rules:`, so one absent job must not cost the others their early finish.
#
# "Verified" needs ALL of (release merge request case, Task #1074): the pipeline is a
# merge_request_event pipeline whose source branch is chore/release-vX.Y.Z; the NEWEST push pipeline
# of that branch for exactly $CI_COMMIT_SHA exists and has status `success`; at least one job named in
# VERIFIED_TREE_JOBS succeeded in it (judged one by one, as above); all of it was read without an API
# error. A running or pending, missing, other-sha, failed or no-green-job case is "not verified" with a
# reason: the probe never waits. (A push after the merge request opened is suppressed by GitLab's push/MR dedup, so no push
# pipeline exists for that commit and the merge request pipeline simply runs in full.)
#
# Layout: lookup_tag_case() / lookup_release_mr_case() find the evidence and are the ONLY
# case-specific steps; verify_pipeline() judges the found pipeline and is case-free. A further case
# is a new lookup_*_case() plus one line in the dispatch at the bottom, never a rewrite.
#
# Credentials: the job token goes to curl as a `-K -` config on stdin (never on argv), sent as the
# JOB-TOKEN header - the header a job token is accepted under on the read endpoints used here
# (merge requests, pipelines, pipeline jobs). The tree comparison needs a git checkout with an
# `origin` remote the job can fetch from (a normal CI job's checkout) and `git` in the image.
#
# Classified ci-only, Task #1075/#1074 - runs only inside a tag or release merge request pipeline's probe job, with the job's own token;
# no MCP tool call can produce its verdict file for that pipeline's later jobs.
#
# Usage: sh tooling/verified-tree-probe.sh [--out <verdict-file>]   (default: verified-tree.env)
# Env:   CI_JOB_TOKEN CI_PROJECT_ID CI_COMMIT_TAG CI_PIPELINE_SOURCE CI_MERGE_REQUEST_SOURCE_BRANCH_NAME CI_COMMIT_SHA CI_DEFAULT_BRANCH CI_PIPELINE_ID
#        VERIFIED_TREE_JOBS      space-separated heavy job names to judge
#        VERIFIED_TREE_API_URL   optional API base override (<host>/api/v4); else PRIVATE_API_V4_URL_OVERRIDE
#                                (a runner-reachable host), else CI_API_V4_URL
# Output (a plain file artifact, NEVER a dotenv report - see below - plus one log line): on verified,
#        VERIFIED_TREE_VERDICT=verified,
#        VERIFIED_TREE_EVIDENCE_PIPELINE=<id>, VERIFIED_TREE_NONCE=$CI_PIPELINE_ID (this probe job's
#        own pipeline id) and VERIFIED_TREE_JOBS_VERIFIED=<the declared names that succeeded>; on not-verified ONLY
#        VERIFIED_TREE_VERDICT=not-verified and VERIFIED_TREE_REASON=<the reason line>.
# Why a file and not a dotenv report: a dotenv value is an ordinary job variable, and a project or
# pipeline variable of the same name outranks it, so a hand-set variable could stand in for the
# verdict. tooling/verified-tree-skip.sh reads this FILE only, never the environment.
# Exit:  always 0.
# ---------------------------------------------------------------------------
set -u

OUT="verified-tree.env"
while [ $# -gt 0 ]; do
  case "$1" in
    --out) OUT="${2:-}"; shift ;;
    *) echo "verified-tree-probe: ignoring unknown argument: $1" >&2 ;;
  esac
  shift
done
[ -n "$OUT" ] || OUT="verified-tree.env"

W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT

EVIDENCE=""
JOBS_GREEN=""
JOBS_OTHER=""

# finish <verified|not-verified> <reason> - writes the verdict and ends the job with exit 0.
finish() {
  _verdict="$1"
  _reason="$2"
  {
    printf 'VERIFIED_TREE_VERDICT=%s\n' "$_verdict"
    if [ "$_verdict" = "verified" ]; then
      printf 'VERIFIED_TREE_EVIDENCE_PIPELINE=%s\n' "$EVIDENCE"
      printf 'VERIFIED_TREE_NONCE=%s\n' "$CI_PIPELINE_ID"
      printf 'VERIFIED_TREE_JOBS_VERIFIED=%s\n' "$JOBS_GREEN"
    else
      # No nonce, no evidence: a not-verified file can never be mistaken for a verified one.
      printf 'VERIFIED_TREE_REASON=%s\n' "$_reason"
    fi
  } > "$OUT" || echo "verified-tree-probe: could not write $OUT" >&2
  echo "verified-tree-probe: $_verdict: $_reason"
  exit 0
}

# Fail-fast on a missing input - as a verdict, never as an error exit (the probe never fails).
for v in CI_JOB_TOKEN CI_PROJECT_ID CI_COMMIT_SHA CI_DEFAULT_BRANCH CI_PIPELINE_ID; do
  eval "val=\${$v:-}"
  [ -n "$val" ] || finish not-verified "required variable $v is not set"
done
command -v curl >/dev/null 2>&1 || finish not-verified "curl is not available in this image"
API="${VERIFIED_TREE_API_URL:-${PRIVATE_API_V4_URL_OVERRIDE:-${CI_API_V4_URL:-}}}"
[ -n "$API" ] || finish not-verified "no API url: set VERIFIED_TREE_API_URL or CI_API_V4_URL"
API="${API%/}/projects/$CI_PROJECT_ID"

# api_get <path> - body into $W/body, sets HTTP; any status but 200 is an API error verdict.
api_get() {
  HTTP="$(printf 'header = "JOB-TOKEN: %s"\n' "$CI_JOB_TOKEN" |
    curl -K - -sS --max-time 30 -o "$W/body" -w '%{http_code}' "$API$1" 2>/dev/null)" || HTTP="000"
  [ "$HTTP" = "200" ] || finish not-verified "API error: GET ${1%%\?*} returned HTTP $HTTP"
}

# flat - reads JSON on stdin (an object or an array of objects) and prints one line per object
# holding only that object's own top-level keys (nested objects/arrays dropped), so a field like
# "status" cannot be confused with one of a nested user/commit/pipeline object. No jq needed.
flat() {
  awk 'BEGIN{RS="\001"} {
    s=$0; n=length(s); d=0; ins=0; es=0; base=0; out=""
    t=s; sub(/^[ \t\r\n]+/,"",t); if (substr(t,1,1)=="[") base=1
    for (i=1;i<=n;i++) {
      c=substr(s,i,1)
      if (ins) {
        if (d==base+1) out=out c
        if (es) es=0; else if (c=="\\") es=1; else if (c=="\"") ins=0
        continue
      }
      if (c=="\"") { ins=1; if (d==base+1) out=out c; continue }
      if (c=="{" || c=="[") { d++; if (d==base+1 && c=="{") out="{"; continue }
      if (c=="}" || c=="]") { if (d==base+1 && c=="}") print out "}"; d--; continue }
      if (d==base+1) out=out c
    }
  }'
}
# str_field <key> / num_field <key> - first top-level value of a key in a flat object line.
str_field() { sed -n "s/.*\"$1\":\"\\([^\"]*\\)\".*/\\1/p" | head -n 1; }
num_field() { sed -n "s/.*\"$1\":\\([0-9][0-9]*\\).*/\\1/p" | head -n 1; }

# newest_row - reads flat object lines on stdin, prints the one with the highest numeric top-level id.
# "Newest pipeline" is a safety boundary (an older green pipeline must never mask a newer failed one),
# so it is decided here and never by the order the server happens to return.
newest_row() {
  awk '{ if (match($0, /"id":[0-9]+/)) { v = substr($0, RSTART + 5, RLENGTH - 5) + 0; if (!seen || v > best) { best = v; row = $0; seen = 1 } } }
       END { if (seen) print row }'
}

# --- tag case: the release merge request's final head and its newest pipeline -------------------
lookup_tag_case() {
  _branch="chore/release-$CI_COMMIT_TAG"
  api_get "/merge_requests?state=merged&source_branch=$_branch&target_branch=$CI_DEFAULT_BRANCH&order_by=updated_at&sort=desc&per_page=1"
  _mr="$(flat < "$W/body" | head -n 1)"
  [ -n "$_mr" ] || finish not-verified "no merged merge request from $_branch into $CI_DEFAULT_BRANCH"
  HEAD_SHA="$(printf '%s\n' "$_mr" | str_field sha)"
  [ -n "$HEAD_SHA" ] || finish not-verified "the merged merge request from $_branch carries no head commit"

  # The evidence must be the release merge request's OWN pipeline (source merge_request_event, ref
  # refs/merge-requests/<iid>/head): any other pipeline with the same sha (another branch, a diff-
  # selected merge request run) may have skipped test groups, and its `success` would prove less.
  _iid="$(printf '%s\n' "$_mr" | num_field iid)"
  [ -n "$_iid" ] || finish not-verified "the merged merge request from $_branch carries no iid"
  api_get "/pipelines?sha=$HEAD_SHA&order_by=id&sort=desc&per_page=100"
  _pl="$(flat < "$W/body" | grep '"source":"merge_request_event"' | grep "\"ref\":\"refs/merge-requests/$_iid/head\"" | newest_row)"
  [ -n "$_pl" ] || finish not-verified "no merge request pipeline of the release merge request !$_iid found for its head $HEAD_SHA"
  PIPELINE_ID="$(printf '%s\n' "$_pl" | num_field id)"
  PIPELINE_STATUS="$(printf '%s\n' "$_pl" | str_field status)"
  [ -n "$PIPELINE_ID" ] || finish not-verified "the pipeline of head $HEAD_SHA carries no id"
  EVIDENCE="$PIPELINE_ID"

  # Tree equality through git, not the compare API: measured on the target instance, the job token
  # is refused (404) on /repository/compare and /repository/tree, while a `git fetch` of a commit
  # authenticates with the job's own checkout credentials. Identical commits are trivially equal. The
  # head is fetched by sha (reachable after a merge commit) and, failing that, by the merge request's
  # own ref (a squash leaves the head unreachable from the default branch).
  if [ "$HEAD_SHA" != "$CI_COMMIT_SHA" ]; then
    command -v git >/dev/null 2>&1 || finish not-verified "git is not available in this image"
    if ! git fetch -q --depth=1 origin "$HEAD_SHA" >/dev/null 2>&1; then
      [ -n "$_iid" ] && git fetch -q --depth=1 origin "refs/merge-requests/$_iid/head" >/dev/null 2>&1 ||
        finish not-verified "git fetch of the release merge request head $HEAD_SHA failed"
    fi
    [ "$(git rev-parse FETCH_HEAD 2>/dev/null)" = "$HEAD_SHA" ] ||
      finish not-verified "git fetch of the release merge request head $HEAD_SHA returned another commit"
    _head_tree="$(git rev-parse "FETCH_HEAD^{tree}" 2>/dev/null)"
    _tag_tree="$(git rev-parse "$CI_COMMIT_SHA^{tree}" 2>/dev/null)"
    { [ -n "$_head_tree" ] && [ -n "$_tag_tree" ]; } ||
      finish not-verified "a tree could not be read for the head $HEAD_SHA or the tag commit $CI_COMMIT_SHA"
    [ "$_head_tree" = "$_tag_tree" ] ||
      finish not-verified "tree differs: the tag commit $CI_COMMIT_SHA is not the tree of the release merge request head $HEAD_SHA"
  fi
}

# --- release merge request case: the newest push pipeline of the branch for exactly this commit --
lookup_release_mr_case() {
  _branch="$CI_MERGE_REQUEST_SOURCE_BRANCH_NAME"
  # The query narrows by sha and ref; the filter below re-checks source, ref and sha on every row, so
  # the verdict never rests on the server honouring the query. The newest row is the highest id, chosen
  # client-side, so the order the server returns never matters.
  api_get "/pipelines?sha=$CI_COMMIT_SHA&ref=$_branch&order_by=id&sort=desc&per_page=100"
  _pl="$(flat < "$W/body" | grep '"source":"push"' | grep -F "\"ref\":\"$_branch\"" | grep -F "\"sha\":\"$CI_COMMIT_SHA\"" | newest_row)"
  [ -n "$_pl" ] || finish not-verified "no push pipeline of $_branch found for commit $CI_COMMIT_SHA"
  PIPELINE_ID="$(printf '%s\n' "$_pl" | num_field id)"
  PIPELINE_STATUS="$(printf '%s\n' "$_pl" | str_field status)"
  [ -n "$PIPELINE_ID" ] || finish not-verified "the push pipeline of $_branch for commit $CI_COMMIT_SHA carries no id"
  EVIDENCE="$PIPELINE_ID"
  HEAD_SHA="$CI_COMMIT_SHA"
}

# --- case-free: judge the pipeline found by a lookup ---------------------------------------------
verify_pipeline() {
  [ "$PIPELINE_STATUS" = "success" ] ||
    finish not-verified "pipeline $PIPELINE_ID has status ${PIPELINE_STATUS:-unknown}, not success"
  [ -n "${VERIFIED_TREE_JOBS:-}" ] || finish not-verified "VERIFIED_TREE_JOBS names no job"

  : > "$W/jobs"
  _page=1
  while :; do
    api_get "/pipelines/$PIPELINE_ID/jobs?per_page=100&page=$_page"
    flat < "$W/body" > "$W/page"
    cat "$W/page" >> "$W/jobs"
    [ "$(wc -l < "$W/page")" -ge 100 ] || break
    _page=$((_page + 1))
    [ "$_page" -le 10 ] || finish not-verified "API error: more than 1000 jobs in pipeline $PIPELINE_ID"
  done

  for _job in $VERIFIED_TREE_JOBS; do
    _st=""
    while IFS= read -r _line; do
      if [ "$(printf '%s\n' "$_line" | str_field name)" = "$_job" ]; then
        _st="$(printf '%s\n' "$_line" | str_field status)"
      fi
    done < "$W/jobs"
    if [ "$_st" = "success" ]; then
      JOBS_GREEN="${JOBS_GREEN:+$JOBS_GREEN }$_job"
    else
      _why="did not run"
      [ -z "$_st" ] || _why="status $_st"
      JOBS_OTHER="${JOBS_OTHER:+$JOBS_OTHER, }$_job ($_why)"
    fi
  done
  [ -n "$JOBS_GREEN" ] || finish not-verified "no declared job succeeded in pipeline $PIPELINE_ID: ${JOBS_OTHER:-VERIFIED_TREE_JOBS names no job}"
}

# --- dispatch: one lookup per pipeline kind ------------------------------------------------------
if [ -n "${CI_COMMIT_TAG:-}" ]; then
  lookup_tag_case
elif [ "${CI_PIPELINE_SOURCE:-}" = "merge_request_event" ] &&
  printf '%s\n' "${CI_MERGE_REQUEST_SOURCE_BRANCH_NAME:-}" | grep -Eq '^chore/release-v[0-9]+\.[0-9]+\.[0-9]+$'; then
  lookup_release_mr_case
else
  finish not-verified "not a tag pipeline or a release merge request pipeline: no verified-tree lookup applies"
fi
verify_pipeline
finish verified "tree already verified at pipeline $PIPELINE_ID (head $HEAD_SHA, jobs: $JOBS_GREEN)${JOBS_OTHER:+; not succeeded there, run in full: $JOBS_OTHER}"

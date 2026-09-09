#!/bin/sh
# VENDORED from agent-core@v2.0.17 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# Adoption-notes reconciliation guard — a sibling of
# tooling/milestone-reconcile.sh, for the OTHER "document versus reality"
# gap Task #402 (core/workflow.md §12) found: nothing compared
# adoption/v<X.Y.Z>.md against the set of adoption-entry answers actually
# recorded on the milestone's own closed Tasks. At v2.0.7 the file held one
# entry out of eighteen recorded, and only a human counting caught it — the
# exact failure mode tooling/milestone-reconcile.sh already closed for
# git-truth-vs-milestone, applied here to file-truth-vs-recorded-answers.
#
# What it compares:
#   * recorded truth — every Task-type item (GraphQL `types: [TASK]`)
#     carrying the given milestone AND in the CLOSED state, classified by
#     its own finalized execution report's `adoptionEntryText`
#     (`core/task-close.md`'s Adoption-Entry Recording section) via
#     tooling/milestone-reconcile-adoption-outcome.cjs's three buckets:
#       - "requires-entry"   — a drafted adoption entry was recorded; the
#         adoption-notes file must represent it.
#       - "no-entry-needed"  — the Task explicitly recorded the negative
#         answer (a leading "no adoption entry" sentinel, case-insensitive
#         — see that module's own header, including its #404 QUALIFIED-
#         negative narrowing). A recorded "no" is a decision, never a gap,
#         and must NOT be reported as missing.
#       - "missing"          — no finalized report, a still-draft report, or
#         a finalized report with no adoptionEntryText at all: the
#         close-time question was never actually answered either way.
#   * file truth — the project's adoption-notes file for this release
#     (`--adoption-dir/--milestone.md`, default `adoption/v<X.Y.Z>.md`,
#     `adoption/README.md`'s own naming convention). Read as a SET of iids,
#     not a count (#404) — see "Set comparison, not a count" below for how.
#
# Set comparison, not a count (#404 — replaces the ORIGINAL count-only check,
# recorded below for what changed and why). At v2.0.7 this script's own
# first version compared two INTEGERS: 18 recorded "requires-entry" answers,
# 18 `## ` section headings in the file — equal, so it printed OK. The sets
# were NOT equal: the file was missing #402's own entry (the Task that built
# this tool) and carried a stale #392 section the ORIGINAL classifier
# wrongly called "no-entry-needed" (a defect #404 also fixed, in
# milestone-reconcile-adoption-outcome.cjs — see that module's own header).
# Two errors in opposite directions cancelled and the release looked
# reconciled when it was not — the exact failure mode this script exists to
# catch, reproduced one level up from the incident that first motivated it.
#
# The identity key that makes a real set comparison possible: `## #NNN —
# <title>` (or, for a Tech-Writer consolidation, `## #NNN, #MMM — <title>`)
# is now a REQUIRED heading shape, not an accident — decided explicitly and
# recorded in `adoption/README.md`'s own "No tracker references" section
# (#404): that rule bans a tracker reference in an entry's BODY (the four
# prose fields), never in its `##` heading. This is a NEW interpretation
# adopted for this release, not a restatement of prior universal practice:
# checked against every pre-existing adoption file, v1.15.0 through v2.0.3
# (21 of 25 files) use purely descriptive headings with no tracker anchor
# at all; the `#NNN — ` shape only starts appearing partway through v2.0.4
# and becomes consistent from v2.0.5 on. It stays the identity key going
# forward because it has already shipped in three tags (v2.0.4, v2.0.5,
# v2.0.6) and because it is the only mechanical identity key this file's
# own text already carries — see `adoption/README.md`'s own dated decision
# for the full record, including the HTML-comment-anchor alternative
# considered and deliberately deferred. Every `#[0-9]+` found in the text
# before the heading's own " — " title separator is one Task iid this
# section stands for.
#
# Which direction(s) block (decided here, per Task #404's own instruction —
# read this before changing either list below):
#   * "missing" (recorded truth) is ALWAYS blocking — a closed Task with no
#     recorded answer either way is not a reconciled release, the same
#     standard tooling/milestone-reconcile.sh already holds git truth to.
#   * "MISSING" (a Task classified "requires-entry" whose own iid appears in
#     NO heading anchor in the file) BLOCKS (exit 1) — this is the v2.0.7
#     incident itself, now caught by name instead of hidden behind a
#     matching total. A legitimate Tech-Writer CONSOLIDATION (several
#     recorded Tasks folded into one `##` section) no longer needs a manual
#     override the way the old count-only check required: as long as the
#     consolidated heading lists every one of the folded Tasks' iids (the
#     `adoption/README.md`-mandated shape, already this project's own
#     practice — see `adoption/v2.0.6.md`), every one of them is present in
#     the file's own anchor set and MISSING stays empty for all of them. A
#     consolidated section whose heading does NOT list every folded Task's
#     iid is not distinguishable from a genuine gap and correctly blocks —
#     the remedy is to add the missing iid to the heading, not to override
#     this check.
#   * "EXTRA" (a heading anchor present in the file for an iid this run did
#     NOT classify "requires-entry") is reported, but NEVER blocks — the
#     same asymmetry #402's original design already drew, still true now
#     that identity-matching exists: a genuinely stale section (authored from
#     a diff instead of a recorded answer, `core/workflow.md` §12's own "this
#     step collects those answers; it never authors one from the diff
#     itself" rule) and a legitimate hand-edited/extra section both produce
#     an EXTRA anchor, and only a human reading the section can tell them
#     apart. Never a silent pass either way, though (#403's own established
#     norm for this script's judgement calls): EXTRA is always printed by
#     name, exactly the "no tracker references" reasoning above.
#
# A missing adoption file is the normal case (a release that asked nothing
# of a consumer — `adoption/README.md`): this script never blocks on the
# file's mere absence, only when it is absent (0 anchors) while at least one
# Task is classified "requires-entry" — reported the same way as any other
# MISSING iid.
#
# Scope: Task-type items only, CLOSED only — an open Task carrying the
# milestone as a mid-cycle hypothesis has nothing finalized to read yet, and
# comparing it here would misreport it as "missing" for a reason that has
# nothing to do with an unreconciled adoption file (the identical scoping
# argument tooling/milestone-reconcile.sh's own header makes for excluding
# Issues from ITS git-truth comparison).
#
# Why GraphQL for milestone truth, not REST: the same reason
# tooling/milestone-reconcile.sh already gives (see its own header) — a REST
# issue object nests a full milestone:{...,"iid":...} object with its own
# competing field names inside every item, defeating a flat grep/sed
# extraction; GraphQL asks for exactly `iid` and `state` and nothing else.
# `state` is extracted the same line-oriented way `iid` already is (two
# independent `grep -oE` passes over the same paginated response body, paired
# positionally by `paste`) rather than a real per-node object split: this
# query requests only these two scalar fields per node, and nothing else in
# the response body carries either key (`pageInfo` has no `iid`/`state`), so
# positional pairing is exactly as safe as it is convenient — the Nth `iid`
# match and the Nth `state` match are the Nth node, left to right, because
# GraphQL serializes both a node's own fields and the node list itself in
# request/array order. At runtime this script also asserts the iid/state
# extraction stayed paired 1:1 per page (equal line counts) BEFORE pasting
# them together — see the pagination loop below; a future extraction mistake
# that desyncs the two lists fails loudly instead of silently reproducing
# #403 (item 3 below) by pairing an iid with the wrong node's state, or with
# nothing at all.
#
# `state` casing contract (#403): this project's `issues(...)` query returns
# GraphQL's `IssueState` enum, whose values are lowercase (opened/closed/
# locked — REST's own vocabulary), NOT the uppercase OPEN/CLOSED of the
# UNRELATED `WorkItemState` enum `workItems(iids:...)` returns (the query
# tooling/mcp-gitlab/work-items.cjs uses instead — a different GraphQL type
# entirely). Verified empirically, probed directly against this project's
# own live instance with this exact query (Task #403): `{"iid":"402",
# "state":"closed"}`. The FIX here is not "widen the regex to the casing
# observed once" — it is: this script now extracts any alphabetic `state`
# value (not only an OPEN/CLOSED literal) and normalizes it to uppercase at
# the parsing boundary, immediately after extraction and before any
# comparison, then compares the normalized value against "CLOSED". This
# survives EITHER casing GitLab might send (the GraphQL spec itself does not
# guarantee an enum's serialized casing stays fixed across API versions —
# only IssueState's OBSERVED live value is lowercase, nothing here assumes
# that is guaranteed to stay that way), rather than re-hardcoding a second
# casing assumption in its place. #403's own incident: the ORIGINAL version
# of this script grepped `'"state":"(OPEN|CLOSED)"'` — the WRONG,
# WorkItemState vocabulary — against this exact query's real (lowercase)
# response, matched zero rows, and printed OK having classified no Task at
# all. `scripts/contract-check.cjs`'s own `graphql-issues-milestone-state`
# contract point (added alongside this fix) now checks this vocabulary live,
# on every tagged release.
#
# The sibling script, tooling/milestone-reconcile.sh, queries the SAME
# `issues(milestoneTitle: ..., types: [TASK])` connection but requests only
# `iid` from each node — never `state` at all (it fetches every Task-type
# item carrying the milestone, regardless of state, then diffs iids against
# git truth; see its own header, "milestone truth"). It was therefore never
# vulnerable to this defect class: there is no `state` extraction anywhere
# in it to get the vocabulary wrong. Verified by reading that script rather
# than assumed.
#
# No project fact is hardcoded: host, project, milestone title and the
# adoption directory are all parameters. This script ships in the portable
# `tooling/` layer (vendored verbatim into every consumer via bootstrap.sh's
# directory walk over tooling/) and must carry nothing true only of one
# project — including project_params.md's own adoption-directory VALUE,
# which is why --adoption-dir exists rather than a hardcoded "adoption/".
#
# Dependencies: sh, curl, coreutils (sort, mktemp, grep -E, sed, paste, wc),
# awk, node (unconditional here, unlike the sibling script — EVERY closed
# milestone Task needs its report classified, not just a raw-bucket subset,
# so there is no "empty bucket, no Node needed" fast path to skip it).
# Deliberately NEVER `comm`, unlike tooling/milestone-reconcile.sh's own set
# comparison: this script's own end-to-end CI job
# (milestone-reconcile-adoption-state-test) runs on agent-core-ci:1, which
# ships bare busybox with no coreutils and no per-job `apk add`
# (Dockerfile.ci's own header) — the #404 set comparison below uses `awk`
# instead, the same set-membership technique
# tests/generated-ci-job-deps.test.sh's own compare_apk_deps() already uses
# for the identical reason.
#
# Usage:
#   GITLAB_TOKEN=<pat> milestone-reconcile-adoption.sh \
#       --host <base-url> --project <full-path> --milestone <vX.Y.Z> \
#       [--repo <path>] [--adoption-dir <dir>]
#
#   --host           GitLab base URL, e.g. https://gitlab.example.com (no
#                     trailing /api).
#   --project        The project's full path, e.g.
#                     my-group/my-subgroup/my-project (NOT url-encoded, NOT
#                     the numeric id). Used as GraphQL's project (fullPath:)
#                     and, percent-encoded, as the REST `projects/:id` path
#                     segment.
#   --milestone      The version milestone's title, e.g. v1.10.0. Must match
#                     core/workflow.md §12's v<X.Y.Z> naming convention —
#                     also the adoption file's own base name
#                     (adoption/README.md).
#   --repo           Path to the working copy the adoption file is read
#                     from (a plain file read — this script never runs git).
#                     Default: ".".
#   --adoption-dir   Directory (relative to --repo) the adoption-notes files
#                     live in. Default: "adoption" (this repository's own
#                     value, project_params.md §9's "Adoption notes
#                     channel" — a consumer with a different directory
#                     passes its own here).
#
#   GITLAB_TOKEN — a PAT with `api` scope on the target project. Same
#   resolution order as tooling/milestone-reconcile.sh (see its own header,
#   "GITLAB_TOKEN"): an already-exported value always wins; when unset, this
#   script resolves <main-worktree-root>/.claude/secrets/gitlab/architect.pat
#   (falling back to agent.pat) itself, ONLY when --host names the same
#   GitLab instance as this checkout's own `origin` remote. Never passed on
#   the command line; sent via a curl -K config read from stdin.
#
# Exit status: 0 when the "missing" (recorded-truth) list is empty AND every
# "requires-entry" Task's own iid appears in the file's own heading-anchor
# set (i.e. the set-comparison "MISSING" list, #404, is empty too); 1 when
# either fails, or on any precondition/request/parse failure. A stale "EXTRA"
# anchor (present in the file, not recorded "requires-entry") is reported but
# never affects the exit status — see "Which direction(s) block" above.
#
# Classified agent-facing, Task #445 — the Architect's own release-checklist
# step 8 (workflow.md §12, task-close.md); architect.pat/agent.pat local
# slash-command resolution above; not wired into any CI job. See
# docs/decisions/tooling-execution-contexts.md.
# ---------------------------------------------------------------------------
set -eu

usage() {
  sed -n '/^# Usage:/,/^# Exit status:/p' "$0" | sed 's/^# \{0,1\}//'
}

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ADOPTION_CLASSIFIER="$SCRIPT_DIR/milestone-reconcile-adoption-outcome.cjs"

HOST=""
PROJECT=""
MILESTONE=""
REPO="."
ADOPTION_DIR="adoption"

while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --milestone) MILESTONE="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --adoption-dir) ADOPTION_DIR="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

[ -n "$HOST" ]      || { echo "ERROR: --host is required" >&2; exit 1; }
[ -n "$PROJECT" ]   || { echo "ERROR: --project is required (GraphQL full path)" >&2; exit 1; }
[ -n "$MILESTONE" ] || { echo "ERROR: --milestone is required (e.g. v1.10.0)" >&2; exit 1; }
[ -n "$ADOPTION_DIR" ] || { echo "ERROR: --adoption-dir must not be empty" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH — required to read each closed Task's execution report" >&2; exit 1; }
[ -f "$ADOPTION_CLASSIFIER" ] || { echo "ERROR: $ADOPTION_CLASSIFIER not found" >&2; exit 1; }

if [ -z "${GITLAB_TOKEN:-}" ]; then
  # Same PAT-file fallback as tooling/milestone-reconcile.sh (see its own
  # header, "GITLAB_TOKEN") — resolved from the MAIN worktree's root so a
  # role dispatched into a linked worktree needs no PAT file copied into it,
  # and gated on --host naming the SAME instance as this checkout's own
  # `origin` remote, so a this-instance-only credential is never sent to an
  # arbitrary --host.
  host_of() {
    case "$1" in
      http://*|https://*) : ;;
      *) return 1 ;;
    esac
    _ho_scheme="${1%%://*}"
    _ho_rest="${1#*://}"
    case "$_ho_rest" in
      */*) _ho_authority="${_ho_rest%%/*}" ;;
      *) _ho_authority="$_ho_rest" ;;
    esac
    _ho_authority="${_ho_authority#*@}"
    printf '%s://%s' "$_ho_scheme" "$_ho_authority"
  }

  GIT_COMMON_DIR="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
  if [ -n "$GIT_COMMON_DIR" ]; then
    ORIGIN_URL="$(git remote get-url origin 2>/dev/null || true)"
    TARGET_HOST_ID="$(host_of "$HOST" 2>/dev/null || true)"
    ORIGIN_HOST_ID="$(host_of "$ORIGIN_URL" 2>/dev/null || true)"
    if [ -n "$ORIGIN_HOST_ID" ] && [ -n "$TARGET_HOST_ID" ] && [ "$ORIGIN_HOST_ID" = "$TARGET_HOST_ID" ]; then
      SECRETS_DIR="$(dirname "$GIT_COMMON_DIR")/.claude/secrets/gitlab"
      if [ -f "$SECRETS_DIR/architect.pat" ]; then
        GITLAB_TOKEN="$(tr -d '\r\n' < "$SECRETS_DIR/architect.pat")"
      elif [ -f "$SECRETS_DIR/agent.pat" ]; then
        GITLAB_TOKEN="$(tr -d '\r\n' < "$SECRETS_DIR/agent.pat")"
      fi
    fi
  fi
fi

TOKEN="${GITLAB_TOKEN:-}"
[ -n "$TOKEN" ] || {
  echo "ERROR: GITLAB_TOKEN is not set, and no PAT file was found." >&2
  echo "       CI: export GITLAB_TOKEN (a PAT with the api scope on the target project)." >&2
  echo "       Local: place a PAT with the same scope at" >&2
  echo "       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat)," >&2
  echo "       or export GITLAB_TOKEN yourself before running this script." >&2
  exit 1
}

case "$PROJECT" in
  *[!A-Za-z0-9._/-]*|"")
    echo "ERROR: --project '$PROJECT' must contain only letters, digits, '.', '_', '/', '-' (a GraphQL full path, not a URL-encoded one)" >&2
    exit 1
    ;;
esac
case "$MILESTONE" in
  *[!A-Za-z0-9.-]*|"")
    echo "ERROR: --milestone '$MILESTONE' must contain only letters, digits, '.', '-'" >&2
    exit 1
    ;;
esac
case "$MILESTONE" in
  v[0-9]*.[0-9]*.[0-9]*) : ;;
  *)
    echo "ERROR: --milestone '$MILESTONE' does not look like v<X.Y.Z> (core/workflow.md §12: every milestone the release checklist creates matches its release tag, and the adoption file is named after it)" >&2
    exit 1
    ;;
esac

[ -d "$REPO" ] || { echo "ERROR: --repo '$REPO' is not a directory" >&2; exit 1; }

HOST="${HOST%/}"
GRAPHQL_URL="$HOST/api/graphql"
PROJECT_ENC="$(printf '%s' "$PROJECT" | sed 's#/#%2F#g')"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
GQL_BODY_FILE="$WORK_DIR/gql-body.json"
REST_BODY_FILE="$WORK_DIR/rest-body.json"
REST_HDR_FILE="$WORK_DIR/rest-headers.txt"
CLOSED_IIDS_FILE="$WORK_DIR/closed-iids.txt"
ALL_TASK_IIDS_FILE="$WORK_DIR/all-task-iids.txt"
REQUIRES_ENTRY_FILE="$WORK_DIR/requires-entry.txt"
# #403 rework r2: a SEPARATE control file, one bare classified iid per line,
# NEVER any Task-authored text — the consistency assert below re-derives its
# count from THIS file, never from $REQUIRES_ENTRY_FILE's own prose. See the
# assert's own comment for why the two must never share a channel.
REQUIRES_ENTRY_IIDS_FILE="$WORK_DIR/requires-entry-iids.txt"
NO_ENTRY_NEEDED_FILE="$WORK_DIR/no-entry-needed.txt"
MISSING_FILE="$WORK_DIR/missing.txt"

# Same curl-config-via-stdin discipline as tooling/milestone-reconcile.sh
# (see its own header comment) — argv is world-readable on the host.
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\nheader = "Content-Type: application/json"\n' "$TOKEN" | curl -K - "$@"
}

graphql_post() {
  ESCAPED="$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  PAYLOAD_FILE="$WORK_DIR/gql-payload.json"
  printf '{"query":"%s"}' "$ESCAPED" > "$PAYLOAD_FILE"
  curl_auth -sS -o "$GQL_BODY_FILE" -w '%{http_code}' --data-binary @"$PAYLOAD_FILE" "$GRAPHQL_URL"
}

check_gql_ok() {
  if [ "$1" != "200" ]; then
    echo "ERROR: GraphQL request to $GRAPHQL_URL failed with HTTP $1" >&2
    cat "$GQL_BODY_FILE" >&2
    exit 1
  fi
  if grep -q '"errors"' "$GQL_BODY_FILE"; then
    echo "ERROR: GraphQL response from $GRAPHQL_URL carried an 'errors' field:" >&2
    cat "$GQL_BODY_FILE" >&2
    exit 1
  fi
}

check_gql_page_shape() {
  if ! grep -q '"hasNextPage"' "$GQL_BODY_FILE"; then
    echo "ERROR: GraphQL response ($1) did not carry the expected 'hasNextPage' pagination field — malformed or unexpected response shape, not a legitimate empty page:" >&2
    cat "$GQL_BODY_FILE" >&2
    exit 1
  fi
}

rest_get() {
  URL="$1"; shift
  if [ $# -gt 0 ]; then
    curl_auth -sS -o "$REST_BODY_FILE" -D "$REST_HDR_FILE" -w '%{http_code}' -G "$@" "$URL"
  else
    curl_auth -sS -o "$REST_BODY_FILE" -D "$REST_HDR_FILE" -w '%{http_code}' "$URL"
  fi
}

check_rest_ok() {
  if [ "$1" != "200" ]; then
    echo "ERROR: REST request ($2) failed with HTTP $1" >&2
    cat "$REST_BODY_FILE" >&2
    exit 1
  fi
}

check_rest_list_shape() {
  FIRST_CHAR="$(sed -n '1s/^[[:space:]]*\(.\).*/\1/p' "$REST_BODY_FILE")"
  if [ "$FIRST_CHAR" != "[" ]; then
    echo "ERROR: REST response ($1) does not start with '[' — not a JSON array, malformed or unexpected response body:" >&2
    cat "$REST_BODY_FILE" >&2
    exit 1
  fi
}

rest_next_page() {
  sed -n 's/^[Xx]-[Nn]ext-[Pp]age:[[:space:]]*//p' "$REST_HDR_FILE" | tr -d '\r\n'
}

# #402: fetches Task $1's notes (REST projects/:id/issues/:iid/notes,
# paginated) and writes them as ONE valid JSON array to $NOTES_FILE — the
# same mechanic tooling/milestone-reconcile.sh's own fetch_task_notes uses
# (see its own header for why this is handed to Node rather than parsed
# here: real, nested, escaped JSON markdown text).
fetch_task_notes() {
  NOTES_TASK_IID="$1"
  NOTES_FILE="$WORK_DIR/notes-$NOTES_TASK_IID.json"
  PAGE=1
  FIRST=1
  printf '[' > "$NOTES_FILE"
  while :; do
    HTTP_CODE="$(rest_get "$HOST/api/v4/projects/$PROJECT_ENC/issues/$NOTES_TASK_IID/notes" \
      --data-urlencode "per_page=100" \
      --data-urlencode "page=$PAGE")"
    check_rest_ok "$HTTP_CODE" "GET issues/$NOTES_TASK_IID/notes page $PAGE"
    check_rest_list_shape "GET issues/$NOTES_TASK_IID/notes page $PAGE"
    NEXT_PAGE="$(rest_next_page)"
    PAGE_BODY="$(sed -e 's/^\[//' -e 's/\]$//' "$REST_BODY_FILE")"
    if [ -n "$PAGE_BODY" ]; then
      if [ "$FIRST" -eq 1 ]; then
        printf '%s' "$PAGE_BODY" >> "$NOTES_FILE"
        FIRST=0
      else
        printf ',%s' "$PAGE_BODY" >> "$NOTES_FILE"
      fi
    fi
    [ -n "$NEXT_PAGE" ] || break
    PAGE="$NEXT_PAGE"
  done
  printf ']' >> "$NOTES_FILE"
}

echo "== verifying milestone '$MILESTONE' exists on $PROJECT =="
HTTP_CODE="$(graphql_post "query { project(fullPath: \"$PROJECT\") { milestones(title: \"$MILESTONE\") { nodes { id } } } }")"
check_gql_ok "$HTTP_CODE"
if ! grep -q '"id":"gid://gitlab/Milestone/' "$GQL_BODY_FILE"; then
  echo "ERROR: milestone '$MILESTONE' not found on project '$PROJECT' (or the project itself was not found — check --host/--project)" >&2
  exit 1
fi

echo "== fetching CLOSED Task-type items carrying milestone '$MILESTONE' (GraphQL, paginated) =="
: > "$CLOSED_IIDS_FILE"
: > "$ALL_TASK_IIDS_FILE"
AFTER=""
while :; do
  if [ -n "$AFTER" ]; then
    Q="query { project(fullPath: \"$PROJECT\") { issues(milestoneTitle: \"$MILESTONE\", types: [TASK], first: 100, after: \"$AFTER\") { pageInfo { hasNextPage endCursor } nodes { iid state } } } }"
  else
    Q="query { project(fullPath: \"$PROJECT\") { issues(milestoneTitle: \"$MILESTONE\", types: [TASK], first: 100) { pageInfo { hasNextPage endCursor } nodes { iid state } } } }"
  fi
  HTTP_CODE="$(graphql_post "$Q")"
  check_gql_ok "$HTTP_CODE"
  check_gql_page_shape "milestone Task iids/state"
  # Positional pairing of two independent field extractions — see this
  # file's own header, "Why GraphQL for milestone truth", for why that is
  # safe here specifically (nothing else in this query's response shares
  # either key name).
  IID_LIST_FILE="$WORK_DIR/iid-list.txt"
  STATE_LIST_FILE="$WORK_DIR/state-list.txt"
  grep -oE '"iid":"[0-9]+"' "$GQL_BODY_FILE" | grep -oE '[0-9]+' > "$IID_LIST_FILE" || true
  # #403: extract ANY alphabetic state value (never hardcode a casing), then
  # normalize to uppercase at this parsing boundary, before any comparison —
  # see this file's own header, "`state` casing contract", for why this is a
  # deliberate normalizing step and not merely a widened regex.
  grep -oE '"state":"[A-Za-z]+"' "$GQL_BODY_FILE" | sed 's/^"state":"//; s/"$//' | tr '[:lower:]' '[:upper:]' > "$STATE_LIST_FILE" || true
  # #403 item 3: the two extractions must pair 1:1 — this is the general
  # invariant that outlives the specific casing mistake above. A mismatch
  # here means the state extraction failed to match every node on this page
  # (a different regex/shape mistake, not necessarily a casing one) and
  # `paste` below would silently pair some iid with an EMPTY or WRONG state,
  # exactly reproducing #403's own "read Tasks but classified none" failure
  # in a new disguise. Fail loudly instead of pasting through it.
  IID_COUNT="$(wc -l < "$IID_LIST_FILE" | tr -d ' ')"
  STATE_COUNT="$(wc -l < "$STATE_LIST_FILE" | tr -d ' ')"
  if [ "$IID_COUNT" != "$STATE_COUNT" ]; then
    echo "ERROR: parsed $IID_COUNT iid value(s) but $STATE_COUNT state value(s) from the same GraphQL page — the two extractions must pair 1:1 (this file's header, 'Why GraphQL for milestone truth'); a mismatch means the state extraction did not match every node and this run cannot be trusted (#403's own defect class, one level up)." >&2
    exit 1
  fi
  # #403 item 3: the RAW fetched iid count, independent of how many of them
  # turned out CLOSED — this is what tells "a milestone that genuinely has
  # no closed Tasks yet" (this file stays 0) apart from "a milestone that
  # DOES have items but classification silently dropped all of them" (this
  # file is non-zero even though CLOSED_IIDS_FILE below may end up empty).
  cat "$IID_LIST_FILE" >> "$ALL_TASK_IIDS_FILE"
  paste "$IID_LIST_FILE" "$STATE_LIST_FILE" | while IFS="$(printf '\t')" read -r P_IID P_STATE; do
    [ -n "$P_IID" ] || continue
    if [ "$P_STATE" = "CLOSED" ]; then
      echo "$P_IID" >> "$CLOSED_IIDS_FILE"
    fi
  done
  if grep -q '"hasNextPage":true' "$GQL_BODY_FILE"; then
    AFTER="$(grep -oE '"endCursor":"[^"]*"' "$GQL_BODY_FILE" | sed 's/^"endCursor":"//; s/"$//')"
    [ -n "$AFTER" ] || { echo "ERROR: pageInfo.hasNextPage was true but endCursor was empty" >&2; exit 1; }
  else
    break
  fi
done
sort -un "$CLOSED_IIDS_FILE" -o "$CLOSED_IIDS_FILE"

# #403 item 3: a non-empty milestone (ALL_TASK_IIDS_FILE, every fetched
# Task-type item regardless of state — a signal untouched by the state
# extraction/comparison above) that nonetheless yields zero CLOSED Tasks
# must never be silently indistinguishable from #403's own incident (24
# closed Tasks read, 0 classified, still printed OK). The per-page
# iid/state parity assert above already guarantees this run's CLOSED_IIDS_FILE
# is trustworthy — this is the honest, explicit report of what that means,
# not a second, redundant computation of it.
ALL_TASK_COUNT="$(sort -un "$ALL_TASK_IIDS_FILE" | wc -l | tr -d ' ')"
if [ "$ALL_TASK_COUNT" -gt 0 ] && [ ! -s "$CLOSED_IIDS_FILE" ]; then
  echo "== milestone '$MILESTONE' carries $ALL_TASK_COUNT Task-type item(s), none CLOSED — a legitimate outcome (nothing closed yet), verified honest by the iid/state parity check above, never the #403 failure mode of silently reading zero =="
elif [ "$ALL_TASK_COUNT" -eq 0 ]; then
  echo "== milestone '$MILESTONE' carries no Task-type items at all — nothing to reconcile =="
fi

echo "== classifying each closed Task's recorded adoption-entry answer =="
: > "$REQUIRES_ENTRY_FILE"
: > "$REQUIRES_ENTRY_IIDS_FILE"
: > "$NO_ENTRY_NEEDED_FILE"
: > "$MISSING_FILE"
# #403 rework: counted HERE, in the same loop that builds the "must appear"
# list below — one source, counted once, so this number can never diverge
# from the list it describes the way a second, independent recount of the
# file's own physical lines could (see the consistency assert just after
# this loop for exactly what that divergence looked like at v2.0.7).
REQUIRES_ENTRY_COUNT=0
if [ -s "$CLOSED_IIDS_FILE" ]; then
  while IFS= read -r CLASSIFY_IID; do
    [ -n "$CLASSIFY_IID" ] || continue
    fetch_task_notes "$CLASSIFY_IID"
    # The classifier's CLI reads {"notes": [...]}, never a bare array — wrap
    # the fetched notes array the same way milestone-reconcile.sh's own
    # OUTCOME_PAYLOAD_FILE construction does (see its header, fetch_task_notes).
    ADOPTION_PAYLOAD_FILE="$WORK_DIR/adoption-payload-$CLASSIFY_IID.json"
    {
      printf '{"notes":'
      cat "$WORK_DIR/notes-$CLASSIFY_IID.json"
      printf '}'
    } > "$ADOPTION_PAYLOAD_FILE"
    CLASSIFY_RESULT="$(node "$ADOPTION_CLASSIFIER" < "$ADOPTION_PAYLOAD_FILE")"
    case "$CLASSIFY_RESULT" in
      REQUIRES-ENTRY:*)
        # A recorded adoptionEntryText MAY itself span several paragraphs
        # (this project's own #392/#393/#398 at v2.0.7) — the `echo` below
        # then appends MORE THAN ONE physical line to $REQUIRES_ENTRY_FILE
        # for this single Task. Counting is therefore done by this counter,
        # incremented exactly once per classified Task, never by counting
        # the file's own lines afterward (`wc -l`, the ORIGINAL defect this
        # rework replaces: it over-counted a 18-Task milestone as 34).
        echo "#$CLASSIFY_IID: ${CLASSIFY_RESULT#REQUIRES-ENTRY: }" >> "$REQUIRES_ENTRY_FILE"
        # #403 rework r2: also record the bare iid, and ONLY the bare iid, in
        # a SEPARATE control file — never mixed with the line above, which
        # carries the Task's OWN free-form reason text and can therefore
        # legitimately contain an embedded paragraph that itself starts with
        # `#<digits>: ` (an ordinary cross-reference to another Task/Issue,
        # this project's own writing style does this routinely). Deriving the
        # consistency count from a file the payload can reach makes the
        # payload able to forge the count; this file carries no payload at
        # all, so it cannot.
        echo "$CLASSIFY_IID" >> "$REQUIRES_ENTRY_IIDS_FILE"
        REQUIRES_ENTRY_COUNT=$((REQUIRES_ENTRY_COUNT + 1))
        ;;
      NO-ENTRY-NEEDED:*) echo "#$CLASSIFY_IID: ${CLASSIFY_RESULT#NO-ENTRY-NEEDED: }" >> "$NO_ENTRY_NEEDED_FILE" ;;
      MISSING:*) echo "#$CLASSIFY_IID: ${CLASSIFY_RESULT#MISSING: }" >> "$MISSING_FILE" ;;
      *) echo "ERROR: $ADOPTION_CLASSIFIER produced unexpected output for #$CLASSIFY_IID: $CLASSIFY_RESULT" >&2; exit 1 ;;
    esac
  done < "$CLOSED_IIDS_FILE"
fi

# #403 rework r2 — internal consistency assert: independently re-derive "how
# many distinct Tasks did the loop above actually classify requires-entry"
# and compare it against the counter the loop just built. r1 re-derived this
# by pattern-matching $REQUIRES_ENTRY_FILE's own prose
# (`grep -cE '^#[0-9]+: '`) — but that file's payload is Task-authored free
# text (`adoptionEntryText`), and this project's own writing style routinely
# opens a paragraph with an ordinary cross-reference like `#711: ...`. Once
# control data (which Tasks were classified) and payload (the text a Task's
# author wrote) share one file, the payload can forge the count: a single
# classified Task whose own recorded text happened to contain such a
# paragraph produced a SECOND `^#[0-9]+: ` match for one Task, and this
# assert fired a false BLOCK on a perfectly legitimate run (kekrop-reviewer,
# MR !445, reproduced against #702's own fixture in
# tests/milestone-reconcile-adoption-state.test.sh).
#
# The fix separates the channels: $REQUIRES_ENTRY_IIDS_FILE carries ONLY a
# bare classified iid per line, written by the SAME loop, and never any
# Task-authored text — the payload has no channel left to reach into. A
# count re-derived from a file the payload cannot touch is immune by
# construction, not by a tighter pattern (a tighter pattern only moves the
# collision, it does not remove it). The two counts are still computed two
# independent ways from what is supposed to be the same fact; if they ever
# disagree, the arithmetic below cannot be trusted to print a verdict —
# refuse instead, the same "a check whose own arithmetic contradicts its own
# output must refuse rather than report" standard this project already holds
# the zero-Tasks-read case to.
REQUIRES_ENTRY_ITEM_COUNT="$(wc -l < "$REQUIRES_ENTRY_IIDS_FILE" | tr -d ' ')"
if [ "$REQUIRES_ENTRY_ITEM_COUNT" != "$REQUIRES_ENTRY_COUNT" ]; then
  echo "ERROR: internal consistency check failed — classified $REQUIRES_ENTRY_COUNT Task(s) as requires-entry while looping, but $REQUIRES_ENTRY_IIDS_FILE carries $REQUIRES_ENTRY_ITEM_COUNT iid(s). A count that disagrees with the list it is supposed to describe is not a trustworthy verdict (this is the #403 rework's own defect class, one level up) — refusing rather than reporting a wrong number." >&2
  exit 1
fi

ADOPTION_FILE="$REPO/$ADOPTION_DIR/$MILESTONE.md"
FILE_IIDS_FILE="$WORK_DIR/file-iids.txt"
: > "$FILE_IIDS_FILE"
if [ -f "$ADOPTION_FILE" ]; then
  SECTION_COUNT="$(grep -c '^## ' "$ADOPTION_FILE" || true)"
  # #404: the identity key — every heading is required to be shaped
  # `## #NNN[, #MMM...] — <title>` (adoption/README.md's own "No tracker
  # references" section, the heading-anchor exception). The anchor is
  # everything before the ` — ` title separator; every `#<digits>` run found
  # in THAT prefix (never the title after it, which the same rule keeps free
  # of tracker references) is one Task iid this section stands for.
  grep -E '^## ' "$ADOPTION_FILE" | while IFS= read -r HEADING_LINE; do
    ANCHOR_PREFIX="$(printf '%s\n' "$HEADING_LINE" | sed -n 's/ — .*//p')"
    printf '%s\n' "$ANCHOR_PREFIX" | grep -oE '#[0-9]+' | tr -d '#'
  done >> "$FILE_IIDS_FILE"
  sort -un "$FILE_IIDS_FILE" -o "$FILE_IIDS_FILE"
else
  SECTION_COUNT=0
fi

echo
echo "== closed Tasks recording an adoption entry that must appear in $ADOPTION_FILE ($REQUIRES_ENTRY_COUNT) =="
if [ -s "$REQUIRES_ENTRY_FILE" ]; then
  sed 's/^/  /' "$REQUIRES_ENTRY_FILE"
else
  echo "  (none)"
fi

echo
echo "== closed Tasks explicitly recording no adoption entry needed — informational only, never blocks =="
if [ -s "$NO_ENTRY_NEEDED_FILE" ]; then
  sed 's/^/  /' "$NO_ENTRY_NEEDED_FILE"
else
  echo "  (none)"
fi

echo
echo "== closed Tasks with no adoption-entry answer recorded at all — the close-time question was never actually answered =="
if [ -s "$MISSING_FILE" ]; then
  sed 's/^/  /' "$MISSING_FILE"
else
  echo "  (none)"
fi

# #404: SET comparison, not a count — see this file's own header, "Set
# comparison, not a count", for the incident this replaces. Set difference
# via awk, never `comm` (this script's dependencies list, above, states why:
# its own end-to-end CI job runs on bare busybox with no coreutils).
#
# set_diff_not_in <lines-file> <exclude-file> — prints every line of
# <lines-file> that does NOT appear in <exclude-file>. The awk NR==FNR idiom
# below is the standard "read file1 into a set, then filter file2" pattern —
# BUT it silently misbehaves when <exclude-file> (the first argument to awk)
# is EMPTY: awk never resets FNR against an empty first file, so NR==FNR
# stays true for every line of the SECOND file too, and every one of them is
# wrongly swallowed into "seen" instead of printed. A missing/empty adoption
# file (SECTION_COUNT 0) is the ORDINARY case this script explicitly
# documents as legitimate (`adoption/README.md`) — so this is not a rare
# edge case to shrug off, it is the exact shape a genuinely unreconciled
# milestone takes, and the awk idiom's failure mode there is "print nothing",
# indistinguishable from "everything already matches". Guarded explicitly
# instead of trusted to the idiom, verified against this exact case with a
# real empty file before this comment was written.
set_diff_not_in() {
  SD_LINES="$1"
  SD_EXCLUDE="$2"
  if [ ! -s "$SD_EXCLUDE" ]; then
    sort -un "$SD_LINES"
    return 0
  fi
  if [ ! -s "$SD_LINES" ]; then
    return 0
  fi
  awk 'NR==FNR{seen[$0]=1;next} !($0 in seen)' "$SD_EXCLUDE" "$SD_LINES" | sort -un
}

MISSING_IIDS_FILE="$WORK_DIR/missing-iids.txt"
EXTRA_IIDS_FILE="$WORK_DIR/extra-iids.txt"
set_diff_not_in "$REQUIRES_ENTRY_IIDS_FILE" "$FILE_IIDS_FILE" > "$MISSING_IIDS_FILE"
set_diff_not_in "$FILE_IIDS_FILE" "$REQUIRES_ENTRY_IIDS_FILE" > "$EXTRA_IIDS_FILE"
MISSING_ANCHOR_COUNT="$(wc -l < "$MISSING_IIDS_FILE" | tr -d ' ')"
EXTRA_ANCHOR_COUNT="$(wc -l < "$EXTRA_IIDS_FILE" | tr -d ' ')"

echo
echo "== $ADOPTION_FILE: $SECTION_COUNT '## ' section(s), $(wc -l < "$FILE_IIDS_FILE" | tr -d ' ') distinct heading-anchor iid(s) (vs. $REQUIRES_ENTRY_COUNT recorded requires-entry Task(s)) =="
if [ "$MISSING_ANCHOR_COUNT" -gt 0 ]; then
  echo "  MISSING (BLOCKING): recorded requires-entry, but no heading anchor in the file — $(sed 's/^/#/' "$MISSING_IIDS_FILE" | tr '\n' ' ')"
  echo "  This is the v2.0.7 incident by name: a Task's own recorded adoption answer has nothing representing it in $ADOPTION_FILE. Add the missing iid's own '## #<iid> — <title>' section (or fold it into an existing consolidated heading, listing its iid alongside the others already there)."
else
  echo "  MISSING: none — every recorded requires-entry Task's own iid appears in a heading anchor."
fi
if [ "$EXTRA_ANCHOR_COUNT" -gt 0 ]; then
  echo "  EXTRA (informational, never blocks): a heading anchor in the file for an iid this run did not classify requires-entry — $(sed 's/^/#/' "$EXTRA_IIDS_FILE" | tr '\n' ' ')"
  echo "  Never silently passed (#403's own established norm for this script's judgement calls) — read that section: it is either a genuinely stale entry (authored from a diff instead of a recorded answer) or a legitimate hand-edit/split, and only a human reading it can tell which."
else
  echo "  EXTRA: none — every heading anchor in the file corresponds to a recorded requires-entry Task."
fi

echo
if [ -s "$MISSING_FILE" ] || [ "$MISSING_ANCHOR_COUNT" -gt 0 ]; then
  echo "ERROR: adoption notes for '$MILESTONE' are not reconciled against recorded Task answers — see the list(s) above." >&2
  exit 1
fi

echo "OK: '$ADOPTION_FILE' set-reconciles against '$MILESTONE' — $REQUIRES_ENTRY_COUNT recorded requires-entry Task(s), $MISSING_ANCHOR_COUNT missing, $EXTRA_ANCHOR_COUNT extra (informational only). This is a SET comparison by iid (#404), not the count-only check the original version of this script shipped with."

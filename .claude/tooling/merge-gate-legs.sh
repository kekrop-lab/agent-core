#!/bin/sh
# VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# merge-gate legs — reads a project's LIVE GitLab settings and reports, leg
# by leg, which parts of core/workflow.md §6's merge gate this project has
# the platform enforce mechanically, and which still rest on discipline (a
# role remembering to check by hand). Read-only: GET requests only, never
# writes anything on the host or in this working copy.
#
# Why this exists: the merge-gate posture (README Step 5, "Merge-gate settings")
# recommends a posture and names two concrete GitLab project
# settings for it, but a recommendation is not a check — a project's own
# project_params.md ("Merge strategy") *records* which legs are enforced,
# and that record can silently drift out of sync the moment someone flips a
# project setting on the host without also updating the file (the exact
# trap the release plan's merge-gate-settings step re-checks by hand at every release cut).
# This script is the mechanical half of that re-check: it reads the live
# state directly from the host, on demand, instead of trusting the record.
#
# Legs reported, one block of output each:
#   1. only_allow_merge_if_pipeline_succeeds — blocks a merge over a red or
#      missing pipeline.
#   2. only_allow_merge_if_all_discussions_are_resolved — blocks a merge
#      while any thread stays unresolved, AND is the precondition for the
#      MR's own blocking_discussions_resolved field to mean anything: with
#      this OFF, that field reads unconditionally true however many threads
#      are open (docs/gitlab-field-lessons.md) — so that file's own
#      thread-counting recipe is the only honest way to check this leg
#      while it is OFF, and this script's own OFF message says so instead
#      of re-deriving it.
#   3. the default branch's protection rule — who may push directly, who
#      may merge (GET .../protected_branches/<branch>). Classified ENFORCED
#      only when every push- and merge-access level on the branch sits
#      ABOVE --role-level (default 30 / Developer — the role core/workflow.md
#      §9 already splits from Maintainer for exactly this reason:
#      "Maintainer also grants push/merge to protected branches"). An access
#      level at or below that threshold means an ordinary execution identity
#      could still push or merge directly, whatever the workflow's own
#      prose says about who is supposed to do it (core/workflow.md §6:
#      "marking ready and merging are the Architect's actions — no
#      execution role does either"). An UNPROTECTED branch (the API answers
#      404) is reported as the worst case of this leg, not a separate
#      state. GitLab's own access_level 0 ("No one") is a sentinel that
#      blocks every identity, not an ordinary role level below the
#      threshold, so it is never counted as a hole. An access entry granted
#      to a specific user/group rather than a role is identified by a
#      non-null user_id/group_id field — NOT by the absence of a numeric
#      access_level: GitLab reports a numeric access_level on such an entry
#      too (a Premium+-only grant shape; unreachable on this project's own
#      GitLab CE, but this script is vendored and runs against any
#      consumer's instance, which may be EE). Such an entry is listed via
#      its access_level_description like any other, but excluded from the
#      numeric ENFORCED/DISCIPLINE-ONLY comparison by that user_id/group_id
#      check — a human judgment call this script does not attempt to
#      automate beyond that exclusion.
#   4. should_remove_source_branch (remove_source_branch_after_merge) —
#      whether GitLab deletes the merged source branch itself, or leaves
#      that to the merging role's own "git push origin --delete"
#      (docs/gitlab-field-lessons.md).
#
# A leg found OFF/insufficient always prints the compensating manual step
# the acting role must take in its place — the output is a checklist for
# whoever merges next, not a scolding.
#
# Compared capability-by-capability against `project_settings_get` (#353),
# Task #435 — not by name, by what each side can actually express. Outcome:
# keep, not a duplicate. `project_settings_get` is deliberately NARROW BY
# DESIGN (its own header: "never a generic pass-through") and returns exactly
# six raw fields off `GET /projects/:id` — no interpretation, no branch-
# protection detail. This script differs on both axes it would need to match
# to be a duplicate:
#   * leg 3 reads `GET .../protected_branches/<branch>` for the per-role
#     push/merge access-level breakdown. `protected_branches_list` (#430)
#     now exposes that same underlying read — paginated, every protected
#     branch on the project, never one filtered by name the way this leg's
#     own single-branch GET is. `branch_get`
#     (`GET .../repository/branches/<name>`) remains a DIFFERENT endpoint
#     either way, returning only a bare `protected: true|false`, never the
#     access-level arrays. What still has no MCP counterpart is the
#     INTERPRETATION this leg performs on top of that raw read.
#   * this script performs the leg-by-leg ENFORCED/DISCIPLINE-ONLY
#     classification itself, plus `--accept-discipline` reconciliation
#     against a project's own recorded `project_params.md` deviations and a
#     CI-wireable exit-code contract (see "Exit code" below) — none of which
#     a `project_settings_get`/`protected_branches_list` caller gets for free
#     from the raw fields/rows alone; the comment at `project_settings_get`'s
#     own definition documents the same "the release plan's merge-gate-settings step" caller
#     this script serves, for the three legs it CAN answer (1, 2, 4) — this
#     script remains the only source for the leg-3 classification and
#     `--accept-discipline` reconciliation, and for the interpreted,
#     CI-wireable report as a whole.
#
# Usage:
#   sh tooling/merge-gate-legs.sh --host <base-url> --project <full-path>
#       [--branch <branch>] [--role-level <n>]
#
#   --host        GitLab base URL, e.g. https://gitlab.example.com (no
#                 trailing /api).
#   --project     The project's full path, e.g. my-group/my-project (NOT
#                 url-encoded, NOT the numeric id).
#   --branch      optional. The protected-branch name to check for leg 3.
#                 Defaults to the project's own default_branch, read from
#                 the same GET .../projects/:id call legs 1/2/4 already use.
#   --role-level  optional, default 30 (GitLab's "Developer"). The numeric
#                 access-level threshold leg 3 classifies against — pass
#                 your own project's actual execution-identity role level
#                 (project_params.md, "Agent identities") if it differs.
#   --accept-discipline <list>
#                 optional, default none. A comma- or space-separated list
#                 of leg numbers (from the four legs above: 1, 2, 3, 4) this
#                 project has already recorded, deliberately and on the
#                 record (e.g. its own project_params.md "Merge strategy"),
#                 as knowingly OFF — the considered decision
#                 core/workflow.md §6 explicitly permits, not a gap. A leg
#                 named here still prints its normal DISCIPLINE-ONLY block
#                 in full (this is a reporting script — it never hides live
#                 state) but does not, on its own, make the exit code
#                 non-zero. A DISCIPLINE-ONLY leg NOT named here still does.
#                 Example: this project's own project_params.md records leg
#                 1 (only_allow_merge_if_pipeline_succeeds) as "deliberately
#                 off" — a caller wiring this script into a strict gate here
#                 passes `--accept-discipline 1`.
#
#   GITLAB_TOKEN — a PAT with at least read/`api` scope on the target
#   project. Keeps top priority: when a CI caller (or a human) already
#   exports it, that value is always used and the fallback below is never
#   entered. When it is UNSET — the local slash-command path — this script
#   resolves a PAT file itself, the same fallback
#   tooling/sync-instructions.sh uses (see its own header, "Credentials"):
#   <main-worktree-root>/.claude/secrets/gitlab/architect.pat, falling back
#   to agent.pat, with the main-worktree root found via `git rev-parse
#   --path-format=absolute --git-common-dir` so a role dispatched into a
#   linked worktree needs no PAT file copied into it either
#   (field-notes.md §7). The fallback additionally fires ONLY when --host
#   names the exact same GitLab instance as this checkout's own `origin`
#   remote (scheme+host[:port], `host_of()`, the same identity rule
#   sync-instructions.sh's own host_of() uses) — a PAT belongs to one
#   instance, and reading one off disk to send at an arbitrary --host
#   argument would leak it to a host it was never scoped for. Still fails
#   fast with a clear message when neither an env var nor a same-host PAT
#   file yields a token. Never pass it on the command line; export it, or
#   inline it in front of the call. Sent as an HTTP header via a curl -K
#   config read from stdin, never as a curl argument — argv is
#   world-readable on the host (field-notes.md §7 — same mechanic as
#   every other script in this directory).
#
# Read-only. Makes GET requests only.
#
# Exit code: 0 when every leg above is ENFORCED, OR when every
# DISCIPLINE-ONLY leg found is also named in --accept-discipline; 1 when at
# least one leg is DISCIPLINE-ONLY and NOT named there. A transport/API
# failure (bad host, bad token, project not found) is also exit 1, but
# distinguishable in the output: those print an ERROR line to stderr and
# never reach the leg-by-leg report.
#
# What the exit code is NOT: a verdict on whether an OFF leg is authorized.
# This script reads live platform state only — it never reads a project's
# own project_params.md or any other record of which OFF legs are
# deliberate; --accept-discipline is the one and only way a caller can tell
# it "I already know, and I meant it." A project that has honestly and
# deliberately recorded a leg as OFF (core/workflow.md §6's own "never a
# silent gap, just record it" posture) gets a PERMANENTLY non-zero exit from
# this script, by design, unless that leg's number is passed via
# --accept-discipline — that permanence is not a bug and not evidence of a
# regression, it is simply what "the platform does not enforce this leg"
# means for as long as the project's own decision stands. A caller who wires
# this script's bare exit code into a strict pass/fail CI gate WITHOUT
# either reconciling it against the project's own recorded deviations or
# passing --accept-discipline for each of them will see a permanently red
# job that reflects a considered decision, not a defect — indistinguishable,
# from the exit code alone, from an actual regression.
#
# Classified agent-facing, Task #445 — the Architect's own release-checklist
# step 2 mechanical re-check (workflow.md §12); architect.pat/agent.pat
# local slash-command resolution above; not wired into any CI job. See
# docs/decisions/tooling-execution-contexts.md.
# ---------------------------------------------------------------------------
set -eu

HOST=""
PROJECT=""
BRANCH=""
ROLE_LEVEL=30
ACCEPT_DISCIPLINE=""
ACCEPT_DISCIPLINE_SEEN=0

usage() {
  sed -n '/^# Usage:/,/^# Read-only\. Makes GET/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --branch) BRANCH="$2"; shift 2 ;;
    --role-level) ROLE_LEVEL="$2"; shift 2 ;;
    --accept-discipline)
      # Reject a repeated flag rather than silently keeping only the last
      # occurrence — a caller who writes --accept-discipline 1
      # --accept-discipline 2 expecting both legs accepted would otherwise
      # lose leg 1 with no diagnostic at all.
      if [ "$ACCEPT_DISCIPLINE_SEEN" -eq 1 ]; then
        echo "ERROR: --accept-discipline given more than once - combine leg numbers into a single comma- or space-separated value instead (e.g. --accept-discipline 1,3)" >&2
        usage
      fi
      ACCEPT_DISCIPLINE_SEEN=1
      ACCEPT_DISCIPLINE="$2"
      shift 2 ;;
    -h|--help) usage ;;
    *) echo "ERROR: unrecognized argument '$1'" >&2; usage ;;
  esac
done

if [ -z "$HOST" ] || [ -z "$PROJECT" ]; then
  echo "ERROR: --host and --project are both required" >&2
  usage
fi

# Comma- or space-separated --accept-discipline list, normalized to
# space-separated for the membership test in leg_accepted() below.
ACCEPT_DISCIPLINE_NORM="$(printf '%s' "$ACCEPT_DISCIPLINE" | tr ',' ' ')"

# Validate every leg number up front, rather than leaving the check to
# leg_accepted()'s own plain string-compare against "1".."4" — that compare
# is exact-match-only, so it already silently treats anything else (an
# unknown leg like 5, a typo like abc, or a zero-padded 01) as simply "not
# this leg", with the flag ending up a silent no-op indistinguishable from
# never having passed it at all. An omitted or all-whitespace
# --accept-discipline (the documented "default none") is legitimate and
# stays a no-op: the case pattern below is only reached for tokens the
# comma/space split actually produced, so a genuinely empty value still
# yields zero iterations and no error.
for ACCEPT_DISCIPLINE_TOKEN in $ACCEPT_DISCIPLINE_NORM; do
  case "$ACCEPT_DISCIPLINE_TOKEN" in
    1|2|3|4) ;;
    *)
      # A case pattern is a literal string match, never a numeric one, so
      # "01" does NOT fall into the 1|2|3|4 branch above — it is rejected
      # here rather than silently read as leg 1. If zero-padded input ever
      # needs to be accepted, that is a deliberate normalization step to add
      # here, spelled out in this comment, not an accident of `-eq`-style
      # numeric comparison.
      echo "ERROR: --accept-discipline '$ACCEPT_DISCIPLINE_TOKEN' is not a known leg number - valid values are 1, 2, 3, 4 (comma- or space-separated), got '$ACCEPT_DISCIPLINE'" >&2
      usage
      ;;
  esac
done

if [ -z "${GITLAB_TOKEN:-}" ]; then
  # No env var — the local slash-command path. Resolve a PAT file
  # ourselves rather than requiring the caller to export one, the same
  # fallback tooling/sync-instructions.sh uses (see this file's own
  # "Usage" header, "GITLAB_TOKEN") — INCLUDING its same-host gate: a PAT
  # belongs to exactly one GitLab instance, so reading one off disk and
  # sending it to an arbitrary --host argument would leak a
  # this-instance-only credential to a host it was never scoped for. The
  # fallback therefore fires ONLY when --host names the SAME instance as
  # this checkout's own `origin` remote (scheme+host[:port], via host_of()
  # below — same identity rule as sync-instructions.sh's own host_of(): the
  # scheme is part of the identity, and userinfo is stripped before the
  # host is read off the authority). A different host, or no http(s)
  # `origin` remote to compare against at all, means no fallback: behave
  # exactly as before — env var only, loud failure when unset.
  #
  # Resolved from the MAIN worktree's root so a role dispatched into a
  # linked worktree needs no PAT file copied into it — --git-common-dir
  # names the same .git directory from the main checkout and every linked
  # worktree alike; `git remote get-url origin` reads the same shared
  # .git/config, so it answers identically from any linked worktree too.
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
  echo "       CI: export GITLAB_TOKEN (a PAT with at least read/api scope)." >&2
  echo "       Local: place a PAT with the same scope at" >&2
  echo "       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat)," >&2
  echo "       or export GITLAB_TOKEN yourself before running this script." >&2
  exit 1
}

HOST_TRIMMED="${HOST%/}"
PROJECT_ENC="$(printf '%s' "$PROJECT" | sed 's#/#%2F#g')"

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/merge-gate-legs.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT
PROJECT_BODY_FILE="$WORK_DIR/project.json"
BRANCH_BODY_FILE="$WORK_DIR/branch.json"

# The PAT is handed to curl through a config read from STDIN, never as an
# argument: argv is world-readable on the host (`ps -ef`,
# /proc/<pid>/cmdline). Same rule and same mechanic as every other script in
# this directory (e.g. tooling/milestone-reconcile.sh's curl_auth()).
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" | curl -K - "$@"
}

# Extracts a top-level "key":"..." JSON string value, respecting embedded
# escaped quotes/backslashes. Prints "" when the key is absent or null.
extract_json_str() {
  KEY="$2"
  printf '%s' "$1" | grep -oE "\"${KEY}\":\"(\\\\.|[^\"\\\\])*\"" | head -1 \
    | sed "s/^\"${KEY}\"://; s/^\"//; s/\"\$//"
}

# Extracts a top-level "key":true|false JSON boolean. Prints "" (neither
# true nor false) when the key is absent — the caller treats that as an
# error, never as a silent default in either direction.
extract_json_bool() {
  KEY="$2"
  printf '%s' "$1" | grep -oE "\"${KEY}\":(true|false)" | head -1 | sed "s/^\"${KEY}\"://"
}

# True (exit 0) when leg number $1 was named via --accept-discipline — this
# project's own way of saying "we already know this leg is off, and we
# meant it" (see the header's Exit code section). False otherwise,
# including when --accept-discipline was never passed.
leg_accepted() {
  for L in $ACCEPT_DISCIPLINE_NORM; do
    [ "$L" = "$1" ] && return 0
  done
  return 1
}

# Extracts the numeric access_level of each entry in a push/merge
# access-level array block ($1, e.g. the whole
# "push_access_levels":[{...},{...}] text), EXCLUDING any entry granted to
# a specific user or group (a non-null user_id or group_id — see the
# header's leg-3 note). GitLab reports a numeric access_level even on such
# an entry, so the exclusion is on user_id/group_id presence, never on
# access_level itself being absent. Splits the block into individual
# {...} objects first (grep -oE, safe here since these are flat GitLab
# entries with no nested braces) rather than grepping access_level across
# the whole block at once, which could not tell entries apart at all.
role_scoped_access_levels() {
  BLOCK="$1"
  printf '%s' "$BLOCK" | grep -oE '\{[^{}]*\}' | while IFS= read -r ENTRY; do
    USER_ID="$(printf '%s' "$ENTRY" | grep -oE '"user_id":[0-9]+' || true)"
    GROUP_ID="$(printf '%s' "$ENTRY" | grep -oE '"group_id":[0-9]+' || true)"
    if [ -z "$USER_ID" ] && [ -z "$GROUP_ID" ]; then
      printf '%s' "$ENTRY" | grep -oE '"access_level":[0-9]+' | grep -oE '[0-9]+' || true
    fi
  done
}

HTTP_CODE="$(curl_auth -sS -o "$PROJECT_BODY_FILE" -w '%{http_code}' \
  "$HOST_TRIMMED/api/v4/projects/$PROJECT_ENC")"
if [ "$HTTP_CODE" != "200" ]; then
  echo "ERROR: GET projects/$PROJECT failed with HTTP $HTTP_CODE" >&2
  cat "$PROJECT_BODY_FILE" >&2
  exit 1
fi
PROJECT_JSON="$(cat "$PROJECT_BODY_FILE")"

if [ -z "$BRANCH" ]; then
  BRANCH="$(extract_json_str "$PROJECT_JSON" default_branch)"
  [ -n "$BRANCH" ] || { echo "ERROR: project response carried no default_branch and --branch was not given" >&2; exit 1; }
fi

PIPELINE_LEG="$(extract_json_bool "$PROJECT_JSON" only_allow_merge_if_pipeline_succeeds)"
DISCUSSIONS_LEG="$(extract_json_bool "$PROJECT_JSON" only_allow_merge_if_all_discussions_are_resolved)"
REMOVE_BRANCH_LEG="$(extract_json_bool "$PROJECT_JSON" remove_source_branch_after_merge)"
[ -n "$PIPELINE_LEG" ] || { echo "ERROR: project response carried no only_allow_merge_if_pipeline_succeeds field" >&2; exit 1; }
[ -n "$DISCUSSIONS_LEG" ] || { echo "ERROR: project response carried no only_allow_merge_if_all_discussions_are_resolved field" >&2; exit 1; }
[ -n "$REMOVE_BRANCH_LEG" ] || { echo "ERROR: project response carried no remove_source_branch_after_merge field" >&2; exit 1; }

ANY_DISCIPLINE=0
ANY_UNACCEPTED_DISCIPLINE=0

echo "Merge-gate legs for $PROJECT (branch: $BRANCH), read from $HOST_TRIMMED"
echo ""

echo "1. only_allow_merge_if_pipeline_succeeds"
if [ "$PIPELINE_LEG" = "true" ]; then
  echo "   ENFORCED - the host blocks a merge over a red or missing pipeline."
else
  ANY_DISCIPLINE=1
  echo "   DISCIPLINE-ONLY - the host will NOT block a merge over a red or missing pipeline."
  echo "   Compensating step: the merging role checks the MR pipeline is green by hand before"
  echo "   marking the MR ready and merging (core/workflow.md section 6)."
  if leg_accepted 1; then
    echo "   Accepted via --accept-discipline: this project has recorded this leg as knowingly off."
  else
    ANY_UNACCEPTED_DISCIPLINE=1
  fi
fi
echo ""

echo "2. only_allow_merge_if_all_discussions_are_resolved"
if [ "$DISCUSSIONS_LEG" = "true" ]; then
  echo "   ENFORCED - the host blocks a merge while any thread stays unresolved, and the MR's"
  echo "   own blocking_discussions_resolved field is truthful here."
else
  ANY_DISCIPLINE=1
  echo "   DISCIPLINE-ONLY - the host will NOT block a merge over an unresolved thread, and the"
  echo "   MR's own blocking_discussions_resolved field reads unconditionally true regardless."
  echo "   Compensating step (docs/gitlab-field-lessons.md): count the threads yourself before"
  echo "   merging - GET projects/:id/merge_requests/:iid/discussions and check for any note with"
  echo "   resolvable: true and resolved: false, or GraphQL resolvedDiscussionsCount vs"
  echo "   resolvableDiscussionsCount."
  if leg_accepted 2; then
    echo "   Accepted via --accept-discipline: this project has recorded this leg as knowingly off."
  else
    ANY_UNACCEPTED_DISCIPLINE=1
  fi
fi
echo ""

echo "3. default branch protection ($BRANCH) - who may push, who may merge"
BRANCH_ENC="$(printf '%s' "$BRANCH" | sed 's#/#%2F#g')"
BRANCH_HTTP_CODE="$(curl_auth -sS -o "$BRANCH_BODY_FILE" -w '%{http_code}' \
  "$HOST_TRIMMED/api/v4/projects/$PROJECT_ENC/protected_branches/$BRANCH_ENC")"
if [ "$BRANCH_HTTP_CODE" = "404" ]; then
  ANY_DISCIPLINE=1
  echo "   DISCIPLINE-ONLY - '$BRANCH' is NOT a protected branch at all: nothing on the platform"
  echo "   stops any identity with push access from pushing directly to it, bypassing the MR flow"
  echo "   entirely."
  echo "   Compensating step: never push directly to '$BRANCH' (core/workflow.md section 4);"
  echo "   protect it on the host as soon as this is a deliberate, not accidental, state."
  if leg_accepted 3; then
    echo "   Accepted via --accept-discipline: this project has recorded this leg as knowingly off."
  else
    ANY_UNACCEPTED_DISCIPLINE=1
  fi
elif [ "$BRANCH_HTTP_CODE" = "200" ]; then
  BRANCH_JSON="$(cat "$BRANCH_BODY_FILE")"
  PUSH_BLOCK="$(printf '%s' "$BRANCH_JSON" | grep -oE '"push_access_levels":\[[^]]*\]' || true)"
  MERGE_BLOCK="$(printf '%s' "$BRANCH_JSON" | grep -oE '"merge_access_levels":\[[^]]*\]' || true)"
  PUSH_LEVELS="$(role_scoped_access_levels "$PUSH_BLOCK")"
  MERGE_LEVELS="$(role_scoped_access_levels "$MERGE_BLOCK")"
  PUSH_DESCS="$(printf '%s' "$PUSH_BLOCK" | grep -oE '"access_level_description":"[^"]*"' | sed 's/^"access_level_description":"//; s/"$//' | tr '\n' ',' | sed 's/,$//')"
  MERGE_DESCS="$(printf '%s' "$MERGE_BLOCK" | grep -oE '"access_level_description":"[^"]*"' | sed 's/^"access_level_description":"//; s/"$//' | tr '\n' ',' | sed 's/,$//')"
  echo "   push access:  ${PUSH_DESCS:-none reported}"
  echo "   merge access: ${MERGE_DESCS:-none reported}"

  # access_level 0 is GitLab's own "No one" sentinel for a protected-branch
  # access rule (distinct from an ordinary role level) — it blocks EVERY
  # identity, which is at least as restrictive as blocking --role-level and
  # below, so it is never counted as a hole; only a level strictly between 0
  # and --role-level (inclusive) means some role at or under the threshold
  # can still act directly.
  PUSH_HOLE=0
  if [ -z "$PUSH_LEVELS" ]; then
    PUSH_HOLE=1
  else
    for LVL in $PUSH_LEVELS; do
      if [ "$LVL" -gt 0 ] && [ "$LVL" -le "$ROLE_LEVEL" ]; then PUSH_HOLE=1; fi
    done
  fi
  MERGE_HOLE=0
  if [ -z "$MERGE_LEVELS" ]; then
    MERGE_HOLE=1
  else
    for LVL in $MERGE_LEVELS; do
      if [ "$LVL" -gt 0 ] && [ "$LVL" -le "$ROLE_LEVEL" ]; then MERGE_HOLE=1; fi
    done
  fi

  if [ "$PUSH_HOLE" -eq 0 ] && [ "$MERGE_HOLE" -eq 0 ]; then
    echo "   ENFORCED - every numeric push/merge access level sits above --role-level ($ROLE_LEVEL)."
  else
    ANY_DISCIPLINE=1
    echo "   DISCIPLINE-ONLY - at least one push or merge access level sits at or below"
    echo "   --role-level ($ROLE_LEVEL), or no numeric access level was reported at all."
    echo "   Compensating step: rely on discipline instead - no execution role pushes directly to"
    echo "   '$BRANCH', and only the Architect marks an MR ready and merges it (core/workflow.md"
    echo "   section 6)."
    if leg_accepted 3; then
      echo "   Accepted via --accept-discipline: this project has recorded this leg as knowingly off."
    else
      ANY_UNACCEPTED_DISCIPLINE=1
    fi
  fi
else
  echo "   ERROR: GET protected_branches/$BRANCH failed with HTTP $BRANCH_HTTP_CODE" >&2
  cat "$BRANCH_BODY_FILE" >&2
  exit 1
fi
echo ""

echo "4. should_remove_source_branch (remove_source_branch_after_merge)"
if [ "$REMOVE_BRANCH_LEG" = "true" ]; then
  echo "   ENFORCED - the host deletes the merged source branch itself; do not also run"
  echo "   'git push origin --delete' (docs/gitlab-field-lessons.md), it will fail."
else
  ANY_DISCIPLINE=1
  echo "   DISCIPLINE-ONLY - the host leaves the merged source branch in place."
  echo "   Compensating step: the merging role deletes it by hand after merge"
  echo "   ('git push origin --delete <branch>', docs/gitlab-field-lessons.md)."
  if leg_accepted 4; then
    echo "   Accepted via --accept-discipline: this project has recorded this leg as knowingly off."
  else
    ANY_UNACCEPTED_DISCIPLINE=1
  fi
fi
echo ""

if [ "$ANY_DISCIPLINE" -eq 0 ]; then
  echo "SUMMARY: every leg is platform-enforced."
  exit 0
elif [ "$ANY_UNACCEPTED_DISCIPLINE" -eq 0 ]; then
  echo "SUMMARY: some legs are discipline-only, but every one is accepted via --accept-discipline -"
  echo "exiting 0. This is NOT a claim that the platform enforces them - see the leg-by-leg report"
  echo "above."
  exit 0
else
  echo "SUMMARY: some legs are discipline-only - see the compensating steps above."
  exit 1
fi

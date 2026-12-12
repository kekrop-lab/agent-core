#!/usr/bin/env bash
# VENDORED from agent-core@v2.55.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# agent-core tracker provisioning — creates the workflow label taxonomy the
# vendored instructions assume, in a consumer's GitLab project.
# Onboarding-time, one-shot, idempotent: it only ever CREATES labels that are
# absent and never edits or deletes an existing one, so re-running it on an
# already-provisioned project is a no-op.
#
# Why a script and not "the agent does it on first run": the label set is a
# fixed, mechanical contract (the roles' status lifecycle depends on the exact
# spellings), it needs an API token at onboarding time anyway, and a script is
# reviewable and re-runnable — an instructed agent step is neither.
#
# WHAT IS PROVISIONED (23 project-level labels; colors/descriptions baked in
# from the reference project):
#   kind::chore, kind::feature, kind::bug, kind::change — the minimal, mandatory kind::
#           vocabulary. It is not closed: a selected stack layer adds its own
#           kind::* in the "kinds" key of its stack/<layer>/layer.json
#           (VEN-KIND-1); those labels are provisioned too, from the layers
#           recorded in --project-dir's .claude/ (VEN-KIND-11).
#   status::backlog|planning|ready|impl|tests|review|verify|awaiting-answer
#           (the eight states of the Task lifecycle — closing is a STATE of the
#            work item, not a label, so there is no status::closed here, and no
#            status::in-progress: both exist on the reference project only as
#            auto-created artifacts, with a default color and no description,
#            and provisioning them would legitimise statuses the lifecycle
#            contract does not define)
#   issue::backlog|planned|resolved
#   handoff::done, handoff::answered, handoff::question, qa::passed,
#           review::approved, review::not-applicable, review::no-behaviour-change, review::bug-confirmed, blocked, follow-up
#
# `review::approved` is provisioned here (an Architect decision) because it is
# a PROJECT-level label on the reference project, not the group-level one it
# was initially taken for: a freshly provisioned consumer would otherwise lack
# the Reviewer's sign-off label. It sits alongside its symmetric counterpart
# `qa::passed`. Creating it at group level instead was rejected — that would
# require a group-owner token at onboarding time.
#
# `review::not-applicable` (#516) sits next to `review::approved`: the
# Architect-only carve-out for a measurement-only MR, where the entire value
# of the diff IS a measurement no independent re-run could add anything to
# (`.claude/workflow_overrides.md` §6/§11). `mr_merge` accepts it in place of
# `review::approved` only after confirming the MR's own changed paths touch
# no executable logic — see `tooling/mcp-gitlab/tools/mr-merge.cjs`'s own
# header for the check; this label is never taken on trust.
#
# `handoff::question` (agent-core Task #567) sits next to `handoff::done`: an
# execution role's OTHER end-of-dispatch signal — added by the widened
# `handoff_signal` tool (`kind: "question"`) when a sub-session escalates an
# ambiguity per `workflow.md` §11, in place of the earlier "stop and mutate
# nothing" text. Removed only coupled with the Architect's next move on the
# Task (`status_transition`/`handoff_accept`), never a bare `label_remove`.
#
# `follow-up` marks a Task created directly, mid-run, as a loose end
# (`workflow.md` §7): a marker label, never a milestone, always
# `status::backlog`, and a `depends-on` that records only a known
# dependency, never an inferred one — the user's one-click filter for
# what was created on their behalf, distinct from work they agreed to plan.
#
# WHAT IS DELIBERATELY NOT PROVISIONED:
#   * module::*        — created by the agents during real work, as modules
#                        actually appear; a pre-seeded guess would be wrong.
#   * repo::*          — group-level labels shared by every project in the
#                        group; provisioning them per project would shadow the
#                        shared ones.
#
# Usage:
#   GITLAB_TOKEN=<pat> provision-tracker.sh --project <id-or-encoded-path> \
#                                           --host <base-url> [--dry-run] \
#                                           [--project-dir <dir>]
#
#   --project  Numeric project id (e.g. 1234) or the URL-encoded full path
#              (e.g. my-group%2Fmy-project).
#   --host     GitLab base URL, e.g. https://gitlab.example.com (no trailing
#              /api).
#   --project-dir  The consumer checkout whose selected layers' kind::
#              labels are added to the set (default: the current directory).
#              Needs node on PATH only when that checkout vendors a layer
#              manifest (stack/<layer>/layer.json).
#   --dry-run  Print what would be created and exit without any write call.
#              Read-only: with GITLAB_TOKEN set it still queries the existing
#              labels so the output is the real delta; without a token it just
#              lists the full intended set.
#
#   GITLAB_TOKEN — required for a real run (a PAT with `api` scope on the
#   target project). Never pass a token on the command line; export it, or
#   inline it in front of the call as shown above.
#
#   Classified human-only, Task #318 — no self-resolving PAT-file fallback
#   here on purpose. Rework note (rework r1): the reason first written here
#   was wrong — it claimed the PAT file "does not exist yet" at this point,
#   but README.md's own mandatory order puts Step 7 (provisioning the agent
#   identities, i.e. the PAT files) BEFORE Step 8 (this script); the PAT
#   file is already on disk by the time an operator reaches this step. The
#   true reason is this script's own design intent, already stated above
#   ("Why a script and not 'the agent does it on first run'"): every one of
#   README.md's numbered Steps 1-8 is addressed to, and performed by, a
#   human operator directly in their own terminal — Step 8's own usage
#   block reads `GITLAB_TOKEN=<your-pat> tooling/provision-tracker.sh ...`,
#   a command to copy-paste, not an instruction to a role. No role's
#   SKILL.md, agent-def or slash command ever names this script. On an
#   already-provisioned project (this one included) an agent never needs
#   it either: `labels_ensure` (the MCP tool, idempotent, additive-only,
#   same label set) is the agent-facing equivalent for any later label
#   addition. If a future change makes an agent invoke this script
#   directly, give it the same PAT-file fallback then — not preemptively,
#   on a script no agent runs today.
#
# Requires: bash, curl, coreutils. No jq/python — the only JSON parsing needed
# is pulling label names out of a list response.
# ---------------------------------------------------------------------------
set -euo pipefail

usage() {
  sed -n '/^# Usage:/,/^# Requires:/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

PROJECT=""
HOST=""
DRY_RUN=0
PROJECT_DIR="."

while [ $# -gt 0 ]; do
  case "$1" in
    --project) PROJECT="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --project-dir) PROJECT_DIR="$2"; shift 2 ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

[ -n "$PROJECT" ] || { echo "ERROR: --project is required" >&2; exit 1; }
[ -n "$HOST" ]    || { echo "ERROR: --host is required" >&2; exit 1; }

HOST="${HOST%/}"
API="$HOST/api/v4/projects/$PROJECT/labels"
TOKEN="${GITLAB_TOKEN:-}"

if [ "$DRY_RUN" -eq 0 ] && [ -z "$TOKEN" ]; then
  echo "ERROR: GITLAB_TOKEN is not set (required for a real run; use --dry-run to preview)" >&2
  exit 1
fi

# --- The label set ---------------------------------------------------------
# name|color|description  ('|' never occurs inside a description, and the
# quoted heredoc keeps apostrophes/colons literal). Colors and descriptions are
# baked in from the reference project so every consumer's board reads the same.
LABELS=$(cat <<'EOF'
kind::chore|#777777|Housekeeping work outside a code module
kind::feature|#1F75CB|New user-facing capability
kind::bug|#B03A2E|A defect found outside an active Task run (a defect found inside one is an MR thread, not an item)
kind::change|#8E44AD|Changes previously specified behaviour (edits or removes an existing requirement)
status::backlog|#95A5A6|Created, not started
status::planning|#428BCA|Architect: plan + contracts
status::ready|#16A085|Architect: discussed and sliced, ready to dispatch without further planning
status::impl|#F0AD4E|Coder: implementation to green
status::tests|#E9967A|QA: failing (red) tests, test-first
status::review|#AD4363|Reviewer: audit
status::verify|#5CB85C|QA/Runner: run + adversarial edge-case tests, execution oracle
status::awaiting-answer|#ED9121|Parked: sub-session escalation or rework cap hit; awaiting user decision
issue::backlog|#B0BEC5|Issue created, not yet sliced into Tasks (coarse roll-up)
issue::planned|#2E86C1|Issue sliced into Tasks; authoritative lifecycle is on its Tasks
issue::resolved|#1E8449|All child Tasks closed; Architect sets this on closing the last one
handoff::done|#5cb85c|Completion flag set by the finishing execution role on its own Task: step done, ball in Architect's court. Orthogonal to status::*; read relative to it. A claim, not an oracle.
handoff::answered|#5cb85c|The user answered a park question (kekrop-task-park/1): ball back in Architect's court. Removed coupled with the resume out of status::awaiting-answer, same discipline as handoff::done. status::awaiting-answer without it means still waiting on the user.
handoff::question|#E67E22|An execution role's other end-of-dispatch signal, alongside handoff::done: set on its own Task when a sub-session escalates an ambiguity per workflow.md §11, its one tracker act for a STOP. Ball in Architect's court, same as handoff::done. Removed coupled with the Architect's next move on the Task — into the park (status::awaiting-answer) or into the next dispatch — never a bare label_remove.
qa::passed|#5cb85c|QA signed off on the MR after the verify pass: threads resolved, adversarial tests green; architect may merge. Symmetric to review::approved
review::approved|#6699cc|Reviewer signed off on the MR: audit clean, no open threads. Orthogonal to status::*; read relative to it. Symmetric to qa::passed
review::not-applicable|#8E44AD|Review is skipped for this MR because its entire value is a measurement no independent re-run could add anything to (workflow_overrides.md §6/§11). Architect-only; mr_merge accepts it in place of review::approved ONLY after confirming the MR's own changed paths touch no executable logic.
review::no-behaviour-change|#2980B9|Reviewer's chore verdict on the MR under the stack/docs layer: the diff changes no behaviour and contradicts no fact. Required by mr_merge on a kind::chore Task's MR; lives on the MR beside review::approved, never on the Task.
review::bug-confirmed|#2980B9|Reviewer's bug verdict on the MR under the stack/docs layer: the new test asserts what the Task's named facts say and the code now matches them. Required by mr_merge on a kind::bug Task's MR; lives on the MR beside review::approved, never on the Task.
blocked|#D9534F|Visual marker: this task has at least one open dependency (depends-on line stays authoritative for same-project deps; label is authoritative, hand-maintained, for cross-project ones)
follow-up|#F39C12|Created directly, mid-run, as a loose end (workflow.md §7): no milestone, status::backlog, depends-on records only a known dependency (never inferred). Filter to review in bulk what was created on your behalf
EOF
)

# The kinds of the selected layers (VEN-KIND-11): one name|color|description row each, produced by the
# same module the MCP tool labels_ensure uses, so the two paths cannot disagree on the accepted set.
# Only a checkout that vendors a layer manifest needs node; any other keeps the curl-only requirement.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if ls "$PROJECT_DIR"/.claude/stack/*/layer.json > /dev/null 2>&1; then
  command -v node > /dev/null 2>&1 || { echo "ERROR: node is required to read the layer manifests under $PROJECT_DIR/.claude/stack (their kind:: labels are provisioned too)" >&2; exit 1; }
  LAYER_KIND_ROWS="$(node "$SCRIPT_DIR/mcp-gitlab/labels.cjs" layer-kind-labels "$PROJECT_DIR")" || exit 1
  [ -z "$LAYER_KIND_ROWS" ] || LABELS="$LABELS"$'\n'"$LAYER_KIND_ROWS"
fi

# The PAT is handed to curl through a config read from STDIN, never as an
# argument: argv is world-readable on the host (`ps -ef`, /proc/<pid>/cmdline),
# and an onboarding script runs with the most privileged token there is. This
# is the same rule the header of this file states for the caller.
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" | curl -K - "$@"
}

# --- Existing labels (read-only) -------------------------------------------
EXISTING_FILE="$(mktemp)"
# Scratch file that carries one label's description across into curl, by path
# rather than by argv (see DESC_DIR/DESC_BASE below for why).
DESC_FILE="$(mktemp)"
trap 'rm -f "$EXISTING_FILE" "$EXISTING_FILE.page" "$EXISTING_FILE.body" "$DESC_FILE"' EXIT
: > "$EXISTING_FILE"
# curl reads DESC_FILE via `--data-urlencode field@path`, split into directory
# + bare filename so the curl invocation below never carries an absolute path
# as part of that flag's value: a native Windows curl build (as shipped by
# Git for Windows / MSYS2) fails to open an absolute POSIX-style path passed
# this way ("error encountered when reading a file") because MSYS's argv path
# auto-translation only rewrites a whole standalone argument, never a path
# embedded inside a compound flag value like `field@/tmp/...`. `cd`-ing into
# the directory first and passing just the bare filename sidesteps the
# translation gap entirely and is a no-op on a POSIX host, where relative
# paths already just work.
DESC_DIR="$(dirname "$DESC_FILE")"
DESC_BASE="$(basename "$DESC_FILE")"

if [ -n "$TOKEN" ]; then
  PAGE=1
  while [ "$PAGE" -le 20 ]; do
    HTTP_CODE="$(curl_auth -sS -o "$EXISTING_FILE.page" -w '%{http_code}' \
      "$API?per_page=100&page=$PAGE&with_counts=false")"
    if [ "$HTTP_CODE" != "200" ]; then
      echo "ERROR: GET $API failed with HTTP $HTTP_CODE" >&2
      cat "$EXISTING_FILE.page" >&2
      exit 1
    fi
    # One "name":"..." per label object; an escaped \"name\":\" inside a
    # description cannot match this pattern (the quotes there are backslashed).
    grep -o '"name":"[^"]*"' "$EXISTING_FILE.page" \
      | sed 's/^"name":"//; s/"$//' >> "$EXISTING_FILE" || true
    # A short page (or an empty one) means we have seen them all. Count
    # MATCHES, not matching lines: the whole response is a single line of JSON,
    # so `grep -c` would always report 1 and stop after the first page —
    # silently hiding every label from page 2 onwards (a project accumulates
    # `module::*` labels well past 100), which would make --dry-run's delta
    # wrong in exactly the direction the flag exists to prevent.
    # `|| true` guards the whole pipeline, not the counting: `grep -o` exits 1
    # on zero matches and `pipefail` turns that into the substitution's status,
    # which under `set -e` would kill the script without a word — exactly on an
    # empty page, i.e. a brand-new consumer project with no labels yet (the
    # primary onboarding case) or the trailing page of a label count divisible
    # by 100. `wc -l` still prints 0, so COUNT=0 and the loop breaks cleanly.
    COUNT="$(grep -o '"name":"' "$EXISTING_FILE.page" | wc -l | tr -d '[:space:]' || true)"
    [ "$COUNT" -eq 100 ] || break
    PAGE=$((PAGE + 1))
  done
fi

label_exists() {
  grep -Fxq "$1" "$EXISTING_FILE"
}

# --- Create what is missing ------------------------------------------------
CREATED=0
SKIPPED=0
PLANNED=0
FAILED=0

while IFS='|' read -r NAME COLOR DESCRIPTION; do
  [ -n "$NAME" ] || continue

  if [ -n "$TOKEN" ] && label_exists "$NAME"; then
    SKIPPED=$((SKIPPED + 1))
    [ "$DRY_RUN" -eq 1 ] && echo "exists : $NAME"
    continue
  fi

  if [ "$DRY_RUN" -eq 1 ]; then
    PLANNED=$((PLANNED + 1))
    echo "CREATE : $NAME ($COLOR) ${DESCRIPTION:+- $DESCRIPTION}"
    continue
  fi

  # The description travels to curl by file (`field@path`), never by `field=$VAR`:
  # a shell variable substituted straight into argv mangles non-ASCII content —
  # confirmed here to be the same trap `glab -f` has,
  # just in curl's own costume (a native Windows curl build silently
  # collapses a multi-byte UTF-8 character to a single mangled byte when it
  # arrives via argv; reading the same bytes from a file is unaffected because
  # it never goes through argv/codepage conversion at all). `cd` into DESC_DIR
  # so the flag's value is a bare filename (see the comment at DESC_DIR above).
  printf '%s' "$DESCRIPTION" > "$DESC_FILE"
  HTTP_CODE="$(
    cd "$DESC_DIR" && curl_auth -sS -o "$EXISTING_FILE.body" -w '%{http_code}' -X POST \
      --data-urlencode "name=$NAME" \
      --data-urlencode "color=$COLOR" \
      --data-urlencode "description@$DESC_BASE" \
      "$API"
  )"

  case "$HTTP_CODE" in
    201)
      CREATED=$((CREATED + 1))
      echo "created: $NAME"
      ;;
    409)
      # Created concurrently (or by a name the list query paginated past) —
      # the desired end state holds either way.
      SKIPPED=$((SKIPPED + 1))
      echo "exists : $NAME"
      ;;
    *)
      # Report and keep going: one label that GitLab rejects must not stop the
      # rest of the table from being provisioned. The final exit status still
      # has to be honest about it (below) — a provisioning tool that reports
      # success while leaving the tracker incomplete is the unmeasurable-gate
      # shape manifesto.md §7 warns about.
      FAILED=$((FAILED + 1))
      echo "ERROR: creating label '$NAME' failed with HTTP $HTTP_CODE" >&2
      cat "$EXISTING_FILE.body" >&2
      ;;
  esac
done <<< "$LABELS"

if [ "$DRY_RUN" -eq 1 ]; then
  if [ -z "$TOKEN" ]; then
    echo "-- dry run: no GITLAB_TOKEN set, so the full intended set is listed above"
    echo "   (with a token, only the labels actually missing would be listed)."
  fi
  echo "-- dry run: $PLANNED label(s) would be created, $SKIPPED already present."
  echo "   No write call was made against $HOST."
else
  echo "-- done: $CREATED label(s) created, $SKIPPED already present, $FAILED failed, project $PROJECT on $HOST."
  [ "$FAILED" -eq 0 ] || exit 1
fi

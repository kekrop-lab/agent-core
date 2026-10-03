#!/bin/sh
# VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# Milestone/git reconciliation guard — the mechanical confirmation of the
# release plan's milestone-reconciled step (core/workflow.md §12): the version milestone's
# item set must match git truth, in both directions, before the release notes may treat
# the milestone's closed items as "the complete and exact content of the
# release, by construction". Nothing enforced that before this script: an
# incomplete milestone looked exactly like a complete one, and the omission
# surfaced only when a human happened to notice — see the Task that added
# this file for the incident that motivated it.
#
# What it compares (Task-type work items ONLY — see "Scope" below):
#   * git truth — the Tasks whose landing commit is an ancestor of
#     --release-ref and NOT an ancestor of --previous-tag. "Landing commit" is
#     the commit an MR actually merged as: its `merge_commit_sha`, or its
#     `squash_commit_sha` where the project squashed (`git merge-base
#     --is-ancestor` answers both halves of the ancestry test). This is read
#     from every merged MR in this project targeting the default branch
#     (--target-branch, or the project's actual default branch when omitted)
#     **and** every merged MR targeting the release branch this release was
#     cut on (--release-branch, default `chore/release-<--milestone>`,
#     workflow.md §4's pattern) — fetched via the GitLab REST merge-requests
#     list endpoint — deliberately
#     NOT `git log --merges` on merge-commit subject lines: that command finds
#     nothing on a project whose merge strategy is squash-without-merge-commit
#     or fast-forward, and merge strategy is an explicitly per-project fact
#     (workflow.md §6, project_params.md §5 in a consumer) — a mechanism this
#     script ships to every consumer must not depend on it. A merged MR exists
#     under every strategy; its landing commit does not depend on how the
#     subject line of any commit happens to be worded.
#     **Why two target branches, not one:** the release plan's expensive-tier step's
#     "fix now" bucket prescribes fixing a release-checkpoint finding "on a
#     branch cut from the release branch ... and merged back into it" — that
#     Task's MR therefore targets the release branch, never the default
#     branch. A script that only enumerated the default branch could never see
#     that MR's landing commit, so a Task fixed exactly the way the checklist
#     itself prescribes would land in the blocking "milestoned but not merged"
#     bucket below on every release that fixed anything — a guaranteed false
#     positive on the checklist's own prescribed path, not an edge case (the
#     incident that motivated this second enumeration; see the Task that added
#     it). The release branch's own MR to the default branch (step 6) is a
#     separate MR, correctly sorted into the "excluded" bucket by
#     --exclude-branch-regex exactly as before — this second enumeration adds
#     a second SOURCE of candidate MRs, it does not change how any individual
#     MR is classified once found.
#     Each candidate MR's Task iid is read the ONE structural, Coder-authored
#     signal the workflow contract actually mandates for it: its
#     `task/<iid>-<slug>` source branch (workflow.md §4) — nothing else.
#     There is deliberately NO fallback to a `#<iid>` reference in the MR's
#     description text: a description routinely names several OTHER
#     related/blocking Tasks in prose ("Part of #70. Follow-up to #75 ... per
#     #77") or a plain section-number cross-reference ("workflow_overrides.md
#     #12") that happens to match the same `#[0-9]+` shape without meaning a
#     Task at all — a fallback that reads the first such number is a silent
#     wrong answer, confirmed on this very project's own history (it
#     misattributed real merges to unrelated Issues and to a document section
#     number). A wrong attribution is strictly worse than none: it corrupts
#     the "merged but unmilestoned" list with entries that are not the Task
#     that actually shipped, and it is silent about it. Every merged MR in
#     range, from either target branch, is therefore sorted into exactly one
#     of three buckets (see "Buckets" below), and all three are reported —
#     never dropped, whichever one an MR falls into.
#   * milestone truth — every Task-type item (GraphQL `types: [TASK]`)
#     carrying the given milestone title, read from this project's own
#     GitLab instance.
#
# Buckets — every merged MR whose landing commit is in range
# (--previous-tag..--release-ref) falls into exactly one:
#   * "attributed" — its source branch matches --task-branch-regex
#     (default `task/[0-9]+-`, workflow.md §4's own pattern); the iid the
#     regex extracts is its Task attribution, compared against milestone
#     truth below.
#   * "excluded" — not attributed, but its source branch matches
#     --exclude-branch-regex (default `^chore/release-v[0-9]+\.[0-9]+\.[0-9]+$`,
#     workflow.md §4's release-branch pattern). These legitimately carry no
#     Task and no milestone (a release cut is not a Task). They are counted
#     and listed but never block the exit code and never enter the
#     comparison below — the point of naming them explicitly is that they are
#     accounted for, not that they need reconciling.
#   * "unattributable" — everything else: a source branch matching neither
#     regex, or an attributed/excluded candidate whose landing commit could
#     not be pinned down with confidence (neither `merge_commit_sha` nor
#     `squash_commit_sha` was recorded, or the commit they do record is not
#     present in the local git history being scanned). This bucket is NEVER
#     silently dropped from the report just because it could not be
#     classified further — a guard whose failure mode is a false-clean
#     report is worse than no guard, which is the exact defect class this
#     script exists to close. A human judgment call resolves each entry
#     (rename the branch to fit a recognized pattern, pass a project-specific
#     --exclude-branch-regex, fetch the missing commit into --repo, or
#     justify it explicitly).
#
# Both regexes are parameters, never hardcoded literals: a project that names
# branches differently (workflow.md §4, project_params.md) passes its own via
# --task-branch-regex / --exclude-branch-regex ($TASK_BRANCH_REGEX /
# $EXCLUDE_BRANCH_REGEX).
#
# It then prints, in order: the excluded-branch count and list (informational,
# never blocks), followed by THREE lists that together exit non-zero while any
# of them is non-empty, plus a fourth, NEVER-blocking list:
#   * "merged but unmilestoned" — an attributed Task whose landing commit is
#     in range but the Task is missing the milestone (the failure mode this
#     script exists to catch: a mid-cycle assignment that was simply never
#     made).
#   * "milestoned but not merged" — a Task carrying the milestone with no
#     matching landing commit in the range (a plan hypothesis, workflow.md
#     §12, that did not ship and must be removed or moved to the next
#     milestone) — narrowed since #347 (the release plan's milestone-reconciled step): a Task
#     can also land here because it shipped a DECISION instead of a diff
#     (the motivating case, #339 — a disproved hypothesis, code.commits: 0,
#     branch deleted, MR never merged), which is a correct outcome, not a
#     mistake. Every iid the raw comm(1) diff finds here is therefore
#     classified against its own finalized execution report by
#     tooling/milestone-reconcile-outcome.cjs's four rules (see that
#     module's own header for the rules verbatim) BEFORE this list is
#     printed: a positive code.commits with nothing merged, code.commits: 0
#     with no recorded outcome, or an outcome: absorbed naming an iid that
#     itself did not merge in this same range all still land here and still
#     block; code.commits: 0 with a recorded "no-change" or a verified
#     "absorbed" outcome is moved to the fourth, non-blocking list instead
#     (below) — an item is NEVER silently dropped from EITHER list, it is
#     always exactly one or the other.
#   * "unattributable" — see the bucket description above.
#   * "no-diff decisions" (#347, NEVER blocks) — the milestoned-but-not-
#     merged items the four rules above classified as a genuine no-diff
#     decision rather than a reconciliation failure. core/workflow.md §12
#     step 9 collects this EXACT list when assembling release notes, rather
#     than inferring a no-diff decision from an empty diff by hand.
# Step 7 is not done while any of the three BLOCKING lists is non-empty
# (the fourth, "no-diff decisions", never gates it), unless a human
# explicitly justifies each remaining entry (e.g. a Task closed with no MR at
# all, which correctly carries no milestone and therefore never appears in
# git truth to begin with) — that judgment call is the Architect's, not this
# script's; the script's job stops at reporting all four lists honestly. A
# GraphQL or REST request failure, or a page whose body does not parse as the
# expected shape, is always a hard error (see check_gql_ok / check_rest_ok /
# the shape checks in the pagination loops below) — a malformed-but-HTTP-200
# page is NEVER treated as "no more results", which combined with a
# legitimately empty milestone would read as a false OK one level below the
# request-failure case above. Where GitLab exposes an explicit pagination
# signal (the REST list endpoint's `X-Next-Page` response header) this script
# uses it instead of inferring "end of pagination" from an empty parse — an
# empty parse of a malformed page looks identical to a genuinely empty page,
# an explicit header does not.
#
# Scope: Task-type items only. An Issue inherits its milestone from its last
# Task (core/workflow.md §12), not from a branch merge of its own, so an
# Issue has no git-truth counterpart to compare against; comparing it here
# would misreport it as "milestoned but not merged" for a reason that has
# nothing to do with an unreconciled milestone. This is why the GraphQL query
# below filters on `types: [TASK]` rather than reading the milestone's full
# item set.
#
# Why GraphQL for milestone truth: a REST issue object nests a full
# "milestone": {...,"iid":...} object inside every item, and that nested id
# would collide with the very field this script scans for (grep has no notion
# of "top-level key") without a real JSON parser — which the dependency
# stance below rules out. GraphQL lets the query ask for exactly `iid` and
# nothing else, so a flat, line-oriented grep/sed extraction is actually
# correct rather than merely convenient. Deliberately `iid` ONLY, never
# `state` — immune, by construction, to #403's own defect (its sibling,
# tooling/milestone-reconcile-adoption.sh, additionally requests `state` off
# this same connection and got its casing wrong; see that script's own
# header for the incident and fix). Every Task-type item carrying the
# milestone is read here regardless of state; state itself is never
# extracted, so there is no state-vocabulary comparison in this script to
# get wrong.
#
# Why REST for git truth (merge requests), not GraphQL: the fields this
# script needs — `merge_commit_sha`, `squash_commit_sha`, `source_branch` —
# are exactly what the REST merge-request object has exposed since the
# earliest GitLab API versions; querying GraphQL for the same data would tie
# this portable script to whichever scalar fields a given GitLab GraphQL
# schema happens to expose on `MergeRequest` (verified to vary: some fields
# assumed present when this script was written were absent on the reference
# instance's own schema). REST also returns the whole page as one compact
# JSON array per call, which a single awk pass (see split_mr_objects below)
# reformats into one object per line without a real JSON parser — the same
# "no yq, no python" dependency stance the rest of this layer already keeps.
#
# No project fact is hardcoded: host, project (GraphQL full path / REST
# encoded path), milestone title and previous tag are all parameters. This
# script ships in the portable `tooling/` layer (vendored verbatim into every
# consumer via bootstrap.sh's directory walk over tooling/ — no file list to
# extend by hand, see bootstrap.sh's own layer-copy loop) and must carry
# nothing that is true only of one project.
#
# Dependencies: sh, git, curl, coreutils (sort, comm, mktemp, grep -E, sed),
# awk. No yq, no python — same dependency stance as the rest of this layer,
# EXCEPT: node (#347) — required only when the raw "milestoned but not
# merged" bucket is non-empty, to classify each iid's own finalized
# execution report (tooling/milestone-reconcile-outcome.cjs) against
# the release plan's milestone-reconciled step's four rules. That parsing is real, nested,
# escaped JSON markdown text — genuinely not the flat shape every other
# REST/GraphQL response this script reads already is — so it is handed to
# Node rather than attempted with grep/sed/awk alone. A run whose raw bucket
# is empty needs no Node at all.
#
# Usage:
#   GITLAB_TOKEN=<pat> milestone-reconcile.sh \
#       --host <base-url> --project <full-path> \
#       --milestone <vX.Y.Z> --previous-tag <vX.Y.Z> \
#       [--release-ref <git-ref>] [--repo <path>] [--task-branch-regex <ERE>] \
#       [--exclude-branch-regex <ERE>] [--target-branch <branch>] \
#       [--release-branch <branch>]
#
#   --host              GitLab base URL, e.g. https://gitlab.example.com (no
#                        trailing /api).
#   --project           The project's full path, e.g.
#                        my-group/my-subgroup/my-project (NOT url-encoded,
#                        NOT the numeric id). Used as GraphQL's project
#                        (fullPath:) and, percent-encoded, as the REST
#                        `projects/:id` path segment.
#   --milestone         The version milestone's title, e.g. v1.10.0. Must
#                        match core/workflow.md §12's v<X.Y.Z> naming
#                        convention (every milestone the release checklist
#                        itself creates does).
#   --previous-tag      The release tag the previous release was cut at,
#                        e.g. v1.9.0. Any git ref works; a tag is the normal
#                        case. MUST resolve to an ancestor of --release-ref —
#                        checked locally (`git merge-base --is-ancestor`)
#                        immediately after both refs resolve, and BEFORE the
#                        first network call (#598, fix proposed in #594): a
#                        stale local tag that does not actually point on the
#                        release line silently widens the whole
#                        reconciliation range to the tag's own true position
#                        in history instead of refusing outright — measured
#                        on the live v2.3.0 step-8 run, a stale local v2.2.1
#                        turned a 23-commit range into 1973 commits and
#                        produced ~470 false "merged but unmilestoned"
#                        entries. On failure this refusal prints both
#                        resolved SHAs (so the divergence is visible, not
#                        merely asserted) and names the remedy verbatim:
#                        `git fetch --tags --force` — a plain
#                        `git fetch --prune` never updates an
#                        already-existing local tag, so it is not a fix here.
#   --release-ref       The upper end of the git range. Defaults to
#                        --milestone's value, since a milestone's title always
#                        matches its release tag (workflow.md §12) — pass this
#                        explicitly only when reconciling before the tag
#                        exists (e.g. against a release-branch tip). See
#                        --previous-tag above: this ref is the ancestry
#                        preflight's other endpoint.
#   --repo              Path to the git working copy to scan. Default: ".".
#                        Every merged MR's landing commit must be present in
#                        this repo's object database (fetch first if it is a
#                        shallow clone) — a commit this repo cannot find is
#                        reported as unattributable, never silently ignored.
#   --task-branch-regex Extended regex (grep -E) matched against each merged
#                        MR's source branch; every distinct run of digits
#                        immediately following a match is read as a Task iid.
#                        Default: "task/[0-9]+-" (workflow.md §4's default
#                        branch pattern). Override (or $TASK_BRANCH_REGEX) on
#                        a project whose project_params.md records a
#                        different branch-naming pattern. A merged MR whose
#                        branch does NOT match this regex is never attributed
#                        to a Task by any other means (there is no
#                        description-text fallback — see "Buckets" above).
#                        An EMPTY value (--task-branch-regex "", or
#                        $TASK_BRANCH_REGEX set to "") is a usage error, not
#                        "match nothing"/"use the default": `grep -qE ""`
#                        matches every branch, which would silently attribute
#                        every merged MR to a blank Task iid.
#   --exclude-branch-regex
#                        Extended regex (grep -E) matched against each merged
#                        MR's source branch (only checked when
#                        --task-branch-regex did not match): a match puts the
#                        MR in the non-blocking "excluded" bucket instead of
#                        "unattributable". Default:
#                        "^chore/release-v[0-9]+\.[0-9]+\.[0-9]+$"
#                        (workflow.md §4's release-branch pattern). Override
#                        (or $EXCLUDE_BRANCH_REGEX) on a project whose
#                        project_params.md records different non-task branch
#                        patterns (e.g. a self-re-vendor chore branch) that
#                        should likewise be excluded rather than reported as
#                        unattributable on every run.
#                        An EMPTY value (--exclude-branch-regex "", or
#                        $EXCLUDE_BRANCH_REGEX set to "") is a usage error, not
#                        "no exclusions"/"use the default": `grep -qE ""`
#                        matches every branch, which would silently move every
#                        non-task MR — including genuinely unattributable ones
#                        — out of the blocking "unattributable" bucket into
#                        the non-blocking "excluded" bucket, letting the run
#                        exit 0 without having reconciled anything. A project
#                        that legitimately has no non-task branches to exclude
#                        keeps the default, or passes a real pattern that is
#                        guaranteed never to match (e.g. "^$", "only an
#                        empty branch name") — never an empty string.
#   --target-branch     Which target branch's merged MRs to enumerate.
#                        Defaults to this project's actual default branch,
#                        read from the REST project endpoint — pass this
#                        explicitly only when the release does not target the
#                        repository's own default branch.
#   --release-branch    A SECOND target branch whose merged MRs are also
#                        enumerated, classified and folded into the same three
#                        buckets — see "Why two target branches, not one"
#                        above. Default: `chore/release-<--milestone>`
#                        (workflow.md §4's release-branch pattern, e.g.
#                        `chore/release-v1.10.0` for --milestone v1.10.0).
#                        Override (or $RELEASE_BRANCH) on a project whose
#                        project_params.md records a different release-branch
#                        naming pattern. Unlike --task-branch-regex /
#                        --exclude-branch-regex, an EMPTY value
#                        (--release-branch "", or $RELEASE_BRANCH set to "")
#                        is NOT a usage error here — it deliberately DISABLES
#                        the second enumeration (no release branch to check),
#                        which only ever means "look at fewer MRs", never
#                        "match every branch": the danger the other two
#                        flags' empty-value guard exists to prevent (silently
#                        matching everything) does not apply to a branch NAME
#                        compared for exact equality by the GitLab API. Pass
#                        an explicit empty value on a project that never cuts
#                        release branches, to skip a REST call that would only
#                        ever come back empty.
#
#   GITLAB_TOKEN — a PAT with `api` scope on the target project. Keeps top
#   priority: when a CI caller (or a human) already exports it, that value
#   is always used and the fallback below is never entered. When it is
#   UNSET — the local slash-command path — this script resolves a PAT file
#   itself, the same fallback tooling/sync-instructions.sh uses (see its own
#   header, "Credentials"):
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
#   inline it in front of the call as shown above. Sent as an HTTP header
#   via a curl -K config read from stdin, never as a curl argument — argv
#   is world-readable on the host.
#
# Exit status: 0 when all three blocking lists (merged-but-unmilestoned, the
# STILL-BLOCKING subset of milestoned-but-not-merged per #347's four rules,
# unattributable) are empty (milestone reconciled; the excluded-branch count
# and the non-blocking "no-diff decisions" list never affect this); 1 when
# any blocking list is non-empty, or on any precondition/request/parse
# failure.
#
# Classified agent-facing, Task #445 — the Architect's own release-checklist
# step 7 (workflow.md §12); architect.pat/agent.pat local
# slash-command resolution above; not wired into any CI job. See
# docs/decisions/tooling-execution-contexts.md.
# ---------------------------------------------------------------------------
set -eu

usage() {
  sed -n '/^# Usage:/,/^# Exit status:/p' "$0" | sed 's/^# \{0,1\}//'
}

# Resolved once, at the top, so the four-rule "milestoned but not merged"
# classification below (#347, the release plan's milestone-reconciled step) can find its own
# Node module regardless of the caller's cwd. tooling/milestone-reconcile.sh
# and tooling/mcp-gitlab/ ship in the same vendored layer (both under
# tooling/), so this sibling path is always available wherever this script
# is — in the source tree or vendored to .claude/tooling/.
SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
OUTCOME_CLASSIFIER="$SCRIPT_DIR/milestone-reconcile-outcome.cjs"

HOST=""
PROJECT=""
MILESTONE=""
PREV_TAG=""
RELEASE_REF=""
REPO="."
# Empty-ERE degeneration guard, entry point 1: an UNSET env var legitimately
# falls back to the documented default below, but an env var explicitly set
# to "" must not silently take the same path — `${VAR:-default}` cannot tell
# "unset" from "set-but-empty" apart (POSIX colon-form treats both as
# "substitute"), so that distinction is made explicitly here, with `${VAR+x}`,
# before the colon-form default assignment ever runs. See entry point 2
# (after argument parsing, below) for the --task-branch-regex /
# --exclude-branch-regex CLI-flag case — the CLI flag always assigns a value,
# even an empty one, so it needs its own gate independent of this one.
if [ "${TASK_BRANCH_REGEX+set}" = "set" ] && [ -z "$TASK_BRANCH_REGEX" ]; then
  echo "ERROR: \$TASK_BRANCH_REGEX is set but empty — an empty ERE (grep -qE \"\") matches every branch, silently attributing every merged MR to a blank Task iid; unset it to use the default 'task/[0-9]+-', or export a real pattern" >&2
  exit 1
fi
TASK_BRANCH_REGEX="${TASK_BRANCH_REGEX:-task/[0-9]+-}"
if [ "${EXCLUDE_BRANCH_REGEX+set}" = "set" ] && [ -z "$EXCLUDE_BRANCH_REGEX" ]; then
  echo "ERROR: \$EXCLUDE_BRANCH_REGEX is set but empty — an empty ERE (grep -qE \"\") matches every branch, silently moving every non-task MR out of the blocking 'unattributable' bucket into the non-blocking 'excluded' bucket; unset it to use the default '^chore/release-v[0-9]+\.[0-9]+\.[0-9]+\$', or export a real pattern" >&2
  exit 1
fi
EXCLUDE_BRANCH_REGEX="${EXCLUDE_BRANCH_REGEX:-^chore/release-v[0-9]+\.[0-9]+\.[0-9]+$}"
TARGET_BRANCH=""
# --release-branch's empty-value handling is the OPPOSITE of the two regexes
# above (see its Usage entry): an empty value legitimately means "disable the
# second enumeration", not "match everything", so there is no error gate to
# mirror here — only a GIVEN/not-GIVEN distinction, since the *default* still
# needs to be computed from --milestone below (after it is parsed and
# validated), and `${VAR:-default}` cannot tell "unset" from "explicitly set
# to empty, meaning disabled" apart. The `+set` test MUST run before this
# script assigns anything to $RELEASE_BRANCH itself — assigning a value
# first (even ""), the way TARGET_BRANCH="" does just above, would make the
# test see "set" unconditionally and never observe the caller's own
# unset/set state, silently defeating the whole GIVEN distinction.
RELEASE_BRANCH_GIVEN=0
if [ "${RELEASE_BRANCH+set}" = "set" ]; then
  RELEASE_BRANCH_GIVEN=1
else
  RELEASE_BRANCH=""
fi

while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --milestone) MILESTONE="$2"; shift 2 ;;
    --previous-tag) PREV_TAG="$2"; shift 2 ;;
    --release-ref) RELEASE_REF="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --task-branch-regex) TASK_BRANCH_REGEX="$2"; shift 2 ;;
    --exclude-branch-regex) EXCLUDE_BRANCH_REGEX="$2"; shift 2 ;;
    --target-branch) TARGET_BRANCH="$2"; shift 2 ;;
    --release-branch) RELEASE_BRANCH="$2"; RELEASE_BRANCH_GIVEN=1; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

[ -n "$HOST" ]     || { echo "ERROR: --host is required" >&2; exit 1; }
[ -n "$PROJECT" ]  || { echo "ERROR: --project is required (GraphQL full path)" >&2; exit 1; }
[ -n "$MILESTONE" ] || { echo "ERROR: --milestone is required (e.g. v1.10.0)" >&2; exit 1; }
[ -n "$PREV_TAG" ] || { echo "ERROR: --previous-tag is required (e.g. v1.9.0)" >&2; exit 1; }
[ -n "$RELEASE_REF" ] || RELEASE_REF="$MILESTONE"

# Empty-ERE degeneration guard, entry point 2: the CLI flags above always
# assign whatever "$2" was, including an empty string, bypassing the
# ${VAR:-default}/${VAR+set} handling above entirely (that handling only ever
# sees the pre-parse env-var value). An explicit `--task-branch-regex ""` or
# `--exclude-branch-regex ""` must fail the same way the env-var case above
# does, and for the same reason: `grep -qE ""` matches every branch, which
# would silently move every non-task MR into the "excluded" bucket (or, for
# --task-branch-regex, attribute every merged MR to a blank Task iid) and let
# the run exit 0 without having reconciled anything — the live incident this
# guard closes (Task #82 rework round 3: `--exclude-branch-regex ""` reported
# a clean v1.9.0 against v1.8.0 that was never actually reconciled).
[ -n "$TASK_BRANCH_REGEX" ] || { echo "ERROR: --task-branch-regex must not be empty — an empty ERE (grep -qE \"\") matches every branch, silently attributing every merged MR to a blank Task iid; omit the flag to use the default 'task/[0-9]+-', or pass a real pattern" >&2; exit 1; }
[ -n "$EXCLUDE_BRANCH_REGEX" ] || { echo "ERROR: --exclude-branch-regex must not be empty — an empty ERE (grep -qE \"\") matches every branch, silently moving every non-task MR out of the blocking 'unattributable' bucket into the non-blocking 'excluded' bucket; omit the flag to use the default '^chore/release-v[0-9]+\.[0-9]+\.[0-9]+\$', or pass a real pattern" >&2; exit 1; }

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
  echo "       CI: export GITLAB_TOKEN (a PAT with the api scope on the target project)." >&2
  echo "       Local: place a PAT with the same scope at" >&2
  echo "       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat)," >&2
  echo "       or export GITLAB_TOKEN yourself before running this script." >&2
  exit 1
}

# Charset gates on the two values interpolated into the GraphQL query text
# (below), so the only escaping the query-building step needs is the generic
# backslash/quote doubling already applied to the whole query — neither value
# can smuggle a stray '"' or '\' past that gate to begin with. This is a
# precondition check, not a full validator of GitLab's actual path/title
# rules.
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
    echo "ERROR: --milestone '$MILESTONE' does not look like v<X.Y.Z> (core/workflow.md §12: every milestone the release checklist creates matches its release tag)" >&2
    exit 1
    ;;
esac

# --release-branch's default (workflow.md §4's release-branch pattern) can
# only be computed now that --milestone is parsed and validated; neither
# --release-branch nor $RELEASE_BRANCH was given at all, so this run gets the
# release branch this milestone's own release was cut on. A GIVEN empty value
# (--release-branch "" / $RELEASE_BRANCH="") is left as-is here — see its
# Usage entry — and disables the second enumeration below.
if [ "$RELEASE_BRANCH_GIVEN" -eq 0 ]; then
  RELEASE_BRANCH="chore/release-$MILESTONE"
fi

HOST="${HOST%/}"
GRAPHQL_URL="$HOST/api/graphql"
# REST needs the project path percent-encoded as a single path segment; the
# charset gate above already rules out every character that would need
# anything beyond a literal '/' -> '%2F' substitution.
PROJECT_ENC="$(printf '%s' "$PROJECT" | sed 's#/#%2F#g')"

[ -d "$REPO/.git" ] || [ -f "$REPO/.git" ] || { echo "ERROR: --repo '$REPO' is not a git working copy (no .git)" >&2; exit 1; }
git -C "$REPO" rev-parse --verify --quiet "$PREV_TAG" >/dev/null \
  || { echo "ERROR: git ref '$PREV_TAG' (--previous-tag) not found in $REPO" >&2; exit 1; }
git -C "$REPO" rev-parse --verify --quiet "$RELEASE_REF" >/dev/null \
  || { echo "ERROR: git ref '$RELEASE_REF' (--release-ref, defaults to --milestone) not found in $REPO" >&2; exit 1; }

# Ancestry preflight (#598, fix proposed in #594) — deliberately placed here,
# after both refs are confirmed to resolve and BEFORE the mktemp -d/
# curl_auth() machinery below, so this refusal costs one local git call and
# makes ZERO network calls. Range membership everywhere below this point is
# derived by commit ancestry against $PREV_TAG (see enumerate_merged_mrs'
# `merge-base --is-ancestor ... "$PREV_TAG"` calls); a $PREV_TAG that is not
# actually on the release line does not fail those calls, it just answers
# them against the wrong history, silently widening the whole range to
# wherever the stale tag happens to sit — the live incident this preflight
# closes (see --previous-tag's own Usage entry above for the measured
# numbers).
if ! git -C "$REPO" merge-base --is-ancestor "$PREV_TAG" "$RELEASE_REF" 2>/dev/null; then
  PREV_TAG_SHA="$(git -C "$REPO" rev-parse "$PREV_TAG")"
  RELEASE_REF_SHA="$(git -C "$REPO" rev-parse "$RELEASE_REF")"
  echo "ERROR: --previous-tag '$PREV_TAG' ($PREV_TAG_SHA) is not an ancestor of --release-ref '$RELEASE_REF' ($RELEASE_REF_SHA) — this local '$PREV_TAG' tag is stale or points elsewhere, and reconciling against it would silently widen the whole range to wherever it actually sits in history; run 'git fetch --tags --force' and retry (a plain 'git fetch --prune' never updates an already-existing local tag, so it will not fix this)" >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
GQL_BODY_FILE="$WORK_DIR/gql-body.json"
REST_BODY_FILE="$WORK_DIR/rest-body.json"
REST_HDR_FILE="$WORK_DIR/rest-headers.txt"
MR_OBJS_FILE="$WORK_DIR/mr-objs.txt"
GIT_IIDS_FILE="$WORK_DIR/git-iids.txt"
MILESTONE_IIDS_FILE="$WORK_DIR/milestone-iids.txt"
UNATTRIBUTABLE_FILE="$WORK_DIR/unattributable.txt"
EXCLUDED_FILE="$WORK_DIR/excluded.txt"

# The PAT is handed to curl through a config read from STDIN, never as an
# argument: argv is world-readable on the host (`ps -ef`,
# /proc/<pid>/cmdline). Same rule and same mechanic as
# tooling/provision-tracker.sh's curl_auth().
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\nheader = "Content-Type: application/json"\n' "$TOKEN" | curl -K - "$@"
}

# POSTs $1 (a single-line GraphQL query) as {"query": "..."}. Writes the raw
# response body to $GQL_BODY_FILE and echoes the HTTP status code on stdout.
# Deliberately does NOT exit on failure itself: called as
# `HTTP_CODE="$(graphql_post "$Q")"`, so it runs in a command-substitution
# subshell — an `exit` there would only end that subshell, not the script.
# The caller (check_gql_ok, below) does the failing.
graphql_post() {
  ESCAPED="$(printf '%s' "$1" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  PAYLOAD_FILE="$WORK_DIR/gql-payload.json"
  printf '{"query":"%s"}' "$ESCAPED" > "$PAYLOAD_FILE"
  curl_auth -sS -o "$GQL_BODY_FILE" -w '%{http_code}' --data-binary @"$PAYLOAD_FILE" "$GRAPHQL_URL"
}

# $1 = the HTTP code graphql_post just echoed. Checked in the main script
# body (not inside graphql_post) so `set -e` sees a real failing command.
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

# A 200 GraphQL response that lacks the pagination field this script's
# paginated queries always request is a malformed/unexpected shape, not a
# legitimate "no more pages" signal — e.g. a proxy/maintenance page that
# happens to return HTTP 200 with an unrelated JSON body. $1 = a short label
# for the error message (which request this was). Checked only on the
# paginated GraphQL query (milestone Task iids), never on the one-shot
# "does this milestone exist" query, which has no pageInfo to check.
check_gql_page_shape() {
  if ! grep -q '"hasNextPage"' "$GQL_BODY_FILE"; then
    echo "ERROR: GraphQL response ($1) did not carry the expected 'hasNextPage' pagination field — malformed or unexpected response shape, not a legitimate empty page:" >&2
    cat "$GQL_BODY_FILE" >&2
    exit 1
  fi
}

# GETs a REST endpoint with query parameters, letting curl do the percent-
# encoding of each value. Writes the raw body to $REST_BODY_FILE, the
# response headers to $REST_HDR_FILE (used by rest_next_page below to read
# GitLab's own pagination signal instead of inferring it from body content),
# and echoes the HTTP status code on stdout — same command-substitution
# contract as graphql_post above, same reason (a subshell `exit` would not
# stop the script; check_rest_ok does the failing).
rest_get() {
  # $1 = full URL path (host + /api/v4/...), remaining args = curl -G
  # --data-urlencode pairs already formatted as "key=value".
  URL="$1"; shift
  if [ $# -gt 0 ]; then
    curl_auth -sS -o "$REST_BODY_FILE" -D "$REST_HDR_FILE" -w '%{http_code}' -G "$@" "$URL"
  else
    curl_auth -sS -o "$REST_BODY_FILE" -D "$REST_HDR_FILE" -w '%{http_code}' "$URL"
  fi
}

# $1 = the HTTP code rest_get just echoed, $2 = a short label for the error
# message (which request this was).
check_rest_ok() {
  if [ "$1" != "200" ]; then
    echo "ERROR: REST request ($2) failed with HTTP $1" >&2
    cat "$REST_BODY_FILE" >&2
    exit 1
  fi
}

# A 200 response whose body is not a JSON array is a malformed/unexpected
# page, never a legitimate empty result — an HTTP-200 maintenance/error page
# from a misbehaving proxy is the concrete case this guards against. Checked
# BEFORE split_mr_objects: an empty parse of a malformed body looks
# identical to a genuinely empty (but well-formed) `[]` page, which is
# exactly the false "end of pagination" this exists to rule out. $1 = a
# short label for the error message (which request this was).
check_rest_list_shape() {
  FIRST_CHAR="$(sed -n '1s/^[[:space:]]*\(.\).*/\1/p' "$REST_BODY_FILE")"
  if [ "$FIRST_CHAR" != "[" ]; then
    echo "ERROR: REST response ($1) does not start with '[' — not a JSON array, malformed or unexpected response body:" >&2
    cat "$REST_BODY_FILE" >&2
    exit 1
  fi
}

# Reads GitLab's own pagination signal (the `X-Next-Page` response header of
# the list endpoint rest_get just called) rather than inferring "end of
# pagination" from an empty parsed page: an empty parse of a MALFORMED page
# is indistinguishable from a genuinely last (well-formed, empty) page, but
# the header is explicit either way. Echoes the next page number, or "" when
# this was the last page (GitLab leaves the header value empty in that case;
# an absent header — an older/non-conforming endpoint — is treated the same
# way, since this script has no better signal to fall back on there).
rest_next_page() {
  sed -n 's/^[Xx]-[Nn]ext-[Pp]age:[[:space:]]*//p' "$REST_HDR_FILE" | tr -d '\r\n'
}

# Reformats one REST page's compact JSON array (always a single line — the
# API never emits embedded newlines) into one MR object per output line, by
# tracking brace depth and JSON string state (respecting backslash escapes,
# so a literal '{' or '}' inside a string value never miscounts). This is the
# generic top-level-array splitter this layer's dependency stance requires in
# place of a real JSON parser — it is correct for exactly this shape (a flat
# array of flat-ish objects), not a general JSON tool.
split_mr_objects() {
  awk '
  {
    n = length($0)
    depth = 0; instr = 0; esc = 0; buf = ""
    for (i = 1; i <= n; i++) {
      c = substr($0, i, 1)
      if (instr) {
        buf = buf c
        if (esc) { esc = 0 }
        else if (c == "\\") { esc = 1 }
        else if (c == "\"") { instr = 0 }
        continue
      }
      if (c == "\"") { instr = 1; buf = buf c; continue }
      if (c == "{") { if (depth == 0) buf = ""; depth++; buf = buf c; continue }
      if (c == "}") { depth--; buf = buf c; if (depth == 0) { print buf; buf = "" }; continue }
      if (depth > 0) buf = buf c
    }
  }' "$1"
}

# Scalar-field getters against one MR object line (as split above).
mr_field_num() {
  # $1 = object line, $2 = key. A bare JSON number (e.g. "iid":87).
  printf '%s' "$1" | grep -oE "\"$2\":[0-9]+" | head -1 | grep -oE '[0-9]+'
}
mr_field_str() {
  # $1 = object line, $2 = key. A JSON string value with no embedded quotes —
  # true for source_branch, since git ref names cannot contain '"' or '\'
  # (git-check-ref-format).
  printf '%s' "$1" | grep -oE "\"$2\":\"[^\"]*\"" | head -1 | sed "s/^\"$2\":\"//; s/\"\$//"
}
mr_field_sha() {
  # $1 = object line, $2 = key. Either a lowercase hex sha string or JSON
  # null; only the sha case matches, so an absent value correctly yields "".
  printf '%s' "$1" | grep -oE "\"$2\":\"[0-9a-f]+\"" | head -1 | sed "s/^\"$2\":\"//; s/\"\$//"
}

# #347, the release plan's milestone-reconciled step: fetches Task $1's notes (REST
# projects/:id/issues/:iid/notes, paginated) and writes them as ONE valid
# JSON array to $NOTES_FILE. A Task's kekrop-task-report/1 report note is
# edited IN PLACE at its original creation position, so it can sit anywhere
# in the note stream — every page is fetched and concatenated, never just
# the first, so OUTCOME_CLASSIFIER (below) can scan the whole thing the same
# way report-schema.cjs's own findReportNote does. This is the one place in
# this script that reads a note BODY, which is real, nested, escaped JSON
# markdown text — genuinely not the flat, grep/sed-safe shape every other
# REST/GraphQL response this script reads already is (see this file's own
# header, "Dependencies") — so it is handed to Node rather than parsed here.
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
    # Strip the page's own outer '[' ']' (always a single line — the same
    # REST array shape enumerate_merged_mrs already relies on) and splice
    # its contents into the running array, comma-joining pages rather than
    # concatenating bracketed arrays end to end.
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

# $1 = a file with one non-negative integer per line (e.g. $GIT_IIDS_FILE).
# Empty input yields "[]", never a bare "" that would fail JSON.parse.
build_json_number_array() {
  awk 'BEGIN{printf "["} {printf (NR>1?",":"") $0} END{printf "]"}' "$1"
}

echo "== verifying milestone '$MILESTONE' exists on $PROJECT =="
HTTP_CODE="$(graphql_post "query { project(fullPath: \"$PROJECT\") { milestones(title: \"$MILESTONE\") { nodes { id } } } }")"
check_gql_ok "$HTTP_CODE"
if ! grep -q '"id":"gid://gitlab/Milestone/' "$GQL_BODY_FILE"; then
  echo "ERROR: milestone '$MILESTONE' not found on project '$PROJECT' (or the project itself was not found — check --host/--project)" >&2
  exit 1
fi

echo "== fetching Task-type items carrying milestone '$MILESTONE' (GraphQL, paginated) =="
: > "$MILESTONE_IIDS_FILE"
AFTER=""
while :; do
  if [ -n "$AFTER" ]; then
    Q="query { project(fullPath: \"$PROJECT\") { issues(milestoneTitle: \"$MILESTONE\", types: [TASK], first: 100, after: \"$AFTER\") { pageInfo { hasNextPage endCursor } nodes { iid } } } }"
  else
    Q="query { project(fullPath: \"$PROJECT\") { issues(milestoneTitle: \"$MILESTONE\", types: [TASK], first: 100) { pageInfo { hasNextPage endCursor } nodes { iid } } } }"
  fi
  HTTP_CODE="$(graphql_post "$Q")"
  check_gql_ok "$HTTP_CODE"
  check_gql_page_shape "milestone Task iids"
  grep -oE '"iid":"[0-9]+"' "$GQL_BODY_FILE" | grep -oE '[0-9]+' >> "$MILESTONE_IIDS_FILE" || true
  if grep -q '"hasNextPage":true' "$GQL_BODY_FILE"; then
    AFTER="$(grep -oE '"endCursor":"[^"]*"' "$GQL_BODY_FILE" | sed 's/^"endCursor":"//; s/"$//')"
    [ -n "$AFTER" ] || { echo "ERROR: pageInfo.hasNextPage was true but endCursor was empty" >&2; exit 1; }
  else
    break
  fi
done
# Lexical sort (NOT -n): comm below requires both files sorted in the same
# collating order it uses internally, which is byte/lexical, not numeric —
# feeding it numeric-sorted input silently miscompares as soon as the iids
# span different digit counts (e.g. "9" vs "10"). Displayed order is not a
# requirement here, correctness of the diff is.
sort -u "$MILESTONE_IIDS_FILE" -o "$MILESTONE_IIDS_FILE"

if [ -z "$TARGET_BRANCH" ]; then
  echo "== resolving default branch of $PROJECT (REST) =="
  HTTP_CODE="$(rest_get "$HOST/api/v4/projects/$PROJECT_ENC")"
  check_rest_ok "$HTTP_CODE" "GET projects/$PROJECT_ENC"
  TARGET_BRANCH="$(grep -oE '"default_branch":"[^"]*"' "$REST_BODY_FILE" | head -1 | sed 's/^"default_branch":"//; s/"$//')"
  [ -n "$TARGET_BRANCH" ] || { echo "ERROR: could not read default_branch from the project endpoint — pass --target-branch explicitly" >&2; exit 1; }
fi

# Enumerates every merged MR targeting $1 (REST, paginated) and classifies
# each one whose landing commit falls in $PREV_TAG..$RELEASE_REF into exactly
# one of the three buckets (see header comment "Buckets"), appending into the
# shared $GIT_IIDS_FILE / $EXCLUDED_FILE / $UNATTRIBUTABLE_FILE. Called once
# per landing surface this script treats as git truth — see the header
# comment's "Why two target branches, not one" for why a release-checkpoint
# fix (the release plan's expensive-tier step) needs a second call site here, targeting
# the release branch, alongside the original call targeting the default
# branch.
enumerate_merged_mrs() {
  TARGET="$1"
  PAGE=1
  while :; do
    HTTP_CODE="$(rest_get "$HOST/api/v4/projects/$PROJECT_ENC/merge_requests" \
      --data-urlencode "state=merged" \
      --data-urlencode "target_branch=$TARGET" \
      --data-urlencode "per_page=100" \
      --data-urlencode "page=$PAGE")"
    check_rest_ok "$HTTP_CODE" "GET merge_requests page $PAGE (target: $TARGET)"
    # Shape check BEFORE treating an empty parse as "no more pages" (see the
    # header comment's "false OK, one level below the request-failure case"):
    # a malformed-but-200 body must never read the same as a genuinely empty
    # `[]` page.
    check_rest_list_shape "GET merge_requests page $PAGE (target: $TARGET)"
    NEXT_PAGE="$(rest_next_page)"
    split_mr_objects "$REST_BODY_FILE" > "$MR_OBJS_FILE"

    while IFS= read -r OBJ; do
      [ -n "$OBJ" ] || continue
      MR_IID="$(mr_field_num "$OBJ" iid)"
      BRANCH="$(mr_field_str "$OBJ" source_branch)"

      # Landing-commit resolution and range membership come FIRST, before any
      # branch-pattern classification: "classify every IN-RANGE merged MR"
      # (see header comment) means range membership gates the bucketing, not
      # the other way around. An MR whose landing commit cannot be pinned
      # down at all is reported as unattributable unconditionally — we
      # cannot rule out that it is in range, and silently treating "unknown"
      # as "out of range" is exactly the false-OK failure mode this script
      # exists to close.
      SQUASH_SHA="$(mr_field_sha "$OBJ" squash_commit_sha)"
      MERGE_SHA="$(mr_field_sha "$OBJ" merge_commit_sha)"
      if [ -n "$SQUASH_SHA" ]; then
        LANDING_SHA="$SQUASH_SHA"
      else
        LANDING_SHA="$MERGE_SHA"
      fi

      if [ -z "$LANDING_SHA" ]; then
        echo "!$MR_IID (branch: $BRANCH, target: $TARGET): no merge_commit_sha or squash_commit_sha recorded — cannot determine range membership" >> "$UNATTRIBUTABLE_FILE"
        continue
      fi
      if ! git -C "$REPO" cat-file -e "${LANDING_SHA}^{commit}" 2>/dev/null; then
        echo "!$MR_IID (branch: $BRANCH, target: $TARGET): landing commit $LANDING_SHA not found in $REPO — cannot determine range membership" >> "$UNATTRIBUTABLE_FILE"
        continue
      fi

      IN_RANGE=0
      if git -C "$REPO" merge-base --is-ancestor "$LANDING_SHA" "$RELEASE_REF" 2>/dev/null; then
        if ! git -C "$REPO" merge-base --is-ancestor "$LANDING_SHA" "$PREV_TAG" 2>/dev/null; then
          IN_RANGE=1
        fi
      fi
      # Landed before the previous tag, or not (yet) an ancestor of the
      # release ref at all: out of scope for THIS window — a Task (or
      # excluded/unattributable branch) that shipped in an earlier or later
      # release never appears in this range's git truth.
      [ "$IN_RANGE" -eq 1 ] || continue

      # Now classify the in-range MR into exactly one of the three buckets
      # (see header comment "Buckets"). The branch is the ONLY signal — no
      # description-text fallback (see header comment for why that fallback
      # was removed: it silently misattributed real merges on this project's
      # own history).
      if printf '%s' "$BRANCH" | grep -qE "$TASK_BRANCH_REGEX"; then
        TASK_IID="$(printf '%s' "$BRANCH" | grep -oE "$TASK_BRANCH_REGEX" | grep -oE '[0-9]+' | head -1)"
        echo "$TASK_IID" >> "$GIT_IIDS_FILE"
      elif printf '%s' "$BRANCH" | grep -qE "$EXCLUDE_BRANCH_REGEX"; then
        echo "!$MR_IID (branch: $BRANCH, target: $TARGET)" >> "$EXCLUDED_FILE"
      else
        echo "!$MR_IID (branch: $BRANCH, target: $TARGET): matches neither --task-branch-regex nor --exclude-branch-regex" >> "$UNATTRIBUTABLE_FILE"
      fi
    done < "$MR_OBJS_FILE"

    [ -n "$NEXT_PAGE" ] || break
    PAGE="$NEXT_PAGE"
  done
}

echo "== enumerating merged MRs targeting '$TARGET_BRANCH' (REST, paginated) and deriving git truth by commit ancestry in $PREV_TAG..$RELEASE_REF =="
: > "$GIT_IIDS_FILE"
: > "$UNATTRIBUTABLE_FILE"
: > "$EXCLUDED_FILE"
enumerate_merged_mrs "$TARGET_BRANCH"

if [ -n "$RELEASE_BRANCH" ]; then
  echo "== enumerating merged MRs targeting the release branch '$RELEASE_BRANCH' (REST, paginated) — the release plan's expensive-tier step's release-checkpoint-fix path lands a Task's MR here, not on '$TARGET_BRANCH' =="
  enumerate_merged_mrs "$RELEASE_BRANCH"
else
  echo "== --release-branch is explicitly empty — skipping the release-branch enumeration =="
fi
# Lexical sort — same rationale as the milestone-side sort above.
sort -u "$GIT_IIDS_FILE" -o "$GIT_IIDS_FILE"

MERGED_UNMILESTONED_FILE="$WORK_DIR/merged-unmilestoned.txt"
MILESTONED_UNMERGED_FILE="$WORK_DIR/milestoned-unmerged.txt"
comm -23 "$GIT_IIDS_FILE" "$MILESTONE_IIDS_FILE" > "$MERGED_UNMILESTONED_FILE"
comm -13 "$GIT_IIDS_FILE" "$MILESTONE_IIDS_FILE" > "$MILESTONED_UNMERGED_FILE"

# #347, the release plan's milestone-reconciled step: every item landing in the RAW
# "milestoned but not merged" bucket above is no longer blocking by default
# — a closed Task can correctly carry NO matching landing commit here when
# it shipped a DECISION instead of a diff (the motivating case: #339, a
# disproved hypothesis, code.commits: 0, branch deleted, MR never merged).
# Each iid is classified against its own finalized execution report by
# tooling/milestone-reconcile-outcome.cjs's four rules, splitting this raw
# bucket into a still-blocking subset (BLOCKED_MILESTONED_UNMERGED_FILE) and
# a new, NEVER-blocking "no-diff decisions" list (NO_DIFF_DECISIONS_FILE) —
# never a third, silent outcome: every iid in the raw bucket lands in
# exactly one of the two.
BLOCKED_MILESTONED_UNMERGED_FILE="$WORK_DIR/blocked-milestoned-unmerged.txt"
NO_DIFF_DECISIONS_FILE="$WORK_DIR/no-diff-decisions.txt"
: > "$BLOCKED_MILESTONED_UNMERGED_FILE"
: > "$NO_DIFF_DECISIONS_FILE"
if [ -s "$MILESTONED_UNMERGED_FILE" ]; then
  [ -f "$OUTCOME_CLASSIFIER" ] || { echo "ERROR: $OUTCOME_CLASSIFIER not found — cannot classify the 'milestoned but not merged' bucket (#347)" >&2; exit 1; }
  command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH — required to read each milestoned-but-unmerged Task's execution report (#347)" >&2; exit 1; }
  MERGED_IIDS_JSON="$(build_json_number_array "$GIT_IIDS_FILE")"
  while IFS= read -r CLASSIFY_IID; do
    [ -n "$CLASSIFY_IID" ] || continue
    fetch_task_notes "$CLASSIFY_IID"
    OUTCOME_PAYLOAD_FILE="$WORK_DIR/outcome-payload-$CLASSIFY_IID.json"
    {
      printf '{"notes":'
      cat "$NOTES_FILE"
      printf ',"mergedIidsInRange":%s}' "$MERGED_IIDS_JSON"
    } > "$OUTCOME_PAYLOAD_FILE"
    CLASSIFY_RESULT="$(node "$OUTCOME_CLASSIFIER" < "$OUTCOME_PAYLOAD_FILE")"
    case "$CLASSIFY_RESULT" in
      BLOCK:*) echo "#$CLASSIFY_IID: ${CLASSIFY_RESULT#BLOCK: }" >> "$BLOCKED_MILESTONED_UNMERGED_FILE" ;;
      NO-DIFF:*) echo "#$CLASSIFY_IID: ${CLASSIFY_RESULT#NO-DIFF: }" >> "$NO_DIFF_DECISIONS_FILE" ;;
      *) echo "ERROR: $OUTCOME_CLASSIFIER produced unexpected output for #$CLASSIFY_IID: $CLASSIFY_RESULT" >&2; exit 1 ;;
    esac
  done < "$MILESTONED_UNMERGED_FILE"
fi

EXCLUDED_COUNT="$(wc -l < "$EXCLUDED_FILE" | tr -d ' ')"
echo
echo "== excluded as non-task branches — $EXCLUDED_COUNT MR(s) in $PREV_TAG..$RELEASE_REF matching --exclude-branch-regex ('$EXCLUDE_BRANCH_REGEX'); informational only, never blocks =="
if [ -s "$EXCLUDED_FILE" ]; then
  sed 's/^/  /' "$EXCLUDED_FILE"
else
  echo "  (none)"
fi

echo
echo "== merged but unmilestoned — attributed Task landing commits in $PREV_TAG..$RELEASE_REF, missing the $MILESTONE milestone =="
if [ -s "$MERGED_UNMILESTONED_FILE" ]; then
  sed 's/^/  #/' "$MERGED_UNMILESTONED_FILE"
else
  echo "  (none)"
fi

echo
echo "== milestoned but not merged — carry the $MILESTONE milestone with no matching Task landing commit in $PREV_TAG..$RELEASE_REF, AND whose own finalized execution report does not account for the missing diff (the release plan's milestone-reconciled step's four rules — a positive code.commits with nothing merged, code.commits: 0 with no recorded outcome, or an outcome: absorbed naming an iid that itself did not merge in this same range) =="
if [ -s "$BLOCKED_MILESTONED_UNMERGED_FILE" ]; then
  sed 's/^/  /' "$BLOCKED_MILESTONED_UNMERGED_FILE"
else
  echo "  (none)"
fi

echo
echo "== unattributable — merged MRs targeting '$TARGET_BRANCH'${RELEASE_BRANCH:+ or '$RELEASE_BRANCH'} in $PREV_TAG..$RELEASE_REF whose source branch matches neither --task-branch-regex nor --exclude-branch-regex, or whose landing commit could not be resolved with confidence (each entry names its own target branch) =="
if [ -s "$UNATTRIBUTABLE_FILE" ]; then
  sed 's/^/  /' "$UNATTRIBUTABLE_FILE"
else
  echo "  (none)"
fi

echo
echo "== no-diff decisions — milestoned Tasks with code.commits: 0 and a recorded outcome (the release plan's milestone-reconciled step, #347); informational only, NEVER blocks. the release plan's release-notes step collects this exact list rather than inferring a no-diff decision from an empty diff =="
if [ -s "$NO_DIFF_DECISIONS_FILE" ]; then
  sed 's/^/  /' "$NO_DIFF_DECISIONS_FILE"
else
  echo "  (none)"
fi

echo
if [ -s "$MERGED_UNMILESTONED_FILE" ] || [ -s "$BLOCKED_MILESTONED_UNMERGED_FILE" ] || [ -s "$UNATTRIBUTABLE_FILE" ]; then
  echo "ERROR: milestone '$MILESTONE' is not reconciled against git truth ($PREV_TAG..$RELEASE_REF) — see the list(s) above." >&2
  exit 1
fi

echo "OK: milestone '$MILESTONE' matches git truth exactly for $PREV_TAG..$RELEASE_REF (Task-type items only; target branches: '$TARGET_BRANCH'${RELEASE_BRANCH:+, '$RELEASE_BRANCH'})."

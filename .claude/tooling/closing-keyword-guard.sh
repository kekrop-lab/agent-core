#!/bin/sh
# VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# closing-keyword guard — the mechanical pre-merge check behind
# core/workflow.md §6: a closing keyword ("Closes
# #N", "Fixes #N", "Resolves #N", "Implements #N", ...) auto-closes whatever
# tracker item it names the moment it lands on the default branch, through
# EITHER of the two channels GitLab scans independently — the MR's own
# title/description, and any commit message merged onto that branch. The
# merge commit's own `%{issues}` template placeholder only *displays*
# references already found this way; it is not itself the channel through
# which closing happens. A description-only check is not enough on its own:
# a run that checks the MR description faithfully can still ship a closing
# keyword that was copied into a commit message instead — the failure mode
# this script exists to stop from recurring as a matter of habit rather than
# a mechanical check. Conversely (the incident that widened this script,
# core/workflow.md §6 / the Task that added this paragraph): a run that only
# ever scanned commits can still ship a closing keyword left in the MR's own
# description — a habit/eyeball check on the description is not a mechanical
# guarantee either. This script therefore covers BOTH channels: the commit
# range unconditionally, and the MR title/description when a caller supplies
# enough to reach the API for it (--host/--project/--mr-iid, below). A run
# that scans only the commit range always says so in its own output, in both
# the OK and the FOUND cases — it never prints an unqualified "OK" that could
# be read as "both channels are clean" when only one was actually scanned;
# that silent overclaim is exactly what let the MR-description hit through
# undetected once already.
#
# The two-channel scan is the DEFAULT POSTURE, not an opt-in: a caller that
# gives none of --host/--project/--mr-iid must also pass --commit-channel-only
# to say, deliberately, "scan the commit range alone" — omitting both the MR
# coordinates AND that flag is a usage error, not a silent fallback to a
# weaker scan that still exits 0. This closes the gap that let a
# coordinates-less run report a bare, unqualified-looking "OK" for a scan
# that only ever covered half of GitLab's own closing-reference surface (the
# origin incident for this posture: `kekrop-lab/kekrop-framework/back/core`
# had to write its own project-owned paragraph insisting on all three flags,
# a rule that belongs in this script, not in a consumer's prose).
#
# Keyword-list provenance (decided and recorded here, not left unstated):
# a script vendored into an arbitrary consumer's repository cannot assume
# that consumer's operator holds Admin on their own GitLab instance — reading
# the live admin setting (`issue_closing_pattern`, Admin Area > Settings >
# General > Issue closing pattern) needs Admin Area access, a capability most
# consumers of this vendored `tooling/` layer will not have. KEYWORD_RE below
# is therefore pinned to GitLab's documented, out-of-the-box default pattern
# instead: the four verb families close/fix/resolve/implement, each in its
# four inflections (bare/-s/-ed/-ing) — see
# https://docs.gitlab.com/user/project/issues/managing_issues/#closing-issues-automatically
# ("Default closing pattern"). A project whose instance has a customized
# `issue_closing_pattern` (a real possibility this pin does not detect) needs
# a project-specific override of KEYWORD_RE — out of scope for this portable
# script, same as every other project fact.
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
# rather than overclaiming. The commit-range scan is pure `git log` plus this
# regex — deliberately independent of any tracker/API call — so it runs
# identically for any consumer of this vendored `tooling/` layer, against any
# git host, even with no MR reference supplied at all.
#
# Window width (#357 — CORRECTED from the pre-#357 wording this paragraph
# used to carry, which reconstructed GitLab's connective from memory rather
# than evidence and, as a direct result, was itself the defect: it argued
# for a "short but still ARBITRARY" ".{0,20}" filler window, which is
# EXACTLY what let "closed by #272" (a genuine false positive: `by ` is
# not a GitLab connective at all) hold a branch red on this project's own
# #356, needing an authorized force-push to clear). GitLab's actual
# connective, established from evidence rather than memory (see the
# provenance paragraph below for exactly what was read and where): between
# the keyword's own trailing whitespace and the reference, GitLab admits
# ONLY an optional literal "issue"/"issues" word, itself followed by
# mandatory whitespace — nothing else, no arbitrary filler of any width.
# HIT_RE below now spells that exact connective, `(issues? +)?`, in place
# of the old, unjustified ".{0,20}". Re-running the ".{0,0}" measurement
# the pre-#357 paragraph used (keyword and reference forced strictly
# adjacent, zero connective at all) against
# tests/closing-keyword-guard.test.sh still identifies the SAME cases as
# needing SOME connective allowance — "Resolves issue #N", "Fixes issue
# #N" — confirming the connective is real and still needed; what was wrong
# was never "whether to allow a connective", only "how wide", and the fix
# is to spell the real one instead of over-approximating it.
#
# The price of the OLD wide window is gone, not merely reduced: "fix to
# #N" (a keyword, a short connective, a reference — never a genuine GitLab
# closing reference) is no longer flagged either, since "to " is not
# GitLab's own "issues? " connective and the narrowed HIT_RE no longer
# admits it — a strict improvement, not a new trade-off to record. GitLab's
# own comma/"and" list form ("Closes #1, #2 and #3") is unaffected by this
# change for the same reason it was unaffected by the old window: its
# FIRST reference sits immediately after the keyword through a single
# space, with no connective involved at all, so the narrowed HIT_RE still
# catches the line on that one adjacent reference regardless of how the
# rest of the list is spaced.
#
# What is STILL a deliberate, recorded gap, not fixed by this narrowing:
# an instance whose admin customized `issue_closing_pattern` away from the
# documented default (Admin Area > Settings > General > Issue closing
# pattern) may accept a DIFFERENT connective than "issues? " — this script
# is vendored into an arbitrary consumer's repository and cannot read that
# instance's own live setting (the same access limit the keyword-list
# provenance paragraph above already accepts), so HIT_RE stays pinned to
# the DOCUMENTED DEFAULT connective, exactly like KEYWORD_RE is pinned to
# the documented default keyword list. On such a customized instance this
# script can now UNDER-catch a real closing reference whose connective it
# does not recognize — the false-negative risk that paragraph already
# names for the keyword list applies identically here; a project on a
# customized instance needs its own override, out of scope for this
# portable script, same as every other project-specific fact.
#
# Evidence this correction is based on (GitLab's DEFAULT
# `issue_closing_pattern`, read directly rather than reconstructed from
# memory, per this Task's own instruction): `gitlab-org/gitlab`'s own
# `config/gitlab.yml.example` (branch `master`, read live for this Task),
# the commented-out `issue_closing_pattern:` default value —
#   '\b((?:[Cc]los(?:e[sd]?|ing)|\b[Ff]ix(?:e[sd]|ing)?|\b[Rr]esolv(?:e[sd]?|ing)|\b[Ii]mplement(?:s|ed|ing)?)(:?) +(?:(?:issues? +)?%{issue_ref}(?:(?: *,? +and +| *,? *)?)|([A-Z][A-Z0-9_]+-\d+))+)'
# — consumed by `Gitlab::ClosingIssueExtractor::ISSUE_CLOSING_REGEX`
# (`lib/gitlab/closing_issue_extractor.rb`, same branch, same read), which
# substitutes `%{issue_ref}` with the real issue-reference pattern and
# freezes the result as the regex GitLab actually scans commit messages and
# MR descriptions with. Confirms, byte for byte: the keyword group and its
# four-inflection shape (already matched by KEYWORD_RE above); the optional
# colon directly after the keyword, then MANDATORY whitespace (already
# matched by `:? +` in HIT_RE below); and — the fact this correction acts
# on — between that mandatory whitespace and the reference itself, ONLY an
# optional `(?:issues? +)?` connective, never an arbitrary-width filler.
# https://docs.gitlab.com/user/project/issues/managing_issues/#closing-issues-automatically
# (already cited above for the keyword vocabulary) documents the keyword
# list and the reference forms but not this exact connective shape — the
# connective's own evidence is the source file and the shipped default
# config value above, not the docs page.
#
# tooling/hooks/commit-message-guard.cjs shares this script's predicate, not
# a perfectly automatic one: `buildHitRegex()`
# (tooling/mcp-gitlab/tools/lib/closing-keywords.cjs) reads this file's own
# KEYWORD_RE/REF_RE off disk at call time and reconstructs HIT_RE from them,
# but the connective glue between them, `:? +(issues? +)?`, is hand-copied
# there rather than read off disk — that module's own header explains why
# (fixed regex syntax, not a shell-variable assignment `extractShellVar`
# could pull out) — so a future change to HIT_RE's own construction here
# must update that copy in the SAME change, or the two silently drift apart.
# Kept in sync, a genuine closing-keyword hit is refused BEFORE the commit
# exists, at `git commit` time, rather than only later at the merge gate —
# where fixing it needs a rework/rewrite of an already-published commit
# instead of a retyped commit message.
#
# Usage:
#   sh tooling/closing-keyword-guard.sh --default-branch <branch> [--ref <ref>]
#       [--repo <path>]
#       ( --host <base-url> --project <full-path> --mr-iid <iid>
#         | --commit-channel-only )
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
#   --host              GitLab base URL, e.g. https://gitlab.example.com (no
#                      trailing /api). Enables the MR title/description
#                      channel; must be given together with --project and
#                      --mr-iid, or not at all.
#   --project           The project's full path, e.g. my-group/my-project (NOT
#                      url-encoded, NOT the numeric id). Percent-encoded
#                      internally for the REST `projects/:id` path segment.
#                      Must be given together with --host and --mr-iid, or
#                      not at all.
#   --mr-iid             The merge request iid to fetch title+description
#                      from, via REST `GET projects/:id/merge_requests/:iid`.
#                      Must be given together with --host and --project, or
#                      not at all.
#   --commit-channel-only  Deliberate opt-out of the MR title/description
#                      channel: scan the commit range alone. REQUIRED when
#                      none of --host/--project/--mr-iid is given — omitting
#                      both the MR coordinates and this flag is a usage
#                      error, not a silent fallback to a weaker scan (see the
#                      header comment's "default posture" paragraph above).
#                      Mutually exclusive with --host/--project/--mr-iid.
#
#   GITLAB_TOKEN — required only when --host/--project/--mr-iid are given (a
#   PAT with `api` scope on the target project). Keeps top priority: when a
#   caller (CI or a human) already exports it, that value is always used and
#   the fallback below is never entered. When it is UNSET and the MR channel
#   was requested — the local slash-command / Architect manual-check path —
#   this script resolves a PAT file itself, the same fallback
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
#   world-readable on the host. Not needed, and not read, for a
#   commits-only run.
#
# Scans every commit reachable from --ref but not from --default-branch
# (`git log <default-branch>..<ref>`) — i.e. exactly the commits the branch
# would contribute if merged — for a closing keyword followed, within the
# same line, by an item reference. When --host/--project/--mr-iid are also
# given, additionally fetches that MR's title and description and scans both
# the same way (with JSON string escapes decoded first, so a multi-line
# description is scanned line-by-line same as a commit body). When neither
# the MR coordinates nor --commit-channel-only is given, the script exits
# non-zero WITHOUT scanning anything, naming the missing flags — a
# coordinates-less invocation can never end in an unqualified success. Prints
# every hit (channel, and either the short sha + offending line, or "MR
# title"/"MR description" + the offending line) and exits non-zero if any are
# found. Prints a single OK line and exits 0 on a clean scan, including the
# degenerate case of zero commits in range — but that OK line always names
# which channel(s) were actually scanned, never an unqualified "OK".
#
# Classified hybrid (ci + agent), Task #445 — CI runs the commit-channel
# scan unconditionally on every consumer's MR pipeline (CI-dominant), but
# the MR title/description channel is ALSO the Architect's own local
# slash-command / manual pre-merge check (the architect.pat/agent.pat
# fallback above), for the description channel this project's CI job
# cannot cover. Neither path alone is the whole story; do not flatten this
# to ci-only. See docs/decisions/tooling-execution-contexts.md.
# ---------------------------------------------------------------------------
set -eu

DEFAULT_BRANCH=""
REF="HEAD"
REPO="."
HOST=""
PROJECT=""
MR_IID=""
COMMIT_CHANNEL_ONLY=0

usage() {
  sed -n '/^# Usage:/,/^# Scans every commit/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
  exit 2
}

while [ $# -gt 0 ]; do
  case "$1" in
    --default-branch) DEFAULT_BRANCH="$2"; shift 2 ;;
    --ref) REF="$2"; shift 2 ;;
    --repo) REPO="$2"; shift 2 ;;
    --host) HOST="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --mr-iid) MR_IID="$2"; shift 2 ;;
    --commit-channel-only) COMMIT_CHANNEL_ONLY=1; shift ;;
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

# --host/--project/--mr-iid gate the MR title/description channel: all three
# together, or none — a partial set is a usage error, not "scan what you
# can", since a caller that meant to enable the channel and mistyped one flag
# must not silently fall back to a commits-only run that still prints OK.
MR_FLAG_COUNT=0
[ -n "$HOST" ] && MR_FLAG_COUNT=$((MR_FLAG_COUNT + 1))
[ -n "$PROJECT" ] && MR_FLAG_COUNT=$((MR_FLAG_COUNT + 1))
[ -n "$MR_IID" ] && MR_FLAG_COUNT=$((MR_FLAG_COUNT + 1))

SCAN_MR=0
if [ "$MR_FLAG_COUNT" -eq 3 ]; then
  if [ "$COMMIT_CHANNEL_ONLY" -eq 1 ]; then
    echo "ERROR: --commit-channel-only cannot be combined with --host/--project/--mr-iid — pick one posture" >&2
    exit 1
  fi
  SCAN_MR=1
elif [ "$MR_FLAG_COUNT" -ne 0 ]; then
  echo "ERROR: --host, --project and --mr-iid must be given together (or not at all) to also scan the MR title/description" >&2
  exit 1
elif [ "$COMMIT_CHANNEL_ONLY" -ne 1 ]; then
  # Neither the MR coordinates nor the deliberate opt-out was given: the
  # two-channel scan is the default posture (see the header comment's
  # "default posture" paragraph), so this is a usage error rather than a
  # silent fallback to a commits-only run that still prints OK.
  echo "ERROR: none of --host/--project/--mr-iid given — the MR title/description channel would not be scanned. Pass all three to scan it, or pass --commit-channel-only to deliberately scan only the commit range." >&2
  exit 1
fi

TOKEN=""
if [ "$SCAN_MR" -eq 1 ]; then
  if [ -z "${GITLAB_TOKEN:-}" ]; then
    # No env var — the local slash-command / Architect manual-check path.
    # Resolve a PAT file ourselves rather than requiring the caller to
    # export one, the same fallback tooling/sync-instructions.sh uses (see
    # this file's own "Usage" header, "GITLAB_TOKEN") — INCLUDING its
    # same-host gate: a PAT belongs to exactly one GitLab instance, so
    # reading one off disk and sending it to an arbitrary --host argument
    # would leak a this-instance-only credential to a host it was never
    # scoped for. The fallback therefore fires ONLY when --host names the
    # SAME instance as this checkout's own `origin` remote (scheme+host[:port],
    # via host_of() below — same identity rule as sync-instructions.sh's own
    # host_of(): the scheme is part of the identity, and userinfo is
    # stripped before the host is read off the authority). A different
    # host, or no http(s) `origin` remote to compare against at all, means
    # no fallback: behave exactly as before — env var only, loud failure
    # when unset.
    #
    # Resolved from the MAIN worktree's root so a role dispatched into a
    # linked worktree needs no PAT file copied into it — --git-common-dir
    # names the same .git directory from the main checkout and every
    # linked worktree alike; `git remote get-url origin` reads the same
    # shared .git/config, so it answers identically from any linked
    # worktree too.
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
    echo "ERROR: GITLAB_TOKEN is not set, and no PAT file was found (required to fetch MR !$MR_IID via --host/--project/--mr-iid)." >&2
    echo "       CI: export GITLAB_TOKEN (a PAT with the api scope on the target project)." >&2
    echo "       Local: place a PAT with the same scope at" >&2
    echo "       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat)," >&2
    echo "       or export GITLAB_TOKEN yourself before running this script." >&2
    exit 1
  }
fi

# GitLab's documented default closing-keyword vocabulary (case-insensitive):
# the four verb families it recognizes (close/fix/resolve/implement), each in
# its four inflections. See the header comment above for the provenance
# decision behind pinning this instead of reading a live instance setting.
KEYWORD_RE='(close|closes|closed|closing|fix|fixes|fixed|fixing|resolve|resolves|resolved|resolving|implement|implements|implemented|implementing)'
# An item reference: a plain "#123", optionally prefixed with a cross-project
# "owner/repo" path (GitLab's own cross-project closing-reference form).
REF_RE='([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#[0-9]+'
# Keyword, then an optional colon and AT LEAST ONE whitespace character —
# mirroring the shape of GitLab's own ISSUE_CLOSING_REGEX, which requires
# whitespace immediately (modulo one optional colon) after the keyword —
# then GitLab's own optional connective, "issue"/"issues" plus mandatory
# whitespace, and NOTHING wider (#357 — see the header comment, "Window
# width", for the evidence this connective shape is based on and the
# defect the old, arbitrary ".{0,20}" filler window caused), then a
# reference. Requiring the whitespace after the keyword is what keeps a
# conventional-commit prefix like "fix(#270): ..." from tripping this
# guard the way GitLab itself never would — no whitespace directly follows
# the keyword there, so GitLab computes no closing reference from it
# either.
HIT_RE="\\b${KEYWORD_RE}\\b:? +(issues? +)?${REF_RE}"

RANGE="${DEFAULT_BRANCH}..${REF}"

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/closing-keyword-guard.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT
COMMITS_FILE="$WORK_DIR/commits"

if ! git -C "$REPO" log --format=%H "$RANGE" > "$COMMITS_FILE" 2>/dev/null; then
  echo "ERROR: 'git log $RANGE' failed in '$REPO' — check that both --default-branch and --ref resolve there" >&2
  exit 1
fi

COMMIT_COUNT="$(wc -l < "$COMMITS_FILE" | tr -d ' ')"

HIT_COUNT=0

if [ "$COMMIT_COUNT" -gt 0 ]; then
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
fi

MR_HIT_COUNT=0
if [ "$SCAN_MR" -eq 1 ]; then
  HOST_TRIMMED="${HOST%/}"
  PROJECT_ENC="$(printf '%s' "$PROJECT" | sed 's#/#%2F#g')"
  MR_BODY_FILE="$WORK_DIR/mr-body.json"

  # The PAT is handed to curl through a config read from STDIN, never as an
  # argument: argv is world-readable on the host (`ps -ef`,
  # /proc/<pid>/cmdline). Same rule and same mechanic as
  # tooling/milestone-reconcile.sh's curl_auth().
  HTTP_CODE="$(printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" \
    | curl -K - -sS -o "$MR_BODY_FILE" -w '%{http_code}' \
      "$HOST_TRIMMED/api/v4/projects/$PROJECT_ENC/merge_requests/$MR_IID")"
  if [ "$HTTP_CODE" != "200" ]; then
    echo "ERROR: GET merge_requests/$MR_IID on $PROJECT failed with HTTP $HTTP_CODE" >&2
    cat "$MR_BODY_FILE" >&2
    exit 1
  fi

  MR_JSON="$(cat "$MR_BODY_FILE")"

  # Extracts a top-level "key":"..." JSON string value, respecting embedded
  # escaped quotes/backslashes (title/description CAN contain both, unlike a
  # plain git ref name). Prints "" when the key is absent or its value is
  # JSON null.
  extract_json_str() {
    KEY="$2"
    printf '%s' "$1" | grep -oE "\"${KEY}\":\"(\\\\.|[^\"\\\\])*\"" | head -1 \
      | sed "s/^\"${KEY}\"://; s/^\"//; s/\"\$//"
  }

  TITLE_RAW="$(extract_json_str "$MR_JSON" title)"
  DESC_RAW="$(extract_json_str "$MR_JSON" description)"

  # printf '%b' expands the JSON escapes still present in the raw extracted
  # text (\n, \t, \\, ...) so a multi-line description is scanned line-by-
  # line same as a commit body, instead of staying one giant literal-
  # backslash-n string that HIT_RE's same-line window would treat as
  # ordinary filler characters.
  MR_TEXT_FILE="$WORK_DIR/mr-text"
  {
    echo "MR title:"
    printf '%b\n' "$TITLE_RAW"
    echo "MR description:"
    printf '%b\n' "$DESC_RAW"
  } > "$MR_TEXT_FILE"

  MR_MATCHES="$(grep -inE "$HIT_RE" "$MR_TEXT_FILE" || true)"
  if [ -n "$MR_MATCHES" ]; then
    MR_HIT_COUNT=1
    HIT_COUNT=$((HIT_COUNT + 1))
    echo "FOUND: MR !$MR_IID title/description carries a closing-keyword reference:"
    printf '%s\n' "$MR_MATCHES" | sed 's/^/    /'
  fi
fi

if [ "$HIT_COUNT" -gt 0 ]; then
  echo ""
  if [ "$SCAN_MR" -eq 1 ]; then
    echo "ERROR: closing-keyword reference(s) found ($COMMIT_COUNT commit(s) scanned in $RANGE, MR !$MR_IID title/description scanned) — rewrite the offending text(s) (reference the item as plain #N instead) before this branch may merge." >&2
  else
    echo "ERROR: closing-keyword reference(s) found ($COMMIT_COUNT commit(s) scanned in $RANGE; MR title/description NOT scanned — --commit-channel-only given) — rewrite the offending text(s) (reference the item as plain #N instead) before this branch may merge." >&2
  fi
  exit 1
fi

if [ "$SCAN_MR" -eq 1 ]; then
  echo "OK: no closing-keyword references found — scanned $COMMIT_COUNT commit(s) in $RANGE AND the title/description of MR !$MR_IID"
else
  echo "OK: no closing-keyword references found in $COMMIT_COUNT commit(s) in $RANGE — MR title/description was NOT scanned (--commit-channel-only given)"
fi

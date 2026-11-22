#!/usr/bin/env bash
# VENDORED from agent-core@v2.36.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# agent-core sync — the entry point behind a consumer's `sync-instructions`
# manual CI job (the "button"). Wired into a consumer's .gitlab-ci.yml by
# bootstrap.sh's managed block, alongside `instructions-drift`; this file
# itself is part of the vendorable `tooling` layer, so its logic cannot drift
# per consumer, exactly like instructions-drift.sh.
#
# This is the CI-side caller of the trampoline contract documented in
# tooling/apply.sh's own header — it does NOT reimplement any of the
# vendoring/copy/hash logic. What it adds on top of apply.sh (which
# deliberately does no push and opens no MR) is exactly the three things an
# entry point owns: credentials, the push, and the review flow.
#
# What it does, in order:
#   1. Resolves the agent-core tag to sync to: the `AGENT_CORE_TAG` pipeline
#      variable if set, else the latest tag of agent-core (`git ls-remote
#      --tags` + version sort).
#   2. Reads the agent-core URL from THIS consumer's own
#      .claude/instructions.yml `# source:` line — the single pin; no second
#      hardcoded URL anywhere in this script.
#   3. Clones agent-core at that tag (`git clone --depth 1 --branch <tag>`)
#      and runs THAT clone's tooling/apply.sh --target "$PWD" --tag <tag> —
#      the vendoring/copy/hash logic always comes from the tag being applied,
#      never from this script's own (possibly older) copy of apply.sh.
#   4. If apply.sh made no commit (already at that tag), exits 0 with an
#      explicit "already up to date" message — never fails on an empty diff.
#   5. Otherwise pushes the result branch (chore/agent-core-<tag>) back to
#      this consumer and opens a bump-MR via the REST API, skipping MR
#      creation gracefully if one is already open for that branch (idempotent
#      re-press — see the branch-continuation step below).
#
# New-layer surfacing (Task #139). `--layers` only ever ADDS a layer, and only
# when a human types it — nothing in this script (or bootstrap.sh) ever
# vendors a layer a consumer did not already select. That means a layer that
# starts existing after a consumer's last sync (e.g. a new `stack/<name>`)
# never reaches that consumer at all unless someone happens to already know it
# exists and hand-writes the invocation. So, right after cloning the target
# tag (step 3 above) and BEFORE running apply.sh, this script also clones the
# consumer's OWN previous pin (read from the manifest's `# tag:` line, before
# apply.sh/bootstrap.sh gets to rewrite it) and diffs the two clones' top-level
# layer shape (see discover_layers()/discover_new_layers() below): a layer
# reported here exists at the target tag, is NOT already part of this
# consumer's own `# layers:` set, and — the load-bearing bound, the whole
# point of comparing against the previous pin rather than just "am I missing
# it" — did NOT already exist at the consumer's previous pin either. A layer
# that was already there and simply never taken is a settled decision and is
# never raised again, so a consumer that deliberately skips e.g. `stack/java`
# is not asked about it on every sync forever. Printed between
# NEW_LAYERS_BEGIN_MARKER/NEW_LAYERS_END_MARKER, the same delimiter idiom
# apply.sh's own adoption notes use (see below) — silent (not even the
# markers) when there is nothing new-in-range to report — and spliced
# VERBATIM into the bump-MR description so the CI button's reader sees it
# without having to read the job log, in addition to being visible in this
# script's own stdout for the local slash-command path. **Unlike** the
# adoption-notes block below, which — since Task #641 — is never spliced
# verbatim into the description at all (see build_adoption_section() further
# down for why): this block's own text is this script's OWN generated prose
# (a layer name, a tag, a bootstrap.sh invocation), never a third party's
# note body, so it carries none of the closing-keyword risk that changed the
# adoption-notes side.
# The printed adopt instruction is complete on its own: the sync entry point's
# own `--layers <full set>` argument (locally) or the `AGENT_CORE_LAYERS`
# variable (CI button) with the consumer's FULL current effective layer set
# plus the new layer — a set, not an addition, so a partial value is refused
# (see below) rather than silently pruning.
#
# Explicit layer set (Task #763). `--layers <set>` (or, for the CI button,
# the AGENT_CORE_LAYERS pipeline variable) is handed to apply.sh as its
# `--layers`, so a layer adopted this way and the files bootstrap.sh seeds for
# it land in the one bump commit. Absent: the consumer's current `# layers:`
# set, exactly as before. A set that omits a layer already in that line is
# refused up front, naming it, before the clone, any branch or any write.
# A layer the explicit set names is not reported as "new" (the decision is
# made), so the turnkey command has nothing to pause on for it. NOTE: the
# argument is read by the sync script the consumer already vendors, i.e. it
# works once that copy is the version carrying this feature.
#
# AGENT_CORE_SYNC_DRY_RUN (Task #405) — rehearsal/bounding mode, unset for
# both real entry points (the CI sync-button job, the local slash command).
# Exists so revendor-rehearsal (.gitlab-ci.yml) can run THIS script, exactly
# as written, to exercise the real sync-instructions.sh -> apply.sh ->
# bootstrap.sh chain a consumer actually takes, without ever pushing a
# branch or opening a merge request — the one thing a rehearsal must never
# do. See the `main()` body for the exact stop points (no AGENT_CORE_SYNC_TOKEN
# required; no push-URL branch probe; exits right after apply.sh's own
# output is captured, before `git push`/the MR REST call). A `file://` value
# on the manifest's `# source:` line is a related, narrow carve-out (see
# host_of()'s own header) that lets the rehearsal point SOURCE_URL at a
# local mirror with no network dependency; it is never expected on a real
# consumer's manifest.
#
# Credentials: AGENT_CORE_SYNC_TOKEN is used for pushing the result branch
# and the MR REST call — both always against this consumer's own GitLab
# instance, so the token always belongs there. It keeps top priority: in CI
# it is the masked, group-level CI/CD variable (Developer, scopes `api` +
# `write_repository`, provisioned once on the group the consumer projects
# share), and this script never silently falls back to CI_JOB_TOKEN (which
# cannot push, hence the dedicated token in the first place). When it is
# UNSET — the local slash-command path, where no pipeline variable exists —
# this script resolves a PAT file itself instead of requiring the caller to
# export anything: `<main-worktree-root>/.claude/secrets/gitlab/architect.pat`,
# falling back to `agent.pat` (the two identity shapes a consumer's roles
# use), with the main-worktree root found via `git rev-parse
# --path-format=absolute --git-common-dir` — the same resolution
# tooling/mcp-gitlab/gitlab.cjs already performs for every role's own token
# read, so a linked worktree needs no PAT file copied into it either. This
# whole fallback lives inside this script FILE rather than the command block
# that invokes it on purpose: a project's own gitlab-fence hook, where
# adopted, inspects only the one command line a Bash tool call runs
# (`bash .claude/tooling/sync-instructions.sh`), never a script file's own
# contents — composing the equivalent lookup directly in the command block
# would put a `.claude/secrets` path reference outside any `git`-headed
# command, which that hook denies outright. Still fails fast with a clear
# message when neither source yields a token.
#
# The THIRD potential use — splicing the token into the agent-core clone/
# ls-remote URL — is conditional, not automatic. AGENT_CORE_SYNC_TOKEN is
# minted for and scoped to this consumer's own GitLab instance; agent-core
# itself can live on a different host entirely (its public, credential-free
# instructions repository is the common case once a consumer stops
# self-hosting its own fork). Splicing a local-instance token into a clone URL
# that points at a different host sends that token to a host it was never
# provisioned for — a public host answers 401 to a bogus credential instead of
# the anonymous 200 it would give an unauthenticated clone, which breaks the
# sync button and `/sync-instructions` outright on exactly the repository that
# needed no credential at all. The credential is therefore injected only when
# the source host (from the manifest's `# source:` line) matches this
# consumer's own CI host ($CI_SERVER_URL) — compared BEFORE any
# AGENT_CORE_CI_SERVER_URL rewrite, since that rewrite always retargets this
# consumer's own CI host to its in-network alias and would make the two sides
# equal by construction if compared after, turning the check into a
# tautology that credentials (and rewrites onto the local instance) every
# foreign source too; every other host is cloned anonymously, unrewritten.
# See `host_of()` / the SAME_HOST / AUTH_SOURCE_URL computation below.
#
# In-network URL override: AGENT_CORE_CI_SERVER_URL (optional, a bare
# scheme+host+port base, no path). It is needed only on a deployment whose
# GitLab external_url does NOT reach the coordinator from inside that
# instance's own CI job containers — whether it fails to resolve there at
# all or resolves to something else; where that URL is reachable from there,
# leave the variable unset and every endpoint below is dialed as-is.
#
# What breaks when that condition does hold: three of this script's network
# endpoints are derived from host-perspective values, and they fail together
# — the manifest's `# source:` clone/ls-remote URL, the consumer push URL
# built from CI_SERVER_URL, and the MR REST base built from CI_API_V4_URL.
# The symptom is a plain connection failure against the external_url's own
# host/port, not an auth or permission error: a hostname that denotes the
# coordinator when typed into a browser on the GitLab host can denote the
# job's own container when dialed from inside one. The cure is to name the
# address the coordinator actually answers on from within the runner's
# network — the same host the runner itself clones from. When
# AGENT_CORE_CI_SERVER_URL is set, this script rewrites the scheme+host+port
# of this consumer's own two endpoints (CI_SERVER_URL, CI_API_V4_URL)
# unconditionally, keeping each URL's own path part — and of the source
# endpoint too, but only when it already names this consumer's own CI host
# (see the SAME_HOST check further down): a genuinely foreign source is left
# untouched rather than rewritten onto the in-network alias. Not provisioned
# by this script — set it as a group-level CI/CD variable alongside
# AGENT_CORE_SYNC_TOKEN.
#
# Worked example — the authoring lab's own deployment, given as one concrete
# illustration and NOT as a description of yours: GitLab runs in docker with
# external_url http://localhost:8929, so inside a job container `localhost`
# resolves to that container rather than to the coordinator, and all three
# endpoints fail with "Failed to connect to localhost port 8929". There the
# coordinator answers on its docker-network alias, so the variable is set to
# "http://gitlab:8929".
#
# Requires (installed by the CI job before this script runs): bash, git,
# coreutils (sha256sum, sort -V, mktemp — used by apply.sh/bootstrap.sh
# further down the chain), curl, and node (apply.sh needs it whenever the
# `tooling` layer is selected, which it is here by construction — this job
# only exists in a consumer that already vendored `tooling`).
#
# apk-deps line below (matching the identical line added to
# instructions-drift.sh's own header): the prose "Requires" sentence above is
# for a human reader; this fixed-format line is the same fact in a form
# tests/generated-ci-job-deps.test.sh can parse and diff, package for
# package, against the literal `apk add --no-cache ...` line bootstrap.sh
# generates for the `sync-instructions` CI job that runs this script — so a
# dependency added to this script cannot drift away from the generated job's
# own package list, silently, the way it once did for the sibling job.
# `node`'s apk package name is `nodejs`, not `node` (the binary name the
# prose above uses) — this line names the apk PACKAGE, since that is what
# actually has to match. Keep this line and the job's own `apk add` list in
# bootstrap.sh in sync by hand; the test above is what makes that checked,
# not assumed.
# apk-deps: bash, git, coreutils, nodejs, curl
#
# A git identity (user.name/user.email) is NOT provided by the GitLab Runner
# itself — this script passes one to apply.sh INLINE, via GIT_AUTHOR_*/
# GIT_COMMITTER_* on that invocation (step 3 below), from the predefined
# GITLAB_USER_NAME/GITLAB_USER_EMAIL job variables, so apply.sh's commit
# (step 5 of its own contract) never fails on a bare/unidentified container.
# Task #405: this used to be `git config user.name`/`user.email` written to
# the target checkout — banned by `field-notes.md` §7 (a shared checkout has
# ONE `.git/config`; a value written here outlives this one sync and
# clobbers whatever the checkout is left with next) and, since v2.0.7,
# actively self-defeating: `commit-identity-guard.cjs` refuses every commit
# while a repository-local identity is present, so an ordinary sync left a
# consumer unable to commit at all afterward. Any value this
# script passes across the curl/git argv boundary (MR title, branch names,
# URLs) must stay pure ASCII: on a Windows host a non-ASCII argv value handed
# to the native curl binary gets transcoded to ANSI, producing invalid UTF-8
# in the request body that GitLab rejects outright (the argv-boundary trap) — CI runs on Linux and never sees this, so it only
# surfaces when this script is run/tested locally. The MR **description** is
# the one value here that routinely carries non-ASCII text (spliced-in
# adoption-note prose) — it is therefore never passed via argv, and never via
# an env var either: an env var crosses the exact same ANSI-transcoding
# boundary argv does the instant a native Windows process is spawned from Git
# Bash, so it is no safer a channel for this value than argv is. It is fed to
# `node` on stdin instead — see the block right above the MR-creation POST
# call further down for the full mechanics. Stdin, not a temp file, is
# deliberate: a POSIX `mktemp` path (the idiom apply.sh's own MSG_FILE uses
# for its commit message) is unreadable by the native curl.exe actually
# invoked from Git Bash on a Windows host — exit 26, no MR created
# (Task #131). An earlier revision of this script sent the MR body as
# `application/x-www-form-urlencoded` fields via multiple `--data-urlencode`
# flags, with the description alone piped in via `--data-urlencode
# "description@-"`, and this same header comment claimed `@-` "sidesteps both
# traps at once ... on every platform, not just Windows" — a platform
# guarantee that was never actually verified on the platform it was written
# for. It was false there: reproduced on a consumer's Windows 11 + Git Bash
# host syncing v1.15.2 -> v1.17.2 (Task #146) as `curl: option
# --data-urlencode: error encountered when reading a file`, exit 26 — the
# native curl.exe on that path does not consume `--data-urlencode`'s stdin
# form the way it does on Linux. The current shape instead sends the WHOLE MR
# body as a single JSON document (`node -e`, reading the description on
# stdin, its three env-read fields — source/target branch and title —
# required to stay pure ASCII, the same precondition named above at the
# argv-boundary sentence, from its own environment, plus a hardcoded
# remove_source_branch) piped into curl's stdin via `--data-binary @-` with
# `Content-Type: application/json` (Task #147). The requirement is enforced,
# not merely stated, since Task #150 — see assert_pure_ascii() and its call
# sites further down. This form — `--data-binary @-`, not `--data-urlencode
# "...@-"` — is the one
# actually verified working on this platform: live, on the authoring lab's
# own Windows 11 + Git Bash host (mingw64 curl 8.7.1, x86_64-w64-mingw32), a
# scratch GitLab issue was created through this exact idiom with a
# description carrying an em dash and Cyrillic text, fetched back and
# decoded explicitly as UTF-8
# (the after-command-hints.cjs curl-pipe-python-stdin hint — never trust a terminal's own rendering of the
# round-trip), matched the original byte-for-byte, and the scratch issue was
# then deleted.
#
# Self-overwrite hazard: on a consumer that vendors the `tooling` layer, THIS
# file is itself the vendored copy running under bash — and step 3 below
# (running the target tag's apply.sh) re-vendors .claude/tooling/, including
# this very script, while it is still executing. Bash reads a script file
# incrementally as it runs, so a mid-run overwrite leaves it continuing from a
# stale byte offset and dying on a syntax error. The whole body below is
# therefore wrapped in main() and invoked as the single trailing line `main
# "$@"; exit $?` — bash parses the entire function before executing any of
# it, and the `exit` in that same command list stops it from ever reading the
# file again after apply.sh has overwritten it. Keep this shape on any future
# edit: no code may live outside the main() wrapper, and the file must still
# end with exactly that one-line invocation. This script must also tolerate
# being run FROM the chore/agent-core-<tag> branch itself (a local re-press,
# left checked out by the prior run) — it must never `git fetch` into the
# currently checked-out branch of this working copy (git refuses that fetch
# outright), see the branch-continuation step below.
#
# Classified hybrid (ci + agent), Task #445 — the CI `sync-instructions`
# button and the documented `/sync-instructions` local command are the SAME
# script, zero logic fork; the other of the two bootstrap.sh-hardcoded
# scripts (see instructions-drift.sh).
# ---------------------------------------------------------------------------
main() {
set -euo pipefail

# AGENT_CORE_SYNC_DRY_RUN (Task #405) — rehearsal/bounding mode, never set by
# either real entry point (the CI sync-button job or the local slash
# command): it exists solely so revendor-rehearsal (.gitlab-ci.yml) can run
# this REAL script, unmodified in its resolve/clone/apply logic, without ever
# performing the one thing a rehearsal must never do twice over — pushing a
# branch or opening a merge request against a real project. When set to "1",
# this script: (a) never requires AGENT_CORE_SYNC_TOKEN (no credentialed
# call is reached in this mode at all); (b) skips the "does this branch
# already exist on the consumer" push-URL probe, since that probe itself
# needs a credentialed network call; (c) still resolves/clones the source,
# still runs apply.sh (including its own bootstrap.sh/drift-guard/commit
# steps) exactly as a real sync would, so every one of that chain's defects
# remains fully exercised; and (d) stops right after apply.sh's own output
# is captured — before BEFORE_SHA/AFTER_SHA is even used to decide anything,
# and long before `git push`/the MR REST call are reached — printing what
# would have been pushed and exiting 0. See the two DRY_RUN branches further
# down for the exact stop points; every other line in this script runs
# identically in both modes.
DRY_RUN="${AGENT_CORE_SYNC_DRY_RUN:-0}"
AGENT_CORE_SYNC_TOKEN="${AGENT_CORE_SYNC_TOKEN:-}"

if [ "$DRY_RUN" != 1 ] && [ -z "${AGENT_CORE_SYNC_TOKEN:-}" ]; then
  # No pipeline variable — the local slash-command path. Resolve a PAT file
  # ourselves rather than requiring the command block to export one (see
  # this file's own header, "Credentials"). Resolved from the MAIN
  # worktree's root so a role dispatched into a linked worktree needs no PAT
  # file copied into it — `--git-common-dir` names the same `.git`
  # directory from the main checkout and every linked worktree alike.
  GIT_COMMON_DIR="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
  if [ -n "$GIT_COMMON_DIR" ]; then
    SECRETS_DIR="$(dirname "$GIT_COMMON_DIR")/.claude/secrets/gitlab"
    if [ -f "$SECRETS_DIR/architect.pat" ]; then
      AGENT_CORE_SYNC_TOKEN="$(tr -d '\r\n' < "$SECRETS_DIR/architect.pat")"
    elif [ -f "$SECRETS_DIR/agent.pat" ]; then
      AGENT_CORE_SYNC_TOKEN="$(tr -d '\r\n' < "$SECRETS_DIR/agent.pat")"
    fi
  fi
fi

if [ "$DRY_RUN" != 1 ]; then
  [ -n "${AGENT_CORE_SYNC_TOKEN:-}" ] || {
    echo "ERROR: AGENT_CORE_SYNC_TOKEN is not set, and no PAT file was found." >&2
    echo "       CI: provision AGENT_CORE_SYNC_TOKEN as a masked, protected group-level" >&2
    echo "       CI/CD variable on the group the consumer projects share (Developer role," >&2
    echo "       scopes: api + write_repository), then re-run this job." >&2
    echo "       Local: place a PAT with the same scopes at" >&2
    echo "       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat)," >&2
    echo "       or export AGENT_CORE_SYNC_TOKEN yourself before running this script." >&2
    exit 1
  }
fi

# The PAT is handed to curl through a config read from STDIN, never as an
# argument (field-notes.md §7: the no-token-on-argv ban is general, not
# git-specific — argv is world-readable on the host regardless of which
# binary is being invoked). Same idiom, same helper name, as every other
# vendored curl script in this directory (e.g.
# tooling/provision-tracker.sh's own curl_auth()) — used as-is at the first
# curl call site below (a plain GET, stdin free). The SECOND call site
# further down (opening the bump-MR) cannot reuse this helper unchanged: its
# JSON request body is itself fed to curl on stdin via `--data-binary @-`
# (deliberate — see that call site's own header comment for the full
# argv/temp-file history, Task #131/#146/#147), so stdin is already spoken
# for and cannot also carry this helper's config. That one call site instead
# writes the SAME one-line header config to a real temp file and passes
# `-K "$file"` — verified empirically (Task #282) on this exact platform
# (mingw64 curl 8.7.1, x86_64-w64-mingw32 — the authoring lab's own Windows
# 11 + Git Bash host, the same one Task #131/#146/#147 were reproduced on)
# that curl opens a `mktemp`-produced path here without incident: a scratch
# GitLab milestone was created through `curl -K "$file" --data-binary
# @"$otherfile"` with a body carrying an em dash, HTTP 201, the em dash
# intact in the response, no exit 26 — directly against this same host,
# never merely assumed. This does NOT relitigate Task #131/#146: those were
# about a mktemp path fed to `--data-urlencode` (a different curl code path)
# and to `--data-binary @-` from stdin colliding with body-on-stdin; the
# request BODY here still goes through the exact stdin mechanism Task #147
# already proved correct, untouched — only the HEADER, a short pure-ASCII
# line, moves off argv into its own small file.
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$AGENT_CORE_SYNC_TOKEN" | curl -K - "$@"
}

MANIFEST=".claude/instructions.yml"
[ -f "$MANIFEST" ] || {
  echo "ERROR: $MANIFEST not found — this repository has not been bootstrapped from" >&2
  echo "       agent-core yet (no prior 'core' sync to read the source URL and layer" >&2
  echo "       set from)." >&2
  exit 1
}

SOURCE_URL="$(awk '/^#[[:space:]]*source:/ { sub(/^#[[:space:]]*source:[[:space:]]*/, ""); print; exit }' "$MANIFEST" | tr -d '\r')"
[ -n "$SOURCE_URL" ] || { echo "ERROR: no '# source:' line found in $MANIFEST" >&2; exit 1; }

# This consumer's OWN layer set and OWN previous pin, read from the manifest
# BEFORE apply.sh/bootstrap.sh gets anywhere near it (both rewrite the
# manifest as part of vendoring). Used only by the new-layer check (Task
# #139, discover_new_layers() further down) — never fed to apply.sh itself,
# which reads its own copy of the `# layers:` line from the (still
# pre-sync-here, but possibly stale-by-the-time-it-runs) manifest on its own.
# Either line can legitimately be empty (a manifest predating one of these
# lines) — that is not an error here, it just leaves the new-layer check with
# no usable baseline, so it stays silent (see discover_new_layers()).
LAYERS_LINE="$(awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST" | tr -d '\r')"
PREVIOUS_TAG_LINE="$(awk '/^#[[:space:]]*tag:/ { sub(/^#[[:space:]]*tag:[[:space:]]*/, ""); print; exit }' "$MANIFEST" | tr -d '\r')"

# Explicit layer set (--layers <set> flag, else the AGENT_CORE_LAYERS variable —
# the CI button's only way in, a pipeline variable reaches this script as a
# plain environment variable). Same syntax as bootstrap.sh --layers: a full,
# comma-separated SET, never an addition. Without it the re-vendor keeps the
# consumer's current `# layers:` set (apply.sh reads it itself). Validated
# here, before the clone, the branch probe and apply.sh — i.e. before anything
# is written: a set that omits a layer the manifest already carries would make
# bootstrap.sh prune that layer's files, and removing a layer is not something
# a sync does.
EXPLICIT_LAYERS="${AGENT_CORE_LAYERS:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    --layers)
      [ $# -ge 2 ] || { echo "ERROR: --layers needs a value (a comma-separated layer set)" >&2; exit 1; }
      EXPLICIT_LAYERS="$2"; shift 2 ;;
    --layers=*) EXPLICIT_LAYERS="${1#--layers=}"; shift ;;
    *) echo "ERROR: unknown argument '$1' (only --layers <set> is accepted)" >&2; exit 1 ;;
  esac
done
# Whitespace carries no meaning in a set; dropping it also makes the
# membership tests below exact-match on whole layer names.
EXPLICIT_LAYERS="$(printf '%s' "$EXPLICIT_LAYERS" | tr -d '[:space:]')"
LAYERS_LINE_NORM="$(printf '%s' "$LAYERS_LINE" | tr -d '[:space:]')"
if [ -n "$EXPLICIT_LAYERS" ]; then
  case "$EXPLICIT_LAYERS" in
    *[!A-Za-z0-9_/.,-]*|,*|*,|*,,*)
      echo "ERROR: invalid layer set '$EXPLICIT_LAYERS' — expected comma-separated layer names" \
        "such as core,tooling,stack/java (no empty entries)" >&2
      exit 1 ;;
  esac
  DROPPED_LAYERS=""
  for existing_layer in $(printf '%s' "$LAYERS_LINE_NORM" | tr ',' ' '); do
    case ",$EXPLICIT_LAYERS," in
      *",$existing_layer,"*) ;;
      *) DROPPED_LAYERS="${DROPPED_LAYERS:+$DROPPED_LAYERS,}$existing_layer" ;;
    esac
  done
  if [ -n "$DROPPED_LAYERS" ]; then
    echo "ERROR: the requested layer set '$EXPLICIT_LAYERS' drops layer(s) this repository already" \
      "vendors: $DROPPED_LAYERS. --layers / AGENT_CORE_LAYERS is the FULL set; it may add layers," \
      "never remove them. Current set: $LAYERS_LINE_NORM. Nothing was changed." >&2
    exit 1
  fi
  echo "Layer set: $EXPLICIT_LAYERS (explicit; the manifest's current set is ${LAYERS_LINE_NORM:-unrecorded})"
fi
EFFECTIVE_LAYERS="${EXPLICIT_LAYERS:-$LAYERS_LINE_NORM}"

# Fails loudly if $2 (the value of $1, named for the error message rather than
# re-dereferencing a variable) is not pure printable ASCII: byte range
# 0x20-0x7E (space through tilde) only — no control character (a bare
# embedded newline or tab included) and no byte above 0x7F. This is the
# enforcement side of the precondition this file's own header states for
# $TAG and $CI_DEFAULT_BRANCH (Task #150, closing the gap #147 only
# documented): both reach the native `node` process through its environment
# further down (MR_SOURCE_BRANCH/MR_TARGET_BRANCH/MR_TITLE), crossing the
# same ANSI-transcoding boundary a non-ASCII curl/git argv value crosses on a
# Windows host (see the header). Deliberately does NOT check $TAG against a
# release-tag format (`^v[0-9]+\.[0-9]+\.[0-9]+$`) — that would reject a
# legitimate explicit pin such as a release-candidate tag; out of scope by
# the Architect's own call (Task #150), not an oversight.
#
# Run in a subshell with LC_ALL exported to C: bash's own glob character-class
# matching for a byte range like this one is locale-aware, and a UTF-8 locale
# can reinterpret a space-tilde range across a multi-byte sequence instead of
# matching it byte-wise — forcing C here keeps the check exactly "one byte,
# 0x20-0x7E" regardless of the calling shell's own locale (a CI runner vs.
# Git Bash on Windows). The exported LC_ALL is local to the subshell and never
# leaks into the rest of this script.
assert_pure_ascii() {
  local name="$1" value="$2"
  if ! ( export LC_ALL=C; case "$value" in *[!\ -~]*) exit 1 ;; esac ); then
    echo "ERROR: $name must be pure printable ASCII (no control characters, no byte above 0x7F)." >&2
    echo "       got: $value" >&2
    exit 1
  fi
}

# Inserts oauth2:<token>@ as basic-auth userinfo right after the scheme. The
# manifest's own `# source:` line never carries credentials (bootstrap.sh
# strips userinfo before writing it — see its own header), so this is the
# only place a credential is ever added to a URL in this script. Built with
# plain parameter expansion, not sed: AGENT_CORE_SYNC_TOKEN comes from a CI
# variable this script does not control, and splicing it into a sed
# replacement (the `s#...#...#` right-hand side) would let a `#`, `&`, or `\`
# in the token either break the command or silently build the wrong URL.
# Callers must gate this on host_of() matching first (see AUTH_SOURCE_URL
# below) — this function itself has no opinion on whether injecting the
# credential is appropriate for the URL it's given.
auth_url() {
  case "$1" in
    http://*|https://*) printf '%s://oauth2:%s@%s' "${1%%://*}" "$AGENT_CORE_SYNC_TOKEN" "${1#*://}" ;;
    *) echo "ERROR: unsupported URL scheme in '$1' (http/https only)" >&2; exit 1 ;;
  esac
}

# Extracts the scheme+host[:port] identity of $1 (userinfo and path
# stripped) — used only to decide whether $1 and this consumer's own CI
# endpoint name the exact same GitLab instance, never to build a URL that is
# dialed. Scheme is part of the identity on purpose: comparing on host alone
# would let a scheme downgrade (an https source read as "the same" as an
# http CI host) get credentialed and sent in the clear. Userinfo is stripped
# from the authority before the host is read off it, so a URL that already
# carries `user:pass@` is compared on its host alone rather than silently
# read as a different (and thus anonymous) one. Same explicit precondition
# check as auth_url()/rewrite_host(): an unsupported scheme is a real
# configuration error here, not a case to paper over.
#
# `file://*` (Task #405) is a second, deliberately narrow exception: a local
# filesystem mirror is never "the same host" as any http(s) CI endpoint (so
# SAME_HOST always computes 0 for it — see the SAME_HOST assignment below),
# and auth_url() is therefore never actually called on it (that call is
# itself gated on SAME_HOST=1). Returning the whole file:// URL verbatim as
# its own "identity" is enough: it only ever needs to compare unequal to a
# real ci_host, never to be parsed further. This exists solely to let
# revendor-rehearsal (.gitlab-ci.yml) point SOURCE_URL at a local mirror of
# this very repository with no network dependency — no real consumer's
# manifest `# source:` line is ever expected to carry a file:// URL.
host_of() {
  case "$1" in
    http://*|https://*) : ;;
    file://*) printf '%s\n' "$1"; return 0 ;;
    *) echo "ERROR: unsupported URL scheme in '$1' (http/https/file only)" >&2; exit 1 ;;
  esac
  scheme="${1%%://*}"
  rest="${1#*://}"
  case "$rest" in
    */*) authority="${rest%%/*}" ;;
    *) authority="$rest" ;;
  esac
  authority="${authority#*@}"
  printf '%s://%s' "$scheme" "$authority"
}

# Rewrites the scheme+host+port of $1 to the $2 base (a bare scheme://host[:port],
# no trailing slash, no path), keeping $1's own path part verbatim. Built with
# plain parameter expansion and a literal-glob `case`, not sed: same reasoning
# as auth_url() above — no untrusted content is ever spliced into a sed
# replacement here either. Must run BEFORE auth_url() is applied to any of
# these three endpoints, so the injected oauth2 credential always lands on the
# final (possibly rewritten) host, never on the pre-rewrite one.
rewrite_host() {
  case "$1" in
    http://*|https://*) : ;;
    *) echo "ERROR: unsupported URL scheme in '$1' (http/https only)" >&2; exit 1 ;;
  esac
  rest="${1#*://}"
  case "$rest" in
    */*) path="/${rest#*/}" ;;
    *) path="" ;;
  esac
  printf '%s%s' "$2" "$path"
}

# Same-host decision for crediting the agent-core clone/ls-remote URL: TRUE
# only when agent-core's source endpoint and this consumer's own CI endpoint
# are the exact same GitLab instance (scheme+host[:port], via host_of() —
# see its own header for why scheme is part of the identity and userinfo is
# not). Computed from SOURCE_URL/CI_SERVER_URL BEFORE any
# AGENT_CORE_CI_SERVER_URL rewrite further down: that rewrite always
# retargets THIS consumer's own CI host to its in-network alias, so comparing
# the two endpoints post-rewrite would make them equal by construction the
# instant the variable is set — a tautology that both credentials and
# rewrites a foreign source onto the local instance. Assigned to plain
# variables, not tested directly inside the `if`, so `set -e` stops the
# script on a host_of() failure (e.g. an unsupported scheme) instead of `[`
# silently comparing two empty strings as equal.
src_host="$(host_of "$SOURCE_URL")"
ci_host="$(host_of "$CI_SERVER_URL")"
if [ -n "$src_host" ] && [ "$src_host" = "$ci_host" ]; then
  SAME_HOST=1
else
  SAME_HOST=0
fi

# NETWORK_* variables are the ones actually dialed by this job (clone/ls-remote,
# push, REST API); they default to the plain values and are rewritten below
# when AGENT_CORE_CI_SERVER_URL is set. $SOURCE_URL itself is deliberately left
# untouched — it is passed through to apply.sh's --source-url (line ~204) and
# ends up recorded verbatim on the consumer's instructions.yml `# source:`
# line, which must stay the real-world clone URL, not a CI-container-only
# in-network alias unreachable from outside this job.
NETWORK_SOURCE_URL="$SOURCE_URL"
NETWORK_CI_SERVER_URL="$CI_SERVER_URL"
NETWORK_CI_API_V4_URL="$CI_API_V4_URL"
if [ -n "${AGENT_CORE_CI_SERVER_URL:-}" ]; then
  case "$AGENT_CORE_CI_SERVER_URL" in
    http://*|https://*) : ;;
    *) echo "ERROR: AGENT_CORE_CI_SERVER_URL must be a bare scheme://host[:port] base (http/https only), got '$AGENT_CORE_CI_SERVER_URL'" >&2; exit 1 ;;
  esac
  echo "AGENT_CORE_CI_SERVER_URL is set — rewriting network endpoints to $AGENT_CORE_CI_SERVER_URL"
  # The source endpoint is rewritten too, but ONLY when SAME_HOST already
  # held (computed above, pre-rewrite): the in-network alias always names
  # THIS consumer's own instance, so rewriting a genuinely foreign source
  # onto it would clone the wrong repository entirely, on top of downgrading
  # https to http.
  if [ "$SAME_HOST" = 1 ]; then
    NETWORK_SOURCE_URL="$(rewrite_host "$SOURCE_URL" "$AGENT_CORE_CI_SERVER_URL")"
  fi
  NETWORK_CI_SERVER_URL="$(rewrite_host "$CI_SERVER_URL" "$AGENT_CORE_CI_SERVER_URL")"
  NETWORK_CI_API_V4_URL="$(rewrite_host "$CI_API_V4_URL" "$AGENT_CORE_CI_SERVER_URL")"
fi

# Credential the agent-core clone/ls-remote URL ONLY when SAME_HOST (computed
# above, pre-rewrite) held — i.e. agent-core is self-hosted on the same
# GitLab instance the consumer runs on, and needs the same auth a private
# project would. Any other host (the common case: a public, credential-free
# agent-core instructions repository on a different host entirely) is cloned
# anonymously — sending AGENT_CORE_SYNC_TOKEN there would leak a
# this-instance-only credential to a host it was never scoped for, and that
# host answers 401 to it instead of the 200 an anonymous clone would get.
if [ "$SAME_HOST" = 1 ]; then
  AUTH_SOURCE_URL="$(auth_url "$NETWORK_SOURCE_URL")"
else
  AUTH_SOURCE_URL="$NETWORK_SOURCE_URL"
fi

if [ -n "${AGENT_CORE_TAG:-}" ]; then
  TAG="$AGENT_CORE_TAG"
  echo "Tag: $TAG (from the AGENT_CORE_TAG pipeline variable)"
else
  # The trailing `|| true` keeps a no-matching-tags result an empty $TAG
  # (handled explicitly below) rather than tripping `set -e`/`pipefail` on
  # grep's exit 1 when no release tag exists yet.
  TAG="$( (git ls-remote --tags "$AUTH_SOURCE_URL" \
    | awk '{ print $2 }' \
    | sed -n 's#^refs/tags/##p' \
    | sed 's/\^{}$//' \
    | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' \
    | sort -u | sort -V | tail -n1) || true)"
  [ -n "$TAG" ] || { echo "ERROR: could not resolve a latest RELEASE tag (vX.Y.Z) from $SOURCE_URL (no matching tags found)" >&2; exit 1; }
  echo "Tag: $TAG (latest tag of $SOURCE_URL)"
fi

# Validated right here, immediately after resolution — covers BOTH the
# AGENT_CORE_TAG pipeline-variable path (unfiltered above) and the
# auto-detected path (already filtered by the ^vX.Y.Z$ grep above, so this is
# redundant-but-cheap for that path) — before $BRANCH derives from $TAG below
# and before anything is cloned, fetched, or pushed (Task #150).
assert_pure_ascii "TAG" "$TAG"

BRANCH="chore/agent-core-$TAG"

if [ "$DRY_RUN" = 1 ]; then
  echo "AGENT_CORE_SYNC_DRY_RUN is set — skipping the existing-branch push probe (needs a" \
    "credentialed network call to $CI_PROJECT_PATH; rehearsal mode makes none)."
else
CONSUMER_PUSH_URL="$(auth_url "$NETWORK_CI_SERVER_URL")/${CI_PROJECT_PATH}.git"

# Idempotent re-press: if an earlier press already pushed this exact branch
# (same tag, MR not yet merged), fetch it here so apply.sh's own branch logic
# (see its header) finds and checks out the EXISTING local branch instead of
# branching fresh off the current HEAD. A second press for the same tag then
# finds no drift (the branch already carries the sync) and commits nothing —
# rather than creating a second, divergent commit on top of the same parent
# that a plain push to the existing remote branch would reject as
# non-fast-forward.
ls_remote_exit=0
git ls-remote --exit-code --heads "$CONSUMER_PUSH_URL" "$BRANCH" >/dev/null 2>&1 || ls_remote_exit=$?
case "$ls_remote_exit" in
  0)
    # A local re-press (the command's counterpart, run again from the working
    # copy the previous press left checked out on $BRANCH) must NOT fetch into
    # that ref: git refuses to update the ref of the currently checked-out
    # branch of a non-bare working copy ("refusing to fetch into branch ...
    # checked out"). In that state the local branch already IS the previous
    # push (nothing to refresh) — skip the fetch and let apply.sh's own branch
    # logic find and reuse the checked-out branch. CI never hits this (fresh
    # checkout / detached HEAD per job); only a local re-press does.
    CURRENT_BRANCH="$(git symbolic-ref --quiet --short HEAD || true)"
    if [ "$CURRENT_BRANCH" = "$BRANCH" ]; then
      echo "Already on $BRANCH (previous local press) — continuing from it."
    else
      git fetch "$CONSUMER_PUSH_URL" "refs/heads/$BRANCH:refs/heads/$BRANCH"
      echo "Continuing from the existing $BRANCH (previous press)."
    fi
    ;;
  2)
    echo "No existing $BRANCH yet — will branch off the current commit."
    ;;
  *)
    echo "ERROR: could not check for an existing $BRANCH on $CI_PROJECT_PATH (ls-remote exit $ls_remote_exit) —" >&2
    echo "       this is a real fetch failure (bad/expired AGENT_CORE_SYNC_TOKEN, unreachable" >&2
    echo "       CI_SERVER_URL / AGENT_CORE_CI_SERVER_URL, network error), not evidence the branch is absent." >&2
    exit 1
    ;;
esac
fi

CLONE_DIR="$(mktemp -d)"
trap 'rm -rf "$CLONE_DIR"' EXIT

echo "== cloning agent-core@$TAG =="
git clone --depth 1 --branch "$TAG" "$AUTH_SOURCE_URL" "$CLONE_DIR"

# --- New-layer surfacing (Task #139) --------------------------------------
# See this script's own header for the full contract. Delimiters are a
# stable, cross-file contract exactly like apply.sh's ADOPTION_NOTES_*
# markers — the command docs (tooling/commands/sync-instructions*.md) scan
# for them too. Do not rename without checking those files as well.
NEW_LAYERS_BEGIN_MARKER="=== agent-core new layers ==="
NEW_LAYERS_END_MARKER="=== end agent-core new layers ==="

# Lists the "layer" directories present in a checked-out agent-core working
# tree $1, in the same shape the layer seam uses: `stack/<name>/` (one layer per stack subdirectory), and — per
# bootstrap.sh's own destination-mapping `case`, which special-cases only
# `core/*` and `tooling/commands/*` — any other top-level directory would
# equally be its own standalone `--layers` value, the same way `stack/<name>/`
# is per-stack, if this repository ever grows one again (it does not carry one
# today; `reports-host/` was retired as a layer, Task #140). `core` and
# `tooling` are excluded outright — they are vendored unconditionally on every
# consumer, so they can never be "new" in the sense this feature cares about.
# `.claude`, `adoption`, `docs` and `scripts` are this repository's OWN
# authoring content, never a `--layers` value, and are excluded by name
# because there is no formal layer registry to read instead. `tests` is
# excluded for a related but distinct reason: it is this repository's OWN
# oracle suite, proving its hooks and guards against themselves — a consumer
# vendors the hooks and guards, never the tests that check them. A
# blacklist is the only workable direction here, not a shortcut: a whitelist
# would have to be updated every time a real layer is added, which defeats
# the auto-detection this feature exists for.
#
# INSTRUCTION, not just an inventory — read this before adding a new
# top-level directory to THIS repository: if it is NOT meant to be a
# vendorable `--layers` value (another `docs`/`scripts`-shaped thing, say),
# add its name to the `case` below in the SAME commit. Forgetting this is not
# a cosmetic miss: bootstrap.sh accepts ANY existing top-level directory name
# as a `--layers` value and will actually vendor it, so an unlisted
# non-layer directory gets discovered here, offered to every consumer as
# "New layer -- <name>", and its exact, runnable `--layers ...,<name>`
# command WOULD WORK if pasted — silently vendoring content that was never
# meant to leave this repository into every consumer that takes the bait,
# with no error anywhere in the chain to catch the mistake. **This
# instruction is now mechanically enforced, not merely asked for:** it was
# already written when this function was first added, and was still not
# followed the next time a genuinely non-layer top-level directory landed
# here — see the `tests` entry just above, added late, by hand, after the
# fact. Every top-level directory this repository actually carries is now
# asserted, by a real test, to be either excluded by the `case` below or a
# member of a literal known-genuine-layers list:
# `tests/sync-instructions-layers.test.sh` fails the moment a new one lands
# in neither — a reader can no longer forget this instruction unnoticed, the
# way it was forgotten once already.
discover_layers() {
  local dir="$1" entry base
  if [ -d "$dir/stack" ]; then
    for entry in "$dir"/stack/*/; do
      [ -d "$entry" ] || continue
      printf 'stack/%s\n' "$(basename "$entry")"
    done
  fi
  for entry in "$dir"/*/; do
    [ -d "$entry" ] || continue
    base="$(basename "$entry")"
    case "$base" in
      core|tooling|stack|.claude|adoption|docs|scripts|tests) continue ;;
    esac
    printf '%s\n' "$base"
  done
}

# Prints the NEW_LAYERS_BEGIN_MARKER/END_MARKER block — or nothing at all,
# not even the markers, same "silent on a degenerate range" contract as
# apply.sh's own collect_adoption_notes() — describing every layer that (a)
# exists at $TAG (in the just-cloned $1), (b) is NOT already part of this
# consumer's own effective layer set ($LAYERS_LINE, read from the manifest
# before this sync touched it), and (c) did NOT already exist at
# $PREVIOUS_TAG_LINE either. (c) is the whole point, not a refinement: a
# layer that was already there and simply not taken is a settled decision,
# never reported again. Silent — no markers at all — in TWO cases, and the
# second is load-bearing, not a refinement of the first (MR !152, blocker):
#   * no usable baseline (no recorded previous tag, no recorded layer set, or
#     the tag did not actually change — same three guards apply.sh's
#     collect_adoption_notes() checks before it prints anything), and
#   * a usable baseline that genuinely has nothing new-in-range — the common
#     case on almost every ordinary sync. The marker pair wraps ONLY the
#     per-layer body: it is never emitted around an empty body, because
#     scraping an unconditional "nothing new" placeholder into
#     NEW_LAYERS_BLOCK (see the awk scraper right after this function is
#     called) would grow every future bump-MR a spurious "New layers
#     available" section and fire the turnkey command's Step B pause on
#     every single sync — the exact per-sync nag this feature exists to
#     prevent, only moved up a level (a reviewer reproduced this standalone
#     against the first version of this function). A "nothing new" line is
#     still printed for a human reading this script's own stdout/log, but
#     strictly OUTSIDE the markers, so it can never be scraped into the block
#     or the MR description. A clone failure for the previous tag (e.g. a
#     deleted ref) degrades to a loud warning and an empty result rather than
#     failing the whole sync: like the adoption-notes block, this is purely
#     informational and must never hold an otherwise-good sync hostage.
# Every printed command is complete: this consumer's own `--target .`,
# `--tag $TAG`, `--source-url $SOURCE_URL`, and the FULL current effective
# layer set plus the new layer — `--layers` is a set, not an addition, so
# printing anything less would have the reader prune every layer they
# already vendored.
discover_new_layers() {
  local new_tag_dir="$1" old_dir new_layers old_layers layer body

  [ -n "$PREVIOUS_TAG_LINE" ] || return 0
  [ "$PREVIOUS_TAG_LINE" != "$TAG" ] || return 0
  [ -n "$LAYERS_LINE" ] || return 0

  old_dir="$(mktemp -d)"
  if ! git clone --quiet --depth 1 --branch "$PREVIOUS_TAG_LINE" "$AUTH_SOURCE_URL" "$old_dir" >/dev/null 2>&1; then
    echo "WARNING: could not clone agent-core@$PREVIOUS_TAG_LINE to check for layers new in this" >&2
    echo "         sync range — skipping the new-layer check (Task #139); the sync itself is" >&2
    echo "         unaffected." >&2
    rm -rf "$old_dir"
    return 0
  fi

  new_layers="$(discover_layers "$new_tag_dir")"
  old_layers="$(discover_layers "$old_dir")"
  rm -rf "$old_dir"

  # Built FIRST, entirely before anything is printed: the marker pair below
  # is emitted only once we know whether this capture is empty, which is
  # exactly the fix for the blocker on MR !152 (see this function's own
  # header) — an unconditional marker pair around a possibly-empty body was
  # the bug.
  body="$(
    while IFS= read -r layer; do
      [ -n "$layer" ] || continue
      case ",$EFFECTIVE_LAYERS," in *",$layer,"*) continue ;; esac
      grep -qxF "$layer" <<<"$old_layers" && continue
      echo
      echo "---"
      echo
      echo "**New layer -- $layer** (first available in agent-core@$TAG; not present at your" \
        "previous pin, $PREVIOUS_TAG_LINE)."
      echo
      echo "Nothing vendors this on its own — \`--layers\` is a SET, not an addition, so adopting it" \
        "means re-running the sync with your full current layer set PLUS this one. Locally:" \
        "\`/sync-instructions --layers $EFFECTIVE_LAYERS,$layer\` (or the turnkey variant with the same" \
        "argument); in the CI button, set the \`AGENT_CORE_LAYERS\` variable to \`$EFFECTIVE_LAYERS,$layer\`" \
        "when pressing it. The new layer and its seeded files then land in the same bump commit."
    done <<< "$new_layers"
  )"

  if [ -z "$body" ]; then
    # Deliberately OUTSIDE the marker pair — see this function's own header.
    # Never scraped into NEW_LAYERS_BLOCK or the bump-MR description.
    echo "No new layers in ($PREVIOUS_TAG_LINE, $TAG]."
    return 0
  fi

  echo "$NEW_LAYERS_BEGIN_MARKER"
  printf '%s\n' "$body"
  echo
  echo "$NEW_LAYERS_END_MARKER"
}

# Every name in an explicit set must be a layer the target tag actually ships
# (core and tooling, plus what discover_layers() finds). Checked here — after the
# clone, before apply.sh — because apply.sh switches the working copy to the
# bump branch before bootstrap.sh would reject a typo, leaving the consumer
# parked on that branch after a mistake in the argument.
if [ -n "$EXPLICIT_LAYERS" ]; then
  SHIPPED_LAYERS="$(printf 'core\ntooling\n%s\n' "$(discover_layers "$CLONE_DIR")")"
  for requested_layer in $(printf '%s' "$EXPLICIT_LAYERS" | tr ',' ' '); do
    # Here-string, not a pipe into grep -q (SIGPIPE under pipefail flips the "!", #809).
    if ! grep -qxF "$requested_layer" <<<"$SHIPPED_LAYERS"; then
      echo "ERROR: layer '$requested_layer' does not exist at $TAG — nothing was changed." >&2
      echo "       Layers shipped at $TAG: $(printf '%s\n' "$SHIPPED_LAYERS" | grep -v '^$' | tr '\n' ' ')" >&2
      exit 1
    fi
  done
fi

echo "== checking for layers new in this sync range (Task #139) =="
NEW_LAYERS_OUTPUT="$(discover_new_layers "$CLONE_DIR")"
printf '%s\n' "$NEW_LAYERS_OUTPUT"

NEW_LAYERS_BLOCK="$(printf '%s\n' "$NEW_LAYERS_OUTPUT" | awk -v b="$NEW_LAYERS_BEGIN_MARKER" -v e="$NEW_LAYERS_END_MARKER" '
  $0 == e { flag = 0 }
  flag { print }
  $0 == b { flag = 1 }
')"

# The GitLab Runner configures credential.helper / http.extraheader for the
# push, but never a git identity — a bare CI image (e.g. alpine:3.20) has no
# user.name/user.email and apply.sh's own commit (its step 5) fails with
# "unable to auto-detect email address" unless one is supplied. Task #405:
# this identity is now passed INLINE, via GIT_AUTHOR_*/GIT_COMMITTER_* on
# the apply.sh invocation a few lines below — never `git config user.*` on
# this checkout. A repository-local `.git/config` identity is exactly what
# `field-notes.md` §7 bans (a linked worktree/shared checkout has ONE
# `.git/config`, so a value written here outlives this single-use job and
# clobbers whatever the checkout is left with next) and exactly what
# v2.0.7's own `commit-identity-guard.cjs` hook refuses every subsequent
# commit against — before #405, an ordinary `/sync-instructions` run left a
# consumer checkout it could no longer commit in at all. The values
# themselves are unchanged: the predefined GITLAB_USER_NAME/GITLAB_USER_EMAIL
# of whoever triggered the job, with the same fallback as before for a run
# with neither set (e.g. a local slash-command press outside CI).
GIT_SYNC_AUTHOR_NAME="${GITLAB_USER_NAME:-agent-core sync}"
GIT_SYNC_AUTHOR_EMAIL="${GITLAB_USER_EMAIL:-agent-core-sync@noreply.invalid}"

BEFORE_SHA="$(git rev-parse --verify --quiet "refs/heads/$BRANCH" || git rev-parse HEAD)"

# Captured (not just streamed) so the adoption-notes block apply.sh prints
# between its own stable delimiters (see apply.sh's header, step 6) can be
# scraped below — this job's own log/stdout is still the one place a
# CI-button run (no agent, no human, in the loop at sync time) surfaces the
# full note TEXT, unchanged (see build_adoption_section() a few lines down
# for what actually reaches the bump-MR description instead, since Task
# #641). This still lands the same lines in this job's own log, just after
# apply.sh finishes rather than streamed live. The marker strings are a
# stable cross-file contract, not logic: the range/selection logic itself
# lives once, in apply.sh, per the trampoline contract in its header.
# The awk scraper below relies on apply.sh's own delimiter-collision guard
# (see apply.sh's header, step 6, and its collect_adoption_notes()) to keep
# the block between the markers well-formed — this script does not need its
# own copy of that check. A note whose own text quotes one of the two marker
# strings verbatim would otherwise reach this awk and silently truncate the
# block it builds; apply.sh no longer aborts on that collision (the sync
# commit already landed by the time collect_adoption_notes runs — see its
# header, step 5 vs step 6) — instead it prints a loud OMITTED placeholder
# line between the real markers and returns 0. That placeholder is itself
# ordinary marker-safe content, so this awk scrapes it like any other note
# text — build_adoption_section() below splices IT through unchanged (it
# carries no note body, so no closing-keyword risk), while a genuine
# per-version block is turned into links instead of landing verbatim.
ADOPTION_NOTES_BEGIN_MARKER="=== agent-core adoption notes ==="
ADOPTION_NOTES_END_MARKER="=== end agent-core adoption notes ==="

# Extracts the "vX.Y.Z" token from each per-version header line
# apply.sh's own collect_adoption_notes() prints (its exact construction:
# `echo "**Adoption notes -- $version** (\`adoption/$version.md\`)"`) — never
# re-derives the (PREVIOUS_TAG, TAG] range itself from the manifest/clone the
# way collect_adoption_notes() does, so this script and apply.sh can never
# disagree about which versions are "in range" behind two separate
# version_gt/version_le implementations (Task #641; apply.sh's own marker
# contract is untouched by this change). $1 is the scraped ADOPTION_BLOCK
# text (see the markers above); prints one version per line, oldest-first,
# exactly the order collect_adoption_notes() already produced. Empty output
# means no version header was found at all — either apply.sh's own "No
# adoption notes in (...)" placeholder or its OMITTED delimiter-collision
# warning (see build_adoption_section() below for how each is handled).
extract_adoption_versions() {
  printf '%s\n' "$1" | sed -n 's/^\*\*Adoption notes -- \(v[0-9][0-9.]*\)\*\*.*/\1/p'
}

# Builds the BODY (never the "## Adoption notes for this sync" heading
# itself — same split as ADOPTION_BLOCK/NEW_LAYERS_BLOCK, the caller decides
# whether to print a section at all) of the bump-MR's own adoption-notes
# section from $1 = ADOPTION_BLOCK (apply.sh's scraped stdout, which still
# carries the full note TEXT for this job's own log — see the comment above
# APPLY_OUTPUT) and $2 = the manifest's own source URL (SOURCE_URL, never the
# credentialed AUTH_SOURCE_URL — this text lands in a bump-MR description
# anyone with project access can read).
#
# Never splices a note's own text into the bump-MR description (Task #641,
# parent #639): a note phrased with a GitLab closing keyword ("this release
# closes Issue #615") sitting in the CONSUMER's own MR description gets
# resolved by GitLab against the CONSUMER's own tracker, and mr_merge's
# closing-keyword rule then refuses the merge outright — measured live
# against v2.5.2's own note, consumer bump-MR !126. Instead: one link per
# in-range version, pointing at that version's OWN adoption-note file, AT
# that version's own tag, in the agent-core SOURCE repository — a reader
# opens it there (or reads it inline from this job's own log/stdout above),
# never inline in the description itself. `.git` is stripped off $2 the same
# way a plain browse URL needs it stripped; the link shape is
# <base>/-/blob/<tag>/adoption/<version>.md, <tag> being the version itself
# (every adoption note file is named after, and lives at, its own release
# tag).
#
# The degenerate case — no version header found in $1 at all — is either
# apply.sh's own "No adoption notes in (...)" placeholder or its OMITTED
# delimiter-collision warning (see apply.sh's header, step 6, and its
# collect_adoption_notes()): both are apply.sh's own short informational
# text, never a note's own body, so they carry no closing-keyword risk and
# are spliced through completely unchanged — the visible warning the OMITTED
# case needs stays visible, just never any note text alongside it.
build_adoption_section() {
  local block="$1" source_url="$2" base version versions links
  versions="$(extract_adoption_versions "$block")"
  if [ -z "$versions" ]; then
    printf '%s\n' "$block"
    return 0
  fi
  base="${source_url%.git}"
  links=""
  while IFS= read -r version; do
    [ -n "$version" ] || continue
    links="$links
- [$version]($base/-/blob/$version/adoption/$version.md)"
  done <<< "$versions"
  printf 'This sync carries adoption notes for the version(s) below. Read each one at its own tag (never inlined here — the full text is also in this job'"'"'s own log/output) and decide before merging:\n%s\n' "$links"
}

echo "== running agent-core@$TAG's own tooling/apply.sh =="
APPLY_OUTPUT="$(GIT_AUTHOR_NAME="$GIT_SYNC_AUTHOR_NAME" GIT_AUTHOR_EMAIL="$GIT_SYNC_AUTHOR_EMAIL" \
  GIT_COMMITTER_NAME="$GIT_SYNC_AUTHOR_NAME" GIT_COMMITTER_EMAIL="$GIT_SYNC_AUTHOR_EMAIL" \
  bash "$CLONE_DIR/tooling/apply.sh" --target "$PWD" --tag "$TAG" --source-url "$SOURCE_URL" \
    ${EXPLICIT_LAYERS:+--layers "$EXPLICIT_LAYERS"})"
printf '%s\n' "$APPLY_OUTPUT"

ADOPTION_BLOCK="$(printf '%s\n' "$APPLY_OUTPUT" | awk -v b="$ADOPTION_NOTES_BEGIN_MARKER" -v e="$ADOPTION_NOTES_END_MARKER" '
  $0 == e { flag = 0 }
  flag { print }
  $0 == b { flag = 1 }
')"

# apply.sh's restart notice (its header, step 7): printed only when the sync
# changed the vendored MCP server, hooks or settings.json — files a running
# session never re-reads. Scraped the same way as the adoption block and
# carried into the bump-MR description so whoever merges it sees it. The text
# is apply.sh's own generated prose plus repository paths, never a third
# party's note body, so it is spliced verbatim. Empty = nothing to say.
RESTART_NOTICE_BEGIN_MARKER="=== agent-core restart notice ==="
RESTART_NOTICE_END_MARKER="=== end agent-core restart notice ==="
# Function form so tests/sync-restart-notice.test.sh can extract and run the
# real scrape/composition rather than a copy.
scrape_restart_block() {
  printf '%s\n' "$1" | awk -v b="$RESTART_NOTICE_BEGIN_MARKER" -v e="$RESTART_NOTICE_END_MARKER" '
    $0 == e { flag = 0 }
    flag { print }
    $0 == b { flag = 1 }
  '
}
# $1 = description so far, $2 = scraped block; prints the description with the
# restart section appended, or $1 unchanged when the block is empty.
append_restart_section() {
  if [ -n "$2" ]; then
    printf '%s\n\n## Restart the Claude Code session after merging\n%s\n' "$1" "$2"
  else
    printf '%s\n' "$1"
  fi
}
RESTART_BLOCK="$(scrape_restart_block "$APPLY_OUTPUT")"

AFTER_SHA="$(git rev-parse --verify "refs/heads/$BRANCH")"

if [ "$DRY_RUN" = 1 ]; then
  if [ "$BEFORE_SHA" = "$AFTER_SHA" ]; then
    echo "AGENT_CORE_SYNC_DRY_RUN: already in sync with agent-core@$TAG on $BRANCH — nothing would be pushed."
  else
    echo "AGENT_CORE_SYNC_DRY_RUN: sync landed locally on $BRANCH ($BEFORE_SHA -> $AFTER_SHA)." \
      "Stopping before push/MR (rehearsal mode) — no branch pushed, no merge request opened."
  fi
  exit 0
fi

if [ "$BEFORE_SHA" = "$AFTER_SHA" ]; then
  echo "Already up to date with agent-core@$TAG — nothing to push, nothing to open."
  exit 0
fi

echo "== pushing $BRANCH =="
git push "$CONSUMER_PUSH_URL" "HEAD:refs/heads/$BRANCH"

EXISTING="$(curl_auth --fail -sS \
  --get --data-urlencode "source_branch=$BRANCH" --data-urlencode "state=opened" \
  "$NETWORK_CI_API_V4_URL/projects/$CI_PROJECT_ID/merge_requests")"

if [ "$EXISTING" != "[]" ]; then
  echo "An open MR for $BRANCH already exists — skipping MR creation (idempotent re-press)."
  exit 0
fi

MR_DESC="$(printf '%s\n' \
  "Automated sync from agent-core, opened by the sync-instructions CI job." \
  "" \
  "Pin bump to agent-core@$TAG. Review the diff under .claude/ before merging -" \
  "instructions are never hand-edited in the consumer, see .claude/instructions.yml.")"

# ADOPTION_BLOCK is empty when apply.sh printed no markers at all (a first
# vendor with no previous pin, or an idempotent re-press already caught by
# the BEFORE_SHA/AFTER_SHA check above) — those stay silent here too, exactly
# as apply.sh itself stays silent for them (see its header, step 6). When
# non-empty, build_adoption_section() (defined above, right after the
# ADOPTION_NOTES_*_MARKER assignments) turns it into per-version links rather
# than splicing the raw block — see that function's own header for why
# (Task #641): the note TEXT itself never lands in this description.
if [ -n "$ADOPTION_BLOCK" ]; then
  MR_DESC="$(printf '%s\n\n## Adoption notes for this sync\n%s\n' "$MR_DESC" "$(build_adoption_section "$ADOPTION_BLOCK" "$SOURCE_URL")")"
fi

# RESTART_BLOCK is empty unless the sync changed server/hook/settings files
# (see its scrape above) — silent otherwise, like the blocks around it.
MR_DESC="$(append_restart_section "$MR_DESC" "$RESTART_BLOCK")"

# NEW_LAYERS_BLOCK (Task #139) is empty when discover_new_layers() printed no
# markers at all (no usable baseline, or nothing new in range) — same silent
# posture as ADOPTION_BLOCK above. Spliced as its own section, never merged
# into the adoption-notes one: a new layer is not an adoption note (it has no
# adoption/vX.Y.Z.md entry), it is this feature's own, narrower thing.
if [ -n "$NEW_LAYERS_BLOCK" ]; then
  MR_DESC="$(printf '%s\n\n## New layers available in this sync\n%s\n' "$MR_DESC" "$NEW_LAYERS_BLOCK")"
fi

# Validated here, at the point the script first depends on its value (this
# is also its first reference anywhere in the script — see the echo right
# below) — well before the node/curl call further down that would otherwise
# embed a corrupted value in the MR request body (Task #150).
assert_pure_ascii "CI_DEFAULT_BRANCH" "$CI_DEFAULT_BRANCH"

# $MR_DESC is fed to `node` on STDIN ONLY — never argv, never an env var —
# because it can still carry non-ASCII text (this project's own English
# language contract does not bind agent-core's own source-URL host name, a
# layer name, or a future addition to this composition — never an adoption
# note's own prose any more, since build_adoption_section() above stopped
# splicing that in, Task #641), and on a Windows host BOTH argv and the
# environment block cross
# the same ANSI-transcoding boundary when a native process is spawned from
# Git Bash, corrupting UTF-8 before GitLab ever sees it (the
# argv-boundary trap named in this script's own header) — that rules out
# both description=$MR_DESC and an env-var handoff equally. A POSIX temp path
# (the earlier MR_DESC_FILE/mktemp idiom, description@<file>) does not work
# either: Git Bash's mktemp returns a path inside MSYS's virtual mount
# namespace that the actually-invoked native curl.exe cannot open — exit 26,
# no MR created (Task #131). `node` here builds the WHOLE MR request body —
# source_branch, target_branch and title, read from its own environment
# (MR_SOURCE_BRANCH/MR_TARGET_BRANCH/MR_TITLE, set below) — plus the fixed
# remove_source_branch literal and the stdin-read description — as one JSON
# document. The three env-read fields are pure printable ASCII — the same
# precondition the file header states for the curl/git argv boundary, now
# ENFORCED via assert_pure_ascii() (Task #150) rather than merely assumed:
# MR_SOURCE_BRANCH ($BRANCH) and MR_TITLE (built from $TAG just below) are
# both covered by the $TAG check run right after $TAG is resolved, further
# up this file; MR_TARGET_BRANCH ($CI_DEFAULT_BRANCH) is checked immediately
# above this comment block, at the point the script first depends on its
# value — before the env handoff to node crosses that exact transcoding
# boundary the header names, which is precisely why the check runs there and
# not after. remove_source_branch never
# crosses that boundary at all — it is a hardcoded JS `true` literal, never
# read from process.env, so the ASCII question does not arise for it. That
# document is then piped into curl's OWN stdin, never a temp file, via
# `--data-binary @-`
# with `Content-Type: application/json`. This replaces the earlier
# `--data-urlencode "description@-"` call (Task #131), whose comment here
# claimed `@-` "sidesteps both traps at once ... on every platform" without
# ever verifying that on the platform it names — false there (Task #146:
# `curl: option --data-urlencode: error encountered when reading a file`,
# exit 26, on a consumer's Windows 11 + Git Bash host). `--data-binary @-` is
# the stdin form actually verified working on that platform: live, on the
# authoring lab's own Windows 11 + Git Bash host (mingw64 curl 8.7.1,
# x86_64-w64-mingw32), a scratch GitLab issue was created through this exact
# node-JSON + `curl --data-binary @-` shape with a description carrying an em
# dash and Cyrillic text, fetched back and decoded explicitly as UTF-8
# (the same hint), matched byte-for-byte, then the scratch issue was
# deleted (Task #147).
echo "== opening bump-MR $BRANCH -> $CI_DEFAULT_BRANCH =="
MR_BODY_JSON="$(printf '%s' "$MR_DESC" \
  | MR_SOURCE_BRANCH="$BRANCH" \
    MR_TARGET_BRANCH="$CI_DEFAULT_BRANCH" \
    MR_TITLE="chore: sync agent-core instructions to $TAG" \
    node -e '
      let description = "";
      process.stdin.setEncoding("utf8");
      process.stdin.on("data", (chunk) => { description += chunk; });
      process.stdin.on("end", () => {
        process.stdout.write(JSON.stringify({
          source_branch: process.env.MR_SOURCE_BRANCH,
          target_branch: process.env.MR_TARGET_BRANCH,
          title: process.env.MR_TITLE,
          description,
          remove_source_branch: true,
        }));
      });
    ')"
# The PAT still never touches argv here (field-notes.md §7) — but this call's
# own JSON body already occupies stdin (`--data-binary @-`, the mechanism
# above's own comment traces back to Task #131/#146/#147), so `curl_auth()`'s
# stdin-borne config cannot also be used for this one call. The header goes
# into its own small file instead, inside $CLONE_DIR (already `mktemp -d`,
# already cleaned up by this script's own EXIT trap) — verified empirically
# on this platform (see curl_auth()'s own comment above) that curl opens a
# `mktemp`-produced path here without incident; the request BODY stays on
# stdin, untouched.
MR_POST_AUTH_CFG="$CLONE_DIR/mr-post-auth.cfg"
printf 'header = "PRIVATE-TOKEN: %s"\nheader = "Content-Type: application/json"\n' "$AGENT_CORE_SYNC_TOKEN" > "$MR_POST_AUTH_CFG"
printf '%s' "$MR_BODY_JSON" | curl -K "$MR_POST_AUTH_CFG" --fail -sS -X POST \
  --data-binary @- \
  "$NETWORK_CI_API_V4_URL/projects/$CI_PROJECT_ID/merge_requests" >/dev/null

echo "Opened bump-MR: $BRANCH -> $CI_DEFAULT_BRANCH"
}

main "$@"; exit $?

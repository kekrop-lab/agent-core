---
description: Sync this working copy's vendored agent-core instructions to the latest (or a given) tag, locally — the working-copy counterpart of the sync-instructions CI button.
argument-hint: [tag] [--layers <set>]
---

# /sync-instructions

The local counterpart of the `sync-instructions` CI button. Same job, run from an
open Claude Code session instead of pressed in the GitLab UI: useful when you don't want to wait for
a pipeline, or the project has no runner. **Zero logic fork** — this command synthesizes the
CI-shaped environment `.claude/tooling/sync-instructions.sh` expects and then runs that **same,
unchanged** vendored script. It never re-implements the sync/apply/vendoring logic itself; any flag
or fix that script grows reaches both entry points for free (the trampoline contract, documented in
`.claude/tooling/apply.sh`'s own header).

## Preconditions

* This working copy is an agent-core consumer that has already vendored the `tooling` layer (i.e.
  `.claude/tooling/sync-instructions.sh` exists — it was put there by an earlier `bootstrap.sh`/sync
  with `tooling` in `--layers`). If it is missing, bootstrap first; this command does not do a first
  vendor.
* The working tree is **clean**, untracked files included. `sync-instructions.sh` refuses a dirty tree and
  **switches branches** (to `chore/agent-core-<tag>`) — commit first or `git stash push -u`, and expect to end up on
  that branch when this finishes. Whatever you have checked out, a new bump branch starts at the tip of
  the default branch of `origin`; an unfinished one of the same tag is continued, and a finished one (the
  default branch's history already holds it) starts anew. No other local branch is moved, and a switch
  that would overwrite an ignored file is refused. So is one that would turn an ignored file into an
  untracked one, a bump branch that another worktree holds, an unfinished merge, rebase, cherry-pick or
  revert, and a sync path hidden from git (sparse checkout, `skip-worktree`, `assume-unchanged`). The bump
  commit holds only what the vendoring wrote; a submodule that only lags behind is left alone. A failure
  before the commit removes what the vendoring wrote and returns to where you stood (a path it cannot put
  back is named), a later one names the way back. Never discard the whole tree to get there.
* A GitLab token for this project's host, with `api` + `write_repository` scopes, is available to
  `.claude/tooling/sync-instructions.sh` **itself** — the script resolves it, this command never
  does. It tries, in order: the `AGENT_CORE_SYNC_TOKEN` environment variable (already exported in
  this shell, if you have one), then a PAT file at
  `<main-worktree-root>/.claude/secrets/gitlab/architect.pat`, falling back to `agent.pat`. If
  neither is available, the script fails with a clear message naming both — set up one of them
  first. Never `glab auth login` / `glab config set token`: that writes the shared, user-global
  `glab` config and silently swaps the identity every other concurrent session's `glab` calls run
  under (`field-notes.md#token-and-identity-discipline`). The commit identity is the inline `GIT_AUTHOR_NAME` /
  `GIT_AUTHOR_EMAIL` pair when both are exported, otherwise the identity section 7 of
  `.claude/project_params.md` declares (the DevOps row, or the single row in solo mode), otherwise this
  working copy's `git config user.name` / `user.email`; step 2 refuses when none yields both, or when an exported committer pair differs from
  the resolved author.

## What it does

Run the following via the Bash tool, from anywhere inside this working copy, exactly as written
(substitute nothing by hand — the optional arguments below are filled in automatically):

```bash
set -euo pipefail

# Pin cwd to the repo root: every relative path below, and inside
# sync-instructions.sh itself, is resolved against it.
cd "$(git rev-parse --show-toplevel)"

# --- 0. Preconditions ----------------------------------------------------
[ -f .claude/tooling/sync-instructions.sh ] || {
  echo "ERROR: .claude/tooling/sync-instructions.sh not found." >&2
  echo "       This working copy has not vendored the 'tooling' layer yet — run" >&2
  echo "       bootstrap.sh (or an existing sync) with --layers including 'tooling' first." >&2
  exit 1
}

# --- 1. CI-shaped environment, derived from THIS working copy's own `origin`
#        remote via `git` — the one binary a gitlab-fence hook, where
#        adopted, never denies (`field-notes.md`'s "Carve-out: git, and only
#        git"). No AGENT_CORE_CI_SERVER_URL override: unlike a CI job running
#        inside a docker container, this session talks to the real,
#        externally-reachable GitLab host directly, same as CI_SERVER_URL
#        derived below. The local credential is NOT resolved here at all —
#        `.claude/tooling/sync-instructions.sh` (step 4 below) resolves its
#        own token itself when AGENT_CORE_SYNC_TOKEN is unset (see
#        "Preconditions" above). -------------------------------------------
REMOTE_URL="$(git remote get-url origin)"

# Supports the two remote shapes this project's own `origin` can name:
# https://host[:port]/path.git (or bare http://), and the two SSH spellings
# — ssh://git@host[:port]/path.git and the SCP-like git@host:path.git. GitLab's
# REST/web endpoints are always http(s), never ssh, so an SSH remote is
# translated to an https:// base regardless of which SSH spelling it used.
# Any other shape is a loud failure, never a silent guess.
case "$REMOTE_URL" in
  https://* | http://*)
    SCHEME="${REMOTE_URL%%://*}"
    AUTHORITY_AND_PATH="${REMOTE_URL#*://}"
    AUTHORITY_AND_PATH="${AUTHORITY_AND_PATH#*@}" # strip userinfo, if any
    ;;
  ssh://*)
    SCHEME="https"
    AUTHORITY_AND_PATH="${REMOTE_URL#ssh://}"
    AUTHORITY_AND_PATH="${AUTHORITY_AND_PATH#*@}"
    ;;
  git@*)
    SCHEME="https"
    AUTHORITY_AND_PATH="${REMOTE_URL#git@}"
    AUTHORITY_AND_PATH="${AUTHORITY_AND_PATH/:/\/}" # host:path -> host/path
    ;;
  *)
    echo "ERROR: unsupported 'origin' remote URL shape: $REMOTE_URL" >&2
    echo "       Supported: https://host[:port]/path.git, ssh://git@host[:port]/path.git," >&2
    echo "       git@host:path.git. Anything else needs this command taught its shape first." >&2
    exit 1
    ;;
esac

CI_SERVER_HOST="${AUTHORITY_AND_PATH%%/*}"
CI_PROJECT_PATH="${AUTHORITY_AND_PATH#*/}"
CI_PROJECT_PATH="${CI_PROJECT_PATH%.git}"
[ -n "$CI_SERVER_HOST" ] && [ -n "$CI_PROJECT_PATH" ] || {
  echo "ERROR: could not split host/path out of 'origin' remote URL: $REMOTE_URL" >&2
  exit 1
}

CI_SERVER_URL="$SCHEME://$CI_SERVER_HOST"
CI_API_V4_URL="$CI_SERVER_URL/api/v4"

# GitLab's REST API takes a URL-encoded path_with_namespace everywhere `:id`
# normally goes — sync-instructions.sh interpolates CI_PROJECT_ID directly
# into a URL with no further encoding of its own, so it must already be
# percent-encoded here (in particular every '/' as %2F). No numeric project
# id is ever looked up.
CI_PROJECT_ID="$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$CI_PROJECT_PATH")"

# CI_DEFAULT_BRANCH — never a silent "master" guess. refs/remotes/origin/HEAD
# is set by `git clone` (and by `git remote set-head origin -a`); if it is
# absent, fail loudly rather than assume.
CI_DEFAULT_BRANCH="$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null)" || {
  echo "ERROR: refs/remotes/origin/HEAD is not set — cannot determine the default branch" >&2
  echo "       without guessing. Run: git remote set-head origin -a" >&2
  echo "       (or -b <branch> to set it explicitly), then re-run this command." >&2
  exit 1
}
CI_DEFAULT_BRANCH="${CI_DEFAULT_BRANCH#origin/}"

export CI_SERVER_URL CI_API_V4_URL CI_PROJECT_ID CI_PROJECT_PATH CI_DEFAULT_BRANCH

# --- 2. Commit identity — ONE identity for author and committer, resolved in
#        this order: (1) the inline GIT_AUTHOR_NAME/GIT_AUTHOR_EMAIL pair (the
#        role identity a session exports per command) when both are set and
#        non-empty; (2) the identity section 7 of .claude/project_params.md
#        declares, read through the vendored hook library identity-table.cjs
#        (the DevOps row in per-role mode, the single filled row in solo mode);
#        (3) only when section 7 yields no filled identity, `git config
#        user.name/user.email`, so a working copy with no filled section 7 keeps
#        working. sync-instructions.sh passes the result inline to apply.sh's
#        commit and never writes git config. ----------------------------------
if [ -n "${GIT_AUTHOR_NAME:-}" ] || [ -n "${GIT_AUTHOR_EMAIL:-}" ]; then
  # Half a pair is refused, never completed from another source: that would
  # mix two identities into one commit.
  [ -n "${GIT_AUTHOR_NAME:-}" ] || {
    echo "ERROR: GIT_AUTHOR_EMAIL is set but GIT_AUTHOR_NAME is missing or empty." >&2
    echo "       Export both GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL, or neither." >&2
    exit 1
  }
  [ -n "${GIT_AUTHOR_EMAIL:-}" ] || {
    echo "ERROR: GIT_AUTHOR_NAME is set but GIT_AUTHOR_EMAIL is missing or empty." >&2
    echo "       Export both GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL, or neither." >&2
    exit 1
  }
  GITLAB_USER_NAME="$GIT_AUTHOR_NAME"
  GITLAB_USER_EMAIL="$GIT_AUTHOR_EMAIL"
else
  # Any failure here (no node, no reader, no section 7) yields an empty result
  # that falls through to git config: section 7 is optional for a consumer.
  # The reader skips unfilled <...> rows; two lines out: username, e-mail.
  SECTION7_IDENTITY="$(node -e '
    const t = require(require("path").resolve(".claude/tooling/hooks/identity-table.cjs"));
    const p = t.loadIdentityTable(process.cwd());
    // The single filled row counts in solo mode only: in per-role mode an
    // unfilled DevOps row must not hand the commit to whichever other role is filled.
    const txt = require("fs").readFileSync(".claude/project_params.md", "utf8");
    const head = /^##\s+7\./m.exec(txt);
    const solo = /\*\*Mode:\*\*\s*`?solo/i.test(head ? txt.slice(head.index).split(/\n##\s+\d/)[0] : "");
    const d = p.find((e) => e.role === "devops") || (solo && p.length === 1 ? p[0] : null);
    if (d) process.stdout.write(d.username + "\n" + d.email);
  ' 2>/dev/null || true)"
  GITLAB_USER_NAME="${SECTION7_IDENTITY%%$'\n'*}"
  GITLAB_USER_EMAIL=""
  case "$SECTION7_IDENTITY" in *$'\n'*) GITLAB_USER_EMAIL="${SECTION7_IDENTITY#*$'\n'}" ;; esac
  if [ -z "$GITLAB_USER_NAME" ] || [ -z "$GITLAB_USER_EMAIL" ]; then
    GITLAB_USER_NAME="$(git config user.name || true)"
    GITLAB_USER_EMAIL="$(git config user.email || true)"
  fi
  [ -n "$GITLAB_USER_NAME" ] && [ -n "$GITLAB_USER_EMAIL" ] || {
    echo "ERROR: no commit identity found. No source yields both a name and an e-mail:" >&2
    echo "       1. the inline GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL environment variables" >&2
    echo "       2. the identity section 7 of .claude/project_params.md declares" >&2
    echo "       3. git config user.name / user.email in this working copy" >&2
    echo "       Export GIT_AUTHOR_NAME and GIT_AUTHOR_EMAIL, or:" >&2
    echo "       git config user.name \"Your Name\" && git config user.email you@example.com" >&2
    exit 1
  }
fi
# The sync commit has a single identity: an exported committer pair that
# differs from it would be silently dropped, so refuse instead.
if { [ -n "${GIT_COMMITTER_NAME:-}" ] && [ "$GIT_COMMITTER_NAME" != "$GITLAB_USER_NAME" ]; } ||
   { [ -n "${GIT_COMMITTER_EMAIL:-}" ] && [ "$GIT_COMMITTER_EMAIL" != "$GITLAB_USER_EMAIL" ]; }; then
  echo "ERROR: the committer identity differs from the author identity; the sync commit uses one." >&2
  echo "       author:    $GITLAB_USER_NAME <$GITLAB_USER_EMAIL>" >&2
  echo "       committer: ${GIT_COMMITTER_NAME:-<unset>} <${GIT_COMMITTER_EMAIL:-<unset>}>" >&2
  echo "       Make the two pairs equal or unset GIT_COMMITTER_NAME/GIT_COMMITTER_EMAIL." >&2
  exit 1
fi
export GITLAB_USER_NAME GITLAB_USER_EMAIL

# --- 3. Optional arguments: a tag override (otherwise sync-instructions.sh
#        resolves the latest release tag, vX.Y.Z, itself) and an explicit
#        full layer set, `--layers core,tooling,stack/java` — same syntax as
#        bootstrap.sh. The set is passed on as AGENT_CORE_LAYERS, the same
#        variable the CI button reads. -----------------------------------------
TAG_ARG=""
LAYERS_ARG=""
set -- $ARGUMENTS
while [ $# -gt 0 ]; do
  case "$1" in
    --layers)
      [ $# -ge 2 ] || { echo "ERROR: --layers needs a value, e.g. --layers core,tooling,stack/java" >&2; exit 1; }
      LAYERS_ARG="$2"; shift 2 ;;
    --layers=*) LAYERS_ARG="${1#--layers=}"; shift ;;
    -*) echo "ERROR: unknown option '$1' (accepted: [tag] [--layers <set>])" >&2; exit 1 ;;
    *) TAG_ARG="$1"; shift ;;
  esac
done
if [ -n "$TAG_ARG" ]; then export AGENT_CORE_TAG="$TAG_ARG"; fi
if [ -n "$LAYERS_ARG" ]; then export AGENT_CORE_LAYERS="$LAYERS_ARG"; fi

# --- 4. Run the SAME, UNCHANGED script the CI button runs. Zero logic fork. -
#        This is also where a token, if AGENT_CORE_SYNC_TOKEN is unset, gets
#        resolved from a PAT file — inside the script itself (see
#        "Preconditions" above and this script's own header, "Credentials"). -
bash .claude/tooling/sync-instructions.sh
```

## After it runs

### Adoption notes — if present

If the sync range includes adoption notes (one or more versions with changes requiring your decision),
they are printed above between `=== agent-core adoption notes ===` and `=== end agent-core adoption
notes ===` markers. Each note is normally prefixed with `**Adoption notes -- vX.Y.Z**` and contains sections
describing what changed, who it affects, what you can decide, and what happens if you skip it. If a
version's adoption-notes file contains a line identical to the delimiter marker itself, you will see
instead a one-line `... OMITTED: ...` placeholder indicating that the notes for that range could not be
safely included (see the sync log detail); consult `adoption/vX.Y.Z.md` directly in the agent-core
source to see what you need to decide.

**Read each adoption note carefully.** For each item:
* If "What happens if it is ignored" says "nothing changes" or equivalent, you can safely skip acting on it.
* If it describes a choice (e.g. a hook to fill in, a setting to add), decide whether your project needs
  it. The note tells you exactly what to do.
* **No adoption notes means nothing in this range requires a decision** — the sync is mechanical only.

You must review and make decisions on all adoption items **before merging the bump-MR** — once it merges,
the decisions are already in the default branch and changes are harder to reason about.

**The bump-MR's own description never carries the note text itself** — only a link per in-range version,
pointing at its own `adoption/vX.Y.Z.md` at that version's tag in the agent-core source repository (or,
for the OMITTED case, the same one-line placeholder named above). Read the full text from this command's
own output above, or from that link — never expect it inline in the MR you review in GitLab.

### Adopting a layer in the same sync — `--layers`

`--layers <set>` takes the **full** layer set you want after the sync, in the same syntax as
`bootstrap.sh --layers` (for example `/sync-instructions --layers core,tooling,stack/java`). The
re-vendor runs with that set, so a newly adopted layer and the project files it seeds land in the one
bump commit, with no separate `bootstrap.sh` run. Without the argument the sync keeps the layer set your
`.claude/instructions.yml` records, as before. A set that leaves out a layer you already vendor is
refused before anything is written, with the missing layer named: a sync never removes a layer. The CI
button takes the same set from the `AGENT_CORE_LAYERS` pipeline variable. When both the `--layers`
argument and an `AGENT_CORE_LAYERS` variable already exported in your shell are present, the argument
wins. A layer name the target tag does not ship is refused before the working copy is touched. The `--layers` argument is read by the
sync script already vendored in this working copy, so it takes effect from the sync after the one that
brought that script in. On that first sync to the release that ships the argument, use the variable
instead: `AGENT_CORE_LAYERS=<set>` exported in your shell (or set on the CI button) is read by the
target tag's own `apply.sh`, which applies the same refusals (a dropped layer, a layer the tag does not
ship) before anything is written.

### New layers — if present

If a layer became available somewhere in the sync range and this working copy has not vendored it, and
had not vendored it before that range began either, it is printed above between `=== agent-core new
layers ===` and `=== end agent-core new layers ===` markers — one `**New layer -- <name>**` section per
layer, naming the tag it first appeared at and carrying the exact `/sync-instructions --layers ...`
argument that adopts it (your full existing layer set with the new one added — `--layers` is a **set**,
not an addition, so the printed value is already complete; a value that leaves out a layer you already
vendor is refused, never applied). A layer that you named in an explicit `--layers` on this very run is
adopted, not reported.

**A layer you already had the option to vendor and did not take is never reported again** — only a layer
that is genuinely new since your last sync appears here. Seeing nothing between these markers does not
mean no optional layers exist; it means none of them are *new*.

**This command never adopts a reported layer on its own.** Presenting the option and letting you decide
is the whole point — read what the layer is for (the layer's own `README.md`, e.g. `stack/java/README.md`), then run
`/sync-instructions --layers <the printed set>` yourself, in a separate step, only if you want it.

You must review any reported new layer **before merging the bump-MR**, same as an adoption note — once it
merges, the decision has already been skipped past rather than made.

### A tag the default branch has left — if present

When the default branch recorded the tag being synced before and records another one now (a reverted
bump, or a sync back to an older tag), the output carries a block between `=== agent-core left tag ===`
and `=== end agent-core left tag ===`: the tag it records now and the commit that took this one away. The
description of a merge request the run opens carries the same. Nothing is refused, but somebody left
that version on purpose: **look at that commit before merging**. A last line of the block, when present,
says the run continued an existing bump branch and how to repair a conflicting merge request.

### Results

**If the script's output carries a "RESTART THE CLAUDE CODE SESSION" notice** (printed when the sync
changed the MCP server, the hooks, `settings.json` or `.mcp.json`), exit this session and start a new one before relying
on the new behaviour — the running session keeps the old code until then. This applies whether adoption
notes are present or not.

* **Already up to date** — the default branch already has the sync and records the tag: the script exits
  0 having pushed and opened nothing; your working copy is left on `chore/agent-core-<tag>`. Nothing to
  review.
* **Non-zero exit because the bump branch cannot bring the tag** — an unfinished `chore/agent-core-<tag>`
  would merge cleanly and leave another tag recorded. Nothing is pushed or opened. Save any commits of
  yours you want to keep, delete or rename the branch, locally and on the remote, and run the command
  again.
* **Non-zero exit** — no merge request was opened by this run; the output says why, with the HTTP status
  and body of a refusal by GitLab. If the branch is already pushed (including the case where GitLab did
  not show it within `AGENT_CORE_SYNC_BRANCH_WAIT_SECONDS`, default 60), run the same command again: the
  second run opens the missing merge request, with the same notes, restart notice and new layers.
* **A merge request is already open** — no second one is made; its description is left as it is. The
  notes, restart notice and new layers are printed again above, and the two cases below apply to it.
* **New sync with no adoption notes and no new layers** — a bump-MR was opened, `chore/agent-core-<tag>`
  → the default branch. **Review its diff under `.claude/` before merging** — instructions are never
  hand-edited in a consumer, only synced (see `.claude/instructions.yml`). This command never merges the
  MR for you. For a variant that also merges it and returns the working copy to the default branch, see
  `/sync-instructions-turnkey`.
* **New sync with adoption notes and/or new layers** — a bump-MR was opened with adoption notes and/or a
  new-layer report printed above. Read them (required, see "Adoption notes — if present" and "New layers
  — if present" above), make your decisions, review the diff under `.claude/`, then manually merge the MR
  in GitLab. Use `/sync-instructions-turnkey` if you want a variant that surfaces both and merges all in
  one step.

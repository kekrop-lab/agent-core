---
description: Sync this working copy's vendored agent-core instructions to the latest (or a given) tag, locally — the working-copy counterpart of the sync-instructions CI button.
argument-hint: [tag]
---
<!-- VENDORED from agent-core@v1.15.2 — do not edit here; open a task in agent-core -->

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
* The working tree is **clean**. `tooling/apply.sh` (called by `sync-instructions.sh`) refuses a
  dirty tree and **switches branches** (to `chore/agent-core-<tag>`, created off current HEAD) —
  commit or stash first, and expect to end up on that branch when this finishes.
* You have a GitLab token for this project's host with `api` + `write_repository` scopes, **supplied
  inline in the same shell invocation** as `AGENT_CORE_SYNC_TOKEN` or `GITLAB_TOKEN` — never via
  `glab auth login` or `glab config set token` (see `field-notes.md` §6 for why). Ambient `glab`
  authentication, if configured in the shared, user-global glab config, is a fallback; the expected
  setup is always inline. Your own git identity is also configured in this working copy (`git config
  user.name` / `user.email`) — both are read below, never left to a generic placeholder.

## What it does

Run the following via the Bash tool, from anywhere inside this working copy, exactly as written
(substitute nothing by hand — the optional tag argument below is filled in automatically):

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

if [ -n "$(git status --porcelain)" ]; then
  echo "ERROR: working tree is not clean." >&2
  echo "       tooling/apply.sh (called by sync-instructions.sh) refuses a dirty tree — it" >&2
  echo "       also switches branches (to chore/agent-core-<tag>). Commit or stash first." >&2
  exit 1
fi

# --- 1. Local credential — YOUR personal token, never the CI-only group
#        variable (AGENT_CORE_SYNC_TOKEN as a CI/CD variable is scoped to
#        pipelines; using it here would be reading a secret this session has
#        no business touching). Needs api + write_repository scopes. -------
if [ -z "${AGENT_CORE_SYNC_TOKEN:-}" ]; then
  if [ -n "${GITLAB_TOKEN:-}" ]; then
    AGENT_CORE_SYNC_TOKEN="$GITLAB_TOKEN"
  else
    TOKEN_LINE="$(glab auth status --show-token 2>&1 | grep -m1 'Token found:' || true)"
    AGENT_CORE_SYNC_TOKEN="$(printf '%s' "${TOKEN_LINE#*Token found: }" | tr -d '\r\n')"
  fi
fi
[ -n "$AGENT_CORE_SYNC_TOKEN" ] || {
  echo "ERROR: no local GitLab token found." >&2
  echo "       Export AGENT_CORE_SYNC_TOKEN or GITLAB_TOKEN yourself, inline in the same shell" >&2
  echo "       invocation that runs this command. This is YOUR personal token (api +" >&2
  echo "       write_repository scopes) — never the CI-only group variable of the same name," >&2
  echo "       and never 'glab auth login'/'glab config set token': that writes the shared," >&2
  echo "       user-global glab config and silently swaps the identity every other concurrent" >&2
  echo "       session's glab calls run under (field-notes.md §6)." >&2
  exit 1
}
export AGENT_CORE_SYNC_TOKEN

# --- 2. CI-shaped environment, derived from THIS working copy's own remote
#        via glab (glab resolves the host/project from cwd — field-notes.md
#        §6). No AGENT_CORE_CI_SERVER_URL override: unlike a CI job running
#        inside a docker container, this session talks to the real,
#        externally-reachable GitLab host directly, same as CI_SERVER_URL
#        derived below. -----------------------------------------------------
PROJECT_JSON="$(glab api "projects/:id")" || {
  echo "ERROR: 'glab api projects/:id' failed — did you export GITLAB_TOKEN?" >&2
  echo "       The script accepts AGENT_CORE_SYNC_TOKEN for the sync operation, but glab" >&2
  echo "       reads GITLAB_TOKEN specifically for its API calls. Export GITLAB_TOKEN inline" >&2
  echo "       in the same shell invocation as this command." >&2
  exit 1
}

DERIVED="$(node -e '
  const data = JSON.parse(require("fs").readFileSync(0, "utf8"));
  const serverUrl = data.web_url.slice(0, data.web_url.length - data.path_with_namespace.length - 1);
  const out = {
    CI_SERVER_URL: serverUrl,
    CI_API_V4_URL: serverUrl + "/api/v4",
    CI_PROJECT_ID: String(data.id),
    CI_PROJECT_PATH: data.path_with_namespace,
    CI_DEFAULT_BRANCH: data.default_branch,
  };
  for (const [k, v] of Object.entries(out)) process.stdout.write(k + "=" + v + "\n");
' <<< "$PROJECT_JSON")"

while IFS='=' read -r key value; do
  [ -n "$key" ] || continue
  export "$key=$value"
done <<< "$DERIVED"

# --- 3. Commit identity — preserve YOUR OWN identity. sync-instructions.sh
#        unconditionally sets user.name/user.email on this checkout from
#        GITLAB_USER_NAME/GITLAB_USER_EMAIL (falling back to a generic
#        "agent-core sync" placeholder when unset) — harmless in a CI job's
#        throwaway container, but would silently overwrite your real git
#        identity in THIS persistent working copy if left unset here. ------
GITLAB_USER_NAME="$(git config user.name || true)"
GITLAB_USER_EMAIL="$(git config user.email || true)"
[ -n "$GITLAB_USER_NAME" ] && [ -n "$GITLAB_USER_EMAIL" ] || {
  echo "ERROR: git user.name/user.email are not configured in this working copy." >&2
  echo "       git config user.name \"Your Name\" && git config user.email you@example.com" >&2
  exit 1
}
export GITLAB_USER_NAME GITLAB_USER_EMAIL

# --- 4. Optional tag override — otherwise sync-instructions.sh resolves the
#        latest release tag (vX.Y.Z) itself. --------------------------------
TAG_ARG="$ARGUMENTS"
[ -n "$TAG_ARG" ] && export AGENT_CORE_TAG="$TAG_ARG"

# --- 5. Run the SAME, UNCHANGED script the CI button runs. Zero logic fork. -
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

### Results

* **Already up to date** — the script exits 0 having pushed and opened nothing; your working copy is
  left on `chore/agent-core-<tag>` (a re-press for the same tag is idempotent, same as the CI button —
  see `tooling/sync-instructions.sh`'s own header). No adoption notes to review (already at that tag).
* **New sync with no adoption notes** — a bump-MR was opened, `chore/agent-core-<tag>` → the default branch.
  **Review its diff under `.claude/` before merging** — instructions are never hand-edited in a consumer, only
  synced (see `.claude/instructions.yml`). This command never merges the MR for you. For a variant
  that also merges it and returns the working copy to the default branch, see
  `/sync-instructions-turnkey`.
* **New sync with adoption notes** — a bump-MR was opened with adoption notes printed above. Read them
  (required, see "Adoption notes — if present" above), make your decisions, review the diff under
  `.claude/`, then manually merge the MR in GitLab. Use `/sync-instructions-turnkey` if you want a variant
  that surfaces adoption notes and merges all in one step.

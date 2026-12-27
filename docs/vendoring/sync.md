### VEN-SYNC-1 — A consumer's sync entry points are trampolines into the apply.sh of the tag being applied
- **kind:** info

`bootstrap.sh` is the low-level engine; a consumer invokes `tooling/apply.sh` from a clone of this repository checked out at the target tag (`git clone --depth 1 --branch "$TAG" <url> <dir>`, then `<dir>/tooling/apply.sh --target "$PWD" --tag "$TAG"`).
A consumer carries no sync logic of its own, only 3-5 line trampolines, so the logic for tag X ships with tag X: no self-update problem, no manifest-format migration to negotiate, no fork between the CI job and the slash command.

### VEN-SYNC-2 — apply.sh works on a branch named chore/agent-core-<tag> and needs a clean working tree
- **kind:** req

`tooling/apply.sh --target <repo> --tag <tag> [--layers ...] [--source ...] [--source-url ...]` resolves the layer set (`--layers`, else the manifest's `# layers:` line) and switches the target to branch `chore/agent-core-<tag>`, created off the current HEAD if absent.
The target's working tree must be clean, so the resulting commit is the sync and nothing else.

### VEN-SYNC-3 — apply.sh delegates vendoring, self-checks, commits, and never pushes or opens a merge request
- **kind:** req

It delegates vendoring and CI/settings wiring to `bootstrap.sh` (never re-implementing them), then runs the freshly vendored drift guard on the result, then commits with an English message recording the pin bump and the layer set.
It does not push and does not open a merge request: those belong to the entry points that own the credentials and the review flow, so running it locally has no side effect outside the target working copy.

### VEN-SYNC-4 — The drift guard fails on a hash mismatch, an orphan file or a hand-edited vendored file
- **kind:** req
- **depends:** VEN-PFILE-6, TOOL-ROOT-11, TOOL-ROOT-15, VEN-ROW-6

`tooling/instructions-drift.sh` verifies every manifest hash with `sha256sum -c --strict` and diffs the vendored file set on disk against the manifest's file list, enumerated with `git ls-files`, never a filesystem walk.
A path under `.claude/` that is project-owned is not part of the diff: the fixed project-owned set, the seeded files, the files that selected layers declare (VEN-PFILE-6) and a consumer's own mod folders (VEN-ROW-6); an extra file beyond those is drift. `.claude/project-layout.json` is project-owned and never an extra file (TOOL-ROOT-11), and the guard also compares it with the `# app-root:` line of the manifest (TOOL-ROOT-15).
It is self-contained (`sh`, coreutils, `awk`, `git`; no network, no `yq`, no `python`) and refuses loudly up front if `git` is missing or the working directory is not a git checkout.

### VEN-SYNC-5 — The drift guard runs from the vendored copy in a consumer and from source in agent-core
- **kind:** info

A consumer runs `sh .claude/tooling/instructions-drift.sh`, wired by the managed block. agent-core itself runs `sh tooling/instructions-drift.sh` from source, its own `.claude/` being vendored from an older pinned tag.

### VEN-SYNC-6 — The nine node-only layer jobs run on the base image and install nothing
- **kind:** info
- **depends:** TOOL-IMG-2, TOOL-IMG-6, TOOL-IMG-14

The nine node-only layer jobs (`docs-facts-check`, `docs-linked-fetch`, `docs-linked-compare`, `docs-linked-compare-release`, `ui-linkage-check`, `ui-locale-check`, `ui-structure-check`, `requirements-change-gate`, `tooling-weakened-tests`) have `image: $AGENT_CORE_BASE_IMAGE` (TOOL-IMG-6), the same in each layer fragment (checked mechanically), and run no `apk add`: Node and `git` are in the base image (TOOL-IMG-2).
Each of them `needs:` the base-image build job (TOOL-IMG-14). A consumer that wants another image sets the variable once, for every job that uses it.

### VEN-SYNC-17 — The two bootstrap-generated CI jobs run on the base image of the consumer's own registry, which a consumer can replace through one variable
- **kind:** info
- **depends:** TOOL-IMG-2, TOOL-IMG-6, TOOL-IMG-8, TOOL-IMG-14

The two jobs `bootstrap.sh` generates, `instructions-drift` and `sync-instructions`, run on `$AGENT_CORE_BASE_IMAGE` (TOOL-IMG-6). The image is the one the consumer's own pipeline built (TOOL-IMG-8), and both jobs `need:` its build job (TOOL-IMG-14). A consumer that wants another image points the variable at an image of its own that holds the packages the two script headers declare.
`instructions-drift` needs `coreutils` for GNU `sha256sum -c --strict`, which busybox lacks; the base image carries no `diffutils`, because busybox `diff` produces a correct unified diff. `sync-instructions` needs `bash git coreutils nodejs curl` (node because `apply.sh` and `bootstrap.sh` wire the hooks on every run); it calls only `git diff`.

### VEN-SYNC-7 — The sync button resolves the tag and the layer set and reads the source URL from the manifest
- **kind:** req

`sync-instructions` (`when: manual`, vendored `tooling/sync-instructions.sh`) takes the tag from the `AGENT_CORE_TAG` pipeline variable, else the latest agent-core tag (`git ls-remote --tags` plus version sort). The agent-core URL comes from the manifest `# source:` line, the single pin; there is no second hardcoded URL.
It clones agent-core at that tag and runs that clone's `tooling/apply.sh --target "$PWD" --tag <tag>` (plus `--layers <set>` when given), with no sync logic of its own.

### VEN-SYNC-8 — AGENT_CORE_LAYERS is the full layer set and is refused when it drops or invents a layer
- **kind:** req

`AGENT_CORE_LAYERS` uses the `bootstrap.sh --layers` syntax and is the full set to vendor (absent: the manifest's current set). It is refused before anything is written when it drops a vendored layer or names a layer the tag does not ship, and is passed to `apply.sh` as `--layers`, so a newly adopted layer lands in the same bump commit.
A local `--layers <set>` argument takes precedence over the variable. On the first sync to the release that introduced it the variable still works: the consumer's old script runs the target tag's `apply.sh`, which reads it itself with the same refusals.

### VEN-SYNC-9 — The sync button reports an up-to-date consumer and opens at most one bump merge request per branch
- **kind:** req

If `apply.sh` produced no commit, the job exits `0` with an explicit "already up to date" message. Otherwise it pushes `chore/agent-core-<tag>` and opens a bump-MR through the REST API, skipping MR creation gracefully when one is already open for that branch.
A re-press before the first MR is merged fetches the existing branch first, so `apply.sh` continues from it and commits nothing instead of making a divergent commit a plain push would reject.

### VEN-SYNC-10 — The sync button links the adoption notes of each version from the bump merge request description
- **kind:** req

`sync-instructions.sh` scrapes the `apply.sh` output between the adoption-note markers and puts one link per in-range version, pointing at that version's `adoption/<version>.md` at its own tag in the source repository, into the bump-MR description under `## Adoption notes for this sync`. The note text itself is never put there: a note phrased with a closing keyword would be resolved against the consumer's tracker. The range and selection logic lives once, in `apply.sh`.

### VEN-SYNC-11 — The sync job needs the group-level AGENT_CORE_SYNC_TOKEN and sends it only to its own host
- **kind:** req

`AGENT_CORE_SYNC_TOKEN` is masked, protected and group-level (Developer, scopes `api` and `write_repository`); `CI_JOB_TOKEN` cannot push. The job fails fast with a clear message if the variable is unset, before touching anything, and always pushes and calls the MR API against the consumer's own instance.
Cloning agent-core uses the token only when the manifest `# source:` host equals the consumer's `CI_SERVER_URL` host, compared on raw pre-rewrite values (post-rewrite values would always be equal once the override is set). Any other host is cloned anonymously, so a token scoped to one instance is never sent to a host it was not provisioned for.

### VEN-SYNC-12 — AGENT_CORE_CI_SERVER_URL retargets the consumer's own endpoints onto an in-network alias
- **kind:** req

When set, `sync-instructions.sh` rewrites the scheme, host and port of the push URL (from `CI_SERVER_URL`) and the MR REST base (from `CI_API_V4_URL`) unconditionally, keeping each path. The agent-core source endpoint is rewritten only when it already names the consumer's own CI host on the pre-rewrite comparison, so a foreign source is not retargeted.
The value must be a bare `scheme://host[:port]` base; the script only checks that it starts with `http://` or `https://`, and a value without that prefix is an error. `bootstrap.sh` does not provision it.

### VEN-SYNC-13 — The sync job passes the button presser's identity inline to apply.sh and never writes git config
- **kind:** req

A bare CI image has no `user.name` or `user.email`, and `apply.sh`'s commit would fail. `sync-instructions.sh` passes `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` inline on the `apply.sh` invocation, taken from `GITLAB_USER_NAME` and `GITLAB_USER_EMAIL` with a generic `agent-core sync` fallback, so the commit is attributed to whoever pressed the button. It never runs `git config user.*`.

### VEN-SYNC-14 — The sync-instructions command is the local counterpart of the button with no logic fork
- **kind:** info

`tooling/commands/sync-instructions.md` (landing at `.claude/commands/`) synthesizes the CI-shaped environment from the working copy's git remote and `glab`, then runs the same unchanged vendored `sync-instructions.sh`. It differs by design in three ways.
It reads the current user's own token (`AGENT_CORE_SYNC_TOKEN` or `GITLAB_TOKEN` already exported, else `glab auth status --show-token`), applies no in-network override, and requires a clean working tree and leaves the working copy on `chore/agent-core-<tag>`. It never merges the bump-MR.

### VEN-SYNC-15 — The turnkey sync command merges the bump merge request unreviewed and returns to the default branch
- **kind:** info

`/sync-instructions-turnkey` composes `/sync-instructions` by pointer, never a copy. There is no review pause, which is legitimate only because the diff is a mechanical, tag-pinned vendor of a tag the operator chose; a project where a sync can change agent behaviour in a way worth a look uses the plain command.
It handles all three exit paths (new MR, already-open MR, "already up to date", which exits before any MR lookup yet an earlier MR may be open). The merge needs the MR's own full 40-character `sha=`, tolerates a delay before `head_pipeline` appears, and falls back to a plain merge with no runner.

### VEN-SYNC-16 — install.sh is a generated wrapper around one bootstrap.sh invocation, not a sync path
- **kind:** info

`scripts/publish-release.sh` renders `install.sh` from `scripts/install.sh.in` while publishing a release, baking in the tag and clone URL, and attaches it to the GitLab Release as a permanent-link asset (`.../-/releases/<tag>/downloads/install.sh`).
It preflights the prerequisites, clones the repository at the baked-in tag into a private temporary directory, runs that clone's `bootstrap.sh` with `--target` (plus `--layers` and `--source-url` when given, or on an existing consumer the `--source-url` read from its manifest), deletes the clone, appends the missing lines of `/.claude/secrets/`, `/.claude/agent_config.md` and `temp_md/` to the target's `.gitignore`, and prints the remaining manual steps. Updating a vendored consumer stays the sync button, `/sync-instructions` or a newer `install.sh`.

### VEN-SYNC-18 — The sync-instructions command takes the sync commit identity from the inline GIT_AUTHOR pair, else project_params section 7, else git config
- **kind:** req
- **depends:** VEN-SYNC-13, VEN-SYNC-14

Step 2 of `/sync-instructions` resolves one identity, exported as `GITLAB_USER_NAME` and `GITLAB_USER_EMAIL` for `sync-instructions.sh` (which attributes author and committer to it, VEN-SYNC-13), in this order: the exported `GIT_AUTHOR_NAME` and `GIT_AUTHOR_EMAIL` when both are set and non-empty; otherwise the identity section 7 of `.claude/project_params.md` declares, read through `tooling/hooks/identity-table.cjs` (the DevOps row in per-role mode, the single filled row in solo mode); otherwise, only when section 7 yields no filled identity (absent file, unfilled `<...>` rows), `git config user.name` and `user.email`, so a consumer with no filled section 7 keeps working; when no source yields both values the command exits `1` with an error naming all three sources.

### VEN-SYNC-19 — The sync-instructions command refuses a half inline pair and a mismatching committer pair, and never writes git config
- **kind:** req
- **depends:** VEN-SYNC-18

A half inline pair (exactly one of `GIT_AUTHOR_NAME` and `GIT_AUTHOR_EMAIL` set and non-empty) exits `1` with an error naming the missing variable; the half is never mixed with `git config`. When `GIT_COMMITTER_NAME` or `GIT_COMMITTER_EMAIL` is exported and differs from the resolved author pair, the command exits `1` with an error naming both pairs, because the committer would otherwise be dropped; an equal or unset committer pair proceeds. The command never writes git config.

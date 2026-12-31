### VEN-SYNC-1 — A consumer's sync entry points are trampolines into the apply.sh of the tag being applied
- **kind:** info

`bootstrap.sh` is the low-level engine; a consumer invokes `tooling/apply.sh` from a clone of this repository checked out at the target tag (`git clone --depth 1 --branch "$TAG" <url> <dir>`, then `<dir>/tooling/apply.sh --target "$PWD" --tag "$TAG"`).
A consumer carries no sync logic of its own, only 3-5 line trampolines, so the logic for tag X ships with tag X: no self-update problem, no manifest-format migration to negotiate, no fork between the CI job and the slash command.

### VEN-SYNC-2 — apply.sh works on a branch named chore/agent-core-<tag> and needs a clean working tree
- **kind:** req
- **depends:** VEN-SYNC-25

`tooling/apply.sh --target <repo> --tag <tag> [--layers ...] [--source ...] [--source-url ...]` resolves the layer set (`--layers`, else the manifest's `# layers:` line) and switches the target to branch `chore/agent-core-<tag>`; where a new one starts is VEN-SYNC-25.
The target's working tree must be clean, so the resulting commit is the sync and nothing else. The refusal of a dirty tree, here and in `sync-instructions.sh`, offers keeping the files (`git stash push -u`, or a commit on another branch; no stash while a file is marked `assume-unchanged`), never discarding them.
Someone who switched branches during the run is left there, the bump branch staying where the run put it; a failing `sync-instructions.sh` names that branch. An interrupt (`INT`, `TERM`) is a failure like any other.

### VEN-SYNC-3 — apply.sh delegates vendoring, self-checks, commits, and never pushes or opens a merge request
- **kind:** req

It delegates vendoring and CI/settings wiring to `bootstrap.sh` (never re-implementing them), then runs the freshly vendored drift guard on the result, then commits with an English message recording the pin bump and the layer set.
The vendoring writes only a fixed list of paths, and the commit holds only what it wrote there. Someone else's change made during the run is neither committed nor removed (a run that goes on names it if under those paths); an edit of a vendored file that the run then rewrites is lost. Nothing is committed when someone else changed a file the run wrote, staged a path or switched branches; after a switch to another commit what the run wrote stays.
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

### VEN-SYNC-9 — The sync button says up to date only when the default branch has the sync, and opens at most one bump merge request per branch
- **kind:** req
- **depends:** VEN-SYNC-25, VEN-SYNC-28

Outside a dry run the sync ends well in one of three ways. `already up to date`: merging the bump branch `chore/agent-core-<tag>` into the default branch of the consumer's remote would change no file, and the manifest of that default branch records the tag; nothing is pushed and no merge request is opened. Otherwise an open merge request of the bump branch is reported and no second one is made, or one is opened through the REST API. Every other end is a non-zero exit, that of VEN-SYNC-28 included. A missing commit from `apply.sh` alone never means up to date.
A re-press before the first merge request is merged fetches the existing remote branch first, so `apply.sh` continues from it, commits of a person included, instead of making a divergent commit a plain push would reject. A finished bump branch is not continued (VEN-SYNC-25). A bump branch or merge request of another tag is left as it is.

### VEN-SYNC-10 — The sync button links the adoption notes of each version from the bump merge request description
- **kind:** req
- **depends:** VEN-SYNC-22

`sync-instructions.sh` scrapes the `apply.sh` output between the adoption-note markers and puts one link per in-range version, pointing at that version's `adoption/<version>.md` at its own tag in the source repository, into the bump-MR description under `## Adoption notes for this sync`. The note text itself is never put there: a note phrased with a closing keyword would be resolved against the consumer's tracker. The range is that of VEN-SYNC-22; the range and selection logic lives once, in `apply.sh`.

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

`tooling/commands/sync-instructions.md` (landing at `.claude/commands/`) synthesizes the CI-shaped environment from the working copy's git remote, then runs the same unchanged vendored `sync-instructions.sh`. It differs by design in three ways.
It reads no token itself: the script takes `AGENT_CORE_SYNC_TOKEN` when exported, else the main checkout's `.claude/secrets/gitlab/architect.pat`, then `agent.pat`. The command applies no in-network override, and requires a clean working tree and leaves the working copy on `chore/agent-core-<tag>`. It never merges the bump-MR.

### VEN-SYNC-15 — The turnkey sync command merges the bump merge request unreviewed and returns to the default branch
- **kind:** info
- **depends:** VEN-SYNC-9, VEN-SYNC-23, VEN-SYNC-28

`/sync-instructions-turnkey` composes `/sync-instructions` by pointer, never a copy. There is no review pause, which is legitimate only because the diff is a mechanical, tag-pinned vendor of a tag the operator chose; a project where a sync can change agent behaviour in a way worth a look uses the plain command.
It follows the endings of VEN-SYNC-9: a new or an already open merge request goes to the merge, with the pause on the adoption notes and new layers that VEN-SYNC-23 prints for either, and in the same way on the left-tag block of VEN-SYNC-28: the merge then waits for the user's word; `already up to date` leaves nothing to merge; a non-zero exit of the sync stops the command without merging. The merge needs the MR's own full 40-character `sha=`, tolerates a delay before `head_pipeline` appears, and falls back to a plain merge with no runner.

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

### VEN-SYNC-20 — The sync script opens the bump merge request only after the API shows the pushed branch, within a bound
- **kind:** req
- **depends:** VEN-SYNC-9

After a push the script asks the REST API for the bump branch until it is returned at the pushed commit, and only then looks up and creates the merge request. A creation answered with `400` that names `source_branch` as not existing is tried again; any other refused creation or lookup of a merge request is final at once.
One bound covers the wait and the retries: 60 seconds, or the positive whole number of seconds in `AGENT_CORE_SYNC_BRANCH_WAIT_SECONDS`; any other non-empty value is refused before anything is written. When the bound runs out the script exits non-zero and says that the branch is pushed, that no merge request was opened and that a second run opens it.
A dry run (`AGENT_CORE_SYNC_DRY_RUN`) pushes and opens nothing and does not wait.

### VEN-SYNC-21 — The sync script prints what GitLab answered when it refuses, and never the token
- **kind:** req
- **depends:** VEN-SYNC-20

A refused lookup or creation of a merge request prints the HTTP status and the response body of GitLab to standard error. So does the end of the bound of VEN-SYNC-20, with the last refused answer, if there was one. The token never appears in the output, whether it comes from the variable or from a file, also when an answer of GitLab or a URL holds it.

### VEN-SYNC-22 — The notes, new layers and restart notice of a bump merge request cover the whole step from the default branch
- **kind:** req
- **depends:** VEN-SYNC-9

Adoption notes and new layers cover the versions from the pin in the manifest of the default branch of the consumer's remote (excluded) to the tag being synced (included), on a first run and on a re-run alike: also when that pin is several tags behind, when the working copy or the bump branch started from an older bump branch, and when the bump branch already carries the tag, with or without commits of a person on it. A default branch with no recorded pin has no such range.
A new layer is one that is in the tag, not at that pin, and not in the `# layers:` line of the bump branch. The restart notice lists the files of its kinds that merging the bump branch into the default branch would change.
A dry run reads no remote branch and takes the pin of the working copy.

### VEN-SYNC-23 — Every run that leaves a bump merge request to merge prints its notes, restart notice and new layers
- **kind:** req
- **depends:** VEN-SYNC-9, VEN-SYNC-22

A run that opens a bump merge request, finds it open, or pushed the branch and failed to open it prints the adoption notes, the restart notice and the new layers of VEN-SYNC-22 between their markers, each once, also when `apply.sh` made no commit. A block with nothing to say is left out as on a first run.
The description of a merge request the run opens carries the same three, the notes as links: a repaired merge request lacks nothing the first run would have written. The description of an already open one is left as it is.

### VEN-SYNC-24 — A second run of the sync opens the missing bump merge request
- **kind:** req
- **depends:** VEN-SYNC-9, VEN-SYNC-20, VEN-SYNC-28

When the default branch lacks the sync, outside the non-zero ending of VEN-SYNC-28, the script pushes the bump branch if it holds commits the remote one lacks, also when this run's `apply.sh` made none, then looks for an open merge request of it and creates the merge request when there is none. So a run that committed or pushed the branch and opened no merge request is repaired by running the same sync again, from the button or the command.
When the local and remote bump branch have diverged, nothing is pushed: the script names the commits only the local one holds and how to rename it, which keeps them.

### VEN-SYNC-25 — A new or finished bump branch starts from the default branch of the consumer's remote
- **kind:** req
- **depends:** VEN-SYNC-9

A bump branch `chore/agent-core-<tag>` whose tip the history of the remote's default branch already holds is finished. With no bump branch of the tag, or a finished one, the run starts it at the tip of that default branch, whatever is checked out: a feature branch, a CI job's detached HEAD, a local default branch behind or with unpushed commits. It adds no commit the default branch lacks, and the push over a finished remote branch is a fast-forward. A person's commits merged with a finished branch stay reverted if the default branch reverted them. A bump branch that is not finished is continued, also one the default branch took by squash or rebase.
The layer set and previous pin come from the manifest on the bump branch as it stands before vendoring, never from another checked-out branch; `sync-instructions.sh` takes the source URL from the default branch's manifest. A dry run reads no remote: no branch counts as finished, a new one starts at the checked-out commit.

### VEN-SYNC-26 — A sync loses nothing of the user's working copy
- **kind:** req
- **depends:** VEN-SYNC-2, VEN-SYNC-25, VEN-SYNC-31

A dirty working tree, untracked files included, is refused before anything changes (VEN-SYNC-2). The bump commit holds only what the vendoring wrote, whatever the ignore rules of either branch: a file that was untracked or ignored before is never staged, and the switch neither moves nor deletes it (VEN-SYNC-31). No local branch other than the bump branch moves, so every commit of the branch that was checked out stays on it. A failure up to and including the sync commit removes what the vendoring wrote, save a new file the restored ignore rules cover, and returns the user, unless they switched branches meanwhile, to where they stood, the bump branch as it was; a path that cannot be put back, or changed since, is left and named (an older tag's `apply.sh` removes nothing: its paths are named). A later failure names the way back. No script or command text of the sync discards the whole working tree or advises it. A successful run leaves the working copy on `chore/agent-core-<tag>`.

### VEN-SYNC-27 — apply.sh finds the default branch itself when run by hand or by an older sync script
- **kind:** req
- **depends:** VEN-SYNC-25, VEN-SYNC-28

`apply.sh` takes the default branch commit from a caller that gives one (`AGENT_CORE_REPORT_BASE`). Otherwise, run by hand or by an older `sync-instructions.sh`, it reads the default branch of the remote `origin`. When `origin` cannot be read (no network, no access), it uses the last fetched state of that branch and warns that it may be behind; with no fetched state it exits non-zero and changes nothing.
With no remote `origin`, or one with no branch, a new bump branch starts at the checked-out commit and the run says so; no branch counts as finished and VEN-SYNC-28 does not apply. A shallow or detached checkout of a CI job needs no setting: the scripts deepen a shallow one as far as they need.

### VEN-SYNC-28 — A sync to a tag the default branch has left says so, and a bump branch that cannot bring the tag ends non-zero
- **kind:** req
- **depends:** VEN-SYNC-10, VEN-SYNC-25

When an earlier state of the default branch recorded the tag and it records another now, nothing is refused: `sync-instructions.sh` and `apply.sh` print, between `=== agent-core left tag ===` and `=== end agent-core left tag ===`, that it left this tag, the tag it records now and the commit that took this one away. A merge request the sync script opens carries this in its description, the commit by id only (a subject could hold a closing keyword); an older script copy only prints it.
A run that continues a bump branch adds a block line naming it: a conflicting merge request of it is repaired by deleting or renaming the branch, locally and on the remote, and syncing again.
`sync-instructions.sh` exits non-zero, pushing and opening nothing, when an unfinished bump branch (VEN-SYNC-25) would merge cleanly and leave another tag recorded. The message says to save wanted commits, delete or rename the branch, locally and on the remote, and sync again.

### VEN-SYNC-29 — The token is in no process arguments, no git config and no file that outlives the run
- **kind:** req
- **depends:** VEN-SYNC-11, VEN-SYNC-21

`sync-instructions.sh` gives the token, from `AGENT_CORE_SYNC_TOKEN` or a PAT file, to `git` and `curl` so that the arguments of no process hold it, plain or encoded. No URL carries it, no `.git/config` records it, the clone's included, and no file holding it remains when the run ends. Every authenticated call still works. An older copy of the script still puts it in the URL during the run that brings this one.
No process the script starts, a hook of the repository included, gets the token in its environment. Its authenticated `git` calls run with the repository's hooks off, except the push (git LFS uploads from one); a push hook is not handed the token, but its environment names the temporary file that holds it.

### VEN-SYNC-30 — git gets the token only for its own host, past the machine's credential helpers
- **kind:** req
- **depends:** VEN-SYNC-11, VEN-SYNC-12, VEN-SYNC-29

`git` is handed the token only for a request to the scheme, host and port it belongs to: the consumer's own instance, at the address VEN-SYNC-12 rewrites it to, and the agent-core source only when VEN-SYNC-11 finds it on that host. A redirect elsewhere gets none. For those requests no credential helper of the machine is used, so none answers instead or stores the token, and a refused token ends the run without a prompt. A source on a foreign host is cloned with no token from the script, and the machine's own helpers work there as usual.

### VEN-SYNC-31 — A sync that could harm the working copy is refused before the working copy changes
- **kind:** req
- **depends:** VEN-SYNC-25

`sync-instructions.sh` and `apply.sh` refuse, with nothing in the working copy changed and a message naming what stands in the way, when: an ignored file would be overwritten by the switch to the bump branch, or left no longer ignored by it; the bump branch is checked out in another worktree; a merge, rebase, cherry-pick or revert is unfinished; or git is told not to look at a path the sync writes (`.claude`, `.gitignore`, `.gitattributes`, `.gitlab-ci.yml`, `.mcp.json`, `CLAUDE.md`, `.worktreeinclude`), by a sparse checkout, `skip-worktree` or `assume-unchanged`. A switch that still leaves the working tree not clean is undone and the paths are named. A submodule that only lags behind because of the switch neither blocks the sync nor enters the commit; with the `apply.sh` of an older tag it blocks, and the user is returned.

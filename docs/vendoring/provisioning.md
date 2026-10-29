### VEN-PROV-1 — provision-tracker creates only the absent taxonomy labels
- **kind:** req

`GITLAB_TOKEN=<pat> tooling/provision-tracker.sh --project <id-or-encoded-path> --host <base-url> [--dry-run]` creates the label taxonomy the vendored instructions assume, with colors and descriptions baked in. It only ever creates absent labels (never edits or deletes), so a re-run is a no-op, and `--dry-run` prints the exact delta without a single write call.
`module::*` labels are not provisioned (agents record them as modules appear), and neither are the group-level `repo::*` labels.

### VEN-PROV-2 — provision-identities creates the missing user, membership and token per role and is idempotent per user
- **kind:** req
- **depends:** MCP-LROLE-12

`GITLAB_ADMIN_TOKEN=<admin-pat> tooling/provision-identities.sh --project <id-or-encoded-path> --host <base-url> [--dry-run]` reads the per-role table from `project_params.md` section 7 (one row per role of the project's role set, layer roles included, MCP-LROLE-12) and creates what is missing: a GitLab user, its project membership, and a personal access token written to `.claude/secrets/gitlab/<role>.pat`.
A user whose `.pat` file is missing gets a fresh token (a token is shown once and never read back); a user whose `.pat` exists is left untouched. Before writing the first token it refuses unless `/.claude/secrets/` is git-ignored.

### VEN-PROV-9 — provision-identities computes the token expiry date portably, with no extra package
- **kind:** req

The expiry date sent with each minted personal access token is the UTC calendar date `N` days after the creation instant (`N` = `--token-ttl-days`, default 365), formatted `YYYY-MM-DD`. It is computed identically under GNU, BSD and BusyBox `date` (alpine, including the CI image), and needs no additional package (such as coreutils) to do so.
`--token-ttl-days` must be a non-negative integer written in decimal digits only, of at most 9 digits once leading zeros are dropped (leading zeros are not significant and never read as octal, so `08` is 8); any other value is refused with an error before any token is minted.

### VEN-PROV-3 — Without an instance-administrator token provision-identities prints the manual recipe instead of failing
- **kind:** req

Creating a GitLab user and minting a token for them are admin-only operations on any edition, so without a genuine administrator token the script prints the identical per-identity recipe by hand instead of failing partway through.

### VEN-PROV-10 — Every provision-identities failure exits non-zero with a stderr line naming what failed
- **kind:** req
- **depends:** VEN-PROV-2, VEN-PROV-3

A provision-identities failure (a GitLab call that errors, a response lacking an expected field such as the created user's id or the minted token, a refused precondition) prints a stderr line naming what failed and ends the run non-zero. It never exits silently and never continues with an empty value where the value is required.
A failure that concerns one identity (a user, membership or token call, or a response lacking its field) is counted, that identity is abandoned, and the remaining identities are still processed; a real run then exits non-zero after the last one. A failure outside any one identity (an unauthenticated admin token, an unreadable params file or section, a `/.claude/secrets/` that is not git-ignored) exits non-zero at once.
Not failures in this sense: the manual recipe of VEN-PROV-3 (the designed outcome without an administrator token), and an empty user lookup, which is the create path of VEN-PROV-2 and not a missing value.

### VEN-PROV-4 — milestone-reconcile diffs a version milestone's Task items against git truth and blocks on three lists
- **kind:** req

`GITLAB_TOKEN=<pat> tooling/milestone-reconcile.sh --host <base-url> --project <graphql-full-path> --milestone <vX.Y.Z> --previous-tag <vX.Y.Z>` (optional `--release-ref`, `--repo`, `--task-branch-regex`, `--exclude-branch-regex`, `--target-branch`, `--release-branch`) exits non-zero while any of three blocking lists is non-empty.
A fourth, never-blocking list, no-diff decisions, reports milestoned-but-not-merged Tasks that shipped a decision instead of a diff, classified from each Task's finalized report `outcome` field by `tooling/milestone-reconcile-outcome.cjs`.

### VEN-PROV-5 — The milestone's Task items are read over GraphQL and every page must carry hasNextPage
- **kind:** req

GraphQL is used, not the REST milestone-issues endpoint, whose nested `milestone` object per issue would make a grep/sed extraction ambiguous. An unexpectedly shaped 200 response lacking the `hasNextPage` field is an error, never read as "no more pages".

### VEN-PROV-6 — Git truth comes from merged merge requests and is decided by commit ancestry, under any merge strategy
- **kind:** req

The merged MRs targeting the default branch (`--target-branch`, else the project's actual default) and the release branch (`--release-branch`, default `chore/release-<--milestone>`; `""` skips it) are read from REST. Each page body must start with `[` and pagination follows the `X-Next-Page` header, never an empty parse.
Range membership is the ancestry of the MR's `merge_commit_sha` (or `squash_commit_sha` when squashed) against `<previous-tag>` and `<release-ref>` (default: the milestone value). This holds for merge commit, squash and fast-forward, unlike scanning `git log --merges`. The release branch is enumerated because a release-checkpoint fix merges back into it, not into the default branch.

### VEN-PROV-7 — Every in-range merge request lands in exactly one of attributed, excluded or unattributable by its source branch alone
- **kind:** req

Attributed: the branch matches `--task-branch-regex` (default the `task/<iid>-...` pattern) and its iid is the attribution. Excluded: not attributed but matching `--exclude-branch-regex` (default the release-branch pattern `^chore/release-v<X.Y.Z>$`); counted and listed, never blocking. Unattributable: neither regex matched, or the landing commit could not be pinned down; reported in the third list, never silently dropped.
There is no fallback to a `#<iid>` in the MR description: a description routinely names other Tasks or an unrelated section reference, and reading the first such number risks a silent wrong attribution.

### VEN-PROV-8 — Branch patterns, the release branch and the project are parameters, and only Task-type items are in scope
- **kind:** info

Both regexes and the release-branch name are parameters, so a project with other branch patterns (for example the extra `chore/agent-core-v<X.Y.Z>` self-re-vendor branch) overrides them. No project fact is hardcoded: host, project, milestone and previous tag are all parameters.
Scope is Task-type items only: an Issue inherits its milestone from its last Task rather than from a branch merge of its own, so it has no git-truth counterpart to diff against.

### VEN-PROV-11 — milestone-reconcile refuses a `--previous-tag` that is not an ancestor of the release ref before any network call
- **kind:** req

Right after both refs resolve, the script checks locally with `git merge-base --is-ancestor` that `--previous-tag` is an ancestor of `--release-ref`. Otherwise it exits non-zero, prints both resolved SHAs and the remedy `git fetch --tags --force` (a plain `git fetch --prune` never updates an existing local tag), and makes no network call at all: the stubbed `curl` log stays empty.
A stale local tag would otherwise widen the whole range silently; the measured case turned 23 commits into 1973 and produced about 470 false "merged but unmilestoned" entries. A tag on the release line passes the check and the run reaches its first `curl` call.

### VEN-PROV-12 — `milestone-reconcile-outcome.cjs` decides "milestoned but not merged" from the finalized report by four rules
- **kind:** req

`code.commits > 0` blocks. With 0 commits, outcome `no-change` is no-diff; outcome `absorbed` is no-diff only when its `absorbedBy` iid is among the Tasks merged in the same range, otherwise it blocks; no outcome blocks. An unknown commit count (no report, a draft report, or a finalized one without `code.commits`) blocks and is never read as zero. A legacy finalized report without `outcome` reads as outcome null.
Every verdict carries a reason naming the rule. The CLI reads `{notes, mergedIidsInRange}` on stdin and prints `BLOCK: <reason>` or `NO-DIFF: <reason>`; malformed stdin prints an `ERROR` to stderr and exits non-zero without an uncaught crash.

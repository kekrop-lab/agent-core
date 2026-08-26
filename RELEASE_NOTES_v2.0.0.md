# v2.0.0 Release Notes

## Version Summary

**v2.0.0** is a **major release**: it requires action from every consumer, not just a re-vendor. The
GitLab MCP server (`tooling/mcp-gitlab/`) is no longer one option alongside a taught `glab`/`curl` shell
path — as of this tag it is the *only* GitLab path a dispatched role's own loaded instructions describe.
A project that has not adopted the server dispatches roles that can no longer perform a GitLab operation
from inside a session at all; they escalate instead of falling back to a shell recipe, because that
recipe is no longer part of what they load. Adopting the server, reading the rewritten instruction text,
and moving tracker items to the new machine-readable `depends-on` format are the three things this tag
asks of you.

This tag **supersedes an earlier, withdrawn v2.0.0** cut: that tag was deleted from both this project
and the public mirror after a gap in the MCP rollout was found. Its parent-POM Maven artifact was never
part of that public-mirror deletion in the first place — the parent POM is published only to this
private instance's own Maven Package Registry and is never mirrored to the public project. If you
already attempted to vendor the earlier `v2.0.0`, re-run `bootstrap.sh` against this tag instead — the
coverage and adoption gaps that caused the withdrawal are closed here.

## core/ — the instruction rewrite, finished

- **MCP-only.** Every `glab`/`curl` shell recipe was removed from the text a dispatched session actually
  loads: `field-notes.md` §1-§6, each role's `Token:` step, and `workflow.md`'s embedded shell mechanics
  are gone from the loaded set. The retired recipes were not deleted outright — they moved to
  `docs/gitlab-field-lessons.md`, a reference for a human at a terminal or a CI script that no agent
  session ever reads. `docs/mcp-coverage-matrix.md` records exactly what was cut and what a tool now
  covers instead.
- **workflow.md**: an explicit status-transition table (§3); a required per-Task oracle statement (§5);
  the draft MR is now opened by the Architect at dispatch time, not by the implementing role at handoff
  (§6); a stated cross-project read-only boundary (§7); ordering for a release published to more than one
  channel (§12); and a corrected close-time branch cleanup (§4) — a task branch held by a worktree could
  never be deleted by the prescribed `git branch -d` until the worktree itself was removed first, and a
  second, independent case (a stale local remote-tracking ref left behind when the host deletes the
  source branch on merge) made the same command refuse even with no worktree involved; both are now
  named, with their fix (`git worktree remove` → `git fetch --prune` → `git branch -d`, always `-d`,
  never `-D`).
- **module-lifecycle.md**: freeze entry criteria, a fixed freeze order, and a Bucket-B decision-ledger
  shape.
- **task-close.md**: integrated with per-dispatch token-split recording and adoption-entry capture at
  close time; the parent-Issue closure sweep no longer risks leaving an Issue carrying two `issue::`
  labels at once.
- **Depends-on graph format.** The `depends-on` description field now uses a validated format: bare
  issue/task iids (`#N`) or an explicit opaque/external reference. The server tolerates the old
  free-text format on read and can migrate an open item's description to the new format on request.

## tooling/ — the MCP GitLab server, and its own hardening

`tooling/mcp-gitlab/` is a hand-rolled, dependency-free JSON-RPC server that routes every GitLab
operation a session performs through one validating door, with per-role identity and permission
enforcement built in.

- **Coverage**, complete as of this tag: work-item creation/read/update/listing, status transitions,
  labels and handoff signalling, merge requests and their discussion threads (creating, listing,
  replying, resolving), the merge gate evaluated as a single refusable call, branches, tags, pipelines
  (including retry), milestones, CI/CD variables (read and write), releases (including deleting a tag or
  a Release, not only creating one), and the execution report. The tag/Release-deletion and
  pipeline-retry tools, and reading MR discussion threads, were added after the first cut closed a
  measured gap in what the server could reach.
- **`bootstrap.sh` now generates the consumer's own `.mcp.json`** (one entry per role, with that
  consumer's own server path, host and project id) and merges it with whatever already exists, instead
  of asking a consumer to hand-copy a seven-entry JSON block. It still arms the two secrets fences only
  once that file is committed to git — the fence intentionally never trusts an uncommitted working-tree
  copy.
- **The secrets fence was hardened.** It previously blocked only the `Bash` tool; a session's own
  file-reading tools could still return a raw credential and now cannot. A tokenizer bug that stripped
  any backslash escape inside a double-quoted argument — letting a quoted Windows path slip the fence
  entirely — was fixed. Preparing a task worktree's own PAT copy now has a permitted mechanism instead of
  requiring a command the fence would otherwise refuse.
- **Server correctness fixes.** Closing a Task or Issue through the server previously refused every
  input, open or closed alike, because it compared GraphQL's `OPEN`/`CLOSED` enum against REST's
  `opened`/`closed` strings — every close in this project went through the shell until this was found
  and fixed, with a test that fails if the comparison regresses. Every MCP tool call's arguments are now
  validated against that tool's own declared schema before its handler ever runs, so a schema's
  `additionalProperties: false` is real enforcement rather than documentation — closing four places
  where a stray argument was previously silently discarded, worst of them a `dependsOn` entry that used
  to be written straight into a tracker item's description. `bootstrap.sh`'s settings-merge now compares
  parsed JSON values rather than raw text, so a hand-reformatted `settings.json` is no longer rewritten
  (and reported as changed) on every run.
- **git-credential-agent.sh** (new): a read-only git credential helper, so a push token no longer needs
  to appear on the `git push` command line.
- **mine-dispatch-tokens.cjs** / **backfill-dispatch-tokens.cjs**: measure a dispatch's actual token
  split from its own local transcript, and backfill it into older closed Task reports.
- **closing-keyword-guard.sh**: a breaking CLI change. The two-channel scan (commits **and** the MR's
  own title/description) is now the default *posture* — a run given none of `--host`/`--project`/
  `--mr-iid` exits non-zero naming the missing flags instead of quietly reporting a commit-only `OK` that
  looked like both channels had been checked. The MR channel itself stays opt-in, wired by supplying all
  three of those flags; a genuinely commit-only run must now say so explicitly via `--commit-channel-only`.
- **merge-gate-legs.sh** (new): reports, from the live project's own settings, which merge-gate legs are
  platform-enforced and which rest on discipline alone.
- **check-status-transitions.cjs** (new): validates a closed Task's recorded status history against the
  portable transition table.

## stack/java/

- Qodana baseline: use the `QODANA_BASELINE` CI variable — the previously documented `baseline:` config
  key is rejected by the linter and never worked.
- Qodana local-run invocation corrected.
- After a release tag, the trunk's `${revision}` now returns to the next `-SNAPSHOT` value.

## This repository's own files

- **`scripts/contract-check.cjs`** (new, expensive-leg check, project-owned rather than vendored):
  asserts this project's own test fakes answer GitLab operations in the same shape and value
  vocabulary the live instance actually uses, so a green test suite cannot again hide a
  REST/GraphQL mismatch of the kind the `item_close` fix above describes.
- `README.md` and `adoption/v2.0.0.md` were corrected to describe this tag rather than the withdrawn
  one; the adoption entry's own steps were rehearsed end to end against a disposable scratch consumer and
  corrected from what actually happened, not from reading the script.
- Every adoption entry (this one and the older ones it shares a file set with) now names the file or
  mechanism that changed instead of citing an internal tracker item number — this tracker is local to
  this project and is never mirrored to the public repository a consumer clones, so a bare `#N` in a
  published note was always a dead end for its reader.
- Housekeeping, no code shipped: the release-branch pipeline's own contract-check credential and a
  protected-branch rule for the release-branch pattern were provisioned directly on the tracker instance.
- Housekeeping: this repository's own CI stopped installing its toolchain on every run in favor of a
  prebuilt base image, plus assorted documentation-consistency fixes with no effect on a consumer.

## Consumer Actions Required

1. **Re-vendor at v2.0.0.** If you previously vendored the withdrawn `v2.0.0`, run `bootstrap.sh` again
   against this tag.
2. **Adopt the MCP server — no longer optional.** Give `bootstrap.sh` your GitLab host and numeric
   project id (as flags, or once in `project_params.md` §1); it generates and merges your `.mcp.json`.
   Commit that file, then re-run `bootstrap.sh` once more so the two secrets fences arm against the
   committed copy. Without this, a dispatched role has no GitLab tool available and no shell fallback to
   fall back to.
3. **Update every call site of `closing-keyword-guard.sh`.** Its CLI contract is now a breaking change:
   a run given none of `--host`/`--project`/`--mr-iid` exits non-zero naming the missing flags instead of
   quietly printing a commit-only `OK`. Pass `--commit-channel-only` explicitly for a commits-only run,
   or supply all three coordinate flags for the two-channel scan.
4. **Migrate your `depends-on` fields** to the `#N` / opaque-reference format on your open tracker items.
5. **If you use a worktree per dispatch**, read `workflow.md` §4's corrected close-time cleanup order
   before your next close — the previous order could leave a branch and its worktree behind silently.
6. **If you dispatch QA or run a standing gate**, every Task must now name its own oracle or state
   explicitly that none exists.
7. **If you freeze modules**, revisit your `module-lifecycle_overrides.md` against the new freeze-order
   and Bucket-B ledger shape.
8. **If your pushing roles push over HTTPS with a token**, switch to the `git-credential-agent.sh`
   invocation — putting the token on the `git push` command line is no longer the documented path.

For exact invocations and the full adoption walkthrough for items 1-3 and 5-8 above, see
`adoption/v2.0.0.md`. Item 4's migration is documented at its own source instead: the
`work_item_migrate_legacy` tool description in `docs/mcp-gitlab.md`.


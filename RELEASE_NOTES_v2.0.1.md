# v2.0.1 Release Notes

## Version Summary

**v2.0.1** is a **patch release**: a fix for a defect discovered during the v2.0.0 post-tag self-re-vendor, when the re-vendor branch `chore/agent-core-v2.0.0` could not be merged—`mr_create` refused branch names outside its two-pattern enum, stranding that re-vendor and blocking every consumer from opening MRs for their own re-vendor branches.

## tooling/mcp-gitlab — Branch naming flexibility

Branch naming is no longer a closed two-pattern enum. The server now recognizes three shipped defaults — the task-branch pattern (`^task/\d+-[a-z0-9]+(?:-[a-z0-9]+)*$`), the release-branch pattern (`^chore/release-v\d+\.\d+\.\d+$`), and the re-vendor pattern (`^chore/agent-core-v\d+\.\d+\.\d+$`) — plus an optional project-declared list (`naming.extra-branches` in the project config) for projects with further legitimate branch names.

A single shared `validateBranchName` validator now covers both `branch_create` and `mr_create`, enumerating every pattern it tried in its refusal message so the next person hitting the gate sees what the project allows.

## This repository's own files

- `.claude/project_params.md` §3 reconciled against the new branch-naming defaults.

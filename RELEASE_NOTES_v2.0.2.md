# v2.0.2 Release Notes

## Version Summary

**v2.0.2** is a **patch release** that restores three documented but unavailable capabilities, unblocking the documented release workflow to run end-to-end, and separately closes a deliberately-accepted gap in Bash PreToolUse hook coverage.

## tooling/mcp-gitlab

- `mr_merge` now recognizes the re-vendor branch pattern (`chore/agent-core-v<X.Y.Z>`) and exempts both approval legs, letting re-vendor branches merge without review approval.

## tooling

- `/sync-instructions` and `/sync-instructions-turnkey` now work in agent sessions; they previously depended on an ambient `glab` login but are now rewritten to derive server coordinates from `git` and have credentials resolved by the sync script itself from the PAT file.
- Agent-run scripts `milestone-reconcile.sh`, `merge-gate-legs.sh`, and `closing-keyword-guard.sh` now self-resolve credentials from the PAT file (same pattern as `sync-instructions.sh`), but only when the target host matches this checkout's `origin` exactly — scheme and port included. This enables the pre-merge closing-keyword check and the automated release pipeline to run inside an agent session.

## tooling/hooks

- All four Bash PreToolUse hooks (`gitlab-fence`, `glab-identity`, `bash-host-guard`, `commit-message-guard`) now recursively evaluate command words inside `$(...)` and backtick substitutions. This closes a documented exemption gap, but preserves the accepted gaps (variable expansion, calls in script files).

## This repository's own files

- `contract-check.cjs` now validates the MR `source_branch` field.
- New oracle `tests/shipped-commands-vs-hooks.test.sh` runs every bash block in every shipped command through every Bash hook on every merge-request pipeline, catching a shipped command file whose bash block violates the wired hooks.

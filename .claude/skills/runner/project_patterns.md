# Runner — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the Runner role in **this** repo. Swap point: replace THIS
file only on reuse — `SKILL.md` stays untouched.

## "Build / test" commands (SKILL §2)
* No compiled build. The closest oracle is the drift guard, run from the repo root. Two call sites,
  one file (see `tooling/instructions-drift.sh`'s own header): agent-core itself runs it FROM SOURCE —
  `sh tooling/instructions-drift.sh` (its own `.claude/` is vendored from an older pinned tag, so the
  source copy is the current one); a consumer runs the VENDORED copy —
  `sh .claude/tooling/instructions-drift.sh` (wired into `.gitlab-ci.yml` by `bootstrap.sh`'s managed
  block, matching the `instructions-drift` CI job). As Runner in agent-core itself, use the source
  invocation. Green means every vendored file matches its recorded hash and the on-disk file set
  matches the manifest exactly.
* Exercising `bootstrap.sh` itself against a **scratch** target directory (never this repo's own
  `.claude/` in place, to avoid clobbering the real working copy) is the closest thing to an
  integration test: `bootstrap.sh --target <scratch-dir> --layers core --tag <tag>`, then inspect the
  result.

## Clean-success signature (SKILL §2)
* `.claude/tooling/instructions-drift.sh`: prints `OK: vendored hashes and file list match
  .claude/instructions.yml`.
* `bootstrap.sh`: prints `Vendored layers [...] from ... into <target>/.claude/` followed by
  `Manifest written: ...`, exit code 0.

## Codebase package prefix (SKILL §2 — stack-trace filtering)
* N/A — bash script, not a JVM stack trace. On a `bootstrap.sh` failure, read the exit point directly
  from the script's own `ERROR: ...` message (`set -euo pipefail`, every precondition check names
  itself explicitly).

## Where the workflow contract lives (SKILL §5 pointer)
* Three files, read as one: `.claude/workflow.md` (the vendored methodology — until the next
  self-re-vendor read the source copy `core/workflow.md`), `.claude/workflow_overrides.md` (this repo's
  deviations, which always win) and `.claude/project_params.md` (its values). The mechanics
  `runner/SKILL.md` §5 sends you to are task branches §4, `handoff::done` §3, and the proof of work a
  completed step must report §5 (its commands: `project_params.md` §4).

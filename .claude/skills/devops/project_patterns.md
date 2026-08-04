# DevOps — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the DevOps role in **this** repo. Swap point: replace THIS
file only on reuse — `SKILL.md` stays untouched.

## "Build system"
* There is none in the ordinary sense: this repo ships markdown + one bash script (`bootstrap.sh`).
  DevOps's mechanical surface here is CI (`.gitlab-ci.yml`) + the drift guard
  (`.claude/tooling/instructions-drift.sh`, the vendored copy `.gitlab-ci.yml` actually runs — see
  `tooling/instructions-drift.sh` for the source), not a compiler/lint gate.

## `instructions-drift` CI job
* `.gitlab-ci.yml` `instructions-drift` job (mirrors the consumers' own job of the same name):
  recomputes sha256 of every file listed in `.claude/instructions.yml` and cross-checks the vendored
  file SET against it (`.claude/tooling/instructions-drift.sh`, copied from the consumer this pattern
  was extracted from). Any hash
  mismatch, missing file, or file-list drift fails the job. Since this repo bootstraps ITSELF
  (`.claude/` here is vendored from its own `core/` at the pinned tag, see `AGENTS.md` Part 2), this
  job is the same positive-control mechanism the consumers run, just pointed at the repo's own copy.
* **Positive control (verify before trusting the gate):** `sha256sum -c --strict
  .claude/instructions.yml` green on a clean tree; a hand-edit of any vendored `.claude/*` file must
  turn it red; revert restores green. Run this locally before relying on the CI job.

## Compiler / lint gate
* N/A — no compiled artifacts. The closest analogue would be a shellcheck/markdown-lint pass, which
  this repo does not yet run; do not invent one that isn't wired.

## Release / version-bump recipe (SKILL §6)
* N/A — no `${revision}`/build-file version to bump. A "release" here is a `git tag`, driven by the
  Architect (`architect/project_patterns.md`); DevOps has no build-config step in that flow.

## Where the workflow contract lives (SKILL §5/§6 pointer)
* Three files, read as one: `.claude/workflow.md` (the vendored methodology — until the next
  self-re-vendor read the source copy `core/workflow.md`), `.claude/workflow_overrides.md` (this repo's
  deviations, which always win) and `.claude/project_params.md` (its values). The mechanics
  `devops/SKILL.md` §5/§6 send you looking for — task branches, `handoff::done`, the MR flow, the proof
  of work this project demands — are §4/§3/§6/§5 there, with the gate commands in
  `project_params.md` §4 and the scoped-gate deviation in `workflow_overrides.md` §5. See also
  `README.md` "Contribution rule" for what is specific to this repo.

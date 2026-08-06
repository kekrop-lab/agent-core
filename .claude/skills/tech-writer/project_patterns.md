# TechWriter — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the Tech-Writer role in **this** repo. Swap point: replace
THIS file only on reuse — `SKILL.md` stays untouched.

## Doc-comment format (SKILL §1)
* N/A — no source code with doc comments in the framework sense. Prose lives in `README.md`, the
  `core/skills/<role>/SKILL.md` files, `core/agents/<role>.md`, and `stack/<name>/*.md`.

## What the tech-writer maintains here
* `README.md` — the layer seam (summary), bootstrap usage pointers, contribution rule, and
  current-consumers list; `docs/reference.md` — detailed layer seam and bootstrap mechanics. Keep them
  actualized whenever a layer, a role, or a consumer is added/removed (same "stale docs = not done"
  bar as a consumer's release checklist).
* Each `core/skills/<role>/SKILL.md` and `core/agents/<role>.md` — the seven roles' portable
  behavioral contracts. A change here is a **tag-worthy** edit: every consumer only sees it on its
  next `bootstrap.sh` re-run at a new pinned tag (docs/reference.md "`bootstrap.sh` — flag reference and
  mechanics").
* `stack/<name>/*.md` — stack-specific instruction facts (e.g. `stack/java/testing.md`,
  `stack/java/build-gates.md`).

## Anti-hallucination example (SKILL §4)
* If a role's `SKILL.md` describes a mechanic (e.g. a hook, a CI job) that a given consumer has not
  actually wired yet, say so plainly rather than asserting it is active everywhere. Do not claim a
  layer is "used by every consumer" without checking each consumer's own manifest/CI.

## Where the workflow contract lives (SKILL §6 pointer)
* Three files, read as one: `.claude/workflow.md` (the vendored methodology),
  `.claude/workflow_overrides.md` (this repo's deviations, which always win) and
  `.claude/project_params.md` (its values). The mechanics `tech-writer/SKILL.md` §6 sends you to are
  task branches §4, `handoff::done` §3 and the MR flow §6. The **document set of record you are
  maintaining** is named in `project_params.md` §6, and the release checklist whose "actualize every
  version-referencing document" step is your surface is `workflow.md` §12 plus
  `workflow_overrides.md` §12.

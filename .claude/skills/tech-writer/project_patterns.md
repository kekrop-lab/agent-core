# TechWriter — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the Tech-Writer role in **this** repo. Swap point: replace
THIS file only on reuse — `SKILL.md` stays untouched.

## Doc-comment format (SKILL §1)
* N/A — no source code with doc comments in the framework sense. Prose lives in `README.md`, the
  `core/skills/<role>/SKILL.md` files, `core/agents/<role>.md`, and `stack/<name>/*.md`.

## What the tech-writer maintains here
* `README.md` — the layer seam, bootstrap usage, contribution rule, current-consumers list. Keep it
  actualized whenever a layer, a role, or a consumer is added/removed (same "stale docs = not done"
  bar as a consumer's release checklist).
* Each `core/skills/<role>/SKILL.md` and `core/agents/<role>.md` — the seven roles' portable
  behavioral contracts. A change here is a **tag-worthy** edit: every consumer only sees it on its
  next `bootstrap.sh` re-run at a new pinned tag (README "Bootstrap script").
* `stack/<name>/*.md` — stack-specific instruction facts (e.g. `stack/java/testing.md`,
  `stack/java/build-gates.md`).

## Anti-hallucination example (SKILL §4)
* If a role's `SKILL.md` describes a mechanic (e.g. a hook, a CI job) that a given consumer has not
  actually wired yet, say so plainly rather than asserting it is active everywhere. Do not claim a
  layer is "used by every consumer" without checking each consumer's own manifest/CI.

## Where `docs/repo_rules.md` lives (SKILL §6 pointer)
* This repo has its own `docs/repo_rules.md` — read it there for the mechanics `tech-writer/SKILL.md`
  §6 sends you to (task branches §4, `handoff::done` §3, the MR flow §6). Its §8 also names the
  document set of record you are maintaining, and §12 the release checklist whose "actualize every
  version-referencing document" step is your surface.

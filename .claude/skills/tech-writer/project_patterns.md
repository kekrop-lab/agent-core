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

## Standing duties beyond in-code docs (SKILL §0 note)
* **Release-notes assembly (the release-notes step of `workflow.md` §12).** At every release cut, this
  role is dispatched to assemble the release notes for `v<X.Y.Z>` from the version milestone's closed
  items (the source is the Architect's milestone-reconciliation sweep that precedes release notes in
  `workflow.md` §12 — a step that lands in `.claude/workflow.md` itself only after the next re-vendor
  (`workflow_overrides.md` §12); until then the sweep is the Architect's own, per `project_params.md`
  §9 — no commit-log mining). Referenced by name, not step number: the copy this role actually reads,
  `.claude/workflow.md`, re-numbers and re-shapes §12 on each re-vendor — a numeric cross-reference
  here would go stale on the next bump the moment the two numberings diverge. Concrete format for
  this repo: one line per shipped item, rewritten for the reader (what changes for a consumer on
  re-vendor, never a raw copy of a tracker title), in **English**; grouped by this repo's own layer
  structure — `core/` / `tooling/` / `stack/` (further split by `stack/<name>/` where more than one
  stack layer shipped); internal housekeeping (self-re-vendor chores, own-docs maintenance) collapsed
  into a single "internal" line or omitted; **no tracker iid links** — the items are internal to this
  tracker, meaningless to a consumer. The SemVer bump and its one-line rationale lead the text. The
  Architect reviews the draft and records it as the GitLab Release on the tag (this host has one); the
  annotated tag message itself stays a concise one-liner with the SemVer rationale.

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

# TechWriter — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the Tech-Writer role in **this** repo. Swap point: replace
THIS file only on reuse — `SKILL.md` stays untouched.

## Doc-comment format (tech-writer/SKILL.md#scope)
* N/A — no source code with doc comments in the framework sense. Prose lives in `README.md`, the
  `core/skills/<role>/SKILL.md` files, `core/agents/<role>.md`, and `stack/<name>/*.md`.

## What the tech-writer maintains here
* `README.md` — the layer seam (summary), bootstrap usage pointers, contribution rule, and
  current-consumers list; `docs/vendoring/` — the detailed layer seam and bootstrap mechanics as `VEN-*` facts. Keep them
  actualized whenever a layer, a role, or a consumer is added/removed (same "stale docs = not done"
  bar as a consumer's release checklist).
* Each `core/skills/<role>/SKILL.md` and `core/agents/<role>.md` — the seven roles' portable
  behavioral contracts. A change here is a **tag-worthy** edit: every consumer only sees it on its
  next `bootstrap.sh` re-run at a new pinned tag (fact `VEN-BOOT-7`).
* `stack/<name>/*.md` — stack-specific instruction facts (e.g. `stack/java/testing.md`,
  `stack/java/build-gates.md`).

## Standing duties beyond in-code docs (tech-writer/SKILL.md#scope)
* **Release-notes assembly (the release-notes step of `workflow.md#release-and-versioning`).** At every release cut, this
  role is dispatched to assemble the release notes for `v<X.Y.Z>` from the version milestone's closed
  items (the source is the Architect's milestone-reconciliation sweep that precedes release notes in
  `workflow.md#release-and-versioning` — a step that lands in `.claude/workflow.md` itself only after the next re-vendor
  (`workflow_overrides.md#release-override`); until then the sweep is the Architect's own, per
  `project_params.md#release-and-versioning` — no commit-log mining). Referenced by anchor, not step number: the copy this role actually reads,
  `.claude/workflow.md`, re-numbers and re-shapes `workflow.md#release-and-versioning` on each re-vendor — an anchor reference
  survives that where a numeric cross-reference would go stale. Concrete format for
  this repo: one line per shipped item, rewritten for the reader (what changes for a consumer on
  re-vendor, never a raw copy of a tracker title), in **English**; grouped by this repo's own layer
  structure — `core/` / `tooling/` / `stack/` (further split by `stack/<name>/` where more than one
  stack layer shipped); internal housekeeping (self-re-vendor chores, own-docs maintenance) collapsed
  into a single "internal" line or omitted; **no tracker iid links** — the items are internal to this
  tracker, meaningless to a consumer. The SemVer bump and its one-line rationale lead the text. The
  Architect reviews the draft and records it as the GitLab Release on the tag (this host has one); the
  annotated tag message itself stays a concise one-liner with the SemVer rationale.

## Anti-hallucination example (tech-writer/SKILL.md#content)
* If a role's `SKILL.md` describes a mechanic (e.g. a hook, a CI job) that a given consumer has not
  actually wired yet, say so plainly rather than asserting it is active everywhere. Do not claim a
  layer is "used by every consumer" without checking each consumer's own manifest/CI.

## Repository facts
* The workflow trio (`.claude/workflow.md`, `.claude/workflow_overrides.md`, `.claude/project_params.md`) is the
  Architect's and a human's reference, not a start read. The **document set of record you are
  maintaining** is named in `project_params.md#document-set-of-record`, and the release checklist whose "actualize every
  version-referencing document" step is your surface is the `release_plan` tool's `docs-actualized` step (`workflow.md#release-and-versioning`; this repo's steps are in the `releasePlan` of `.claude/mcp-gitlab-config.json`, with
  the reasons in `workflow_overrides.md#release-override`).

## Docs layer (`stack/docs`)
* **You own the fact files under `docs/`**. No other role edits a fact file. `docs/facts.lock` is not a fact file:
  it is script-owned (written only by the vendored `node .claude/stack/docs/tooling/docs-facts.cjs init` /
  `accept`, never by hand), and a Coder runs `accept` for the test references its own tests add. A commit that
  touches a fact file carries your commit email, which the merge gate checks.
* Config: `.claude/docs-facts.json` (`docsPaths` `["docs"]`, `testPaths` `["tests"]`, coverage threshold 100).
  Run `docs-facts.cjs check` before every commit that touches `docs/`.
* Route by Task kind (feature: your stage first; bug without a covering fact: add the fact, same route):
  `.claude/workflow_overrides.md#dispatch-override`.

## Size limits: never trim to fit (PROC-AUTH-10, PROC-AUTH-11)

* Never remove or shorten existing instruction text on your own initiative to fit a size limit (a `check-core-budget` core budget,
  a tool-description or hook-text ceiling in `scripts/core-budgets.json`, or any other size ceiling), and never raise a limit on your own.
* When your change hits a limit, stop and ask through a handoff question (`handoff_signal` with `kind: "question"`). State: which limit,
  the measured size against it, what you are adding and why it needs the room, and what could be cut instead, quoted, if anything. The user decides.
* Splitting an oversized fact into several facts with every sentence kept is the docs layer's prescribed fix (`docs-facts.md#limits`)
  and needs no question; dropping or shortening a fact's content to fit the fact body limit is trimming and needs the user.

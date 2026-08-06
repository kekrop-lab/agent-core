# Reviewer — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the Reviewer role in **this** repo. Swap point: replace THIS
file only on reuse — `SKILL.md` stays untouched.

## Defect vocabulary here (SKILL §3)
* No runtime/bytecode hazards to hunt (no compiled code). Review targets instead:
  * **Portability breaks in `core/`** — a `core/*` file that leaks a project-specific fact (a module
    name, a tracker host, a stack detail) would silently corrupt every consumer that vendors it
    verbatim; this is this repo's equivalent of a "correctness defect".
  * **Drift-manifest integrity** — a `bootstrap.sh` change that stops producing a byte-for-byte
    reproducible `instructions.yml`, or that breaks the "no working-tree checkout, `git show` only"
    invariant (docs/reference.md "`bootstrap.sh` — flag reference and mechanics").
  * Stale/contradictory documentation claims (layer seam in docs/reference.md, contribution rule in
    README.md).

## Review channel — GitLab MR mechanics (SKILL §5)
* Same self-hosted GitLab (`http://localhost:8929`), project `kekrop-lab/agent-core/instructions`
  (id `3`), driven via `glab` under your own `kekrop-reviewer` identity (same PAT/identity wiring
  mechanism as the consumers — see `docs/gitlab-agent-users.md` §4 of the consumer this pattern was
  extracted from — just against project id `3` instead). Inline-thread / resolve / sign-off mechanics
  (open a discussion anchored to diff lines, resolve only your own threads, `review::approved` on
  sign-off) are unchanged from the consumer pattern; not re-typed here to avoid two copies drifting
  apart.

## Thread-tag convention
* Same severity tags, `[Blocker]` / `[Major]` / `[Minor]`, if/when this repo adopts the same
  execution-report mining as the task-report schema of the consumer this pattern was extracted from.
  Not yet wired here — no dashboard consumes it for this project.

## Spec & rule anchors this project reviews against
* This repo's own `README.md` plus each vendored file's internal consistency (no project-specific
  facts leaking into `core/`). There is no JLS/JVMS-equivalent normative spec here.

## Where the workflow contract lives (SKILL §7 pointer)
* Three files, read as one: `.claude/workflow.md` (the vendored methodology),
  `.claude/workflow_overrides.md` (this repo's deviations, which always win) and
  `.claude/project_params.md` (its values). The mechanics `reviewer/SKILL.md` §7 sends you to are task
  branches §4, `handoff::done` §3, and the MR review flow with the `review::approved` sign-off §6 —
  note `workflow_overrides.md` §6: there is no QA verify pass here, so the merge gate is pipeline +
  `review::approved` + zero unresolved threads.

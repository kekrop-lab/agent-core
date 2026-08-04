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
    invariant (README "Bootstrap script").
  * Stale/contradictory `README.md` claims (layer seam, contribution rule).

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

## Where `docs/repo_rules.md` lives (SKILL §7 pointer)
* This repo has its own `docs/repo_rules.md` — read it there for the mechanics `reviewer/SKILL.md` §7
  sends you to (task branches §4, `handoff::done` §3, the MR review flow and the `review::approved`
  sign-off §6).

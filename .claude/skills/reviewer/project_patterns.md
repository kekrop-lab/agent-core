# Reviewer — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the Reviewer role in **this** repo. Swap point: replace THIS
file only on reuse — `SKILL.md` stays untouched.

## Defect vocabulary here (SKILL §3)
* No compiler/bytecode hazards for the Markdown/shell surface, but `tooling/mcp-gitlab/**/*.cjs` is real
  Node source with real runtime hazards to review for (unhandled rejection, a swallowed error, a tool
  module that throws instead of returning a refusal result — see `coder/project_patterns.md`'s
  "Exception idiom"). Review targets, by surface:
  * **Portability breaks in `core/`** — a `core/*` file that leaks a project-specific fact (a module
    name, a tracker host, a stack detail) would silently corrupt every consumer that vendors it
    verbatim; this is this repo's equivalent of a "correctness defect". `tooling/mcp-gitlab/**` ships
    the same way (vendored under `tooling`), so the same leak class applies to it too.
  * **Drift-manifest integrity** — a `bootstrap.sh` change that stops producing a byte-for-byte
    reproducible `instructions.yml`, or that breaks the "no working-tree checkout, `git show` only"
    invariant (docs/reference.md "`bootstrap.sh` — flag reference and mechanics").
  * **A `tests/*.test.sh` change that weakens or removes coverage** rather than genuinely fixing a red
    case — the same red-test-protection concern `coder/SKILL.md` §5 names for QA threads, applied here
    since QA is not dispatched in this repo (`workflow_overrides.md` §11) and the Reviewer is the only
    verification gate a test file's own correctness passes through.
  * **A new `tests/*.test.sh` file with no CI wiring** — a file matching `tests/mcp-gitlab-*.test.sh` is
    picked up automatically by the shared `mcp-gitlab-test` job; every other new test file needs its own
    named job added to `.gitlab-ci.yml`, commonly wired by the same Coder Task that adds the test file
    itself, in the same commit (DevOps also wires these — see `coder/project_patterns.md`'s "Wiring a
    new test file" for the actual split). A Coder MR that adds a non-`mcp-gitlab-*` test file with no
    corresponding CI-wiring change (or no Follow-up naming the gap) is an unwired test that silently
    never runs — flag it.
  * Stale/contradictory documentation claims (layer seam in docs/reference.md, contribution rule in
    README.md).

## Review channel — GitLab MR mechanics (SKILL §5)
* Same self-hosted GitLab (`http://localhost:8929`), project `kekrop-lab/agent-core/instructions`
  (id `3`). **Driven through the `mcp-gitlab-reviewer` MCP server** (`.mcp.json`, `tooling/mcp-gitlab/`),
  never through a hand-assembled `glab`/`curl` call — the same server this project authors for its own
  consumers, registered under your own `kekrop-reviewer` identity's PAT
  (`.claude/secrets/gitlab/reviewer.pat`, `project_params.md` §7). `docs/mcp-gitlab.md` is this
  project's own operational doc for that server (registration, session identity, worktree PAT
  resolution); `field-notes.md` §6/§7 cover the surrounding token/identity discipline. Inline-thread /
  resolve / sign-off mechanics (open a discussion anchored to diff lines via `mr_thread_create`, resolve
  only your own threads via `mr_thread_resolve`, `review::approved` via `mr_label_verify`) are the
  vendored `SKILL.md` behaviour, unchanged here.

## Thread-tag convention
* Same severity tags, `[Blocker]` / `[Major]` / `[Minor]`, if/when this repo adopts the same
  execution-report mining as the task-report schema of the consumer this pattern was extracted from.
  Not yet wired here — no dashboard consumes it for this project.

## Spec & rule anchors this project reviews against
* This repo's own `README.md` plus each vendored file's internal consistency (no project-specific
  facts leaking into `core/`). There is no JLS/JVMS-equivalent normative spec here.

## Instruction-text changes — the no-tool-can-do check (this project's own duty, not vendored)
* **A consumer vendors instruction text rather than authoring it** — the drift guard turns any hand edit
  of a vendored file red — so this duty stays out of the portable `SKILL.md` entirely: it would almost
  never fire in a consumer's own session, while still costing every consumer's Reviewer a rule to carry.
  That is exactly the unmeasurable-gate trap `workflow.md` §5 warns against. The defect class this check
  exists for only arises where instruction text is actually **authored** — which is this repository, not
  a consumer. A consumer that genuinely hits an unreachable obligation in its own overrides has its own
  remedy already: the contribution rule (file it upstream, `README.md`), the same route a sibling Task
  (`#592`) already used to land here.
* **When an MR under review changes GitLab/MCP-operation-facing instruction text** — `core/field-notes.md`,
  `core/workflow.md`'s GitLab-operation passages, an agent-def's step 3, or a `SKILL.md` — ask one extra
  question before approving: **does the new or changed text oblige a role to do something no tool
  available to it can actually do?** A step phrased as achievable with no tool-backed path behind it, a
  claim that a rule is checked or enforced when nothing performs that check, and an instruction that
  assumes a capability the role's own toolset does not grant are all the same failure shape — a gap
  closed in prose and left open in practice.
* **Check the new or changed obligation against `docs/mcp-coverage-matrix.md`** — this repo's own
  standing record of which GitLab operations a tool covers and applies the rule for, which a script
  covers on its own instead, and which are deliberately out of scope (its own §11 `mcp-coverage-facts`
  block keeps the tool/script inventory half of that record mechanically current; the rule-application
  verdicts beside it stay a human judgement call, same as always). A claim that reads as tool-backed but
  has no row there, or a row reading `not-closed`, is exactly this check's own finding — open it (§4/§5),
  naming the exact obligation and why no tool available to the role covers it.

## Where the workflow contract lives (SKILL §7 pointer)
* Three files, read as one: `.claude/workflow.md` (the vendored methodology),
  `.claude/workflow_overrides.md` (this repo's deviations, which always win) and
  `.claude/project_params.md` (its values). The mechanics `reviewer/SKILL.md` §7 sends you to are task
  branches §4, `handoff::done` §3, and the MR review flow with the `review::approved` sign-off §6 —
  note `workflow_overrides.md` §6: there is no QA verify pass here, so the merge gate is pipeline +
  `review::approved` + zero unresolved threads.

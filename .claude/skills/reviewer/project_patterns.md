# Reviewer — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the Reviewer role in **this** repo. Swap point: replace THIS
file only on reuse — `SKILL.md` stays untouched.

## Defect vocabulary here (reviewer/SKILL.md#what-to-check)
* No compiler/bytecode hazards for the Markdown/shell surface, but `tooling/mcp-gitlab/**/*.cjs` is real
  Node source with real runtime hazards to review for (unhandled rejection, a swallowed error, a tool
  module that throws instead of returning a refusal result — see `coder/project_patterns.md`'s
  "Exception idiom"). Review targets, by surface:
  * **Portability breaks in `core/`** — a `core/*` file that leaks a project-specific fact (a module
    name, a tracker host, a stack detail) would silently corrupt every consumer that vendors it
    verbatim; this is this repo's equivalent of a "correctness defect". `tooling/mcp-gitlab/**` ships
    the same way (vendored under `tooling`), so the same leak class applies to it too.
  * **Drift-manifest integrity** — a `bootstrap.sh` change that stops producing a byte-for-byte
    reproducible `instructions.yml`, or that breaks the "layer files are read from the tag's git objects, never from a checkout"
    invariant (facts `VEN-BOOT-15` and `VEN-BOOT-16`).
  * **A `tests/*.test.sh` change that weakens or removes coverage** rather than genuinely fixing a red
    case — the same red-test-protection concern the Coder contract's "Rework" section names for QA threads, applied here
    since QA is not dispatched in this repo (`workflow_overrides.md#dispatch-override`) and the Reviewer is the only
    verification gate a test file's own correctness passes through.
  * **A new `tests/*.test.sh` file with no CI wiring** - the tests run in grouped CI jobs, each group's
  members listed in `scripts/ci-test-groups/<group>.list`; a file matching `tests/mcp-gitlab-*.test.sh`
  is covered by the glob line in `core.list`, every other new test file needs its own line in a list
  (commonly added by the same Coder Task, in the same commit). A Coder MR that adds a
  non-`mcp-gitlab-*` test file with no corresponding list change (or no Follow-up naming the gap) is
  an unwired test that silently never runs - flag it.
  * Stale/contradictory documentation claims (layer seam in the `VEN-SEAM-*` facts, contribution rule in
    README.md).

## Review channel — GitLab MR mechanics (reviewer/SKILL.md#threads)
* Same self-hosted GitLab (`http://localhost:8929`), project `kekrop-lab/agent-core/instructions`
  (id `3`). **Driven through the `mcp-gitlab-reviewer` MCP server** (`.mcp.json`, `tooling/mcp-gitlab/`),
  never through a hand-assembled `glab`/`curl` call — the same server this project authors for its own
  consumers, registered under your own `kekrop-reviewer` identity's PAT
  (`.claude/secrets/gitlab/reviewer.pat`, `project_params.md#agent-identities`). The `MCP-*` facts under `docs/mcp/` are this
  project's own operational documentation for that server (registration MCP-REG-*, session identity
  MCP-ID-1..3, worktree PAT resolution MCP-ID-4..7); `field-notes.md#token-and-identity-discipline` / `field-notes.md#git-identity-and-workdir-isolation` cover the surrounding token/identity discipline. Inline-thread /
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
  That is exactly the unmeasurable-gate trap `workflow.md#commit-discipline` warns against. The defect class this check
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
* **Check the new or changed obligation against the coverage facts MCP-COV-1..7** — this repo's own
  standing rules for which GitLab operations a tool covers and applies the rule for, which a script
  covers on its own instead, and which are deliberately out of scope (the registry
  `scripts/registry/mcp-coverage-facts.json` keeps the tool/script inventory half of that record
  mechanically current, MCP-COV-8..11; whether a tool actually applies its rule stays a human judgement
  call, same as always, MCP-COV-3). A claim that reads as tool-backed but is covered by no tool, script
  or named decision there is exactly this check's own finding — open it,
  naming the exact obligation and why no tool available to the role covers it.

## Generic content — no consumer names or consumer-domain nouns (this project's own duty, not vendored)
* **agent-core content stays generic.** An added or changed line in a fact under `docs/`, prose under `core/` or
  `stack/`, a code comment, a test fixture, or a design decision recorded on a work item must not carry a consumer
  project's name or a noun of a consumer's own domain (what a single product is about, as opposed to a UI or
  engineering pattern). Work that starts from a consumer's Issue tends to carry that consumer's examples along.
* **Such a line is a review finding**, whatever the Task's kind: open an inline thread on that line. No stop-list
  lint backs this rule (this repository carries no list of its consumers), so the Reviewer's reading is the guard.
* **Examples use neutral UI and engineering vocabulary** (row, list, field, toolbar, panel, media, item). Generic UI
  patterns (card, chip, login form) are fine when they carry no consumer domain meaning.

## Repository facts
* The workflow trio (`.claude/workflow.md`, `.claude/workflow_overrides.md`, `.claude/project_params.md`) is the
  Architect's and a human's reference, not a start read. The fact that survives for you:
  `workflow_overrides.md#merge-gate-override` — there is no QA verify pass here, so the merge gate is pipeline +
  `review::approved` + zero unresolved threads.

## CI-proven tests — judged from the pipeline, never by a local run
* A `tests/*.test.sh` carrying the header line `# ci-proven: real-bootstrap` performs a real `bootstrap.sh` install (3-43 min locally, under
  a minute in CI). Never run one locally: judge it from the MR pipeline's job log for that test (`pipeline_jobs`, `job_log`). A red or
  missing job is the finding; a marked test with no passing job is not proven. Exception: a Task whose subject is that test's own local
  behaviour, then once per hypothesis.
* An unmarked test that performs a real install, or a marked one that does not, is already refused by `scripts/check-ci-proven-tests.sh`
  (a `cheap-gate` step); a marker added, removed or reworded in the diff is still read against the detection rule in that script's header.

## Docs layer (`stack/docs`)
* `docs/` holds governed facts: verify the code against the facts of the Task, never edit a fact file, and
  look facts up with `node .claude/stack/docs/tooling/docs-facts.cjs toc` / `find` / `show`. End each
  finding's thread with the `Owner: fact` / `Owner: code` line the layer defines.

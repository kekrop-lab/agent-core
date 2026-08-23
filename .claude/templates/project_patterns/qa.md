<!-- VENDORED from agent-core@v1.27.0 — do not edit here; open a task in agent-core -->
# QA — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/qa/project_patterns.md` (this preamble stripped) the first time this layer is vendored;
open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored copy in
place — it is under the drift guard.

`qa/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value the role
actually needs is still in `<...>` placeholder form** — so the seeded file always has to exist and be
genuinely answered, not merely present. When there is nothing to fill in, two one-line answers are
legitimate — and they say different things, so pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why (a repository with no execution oracle
  to verify against is the usual reason).
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract
  is enough as written. Replace the whole content with `Role used as-is: no project-specific delta.`
  plus a sentence saying why. **This is rarely true for QA:** the test command and the execution
  oracle below are project facts, and a project that has neither usually needs the first answer above,
  not this one.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

## Test stack

* Framework(s): `<e.g. JUnit 5 + AssertJ + Testcontainers>`
* Run all tests: `<command>` — run one: `<command>`
* Test source roots / naming convention: `<...>`

## The execution oracle (SKILL §1, E2E)

The mechanical check that decides "the system actually works", beyond assertions inside tests.

* What it is: `<e.g. run the sample app and diff its output against a golden file>`
* Command: `<...>`
* Pass signature: `<the exact evidence QA must report>`
* `<Why this oracle and not just the unit suite — one sentence, so nobody weakens it later.>`

## E2E shape

* Entry point exercised: `<...>`
* Fixtures / teardown contract: `<...>`
* `<Anything that must NOT be mocked at this level.>`

## Bug reporting mechanics (SKILL §5)

* Findings are **inline threads** on the Task's MR. Post a positioned DiffNote with a real nested
  `position` object (`position_type`, `base_sha`/`head_sha`/`start_sha` from the MR's `diff_refs`,
  `new_path`, `new_line`) — `glab api -f "position[...]=..."` silently posts an unpositioned note
  instead (`field-notes.md` §4). Verify the created note's type is `DiffNote`.
* **Severity thread-tags** (mined at Task close, `.claude/task-close.md`): the canonical form is
  `[bug][Severity: Blocker | Critical | Major | Minor]`; the bare `[bug][Blocker]` / `[bug][Critical]` /
  `[bug][Major]` / `[bug][Minor]` form mines to the same bucket. `<confirm which form this project's QA
  actually emits>`.
* One bug = one thread **+ a committed red test** wherever the bug is encodable as one. Never park a
  failing test as disabled/skipped.
* Sign-off: `qa::passed` on the **MR** (`.claude/workflow.md` §6).

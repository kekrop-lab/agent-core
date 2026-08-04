<!-- VENDORED from agent-core@v1.5.1 — do not edit here; open a task in agent-core -->
# QA — Project Patterns (TEMPLATE)

**Fill-in template.** Copy to `.claude/skills/qa/project_patterns.md` and replace every `<...>`
placeholder. Do not edit this vendored copy in place — it is under the drift guard.

`qa/SKILL.md` HALTs if its `project_patterns.md` is absent or empty. If your project genuinely does
not use this role, the file still has to exist: replace the whole content with one line —
`Role not used in this project.` — plus a sentence saying why.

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
* **Severity thread-tags** (mined at Task close, `.claude/task-close.md`): `<[bug][Blocker]>` /
  `<[bug][Major]>` / `<[bug][Minor]>`. Keep these exact — the report tooling matches on them.
* One bug = one thread **+ a committed red test** wherever the bug is encodable as one. Never park a
  failing test as disabled/skipped.
* Sign-off: `qa::passed` on the **MR** (`docs/repo_rules.md` §6).

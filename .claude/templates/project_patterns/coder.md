<!-- VENDORED from agent-core@v2.54.0 — do not edit here; open a task in agent-core -->
# Coder — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/coder/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`coder/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value the
role actually needs is still in `<...>` placeholder form** — so the seeded file always has to exist and
be genuinely answered, not merely present. When there is nothing to fill in, two one-line answers are
legitimate — and they say different things, so pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract
  is enough as written. Replace the whole content with `Role used as-is: no project-specific delta.`
  plus a sentence saying why. **This is nearly never true for the Coder:** the build command and the
  quality-gate command below are facts every project has, and a Coder left to guess either guesses
  wrong. Fill the sections in.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

## Target language & toolchain

* Language / version: `<e.g. Java 21>`
* Build tool: `<e.g. Maven>` — build command: `<...>`
* Source roots the Coder may touch: `<...>`; roots that are off-limits: `<...>`

## Style & idiom

* Naming / package conventions: `<pointer to the stack layer, e.g. .claude/stack/java/..., plus any
  project-specific delta>`
* Immutability / encapsulation rules this project actually enforces: `<...>`
* `<Any pattern the Reviewer will reject on sight — state it here, not in the review.>`

## Exception idiom (coder/SKILL.md#code)

* Base type for project errors: `<e.g. IllegalArgumentException for contract violations,
  <Project>Exception for domain failures>`
* Validation placement: `<e.g. fail-fast in constructors/builders, never in getters>`
* Message contract: `<what an error message must name — the violated rule, the offending value, ...>`

## Test stack for new code (coder/SKILL.md#test-coverage-policy)

The Coder writes basic happy-path tests for NEW code only; legacy coverage is QA's.

* Framework(s): `<e.g. JUnit 5 + AssertJ>`
* Test location / naming: `<...>`
* Run a single test: `<command>`

## Quality gate before every commit

* Cheap leg (`manifesto.md#commit-discipline`): `<command>` — must be warning-clean.
* `<Known-noise exceptions, if any, and why they are acceptable.>`

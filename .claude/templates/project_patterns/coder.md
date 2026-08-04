<!-- VENDORED from agent-core@v1.6.0 — do not edit here; open a task in agent-core -->
# Coder — Project Patterns (TEMPLATE)

**Fill-in template.** Copy to `.claude/skills/coder/project_patterns.md` and replace every `<...>`
placeholder. Do not edit this vendored copy in place — it is under the drift guard.

`coder/SKILL.md` HALTs if its `project_patterns.md` is absent or empty. If your project genuinely
does not use this role, the file still has to exist: replace the whole content with one line —
`Role not used in this project.` — plus a sentence saying why.

## Target language & toolchain

* Language / version: `<e.g. Java 21>`
* Build tool: `<e.g. Maven>` — build command: `<...>`
* Source roots the Coder may touch: `<...>`; roots that are off-limits: `<...>`

## Style & idiom

* Naming / package conventions: `<pointer to the stack layer, e.g. .claude/stack/java/..., plus any
  project-specific delta>`
* Immutability / encapsulation rules this project actually enforces: `<...>`
* `<Any pattern the Reviewer will reject on sight — state it here, not in the review.>`

## Exception idiom (SKILL §3)

* Base type for project errors: `<e.g. IllegalArgumentException for contract violations,
  <Project>Exception for domain failures>`
* Validation placement: `<e.g. fail-fast in constructors/builders, never in getters>`
* Message contract: `<what an error message must name — the violated rule, the offending value, ...>`

## Test stack for new code (SKILL §6)

The Coder writes basic happy-path tests for NEW code only; legacy coverage is QA's.

* Framework(s): `<e.g. JUnit 5 + AssertJ>`
* Test location / naming: `<...>`
* Run a single test: `<command>`

## Quality gate before every commit

* Cheap leg (`manifesto.md` §7): `<command>` — must be warning-clean.
* `<Known-noise exceptions, if any, and why they are acceptable.>`

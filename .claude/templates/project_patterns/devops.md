<!-- VENDORED from agent-core@v2.41.0 — do not edit here; open a task in agent-core -->
# DevOps — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/devops/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`devops/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value the
role actually needs is still in `<...>` placeholder form** — so the seeded file always has to exist and
be genuinely answered, not merely present. When there is nothing to fill in, two one-line answers are
legitimate — and they say different things, so pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract
  is enough as written. Replace the whole content with `Role used as-is: no project-specific delta.`
  plus a sentence saying why. **This is effectively never true for DevOps:** its entire subject — the
  build system, the CI file, the release-verification recipe — is project fact by definition.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

## Responsibility boundary (devops/SKILL.md#scope)

* **Business-logic file types this role must NEVER touch:** `<e.g. *.java under src/main/java>`
* **This role's files:** `<build config, Dockerfile, .gitlab-ci.yml, *.sh, systemd units, ...>`

## Build system

* Tool / version: `<e.g. Maven 3.9>`
* Build command: `<...>` — clean-success signature: `<the line that proves it passed>`
* Compiler/lint gate (the cheap leg of `manifesto.md#commit-discipline`): `<command + the flags that make warnings
  fatal>`

## Version single-sourcing

* The version lives in exactly one place: `<file + key>`
* Everything else derives from it: `<how — property reference, generated file, ...>`
* Bump command: `<...>`

## Release-verification recipe (`.claude/workflow.md#release-and-versioning`)

The proof DevOps must report before handing back — "branch builds green at the target version":

1. `<command>` → `<expected evidence>`
2. `<...>`

**Boundary that never moves:** tagging and the merge to the default branch are the **Architect's**
steps, not DevOps'.

## CI

* Pipeline file: `<.gitlab-ci.yml>`; stages: `<...>`
* `workflow:rules`: `<adopted from `.claude/ci-workflow-rules.md`, or the deviation and why>` (the recommended block: no push pipeline on a task branch, a release-branch push runs, a merge-request pipeline and a release tag run)
* Runner constraints: `<image, tags, network reachability quirks>`
* `<Any managed block owned by external tooling that must not be hand-edited — e.g. the agent-core
  block written by bootstrap.sh.>`

## Infrastructure

* Deploy targets: `<hosts/environments, described by placeholder — never real credentials or IPs>`
* Secrets handling: `<where CI variables live, which are protected/masked>`

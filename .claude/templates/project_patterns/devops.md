<!-- VENDORED from agent-core@v1.6.0 — do not edit here; open a task in agent-core -->
# DevOps — Project Patterns (TEMPLATE)

**Fill-in template.** Copy to `.claude/skills/devops/project_patterns.md` and replace every `<...>`
placeholder. Do not edit this vendored copy in place — it is under the drift guard.

`devops/SKILL.md` HALTs if its `project_patterns.md` is absent or empty. If your project genuinely
does not use this role, the file still has to exist: replace the whole content with one line —
`Role not used in this project.` — plus a sentence saying why.

## Responsibility boundary (SKILL §1)

* **Business-logic file types this role must NEVER touch:** `<e.g. *.java under src/main/java>`
* **This role's files:** `<build config, Dockerfile, .gitlab-ci.yml, *.sh, systemd units, ...>`

## Build system

* Tool / version: `<e.g. Maven 3.9>`
* Build command: `<...>` — clean-success signature: `<the line that proves it passed>`
* Compiler/lint gate (the cheap leg of `manifesto.md` §7): `<command + the flags that make warnings
  fatal>`

## Version single-sourcing

* The version lives in exactly one place: `<file + key>`
* Everything else derives from it: `<how — property reference, generated file, ...>`
* Bump command: `<...>`

## Release-verification recipe (`docs/repo_rules.md` §12)

The proof DevOps must report before handing back — "branch builds green at the target version":

1. `<command>` → `<expected evidence>`
2. `<...>`

**Boundary that never moves:** tagging and the merge to the default branch are the **Architect's**
steps, not DevOps'.

## CI

* Pipeline file: `<.gitlab-ci.yml>`; stages: `<...>`
* Runner constraints: `<image, tags, network reachability quirks>`
* `<Any managed block owned by external tooling that must not be hand-edited — e.g. the agent-core
  block written by bootstrap.sh.>`

## Infrastructure

* Deploy targets: `<hosts/environments, described by placeholder — never real credentials or IPs>`
* Secrets handling: `<where CI variables live, which are protected/masked>`

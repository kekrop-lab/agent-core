<!-- VENDORED from agent-core@v2.20.3 — do not edit here; open a task in agent-core -->
# Runner — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/runner/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`runner/SKILL.md` HALTs if its `project_patterns.md` is absent or empty — it refuses to guess commands
— **and equally if a value the role actually needs is still in `<...>` placeholder form**, for the same
reason. So the seeded file always has to exist and be genuinely answered, not merely present. When
there is nothing to fill in, two one-line answers are legitimate, and they say different things, so
pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract
  is enough as written. Replace the whole content with `Role used as-is: no project-specific delta.`
  plus a sentence saying why. **This is effectively never available to the Runner:** the commands in
  the table below are facts every project has, `runner/SKILL.md` forbids inventing one, and no other
  file in the workspace holds them — `.claude/project_params.md#quality-gate-commands` records the two quality-gate legs
  only, not a build / all-tests / single-test set, and nothing there carries the log-filtering facts
  runner/SKILL.md#run needs (the codebase path prefix, the known-noise list). Fill the sections in.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

## Commands (exact, copy-pasteable — the Runner never invents one)

| Purpose | Command | Clean-success signature |
|---|---|---|
| Full build | `<...>` | `<the line that proves it passed>` |
| All tests | `<...>` | `<...>` |
| One test | `<...>` | `<...>` |
| Lint / compiler gate | `<...>` | `<...>` |
| `<project-specific, e.g. the execution oracle>` | `<...>` | `<...>` |

## Log filtering (runner/SKILL.md#run)

* **Codebase package/path prefix** used to trim stack traces to our own frames: `<e.g.
  com.example.project>`
* Known-noise lines to drop from a summary: `<e.g. downloading-dependency spam, deprecation notices
  from <lib>>`
* `<Where build logs land, if not stdout.>`

## Environment

* Working directory the commands assume: `<repo root / a module dir>`
* Required tooling on PATH: `<...>`
* `<Anything slow enough to need a raised timeout, with the expected duration.>`

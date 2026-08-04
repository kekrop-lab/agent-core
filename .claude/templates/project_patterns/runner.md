<!-- VENDORED from agent-core@v1.5.1 — do not edit here; open a task in agent-core -->
# Runner — Project Patterns (TEMPLATE)

**Fill-in template.** Copy to `.claude/skills/runner/project_patterns.md` and replace every `<...>`
placeholder. Do not edit this vendored copy in place — it is under the drift guard.

`runner/SKILL.md` HALTs if its `project_patterns.md` is absent or empty — it refuses to guess
commands. If your project genuinely does not use this role, the file still has to exist: replace the
whole content with one line — `Role not used in this project.` — plus a sentence saying why.

## Commands (exact, copy-pasteable — the Runner never invents one)

| Purpose | Command | Clean-success signature |
|---|---|---|
| Full build | `<...>` | `<the line that proves it passed>` |
| All tests | `<...>` | `<...>` |
| One test | `<...>` | `<...>` |
| Lint / compiler gate | `<...>` | `<...>` |
| `<project-specific, e.g. the execution oracle>` | `<...>` | `<...>` |

## Log filtering (SKILL §2)

* **Codebase package/path prefix** used to trim stack traces to our own frames: `<e.g.
  com.example.project>`
* Known-noise lines to drop from a summary: `<e.g. downloading-dependency spam, deprecation notices
  from <lib>>`
* `<Where build logs land, if not stdout.>`

## Environment

* Working directory the commands assume: `<repo root / a module dir>`
* Required tooling on PATH: `<...>`
* `<Anything slow enough to need a raised timeout, with the expected duration.>`

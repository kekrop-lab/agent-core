<!-- VENDORED from agent-core@v2.39.4 — do not edit here; open a task in agent-core -->
# AGENTS.md — the always-loaded contract (TEMPLATE)

**Fill-in template.** `bootstrap.sh` seeds everything below the `---` boundary into `.claude/AGENTS.md` on a first run and never overwrites it afterwards. Answer the `<...>` slots in the seeded file; do not edit this vendored copy (drift guard).

* Part 2's #global-directives (domain, stack) is the one thing nobody else can write; answer it before dispatching anything, because an unanswered slot lets every role guess.
* `bootstrap.sh` seeds the root `CLAUDE.md` (`# <project> — Project Memory` plus `@.claude/AGENTS.md`) only when it is absent; add that import by hand to an existing `CLAUDE.md`.
* Delete this preamble in your copy.

---

# <project> Guidelines

The always-loaded contract and project entry point: it imports the portable core (`manifesto.md`, **Part 1**) and holds this project's context (**Part 2**).

Never edit a file listed in `.claude/instructions.yml`: it is vendored from agent-core and a hand edit turns the drift guard red. Fix it in agent-core; it arrives with the next `bootstrap.sh` re-run at a new tag. Anything under `.claude/` the manifest does not list is this project's own file.

Layers vendored here: `<core[, tooling][, stack/<name>]>` — the value `.claude/instructions.yml` records. `<Say plainly which stack layers do NOT apply, if the choice could surprise a reader.>`

## Document Map & Rule Routing

| Kind of content | Home |
|---|---|
| AI behavior / process | `manifesto.md` — Part 1 |
| Global invariant of this repo | `AGENTS.md#global-directives` |
| Workflow methodology | `workflow.md` — vendored |
| A deviation from that methodology | `workflow_overrides.md`, numbered by the section it replaces; it wins |
| A project coordinate (host, id, labels, gate commands, identities) | `project_params.md` — an unfilled `<...>` is a HALT |
| Rules specific to one role | that role's `project_patterns.md` under `.claude/skills/<role>/` |
| `<The design of record, if this project has one>` | `<docs/architecture.md — delete this row if there is none>` |

---

@manifesto.md

---

## Part 2: Project Context & Patterns (`<project>`)

<!-- id: global-directives -->
**1. GLOBAL DIRECTIVES — MUST FILL**
* **Domain:** `<what this repository IS and produces, in two or three sentences, for someone who has never seen it; say what it is NOT where a wrong assumption is the common mistake.>`
* **STRICT LANGUAGE CONTRACT:** English only for every file, commit message and doc comment; the conversation language is the machine-local `agent_config.md` setting. `<Record any project-specific exception — or state there is none.>`
* **Stack:** `<languages and versions, build tool, test framework; name the vendored stack layer that carries the details, e.g. stack/java.>`
* **Invariants that bind every role:** `<the rules true repository-wide; a pointer to the document of record beats a restatement. "None beyond Part 1" is a legitimate answer.>`
* **Default engineering bar:** production-grade unless recorded here. `<Record any project-wide downgrade — or delete this line.>`

**2. Tracker & the workflow contract**
* The contract is `workflow.md` (vendored), `workflow_overrides.md` (this project's deviations; the override always wins, section by section) and `project_params.md` (this project's values).
* Tracker coordinates live only in `project_params.md#tracker-coordinates`; do not restate them here.
* `<Name this project's document of record for architecture or flow, here and in project_params.md's document set — or delete this bullet.>`

**3. Role usage in this project**
* All seven roles are vendored; which of them this project dispatches is recorded in `workflow_overrides.md#dispatch-override`.
* Every role reads its own `.claude/skills/<role>/project_patterns.md` and HALTs if it is absent, empty, or still has a `<...>` placeholder for a value the role needs. A role not used carries the one-line "not used" answer from `.claude/templates/project_patterns/<role>.md`; a role used as-is carries the "used as-is" answer from the same template.
* `<Anything about role use that a project_patterns.md cannot express — or delete this bullet.>`

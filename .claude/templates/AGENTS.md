<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->
# AGENTS.md — the always-loaded contract (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this template's body (everything
below the `---` boundary) straight into `.claude/AGENTS.md` on a first run and never overwrites it
afterwards; open that seeded file and answer the `<...>` slots there — there are far fewer of them than
this file's length suggests. Do not edit this vendored copy in place — it is under the drift guard.

**What is already written, and what is yours.** Everything outside Part 2 — the imports, the seam
paragraph, the routing table — is the same in every project and ships written; leave it as it is unless
your project genuinely differs. Part 2 is yours, and only its **§1 (domain, stack) is something nobody
else can write for you**; §2 and §3 ship filled with the answer that is correct by default. The one
difference common enough to name: a project with **no modules** may drop the `@module-lifecycle.md`
import and keep only `@module-lifecycle_overrides.md` — its one-line §0 ("not applicable") is then the
whole of Part 3. Take that option in full: the opening paragraph, the routing table's **two**
module-lifecycle rows (the model row and the deviation row below it — "imported here" and "right after
the model" are both false once the model is not imported) and the Part 3 lead-in all assert the
two-file import, and must be adjusted with it.

**No fail-stop guards this file.** Unlike `project_params.md`, where an unanswered `<...>` HALTs the
role that needs it (`workflow.md`, "HALT on unfilled parameters"), an unanswered slot here stops
nothing — it silently lets every role guess your domain and your stack, which is worse than a halt.
Answer §1 before you dispatch anything.

**Nothing loads this file on its own.** Claude Code reads `CLAUDE.md` at the repository root; that file
imports this one, which is how Parts 1-3 reach every session. `bootstrap.sh` seeds that root `CLAUDE.md`
itself — the fixed two-line import below, pointing at `.claude/AGENTS.md` — but only when the file is
absent; an already-existing `CLAUDE.md` is left byte-for-byte alone (agent-core's own `README.md`,
Step 6). The two-line recipe below therefore matters only for the one case bootstrap cannot handle for
you: your repository already had a `CLAUDE.md` before you ran bootstrap, and it does not yet import
`.claude/AGENTS.md`. Add the import line to it by hand (or merge it into whatever is already there) —
the heading below is only the shape bootstrap writes for a brand-new file:

    # <project> — Project Memory
    @.claude/AGENTS.md

**Delete this preamble in your copy.** From `# <project> Guidelines` down is the file the agents read
every session; these filling instructions are not meant to be in their context.

---

# <project> Guidelines

This file is the **always-loaded contract** and the project entry point. It imports the portable
behavioral core (`manifesto.md`, inlined as **Part 1**) and both halves of the module-lifecycle seam
(`module-lifecycle.md` and `module-lifecycle_overrides.md`, inlined together as **Part 3**), and itself
holds this project's context (**Part 2**).

**The vendoring seam (do not blur it).** Every file listed in `.claude/instructions.yml` is vendored
from agent-core at a pinned tag and **must not be edited here**: a hand edit changes its hash — and,
where the `tooling` layer is vendored, turns the `instructions-drift` CI job red. The ban itself does
not rest on CI. A broken or ambiguous instruction is fixed in agent-core and
arrives through the next deliberate `bootstrap.sh` re-run at a new tag — never by patching `.claude/*`.
That manifest is also the authoritative list of what is off-limits: **listed means vendored; anything
under `.claude/` it does not list is this project's own file** — this file, `project_patterns.md` per
role, `workflow_overrides.md`, `project_params.md`, `module-lifecycle_overrides.md`, the git-ignored
`agent_config.md` and `secrets/`, plus any slash command you write yourself.

Layers vendored here: `<core[, tooling][, stack/<name>]>` — the same value `.claude/instructions.yml`
records. `<Say plainly which stack layers do NOT apply, if the choice could surprise a reader.>`

## Document Map & Rule Routing

| Kind of content | Home |
|---|---|
| AI behavior / process (how the agent works) | `manifesto.md` — Part 1 (imported here) |
| Global invariant (applies to this whole repo) | `AGENTS.md` Part 2 §1 |
| Module lifecycle & review-closure process | `module-lifecycle.md` §0-§5 — Part 3, vendored (imported here) |
| A deviation from that model | `module-lifecycle_overrides.md`, numbered by the section it replaces — it always wins (imported here, right after the model) |
| Workflow methodology (taxonomy, lifecycle, gates, dispatch, release) | `workflow.md` §1-§12 — vendored |
| A deviation from that methodology | `workflow_overrides.md`, numbered by the section it replaces — it always wins |
| A project coordinate (host, id, labels, gate commands, identities) | `project_params.md` — a `<...>` left unfilled there is a HALT |
| Rules specific to one role | that role's `project_patterns.md` under `.claude/skills/<role>/` |
| `<The design of record, if this project has one>` | `<docs/architecture.md — delete this row if there is none>` |

---

@manifesto.md

---

## Part 2: Project Context & Patterns (`<project>`)

**1. GLOBAL DIRECTIVES — MUST FILL**
* **Domain:** `<what this repository IS and what it produces, in two or three sentences, written for
  someone who has never seen it. Where the common mistake is a wrong assumption, say what it is NOT.>`
* **STRICT LANGUAGE CONTRACT:** English only for every file, commit message and doc comment
  (`manifesto.md` §0). The agents' conversation language is a separate, machine-local setting
  (`agent_config.md`). `<Record any project-specific exception here — or state there is none.>`
* **Stack:** `<languages and versions, build tool, test framework — everything a role would otherwise
  guess. Name the stack layer that carries it, if one is vendored (e.g. stack/java), and keep the
  facts that belong to that layer there rather than restating them.>`
* **Invariants that bind every role:** `<the handful of rules true repository-wide. A pointer to the
  document of record beats a restatement — a copy drifts silently. "None beyond Part 1" is a
  legitimate answer.>`
* **Default engineering bar:** production-grade by default (`manifesto.md` §10); its absence means the
  default bar holds. `<Record any project-wide downgrade here — or delete this line if there is none.>`

**2. Tracker & the workflow contract**
* The workflow contract is **three files, read as one**: `.claude/workflow.md` (the vendored
  methodology, §1-§12), `.claude/workflow_overrides.md` (this project's deviations — precedence is
  absolute and unconditional, the override always wins, section by section) and
  `.claude/project_params.md` (this project's values). Read them in that order; a role that reads only
  one of the three is working from a partial contract.
* Tracker coordinates — host, project path, numeric id, default branch — are **not restated here**.
  They live in `project_params.md` §1, their single source; a second copy goes stale silently.
* `<If this project also keeps a document of record for its architecture or flow, name it here and in
  project_params.md's document set — otherwise delete this bullet.>`

**3. Role usage in this project**
* All seven roles' `SKILL.md` are vendored, because role behavior is portable. Which of them this
  project actually dispatches is a routing fact and lives in `workflow_overrides.md` §11.
* Every role reads its own `.claude/skills/<role>/project_patterns.md` and **HALTs if that file is
  absent or empty — and equally if a value it actually needs there is still in `<...>` placeholder
  form**. A role this project does not use still needs its file, carrying the one-line
  "not used" answer from `.claude/templates/project_patterns/<role>.md`; a role used with no
  project-specific delta carries the one-line "used as-is" answer from the same template. An empty file
  is never an answer.
* `<Anything about how a role is used here that its own project_patterns.md cannot express — e.g. "the
  Coder's subject is not application code but this repository's own artifacts". Delete if there is
  nothing to say.>`

---

**Part 3 is two files, and both are imported below** — the vendored model first, this project's
deviations second, so precedence reads in document order: where the override speaks about a section, it
replaces the vendored section of the same number wholesale.

@module-lifecycle.md
@module-lifecycle_overrides.md

# Authoring the instructions themselves — rules for `core/`, `stack/` and `tooling/*.md`

For whoever writes or edits a vendored instruction file. Moved verbatim out of `core/workflow.md#durable-documentation`
(Durable Documentation): a consumer reads and obeys the instructions, it never authors them, so these
three rules no longer ship. This repository enforces the second one mechanically
(`scripts/check-task-numbers.sh`, CI job `check-task-numbers`), and the Coder and Reviewer roles here are
pointed at this page from their own `project_patterns.md`.

* **An instruction carries rules, not rationale.** It states only what to do, what not to do, and how
  to do it; "why" belongs in it only as a last resort, and only where that "why" itself answers "how" or
  "when" — i.e. the rule cannot be applied correctly without it. Decisions taken, alternatives weighed,
  and history and rationale belong in `docs/` instead, mirroring the instruction files' own structure
  and names so where to look is obvious (e.g. `docs/decisions/<same name>.md`), kept apart from any
  topical documents `docs/` already holds so the two do not collide.
* **Provenance, history and the reasoning behind a decision belong in `docs/` instead** (see the
  bullet above), where a tracker number is appropriate and allowed — never inside a vendored
  instruction file itself (the `check-task-numbers` CI job enforces this for a vendored file: no
  `#<number>` naming a tracker item, this project's own or any other's, may appear in one, since a
  vendored file ships into a consumer with its own tracker and its own numbering, where such a
  reference resolves to nothing). **This rule is about
  instruction prose, not code:** a comment inside a vendored *script* is not an instruction file
  and is not covered — nobody reads a shipped script as a contract, the consumer just runs it, so a
  tracker number in its comments costs the consumer nothing and gives the maintainer real defect
  provenance instead.
* **Mechanics belong to whatever implements them** — an MCP tool, a `PreToolUse` hook, a CI job, a
  script. **Instructions own intent**: why a step exists, when it applies, who performs it. An
  instruction points at the implementation; it does not restate how the implementation works. Where a
  rule is mechanically enforced, the enforcement is the source of truth and the instruction says what
  the enforcement is *for* — never the reverse: a rule a tool or hook enforces and explains on refusal is
  not restated in the instruction. The scope is deliberately wider
  than any one implementation kind — a false claim about what a *hook* covers is exactly as much a
  violation as one about a tool.

## Referencing a section — stable anchors, never `§N`

A section number changes when text is moved or inserted, and every reference to it then silently points at a
different rule. So a reference to a section goes through a stable anchor, and the CI job `check-references`
(`scripts/check-references.cjs`, also a step of `scripts/cheap-gate.sh`) enforces it:

* **Define an anchor** as an HTML comment on its own line directly above the heading (or, in `stack/modules`,
  above the first bullet of a `§N` rule tag): `<!-- id: merge-gate -->`. The slug is lowercase kebab-case,
  readable (never a hash), unique within its file. Add an anchor to a heading when you first reference it.
* **Reference it** as `<file>#<slug>` (`workflow.md#merge-gate`,
  `.claude/project_params.md#quality-gate-commands`), or `#<slug>` for an anchor in the same file. A vendored
  `.claude/...` spelling resolves to its source the way `.claude/instructions.yml` maps it; a bare file name
  resolves against every file of that name.
* **`§N` stays in headings** for reading, and a project's `workflow_overrides.md` stays numbered by the vendored
  section it replaces — that is a contract with consumers and does not change. But `§N` is not a valid way to
  *reference* a section: the check rejects it. A line that must name a number (text describing the numbering
  contract itself) carries the literal marker `<!-- check-references: allow -->`; every such marker needs a
  reason in the merge request that adds it, and there is no central allowlist.
* **Paths:** in shipped text (`core/`, `stack/`, `tooling/`) only paths into the shipped instruction trees are
  checked — any other path there names a consumer-side file. In this repository's own files (`README.md`,
  project-owned `.claude/`) every repository path is checked. `docs/` is not scanned.
* **Never delete or rename an anchor** without updating every reference: the check fails on a missing anchor,
  a duplicate anchor in a file, a malformed slug and an anchor that is not directly above a heading.
* A text that ships into a size-budgeted core (`scripts/core-budgets.json`) pays for its anchors in characters;
  `check-core-budget` is the arbiter.

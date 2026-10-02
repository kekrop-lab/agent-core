# Authoring the instructions themselves — rules for `core/`, `stack/` and `tooling/*.md`

For whoever writes or edits a vendored instruction file. Moved verbatim out of `core/workflow.md` §8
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

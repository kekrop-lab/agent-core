# Analyst — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/analyst/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`analyst/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value
the role actually needs is still in `<...>` placeholder form** — so the seeded file always has to exist
and be genuinely answered, not merely present. When there is nothing to fill in, two one-line answers
are legitimate — and they say different things, so pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract is
  enough as written. Replace the whole content with `Role used as-is: no project-specific delta.` plus
  a sentence saying why. Rarely true for the Analyst: the owner and the language of the requirements are
  project facts.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

## Write-boundary configuration (analyst/SKILL.md#scope)

The role's write boundary is read from `.claude/docs-facts.json`: the key `requirements.path` (the
requirements package directory). The role refuses every write while it is missing or unusable.

## The owner (analyst/SKILL.md#statuses)

* Who the product owner is, whose recorded word approves a requirement: `<name or login of the owner>`
* Where the owner's approval is recorded: `<e.g. a comment on the parent Issue of the Task>`

## Language and vocabulary

* Language the requirements are written in: `<e.g. ru>`
* Terms of the product the requirements use, and how they are spelled: `<e.g. "order", not "purchase">`

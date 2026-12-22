# Translator — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/translator/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`translator/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value
the role actually needs is still in `<...>` placeholder form** — so the seeded file always has to exist
and be genuinely answered, not merely present. When there is nothing to fill in, two one-line answers
are legitimate — and they say different things, so pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract is
  enough as written. Replace the whole content with `Role used as-is: no project-specific delta.` plus
  a sentence saying why. Rarely true for the Translator: the key naming convention is a project fact,
  and the role asks instead of inventing one.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

## Write-boundary configuration (translator/SKILL.md#scope)

Two files are the project's to create, because the role's write boundary is read from them and the
role refuses every write while one is unusable: `.claude/ui-translator.json` with the key `glossary`
(an array of application-root-relative file paths, `[]` when the project has no glossary file yet) and, when
the locale directory is not `locales`, `.claude/ui-locale.json` with the key `localeDir`.

## Key naming convention (translator/SKILL.md#content)

* Shape of a key: `<e.g. area.screen.element, lower case, dot-separated>`
* Where a plural group lives and how its forms are suffixed: `<e.g. cart.items_one, cart.items_other>`
* Placeholder syntax of the text: `<e.g. {{name}}>`
* Keys that may never be renamed (stored or sent elsewhere): `<... or "none">`

## Glossary sources (translator/SKILL.md#content)

* Glossary files, the same paths as in `.claude/ui-translator.json`: `<e.g. docs/glossary.csv>`
* Format of a glossary entry: `<e.g. source term; one rendering per locale; a note>`

## Official translations of the subject area (translator/SKILL.md#content)

* Where the official terminology of the project's domain is published, per locale: `<e.g. the publisher's
  translated rulebook, a standards body's term base>`
* When two official sources disagree, which one wins: `<...>`

## Tone and style

* Register and form of address per locale: `<e.g. informal "you" in en, formal in de>`
* Capitalisation and punctuation of buttons, titles and messages: `<...>`

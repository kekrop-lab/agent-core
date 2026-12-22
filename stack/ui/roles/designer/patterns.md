# Designer — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/designer/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`designer/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value
the role actually needs is still in `<...>` placeholder form**. When there is nothing to fill in, two
one-line answers are legitimate, and they say different things:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta.** Replace the whole content with
  `Role used as-is: no project-specific delta.` plus a sentence saying why. Rarely true for the
  Designer: the platforms, locales and render command are always project facts.

Keep both phrases verbatim.

## Platforms and brand (designer/SKILL.md#drawing)

* Target platforms: `<e.g. web, iOS, Android>`
* Brand: `<colours, typography and tone the tokens must express, or the file that holds them>`

## Locales and breakpoints (designer/SKILL.md#drawing)

* Locales shown in every mockup: `<e.g. en, ru, de>`
* Breakpoints shown in every mockup: `<e.g. 360, 768, 1280>`

## Project config (designer/SKILL.md#scope)

* Style layer paths for `.claude/ui-design.json` (`styleLayer`): `<application-root-relative files or directories>`
* Design directory (`designDir`, default `design`): `<application-root-relative directory, or "default">`

## Render command (designer/SKILL.md#self-check)

* Command that renders the mockup to screenshots of every matrix cell (the static frames; the mockup is also interactive), from the platform layer: `<command>`
* Directory the screenshots land in (outside the committed baselines): `<path>`
* CI job whose artifact holds the baselines: `<job name>`

## Hard boundary

Component logic, tests, scripts and documents are never this role's to touch — styles, palette specs and mockups only.

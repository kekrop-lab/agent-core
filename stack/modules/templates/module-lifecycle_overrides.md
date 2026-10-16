# Module Lifecycle Overrides — this project's deviations from the `modules` layer

**Project-owned. Not vendored, not drift-guarded — edit this file freely.** It ships once, seeded by `bootstrap.sh` into `.claude/module-lifecycle_overrides.md` when the `modules` layer is selected and that file does not exist yet; a later re-sync never overwrites it. (The copy under `.claude/stack/modules/templates/` *is* vendored — never edit that one.)

A plain section `## N.` here replaces every rule tagged `§N` in the `modules` layer's role files wholesale; a section `## N. (amend)` (a title may follow the marker) changes only the points it states, each opening with `Replaces <name>:` (the rule's leading bold phrase, or its first words quoted) or `Adds:` (never naming a rule), every unstated rule stays in force, and a `Replaces` naming a rule that does not exist is a HALT. Write a partial edit as an amend section. Where this file is silent, the layer applies verbatim. Number each section by the rule it replaces (`§0`-`§5`), never by its own sequence. Say why in every override. Worked shapes and the section map: `.claude/stack/modules/README.md`. <!-- check-references: allow -->

## No project-specific deviations

This project follows the `modules` layer as written. Its module map, each module's state and its Bucket-B decision ledger are not deviations and are not recorded here — they live where `.claude/project_params.md#document-set-of-record` says.

Delete this section as soon as you write a real override.

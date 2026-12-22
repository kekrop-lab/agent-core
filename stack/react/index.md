<!-- machine-facing: auto-read by every role's SKILL.md#start rule. No prose here — see README.md for that. -->
# React Layer — Role Index

| role | file | when |
|---|---|---|
| coder | screens.md | on-demand: when writing a screen or a layout; screens.md#containers |
| reviewer | screens.md | on-demand: when reviewing a screen or a layout; screens.md#containers |
| coder | structure.md | on-demand: when creating a unit (a component or a hook), a feature or a route; structure.md#palette, structure.md#unit-folder, structure.md#palette-size, structure.md#feature, structure.md#no-shared-feature, structure.md#routing, structure.md#stack |
| reviewer | structure.md | on-demand: when the diff adds or moves files under `src/`; structure.md#palette, structure.md#unit-folder, structure.md#palette-size, structure.md#feature, structure.md#no-shared-feature, structure.md#routing, structure.md#stack |
| tech-writer | structure.md | on-demand: when writing or checking the backend map or the description of a public component; structure.md#backend-map, structure.md#description |
| coder | invariants.md | always |
| reviewer | invariants.md | always |
| coder | structure.md | on-demand: when creating or changing a public component or a port method of the backend map; structure.md#description, structure.md#backend-map |
| reviewer | structure.md | on-demand: when the diff adds or changes a public component or touches the backend map; structure.md#description, structure.md#backend-map |
| coder | structure.md | on-demand: when the CI job `react-structure` is red or the diff changes what it checks; by the rule of the finding: `unit-folder`, `unit-test`, `screen-test` and `jsx-file` structure.md#unit-folder, `palette-size` structure.md#palette-size, `palette` structure.md#palette, `feature-index` and `feature-layout` structure.md#feature, `description` structure.md#description, `feature-styles`, `inline-styles`, `screen-template` and `palette-styles` invariants.md#styles-and-behaviour, `disable-ban` invariants.md#linter |
| reviewer | structure.md | on-demand: when the CI job `react-structure` is red or the diff changes what it checks; by the rule of the finding: `unit-folder`, `unit-test`, `screen-test` and `jsx-file` structure.md#unit-folder, `palette-size` structure.md#palette-size, `palette` structure.md#palette, `feature-index` and `feature-layout` structure.md#feature, `description` structure.md#description, `feature-styles`, `inline-styles`, `screen-template` and `palette-styles` invariants.md#styles-and-behaviour, `disable-ban` invariants.md#linter |
| qa | invariants.md | on-demand: when verifying that the application code keeps its layer boundaries; invariants.md#linter for what the shipped boundaries config checks, invariants.md#layers, invariants.md#feature-entry and invariants.md#adapter-wiring for the rules it checks |

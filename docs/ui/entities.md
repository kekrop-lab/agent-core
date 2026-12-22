### UI-ENT-1 — `ui-entities.cjs` is the one module that finds the entities of a project, and a tool of `stack/ui` that needs them calls it
- **kind:** req
- **depends:** UI-LAY-3, UI-STR-8, UI-STR-9, UI-STR-16, UI-STP-1

The layer ships `.claude/stack/ui/tooling/ui-entities.cjs`, a Node-core-only module that is required and never run, like `ui-files.cjs`.
Given a root directory, it walks the source tree below it, skipping `node_modules`, for a folder named `design` that holds the passport `design/<name>.json` of its parent folder `<name>` (UI-STR-16, UI-STP-1). The parent folder and its `design/` subfolder are one entity (UI-STR-8).
The `design` folder directly under the root is the global design directory (UI-STR-9) and is never the `design/` subfolder of an entity. No configuration key lists where the entities lie, and a tool never walks the tree for them by itself.

### UI-ENT-2 — The path of an entity folder gives its level and its group, by five shapes
- **kind:** req
- **depends:** UI-ENT-1, UI-STR-10, UI-STL-1, UI-STL-2, UI-STL-3, UI-STL-4, UI-DSG-6, UI-ANG-7

The path of the entity folder, relative to the root with `/` separators, is read against the shapes of UI-STL-1 to UI-STL-4: `src/ui/base/<group>/<name>` is a base element of the group `<group>`; `src/ui/blocks/<domain>/<name>` is a block of the group `<domain>`; `src/features/<feature>/blocks/<name>` is a block with no group; `src/features/<feature>/screens/<name>` is a screen and `src/app/layouts/<name>` is a layout, both with no group (UI-STR-10).
The shapes are the same for an Angular and for a React Native project (UI-STL-4). A path that matches none of the five gives no level and no group. A `_support` folder directly in a group or domain folder (UI-ANG-7), and everything below it, matches no shape and is never an entity. The module and the Designer hook (UI-DSG-6) apply these shapes to a path alone, so a folder that holds no passport yet is judged by them too.

### UI-ENT-3 — The module returns one entry per entity, with its level, group, path, passport, resolved contract and resolved `extends`
- **kind:** req
- **depends:** UI-ENT-1, UI-ENT-2, UI-ENT-4, UI-STP-2, UI-STP-3, UI-STP-9, UI-PAL-11

The entries are sorted by `path` in byte order. An entry has `name` (the name of the entity folder), `level` (`base`, `block`, `screen` or `layout`, the `level` of the passport, UI-STP-2), `group` (UI-ENT-2, or `null`), `path` (the entity folder), `passport` (the path of the passport file) and `data` (the parsed passport as written), all paths relative to the root with `/` separators. A base element and a block also have `id` (UI-STP-3).
`extends` is the `path` of the entity that the passport extends (UI-STP-9), or `null`. The resolved `states` is the list of UI-PAL-11 for a base element and a block, and the list of UI-STP-9 for a screen and a layout; a base element and a block also have the resolved `events`, `textSlots` and `styles` of UI-PAL-11.
An entity that has a problem (UI-ENT-4) is returned with `extends` and the resolved keys `null`, and never stops the reading of the others.

### UI-ENT-4 — A problem of an entity is returned with a code, the passport path and a reason, and the codes are `malformed`, `level-mismatch`, `cross-level-extends`, `extends-missing` and `extends-cycle`
- **kind:** req
- **depends:** UI-ENT-3, UI-ENT-5, UI-STP-8, UI-STP-9, UI-STP-12, UI-PAL-1, UI-PAL-9, UI-PAL-15, UI-PAL-17, UI-PAL-19, UI-PAL-29, UI-STR-15, UI-PAL-35

The module returns the problems next to the entries, each `{code, path, reason}` with `path` the passport path, in byte order of `path` then `code`. `malformed`: the passport is invalid JSON, a required key of its level is missing or mistyped (UI-STP-8), the `singleUserBase` of a block is not a non-empty string (UI-STP-12), the `customProperties`, `ownedTags` or `clipped` of a base element or a block is not a list that UI-PAL-17, -19 or -29 describes, an `extends` is not spelled as UI-STP-9 says, a pointer names a missing file (UI-PAL-9), two passports share an `id` (UI-PAL-1), a `base` is no state name or an undeclared state (UI-PAL-15), or `noVisual` breaks UI-PAL-35.
`level-mismatch` and `cross-level-extends` are stated by UI-ENT-5. `extends-missing`: the `extends` names no entity, or an entity whose passport is malformed, so that its contract cannot be resolved. `extends-cycle`: an entity reaches itself through its `extends`; one problem is returned for the cycle, naming its chain.

### UI-ENT-5 — A level that differs from the level of the path, and an `extends` across levels, are problems, never silently accepted
- **kind:** req
- **depends:** UI-ENT-2, UI-ENT-4, UI-STR-15, UI-STR-16, UI-STP-2, UI-STP-9

`level-mismatch`: the `level` of the passport is missing, is not one of the four levels, or differs from the level that the path of the entity folder gives (UI-STR-16, UI-STP-2); an entity folder whose path gives no level (UI-ENT-2) is a mismatch too.
`cross-level-extends`: the entity that an `extends` names has another level than the extending one (UI-STR-15, UI-STP-9), for example a block that extends a base element, or a screen that extends a block. The entity is judged by the level of its passport, and the problem names both entities. A layout passport has no `extends` (UI-STR-15), so a layout that has the key is `malformed` (UI-ENT-4).

### UI-ENT-6 — A root that holds a directory of the old layout makes the module raise an error that names the migration section, and returns no entities in its place
- **kind:** req
- **depends:** UI-ENT-1, UI-STR-17, UI-LNK-2, UI-AFF-7

Before it reads any entity, the module looks under the root for the directories of UI-STR-17: `design/palette`, `design/samples`, `design/style/screens`, `src/features/<feature>/pages`, `src/features/<feature>/components` and a folder directly under `src/ui` other than `base` and `blocks`. It looks at the directory only, whatever it holds.
When it finds one it raises an error and returns nothing, neither entities nor an empty list. The message names every directory found, relative to the root, and the section "Migrating from the old layout" of `stack/ui/README.md`. A tool that calls the module ends with that message and the exit code its own contract gives for a usage error (UI-LNK-2, UI-AFF-7), never with a result.

### UI-ENT-7 — The module's walk skips every directory that holds the board's marker `.ui-board`, with everything below it
- **kind:** req
- **depends:** UI-ENT-1, UI-BRD-2

Besides `node_modules` (UI-ENT-1), the walk of the module does not enter a directory that directly holds the file `.ui-board`, the marker a build of `ui-board.cjs` writes in its output directory (UI-BRD-2). Nothing below such a directory is read, so the passports the board copied below `files/` are never entities, for a board built into a directory inside the root.
The skip is made by the module alone, so every tool that finds entities through it (UI-ENT-1), among them `ui-affected.cjs`, `ui-linkage.cjs` and `ui-board.cjs`, inherits it the same way; none of them has a skip of its own. It is the marker, not a name or a place, that decides: a directory without the marker is walked, whatever it is called.

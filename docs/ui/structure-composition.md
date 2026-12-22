### UI-SCK-1 — `ui-composition.cjs` is the one module that reads the templates of the entities, and a tool that needs what an entity is built from calls it
- **kind:** req
- **depends:** UI-LAY-3, UI-ENT-1, UI-ENT-3, UI-ENT-4, UI-SCK-2, UI-SCK-32, UI-SCK-34, UI-SCK-35

The layer ships `.claude/stack/ui/tooling/ui-composition.cjs`, a Node-core-only module that is required and never run, like `ui-entities.cjs` (UI-ENT-1). Given a root directory it calls the entity discovery and returns `{entities, problems, support}`: `problems` are those of the discovery (UI-ENT-4), `support` the entries of UI-SCK-32, and `entities` has one `{entity, composition}` per entity, sorted by the `path` of `entity` in byte order: `entity` is the discovery entry of UI-ENT-3 as it is, `composition` the record of UI-SCK-2, never merged into one object.
It reads, through the adapters (UI-SCK-35), files of the entity folder outside `design/` and the component files of UI-SCK-32, and writes nothing. A tool that needs what an entity is built from reads these entries and never parses a template itself.
No framework is asked of the project and the module names none: the adapters are those of the vendored layers (UI-SCK-34), and a root may hold entities read by different adapters.

### UI-SCK-2 — The composition record of an entity has the lists `uses`, `slots`, `foreign` and `unreadable`, each sorted, and an entity never uses itself
- **kind:** req
- **depends:** UI-SCK-1, UI-SCK-6, UI-SCK-35, UI-SCK-45, UI-STP-3, UI-STR-1

`uses` has one object `{path, level, id, file, line}` per other entity that the template uses: `path` and `level` are those of the used entity, `id` its `DS-` ID or `null` for a screen or a layout (UI-STP-3), `file` the template file and `line` the first line of the use (1-based). It holds every level, so a tool tells a base element, a block, a screen and a layout apart (UI-STR-1). Sorted by `path`.
`slots` has `{file, line}` for each element that stands for the place of a screen in a layout. `foreign` has `{name, file, line}` for each element that is neither a use, a container (UI-SCK-6) nor a slot. `unreadable` has `{file, line, reason}` for each template or file an adapter cannot read (UI-SCK-35), and for a file of UI-SCK-45. These three are sorted by `file`, then `line`.
An entity with no template has four empty lists. An element used twice is one entry of `uses`, at its first line.

### UI-SCK-6 — The layout containers are those the platform allows in a screen, each adapter holds its own list, and a container is never a use and never foreign
- **kind:** req
- **depends:** UI-SCK-35

Each adapter (UI-SCK-35) holds the one list of the layout containers of its platform and no other source of it. Where the platform layer has a check that judges screen markup, they are the containers that check allows in a screen, so a change of its list is a change of the adapter; where it has none, the list of the adapter stands alone. The shared module holds no list.
A container is never a use and never foreign. A slot is not a container.

### UI-SCK-20 — The `slots` of the composition record are the places in the template, and the `slots` of a layout passport stay in the passport data
- **kind:** req
- **depends:** UI-SCK-1, UI-SCK-2, UI-STP-7, UI-ENT-3

The `composition` of an entry (UI-SCK-1) sits next to the discovery entry `entity`, whose `data` is the passport as written (UI-ENT-3). So the layout passport's `slots` (UI-STP-7), the named slots with their blocks, are read from `entity.data.slots`, and the record's `slots` (UI-SCK-2), the places where a layout puts a screen, from `composition.slots`.
Neither list replaces, hides or is merged into the other, for a layout and for every other level.

### UI-SCK-32 — The reader returns in `support` one entry per component file below a `_support/` folder of a group or a domain, with the composition record of that file alone
- **kind:** req
- **depends:** UI-SCK-1, UI-SCK-2, UI-SCK-35, UI-ENT-2

The root walk (skipping `node_modules`) finds each folder `_support` that lies directly in a group folder `src/ui/base/<group>/` or a domain folder `src/ui/blocks/<domain>/` (UI-ENT-2); it is no entity and is not in `entities`. Every folder below it is read at any depth, a folder named `design` included: the exclusion of `design/` is that of an entity folder and does not apply in `_support/`. Each component file there is one entry `{file, composition}`: `file` is its path relative to the root with `/` separators, and `composition` the record of UI-SCK-2 for the templates of that file alone.
A component file is a file that an adapter reads and counts as a component (UI-SCK-35); the adapter follows from the file.
The entries are sorted by `file` in byte order. A folder with no component file adds none, and a file with no component is no entry.

### UI-SCK-1 — `ui-composition.cjs` is the one module that reads the templates of the entities, and a tool that needs what an entity is built from calls it
- **kind:** req
- **depends:** UI-LAY-3, UI-ENT-1, UI-ENT-3, UI-ENT-4, UI-SCK-2, UI-SCK-3, UI-SCK-5, UI-SCK-18, UI-SCK-32

The layer ships `.claude/stack/ui/tooling/ui-composition.cjs`, a Node-core-only module that is required and never run, like `ui-entities.cjs` (UI-ENT-1). Given a root directory it calls the entity discovery and returns `{entities, problems, support}`, `support` being the entries of UI-SCK-32, and: `problems` are those of the discovery (UI-ENT-4), and `entities` has one entry `{entity, composition}` per entity of the discovery, sorted by the `path` of `entity` in byte order: `entity` is the discovery entry of UI-ENT-3 as it is, and `composition` is the record of UI-SCK-2. The two are never merged into one object.
It reads the files of the entity folder outside `design/`, and the component files of UI-SCK-32, and writes nothing. A tool that needs to know what an entity is built from reads these entries and never parses a template itself.
The platform is not asked of the project: the adapter of each entity follows from its files (UI-SCK-3, UI-SCK-5), and a root may hold entities of both.

### UI-SCK-2 — The composition record of an entity has the lists `uses`, `slots`, `foreign` and `unreadable`, each sorted, and an entity never uses itself
- **kind:** req
- **depends:** UI-SCK-1, UI-SCK-3, UI-SCK-4, UI-SCK-5, UI-SCK-6, UI-STP-3, UI-STR-1

`uses` has one object `{path, level, id, file, line}` per other entity that the template uses: `path` and `level` are those of the used entity, `id` its `DS-` ID or `null` for a screen or a layout (UI-STP-3), `file` the template file and `line` the first line of the use (1-based). It holds every level, so a tool tells a base element, a block, a screen and a layout apart (UI-STR-1). Sorted by `path`.
`slots` has `{file, line}` for each element that stands for the place of a screen in a layout (UI-SCK-4). `foreign` has `{name, file, line}` for each element that is neither a use, a container nor a slot (UI-SCK-6). `unreadable` has `{file, line, reason}` for each template or file the adapter cannot read (UI-SCK-3, UI-SCK-5). These three are sorted by `file`, then `line`.
An entity with no template has four empty lists. An element used twice is one entry of `uses`, at its first line.
### UI-SCK-3 — The Angular adapter reads the inline `template` and the `templateUrl` file of every component of the entity folder
- **kind:** req
- **depends:** UI-SCK-1, UI-SCK-2, UI-ANG-61, UI-ANG-67

A component file is a `.ts` file in the entity folder outside `design/`, not a `*.spec.ts`, `*.stories.ts` or `*.d.ts`, that holds `@Component(` outside a comment. Its template is the string literal of `template` and the file named by the string literal of `templateUrl`, resolved from the component file; the templates of all the component files of the folder are read together.
An element is an opening or self-closing tag. Text, comments, interpolation, attribute values and the control flow `@if`, `@for`, `@switch`, `@defer` and `@let` are not elements.
A `template` or `templateUrl` that is not a string literal is `unreadable`, with the line of the property. A `templateUrl` whose file is absent from the tree is skipped, as in UI-ANG-67: the Angular build reports it.

### UI-SCK-4 — An Angular element is a use when its tag is the `selector` of a component of another entity, a slot when it is `router-outlet`, a container or a foreign element otherwise
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-3, UI-SCK-6, UI-ANG-66

The selectors are collected from the component files of every entity folder (UI-SCK-3), so the walk is over entities and no folder name decides. Only a selector that is a single hyphenated element name counts and the tag is compared case-sensitively, as UI-ANG-66 says; a component with an attribute selector makes no tag a use.
A tag that equals such a selector is a use of the entity whose folder holds that component. A tag that is `router-outlet` is a slot. A tag of the containers of UI-SCK-6 (compared case-insensitively) is nothing. Every other tag is foreign: `p`, `button`, `svg`, and a component that no entity folder holds.
When two entities declare the same selector, the tag is a use of the one whose `path` is first in byte order. A tag that equals a selector of a component of the entity itself is foreign, not a use: an entity never uses itself.

### UI-SCK-5 — The React Native adapter reads the JSX of the `.tsx` and `.jsx` files of the entity folder and finds a use by the import of its name
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-6, UI-SCK-18, UI-LAY-3, UI-RN-61, UI-LNK-13, UI-LNK-14, UI-LNK-17, UI-LNK-22

A file read is a `.tsx` or `.jsx` file in the entity folder outside `design/`, not a `*.test.*`, `*.spec.*` or `*.stories.*`. The module has no TypeScript parser (UI-LAY-3): it scans the file, skipping comments and string literals, for JSX opening and self-closing elements, and a file whose scan cannot end (an unterminated comment, string or template) is `unreadable`.
The name of an element is looked up in the imports of the file. An import is resolved by UI-LNK-17 and UI-LNK-22; a result outside every entity folder is followed through its `export ... from` re-exports (UI-LNK-14) to the first file that lies in one; an `export * from` resolves a name only when its target declares that name. A name that resolves to a file in the folder of another entity is a use of it.
What an element that is not a use is, UI-SCK-18 states.

### UI-SCK-6 — The layout containers are those the platform lint allows in a screen: for Angular the tags of UI-ANG-61, for React Native the six of UI-RN-57 and the fragment
- **kind:** req
- **depends:** UI-SCK-4, UI-SCK-5, UI-ANG-61, UI-RN-57

For Angular the containers are the tags `div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol`, `li`, `ng-container` and `ng-template`, the list of UI-ANG-61. For React Native they are `View`, `ScrollView`, `SafeAreaView`, `KeyboardAvoidingView`, `FlatList` and `SectionList`, and the fragment (`<>`, `React.Fragment` or `Fragment` from `react`), the list of UI-RN-57.
The module holds one list per platform and no other source of it; a change of the list in the platform lint is a change here. A container is never a use and never foreign. `router-outlet` is not a container but the slot of UI-SCK-4.

### UI-SCK-18 — In React Native a container of the platform and the fragment are nothing, and every other element that is not a use is foreign
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-5, UI-SCK-6, UI-RN-61

A name imported from `react-native` or `react-native-safe-area-context` that is a container of UI-SCK-6 (UI-RN-61), and the fragment, are nothing: neither a use nor foreign. A container name that is imported from another package is foreign.
Every other element is foreign: a member element such as `Animated.View`, a name that resolves to no entity (UI-SCK-5) and a primitive such as `Text`. There is no slot: the place of a screen in a layout is an expression, not an element, so the list `slots` of a composition record (UI-SCK-2) is empty.

### UI-SCK-20 — The `slots` of the composition record are the places in the template, and the `slots` of a layout passport stay in the passport data
- **kind:** req
- **depends:** UI-SCK-1, UI-SCK-2, UI-STP-7, UI-ENT-3

The `composition` of an entry (UI-SCK-1) sits next to the discovery entry `entity`, whose `data` is the passport as written (UI-ENT-3). So the layout passport's `slots` (UI-STP-7), the named slots with their blocks, are read from `entity.data.slots`, and the record's `slots` (UI-SCK-2), the places where a layout puts a screen, from `composition.slots`.
Neither list replaces, hides or is merged into the other, for a layout and for every other level.

### UI-SCK-32 — The reader returns in `support` one entry per component file below a `_support/` folder of a group or a domain, with the composition record of that file alone
- **kind:** req
- **depends:** UI-SCK-1, UI-SCK-2, UI-SCK-3, UI-SCK-4, UI-SCK-5, UI-SCK-18, UI-ENT-2, UI-ANG-7

The root walk (skipping `node_modules`) finds each folder `_support` that lies directly in a group folder `src/ui/base/<group>/` or a domain folder `src/ui/blocks/<domain>/` (UI-ENT-2); it is no entity and is not in `entities`. Every folder below it is read at any depth, a folder named `design` included: the exclusion of `design/` in UI-SCK-3 and UI-SCK-5 is that of an entity folder and does not apply in `_support/`. Each component file there is one entry `{file, composition}`: `file` is its path relative to the root with `/` separators, and `composition` the record of UI-SCK-2 for the templates of that file alone.
A component file is, for Angular, a file of UI-SCK-3 that holds `@Component(` (a spec, a story and a `.d.ts` file are not read), and for React Native a file the adapter of UI-SCK-5 reads. The adapter follows from the file.
The entries are sorted by `file` in byte order. A folder with no component file adds none, and a file with no component is no entry.

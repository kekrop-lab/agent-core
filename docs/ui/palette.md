### UI-PAL-1 — A palette element is a base element or a block, described by the passport in the `design/` subfolder of its folder
- **kind:** req
- **depends:** UI-STP-1, UI-STP-3

Each palette element is exactly one passport `design/<folder-name>.json` in the folder of its entity (UI-STP-1); the spec's `id` is the element's ID (UI-STP-3), and no two specs carry the same `id`. The palette is found by walking the source tree for these passports, not by a configured directory.
The format is stack-neutral: a spec names no framework, style language or file kind. JSON is chosen so that every script that reads a palette parses the same bytes without a dialect.

### UI-PAL-2 — An element ID is `DS-` plus uppercase segments and is stable for the element's whole life
- **kind:** req

An ID matches `DS-[A-Z0-9]+(-[A-Z0-9]+)*`, for example `DS-FIELD-TEXT`. It is never renamed and never reused for another element: a renamed element is a new element, and the old ID is removed from the palette.

### UI-PAL-3 — An element carries a positive integer version that changes when a component must follow
- **kind:** req
- **depends:** UI-PAL-2

`version` is a JSON integer of 1 or more, written without a fraction or exponent. It is increased whenever a change obliges implementing components to change: a size, variant, state, event or text slot added, removed or changed in meaning.
A purely visual change that only touches the element's styles does not change the version, because components render the Designer's styles and need no change.

### UI-PAL-4 — A spec has eight required keys, `extends`, `base`, `customProperties` and `ownedTags` are its optional keys, and every reader ignores any other key
- **kind:** req
- **depends:** UI-PAL-1, UI-PAL-2, UI-PAL-3, UI-PAL-5, UI-PAL-9, UI-PAL-10, UI-PAL-11, UI-PAL-13, UI-PAL-17, UI-PAL-19, UI-STP-2, UI-STP-5

The eight required keys are `id`, `version`, `sizes`, `variants`, `states`, `events`, `textSlots` and `styles` (UI-PAL-5 to UI-PAL-9). A missing required key, or a value of the wrong JSON type, makes the spec malformed. Besides them the passport of a base element or a block carries `level` (UI-STP-2), and that of a block `builtFrom` (UI-STP-5).
The optional keys are `extends` (UI-PAL-10), `base` (UI-PAL-13), `customProperties` (UI-PAL-17) and `ownedTags` (UI-PAL-19). In a spec with `extends` the own `states` may be empty, because the resolved `states` must be non-empty (UI-PAL-11); the other seven keys stay required.
A key outside these is ignored by the linkage check, so another reader of the palette can add one without breaking the check.

### UI-PAL-5 — Sizes and variants are lists of unique lowercase names and may be empty
- **kind:** req
- **depends:** UI-PAL-4

`sizes` and `variants` are JSON arrays of strings, each matching `[a-z0-9]+(-[a-z0-9]+)*` and unique within its array. An element with a single look has empty arrays.

### UI-PAL-6 — States are named and each names a sample of that state
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-9, UI-PAL-11, UI-WEB-296

`states` is an array of objects `{"name": ..., "sample": ...}`, non-empty once resolved (UI-PAL-11; the own array of a spec with `extends` may be empty, UI-PAL-4). `name` follows the naming rule of UI-PAL-5 (for example `default`, `hover`, `focus`, `disabled`, `error`) and is unique within the element.
`sample` is the pointer of UI-PAL-9 to a sample that shows the element in exactly that state, so every state of every element is browsable and comparable.
A state object may also carry the optional key `shotOutset`, which only the web screenshot layer reads (UI-WEB-296); it is no other reader's concern.

### UI-PAL-7 — Events are named by meaning, not by a platform event
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5

`events` is an array of objects `{"name": ..., "meaning": ..., "payload": ...}`. `name` follows UI-PAL-5 and is unique within the element; `meaning` is a non-empty sentence saying what the user did or intends; `payload` is optional and names the value handed to the listener.
Example: `{"name": "change", "meaning": "the user changed the text", "payload": "value"}`. How a platform raises it (DOM event, React Native callback, Angular output) is the platform layer's business.

### UI-PAL-8 — Text slots name every piece of text a component must receive
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5

`textSlots` is an array of objects `{"name": ..., "purpose": ...}` with `name` as in UI-PAL-5, unique within the element, and `purpose` a non-empty sentence. Text reaches the element only through its slots; a spec holds no literal user-facing string and no translation key.

### UI-PAL-9 — Pointers to styles and samples are repo-relative paths to files that exist
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-6, UI-STP-10, UI-STP-11

`styles` is a non-empty array of pointers to the files that carry the element's styles; a `sample` of UI-PAL-6 is a pointer to a sample file. A pointer is a repo-root-relative path with `/` separators that stays inside the repository and names an existing file.
The own pointers of a spec name files in the `design/` subfolder of the element's own folder: the stylesheet and the samples (UI-STP-10, UI-STP-11).
The spec says nothing about the kind of file behind a pointer (CSS, a `*.styles.ts` object, HTML): that is the platform layer's business.

### UI-PAL-10 — An element may extend one element of its own level with `extends`, to a chain of any depth
- **kind:** req
- **depends:** UI-PAL-2, UI-PAL-3, UI-PAL-4, UI-PAL-11, UI-LNK-16, UI-STR-15

`extends` is a string `DS-<BASE>@<version>`: the ID of the extended element (UI-PAL-2), `@`, and the version of it the element was written against, spelled by the version rules of UI-LNK-16. A base element extends only a base element and a block only a block (UI-STR-15). An element extends at most one other; that one may itself extend another, to any depth.
The spec has no syntax to remove an inherited entry: an element adds entries and replaces inherited ones by name (UI-PAL-11).

### UI-PAL-11 — The resolved contract of an element is its base's resolved contract, then its own entries
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-6, UI-PAL-7, UI-PAL-8, UI-PAL-9, UI-PAL-10

`sizes` and `variants`: the union of the base's and the own entries, base order first. `states`, `events` and `textSlots`: matched by `name`; an own entry with the name of an inherited one replaces it in place, and new ones are appended after the inherited ones.
`styles`: the base's resolved styles first, then the element's own ones in byte order, duplicate pointers dropped; the own `styles` of a spec are read in byte order whatever order the file lists them in. The resolved `states` must be non-empty.

### UI-PAL-12 — Every reader that needs an element's contract uses the resolved contract
- **kind:** req
- **depends:** UI-PAL-11, UI-LNK-32, UI-AFF-14, UI-EST-2

The linkage map (UI-LNK-32), the affected-components selection (UI-AFF-14), the estimate (UI-EST-2) and the enumeration of the states of an element for the accessibility and screenshot checks read the resolved contract (UI-PAL-11), never the own entries of a spec alone.
For a derived element, that enumeration takes one sample per resolved state from the derived element's own samples, exactly as for any element, and never falls back to the samples of the base.

### UI-PAL-13 — The optional `base` key of a base element or a block names one of its states as the base state that combinations of states are composed against
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-6, UI-PAL-14, UI-PAL-15, UI-STP-8, UI-WEB-221

`base` is a string that follows the naming rule of UI-PAL-5 and names a state of the element (UI-PAL-6): the base state, the state whose sample an instance that names several states is composed against (UI-WEB-221). A spec without `base` takes its base state as UI-PAL-14 says.
A `base` that is not a string or not a name makes the spec malformed, and one that names no declared state is a finding (UI-PAL-15). A screen passport and a layout passport define no such key and ignore it (UI-STP-8).

### UI-PAL-14 — The base state of an element resolves under `extends` like its other fields: its own `base`, else the one it inherits, else `default`
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-PAL-12, UI-PAL-13

The resolved base state of an element is the `base` of its own spec when the spec has one; otherwise the resolved base state of the element it extends (UI-PAL-10), down the whole chain; when neither the spec nor the chain has a `base`, it is the state `default` if the resolved states (UI-PAL-11) declare one, and the element has no base state otherwise.
The name is looked up among the resolved states, so an own `base` may name an inherited state, and a state that an element replaces by name stays the base state with the sample of the replacing one. A reader that needs the base state gets it with the resolved states (UI-PAL-12).

### UI-PAL-15 — A `base` that names a state the resolved element does not declare is a palette finding: the spec is malformed
- **kind:** req
- **depends:** UI-ENT-3, UI-ENT-4, UI-LNK-9, UI-PAL-11, UI-PAL-13, UI-PAL-14

When the resolved states (UI-PAL-11) hold no state with the name of the own `base` of a spec, the spec is malformed (UI-ENT-4, UI-LNK-9): the finding names the passport, the key and the missing state, and the entity gets no resolved contract (UI-ENT-3), as for any other problem of an entity.
A spec without `extends` is judged on its own states; a spec with `extends` is judged after the resolution of UI-PAL-14, since the name may be an inherited state. A `base` inherited through the chain never names a missing state, because an element only adds states and replaces them by name (UI-PAL-11).

### UI-PAL-16 — Every reader and validator of a palette spec judges `base` by UI-PAL-13 to UI-PAL-15, so one passport is malformed for all of them or for none
- **kind:** req
- **depends:** UI-PAL-13, UI-PAL-14, UI-PAL-15, UI-EST-35, UI-ENT-4, MCP-WI-30, MCP-WI-35

The palette reader (UI-ENT-4), the validation of the draft spec of a new element (UI-EST-35) and the validation of the passports of the default branch that the server makes for the UI-elements field (MCP-WI-30) reach the same verdict on `base`: its type and spelling, its name against the declared states, and its resolution under `extends`.
The one exception is the server, which does not resolve `extends`: it judges the name against the declared states only for a spec without `extends`, so for a spec with `extends` a `base` that names no state of the resolved element is malformed for the reader and the draft validation but not for the server (MCP-WI-35).

### UI-PAL-17 — The optional `customProperties` key of a base element or a block lists the CSS custom properties that an instance of the element may own in its `style`
- **kind:** req
- **depends:** UI-PAL-4, UI-STP-8, UI-ENT-4, UI-WEB-380

`customProperties` is a JSON array of strings, each a custom property name: `--` followed by one or more of the letters `A-Z` and `a-z`, the digits, `-` and `_`, compared with letter case, and unique within the array. The array may be empty, which means the same as an absent key: the element lists no property. The name `--` alone is no name.
A value that is not an array, an entry that is not a string or not such a name, or a name listed twice makes the spec malformed (UI-ENT-4). A screen passport and a layout passport define no such key and ignore it (UI-STP-8). What a non-empty list allows in a sample is told by UI-WEB-380.

### UI-PAL-18 — The list `customProperties` belongs to the own spec of an element: `extends` does not inherit it, and a reader that needs it takes it from the own spec
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-10, UI-PAL-11, UI-PAL-12, UI-PAL-17, UI-WEB-380

An element that extends another (UI-PAL-10) has the names that its own spec lists and no name of the element it extends, to any depth, so an element that lists none has an empty list whatever the chain lists. The list is no entry of the resolved contract that UI-PAL-11 builds: it is not merged, replaced by name or removed along the chain.
A reader that judges a sample against the list (UI-WEB-380) reads it from the own spec of the element for which the sample is read, and the palette reader reports a wrong value of the key on the own spec of the element that carries it (UI-PAL-17). A reader other than these ignores the key (UI-PAL-4).

### UI-PAL-19 — The optional `ownedTags` key of a base element or a block lists the root tags that an instance of the element may choose
- **kind:** req
- **depends:** UI-PAL-4, UI-STP-8, UI-ENT-4, UI-WEB-407

`ownedTags` is a JSON array of strings, each a tag name: a letter `a-z` followed by any of the letters `a-z`, the digits and `-`, compared with letter case, and unique within the array. The array is non-empty; an absent key means that the element owns no root tag, and an empty array has no meaning of its own.
A value that is not an array, an empty array, an entry that is not a string or not such a name, or a name listed twice makes the spec malformed (UI-ENT-4). A screen passport and a layout passport define no such key and ignore it (UI-STP-8). What a non-empty list allows in a sample and in an instance is told by UI-WEB-407.

### UI-PAL-20 — The list `ownedTags` belongs to the own spec of an element: `extends` does not inherit it, and a reader that needs it takes it from the own spec
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-10, UI-PAL-11, UI-PAL-12, UI-PAL-19, UI-WEB-407

An element that extends another (UI-PAL-10) has the tags that its own spec lists and no tag of the element it extends, to any depth, so an element that lists none owns no root tag whatever the chain lists. The list is no entry of the resolved contract that UI-PAL-11 builds: it is not merged, replaced by name or removed along the chain.
A reader that judges a sample or an instance against the list (UI-WEB-407) reads it from the own spec of the element whose root tag is judged, and the palette reader reports a wrong value of the key on the own spec of the element that carries it (UI-PAL-19). A reader other than these ignores the key (UI-PAL-4).

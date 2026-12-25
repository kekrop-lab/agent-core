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
- **depends:** UI-PAL-2, UI-PAL-28

`version` is a JSON integer of 1 or more, written without a fraction or exponent. It is increased whenever a change obliges implementing components to change: a size, variant, state, event or text slot added, removed or changed in meaning.
A purely visual change that only touches the element's styles does not change the version, because components render the Designer's styles and need no change. Nor does a change to the optional key `clipped` (UI-PAL-28): it records where the styles cut text and obliges no component to change.

### UI-PAL-4 — A spec has eight required keys, `extends`, `dropStates`, `base`, `customProperties`, `ownedTags`, `clipped` and `ownedAttributes` are its optional keys, and every reader ignores any other key
- **kind:** req
- **depends:** UI-PAL-1, UI-PAL-2, UI-PAL-3, UI-PAL-5, UI-PAL-9, UI-PAL-10, UI-PAL-11, UI-PAL-13, UI-PAL-17, UI-PAL-19, UI-PAL-22, UI-PAL-28, UI-PAL-40, UI-STP-2, UI-STP-5, UI-WEB-558

The eight required keys are `id`, `version`, `sizes`, `variants`, `states`, `events`, `textSlots` and `styles` (UI-PAL-5 to UI-PAL-9). A missing required key, or a value of the wrong JSON type, makes the spec malformed. Besides them the passport of a base element or a block carries `level` (UI-STP-2), and that of a block `builtFrom` (UI-STP-5).
The optional keys are `extends` (UI-PAL-10), `dropStates` (UI-PAL-22), `base` (UI-PAL-13), `customProperties` (UI-PAL-17), `ownedTags` (UI-PAL-19), `clipped` (UI-PAL-28) and `ownedAttributes` (UI-PAL-40). In a spec with `extends` the own `states` may be empty, because the resolved `states` must be non-empty (UI-PAL-11); the other seven keys stay required.
A key outside these is ignored by the linkage check, so another reader of the palette can add one without breaking the check. A well-formed `clipped` is read only by the web class-ownership check (UI-WEB-558).

### UI-PAL-5 — Sizes and variants are lists of unique lowercase names and may be empty
- **kind:** req
- **depends:** UI-PAL-4

`sizes` and `variants` are JSON arrays of strings, each matching `[a-z0-9]+(-[a-z0-9]+)*` and unique within its array. An element with a single look has empty arrays.

### UI-PAL-6 — States are named and each names a sample of that state, unless it has no visual
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-9, UI-PAL-11, UI-PAL-22, UI-WEB-296, UI-PAL-34

`states` is an array of objects `{"name": ..., "sample": ...}` or `{"name": ..., "noVisual": true}`, non-empty once resolved (UI-PAL-11; the own array of a spec with `extends` may be empty, UI-PAL-4). `name` follows the naming rule of UI-PAL-5 (for example `default`, `hover`, `focus`, `disabled`, `error`) and is unique within the element.
`sample` is the pointer of UI-PAL-9 to a sample that shows the element in exactly that state, so every state of every element is browsable and comparable. The one exception is a state that renders nothing: it carries `noVisual: true` and has no `sample` (UI-PAL-34).
The states an element declares are the states of its resolved list (UI-PAL-11): a state that the element drops with `dropStates` (UI-PAL-22) is not declared by it, whatever the element it extends declares.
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
- **depends:** UI-PAL-2, UI-PAL-3, UI-PAL-4, UI-PAL-11, UI-PAL-22, UI-LNK-16, UI-STR-15

`extends` is a string `DS-<BASE>@<version>`: the ID of the extended element (UI-PAL-2), `@`, and the version of it the element was written against, spelled by the version rules of UI-LNK-16. A base element extends only a base element and a block only a block (UI-STR-15). An element extends at most one other; that one may itself extend another, to any depth.
The spec has no syntax to remove an inherited entry other than `dropStates` for states (UI-PAL-22): an element adds entries and replaces inherited ones by name (UI-PAL-11).

### UI-PAL-11 — The resolved contract of an element is its base's resolved contract, minus the states it drops, then its own entries
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-6, UI-PAL-7, UI-PAL-8, UI-PAL-9, UI-PAL-10, UI-PAL-22

`sizes` and `variants`: the union of the base's and the own entries, base order first. `states`, `events` and `textSlots`: matched by `name`; an own entry with the name of an inherited one replaces it in place, and new ones are appended after the inherited ones. For `states` the inherited ones are the base's resolved states without the names in the own `dropStates` (UI-PAL-22), and the own entries are then matched against what is left and appended to it.
`styles`: the base's resolved styles first, then the element's own ones in byte order, duplicate pointers dropped; the own `styles` of a spec are read in byte order whatever order the file lists them in. The resolved `states` must be non-empty.

### UI-PAL-12 — Every reader that needs an element's contract uses the resolved contract
- **kind:** req
- **depends:** UI-PAL-11, UI-LNK-32, UI-AFF-14, UI-EST-2, UI-PAL-34

The linkage map (UI-LNK-32), the affected-components selection (UI-AFF-14), the estimate (UI-EST-2) and the enumeration of the states of an element for the accessibility and screenshot checks read the resolved contract (UI-PAL-11), never the own entries of a spec alone.
For a derived element, that enumeration takes one sample per resolved state that has a visual (none for a state with `noVisual`, UI-PAL-34) from the derived element's own samples, exactly as for any element, and never falls back to the samples of the base.

### UI-PAL-13 — The optional `base` key of a base element or a block names one of its states as the base state that combinations of states are composed against
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-6, UI-PAL-14, UI-PAL-15, UI-STP-8, UI-WEB-221

`base` is a string that follows the naming rule of UI-PAL-5 and names a state of the element (UI-PAL-6): the base state, the state whose sample an instance that names several states is composed against (UI-WEB-221). A spec without `base` takes its base state as UI-PAL-14 says.
A `base` that is not a string or not a name makes the spec malformed, and one that names no declared state is a finding (UI-PAL-15). A screen passport and a layout passport define no such key and ignore it (UI-STP-8).

### UI-PAL-14 — The base state of an element resolves under `extends` like its other fields: its own `base`, else the one it inherits, else `default`
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-PAL-12, UI-PAL-13, UI-PAL-23, UI-PAL-34, UI-PAL-35

The resolved base state of an element is the `base` of its own spec when the spec has one; otherwise the resolved base state of the element it extends (UI-PAL-10), down the whole chain; when neither the spec nor the chain has a `base`, it is the state `default` if the resolved states (UI-PAL-11) declare one that has a visual (no `noVisual`, UI-PAL-34), and the element has no base state otherwise.
The name is looked up among the resolved states, so an own `base` may name an inherited state, and a state that an element replaces by name stays the base state with the sample of the replacing one. A reader that needs the base state gets it with the resolved states (UI-PAL-12). The resolved base state is never a dropped state: the `dropStates` of the same spec may not name it (UI-PAL-23), and it is judged after the resolution of this fact.

### UI-PAL-15 — A `base` that names a state the resolved element does not declare is a palette finding: the spec is malformed
- **kind:** req
- **depends:** UI-ENT-3, UI-ENT-4, UI-LNK-9, UI-PAL-11, UI-PAL-13, UI-PAL-14, UI-PAL-22, UI-PAL-23

When the resolved states (UI-PAL-11) hold no state with the name of the own `base` of a spec, the spec is malformed (UI-ENT-4, UI-LNK-9): the finding names the passport, the key and the missing state, and the entity gets no resolved contract (UI-ENT-3), as for any other problem of an entity.
A spec without `extends` is judged on its own states; a spec with `extends` is judged after the resolution of UI-PAL-14, since the name may be an inherited state. An own `base` that names a state the element drops with `dropStates` (UI-PAL-22) names a state that the resolved states hold no longer, so it is the same finding. A `base` inherited through the chain never names a missing state, because an element only adds states, replaces them by name and may not drop its resolved base state (UI-PAL-11, UI-PAL-23).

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
- **depends:** UI-PAL-4, UI-PAL-10, UI-PAL-11, UI-PAL-12, UI-PAL-17, UI-WEB-380, UI-RCT-71

An element that extends another (UI-PAL-10) has the names that its own spec lists and no name of the element it extends, to any depth, so an element that lists none has an empty list whatever the chain lists. The list is no entry of the resolved contract that UI-PAL-11 builds: it is not merged, replaced by name or removed along the chain.
A reader that judges a sample against the list (UI-WEB-380) reads it from the own spec of the element for which the sample is read; a reader that judges the `style` of a palette component (UI-RCT-71) reads it from the own spec of each element that the component declares; and the palette reader reports a wrong value of the key on the own spec of the element that carries it (UI-PAL-17). A reader other than these ignores the key (UI-PAL-4).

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

### UI-PAL-22 — The optional `dropStates` key of a derived element lists inherited states it does not have, and the resolved states are the base's minus them, then the own ones
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-6, UI-PAL-10, UI-PAL-11, UI-PAL-23, UI-PAL-24, UI-PAL-27

`dropStates` is a JSON array of state names, each spelled by the naming rule of UI-PAL-5, in a spec that has `extends` (UI-PAL-10). It names states of the element it extends that the derived element genuinely does not have, for example a state of an interaction the derived element does not offer. An absent key and an empty array drop nothing.
The resolved `states` of the element are the resolved `states` of the element it extends, in their order, minus the names in its own `dropStates`, then its own `states` as UI-PAL-11 says: an own entry with the name of a state that is left replaces it in place, and the others are appended. A state that is dropped is no resolved state of the element and has no sample to give.
What makes the key malformed is UI-PAL-23, what a dropped state is for the readers is UI-PAL-24, and how a drop carries down the chain is UI-PAL-27.

### UI-PAL-27 — A dropped state stays dropped down the chain, and a further element may declare a state of that name again as an ordinary own state
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-PAL-22, UI-PAL-23

An element that extends a derived one (UI-PAL-10) starts from the resolved states of that element (UI-PAL-22), never from the states that it dropped, so a dropped state stays dropped down the whole chain.
A further element in the chain may declare an own state with a dropped name again; it is then an ordinary own state of that element, appended as a new one and with its own sample, and nothing of the dropped state comes back with it.
A state declared again further down may be dropped in turn; one dropped higher is no resolved state of the element extended, so it cannot be dropped twice (UI-PAL-23).

### UI-PAL-23 — A `dropStates` that is not an array of valid names on a derived element, or that names a state that cannot be dropped, makes the spec malformed
- **kind:** req
- **depends:** UI-PAL-5, UI-PAL-10, UI-PAL-11, UI-PAL-14, UI-PAL-15, UI-PAL-22, UI-PAL-27, UI-ENT-3, UI-ENT-4

The spec is malformed (UI-ENT-4) when its `dropStates` is present and any one of these holds:
* the spec has no `extends`, an empty array included;
* the value is not an array, or an entry is not a state name of the spelling of UI-PAL-5;
* a name is listed twice;
* a name is `default`;
* a name is the resolved base state of the element (UI-PAL-14);
* a name is not one of the resolved states of the element it extends (UI-PAL-11), so an unknown name is never ignored;
* a name is also the `name` of an entry of the own `states` of the spec, which would drop and declare one state at once;
* the drop leaves no resolved state and the spec declares none, since the resolved `states` must be non-empty (UI-PAL-11).
The finding names the passport, the key and the reason, and the entity gets no resolved contract (UI-ENT-3), as for any other problem of an entity (UI-PAL-15). Which names of a chain can be dropped is told by UI-PAL-27.

### UI-PAL-24 — A dropped state is no state of the element for any reader: it is listed nowhere and nothing is enumerated, checked or composed for it
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-11, UI-PAL-12, UI-PAL-22, UI-LNK-32, UI-EST-32, UI-WEB-125, UI-WEB-267, UI-WEB-440, UI-WEB-441, UI-RN-76, UI-WA-2, UI-RNA-5

A state that an element drops (UI-PAL-22) is not among its resolved states (UI-PAL-11), so every reader that works from the resolved states (UI-PAL-12) sees the element without it. The linkage map lists it in no `states` of the element (UI-LNK-32), the board lists no button and no frame for it, the feature set of the estimate has no `state:` entry for it (UI-EST-32), and a story that names it is a story of an undeclared state (UI-WEB-125).
The screenshot checks, the accessibility checks, `EMBED-STATE-INDISTINCT` and an instance naming it are told by UI-WEB-440, UI-WEB-441, UI-RN-76, UI-WA-2 and UI-RNA-5. A combination (UI-WEB-267) that names a dropped state names a state that is not declared, so it is not composed, as for any other undeclared name.

### UI-PAL-25 — Every reader and validator of a palette spec judges `dropStates` by UI-PAL-22 and UI-PAL-23, so one passport is malformed for all of them or for none
- **kind:** req
- **depends:** UI-PAL-16, UI-PAL-22, UI-PAL-23, UI-EST-35, UI-ENT-4, MCP-WI-30, MCP-WI-35

The palette reader (UI-ENT-4), the validation of the draft spec of a new element (UI-EST-35) and the validation of the passports of the default branch that the server makes for the UI-elements field (MCP-WI-30) reach the same verdict on `dropStates`, each case of UI-PAL-23 included, so a spec is not malformed for one of them and sound for another.
The one exception is the server, which does not resolve `extends` (UI-PAL-16): it judges `dropStates` only as far as the own spec of the element tells, that is the presence without `extends`, the type and the spelling, a repeated name, `default`, and a name that the own `states` declare. A name that is the resolved base state, a name that is no resolved state of the element it extends, and a drop that leaves no resolved state in a spec with no own states are each malformed for the reader and the draft validation but not for the server (MCP-WI-35).

### UI-PAL-26 — Every reader of the resolved contract resolves `states` under `extends` with the same rule, so none lists a dropped state
- **kind:** req
- **depends:** UI-PAL-11, UI-PAL-12, UI-PAL-22, UI-PAL-24, UI-LNK-32, UI-AFF-14, UI-EST-2, UI-WEB-441

The readers that UI-PAL-12 names, and every other reader that needs the `states` of an element under `extends` (the linkage map, the affected-components selection, the estimate, the enumeration for the screenshot and accessibility checks, the instance tool `ui-web-embed`, the board, and a reader of the palette in the server where there is one), resolve them by UI-PAL-11 with the `dropStates` of UI-PAL-22. No reader keeps a resolution of its own that starts from the base's states and leaves the drop out: such a reader would list, enumerate or accept a state that the palette reader says the element does not have.
A reader that cannot call a shared resolution reproduces its result exactly.

### UI-PAL-28 — The optional `clipped` key of a base element or a block lists the places where its stylesheets cut text, each with a selector and a reason
- **kind:** req
- **depends:** UI-PAL-3, UI-PAL-4, UI-PAL-9, UI-STP-8, UI-ENT-4, UI-PAL-29, UI-PAL-30, UI-WEB-558

`clipped` is a JSON array of objects `{"selector": "<selector>", "reason": "<text>"}`. `selector` is the full selector text of a rule in a stylesheet of the element's own `styles` (UI-PAL-9); `reason` says why cutting the text there is right. An absent key and an empty array declare no place.
A place is a decision that the Designer records, never a way to silence a finding for text that could wrap: UI-WEB-558 judges each clipping rule against the list. A screen passport and a layout passport define no such key and ignore it (UI-STP-8).
Changing the key raises no `version` (UI-PAL-3). What makes the key malformed is UI-PAL-29, and whose list is read is UI-PAL-30.

### UI-PAL-29 — A `clipped` that is not an array of objects with a selector and a reason, or that repeats a selector, makes the spec malformed
- **kind:** req
- **depends:** UI-PAL-28, UI-ENT-3, UI-ENT-4, UI-WEB-560

The spec of a base element or a block is malformed (UI-ENT-4) when its `clipped` is present and any one of these holds:
* the value is not an array;
* an entry is not an object, has a key other than `selector` and `reason`, or lacks one of the two;
* a `selector` or a `reason` is not a string, or is a string with no character other than white space;
* two entries carry the same `selector`, compared as UI-WEB-560 compares a selector with a rule.
Every other shape is malformed too, and no entry is ignored. The finding is the one of any other malformed optional key: it names the passport, the key and the reason, and the entity gets no resolved contract (UI-ENT-3).

### UI-PAL-30 — The list `clipped` belongs to the own spec of an element: `extends` does not inherit it, and each element declares the clipping of its own stylesheets
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-10, UI-PAL-11, UI-PAL-28, UI-WEB-561

An element that extends another (UI-PAL-10) declares the places that its own spec lists and none of the element it extends, to any depth. The list is no entry of the resolved contract that UI-PAL-11 builds: it is not merged, replaced or removed along the chain.
A rule of a base stylesheet is declared once, in the spec of the base, and the derived element neither repeats it nor needs to (UI-WEB-561). A reader other than the class-ownership check ignores the key (UI-PAL-4).

### UI-PAL-31 — A state of a palette element may carry `emulatesFocus`, which says that the state shows the focus look without real focus
- **kind:** req
- **depends:** UI-PAL-3, UI-PAL-4, UI-PAL-6, UI-PAL-11, UI-PAL-32

`emulatesFocus` is an optional key of a state object in the spec of a base element or a block, and its only value is `true`. It says that the sample and the story of that state paint the focus look themselves, for example a ring set by a class, so that the look does not depend on focus. It is declared, never inferred from the name of the state: a state named `focus` without the key is an ordinary state.
It is part of its state entry, so it is inherited with the state, and an own state that replaces an inherited one of the same name carries only its own keys (UI-PAL-11). Setting or removing it raises no `version` (UI-PAL-3).
Its readers are the accessibility gates and the validators of the spec; every other reader ignores it, and a screen passport and a layout passport define no such key.

### UI-PAL-32 — An `emulatesFocus` other than `true`, or one on every state with a visual, makes the spec malformed
- **kind:** req
- **depends:** UI-PAL-11, UI-PAL-31, UI-ENT-3, UI-ENT-4, UI-PAL-34

The spec of a base element or a block is malformed (UI-ENT-4) when any one of these holds:
* a state carries `emulatesFocus` (UI-PAL-31) with a value other than the boolean `true`, `false` included;
* at least one resolved state of the element (UI-PAL-11) has a visual, that is no `noVisual` (UI-PAL-34), and every such state carries it, so that the focus look of the element would be checked in no state. An element with no state that has a visual is not judged by this rule.
The finding names the passport, the key and the reason, and the entity gets no resolved contract (UI-ENT-3).

### UI-PAL-33 — Every reader and validator of a palette spec judges `emulatesFocus` alike
- **kind:** req
- **depends:** UI-PAL-31, UI-PAL-32, UI-PAL-16, UI-EST-35, UI-ENT-4, MCP-WI-30, MCP-WI-35, UI-PAL-34

The palette reader (UI-ENT-4), the validation of the draft spec of a new element (UI-EST-35) and the validation of the passports of the default branch that the server makes for the UI-elements field (MCP-WI-30) reach the same verdict on `emulatesFocus` (UI-PAL-31, UI-PAL-32).
The one exception is the server, which does not resolve `extends` (UI-PAL-16): it judges the value in every spec, and whether every state with a visual (UI-PAL-34) carries the key only in a spec without `extends` (MCP-WI-35).

### UI-PAL-40 — The optional `ownedAttributes` key of a base element or a block lists the attributes that an instance owns on the root in every state
- **kind:** req
- **depends:** UI-PAL-4, UI-STP-8, UI-ENT-4, UI-WEB-247, UI-WEB-603

`ownedAttributes` is a non-empty JSON array of distinct attribute names in the grammar of `data-ds-attr` (UI-WEB-247). A value that is not an array, an empty array, an entry that is not a string or not such a name, or a name listed twice makes the spec malformed (UI-ENT-4).
A screen passport and a layout passport define no such key and ignore it (UI-STP-8). The key is written by hand: no tool writes or infers it, `convert` included. What a listed name does is told by UI-WEB-603.

### UI-PAL-41 — The list `ownedAttributes` belongs to the own spec of an element, and `extends` does not inherit it
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-10, UI-PAL-11, UI-PAL-40, UI-WEB-603

An element that extends another (UI-PAL-10) has the names that its own spec lists and none of the element it extends, to any depth. The list is no entry of the resolved contract of UI-PAL-11: it is not merged, replaced by name or removed along the chain.
It applies to the samples that the resolved states of the element name, an inherited state included (UI-WEB-603). A reader other than the web embedded-instance tool ignores a well-formed list (UI-PAL-4).

### UI-PAL-42 — A wrong list key of a base element or a block is a `malformed` problem of the entity
- **kind:** req
- **depends:** UI-ENT-4, UI-PAL-17, UI-PAL-19, UI-PAL-29, UI-PAL-40

The problem `malformed` (UI-ENT-4) is returned when the `customProperties`, `ownedTags`, `clipped` or `ownedAttributes` of a base element or a block is not a list that UI-PAL-17, UI-PAL-19, UI-PAL-29 or UI-PAL-40 describes.

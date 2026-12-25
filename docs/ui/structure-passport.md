### UI-STP-1 — The passport of an entity is the JSON file `design/<folder-name>.json` in its folder
- **kind:** info
- **depends:** UI-STR-8, UI-PAL-1

The passport lies in the `design/` subfolder of the entity folder and is named after that folder: the entity `text-field` has the passport `design/text-field.json`. An entity has exactly one passport.
The format is stack-neutral, as UI-PAL-1 states: a passport names no framework, style language or file kind.

### UI-STP-2 — Every passport carries the required key `level`, one of `base`, `block`, `screen` or `layout`
- **kind:** req
- **depends:** UI-STP-1, UI-STR-16

`level` is a JSON string and is required at every level. A missing `level`, a value outside the four, or a value that differs from the level the path of the entity folder gives (UI-STR-16) is an error.

### UI-STP-3 — Only base elements and blocks have an ID, `id`, of the form `DS-…`, and screens and layouts are identified by folder name
- **kind:** info
- **depends:** UI-STP-1, UI-PAL-2

A base passport and a block passport carry `id`, which follows UI-PAL-2 (`DS-[A-Z0-9]+(-[A-Z0-9]+)*`) and is unique across the base elements and the blocks together. The ID is not the name of the passport file (UI-STP-1).
A screen passport and a layout passport carry no `id`: a screen or a layout is identified by the name of its folder, which is unique among the entities of its level.

### UI-STP-4 — A base passport has the eight keys of a palette spec and `level`, and `extends`, `base`, `customProperties`, `ownedTags`, `clipped` and `ownedAttributes` as its optional keys
- **kind:** info
- **depends:** UI-STP-2, UI-STP-3, UI-PAL-4, UI-PAL-13, UI-PAL-17, UI-PAL-19, UI-PAL-28, UI-PAL-40, UI-STP-9, UI-STP-10, UI-STR-2

The required keys are `level`, `id`, `version`, `sizes`, `variants`, `states`, `events`, `textSlots` and `styles`: the eight keys of UI-PAL-4 and `level`. The optional keys are `extends` (UI-STP-9), `base` (UI-PAL-13), `customProperties` (UI-PAL-17), `ownedTags` (UI-PAL-19), `clipped` (UI-PAL-28) and `ownedAttributes` (UI-PAL-40).
`styles` names the stylesheet of the entity (UI-STP-10), which paints (UI-STR-2). A base passport has no `builtFrom`, since a base element contains no palette element.

### UI-STP-5 — A block passport has the keys of a base passport and `builtFrom`, and its `styles` is required
- **kind:** info
- **depends:** UI-STP-4, UI-STR-4, UI-STR-18, UI-STP-9, UI-STP-12, UI-PAL-13, UI-PAL-17, UI-PAL-19, UI-PAL-28, UI-PAL-40, UI-DSG-40

A block passport has the keys of UI-STP-4 and `builtFrom`: an array, possibly empty, of unique IDs of base elements and blocks (`DS-…`), written without a version, never the block's own ID. `extends` (UI-STP-9), `base` (UI-PAL-13), `customProperties` (UI-PAL-17), `ownedTags` (UI-PAL-19), `clipped` (UI-PAL-28) and `ownedAttributes` (UI-PAL-40) stay optional, and `styles` stays required: it names the layout-only stylesheet of the block (UI-DSG-40). The one optional key besides those of UI-STP-4 is `singleUserBase` (UI-STP-12).
`builtFrom` matches the template of the block: a base element or a block that the template uses and that `builtFrom` lacks, or the other way round, is a mismatch the structure checks report. So `builtFrom` is empty exactly when the template uses no base element and no block (a layout block, UI-STR-18); an empty `builtFrom` on a block whose template uses one is the same mismatch.

### UI-STP-6 — A screen passport has `level`, `route`, `layout`, `builtFrom` and `states`
- **kind:** info
- **depends:** UI-STP-2, UI-STP-5, UI-STR-5, UI-STR-6, UI-STP-9, UI-PAL-6, UI-PAL-5

`route` is a non-empty string, the route the screen opens as the project's router spells it. `layout` is the folder name of a layout entity (UI-STR-6). `builtFrom` is a non-empty array of unique block IDs, written without a version, since a screen is built only from blocks (UI-STR-5).
`states` is an array of objects `{"name": ..., "sample": ...}`, non-empty once resolved (UI-STP-9), that follow UI-PAL-6 and UI-PAL-5: the page-level states of the screen, each with the pointer of one sample. The optional key is `extends` (UI-STP-9).
A screen passport has no `id`, `version`, `sizes`, `variants`, `events`, `textSlots` or `styles`.

### UI-STP-7 — A layout passport has `level`, `slots` and `states`
- **kind:** info
- **depends:** UI-STP-2, UI-STP-6, UI-STR-6, UI-PAL-5

`slots` is a non-empty array of objects `{"name": ..., "blocks": [...]}`: `name` follows the naming rule of UI-PAL-5 and is unique within the layout, and `blocks` is an array of unique block IDs, written without a version, that sit in the slot. The array is empty for the slot into which the screens are placed.
`states` has the shape and the rules of the `states` of a screen passport (UI-STP-6). A layout passport has no `id`, `version`, `route`, `layout`, `builtFrom`, `sizes`, `variants`, `events`, `textSlots`, `styles` or `extends`.

### UI-STP-8 — A reader ignores a key of a passport that its level does not list, and a missing or mistyped required key makes the passport malformed
- **kind:** info
- **depends:** UI-STP-4, UI-STP-5, UI-STP-6, UI-STP-7, UI-STP-12, UI-PAL-4, UI-PAL-17, UI-PAL-19, UI-PAL-29, UI-PAL-40

The keys listed for a level in UI-STP-4 to UI-STP-7 are the keys the level defines. A required key that is missing, or whose JSON type is wrong, makes the passport malformed, and so does an optional key of UI-STP-12, of UI-PAL-17, of UI-PAL-19, of UI-PAL-29 or of UI-PAL-40 with a wrong value.
A key the level does not define is ignored by the reader, as UI-PAL-4 states for a palette spec, so another reader of the passports can add one without breaking the checks.

### UI-STP-9 — `extends` is `DS-<X>@<version>` between base elements or between blocks, and the folder name of the screen between screens
- **kind:** info
- **depends:** UI-STR-15, UI-PAL-10, UI-PAL-11, UI-STP-3

In a base passport and in a block passport `extends` is the string `DS-<X>@<version>` of UI-PAL-10, naming an entity of the same level. In a screen passport `extends` is the folder name of another screen, without a version, for example `"item-details"`.
A screen that extends another one takes the `states` of the extended screen first, then its own, matched by `name` as in UI-PAL-11; its own `states` may be empty. `route`, `layout` and `builtFrom` stay required in the screen's own passport.

### UI-STP-10 — The `design/` subfolder holds the passport, the stylesheet, the samples and the baselines of the entity
- **kind:** info
- **depends:** UI-STR-8, UI-STP-1, UI-STL-5, UI-STL-6, UI-DSG-40

`design/` holds the passport `<name>.json` (UI-STP-1), the stylesheet of the entity, the folder `samples/` and the folder `baselines/`, where `<name>` is the name of the entity folder.
The stylesheet is `<name>.css` in a web project and `<name>.styles.ts` in a React Native project (UI-STL-5, UI-STL-6). A base stylesheet paints; the stylesheet of a block, of a screen and of a layout has layout properties and token values only (UI-DSG-40).

### UI-STP-11 — A sample of a state is `design/samples/<state>.<ext>` and its baseline is `design/baselines/<state>.png`
- **kind:** info
- **depends:** UI-STP-10, UI-PAL-6, UI-STL-5, UI-STL-6, UI-PAL-9, UI-PAL-34

`<state>` is the name of a state of the passport (UI-PAL-6) and `<ext>` is the sample file extension of the platform layer (UI-STL-5, UI-STL-6). The `sample` pointer of the state is the repo-relative path of that file (UI-PAL-9). A state of a base element or a block with `noVisual` has neither file (UI-PAL-34).
The baseline of a state is the screenshot of its sample, `design/baselines/<state>.png`, taken as the screenshot check of the platform layer takes it.

### UI-STP-12 — A block passport may carry `singleUserBase`, a non-empty reason string that waives the `base-pair` rule for that block only
- **kind:** info
- **depends:** UI-STP-5, UI-STP-8, UI-SCK-15, UI-SCK-21, UI-ENT-4

`singleUserBase` is optional and belongs to a block passport. Its value is a string with at least one character other than whitespace: the reason the block and the base element it is built from stay two entities, for example a new base element whose first user has just landed and whose second user is coming. It waives the rule of UI-SCK-21 for the block that carries it and no other.
A value that is an empty string, only whitespace or not a string makes the passport malformed (UI-ENT-4), so the `entity` rule reports it (UI-SCK-15) and the waive never applies. A reader other than the rule ignores the key (UI-STP-8), and the key on a passport of another level is ignored too.

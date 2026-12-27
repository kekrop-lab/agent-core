# UI Layer — Palette Format and Linkage Check

The contract of the shared `stack/ui` layer: the structure model, the format of a palette element spec and the check that keeps components in step with it. It holds nothing that depends on a UI platform; a platform layer on top of it names the kind of file behind a style pointer.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: structure -->
## 0. The structure model

Every UI entity is at one of four levels: base element, block, screen, layout (UI-STR-1). A base element paints and contains no palette element, and draws the affordances of its own control with its own markup, styled from design tokens only (UI-STR-2, UI-STR-3); the review rules for the samples and stories of a base element are UI-DSG-48 to UI-DSG-50 (`design.md#review-diff`); a block lays out base elements and other blocks (UI-STR-4); a screen is built only from blocks (UI-STR-5, `screens.md#screens`); a layout contains screens (UI-STR-6). The palette is the base elements and the blocks, the entities with a `DS-` ID (UI-STP-3). Binding to a store is UI-STR-7. An entity is one folder with a Designer-owned `design/` subfolder, groups are folders, the files common to the whole application stay global (UI-STR-8 to UI-STR-10). Where the folders lie per framework is UI-STL-1 to UI-STL-4; what `design/` holds is UI-STP-10 and UI-STP-11.

* **Layout blocks.** A block whose template uses no base element and no block, and only arranges the content projected into it, is a layout block (a stack, a cluster, a grid) and its `builtFrom` is empty (UI-STR-18, UI-STP-5). A block whose template uses a palette element keeps the matching `builtFrom` (UI-SCK-12).
* **Base pair.** A block built from exactly one base element and only the part elements listed in `.claude/ui-structure.json`, whose base element has no other user, is one control written twice: the `base-pair` finding says to merge them into one base element that draws its own parts (UI-SCK-21, UI-STR-2). A new base element whose second user is coming keeps the block with `singleUserBase` in the block passport and a reason (UI-STP-12).
* **Domain words.** A base element is named by what it is, so a word of the consumer's own product domain listed in `domainWords` of `.claude/ui-structure.json` must not be a segment of its ID, of the name of one of its own variants or of the name of one of its own states, which are named by their look: the `domain-word` finding (UI-SCK-26, UI-SCK-27). The rule reads those names only, never a block, a screen or a layout; the visible text of its samples and stories is held by review (UI-DSG-50).
* **Design first.** The `design/` subfolder comes before the code: the merge gate and the release checkpoint judge it by UI-STR-11 and UI-STR-12.
* **Naming.** A state or a variant is named by its look, not by its sample data (UI-STR-13, UI-STR-14).
* **Level of a passport** is stated by its key `level` and by its path, and a tool compares them (UI-STR-16, UI-STP-2).

<!-- id: ownership -->
## 1. Who owns what

* The Designer owns the `design/` subfolder of every entity (the passports, the entity stylesheets, the samples and the baselines) and the global design files; the Coder owns component behaviour and everything outside `design/` (UI-STR-8, UI-LAY-2).
* A spec never describes component logic. A component writes no styles of its own: it uses the Designer's.
* A component names the element version it implements. The linkage check (`.claude/stack/ui/tooling/ui-linkage.cjs`) fails when a declared version is not the element's current one.

<!-- id: project-config -->
## 2. Project config

`.claude/ui-linkage.json`, every key optional; an absent file means all defaults.

| key | type | default | meaning |
|---|---|---|---|
| `components` | array of strings | `["src"]` | directories scanned for component sources |
| `requireAllImplemented` | boolean | `false` | report an element no component declares |
| `tsconfig` | string | `tsconfig.json` | TypeScript config read for import aliases (`baseUrl`, `paths`, relative `extends`); the default may be absent, a set path must exist |

`.claude/ui-structure.json`, every key optional; an absent file means all defaults. `partElements` is an array of palette element IDs (`DS-…`), default `[]`: the elements that a block may drop into the holes of a base element and still be only a part of it, which the `base-pair` rule needs to find anything. An unreadable file, an unknown key, a value of the wrong type or an ID that is the `id` of no base element or block makes the script exit 2 with a message naming the key (UI-SCK-22, UI-SCK-24). `domainWords` is an array of words of letters and digits (`[A-Za-z0-9]+`), default `[]`, compared case-insensitively with the whole segments of a base element's ID and of the names of its own variants and states by the `domain-word` rule; an entry that can never match a segment (an empty string, a `-`, a non-string) exits 2 naming the key (UI-SCK-25, UI-SCK-26, UI-SCK-27). `failRepeatedNotes` is a boolean, default `false`: a sentence repeated in the `note` of one passport is then only reported, and with `true` it is a `repeated-note` finding (UI-SCK-46, UI-SCK-48).

No key says where the palette or the screen stylesheets lie: the entities are found by their `design/` subfolders (UI-STR-16), and a screen stylesheet lies in the `design/` subfolder of its screen (UI-STP-10, `design.md#mockup`). The keys `palette` and `screenStyles` of the previous layout are refused with a message that names the migration section of the README.

Paths are relative to the application root, with `/` separators, and stay inside it. An unreadable file, an unknown key or a value of the wrong type makes the script exit 2 with a message naming the key. A `tsconfig` that is set but missing, or any tsconfig file that is read and cannot be parsed (comments and trailing commas are allowed), exits 2 naming the file.

<!-- id: element-spec -->
## 3. Element spec

One passport per element, `design/<folder-name>.json` in the folder of its entity (UI-STP-1); the file name is the folder name and `id` is a key inside it (UI-STP-3). JSON, no comments. The format names no framework, style language or file kind. The keys of a base element and of a block are UI-STP-4 and UI-STP-5; those of a screen and a layout are UI-STP-6 and UI-STP-7 (`screens.md#screens`). The example is the passport of a base element.

```json
{
  "level": "base",
  "id": "DS-FIELD-TEXT",
  "version": 3,
  "sizes": ["compact", "regular"],
  "variants": ["outlined", "filled"],
  "states": [
    { "name": "default", "sample": "src/ui/base/inputs/field-text/design/samples/default.html" },
    { "name": "error", "sample": "src/ui/base/inputs/field-text/design/samples/error.html" }
  ],
  "events": [
    { "name": "change", "meaning": "the user changed the text", "payload": "value" }
  ],
  "textSlots": [
    { "name": "label", "purpose": "the visible caption of the field" }
  ],
  "styles": ["src/ui/base/inputs/field-text/design/field-text.css"]
}
```

* `level`: `base`, `block`, `screen` or `layout`, required, and equal to the level the path of the folder gives (UI-STP-2, UI-STR-16).
* `builtFrom` (a block only): the IDs, without versions, of the base elements and blocks the block is built from (UI-STP-5).
* `singleUserBase` (a block only, optional): a non-empty reason string that waives the `base-pair` rule for this block; an empty, blank or non-string value makes the passport malformed (UI-STP-12).
* `id`: `DS-` plus uppercase segments, matching `DS-[A-Z0-9]+(-[A-Z0-9]+)*`. Never renamed, never reused for another element: a renamed element is a new element and the old ID is removed.
* `version`: an integer of 1 or more, written without a fraction or exponent. Increase it whenever a change obliges implementing components to change: a size, variant, state, event or text slot added, removed or changed in meaning. A purely visual change to the styles leaves it as is, and so does a change to `clipped` (below).
* `sizes`, `variants`: arrays of unique lowercase names matching `[a-z0-9]+(-[a-z0-9]+)*`; empty for an element with a single look.
* `states`: a non-empty array of `{name, sample}`, or `{name, noVisual: true}` for a state with no visual (below); `name` as above and unique, and a name by look, never by sample data (UI-STR-13); `sample` is a pointer to a sample showing the element in exactly that state, `design/samples/<state>.<ext>` of its own folder (UI-STP-11). With `extends` the own array may be empty, because the resolved states must be non-empty.
* `noVisual` (optional, a state of a base element or a block): `true`, written for a state in which the component renders nothing, a hidden banner or an empty toast, for example `{"name": "hidden", "noVisual": true}`. The state is declared like any other and takes no sample, story or baseline: a file left for it is the finding `NO-VISUAL-SAMPLE` or `NO-VISUAL-BASELINE` of the linkage check, a story naming it `NO-VISUAL-STORY` of the screenshot and accessibility checks, and the board shows the line `no visual`. Unlike `dropStates`, which removes an inherited state from the element, it removes nothing. It is MALFORMED (UI-PAL-35) when the value is not the boolean `true`, the entry also has a `sample`, the `base` of the spec or the one it inherits names such a state, or every resolved state has it. It is never a way to silence a finding for a state that shows something; an element that is invisible yet keeps its space has a visual and keeps its sample. A screen and a layout ignore the key.
* `emulatesFocus` (optional, a key of a state object of a base element or a block; its only value is `true`): the Designer and the Coder set it on a state whose sample and story paint the focus look by a class or other static styling and not by real focus, so that the look is there with and without focus; the accessibility gate then does not judge there that focus is visible. Never set it on a state whose look comes from real focus, and never to silence a finding for a control that shows no focus. It cannot stand on every state with a visual of the element, one without `noVisual`: that, and any value but `true`, is a MALFORMED spec. It is declared, never inferred from the state name, is inherited with its state, and adding or removing it needs no `version` increase (UI-PAL-31, UI-PAL-32).
* `events`: an array of `{name, meaning, payload}`; `name` as above and unique; `meaning` a non-empty sentence about what the user did or intends; `payload` optional, the value handed to the listener. Name an event by meaning, never by a platform event.
* `textSlots`: an array of `{name, purpose}`; `name` as above and unique; `purpose` a non-empty sentence. Text reaches the element only through its slots; a spec holds no literal user-facing string and no translation key.
* `styles`: a non-empty array of pointers to the files that carry the element's styles, in its own `design/` subfolder (UI-STP-10). The stylesheet of a base element paints; that of a block has layout properties and token values only (UI-STR-4, UI-DSG-40).
* A pointer is a path relative to the application root, with `/` separators, that stays inside it and names an existing file.
* `extends` (optional): a string `DS-<BASE>@<version>`, one base element and the base version the element was written against, spelled as a plain integer (the spelling rule of a declaration, section 4). Any other spelling is a MALFORMED spec. It names an element of the same level only: base to base, block to block (UI-STR-15, UI-STP-9).
* `base` (optional, a base element or a block): a state name, the **base state** that an instance of several states is composed against (`stack/ui-web`, `style.md#embedded`). It names one of the resolved states of the element, an inherited one included. Without it the base state is `default` when the element has that state with a visual, and the element has none otherwise. With `extends` it is inherited down the chain like the other fields and an own `base` replaces it. A value that is no state name, or names a state the resolved element does not declare, is a MALFORMED spec (UI-PAL-13, UI-PAL-15); a screen and a layout ignore the key.
* `dropStates` (optional, a base element or a block with `extends`): an array of state names, each once, of inherited states the element genuinely does not have (UI-PAL-22). It is a MALFORMED spec (UI-PAL-23) when the element has no `extends`, a value is no array of state names, a name is repeated or is `default`, a name is the resolved base state, a name is no resolved state of the element it extends, or a name is also declared in the own `states`.
* `clipped` (optional, a base element or a block): an array of `{"selector": "<selector>", "reason": "<text>"}`, one entry for each place where a stylesheet in the element's own `styles` cuts text with `text-overflow` or a line clamp (`stack/ui-web`, `style.md#ownership`). `selector` is the full selector text of the rule, `reason` says why cutting the text there is right; both are strings with a character other than white space, and a selector appears once, compared as the check compares a rule's selector: a line break, a run of white space and a comment become one space each, escapes of identifiers are decoded, and a double-quoted attribute value that is a plain name equals that name written bare; the case of a class name, white space around a combinator or a comma, and the kind of quote where quotes stay are not folded. A value that is no array, an entry that is no object with exactly these two keys, a blank or non-string value and a repeated selector make the spec MALFORMED (UI-PAL-29). An absent key and an empty array declare no place. `extends` does not inherit it: each element declares the clipping of its own stylesheets, a base rule once at the base (UI-PAL-30). A change to the key needs no `version` increase (UI-PAL-3), and a screen and a layout ignore it. Only the web class-ownership check reads it (UI-PAL-4, UI-WEB-558).
* `ownedAttributes` (optional, a base element or a block): a non-empty array of distinct attribute names, lower-case letters, digits and `-`, starting with a letter: the attributes that an instance owns on the root in every state (`stack/ui-web`, `style.md#embedded`). A value that is no array, an empty array, an ill-formed or a repeated name make the spec MALFORMED. `extends` does not inherit it, and a screen and a layout ignore it (UI-PAL-40, UI-PAL-41).
* The other keys of the level are required. Any key a level does not define is ignored by the check, so another reader of the palette can add one (UI-STP-8).

<!-- id: extends -->
### Inheritance

An element with `extends` takes the contract of its base, then adds its own entries; the base may itself extend another, to any depth. The only inherited entry that can be removed is a state, with `dropStates`.

* `sizes`, `variants`: the union of the inherited and the own names, inherited first.
* `states`, `events`, `textSlots`: matched by `name`. An own entry with the name of an inherited one replaces it in place; new ones follow the inherited ones. For `states` the inherited ones are the base's resolved states without the names in the own `dropStates`.
* `dropStates`: **when to use it (UI-PAL-22, UI-PAL-27).** List an inherited state that the derived element genuinely does not have, a state of an interaction or a look its component never renders; the element then needs no sample for it (`MISSING-SAMPLE`) and no difference from another state (`EMBED-STATE-INDISTINCT`). The state is gone from the element and from every element extending it, unless a further element declares a state of that name again as an own state with its own sample. It is never a way to silence a finding for a look the element does have: such a state gets a sample of its own, and two states that cannot be told apart are made to differ at a place no instance owns. An instance that names a dropped state is `EMBED-UNKNOWN-STATE`. What makes the key malformed is listed with the key above (UI-PAL-23).
* `styles`: the base's resolved styles first, then the own ones (cascade order), a repeated pointer dropped.
* `clipped`: never inherited and no entry of the resolved contract; the element lists the places of its own stylesheets only (UI-PAL-30).
* `base`: an own `base` replaces the inherited one, else the one of the base element is inherited, down the chain; the name is judged against the resolved states, so it may name an inherited state, and a name that no resolved state has makes the spec MALFORMED.
* The linkage map, the affected-components selection and the estimate read this resolved contract. The state enumeration of the accessibility and screenshot checks covers every resolved state, so no state that the element drops, except one with `noVisual`, which has nothing to render, and takes a sample only from the element's own `states`; a base's sample is never used in its place, so an inherited state the element does not redefine is reported by the screenshot check as `MISSING-SAMPLE <ID> <state>`.

<!-- id: declaration -->
## 4. Declaring an implemented element

A component declares the element version it implements with the text `implements DS-<NAME>@<version>` in a comment line (first non-blank characters `//`, `/*` or `*`):

```ts
// implements DS-FIELD-TEXT@3
```

* The same text works in a TypeScript/Angular file and in a React Native file. The class keyword `implements` in code never matches, because a line outside a comment is not read.
* One file may carry several declarations, one per line; each is judged on its own.
* The version is the text after `@` up to the next whitespace, without trailing sentence or comment punctuation (`.` `,` `;` `:` `)` `]` `}` `>` quotes and `*/`), compared as written. Any spelling other than a plain integer (`@3.1`, `@03`, `@3x`, `@3.x`, `@3_`) is never read as a shorter number: it is a STALE finding, or an UNKNOWN one when the element does not exist. A plain integer is ordered against the element's version: an older one is a DEBT line, a newer one a NEWER finding.
* A comment that reads like a declaration but is not one (a space before `@`, a lowercase ID, no version) is a NEAR-MISS finding that fails the check; it never makes its file a component, and `map` ignores it.
* A component is a `.ts`, `.tsx`, `.js` or `.jsx` file with at least one declaration under a `components` directory. `node_modules` and files named `*.spec.*`, `*.test.*` or `*.stories.*` are skipped. A component is identified by its path relative to the application root.

<!-- id: check -->
## 5. The check

`node .claude/stack/ui/tooling/ui-linkage.cjs [--root <dir>] check`. Every finding is printed on its own line, sorted in byte order; the check never stops at the first.

| line | when |
|---|---|
| `DEBT <component>: <ID>@<declared> declared, current version is <current>` | the declared version is a plain integer below the element's version; not a failure, on every branch |
| `NEWER <component>: <ID>@<declared> declared, current version is <current>` | the declared version is a plain integer above the element's version |
| `STALE <component>: <ID>@<declared> declared, current version is <current>` | the declared version is not a plain integer (`3.1`, `03`), so it cannot be ordered against the element's version |
| `UNKNOWN <component>: <ID>@<declared> names no palette element` | the palette has no such element |
| `DEBT <spec path>: <ID> extends <BASE>@<pinned>, current version is <current>` | the pinned base version is a plain integer below the base's version; not a failure |
| `NEWER <spec path>: <ID> extends <BASE>@<pinned>, current version is <current>` | the pinned base version is above the base's version |
| `UNKNOWN-BASE <spec path>: <ID> extends <BASE>@<pinned>, which names no usable palette element` | the base is no palette element, or its spec is malformed |
| `CROSS-LEVEL <spec path>: <ID> extends <BASE>@<pinned>, an entity of the level <level>, ...` | the base is an entity of another level; `extends` stays within one level |
| `CYCLE <ID> -> <ID> -> ... -> <ID>: extends forms a cycle` | the chain of `extends` reaches an element again; printed once per cycle, starting at its smallest ID |
| `NO-VISUAL-SAMPLE <file> <ID> <state>` | a file of the element's own `design/samples/` named after a state with `noVisual` (its name up to the first `.`) |
| `NO-VISUAL-BASELINE <file> <ID> <state>` | the element's own `design/baselines/<state>.png` exists for a state with `noVisual` |
| `UNIMPLEMENTED <ID>: no component declares it` | only with `requireAllImplemented`; no component declares the element at any version |
| `MALFORMED <path>: <reason>` | a passport is not valid JSON, breaks this format, points at a missing file or states a `level` that differs from its path |
| `NEAR-MISS <path>:<line>: <text>` | a comment line has `implements` (any letter case) followed by a `ds-` operand but no valid declaration, e.g. `implements DS-A @3`, `implements ds-a@3`, `implements DS-A` |

* A declaration naming a malformed element gets no STALE or UNKNOWN line; the MALFORMED line is its only report.
* A tree with no finding prints `ui-linkage: OK (<E> elements, <C> components)` as its last line and exits 0; DEBT lines, if any, come first, sorted with the rest. Any finding means exit 1 and no OK line. A tree with no entity is an empty palette; a directory of the previous layout is never that case, it is a usage error that names the migration section of the README.
* Exit codes: 0 success (DEBT lines do not count as findings); 1 findings; 2 usage error (unknown command or option, bad config).
* The CI job `ui-linkage-check` (`.claude/stack/ui/ci/ui-linkage.yml`) runs `check` on every pipeline and is blocking.

<!-- id: map -->
## 6. The linkage map

`node .claude/stack/ui/tooling/ui-linkage.cjs [--root <dir>] map` prints one JSON document to standard output: 2-space indent, object keys and every array sorted in byte order, one trailing newline, so equal trees give identical bytes.

```json
{
  "components": {
    "src/form/login.ts": {
      "composes": ["src/field/field-text.ts"],
      "implements": { "DS-FORM": 1 }
    },
    "src/field/field-text.ts": { "composes": [], "implements": { "DS-FIELD-TEXT": 3 } }
  },
  "elements": {
    "DS-FIELD-TEXT": {
      "components": ["src/field/field-text.ts"],
      "styles": ["design/styles/field-text.css"],
      "version": 3
    },
    "DS-FORM": {
      "components": ["src/form/login.ts"],
      "styles": ["design/styles/form.css"],
      "version": 1
    }
  },
  "version": 1
}
```

* `elements`: one entry per palette element, keyed by its ID; `components` lists every component declaring it at any version, `styles` is its resolved style pointers.
* An entry also carries `extends` (the base ID or `null`), `derived` (the IDs extending it directly, sorted) and the resolved `states`, `events` and `textSlots`. The resolved `states`, `events`, `textSlots` and `styles` keep the order of resolution; every other array is sorted.
* `components`: one entry per component, keyed by its path; `implements` lists every declared element, an unknown one included, with the declared version.
* `composes` lists the components that the declaring file reaches by imports in `import ... from`, `export ... from`, `import "<specifier>"` (side effect), `require()` or a dynamic `import()`, type-only imports included. A relative specifier is resolved as written, then with each of `.ts`, `.tsx`, `.js`, `.jsx` appended, then as a directory `index` with each; a `.js`, `.jsx`, `.mjs` or `.cjs` spelling whose literal path is no file also tries the same stem with `.ts`, then `.tsx`, first. Any other specifier is resolved through the tsconfig `baseUrl` and `paths` (one `*` at most; an exact key before any pattern, else the longest matching prefix; targets in the order written; when no key matches or its targets all fail, `baseUrl` is tried next; a backslash in `baseUrl`, a target or an `extends` value is read as `/`; the nearest `extends` that sets a key wins and `paths` is replaced whole). **A package specifier that no tsconfig mapping resolves (a package name, a workspace package, an undeclared alias) is never followed**: a component reached only that way is not in `composes`, so a project that composes components through such specifiers must select with `--full`. A resolved file that declares an element is listed and the walk stops there; a resolved file without a declaration (a barrel, wrapper or helper, also a scan-skipped one or one outside the component directories) is followed through its own imports; cycles end the walk and a file reaching itself is ignored. Import-like text inside a comment counts too, so an extra edge only widens the set. When a file declares the same element more than once, `implements` keeps the first declaration in file order.
* The consumer of the map computes the transitive closure over the `composes` edges.
* `map` judges nothing: stale, older, newer and unknown declarations do not change its exit code. A malformed spec makes it print the MALFORMED lines, no JSON, and exit 1.

<!-- id: reuse -->
## 7. Reuse before adding

* **Designer.** Before adding an element to the palette, check that it is no duplicate of an existing block or state (UI-STR-4, UI-STR-13), then name the closest existing elements and say why a new variant, size or state of one of them, or an element extending one of them (`extends`, section 3), does not fit. The `SIMILAR` lines of `ui-estimate.cjs` are the starting list, not the whole search. Record the reason in the merge request description or in the spec of the new element.
* **Coder.** Before adding a component for a palette element, check whether an existing component does the job: a variant of it, or a component that extends it. A component of a derived element may inherit the component of its base element, for example `FieldNumber extends InputBase<number>`. When a new component is added instead, say in the merge request description why no existing one fits.
* **Arrangement inside a base element.** Content a caller puts into the slot of a base element is arranged by a layout block (UI-STR-18). A base element never styles the markup a caller puts into it; before adding styles to a base element for that, reuse or add a layout block.
* **Icons.** A base element that shows an icon takes its name as an input and draws the glyph itself; it never contains the palette Icon element (UI-STR-3).
* **Shared styling.** What is common to the whole application goes in the design tokens and the global base stylesheets (`stack/ui-web/style.md#ownership`). What several elements share is a base element that the others extend, so they inherit its styles; a rule copied into the stylesheets of several elements is not the way.

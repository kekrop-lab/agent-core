### UI-PAL-1 — A palette element is one JSON spec file named after its ID inside the palette directory
- **kind:** req
- **depends:** UI-LNK-1

The palette directory is set by the `palette` key of the linkage config (UI-LNK-1). Each element is exactly one file `<palette>/<ID>.json`; the file's base name must equal the spec's `id`, and no two specs carry the same `id`.
The format is stack-neutral: a spec names no framework, style language or file kind. JSON is chosen so that every script that reads a palette parses the same bytes without a dialect.

### UI-PAL-2 — An element ID is `DS-` plus uppercase segments and is stable for the element's whole life
- **kind:** req

An ID matches `DS-[A-Z0-9]+(-[A-Z0-9]+)*`, for example `DS-FIELD-TEXT`. It is never renamed and never reused for another element: a renamed element is a new element, and the old ID is removed from the palette.

### UI-PAL-3 — An element carries a positive integer version that changes when a component must follow
- **kind:** req
- **depends:** UI-PAL-2

`version` is a JSON integer of 1 or more, written without a fraction or exponent. It is increased whenever a change obliges implementing components to change: a size, variant, state, event or text slot added, removed or changed in meaning.
A purely visual change that only touches the element's styles does not change the version, because components render the Designer's styles and need no change.

### UI-PAL-4 — A spec has eight required keys and every reader ignores any other key
- **kind:** req
- **depends:** UI-PAL-1, UI-PAL-2, UI-PAL-3, UI-PAL-5, UI-PAL-9

The keys are `id`, `version`, `sizes`, `variants`, `states`, `events`, `textSlots` and `styles` (UI-PAL-5 to UI-PAL-9). A missing key, or a value of the wrong JSON type, makes the spec malformed.
A key outside this list is ignored by the linkage check, so another reader of the palette can add one without breaking the check.

### UI-PAL-5 — Sizes and variants are lists of unique lowercase names and may be empty
- **kind:** req
- **depends:** UI-PAL-4

`sizes` and `variants` are JSON arrays of strings, each matching `[a-z0-9]+(-[a-z0-9]+)*` and unique within its array. An element with a single look has empty arrays.

### UI-PAL-6 — States are named and each names a sample of that state
- **kind:** req
- **depends:** UI-PAL-4, UI-PAL-5, UI-PAL-9

`states` is a non-empty array of objects `{"name": ..., "sample": ...}`. `name` follows the naming rule of UI-PAL-5 (for example `default`, `hover`, `focus`, `disabled`, `error`) and is unique within the element.
`sample` is the pointer of UI-PAL-9 to a sample that shows the element in exactly that state, so every state of every element is browsable and comparable.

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
- **depends:** UI-PAL-4, UI-PAL-6

`styles` is a non-empty array of pointers to the files that carry the element's styles; a `sample` of UI-PAL-6 is a pointer to a sample file. A pointer is a repo-root-relative path with `/` separators that stays inside the repository and names an existing file.
The spec says nothing about the kind of file behind a pointer (CSS, a `*.styles.ts` object, HTML): that is the platform layer's business.

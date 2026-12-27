### UI-SCK-7 — `ui-structure.cjs check` runs the structure checks, with `--release` for the release checkpoint, and exits 0 clean, 1 on findings and 2 on a usage error
- **kind:** req
- **depends:** UI-LAY-3, UI-ENT-6, UI-SCK-1, UI-SCK-8, UI-SCK-9, UI-SCK-13, UI-SCK-14, UI-SCK-19, UI-SCK-21, UI-SCK-22, UI-SCK-26, UI-SCK-27, UI-SCK-30, UI-SCK-31, UI-SCK-34, UI-SCK-37, UI-SCK-38, UI-SCK-39, UI-SCK-46

The layer ships `.claude/stack/ui/tooling/ui-structure.cjs`, a Node-core-only script with one command, `check`, and the options `--root <dir>` (default: the current directory) and `--release`. It reads the entities through `ui-composition.cjs` (UI-SCK-1), reads, besides the layer manifests of UI-SCK-34, only the optional config file of UI-SCK-22, and writes nothing.
`check` runs the checks of UI-SCK-9 to UI-SCK-13, UI-SCK-19, UI-SCK-21, UI-SCK-26, UI-SCK-27, UI-SCK-30, UI-SCK-31 and UI-SCK-46; with `--release` it also runs the release checkpoint of UI-SCK-14.
Exit 0: no finding. Exit 1: at least one finding, each printed as UI-SCK-8 says. Exit 2: a usage error, that is an unknown command or option, a `--root` that is not a directory, a config file that UI-SCK-22 rejects, or a directory of the old layout under the root (UI-ENT-6), which stops the run with the one message of that fact on standard error and nothing on standard output, or a case of UI-SCK-37, UI-SCK-38 or UI-SCK-39.

### UI-SCK-8 — A finding is one stdout line `<entity path>: [ui-structure/<rule>] <message>`, and the last line is `ui-structure: OK` or `ui-structure: <n> findings`
- **kind:** req
- **depends:** UI-SCK-7, UI-SCK-14, UI-SCK-21, UI-SCK-26, UI-SCK-27, UI-SCK-30, UI-SCK-31, UI-ENT-3, UI-SCK-48

The path is the path of the entity folder, relative to the root with `/` separators (UI-ENT-3); for the rule `support-palette` and for a `template` finding of a `_support/` component it is the path of the component file (UI-SCK-30, UI-SCK-31). The rules are `base-palette`, `composition`, `nested-screen`, `built-from`, `base-pair`, `domain-word`, `design-first`, `release-design`, `support-palette`, `template`, `entity` and `repeated-note` (a finding only under UI-SCK-48), each stated by its own fact; a finding about a template names the template file and the line in its message, as `at <file>:<line>`.
Findings are sorted by path, then rule, then message in byte order, and an identical line is printed once. The last line carries no `[ui-structure/`, and `<n>` counts the finding lines.
With `--release`, the lines `designed, not implemented: <entity path>` of UI-SCK-14 come before the last line; they are not findings and carry no `[ui-structure/`.

### UI-SCK-9 — `base-palette` reports a base element whose template uses a base element or a block
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-STR-2, UI-STR-3, UI-STR-1

For each entity of the level `base`, each entry of `uses` whose level is `base` or `block` is a finding; message `uses the palette entity <id> (<used path>) at <file>:<line>`.
A glyph that the base element draws by the name it is given is internal markup, a foreign element of UI-SCK-2, and is never reported (UI-STR-3). Only a use of the palette Icon element is. A foreign element of a base element is never reported: the internal markup of a base element is free (UI-STR-2). A use of a screen or a layout is not a use of a palette entity.

### UI-SCK-10 — `composition` reports in a screen and in a layout a use of anything but a block, and an element that is neither a block nor a layout container
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-6, UI-SCK-8, UI-SCK-11, UI-STR-5, UI-STR-6

For each entity of the level `screen` or `layout`: each entry of `uses` whose level is `base` or `layout`, and for a layout also `screen`, is a finding with the message `uses the <level> <used path>, not a block, at <file>:<line>`; each entry of `foreign` is a finding with the message `element <name> is neither a block nor a layout container, at <file>:<line>`.
A screen's use of a screen is not reported here but by `nested-screen` (UI-SCK-11). A layout is the entity that contains screens (UI-STR-6), and it places them through its slot, which is not a use: a use of a screen element in a layout is a finding. A slot of a layout is allowed.
Only blocks and the containers of UI-SCK-6 remain allowed, which is UI-STR-5 for a screen.

### UI-SCK-11 — `nested-screen` reports a screen that embeds a screen, by a use of a screen or by a slot
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-10, UI-STR-5

For each entity of the level `screen`, each entry of `uses` whose level is `screen` is a finding with the message `embeds the screen <used path> at <file>:<line>`, and each entry of `slots` is a finding with the message `has a slot, a screen embeds no screen, at <file>:<line>`.
A layout is the only entity that contains screens (UI-STR-5), so a layout is never reported by this rule, and a use of a layout by a screen is a `composition` finding.

### UI-SCK-12 — `built-from` reports a block, a screen or a layout whose passport lists other entities than its template uses
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-13, UI-SCK-15, UI-STP-5, UI-STP-6, UI-STP-7

The used set is the unique `id` of the entries of `uses` that have one, the base elements and the blocks the template uses, whatever the level of the user. The passport set is the `builtFrom` of a block and of a screen (UI-STP-5, UI-STP-6) and, for a layout, the union of the `blocks` of all its slots (UI-STP-7). A base element has no passport set and is not judged.
When the sets differ the entity gets one finding, message `builtFrom differs from the template: missing <ids>; extra <ids>`: `missing` are the IDs used and not listed, `extra` those listed and not used, each list sorted, and a list that is empty is left out with its label.
An entity with an `unreadable` entry (UI-SCK-15) is not judged, since its template set is not known, and neither is an entity with no code (UI-SCK-13), which has no template to compare.

### UI-SCK-13 — `design-first` reports an entity folder that holds code and has no passport, and the code is a source file outside `design/` that is not a test or a story
- **kind:** req
- **depends:** UI-SCK-8, UI-ENT-2, UI-STP-1, UI-STR-11

The module walks the tree below the root, skipping `node_modules`, for the folders whose path matches one of the five shapes of UI-ENT-2, found by the path alone; a `_support` folder directly in a group or a domain folder, and everything below it, matches no shape (UI-ENT-2). Such a folder is reported when it has code and no passport `design/<name>.json` (UI-STP-1); message `has code and no design/<name>.json`.
Code is a file at any depth in the folder, outside `design/`, with the extension `.ts`, `.tsx`, `.js`, `.jsx` or `.html`, that is not `*.spec.*`, `*.test.*`, `*.stories.*` or `*.d.ts`. A folder with no code is not reported, and neither is a folder at a path of no shape.
This is the merge gate of UI-STR-11 and runs on every run, `--release` or not.

### UI-SCK-14 — With `--release`, `release-design` fails a designed entity with no code that a screen with code reaches, and every other one is listed as designed, not implemented
- **kind:** req
- **depends:** UI-SCK-7, UI-SCK-8, UI-SCK-13, UI-STR-12, UI-STP-5, UI-STP-6, UI-STP-7

An entity with a passport and no code (the code of UI-SCK-13) is a candidate. The set it is judged against is UI-STR-12: the entities reached from the passport of a screen that has code (the code of UI-SCK-13), through its `layout` and its `builtFrom`, the `builtFrom` of a block and the `blocks` of the slots of a layout, followed recursively; a reference that names no entity reaches nothing.
A candidate of the level `base`, `block` or `layout` in that set is a finding, message `has no code but is reached from the screen <screen path>`, naming the first screen with code in byte order that reaches it. Every other candidate, a screen included, is printed as the line `designed, not implemented: <entity path>`, and passes.
Without `--release` the checkpoint does not run and no such line is printed.

### UI-SCK-15 — `template` reports a template the adapter cannot read and `entity` a problem of the discovery, so a broken entity is never a silent pass
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-31, UI-ENT-4

Each entry of `unreadable` is a finding of the rule `template` with the message `cannot be read: <reason> at <file>:<line>`; for a `_support/` component the same finding is made by UI-SCK-31. Each problem of the discovery (UI-ENT-4) is a finding of the rule `entity` with the path of the passport's entity and the message `<code>: <reason>`.
An entity with a problem is judged by no other rule: its template set or its passport set is not known.

### UI-SCK-16 — The layer ships the blocking CI job `ui-structure-check`, run on every pipeline, with `--release` on the release checkpoint pipelines
- **kind:** req
- **depends:** UI-LAY-3, UI-SCK-1, UI-SCK-7, UI-SCK-9, UI-SCK-13, UI-LNK-15, UI-SCK-14, UI-SCK-19, UI-SCK-21, UI-SCK-22, UI-SCK-26, UI-SCK-27, UI-SCK-30, UI-SCK-31, UI-WEB-142, UI-SCK-46

`.claude/stack/ui/ci/ui-structure.yml` defines the job `ui-structure-check` in the `verify` stage, on the base image of the other node-only layer jobs, running `node .claude/stack/ui/tooling/ui-structure.cjs check` from the repository root. It is blocking, needs only Node and is interruptible.
Its `rules:` start with the exclusion rule of UI-WEB-142 and then have three release-checkpoint entries, a push pipeline on a `chore/release-vX.Y.Z` branch, a merge-request pipeline from such a branch and a `vX.Y.Z` tag pipeline, each setting the variable of the script line to `--release`, and a last entry with no condition. So a merge-request and a default-branch pipeline run the checks of UI-SCK-9 to UI-SCK-13, UI-SCK-19, UI-SCK-21, UI-SCK-26, UI-SCK-27, UI-SCK-30, UI-SCK-31 and UI-SCK-46, and a release checkpoint pipeline also runs UI-SCK-14.

### UI-SCK-29 — The CI job `ui-structure-check` is one job for every platform, and the manifest of the layer declares no local check and declares the config file
- **kind:** req
- **depends:** UI-SCK-16, UI-SCK-22, UI-SCK-34, UI-SCK-35

The job is one for every platform: the adapters are those of the vendored layers (UI-SCK-34), each reading the files it claims (UI-SCK-35). The manifest of the layer declares no local check and declares the config file of UI-SCK-22.

### UI-SCK-17 — The structure checks read no stylesheet and no path rule, which stay with the platform layers
- **kind:** info
- **depends:** UI-SCK-7, UI-STR-4, UI-DSG-40

That a block has no paint styles (UI-STR-4, UI-DSG-40) is enforced by the stylesheet lint of each platform layer, and the folder and path rules of the layer are enforced by the platform layer's own checker. `ui-structure.cjs` repeats neither: it reads templates, passports and the presence of code, so each rule has one definition per platform.

### UI-SCK-19 — `composition` also reports a block whose template uses a screen or a layout, since a block is built only from base elements and blocks
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-10, UI-SCK-12, UI-SCK-17, UI-STR-4

For each entity of the level `block`, each entry of `uses` whose level is `screen` or `layout` is a finding of the rule `composition` with the message `uses the <level> <used path>, not a base element or a block, at <file>:<line>`.
A foreign element of a block is not reported: the layout markup of a block is free, and the paint styles of a block are the lint's (UI-SCK-17). A block that uses a base element or a block is judged by `built-from` alone (UI-SCK-12).

### UI-SCK-21 — `base-pair` reports a block built from exactly one base element and only part elements, when that base element has no other user
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-12, UI-SCK-22, UI-SCK-23, UI-STP-5, UI-STP-7, UI-STR-2

For each entity of the level `block` whose passport `builtFrom` (UI-STP-5) has exactly one ID that is not in the part list of UI-SCK-22, where that ID is the `id` of a base element and every other ID is in the part list, with at least one such other ID, the block is a finding. Such a pair is one control written twice: the base element draws it with empty holes and the block only drops parts into them.
The base element has no other user when no entity other than the block lists its ID in a passport `builtFrom`, a block or a screen, or in the `blocks` of a slot of a layout (UI-STP-7). What is never reported, and the message, are UI-SCK-23.

### UI-SCK-23 — `base-pair` skips layout blocks, other shapes and an opted-out block, fails on every run, and names both entities in its message
- **kind:** req
- **depends:** UI-SCK-8, UI-SCK-15, UI-SCK-21, UI-SCK-22, UI-STP-12, UI-STR-2, UI-STR-18

Never reported: a layout block with an empty `builtFrom` (UI-STR-18), a block whose one non-part ID is a block or names no entity, a block that carries the opt-out of UI-STP-12, and an entity with a problem (UI-SCK-15), which is judged by no rule.
Message `is built only from the base element <base path> and the part elements <ids>; merge them into one base element that draws its own parts (UI-STR-2)`, with `<base path>` the path of the base entity folder and `<ids>` the part IDs, sorted and comma-separated. The finding has the path of the block, so it names both entities.
The rule fails on every run, `--release` or not, and finds nothing while the part list of UI-SCK-22 is empty.

### UI-SCK-22 — The config is `.claude/ui-structure.json` with three optional keys, `partElements`, `domainWords` and `failRepeatedNotes`, and an absent file means all defaults
- **kind:** req
- **depends:** UI-SCK-7, UI-SCK-21, UI-SCK-24, UI-SCK-25, UI-PAL-2, UI-SCK-48

The second key, `domainWords`, is stated by UI-SCK-25, and `failRepeatedNotes` by UI-SCK-48. `partElements` is an array of palette element IDs (UI-PAL-2), default `[]`: the elements that a block may drop into the holes of a base element without becoming more than a part of it, such as a button, a link or a skeleton. A repeated ID counts once. An ID that names no element of the palette is a usage error, so a typo never switches the rule off; it is stated by UI-SCK-24.
An absent file means all defaults. An unreadable file, a file that is not a JSON object, an unknown key, or a value of the wrong type (not an array, or an entry that is not a string of the form of UI-PAL-2, or a `failRepeatedNotes` that is not a boolean) is a usage error: exit 2 with one message naming the key, and nothing on standard output.

### UI-SCK-24 — A `partElements` ID that is the `id` of no base element or block of the palette is a usage error naming the key and the ID
- **kind:** req
- **depends:** UI-SCK-7, UI-SCK-22, UI-STP-3

The IDs are checked against the `id` of the base elements and the blocks found under the root (UI-STP-3), after the entities are read. Each ID with no such entity is named in the message, as `partElements: unknown palette element <ID>`, and the run exits 2 with nothing on standard output, like every other config error of UI-SCK-22.
The level of a part element is not checked: a base element or a block may be listed. Only a typo in the list is caught, so the rule is never switched off by a wrong ID.

### UI-SCK-25 — `domainWords` is an array of words the consumer's product owns, default `[]`, and an entry that can never match a whole segment of a name is a usage error
- **kind:** req
- **depends:** UI-SCK-7, UI-SCK-22, UI-SCK-26, UI-SCK-27, UI-PAL-2

`domainWords` is an array of strings, default `[]`: the words of the consumer's own product domain that a base element must not carry in its ID (UI-SCK-26) or in the name of its own variants and states (UI-SCK-27). The layer ships no word.
A valid entry is a non-empty string of letters and digits only (`[A-Za-z0-9]+`), so it can equal one segment of an ID (UI-PAL-2). An empty string, a string with a `-`, a space or any other character, and a value that is not a string can never match a whole segment and are a usage error. Words are compared case-insensitively, and a word repeated in another case counts once.
A value that is not an array, or an invalid entry, is the usage error of UI-SCK-22: exit 2 with one message naming the key and the entry, as `domainWords: invalid word <entry>`, and nothing on standard output. An empty list switches the rule off, and the key is not checked against the palette: a word that no ID carries is valid.

### UI-SCK-26 — `domain-word` reports a base element whose ID has a listed domain word as a whole segment, fails on every run, and checks no other level
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-15, UI-SCK-22, UI-SCK-25, UI-STP-3, UI-DSG-39, UI-SCK-27, UI-DSG-50

For each entity of the level `base`, the `id` (UI-STP-3) is split on `-` and each segment is compared with each word of `domainWords` (UI-SCK-25), ignoring case and matching the whole segment only: with `ROW` listed, `DS-ROW-LIST` is a finding and `DS-ARROW` is not. Each element and word pair that matches is one finding, with the path of the base entity folder and the message `its ID <id> has the domain word <word>; a base element is named by what it is, not by a product domain (UI-DSG-39)`, `<word>` as listed in the config.
A block, a screen and a layout are never checked, since a block is named by its use. An entity with a problem (UI-SCK-15) is judged by no rule. The rule fails on every run, `--release` or not, and finds nothing while `domainWords` is empty.
The check is partial. This rule guards the ID only; variant and state names are UI-SCK-27, and the visible text of samples and stories is held by the review rule UI-DSG-50.

### UI-SCK-27 — `domain-word` also reports a base element whose own variant name or own state name has a listed domain word as a whole segment
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-15, UI-SCK-25, UI-SCK-26, UI-SCK-28, UI-STP-4, UI-STR-13

For each entity of the level `base`, each name in its `variants` and each `name` of its `states` (UI-STP-4) is split on `-` and compared with each word of `domainWords` (UI-SCK-25) as UI-SCK-26 compares the ID: ignoring case, whole segment only, no plural or stem matching. With `deck` listed, `deck-nav` is a finding and `decked` is not.
Each element, kind, name and word that match is one finding of the rule `domain-word` (UI-SCK-8), with the path of the base entity folder. The message names the kind, name and word and says a variant or a state is named by its look: `its <variant|state> <name> has the domain word <word>; a variant or a state is named by its look (UI-STR-13)`, `<word>` as listed in the config.
A name that is both a variant and a state of the element gives two findings, one per kind, since both must be renamed.
The rule fails on every run, `--release` or not, and finds nothing while `domainWords` is empty. An entity with a problem (UI-SCK-15) is judged by no rule.

### UI-SCK-28 — The names of variants and states are judged on the base element that declares them, and nothing else of the element or any other level is judged
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-25, UI-SCK-26, UI-SCK-27, UI-STP-4, UI-STP-9, UI-STR-13

Only the names written in the element's own passport are judged (UI-SCK-27). A name that a base element takes over through `extends` (UI-STP-9) is reported once, at the element that declares it, never again at the element derived from it.
Not judged: the passport notes, the comments of the stylesheet, the sizes, the events, the text slots, and any block, screen or layout, including a block with such a variant name. There is no opt-out key; the fix of a finding is to rename the variant or the state by its look (UI-STR-13), and the consumer's own words stay in `domainWords` (UI-SCK-25).

### UI-SCK-30 — `support-palette` reports a component below a `_support/` folder of a group or a domain whose template uses a base element, a block, a screen or a layout
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-9, UI-SCK-12, UI-SCK-32, UI-ANG-7, UI-ENT-2

A `_support/` folder is no entity (UI-ENT-2), so a component in it that draws a palette entity hides that use from `built-from` (UI-SCK-12) and `base-palette` (UI-SCK-9). For each entry of `support` (UI-SCK-32), each entry of its `uses` is a finding of the rule `support-palette`: one component file and one used entity give one finding, whatever the level of the used entity.
The line starts with the path of the component file, relative to the root with `/` separators, and the message is `draws the <level> <ref> at <file>:<line>; make the component a block or a base element in its own folder, or draw the markup in the template of its user`. `<level>` is the level of the used entity (`base`, `block`, `screen` or `layout`), `<ref>` its `id`, or its path when it has none, and `<file>:<line>` the place of the first use (UI-SCK-2), in the template file.

### UI-SCK-31 — `support-palette` runs on every run, and `template` reports a `_support/` template that cannot be read; a component that draws only its own markup is not a finding
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-15, UI-SCK-30, UI-SCK-32, UI-ENT-2, UI-ENT-4

The rule fails on every run, `--release` or not, for every adapter, whatever the problems of the discovery (UI-ENT-4).
Each entry of `unreadable` of an entry of `support` (UI-SCK-32) is a finding of the rule `template` with the path of the component file and the message of UI-SCK-15, `cannot be read: <reason> at <file>:<line>`, so such a template is never a silent pass. A component file of UI-SCK-32 that cannot be read is not skipped: it is an entry whose `unreadable` says so, hence the same `template` finding.
Not a finding: a component whose template has only foreign elements (UI-SCK-2), including a tag or an imported name that is another `_support/` component, which is judged on its own; a directive or a plain helper, which is no component file; an import of a palette class in TypeScript with no use in a template. A folder named `_support` anywhere but directly in a group or a domain folder keeps the meaning of UI-ENT-2 and is not read.

### UI-SCK-33 — The `support-palette` findings sort with the others, read a use as the adapter of the file does, and have no config key and no opt-out
- **kind:** req
- **depends:** UI-SCK-8, UI-SCK-30, UI-SCK-35, UI-SCK-31

A finding of UI-SCK-30 or UI-SCK-31 is sorted with the others, by its path, then rule, then message (UI-SCK-8), and an identical line is printed once.
What a use is, and which files are read, is what the adapter of the file says (UI-SCK-35), as for an entity. Names and imports are resolved against the entities of the discovery, so a tag or an imported name of another `_support/` component is foreign.
There is no config key, no list of allowed components and no opt-out: the fix of a finding is the one its message names.

### UI-SCK-46 — `repeated-note` compares the sentences of one passport's `note` and takes those of at least 40 characters that stand more than once
- **kind:** req
- **depends:** UI-SCK-47, UI-SCK-48, UI-SCK-15, UI-STP-1, UI-STP-8

`ui-structure.cjs check` compares the sentences (UI-SCK-47) of the top-level `note` of each passport (UI-STP-1) of all four levels, as written in that file: a note is not resolved through `extends`, and the same sentence in two passports is no repeat.
In each sentence every run of white space becomes one space, and leading and trailing space is removed. A sentence is repeated when the result has at least 40 characters and stands more than once in the note, compared exactly, case included.
A passport with no `note`, or with a `note` that is not a string, has nothing to compare and is no error (UI-STP-8). An entity with a problem (UI-SCK-15) is not judged. What is printed is UI-SCK-48.

### UI-SCK-47 — A sentence of a `note` ends at the end of the note, or at a `.`, `?` or `!` that stands before the next sentence, outside brackets and quotes
- **kind:** req
- **depends:** UI-SCK-46

A `.`, `?` or `!` ends a sentence only when white space follows it, and the next character after that space is neither a lower-case letter nor a digit; the end of the note ends the last one. So the mark inside a version number or a file name ends nothing.
A `.` ends nothing when the word before it is one letter, holds another `.` (`e.g.`, `i.e.`) or is, ignoring case, `etc`, `vs`, `cf`, `approx`, `no`, `fig`, `mr`, `mrs`, `dr` or `incl`.
A mark inside `()`, `[]`, `{}`, `""`, `“”`, `«»`, backticks, `''` or `‘’` ends nothing. A `'` or `‘` opens a quote only at the start or after white space or an opening bracket, and closes one only when no letter follows, so an apostrophe does neither. A bracket or quote that is never closed holds the rest of the note; a closing one with no opening is ignored.
So a doubtful place joins two sentences, and a repeat may be missed.

### UI-SCK-48 — A repeated sentence in a `note` is a line that does not fail the run, and a finding when `failRepeatedNotes` is `true`
- **kind:** req
- **depends:** UI-SCK-46, UI-SCK-8, UI-SCK-14, UI-SCK-22

Each passport with a repeated sentence (UI-SCK-46) gives one message, `its note repeats sentences (<n>), the first: "<sentence>"`: `<n>` counts the different repeated sentences, and `<sentence>` is the one that stands first in the note, one longer than 80 characters cut to its first 80 followed by `...`.
By default it is the line `repeated note: <entity path>: <message>`, which is no finding and carries no `[ui-structure/`: it changes neither the exit code nor the count of the last line. These lines are sorted by path, after the findings and before the `designed, not implemented` lines (UI-SCK-14).
With the optional key `failRepeatedNotes` of the config (UI-SCK-22) `true`, it is instead the finding `<entity path>: [ui-structure/repeated-note] <message>` (UI-SCK-8). The key is a boolean, default `false`; any other value is a usage error: exit 2 with one message naming the key, and nothing on standard output.

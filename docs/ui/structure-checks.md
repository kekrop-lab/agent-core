### UI-SCK-7 — `ui-structure.cjs check` runs the structure checks, with `--release` for the release checkpoint, and exits 0 clean, 1 on findings and 2 on a usage error
- **kind:** req
- **depends:** UI-LAY-3, UI-ENT-6, UI-SCK-1, UI-SCK-8, UI-SCK-9, UI-SCK-13, UI-SCK-14, UI-SCK-19

The layer ships `.claude/stack/ui/tooling/ui-structure.cjs`, a Node-core-only script with one command, `check`, and the options `--root <dir>` (default: the current directory) and `--release`. It reads the entities through `ui-composition.cjs` (UI-SCK-1), reads no config file, and writes nothing.
`check` runs the checks of UI-SCK-9 to UI-SCK-13 and UI-SCK-19; with `--release` it also runs the release checkpoint of UI-SCK-14.
Exit 0: no finding. Exit 1: at least one finding, each printed as UI-SCK-8 says. Exit 2: a usage error, that is an unknown command or option, a `--root` that is not a directory, or a directory of the old layout under the root (UI-ENT-6), which stops the run with the one message of that fact on standard error and nothing on standard output.

### UI-SCK-8 — A finding is one stdout line `<entity path>: [ui-structure/<rule>] <message>`, and the last line is `ui-structure: OK` or `ui-structure: <n> findings`
- **kind:** req
- **depends:** UI-SCK-7, UI-SCK-14, UI-ENT-3

The path is the path of the entity folder, relative to the root with `/` separators (UI-ENT-3). The rules are `base-palette`, `composition`, `nested-screen`, `built-from`, `design-first`, `release-design`, `template` and `entity`, each stated by its own fact; a finding about a template names the template file and the line in its message, as `at <file>:<line>`.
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
- **depends:** UI-SCK-2, UI-SCK-4, UI-SCK-8, UI-SCK-10, UI-STR-5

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
- **depends:** UI-SCK-2, UI-SCK-8, UI-ENT-4

Each entry of `unreadable` is a finding of the rule `template` with the message `cannot be read: <reason> at <file>:<line>`. Each problem of the discovery (UI-ENT-4) is a finding of the rule `entity` with the path of the passport's entity and the message `<code>: <reason>`.
An entity with a problem is judged by no other rule: its template set or its passport set is not known.

### UI-SCK-16 — The layer ships the blocking CI job `ui-structure-check`, run on every pipeline, with `--release` on the release checkpoint pipelines
- **kind:** req
- **depends:** UI-LAY-3, UI-SCK-1, UI-SCK-7, UI-SCK-9, UI-SCK-13, UI-LNK-15, UI-SCK-14, UI-SCK-19

`.claude/stack/ui/ci/ui-structure.yml` defines the job `ui-structure-check` in the `verify` stage, on the base image of the other node-only layer jobs, running `node .claude/stack/ui/tooling/ui-structure.cjs check` from the repository root. It is blocking, needs only Node and is interruptible.
Its `rules:` have three release-checkpoint entries, a push pipeline on a `chore/release-vX.Y.Z` branch, a merge-request pipeline from such a branch and a `vX.Y.Z` tag pipeline, each setting the variable of the script line to `--release`, and a last entry with no condition. So a merge-request and a default-branch pipeline run the checks of UI-SCK-9 to UI-SCK-13 and UI-SCK-19, and a release checkpoint pipeline also runs UI-SCK-14.
The job is one for both platforms: the adapter follows from the files of each entity (UI-SCK-1). The manifest of the layer declares no local check and no config file for it (UI-SCK-7).

### UI-SCK-17 — The structure checks read no stylesheet and no path rule, which stay with the platform layers
- **kind:** info
- **depends:** UI-SCK-7, UI-STR-4, UI-DSG-40

That a block has no paint styles (UI-STR-4, UI-DSG-40) is enforced by the stylesheet lint of each platform layer, and the folder and path rules of the layer are enforced by the platform layer's own checker. `ui-structure.cjs` repeats neither: it reads templates, passports and the presence of code, so each rule has one definition per platform.

### UI-SCK-19 — `composition` also reports a block whose template uses a screen or a layout, since a block is built only from base elements and blocks
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-8, UI-SCK-10, UI-SCK-12, UI-SCK-17, UI-STR-4

For each entity of the level `block`, each entry of `uses` whose level is `screen` or `layout` is a finding of the rule `composition` with the message `uses the <level> <used path>, not a base element or a block, at <file>:<line>`.
A foreign element of a block is not reported: the layout markup of a block is free, and the paint styles of a block are the lint's (UI-SCK-17). A block that uses a base element or a block is judged by `built-from` alone (UI-SCK-12).

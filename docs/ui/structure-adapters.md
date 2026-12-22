### UI-SCK-34 — A layer declares its composition adapter under the key `compositionAdapter` of its `layer.json`, and the reader loads those of the layers that lie beside it
- **kind:** req
- **depends:** UI-LAY-1, UI-SCK-35, VEN-ROLE-1, VEN-ROLE-4

`compositionAdapter` is an optional top-level key of `layer.json` (VEN-ROLE-1): a non-empty string, the path of a Node module relative to the layer directory and inside it, with `/` separators. A layer without the key has no adapter; the role mechanism ignores the key (VEN-ROLE-4).
`ui-composition.cjs` reads the manifest of every layer directory lying beside `stack/ui`, its own layer (in a project `.claude/stack/*/layer.json`, in the source repository `stack/*/layer.json`; not under `--root`), and loads each declared module. A directory without a manifest is skipped. The reader names no layer, so a new layer adds an adapter (UI-SCK-35) with no edit in `stack/ui`.

### UI-SCK-35 — An adapter says which files it reads and returns their uses, slots, foreign elements and unreadable places, deciding containers and name resolution itself
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-6, UI-SCK-32, UI-SCK-36, UI-SCK-37

An adapter states the file extensions it claims (UI-SCK-37) and which files it reads, by name and, where needed, by content, and which of them are component files (UI-SCK-32).
For those files it returns what UI-SCK-2 lists: the uses with their lines, the slots, the foreign elements and the unreadable places. It alone holds the containers (UI-SCK-6), the slot elements and how a tag or an import resolves to an entity, with the shared readers (UI-SCK-36). Before any file is judged it sees the files of every entity, so names that entities declare can be collected; an entity never uses itself.
The shared module merges, deduplicates and sorts the results of all adapters and judges nothing platform specific. Member names and signatures are documented in the shared module's header.

### UI-SCK-36 — The shared module gives the adapters the readers they share: template text helpers, the JSX scan and the resolution of an import to an entity
- **kind:** req
- **depends:** UI-SCK-35, UI-LAY-3, UI-LNK-13, UI-LNK-14, UI-LNK-17, UI-LNK-22

An adapter does not reimplement these, so a second JSX platform reuses them. The shared layer has no TypeScript parser (UI-LAY-3). The JSX scan skips comments and string literals and finds the opening and self-closing elements; a file whose scan cannot end (an unterminated comment, string or template) is `unreadable`.
An import is resolved by UI-LNK-17 and UI-LNK-22. A result outside every entity folder is followed through its `export ... from` re-exports (UI-LNK-14) to the first file that lies in one; an `export * from` resolves a name only when its target declares that name.

### UI-SCK-37 — Two adapters that claim the same file extension, or one ending with the other, are a usage error naming both layers
- **kind:** req
- **depends:** UI-SCK-34, UI-SCK-35

When two loaded adapters claim a common file extension, as two JSX platforms do, reading stops with a usage error that names both layers and the extension. Two extensions are also common when one ends with the other (`.web.tsx` and `.tsx`), and the message then names the longer one. The error comes whether or not the project holds such a file: exit 2 of `ui-structure.cjs check` and of `ui-board.cjs build`, one message on standard error, nothing written. Adapters that claim different extensions work side by side, each reading its own files.

### UI-SCK-38 — A broken `compositionAdapter` entry, module, call or result is an error naming the layer, never a skipped adapter
- **kind:** req
- **depends:** UI-SCK-34, UI-SCK-35

A `layer.json` beside `stack/ui` that is not a JSON object, a `compositionAdapter` that is not a non-empty relative path inside the layer, a path that names no file, a module that throws while loading and a module that does not supply what UI-SCK-35 lists are each an error that names the layer and the cause. So are an exception from the adapter's `create`, `prepare` or `read`, and a result of another shape than UI-SCK-35 lists, a promise included: the message also names the file or entity, where known. A project file that cannot be read keeps its own treatment, not this one.
Each is a usage error: exit 2 of the command that reads templates, with one message on standard error and nothing written. No result is produced from the other adapters.

### UI-SCK-39 — `ui-structure.cjs check` with no adapter exits 2 naming the layers to select, when an entity has code
- **kind:** req
- **depends:** UI-SCK-7, UI-SCK-13, UI-SCK-34

With no adapter loaded (UI-SCK-34) and at least one entity with code (UI-SCK-13), `check`, with or without `--release`, exits 2: one message on standard error says that no layer supplies a composition adapter and names `stack/angular`, `stack/react` and `stack/ui-react-native` as the platform layers to select; standard output is empty. The names stand in one list used only by this message, never by recognition; in this repository it equals the layers whose `layer.json` declares `compositionAdapter`.
A project with no entity, or only designed entities with no code, needs no adapter and is judged as with one: the same findings and exit codes.

### UI-SCK-42 — With no adapter `ui-board.cjs build` does not refuse: it builds the board with empty composition lists and prints one line on standard error
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-8, UI-SCK-2, UI-SCK-34, UI-SCK-39

With no adapter loaded (UI-SCK-34) the board is built as usual, with the same exit code, and every composition record (UI-SCK-2) is empty: "built from" shows `none`, and "used in" (UI-BRD-8) holds only what passports say, such as the screens of a layout. One line on standard error says that no composition adapter is selected, so the composition lists are empty. The structure check is what blocks (UI-SCK-39).

### UI-SCK-43 — With no adapter the screen selection takes every screen and layout once the run holds an element, since it cannot know who uses one
- **kind:** req
- **depends:** UI-WEB-286, UI-WEB-287, UI-SCK-34

With no adapter loaded (UI-SCK-34) the selection of UI-WEB-286 cannot follow `uses`. When the run holds at least one element, every screen and layout is selected, which is more work and never a missed one. A run with no element selects only what the other rules of UI-WEB-286 and UI-WEB-287 give. The selection does not refuse.

### UI-SCK-44 — `stack/angular` and `stack/ui-react-native` each declare an adapter, so a project on either keeps its findings and exit codes without any edit of its own
- **kind:** req
- **depends:** UI-SCK-34, UI-SCK-3, UI-SCK-4, UI-SCK-5, UI-SCK-18, UI-SCK-37, UI-SCK-40, UI-SCK-41, UI-SCK-45

The manifests of `stack/angular` and `stack/ui-react-native` carry `compositionAdapter` (UI-SCK-34); `stack/ui` and `stack/ui-web` carry none. A project that has either platform layer changes no folder, passport or `.claude/ui-*.json` file, and its structure check, board and screen selection give the findings, output and exit codes of the adapters of UI-SCK-3 to UI-SCK-5, UI-SCK-18, UI-SCK-40 and UI-SCK-41. The one exception to keeping its findings: a project on `stack/angular` alone with a file of UI-SCK-45 gets a finding for it, where JSX recognition judged it before.
A project may have `stack/angular` beside a JSX platform layer (UI-SCK-37).

### UI-SCK-45 — A `.tsx` or `.jsx` component file in an entity folder or below a `_support/` folder that no loaded adapter claims is `unreadable`, never a silent pass
- **kind:** req
- **depends:** UI-SCK-2, UI-SCK-5, UI-SCK-15, UI-SCK-31, UI-SCK-32, UI-SCK-34, UI-SCK-37, UI-SCK-39

With at least one adapter loaded (UI-SCK-34), a `.tsx` or `.jsx` file in an entity folder outside `design/`, or below a `_support/` folder (UI-SCK-32, its `design` folders included), that is not a `*.test.*`, `*.spec.*` or `*.stories.*` (the exclusions of UI-SCK-5), whose extension no loaded adapter claims (UI-SCK-37), is an `unreadable` entry (UI-SCK-2) of that entity, or of its own `support` entry, at line 1, with the reason that no selected layer reads JSX.
`ui-structure.cjs check` reports it by the rule for `unreadable` (UI-SCK-15): a finding of the rule `template`, `cannot be read: <reason> at <file>:1`, and exit 1; for a `_support/` file the path of the finding is the file (UI-SCK-31). With no adapter at all, UI-SCK-39 applies instead.

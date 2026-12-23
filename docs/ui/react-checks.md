### UI-RCT-36 — The layer ships the ESLint flat config `eslint.boundaries.mjs`, consumed by import with the project's paths
- **kind:** req
- **depends:** UI-RCT-23, UI-ANG-27, UI-ANG-35, UI-ROOT-1

`stack/react/tooling/eslint.boundaries.mjs` exports a function that takes the directories of `core`, `ui`, `features` and `app` and returns flat-config entries, by the same rules as UI-ANG-27: each directory is relative to the application root (UI-ROOT-1) and defaults to `src/<layer>`, and the project sets no rule of it to off.
It judges `.ts`, `.tsx`, `.js` and `.jsx` files and gives the same verdicts started in the repository root or in the application root.
It reports an inline disable that names or covers one of its rules, by the same rules as UI-ANG-35.
The cycle rule reads the path aliases of `tsconfig.json` itself. The layer rules see an aliased import only when the project gives them an `import/resolver` in a later entry; `invariants.md` and the README say so.

### UI-RCT-37 — The config reports a layer arrow, React in `core`, a deep feature import and an adapter import from outside `app`
- **kind:** req
- **depends:** UI-RCT-36, UI-RCT-30, UI-RCT-31, UI-ANG-28

Each message starts with `[react-boundaries/<rule>]`. `layer-direction`, `feature-entry` and `adapter-wiring` report what UI-ANG-28 says for those rules, with `core/hooks/` part of `core`.
`core-no-react` reports, in a file of `core`, an import of `react-dom`, `react-router` or `react-router-dom`, and, in a file of `core` outside `core/hooks/`, an import of `react`; a subpath of each package counts as the package. It also reports a `.tsx` file of `core`, `core/hooks/` included, that is not a `*.test.tsx`.

### UI-RCT-38 — A rule of the layer reports a cycle between features and between palette groups
- **kind:** req
- **depends:** UI-RCT-36, UI-ANG-29

A cycle between features is reported as `[react-boundaries/feature-cycle]`, one between palette groups as `[react-boundaries/palette-cycle]`, by the same rules as UI-ANG-29. The rule is `react-boundaries/no-cycle` and follows the imports of `.ts`, `.tsx`, `.js` and `.jsx` files.

### UI-RCT-39 — The README states the exact tool versions of the config and the wiring
- **kind:** req
- **depends:** UI-RCT-36, UI-ANG-30

The version table of `stack/react/README.md` gives `eslint` 10.14.0, `eslint-plugin-boundaries` 7.4.2 and `@eslint-community/eslint-plugin-eslint-comments` 4.8.1, each exact, with the matching install command and the wiring that imports the config from `.claude/stack/react/tooling/eslint.boundaries.mjs`, by the same rules as UI-ANG-30. The parser for TypeScript and JSX is the project's own.

### UI-RCT-40 — The layer ships `react-structure.mjs`, run on the source directory, with exit 0 clean, 1 findings and 2 usage error
- **kind:** req
- **depends:** UI-RCT-20, UI-ANG-42, UI-ANG-68

`stack/react/tooling/react-structure.mjs` is a Node script that needs no installed package. It is run as `node .claude/stack/react/tooling/react-structure.mjs <src-dir>`, with the source directory as the one argument, and writes nothing. It skips every `node_modules` folder.
The exit codes and the usage errors are those of UI-ANG-42: 0 with no finding, 1 with a finding, 2 for no argument, more than one, a path that is no directory, or an old-layout directory (UI-ANG-68), with the message on stderr.

### UI-RCT-41 — A finding is one stdout line `<path>[:<line>]: [react-structure/<rule>] <message>`, from fourteen rule names
- **kind:** req
- **depends:** UI-RCT-40, UI-ANG-43, UI-RCT-55

The path, the line, the order and the one report per place and rule are those of UI-ANG-43. The rule names are `unit-folder`, `unit-test`, `screen-test`, `palette-size`, `feature-index`, `feature-layout`, `palette`, `description`, `feature-styles`, `inline-styles`, `screen-template`, `palette-styles`, `disable-ban` and `jsx-file` (UI-RCT-55).
The last stdout line is `react-structure: OK` on exit 0 and `react-structure: <n> findings` on exit 1.

### UI-RCT-42 — For the checker a component is a `.tsx` file named in PascalCase and a hook a `.ts` file named `use<Name>`
- **kind:** req
- **depends:** UI-RCT-24, UI-RCT-40

A component file is a `.tsx` file whose name starts with an upper-case letter and is no `*.test.tsx` or `*.stories.tsx`. A hook file is a `.ts` file whose name is `use` followed by an upper-case letter and more, and is no test. A file in a `design/` folder, the Designer's, is neither.
Where a rule of a finding speaks of a component, it means a component file; a `.tsx` file with a lower-case name, such as the entry of the application, is none.

### UI-RCT-43 — `unit-folder`, `unit-test` and `screen-test` check a folder per component and the test beside each unit
- **kind:** req
- **depends:** UI-RCT-25, UI-RCT-41, UI-RCT-42, UI-ANG-44

* `unit-folder`: a folder that holds more than one component file; message `holds <n> components, one per folder`.
* `unit-test`: a component file outside the screens with no `<PascalName>.test.tsx` beside it, message `no <PascalName>.test.tsx beside it`; or a hook file with neither `use<Name>.test.ts` nor `use<Name>.test.tsx` beside it, message `no use<Name>.test.ts beside it`.
* `screen-test`: the same, for a component file under `<src-dir>/features/<feature>/screens/`, which is a screen as in UI-ANG-44.

### UI-RCT-44 — `palette-size`, `feature-index`, `feature-layout` and `palette` check the folders
- **kind:** req
- **depends:** UI-RCT-41, UI-RCT-42, UI-ANG-45, UI-ANG-51, UI-ANG-74, UI-ANG-75, UI-ANG-82

`palette-size` and `feature-index` report what UI-ANG-45 says, `feature-layout` what UI-ANG-74 says, and `palette` what UI-ANG-51 and UI-ANG-75 say, with a component file in the place of a component of Angular, and with the same messages. A folder that holds only design is treated as UI-ANG-82 says.

### UI-RCT-45 — `description` checks that the component of a component file is preceded by a non-empty `/** */` comment
- **kind:** req
- **depends:** UI-RCT-28, UI-RCT-41, UI-RCT-42, UI-ANG-46

The component checked is the declaration that the file exports under the name of the file, as a named or default export: a function, a constant or a class. The comment stands directly before that declaration, and what counts as a description is as in UI-ANG-46.
Finding: path and the line of the declaration; message `public component has no description comment`.

### UI-RCT-46 — `feature-styles` reports a style file, a stylesheet import and a `<style>` element in a feature, and lets a screen import its own
- **kind:** req
- **depends:** UI-RCT-34, UI-RCT-41, UI-RCT-42, UI-ANG-47, UI-ANG-63, UI-ANG-76, UI-LNK-3

A feature component is a component file under `<src-dir>/features/` that declares no palette element (UI-LNK-3). Three things count, as in UI-ANG-47:
* a `.css`, `.scss`, `.sass` or `.less` file under the features; message `style file in a feature`;
* a side-effect import of a stylesheet in a feature component; message `stylesheet imported in a feature component`;
* a `<style>` element in the JSX of any file under the features that is no test or story, a palette component too; message `<style> element in a component`, one finding per element.

A screen that imports exactly one stylesheet, `design/<screen>.css` of its folder, is no finding, by the same rules as UI-ANG-63. Nothing in a `design/` folder is read (UI-ANG-76).

### UI-RCT-47 — `inline-styles` reports a disallowed `style` prop, a CSS Module import and a `<style>` element outside the features
- **kind:** req
- **depends:** UI-RCT-34, UI-RCT-41, UI-RCT-46, UI-RCT-71, UI-RCT-72

In every `.tsx`, `.jsx`, `.ts` and `.js` file outside `design/`, `*.test.*` and `*.stories.*`:
* a `style` attribute on a JSX element: path and line; message `style prop`. In a palette component UI-RCT-71 says which `style` is no finding, and UI-RCT-72 gives the messages of the others;
* an import, `import()` included, of a file whose name ends in `.module.css`, `.module.scss`, `.module.sass` or `.module.less`, named by a quoted string or a template literal without substitutions: path and line; message `CSS Module import`;
* a `<style>` element in a file outside the features, the palette and the layouts included: path and line; message `<style> element in a component`, one finding per element. Under the features it is a finding of UI-RCT-46 alone.

A `style` that arrives through a spread is not found; the Reviewer judges it.

### UI-RCT-71 — In a palette component a `style` object literal may set the custom properties that the declared elements list
- **kind:** req
- **depends:** UI-RCT-47, UI-RCT-48, UI-PAL-17, UI-PAL-18, UI-WEB-380

In a palette component (UI-RCT-48) a `style` attribute is no finding of `inline-styles` when its value is an object literal written in the attribute, which parentheses may surround and a type assertion (`as CSSProperties`, `as React.CSSProperties`) may follow, and every property of the literal is a `key: value` pair whose quoted key is a name in the own `customProperties` list (UI-PAL-17, UI-PAL-18) of an element that the file declares, compared with letter case.
The lists of all the declared elements count together; an element with no list, an empty list or no entity gives no name. An empty literal `{}` is no finding, since it sets nothing. The values are not judged.
Every other `style` stays a finding, and so does every `style` outside a palette component, a helper file that declares no element included (UI-RCT-47).
Whether the `style` stands on the root of the element (UI-WEB-380), and a `style` that arrives through a spread, the Reviewer judges, not the checker.

### UI-RCT-72 — A `style` finding of a palette component names the property or asks for an object literal, one finding for a line
- **kind:** req
- **depends:** UI-RCT-41, UI-RCT-47, UI-RCT-71, UI-ANG-43

In a palette component a finding of `inline-styles` for a `style` attribute stands on the line of the attribute, and its message is not `style prop` but:
* for a value that is no object literal in a form of UI-RCT-71 (a name as in `style={vars}`, a call, a string, a conditional, no value): `style is not an object literal: write the object in the attribute`;
* for each property of the literal that UI-RCT-71 does not allow: `style property <property> is not allowed: set only custom properties listed in customProperties`.

`<property>` is the key as written, its quotes or brackets included (`width`, `'--other'`, `[name]`); the name of a shorthand property; `...` with its expression for a spread (`...rest`). A method or an accessor is not allowed, whatever its key, and is named by its key. A run of whitespace in `<property>` is one space.
One place and rule is reported once (UI-ANG-43), so the messages of one line are one finding, joined by ` | ` in the order of the source, each once.

### UI-RCT-48 — `palette-styles` reports a palette component whose stylesheet imports differ from the `styles` of the elements it declares
- **kind:** req
- **depends:** UI-RCT-34, UI-RCT-41, UI-RCT-42, UI-RCT-46, UI-RCT-47, UI-ANG-54, UI-ANG-56, UI-ANG-60, UI-ANG-69, UI-ANG-70, UI-ANG-71

A palette component is a component file that declares a palette element. The expected set is that of UI-ANG-54 and UI-ANG-69; the linked set is the stylesheets its side-effect imports name, resolved, through a path alias of `tsconfig.json` too, and normalized as UI-ANG-60 says.
The message is `linked styles differ from the spec: missing <file>[, <file>]; extra <file>[, <file>]` of UI-ANG-54, on the line of the first stylesheet import, or of the declaration of the component when there is none. A missing entity, a problem of an entity and an `extends` cycle are reported as UI-ANG-56, UI-ANG-70 and UI-ANG-71 say. A `<style>` element is no finding of this rule (UI-RCT-46, UI-RCT-47).

### UI-RCT-49 — `screen-template` allows in the JSX of a feature component only containers, palette and feature components and `Outlet`
- **kind:** req
- **depends:** UI-RCT-11, UI-RCT-12, UI-RCT-13, UI-RCT-41, UI-RCT-42, UI-RCT-46, UI-RCT-59, UI-ANG-61, UI-ANG-62

It reads the JSX of every component file under `<src-dir>/features/`, a block of a feature too, as UI-ANG-61 does. Allowed are the containers and the fragment of UI-RCT-11, a component imported from `ui` or from `features`, resolved as UI-RCT-13 says, a component of the same file (UI-RCT-59) and the `Outlet` of UI-RCT-12.
A finding is any other element but `<style>` (UI-RCT-46), a literal text in a child position, also as a string or template literal in braces, and a literal value of `title`, `placeholder`, `alt`, `aria-label` or `label` on an allowed container. The messages are those of UI-ANG-62 for the element, the text and the attribute. An expression that yields elements, such as a condition or a `map`, is allowed, and the elements inside it are judged. Whether another expression, such as `{title}`, puts text outside a palette element the Reviewer judges.

### UI-RCT-50 — `disable-ban` reports an inline disable that names the ban rule or a React boundaries rule
- **kind:** req
- **depends:** UI-RCT-35, UI-RCT-41, UI-ANG-48

It reads `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs`, `.cjs` and `.html` files, tests and stories included, and reports what UI-ANG-48 says, with the banned names `@eslint-community/eslint-comments/no-restricted-disable`, `boundaries/*` and `react-boundaries/*`. A comment in JSX braces is such a comment.

### UI-RCT-51 — What neither the checker nor the config of `stack/react` checks
- **kind:** info
- **depends:** UI-RCT-25, UI-RCT-29, UI-RCT-30, UI-RCT-32, UI-RCT-34, UI-RCT-36, UI-RCT-40, UI-RCT-49, UI-RCT-56, UI-ANG-72, UI-RCT-73

The checker reads JSX: an element made with `createElement` or `cloneElement` is not seen, and the Reviewer rejects a `createElement` element in a feature or palette component. Judged by the Reviewer: names of files and folders, a story of a palette element, one exported component per file, the places of hooks (UI-RCT-56), an expression that puts text in JSX, the stylesheet of a layout, the global imports, classes other than error boundaries, the choice of libraries, a library's React binding outside `core/hooks/`, that views read `core` through those hooks, and that a block imports only hooks and commands of `core` and no adapter, HTTP, route or permission logic (UI-ANG-72). Also the data flow, the model ownership, the backend map, the data a client receives, the heavy islands, the places of routes and providers, CSS-in-JS and the truth of a description.

### UI-RCT-52 — The fragment `react-structure.yml` defines the blocking job `react-structure`
- **kind:** req
- **depends:** UI-RCT-40, UI-ANG-49, UI-WEB-142, TOOL-IMG-6, VEN-SEAM-9, VEN-SEAM-10

`.claude/stack/react/ci/react-structure.yml` defines the job `react-structure` in the `verify` stage, by the same rules as UI-ANG-49: interruptible, blocking, with no filter beyond the exclusion rule (UI-WEB-142), no report-only mode and no install step. It extends `.react-structure-defaults`, with the image `AGENT_CORE_BASE_IMAGE` (TOOL-IMG-6) and the script `node .claude/stack/react/tooling/react-structure.mjs src`, then the project hook `.react-structure-project`, which wins. A project with another source directory overrides `script` in the hook.

### UI-RCT-53 — `stack/react` declares the local check `react-structure` in `layer.json`
- **kind:** req
- **depends:** UI-RCT-52, UI-RCT-2, VEN-LCHK-2, VEN-LCHK-3

`stack/react/layer.json` declares under `localChecks` the check `react-structure`, the command `node .claude/stack/react/tooling/react-structure.mjs src`, the command of its CI job. `stack/react/README.md` names it.

### UI-RCT-54 — The checker, the job and the local check work with the application in the repository root and in `appRoot`
- **kind:** req
- **depends:** UI-RCT-40, UI-RCT-52, UI-RCT-53, UI-ROOT-1, UI-ROOT-2, UI-ROOT-4, UI-ROOT-5

With `appRoot` set, `src` names the source directory of the application root (UI-ROOT-1), the command gives the same findings started in the repository root or in the application root (UI-ROOT-5), and the printed paths are those of UI-ROOT-4; the job and the local check keep the same command. Without the layout file nothing differs (UI-ROOT-2). The entities are found and the `.claude/` files are read as for the other layers.

### UI-RCT-55 — `jsx-file` reports every `.jsx` file under the source directory
- **kind:** req
- **depends:** UI-RCT-41

Every `.jsx` file under `<src-dir>`, tests and stories included and the `design/` folders left out, is one finding, so that no file escapes the rules for `.tsx`. Path: the file, with no line; message `.jsx file, the code is TypeScript`.

### UI-RCT-56 — A hook lies by the reach of its use, and needs no folder of its own
- **kind:** req
- **depends:** UI-RCT-23, UI-RCT-30, UI-ANG-7

A hook that reads `core` lives in `src/core/hooks/`. Any other hook lives by who uses it: one used by a single unit in the folder of that unit, one for several units of a feature in `src/features/<feature>/hooks/`, one for a palette group in the `_support/` of the group (UI-ANG-7). A hook needs no folder of its own.
The structure checker checks the test of a hook; where it lies, the Reviewer judges.

### UI-RCT-57 — One project cannot have both `angular-structure` and `react-structure` pass
- **kind:** info
- **depends:** UI-RCT-42, UI-RCT-44, UI-RCT-48, UI-RCT-52, UI-RCT-53, UI-ANG-49, UI-ANG-70, UI-ENT-2, UI-SCK-37

Each checker judges everything under the directory it is given, so on one shared `src` each reports the code of the other framework: the `palette` rule of the React checker reports the folder of an Angular element. Each CI job can be pointed at another directory through its project hook (UI-RCT-52, UI-ANG-49), but that does not give two source roots: entity folders are recognised only under `src/` (UI-ENT-2), so `palette-styles` reports the entities of another directory, and the local check of each layer runs on `src`. This holds although UI-SCK-37 lets both layers be selected.

### UI-RCT-58 — A file whose JSX cannot be read is a finding, never skipped
- **kind:** req
- **depends:** UI-RCT-41, UI-RCT-47, UI-RCT-49

A file that `react-structure` reads for its JSX (UI-RCT-47) and cannot read is reported with its path, the line and the message `the JSX cannot be read: <reason>`, and the run exits 1. The rule is `screen-template` for a component file under `<src-dir>/features/` (UI-RCT-49) and `inline-styles` for any other file. It is never passed unread.

### UI-RCT-59 — A component of the same file may be a tag in the JSX of a feature component
- **kind:** req
- **depends:** UI-RCT-25, UI-RCT-49, UI-RCT-14

`screen-template` allows as a tag a component of the file itself: a private helper function or class, or a constant that wraps a function written in the file, for example with `memo` or `forwardRef`. Its JSX is held to the rules of UI-RCT-49.
A constant that only wraps or aliases an imported component, such as `memo(Link)`, `forwardRef` around one or `const L = Link`, is judged as that import, and `lazy(() => import(...))` is judged by what it imports: allowed when the import comes from `ui` or `features`, a finding otherwise.
This allowance is of `react-structure`: the composition check of `stack/ui` judges such a tag in a screen or a layout as UI-RCT-14 says.

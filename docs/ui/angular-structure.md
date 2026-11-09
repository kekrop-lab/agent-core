### UI-ANG-42 — The layer ships `angular-structure.mjs` under `tooling/`, run on the source directory, with exit 0 clean, 1 findings and 2 usage error
- **kind:** req
- **depends:** UI-ANG-1, UI-ANG-3, UI-ANG-26, UI-ANG-33, VEN-SEAM-5

`stack/angular/tooling/angular-structure.mjs` is a Node script with no dependency. The project runs it as `node .claude/stack/angular/tooling/angular-structure.mjs <src-dir>`, with the source directory of the project (for example `src`) as the one argument. It reads the files under that directory, skipping every `node_modules` folder and every `*.spec.ts`, `*.stories.ts` and `*.d.ts` file where a rule says so, and writes nothing.
Exit 0: no finding. Exit 1: at least one finding. Exit 2: a usage error, that is no argument, more than one, or an argument that is not a directory; the message goes to stderr and no finding is printed.
The script checks `structure.md` and the inline-disable ban of `invariants.md#linter` that the config cannot check (UI-ANG-33). It checks no literal user-visible text, which stays with `ui-locale-check`.

### UI-ANG-43 — A finding is one stdout line `<path>[:<line>]: [angular-structure/<rule>] <message>`, from ten fixed rule names
- **kind:** req
- **depends:** UI-ANG-42

The path is the argument joined with the path below it, with `/` on every platform; `<line>` (1-based) is present only for a rule that points into a file. The message is the fixed text of the rule, given in the fact of that rule. Findings are sorted by path, then line, then rule, and one place and rule is reported once.
The rule names are `unit-folder`, `unit-test`, `page-test`, `palette-size`, `feature-index`, `feature-layout`, `palette`, `description`, `feature-styles` and `disable-ban`.
The last stdout line is `angular-structure: OK` on exit 0 and `angular-structure: <n> findings` on exit 1; it carries no `[angular-structure/` and is not a finding.
The `disable-ban` rule reads `.ts`, `.mts`, `.cts`, `.js`, `.mjs`, `.cjs` and `.html` files, specs and stories included; the other rules read the files named in their own facts.

### UI-ANG-44 — `unit-folder`, `unit-test` and `page-test` check a folder per unit and the test beside it
- **kind:** req
- **depends:** UI-ANG-8, UI-ANG-10, UI-ANG-43

A unit is a `.ts` file (not `*.spec.ts`, `*.stories.ts`, `*.d.ts`) in which a call `@Component(`, `@Directive(` or `@Pipe(` stands outside a comment; `<base>` is its file name without `.ts`. A page is a unit under `<src-dir>/features/<feature>/pages/`.
* `unit-folder`: path is a folder that holds more than one unit file; message `holds <n> components, directives or pipes, one per folder`.
* `unit-test`: path is a unit file outside the pages whose folder has no `<base>.spec.ts`; message `no <base>.spec.ts beside it`.
* `page-test`: the same, for a page; message `no <base>.spec.ts beside it`.

### UI-ANG-45 — `palette-size`, `feature-index` and `feature-layout` check the palette folders and the feature layout
- **kind:** req
- **depends:** UI-ANG-9, UI-ANG-10, UI-ANG-43, UI-ANG-44

* `palette-size`: for every folder at or below `<src-dir>/ui/`, the group folders included, except a folder named `_support` and everything below it, the files lying directly in it are counted (every file type, folders not counted). Over 5: path is the folder; message `<n> files, at most 5`.
* `feature-index`: path is a direct subfolder of `<src-dir>/features/` with no `index.ts`; message `no index.ts`.
* `feature-layout`: path is a component (a file with `@Component(`) under a feature folder, outside `pages/` and `components/`: message `component outside pages/ and components/`; or directly in `pages/`: message `component directly in pages/, not in its own folder`.
Another folder or file in a feature is not checked.

### UI-ANG-51 — `palette` reports a folder of a palette group that holds no component, outside `_support/`
- **kind:** req
- **depends:** UI-ANG-7, UI-ANG-43, UI-ANG-44, UI-ANG-45

* `palette`: for every group folder (a direct subfolder of `<src-dir>/ui/`), every direct subfolder other than `_support` that has no component file lying directly in it is reported. A component file is a unit candidate in the sense of UI-ANG-44 (a `.ts` file, not `*.spec.ts`, `*.stories.ts` or `*.d.ts`) that contains `@Component(`; a spec, a story, a `.d.ts`, an `.mts` or an `.html` file with that text does not make the folder an element. Path is that folder; message `folder holds no palette element; non-element helpers belong in _support/`.
`_support/` below a group and everything below it are never reported. Not checked: a file lying directly in a group folder or in `<src-dir>/ui/`, a folder nested below an element, and a `_support` directly in `<src-dir>/ui/`, which is not a group, so neither it nor anything below it is reported.

### UI-ANG-46 — `description` checks that an exported component class is preceded by a non-empty `/** */` comment
- **kind:** req
- **depends:** UI-ANG-14, UI-ANG-43

A public component is a class declared with `export` (also `export default` and `export abstract`) and decorated with `@Component(`, in a `.ts` file that is not a spec, a story or a `.d.ts`; a component class without `export`, a directive and a pipe are not checked. A description is a `/** ... */` block with only whitespace between its end and the first decorator of the class, whose text has at least one letter or digit; the text is what lies before the first line that starts with `@`, after removing `/**`, `*/` and the leading `*` of each line.
A `//` comment, a `/* */` block with one star and a comment elsewhere in the file are no description. Finding: path and the line of the first decorator; message `public component has no description comment`.
The checker does not read whether the text names the inputs and the outputs, nor whether it is true; the Reviewer judges that.

### UI-ANG-47 — `feature-styles` reports a style file, a styles property in the metadata and a `<style>` element in a feature
- **kind:** req
- **depends:** UI-ANG-25, UI-ANG-43

A feature component is a component (a file with `@Component(`) under `<src-dir>/features/`, in `pages/` and `components/` alike. Three things count, each with the message below:
* a `.css`, `.scss`, `.sass` or `.less` file anywhere under `<src-dir>/features/`: path is the file; message `style file in a feature`;
* a property `styles`, `styleUrl` or `styleUrls` in the object passed to `@Component(`: path and line of the property; message `styles in the component metadata`;
* an opening tag `<style` in a `.html` file under the features or in the `.ts` text of a feature component, outside a comment: path and line; message `<style> element in a template`.
A `[style.x]` binding, a `style` attribute and a `host` binding do not count; a component outside the features is not checked.

### UI-ANG-48 — `disable-ban` reports an inline disable that names the ban rule or a boundaries rule, in every directive form
- **kind:** req
- **depends:** UI-ANG-33, UI-ANG-34, UI-ANG-43

A directive is a comment (`/* */`, `//` or `<!-- -->`) whose text starts, after whitespace, with `eslint-disable`, `eslint-disable-line` or `eslint-disable-next-line` followed by whitespace or the end; `eslint-enable` is not one.
Its rule list is the text after the directive to the end of the comment, cut at the first run of two or more dashes that follows whitespace (the description separator of an ESLint directive, as in ` -- ` or ` --- `), split on commas and trimmed; line breaks count as whitespace. A name is banned when it is `@eslint-community/eslint-comments/no-restricted-disable` or starts with `boundaries/` or `angular-boundaries/`.
Finding: path and the line where the comment starts; message `inline disable names <rule>[, <rule>]`, the banned names in written order, each once. This reports the block and the `-line` forms that name the ban rule, which the config does not (UI-ANG-33).

### UI-ANG-49 — The shipped fragment `angular-structure.yml` defines the blocking job `angular-structure`, with no `rules:` filter
- **kind:** req
- **depends:** UI-ANG-5, UI-ANG-42, VEN-SEAM-9, VEN-SEAM-10, UI-WEB-23

`.claude/stack/angular/ci/angular-structure.yml` defines the job `angular-structure` in the `verify` stage, with `interruptible: true`, and extending two hidden jobs in this order: `.angular-structure-defaults`, which holds the image `node:26-alpine` and the `script` `node .claude/stack/angular/tooling/angular-structure.mjs src`, and the hook `.angular-structure-project`. The two keys sit in the defaults and not on the job itself, because a key set on the job would override the hook; the hook comes last, so what it sets wins. The job installs nothing.
The job is blocking and carries no `rules:` filter and no report-only mode: it runs on every merge request and default-branch pipeline, and exit 1 or 2 turns it red. The job name carries the layer's `angular-` prefix required of a fragment job. A project whose source directory is not `src` overrides `script` in its hook.

### UI-ANG-50 — The index routes `coder` and `reviewer` to the structure rules when `angular-structure` is red or the diff changes them
- **kind:** req
- **depends:** UI-ANG-4, UI-ANG-17, UI-ANG-43, UI-ANG-49

`stack/angular/index.md` has a row for `coder` and a row for `reviewer`, each naming `structure.md` as an on-demand file whose `when` names the job `angular-structure` being red. The `when` maps the rule of a finding to its section: `unit-folder`, `unit-test` and `page-test` to `structure.md#unit-folder`; `palette-size` to `structure.md#palette-size`; `palette` to `structure.md#palette`; `feature-index` and `feature-layout` to `structure.md#feature`; `description` to `structure.md#description`; `feature-styles` to `invariants.md#styles-and-behaviour`; `disable-ban` to `invariants.md#linter`. The `invariants.md` sections are read already, by the `always` rows (UI-ANG-17).

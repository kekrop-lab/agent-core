### UI-ANG-42 — The layer ships `angular-structure.mjs` under `tooling/`, run on the source directory, with exit 0 clean, 1 findings and 2 usage error
- **kind:** req
- **depends:** UI-ANG-1, UI-ANG-3, UI-ANG-26, UI-ANG-33, UI-ANG-54, UI-ANG-55, UI-ANG-56, UI-ANG-57, UI-ANG-58, UI-ANG-59, UI-ANG-60, UI-ANG-64, UI-ANG-69, UI-ANG-70, UI-ANG-71, VEN-SEAM-5

`stack/angular/tooling/angular-structure.mjs` is a Node script with no dependency. The project runs it as `node .claude/stack/angular/tooling/angular-structure.mjs <src-dir>`, with the source directory of the project (for example `src`) as the one argument. It reads the files under that directory, skipping every `node_modules` folder and every `*.spec.ts`, `*.stories.ts` and `*.d.ts` file where a rule says so, and writes nothing.
Exit 0: no finding. Exit 1: at least one finding. Exit 2: a usage error, that is no argument, more than one, or an argument that is not a directory, and also the config error of UI-ANG-57; the message goes to stderr and no finding is printed.
What the script checks is stated in UI-ANG-64.

### UI-ANG-64 — The script checks `structure.md`, the feature styles and templates, the palette styles and the disable ban, and no other literal text
- **kind:** req
- **depends:** UI-ANG-33, UI-ANG-42, UI-ANG-54, UI-ANG-55, UI-ANG-56, UI-ANG-57, UI-ANG-58, UI-ANG-59, UI-ANG-60, UI-ANG-61, UI-ANG-62, UI-ANG-69, UI-ANG-70, UI-ANG-71

The script checks `structure.md`, the styles of a palette component of `invariants.md#styles-and-behaviour` (UI-ANG-54 to UI-ANG-60, UI-ANG-69, UI-ANG-70, UI-ANG-71) and the inline-disable ban of `invariants.md#linter` that the config cannot check (UI-ANG-33). It checks the elements and the text of the templates of the feature components (UI-ANG-61, UI-ANG-62); it checks no other literal user-visible text, which stays with `ui-locale-check`.

### UI-ANG-43 — A finding is one stdout line `<path>[:<line>]: [angular-structure/<rule>] <message>`, from twelve fixed rule names
- **kind:** req
- **depends:** UI-ANG-42

The path is the argument joined with the path below it, with `/` on every platform; `<line>` (1-based) is present only for a rule that points into a file. The message is the fixed text of the rule, given in the fact of that rule. Findings are sorted by path, then line, then rule, and one place and rule is reported once.
The rule names are `unit-folder`, `unit-test`, `page-test`, `palette-size`, `feature-index`, `feature-layout`, `palette`, `description`, `feature-styles`, `screen-template`, `palette-styles` and `disable-ban`.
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

### UI-ANG-47 — `feature-styles` reports a style file, a styles property in the metadata and a `<style>` element in a feature, and lets a page link one screen stylesheet
- **kind:** req
- **depends:** UI-ANG-25, UI-ANG-43, UI-ANG-44, UI-ANG-63

A feature component is a component (a file with `@Component(`) under `<src-dir>/features/`, in `pages/` and `components/` alike. Three things count, each with the message below:
* a `.css`, `.scss`, `.sass` or `.less` file anywhere under `<src-dir>/features/`: path is the file; message `style file in a feature`;
* a property `styles`, `styleUrl` or `styleUrls` in the object passed to `@Component(`: path and line of the property; message `styles in the component metadata`;
* an opening tag `<style` in a `.html` file under the features or in the `.ts` text of a feature component, outside a comment: path and line; message `<style> element in a template`.
A `[style.x]` binding, a `style` attribute and a `host` binding do not count; a component outside the features is not checked.
A page that links one screen stylesheet is the one exception (UI-ANG-63).

### UI-ANG-48 — `disable-ban` reports an inline disable that names the ban rule or a boundaries rule, in every directive form
- **kind:** req
- **depends:** UI-ANG-33, UI-ANG-34, UI-ANG-43

A directive is a comment (`/* */`, `//` or `<!-- -->`) whose text starts, after whitespace, with `eslint-disable`, `eslint-disable-line` or `eslint-disable-next-line` followed by whitespace or the end; `eslint-enable` is not one.
Its rule list is the text after the directive to the end of the comment, cut at the first run of two or more dashes that follows whitespace (the description separator of an ESLint directive, as in ` -- ` or ` --- `), split on commas and trimmed; line breaks count as whitespace. A name is banned when it is `@eslint-community/eslint-comments/no-restricted-disable` or starts with `boundaries/` or `angular-boundaries/`.
Finding: path and the line where the comment starts; message `inline disable names <rule>[, <rule>]`, the banned names in written order, each once. This reports the block and the `-line` forms that name the ban rule, which the config does not (UI-ANG-33).

### UI-ANG-49 — The shipped fragment `angular-structure.yml` defines the blocking job `angular-structure`, with no `rules:` filter
- **kind:** req
- **depends:** UI-ANG-5, UI-ANG-42, VEN-SEAM-9, VEN-SEAM-10, UI-WEB-23, TOOL-IMG-6

`.claude/stack/angular/ci/angular-structure.yml` defines the job `angular-structure` in the `verify` stage, with `interruptible: true`, and extending two hidden jobs in this order: `.angular-structure-defaults`, which holds the image of `AGENT_CORE_BASE_IMAGE` (TOOL-IMG-6) and the `script` `node .claude/stack/angular/tooling/angular-structure.mjs src`, and the hook `.angular-structure-project`. The two keys sit in the defaults and not on the job itself, because a key set on the job would override the hook; the hook comes last, so what it sets wins. The job installs nothing.
The job is blocking and carries no `rules:` filter and no report-only mode: it runs on every merge request and default-branch pipeline, and exit 1 or 2 turns it red. The job name carries the layer's `angular-` prefix required of a fragment job. A project whose source directory is not `src` overrides `script` in its hook.

### UI-ANG-50 — The index routes `coder` and `reviewer` to the structure rules when `angular-structure` is red or the diff changes them
- **kind:** req
- **depends:** UI-ANG-4, UI-ANG-17, UI-ANG-43, UI-ANG-49

`stack/angular/index.md` has a row for `coder` and a row for `reviewer`, each naming `structure.md` as an on-demand file whose `when` names the job `angular-structure` being red. The `when` maps the rule of a finding to its section: `unit-folder`, `unit-test` and `page-test` to `structure.md#unit-folder`; `palette-size` to `structure.md#palette-size`; `palette` to `structure.md#palette`; `feature-index` and `feature-layout` to `structure.md#feature`; `description` to `structure.md#description`; `feature-styles`, `screen-template` and `palette-styles` to `invariants.md#styles-and-behaviour`; `disable-ban` to `invariants.md#linter`. The `invariants.md` sections are read already, by the `always` rows (UI-ANG-17).

### UI-ANG-61 — `screen-template` allows only the containers, the palette components, the feature components, `router-outlet` and control flow in a feature template
- **kind:** req
- **depends:** UI-ANG-25, UI-ANG-43, UI-ANG-44, UI-ANG-47

`screen-template` reads the template of every feature component, a component under `<src-dir>/features/` in `pages/` and `components/` alike (UI-ANG-47): the inline `template` and the file named by `templateUrl`. A feature component is part of a screen, so a `<p>` moved from a page into a component of the feature is found as well.
The element tags allowed in such a template are:
* the containers `div`, `section`, `main`, `nav`, `header`, `footer`, `aside`, `article`, `ul`, `ol`, `li`, `ng-container` and `ng-template`;
* a palette component, that is a component under the `ui` layer;
* a component of the same feature, and an entry component of another feature, that is a component under `features/`;
* `router-outlet`.
Angular control flow (`@if`, `@for`, `@switch`, `@defer` and `@let`) is allowed. A screen is layout plus its states; any text goes through a palette element.

### UI-ANG-62 — `screen-template` reports any other tag, a text node, an interpolation in a text position and a visible-text attribute on a container
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-61

Each of these is a finding of the rule `screen-template`, in the format of UI-ANG-43 with the path of the file that holds the template and the line of the place: `<path>:<line>: [angular-structure/screen-template] <message>`, whose message names the tag, the text or the attribute:
* any tag other than those of UI-ANG-61, for example `p`, `h1` to `h6`, `span`, `button`, `input`, `img`, `svg`, `a` and `label`;
* a text node that holds a non-whitespace character;
* an interpolation `{{ ... }}` in a text position;
* one of the attributes `title`, `placeholder`, `alt`, `aria-label` and `label` written on an allowed container. On a component these are its inputs and are allowed.

### UI-ANG-63 — `feature-styles` gives no finding for a page that links one stylesheet under `screenStyles`, read from `.claude/ui-linkage.json`
- **kind:** req
- **depends:** UI-ANG-47, UI-DSG-40, UI-LNK-1

A page whose `styleUrl` or `styleUrls` links exactly one stylesheet, which is under the `screenStyles` directory, gets no finding for that property. A page that links any other stylesheet or more than one, a page with inline `styles` or a `<style>` element, and a feature component that is not a page with any of these, stay findings with the messages of UI-ANG-47.

The directory of UI-ANG-47 is the `screenStyles` key of `.claude/ui-linkage.json` (UI-LNK-1, UI-DSG-40), and is `design/style/screens` when the file or the key is absent.

### UI-ANG-66 — `screen-template` recognises a palette component or a feature component by the `selector` literal of a component file under `ui/` or `features/`
- **kind:** req
- **depends:** UI-ANG-61

The layer is the folder: a component under `<src-dir>/ui/` is a palette component, and one under `<src-dir>/features/` is a feature component (UI-ANG-61). The allowed tag set is built from the `selector` literal in `@Component({ ... })` of every component file under `ui/` and `features/`.
* Only a selector that is a single hyphenated element name counts, for example `app-page-title`. The comparison with a template tag is case-sensitive. The container tag names of UI-ANG-61 are the exception: they are HTML tag names and match case-insensitively, so `<DIV>` is allowed.
* A component with an attribute selector, for example `button[ds-x]`, does not make its host tag allowed.
* Every selector under `features/` counts, an entry component of another feature and a component of the same feature alike, and not only the entry components.

### UI-ANG-67 — `screen-template` also catches visible-text attribute bindings, joins findings on one line and reports an inline `template` that is not a literal
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-47, UI-ANG-58, UI-ANG-62

* The visible-text attributes of UI-ANG-62 are caught as bindings too, `[title]` and `[attr.aria-label]` for example, when written on an allowed container.
* Findings of `screen-template` on the same line of the same file are joined into one finding line with ` | `, as UI-ANG-43 reports a place once.
* An inline `template` of a feature component that is not a string literal is itself a `screen-template` finding, since it cannot be read.
* A `templateUrl` that is not a string literal is a `screen-template` finding in the same way, so `templateUrl: URL_CONST` does not escape the rule; a `templateUrl` whose file is absent from the tree is skipped and not reported, since the Angular build reports it.
* A `<style>` element in a template is reported by `feature-styles` (UI-ANG-47) only, never by `screen-template`.

### UI-ANG-68 — A `screenStyles` key of `.claude/ui-linkage.json` that is present but invalid is a config error, exit 2, like a bad `palette` key
- **kind:** req
- **depends:** UI-ANG-57, UI-ANG-63

A `screenStyles` key that is present but not a non-empty string, or whose value leaves the repository, ends the run of `angular-structure` with exit 2 and a message on stderr that names the file, and prints no finding on stdout, as UI-ANG-57 says for a bad `palette` key. It is never a fallback to the default `design/style/screens`.

### UI-ANG-54 — `palette-styles` reports a palette component whose linked stylesheets differ from the `styles` of the elements it declares
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-47, UI-ANG-52, UI-ANG-60, UI-LNK-3, UI-PAL-9, UI-WEB-71, UI-ANG-69

A palette component is a component (a file with `@Component(`) that declares at least one palette element (UI-LNK-3). Its expected set is the union of the resolved `styles` pointers (UI-PAL-9, UI-ANG-69) of all the elements it declares, so a component that declares several elements links the stylesheets of all of them. Its linked set is the files named by `styleUrl` and `styleUrls` in the object passed to `@Component(`, each resolved from the component file to a repo-root-relative path (UI-ANG-60).
Finding when the two sets differ: path and line of the `styleUrl` or `styleUrls` property, or of `@Component(` when there is none; message `linked styles differ from the spec: missing <file>[, <file>]; extra <file>[, <file>]`. Each list is sorted, and a list that is empty is left out with its label. `feature-styles` (UI-ANG-47) is not changed.

### UI-ANG-55 — `palette-styles` also reports inline styles and a missing or other-than-`None` encapsulation in a palette component
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-52, UI-ANG-54

For a palette component of UI-ANG-54, three more things count, each with the path and the line of the place:
* a property `styles` in the object passed to `@Component(`; message `inline styles in the component metadata`;
* an opening tag `<style` in the template of the component, outside a comment; message `<style> element in a template`;
* no property `encapsulation` in the object passed to `@Component(`, or one whose value is not `ViewEncapsulation.None` (`ViewEncapsulation.Emulated`, `ViewEncapsulation.ShadowDom`); place: the line of `encapsulation`, or of `@Component(` when it is absent; message `encapsulation is not ViewEncapsulation.None`. `ViewEncapsulation.None` is not reported (UI-ANG-52).

### UI-ANG-56 — `palette-styles` reports an unreadable spec, a pointer to a missing file or outside the repository, and a `styleUrl` that is not a string literal, never passing silently
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-54, UI-ANG-57, UI-PAL-9, UI-ANG-69

For a palette component of UI-ANG-54, each of these is a finding with the component file as path (and the line of the property for the last two), and the set comparison of UI-ANG-54 is not made for that component:
* the spec of a declared element cannot be read; message `spec of <ID> cannot be read: <spec path>`;
* a `styles` pointer of a spec of the chain of UI-ANG-69 names no file, or resolves outside the repository root after normalizing; message `styles pointer names no file: <pointer>`;
* a `styleUrl` or an entry of `styleUrls` is not a string literal, so its file cannot be resolved statically; message `styleUrl is not a string literal`;
* a `styleUrl` or an entry of `styleUrls` is a string literal that contains a backslash; message `styleUrl uses \ and must use /: <value>`, with the value as written.

### UI-ANG-69 — `palette-styles` takes the stylesheets of an element from the resolved `styles` of its `extends` chain
- **kind:** req
- **depends:** UI-PAL-9, UI-PAL-10, UI-PAL-11

The stylesheets of a declared palette element are its resolved `styles` (UI-PAL-11): the `styles` of every element of its `extends` chain (UI-PAL-10), walked from the declared element to the root, then its own. So a component that declares a derived element links the stylesheets of its bases too; declaring both a derived element and its base changes nothing, as the set is a union.
Only the ID before `@` of an `extends` value locates the spec of the base; the pinned base version is not compared here.

### UI-ANG-70 — `palette-styles` reports a base spec it cannot read and a malformed `extends`, never passing silently
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-54, UI-ANG-56, UI-ANG-69, UI-PAL-10

For a palette component of UI-ANG-54, each of these is a finding with the component file as path, and the set comparison of UI-ANG-54 is not made for that component:
* the spec of a base element of the chain of UI-ANG-69 cannot be read (absent from the palette, unparseable, or without a valid `styles` array); message `spec of <ID> cannot be read: <spec path>`, naming the base element, as UI-ANG-56 says for a declared element;
* an `extends` value that is not a string of the form `DS-<BASE>@<version>` (UI-PAL-10), on a base element or on a declared element itself (the latter is this item, not UI-ANG-56): the spec of the element carrying it counts as unreadable, with the message of the previous item naming that element.

### UI-ANG-71 — `palette-styles` reports an `extends` cycle, never passing silently
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-54, UI-ANG-69, UI-ANG-70

For a palette component of UI-ANG-54, an `extends` chain of UI-ANG-69 that returns to an element already on it is a finding with the component file as path, and the set comparison of UI-ANG-54 is not made for that component. Message `extends chain of <D> forms a cycle: <D> -> ... -> <R>`, with `<D>` the declared element and `<R>` the first element met twice, the path in walk order; `<R>` is `<D>` only when `<D>` lies on the cycle. Each declared element reaching a cycle gets its own finding.

### UI-ANG-57 — `palette-styles` reads the specs relative to the current directory, with the palette directory of `.claude/ui-linkage.json`
- **kind:** req
- **depends:** UI-ANG-42, UI-ANG-49, UI-ANG-54, UI-LNK-1, UI-PAL-1

The repository root of the rule is the current directory of the run; the shipped job runs from the repository root (UI-ANG-49). A project whose Angular tree is below the root runs the script from the root with the source directory as the argument (for example `web/src`); the script has no `--root` option.
The spec of the element `<ID>` is `<palette>/<ID>.json` (UI-PAL-1), where `<palette>` is the `palette` key of `.claude/ui-linkage.json` (UI-LNK-1) and is `design/palette` when the file or the key is absent. The `styleUrl` of a component is resolved from the directory of the component file.
A `.claude/ui-linkage.json` that exists but cannot be read or parsed, or a `palette` key that is present but not a non-empty string, is a config error and never a fallback to the default: it ends the run the way a usage error does (UI-ANG-42), with exit 2 and a message on stderr that names the file and no finding on stdout.

### UI-ANG-60 — `palette-styles` compares the linked files and the `styles` pointers as normalized repo-root-relative paths
- **kind:** req
- **depends:** UI-ANG-54, UI-ANG-56, UI-PAL-9

A `styles` pointer and a `styleUrl` path are each normalized to a repo-root-relative path with `/` separators, the way `ui-linkage` normalizes a pointer (`.` and `..` segments resolved, a trailing slash stripped), so `./a.css` and `a.css` are one file. The two sets of UI-ANG-54 are compared in that form, and the message names the normalized paths.
A `styles` pointer that resolves outside the repository root is not read: it is reported as UI-ANG-56 says for a pointer that names no file.
A `styleUrl` path that resolves outside the repository root is not read either: it is not given the message of a pointer that names no file, and it is reported as an extra file in the message of UI-ANG-54.

### UI-ANG-58 — `palette-styles` problems at one location are reported as one line, whose message lists them all
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-54, UI-ANG-55, UI-ANG-56, UI-ANG-59, UI-ANG-70, UI-ANG-71

Under UI-ANG-43 a place and rule is reported once, and no problem of `palette-styles` is lost by it: when several problems of UI-ANG-54 to UI-ANG-56, UI-ANG-70, UI-ANG-71 and UI-ANG-59 hit the same path and line (or the same path with no line), one finding line is printed, whose message is the messages of those problems joined by ` | `, in the order of those facts and within a fact in the order of its list.
Two problems at different lines are two lines. The place and rule dedup of the other rules is unchanged.

### UI-ANG-59 — `palette-styles` reports component metadata it cannot read statically: a spread, a non-literal `encapsulation` and a non-literal `templateUrl`
- **kind:** req
- **depends:** UI-ANG-43, UI-ANG-54, UI-ANG-55, UI-ANG-56

For a palette component of UI-ANG-54, each of these is a finding with the path of the component file and the line of the place, never a silent pass, as for the non-literal `styleUrl` of UI-ANG-56:
* a spread in the object passed to `@Component(`, which may carry any of the properties the rule reads; message `metadata has a spread, not statically readable`;
* an `encapsulation` whose value is not written as `ViewEncapsulation.<name>`; message `encapsulation is not ViewEncapsulation.<name>`;
* a `templateUrl` that is not a string literal, so its `<style>` cannot be read; message `templateUrl is not a string literal`.

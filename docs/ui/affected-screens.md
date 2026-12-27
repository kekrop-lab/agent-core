### UI-AFF-38 — The screen walk follows the importers of a changed script over every script of the application
- **kind:** req
- **depends:** UI-AFF-10, UI-AFF-25, UI-AFF-29, UI-AFF-31, UI-AFF-33, UI-AFF-40, UI-AFF-46, UI-AFF-50, UI-AFF-51, UI-BRD-64, UI-LNK-13, UI-LNK-17, UI-LNK-22, UI-WEB-629

The walk starts at a changed `.ts`, `.tsx`, `.js` or `.jsx` file under a UI root that exists, is no stories or test file, lies in no `design/` subfolder and passed steps 1 and 2 of UI-AFF-10; a component file (UI-AFF-25) is one.
It climbs from a file to its importers, among the scripts of the graph (UI-AFF-50); `.mjs`, `.cjs`, `.mts` and `.cts` files count. An import is every form of UI-LNK-13, type-only and literal `import()` included, resolved by UI-LNK-17 and UI-LNK-22 and, for a package of the project, UI-BRD-64, and a string literal naming a script from its file's folder (UI-AFF-33). Barrels follow UI-AFF-40; UI-WEB-629 says how far the walk goes, and UI-AFF-51 where a way of it ends.
The scripts of the application root's `.claude` directory (the vendored tools) take no part, as importers or for the doubts of UI-AFF-46; what a `.storybook` entry file loads there stays as UI-AFF-33 says.

### UI-AFF-39 — Every screen and layout the walk meets is named in the verdict, and elements stay with the existing closures
- **kind:** req
- **depends:** UI-AFF-11, UI-AFF-29, UI-AFF-37, UI-AFF-38, UI-AFF-51, UI-ENT-3, UI-WEB-286, UI-WEB-617

A screen or layout entity (UI-ENT-3) whose folder, outside `design/`, holds the changed file or a file of its walk (UI-AFF-38) goes into the `screens` of the verdict (UI-AFF-37). So a changed file of a screen's own folder names that screen.
These are besides the components: a module that components and screens reach gives both. Who brings what:
* a component: UI-AFF-29 seeds the first components above the file, and UI-AFF-11 their composers;
* a screen that uses the element of such a component in its template: UI-WEB-286;
* a screen that reaches the file by imports, through a component, a helper component or a barrel: this walk;
* a screen that names a selected layout in its passport: UI-WEB-286 and UI-WEB-617.
An entry adds no element. UI-AFF-51 says where a way of the walk ends.

### UI-AFF-40 — A load of a barrel that says which names it takes follows only the re-exports that give them
- **kind:** req
- **depends:** UI-AFF-38, UI-AFF-41

A barrel is a script whose every statement is `export * from`, `export * as <name> from` or `export { … } from`, type forms included. The walk (UI-AFF-38) climbs from a file through a barrel to an importer of the barrel only when that importer takes a name the file's re-export gives, through nested barrels too.
Only these loads say their names: `import { a, b as c } from`, `import d from` (the name `default`), `export { a } from`, `import('<x>').then((m) => m.A)` and `.then(({ A }) => A)`, with `m` used for nothing but such members. Every other load (a namespace, a side effect, `require()`, another `import()`) takes all names.
An `export * from` gives no taken name only when every export of its target can be read and none is one of them. A barrel that is itself the changed file has all its importers. UI-AFF-41 says when names are not told apart.

### UI-AFF-41 — A barrel is not narrowed for a change that can run something when the barrel is loaded
- **kind:** req
- **depends:** UI-AFF-40, UI-AFF-53

Loading a barrel runs every module it re-exports, so UI-AFF-40 narrows a re-export only when every file on the way from the changed file up to the barrel is quiet; else every importer of the barrel is climbed to.
A file is quiet when each top-level statement is an import that binds a name, a re-export, or a declaration or default export; and each call, `new`, tagged template and decorator that runs when it loads (outside a function body) has as callee a binding imported from a package no file of the project holds, a member of one or the result of such a call, or is `new Map`, `new Set`, `new WeakMap`, `new WeakSet`, `Symbol()` or `Object.freeze()`.
Apart from the forms of UI-AFF-53, a side-effect import, an expression statement, a top-level block, a call of a project function at load and anything the script cannot tell make it loud. Accepted risk: a package call that changes something global counts as quiet, or nearly every state module behind a barrel would select every screen.

### UI-AFF-53 — A stylesheet import and a literal set on a declared name leave a file quiet
- **kind:** req
- **depends:** UI-AFF-41

Two statement forms are quiet for UI-AFF-41 besides those it names:
* a side-effect import of a stylesheet (`.css`, `.scss`, `.sass`, `.less`): a changed stylesheet has rules of its own;
* an assignment of a string, number, boolean or `null` literal to a member of a name the file declares, as in `X.displayName = 'X'`.

### UI-AFF-42 — A change on a way to the application entry that passes no screen names every screen, unless a barrel or route file says which
- **kind:** req
- **depends:** UI-AFF-38, UI-AFF-39, UI-AFF-43, UI-AFF-52, UI-ENT-3, UI-WEB-286, UI-WEB-630

A changed file is application-wide when its walk (UI-AFF-38) reaches an application entry (UI-AFF-43) by a way on which no importer belongs to a screen or a layout; a screen that wraps does not end a way. UI-WEB-630 says when a file wraps.
An application-wide barrel (UI-AFF-52) or route file that wraps nothing and loads, by value imports followed downwards, a component file of a screen or layout names those, besides UI-AFF-39. A route file holds `loadComponent`, `loadChildren`, `<Route`, or an object with `path` and one of `component`, `element`, `lazy`. Every other application-wide file names every screen and layout. None selects an element by this. When a file reached downwards loads something and cannot be read as tokens, every screen and layout is named.
A component file (`.tsx`, `.jsx`, or holding `@Component(`) of a screen or layout is not application-wide; a screen that wraps names every screen and layout.

### UI-AFF-43 — The application entry is read from fixed places, and no other file counts as one
- **kind:** req
- **depends:** UI-AFF-42, UI-AFF-45, UI-AFF-46, UI-AFF-55

An application entry is a script file named by:
* the `src` of a `<script>` of an `index.html` below the application root;
* `main` or `browser` of the options of the target named `build`, and of no other target, in an `angular.json` or a `project.json` of the repository;
* `main` of the application root's `package.json`;
* the name `index.js`, `index.ts` or `index.tsx` directly in the application root.
A path is read from the folder of the file that names it, and a leading `/` from the application root. A value that names no script of the application gives no entry.
A file loaded by name from anywhere else (a file router, a server or worker entry, a second build) is no entry. A file is an unknown entry when, on a way that passes no screen or layout, it is no entry, has no importer and does not meet the dead conditions of UI-AFF-45; a changed component file of a screen or layout (UI-AFF-42) has none. UI-AFF-55 excepts a file that only tests import.

### UI-AFF-55 — A file that only test files import is no unknown entry when nothing loads it by place or by name
- **kind:** req
- **depends:** UI-AFF-17, UI-AFF-43, UI-AFF-45, UI-AFF-50

A file whose only importers are test files (UI-AFF-17), at least one of them, is no unknown entry (UI-AFF-43) when both hold:
* it lies below neither `app` nor `pages` directly in the application root, the file-router folders of UI-AFF-50, nor below `src/pages` of it, and it is no `.tsx` or `.jsx` file below its `src/app` (a plain script there is often a test helper);
* no tracked `.html` or `.json` file and no tracked script that is no test file holds a string that ends in its `<folder>/<name>`, by the string test of UI-AFF-45, `index` files included.
In that test, here and in UI-AFF-45, a name in a comment of a script, quoted or not, is no string only if the comment starts its line and nothing earlier in the file casts doubt on it (JSX text, a regular expression); else it counts as a string.
A way that ends at such a file gives nothing, and for UI-AFF-45 the file counts as not loaded by name, wherever it lies. In every other case it stays an unknown entry.

### UI-AFF-44 — A stories file of the walk stands for what it shows, and a Storybook entry that reaches the change is a full run
- **kind:** req
- **depends:** UI-AFF-28, UI-AFF-32, UI-AFF-33, UI-AFF-34, UI-AFF-35, UI-AFF-38, UI-AFF-46, UI-AFF-54

A stories file the walk (UI-AFF-38) meets whose parameters are readable (UI-AFF-35), each `ds` element having a component, gives only what they name, as UI-AFF-34 says, and no component it imports. Any other seeds the components it imports (UI-AFF-28) and the screens holding a file of its walk, unless UI-AFF-54 says it seeds nothing. From a stories file the walk climbs to no file of a `.storybook` or `.rnstorybook` directory, so a generated list of stories ends nothing.
A file of a `.storybook` or `.rnstorybook` directory that is an entry file by the names of UI-AFF-32, or that such a file reaches (UI-AFF-33) not through a stories file, is loaded by every story. When the walk meets one, the changed file is a full run, whatever else reaches it (UI-AFF-46). A stories file the script cannot walk (`.mdx`, `.vue`, `.svelte`, `.astro`) that imports a file of the walk is a full run too.

### UI-AFF-54 — An unreadable story reached through the route table or the application entry seeds nothing
- **kind:** req
- **depends:** UI-AFF-29, UI-AFF-42, UI-AFF-43, UI-AFF-44

A stories file that UI-AFF-44 does not read by its parameters, reached only by ways on which a route file (UI-AFF-42) or an application entry (UI-AFF-43) lies above the changed file, seeds by that story no component and no screen: a story that mounts the whole application says nothing about which part of it changed.
What UI-AFF-29 gives stays, so the elements are never fewer than those of the component walk.

### UI-AFF-45 — A module that is surely dead selects nothing
- **kind:** req
- **depends:** UI-AFF-38, UI-AFF-39, UI-AFF-43, UI-AFF-44, UI-AFF-46, UI-AFF-55

A changed script gives nothing, and alone the verdict `none`, when all of these hold:
* no component, screen, layout or stories file is in its walk (UI-AFF-38), and no application entry (UI-AFF-43) or Storybook entry (UI-AFF-44);
* every file of the walk lies under `src/features/` or `src/ui/` of the application root, where nothing is loaded by name (UI-AFF-55 adds files that only tests import);
* no tracked `.html` or `.json` file and no tracked script outside the UI roots holds a string that ends in the `<folder>/<name>` of a file of the walk, with or without extension (for an `index` file also in the last two names of its folder), and no `.json` file of its folder holds `./<name>` so;
* no other doubt of UI-AFF-46 applies.
The script writes to standard error one line `ui-affected: nothing renders <path>` for each such file.

### UI-AFF-46 — A doubt of the screen walk is a full run, or every screen where a component reaches the file
- **kind:** req
- **depends:** UI-AFF-16, UI-AFF-29, UI-AFF-36, UI-AFF-38, UI-AFF-42, UI-AFF-43, UI-AFF-44, UI-AFF-45, UI-AFF-50, UI-BRD-64, UI-BRD-68, UI-WEB-629

The reason is `<path>: <why>`, taking the first of these, then the first file in byte order:
* `loaded by Storybook (<file>)` (UI-AFF-44): always a full run;
* `unfollowed load (<file>: <load>)`: a file of the graph (UI-AFF-50) holds a load of the first doubt of UI-AFF-36 (UI-BRD-64, UI-BRD-68) that UI-WEB-629 does not read;
* `symbolic link (<link>)`: a tracked link is, or points to, a script or a folder below the application root;
* `unreadable stories file (<file>)` (UI-AFF-44);
* `unreadable importer (<file>)`: any other `.vue`, `.svelte` or `.astro` file below the application root, or `.mdx` file of the graph, imports a file of the walk that is no stories file;
* `unknown entry (<file>)` (UI-AFF-43);
* `no component imports it (<root>)`: nothing gave an element, a screen or a layout and UI-AFF-45 does not hold, a project with no screen or layout entity included.
When a component reaches the file (UI-AFF-29), every doubt but the first names every screen and layout instead.

### UI-WEB-629 — The screen walk goes through every file and reaches platform variants and the files a template load names
- **kind:** req
- **depends:** UI-AFF-31, UI-AFF-38, UI-AFF-44, UI-AFF-46, UI-AFF-51, UI-AFF-56, UI-LNK-22

The walk of UI-AFF-38 goes on through components, screens, layouts and any other file, and ends only as UI-AFF-44 says for stories and UI-AFF-51 for a passed screen or layout.
What reaches `<name>` also reaches its `.ios`, `.android`, `.native`, `.web`, `.windows`, `.macos` and `.tv` variants.
With `--map` it reads the working tree (UI-AFF-31).
An `import()` or `require()` of a template with a substitution, whose text before the first one starts with `./`, `../` or a mapped alias (UI-LNK-22) and holds a folder part, is an import, of all names, of every file below that folder whose path, with or without its script extension, ends in the template's fixed end: `./locales/${lang}.json` loads the `.json` files of `locales` and nothing else. Such a load is no doubt of UI-AFF-46; any other non-literal argument is. UI-AFF-56 says which sources a fixed end matches and when a template is no such import.

### UI-AFF-56 — A template load reaches the TypeScript source of its fixed end, and one that names no file stays a doubt
- **kind:** req
- **depends:** UI-AFF-46, UI-LNK-17, UI-WEB-629

For a template load of UI-WEB-629, a fixed end `.js`, `.jsx`, `.mjs` or `.cjs` also matches the `.ts` and `.tsx` source of the same stem, as UI-LNK-17 says for a written specifier.
A template that names no file at all is no such import: it stays the doubt `unfollowed load` of UI-AFF-46.

### UI-WEB-630 — A file wraps others when it can render what it does not import
- **kind:** req
- **depends:** UI-AFF-42

For UI-AFF-42 a file of no screen wraps when it or its template holds an element `Outlet`, `router-outlet`, `ng-content` or one ending in `Provider`, names `useOutlet`, or, in a `.tsx` or `.jsx` file, `children` other than as a key of an object literal.
`children` counts unless it is certainly such a key: `children: [`, or a key of a literal that directly follows `=`. In a file that cannot be read as tokens every `children` counts.
A screen wraps as a whole, and only by an element `Outlet` or `router-outlet` or the name `useOutlet` in any file or template of its folder, outside `design/`: a provider or `children` there wraps its own content.

### UI-AFF-50 — The graph of the screen walk holds what the application can bundle
- **kind:** req
- **depends:** UI-AFF-15, UI-AFF-38, UI-AFF-43, UI-AFF-45, UI-AFF-46

When a UI root (UI-AFF-15) is the application root itself, the graph is every script git tracks below the application root and in `.storybook` and `.rnstorybook` directories, test files left out.
Otherwise it starts from the scripts below each first-level folder of the application root that holds a UI root, an application entry (UI-AFF-43) or a `.storybook` or `.rnstorybook` directory, and below `app` and `pages` (where file routers look); from the application entries and the `App` scripts directly in the application root; and from those Storybook directories. Every script these reach by imports is added, test files left out. Of `.mdx` files the graph holds those a script of it imports, directly or through other `.mdx` files, and those below a folder named `app` or `pages`.
Any other script (tools, end-to-end tests, configuration files of the root) is no importer and no source of a doubt of UI-AFF-46; UI-AFF-45 still reads its strings.

### UI-AFF-51 — A way that has passed a screen or layout ends where the application mounts it
- **kind:** req
- **depends:** UI-AFF-38, UI-AFF-42, UI-SCK-2, UI-WEB-287, UI-WEB-630

A way of the walk (UI-AFF-38) has passed a screen or layout when an importer on it is a file of its folder, or the changed file is a component file of it (UI-AFF-42). Past a layout, or a screen that does not wrap (UI-WEB-630), the way ends at a route file (UI-AFF-42) outside that folder; and from a barrel through which only that entity or a route file is taken, it goes on only to files of screens and layouts and to component files that are no route file.
A route shows the screen at an address of its own, not inside another screen (UI-SCK-2, UI-WEB-287). So a wrapping screen or layout whose own picture shows a routed child is not selected by a change of that child. A screen that another screen or component imports is still climbed through.
Accepted limit: a module that is no component file and takes a page component from such a barrel, to open it as a dialog for instance, is not climbed to, so the screens that use that module are not named.

### UI-AFF-52 — An application-wide barrel is narrowed only when all that is taken from it leads to screens or routes
- **kind:** req
- **depends:** UI-AFF-40, UI-AFF-42

UI-AFF-42 narrows an application-wide barrel to the screens it loads only when every name that its importers on an application-wide way take leads, through any nested barrels, to a component file of a screen or layout or to a route file. A load that takes all names takes every one of them.
Else every screen and layout is named: a root that takes a provider from the barrel changes every screen, whatever screens the barrel also gives.

### UI-WEB-627 — The job log names each changed module that selects nothing
- **kind:** req
- **depends:** UI-AFF-45, UI-WEB-619

The `select` of the web and of the React Native layer writes the lines `ui-affected: nothing renders <path>` of UI-AFF-45 to standard error after the verdict line of UI-WEB-619, one per file. Standard output does not change.

### UI-WEB-628 — A module change that React Native once answered with a full run still renders what that layer renders
- **kind:** info
- **depends:** UI-AFF-44, UI-AFF-45, UI-RNA-7, UI-WEB-618

The React Native layer renders the stories of elements and the listed application screens. A changed module reaches element stories only through a component or a stories file, which the walk seeds (UI-AFF-44). The listed application screens do not depend on the verdict: the accessibility job ends early only when the list is empty (UI-RNA-7). So a verdict of screens alone (UI-WEB-618) loses no picture and no scan of that layer, and neither does a dead module (UI-AFF-45).

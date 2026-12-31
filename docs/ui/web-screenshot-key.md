### UI-WEB-631 — A kept picture answers one render job only while the key of that job, a hash over the content of everything its picture depends on, is unchanged
- **kind:** req
- **depends:** UI-WEB-25, UI-WEB-30, UI-WEB-132, UI-WEB-282, UI-WEB-671

Every render `compare` can take from a kept result has a key of its own: the sample of a state or of a combination, a story, a state story of a screen or a layout at one width, and a sample read for the drift judgement at one window width. The key is a hash over what is rendered (which sample or story, which width and outset) and over the paths and contents of every file the picture depends on, so a moved file is a new key.
A kept result is used only when its key equals the key of the job in this run. Baselines are in no key, and neither is a setting that changes only the judgement of a picture.
The key is computed from the checkout alone: it reads nothing below `node_modules`, is the same before and after the install and the build, and holds no absolute path, no time and no pipeline value.
Whatever the key cannot tell widens it, never narrows it.

### UI-WEB-632 — The key of a story holds its story file and everything that file reaches by imports, stylesheets and assets included
- **kind:** req
- **depends:** UI-WEB-631, UI-WEB-634, UI-WEB-635, UI-WEB-636, UI-WEB-638, UI-LNK-17, UI-LNK-22, UI-BRD-64, UI-WEB-675, UI-WEB-676, UI-WEB-677, UI-WEB-678, UI-WEB-679

The key of a story render holds the story file and, transitively, every file it reaches: by every import form, relative, mapped by tsconfig or naming a package of the repository (UI-BRD-64); by `@import`, `@use`, `@forward`, `url()` and `composes ... from` in a stylesheet; by `new URL(..., import.meta.url)`; and by the template and style files a component names as strings. It goes on through a file that declares a component, so the hosts of a changed element and the screens that hold it get new keys.
An absolute URL that a static directory of Storybook serves is covered by the static directories, which are in every key.
Resolving a reference takes every file that can win: each extension, an `index` file, each platform variant and the entries of a folder's own `package.json`, so the order a bundler tries them in does not matter.

### UI-WEB-633 — The key of a sample holds the sample file and every file it links, transitively
- **kind:** req
- **depends:** UI-WEB-267, UI-WEB-274, UI-WEB-305, UI-WEB-631, UI-WEB-635, UI-WEB-638, UI-WEB-675, UI-WEB-679, UI-WEB-693

The key of a sample render holds the sample file and, transitively, every file the page can load from it: stylesheets and what they import or name by `url()`, images and `srcset` entries, fonts, referenced `svg` files, scripts and framed documents, the generated style and icon copies it links included. A sample whose script fails UI-WEB-693, or links what the key cannot follow, has the whole source tree in its key (UI-WEB-638).
A plain path inside the source tree, not one git ignores, that the sample links and no file is at puts that path, as missing, into its key, not the whole tree; the file appearing is a new key. A path that leaves the source tree or cannot be read as a path widens.
The sample of a combination (UI-WEB-267) is keyed by the composed page (UI-WEB-274) and everything that page links, so an edited source sample is a new key only when the composed page or what it links changes. The key of a drift snapshot (UI-WEB-305) holds the sample and the window width it is read at.

### UI-WEB-634 — Every key holds the Storybook configuration with what it reaches, the static directories, the global base and the tokens
- **kind:** req
- **depends:** UI-AFF-32, UI-AFF-33, UI-WEB-1, UI-WEB-631, UI-WEB-632, UI-WEB-638, UI-WEB-675

Every story key holds each entry file of every `.storybook` directory (UI-AFF-32), the head and body files included, with everything it reaches as UI-AFF-33 and UI-WEB-632 say, and every file of every static directory of Storybook, however it is named: the configuration, the build command or a builder setting of the application. A static directory that cannot be told puts the whole source tree in the key.
Every key, a sample's included, holds the files of the style directory, of the token directory (UI-WEB-1) and of the global base of the affected configuration.

### UI-WEB-635 — Every key holds every file of the source tree except those that enter by reference alone and a few kinds no picture comes from
- **kind:** req
- **depends:** UI-AFF-15, UI-ROOT-1, UI-WEB-631, UI-WEB-632, UI-WEB-633, UI-WEB-638, UI-WEB-640, UI-WEB-634, UI-WEB-637

A script, stylesheet, markup, image or font file enters a key only by reference (UI-WEB-632, UI-WEB-633) when it lies below a UI root (UI-AFF-15), in a first-level folder of the application root (UI-ROOT-1) holding one, in a `.storybook` directory or in the design directory (`designDir` of `.claude/ui-design.json`), unless its name starts with a dot or holds `.config.`, or it lies in a `__mocks__` folder, loaded by convention.
Every other source tree file is in every key, outside the application root too: data files such as `.json`, tool configuration, CI files, `.claude/stack/`, the `.claude/ui-*.json` settings as UI-WEB-640 says, the layout file.
Only these are left out of it: Markdown, test scripts (`.test.` or `.spec.` in the name), the entities' `design/` folders, the rest of `.claude/` and the docs layer's fact lock. A referenced left-out file is still in the key; no baseline ever is.
The `.env*` files of the application and repository roots are in every key, tracked or not.

### UI-WEB-636 — A third-party package is in the key through the lockfile and the manifests, a package of the repository through its content
- **kind:** req
- **depends:** UI-BRD-64, UI-WEB-42, UI-WEB-43, UI-WEB-631, UI-WEB-635, UI-WEB-638, UI-WEB-573

Every key holds the lockfile and every `package.json` of the repository. An installed third-party package counts by these alone, so nothing below `node_modules` is read.
A package is third-party only when the lockfile installs it from outside the repository. A package of the repository (UI-BRD-64, `file:`, `link:` and workspace dependencies) that a key reaches is in it with all its source files. One whose entry is no file of the source tree, a built output for instance, puts the whole source tree in the key.
With an install command of the consumer's own and no lockfile (UI-WEB-43) the installed versions are not known, and the run takes nothing from the store.
A build or install command of the consumer's own, unlike a build script of a vendored layer (UI-WEB-573), puts the whole source tree in every key unless the layer can tell that it only runs the standard install and Storybook build.

### UI-WEB-637 — A build configuration that the key cannot read as adding nothing puts the whole source tree into every key
- **kind:** req
- **depends:** UI-WEB-43, UI-WEB-573, UI-WEB-631, UI-WEB-635, UI-WEB-638, UI-WEB-674, UI-WEB-675

A build, compiler or Storybook configuration may give a story a module, style or file that no import names: injected imports or style text, automatic imports, a glob, a folder a plugin reads. The key stays narrow only for the plugins and options the layer knows to add nothing, the two below included; for any other, or when it cannot tell, the whole source tree is in every key.
A file that a configuration names by a literal string is in every key, with what it reaches, with two exceptions. A replacement file (`fileReplacements` of Angular) is in a key only where the file it replaces is reached: both are then in it, with what they reach. The entry of the application build (`browser`, `main`, `server`, `index` and the like) is no file of the Storybook build and is not in every key for being named there. Styles, polyfills, assets and whatever else the Storybook build takes from that configuration stay in every key, and so does the configuration file.

### UI-WEB-638 — What the key cannot tell puts the content of the whole source tree into it
- **kind:** req
- **depends:** UI-BRD-68, UI-WEB-631, UI-WEB-633, UI-WEB-676, UI-WEB-677, UI-WEB-678, UI-WEB-680

The source tree is every file git tracks and every untracked file it does not ignore, the job's output directory, the dependency cache and `node_modules` left out; baselines are never in it. A submodule counts by its commit.
The whole source tree enters a key when its walk meets: an import or reference that cannot be resolved, a missing file a sample links excepted as UI-WEB-633 says; a non-literal or glob load (UI-BRD-68); a virtual module; a file kind or loader whose references the walk cannot read; a symbolic link; a reference to an ignored file or to a file outside the repository that is no third-party package; a file it cannot read or parse; a folder manifest that cannot be read or names an entry that is computed or no file of the tree; a computed `templateUrl`, `styleUrl` or `styleUrls`.
So in doubt a change anywhere renders again, and a commit of baselines alone still renders nothing.

### UI-WEB-639 — Every key holds the environment of the render: the job image, the runtime and browser versions, the platform, time zone, locale and build variables
- **kind:** req
- **depends:** UI-WEB-22, UI-WEB-35, UI-WEB-43, UI-WEB-631

Every key holds the image reference the job runs on (UI-WEB-35), the versions of Node, Playwright and the browser build found in that job, the operating system and processor architecture, the values of `TZ`, `LANG` and every `LC_*` variable, and the install and build commands (UI-WEB-43).
It holds the name and value of every variable that can enter the build: `NODE_ENV`, `BABEL_ENV`, `NODE_OPTIONS`, every variable named `STORYBOOK_*`, `VITE_*` or `BROWSERSLIST*`, and every variable a configuration file reads by a literal name. A configuration that reads a variable by a computed name, or hands the whole environment to the build, lets the run take nothing from the store.

### UI-WEB-640 — Every key holds the layer's files and the settings that change a picture, and no setting that only judges one
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-27, UI-WEB-28, UI-WEB-281, UI-WEB-296, UI-WEB-631, UI-WEB-635, UI-WEB-699

Every key holds the content of the vendored layers under `.claude/stack/`, so an upgrade that changes the renderer, the settle rules or a geometry rule renders again.
Of `.claude/ui-web.json` it holds values, not the file as text: those of every key except `channelTolerance`, `pixelTolerance`, `screenWidths` and `storybookSourceMaps` (UI-WEB-699). `channelTolerance` and `pixelTolerance` (UI-WEB-28) only judge, so a changed tolerance renders nothing and judges the kept pictures by the new value. The width of a screen render (UI-WEB-281) and the outset of a sample or story (UI-WEB-27, UI-WEB-296) are part of the key of that render, not of every key.

### UI-WEB-641 — The key does not see the time, random data, or what an image or an install fetches under an unchanged name
- **kind:** info
- **depends:** UI-WEB-631, UI-WEB-639, UI-WEB-642, UI-WEB-674

These are accepted limits of the kept pictures; the runs that read no store render them afresh.
A story or a sample that shows the current date or time, random data or another value of the run keeps the picture it had when it was rendered.
An image pushed again under the same reference with the same versions is taken for the same image, fonts and system libraries included.
What an install script, a CI hook or a remote CI include downloads or writes into an ignored file, without a change of a file of the source tree, is not seen unless the build reads it by an import or it is an `.env*` file.
A third-party stylesheet function or mixin that loads a file of the project by a path put together from parts at build time is not seen (UI-WEB-674).
Two runners of one processor architecture are taken to render alike.
A rendering that succeeded but came out wrong by chance is judged as kept until its key changes or the store is turned off.

### UI-WEB-674 — In a stylesheet a computed argument widens the key where it may reach a path, and not in a function or mixin of a package
- **kind:** req
- **depends:** UI-WEB-632, UI-WEB-638, UI-WEB-641

A computed argument widens the key (UI-WEB-638) where it goes to something that loads a path: `url()`, `data-uri()`, `load-css()`, `image-set()` and the like. So does one of a function that neither the project defines, a package brings nor plain CSS, Sass or Less is. A bare name counts as a package's where any stylesheet of the project imports a package into the shared namespace, `ns.name` by what the `@use` of `ns` names.
A function or mixin of the project is read where it is defined, so a load of its own widens there. A function or mixin of a third-party package does not widen for a variable argument, or the theme mixin of a design system would put the whole source tree into every key; the risk is accepted (UI-WEB-641).

### UI-WEB-675 — In a stylesheet, an HTML file and a configuration every quoted string and unquoted `url()` argument that names a file or folder of the source tree is a reference
- **kind:** req
- **depends:** UI-WEB-632, UI-WEB-633, UI-WEB-637

In a stylesheet (UI-WEB-632), an HTML file (UI-WEB-633) and a configuration (UI-WEB-637), every quoted string and every unquoted `url()` argument that names a file or folder of the source tree is a reference, whatever stands around it. A key may so hold more than the page loads, a page that an `a` element only links for instance; that is accepted, since it only renders more.

### UI-WEB-676 — A script is read only for the forms of loading the layer knows, and any other use of a loading name widens the key
- **kind:** req
- **depends:** UI-WEB-632, UI-WEB-638, UI-WEB-637, UI-WEB-693

The read forms are `import('x')`, `require('x')`, `require.resolve('x')`, `new URL('x', import.meta.url)`, `import.meta.env`, `module.exports` and `module.id`. `typeof require` and `require &&` load nothing, and so for `module` and `System`; `typeof` of a call or of a member is judged as that call or member. A property, a key or a local declaration of one of these names loads nothing. A name declared with `declare` is the global one, not a local one, and a parameter is local in its own function only. In a configuration script of the project `import.meta.url`, `.dirname` and `.filename` load nothing; UI-WEB-637 judges what the configuration does with them.
Any other use of `import.meta`, `require`, `module` or `System`, one reached through the global object included, and a dynamic `import` of no literal widen the key to the whole source tree (UI-WEB-638).
The scripts of a sample page are judged by UI-WEB-693 instead.

### UI-WEB-677 — A stylesheet or a template written inside a script is read like a file of its kind
- **kind:** req
- **depends:** UI-WEB-632, UI-WEB-638, UI-WEB-674

The value of a `styles` or `template` key, a template literal tagged as CSS, HTML or a styled component, and any other string that holds what only a stylesheet holds, as `url(` or `@import`, is read by the rules of a file of that kind; a substitution is a computed part (UI-WEB-674). A stylesheet a component template links is followed.
A component whose `styles`, `template`, `templateUrl`, `styleUrl` or `styleUrls` is not written as literals, or whose `*Url` names no file of the source tree, widens the key to the whole source tree (UI-WEB-638), and so does one whose metadata is spread or passed as a variable.

### UI-WEB-678 — The maps of the manifests from the folder of a file up to the root apply to what that file brings into a key
- **kind:** req
- **depends:** UI-WEB-632, UI-WEB-636, UI-WEB-638

The `browser`, `alias`, `imports` and `exports` maps of every `package.json` from the folder of a file up to the root apply: a file a map names on either side is in the key where the file on the other side is, and files a map puts in the place of a package are in it where the package is imported.
A map that holds a pattern or names a relative file the source tree lacks, and a manifest that cannot be read, widen the key to the whole source tree (UI-WEB-638). A pattern in `imports` or `exports` of a package of the repository below the application does not: that package is taken whole (UI-WEB-636).
Of the manifests of the application and the repository root, `exports` is not read and widens nothing: it acts only on an import of the package by its own name, which widens. Their `imports` widens only where a `#` import is reached. Their `browser` and `alias`, and every map of any other manifest, are as above.
A page read from the checkout goes through no bundler, so no map applies to it.

### UI-WEB-679 — A written path is tried in every spelling a bundler or a page may read it in, and every file found counts
- **kind:** req
- **depends:** UI-WEB-632, UI-WEB-633, UI-WEB-675

A path is tried as written, with its query and fragment cut off and with the query alone cut off, since a file name may hold either character; each of these also percent-decoded, and with CSS escapes undone. In an HTML or SVG file and a template the character entities, numeric ones included, are decoded first.
Every file that any spelling names is in the key.

### UI-WEB-680 — A script that cannot be parsed is checked by its text, which widens more readily
- **kind:** req
- **depends:** UI-WEB-632, UI-WEB-638, UI-WEB-676, UI-WEB-677, UI-WEB-693

In a script the layer cannot parse, a use of a loading name is looked for in the text: what is left of those names once the read forms of UI-WEB-676 are taken out widens the key to the whole source tree (UI-WEB-638), a local declaration of one included. A component in such a file widens too. Every quoted string of it that names a file is a reference, and one that holds what only a stylesheet holds is read as UI-WEB-677 says.
The scripts of a sample page are judged by UI-WEB-693 instead.

### UI-WEB-693 — A script of a sample page that is read as loading nothing leaves the key narrow
- **kind:** req
- **depends:** UI-WEB-633, UI-WEB-638, UI-WEB-676, UI-WEB-677, UI-WEB-679, UI-WEB-680, UI-WEB-694, UI-WEB-695, UI-WEB-696, UI-WEB-702, UI-WA-97

In a sample render (UI-WEB-633), framed pages included, a classic or `type="module"` script, inline or a tree file, loads nothing only when UI-WEB-694 to UI-WEB-696 and UI-WEB-702 accept it whole; UI-WEB-676, UI-WEB-677 and UI-WEB-680 do not judge it.
The whole source tree enters the key (UI-WEB-638) for any other script or `type`, a `src` naming no file of the tree, a script attribute but `src`, `type`, `defer`, `async`, `id`, `nonce`, `nomodule`, `crossorigin` and `data-*`, an `on...` attribute, `srcdoc` and a script in an SVG file.
So does, in a page with a script, uncertain markup: an unmatched or unclosed tag, a quote in an unquoted value, `<noscript>`, `<plaintext>`, a script in `<template>`, `<svg>` or `<math>`, text directly in a `<template>`, or `&` or `<` in a script behind `<svg>` or `<math>`.
A string of a read script naming a tree file, seen from the page's or script's folder, puts it in the key (UI-WEB-679).
The accessibility job keeps no result of a sample (UI-WA-97).

### UI-WEB-694 — A sample script finds, walks and changes elements by the names listed here
- **kind:** req
- **depends:** UI-WEB-693, UI-WEB-695, UI-WEB-696, UI-WEB-702

Every name a script of UI-WEB-693 uses is one listed here, in UI-WEB-695 or in UI-WEB-702, or, used by itself, one it declares where the use stands (UI-WEB-695); any other widens the key, as `fetch`, `this`, `innerHTML`, `style` or `src`. Listed, in the forms of UI-WEB-696:
`document`, `window`, `Array`, `from`, `querySelector`, `querySelectorAll`, `getElementById`, `getElementsByClassName`, `getElementsByTagName`, `closest`, `matches`, `documentElement`, `body`, `shadowRoot`, `activeElement`, `parentElement`, `children`, `firstElementChild`, `lastElementChild`, `nextElementSibling`, `previousElementSibling`, `forEach`, `map`, `filter`, `find`, `some`, `every`, `includes`, `indexOf`, `slice`, `item`, `length`, `textContent`, `show`, `showModal`, `showPopover`, `hidePopover`, `togglePopover`, `close`, `classList`, `add`, `remove`, `toggle`, `replace`, `contains`, `getAttribute`, `hasAttribute`.

### UI-WEB-695 — A sample script may listen, focus, scroll and compute plain values by the names listed here
- **kind:** req
- **depends:** UI-WEB-641, UI-WEB-693, UI-WEB-694, UI-WEB-696

Beside the names of UI-WEB-694 these are listed for a script of UI-WEB-693:
`addEventListener`, `target`, `currentTarget`, `key`, `preventDefault`, `stopPropagation`, `focus`, `blur`, `scrollIntoView`, `scrollTo`, `scrollBy`, `scrollWidth`, `scrollHeight`, `clientWidth`, `clientHeight`, `innerWidth`, `innerHeight`;
`String`, `Number`, `Boolean`, `toString`, `toFixed`, `padStart`, `Math`, `random`, `floor`, `ceil`, `round`, `min`, `max`, `Date`, `now`, `getTime`, `getFullYear`, `getMonth`, `getDate`, `getHours`, `getMinutes`, `toLocaleDateString`, `toLocaleTimeString`, `toISOString`.
Reading the time, a random number or the window size does not widen the key; what a kept picture then shows is the limit of UI-WEB-641.
Declaring a name by which the browser's global object can load, as `fetch`, `open`, `parent`, `top` or `location`, widens.
`addEventListener` is only called, its listener a function written there or one the script declares.

### UI-WEB-696 — A sample script keeps the key narrow only in the forms stated here
- **kind:** req
- **depends:** UI-WEB-693, UI-WEB-694

A script of UI-WEB-693 passes only in forms read with certainty; any other widens the key, as an object literal (`{}` too), destructuring, a default or rest parameter, a class, a regular expression, a tagged template, `var` outside a function, `import`, `export`, `with`, `new` but `new Date`, brackets on a value without a number in them, `<!--` or `-->`, nesting deeper than 100, or a line starting with `(`, `[`, a template, `+`, `-`, `/` or `*` that could go on with the one above.
The only properties assigned are `hidden`, `open`, `checked`, `selected`, `disabled`, `indeterminate`, `inert`, `value`, `className`, `tabIndex`, `scrollTop` and `scrollLeft`; each may be read but `open`.
`setAttribute`, `removeAttribute` and `toggleAttribute` are only called, with a literal first argument among `hidden`, `open`, `checked`, `selected`, `disabled`, `inert`, `readonly`, `required`, `tabindex`, `role`, `popover`, `aria-*` and `data-*`.

### UI-WEB-702 — A sample script may move nodes of its page and ask whether a media query holds
- **kind:** req
- **depends:** UI-WEB-693, UI-WEB-694, UI-WEB-696

A script of UI-WEB-693 may read `parentNode` and `content`, and may only call `append`, `prepend`, `before`, `after`, `replaceWith`, `replaceChildren`, `appendChild` and `insertBefore`, every argument surely a node; any other, a string or number included, widens.
A node is what `querySelector`, `getElementById` or `closest` returns; a name, never assigned, declared once as that or as the first parameter of a function written in `forEach`, `map`, `filter`, `find`, `some` or `every` of a `querySelectorAll` or `getElementsBy...` result; or `parentNode`, `parentElement`, `firstElementChild`, `lastElementChild`, `nextElementSibling`, `previousElementSibling`, `body`, `documentElement`, `activeElement` or `content` of a node, `content` only where its selector is `template` plus attributes, classes or an id. Files a `<template>` names are in the key.
`matchMedia` is only called, with one literal string, and only its `matches` is read; like the window size it does not widen.

### UI-WEB-699 — `storybookSourceMaps` is in no screenshot or accessibility key, and a change of it alone selects nothing
- **kind:** req
- **depends:** UI-RN-21, UI-RN-79, UI-WA-94, UI-WEB-39, UI-WEB-286, UI-WEB-640, UI-WEB-697

No key holds `storybookSourceMaps` of `.claude/ui-web.json` or of `.claude/ui-react-native.json`: a key that holds either file holds its values without this one, and a file with no other key counts as an absent one.
A change of either file that differs from the target in this key alone is no change to a selection: it selects no element, screen or layout (UI-WEB-39, UI-WEB-286, UI-RN-21) and no accessibility screen (UI-WA-94). A file that is no JSON object on either side, and any other difference, select as before.
So the switch adds no render and no scan, also in the React Native jobs, which keep no picture.

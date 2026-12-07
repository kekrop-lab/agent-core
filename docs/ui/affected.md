### UI-AFF-1 — `ui-affected.cjs` decides which components a merge request must screenshot
- **kind:** req
- **depends:** UI-LAY-3, UI-LNK-10, UI-AFF-2, UI-AFF-3, UI-AFF-4, UI-AFF-6, UI-AFF-8, UI-AFF-18

The layer ships `.claude/stack/ui/tooling/ui-affected.cjs`, a Node-core-only script like `ui-linkage.cjs`. It takes the merge request's changed paths (UI-AFF-2) and the linkage map (UI-AFF-3) and prints a verdict (UI-AFF-4).
Options: `--target <ref>` (the target branch ref), `--root <dir>` (default: the current directory), `--map <file>` (UI-AFF-3), `--json` (UI-AFF-6) and `--full` (UI-AFF-18). It judges nothing about the linkage itself (stale declarations are the `check` command's business).

### UI-AFF-2 — The changed paths are the files that differ between the merge-base with the target ref and the working tree HEAD
- **kind:** req

The script lists the paths that `git diff --name-only --no-renames <target>...HEAD` lists, run in `--root`, so a renamed file contributes both its old and its new path and a deleted file contributes its old path. A path is relative to `--root` with `/` separators; only changes inside `--root` are listed.
`--target` is required unless `--full` is given. A ref git cannot resolve, or a `--root` that is not a git work tree, is a failure (exit 1) with one message; it never silently becomes an empty list.

### UI-AFF-3 — The linkage map is the one `ui-linkage.cjs map` prints, taken from the working tree
- **kind:** req
- **depends:** UI-LNK-9, UI-LNK-10, UI-LNK-11, UI-LNK-12, UI-LNK-13

Without `--map` the script builds the map itself, exactly as `map` would print it for `--root`. With `--map <file>` it reads that file instead (a JSON document of the shape of UI-LNK-10; anything else is a usage error, exit 2).
The map describes the checked-out tree, not the target branch: a path that does not exist in the tree (a deleted or renamed-away file) is in no map entry and is classified by the path rules like any other path.
A malformed spec makes the map fail (UI-LNK-9); the script then reports the MALFORMED lines on standard error as a failure (exit 1) and prints no verdict.

### UI-AFF-4 — The verdict is one of three: a component list, `full run`, or none
- **kind:** req
- **depends:** UI-AFF-10

`components`: the sorted list of component paths to screenshot (never empty). `full run`: every component is to be screenshotted, no list is given. `none`: nothing UI-relevant changed, so there is nothing to screenshot.
`none` is a success, not a failure: the exit code is 0, so a CI job that reads the verdict is skipped, not failed.
Which verdict a path set yields is decided by the classification of UI-AFF-10; `full run` wins over a list, and a list wins over `none`.

### UI-AFF-5 — The text output starts with the verdict on its own line, then the list or the reasons
- **kind:** req
- **depends:** UI-AFF-4, UI-AFF-16

Line 1 is `components`, `full run` or `none`. For `components`, each following line is one component path, in byte order. For `full run`, each following line is `reason: ` followed by one reason string (UI-AFF-16). For `none` there are no further lines.
Every line ends with a line feed; nothing else is printed to standard output.

### UI-AFF-6 — With `--json` the output is one JSON document with fixed keys
- **kind:** req
- **depends:** UI-AFF-4, UI-AFF-16

The document is `{"version": 1, "verdict": "components"|"full"|"none", "components": [<paths>], "reasons": [<strings>]}`, in 2-space indent, with a single trailing newline. `components` is the sorted list for `components` and empty otherwise; `reasons` holds the UI-AFF-16 reasons for `full` and is empty otherwise.
The JSON `verdict` word is `full` where the text line is `full run`, so a reader matches an exact string rather than a phrase.

### UI-AFF-7 — Exit code 0 for every verdict, 1 for a failure, 2 for a usage error
- **kind:** req
- **depends:** UI-AFF-2, UI-AFF-3, UI-AFF-8, UI-AFF-18, UI-ENT-6

Exit 0 whenever a verdict (`components`, `full run` or `none`) is printed. Exit 1 when no verdict can be reached: a git failure (UI-AFF-2) or a malformed spec (UI-AFF-3); the message goes to standard error and standard output stays empty.
Exit 2 for an unknown option, a missing `--target` without `--full`, a `--target` that is empty or starts with `-` (it is refused before git runs), an unreadable or invalid `--map` file, or a bad config (UI-AFF-8). It is also the exit of a directory of the old layout under `--root` (UI-ENT-6), which every run except `--full` (UI-AFF-18) finds, because every such run reads the entities: one message on standard error, no verdict.

### UI-AFF-8 — The config is `.claude/ui-affected.json` with four optional array keys
- **kind:** req
- **depends:** UI-LNK-1, UI-ENT-1

`globalBase` (paths whose change forces a full run), `tokens` (design-token paths), `roots` (extra directories that count as UI roots) and `ignore` (paths declared not UI-relevant). Each defaults to an empty array.
Each value is an array of strings, each a repo-root-relative path with `/` separators. An absent file means all defaults; an unreadable file, an unknown key or a value of the wrong type is a usage error (exit 2) with one message naming the key. The component directories are not repeated here: they come from `.claude/ui-linkage.json` (UI-LNK-1), and the entities are found by the entity discovery (UI-ENT-1).

### UI-AFF-9 — A config path names a file or a directory, and a directory matches everything below it
- **kind:** req
- **depends:** UI-AFF-8

A config entry matches a changed path when the two are equal, or when the entry, ignoring one trailing `/`, is a directory prefix of the changed path (`design/base` matches `design/base/reset.css`, not `design/base-extra/a.css`). There are no wildcards.
A config entry that matches nothing is not an error.

### UI-AFF-10 — Each changed path gets its outcome from a fixed order of four steps
- **kind:** req
- **depends:** UI-AFF-9, UI-AFF-12, UI-AFF-13, UI-AFF-17, UI-AFF-19, UI-AFF-22, UI-AFF-25, UI-AFF-26

Step 1, the full-run rules: a configuration file (UI-AFF-19), a tsconfig file that is read (UI-AFF-22), a `globalBase` entry (UI-AFF-12), a `tokens` entry (UI-AFF-13). A path matching any of them yields `full run` and nothing else is looked at. The stricter outcome comes first on purpose: an `ignore` entry cannot hide such a path.
Step 2: a path matching an `ignore` entry (UI-AFF-17) is not UI-relevant.
Step 3, the seed rules, is stated by UI-AFF-25. Step 4, only when no seed rule matched, is stated by UI-AFF-26.
The verdict combines the outcomes of all paths.

### UI-AFF-25 — Step 3 of the classification: the seed rules, which are not exclusive
- **kind:** req
- **depends:** UI-AFF-10, UI-AFF-11, UI-AFF-14, UI-AFF-27

Step 3, the seed rules: a component in the map (UI-AFF-11), an element's styles pointer or a path inside the `design/` subfolder of a base element or a block (UI-AFF-14), a path inside the `design/` subfolder of a screen or a layout (UI-AFF-27). Every one that matches applies and their seeds are united, so a path that is both a component and an element's styles pointer selects itself with its composers and also the element's other components.
A path inside the `design/` subfolder of a screen or a layout seeds no component.

### UI-AFF-26 — Step 4 of the classification: the rules for a path no seed rule matched
- **kind:** req
- **depends:** UI-AFF-3, UI-AFF-10, UI-AFF-11, UI-AFF-15, UI-AFF-17, UI-AFF-28, UI-AFF-29, UI-AFF-30

Step 4, only when no seed rule matched, takes the first of these that applies:
1. A `*.spec.*` or `*.test.*` file is not UI-relevant (UI-AFF-17).
2. A deleted path (absent from the tree, UI-AFF-3) under a UI root yields `full run` (UI-AFF-30).
3. A `*.stories.*` file under a UI root seeds the components it imports (UI-AFF-28).
4. A `.ts`, `.tsx`, `.js` or `.jsx` file under a UI root seeds every component that reaches it by imports (UI-AFF-29).
5. Any other path under a UI root yields `full run` (UI-AFF-15), and so does a path of rules 3 and 4 that no component is found for.
6. A path outside every UI root is not UI-relevant (UI-AFF-17).
The composition closure (UI-AFF-11) applies to every seed of rules 3 and 4.

### UI-AFF-28 — A changed stories file seeds the components it imports
- **kind:** req
- **depends:** UI-AFF-11, UI-AFF-15, UI-AFF-16, UI-AFF-26, UI-LNK-13, UI-LNK-17, UI-LNK-22

A changed `*.stories.*` file under a UI root that no seed rule matched (UI-AFF-26) seeds every component it reaches by imports. The walk is the one that gives a component's `composes` (UI-LNK-13): relative specifiers (UI-LNK-17) and tsconfig-mapped specifiers (UI-LNK-22), passing through files that declare no component and stopping at the first file that declares one.
If the walk reaches no component, the path yields `full run` and its reason names the path (UI-AFF-16). A story that reaches at least one component seeds those components and is not widened by an import in it that cannot be resolved. A `*.stories.*` file that is not a script file (`.stories.mdx`) cannot be walked: it yields `full run` with the reason `unclassified under UI root (<root>)` (UI-AFF-16). The composition closure (UI-AFF-11) applies to the seeds.

### UI-AFF-29 — A changed source module under a UI root seeds every component whose imports reach it
- **kind:** req
- **depends:** UI-AFF-11, UI-AFF-15, UI-AFF-16, UI-AFF-26, UI-AFF-28, UI-LNK-13, UI-LNK-17, UI-LNK-22

A changed `.ts`, `.tsx`, `.js` or `.jsx` file under a UI root that is not a component, not a stories file and that no seed rule matched (UI-AFF-26) seeds every component whose import walk reaches that file. The walk is the one of UI-AFF-28, passing transitively through files that declare no component. A module that only re-exports (a barrel) is such a module and has no rule of its own.
If no component reaches the file, the path yields `full run` and its reason names the path (UI-AFF-16). Doubt widens: an import that cannot be resolved (an alias no mapping resolves, a dynamic import with a non-literal specifier) may hide an importer, so a walk that finds no component does not prove there is none. A module that is reached by at least one component seeds those components and is not widened by an unresolvable import elsewhere. The composition closure (UI-AFF-11) applies to the seeds.

### UI-AFF-31 — The import graph is scanned from the working tree on first need, also with `--map`
- **kind:** req
- **depends:** UI-AFF-3, UI-AFF-28, UI-AFF-29

With `--map` (UI-AFF-3) the map comes from the file, but the import walks of UI-AFF-28 and UI-AFF-29 still read the working tree. The scan runs once per run and only when a path needs it.

### UI-AFF-30 — A deleted path under a UI root keeps the full run
- **kind:** req
- **depends:** UI-AFF-3, UI-AFF-15, UI-AFF-26

A changed path that is absent from the tree (UI-AFF-3), lies under a UI root, is not a `*.spec.*` or `*.test.*` file and was matched by no seed rule yields `full run`, whatever its extension. Its importers changed too and are seeded on their own paths; the full run stays because the deleted file can no longer be walked.

### UI-AFF-27 — A changed path in the `design/` subfolder of a screen or a layout seeds no component and is never a full run, and such a subfolder under a `globalBase` entry is a config error
- **kind:** req
- **depends:** UI-AFF-8, UI-AFF-9, UI-AFF-10, UI-AFF-12, UI-AFF-25, UI-ENT-1, UI-STR-8, UI-WA-2, UI-WEB-286

A changed path inside the `design/` subfolder (UI-STR-8) of a screen or a layout entity (UI-ENT-1), its stylesheet, passport, samples and baselines, is classified in step 3 (UI-AFF-25). It seeds no component and is never a full run, because the accessibility jobs already check every listed screen (UI-WA-2). The web screenshot job selects that screen or layout itself for its own comparison (UI-WEB-286); this classification stays that of components.
A `design/` subfolder of a screen or a layout that lies under, or equals, a `globalBase` entry (UI-AFF-12) is a config error: exit 2 with one message naming both, so the design files of a screen can never be read as global base. The order of the steps of UI-AFF-10 does not change.

### UI-AFF-11 — A changed component selects itself and every component that composes it, transitively
- **kind:** req
- **depends:** UI-LNK-12, UI-LNK-13, UI-LNK-20

A changed path that is a key of the map's `components` seeds that component. The result adds every component whose `composes` reaches a seeded component by any chain of `composes` edges, however long; a cycle terminates and adds each component once.
The closure is applied to every seed of every rule (an element style or spec included), not only to this one: a composer renders its children, so it changes when they change. An edge of `composes` already follows relative imports through files without a declaration (UI-LNK-13), so a component imported through a barrel or a helper is reached. A component reached only through a package specifier that no tsconfig mapping resolves is not found (UI-LNK-20): such a project selects with `--full`.

### UI-AFF-12 — A path under a declared global base forces a full run
- **kind:** req
- **depends:** UI-AFF-8, UI-AFF-9, UI-AFF-23

A changed path matching a `globalBase` entry (reset, fonts, base tokens, anything every element renders on) yields `full run`, with the reason naming the path and the entry.
Which paths are the global base is the project's declaration alone; the script has no default for it. An empty `globalBase` means no path is a global base. A changed generated style copy is judged as its source stylesheet (UI-AFF-23).

### UI-AFF-13 — A token path forces a full run, because the map does not say which elements use a token
- **kind:** req
- **depends:** UI-AFF-8, UI-AFF-9, UI-LNK-11

The map links an element to its style files only (UI-LNK-11), not to the design tokens those files use, and the script does not read style files. A changed path matching a `tokens` entry therefore yields `full run`, with the reason naming the path and the entry: selecting fewer components would risk missing one.
The rule is deliberately simple: a token change is never narrowed.

### UI-AFF-14 — A changed element style or a changed file in an element's `design/` subfolder selects every component that declares the element or an element extending it
- **kind:** req
- **depends:** UI-LNK-11, UI-LNK-32, UI-PAL-1, UI-PAL-9, UI-PAL-10, UI-ENT-1, UI-ENT-3, UI-STR-8

A changed path listed in some element's `styles` (UI-LNK-11) seeds the `components` list of every element that lists it, at any declared version. A path listed by no element is not a style file for this rule.
A changed path inside the `design/` subfolder (UI-STR-8) of a base element or a block, its passport (UI-PAL-1), a sample and a baseline included, seeds the `components` list of that element in the same way; the element is the entity of UI-ENT-3 whose `id` is a key of the map. An element no component declares seeds nothing. The two rules apply to every path that matches, also to one that is itself a component.
For an element B the seeds also include the `components` list of every element that extends B, directly or through a chain of `extends` (`derived` of UI-LNK-32, followed transitively).

### UI-AFF-24 — A `--map` file may omit `derived` on an element, and a `derived` that is not an array of strings is a usage error
- **kind:** req
- **depends:** UI-AFF-3, UI-AFF-7, UI-AFF-14, UI-LNK-32

In a map file given with `--map` (UI-AFF-3), an element entry without the key `derived` is accepted and has no extension: only its own `components` are seeded for it (UI-AFF-14).
A `derived` that is present and is not an array of strings is an invalid map file: a usage error, exit 2 (UI-AFF-7), with one message naming the element.

### UI-AFF-15 — An unclassifiable path under a UI root forces a full run, with the reason
- **kind:** req
- **depends:** UI-AFF-8, UI-AFF-26, UI-AFF-28, UI-AFF-29, UI-AFF-30, UI-LNK-1, UI-ENT-1

The UI roots are every component directory (from `.claude/ui-linkage.json`, UI-LNK-1), the folder of every entity (UI-ENT-1) and every `roots` entry. A changed path under a root that no rule above classifies yields `full run`. What stays unclassified is a path that is not a `.ts`, `.tsx`, `.js` or `.jsx` file (an asset, a template file that is not a component's own, a stray file) and a deleted path (UI-AFF-30). A story or another source module under a root is classified when an import walk reaches a component (UI-AFF-28, UI-AFF-29), and only otherwise yields `full run`.
The reason names the path and says it could not be classified: the script prefers a needless full run to a missed component.

### UI-AFF-16 — Every full run prints one reason per path that caused it
- **kind:** req
- **depends:** UI-AFF-12, UI-AFF-13, UI-AFF-15, UI-AFF-19, UI-AFF-22, UI-AFF-28, UI-AFF-29

A reason is the string `<path or flag>: <why>` where `<why>` names the cause: `configuration (<file>)` (also for a tsconfig file), `global base (<entry>)`, `token (<entry>)`, `unclassified under UI root (<root>)` (a deleted path and a path that is not a script file), `story imports no component (<root>)` (UI-AFF-28), `no component imports it (<root>)` (a source module that no component reaches, UI-AFF-29); for `--full` the whole string is `--full: requested`. The reasons are sorted in byte order, one per causing path, and are printed in the text and in the JSON output.
Paths that did not force the full run are not listed, even when they selected components.

### UI-AFF-17 — A path outside every UI root, a test file or an ignored path is not UI-relevant
- **kind:** req
- **depends:** UI-AFF-8, UI-AFF-9, UI-LNK-4

A changed path that matches no rule above and lies under no UI root is not UI-relevant. So is a file named `*.spec.*` or `*.test.*` under a root (the scan skips them, UI-LNK-4), and any path matching an `ignore` entry that is not a configuration or tsconfig file and that no `globalBase` or `tokens` entry matches.
If every changed path is not UI-relevant, the verdict is `none`; so it is for an empty list of changed paths.

### UI-AFF-18 — `--full` yields a full run without reading the changed paths
- **kind:** req

With `--full` (the release checkpoint) the verdict is `full run` with the single reason `--full: requested`. No git command runs, `--target` is not needed and a given one is ignored.
The map is not built either, so the flag works on a tree whose spec is malformed.

### UI-AFF-19 — A change to a configuration file forces a full run, and no `ignore` entry can hide it
- **kind:** req
- **depends:** UI-AFF-8, UI-LNK-1

The configuration files are `.claude/ui-linkage.json` (UI-LNK-1) and `.claude/ui-affected.json` (UI-AFF-8), taken relative to `--root`. A changed path equal to either yields `full run` with the reason `<path>: configuration (<file>)`, where `<file>` is that path.
The rule is applied before the `ignore`, `globalBase` and `tokens` rules, so no entry of the project's own config turns it into another outcome. A configuration change moves the UI roots and the global base, so what was screenshotted before can no longer be told from the diff.

### UI-AFF-20 — With a `--root` below the repository root, paths are taken relative to it and changes outside it are dropped
- **kind:** req
- **depends:** UI-AFF-2

The script passes `--relative` to the diff, so when `--root` is a subdirectory of the git work tree a path is listed relative to `--root` and a change outside `--root` is not listed. Such a change lies under none of the UI roots, which are all below `--root`.
When `--root` is the repository root the list is unchanged.

### UI-AFF-21 — A reason names the first matching config entry in byte order
- **kind:** req
- **depends:** UI-AFF-9

When several entries of one config key match a changed path, the `<entry>` named in the reason is the first of the matching entries in byte order. The same entry is named on every run for the same config, whatever order the entries are written in.

### UI-AFF-23 — A changed generated style copy is judged as its source stylesheet
- **kind:** req
- **depends:** UI-AFF-10, UI-AFF-12, UI-AFF-14, UI-AFF-17, UI-WEB-55

A changed path whose name ends in `.inline.css` (the generated copy of UI-WEB-55) is replaced, before the rules of UI-AFF-10 apply, by the same path with `.inline.css` replaced by `.css`. Every rule, `globalBase` (UI-AFF-12), `tokens`, `ignore` (UI-AFF-17) and an element's `styles` pointer (UI-AFF-14) included, therefore sees the original, and a regenerated copy triggers the same run its source does.
A config entry is written against the original; an entry that matches only the copy path has no effect. A changed icon file is not a stylesheet and gets no special treatment: its regenerated copy is in the same change.

### UI-AFF-22 — A change to a tsconfig file that the linkage reads forces a full run
- **kind:** req
- **depends:** UI-LNK-18, UI-LNK-19

The tsconfig files are the one named by UI-LNK-18 (the `tsconfig` key, default `tsconfig.json`), whether or not it exists, and every file that its relative `extends` chain reaches (UI-LNK-19), taken relative to `--root`. A changed path equal to one of them yields `full run` with the reason `<path>: configuration (<file>)`, where `<file>` is that path.
The rule is applied in the same step as the configuration files, so no `ignore` entry hides it. A change of `baseUrl`, `paths` or `extends` changes which imports are edges, so the map the selection relies on can differ from the one it was built from.

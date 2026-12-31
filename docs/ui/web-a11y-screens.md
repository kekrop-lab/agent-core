### UI-WA-90 — A listed screen with no `setup`, no steps and no `entities` is linked to the screen entities whose passport routes its paths match, one each
- **kind:** req
- **depends:** UI-ENT-3, UI-STP-6, UI-WA-17, UI-WA-27, UI-WA-28, UI-WA-40, UI-WA-91, UI-WA-92, UI-WA-93

The link says which screens of the application (UI-ENT-3, level `screen`) an entry of `screens` (UI-WA-17) shows; only a linked entry can be left out of a run (UI-WA-93). Without `entities` (UI-WA-92), an entry is linked when all of the following hold:
* neither the entry nor any of its `states` (UI-WA-27) has steps, and it has no `setup` (UI-WA-28), since either can leave the first path;
* each effective path of the entry, as UI-WA-40 says, matches the passport `route` (UI-STP-6) of exactly one screen entity, as UI-WA-91 says.

The entry is linked to all the entities so matched. Every other entry is unlinked, also when only one of its states or paths fails.

### UI-WA-91 — A passport route matches an entry path segment by segment, and a route or path that is not read that way links nothing
- **kind:** req
- **depends:** UI-STP-6, UI-WA-40, UI-WA-90

Path and route are compared as UI-WA-40 compares them: query removed, trailing `/` dropped, `:name` for one non-empty segment, case-sensitive. The route's leading `/` is optional. The fragment is removed from the path, but a path whose fragment starts with `/` or `!` routes by it and matches nothing. No base path or locale prefix is added or removed.
A route with any other construct (an optional segment, a wildcard, brackets, braces, parentheses, text joined to a `:name`) matches no path. It may still be what shows one: a path that begins with the segments before the first such construct is ambiguous, and so matches more than one entity; with no segment before it, that is every path. A route that is only `*` or `**` is the fallback for what no other route takes and makes nothing ambiguous. A screen passport whose `route` cannot be read makes every path ambiguous.
How a router ranks two matching routes is not judged.

### UI-WA-92 — The optional key `entities` of a web screen entry names every screen entity the entry shows, and replaces the route match
- **kind:** req
- **depends:** UI-AFF-37, UI-WA-17, UI-WA-28, UI-WA-90, UI-WA-93, UI-RNA-15

`entities` is a non-empty array of distinct non-empty strings, each the folder of a screen entity as the `screen` line of `select` writes it (UI-AFF-37). Any other value is a usage error: exit 2 with one message naming the key.
It links the entry to exactly those entities, also with steps, `setup` (UI-WA-28) or paths that match no route, and no route is matched for it. It is the project's promise that they are all the screens the entry shows, in every state, before and after its steps: the gate does not check it, and a change to a screen left out of the list does not select the entry. An entry with a value that is no screen entity is unlinked (UI-WA-90), so always selected (UI-WA-93).
The key belongs to the web gate: in the React Native config (UI-RNA-15) it stays an unknown key.

### UI-WA-93 — A merge request run of the web gate selects every unlinked entry, and a linked entry only when `select` names one of its screens
- **kind:** req
- **depends:** UI-AFF-37, UI-WA-90, UI-WA-92, UI-WA-94, UI-WEB-31, UI-WEB-286, UI-WEB-287, UI-WEB-617, UI-STP-6, UI-WA-95

On a merge request pipeline `ui-web-a11y` selects, of the listed screens, every unlinked entry and every linked entry (UI-WA-90, UI-WA-92) with at least one of its entities on a `screen` line of the run's `select` (UI-WEB-31, UI-WEB-286, UI-WEB-617). A changed layout reaches an entry through the screens that name it. The job takes the selection as `select` gives it and judges the source tree no second time. `scan --screen-ids` takes them (UI-WA-95).
A push to the default branch and the release job select every listed screen, as does a `full run` verdict (UI-WEB-287) and each case of UI-WA-94.
It also selects every listed screen when a layout the run selects (UI-WEB-286, UI-WEB-617) is named by the `layout` of no screen passport (UI-STP-6), since the screens it shows are not known.
The selection sees a use of an element only from a screen or a layout: a change to an element's passport or style alone leaves out an entry whose page shows it only through a file outside both.

### UI-WA-94 — Every listed screen is selected when a merge request changes a file the selection does not account for
- **kind:** req
- **depends:** UI-AFF-3, UI-AFF-8, UI-AFF-10, UI-AFF-12, UI-AFF-13, UI-AFF-17, UI-STR-9, UI-WA-93, UI-WEB-36, UI-WEB-699

The selection says nothing about a file outside every UI root, which may still change the application: the lockfile, a `package.json`, the CI config with the start settings, the web config, a server or build file, a public asset, a `setup` script. So a merge request run selects every listed screen as soon as one changed path (UI-AFF-3) is none of these:
* a path under a UI root (UI-AFF-10);
* a `*.spec.*` or `*.test.*` file, or a path under an `ignore` entry (UI-AFF-17);
* a Markdown file (`.md`), or the fact lock of the docs layer;
* a file of a `.storybook` or `.rnstorybook` directory;
* a file of the design directory (UI-STR-9), whose style layer, tokens and global base give a full run (UI-AFF-12, UI-AFF-13, UI-WEB-36);
* a layer config file whose change is that of UI-WEB-699.

A project whose other files cannot change the application lists them under `ignore`; application code outside the UI roots is accounted for once its folder is under `roots` (UI-AFF-8).

### UI-WA-95 — `scan` takes the screens of a run with `--screen-ids`, and route coverage counts every listed screen all the same
- **kind:** req
- **depends:** UI-WA-8, UI-WA-40, UI-WA-41, UI-WA-93

`--screen-ids <file>` is an input list of the web `scan`, as `--elements` is for the elements: the ids of the listed screens the run selects, given by the job. Without it every listed screen is selected. With `--release` it is a usage error, exit 2 (UI-WA-8), and so are an id that `screens` does not list and the option on another command. With it, `scan` says on standard error how many listed screens it was not given. The React Native `scan` has no such option.
With route coverage on, `ROUTE-NOT-COVERED` and `SCREEN-NO-ROUTE` (UI-WA-41) are judged over the paths (UI-WA-40) of all the entries of `screens`, those a run leaves out (UI-WA-93) included. Leaving an entry out therefore adds and removes no route finding.

### UI-WA-96 — The job log says how many listed screens a run selects and names those left out and those it cannot link
- **kind:** req
- **depends:** UI-WA-90, UI-WA-91, UI-WA-92, UI-WA-93, UI-WA-94, UI-WA-107

With screens listed, the job log of every run of `ui-web-a11y` and `ui-web-a11y-release` holds the line `ui-web-a11y: screens: <s> of <n> selected, <m> left out` and one line `ui-web-a11y: screen <id> left out` per entry left out (UI-WA-93).
On a merge request run each unlinked entry (UI-WA-90) is named once, `ui-web-a11y: screen <id> always selected: <reason>`; the reason says that it has steps or `setup`, or names the path that matches no screen or more than one (UI-WA-91), or the value of `entities` that is no screen (UI-WA-92).
When UI-WA-94, or the layout rule of UI-WA-93, applies, one line `ui-web-a11y: every listed screen selected: <reason>` names the first such path or layout in byte order.
How many of the selected screens were scanned and how many taken from the store is in the lines of UI-WA-107.

### UI-BRD-90 — The option `--changes <ref>` makes the build write a changes page, and that page is the `index.html` of the build
- **kind:** req
- **depends:** UI-AFF-1, UI-AFF-6, UI-AFF-7, UI-BRD-1, UI-BRD-3, UI-BRD-5, UI-BRD-42, UI-BRD-91, UI-BRD-92, UI-BRD-94

`ui-board.cjs build --changes <ref>` takes the selection of UI-BRD-91 against the target ref `<ref>` and writes the changes page `changes.html` in the output root, made by the page shell of UI-BRD-5. The `index.html` of that build is the same page, so the link that GitLab lists on the merge request (the exposed output directory opens `index.html`) opens on the changes page, with the tree of the page shell at its left. A build with no `--changes` writes no `changes.html` and an `index.html` as UI-BRD-5 says.
The first lines of the page are the cause line of UI-BRD-94, then, when the build has the delta page (UI-BRD-42), the link to it, then the entities of UI-BRD-91, each as UI-BRD-92 says. When `ui-affected.cjs` fails for the ref (UI-AFF-7: a ref git cannot resolve, a `--root` that is no git work tree), the build exits 2 with one message on standard error and writes nothing, as UI-BRD-3 says for a usage error; it never writes an empty changes page for a ref it could not read.

### UI-BRD-91 — The changes page lists the entities the merge request changes and every screen and layout that uses one of them, transitively
- **kind:** req
- **depends:** UI-AFF-1, UI-AFF-2, UI-AFF-4, UI-AFF-6, UI-AFF-11, UI-BRD-8, UI-BRD-90, UI-BRD-92, UI-ENT-3, UI-AFF-37

The selection is the verdict of `ui-affected.cjs --json --target <ref>` (UI-AFF-1, UI-AFF-6), the same affected selection the screenshot job uses, so the board and the screenshot comparison name the same components. An entity is changed when its component is among the verdict's `components`; the composers of a changed component are already in that list (UI-AFF-11). The page also lists, as changed, a screen or a layout that has a path of UI-AFF-2 in its own entity folder. So is each of the verdict's `screens` (UI-AFF-37).
To these the page adds every screen and every layout that reaches a listed entity through "used in" (UI-BRD-8), by any chain of uses, a screen reaching its layout and a layout its screens as UI-BRD-8 says. Each entity is listed once, in byte order of its path (UI-ENT-3), with its level and a link to its entity page, and carries the before and after panels of UI-BRD-92.
An entity of the selection that the build has no page for (a removed entity) is not listed.

### UI-BRD-92 — Each listed entity shows every state as a before frame and an after frame side by side, live and whole
- **kind:** req
- **depends:** UI-BRD-10, UI-BRD-13, UI-BRD-27, UI-BRD-28, UI-BRD-90, UI-BRD-91, UI-BRD-93, UI-BRD-99, UI-BRD-101, UI-PAL-38

For every state of a listed entity that has a visual (UI-PAL-38) the page shows two frames next to each other, labelled `Before` and `After`. The after frame is the preview the entity page gives that state (UI-BRD-10), from the Storybook the board copied below `storybook/` (UI-BRD-27); a screen state is shown whole inside its layout as UI-BRD-13 and UI-BRD-28 say, and is never cropped to a region. The before frame is an iframe onto the story page of the same story id in the Storybook given by `--before-storybook <dir>`, which the build copies below `storybook-before/` as UI-BRD-27 copies its own. Both sides are live pages, never images, and the board draws and rewrites nothing. A frame of the page loads when it is first shown (UI-BRD-99), the two of one state together (UI-BRD-101), not when the page opens.
A state whose story id is absent from the `index.json` of the before build has the line of UI-BRD-93 in place of the before frame.

### UI-BRD-96 — On the changes page the width switch of an entity sets the width of its before and after frames at once
- **kind:** req
- **depends:** UI-BRD-78, UI-BRD-79, UI-BRD-80, UI-BRD-92, UI-BRD-93, UI-BRD-100

The panel of every listed entity carries the width switch of UI-BRD-78 for the platform of the entity, with the widths and the opening width of UI-BRD-79. A chosen width sets the width of the before frame and of the after frame of every state of that entity together, unscaled and in place (UI-BRD-80), a frame already loaded not reloaded (UI-BRD-100); a state showing the line of UI-BRD-93 keeps that line, and its after frame still takes the width.

### UI-BRD-93 — A missing before is one visible line naming the reason, and fails neither the page nor the build
- **kind:** req
- **depends:** UI-BRD-57, UI-BRD-90, UI-BRD-92, UI-WEB-128, UI-WEB-129

Where a before frame cannot be shown, the page shows in its place the one line `Before: not available (<reason>)` and the after frame stays. With `--before-missing <reason>` (a build that does not exist: no default-branch pipeline, an expired artifact, the marker of UI-WEB-129 whose first line is the reason, a failed download) the line carries that text for every state of every entity.
An entity or a state whose story id is not in the before build, as when it is new in the merge request, gets `Before: not available (not in the default-branch Storybook)`.

### UI-BRD-97 — The before options are exclusive, a build with neither has a default reason, and a bad before directory is exit 2
- **kind:** req
- **depends:** UI-BRD-27, UI-BRD-90, UI-BRD-93

A build with `--changes` given neither `--before-storybook` nor `--before-missing` is built as if given `--before-missing` with the reason `no default-branch Storybook was given`. Both options at once, or a `--before-storybook` that is no directory or holds no readable `index.json`, is exit 2 with one message on standard error, as UI-BRD-27 says for `--storybook`. A missing before is never that failure, because the job turns it into `--before-missing`.
With `--before-storybook` the option `--before-commit <sha>` names the commit of the before build, and the page shows the one visible line `Before: default branch at <short sha>`, the first 8 characters of the sha, once at the top of the entity list. A `--before-storybook` without `--before-commit` shows `Before: default branch (commit not given)`.
Without `--changes` none of these options has an effect, and `--before-commit` with `--before-missing` is exit 2.

### UI-BRD-94 — A merge request that changes nothing visible gets a page saying so, and a full run lists every screen and layout with the reason
- **kind:** req
- **depends:** UI-AFF-4, UI-AFF-6, UI-AFF-13, UI-AFF-16, UI-AFF-19, UI-BRD-90, UI-BRD-91, UI-BRD-92

When the verdict is `none` (UI-AFF-4) and no screen or layout has a changed path of its own, the page's cause line is `Nothing visible changed.` and no entity is listed; the build still exits 0 and writes the page.
When the verdict is `full` (UI-AFF-6), the cause line is `Full run: every screen and layout is listed.` followed by one line per reason of the verdict (UI-AFF-16, for instance a token path, UI-AFF-13, or a configuration file, UI-AFF-19), and the page lists every screen and every layout of the build, each as UI-BRD-92 says, and no element on its own. For a verdict with components the cause line is `Changed by this merge request: <n> entities.`, with `<n>` the number of entities listed.

### UI-BRD-95 — On a merge request pipeline `ui-web-board` builds with `--changes` and takes the before Storybook from the default branch's screenshot job, and the default-branch and release board jobs build with neither
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-30, UI-BRD-5, UI-BRD-50, UI-BRD-72, UI-BRD-90, UI-BRD-98

On a merge request pipeline the job passes `--changes` with the merge request's target branch, and the before side found as UI-BRD-98 says.
The default-branch job (UI-BRD-50), the release job (UI-BRD-72) and the React Native board jobs pass neither `--changes` nor a before option, so their boards have no changes page and an `index.html` as UI-BRD-5 says. The merge request job's other steps are unchanged (UI-BRD-30).

### UI-BRD-98 — The before build is the newest default-branch screenshot Storybook found within 20 pipelines, may be older than the target tip, and the page names its commit
- **kind:** req
- **depends:** UI-BRD-93, UI-BRD-95, UI-BRD-97, UI-WEB-128, UI-WEB-129

On a merge request pipeline `ui-web-board` takes as `--before-storybook` the `storybook-static` of `ui-web-screenshots` (UI-WEB-128) from the newest default-branch pipeline whose artifacts hold a Storybook build, and passes that pipeline's commit as `--before-commit`. It walks back over the default-branch pipelines from the newest, skipping one whose artifacts hold the marker of UI-WEB-129 or no build, and stops after 20 pipelines, a constant of the layer and no config key.
The build found may be older than the tip of the target branch, since most default-branch screenshot jobs build no Storybook; "before" is the default branch as of that commit, and the page says so with the line of UI-BRD-97. Only when none of the 20 holds a build, an artifact has expired or a download fails, the job passes `--before-missing` with that reason (UI-BRD-93) and goes on, so the job does not fail for it.

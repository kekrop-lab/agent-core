### UI-WEB-150 — `ui-web-embed.cjs refresh` rewrites the embedded copies of other elements in the samples, each from the story of that element
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-STP-9, UI-WEB-18, UI-WEB-123, UI-WEB-151, UI-WEB-152, UI-WEB-160

`node .claude/stack/ui-web/tooling/ui-web-embed.cjs refresh [--only <ID>[:<state>]]... [--storybook <dir>] [--adopt-state]` rewrites in place the sample files that the `sample` pointers (UI-PAL-9) of the resolved states of every element, screen and layout name (UI-PAL-6, UI-STP-9). It changes in them only the embedded copies of other elements (UI-WEB-152), each taken from the story of that element for the state the copy names (UI-WEB-151).
`--only` may be repeated: `<ID>` selects the copies of that element in any state, `<ID>:<state>` the copies in that state; with none given every copy is selected. A copy that is not selected is neither rewritten nor reported.
`--storybook` is the built Storybook, default `storybook-static`; the command never builds one. It finds a story by the parameters `ds` and `state` as the page of the story shows them (UI-WEB-123, UI-WEB-18). `--adopt-state` is UI-WEB-160.

### UI-WEB-151 — A copy of element X in state S is taken from the story of X for S, never from the story of the element the sample belongs to
- **kind:** req
- **depends:** UI-BRD-25, UI-WEB-18, UI-WEB-25, UI-WEB-27, UI-WEB-29, UI-WEB-152

The replacement of a copy is the first element tagged with X in the page of the story with `ds` X and `state` S (UI-WEB-27, UI-WEB-18), the version of the tag not taking part in the choice of the story. The command opens no story of the element a sample belongs to, so that element and the layout of the sample stay as the Designer wrote them, and a screen or a layout, which may have no story of its own (UI-BRD-25), is covered like any other sample.
A sample cut from the story of its own element would make the comparison of UI-WEB-29 compare the code with itself, and a wrong embedded element would pass. The story of X is itself held against the baseline of X, and the baselines still come only from the Designer's samples (UI-WEB-25), so the check stays as strong as without the command.

### UI-WEB-152 — A sample names the state of an embedded copy with `data-ds-state` on the element that carries `data-ds`
- **kind:** req
- **depends:** UI-MCK-5, UI-MCK-6, UI-PAL-6, UI-WEB-27

The own element of a sample is the first element tagged with the ID of the entity whose state the sample shows (UI-WEB-27); a screen or a layout has none. An embedded copy is an element tagged with `data-ds` (UI-MCK-5) that is not the own element, has no ancestor that is itself a copy, and is not tagged with the ID of the entity the sample shows; whatever lies inside a copy belongs to it.
The state of a copy is the value of its attribute `data-ds-state` on the same element as `data-ds`, as `data-ds-change` is (UI-MCK-6), with the whitespace around it ignored: a state name of the element (UI-PAL-6). A copy with no `data-ds-state`, or an empty one, has no determinable state, and the command never guesses one.

### UI-WEB-153 — The findings of `refresh` leave the copy they name untouched and are printed sorted, one per line
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-65, UI-WEB-80, UI-WEB-152, UI-WEB-156, UI-WEB-159

Each finding names the sample file, the line of the copy and the element: `EMBED-NO-STATE <file>:<line> <ID>` (no determinable state, UI-WEB-152), `EMBED-MISSING-STORY <file>:<line> <ID> <state>` (no story has that `ds` and `state`), `EMBED-AMBIGUOUS-STORY <file>:<line> <ID> <state>` (more than one has them), `EMBED-NO-ROOT <file>:<line> <ID> <state>` (the story page has no element tagged with the ID after the wait of UI-WEB-65), `EMBED-CLEAN-FAILED <file>:<line> <ID> <state>` (the cleanup of UI-WEB-156 failed for the copy) and `EMBED-UNPARSABLE <file>` (a sample that cannot be parsed, as in UI-WEB-80; the whole file is left as it is).
The lines are sorted by text in byte order, as the findings of UI-WEB-30 are. The other copies of the file are still refreshed. With no finding the output ends with `ui-web-embed: OK (<R> refreshed, <U> unchanged)`, after the `EMBED-EXTENSION` lines of UI-WEB-159, which are no findings.

### UI-WEB-154 — `refresh` exits 0 with no finding, 1 with a finding and 2 on a usage or config error, and writes nothing into a baseline folder
- **kind:** req
- **depends:** UI-SCB-2, UI-WEB-3, UI-WEB-26, UI-WEB-153, UI-WEB-156

Exit 1 is also the result when the browser cannot start, when a story page fails to render, and when the built Storybook has no readable `index.json`, each with one message line. Exit 2 is a usage error or a bad config: an unknown option, an `--only` that names an element the palette does not have or a state the element does not declare, an unreadable `.claude/ui-web.json` (UI-WEB-3), and a cleanup module that cannot be used (UI-WEB-156). Exit 2 is decided before any file is written.
The command writes only sample files and has no option that writes a baseline (UI-WEB-26). A sample pointer inside the `design/baselines` folder of an entity is exit 2 with one message naming it, and nothing is written there (UI-SCB-2).

### UI-WEB-155 — `refresh` changes the bytes of the copies it replaces and no other byte, and a second run on the same Storybook changes nothing
- **kind:** req
- **depends:** UI-MCK-5, UI-WEB-152, UI-WEB-153, UI-WEB-159

A replaced copy comes whole from the story, its `data-ds` tag (UI-MCK-5) included, so it carries the current version of the element, and it keeps only the `data-ds-state` the sample had. A copy that is an extension is never replaced (UI-WEB-159). All bytes of the file outside the replaced copies, the markup of the own element and the layout of the sample included, stay as they were, and a file with nothing to change is not written.
A file is written whole or not at all. The replacement is a pure function of the story markup and the cleanup, so a second run on the same Storybook rewrites no copy (`<R>` is 0 in the output of UI-WEB-153).

### UI-WEB-156 — The generic command names no framework: the serialized copy goes through the cleanup module that the config key `embedCleanup` names
- **kind:** req
- **depends:** UI-WEB-3, UI-WEB-153, UI-WEB-154, UI-WEB-158, UI-ANG-77

`embedCleanup` of `.claude/ui-web.json` (UI-WEB-3) is the repo-root-relative path of a CommonJS module, absent by default. `refresh` serializes the element it takes from the story page as the browser does, with the live state of its form controls written as attributes (UI-WEB-158), and, when the key is set, applies to that text the function `cleanEmbeddedMarkup` exported by the module. With no key the serialization is used as it is.
Framework comments, framework and story-helper attributes, wrappers and the like are removed by the module the framework layer ships (UI-ANG-77), never by `stack/ui-web`. A key whose module cannot be loaded or has no such function is exit 2 (UI-WEB-154); a failure of the function for one copy is `EMBED-CLEAN-FAILED` (UI-WEB-153).

### UI-WEB-158 — Before the cleanup, the serialization of a story element writes the live state of its form controls as attributes
- **kind:** req
- **depends:** UI-WEB-156

A static sample has no live state, so a control that is filled in in the story would look empty in it. On a copy of the element, never on the live page, the command writes: for an `input` other than a `file` input, the attribute `value` from its current value (set when the value is not empty or the attribute already exists); for a checkbox and a radio button, the attribute `checked` present exactly when it is checked; for a `textarea`, its current value as its text content; for an `option`, the attribute `selected` present exactly when it is selected.
This is the same for every framework, so it is a step of `stack/ui-web` and runs before the cleanup module of UI-WEB-156 sees the markup.

### UI-WEB-159 — A copy with a non-empty `data-ds-change` is an extension, is never replaced and is reported on a non-failing line
- **kind:** req
- **depends:** UI-MCK-6, UI-WEB-152, UI-WEB-153

A copy whose `data-ds-change` has at least one change (UI-MCK-6) is the Designer's intended difference from the palette element, and overwriting it from the story would erase it. `refresh` leaves it as it is, with or without a `data-ds-state`, and prints `EMBED-EXTENSION <file>:<line> <ID>` for it.
The line is not a finding of UI-WEB-153: it does not turn the exit code to 1, it is sorted with the other lines in byte order, and the copy counts as unchanged.

### UI-WEB-160 — `refresh --adopt-state` writes `data-ds-state` on a copy that has none only when exactly one state story of the element matches its markup exactly
- **kind:** req
- **depends:** UI-WEB-151, UI-WEB-152, UI-WEB-153, UI-WEB-155, UI-WEB-156, UI-WEB-159

For each selected copy with no determinable state that is not an extension (UI-WEB-159), the option cleans the markup of the copy as written (UI-WEB-156) and compares it with the cleaned markup of the story of each state of that element, the value of the `data-ds` attribute left out of the comparison. When exactly one story is byte-equal, the command writes the attribute `data-ds-state` with that state on the copy; with none or more than one the copy stays `EMBED-NO-STATE` (UI-WEB-153), and a nearest match is never taken.
A run with the option writes only `data-ds-state` attributes and replaces no copy, by the whole-file write rule of UI-WEB-155; its output is `ui-web-embed: OK (<A> adopted, <U> unchanged)` when there is no finding. A later run without the option refreshes the copies.

### UI-WEB-157 — The command is of the web layer, and the samples of the React Native layer are out of its reach
- **kind:** info
- **depends:** UI-RN-16, UI-WEB-150

`refresh` works on HTML samples that a browser renders, and on the stories of a built Storybook. A React Native sample is a hand-written `*.sample.tsx` file (UI-RN-16), not markup, and no command of the layers refreshes the embedded elements of it.

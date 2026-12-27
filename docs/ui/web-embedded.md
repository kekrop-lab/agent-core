### UI-WEB-150 — `ui-web-embed.cjs refresh` rewrites the instances of other elements in the samples, each from the sample of that element
- **kind:** req
- **depends:** UI-PAL-6, UI-PAL-9, UI-STP-9, UI-WEB-152, UI-WEB-173, UI-WEB-177, UI-WEB-184, UI-WEB-227

`node .claude/stack/ui-web/tooling/ui-web-embed.cjs refresh [--only <ID>[:<state>]]...` rewrites in place the sample files that the `sample` pointers (UI-PAL-9) of the resolved states of every element, screen and layout name (UI-PAL-6, UI-STP-9). It changes in them only the instances of other elements (UI-WEB-152), each rebuilt from the sample of that element for the state the instance names, with the overrides, fills, parent classes and owned attributes the instance records (UI-WEB-173, UI-WEB-177).
`--only` may be repeated: `<ID>` selects the instances of that element in any state, `<ID>:<state>` the instances that name that state (UI-WEB-227); with none given every instance is selected. An instance that is not selected is neither rewritten nor reported; an instance inside the fill of a selected one, inside an unmarked copy or inside an extension is selected on its own. The command needs neither Storybook nor a browser (UI-WEB-184).

### UI-WEB-152 — A sample marks an instance of another element with `data-ds` and `data-ds-state` on the same element
- **kind:** req
- **depends:** UI-MCK-5, UI-MCK-6, UI-PAL-6, UI-WEB-27, UI-WEB-159, UI-WEB-175, UI-WEB-177, UI-WEB-180, UI-WEB-218

The own element of a sample is the first element tagged with the ID of the entity whose state the sample shows (UI-WEB-27); a screen or a layout has none. An instance is an element tagged with `data-ds` (UI-MCK-5) that is not the own element and has no instance as an ancestor, except through a slot fill (UI-WEB-175), an unmarked copy or an extension (UI-WEB-159); a second element tagged with the ID of the entity the sample shows counts (UI-WEB-180). Whatever lies in an instance outside its fills belongs to its expansion (UI-WEB-177).
The states of an instance are the names in the value of `data-ds-state` on the same element as `data-ds`, as `data-ds-change` is (UI-MCK-6), with the whitespace around it ignored: one name or several (UI-WEB-218), each a state name of the element (UI-PAL-6). An instance with no `data-ds-state`, or one with no name in it, has no determinable state, and the command never guesses one.

### UI-WEB-153 — The findings of `refresh` leave the instance they name untouched and are printed sorted, one per line
- **kind:** req
- **depends:** UI-WEB-30, UI-WEB-65, UI-WEB-80, UI-WEB-152, UI-WEB-159, UI-WEB-181, UI-WEB-182, UI-WEB-187, UI-WEB-218, UI-WEB-222, UI-WEB-224, UI-WEB-226, UI-WEB-263, UI-WEB-660

A finding is `EMBED-NO-STATE <file>:<line> <ID>` (no determinable state, UI-WEB-152) or one of those of UI-WEB-181, UI-WEB-182, UI-WEB-187, UI-WEB-218, UI-WEB-222, UI-WEB-224 and UI-WEB-660, each naming the file, the line of the start tag of the instance and the element; its `<state>` is as UI-WEB-226 says. An instance with a finding is left as it is with everything inside it, so the instances in its fills are not judged either; an unmarked copy (`EMBED-NO-STATE`) is left as it is, but the marked instances inside it are judged on their own, and so are those inside an extension (UI-WEB-159). The other instances of the file are still rewritten.
The lines are sorted by text in byte order, as the findings of UI-WEB-30 are, a trailing `<reason>` of UI-WEB-263 included. With no finding the output ends with `ui-web-embed: OK (<R> refreshed, <U> unchanged)`, after the `EMBED-EXTENSION` lines of UI-WEB-159, which are no findings.
### UI-WEB-154 — `refresh` exits 0 with no finding, 1 with a finding and 2 on a usage or config error, and writes nothing into a baseline folder
- **kind:** req
- **depends:** UI-SCB-2, UI-WEB-3, UI-WEB-26, UI-WEB-153, UI-WEB-184

Exit 1 is the result of any finding of UI-WEB-153, a sample that cannot be parsed included, each with its line. Exit 2 is a usage error or a bad config: an unknown option (`--storybook` and `--adopt-state` included, UI-WEB-184), an `--only` that names an element the palette does not have or a state the element does not declare, and an unreadable `.claude/ui-web.json` (UI-WEB-3). Exit 2 is decided before any file is written.
The command writes only sample files and has no option that writes a baseline (UI-WEB-26). A sample pointer inside the `design/baselines` folder of an entity is exit 2 with one message naming it, and nothing is written there (UI-SCB-2).

### UI-WEB-613 — An unexpected exception of `ui-web-embed.cjs` exits 3 with one line that names the file and element being processed
- **kind:** req
- **depends:** UI-WEB-154, UI-WEB-162, UI-WEB-192, UI-WEB-208

An exception of `refresh`, `check` or `convert` that no documented finding or error covers ends the run with exit status 3, apart from 1 (a finding) and 2 (a usage or config error): such a run has none of the outcomes of UI-WEB-154, UI-WEB-162 and UI-WEB-208. Standard error starts with one line that begins `ui-web-embed: ` and names the sample file and the element, with its state where one is known, that the run was working on, and the message of the exception, its line breaks collapsed; where the run was working on no sample, the line names none. The stack may follow. Standard output holds no `ui-web-embed: OK` line and no summary line of `convert` (UI-WEB-192), so the run reads neither as OK nor as free of findings.

### UI-WEB-155 — `refresh` changes the bytes of the instances it rewrites and no other byte, and a second run changes nothing
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-153, UI-WEB-159, UI-WEB-177

A rewritten instance is replaced whole by its expansion (UI-WEB-177), so it carries the current content of its element with the overrides, fills, parent classes and owned attributes it recorded. An instance that is an extension is never replaced (UI-WEB-159). All bytes of the file outside the rewritten instances, the markup of the own element and the layout of the sample included, stay as they were, and a file with nothing to change is not written.
A file is written whole or not at all. The expansion is a pure function of the samples, so a second run rewrites no instance (`<R>` is 0 in the output of UI-WEB-153).

### UI-WEB-157 — The command is of the web layer, and the samples of the React Native layer are out of its reach
- **kind:** info
- **depends:** UI-RN-16, UI-WEB-150

`refresh` works on HTML samples, which a browser opens from `file://`. A React Native sample is a hand-written `*.sample.tsx` file (UI-RN-16), not markup, and no command of the layers rewrites the embedded elements of it.

### UI-WEB-159 — An instance with a non-empty `data-ds-change` is an extension, is never replaced and is reported on a non-failing line
- **kind:** req
- **depends:** UI-MCK-6, UI-WEB-152, UI-WEB-153

An instance whose `data-ds-change` has at least one change (UI-MCK-6) is the Designer's intended difference from the palette element, and overwriting it from the sample of the element would erase it. `refresh` never replaces it, with or without a `data-ds-state`, and prints `EMBED-EXTENSION <file>:<line> <ID>` for it; the markup of the extension is left as written, and the marked instances nested in it are judged and rewritten as those nested in an unmarked copy are (UI-WEB-152, UI-WEB-153).
The line is not a finding of UI-WEB-153: it does not turn the exit code to 1, it is sorted with the other lines in byte order, and the instance counts as unchanged.

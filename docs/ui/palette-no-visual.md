### UI-PAL-34 — A state of a base element or a block that carries `noVisual: true` renders nothing and names no sample
- **kind:** req
- **depends:** UI-PAL-5, UI-PAL-6, UI-PAL-35, UI-PAL-36, UI-PAL-37

An entry of the `states` of a palette spec may carry the key `noVisual` with the boolean value `true`, for example `{"name": "hidden", "noVisual": true}`. It says that the element renders nothing in that state (a hidden banner, an empty toast). The state is a declared state of the element like any other, has no `sample` key, and needs no sample, story or baseline.
Only the key says so: nothing is inferred from the name of a state, or from a sample that is absent. A state without the key names a sample as before (UI-PAL-6).
A screen passport and a layout passport define no such key and ignore it: each of their states names a sample.

### UI-PAL-35 — A `noVisual` that is not `true`, stands beside a `sample`, names the base state or marks every state makes the spec malformed
- **kind:** req
- **depends:** UI-PAL-14, UI-PAL-15, UI-PAL-34, UI-ENT-3, UI-ENT-4

The spec of a base element or a block is malformed (UI-ENT-4) when any one of these holds:
* the `noVisual` of a state entry has a value other than the boolean `true`, `false` included;
* a state entry has both `noVisual` and `sample`;
* the `base` of the spec, or the one it inherits (UI-PAL-14), names a resolved state that carries `noVisual`;
* every resolved state carries `noVisual`, since such an element has nothing to show.
The finding is that of any other malformed passport: it names the passport and a reason that names the key and, where one state is at fault, the state; the entity gets no resolved contract (UI-ENT-3).

### UI-PAL-36 — `noVisual` belongs to its state entry under `extends`, and unlike a dropped state it leaves the state declared
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-11, UI-PAL-22, UI-PAL-24, UI-PAL-34

A derived element inherits a state with its `noVisual`, so it needs no sample for it. Its own entry of the same name replaces the inherited one as a whole (UI-PAL-11): one with a `sample` gives the state a visual, and one with `noVisual` takes the visual from an inherited state.
`dropStates` (UI-PAL-22) removes an inherited state: the element does not have it, no reader lists it, a story naming it is `UNDECLARED-STATE`, and it needs `extends`. `noVisual` removes nothing: the element has the state and renders nothing in it, the readers list it, a story naming it is `NO-VISUAL-STORY`, and any palette element may use it. A state with `noVisual` can be dropped like any other.

### UI-PAL-37 — Every reader of the resolved contract lists a state with `noVisual`, and none reads, asks for or generates a sample of it
- **kind:** req
- **depends:** UI-PAL-12, UI-PAL-26, UI-PAL-34, UI-LNK-32, UI-AFF-14, UI-EST-32, UI-WEB-567, UI-WEB-568, UI-WA-67, UI-WEB-569, UI-PAL-38, UI-LNK-33, UI-LNK-34

The linkage map writes the state as the spec writes it (UI-LNK-32). The feature set of the estimate has its `state:` entry and reads no ARIA role for it (UI-EST-32). The structure check judges its name like that of any state. The React Native sample generator writes no story for it, and the class-ownership check reads no sample for it.
The screenshot checks, the accessibility checks, the instance tool and the board treat it as UI-WEB-567, UI-WEB-568, UI-WA-67, UI-WEB-569 and UI-PAL-38 say. The linkage check reports a file left for it (UI-LNK-33, UI-LNK-34).
A project whose specs have no `noVisual` gets from every reader what it got before.

### UI-PAL-38 — The board lists a state with `noVisual` with the line `no visual` and no frame
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-24, UI-BRD-86, UI-BRD-92, UI-PAL-34, UI-WEB-568

The switcher of an entity page has the button of the state, in the passport order (UI-BRD-7). Its place shows only the one line `no visual`: no frame, no sample view, no `mockup, no component yet` and no `sample missing`. The changes page shows the same line in place of the two frames of that state (UI-BRD-92).
The board looks up no story for the state, so the state alone starts no browser and needs no `--storybook`, and a story of the build that names it is not shown; the screenshot job reports that story (UI-WEB-568). A combination that names it is not listed (UI-BRD-86).

### UI-PAL-39 — The palette reference of the layer says when a state carries `noVisual`, and that it is no way to silence a finding
- **kind:** req
- **depends:** UI-PAL-34, UI-PAL-35, UI-PAL-36

`stack/ui/palette.md` tells that `noVisual: true` is written for a state in which the component renders nothing, and how the key differs from `dropStates` (UI-PAL-36). It tells that such a state has no sample, story or baseline, and names the findings for a file or a story left for it and what makes the key malformed (UI-PAL-35).
It tells that the key is never a way to silence a finding for a state that shows something, and that an element which is invisible yet keeps its space has a visual and keeps its sample.

### UI-LNK-33 — `ui-linkage.cjs check` reports a sample file of a state with `noVisual` as `NO-VISUAL-SAMPLE <file> <ID> <state>`
- **kind:** req
- **depends:** UI-LNK-2, UI-LNK-8, UI-PAL-11, UI-PAL-34, UI-STP-11

For each resolved state with `noVisual` of each base element and block, every file of the element's own `design/samples/` folder whose name up to its first `.` is the state name is one line `NO-VISUAL-SAMPLE <file> <ID> <state>`, `<file>` being its repo-relative path. A derived element that inherits such a state is judged on its own folder, and the element it extends on its own.
The line is a finding of UI-LNK-8, sorted with the others, fails `check` on every branch and is never a debt line. `map` ignores it.

### UI-LNK-34 — `ui-linkage.cjs check` reports a baseline of a state with `noVisual` as `NO-VISUAL-BASELINE <file> <ID> <state>`
- **kind:** req
- **depends:** UI-LNK-2, UI-LNK-8, UI-PAL-34, UI-LNK-33, UI-SCB-1

For each resolved state with `noVisual` of each base element and block, a file `design/baselines/<state>.png` in the folder of the entity (UI-SCB-1) is the line `NO-VISUAL-BASELINE <file> <ID> <state>`, `<file>` being its repo-relative path.
It is judged, sorted and failing as the line of UI-LNK-33, so the key cannot keep an approved rendering of a state that is said to show nothing.

### UI-WEB-567 — The screenshot check renders and expects nothing for a state with `noVisual`
- **kind:** req
- **depends:** UI-PAL-34, UI-WEB-29, UI-WEB-30, UI-WEB-61, UI-WEB-99, UI-RN-20

`compare`, of the web and of the React Native layer, renders no sample and compares no image for a state with `noVisual`, and counts none in its OK line. It prints no `MISSING-SAMPLE`, `MISSING-BASELINE`, `STALE-BASELINE`, `MISSING-STORY` or `DEBT-MISSING-STORY` for it, so a component of the element needs no story of it.
The other states of the element are judged as before, and a visible state with no story is still `MISSING-STORY`.

### UI-WEB-568 — A story that names a state with `noVisual` is the failing finding `NO-VISUAL-STORY <file> <ID> <state>`
- **kind:** req
- **depends:** UI-PAL-34, UI-WEB-126, UI-WEB-267, UI-WEB-273, UI-WEB-567, UI-RN-20

A story with `ds` whose `state` is such a state, or a set that holds it, is reported by `compare` as `NO-VISUAL-STORY <file> <ID> <state>`, `<file>` being the story file as in `NO-ROOT`, one line per such state that it names. It is the only finding about that story's root and image, in place of `NO-ROOT`, `ZERO-SIZE-ROOT` and `MISMATCH`; nothing is composed or compared for it.
It fails the run with and without `--release` and is never a debt line. The web layer judges the stories that UI-WEB-126 says; the React Native layer the stories that it renders of the components of the run's elements.

### UI-WEB-569 — An instance that names a state with `noVisual` is refused as one whose sample is missing
- **kind:** req
- **depends:** UI-PAL-34, UI-WEB-153, UI-WEB-182, UI-WEB-264, UI-WEB-390, UI-WEB-567

A `data-ds-state` that names such a state, alone or in a combination, gets `EMBED-SOURCE-UNPARSABLE <file>:<line> <ID> <state> <sample> <reason>` (UI-WEB-182) with `-` as the sample and a reason that begins `sample missing` (UI-WEB-264), and the instance is left untouched (UI-WEB-153). The element renders nothing there, so there is no markup to expand.
`EMBED-STATE-INDISTINCT` pairs no state with `noVisual`. `convert` takes no such state as the state of a copy, and its presence in a spec fails no run.

### UI-WEB-570 — A root of zero size that cannot be captured is the failing finding `ZERO-SIZE-ROOT <file> <ID> <state>`
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-30, UI-WEB-63, UI-WEB-571, UI-RN-19, UI-RN-20

When the element root of a sample or of a story has a box of width 0 or height 0 and no image of it can be captured (UI-WEB-571), `compare` of either layer prints `ZERO-SIZE-ROOT <file> <ID> <state>`, `<file>` as in `NO-ROOT` and `<state>` the token for a combination, instead of ending the run with the error of the browser library.
The line is a finding of UI-WEB-30: the run goes on to the other states, exits 1, and it is never a debt line. No image is written or compared for that sample or story. A sample with this finding ends the state as a sample with `NO-ROOT` does.

### UI-WEB-571 — Zero size alone is no finding: an image that can be captured is compared as before
- **kind:** req
- **depends:** UI-WEB-27, UI-WEB-295, UI-WEB-570, UI-RN-19, UI-PAL-34

The web layer grows the captured region by the 8 px of UI-WEB-27 and by any outset, so a root of zero size usually still gives an image. That image is compared with its baseline like any other, and `ZERO-SIZE-ROOT` is printed only when the region is empty and there is nothing to capture.
The React Native layer captures the box of the root alone (UI-RN-19), so there a root of width or height 0 is always `ZERO-SIZE-ROOT`. A state that is meant to show nothing carries `noVisual` (UI-PAL-34) instead of a root of zero size.

### UI-WA-67 — The accessibility gate expects no story for a state with `noVisual`, and reports one that names it
- **kind:** req
- **depends:** UI-WA-2, UI-WA-7, UI-PAL-34, UI-WEB-568, UI-RNA-5

The gate, on the web and on React Native, prints no `MISSING-STORY` and no `DEBT-MISSING-STORY` for such a state. A story of a component of a run element whose `state` is that state, or a set that holds it, is the finding `NO-VISUAL-STORY <file> <ID> <state>` as UI-WEB-568 words it.
Such a story is neither scanned nor walked and does not count in the OK line.

### UI-WA-68 — The accessibility gate has no zero-size finding: a story whose root has zero size is scanned and walked as before
- **kind:** req
- **depends:** UI-WA-2, UI-WA-6, UI-WEB-570

The gate captures no image of the root of a story, so a root of zero size does not end its run. It prints no `ZERO-SIZE-ROOT` (UI-WEB-570), and the axe scan and the keyboard walk judge such a story as any other.

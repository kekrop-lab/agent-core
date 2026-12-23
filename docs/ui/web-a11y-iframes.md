### UI-WA-81 — While an `iframe` holds the focus, the walk judges each press by the element active inside the frame
- **kind:** req
- **depends:** UI-WA-9, UI-WA-11, UI-WA-35, UI-WA-62, UI-WA-73, UI-WA-77

While the active element is an `iframe`, the walk of UI-WA-9 also reads the innermost element active inside its frame, through the browser driver and not through the page, so nested frames and frames of another origin are read too; open shadow roots of a frame are entered as in UI-WA-77. A press inside a frame is judged by that element and not by the `iframe`.
A press onto an element of the frame not yet visited there is a move and no revisit: it makes no trap, presses no Escape (UI-WA-11) and ends no dialog or modal walk (UI-WA-35, UI-WA-62).
A press onto an element of the frame already visited is a revisit, also when focus never left the frame, handled as for any element in that walk. So a frame whose script holds Tab is still a `KEYBOARD-TRAP` in a walk that reports one, named by the path of the `iframe` of the page. A native control inside a frame follows UI-WA-73 as one on the page does.

### UI-WA-82 — The content of a frame is not judged, an unreadable frame gets a fixed number of presses, and every walk reads frames
- **kind:** req
- **depends:** UI-WA-9, UI-WA-10, UI-WA-81, UI-RNA-14, UI-RNA-40

The walk does not judge the content of a frame: no element in it is judged for visible focus or reported as `KEYBOARD-UNREACHABLE` (UI-WA-10). The `iframe` element itself is judged as any element of the walk, and not again on a move inside it (UI-WA-81).
When the active element of a frame cannot be read, a press that leaves focus on the same `iframe` is a move inside it for a fixed number of consecutive presses; a further press that stays is a revisit, handled as in UI-WA-81.
UI-WA-81 and this rule hold in every walk of the web and React Native gates (UI-RNA-14, UI-RNA-40), also one that starts with focus inside a frame. Each press inside a frame counts towards the cap of 200 presses of UI-WA-9.

### UI-WA-83 — The axe scan leaves out a frame in which no script can run or which does not answer in a bounded time
- **kind:** req
- **depends:** UI-WA-6, UI-WA-19, UI-RNA-13

The axe scan of the web and React Native gates (UI-WA-6, UI-WA-19, UI-RNA-13) leaves out the frame of an `iframe` in which no script can run, such as one with `sandbox` without `allow-scripts`.
It also leaves out a frame that does not answer within a bounded time.

### UI-WA-84 — A frame left out takes nothing else out of the axe scan and does not hang or fail the run
- **kind:** req
- **depends:** UI-WA-6, UI-WA-83

With a frame left out (UI-WA-83), the rest of what the scan covers, the `iframe` element itself included, is scanned with the same rules as before, and every violation node there is a finding (UI-WA-6).
The run neither hangs nor fails because of that frame.

### UI-WA-85 — Each frame left out of the axe scan is named in `frames-not-scanned.txt` of the artifact
- **kind:** req
- **depends:** UI-WA-5, UI-WA-10, UI-WA-24, UI-WA-26, UI-WA-32, UI-WA-83, UI-RNA-18

A frame left out (UI-WA-83) is no finding, but it is never silent: the scan writes the file `frames-not-scanned.txt` in the artifact directory `ui-web-a11y/` (UI-WA-5), in the form of `walk-cut-off.txt` (UI-WA-26).
It has one line per left-out frame and state, `<element> <state> <target>`: element and state, or `screen` and the screen id, as in UI-WA-24, a named state written as in UI-WA-32, and the target path of the `iframe`, written as in UI-WA-10.
The React Native gate writes it as `ui-rn-a11y/frames-not-scanned.txt`, beside its files of UI-RNA-18.
The file is not written when no frame was left out.

### UI-WA-86 — Before the Escape of the closing check, focus that was inside a frame is moved to the dialog's own document
- **kind:** req
- **depends:** UI-WA-36, UI-WA-81, UI-RNA-41

Before the Escape of the closing check of a dialog (UI-WA-36, UI-RNA-41), when the focus is inside a frame, the gate moves it to an element of the dialog's own document, so the page's own Escape handling is what is checked and not that of the frame (UI-WA-81).
A dialog that ignores Escape is still `DIALOG-ESCAPE-NOT-CLOSED` (UI-WA-36).

### UI-WA-87 — An element a Tab press landed on inside an `iframe` counts as reached for `KEYBOARD-EMPTY`
- **kind:** req
- **depends:** UI-WA-37, UI-WA-81, UI-RNA-42

For `KEYBOARD-EMPTY` (UI-WA-37, UI-RNA-42), an element inside a frame that a Tab press landed on (UI-WA-81) counts as an element the walk reached, also when the `iframe` is the element the walk started on.
This only takes a finding away and never adds one: an `iframe` that a Tab press reached counts as a reached element as before, whatever it holds.

### UI-WA-89 — A lazy `iframe` is loaded before a state is checked, and the walk scrolls to an `iframe` that is not in view
- **kind:** req
- **depends:** UI-WA-6, UI-WA-9, UI-WA-10, UI-WA-81, UI-WA-82, UI-WA-83, UI-WA-85, UI-RNA-14, UI-RNA-40

Before a screen state or a story is checked, after its steps, the gate loads each `iframe` with `loading="lazy"` that has not loaded, nested ones and those in open shadow roots included, with no scroll and no focus move, and puts the attribute back. So their content is scanned (UI-WA-6) and walked (UI-WA-81).
They share one bounded wait. One that has not loaded by its end is not waited for again in that state and is left out of the scan (UI-WA-83, UI-WA-85); in the walk it is unreadable (UI-WA-82).
The walk of UI-WA-9 also scrolls an `iframe` that is not in view, a nested one too, into view before its focus look is judged (UI-WA-10). This scroll moves no focus and is no finding; an `iframe` in view is not scrolled.
All of this holds in the web and React Native gates (UI-RNA-14, UI-RNA-40).

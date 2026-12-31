### UI-WEB-685 — `compare` follows the open-in-time rule for every render that opens a page of the built Storybook
- **kind:** req
- **depends:** UI-LAY-15, UI-LAY-16, UI-LAY-17, UI-WEB-282, UI-WEB-292, UI-WEB-642

UI-LAY-15 to UI-LAY-17 hold in `compare` for every render that opens a page of the built Storybook: a state story of an element, a state story of a screen or a layout at each width (UI-WEB-282), and a story opened to read its parameters, in the release run or in the fallback lookup of UI-WEB-292. The one call of UI-WEB-292 and a sample or composed sample of the web are no such render.
Each render has its own two attempts, so a story that did not open twice at one width is still taken at the other widths. A story of an element or a story read for its parameters that did not open twice is not opened again in the run.

### UI-WEB-686 — A story that did not open twice in `compare` is a `STORY-FAILED` line
- **kind:** req
- **depends:** UI-WEB-15, UI-WEB-30, UI-WEB-685, UI-LAY-16, UI-LAY-17

A story that did not open twice (UI-WEB-685) is the finding line `STORY-FAILED <component> <story-id> open`, sorted with the lines of UI-WEB-30, and the exit is 1. `<story-id>` is the id of the story in the index of the Storybook.
`<component>` is the component of the linkage map whose stories file (UI-WEB-15) holds the story, named as in `MISSING-STORY`, the first in byte order where several share the file. For a story of no such component it is the story file, as in `NO-ROOT`.
A story gets one line however many of its renders did not open, and counts once for the stop of UI-LAY-17.

### UI-WEB-687 — Nothing is judged or proposed from a render of `compare` that did not open, and its component gets no `MISSING-STORY` line
- **kind:** req
- **depends:** UI-WEB-26, UI-WEB-30, UI-WEB-61, UI-WEB-316, UI-WEB-685, UI-LAY-16, UI-LAY-17

A render that did not open twice (UI-WEB-685) gives no `MISSING-BASELINE`, `MISMATCH`, `NO-ROOT`, `UNDECLARED-STATE`, `NO-VISUAL-STORY`, `GEOMETRY` or `SAMPLE-DRIFT` line, and no image of it is written to the output directory, so no baseline can be taken from it (UI-WEB-26). A drift pair whose story did not open has no `render` line (UI-WEB-316).
A component with such a story gets no `MISSING-STORY` and no `DEBT-MISSING-STORY` line (UI-WEB-61) for any element or state, since that story may be the one that looks missing. After the stop of UI-LAY-17 neither line is printed for a component with a story that was not checked.

### UI-WEB-688 — `compare` says on standard error when a story took a second attempt, and why it stopped
- **kind:** req
- **depends:** UI-LAY-15, UI-LAY-16, UI-LAY-17, UI-LAY-20, UI-WA-112, UI-WEB-685, UI-WEB-689, UI-WEB-691

A render that opens at the second attempt (UI-LAY-15) is judged as any other and gives the line `ui-web-screenshots: story <story-id> opened at the second attempt`, one for each such render.
The stop of UI-LAY-17 gives the line `ui-web-screenshots: stopped after 5 states that did not open: story <story-id>, story <story-id>, story <story-id>, story <story-id>, story <story-id>; <N> not checked`, the five stories in the serial order and `<N>` as UI-WEB-689 counts it.
These are the words of the scan (UI-WA-112), and the lines stand in the serial order (UI-LAY-16).
The lines of a frozen render are those of UI-LAY-20, a sample being named as UI-WEB-691 says.

### UI-WEB-689 — The stop of `compare` follows the order of its renderer calls and counts the states it left unchecked
- **kind:** req
- **depends:** UI-WEB-267, UI-WEB-281, UI-WEB-567, UI-WEB-672, UI-LAY-9, UI-LAY-17, UI-WEB-685

The serial order of the stop of UI-LAY-17 in `compare` is that of the renderer calls of UI-WEB-672. A render before the fifth failed story in that order is still made, a render after it gives nothing, and a later phase of the run does not start.
The `<N>` of the stop line counts the states left unchecked: of the states with a visual (UI-WEB-567) of the elements of the run, and of the states that the passports of its screens and layouts declare, each once per width (UI-WEB-281), those that need a render after the fifth story or belong to a phase that did not start. A combination (UI-WEB-267) is not counted.

### UI-WEB-690 — A story render of `compare` that froze is a `STORY-FAILED <component> <story-id> frozen` line
- **kind:** req
- **depends:** UI-LAY-18, UI-LAY-19, UI-WEB-275, UI-WEB-685, UI-WEB-686, UI-WEB-687, UI-WEB-689, UI-WEB-642

The frozen rule of UI-LAY-18 and UI-LAY-19 holds for every story render of UI-WEB-685, its picture, its geometry snapshot (UI-WEB-275) and the read of its parameters included: each render has its own two attempts, and a story of an element or read for its parameters that froze twice is not opened again.
The line, the component it names, what is not judged, the `MISSING-STORY` lines left out and the count of the stop are those of UI-WEB-686, UI-WEB-687 and UI-WEB-689, with `frozen` as the cause word. A story has one line and counts once however many of its renders failed; where they failed differently, the word is that of the first of them in the serial order.
Nothing of a frozen render is kept for a later run (UI-WEB-642).

### UI-WEB-691 — A sample or composed sample that froze twice is a `SAMPLE-FAILED <path> <ID> <state> frozen` line
- **kind:** req
- **depends:** UI-LAY-18, UI-LAY-19, UI-WEB-30, UI-WEB-126, UI-WEB-267, UI-WEB-306, UI-WEB-316, UI-WEB-689, UI-LAY-17

A sample and a composed sample of the web, rendered for its picture or for the drift snapshot (UI-WEB-306), follow UI-LAY-18 and UI-LAY-19. One that froze twice is the finding `SAMPLE-FAILED <path> <ID> <state> frozen`, sorted with the lines of UI-WEB-30: `<path>` is the sample file as `NO-ROOT` names it, `<ID>` the element ID or the screen as its `SAMPLE-DRIFT` line names it, `<state>` the state or the token of a combination. It has one line however many of its renders froze, counts toward the stop of UI-LAY-17 and is named there and on standard error `sample <path> <ID> <state>`.
The state or combination of a frozen sample ends as with `NO-ROOT` (UI-WEB-126): nothing of it is compared or written, its stories are compared with nothing and no `MISSING-STORY` is judged for it. A drift pair whose sample froze has no `SAMPLE-DRIFT` line at that width.

### UI-WEB-692 — The one call for the story parameters that gets no answer within the limit of a call is a failed call
- **kind:** req
- **depends:** UI-LAY-18, UI-WEB-292, UI-WEB-293, UI-LAY-15, UI-LAY-19

The one call of UI-WEB-292 that `compare` makes is under the limit of UI-LAY-18. With no answer it is a failed call of UI-WEB-293: its page is closed and not used again, and every story is opened, each under UI-LAY-15 to UI-LAY-19. The call is no state, so it has no second attempt, no finding line and no part in the stop.

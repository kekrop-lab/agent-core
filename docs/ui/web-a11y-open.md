### UI-WA-111 — A story that did not open twice is a `STORY-FAILED` line, and its component gets no `MISSING-STORY` line
- **kind:** req
- **depends:** UI-WA-7, UI-WA-8, UI-WA-46, UI-WA-48, UI-LAY-16, UI-LAY-17

In `scan` a story that did not open twice (UI-LAY-16) is the finding line `STORY-FAILED <component> <story-id> open`: `component` as UI-WA-7 names it, `story-id` the id of the story in the index of the Storybook. It is sorted with all other lines and the exit is 1. A screen state that did not open is the line of UI-WA-48.
A component with such a story gets no `MISSING-STORY` and no `DEBT-MISSING-STORY` line for any element or state, since that story may be the one that looks missing. After the stop of UI-LAY-17 neither line is printed for a component with a story that was not checked.

### UI-WA-112 — The scan says on standard error when a state took a second attempt, and why it stopped
- **kind:** req
- **depends:** UI-LAY-15, UI-LAY-17, UI-LAY-20, UI-WA-20, UI-WA-48, UI-WA-111

A state is named `story <story-id>` or `screen <id>`, the screen id written as UI-WA-20 says. The command name is `ui-web-a11y`.
A state that opens at the second attempt (UI-LAY-15) gives the line `ui-web-a11y: <state> opened at the second attempt`.
The stop of UI-LAY-17 gives the line `ui-web-a11y: stopped after 5 states that did not open: <state>, <state>, <state>, <state>, <state>; <N> not checked`, the five in the serial order and `N` the count of UI-LAY-17. Their `STORY-FAILED` and `SCREEN-FAILED` lines are on standard output with the other findings.
The lines of a frozen state are those of UI-LAY-20, with the same names of the states.

### UI-WA-113 — A frozen story or screen state of the scan is a `STORY-FAILED` or `SCREEN-FAILED` line ending in `frozen`
- **kind:** req
- **depends:** UI-LAY-18, UI-LAY-19, UI-WA-48, UI-WA-111

In `scan` a story that froze (UI-LAY-19) is `STORY-FAILED <component> <story-id> frozen`, and its component gets no `MISSING-STORY` and no `DEBT-MISSING-STORY` line, as in UI-WA-111. A screen state that froze is `SCREEN-FAILED - screen <id> frozen`.
A state is one whole check: a screen state that froze after its page was scanned or walked, as at the Escape that tries a dialog, has that one line and no line of what was found before, and no raw file.

### UI-WA-114 — A page that freezes in the self-test ends it, with no second attempt
- **kind:** req
- **depends:** UI-LAY-18, UI-WA-8, UI-WA-12

A page of `self-test` (UI-WA-12) that froze (UI-LAY-18) ends the self-test: exit 1, one message on standard error that names what froze, and no OK line. It is not tried again and is no finding line.

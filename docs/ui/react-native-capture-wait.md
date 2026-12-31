### UI-RN-74 — The capture of a sample or of a story waits, after `sb-show-main`, as UI-WEB-302 says, before it settles
- **kind:** req
- **depends:** UI-RN-16, UI-RN-17, UI-RN-19, UI-WEB-28, UI-WEB-65, UI-WEB-302

Every image of `ui-rn-renderer.cjs`, of a sample (UI-RN-16) and of a story alike, waits after the marker `sb-show-main` of UI-WEB-65 and before the settle of UI-WEB-28 exactly as UI-WEB-302 states: for content in the story container, for Storybook's completed render with its `play`, and for a DOM with no mutation for 300 ms.
The bounds are those of UI-WEB-302: the 10 s of UI-WEB-65 shared by the content wait and the wait for the root, and the story timeout for the other two.

### UI-RN-75 — The failures and skips of that wait are those of UI-WEB-303, and a story drawn on later turns is captured the same in every run
- **kind:** req
- **depends:** UI-RN-19, UI-RN-74, UI-WEB-303, UI-WEB-304, UI-BRD-48

A story whose render or `play` fails, or that does not reach the completed render or a quiet DOM in time, is a browser error naming the story (UI-WEB-303). An empty container is none, and a story whose root (UI-RN-19) never appears stays `NO-ROOT`. A page with no render phase skips the wait for the completed render, and a page with no story container skips the wait for content.
A story drawn on later turns is captured once it went still, needs nothing of the consumer and costs each capture about 0.3 s more (UI-WEB-304). The layer has no lookup like that of UI-BRD-48.

### UI-RN-77 — The React Native screenshot compare tries a story that did not open once more, names it and stops after 5 as the web compare does
- **kind:** req
- **depends:** UI-RN-17, UI-RN-20, UI-RN-72, UI-LAY-15, UI-LAY-16, UI-LAY-17, UI-WEB-126, UI-WEB-685, UI-WEB-686, UI-WEB-687, UI-WEB-688, UI-WEB-689

`ui-rn-screenshots.cjs compare` is the shared engine, so UI-LAY-15 to UI-LAY-17 hold for its state stories and for its samples, which are stories of the build (UI-RN-17), with the lines and the count of UI-WEB-686 to UI-WEB-689 and the command name `ui-rn-screenshots`.
For a sample `<component>` is the repository path of the sample file and `<story-id>` the id of its story.
A sample that did not open ends its state as a sample with `NO-ROOT` does (UI-WEB-126): nothing of the state is compared or written, no story is rendered for it and no `MISSING-STORY` is judged for it.

### UI-RN-78 — The React Native screenshot compare treats a frozen story or sample as the web compare treats a frozen story
- **kind:** req
- **depends:** UI-RN-17, UI-RN-77, UI-LAY-18, UI-LAY-19, UI-LAY-20, UI-WEB-690

`ui-rn-screenshots.cjs compare` follows UI-LAY-18 to UI-LAY-20 and UI-WEB-690 for its state stories and for its samples, which are stories of the build (UI-RN-17): the line of either is `STORY-FAILED <component> <story-id> frozen`, `<component>` and `<story-id>` as in UI-RN-77, and the command name is `ui-rn-screenshots`.
A frozen sample ends its state as one that did not open does (UI-RN-77).

### UI-RN-80 — The React Native compare says in the same line that it was ended or lost its browser, and keeps nothing
- **kind:** req
- **depends:** UI-RN-77, UI-WEB-652, UI-WEB-700

The rules of UI-WEB-700 about the line, the exit status, the states, the open renders and the lost browser hold for `compare` of `ui-rn-screenshots.cjs` in its CI jobs, with the command name `ui-rn-screenshots` and a sample named as its story (UI-RN-77). It keeps nothing (UI-WEB-652), so no store is built.

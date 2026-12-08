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

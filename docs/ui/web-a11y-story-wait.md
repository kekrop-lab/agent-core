### UI-WA-55 — A story is waited for, after `sb-show-main`, as UI-WEB-302 says, before it is scanned and walked, in the shared core and so in every platform layer
- **kind:** req
- **depends:** UI-WA-6, UI-WA-9, UI-WEB-28, UI-WEB-65, UI-WEB-302

Before the axe scan of UI-WA-6 and the keyboard walk of UI-WA-9 of a story, the shared core of the gate waits after the marker `sb-show-main` of UI-WEB-65 and before the settle of UI-WEB-28 exactly as UI-WEB-302 states: for content in the story container, for Storybook's completed render with its `play`, and for a DOM with no mutation for 300 ms.
The bounds are those of UI-WEB-302: the 10 s of UI-WEB-65 for the content and the root, the story timeout for the other two.

### UI-WA-56 — The failures and skips of that wait are those of UI-WEB-303 and end the run as a story that fails to render; the screens keep their own settle
- **kind:** req
- **depends:** UI-WA-8, UI-WA-17, UI-WA-47, UI-WA-55, UI-WEB-303, UI-WEB-304

A story whose render or `play` fails, or that does not reach the completed render or a quiet DOM in time, is a story that fails to render (UI-WA-8): one message line to standard error, no OK line and exit 1, never a scan of a page that is not yet drawn. An empty container is no failure of these waits, and a page with no render phase or no story container skips only that wait (UI-WEB-303).
A story drawn on later turns is scanned once it went still, so its findings are the same in every run (UI-WEB-304). The screens of UI-WA-17 are not stories and keep the settle of UI-WA-47 alone.

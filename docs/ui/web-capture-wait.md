### UI-WEB-302 — A capture of a story waits, after `sb-show-main`, for its content, for the completed render with its `play`, and for a DOM quiet for 300 ms, before it settles
- **kind:** req
- **depends:** UI-BRD-48, UI-WA-47, UI-WA-88, UI-WEB-27, UI-WEB-28, UI-WEB-65, UI-WEB-282

For every image the renderer takes of a story, the element story of UI-WEB-27 and the whole-page story of UI-WEB-282 alike, the wait of UI-WEB-65 for the marker `sb-show-main` is followed, before the settle of UI-WEB-28, by three waits in this order: content in the element Storybook mounts the story into (the story container); Storybook's own completion of the render of the story, its `play` included; a DOM with no mutation for 300 ms, the figure of UI-WA-47, counted as UI-WA-88 says.
The wait for content shares the 10 s of UI-WEB-65 with the wait for the root, and a story whose container stays empty goes on, so an element story whose root never appears stays `NO-ROOT` within about 10 s as before. The waits for the completed render and for the quiet DOM share the story timeout of the renderer.

### UI-WEB-303 — A story whose render or `play` fails, or that does not reach the completed render or a quiet DOM within the story timeout, is a browser error naming the story; an empty container is none, and a page with no render phase or no story container skips only that wait
- **kind:** req
- **depends:** UI-WEB-65, UI-WEB-302

A story whose `play` throws, or whose render ends in an error, is a browser error that names the story and is never a capture.
A story that does not reach the completed render, or a quiet DOM, within the story timeout of UI-WEB-302 is a browser error that names the story and the wait it did not pass, and is never a silent capture: a page that never goes quiet (polling, a live widget, an animation driven by script) fails this way.
A page whose preview exposes no render phase and no channel (an unsupported or custom preview, or a static page that is no Storybook) skips the wait for the completed render. A page with no story container element at all (neither `#storybook-root` nor `#root`), which only a static page is, skips the wait for content. The wait for a quiet DOM always applies.
A container that stays empty is no failure of these waits: the capture goes on after the 10 s of UI-WEB-65 and the story is judged as before, an element story with no root being `NO-ROOT`.

### UI-WEB-304 — The waits of UI-WEB-302 make a story drawn on later turns capture the same in every run, need nothing of the consumer, and leave the lookup of UI-BRD-48 unchanged
- **kind:** req
- **depends:** UI-BRD-48, UI-WEB-302

A story drawn on later turns, a screen with a router and a mock backend for one, is captured once it went still, and its image is the same in every run. No hook or attribute of the consumer is needed, and each capture takes about 0.3 s more.
The lookup of UI-BRD-48 is unchanged: it renders no story of its own, settles nothing and waits for the content alone, never for the completed render or a quiet DOM.

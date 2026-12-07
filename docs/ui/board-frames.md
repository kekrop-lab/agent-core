### UI-BRD-99 — A frame of a board page gets its `src` only when it is first shown, and holds a placeholder of its size before
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-7, UI-BRD-10, UI-BRD-14, UI-BRD-35, UI-BRD-80, UI-BRD-92

On every board page, the entity pages and the changes page alike, a frame starts loading when it is first shown: its state panel becomes the selected one (UI-BRD-7), or its entity section scrolls into view (UI-BRD-92). Until then the frame has no `src`, so a page opens with no frame of a hidden state or of a section out of view started, and a frame costs the browser nothing before it is shown.
Before the load the frame has the size it has once loaded, as far as that is known without the load (its width as UI-BRD-80 says, the default height of UI-BRD-35), so the layout of the page does not jump when the frame loads.
The one frame written with its `src` is the inner frame of a composed page (UI-BRD-14): that page has no script of its own to set a `src`, and it is itself opened only by a frame that was shown.
The first show of a frame waits once for its page.

### UI-BRD-100 — A frame that has loaded is never unloaded or reloaded by the board, and the width switch resizes it in place
- **kind:** req
- **depends:** UI-BRD-7, UI-BRD-80, UI-BRD-96, UI-BRD-99

After a frame has loaded, the board leaves its `src` and its page as they are: choosing another state, another screen or another section and then coming back shows the frame at once, with its page not loaded a second time. Hiding a frame hides its element only.
The width switch of UI-BRD-80 and UI-BRD-96 sets the width of a loaded frame in place and does not reload it; a frame not loaded yet takes the chosen width as its size before the load and loads at that width.

### UI-BRD-101 — On the changes page the before frame and the after frame of one state start together
- **kind:** req
- **depends:** UI-BRD-92, UI-BRD-93, UI-BRD-99

When the first show of UI-BRD-99 starts the after frame of a state of a listed entity, it starts the before frame of the same state too, and the other way round, so the page never shows one side of a state while the other has not been started. A state whose before side is the line of UI-BRD-93 has no before frame to start.

### UI-BRD-102 — Loading frames on first show adds nothing to the HTML that differs between builds, so the board stays byte-identical
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-32, UI-BRD-81, UI-BRD-99

The address a frame loads is written into its element as data and set as `src` by the page script (UI-BRD-32) when the frame is first shown; which frames are loaded is state of that script and is written into no file (UI-BRD-16, UI-BRD-81). The element and the script carry no random value, no time and no counter that differs from build to build, so two builds of the same input tree stay byte-identical.

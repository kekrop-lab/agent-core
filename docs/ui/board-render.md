### UI-BRD-60 — The fallback story lookup of the web states opens the stories with up to `UI_RENDER_WORKERS` pages of one browser, and gives the same map for every count
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-48, UI-BRD-62, UI-LAY-8, UI-LAY-9

The one call of UI-BRD-24 uses no page pool; its fallback lookup opens the stories of the build with up to `UI_RENDER_WORKERS` pages (UI-LAY-8), each in a browser context of the one browser that the script starts once. With the value 1 the lookup is the serial one. The variable is read before the browser starts, and a bad value is exit 2 naming it (UI-LAY-8).
The map the lookup gives is the same for every legal value, the same as the serial lookup gave: the first story by id in byte order wins for a state (UI-BRD-24) whatever order the stories finished in, because each story's three parameters are placed by the story's position in the byte order of the ids, and the map is built from that order after the pages are done.
Each story is one navigation that waits for the render marker of Storybook and settles nothing (UI-BRD-48), on the page of one worker, with the bound the serial lookup had; the contexts and their pages are closed when the lookup ends, whatever the result.

### UI-BRD-61 — The board's bytes are the same for every `UI_RENDER_WORKERS`
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-47, UI-BRD-60, UI-LAY-8, UI-LAY-9

Two builds of the same input (UI-BRD-47) with two different legal values of `UI_RENDER_WORKERS` give the same output tree, file by file and byte by byte, the marker file included, the same lines on standard output and the same exit code (UI-BRD-16). No page, list or order of the board depends on the time a story took to open or on the order the stories completed in.
The variable is the one input a build may be given that never changes the tree; a build with an illegal value writes nothing (UI-BRD-60, UI-LAY-8).

### UI-BRD-62 — A failure of the story lookup is the one of the serial lookup, and a React Native state needs no lookup in the browser
- **kind:** req
- **depends:** UI-BRD-12, UI-BRD-34, UI-BRD-60, UI-LAY-9, UI-LAY-10

A story that does not render and a browser that cannot start are exit 2 as UI-BRD-34 says, and when several stories fail the message names the first in byte order of the ids (UI-LAY-10): no new story is started after a failure, the ones in flight finish, and then the message is written.
React Native states are not part of the lookup of UI-BRD-60: they are found by the story name rule of `ui-rn-renderer.cjs` and need no browser (UI-BRD-12), so the board of a React Native root stays browserless and the worker count has nothing to do there.

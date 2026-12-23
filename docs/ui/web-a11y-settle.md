### UI-WA-47 — A state with no `setup` waits, bounded to 10 s, for the network to be idle and the DOM to be quiet for 300 ms before it is scanned, and one that does not settle is a finding
- **kind:** req
- **depends:** UI-WA-19, UI-WA-20, UI-WA-28, UI-WA-48, UI-WA-88, UI-WEB-28

A state with no `setup` first waits for the page to settle: after the load event and fonts (UI-WEB-28), the network is idle and the DOM has had no mutation for 300 ms (counted as UI-WA-88 says), the whole wait bounded to 10 s. Both numbers are fixed constants of the gate, with no environment variable and no config key. A state with a `setup` (UI-WA-28) skips this wait, since its `setup` is the declared readiness, and so is the way out for a screen that never goes quiet (polling, a live widget, an animation driven by script).
A state with no `setup` that has not settled within the 10 s is a finding that the screen could not be checked (`SCREEN-FAILED - screen <id> settle`, UI-WA-48) and never a pass; a page that has not settled is not scanned.

### UI-WA-88 — A long task of the page starts the count of its 300 ms of quiet again, and a standstill alone never makes a page quiet
- **kind:** req
- **depends:** UI-WA-47, UI-WA-55, UI-WEB-302

In the wait of a state (UI-WA-47) and in the quiet-DOM wait of a story (UI-WEB-302, and so UI-WA-55), a page that could not go on has not thereby gone quiet. A task of 100 ms or more that the page records, those of its child frames included, starts the count of the 300 ms again, of the DOM and of the network.
Of a standstill with no task running, as of a stalled machine, at most 100 ms counts, so one standstill alone never makes a page quiet. A page with no such record of its tasks, or one that replaced the recorder of the browser, is waited for without it.
For a shorter task, neither counting it nor leaving it out is promised.
The bounds of UI-WA-47 and UI-WEB-302 are wall time, such time included, and the 300 ms stays a fixed constant with no environment variable and no config key.

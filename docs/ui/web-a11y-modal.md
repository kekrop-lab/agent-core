### UI-WA-60 — The story of a modal element is walked in dialog mode, in every platform layer
- **kind:** req
- **depends:** UI-WA-6, UI-WA-9, UI-WA-33, UI-WA-61, UI-WA-62, UI-WA-63

A story is walked in dialog mode when a visible element with `aria-modal="true"` is its element root (UI-WA-6), wraps it or lies inside it. When the root is or lies inside such an element, the modal is the nearest one and the judged area is the root; else the modal is the first one inside the root in document order, and it is the judged area. `role="dialog"` alone does not switch the mode, since such a dialog may be non-modal, nor does an `aria-modal` element elsewhere in the page. Any other story is walked as before.
In dialog mode the walk is that of UI-WA-61 to UI-WA-63; the axe scan does not change. The rule is in the shared core, so it is the same in every platform layer, over the root attribute of the layer. A screen state is not changed: only its `dialog` (UI-WA-33) roots its walk in a dialog.

### UI-WA-61 — The walk of a modal story starts just before the judged area, and only its controls are candidates
- **kind:** req
- **depends:** UI-WA-9, UI-WA-10, UI-WA-60

The start is placed so that the first Tab press lands on the first element of the judged area (UI-WA-60) in keyboard order, the area itself when it is tabbable, and that element is judged like any other. The start is the same wherever the story left focus, so focus that a story did not move into the modal is no finding.
The interactive elements of UI-WA-9 are the judged area and those inside it. No other element is `KEYBOARD-UNREACHABLE` or judged for visible focus; the walk passes through those inside the modal. An ordinary control of the area that the walk does not reach is `KEYBOARD-UNREACHABLE`, and one without a visible focus is `KEYBOARD-FOCUS-NOT-VISIBLE` (UI-WA-10).

### UI-WA-62 — Cycling inside the modal ends a story's walk, and a story gets no Escape check
- **kind:** req
- **depends:** UI-WA-9, UI-WA-11, UI-WA-36, UI-WA-37, UI-WA-60, UI-WA-63, UI-WA-73, UI-WA-81

In dialog mode, a Tab press that lands on an element of the modal already visited (UI-WA-73, UI-WA-81 excepted) is the expected end of the walk and never a `KEYBOARD-TRAP` (UI-WA-11). If a control of the judged area is then still unreached, Escape and Tab are first pressed once, as in UI-WA-11, and the walk goes on when that reaches an unvisited element of the modal, so a control that holds Tab until Escape hides nothing; a Tab that leaves the modal there is no finding. The cap of 200 presses applies.
A story renders its modal permanently open, so the check of UI-WA-36 does not run for it: no Escape is pressed after the walk, a story has no `DIALOG-ESCAPE-NOT-CLOSED`, and what focus does after Escape is not judged. A modal with no interactive element gives no keyboard finding, since `KEYBOARD-EMPTY` belongs to screens (UI-WA-37).

### UI-WA-63 — Focus that leaves the modal of a story is a finding only with a focus guard in play
- **kind:** req
- **depends:** UI-WA-7, UI-WA-36, UI-WA-60, UI-WA-62, UI-WA-64

A Tab press after which focus stands outside the modal, on `body` or elsewhere, ends the walk; the one after the Escape of UI-WA-62 is no leak. A guard is in play when it lies inside the element root (UI-WA-64); the exit is then a leak: `DIALOG-FOCUS-ESCAPED <component> <ID> <state> <target>`, once per state, the target written as in UI-WA-36, and no `KEYBOARD-UNREACHABLE` is reported for the state.
Else leaving is no finding and the judged controls are judged as usual. A guard outside the root is never in play: the walk sees only focus coming back at once, which is the guard holding, and where focus leaves instead, a broken guard and no trap at all cannot be told apart. A leak of the dialog of a screen state is always a finding (UI-WA-36).

### UI-WA-64 — A focus guard of a story, an element that passes focus on as soon as it receives it, is no interactive element
- **kind:** req
- **depends:** UI-WA-9, UI-WA-10

A focus guard is an element with `tabindex="0"` that no Tab press of the walk was seen to hold focus on and that, given focus by the gate, no longer holds it one animation frame later, another element then holding it. It is recognised by this behaviour, never by its tag, name, class or attributes beyond `tabindex`.
A guard is never `KEYBOARD-UNREACHABLE` and its focus is not judged. Guards may lie outside the `aria-modal` element, on both sides of it; one outside the element root is no candidate and the gate does not give it focus. An element that keeps focus, or drops it to `body`, is an ordinary element. The rule holds for every story, modal or not, in every platform layer; a trap in a story without a modal is still `KEYBOARD-TRAP`. Screens are not changed.

### UI-WA-65 — A story that is clean under the ordinary walk stays clean under dialog mode
- **kind:** req
- **depends:** UI-WA-60, UI-WA-61, UI-WA-62, UI-WA-63, UI-WA-64, UI-WA-9

Dialog mode adds no finding to a story that the ordinary walk of UI-WA-9 passes, with no edit in the project. In particular, a story in dialog mode that does not move focus into the modal, one that lets focus leave after Escape, and one with no trap, so that plain Tab runs through its controls and out, stay clean, whether the `aria-modal` element is inside the element root or wraps it, with controls of its own outside the root.
A story the ordinary walk passes has no guard inside its root (UI-WA-64), because a guard that Tab never holds focus on would have been `KEYBOARD-UNREACHABLE` there; so it gets no `DIALOG-FOCUS-ESCAPED` (UI-WA-63).

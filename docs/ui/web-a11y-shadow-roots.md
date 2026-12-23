### UI-WA-77 — The keyboard walk goes through open shadow roots, and a closed shadow root stays one element
- **kind:** req
- **depends:** UI-WA-9, UI-WA-10, UI-WA-11, UI-WA-69, UI-WA-73, UI-WA-75, UI-WA-78, UI-RNA-14

The walk of UI-WA-9 sees an element inside an open shadow root, nested roots included, as any other element. The active element is the innermost element holding focus, not its host, and the interactive elements include those inside the root, each judged on its own (UI-WA-10, UI-WA-11). There, a native control with inner stops is recognised (UI-WA-73), and so is a native modal dialog (UI-WA-75). A screen state whose focus is inside a shadow root after the steps starts in place on that element (UI-WA-69). Radio buttons of different shadow roots, or of a shadow root and the document, are never one group. What lies inside what is UI-WA-78.
A closed shadow root stays one element, its host.
This holds in every walk of the web and React Native gates (UI-RNA-14). It changes no finding on a page without shadow roots.

### UI-WA-78 — Containment in the walk follows the rendered tree, and slotted content is listed once
- **kind:** req
- **depends:** UI-WA-6, UI-WA-9, UI-WA-33, UI-WA-60, UI-WA-63, UI-WA-75, UI-WA-77

In the walk an element lies inside another when the way up from it, from a slotted element to its slot and from a shadow root to its host, reaches that one. This decides what is inside the root element (UI-WA-6), the dialog element (UI-WA-33), a native modal (UI-WA-75) and the modal and judged area of a story (UI-WA-60), each of which may itself be inside an open shadow root; whether a focus guard is in play (UI-WA-63); and what is `inert`. So a control inside a dialog in a shadow root, or slotted into it, is inside that dialog, and `inert` on a host covers its shadow root.
Slotted content is listed once, as content of the document or shadow root that holds it, not of the shadow root that shows it.

### UI-WA-79 — The target path of an element inside an open shadow root goes through each host with ` >> `
- **kind:** req
- **depends:** UI-WA-10, UI-WA-36, UI-WA-77, UI-WA-78

The target path of an element inside an open shadow root is the path of UI-WA-10 up to the host, then ` >> `, then the path inside the shadow root, whose first step is a child of that root; each nested root adds one more such part. Each step is written as in UI-WA-10, and `<n>` of `nth-child` counts among the children of the same parent or shadow root. An example is `body > my-field:nth-child(1) >> div:nth-child(1) > button:nth-child(2)`.
A path that crosses no shadow root is that of UI-WA-10 alone, also for an element slotted into one. The way of a path goes from a shadow root to its host and never through a slot; when it does not meet the root element, as for an element slotted into a dialog inside a shadow root, the path starts at `body`, as in UI-WA-36.

### UI-WA-80 — A host that delegates focus is reached through its shadow root, and a host with a negative `tabindex` takes it out of the walk
- **kind:** req
- **depends:** UI-WA-9, UI-WA-10, UI-WA-77

A host whose open shadow root has `delegatesFocus` never holds focus itself: the browser passes focus to an element inside. When such a host is an interactive element of UI-WA-9 and its shadow root, nested roots included, holds an interactive element, the host counts as reached when the walk reaches an element inside that shadow root, and its own focus look is not judged (UI-WA-10). Else it is `KEYBOARD-UNREACHABLE`.
When its shadow root holds no interactive element, the host is judged like any element.
A shadow host with an open shadow root and a negative `tabindex` takes what it holds, its shadow root with nested roots and its slotted content, out of the Tab order, and a `slot` with one does the same for what it shows, not for the other elements of its root; those are not interactive elements of the walk. A negative `tabindex` on any other ancestor excludes nothing. A closed shadow root is not recognised, so the slotted content of its host stays a candidate.

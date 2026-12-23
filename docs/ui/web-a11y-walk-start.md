### UI-WA-69 — A screen state without a `dialog` is walked from where its steps left the focus, then from the document start
- **kind:** req
- **depends:** UI-WA-9, UI-WA-11, UI-WA-19, UI-WA-26, UI-WA-33, UI-WA-37

For a screen state (UI-WA-19) without a `dialog` (UI-WA-33), when an element inside the document holds focus after the steps have settled, the walk of UI-WA-9 moves no focus before the first Tab and starts from that element (first leg). When focus then reaches `body` or leaves the document, the walk continues from the document start (second leg). The second leg ends when that happens again, or when focus lands on an element the first leg visited or started on; that end is expected and never a `KEYBOARD-TRAP`. A trap inside either leg is still one, with the release of UI-WA-11. The 200 presses of UI-WA-9 cover both legs together, and a walk cut off is recorded as UI-WA-26 says.
When `body` is active after the steps, the walk is that of UI-WA-9 from the document start, also after a click on a non-focusable element.

### UI-WA-70 — The element a screen walk starts on counts as reached, is judged only when Tab lands on it, and does not make a screen non-empty; an element the walk closed is not reported
- **kind:** req
- **depends:** UI-WA-9, UI-WA-10, UI-WA-35, UI-WA-37, UI-WA-69

The element a walk of UI-WA-69 starts on counts as reached for `KEYBOARD-UNREACHABLE` (UI-WA-10). It does not count as reached for `KEYBOARD-EMPTY`, as in a dialog walk (UI-WA-37): a screen with no interactive element stays empty even when a container holds focus. Its focus is judged for visibility only when Tab lands on it, also where that ends the second leg, as in a dialog walk (UI-WA-35), since focus set by a pointer click may legitimately show no ring.
`KEYBOARD-UNREACHABLE` is decided after both legs, over the interactive elements of UI-WA-9 present when the walk started; an element before the starting one that the second leg reaches is therefore not reported. An element that no Tab press reached and that is no longer rendered when the walk is over is neither reported nor judged, since the walk itself closed what held it and Shift+Tab may reach it; an unreached element still rendered is reported.

### UI-WA-71 — Judging visible focus in the first leg of a screen walk avoids letting the page see focus leave the element
- **kind:** req
- **depends:** UI-WA-10, UI-WA-69

In a walk of UI-WA-69, judging an element of the first leg for `KEYBOARD-FOCUS-NOT-VISIBLE` (UI-WA-10) avoids letting the page see focus leave it, so that a component which closes then stays open. The focused capture is compared with up to three captures without focus on the element, in this order; the first that differs while the element is still rendered means a visible focus and ends the judgement:
1. focus moves to a temporary element next to it, in the same parent, with the page's `blur`, `focusout`, `focus` and `focusin` listeners not reached: a container open while focus is inside it (`:focus-within`, or a `focusout` handler) stays open;
2. focus is removed altogether, listeners not reached: this detects a look a wrapper draws through `:focus-within`;
3. focus is removed as UI-WA-10 says and the page sees it: this detects a look the page's own listeners draw.

### UI-WA-72 — A first-leg element with no differing capture, or no longer rendered, has no visible focus, and the comparisons leave no trace
- **kind:** req
- **depends:** UI-WA-10, UI-WA-71

The temporary element of UI-WA-71 is out of the layout flow and present in both captures of its comparison, so that `:last-child` and similar rules make no difference by themselves. When no comparison of UI-WA-71 differs, or the element is no longer rendered after the last one tried, it is `KEYBOARD-FOCUS-NOT-VISIBLE`, as the pixels then say nothing about a focus look. After each comparison focus returns to the element and the temporary element is removed, on every path.
This can still report a control whose look only a wrapper or its own listeners draw, inside a component that closes on that very comparison.
The second leg and every other walk judge as UI-WA-10 says.

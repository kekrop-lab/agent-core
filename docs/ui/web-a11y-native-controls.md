### UI-WA-73 — A Tab press that stays on a native control with inner stops moves inside it, up to a bound
- **kind:** req
- **depends:** UI-WA-9, UI-WA-11, UI-WA-35, UI-WA-62, UI-WA-81

A native control with inner Tab stops is an `input` of type `date`, `time`, `datetime-local`, `month` or `week`, or a `video` or `audio` element with the `controls` attribute. An `iframe` is not one (UI-WA-81).
A Tab press that leaves focus on the same such control as before the press is a move inside it. It is no revisit: it makes no trap, presses no Escape (UI-WA-11), ends no dialog or modal walk (UI-WA-35, UI-WA-62), and the focus look of the control is not judged again.
This holds for a bounded number of consecutive presses, a fixed number above the Tab stops of the largest such control in the browser of the gate. A further press that stays is a revisit, handled as for any element in that walk, so a control that really holds Tab is still a `KEYBOARD-TRAP` in a walk that reports one.
A press that comes back to the control after focus was elsewhere is a revisit. Every other element is judged as without this rule.

### UI-WA-74 — The rule for a move inside a native control holds in every walk, and the presses count towards the cap
- **kind:** req
- **depends:** UI-WA-9, UI-WA-61, UI-WA-69, UI-WA-70, UI-WA-73, UI-RNA-14, UI-RNA-40

UI-WA-73 holds in every walk of the web and React Native gates (UI-RNA-14, UI-RNA-40): a story, a modal story (also before focus reaches its judged area, UI-WA-61), a `dialog`, and a screen walked from the document start or in place (UI-WA-69), also when the control is the element the walk starts on (UI-WA-70). Each press inside the control counts towards the cap of 200 presses of UI-WA-9.

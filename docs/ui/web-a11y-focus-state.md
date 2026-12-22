### UI-WA-57 — In a state that emulates focus the web accessibility gate does not report a focus that is not visible
- **kind:** req
- **depends:** UI-PAL-31, UI-WA-2, UI-WA-9, UI-WA-10, UI-WA-11, UI-WA-16, UI-WEB-267

For the story of a state that carries `emulatesFocus` (UI-PAL-31) the gate skips the comparison behind `KEYBOARD-FOCUS-NOT-VISIBLE` (UI-WA-10) for every control of the story; so it does for a combination story (UI-WEB-267) that holds such a state. Such a story paints its ring whether or not a control has focus, so the two captures can be equal where nothing is wrong.
Nothing else changes: the story is walked, reachability, focus trap and the axe rules are judged as before (UI-WA-9, UI-WA-11), and every other state of the element is judged in full. A screen is judged as before, and so is an element that sets the key on no state.
The gate does not check that the story paints a focus look: the key is trusted.

### UI-WA-58 — The React Native accessibility gate treats a state that emulates focus as the web gate does
- **kind:** req
- **depends:** UI-WA-57, UI-PAL-31, UI-RNA-4, UI-RNA-5, UI-RNA-14

`ui-react-native-a11y` applies `emulatesFocus` (UI-PAL-31) to its state stories by the rule of UI-WA-57, through the engine it shares with the web layer (UI-RNA-4).

### UI-WA-59 — The instructions of the Designer and of the Coder say when to set `emulatesFocus`
- **kind:** req
- **depends:** UI-PAL-31, UI-PAL-32, UI-WA-57, UI-WA-58

The texts that the Designer and the Coder get say that a state sets `emulatesFocus` (UI-PAL-31) when its sample and story paint the focus look by a class or other static styling and not by real focus, so that the look is there with and without focus.
They say that the key is never set on a state whose look comes from real focus, never set to silence a finding for a control that shows no focus, and cannot stand on every state with a visual of an element (UI-PAL-32).

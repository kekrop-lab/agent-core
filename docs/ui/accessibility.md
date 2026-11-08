### UI-A11Y-1 — `stack/ui/accessibility.md` holds the binding accessibility minimum, stack-neutral, each rule under a stable anchor
- **kind:** req
- **depends:** UI-LAY-1, UI-A11Y-2, UI-A11Y-3, UI-A11Y-4, UI-A11Y-5, UI-A11Y-6, UI-A11Y-7, UI-A11Y-8

The layer ships the topic file `stack/ui/accessibility.md`. It states the accessibility minimum, one section per rule, under the stable anchors `wcag-aa`, `keyboard`, `focus-visible`, `reduced-motion`, `colour-not-sole-carrier` and `accessible-names`, and the section `scope` for what the file leaves to the platform layers.
The rules hold for the web and for React Native alike, so the file names no framework, platform API or file kind.

### UI-A11Y-2 — WCAG 2.2 level AA is the binding bar for the product of every consumer of the UI layers
- **kind:** req
- **depends:** UI-A11Y-1, UI-A11Y-9

The topic file's anchor `wcag-aa` states that WCAG 2.2 level AA is the bar the product meets. The bar is binding, not orientation: the owner's decision applies it to every consumer of the UI layers, and a rule of the file that is not met is a defect, not a matter of taste.
The Designer draws to it, the Coder implements to it, the Reviewer checks against it and QA verifies it, each by the routing of UI-A11Y-9.

### UI-A11Y-3 — Every action is operable by keyboard alone, in a logical focus order and with no focus trap
- **kind:** req
- **depends:** UI-A11Y-1

The topic file's anchor `keyboard` states that, on a platform with a keyboard, every action can be reached and performed by keyboard alone. The focus order follows the logical order of the screen, and focus never gets stuck: whatever takes focus can be left by keyboard.

### UI-A11Y-4 — Focus is always visible
- **kind:** req
- **depends:** UI-A11Y-1

The topic file's anchor `focus-visible` states that the element holding focus is visibly marked in every state that can take focus, so the user always sees where the keyboard acts.

### UI-A11Y-5 — The platform's reduced-motion setting is honoured, consistently with the smoothness principle
- **kind:** req
- **depends:** UI-A11Y-1, UI-IFC-6

The topic file's anchor `reduced-motion` states that, with the platform's reduced-motion setting on, animation is off. It is the same requirement as the smoothness principle UI-IFC-6, here as a binding accessibility rule.

### UI-A11Y-6 — Colour is never the only carrier of information
- **kind:** req
- **depends:** UI-A11Y-1

The topic file's anchor `colour-not-sole-carrier` states that whatever colour conveys (a state, an error, a selection, a status) is also conveyed another way, such as text, a shape or an icon.

### UI-A11Y-7 — Every icon-only control has an accessible name
- **kind:** req
- **depends:** UI-A11Y-1

The topic file's anchor `accessible-names` states that a control that shows an icon and no text still has a name that assistive technology announces.

### UI-A11Y-8 — The accessibility file names no stack-specific mechanic
- **kind:** req
- **depends:** UI-A11Y-1

The topic file's section `scope` states that the mechanics of a platform (a gate, a platform accessibility API, a test tool) are not in it: they belong to the platform layers, which meet the rules of the file in their own terms.
The file writes no framework, platform API, tool name or code in its rules, so a rule stays true on every platform.

### UI-A11Y-9 — `stack/ui/index.md` routes the accessibility file to the designer, coder, reviewer and qa roles
- **kind:** req
- **depends:** UI-A11Y-1, UI-A11Y-2, UI-LAY-1

The index has one row per role for `accessibility.md`, each with an on-demand `when` trigger: `designer`, when drawing a mockup; `coder`, when implementing or changing a screen or a component; `reviewer`, when the diff touches the interface of the product; `qa`, when verifying the behaviour of an interface.
The routing of the file to all four roles is what makes the bar of UI-A11Y-2 binding on each of them.

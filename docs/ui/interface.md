### UI-IFC-1 — `stack/ui/interface.md` holds eight interface principles A1 to A8, stack-neutral, each under a stable anchor
- **kind:** req
- **depends:** UI-LAY-1, UI-DSG-1

The layer ships the topic file `stack/ui/interface.md`. It states eight principles, one section each, under the stable anchors `a1-stability`, `a2-waiting`, `a3-feedback`, `a4-no-platform-artefacts`, `a5-smoothness`, `a6-current-solutions`, `a7-beautiful-and-current` and `a8-one-character`.
The principles hold for the web and for React Native alike, so the file names no framework, platform or file kind. Its wording is the owner's agreed text, with nothing added and nothing dropped.

### UI-IFC-2 — A1 Stability: an interaction never shifts the layout, and the space for what can appear is reserved in advance
- **kind:** req
- **depends:** UI-IFC-1

An interaction never shifts the layout: a change of state or locale, an appearing message or an appearing indicator changes no element's width and moves no container. Space for what can appear is reserved in advance. A message that appears about an element takes the place of the text already shown for that element and adds no space beside or below it. Each element has one reserved slot, sized for the longest single thing it can show, never for the sum of the things it can show; messages are written to fit the slot, and the slot does not grow to fit them.
The screens of one flow share one frame: the same width and the same anchor on the page, in every locale.

### UI-IFC-3 — A2 Waiting: a fast action shows no indicator, a slow one shows the agreed indicator after a short delay and keeps it visible once shown
- **kind:** req
- **depends:** UI-IFC-1

A fast action completes with no intermediate indicator. A slow one shows the indicator agreed in the design.
The indicator appears after a short delay and, once shown, does not vanish at once, so it never flickers.

### UI-IFC-4 — A3 Timely feedback: every action gets a visible response at once, and an error waits for the end of the input and goes when its cause is removed
- **kind:** req
- **depends:** UI-IFC-1

Every action gets a visible response at once: hover, press, focus, disabled.
An error is not shown before the user has finished the input, and disappears as soon as its cause is removed.

### UI-IFC-5 — A4 No platform artefacts: a screen looks finished
- **kind:** req
- **depends:** UI-IFC-1

A screen looks finished: no default browser margins, no empty strips, no system control styles, no bare elements.

### UI-IFC-6 — A5 Smoothness: transitions are short and soft, motion explains a change, and the platform's reduce-motion setting turns animation off
- **kind:** req
- **depends:** UI-IFC-1

Transitions are short and soft. Motion helps to see what changed; it does not decorate.
With the platform's reduce-motion setting on, animation is off.

### UI-IFC-7 — A6 Current solutions: where a task has a commonly accepted current solution, it is used rather than an outdated one
- **kind:** req
- **depends:** UI-IFC-1

Where a task has a commonly accepted current solution, it is used rather than an outdated one.

### UI-IFC-8 — A7 Beautiful and current is a list of orientation points: room, typography, colour, one primary action, soft depth, icons, empty state, palettes
- **kind:** req
- **depends:** UI-IFC-1

Room: one spacing scale, neither crowded nor sparse; the density is the project's choice, recorded in the Designer's project patterns and in the project's spacing tokens. Typography: one or two typefaces, hierarchy by size and weight. Colour: a neutral base and one accent, the accent for the primary action.
One primary action per screen stands out; the rest are secondary. Soft depth: thin shadows and borders, one set of corner radii. Icons come from one set and are of one weight.
An empty state tells the user what to do. Each palette of the project (light, dark) looks finished, not recoloured.

### UI-IFC-9 — A8 One character: every screen looks like one product, and the Designer proposes a distinct style
- **kind:** req
- **depends:** UI-IFC-1

Every screen looks like one product. The Designer proposes a distinct style, not a neutral template; when in doubt, two or three options go to the user.

### UI-IFC-10 — The Designer, the Coder, the Reviewer and QA read the topic file through rows of the layer's index
- **kind:** req
- **depends:** UI-IFC-1, UI-DSG-2, UI-IFC-14, UI-IFC-15

`stack/ui/index.md` has a row for the role `designer` naming `interface.md`, read when drawing a mockup, and a row for the role `coder` naming `interface.md`, read when implementing a screen or the interaction behaviour of a component. It has also a row for `reviewer` (UI-IFC-14) and a row for `qa` (UI-IFC-15) naming `interface.md`.
The Designer's skill carries no pointer to `interface.md`: the index row is the only route, so the Designer core stays within its size budget.

### UI-IFC-11 — Design review checks A1 as one checklist item across the whole state matrix
- **kind:** req
- **depends:** UI-IFC-2, UI-DSG-24

The checklist of `design.md#review-diff` has one item for A1 Stability. It is checked across the state matrix: every state, every locale and every breakpoint. A failure of it is an ordinary inline finding like any other item of that checklist.
No other item of the checklist is changed by the interface principles.

### UI-IFC-12 — A2 to A8 are orientation for the Designer and raise no review finding
- **kind:** req
- **depends:** UI-IFC-3, UI-IFC-4, UI-IFC-5, UI-IFC-6, UI-IFC-7, UI-IFC-8, UI-IFC-9, UI-IFC-11

Only A1 is binding in review. The topic file says that A2 to A8 are orientation for the Designer, and a Reviewer raises no finding against them, because a judgement of taste is not a review item.

### UI-IFC-13 — The layer writes no number and no narrow example into the principles
- **kind:** req
- **depends:** UI-IFC-1

No delay, duration or size appears in the principles: such values are decided in the design of each project. No narrow example appears either (a password-field toggle, the moment a field is validated, a page frame, a build version), so a principle stays general.

### UI-IFC-14 — The `reviewer` reads `interface.md` when the diff implements a screen or the interaction behaviour of a component, and A1 binds in a code merge request
- **kind:** req
- **depends:** UI-IFC-2, UI-IFC-11, UI-IFC-12

`stack/ui/index.md` has a row for `reviewer` naming `interface.md`, read when the diff implements a screen or the interaction behaviour of a component. It names `interface.md#a1-stability`, which is binding in a code merge request as it is in a design merge request (UI-IFC-11): the Reviewer checks that an interaction in the diff shifts no layout and that space for what can appear is reserved: a message takes the place of the text already shown for its element, each element has one slot sized for the longest single thing it can show, and messages are written to fit it.
A2 to A8 stay orientation and raise no finding (UI-IFC-12). The row's `when` is non-empty.

### UI-IFC-15 — The `qa` reads `interface.md` when verifying the behaviour of an interface, and measures A1 in every state and locale
- **kind:** req
- **depends:** UI-IFC-2, UI-IFC-12

`stack/ui/index.md` has a row for `qa` naming `interface.md`, read when verifying the behaviour of an interface. It names `interface.md#a1-stability`, which is binding: QA measures that a change of state or locale, an appearing message or an appearing indicator changes no element's width and moves no container. A2 to A8 are orientation and raise no finding (UI-IFC-12). The row's `when` is non-empty.

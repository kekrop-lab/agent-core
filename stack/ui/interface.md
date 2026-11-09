# UI Layer — Interface Principles

Eight principles for the interface of a project, stack-neutral, so they hold for every UI platform. The Designer draws toward them and the Coder keeps them when implementing a screen or the interaction behaviour of a component. Only A1 is binding: design review checks it (`design.md#review-diff`). A2 to A8 are orientation for the Designer, and a Reviewer raises no finding against them, because a judgement of taste is not a review item. No delay, duration or size is written here: such values are decided in the design of each project.

<!-- id: a1-stability -->
## A1. Stability (binding)

An interaction never shifts the layout: a change of state or locale, an appearing message or an appearing indicator changes no element's width and moves no container. Space for what can appear is reserved in advance. A message that appears about an element takes the place of the text already shown for that element and adds no space beside or below it. Each element has one reserved slot, sized for the longest single thing it can show, never for the sum of the things it can show; messages are written to fit the slot, and the slot does not grow to fit them.
The screens of one flow share one frame: the same width and the same anchor on the page, in every locale.

<!-- id: a2-waiting -->
## A2. Waiting

A fast action completes with no intermediate indicator. A slow one shows the indicator agreed in the design.
The indicator appears after a short delay and, once shown, does not vanish at once, so it never flickers.

<!-- id: a3-feedback -->
## A3. Timely feedback

Every action gets a visible response at once: hover, press, focus, disabled.
An error is not shown before the user has finished the input, and disappears as soon as its cause is removed.

<!-- id: a4-no-platform-artefacts -->
## A4. No platform artefacts

A screen looks finished: no default browser margins, no empty strips, no system control styles, no bare elements.

<!-- id: a5-smoothness -->
## A5. Smoothness

Transitions are short and soft. Motion helps to see what changed; it does not decorate.
With the platform's reduce-motion setting on, animation is off.

<!-- id: a6-current-solutions -->
## A6. Current solutions

Where a task has a commonly accepted current solution, it is used rather than an outdated one.

<!-- id: a7-beautiful-and-current -->
## A7. Beautiful and current (orientation)

* Room: one spacing scale, neither crowded nor sparse; the density is the project's choice, recorded in the Designer's project patterns and in the project's spacing tokens.
* Typography: one or two typefaces, hierarchy by size and weight.
* Colour: a neutral base and one accent, the accent for the primary action.
* One primary action per screen stands out; the rest are secondary.
* Soft depth: thin shadows and borders, one set of corner radii.
* Icons come from one set and are of one weight.
* An empty state tells the user what to do.
* Each palette of the project (light, dark) looks finished, not recoloured.

<!-- id: a8-one-character -->
## A8. One character

Every screen looks like one product. The Designer proposes a distinct style, not a neutral template; when in doubt, two or three options go to the user.

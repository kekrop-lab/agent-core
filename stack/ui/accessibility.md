# UI Layer — Accessibility

The binding accessibility minimum for the product of every consumer of the UI layers, stack-neutral, so it holds on every UI platform. The Designer draws to it, the Coder implements to it, the Reviewer checks against it and QA verifies it. A rule of this file that is not met is a defect, not a matter of taste.

<!-- id: wcag-aa -->
## WCAG 2.2 level AA

WCAG 2.2 level AA is the bar the product meets. The rules below are the minimum that makes the bar concrete; they do not replace it.

<!-- id: keyboard -->
## Keyboard

On a platform with a keyboard, every action can be reached and performed by keyboard alone. The focus order follows the logical order of the screen, and focus never gets stuck: whatever takes focus can be left by keyboard.

<!-- id: focus-visible -->
## Focus is visible

The element holding focus is visibly marked in every state that can take focus, so the user always sees where the keyboard acts.

<!-- id: reduced-motion -->
## Reduced motion

With the platform's reduced-motion setting on, animation is off. This is the same requirement as the smoothness principle in `interface.md#a5-smoothness`, here as a binding rule.

<!-- id: colour-not-sole-carrier -->
## Colour is never the only carrier

Whatever colour conveys (a state, an error, a selection, a status) is also conveyed another way, such as text, a shape or an icon.

<!-- id: accessible-names -->
## Accessible names

A control that shows an icon and no text still has a name that assistive technology announces.

<!-- id: scope -->
## Scope

The mechanics of a platform (a gate, a platform accessibility API, a test tool) are not in this file: they belong to the platform layers, which meet these rules in their own terms. The rules here name no framework, API or tool, so each stays true on every platform.

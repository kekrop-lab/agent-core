# UI Layer — Screens

What a screen is and what it may hold, stack-neutral, so it holds for every UI platform. The Coder keeps these rules when implementing a screen; the Designer's side is in `design.md#mockup`.

<!-- id: screens -->
## Screens

A screen is what a route opens. It owns the state logic (what to show when) and layout-only markup, built from the allowed containers its platform layer lists. Its layout lives in the screen stylesheet under `screenStyles` (`palette.md#project-config`), written by the Designer.

* A screen has no text of its own, not even a plain paragraph, and no heading, paragraph, button, input or icon of its own. Every such thing is a palette element, and text reaches it through the element's text slots.
* A palette element is screen-agnostic: no screen is named in its ID or its spec, and it could stand on another screen. A thing only one screen needs still becomes an element of that kind, named for what it is.

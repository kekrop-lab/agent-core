# UI Layer — Screens

What a screen is and what it may hold, stack-neutral, so it holds for every UI platform. The Coder keeps these rules when implementing a screen; the Designer's side is in `design.md#mockup`.

`src/` and `design/` paths are read from the application root (`appRoot`).

<!-- id: screens -->
## Screens

A screen is what a route opens. It owns the state logic (what to show when) and layout-only markup, built from the allowed containers its platform layer lists, and it is built only from blocks (UI-STR-5). Its layout lives in the stylesheet in the `design/` subfolder of its folder, written by the Designer (UI-STP-10, UI-DSG-40). It never embeds another screen: the entity that contains screens is the layout (UI-STR-6).

* A screen has no text of its own, not even a plain paragraph, and no heading, paragraph, button, input or icon of its own. Every such thing comes from a block, and text reaches it through the text slots of the elements the block is built from (UI-DSG-38).
* A screen is described by its passport, `design/<screen>.json` of its folder: `level`, `route`, `layout`, `builtFrom` and the page-level `states` (UI-STP-6). The screen names its layout by the folder name of the layout (UI-STR-6). The page-level states, such as loading, not found and no access, are named by look (UI-STR-13).
* The Coder never writes inside `design/`. A screen folder without a `design/` subfolder and a passport fails the merge gate (UI-STR-11).
* A palette element is screen-agnostic: no screen is named in its ID or its spec, and it could stand on another screen. A thing only one screen needs still becomes an element of that kind, named for what it is.

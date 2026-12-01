### UI-STR-1 — A UI entity is at exactly one of four levels: base element, block, screen or layout
- **kind:** info
- **depends:** UI-LAY-1, UI-STR-2, UI-STR-4, UI-STR-5, UI-STR-6, UI-STR-8, UI-STP-3

The four levels are the base element (UI-STR-2), the block (UI-STR-4), the screen (UI-STR-5) and the layout (UI-STR-6). An entity is one unit of the model at one level; the name of its folder is its name (UI-STR-8).
The palette is the set of base elements and blocks, the entities that carry a `DS-` ID (UI-STP-3). Screens and layouts are not palette elements.
Each level has one answer to where a look lives: base elements paint, blocks lay out, screens and layouts lay out the page.

### UI-STR-2 — A base element has its own look and contains no other palette element
- **kind:** info
- **depends:** UI-STR-1

A base element has its own look: it carries the paint styles. It contains no other palette element at all, not even the palette Button, Text or Icon element: it never uses another entity of the palette as a part.
It may have internal markup of its own, for example the label, the input and the hint of a field. That markup includes the affordances of the element's own control, drawn by the element itself and styled from design tokens only: the increment and decrement marks of a number field, the remove mark of a chip, the retry link of an error state. An affordance of the control is part of the element and is never left as an empty slot for a block to fill with another palette element. What belongs next to such an element is not part of it: the checklist of password rules shown beside a password field is another entity, never a part of the password field.

### UI-STR-3 — A base element that shows an icon takes the icon name as an input and draws the glyph itself
- **kind:** info
- **depends:** UI-STR-2

The icon is internal markup of the base element (UI-STR-2): the element draws the glyph itself, chosen by the icon name it receives. It never contains the palette Icon element.

### UI-STR-4 — A block is built from base elements and other blocks and has layout only, no look of its own
- **kind:** info
- **depends:** UI-STR-1, UI-STR-2, UI-DSG-40, UI-STR-18

A block is built from base elements, from other blocks, or from both. It has no look of its own: its styles are layout properties and token values only (UI-DSG-40).
A block may consist of a single element: the block then gives that element a meaning and fixed parameters. A media row built from an image, a text, a muted text and an icon is a block, and a media list built from many media rows is a block.
Two similar blocks in different features are allowed when their data or context differ; two identical blocks are a duplicate.
A block whose template uses no base element and no block is a layout block (UI-STR-18).

### UI-STR-5 — A screen is what a route opens, is built only from blocks, and never embeds another screen
- **kind:** info
- **depends:** UI-STR-1, UI-STR-4, UI-DSG-38, UI-STR-6

A screen is what a route opens. It holds the state logic of the page (which entities to show, and the page-level states such as loading, not found and no access) and layout only. It is built only from blocks (UI-STR-4).
A screen never embeds another screen: the entity that contains screens is the layout (UI-STR-6).

### UI-STR-6 — A layout is a screen that contains screens, is a plain entity, and each screen names its layout by folder name
- **kind:** info
- **depends:** UI-STR-1, UI-STR-5, UI-STL-3, UI-STL-4, UI-STP-6, UI-STP-7, UI-STR-16

A layout is the frame of the application around its screens, for example a header, notices, a footer and the slot into which a screen is placed. A project may have several layouts.
A layout is an entity like any other: it lies in the layouts path of its layer (UI-STL-3, UI-STL-4) and is found by its `design/` subfolder (UI-STR-16). A screen names its layout by the folder name of the layout (UI-STP-6). No configuration key declares layouts.

### UI-STR-7 — A base element is presentational and imports no core, a block may bind to an entity by id through the core store, and no block calls HTTP
- **kind:** info
- **depends:** UI-STR-2, UI-STR-4

A base element has inputs and outputs only, and imports nothing from `core`. Binding is optional for a block: a bound block reads the entity from the core store as a signal and sends commands to the store, and may import `core` for that and for nothing else, wherever it lies, in the palette or in a feature.
A block never calls HTTP, never imports an adapter, knows no route and decides no permission; those belong to the layers behind the store and to the screen. No block of the palette imports a feature or the application shell.

### UI-STR-8 — An entity is one folder holding its code and a `design/` subfolder, and the `design/` subfolder is the Designer's alone
- **kind:** info
- **depends:** UI-STR-1, UI-STR-9, UI-STP-10, UI-STP-11, UI-DSG-1, UI-DSG-6

An entity is one folder: its code, its test and its story lie side by side in it, and `design/` is its subfolder. The name of the folder is the name of the entity.
Everything outside `design/` is the Coder's; everything inside it is the Designer's, and the write boundaries of the roles are drawn by this subfolder (UI-DSG-6). The Coder never writes inside `design/`, and the Designer never writes outside it except in the global design files (UI-STR-9).
What `design/` holds is stated in UI-STP-10 and UI-STP-11.

### UI-STR-9 — The files common to the whole application stay global and are not part of any entity folder
- **kind:** info
- **depends:** UI-STR-8, UI-DSG-44

The source of the design tokens, the global base stylesheets and the generated tokens stylesheet are global design files: they lie outside every entity folder, and the Designer owns them as before (UI-DSG-44).

### UI-STR-10 — Groups are folders: base elements are grouped by control type, blocks by domain, and the group names are the project's
- **kind:** info
- **depends:** UI-STR-1, UI-STR-8

An entity belongs to one group, the folder that holds its entity folder, so that no entity is in two groups. The group of a base element is its control type; the group of a block is its domain.
The group names are the project's choice. A screen and a layout have no group.

### UI-STR-11 — Design comes first: code without a `design/` subfolder fails the merge gate
- **kind:** info
- **depends:** UI-STR-8, UI-STP-1

The `design/` subfolder of an entity comes before its code. A merge request that adds an entity folder with code and no `design/` subfolder with a passport (UI-STP-1) fails the merge gate.

### UI-STR-12 — A `design/` subfolder with no code fails the release when a screen that has code reaches it, otherwise the release report lists it as designed, not implemented
- **kind:** info
- **depends:** UI-STR-11, UI-STP-5, UI-STP-6, UI-STP-7

At the release checkpoint a base element, a block or a layout that has a `design/` subfolder and no code fails the release when it is reachable from a screen that has code: through the `layout` of the screen, the `builtFrom` of a screen or a block, and the `blocks` of a layout slot (UI-STP-5 to UI-STP-7), followed recursively. A base element is reached through the `builtFrom` of a block.
An entity that no screen with code reaches does not fail the release: the release report lists it as "designed, not implemented". So a screen that is designed and not yet implemented is listed with its parts that have no code, and the release passes.

### UI-STR-13 — States and variants are named by look, not by data, at every level
- **kind:** info
- **depends:** UI-STR-1

A state or a variant name says how the entity looks (`grouped`, `with-clear`, one `cap`), never which sample data the sample shows (`users-cap` and `orders-cap` are one `cap`).
A state that differs only in sample data is a duplicate of another state and is deleted.

### UI-STR-14 — A block may name a state by its own data, as `empty` for a block with no items
- **kind:** info
- **depends:** UI-STR-4, UI-STR-13

The exception to UI-STR-13 is a block whose states follow what it shows: `empty` is the state of a list with no items. A state name taken from the block's own data names a different look of the block, not a different sample.

### UI-STR-15 — `extends` stays within one level: base to base, block to block, screen to screen, and across levels it is forbidden
- **kind:** req
- **depends:** UI-STR-1, UI-PAL-10, UI-STP-9

A base passport extends only a base passport, a block passport only a block passport, and a screen passport only a screen passport. An extension across levels, for example a block extending a base element, is an error.
A layout passport has no `extends`. The spelling of the value per level is UI-STP-9.

### UI-STR-16 — An entity is found by its `design/` subfolder with a passport, and its level is stated twice, by the passport and by the path, which must agree
- **kind:** req
- **depends:** UI-STR-8, UI-STP-1, UI-STP-2, UI-STL-1, UI-STL-4

A tool finds the entities by walking the source tree for a folder named `design` that holds the passport of its parent folder (UI-STP-1). No configuration key lists where the entities lie.
The level of an entity is the `level` key of its passport (UI-STP-2) and also the level that the path of its folder gives in the layer's paths (UI-STL-1 to UI-STL-4). A tool compares the two, and a mismatch is an error.

### UI-STR-17 — The per-entity layout is the only layout the tools and rules support, and a tool that finds a directory of another layout fails naming the migration section
- **kind:** req
- **depends:** UI-STR-8, UI-STR-16

The tools and the rules read the per-entity layout alone (UI-STR-8, UI-STR-16) and read no other layout next to it: not `design/palette`, `design/samples` or `design/style/screens` at the design root, and not, in an Angular project, `src/features/<feature>/pages/`, `src/features/<feature>/components/` or a group folder directly under `src/ui/` other than `base/` and `blocks/`.
A tool that finds one of these directories stops with an error that names the section "Migrating from the old layout" of `stack/ui/README.md`, and never reports a result with no entities in its place. The release names that migration as an adoption step.

### UI-STR-18 — A layout block is a block whose template only arranges the content projected into it and paints nothing, so its `builtFrom` is empty
- **kind:** info
- **depends:** UI-STR-2, UI-STR-4, UI-STP-5, UI-SCK-12

A layout block uses no base element and no block: its template only arranges the children a caller projects into it, and it paints nothing. A stack, a cluster and a grid are layout blocks. It has no parts of its own, so its `builtFrom` is empty (UI-STP-5) and the `built-from` check accepts it (UI-SCK-12).
The arrangement of content inside the slot of a base element is the job of a layout block, because a base element never styles the markup a caller puts into it.

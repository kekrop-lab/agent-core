### UI-BRD-77 — The optional key `boardWidths` of `.claude/ui-web.json` and `.claude/ui-react-native.json` lists the widths of the board's width switch for that platform
- **kind:** req
- **depends:** UI-BRD-9, UI-BRD-33, UI-BRD-36, UI-WEB-3, UI-RN-3

`boardWidths` is a non-empty list of distinct positive integers, in CSS pixels in `.claude/ui-web.json` and in points in `.claude/ui-react-native.json`; the order of the list is the order of the choices. The key is read by `ui-board.cjs build` only, next to `viewport` (UI-BRD-33); no other script reads it, and it has no default.
A `boardWidths` of another shape (not a list, an empty list, a duplicate, or an item that is not a positive integer) is a usage error: `build` exits 2 with one message on standard error that names the file and the key `boardWidths`, and writes nothing, as UI-BRD-36 says for `viewport`.
The key of one file applies to the entities of that file's platform only (UI-BRD-9); a file without the key leaves the pages of its platform as UI-BRD-33 describes them.

### UI-BRD-78 — With `boardWidths` set for a platform, the page of every entity of that platform has a width switch offering exactly the listed widths
- **kind:** req
- **depends:** UI-BRD-1, UI-BRD-9, UI-BRD-33, UI-BRD-77

The pages of a base element, a block, a screen and a layout whose platform (UI-BRD-9) has the key each carry, next to the state switcher, a width switch with one choice per listed width and no other width of the two of UI-BRD-33: the switch of a screen or a layout no longer offers the width of the other platform.
The pages of the other platform follow that platform's own file: a platform with no key keeps the page it has today, so a base element or a block page of it has no width switch.
An entity with one state has the switch too; the switch does not depend on the number of states.
The platform of a page is that of its first web or React Native state (UI-BRD-9). With the key, the panels of a screen carry no `data-platform` attribute.

### UI-BRD-79 — A base element or a block opens at "page width", which is today's rendering; a screen or a layout opens at the `viewport` width of its platform
- **kind:** req
- **depends:** UI-BRD-9, UI-BRD-33, UI-BRD-77, UI-BRD-78

With `boardWidths` set, the switch of a base element or a block has the choice "page width" besides the listed widths, and the page opens on it: the frame is sized as it is without the key, by the width its sample or story gives it. The switch of a screen or a layout has no such choice and the page opens at the `viewport` width of its platform, read with the default of its layer (UI-BRD-33).
When that `viewport` width is not among the listed ones, the switch of a screen or a layout offers it as a further choice, first, so the opening width can be chosen again.

### UI-BRD-80 — The chosen width is the width of the frame of the selected state, unscaled and in place, in the iframe the board already uses
- **kind:** req
- **depends:** UI-BRD-5, UI-BRD-7, UI-BRD-13, UI-BRD-33, UI-BRD-35, UI-BRD-78, UI-BRD-79, UI-BRD-100

A listed width sets the width of the frame of the selected state to that number of pixels, with no scaling, and "page width" gives the frame back the width it has when the page opens. The switch changes the width in place and keeps the selected state, a screen composed in its layout (UI-BRD-13) included. The chosen width applies to the frames of every state panel of the page, the hidden ones included, so a state selected later already has it. A frame that has loaded keeps its page and is resized in place (UI-BRD-100).
The frame stays the iframe of UI-BRD-5, so the viewport of the page inside it is the frame width: a media query of the page and a container query on its elements answer to the chosen width, and the height of the frame follows the page at that width (UI-BRD-35).

### UI-BRD-81 — The selected width lives in a script of the page, never in the HTML, so two builds of the same tree stay byte-identical
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-32, UI-BRD-33, UI-BRD-47, UI-BRD-78, UI-BRD-82

The listed widths and the opening width are written into the page as data of the switch, and the two config files are part of the input tree (UI-BRD-47); the width chosen in the browser is state of a script, as the selected state is, and is written into no file (UI-BRD-32, UI-BRD-16).
Every page carries the page script of UI-BRD-32, the same bytes on every page and not changed by the key; a page of a platform with `boardWidths` carries after it a second, small width script that holds the selected width. A page of a platform without the key has no width script, which keeps UI-BRD-82.
Two builds of the same input, with the same `boardWidths`, are byte-identical (UI-BRD-16).

### UI-BRD-82 — Without `boardWidths` the board is built exactly as before
- **kind:** req
- **depends:** UI-BRD-16, UI-BRD-33, UI-BRD-77

When neither `.claude/ui-web.json` nor `.claude/ui-react-native.json` has the key, every page of the board is the page of UI-BRD-33 as it was before the key existed: the two-width switch on a screen and a layout, no switch on a base element or a block, and the same bytes for the same input.
With the key in one file only, the pages of the other platform are unchanged in the same way.

### UI-BRD-83 — The width switch is a view of the board only: the baselines and the screenshot comparison do not read `boardWidths`
- **kind:** req
- **depends:** UI-BRD-77, UI-WEB-3, UI-RN-3, UI-WEB-281

The screenshot jobs and their baselines (UI-WEB-3, UI-RN-3 `viewport`) take the size of the shot from `viewport` and from nothing the board reads. The widths at which a web screen or layout is compared come from the separate key `screenWidths` (UI-WEB-281), never from `boardWidths`. Setting, changing or removing `boardWidths` changes no baseline, no screenshot comparison and no accessibility result.

### UI-BRD-84 — A story that pins its own width does not respond to the width switch
- **kind:** req
- **depends:** UI-BRD-24, UI-BRD-80

The board sets the width of the frame only (UI-BRD-80). A story that gives its own root a fixed width, in a parameter, a decorator or a style, keeps that width inside the frame at every choice of the switch, so a responsive element shows no difference between the widths. A story that must respond leaves its width to the frame.

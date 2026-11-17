### UI-WEB-74 — The classes an element owns are the class names in its state samples on nodes whose nearest `data-ds` ancestor-or-self is its own root
- **kind:** req
- **depends:** UI-WEB-70, UI-PAL-6, UI-PAL-9

The classes owned by an element E are the class names in E's state samples (the `sample` of each of the `states` of its spec, UI-PAL-6) on the nodes whose nearest `data-ds` ancestor-or-self is the root of E.
A class on a node under a nested `data-ds="<other ID>"` root belongs to that other element and not to E.

### UI-WEB-75 — A selector in an element stylesheet that uses a class owned by another element and not by itself is a finding that names the stylesheet, the selector, the class and the owner
- **kind:** req
- **depends:** UI-WEB-69, UI-WEB-70, UI-WEB-74

A check of UI-WEB-70 reports a finding for a selector in a stylesheet of element E (the `styles` of its spec, UI-WEB-69) that uses a class owned by another element and not owned by E (UI-WEB-74). The finding names E's stylesheet, the selector, the class and the owning element.
Example: `.sheet-block .chip` in the stylesheet of `DS-SHEET-BLOCK`, where `.chip` is owned by `DS-CHIP` only.

### UI-WEB-76 — A class owned by both elements and a class owned by no element are not findings of the check
- **kind:** req
- **depends:** UI-WEB-75

A class owned by both E and another element, such as a shared state class like `.is-active`, is not a finding. A class owned by no element is not a finding of this check.

### UI-WEB-77 — A class inside `:is()`, `:where()`, `:not()` or `:has()` and a class inside `@media`, `@container` or `@supports` counts like any other class in a selector
- **kind:** req
- **depends:** UI-WEB-75

A class inside the pseudo-class functions `:is()`, `:where()`, `:not()` and `:has()`, and a class in a selector inside a `@media`, `@container` or `@supports` block, is checked by UI-WEB-75 like a class in a plain selector.

### UI-WEB-78 — The global stylesheets and the `*.inline.css` copies are not checked for class ownership
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-73, UI-WEB-55

The global stylesheets (the `tokens` file and the stylesheets named under `globalBase`, UI-WEB-73) are not checked. Nor are the generated `*.inline.css` copies (UI-WEB-55).

### UI-WEB-79 — A change to a sample or to an element stylesheet triggers the class-ownership check
- **kind:** req
- **depends:** UI-WEB-75, UI-AFF-14, UI-AFF-23

The affected-component selection (`ui-affected`) triggers the class-ownership check when a sample or an element stylesheet changes. A changed `*.inline.css` copy is judged as its source stylesheet (UI-AFF-23).

### UI-WEB-80 — A stylesheet or sample that cannot be parsed, and a pointer to a missing file, is a finding that names the file and exits 1; a config error exits 2
- **kind:** req
- **depends:** UI-WEB-75, UI-PAL-9, UI-WEB-3

A stylesheet or a sample that the parser rejects, and a `styles` or `sample` pointer to a missing file, is a finding that names the file. It is never a silent pass, and the check exits 1.
A config error exits 2, as the sibling scripts of the layer do.

### UI-WEB-83 — Every element stylesheet holds all its style rules inside one top-level `@scope ([data-ds="<ID>"], [data-ds^="<ID>@"]) to ([data-ds])` block
- **kind:** req
- **depends:** UI-ANG-52, UI-WEB-69, UI-WEB-70

A stylesheet of element E (the `styles` of its spec, UI-WEB-69) holds all its style rules inside exactly one top-level block `@scope ([data-ds="<E's ID>"], [data-ds^="<E's ID>@"]) to ([data-ds]) { ... }`. The root is a selector list of exactly these two selectors in this order, the exact match first and the prefix match second, both with double quotes; whitespace inside the parentheses and around the comma is not significant, everything else is. The root matches both the component tag `<E's ID>` and the Designer's versioned tag `<E's ID>@<version>`. Inside it, `:scope` is the root of E, and conditional at-rules (`@media`, `@container`, `@supports`) and CSS nesting are written inside the block.
The rules apply to the root of E and its subtree and stop at the root of any nested element, so they never reach the markup of another element. This holds with no framework style scoping (UI-ANG-52) and identically in the application, the samples and the mockups.

### UI-WEB-84 — Outside the `@scope` block of an element stylesheet only at-rules without selectors are allowed
- **kind:** req
- **depends:** UI-WEB-83

Outside the block of UI-WEB-83 a stylesheet holds only at-rules without selectors: `@keyframes`, `@font-face` and `@property`.

### UI-WEB-85 — A stylesheet with no `@scope` block, with more than one, or with a nested `@scope` is a finding
- **kind:** req
- **depends:** UI-WEB-80, UI-WEB-83

The class-ownership check reports a finding for a stylesheet of an element that has no `@scope` block, for one that has more than one top-level `@scope` block, and for one that has a `@scope` nested in another rule. Each finding names the stylesheet and, where there is one, the at-rule and the line. The check exits 1, as in UI-WEB-80.

### UI-WEB-86 — A scope root other than the pair `[data-ds="<ID>"], [data-ds^="<ID>@"]` of the element, a missing or different limit than `to ([data-ds])`, and a style rule outside the block is a finding
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-80, UI-WEB-83, UI-WEB-84

The class-ownership check reports a finding for a stylesheet of element E whose scope root is other than the pair of UI-WEB-83, `[data-ds="<E's ID>"], [data-ds^="<E's ID>@"]`. Any other root is a finding, including: only one of the two selectors; the two in the other order; the pair wrapped in `:is(...)` or `:where(...)`; a third selector; another ID in either half; a prefix other than `<E's ID>@` (for example `^="<E's ID>"` without `@`); single quotes; `|=` or any other operator. The check also reports a stylesheet whose limit is missing or is other than `to ([data-ds])`, or that has a style rule outside the block (UI-WEB-84). Each finding names the stylesheet and, where there is one, the selector or at-rule and the line. The check exits 1, as in UI-WEB-80.
The ownership finding of UI-WEB-75 still applies to the selectors inside the block, unchanged.

### UI-WEB-87 — The stylelint run of the layer passes a correctly scoped stylesheet with no finding, and the generated `*.inline.css` copies keep the `@scope` block intact
- **kind:** req
- **depends:** UI-WEB-55, UI-WEB-83

`ui-web-stylelint` passes a stylesheet written as UI-WEB-83 describes with no finding: `@scope` is not reported as an unknown at-rule or in any similar way. The `*.inline.css` copies (UI-WEB-55) of such a stylesheet keep the `@scope` block intact.

### UI-WEB-88 — An application that uses the style layer targets browsers with CSS `@scope`; a browser without it drops the styles of an element entirely
- **kind:** info
- **depends:** UI-WEB-83

The layer requires CSS `@scope` (UI-WEB-83): Chrome 118, Safari 17.4 and Firefox 146 are the first versions that have it. A browser without `@scope` drops the styles of every element stylesheet entirely.

### UI-WEB-81 — The class-ownership check does not catch a `styles` pointer that is not a `.css` file, nor the names that stay global by nature
- **kind:** info
- **depends:** UI-WEB-70, UI-WEB-75, UI-WEB-84, UI-PAL-9

A `styles` pointer that is not a `.css` file is not read: UI-PAL-9 leaves the kind of file behind a pointer to the platform layer.
The names that stay global by nature, `@keyframes` and `@font-face` (UI-WEB-84), are not bounded by the `@scope` block. The screenshot comparison stays as the net for the rule of UI-WEB-70.

### UI-WEB-82 — The rule text of the style layer states the scope rule with an example, the browser floor, the class-ownership check as the enforcement of UI-WEB-70 and what it does not catch
- **kind:** req
- **depends:** UI-WEB-70, UI-WEB-81, UI-WEB-83, UI-WEB-88

The rule text in `stack/ui-web/style.md` states the scope rule of UI-WEB-83 with a short example and the browser floor of UI-WEB-88. It names the class-ownership check as the enforcement of the rule that an element stylesheet styles only the markup under its own root (UI-WEB-70), and states what the check does not catch: a `styles` pointer that is not a `.css` file and the names that stay global by nature (UI-WEB-81).

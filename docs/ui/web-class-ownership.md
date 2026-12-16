### UI-WEB-74 — The classes an element owns are the class names in its state samples on nodes whose nearest `data-ds` ancestor-or-self is its own root
- **kind:** req
- **depends:** UI-WEB-70, UI-PAL-6, UI-PAL-9

The classes owned by an element E are the class names in E's state samples (the `sample` of each of the `states` of its spec, UI-PAL-6) on the nodes whose nearest `data-ds` ancestor-or-self is the root of E.
A class on a node under a nested `data-ds="<other ID>"` root belongs to that other element and not to E.

### UI-WEB-101 — A derived element owns its own classes and every class owned by each element of its base chain; ownership flows down the chain, never up
- **kind:** req
- **depends:** UI-PAL-10, UI-PAL-12, UI-WEB-74, UI-WEB-75, UI-WEB-99

An element that extends another (UI-PAL-10) owns, in addition to the classes it owns by UI-WEB-74, every class owned by each element of its base chain. The base chain is resolved through the `extends` of the linkage map (UI-PAL-12). The classes of the element itself are read from its own samples only, never from the samples of a base (UI-WEB-99).
A selector in the stylesheet of a derived element that uses a class owned by an element of its base chain is not a finding of UI-WEB-75.
Ownership flows down the chain and never up: a class owned only by a derived element is not owned by its base, so a selector in the stylesheet of the base that uses it is still a finding of UI-WEB-75, which names the derived element as the owner. A class owned by an element outside the chain is still a finding.

### UI-WEB-102 — The root node of a sample of a derived element carries the root class of each element of its base chain with its own; the classes on that node count as the derived element's
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-83, UI-WEB-101

The root node of a sample of a derived element carries the root class of each element of its base chain together with its own root class, and its `data-ds` names the derived element, not a base. The classes on that node are classes of the derived element (UI-WEB-74). The `@scope` root of a base matches the node through its third selector `[data-ds].<root class of the base>` (UI-WEB-83), and only through it: the pair of the base matches the base's own root and does not match the node.
Example: the root of a sample of `DS-FIELD-NUMBER`, which extends `DS-INPUT`, has `class="ds-input ds-field-number"`.

### UI-WEB-110 — The root class of an element is a class carried by the root node of every one of its samples; when there is more than one, the one named by the third scope selector
- **kind:** req
- **depends:** UI-PAL-6, UI-WEB-74, UI-WEB-83, UI-WEB-86

The root class of an element E is a class carried by the root node (the `data-ds` node, UI-WEB-74) of every sample of E (the `sample` of each state of its spec, UI-PAL-6). When the samples of E share more than one such class, the root class of E is the one that the third selector of its scope root names (UI-WEB-83).
The class-ownership check verifies that the class named by the third selector is carried by the root node of every sample of E; a class that is missing from the root of any sample is a finding of UI-WEB-86.
A class carried by the root node of every sample of E is a root class of E even when another element also carries it on its sample roots or owns it, and the third selector of E that names it is not a finding of UI-WEB-86.

### UI-WEB-111 — A stylesheet of an element that another element extends must carry the third scope selector; its absence is a finding that names the stylesheet and the derived elements
- **kind:** req
- **depends:** UI-PAL-12, UI-WEB-80, UI-WEB-83, UI-WEB-86, UI-WEB-101, UI-WEB-110

When any element of the palette extends E directly (the `extends` of the linkage map, UI-PAL-12), the scope root of E's stylesheet must carry the third selector `[data-ds].<root class of E>` (UI-WEB-83, UI-WEB-110). The check reports a finding for a stylesheet of E that does not, naming the stylesheet and every element that extends E directly, in byte order of the IDs. The check exits 1, as in UI-WEB-80.
The stylesheet of an element that no element extends may carry the third selector or omit it, and neither is a finding.

### UI-WEB-112 — A sample root of an element that carries the root class of an element outside its base chain is a finding that names the element, the class and the other element
- **kind:** req
- **depends:** UI-WEB-80, UI-WEB-83, UI-WEB-101, UI-WEB-105, UI-WEB-110

The check reports a finding for the root node of a sample of an element F that carries a class which the third scope selector of another element E names (UI-WEB-83, UI-WEB-110), when E is not in the base chain of F (UI-WEB-101, walked as UI-WEB-105). The finding names F, the class and E, because the styles of E would apply to F. The check exits 1, as in UI-WEB-80.
The finding applies when the class is a root class of E (UI-WEB-110), and it is the only finding for that case. It is printed once for each F, class and E, even when a sample holds several root nodes of F.
The root class of an element of the base chain of F on the root node of F is not a finding.

### UI-WEB-105 — A base chain that names an element absent from the palette or that forms a cycle is walked as far as it resolves; the check adds no finding of its own for the break
- **kind:** req
- **depends:** UI-LNK-30, UI-WEB-101, UI-WEB-103

The class-ownership check walks the base chain of UI-WEB-101 from the element upward as far as it resolves. The walk ends at a base whose element is absent from the palette, and at an element it has already visited, so a cycle of `extends` ends it too and the check does not loop. The classes of the elements reached before the end are the ones the element may style; the check prints no finding for the break itself, which is a failing finding of the linkage check (UI-LNK-30).
When the base of an element is absent from the palette, none of its stylesheets counts as inherited (UI-WEB-103), so the whole resolved `styles` of that element are checked under its own ID.

### UI-WEB-103 — A stylesheet of a base chain is checked once, under the element whose own spec lists it, never again under a derived element
- **kind:** req
- **depends:** UI-PAL-11, UI-WEB-75, UI-WEB-83, UI-WEB-86, UI-WEB-101

The resolved `styles` of a derived element include the stylesheets of its base chain (UI-PAL-11). The class-ownership check judges each stylesheet once, under the element whose own spec lists it. A stylesheet that the derived element inherits from its base is not checked again under the ID of the derived element.
So the `@scope` root of an inherited stylesheet stays the root of the base (UI-WEB-83, UI-WEB-86), and the derived element is not reported for it.

### UI-WEB-104 — The owner list of a class-ownership finding names every other element whose own samples carry the class
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-75, UI-WEB-99, UI-WEB-101

The owners named by a finding of UI-WEB-75 are every element other than E whose own samples carry the class (UI-WEB-74, UI-WEB-99), in byte order of the IDs, separated by a comma and a space. Example: `owned by DS-FIELD-NUMBER, DS-INPUT`.

### UI-WEB-75 — A selector in an element stylesheet that uses a class owned by another element and not by itself is a finding that names the stylesheet, the selector, the class and the owner
- **kind:** req
- **depends:** UI-WEB-69, UI-WEB-70, UI-WEB-74, UI-WEB-101

A check of UI-WEB-70 reports a finding for a selector in a stylesheet of element E (the `styles` of its spec, UI-WEB-69) that uses a class owned by another element and not owned by E (UI-WEB-74, UI-WEB-101). The finding names E's stylesheet, the selector, the class and the owning element.
Example: `.sheet-block .chip` in the stylesheet of `DS-SHEET-BLOCK`, where `.chip` is owned by `DS-CHIP` only.

### UI-WEB-76 — A class owned by both elements and a class owned by no element are not findings of the check
- **kind:** req
- **depends:** UI-WEB-75

A class owned by both E and another element, such as a shared state class like `.is-active`, is not a finding. A class owned by no element is not a finding of this check.

### UI-WEB-77 — A class inside `:is()`, `:where()`, `:not()` or `:has()` and a class inside `@media`, `@container` or `@supports` counts like any other class in a selector
- **kind:** req
- **depends:** UI-WEB-75

A class inside the pseudo-class functions `:is()`, `:where()`, `:not()` and `:has()`, and a class in a selector inside a `@media`, `@container` or `@supports` block, is checked by UI-WEB-75 like a class in a plain selector.

### UI-WEB-78 — The global stylesheets and the `*.inline.css` copies are not checked for class ownership, nor for a tag selector
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-73, UI-WEB-55, UI-WEB-553

The global stylesheets (the `tokens` file and the stylesheets named under `globalBase`, UI-WEB-73) are not checked. Nor are the generated `*.inline.css` copies (UI-WEB-55). The tag rule for screen and layout stylesheets (UI-WEB-553) skips the same two groups.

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
- **depends:** UI-ANG-52, UI-WEB-69, UI-WEB-70, UI-WEB-114

A stylesheet of element E (the `styles` of its spec, UI-WEB-69) holds all its style rules inside exactly one top-level block `@scope ([data-ds="<E's ID>"], [data-ds^="<E's ID>@"]) to ([data-ds]) { ... }`. The root is a selector list of exactly these two selectors in this order, the exact match first and the prefix match second, both with double quotes, optionally followed by the third selector of UI-WEB-114; whitespace inside the parentheses and around the comma is not significant, everything else is. The root matches both the component tag `<E's ID>` and the Designer's versioned tag `<E's ID>@<version>`.
The rules apply to the root of E and its subtree and stop at the root of any nested element, so they never reach the markup of another element. This holds with no framework style scoping (UI-ANG-52) and identically in the application, the samples and the mockups.

### UI-WEB-115 — Inside the `@scope` block of an element stylesheet `:scope` is the root of the element, and conditional at-rules and CSS nesting are written inside the block
- **kind:** req
- **depends:** UI-WEB-83

Inside the `@scope` block of UI-WEB-83, `:scope` is the root of E, and conditional at-rules (`@media`, `@container`, `@supports`) and CSS nesting are written inside the block.

### UI-WEB-114 — The scope root of an element stylesheet may be followed by exactly one third selector `[data-ds].<root class>`, which also matches the root of every derived element
- **kind:** req
- **depends:** UI-WEB-83, UI-WEB-102, UI-WEB-110

The root of the `@scope` block of UI-WEB-83 may be followed by exactly one third selector `[data-ds].<root class of E>` (UI-WEB-110), so that the root is `[data-ds="<E's ID>"], [data-ds^="<E's ID>@"], [data-ds].<root class of E>`. The third selector also matches the root node of every derived element of E (UI-WEB-102), so the rules of E apply to it.
Example: the root of `DS-INPUT` is `[data-ds="DS-INPUT"], [data-ds^="DS-INPUT@"], [data-ds].ds-input`, and it matches the root of `DS-FIELD-NUMBER`.

### UI-WEB-84 — Outside the `@scope` block of an element stylesheet only at-rules without selectors are allowed
- **kind:** req
- **depends:** UI-WEB-83

Outside the block of UI-WEB-83 a stylesheet holds only at-rules without selectors: `@keyframes`, `@font-face` and `@property`.

### UI-WEB-85 — A stylesheet with no `@scope` block, with more than one, or with a nested `@scope` is a finding
- **kind:** req
- **depends:** UI-WEB-80, UI-WEB-83

The class-ownership check reports a finding for a stylesheet of an element that has no `@scope` block, for one that has more than one top-level `@scope` block, and for one that has a `@scope` nested in another rule. Each finding names the stylesheet and, where there is one, the at-rule and the line. The check exits 1, as in UI-WEB-80.

### UI-WEB-86 — A scope root other than the pair `[data-ds="<ID>"], [data-ds^="<ID>@"]` of the element with at most one third selector `[data-ds].<root class>`, a missing or different limit than `to ([data-ds])`, and a style rule outside the block is a finding
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-80, UI-WEB-83, UI-WEB-84, UI-WEB-110, UI-WEB-116

The class-ownership check reports a finding for a stylesheet of element E whose scope root is other than the pair of UI-WEB-83, `[data-ds="<E's ID>"], [data-ds^="<E's ID>@"]`, optionally followed by exactly one third selector `[data-ds].<root class of E>` (UI-WEB-110). Any other root is a finding, including: only one of the two selectors; the two in the other order; the pair wrapped in `:is(...)` or `:where(...)`; another ID in either half; a prefix other than `<E's ID>@` (for example `^="<E's ID>"` without `@`); single quotes; `|=` or any other operator.
The finding for a faulty third selector is described by UI-WEB-116.

### UI-WEB-116 — A faulty third scope selector is a finding of the scope check; a class that is not a root class of the element gives this finding only
- **kind:** req
- **depends:** UI-WEB-83, UI-WEB-86, UI-WEB-110, UI-WEB-112

The third selector of UI-WEB-83 is a finding of UI-WEB-86 when it comes first or between the pair, when a fourth selector follows, when it is wrapped in `:is(...)` or `:where(...)`, when it is not of the form `[data-ds].<class>`, and when its class is not a root class of E (UI-WEB-110), whichever other element carries or owns the class.
A third selector whose class is not a root class of E gives this finding only: the finding of UI-WEB-112 does not also fire for it.

### UI-WEB-113 — A scope limit missing or other than `to ([data-ds])` and a style rule outside the block is a finding; the ownership finding applies inside the block
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-80, UI-WEB-83, UI-WEB-84, UI-WEB-86

The class-ownership check also reports a stylesheet whose limit is missing or is other than `to ([data-ds])`, or that has a style rule outside the block (UI-WEB-84). Each finding of this fact and of UI-WEB-86 names the stylesheet and, where there is one, the selector or at-rule and the line. The check exits 1, as in UI-WEB-80.
The ownership finding of UI-WEB-75 still applies to the selectors inside the block, unchanged.

### UI-WEB-87 — The stylelint run of the layer passes a correctly scoped stylesheet with no finding, and the generated `*.inline.css` copies keep the `@scope` block intact
- **kind:** req
- **depends:** UI-WEB-55, UI-WEB-83

`ui-web-stylelint` passes a stylesheet written as UI-WEB-83 describes with no finding: `@scope` is not reported as an unknown at-rule or in any similar way. The `*.inline.css` copies (UI-WEB-55) of such a stylesheet keep the `@scope` block intact.

### UI-WEB-88 — An application that uses the style layer targets browsers with CSS `@scope`; a browser without it drops the styles of an element entirely
- **kind:** info
- **depends:** UI-WEB-83

The layer requires CSS `@scope` (UI-WEB-83): Chrome 118, Safari 17.4 and Firefox 146 are the first versions that have it. A browser without `@scope` drops the styles of every element stylesheet entirely.

### UI-WEB-81 — The class-ownership check does not catch a `styles` pointer that is not a `.css` file, the names that stay global by nature, a selector by attribute, nor a reach into a palette element by class from a screen or a layout
- **kind:** info
- **depends:** UI-WEB-70, UI-WEB-75, UI-WEB-84, UI-PAL-9, UI-WEB-552, UI-WEB-553, UI-WEB-557

A `styles` pointer that is not a `.css` file is not read: UI-PAL-9 leaves the kind of file behind a pointer to the platform layer.
The names that stay global by nature, `@keyframes` and `@font-face` (UI-WEB-84), are not bounded by the `@scope` block. A selector by attribute is not judged. The screenshot comparison stays as the net for the rule of UI-WEB-70.
A selector by tag name is judged only as UI-WEB-552 and UI-WEB-553 say: a native tag is never a finding, and a custom element in a screen or layout stylesheet is judged only when it is a palette tag followed by a descendant or a child combinator. A screen or a layout stylesheet that reaches into a palette element by a class is not caught either (UI-WEB-557).

### UI-WEB-82 — The rule text of the style layer states the scope rule with an example, the third selector, the browser floor, the class-ownership check as the enforcement of UI-WEB-70 and what it does not catch
- **kind:** req
- **depends:** UI-WEB-70, UI-WEB-81, UI-WEB-83, UI-WEB-88, UI-WEB-111, UI-WEB-112, UI-WEB-552, UI-WEB-553

The rule text in `stack/ui-web/style.md` states the scope rule of UI-WEB-83 with a short example and the browser floor of UI-WEB-88. The example shows the three-selector root of `DS-INPUT`, which `DS-FIELD-NUMBER` extends. The text states that the third selector is required when another element extends the element (UI-WEB-111) and that a sample root carrying the root class of an element outside its base chain is a finding (UI-WEB-112). It names the class-ownership check as the enforcement of the rule that an element stylesheet styles only the markup under its own root (UI-WEB-70), and states what the check does not catch: a `styles` pointer that is not a `.css` file, the names that stay global by nature, a selector by attribute and a reach into a palette element by class (UI-WEB-81). It states the tag rules (UI-WEB-552, UI-WEB-553) and no longer says that a tag selector is not caught.

### UI-WEB-121 — The class-ownership check covers the base elements and the blocks, and the stylesheet of a screen or a layout has no owner and is not checked for class ownership
- **kind:** info
- **depends:** UI-WEB-75, UI-WEB-83, UI-WEB-117, UI-STR-1, UI-STP-3, UI-ENT-1, UI-WEB-553

The check reads the elements through the entity discovery (UI-ENT-1): the base elements and the blocks, the entities that carry an `id` (UI-STP-3). A block is an element of the check like a base element, so its stylesheet holds the `@scope` block of UI-WEB-83 and the classes it uses have an owner by UI-WEB-75.
A screen and a layout are not elements (UI-STR-1): their stylesheets have no owner and no `@scope` block is required of them. The layout-only rule of UI-WEB-117 is what limits them. The check still reads their stylesheets for the tag rule of UI-WEB-553, which needs no owner of the stylesheet.

### UI-WEB-215 — A host-box rule for a palette element whose `data-ds` root is an inner element lives in the global base stylesheet, is keyed on the host tag plus the element's own root class, and sets only box and layout properties
- **kind:** req
- **depends:** UI-WEB-70, UI-WEB-73

When the `data-ds` root of a palette element is an inner element, the component host around it is the flex or grid item, and the `@scope` of the element's own stylesheet starts at the root, so that stylesheet cannot reach the host box. A rule on the host box of such an element lives in the global base stylesheet that the consumer declares under `globalBase` (UI-WEB-73).
Such a rule is keyed on the host tag plus the element's own root class through a child combinator, `<host-tag>:has(> .<root class>)` (for example `x-label:has(> .label-text)`), never on a bare host tag, so it matches only the host that holds that element. It sets only box and layout properties of the host (size limits such as `min-width`, flex or grid item properties, `display`) and never paint (colour, border, font, shadow); paint stays in the element's own stylesheet.

### UI-WEB-552 — A type selector that names a custom element, wherever it stands in a selector of an element stylesheet, is a finding
- **kind:** req
- **depends:** UI-WEB-69, UI-WEB-70, UI-WEB-77, UI-WEB-83, UI-WEB-115, UI-WEB-554

In a stylesheet that the `styles` of an element spec names (UI-WEB-69), a type selector whose name contains a `-` is a finding: it names a custom element. The rule follows UI-WEB-70, because a tag selector can reach the markup of another element as a class can. It makes no difference where the selector stands: in any compound of a selector, inside `:is()`, `:where()`, `:not()` and `:has()`, and in a selector inside a nested rule or an at-rule such as `@media`, `@container` or `@supports` (UI-WEB-77, UI-WEB-115).
There is no exception for the host tag of the element itself: the element addresses its own root by `:scope` (UI-WEB-83). A native tag such as `th` or `input` is never a finding, and a name without a `-` is not a custom element.
The rule needs no palette lookup: the tag is a finding whether or not it is a palette tag (UI-WEB-554).

### UI-WEB-553 — In a stylesheet of a screen or a layout, a palette tag followed by a descendant or a child combinator is a finding; a palette tag in the last compound, before `+` or `~`, or in an argument of `:has()` or `:not()`, is none
- **kind:** req
- **depends:** UI-WEB-78, UI-WEB-117, UI-WEB-552, UI-WEB-554, UI-STR-1, UI-ENT-1

The check also reads the `.css` files in the `design/` subfolder (UI-WEB-117) of every screen and layout (UI-ENT-1), except `*.inline.css` copies and global stylesheets (UI-WEB-78). A screen or a layout is no element (UI-STR-1): only a palette tag (UI-WEB-554) is judged.
A palette tag in a compound that a descendant or a child (`>`) combinator follows is a finding: `app-x-tab > div`. In the last compound, or before `+` or `~`, it is none, so a screen may place an element (`app-x-page > app-sheet-frame`), space two (`app-x + app-x`) or add a sibling (`app-x ~ .b`); what follows is judged alone: `app-x + app-y > div` is a finding for `app-y` alone. A palette tag anywhere inside an argument of `:has()` or `:not()` is none, (`div:has(app-x-tab) > p`). For `:is()`, `:where()` and the selector after `of` in `:nth-child()` the combinator after the compound holding the pseudo-class counts, and inside the argument those of the argument: `:is(app-x-tab, app-y-tab) > div` is a finding.

### UI-WEB-554 — A palette tag is a custom-element name that a state sample of a palette element carries on a `data-ds` node or on the host that wraps one; the tag of a screen or a layout shell is none
- **kind:** req
- **depends:** UI-WEB-74, UI-WEB-121, UI-WEB-552, UI-WEB-553, UI-PAL-6

A palette tag is a name that contains a `-` and that, in some state sample (UI-PAL-6) of some palette element, stands on a node that carries `data-ds`, or on a node without `data-ds` whose only element child carries it (a host wrapping its root, UI-WEB-74). Palette elements are the base elements and blocks (UI-WEB-121). The owner of a palette tag is the element whose ID the `data-ds` names (an `@<version>` suffix ignored): the `data-ds` of that node, or of the only element child the host wraps. The sample it stands in does not matter: `app-button` around a `data-ds="DS-BUTTON@3"` root in a sample of `DS-FORM` is owned by `DS-BUTTON` alone. Several owners: only for several IDs.
The tag of a screen or a layout shell stands in no such sample, so it is none. A custom element unknown to the palette is none either: no finding in a screen or a layout stylesheet (UI-WEB-553), still a finding in an element stylesheet (UI-WEB-552). A palette with no custom element has no palette tag.

### UI-WEB-555 — A tag finding is one line with the prefix `TAGSEL` for each stylesheet, selector and tag, and the OK line may count the screen and layout stylesheets
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-80, UI-WEB-552, UI-WEB-553, UI-WEB-556, UI-ENT-1

A finding of UI-WEB-552 is the line `TAGSEL <stylesheet> <ID>: selector "<selector>" uses custom element "<tag>"`, and a finding of UI-WEB-553 is the line `TAGSEL <stylesheet> <entity path>: selector "<selector>" goes inside palette element "<tag>" owned by <ID>[, <ID>]`. `<ID>` of the first line is the element, `<entity path>` is the path of the screen or the layout as the entity discovery gives it (UI-ENT-1), the owners are in byte order of the IDs, comma and space between, and `<selector>` is written as in UI-WEB-75. `<tag>` is the name as UI-WEB-556 folds it.
One line is printed for each stylesheet, selector and tag, however often the tag stands in the selector, in the one sorted output of the check. The exit codes, the `--root` option and the `UNPARSEABLE` line (UI-WEB-80), also for a screen or a layout stylesheet that the parser rejects, are as before.
The OK line `ui-web-class-ownership: OK (<n> element stylesheets, <m> samples)` may also count the screen and layout stylesheets.

### UI-WEB-556 — A tag is compared as CSS compares it in an HTML document, with escapes decoded and ASCII case folded; a namespace prefix does not hide it, and the cost is linear
- **kind:** req
- **depends:** UI-WEB-552, UI-WEB-553, UI-WEB-554

A tag name in a selector and a tag name in a sample are compared ASCII case-insensitive and with the escapes of CSS decoded, so `APP-Button` and `app\2d button` name the same tag as `app-button`. A name with a namespace prefix, such as `*|app-button` or `ns|app-button`, is judged by the name after the prefix, so the prefix hides neither a custom element from UI-WEB-552 nor a palette tag from UI-WEB-553, and a name that has a `-` only in its prefix is not a custom element. Only the ASCII letters fold; a non-ASCII letter does not.
The work of UI-WEB-554 for a sample, and of UI-WEB-552 and UI-WEB-553 for a stylesheet, grows linearly with the size of the text read, never with the product of the number of selectors and of the number of tags.

### UI-WEB-557 — The class-ownership rule is not extended to the stylesheets of a screen and a layout, because a screen defines its own generic class names
- **kind:** info
- **depends:** UI-WEB-75, UI-WEB-121, UI-WEB-553

The rule of UI-WEB-75 is not applied to a stylesheet of a screen or a layout. A screen defines generic class names of its own that also occur in samples, so the rule would report names that the screen owns by itself; such a stylesheet has no owner of a class (UI-WEB-121). Only the tag rule of UI-WEB-553 reads it.
So a screen or a layout stylesheet that reaches into a palette element through a class, not a tag, is not caught.

### UI-WEB-558 — A clipping rule in an element stylesheet that the passport does not declare in `clipped` is a finding that names the stylesheet, the element, the selector and the property
- **kind:** req
- **depends:** UI-PAL-28, UI-WEB-80, UI-WEB-103, UI-WEB-559, UI-WEB-560, UI-WEB-561

The class-ownership check reports `CLIPPING <stylesheet> <ID>: selector "<selector>" clips text with <property>; let the text wrap or declare the place in clipped` for a rule that clips (UI-WEB-559) in a stylesheet of element `<ID>` when no entry of the `clipped` of that element names its selector (UI-WEB-560). The check exits 1, as in UI-WEB-80.
There is one finding for each stylesheet and selector, whatever the number of rules with that selector in it and of clipping declarations in them. When a rule sets both `text-overflow` and a line clamp, the one finding names both properties in `<property>`; when several clip, it names each once, spelled in lower case, in byte order of the names and separated by `, `.
The place is declared by the entry of UI-PAL-28 and nowhere else: a comment in the stylesheet declares nothing.

### UI-WEB-559 — A declaration clips when it sets `text-overflow` to a value other than `clip`, or `line-clamp` or `-webkit-line-clamp` to a value other than `none`, and a CSS-wide keyword is neither
- **kind:** req
- **depends:** UI-WEB-558, UI-WEB-564

A declaration clips (UI-WEB-558) in these cases only: `text-overflow` with a value that is not `clip` or a CSS-wide keyword (`initial`, `inherit`, `unset`, `revert`, `revert-layer`); `line-clamp` or `-webkit-line-clamp` with a value that is not `none` or such a keyword. Any other text clips, `auto` and `var(--x)` included: a value is not resolved. `!important` is not part of the value.
`text-overflow` may have two values (the end of a line and its start): the declaration clips when either of them clips by this rule.
Property names and values are compared ASCII case-insensitive with the escapes of CSS identifiers decoded, so `TEXT-OVERFLOW: Ellipsis` and `text-overflow: \65 llipsis` clip. Which selector a declaration belongs to is told by UI-WEB-564.

### UI-WEB-560 — A `clipped` entry names a rule by its selector after the normalisation the check applies, one entry covers every rule with that selector, and an entry that names no clipping rule is a finding
- **kind:** req
- **depends:** UI-PAL-28, UI-PAL-29, UI-WEB-80, UI-WEB-558, UI-WEB-559, UI-WEB-561, UI-WEB-565

A selector of an entry and the selector of a rule are equal as UI-WEB-565 says. One entry covers every rule of the element's stylesheets with that selector, the rules inside `@media` and the other at-rules among them.
A stale entry is a finding `CLIPPED <spec> <ID>: selector "<selector>" names no clipping rule in a stylesheet of <ID>; remove the entry`, naming the passport, the element and the selector as the entry spells it. The entry is stale when no rule with that selector clips (UI-WEB-559) in any stylesheet of the element, whether the selector occurs in the stylesheets without clipping or not at all. The check exits 1, as in UI-WEB-80.

### UI-WEB-561 — Each element declares the clipping of its own stylesheets: a base rule is declared at the base, and a screen, a layout, a global stylesheet and a generated copy are not judged
- **kind:** req
- **depends:** UI-PAL-29, UI-PAL-30, UI-WEB-78, UI-WEB-80, UI-WEB-81, UI-WEB-103, UI-WEB-106, UI-WEB-558, UI-WEB-560

The clipping rules of a stylesheet are judged once, under the element whose own spec lists the stylesheet (UI-WEB-103), against the `clipped` of that spec only (UI-PAL-30). A derived element is never reported for a stylesheet it inherits, and an entry of its own that names a selector found only in a stylesheet of its base is stale (UI-WEB-560).
The stylesheets of a screen and a layout are not judged, since the lint allows them no text property (UI-WEB-106). The stylesheets of UI-WEB-78 and a `styles` pointer that is no `.css` file (UI-WEB-81) are not read for it either.
An element whose spec is malformed (UI-PAL-29) gets the `MALFORMED` finding of the check and no clipping finding. A stylesheet that the parser rejects gets the `UNPARSEABLE` line (UI-WEB-80) and no stale-entry finding, since its rules are not known; the other stylesheets of the element are still judged for undeclared clipping.

### UI-WEB-562 — The check does not judge `white-space: nowrap` with `overflow: hidden` or a declaration that no style rule holds, adds no CI job and changes no exit code
- **kind:** info
- **depends:** UI-WEB-80, UI-WEB-558, UI-WEB-559

The check does not judge the pair `white-space: nowrap` with `overflow: hidden`, which also cuts text. The pair is the visually-hidden technique (text kept for a screen reader) and the closed-popover technique, so a rule on it would report hidden text that is right.
A declaration that no style rule holds, directly inside `@scope` or inside a top-level at-rule such as `@media`, belongs to no selector, so no entry can name it and it is not judged.
The clipping check is part of `ui-web-class-ownership.cjs`, which already reads every element stylesheet and passport, so no job is added to the CI fragment. The exit codes stay as UI-WEB-80 gives them: 0 with no finding, 1 with one, 2 for a usage or config error.

### UI-WEB-563 — The passport reference, the rule text of the style layer, the header of the script and the README of the layer state the clipping rule and its limit
- **kind:** req
- **depends:** UI-PAL-28, UI-WEB-558, UI-WEB-559, UI-WEB-560, UI-WEB-561, UI-WEB-562

`stack/ui/palette.md` lists `clipped` among the optional keys of a passport with its shape (UI-PAL-28). `stack/ui-web/style.md` states the rule: clipped text is a finding unless the passport declares the place with a reason, the two finding lines of UI-WEB-558 and UI-WEB-560, the limit of UI-WEB-562 and that a base rule is declared at the base (UI-WEB-561).
The header of `stack/ui-web/tooling/ui-web-class-ownership.cjs` lists the two finding lines, and `stack/ui-web/README.md` names the clipping rule where it describes the element stylesheet check.

### UI-WEB-564 — A clipping declaration belongs to the selector of the style rule that holds it, and a block that is the value of a custom property holds none
- **kind:** req
- **depends:** UI-WEB-75, UI-WEB-115, UI-WEB-558, UI-WEB-559, UI-WEB-562

A declaration belongs to the selector of the style rule that holds it, as the check reads that selector for UI-WEB-75: the rule's own prelude. A declaration directly in an at-rule nested in that rule (`@media`, `@supports`), or written under CSS nesting, belongs to the selector of the rule that holds it, and an at-rule adds no selector.
A block that is the value of a custom property (`--foo: { ... }`) is no rule and holds no declaration to judge. A declaration that no style rule holds is the limit of UI-WEB-562.

### UI-WEB-565 — The selector of a `clipped` entry and the selector of a rule are equal after one normalisation: white space, comments, escapes and a quoted plain name are folded, nothing else is
- **kind:** req
- **depends:** UI-PAL-29, UI-WEB-558, UI-WEB-560

Folded: a line break and a run of white space become one space, a comment becomes one space, escapes of identifiers are decoded, and a double-quoted attribute value that is a plain name equals the same name written bare.
Not folded: the case of a class name, white space around a combinator or a comma (`.a>.b` is not `.a > .b`), and the kind of quote where the quotes stay.
The CLIPPING line prints the selector in this normal form, which as an entry names the same rule.

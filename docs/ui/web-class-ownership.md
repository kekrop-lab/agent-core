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

### UI-WEB-81 — The class-ownership check does not catch a `styles` pointer that is not a `.css` file, nor the names that stay global by nature
- **kind:** info
- **depends:** UI-WEB-70, UI-WEB-75, UI-WEB-84, UI-PAL-9

A `styles` pointer that is not a `.css` file is not read: UI-PAL-9 leaves the kind of file behind a pointer to the platform layer.
The names that stay global by nature, `@keyframes` and `@font-face` (UI-WEB-84), are not bounded by the `@scope` block. The screenshot comparison stays as the net for the rule of UI-WEB-70.

### UI-WEB-82 — The rule text of the style layer states the scope rule with an example, the third selector, the browser floor, the class-ownership check as the enforcement of UI-WEB-70 and what it does not catch
- **kind:** req
- **depends:** UI-WEB-70, UI-WEB-81, UI-WEB-83, UI-WEB-88, UI-WEB-111, UI-WEB-112

The rule text in `stack/ui-web/style.md` states the scope rule of UI-WEB-83 with a short example and the browser floor of UI-WEB-88. The example shows the three-selector root of `DS-INPUT`, which `DS-FIELD-NUMBER` extends. The text states that the third selector is required when another element extends the element (UI-WEB-111) and that a sample root carrying the root class of an element outside its base chain is a finding (UI-WEB-112). It names the class-ownership check as the enforcement of the rule that an element stylesheet styles only the markup under its own root (UI-WEB-70), and states what the check does not catch: a `styles` pointer that is not a `.css` file and the names that stay global by nature (UI-WEB-81).

### UI-WEB-121 — The class-ownership check covers the base elements and the blocks, and the stylesheet of a screen or a layout has no owner and is not checked for it
- **kind:** info
- **depends:** UI-WEB-75, UI-WEB-83, UI-WEB-117, UI-STR-1, UI-STP-3, UI-ENT-1

The check reads the elements through the entity discovery (UI-ENT-1): the base elements and the blocks, the entities that carry an `id` (UI-STP-3). A block is an element of the check like a base element, so its stylesheet holds the `@scope` block of UI-WEB-83 and the classes it uses have an owner by UI-WEB-75.
A screen and a layout are not elements (UI-STR-1): their stylesheets have no owner and no `@scope` block is required of them. The layout-only rule of UI-WEB-117 is what limits them.

### UI-WEB-215 — A host-box rule for a palette element whose `data-ds` root is an inner element lives in the global base stylesheet, is keyed on the host tag plus the element's own root class, and sets only box and layout properties
- **kind:** req
- **depends:** UI-WEB-70, UI-WEB-73

When the `data-ds` root of a palette element is an inner element, the component host around it is the flex or grid item, and the `@scope` of the element's own stylesheet starts at the root, so that stylesheet cannot reach the host box. A rule on the host box of such an element lives in the global base stylesheet that the consumer declares under `globalBase` (UI-WEB-73).
Such a rule is keyed on the host tag plus the element's own root class through a child combinator, `<host-tag>:has(> .<root class>)` (for example `x-label:has(> .label-text)`), never on a bare host tag, so it matches only the host that holds that element. It sets only box and layout properties of the host (size limits such as `min-width`, flex or grid item properties, `display`) and never paint (colour, border, font, shadow); paint stays in the element's own stylesheet.

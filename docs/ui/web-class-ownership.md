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

### UI-WEB-81 — The class-ownership check does not catch a selector by tag name or attribute, nor a class that appears in no sample, nor a `styles` pointer that is not a `.css` file
- **kind:** info
- **depends:** UI-WEB-70, UI-WEB-75, UI-WEB-76, UI-PAL-9

A selector that reaches another element's markup by tag name or by attribute instead of by a class is not caught, and neither is a class that appears in no sample (UI-WEB-76).
A `styles` pointer that is not a `.css` file is not read: UI-PAL-9 leaves the kind of file behind a pointer to the platform layer. The screenshot comparison stays as the second net for the rule of UI-WEB-70.

### UI-WEB-82 — The rule text of the style layer names the class-ownership check as the enforcement of UI-WEB-70 and states what it does not catch
- **kind:** req
- **depends:** UI-WEB-70, UI-WEB-81

The rule text in `stack/ui-web/style.md` names the check as the enforcement of the rule that an element stylesheet styles only the markup under its own root (UI-WEB-70). It states what the check does not catch: a selector by tag name or attribute instead of a class, a class that appears in no sample, and a `styles` pointer that is not a `.css` file (UI-WEB-81).

### UI-WEB-620 — A file `design/<name>.frame.css` of an entity is its frame stylesheet, which only samples link and which is no product style
- **kind:** req
- **depends:** UI-ENT-1, UI-ENT-3, UI-STP-10, UI-PAL-9, UI-WEB-13, UI-WEB-55, UI-WEB-72, UI-WEB-73

The frame stylesheet of a base element, a block, a screen or a layout is `<name>.frame.css` in its `design/` subfolder (UI-STP-10), `<name>` being the name of the entity folder. It holds the rules that only the samples of that entity need for their page. It takes no passport key and no config key.
The checks of the layer accept the file where it lies: it needs no `styles` pointer (UI-PAL-9) and it is no unowned or unexpected file. The value rules of UI-WEB-13 apply to it. A sample links its `.inline.css` copy (UI-WEB-55, UI-WEB-72).
A stylesheet named under `globalBase` (UI-WEB-73) that frames samples stays legal and gets no new finding.

### UI-WEB-621 — A selector of a frame stylesheet names `body`, `:root`, a wrapper of the sample or a palette root that is a direct child of a wrapper
- **kind:** req
- **depends:** UI-WEB-620, UI-WEB-74, UI-WEB-77, UI-WEB-554, UI-WEB-30

A palette compound is a compound selector that holds a class some element owns (UI-WEB-74), a `data-ds` or `class` attribute selector (any operator) or a palette tag (UI-WEB-554), inside a pseudo-class argument too (UI-WEB-77). A wrapper compound is no palette compound and holds a class outside `:not()` and `:has()`; in `:is()` or `:where()`, every branch must end in one.
Every compound of a selector is `body`, `:root`, a wrapper compound or a palette compound, so `*` or a bare tag is not allowed. A palette compound is allowed only as the last compound, after `>` whose left side is a wrapper compound, with no pseudo-element. A nested rule is judged joined with its parent.
The only at-rules are `@media`, `@container` and `@supports`.
Not judged, as each changes the baseline, not the story, and so shows as `MISMATCH` (UI-WEB-30): paint inherited from `body` or a wrapper, a custom property that overrides a token or is an element's hook, and a class a sample adds to a palette root.

### UI-WEB-622 — A frame stylesheet sets custom properties on `:root`, anything on `body` and a wrapper, and only size and placement on a palette root
- **kind:** req
- **depends:** UI-WEB-621

A `:root` rule declares custom properties only. `body` and a wrapper may set any property, paint included.
A rule whose last compound is a palette compound (UI-WEB-621) declares these properties alone:
* `width`, `height`, `inline-size`, `block-size` and the `min-` and `max-` form of each;
* `margin` and every `margin-*`;
* `align-self`, `justify-self`, `place-self` and `order`;
* `flex`, `flex-grow`, `flex-shrink` and `flex-basis`;
* `grid-area`, `grid-row`, `grid-column` and the `-start` and `-end` forms of the last two;
* `position` with the value `static`, `relative`, `absolute` or `sticky`, `inset` and every `inset-*`, `top`, `right`, `bottom` and `left`.
Any other property, a custom property too, is a finding.

### UI-WEB-623 — The class-ownership check reports a rule the frame stylesheet may not hold, a `styles` pointer that names the file and a stylesheet that imports it
- **kind:** req
- **depends:** UI-WEB-13, UI-WEB-80, UI-WEB-553, UI-WEB-620, UI-WEB-621, UI-WEB-622

`ui-web-class-ownership.cjs` prints one line for each, and exits as UI-WEB-80 says:
* `FRAME <file>: selector "<selector>" is not allowed in a frame stylesheet`;
* `FRAME <file>: selector "<selector>" sets <properties> on a palette element`, each property once, in byte order, `, ` between;
* `FRAME <file>: at-rule "@<name>" is not allowed`;
* `FRAME <spec>: styles names the frame stylesheet <file>`;
* `FRAME <file>: imports the frame stylesheet <frame file>`, for any other stylesheet of UI-WEB-13 that imports a frame stylesheet or its copy.
A reference names one when it resolves to it; one that resolves to no file, when it ends in `<name>/design/<name>.frame.css` or `<name>/design/<name>.frame.inline.css`, so a shared `design/sample.frame.css` is none.
One misuse is one line: a selector that UI-WEB-553 reports gets that line alone, and a file a `styles` pointer names gets no element stylesheet finding.

### UI-WEB-625 — The class-ownership check reports a stories file that links or imports a frame stylesheet
- **kind:** req
- **depends:** UI-WEB-80, UI-WEB-620, UI-WEB-623, UI-ANG-47, UI-RCT-46, UI-WEB-71

`ui-web-class-ownership.cjs` also reads every stories file (`*.stories.<ext>`, `<ext>` one of `ts`, `tsx`, `js`, `jsx`, `mjs`, `cjs`, `mts`, `cts`) under the application root, `node_modules/` and `dist/` excepted. A string literal outside a comment that names a frame stylesheet or its `.inline.css` copy, a `?` suffix ignored, is a finding: an import, a `require` or a style link alike. What names one is what UI-WEB-623 says.
The line is `FRAME <file>: imports the frame stylesheet <frame file>`, `<frame file>` the resolved path, or the literal where it does not resolve, one for each stories file and frame stylesheet, and the exit is that of UI-WEB-80.
The check reads no other code. A component that links one is reported by the structure check of its framework layer (UI-ANG-47, UI-RCT-46, UI-WEB-71); in a project without one, the Reviewer judges it.

### UI-DSG-146 — A story never loads a frame stylesheet, and a width the frame gives an element is given in the story by its own wrapper
- **kind:** info
- **depends:** UI-WEB-27, UI-WEB-620, UI-WEB-621

The screenshot comparison of a story against the baseline renders the story without the frame stylesheet (UI-WEB-620), while the baseline shows the sample with it. A frame may give an element a width or another size. The story then gives the same size through a wrapper of its own, written in the story module by the Coder, and never links or imports the frame stylesheet.
The baseline crops to the element (UI-WEB-27), so the paint of the page matters only as far as it shows inside that region.

### UI-DSG-147 — The style layer text tells the Designer when to use a frame stylesheet and what it may hold
- **kind:** req
- **depends:** UI-WEB-620, UI-WEB-621, UI-WEB-622, UI-DSG-146

`stack/ui-web/style.md` says that rules only the samples of one entity need go to `design/<name>.frame.css` of that entity, not to a shared stylesheet, that a palette root takes size and placement only, under a wrapper, and that a story gives the same size by its own wrapper (UI-DSG-146).

### UI-WEB-549 — A size property whose value holds a lone product or quotient of a spacing token and a number is a finding
- **kind:** req
- **depends:** UI-WEB-8, UI-WEB-10, UI-WEB-11, UI-WEB-13, UI-WEB-551

A spacing token is a custom property named `--space-<name>` (the token group `space`). The size properties are `width`, `height`, `inline-size` and `block-size` with their `min-` and `max-` forms, `flex`, `flex-basis`, `grid-template`, `grid-template-columns`, `grid-template-rows`, `grid-auto-columns` and `grid-auto-rows`.
A lone product is a `calc()`, or one argument of `min()`, `max()`, `clamp()`, `minmax()` or `fit-content()`, that is nothing but `var(--space-N) * n`, `n * var(--space-N)` or `var(--space-N) / n`, where `n` is a number. A size property holding one, at any nesting depth, is a finding: `width: calc(var(--space-8) * 2.3)`, `flex: 1 1 calc(var(--space-8) * 3)` and `repeat(auto-fit, minmax(calc(var(--space-8) * 2.4), 1fr))` each fail.
The report names the rejected value with file and line, and its message says to use a size token: a design size no token names is not written as a multiple of a spacing token.

### UI-WEB-550 — A product of a spacing token outside a size property, inside a sum or a difference, or over another token group is not a finding
- **kind:** req
- **depends:** UI-WEB-11, UI-WEB-12, UI-WEB-13, UI-WEB-549

UI-WEB-549 does not judge: the same product in any other property (`padding`, `margin`, `gap`, `inset`, `transform`); a spacing token used alone; a product that is one operand of a sum or a difference, so `calc(100% - var(--space-5) * 2)` and `calc(var(--size-card) + var(--space-8) * 2)` pass, the product being an offset or a correction and not the size; a product over a token of another group, such as `calc(var(--size-cell) * 7)`; the declaration of a custom property.
It applies wherever the value rules of UI-WEB-13 apply: base elements, blocks, screens, layouts and the style layer. The rules of UI-WEB-11 for the same property keep applying beside it, and a value is judged by both.

### UI-WEB-551 — The spacing token of UI-WEB-549 is recognised by the name prefix `--space-` alone, and the check reads CSS the way the other value rules do
- **kind:** info
- **depends:** UI-WEB-13, UI-WEB-549

No config key names the spacing group: a project whose spacing tokens are in a group other than `space` gets no finding from UI-WEB-549.
The check uses only rules built into stylelint (UI-WEB-13) and accepts every spelling CSS allows for names and functions, CSS white space and not only the `\s` class, and judges nothing inside a quoted string or a `url()`. Its cost grows linearly with the length of the value.
A product wrapped in a group of its own is not judged, so `calc((var(--space-8) * 2.3))` and `min((var(--space-8) * 2), 100%)` pass: a stated limit of the check.

### UI-WEB-566 — A lone product that is a later argument of any function in a size property is a finding too
- **kind:** req
- **depends:** UI-WEB-549

Besides the places of UI-WEB-549, a lone product that stands as an argument after a comma, of any function whatever its name, is a finding in a size property: `calc(var(--w, var(--space-8) * 2))` (the fallback of `var()`) and `round(var(--size-card), var(--space-8) * 2)` each fail.

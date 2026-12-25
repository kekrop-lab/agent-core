### UI-WEB-595 — The place `root class` of a `CONVERT-UNMATCHED` reason prints the class list expected and the class list found on the copy
- **kind:** req
- **depends:** UI-WEB-195, UI-WEB-205, UI-WEB-221, UI-WEB-239, UI-WEB-479, UI-WEB-596

The place `root class` of `no state matches` (UI-WEB-205) is `root class (expected <E>, found <F>)`, each list in the form of UI-WEB-596. `<E>` is the `class` value of the root of the sample of the nearest state or, when a set of several states is the nearest (UI-WEB-239), of the root of their composed result (UI-WEB-221), without parent classes. `<F>` is the whole `class` value of the root of the copy.
Both are the value as written between its quotes: order, spacing and character references are kept. So the lists show a class the parent does not own or the element owns, and a wrong order for one state (UI-WEB-195).
A root that has a `class` on one side only differs at `root class`, not at the attribute that stands in its place in the comparison (UI-WEB-479). When the two lists read the same, the difference is in how the attribute is written, for example its quotes or the spacing around `=`.

### UI-WEB-596 — A class list in the `root class` place is a JSON string, `none` for no `class` and `""` for an empty one, so the reason stays one line
- **kind:** req
- **depends:** UI-WEB-595

`<E>` and `<F>` of UI-WEB-595 are each written as a JSON string of the value: between double quotes, a double quote as `\"`, a backslash as `\\`, and a line feed, carriage return, tab, form feed or other control character escaped as JSON writes it, so the finding stays one line whatever the value holds. A root with no `class` attribute is the word `none` without quotes, and an empty `class` is `""`.
Examples: `root class (expected "btn btn-primary", found "btn")`, `root class (expected "btn", found none)`, `root class (expected none, found "")`.

### UI-WEB-597 — With a dropped state the reason is the difference to the nearest state first, then the note `state <S> dropped at <place>`
- **kind:** req
- **depends:** UI-WEB-196, UI-WEB-205, UI-WEB-232, UI-WEB-239, UI-WEB-461

When a state is dropped (UI-WEB-461), the reason is the whole `no state matches` reason of UI-WEB-205, then `; ` and the note `state <S> dropped at <place>`: `no state matches; <state> first differs at line <n>: <place>; state <S> dropped at <place>`, or, with unusable samples, `no state matches (unusable: <S1>,<S2>); <state> first differs at line <n>: <place>; state <S> dropped at <place>`.
`<state>` is the nearest state (UI-WEB-196) or set (UI-WEB-239, `compact,ghost`), chosen as without a dropped state, and the note is written also when it is `<S>`. There is always a nearest state here: a state is dropped only where the base state and two other states have a usable sample (UI-WEB-232), and each is compared.

### UI-WEB-603 — A name of `ownedAttributes` counts as declared on the root of the sample of every state of the element
- **kind:** req
- **depends:** UI-PAL-40, UI-PAL-41, UI-WEB-247, UI-WEB-251, UI-WEB-254, UI-WEB-255, UI-WEB-256, UI-WEB-430, UI-WEB-453, UI-WEB-606

For an element X whose own spec lists names (UI-PAL-40, UI-PAL-41), each counts as declared by the `data-ds-attr` (UI-WEB-247) of the root of the sample of every state of X, whether or not the root holds the mark. Wherever a rule speaks of a declared or owned attribute of a root, a listed name is one: the record on the instance, `refresh`, `check`, `convert` (UI-WEB-251, UI-WEB-254, UI-WEB-255, UI-WEB-256), the nested roots of a composite (UI-WEB-453) and the closed fill (UI-WEB-430). So a listed name of a nested element is a place of the composite exactly where one declared in the nested element's sample is.
Nothing is accepted without a record of the instance. A name on the root is declared in the spec or in each state sample that needs it, a name on an inner element only in the sample, as the text marks are; an unlisted one is compared as before. The refusal of a listed name is judged by UI-WEB-606, not sample by sample.

### UI-WEB-604 — The declaration in force on a root is the names of the sample in their order, then the listed names that it does not hold
- **kind:** req
- **depends:** UI-WEB-251, UI-WEB-252, UI-WEB-257, UI-WEB-603

The declaration in force on a root is the sample's own `data-ds-attr` names in their order, then the names of `ownedAttributes` (UI-WEB-603) that it lacks, in the order of the spec. It is the order in which an instance lists what it carries (UI-WEB-251) and in which carried attributes that the sample lacks are written (UI-WEB-252, UI-WEB-257).
A name in both places is one name and no finding. So adding the key with names that samples already declare rewrites no byte of an instance, save where a state sample's root writes a listed attribute that it does not declare: that attribute becomes owned, and the sample's value is no default.

### UI-WEB-605 — In a composition of several states a listed name is in force in every state, so it is never a conflict of the declaration
- **kind:** req
- **depends:** UI-WEB-221, UI-WEB-222, UI-WEB-223, UI-WEB-258, UI-WEB-260, UI-WEB-603, UI-WEB-604

A listed name (UI-WEB-603) is no part of the mark `data-ds-attr` that a state changes: the composed result has it in force whatever the states of the instance, after the names of the composed mark (UI-WEB-604). So a conflict (UI-WEB-222) at a listed attribute of the root is cleared as UI-WEB-223 and UI-WEB-260 clear one at a declared attribute, also when a named state drops or lacks a declaration of the sample.
A conflict at the mark itself stays an `EMBED-STATE-CONFLICT` (UI-WEB-258), listed names or none.

### UI-WEB-606 — A refused name of `ownedAttributes` is one `EMBED-OWNED-REFUSED` line per element, at the spec
- **kind:** req
- **depends:** UI-WEB-248, UI-WEB-261, UI-WEB-262, UI-WEB-264, UI-WEB-380, UI-WEB-603

The line is `EMBED-OWNED-REFUSED <spec> <ID> <reason>`: `<spec>` is the spec file of the element, written as the files of other findings are, with no line number, `<ID>` is the element, and `<reason>` is the text of UI-WEB-264 for the first name of the list that UI-WEB-248 refuses, with its blocking stylesheets (UI-WEB-261, UI-WEB-262).
One line is printed for an element, whatever its states and the number of refused names. `style` is admitted only when the own `customProperties` of the element is non-empty, as for a root (UI-WEB-380).

### UI-WEB-607 — `check` and `refresh` judge the listed names of every element, whether or not an instance or a sample uses them
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-154, UI-WEB-162, UI-WEB-164, UI-WEB-370, UI-WEB-382, UI-WEB-603, UI-WEB-606

Both commands judge the `ownedAttributes` of every palette element that holds it and print the line of UI-WEB-606, also for an element that no sample embeds and whose states hold no sample. `--elements`, `--only` and `--release` narrow nothing here.
The line is a finding like the others: it sorts with them (UI-WEB-153, UI-WEB-162), fails the run with exit status 1 and no `ui-web-embed: OK` line, counts in no total and has no debt form (UI-WEB-164). `refresh` leaves the spec as it is and still rewrites the instances of other elements (UI-WEB-154). A sample that itself declares a refused name keeps its own finding (UI-WEB-370).
Where the list holds an admitted `style` (UI-WEB-603), the root `style` value of every state sample is judged as UI-WEB-382 says, also in a sample without `data-ds-attr`.

### UI-WEB-608 — An element with a refused listed name has no usable sample: its instances and copies are left as they are
- **kind:** req
- **depends:** UI-WEB-182, UI-WEB-205, UI-WEB-263, UI-WEB-387, UI-WEB-606

When a listed name is refused (UI-WEB-606), the sample of no state of the element can be a source. Each instance of the element is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182) and is left untouched with everything inside it, and each copy of it is `CONVERT-UNMATCHED` with the reason `sample unusable: <reason>` (UI-WEB-205, UI-WEB-263), `<reason>` being that of UI-WEB-606, as UI-WEB-387 says for a refused declaration of a sample.

### UI-WEB-609 — Two states whose only difference is a listed attribute of the root are `EMBED-STATE-INDISTINCT`
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-457, UI-WEB-603

The neutral form (UI-WEB-391) empties the value of a listed attribute where a sample carries it, as for a declared one. So two states whose samples differ only in the value or the presence of such an attribute on the root, or on a nested root of a composite (UI-WEB-457), are `EMBED-STATE-INDISTINCT` (UI-WEB-390), although undeclared they are distinct. Where both samples carry the attribute, its place in the start tag stays part of the form; one that a sample lacks makes no difference, by presence, value or place (UI-WEB-396).

### UI-WEB-610 — Where no spec holds `ownedAttributes` nothing changes
- **kind:** req
- **depends:** UI-PAL-40, UI-WEB-155, UI-WEB-161, UI-WEB-603

Where no spec of the palette holds the key (UI-PAL-40), every spec, sample, instance and copy has the verdict, every finding, every written byte and the exit status that it has without it (UI-WEB-155, UI-WEB-161). The declarations of the samples stay valid and need not move to a spec.

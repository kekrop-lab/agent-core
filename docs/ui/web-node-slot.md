### UI-WEB-485 — `data-ds-slot` on the root of a nested instance in the sample of X is a node slot when the nested element marks no slot of that name, and the whole nested node is its default content
- **kind:** req
- **depends:** UI-WEB-152, UI-WEB-174, UI-WEB-175, UI-WEB-176, UI-WEB-181, UI-WEB-190, UI-WEB-330, UI-WEB-471, UI-WEB-493

`data-ds-slot="<name>"` on the root of an instance nested in the sample of an element X, outside every fill (an element tagged with `data-ds` and `data-ds-state`, UI-WEB-152) or inside an own fill of X (UI-WEB-471, UI-WEB-493), is a node slot of X when the sample of the nested element marks no slot `<name>`, content slot or node slot (UI-WEB-175), in any state the instance names: the whole nested node, from its start tag to its end tag, is the default content of the slot `<name>` of X. `<name>` is a name of UI-WEB-174, one slot of X (UI-WEB-175).
Every other use keeps its meaning. A name that the nested element marks as a slot is still the record of that instance (UI-WEB-176, UI-WEB-330); a value that is no name of UI-WEB-174 is no node slot and stays `EMBED-NO-SLOT` at the nested instance (UI-WEB-181); an unmarked copy, an element with no `data-ds`, the own element of a sample and a sample of a screen or a layout read it as UI-WEB-175 and UI-WEB-330 say.

### UI-WEB-486 — An instance of X fills a node slot with one element that carries the record of the slot where the nested node stands, and the fill is opaque to X
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-176, UI-WEB-178, UI-WEB-179, UI-WEB-190, UI-WEB-485, UI-WEB-487, UI-WEB-525, UI-WEB-527

The fill of a node slot is the element itself, where the fill of a content slot is the markup inside the element (UI-WEB-176): the element of the instance that carries the record of the slot (UI-WEB-525, UI-WEB-527) with its name and stands where the nested node stands in the expansion: one element, whether an instance of another element, an unmarked copy or plain markup. It is opaque to X as any fill is (UI-WEB-190): `refresh` keeps it as written, and `check` and `refresh` judge the instances in it, itself included, on their own, the parent of such an instance being X as for any instance in a fill (UI-WEB-179).
The attribute is the record of X and no record of the element that carries it: that element is judged as if the attribute were not on it, and when it is an instance `refresh` writes the attribute at its place among its records (UI-WEB-178) and `check` finds no drift at it. An instance that fills no node slot carries no record and has the default nested node (UI-WEB-487).

### UI-WEB-487 — The expansion writes the fill of a node slot in place of the nested node, and an instance that lost the record is drift
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-177, UI-WEB-180, UI-WEB-181, UI-WEB-189, UI-WEB-339, UI-WEB-485, UI-WEB-486

The expansion of an instance of X (UI-WEB-177) writes at the place of a node slot the element of the fill as the instance has it, with the attribute on it; with no fill it writes the nested node expanded by its own element (UI-WEB-180), without the `data-ds-slot` of the slot, as it removes every mark of X that is neither overridden nor filled. An instance whose bytes differ from the expansion outside the fill is drift (UI-WEB-161), and `refresh` writes the expansion over it, the fill kept.
An instance whose element at the place has lost the attribute fills nothing: it is drift, and `refresh` writes the default node over the element, as for a content slot whose record is lost (UI-WEB-339). A node slot named twice in an instance is `EMBED-NO-SLOT` (UI-WEB-189), and an entry or a slot named for a record inside the default node is `EMBED-NO-TARGET` or `EMBED-NO-SLOT` (UI-WEB-181).

### UI-WEB-488 — `convert` matches a copy of X at a node slot when the copy holds exactly one element there, and the place is no other difference
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-197, UI-WEB-198, UI-WEB-200, UI-WEB-205, UI-WEB-418, UI-WEB-485

A copy of X matches a state whose sample has a node slot (UI-WEB-485) when it holds exactly one element at the place of the nested node, whatever its tag, attributes and content: that element is the fill, and the place is one of those where a copy may differ (UI-WEB-418). A copy that holds the default node there, byte-equal as UI-WEB-194 compares it, or the instance that a nested copy has become (UI-WEB-197), has no fill. A copy that holds there only text or whitespace, no node or several elements does not match, and the first difference is named by the place `text` or `element <tag>` (UI-WEB-205).
A node slot is never inferred: no command writes it into a sample, and a difference at the place of a node slot is neither a text nor a content slot to infer at the parent (UI-WEB-198, UI-WEB-200).

### UI-WEB-489 — `convert` writes the fill of a node slot as the record on the element of the copy, and a second run changes nothing
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-193, UI-WEB-197, UI-WEB-202, UI-WEB-203, UI-WEB-204, UI-WEB-212, UI-WEB-486, UI-WEB-488, UI-WEB-529, UI-WEB-531

The converted instance records the fill of a node slot with `data-ds-fill="<name>"` on the element that the copy holds at the place (UI-WEB-488, UI-WEB-531): after the last attribute of its start tag when it is plain markup (UI-WEB-202), and at the place of UI-WEB-529 among its records when it is an instance or a copy that `convert` turns into one first (UI-WEB-197, UI-WEB-486). A fill equal to the default node is recorded as nothing (UI-WEB-204), and no other byte of the copy changes (UI-WEB-203).
A copy in the fill is judged as any copy in a fill (UI-WEB-212): when it stays unconverted it is reported on every run, for the record on it is no instance mark of its element (UI-WEB-193). A second `convert` finds the converted copy as an instance and changes nothing.

### UI-WEB-490 — A node slot that breaks the rules of the marks is refused as `EMBED-NODE-SLOT <file>:<line> <name> <reason>`, judged on every sample
- **kind:** req
- **depends:** UI-WEB-162, UI-WEB-164, UI-WEB-175, UI-WEB-335, UI-WEB-338, UI-WEB-373, UI-WEB-397, UI-WEB-401, UI-WEB-402, UI-WEB-485

`<file>:<line>` is the start tag of the nested root, `<name>` the value as written, and `<reason>` one of two texts: `name already a slot of the element` (a slot element of the own markup of X, another node slot or a node that passes a record through already holds the name, UI-WEB-175, UI-WEB-335, UI-WEB-338); `closed slot on a node slot` (the root carries `data-ds-closed-slot`, UI-WEB-397).
`check` and `refresh` judge every sample file they read, the state samples of every palette element included, as UI-WEB-402 says for the other refusal of the marks: the line sorts with the other findings (UI-WEB-162), fails the run, has no debt form (UI-WEB-164), and `refresh` writes no correction and leaves the file as it is (UI-WEB-373). One line is printed per refused root. When both reasons hold on one root the reason is the name clash, and a root whose name an earlier node slot of the sample holds, refused or not, has the name clash.

### UI-WEB-491 — A sample with a refused node slot is unusable as a source, and a fill whose element marks the name itself is refused at the instance
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-181, UI-WEB-182, UI-WEB-205, UI-WEB-263, UI-WEB-403, UI-WEB-486, UI-WEB-490, UI-WEB-526, UI-WEB-527

Each instance of X that reaches a sample with a refused node slot (UI-WEB-490) is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182), and each copy of X is `CONVERT-UNMATCHED` with the reason `sample unusable: <reason>` (UI-WEB-205), the `<reason>` being `node slot refused: ` followed by the reason of UI-WEB-490 for the first refused element in document order, as UI-WEB-403 does for a closed slot (UI-WEB-263).
An instance of X whose fill, recorded by `data-ds-slot` (UI-WEB-527), is an instance of an element whose sample marks the name as a slot, content or node, in a state it names would carry one attribute for two slots, so it is `EMBED-NO-SLOT` (UI-WEB-181) and left untouched; recorded by `data-ds-fill` it is no clash (UI-WEB-526).

### UI-WEB-492 — The neutral form of a state sample empties the node of every node slot, so two states that differ only inside it are `EMBED-STATE-INDISTINCT`
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-190, UI-WEB-390, UI-WEB-391, UI-WEB-485, UI-WEB-486

The records inside the nested node are its default content, no marks of X (UI-WEB-190). The neutral form of the sample of a state of X (UI-WEB-391) removes the whole nested node of every node slot (UI-WEB-485), as it empties the content of a slot (UI-WEB-175), since an instance of X may replace it by its own element (UI-WEB-486). Two states of X whose samples differ only inside such a node are indistinct, so `check` reports the pair (UI-WEB-390), and a state with a node slot differs from a state with none at that place.

### UI-WEB-493 — A node slot may stand on the root of a nested instance inside an own fill of X, as a mark of X told apart by its node
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-190, UI-WEB-431, UI-WEB-471, UI-WEB-472, UI-WEB-473, UI-WEB-485

`data-ds-slot="<name>"` on the root of an instance nested inside an own fill of the sample of X (UI-WEB-471), to any depth, is a node slot of X on the conditions of UI-WEB-485: `<name>` is a name of UI-WEB-174 and the nested element marks no slot of that name in any state the instance names. The whole nested node is then the default content of that slot, and the records inside it are no marks of X (UI-WEB-190, UI-WEB-472).
It is a mark of X for `check`, `refresh` and `convert`, told apart by its node as the marks of UI-WEB-472 are (UI-WEB-473): by the path of UI-WEB-431 to the root of the nested instance, with the kind `node slot` and the name. Two node slots of one sample with one name are two marks of X, and a name that another slot of X holds is no clash.
### UI-WEB-494 — An instance of X fills a node slot of an own fill at its place, and `refresh` keeps the fill and `check` accepts it
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-179, UI-WEB-486, UI-WEB-487, UI-WEB-493, UI-WEB-525, UI-WEB-527

The fill of a node slot of UI-WEB-493 is the element of the instance that carries the record of the slot, `data-ds-fill` or `data-ds-slot` (UI-WEB-525, UI-WEB-527), with the name and stands where the nested node stands in the expansion, inside the own fill as the instance holds it, found by that place and not by the name alone. It is read as a fill of X although the own fill lies in the content of a slot element of the nested instance, and it is opaque to X, as UI-WEB-486 says.
`refresh` keeps the element as written and a second run changes nothing, `check` accepts it and finds no drift at it, and the instances in it are judged on their own with X as their parent (UI-WEB-179). With no element at the place the expansion writes the default node, and an element at the place that has lost the attribute is drift, as UI-WEB-487 says.

### UI-WEB-495 — `convert` matches and writes a node slot of an own fill as it does one outside every fill
- **kind:** req
- **depends:** UI-WEB-197, UI-WEB-204, UI-WEB-475, UI-WEB-488, UI-WEB-489, UI-WEB-493, UI-WEB-494

A copy of X that holds exactly one element at the place of a node slot of UI-WEB-493 matches there, the place being one where a copy may differ (UI-WEB-475) with every other byte of the own fill equal to the expansion. The converted instance records the element as UI-WEB-489 says, with `data-ds-fill="<name>"` on it at that place inside the own fill, and passes `check` and `check --release`.
A copy that holds the default node there, text only, no node or several elements there, and a difference elsewhere in the own fill, are as UI-WEB-488 and UI-WEB-475 say. The nested copies are converted first (UI-WEB-197), and a second `convert` changes nothing (UI-WEB-204).

### UI-WEB-496 — A `data-ds-slot` record on a nested root in an own fill that is no node slot keeps its meaning and is no mark of X, and no node slot there is refused
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-176, UI-WEB-181, UI-WEB-182, UI-WEB-472, UI-WEB-485, UI-WEB-490, UI-WEB-491, UI-WEB-493

In an own fill a `data-ds-slot` record stays the record of the nested instance when the nested element marks that name as a slot, and is no mark of X, and prints no `EMBED-NODE-SLOT`, when the value is no name of UI-WEB-174 or the root carries `data-ds-closed-slot` (UI-WEB-472). The findings that such a record gave before stand: `EMBED-NO-SLOT` at the nested instance whose element marks no such slot (UI-WEB-181), and `EMBED-SOURCE-UNPARSABLE` at an instance that reaches the sample (UI-WEB-182). A node slot of UI-WEB-493 is judged for no name clash, so `EMBED-NODE-SLOT` (UI-WEB-490) is never printed for a root inside an own fill, and no instance or copy is made unusable by one (UI-WEB-491).
A node slot outside every fill keeps UI-WEB-485, UI-WEB-490 and UI-WEB-491 unchanged, and an instance whose fill is an instance of an element that marks the name itself is `EMBED-NO-SLOT` there as before.

### UI-WEB-497 — The neutral form of a state sample empties the node of a node slot in an own fill too
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-476, UI-WEB-492, UI-WEB-493

The neutral form of the sample of a state (UI-WEB-391) removes the whole nested node of a node slot of UI-WEB-493 wherever it lies, below a slot listed in `data-ds-closed-slot` or not, as it does for a node slot outside every fill (UI-WEB-492). Two states that differ only inside such a node are `EMBED-STATE-INDISTINCT` (UI-WEB-390), while the own fill around it is kept as UI-WEB-476 says.

### UI-WEB-498 — A sample that is valid without a node slot of an own fill keeps its findings, and a copy that converts keeps its bytes
- **kind:** req
- **depends:** UI-WEB-207, UI-WEB-472, UI-WEB-476, UI-WEB-493, UI-WEB-496

A sample with no `data-ds-slot` record on the root of a nested instance inside an own fill that is a node slot of UI-WEB-493 is read, and reported, exactly as before: the same findings, no new one. A copy that converts to the same bytes with the same `CONVERT-COPY` line (UI-WEB-207) before the node slot of an own fill is marked converts so after it, the node slot being a place where a copy may differ only once the sample marks it.
An instance that holds no element at such a place has the default node and is no drift (UI-WEB-493), so no instance written before the mark is marked is changed by `check` or `refresh`.

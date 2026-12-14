### UI-WEB-537 — `data-ds-open-slot` on a slot node inside a closed fill in the sample of X names the slot that X opens to its instances
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-397, UI-WEB-430, UI-WEB-437

`data-ds-open-slot` holds one slot name, written as the names of UI-WEB-175, on the element that carries the `data-ds-slot` record of a nested instance at a place inside a closed fill where UI-WEB-430 lets a mark pass through. The value is equal to the name of the `data-ds-slot` that the same element carries, and that slot is the one that X opens: it is a mark of X (UI-WEB-430) although the content that the sample of X holds in it has child elements, where UI-WEB-437 would close it implicitly.
The attribute is written by the author of the sample of X: no command infers it from a copy, from a pair of states or from a count of child elements. Without it every slot is judged as UI-WEB-437 says.

### UI-WEB-538 — The opened slot is a place of X, its content is the instance's own, and the marks of the nested instances inside it are no marks of X
- **kind:** req
- **depends:** UI-WEB-181, UI-WEB-190, UI-WEB-430, UI-WEB-431, UI-WEB-537

The `data-ds-slot` record at a node that carries `data-ds-open-slot` is a mark of X, told by its node in the closed fill and not by its name (UI-WEB-431): an instance of X fills it with any content, none, text or any number of elements, and is never `EMBED-NO-SLOT` for it (UI-WEB-181). The content that the sample of X holds there is the default of the slot.
The content is the fill of an open slot (UI-WEB-430): the nested instances inside it and their marks are the instance's own and no marks of X, and the nodes in it are opaque to X as UI-WEB-190 says.

### UI-WEB-539 — The expansion writes the opened slot with the content of the instance, `refresh` keeps it paired by node, and `check` reports no drift there
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-333, UI-WEB-399, UI-WEB-431, UI-WEB-432, UI-WEB-436, UI-WEB-538

The expansion of an instance of X writes the opened slot with the content of the `data-ds-slot` record that the instance carries at the same node (UI-WEB-431), and with the content that the sample holds where it carries none (UI-WEB-333), as UI-WEB-432 says of any mark; the rest of the closed fill is written as the sample holds it (UI-WEB-399). The record and the attribute `data-ds-open-slot` stay on the node, the attribute after the record.
`refresh` keeps the content of the instance at that node whatever it holds, a count of child elements that differs from the sample's included, and a second run changes nothing (UI-WEB-155). `check` reports an instance as drift exactly when `refresh` would rewrite it (UI-WEB-161), so it reports none for that content; a content that cannot be paired is told by UI-WEB-436.

### UI-WEB-540 — `convert` treats the opened slot as a place of X: a copy that holds any content there matches, and the instance written for it carries that content
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-197, UI-WEB-212, UI-WEB-418, UI-WEB-431, UI-WEB-434, UI-WEB-538

A difference between a copy of X and the sample of a state inside an opened slot is a place where the copy may differ (UI-WEB-194, UI-WEB-418), as at any mark inside a closed fill (UI-WEB-434): the copy holds other elements, any number of child elements, text or nothing there, and still matches. The content of the copy at that node becomes the content of the `data-ds-slot` record of the new instance of X, paired by node (UI-WEB-431), and a second `convert` changes nothing.
The nested copies in the content are judged as UI-WEB-197 and UI-WEB-212 say for an open, filled slot, since the content is opaque to X (UI-WEB-538).

### UI-WEB-541 — The neutral form empties the opened slot, so two states that differ only inside it are `EMBED-STATE-INDISTINCT`
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-433, UI-WEB-437, UI-WEB-538

The neutral form of the sample of a state of X (UI-WEB-391) empties the content of an opened slot like that of any mark inside a closed fill (UI-WEB-433), the elements in it included; the record and the attribute stay as written (UI-WEB-396). Two states of X whose samples differ only inside an opened slot, in a text or in any number of child elements, are therefore indistinct (UI-WEB-390), since no instance can tell them apart by what it owns.
The exception that UI-WEB-437 makes for a slot closed implicitly, whose content is compared as written, does not hold for an opened slot. Why: a slot that holds elements and is emptied in the neutral form would hide the structure of the state (UI-WEB-433); the attribute is the author's explicit choice of that. Two states that differ elsewhere in the closed fill are distinct as UI-WEB-433 says.

### UI-WEB-542 — The attribute is valid on the slot element of a nested instance at a place inside a closed fill that UI-WEB-430 passes through, and on a slot of text only it changes nothing
- **kind:** req
- **depends:** UI-WEB-330, UI-WEB-427, UI-WEB-430, UI-WEB-435, UI-WEB-437, UI-WEB-537

`data-ds-open-slot` is valid on an element that stands at a place inside the fill of a closed slot, written or implicit, at any depth (UI-WEB-435), where UI-WEB-430 lets a mark pass through: the nearest `data-ds` ancestor-or-self of the element is a nested root (an instance of another element, or an unmarked copy of one) and no fill of an open slot lies between the element and that root, as UI-WEB-427 says of `data-ds-closed-slot`. The place is the position of the element, not its record: an element whose nearest `data-ds` ancestor-or-self is the own element of X, a place outside every closed fill (UI-WEB-330) and a place inside the content of an opened slot are no such place, a plain element there included.
On a slot whose content holds text only the attribute is valid and changes nothing: the slot is a mark of X as UI-WEB-437 says.

### UI-WEB-543 — A value that is not the slot name of its node, a node that carries `data-ds-closed-slot` too, or an attribute outside a place of UI-WEB-542 is refused as `EMBED-OPEN-SLOT <file>:<line> <name> <reason>`
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-397, UI-WEB-401, UI-WEB-427, UI-WEB-537, UI-WEB-542, UI-WEB-544

`<file>:<line>` is the start tag of the element that carries the attribute, `<name>` the value as written, or `-` for an empty value, and `<reason>` one of three texts, the first that holds winning: `outside a closed fill` for an element at no place of UI-WEB-542 and UI-WEB-544, a plain element on the own markup of X included; `closed and opened on one node` for an element that also carries `data-ds-closed-slot`, whatever its value; `no slot record of that name on the node` for an element at a place of UI-WEB-542 whose `data-ds-slot` name is not equal to the value (another name, several names, an empty value, and no `data-ds-slot`: the root of a nested instance or a plain element inside it), as UI-WEB-401 says of its attribute.
One line is printed for each element that carries a refused attribute. The `data-ds-closed-slot` of that element is judged by UI-WEB-401 on its own.

### UI-WEB-544 — The attribute belongs to the sample of the element whose markup holds it, and elsewhere it stands only where the expansion of an instance writes it
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-399, UI-WEB-427, UI-WEB-537, UI-WEB-542, UI-WEB-543

`data-ds-open-slot` is valid at a place of UI-WEB-542 in the sample of the element X whose markup holds it (UI-WEB-537). Outside that sample (in a screen, in a layout, in a fill of another instance, or on a nested instance written by hand in a fill) it is valid only at the node where the expansion of an instance writes it from that instance's own sample (UI-WEB-177, UI-WEB-399), as UI-WEB-427 says of `data-ds-closed-slot`: the node of the sample of the element of that instance that carries the attribute, written into the expansion as the sample holds it.
Anywhere else it is refused as `EMBED-OPEN-SLOT` with the reason `outside a closed fill` (UI-WEB-543): on the own markup of X outside every closed fill, on the record of a nested instance in a fill whose own sample does not write the attribute there, and on the markup of a screen or a layout outside the expansions of instances.

### UI-WEB-545 — `check` and `refresh` judge every sample for `EMBED-OPEN-SLOT`, the line fails the run, and a sample with a refused attribute is unusable as a source
- **kind:** req
- **depends:** UI-WEB-154, UI-WEB-162, UI-WEB-164, UI-WEB-182, UI-WEB-205, UI-WEB-263, UI-WEB-370, UI-WEB-372, UI-WEB-373, UI-WEB-402, UI-WEB-403, UI-WEB-543

Every sample file that `check` and `refresh` read is judged for the attribute, the state samples of every palette element included (UI-WEB-370), and `--elements`, `--only` and `--release` narrow nothing (UI-WEB-372). The line of UI-WEB-543 sorts with the other findings (UI-WEB-162) and fails the run, with no `ui-web-embed: OK` line; it counts in no total and has no debt form (UI-WEB-164). `refresh` prints it, writes no correction and leaves the file as it is (UI-WEB-373); the other samples are still rewritten (UI-WEB-154).
As UI-WEB-403 says of `data-ds-closed-slot`: each instance that reaches such a sample is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182), and each copy of X is `CONVERT-UNMATCHED` with the reason `sample unusable: open slot refused: ` and the reason of UI-WEB-543 (UI-WEB-205, UI-WEB-263), for the first refused element in document order, a refused `data-ds-closed-slot` before a refused `data-ds-open-slot` on one element.

### UI-WEB-546 — `data-ds-open-slot` composes as any attribute of a state sample
- **kind:** req
- **depends:** UI-WEB-220, UI-WEB-221, UI-WEB-222, UI-WEB-225, UI-WEB-243, UI-WEB-426, UI-WEB-537

In the own changes of a named state (UI-WEB-220) the attribute is an attribute value that the state sets, adds or removes on the node of the slot element, as UI-WEB-426 says of `data-ds-closed-slot`. The composition (UI-WEB-221) keeps it when the base state and every named state agree on it. Two named states that set it to different values, or one that sets it and another that removes it, are `EMBED-STATE-CONFLICT` at `attribute <path> data-ds-open-slot` (UI-WEB-222, UI-WEB-243).
The marks of a combination are those of the composed result (UI-WEB-225): a slot is opened in an instance of several states exactly when the composed result carries the attribute on its node.

### UI-WEB-547 — A state that adds or removes `data-ds-open-slot` conflicts with any other named state that changes the content of that slot element, and no instance clears that conflict
- **kind:** req
- **depends:** UI-WEB-222, UI-WEB-223, UI-WEB-236, UI-WEB-243, UI-WEB-429, UI-WEB-428, UI-WEB-546

When a named state adds the attribute to a slot element of the base sample or removes it, and another named state changes anything inside that element (a text, or a node that it adds or removes), the two are `EMBED-STATE-CONFLICT` at `attribute <path> data-ds-open-slot`, `<path>` being the path of the slot element (UI-WEB-243), as UI-WEB-428 says for `data-ds-closed-slot`. The tool never picks a side (UI-WEB-222), and the pair is reported in the order of the palette.
The attribute is no place that an instance fills, so UI-WEB-223 clears none of these conflicts and the instance is left untouched. A set of states that conflict there is `CONVERT-UNMATCHED` with the reason `states conflict at <place>: <S1>,<S2>` (UI-WEB-236, UI-WEB-429).

### UI-WEB-548 — `convert` keeps an existing `data-ds-open-slot` as written and writes none, and a sample without the attribute is judged as before
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-419, UI-WEB-437, UI-WEB-442, UI-WEB-537, UI-WEB-540

`convert` leaves the attribute on its element, byte for byte, in every sample it rewrites, and writes it into no sample and no copy. The instance it writes for a matched copy carries the attribute where the expansion of the matched state writes it, and at that node the attribute is no difference when a copy is compared with the expansion (UI-WEB-194, UI-WEB-442). An element tagged with `data-ds` that carries the attribute and no `data-ds-state` is `CONVERT-UNMATCHED` with the reason `marks without a state` (UI-WEB-419). A second run of `refresh` or `convert` changes nothing.
In a sample that holds no `data-ds-open-slot` every rule behaves as UI-WEB-437 says: a copy whose slot holds a count of child elements that the sample does not hold is `CONVERT-UNMATCHED`.

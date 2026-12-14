### UI-WEB-397 — `data-ds-closed-slot` on a passed-through slot node in the sample of X names the slot that X fills itself
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-176, UI-WEB-330, UI-WEB-430

`data-ds-closed-slot` holds one slot name, written as the names of UI-WEB-175, on the element that carries the `data-ds-slot` record of a nested instance at a place that UI-WEB-330 or UI-WEB-430 lets a mark pass through. The value is equal to the name of the `data-ds-slot` that the same element carries, and that slot is the one X fills itself.
The attribute is written by the author of the sample of X: no command infers it from a duplicated name, from a pair of states or from a copy. Without it every record passes through exactly as UI-WEB-330 says. With it only the slot as a whole leaves the places of X; the marks inside its fill stay marks of X (UI-WEB-430).

### UI-WEB-398 — A listed slot is no mark of X, and an instance of X carries no fill for it
- **kind:** req
- **depends:** UI-WEB-181, UI-WEB-330, UI-WEB-331, UI-WEB-335, UI-WEB-338, UI-WEB-397, UI-WEB-430

The `data-ds-slot` record at a node that carries `data-ds-closed-slot` is no mark of X (UI-WEB-330, UI-WEB-331): it takes no part in the count of UI-WEB-335 and never meets a mark of the same name on the own markup of X (UI-WEB-338), so two nested instances may each close a slot of one name, and a closed name may also be a mark of X elsewhere. The marks of the nested instances inside its fill are marks of X (UI-WEB-430).
An instance of X that fills a closed name has no place for it and is `EMBED-NO-SLOT` (UI-WEB-181), as for any slot that the sample of X does not mark.

### UI-WEB-399 — The fill of a listed slot is the own markup of X: the expansion writes it, `refresh` keeps it and `check` compares it, outside the marks inside it
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-177, UI-WEB-178, UI-WEB-190, UI-WEB-332, UI-WEB-333, UI-WEB-397, UI-WEB-398, UI-WEB-430, UI-WEB-432

The markup between the tags of a listed slot element is written by the expansion of an instance of X as the sample of X holds it (UI-WEB-177), as any markup of X outside a mark, and at the marks inside it (UI-WEB-430) the values of the instance stand (UI-WEB-432). Both the `data-ds-slot` record and the `data-ds-closed-slot` attribute stay on the node in every expansion, in the place of the record (UI-WEB-332, UI-WEB-178).
An instance of X whose bytes differ from that expansion inside the fill, outside the marks, is drift (UI-WEB-161), and `refresh` writes the expansion over it; a change of the fill in the sample of X reaches every instance. The nested instances in the fill are judged on their own, as UI-WEB-190 says. No instance of X is judged for a record at the node, since X has no mark there (UI-WEB-333).

### UI-WEB-400 — The fill of a listed slot is the own markup of X for `EMBED-STATE-INDISTINCT`, so two states that differ inside it outside its marks are distinct
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-398, UI-WEB-399, UI-WEB-433

The neutral form of the sample of a state of X (UI-WEB-391) empties no listed slot: its fill is no place that an instance of X owns, and it is compared as written, the attribute `data-ds-closed-slot` included as a mark (UI-WEB-396), but for the places of the marks inside it, which are emptied (UI-WEB-433). Two states of X whose samples differ only inside the fill of a listed slot, at a place outside those marks, are distinct, so there is no `EMBED-STATE-INDISTINCT` for the pair (UI-WEB-390).
The same two states without the attribute are indistinct as before, since the passed-through fill is then emptied.

### UI-WEB-401 — A value that is not the slot name of its node, or an attribute outside a passed-through place, is refused as `EMBED-CLOSED-SLOT <file>:<line> <name> <reason>`
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-397, UI-WEB-427

`<file>:<line>` is the start tag of the element that carries the attribute, `<name>` the value as written, or `-` for an empty value, and `<reason>` one of two texts. `no slot record of that name on the node` stands for a value that is not equal to the `data-ds-slot` name of the same element: another name, several names, an empty value, and an element with no `data-ds-slot`. `outside a passed-through place` stands for an attribute at a place that UI-WEB-427 does not allow; the second reason wins when both hold.
One line is printed for each element that carries a refused attribute, so two such elements in one file print two.

### UI-WEB-402 — `check` and `refresh` judge every sample for `EMBED-CLOSED-SLOT`, the line fails the run, and `refresh` leaves the file as it is
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-154, UI-WEB-162, UI-WEB-164, UI-WEB-372, UI-WEB-370, UI-WEB-373, UI-WEB-393, UI-WEB-401

Every sample file that `check` and `refresh` read is judged for the attribute, the state samples of every palette element included whether or not an instance reaches them (UI-WEB-370), and `--elements`, `--only` and `--release` narrow nothing, as UI-WEB-372 and UI-WEB-393 say for the other judgements of the samples. The line of UI-WEB-401 sorts with the other findings (UI-WEB-162) and fails the run: exit status 1 and no `ui-web-embed: OK` line; it counts in no total of that line and has no debt form (UI-WEB-164).
`refresh` prints the same line, writes no correction and leaves the file byte for byte as it is, as UI-WEB-373 does for a refused declaration; the instances of the other samples are still rewritten (UI-WEB-154).

### UI-WEB-403 — A sample with a refused `data-ds-closed-slot` is unusable as a source, and what an instance or a copy that reaches it reports
- **kind:** req
- **depends:** UI-WEB-182, UI-WEB-205, UI-WEB-263, UI-WEB-387, UI-WEB-401

A sample of X that holds an attribute refused by UI-WEB-401 breaks the rules of the marks (UI-WEB-387): each instance of X that reaches it is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182), and each copy of X is `CONVERT-UNMATCHED` with the reason `sample unusable: <reason>` (UI-WEB-205). The `<reason>` of the line (UI-WEB-263) is `closed slot refused: ` followed by the reason of UI-WEB-401 for the first refused element of the sample in document order.

### UI-WEB-404 — `convert` keeps an existing `data-ds-closed-slot` as written and writes one only where the expansion of the matched state writes it
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-397, UI-WEB-398, UI-WEB-419, UI-WEB-434, UI-WEB-442

`convert` leaves the attribute on its element, byte for byte, in every sample it rewrites, and it writes it into no sample and no copy; the instance it writes for a matched copy carries the attribute where the expansion writes it, and the attribute is no difference when a copy is compared with the expansion of a state (UI-WEB-442). The marks inside the fill are compared as UI-WEB-434 says. An element tagged with `data-ds` that carries the attribute and no `data-ds-state` is left as it is and reported as `CONVERT-UNMATCHED` with the reason `marks without a state` (UI-WEB-419).
A second run of `refresh` or `convert` over a sample that holds the attribute changes nothing.

### UI-WEB-419 — An instance, an extension and an element with marks and no state are left as they are, the last as `CONVERT-UNMATCHED` with the reason `marks without a state`
- **kind:** req
- **depends:** UI-WEB-159, UI-WEB-176, UI-WEB-193, UI-WEB-205, UI-WEB-212, UI-WEB-397, UI-WEB-537

An element with `data-ds-state` is an instance already: `convert` skips the instance itself with no line, and judges the unmarked copies in its filled slots (UI-WEB-212). An element with a non-empty `data-ds-change` is an extension (UI-WEB-159), left as it is with everything inside it, with no line. An element with `data-ds-text`, `data-ds-slot`, `data-ds-class`, `data-ds-attr`, `data-ds-closed-slot` or `data-ds-open-slot` and no `data-ds-state` is left as it is and reported as `CONVERT-UNMATCHED` with the reason `marks without a state` (UI-WEB-205).

### UI-WEB-426 — `data-ds-closed-slot` composes as any attribute of a state sample, and a state's change of the fill of a closed slot is that state's own change
- **kind:** req
- **depends:** UI-WEB-220, UI-WEB-221, UI-WEB-222, UI-WEB-225, UI-WEB-243, UI-WEB-397, UI-WEB-399

In the own changes of a named state (UI-WEB-220) the attribute is an attribute value that the state sets, adds or removes on the node of the slot element, and the fill inside that element is markup of X like any other (UI-WEB-399), so a change of the fill is a change of the state that makes it. The composition (UI-WEB-221) keeps the attribute when the base state and every named state agree on it. Two named states that set it to different values, or one that sets it and another that removes it, are `EMBED-STATE-CONFLICT` at `attribute <path> data-ds-closed-slot` (UI-WEB-222, UI-WEB-243).
The marks of a combination are those of the composed result (UI-WEB-225): a slot is closed in an instance of several states exactly when the composed result carries the attribute on its node.

### UI-WEB-428 — A state that adds or removes `data-ds-closed-slot` conflicts with any other named state that changes the content of that slot element
- **kind:** req
- **depends:** UI-WEB-220, UI-WEB-222, UI-WEB-243, UI-WEB-426

When a named state adds the attribute to a slot element of the base sample or removes it, and another named state changes anything inside that element (a text, or a node that it adds or removes), the two are `EMBED-STATE-CONFLICT` at `attribute <path> data-ds-closed-slot`, `<path>` being the path of the slot element (UI-WEB-243). The tool never picks a side (UI-WEB-222): a combination therefore never closes or reopens a slot while another of its states changes what that slot holds.
The conflict is reported for the pair of states in the order of the palette, as for any other conflict, and a combination in which only one state touches the slot element or its content is composed as UI-WEB-426 says.

### UI-WEB-429 — A conflict at a closed slot is never cleared by an instance, and `convert` of a combination judges the attribute as it judges the other attributes
- **kind:** req
- **depends:** UI-WEB-223, UI-WEB-230, UI-WEB-236, UI-WEB-398, UI-WEB-404, UI-WEB-426, UI-WEB-428, UI-WEB-438, UI-WEB-442, UI-WEB-461

An instance of X cannot fill a closed slot (UI-WEB-398), so the conflicts of UI-WEB-426 and UI-WEB-428, and a conflict inside the fill of a closed slot, lie at no place that the instance overrides or fills: UI-WEB-223 clears none of them, and the instance is left untouched with `EMBED-STATE-CONFLICT`. A conflict at a mark inside the fill is told by UI-WEB-438.
A copy of a set of several states is compared with the composed result of the set (UI-WEB-230), the attribute included where the composition keeps it, and the attribute on the copy stays as written (UI-WEB-404). A set whose states conflict at the attribute or inside a closed fill is `CONVERT-UNMATCHED` with the reason `states conflict at <place>: <S1>,<S2>` (UI-WEB-236) when no state is dropped (UI-WEB-461). The instance of a matched set carries the attribute where the expansion of the composed result writes it (UI-WEB-442).

### UI-WEB-427 — The attribute belongs to the sample of the element whose markup holds it, and elsewhere it stands only where the expansion of an instance writes it
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-330, UI-WEB-397, UI-WEB-399, UI-WEB-401, UI-WEB-430

`data-ds-closed-slot` is valid on the slot element of a nested instance at a place that UI-WEB-330 or, inside a closed fill, UI-WEB-430 lets a mark pass through in the sample of the element X whose markup holds it (UI-WEB-397). Outside that sample (in a screen, in a layout, in a fill of another instance, or on a nested instance written by hand in a fill) it is valid only at the node where the expansion of an instance writes it from that instance's own sample (UI-WEB-177, UI-WEB-399): the node of the sample of the element of that instance that carries the attribute, written into the expansion as the sample holds it.
Anywhere else the attribute is refused as `EMBED-CLOSED-SLOT` with the reason `outside a passed-through place` (UI-WEB-401): on the own markup of X, on the record of a nested instance in a fill whose own sample does not write the attribute there, and on the markup of a screen or a layout outside the expansions of instances.

### UI-WEB-430 — A `data-ds-text` entry, a `data-ds-slot` name or a `data-ds-attr` owned attribute of a nested instance inside a closed fill is a mark of X
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-247, UI-WEB-251, UI-WEB-330, UI-WEB-336, UI-WEB-337, UI-WEB-397, UI-WEB-399, UI-WEB-437, UI-WEB-453, UI-WEB-472

Closing a slot (UI-WEB-397) removes only the slot as a whole from the places of X. A `data-ds-text` entry, a `data-ds-slot` name or a `data-ds-attr` owned attribute written in the sample of X on a node inside the fill of a closed slot is a mark of X when the nearest `data-ds` ancestor-or-self of the node is a nested root (an instance of another element, or an unmarked copy of one) inside that fill and no fill of an open slot lies between the node and that root, as UI-WEB-330 says outside a closed fill. The nesting may be of any depth. A `data-ds-slot` name is such a mark only as UI-WEB-437 says.
The entry syntax and the text-only rule are those of UI-WEB-174 and UI-WEB-336, a slot is that of UI-WEB-175 and an owned attribute is that of UI-WEB-247 and UI-WEB-251; it passes through here as outside every fill (UI-WEB-453), and inside an own fill by UI-WEB-472. The marks are read in every state sample of X, and the markup of the fill around them stays X's own (UI-WEB-399).

### UI-WEB-431 — A mark inside a closed fill is identified by its node in the fill, never by its name
- **kind:** req
- **depends:** UI-WEB-181, UI-WEB-335, UI-WEB-338, UI-WEB-406, UI-WEB-430, UI-WEB-432, UI-WEB-437, UI-WEB-448

The structure of a closed fill is X's own and fixed per state of X, so each mark of UI-WEB-430 is told by its node: the path from the outermost closed slot element, written or implicit (UI-WEB-437), down to the node, each step being the tag name and the position among the element children of its parent, together with the kind of the mark and its name; a step at a nested root whose element lists `ownedTags` is the ID of that element instead of the tag name (UI-WEB-448). Two nested instances in one closed fill that both record `text-1` are two marks of X, and neither collides with a mark of the same name elsewhere.
The count of UI-WEB-335 and the rule of UI-WEB-338 that the own mark wins do not apply to these marks: they are not counted, take no name from a mark outside the fill and lose none. An instance of X is never `EMBED-NO-TARGET` or `EMBED-NO-SLOT` (UI-WEB-181, UI-WEB-406) for a record at such a node; its values are paired as UI-WEB-432 says.

### UI-WEB-432 — `refresh` writes a closed fill from the sample of X and puts the values of the instance back at the marks, paired by node, and `check` reports drift only outside them
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-332, UI-WEB-333, UI-WEB-399, UI-WEB-430, UI-WEB-431, UI-WEB-436

The expansion of an instance of X writes a closed fill as the sample of X holds it (UI-WEB-399), and at each mark of UI-WEB-430 the value of the instance: the text or attribute value of an entry, the content of a slot, the value and presence of an owned attribute (UI-WEB-332). A value is paired with a mark when the instance carries, at the same node (UI-WEB-431), the record of the same kind and name; the mark stays on the node in the expansion as the record.
`refresh` keeps every paired value and a second run changes nothing (UI-WEB-155). `check` reports an instance as drift exactly when `refresh` would rewrite it (UI-WEB-161): a paired value that differs from the default of the sample is no drift (UI-WEB-333), and a difference anywhere else in the closed fill is. A value that cannot be paired is told by UI-WEB-436.

### UI-WEB-433 — The neutral form empties the places of the marks inside a closed fill and keeps the rest of the fill as written
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-400, UI-WEB-430, UI-WEB-437, UI-WEB-541

The neutral form of the sample of a state of X (UI-WEB-391) empties each mark of UI-WEB-430 like any other place an instance owns: the text or the attribute value of an entry, the content of a slot, the value of an owned attribute, the mark itself staying as written (UI-WEB-396). A slot that is closed implicitly (UI-WEB-437) is emptied in no case: its content is compared as written, but for the marks inside it. A slot opened by `data-ds-open-slot` is emptied like any mark, its elements included (UI-WEB-541). The rest of the closed fill is compared as written (UI-WEB-400).
Two states whose closed fills differ by an extra nested instance, by a node or by a text outside the marks are distinct. Two states that differ only by the text, the slot content or the owned attribute value at such a mark are indistinct (UI-WEB-390), since no instance can tell them apart by what it owns.

### UI-WEB-434 — `convert` treats the marks inside a closed fill as places of X when it compares a copy with the expansion of a state
- **kind:** req
- **depends:** UI-WEB-190, UI-WEB-194, UI-WEB-197, UI-WEB-418, UI-WEB-430, UI-WEB-431, UI-WEB-439, UI-WEB-443, UI-WEB-471, UI-WEB-472, UI-WEB-475

A difference between a copy of X and the sample of a state at a mark of UI-WEB-430 inside a closed fill is a place where the copy may differ (UI-WEB-194, UI-WEB-418), as at a mark on the own markup of X: a text, a slot content or an owned attribute value there is the copy's own, and the copy still matches. The nested copies in the closed fill are converted first (UI-WEB-197), and the records that the nested instances carry at those nodes are the records of the new instance of X, paired by node (UI-WEB-431); the records that the expansion writes there and the copy lacks are told by UI-WEB-443.
Any other difference inside the closed fill, in a node, a tag, an attribute that no declaration owns or a text outside the marks, keeps the copy from matching as it stands (UI-WEB-194); what follows is told by UI-WEB-439. Unlike an open fill (UI-WEB-190), a closed fill is not opaque to X at these marks; an own fill that is not closed is told by UI-WEB-472 and UI-WEB-475.

### UI-WEB-435 — A closed slot inside a closed fill, written or implicit, follows the same rules, to any depth
- **kind:** req
- **depends:** UI-WEB-330, UI-WEB-397, UI-WEB-398, UI-WEB-427, UI-WEB-430, UI-WEB-431, UI-WEB-437, UI-WEB-537, UI-WEB-538

A slot element of a nested instance inside a closed fill that carries `data-ds-closed-slot` (valid there, UI-WEB-427) or is closed implicitly (UI-WEB-437) closes that slot: its `data-ds-slot` record is no mark of X (UI-WEB-398), and the marks of the nested instances inside its fill are marks of X (UI-WEB-430), identified by their nodes counted from the outermost closed slot element (UI-WEB-431).
The rules of UI-WEB-397 and UI-WEB-430 apply again at each such node, so closing a slot at any depth of a closed fill leaves the marks below it in place.
The test of UI-WEB-437 is made on the content of the slot in each state sample of X and the author writes no attribute to close it; `data-ds-open-slot` opens a slot whose content holds elements (UI-WEB-537), and the marks inside that content are no marks of X (UI-WEB-538). Outside a closed fill a slot passes through as UI-WEB-330 says, whatever its content holds.

### UI-WEB-437 — Inside a closed fill a slot of a nested instance passes through only when its content is text only or its element carries `data-ds-open-slot`, and otherwise it is closed implicitly
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-181, UI-WEB-397, UI-WEB-398, UI-WEB-399, UI-WEB-430, UI-WEB-433, UI-WEB-435, UI-WEB-537

Inside the fill of a closed slot, the `data-ds-slot` record of a nested instance is a mark of X (UI-WEB-430) only when the content that the sample of X holds in that slot element is text only, or when its element carries `data-ds-open-slot` (UI-WEB-537): the content is text only when it has no child element at all, tagged `data-ds` or not, whitespace and character references being allowed, as the label slot of a button holds text only. A slot whose content holds any element and whose element carries no `data-ds-open-slot` is closed implicitly, exactly as if its element carried `data-ds-closed-slot` (UI-WEB-397): its record is no mark of X and an instance of X that fills its name is `EMBED-NO-SLOT` (UI-WEB-398, UI-WEB-181), its content is the own markup of X (UI-WEB-399), and the marks of the nested instances inside it are marks of X by the same rules, to any depth (UI-WEB-435).

### UI-WEB-436 — A value of an instance that cannot be paired with a mark falls back to the default of the sample, never to another mark
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-430, UI-WEB-431, UI-WEB-432, UI-WEB-448

A value of an instance of X inside a closed fill is paired only with the mark of the sample that stands at the same node and has the same kind and name (UI-WEB-432). A value at a node where the sample has no mark, at a node whose tag name (the element ID at a nested root that lists `ownedTags`, UI-WEB-431), position or record name differs, or in a fill whose structure differs so that the node is missing, is paired with no mark: the expansion writes the default of the sample at every mark left unpaired, and the unpaired value is dropped by the rewrite.
No pairing is made by name alone, by order among marks of one name or by the nearest node, so a value is never moved to another mark. Such an instance is drift (UI-WEB-161) as `refresh` rewrites it, and a second `refresh` changes nothing (UI-WEB-155).

### UI-WEB-438 — A conflict at a mark inside a closed fill is not cleared by the value that an instance carries there
- **kind:** req
- **depends:** UI-WEB-221, UI-WEB-223, UI-WEB-429, UI-WEB-430, UI-WEB-432

The conflicts of UI-WEB-429 include a conflict at a mark inside a closed fill (UI-WEB-430). The value that the instance carries at such a mark is paired by node (UI-WEB-432), and the composition of UI-WEB-221 reads only the entries and the slots that the instance names, so UI-WEB-223 clears no conflict by it and the instance is left untouched with `EMBED-STATE-CONFLICT`.

### UI-WEB-439 — A copy that differs inside a closed fill outside the marks is converted through an inferred slot mark, and is `CONVERT-UNMATCHED` only where no mark can be inferred
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-198, UI-WEB-199, UI-WEB-200, UI-WEB-205, UI-WEB-434

A difference inside the closed fill, in a node or in a text outside the marks, keeps the copy from matching as it stands (UI-WEB-434), and it is no reason to leave the copy unmatched: the inference of UI-WEB-198 to UI-WEB-200 applies as for a difference anywhere else in X, so such a copy is converted through a slot mark inferred at the root of X in the sample.
The copy is `CONVERT-UNMATCHED` only where no mark can be inferred, as for a tag or an attribute that no declaration owns (UI-WEB-205).

### UI-WEB-442 — At every node where the expansion of the matched state writes `data-ds-closed-slot`, the attribute is no difference, and the converted instance carries it as the expansion writes it
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-194, UI-WEB-397, UI-WEB-399, UI-WEB-404, UI-WEB-418, UI-WEB-427

When `convert` compares a copy of X with the expansion of a state, or of a set of states (UI-WEB-194), the `data-ds-closed-slot` attribute at a node where that expansion writes it (UI-WEB-399) is no difference: a copy matches with the attribute and without it, and a copy of a place that the sample closes needs no attribute written by hand, which `check` would refuse on a copy in any case (UI-WEB-427).
The instance that `convert` writes for the copy carries the attribute at that node exactly as the expansion writes it (UI-WEB-177), so the attribute stays on a node of an instance only where the expansion of its own sample puts it (UI-WEB-427). `convert` infers and writes the attribute into no sample (UI-WEB-397, UI-WEB-404).

### UI-WEB-443 — The records that the expansion writes at a closed node and inside its fill are not required of the copy, and a copy that carries them as the expansion writes them matches too
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-194, UI-WEB-399, UI-WEB-430, UI-WEB-431, UI-WEB-434, UI-WEB-442

The expansion of the matched state writes the `data-ds-slot` record at the closed node (UI-WEB-399) and, inside the closed fill, the records of the nested instances at the marks of X: the `data-ds-text` entries, the `data-ds-slot` names and the `data-ds-attr` owned attributes (UI-WEB-430). A copy is not required to hold any of them: a copy that holds none matches, and a copy that already holds them at the nodes and with the names that the expansion writes them (UI-WEB-431) matches as well.
The record of a nested instance that the expansion writes at a mark inside the fill is part of the converted instance whether or not the copy held it, with the value that the copy has at that mark (UI-WEB-434).

### UI-WEB-444 — Any other difference inside a closed fill, outside its marks, still keeps the copy from matching
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-399, UI-WEB-430, UI-WEB-434, UI-WEB-439, UI-WEB-442, UI-WEB-443

The fill of a closed slot is the own markup of X (UI-WEB-399): a node, a tag, an attribute that no declaration owns or a text inside it that differs from the sample, outside the marks of UI-WEB-430, keeps the copy from matching as it stands, whether the copy carries the attribute and the records of UI-WEB-442 and UI-WEB-443 or not. What follows is told by UI-WEB-439.

### UI-WEB-445 — Every instance that `convert` writes for a copy at a closed slot passes `check` and `check --release` with no finding that the sample does not already give
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-212, UI-WEB-399, UI-WEB-427, UI-WEB-432, UI-WEB-442, UI-WEB-443

The instance written for a matched copy holds the attribute and the records of UI-WEB-442 and UI-WEB-443 where the expansion of its state writes them, with the values of the copy at the marks. `check` therefore finds no drift (UI-WEB-161, UI-WEB-432) and no `EMBED-CLOSED-SLOT` (UI-WEB-427) on it, and `check --release` adds no finding for it that it does not give for the sample of the same instance written by hand.
A copy that lies inside a closed fill of an instance is the markup of that fill, which is the own markup of the element of the instance (UI-WEB-399): it is never converted in place and never reported as unmatched there. It is converted in the sample of that element, and `refresh` carries the result into the instance. The unmarked copies in an open, filled slot are judged as UI-WEB-212 says.

### UI-WEB-446 — A closed slot in the sample of X, or in the sample of an element nested in X at any depth, is treated alike when a copy of X is compared
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-197, UI-WEB-435, UI-WEB-442, UI-WEB-443, UI-WEB-444

The rules of UI-WEB-442 to UI-WEB-444 hold whether the slot is closed in the sample of X itself or in the sample of an element that X nests, as when a copy of a composite holds a nested element whose own sample closes a slot. The nested copies are judged first (UI-WEB-197); the attribute and the records at the closed node of the nested element, and inside its fill, are those that the expansion of the nested instance writes, and the copy of the outer element is compared with the expansion of the outer state that holds them. A closed slot inside a closed fill follows the same rules (UI-WEB-435).

### UI-WEB-447 — A sample and an instance that `convert` accepted before stay valid, and an element with no `data-ds-closed-slot` is judged as before
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-404, UI-WEB-442, UI-WEB-443, UI-WEB-446

A copy that matched a state at a closed slot with the attribute and the records at the nodes and with the names that the expansion writes keeps matching, and the instance that `convert` writes for it is the same. The comparison of UI-WEB-194 for an element whose samples hold no `data-ds-closed-slot` and no nested element that writes one is not changed by UI-WEB-442 to UI-WEB-446.


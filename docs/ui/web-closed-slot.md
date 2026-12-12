### UI-WEB-397 — `data-ds-closed-slot` on a passed-through slot node in the sample of X names the slot that X fills itself
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-176, UI-WEB-330

`data-ds-closed-slot` holds one slot name, written as the names of UI-WEB-175, on the element that carries the `data-ds-slot` record of a nested instance at a place that UI-WEB-330 lets a mark pass through. The value is equal to the name of the `data-ds-slot` that the same element carries, and that slot is the one X fills itself.
The attribute is written by the author of the sample of X: no command infers it from a duplicated name, from a pair of states or from a copy. Without it every record passes through exactly as UI-WEB-330 says.

### UI-WEB-398 — A listed slot is no mark of X, and an instance of X carries no fill for it
- **kind:** req
- **depends:** UI-WEB-181, UI-WEB-330, UI-WEB-331, UI-WEB-335, UI-WEB-338, UI-WEB-397

The `data-ds-slot` record at a node that carries `data-ds-closed-slot` is no mark of X (UI-WEB-330, UI-WEB-331): it takes no part in the count of UI-WEB-335 and never meets a mark of the same name on the own markup of X (UI-WEB-338), so two nested instances may each close a slot of one name, and a closed name may also be a mark of X elsewhere.
An instance of X that fills a closed name has no place for it and is `EMBED-NO-SLOT` (UI-WEB-181), as for any slot that the sample of X does not mark.

### UI-WEB-399 — The fill of a listed slot is the own markup of X: the expansion writes it, `refresh` keeps it and `check` compares it
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-177, UI-WEB-178, UI-WEB-190, UI-WEB-332, UI-WEB-333, UI-WEB-397, UI-WEB-398

The markup between the tags of a listed slot element is written by the expansion of an instance of X as the sample of X holds it (UI-WEB-177), as any markup of X outside a mark. Both the `data-ds-slot` record and the `data-ds-closed-slot` attribute stay on the node in every expansion, in the place of the record (UI-WEB-332, UI-WEB-178).
An instance of X whose bytes differ from that expansion inside the fill is drift (UI-WEB-161), and `refresh` writes the expansion over it; a change of the fill in the sample of X reaches every instance. The nested instances in the fill are judged on their own, as UI-WEB-190 says. No instance of X is judged for a record at the node, since X has no mark there (UI-WEB-333).

### UI-WEB-400 — The fill of a listed slot is the own markup of X for `EMBED-STATE-INDISTINCT`, so two states that differ only inside it are distinct
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-398, UI-WEB-399

The neutral form of the sample of a state of X (UI-WEB-391) empties no listed slot: its fill is no place that an instance of X owns, and it is compared as written, the attribute `data-ds-closed-slot` included as a mark (UI-WEB-396). Two states of X whose samples differ only inside the fill of a listed slot are distinct, so there is no `EMBED-STATE-INDISTINCT` for the pair (UI-WEB-390).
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

### UI-WEB-404 — `convert` keeps an existing `data-ds-closed-slot` as written and never writes one
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-397, UI-WEB-398, UI-WEB-419

`convert` leaves the attribute on its element, byte for byte, in every sample it rewrites, and it writes the attribute on no copy and no instance. The attribute is no difference from the sample of its element when a copy is compared with the expansion of a state (UI-WEB-194), and it is no reason to leave the element unmatched. An element tagged with `data-ds` that carries the attribute and no `data-ds-state` is left as it is and reported as `CONVERT-UNMATCHED` with the reason `marks without a state` (UI-WEB-419).
A second run of `refresh` or `convert` over a sample that holds the attribute changes nothing.

### UI-WEB-419 — An instance, an extension and an element with marks and no state are left as they are, the last as `CONVERT-UNMATCHED` with the reason `marks without a state`
- **kind:** req
- **depends:** UI-WEB-159, UI-WEB-176, UI-WEB-193, UI-WEB-205, UI-WEB-212, UI-WEB-397

An element with `data-ds-state` is an instance already: `convert` skips the instance itself with no line, and judges the unmarked copies in its filled slots (UI-WEB-212). An element with a non-empty `data-ds-change` is an extension (UI-WEB-159), left as it is with everything inside it, with no line. An element with `data-ds-text`, `data-ds-slot`, `data-ds-class`, `data-ds-attr` or `data-ds-closed-slot` and no `data-ds-state` is left as it is and reported as `CONVERT-UNMATCHED` with the reason `marks without a state` (UI-WEB-205).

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
- **depends:** UI-WEB-223, UI-WEB-230, UI-WEB-236, UI-WEB-398, UI-WEB-404, UI-WEB-426, UI-WEB-428

An instance of X cannot fill a closed slot (UI-WEB-398), so the conflicts of UI-WEB-426 and UI-WEB-428, and a conflict inside the fill of a closed slot, lie at no place that the instance overrides or fills: UI-WEB-223 clears none of them, and the instance is left untouched with `EMBED-STATE-CONFLICT`.
A copy of a set of several states is compared with the composed result of the set (UI-WEB-230), the attribute included where the composition keeps it, and the attribute on the copy stays as written (UI-WEB-404). A set whose states conflict at the attribute or inside a closed fill is `CONVERT-UNMATCHED` with the reason `states conflict at <place>: <S1>,<S2>` (UI-WEB-236); `convert` writes the attribute into no combination.

### UI-WEB-427 — The attribute belongs to the sample of the element whose markup holds it, and elsewhere it stands only where the expansion of an instance writes it
- **kind:** req
- **depends:** UI-WEB-177, UI-WEB-330, UI-WEB-397, UI-WEB-399, UI-WEB-401

`data-ds-closed-slot` is valid on the slot element of a nested instance at a place that UI-WEB-330 lets a mark pass through in the sample of the element X whose markup holds it (UI-WEB-397). Outside that sample (in a screen, in a layout, in a fill of another instance, or on a nested instance written by hand in a fill) it is valid only at the node where the expansion of an instance writes it from that instance's own sample (UI-WEB-177, UI-WEB-399): the node of the sample of the element of that instance that carries the attribute, written into the expansion as the sample holds it.
Anywhere else the attribute is refused as `EMBED-CLOSED-SLOT` with the reason `outside a passed-through place` (UI-WEB-401): on the own markup of X, on the record of a nested instance in a fill whose own sample does not write the attribute there, and on the markup of a screen or a layout outside the expansions of instances.


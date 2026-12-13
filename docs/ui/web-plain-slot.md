### UI-WEB-499 — A `data-ds-slot` on a plain element inside a closed fill of X is a slot of X, and what the sample writes inside the element is its default content
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-330, UI-WEB-430, UI-WEB-435, UI-WEB-437, UI-WEB-485, UI-WEB-493, UI-WEB-511

`data-ds-slot="<name>"` on an element that has an end tag and carries no `data-ds` of its own (a plain element: neither the root of a nested instance nor an unmarked copy of one, and no `template`, UI-WEB-511), written in the sample of X inside the fill of a closed slot, written or implicit (UI-WEB-437), at any depth (UI-WEB-435), is a slot of X: a mark of X beside those of UI-WEB-430. `<name>` is a name of UI-WEB-174, and the markup that the sample writes between the tags of the element is the default content of the slot (UI-WEB-175), possibly empty. It is read in every state sample of X.
The node is a place of X only when no fill of an open slot, a slot that is itself a mark of X (UI-WEB-330, UI-WEB-437), lies between it and the closed slot element, as UI-WEB-430 says of the marks of nested instances. A `data-ds-slot` on the root of a nested instance is a node slot or the record of that instance (UI-WEB-485, UI-WEB-493), and is not this slot.

### UI-WEB-500 — A plain slot of a closed fill is identified by its node in the fill, never by its name
- **kind:** req
- **depends:** UI-WEB-181, UI-WEB-189, UI-WEB-335, UI-WEB-338, UI-WEB-431, UI-WEB-448, UI-WEB-499, UI-WEB-502

A plain slot of UI-WEB-499 is told by its node as UI-WEB-431 tells the marks of nested instances: the path from the outermost closed slot element down to the element, each step the tag name and the position among the element children of its parent (the element ID at a nested root that lists `ownedTags`, UI-WEB-448), together with the kind `slot` and the name. Two plain slots with one name at two nodes are two marks of X, and neither collides with a slot of that name elsewhere in X, a slot that passes through from a nested instance included.
The count of UI-WEB-335 and the rule of UI-WEB-338 do not apply to them: they are not counted, take no name from a mark outside the fill and lose none. An instance of X is never `EMBED-NO-SLOT` (UI-WEB-181, UI-WEB-189) for a record at such a node; its fill is paired as UI-WEB-502 says.

### UI-WEB-501 — An instance of X fills a plain slot with a `data-ds-slot` record on the element at its node, the fill is opaque to X, and the expansion writes it in place of the default content
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-177, UI-WEB-181, UI-WEB-190, UI-WEB-399, UI-WEB-431, UI-WEB-499, UI-WEB-500

An instance of X fills a plain slot by carrying `data-ds-slot` with its name on the element that stands at the node of the slot in the expansion (UI-WEB-431); the markup inside that element is the fill, possibly empty, possibly holding instances (UI-WEB-176). The fill is opaque to X as any fill is (UI-WEB-190): `check` and `refresh` judge the instances in it on their own, and the markup of the fill is never rewritten.
The expansion writes the closed fill from the sample of X (UI-WEB-399) and, at the node of a plain slot, the element as the sample writes it with the fill in place of the default content, the record staying on the element. With no fill it writes the default content and no record, as UI-WEB-177 removes every mark that is neither overridden nor filled. The record is the record of X and of no instance nested in the sample: it gives no `EMBED-NO-SLOT` at the instance that holds the closed fill (UI-WEB-181).

### UI-WEB-502 — `refresh` keeps the fill at a plain slot, paired by node, and `check` reports drift only outside the fills
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-333, UI-WEB-339, UI-WEB-431, UI-WEB-432, UI-WEB-436, UI-WEB-499, UI-WEB-501

`refresh` writes the closed fill of an instance of X from the sample of X and puts the fill of the instance back at each plain slot, paired as UI-WEB-432 pairs a value with a mark: the instance carries, at the same node (UI-WEB-431), the `data-ds-slot` record of the same name. A second run changes nothing (UI-WEB-155). `check` reports an instance as drift exactly when `refresh` would rewrite it (UI-WEB-161): a fill that differs from the default content of the sample is no drift (UI-WEB-333), and a difference anywhere else in the closed fill is.
A fill that cannot be paired, at a node where the sample has no plain slot, or at a node whose tag, position or record name differs, is dropped and the default content is written, as UI-WEB-436 says of every value inside a closed fill. An element at a plain slot that lost its record fills nothing: the instance is drift and gets the default content (UI-WEB-339).

### UI-WEB-503 — The neutral form empties the content of a plain slot, so two states that differ only inside it are `EMBED-STATE-INDISTINCT`
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-400, UI-WEB-433, UI-WEB-499

The neutral form of the sample of a state of X (UI-WEB-391) empties the content of each plain slot of UI-WEB-499 like the content of any slot an instance owns (UI-WEB-175), the element and its `data-ds-slot` staying as written (UI-WEB-396). The rest of the closed fill is compared as written (UI-WEB-433), a plain slot inside the content of a slot that is closed implicitly included, whose own content is compared as written but for the marks inside it.
Two states of X whose samples differ only by the content inside a plain slot are `EMBED-STATE-INDISTINCT` (UI-WEB-390), since no instance can tell them apart by what it owns. Two states that differ by a node, a tag or a text of the closed fill outside the marks are distinct (UI-WEB-400).

### UI-WEB-504 — `convert` treats the content of a plain slot as a place of X when it compares a copy with the expansion of a state
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-197, UI-WEB-418, UI-WEB-439, UI-WEB-444, UI-WEB-499, UI-WEB-500

A difference between a copy of X and the sample of a state in the content of a plain slot is a place where the copy may differ (UI-WEB-194, UI-WEB-418), as at the content of any slot mark: a text, an element or an instance there is the copy's own, and the copy still matches. The element itself, its tag and its attributes, is compared as written. The nested copies in the content are converted first (UI-WEB-197).
Any other difference inside the closed fill, outside the marks, keeps the copy from matching as it stands (UI-WEB-444), and what follows is told by UI-WEB-439.

### UI-WEB-505 — `convert` writes the content of a plain slot as the fill of the instance and writes no plain slot into a sample
- **kind:** req
- **depends:** UI-WEB-176, UI-WEB-204, UI-WEB-445, UI-WEB-481, UI-WEB-488, UI-WEB-499, UI-WEB-504

The instance that `convert` writes for a matched copy records the content at each plain slot as its fill: `data-ds-slot="<name>"` on the element that the copy holds at the node, in the place where the expansion writes it in the start tag, among the attributes in the order of the sample (UI-WEB-481, UI-WEB-176). A content equal to the default content of the sample is recorded as nothing, and no other byte of the copy changes (UI-WEB-204). A second `convert` changes nothing, and the instance passes `check` with no drift and no finding that the sample does not already give (UI-WEB-445).
No command writes a plain slot into a sample: `convert` marks no element of a closed fill with `data-ds-slot`, as it writes no node slot (UI-WEB-488), so the author writes the mark by hand.

### UI-WEB-506 — A plain slot in a combination of states is a mark of the composed result, and a sample or an instance with no plain slot is read as before
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-225, UI-WEB-499, UI-WEB-501

The marks of an instance of several states are those of the composed result (UI-WEB-225): a plain slot is a slot of X in the combination exactly when the composed result writes the element with its `data-ds-slot` at that node inside a closed fill.
A sample with no `data-ds-slot` on a plain element inside a closed fill is read, and reported, exactly as without UI-WEB-499: the same findings, no new one. An instance that holds no record at a node where the sample has a plain slot has the default content and is no drift (UI-WEB-501), so no instance written without the mark is changed by `check` or `refresh` (UI-WEB-161).

### UI-WEB-507 — A plain slot gives no new finding: what is no slot is read as before, and the refusals of the existing slots apply
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-401, UI-WEB-427, UI-WEB-436, UI-WEB-496, UI-WEB-499, UI-WEB-500, UI-WEB-502

A `data-ds-slot` on a plain element inside a closed fill whose value is no name of UI-WEB-174, or on an element that has no end tag, is no slot of X and gives no finding, as UI-WEB-496 reads a `data-ds-slot` in an own fill that is no mark. One at a node that UI-WEB-499 excludes, inside the fill of an open slot, is no mark and gives none either.
`data-ds-closed-slot` on a plain element is refused as `EMBED-CLOSED-SLOT` with the reason `outside a passed-through place` (UI-WEB-427, UI-WEB-401), and the element is no slot of X. A name never clashes with another slot of X (UI-WEB-500), and a fill that no plain slot takes is dropped by `refresh` as UI-WEB-436 says (UI-WEB-502). No other finding is added for a plain slot.

### UI-WEB-508 — Wherever a rule of closed fills speaks of the marks inside a closed fill, the plain slots are among them
- **kind:** req
- **depends:** UI-WEB-399, UI-WEB-400, UI-WEB-430, UI-WEB-432, UI-WEB-433, UI-WEB-434, UI-WEB-443, UI-WEB-444, UI-WEB-499, UI-WEB-500, UI-WEB-501, UI-WEB-502, UI-WEB-503, UI-WEB-504, UI-WEB-505

UI-WEB-399, UI-WEB-400, UI-WEB-432, UI-WEB-433, UI-WEB-434, UI-WEB-443 and UI-WEB-444 name the marks of UI-WEB-430 inside a closed fill, and they hold for the plain slots of UI-WEB-499 as for those marks, with the places, the values and the pairing that UI-WEB-500, UI-WEB-501, UI-WEB-502, UI-WEB-503, UI-WEB-504 and UI-WEB-505 tell: a plain slot is a place where an instance of X owns the content, outside which the closed fill is X's own markup.
The marks of UI-WEB-430 themselves are unchanged: a plain slot is no `data-ds-text`, `data-ds-slot` or `data-ds-attr` of a nested instance, and it never collides with one.

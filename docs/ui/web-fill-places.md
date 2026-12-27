### UI-WEB-471 — The fill of a slot of a nested instance that is no mark of X is an own fill of X, built in or written, closed or not
- **kind:** req
- **depends:** UI-WEB-190, UI-WEB-330, UI-WEB-335, UI-WEB-338, UI-WEB-397, UI-WEB-399, UI-WEB-437

The fill of a slot of an instance nested in the sample of X is an own fill of X when that slot is no mark of X: it is listed in `data-ds-closed-slot` (UI-WEB-397), it is closed implicitly (UI-WEB-437), or its name is recorded on several passed-through nodes or marked on X's own markup (UI-WEB-335, UI-WEB-338). It is so whether the fill is built into the state sample of the nested element or written in the sample of X, and its content is the own markup of X: the expansion writes it as the sample holds it, outside the marks inside it (UI-WEB-399).
A slot that passes through as a mark of X (UI-WEB-330) is no own fill: its content is the fill of the instance of X, and a node inside it stays as UI-WEB-190 says.

### UI-WEB-472 — A `data-ds-text` entry or a `data-ds-attr` owned attribute on a node inside an own fill is a mark of X, as UI-WEB-430 makes it inside a closed fill
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-190, UI-WEB-247, UI-WEB-336, UI-WEB-430, UI-WEB-456, UI-WEB-471, UI-WEB-493, UI-WEB-662

A `data-ds-text` entry (a text mark or a `<name>@<attr>` entry) or a `data-ds-attr` owned attribute written on a node inside an own fill (UI-WEB-471), to any depth, is a mark of X for `check`, `refresh` and `convert` alike, when the entry syntax is valid and, for an owned attribute, the element of the nested instance that the node belongs to accepts the name (UI-WEB-190), and no slot that is a mark of X holds the node. The sample of the nested element is not consulted for the mark, only for phrasing content (UI-WEB-662): the author writes the record in the sample of X.
The entry syntax and the text-only rule are those of UI-WEB-174 and UI-WEB-336, and the owned attribute is that of UI-WEB-247. A `data-ds-slot` record on the root of a nested instance is a mark of X when it is a node slot (UI-WEB-493); any other `data-ds-slot` record, an invalid entry and a name that the element refuses (UI-WEB-456) are no mark of X, and give no finding.

### UI-WEB-473 — A mark of UI-WEB-472 is told by its node in the own fill, never by its name
- **kind:** req
- **depends:** UI-WEB-335, UI-WEB-338, UI-WEB-431, UI-WEB-471, UI-WEB-472, UI-WEB-493

The marks of UI-WEB-472, and a node slot inside an own fill (UI-WEB-493), are identified as UI-WEB-431 identifies the marks of a closed fill: by the path from the outermost slot element of an own fill that holds the node, each step being the tag name and the position among the element children of its parent (the element ID at a nested root that lists `ownedTags`), with the kind and the name of the mark. Two nodes of one own fill that record `text-1` are two marks of X, and neither collides with a mark of that name elsewhere.
The count of UI-WEB-335 and the rule of UI-WEB-338 that the own mark wins do not apply to them: they are not counted, take no name from a mark outside the fill and lose none. An instance of X is never `EMBED-NO-TARGET` or `EMBED-NO-SLOT` for a record at such a node.

### UI-WEB-474 — An instance of X carries its own value at a mark of UI-WEB-472, and `refresh` keeps it and `check` accepts it, as at a mark of a closed fill
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-432, UI-WEB-436, UI-WEB-472, UI-WEB-473

The expansion of an instance of X writes an own fill as the sample holds it and, at each mark of UI-WEB-472, the value of the instance: the text, the attribute value of an entry, the value and presence of an owned attribute, paired by node and by the kind and name of the record, with the record staying on the node. `refresh` keeps every paired value and a second run changes nothing (UI-WEB-155).
`check` reports drift exactly when `refresh` would rewrite the instance (UI-WEB-161), so a paired value that differs from the default of the sample is no drift. A value that cannot be paired falls back to the default of the sample, as UI-WEB-432 and UI-WEB-436 say, and any difference elsewhere in the own fill is drift.

### UI-WEB-475 — `convert` reads a mark of UI-WEB-472 as a place where a copy may differ, and any other difference in the own fill leaves the copy unmatched
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-197, UI-WEB-204, UI-WEB-205, UI-WEB-365, UI-WEB-418, UI-WEB-434, UI-WEB-472, UI-WEB-474

When `convert` compares a copy with the expansion of a state, a text, the value of the attribute of an entry, its presence for an optional entry, or the value or presence of an owned attribute at a mark of UI-WEB-472 is the copy's own, and the copy still matches, as at a mark outside the nested instance (UI-WEB-418, UI-WEB-434). The nested copies in the fill are converted first (UI-WEB-197).
The instance written for the copy holds the copy's value at each such node, as UI-WEB-474 reads it, passes `check` and `check --release` (UI-WEB-365), and a second `convert` changes nothing (UI-WEB-204). A difference at any other attribute, tag, node or text of the own fill keeps the copy from matching (UI-WEB-194) and is `CONVERT-UNMATCHED` as before (UI-WEB-205).

### UI-WEB-476 — States that differ only at a mark of an own fill stay distinct outside a listed slot and are indistinct below it, and a copy that already converts keeps its bytes
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-207, UI-WEB-390, UI-WEB-391, UI-WEB-433, UI-WEB-472, UI-WEB-474, UI-WEB-475

The neutral form of a state sample (UI-WEB-391) empties no mark of UI-WEB-472 that lies in an own fill with no slot listed in `data-ds-closed-slot` above it, and keeps that fill as written, so two states that differ only at such a mark stay distinct and none is `EMBED-STATE-INDISTINCT`. Below a listed slot, closed fills included, the neutral form empties these marks like every mark of a closed fill (UI-WEB-433), so two states that differ only at such a mark are `EMBED-STATE-INDISTINCT`: this is the one new finding on a sample, accepted for consistency with closed fills. No sample is refused or reported differently otherwise.
A copy that equals the expansion of a state at every mark of UI-WEB-472 converts to the same bytes with the same `CONVERT-COPY` line (UI-WEB-207). The one change to an instance is that an instance whose only difference from the expansion lies in the value at such a mark is no drift (UI-WEB-474).

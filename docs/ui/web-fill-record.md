### UI-WEB-525 — `data-ds-fill="<name>"` on the element of an instance of X is the record that the element fills the node slot or template slot `<name>` of X
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-179, UI-WEB-190, UI-WEB-485, UI-WEB-486, UI-WEB-499, UI-WEB-511, UI-WEB-513, UI-WEB-528

`data-ds-fill="<name>"` on the element of an instance of X that stands where the nested node of a node slot (UI-WEB-485) or the template of a template slot (UI-WEB-511) stands in the expansion is the record of the fill of that slot: the element is the fill, one element, whether an instance of another element, an unmarked copy or plain markup. `<name>` is the name of that slot (UI-WEB-174). The fill is opaque to X, and it is read, kept and judged as UI-WEB-486 and UI-WEB-513 say of the fill that carries `data-ds-slot`, the parent of an instance in it being X (UI-WEB-179, UI-WEB-190).
The attribute is the record of X and no record of the element that carries it: that element is judged as if the attribute were not on it. A content slot (UI-WEB-175) and a plain slot (UI-WEB-499) are never filled by it (UI-WEB-528).

### UI-WEB-526 — `data-ds-fill` is independent of `data-ds-slot`, so one element may carry both, with equal names too
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-176, UI-WEB-178, UI-WEB-181, UI-WEB-491, UI-WEB-525, UI-WEB-527

An element may carry `data-ds-fill` and `data-ds-slot`, and each is read for its own meaning only. When the filling element is an instance of an element Y whose sample marks a slot on its root (UI-WEB-175), its `data-ds-slot` is the record of Y (UI-WEB-176) and its `data-ds-fill` the record of X (UI-WEB-525), whether the two names differ or are equal.
Such an instance of X is no `EMBED-NO-SLOT` (UI-WEB-181) for the pair, where the fill by `data-ds-slot` alone is (UI-WEB-491, UI-WEB-527). `check`, `refresh` and `convert` read the record of Y as for any instance of Y, and the record of X as UI-WEB-525 says; neither takes the other's place.

### UI-WEB-527 — `data-ds-slot` with the name of a node slot or a template slot is a fill when the element marks no slot of that name on its root, and `EMBED-NO-SLOT` when it does
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-176, UI-WEB-181, UI-WEB-485, UI-WEB-486, UI-WEB-491, UI-WEB-511, UI-WEB-513, UI-WEB-516, UI-WEB-525, UI-WEB-526

`data-ds-slot="<name>"` where the nested node of a node slot, or the template of a template slot, stands is the fill of that slot (UI-WEB-486, UI-WEB-513) when it is unambiguous: the element is no instance of an element whose sample marks `<name>` as a slot, content or node, in a state the instance names. Such a fill is read by `check`, `refresh` and `convert` with the same effect as the one recorded by `data-ds-fill` (UI-WEB-525).
When it is ambiguous the attribute is the record of that instance (UI-WEB-176) and would carry one attribute for two slots, so the instance of X is `EMBED-NO-SLOT` and left untouched (UI-WEB-491, UI-WEB-516). The finding is cleared by recording the fill of X as `data-ds-fill` (UI-WEB-526); the tool never decides which of the two slots the attribute means.

### UI-WEB-528 — `data-ds-fill` names only a node slot or a template slot of the sample, and a name that is none, or a slot recorded twice, is `EMBED-NO-SLOT`
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-181, UI-WEB-189, UI-WEB-485, UI-WEB-499, UI-WEB-511, UI-WEB-525, UI-WEB-527

An instance of X that carries `data-ds-fill` with a name that the sample of X in a state it names does not mark as a node slot or a template slot is `EMBED-NO-SLOT <file>:<line> <ID> <state> <slot>` (UI-WEB-181), left untouched: a name that the sample does not mark at all, or marks as a content slot (UI-WEB-175) or a plain slot (UI-WEB-499), which an element fills with `data-ds-slot` only.
An instance that records one slot twice is `EMBED-NO-SLOT` too, as UI-WEB-189 says of a slot filled on two elements: `data-ds-fill` with the name on two elements, or `data-ds-fill` with the name on one element and a fill by `data-ds-slot` (UI-WEB-527) on the same or on another element.

### UI-WEB-529 — The expansion writes the fill with its records, `refresh` keeps the fill in the form written and a second run changes nothing, and an instance that lost the record is drift
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-178, UI-WEB-487, UI-WEB-514, UI-WEB-525, UI-WEB-527

The expansion writes at the place of the slot the element of the fill as the instance has it, with its records (UI-WEB-487, UI-WEB-514). `refresh` keeps the fill as written and rewrites neither form of the record into the other: `data-ds-fill` stays `data-ds-fill`, and `data-ds-slot` of UI-WEB-527 stays `data-ds-slot`. When the fill is an instance, `refresh` writes `data-ds-fill` among its records after `data-ds-slot` and before `data-ds-closed-slot` (UI-WEB-178).
An instance whose element at the place carries neither record fills nothing: it is drift (UI-WEB-161), and `refresh` writes the default node, or nothing for a template slot, over the element, as UI-WEB-487 and UI-WEB-514 say. A second `refresh` changes nothing (UI-WEB-155).

### UI-WEB-530 — `check` accepts a fill recorded by `data-ds-fill` and reports no drift at it, and an instance that carries no such record is read as without it
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-179, UI-WEB-486, UI-WEB-525, UI-WEB-527, UI-WEB-529

`check` accepts the fill recorded by `data-ds-fill` and finds no drift at it, and judges the instances in it, the fill itself included, on their own with X as their parent (UI-WEB-179). It reports a drift exactly when `refresh` would rewrite the instance (UI-WEB-161), and `refresh` changes no byte of the fill (UI-WEB-529).
An instance that carries no `data-ds-fill` is read, and reported, exactly as without UI-WEB-525: a fill by `data-ds-slot` that is unambiguous (UI-WEB-527) passes `check` and `refresh` with no change and no new finding, and no instance is rewritten by the existence of the record.

### UI-WEB-531 — `convert` writes `data-ds-fill` for every fill of a node slot or a template slot that it records
- **kind:** req
- **depends:** UI-WEB-197, UI-WEB-202, UI-WEB-203, UI-WEB-204, UI-WEB-488, UI-WEB-489, UI-WEB-517, UI-WEB-518, UI-WEB-525, UI-WEB-529

`convert` matches a copy of X at a node slot and at a template slot as UI-WEB-488 and UI-WEB-517 say, and records the element that the copy holds at the place as `data-ds-fill="<name>"`, never as `data-ds-slot`: after the last attribute of its start tag when it is plain markup (UI-WEB-202), and at the place of UI-WEB-529 among its records when it is an instance or a copy that `convert` turns into one first (UI-WEB-197).
It writes `data-ds-fill` whether or not the element marks a slot on its root, so the form is the same for every fill. A copy that holds the default node, or nothing at a template slot, is recorded as nothing, and no other byte of the copy changes (UI-WEB-203, UI-WEB-204).

### UI-WEB-532 — A second `convert` changes nothing and `convert` never rewrites a fill that an instance holds, and `data-ds-fill` is no instance mark of its element
- **kind:** req
- **depends:** UI-WEB-193, UI-WEB-203, UI-WEB-204, UI-WEB-212, UI-WEB-486, UI-WEB-525, UI-WEB-527, UI-WEB-531

A second `convert` finds the converted copy as an instance and changes nothing (UI-WEB-204). `convert` changes only copies (UI-WEB-203), so a fill that an instance holds already, recorded by `data-ds-fill` or by `data-ds-slot` (UI-WEB-527), is left as written: no run turns one form into the other.
`data-ds-fill` is no instance mark of the element that carries it, as UI-WEB-193 says of the fill by `data-ds-slot` (UI-WEB-486): an element tagged with `data-ds` that has it and none of the marks of UI-WEB-193 is a copy, judged as any copy in a fill (UI-WEB-212).

### UI-WEB-533 — `data-ds-fill` is read wherever a node slot or a template slot may stand, and inside the fill of an open slot it belongs to the instance nested there
- **kind:** req
- **depends:** UI-WEB-190, UI-WEB-485, UI-WEB-493, UI-WEB-494, UI-WEB-495, UI-WEB-511, UI-WEB-512, UI-WEB-519, UI-WEB-525, UI-WEB-529, UI-WEB-531

`check`, `refresh` and `convert` read `data-ds-fill` at every place where UI-WEB-485 and UI-WEB-511 let a slot stand: outside every fill, inside an own fill and inside a closed fill (UI-WEB-493, UI-WEB-512). Inside a fill the element is found by the node, as UI-WEB-494 and UI-WEB-519 say, not by the name alone, and `convert` matches and writes as UI-WEB-495 and UI-WEB-531 say.
A `data-ds-fill` inside the fill of an open slot or inside the default content of a content slot is no record of X: it belongs to the instance nested there (UI-WEB-190), and is judged for that instance only.

### UI-WEB-534 — In a sample `data-ds-fill` is no mark of its element X: it makes no slot and no `EMBED-NODE-SLOT`
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-190, UI-WEB-485, UI-WEB-490, UI-WEB-511, UI-WEB-522, UI-WEB-525

A `data-ds-fill` written in the sample of X is the record of an instance nested there: it fills a slot of that nested instance, opaque to X (UI-WEB-190), and is judged as any record of a nested instance. It marks no node slot, template slot or other slot of X (UI-WEB-485, UI-WEB-511), adds no name to the slots of X (UI-WEB-175), and is never refused as `EMBED-NODE-SLOT` (UI-WEB-490, UI-WEB-522).

### UI-WEB-535 — A `data-ds-fill` on an element that stands at no place of a node slot or a template slot of the instance is drift, and `refresh` removes it
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-525, UI-WEB-528, UI-WEB-529

A `data-ds-fill` whose name is a node slot or a template slot of the sample (UI-WEB-528) on an element of the instance that stands where the expansion writes no fill of that slot (UI-WEB-525) records nothing: the instance differs from its expansion, so it is drift (UI-WEB-161). `refresh` writes the expansion over it, which carries no such record there (UI-WEB-529), and a second run changes nothing (UI-WEB-155); `check` reports the drift exactly when `refresh` would rewrite the instance. Only a lone stray is drift: a stray beside a fill of the same slot, or a second stray of the same name, records the slot twice and is `EMBED-NO-SLOT` (UI-WEB-528).

### UI-WEB-536 — In an own fill or a closed fill a sibling whose `data-ds-slot` is the record its own position has in the sample is no filler of a template slot of that name
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-176, UI-WEB-512, UI-WEB-519, UI-WEB-525, UI-WEB-527

Next to a template slot in an own fill or a closed fill (UI-WEB-512), a sibling that carries `data-ds-slot` with the name of the template slot as the record that its own position already has in the sample of X, such as a nested instance whose element marks a slot of that name on its root (UI-WEB-175, UI-WEB-176), is no filler of the template slot: it is silent, no finding is printed for it, and it takes its position among the siblings as in the sample (UI-WEB-519).
Only an element that carries `data-ds-fill` with the name (UI-WEB-525), or a `data-ds-slot` that is not the record of the sample at that place (UI-WEB-527), is a filler of the template slot.

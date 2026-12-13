### UI-WEB-511 — An empty `template` that carries `data-ds-slot="<name>"` in the sample of X is a template slot: a node slot whose default content is nothing
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-485, UI-WEB-486, UI-WEB-499, UI-WEB-512, UI-WEB-513, UI-WEB-514, UI-WEB-523

`data-ds-slot="<name>"` on a `template` element that has an end tag, carries no `data-ds` and holds nothing between its tags, not even whitespace, written in the sample of X at a place that UI-WEB-512 allows, is a template slot of X: a projection point whose default content is nothing, a variant of the node slot (UI-WEB-485). `<name>` is a name of UI-WEB-174, one slot of X (UI-WEB-175). The template renders nothing, and an instance of X never holds it (UI-WEB-514).
A `template` is never a content slot (UI-WEB-175) and never a plain slot (UI-WEB-499): the fill of a template slot is an element that stands in its place, not the markup between its tags (UI-WEB-513). A `template` that holds anything between its tags is no slot of X and no mark of any kind (UI-WEB-523).

### UI-WEB-512 — A template slot may stand wherever a node slot may stand, outside every fill, inside an own fill and inside a closed fill, and nowhere in the fill of an open slot
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-190, UI-WEB-335, UI-WEB-338, UI-WEB-431, UI-WEB-471, UI-WEB-473, UI-WEB-485, UI-WEB-493, UI-WEB-511, UI-WEB-523, UI-WEB-519

A template slot is a mark of X when it stands in the own markup of X outside every fill, or inside an own fill of X (UI-WEB-471, UI-WEB-493), a closed fill included, to any depth. It is read in every state sample of X.
Outside every fill it is told by its name, once among the marks of X (UI-WEB-175, UI-WEB-335, UI-WEB-338). Inside an own fill it is told by its node as UI-WEB-473 says, and inside a closed fill as UI-WEB-431 tells a mark: by the path to the template, each step the tag name and the position among the element children of its parent, counted as UI-WEB-519 says, with the kind `node slot` and the name. Two template slots of one own fill with one name are two marks of X, paired in order (UI-WEB-519), and a name that another slot of X holds is no clash.
A `template` inside the fill of an open slot or inside the default content of an own content slot of X is no template slot, no mark and no finding: it stays the markup there (UI-WEB-190, UI-WEB-523).

### UI-WEB-513 — An instance of X fills a template slot with one element that carries the record of the slot where the template stands, and the fill is opaque to X
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-176, UI-WEB-179, UI-WEB-190, UI-WEB-486, UI-WEB-511, UI-WEB-514, UI-WEB-525, UI-WEB-527

The fill of a template slot is the element of the instance that carries `data-ds-fill` (UI-WEB-525), or `data-ds-slot` where UI-WEB-527 reads it, with the name and stands in the expansion where the template stands in the sample: one element, whether an instance of another element, an unmarked copy or plain markup (UI-WEB-486). It is opaque to X as any fill is (UI-WEB-190): `refresh` keeps it as written, and `check` and `refresh` judge the instances in it, itself included, on their own, the parent of such an instance being X (UI-WEB-179).
The attribute is the record of X and no record of the element that carries it, as UI-WEB-486 says of a node slot. An instance that fills no template slot carries no record there (UI-WEB-514).

### UI-WEB-514 — The expansion writes the fill in place of the template or nothing, never the `template`, and an instance that lost the record is drift
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-177, UI-WEB-339, UI-WEB-486, UI-WEB-487, UI-WEB-511, UI-WEB-513

The expansion of an instance of X (UI-WEB-177) writes the element of the fill as the instance has it, with the attribute on it, in place of the template, the markup from the start tag to the end tag of the template; the bytes around a filled template stay as the sample of X has them. With no fill the template is a mark of X that is neither overridden nor filled, so the expansion removes the template, from its start tag to its end tag, together with the whitespace before it, as UI-WEB-177 says of every such mark. The `template` itself is written into no instance, and no `data-ds-slot` of an unfilled template slot is.
An instance whose element at the place has lost the attribute fills nothing: the instance is drift (UI-WEB-161), and `refresh` writes the expansion over it, which holds nothing at the place, as UI-WEB-487 says of a node slot and UI-WEB-339 of a content slot whose record is lost.

### UI-WEB-515 — `refresh` keeps the fill of a template slot and `check` accepts it and reports no drift for an empty point
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-190, UI-WEB-513, UI-WEB-514

`refresh` writes the expansion of an instance of X (UI-WEB-514) and keeps the element of the fill at the template slot as written; a second run changes nothing (UI-WEB-155). `check` accepts the fill and finds no drift at it, and an instance that fills nothing at a template slot, so holds nothing at the place, is no drift (UI-WEB-161).
An instance written before the sample marked the point is no drift as long as it holds nothing at the place, so no instance is changed by `check` or `refresh` until it carries an element there.

### UI-WEB-516 — A fill of a template slot that breaks the rules of the fills is `EMBED-NO-SLOT`
- **kind:** req
- **depends:** UI-WEB-181, UI-WEB-189, UI-WEB-335, UI-WEB-491, UI-WEB-511, UI-WEB-513, UI-WEB-526, UI-WEB-528

An instance that records a template slot on two elements, by `data-ds-fill` or `data-ds-slot` with its name (UI-WEB-528), fills one slot twice and is `EMBED-NO-SLOT <file>:<line> <ID> <state> <slot>` (UI-WEB-189), left untouched (UI-WEB-181). So is an instance that carries the name where the sample of X in a state it names has no slot of that name, a template slot of an own fill or closed fill included (UI-WEB-335).
An instance of X whose fill, recorded by `data-ds-slot`, is an instance of an element whose sample marks the name as a slot, content or node, in a state it names would carry one attribute for two slots, so it is `EMBED-NO-SLOT`, as UI-WEB-491 says of a node slot; recorded by `data-ds-fill` it is no clash (UI-WEB-526).

### UI-WEB-517 — `convert` matches a copy of X at a template slot when the copy holds exactly one element there or nothing, and the place is no other difference
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-197, UI-WEB-198, UI-WEB-200, UI-WEB-205, UI-WEB-418, UI-WEB-488, UI-WEB-511, UI-WEB-514

A copy of X matches a state whose sample has a template slot when it holds exactly one element where the template stands, whatever its tag, attributes and content, that element being the fill, or holds nothing there, every other byte being those of the expansion with that fill or with none (UI-WEB-514). The place is one of those where a copy may differ (UI-WEB-418), as the place of a node slot is (UI-WEB-488); the instance that a nested copy has become there (UI-WEB-197) is the one element.
A copy that holds there only text or whitespace, or several elements, does not match, and the first difference is named by the place `text` or `element <tag>` (UI-WEB-205). A template slot is never inferred: no command writes it into a sample, and a difference at its place is neither a text nor a content slot to infer at the parent (UI-WEB-198, UI-WEB-200).

### UI-WEB-518 — `convert` writes the element of a template slot as the record on it, writes nothing for an empty point, and a second run changes nothing
- **kind:** req
- **depends:** UI-WEB-178, UI-WEB-193, UI-WEB-197, UI-WEB-202, UI-WEB-203, UI-WEB-204, UI-WEB-212, UI-WEB-489, UI-WEB-513, UI-WEB-517, UI-WEB-529, UI-WEB-531

The converted instance records the element that the copy holds at a template slot with `data-ds-fill="<name>"` on it (UI-WEB-531), as UI-WEB-489 says of the element of a node slot: after the last attribute of its start tag when it is plain markup (UI-WEB-202), at the place of UI-WEB-529 among its records when it is an instance or a copy that `convert` turns into one first (UI-WEB-197). A copy that holds nothing at the place is recorded as nothing (UI-WEB-204), and no other byte of the copy changes (UI-WEB-203).
A copy in the fill is judged as any copy in a fill (UI-WEB-212). A second `convert` finds the converted copy as an instance and changes nothing, and the instance passes `check` with no drift and no finding that the sample does not already give (UI-WEB-193).

### UI-WEB-519 — Inside an own fill or a closed fill the fill of a template slot is paired by node, and `refresh`, `check` and `convert` treat it as outside every fill
- **kind:** req
- **depends:** UI-WEB-431, UI-WEB-436, UI-WEB-473, UI-WEB-494, UI-WEB-495, UI-WEB-502, UI-WEB-512, UI-WEB-513, UI-WEB-517, UI-WEB-518, UI-WEB-514

The element of an instance that fills a template slot of an own fill or a closed fill is found by the node of UI-WEB-512, not by the name alone (UI-WEB-494, UI-WEB-502). `refresh` keeps it and writes the rest of the fill from the sample, a second run changes nothing, and `check` reports drift only outside the fills.
`convert` matches and writes there as UI-WEB-517 and UI-WEB-518 say, the place being one where a copy may differ with every other byte of the fill equal to the expansion (UI-WEB-495). An element at a place where the sample has no template slot is not paired: it is dropped (UI-WEB-436); the tag of the filler is never compared.
A template slot takes a position among the element children (UI-WEB-512) only when filled, the element standing at the template's position; an unfilled one takes none (UI-WEB-514), so later siblings pair in order. Template slots of one name in one parent pair in order with the elements that carry the name's record.

### UI-WEB-520 — The neutral form of a state sample keeps a template slot as written, so two states that differ only by it are distinct
- **kind:** req
- **depends:** UI-WEB-390, UI-WEB-391, UI-WEB-396, UI-WEB-400, UI-WEB-433, UI-WEB-492, UI-WEB-511

The neutral form of the sample of a state of X (UI-WEB-391) keeps each template slot as it is written, an empty `template` with its `data-ds-slot` (UI-WEB-396): it has no default content to empty (UI-WEB-492). Two states of X whose samples differ only by the presence, the place or the name of a template slot are distinct (UI-WEB-400), and a template slot inside a closed fill is compared as the rest of the closed fill is (UI-WEB-433).
Two states that differ in nothing else are not `EMBED-STATE-INDISTINCT` by a template slot (UI-WEB-390), since an instance can tell them apart by what it owns.

### UI-WEB-521 — A template slot in a combination of states is a mark of the composed result, and a sample with no template slot is read as before
- **kind:** req
- **depends:** UI-WEB-161, UI-WEB-225, UI-WEB-498, UI-WEB-511, UI-WEB-512, UI-WEB-514, UI-WEB-515

The marks of an instance of several states are those of the composed result (UI-WEB-225): a template slot is a slot of X in the combination when the composed result holds the template at a place of UI-WEB-512.
A sample with no `data-ds-slot` on a `template` is read, and reported, exactly as without UI-WEB-511: the same findings, no new one, and a copy that converts to the same bytes with the same `CONVERT-COPY` line before the template slot is marked converts so after it (UI-WEB-498). An instance that holds nothing at the place of a template slot is no drift (UI-WEB-515).

### UI-WEB-522 — A template slot is refused as `EMBED-NODE-SLOT` only outside every fill, for a name that X already uses
- **kind:** req
- **depends:** UI-WEB-162, UI-WEB-164, UI-WEB-175, UI-WEB-182, UI-WEB-205, UI-WEB-335, UI-WEB-338, UI-WEB-373, UI-WEB-490, UI-WEB-491, UI-WEB-496, UI-WEB-511, UI-WEB-512

A template slot outside every fill whose name is already a slot of the element, a slot element of the own markup of X, a node slot, another template slot or a node that passes a record through (UI-WEB-175, UI-WEB-335, UI-WEB-338), is refused as `EMBED-NODE-SLOT <file>:<line> <name> <reason>` (UI-WEB-490): `<line>` is the start tag of the template and `<reason>` is `name already a slot of the element`. The template counts as a node slot among the holders of a name, and the sort, the failure, the absence of a debt form and the unwritten correction are those of UI-WEB-490, judged on every sample file.
Each instance that reaches such a sample is `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182) and each copy `CONVERT-UNMATCHED` with the reason `sample unusable: node slot refused: name already a slot of the element` (UI-WEB-205, UI-WEB-491). Inside an own fill no name clash is judged and `EMBED-NODE-SLOT` is never printed (UI-WEB-496).

### UI-WEB-523 — A `template` that is no template slot is no mark and adds no finding of its own
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-190, UI-WEB-241, UI-WEB-266, UI-WEB-496, UI-WEB-499, UI-WEB-507, UI-WEB-511, UI-WEB-512

A `data-ds-slot` on a `template` that holds anything between its tags, whose value is no name of UI-WEB-174, that has no end tag, or that carries `data-ds` or `data-ds-closed-slot`, is no template slot and no slot of X of any kind, and gives no finding of its own, as UI-WEB-496 and UI-WEB-507 read a `data-ds-slot` that is no mark. One inside the fill of an open slot is no mark either (UI-WEB-512, UI-WEB-190).
Such a `template` stays the markup of the sample, written into every instance as the sample has it, and it is never read as a content slot (UI-WEB-175) or a plain slot (UI-WEB-499). The rules for an element that no end tag closes apply to a `template` without an end tag as to any element (UI-WEB-241, UI-WEB-266). No other finding is added for a template slot.

### UI-WEB-524 — Wherever a rule of the node slots speaks of a node slot, a template slot is one, with the default content and the writing of UI-WEB-511 and UI-WEB-514
- **kind:** req
- **depends:** UI-WEB-485, UI-WEB-486, UI-WEB-487, UI-WEB-488, UI-WEB-489, UI-WEB-490, UI-WEB-491, UI-WEB-492, UI-WEB-493, UI-WEB-494, UI-WEB-495, UI-WEB-496, UI-WEB-497, UI-WEB-498, UI-WEB-511, UI-WEB-514, UI-WEB-522, UI-WEB-523

UI-WEB-486 to UI-WEB-498 name the node slot, and they hold for a template slot as for a node slot, with the places, the identification, the findings and the writing that UI-WEB-511 to UI-WEB-523 tell: a template slot is a place where an instance of X owns one element, where a node slot holds a default node and a template slot holds nothing.
The rules of the content slots and of the plain slots are unchanged: a template slot is no content slot and no plain slot, and it never collides with a mark of another kind other than by the name rule of UI-WEB-522.

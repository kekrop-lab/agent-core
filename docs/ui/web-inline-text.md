### UI-WEB-656 — `data-ds-text-inline="<name>"` in the sample of X lets the content text `<name>` of that node hold phrasing markup
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-175, UI-WEB-659, UI-WEB-190

`data-ds-text-inline` holds one name, that of a content entry `<name>` (never a `<name>@<attr>` one) that the same element lists in `data-ds-text`. It is valid only in the sample of X, on an element of X's own markup: its nearest `data-ds` ancestor-or-self is the root of X and no fill holds it.
The content of that element, in the sample and in an instance of X, may then be text or phrasing content (UI-WEB-659). An element without the attribute holds text only, as UI-WEB-174 says.
The content is opaque like a slot fill (UI-WEB-190): the attributes of its elements are the copy's own, and none of them, a `data-ds-*` one included, is a mark or a record of X.
The author of the sample of X writes the attribute: no command writes it and no copy needs it. Why: the permission belongs to the element, so no copy is marked for it.

### UI-WEB-657 — An attribute elsewhere or with a wrong name is refused as `EMBED-TEXT-INLINE <file>:<line> <name> <reason>`, and the sample is unusable as a source
- **kind:** req
- **depends:** UI-WEB-162, UI-WEB-182, UI-WEB-263, UI-WEB-545, UI-WEB-656

`<file>:<line>` is the start tag of the element that carries the attribute, `<name>` the value as written, or `-` for an empty one, and `<reason>` the first that holds of `not on the own markup of an element sample` (a screen, a layout, a fill, a nested instance) and `no content entry of that name on the node` (no `data-ds-text`, an attribute entry only, another name).
One line is printed for each such element. The line is judged, sorted and counted, and it fails `check` and `refresh`, as UI-WEB-545 says of `EMBED-OPEN-SLOT`: each instance that reaches the sample is `EMBED-SOURCE-UNPARSABLE`, and `convert` prints `sample unusable: inline text refused: <reason>` for each copy of X. `refresh` leaves that sample file as it is.

### UI-WEB-658 — The expansion of an instance never carries `data-ds-text-inline`
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-177, UI-WEB-178, UI-WEB-656, UI-WEB-657

The expansion removes the attribute of the sample of X with the whitespace before it, as it removes a mark that is neither overridden nor filled (UI-WEB-177), on the root of X too, whether the entry is overridden or not.
So a plain copy is byte for byte the expansion it was before the sample got the attribute: it is no drift (UI-WEB-161) and `refresh` writes nothing (UI-WEB-155). The same holds for the sample of a composite that nests X and was written before. An attribute written by hand on a copy is refused (UI-WEB-657).

### UI-WEB-659 — Phrasing content is text and the elements of a closed list taken from the HTML phrasing content
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-190, UI-WEB-656

The allowed element names, at any depth and in any letter case, are `a abbr area audio b bdi bdo br button canvas cite code data datalist del dfn em embed i iframe img input ins kbd label map mark math meter object output picture progress q rp rt ruby s samp select small span strong sub sup svg textarea time u var video wbr`, and any name with a hyphen (an autonomous custom element). Comments are no elements.
The check does not look into `svg`, `math`, `select`, `datalist`, `picture`, `audio`, `video`, `object` and `map`: HTML judges what stands there. Every other name is refused, `script`, `style`, `template`, `noscript`, `link`, `meta` and each block, heading, list, table and sectioning element included.
An element tagged with `data-ds` is allowed when its root has an allowed name; what it holds belongs to its own element and is judged on its own, as in a slot (UI-WEB-190).

### UI-WEB-660 — Any other element in an inline text is `EMBED-INLINE-CONTENT`, and in a sample it makes the source unusable
- **kind:** req
- **depends:** UI-WEB-153, UI-WEB-162, UI-WEB-181, UI-WEB-182, UI-WEB-264, UI-WEB-656, UI-WEB-659

`EMBED-INLINE-CONTENT <file>:<line> <ID> <state> <entry> <tag>` is printed by `check` and `refresh` for an instance whose listed inline entry holds an element outside the list of UI-WEB-659, such as a block element, a table part, `script`, `style` or `template`. `<line>` is the start tag of the instance, `<tag>` the lower-case name of the first such element in document order. The instance is left untouched with everything inside it (UI-WEB-153), and the line fails the run.
Where the default content at an inline node in a sample holds such an element, the sample breaks a mark rule: `EMBED-SOURCE-UNPARSABLE` (UI-WEB-182) with a reason that names the entry and the element (UI-WEB-264). An unlisted entry is no finding: the instance takes the default.

### UI-WEB-661 — `refresh` keeps the markup of a listed inline text byte for byte, and `check` finds no drift there
- **kind:** req
- **depends:** UI-WEB-155, UI-WEB-161, UI-WEB-176, UI-WEB-177, UI-WEB-656, UI-WEB-659

The expansion writes the content of an inline entry that the instance lists as the instance holds it, never decoded, markup included, in a closed fill and an own fill too. An instance tagged with `data-ds` inside it is judged and rewritten on its own, and a second run changes nothing (UI-WEB-155).
Another attribute of the node, or anything outside the content, that differs from the expansion is drift (UI-WEB-161), and `refresh` corrects it and keeps the content. An entry that the instance does not list takes the default of the sample, as any text entry.

### UI-WEB-662 — At a passed-through node the permission comes from the sample of the nested element, to any depth
- **kind:** req
- **depends:** UI-WEB-330, UI-WEB-334, UI-WEB-430, UI-WEB-472, UI-WEB-656, UI-WEB-658, UI-WEB-270

Where a text entry of X stands on a node of a nested instance, inside a closed fill or an own fill too, the node may hold phrasing content when the sample of that instance's element, for its states, carries `data-ds-text-inline` for the entry at the paired node, or gets the permission there from a deeper element by this same rule.
The sample of X writes no attribute: a composite written before the nested element got the mark stays valid and byte-equal (UI-WEB-658), and it and its instances may then hold markup there. In an unmarked copy (UI-WEB-334), whose element's sample is not read, the node holds text only.
Every reader of a sample, the composer of the combination pictures (UI-WEB-270) included, takes the permission this way: no attribute on another node or sample gives it.

### UI-WEB-663 — The neutral form empties the whole content of an inline text, and the attribute composes like any attribute
- **kind:** req
- **depends:** UI-WEB-221, UI-WEB-222, UI-WEB-225, UI-WEB-391, UI-WEB-396, UI-WEB-612, UI-WEB-656, UI-WEB-390, UI-WEB-182

The neutral form (UI-WEB-391) empties the content of an inline text, its elements included, so two states that differ only there are indistinct (UI-WEB-390). The attribute stays as written (UI-WEB-396).
In a combination of states `data-ds-text-inline` is an attribute that a state sets, adds or removes (UI-WEB-221, UI-WEB-222), and the permission is that of the composed result (UI-WEB-225), which is judged as one sample: markup at a node that has no permission there breaks the mark rules (UI-WEB-182).

### UI-WEB-664 — `convert` matches a copy with phrasing content at an inline text and writes no `data-ds-text-inline`
- **kind:** req
- **depends:** UI-WEB-194, UI-WEB-197, UI-WEB-213, UI-WEB-458, UI-WEB-656, UI-WEB-659, UI-WEB-662, UI-WEB-174

A copy whose content at an inline text is phrasing content (UI-WEB-659) matches the state there, combinations and inserted nodes (UI-WEB-458) included, and the instance written for it keeps that markup, listing the entry. An unmarked copy tagged with `data-ds` inside is converted first (UI-WEB-197).
A copy with any other element there does not match, as for a text mark that the sample carries (UI-WEB-213). `convert` writes the attribute into no sample and no copy and leaves an existing one byte for byte.
In samples that hold no `data-ds-text-inline`, `check`, `refresh` and `convert` treat every text entry by the text-only rule of UI-WEB-174 and UI-WEB-213.

### UI-DSG-148 — The Designer's instructions of the web layer say when to write `data-ds-text-inline` and what a copy may then hold
- **kind:** req
- **depends:** UI-WEB-656, UI-WEB-658, UI-WEB-659, UI-WEB-662

The text the web layer gives the Designer tells to write `data-ds-text-inline="<name>"` in the element's own sample, on the node that lists the content text `<name>`, when copies of the element hold inline markup such as `strong` or `span` in that text (UI-WEB-656). It says that a plain copy stays as it is, that a copy writes nothing new (UI-WEB-658), that block content stays an error (UI-WEB-659) and that a composite takes the permission from the nested element (UI-WEB-662).
It says that such markup needs no `data-ds-change`.

### UI-DSG-149 — The Designer's instructions of the web layer say how `EMBED-TEXT-INLINE` and `EMBED-INLINE-CONTENT` are cleared
- **kind:** req
- **depends:** UI-WEB-657, UI-WEB-660, UI-DSG-148

The text the web layer gives the Designer tells that `EMBED-TEXT-INLINE` (UI-WEB-657) is cleared by moving the attribute to the node of the element's own sample that lists the text, by correcting the name or by removing it, and `EMBED-INLINE-CONTENT` (UI-WEB-660) by replacing the named element with phrasing markup or by making the place a slot.

### UI-DSG-115 — The Designer's instructions of the web layer say when to write a slot on a plain element of a closed fill and how to write it
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-499, UI-WEB-505, UI-DSG-83, UI-DSG-91

The text the web layer gives the Designer tells to mark a slot on a plain element inside the closed fill of an element X (UI-DSG-83) when X renders that fill itself but an instance of X is meant to put its own content at one spot in it: the Designer writes `data-ds-slot="<name>"` on that element, with a name of UI-WEB-174, and the default content between its tags (UI-WEB-499). It says that the element has an end tag and carries no `data-ds` of its own, that it may stand at any depth in the closed fill (UI-DSG-91), and that it is a slot of X although the rest of the fill stays X's own markup.
It tells that no command writes this mark, so the Designer writes it by hand (UI-WEB-505).

### UI-DSG-116 — The Designer's instructions of the web layer say how an instance fills a slot of a closed fill and what `refresh` and `check` do with the fill
- **kind:** req
- **depends:** UI-WEB-500, UI-WEB-501, UI-WEB-502, UI-DSG-60, UI-DSG-61, UI-DSG-92, UI-DSG-115

The text the web layer gives the Designer tells that an instance fills such a slot by writing `data-ds-slot="<name>"` on the element at the same node of the closed fill, with the content inside it as the fill, and that an instance that writes none has the default content (UI-WEB-501). It says that the slot is told by its node and not by its name, so one name may stand at several nodes (UI-WEB-500).
It tells that `refresh` keeps the fill and writes the rest of the closed fill from the sample, and that `check` reports drift only outside the fills (UI-WEB-502, UI-DSG-61). It says that a fill at a node, tag or name that matches no such slot is dropped and the default content is written, so the Designer rereads the instances after changing the structure of a closed fill and runs `refresh` (UI-WEB-502, UI-DSG-92, UI-DSG-60).

### UI-DSG-117 — The Designer's instructions of the web layer say how the states and `convert` treat a slot of a closed fill
- **kind:** req
- **depends:** UI-WEB-503, UI-WEB-504, UI-WEB-505, UI-DSG-81, UI-DSG-93, UI-DSG-115

The text the web layer gives the Designer tells that two states of an element that differ only by the content inside such a slot are `EMBED-STATE-INDISTINCT`, cleared as UI-DSG-81 says by a change at a place no instance owns, and that two states that differ by a node, a tag or a text of the closed fill outside the marks are distinct (UI-WEB-503, UI-DSG-93).
It says that `convert` treats the content of such a slot as a place where a copy may differ, converts the nested copies in it first, and writes the content as the fill of the instance, a content equal to the default recorded as nothing; any other difference inside the closed fill keeps the copy unmatched as it stands (UI-WEB-504, UI-WEB-505).

### UI-DSG-118 — The Designer's instructions of the web layer say what is refused for a slot of a closed fill and how each case is cleared
- **kind:** req
- **depends:** UI-WEB-427, UI-WEB-499, UI-WEB-507, UI-DSG-84, UI-DSG-92, UI-DSG-115, UI-DSG-116

The text the web layer gives the Designer tells that a slot on a plain element of a closed fill adds no finding (UI-WEB-507): a `data-ds-slot` whose value is no slot name, or on an element with no end tag, or inside the content of an open slot, is no slot of the element and stays the markup of the element, so the Designer clears it by writing a valid name on an element with an end tag at a place that UI-WEB-499 allows.
It says that `data-ds-closed-slot` on a plain element is refused as `EMBED-CLOSED-SLOT` with the reason `outside a passed-through place` (UI-WEB-427, UI-DSG-84), cleared by removing the attribute, and that a fill an instance writes at a node that has no such slot is dropped by `refresh` (UI-DSG-92).

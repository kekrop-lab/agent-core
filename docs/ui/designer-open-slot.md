### UI-DSG-128 — The Designer's instructions of the web layer say when to write `data-ds-open-slot` and what it does
- **kind:** req
- **depends:** UI-WEB-437, UI-WEB-537, UI-WEB-538, UI-WEB-539, UI-WEB-540, UI-WEB-548, UI-DSG-91

The text the web layer gives the Designer tells to write `data-ds-open-slot="<name>"`, with one slot name equal to the `data-ds-slot` name of the same element, on the slot element of a nested instance inside a closed fill of an element X when instances of X are meant to fill that slot with any number of child elements, as a data-driven list does, where the sample holds elements in it and UI-WEB-437 would close it implicitly (UI-WEB-537). It says that the slot is then a mark of X: an instance fills it with any content, `refresh` keeps that content and `check` finds no drift there (UI-WEB-538, UI-WEB-539), while the nested instances inside the content are the instance's own and no marks of X.
It tells that `convert` lets a copy hold any content there and writes it into the new instance, that no command writes the attribute, and that without it the slot is closed as UI-WEB-437 says (UI-WEB-540, UI-WEB-548).

### UI-DSG-129 — The Designer's instructions of the web layer say what is refused for `data-ds-open-slot` and how each refusal is cleared
- **kind:** req
- **depends:** UI-WEB-542, UI-WEB-543, UI-WEB-544, UI-WEB-545, UI-DSG-63, UI-DSG-84, UI-DSG-128

The text the web layer gives the Designer tells that `EMBED-OPEN-SLOT <file>:<line> <name> <reason>` (UI-WEB-543) is printed for an attribute outside a closed fill of the sample of the element that holds it (`outside a closed fill`; elsewhere it stands only where the expansion of an instance writes it, UI-WEB-542, UI-WEB-544), for an element that also carries `data-ds-closed-slot` (`closed and opened on one node`), and for a value that is not equal to the `data-ds-slot` name of its element (`no slot record of that name on the node`). It tells that each is cleared by removing one of the two attributes, correcting the name or removing the attribute, that the line fails `check` and `refresh`, that `refresh` never edits the sample for it and that a sample with it is unusable as a source until then (UI-WEB-545), since the tool never guesses (UI-DSG-63, UI-DSG-84).
It says that on a slot whose content is text only the attribute is valid and changes nothing (UI-WEB-542).

### UI-DSG-130 — The Designer's instructions of the web layer say that two states that differ only inside an opened slot are indistinct, and how its states conflict
- **kind:** req
- **depends:** UI-WEB-541, UI-WEB-546, UI-WEB-547, UI-DSG-72, UI-DSG-81, UI-DSG-93, UI-DSG-128

The text the web layer gives the Designer tells that the neutral form empties the content of an opened slot, the elements in it included: two states of an element that differ only inside it, in a text or in a number of child elements, are `EMBED-STATE-INDISTINCT` (UI-WEB-541), cleared as UI-DSG-81 says by a change at a place no instance owns, outside the opened slot, so every state of the element needs a change of its own elsewhere (UI-DSG-93).
It says that `data-ds-open-slot` is an attribute of a state sample like any other in a combination of states (UI-WEB-546): two states that write it differently, or a state that adds or removes it while another changes what that slot holds, give `EMBED-STATE-CONFLICT`, which an instance never clears (UI-WEB-547) and is cleared as UI-DSG-72 says, by making the states agree on the attribute.

### UI-DSG-131 — The Designer's instructions of the web layer say when a slot of a nested instance inside a closed fill is a mark of the element
- **kind:** req
- **depends:** UI-WEB-437, UI-WEB-537, UI-DSG-128

The text the web layer gives the Designer tells that inside a closed fill a slot of a nested instance is a mark of the element only when its content is text only, with no child element, or when its element carries `data-ds-open-slot` (UI-WEB-437, UI-DSG-128); otherwise it is closed implicitly, its content is the element's own markup and the marks inside it pass through (UI-WEB-437).
It tells that the Designer opens a slot of that kind by the attribute alone, never by what the slot holds, and that a slot that holds elements and carries no attribute stays closed (UI-WEB-537).

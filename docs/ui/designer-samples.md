### UI-DSG-48 — The samples and stories of a base element use generic realistic content, never the data of one block that uses it
- **kind:** req
- **depends:** UI-STR-2, UI-STR-4, UI-STP-11, UI-DSG-39

The samples (UI-STP-11) and the stories of a base element show realistic but generic content, such as a label and a value ("Label - Value"), a short name, a plain number. They never reproduce the data of one block that uses the element: how the element looks in a specific use is shown by that block (UI-STR-4), and a base element stays free of any one use (UI-DSG-39).
This is a review rule with no mechanical check. The Designer applies it to the samples of a base element and the Coder to its stories; the Reviewer checks both.

### UI-DSG-49 — A block does not repeat the states of a base it is built from as its own stories, it shows only its own states
- **kind:** req
- **depends:** UI-STR-4, UI-STR-13, UI-STR-14, UI-STP-5, UI-PAL-6, UI-DSG-48

The states of a base element (for example disabled, focused, error) are shown by that base element's own samples and stories. A block built from it (UI-STP-5) does not list them again as its own states or stories: it shows the states that are its own, the ones that change what the block lays out or shows (UI-STR-14).
A state of a block that differs from another state only by a state of its base is a duplicate (UI-STR-13). This is a review rule with no mechanical check.

### UI-DSG-50 — The visible text of the samples and stories of a base element carries no domain word of the consumer's product
- **kind:** req
- **depends:** UI-STR-2, UI-DSG-48, UI-DSG-39, UI-SCK-25, UI-SCK-26, UI-SCK-27

The text a person reads in a sample or a story of a base element, its labels, values, placeholders and messages, uses neutral words ("Label", "Value", "Item", "Name") and no word that belongs to the domain of the consumer's product, because a base element is the same in every domain (UI-DSG-39) and a domain word ties it to one block's use (UI-DSG-48).
This is a review rule. A mechanical check guards only part of it: the `domain-word` rule of UI-SCK-26 and UI-SCK-27 fails a base element whose ID, variant name or state name has a word the consumer lists in `domainWords` (UI-SCK-25). It reads no visible text, so the text of a sample or a story is held by review alone.

### UI-DSG-51 — The checklist checks the samples and stories of base elements as UI-DSG-48 to UI-DSG-50 state them
- **kind:** req
- **depends:** UI-DSG-24, UI-DSG-28, UI-DSG-48, UI-DSG-49, UI-DSG-50

When the diff adds or changes a sample or a story of a base element, the Reviewer checks that its content is generic (UI-DSG-48) and that its visible text carries no domain word of the product (UI-DSG-50). When the diff adds or changes a story of a block, it checks that the story is not a state of a base the block is built from (UI-DSG-49).
A failed item is an ordinary inline finding of the merge request (UI-DSG-28).

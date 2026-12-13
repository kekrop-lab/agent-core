### UI-DSG-119 — The Designer's instructions of the web layer say when to write a template slot in the sample of an element and how to write it
- **kind:** req
- **depends:** UI-WEB-174, UI-WEB-511, UI-WEB-514, UI-WEB-517, UI-DSG-62, UI-DSG-110

The text the web layer gives the Designer tells to mark a template slot when an element ends or holds a projection point where a caller may put at most one element of its own and by default nothing stands (UI-WEB-511): the Designer writes `<template data-ds-slot="<name>"></template>` there, with a name of UI-WEB-174 and nothing between the tags, not even whitespace. It says that the template renders nothing, that the node slot of UI-DSG-110 is the choice when the default is an element, and that the content slot of UI-DSG-62 is the choice when the content is the children of a wrapper.
It tells that no command writes a template slot, so the Designer writes it by hand (UI-WEB-517), and that the template is never written into an instance (UI-WEB-514).

### UI-DSG-120 — The Designer's instructions of the web layer say how an instance fills a template slot and what `refresh` and `check` do with the fill
- **kind:** req
- **depends:** UI-WEB-513, UI-WEB-514, UI-WEB-515, UI-WEB-516, UI-WEB-527, UI-DSG-60, UI-DSG-111, UI-DSG-119, UI-DSG-124, UI-DSG-126

The text the web layer gives the Designer tells that an instance fills a template slot by writing, where the template stands, one element of its own that carries `data-ds-fill` with the name of the slot, or `data-ds-slot` where UI-WEB-527 reads it (UI-DSG-124, UI-DSG-126), with no wrapper around it (UI-WEB-513). It says that an instance that writes none has nothing there, that `refresh` keeps the element as written and judges the instances in it on their own, and that an instance that lost the attribute is drift and gets nothing at the place (UI-WEB-514, UI-WEB-515, UI-DSG-60).
It tells that the same name on two elements, or a name that the sample does not mark as a slot, is `EMBED-NO-SLOT` (UI-WEB-516).

### UI-DSG-121 — The Designer's instructions of the web layer say how `convert` and the states treat a template slot
- **kind:** req
- **depends:** UI-WEB-517, UI-WEB-518, UI-WEB-520, UI-DSG-62, UI-DSG-63, UI-DSG-111, UI-DSG-119

The text the web layer gives the Designer tells that `convert` matches a copy that holds exactly one element at the place of a template slot, or nothing there, and writes the attribute on that element, a copy with nothing there recorded as nothing, and that a copy with text only or with several elements there stays unmatched (UI-WEB-517, UI-WEB-518, UI-DSG-62).
It says that two states that differ by the presence, the place or the name of a template slot are distinct states, as the neutral form keeps the empty template (UI-WEB-520, UI-DSG-63).

### UI-DSG-122 — The Designer's instructions of the web layer say that a template slot may stand inside an own fill and a closed fill, and not inside the fill of an open slot
- **kind:** req
- **depends:** UI-WEB-512, UI-WEB-519, UI-WEB-521, UI-DSG-113, UI-DSG-119, UI-DSG-120

The text the web layer gives the Designer tells that a template slot may stand wherever a node slot may stand: outside every fill, inside an own fill of the element and inside a closed fill (UI-WEB-512). It says that inside a fill it is told by its node, so one name may stand at several such places, that an instance fills it at its place with one element that carries the name, and that `refresh`, `check` and `convert` treat it there as outside every fill (UI-WEB-519, UI-DSG-113).
It tells that a template inside the fill of an open slot belongs to the instances nested there and is no slot of the element, and that a sample with no template slot is read as before (UI-WEB-512, UI-WEB-521).

### UI-DSG-123 — The Designer's instructions of the web layer say what is refused for a template slot, what is no slot, and how each case is cleared
- **kind:** req
- **depends:** UI-WEB-522, UI-WEB-523, UI-DSG-112, UI-DSG-119

The text the web layer gives the Designer tells that a template slot outside every fill whose name is already a slot of the element is refused as `EMBED-NODE-SLOT <file>:<line> <name> name already a slot of the element`, that it fails `check` and `refresh`, that each instance and copy that reaches such a sample is unusable, and that it is cleared by renaming the template slot (UI-WEB-522, UI-DSG-112).
It says that a `template` that holds anything between its tags, whose value is no slot name, or that carries `data-ds` or `data-ds-closed-slot`, is no slot of the element, gives no finding and stays the markup of the sample, so the Designer clears it by emptying the template and writing a valid name (UI-WEB-523).

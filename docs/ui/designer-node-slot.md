### UI-DSG-110 — The Designer's instructions of the web layer say when to write a node slot in the sample of an element and how to write it
- **kind:** req
- **depends:** UI-WEB-175, UI-WEB-485, UI-WEB-487, UI-WEB-488, UI-WEB-492, UI-DSG-62, UI-DSG-63

The text the web layer gives the Designer tells to mark a node slot when an element places the content of its caller at a spot with no wrapper element of its own, the way a framework projects a caller's element into a place (UI-WEB-485): the sample shows a default element there as a nested instance, and the Designer writes `data-ds-slot="<name>"` on the root of that nested instance, with a name that the nested element does not mark as a slot itself. It says that the whole nested node is then the default and a caller replaces it with its own element, and that a slot whose content is only the children of a wrapper is marked on the wrapper as before (UI-WEB-175).
It tells that no command writes a node slot, so the Designer writes it by hand (UI-WEB-488), and that two states that differ only inside the default node are `EMBED-STATE-INDISTINCT` (UI-WEB-492, UI-DSG-63).

### UI-DSG-111 — The Designer's instructions of the web layer say how an instance fills a node slot, and what `refresh`, `check` and `convert` do with the fill
- **kind:** req
- **depends:** UI-WEB-486, UI-WEB-487, UI-WEB-488, UI-WEB-489, UI-WEB-527, UI-DSG-60, UI-DSG-62, UI-DSG-110, UI-DSG-124, UI-DSG-126

The text the web layer gives the Designer tells that an instance fills a node slot by writing, at the place of the nested node, one element of its own that carries `data-ds-fill` with the name of the slot, or `data-ds-slot` where UI-WEB-527 reads it (UI-DSG-124, UI-DSG-126): an instance of another element, a copy or plain markup, with no wrapper around it (UI-WEB-486). It says that an instance that writes no such element has the default node, that `refresh` keeps the element as written and judges the instances in it on their own, and that an instance that lost the attribute is drift and gets the default node back (UI-WEB-487, UI-DSG-60).
It tells that `convert` matches a copy that holds exactly one element at that place and writes `data-ds-fill` on it (UI-WEB-488, UI-WEB-489), and that a copy with no element there, or with several, stays unmatched (UI-DSG-62).

### UI-DSG-112 — The Designer's instructions of the web layer say what is refused for a node slot and how each refusal is cleared
- **kind:** req
- **depends:** UI-WEB-485, UI-WEB-490, UI-WEB-491, UI-DSG-63, UI-DSG-110, UI-DSG-111, UI-DSG-125

The text the web layer gives the Designer tells that `EMBED-NODE-SLOT <file>:<line> <name> <reason>` (UI-WEB-490) is printed for a name that is already a slot of the element, or a node slot whose root also carries `data-ds-closed-slot`, that it fails `check` and `refresh`, and that each instance and copy that reaches such a sample is unusable (UI-WEB-491). It tells that it is cleared by renaming the node slot or by removing the attribute that clashes, since the tool never guesses (UI-DSG-63).
It says that an instance whose fill, recorded by `data-ds-slot`, is an instance of an element that marks the same name as its own slot is `EMBED-NO-SLOT` and is cleared by recording the fill as `data-ds-fill` (UI-WEB-491, UI-DSG-125) or by renaming the node slot (UI-DSG-110), and that a name that the nested element marks as a slot, content or node, is not a node slot but the record of that nested instance (UI-WEB-485).

### UI-DSG-113 — The Designer's instructions of the web layer say that a node slot may also stand inside an own fill of the element, and what that gives
- **kind:** req
- **depends:** UI-WEB-471, UI-WEB-493, UI-WEB-494, UI-WEB-495, UI-WEB-497, UI-DSG-110, UI-DSG-111

The text the web layer gives the Designer tells that the node slot of UI-DSG-110 may also be written on the root of a nested instance that lies inside an own fill of the element, the fill of a slot that is no mark of the element (UI-WEB-471, UI-WEB-493), so a place a caller projects into may sit inside the fill of another nested instance. It says that the slot is told apart by its node, so one name may stand at several such places, and that an instance fills it at its place with one element that carries the name (UI-WEB-494).
It tells that `convert` matches a copy with one other element there and writes the attribute on it (UI-WEB-495), and that two states that differ only inside the default node are `EMBED-STATE-INDISTINCT` as outside a fill (UI-WEB-497).

### UI-DSG-114 — The Designer's instructions of the web layer say that a record in an own fill that is no node slot keeps its meaning and no node slot there is refused
- **kind:** req
- **depends:** UI-WEB-496, UI-WEB-498, UI-DSG-112, UI-DSG-113

The text the web layer gives the Designer tells that inside an own fill a `data-ds-slot` record on a nested root whose name the nested element marks as a slot stays the record of that instance, and that a value that is no slot name, or a root that also carries `data-ds-closed-slot`, is no mark of the element and prints no `EMBED-NODE-SLOT`, and the findings it gave before stand, `EMBED-NO-SLOT` at the nested instance and `EMBED-SOURCE-UNPARSABLE` at an instance that reaches the sample (UI-WEB-496). It says that `EMBED-NODE-SLOT` is never printed for a root in an own fill, that a sample which marks no such node slot is read as before (UI-WEB-498), and that the refusals of UI-DSG-112 keep their meaning outside every fill.

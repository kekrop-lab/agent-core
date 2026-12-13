### UI-DSG-124 — The Designer's instructions of the web layer say how an instance fills a node slot or a template slot with `data-ds-fill`
- **kind:** req
- **depends:** UI-WEB-525, UI-WEB-529, UI-WEB-531, UI-WEB-533, UI-DSG-111, UI-DSG-120

The text the web layer gives the Designer tells that an instance fills a node slot or a template slot by writing, at the place of the nested node or of the template, one element of its own that carries `data-ds-fill` with the name of the slot, with no wrapper around it (UI-WEB-525). It says that `refresh` keeps the element as written, that an instance that lost the attribute is drift and gets the default node, or nothing for a template slot, back, and that the same holds inside an own fill and inside a closed fill (UI-WEB-529, UI-WEB-533).
It tells that `convert` writes `data-ds-fill` on the element that a copy holds at such a place, for every fill, and that a second run changes nothing (UI-WEB-531, UI-DSG-111, UI-DSG-120).

### UI-DSG-125 — The Designer's instructions of the web layer say that `data-ds-fill` is independent of `data-ds-slot`, and that it is the way to fill a slot with an instance that marks a slot on its root
- **kind:** req
- **depends:** UI-WEB-526, UI-WEB-527, UI-DSG-112, UI-DSG-124

The text the web layer gives the Designer tells that an element may carry `data-ds-fill` and `data-ds-slot`, each read for its own meaning (UI-WEB-526): when the filling element is an instance of an element that marks a slot on its root, its `data-ds-slot` is the record of that instance and its `data-ds-fill` the fill of the slot of the element being filled, with equal names too.
It says that `data-ds-slot` alone with the name of a node slot or a template slot on such an instance is `EMBED-NO-SLOT`, left untouched, and is cleared by writing the fill as `data-ds-fill` (UI-WEB-527, UI-DSG-112).

### UI-DSG-126 — The Designer's instructions of the web layer say that a fill written with `data-ds-slot` is read where it is unambiguous and is never rewritten
- **kind:** req
- **depends:** UI-WEB-527, UI-WEB-529, UI-WEB-530, UI-WEB-532, UI-DSG-124

The text the web layer gives the Designer tells that `data-ds-slot` with the name of a node slot or a template slot on the filling element is still a fill when the element marks no slot of that name on its root (UI-WEB-527), and that such an instance passes `check` and `refresh` unchanged (UI-WEB-530).
It says that neither `refresh` nor `convert` rewrites one form of the record into the other, so a Designer who wants `data-ds-fill` writes it by hand (UI-WEB-529, UI-WEB-532).

### UI-DSG-127 — The Designer's instructions of the web layer say what is refused for `data-ds-fill` and that it marks nothing in a sample
- **kind:** req
- **depends:** UI-WEB-528, UI-WEB-534, UI-DSG-124, UI-DSG-125

The text the web layer gives the Designer tells that `data-ds-fill` with a name that is no node slot or template slot of the element is `EMBED-NO-SLOT`, a content slot or a plain slot being filled by `data-ds-slot` only, and that one slot recorded twice, by `data-ds-fill` or by both forms, is `EMBED-NO-SLOT` too, each left untouched (UI-WEB-528).
It says that a `data-ds-fill` in a sample marks no slot of the element and prints no `EMBED-NODE-SLOT`, since it is the record of a nested instance (UI-WEB-534).

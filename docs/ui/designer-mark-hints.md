### UI-DSG-150 — The Designer's instructions of the web layer say when to use a closed slot and when a node slot for a nested element, and the limit of the node slot
- **kind:** req
- **depends:** UI-WEB-400, UI-WEB-485, UI-WEB-492, UI-WEB-493, UI-WEB-497, UI-DSG-85, UI-DSG-110

The text the web layer gives the Designer says which mark to use when a composite element holds a nested element. It is `data-ds-closed-slot` when the content of a slot of the nested instance belongs to the state of the composite, which then writes that content itself (UI-DSG-85, UI-WEB-400). It is a node slot (UI-DSG-110), `data-ds-slot="<name>"` on the root of the nested instance in the state samples of the composite and in its copies, when each copy chooses the state of the nested element (UI-WEB-485, UI-WEB-493).
It tells the limit of the node slot: two states of the composite that differ only inside the node are `EMBED-STATE-INDISTINCT` (UI-WEB-492, UI-WEB-497).

### UI-DSG-151 — The Designer's instructions of the web layer say what the tail of a finding and the `EMBED-NESTED-STATE` line tell
- **kind:** req
- **depends:** UI-WEB-666, UI-WEB-668, UI-WEB-669, UI-DSG-81, UI-DSG-150

The text the web layer gives the Designer says that an `EMBED-STATE-INDISTINCT` or `EMBED-DRIFT` line may end with a tail that names one of the two marks of UI-DSG-150 (UI-WEB-666, UI-WEB-668): the tool prints it only after trying the mark, so writing it as the tail says clears that finding, and a line with no tail is cleared by other means (UI-DSG-81).
It says that `EMBED-NESTED-STATE` from `refresh` (UI-WEB-669) means a sample now shows another state of a nested element, so the Designer looks at it and, where the copy was meant to choose that state, writes the node slot and restores the state.

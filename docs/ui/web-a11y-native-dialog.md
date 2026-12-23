### UI-WA-75 — In a native modal dialog a Tab press that leaves focus on `body` is no escape: the walk presses Tab again
- **kind:** req
- **depends:** UI-WA-9, UI-WA-33, UI-WA-35, UI-WA-36, UI-RNA-40

A native modal is an element that matches `:modal`, such as a `dialog` opened with `showModal()`; Tab after its last control may leave `body` active. This rule applies to the walk of UI-WA-35 when the dialog element (UI-WA-33) matches `:modal`, lies inside an element that does, or holds one.
There a Tab press that leaves focus on `body` is no escape: the walk presses Tab again, at most a small fixed number of times in a row, until focus is back inside the dialog element. An element already visited is then the expected end; an unvisited one is judged and the walk goes on.
Still `DIALOG-FOCUS-ESCAPED` (UI-WA-36) are focus on another element outside the dialog element, even one of that native modal, focus not back within the bound, and `body` at the start of the walk. A dialog outside this condition (`role="dialog"`, `<dialog open>`, `show()`) is judged without this rule. Each press counts towards the cap of 200 presses (UI-WA-9). It holds in the web and React Native gates (UI-RNA-40).

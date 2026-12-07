### UI-SCB-1 — The baseline of a state of a base element or a block is `design/baselines/<state>.png` in the folder of its entity
- **kind:** req
- **depends:** UI-ENT-1, UI-ENT-3, UI-LAY-3, UI-STP-3, UI-STP-11, UI-STR-8, UI-WEB-268

The screenshot comparison engine of `stack/ui` (`ui-screenshots-core.cjs`, UI-LAY-3), which the platform layers run with their own profile, reads the baseline of a state from the entity folder (UI-STP-11): `design/baselines/<state>.png`, the PNG rendering of the sample that the state names. Only entities with an ID, base elements and blocks (UI-STP-3), have a baseline for it; the entity of an element ID is the one that `ui-entities.cjs` returns for it (UI-ENT-3).
No config key of a platform layer says where baselines lie. Only the Designer's samples define a baseline, the Designer owns the `design/` subfolder (UI-STR-8), and a component is compared with it. A file there whose name is not a state of the passport is judged by nothing and is not an error, unless it is the token of a combination that a story of a web run names (UI-WEB-268). A screen and a layout have no baseline for it.

### UI-SCB-2 — The engine never writes a baseline, and `compare` refuses an `--out` inside the `design/baselines` folder of any entity
- **kind:** req
- **depends:** UI-SCB-1, UI-ENT-1, UI-WEB-268

No command of the engine writes into a `design/baselines` folder. `compare` exits 2 with one message when `--out` is inside the `design/baselines` folder of any entity (UI-ENT-1), the entity being found as UI-SCB-1 says.
It writes to `--out` the proposed baselines as `<ID>/<state>.png`, the images of the stories it compared and a difference image for each mismatch, so the Designer commits a proposed baseline as `design/baselines/<state>.png` of the entity folder. A web run writes the proposed baseline of a combination as `<ID>/<token>.png` (UI-WEB-268), and nothing else of UI-SCB-2 changes.

### UI-SCB-3 — A file added, edited or deleted in the `design/` subfolder of a base element or a block selects that element, and one in a screen or a layout selects none
- **kind:** req
- **depends:** UI-SCB-1, UI-AFF-14, UI-AFF-27, UI-ENT-3, UI-STR-8

`select` of the engine, with `--target`, adds to the elements of the run every element whose entity has a file changed in its `design/` subfolder (UI-STR-8): its passport, stylesheet, samples or baselines, whatever the other changes, so a commit of baselines is itself verified. A path in the `design/` subfolder of a screen or a layout selects no element (UI-AFF-27).
The element of a changed path is the entity of UI-ENT-3 whose folder holds it; a path that lies in no entity folder selects nothing by this rule.

### UI-SCB-1 — The baseline of a state of a base element or a block is `design/baselines/<state>.png` in the folder of its entity
- **kind:** req
- **depends:** UI-ENT-1, UI-ENT-3, UI-LAY-3, UI-STP-3, UI-STP-11, UI-STR-8, UI-WEB-268, UI-WEB-283

The screenshot comparison engine of `stack/ui` (`ui-screenshots-core.cjs`, UI-LAY-3), which the platform layers run with their own profile, reads the baseline of a state from the entity folder (UI-STP-11): `design/baselines/<state>.png`, the PNG rendering of the sample that the state names. Only entities with an ID, base elements and blocks (UI-STP-3), have a baseline for it; the entity of an element ID is the one that `ui-entities.cjs` returns for it (UI-ENT-3).
No config key of a platform layer says where baselines lie. Only the Designer's samples define a baseline, the Designer owns the `design/` subfolder (UI-STR-8), and a component is compared with it. A file there whose name is not a state of the passport is judged by nothing and is not an error, unless it is the token of a combination that a story of a web run names (UI-WEB-268). A screen and a layout have no `<state>.png` baseline; their state stories have another, UI-WEB-283.

### UI-SCB-2 — The engine never writes a baseline, and `compare` refuses an `--out` inside the `design/baselines` folder of any entity
- **kind:** req
- **depends:** UI-SCB-1, UI-ENT-1, UI-WEB-268, UI-WEB-285

No command of the engine writes into a `design/baselines` folder. `compare` exits 2 with one message when `--out` is inside the `design/baselines` folder of any entity (UI-ENT-1), the entity being found as UI-SCB-1 says.
It writes to `--out` the proposed baselines as `<ID>/<state>.png`, the images of the stories it compared and a difference image for each mismatch, so the Designer commits a proposed baseline as `design/baselines/<state>.png` of the entity folder. A web run writes the proposed baseline of a combination as `<ID>/<token>.png` (UI-WEB-268), and nothing else of UI-SCB-2 changes. A web run writes the proposed baseline of a screen or layout state at a width as `<path>/<state>@<width>.png`, `<path>` being the entity path (UI-WEB-285).

### UI-SCB-3 — A file added, edited or deleted in the `design/` subfolder of a base element or a block selects that element, and one in a screen or a layout selects none
- **kind:** req
- **depends:** UI-SCB-1, UI-AFF-14, UI-AFF-27, UI-ENT-3, UI-STR-8

`select` of the engine, with `--target`, adds to the elements of the run every element whose entity has a file changed in its `design/` subfolder (UI-STR-8): its passport, stylesheet, samples or baselines, whatever the other changes, so a commit of baselines is itself verified. A path in the `design/` subfolder of a screen or a layout selects no element (UI-AFF-27).
The element of a changed path is the entity of UI-ENT-3 whose folder holds it; a path that lies in no entity folder selects nothing by this rule.

### UI-SCB-4 — A merge request that adds, changes or deletes a baseline merges only with the Architect's "look accepted" record, in addition to the CI-artifact route
- **kind:** req
- **depends:** UI-SCB-1, UI-DSG-21, UI-DSG-27, MCP-LOOK-1, MCP-LOOK-3, MCP-LOOK-4

Every file under a `design/baselines/` folder of an entity folder is a baseline, whatever its name (UI-SCB-1), and a new one counts like a changed one. The merge gate of a project with `stack/ui` refuses such a merge request until the Architect has recorded "look accepted" for its current head with `mr_look_accept`, after the owner looked at the board of the merge request (MCP-LOOK-4). The route of UI-DSG-21 (baselines come from the CI artifact) and the Reviewer's check of UI-DSG-27 stay as they are; this record is a further condition. No baseline is accepted automatically.

### UI-SCB-5 — The layer's index carries one on-demand row for the architect role that routes a look-changing merge request to the section on showing the owner the board
- **kind:** req
- **depends:** VEN-ROLE-17, UI-SCB-4, UI-SCB-6, UI-SCB-7, UI-BRD-90

`stack/ui/index.md` has a row for the role `architect`, `on-demand`, triggered by a merge request whose diff changes a baseline, or by a Task that changes the look of an element, a screen or a layout. It routes the Architect to a section of the layer's text that holds the rule of UI-SCB-6 and UI-SCB-7. The row and the section are installed with the layer and absent without it; no core file is edited for them. The row and the section name the tool `mr_look_accept` and the changes page of the board (UI-BRD-90), exactly as those facts name them.

### UI-SCB-6 — Before such a merge request merges, the Architect gives the owner the link to the board's changes page and asks for a verdict
- **kind:** req
- **depends:** UI-SCB-4, UI-BRD-90, UI-BRD-91, UI-BRD-92

The thing the owner is asked to judge is the changes page of the merge request's board (UI-BRD-90): the changed entities and every screen and layout that uses one of them, each as a before and an after frame (UI-BRD-91, UI-BRD-92). The Architect gives the link to that page and asks for a verdict.
The owner is never shown an element alone, a cropped region or PNG baseline files as the thing to approve, and a picture the Architect cut out or attached is not the page.

### UI-SCB-7 — The Architect records "look accepted" only after the owner's explicit ok for that merge request in the session, and again after any later baseline change
- **kind:** req
- **depends:** UI-SCB-4, UI-SCB-6, UI-DSG-21, MCP-LOOK-1, MCP-LOOK-5, MCP-LOOK-8

The Architect calls `mr_look_accept` for a merge request only after the owner has said ok for that merge request in the session. After a commit that changes a baseline again the record is stale (MCP-LOOK-5), and the Architect shows the page again and records again only after a new ok.
The record is never made on the Architect's own judgment, on a role's hand-off or on a green pipeline.
A dispatch prompt may tell the Designer to commit the baselines the CI artifact proposes (UI-DSG-21). That commit is not the acceptance and does not replace showing the board.
The gate proves only that a current record by the Architect exists and not that the owner looked (MCP-LOOK-8), so this rule is what the acceptance rests on.

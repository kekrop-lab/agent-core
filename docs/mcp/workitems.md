### MCP-WI-1 — Work items are created and read through GraphQL, with type IDs queried at runtime
- **kind:** req

Tasks cannot be created or moved over REST, so `work_item_create` uses GraphQL, and `work-items.cjs` queries `workItemTypes` at call time. Work-item type IDs are per-instance and never hardcoded.

### MCP-WI-2 — A work item's children come from the hierarchy widget, never from REST links
- **kind:** req

`work_item_children` and `work_item_get` read children through the GraphQL hierarchy widget; REST links are a different relation.

### MCP-WI-3 — Work-item state is compared in GraphQL's `OPEN`/`CLOSED` vocabulary, and the REST `opened`/`closed` filter is mapped to it
- **kind:** req

`item_close`, `item_reopen` and `work_item_list` compare a node's `state` against the GraphQL enum, never the REST words. `work_item_list` accepts `state` as `opened` or `closed`, maps it to the GraphQL value, and refuses any other value naming it. A test double standing in for a GraphQL response uses the GraphQL vocabulary, so it cannot agree with a bug instead of with GitLab.

### MCP-WI-4 — Labels are added or removed individually and never replaced as a full set
- **kind:** req

`label_add`, `label_remove`, `status_transition`, `item_block`/`item_unblock` and `handoff_signal` change a work item's labels additively or subtractively only.

### MCP-WI-5 — No tool deletes or renames a project label, because both rewrite label history
- **kind:** info

Deleting a label anonymizes its history and renaming rewrites it live. The rule is a consequence, not a call: no tool can apply it, so it is recorded here as durable knowledge.

### MCP-WI-6 — `work_item_create` requires a summary, its language and an English body, and checks the summary language against the project's
- **kind:** req

`summary`, `summaryLanguage` and `english` are required. `summaryLanguage` must match the project's `communication_language`; for a Russian project the summary must also contain a Cyrillic letter. For any other non-English language only the language code is compared, so the server cannot verify the summary is actually written in it. `work_item_update` runs the same checks when the description changes (rules in `tools/lib/work-item-checks.cjs`).

### MCP-WI-7 — `work_item_update` keeps `relates_to` links in step with `dependsOn` in the same call
- **kind:** req

A same-project link is created for every internal (bare-iid) entry missing one, which also heals an item whose earlier links were never created, and removed for every internal entry the new list drops. A stray or manual link, a link of another type, and a cross-project link are never touched. A partial add or remove failure is reported in `linkSync: {added, removed, failed}`, never silent and never failing the whole call.

### MCP-WI-8 — Assigning a parent that is still a dependency is refused before any write
- **kind:** req

`work_item_update` refuses a non-null `parent` when the proposed parent is still named in the effective `dependsOn` (the new list if given in the same call, otherwise the existing one) or linked by a `relates_to` link that would survive the call. The message names whether to drop the `dependsOn` entry or call `work_item_link_remove`. `work_item_create` refuses a Task given both `parent` and a `dependsOn` naming that same parent, before the item exists.

### MCP-WI-36 — `work_item_update` refuses a `parent` change that takes the last open Task out of an `issue::planned` Issue
- **kind:** req
- **depends:** MCP-STAT-19

The refusal applies to an open Task that is the last open child of an Issue at `issue::planned` when `parent` is set to another Issue or to null, and it happens before any write.
The message names that Issue, because the move would leave a planned Issue with no open Task (MCP-STAT-19).

### MCP-WI-37 — `work_item_create` with `park` creates a Task already parked at `status::awaiting-answer` with its question posted
- **kind:** req
- **depends:** MCPT-26

`park` is `{role, text}` and is refused on an Issue. `role` and `text` are validated before the item exists, so an unknown role or an empty text creates nothing.
The Task is created at its entry status, then moved to `status::awaiting-answer` parked from that entry status, and the question is posted in the comment shape of `park_ask` (MCPT-26) with the entry status as the stage.
A failure after the item exists is reported in the result, naming what was written and which call finishes the job; nothing is rolled back, as with `linkSync`.

### MCP-WI-9 — A GitLab-side refusal of a parent change reports what the call already wrote
- **kind:** req

When GitLab's hierarchy mutation refuses (cyclic hierarchy, closed item, other rule) after the title, description, label and milestone write and the link sync have landed, the refusal also carries `linkSync` (or `null` when no sync ran) and `primaryUpdateApplied`, alongside GitLab's own reason.

### MCP-WI-10 — `work_item_create` links its dependencies only after the item exists and never rolls a link failure back
- **kind:** req

It creates one same-project `relates_to` link per internal `dependsOn` entry after the item exists and reports `linkSync: {added, failed}`. A single link failing is one named failure alongside the siblings that landed, never a bare error. It shares `work-items.cjs` plumbing with `work_item_links` and `work_item_link_remove`.

### MCP-WI-11 — `work_item_links` lists an item's related links and reports their divergence from `dependsOn`
- **kind:** req

A read tool for every role (REST `GET .../issues/:iid/links`, never hierarchy children). It returns each link's target iid, target project (a cross-project link is visible as such), target title and state, `link_type` and `issue_link_id`, with the item's parsed `dependsOn` and a same-project divergence report: `linkedNotInDependsOn` and `dependsOnNotLinked`. A legacy item whose depends-on cannot be parsed reports `divergence.computable: false` with a `reason`, never an empty list.

### MCP-WI-12 — `work_item_link_remove` removes one `relates_to` link and never a dependency that is still declared
- **kind:** req

Architect-only; input `iid` and `targetIid` (plus optional `targetProjectId`), never a raw `issue_link_id`. It refuses a link whose type is not `relates_to`, a missing link (naming the item's current links), an ambiguous target, and a target still named in either end's `dependsOn` (this item's, or the target's for a same-project link), pointing at `work_item_update`'s `dependsOn`. There is no force flag.

### MCP-WI-13 — `item_close` on a Task refuses without a complete, valid execution report and sweeps `handoff::done`
- **kind:** req
- **depends:** MCP-WI-22, MCP-WI-32, MCP-WI-33

The Task arm removes `handoff::done` in the same request if present, and refuses to close when the Task has no `kekrop-task-report/1` report, the report is a draft, it fails the shipped schema, or it fails the finalized completeness profile, naming the missing step or field path. The Issue arm never carries that label and has no report gate; where the requirements layer is configured it has the requirement check of MCP-WI-22. Where `stack/ui` is selected, the Task arm also has the UI-elements checks of MCP-WI-32 and MCP-WI-33.

### MCP-WI-14 — Closing an item clears `blocked` on dependents only when everything they wait for is closed
- **kind:** req

Both arms find dependents by listing open items labelled `blocked` whose `depends-on` names the closed iid (not by a link walk). One is cleared only when every bare-iid dependency is now closed and it names no opaque reference; otherwise it is reported under `kept` and the hand-clear stays with `item_unblock`. The result carries `dependents: {cleared, kept, failed}` (or `{error}`), under `parent.dependents` when the close also closes the parent Issue; it never fails the close.

### MCP-WI-15 — `work_item_migrate_legacy` converts the legacy depends-on prose to `kekrop-depends-on/1` on open items only
- **kind:** info

It is a one-off tool with a dry-run and a real-run mode.

### MCP-WI-16 — `label_create` makes one non-structural user label and refuses structural names, collisions and unagreed labels
- **kind:** req

It refuses a structural-family name, a name collision, and a `module::*` name when the project declares `noModules`. Its description carries the rule that a label is created only after the user agreed to that specific label. No delete or rename tool exists. `labels_ensure` defines project-level labels and `label_events` reads a work item's label history.

### MCP-WI-17 — A Task's Facts field is written by `work_item_create` / `work_item_update` and returned parsed by `work_item_get`, for Tasks only
- **kind:** req
- **depends:** MCP-POL-10, MCP-WI-18

Both write tools accept an optional `facts` list of fact IDs (format: MCP-POL-10); `work_item_get` returns the parsed field as `facts`, `null` when absent and `[]` when explicitly empty. On `work_item_update` an omitted `facts` leaves the field as it is, and a given list (an empty one included) replaces it. An Issue never carries the field: a `facts` argument on an Issue is refused, naming the rule, and `work_item_get` on an Issue returns no `facts`. The field is accepted and returned whether or not the docs layer is active; the layer only decides what is required and validated (MCP-WI-18).

### MCP-WI-18 — Every write of the Facts field validates its IDs against the default branch's fact corpus when the docs layer is active
- **kind:** req

The layer is active when `.claude/docs-facts.json` exists at the project's default branch; the corpus is the lock file at that config's `lockPath`, read at the default branch, and a fact of either kind (`req` or `info`) is accepted. Every `work_item_create` or `work_item_update` that writes the field, at any status and after `status::ready` too, refuses an ID absent from the corpus, naming that ID. A write that leaves the field untouched is not validated. With the layer absent nothing is validated and no ID is looked up. A config or lock read that fails other than with a 404 fails closed, refusing the write naming the failed read, never reading it as "layer absent". The merge-gate use of the field is not defined here.

### MCP-WI-19 — `item_close` on an open Issue already at `issue::resolved` closes it with no label write
- **kind:** req
- **depends:** MCP-POL-3

The Issue arm's label step is a no-op for an open Issue that already carries `issue::resolved`: nothing is added, nothing removed, and the close proceeds instead of being refused as an illegal `issue::resolved` to `issue::resolved` move. An open Issue at `issue::backlog` or `issue::planned` closes as before, with `issue::resolved` added as part of the close.

### MCP-WI-20 — An Issue's requirement field is written by `work_item_create` / `work_item_update` and returned parsed by `work_item_get`, for Issues only
- **kind:** req
- **depends:** MCP-POL-11, MCP-WI-17, MCP-WI-21, MCP-WI-22

Both write tools accept an optional `requirements` list of requirement IDs (format: MCP-POL-11); `work_item_get` returns the parsed field as `requirements`, `null` when absent and `[]` when explicitly empty. On `work_item_update` an omitted `requirements` leaves the field as it is, and a given list (an empty one included) replaces it. A Task never carries the field: a `requirements` argument on a Task is refused, naming the rule, and `work_item_get` on a Task returns no `requirements`. The field is accepted and returned whether or not the requirements layer is configured; the layer only decides what is validated (MCP-WI-21) and what `item_close` requires (MCP-WI-22).

### MCP-WI-21 — Every write of the requirement field validates its IDs against the requirements known on the default branch when the requirements layer is configured
- **kind:** req
- **depends:** MCP-WI-20, MCP-WI-18

The layer is configured when `.claude/docs-facts.json` at the project's default branch has `requirements.path` or `requirements.linked`. The known requirements are the requirement facts of the package in this repository (`requirements.path`), or, for `requirements.linked`, the `requirementIds` of the committed lock copy; both are read at the default branch. A `work_item_create` or `work_item_update` that writes the field refuses an ID not among them, naming that ID. A write that leaves the field untouched is not validated. With the layer not configured nothing is validated and no ID is looked up. A config or lock read that fails other than with a 404 fails closed, refusing the write naming the failed read.

### MCP-WI-22 — `item_close` on an Issue checks the requirement field only where the requirements layer is configured
- **kind:** req
- **depends:** MCP-WI-20, MCP-WI-21, MCP-WI-23, MCP-WI-26, MCP-WI-28, MCP-WI-38

The check of MCP-WI-23 to MCP-WI-26 and of MCP-WI-28 runs only when `.claude/docs-facts.json` at the default branch has `requirements.path` or `requirements.linked`. A project without the layer closes an Issue exactly as before, whether or not the Issue carries the field. With the layer, an Issue whose field is `[]` closes with no further check of its listed requirements, only the guard of MCP-WI-38 applying, and a field listing only requirements that pass every check that applies closes as before. A config read that fails other than with a 404 fails closed, refusing the close naming the failed read.

### MCP-WI-23 — With the layer, `item_close` refuses an Issue whose requirement field is absent
- **kind:** req
- **depends:** MCP-WI-22, MCP-WI-38

The refusal names the Issue and the fix: set the field with `work_item_update`, listing the requirement IDs the Issue delivers, or an explicit `[]` when it delivers none. An explicit `[]` on an Issue that has a `kind::requirements` child Task closes only under the guard of MCP-WI-38. An Issue opened before the layer was configured gets the field the same way; no migration is needed.

### MCP-WI-24 — With the layer, `item_close` refuses a listed ID that is not a requirement known to the repository
- **kind:** req
- **depends:** MCP-WI-22, MCP-WI-21

The known requirements are those of MCP-WI-21, read at the default branch. The refusal names the ID and the fix: correct the list with `work_item_update`.

### MCP-WI-25 — Where the repository can read `implemented-by`, `item_close` refuses a listed requirement that does not name this repository
- **kind:** req
- **depends:** MCP-WI-22, REQ-XR-11

This applies in the package repository, whose requirement facts carry `implemented-by`. When the listed requirement's `implemented-by` does not contain this repository's own name, the refusal names the ID and the fix: correct the list with `work_item_update`, since the requirement is not this repository's to deliver. In a linked implementer the item is unreadable and this check is not made.

### MCP-WI-26 — With the layer, `item_close` refuses a listed requirement that no `implements` line of this repository names on the default branch
- **kind:** req
- **depends:** MCP-WI-22, REQ-CHK-6, REQ-XR-14

The `implements` lines are read from the repository's fact files as they are on the default branch on the server, never from the local working copy. In a linked implementer they are its own fact files, as in REQ-XR-14. The refusal names the ID and the two fixes: implement the requirement (an `implements` line merged to the default branch), or correct the list with `work_item_update`. This check is of presence only; whether the pins of a named requirement are current is checked separately.

### MCP-WI-28 — With `requirements.path` set, `item_close` refuses a listed requirement whose `implements` pin on the default branch is stale
- **kind:** req
- **depends:** MCP-WI-26, MCP-WI-22, REQ-CHK-12, REQ-CHK-21, REQ-XR-5

The check applies where `requirements.path` is set, the package and the implementation fact files being in one repository. A listed requirement is refused while any implementation fact file carries an `implements` pin of it whose locked stamp differs from the requirement's current stamp; the pins and the stamp are both read from the default branch on the server, never from the local working copy. The refusal names the ID, each file with a stale pin, and the two fixes: review the file against the changed requirement and `accept` a fact of it, merged to the default branch, or correct the list with `work_item_update`. A server read that fails refuses the close. A requirement named by an `implements` line whose pins are all current passes. With `requirements.linked` the check is not made: there a stale pin fails `check` (REQ-XR-5) and the default branch cannot hold one.

### MCP-WI-27 — A refusal of the requirement check is never worked around by the tool
- **kind:** req
- **depends:** MCP-WI-22, MCP-WI-38, MCP-WI-39

`item_close` has no flag that skips the check; the `requirementsRejectedNoteId` of MCP-WI-39 lifts only the guard of MCP-WI-38 and no other check. A refusal changes nothing: no label is written, the Issue stays open and no dependent is cleared. A fact file that cannot be read at the default branch (other than as an absent file) fails closed, refusing the close naming the failed read.

### MCP-WI-38 — With the layer, an Issue close is refused while the Issue has a `kind::requirements` child and an empty requirement field, unless the owner's rejection comment is named
- **kind:** req
- **depends:** MCP-WI-22, MCP-WI-23, REP-CLOSE-13, REP-CLOSE-15, MCP-WI-39

The guard applies where the requirements layer is configured (the condition of MCP-WI-22) to a direct Issue close and to the close of a parent Issue through a Task's `parentOutcome` `"close"` (REP-CLOSE-13), which runs it before any write. It does not apply to a parent closed through `parentOutcome` `{"supersededBy"}` (REP-CLOSE-15), which hands its requirements to one or more other Issues instead of claiming delivery. It holds while the Issue has at least one `kind::requirements` child Task, open or closed, and its requirement field is `[]`; an absent field is refused by MCP-WI-23, and a non-empty field is not guarded.
Without the layer the guard does not exist and an Issue closes exactly as before.
The refusal and the way past it are in MCP-WI-39.

### MCP-WI-39 — The guard's refusal names the field, the children and both ways forward, and `requirementsRejectedNoteId` passes it only for a comment on that Issue
- **kind:** req
- **depends:** MCP-WI-38, MCP-WI-27, REQ-LIFE-5

`item_close` takes the optional `requirementsRejectedNoteId`, the id of a comment on the Issue being closed. The close passes the guard of MCP-WI-38 when that comment exists on that Issue, and the result reports the note id used. A note id that names no comment on that Issue is refused.
The refusal names the empty requirement field, the `kind::requirements` children and both ways forward: list the requirement IDs with `work_item_update`, or pass `requirementsRejectedNoteId` naming the comment that records the owner's rejection (REQ-LIFE-5). It writes nothing.
The id lifts only that guard and opens no other skip (MCP-WI-27).

### MCP-WI-29 — A Task's UI-elements field is a fenced `kekrop-ui-elements/1` block written by `work_item_create` / `work_item_update` and returned parsed by `work_item_get`, for Tasks only
- **kind:** req
- **depends:** MCP-POL-10, MCP-WI-17, MCP-WI-30, MCP-WI-32, MCP-WI-33

A catch-up Task names the palette elements it brings up to date in this field. Its storage follows MCP-POL-10: a fenced block whose info string is `kekrop-ui-elements/1` and whose body is one line of compact JSON array of element IDs, each a non-empty string, placed after the Facts block when both are present. Absent and explicitly empty (`[]`) are told apart, and the parser never drops or reorders an ID. Both write tools accept an optional `uiElements` list; `work_item_get` returns it as `uiElements`, `null` when absent and `[]` when explicitly empty. On `work_item_update` an omitted `uiElements` leaves the field as it is, and a given list (an empty one included) replaces it. An Issue never carries the field: a `uiElements` argument on an Issue is refused, naming the rule. The field is accepted and returned whether or not `stack/ui` is selected; the layer only decides what is validated (MCP-WI-30) and what `item_close` checks (MCP-WI-32, MCP-WI-33).

### MCP-WI-30 — Every write of the UI-elements field validates its IDs against the default branch's palette when `stack/ui` is selected
- **kind:** req
- **depends:** MCP-WI-29, MCP-WI-31, UI-ENT-1, UI-ENT-3, UI-PAL-1

A `work_item_create` or `work_item_update` that writes the field refuses an ID that names no palette element, naming that ID. An element exists when the default branch's tree holds the passport (UI-PAL-1) of a base element or a block whose `id` is that ID, the passports being found in the tree as the entity discovery finds them (UI-ENT-1, UI-ENT-3). The check runs at any status. A write that leaves the field untouched is not validated. With `stack/ui` not selected nothing is validated and nothing is looked up. A config or file read that fails other than with a 404 fails closed, refusing the write naming the failed read.

### MCP-WI-31 — `stack/ui` is selected when the default branch's `# layers:` line names it, and the debt lines are read from the default branch on the server
- **kind:** req
- **depends:** MCP-WI-29, MCP-WI-35, VEN-ROLE-14, UI-LNK-1, UI-LNK-27, UI-ENT-1, UI-STR-17

The layer is selected when the `# layers:` line of `.claude/instructions.yml` at the project's default branch lists `stack/ui` (the selection rule of VEN-ROLE-14); a missing file means not selected. The debt lines are the `DEBT` lines (UI-LNK-27) that the linkage check yields for the default branch as it is on the server, never for the local working copy, with the entities found as the discovery finds them (UI-ENT-1) and the component directories and the other keys taken from `.claude/ui-linkage.json` as the check itself reads them (UI-LNK-1). The server re-derives the lines over the GitLab API, and where its reading differs from the check's is stated in MCP-WI-35. Only the `DEBT` lines matter here: any other finding of the check is no reason to refuse a close. A read of the config, the palette or the component sources that fails other than with a 404 fails closed.

### MCP-WI-32 — With `stack/ui`, `item_close` on a `kind::design` Task refuses while a debt element has no open Task naming it
- **kind:** req
- **depends:** MCP-WI-31, MCP-WI-29, MCP-WI-13, MCP-WI-33, MCP-WI-34

A debt element is an element ID in a `DEBT` line of MCP-WI-31. The close is refused while any debt element is named in the UI-elements field of no OPEN Task, the Task being closed not counted. The refusal lists each such element with every component that declares it in a `DEBT` line, and says how to fix it: create a catch-up Task whose `uiElements` names the element (MCP-WI-29), then close again. The guarantee is that a design change raising the version of an implemented element cannot be closed with the code left behind. This check is made in addition to the report gate of MCP-WI-13; a Task of another kind is not subject to it. `item_close` has no flag that skips this check, MCP-WI-33 or the unreadable-block check of MCP-WI-34. A refusal of any of them changes nothing: no label is written, the Task stays open and no dependent is cleared.

### MCP-WI-33 — With `stack/ui`, `item_close` on a Task that names elements refuses while any of them is still a debt element
- **kind:** req
- **depends:** MCP-WI-31, MCP-WI-32, MCP-WI-29, MCP-WI-13

A Task whose UI-elements field is a non-empty list is refused the close while any listed element is a debt element of MCP-WI-31. The refusal lists those elements with the components declaring them in a `DEBT` line, and says how to fix it: merge the component change that declares the current version to the default branch, or correct the list with `work_item_update`. A listed element that is not a debt element, or that is no longer in the palette, does not block. A Task whose field is absent or `[]` is not subject to this check, whatever its kind. It is made in addition to the report gate of MCP-WI-13, and for a `kind::design` Task also to MCP-WI-32.

### MCP-WI-34 — Without `stack/ui` the UI-elements checks do not exist; with it an unreadable stored block refuses the close
- **kind:** req
- **depends:** MCP-WI-29, MCP-WI-30, MCP-WI-31, MCP-WI-32, MCP-WI-33

A project whose default branch does not select `stack/ui` (MCP-WI-31) closes every Task and Issue exactly as before, whether or not a Task carries the field, and reads no palette or component file for it; the stored block is not examined at close. With `stack/ui` selected, a Task whose description carries a `kekrop-ui-elements/1` block that the parser of MCP-WI-29 refuses is refused the close, whatever its kind and before the checks of MCP-WI-32 and MCP-WI-33, so a bad block never reads as "names nothing". The refusal reads: `Task #<iid> cannot be closed: stack/ui is selected and the Task's UI-elements field is unreadable (<the parse refusal>); set it with work_item_update (uiElements: the palette element IDs the Task brings up to date, or [])`. The same block on another OPEN Task is no refusal there: when MCP-WI-32 looks for the Tasks that name a debt element, an unreadable block names nothing.

### MCP-WI-35 — The server's reading of the debt lines equals the linkage check's except at four points
- **kind:** req
- **depends:** MCP-WI-31, UI-LNK-1, UI-LNK-27, UI-PAL-16, UI-PAL-25, UI-PAL-35

The server re-derives the `DEBT` lines (MCP-WI-31) over the GitLab API and does not run `ui-linkage.cjs check`; for everything else its reading equals the check's. It differs at four points. It cannot see whether a symlink pointer leaves the repository, so it skips a symlink (mode 120000). It fails closed on a `.claude/ui-linkage.json` that is unparsable or invalid, where the check exits 2 with a usage error. It skips the tsconfig and the import graph, because neither affects a `DEBT` line.
It does not resolve `extends`: it rejects a `base` that is no state name, and judges the name against the declared states only for a spec without `extends` (UI-PAL-16). It judges `dropStates` only as far as the own spec tells (UI-PAL-25), which names the three cases that only the check judges, and `noVisual` likewise (UI-PAL-35). A spec with `extends` whose valid-looking `base` names no state of the resolved element is malformed for the check, while the server reads the element and its `DEBT` line.

### MCP-WI-41 — A default branch that holds a directory of the old UI layout fails closed, naming the directory and the migration section
- **kind:** req
- **depends:** MCP-WI-30, MCP-WI-31, UI-STR-17, UI-ENT-6

With `stack/ui` selected (MCP-WI-31), a default branch whose tree holds a directory of the old layout that UI-ENT-6 lists is never read as a palette with no element: the write of the UI-elements field (MCP-WI-30) and the close of a Task (MCP-WI-31) are refused, and the refusal names every directory found and the section "Migrating from the old layout" of `stack/ui/README.md` (UI-STR-17).
With `stack/ui` not selected nothing is looked up, so nothing is refused.

### MCP-WI-40 — A derived element's pinned-base debt is a debt line of the server's reading, in the check's own form
- **kind:** req
- **depends:** MCP-WI-31, MCP-WI-32, MCP-WI-35, UI-LNK-31

An element whose `extends` pins a base version older than the base's current version yields `DEBT <spec path>: <ID> extends <BASE>@<pin>, current version is <current>`, the line `ui-linkage.cjs check` prints for it (UI-LNK-31). Its element ID is a debt element of MCP-WI-31, and the spec path stands where a component path stands in the refusals of MCP-WI-32.

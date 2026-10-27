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

The Task arm removes `handoff::done` in the same request if present, and refuses to close when the Task has no `kekrop-task-report/1` report, the report is a draft, it fails the shipped schema, or it fails the finalized completeness profile, naming the missing step or field path. The Issue arm never carries that label and is not gated.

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

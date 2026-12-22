### VEN-KIND-1 — A stack layer declares extra `kind::` values in the `kinds` key of its manifest
- **kind:** req
- **depends:** VEN-ROLE-1, VEN-ROLE-2

The manifest `stack/<name>/layer.json` (VEN-ROLE-1) carries an optional `kinds` key: an array of kind entries. An absent `kinds` key, or an empty array, means the layer declares no kind; a layer may declare kinds and ship no roles, or the reverse.
A `kinds` value that is not an array of objects is refused at bootstrap. The core kinds `chore`, `feature`, `bug` and `change` are never declared in a manifest; they come from the core declaration alone, and a manifest that declares one is refused.

### VEN-KIND-2 — A kind entry names the kind, the core kind it follows and its route
- **kind:** req
- **depends:** VEN-KIND-1, VEN-ROLE-4

An entry has the required fields `name`, `follows` and `route`, and the optional field `description`. `name` matches `[a-z][a-z0-9-]*` and is the text after `kind::` in the label. `follows` is a string equal to one of the four core kinds. `route` is a non-empty array of role names. `description`, when present, is a non-empty string and is the description of the provisioned label.
An entry key other than these four is neither an error nor interpreted; the manifest is read, never rewritten (VEN-ROLE-4).

### VEN-KIND-3 — The route of a kind is the ordered list of roles a Task of that kind goes through
- **kind:** req
- **depends:** VEN-KIND-2

Each element of `route` is one stage and names a role that exists in the project: a core role or a role declared by a selected layer (the same layer included). The first element is the role that starts the Task; the Task passes the elements in order, and an element may repeat.
The route is read by the Architect when dispatching and by the roles; no tool enforces the order of stages. The route lists every stage of the Task, a doc-first stage included: nothing is inserted into it for the `stack/docs` layer.

### VEN-KIND-4 — A layer kind follows exactly one core kind, and that kind selects its doc-first behaviour
- **kind:** req
- **depends:** VEN-KIND-2

The `follows` field is mandatory and names one core kind; a layer kind has no way to declare that it follows none. Where the `stack/docs` layer treats a Task by its kind, a Task of a layer kind is treated as a Task of the kind it follows: the same merge-gate legs, the same Facts-field admission into `status::ready` and the same early doc-first warnings at handoff. The one exception is the leg `chore-no-behaviour-change`: it applies only when the Task's own label is `kind::chore`, so a layer kind that follows `chore` is not asked for `review::no-behaviour-change`.
The label stays `kind::<name>`; the followed kind is the effective kind only for these doc-first decisions. A layer kind that produces no fact follows `chore`; one that adds facts follows `feature`.

### VEN-KIND-5 — The followed kind has effect only while the `stack/docs` layer is on, and the route is independent of it
- **kind:** req
- **depends:** VEN-KIND-4, VEN-KIND-3

When the project has no `.claude/docs-facts.json`, every doc-first leg is not-applicable and `follows` has no effect; it is still required and still validated. When both the layer declaring the kind and the `stack/docs` layer are selected, the doc-first legs of the followed kind apply on top of the route, and the route is what carries the stage order (for a kind that follows `feature`, the route lists the Tech-Writer before the implementing role).
Bootstrap does not check that a route agrees with the followed kind's doc-first stage order.

### VEN-KIND-6 — An invalid `kinds` block, entry or field is refused before anything is written
- **kind:** req
- **depends:** VEN-ROLE-5, VEN-KIND-2, VEN-KIND-3

For every selected layer, `bootstrap.sh` checks in the preflight of VEN-ROLE-5 that `kinds` is an array of objects, that each entry has the required fields with a valid `name` (VEN-KIND-2), that `follows` is a core kind, that `route` is a non-empty array of strings, and that every route element is a role of the project (VEN-KIND-3), judged against the core roles plus the roles of all selected layers.
A violation stops the run with a message that names the layer, the entry and the offending field, and leaves the target untouched.

### VEN-KIND-7 — A kind name that is already taken is refused before anything is written
- **kind:** req
- **depends:** VEN-KIND-6

The `name` of an entry must differ from every core kind, from the name of every other entry of the same layer and from every kind name of every other selected layer. A collision stops the run in the same preflight as VEN-KIND-6, naming the kind and both owners (core, or the layer and its manifest), and leaves the target untouched.
Two layers that declare the same kind cannot both be selected; a layer set without a collision is unaffected by the others.

### VEN-KIND-8 — The accepted kind set is the core kinds plus the kinds of the selected layers, read from one place
- **kind:** req
- **depends:** VEN-KIND-1, VEN-ROLE-14

The accepted set is the four core kinds plus every kind declared by a selected layer, enumerated in a consumer from the `# layers:` line of `.claude/instructions.yml` and the vendored `.claude/stack/<layer>/layer.json` files (the selection rule of VEN-ROLE-14). A manifest of a layer that is not selected is never read.
The core kinds are declared once. Every reader takes the accepted set from that declaration and the selected layers, and no reader, provisioning script, check, message or parameter description keeps a list of kind names of its own.

### VEN-KIND-9 — A kind outside the accepted set is refused or reported by each reader, with a message naming where kinds are declared
- **kind:** req
- **depends:** VEN-KIND-8, VEN-KIND-5, MCP-POL-4

A `kind::` value outside the accepted set is handled per reader:
- `work_item_create`, `work_item_update`, `sibling_issue_create` and the exactly-one-kind rule on a full label set refuse it;
- `status_transition` refuses the move into `status::ready` only; a move to any other status is not judged by kind;
- the handoff does not refuse: the early doc-first check returns one `kind-declared` warning entry carrying the same text, and the handoff proceeds;
- the doc-first kind legs of `mr_merge` and `mr_merge_checks` refuse it, and run only while `.claude/docs-facts.json` exists at the MR head (VEN-KIND-5); without the docs layer the merge tools do not read the kind.
The message text of each refusal and of the warning is a separate rule.

### VEN-KIND-13 — The text about an undeclared kind lists the accepted set and names where kinds are declared
- **kind:** req
- **depends:** VEN-KIND-9, VEN-KIND-8

Every refusal and warning of VEN-KIND-9 lists the accepted set and says that a kind is declared in the core declaration (`chore`, `feature`, `bug`, `change`) or in the `kinds` key of a selected layer's `stack/<layer>/layer.json`; no such message carries a hand-written kind list, so a layer kind appears in it exactly while its layer is selected.
A Task that carries `kind::<name>` of a layer that is not selected is handled as any undeclared kind; the check fails closed and never guesses a followed kind.

### VEN-KIND-10 — Item creation and update accept a layer kind only while its layer is selected
- **kind:** req
- **depends:** VEN-KIND-9

`work_item_create` and `work_item_update` accept `kind: "<name>"` of a selected layer and set `kind::<name>` like a core kind; with the layer not selected the same call is refused (VEN-KIND-9) and nothing is written. The parameter description of `kind` lists the accepted set, generated from it.
`sibling_issue_create` accepts a core kind or a kind of the calling project's selected layers and additionally requires the target project to carry the `kind::<name>` label already; a missing label is refused naming the target and the label, and the tool never creates a label in the target.

### VEN-KIND-11 — Label provisioning creates a `kind::` label for every accepted kind
- **kind:** req
- **depends:** VEN-KIND-8, VEN-KIND-2, MCP-POL-9

`labels_ensure` and the provisioning script create `kind::<name>` for each kind of the accepted set that is absent, giving a layer kind its `description` (VEN-KIND-2); a run with nothing absent changes nothing. A kind label whose layer is not selected is neither created nor deleted.

### VEN-KIND-12 — A project whose selected layers declare no kind behaves as without layer kinds
- **kind:** req
- **depends:** VEN-KIND-8

For a layer set none of whose layers declares a kind, the accepted set is exactly the four core kinds, the provisioned labels, the tool parameter descriptions and the doc-first behaviour are those of a project without layer-kind handling, and bootstrap output and hashes are unchanged.

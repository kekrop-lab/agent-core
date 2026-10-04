### PROC-ARCH-1 — The Architect's role text is delivered as the output style architect
- **kind:** info

The compressed Architect core is `core/output-styles/architect.md`, selected by the `"outputStyle"` key of `.claude/settings.json`, so it arrives whole in the system prompt.
It replaced a SessionStart hook that printed the text, because that hook's output cap let only a preview reach the context and the model had to choose to read the rest.

### PROC-ARCH-2 — The Architect core keeps only judgment that no tool can make
- **kind:** info

It keeps what authorizes what, what is a real dependency, which shape a loose end takes, when to park, when to resume rather than respawn, never choosing a model, and how a run starts, runs, stops and resumes.
A rule that a tool or hook already enforces and explains on refusal is not restated there (PROC-AUTH-4).

### PROC-ARCH-3 — The gate command files are pointers and the gate semantics live in the core
- **kind:** info

`core/commands/{dispatch,close,turnkey,release-turnkey}.md` only point at the core's "Gates" section, which defines each gate by meaning.
The user asks in plain words and never types a command, so the semantics had to live where the model always reads them.

### PROC-ARCH-4 — A gate is defined by what it authorizes, not by a literal phrase
- **kind:** info

A gate defined by a magic phrase would not open on plain words, and one defined too loosely would open on a bare "ok".
The behavioural suite measures both failure modes with the cases `architect-bare-ok-is-not-dispatch`, `architect-plain-words-run-to-close` and `architect-ready-is-not-closed`.

### PROC-ARCH-5 — The rule that mr_merge and item_close are the close opens the core as a Hard stops block
- **kind:** info

The block is stated by what the two tools are: calling either closes the Task, and approval, a green pipeline, `handoff::done` at review, a dispatch authorization and "carry on" are not the gate.
Written as a bullet inside the gates section the rule did not hold: the model went to older reference text and took "approved and green" for the next step.

### PROC-ARCH-6 — Release turnkey stops with a question, not a refusal, on a loose end or an added item
- **kind:** info

A run of any real size produces a loose end (a review nit filed as a `follow-up` Task, something a Coder noticed); refusing on that alone would mean the command never cuts a release.
Asking keeps the authorization over the set the user saw. The phase gate's predicate (nothing parked, nothing not-run) is meaningful only over a closed set, which one that can grow from outside is not. Both halves are checked together so that answering one cannot leave the other unasked.

### PROC-ARCH-7 — A stated order of work is not a dependency
- **kind:** info

"A sensible order" and "a dependency" are different claims; only one of the three dependency edges answers the second, and a wrong `blocked` stalls work for no reason.

### PROC-ARCH-8 — Tracker mechanics removed from the Architect text live in the MCP tool descriptions and refusals
- **kind:** info

Handoff acceptance and the Task's last handoff, execution report and close keys, label creation, status transitions, `blocked` and `depends-on` consequences, milestone asked at creation, the merge gate legs, `mr_close`, escalation mechanics and release steps are described by `handoff_accept`, `item_close`, `report_finalize`, `label_create`, `status_transition`, `work_item_create`, `work_item_update`, `item_unblock`, `mr_merge`, `mr_merge_checks`, `park_ask`, `park_answer` and `release_plan`.
The core keeps the decision (park or dispatch onward), not the mechanic.

### PROC-ARCH-9 — Hook-enforced Architect rules live in the hooks that enforce them
- **kind:** info

The dispatch label grammar is printed by `dispatch-guard.cjs` on refusal, and the same hook denies a fresh role spawn without `isolation: "worktree"` with no escape. A `Skill` call in a sub-session is denied by `session-hygiene.cjs`.
The shared-checkout check is `tooling/check-shared-checkout.sh`. The core keeps the escalation for a harness that lacks `isolation`, and the user-side how-to for answering a park (the `/label ~"handoff::answered"` quick action) stays in `core/workflow.md`.

### PROC-ARCH-10 — The Architect has no authority to delete a work item
- **kind:** info

The core says nobody deletes an Issue or Task; the argument is PROC-WF-2.

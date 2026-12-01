---
model: opus
description: Human gate — authorize the Architect to execute the agreed plan for a Task, a set of Tasks, an Issue's open child Tasks, several Issues, or any mix of Task/Issue iids, through to close, without further per-gate confirmation. Combines /dispatch and /close into one decision.
argument-hint: [iid | iid iid ... — any mix of task and issue iids, required]
---
<!-- VENDORED from agent-core@v2.41.0 — do not edit here; open a task in agent-core -->

# /turnkey

This opens the **turnkey** gate (dispatch and close in one unpaused run) for the work named here: $ARGUMENTS (required: Task and Issue iids, any mix).

What the gate authorizes and what does not open it, the argument forms and their HALT conditions, and the run it starts are defined once, in the Architect core delivered at session start: sections "Gates", "Starting a run", "Dispatching" and "The round loop". The merge gate is not waived. This file adds nothing of its own.

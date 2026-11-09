---
model: opus
description: Human gate — authorize the Architect to dispatch the plan already agreed in this session into execution sub-sessions, for a Task, a set of Tasks, an Issue's open child Tasks, several Issues, or any mix of Task/Issue iids. Nothing is dispatched, and no work starts, until this gate is opened.
argument-hint: [iid | iid iid ... — any mix of task and issue iids, optional]
---
<!-- VENDORED from agent-core@v2.23.0 — do not edit here; open a task in agent-core -->

# /dispatch

This opens the **dispatch** gate for the work named here: $ARGUMENTS (empty: the plan agreed in this session, as a whole).

What the gate authorizes and what does not open it, the argument forms and their HALT conditions, and the run it starts are defined once, in the Architect core delivered at session start: sections "Gates", "Starting a run" and "Dispatching". This file adds nothing of its own.

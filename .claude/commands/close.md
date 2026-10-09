---
model: opus
description: Human gate — authorize the final close of a Task (merge the MR, finalize the execution report, close the item). The Architect never self-closes; it reports "ready" and waits for this gate.
argument-hint: [task iid, optional]
---
<!-- VENDORED from agent-core@v2.13.0 — do not edit here; open a task in agent-core -->

# /close

This opens the **close** gate for the Task named here: $ARGUMENTS (empty: the Task most recently reported ready in this session; ask if that is ambiguous).

What the gate authorizes and what does not open it are defined once, in the Architect core delivered at session start: section "Gates". The merge gate is not waived. This file adds nothing of its own.

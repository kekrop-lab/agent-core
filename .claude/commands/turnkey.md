---
model: opus
description: Human gate — authorize the Architect to execute the agreed plan for a Task through to close, without further per-gate confirmation. Combines /dispatch and /close into one decision.
argument-hint: [task iid, required]
---
<!-- VENDORED from agent-core@v1.11.1 — do not edit here; open a task in agent-core -->

# /turnkey

**This command IS the authorization.** It is one of the three human gates of the orchestrated-dispatch
contract (`.claude/workflow.md` §11, `architect/SKILL.md` §6). It is a combined gate: one invocation
authorizes **both** `/dispatch` and `/close` for the Task named in `$ARGUMENTS`, with no pause between
them.

Invoking it means, exactly: **"the plan we have just agreed for this Task is approved — execute it
through to close."** It authorizes nothing else: not new work, not scope invention, and certainly not
planning (that must happen *before* this gate is opened).

## What counts as this authorization

The gate is defined by the semantics above, not by a magic phrase. It is open when **either**:

* the user invokes `/turnkey <iid>`; **or**
* the user states the same thing in their own words, in any language, unambiguously — an explicit
  "go ahead and run it to completion" or "execute and close this" of any phrasing.

It is **NOT** open on: a bare "ok"/"yes" answering some other question, a reaction to a design
argument, a request to *plan*, or the user merely not objecting. When the intent is not unambiguous,
treat the gate as closed and ask — `manifesto.md` §3 (zero hallucination) governs here.

## Preconditions (verify before dispatching anything)

1. **A plan exists and the user has seen it** — concrete Tasks, their route, and the role per stage.
   No plan on screen means there is nothing this command could have approved. If no agreed plan exists
   for the Task, **STOP and report that planning comes first** — planning never happens inside the
   turnkey turn.
2. **The role is Architect.** Dispatch is the Architect's act. If this session carries another role's
   `[Claude Log | <Role>]` banner, refuse per `manifesto.md` §8 and do not dispatch.
3. **The Task exists in the tracker** with its branch and `status::*` set. Creating it was its own
   gated step (`.claude/workflow.md` §7).
4. **`$ARGUMENTS`** must name the Task by iid (required) — e.g. `/turnkey 42`.

## What the Architect does once the gate is open

The authorization combines the `/dispatch` and `/close` gates: execute the plan as dispatched sub-sessions,
then close the Task without stopping for a `/close` confirmation. Follow `.claude/workflow.md` §11 and
the respective steps in `architect/SKILL.md` §6 and the close procedure (`.claude/task-close.md`):

* Dispatch execution roles as usual via the `Agent` tool to `subagent_type` roles, one per sub-session,
  blocking by default: spawn, wait for the final message, then drive status transitions. The agent-def
  pins model, tools and the auth boilerplate — a self-decided `model` override is prohibited; a
  suspected need for a different model is an escalation (`.claude/workflow.md` §11).
* On a sub-session escalation (the role hits an ambiguity): **park at `status::awaiting-answer`** and
  **surface the question** — do not re-dispatch around it, and do not proceed to close. A later
  `/turnkey <iid>` re-invocation is a fresh authorization for the remainder.
* Once the Task's MR satisfies the merge gate of `.claude/workflow.md` §6 (the same legs `.claude/commands/close.md`
  precondition 2 lists — this gate authorizes the close, it does not waive the gate): **merge it
  immediately** — this gate removes the human pause between dispatch and close.
* Finalize the execution report and close the Task — read `.claude/commands/close.md` "What the Architect does
  once the gate is open" and follow its steps: mined fields, blocked-label sweep, task close and
  close report. The gate removes the human pause, not the procedure.

**The rework cap and all §11 invariants are unchanged** — if a slice needs rework, the same 3-round cap
and escalation rule apply; exceeding it parks at `status::awaiting-answer`.

**The close procedure is unchanged** — `/turnkey` removes the human pause, not the procedure. The merge
gate, the execution report, the blocked-label sweep and the task close all follow the full,
non-abbreviated path.

**The gate does not stay open.** It authorizes this one combined round. The next Task needs its own.

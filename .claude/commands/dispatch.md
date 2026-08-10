---
model: opus
description: Human gate — authorize the Architect to dispatch the plan already agreed in this session into execution sub-sessions. Nothing is dispatched, and no work starts, until this gate is opened.
argument-hint: [task iid or stage, optional]
---
<!-- VENDORED from agent-core@v1.11.3 — do not edit here; open a task in agent-core -->

# /dispatch

**This command IS the authorization.** It is one of the three human gates of the orchestrated-dispatch
contract (`.claude/workflow.md` §11, `architect/SKILL.md` §6). Until it is invoked, the Architect
stays in "Analysis and Plan" mode (`manifesto.md` §1): it proposes, it does not start.

Invoking it means, exactly: **"the plan we have just agreed in this session is approved — dispatch
it."** It authorizes nothing else. In particular it does **not** authorize closing a Task (that is
`/close`), inventing scope that was never discussed, or dispatching a plan the user has not seen.

## What counts as this authorization

The gate is defined by the semantics above, not by a magic phrase. It is open when **either**:

* the user invokes `/dispatch`; **or**
* the user states the same thing in their own words, in any language, unambiguously — an explicit
  "go ahead and run the plan we agreed" of any phrasing.

It is **NOT** open on: a bare "ok"/"yes" answering some other question, a reaction to a design
argument, a request to *plan* or to *estimate*, or the user merely not objecting. When the intent is
not unambiguous, treat the gate as closed and ask — `manifesto.md` §3 (zero hallucination) governs
here, and the cost of asking once is far below the cost of an unwanted dispatch.

## Preconditions (verify before dispatching anything)

1. **A plan exists and the user has seen it** — concrete Tasks, their route, and the role per stage.
   No plan on screen means there is nothing this command could have approved.
2. **The role is Architect.** Dispatch is the Architect's act. If this session carries another role's
   `[Claude Log | <Role>]` banner, refuse per `manifesto.md` §8 and do not dispatch.
3. **The Tasks exist in the tracker** with their branch and `status::*` set. Creating them was its own
   gated step (`.claude/workflow.md` §7) — this command does not retroactively authorize creating
   work items.
4. **`$ARGUMENTS`**, if given, narrows the dispatch to the named Task/stage. If empty, dispatch the
   agreed plan as a whole, in its agreed order.

## What the Architect does once the gate is open

Follow `architect/SKILL.md` §6 and `.claude/workflow.md` §11 — this file adds no mechanics of its own:

* one role per **fresh, non-inheriting** sub-session via the `Agent` tool, `subagent_type` set to the
  role; the agent-def pins model, tools and the auth boilerplate;
* blocking by default: spawn, wait for the final message, then drive the next `status::*` transition
  (remove `handoff::done` and advance the status as one coupled action);
* record the dispatch in the Task's live execution report (`.claude/task-close.md`);
* on a sub-session escalation: park at the project's awaiting-answer status and surface the question —
  do not re-dispatch around it;
* the rework cap (`.claude/workflow.md` §11) still applies; this gate does not raise it.

**The gate does not stay open.** It authorizes this dispatch round. A later round that goes beyond the
agreed plan needs the plan agreed again, and the gate opened again.

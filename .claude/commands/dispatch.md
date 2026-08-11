---
model: opus
description: Human gate — authorize the Architect to dispatch the plan already agreed in this session into execution sub-sessions, for a Task, a set of Tasks, or an Issue's open child Tasks. Nothing is dispatched, and no work starts, until this gate is opened.
argument-hint: [task iid | task iid task iid ... | issue iid, optional]
---
<!-- VENDORED from agent-core@v1.15.1 — do not edit here; open a task in agent-core -->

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

## Argument forms

`$ARGUMENTS`, when given, names the work this gate dispatches, in one of three forms — the scheduling
semantics for all three (the frontier, the round loop, admissibility, parallelism) are
`.claude/workflow.md` §11's; this file references them, it does not restate them:

* a single Task iid — e.g. `/dispatch 42`. Today's behaviour, unchanged.
* several Task iids — e.g. `/dispatch 42 45 47` — executed as **one dependency graph**.
* a single Issue iid — e.g. `/dispatch 30` — all of its **open child Tasks**, executed as one
  dependency graph. Enumerate them via the hierarchy widget, not REST links:
  `workItems(iids:[…]){nodes{widgets{…on WorkItemWidgetHierarchy{children{nodes{iid state title}}}}}}`
  — REST `issues/<iid>/links` returns only `RELATED` links and never hierarchy children
  (`field-notes.md` §1); already-closed children are skipped. An Issue with no open child Tasks is a
  planning gap, not an empty run: **STOP** and report that planning comes first.

**Detection is by label, never by number.** Issues and Tasks share one iid sequence on this tracker, so
the bare argument alone cannot say which was meant:

* the item carries an `issue::*` label → **Issue mode**;
* the item carries a `status::*` label and a parent → **Task mode**;
* neither, or both → **HALT** and ask.

**Mixing an Issue iid with Task iids in one invocation → HALT.** One run, one shape.

**`/dispatch` never merges or closes anything**, in any of these forms — that scope is unchanged by the
argument form. In Issue mode in particular, this command never adds `issue::resolved` or closes the
Issue itself; only `/close` (via the coupled `/turnkey`) does, per `.claude/commands/turnkey.md`
"Issue mode".

## Preconditions (verify before dispatching anything)

1. **A plan exists and the user has seen it** — concrete Tasks, their route, and the role per stage.
   No plan on screen means there is nothing this command could have approved.
2. **The role is Architect.** Dispatch is the Architect's act. If this session carries another role's
   `[Claude Log | <Role>]` banner, refuse per `manifesto.md` §8 and do not dispatch.
3. **Every named Task exists in the tracker** (for an Issue argument: every one of its open child
   Tasks), each with its branch and `status::*` set. Creating it was its own gated step
   (`.claude/workflow.md` §7) — this command does not retroactively authorize creating work items.
4. **`$ARGUMENTS`**, if given, narrows the dispatch to the named work — a Task, a set of Tasks, or an
   Issue, in one of the forms above. If empty, dispatch the agreed plan as a whole, in its agreed
   order.

## What the Architect does once the gate is open

Follow `architect/SKILL.md` §6 and `.claude/workflow.md` §11 — this file adds no mechanics of its own:

* one role per **fresh, non-inheriting** sub-session via the `Agent` tool, `subagent_type` set to the
  role; the agent-def pins model, tools and the auth boilerplate;
* blocking by default: spawn, wait for the final message, then drive the next `status::*` transition
  (remove `handoff::done` and advance the status as one coupled action);
* for several Tasks or an Issue's open children, follow the round loop of `.claude/workflow.md` §11 in
  full — not restated here;
* record the dispatch in each Task's live execution report (`.claude/task-close.md`);
* on a sub-session escalation: park the affected Task at the project's awaiting-answer status and
  surface the question — do not re-dispatch around it (`.claude/workflow.md` §11 on what a park does to
  the run, and to a multi-item graph in particular);
* the rework cap (`.claude/workflow.md` §11) still applies, per Task; this gate does not raise it.

**The gate does not stay open.** It authorizes this dispatch round, over the named work as a whole. A
later round that goes beyond the agreed plan needs the plan agreed again, and the gate opened again.

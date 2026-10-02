---
model: opus
description: Human gate — authorize the Architect to dispatch the plan already agreed in this session into execution sub-sessions, for a Task, a set of Tasks, an Issue's open child Tasks, several Issues, or any mix of Task/Issue iids. Nothing is dispatched, and no work starts, until this gate is opened.
argument-hint: [iid | iid iid ... — any mix of task and issue iids, optional]
---
<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->

# /dispatch

**This command IS the authorization.** It is one of the four human gates of the orchestrated-dispatch
contract (`.claude/workflow.md` §11, `architect/SKILL.md` §6). Until it is invoked, the Architect
stays in "Analysis and Plan" mode (`manifesto.md` §1): it proposes, it does not start.

Invoking it means, exactly: **"the plan we have just agreed in this session is approved — dispatch
it."** It authorizes nothing else. In particular it does **not** authorize closing a Task (that is
`/close`), inventing scope that was never discussed, or dispatching a plan the user has not seen. Like
`/turnkey`, this gate does not refuse the whole invocation over one unprepared item: the readiness
pre-pass of `.claude/workflow.md` §11 admits what is already `status::ready` (or later) and parks the
rest at `status::awaiting-answer` — see precondition 1 below. The two commands share this entry step
because both authorize a **run** in the §11 sense; they differ only in whether the run also closes.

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

`$ARGUMENTS`, when given, names the work this gate dispatches — any mix of Task iids and Issue iids, in
a single invocation. The scheduling semantics (the frontier, the round loop, admissibility,
parallelism) are `.claude/workflow.md` §11's; this file references them, it does not restate them:

* a single Task iid — e.g. `/dispatch 42`. Today's behaviour, unchanged.
* several Task iids — e.g. `/dispatch 42 45 47` — executed as **one dependency graph**.
* a single Issue iid — e.g. `/dispatch 30` — all of its **open child Tasks**, executed as one
  dependency graph. Enumerate them via the hierarchy widget, not REST links:
  `workItems(iids:[…]){nodes{widgets{…on WorkItemWidgetHierarchy{children{nodes{iid state title}}}}}}`
  — REST `issues/<iid>/links` returns only `RELATED` links and never hierarchy children;
  already-closed children are skipped. **An Issue with no open child Tasks is
  itself the pre-pass's "not ready" case for this argument form, not an empty run** — there is nothing
  to walk, so the pre-pass reports it as parked (there is no Task to carry `status::awaiting-answer`,
  so nothing is mutated on the tracker) and surfaces the planning question in the opening report;
  nothing is dispatched. Where the Issue already has open children, each is walked individually and a
  child missing `status::ready` is parked without holding back its ready siblings.
* several Issue iids — e.g. `/dispatch 30 33` — the union of their open child Tasks, resolved and
  walked the same way, one dependency graph; a `depends-on` edge crossing from one named Issue's child
  into another's is honoured exactly like any other cross-Task edge.
* an arbitrary mix of Task and Issue iids in one invocation — e.g. `/dispatch 30 42` — resolves to the
  union: the named Task(s), plus every named Issue's open child Tasks, run as one dependency graph. This
  form used to **HALT** ("mixing an Issue iid with Task iids → HALT, one run, one shape"); that refusal
  is removed — a mix is an ordinary, declared shape now, never an error.

**Overlap is dedupe, not an error.** Naming an Issue and one of its own child Tasks — directly, or
through a second named Issue — is saying the same true thing twice: the Task enters the run once, with
at most one line in the opening report noting the collapse, worded as intended behaviour, never as a
warning that reads like a defect.

**Detection is by label, never by number.** Issues and Tasks share one iid sequence on this tracker, so
the bare argument alone cannot say which was meant:

* the item carries an `issue::*` label → **Issue mode**;
* the item carries a `status::*` label → **Task mode** (a parent, when present, may only be an Issue);
* neither, or both → **HALT** and ask.

**The remaining HALT conditions, stated positively — the only ones left now that mixing is not one:**

* a named iid whose labels do not identify its type (neither `issue::*` nor `status::*`, or both) — the
  detection rule above is unchanged and remains the only detector, never inference from the number;
* a named iid that does not exist, or is not in this project's tracker;
* a cycle in the resulting dependency graph — already a `.claude/workflow.md` §11 HALT, unaffected by
  the wider argument grammar.

**`/dispatch` never merges or closes anything**, in any of these forms — that scope is unchanged by the
argument form. In Issue mode in particular, this command never adds `issue::resolved` or closes any
Issue itself; only `/close` (via the coupled `/turnkey`) does, per `.claude/commands/turnkey.md`
"Issue mode".

## Preconditions (verify before dispatching anything)

1. **Readiness is per item, not per invocation — the readiness pre-pass decides it.** Before the first
   dispatch, `.claude/workflow.md` §11's readiness pre-pass walks every item `$ARGUMENTS` names (or the
   agreed plan as a whole, when `$ARGUMENTS` is empty): an item already carrying `status::ready` (or
   already in flight at a later stage) is admitted and dispatched; anything else is parked at
   `status::awaiting-answer` with the question stated, and the run continues without it. If **no** named
   item is admissible, the opening report says so and nothing is dispatched — no plan on screen for any
   of the named work still means there is nothing this command could have approved.
2. **The role is Architect.** Dispatch is the Architect's act. If this session carries another role's
   `[Claude Log | <Role>]` banner, refuse per `manifesto.md` §8 and do not dispatch.
3. **Every named Task exists in the tracker** (for an Issue argument: every one of its open child
   Tasks — for several named Issues, every one of each), each with its branch and `status::*` set.
   Creating it was its own gated step (`.claude/workflow.md` §7) — this command does not retroactively
   authorize creating work items.
4. **`$ARGUMENTS`**, if given, narrows the dispatch to the named work — a Task, a set of Tasks, an
   Issue, several Issues, or any mix, in one of the forms above. If empty, dispatch the agreed plan as
   a whole, in its agreed order.

## What the Architect does once the gate is open

Follow `architect/SKILL.md` §6 and `.claude/workflow.md` §11 — this file adds no mechanics of its own:

* one role per sub-session via the `Agent` tool, `subagent_type` set to the role — fresh at first
  dispatch, resumed across that Task's own later rounds where possible, per `.claude/workflow.md` §11's
  Mechanic (never restated here); the agent-def pins model, tools and the auth boilerplate;
* blocking by default: spawn, wait for the final message, then drive the next `status::*` transition
  (remove `handoff::done` and advance the status as one coupled action);
* for several Tasks or an Issue's open children, follow the round loop of `.claude/workflow.md` §11 in
  full — not restated here;
* record the dispatch in each Task's live execution report (`.claude/task-close.md`);
* on a sub-session escalation: park the affected Task at the project's awaiting-answer status, surface
  the question, and record it as a comment on the Task per `.claude/workflow.md` §11's comment channel —
  do not re-dispatch around it (`.claude/workflow.md` §11 on what a park does to the run, to a
  multi-item graph in particular, and on the mid-run re-check that admits the Task once the answer
  lands);
* the rework cap (`.claude/workflow.md` §11) still applies, per Task; this gate does not raise it.

**The gate does not stay open.** It authorizes this dispatch round, over the named work as a whole. A
later round that goes beyond the agreed plan needs the plan agreed again, and the gate opened again.

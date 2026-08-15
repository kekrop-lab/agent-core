---
model: opus
description: Human gate — authorize the Architect to execute the agreed plan for a Task, a set of Tasks, or an Issue's open child Tasks through to close, without further per-gate confirmation. Combines /dispatch and /close into one decision.
argument-hint: [task iid | task iid task iid ... | issue iid, required]
---
<!-- VENDORED from agent-core@v1.19.0 — do not edit here; open a task in agent-core -->

# /turnkey

**This command IS the authorization.** It is one of the four human gates of the orchestrated-dispatch
contract (`.claude/workflow.md` §11, `architect/SKILL.md` §6). It is a combined gate: one invocation
authorizes **both** `/dispatch` and `/close` for the work named in `$ARGUMENTS` — a Task, a set of
Tasks, or an Issue's open child Tasks (see "Argument forms" below) — with no pause between them.

Invoking it means, exactly: **"execute what is ready, park what is not, and close what finishes."** For
any named item already admissible per the readiness pre-pass (`.claude/workflow.md` §11), this is the
approval to run it through to close; for a named item that is not ready, it authorizes parking it at
`status::awaiting-answer` with the question stated — it never authorizes the Architect to decide for
itself what an unready item should become. It authorizes nothing else: not new work, not scope
invention, and certainly not planning (that must happen *before* this gate is opened, or, for a parked
item, in the answer that unparks it).

## What counts as this authorization

The gate is defined by the semantics above, not by a magic phrase. It is open when **either**:

* the user invokes `/turnkey <iid>`; **or**
* the user states the same thing in their own words, in any language, unambiguously — an explicit
  "go ahead and run it to completion" or "execute and close this" of any phrasing.

It is **NOT** open on: a bare "ok"/"yes" answering some other question, a reaction to a design
argument, a request to *plan*, or the user merely not objecting. When the intent is not unambiguous,
treat the gate as closed and ask — `manifesto.md` §3 (zero hallucination) governs here.

## Argument forms

`$ARGUMENTS` names the work this run covers, in one of three forms — the scheduling semantics for all
three (the frontier, the round loop, admissibility, parallelism) are `.claude/workflow.md` §11's; this
file references them, it does not restate them:

* a single Task iid — e.g. `/turnkey 42` — Task mode; the run's own dispatch/close behaviour is
  unchanged, and the close procedure's parent-issue closure sweep (`.claude/task-close.md`) is not
  skipped for this mode.
* several Task iids — e.g. `/turnkey 42 45 47` — executed as **one dependency graph**; each Task's close
  runs the same sweep individually.
* a single Issue iid — e.g. `/turnkey 30` — all of its **open child Tasks**, executed as one dependency
  graph. See "Issue mode" below for the specifics unique to this form.

**Detection is by label, never by number.** Issues and Tasks share one iid sequence on this tracker, so
the bare argument alone cannot say which was meant:

* the item carries an `issue::*` label → **Issue mode**;
* the item carries a `status::*` label and a parent → **Task mode**;
* neither, or both → **HALT** and ask.

**Mixing an Issue iid with Task iids in one invocation → HALT.** One run, one shape.

## Preconditions (verify before dispatching anything)

1. **Readiness is per item, not per invocation — the readiness pre-pass decides it.** A single unready
   item no longer refuses the whole run. Before the first dispatch, `.claude/workflow.md` §11's
   readiness pre-pass walks every item `$ARGUMENTS` names: an item already carrying `status::ready` (or
   already in flight at a later stage) is admitted and dispatched; anything else is parked at
   `status::awaiting-answer` with the question stated, and the run continues without it. Planning still
   never happens inside the turnkey turn — a parked item's plan is agreed outside the run, and the
   user's answer resumes the run at that item (`.claude/workflow.md` §11). If **no** named item is
   admissible, the opening report says so and nothing is dispatched.
2. **The role is Architect.** Dispatch is the Architect's act. If this session carries another role's
   `[Claude Log | <Role>]` banner, refuse per `manifesto.md` §8 and do not dispatch.
3. **Every named Task exists in the tracker** (for an Issue argument: every one of its open child
   Tasks), each with its branch and `status::*` set. Creating it was its own gated step
   (`.claude/workflow.md` §7).
4. **`$ARGUMENTS`** must name the work by iid (required), in one of the forms above — e.g. `/turnkey 42`,
   `/turnkey 42 45 47`, or `/turnkey 30`.

## Issue mode — additional specifics

* **Enumerate the Issue's children via the hierarchy widget, not REST links:**
  `workItems(iids:[…]){nodes{widgets{…on WorkItemWidgetHierarchy{children{nodes{iid state title}}}}}}`.
  REST `issues/<iid>/links` returns only `RELATED` links and never hierarchy children
  (`field-notes.md` §1).
* **Already-closed children are skipped**, and named as skipped in the run report.
* **An Issue with no open child Tasks is itself the pre-pass's "not ready" case for this argument
  form, not an empty run.** There is nothing to walk — the pre-pass reports it as parked (there is no
  Task to carry `status::awaiting-answer`, so nothing is mutated on the tracker) and surfaces the
  planning question in the opening report; nothing is dispatched. Where the Issue already has open
  children, each child Task is walked by the pre-pass individually, exactly as in Task mode
  (`.claude/workflow.md` §11) — a child missing `status::ready` is parked without holding back its
  ready siblings.
* **Closing the Issue follows the close procedure's parent-issue closure sweep**
  (`.claude/task-close.md`), the same step every Task close runs — applied here at the run's own
  natural moment: once every child Task the run admitted has closed, that sweep finds no open children
  left and closes the parent. What is genuinely specific to Issue mode is the run's own boundary: the
  run does not end while any admitted child was **parked** or reported **not-run**
  (`.claude/workflow.md` §11) — the Issue stays open, and the run report says which child, and why.
* A release-readiness flag (`architect/SKILL.md` §7) may fire afterwards as a **suggestion** — closing
  the Issue is never itself a trigger to also propose a release cut inside the same turn.

## What the Architect does once the gate is open

The authorization combines the `/dispatch` and `/close` gates: execute the plan as dispatched
sub-sessions, then close the work without stopping for a `/close` confirmation. Follow
`.claude/workflow.md` §11 and the respective steps in `architect/SKILL.md` §6 and the close procedure
(`.claude/task-close.md`):

* Dispatch execution roles as usual via the `Agent` tool to `subagent_type` roles, one per sub-session,
  blocking by default: spawn, wait for the final message, then drive status transitions. The agent-def
  pins model, tools and the auth boilerplate — a self-decided `model` override is prohibited; a
  suspected need for a different model is an escalation (`.claude/workflow.md` §11).
* For several Tasks or an Issue's open children, scheduling follows the round loop of
  `.claude/workflow.md` §11 in full — the frontier, admissibility, per-Task parking, merge ordering —
  not restated here.
* On a sub-session escalation (the role hits an ambiguity): **park the affected Task at
  `status::awaiting-answer`**, **surface the question**, and **record it as a comment on the Task** per
  `.claude/workflow.md` §11's comment channel — do not re-dispatch around it, and do not proceed to close
  that Task. The run stays open (`.claude/workflow.md` §11): the user's answer resumes the Task
  automatically once it lands as a comment — via the round loop's mid-run re-check, not only at the end
  of a turn — at the parked stage, with no re-invocation of this gate. A `/turnkey` re-invocation is
  needed only to restart a run that has genuinely ended — e.g. the answer turns out to be new scope or a
  changed plan, or the surfaced question was itself about scope (§11's run-ending cases).
* As each Task's MR satisfies the merge gate of `.claude/workflow.md` §6 (the same legs
  `.claude/commands/close.md` precondition 2 lists — this gate authorizes the close, it does not waive
  the gate): **merge it immediately** — this gate removes the human pause between dispatch and close.
  Merges within a multi-item run are serial, per §11.
* Finalize the execution report and close each Task — read `.claude/commands/close.md` "What the
  Architect does once the gate is open" and follow its steps: mined fields, blocked-label sweep, task
  close and close report. The gate removes the human pause, not the procedure. **For an Issue
  argument**, once every child Task the run admitted has closed, also close the Issue per "Issue mode"
  above.

**The rework cap and all §11 invariants are unchanged** — if a slice needs rework, the same 3-round cap
and escalation rule apply; exceeding it parks at `status::awaiting-answer`.

**The close procedure is unchanged** — `/turnkey` removes the human pause, not the procedure. The merge
gate, the execution report, the blocked-label sweep and the task close all follow the full,
non-abbreviated path.

**The gate is run-scoped, not turn-scoped (`.claude/workflow.md` §11).** It stays open for the whole run
over the named work — including through a park-and-resume on the question that parked one of its Tasks —
until the run ends: close (of every named Task, and of the Issue itself in Issue mode), new scope or a
changed plan in the user's reply, an explicit abort, or a surfaced question that was itself about scope
(§11's run-ending cases). A different Task, set of Tasks, or Issue needs its own gate.

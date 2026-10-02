---
model: opus
description: Human gate — run a milestone's remaining open work to completion by the existing dispatch/close machinery, then drive the §12 release checklist and cut the tag, in one authorization. Stops instead of cutting whenever anything is left parked, and asks instead of cutting whenever a loose end surfaced during the run or an item was added to the milestone mid-run.
argument-hint: [vX.Y.Z milestone, required]
---
<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->

# /release-turnkey

**This command IS the authorization.** It is the fourth human gate of the orchestrated-dispatch
contract (`.claude/workflow.md` §11-§12, `architect/SKILL.md` §6-§7) — the other three (`/dispatch`,
`/close`, `/turnkey`) authorize work on named Tasks or an Issue; this one authorizes a whole **release**:
finish everything still open in a milestone, then cut it, in two phases with one explicit gate between
them.

Invoking it means, exactly: **"finish the milestone and, if it finishes clean, cut it."** It authorizes
nothing else — not new scope, not a version number the user has not stated, not a tag over a milestone
this run leaves unfinished.

**What you give up, stated up front.** Driven by hand, a release is a chain of separate decisions: agree
and dispatch what is left, close each Task, watch the milestone empty out, and only then separately
decide to actually cut. This command collapses all of that into one authorization: on the **clean**
path — phase 1 finishes with nothing parked, nothing not-run, no loose end left unresolved, and nothing
added to the milestone from outside the run — it drives straight through phase 2 and creates the tag,
with **no further pause**. That is the entire point of "turnkey", but it deserves saying plainly:
pressing this command is deciding, in advance, that a clean finish is a cut you do not want to look at
again before it happens. If you want a look at the milestone's
final state before the tag exists even on the clean path, drive `/turnkey` (or `/dispatch` + `/close`)
over its remaining items by hand, then walk `.claude/workflow.md` §12 yourself.

## What counts as this authorization

The gate is defined by the semantics above, not by a magic phrase. It is open when **either**:

* the user invokes `/release-turnkey vX.Y.Z`; **or**
* the user states the same thing in their own words, in any language, unambiguously — an explicit "run
  the milestone to completion and cut it" of any phrasing.

It is **NOT** open on: a bare "ok"/"yes" answering some other question, praise for how close the
milestone looks, or silence after a release-readiness suggestion (`architect/SKILL.md` §7). When the
intent is not unambiguous, treat the gate as closed and ask — `manifesto.md` §3 governs here, and a
release tag is not a mistake worth risking to save one question.

## Argument form

`$ARGUMENTS` names an **open milestone** — e.g. `/release-turnkey v1.19.0` (`1.19.0`, with no leading
`v`, normalizes to the same value). **Detection is by shape, not by label**: a version string
(`v?<major>.<minor>.<patch>`), never a bare iid — this is what lets milestone mode coexist with
`/dispatch`/`/close`/`/turnkey`'s Issue-vs-Task detection (`.claude/commands/turnkey.md` "Argument
forms") without any collision, since the two argument shapes can never be confused for one another.

* The named milestone **MUST exist** on the project and **MUST be open** (`state: active`). Neither
  condition is inferred, guessed, or fixed on this command's own initiative: **a milestone that does not
  exist, or is already closed, is a HALT** — reported back exactly like any other precondition failure
  (`manifesto.md` §3), with no branch cut and nothing dispatched.

## Preconditions (verify before doing anything)

1. **The role is Architect.** Running the whole release checklist, merging MRs and tagging are the
   Architect's exclusive authority (`.claude/workflow.md` §3). Another role's banner in this session ⇒
   refuse (`manifesto.md` §8).
2. **The milestone named by `$ARGUMENTS` exists and is open** (see "Argument form" above) — verify
   against the tracker before doing anything else, never from memory.
3. Every other precondition `.claude/commands/turnkey.md` states for the run this command's phase 1
   drives — the pre-pass, worktree isolation for a parallel run, etc. — applies unchanged; it is not
   restated here.

## What it does

### Phase 1 — run the milestone's open work to completion

Enumerate every **open** item — Issue and Task alike — carrying this milestone. That set is the run's
initial item set, walked by the readiness pre-pass and executed by the `.claude/workflow.md` §11 round
loop **exactly as a multi-item `/turnkey` run**: the same pre-pass, the same frontier and round loop, the
same admissibility rule, the same `kekrop-task-park/1` comment channel and its mid-run re-check, the same
per-Task rework cap, the same loose-end handling (§7's fork, collected once at run end). Read
`.claude/commands/turnkey.md` "What the Architect does once the gate is open" and its "Issue mode"
section (for every open Issue this enumeration names — its own open child Tasks, its own parent-closure
sweep at `.claude/task-close.md`) and follow both **exactly as written, for this item set** — this file
adds no new run mechanics of its own and does not restate either.

One thing about this item set genuinely does not exist anywhere else, so it is stated here rather than
silently assumed: `/turnkey`'s own argument grammar resolves a named mix of Task and Issue iids through
the by-label detection rule (`.claude/commands/turnkey.md` "Argument forms") — that rule exists only to
disambiguate a bare iid `$ARGUMENTS` could otherwise read as either type. A milestone's open items carry
no such ambiguity: each is read straight off the tracker by its own type (Issue or Task), never through
that detection step, so there is nothing here for it to disambiguate. A milestone's open items
legitimately mix open Issues and open standalone Tasks in the very same run.

### The gate between the phases

Phase 2 never runs on anything but a clean phase 1. There are exactly **three** outcomes, all reported
explicitly — collapsing this into fewer (a hard "clean or stop") is a mistake, not a simplification, and
the reasoning for each branch is written out below because a rule this consequential is not safe to
compress into a bare list. **The three are checked in this fixed order, never in whatever order happens
to be convenient, and the second check below is always a single combined check, never two separate ones
run one after the other** — that combined shape is what keeps a run from ever having to choose which of
two live questions gets asked: a run can produce a loose end AND have an item added to the milestone
mid-run in the very same pass, and answering one of those two questions must never be the thing that
causes the other to go unasked.

1. **Anything parked, or anything `.claude/workflow.md` §11 reports as not-run** (a dependency that never
   closed within the run) → **stop, unconditionally, and stop first.** Report which item, and the
   question or the unmet dependency holding it. **No release branch is cut, and no tag is created.** This
   check runs before either of the other two and its stop is final — neither of them is ever evaluated
   once it fires. A release cut over a milestone that is not actually finished would be a lie about what
   shipped — the very thing `.claude/workflow.md` §12's step 8 reconciliation exists to catch after the
   fact; this gate exists to never let it happen in the first place.
2. **Only once check 1 finds nothing:** re-read two things together, in the same pass, right before phase
   2 starts and therefore before any release branch or tag exists — whether the run produced any loose
   ends (`.claude/workflow.md` §7's fork, covering all three shapes it can produce — a child Task, a
   `follow-up` Task, or a new Issue — collected at run end per §11; a child Task or a milestoned new Issue
   is also caught by the second half below, but an unscheduled `follow-up` Task or an unscheduled new
   Issue is caught only here), and whether
   the milestone's open items still match the run's initial item set (a fresh re-read compared against
   what phase 1 enumerated at the start, catching anything added to the milestone from outside the run,
   e.g. through the browser, while phase 1 was in flight). **If both come back empty** — no loose ends,
   and the milestone's open items are unchanged — proceed straight into phase 2 and cut the release. This
   is the only path that skips the human pause — see "What you give up" above.
3. **If either half of check 2 is non-empty — a loose end, an added item, or both at once** → **stop and
   ask, presenting whichever list(s) are non-empty in the same halt** (each entry iid + one-line subject,
   labeled by which condition produced it: loose end or added-to-milestone): fold them into this release,
   or cut as-is? Because check 2 always evaluates both halves together, a run with both a loose end and an
   added item is never resolved by answering only one of the two questions — both are on the table at
   once, in this one stop. This branch is deliberately a **question, not a refusal**. A run of any real
   size will routinely produce at least one loose end — a review nit spun off as a `follow-up` Task,
   something adjacent a Coder noticed — and refusing to proceed on that alone would mean this command
   never cuts a release in
   practice, turning the clean path above into dead text nobody ever reaches; the added-item half exists
   for the mirror-image reason, new work a human added to the same milestone while the run was in flight
   rather than new work the run itself produced. Asking, rather than silently executing either, matters
   for two reasons already load-bearing elsewhere in this command: the gate "authorizes this one run, over
   this one milestone", so executing work the user had not seen when they opened the gate would make that
   authorization open-ended; and the phase gate's own predicate ("nothing parked, nothing not-run") is
   only meaningful over a closed set, one that can keep growing from outside is not guaranteed to ever
   reach it. The user's answer resumes the command and covers everything presented in this one stop —
   there is no partial resolution where a loose end is folded in while an added item is cut as-is, or vice
   versa, within the same invocation: "cut as-is" proceeds into phase 2 unchanged for all of it (each
   loose end stays open exactly as §7 created it — unscheduled where §7 left it that way, still on this
   same milestone where §7 milestoned it; the added items stay open, unscheduled,
   and carry over to whatever picks up the milestone next); "include them" ends this run and returns to
   planning (`.claude/workflow.md` §11's run-ending cases) for all of it — everything presented here needs
   its own dispatch and close before a later `/release-turnkey` invocation can reach the clean branch
   above.

### Phase 2 — the §12 checklist

Read `.claude/workflow.md` §12 and follow it exactly as written, step by step, **unabbreviated** — this
command removes the human pause between the phases, never the procedure itself, exactly as `/turnkey`
removes the pause between `/dispatch` and `/close` without touching either one's own steps. That includes
step 3's DevOps dispatch (version single-sourcing), step 4's DevOps-reported release-verification proof,
step 5's expensive-tier triage on the release branch, the adoption-notes-assembly bullet that runs on the
release branch once step 5 is green and before step 6 opens (where the project keeps that channel), step
9's Tech-Writer dispatch (release notes) and — **non-negotiable, never shortened** — step 8's
mechanically-confirmed milestone reconciliation: an incomplete milestone reads exactly like a complete
one, which is the whole reason step 8 runs a script instead of trusting recollection.
**Composition, not duplication:** this command references `.claude/workflow.md` §12 for every one of its
ten steps and restates none of them — the same pointer-composition
`.claude/commands/sync-instructions-turnkey.md` uses for `/sync-instructions` ("Do not copy that block
into this file — a second copy is a second thing to fix").

A project that skips a §12 step outright (no version file, nothing to build, no adoption-notes channel —
`workflow_overrides.md` §12) skips it here too, for the same recorded reason; this command does not
reinstate a step the project's own override already removed.

## What this command may never do on its own

Named explicitly, because a turnkey release command is one of the most consequential things this
contract can authorize:

* **It does not decide the version number.** `vX.Y.Z` is the argument the user supplies; the SemVer
  judgement behind it stays the user's call, never this command's (`.claude/workflow.md` §12,
  `architect/SKILL.md` §7).
* **It never force-pushes or rewrites an existing tag.** A tag once created by phase 2 is final for this
  run; fixing a mistake after the fact is its own, separately authorized action, not something this
  command does to recover.
* **It never skips step 8's reconciliation, and it never skips step 2's re-check of the platform-enforced
  merge-gate states** recorded in `project_params.md` ("Merge strategy") against what the host actually
  answers (`.claude/workflow.md` §6, §12).
* **It never merges an MR that fails any leg of the `.claude/workflow.md` §6 merge gate** — green
  pipeline, required sign-off labels, zero unresolved threads. This gate authorizes the merges phase 1
  and phase 2 need; it does not waive what the merge gate itself demands of any one of them.

## After it runs

* **Clean cut.** The milestone's open items are all closed, the release branch is merged, the tag exists,
  the milestone is reconciled and closed, and release notes (and, where kept, an adoption-notes entry)
  are recorded — report the tag, the milestone, and a one-line summary of what shipped.
* **Stopped on something parked or not-run.** Nothing beyond phase 1's own tracker mutations happened;
  the milestone stays open, no release branch exists. Report the blocking item(s) and their question(s)
  — the same report a plain `/turnkey` run over that item would have produced.
* **Stopped to ask — loose ends, items added mid-run, or both.** Phase 1 is otherwise complete; check 2
  found a loose end, an item on the milestone the run's initial enumeration never saw, or both at once,
  and whichever list(s) apply are presented together in one report, exactly as any other
  `status::awaiting-answer` park (`.claude/workflow.md` §11) — except here there is no single Task
  carrying the park, so the question is surfaced directly in this command's own report rather than as a
  Task comment. The run waits on one answer covering everything presented.

**The gate does not stay open.** It authorizes this one run, over this one milestone. A different
milestone, or a re-run after that question, needs its own invocation.

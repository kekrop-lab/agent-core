---
model: opus
description: Human gate — authorize the final close of a Task (merge the MR, finalize the execution report, close the item). The Architect never self-closes; it reports "ready" and waits for this gate.
argument-hint: [task iid, optional]
---
<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->

# /close

**This command IS the authorization.** It is one of the four human gates of the orchestrated-dispatch
contract (`.claude/workflow.md` §11, `architect/SKILL.md` §6). The Architect reports a Task as
**ready** and stops there; closing is never self-authorized, however obviously finished the work
looks. (For an unpaused authorization of both dispatch and close together, use `/turnkey` instead.)

Invoking it means, exactly: **"the Task reported ready is approved — close it."** It authorizes
nothing else: not new work, not a release cut (that is its own decision, `architect/SKILL.md` §7). A
loose end the closing report names (`.claude/task-close.md`, "Follow-Ups Recording" — whichever of
`.claude/workflow.md` §7's three shapes it took) is not an
exception to that — it needed no authorization from this gate in the first place, because it was
already created, immediately and under the Architect's ordinary creation authority
(`.claude/workflow.md` §7), the moment the loose end surfaced during the run. This gate only covers the
report entry that records it, never its creation.

## What counts as this authorization

The gate is defined by the semantics above, not by a magic phrase. It is open when **either**:

* the user invokes `/close`; **or**
* the user states the same thing in their own words, in any language, unambiguously — an explicit
  "yes, close it / merge and finish it" of any phrasing.

It is **NOT** open on: praise for the result, a bare "ok" answering something else, or silence after
the ready report. When the intent is not unambiguous, treat the gate as closed and ask
(`manifesto.md` §3).

## Preconditions (verify before closing anything)

1. **The role is Architect** — merging, status changes and closing are the Architect's exclusive
   authority (`.claude/workflow.md` §3). Another role's banner in this session ⇒ refuse
   (`manifesto.md` §8).
2. **The merge gate is actually satisfied** (`.claude/workflow.md` §6): green MR pipeline, plus
   `review::approved` when the route included review, plus `qa::passed` when it included a QA verify
   pass, plus **zero unresolved threads**. This command authorizes the close; it does not waive the
   gate. If any leg is missing, say so and stop.
3. **`$ARGUMENTS`**, if given, names the Task to close. If empty, close the Task most recently
   reported ready in this session — and if that is not unambiguous, ask which one.

**This command does not widen — deliberately, not by oversight.** `$ARGUMENTS` here names the single
Task this gate closes; it never declared the several-Task/several-Issue/mixed forms `/dispatch` and
`/turnkey` share, because its own argument is a single reported-ready Task, not a set to resolve — the
multi-item behaviour a run needs already comes from `/turnkey`'s own run (step 6 below, the
parent-issue closure sweep this gate's authorization extends to), never from this gate's own argument
grammar.

## What the Architect does once the gate is open

Follow the vendored close procedure (`.claude/task-close.md`) and `.claude/workflow.md` §6/§12:

1. Mark the MR **ready** (un-Draft) and merge it via the `mr_merge` MCP tool — it reads the full merge
   sha itself, so nothing needs composing by hand.
2. Reconcile branch cleanup with what `mr_merge` reported (whether GitLab already removed the source
   branch) — do not blind-delete a branch GitLab already removed. Locally, that reconciliation includes
   the worktree half `mr_merge` itself never performs: identify and remove whichever worktree(s) meet
   the landed-and-clean criterion `.claude/task-close.md` defines (its own "Worktree Cleanup" section,
   not restated here — the Task's branch name and any path recorded at dispatch are both unreliable),
   before running `git branch -d` — the delete fails otherwise, exactly as `.claude/workflow.md` §4
   explains.
3. **Finalize the execution report** on the Task: fill in every mined field (MR threads by round and
   severity, pipelines, the branch diff against its merge-base with the default branch, status-change
   timings), set `mr`, flip `"draft": false`. Unknown values stay `null` — never invented
   (`manifesto.md` §3).
4. **The token split is no longer something to measure and merge by hand.** `report_finalize` resolves
   it itself, on the same call — the local dispatch-token-journal first, the local sub-agent transcript
   directly second, and, only when neither has data, a machine-readable reason it writes itself — never
   a refusal any more; `.claude/task-close.md`'s own "measuring procedure" section names the mechanics,
   not restated here. There is no manual `tooling/mine-dispatch-tokens.cjs` run to perform before this
   step and no `report_patch_dispatch` merge to make afterward — step 3's own `report_finalize` call
   already covers it.
5. Run the **blocked-label sweep**, exactly as `.claude/task-close.md` defines it — not restated here.
6. Close the Task, and only then report the close.
7. This authorization extends to the close procedure's **parent-issue closure sweep**
   (`.claude/task-close.md`): when the Task just closed was its parent Issue's last open child, the
   gate also authorizes closing that Issue — the procedure names the mechanics, this gate merely covers
   acting on them.

**The gate does not stay open.** It authorizes this one close. The next Task needs its own.

### REP-TIME-1 — A Task's timeSpent is wall-clock window time, never execution effort
- **kind:** info

Every second GitLab records for a Task here comes from `dispatches[]` window spans: a role's `started` to its `ended` (its handoff, or for the close-time fallback the moment of close).
Queue time and any parked interval (`status::awaiting-answer`) are included, never subtracted.
The figure is elapsed wall clock, and it can differ from effort by a lot; a reader of a Task's `timeSpent` or `report_get`'s mined `timing` should know this.

### REP-TIME-2 — A role bills its own windows under its own identity with its end-of-dispatch signal
- **kind:** req

`handoff_signal` posts `add_spent_time` for every one of the role's own `dispatches[]` windows not yet accounted, under the role's own credential, and reports which windows it billed (`loggedWindows`, `{seq, seconds}`) and which attempts failed (`failedWindows`, `{seq, reason}`).
It touches nothing else and never edits the report note, which only its author may edit; a role's signal is not refused or retried over this.
GitLab attributes a timelog to the identity that made the call, so a role never bills another role's window.

### REP-TIME-3 — The signal adds its label first and bills second, so a retry never bills twice
- **kind:** req

The two requests cannot be atomic; the label add goes first and the billing call after it.
A retried signal checks its own label first and, finding it, makes no billing call; a failed label add leaves nothing billed, and the retry bills once.
A repeated signal against a Task that already carries the requested label sends no redundant call of any kind.

### REP-TIME-4 — The signal bills after the label lands, not before
- **kind:** info

Billing first makes the same retry double-bill: a label failure after a successful bill leaves the caller unable to learn the bill landed, and retrying is the only sane response.
The label itself, read back by `alreadySignalled`, is the role's durable "already billed" record, so no second lock exists.

### REP-TIME-5 — Reconciliation reads the label history once, before the signal's own label add, with no clock comparison
- **kind:** req

"An earlier signal" means only "present in the snapshot read before this call changed anything", so this call's own event cannot be in it.
The snapshot is passed to the billing step as a plain value; the billing step does no fetch and takes no clock value.
The billing call itself still runs after the label lands.

### REP-TIME-6 — No cross-process clock comparison is used because the two clocks need not agree
- **kind:** info

Comparing the MCP process's clock against `created_at` stamped by GitLab is correct only when both agree within one label round trip; a consumer's GitLab is generally on another machine.
A skewed host would make the first-ever signal read its own event as a predecessor and bill near zero.
A safety margin is not used because this call's own event lands inside any useful margin, so every first signal would become unconfirmed and nothing would be billed.

### REP-TIME-7 — A signal also covers the role's earlier closed windows that were never accounted
- **kind:** req

A dispatch that died mid-round and was re-dispatched is timed retroactively at a later signal instead of staying untimed.
Only the signalling role's own entries are candidates.

### REP-TIME-8 — A closed unmarked window is billed only when the label history shows no earlier signal of that role
- **kind:** req

Before billing, the role-side signal and the close-time fallback each check the Task's label events for an end-of-dispatch signal (`handoff::question` or `handoff::done` added) from the same role at or after the window's start, with no upper bound.
If one is found, or the history cannot be read, the window is left unconfirmed and never billed.
Evidence is scoped to the window's role; an unknown actor or a role with no configured identity counts for every role, and with one shared account any signal counts.
The shared logic is `tools/lib/label-event-reconcile.cjs`.

### REP-TIME-9 — A still-open window that an earlier signal already billed is billed only for the increment
- **kind:** req

When a prior end-of-dispatch signal of the same role landed at or after the window's `started`, the later signal bills from the latest such signal's instant forward (`latestLabelEventSince`).
An open window is never marked unconfirmed: that would drop the whole remaining span of a round still in progress, and the close-time fallback would decline it for the same evidence.
Accepted trade: if the earlier post had silently failed, that slice is lost, since only the label event is read and never the post's outcome.

### REP-TIME-10 — The Architect places the timeLogged marker from what the role reported
- **kind:** req

`handoff_accept` takes `loggedWindows` and writes `timeLogged {seconds, at}` for each, with `at` from the tool's own clock, never a caller timestamp.
Its `failedWindows` argument writes `timeLogAttemptFailed {at, reason}` instead, never `timeLogged`, since nothing was billed.
A window carrying `timeLogAttemptFailed` skips the label-history reconciliation and is billed as a fresh candidate.
A role never writes either marker; the report note's owner does.

### REP-TIME-11 — The close-time fallback bills a dead window under the closing identity with a marked summary
- **kind:** req
- **depends:** REP-TIME-8

For a closed window never accounted whose role never signalled (REP-TIME-8), `report_finalize`'s close-time backfill writes the time under the calling Architect's own credential; the tool is Architect-only.
The timelog summary reads `<role> <kind> round (dispatches[seq=N]), Task #<iid> (backfilled at close)`; the explanation of why the Architect's identity bills it is not in it, to fit GitLab's 255-character limit, and the real role stays on the `dispatches[]` entry.
GitLab's per-person breakdown is wrong for that one entry as a stated, accepted trade, while the Task's total `timeSpent` is correct.

### REP-TIME-12 — The fallback write is two-phase locked and a fully marked Task makes no further spend call
- **kind:** req

The fallback writes `timeLoggedPending {seconds, at}` before the `add_spent_time` call and promotes it to `timeLogged` after it lands.
An entry left pending is never re-posted by a later close attempt; only the promotion is retried, with the locked seconds.
A Task whose every window is already marked makes no spend call at any later close attempt.
GitLab's timelog summary is limited to 255 characters.

### REP-TIME-13 — A window that was closed late or auto-closed is never billed
- **kind:** req

A window marked `closeDelayed` (any cause) or `autoClosed` (stamped by the server at a round boundary or at finalize) has an `ended` that records when something noticed, not when work stopped.
The role-side signal and the close-time fallback skip it, name it in their result as late-closed with the reason, and write nothing.
A window marked `finalizeUpperBound` (an end guessed as an upper bound at finalize) is never billed either, by every billing reader, whether or not `autoClosed` is also present.
No measured active-duration source exists to bill instead.
The fallback can therefore recover only a window closed by an explicit, undelayed close whose role never signalled.

### REP-TIME-14 — The role does not mark the report note, because a role cannot edit a note it did not author
- **kind:** info

`recordSpentTime` does not write `timeLoggedPending` and `timeLogged` onto the Architect-created report note: GitLab refuses it to any other author with 403, so no role's own time would be billed.
Reading existing timelogs to dedupe is not possible: the REST system note for a spent-time entry carries no summary text.
The role writes only its own time and reports what it billed, and the Architect marks it at `handoff_accept`.

### REP-TIME-15 — The Architect's own working time is the one named, accepted gap
- **kind:** info

No tool writes a timelog for it, and none is derived from status-transition wall clock as a stand-in.
The gap is tracked on the parent Issue of this Task family; no number is invented here.

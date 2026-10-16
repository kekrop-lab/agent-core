### REP-DISP-1 — Role, kind, model and agent are recorded live at each dispatch
- **kind:** info
- **depends:** REP-DISP-19, REP-DISP-20, REP-TOKEN-3

`role`, `kind` (`initial` or `rework`), `model`, `agent_id`, `session_id`, `started` and `ended` of a `dispatches[]` entry are supplied by the orchestrating Architect at dispatch time, so they are captured as they happen; `model` is not taken on trust, since the server checks it against the role's pinned model when declared and may correct it from the sub-agent transcript (REP-DISP-19, REP-DISP-20).
At a Task's first dispatch the Architect creates a draft report (`"draft": true`); every later dispatch appends a new entry, edited in place through the GitLab notes API.
The token fields are not part of live capture (see REP-TOKEN-3).

### REP-DISP-2 — An entry is appended when the dispatch fires, with its window open, and closed in place when it returns
- **kind:** req

`report_append_dispatch` appends the entry right then with `ended: null`, so a session that dies mid-dispatch still leaves a record.
When the dispatch returns, `report_patch_dispatch` with `close: true`, identified by the entry's `seq`, closes the same entry; it is never re-appended as a second entry.
On an already-finalized report `report_patch_dispatch` refuses.

### REP-DISP-3 — started and ended are stamped by the tool's own clock and are never caller input
- **kind:** req

`report_append_dispatch` stamps `started` when the call is handled and `report_patch_dispatch` stamps `ended` the same way.
A caller-supplied `started` or `ended` is refused outright, like any other stray key on the entry.
No tool corrects either afterwards, even on a finalized report.

### REP-DISP-4 — A stamped window measures when the orchestrator called the tool, not the run itself
- **kind:** info

Decision: the window is an eyewitness fact about an instant and can never be remeasured, so a correction would be a second guess presented as data.
Stamping closes the cause of a wrong timestamp; this replaced accepting a caller value cross-checked against a server clock.
The stored window can be shorter or longer than the real run; the server has no other clock, and capturing the harness's reported duration would be new scope.

### REP-DISP-5 — agent_id is required when a dispatch entry is appended
- **kind:** req

`report_append_dispatch` refuses an entry that omits `agent_id`; it is what the sub-session spawn or resume call itself returns.
On the document it stays optional, because reports finalized before the field carry none.

### REP-DISP-6 — session_id is derived by the MCP server, never supplied by the caller
- **kind:** req

The server takes it from its own local session identifier, the one that names its transcript directory on disk.
A caller-supplied value is ignored without refusal.
When no identifier is available the entry persists `session_id: null` with `session_id_unavailable: true` (additive, present only when true) and the tool result carries a named warning.

### REP-DISP-7 — session_id_unavailable disables only the filesystem scan of local sessions, never the exact journal match
- **kind:** info

The token-split resolver prefers an entry's recorded `agent_id` and `session_id` pair over the label and notification join (`tools/lib/token-split-resolve.cjs`).
For a marked entry it skips the one risky lookup, a scan for every local session on the machine.
The precise per-line journal match (exact `agent_id`, `session_id` real or `null` on both sides) stays available; skipping both had degraded to a weaker role and Task join that could pick the wrong dispatch.
The value was derived by the server because a role-typed one was measured to name no local session and to be identical across dispatches.

### REP-DISP-8 — Entering a dispatchable status requires declaring the round and an open report
- **kind:** req

`status_transition` and `handoff_accept` refuse to move a Task into `status::impl`, `status::tests`, `status::review` or `status::verify` unless the same call declares `dispatch` (`role`, `kind`, `model`, `agent_id`) or `notDispatching` with a non-empty reason.
They also refuse unless the Task already carries an open report, naming `report_open`.
The declaring call opens the round on the report and first auto-closes whatever the previous round left open, from the server's clock, before the label moves (`tools/lib/round-boundary.cjs`).

### REP-DISP-9 — report_append_dispatch closes the open windows itself for an additional round of the same stage
- **kind:** req

An extra round of the same stage has no status transition to carry a declaration, so `report_append_dispatch` performs the same auto-close (`autoCloseOpenWindowsForNewRound`) before appending.
No `status::` label changes.

### REP-DISP-10 — A round boundary is declared at the status transition, with one named residual gap
- **kind:** info

No new vocabulary: two required arguments on already Architect-only tools.
A `status::impl -> status::impl` self-edge is not used, because GitLab emits no `resource_label_event` when a label already on an item is added again, so route miners would never see it.
A round is not modelled as its own entity, because that would widen the vendored transition table every consumer carries.
Accepted limitation: nothing forces the second `report_append_dispatch` for an extra same-stage round, so such a round can go undeclared.

### REP-DISP-11 — notDispatched records each declared "nobody is dispatched" round
- **kind:** req

`notDispatched[]` is an additive optional top-level array with one `{stage, reason, at}` entry per round-boundary call that declared `notDispatching` instead of `dispatch`.
It is append-only; `openRound` in `tools/lib/round-boundary.cjs` is its only writer.
It is absent on a report that predates the field.

### REP-DISP-12 — autoClosed marks an entry the server closed without an explicit close call
- **kind:** req
- **depends:** REP-DISP-24

`autoClosed` is additive, optional, and always `true` when present.
Without `finalizeUpperBound` the window was still open when the next round opened, and `ended` is a real measurement stamped at that round's start.
With `finalizeUpperBound: true` the window was still open at finalize and `ended` is `report_finalize`'s clock, an upper bound.
A consumer must check `finalizeUpperBound` as well before trusting `ended - started`, and the clock-step-back marker of REP-DISP-24 (a clamped window, `ended === started`, which can also carry `autoClosed`).

### REP-DISP-13 — report_finalize closes every still-open window with an upper bound instead of refusing
- **kind:** req

Each open entry gets `ended` equal to the finalize call's clock, `autoClosed: true` and `finalizeUpperBound: true`; the entry stays in `dispatches[]`.
The bounded `seq` values are returned in the result field `zeroedSeqs` (the name means "bounded"), so the sweep is automatic but never silent.
A report finalized before the field may carry the old shape (`autoClosed`, `ended === started`); existing reports are never rewritten, and consumers exclude both shapes from duration statistics.

### REP-DISP-14 — The finalize sweep writes an upper bound, not a zero-length window
- **kind:** info

Window closing at round open gives most forgotten windows a real end, so the sweep only reaches a Task's last round.
For that case `ended = started` would be misleading: under the half-open partition rule of `mine-dispatch-tokens.cjs` a zero-length window absorbs every trailing transcript message (`tools/lib/window-usability.cjs`).
The sweep does not refuse instead, because a window left open past finalize can never be closed again and a refusal would only block the close.

### REP-DISP-15 — closeDelayed marks a window whose close was late, without making the time editable
- **kind:** req

`report_patch_dispatch` accepts `closeDelayed {cause, reason}` only together with `close: true`; `cause` is one of `channel-outage`, `orchestrator-delay`, `other`, and `reason` is mandatory and non-empty.
The tool never infers it and never accepts a caller timestamp; `ended` stays tool-stamped.
The persisted marker lets a consumer exclude the window from duration statistics.

### REP-DISP-16 — closeDelayed is a closed-set, caller-asserted marker because no server check can judge a late close
- **kind:** info

It covers every cause of a late close, an outage or the orchestrator not closing a window promptly, since each produces the same corrupt duration.
A closed cause set keeps a reader from taking "no marker" to mean "the duration is fine".
The server never sees the instant the sub-session returned, so no authoritative mechanical verdict on a window's plausibility exists.
No detector flags long unmarked windows.

### REP-DISP-17 — The dispatch tools refuse a rework round beyond the project's cap, counted per loop and implementer role
- **kind:** req

A counted round is a `kind: "rework"` entry whose role is not `reviewer` or `qa` and which is not `mergeOnly`.
It joins the loop of the verifier that most recently precedes it (`reviewer` to `review`, `qa` to `qa`, none to `pipeline` on the `review` cap) and is counted against its own role (`tools/lib/rework-cap.cjs`).
The cap value is the same for each implementer role, so a Tech-Writer's rounds never spend the Coder's budget.
A fix the Architect makes itself leaves no entry.

### REP-DISP-18 — mergeOnly and capOverride shape the rework cap without widening the kind enum
- **kind:** req

`mergeOnly: true` is accepted only with `kind: "rework"`; it marks a round that only merged the default branch into the Task branch, is recorded and timed like any other and never consumes the cap.
`capOverride` is built by the server, never by the caller, on the one entry let through beyond the cap with `overrideCap {answerNoteId, grantRounds?}`.
It names the park-answer comment (a missing comment, or one that is not a park answer, is refused), the beyond-cap rounds authorised in total (default 1), the loop, the role, that role's counted rounds before it and the cap in force.

### REP-DISP-19 — A declared dispatch model is checked against the role's pinned model alias, and a mismatch is refused unless overridden with a recorded reason
- **kind:** req
- **depends:** MCP-REP-17, REP-DISP-22

At declaration time (`dispatch.model` of `status_transition` and `handoff_accept`, `entry.model` of `report_append_dispatch`) the server reads the `model:` alias in the frontmatter of the role's agent definition (`<agents dir>/<role>.md`, directory per MCP-REP-17) and compares its family with the declared model's family.
When the families differ, the call is refused with rule `dispatch-model-mismatch`, naming the role, the declared model and the pinned model, before anything is written.
The only way past it is the recorded override of REP-DISP-22.
Why: the model was taken on trust, so a caller declared its own model for every role and the reports carried a wrong model that falsified every per-model statistic built on them.

### REP-DISP-22 — overrideModel is the explicit, recorded way past a refused dispatch model, and the entry carries modelOverride
- **kind:** req

The top-level argument `overrideModel: {reason}` (next to `overrideCap`, accepted by `status_transition`, `handoff_accept` and `report_append_dispatch`) carries a non-empty `reason` naming the user's instruction or the `workflow_overrides.md` section that makes the declared model legitimate; an empty or missing `reason` is refused with rule `dispatch-model-override-invalid`.
A let-through entry carries `modelOverride {reason, declared {family, id}, pinned, at}`, built by the server (never caller input; `pinned` is the alias, `at` the server clock), so the override is never silent.
`overrideModel` is ignored, and records nothing, when the families agree or cannot be compared.

### REP-DISP-20 — The model a sub-agent transcript records is compared with the stored entry when the window becomes measurable, and a difference is corrected on the record
- **kind:** req
- **depends:** REP-CORR-6

At the point where the token split is resolved from the sub-agent transcript by `agent_id`, the model id the transcript actually records is read and compared with the model stored on the entry.
A difference is written through the existing corrections mechanism (REP-CORR-6), keeping the superseded `from` and the new `to`, with the reason "measured from the sub-agent transcript"; it is never a silent overwrite, and an entry that already matches yields no correction.
The seqs corrected are listed in the result field `modelCorrectedSeqs`.

### REP-DISP-21 — A model that cannot be verified is accepted as declared and the result says so
- **kind:** req
- **depends:** REP-DISP-19

A role with no agent definition, or an agent definition with no usable `model:` field (absent, or an alias naming no known family), accepts the declaration as before, and the result field `modelVerification` is `{status: "unverified", reason}`; a verified declaration reports `verified` and an overridden one `overridden` (REP-DISP-19).
At transcript time, an entry with no readable transcript, no model field in it, or a model id naming no known family is left untouched and its seq is listed in `modelUnverifiedSeqs`; an entry resolved without an `agent_id` (no exact transcript key) is likewise listed there, so a reader can tell "verified" from "never compared".
Absence of evidence is never a refusal and never a correction.

### REP-DISP-23 — A close whose own clock reads earlier than the entry's started stores a zero-length window instead of refusing
- **kind:** req
- **depends:** REP-DISP-3

When the server closes a dispatch window and its own clock reads earlier than the entry's `started`, the close does not refuse: it stores `ended` equal to `started`.
This applies to every server-side close: the explicit `report_patch_dispatch` with `close: true`, the auto-close at a round boundary, and the `report_finalize` sweep.
Both stamps come from the server's own clock, so such a reading is a backward step of that clock, never a caller error.

### REP-DISP-24 — A clamped window carries a marker holding the measured step, and is not usable for duration statistics
- **kind:** req
- **depends:** REP-DISP-23

An entry closed under REP-DISP-23 carries an additive, optional marker recording the measured step, the number of milliseconds by which the server's clock read earlier than `started`; the marker is absent from every entry closed without a step back.
The marker is set by the server only and is never caller input.
A marked window is not usable for duration statistics, like the other guessed bounds, because its zero length is a clamp and not a measurement.

### REP-DISP-25 — Only a window-order violation produced by the server's own clock is clamped; every other violation stays refused
- **kind:** req
- **depends:** REP-DISP-23

A window whose order is violated by any cause other than the server's own clock reading earlier than `started` is refused with rule `dispatch-window-order`, as before.
The clamp of REP-DISP-23 is not a general tolerance of malformed windows.

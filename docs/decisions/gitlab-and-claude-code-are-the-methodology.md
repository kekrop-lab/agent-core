# Decisions & History — GitLab and Claude Code are part of the methodology, not a pluggable layer

Standalone topic decision record (Task #588), not a companion to one vendored file's own structure —
the same shape `worktree-push-recipe.md` and `tooling-execution-contexts.md` already use for a question
that cuts across the vendored trio rather than living inside one of them. Nothing here is read by any
checker; a stale note here blocks no pipeline. It exists so the question below is answered once, and a
future session (or a future consumer asking "could this run without GitLab, or without Claude Code?")
finds the argument and the rejected alternatives instead of re-deriving or re-litigating them.

## The question

`core/workflow.md`'s own §1 states this trio "binds every role, every session, every tracked change",
and README chapter 1 already tells a reader "you want this if you run Claude Code... against a
GitLab-hosted project" — but stated as a prerequisite, not as an argument. The prerequisite alone invites
a reasonable follow-up question this record exists to close: is that combination load-bearing, or is it
merely the stack this repository happens to have been built against — something a sufficiently motivated
consumer could swap for a different tracker or a different agent harness with no loss?

**The answer: both are load-bearing, on the same underlying reason.** GitLab is not "the tracker we
picked" and Claude Code is not "the harness we picked" — each is the concrete implementation of a
capability the methodology has no other way to get: durable, structured, mechanically-enforced state that
survives a stateless agent session ending.

## The argument — the tracker is the memory bus between stateless agent sessions

An agent session has no memory of its own past the current context window, and this project dispatches a
*fresh* sub-session per role, per round (`core/workflow.md` §11) — there is no process that stays alive
and remembers a Task's history across a `/clear`, a dispatch, or a rework round. Every fact a later round
needs to act correctly has to live somewhere that outlives the session that produced it. GitLab is that
somewhere, and it is not merely a place to write a note — the methodology's own control flow is encoded
in its own structured primitives, not in prose a session has to re-read and re-interpret correctly every
time:

* **Handoff signalling** — `handoff::done`/`handoff::question`/`handoff::answered` (`workflow.md` §3,
  §11) are the durable, board-visible hand-back a dispatched role leaves for the orchestrating session; a
  chat message is lost on outage, a label is not (`coder/SKILL.md` §7 states this explicitly for exactly
  this reason).
* **The status lifecycle** — `status::*` plus the declared `TASK_GRAPH`/`ISSUE_GRAPH` edges (`workflow.md`
  §3) is the only place a Task's current stage is recorded at all; nothing about that stage exists in any
  session's own memory once the session that set it has ended.
* **Review threads** — GitLab-native MR discussions (`workflow.md` §6) are where a Reviewer's/QA's
  findings and a Coder's replies to them persist across however many rework rounds a Task needs; a finding
  raised in round 1 is still there, unresolved until its own author resolves it, for a Coder dispatched
  fresh in round 3 with no other memory of round 1 at all.
* **The execution report** (`kekrop-task-report/1`, `docs/task-report.md`) — the `dispatches[]` array, the mined
  route/timing/review/qa/pipelines/code fields, the adoption entry and follow-ups — is the one place a
  Task's own history (who worked it, how long, how many rounds, what shipped) is recorded as structured,
  later-queryable fact rather than something reconstructed from a session's own fading memory. Everything
  in `docs/decisions/task-close.md`'s own history — the outcome field for a Task that ships a decision
  instead of a diff, the token-split measurement, the dispatch window that is never caller-supplied —
  exists because a fact not captured this way is a fact nobody could recover later; that whole document is
  a record of closing gaps in exactly this memory bus, one at a time.

**Remove the tracker and every one of these collapses to the same failure mode.** A handoff becomes a
message that is lost the instant the session that sent it exits. A status becomes something only the
current session's own memory holds, contradicted by the next session's own guess. A review finding becomes
a comment nobody can prove was ever addressed. An execution report becomes nothing at all — there is no
artifact left to mine `git log` and label-event history into. What remains is exactly the failure mode
README chapter 1 already names as the reason this repository exists in the first place: "written once per
project by hand, those instructions fossilize... nobody can tell which copy is the correct one" — except
one level down, applied to *task state* instead of *instruction text*. A pile of prompt files with no
durable, structured, cross-session state store behind them is not a lighter version of this methodology;
it is the exact problem this methodology was built to stop being.

## The same holds for Claude Code — harness features, not incidental packaging

The identical reasoning applies one layer down, to *how* a role's own behavior is actually bound rather
than merely stated. Three Claude-Code-specific mechanics are load-bearing the same way:

* **Hooks** (`workflow.md` §10, `tooling/hooks/*.cjs`) are what makes a prohibition *mechanism-enforced*
  rather than *load-bearing prose a session might skip*. `docs/decisions/prohibition-mechanism-audit.md`
  measured this directly, sentence by sentence, across five vendored surfaces: a majority of the
  tracker-mutation and role-authority prohibitions are **MECH** (a hook or the MCP server's own
  `ROLE_TOOL_MATRIX` genuinely refuses the forbidden act), and the load-bearing-prose rows that remain are
  the ones a mechanism structurally cannot reach (a content-quality judgment, a timing discretion) — not
  evidence that the mechanism layer is optional set-dressing on top of prose that would work alone. Strip
  the hooks and every one of those **MECH** rows reverts to prose an agent could, in principle, ignore.
* **The dispatch mechanic** (`workflow.md` §11 "Mechanic") is what makes "stateless session, durable
  tracker state" true in the first place — but the shape is: a fresh sub-session at a Task's first
  dispatch; **resuming that same sub-session across the Task's own later rounds is the norm, preferred
  over a fresh dispatch per round**, for a measured economic reason (§11 point 2 — a resumed round costs
  tens of thousands of tokens, a fresh one an order of magnitude more, paying the full role-load/auth cost
  again every round); a fresh sub-session is the documented **fallback**, reached only when resuming is
  genuinely impossible (the prior process is gone, or the harness offers no way to resume it — §11 point
  3), never a default chosen out of caution. A resumed round's own memory of its earlier rounds on that
  SAME Task is real, and §11 names it as a cost, not a guarantee: **anchoring** — a resumed agent can
  defend a position it already argued, moving only under successive outside pressure rather than
  re-deriving its own answer — is a risk precisely *because* that memory persists. What stays genuinely,
  structurally memory-less is everything **outside** one Task's own resumed chain: a separate dispatch, a
  different role, a different Task's own sub-session shares no memory with any other — each one inherits
  only its own prior turn, never another sub-session's and never the orchestrating Architect's own context
  (§11 point 1, unconditional). That is where the memory-bus argument above actually holds: nothing about
  a resumed round's own recollection of its earlier rounds helps a Reviewer see a Coder's own reasoning, or
  helps round 3 of a DIFFERENT Task see anything about this one — the tracker is the only channel any of
  those actually have. Without the dispatch mechanic's own hard boundary between sub-sessions, "the tracker
  is the memory bus" would be an aspiration with no forcing function behind it.
* **One-role-per-session** (`manifesto.md` §8, `session-hygiene.cjs`) is what keeps the roles' own
  authority boundaries (§3's Architect-only tracker mutation, §5's Coder/Reviewer/QA split) from being a
  single session's own unenforced self-discipline. The session-hygiene hook denies a `Skill` call the
  instant a transcript already carries a different role's banner — a session cannot casually become a
  second role mid-conversation and inherit both roles' combined capability.

None of these three is packaging around a portable idea that would work identically under a different
harness with no loss. Each is the concrete mechanism a specific paragraph of the methodology depends on to
be true rather than merely asserted.

## What was rejected

1. **A GitLab-less "trial mode"** — run the workflow against a plain markdown TODO file, a generic local
   issue list, or any tracker-optional record-keeping, with GitLab relegated to an optional add-on for a
   consumer not ready to commit to it. **Rejected.** A trial mode would have to answer, honestly, what
   replaces the memory bus for the duration of the trial — and the honest answer is "nothing does": a
   markdown file has no handoff signal a lost session can recover, no declared status graph a tool can
   validate a transition against, no review-thread identity a later round can resolve, no execution report
   a release checklist can mine. The trial would not exercise a lighter version of this methodology; it
   would exercise the exact fossilizing-prompt-file failure mode chapter 1 already names as the reason
   agent-core exists, wearing this repository's own vocabulary on top. A "trial" that silently reproduces
   the problem being solved is not a real onramp — it teaches the wrong lesson before a consumer ever sees
   the real one.
2. **A pluggable-tracker abstraction** — an interface layer swappable between GitLab, GitHub Issues, Jira,
   Linear, or a bespoke store, so the methodology's own text would name "the tracker" generically and a
   consumer could plug in whichever one it already has. **Rejected**, on the same grounds
   `docs/decisions/workflow.md` §3 already used to withdraw a different claimed capability (Issue/Task
   deletion) that turned out to cost more than it bought: this project's actual tracker surface is not a
   thin CRUD layer that any tracker could equally answer. `mcp-gitlab-*`'s own tool family encodes real
   GitLab-specific behavior no generic abstraction could paper over without losing exactly the guarantees
   §"The argument" above depends on — a coupled status-transition request that leaves no window with two
   labels or none (`status_transition`), a label family a structural guard refuses to let any execution
   role touch at all (`ROLE_TOOL_MATRIX`'s default-deny), an MR merge gate that reads unresolved-thread
   counts directly rather than trusting a possibly-misconfigured `blocking_discussions_resolved` flag
   (`mr_merge`), resource-label-event history a mining tool reads back to reconstruct exact timing after
   the fact. An abstraction wide enough to also fit Jira's or Linear's own data model would have to drop to
   the narrowest common denominator across all of them — plausibly nothing stronger than "create an item,
   set a free-text status field" — which is precisely the shape that cannot mechanically enforce any of the
   **MECH** rows `prohibition-mechanism-audit.md` measured. The abstraction would not make the methodology
   portable across trackers; it would quietly demote every mechanism-enforced guarantee back to load-bearing
   prose for every tracker that isn't GitLab, while still claiming the same contract. That is a worse
   outcome than simply stating the dependency honestly, which is what this record and the README paragraph
   it accompanies do instead.

Neither rejection is a claim that GitLab or Claude Code are uniquely perfect tools nobody could ever
replace in principle — only that replacing either one is a different, larger undertaking than "make it
pluggable" or "add a lighter trial mode" suggests, because the thing being replaced is not incidental
packaging but the actual mechanism several load-bearing guarantees are built on. A future project that
genuinely needs a different tracker or harness is choosing to build a different methodology, informed by
this one, not swapping a dependency out of this one.

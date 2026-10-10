### PROC-PLATFORM-1 — GitLab and Claude Code are load-bearing parts of the methodology, not a pluggable choice
- **kind:** info

Each is the concrete implementation of a capability the methodology has no other way to get: durable, structured, mechanically enforced state that survives a stateless agent session ending.
They are stated as a prerequisite in the README; this is the argument for why they cannot be swapped for a different tracker or harness with no loss.

### PROC-PLATFORM-2 — The tracker is the memory bus between stateless agent sessions
- **kind:** info

An agent session has no memory past its context window, and each role runs in its own sub-session, so every fact a later round needs must live somewhere that outlives the session that produced it.
GitLab holds it in structured primitives rather than prose that a session must re-interpret: the handoff labels `handoff::done`, `handoff::question` and `handoff::answered` (a chat message is lost on outage, a label is not), and the `status::*` lifecycle with its declared transition graph, which is the only place a Task's stage is recorded.

### PROC-PLATFORM-3 — Review threads and the execution report persist what no session remembers
- **kind:** info
- **depends:** REP-SCHEMA-15

GitLab-native MR discussions keep a Reviewer's findings and the Coder's replies across any number of rework rounds: a finding from round 1 is still there, unresolved until its author resolves it, for a Coder dispatched fresh in round 3.
The execution report (`kekrop-task-report/1`) is the one place where a Task's own history (who worked it, how long, how many rounds, what shipped) is recorded as later-queryable fact. Fields such as the `outcome` of a Task that ships a decision (REP-SCHEMA-15) exist because a fact not captured there cannot be recovered later.

### PROC-PLATFORM-4 — Without the tracker each cross-session guarantee collapses to the same failure
- **kind:** info

A handoff becomes a message lost when its sender exits, a status becomes something only the current session holds and the next one contradicts, a review finding becomes a comment nobody can prove was addressed, and an execution report has nothing left to be mined from.
What remains is the fossilizing-prompt-file failure the README names as the reason this repository exists, applied to task state instead of instruction text.

### PROC-PLATFORM-5 — Hooks make a prohibition mechanism-enforced instead of prose a session might skip
- **kind:** info

The prohibition-mechanism audit measured sentence by sentence across the vendored surfaces: a majority of the tracker-mutation and role-authority prohibitions are enforced by a hook or by the MCP server's own `ROLE_TOOL_MATRIX`, and the rows left as prose are those that no mechanism can reach (a content-quality judgment, a timing discretion).
Without the hooks every enforced row reverts to prose an agent could ignore.

### PROC-PLATFORM-6 — Resuming a Task's sub-session is the norm, a fresh one is the fallback, and only the tracker crosses sub-sessions
- **kind:** info

Resuming the same sub-session across a Task's later rounds is preferred because a fresh dispatch pays the full role-load cost again; a fresh sub-session is used only when resuming is impossible.
A resumed round remembers its earlier rounds on that Task, which carries the risk of anchoring (defending a position already argued). Everything outside one Task's resumed chain is memory-less: a different role or a different Task's sub-session inherits neither another sub-session's nor the Architect's context, so the tracker is the only channel between them.

### PROC-PLATFORM-7 — One role per session is enforced by session-hygiene.cjs
- **kind:** info

The hook denies a `Skill` call once the transcript already carries a different role's banner, so a session cannot become a second role mid-conversation and inherit both roles' capabilities. Without it the authority split between the Architect's tracker mutation and the Coder, Reviewer and QA roles would rest on one session's self-discipline.

### PROC-PLATFORM-8 — The workflow has no GitLab-less trial mode
- **kind:** info

Running the workflow against a markdown TODO file or a generic local list has nothing to replace the memory bus: no handoff signal a lost session can recover, no status graph to validate a transition against, no review-thread identity to resolve, no execution report to mine.
A trial would reproduce the fossilizing-prompt-file failure under this repository's vocabulary and teach the wrong lesson before a consumer sees the real one.

### PROC-PLATFORM-9 — The workflow has no pluggable-tracker abstraction
- **kind:** info

The tracker surface is not thin CRUD. `mcp-gitlab-*` encodes GitLab-specific behaviour: a coupled status transition that leaves no window with two labels or none (`status_transition`), a label family that no execution role may touch (default-deny in `ROLE_TOOL_MATRIX`), a merge gate that counts unresolved threads directly instead of trusting `blocking_discussions_resolved` (`mr_merge`), and label-event history read back to reconstruct timing.
An abstraction wide enough for Jira or Linear would shrink to "create an item, set a free-text status" and demote every mechanism-enforced guarantee to prose, while claiming the same contract; the dependency is stated honestly instead.

### PROC-PLATFORM-10 — Replacing GitLab or Claude Code means building a different methodology
- **kind:** info

Neither the absence of a trial mode nor of a tracker abstraction claims that either tool is irreplaceable in principle. The thing being replaced is the mechanism several load-bearing guarantees stand on, so a project that needs another tracker or harness is choosing to build a different methodology informed by this one, not swapping a dependency out of it.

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

### PROC-PLATFORM-6 — A later round resumes its sub-session up to 300k tokens of history and takes a fresh one above that
- **kind:** info
- **depends:** REP-DISP-18, REP-TOKEN-21, REP-TOKEN-22

A later round of a Task goes to its existing sub-session while that one's history (REP-TOKEN-21) is at most 300k tokens, and to a fresh one above that, because a resumed agent reads its whole history again at every call. A history that cannot be measured: resume (REP-TOKEN-22). A round that only merges the default branch always goes to a fresh one, as does any round when resuming is impossible. The Reviewer follows the same rule, and no tool refuses a round because of it.
A fresh later round is a `rework` entry with the new agent id; the rework cap counts it like any other, and `mergeOnly` keeps its meaning (REP-DISP-18).
A resumed round remembers its earlier rounds, which carries the risk of anchoring (defending a position already argued). Everything else is memory-less: a sub-session inherits neither another one's nor the Architect's context, so the tracker and the dispatch prompt are the only channels between them.

### PROC-PLATFORM-17 — Later rounds are most of the sub-session cost and grow dearer with the history
- **kind:** info
- **depends:** PROC-PLATFORM-6, SCR-18

Over the local sub-session transcripts of three projects (Coder, Tech-Writer, Reviewer, DevOps; 850, 147 and 1190 files), cost in plain-input units (SCR-18); how the usage limit counts is not known. Values are per project, in one order.
Share of the cost of all sub-sessions: later rounds 51, 51, 74 %; later rounds starting above 400k of history 13, 17, 43 %.
Coder median, first round: 1200k, 2560k, 469k. Later round starting at 100k to 200k: 439k, 390k, 388k; 200k to 400k: 888k, 1323k, 880k; above 400k: 1567k, 2499k, 1863k.
Coder, one call, history below 100k / above 400k: 22k/103k, 23k/112k, 25k/122k.
Merge-only rounds in one project: 135k fresh (26 rounds), 480k resumed (161); not chosen at random, so a hint and no proof. All of them are 3 to 4 % of the cost.

### PROC-PLATFORM-18 — A fresh sub-session is given the Task, the branch, the merge request and the notes of the rounds before
- **kind:** info
- **depends:** MCP-STAT-22, PROC-PLATFORM-6, REP-TOKEN-23

The dispatch prompt of a fresh sub-session that takes over a later round names the Task, the branch, the merge request with its open threads, and the notes of the earlier rounds, which the Architect passes on literally. The fresh one reads the facts and the diff itself.
That prompt carries a line starting `Rework round N:`, N being the round's number, by which the measurement knows a later round done fresh (REP-TOKEN-23); the prompt of a merge-only round carries the word `merge-only`.
A role ends each round with its notes: what it decided and why, and what it tried and dropped, a few lines, none when there is nothing (MCP-STAT-22). They are written in the round itself, while its history is still cached: an old sub-session is not woken only for them, which would cost what the rule of PROC-PLATFORM-6 saves.

### PROC-PLATFORM-19 — A fresh sub-session works on the Task branch without losing unpushed work of the old worktree
- **kind:** info
- **depends:** PROC-PLATFORM-6

The old sub-session's worktree may still hold the branch or unpushed work, and the harness refuses an isolated sub-session a git command run in another worktree. So before it spawns a fresh one, the Architect, who is not isolated, looks at the old worktree: its uncommitted and untracked files and the commits its branch holds beyond the remote Task branch. With anything there, the Architect has the old sub-session push it, or saves it, before the fresh one starts.
The fresh one does only what works from its own worktree: it starts from the remote Task branch on a local branch of its own and pushes `HEAD` to the Task branch. Nothing removes or resets the old worktree, so nothing unpushed there is lost.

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

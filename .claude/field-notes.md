<!-- VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core -->
# Field Notes — GitLab, Git & Claude Code Mechanics

Portable, cross-stack mechanics for this GitLab + git + Claude Code toolchain — not project facts.
A role reaches GitLab one of two ways, never a third improvised one: through the MCP server
(`tooling/mcp-gitlab/`, `docs/mcp-gitlab.md`) for anything it composes itself, or by running one of a
project's own small, explicitly declared set of scripts that reach GitLab on their own account
(`docs/mcp-gitlab.md`'s threat-model paragraph; which scripts, and their credential boundary, a
project's own `project_params.md`, "Release & versioning"). A role never hand-assembles a
`glab`/`curl`/GraphQL call itself, and an operation neither the MCP nor a declared script covers is an
escalation (each role's own identity fail-stop step), never grounds to assemble one anyway. **Before
treating a tool's absence from the prompt as that escalation, measure the
channel first — see `health`'s description.** This file is reference material for these mechanics.

Project facts (hosts, project ids, label ids, module names) never belong here — they live in each
consumer's own docs.

**§4 and §5 are deliberately absent, not renumbered: sections are referenced by number.** The retired
`glab`/shell recipes live in `docs/gitlab-field-lessons.md`, a frozen file no agent loads.

## 1. GitLab work items (Issues/Tasks)

What GitLab itself does to history that already exists is the one consequence no tool can ever close
(the retired mechanics are in `docs/gitlab-field-lessons.md`):

* **Deleting a project label anonymizes its entire history — renaming it rewrites that history live.**
  A label's `resource_label_events` rows survive the label's own deletion, but each row's `label` object
  becomes `null`: the name is gone from every past add/remove event, so anything that mines history by
  matching on label name silently stops finding those events. The reference is live, not a snapshot, so
  renaming a label likewise changes what its historical events display, retroactively. Verified
  empirically on this GitLab CE instance.

## 2. Non-ASCII / multiline content

## 3. Windows/PowerShell CLI quoting & encoding traps

## 6. `glab`/token/identity discipline

The MCP server and a project's declared script channel each hold their own credential; a role never
types a `GITLAB_TOKEN` export or a `glab` invocation. What remains here is behavioural — it binds a
human at a terminal, an escape-hatch shell script, and the orchestrating session's own occasional
`glab` use alike:

* **A permission floor is an escalation, not grounds to borrow a stronger identity.** Hitting a
  platform-level wall an execution identity's project role does not clear (CI/CD variables is the
  measured case) means the role escalates exactly as it would for any other ambiguity — it never reaches
  for another role's token or a shared/ambient credential instead.

## 7. Git identity & workdir isolation across parallel/dispatched sessions

* **Never put the token on the `git push` command line, in ANY form — not a bare credentialed URL
  (`git push http://<user>:<token>@<host>/<path>.git <branch>`), and not a `pushurl` carrying it either
  (`git -c remote.origin.pushurl='http://<user>:<token>@<host>/<path>.git' push origin <branch>`).**
  Either form puts the literal token in the session transcript and in the machine's process list,
  where any other process on the host can read it (`ps`) — and the bare-URL form has a second, older
  defect on top: it sends the commits but does not update the `origin/<branch>` remote-tracking ref,
  since no named remote maps an anonymous URL, so `git status -sb` keeps reporting `[ahead N]` after a
  successful push. Route the push through a **read-only git credential helper**
  (`tooling/git-credential-agent.sh`) instead: it answers git's own `get` protocol on stdin/stdout by
  reading the acting role's PAT file directly, and refuses `store`/`erase` outright (it is a view onto
  an existing secret, never a credential manager) — the token never appears as a command-line argument
  anywhere, on this process or its parent, because it is read from a file, not passed as one. The exact
  command (a `-c credential.helper=` reset, then a `-c credential.helper='!...'` entry naming the PAT
  file) is printed by `push-credential-guard.cjs`'s refusal of any push that lacks it; it still pushes
  through the named `origin` remote (tracking ref updates, status reads clean) while writing nothing to
  `.git/config`, since the `-c` values live only for that one process. The helper also refuses to answer for any host other than the
  one it was invoked for, so a `credential.helper` entry that ends up applying more broadly than
  intended can never leak the token to an unrelated remote.
* **A token never goes on any command line (argv) — not `git`'s, not `curl`'s, not any other binary's.** A
  token readable via a process listing (`ps`) or landing in a log line is exposed whichever command word
  carries it; it is read from a file or fed on stdin instead.
* **More than one repo-writing session sharing a single (non-worktree) working copy will collide** —
  the checked-out branch and uncommitted edits of one session can be clobbered by another. This is why
  isolation now defaults to every dispatch, not only a concurrent one (`workflow.md` §11): a solo
  dispatch isolated in its own worktree can never hit this collision, and the Architect no longer has to
  correctly judge "is this one concurrent?" on every dispatch to avoid it. This applies to any orchestrating session's own git operations too — don't switch
  branches or stash in a shared working copy while a dispatched session is actively using it.
* **A role dispatched into a linked worktree needs no PAT file copied into it — it resolves the secrets
  directory itself, from `git`, instead of assuming a worktree-local copy.** `git rev-parse
  --path-format=absolute --git-common-dir` names the SAME `.git` directory from the main checkout and
  from every worktree linked to it alike (verified empirically: it equals `--git-dir` in the main
  checkout, and still resolves to the main checkout's own `.git` — never the worktree's private
  `.git/worktrees/<name>` administrative area — from a linked one), so its parent is always the main
  checkout's own root. How to run it and spell the resulting path is not restated here: the push guard's
  refusal (`push-credential-guard.cjs`) prints it together with the complete push command. What the
  refusal cannot carry is the reason it is a standalone command with a literal result: a harness-level
  worktree-isolation sandbox, a layer distinct from anything under this project's own `tooling/hooks/`,
  refuses ANY command that nests a `git` invocation inside a substitution from a dispatched worktree —
  EVEN a bare, standalone `SECRETS_DIR="$(dirname "$(git rev-parse --path-format=absolute
  --git-common-dir)")/.claude/secrets/gitlab"` assignment with no push anywhere in the same command,
  denied with "this command names git in a form too complex to verify that it stays inside the
  worktree" — verified empirically, from inside an actual dispatched worktree
  (`docs/decisions/worktree-push-recipe.md`'s "Sandbox behaviour" section records the exact forms tried).
  A GitLab MCP server built on this project's own `tooling/mcp-gitlab/` conventions resolves the
  identical fallback automatically on the READ side (its own `createClient()`), so nothing needs to be
  composed by hand there at all — the shell/`git` side is the one a role still composes by hand, for
  `git push` and (where no MCP server is adopted at all) for `glab`.
* **The secrets path appears only inside a `git` command, as a literal, never through a variable.** The
  fence exempts a `git`/`glab`-headed command wholesale and cannot see through shell-variable expansion, so
  a variable form (e.g. a standalone `cat "$SECRETS_DIR/x.pat"`) is invisible to it and would print the
  token: this is discipline, not fence coverage.
* **A linked worktree is a fresh checkout: git-ignored files (the local agent config, credentials) are NOT
  in it.** A `.worktreeinclude` (format: `docs/reference.md`) is the fix; a project without one must copy the git-ignored
  files its dispatched roles read into the worktree before dispatching (which files: `project_params.md`).
  The PAT is the exception — a role resolves it itself, from `git`, and `.claude/secrets/` is never
  listed in a `.worktreeinclude`.
* **Under `isolation: "worktree"`, a dispatched role's worktree may be checked out on a placeholder
  branch of the harness's own naming (e.g. `worktree-agent-<id>`), never on the Task branch itself.**
  This is not a defect of the dispatch mechanism — it is the only outcome available to it against a
  general git constraint that has nothing to do with GitLab, this project, or any particular harness:
  `git worktree add <path> <branch>` refuses outright, unconditionally, whenever `<branch>` is already
  checked out in ANY other worktree of the same repository, whoever created it. Verified empirically:
  `git worktree add <scratch-path> <branch-checked-out-elsewhere>` fails with `fatal: '<branch>' is
  already used by worktree at '<path>'` (exit 128) and registers nothing — the attempt is a clean
  no-op, not a partial worktree left behind to clean up (`git worktree list` shows no trace of it
  afterward). The collision this project actually hits is a rework round dispatched while an earlier
  round's own worktree for the SAME Task is still sitting there holding the Task branch — but the
  constraint itself is general: it fires identically for any two worktrees contending for one branch
  name, on any project, under any harness that calls `git worktree add` this way; a harness could only
  avoid the symptom by never reusing the Task branch name for the worktree it hands out, which is
  exactly the placeholder-branch behaviour being described.
  The recipe for working from such a worktree reaches the role as a hint after its first git command
  there (`after-command-hints.cjs`) and in the push guard's refusal. Reaching into the other worktree
  is never the answer: `git checkout <task-branch>` hits the identical refusal, and moving a branch's
  checkout needs the holding worktree removed, which is not this role's decision.
* **Cleanup: a finished sub-session's worktree is the Architect's own step, at close — one call of
  `tooling/task-cleanup.sh <task-branch>`** (`workflow.md` §4 states what it does and when it stops).
  It is deliberately not a background sweep: only the session closing a Task knows its sub-session is
  finished and not about to be reused for a rework round in place, and no `git worktree list` field
  (`locked` included, next bullet) stands in for that. The directory and the placeholder branch under it
  are two separate objects; the script removes both.
* **`locked` in `git worktree list --porcelain` does NOT reliably track a sub-session's liveness —
  measured directly against a live dispatched worktree, not assumed from the harness's own
  documentation, which says nothing about the annotation's lifecycle at all. It fails in BOTH
  directions, not one — neither a `locked` reading nor its absence is a safe signal.**
  * **False negative:** two currently-dispatched worktrees, both genuinely live at the moment of the
    read, DID carry `locked claude agent agent-<id> (pid <n>)` — but the recorded `pid` was IDENTICAL
    across both, because a dispatched sub-session runs inside the same OS process as its own top-level
    launch, never a distinct child process of its own; the pid in
    the reason string therefore cannot distinguish one sub-session's liveness from another's, even
    where both happen to be locked. A THIRD worktree, holding a Task still genuinely open at
    `status::impl` with no `handoff::done` yet — i.e. an actively in-progress dispatch, not a finished
    one — carried **no `locked` annotation at all** at the same read: an actively-worked worktree can be
    observed unlocked.
  * **False positive, measured separately at a different, already-closed Task's own worktree
    cleanup:** a worktree whose Coder sub-session had already returned and whose Task had already
    closed — verified clean (`git status --porcelain` empty) and landed (HEAD `256bbf4` an ancestor of
    `master`), a genuinely finished worktree by every other measure — still carried `locked claude
    agent agent-a0e284a0941cd1dc8 (pid 27032)`, and `git worktree remove` refused outright: `fatal:
    cannot remove a locked working tree, lock reason: claude agent agent-a0e284a0941cd1dc8 (pid
    27032)`. That single reading, taken at Task-close time, is all the measurement supports: the lock
    persisted long enough to refuse that one removal attempt — no
    claim here about how long a confirmed-finished worktree stays `locked` in general (the harness has
    separately been observed clearing worktrees on its own, below).
  Together these falsify "locked tracks liveness" in either reading: its absence does not mean finished
  (false negative, above), and its presence does not mean still running (false positive, above).
  **Consequence: `locked` must never be read as, or substituted for, "this worktree's sub-session is
  confirmed finished"** — that fact is only the closing session's own tracker knowledge (`handoff::done`
  observed, work pushed). A `locked` worktree that is otherwise removable still refuses `git worktree
  remove`: `task-cleanup.sh` leaves it in place and reports it, since the harness has been observed
  clearing such worktrees itself. A future change reaching for `locked` as a mechanical liveness proxy
  needs a stronger measurement than this one, not a re-reading of the same data.
* **"Uncommitted changes" is not always real work — a worktree can come back `MM` (modified in both
  index and worktree) under `git status --porcelain` with zero actual changed lines, whatever produced
  that state.** Measured directly: two orphaned worktrees each showed several files in `MM` state while
  `git diff HEAD` in both was empty, 0 bytes; the mechanism was not established. `git diff HEAD` says
  nothing about **untracked** files (`??` lines), a separate condition. `task-cleanup.sh` encodes the
  rule: an empty `git diff HEAD` with no `??` line is removed with `--force` (nothing to lose); a
  non-empty diff is saved to a patch file outside the worktree and the script STOPs; any untracked file
  is a STOP too.
* **No manual `git worktree add` fallback is offered for a harness that does not support
  `isolation: "worktree"` — measured, not a preference.** An unnamed manual path left every session
  that reached it free to invent its own directory: four different naming schemes turned up under one
  `C:\dev` tree (`agent-core-worktrees`, `agent-core-wt`, `dnd-helper-back-wt`,
  `dnd-helper-back.worktrees`) against the single uniform, harness-managed `.claude/worktrees/<name>/`
  default. A hand-created worktree also falls outside the harness's own automatic sweep, which clears
  only the worktrees it created itself — so the manual path silently disabled cleanup on top of
  scattering directories. A harness genuinely lacking the parameter is therefore an escalation to the
  user (`manifesto.md` §3, `architect/SKILL.md` §6), never an improvised worktree path of your own.

## 8. Commit-message mechanics (Bash tool)

* **Pass the message from a real file: `git commit -F <file>`** (same for `--amend -F <file>` /
  `git merge -F <file>`). The commit-message hook refuses a PowerShell-style here-string, `-F -` and a
  non-English message, and its refusal text says so. Verify with `git log -1 --format=%s` before pushing —
  the only moment a wrong subject is still cheap to fix, since a pushed commit needs an amend plus a
  force-push, which is its own gated action.

## 9. CI-wait & notification discipline

* **A wake-up needs either a blocking call that returns, or a process whose exit is the event — reading
  a status inside a turn never waits for anything on its own.** `pipeline_get` answers instantly from
  whatever state the pipeline is in right now — it spends a round trip, never a wait. Reporting "running"
  from a read like that and then simply ending the turn schedules nothing to speak next; the session goes
  silent until a human happens to look, which is the exact incident this whole discipline traces back to.
  Arranging an actual wake-up is a distinct, deliberate step, and it takes one of three shapes — reach for
  the one that matches what is actually being done, never invent a fourth:
  * **`mr_merge`, repeat-called, for the merge loop — nothing else belongs in that loop, and if you are
    about to merge, this is the tool, never a wait.** It waits on its own legs (its description states
    how).
  * **`pipeline_wait`, for a wait where no merge is wanted at all** — a release branch watched for
    expensive-tier findings, a tag pipeline, someone else's pipeline. It is never inserted between
    `mr_merge` calls — `mr_merge` already waits on its own legs internally.
  * **The background process (`tooling/pipeline-wait.sh`), whose EXIT is the wake-up event — the
    orchestrating session's own tool, never a dispatched execution role's, and never at the end of a
    turn** (`workflow.md` §11 owns the rule and its scope). For when the agent wants to keep working
    while it waits (dispatching, filing, reading — the ordinary case in `workflow.md` §11's round loop,
    where something else is almost always already in flight), and for any wait longer than
    `pipeline_wait`'s own per-call ceiling can reach — a session that stays alive after starting it, not
    one about to hand off. `manual`/`blocked` is its own exit code there too (5), distinct from success
    (0), failure (1) and timeout (2) — the identical third answer, in the one shape a background script
    can carry it.
* **Arranging the wake-up is the agent's own duty; nothing mechanical catches an agent that skips it.** A
  hook sees the tool calls that happen, never the one that does not, and a `git push` is a shell command,
  not a tool, so none of the three forms above attaches to it. The obligation sits on the next-step tools
  (merge, hand off, tag) that nobody waits for a pipeline without. Why this is not built as a hook:
  `docs/decisions/field-notes.md` §9.
* **Lead any pipeline-related message with an explicit status marker** (e.g. "running" / "green" /
  "red: job X failed") and the live pipeline/MR URL, so the human can watch independently rather than
  waiting on a silent poll.
* **Re-read the tracker/pipeline state on every wake, not from session memory** — it is the source of
  truth, and a long wait may span compaction or an interleaved message.
* **A push/desktop notification signaling "done" or "parked" is the LAST action of a turn** — after
  every follow-up step (report text, cleanup) is already complete, never before. A notification that
  fires before the work it announces is actually finished defeats its own purpose.

## 10. Git-Bash `find /` on a Windows host — unbounded registry walk, orphaned handles

* **Never run an unscoped `find /` (or any filesystem-root walk) from Git-Bash on a Windows host.** It
  walks the live registry mount and leaves orphaned `find.exe` processes holding tens of millions of
  handles; `bash-host-guard.cjs` denies it. Scope the search to the project path. The measured incident
  and the manual cleanup diagnostic for a human: `docs/decisions/field-notes.md` §10.

## 11. MCP server approval for a dispatched sub-session

Setup-time material, moved out of the per-session instructions: the two approval gates (workspace trust,
server pre-approval) and how a dispatched sub-session inherits them are `docs/mcp-gitlab.md` "Approval";
`bootstrap.sh` writes the pre-approval half itself, `/onboard` checks the connection.

## 12. Session-start loading: MCP server, hooks, settings

A running session loads the MCP server, the hooks and `settings.json` once, at its own start. A sync
that changes any of them prints the restart notice itself (`tooling/apply.sh`, and the bump-MR
description) — nothing to remember here.

* **Hook and MCP authors:** when an edit to a hook, `settings.json` or the MCP server takes effect, and how to
  prove a just-edited hook's verdict: `docs/tooling-authoring.md` §3 (a maintainer's page of this repository,
  not shipped to consumers).

## 13. Ad-hoc verification & scratch output

**Not GitLab-specific, not a shell-quoting/encoding trap — a distinct topic of its own, not a fit for
any of §1-§12 above.** It is about WHERE a manual, uncommitted check leaves its files, on any project,
any OS, any tool.

* **An ad-hoc verification (a manual reproduction, a one-off diagnostic run — anything that is not a
  committed test or script) writes its scratch output OUTSIDE the repository working tree, never
  straight into the checkout.** Use a `mktemp -d` (or platform equivalent) or the session's own
  scratchpad directory. A project's `.gitignore`, and any redaction/retention a project has built for
  its OWN diagnostic tooling, cover known, declared paths — not wherever a manual run happens to point
  an output flag this time; a file dropped in the tree by hand sits outside both until someone notices
  and removes it by hand. **A run that can itself produce a process diagnostic/report dump (e.g. Node's
  `--report-on-fatalerror`) additionally passes every redaction flag the tool offers for it (e.g.
  `--report-exclude-env`)** — such a report otherwise captures the full process environment, secrets
  included, in plaintext, which is exactly what the flag exists to prevent.

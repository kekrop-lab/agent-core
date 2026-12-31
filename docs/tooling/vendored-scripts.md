### TLS-1 — `tooling/apply.sh` refuses a bad layer set, checks the staged tree and reports notes and restarts beyond the branch-and-commit contract
- **kind:** req
- **depends:** VEN-SYNC-2, VEN-SYNC-3, VEN-SYNC-22, VEN-SYNC-27

Classified vendoring-engine, called from a trampoline or by hand, with `--target`, `--tag`, `--layers` or `AGENT_CORE_LAYERS`, `--source`, `--source-url`. Branch, clean tree, delegation and the no-push rule are VEN-SYNC-2 and VEN-SYNC-3.
It refuses, before any write, a layer set that is malformed (charset, empty entries, glob characters) or names a layer the tag does not ship. It runs the drift guard on the staged tree, so a new vendored file does not fail it. After the commit it prints the adoption notes of the version range between `ADOPTION_NOTES_BEGIN_MARKER` and `ADOPTION_NOTES_END_MARKER` (nothing on a first vendor or an unchanged pin); a note containing a marker line is replaced by an OMITTED placeholder, detail on stderr.
When the commit changed a loaded MCP server, hook, `settings.json` or `.mcp.json` file it prints a restart notice between `RESTART_NOTICE_BEGIN_MARKER` and `RESTART_NOTICE_END_MARKER`. An up-to-date target exits silently, except for a VEN-SYNC-22 report.

### TLS-2 — `tooling/deep-equal.cjs` is the by-value JSON comparison library of the settings and `.mcp.json` merge steps
- **kind:** info

Classified vendoring-engine, never run on its own. `bootstrap.sh`'s `wire_settings_json` and `wire_mcp_json` require the copy it vendored earlier in the same run to decide whether a merge changed anything, comparing the merged object with the file's original parsed value (order-independent, plain JSON only), so a hand-formatted but equivalent file survives a re-run untouched. A failed `require` is a defect of the vendoring and fails loudly, never a soft skip.

### TLS-3 — `tooling/check-hooks-wired.cjs` proves that every hook path in `.claude/settings.json` exists and every hook file is reachable from it
- **kind:** req

CI job `check-hooks-wired` (and the `revendor-rehearsal` job on the vendored copy); run from the repository root. It JSON-parses `.claude/settings.json`, collects every `command` string anywhere in it, and reads the `.claude/tooling/hooks/` (vendored) and bare `tooling/hooks/` (source) anchors. Options `--hooks-dir`, `--source-hooks-dir`.
Findings, exit 1: `missing_on_disk` (a referenced hook file does not exist) and `orphan_on_disk` (a file on disk that no command reaches, directly or through a same-directory `require`). When any command uses the source anchor, the source tree is the one checked in both directions and the vendored tree is not orphan-checked. A malformed settings file is a hard error. Exit 0 and an `OK` line otherwise.

### TLS-4 — `tooling/check-shared-checkout.sh` reports whether the shared main checkout is on the default branch and clean
- **kind:** req

Agent-facing, run by the Architect at the round loop's critical section; read-only, never CI. `sh tooling/check-shared-checkout.sh <default-branch> [<checkout-path>]`. A registered linked worktree shown as an untracked entry is not dirt (matched exactly against `git worktree list`, never by path prefix); any other untracked or modified path is.
Exit 0 and one `OK:` line, or exit 1 and one `ERROR:` line naming the first failing check, in the order: not a git checkout, detached HEAD, on a branch other than the default, dirty tree. A wrong argument count prints the usage and exits 1.

### TLS-5 — `tooling/check-status-transitions.cjs` audits a Task's label events against the status graph
- **kind:** req

Agent-facing, run by the Architect by hand, wired into no CI job; read-only and offline. `node tooling/check-status-transitions.cjs [file]` reads a `resource_label_events` JSON array from the file or stdin and holds the `ALLOWED_TRANSITIONS` table that `policy.cjs` binds to.
Findings, one TAB-separated `FOUND:` line each in event order, exit 1: `illegal_transition` (a status added from a stage the table does not allow; a resume from the park is checked against the stage parked from, and an unknown parked-from stage is never a violation), `overlap` (two or more `status::*` labels at once), `handoff_without_advance` (`handoff::done` or `handoff::answered` removed with no status event in the same action). No findings: one `OK:` line, exit 0.

### TLS-6 — `tooling/dispatch-token-journal.cjs` builds, appends and reads the local dispatch-token journal
- **kind:** info

Classified agent-facing library, no CLI. Used by the `SubagentStop` hook `subagent-token-journal.cjs` (writes one line per finished dispatch) and by `report_finalize` (reads it before falling back to the transcript). Exports `journalPathForTranscript` (a journal beside the project's sessions, derived from the transcript path three directories up, never from `cwd`), `parseDispatchLabel`, `mineTranscriptUsage`, `deriveRoundUsage`, `buildJournalEntry`, `appendJournalLine` and `readJournalEntries`.
Each line carries the five measured token numbers themselves, not only the transcript path, because Claude Code prunes transcripts after about 30 days. It is the only place a journal line is built or parsed.

### TLS-7 — `tooling/git-credential-agent.sh` answers git's credential protocol from a role's PAT file
- **kind:** req
- **depends:** TOOL-CRED-5

Agent-facing; git invokes it as the `credential.helper` the provisioning script writes (TOOL-CRED-5), never CI. Input is git's `key=value` lines on stdin. Only `get` is answered, for exactly the expected host, with the token (CR and LF stripped) on stdout; the token is never an argument. `store`/`erase` exit 0 silently.
Two shapes: `<expected-host> <pat-file> <op>` reads the named file; `<expected-host> --by-user <secrets-dir> <op>` reads `<secrets-dir>/<user>.pat` for git's `username=` line, else `<secrets-dir>/agent.pat`. A user that is not a plain role name (letters, digits, hyphen) is refused, so no path is built from it. The answer's `username=` is `<user>` in `--by-user` mode, `token` in file mode.
Exit 1 with one `ERROR:` line on stderr for an unknown operation, a wrong argument count, a host other than the expected one, a missing `username=` in `--by-user` mode, no PAT file for the user, an empty PAT file. No diagnostic prints the token and nothing is written anywhere.

### TLS-8 — `tooling/merge-gate-legs.sh` reports which merge-gate legs the host enforces and which rest on discipline
- **kind:** req

Agent-facing, the Architect's release-checklist re-check; read-only (GET only), not wired into CI. `sh tooling/merge-gate-legs.sh --host <url> --project <path> [--branch] [--role-level] [--accept-discipline ...]`; the token is `GITLAB_TOKEN` or, when unset and the host matches `origin`, an `architect.pat`/`agent.pat` file.
It prints one block per leg (pipeline gate, discussion gate, default-branch protection against `--role-level`, default 30, remove-source-branch), each ENFORCED or DISCIPLINE-ONLY with the manual step to take instead. Exit 0 when every leg is ENFORCED or every discipline-only leg is named in `--accept-discipline`; exit 1 otherwise and on a transport error (an `ERROR` line on stderr, no leg report).

### TLS-9 — `tooling/milestone-reconcile-adoption.sh` compares the release's adoption-notes file with the adoption answers recorded on the milestone's closed Tasks
- **kind:** req

Agent-facing, the Architect's release-checklist step; GET and GraphQL reads only, not wired into CI. `GITLAB_TOKEN=<pat> milestone-reconcile-adoption.sh --host <url> --project <path> --milestone <vX.Y.Z> [--repo <path>] [--adoption-dir <dir>]`.
Each closed Task is classed by `milestone-reconcile-adoption-outcome.cjs` as `requires-entry`, `no-entry-needed` or `missing`; the file `adoption/<milestone>.md` is read as a set of iids taken from its `## #NNN` headings. Exit 1 when any Task is `missing` or any `requires-entry` iid has no heading, and on any precondition, request or parse failure; a stale extra heading is reported without failing. Otherwise exit 0.

### TLS-10 — `tooling/milestone-reconcile-adoption-outcome.cjs` classifies one Task's adoption-entry answer
- **kind:** req

Classified agent-facing, the pure-logic sibling of `milestone-reconcile-adoption.sh`, invoked only from it and never run against GitLab on its own. From a Task's finalized report it returns `requires-entry` (a drafted entry), `no-entry-needed` (a leading "no adoption entry" sentinel, case-insensitive, with a qualified negative narrowed so it is not read as a plain no) or `missing` (no finalized report, a draft report, or no `adoptionEntryText`).

### TLS-11 — `tooling/mine-severity.cjs` buckets MR review threads by their leading severity tag
- **kind:** req

Agent-facing, the report mining's mechanical matcher, wired into no CI job; also required as a library (`classify()`) by `report_finalize`'s mining. `--classify [file]` reads one thread body and prints one word: `blocker`, `critical`, `major`, `minor` or `none`. Without it, a discussions JSON (GitLab's raw array or the `mr_thread_list` shape, auto-detected) from a file or stdin gives one TAB-separated record per thread (id, first note's time, author, bucket), or with `--counts` the `by_severity` object.
Only a tag at the start of the body counts (`[Severity: X]` or `[X]`, optionally after `[bug]`, any case, inside `**`); untagged threads are `none`. Anything that is neither an array nor an object with `threads`, or invalid JSON, is rejected.

### TLS-12 — `tooling/pipeline-wait.sh` blocks until one pipeline is terminal and reports it through its exit code
- **kind:** req

Agent-facing; the Architect runs it in the background so its exit wakes the session; read-only, not CI. `sh tooling/pipeline-wait.sh --host <url> --project <path-or-id> (--pipeline-id <id> | --mr-iid <iid>) [--timeout 900] [--poll-interval 20]`; token as `merge-gate-legs.sh`. One summary line at exit.
Exit 0 success; 1 failed, canceled, skipped; 2 timeout; 3 usage; 4 no credential, MR without a head pipeline, giving up, or, at once, a 200 without pipeline status or other unexpected HTTP status (401, 403, 404); 5 `manual`/`blocked`, naming waiting jobs when readable. To merge an MR use `mr_merge`.
Temporary: a `curl` transport error, 429 or 5xx on the MR or pipeline read, retried each poll interval: for 120 s of failures before the first good read, then until `--timeout`, bounding the whole run (failing then: 4). Giving up prints one line: last error, duration. Requests are time-limited; `curl`'s code is never the exit code. Stderr: one line each at a series' first failure and recovery.

### TLS-13 — `tooling/post-mr-note.sh` posts an MR note from a file and verifies the stored body byte for byte
- **kind:** req

Classified human-only, the documented recipe for a human; agent roles use `mr_thread_create` and `mr_thread_reply`. `GITLAB_TOKEN=<pat> post-mr-note.sh --host <url> --project <path> --mr-iid <iid> --body-file <path> [--new-path <p> --new-line <n>] [--verify-existing <note-id>] [--discussion-id <id>]`.
The body comes from a UTF-8 file with no NUL byte (rejected up front), is normalised to LF, is sent as a binary JSON file, and after the 201 the note is re-fetched and compared, allowing only GitLab's two known changes (trailing newlines and CR stripped). An anchored post must come back as a diff note. Exit 1 with `ERROR` on a rejected body, a failed request or a mismatch.

### TLS-14 — `tooling/rule-registry.cjs` declares the rule ids the rule-hit journal can see and classes each as protective or procedural
- **kind:** req

Classified agent-facing data module, no CLI; read by `rule-hit-report.cjs` and by the test oracle. Ids are `<hook file>:<leg>` (or the hint row id for `after-command-hints`) and `<tool>:<rule>` for the merge-gate and round-gate refusals worth watching. Each entry carries `kind` and a `class` declared explicitly, `protective` (secrets, identity, destructive git, cross-project boundary, vendored writes) or `procedural`, never defaulted.
It only decides what the report can call "never hit": a tool rule missing here is still journaled when it fires. The shell test suite fails a hook id that is used and unlisted, listed and unused, or without exactly one class.

### TLS-15 — `tooling/sync-instructions.sh` resolves its credential, reports new layers and stops before the push in dry-run, beyond the sync-button contract
- **kind:** req
- **depends:** VEN-SYNC-7, VEN-SYNC-8, VEN-SYNC-9, VEN-SYNC-10, VEN-SYNC-20, VEN-SYNC-22, VEN-SYNC-29, VEN-SYNC-30

Classified hybrid: the manual CI job `sync-instructions` and `/sync-instructions` run the same script. Tag, layer set, endings, one bump MR and the adoption links are VEN-SYNC-7 to VEN-SYNC-10; the wait for the pushed branch is VEN-SYNC-20.
Token: `AGENT_CORE_SYNC_TOKEN` first, never `CI_JOB_TOKEN`; when unset, `architect.pat` then `agent.pat` under the main worktree's `.claude/secrets/gitlab/`; neither: it fails with a message. How the token reaches `git` and `curl`, and which host gets it, are VEN-SYNC-29 and VEN-SYNC-30. `AGENT_CORE_CI_SERVER_URL` rewrites that host and the push and API bases.
A new layer (VEN-SYNC-22) is printed between `NEW_LAYERS_BEGIN_MARKER` and `NEW_LAYERS_END_MARKER` and put into the MR description. `AGENT_CORE_SYNC_DRY_RUN` needs no token and exits before the push and the MR call.

### TLS-16 — `tooling/task-cleanup.sh` removes a merged Task's worktrees and branches once, at close
- **kind:** req
- **depends:** TLS-30

Agent-facing, run by the Architect once per Task at close (the `item_close` next step), never CI: `sh .claude/tooling/task-cleanup.sh <task-branch> [<worktree-path>] [--agents <id>[,<id>...]]`. It selects the linked worktrees on the Task branch, those on a `worktree-agent-*` placeholder at its tip, the optional path, and the worktree of every `--agents` id (a dispatch's `agent_id` in the Task's report) with the local branch checked out in it (an id with no worktree is skipped), fetches with prune, requires all of them clean and merged, removes them, fast-forwards the local default branch and runs `git branch -d` (never `-D`).
Exit 0 done or nothing to do; 1 usage or precondition error; 2 stopped with nothing removed (the report and the closing rule are TLS-30).

### TLS-30 — Every exit-2 STOP of `tooling/task-cleanup.sh` ends its output with the STOP rule line
- **kind:** req

In the per-Task mode, exit 2 is a stop with nothing removed and a report on stdout (dirty or untracked files, an unmerged branch or HEAD, a locked worktree, a main checkout off the default branch, a non-fast-forward). A tracked diff is first saved to a patch file outside every worktree.
Every exit-2 STOP, in every mode, ends its output with this line: `STOP rule: nothing listed here was removed; never force past it with --force or -D; never discard a saved patch; ask the owner about each item listed.`

### TLS-21 — `tooling/task-cleanup.sh` deletes a worktree folder that git left on disk, only inside `.claude/worktrees/` and never through a link
- **kind:** req
- **depends:** TLS-16

When `git worktree remove` has deregistered a worktree but its folder is still on disk (a junction inside it, a path over 260 characters, a folder held by a process), the per-Task mode deletes the folder through `remove_leftover`. It deletes a folder only when it resolves inside `<main checkout>/.claude/worktrees/`, and refuses a folder that is itself a link. It unlinks every link inside the folder before `rm -rf`, so a link's target is never touched.
When the folder cannot be deleted fully, the script exits 2 with a report that names the path.

### TLS-22 — `tooling/task-cleanup.sh --list` is a read-only listing of every remaining linked worktree and local branch with its reason
- **kind:** req
- **depends:** TLS-16

`sh .claude/tooling/task-cleanup.sh --list`, with no other argument, lists every remaining linked worktree and every local branch other than the default branch. Each entry carries the reason it remains: an unmerged HEAD, uncommitted changes, untracked files, or a lock. The listing deletes, prunes and modifies nothing: the repository's file tree, branches and worktrees are identical before and after it.

### TLS-23 — `tooling/task-cleanup.sh --sweep` removes what is merged into the default branch
- **kind:** req
- **depends:** TLS-21, TLS-22, MCP-PLAN-16

`sh .claude/tooling/task-cleanup.sh --sweep`, with no other argument, fetches with prune, then removes each linked worktree that is clean (no tracked change, no untracked file), not locked, and whose HEAD is merged into the default branch; a folder left on disk goes through `remove_leftover`. It removes each entry directly under `.claude/worktrees/` that git does not list as a worktree (an orphan) through `remove_leftover`, and deletes each local branch merged into the default branch with `git branch -d`, never `-D`, except the default branch and a branch checked out in a remaining worktree. The main checkout and anything outside `.claude/worktrees/` are never touched.

### TLS-31 — `tooling/task-cleanup.sh --sweep` lists a failing item and goes on, prints what it removed and what is left, and exits 2 with the STOP rule line when anything is left
- **kind:** req
- **depends:** TLS-23, TLS-30

A failure on one item is listed with its reason and the sweep continues. It prints what was removed, then the `--list` per-item list with reasons for everything left, plus a folder that could not be deleted. Exit 0: nothing left; 2: finished with at least one item listed as left; 1: usage or precondition error.
On exit 2 the output ends with the STOP rule line of TLS-30.

### TLS-24 — `tooling/task-cleanup.sh --sweep` fails closed on a failed fetch or an unreadable worktree list, and treats a registered worktree, a link and a plain file as protected
- **kind:** req
- **depends:** TLS-23

A failed fetch with prune exits 1 with nothing removed. When the worktree list cannot be read at the start, nothing is removed and the exit is 1. When a later re-read of the worktree list fails, the sweep stops at once with exit 1, removes nothing more, keeps what it already removed, and prints the list of what it removed before stopping. The worktree the sweep runs inside is kept and listed.
An entry under `.claude/worktrees/` that equals or contains a registered worktree is never treated as an orphan. A plain file directly under `.claude/worktrees/` is ignored; a link entry is not deleted and is listed with its reason.
A linked worktree outside `.claude/worktrees/` is never removed by the sweep and is listed instead, and its branch is not deleted while it is checked out there.

### TLS-25 — `tooling/task-cleanup.sh` never removes a linked worktree whose folder holds another registered worktree, and the per-Task mode stops naming both paths
- **kind:** req
- **depends:** TLS-16, TLS-24, TLS-30

A linked worktree whose folder holds another registered worktree is never removed, even when it is clean and merged: removing the outer folder would delete the inner one with its uncommitted work, and when the inner worktree sits under a git-ignored folder (such as the outer's own `.claude/worktrees/`), `git status` of the outer worktree does not report it. The guard itself looks only at the registered paths, not at `git status` or ignore rules. The check, `holds_registered` in strict mode over the list `build_registered` reads, compares a path in either spelling (git's and the shell's) and also when the outer entry is a link into a folder that holds one. The worktree's own path does not count, only one inside it.
Per-Task mode (TLS-16) stops with exit 2, nothing removed, and a report naming both the outer worktree path and the inner worktree path. The closing rule line is TLS-30.

### TLS-26 — `tooling/task-cleanup.sh --sweep` and `--list` name the nested-worktree reason for an outer worktree that holds another registered worktree
- **kind:** req
- **depends:** TLS-22, TLS-23, TLS-25

`--sweep` (TLS-23) keeps an outer worktree that holds another registered worktree (TLS-25), lists it with the reason "contains the registered worktree <path>" followed by a note to deal with the inner worktree first, and goes on with the other items. The sweep names this reason only for a worktree it would otherwise remove (inside `.claude/worktrees/`, not locked, HEAD merged, not the one the sweep runs in); a worktree kept for one of those other reasons is listed without it. `--list` (TLS-22) shows the same reason for every linked worktree that holds another registered one, whatever its other state, alongside its other reasons.

### TLS-17 — `tooling/closing-keyword-guard.sh` flags a closing keyword followed by an item reference and admits only GitLab's own `issue`/`issues` connective
- **kind:** req

In a commit message, and in an MR title or description, a hit is a close/fix/resolve/implement keyword in GitLab's documented default inflections, an optional colon, then optionally the word `issue` or `issues`, then a `#<n>` reference on the same line. A hit prints a `FOUND:` line and exits non-zero.
Flagged: `Fixes #<n>`, `fixes: #<n>`, `Closes #<n>`, `closed #<n>`, `Resolves issue #<n>`, `Implements #<n>`, `Fixes issue #<n>`, and `Closes #1, #2 and #3` (caught on its first reference).
Not flagged: the conventional subjects `fix(#<n>): ...`, `feat(#<n>)`, `test(#<n>)`, `refactor(#<n>)`, `chore(#<n>)`, `Part of #<n>`, and the prose `fix to #<n>` and `closed by #<n>`, since `to` and `by` are not GitLab's connective. The MR channel gives the same verdicts for a title and a description.

### TLS-18 — `tooling/closing-keyword-guard.sh` scans both channels by default and never prints an unqualified success for half a scan
- **kind:** req

With none of `--host`, `--project`, `--mr-iid` and no `--commit-channel-only`, the guard exits non-zero without scanning, and its message names `--commit-channel-only`; it never prints `OK:`.
`--commit-channel-only` alone scans the commit range, exits 0 on a clean range, and its `OK:` line names the opt-out. Combined with the MR coordinates it is a usage error, refused before any network call.
The MR channel reads the MR over REST and scans its title and description line by line after decoding JSON string escapes; the test drives it through a stub `curl` on the path, so only the outbound call is replaced.

### TLS-19 — A requested layer that the tag ships is always accepted by the apply and sync-instructions scripts, whatever the timing
- **kind:** req
- **depends:** TLS-1, TLS-15

The check that a requested layer exists at the target tag, in `tooling/apply.sh` and in both layer checks of `tooling/sync-instructions.sh` (the layer argument and the previous-pin comparison), gives its answer from the shipped layer list alone. A layer in that list is accepted on every run; the result never depends on pipe timing, on how early a matcher exits or on how large the list is.
Only a layer absent from the list is refused, with the message that names it, the tag and "nothing was changed".

### TLS-20 — No shipped script tests a pipeline's result where an early-exiting reader can fail the writer under pipefail
- **kind:** req

In the scripts that run under `set -o pipefail` (`bootstrap.sh`, `tooling/*.sh`, the vendored copies), a command that feeds an early-exiting reader (`grep -q`, `head`, `sed -q`) is never used as a condition or a `!` operand. A writer killed by SIGPIPE makes the whole pipeline fail even though the reader matched, and the condition flips. The input is passed by a here-string, a file or a variable expansion instead, or the reader consumes all of its input.

### TLS-27 — `tooling/layer-checks.sh` runs the local checks that the selected layers of a consumer declare
- **kind:** req
- **depends:** VEN-LCHK-1, VEN-ROLE-14

Agent-facing, read-only, POSIX sh, run from the repository root; in a consumer it is `.claude/tooling/layer-checks.sh`, vendored with the core tooling. It reads the selected layers from the `# layers:` line of `.claude/instructions.yml` and the `localChecks` of each selected layer's vendored `.claude/stack/<layer>/layer.json` (the selection rule of VEN-ROLE-14); the manifest of a layer that is not selected is never read.
A selected layer that has no vendored `layer.json` declares no check; that is not an error.
It runs under Git Bash on Windows and in the CI images.

### TLS-28 — `tooling/layer-checks.sh` runs every declared check, never stops at the first failure and prints one line per check and a verdict line
- **kind:** req
- **depends:** TLS-27

Checks run in layer order, then in declaration order. A failing check's own output is shown before its line. Each check prints one line: `ok   <name>` or `FAIL <name> (exit <n>)`.
The last line is `layer-checks: OK (<passed>/<total> checks passed)` when every check passed, otherwise `layer-checks: FAILED (<failed> of <total>: <names>)`, the failed names joined with `, ` in run order. When no selected layer declares a check, the line is `layer-checks: OK (0/0 checks passed)`.

### TLS-29 — `tooling/layer-checks.sh` exits 0 when every check passes, 1 when any fails and 2 when an input is unreadable or invalid
- **kind:** req
- **depends:** TLS-27, TLS-28

Exit 0: all declared checks passed. Exit 1: at least one check failed, after all of them ran. Exit 2: `.claude/instructions.yml` or a selected layer's manifest is unreadable or invalid; the message names the file.

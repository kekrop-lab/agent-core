# Pre-dispatch MCP availability check as a mechanism — feasibility (#695)

**Decision.** One signal is sound enough to refuse on: **the role server's own process, found through the
supervisor log.** It is implemented as a fourth leg of `tooling/hooks/dispatch-guard.cjs`
(`tooling/hooks/mcp-server-liveness.cjs`), and the two `core/workflow.md` §11 rules it replaces
("Pre-dispatch availability check", "Round-boundary pulse") are removed. It refuses only on positive
evidence of death, and it does NOT see the client's own view of the connection — see "What stays
uncovered".

**The failure it must catch.** A role dispatched with its MCP server down does the work and cannot signal
back; nothing looks wrong. Measured again on 2026-10-01: `architect-supervisor.log` shows the architect
child exit with `code=3221226505` at 16:51:05Z, no relaunch for 43 minutes, parent session alive
throughout.

## Candidates, each measured

| Candidate | What it tells you | How it can be wrong |
|---|---|---|
| `PreToolUse` payload for `Agent` | `tool_name`, `tool_input` (`description`, `subagent_type`, `isolation`, sometimes `model`), `cwd`, `transcript_path` (measured, `dispatch-guard.cjs` header). Nothing about any MCP server. | Cannot be wrong about MCP state, because it carries none. A hook is a separate process; a stdio MCP server is a child of the harness, so there is nothing to query. **Not a signal.** |
| Supervisor log (`<role>-supervisor.log`, `project_params.md` §10): `starting`, a 5-minute `heartbeat`, `child exited`, each with `supervisor_pid=`/`child_pid=` | A launch is an observable OS process: `process.kill(pid, 0)` says whether the server child still exists. An abrupt kill leaves no exit line, so absence of an exit line is not trusted — the pid is. Verified: the live architect launch (pids from the log) probes alive, two old launches probe `ESRCH`. | **Shared across sessions.** A short-lived launch (a `claude mcp list` probe, a closed session) writes a newer, already-dead line while the real session's server runs (measured: a launch with a different `parent_pid` started and exited in 0.3 s at 16:51:20Z). So the newest launch proves nothing; the rule is "any live launch allows". **Pid reuse** and a hung-but-present process read as alive (a missed outage). **Another session's live server** for the same role masks a dead one in this session (missed outage). **Blind spot:** a live server whose own `starting` AND heartbeat lines never reached the log (a write failure is swallowed by design) while older dead launches remain would be refused wrongly. Heartbeats count as launch evidence so a rotated-away `starting` line cannot cause it. |
| `call-journal` (`<role>-journal.log`) | Timestamp and outcome of each tool call; an orderly stdin close writes a `disconnect` line. | A crash writes no `disconnect` and no pid, so a crashed server's last call line looks like a live one: it cannot tell the measured failure from health. **Not used.** |
| The dispatch declaration in `status_transition`/`handoff_accept` | It is the Architect's claim of who is dispatched, made server-side at round start. | It is not the spawn: an `Agent` call needs no declaration, so it cannot gate the dispatch. The only thing it could check is the same supervisor log, from the architect's server process, so it has no signal of its own and refuses a status move instead of a spawn, a worse place for the same data. **Not used.** |
| `claude mcp list` from the hook | A fresh probe of each configured server. | Measured to start its own short-lived supervisor (the 0.3 s launch above), so it reports a new process, not the session's connection; slow and costly on every dispatch. **Not used.** |
| `locked`/`CLAUDE_*` environment, transcript | None names a server. | `docs/tooling-authoring.md` §1 (account: `docs/decisions/field-notes.md` §7) already records that neither distinguishes sub-session from top-level. **Not a signal.** |

## What the mechanism guarantees

* **No false refusal on a healthy server** — except the blind spot above (a live server with no
  launch/heartbeat line in the log, next to older dead ones), a state in which the supervisor's own
  diagnostics are already broken. No log, a log dir found elsewhere: allowed. Any partly unreadable
  picture is allowed too: a read error other than ENOENT on any rotated backup, or the active file
  unreadable or missing (a rotation in flight), makes the verdict `unknown`, so dead launches in a
  readable backup never outvote a live one in a file that could not be read.
* **`MCP_GITLAB_LOG_DIR` is seen by the hook only from the harness's own process environment**, never
  from the `env` block of a server in `.mcp.json`; an override set only there is invisible to the hook,
  which then reads the default directory (stale dead logs there would refuse wrongly). No override is
  used in this repository.
* **Catches** a server child that is gone, whether it exited with a code (crash, disconnect) or was killed
  with no line (verified by the tests for both shapes).
* Evaluated on every `Agent` dispatch of a role, so it covers each round of a multi-round run, which is
  what the removed round-boundary rule asked for.

## What stays uncovered

* A server process that is alive while the client considers the connection unusable. A server whose stdin
  the client closed exits (the `disconnect` journal line), so the common case is covered; a client that
  never started it (`⏸ Pending approval`, `field-notes.md` §11) is covered only when an older dead launch is
  logged. A fresh checkout with no log at all is "unknown" and allowed.
* A role server that dies after the dispatch started: the sub-session cannot signal back, exactly as with
  the removed rule.

**Why remove the rule text anyway.** The rule asked the Architect to remember to call `health`. The hook
removes the memory dependency for process death, which is the measured cause, and `field-notes.md` §11
("measure before asserting the channel is down") still tells any role how to check a suspected outage
itself. A project that wants a stronger check than process liveness has no portable one to add.

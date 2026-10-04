### MCP-LIVE-1 — A dispatch of a role is refused when that role's MCP server process is positively dead
- **kind:** req

The check is a fourth leg of `tooling/hooks/dispatch-guard.cjs`, implemented in `tooling/hooks/mcp-server-liveness.cjs`. It refuses only on positive evidence of death found through the role's supervisor log, and replaced two `core/workflow.md` rules (the pre-dispatch availability check and the round-boundary pulse). It is evaluated on every `Agent` dispatch of a role, so each round of a multi-round run is covered.

### MCP-LIVE-2 — The failure the check exists for is a role dispatched with its server down, which does the work and cannot signal back
- **kind:** info

Nothing looks wrong to the Architect. The motivating case: a role server child exited with a crash code and was not relaunched while the parent session stayed alive.

### MCP-LIVE-3 — Liveness is decided by probing the pids in the supervisor log, and any live launch allows the dispatch
- **kind:** req

The supervisor log (`<role>-supervisor.log`) holds `starting`, a periodic `heartbeat` and `child exited` lines with `supervisor_pid=` and `child_pid=`. `process.kill(pid, 0)` says whether the server child still exists. An abrupt kill leaves no exit line, so the absence of an exit line is not trusted; the pid is. Heartbeats count as launch evidence, so a rotated-away `starting` line cannot cause a wrong refusal.
Why "any live launch": the log is shared across sessions, and a short-lived launch (a `claude mcp list` probe, a closed session) writes a newer, already-dead line, so the newest launch proves nothing.

### MCP-LIVE-4 — An unreadable or absent log never causes a refusal
- **kind:** req

No log, or a log directory found elsewhere, allows the dispatch. Any partly unreadable picture is `unknown` and allowed: a read error other than ENOENT on a rotated backup, or an active file that is unreadable or missing (a rotation in flight), so dead launches in a readable backup never outvote a live one in a file that could not be read. A fresh checkout with no log is `unknown`.

### MCP-LIVE-5 — The liveness hook sees `MCP_GITLAB_LOG_DIR` only from the harness's own process environment
- **kind:** info

An override set only in a server's `env` block in `.mcp.json` is invisible to the hook, which then reads the default directory, where stale dead logs would refuse wrongly. No override is used in this repository.

### MCP-LIVE-6 — The other candidate signals were rejected because they carry no server state or cannot tell a crash from health
- **kind:** info

The `Agent` `PreToolUse` payload holds nothing about any MCP server (a stdio server is a child of the harness, so a hook has nothing to query). The call journal writes no `disconnect` and no pid on a crash, so a crashed server's last call line looks live. The dispatch declaration in `status_transition`/`handoff_accept` is the Architect's claim, not the spawn, and could only check the same log. `claude mcp list` from the hook starts its own short-lived supervisor and reports a new process, not the session's connection. `locked`/`CLAUDE_*` environment and the transcript name no server.

### MCP-LIVE-7 — The liveness check has stated blind spots where a dead server reads as alive or the reverse
- **kind:** info

Missed outages: pid reuse, a hung-but-present process, and another session's live server for the same role. Wrongful refusal: a live server whose own `starting` and heartbeat lines never reached the log (a write failure is swallowed by design) next to older dead launches, a state where the supervisor's diagnostics are already broken. Uncovered: a server alive while the client considers the connection unusable (a `Pending approval` server is caught only when an older dead launch is logged), and a server that dies after the dispatch started.

### MCP-LIVE-8 — The old rule text was removed because the hook removes the need to remember to call `health`
- **kind:** info

For process death, the measured cause, no memory dependency remains. The rule "measure before asserting the channel is down" in field-notes still tells any role how to check a suspected outage itself. A project wanting a stronger check than process liveness has no portable one to add.

### MCP-DIAG-1 — The diagnostics make a server drop diagnosable but do not prevent it
- **kind:** info

Before them, `.mcp.json` launched `node server.cjs` directly: its stderr went nowhere, its exit code was never observed and no tool call left a record, so "the node process died" and "the process is alive and the client lost the pipe" were indistinguishable though they need different fixes. The remedy for an outage itself (a supervising proxy or a different transport) is a separate decision to be made on the evidence these logs collect.

### MCP-DIAG-2 — The supervising wrapper launches the real server with stdin and stdout untouched and captures only stderr
- **kind:** req

`tooling/mcp-gitlab/supervisor.cjs` is the command `.mcp.json` launches. It spawns `server.cjs` next to it with `stdio: ['inherit', 'inherit', 'pipe']`: stdin and stdout are the same descriptors as the wrapper's own, with no Node stream or buffering layer, so the protocol pipe is unbuffered. Each stderr line is redacted, appended to `<role>-supervisor.log` and mirrored to the wrapper's stderr. The child's exit code and signal are recorded the moment it exits.

### MCP-DIAG-3 — Every tool call is journaled as one JSON line with its outcome and the process's memory use
- **kind:** req

`call-journal.cjs`, wired into every exit point of `handleToolsCall`, appends to `<role>-journal.log`: `tool`, `server` (`mcp-gitlab-<role>`), `role`, `outcome`, `reason`, `durationMs`, `ts` and `mem` (`process.memoryUsage()`: `rss`, `heapTotal`, `heapUsed`, `external`, `arrayBuffers` in integer bytes, `null` if sampling failed, for correlating silent crashes with memory growth).

### MCP-DIAG-4 — The journal's `outcome` is `ok`, `refusal`, `error` or `disconnect`
- **kind:** req

`ok`: the handler ran with no error. `refusal`: the tool result carries `isError: true`, from a handler's business refusal or the per-role permission gate. `error`: a transport-level JSON-RPC error (unknown tool, malformed params, bad `MCP_GITLAB_ROLE`, schema-validation failure, a handler that threw). `disconnect`: `tool` is `null` and `reason` names the process's uptime in milliseconds, written when stdin closes.

### MCP-DIAG-5 — A client disconnect is journaled, so its absence at an outage means the process never ran any JS
- **kind:** req

`main()`'s `rl.on('close', ...)` records `disconnect` before `process.exit(0)`. `readline`'s `close` fires when stdin's pipe is closed at the OS level, on every platform including Windows, where a whole-tree `TerminateProcess` runs no signal handler. A `disconnect` line therefore means the client hung up cleanly.

### MCP-DIAG-6 — The supervisor writes a heartbeat line every five minutes while its child is alive
- **kind:** req

`[supervisor] heartbeat ...` is written on a fixed `HEARTBEAT_INTERVAL_MS` timer regardless of MCP traffic, including through a long-idle session. It exists to bracket an abrupt kill: a supervisor that dies with its child writes neither `child exited` nor `disconnect`, and the last heartbeat before the gap proves the death was sudden. The interval is coarse on purpose, to bound a silent gap rather than describe activity (the call journal does that) and to keep the log readable after an incident.

### MCP-DIAG-7 — Supervisor-log lines are timestamped and pair the supervisor and child pids
- **kind:** req

Every line in the log file is ISO-8601 timestamped (the mirrored stderr copy stays untouched). The `starting` line is written after `spawn()` returns and names `supervisor_pid=`, `child_pid=` and `parent_pid=` (`process.ppid`); the `child exited` line names both pids, `code=` and `signal=`, so the lines of one launch pair up by `child_pid=`.

### MCP-DIAG-8 — Signal forwarding in the supervisor does not cover the Windows kill path
- **kind:** info

`SIGINT`/`SIGTERM`/`SIGHUP` forwarding helps only for a real POSIX signal delivered to the supervisor. A whole-process-tree `TerminateProcess` on Windows ends it with no signal and no handler, which is why the heartbeat exists.

### MCP-DIAG-9 — The log directory defaults to `.claude/logs/mcp-gitlab/` under the process cwd and is git-ignored
- **kind:** req

Relative to the launching session's project root (main checkout or dispatched worktree alike). `MCP_GITLAB_LOG_DIR` overrides it and is used verbatim, with no further lookup, like `MCP_GITLAB_SECRETS_DIR`. The `/.claude/logs/` entry in `.gitignore` keeps it out of git.

### MCP-DIAG-10 — Both log streams are size-rotated with a fixed cap per file and a computable disk ceiling
- **kind:** req

`bounded-log.cjs` rotates numerically (`<file>`, `<file>.1` to `<file>.4`): 256 KiB per file, 5 files kept, so 1.25 MiB per stream and 2.5 MiB per role for its two streams. Across the seven roles the worst case is 17.5 MiB. A single line larger than the whole per-file cap is truncated with a `...[truncated]` marker.

### MCP-DIAG-11 — A logging failure never takes the server down
- **kind:** req

`appendBounded()` never throws: a missing or unwritable directory, a full disk or a rotation error collapse to `{ok: false}` and that one append is dropped, leaving every other file as it was. `supervisor.cjs` and `call-journal.cjs` wrap it defensively on top, so the supervised child still runs to completion and reports its real exit code.

### MCP-DIAG-12 — The PAT is kept out of both logs by the client's own scrubbing
- **kind:** info
- **depends:** MCP-SAFE-6

It is never in `process.env`, so `log-redact.cjs` cannot see it; `gitlab.cjs` redacts it at the point each error is constructed (MCP-SAFE-6), so a client error already carries no token when it reaches the journal's `reason` or the supervised process's stderr.

### MCP-DIAG-13 — Every line written to either log has secret-shaped environment values replaced
- **kind:** req

`redactSecrets()` in `log-redact.cjs` replaces with `[REDACTED]`, wherever it appears verbatim, any `process.env` value of at least 6 characters whose KEY matches `token|secret|password|credential|private[-_]?key|\bpat\b` (case-insensitive), longest value first so one secret being a substring of another leaves no residue. It covers the child's captured stderr and the journal's `reason` field.

### MCP-DIAG-14 — A new credential path needs its own scrub unless it goes through one of the two existing mechanisms
- **kind:** info

A token reaches a log unredacted only if it was never constructed as (or embedded in) a `gitlab.cjs` error AND never sat in `process.env` under a secret-shaped key. A new client, a hand-rolled fetch, or a secret held under a key `SECRET_KEY_PATTERN` does not match is covered by neither; extending the env-value scan does not close that gap for a token that was never in the environment.

### MCP-DIAG-15 — The supervisor spawns the child with Node's fatal-error report enabled and pointed at the log directory
- **kind:** req

`computeReportExecArgv()` in `report-guard.cjs` adds `--report-on-fatalerror` and `--report-directory=<role log directory>`, plus `--report-exclude-env` and `--report-exclude-network` only when `process.allowedNodeEnvironmentFlags` recognizes them. A report is `report.<timestamp>.<pid>.<seq>.json`, with no role in its name because the directory is shared by every role's supervisor.

### MCP-DIAG-16 — The fatal-error report covers V8-level failures and not a bare abort, so the pid-paired log lines are the only guaranteed surface
- **kind:** info

It fires for a genuine V8 fatal error (heap OOM, engine-detected stack overflow, internal V8 CHECK). It does not fire for `process.abort()` or CRT fail-fast (Windows exit `0xC0000409` with no stderr line, the shape of this project's recorded crash), a host OOM-kill or a `SIGKILL`, which run no Node handler. For those, the timestamped, pid-paired supervisor lines are the only guaranteed record.

### MCP-DIAG-17 — Fatal-error reports are redacted unconditionally at supervisor startup and after every child exit
- **kind:** req

`sweepReportDir()` runs every report file through `redactSecrets()` regardless of whether the exclude flags were available, since `--report-exclude-env` strips only `environmentVariables`, not `commandLine` or the native-stack sections. The startup sweep, run before the child is spawned, redacts a report left behind when the supervisor died together with its child and the exit-time sweep never ran.

### MCP-DIAG-18 — Fatal-error reports are retained at most 20 files or 5 MiB, newest first
- **kind:** req

`sweepReportDir()` enforces it in the same pass as redaction: whichever cap is hit first, newest-first by mtime, the oldest deleted. A report is one file per crash rather than an append-only stream, so it needs its own cap, and this is what stops a crash loop from filling the disk.

### MCP-DIAG-19 — Every refusal the server returns is also recorded in the shared rule-hit journal
- **kind:** req

A handler's own refusal, the permission gate's (`permission-denied`) and the schema check's (`schema-invalid`) append one line to `rule-hits.jsonl` through `tooling/rule-hit-journal.cjs`, the module every hook writes through. The rule id is `<tool>:<rule>`; the rule name is read from the refusal text by `refusal-rule.cjs` (four known shapes, `unclassified` when none matches). A write failure never changes a response.

### MCP-DIAG-20 — A rule-hit line carries only allowlisted tokens, never arguments or refusal text
- **kind:** req

The allowed keys are `schema`, `ts`, `rule`, `source`, `kind`, `role`, `agent_id` and `session_id`, so nothing a secret could ride in is written. The journal directory is the MAIN checkout's `.claude/logs/` even from a dispatched worktree (override: `RULE_HIT_JOURNAL_DIR`), so one project's hits are not split per worktree.

### MCP-DIAG-21 — `rule-hit-report.cjs` lists hit counts, protective rules and procedural rules with no hits
- **kind:** info

`node tooling/rule-hit-report.cjs` prints hit counts, a block of protective rules (secrets, identity, destructive git, vendored writes) kept regardless of hits, a "review" list of procedural rules with no hits, and repeat hits per session. The review list appears only when the journal spans at least `--min-days` days (default 30); the header states the period and that rules held only by instruction text are not in the report.

### MCP-DIAG-22 — Test-only environment overrides exist and are never used in production
- **kind:** info

`MCP_GITLAB_SUPERVISOR_CHILD_PATH` points the supervisor at another script, `MCP_GITLAB_SUPERVISOR_CHILD_EXTRA_ARGV` adds child node arguments, `MCP_GITLAB_SUPERVISOR_HEARTBEAT_INTERVAL_MS` shortens the heartbeat, and `MCP_GITLAB_TOOLS_DIR` points the server at another tool directory. They let an oracle force an exit code, a signal, a synthetic secret on stderr, or a short heartbeat that the real server cannot be made to produce on demand.

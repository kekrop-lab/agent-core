# MCP GitLab server diagnostics — logging reference

Moved verbatim out of `.claude/project_params.md` §10 (Task #709), which keeps only the values a role needs
(the log directory and file names). Mechanism, rationale and proofs: `docs/mcp-gitlab.md`'s "Diagnostics"
section. Read this page before changing `tooling/mcp-gitlab/supervisor.cjs`, `call-journal.cjs`,
`bounded-log.cjs`, `log-redact.cjs` or `report-guard.cjs`.

Not a `workflow.md`-mapped section — a project coordinate for the two diagnostic surfaces
`tooling/mcp-gitlab/supervisor.cjs` (the wrapper `.mcp.json` now launches, replacing a direct `node
server.cjs`) and `tooling/mcp-gitlab/call-journal.cjs` (wired into `server.cjs`'s own `handleToolsCall`) write.

* **Log directory:** `.claude/logs/mcp-gitlab/`, relative to the launching session's own project root
  (main checkout or a dispatched worktree alike) — override with `MCP_GITLAB_LOG_DIR`. **Git-ignored**
  (`.gitignore`'s `/.claude/logs/` entry).
* **Files, per role:** `<role>-supervisor.log` (the wrapper's captured, redacted child stderr plus its
  exit code/termination signal) and `<role>-journal.log` (one JSON line per `tools/call`: tool, server,
  role, outcome, reason, durationMs, ts, and `mem`: the process's `process.memoryUsage()` in integer bytes,
  `null` if sampling failed, for correlating `0xC0000409` crashes with memory).
* **Rotation cap (`tooling/mcp-gitlab/bounded-log.cjs`):** 256 KiB per file, 5 files kept — a 1.25 MiB
  ceiling per stream, 2.5 MiB per role, a fixed **17.5 MiB worst case** across the seven roles this
  project provisions. Proven by an oracle that writes past it (`tests/mcp-gitlab-bounded-log.test.sh`),
  not asserted in prose.
* **No secret reaches either log — two separate mechanisms, each covering a different case (never
  restated here in full; see `docs/mcp-gitlab.md`'s "Diagnostics" section for the boundary between
  them).** This project's own PAT is never in `process.env` (`gitlab.cjs`'s "Token custody" — it lives
  only in a closure) and is kept out of both logs by that module's own `scrubDeep`/`scrubError` at the
  point an error is constructed, proven by `tests/mcp-gitlab-client.test.sh`. `tooling/mcp-gitlab/log-redact.cjs`
  covers the disjoint case — a secret-shaped value actually SITTING in `process.env` (this project's
  own CI/CD-style tokens, §4/§9, never the PAT) — any key matching
  `token|secret|password|credential|private[-_]?key|\bpat\b` is never written verbatim to either log,
  proven by `tests/mcp-gitlab-bounded-log.test.sh`, `tests/mcp-gitlab-supervisor.test.sh` and
  `tests/mcp-gitlab-call-journal.test.sh`.
* **Launch command:** this project's own `.mcp.json` (source-tree path, no `.claude/` prefix, this
  project's one deliberate self-re-vendor exception — §1/`docs/mcp-gitlab.md`'s "Registration") now names
  `tooling/mcp-gitlab/supervisor.cjs`, not `tooling/mcp-gitlab/server.cjs` directly, for all seven role
  entries — `bootstrap.sh`'s own generated default for an ordinary consumer changed the same way
  (`.claude/tooling/mcp-gitlab/supervisor.cjs`).
* **A third diagnostic surface, since Task #527: Node's own fatal-error report — with a real limit,
  stated here rather than left as a test-provenance footnote.** The ONE non-zero child exit this
  project ever recorded (`code=3221226505`/`0xC0000409`, `signal=none`, no stderr at all) left nothing
  beyond that bare exit code behind — `tooling/mcp-gitlab/report-guard.cjs`'s `computeReportExecArgv()`
  now has `supervisor.cjs` spawn the child with `--report-on-fatalerror` and
  `--report-directory=<the same log directory above>` on its own argv (plus
  `--report-exclude-env`/`--report-exclude-network` whenever this process's own Node recognizes them —
  checked via `process.allowedNodeEnvironmentFlags`, never assumed). **This reliably covers a genuine
  V8-level fatal error** (a heap OOM, an engine-detected stack overflow, an internal V8 CHECK — proven,
  not merely asserted: `tests/mcp-gitlab-supervisor.test.sh`'s own scenario 8 forces a real child process
  into a genuine heap OOM via `MCP_GITLAB_SUPERVISOR_CHILD_EXTRA_ARGV=--max-old-space-size=16` and asserts
  a `report.<timestamp>.<pid>.<seq>.json` file actually lands in that same directory). **It does NOT
  reliably cover a bare-abort-shaped crash** — and `0xC0000409` is
  itself Node's documented Windows exit code for a bare `process.abort()`/CRT fail-fast, the same code a
  genuine V8 FatalError leaves too except that a V8 FatalError also prints a stderr line first, which
  this project's own recorded crash did not: the missing stderr line is itself evidence this Task's
  originating incident was most likely the bare-abort shape, not the V8-detected one.
  `process.abort()`/CRT fail-fast bypasses Node's own OnFatalError path entirely (verified empirically,
  twice, on this platform — `docs/mcp-gitlab.md`'s own "A third surface" section has the full detail),
  and a host OOM-kill/`SIGKILL` never runs any Node handler at all either way. **For that likely shape of
  recurrence, the timestamped, pid-paired log lines below are the only guaranteed surface — the report
  is a bonus for the subset of fatal errors Node's own engine detects, not a substitute for the log
  lines.** **Filename carries no role** — the directory is shared across every role's own supervisor,
  unlike `<role>-supervisor.log`/`<role>-journal.log`; a report is distinguished by its own embedded pid
  and timestamp instead.
* **Report retention (`report-guard.cjs`'s `sweepReportDir()`, run once at supervisor startup AND once
  per child exit — the startup sweep is what redacts a report a prior, unsupervised-exit session left
  behind unredacted, since the exit-time sweep never ran for it): 20 files, 5 MiB
  combined, whichever cap is hit first — newest-first by mtime, oldest deleted beyond either cap.** A
  fatal report is one file per crash, not an append-only stream `bounded-log.cjs`'s byte-rotation model
  already covers, so it needed its own cap rather than inheriting that one; this is what stops a crash
  loop from filling the disk with reports. Proven by an oracle that writes past it
  (`tests/mcp-gitlab-report-guard.test.sh`), not asserted in prose.
* **No secret reaches the report either — same `log-redact.cjs` pass, applied unconditionally on top of
  the CLI flags above, not only when they are unavailable.** `sweepReportDir()` redacts every report
  file's own content the moment it sweeps it (`--report-exclude-env` only strips the report's
  `environmentVariables` object, not its `commandLine`/native-stack sections — see `report-guard.cjs`'s
  own header for why redaction runs regardless of whether the CLI flags were available). Proven at the
  unit level (`tests/mcp-gitlab-report-guard.test.sh`) and, together with the pid-paired timestamped
  supervisor-log lines gap 1/2 above prove, at the process level
  (`tests/mcp-gitlab-supervisor.test.sh`).

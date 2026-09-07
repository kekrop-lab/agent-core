#!/usr/bin/env node
// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * supervisor.cjs — the launched command `.mcp.json` names as of Task #498,
 * replacing a direct `node server.cjs`. It exists to answer the one
 * question the 2026-09-04 seven-server outage left unanswerable: did the
 * child process die, or did the client just lose the pipe? Before this
 * Task, `server.cjs`'s stderr went nowhere and nobody ever saw its exit
 * code — this file captures both, to a bounded, rotated file, and changes
 * NO protocol behaviour otherwise.
 *
 * INVARIANT — THIS PROCESS NEVER WRITES TO ITS OWN STDOUT. `server.cjs`'s
 * own stdout carries the MCP protocol frames, byte for byte; the whole
 * point of this wrapper is to sit around that channel, never inside it. It
 * therefore never calls `console.log`/`process.stdout.write` anywhere in
 * this file — the same invariant `server.cjs`'s own header states for
 * itself, extended one process up.
 *
 * STDIN/STDOUT STAY THE MCP PIPE, UNTOUCHED AND UNBUFFERED (Task #498's
 * own hard requirement). This process spawns the child with
 * `stdio: ['inherit', 'inherit', 'pipe']` — 'inherit' hands the child the
 * SAME underlying file descriptor this process's own stdin/stdout already
 * are, with no Node stream, no buffering layer, and no byte this process
 * itself ever reads or writes in between. Only stderr is 'pipe': that is
 * the one channel this Task exists to capture.
 *
 * WHAT GETS CAPTURED, AND WHERE. Every line the child writes to stderr is
 * passed through `log-redact.cjs`'s `redactSecrets()` (Task #498's "no
 * secret ever reaches the log" requirement) and appended to this role's own
 * bounded, rotated log file (`bounded-log.cjs`, `log-paths.cjs` — same
 * rotation policy and cap `call-journal.cjs` uses, recorded in
 * `docs/mcp-gitlab.md`). `redactSecrets()` covers a secret-shaped value
 * sitting in `process.env` — this project's own PAT is never there at all
 * (`gitlab.cjs`'s "Token custody": it lives only in a closure), and is kept
 * out of a thrown error, and therefore out of this captured stderr too, by
 * that module's OWN `scrubDeep`/`scrubError` at the point the error is
 * constructed — a distinct mechanism, not this file's; see
 * `docs/mcp-gitlab.md`'s "Diagnostics" section for the exact boundary
 * between the two. The child's exit code and termination signal are
 * recorded there too, the moment the child actually exits — see the
 * `child.on('exit', ...)`
 * handler below. Every stderr line is ALSO mirrored to this process's own
 * stderr (never stdout), so a human running this by hand still sees it
 * live, exactly as they would have seen the child's own stderr before this
 * wrapper existed.
 *
 * A LOGGING FAILURE MUST NEVER TAKE THE SERVER DOWN (Task #498's third
 * hard requirement). Every call into `bounded-log.cjs` is already
 * defensive on its own (that module's own header: it never throws) — this
 * file additionally wraps each call site so that even a bug in the
 * wrapping logic here (not in `bounded-log.cjs` itself) cannot propagate
 * into a crash that would take the supervised child down with it.
 *
 * `MCP_GITLAB_SUPERVISOR_CHILD_PATH` — TEST-ONLY, never set in production
 * (the same shape `server.cjs`'s own `MCP_GITLAB_TOOLS_DIR` override
 * already has): overrides which script this wrapper spawns, so an oracle
 * can point it at a small fixture script instead of the real
 * `server.cjs` — exercising a deliberate exit code, a deliberate
 * self-signal, or a stderr line carrying a synthetic secret, none of which
 * the real server can be made to do on demand without a live GitLab call
 * (`field-notes.md` §12: a running session's own MCP connection cannot be
 * used to prove this file works at all — it has to be driven as a fresh
 * subprocess, exactly the way `tests/mcp-gitlab-supervisor.test.sh` does).
 * Left unset, this wrapper always spawns `server.cjs` sitting next to it.
 *
 * TASK #527 — three gaps the one real crash this project ever recorded
 * exposed (a child dying with `code=3221226505`/`0xC0000409`, `signal=none`,
 * NO stderr, right after its last call answered fine): this file's own log
 * carried no timestamp at all, its "starting"/"child exited" lines named
 * two DIFFERENT processes' pids under the same unlabelled `pid=` key (the
 * supervisor's own at start, the child's at exit — never pairable), and the
 * child ran without Node's own diagnostic-report facility, so a report that
 * COULD have existed left nothing beyond the bare exit code behind. Closed
 * here, in order:
 *   1. TIMESTAMPS — every line this file appends to the log file (never the
 *      mirrored stderr copy, which stays a faithful live passthrough) is
 *      now prefixed with an ISO-8601 timestamp via `appendTimestampedLine`,
 *      so a supervisor log line can be placed on the same timeline as the
 *      journal's own per-call `ts` field.
 *   2. PID PAIRING — the "starting" line is now written AFTER `spawn()`
 *      returns (`child.pid` is populated synchronously the moment `spawn()`
 *      returns, well before the child does anything), and both lines name
 *      BOTH pids explicitly (`supervisor_pid=`/`child_pid=`), so the two
 *      lines for one launch are unambiguously pairable, and pairable across
 *      launches by matching `child_pid=` values.
 *   3. DIAGNOSTIC REPORTS — `report-guard.cjs`'s `computeReportExecArgv()`
 *      prepends `--report-on-fatalerror` and `--report-directory=<this
 *      role's own log dir>` to the child's own argv (plus
 *      `--report-exclude-env`/`--report-exclude-network` when this
 *      process's own Node recognizes them — checked, never assumed, via
 *      `process.allowedNodeEnvironmentFlags`).
 *
 *      KNOWN LIMIT, stated here rather than left as a test footnote: this
 *      reliably covers a genuine V8-level fatal error (heap OOM, an
 *      engine-detected stack overflow, an internal V8 CHECK — proven, not
 *      merely asserted: tests/mcp-gitlab-supervisor.test.sh's own scenario 8
 *      forces a real child into a genuine heap OOM and asserts a report
 *      lands on disk). It does NOT reliably cover a BARE-ABORT-shaped crash
 *      — and `0xC0000409` is
 *      itself Node's documented Windows exit code for a bare
 *      `process.abort()`/CRT fail-fast, the same code a genuine V8
 *      FatalError leaves too except that a V8 FatalError also prints a
 *      stderr line first, which this project's own recorded crash did not:
 *      the missing stderr line is itself evidence that crash was most
 *      likely the bare-abort shape, not the V8-detected one.
 *      `process.abort()`/CRT fail-fast bypasses Node's own OnFatalError
 *      path entirely (verified empirically, twice, on this platform — see
 *      `docs/mcp-gitlab.md`'s "A third surface" section), and a host
 *      OOM-kill/SIGKILL never runs any Node handler at all either way. FOR
 *      THAT LIKELY SHAPE OF RECURRENCE, GAPS 1-2 ABOVE ARE THE ONLY
 *      GUARANTEED SURFACE — the report is a bonus for the subset of fatal
 *      errors Node's own engine detects, never a substitute for the log
 *      lines.
 *
 *      Once a report DOES exist, `report-guard.cjs`'s `sweepReportDir()`
 *      redacts its content (defense-in-depth on top of the CLI flags — see
 *      that module's own header for why both) and enforces its own
 *      retention cap, so a crash LOOP cannot fill the disk with reports the
 *      way an uncapped "one file per crash" design would invite. This runs
 *      at TWO points, not one: once per child exit (below), AND once at
 *      this wrapper's own startup, before the child is even spawned —
 *      rework r1's own fix, added because the exit-time sweep alone never
 *      runs if THIS supervisor dies together with (or before) its child,
 *      leaving a prior session's report unredacted on disk until the
 *      startup sweep of its NEXT launch catches it, no second crash
 *      required.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const boundedLog = require('./bounded-log.cjs');
const logPaths = require('./log-paths.cjs');
const { redactSecrets } = require('./log-redact.cjs');
const reportGuard = require('./report-guard.cjs');

const SUPERVISOR_MAX_BYTES = boundedLog.DEFAULT_MAX_BYTES_PER_FILE;
const SUPERVISOR_MAX_FILES = boundedLog.DEFAULT_MAX_FILES;

function supervisorLogPath(role) {
  const safeRole = typeof role === 'string' && role.trim() !== '' ? role.trim() : 'unknown-role';
  return path.join(logPaths.resolveLogDir(), `${safeRole}-supervisor.log`);
}

/** Appends one already-redacted line to this role's own supervisor log — never throws (this file's own header). */
function safeAppend(filePath, text) {
  try {
    boundedLog.appendBounded(filePath, text, { maxBytes: SUPERVISOR_MAX_BYTES, maxFiles: SUPERVISOR_MAX_FILES });
  } catch {
    // logging must never take the server down — see this file's own header
  }
}

/**
 * Appends `text` to `filePath` prefixed with an ISO-8601 timestamp (Task
 * #527, gap 1 — see this file's own header) — every LOGGED line goes
 * through this, never the mirrored stderr copy in `captureLine`, which
 * stays a faithful live passthrough of what the child actually wrote.
 */
function appendTimestampedLine(filePath, text) {
  safeAppend(filePath, `${new Date().toISOString()} ${text}`);
}

/** Redacts, logs to file (timestamped), and mirrors to this process's own stderr (never stdout, never timestamped) — never throws. */
function captureLine(logFile, rawLine) {
  let text;
  try {
    text = redactSecrets(rawLine);
  } catch {
    text = '[REDACTED — could not scan line for secrets]';
  }
  appendTimestampedLine(logFile, text);
  try {
    process.stderr.write(`${text}\n`);
  } catch {
    // a broken stderr pipe on the wrapper's own side is not this file's
    // business to crash over either
  }
}

const role = process.env.MCP_GITLAB_ROLE;
const logFile = supervisorLogPath(role);
const reportDir = logPaths.resolveLogDir(); // same directory the log files live in — Task #527's own instruction

// Best-effort: the report directory needs to exist BEFORE a real fatal
// error fires for Node's own report writer to have anywhere to put it —
// this mirrors bounded-log.cjs's own `fs.mkdirSync(..., {recursive:true})`
// for the log files, and is just as harmless a no-op when it fails (a
// logging/diagnostics failure must never take the server down).
try {
  fs.mkdirSync(reportDir, { recursive: true });
} catch {
  // no report directory — a real crash simply produces no report, same
  // degrade-to-"no logging" outcome bounded-log.cjs already has
}

// Startup sweep — Task #527 rework r1: the exit-time sweep in
// child.on('exit', ...) below NEVER RUNS if this supervisor itself dies
// together with (or before) its child (a host OOM-kill, a hard crash, a
// `kill -9` on the process group — exactly the bare-abort/fail-fast crash
// class this Task's own "Known limit" documents, see report-guard.cjs's
// and this file's own header). A report Node already wrote before that
// happened — potentially carrying raw `environmentVariables` on a runtime
// without `--report-exclude-env` — would otherwise sit unredacted on disk
// indefinitely, swept only if that same role happened to crash again
// later. Sweeping once here, before the child is even spawned, redacts it
// the very next time this role's supervisor launches, no second crash
// required. A cheap no-op scan when the directory is empty or already
// clean; never throws (report-guard.cjs's own contract).
try {
  reportGuard.sweepReportDir(reportDir);
} catch {
  // same discipline as every other call site in this file — a bug in the
  // wrapping call itself must never block startup
}

const childPathOverride = process.env.MCP_GITLAB_SUPERVISOR_CHILD_PATH; // test-only, see this file's own header
const childScript = childPathOverride ? path.resolve(childPathOverride) : path.join(__dirname, 'server.cjs');
const reportExecArgv = reportGuard.computeReportExecArgv(reportDir);

// TEST-ONLY, never set in production — the same shape as
// MCP_GITLAB_SUPERVISOR_CHILD_PATH above: a whitespace-separated list of
// EXTRA node flags inserted before the child script on its own argv (never
// after — a flag after the script path is the SCRIPT's own argv, not
// node's). Exists so an oracle can force the real child process into a
// genuine V8-level fatal condition on demand (e.g.
// `--max-old-space-size=16`, to force a real heap OOM) without this file
// needing to know about that flag at all in production.
const childExtraArgvOverride = process.env.MCP_GITLAB_SUPERVISOR_CHILD_EXTRA_ARGV;
const childExtraArgv = childExtraArgvOverride ? childExtraArgvOverride.trim().split(/\s+/).filter(Boolean) : [];

const child = spawn(process.execPath, [...reportExecArgv, ...childExtraArgv, childScript], {
  stdio: ['inherit', 'inherit', 'pipe'],
  env: process.env,
});

// Logged AFTER spawn() returns, deliberately (Task #527, gap 2): child.pid
// is populated synchronously the instant spawn() returns, so this line can
// name BOTH pids explicitly and pairably with the "child exited" line below.
appendTimestampedLine(
  logFile,
  `[supervisor] starting supervisor_pid=${process.pid} child_pid=${child.pid} child=${childScript} ` +
    `role=${role || '(unset)'} report_flags=${reportExecArgv.join(' ')}`,
);

let leftover = '';
child.stderr.on('data', (chunk) => {
  let text;
  try {
    text = leftover + chunk.toString('utf8');
  } catch {
    return; // a chunk this process cannot even stringify is not loggable
  }
  const lines = text.split('\n');
  leftover = lines.pop();
  for (const line of lines) {
    captureLine(logFile, line);
  }
});

function flushLeftover() {
  if (leftover) {
    captureLine(logFile, leftover);
    leftover = '';
  }
}

child.on('error', (err) => {
  appendTimestampedLine(logFile, `[supervisor] failed to spawn child: ${err && err.message ? err.message : String(err)}`);
  process.exitCode = 1;
});

child.on('exit', (code, signal) => {
  flushLeftover();
  appendTimestampedLine(
    logFile,
    `[supervisor] child exited supervisor_pid=${process.pid} child_pid=${child.pid} ` +
      `code=${code === null ? 'null' : code} signal=${signal || 'none'}`,
  );
  // Task #527, gap 3 — SECOND sweep point (the first is at startup, above
  // the spawn() call): whatever report a real fatal error just wrote into
  // reportDir (or a crash-loop's worth of them, across launches) gets
  // redacted and swept for retention here — see report-guard.cjs's own
  // header for why this runs unconditionally rather than only when a
  // report is known to exist (cheap no-op scan when there is none, and
  // "was there a report" is not reliably knowable from code/signal alone).
  // This exit-time sweep is NOT the only line of defense: it only runs at
  // all when this supervisor itself survives long enough to see the
  // child's exit event — the startup sweep exists precisely because a
  // bare-abort/fail-fast crash (this Task's own "Known limit", above) can
  // take the supervisor down with it too.
  try {
    reportGuard.sweepReportDir(reportDir);
  } catch {
    // a bug in the wrapping call itself must not take the child's own
    // outcome down with it — same discipline as safeAppend above
  }
  // Best-effort propagation of the child's own outcome to this wrapper's
  // exit code — the LOG ENTRY above, not this exit code, is what this
  // Task's own oracle proves; a signal-terminated child (code === null)
  // propagates as a generic non-zero exit rather than attempting to
  // reproduce the exact 128+signum POSIX convention.
  process.exit(code !== null ? code : 1);
});

// Forward a termination signal this wrapper itself receives to the child,
// so a supervised shutdown (e.g. the launching session itself being torn
// down) reaches the child cleanly instead of orphaning it — the resulting
// exit is still captured by the child.on('exit') handler above either way.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    try {
      child.kill(sig);
    } catch {
      // child already gone — nothing to forward to
    }
  });
}

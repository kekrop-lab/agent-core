// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * mcp-server-liveness — reads a role's own MCP server liveness out of the
 * supervisor log (`tooling/mcp-gitlab/supervisor.cjs`), for
 * `dispatch-guard.cjs`'s fourth leg (#695, child of #687). Required, never
 * run on its own, never wired in `settings.json`; a failure to `require()`
 * it is handled by its one caller exactly like a failure to `require()`
 * `shell-tokenize.cjs` in its siblings (fail-open — the leg is skipped).
 *
 * WHY THIS SIGNAL AND NOT ANOTHER (measured 2026-10-01, see
 * `docs/decisions/dispatch-mcp-check-feasibility.md` for every candidate):
 * a stdio MCP server is a child of the harness, so no hook can ask the
 * harness "is this connection up". What the supervisor DOES leave behind,
 * in `<logDir>/<role>-supervisor.log`, is one `starting` line per launch
 * and one `heartbeat` line every five minutes, each naming
 * `supervisor_pid=` and `child_pid=`, plus one `child exited ... child_pid=`
 * line when the child ends (a clean disconnect and a crash both write it;
 * a whole-tree kill writes nothing). A launch is therefore AN OBSERVABLE
 * PROCESS: `process.kill(pid, 0)` says whether it is still there.
 *
 * THE VERDICT IS THREE-VALUED ON PURPOSE, and only one value ever refuses:
 *   - `alive`   — at least one logged launch has a live child pid and no
 *                 `child exited` line. Evidence from ANY launch counts,
 *                 never only the newest: the same log is shared by every
 *                 session on this project, and a short-lived launch (a
 *                 `claude mcp list` probe, a second session that already
 *                 closed) was measured writing a newer, already-dead line
 *                 while the real session's server kept running.
 *   - `unknown` — no launch line could be read at all (no log, an
 *                 unreadable one, a project that does not use the
 *                 supervisor). Never a refusal: absence of evidence about a
 *                 server is not evidence it is down.
 *   - `dead`    — launches are logged and NONE has a live child. The only
 *                 refusing verdict.
 * Every way this can be wrong lands on `alive`/`unknown` (a recycled pid, a
 * hung process, another session's server) — a missed outage, never a false
 * refusal. The one false-refusal path is a live server whose own launch AND
 * heartbeat lines never reached the log (`supervisor.cjs`'s `safeAppend`
 * swallows a write failure) while older dead launches remain; heartbeats
 * are counted as launch evidence precisely so rotation of the `starting`
 * line cannot cause it.
 *
 * Pure of side effects except reading files and probing pids; both are
 * injectable so the oracle never depends on the real process table.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// Mirrors `bounded-log.cjs`: the active file plus four numbered backups.
const MAX_ROTATED = 4;

const LINE_RE = /^(\S+) \[supervisor\] (starting|heartbeat|child exited) .*?supervisor_pid=(\d+).*?child_pid=(\d+)/;

/** Default pid probe. EPERM means the process exists but is not ours — alive. */
function defaultIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return Boolean(e && e.code === 'EPERM');
  }
}

/**
 * Log files oldest-first: `.4` .. `.1`, then the active file. A rotated backup that does not exist
 * (ENOENT) is skipped. Anything else — the ACTIVE file missing (a rotation in flight: the live
 * launch's lines are in a file we cannot see), or any other read error such as EBUSY/EACCES —
 * makes the picture incomplete, and an incomplete picture is no evidence of death: returns null
 * (the caller's `unknown`). Dead launches in the readable backups must never outvote a live one
 * sitting in the file we could not read.
 */
function readLogLines(logDir, role, readFile) {
  const base = path.join(logDir, role + '-supervisor.log');
  const names = [];
  for (let i = MAX_ROTATED; i >= 1; i--) names.push(base + '.' + i);
  names.push(base);
  const lines = [];
  for (const name of names) {
    let text;
    try {
      text = readFile(name);
    } catch (e) {
      if (name !== base && e && e.code === 'ENOENT') continue;
      return null;
    }
    if (typeof text === 'string') lines.push(...text.split(/\r?\n/));
  }
  return lines;
}

/**
 * Assesses `role`'s server. `opts`: `logDir` (required), `isAlive(pid)`,
 * `readFile(path)` — both injectable. Returns
 * `{ verdict: 'alive'|'dead'|'unknown', launches, last }` where `last` is the
 * newest logged launch (`{ ts, supervisorPid, childPid, exited }`) or null.
 */
function assessRole(role, opts) {
  const isAlive = (opts && opts.isAlive) || defaultIsAlive;
  const readFile = (opts && opts.readFile) || ((p) => fs.readFileSync(p, 'utf8'));
  const lines = readLogLines(opts.logDir, role, readFile);
  if (lines === null) return { verdict: 'unknown', launches: 0, last: null };

  const launches = new Map(); // "sup:child" -> launch record, insertion order = first sighting
  for (const line of lines) {
    const m = LINE_RE.exec(line);
    if (!m) continue;
    const key = m[3] + ':' + m[4];
    let rec = launches.get(key);
    if (!rec) {
      rec = { ts: m[1], supervisorPid: Number(m[3]), childPid: Number(m[4]), exited: false };
      launches.set(key, rec);
    }
    if (m[2] === 'child exited') rec.exited = true;
    else rec.ts = m[1]; // newest sighting of this launch
  }

  const all = [...launches.values()];
  if (all.length === 0) return { verdict: 'unknown', launches: 0, last: null };
  const last = all[all.length - 1];
  const alive = all.some((l) => !l.exited && isAlive(l.childPid));
  return { verdict: alive ? 'alive' : 'dead', launches: all.length, last };
}

module.exports = { assessRole, defaultIsAlive };

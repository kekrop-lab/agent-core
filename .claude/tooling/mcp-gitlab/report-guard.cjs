// VENDORED from agent-core@v2.26.0 — do not edit here; open a task in agent-core
/*
 * report-guard.cjs — closes the three gaps Task #527 found in
 * `supervisor.cjs`'s handling of the ONE non-zero child exit it ever
 * recorded (`code=3221226505` / `0xC0000409`, signal=none, no stderr): the
 * child ran without Node's own built-in diagnostic-report facility wired in
 * at all, so a fatal V8 error (OOM, stack overflow, an internal abort) left
 * nothing beyond the bare exit code behind. This module owns exactly two
 * things, kept apart from `supervisor.cjs`'s own spawn/log plumbing the same
 * way `bounded-log.cjs`/`log-redact.cjs` are kept apart from it:
 *
 *   1. WHICH NODE CLI FLAGS TO PASS THE CHILD so a fatal error actually
 *      produces a report, in the log directory this project already
 *      bounds and rotates (`computeReportExecArgv`).
 *   2. WHAT HAPPENS TO A REPORT ONCE IT EXISTS — redaction and retention
 *      (`sweepReportDir`, `redactReportFile`), called after the child exits.
 *
 * WHY REDACT AT ALL WHEN `--report-exclude-env`/`--report-exclude-network`
 * EXIST. Two independent reasons, not one belt-and-braces afterthought:
 *   - Those two flags are NOT available on every Node this project might run
 *     under — `computeReportExecArgv` below checks
 *     `process.allowedNodeEnvironmentFlags` (the same official
 *     flag-support-detection mechanism Node itself exposes) rather than
 *     assuming they exist, and omits whichever one this process's own Node
 *     does not recognize. Where `--report-exclude-env` is unavailable, a
 *     report Node actually writes still carries `environmentVariables`
 *     verbatim — this module's own redaction pass is what keeps a
 *     secret-shaped value out of it in that case, the same
 *     `tooling/mcp-gitlab/log-redact.cjs` pass `supervisor.cjs`'s captured
 *     stderr and `call-journal.cjs`'s `reason` field already go through.
 *   - Even where the flags ARE available, `--report-exclude-env` only
 *     strips the `environmentVariables` object — it does not touch the
 *     report's own `commandLine`/`userLimits`/native-stack sections, none of
 *     which this project's own PAT or a CI-style token is expected to reach
 *     under normal credential custody (`field-notes.md` §6/§7), but a
 *     defense-in-depth scan costs nothing on a file this small and this
 *     rare (one per crash, never per call). Redacting unconditionally,
 *     rather than only when the CLI flags are unavailable, is the simpler
 *     and strictly safer of the two designs — this module always does it.
 *
 * NEVER THROWS (this family's shared contract — `bounded-log.cjs`'s own
 * header, extended here): a missing/unwritable report directory, a report
 * file that vanishes between listing and reading it, or a rotation failure
 * mid-sweep all collapse to a silently-dropped step, never a thrown error
 * that could take the supervised child down with it.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { redactSecrets } = require('./log-redact.cjs');

// A report is one file per crash, not a growing append-only stream —
// bounded-log.cjs's byte-rotation model does not apply to it. This module
// instead keeps at most REPORT_MAX_FILES most-recent reports, and re-checks
// a total-byte budget on top, so a crash LOOP (the exact failure mode a
// "one file per crash, no cap" design invites) cannot fill the disk either.
// Recorded in prose, per this project's own "record the cap rather than
// leaving it implicit in code" convention (project_params.md §10).
const REPORT_MAX_FILES = 20;
const REPORT_MAX_TOTAL_BYTES = 5 * 1024 * 1024; // 5 MiB

// Node's own default report filename shape: report.<yyyymmdd>.<hhmmss>.
// <pid>.<threadId>.<seq>.json — this module never sets --report-filename
// (which would force every report from every crash onto ONE fixed name,
// each one overwriting the last), so detection matches on the fixed
// prefix/suffix Node itself always uses, not a hardcoded full pattern.
const REPORT_FILE_PATTERN = /^report\..*\.json$/;

/** True iff this process's own Node recognizes `flag` as a valid CLI flag — the official detection Node itself exposes, never a version-number guess. */
function nodeSupportsFlag(flag) {
  try {
    return Boolean(process.allowedNodeEnvironmentFlags && process.allowedNodeEnvironmentFlags.has(flag));
  } catch {
    return false;
  }
}

/**
 * The Node CLI flags `supervisor.cjs` prepends to the child's own argv so a
 * fatal error (OOM, stack overflow, an internal V8/engine abort — Task
 * #527's own crash class) leaves a diagnostic report in `reportDir`, the
 * SAME directory this role's bounded, rotated logs already live in.
 * `--report-exclude-env`/`--report-exclude-network` are appended only when
 * this process's own Node recognizes them (see this file's header) — never
 * assumed present.
 */
function computeReportExecArgv(reportDir) {
  const flags = ['--report-on-fatalerror', `--report-directory=${reportDir}`];
  if (nodeSupportsFlag('--report-exclude-env')) flags.push('--report-exclude-env');
  if (nodeSupportsFlag('--report-exclude-network')) flags.push('--report-exclude-network');
  return flags;
}

/** Every `report.*.json` file currently in `dir` — an empty array, never a throw, when `dir` does not exist or cannot be listed. */
function listReportFiles(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((n) => REPORT_FILE_PATTERN.test(n)).map((n) => path.join(dir, n));
}

/**
 * Rewrites `filePath` with every secret-shaped `env` value (default
 * `process.env`, overridable — the same `redactSecrets(text, env)` shape
 * `log-redact.cjs` itself exposes, so an oracle can inject a fake env
 * without mutating the real process environment) redacted out, per this
 * file's own header. A no-op write (content already carried no secret) is
 * skipped. NEVER THROWS: every failure returns `{ok:false, error}`.
 */
function redactReportFile(filePath, env) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const redacted = redactSecrets(content, env);
    if (redacted !== content) {
      fs.writeFileSync(filePath, redacted);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

/**
 * Redacts every report file currently in `dir` (see `redactReportFile`),
 * then enforces retention: newest-first by mtime, keeping at most
 * `maxFiles` files and at most `maxTotalBytes` combined — whichever cap is
 * hit first stops further files from being kept; everything past that point
 * is deleted (best-effort; an unlink failure is swallowed, matching
 * `bounded-log.cjs`'s own rotation discipline). Called by `supervisor.cjs`
 * once, right after the child exits — see that file's own `child.on('exit'
 * ...)` handler. NEVER THROWS.
 */
function sweepReportDir(dir, opts) {
  const options = opts || {};
  const maxFiles = options.maxFiles || REPORT_MAX_FILES;
  const maxTotalBytes = options.maxTotalBytes || REPORT_MAX_TOTAL_BYTES;
  const env = options.env; // undefined => redactReportFile falls back to process.env
  try {
    const files = listReportFiles(dir);
    for (const f of files) redactReportFile(f, env);

    const withStats = [];
    for (const f of files) {
      try {
        const st = fs.statSync(f);
        withStats.push({ file: f, mtimeMs: st.mtimeMs, size: st.size });
      } catch {
        // vanished between readdir and stat — nothing left to sweep for it
      }
    }
    withStats.sort((a, b) => b.mtimeMs - a.mtimeMs); // newest first

    let keptCount = 0;
    let keptBytes = 0;
    for (const entry of withStats) {
      if (keptCount < maxFiles && keptBytes + entry.size <= maxTotalBytes) {
        keptCount += 1;
        keptBytes += entry.size;
      } else {
        try {
          fs.unlinkSync(entry.file);
        } catch {
          // best-effort — the next sweep will try again
        }
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

module.exports = {
  computeReportExecArgv,
  listReportFiles,
  redactReportFile,
  sweepReportDir,
  REPORT_MAX_FILES,
  REPORT_MAX_TOTAL_BYTES,
  REPORT_FILE_PATTERN,
};

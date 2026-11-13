// VENDORED from agent-core@v2.31.1 — do not edit here; open a task in agent-core
/*
 * call-journal.cjs — the server's own call journal (Task #498's second
 * piece): one record per `tools/call`, naming which tool ran, which
 * role-scoped server it ran against, the outcome, the refusal reason where
 * there is one, and how long it took. `server.cjs`'s `handleToolsCall`
 * calls `record()` at every exit point of that function — see its own
 * comments at each call site for exactly which outcome bucket applies.
 *
 * OUTCOME VOCABULARY — deliberately reused from `server.cjs`'s OWN already
 * documented taxonomy ("A REFUSED PRECONDITION IS A TOOL RESULT, NEVER A
 * TRANSPORT ERROR", that file's header), not invented fresh here:
 *   - "ok"      — the tool ran and returned a non-error result.
 *   - "refusal" — the tool result carries `isError: true` — a business
 *     refusal from the handler itself, OR the per-role permission gate
 *     refusing before the handler ever ran (`server.cjs`'s own comment:
 *     "the SAME tool result bucket as a handler's own business refusal").
 *   - "error"   — a transport-level JSON-RPC error: unknown tool name,
 *     malformed `tools/call` params, an unrecognized/unset
 *     `MCP_GITLAB_ROLE`, a schema-validation failure, or a handler that
 *     threw.
 *   - "disconnect" — Task #553, NOT a `tools/call` outcome at all (`tool`
 *     is always `null` on this one): recorded once, from `server.cjs`'s own
 *     `main()`, when its stdin `readline` interface fires `close` — the
 *     client's pipe was closed, an orderly disconnect distinct from a hard
 *     process kill (which never reaches this line, or any other JS in this
 *     process, at all). `reason` carries this process's own uptime in
 *     milliseconds. Kept as its own value, never folded into "ok"/"error",
 *     because it answers a different question than a call outcome does:
 *     not "how did a call finish" but "why did this process stop accepting
 *     calls at all".
 *
 * ONE JOURNAL FILE PER ROLE — `<logDir>/<role>-journal.log` — bounded and
 * rotated through `bounded-log.cjs` (this project's fixed cap). `record()` NEVER THROWS: every failure is
 * swallowed internally (mirroring `bounded-log.cjs`'s own "never take the
 * server down" contract one level up), so a caller never needs its own
 * try/catch around this call.
 *
 * NO SECRET EVER REACHES THIS FILE (Task #498's other hard requirement):
 * the journal records ONLY tool name / role / outcome / a redacted, capped
 * `reason` string / duration — never the call's own `arguments` object,
 * which is the one place a caller-supplied secret-shaped value could
 * plausibly appear (e.g. `variable_set`'s own `value` argument). `reason`
 * itself is still passed through `redactSecrets()` before it is written,
 * as a second line of defense — see `log-redact.cjs`'s own header for the
 * mechanism and what it can and cannot catch.
 */

'use strict';

const path = require('path');
const boundedLog = require('./bounded-log.cjs');
const logPaths = require('./log-paths.cjs');
const { redactSecrets } = require('./log-redact.cjs');

// A journal line's own reason text is capped independently of
// bounded-log.cjs's whole-file rotation cap — a single verbose reason
// should not be able to dominate the file's own rotation budget on its
// own, and a capped reason is still useful for diagnosis.
const REASON_MAX_LENGTH = 500;

const JOURNAL_MAX_BYTES = boundedLog.DEFAULT_MAX_BYTES_PER_FILE;
const JOURNAL_MAX_FILES = boundedLog.DEFAULT_MAX_FILES;

/** The absolute path of `role`'s own journal file (exported for the oracle, and for a caller that wants to read it back). */
function journalFilePath(role) {
  const safeRole = typeof role === 'string' && role.trim() !== '' ? role.trim() : 'unknown-role';
  return path.join(logPaths.resolveLogDir(), `${safeRole}-journal.log`);
}

/**
 * This process's memory at the moment a line is written, in integer bytes —
 * lets a silent native crash (exit 0xC0000409, no stderr) be correlated with
 * memory growth in the lines before it. A sampling failure yields null: the
 * line itself must still be written (the never-throws rule above).
 */
function sampleMemory() {
  try {
    const m = process.memoryUsage();
    return {
      rss: m.rss,
      heapTotal: m.heapTotal,
      heapUsed: m.heapUsed,
      external: m.external,
      arrayBuffers: m.arrayBuffers,
    };
  } catch {
    return null;
  }
}

/**
 * Records one call-outcome line. `entry`:
 *   { tool, role, outcome: "ok"|"refusal"|"error", reason, durationMs }
 * `tool`/`role`/`reason`/`durationMs` may all be null/absent — a call that
 * never resolved a tool name or a role still gets journaled, honestly,
 * rather than silently dropped. NEVER THROWS (this module's own header).
 */
function record(entry) {
  try {
    const e = entry || {};
    const role = typeof e.role === 'string' && e.role.trim() !== '' ? e.role.trim() : null;
    let reason = null;
    if (typeof e.reason === 'string' && e.reason.length > 0) {
      reason = redactSecrets(e.reason);
      if (reason.length > REASON_MAX_LENGTH) reason = `${reason.slice(0, REASON_MAX_LENGTH)}...[truncated]`;
    }
    const line = JSON.stringify({
      ts: new Date().toISOString(),
      mem: sampleMemory(),
      server: role ? `mcp-gitlab-${role}` : null,
      role,
      tool: typeof e.tool === 'string' && e.tool.length > 0 ? e.tool : null,
      outcome: e.outcome || null,
      reason,
      durationMs: typeof e.durationMs === 'number' && Number.isFinite(e.durationMs) ? Math.round(e.durationMs) : null,
    });
    boundedLog.appendBounded(journalFilePath(role), line, {
      maxBytes: JOURNAL_MAX_BYTES,
      maxFiles: JOURNAL_MAX_FILES,
    });
  } catch {
    // never let a journaling failure affect the caller (this Task's hard
    // requirement: a logging failure must never take the server down)
  }
}

module.exports = { record, journalFilePath };

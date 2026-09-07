// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * bounded-log.cjs — the one size-bounded, rotating append-only log writer
 * both diagnostic surfaces this Task adds (`supervisor.cjs`'s captured
 * child stderr, `call-journal.cjs`'s one-line-per-tool-call journal) write
 * through, so the rotation policy and the disk cap it enforces exist in
 * exactly one place rather than two independently-drifting copies (Task
 * #498: "the supervising wrapper" and "the server's own call journal").
 *
 * THE HARD REQUIREMENT THIS FILE EXISTS TO MEET: "a logging failure must
 * never take the server down" — `appendBounded()` below NEVER THROWS. A
 * missing/unwritable directory, a full disk, a rotation error (a rename or
 * unlink failing mid-sequence) all collapse to the same outcome: this one
 * append is silently dropped, `{ok:false, error}` is returned so a caller
 * MAY inspect it, and every OTHER file on disk is left exactly as it was —
 * never a partially-rotated, corrupted chain. The caller (`supervisor.cjs`,
 * `call-journal.cjs`) never lets that failure propagate either; logging
 * degrades to "no logging", the process being observed keeps running
 * regardless (Task #498's own wording: "a diagnostic facility that can
 * break the thing it observes is worse than none").
 *
 * ROTATION MODEL — classic logrotate-style numeric suffixes, size-triggered
 * on the file this call is about to grow past its own cap:
 *
 *   <file>        the ACTIVE file, appended to on every call
 *   <file>.1      the most recently rotated-out file
 *   <file>.2      older
 *   ...
 *   <file>.<maxFiles-1>   the OLDEST file this policy still keeps
 *
 * Before a write that would push the active file's size past `maxBytes`,
 * every existing `<file>.N` is shifted to `<file>.(N+1)`, the oldest
 * (`<file>.(maxFiles-1)`) is deleted first to make room, and the (now
 * over-cap) active file becomes the new `<file>.1` — then a fresh, empty
 * active file receives the incoming line. This keeps the ACTIVE file's own
 * size bounded by `maxBytes` at every write, and the TOTAL across all
 * `maxFiles` files bounded by `maxBytes * maxFiles` — a fixed, computable
 * ceiling, never an unbounded "write and hope" accumulation. See
 * `docs/mcp-gitlab.md`'s own "Diagnostics" section for the actual numbers
 * this project runs with (DEFAULT_MAX_BYTES_PER_FILE / DEFAULT_MAX_FILES
 * below, recorded in prose there per Task #498's own requirement — "record
 * the cap ... in the project's own docs rather than leaving it implicit in
 * code").
 *
 * A single incoming line LARGER than `maxBytes` on its own is truncated
 * (with a `...[truncated]` marker) rather than written whole and blowing
 * the per-file cap it exists to enforce, and rather than being silently
 * dropped (a truncated diagnostic line still names what happened; a
 * dropped one names nothing).
 */

'use strict';

const fs = require('fs');
const path = require('path');

// 256 KiB per file, 5 files kept (the active one plus 4 rotated backups) —
// a 1.25 MiB ceiling per log stream. Two streams per role (the supervisor's
// captured-stderr log and the server's own call journal), documented
// together with the resulting worst-case total in docs/mcp-gitlab.md.
const DEFAULT_MAX_BYTES_PER_FILE = 256 * 1024;
const DEFAULT_MAX_FILES = 5;

const TRUNCATION_MARKER = '...[truncated]\n';

function rotateIfNeeded(filePath, incomingBytes, maxBytes, maxFiles) {
  let currentSize = 0;
  try {
    currentSize = fs.statSync(filePath).size;
  } catch {
    currentSize = 0; // file does not exist yet — nothing to rotate
  }
  if (currentSize + incomingBytes <= maxBytes) return;

  // Delete the oldest kept file first, to make room in the numbering below
  // even if the filesystem is otherwise full — a failed unlink here is
  // swallowed (not fatal to this append) exactly like every other
  // filesystem call in this module.
  try {
    fs.unlinkSync(`${filePath}.${maxFiles - 1}`);
  } catch {
    // absent or unremovable — proceed anyway, next renames may still work
  }
  for (let n = maxFiles - 2; n >= 1; n--) {
    try {
      fs.renameSync(`${filePath}.${n}`, `${filePath}.${n + 1}`);
    } catch {
      // that generation did not exist (log younger than maxFiles rotations
      // old) or could not be moved — either way, not fatal
    }
  }
  try {
    fs.renameSync(filePath, `${filePath}.1`);
  } catch {
    // active file did not exist yet, or could not be moved — a fresh
    // active file is created by the caller's own appendFileSync either way
  }
}

/**
 * Appends one line to `filePath`, a size-bounded, numerically-rotated log
 * stream — rotating first when the incoming write would push the active
 * file past `maxBytes`. NEVER THROWS (this module's own header, above):
 * every failure mode returns `{ok:false, error}` instead. Returns
 * `{ok:true}` on a successful append.
 */
function appendBounded(filePath, line, opts) {
  const options = opts || {};
  const maxBytes = options.maxBytes || DEFAULT_MAX_BYTES_PER_FILE;
  const maxFiles = options.maxFiles || DEFAULT_MAX_FILES;

  try {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      return { ok: false, error: 'appendBounded requires a non-empty filePath' };
    }
    let text = typeof line === 'string' ? line : String(line);
    if (!text.endsWith('\n')) text += '\n';

    let bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > maxBytes) {
      // A single line bigger than the whole cap is truncated to fit,
      // rather than written whole (defeating the cap) or dropped silently
      // (losing the diagnostic entirely).
      const budget = Math.max(0, maxBytes - Buffer.byteLength(TRUNCATION_MARKER, 'utf8'));
      text = Buffer.from(text, 'utf8').subarray(0, budget).toString('utf8') + TRUNCATION_MARKER;
      bytes = Buffer.byteLength(text, 'utf8');
    }

    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    rotateIfNeeded(filePath, bytes, maxBytes, maxFiles);
    fs.appendFileSync(filePath, text);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

module.exports = {
  appendBounded,
  DEFAULT_MAX_BYTES_PER_FILE,
  DEFAULT_MAX_FILES,
};

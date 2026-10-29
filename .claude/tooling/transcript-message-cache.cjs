#!/usr/bin/env node
// VENDORED from agent-core@v2.19.0 — do not edit here; open a task in agent-core
/*
 * tooling/transcript-message-cache.cjs — the incremental, append-only reader
 * behind agent-core Task #602's own affordability requirement: once
 * `tools/lib/token-split-resolve.cjs`'s `resolveTokenSplit` is swept on
 * every report-touching MCP call (not just once at `report_finalize`), its
 * own Step 2 (`bucketAgentMessages()`, `tooling/mine-dispatch-tokens.cjs`)
 * would otherwise re-parse the SAME 3-5 MB sub-agent transcript file on
 * every single sweep of a multi-round Task — this module is what makes that
 * affordable instead.
 *
 * THE CORE FACT THIS MODULE LEANS ON: a sub-agent transcript is APPEND-ONLY.
 * Claude Code never rewrites a line once written (only ever appends a new
 * one) until the whole file is eventually pruned outright (its own ~30-day
 * cleanup cycle). A cache keyed on "how many bytes of this file have I
 * already turned into deduped messages" can therefore trust everything
 * already processed and only ever needs to read the TAIL past that point —
 * unless the file shrank, which means the append-only assumption itself was
 * violated (a rotation/truncation this module has never observed but
 * refuses to trust silently either way — see `getMessagesIncremental()`'s
 * own "shrunk" branch).
 *
 * WHY THE CACHE STORES DEDUPED PER-MESSAGE DATA, NOT PRE-BUCKETED
 * PER-WINDOW TOTALS — a deliberate design choice, stated here because the
 * Task's own text describes "per-window totals" and a reader comparing the
 * two should not conclude one was simply forgotten. A dispatches[] window's
 * OWN boundary set changes on almost every call that would trigger a sweep
 * in the first place (`report_append_dispatch` appends a fresh window,
 * `status_transition`'s round-open does too) — caching a bucketing result
 * KEYED TO one window configuration would invalidate on nearly every call,
 * forcing a full re-read anyway and defeating the entire point. Per-message
 * data, by contrast, is bucketing-INDEPENDENT: re-bucketing an in-memory
 * Map of a few hundred-to-few-thousand already-deduped messages against a
 * freshly-changed window list is a cheap, purely in-process computation
 * (`mine-dispatch-tokens.cjs`'s own `bucketMessages()`), never a file read.
 * This is what actually delivers "the accumulated per-window totals" the
 * Task's own text asks for — computed fresh, correctly, from a cache that
 * never goes stale when the ONE thing that changes between sweeps
 * (dispatches[]'s own window set) changes.
 *
 * NOTHING ACCUMULATES HERE EITHER — the cache's own dedup Map is keyed by
 * `message.id`, and merging a freshly-read tail into it is always a plain
 * overwrite (`Map.set`), never a sum: re-processing an already-counted
 * message.id (the checkpoint-then-final streaming case this project's own
 * mining logic already tolerates — `mine-dispatch-tokens.cjs`'s own header)
 * lands on the exact same last-value-wins semantics whether it happens in
 * one full read or split across several incremental ones. This is what
 * makes "the message.id dedupe set is what makes the re-read safe" true
 * without any extra bookkeeping: replaying the same tail twice is a no-op.
 *
 * THE OFFSET/SIZE INVARIANT — "byte offset" ALWAYS MEANS "immediately after
 * the last COMPLETE (newline-terminated) line consumed", NEVER an arbitrary
 * byte count. A transcript can be actively growing while this module reads
 * it (the dispatch that owns it may still be running); a read that lands
 * mid-line would either crash on invalid JSON or, worse, silently miss the
 * back half of a real record. `readTailLines()` below only ever advances
 * past a line it saw a trailing `\n` for, leaving any trailing partial line
 * unconsumed — the NEXT read (whenever the file has grown again) picks it
 * back up as part of its own tail. This is also what keeps a UTF-8 multi-
 * byte character safe across a read boundary: `\n` (U+000A) is a complete,
 * single ASCII byte that can never itself be a continuation byte of, or be
 * straddled by, a multi-byte UTF-8 sequence — so a byte offset that always
 * sits immediately after a `\n` is always a valid character boundary too.
 *
 * ATOMICITY — "the cache offset and the totals it produced advance as ONE
 * unit" (the Task's own words). This module never writes the offset and the
 * messages separately: `getMessagesIncremental()` computes the WHOLE next
 * cache state (new size, merged messages) in memory first, then persists it
 * with ONE `writeCacheAtomic()` call — write to a sibling temp file, then
 * `fs.renameSync` it into place (atomic within one directory, on every
 * platform this project runs on). A crash before that rename leaves the
 * OLD cache (or none) exactly as it was; the next call re-reads the
 * identical tail from the same stale offset — never skips it — and the
 * message.id dedup above makes that re-read produce the exact same answer,
 * never a doubled one.
 *
 * A GENUINELY DELETED transcript (Claude Code's own pruning) is NOT this
 * module's concern to paper over: `getMessagesIncremental()` lets
 * `fs.statSync`'s own `ENOENT` propagate to its caller — the same
 * "caller already checked existsSync" discipline
 * `tools/lib/token-split-resolve.cjs` already applies to every other
 * transcript path it touches — rather than inventing a "found nothing, but
 * why" answer this module has no evidence to back.
 *
 * The cache is a PURE ACCELERATOR — deleting the sidecar file next to a
 * transcript changes nothing about the eventual numbers, only how much work
 * producing them costs (a cold read instead of a warm one). See
 * `tests/transcript-message-cache.test.sh` for the property proofs: ten
 * consecutive warm sweeps over an unchanged fixture are byte-identical to
 * one; a run interleaved with real appends matches one cold full read at
 * the end; a warm sweep never even opens the transcript file (asserted via
 * this module's own internal, test-only open counter, `_debugOpenCount`);
 * cold and warm answers agree exactly.
 *
 * SURVIVES AN MCP SERVER RESTART — a small JSON sidecar file, one per
 * transcript, living as `<transcript-path>.usage-cache.json` right next to
 * the transcript it caches (never in-process state, per the Task's own
 * requirement) — the exact "sibling of the journal, not the process"
 * placement `tooling/dispatch-token-journal.cjs`'s own header already
 * established for its own journal file, one directory up.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { parseUsageLine, bucketMessages } = require('./mine-dispatch-tokens.cjs');

const CACHE_SUFFIX = '.usage-cache.json';
const CACHE_SCHEMA = 'transcript-usage-cache/1';

// Test-only instrumentation (agent-core Task #602): incremented exactly once
// per real `fs.openSync` of a TRANSCRIPT file (never the sidecar cache file
// itself) — the property a warm sweep is required to prove ("performs no
// read of that file"). Never read or reset by production code; a test
// resets it via `_resetDebugOpenCountForTests()` and asserts on
// `_debugOpenCount` directly.
let _debugOpenCount = 0;

function cachePathForTranscript(transcriptPath) {
  return `${transcriptPath}${CACHE_SUFFIX}`;
}

/**
 * Reads and validates the sidecar cache for one transcript — `null` for
 * every shape this module does not trust (absent, unreadable, malformed
 * JSON, wrong/missing schema marker, a non-numeric/negative size, a
 * missing `messages` object): "no usable cache" and "genuinely no cache
 * file" are deliberately the SAME outcome here, both meaning "do a full
 * read" — this module never distinguishes "corrupted" from "absent" for a
 * file that exists only to be regenerated on demand.
 */
function readCache(cachePath) {
  if (!fs.existsSync(cachePath)) return null;
  let raw;
  try {
    raw = fs.readFileSync(cachePath, 'utf8');
  } catch {
    return null;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  if (parsed.schema !== CACHE_SCHEMA) return null;
  if (typeof parsed.size !== 'number' || parsed.size < 0) return null;
  if (!parsed.messages || typeof parsed.messages !== 'object' || Array.isArray(parsed.messages)) return null;
  return parsed;
}

/**
 * Writes `data` to `cachePath` atomically — a sibling temp file, then
 * `fs.renameSync` into place — so a reader never observes a partially
 * written cache and a crash mid-write never corrupts the previous, still
 * valid one (this file's own header, "ATOMICITY").
 */
function writeCacheAtomic(cachePath, data) {
  const dir = path.dirname(cachePath);
  const tmpPath = path.join(dir, `.${path.basename(cachePath)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(tmpPath, JSON.stringify(data), 'utf8');
  fs.renameSync(tmpPath, cachePath);
}

/**
 * Reads the byte range `[fromSize, toSize)` of `transcriptPath` and returns
 * only its COMPLETE (newline-terminated) lines — see this file's own header,
 * "THE OFFSET/SIZE INVARIANT", for why a trailing partial line is always
 * left unconsumed rather than guessed at. Returns
 * `{lines: string[], consumedSize}` — `consumedSize` is `fromSize` plus the
 * exact byte length of every complete line returned (their own trailing
 * newline included); the caller's next cache write MUST persist this value,
 * never `toSize` itself, or a partial trailing line would be silently
 * skipped forever.
 */
function readTailLines(transcriptPath, fromSize, toSize) {
  const length = toSize - fromSize;
  if (length <= 0) return { lines: [], consumedSize: fromSize };
  const fd = fs.openSync(transcriptPath, 'r');
  _debugOpenCount += 1;
  let read = 0;
  let buffer;
  try {
    buffer = Buffer.alloc(length);
    while (read < length) {
      const bytes = fs.readSync(fd, buffer, read, length - read, fromSize + read);
      if (bytes === 0) break; // EOF reached earlier than stat() promised (a concurrent truncation) — stop, never spin.
      read += bytes;
    }
  } finally {
    fs.closeSync(fd);
  }
  const text = buffer.subarray(0, read).toString('utf8');
  const lastNewline = text.lastIndexOf('\n');
  if (lastNewline === -1) {
    return { lines: [], consumedSize: fromSize }; // no complete line in this tail yet — deferred to the next read.
  }
  const complete = text.slice(0, lastNewline + 1);
  const lines = complete
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return { lines, consumedSize: fromSize + Buffer.byteLength(complete, 'utf8') };
}

/**
 * Returns the deduped message-usage Map for `transcriptPath`
 * (`msgId -> {usage, ts}`) — IDENTICAL to what
 * `tooling/mine-dispatch-tokens.cjs`'s own `dedupMessages(transcriptPath)`
 * returns from a full read, but computed incrementally against the sidecar
 * cache this module owns (this file's own header has the full design
 * record). Throws whatever `fs.statSync` throws (including `ENOENT`) when
 * `transcriptPath` does not exist — the caller's job to have already
 * checked, exactly like every other transcript-path use in
 * `tools/lib/token-split-resolve.cjs`.
 */
function getMessagesIncremental(transcriptPath) {
  const stat = fs.statSync(transcriptPath);
  const cachePath = cachePathForTranscript(transcriptPath);
  const cached = readCache(cachePath);

  if (cached && cached.size === stat.size) {
    // Warm, unchanged — NOT EVEN A `fs.openSync` of the transcript (Task
    // #602's own affordability test: a warm sweep must perform no read of
    // that file). `fs.statSync` above is a metadata call, not a content
    // read — it is the "one stat" the Task's own text explicitly allows.
    return new Map(Object.entries(cached.messages));
  }

  let baseMessages = new Map();
  let fromSize = 0;
  if (cached && stat.size > cached.size) {
    // Grown — trust the cache, read only the tail.
    baseMessages = new Map(Object.entries(cached.messages));
    fromSize = cached.size;
  }
  // `cached === null` (no usable cache at all), OR `stat.size < cached.size`
  // (shrunk/truncated — the append-only assumption was violated, this
  // file's own header): discard whatever was cached and re-read from byte
  // 0, exactly like a machine that has never seen this transcript before.

  const { lines, consumedSize } = readTailLines(transcriptPath, fromSize, stat.size);
  for (const raw of lines) {
    const parsed = parseUsageLine(raw);
    if (!parsed) continue;
    baseMessages.set(parsed.msgId, { usage: parsed.usage, ts: parsed.ts });
  }

  // Advance the offset and the messages it produced TOGETHER, in ONE atomic
  // write (this file's own header, "ATOMICITY") — a crash before this call
  // leaves the OLD cache (or none) in place, so the next call re-reads the
  // exact same tail, never skips it; the message.id-keyed Map makes that
  // re-read idempotent regardless.
  try {
    writeCacheAtomic(cachePath, {
      schema: CACHE_SCHEMA,
      size: consumedSize,
      messages: Object.fromEntries(baseMessages),
    });
  } catch {
    // A cache write failure (e.g. a read-only filesystem, a permission
    // error) never invalidates the ANSWER this call already computed in
    // memory — the cache is a pure accelerator (this file's own header);
    // losing the write only means the NEXT call pays full price again.
  }

  return baseMessages;
}

/**
 * `tooling/mine-dispatch-tokens.cjs`'s own `bucketAgentMessages(path,
 * windows)`, but backed by `getMessagesIncremental()` above instead of a
 * full re-read every call — the ONE call site
 * `tools/lib/token-split-resolve.cjs`'s Step 2 needs. Reuses
 * `bucketMessages()` verbatim (the pure bucketing walk `mine-dispatch-
 * tokens.cjs` already extracted for exactly this reuse) — never a second
 * bucketing implementation.
 */
function bucketAgentMessagesCached(transcriptPath, windows) {
  const messages = getMessagesIncremental(transcriptPath);
  return bucketMessages(messages, windows);
}

function _resetDebugOpenCountForTests() {
  _debugOpenCount = 0;
}

function _getDebugOpenCountForTests() {
  return _debugOpenCount;
}

module.exports = {
  cachePathForTranscript,
  readCache,
  writeCacheAtomic,
  readTailLines,
  getMessagesIncremental,
  bucketAgentMessagesCached,
  _resetDebugOpenCountForTests,
  _getDebugOpenCountForTests,
};

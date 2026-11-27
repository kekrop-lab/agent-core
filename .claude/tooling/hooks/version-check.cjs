#!/usr/bin/env node
// VENDORED from agent-core@v2.39.1 — do not edit here; open a task in agent-core
/*
 * agent-core version-check — a SessionStart hook. Advisory only: it
 * compares the tag pinned in the consumer's own vendoring manifest
 * (.claude/instructions.yml) against the latest release tag of agent-core
 * itself, and — when the pin is behind — emits a single JSON object on
 * stdout carrying both delivery channels a SessionStart hook has: the
 * top-level `systemMessage` field, which is what Claude Code actually shows
 * to the human (plain stdout on this hook type is added to the MODEL's
 * context only, never rendered to the user in the normal chat view), and
 * `hookSpecificOutput.additionalContext`, so the agent also learns about the
 * drift and can offer to run /sync-instructions instead of being handed a
 * raw JSON blob as its context.
 *
 * This is a Node .cjs script, not a bash SessionStart hook, for the same
 * reason session-hygiene.cjs (the PreToolUse guard) is: `node` is already a
 * hard precondition of the `tooling` layer (bootstrap.sh checks for it before
 * writing anything), and a bash hook would not run on a Windows consumer.
 *
 * Failure mode is CRITICAL, not a nice-to-have: a missing manifest, missing
 * `git`, an unreachable GitLab, a timed-out `git ls-remote`, or unparsable
 * output must never throw, never block, and never fail the session — they
 * all degrade to silence. The single `main()` call below is wrapped in one
 * try/catch and the process always exits 0, on every path.
 *
 * CACHE + BACKGROUND REFRESH. The hook's own `git ls-remote` is normally the
 * session's FIRST network call to that host — cold DNS, cold TLS, on Windows
 * a Git Credential Manager provider probe — so it is the slowest case, and it
 * routinely exceeds the 5s budget below. A silent degrade at exactly the
 * moment a warning should fire is indistinguishable, from the consumer's
 * side, from "you are current". So a successful live lookup is cached at
 * `<project>/.claude/version-check-cache.json` (source URL, resolved latest
 * tag, checkedAt ISO timestamp), written atomically (temp file in the same
 * directory, then renamed — a concurrent reader never sees a half-written
 * file). When the live lookup fails for ANY reason (timeout included) and a
 * cache exists for the SAME source, the warning is served from that cache
 * instead, explicitly marked as cached and dated, so a consumer never reads
 * silence as "you are current" when the truth is "the network was too slow
 * to ask". In the same failure path a DETACHED background process — this
 * same script, re-invoked with `--refresh-only <source>` — is spawned to
 * retry the lookup under a much more generous budget and refresh the cache
 * for the NEXT session; the hook never waits for it (`spawn(...).unref()`,
 * `windowsHide: true` so no console window flashes on a Windows consumer).
 *
 * Honest remaining limit: the very FIRST run on a machine — no cache yet —
 * combined with a slow/unreachable network is still silent this session; the
 * background refresh (or the next session's own live attempt) is what
 * reports correctly from then on. This is deliberate, not an oversight: the
 * cache can only ever be as good as some earlier successful lookup, and there
 * is no honest answer to give before one has ever happened.
 *
 * Test-only escape hatch: VERSION_CHECK_TEST_LS_REMOTE_TIMEOUT_MS, read only
 * if set, overrides the live lookup's own budget (LS_REMOTE_TIMEOUT_MS
 * below) — it exists solely so tests/version-check.test.sh can exercise the
 * timeout path against a fake `git` shim without a multi-second sleep. It has
 * no effect on the background refresh's own (separate, larger) budget. A real
 * consumer session never sets this variable.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync, spawn } = require('child_process');

// Kept short and hard: this hook runs once per session start and must never
// make a session wait on a slow/unreachable network. See the file header's
// "Test-only escape hatch" paragraph for why an env override exists at all.
const LS_REMOTE_TIMEOUT_MS = Number(process.env.VERSION_CHECK_TEST_LS_REMOTE_TIMEOUT_MS) || 5000;

// The detached background refresh outlives the hook that spawned it, so it
// can afford a budget an order of magnitude more generous than the
// interactive one above — tens of seconds, not 5s — without ever making any
// session wait on it.
const BACKGROUND_LS_REMOTE_TIMEOUT_MS = 30000;

const SEMVER_RE = /^v(\d+)\.(\d+)\.(\d+)$/;

/** Same project-dir resolution every caller in this file shares. */
function resolveProjectDir() {
  return process.env.CLAUDE_PROJECT_DIR || process.cwd();
}

/** Resolves this project's cache file path (never created here). */
function cacheFilePath(projectDir) {
  return path.join(projectDir, '.claude', 'version-check-cache.json');
}

/** Reads the manifest text, or null if it cannot be found/read. */
function readManifest(projectDir) {
  const manifestPath = path.join(projectDir, '.claude', 'instructions.yml');
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return fs.readFileSync(manifestPath, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Pulls the `# tag:` and `# source:` comment lines out of the manifest —
 * same format tooling/sync-instructions.sh already parses (a '#'-prefixed
 * comment line, `key:` then the value, one token, no quoting).
 */
function parseManifest(text) {
  let tag = null;
  let source = null;
  for (const line of text.split('\n')) {
    const tagMatch = /^#\s*tag:\s*(\S+)/.exec(line);
    if (tagMatch) tag = tagMatch[1];
    const sourceMatch = /^#\s*source:\s*(\S+)/.exec(line);
    if (sourceMatch) source = sourceMatch[1];
  }
  if (!tag || !source) return null;
  return { tag, source };
}

/** Parses a `vX.Y.Z` tag into a comparable [X, Y, Z] tuple, or null. */
function parseSemver(tag) {
  const m = SEMVER_RE.exec(tag);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareSemver(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

/**
 * Resolves the latest `vX.Y.Z` release tag of the given source repo via
 * `git ls-remote --tags`, or null on any failure (unreachable host, no git,
 * timeout, no matching tags). Never throws. `timeoutMs` is the caller's own
 * budget — the live path and the background-refresh path each pass their own
 * (see LS_REMOTE_TIMEOUT_MS / BACKGROUND_LS_REMOTE_TIMEOUT_MS above).
 */
function latestTag(sourceUrl, timeoutMs) {
  let result;
  try {
    result = spawnSync('git', ['ls-remote', '--tags', sourceUrl], {
      timeout: timeoutMs,
      encoding: 'utf8',
      // Explicit non-interactive environment: a consumer without a cached
      // credential for this host must degrade to an instant non-zero status
      // (the existing `result.status !== 0` silent-exit path below), not a
      // terminal prompt or a Git Credential Manager GUI/OAuth flow at session
      // start. `GIT_TERMINAL_PROMPT` only suppresses git's own built-in
      // prompt; `GCM_INTERACTIVE` is needed separately to suppress GCM's own
      // UI. `GCM_PROVIDER=generic` additionally skips GCM's host-provider
      // auto-detection probe, which otherwise costs ~2s on its own (measured
      // on this machine: ~2.85s with it, ~0.7s without) regardless of
      // interactivity.
      env: Object.assign({}, process.env, {
        GIT_TERMINAL_PROMPT: '0',
        GCM_INTERACTIVE: 'never',
        GCM_PROVIDER: 'generic',
      }),
    });
  } catch {
    return null;
  }
  if (!result || result.error || result.status !== 0 || !result.stdout) return null;

  const tags = new Set();
  for (const line of result.stdout.split('\n')) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    let ref = parts[1];
    if (!ref.startsWith('refs/tags/')) continue;
    ref = ref.slice('refs/tags/'.length).replace(/\^\{\}$/, ''); // strip dereference suffix
    if (SEMVER_RE.test(ref)) tags.add(ref);
  }
  if (tags.size === 0) return null;

  let best = null;
  let bestParsed = null;
  for (const t of tags) {
    const parsed = parseSemver(t);
    if (!parsed) continue;
    if (!bestParsed || compareSemver(parsed, bestParsed) > 0) {
      best = t;
      bestParsed = parsed;
    }
  }
  return best;
}

/**
 * Writes the cache atomically: a temp file in the SAME directory, then a
 * rename — a concurrent reader (another session's own hook, started at the
 * same instant) never observes a half-written file. Best-effort only: a
 * write failure (missing .claude/, a read-only filesystem, ...) is silent
 * and must never affect this session's own warning decision, which has
 * already been made by the time this is called.
 */
function writeCacheAtomic(projectDir, data) {
  const finalPath = cacheFilePath(projectDir);
  const tmpPath = path.join(
    path.dirname(finalPath),
    `.version-check-cache.json.${process.pid}.tmp`,
  );
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data) + '\n', 'utf8');
    fs.renameSync(tmpPath, finalPath);
  } catch {
    // Silent — see this function's own header. But if writeFileSync already
    // succeeded and renameSync is what failed (e.g. on Windows, a rename
    // over a destination another process still has open fails with
    // EPERM/EBUSY — a second session's own hook reading the cache while this
    // one writes it), the temp file would otherwise be left behind as a
    // stray, untracked file in the consumer's own repo. Best-effort clean it
    // up too — itself wrapped so a SECOND failure here (e.g. writeFileSync
    // never got far enough to create it, so there is nothing to unlink) can
    // never throw either.
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // Silent — see this function's own header.
    }
  }
}

/**
 * Reads and validates the cache, or null on absence/corruption/wrong shape —
 * every one of those degrades to today's silence, same as a live-lookup
 * failure with no cache at all.
 */
function readCache(projectDir) {
  let raw;
  try {
    raw = fs.readFileSync(cacheFilePath(projectDir), 'utf8');
  } catch {
    return null;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  if (
    typeof data.source !== 'string' ||
    typeof data.latest !== 'string' ||
    typeof data.checkedAt !== 'string'
  ) {
    return null;
  }
  if (!SEMVER_RE.test(data.latest)) return null;
  return data;
}

/** `checkedAt` rendered as a plain date for the warning message. Falls back
 * to the raw stored string if it somehow is not a parseable timestamp — still
 * more informative than dropping the field silently. */
function formatCheckedAt(checkedAt) {
  const d = new Date(checkedAt);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return checkedAt;
}

// Rule-hit journal (#719): one line per firing, fail-safe — a journal failure
// (or a missing module) never changes this hook's output.
let ruleHitJournal = null;
try {
  ruleHitJournal = require('../rule-hit-journal.cjs');
} catch {
  ruleHitJournal = null;
}

function recordRuleHit(rule, payload) {
  try {
    if (ruleHitJournal && typeof rule === 'string') {
      ruleHitJournal.record({ source: 'version-check', rule: 'version-check:' + rule, kind: 'hint', payload });
    }
  } catch {
    // never let journaling affect the output
  }
}

/**
 * Emits the warning on both SessionStart channels. `cachedCheckedAt` is null
 * for a live answer (no cache marker in the message) or the cache's own
 * `checkedAt` when the answer was served from the cache on a live-lookup
 * failure.
 */
function emitWarning(pinnedTag, latest, cachedCheckedAt) {
  const cachedSuffix = cachedCheckedAt
    ? ` (cached, checked ${formatCheckedAt(cachedCheckedAt)})`
    : '';
  const message =
    `WARN agent-core: pinned ${pinnedTag}, latest ${latest}${cachedSuffix} — run /sync-instructions, ` +
    `or press the manual sync-instructions CI job`;
  recordRuleHit('pin-behind-latest');
  process.stdout.write(
    JSON.stringify({
      systemMessage: message,
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: message,
      },
    }) + '\n',
  );
}

/**
 * Spawns the detached background refresh — never awaited, never blocking.
 * A failure to even start it (e.g. `node` genuinely unresolvable, which
 * should be impossible since this very process IS node) is swallowed: the
 * live-lookup failure path this is called from must never surface a SECOND
 * failure mode of its own.
 */
function spawnBackgroundRefresh(sourceUrl) {
  try {
    // hook-child-timeout: allow detached child the hook never waits on (unref)
    const child = spawn(process.execPath, [__filename, '--refresh-only', sourceUrl], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true, // no console window may flash on a Windows consumer
    });
    child.unref();
  } catch {
    // Silent — see this function's own header.
  }
}

/**
 * The background process's own entry point (invoked as `--refresh-only
 * <source>`). Performs the identical lookup under the generous background
 * budget and writes the cache on success; anything else — failure, an
 * unparsable tag — is silent, exactly like the interactive path. Never
 * touches the manifest or the pin: refreshing the cache is all this does.
 */
function refreshOnly(sourceUrl) {
  if (!sourceUrl) return;
  const latest = latestTag(sourceUrl, BACKGROUND_LS_REMOTE_TIMEOUT_MS);
  if (!latest || !parseSemver(latest)) return;
  writeCacheAtomic(resolveProjectDir(), {
    source: sourceUrl,
    latest,
    checkedAt: new Date().toISOString(),
  });
}

function main() {
  const projectDir = resolveProjectDir();

  const manifestText = readManifest(projectDir);
  if (!manifestText) return; // no manifest — not bootstrapped yet, or not found: stay silent

  const parsed = parseManifest(manifestText);
  if (!parsed) return; // unparsable manifest: stay silent

  const pinnedParsed = parseSemver(parsed.tag);
  if (!pinnedParsed) return; // pinned tag isn't a plain vX.Y.Z: stay silent

  const latest = latestTag(parsed.source, LS_REMOTE_TIMEOUT_MS);

  if (latest) {
    // Live success: cache it — unconditionally, whether or not it turns out
    // to be behind the pin — so a future failed lookup has something fresh
    // to fall back on.
    const latestParsed = parseSemver(latest);
    if (!latestParsed) return; // shouldn't happen (latestTag() already filters), but never trust twice
    writeCacheAtomic(projectDir, {
      source: parsed.source,
      latest,
      checkedAt: new Date().toISOString(),
    });
    if (compareSemver(pinnedParsed, latestParsed) < 0) {
      emitWarning(parsed.tag, latest, null);
    }
    return; // pinned === latest (or somehow ahead): silent, nothing to warn about.
  }

  // Live lookup failed — unreachable / no git / timeout / no matching tags.
  // Kick off a detached background refresh regardless of what the cache
  // holds (or whether it exists at all), so the NEXT session can do better
  // even when this one cannot — then try to warn from whatever cache exists
  // right now.
  spawnBackgroundRefresh(parsed.source);

  const cache = readCache(projectDir);
  if (!cache || cache.source !== parsed.source) return; // no usable cache: silent, same as today

  const cachedParsed = parseSemver(cache.latest);
  if (!cachedParsed) return;

  if (compareSemver(pinnedParsed, cachedParsed) < 0) {
    emitWarning(parsed.tag, cache.latest, cache.checkedAt);
  }
  // pinned === cached latest (or ahead): silent — matches the live-success posture above.
}

try {
  if (process.argv[2] === '--refresh-only') {
    refreshOnly(process.argv[3]);
  } else {
    main();
  }
} catch {
  // Fail silent on any unexpected error — this hook is advisory only and must
  // never block or fail the session.
}
process.exit(0);

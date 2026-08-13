#!/usr/bin/env node
// VENDORED from agent-core@v1.17.5 — do not edit here; open a task in agent-core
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
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

// Kept short and hard: this hook runs once per session start and must never
// make a session wait on a slow/unreachable network.
const LS_REMOTE_TIMEOUT_MS = 5000;

const SEMVER_RE = /^v(\d+)\.(\d+)\.(\d+)$/;

/** Reads the manifest text, or null if it cannot be found/read. */
function readManifest() {
  const projectDir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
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
 * timeout, no matching tags). Never throws.
 */
function latestTag(sourceUrl) {
  let result;
  try {
    result = spawnSync('git', ['ls-remote', '--tags', sourceUrl], {
      timeout: LS_REMOTE_TIMEOUT_MS,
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

function main() {
  const manifestText = readManifest();
  if (!manifestText) return; // no manifest — not bootstrapped yet, or not found: stay silent

  const parsed = parseManifest(manifestText);
  if (!parsed) return; // unparsable manifest: stay silent

  const pinnedParsed = parseSemver(parsed.tag);
  if (!pinnedParsed) return; // pinned tag isn't a plain vX.Y.Z: stay silent

  const latest = latestTag(parsed.source);
  if (!latest) return; // unreachable / no git / timeout / no matching tags: stay silent

  const latestParsed = parseSemver(latest);
  if (!latestParsed) return;

  if (compareSemver(pinnedParsed, latestParsed) < 0) {
    const message =
      `WARN agent-core: pinned ${parsed.tag}, latest ${latest} — run /sync-instructions, ` +
      `or press the manual sync-instructions CI job`;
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
  // pinned === latest (or somehow ahead): silent, nothing to warn about.
}

try {
  main();
} catch {
  // Fail silent on any unexpected error — this hook is advisory only and must
  // never block or fail the session.
}
process.exit(0);

#!/usr/bin/env node
// VENDORED from agent-core@v2.39.3 — do not edit here; open a task in agent-core
/*
 * docs-facts-impact — PostToolUse hook of the opt-in `stack/docs` layer (Task #739).
 * After an Edit / Write / MultiEdit of a governed docs file, or of a repo file recorded as an
 * asset in the lock (`facts.<ID>.assets`), it runs
 * `docs-facts.cjs impact` and hands a NON-EMPTY parcel back to the agent as
 * `hookSpecificOutput.additionalContext` (the same channel and JSON shape
 * `tooling/hooks/after-command-hints.cjs` uses, measured to reach a dispatched role),
 * so the next turn sees what the edit made stale without the agent running or remembering
 * anything. Contract of record: stack/docs/docs-facts.md (§8 config, §9 `impact`).
 *
 * WHEN IT SPEAKS. Silent (no output, exit 0) when: the payload is unparsable; the tool is not
 * Edit/Write/MultiEdit; the edited path is neither a `*.md` file under one of the config's
 * `docsPaths` (the lock file itself excluded) nor a path recorded as an asset in the lock (an
 * unreadable or malformed lock means "not a recorded asset": the edit of a non-doc file never
 * reports a lock problem, only the docs path does); the project has no `.claude/docs-facts.json`
 * (it never adopted the layer); or `impact` exits 0 with an empty parcel. The docs-path decision
 * comes from the config (§8), never from a hardcoded `docs/`.
 *
 * MIXED-COMMIT HINT (VEN-STK-17). For EVERY edit in an adopted project (a non-docs file too), when the
 * worktree's uncommitted changes hold a governed fact file AND another path that MCP-MR-41 counts as code
 * (not a fact file, the lock, the translation tree, a linked lock copy or a non-Markdown file under a docs
 * directory), one extra hint names both sets (bounded) and says to commit
 * the fact files alone first. Silent while MERGE_HEAD exists, outside a git worktree root, and when
 * the set is not mixed; it rides the same channel as the parcel and never blocks.
 *
 * WHERE THE PROJECT ROOT COMES FROM. Found by walking up from the edited file (outermost
 * `.claude/docs-facts.json` up to the worktree root, see findRoot) — not from the hook's own location, because a hook
 * of a dispatched sub-session runs from the MAIN checkout while the edit lands in a worktree,
 * and `impact` must read the tree that was actually edited.
 * The script is resolved relative to this file (`../docs-facts.cjs`), which holds both in the
 * source tree and in a consumer's vendored `.claude/stack/docs/tooling/`.
 *
 * ERRORS ARE DELIVERED, NEVER SWALLOWED, NEVER BLOCKING. `impact` exiting 1 (config / lock /
 * parse error), a spawn failure or a timeout is reported in the delivered context, so the agent
 * learns the check could not run. The hook itself always exits 0 and never denies: a PostToolUse
 * hook cannot undo the edit anyway, and a broken checker must not fail a tool call. The child is
 * bounded by TIMEOUT_MS so the hook can never hang the session.
 *
 * Node core only; no build step.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const childProcess = require('child_process');

const TOOLS = new Set(['Edit', 'Write', 'MultiEdit']);
const CONFIG_REL = '.claude/docs-facts.json';
// Overridable by env only so the test can exercise the timeout branch without waiting 20 s.
const TIMEOUT_MS = Number.parseInt(process.env.DOCS_FACTS_HOOK_TIMEOUT_MS || '', 10) > 0
  ? Number.parseInt(process.env.DOCS_FACTS_HOOK_TIMEOUT_MS, 10)
  : 20000;
// A parcel can be as large as the corpus; the hook channel is token cost on the next turn.
const MAX_CONTEXT_CHARS = 20000;

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// Project root for an edited file. The walk is bounded at the worktree root (the nearest ancestor
// with a `.git` entry: a directory, or a file in a linked worktree), so a worktree whose config is
// not checked out can never climb into the MAIN checkout (worktrees live under it) and read the
// wrong tree. Within that bound the OUTERMOST config wins, so a nested fixture or sub-project
// carrying its own config does not capture an edit of the real corpus. With no such entry above
// the file the walk is unbounded and the same outermost rule applies.
function findRoot(dir) {
  let found = null;
  let cur = dir;
  for (;;) {
    if (fs.existsSync(path.join(cur, CONFIG_REL))) found = cur;
    if (fs.existsSync(path.join(cur, '.git'))) return found;
    const parent = path.dirname(cur);
    if (parent === cur) return found;
    cur = parent;
  }
}

// docsPaths / lockPath from the config. An unreadable or invalid config falls back to the
// contract defaults so the edit is still routed to `impact`, which reports the config error
// itself (§8: an invalid config fails every command) instead of the hook staying silent about it.
function readPaths(root) {
  const out = { docsPaths: ['docs'], lockPath: 'docs/facts.lock' };
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, CONFIG_REL), 'utf8').replace(/^﻿/, ''));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      if (Array.isArray(raw.docsPaths) && raw.docsPaths.length > 0 && raw.docsPaths.every((p) => typeof p === 'string' && p !== '')) {
        out.docsPaths = raw.docsPaths;
      }
      if (typeof raw.lockPath === 'string' && raw.lockPath !== '') out.lockPath = raw.lockPath;
    }
  } catch {
    // keep defaults
  }
  return out;
}

// Repo-root-relative, "/"-separated; null when the file is outside the root.
function relativeTo(root, file) {
  const rel = path.relative(root, file);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return rel.split(path.sep).join('/');
}

function normalizeConfigPath(p) {
  return path.posix.normalize(p.replace(/\\/g, '/')).replace(/\/+$/, '');
}

function isGoverned(rel, paths) {
  if (!rel.toLowerCase().endsWith('.md')) return false;
  if (rel === normalizeConfigPath(paths.lockPath)) return false;
  return paths.docsPaths.some((d) => {
    const n = normalizeConfigPath(d);
    return n === '.' || rel.startsWith(n + '/');
  });
}

// True when `rel` is a repo-file asset recorded in the lock. Any read or shape problem answers
// false (fail-open); the lock is read only for this one lookup, `check` owns its validation.
let assetCache = null; // the hook is one short process per edit, so one read of the lock is enough
function isRecordedAsset(rel, root, paths) {
  if (assetCache === null) {
    assetCache = new Set();
    try {
      const lock = JSON.parse(fs.readFileSync(path.join(root, paths.lockPath), 'utf8').replace(/^﻿/, ''));
      const facts = lock && typeof lock === 'object' ? lock.facts : null;
      if (facts && typeof facts === 'object') {
        for (const f of Object.values(facts)) {
          if (f && typeof f === 'object' && f.assets && typeof f.assets === 'object') {
            for (const a of Object.keys(f.assets)) assetCache.add(a);
          }
        }
      }
    } catch {
      // fail-open: nothing is a recorded asset
    }
  }
  return assetCache.has(rel);
}

// Resolved relative to this file: `../docs-facts.cjs` in the source tree and when vendored.
const SCRIPT = path.resolve(__dirname, '..', 'docs-facts.cjs');

// The mixed-commit hint of the current edit (VEN-STK-17), computed once in main(); '' when there is none.
let mixedHint = '';

function emit(text) {
  let body = text;
  if (body.length > MAX_CONTEXT_CHARS) {
    body = `${body.slice(0, MAX_CONTEXT_CHARS)}\n... (truncated; run "node ${SCRIPT} impact" for the full parcel)`;
  }
  // One hint per edit: appended after the (already bounded) parcel so a truncation never cuts it off.
  body = [body, mixedHint].filter((s) => s !== '').join('\n\n');
  if (body === '') return;
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: body } }),
  );
}

// ---- mixed uncommitted set (VEN-STK-17) -----------------------------------------------------------
// Doc-first check 2 refuses a merge when one commit holds both fact files and other files, but only
// at merge time; this names the problem while the commit can still be split. Everything here fails
// open to "no hint": a hint is a courtesy and must never fail or block the edit.
const HINT_LIST_MAX = 5;

// <git dir>/MERGE_HEAD without spawning git: `.git` is a directory, or a file `gitdir: <path>` in a
// linked worktree (a relative path resolves against the worktree root).
function mergeInProgress(root) {
  const dotGit = path.join(root, '.git');
  let gitDir = dotGit;
  if (fs.statSync(dotGit).isFile()) {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!m) return true; // unreadable layout: stay silent
    gitDir = path.resolve(root, m[1]);
  }
  return fs.existsSync(path.join(gitDir, 'MERGE_HEAD'));
}

// Repo-relative paths of every uncommitted change (staged, unstaged, untracked), renames' old side included.
function uncommittedPaths(root) {
  const res = childProcess.spawnSync('git', ['-C', root, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], {
    encoding: 'utf8', timeout: 5000, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error || res.status !== 0) return [];
  const parts = (res.stdout || '').split('\0');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i];
    if (e.length < 4) continue;
    out.push(e.slice(3));
    if (e[0] === 'R' || e[0] === 'C' || e[1] === 'R' || e[1] === 'C') {
      i++;
      if (parts[i]) out.push(parts[i]);
    }
  }
  return out;
}

function boundedList(items) {
  const shown = items.slice(0, HINT_LIST_MAX).join(', ');
  return items.length > HINT_LIST_MAX ? `${shown} (+${items.length - HINT_LIST_MAX} more)` : shown;
}

function computeMixedHint(root, paths) {
  try {
    // Not a worktree root (no `.git` entry here): the status paths would not be relative to `root`.
    if (!fs.existsSync(path.join(root, '.git')) || mergeInProgress(root)) return '';
    let translation = 'docs-translated';
    const linkedCopies = new Set();
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(root, CONFIG_REL), 'utf8').replace(/^﻿/, ''));
      if (raw && typeof raw.translationPath === 'string' && raw.translationPath !== '') translation = normalizeConfigPath(raw.translationPath);
      if (raw && Array.isArray(raw.linkedRepositories)) {
        for (const e of raw.linkedRepositories) {
          if (e && typeof e === 'object' && typeof e.copyPath === 'string' && e.copyPath !== '') linkedCopies.add(normalizeConfigPath(e.copyPath));
        }
      }
    } catch {
      // keep default
    }
    // "Other" is exactly what MCP-MR-41 counts as code (the merge gate's classifier in
    // tooling/mcp-gitlab/tools/lib/doc-first-gate.cjs): the lock, the translation tree, a linked lock copy and a
    // non-Markdown file under a docs directory other than "." are never code. The gate's module is not part of
    // this vendored layer, so the rule is restated here, small enough to keep in step with VEN-STK-17.
    const docDirs = paths.docsPaths.map(normalizeConfigPath).filter((d) => d !== '.');
    const isNonMdUnderDocs = (p) => !p.toLowerCase().endsWith('.md') && docDirs.some((d) => p.startsWith(`${d}/`));
    const lock = normalizeConfigPath(paths.lockPath);
    const facts = [];
    const others = [];
    for (const p of [...new Set(uncommittedPaths(root))].sort()) {
      if (p === lock || p === translation || p.startsWith(`${translation}/`) || linkedCopies.has(p)) continue;
      if (isGoverned(p, paths) || isRecordedAsset(p, root, paths)) facts.push(p);
      else if (!isNonMdUnderDocs(p)) others.push(p);
    }
    if (facts.length === 0 || others.length === 0) return '';
    return `docs-facts: your uncommitted changes mix fact files (${boundedList(facts)}) with other files (${boundedList(others)}). ` +
      'Commit the fact files alone first (git add only them, plus the lock): doc-first check 2 refuses the merge when one commit holds both, or when code precedes the first fact commit.';
  } catch {
    return '';
  }
}

function main() {
  let payload;
  try {
    payload = JSON.parse(readStdin());
  } catch {
    return;
  }
  if (!payload || typeof payload !== 'object' || !TOOLS.has(payload.tool_name)) return;
  const input = payload.tool_input;
  const filePath = input && typeof input.file_path === 'string' ? input.file_path : '';
  if (filePath === '') return;

  const base = typeof payload.cwd === 'string' && payload.cwd !== '' ? payload.cwd : process.cwd();
  const abs = path.resolve(base, filePath);
  const root = findRoot(path.dirname(abs));
  if (root === null) return;
  const rel = relativeTo(root, abs);
  if (rel === null) return;
  const paths = readPaths(root);
  mixedHint = computeMixedHint(root, paths);
  if (!isGoverned(rel, paths) && !isRecordedAsset(rel, root, paths)) {
    emit('');
    return;
  }

  const script = SCRIPT;
  const res = childProcess.spawnSync(process.execPath, [script, '--root', root, 'impact'], {
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    killSignal: 'SIGKILL',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });

  const stdout = (res.stdout || '').trim();
  const stderr = (res.stderr || '').trim();
  if (res.error) {
    const why = res.error.code === 'ETIMEDOUT' ? `timed out after ${TIMEOUT_MS / 1000} s` : res.error.message;
    emit(`docs-facts: could not run "impact" after your edit of ${rel} (${why}). The check did not happen; run it by hand: node ${script} impact`);
    return;
  }
  if (res.status !== 0) {
    emit(`docs-facts: "impact" failed (exit ${res.status}) after your edit of ${rel}; the check did not complete:\n${[stdout, stderr].filter(Boolean).join('\n')}`);
    return;
  }
  if (stdout === '') {
    emit('');
    return;
  }
  emit(`docs-facts: your edit of ${rel} left stale items (parcel of "docs-facts impact"). Review each, then accept the IDs you confirmed (node ${script} accept <ID...>):\n${stdout}`);
}

try {
  main();
} catch (e) {
  // A crash must not fail the tool call, but it must not be invisible either.
  try {
    emit(`docs-facts: the impact hook crashed (${e && e.message ? e.message : e}); run "docs-facts impact" by hand.`);
  } catch {
    // nothing more can be done
  }
}
process.exit(0);

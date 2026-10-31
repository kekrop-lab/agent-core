#!/usr/bin/env node
// VENDORED from agent-core@v2.20.3 — do not edit here; open a task in agent-core
/*
 * vendored-file-write-fence — a PreToolUse hook on the Write/Edit tools
 * (#382), modelled on `gitlab-secrets-file-fence.cjs` (#273): same shape
 * (allow()/deny() writing the identical hookSpecificOutput JSON shape,
 * fail-open on any unexpected payload, never throws), narrowed to a
 * matcher of `Write|Edit` only — this hook has nothing to say about Read,
 * Glob or Grep (reading a vendored file is expected and routine; it is a
 * hand EDIT of one, not a read of one, that turns the drift guard red).
 *
 * A SEPARATE FILE, not a third matcher group on `gitlab-secrets-file-fence.cjs`
 * itself — same reasoning that hook's own header gives for being separate
 * from `gitlab-fence.cjs`: a distinct refusal with a distinct remedy stays
 * readable on its own, and `bootstrap.sh`'s `upsert()` finds an already-wired
 * hook entry by a MARKER SUBSTRING inside the `command` string, so a second
 * canonical object pointed at the same script would silently overwrite
 * rather than add a group.
 *
 * WHAT IT DENIES. A `Write` or `Edit` call whose `tool_input.file_path`
 * resolves to a path this project's OWN `.claude/instructions.yml` (the
 * vendoring manifest — a `sha256sum`-compatible checksum list, one
 * `<sha256>  <path>` line per vendored file, `#`-prefixed lines are
 * comments) actually lists. A hand edit to any of those files changes its
 * hash and turns the `instructions-drift` job red — this hook stops that
 * edit before it ever lands, mechanically, the same "prevent, don't just
 * report after the fact" reasoning `commit-identity-guard.cjs`'s own header
 * gives for a `PreToolUse` hook over a CI-only check.
 *
 * WHAT IT NEVER TOUCHES (Architect decision, recorded here per Task #382's
 * own dispatch instruction, not re-litigated) — the exact set is `.claude/
 * instructions.yml`'s own listed paths and NOTHING else:
 *   - `.claude/instructions.yml` ITSELF is never listed inside its own
 *     manifest (verified against the real file — its own generator never
 *     hashes itself), so a `Write`/`Edit` of that file is allowed here. Its
 *     own protection is `instructions-drift.sh`'s tag/layer header check,
 *     a separate, already-existing mechanism this Task does not touch or
 *     replace.
 *   - This project's own per-project neighbours under `.claude/` —
 *     `AGENTS.md`, `workflow_overrides.md`, `project_params.md`,
 *     `module-lifecycle_overrides.md`, every role's `skills/<role>/project_patterns.md`,
 *     the git-ignored `agent_config.md`/`secrets/` — are never listed in
 *     the manifest either (they are project-owned, not vendored) and so
 *     stay freely editable through this hook, exactly as
 *     `coder/project_patterns.md`'s own "Off-limits" section already
 *     documents in prose; this hook is the mechanical enforcement of that
 *     same boundary, nothing more.
 *   - Any path outside `.claude/` entirely (`core/**`, `stack/**`,
 *     `tooling/**`, `tests/**`, `docs/**`, `README.md`, `bootstrap.sh`) is
 *     never listed in the manifest (it lists `.claude/`-relative paths
 *     only) and is therefore never denied here either — this is exactly
 *     the SOURCE tree a fix for a vendored file actually lands in (see the
 *     deny message below).
 *
 * THE LIST IS THE MANIFEST, NEVER A SEPARATE HAND-MAINTAINED SET. This hook
 * parses `.claude/instructions.yml` itself, live, at check time — the same
 * "one table, one source" discipline `commit-identity-guard.cjs`'s own
 * header already establishes for its §7 role table — rather than carrying
 * any file-name list of its own that could drift from what a future
 * `bootstrap.sh` re-vendor actually manifests. A parsed path is compared
 * against the candidate `file_path` by resolving BOTH to an absolute path
 * under the project directory (`path.resolve`, handling a relative path, a
 * `..` segment, and a forward/backslash mix alike, since `path.resolve`
 * runs under `path.win32` on a Windows host) and comparing
 * case-insensitively — the identical "cheap insurance against a
 * case-insensitive filesystem" reasoning `gitlab-secrets-file-fence.cjs`'s
 * own header gives for the same choice. Unlike that hook, this one does NOT
 * walk the real filesystem with `fs.realpathSync` — there is no
 * symlink/junction threat model here worth the added complexity: the
 * manifest is a fixed, known list of individual files, not a directory
 * whose boundary a symlink could smuggle a path across, and a lexical
 * comparison is exactly as strong a check as this property needs.
 *
 * FAIL-OPEN, ALWAYS, ON A MISSING/UNREADABLE/MALFORMED MANIFEST (Task #382's
 * own Architect decision — recorded, not re-derived): a fresh clone with no
 * `.claude/instructions.yml` yet, or a consumer that never vendored the
 * `tooling` layer at all, must never have every `Write`/`Edit` call
 * mysteriously blocked by a guard whose own data source does not exist.
 * "Malformed" gets the identical treatment, not a stricter one — a line
 * that does not parse as `<hex><whitespace><path>` is simply skipped, never
 * treated as a reason to deny; if that skipping leaves NOTHING parseable at
 * all, this hook allows, exactly as if the file had been absent. This is
 * the same posture the rest of this hook family already applies to its own
 * data sources (`commit-identity-guard.cjs`'s own `project_params.md` §7
 * table, `commit-message-guard.cjs`'s own `closing-keywords.cjs`).
 *
 * Fail-open on every other unexpected path — same discipline as every
 * sibling in this family: wrong tool, malformed stdin, a `file_path` that
 * is not a non-empty string, or an exception anywhere in this hook's own
 * matching logic.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const MANIFEST_RELATIVE_PATH = path.join('.claude', 'instructions.yml');

// Rule-hit journal (#719): one line per deny, fail-safe — a journal failure
// (or a missing module) never changes this hook's verdict.
let ruleHitJournal = null;
try {
  ruleHitJournal = require('../rule-hit-journal.cjs');
} catch {
  ruleHitJournal = null;
}

function recordRuleHit(rule, payload) {
  try {
    if (ruleHitJournal && typeof rule === 'string') {
      ruleHitJournal.record({ source: 'vendored-file-write-fence', rule: 'vendored-file-write-fence:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the verdict
  }
}

function allow() {
  process.exit(0);
}

function deny(reason, rule, payload) {
  recordRuleHit(rule, payload);
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Parses `.claude/instructions.yml`'s own `sha256sum`-compatible body
 * into the set of listed paths (relative, `.claude/...`, forward-slash
 * form exactly as the manifest itself spells them) — see the header
 * comment, "THE LIST IS THE MANIFEST", for the format and the fail-open
 * contract. Returns an empty array — never throws — on ANY read/parse
 * failure, or when the file parses but yields nothing recognizable; the
 * caller treats an empty array as "nothing to enforce" and allows.
 */
function parseManifestPaths(text) {
  const paths = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line === '' || line.startsWith('#')) continue;
    // '<hex-sha256>' + run of whitespace + '<path>' — the sha256sum(1) text
    // form this manifest's own header documents. A line not shaped this way
    // (an unrecognized future format, stray text) is simply skipped, never
    // treated as an error — see header, "FAIL-OPEN".
    const m = /^[0-9a-fA-F]{32,}\s+(\S.*)$/.exec(line);
    if (!m) continue;
    const p = m[1].trim();
    if (p !== '') paths.push(p);
  }
  return paths;
}

/**
 * Reads and parses the manifest at `projectDir`. Returns `[]` — never
 * throws — on any failure (absent, unreadable, or nothing parseable), the
 * single fail-open signal this hook's `main()` reads.
 */
function loadManifestPaths(projectDir) {
  try {
    const text = fs.readFileSync(path.resolve(projectDir, MANIFEST_RELATIVE_PATH), 'utf8');
    return parseManifestPaths(text);
  } catch {
    return [];
  }
}

/**
 * True when `candidatePath` (a raw `file_path` value, possibly relative,
 * possibly carrying `..`, possibly using either separator) resolves,
 * lexically, to the SAME absolute path as any entry in `manifestPaths` —
 * both sides resolved against `projectDir` and compared case-insensitively.
 * See header comment, "THE LIST IS THE MANIFEST", for why this is a lexical
 * comparison rather than a real-filesystem `realpathSync` walk.
 */
function matchesManifestEntry(candidatePath, manifestPaths, projectDir) {
  if (typeof candidatePath !== 'string' || candidatePath === '') return false;
  let candidateAbs;
  try {
    candidateAbs = path.resolve(projectDir, candidatePath).toLowerCase();
  } catch {
    return false;
  }
  for (const entry of manifestPaths) {
    let entryAbs;
    try {
      entryAbs = path.resolve(projectDir, entry).toLowerCase();
    } catch {
      continue;
    }
    if (candidateAbs === entryAbs) return true;
  }
  return false;
}

/**
 * Nearest ancestor of `startDir` (itself included) holding a `.git` entry — a
 * directory (main checkout) or a file (linked worktree). Pure `fs.existsSync`,
 * no git subprocess. Returns null when none is found or on any error. A
 * worktree-dispatched role's CLAUDE_PROJECT_DIR is the MAIN checkout, so its
 * own checkout can only be found from the payload cwd.
 */
function findCheckoutRoot(startDir) {
  try {
    let dir = path.resolve(startDir);
    for (;;) {
      if (fs.existsSync(path.join(dir, '.git'))) return dir;
      const parent = path.dirname(dir);
      if (parent === dir) return null;
      dir = parent;
    }
  } catch {
    return null;
  }
}

function denyMessage(toolName, filePath) {
  return (
    '**Blocked: this `' + toolName + "` call's `file_path` names a file `.claude/instructions.yml` " +
    'lists as vendored.** Every file this project\'s vendoring manifest tracks is synced from ' +
    'agent-core\'s own `core/` or `stack/<name>/` (its actual SOURCE) via a deliberate `bootstrap.sh` ' +
    "re-run at a new pinned tag — never a hand edit inside `.claude/`; a hand edit here changes the " +
    "file's hash and turns the `instructions-drift` CI job red. Fix the underlying instruction in " +
    "`core/` or the matching `stack/<name>/` layer instead (open a Task there if this checkout is " +
    "not agent-core itself), then let the next re-vendor land it here. " +
    '(Fed value: `' + filePath + '`.)'
  );
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const toolName = input && input.tool_name;
  if (toolName !== 'Write' && toolName !== 'Edit') return allow();

  const toolInput = input && input.tool_input;
  if (!toolInput || typeof toolInput !== 'object') return allow();

  const filePath = typeof toolInput.file_path === 'string' ? toolInput.file_path : null;
  if (filePath === null || filePath === '') return allow();

  const envDir = process.env.CLAUDE_PROJECT_DIR || null;
  const cwd = typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : null;
  const ownRoot = findCheckoutRoot(cwd || process.cwd());

  // Roots to test, in manifest-read order: the role's own checkout first, then
  // CLAUDE_PROJECT_DIR (the main checkout for a worktree-dispatched role, whose
  // vendored files it must not hand-edit either). With neither a checkout root
  // nor the env var, fall back to the bare cwd as before.
  const roots = [];
  for (const r of [ownRoot, envDir]) {
    if (r && !roots.some((x) => x.toLowerCase() === r.toLowerCase())) roots.push(r);
  }
  if (roots.length === 0) roots.push(cwd || process.cwd());

  // Manifest comes from the role's own checkout, falling back to the next root's.
  let manifestPaths = [];
  for (const r of roots) {
    manifestPaths = loadManifestPaths(r);
    if (manifestPaths.length > 0) break;
  }
  if (manifestPaths.length === 0) return allow(); // absent/unreadable/malformed manifest — fail open

  for (const r of roots) {
    if (matchesManifestEntry(filePath, manifestPaths, r)) {
      return deny(denyMessage(toolName, filePath), 'vendored-file-write', input);
    }
  }
  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every Write/Edit call.
  allow();
}

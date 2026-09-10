#!/usr/bin/env node
/*
 * scripts/check-mcp-coverage-matrix-drift.cjs — Task #591: a mechanical
 * check that `docs/mcp-coverage-matrix.md` names every MCP tool this
 * server registers and every script that reaches GitLab's own API on its
 * own (never through the MCP server) — so the matrix stops being a
 * point-in-time snapshot ("53 registered tools", 2026-08-24) and becomes a
 * standing, self-correcting inventory instead. Modeled directly on
 * `scripts/check-ci-params-drift.cjs` and `scripts/check-script-api-facts-
 * drift.cjs` (the DECLARED FIELDS ONLY, no-prose-fallback model) — this
 * file repeats that shape, it does not invent a new one.
 *
 * WHY THIS EXISTS. `docs/mcp-coverage-matrix.md` §1 states, of itself,
 * "#280's own description says '46 registered tools' — that number is
 * stale; it is 53" — a hand-counted fact that goes stale again the moment
 * one more tool ships, exactly the "gap closed in prose and open in code"
 * failure shape §9 of that same file names as the reason the matrix exists
 * at all. This checker turns the count into a set-comparison a pipeline
 * runs on every MR, so a new tool or a new GitLab-reaching script without a
 * matrix row is a red pipeline, not a stale sentence nobody re-derives.
 *
 * THE MODEL: FIELDS, NEVER PROSE — NO FALLBACK. `docs/mcp-coverage-
 * matrix.md` carries exactly one fenced code block, opened with the literal
 * fence line
 * ```mcp-coverage-facts
 * and closed with a bare ``` — containing a JSON array, one object per
 * entry, with exactly these keys:
 *   kind  - "tool" or "script" (string)
 *   name  - required, and ONLY present, when kind is "tool": the tool's own
 *           registered name (e.g. "work_item_create"), exactly as
 *           `module.exports.name` reads in its `tooling/mcp-gitlab/tools/
 *           *.cjs` module
 *   path  - required, and ONLY present, when kind is "script": the file's
 *           own repo-relative path (e.g. "tooling/post-mr-note.sh"),
 *           exactly the same identifier `.claude/project_params.md`'s own
 *           `script-api-facts` block already declares it under
 * This checker parses THIS BLOCK ONLY. There is no secondary path that
 * reads the surrounding markdown prose, before or after the block, under
 * any condition — not for a missing entry, not as a fallback when the
 * block itself is absent. A missing or unparsable block is a fatal, loud
 * refusal (exit 2), never a silent "nothing to check".
 *
 * WHAT COUNTS AS "THE TREE", FOR EACH KIND — REUSE, NOT REINVENTION:
 *   - Tools: every `.cjs` file directly under `tooling/mcp-gitlab/tools/`
 *     (no recursion into `lib/`, the one non-tool subdirectory there),
 *     `require()`d and read for its own `module.exports.name` — the exact
 *     auto-discovery shape `tooling/mcp-gitlab/server.cjs`'s own
 *     `loadTools()` already uses. This script does NOT `require()`
 *     `server.cjs` itself to reuse that function: `server.cjs`'s own
 *     `main()` call sits at module scope with no `require.main === module`
 *     guard, so requiring it as a library would start the real stdio
 *     JSON-RPC server against this process's own stdin/stdout — a
 *     `.cjs`-and-`module.exports.name` re-read of the same directory,
 *     self-contained, is the safe rebuild of the same fact.
 *   - Scripts: the REAL, GitLab-API-reaching set this repository's tree
 *     currently contains, computed by `require()`-ing
 *     `scripts/check-script-api-facts-drift.cjs` (safe — its own `main()`
 *     call IS guarded by `require.main === module`) and calling its own
 *     exported `listCandidateFiles()` + `detectApiReaching()` exactly as
 *     that script's own CLI does — never a second, independently
 *     maintained heuristic that could quietly diverge from the one
 *     `.claude/project_params.md`'s own `script-api-facts` block is already
 *     mechanically checked against. A script whose own require()-graph
 *     reach is ambiguous (that sibling's own `unresolvable_require_target`
 *     finding) is excluded from the "real" set here, on purpose — it is
 *     neither confirmed reaching nor confirmed clean, and that sibling
 *     checker already fails loudly on it in its own right; this script does
 *     not re-litigate a call already made elsewhere.
 *
 * NOT A LIVE GITLAB CALL ITSELF — A DECLARED FALSE POSITIVE, ON PURPOSE.
 * This file issues no GitLab API request of its own; it only reads two
 * local sources (this repository's own tooling/mcp-gitlab/tools/ directory
 * listing, and docs/mcp-coverage-matrix.md) plus, transitively, whatever
 * check-script-api-facts-drift.cjs's own listCandidateFiles()/
 * detectApiReaching() do. That sibling's own header text literally quotes
 * the strings its own API_SIGNAL_RE looks for ("api/v4", "PRIVATE-TOKEN")
 * to document them — text its own require()-graph walk (Task #506) cannot
 * tell apart from a genuine call site (that walk's own documented blind
 * spot #2, code vs. comment). Requiring that module therefore trips this
 * repository's script-api-facts sweep against THIS file, exactly the cost
 * that sweep's own header names, as a hypothetical, for scripts/
 * install.sh.in. This file has its own script-api-facts entry in
 * .claude/project_params.md §4 recording exactly this — a declared,
 * accepted false positive, never a real endpoint.
 *
 * WHAT THIS SCRIPT MECHANICALLY VERIFIES:
 *   1. EXISTENCE, BOTH DIRECTIONS, PER KIND — every real tool has exactly
 *      one "tool" entry naming it (`tool_no_entry` otherwise), and every
 *      declared "tool" entry names a real, currently-registered tool
 *      (`entry_no_tool` otherwise); the identical pair for scripts
 *      (`script_no_entry` / `entry_no_script`). A name/path declared twice,
 *      even under the same kind, is `duplicate_entry`.
 *   2. Entry shape — every entry has a recognized `kind`, the one
 *      corresponding identifier field for that kind and no other stray key
 *      (`malformed_entry`).
 *
 * WHAT REMAINS TRUSTED, NOT MECHANICALLY VERIFIED (this script's own
 * boundary, stated here rather than implied by omission, mirroring its two
 * precedents' own "WHAT REMAINS TRUSTED"/"WHAT THIS SCRIPT DOES NOT VERIFY"
 * sections):
 *   - That a listed script GENUINELY reaches GitLab, or a listed tool
 *     GENUINELY applies the rule prose elsewhere in this matrix credits it
 *     with — this script proves the DOCUMENT and the TREE agree on WHICH
 *     names exist, never that either one's own claims about a name are
 *     correct. The reverse pass (docs/mcp-coverage-matrix.md §6 — "a tool
 *     with no rule") stays a human, judgement-driven audit; nothing here
 *     replaces it.
 *   - `.claude/project_params.md`'s own `script-api-facts` declaration
 *     itself — this script trusts `check-script-api-facts-drift.cjs`'s own
 *     sweep of the real tree, not that document; the sibling CI job already
 *     keeps that document honest against the same tree.
 *   - Every role-routing fact (`READ_TOOLS` / `ARCHITECT_ONLY_TOOLS` /
 *     `ROLE_TOOL_MATRIX` in `policy.cjs`) — this script has no opinion on
 *     WHO may call a tool, only on whether the tool's own NAME appears in
 *     the matrix at all.
 *
 * Usage:
 *   node scripts/check-mcp-coverage-matrix-drift.cjs
 *     [--matrix <path>]     default: docs/mcp-coverage-matrix.md under cwd
 *     [--tools-dir <path>]  default: tooling/mcp-gitlab/tools under cwd
 *     [--repo-root <path>]  default: cwd — passed straight through to
 *                            check-script-api-facts-drift.cjs's own
 *                            listCandidateFiles()/detectApiReaching(), the
 *                            same way that script's own CLI resolves it
 *   Run from the repository root with no flags for the real check this
 *   Task's own CI job runs. The flags exist so
 *   tests/check-mcp-coverage-matrix-drift.test.sh can drive the SAME code
 *   path against synthetic fixtures instead of this repository's real tree.
 *
 * Exit: 0 and a single OK line when every real tool and every real
 * GitLab-reaching script has a matching, agreeing entry and vice versa; one
 * FOUND: line per finding and exit 1 otherwise; exit 2 on a fatal
 * parse/schema problem that makes comparison impossible at all (no
 * `mcp-coverage-facts` block, more than one, invalid JSON, a malformed
 * top-level shape, or a missing tools directory).
 */

'use strict';

const fs = require('fs');
const path = require('path');

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Exit:', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

/* ---------------------------------------------------------------------- *
 * Real tool set — self-contained auto-discovery, mirroring server.cjs's
 * own loadTools() shape without requiring server.cjs itself.
 * ---------------------------------------------------------------------- */

function listRealTools(toolsDir) {
  let stat;
  try {
    stat = fs.statSync(toolsDir);
  } catch (e) {
    throw new Error(`tools directory not found: ${toolsDir}`);
  }
  if (!stat.isDirectory()) {
    throw new Error(`tools path is not a directory: ${toolsDir}`);
  }
  const files = fs
    .readdirSync(toolsDir)
    .filter((f) => f.endsWith('.cjs'))
    .sort();
  const names = [];
  for (const file of files) {
    const fullPath = path.join(toolsDir, file);
    if (!fs.statSync(fullPath).isFile()) continue;
    // eslint-disable-next-line global-require -- self-contained auto-discovery is the point
    const mod = require(fullPath);
    if (!mod || typeof mod.name !== 'string' || mod.name === '') {
      throw new Error(`invalid tool module ${fullPath}: missing required non-empty string export "name"`);
    }
    names.push(mod.name);
  }
  return names;
}

/* ---------------------------------------------------------------------- *
 * Real script set — delegated to check-script-api-facts-drift.cjs's own
 * exported sweep, never a second independently-maintained heuristic.
 * ---------------------------------------------------------------------- */

function listRealApiReachingScripts(repoRoot) {
  // eslint-disable-next-line global-require -- deliberate reuse, see header
  const scriptApiFacts = require('./check-script-api-facts-drift.cjs');
  const relPaths = scriptApiFacts.listCandidateFiles(repoRoot);
  const fileTexts = relPaths.map((relPath) => [relPath, fs.readFileSync(path.join(repoRoot, relPath), 'utf8')]);
  const { candidatePaths } = scriptApiFacts.detectApiReaching(fileTexts, repoRoot);
  return candidatePaths;
}

/* ---------------------------------------------------------------------- *
 * docs/mcp-coverage-matrix.md extraction — the "mcp-coverage-facts" fenced
 * block ONLY.
 * ---------------------------------------------------------------------- */

const FENCE_OPEN = '```mcp-coverage-facts';
const FENCE_CLOSE = '```';

function parseManifest(rawText) {
  const text = normalizeNewlines(rawText);
  const lines = text.split('\n');
  const openIdx = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === FENCE_OPEN) openIdx.push(i);
  }
  if (openIdx.length === 0) {
    return { ok: false, fatal: `no ${FENCE_OPEN} block found in mcp-coverage-matrix.md` };
  }
  if (openIdx.length > 1) {
    return { ok: false, fatal: `${openIdx.length} ${FENCE_OPEN} blocks found — exactly one is required` };
  }
  const start = openIdx[0] + 1;
  let end = -1;
  for (let i = start; i < lines.length; i++) {
    if (lines[i].trim() === FENCE_CLOSE) {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { ok: false, fatal: `${FENCE_OPEN} block is never closed with a bare ${FENCE_CLOSE}` };
  }
  const jsonText = lines.slice(start, end).join('\n');
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch (e) {
    return { ok: false, fatal: `mcp-coverage-facts block is not valid JSON: ${e.message}` };
  }
  if (!Array.isArray(data)) {
    return { ok: false, fatal: 'mcp-coverage-facts block must be a JSON array' };
  }
  return { ok: true, entries: data };
}

const KINDS = ['tool', 'script'];

function validateEntry(entry) {
  const problems = [];
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return ['entry is not a JSON object'];
  }
  if (typeof entry.kind !== 'string' || !KINDS.includes(entry.kind)) {
    problems.push(`"kind" must be one of ${KINDS.join(', ')}`);
    return problems;
  }
  const keys = Object.keys(entry);
  const allowedKeys = entry.kind === 'tool' ? ['kind', 'name'] : ['kind', 'path'];
  for (const k of keys) {
    if (!allowedKeys.includes(k)) problems.push(`unrecognized key "${k}" for kind "${entry.kind}"`);
  }
  for (const k of allowedKeys) {
    if (!(k in entry)) problems.push(`missing key "${k}" for kind "${entry.kind}"`);
  }
  if (problems.length > 0) return problems;
  if (entry.kind === 'tool') {
    if (typeof entry.name !== 'string' || entry.name === '') problems.push('"name" must be a non-empty string');
  } else {
    if (typeof entry.path !== 'string' || entry.path === '') problems.push('"path" must be a non-empty string');
  }
  return problems;
}

/* ---------------------------------------------------------------------- *
 * Comparison — the only place declared and real facts ever meet.
 * ---------------------------------------------------------------------- */

function compare(manifestEntries, realTools, realScripts) {
  const findings = [];
  const declaredTools = new Set();
  const declaredScripts = new Set();

  for (const entry of manifestEntries) {
    const problems = validateEntry(entry);
    if (problems.length > 0) {
      findings.push({
        kind: 'malformed_entry',
        id: entry && (entry.name || entry.path) ? entry.name || entry.path : '(unnamed)',
        detail: problems.join('; '),
      });
      continue;
    }
    if (entry.kind === 'tool') {
      if (declaredTools.has(entry.name)) {
        findings.push({ kind: 'duplicate_entry', id: entry.name });
        continue;
      }
      declaredTools.add(entry.name);
    } else {
      if (declaredScripts.has(entry.path)) {
        findings.push({ kind: 'duplicate_entry', id: entry.path });
        continue;
      }
      declaredScripts.add(entry.path);
    }
  }

  for (const tool of realTools) {
    if (!declaredTools.has(tool)) findings.push({ kind: 'tool_no_entry', id: tool });
  }
  for (const tool of declaredTools) {
    if (!realTools.includes(tool)) findings.push({ kind: 'entry_no_tool', id: tool });
  }
  for (const script of realScripts) {
    if (!declaredScripts.has(script)) findings.push({ kind: 'script_no_entry', id: script });
  }
  for (const script of declaredScripts) {
    if (!realScripts.includes(script)) findings.push({ kind: 'entry_no_script', id: script });
  }

  return findings;
}

function formatFinding(f) {
  return `${f.kind}\t${f.id}${f.detail ? '\t' + f.detail : ''}`;
}

/* ---------------------------------------------------------------------- *
 * CLI
 * ---------------------------------------------------------------------- */

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  let matrixPath = path.join(process.cwd(), 'docs', 'mcp-coverage-matrix.md');
  let toolsDir = path.join(process.cwd(), 'tooling', 'mcp-gitlab', 'tools');
  let repoRoot = process.cwd();

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--matrix') {
      matrixPath = argv[++i];
    } else if (argv[i] === '--tools-dir') {
      toolsDir = argv[++i];
    } else if (argv[i] === '--repo-root') {
      repoRoot = argv[++i];
    } else {
      process.stderr.write(`ERROR: unrecognized argument: ${argv[i]}\n`);
      usage();
    }
  }

  if (!fs.existsSync(matrixPath)) {
    process.stderr.write(`ERROR: mcp-coverage-matrix.md not found at ${matrixPath}\n`);
    process.exit(2);
  }

  const manifest = parseManifest(fs.readFileSync(matrixPath, 'utf8'));
  if (!manifest.ok) {
    process.stderr.write(`ERROR: ${manifest.fatal}\n`);
    process.exit(2);
  }

  let realTools;
  let realScripts;
  try {
    realTools = listRealTools(toolsDir);
    realScripts = listRealApiReachingScripts(repoRoot);
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exit(2);
  }

  const findings = compare(manifest.entries, realTools, realScripts);

  process.stdout.write(
    'NOTE: not mechanically checked — that a listed name/path is DESCRIBED correctly elsewhere in the ' +
      'matrix, only that it exists on both sides. See docs/mcp-coverage-matrix.md §6 for the (human) ' +
      'reverse-pass audit this script does not replace.\n',
  );

  if (findings.length === 0) {
    process.stdout.write(
      `OK: ${manifest.entries.length} mcp-coverage-facts entries match the real tree exactly ` +
        `(${realTools.length} registered tool(s), ${realScripts.length} GitLab-reaching script(s))\n`,
    );
    return;
  }

  for (const f of findings) {
    process.stdout.write(`FOUND: ${formatFinding(f)}\n`);
  }
  process.stderr.write(`ERROR: ${findings.length} finding(s) — see FOUND lines above\n`);
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = {
  listRealTools,
  listRealApiReachingScripts,
  parseManifest,
  validateEntry,
  compare,
  FENCE_OPEN,
  FENCE_CLOSE,
};

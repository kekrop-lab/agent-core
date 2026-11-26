// VENDORED from agent-core@v2.39.0 — do not edit here; open a task in agent-core
/*
 * identity-table — the single reader of `.claude/project_params.md` §7
 * ("Agent identities") that this hook family shares, extracted at Task #870
 * out of `commit-identity-guard.cjs` (its original home) so that
 * `push-credential-guard.cjs`'s commit-ownership leg (TOOL-CRED-14/15)
 * REUSES the one table reader instead of carrying a second, drifting copy.
 *
 * A LIBRARY, not a hook — never wired into `settings.json`. Same "factor the
 * shared piece out once a second caller needs it" precedent as
 * `native-path.cjs` and `shell-tokenize.cjs`.
 *
 * Table shape parsed (bounded, not a general Markdown parser), from the `## 7.`
 * heading up to the next `## <digit>` heading or end of file:
 *   1. Every `|`-delimited row whose THIRD cell contains an `@` (a real
 *      identity row; the header and separator rows carry no `@`). Cell 1 is
 *      the role label, cell 2 the username, cell 3 the email, cell 4 the PAT
 *      file. Backticks are stripped; a cell carrying an unfilled `<...>`
 *      placeholder is skipped.
 *   2. Every inline `` `name` / `email` `` pair elsewhere in the section (the
 *      Architect bullet).
 * Each pair also carries a `role`: the PAT file's basename without `.pat`
 * when the row names one (so `Tech-Writer` -> `tech-writer`, matching the
 * `<role>.pat` a push names), else the row's role label lowercased with
 * spaces hyphenated; for an inline pair the `**Label:**` bold label on the
 * same line, lowercased; else `null` (a pair with no role is still a valid
 * identity for the commit-identity check).
 *
 * Every function is total: it returns `[]`/`null`, never throws.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { toNativePath } = require('./native-path.cjs');

// Bounded like every other git call in this hook family: a stuck git must not
// hang a synchronous PreToolUse hook; a timeout throws and the callers fall
// back (cwd-relative table path / fail open).
const GIT_CONFIG_TIMEOUT_MS = 5000;

/**
 * Parses `.claude/project_params.md` §7 into `{username, email, role}`
 * entries. Returns `[]` when the heading is absent or nothing parses as a real
 * identity — the caller treats that as a data-source failure and fails open.
 */
// No list of role names lives here or in the two guards that read this table: a role's identity is whatever
// row the project's section 7 holds for it, so a layer role is accepted exactly like a core role (MCP-LROLE-14).
function parseIdentityTable(text) {
  const headingMatch = /^##\s+7\./m.exec(text);
  if (!headingMatch) return [];
  const rest = text.slice(headingMatch.index);
  const nextHeadingMatch = /\n##\s+\d/.exec(rest.slice(1));
  const section = nextHeadingMatch ? rest.slice(0, nextHeadingMatch.index + 1) : rest;

  const pairs = [];
  const seen = new Set();

  const addPair = (username, email, role) => {
    if (!username || !email) return;
    if (/[<>]/.test(username) || /[<>]/.test(email)) return; // unfilled `<...>` placeholder
    const key = username + '\0' + email;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ username, email, role: role || null });
  };

  // Pass 1 — pipe-table rows whose THIRD cell carries an `@`.
  for (const line of section.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const rawCells = trimmed.split('|');
    // Drop the empty leading/trailing cells a `|`-bounded row always
    // produces (`"| a | b |".split("|")` -> `["", " a ", " b ", ""]`).
    const cells = rawCells.slice(1, rawCells.length - 1).map((c) => c.trim());
    if (cells.length < 3) continue;
    const email = cells[2].replace(/`/g, '').trim();
    if (!email.includes('@')) continue;
    const username = cells[1].replace(/`/g, '').trim();
    let role = null;
    const patCell = cells.length >= 4 ? cells[3].replace(/`/g, '').trim() : '';
    const patMatch = /([A-Za-z0-9_-]+)\.pat$/.exec(patCell);
    if (patMatch) {
      role = patMatch[1].toLowerCase();
    } else {
      const label = cells[0].replace(/[`*]/g, '').trim();
      if (label !== '' && !/[<>]/.test(label)) role = label.toLowerCase().replace(/\s+/g, '-');
    }
    addPair(username, email, role);
  }

  // Pass 2 — inline `` `name` / `email` `` pairs elsewhere in the section.
  for (const line of section.split(/\r?\n/)) {
    const inlineRe = /`([^`\s]+)`\s*\/\s*`([^`\s]+@[^`\s]+)`/g;
    const labelMatch = /\*\*([A-Za-z][A-Za-z -]*):\*\*/.exec(line);
    const role = labelMatch ? labelMatch[1].trim().toLowerCase().replace(/\s+/g, '-') : null;
    let m;
    while ((m = inlineRe.exec(line)) !== null) {
      addPair(m[1], m[2], role);
    }
  }

  return pairs;
}

/**
 * Top-level directory of the repository (or linked worktree) holding
 * `nativeCwd`, or `null` when it cannot be resolved. Never throws.
 */
function repoRootOf(nativeCwd) {
  try {
    const out = execFileSync('git', ['-C', nativeCwd, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_CONFIG_TIMEOUT_MS,
    }).trim();
    return out === '' ? null : toNativePath(out);
  } catch {
    return null;
  }
}

/**
 * Reads and parses §7 against `cwdInput` (a hook payload's own `cwd`). The
 * table lives at the repository root; a role may commit from a subdirectory,
 * where resolving against the cwd finds nothing and the check silently allows
 * every identity. A cwd outside any repository keeps the cwd-relative path, so
 * the PROC-PARAMS-12 fail-open (no table found) is unchanged. Returns `[]` on
 * any read/parse failure.
 */
function loadIdentityTable(cwdInput) {
  try {
    const nativeCwd = toNativePath(cwdInput);
    const resolved = path.resolve(repoRootOf(nativeCwd) || nativeCwd, '.claude', 'project_params.md');
    const text = fs.readFileSync(resolved, 'utf8');
    return parseIdentityTable(text);
  } catch {
    return [];
  }
}

module.exports = { parseIdentityTable, repoRootOf, loadIdentityTable, GIT_CONFIG_TIMEOUT_MS };

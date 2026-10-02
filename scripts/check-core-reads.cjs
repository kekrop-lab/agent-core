#!/usr/bin/env node
/*
 * scripts/check-core-reads.cjs — Task #714: fails when a core instructs the role to go and READ a file.
 * The point of an assembled core is that the role starts with its contract in hand; a "read X.md" step is a
 * voluntary load that a role can skip, and every such step is a place where the core quietly grows back
 * into a pointer to more text.
 *
 * Scans exactly the texts scripts/core-texts.cjs defines (universal core, each role's freshly assembled
 * core incl. its loader head, the Architect SessionStart payload) — this repository's own cores only.
 *
 * Detected (may span a line break; verbs read/reads/reading, never "read-only" or "not read"):
 *   R1  a read verb followed, within 200 non-backtick chars, by a backticked file name (.md .txt .cjs .json
 *       .yml .sh) — "read `x.md`", "reads its own `.../project_patterns.md`", "read the contract: `y.md`"
 *   R2  the phrase "Read tool"
 *   R3  "before" and a read verb in one sentence, either order ("before you read", "Read it before writing")
 *   R4  a capitalised imperative "Read it/them/both/the/its/this/every/..." ("Read both before ...")
 *   R5  "Check every `...md`" (the stack auto-read step; its read verb sits on a later line)
 * Accepted false positives (allowlist them with a reason): "read" as a noun in a sentence that also has
 * "before", and a prohibition naming a file ("never a direct file read (`x.md`)").
 *
 * ALLOWLIST: scripts/core-read-allowlist.json — [{ "cores": ["*" | label, ...], "line": "<substring of the
 * offending LINE>", "reason": "<why this read is legitimate or until when it stays>" }]. Every entry must
 * carry a non-empty reason, and an entry that matches nothing fails the check (a stale exemption would
 * otherwise silently stop covering anything). Allowlist a line only with a reason a reviewer can weigh.
 *
 * Exit: 0 clean; 1 violations / stale allowlist entries; 2 unusable input.
 * Usage: node scripts/check-core-reads.cjs [--repo-root <dir>]
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { coreTexts, repoRootFromArgv } = require('./core-texts.cjs');

// Verb forms: read / reads / reading, but never "read-only" and never a negation ("do not read").
const V = String.raw`(?<!\bnot )\b(?:read|reads|reading)\b(?!-)`;
const EXT = String.raw`\.(?:md|txt|cjs|json|ya?ml|sh)`;
const BT = '`';
const RULES = [
  // R1: a read verb, then (within ~a sentence, line breaks allowed) a backticked file name.
  // The gap may not cross a sentence end (a full stop followed by whitespace).
  ['R1', new RegExp(V + '(?:[^' + BT + '.]|\\.(?!\\s)){0,200}' + BT + '[^' + BT + '\\n]*' + EXT + '[^' + BT + '\\n]*' + BT, 'gi')],
  ['R2', /\bRead tool\b/gi],
  // R3: "read ... before" and "before ... read" inside one sentence (no full stop between).
  ['R3', new RegExp(String.raw`\bbefore\b[^.]{0,80}` + V, 'gi')],
  ['R3', new RegExp(V + String.raw`[^.]{0,80}\bbefore\b`, 'gi')],
  // R4: a capitalised imperative "Read it/them/both/the ..." (the capital keeps the tool list "Read, Write"
  // and prose like "already read" out).
  ['R4', /\bRead (?:it|them|both|the|its|this|these|those|every|each|all|any)\b/g],
  // R5: the stack auto-read step: "Check every `.../index.md`" (its read verb sits on a later line).
  ['R5', /\bCheck every `[^`\n]*\.md`/gi],
];

// Finds every violation in one text: [{ rule, lineNo, line }] (one per distinct line+rule).
function scan(text) {
  const out = [];
  const seen = new Map();
  for (const [rule, re] of RULES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) {
      const lineNo = text.slice(0, m.index).split('\n').length;
      const line = text.split('\n')[lineNo - 1];
      // One violation per line, naming every rule that fired on it (an allowlist entry covers the line).
      if (!seen.has(lineNo)) { seen.set(lineNo, { rule, lineNo, line }); out.push(seen.get(lineNo)); }
      else if (!seen.get(lineNo).rule.split('+').includes(rule)) seen.get(lineNo).rule += '+' + rule;
      if (m.index === re.lastIndex) re.lastIndex++;
    }
  }
  return out;
}

function loadAllowlist(root) {
  const file = path.join(root, 'scripts', 'core-read-allowlist.json');
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(list)) throw new Error(`${file}: must be a JSON array`);
  list.forEach((e, i) => {
    if (!e || typeof e.line !== 'string' || !e.line) throw new Error(`${file}[${i}]: "line" must be a non-empty string`);
    if (typeof e.reason !== 'string' || !e.reason.trim()) throw new Error(`${file}[${i}]: "reason" must be a non-empty string`);
    if (!Array.isArray(e.cores) || !e.cores.length) throw new Error(`${file}[${i}]: "cores" must be a non-empty array ("*" or core labels)`);
  });
  return list;
}

function main(argv) {
  const { root, rest } = repoRootFromArgv(argv);
  if (rest.length) throw new Error(`unknown argument: ${rest[0]}`);
  const allow = loadAllowlist(root);
  const used = new Set();
  const violations = [];
  for (const c of coreTexts(root)) {
    for (const v of scan(c.text)) {
      const idx = allow.findIndex((e) => (e.cores.includes('*') || e.cores.includes(c.label)) && v.line.includes(e.line));
      if (idx >= 0) { used.add(idx); continue; }
      violations.push(`${c.label} (${c.files.join(' + ')}) line ${v.lineNo} [${v.rule}]: ${v.line.trim().slice(0, 160)}`);
    }
  }
  const stale = allow.map((e, i) => [e, i]).filter(([, i]) => !used.has(i))
    .map(([e]) => `allowlist entry matches nothing (remove it): ${JSON.stringify(e.line)}`);
  if (violations.length || stale.length) {
    process.stderr.write(
      (violations.length ? 'read instruction(s) in a core — remove it, or allowlist the line WITH a reason in ' +
        'scripts/core-read-allowlist.json:\n  ' + violations.join('\n  ') + '\n' : '') +
      (stale.length ? stale.join('\n') + '\n' : ''));
    return 1;
  }
  process.stdout.write(`OK: no unallowlisted read instruction in any core (${allow.length} allowlisted)\n`);
  return 0;
}

module.exports = { scan };
if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exitCode = 2;
  }
}

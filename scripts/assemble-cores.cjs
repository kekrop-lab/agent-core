#!/usr/bin/env node
/*
 * scripts/assemble-cores.cjs — Task #713: assembles each role's core text into the file the role
 * actually starts from, so the role never has to be told to go and read its own contract.
 *
 * SOURCES (the decision recorded on #713, step 1):
 *   * the role text stays where it always was: core/skills/<role>/SKILL.md (frontmatter dropped);
 *   * the per-role loader (frontmatter + identity steps) is the "head" in scripts/agent-heads/<role>.md,
 *     carrying one `<!-- ASSEMBLE:ROLE_CORE -->` marker line where the role text goes;
 *   * the Architect has no sub-session loader: scripts/agent-heads/architect-output-style.md (same marker,
 *     carrying the output-style frontmatter) plus core/skills/architect/SKILL.md is the output style the
 *     main session runs under.
 * OUTPUTS (committed, vendored to consumers like any other vendored file):
 *   * core/agents/<role>.md for the six execution roles;
 *   * core/output-styles/architect.md (vendored to .claude/output-styles/architect.md; bootstrap.sh selects it
 *     with "outputStyle": "architect" in the consumer's settings.json — the main session's system prompt).
 * WHY HERE AND NOT IN bootstrap.sh: assembly runs once, in this repository, before a release; consumers
 * receive the finished file. A consumer's own project_patterns.md / overrides are NOT assembled in (user
 * decision on #713) — the assembled core keeps one step pointing the role at them.
 * WHY scripts/ AND NOT tooling/: tooling/ is vendored wholesale; the assembler and its heads are this
 * repository's own release machinery, never handed to a consumer.
 *
 * Usage: node scripts/assemble-cores.cjs [--check] [--repo-root <dir>]
 *   (default) rewrite every output; exit 0.
 *   --check   write nothing; exit 1 listing each output that is missing or differs from a fresh assembly.
 * Line endings: every input is normalised to LF before assembly and every comparison is LF-vs-LF, so a
 * Windows checkout with core.autocrlf cannot make --check fail.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const MARKER = '<!-- ASSEMBLE:ROLE_CORE -->';
// The Architect's output, named once: scripts/core-texts.cjs keys its budget label off it.
const ARCHITECT_OUT = 'core/output-styles/architect.md';
// The core execution roles are the heads in scripts/agent-heads/ (the Architect's head is the
// output-style one); a role added to core/ with its head is assembled with no edit here. A layer
// role is not assembled at all: its layer ships the finished agent file (see core-texts.cjs).
function rolesOf(root) {
  return fs.readdirSync(path.join(root, 'scripts', 'agent-heads'))
    .filter((f) => f.endsWith('.md') && f !== 'architect-output-style.md')
    .map((f) => f.slice(0, -3))
    .sort();
}
const ROLES = rolesOf(path.resolve(__dirname, '..'));

function readLf(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

// Drops the leading `---` frontmatter block and surrounding blank lines; fails loudly on a source
// that has none, since that would silently inline the wrong text.
function skillBody(text, file) {
  const m = /^---\n[\s\S]*?\n---\n/.exec(text);
  if (!m) throw new Error(`${file}: no leading frontmatter block — not a SKILL.md source`);
  const body = text.slice(m[0].length).replace(/^\n+/, '').replace(/\n+$/, '');
  if (!body) throw new Error(`${file}: empty role text after the frontmatter`);
  return body + '\n';
}

function assemble(head, body, headFile) {
  const n = head.split(MARKER).length - 1;
  if (n !== 1) throw new Error(`${headFile}: expected exactly one ${MARKER} line, found ${n}`);
  return head.replace(MARKER + '\n', () => body).replace(MARKER, () => body);
}

function outputs(root) {
  const list = [];
  const heads = path.join(root, 'scripts', 'agent-heads');
  for (const role of rolesOf(root)) {
    list.push({
      out: 'core/agents/' + role + '.md',
      head: path.join(heads, `${role}.md`),
      skill: path.join(root, 'core', 'skills', role, 'SKILL.md'),
    });
  }
  list.push({
    out: ARCHITECT_OUT,
    head: path.join(heads, 'architect-output-style.md'),
    skill: path.join(root, 'core', 'skills', 'architect', 'SKILL.md'),
  });
  return list;
}

function main(argv) {
  let check = false;
  let root = path.resolve(__dirname, '..');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') check = true;
    else if (argv[i] === '--repo-root') root = path.resolve(argv[++i] || '');
    else throw new Error(`unknown argument: ${argv[i]}`);
  }
  const stale = [];
  for (const o of outputs(root)) {
    const fresh = assemble(readLf(o.head), skillBody(readLf(o.skill), o.skill), o.head);
    const dest = path.join(root, o.out);
    const current = fs.existsSync(dest) ? readLf(dest) : null;
    if (current === fresh) continue;
    if (check) stale.push(o.out + (current === null ? ' (missing)' : ''));
    else {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, fresh);
    }
  }
  if (stale.length) {
    process.stderr.write(
      'assembled cores are stale — run `node scripts/assemble-cores.cjs` and commit the result:\n  ' +
        stale.join('\n  ') + '\n');
    return 1;
  }
  if (check) process.stdout.write('OK: every assembled core is up to date\n');
  return 0;
}

module.exports = { ROLES, ARCHITECT_OUT, readLf, skillBody, assemble, outputs };

// Required by the size-budget and read-instruction checks (#714) to reuse the assembly in memory;
// only a direct run does the work.
if (require.main === module) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exitCode = 2;
  }
}

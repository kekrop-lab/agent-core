// tests/lib/ui-board-fingerprint-cases.cjs — the cases of tests/ui-board-fingerprint.test.sh (fact UI-BRD-58): the fingerprint of the
// story-map cache (stack/ui/tooling/ui-board-story-cache.cjs) covers every script that can change which stories are looked up again or
// what a story names. A change to one of those files changes the fingerprint; and every script that ui-board.cjs loads, directly or not,
// the lazy loads included, is either hashed or listed by the module as not hashed, with the reason. No browser, no git, no network.

'use strict';

require('./case-guard.cjs');
const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');
const { stackDir } = require('./ui-layers.cjs');

// The layers laid out as a project has them: .claude/stack/<layer>/ and .claude/tooling/.
const STACK = stackDir();
const CLAUDE = path.dirname(STACK);
const cache = require(path.join(STACK, 'ui', 'tooling', 'ui-board-story-cache.cjs'));

// The name of a file as the module writes it: below stack/, or `tooling/...` for the shared tooling.
const nameOf = (file) => path.relative(file.startsWith(STACK + path.sep) ? STACK : CLAUDE, file).split(path.sep).join('/');

// UI-BRD-58: a change to the bytes of each of these changes the fingerprint (the copy is restored after each).
{
  const before = cache.fingerprint();
  for (const rel of ['ui/tooling/ui-board-delta.cjs', 'ui/tooling/ui-linkage.cjs', 'ui/tooling/ui-entities.cjs', 'ui/tooling/ui-root.cjs',
    'ui/tooling/ui-workers.cjs', 'ui/tooling/ui-screenshots-core.cjs', 'tooling/project-layout.cjs']) {
    const file = path.join(rel.startsWith('tooling/') ? CLAUDE : STACK, ...rel.split('/'));
    const bytes = fs.readFileSync(file);
    fs.appendFileSync(file, '\n// changed\n');
    check(`UI-BRD-58 a change to ${rel} changes the fingerprint`, cache.fingerprint() !== before);
    fs.writeFileSync(file, bytes);
  }
  eq('UI-BRD-58 the same bytes give the same fingerprint', before, cache.fingerprint());
}

// ---------------------------------------------------------------------------------------------------------------------------
// UI-BRD-58: the walk of everything ui-board.cjs loads
// ---------------------------------------------------------------------------------------------------------------------------
// An edge is a relative `require('...')` or a `path.join(__dirname, ..., '<name>.cjs')`, which is how a script names what it loads
// lazily or runs. Comment lines are no code.
const JOINED = /path\.join\(__dirname((?:,\s*'[^']*')+)\)/g;
// A `require` of something other than a string cannot be followed by this walk, so each such form is one of these or the test fails.
const OPAQUE_ALLOWED = {
  // a package of the project, never a vendored script
  '*': [/^require\.resolve\(/],
  // the --renderer of the command of the screenshot job, which the board does not run
  'ui/tooling/ui-screenshots-core.cjs': [/^path\.resolve\(process\.cwd\(\), o\.renderer\)/],
};
const reached = new Set();
const opaque = [];
const queue = [path.join(STACK, 'ui', 'tooling', 'ui-board.cjs')];
const excepted = cache.NOT_HASHED || {};
while (queue.length > 0) {
  const file = queue.pop();
  const name = nameOf(file);
  if (reached.has(name)) continue;
  reached.add(name);
  const source = fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const m of source.matchAll(/require\(\s*'(\.[^']*)'\s*\)/g)) queue.push(path.resolve(path.dirname(file), m[1]));
  for (const m of source.matchAll(JOINED)) {
    const target = path.join(path.dirname(file), ...[...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]));
    if (target.endsWith('.cjs')) queue.push(target);
  }
  if (name in excepted) continue;
  for (const m of source.matchAll(/(?<![.\w])require\((?!\s*'[^']*'\s*\))/g)) {
    const arg = source.slice(m.index + m[0].length).trimStart();
    if ([...OPAQUE_ALLOWED['*'], ...(OPAQUE_ALLOWED[name] || [])].some((re) => re.test(arg))) continue;
    // `const file = path.join(__dirname, ...)` above a `require(file)` is an edge already followed.
    const joined = /^file\)/.test(arg) && /const file = path\.join\(__dirname(?:,\s*'[^']*')+\);(?:(?!const file =)[\s\S])*$/.test(source.slice(0, m.index));
    if (!joined) opaque.push(`${name}: require(${arg.split('\n')[0]}`);
  }
}
const hashed = (cache.FINGERPRINTED || []).filter((n) => n.endsWith('.cjs'));
for (const name of ['ui-web/tooling/ui-web-renderer.cjs', 'ui/tooling/ui-screenshots-core.cjs', 'tooling/project-layout.cjs']) {
  check(`UI-BRD-58 the walk follows the lazy load of ${name}`, reached.has(name));
}
eq('UI-BRD-58 every require of a hashed script can be followed', '', opaque.join('; '));
eq('UI-BRD-58 every script the board loads is hashed or listed as not hashed', '', [...reached].filter((n) => !hashed.includes(n) && !(n in excepted)).sort().join(' '));
eq('UI-BRD-58 no listed exception is stale: the board loads each one', '', Object.keys(excepted).filter((n) => !reached.has(n)).join(' '));
eq('UI-BRD-58 no hashed script is stale: the board loads each one', '', hashed.filter((n) => !reached.has(n)).join(' '));
eq('UI-BRD-58 a script is hashed or an exception, never both', '', hashed.filter((n) => n in excepted).join(' '));
eq('UI-BRD-58 every exception states its reason', '', Object.entries(excepted).filter(([, why]) => typeof why !== 'string' || why.trim() === '').map(([n]) => n).join(' '));

finish('UI-BRD-58 the fingerprint covers every script that can change the story lookup');

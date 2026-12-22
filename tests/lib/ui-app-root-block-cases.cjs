// tests/lib/ui-app-root-block-cases.cjs — the comparison half of tests/ui-app-root-block.test.sh (facts UI-ROOT-22, UI-ROOT-23 and the token and marker
// rules of the vendoring facts): the shell test runs the REAL wire_gitlab_ci() of bootstrap.sh over the real fragments of a set of UI layers
// and hands this file the `.gitlab-ci.yml` it wrote. Here the fragment part of the managed block is compared, byte for byte, with the
// fragments of the same commit rendered by tests/lib/app-root-render.cjs for the same value, and the block is read once more for the
// rule of UI-ROOT-23. argv: <written .gitlab-ci.yml> <repository root> <appRoot value or "."> <layer> [<layer>...]. Node core only.
//
// Prints one line `OK <label>` per success and exits 1 with the differences otherwise.

'use strict';

const fs = require('fs');
const cp = require('child_process');
const { reached } = require('./case-guard.cjs');
const { renderFragment } = require('./app-root-render.cjs');
const yaml = require('./mini-yaml.cjs');

const [written, repo, value, ...layers] = process.argv.slice(2);
const fail = (msg) => { process.stderr.write(`FAIL: ${msg}\n`); process.exit(1); };

const git = (...args) => cp.execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const block = fs.readFileSync(written, 'utf8').replace(/\r\n/g, '\n');
const START = block.indexOf('\n# --- CI fragment from layer');
const END = block.indexOf('\n# <<< agent-core managed block (bootstrap.sh) <<<');
if (START < 0 || END < 0) fail(`the block has no fragment section in ${written}`);
const actual = block.slice(START, END + 1);

// The fragments by directory of the same commit, in the order bootstrap splices them (layer order, then file name).
let expected = '';
let count = 0;
for (const layer of layers) {
  const names = git('ls-tree', '-r', '--name-only', 'HEAD', '--', `${layer}/ci`).split('\n').filter((p) => p.startsWith(`${layer}/ci/`) && p.endsWith('.yml') && !p.slice(layer.length + 4).includes('/')).sort();
  for (const p of names) {
    // $(...) in bootstrap strips the trailing newlines and printf adds exactly one back.
    const text = git('show', `HEAD:${p}`).replace(/\r\n/g, '\n').replace(/\n+$/, '');
    expected += `\n# --- CI fragment from layer '${layer}': ${p} (spliced verbatim) ---\n${renderFragment(text, value)}\n`;
    count++;
  }
}
if (count === 0) fail('no fragment found for the layers');
if (actual !== expected) {
  let i = 0;
  while (i < actual.length && actual[i] === expected[i]) i++;
  fail(`the block of ${layers.join(',')} for ${value === '.' ? 'the repository root' : value} differs from the rendered fragments at byte ${i}:\n  actual   ...${JSON.stringify(actual.slice(Math.max(0, i - 60), i + 120))}\n  expected ...${JSON.stringify(expected.slice(Math.max(0, i - 60), i + 120))}`);
}

if (value === '.') {
  if (/@app-root|app-root-only/.test(actual)) fail('the block for the repository root holds the token or the marker');
} else {
  if (actual.includes('@app-root/') || actual.includes('app-root-only')) fail('the block holds the token or the marker');
  // UI-ROOT-23 on the written block: each literal path of rules:changes, cache:key:files and each *_INPUT default is below the folder, from **/, or exempt.
  const doc = yaml.parse(actual.split('\n').filter((l) => !/^# --- CI fragment/.test(l)).join('\n'));
  const bad = [];
  (function walk(node) {
    if (Array.isArray(node)) {
      node.forEach((v) => walk(v));
      return;
    }
    if (node === null || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      const list = (k === 'changes' && v && Array.isArray(v.paths) && v.paths) || (k === 'key' && v && typeof v === 'object' && Array.isArray(v.files) && v.files) || [];
      const inputs = k === 'variables' && v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).filter(([n]) => /_INPUT$/.test(n)).map(([, x]) => x) : [];
      for (const p of [...list, ...inputs]) {
        if (!(p.startsWith(`${value}/`) || p.startsWith('**/') || p.startsWith('.claude/') || p === '.gitlab-ci.yml' || /^\$\{?[A-Z0-9_]+\}?$/.test(p))) bad.push(p);
      }
      walk(v);
    }
  })(doc);
  if (bad.length > 0) fail(`literal paths left anchored at the repository root in the written block: ${JSON.stringify(bad)}`);
}
reached();
process.stdout.write(`OK ${layers.join(',')} ${value === '.' ? 'root' : value} (${count} fragments, ${actual.length} bytes)\n`);

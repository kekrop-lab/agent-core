// tests/lib/ci-fragments-script-strings-cases.cjs — the cases of tests/ci-fragments-script-strings.test.sh
// (facts VEN-VTP-3, VEN-VTP-6; Task #1087): every `script` / `before_script` / `after_script` entry of every
// vendored CI fragment is a string. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');

const ROOT = path.join(__dirname, '..', '..');
const KEYS = ['script', 'before_script', 'after_script'];
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- the reader follows YAML on a plain list item (a laxer reader would hide the defect) -----------------------
{
  const entry = (item) => yaml.parse(`job:\n  script:\n    - ${item}\n`).job.script[0];
  check('VEN-VTP-3 reader: a plain item holding `: ` is a mapping', isMap(entry('echo "verified-tree-probe: apk failed"')));
  check('VEN-VTP-3 reader: a plain item ending in `:` is a mapping', isMap(entry('echo header:')));
  check('VEN-VTP-3 reader: `- a: b` is a mapping', isMap(entry('a: b')));
  eq('VEN-VTP-3 reader: a double-quoted item is a string', 'echo "x: y"', entry("'echo \"x: y\"'"));
  eq('VEN-VTP-3 reader: a single-quoted item is a string', 'echo a: b', entry("'echo a: b'"));
  eq('VEN-VTP-3 reader: a plain item with `:` not followed by a blank is a string', 'echo http://x:80/y', entry('echo http://x:80/y'));
  eq('VEN-VTP-3 reader: a `: ` inside a trailing comment is not part of the scalar', 'echo a', entry('echo a # b: c'));
  eq('VEN-VTP-3 reader: a `- |` block item holding `: ` is a string', 'echo "a: b"\n', yaml.parse('job:\n  script:\n    - |\n      echo "a: b"\n').job.script[0]);
}

// ---- every vendored fragment ---------------------------------------------------------------------------------------
// The fragment set is the one bootstrap.sh wires: any `<layer>/ci/*.yml` of core, tooling and stack/<name>.
function fragments() {
  const out = [];
  const layers = ['core', 'tooling'];
  const stackDir = path.join(ROOT, 'stack');
  if (fs.existsSync(stackDir)) for (const d of fs.readdirSync(stackDir).sort()) layers.push(`stack/${d}`);
  for (const layer of layers) {
    const ci = path.join(ROOT, ...layer.split('/'), 'ci');
    if (!fs.existsSync(ci) || !fs.statSync(ci).isDirectory()) continue;
    for (const f of fs.readdirSync(ci).sort()) if (f.endsWith('.yml')) out.push(`${layer}/ci/${f}`);
  }
  return out;
}

function offenders(rel, doc) {
  const bad = [];
  for (const [job, def] of Object.entries(doc || {})) {
    if (!isMap(def)) continue;
    // A job, a hidden `.job` and `default:` all carry the keys directly.
    for (const key of KEYS) {
      if (!(key in def)) continue;
      const list = def[key];
      if (typeof list === 'string') continue;
      if (!Array.isArray(list)) { bad.push(`${rel}: job ${job}: ${key} is not a string or a list: ${JSON.stringify(list)}`); continue; }
      list.forEach((e, i) => {
        if (typeof e !== 'string') bad.push(`${rel}: job ${job}: ${key} entry ${i + 1} is not a string (YAML reads it as ${JSON.stringify(e)}): quote the whole line`);
      });
    }
  }
  return bad;
}

const files = fragments();
check('VEN-VTP-6 fragments found (the vendored CI fragment set is not empty)', files.length > 0);
check('VEN-VTP-6 the probe fragment is among them', files.includes('stack/java/ci/verified-tree-probe.yml'));
for (const rel of files) {
  let doc;
  try {
    doc = yaml.parse(fs.readFileSync(path.join(ROOT, ...rel.split('/')), 'utf8'));
  } catch (e) {
    check(`VEN-VTP-3 ${rel} parses`, false, e.message);
    continue;
  }
  const bad = offenders(rel, doc);
  check(`VEN-VTP-3 ${rel}: every script entry is a string`, bad.length === 0, bad.join('; '));
}

finish('every script, before_script and after_script entry of every vendored CI fragment is a YAML string');

// tests/lib/ci-job-scripts-parse-bash-cases.cjs — the cases of tests/ci-job-scripts-parse-bash.test.sh
// (fact TOOL-LCI-5; Task #1119): every job script of every CI YAML this repository owns or ships parses under
// `bash -n`. Node core plus bash on PATH.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { check, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');

const ROOT = path.join(__dirname, '..', '..');
const KEYS = ['script', 'before_script', 'after_script'];
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-bash-n-'));
process.on('exit', () => fs.rmSync(scratch, { recursive: true, force: true }));

// null when `text` parses under bash, else bash's own message.
function bashParseError(text) {
  const f = path.join(scratch, 'job.sh');
  fs.writeFileSync(f, text.endsWith('\n') ? text : `${text}\n`);
  const r = cp.spawnSync('bash', ['-n', f], { encoding: 'utf8' });
  if (r.error) throw new Error(`cannot run bash: ${r.error.message}`);
  return r.status === 0 ? null : (r.stderr || `exit ${r.status}`).trim();
}

// The scripts of a parsed CI document: [{ job, key, text }]. Entries are joined with LF, as the runner joins them.
// A hidden template (`.foo`) and `default:` carry the keys directly, like a job.
function scripts(doc) {
  const out = [];
  for (const [job, def] of Object.entries(doc || {})) {
    if (!isMap(def)) continue;
    for (const key of KEYS) {
      if (!(key in def)) continue;
      const list = Array.isArray(def[key]) ? def[key] : [def[key]];
      out.push({ job, key, text: list.filter((e) => typeof e === 'string').join('\n') });
    }
  }
  return out;
}

// ---- the check fires on the defect class ----------------------------------------------------------------------
{
  const unfixed = `job:\n  script:\n    - export T="\${V:?V is not set (see this job's own comment)}"\n`;
  const s = scripts(yaml.parse(unfixed));
  check('TOOL-LCI-5 detector: an apostrophe inside a double-quoted ${V:?word} is flagged', s.length === 1 && bashParseError(s[0].text) !== null);
  const fixed = `job:\n  script:\n    - export T="\${V:?V is not set (see the comment on this job)}"\n`;
  check('TOOL-LCI-5 detector: the reworded line parses', bashParseError(scripts(yaml.parse(fixed))[0].text) === null);
}

// ---- the YAML files -------------------------------------------------------------------------------------------
function yamlFiles() {
  const out = [];
  if (fs.existsSync(path.join(ROOT, '.gitlab-ci.yml'))) out.push('.gitlab-ci.yml');
  const add = (dir) => {
    const abs = path.join(ROOT, ...dir.split('/'));
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) return;
    for (const f of fs.readdirSync(abs).sort()) if (f.endsWith('.yml')) out.push(`${dir}/${f}`);
  };
  add('.gitlab');
  const layers = ['core', 'tooling'];
  const stackDir = path.join(ROOT, 'stack');
  if (fs.existsSync(stackDir)) for (const d of fs.readdirSync(stackDir).sort()) layers.push(`stack/${d}`);
  for (const layer of layers) add(`${layer}/ci`);
  return out;
}

// The managed-block job template: the `echo "..."` lines bootstrap.sh writes from the first job name up to the
// fragment loop. Un-escaped, a static line is the YAML the consumer gets (the `$stage` of `stage:` is a name).
function managedBlockYaml() {
  const lines = fs.readFileSync(path.join(ROOT, 'bootstrap.sh'), 'utf8').replace(/\r\n/g, '\n').split('\n');
  const from = lines.findIndex((l) => l.trim() === 'echo "instructions-drift:"');
  if (from < 0) throw new Error('bootstrap.sh: the managed-block template (echo "instructions-drift:") is not found');
  const out = [];
  for (let i = from; i < lines.length; i++) {
    if (/^\s*#\s*Every selected layer's own CI job fragment/.test(lines[i])) break;
    const m = /^\s*echo "(.*)"\s*$/.exec(lines[i]);
    if (m) out.push(m[1].replace(/\\(["$\\`])/g, '$1').replace(/\$stage\b/g, 'verify'));
  }
  return `${out.join('\n')}\n`;
}

const sources = yamlFiles().map((rel) => ({ rel, read: () => fs.readFileSync(path.join(ROOT, ...rel.split('/')), 'utf8') }));
sources.push({ rel: 'bootstrap.sh (managed-block template)', read: managedBlockYaml });

check('TOOL-LCI-5 CI YAML files found', sources.length > 2);
check('TOOL-LCI-5 the repository pipeline is among them', sources.some((s) => s.rel === '.gitlab-ci.yml'));

for (const { rel, read } of sources) {
  let found;
  try {
    found = scripts(yaml.parse(read()));
  } catch (e) {
    check(`TOOL-LCI-5 ${rel} parses as YAML`, false, e.message);
    continue;
  }
  const bad = [];
  for (const s of found) {
    const err = s.text === '' ? null : bashParseError(s.text);
    if (err) bad.push(`job ${s.job} ${s.key}: ${err}`);
  }
  check(`TOOL-LCI-5 ${rel}: every job script parses under bash -n`, bad.length === 0, bad.join(' | '));
}

finish('every before_script, script and after_script of every CI YAML this repository owns or ships parses under bash -n');

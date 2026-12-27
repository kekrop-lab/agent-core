// tests/lib/ui-web-embed-tail-proof.cjs -- writes the mark that the tail of a finding of `ui-web-embed` names, exactly as the tail says, on a
// copy of the fixture project, runs `check` there and asserts that the finding is gone and that no other one appeared where the tool tries the
// mark: in the state samples of the element and, for a drift, at the instance. An instance in another sample is not tried (UI-WEB-670): a closed
// slot makes its fill the element's own there, and `refresh` writes it (Task #1462; facts UI-WEB-665 to UI-WEB-670, UI-DSG-151). The case files that print a tail hand their lines to `prove`. Node core only.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const markup = require('../../stack/ui-web/tooling/ui-web-markup.cjs');

const TAG = /<[a-z][^<>]*>/g;
const CLOSED = /^EMBED-STATE-INDISTINCT \S+ (\S+) (\S+) (\S+); .*?of (DS-[A-Z0-9-]+): data-ds-closed-slot="([^"]+)" on it, directly behind data-ds-slot, in every state sample /;
const NODE = /^EMBED-DRIFT (\S+):(\d+) (\S+) [^;]+; (?:nested|\d+ nested instances hold another state than the sample, the first) (DS-[A-Z0-9-]+) holds the state "([^"]*)", the sample "[^"]*": data-ds-slot="([^"]+)" on (its root|the root of each, one name each|the root of the first and the name of its sample on each other), behind data-ds-state at the end of the start tag, (in every state sample of \S+ and )?in this copy lets a copy choose$/;

// The findings of a run without their tails.
const plain = (lines) => lines.filter((l) => !/: OK \(/.test(l)).map((l) => l.split('; ')[0]);

const passports = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) passports(p, out);
    else if (p.endsWith('.json')) out.push(JSON.parse(fs.readFileSync(p, 'utf8')));
  }
  return out;
};
const samplesOf = (root, id) => [...new Set(passports(path.join(root, 'src')).find((x) => x.id === id).states.map((s) => s.sample))];

// Rewrites the start tags of the file `rel` that `change(tag, line)` answers with another text; the number of tags changed.
function retag(root, rel, change) {
  const abs = path.join(root, ...rel.split('/'));
  let n = 0;
  const out = fs.readFileSync(abs, 'utf8').split('\n').map((text, i) => text.replace(TAG, (tag) => {
    const next = change(tag, i + 1);
    if (next !== tag) n++;
    return next;
  })).join('\n');
  fs.writeFileSync(abs, out);
  return n;
}
// Writes `attr` directly behind `data-ds-slot` of every element of the file `rel` that is the slot `slot` of an instance of `nid` (the nearest
// `data-ds` ancestor-or-self of the element) and holds no such mark; the number of them.
function closeIn(root, rel, nid, slot, attr) {
  const abs = path.join(root, ...rel.split('/'));
  const text = fs.readFileSync(abs, 'utf8');
  const els = markup.elements(text);
  const edits = [];
  for (const e of els) {
    if (!e.attrs.has('data-ds-slot') || e.attrs.get('data-ds-slot') !== slot || e.attrs.has('data-ds-closed-slot')) continue;
    let p = e;
    while (p !== undefined && !p.attrs.has('data-ds')) p = els[p.parent];
    if (p === undefined || p.attrs.get('data-ds').split('@')[0] !== nid) continue;
    const at = e.spans.find((x) => x.name === 'data-ds-slot').end;
    edits.push({ start: at, end: at, insert: ` ${attr}` });
  }
  fs.writeFileSync(abs, markup.applyEdits(text, edits));
  return edits.length;
}
const append = (tag, attr) => tag.replace(/\s*>$/, ` ${attr}>`);
const nameOf = (tag, attr) => (new RegExp(`${attr}="([^"]*)"`).exec(tag) || [])[1];
const of = (tag, nid) => tag.includes(`data-ds="${nid}@`);

function write(root, line) {
  let m = CLOSED.exec(line);
  if (m !== null) {
    const [, id, , , nid, slot] = m;
    let n = 0;
    for (const rel of samplesOf(root, id)) {
      n += closeIn(root, rel, nid, slot, `data-ds-closed-slot="${slot}"`);
    }
    return n > 0;
  }
  m = NODE.exec(line);
  if (m === null) return false;
  const [, file, at, id, nid, held, slot, , samples] = m;
  const named = (k) => (slot === '<name>' ? `mine${k}` : slot);
  if (samples !== undefined) {
    for (const rel of samplesOf(root, id)) {
      let k = 0;
      retag(root, rel, (tag) => (of(tag, nid) && !tag.includes('data-ds-slot=') ? append(tag, `data-ds-slot="${named(++k)}"`) : tag));
    }
  }
  let k = 0;
  return retag(root, file, (tag, n) => (n === Number(at) && of(tag, nid) && nameOf(tag, 'data-ds-state') === held && !tag.includes('data-ds-slot=') ? append(tag, `data-ds-slot="${named(++k)}"`) : tag)) > 0;
}

// Whether the finding `l` stands where the mark of the line `line` was tried.
function tried(root, line, l) {
  const node = NODE.exec(line);
  const id = node === null ? CLOSED.exec(line)[1] : node[3];
  if (node !== null && l.includes(` ${node[1]}:${node[2]} `)) return true;
  return samplesOf(root, id).some((rel) => l.includes(` ${rel}:`) || l.endsWith(` ${rel}`));
}

// Asserts, for every line of `lines` that carries a tail, what its mark does to the project at `root`. `run(root)` gives the lines of
// `check`; `check(label, ok, detail)` is the assertion of the case file.
async function prove(root, lines, run, check) {
  for (const line of lines.filter((l) => /^EMBED-(DRIFT|STATE-INDISTINCT) .*; /.test(l))) {
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-web-embed-tail-'));
    try {
      fs.cpSync(root, copy, { recursive: true });
      const before = plain(await run(copy));
      const written = write(copy, line);
      const after = plain(await run(copy));
      const left = [...before];
      const added = after.filter((l) => {
        const i = left.indexOf(l);
        if (i >= 0) left.splice(i, 1);
        return i < 0;
      }).filter((l) => !written || tried(root, line, l));
      check(`UI-DSG-151 UI-WEB-670 the mark of the tail, written as it says, clears its finding and brings no other: ${line}`,
        written && !after.includes(line.split('; ')[0]) && added.length === 0, `written ${written}, added ${added.join('|')}, after ${after.join('|')}`);
    } finally {
      fs.rmSync(copy, { recursive: true, force: true });
    }
  }
}

module.exports = { prove };

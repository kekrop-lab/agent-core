// tests/lib/ui-web-screenshots-cases.cjs — the cases of tests/ui-web-screenshots.test.sh (facts UI-WEB-15,
// UI-WEB-25..38): the PNG comparison, `select` (which elements a run covers) and `compare` (samples,
// baselines and stories) of stack/ui-web. No browser: `compare` runs against the renderer of
// tests/lib/fake-renderer.cjs and small PNG files decoded with Node core `zlib`. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const png = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const FAKE = path.join(__dirname, 'fake-renderer.cjs');
const SKIPPED = 'ui-web-screenshots: skipped (no affected element)';

function shots(root, args, env) { return run(SCRIPT, ['--root', root].concat(args), { env: Object.assign({}, process.env, env || {}) }); }
const out = (r) => r.stdout.trim();

// ---- the independent PNG writer: filters 0..4 applied the forward way, so the decoder is judged by a
// second implementation and not by its own encoder ---------------------------------------------------
function crcTable() {
  const t = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
}
const TABLE = crcTable();
function crc(buf) { let c = 0xffffffff; for (const b of buf) c = TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
}
// pixels: array of rows, each a Buffer of width * channels bytes (8 bit). colorType 2 = RGB, 6 = RGBA, 0 = grey.
function pngFile(width, height, colorType, rows, filterType, options) {
  const o = options || {};
  const channels = { 0: 1, 2: 3, 6: 4 }[colorType];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = colorType; ihdr[12] = o.interlaced ? 1 : 0;
  const lines = [];
  let prev = Buffer.alloc(width * channels);
  for (let y = 0; y < height; y++) {
    const cur = rows[y];
    const line = Buffer.alloc(cur.length);
    for (let i = 0; i < cur.length; i++) {
      const a = i >= channels ? cur[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let pred = 0;
      if (filterType === 1) pred = a;
      else if (filterType === 2) pred = b;
      else if (filterType === 3) pred = (a + b) >> 1;
      else if (filterType === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[i] = (cur[i] - pred) & 0xff;
    }
    lines.push(Buffer.concat([Buffer.from([filterType]), line]));
    prev = cur;
  }
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr)];
  if (o.extraChunk) parts.push(chunk('tEXt', Buffer.from('Comment\0made by a test')));
  parts.push(chunk('IDAT', zlib.deflateSync(Buffer.concat(lines), { level: o.level === undefined ? 6 : o.level })), chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}
function rgbRows(width, height, fn) {
  const rows = [];
  for (let y = 0; y < height; y++) { const r = Buffer.alloc(width * 3); for (let x = 0; x < width; x++) r.set(fn(x, y), x * 3); rows.push(r); }
  return rows;
}
const gradient = (x, y) => [x * 40, y * 50, (x + y) * 20];

// ---- UI-WEB-28: equality is by pixels, with no tolerance ---------------------------------------------------
{
  const rows = rgbRows(6, 5, gradient);
  const base = pngFile(6, 5, 2, rows, 0);
  eq('UI-WEB-28 the independent writer is readable by the decoder', true, png.decode(base).width === 6 && png.decode(base).rows.length === 5);
  for (const filter of [0, 1, 2, 3, 4]) {
    eq(`UI-WEB-28 the same pixels under filter ${filter} are equal`, true, png.same(base, pngFile(6, 5, 2, rows, filter)));
  }
  eq('UI-WEB-28 the same pixels under another compression level and an extra chunk are equal', true, png.same(base, pngFile(6, 5, 2, rows, 4, { level: 0, extraChunk: true })));
  const one = rgbRows(6, 5, (x, y) => (x === 3 && y === 2 ? [gradient(x, y)[0], gradient(x, y)[1], gradient(x, y)[2] + 1] : gradient(x, y)));
  eq('UI-WEB-28 one pixel one step apart is not equal: no tolerance', false, png.same(base, pngFile(6, 5, 2, one, 0)));
  eq('UI-WEB-28 a different width is not equal', false, png.same(base, pngFile(7, 5, 2, rgbRows(7, 5, gradient), 0)));
  eq('UI-WEB-28 a different height is not equal', false, png.same(base, pngFile(6, 6, 2, rgbRows(6, 6, gradient), 0)));
  const rgbaRows = [];
  for (let y = 0; y < 5; y++) { const r = Buffer.alloc(6 * 4); for (let x = 0; x < 6; x++) r.set(gradient(x, y).concat([255]), x * 4); rgbaRows.push(r); }
  const rgba = pngFile(6, 5, 6, rgbaRows, 0);
  eq('UI-WEB-28 another colour type is not equal even for the same visible pixels', false, png.same(base, rgba));
  eq('UI-WEB-28 an image equals itself', true, png.same(rgba, rgba));
  const grey = pngFile(3, 2, 0, [Buffer.from([1, 2, 3]), Buffer.from([4, 5, 6])], 2);
  eq('UI-WEB-28 grey images compare by their samples (equal)', true, png.same(grey, pngFile(3, 2, 0, [Buffer.from([1, 2, 3]), Buffer.from([4, 5, 6])], 0)));
  eq('UI-WEB-28 grey images compare by their samples (apart)', false, png.same(grey, pngFile(3, 2, 0, [Buffer.from([1, 2, 3]), Buffer.from([4, 5, 7])], 0)));
  // Doubt is never equality: a damaged file or an interlaced one equals only the same bytes.
  const damaged = Buffer.from(base); damaged[damaged.length - 20] ^= 0xff;
  eq('UI-WEB-28 a damaged file is not equal to the original', false, png.same(base, damaged));
  eq('UI-WEB-28 a damaged file equals its own bytes', true, png.same(damaged, Buffer.from(damaged)));
  const interlaced = pngFile(6, 5, 2, rows, 0, { interlaced: true });
  eq('UI-WEB-28 an interlaced file equals only the same bytes (apart)', false, png.same(interlaced, base));
  eq('UI-WEB-28 an interlaced file equals only the same bytes (same)', true, png.same(interlaced, Buffer.from(interlaced)));
  eq('UI-WEB-28 text is not an image', false, png.same(Buffer.from('not a png'), base));
  // the difference image
  const d = png.decode(png.diff(base, pngFile(6, 5, 2, one, 0)));
  eq('UI-WEB-26 a difference image has the size of the images', '6x5', `${d.width}x${d.height}`);
  const px = (x, y) => Array.from(d.rows[y].subarray(x * 4, x * 4 + 4));
  eq('UI-WEB-26 the differing pixel is red in the difference image', '255,0,0,255', px(3, 2).join(','));
  check('UI-WEB-26 an equal pixel is not red in the difference image', px(0, 0).join(',') !== '255,0,0,255', px(0, 0));
  const bigger = png.decode(png.diff(base, pngFile(8, 7, 2, rgbRows(8, 7, gradient), 0)));
  eq('UI-WEB-26 the difference image of two sizes has the larger size', '8x7', `${bigger.width}x${bigger.height}`);
  eq('UI-WEB-26 no difference image for a file it cannot read', null, png.diff(Buffer.from('x'), base));
}

// ---- UI-WEB-31, UI-WEB-32, UI-WEB-36: select --------------------------------------------------------------------
function repoProject() {
  const root = fx.project({ layer: false });
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  return root;
}
function change(root, rel, text) {
  put(root, rel, text);
  fx.commitAll(root, `change ${rel}`);
}
{
  const root = repoProject();
  eq('UI-WEB-32 no change: the single skipped line', SKIPPED, out(shots(root, ['select', '--target', 'main'])));
  eq('UI-WEB-32 the skipped line exits 0', 0, shots(root, ['select', '--target', 'main']).status);
  change(root, 'README.md', 'changed\n');
  eq('UI-WEB-32 a change outside every UI root is no element: skipped', SKIPPED, out(shots(root, ['select', '--target', 'main'])));
  change(root, 'src/card/card.tsx', "// implements DS-CARD@1\nimport { Btn } from '../btn/btn';\nexport const Card = Btn + 1;\n");
  eq('UI-WEB-31 a changed component selects the elements it declares, one ID per line', 'DS-CARD', out(shots(root, ['select', '--target', 'main'])));
  change(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 2;\n');
  eq('UI-WEB-31 the closure over composition adds the elements of the composing component, in byte order', 'DS-BTN\nDS-CARD', out(shots(root, ['select', '--target', 'main'])));
  eq('UI-WEB-31 the output is IDs only: exit 0', 0, shots(root, ['select', '--target', 'main']).status);
}
{
  const root = repoProject();
  change(root, 'design/palette/DS-LONE.json', JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'design/palette/DS-LONE.json'), 'utf8')), { sizes: ['compact'] })));
  eq('UI-WEB-31 a changed spec file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'design/style/lone.css', '.lone { color: x }\n');
  eq('UI-WEB-31 a changed styles file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'design/samples/lone-default.html', '<div data-ds="DS-LONE" data-fake="9,9,9">x</div>\n');
  eq('UI-WEB-31 a changed sample file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'design/style/btn.css', '.btn { color: x }\n');
  eq('UI-WEB-31 a restyled element selects its components and itself', 'DS-BTN\nDS-CARD', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, '.claude/ui-web.json', '{"viewport":"800x600"}\n');
  eq('UI-WEB-39 a changed web config selects every element', 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const withBaselines = () => {
    const root = fx.project({ layer: false });
    put(root, 'design/screenshots/DS-LONE/default.png', 'old');
    put(root, 'design/screenshots/DS-GONE/default.png', 'orphan');
    fx.git(root, 'init', '-q', '-b', 'main');
    fx.commitAll(root, 'base');
    fx.git(root, 'checkout', '-q', '-b', 'feature');
    return root;
  };
  const edited = withBaselines();
  change(edited, 'design/screenshots/DS-LONE/default.png', 'new');
  eq('UI-WEB-39 an edited baseline selects its element though nothing else changed', 'DS-LONE', out(shots(edited, ['select', '--target', 'main'])));
  const added = withBaselines();
  change(added, 'design/screenshots/DS-BTN/hover.png', 'x');
  eq('UI-WEB-39 an added baseline selects its element', 'DS-BTN', out(shots(added, ['select', '--target', 'main'])));
  const deleted = withBaselines();
  fs.rmSync(path.join(deleted, 'design/screenshots/DS-LONE/default.png'));
  fx.commitAll(deleted, 'delete');
  eq('UI-WEB-39 a deleted baseline selects its element', 'DS-LONE', out(shots(deleted, ['select', '--target', 'main'])));
  const orphan = withBaselines();
  change(orphan, 'design/screenshots/DS-GONE/default.png', 'changed');
  eq('UI-WEB-39 a baseline of an element the palette does not have selects nothing (UI-WEB-25)', SKIPPED, out(shots(orphan, ['select', '--target', 'main'])));
  const other = withBaselines();
  change(other, 'design/screenshots/DS-LONE/notes.txt', 'x');
  eq('UI-WEB-39 only PNG files of the baseline layout count', SKIPPED, out(shots(other, ['select', '--target', 'main'])));
  const moved = withBaselines();
  put(moved, '.claude/ui-web.json', { baselines: 'shots' });
  fx.commitAll(moved, 'config');
  eq('UI-WEB-39 the baselines directory of the config decides which files count (the config change itself is a full run)', 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(moved, ['select', '--target', 'main'])));
}
for (const [label, rel, text] of [
  ['a token change', 'design/tokens/t.json', '{"a":{"$value":"2"}}'],
  ['a global base file', 'design/style/reset.css', '* { margin: x }\n'],
  ['a style file no element lists', 'design/style/unlisted.css', '.x { y: z }\n'],
  ['the affected config', '.claude/ui-affected.json', '{"tokens":["design/tokens"],"roots":["design/style"],"globalBase":["design/style/reset.css"],"ignore":["docs"]}'],
  ['a changed story file', 'src/btn/btn.stories.tsx', 'export default { changed: true };\n'],
]) {
  const root = repoProject();
  change(root, rel, text);
  eq(`UI-WEB-31 UI-WEB-37 ${label} is a full run: every element of the palette`, 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  eq('UI-WEB-31 --full selects every element of the palette', 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(root, ['select', '--full'])));
  const noGit = fx.project({ layer: false });
  eq('UI-WEB-31 --full needs no git history', 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(noGit, ['select', '--full'])));
  const emptyPalette = tmp('ui-web-empty');
  put(emptyPalette, '.claude/ui-affected.json', { tokens: ['design/tokens'], roots: ['design/style'] });
  eq('UI-WEB-32 an empty palette is an empty set: skipped', SKIPPED, out(shots(emptyPalette, ['select', '--full'])));
  const bad = shots(root, ['select', '--target', 'nope']);
  eq('UI-WEB-31 a target the git history cannot resolve fails (exit): the selection is ui-affected.cjs', 1, bad.status);
  check('UI-WEB-31 the message is that of ui-affected.cjs', bad.stderr.includes('cannot be resolved'), bad.stderr);
  eq('UI-WEB-31 select needs --target or --full', 2, shots(root, ['select']).status);
  eq('UI-WEB-31 select takes one of --target and --full', 2, shots(root, ['select', '--full', '--target', 'main']).status);
  eq('UI-WEB-31 an option-like target is a usage error', 2, shots(root, ['select', '--target', '--x']).status);
  eq('UI-WEB-31 an unknown command is a usage error', 2, shots(root, ['review']).status);
  eq('UI-WEB-31 a missing command is a usage error', 2, run(SCRIPT, ['--root', root]).status);
  eq('UI-WEB-31 an unknown option is a usage error', 2, shots(root, ['select', '--fast']).status);
  eq('UI-WEB-31 a missing root is a usage error', 2, run(SCRIPT, ['--root', path.join(root, 'nope'), 'select', '--full']).status);
  put(root, 'design/palette/DS-BAD.json', '{ nope');
  const malformed = shots(root, ['select', '--full']);
  eq('UI-WEB-31 a malformed spec stops the run (exit)', 1, malformed.status);
  check('UI-WEB-31 a malformed spec stops the run (line)', malformed.stderr.includes('MALFORMED design/palette/DS-BAD.json'), malformed.stderr);
}
// Reuse, not a second parser: the selection comes from ui-affected.cjs and the palette from ui-linkage.cjs.
{
  const src = fs.readFileSync(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'), 'utf8');
  check('UI-WEB-31 the script (the core shared from stack/ui) requires the linkage reader and the affected script', src.includes("require('./ui-linkage.cjs')") && src.includes("require('./ui-affected.cjs')") && src.includes("'ui-affected.cjs'"));
  eq('UI-WEB-31 the only JSON the script parses itself is the Storybook index and the verdict', 2, (src.match(/JSON\.parse\(/g) || []).length);
}
// UI-WEB-36: the affected config must cover the tokens and the style directories
{
  const cases = [
    ['no affected config', null, 'tokens'],
    ['tokens missing', { roots: ['design/style'] }, 'tokens'],
    ['tokens entry too deep', { tokens: ['design/tokens/colors'], roots: ['design/style'] }, 'tokens'],
    ['roots missing', { tokens: ['design/tokens'] }, 'roots'],
    ['roots entry elsewhere', { tokens: ['design/tokens'], roots: ['design/styles'] }, 'roots'],
    ['roots in globalBase only', { tokens: ['design/tokens'], globalBase: ['design/style'] }, 'roots'],
  ];
  for (const [label, conf, key] of cases) {
    const root = fx.project({ layer: false });
    fs.rmSync(path.join(root, '.claude/ui-affected.json'));
    if (conf !== null) put(root, '.claude/ui-affected.json', conf);
    for (const args of [['select', '--full'], ['select', '--target', 'main']]) {
      const r = shots(root, args);
      eq(`UI-WEB-36 ${label} exits 2 (${args[1]})`, 2, r.status);
      check(`UI-WEB-36 ${label} names the key (${args[1]})`, r.stderr.includes(`key "${key}"`) && r.stderr.trim().split('\n').length === 1, r.stderr);
    }
  }
  const parent = fx.project({ layer: false });
  put(parent, '.claude/ui-affected.json', { tokens: ['design'], roots: ['.'] });
  eq('UI-WEB-36 an entry on a parent directory covers it', 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(parent, ['select', '--full'])));
  const moved = fx.project({ layer: false });
  put(moved, '.claude/ui-web.json', { style: 'assets/css', tokens: 'assets/tokens' });
  eq('UI-WEB-36 the directories come from the web config', 2, shots(moved, ['select', '--full']).status);
  put(moved, '.claude/ui-affected.json', { tokens: ['assets/tokens'], roots: ['assets/css'] });
  eq('UI-WEB-36 covering the configured directories passes', 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(moved, ['select', '--full'])));
}

// ---- UI-WEB-15: a story file is no component -----------------------------------------------------------------------
{
  const root = fx.project({ layer: false });
  const map = JSON.parse(run(path.join(fx.repo, 'stack/ui/tooling/ui-linkage.cjs'), ['--root', root, 'map']).stdout);
  eq('UI-WEB-15 a <stem>.stories.<ext> file beside its component declares no element', 'src/btn/btn.tsx src/card/card.tsx', Object.keys(map.components).join(' '));
}

// ---- compare ---------------------------------------------------------------------------------------------------------
function compareProject(sb) {
  const root = fx.project({ layer: false });
  fx.storybook(root, sb);
  return root;
}
function allElements(root) {
  const file = path.join(root, 'elements.txt');
  fs.writeFileSync(file, 'DS-BTN\nDS-CARD\nDS-LONE\n');
  return file;
}
function compare(root, args, env) {
  return shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, 'result'), '--renderer', FAKE].concat(args || []), env);
}
function listing(dir) {
  const files = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else files.push(r); } };
  if (fs.existsSync(dir)) walk(dir, '');
  return files.sort().join(' ');
}
const pixel = (file) => Array.from(png.decode(fs.readFileSync(file)).rows[0].subarray(0, 3)).join(',');

{
  const root = compareProject();
  const first = compare(root, [], { UI_WEB_FAKE_LOG: path.join(root, 'fake.log') });
  eq('UI-WEB-30 no baseline: every state is a MISSING-BASELINE line, in byte order', 'MISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default', out(first));
  eq('UI-WEB-30 findings exit 1', 1, first.status);
  eq('UI-WEB-26 the proposed baselines are written to --out as <ID>/<state>.png, and the stories compared are not (no baseline to judge)', 'DS-BTN/default.png DS-BTN/hover.png DS-CARD/default.png DS-LONE/default.png stories/src/btn/btn.tsx/DS-BTN/default.png stories/src/btn/btn.tsx/DS-BTN/hover.png stories/src/card/card.tsx/DS-CARD/default.png', listing(path.join(root, 'result')));
  eq('UI-WEB-26 a proposed baseline is the rendering of its sample', '255,0,0', pixel(path.join(root, 'result/DS-BTN/default.png')));
  eq('UI-WEB-26 the baselines directory is untouched by the run', '', listing(path.join(root, 'design/screenshots')));
  check('UI-WEB-28 the renderer got the configured viewport', fs.readFileSync(path.join(root, 'fake.log'), 'utf8').startsWith('viewport 640x480\n'), fs.readFileSync(path.join(root, 'fake.log'), 'utf8'));
  check('UI-WEB-26 the renderer is closed', fs.readFileSync(path.join(root, 'fake.log'), 'utf8').trimEnd().endsWith('close'));

  fx.adopt(root, path.join(root, 'result'));
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  const clean = compare(root);
  eq('UI-WEB-30 a clean run prints one OK line with the number of images compared: 4 samples, 3 stories', 'ui-web-screenshots: OK (7 images)', out(clean));
  eq('UI-WEB-30 a clean run exits 0', 0, clean.status);
  eq('UI-WEB-29 each sample is compared with its baseline and each state story with the same baseline', true, listing(path.join(root, 'result')).includes('stories/src/card/card.tsx/DS-CARD/default.png'));
}
{
  // UI-WEB-29: only the elements that select printed
  const root = compareProject();
  fx.adopt(root, (() => { compare(root); return path.join(root, 'result'); })());
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  const only = shots(root, ['compare', '--elements', (() => { fs.writeFileSync(path.join(root, 'one.txt'), 'DS-CARD\n'); return path.join(root, 'one.txt'); })(), '--out', path.join(root, 'result'), '--renderer', FAKE]);
  eq('UI-WEB-29 compare takes the elements it is given: one element, a sample and its story', 'ui-web-screenshots: OK (2 images)', out(only));
  eq('UI-WEB-29 the elements not given are not rendered', 'DS-CARD/default.png stories/src/card/card.tsx/DS-CARD/default.png', listing(path.join(root, 'result')));
}
{
  // STALE-BASELINE: the sample no longer equals the baseline
  const root = compareProject();
  compare(root);
  fx.adopt(root, path.join(root, 'result'));
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  put(root, 'design/samples/btn-hover.html', '<div data-ds="DS-BTN" data-fake="201,0,0">hover</div>\n');
  const r = compare(root);
  eq('UI-WEB-30 a sample that differs from its baseline is STALE-BASELINE', 'STALE-BASELINE DS-BTN hover', out(r));
  eq('UI-WEB-26 the difference image of the sample is written', true, listing(path.join(root, 'result')).includes('diff/DS-BTN/hover.png'));
  eq('UI-WEB-26 the proposed baseline carries the new rendering', '201,0,0', pixel(path.join(root, 'result/DS-BTN/hover.png')));
  eq('UI-WEB-38 the committed baseline stays the old rendering until the Designer replaces it', '200,0,0', pixel(path.join(root, 'design/screenshots/DS-BTN/hover.png')));
  fx.adopt(root, path.join(root, 'result'));
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  eq('UI-WEB-38 the new baseline clears the sample, and the component that no longer equals it is a MISMATCH', 'MISMATCH src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { color: '201,0,0' } });
  eq('UI-WEB-38 UI-WEB-30 a MISMATCH is cleared by changing the component, and the run is clean', 'ui-web-screenshots: OK (7 images)', out(compare(root)));
}
{
  // MISMATCH: the story no longer equals the baseline; the baseline is never what changes
  const root = compareProject();
  compare(root);
  fx.adopt(root, path.join(root, 'result'));
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  fx.storybook(root, { 'card--default': { color: '0,250,0' } });
  const r = compare(root);
  eq('UI-WEB-30 a story that differs from the baseline is a MISMATCH naming the component', 'MISMATCH src/card/card.tsx DS-CARD default', out(r));
  eq('UI-WEB-26 the story image and its difference image are written', true, ['stories/src/card/card.tsx/DS-CARD/default.png', 'diff/src/card/card.tsx/DS-CARD/default.png'].every((f) => listing(path.join(root, 'result')).includes(f)));
  eq('UI-WEB-26 the story image is the rendering of the story', '0,250,0', pixel(path.join(root, 'result/stories/src/card/card.tsx/DS-CARD/default.png')));
}
{
  // MISSING-STORY and NO-ROOT
  const root = compareProject({ 'btn--hover': null });
  compare(root);
  fx.adopt(root, path.join(root, 'result'));
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  eq('UI-WEB-30 UI-WEB-18 a state without a story of the component is MISSING-STORY', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { importPath: './src/card/card.stories.tsx' } });
  eq('UI-WEB-18 a story of another component\'s file is not this component\'s story', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { ds: 'DS-OTHER' } });
  eq('UI-WEB-18 a story naming another element is no story of this one', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { state: 'focus' } });
  eq('UI-WEB-18 a story naming another state is no story of this state', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { ds: null, state: null } });
  eq('UI-WEB-18 a story without both parameters is not a state story and is never compared', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--other': { color: '9,9,9' } });
  fx.storybook(root, {});
  fx.storybook(root, { 'card--default': { color: null } });
  eq('UI-WEB-27 a story page without the tagged element is NO-ROOT naming the story file', 'NO-ROOT src/card/card.stories.tsx DS-CARD default', out(compare(root)));
  fx.storybook(root, {});
  put(root, 'design/samples/lone-default.html', '<div data-fake="1,1,1">no tag</div>\n');
  eq('UI-WEB-27 a sample page without the tagged element is NO-ROOT naming the sample file, and compares nothing', 'NO-ROOT design/samples/lone-default.html DS-LONE default', out(compare(root)));
  put(root, 'design/samples/lone-default.html', '<div data-ds="DS-LONER" data-fake="1,1,1">other element</div>\n');
  eq('UI-WEB-27 an ID that only starts with the element ID is another element', 'NO-ROOT design/samples/lone-default.html DS-LONE default', out(compare(root)));
}
{
  // a state without a baseline compares no story, and several findings sort together
  const root = compareProject({ 'card--default': { color: '5,5,5' }, 'btn--hover': null });
  const r = compare(root);
  eq('UI-WEB-29 UI-WEB-30 with no baseline no story is compared (no MISMATCH), a missing story is still reported, all sorted', 'MISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default\nMISSING-STORY src/btn/btn.tsx DS-BTN hover', out(r));
  const dup = compareProject();
  fx.storybook(dup, { 'btn--default-two': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0' } });
  compare(dup);
  fx.adopt(dup, path.join(dup, 'result'));
  fs.rmSync(path.join(dup, 'result'), { recursive: true });
  eq('UI-WEB-29 every story of the component for the state is compared', 'ui-web-screenshots: OK (8 images)', out(compare(dup)));
  fx.storybook(dup, { 'btn--default-two': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '254,0,0' } });
  eq('UI-WEB-30 one of two stories differing is one MISMATCH', 'MISMATCH src/btn/btn.tsx DS-BTN default', out(compare(dup)));
}
{
  // the baselines directory is never written, and --out cannot be inside it
  const root = compareProject();
  const baselines = path.join(root, 'design/screenshots');
  for (const target of [baselines, path.join(baselines, 'DS-BTN'), path.join(baselines, 'new')]) {
    const r = shots(root, ['compare', '--elements', allElements(root), '--out', target, '--renderer', FAKE]);
    eq(`UI-WEB-26 --out ${path.relative(root, target).replace(/\\/g, '/')} (inside the baselines) exits 2`, 2, r.status);
    check('UI-WEB-26 the message names the baselines directory', r.stderr.includes('baselines directory'), r.stderr);
    eq('UI-WEB-26 nothing was written there', false, fs.existsSync(target));
  }
  put(root, '.claude/ui-web.json', { baselines: 'shots/base', viewport: '640x480' });
  eq('UI-WEB-26 the baselines directory comes from the web config', 2, shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, 'shots/base'), '--renderer', FAKE]).status);
  eq('UI-WEB-26 an --out beside the baselines directory is allowed', 1, shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, 'shots/out'), '--renderer', FAKE]).status);
  const src = fs.readFileSync(SCRIPT, 'utf8');
  check('UI-WEB-26 the script has no option that writes a baseline', !/--(?:update|accept|write-baselines?|approve|baseline)\b/.test(src));
  eq('UI-WEB-30 compare without --elements is a usage error', 2, shots(root, ['compare', '--out', path.join(root, 'o')]).status);
  eq('UI-WEB-30 compare without --out is a usage error', 2, shots(root, ['compare', '--elements', allElements(root)]).status);
  fs.writeFileSync(path.join(root, 'bad.txt'), `${SKIPPED}\n`);
  const bad = shots(root, ['compare', '--elements', path.join(root, 'bad.txt'), '--out', path.join(root, 'o'), '--renderer', FAKE]);
  eq('UI-WEB-32 the skipped line is no element list: compare is a usage error', 2, bad.status);
  fs.writeFileSync(path.join(root, 'unknown.txt'), 'DS-NOPE\n');
  eq('UI-WEB-30 an ID the palette does not have is a usage error', 2, shots(root, ['compare', '--elements', path.join(root, 'unknown.txt'), '--out', path.join(root, 'o'), '--renderer', FAKE]).status);
  eq('UI-WEB-30 an unreadable elements file is a usage error', 2, shots(root, ['compare', '--elements', path.join(root, 'nope.txt'), '--out', path.join(root, 'o'), '--renderer', FAKE]).status);
  const noBook = fx.project({ layer: false });
  const nb = shots(noBook, ['compare', '--elements', allElements(noBook), '--out', path.join(noBook, 'o'), '--renderer', FAKE]);
  eq('UI-WEB-29 a component declares the element and there is no built Storybook: the run fails (exit)', 1, nb.status);
  check('UI-WEB-29 a component declares the element and there is no built Storybook: the message', nb.stderr.includes('index.json'), nb.stderr);
  const viaEnv = compareProject();
  const relArgs = ['--root', viaEnv, 'compare', '--elements', allElements(viaEnv), '--out', path.join(viaEnv, 'o'), '--renderer', './tests-renderer.cjs'];
  const rel = run(SCRIPT, relArgs, { cwd: viaEnv });
  check('UI-WEB-41 a relative --renderer is resolved from the current directory (a module that is not there fails)', rel.status !== 0 && /tests-renderer/.test(rel.stderr), rel.stderr);
  put(viaEnv, 'tests-renderer.cjs', `module.exports = require(${JSON.stringify(FAKE)});\n`);
  const relOk = run(SCRIPT, relArgs, { cwd: viaEnv });
  eq('UI-WEB-41 a relative --renderer is resolved from the current directory (exit)', 1, relOk.status);
  check('UI-WEB-41 the module of the current directory ran (findings, not an error)', relOk.stdout.includes('MISSING-BASELINE DS-BTN default'), relOk.stderr);
  check('UI-WEB-41 no environment variable selects a renderer: the script reads none', !/process\.env/.test(fs.readFileSync(SCRIPT, 'utf8')));
  const noBrowser = shots(viaEnv, ['compare', '--elements', allElements(viaEnv), '--out', path.join(viaEnv, 'o2')], { UI_WEB_SCREENSHOTS_RENDERER: FAKE });
  eq('UI-WEB-21 UI-WEB-41 without a renderer option the browser is needed (the old variable changes nothing): no Playwright installed means exit 1', 1, noBrowser.status);
  check('UI-WEB-21 the message names the install command', noBrowser.stderr.includes('npx playwright install chromium'), noBrowser.stderr);
}

finish('the PNG comparison is pixel-exact without tolerance, select picks the elements of the affected components and of the changed element files (and skips on an empty set), refuses a config that would screenshot too little, and compare finds MISSING-BASELINE / STALE-BASELINE / MISMATCH / MISSING-STORY / NO-ROOT in byte order, writes the proposed baselines, stories and differences to --out only, and never into the baselines directory');

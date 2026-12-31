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

// ---- UI-WEB-28: the bounded comparison (png.compare) -----------------------------------------------------------
{
  const W = 100;
  const solid = (spots, delta, width) => pngFile(width || W, W, 2, rgbRows(width || W, W, (x, y) => [10 + (y * (width || W) + x < spots ? delta : 0), 20, 30]), 0);
  const base = solid(0, 0);
  const DEFAULT = { channelTolerance: 8, pixelTolerance: 0.001 };
  const EXACT = { channelTolerance: 0, pixelTolerance: 0 };
  const verdict = (img, tol) => { const v = png.compare(base, img, tol); return `${v.equal} ${v.maxDelta} ${v.pixels}`; };
  eq('UI-WEB-28 one pixel 8 levels apart is equal by default', 'true 8 1', verdict(solid(1, 8), DEFAULT));
  eq('UI-WEB-28 one pixel 9 levels apart is not equal by default', 'false 9 1', verdict(solid(1, 9), DEFAULT));
  eq('UI-WEB-28 10 of 10000 pixels (0.1% exactly) one level apart are equal by default', 'true 1 10', verdict(solid(10, 1), DEFAULT));
  eq('UI-WEB-28 11 of 10000 pixels (over 0.1%) one level apart are not equal by default', 'false 1 11', verdict(solid(11, 1), DEFAULT));
  eq('UI-WEB-28 both tolerances 0: one pixel one level apart is not equal', 'false 1 1', verdict(solid(1, 1), EXACT));
  eq('UI-WEB-28 both tolerances 0: the same pixels are equal', 'true 0 0', verdict(solid(0, 0), EXACT));
  eq('UI-WEB-28 channelTolerance 0 alone makes one level a difference', 'false 1 1', verdict(solid(1, 1), { channelTolerance: 0, pixelTolerance: 0.001 }));
  eq('UI-WEB-28 pixelTolerance 0 alone makes one differing pixel a difference', 'false 1 1', verdict(solid(1, 1), { channelTolerance: 8, pixelTolerance: 0 }));
  eq('UI-WEB-28 the tolerances are the given ones: 255 levels and the whole image', 'true 200 10000', verdict(solid(10000, 200), { channelTolerance: 255, pixelTolerance: 1 }));
  for (const tol of [DEFAULT, EXACT, { channelTolerance: 255, pixelTolerance: 1 }]) {
    const label = `${tol.channelTolerance}/${tol.pixelTolerance}`;
    eq(`UI-WEB-28 a different size is a difference under tolerance ${label}`, 'false null null', verdict(solid(0, 0, W + 1), tol));
    eq(`UI-WEB-28 text is a difference under tolerance ${label}`, 'false null null', (() => { const v = png.compare(base, Buffer.from('not a png'), tol); return `${v.equal} ${v.maxDelta} ${v.pixels}`; })());
  }
  eq('UI-WEB-28 two undecodable files are equal only as the same bytes', 'true false', `${png.compare(Buffer.from('x'), Buffer.from('x'), DEFAULT).equal} ${png.compare(Buffer.from('x'), Buffer.from('y'), DEFAULT).equal}`);
  for (const bad of [{ channelTolerance: 256, pixelTolerance: 0 }, { channelTolerance: 1.5, pixelTolerance: 0 }, { channelTolerance: 0, pixelTolerance: 2 }, { channelTolerance: 0, pixelTolerance: '0.1' }, undefined]) {
    let thrown = null;
    try { png.compare(base, base, bad); } catch (e) { thrown = e; }
    check(`UI-WEB-28 an out-of-range or missing tolerance is a RangeError: ${JSON.stringify(bad)}`, thrown instanceof RangeError, thrown);
  }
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
  change(root, 'src/ui/base/controls/lone/design/lone.json', JSON.stringify(Object.assign(JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/lone/design/lone.json'), 'utf8')), { sizes: ['compact'] })));
  eq('UI-WEB-31 a changed spec file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'src/ui/base/controls/lone/design/lone.css', '.lone { color: x }\n');
  eq('UI-WEB-31 a changed styles file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'src/ui/base/controls/lone/design/samples/default.html', '<div data-ds="DS-LONE" data-fake="9,9,9">x</div>\n');
  eq('UI-WEB-31 a changed sample file selects its element though no component declares it', 'DS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  // UI-WEB-100: a derived element is selected by a change to any of its resolved styles, but by a change to its own
  // samples only; the base's sample is never a file of the derived element.
  const root = fx.project({ layer: false });
  const btn = JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8'));
  put(root, 'src/ui/base/controls/derived/design/derived.css', '.derived { color: x }\n');
  put(root, 'src/ui/base/controls/derived/design/samples/default.html', '<div data-ds="DS-DERIVED" data-fake="7,7,7">d</div>\n');
  put(root, 'src/ui/base/controls/derived/design/derived.json', JSON.stringify({
    level: 'base', id: 'DS-DERIVED', version: 1, extends: `DS-BTN@${btn.version}`, sizes: [], variants: [],
    states: [{ name: 'default', sample: 'src/ui/base/controls/derived/design/samples/default.html' }], events: [], textSlots: [], styles: ['src/ui/base/controls/derived/design/derived.css'],
  }));
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  change(root, 'src/ui/base/controls/btn/design/btn.css', '.derived { color: x }\n');
  eq('UI-WEB-100 UI-RN-21 a changed style of the base selects the derived element too', 'DS-BTN\nDS-CARD\nDS-DERIVED', out(shots(root, ['select', '--target', 'main'])));
  const sampleRoot = fx.project({ layer: false });
  put(sampleRoot, 'src/ui/base/controls/derived/design/derived.css', '.derived { color: x }\n');
  put(sampleRoot, 'src/ui/base/controls/derived/design/samples/default.html', '<div data-ds="DS-DERIVED" data-fake="7,7,7">d</div>\n');
  put(sampleRoot, 'src/ui/base/controls/derived/design/derived.json', fs.readFileSync(path.join(root, 'src/ui/base/controls/derived/design/derived.json'), 'utf8'));
  fx.git(sampleRoot, 'init', '-q', '-b', 'main');
  fx.commitAll(sampleRoot, 'base');
  fx.git(sampleRoot, 'checkout', '-q', '-b', 'feature');
  change(sampleRoot, 'src/ui/base/controls/btn/design/samples/hover.html', '<div data-ds="DS-BTN" data-fake="9,9,9">x</div>\n');
  // UI-AFF-14: a changed file in the design subfolder of the base also seeds the base's components, so DS-CARD, which
  // composes them, is selected; the derived element is still not selected by it (UI-PAL-12).
  eq('UI-WEB-100 UI-RN-21 a changed sample of the base does not select the derived element', 'DS-BTN\nDS-CARD', out(shots(sampleRoot, ['select', '--target', 'main'])));
  change(sampleRoot, 'src/ui/base/controls/derived/design/samples/default.html', '<div data-ds="DS-DERIVED" data-fake="7,7,7">d</div>\n'.replace('7,7,7', '8,8,8'));
  eq('UI-WEB-100 UI-RN-21 a changed own sample selects the derived element', 'DS-BTN\nDS-CARD\nDS-DERIVED', out(shots(sampleRoot, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, 'src/ui/base/controls/btn/design/btn.css', '.btn { color: x }\n');
  eq('UI-WEB-31 a restyled element selects its components and itself', 'DS-BTN\nDS-CARD', out(shots(root, ['select', '--target', 'main'])));
}
{
  const root = repoProject();
  change(root, '.claude/ui-web.json', '{"viewport":"800x600"}\n');
  eq('UI-WEB-39 a changed web config selects every element', 'DS-BTN\nDS-CARD\nDS-LONE', out(shots(root, ['select', '--target', 'main'])));
}
{
  // UI-SCB-3: a file added, edited or deleted in the design subfolder of an element selects it, whatever the platform
  const LONE = 'src/ui/base/controls/lone/design';
  const withBaselines = () => {
    const root = fx.project({ layer: false });
    put(root, `${LONE}/baselines/default.png`, 'old');
    fx.git(root, 'init', '-q', '-b', 'main');
    fx.commitAll(root, 'base');
    fx.git(root, 'checkout', '-q', '-b', 'feature');
    return root;
  };
  const edited = withBaselines();
  change(edited, `${LONE}/baselines/default.png`, 'new');
  eq('UI-SCB-3 UI-WEB-39 an edited baseline selects its element though nothing else changed', 'DS-LONE', out(shots(edited, ['select', '--target', 'main'])));
  const added = withBaselines();
  change(added, `${LONE}/baselines/hover.png`, 'x');
  eq('UI-SCB-3 UI-WEB-39 an added baseline selects its element', 'DS-LONE', out(shots(added, ['select', '--target', 'main'])));
  const deleted = withBaselines();
  fs.rmSync(path.join(deleted, `${LONE}/baselines/default.png`));
  fx.commitAll(deleted, 'delete');
  eq('UI-SCB-3 UI-WEB-39 a deleted baseline selects its element', 'DS-LONE', out(shots(deleted, ['select', '--target', 'main'])));
  const other = withBaselines();
  change(other, `${LONE}/notes.txt`, 'x');
  eq('UI-SCB-3 a file of any kind in the design subfolder selects the element', 'DS-LONE', out(shots(other, ['select', '--target', 'main'])));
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
  change(root, 'src/btn/btn.stories.tsx', "import './btn';\nexport default { changed: true };\n");
  eq('UI-WEB-31 UI-WEB-37 UI-AFF-28 a changed story file that imports a component selects that component, and its composer, not every element (a story reaching none stays a full run)', 'DS-BTN\nDS-CARD', out(shots(root, ['select', '--target', 'main'])));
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
  put(root, 'src/ui/base/controls/bad/design/bad.json', '{ nope');
  const malformed = shots(root, ['select', '--full']);
  eq('UI-WEB-31 a malformed spec stops the run (exit)', 1, malformed.status);
  check('UI-WEB-31 a malformed spec stops the run (line)', malformed.stderr.includes('MALFORMED src/ui/base/controls/bad/design/bad.json'), malformed.stderr);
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
  eq('UI-WEB-26 UI-SCB-2 no design/baselines folder of an entity is written by the run', '', listing(path.join(root, 'src')).split(' ').filter((f) => f.includes('/design/baselines/')).join(' '));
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
  put(root, 'src/ui/base/controls/btn/design/samples/hover.html', '<div data-ds="DS-BTN" data-fake="201,0,0">hover</div>\n');
  const r = compare(root);
  eq('UI-WEB-30 UI-WEB-271 a sample that differs from its baseline is STALE-BASELINE, with the largest channel difference and the count of differing pixels', 'STALE-BASELINE DS-BTN hover max-delta=1 pixels=16', out(r));
  eq('UI-WEB-26 the difference image of the sample is written', true, listing(path.join(root, 'result')).includes('diff/DS-BTN/hover.png'));
  eq('UI-WEB-26 the proposed baseline carries the new rendering', '201,0,0', pixel(path.join(root, 'result/DS-BTN/hover.png')));
  eq('UI-WEB-38 the committed baseline stays the old rendering until the Designer replaces it', '200,0,0', pixel(path.join(root, 'src/ui/base/controls/btn/design/baselines/hover.png')));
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
  eq('UI-WEB-18 UI-WEB-125 a story naming another element is no story of this one, and that element is no element of the project', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover\nUNDECLARED-STATE src/btn/btn.stories.tsx DS-OTHER hover', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { state: 'focus' } });
  eq('UI-WEB-18 UI-WEB-125 a story naming another state is no story of this state, and that state is no state of the element', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover\nUNDECLARED-STATE src/btn/btn.stories.tsx DS-BTN focus', out(compare(root)));
  fx.storybook(root, { 'btn--hover': { ds: null, state: null } });
  eq('UI-WEB-18 a story without both parameters is not a state story and is never compared', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(compare(root)));
  fx.storybook(root, { 'btn--other': { color: '9,9,9' } });
  fx.storybook(root, {});
  fx.storybook(root, { 'card--default': { color: null } });
  eq('UI-WEB-27 a story page without the tagged element is NO-ROOT naming the story file', 'NO-ROOT src/card/card.stories.tsx DS-CARD default', out(compare(root)));
  fx.storybook(root, {});
  put(root, 'src/ui/base/controls/lone/design/samples/default.html', '<div data-fake="1,1,1">no tag</div>\n');
  eq('UI-WEB-27 a sample page without the tagged element is NO-ROOT naming the sample file, and compares nothing', 'NO-ROOT src/ui/base/controls/lone/design/samples/default.html DS-LONE default', out(compare(root)));
  put(root, 'src/ui/base/controls/lone/design/samples/default.html', '<div data-ds="DS-LONER" data-fake="1,1,1">other element</div>\n');
  eq('UI-WEB-27 an ID that only starts with the element ID is another element', 'NO-ROOT src/ui/base/controls/lone/design/samples/default.html DS-LONE default', out(compare(root)));
}
{
  // UI-PAL-12: a derived element is enumerated through its resolved states, each rendered from its OWN sample; an
  // inherited state it gives no sample for is a MISSING-SAMPLE finding, never skipped and never rendered from the base.
  const root = compareProject();
  const btn = JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8'));
  put(root, 'src/ui/base/controls/derived/design/samples/default.html', '<div data-ds="DS-DERIVED" data-fake="7,7,7">d</div>\n');
  put(root, 'src/ui/base/controls/derived/design/derived.json', JSON.stringify({
    level: 'base', id: 'DS-DERIVED', version: 1, extends: `DS-BTN@${btn.version}`, sizes: [], variants: [],
    states: [{ name: 'default', sample: 'src/ui/base/controls/derived/design/samples/default.html' }], events: [], textSlots: [], styles: btn.styles,
  }));
  const elements = path.join(root, 'derived.txt');
  fs.writeFileSync(elements, 'DS-DERIVED\n');
  const r = shots(root, ['compare', '--elements', elements, '--out', path.join(root, 'result'), '--renderer', FAKE]);
  eq('UI-WEB-99 UI-PAL-12 UI-WEB-29 a derived element: its own state is rendered from its own sample, the inherited state it does not redefine is MISSING-SAMPLE', 'MISSING-BASELINE DS-DERIVED default\nMISSING-SAMPLE DS-DERIVED hover', out(r));
  eq('UI-WEB-99 UI-PAL-12 the sample of the base is never rendered for the derived element', 'DS-DERIVED/default.png', listing(path.join(root, 'result')));
}
{
  // UI-PAL-22, UI-WEB-440, UI-WEB-99: a state that a derived element drops is no resolved state, so `compare` enumerates nothing for it;
  // a story that names it is UNDECLARED-STATE; an element that extends the dropping one has none of it either.
  const root = compareProject();
  const btn = JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8'));
  const sample = (dir, name, color) => { put(root, `${dir}/design/samples/${name}.html`, `<div data-ds="${dir.split('/').pop().toUpperCase()}" data-fake="${color}">d</div>\n`); return `${dir}/design/samples/${name}.html`; };
  const dd = 'src/ui/base/controls/ds-dropper';
  const dropper = (over) => put(root, `${dd}/design/ds-dropper.json`, JSON.stringify({
    level: 'base', id: 'DS-DROPPER', version: 1, extends: `DS-BTN@${btn.version}`, sizes: [], variants: [],
    states: [{ name: 'default', sample: sample(dd, 'default', '7,7,7') }], events: [], textSlots: [], styles: btn.styles, ...over,
  }));
  const kid = 'src/ui/base/controls/ds-kid';
  put(root, `${kid}/design/ds-kid.json`, JSON.stringify({
    level: 'base', id: 'DS-KID', version: 1, extends: 'DS-DROPPER@1', sizes: [], variants: [],
    states: [{ name: 'default', sample: sample(kid, 'default', '8,8,8') }], events: [], textSlots: [], styles: btn.styles,
  }));
  const only = (ids) => { const f = path.join(root, 'drop-elements.txt'); fs.writeFileSync(f, `${ids.join('\n')}\n`); return f; };
  const run1 = (ids) => shots(root, ['compare', '--elements', only(ids), '--out', path.join(root, 'result'), '--renderer', FAKE]);
  dropper({});
  eq('UI-WEB-99 a derived element that drops nothing: the inherited state with no sample of its own is MISSING-SAMPLE (the case that dropStates clears)', 'MISSING-BASELINE DS-DROPPER default\nMISSING-SAMPLE DS-DROPPER hover', out(run1(['DS-DROPPER'])));
  dropper({ dropStates: ['hover'] });
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  const dropped = run1(['DS-DROPPER']);
  eq('UI-WEB-440 UI-WEB-99 the dropped state gives no MISSING-SAMPLE, no sample is rendered and no baseline is asked for it', 'MISSING-BASELINE DS-DROPPER default', out(dropped));
  eq('UI-WEB-440 the run renders the sample of the state that is left and nothing of the dropped one', 'DS-DROPPER/default.png', listing(path.join(root, 'result')));
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  eq('UI-WEB-440 UI-PAL-27 an element that extends the dropping one has the dropped state no more', 'MISSING-BASELINE DS-KID default', out(run1(['DS-KID'])));
  // a story that names the dropped state is a story of an undeclared state
  fx.storybook(root, { 'btn--hover': { ds: 'DS-DROPPER' } });
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  const story = run1(['DS-BTN', 'DS-DROPPER']);
  check('UI-WEB-440 UI-WEB-125 a story naming the dropped state is UNDECLARED-STATE naming the element and the state', out(story).split('\n').includes('UNDECLARED-STATE src/btn/btn.stories.tsx DS-DROPPER hover'), out(story));
  eq('UI-WEB-440 UI-WEB-125 and no MISSING-SAMPLE, MISSING-BASELINE or MISSING-STORY names the dropped state', '', out(story).split('\n').filter((l) => /^MISSING-(SAMPLE|BASELINE|STORY) .*DS-DROPPER hover$/.test(l)).join('\n'));
  // the state declared again by a further element is an ordinary own state, enumerated as any other
  put(root, `${kid}/design/ds-kid.json`, JSON.stringify({
    level: 'base', id: 'DS-KID', version: 1, extends: 'DS-DROPPER@1', sizes: [], variants: [],
    states: [{ name: 'default', sample: sample(kid, 'default', '8,8,8') }, { name: 'hover', sample: sample(kid, 'hover', '9,9,9') }], events: [], textSlots: [], styles: btn.styles,
  }));
  fx.storybook(root, {});
  fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
  const again = run1(['DS-KID']);
  eq('UI-WEB-440 UI-PAL-27 a state declared again is enumerated with the sample of its own', 'MISSING-BASELINE DS-KID default\nMISSING-BASELINE DS-KID hover', out(again));
  eq('UI-WEB-440 UI-PAL-27 and rendered from that sample', 'DS-KID/default.png DS-KID/hover.png', listing(path.join(root, 'result')));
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
  // the baselines folder of an entity is never written, and --out cannot be inside it (UI-SCB-2)
  const root = compareProject();
  const baselines = path.join(root, 'src/ui/base/controls/btn/design/baselines');
  for (const target of [baselines, path.join(baselines, 'default.png'), path.join(baselines, 'new')]) {
    const r = shots(root, ['compare', '--elements', allElements(root), '--out', target, '--renderer', FAKE]);
    eq(`UI-WEB-26 UI-SCB-2 --out ${path.relative(root, target).replace(/\\/g, '/')} (inside the baselines) exits 2`, 2, r.status);
    check('UI-WEB-26 UI-SCB-2 the message names the baselines folder', r.stderr.includes('baselines folder'), r.stderr);
    eq('UI-WEB-26 nothing was written there', false, fs.existsSync(target));
  }
  eq('UI-WEB-26 an --out beside the baselines folder is allowed', 1, shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, 'shots/out'), '--renderer', FAKE]).status);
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

{
  // UI-WEB-28, UI-WEB-30, UI-WEB-3: the bounded tolerance through the script, on an image where one pixel is far under 0.1%
  const SPOT = path.join(__dirname, 'spot-renderer.cjs');
  const sample = (root, attrs) => put(root, 'src/ui/base/controls/lone/design/samples/default.html', `<div data-ds="DS-LONE@1" ${attrs}>x</div>\n`);
  const lone = (root, config) => {
    if (config !== undefined) put(root, '.claude/ui-web.json', Object.assign({ viewport: '640x480' }, config));
    fs.writeFileSync(path.join(root, 'lone.txt'), 'DS-LONE\n');
    return shots(root, ['compare', '--elements', path.join(root, 'lone.txt'), '--out', path.join(root, 'result'), '--renderer', SPOT]);
  };
  // A project whose only baseline is the unmodified sample.
  const adopted = (config) => {
    const root = compareProject();
    sample(root, 'data-fake="10,20,30"');
    lone(root, config);
    fx.adopt(root, path.join(root, 'result'));
    fs.rmSync(path.join(root, 'result'), { recursive: true });
    return root;
  };
  const stale = (attrs, config) => { const root = adopted(config); sample(root, attrs); const r = lone(root, config); return `${r.status} ${out(r)}`; };

  eq('UI-WEB-28 with no tolerance key, one pixel 8 levels off passes', '0 ui-web-screenshots: OK (1 images)', stale('data-spots="1:8"'));
  eq('UI-WEB-28 UI-WEB-30 UI-WEB-271 with no tolerance key, one pixel 9 levels off is a STALE-BASELINE with the delta and the count', '1 STALE-BASELINE DS-LONE default max-delta=9 pixels=1', stale('data-spots="1:9"'));
  eq('UI-WEB-28 UI-WEB-30 UI-WEB-271 with no tolerance key, 11 of 10000 pixels one level off is a STALE-BASELINE', '1 STALE-BASELINE DS-LONE default max-delta=1 pixels=11', stale('data-spots="11:1"'));
  eq('UI-WEB-28 with no tolerance key, 10 of 10000 pixels one level off passes', '0 ui-web-screenshots: OK (1 images)', stale('data-spots="10:1"'));
  eq('UI-WEB-3 UI-WEB-28 UI-WEB-271 both keys 0 compare exactly: one pixel one level off is a STALE-BASELINE', '1 STALE-BASELINE DS-LONE default max-delta=1 pixels=1', stale('data-spots="1:1"', { channelTolerance: 0, pixelTolerance: 0 }));
  eq('UI-WEB-3 a channelTolerance of 20 lets a pixel 20 levels off pass', '0 ui-web-screenshots: OK (1 images)', stale('data-spots="1:20"', { channelTolerance: 20 }));
  eq('UI-WEB-3 a pixelTolerance of 0.01 lets 100 of 10000 pixels one level off pass', '0 ui-web-screenshots: OK (1 images)', stale('data-spots="100:1"', { pixelTolerance: 0.01 }));
  eq('UI-WEB-3 UI-WEB-271 the keys are read together: pixelTolerance 0 with the default channels still fails on one pixel', '1 STALE-BASELINE DS-LONE default max-delta=1 pixels=1', stale('data-spots="1:1"', { pixelTolerance: 0 }));
  for (const [config, why] of [[{ channelTolerance: 255, pixelTolerance: 1 }, '255 and 1'], [{}, 'the defaults'], [{ channelTolerance: 0, pixelTolerance: 0 }, '0 and 0']]) {
    eq(`UI-WEB-28 UI-WEB-30 a size mismatch is a STALE-BASELINE without delta or count under ${why}`, '1 STALE-BASELINE DS-LONE default', stale('data-size="101x100"', config));
  }
  // The keys are validated on every command, and the message names the key.
  for (const [config, key] of [[{ channelTolerance: 256 }, 'channelTolerance'], [{ channelTolerance: -1 }, 'channelTolerance'], [{ channelTolerance: 1.5 }, 'channelTolerance'], [{ channelTolerance: '8' }, 'channelTolerance'], [{ channelTolerance: null }, 'channelTolerance'],
    [{ pixelTolerance: 1.5 }, 'pixelTolerance'], [{ pixelTolerance: -0.1 }, 'pixelTolerance'], [{ pixelTolerance: '0.1' }, 'pixelTolerance'], [{ pixelTolerance: true }, 'pixelTolerance']]) {
    const root = compareProject();
    put(root, '.claude/ui-web.json', Object.assign({ viewport: '640x480' }, config));
    const label = JSON.stringify(config);
    const c = shots(root, ['compare', '--elements', allElements(root), '--out', path.join(root, 'o'), '--renderer', FAKE]);
    eq(`UI-WEB-3 ${label} is a usage error for compare (exit)`, 2, c.status);
    check(`UI-WEB-3 ${label}: the one message names the key`, c.stderr.trim().split('\n').length === 1 && c.stderr.includes(`key "${key}"`), c.stderr);
    eq(`UI-WEB-3 ${label} is a usage error for select (exit)`, 2, shots(root, ['select', '--full']).status);
  }
  const lim = compareProject();
  put(lim, '.claude/ui-web.json', { viewport: '640x480', channelTolerance: 255, pixelTolerance: 1 });
  check('UI-WEB-3 the limits 255 and 1 are valid', shots(lim, ['select', '--full']).status === 0);
}

{
  // UI-WEB-28, UI-WEB-30: the story image is compared under the same tolerance (MISMATCH has no delta suffix)
  const SPOT = path.join(__dirname, 'spot-renderer.cjs');
  const look = (root, storyHover) => {
    for (const s of ['default', 'hover']) put(root, `src/ui/base/controls/btn/design/samples/${s}.html`, `<div data-ds="DS-BTN@1" data-fake="10,20,30">${s}</div>\n`);
    put(root, 'storybook-static/btn--default.story.json', { ds: 'DS-BTN', state: 'default', color: '10,20,30' });
    put(root, 'storybook-static/btn--other.story.json', { ds: null, state: null, color: '10,20,30' });
    put(root, 'storybook-static/btn--hover.story.json', Object.assign({ ds: 'DS-BTN', state: 'hover', color: '10,20,30' }, storyHover));
  };
  const run2 = (root) => {
    fs.writeFileSync(path.join(root, 'btn.txt'), 'DS-BTN\n');
    const r = shots(root, ['compare', '--elements', path.join(root, 'btn.txt'), '--out', path.join(root, 'result'), '--renderer', SPOT]);
    return `${r.status} ${out(r)}`;
  };
  const storyVerdict = (storyHover, config) => {
    const root = compareProject();
    if (config !== undefined) put(root, '.claude/ui-web.json', Object.assign({ viewport: '640x480' }, config));
    look(root, {});
    run2(root);
    fx.adopt(root, path.join(root, 'result'));
    fs.rmSync(path.join(root, 'result'), { recursive: true });
    look(root, storyHover);
    return run2(root);
  };
  eq('UI-WEB-28 a story one pixel 8 levels off the baseline equals it by default', '0 ui-web-screenshots: OK (4 images)', storyVerdict({ spots: '1:8' }));
  eq('UI-WEB-28 UI-WEB-30 a story one pixel 9 levels off is a MISMATCH without delta or count', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ spots: '1:9' }));
  eq('UI-WEB-28 UI-WEB-30 a story with 11 of 10000 pixels one level off is a MISMATCH', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ spots: '11:1' }));
  eq('UI-WEB-28 UI-WEB-3 a story one pixel one level off is a MISMATCH with both keys 0', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ spots: '1:1' }, { channelTolerance: 0, pixelTolerance: 0 }));
  eq('UI-WEB-28 a story of another size is a MISMATCH even at the widest tolerance', '1 MISMATCH src/btn/btn.tsx DS-BTN hover', storyVerdict({ size: '101x100' }, { channelTolerance: 255, pixelTolerance: 1 }));
}

{
  // UI-WEB-53 DEBT-MISMATCH: a component declaring an older version of the element (DS-BTN@2, current 4) whose story differs from the
  // baseline is a non-failing DEBT-MISMATCH on a merge request run and an ordinary MISMATCH with --release
  const root = compareProject();
  compare(root);
  fx.adopt(root, path.join(root, 'result'));
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign({}, JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), { version: 4 }));
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@2\nexport const Btn = 1;\n');
  fx.storybook(root, { 'btn--default': { color: '9,9,9' } });
  const mr = compare(root);
  eq('UI-WEB-53 a MISMATCH of a component declaring an older version is a DEBT-MISMATCH line and the OK line, exit 0', 'DEBT-MISMATCH src/btn/btn.tsx DS-BTN@2 default, current version is 4\nui-web-screenshots: OK (7 images)', out(mr));
  eq('UI-WEB-53 the DEBT-MISMATCH run exits 0', 0, mr.status);
  const rel = compare(root, ['--release']);
  eq('UI-WEB-53 UI-WEB-34 with --release the same mismatch is a failing MISMATCH', 'MISMATCH src/btn/btn.tsx DS-BTN default', out(rel));
  eq('UI-WEB-53 UI-WEB-34 with --release the run exits 1', 1, rel.status);
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@4\nexport const Btn = 1;\n');
  for (const args of [[], ['--release']]) {
    const cur = compare(root, args);
    eq(`UI-WEB-53 a component declaring the current version has no tolerance (${args.join('') || 'merge request run'})`, 'MISMATCH src/btn/btn.tsx DS-BTN default', out(cur));
    eq(`UI-WEB-53 the current-version mismatch exits 1 (${args.join('') || 'merge request run'})`, 1, cur.status);
  }
  eq('UI-WEB-53 --release belongs to compare: select refuses it', 2, shots(root, ['select', '--full', '--release']).status);
}

{
  // UI-WEB-61 DEBT-MISSING-STORY: a component declaring an older version of the element (DS-BTN@1, current 2) with no story for a state
  // is a non-failing DEBT-MISSING-STORY on a merge request run and an ordinary MISSING-STORY with --release
  const root = compareProject({ 'btn--hover': null });
  compare(root);
  fx.adopt(root, path.join(root, 'result'));
  fs.rmSync(path.join(root, 'result'), { recursive: true });
  put(root, 'src/ui/base/controls/btn/design/btn.json', Object.assign({}, JSON.parse(fs.readFileSync(path.join(root, 'src/ui/base/controls/btn/design/btn.json'), 'utf8')), { version: 2 }));
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  const mr = compare(root);
  const mrLines = out(mr).split('\n');
  eq('UI-WEB-61 UI-WEB-62 a missing story of a component declaring an older version is exactly one DEBT-MISSING-STORY line', 'DEBT-MISSING-STORY src/btn/btn.tsx DS-BTN@1 hover, current version is 2', mrLines.filter((l) => l.startsWith('DEBT-MISSING-STORY')).join('\n'));
  eq('UI-WEB-61 the debt line is followed by the OK line and the run exits 0', true, mrLines.length === 2 && /^ui-web-screenshots: OK \(\d+ images\)$/.test(mrLines[1]) && mr.status === 0);
  const rel = compare(root, ['--release']);
  eq('UI-WEB-61 UI-WEB-34 with --release the same finding is a failing MISSING-STORY', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(rel));
  eq('UI-WEB-61 UI-WEB-34 with --release the run exits 1', 1, rel.status);
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@2\nexport const Btn = 1;\n');
  for (const args of [[], ['--release']]) {
    const cur = compare(root, args);
    eq(`UI-WEB-63 a missing story of a component at the current version is a failing MISSING-STORY (${args.join('') || 'merge request run'})`, 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', out(cur));
    eq(`UI-WEB-63 the current-version missing story exits 1 (${args.join('') || 'merge request run'})`, 1, cur.status);
  }
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@3\nexport const Btn = 1;\n');
  eq('UI-WEB-63 a declaration DEBT does not cover (NEWER) keeps the missing story failing', 1, compare(root).status);
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  fx.storybook(root, { 'btn--hover': null, 'card--default': { color: null } });
  const noRoot = compare(root);
  eq('UI-WEB-63 NO-ROOT stays failing next to a debt line', true, out(noRoot).includes('NO-ROOT src/card/card.stories.tsx DS-CARD default') && noRoot.status === 1);
}

// ---- UI-WEB-125, UI-WEB-126: UNDECLARED-STATE -----------------------------------------------------------------------
{
  const props = (extra) => Object.assign({ importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', color: '255,0,0' }, extra);
  const SCREEN = 'src/features/profile/screens/home';
  const LAYOUT = 'src/app/layouts/main';
  // A project with a screen and a layout declared, so the screen and layout stories have an entity to name.
  const project = (sb) => {
    const root = compareProject(sb);
    put(root, `${SCREEN}/design/samples/default.html`, '<p></p>');
    put(root, `${SCREEN}/design/samples/empty.html`, '<p></p>');
    put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }, { name: 'empty', sample: `${SCREEN}/design/samples/empty.html` }] });
    put(root, `${LAYOUT}/design/samples/default.html`, '<p></p>');
    put(root, `${LAYOUT}/design/main.json`, { level: 'layout', slots: [{ name: 'content', blocks: [] }], states: [{ name: 'default', sample: `${LAYOUT}/design/samples/default.html` }] });
    return root;
  };
  // Baselines adopted from a run, so a run with no finding of its own is clean.
  const settle = (root) => { compare(root); fx.adopt(root, path.join(root, 'result')); fs.rmSync(path.join(root, 'result'), { recursive: true }); };
  const cardOnly = (root, args) => {
    const file = path.join(root, 'card-only.txt');
    fs.writeFileSync(file, 'DS-CARD\n');
    fs.rmSync(path.join(root, 'fake.log'), { force: true });
    fs.rmSync(path.join(root, 'result'), { recursive: true, force: true });
    return shots(root, ['compare', '--elements', file, '--out', path.join(root, 'result'), '--renderer', FAKE].concat(args || []), { UI_WEB_FAKE_LOG: path.join(root, 'fake.log') });
  };
  const log = (root) => (fs.existsSync(path.join(root, 'fake.log')) ? fs.readFileSync(path.join(root, 'fake.log'), 'utf8') : '');
  const CLEAN = /^ui-web-screenshots: OK \(\d+ images\)$/;
  const rerun = (root, args) => { fs.rmSync(path.join(root, 'result'), { recursive: true, force: true }); return compare(root, args); };

  const quiet = project({});
  settle(quiet);
  eq('UI-WEB-125 a project whose stories name declared states reports nothing', true, CLEAN.test(out(rerun(quiet))));
  fx.storybook(quiet, { 'btn--nostate': props({ state: null }), 'btn--noparams': props({ ds: null, state: null }) });
  eq('UI-WEB-127 a story with no state, or with no ds and no screen, is not judged (merge request run)', true, CLEAN.test(out(rerun(quiet))));
  eq('UI-WEB-127 a story with no state, or with no ds and no screen, is not judged (release run)', true, CLEAN.test(out(rerun(quiet, ['--release']))));

  // an undeclared story of a selected component: reported in both runs
  const sel = project({ 'btn--ghost': props({ state: 'ghost' }) });
  settle(sel);
  for (const args of [[], ['--release']]) {
    const label = args.join('') || 'merge request run';
    const r = rerun(sel, args);
    eq(`UI-WEB-125 a story naming an undeclared state of its element is one UNDECLARED-STATE line (${label})`, 'UNDECLARED-STATE src/btn/btn.stories.tsx DS-BTN ghost', out(r));
    eq(`UI-WEB-125 the finding fails the run (${label})`, 1, r.status);
  }
  fx.storybook(sel, {});
  eq('UI-WEB-125 the same project with the story removed reports nothing', true, CLEAN.test(out(rerun(sel))));
  fx.storybook(sel, { 'btn--ghost': props({ state: 'hover', color: '200,0,0' }) });
  eq('UI-WEB-125 the same story naming a declared state reports nothing (merge request run)', true, CLEAN.test(out(rerun(sel))));
  eq('UI-WEB-125 the same story naming a declared state reports nothing (release run)', true, CLEAN.test(out(rerun(sel, ['--release']))));

  // a release run opens no story twice: the stories the compare loop rendered are judged from its result, only the others are read with storyParams
  fx.storybook(sel, { 'btn--ghost': props({ state: 'ghost' }), 'orphan--default': props({ importPath: './src/orphan/orphan.stories.tsx', ds: 'DS-BTN', state: 'default' }) });
  fs.rmSync(path.join(sel, 'fake.log'), { force: true });
  const onceRun = (() => { fs.rmSync(path.join(sel, 'result'), { recursive: true, force: true }); return compare(sel, ['--release'], { UI_WEB_FAKE_LOG: path.join(sel, 'fake.log') }); })();
  const calls = log(sel).trim().split(/\s*\n\s*/).filter((l) => /^(story|params) /.test(l));
  const opened = calls.map((l) => l.split(' ')[1]);
  eq('UI-WEB-126 a release run reports the undeclared story once', 'UNDECLARED-STATE src/btn/btn.stories.tsx DS-BTN ghost', out(onceRun));
  check('UI-WEB-126 a release run opens no story twice', new Set(opened).size === opened.length, calls.join(' | '));
  eq('UI-WEB-126 a release run reads with storyParams only the story no selected component owns', 'params orphan--default', calls.filter((l) => l.startsWith('params ')).join(' | '));
  fx.storybook(sel, {});

  // an undeclared story of a component the run does not select: only the release run judges it
  const unsel = project({ 'btn--ghost': props({ state: 'ghost' }) });
  settle(unsel);
  const mrRun = cardOnly(unsel);
  eq('UI-WEB-126 a run without --release does not report an undeclared story of an unselected component', true, CLEAN.test(out(mrRun)) && mrRun.status === 0);
  check('UI-WEB-126 a run without --release renders no story of an unselected component for this check', !log(unsel).includes('btn--') && !log(unsel).includes('params'), log(unsel));
  const relRun = cardOnly(unsel, ['--release']);
  eq('UI-WEB-126 the release run reports it', 'UNDECLARED-STATE src/btn/btn.stories.tsx DS-BTN ghost', out(relRun));
  eq('UI-WEB-126 the release run fails on it', 1, relRun.status);

  // a selected element whose every state is skipped reaches no story step: its component's stories are not opened for this check
  const skipped = project({ 'card--ghost': props({ importPath: './src/card/card.stories.tsx', ds: 'DS-CARD', state: 'ghost', color: '0,255,0' }) });
  settle(skipped);
  put(skipped, `${fx.entityDir('card')}/design/samples/default.html`, '<p>no tagged element</p>\n');
  const noStep = cardOnly(skipped);
  eq('UI-WEB-126 an element whose every state is skipped (NO-ROOT of its sample) leaves the stories of its component unjudged without --release', `NO-ROOT ${fx.entityDir('card')}/design/samples/default.html DS-CARD default`, out(noStep));
  check('UI-WEB-126 no story of that component is opened for the check', !log(skipped).includes('story card--') && !log(skipped).includes('params'), log(skipped));
  eq('UI-WEB-126 the release run still judges that story', `NO-ROOT ${fx.entityDir('card')}/design/samples/default.html DS-CARD default\nUNDECLARED-STATE src/card/card.stories.tsx DS-CARD ghost`, out(cardOnly(skipped, ['--release'])));

  // a story whose ds is no element of the project has no declared state
  fx.storybook(unsel, { 'btn--ghost': props({ ds: 'DS-NOPE', state: 'default' }) });
  eq('UI-WEB-125 a story naming a ds that is no element of the project is undeclared (release run)', 'UNDECLARED-STATE src/btn/btn.stories.tsx DS-NOPE default', out(cardOnly(unsel, ['--release'])));

  // screen and layout stories; an element story ignores its `screen`
  const scr = project({
    'home--default': props({ ds: null, screen: SCREEN, state: 'default', color: null }),
    'home--empty': props({ ds: null, screen: SCREEN, state: 'empty', color: null }),
    'main--default': props({ ds: null, screen: LAYOUT, state: 'default', color: null }),
    'both--story': props({ screen: 'src/features/profile/screens/nowhere' }),
  });
  settle(scr);
  eq('UI-BRD-29 UI-WEB-125 stories naming declared states of a screen and of a layout report nothing, and an element story ignores its screen (merge request run)', true, CLEAN.test(out(rerun(scr))));
  eq('UI-BRD-29 UI-WEB-125 stories naming declared states of a screen and of a layout report nothing, and an element story ignores its screen (release run)', true, CLEAN.test(out(rerun(scr, ['--release']))));
  fx.storybook(scr, {
    'home--gone': props({ ds: null, screen: SCREEN, state: 'gone', color: null }),
    'main--gone': props({ ds: null, screen: LAYOUT, state: 'empty', color: null }),
    'nowhere--default': props({ ds: null, screen: 'src/features/profile/screens/nowhere', state: 'default', color: null }),
  });
  const screenLines = `UNDECLARED-STATE src/btn/btn.stories.tsx ${LAYOUT} empty\nUNDECLARED-STATE src/btn/btn.stories.tsx ${SCREEN} gone\nUNDECLARED-STATE src/btn/btn.stories.tsx src/features/profile/screens/nowhere default`;
  eq('UI-WEB-125 a screen or layout story naming an undeclared state, or an entity of no screen or layout, is reported with the entity path (release run)', screenLines, out(rerun(scr, ['--release'])));
  eq('UI-WEB-126 the screen stories of the story file of a selected component are judged without --release', screenLines, out(rerun(scr)));
  eq('UI-WEB-126 screen stories of the story file of an unselected component are not judged without --release', true, CLEAN.test(out(cardOnly(scr))));

  // the check is the web layer's: the React Native profile does not switch it on
  const rnSrc = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs'), 'utf8');
  check('UI-WEB-127 the React Native profile does not switch the check on', !rnSrc.includes('undeclaredState'));
  check('UI-WEB-127 the web profile switches it on', fs.readFileSync(SCRIPT, 'utf8').includes('undeclaredState: true'));
}

// A story that does not open in time (UI-WEB-685..689): the cases register on the counters of this file
require('./ui-web-screenshots-open-cases.cjs');

// SAMPLE-DRIFT (UI-WEB-305..317): the cases register on the counters of this file
require('./ui-web-sample-drift-cases.cjs');

finish('the PNG comparison is bounded (8 levels, 0.1% by default, exact at 0/0, a size difference or an undecodable image always a difference) with the tolerance keys of the config validated, select picks the elements of the affected components and of the changed element files (and skips on an empty set), refuses a config that would screenshot too little, and compare finds MISSING-BASELINE / STALE-BASELINE / MISMATCH / MISSING-STORY / NO-ROOT in byte order, writes the proposed baselines, stories and differences to --out only, and never into the baselines directory, and a sample and a story of one screen state are compared by structure and geometry with the finding SAMPLE-DRIFT');

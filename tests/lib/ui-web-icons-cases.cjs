// tests/lib/ui-web-icons-cases.cjs — the cases of tests/ui-web-icons.test.sh (facts UI-WEB-54..58): the tool
// `ui-web-icons.cjs` builds, beside every stylesheet of the style layer, a copy `<name>.inline.css` whose icon
// url() is a data: URL of the file, every other byte unchanged, and checks that the committed copies are
// current. Run in fixture trees; Node core only, no browser (the render of a copy from file:// is
// tests/ui-web-icons-browser.test.sh).

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');

const TOOL = path.resolve(__dirname, '..', '..', 'stack', 'ui-web', 'tooling', 'ui-web-icons.cjs');
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><path d="M0 0h4v4H0z"/></svg>\n';
// The expected data: URL body, written out by hand from UI-WEB-56: every byte but A-Za-z0-9-_.~ as %XX.
const SVG_ENCODED = '%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%204%204%22%3E%3Cpath%20d%3D%22M0%200h4v4H0z%22%2F%3E%3C%2Fsvg%3E%0A';
const A_CSS = [
  '@font-face { font-family: "Inter"; src: url("fonts/inter.woff2") format("woff2"); }',
  '.icon { mask-image: url("icons/x.svg"); }',
  '.single { mask-image: url(\'icons/x.svg\'); }',
  '.bare { mask-image: url(icons/x.svg); }',
  '.spaced { mask-image: url(  "icons/x.svg"  ); }',
  '.raster { background: url(img/photo.png); }',
  '.inline { background: url(data:image/svg+xml,%3Csvg%2F%3E); }',
  '.remote { background: url(https://example.invalid/a.svg) , url(http://example.invalid/b.svg), url(//example.invalid/c.svg), url(/abs/d.svg); }',
  '/* url("icons/missing.svg") stays in a comment, é too */',
  '.accent::before { content: "é"; }',
  '',
].join('\n');

// The head of an element stylesheet (UI-WEB-83): every element stylesheet is one @scope block.
const ELEMENT_OPEN = '@scope ([data-ds="DS-CHIP"], [data-ds^="DS-CHIP@"]) to ([data-ds]) {\n';

function tree(extra) {
  const root = tmp('ui-web-icons');
  put(root, 'design/style/a.css', A_CSS);
  put(root, 'design/style/b.css', '.b { color: var(--c); }\n');
  put(root, 'design/style/nested/c.css', '.c { mask-image: url("../icons/x.svg"); }\n');
  put(root, 'design/style/icons/x.svg', SVG);
  put(root, 'design/outside.svg', SVG);
  for (const [rel, text] of Object.entries(extra || {})) put(root, rel, text);
  return root;
}
const tool = (root, args) => run(TOOL, ['--root', root, ...args]);
const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')));
const exists = (root, rel) => fs.existsSync(path.join(root, ...rel.split('/')));
const copies = (root) => {
  const out = [];
  const visit = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) visit(p); else if (e.name.endsWith('.inline.css')) out.push(path.relative(root, p).split(path.sep).join('/')); } };
  visit(root);
  return out.sort();
};

// ---- UI-WEB-55, UI-WEB-56: build ----------------------------------------------------------------------------
{
  const root = tree();
  const r = tool(root, ['build']);
  eq('UI-WEB-55 build exits 0', 0, r.status);
  eq('UI-WEB-55 build prints the number of files it wrote', 'ui-web-icons: wrote 3 files\n', r.stdout);
  eq('UI-WEB-55 a copy is written beside every stylesheet, nested directories included', 'design/style/a.inline.css design/style/b.inline.css design/style/nested/c.inline.css', copies(root).join(' '));
  const a = read(root, 'design/style/a.inline.css').toString('utf8');
  const data = `data:image/svg+xml,${SVG_ENCODED}`;
  check('UI-WEB-56 a double-quoted icon url() becomes the data: URL, quotes kept', a.includes(`.icon { mask-image: url("${data}"); }`), a);
  check('UI-WEB-56 a single-quoted icon url() becomes the data: URL, quotes kept', a.includes(`.single { mask-image: url('${data}'); }`), a);
  check('UI-WEB-56 a bare icon url() becomes the data: URL, still bare', a.includes(`.bare { mask-image: url(${data}); }`), a);
  check('UI-WEB-56 the whitespace inside the parentheses of an icon url() is kept', a.includes(`.spaced { mask-image: url(  "${data}"  ); }`), a);
  const lines = A_CSS.split('\n');
  const outLines = a.split('\n');
  eq('UI-WEB-56 the copy has as many lines as the stylesheet', lines.length, outLines.length);
  const unchanged = lines.every((l, i) => l.includes('icons/x.svg') || l === outLines[i]);
  check('UI-WEB-56 every line without an icon is copied byte for byte (font, raster, data:, absolute and remote URLs, the comment)', unchanged);
  check('UI-WEB-56 the font url() is untouched', a.includes('src: url("fonts/inter.woff2") format("woff2")'));
  check('UI-WEB-56 a data: url() is untouched', a.includes('url(data:image/svg+xml,%3Csvg%2F%3E)'));
  check('UI-WEB-56 an icon-looking url() in a comment is untouched, and its missing file is no error', a.includes('/* url("icons/missing.svg") stays in a comment, é too */'));
  check('UI-WEB-56 absolute, http:, https: and protocol-relative .svg URLs are untouched', a.includes('url(https://example.invalid/a.svg) , url(http://example.invalid/b.svg), url(//example.invalid/c.svg), url(/abs/d.svg)'));
  check('UI-WEB-56 a non-ASCII byte outside an icon is copied unchanged (no re-encoding)', read(root, 'design/style/a.inline.css').includes(Buffer.from('content: "é";', 'utf8')));
  eq('UI-WEB-56 an icon url() in a nested stylesheet resolves against that stylesheet', `.c { mask-image: url("${data}"); }\n`, read(root, 'design/style/nested/c.inline.css').toString('latin1'));
  eq('UI-WEB-55 a stylesheet without an icon has a byte-identical copy', read(root, 'design/style/b.css').toString('latin1'), read(root, 'design/style/b.inline.css').toString('latin1'));

  const first = copies(root).map((c) => read(root, c));
  const again = tool(root, ['build']);
  eq('UI-WEB-55 a second build exits 0 and writes the same count (the copies are not read as sources)', 'ui-web-icons: wrote 3 files\n', again.stdout);
  eq('UI-WEB-56 the output is deterministic: a second build gives the same bytes', true, copies(root).every((c, i) => read(root, c).equals(first[i])));
  eq('UI-WEB-55 a copy is never built from a copy', 'design/style/a.inline.css design/style/b.inline.css design/style/nested/c.inline.css', copies(root).join(' '));
  eq('UI-WEB-55 the originals stay as they were', A_CSS, read(root, 'design/style/a.css').toString('utf8'));
}

// ---- UI-WEB-55: the style directory comes from the config ---------------------------------------------------
{
  const root = tree({ '.claude/ui-web.json': '{"style": "assets/css"}', 'assets/css/z.css': '.z { mask-image: url("i.svg"); }\n', 'assets/css/i.svg': '<svg/>' });
  const r = tool(root, ['build']);
  eq('UI-WEB-55 the style key of the config decides which stylesheets get a copy (exit)', 0, r.status);
  eq('UI-WEB-55 the style key of the config decides which stylesheets get a copy', 'assets/css/z.inline.css', copies(root).join(' '));
  eq('UI-WEB-56 an icon beside the stylesheet is inlined', '.z { mask-image: url("data:image/svg+xml,%3Csvg%2F%3E"); }\n', read(root, 'assets/css/z.inline.css').toString('latin1'));
}

// ---- UI-WEB-69: element stylesheets in a subdirectory of the style directory --------------------------------
{
  const root = tree({ 'design/style/elements/ds-chip.css': ELEMENT_OPEN + '  .chip { mask-image: url("../icons/x.svg"); }\n}\n' });
  const r = tool(root, ['build']);
  eq('UI-WEB-69 UI-WEB-55 build handles an element stylesheet directory (exit)', 0, r.status);
  check('UI-WEB-69 UI-WEB-55 an element stylesheet gets its copy beside it', copies(root).includes('design/style/elements/ds-chip.inline.css'), copies(root));
  eq('UI-WEB-69 UI-WEB-56 the icon of an element stylesheet is inlined, resolved against its own directory', `${ELEMENT_OPEN}  .chip { mask-image: url("data:image/svg+xml,${SVG_ENCODED}"); }\n}\n`, read(root, 'design/style/elements/ds-chip.inline.css').toString('latin1'));
  eq('UI-WEB-69 UI-WEB-58 check passes on the fresh copies', 0, tool(root, ['check']).status);
  put(root, 'design/style/elements/ds-chip.css', ELEMENT_OPEN + '  .chip { mask-image: url("../icons/x.svg"); color: var(--c); }\n}\n');
  const stale = tool(root, ['check']);
  eq('UI-WEB-69 UI-WEB-58 check fails when the copy of an element stylesheet is stale', 1, stale.status);
  check('UI-WEB-69 UI-WEB-58 the stale copy is named', stale.stderr.includes('design/style/elements/ds-chip.inline.css'), stale.stderr);
}

// ---- UI-WEB-58: check ---------------------------------------------------------------------------------------
{
  const root = tree();
  const absent = tool(root, ['check']);
  eq('UI-WEB-58 check with no copy exits 1', 1, absent.status);
  for (const c of ['design/style/a.inline.css', 'design/style/b.inline.css', 'design/style/nested/c.inline.css']) {
    check(`UI-WEB-58 an absent copy is named: ${c}`, absent.stderr.split('\n').some((l) => l.startsWith('ui-web-icons: ') && l.includes(c) && l.includes('absent')), absent.stderr);
  }
  eq('UI-WEB-58 one line per absent copy', 3, absent.stderr.trim().split('\n').length);
  eq('UI-WEB-58 check writes nothing', '', copies(root).join(' '));

  tool(root, ['build']);
  const fresh = tool(root, ['check']);
  eq('UI-WEB-58 check on fresh copies exits 0', 0, fresh.status);
  eq('UI-WEB-58 check on fresh copies prints the OK line', 'ui-web-icons: OK (3 files)\n', fresh.stdout);

  fs.appendFileSync(path.join(root, 'design/style/a.css'), '.extra { color: var(--c); }\n');
  const stale = tool(root, ['check']);
  eq('UI-WEB-58 a stylesheet edited without a rebuild: exit 1', 1, stale.status);
  eq('UI-WEB-58 one line, naming the stale copy and only it', 'ui-web-icons: design/style/a.inline.css differs from a fresh build; run build and commit it\n', stale.stderr);

  tool(root, ['build']);
  put(root, 'design/style/icons/x.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
  const icon = tool(root, ['check']);
  eq('UI-WEB-58 an icon file edited without a rebuild: exit 1', 1, icon.status);
  check('UI-WEB-58 both copies that inline the file are named', icon.stderr.includes('design/style/a.inline.css') && icon.stderr.includes('design/style/nested/c.inline.css') && !icon.stderr.includes('b.inline.css'), icon.stderr);

  tool(root, ['build']);
  fs.appendFileSync(path.join(root, 'design/style/b.inline.css'), '/* by hand */\n');
  eq('UI-WEB-58 a copy edited by hand: exit 1', 1, tool(root, ['check']).status);
  eq('UI-WEB-58 after a rebuild the copy is current again', 0, (tool(root, ['build']), tool(root, ['check']).status));
}

// ---- UI-WEB-57: icon errors ---------------------------------------------------------------------------------
{
  const root = tree({ 'design/style/bad.css': '.m { mask-image: url("icons/y.svg"); }\n.o { mask-image: url("../outside.svg"); }\n.q { mask-image: url(\'icons/x.svg?v=2\'); }\n.f { mask-image: url(icons/x.svg#frag); }\n.ok { mask-image: url("icons/x.svg"); }\n' });
  tool(root, ['build']);
  // A good state first, so "writes nothing" is measurable: remove the bad file, build, then bring it back.
  const before = {};
  fs.rmSync(path.join(root, 'design/style/bad.css'));
  tool(root, ['build']);
  for (const c of copies(root)) before[c] = read(root, c);
  put(root, 'design/style/bad.css', '.m { mask-image: url("icons/y.svg"); }\n.o { mask-image: url("../outside.svg"); }\n.q { mask-image: url(\'icons/x.svg?v=2\'); }\n.f { mask-image: url(icons/x.svg#frag); }\n.ok { mask-image: url("icons/x.svg"); }\n');
  fs.appendFileSync(path.join(root, 'design/style/a.css'), '.later { color: var(--c); }\n');
  const r = tool(root, ['build']);
  eq('UI-WEB-57 build with an icon error exits 1', 1, r.status);
  const lines = r.stderr.trim().split('\n');
  eq('UI-WEB-57 a missing file: one line naming the stylesheet, the URL as written and the reason', 'ui-web-icons: design/style/bad.css: icons/y.svg: the icon file does not exist', lines[0]);
  eq('UI-WEB-57 a path escaping the style directory: its own line', 'ui-web-icons: design/style/bad.css: ../outside.svg: the icon file lies outside the style directory', lines[1]);
  eq('UI-WEB-57 a query: its own line, the URL as written', 'ui-web-icons: design/style/bad.css: icons/x.svg?v=2: an icon url() with a query or a fragment cannot be inlined', lines[2]);
  eq('UI-WEB-57 a fragment: its own line', 'ui-web-icons: design/style/bad.css: icons/x.svg#frag: an icon url() with a query or a fragment cannot be inlined', lines[3]);
  eq('UI-WEB-57 every failing url() of the run gets its line and the good one none', 4, lines.length);
  check('UI-WEB-57 build writes no file at all on an error: every copy keeps its bytes, no new one appears', copies(root).join(' ') === Object.keys(before).join(' ') && Object.keys(before).every((c) => read(root, c).equals(before[c])), copies(root));
  eq('UI-WEB-57 nothing passes through silently: no copy of the failing stylesheet', false, exists(root, 'design/style/bad.inline.css'));
  const c = tool(root, ['check']);
  eq('UI-WEB-57 UI-WEB-58 check reports the same errors with the same exit code', 1, c.status);
  eq('UI-WEB-57 UI-WEB-58 check reports the same lines', r.stderr, c.stderr);
}
{
  const root = tree({ 'design/style/up.css': '.o { mask-image: url(../../x/y.svg); }\n', 'design/style/dir.css': '.d { mask-image: url(icons.svg); }\n', 'design/style/icons.svg/keep': '' });
  const r = tool(root, ['build']);
  eq('UI-WEB-57 build exits 1', 1, r.status);
  check('UI-WEB-57 a path far outside the style directory is named', r.stderr.includes('ui-web-icons: design/style/up.css: ../../x/y.svg: the icon file lies outside the style directory'), r.stderr);
  check('UI-WEB-57 a directory named like an icon is a missing file', r.stderr.includes('ui-web-icons: design/style/dir.css: icons.svg: the icon file does not exist'), r.stderr);
}

// ---- UI-WEB-57: a non-ASCII URL or stylesheet name is printed as written --------------------------------------
{
  const root = tree({ 'design/style/u.css': '.d { background: url("é.svg"); }\n', 'design/style/été.css': '.e { background: url(\'è.svg\'); }\n' });
  const r = tool(root, ['build']);
  eq('UI-WEB-57 a missing non-ASCII icon is an error (exit)', 1, r.status);
  check('UI-WEB-57 the URL is printed as written, not as the bytes read as latin1', r.stderr.includes('ui-web-icons: design/style/u.css: é.svg: the icon file does not exist\n'), r.stderr);
  check('UI-WEB-57 a non-ASCII stylesheet name is printed as written', r.stderr.includes('ui-web-icons: design/style/été.css: è.svg: the icon file does not exist\n'), r.stderr);
  put(root, 'design/style/é.svg', SVG);
  put(root, 'design/style/è.svg', SVG);
  eq('UI-WEB-56 an existing non-ASCII icon file is found and inlined (exit)', 0, tool(root, ['build']).status);
  check('UI-WEB-56 and the copy holds its data: URL', read(root, 'design/style/u.inline.css').toString('latin1').includes(`url("data:image/svg+xml,${SVG_ENCODED}")`));
}

// ---- UI-WEB-56, UI-WEB-57: the extension in any letter case -------------------------------------------------
{
  const root = tree({ 'design/style/icons/UP.SVG': SVG, 'design/style/up.css': '.u { mask-image: url(icons/UP.SVG); }\n.v { mask-image: url("icons/Gone.Svg"); }\n.w { mask-image: url(icons/x.SvG?v=1); }\n' });
  const r = tool(root, ['build']);
  eq('UI-WEB-57 a missing .Svg icon is an error, not a pass-through (exit)', 1, r.status);
  eq('UI-WEB-57 .Svg and .SvG with a query are icons too: one line each, the .SVG file that exists none', 'ui-web-icons: design/style/up.css: icons/Gone.Svg: the icon file does not exist\nui-web-icons: design/style/up.css: icons/x.SvG?v=1: an icon url() with a query or a fragment cannot be inlined\n', r.stderr);
  put(root, 'design/style/up.css', '.u { mask-image: url(icons/UP.SVG); }\n');
  eq('UI-WEB-56 a .SVG icon is inlined (exit)', 0, tool(root, ['build']).status);
  eq('UI-WEB-56 a .SVG icon is inlined', `.u { mask-image: url(data:image/svg+xml,${SVG_ENCODED}); }\n`, read(root, 'design/style/up.inline.css').toString('latin1'));
}

// ---- UI-WEB-57: containment by real path -------------------------------------------------------------------
{
  const root = tree({ 'design/style/..dots/a.svg': SVG, 'design/style/dots.css': '.p { mask-image: url(..dots/a.svg); }\n' });
  eq('UI-WEB-57 a directory whose name starts with two dots is inside the style directory (exit)', 0, tool(root, ['build']).status);
  // A file symlink needs a privilege on Windows; a directory junction does not. Each case runs where it can be made.
  const attempt = (label, make) => {
    try { make(); return true; } catch (e) {
      process.stdout.write(`NOTE: UI-WEB-57 ${label} case skipped: this platform cannot create it here (${e.code})\n`);
      return false;
    }
  };
  const fileLink = attempt('file symlink', () => fs.symlinkSync(path.join(root, 'design', 'outside.svg'), path.join(root, 'design/style/icons/link.svg')));
  const dirLink = attempt('directory link', () => fs.symlinkSync(path.join(root, 'design'), path.join(root, 'design/style/outdir'), 'junction'));
  const lines = [];
  let css = '.n { mask-image: url(icons/x.svg); }\n';
  if (fileLink) { css += '.l { mask-image: url(icons/link.svg); }\n'; lines.push('ui-web-icons: design/style/link.css: icons/link.svg: the icon file lies outside the style directory'); }
  if (dirLink) { css += '.m { mask-image: url(outdir/outside.svg); }\n'; lines.push('ui-web-icons: design/style/link.css: outdir/outside.svg: the icon file lies outside the style directory'); }
  if (fileLink || dirLink) {
    put(root, 'design/style/link.css', css);
    const r = tool(root, ['build']);
    eq('UI-WEB-57 a link inside the style directory that points outside is an error (exit)', 1, r.status);
    eq('UI-WEB-57 a file symlink and a file below a directory link both lie outside; the plain icon passes', `${lines.join('\n')}\n`, r.stderr);
    eq('UI-WEB-57 nothing is written for the run', false, exists(root, 'design/style/link.inline.css'));
    if (fileLink) fs.rmSync(path.join(root, 'design/style/icons/link.svg'));
    // unlink removes a symlink (Linux) and, where it refuses, rmdir removes a junction (Windows); neither follows the link.
    if (dirLink) { try { fs.unlinkSync(path.join(root, 'design/style/outdir')); } catch (_) { fs.rmdirSync(path.join(root, 'design/style/outdir')); } }
  }
  if (attempt('inner file symlink', () => fs.symlinkSync(path.join(root, 'design/style/icons/x.svg'), path.join(root, 'design/style/icons/inner.svg')))) {
    put(root, 'design/style/link.css', '.l { mask-image: url(icons/inner.svg); }\n');
    eq('UI-WEB-56 a symlink that stays inside the style directory is inlined (exit)', 0, tool(root, ['build']).status);
  }
}
// ---- UI-WEB-57: a write failure is a line, and nothing is replaced -------------------------------------------
{
  const root = tree();
  tool(root, ['build']);
  const before = read(root, 'design/style/b.inline.css');
  // A directory where the first copy belongs: the replacement of that copy fails.
  fs.rmSync(path.join(root, 'design/style/a.inline.css'));
  put(root, 'design/style/a.inline.css/keep', 'x');
  fs.appendFileSync(path.join(root, 'design/style/b.css'), '.more { color: var(--c); }\n');
  const r = tool(root, ['build']);
  eq('UI-WEB-57 a write failure exits 1', 1, r.status);
  check('UI-WEB-57 the failure is one ui-web-icons line naming the copy, with no stack trace', /^ui-web-icons: design\/style\/a\.inline\.css: [^\n]+\n$/.test(r.stderr), r.stderr);
  eq('UI-WEB-57 no copy was replaced before the failure', true, read(root, 'design/style/b.inline.css').equals(before));
  check('UI-WEB-57 no temporary file is left behind', fs.readdirSync(path.join(root, 'design/style')).every((n) => !n.includes('.tmp-')) && fs.readdirSync(path.join(root, 'design/style/nested')).every((n) => !n.includes('.tmp-')));
}

// ---- UI-WEB-64: orphan copies -------------------------------------------------------------------------------
{
  const root = tree();
  tool(root, ['build']);
  fs.rmSync(path.join(root, 'design/style/b.css'));
  fs.rmSync(path.join(root, 'design/style/nested/c.css'));
  put(root, 'design/style/keep.txt', 'not a copy');
  const c = tool(root, ['check']);
  eq('UI-WEB-64 UI-WEB-58 check reports orphan copies: exit 1', 1, c.status);
  eq('UI-WEB-64 UI-WEB-58 one line per orphan, naming it', 'ui-web-icons: design/style/b.inline.css is an orphan: its source stylesheet no longer exists; run build and commit the removal\nui-web-icons: design/style/nested/c.inline.css is an orphan: its source stylesheet no longer exists; run build and commit the removal\n', c.stderr);
  eq('UI-WEB-64 check removes nothing', true, exists(root, 'design/style/b.inline.css') && exists(root, 'design/style/nested/c.inline.css'));
  const r = tool(root, ['build']);
  eq('UI-WEB-64 build removes the orphans (exit)', 0, r.status);
  eq('UI-WEB-64 the build line counts the files written and the orphans removed', 'ui-web-icons: wrote 1 files, removed 2 orphans\n', r.stdout);
  eq('UI-WEB-64 the orphan copies are gone, the live copy stays', 'design/style/a.inline.css', copies(root).join(' '));
  eq('UI-WEB-64 a file that is no copy is never removed', true, exists(root, 'design/style/keep.txt'));
  eq('UI-WEB-64 check is green after the build', 'ui-web-icons: OK (1 files)\n', tool(root, ['check']).stdout);
  const again = tool(root, ['build']);
  eq('UI-WEB-55 UI-WEB-64 with no orphan the build line has no removal part', 'ui-web-icons: wrote 1 files\n', again.stdout);
}
{
  const root = tree();
  tool(root, ['build']);
  fs.rmSync(path.join(root, 'design/style/b.css'));
  put(root, 'design/style/bad.css', '.m { mask-image: url("icons/none.svg"); }\n');
  const r = tool(root, ['build']);
  eq('UI-WEB-57 UI-WEB-64 an icon error with an orphan present: exit 1', 1, r.status);
  eq('UI-WEB-57 UI-WEB-64 on an error build removes nothing: the orphan stays', true, exists(root, 'design/style/b.inline.css'));
}

// ---- UI-WEB-54, UI-WEB-55, UI-WEB-57, UI-WEB-64: the stylesheets of the entities -----------------------------------------
// An entity folder (UI-ENT-2): a base element with a passport, its stylesheet and a sample in its design/ subfolder; a layout
// stylesheet is in a second entity. The icon root of such a stylesheet is the design/ subfolder of its entity.
const ENTITY = 'src/ui/base/kit/chip';
const SHELL = 'src/app/layouts/shell';
function entities(extra) {
  const files = {
    [`${ENTITY}/design/chip.json`]: JSON.stringify({ level: 'base', id: 'DS-CHIP', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${ENTITY}/design/samples/default.html` }], events: [], textSlots: [], styles: [`${ENTITY}/design/chip.css`] }),
    [`${ENTITY}/design/samples/default.html`]: '<p></p>',
    [`${ENTITY}/design/chip.css`]: `${ELEMENT_OPEN}  .icon { mask-image: url("icons/x.svg"); }\n}\n`,
    [`${ENTITY}/design/icons/x.svg`]: SVG,
    [`${SHELL}/design/shell.json`]: JSON.stringify({ level: 'layout', slots: [{ name: 'main', blocks: [] }], states: [{ name: 'default', sample: `${SHELL}/design/samples/default.html` }] }),
    [`${SHELL}/design/samples/default.html`]: '<p></p>',
    [`${SHELL}/design/shell.css`]: '.shell { display: grid; }\n',
  };
  return tree(Object.assign(files, extra || {}));
}
{
  const root = entities();
  const r = tool(root, ['build']);
  eq('UI-WEB-55 build with entity stylesheets exits 0', 0, r.status);
  eq('UI-WEB-55 the build line counts the stylesheets of the style layer and of the entities', 'ui-web-icons: wrote 5 files\n', r.stdout);
  eq('UI-WEB-55 a copy is written beside the stylesheet of every entity too', `design/style/a.inline.css design/style/b.inline.css design/style/nested/c.inline.css ${SHELL}/design/shell.inline.css ${ENTITY}/design/chip.inline.css`, copies(root).join(' '));
  const chip = read(root, `${ENTITY}/design/chip.inline.css`).toString('utf8');
  check('UI-WEB-54 UI-WEB-56 an icon of the design/ subfolder of the entity is inlined as a data: URL', chip.includes(`url("data:image/svg+xml,${SVG_ENCODED}")`), chip);
  check('UI-WEB-55 the copy of an entity stylesheet keeps the @scope block intact', chip.startsWith(ELEMENT_OPEN), chip);
  eq('UI-WEB-55 a stylesheet without an icon is copied byte for byte', read(root, `${SHELL}/design/shell.css`).toString(), read(root, `${SHELL}/design/shell.inline.css`).toString());
  eq('UI-WEB-58 check is green after the build with entity stylesheets', 'ui-web-icons: OK (5 files)\n', tool(root, ['check']).stdout);
  // check names a stale or absent copy of an entity stylesheet
  fs.rmSync(path.join(root, `${ENTITY}/design/chip.inline.css`));
  const absent = tool(root, ['check']);
  eq('UI-WEB-58 check reports the absent copy of an entity stylesheet: exit 1', 1, absent.status);
  eq('UI-WEB-58 the line names the copy of the entity', `ui-web-icons: ${ENTITY}/design/chip.inline.css is absent; run build and commit it\n`, absent.stderr);
  tool(root, ['build']);
  put(root, `${ENTITY}/design/icons/x.svg`, `${SVG}<!-- changed -->\n`);
  const stale = tool(root, ['check']);
  eq('UI-WEB-58 a changed icon file makes the copy of the entity stylesheet stale: exit 1', 1, stale.status);
  eq('UI-WEB-58 the stale line names the copy of the entity', `ui-web-icons: ${ENTITY}/design/chip.inline.css differs from a fresh build; run build and commit it\n`, stale.stderr);
}
{
  // UI-WEB-57: the icon root of an entity stylesheet is its design/ subfolder, so an icon of the style layer, of another
  // entity or beside the entity folder is outside it, whatever lies there
  const root = entities({
    [`${ENTITY}/design/chip.css`]: `${ELEMENT_OPEN}  .a { mask-image: url("../../../../../../design/style/icons/x.svg"); }\n  .b { mask-image: url("../../../../../app/layouts/shell/design/y.svg"); }\n  .c { mask-image: url("../chip.svg"); }\n  .d { mask-image: url("icons/none.svg"); }\n}\n`,
    [`${SHELL}/design/y.svg`]: SVG,
    [`${ENTITY}/chip.svg`]: SVG,
  });
  const r = tool(root, ['build']);
  eq('UI-WEB-57 an icon outside the icon root of an entity stylesheet, or a missing one, is an error: exit 1', 1, r.status);
  const lines = r.stderr.trim().split('\n');
  const named = `the design/ subfolder "${ENTITY}/design"`;
  eq('UI-WEB-57 the icon of the style layer is outside the design/ subfolder of the entity', `ui-web-icons: ${ENTITY}/design/chip.css: ../../../../../../design/style/icons/x.svg: the icon file lies outside ${named}`, lines[0]);
  eq('UI-WEB-57 the icon of another entity is outside it too', `ui-web-icons: ${ENTITY}/design/chip.css: ../../../../../app/layouts/shell/design/y.svg: the icon file lies outside ${named}`, lines[1]);
  eq('UI-WEB-57 an icon beside the entity folder, above design/, is outside it', `ui-web-icons: ${ENTITY}/design/chip.css: ../chip.svg: the icon file lies outside ${named}`, lines[2]);
  eq('UI-WEB-57 a missing icon of an entity stylesheet names the stylesheet and the url', `ui-web-icons: ${ENTITY}/design/chip.css: icons/none.svg: the icon file does not exist`, lines[3]);
  eq('UI-WEB-57 every error of the run has its line and nothing else is printed', 4, lines.length);
  eq('UI-WEB-57 build writes no copy at all after an error in an entity stylesheet', 0, copies(root).length);
  // the same icon lies inside the style layer for a stylesheet of the style layer
  const ok = entities({ 'design/style/own.css': '.o { mask-image: url("icons/x.svg"); }\n' });
  eq('UI-WEB-54 a stylesheet of the style layer keeps the style directory as its icon root', 0, tool(ok, ['build']).status);
}
{
  // UI-WEB-64: an orphan copy in the design/ subfolder of an entity is stale like one of the style layer
  const root = entities();
  tool(root, ['build']);
  fs.rmSync(path.join(root, `${SHELL}/design/shell.css`));
  const c = tool(root, ['check']);
  eq('UI-WEB-64 UI-WEB-58 check reports the orphan copy of an entity stylesheet: exit 1', 1, c.status);
  eq('UI-WEB-64 the orphan line names the copy', `ui-web-icons: ${SHELL}/design/shell.inline.css is an orphan: its source stylesheet no longer exists; run build and commit the removal\n`, c.stderr);
  const b = tool(root, ['build']);
  eq('UI-WEB-64 build removes the orphan copy of an entity stylesheet', 'ui-web-icons: wrote 4 files, removed 1 orphans\n', b.stdout);
  eq('UI-WEB-64 the orphan is gone from the entity folder', false, exists(root, `${SHELL}/design/shell.inline.css`));
}
{
  // UI-WEB-119 UI-ENT-6: a directory of the old layout under the root is exit 2 with the message of the discovery, for both commands
  for (const old of ['design/palette', 'design/samples', 'design/style/screens', 'src/features/shop/pages', 'src/features/shop/components', 'src/ui/kit']) {
    const root = entities();
    fs.mkdirSync(path.join(root, ...old.split('/')), { recursive: true });
    for (const command of ['build', 'check']) {
      const r = tool(root, [command]);
      eq(`UI-WEB-119 ${command}: the old-layout directory ${old} ends the run with exit 2`, 2, r.status);
      eq(`UI-WEB-119 ${command}: ${old} prints nothing on stdout`, '', r.stdout);
      check(`UI-WEB-119 ${command}: the message is the one of the discovery and names ${old}`, r.stderr.includes('the old UI layout is not supported') && r.stderr.includes(old) && r.stderr.includes('Migrating from the old layout'), r.stderr);
    }
    eq(`UI-WEB-119 build writes no copy when ${old} exists`, 0, copies(root).length);
  }
}

// ---- UI-WEB-57: usage errors--------------------------------------------------------------------------------
{
  const root = tree();
  const usage = (label, args, root2) => {
    const r = run(TOOL, ['--root', root2 || root, ...args]);
    eq(`UI-WEB-57 ${label}: exit 2`, 2, r.status);
    check(`UI-WEB-57 ${label}: one message`, /^ui-web-icons: [^\n]+\n$/.test(r.stderr), r.stderr);
    check(`UI-WEB-57 ${label}: nothing written`, copies(root2 || root).length === 0);
  };
  usage('an unknown command', ['nope']);
  usage('no command', []);
  usage('two commands', ['build', 'check']);
  usage('an unknown option', ['--fast', 'build']);
  eq('UI-WEB-57 --root without a value: exit 2', 2, run(TOOL, ['build', '--root']).status);
  eq('UI-WEB-57 --root naming no directory: exit 2', 2, run(TOOL, ['--root', path.join(root, 'nope'), 'build']).status);
  const broken = tree({ '.claude/ui-web.json': '{ not json' });
  usage('an unreadable config', ['build'], broken);
  const invalid = tree({ '.claude/ui-web.json': '{"style": "../up"}' });
  usage('an invalid config', ['check'], invalid);
  const unknownKey = tree({ '.claude/ui-web.json': '{"colour": 1}' });
  usage('an unknown config key', ['build'], unknownKey);
  const noStyle = tmp('ui-web-icons-nostyle');
  const r = run(TOOL, ['--root', noStyle, 'build']);
  eq('UI-WEB-57 a style directory that does not exist: exit 2', 2, r.status);
  check('UI-WEB-57 the message names the directory', r.stderr.includes('design/style'), r.stderr);
}

finish('ui-web-icons.cjs builds a copy of every style stylesheet with each icon url() inlined as a data: URL and every other byte unchanged, deterministically; check names a stale or absent copy (exit 1) and prints OK otherwise; a missing, escaping or query/fragment icon is an error naming the stylesheet and URL with nothing written; usage errors exit 2');

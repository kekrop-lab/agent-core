// tests/lib/ui-web-embed-cases.cjs — the cases of tests/ui-web-embed.test.sh (facts UI-WEB-3, UI-WEB-150 to UI-WEB-160, UI-ANG-77 to
// UI-ANG-79, UI-DSG-60): the refresh of the embedded copies in the samples of stack/ui-web (tooling/ui-web-embed.cjs), the cleanup
// module of stack/angular, the serialization of form state, and the config key `embedCleanup`. No browser: the command runs in
// process against the renderer of tests/lib/embed-fake-renderer.cjs (a story is a JSON file holding its parameters and its
// markup), and the exit codes and the usage errors run through the real command line. The real browser serialization is
// tests/ui-web-renderer-browser.test.sh. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');
const fake = require('./embed-fake-renderer.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs');
const SHOTS = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-screenshots.cjs');
const FAKE = path.join(__dirname, 'embed-fake-renderer.cjs');
const embed = require(SCRIPT);
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { ConfigError, loadConfig } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));
const { FailError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-screenshots-core.cjs'));
const { BrowserError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
const { cleanEmbeddedMarkup } = require(path.join(fx.repo, 'stack', 'angular', 'tooling', 'angular-embed-cleanup.cjs'));
const { serializeWithFormState } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-renderer.cjs'));

const BTN = 'src/ui/base/controls/btn';
const PAGE = 'src/ui/base/controls/page';
const SCREEN = 'src/features/main/screens/home';
const PAGE_SAMPLE = `${PAGE}/design/samples/default.html`;
const SCREEN_SAMPLE = `${SCREEN}/design/samples/default.html`;

// ---- the fixture project: two base elements (a button with three states, a page), a screen with no story of its own ----------
const OWN_BTN = (state) => `<button data-ds="DS-BTN@1" class="btn ${state}">Go</button>\n`;
const PAGE_BEFORE = [
  '<!doctype html>',
  '<main data-ds="DS-PAGE@1" class="page">',
  '  <h1>Title</h1>',
  '  <button data-ds="DS-BTN@1" data-ds-state="default" class="btn-old">Go</button>',
  '  <button data-ds="DS-BTN@1" data-ds-state=" hover " class="btn-old">Go</button>',
  '  <button data-ds="DS-BTN@1" data-ds-change="adds an icon" class="btn btn-icon">Go</button>',
  '</main>',
  '',
].join('\n');
const SCREEN_BEFORE = '<div class="screen" data-x="1">\n  <button data-ds="DS-BTN@1" data-ds-state="hover" class="old">Go</button>\n</div>\n';

// The story markup of the button, as the browser serializes it.
const BTN_DEFAULT = '<button data-ds="DS-BTN@2" class="btn">Go</button>';
const BTN_HOVER = '<button data-ds="DS-BTN@2" class="btn btn-hover">Go</button>';

function stateList(dir, names) { return names.map((name) => ({ name, sample: `${dir}/design/samples/${name}.html` })); }

// options: {page, screen} replace the two samples; {stories} replaces or removes (null) a story by id; {config} is the ui-web config;
// {layer} copies the layers into .claude/stack (for the module of stack/angular).
function project(options) {
  const o = options || {};
  const root = tmp('ui-web-embed');
  const base = (id, dir, lower, names, version = 1) => ({ level: 'base', id, version, sizes: [], variants: [], states: stateList(dir, names), events: [], textSlots: [], styles: [`${dir}/design/${lower}.css`] });
  put(root, `${BTN}/design/btn.json`, base('DS-BTN', BTN, 'btn', ['default', 'hover', 'focus'], o.btnVersion));
  put(root, `${BTN}/design/btn.css`, '.btn { }\n');
  for (const s of ['default', 'hover', 'focus']) put(root, `${BTN}/design/samples/${s}.html`, OWN_BTN(s));
  put(root, `${PAGE}/design/page.json`, base('DS-PAGE', PAGE, 'page', ['default']));
  put(root, `${PAGE}/design/page.css`, '.page { }\n');
  put(root, PAGE_SAMPLE, o.page === undefined ? PAGE_BEFORE : o.page);
  put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/', layout: 'main', builtFrom: ['DS-PAGE'], states: stateList(SCREEN, ['default']) });
  put(root, SCREEN_SAMPLE, o.screen === undefined ? SCREEN_BEFORE : o.screen);
  put(root, 'src/btn/btn.tsx', '// implements DS-BTN@1\nexport const Btn = 1;\n');
  put(root, 'src/btn/btn.stories.tsx', 'export default {};\n');
  put(root, 'src/page/page.tsx', '// implements DS-PAGE@1\nexport const Page = 1;\n');
  put(root, 'src/page/page.stories.tsx', 'export default {};\n');
  put(root, '.claude/ui-web.json', o.config || {});
  if (o.layer) {
    for (const l of ['ui-web', 'ui', 'angular']) fx.copyDir(path.join(fx.repo, 'stack', l), path.join(root, '.claude', 'stack', l));
  }
  storybook(root, o.stories);
  return root;
}

function storybook(root, overrides) {
  const stories = {
    'btn--default': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'default', markup: BTN_DEFAULT },
    'btn--hover': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'hover', markup: BTN_HOVER },
    'btn--focus': { importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN', state: 'focus', markup: BTN_HOVER },
    'btn--plain': { importPath: './src/btn/btn.stories.tsx', ds: null, state: null, markup: null },
    'page--default': { importPath: './src/page/page.stories.tsx', ds: 'DS-PAGE', state: 'default', markup: PAGE_STORY },
  };
  for (const [id, v] of Object.entries(overrides || {})) {
    if (v === null) delete stories[id]; else stories[id] = Object.assign({ importPath: './src/btn/btn.stories.tsx', ds: 'DS-BTN' }, stories[id], v);
  }
  const entries = {};
  for (const [id, s] of Object.entries(stories)) {
    entries[id] = { type: 'story', id, name: id, title: id, importPath: s.importPath };
    put(root, `storybook-static/${id}.story.json`, { ds: s.ds, state: s.state, markup: s.markup === undefined ? null : s.markup, throws: s.throws || false });
  }
  put(root, 'storybook-static/index.json', { v: 5, entries });
}

// The page as its story renders it once the buttons are the current ones (the screenshot comparison judges this against the baseline
// taken from the page sample).
const PAGE_STORY = [
  '<main data-ds="DS-PAGE@1" class="page">',
  '  <h1>Title</h1>',
  `  ${BTN_DEFAULT}`,
  `  ${BTN_HOVER}`,
  '  <button data-ds="DS-BTN@1" data-ds-change="adds an icon" class="btn btn-icon">Go</button>',
  '</main>',
].join('\n');

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');

// Runs the command in process as the command line does, with the renderer of the tests; returns {code, lines, error}.
async function exec(root, args, deps, command = 'refresh') {
  fake.opened.length = 0;
  try {
    const o = embed.parseArgs([command, '--root', root, ...args]);
    const r = await embed.refresh(o, deps || { renderer: fake });
    return { code: r.code, lines: r.lines, error: null };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [], error: e.message };
    if (e instanceof FailError || e instanceof BrowserError) return { code: 1, lines: [], error: e.message };
    throw e;
  }
}
const cli = (root, args) => run(SCRIPT, ['refresh', '--root', root, ...args]);

(async () => {
  // ---- UI-WEB-151, UI-WEB-152, UI-WEB-150, UI-WEB-155: a page and a screen sample, copies refreshed from the story of their own element ----
  {
    const root = project();
    const r = await exec(root, []);
    const page = read(root, PAGE_SAMPLE);
    const expectedPage = PAGE_BEFORE
      .replace('<button data-ds="DS-BTN@1" data-ds-state="default" class="btn-old">Go</button>', `${BTN_DEFAULT.replace('>Go', ' data-ds-state="default">Go')}`)
      .replace('<button data-ds="DS-BTN@1" data-ds-state=" hover " class="btn-old">Go</button>', `${BTN_HOVER.replace('>Go', ' data-ds-state="hover">Go')}`);
    eq('UI-WEB-151 UI-WEB-150 a run with no finding exits 0', 0, r.code);
    eq('UI-WEB-151 the page sample: each copy is the markup of the story of its element for its state, the own markup and the extension are the bytes they were (a, b)', expectedPage, page);
    eq('UI-WEB-151 the markup of the page itself is byte for byte unchanged', true, page.startsWith('<!doctype html>\n<main data-ds="DS-PAGE@1" class="page">\n  <h1>Title</h1>\n  ') && page.endsWith('\n  <button data-ds="DS-BTN@1" data-ds-change="adds an icon" class="btn btn-icon">Go</button>\n</main>\n'));
    eq('UI-WEB-151 the screen sample of a screen with no story of its own is refreshed the same way (e)', '<div class="screen" data-x="1">\n  <button data-ds="DS-BTN@2" class="btn btn-hover" data-ds-state="hover">Go</button>\n</div>\n', read(root, SCREEN_SAMPLE));
    eq('UI-WEB-151 a replaced copy carries the current version of the element (the tag of the story)', true, page.includes('data-ds="DS-BTN@2"') && !page.includes('data-ds="DS-BTN@1" data-ds-state'));
    eq('UI-WEB-151 the story of the page is never opened, only the stories of the copied element', 'btn--default btn--focus btn--hover btn--plain', [...new Set(fake.opened)].sort().join(' '));
    eq('UI-WEB-153 UI-WEB-159 the extension line comes before the OK line, which counts the copies', `EMBED-EXTENSION ${PAGE_SAMPLE}:6 DS-BTN|ui-web-embed: OK (3 refreshed, 1 unchanged)`, r.lines.join('|'));
    eq('UI-WEB-159 UI-WEB-155 an extension is never replaced', true, page.includes('data-ds-change="adds an icon" class="btn btn-icon"'));
    eq('UI-WEB-150 the baselines folders are not touched: the only files written are samples', false, fs.existsSync(path.join(root, BTN, 'design', 'baselines')));
    // idempotence, and no write of a file with nothing to change
    const past = new Date('2020-01-01T00:00:00Z');
    fs.utimesSync(path.join(root, ...PAGE_SAMPLE.split('/')), past, past);
    const before = fs.readFileSync(path.join(root, ...PAGE_SAMPLE.split('/')));
    const again = await exec(root, []);
    eq('UI-WEB-155 a second run on the same Storybook rewrites no copy', 'EMBED-EXTENSION ' + `${PAGE_SAMPLE}:6 DS-BTN|ui-web-embed: OK (0 refreshed, 4 unchanged)`, again.lines.join('|'));
    eq('UI-WEB-155 a file with nothing to change is not written (modification time kept)', past.getTime(), fs.statSync(path.join(root, ...PAGE_SAMPLE.split('/'))).mtime.getTime());
    eq('UI-WEB-155 and its bytes are the same', true, before.equals(fs.readFileSync(path.join(root, ...PAGE_SAMPLE.split('/')))));
  }

  // ---- UI-WEB-151 (d): a wrong-variant element in the page STORY is still a MISMATCH after the refresh --------------------------------------
  {
    const root = project();
    await exec(root, []);
    fs.writeFileSync(path.join(root, '.claude', 'ui-affected.json'), JSON.stringify({ tokens: ['design/tokens'], roots: ['design/style'], globalBase: [] }));
    fs.mkdirSync(path.join(root, 'design', 'style'), { recursive: true });
    fs.mkdirSync(path.join(root, 'design', 'tokens'), { recursive: true });
    fs.writeFileSync(path.join(root, 'elements.txt'), 'DS-PAGE\n');
    const shots = () => run(SHOTS, ['--root', root, 'compare', '--elements', path.join(root, 'elements.txt'), '--out', path.join(root, 'out'), '--storybook', 'storybook-static', '--renderer', FAKE]);
    const first = shots();
    eq('UI-WEB-151 the page has no baseline yet', 'MISSING-BASELINE DS-PAGE default', first.stdout.trim().split('\n')[0]);
    fx.copyDir(path.join(root, 'out', 'DS-PAGE'), path.join(root, ...`${PAGE}/design/baselines`.split('/')));
    const ok = shots();
    eq('UI-WEB-151 the page story that renders the current buttons agrees with the baseline taken from the refreshed sample', '0 ui-web-screenshots: OK (2 images)', `${ok.status} ${ok.stdout.trim()}`);
    storybook(root, { 'page--default': { markup: PAGE_STORY.replace('class="btn"', 'class="btn btn-wrong"') } });
    const bad = shots();
    eq('UI-WEB-151 a wrong-variant button in the page story is still a MISMATCH after the refresh (d)', '1 MISMATCH src/page/page.tsx DS-PAGE default', `${bad.status} ${bad.stdout.trim()}`);
  }

  // ---- UI-WEB-152, UI-WEB-153, UI-WEB-154: what a copy is, the findings, the sort ---------------------------------------------------------------
  {
    const page = [
      '<main data-ds="DS-PAGE@1">',
      '  <button data-ds="DS-BTN@1">no state</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="  ">blank state</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="ghost">no story</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="twice">two stories</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="void">no root</button>',
      '  <div data-ds="DS-CARD@1" data-ds-state="default"><button data-ds="DS-BTN@1">inside the card</button></div>',
      '  <section data-ds="DS-PAGE@1"><button data-ds="DS-BTN@1" data-ds-state="default" class="old">own id inside</button></section>',
      '  <button data-ds="DS-BTN@1" data-ds-state="boom">fails to clean</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="default" class="old">fine</button>',
      '</main>',
      '',
    ].join('\n');
    const root = project({
      page,
      screen: '<div><button data-ds="DS-BTN@1" data-ds-state="default">never closed</div>\n',
      config: { embedCleanup: 'tools/clean.cjs' },
      stories: {
        'btn--twice-a': { state: 'twice', markup: BTN_DEFAULT },
        'btn--twice-b': { state: 'twice', markup: BTN_DEFAULT },
        'btn--void': { state: 'void', markup: null },
        'btn--boom': { state: 'boom', markup: '<button data-ds="DS-BTN@2">BOOM</button>' },
      },
    });
    put(root, 'tools/clean.cjs', "exports.cleanEmbeddedMarkup = (m) => { if (m.includes('BOOM')) throw new Error('cannot clean'); return m; };\n");
    const r = await exec(root, []);
    const f = (rel, line, tail) => `${tail[0]} ${rel}${line === null ? '' : `:${line}`}${tail.length > 1 ? ` ${tail.slice(1).join(' ')}` : ''}`;
    const expected = [
      f(PAGE_SAMPLE, 2, ['EMBED-NO-STATE', 'DS-BTN']),
      f(PAGE_SAMPLE, 3, ['EMBED-NO-STATE', 'DS-BTN']),
      f(PAGE_SAMPLE, 4, ['EMBED-MISSING-STORY', 'DS-BTN', 'ghost']),
      f(PAGE_SAMPLE, 5, ['EMBED-AMBIGUOUS-STORY', 'DS-BTN', 'twice']),
      f(PAGE_SAMPLE, 6, ['EMBED-NO-ROOT', 'DS-BTN', 'void']),
      f(PAGE_SAMPLE, 7, ['EMBED-MISSING-STORY', 'DS-CARD', 'default']),
      f(PAGE_SAMPLE, 9, ['EMBED-CLEAN-FAILED', 'DS-BTN', 'boom']),
      f(SCREEN_SAMPLE, null, ['EMBED-UNPARSABLE']),
    ].sort().join('\n');
    eq('UI-WEB-153 UI-WEB-152 the findings name the file, the line, the element and the state, sorted by text, and no OK line follows them', expected, r.lines.join('\n'));
    eq('UI-WEB-154 a finding is exit 1', 1, r.code);
    const after = read(root, PAGE_SAMPLE);
    eq('UI-WEB-153 the other copies of the file are still refreshed', true, after.includes('<button data-ds="DS-BTN@2" class="btn" data-ds-state="default">Go</button>\n</main>'));
    eq('UI-WEB-153 the copies a finding names are untouched', true, after.includes('<button data-ds="DS-BTN@1">no state</button>') && after.includes('data-ds-state="ghost">no story</button>') && after.includes('data-ds-state="boom">fails to clean</button>'));
    eq('UI-WEB-152 an element inside a copy belongs to it: the button in the card is no copy of its own (no finding names line 7 twice)', 1, r.lines.filter((l) => l.includes(`${PAGE_SAMPLE}:7`)).length);
    eq('UI-WEB-152 an element tagged with the ID of the entity of the sample is not a copy: its tag is neither reported nor replaced', true, after.includes('<section data-ds="DS-PAGE@1">') && !r.lines.some((l) => l.includes(`${PAGE_SAMPLE}:8 DS-PAGE`)));
    eq('UI-WEB-153 an unparsable sample is left as it is', '<div><button data-ds="DS-BTN@1" data-ds-state="default">never closed</div>\n', read(root, SCREEN_SAMPLE));
  }

  // ---- UI-WEB-153: a sample the scanner cannot read with certainty (an implied end tag around a copy) is refused whole and never written ----
  {
    const implied = '<main data-ds="DS-PAGE@1">\n  <p>intro\n  <button data-ds="DS-BTN@1" data-ds-state="default" class="old">Go</button>\n  <ul><li>a<li>b</ul>\n</main>\n';
    const root = project({ page: implied, screen: '<ul><li>a<li>b</ul>\n' });
    const r = await exec(root, []);
    eq('UI-WEB-153 a sample with an implied end tag and a copy is EMBED-UNPARSABLE, exit 1', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, `${r.code} ${r.lines.join('|')}`);
    eq('UI-WEB-153 and stays byte for byte unchanged', implied, read(root, PAGE_SAMPLE));
    eq('UI-WEB-153 a sample with an implied end tag and no copy is no finding', '<ul><li>a<li>b</ul>\n', read(root, SCREEN_SAMPLE));
  }

  // ---- UI-WEB-152 (c): a copy whose state cannot be determined is reported and left untouched --------------------------------------------
  {
    const page = '<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@1" class="keep">Go</button>\n</main>\n';
    const root = project({ page });
    const r = await exec(root, []);
    eq('UI-WEB-152 a copy with no data-ds-state is reported (c)', `EMBED-NO-STATE ${PAGE_SAMPLE}:2 DS-BTN`, r.lines.filter((l) => l.startsWith('EMBED')).join('|'));
    eq('UI-WEB-152 and left untouched (c)', page, read(root, PAGE_SAMPLE));
    eq('UI-WEB-152 the state is on the element of data-ds only: data-ds-state on another element does not name it', 1, (await exec(project({ page: '<main data-ds="DS-PAGE@1" data-ds-state="default"><span data-ds-state="default"><button data-ds="DS-BTN@1">x</button></span></main>\n' }), [])).lines.filter((l) => l.startsWith('EMBED-NO-STATE')).length);
  }

  // ---- UI-WEB-150: --only ---------------------------------------------------------------------------------------------------------------
  {
    const root = project();
    const r = await exec(root, ['--only', 'DS-BTN:hover']);
    const page = read(root, PAGE_SAMPLE);
    eq('UI-WEB-150 --only <ID>:<state> rewrites the copies in that state', true, page.includes('class="btn btn-hover" data-ds-state="hover"'));
    eq('UI-WEB-150 and neither rewrites nor reports a copy that is not selected', true, page.includes('data-ds="DS-BTN@1" data-ds-state="default" class="btn-old"') && !r.lines.some((l) => l.includes('EMBED-EXTENSION')));
    eq('UI-WEB-150 the OK line counts the selected copies only', 'ui-web-embed: OK (2 refreshed, 0 unchanged)', r.lines.join('|'));
    const both = await exec(project(), ['--only', 'DS-BTN:hover', '--only', 'DS-BTN:default']);
    eq('UI-WEB-150 --only may be repeated', 'ui-web-embed: OK (3 refreshed, 0 unchanged)', both.lines.join('|'));
    const byId = project();
    await exec(byId, ['--only', 'DS-BTN']);
    eq('UI-WEB-150 --only <ID> selects the copies of that element in any state', true, read(byId, PAGE_SAMPLE).includes('data-ds-state="default">Go') && !read(byId, PAGE_SAMPLE).includes('btn-old'));
    const other = await exec(project(), ['--only', 'DS-PAGE']);
    eq('UI-WEB-150 --only an element that has no copy in the samples selects nothing', 'ui-web-embed: OK (0 refreshed, 0 unchanged)', other.lines.join('|'));
    const custom = project();
    fs.renameSync(path.join(custom, 'storybook-static'), path.join(custom, 'built'));
    eq('UI-WEB-150 --storybook names the built Storybook', 0, (await exec(custom, ['--storybook', 'built'])).code);
    const noExtState = project({ page: '<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@1" data-ds-change="adds">x</button>\n</main>\n', screen: '<p>x</p>\n' });
    eq('UI-WEB-159 --only <ID>:<state> does not select an extension that has no state', 'ui-web-embed: OK (0 refreshed, 0 unchanged)', (await exec(noExtState, ['--only', 'DS-BTN:hover'])).lines.join('|'));
    eq('UI-WEB-159 --only <ID> selects it', 'EMBED-EXTENSION', (await exec(noExtState, ['--only', 'DS-BTN'])).lines[0].split(' ')[0]);
  }

  // ---- UI-WEB-154: exit codes, and nothing written on exit 2 ----------------------------------------------------------------------------
  {
    const root = project();
    const snapshot = () => `${read(root, PAGE_SAMPLE)}|${read(root, SCREEN_SAMPLE)}`;
    const was = snapshot();
    for (const [label, args] of [
      ['an unknown option', ['--nope']],
      ['--only with an element the palette does not have', ['--only', 'DS-NOPE']],
      ['--only with a state the element does not declare', ['--only', 'DS-BTN:nope']],
      ['--only that is no ID', ['--only', 'button']],
      ['--storybook with no value', ['--storybook']],
    ]) {
      const r = cli(root, args);
      eq(`UI-WEB-154 ${label} is exit 2`, 2, r.status);
      check(`UI-WEB-154 ${label}: one message line, nothing on stdout`, r.stdout === '' && r.stderr.trim().split('\n').length === 1 && r.stderr.startsWith('ui-web-embed: '), r.stderr);
    }
    eq('UI-WEB-154 a missing command is exit 2', 2, run(SCRIPT, ['--root', root]).status);
    eq('UI-WEB-154 an unknown command is exit 2', 2, run(SCRIPT, ['--root', root, 'verify']).status);
    eq('UI-WEB-154 a root that is no directory is exit 2', 2, run(SCRIPT, ['--root', path.join(root, 'nope'), 'refresh']).status);
    put(root, '.claude/ui-web.json', '{ not json');
    eq('UI-WEB-154 an unreadable .claude/ui-web.json is exit 2', 2, cli(root, []).status);
    put(root, '.claude/ui-web.json', { embedCleanup: 'tools/missing.cjs' });
    const missing = cli(root, []);
    eq('UI-WEB-154 UI-WEB-156 a cleanup module that cannot be loaded is exit 2', 2, missing.status);
    check('UI-WEB-156 the message names the key', missing.stderr.includes('embedCleanup'), missing.stderr);
    put(root, 'tools/nofn.cjs', 'module.exports = {};\n');
    put(root, '.claude/ui-web.json', { embedCleanup: 'tools/nofn.cjs' });
    const nofn = cli(root, []);
    eq('UI-WEB-156 a module with no function cleanEmbeddedMarkup is exit 2', 2, nofn.status);
    check('UI-WEB-156 the message names the function', nofn.stderr.includes('cleanEmbeddedMarkup'), nofn.stderr);
    eq('UI-WEB-154 exit 2 is decided before any file is written', was, snapshot());

    // a pointer inside a baselines folder
    const bl = project();
    put(bl, `${BTN}/design/baselines/default.html`, OWN_BTN('baseline'));
    put(bl, `${PAGE}/design/page.json`, { level: 'base', id: 'DS-PAGE', version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: `${BTN}/design/baselines/default.html` }], events: [], textSlots: [], styles: [`${PAGE}/design/page.css`] });
    const blRun = cli(bl, []);
    eq('UI-SCB-2 UI-WEB-154 a sample pointer inside the baselines folder of an entity is exit 2', 2, blRun.status);
    check('UI-WEB-154 the message names the pointer', blRun.stderr.includes(`${BTN}/design/baselines/default.html`), blRun.stderr);
    eq('UI-WEB-154 nothing is written there', OWN_BTN('baseline'), read(bl, `${BTN}/design/baselines/default.html`));

    // exit 1: the Storybook has no readable index, the browser cannot start, a story fails to render
    const noIndex = project();
    fs.rmSync(path.join(noIndex, 'storybook-static', 'index.json'));
    const ni = cli(noIndex, []);
    eq('UI-WEB-154 a built Storybook with no readable index.json is exit 1', 1, ni.status);
    check('UI-WEB-154 with one message line naming the file', ni.stderr.trim().split('\n').length === 1 && ni.stderr.includes('index.json'), ni.stderr);
    eq('UI-WEB-154 and writes nothing', PAGE_BEFORE, read(noIndex, PAGE_SAMPLE));
    const dead = project();
    const noBrowser = await exec(dead, [], { renderer: { create() { throw new BrowserError('the browser cannot start: test'); } } });
    eq('UI-WEB-154 a browser that cannot start is exit 1', 1, noBrowser.code);
    eq('UI-WEB-154 and writes nothing', PAGE_BEFORE, read(dead, PAGE_SAMPLE));
    const broken = project({ stories: { 'btn--hover': { throws: true } } });
    const render = await exec(broken, []);
    eq('UI-WEB-154 a story that fails to render is exit 1', 1, render.code);
    check('UI-WEB-154 with one message line naming the story', render.error !== null && !render.error.includes('\n') && render.error.includes('btn--hover'), render.error);
    eq('UI-WEB-154 and no sample is written, not even a copy that could be refreshed', PAGE_BEFORE, read(broken, PAGE_SAMPLE));
    // a run that needs no story starts neither a browser nor reads an index
    const none = project({ page: '<main data-ds="DS-PAGE@1">x</main>\n', screen: '<p>x</p>\n' });
    fs.rmSync(path.join(none, 'storybook-static'), { recursive: true });
    const nr = cli(none, []);
    eq('UI-WEB-154 a run with no copy to look up exits 0 with no Storybook at all', '0 ui-web-embed: OK (0 refreshed, 0 unchanged)', `${nr.status} ${nr.stdout.trim()}`);
    eq('UI-WEB-154 the command line prints the lines and the code of the run (findings: exit 1)', 1, cli(project({ page: '<main data-ds="DS-PAGE@1"><button data-ds="DS-BTN@1">x</button></main>\n' }), []).status);
  }

  // ---- UI-WEB-155: only the bytes of the copies change ----------------------------------------------------------------------------------------
  {
    const page = '\ufeff<!doctype html>\r\n<main data-ds="DS-PAGE@1">\r\n\t<p>t</p>\r\n\t<button data-ds="DS-BTN@1"   data-ds-state = "default" class=\'old\'>Go</button>\r\n\t<p>after</p>\r\n</main>\r\n';
    const root = project({ page });
    await exec(root, []);
    eq('UI-WEB-155 a copy keeps only the data-ds-state of the sample; every other byte of the file, the BOM and the line ends included, stays', `\ufeff<!doctype html>\r\n<main data-ds="DS-PAGE@1">\r\n\t<p>t</p>\r\n\t${BTN_DEFAULT.replace('>Go', ' data-ds-state="default">Go')}\r\n\t<p>after</p>\r\n</main>\r\n`, read(root, PAGE_SAMPLE));
    // a copy that already equals its story is not a change
    const same = project({ page: `<main data-ds="DS-PAGE@1">\n${BTN_DEFAULT.replace('>Go', ' data-ds-state="default">Go')}\n</main>\n`, screen: '<p>x</p>\n' });
    eq('UI-WEB-155 a copy equal to its replacement counts as unchanged', 'ui-web-embed: OK (0 refreshed, 1 unchanged)', (await exec(same, [])).lines.join('|'));
    eq('UI-WEB-155 no temporary file is left beside a sample', '[]', JSON.stringify(fs.readdirSync(path.join(root, ...`${PAGE}/design/samples`.split('/'))).filter((n) => n.endsWith('.tmp'))));
  }

  // ---- UI-WEB-156: the cleanup module, the Angular one included -----------------------------------------------------------------------------
  {
    const raw = '<button data-ds="DS-BTN@2" class="btn" ng-reflect-label="Go" _ngcontent-ng-c12="" data-story-state="x"><!--container-->Go</button>';
    const dirty = { 'btn--default': { markup: raw } };
    const noKey = project({ stories: dirty });
    await exec(noKey, []);
    check('UI-WEB-156 with no key the serialization is used as it is', read(noKey, PAGE_SAMPLE).includes('ng-reflect-label="Go" _ngcontent-ng-c12="" data-story-state="x" data-ds-state="default"><!--container-->Go</button>'), read(noKey, PAGE_SAMPLE));
    const ang = project({ stories: dirty, layer: true, config: { embedCleanup: '.claude/stack/angular/tooling/angular-embed-cleanup.cjs' } });
    const r = await exec(ang, []);
    eq('UI-ANG-79 UI-WEB-156 the key set to the module of the Angular layer cleans the copy', 0, r.code);
    check('UI-ANG-79 the copy has no leftover of the story and every other byte of the story', read(ang, PAGE_SAMPLE).includes('  <button data-ds="DS-BTN@2" class="btn" data-ds-state="default">Go</button>\n'), read(ang, PAGE_SAMPLE));
    const custom = project({ config: { embedCleanup: 'tools/up.cjs' } });
    put(custom, 'tools/up.cjs', "exports.cleanEmbeddedMarkup = (m) => m.replace('>Go<', '>CLEANED<');\n");
    await exec(custom, []);
    check('UI-WEB-156 the function of the module is applied to the story markup of each copy', read(custom, PAGE_SAMPLE).includes('>CLEANED</button>') && !read(custom, SCREEN_SAMPLE).includes('>Go<'), read(custom, PAGE_SAMPLE));
    const bad = project({ config: { embedCleanup: 'tools/odd.cjs' } });
    put(bad, 'tools/odd.cjs', 'exports.cleanEmbeddedMarkup = () => 42;\n');
    eq('UI-WEB-153 UI-WEB-156 a function that returns no text fails the copy', true, (await exec(bad, [])).lines.some((l) => l.startsWith('EMBED-CLEAN-FAILED ')));
    // a ui-web config accepts the key (UI-WEB-3)
    const cfgRoot = tmp('ui-web-cfg');
    eq('UI-WEB-3 the key embedCleanup is absent by default', null, loadConfig(cfgRoot).embedCleanup);
    put(cfgRoot, '.claude/ui-web.json', { embedCleanup: '.claude/stack/angular/tooling/angular-embed-cleanup.cjs' });
    eq('UI-WEB-3 the key embedCleanup is a repo-root-relative path', '.claude/stack/angular/tooling/angular-embed-cleanup.cjs', loadConfig(cfgRoot).embedCleanup);
    for (const [label, value] of [['a number', 5], ['an empty string', ''], ['an absolute path', '/etc/x.cjs'], ['a path outside the repository', '../x.cjs'], ['a backslash path', 'a\\b.cjs']]) {
      put(cfgRoot, '.claude/ui-web.json', { embedCleanup: value });
      let msg = null;
      try { loadConfig(cfgRoot); } catch (e) { if (!(e instanceof ConfigError)) throw e; msg = e.message; }
      check(`UI-WEB-3 embedCleanup ${label} is a usage error naming the key`, msg !== null && msg.includes('"embedCleanup"'), msg);
    }
  }

  // ---- UI-WEB-158: the live state of the form controls is written as attributes, on a copy ---------------------------------------------------
  {
    class Node {
      constructor(tag, props, children) {
        this.tagName = tag.toUpperCase();
        this.attrs = new Map(Object.entries((props && props.attrs) || {}));
        this.type = props && props.type; this.value = props && props.value; this.checked = !!(props && props.checked); this.selected = !!(props && props.selected);
        this.children = children || []; this.text = '';
      }
      cloneNode() { const c = new Node(this.tagName, null, this.children.map((k) => k.cloneNode())); c.attrs = new Map(this.attrs); c.value = this.value; return c; }
      querySelectorAll() { return this.children.flatMap((k) => [k, ...k.querySelectorAll()]); }
      setAttribute(n, v) { this.attrs.set(n, v); }
      removeAttribute(n) { this.attrs.delete(n); }
      hasAttribute(n) { return this.attrs.has(n); }
      set textContent(v) { this.text = v; }
      get outerHTML() { const a = [...this.attrs].map(([k, v]) => ` ${k}="${v}"`).join(''); return `<${this.tagName.toLowerCase()}${a}>${this.text}${this.children.map((k) => k.outerHTML).join('')}</${this.tagName.toLowerCase()}>`; }
    }
    const el = (tag, props, kids) => new Node(tag, props, kids);
    const root = el('div', {}, [
      el('input', { type: 'text', value: 'typed' }),
      el('input', { type: 'text', value: '' }),
      el('input', { type: 'text', value: '', attrs: { value: 'stale' } }),
      el('input', { type: 'file', value: 'C:\\fakepath\\x' }),
      el('input', { type: 'checkbox', value: 'on', checked: true }),
      el('input', { type: 'checkbox', value: 'on', checked: false, attrs: { checked: '' } }),
      el('input', { type: 'radio', value: 'r', checked: true }),
      el('textarea', { value: 'a\nb' }),
      el('select', {}, [el('option', { selected: true }), el('option', { selected: false, attrs: { selected: '' } })]),
    ]);
    eq('UI-WEB-158 the markup of the clone: a typed input has value, an empty one with no attribute has none, an empty one with the attribute has it emptied, a file input is left alone, a checked checkbox or radio has checked and no value, an unchecked one loses it, a textarea has its value as text, an option has selected exactly when selected',
      '<div><input value="typed"></input><input></input><input value=""></input><input></input><input checked=""></input><input></input><input checked=""></input><textarea>a\nb</textarea><select><option selected=""></option><option></option></select></div>',
      serializeWithFormState(root));
    eq('UI-WEB-158 the live element is never changed', true, !root.children[0].attrs.has('value') && root.children[2].attrs.get('value') === 'stale' && root.children[5].attrs.has('checked') && root.children[7].text === '');
    const alone = el('input', { type: 'text', value: 'x' });
    eq('UI-WEB-158 an input that is the root itself is serialized with its state', '<input value="x"></input>', serializeWithFormState(alone));
  }

  // ---- UI-WEB-159: an extension ----------------------------------------------------------------------------------------------------------------
  {
    const page = [
      '<main data-ds="DS-PAGE@1">',
      '  <button data-ds="DS-BTN@1" data-ds-state="hover" data-ds-change="adds an icon | removes a label" class="ext">A</button>',
      '  <button data-ds="DS-BTN@1" data-ds-change="adds an icon" class="ext2">B</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="hover" data-ds-change=" | " class="blank">C</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="hover" data-ds-change="" class="empty">D</button>',
      '</main>',
      '',
    ].join('\n');
    const root = project({ page, screen: '<p>x</p>\n' });
    const r = await exec(root, []);
    const text = read(root, PAGE_SAMPLE);
    eq('UI-WEB-159 a copy with a non-empty data-ds-change is reported on a non-failing line, with or without a state', `EMBED-EXTENSION ${PAGE_SAMPLE}:2 DS-BTN|EMBED-EXTENSION ${PAGE_SAMPLE}:3 DS-BTN|ui-web-embed: OK (2 refreshed, 2 unchanged)`, r.lines.join('|'));
    eq('UI-WEB-159 the line is not a finding: exit 0', 0, r.code);
    check('UI-WEB-159 an extension is left as written, with its state and its change', text.includes('<button data-ds="DS-BTN@1" data-ds-state="hover" data-ds-change="adds an icon | removes a label" class="ext">A</button>') && text.includes('<button data-ds="DS-BTN@1" data-ds-change="adds an icon" class="ext2">B</button>'), text);
    check('UI-WEB-159 a data-ds-change with no change in it is no extension: the copy is replaced', !text.includes('class="blank"') && !text.includes('class="empty"') && text.split('btn-hover').length === 3, text);
  }

  // ---- UI-WEB-160: --adopt-state --------------------------------------------------------------------------------------------------------------
  {
    const page = [
      '<main data-ds="DS-PAGE@1">',
      '  <button data-ds="DS-BTN@1" class="btn">Go</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="" class="btn">Go</button>',
      '  <button data-ds="DS-BTN@1" class="btn btn-hover">Go</button>',
      '  <button data-ds="DS-BTN@1" class="btn  btn-other">Go</button>',
      '  <button data-ds="DS-BTN@1" data-ds-change="adds" class="btn">Go</button>',
      '  <button data-ds="DS-BTN@1" data-ds-state="hover" class="stays">Go</button>',
      '</main>',
      '',
    ].join('\n');
    const root = project({ page, screen: '<p>x</p>\n' });
    const r = await exec(root, ['--adopt-state']);
    const text = read(root, PAGE_SAMPLE);
    eq('UI-WEB-160 a stateless copy that equals exactly one state story, the version of data-ds aside, gets data-ds-state; an empty data-ds-state is replaced', true, text.includes('<button data-ds="DS-BTN@1" class="btn" data-ds-state="default">Go</button>') && text.includes('<button data-ds="DS-BTN@1" data-ds-state="default" class="btn">Go</button>'));
    check('UI-WEB-160 a copy that equals two state stories stays', text.includes('<button data-ds="DS-BTN@1" class="btn btn-hover">Go</button>'), text);
    check('UI-WEB-160 a copy that equals none stays, a nearest match is never taken', text.includes('<button data-ds="DS-BTN@1" class="btn  btn-other">Go</button>'), text);
    eq('UI-WEB-160 the copies that stay are EMBED-NO-STATE; an extension and a copy with a state are not findings', `EMBED-EXTENSION ${PAGE_SAMPLE}:6 DS-BTN|EMBED-NO-STATE ${PAGE_SAMPLE}:4 DS-BTN|EMBED-NO-STATE ${PAGE_SAMPLE}:5 DS-BTN`, r.lines.join('|'));
    eq('UI-WEB-160 with a finding the exit is 1', 1, r.code);
    check('UI-WEB-160 a copy with a state and an extension are not touched', text.includes('data-ds-state="hover" class="stays">Go</button>') && text.includes('data-ds-change="adds" class="btn">Go</button>'), text);
    eq('UI-WEB-160 a run with the option writes only data-ds-state attributes and replaces no copy', page.split('\n').map((l, n) => (n === 1 ? l.replace('class="btn">Go', 'class="btn" data-ds-state="default">Go') : n === 2 ? l.replace('data-ds-state=""', 'data-ds-state="default"') : l)).join('\n'), text);
    // all adopted: the OK line counts the adoptions
    const ok = project({ page: '<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@2" class="btn">Go</button>\n  <button data-ds="DS-BTN@1" data-ds-state="hover">K</button>\n</main>\n', screen: '<p>x</p>\n' });
    const okRun = await exec(ok, ['--adopt-state']);
    eq('UI-WEB-160 the output with no finding is the count of adoptions and of unchanged copies', 'ui-web-embed: OK (1 adopted, 1 unchanged)', okRun.lines.join('|'));
    eq('UI-WEB-160 a later run without the option refreshes the copies', 'ui-web-embed: OK (1 refreshed, 1 unchanged)', (await exec(ok, [])).lines.join('|'));
    // the copy is cleaned as written, the stories as the cleanup returns them
    const ang = project({ layer: true, config: { embedCleanup: '.claude/stack/angular/tooling/angular-embed-cleanup.cjs' }, stories: { 'btn--default': { markup: '<button data-ds="DS-BTN@2" class="btn" ng-reflect-x="1"><!--c-->Go</button>' } }, page: '<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@1" class="btn" ng-reflect-x="2">Go</button>\n</main>\n', screen: '<p>x</p>\n' });
    eq('UI-WEB-160 UI-WEB-156 the markup of the copy and of each story go through the cleanup before the comparison', 'ui-web-embed: OK (1 adopted, 0 unchanged)', (await exec(ang, ['--adopt-state'])).lines.join('|'));
    eq('UI-WEB-160 --only limits the adoption', 'ui-web-embed: OK (0 adopted, 0 unchanged)', (await exec(project({ page: '<main data-ds="DS-PAGE@1"><button data-ds="DS-BTN@1" class="btn">Go</button></main>\n', screen: '<p>x</p>\n' }), ['--adopt-state', '--only', 'DS-PAGE'])).lines.join('|'));
  }

  // ---- UI-WEB-153, UI-WEB-155, UI-WEB-156: what the command cannot vouch for is a finding and never a write -----------------------------
  {
    const one = '<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@1" data-ds-state="default" class="old">Go</button>\n</main>\n';
    // the result of the cleanup module must be exactly one element tagged with the ID of the story
    for (const [label, body] of [
      ['two siblings', "m + m"],
      ['an element with no data-ds tag', "'<button class=\"btn\">Go</button>'"],
      ['the element wrapped in a text node', "'x' + m + 'y'"],
      ['the element with a comment before it', "'<!--c-->' + m"],
      ['an element tagged with another ID', "m.replace('DS-BTN@2', 'DS-CARD@1')"],
      ['an element that is never closed', "m.replace('</button>', '')"],
    ]) {
      const root = project({ page: one, screen: '<p>x</p>\n', config: { embedCleanup: 'tools/c.cjs' } });
      put(root, 'tools/c.cjs', `exports.cleanEmbeddedMarkup = (m) => ${body};\n`);
      const r = await exec(root, []);
      eq(`UI-WEB-156 UI-WEB-153 a cleanup that returns ${label} is EMBED-CLEAN-FAILED`, `1 EMBED-CLEAN-FAILED ${PAGE_SAMPLE}:2 DS-BTN default`, `${r.code} ${r.lines.join('|')}`);
      eq(`UI-WEB-155 and the copy stays untouched (${label})`, one, read(root, PAGE_SAMPLE));
    }
    const wrap = project({ page: one, screen: '<p>x</p>\n', layer: true, config: { embedCleanup: '.claude/stack/angular/tooling/angular-embed-cleanup.cjs' }, stories: { 'btn--default': { markup: '<button data-ds="DS-BTN@2" data-story-wrapper="">Go</button>' } } });
    const w = await exec(wrap, []);
    eq('UI-ANG-78 UI-WEB-156 a story whose root carries data-story-wrapper unwraps to no element: EMBED-CLEAN-FAILED, copy untouched', `1 EMBED-CLEAN-FAILED ${PAGE_SAMPLE}:2 DS-BTN default|${one}`, `${w.code} ${w.lines.join('|')}|${read(wrap, PAGE_SAMPLE)}`);

    // `/>` on a non-void element is no empty element
    const selfClosed = '<main data-ds="DS-PAGE@1">\n  <div data-ds="DS-BTN@1" data-ds-state="default"/>inner</div>\n</main>\n';
    const sc = project({ page: selfClosed, screen: '<p>x</p>\n' });
    const scr = await exec(sc, []);
    eq('UI-WEB-153 a copy written self-closing on a non-void element is EMBED-UNPARSABLE, never cut short', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, `${scr.code} ${scr.lines.join('|')}`);
    eq('UI-WEB-155 and the sample is byte for byte unchanged', selfClosed, read(sc, PAGE_SAMPLE));
    const shifted = '<main data-ds="DS-PAGE@1">\n  <div class="x"/>\n  <button data-ds="DS-BTN@1" data-ds-state="default">Go</button>\n</main>\n';
    const sh = project({ page: shifted, screen: '<p>x</p>\n' });
    eq('UI-WEB-153 a self-closed non-void element near a copy leaves the nesting uncertain: EMBED-UNPARSABLE, bytes unchanged', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}|${shifted}`, `${(await exec(sh, [])).code} EMBED-UNPARSABLE ${PAGE_SAMPLE}|${read(sh, PAGE_SAMPLE)}`);
    const svg = project({ page: '<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@1" data-ds-state="default"><svg><path d="M0"/></svg>Go</button>\n</main>\n', screen: '<p>x</p>\n' });
    eq('UI-WEB-153 a self-closed element of foreign content (svg) inside a copy still parses and the copy is refreshed', 'ui-web-embed: OK (1 refreshed, 0 unchanged)', (await exec(svg, [])).lines.join('|'));
    const voidCopy = project({ page: '<main data-ds="DS-PAGE@1">\n  <p>a<br/>b</p>\n  <button data-ds="DS-BTN@1" data-ds-state="default">Go</button>\n</main>\n', screen: '<p>x</p>\n' });
    eq('UI-WEB-153 a self-closed void element (br) outside a copy is read as before', 'ui-web-embed: OK (1 refreshed, 0 unchanged)', (await exec(voidCopy, [])).lines.join('|'));

    // a file that is not valid UTF-8 would not come back byte for byte
    const legacy = Buffer.concat([Buffer.from('<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@1" data-ds-state="default">'), Buffer.from([0xe9]), Buffer.from('</button>\n</main>\n')]);
    const lg = project({ page: legacy, screen: '<p>x</p>\n' });
    const lgr = await exec(lg, []);
    eq('UI-WEB-153 a sample that is not valid UTF-8 is EMBED-UNPARSABLE', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, `${lgr.code} ${lgr.lines.join('|')}`);
    eq('UI-WEB-155 and is byte for byte identical afterwards', true, legacy.equals(fs.readFileSync(path.join(lg, ...PAGE_SAMPLE.split('/')))));

    // --adopt-state: a state story that cannot be compared makes the copy undecidable
    const copy = '<main data-ds="DS-PAGE@1">\n  <button data-ds="DS-BTN@1" class="btn">Go</button>\n</main>\n';
    const undec = project({ page: copy, screen: '<p>x</p>\n', config: { embedCleanup: 'tools/c.cjs' }, stories: { 'btn--hover': { markup: '<button data-ds="DS-BTN@2" class="btn btn-hover">BOOM</button>' } } });
    put(undec, 'tools/c.cjs', "exports.cleanEmbeddedMarkup = (m) => { if (m.includes('BOOM')) throw new Error('no'); return m; };\n");
    const ur = await exec(undec, ['--adopt-state']);
    eq('UI-WEB-160 a copy that equals one state story stays EMBED-NO-STATE when the cleanup of another state story fails', `1 EMBED-NO-STATE ${PAGE_SAMPLE}:2 DS-BTN`, `${ur.code} ${ur.lines.join('|')}`);
    eq('UI-WEB-160 and nothing is written', copy, read(undec, PAGE_SAMPLE));
    const noRoot = project({ page: copy, screen: '<p>x</p>\n', stories: { 'btn--focus': { markup: null } } });
    const nr = await exec(noRoot, ['--adopt-state']);
    eq('UI-WEB-160 the same when another state story has no root', `1 EMBED-NO-STATE ${PAGE_SAMPLE}:2 DS-BTN|${copy}`, `${nr.code} ${nr.lines.join('|')}|${read(noRoot, PAGE_SAMPLE)}`);
  }

  // ---- UI-ANG-77, UI-ANG-78: the cleanup module of the Angular layer ------------------------------------------------------------------------
  {
    const c = cleanEmbeddedMarkup;
    eq('UI-ANG-77 a comment node goes, the rest stays', '<div class="a">x<b>y</b></div>', c('<div class="a"><!-- container -->x<!--ng-container--><b>y</b></div>'));
    eq('UI-ANG-77 ng-reflect-*, _ngcontent-*, _nghost-* and ng-version go with the white space before them', '<div  class="a"   id=x>', c('<div  class="a" ng-reflect-label="L" _ngcontent-ng-c1=""   id=x _nghost-ng-c2="" ng-version="19.0.0">'));
    eq('UI-ANG-77 an attribute of another name stays, even one that starts alike', '<i ng-reflect="1" ng-versions="2" _ngcontents="3" data-story="4" data-storybook="5"></i>', c('<i ng-reflect="1" ng-versions="2" _ngcontents="3" data-story="4" data-storybook="5"></i>'));
    eq('UI-ANG-77 the data-ds tag, classes, static attributes and form-control attributes stay byte for byte', '<input data-ds="DS-X@3" class="a  b" type=\'text\' value="x>y" checked disabled/>', c('<input data-ds="DS-X@3" class="a  b" type=\'text\' value="x>y" checked disabled/>'));
    eq('UI-ANG-77 markup with nothing to remove is returned as it was', '<p>a &amp; b\n<br>c</p>', c('<p>a &amp; b\n<br>c</p>'));
    eq('UI-ANG-77 the text of a script or a style is not read as markup', '<style>a::before{content:"<!-- x -->"}</style>', c('<style>a::before{content:"<!-- x -->"}</style>'));
    eq('UI-ANG-78 an attribute that starts with data-story- goes', '<div class="a">t</div>', c('<div data-story-state="open" class="a" data-story-x>t</div>'));
    eq('UI-ANG-78 an element with data-story-wrapper is replaced by its content, nested wrappers too', '<div data-ds="DS-X@1"><p>a</p><p>b</p></div>', c('<div data-ds="DS-X@1"><section data-story-wrapper="" class="w"><div data-story-wrapper><p>a</p></div><p>b</p></section></div>'));
    eq('UI-ANG-78 only the marked element is unwrapped: a same-named element inside stays', '<div><div>in</div></div>', c('<div><div data-story-wrapper><div>in</div></div></div>'));
    eq('UI-ANG-78 a helper element that is not marked stays', '<div><span class="helper">x</span></div>', c('<div><span class="helper">x</span></div>'));
    let thrown = null;
    try { c(5); } catch (e) { thrown = e; }
    check('UI-ANG-77 markup that is not a string is a TypeError naming the contract', thrown instanceof TypeError && thrown.message.includes('string'), String(thrown));
  }

  // ---- UI-WEB-161 to UI-WEB-164, UI-WEB-166, UI-WEB-169: the check ------------------------------------------------------------------------------
  {
    const checkExec = (root, args, deps) => exec(root, args, deps, 'check');
    const summary = (r) => `${r.code} ${r.lines.join('|')}`;
    // Every file under `root` with its modification time and bytes: a run that writes anything, even the same bytes, changes it.
    const tree = (root) => {
      const out = [];
      const walk = (dir, rel) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
          const p = rel === '' ? e.name : `${rel}/${e.name}`;
          if (e.isDirectory()) walk(path.join(dir, e.name), p);
          else out.push(`${p}:${fs.statSync(path.join(dir, e.name)).mtimeMs}:${fs.readFileSync(path.join(dir, e.name)).toString('base64')}`);
        }
      };
      walk(root, '');
      return out.sort().join('\n');
    };
    const pageOf = (...copies) => ['<main data-ds="DS-PAGE@1">', ...copies.map((c) => `  ${c}`), '</main>', ''].join('\n');
    const oldBtn = (tag, state) => `<button data-ds="${tag}" data-ds-state="${state}" class="btn-old">Go</button>`;

    // UI-WEB-161, UI-WEB-162: a drifted copy is one finding line, exit 1, and no file changes; after refresh the same project is clean.
    const root = project();
    const was = tree(root);
    const r = await checkExec(root, []);
    eq('UI-WEB-162 UI-WEB-161 every copy that refresh would rewrite is one EMBED-DRIFT line naming the file, the line, the element and the state, sorted by text; the extension line is no failure, and no OK line follows a finding', [
      `EMBED-DRIFT ${SCREEN_SAMPLE}:2 DS-BTN hover`,
      `EMBED-DRIFT ${PAGE_SAMPLE}:4 DS-BTN default`,
      `EMBED-DRIFT ${PAGE_SAMPLE}:5 DS-BTN hover`,
      `EMBED-EXTENSION ${PAGE_SAMPLE}:6 DS-BTN`,
    ].join('|'), r.lines.join('|'));
    eq('UI-WEB-162 a finding is exit 1', 1, r.code);
    eq('UI-WEB-169 the check writes no file: the whole tree is as it was, modification times included', was, tree(root));
    eq('UI-WEB-170 UI-WEB-161 the copies check reports are exactly the ones refresh rewrites', 'ui-web-embed: OK (3 refreshed, 1 unchanged)', (await exec(root, [])).lines.pop());
    const after = await checkExec(root, []);
    eq('UI-WEB-170 UI-WEB-161 after refresh the same project is clean: the extension line, then the OK line with the copies compared and the unmarked ones', `0 EMBED-EXTENSION ${PAGE_SAMPLE}:6 DS-BTN|ui-web-embed: OK (3 checked, 0 unmarked)`, summary(after));

    // exactly one drifted copy is exactly one finding
    const single = (copy) => project({ page: pageOf(copy), screen: '<p>x</p>\n' });
    eq('UI-WEB-161 one drifted copy is exactly one finding and exit 1', `1 EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN default`, summary(await checkExec(single(oldBtn('DS-BTN@1', 'default')), [])));
    // any byte is drift, the data-ds tag included; byte equality is clean
    eq('UI-WEB-161 a copy equal to the story but for the version of its data-ds tag is drift', `1 EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN default`, summary(await checkExec(single('<button data-ds="DS-BTN@1" class="btn" data-ds-state="default">Go</button>'), [])));
    eq('UI-WEB-161 a difference of one byte (a space in the class) is drift', `1 EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN default`, summary(await checkExec(single('<button data-ds="DS-BTN@2" class="btn " data-ds-state="default">Go</button>'), [])));
    eq('UI-WEB-161 a byte-equal copy is clean', '0 ui-web-embed: OK (1 checked, 0 unmarked)', summary(await checkExec(single('<button data-ds="DS-BTN@2" class="btn" data-ds-state="default">Go</button>'), [])));
    eq('UI-WEB-170 UI-WEB-161 a copy that equals the story of another state of its element is drift for the state it names', `1 EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN default`, summary(await checkExec(single(BTN_HOVER.replace('>Go', ' data-ds-state="default">Go')), [])));
    eq('UI-WEB-170 UI-WEB-161 the story of the element a sample belongs to is never opened', false, fake.opened.includes('page--default'));

    // UI-WEB-162: only a copy that names a state is judged; the others are counted and print no line
    const unmarkedPage = pageOf(
      '<button data-ds="DS-BTN@1" class="old">no state</button>',
      '<button data-ds="DS-BTN@1" data-ds-state="  " class="old">blank state</button>',
      '<button data-ds="DS-BTN@1" data-ds-state="" class="old">empty state</button>',
      BTN_DEFAULT.replace('>Go', ' data-ds-state="default">Go'),
    );
    eq('UI-WEB-171 UI-WEB-162 a copy with no state, a blank one and an empty one are skipped: no line, no EMBED-NO-STATE, and the OK line counts them', '0 ui-web-embed: OK (1 checked, 3 unmarked)', summary(await checkExec(project({ page: unmarkedPage, screen: '<p>x</p>\n' }), [])));
    eq('UI-WEB-162 the same copies are EMBED-NO-STATE under refresh', 3, (await exec(project({ page: unmarkedPage, screen: '<p>x</p>\n' }), [])).lines.filter((l) => l.startsWith('EMBED-NO-STATE')).length);

    // UI-WEB-162: the other findings of refresh, for a copy that names a state, in the same shape
    const bigPage = pageOf(
      '<button data-ds="DS-BTN@1">no state</button>',
      '<button data-ds="DS-BTN@1" data-ds-state="  ">blank state</button>',
      '<button data-ds="DS-BTN@1" data-ds-state="ghost">no story</button>',
      '<button data-ds="DS-BTN@1" data-ds-state="twice">two stories</button>',
      '<button data-ds="DS-BTN@1" data-ds-state="void">no root</button>',
      '<div data-ds="DS-CARD@1" data-ds-state="default"><button data-ds="DS-BTN@1">inside the card</button></div>',
      '<button data-ds="DS-BTN@1" data-ds-state="boom">fails to clean</button>',
      '<button data-ds="DS-BTN@1" data-ds-state="default" class="old">drifted</button>',
    );
    const bigRoot = project({
      page: bigPage,
      screen: '<div><button data-ds="DS-BTN@1" data-ds-state="default">never closed</div>\n',
      config: { embedCleanup: 'tools/clean.cjs' },
      stories: {
        'btn--twice-a': { state: 'twice', markup: BTN_DEFAULT },
        'btn--twice-b': { state: 'twice', markup: BTN_DEFAULT },
        'btn--void': { state: 'void', markup: null },
        'btn--boom': { state: 'boom', markup: '<button data-ds="DS-BTN@2">BOOM</button>' },
      },
    });
    put(bigRoot, 'tools/clean.cjs', "exports.cleanEmbeddedMarkup = (m) => { if (m.includes('BOOM')) throw new Error('cannot clean'); return m; };\n");
    eq('UI-WEB-171 UI-WEB-162 the findings of refresh are printed for the same causes and in the same shape, sorted, and a copy with no state prints none; a marked copy with no usable story is still a finding', `1 ${[
      `EMBED-AMBIGUOUS-STORY ${PAGE_SAMPLE}:5 DS-BTN twice`,
      `EMBED-CLEAN-FAILED ${PAGE_SAMPLE}:8 DS-BTN boom`,
      `EMBED-DRIFT ${PAGE_SAMPLE}:9 DS-BTN default`,
      `EMBED-MISSING-STORY ${PAGE_SAMPLE}:4 DS-BTN ghost`,
      `EMBED-MISSING-STORY ${PAGE_SAMPLE}:7 DS-CARD default`,
      `EMBED-NO-ROOT ${PAGE_SAMPLE}:6 DS-BTN void`,
      `EMBED-UNPARSABLE ${SCREEN_SAMPLE}`,
    ].join('|')}`, summary(await checkExec(bigRoot, [])));

    // UI-WEB-163: --elements
    const list = (ids) => { const f = path.join(tmp('ui-web-embed-list'), 'elements.txt'); fs.writeFileSync(f, ids); return f; };
    const sel = project();
    eq('UI-WEB-163 the copies of a listed element are judged in every sample (the page and the screen), and its own sample is not', `1 ${[`EMBED-DRIFT ${SCREEN_SAMPLE}:2 DS-BTN hover`, `EMBED-DRIFT ${PAGE_SAMPLE}:4 DS-BTN default`, `EMBED-DRIFT ${PAGE_SAMPLE}:5 DS-BTN hover`, `EMBED-EXTENSION ${PAGE_SAMPLE}:6 DS-BTN`].join('|')}`, summary(await checkExec(sel, ['--elements', list('DS-BTN\n\nDS-BTN\n')])));
    eq('UI-WEB-163 the copies of an element that is not listed are not judged and not counted', '0 ui-web-embed: OK (0 checked, 0 unmarked)', summary(await checkExec(sel, ['--elements', list('DS-PAGE\n')])));
    eq('UI-WEB-163 and no story of it is opened', 0, fake.opened.length);
    eq('UI-WEB-163 --only narrows the listed copies further', `1 ${[`EMBED-DRIFT ${SCREEN_SAMPLE}:2 DS-BTN hover`, `EMBED-DRIFT ${PAGE_SAMPLE}:5 DS-BTN hover`].join('|')}`, summary(await checkExec(sel, ['--elements', list('DS-BTN\n'), '--only', 'DS-BTN:hover'])));
    eq('UI-WEB-163 without --elements every copy in every sample is judged', 3, (await checkExec(sel, [])).lines.filter((l) => l.startsWith('EMBED-DRIFT')).length);
    const unknown = await checkExec(sel, ['--elements', list('DS-NOPE\n')]);
    eq('UI-WEB-163 an ID that is no palette element is exit 2 naming it', true, unknown.code === 2 && unknown.error.includes('DS-NOPE'));
    eq('UI-WEB-162 an unreadable --elements file is exit 2', 2, (await checkExec(sel, ['--elements', path.join(sel, 'nope.txt')])).code);
    eq('UI-WEB-162 a line that is no element ID in the file is exit 2', 2, (await checkExec(sel, ['--elements', list('not an id\n')])).code);

    // UI-WEB-164: DEBT-EMBED-DRIFT
    const debtProject = (...copies) => project({ page: pageOf(...copies), screen: '<p>x</p>\n', btnVersion: 2 });
    eq('UI-WEB-164 without --release a drift of a copy tagged with an older plain-integer version is the non-failing DEBT-EMBED-DRIFT line; a drift of a copy tagged with the current version is EMBED-DRIFT, and fails', `1 DEBT-EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN@1 default, current version is 2|EMBED-DRIFT ${PAGE_SAMPLE}:3 DS-BTN hover`, summary(await checkExec(debtProject(oldBtn('DS-BTN@1', 'default'), oldBtn('DS-BTN@2', 'hover')), [])));
    const onlyDebt = debtProject(oldBtn('DS-BTN@1', 'default'));
    eq('UI-WEB-164 a run with only debt lines prints them, then the OK line, and exits 0', `0 DEBT-EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN@1 default, current version is 2|ui-web-embed: OK (1 checked, 0 unmarked)`, summary(await checkExec(onlyDebt, [])));
    eq('UI-WEB-164 with --release the same drift fails as EMBED-DRIFT', `1 EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN default`, summary(await checkExec(onlyDebt, ['--release'])));
    for (const [label, tag] of [['no version', 'DS-BTN'], ['a version that is not a plain integer', 'DS-BTN@1.5'], ['a leading zero', 'DS-BTN@01'], ['a newer version', 'DS-BTN@3']]) {
      eq(`UI-WEB-164 a drifted copy tagged with ${label} is a failing EMBED-DRIFT`, `1 EMBED-DRIFT ${PAGE_SAMPLE}:2 DS-BTN default`, summary(await checkExec(debtProject(oldBtn(tag, 'default')), [])));
    }

    // UI-WEB-166: a run with no marked copy in scope starts no browser and reads no Storybook; a story is opened once
    const noBrowser = project({ page: pageOf('<button data-ds="DS-BTN@1">x</button>'), screen: '<p>x</p>\n' });
    fs.rmSync(path.join(noBrowser, 'storybook-static'), { recursive: true });
    eq('UI-WEB-166 UI-WEB-172 with no marked copy in scope no browser is started and no Storybook is read', '0 ui-web-embed: OK (0 checked, 0 unmarked)', summary(await checkExec(noBrowser, [], { renderer: { create() { throw new Error('a browser was started'); } } })));
    await checkExec(project(), []);
    eq('UI-WEB-166 the stories of the copied element are opened once each, and no other', 'btn--default btn--focus btn--hover btn--plain', [...fake.opened].sort().join(' '));

    // UI-WEB-172: a file with no data-ds-state is not judged whatever its shape or encoding; one with it that cannot be read is EMBED-UNPARSABLE
    const unjudged = [
      ['an unmarked self-closing copy', '<main data-ds="DS-PAGE@1"><div data-ds="DS-BTN@1" /></main>\n'],
      ['an unmarked copy that is never closed', '<main data-ds="DS-PAGE@1"><button data-ds="DS-BTN@1">x</main>\n'],
      ['an unmarked copy next to an element with no end tag', '<main data-ds="DS-PAGE@1"><ul><li>a<li>b</ul><button data-ds="DS-BTN@1">x</button></main>\n'],
      ['an unmarked sample that is not valid UTF-8', Buffer.concat([Buffer.from('<main data-ds="DS-PAGE@1"><button data-ds="DS-BTN@1">'), Buffer.from([0xff, 0xfe]), Buffer.from('</button></main>\n')])],
    ];
    for (const [label, content] of unjudged) {
      const u = project({ page: '<main data-ds="DS-PAGE@1">x</main>\n', screen: '<p>x</p>\n' });
      put(u, PAGE_SAMPLE, content);
      eq(`UI-WEB-172 ${label}: no line, no EMBED-UNPARSABLE, no count, exit 0`, '0 ui-web-embed: OK (0 checked, 0 unmarked)', summary(await checkExec(u, [])));
      eq(`UI-WEB-172 ${label}: refresh still refuses it where it must write`, true, (await exec(u, [])).lines.includes('EMBED-UNPARSABLE ' + PAGE_SAMPLE));
    }
    const markedBad = project({ page: Buffer.concat([Buffer.from('<main data-ds="DS-PAGE@1"><button data-ds="DS-BTN@1" data-ds-state="default">'), Buffer.from([0xff]), Buffer.from('</button></main>\n')]), screen: '<p>x</p>\n' });
    eq('UI-WEB-172 a file that contains data-ds-state and is not valid UTF-8 is EMBED-UNPARSABLE, exit 1', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, summary(await checkExec(markedBad, [])));
    const markedOpen = project({ page: '<main data-ds="DS-PAGE@1"><ul><li>a</ul><button data-ds="DS-BTN@1" data-ds-state="default">x</button></main>\n', screen: '<p>x</p>\n' });
    eq('UI-WEB-172 a file that contains data-ds-state and has an element with no end tag is EMBED-UNPARSABLE, exit 1', `1 EMBED-UNPARSABLE ${PAGE_SAMPLE}`, summary(await checkExec(markedOpen, [])));

    // UI-WEB-169 and UI-WEB-162: the command line
    const cl = project();
    const checkCli = (args) => run(SCRIPT, ['check', '--root', cl, ...args]);
    for (const [label, args] of [['--adopt-state', ['--adopt-state']], ['an unknown option', ['--nope']], ['--elements with no value', ['--elements']], ['an unreadable --elements file', ['--elements', path.join(cl, 'nope.txt')]], ['--only with an element the palette does not have', ['--only', 'DS-NOPE']]]) {
      const x = checkCli(args);
      eq(`UI-WEB-169 UI-WEB-162 ${label} is exit 2`, 2, x.status);
      check(`UI-WEB-162 ${label}: one message line on standard error, nothing on standard output`, x.stdout === '' && x.stderr.trim().split('\n').length === 1 && x.stderr.startsWith('ui-web-embed: '), x.stderr);
    }
    fs.rmSync(path.join(cl, 'storybook-static'), { recursive: true });
    eq('UI-WEB-162 exit 2 is decided before anything is read from Storybook (an unreadable list, with no build at all)', 2, checkCli(['--elements', path.join(cl, 'nope.txt')]).status);
    eq('UI-WEB-162 a marked copy and no built Storybook is exit 1', 1, checkCli([]).status);
    eq('UI-WEB-169 --elements is no option of refresh', 2, run(SCRIPT, ['refresh', '--root', cl, '--elements', 'x']).status);
    eq('UI-WEB-169 --release is no option of refresh', 2, run(SCRIPT, ['refresh', '--root', cl, '--release']).status);
    const noCopy = project({ page: pageOf('<button data-ds="DS-BTN@1">x</button>'), screen: '<p>x</p>\n' });
    fs.rmSync(path.join(noCopy, 'storybook-static'), { recursive: true });
    const quiet = run(SCRIPT, ['check', '--root', noCopy]);
    eq('UI-WEB-162 the command line prints the lines of the run, one per line, and exits 0 on no finding', '0 ui-web-embed: OK (0 checked, 0 unmarked)\n', `${quiet.status} ${quiet.stdout}`);
  }

  // ---- UI-ANG-79, UI-DSG-60: the text the roles read ------------------------------------------------------------------------------------------
  {
    const angReadme = fs.readFileSync(path.join(fx.repo, 'stack', 'angular', 'README.md'), 'utf8');
    check('UI-ANG-79 the README of the Angular layer tells the consumer to set embedCleanup to the module of the layer', angReadme.includes('`embedCleanup`') && angReadme.includes('`.claude/stack/angular/tooling/angular-embed-cleanup.cjs`') && angReadme.includes('.claude/ui-web.json'));
    check('UI-ANG-79 the module the README names exists', fs.existsSync(path.join(fx.repo, 'stack', 'angular', 'tooling', 'angular-embed-cleanup.cjs')));
    const layer = JSON.parse(fs.readFileSync(path.join(fx.repo, 'stack', 'angular', 'layer.json'), 'utf8'));
    const ci = fs.readdirSync(path.join(fx.repo, 'stack', 'angular', 'ci')).map((f) => fs.readFileSync(path.join(fx.repo, 'stack', 'angular', 'ci', f), 'utf8')).join('\n');
    check('UI-ANG-79 the layer ships no job for the refresh and its job angular-structure does not read the key', !ci.includes('ui-web-embed') && !ci.includes('embedCleanup') && !JSON.stringify(layer).includes('ui-web-embed'));
    const style = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'style.md'), 'utf8');
    const index = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'index.md'), 'utf8');
    const section = style.slice(style.indexOf('<!-- id: embedded -->'));
    check('UI-DSG-60 the index routes the designer to the file with the section', /\| designer \| style\.md \|[^\n]*style\.md#embedded/.test(index) && style.includes('<!-- id: embedded -->'));
    check('UI-DSG-60 the text names the command as the way to refresh the copies after an element changes', section.includes('ui-web-embed.cjs refresh') && section.includes('instead of editing each sample by hand'));
    check('UI-DSG-60 it tells the Designer to write data-ds-state on every copy it authors', section.includes('Write `data-ds-state="<state>"`') && section.includes('every copy you author'));
    check('UI-DSG-60 it tells the Designer to run --adopt-state once on samples that carry none', section.includes('`refresh --adopt-state` once'));
    check('UI-DSG-60 it tells the Designer never to take the markup of a sample\'s own element from its own story', section.includes('Never take the markup of a sample\'s own element from the story of that element'));
    check('UI-DSG-61 the text names the command check as the one that reports, without writing, the copies refresh would rewrite, to run where Storybook is built before a sample is committed', section.includes('ui-web-embed.cjs` check') === false && section.includes('ui-web-embed.cjs check') && section.includes('which copies `refresh` would rewrite') && section.includes('writes nothing') && section.includes('before you commit a sample'));
    check('UI-DSG-61 it says the screenshot job runs it, that an EMBED-DRIFT fails the job and a DEBT-EMBED-DRIFT only the release run', section.includes('The screenshot job runs it too') && section.includes('an `EMBED-DRIFT` fails the job') && section.includes('`DEBT-EMBED-DRIFT') && section.includes('fails it only in the release run'));
    check('UI-DSG-61 it says refresh and a commit clear them, and that a copy with no data-ds-state is not judged', section.includes('Running `refresh` and committing the result clears both') && section.includes('A copy with no `data-ds-state` is not judged by `check`'));
    const webReadme = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'README.md'), 'utf8');
    check('UI-WEB-165 the README of the layer says no job runs refresh and that the screenshot job runs check before compare', webReadme.includes('no job runs `refresh`') && webReadme.includes('The job `ui-web-screenshots` runs it after the Storybook build and before `compare`') && !webReadme.includes('no job of the layer runs it'));
    check('UI-WEB-166 the README names the phase line', webReadme.includes('phase embed-check <N>s'));
    const fragment = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-web', 'ci', 'ui-web-screenshots.yml'), 'utf8');
    check('UI-WEB-165 the CI fragment says the job runs the check before compare', fragment.includes('ui-web-embed.cjs check') && fragment.includes('and then `compare`'));
    const adoption = fs.readFileSync(path.join(fx.repo, 'adoption', 'v2.45.0.md'), 'utf8');
    check('UI-WEB-165 the adoption notes name the check, the unmarked copies, the adopt-state consequence and the debt line', adoption.includes('## #1218') && adoption.includes('is not judged') && adoption.includes('refresh --adopt-state') && adoption.includes('DEBT-EMBED-DRIFT'));
  }

  finish('ui-web-embed refresh and check (copies from the story of their element, state naming, findings, drift and debt lines, --elements, exit codes, write rules, cleanup module, form state, extensions, adopt-state), angular-embed-cleanup, embedCleanup config key');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });

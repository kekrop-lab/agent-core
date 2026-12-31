// The cases of tests/ui-web-shot-job.test.sh: the screenshot job with its store. The job script of stack/ui-web is RUN in a fixture
// repository with the real engine and the real caching renderer, the browser-free renderer of tests/lib/fake-renderer.cjs behind it,
// stand-ins for npm and the Storybook build, and a local server that plays the GitLab API and hands out, as the artifact of an earlier
// run, the output directory that run really wrote. The wrapper is also called directly for what the engine cannot be made to do.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const fx = require('./ui-web-fixture.cjs');
const { put, tmp, reached } = require('./ui-assert.cjs');
const { wrap } = require('../../stack/ui-web/tooling/ui-web-shot-cache.cjs');
const store = require('../../stack/ui-web/tooling/ui-web-shot-store.cjs');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');

const FAKE = path.join(__dirname, 'fake-renderer.cjs');
// The same pictures behind a delay of each call that depends on $UI_LIST_SEED, with calls that fail ($UI_LIST_FAIL) and a log of every
// call started ($UI_LIST_LOG).
const LIST = path.join(__dirname, 'fake-list-renderer.cjs');
const failures = [];
let count = 0;
async function check(name, fn) {
  count++;
  try { await fn(); } catch (e) { failures.push(`FAIL [${name}] ${String(e.stack).split('\n').slice(0, 12).join('\n')}`); }
}

// ---- an artifact archive of an output directory
function crc32(buf) {
  let crc = 0xffffffff;
  for (const byte of buf) {
    let c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, data] of Object.entries(files)) {
    const packed = zlib.deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(8, 10); head.writeUInt32LE(crc32(data), 16); head.writeUInt32LE(packed.length, 20);
    head.writeUInt32LE(data.length, 24); head.writeUInt16LE(nameBuf.length, 28); head.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    central.push(head, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}
function filesOf(dir) {
  const out = {};
  const walk = (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) walk(child); else out[child] = fs.readFileSync(path.join(dir, child));
    }
  };
  walk('');
  return out;
}
const artifact = (files) => zip(Object.fromEntries(Object.entries(files).map(([k, v]) => [`ui-web-screenshots/${k}`, v])));
const withoutStore = (files) => Object.fromEntries(Object.entries(files).filter(([k]) => !k.startsWith('store/')).map(([k, v]) => [k, v.toString('base64')]));

// ---- the API: `jobs` newest first, each {id, status, zip}
const api = { jobs: [], log: [] };
function serve() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    api.log.push(url.pathname);
    const send = (status, body) => { res.writeHead(status); res.end(body); };
    let m;
    if (url.pathname.endsWith('/pipelines')) return send(200, JSON.stringify(url.searchParams.get('source') ? [] : api.jobs.map((j) => ({ id: j.id }))));
    if ((m = /\/pipelines\/(\d+)\/jobs$/.exec(url.pathname))) {
      return send(200, JSON.stringify(api.jobs.filter((j) => j.id === Number(m[1])).map((j) => ({ id: j.id, name: 'ui-web-screenshots', status: j.status || 'success', artifacts: [{ file_type: 'archive' }] }))));
    }
    if ((m = /\/jobs\/(\d+)\/artifacts(\/ui-web-screenshots\/store\/store\.json)?$/.exec(url.pathname))) {
      const job = api.jobs.find((j) => j.id === Number(m[1]));
      if (!job || !job.zip || (m[2] && !job.stored)) return send(404, '{}');
      return send(200, m[2] ? '{}' : job.zip);
    }
    return send(404, '{}');
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---- the fixture: the palette of the screenshot cases, a screen, and a Storybook the keys can read
const SCREEN = 'src/features/profile/screens/home';
const EMPTY = { instances: [], drift: JSON.stringify({ blocks: [], scrollWidth: 0, clientWidth: 0 }) };
function jobProject() {
  const root = fx.project({ layer: true });
  fx.storybook(root, {});
  put(root, `${SCREEN}/design/samples/default.html`, `<p></p><!--drift ${JSON.stringify(EMPTY)}-->`);
  put(root, `${SCREEN}/design/home.json`, { level: 'screen', route: '/home', layout: 'main', builtFrom: ['DS-BTN'], states: [{ name: 'default', sample: `${SCREEN}/design/samples/default.html` }] });
  put(root, `${SCREEN}/home.stories.tsx`, 'export default {};\n');
  put(root, 'storybook-static/home--default.story.json', { ds: null, screen: SCREEN, state: 'default', color: '1,2,3', geometry: EMPTY });
  const index = JSON.parse(fs.readFileSync(path.join(root, 'storybook-static/index.json'), 'utf8'));
  index.entries['home--default'] = { type: 'story', id: 'home--default', name: 'home', title: 'home', importPath: `./${SCREEN}/home.stories.tsx` };
  put(root, 'storybook-static/index.json', index);
  put(root, '.storybook/main.js', "export default { stories: ['../src/**/*.stories.@(ts|tsx)'], framework: '@storybook/react-vite' };\n");
  put(root, 'package.json', { devDependencies: { '@storybook/react-vite': '1' } });
  put(root, 'package-lock.json', '{}');
  put(root, 'node_modules/storybook/package.json', '{}');
  // The stand-in throws the BrowserError of the source tree; the job runs the vendored copy, which must be the one that fails.
  const driver = JSON.stringify(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  put(root, '.claude/stack/ui-web/tooling/ui-web-renderer.cjs', `if (process.env.UI_LIST_SEED) require(${driver}).BrowserError = require('../../ui/tooling/ui-browser.cjs').BrowserError;\nconst renderer = require(process.env.UI_LIST_SEED ? ${JSON.stringify(LIST)} : ${JSON.stringify(FAKE)});\n// The process ends with pictures in the store and no list of them, as one that is killed does.\nmodule.exports = process.env.UI_DIE ? { create: async (o) => Object.assign(await renderer.create(o), { close: async () => process.exit(7) }) } : renderer;\n`);
  fs.cpSync(path.join(root, 'storybook-static'), path.join(root, '.sb-template'), { recursive: true });
  fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
  put(root, '.gitignore', 'node_modules/\nstub.log\nfake.log\nlist.log\nstubs/\n');
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\nmkdir -p storybook-static\ncp -r .sb-template/. storybook-static/\n'
    + 'if [ -n "${BLOB_OUT:-}" ]; then head -c "$BLOB_OUT" /dev/zero > ui-web-screenshots/blob.bin; fi\n'
    + 'if [ -n "${BLOB_BUILD:-}" ]; then head -c "$BLOB_BUILD" /dev/zero > storybook-static/blob.bin; fi\n');
  const origin = tmp('ui-web-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  fx.git(root, 'init', '-q', '-b', 'main');
  fx.commitAll(root, 'base');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  // A token changes: every element and every screen is in the run.
  put(root, 'design/tokens/t.json', { a: { $value: '2' } });
  fx.commitAll(root, 'token');
  return root;
}

let server;
async function job(root, mode, env = {}, seed = 0) {
  for (const f of ['stub.log', 'fake.log', 'list.log']) fs.rmSync(path.join(root, f), { force: true });
  fs.rmSync(path.join(root, 'ui-web-screenshots'), { recursive: true, force: true });
  fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
  if (seed > 0) put(root, 'ui-web-screenshots/seed.bin', Buffer.alloc(seed));
  const bin = path.join(tmp('ui-web-shot-stubs'), 'bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\necho "npm $*" >> "$STUB_LOG"\n', { mode: 0o755 });
  // The standard build command, so the keys stay narrow (UI-WEB-636).
  fs.writeFileSync(path.join(bin, 'npx'), '#!/bin/sh\nsh tools/build.sh\n', { mode: 0o755 });
  api.log = [];
  const child = cp.spawn('sh', ['.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh', mode], {
    cwd: root,
    env: {
      ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: path.join(root, 'stub.log'), UI_WEB_FAKE_LOG: path.join(root, 'fake.log'),
      UI_WEB_STORYBOOK_BUILD: '', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main', UI_WEB_IMAGE: 'r/agent-core-ui-web:v1.64.1-3', CI_JOB_IMAGE: '',
      CI_JOB_TOKEN: 't', CI_PROJECT_ID: '7', CI_JOB_ID: '999999', CI_DEFAULT_BRANCH: 'main', CI_MERGE_REQUEST_REF_PATH: 'refs/merge-requests/1/head',
      AGENT_CORE_CI_SERVER_URL: `http://127.0.0.1:${server.address().port}`, UI_WEB_SCREENSHOTS_STORE: '', ...env,
    },
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (c) => { stdout += c; });
  child.stderr.on('data', (c) => { stderr += c; });
  const status = await new Promise((resolve) => child.on('close', resolve));
  const read = (f) => (fs.existsSync(path.join(root, f)) ? fs.readFileSync(path.join(root, f), 'utf8').trim().split('\n') : []);
  const out = path.join(root, 'ui-web-screenshots');
  const files = fs.existsSync(out) ? filesOf(out) : {};
  return {
    status, stdout, stderr, files,
    findings: stdout.split('\n').filter((l) => !/^ui-web-screenshots: (?:phase|nothing to render|the run installs)|^ui-web-embed:/.test(l)).join('\n').trim(),
    built: read('stub.log').includes('built'), installed: read('stub.log').some((l) => l.startsWith('npm')),
    started: read('fake.log').some((l) => l.startsWith('viewport')),
    renders: read('fake.log').filter((l) => /^(?:sample|story|screenStory|sampleSnapshot) /.test(l)).sort(),
    storeLines: stderr.split('\n').filter((l) => l.startsWith('ui-web-screenshots: store:')),
    // What the run says besides the findings and the store: the message of a failed run.
    // The line of a story lookup opened one by one is left out: a run that takes the kept list looks nothing up.
    errors: stderr.split('\n').filter((l) => l !== '' && !/^ui-web-screenshots: (?:store:|phase|the run installs|nothing to render|slow story lookup)|^ui-affected|^reason:|^and \d+ more/.test(l)),
    calls: read('list.log').flatMap((l) => JSON.parse(l).calls),
  };
}
const runOf = (id, result, status = 'success') => ({ id, status, stored: Boolean(result.files['store/store.json']), zip: artifact(result.files) });
const same = (a, b, why) => {
  assert.strictEqual(a.status, b.status, `${why}: exit ${a.status} ${b.status}\n${a.stderr}`);
  assert.strictEqual(a.findings, b.findings, `${why}: findings`);
  assert.deepStrictEqual(withoutStore(a.files), withoutStore(b.files), `${why}: files`);
};
const line = (r, part) => assert.ok(r.storeLines.some((l) => l.includes(part)), `no line with ${JSON.stringify(part)} in\n${r.stderr}`);
const commit = (root, message) => fx.commitAll(root, message);

async function jobCases() {
  const root = jobProject();
  let plain;
  let first;
  await check('UI-WEB-650 UI-WEB-655 with no store every picture is rendered, the reason is in the log, and a store is published', async () => {
    plain = await job(root, 'mr', { UI_WEB_SCREENSHOTS_STORE: 'off' });
    line(plain, 'UI_WEB_SCREENSHOTS_STORE is off');
    api.jobs = [];
    first = await job(root, 'mr');
    assert.strictEqual(first.status, 1, first.stderr);
    assert.ok(first.installed && first.built && first.started);
    assert.ok(first.renders.length > 5, first.renders.join());
    line(first, 'no store was used: no earlier run');
    line(first, 'published');
    assert.ok(first.files['store/store.json']);
    same(first, plain, 'a run that found no store');
  });

  await check('UI-WEB-643 UI-WEB-647 UI-WEB-653 UI-WEB-654 the next run of a red run renders nothing, installs nothing and judges the same', async () => {
    api.jobs = [runOf(10, first, 'failed')];
    const again = await job(root, 'mr');
    assert.ok(!again.installed && !again.built && !again.started, `${again.installed} ${again.built} ${again.started}\n${again.stdout}\n${again.stderr}`);
    assert.deepStrictEqual(again.renders, []);
    assert.ok(again.stderr.includes('nothing to render'), again.stderr);
    line(again, '0 pictures rendered');
    line(again, 'from pipeline 10 of the merge request');
    same(again, first, 'the run that took everything');
    assert.ok(!Object.keys(again.files).some((f) => f.startsWith('.trial')));
    // The store a run took from is published again, and serves the run after it.
    api.jobs = [runOf(11, again)];
    same(await job(root, 'mr'), first, 'the third run');
  });

  await check('UI-WEB-643 a committed baseline renders nothing and is judged: a right one passes, a wrong one is a MISMATCH', async () => {
    const dir = path.join(root, 'src/ui/base/controls/lone/design/baselines');
    api.jobs = [runOf(10, first)];
    put(root, 'src/ui/base/controls/lone/design/baselines/default.png', first.files['DS-LONE/default.png']);
    commit(root, 'a right baseline');
    const right = await job(root, 'mr');
    assert.ok(!right.started, right.stderr);
    assert.ok(!right.findings.includes('DS-LONE default'), right.findings);
    fs.writeFileSync(path.join(dir, 'default.png'), encodeRgba(4, 4, Buffer.alloc(64, 3)));
    commit(root, 'a wrong baseline');
    const wrong = await job(root, 'mr');
    assert.ok(!wrong.started, wrong.stderr);
    assert.ok(wrong.findings.includes('STALE-BASELINE DS-LONE default'), wrong.findings);
    same(wrong, await job(root, 'mr', { UI_WEB_SCREENSHOTS_STORE: 'off' }), 'with a baseline');
    fs.rmSync(dir, { recursive: true });
    commit(root, 'no baseline');
  });

  await check('UI-WEB-643 one changed sample renders that sample alone, in any count of workers, and the output is that of a run with no store', async () => {
    put(root, 'src/ui/base/controls/btn/design/samples/hover.html', '<!doctype html><div data-ds="DS-BTN@1" data-fake="9,9,9">hover</div>\n');
    commit(root, 'one sample');
    api.jobs = [runOf(10, first)];
    const none = await job(root, 'mr', { UI_WEB_SCREENSHOTS_STORE: 'off' });
    for (const workers of ['1', '8']) {
      const r = await job(root, 'mr', { UI_RENDER_WORKERS: workers });
      assert.ok(r.installed && r.built && r.started, r.stderr);
      assert.deepStrictEqual(r.renders, ['sample hover.html DS-BTN'], `${workers} workers`);
      assert.ok(r.stderr.includes('a picture has to be rendered'), r.stderr);
      line(r, '1 pictures rendered');
      same(r, none, `${workers} workers`);
    }
    put(root, 'src/ui/base/controls/btn/design/samples/hover.html', '<!doctype html><p>outside</p><div data-ds="DS-BTN@1" data-fake="200,0,0">hover</div>\n');
    commit(root, 'back');
  });

  await check('UI-WEB-649 UI-WEB-650 a store of another version and one that is damaged render everything and say why', async () => {
    const files = { ...first.files, 'store/store.json': Buffer.from(first.files['store/store.json'].toString().replace('ui-web-shot-store/1', 'ui-web-shot-store/9')) };
    api.jobs = [{ id: 10, stored: true, zip: artifact(files) }];
    const old = await job(root, 'mr');
    line(old, 'another format');
    assert.deepStrictEqual(old.renders, first.renders);
    same(old, first, 'another version');
    api.jobs = [{ id: 10, stored: true, zip: Buffer.from('this is not an archive at all, but long enough') }];
    const broken = await job(root, 'mr');
    line(broken, 'no end record');
    same(broken, first, 'a damaged archive');
  });

  await check('UI-WEB-649 pictures that turn out damaged when they are read are rendered', async () => {
    const files = Object.fromEntries(Object.entries(first.files).map(([k, v]) => [k, k.endsWith('.png') ? Buffer.from('damaged') : v]));
    api.jobs = [{ id: 10, stored: true, zip: artifact(files) }];
    const r = await job(root, 'mr');
    assert.ok(r.started && r.built, r.stderr);
    line(r, 'taken from pipeline 10');
    same(r, first, 'damaged pictures');
  });

  // Kept and fresh pictures answer the one list of render jobs in any order.
  const listRun = (workers, seed, fail) => ({ UI_RENDER_WORKERS: String(workers), UI_LIST_SEED: String(seed), UI_LIST_LOG: path.join(root, 'list.log'), UI_LIST_FAIL: fail ? JSON.stringify(fail) : '' });
  const failing = [
    ['nothing fails', null, 0, 'MISSING-BASELINE DS-BTN hover'],
    ['a sample fails', { 'sample DS-CARD default.html': 5 }, 1, 'the call sample DS-CARD default.html failed'],
    ['a story fails', { 'story btn--hover': 5 }, 1, 'the call story btn--hover failed'],
    ['a screen story fails', { 'screen home--default 640': 5 }, 0, 'SAMPLE-DRIFT'],
  ];
  for (const [name, fail, , mark] of failing) {
    await check(`UI-WEB-643 UI-WEB-644 UI-WEB-647 ${name}: 1, 2, 4 and 8 workers give the output, files and exit code of a run with no store, and render no picture twice`, async () => {
      api.jobs = [];
      const reference = await job(root, 'mr', { ...listRun(1, 0, fail), UI_WEB_SCREENSHOTS_STORE: 'off' });
      assert.ok(`${reference.findings}\n${reference.errors.join('\n')}`.includes(mark), `${reference.findings}\n${reference.stderr}`);
      // The store of a run with the same failure holds what that run rendered; with no failure every other picture of it is damaged.
      const earlier = await job(root, 'mr', listRun(4, 7, fail));
      assert.ok(earlier.files['store/store.json'], earlier.stderr);
      let n = 0;
      const held = fail ? earlier.files : Object.fromEntries(Object.entries(earlier.files).map(([k, v]) => [k, k.endsWith('.png') && n++ % 2 === 0 ? Buffer.from('damaged') : v]));
      api.jobs = [{ id: 40, stored: true, zip: artifact(held) }];
      for (const workers of [1, 2, 4, 8]) {
        const r = await job(root, 'mr', listRun(workers, workers * 13, fail));
        same(r, reference, `${workers} workers`);
        assert.deepStrictEqual(r.errors, reference.errors, `${workers} workers`);
        assert.deepStrictEqual(r.calls, [...new Set(r.calls)], `${workers} workers render a picture twice`);
        const took = r.storeLines.join('\n').match(/(\d+) pictures rendered, (\d+) taken/);
        assert.ok(took !== null && Number(took[2]) > 0, `${workers} workers took nothing:\n${r.stderr}`);
      }
    });
  }

  await check('UI-WEB-646 a cancelled run that published no store is passed over', async () => {
    api.jobs = [{ id: 12, status: 'canceled', stored: false, zip: artifact({ 'select.txt': Buffer.from('x') }) }, runOf(10, first)];
    const r = await job(root, 'mr');
    line(r, 'from pipeline 10');
    assert.ok(!r.started, r.stderr);
  });

  await check('UI-WEB-651 off renders everything and publishes, and another value is a usage error before the install', async () => {
    api.jobs = [runOf(10, first)];
    const off = await job(root, 'mr', { UI_WEB_SCREENSHOTS_STORE: 'off' });
    assert.deepStrictEqual(off.renders, first.renders);
    assert.ok(off.files['store/store.json']);
    assert.deepStrictEqual(api.log, []);
    const bad = await job(root, 'mr', { UI_WEB_SCREENSHOTS_STORE: 'no' });
    assert.strictEqual(bad.status, 2, bad.stderr);
    assert.ok(bad.stderr.includes('UI_WEB_SCREENSHOTS_STORE') && !bad.installed && !bad.built && !bad.started, bad.stderr);
  });

  await check('UI-WEB-651 the release run reads no store and publishes none, the push reads none and publishes one', async () => {
    api.jobs = [runOf(10, first)];
    const release = await job(root, 'full');
    assert.ok(release.installed && release.built && release.started);
    assert.deepStrictEqual(api.log, []);
    assert.ok(!Object.keys(release.files).some((f) => f.startsWith('store/')));
    line(release, 'the release run');
    const push = await job(root, 'push', { CI_MERGE_REQUEST_REF_PATH: '' });
    assert.ok(push.installed && push.built && push.started);
    assert.deepStrictEqual(api.log, []);
    assert.ok(push.files['store/store.json']);
    line(push, 'a push to the default branch renders everything');
    // What the push published serves a merge request run.
    api.jobs = [runOf(30, push)];
    const served = await job(root, 'mr');
    assert.ok(!served.started, served.stderr);
    same(served, first, 'the store of a push');
  });

  await check('UI-WEB-652 the on-demand run asks for no store, publishes none and renders what it names', async () => {
    api.jobs = [runOf(10, first)];
    const r = await job(root, 'ondemand', { UI_WEB_ONDEMAND_ELEMENTS: 'DS-BTN' });
    assert.ok(r.installed && r.built && r.started, r.stderr);
    assert.ok(r.renders.some((l) => l.startsWith('sample default.html DS-BTN')), r.renders.join());
    assert.deepStrictEqual(api.log, []);
    assert.deepStrictEqual(r.storeLines, []);
    assert.ok(!Object.keys(r.files).some((f) => f.startsWith('store/')));
    const native = fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots.cjs'), 'utf8')
      + fs.readFileSync(path.join(fx.repo, 'stack', 'ui-react-native', 'tooling', 'ui-rn-screenshots-job.sh'), 'utf8');
    assert.ok(!/ui-web-shot|--store/.test(native), 'the React Native job names no store');
  });

  await check('UI-WEB-653 a new stories file, or a changed one, installs and builds', async () => {
    api.jobs = [runOf(10, first)];
    put(root, 'src/btn/more.stories.tsx', 'export default {};\n');
    commit(root, 'more stories');
    const added = await job(root, 'mr');
    assert.ok(added.installed && added.built, added.stdout);
    assert.ok(added.stderr.includes('the set of stories files changed'), added.stderr);
    fs.rmSync(path.join(root, 'src/btn/more.stories.tsx'));
    put(root, 'src/btn/btn.stories.tsx', '// implements DS-BTN@1\nexport default { x: 1 };\n');
    commit(root, 'a changed story');
    const changed = await job(root, 'mr');
    assert.ok(changed.built && changed.stderr.includes('btn.stories.tsx'), changed.stderr);
    assert.deepStrictEqual(changed.renders, ['story btn--default', 'story btn--hover', 'story btn--other']);
  });
}

// ---- the limit of the artifact
const MB = 1048576;
const published = (root, dir) => (fs.existsSync(path.join(root, dir)) ? Object.values(filesOf(path.join(root, dir))).reduce((n, b) => n + b.length, 0) : 0);
const whole = (root) => published(root, 'ui-web-screenshots') + published(root, 'storybook-static');
const entriesOf = (r) => JSON.parse(r.files['store/store.json'].toString('utf8')).entries;
const limitLines = (r) => r.storeLines.filter((l) => l.includes('UI_WEB_ARTIFACT_LIMIT_MB'));

async function limitCases() {
  const root = jobProject();
  const push = () => ({ CI_MERGE_REQUEST_REF_PATH: '' });
  api.jobs = [];
  const first = await job(root, 'mr');
  const firstBytes = whole(root);
  const pushed = await job(root, 'push', push());
  const pushedBytes = whole(root);

  await check('UI-WEB-681 UI-WEB-682 UI-WEB-684 a merge request run over the default limit of 90 MB publishes under it, says so and judges as ever', async () => {
    api.jobs = [];
    const at = await job(root, 'mr', { BLOB_OUT: String(90 * MB - firstBytes) });
    assert.deepStrictEqual([whole(root), limitLines(at)], [90 * MB, []]);
    const over = await job(root, 'mr', { BLOB_OUT: String(90 * MB - firstBytes + 1) });
    assert.ok(whole(root) <= 90 * MB, String(whole(root)));
    assert.deepStrictEqual([over.status, over.findings], [first.status, first.findings]);
    assert.strictEqual(over.files['blob.bin'].length, 90 * MB - firstBytes + 1, 'nothing else is removed');
    const lost = entriesOf(first).length - entriesOf(over).length;
    assert.ok(lost > 0 && entriesOf(over).length > 0, `${lost} of ${entriesOf(first).length}`);
    assert.deepStrictEqual(limitLines(over), [`ui-web-screenshots: store: ${lost} entries left out to keep the artifact within the limit of 90 MB (UI_WEB_ARTIFACT_LIMIT_MB)`]);
    line(over, `published ${entriesOf(over).length} entries`);

    // The next run renders what was left out and nothing else.
    api.jobs = [runOf(40, over)];
    const next = await job(root, 'mr');
    const gone = entriesOf(first).map((e) => e.id).filter((id) => !entriesOf(over).some((e) => e.id === id));
    assert.strictEqual(next.renders.length, gone.length, `${next.renders.join()} for ${gone.join()}`);
    assert.strictEqual(entriesOf(next).length, entriesOf(first).length);
    assert.deepStrictEqual([next.status, next.findings, limitLines(next)], [first.status, first.findings, []]);

    api.jobs = [];
    const raised = await job(root, 'mr', { BLOB_OUT: String(90 * MB - firstBytes + 1), UI_WEB_ARTIFACT_LIMIT_MB: '91' });
    assert.deepStrictEqual([entriesOf(raised).length, limitLines(raised)], [entriesOf(first).length, []]);
  });

  await check('UI-WEB-681 a push to the default branch counts the Storybook build it publishes, a merge request and a release run do not', async () => {
    api.jobs = [];
    const over = await job(root, 'push', { ...push(), BLOB_BUILD: String(90 * MB - pushedBytes + 1) });
    assert.ok(fs.existsSync(path.join(root, 'storybook-static', 'blob.bin')), 'the build is published');
    assert.ok(whole(root) <= 90 * MB, String(whole(root)));
    assert.ok(entriesOf(over).length < entriesOf(pushed).length && limitLines(over).length === 1, over.stderr);
    assert.deepStrictEqual([over.status, over.findings], [pushed.status, pushed.findings]);
    const merge = await job(root, 'mr', { BLOB_BUILD: String(91 * MB) });
    assert.deepStrictEqual([entriesOf(merge).length, limitLines(merge), fs.existsSync(path.join(root, 'storybook-static'))], [entriesOf(first).length, [], false]);
  });

  await check('UI-WEB-681 UI-WEB-684 other files alone over the limit: an empty store, the same findings and exit code', async () => {
    api.jobs = [];
    const over = await job(root, 'push', { ...push(), BLOB_BUILD: String(2 * MB), UI_WEB_ARTIFACT_LIMIT_MB: '1' });
    assert.deepStrictEqual(entriesOf(over), []);
    assert.deepStrictEqual(Object.keys(over.files).filter((f) => f.startsWith('store/')), ['store/store.json']);
    assert.ok(limitLines(over)[0].includes('the files besides the store alone exceed the limit of 1 MB'), over.stderr);
    same(over, pushed, 'as a run with no store');
  });

  await check('UI-WEB-681 a run that takes everything counts the files of the output directory above the try', async () => {
    api.jobs = [runOf(10, first)];
    const r = await job(root, 'mr', { UI_WEB_ARTIFACT_LIMIT_MB: '1' }, MB);
    assert.ok(!r.started && r.stderr.includes('nothing to render'), r.stderr);
    assert.deepStrictEqual(entriesOf(r), []);
    assert.strictEqual(r.files['seed.bin'].length, MB);
    assert.ok(limitLines(r).length === 1, r.stderr);
  });

  await check('UI-WEB-681 a run that dies before its store has a list publishes no picture of it', async () => {
    api.jobs = [];
    const dead = await job(root, 'mr', { UI_DIE: '1' });
    assert.strictEqual(dead.status, 7, dead.stderr);
    assert.ok(dead.renders.length > 0);
    assert.deepStrictEqual(Object.keys(dead.files).filter((f) => f.startsWith('store') || f.startsWith('.trial')), []);
  });

  await check('UI-WEB-682 another value of UI_WEB_ARTIFACT_LIMIT_MB is exit 2 naming it, before the install, in every mode that publishes', async () => {
    for (const mode of ['mr', 'push', 'full']) {
      const bad = await job(root, mode, { UI_WEB_ARTIFACT_LIMIT_MB: '1025' });
      assert.strictEqual(bad.status, 2, `${mode}: ${bad.stderr}`);
      assert.ok(bad.stderr.includes('UI_WEB_ARTIFACT_LIMIT_MB') && !bad.installed && !bad.built && !bad.started, `${mode}: ${bad.stderr}`);
    }
  });
}

// ---- the wrapper called directly
const picture = (n) => encodeRgba(2, 2, Buffer.alloc(16, n));
async function wrapperCases() {
  const root = jobProject();
  const sample = path.join(root, 'src/ui/base/controls/btn/design/samples/default.html');
  let calls = [];
  let created = 0;
  let behave = () => {};
  const real = {
    create: () => {
      created++;
      const call = async (name, report, value) => {
        calls.push(name);
        await new Promise((resolve) => setTimeout(resolve, 10));
        if (report) behave(report);
        return value;
      };
      return {
        sample: (file, id, o) => call(`sample ${id}`, o.report, picture(1)),
        story: (storyId, o) => call(`story ${storyId}`, o.report, { ds: 'DS-BTN', screen: null, state: 'default', png: picture(2), geometry: { a: 1 } }),
        screenStory: () => Promise.reject(new Error('no')),
        close: async () => {},
      };
    },
  };
  fs.cpSync(path.join(root, '.sb-template'), path.join(root, 'storybook-static'), { recursive: true });
  const options = { root, storybookDir: path.join(root, 'storybook-static') };
  const through = async (from, use, extra = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-wrap-'));
    const out = path.join(dir, 'out');
    fs.writeFileSync(path.join(dir, 'from.json'), JSON.stringify(from === null ? { reason: 'none' } : { from: { pipeline: 1, where: 'the merge request' }, archive: from }));
    calls = [];
    created = 0;
    const renderer = await wrap(real, { out, store: 'read', storeDir: dir, ...extra }).create(options);
    const results = await use(renderer);
    await renderer.close();
    const archive = path.join(dir, 'a.zip');
    fs.writeFileSync(archive, artifact(filesOf(out)));
    return { results, archive, out };
  };
  const both = (r) => Promise.all([r.sample(sample, 'DS-BTN', {}), r.sample(sample, 'DS-BTN', {}), r.story('btn--default'), r.story('btn--default')]);
  const entries = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'store/store.json'), 'utf8')).entries.map((e) => e.id.split(':')[0]).sort();

  await check('UI-WEB-631 two jobs for the same picture render once, and a second run takes both with no renderer', async () => {
    const a = await through(null, both);
    assert.deepStrictEqual(calls.sort(), ['sample DS-BTN', 'story btn--default']);
    assert.strictEqual(a.results[0], a.results[1]);
    assert.deepStrictEqual(entries(a.out), ['sample', 'story']);
    const b = await through(a.archive, both);
    assert.deepStrictEqual(calls, []);
    assert.strictEqual(created, 0);
    assert.deepStrictEqual(b.results[0], a.results[0]);
    assert.deepStrictEqual(b.results[2], a.results[2]);
    assert.deepStrictEqual(entries(b.out), ['sample', 'story']);
  });

  await check('UI-WEB-648 an entry the run did not ask for is not published again', async () => {
    const a = await through(null, both);
    const b = await through(a.archive, (r) => r.sample(sample, 'DS-BTN', {}));
    assert.deepStrictEqual(entries(b.out), ['sample']);
  });

  const unkept = [
    ['a settle that gave up', (r) => { r.unsettled = true; }],
    ['a request beyond the checkout', (r) => { r.outside = ['https://example.invalid/x.png']; }],
    ['a file outside the repository', (r) => { r.files = [path.join(os.tmpdir(), 'elsewhere.css')]; }],
    ['a file of the checkout that the key does not hold', (r) => { r.files = [path.join(root, 'README.md')]; }],
  ];
  for (const [name, change] of unkept) {
    await check(`UI-WEB-644 a render with ${name} is not kept, and the next run renders it again`, async () => {
      behave = change;
      const a = await through(null, (r) => r.sample(sample, 'DS-BTN', {}));
      behave = () => {};
      assert.deepStrictEqual(entries(a.out), []);
      await through(a.archive, (r) => r.sample(sample, 'DS-BTN', {}));
      assert.deepStrictEqual(calls, ['sample DS-BTN']);
    });
  }
  await check('UI-WEB-644 a file the key holds, and one of the installed packages, keep the render', async () => {
    behave = (r) => { r.files = [sample, path.join(root, 'design/tokens/t.json'), path.join(root, 'node_modules/x/y.css')]; r.outside = []; };
    const a = await through(null, (r) => r.sample(sample, 'DS-BTN', {}));
    behave = () => {};
    assert.deepStrictEqual(entries(a.out), ['sample']);
  });
  await check('UI-WEB-647 the renders after the stop of a run are taken out of the store, taken ones included, and no story list is published', async () => {
    const ask = async (r) => {
      const before = [];
      const after = [];
      await r.sample(sample, 'DS-BTN', { ids: before });
      await r.story('btn--default', { ids: after });
      r.forget(after);
      return { before, after };
    };
    const a = await through(null, ask);
    assert.strictEqual(a.results.after.length, 1);
    assert.deepStrictEqual(entries(a.out), ['sample']);
    assert.strictEqual(fs.readdirSync(path.join(a.out, 'store')).filter((f) => f.endsWith('.png')).length, 1, 'the picture of the story is gone');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(a.out, 'store/store.json'), 'utf8')).stories, null);
    const whole = await through(null, both);
    const taken = await through(whole.archive, ask);
    assert.deepStrictEqual(calls, []);
    assert.deepStrictEqual(entries(taken.out), ['sample']);
  });
  await check('UI-WEB-644 a failed render is not kept', async () => {
    const a = await through(null, (r) => assert.rejects(r.screenStory('home--default', 640)));
    assert.deepStrictEqual(entries(a.out), []);
  });
}

// ---- UI-WEB-673: what the wrapper holds. Every picture it is given or gives is watched with a weak reference; after a collection the ones
// still reachable are the ones something holds. The caller drops each at once, as the engine does when it has put it away on disk.
async function memoryCases() {
  require('v8').setFlagsFromString('--expose-gc');
  const collect = require('vm').runInNewContext('gc');
  const root = jobProject();
  fs.cpSync(path.join(root, '.sb-template'), path.join(root, 'storybook-static'), { recursive: true });
  const sample = path.join(root, 'src/ui/base/controls/btn/design/samples/default.html');
  const SIDE = 64;
  const noise = () => encodeRgba(SIDE, SIDE, require('crypto').randomBytes(SIDE * SIDE * 4));
  const PICTURES = 60;
  let watched = [];
  let held = 0;
  let renders = 0;
  const watch = (picture) => { watched.push(new WeakRef(picture)); return picture; };
  const measure = async () => {
    // A weak reference keeps its target until the running job ends.
    await new Promise((resolve) => setImmediate(resolve));
    collect();
    watched = watched.filter((ref) => ref.deref() !== undefined);
    held = Math.max(held, [...new Set(watched.map((ref) => ref.deref()))].reduce((sum, picture) => sum + picture.length, 0));
  };
  const real = { create: () => ({ sample: async () => { renders++; return watch(noise()); }, close: async () => {} }) };
  // Each id is a render of its own: the element ID is part of it.
  const run = async (from, ids, twice = false) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-shot-memory-'));
    const out = path.join(dir, 'out');
    fs.writeFileSync(path.join(dir, 'from.json'), JSON.stringify(from === null ? { reason: 'none' } : { from: { pipeline: 1, where: 'the merge request' }, archive: from }));
    const renderer = await wrap(real, { out, store: 'read', storeDir: dir }).create({ root, storybookDir: path.join(root, 'storybook-static') });
    watched = [];
    held = 0;
    renders = 0;
    const digests = [];
    for (const id of twice ? [...ids, ...ids] : ids) {
      digests.push(require('crypto').createHash('sha256').update(watch(await renderer.sample(sample, id, {}))).digest('hex'));
      await measure();
    }
    const stored = fs.existsSync(path.join(out, 'store')) ? fs.readdirSync(path.join(out, 'store')).filter((f) => f.endsWith('.png')).length : 0;
    await renderer.close();
    const archive = path.join(dir, 'a.zip');
    fs.writeFileSync(archive, artifact(filesOf(out)));
    return { archive, held, renders, digests, stored };
  };
  const ids = Array.from({ length: PICTURES }, (_, i) => `DS-${i}`);
  const one = noise().length;
  const bounded = (r, what) => assert.ok(r.held <= 3 * one, `${what}: ${Math.round(r.held / one)} pictures of ${PICTURES} are held`);
  let full;
  await check('UI-WEB-673 a run that renders all holds no picture it has given, and writes each into its store at once', async () => {
    full = await run(null, ids);
    assert.strictEqual(full.renders, PICTURES);
    assert.strictEqual(full.stored, PICTURES, 'in the store before the run ends');
    bounded(full, 'rendering');
  });
  await check('UI-WEB-673 a run that takes all holds none either', async () => {
    const r = await run(full.archive, ids);
    assert.strictEqual(r.renders, 0);
    assert.deepStrictEqual(r.digests, full.digests);
    bounded(r, 'taking');
  });
  await check('UI-WEB-673 a mixed run holds none, and a picture asked for again comes from disk, not from a second render', async () => {
    const mixed = ids.map((id, i) => (i % 2 === 0 ? id : `${id}-NEW`));
    const r = await run(full.archive, mixed, true);
    assert.strictEqual(r.renders, PICTURES / 2);
    assert.deepStrictEqual(r.digests.slice(PICTURES), r.digests.slice(0, PICTURES), 'the second ask gives the same picture');
    bounded(r, 'mixed');
  });
}

(async () => {
  server = await serve();
  try {
    await memoryCases();
    await wrapperCases();
    await jobCases();
    await limitCases();
  } finally {
    server.close();
  }
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    console.error(`ui-web-shot-job: ${failures.length} of ${count} cases failed`);
    process.exit(1);
  }
  // Every case ran: lift the guard of ui-assert.cjs, which fails a run that stops before its summary.
  reached();
  console.log(`OK: ui-web-shot-job — ${count} cases: the screenshot job with its store, and the caching renderer`);
})();

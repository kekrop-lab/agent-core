// tests/lib/ui-web-a11y-store-browser-cases.cjs — the cases of tests/ui-web-a11y-store-browser.test.sh (facts UI-WA-97, UI-WA-99, UI-WA-105,
// UI-WA-106): the real job script, the real `scan`, `self-test` and browser on a project whose application a small server serves from the
// tree; a local server plays the GitLab API and hands out, as the artifact of an earlier run, the output directory that run really wrote.
// Only what needs the whole job is here: what a change scans and what the other runs read are tests/ui-web-a11y-store.test.sh, the requests
// of a screen tests/ui-web-a11y-store-requests-browser.test.sh. npm and the Storybook build are stand-ins. CI-only, as the other browser cases.

'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');
const { check, put, tmp } = require('./ui-assert.cjs');
const F = require('./ui-web-a11y-store-fixture.cjs');
const { WEB, storybook, browserCases } = require('./ui-a11y-browser-harness.cjs');

const { fx, HOME } = F;
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
async function test(label, fn) {
  try { await fn(); check(label, true); } catch (e) { check(label, false, String(e.stack).split('\n').slice(0, 40).join('\n')); }
}

const page = (script, button) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>p</title></head><body><main><h1>Page</h1><p><button type="button">${button}</button></p></main>\n<script>${script}</script></body></html>\n`;

// `own` loads its own static file by a preload, a fetch and an XHR, and has a finding; the screens are linked to the screen `home`.
const PAGES = {
  clean: page('', 'Save'),
  own: page("fetch('/texts/en.json').then((r) => r.text()); const x = new XMLHttpRequest(); x.open('GET', '/texts/en.json'); x.send();", ''),
};

const SERVER = `
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = process.argv[2];
http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const send = (status, body, type) => { res.writeHead(status, { 'Content-Type': type || 'text/plain' }); res.end(body); };
  if (url === '/') return send(200, 'up');
  if (url === '/texts/en.json') return send(200, fs.readFileSync(path.join(root, 'src/i18n/en.json')), 'application/json');
  const file = path.join(root, 'app', url.slice(1));
  return fs.existsSync(file) ? send(200, fs.readFileSync(file), 'text/html') : send(404, '');
}).listen(Number(process.argv[3]), '127.0.0.1');
`;

const STORY_HTML = {
  'btn--default': '<div data-ds="DS-BTN@1"><button type="button">Go</button></div>',
  'btn--hover': '<div data-ds="DS-BTN@1"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="24" height="24"></div>',
  'card--default': '<div data-ds="DS-CARD@1"><button type="button">Open</button></div>',
  'card--mockup': '<p>mockup</p>',
};

function jobProject() {
  const screens = Object.keys(PAGES).map((id) => ({ id, path: `/${id}.html`, entities: [HOME] }));
  const root = F.project({ layer: true, screens });
  const sb = path.join(root, '.sb-template');
  put(sb, 'index.json', F.INDEX);
  put(sb, 'iframe.html', storybook(WEB, Object.fromEntries(Object.entries(F.STORIES).map(([id, s]) => [id, { ds: s.ds || '', state: s.state || '', html: STORY_HTML[id] }]))));
  for (const [id, html] of Object.entries(PAGES)) put(root, `app/${id}.html`, html);
  put(root, 'server.cjs', SERVER);
  put(root, 'tools/build.sh', '#!/bin/sh\necho built >> "$STUB_LOG"\nmkdir -p storybook-static\ncp -r .sb-template/. storybook-static/\n');
  put(root, 'node_modules/storybook/package.json', '{}');
  const origin = tmp('ui-web-a11y-origin');
  fx.git(origin, 'init', '-q', '--bare', '-b', 'main');
  fx.commitAll(root, 'application');
  fx.git(root, 'remote', 'add', 'origin', origin);
  fx.git(root, 'push', '-q', 'origin', 'main');
  fx.git(root, 'checkout', '-q', '-b', 'feature');
  put(root, 'design/tokens/t.json', { a: { $value: '2' } });
  fx.commitAll(root, 'token');
  return root;
}

async function cases() {
  const api = { zip: null };
  const gitlab = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (status, body) => { res.writeHead(status); res.end(body); };
    if (url.pathname.endsWith('/pipelines')) return send(200, JSON.stringify(api.zip === null || url.searchParams.get('source') ? [] : [{ id: 5 }]));
    if (/\/pipelines\/5\/jobs$/.test(url.pathname)) return send(200, JSON.stringify([{ id: 8, name: 'ui-web-a11y', status: 'failed', artifacts: [{ file_type: 'archive' }] }]));
    if (url.pathname.endsWith('/jobs/8/artifacts/ui-web-a11y/store/store.json')) return send(200, '{}');
    if (url.pathname.endsWith('/jobs/8/artifacts')) return send(200, api.zip);
    return send(404, '{}');
  });
  await new Promise((resolve) => gitlab.listen(0, '127.0.0.1', resolve));
  const appPort = await freePort();

  const stubs = tmp('ui-web-a11y-job-stubs');
  fs.writeFileSync(path.join(stubs, 'npm'), '#!/bin/sh\necho "npm $*" >> "$STUB_LOG"\n', { mode: 0o755 });
  // The standard build command, so the story keys stay narrow (UI-WEB-636).
  fs.writeFileSync(path.join(stubs, 'npx'), '#!/bin/sh\nsh tools/build.sh\n', { mode: 0o755 });

  // The self-test is run for real by tests/ui-web-a11y-browser.test.sh and takes most of the time of a job run; here its call is recorded.
  fs.writeFileSync(path.join(stubs, 'node'), '#!/bin/sh\ncase "$*" in *"ui-web-a11y.cjs self-test"*) echo self-test >> "$STUB_LOG"; exit 0 ;; esac\nexec "$REAL_NODE" "$@"\n', { mode: 0o755 });
  // The start command, the same in every run as it is in the screen keys: with the marker there it writes an ignored file into the tree.
  const marker = path.join(tmp('ui-web-a11y-marker'), 'write');
  const job = (root) => new Promise((resolve) => {
    for (const rel of ['stub.log', 'app.pid']) fs.rmSync(path.join(root, rel), { force: true });
    fs.rmSync(path.join(root, 'storybook-static'), { recursive: true, force: true });
    fs.rmSync(path.join(root, 'ui-web-a11y'), { recursive: true, force: true });
    const child = cp.spawn('sh', ['.claude/stack/ui-web/tooling/ui-web-a11y-job.sh', 'mr'], {
      cwd: root,
      env: {
        ...process.env, PATH: `${stubs}${path.delimiter}${process.env.PATH}`, STUB_LOG: path.join(root, 'stub.log'), REAL_NODE: process.execPath, UI_WEB_STORYBOOK_BUILD: '',
        UI_WEB_APP_START: `echo started >> stub.log; echo $$ > app.pid; if [ -e ${marker} ]; then echo X=1 > .env; fi; exec node server.cjs . ${appPort}`, UI_WEB_APP_URL: `http://127.0.0.1:${appPort}`,
        CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main', UI_WEB_IMAGE: 'r/agent-core-ui-web:v1.64.1-3', CI_JOB_IMAGE: '', CI_JOB_TOKEN: 't', CI_PROJECT_ID: '7', CI_JOB_ID: '99', CI_DEFAULT_BRANCH: 'main',
        CI_MERGE_REQUEST_REF_PATH: 'refs/merge-requests/1/head', AGENT_CORE_CI_SERVER_URL: `http://127.0.0.1:${gitlab.address().port}`, UI_WEB_A11Y_STORE: '',
      },
    });
    let stdout = '';
    let stderr = '';
    let running = false;
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    // UI-WA-18: the application is gone when the job ends; one left behind is ended here, or it would hold the pipes of the job open.
    child.on('exit', () => {
      try {
        const pid = Number(fs.readFileSync(path.join(root, 'app.pid'), 'utf8'));
        process.kill(pid, 'SIGKILL');
        running = true;
      } catch (_) { /* none was started, or it is gone */ }
      fs.rmSync(path.join(root, 'app.pid'), { force: true });
    });
    child.on('close', (status) => {
      const out = path.join(root, 'ui-web-a11y');
      const files = fs.existsSync(out) ? F.filesOf(out) : {};
      const log = path.join(root, 'stub.log');
      resolve({
        status, stdout, stderr, running, stored: files,
        findings: stdout.split('\n').filter((l) => /^(?:AXE|KEYBOARD|SCREEN|MISSING|NO-|DIALOG)/.test(l)).join('\n'),
        // The time of a scan is in its raw file.
        files: Object.fromEntries(Object.entries(files).filter(([k]) => !k.startsWith('store/') && k !== 'select.txt').map(([k, v]) => [k, v.toString('utf8').replace(/"timestamp": "[^"]*"/g, '"timestamp": ""')])),
        calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [],
        lines: stderr.split('\n').filter((l) => l.startsWith('ui-web-a11y: store:')),
      });
    });
  });
  const has = (r, text) => assert.ok(r.lines.some((l) => l.includes(text)), `no line with ${JSON.stringify(text)} in\n${r.stderr}\n${r.stdout}`);

  const root = jobProject();
  let first;
  await test('UI-WA-97 UI-WA-105 UI-WA-106 a repeated run on an unchanged commit scans 0 states, with the same findings, files and exit code', async () => {
    first = await job(root);
    assert.strictEqual(first.status, 1, `${first.stdout}\n${first.stderr}`);
    assert.ok(!first.running, 'UI-WA-18: the application is stopped');
    has(first, '5 states scanned, 0 taken');
    assert.ok(first.calls.includes('self-test'), first.calls.join());
    assert.ok(/AXE - screen own button-name /.test(first.findings) && /AXE src\/btn\/btn\.tsx DS-BTN hover image-alt /.test(first.findings), first.findings);
    assert.ok(!first.lines.some((l) => l.includes('is not kept')), first.lines.join('\n'));
    api.zip = F.artifact(first.stored);
    const second = await job(root);
    has(second, '0 states scanned, 5 taken from pipeline 5 of the merge request');
    assert.deepStrictEqual(second.calls, [], 'no install, no build, no application, no self-test');
    assert.strictEqual(second.status, first.status);
    assert.strictEqual(second.findings, first.findings);
    assert.deepStrictEqual(second.files, first.files);
  });
  await test('UI-WA-99 UI-WA-103 a file the start of the application writes, which every story key would hold, neither fails the job nor changes a key', async () => {
    // Only the screens change, so the run starts the application and builds nothing.
    put(root, `${HOME}/home.page.tsx`, 'export const homePage = () => undefined;\n');
    fx.commitAll(root, 'screen');
    fs.writeFileSync(marker, '');
    const written = await job(root);
    assert.strictEqual(written.status, 1, `${written.stdout}\n${written.stderr}`);
    has(written, ' states scanned, 3 taken from pipeline 5');
    assert.ok(written.calls.includes('started') && !written.calls.includes('built'), written.calls.join());
    assert.ok(fs.existsSync(path.join(root, '.env')), 'the start command wrote it');
    fs.rmSync(path.join(root, '.env'), { force: true });
    fs.rmSync(marker);
    api.zip = F.artifact(written.stored);
    const next = await job(root);
    has(next, '0 states scanned, 5 taken');
  });

  await new Promise((resolve) => gitlab.close(resolve));
}

browserCases(WEB, cases, 'the kept accessibility results through the whole job with a real browser: a repeated run, and a run whose start command writes into the tree');

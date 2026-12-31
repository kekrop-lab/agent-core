// tests/lib/ui-web-a11y-lost-browser-cases.cjs — the cases of tests/ui-web-a11y-lost-browser.test.sh (facts UI-WA-116, UI-WA-118): the real
// `scan` and `self-test` of the web accessibility gate with a real browser whose processes the case kills while a step waits, and a TERM to
// the process group of a scan with a run record. Only processes below the scan this file started are killed, by process id, so it needs
// /proc: on another system, or without the browser, one SKIP line. CI-only, as the other browser cases.

'use strict';

require('./closed-env.cjs');

const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, put, tmp } = require('./ui-assert.cjs');
const F = require('./ui-web-a11y-store-fixture.cjs');
const { WEB, page, browserCases } = require('./ui-a11y-browser-harness.cjs');

async function test(label, fn) {
  try { await fn(); check(label, true); } catch (e) { check(label, false, String(e.stack).split('\n').slice(0, 20).join('\n')); }
}

// The processes below `root`, each {pid, parent, command}.
function descendants(root) {
  const all = [];
  for (const name of fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n))) {
    try {
      const stat = fs.readFileSync(`/proc/${name}/stat`, 'utf8');
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
      all.push({ pid: Number(name), parent, command: fs.readFileSync(`/proc/${name}/cmdline`, 'utf8') });
    } catch (_) { /* gone meanwhile */ }
  }
  const found = [];
  for (const from of [root, ...found.map((p) => p.pid)]) found.push(...all.filter((p) => p.parent === from));
  for (let i = 0; i < found.length; i++) for (const p of all) if (p.parent === found[i].pid && !found.includes(p)) found.push(p);
  return found;
}
const kill = (p) => { try { process.kill(p.pid, 'SIGKILL'); } catch (_) { /* gone */ } };
const browserOf = (pid) => descendants(pid).filter((p) => p.parent === pid && /chrom|headless/i.test(p.command));
const renderersOf = (pid) => descendants(pid).filter((p) => p.command.includes('--type=renderer'));

const SCREENS = [{ id: 'a', path: '/a.html' }, { id: 'b', path: '/b.html', steps: [{ click: '#never' }] }, { id: 'c', path: '/c.html' }];
const HTML = page('Page', '<main><h1>Page</h1><p><button type="button">Save</button></p></main>');

async function cases() {
  // What is done to the running scan once it has asked for the screen b.
  let onSecond = () => {};
  const app = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(HTML);
    if (req.url === '/b.html') setTimeout(() => onSecond(), 1500);
  });
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));

  const root = F.project({ layer: true, screens: SCREENS });
  put(root, 'none.txt', '');
  const tooling = path.join('.claude', 'stack', 'ui-web', 'tooling');
  const env = { ...process.env, UI_RENDER_WORKERS: '1', UI_WEB_APP_URL: `http://127.0.0.1:${app.address().port}`, UI_WEB_APP_START: 'npm run start', UI_WEB_A11Y_STORE: '', UI_RUN_RECORD: '' };
  const run = (args, more = {}, started = () => {}) => new Promise((resolve) => {
    const child = cp.spawn(process.execPath, args, { cwd: root, env: { ...env, ...more }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
    started(child.pid);
  });
  const scan = (more, act) => {
    const dir = tmp('ui-web-a11y-lost');
    put(dir, 'from.json', { reason: 'no earlier run published a store' });
    const plan = cp.spawnSync(process.execPath, [path.join(tooling, 'ui-web-a11y-cache.cjs'), 'plan', '--dir', dir, '--elements', 'none.txt'], { cwd: root, env, encoding: 'utf8' });
    assert.strictEqual(plan.status, 0, plan.stderr);
    fs.rmSync(path.join(root, 'ui-web-a11y'), { recursive: true, force: true });
    return run([path.join(tooling, 'ui-web-a11y.cjs'), 'scan', '--elements', 'none.txt', '--out', 'ui-web-a11y', '--store', 'write', '--store-dir', dir], more, (pid) => { onSecond = () => act(pid); });
  };
  const LINE = 'ui-web-a11y: the run was ended from outside or ran out of memory';
  const kept = () => JSON.parse(fs.readFileSync(path.join(root, 'ui-web-a11y', 'store', 'store.json'), 'utf8')).entries.map((e) => e.id);
  const lost = (r) => {
    assert.strictEqual(r.status, 1, `${r.stdout}\n${r.stderr}`);
    assert.deepStrictEqual(r.stderr.split('\n').filter((l) => l.startsWith(LINE)), [`${LINE} (the browser was lost, status 1): 1 of 3 states done; open: screen b`], r.stderr);
    assert.strictEqual(r.stdout, '', 'no finding line, not that of the failed step either');
    assert.deepStrictEqual(kept(), ['screen:a']);
  };

  await test('UI-WA-118 a browser killed under a waiting step: exit 1, one line, no finding of the open screen, the done one kept', async () => {
    let killed = 0;
    const r = await scan({}, (pid) => { const all = browserOf(pid); killed = all.length; all.forEach(kill); });
    assert.ok(killed > 0, 'a browser process was found');
    lost(r);
  });
  await test('UI-WA-118 a page process killed under a waiting step ends the run the same way', async () => {
    let killed = 0;
    const r = await scan({}, (pid) => { const all = renderersOf(pid); killed = all.length; all.forEach(kill); });
    assert.ok(killed > 0, 'a page process was found');
    lost(r);
  });
  await test('UI-WA-116 a TERM to the group of a scan under a run record ends it by the signal, not as one that lost its browser', async () => {
    const r = await scan({ UI_RUN_RECORD: path.join(tmp('ui-web-a11y-lost-record'), 'record') }, (pid) => process.kill(-pid, 'SIGTERM'));
    assert.strictEqual(r.signal, 'SIGTERM', `${r.status}\n${r.stdout}\n${r.stderr}`);
    assert.ok(!r.stderr.includes(LINE), r.stderr);
  });
  await test('UI-WA-118 a browser killed under the self-test gives the line of a run that counted no states', async () => {
    let timer = null;
    let killed = false;
    const r = await run([path.join(tooling, 'ui-web-a11y.cjs'), 'self-test'], {}, (pid) => {
      timer = setInterval(() => {
        if (renderersOf(pid).length === 0) return;
        clearInterval(timer);
        killed = true;
        browserOf(pid).forEach(kill);
      }, 20);
    });
    clearInterval(timer);
    assert.ok(killed, 'the browser was seen');
    assert.strictEqual(r.status, 1, `${r.stdout}\n${r.stderr}`);
    assert.strictEqual(r.stderr, `${LINE} (the browser was lost, status 1): the states were not counted yet\n`);
    assert.strictEqual(r.stdout, '');
  });

  app.closeAllConnections();
  await new Promise((resolve) => app.close(resolve));
}

if (!fs.existsSync('/proc/self/stat')) {
  process.stdout.write('SKIP: the lost-browser cases kill processes found through /proc\n');
  require('./case-guard.cjs').reached();
} else {
  browserCases(WEB, cases, 'the web accessibility gate with a browser killed under it, and ended by a TERM');
}

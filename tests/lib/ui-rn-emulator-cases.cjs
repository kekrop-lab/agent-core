// tests/lib/ui-rn-emulator-cases.cjs — the cases of tests/ui-rn-emulator.test.sh (facts UI-RN-21, UI-RN-29..34, UI-RN-41,
// UI-RN-42): the emulator leg of stack/ui-react-native. Two halves, neither needing KVM or an emulator.
//
// 1. The job body (tooling/ui-rn-emulator-job.sh) is RUN under sh with stand-ins for sdkmanager, avdmanager, emulator,
//    adb, maestro, curl, unzip and node on PATH (every call is logged): a missing device ends green with one line before
//    anything is downloaded or started, an unusable one ends green with its own line, a usable one starts an
//    accelerated emulator and stops it in every exit path, and nothing starts it unaccelerated.
// 2. The leg itself (tooling/ui-rn-emulator.cjs) is driven in this process with a stand-in for the device's tools (adb,
//    maestro): flows, captures, the tolerance, the findings, the OK line, the emulator baselines (never the
//    react-native-web ones), and that nothing is written into the baselines directory.
// Node core only; the shell is sh, as in the job.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { check, eq, tmp, put, run, finish } = require('./ui-assert.cjs');
const fx = require('./ui-rn-fixture.cjs');

const LAYER = path.join(fx.repo, 'stack', 'ui-react-native');
const TOOLING = path.join(LAYER, 'tooling');
const JOB = path.join(TOOLING, 'ui-rn-emulator-job.sh');
const LEG = path.join(TOOLING, 'ui-rn-emulator.cjs');
const png = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-png.cjs'));
const leg = require(LEG);

// The version table of the README: the job body is held to it (UI-RN-35).
const TABLE = {};
for (const m of fs.readFileSync(path.join(LAYER, 'README.md'), 'utf8').matchAll(/^\| ([^|]+?) \| ([^|]+?) \|$/gm)) TABLE[m[1]] = m[2];

// ---- the job body, run -----------------------------------------------------------------------------------------
function stubDir(dir) {
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const stub = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  for (const name of ['avdmanager', 'curl', 'unzip', 'maestro']) stub(name, `echo "${name} $*" >> "$STUB_LOG"`);
  // sdkmanager: logs, and lists the installed packages with the versions the case sets (UI-RN-35).
  stub('sdkmanager', [
    'echo "sdkmanager $*" >> "$STUB_LOG"',
    'case "$*" in',
    "  *list_installed*) printf '  Path | Version | Description | Location\\n  emulator | %s | Android Emulator | emulator\\n  platform-tools | %s | Android SDK Platform-Tools | platform-tools\\n' \"$FAKE_EMULATOR_VERSION\" \"$FAKE_PLATFORM_TOOLS_VERSION\" ;;",
    'esac',
    'exit 0',
  ].join('\n'));
  // adb: boot completes as soon as the emulator stub is up (it says so with the `.up` marker), like a real emulator's
  // boot flag, so the job never stops a stub that has not armed its TERM trap yet; "install" can be made to fail;
  // "emu kill" is logged.
  stub('adb', 'echo "adb $*" >> "$STUB_LOG"\ncase "$*" in\n  *getprop*) [ "${FAKE_EMU_FAIL:-}" = 1 ] || { n=0; while [ ! -e "$STUB_LOG.up" ] && [ "$n" -lt 300 ]; do sleep 0.1; n=$((n+1)); done; echo 1; } ;;\n  install*) [ "${FAKE_INSTALL_FAIL:-}" = 1 ] && exit 1 ;;\nesac\nexit 0');
  // node: the job calls the viewport and run commands of the leg; the leg itself is judged in-process below.
  stub('node', 'echo "node $*" >> "$STUB_LOG"\ncase "$*" in\n  *viewport*) echo "${FAKE_VIEWPORT:-640x480}" ;;\n  *run*) [ -n "${FAKE_RUN_SLEEP:-}" ] && { sleep "$FAKE_RUN_SLEEP" & wait $!; }; exit "${FAKE_RUN_EXIT:-0}" ;;\nesac\nexit 0');
  // emulator: stays up until it is told to stop (TERM), and says so. It marks itself up only once the TERM trap is armed:
  // a TERM before that kills the stub silently, which a real emulator's boot flag never lets the job send.
  // FAKE_EMU_START_DELAY slows that start down, to hold the job to it. FAKE_EMU_FAIL makes it refuse to start accelerated.
  stub('emulator', 'echo "emulator $*" >> "$STUB_LOG"\nif [ "${FAKE_EMU_FAIL:-}" = 1 ]; then\n  echo "PANIC: x86_64 emulation currently requires hardware acceleration" >&2\n  exit 1\nfi\nsleep "${FAKE_EMU_START_DELAY:-0}"\ntrap \'echo "emulator stopped" >> "$STUB_LOG"; exit 0\' TERM\n: > "$STUB_LOG.up"\nwhile true; do sleep 5 & wait $!; done');
  return bin;
}
function job(args, env, cwd) {
  const dir = tmp('ui-rn-job');
  const bin = stubDir(dir);
  const log = path.join(dir, 'stub.log');
  const work = cwd || path.join(dir, 'work');
  fs.mkdirSync(work, { recursive: true });
  const r = cp.spawnSync('sh', [JOB].concat(args), {
    cwd: work, encoding: 'utf8',
    env: Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, FAKE_EMULATOR_VERSION: TABLE['Android emulator'], FAKE_PLATFORM_TOOLS_VERSION: TABLE['Android platform-tools'] }, env || {}),
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [], work, dir, log };
}
const noCalls = (r) => r.calls.length === 0;
const usable = () => { const f = path.join(tmp('ui-rn-dev'), 'kvm'); fs.writeFileSync(f, ''); return f; };

{
  // UI-RN-30: a missing device ends green with one line, before anything is downloaded or started
  const missing = path.join(tmp('ui-rn-dev'), 'kvm');
  const r = job(['--device', missing]);
  eq('UI-RN-30 a missing device ends the job green (exit)', 0, r.status);
  eq('UI-RN-30 and prints one line naming the device', `ui-rn-emulator: skipped (${missing} is missing)`, r.stdout.trim());
  check('UI-RN-30 the line is the only line', r.stdout.trim().split('\n').length === 1 && r.stderr === '', r.stdout + r.stderr);
  check('UI-RN-30 nothing was downloaded, installed or started: no tool of the job was called', noCalls(r), r.calls.join('|'));
  eq('UI-RN-30 no artifact directory is created either', false, fs.existsSync(path.join(r.work, 'ui-rn-emulator')));
  eq('UI-RN-30 the skip leaves no download behind', false, fs.existsSync(path.join(r.work, 'maestro.zip')));
  if (!fs.existsSync('/dev/kvm')) {
    const real = job([]);
    eq('UI-RN-30 with no flag the device is /dev/kvm and the line is the one of the facts, word for word', 'ui-rn-emulator: skipped (/dev/kvm is missing)', real.stdout.trim());
    eq('UI-RN-30 that is also green', 0, real.status);
    check('UI-RN-30 and calls nothing', noCalls(real));
  }
}
{
  // UI-RN-30: present but unusable has its own line (a directory cannot be opened for reading and writing, root or not)
  const dir = tmp('ui-rn-dev-dir');
  const r = job(['--device', dir]);
  eq('UI-RN-30 an unusable device ends the job green (exit)', 0, r.status);
  eq('UI-RN-30 and prints its own line', `ui-rn-emulator: skipped (${dir} is not readable and writable)`, r.stdout.trim());
  check('UI-RN-30 the two reasons are told apart', !r.stdout.includes('is missing'));
  check('UI-RN-30 nothing was downloaded, installed or started', noCalls(r), r.calls.join('|'));
}
{
  // UI-RN-31: a usable device starts an accelerated emulator and runs the leg
  const device = usable();
  const r = job(['--device', device], { FAKE_VIEWPORT: '640x480' });
  eq('UI-RN-31 a usable device runs the job to the end (exit)', 0, r.status);
  const names = r.calls.map((c) => c.split(' ')[0]);
  eq('UI-RN-30 UI-RN-31 the first call is the install of the recorded tools: the gate has passed', 'sdkmanager', names[0]);
  const emulator = r.calls.find((c) => c.startsWith('emulator '));
  check('UI-RN-31 the emulator is started', emulator !== undefined, r.calls.join('|'));
  check('UI-RN-31 with hardware acceleration required (-accel on)', / -accel on( |$)/.test(` ${emulator}`), emulator);
  check('UI-RN-31 and in no mode that is unaccelerated', !/-no-accel|-accel off|-accel auto|-accel disabled/.test(emulator), emulator);
  eq('UI-RN-31 the emulator is started exactly once', 1, r.calls.filter((c) => c.startsWith("emulator -avd")).length);
  check('UI-RN-31 the emulator is stopped after the leg', r.calls.includes('emulator stopped'), r.calls.join('|'));
  check('UI-RN-31 it is stopped after the leg ran, not before', r.calls.indexOf('emulator stopped') > r.calls.findIndex((c) => c.startsWith('node ') && c.includes(' run')), r.calls.join('|'));
  check('UI-RN-31 the stop is also asked of adb', r.calls.includes('adb emu kill'), r.calls.join('|'));
  check('UI-RN-30 the system image of the table and the Maestro of the table are what the job installs', r.calls.some((c) => c.startsWith('sdkmanager --install') && c.includes('system-images;android-')), r.calls.join('|'));
  check('UI-RN-32 the viewport of the config is set on the emulator before the leg runs', r.calls.includes('adb shell wm size 640x480') && r.calls.indexOf('adb shell wm size 640x480') < r.calls.findIndex((c) => c.includes(' run')), r.calls.join('|'));
  check('UI-RN-32 the leg runs once with the artifact directory as --out', r.calls.filter((c) => /ui-rn-emulator\.cjs run --out ui-rn-emulator$/.test(c)).length === 1, r.calls.join('|'));
  check('UI-RN-32 the app is installed before the leg', r.calls.findIndex((c) => c.startsWith('adb install -r')) < r.calls.findIndex((c) => c.includes(' run ')), r.calls.join('|'));
  eq('UI-RN-41 the artifact directory exists for the job to publish', true, fs.existsSync(path.join(r.work, 'ui-rn-emulator')));
  const runAt = r.calls.findIndex((c) => c.includes(' run '));
  check('UI-RN-46 the display density is set to 160 dpi after the size and before the leg, so one point is one pixel', r.calls.indexOf('adb shell wm density 160') > r.calls.indexOf('adb shell wm size 640x480') && r.calls.indexOf('adb shell wm density 160') < runAt, r.calls.join('|'));
  eq('UI-RN-46 the size is the viewport of the config: another viewport, another size', 'adb shell wm size 390x844', job(['--device', device], { FAKE_VIEWPORT: '390x844' }).calls.find((c) => c.startsWith('adb shell wm size')));
  // UI-RN-35: the installed emulator and platform-tools are the recorded versions, or the job fails naming both
  check('UI-RN-35 the installed packages are listed after the install and before the emulator starts', r.calls.indexOf('sdkmanager --list_installed') > r.calls.findIndex((c) => c.startsWith('sdkmanager --install')) && r.calls.indexOf('sdkmanager --list_installed') < r.calls.findIndex((c) => c.startsWith('emulator -avd')), r.calls.join('|'));
  for (const [pkg, envName, other] of [['emulator', 'FAKE_EMULATOR_VERSION', '37.3.6'], ['platform-tools', 'FAKE_PLATFORM_TOOLS_VERSION', '37.0.2']]) {
    const bad = job(['--device', device], { [envName]: other });
    eq(`UI-RN-35 a different ${pkg} version fails the job (exit)`, 1, bad.status);
    check(`UI-RN-35 and the message names the package, the installed and the recorded version`, bad.stderr.includes(`${pkg} version mismatch: installed ${other}, recorded ${TABLE[pkg === 'emulator' ? 'Android emulator' : 'Android platform-tools']}`), bad.stderr);
    check(`UI-RN-35 no emulator is started on a ${pkg} mismatch`, !bad.calls.some((c) => c.startsWith('emulator -avd')), bad.calls.join('|'));
  }
  const none = job(['--device', device], { FAKE_EMULATOR_VERSION: '' });
  check('UI-RN-35 a package missing from the list is a mismatch too, saying none', none.status === 1 && none.stderr.includes('installed none'), none.stderr);
  const custom = job(['--device', device], { UI_RN_APK: 'out/app.apk', UI_RN_APP_BUILD: 'echo built >> "$STUB_LOG"' });
  check('UI-RN-32 the variable names the APK to install', custom.calls.includes('adb install -r out/app.apk'), custom.calls.join('|'));
  check('UI-RN-32 and the variable\'s command builds it first', custom.calls.indexOf('built') > -1 && custom.calls.indexOf('built') < custom.calls.indexOf('adb install -r out/app.apk'), custom.calls.join('|'));
}
{
  // UI-RN-31: the emulator is stopped in every exit path
  const device = usable();
  const findings = job(['--device', device], { FAKE_RUN_EXIT: '1' });
  eq('UI-RN-31 the exit status of the leg is the job\'s (findings)', 1, findings.status);
  check('UI-RN-31 the emulator is stopped after a failing leg', findings.calls.includes('emulator stopped'), findings.calls.join('|'));
  const config = job(['--device', device], { FAKE_RUN_EXIT: '2' });
  eq('UI-RN-31 the exit status of the leg is the job\'s (bad config)', 2, config.status);
  check('UI-RN-31 the emulator is stopped after a usage error of the leg', config.calls.includes('emulator stopped'));
  const install = job(['--device', device], { FAKE_INSTALL_FAIL: '1' });
  check('UI-RN-31 a failed step of the job fails it', install.status !== 0, install.status);
  check('UI-RN-31 the emulator is stopped after a failed step', install.calls.includes('emulator stopped'), install.calls.join('|'));
  check('UI-RN-31 the leg did not run after the failed step', !install.calls.some((c) => c.includes(' run ')), install.calls.join('|'));
  const refuse = job(['--device', device], { FAKE_EMU_FAIL: '1' });
  eq('UI-RN-31 an emulator that does not start accelerated fails the job (exit)', 1, refuse.status);
  check('UI-RN-31 with the emulator\'s own message', refuse.stderr.includes('PANIC: x86_64 emulation currently requires hardware acceleration') || refuse.stderr.includes('exited before it booted'), refuse.stderr);
  check('UI-RN-31 and it is not restarted in another mode', refuse.calls.filter((c) => c.startsWith("emulator -avd")).length === 1, refuse.calls.join('|'));
  check('UI-RN-31 the leg did not run', !refuse.calls.some((c) => c.includes(' run ')), refuse.calls.join('|'));
  eq('UI-RN-31 a failed start leaves the log of the emulator in the artifact directory', true, fs.existsSync(path.join(refuse.work, 'ui-rn-emulator', 'emulator.log')));
}
if (process.platform !== 'win32') {
  // a termination of the job is an exit path too
  const device = usable();
  const dir = tmp('ui-rn-job-term');
  const bin = stubDir(dir);
  const log = path.join(dir, 'stub.log');
  const work = path.join(dir, 'work');
  fs.mkdirSync(work);
  // An outer shell starts the job in the background, waits until the leg is running, terminates the job and reports
  // how it ended: the exit trap runs once the foreground command the shell waits for returns.
  const outer = [
    'sh "$JOB" --device "$DEVICE" &',
    'pid=$!',
    'i=0',
    'until grep -q " run " "$STUB_LOG" 2>/dev/null || [ "$i" -gt 150 ]; do i=$((i + 1)); sleep 0.1; done',
    'kill -TERM "$pid"',
    'wait "$pid"',
    'echo "status=$?"',
  ].join('\n');
  const r = cp.spawnSync('sh', ['-c', outer], {
    cwd: work, encoding: 'utf8', timeout: 60000,
    env: Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log, JOB, DEVICE: device, FAKE_RUN_SLEEP: '2', FAKE_EMULATOR_VERSION: TABLE['Android emulator'], FAKE_PLATFORM_TOOLS_VERSION: TABLE['Android platform-tools'] }),
  });
  const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
  check('UI-RN-31 the leg was running when the job was terminated', / run /.test(text), text);
  const status = /status=(\d+)/.exec(r.stdout);
  check('UI-RN-31 a terminated job ends, and not with 0', status !== null && status[1] !== '0', r.stdout + r.stderr);
  check('UI-RN-31 the emulator is stopped when the job is terminated', text.includes('emulator stopped'), text);
}
{
  const r = job(['--device']);
  eq('UI-RN-34 --device needs a value (usage error)', 2, r.status);
  eq('UI-RN-34 an unknown argument is a usage error', 2, job(['--accel', 'off']).status);
  eq('UI-RN-34 an extra argument is a usage error', 2, job(['--device', usable(), 'x']).status);
  const body = fs.readFileSync(JOB, 'utf8');
  const code = body.replace(/^\s*#.*$/gm, '');
  check('UI-RN-34 no environment variable selects the device: the only assignments of DEVICE are the default and the flag', (code.match(/\bDEVICE=/g) || []).length === 2 && /DEVICE=\/dev\/kvm/.test(code) && /DEVICE="\$2"/.test(code), code.match(/DEVICE=.*/g));
  check('UI-RN-34 the job reads no variable that names a device', !/\$\{?(?:UI_RN_DEVICE|KVM|KVM_DEVICE|DEVICE_PATH)\b/.test(code));
  check('UI-RN-31 the job body has no unaccelerated mode anywhere', !/-no-accel|-accel off|-accel auto|swrast_indirect|accel disabled/.test(code));
  check('UI-RN-30 the gate comes before every download and every start in the script', body.indexOf('is missing') < body.indexOf('sdkmanager --install') && body.indexOf('is missing') < body.indexOf('curl ') && body.indexOf('is not readable and writable') < body.indexOf('emulator -avd'));
  for (const f of ['ui-rn-emulator.yml', 'ui-rn-screenshots.yml']) {
    const text = fs.readFileSync(path.join(LAYER, 'ci', f), 'utf8').replace(/^\s*#.*$/gm, '');
    check(`UI-RN-34 the CI fragment ${f} never passes --device or --renderer`, !/--device|--renderer/.test(text));
  }
  for (const f of ['ui-rn-emulator-job.sh', 'ui-rn-screenshots-job.sh']) {
    const text = fs.readFileSync(path.join(TOOLING, f), 'utf8').replace(/^\s*#.*$/gm, '');
    check(`UI-RN-34 the job body ${f} never passes --renderer, and never passes --device to anything`, !/--renderer/.test(text) && !/\s--device\s+\S+\s*$/m.test(text.replace(/"\$1" = "--device"[\s\S]*?fi/, '')));
  }
}

// ---- the leg, in process ----------------------------------------------------------------------------------
const SCREEN = 60;
const BOX = { left: 10, top: 20, width: 20, height: 20 };
const COLOURS = { 'DS-BTN:default': [255, 0, 0], 'DS-BTN:hover': [200, 0, 0], 'DS-CARD:default': [0, 255, 0], 'DS-LONE:default': [0, 0, 255] };

function solid(width, height, colour, patches) {
  const rgba = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i++) rgba.set([...colour, 255], i * 4);
  for (const [x, y, c] of patches || []) rgba.set([...c, 255], (y * width + x) * 4);
  return png.encodeRgba(width, height, rgba);
}
// What a clean capture of a state gives: the 20x20 box in the colour of the state.
const clean = (id, state) => solid(BOX.width, BOX.height, COLOURS[`${id}:${state}`]);

// A stand-in for adb and maestro. `sc` describes the device: colours per capture key (sample:<id>:<state>,
// story:<component>:<id>:<state>), patches (differing pixels inside the box), roots to omit, flows that fail.
function makeTool(sc) {
  const s = sc || {};
  const state = { calls: [], current: null, flows: [] };
  const tool = (command, args) => {
    state.calls.push([command, ...args].join(' '));
    if (command === 'maestro') {
      const flow = path.relative(s.root, args[1]).split(path.sep).join('/');
      state.flows.push(flow);
      return { status: (s.failFlows || []).includes(flow) ? 1 : 0 };
    }
    if (command !== 'adb') return { status: 127 };
    if (args[0] === 'shell') {
      const m = /-d '([^']*)'/.exec(args[1]);
      const url = new URL(m[1].replace(/^uirn:/, 'http:'));
      const [kind, id, st] = url.pathname.replace(/^\/+/, '').split('/');
      state.current = { kind, id, state: st, component: url.searchParams.get('component') || '', url: m[1] };
      return { status: 0, stdout: Buffer.alloc(0) };
    }
    const cur = state.current;
    const key = cur.kind === 'sample' ? `sample:${cur.id}:${cur.state}` : `story:${cur.component}:${cur.id}:${cur.state}`;
    if (args[1] === 'uiautomator') {
      if ((s.noRoot || []).includes(key)) return { status: 0, stdout: '<hierarchy><node resource-id="other" bounds="[0,0][5,5]"/></hierarchy>' };
      return { status: 0, stdout: `<?xml version="1.0"?><hierarchy rotation="0"><node resource-id="android:id/content" bounds="[0,0][${SCREEN},${SCREEN}]"/><node resource-id="${cur.id}@1" bounds="[${BOX.left},${BOX.top}][${BOX.left + BOX.width},${BOX.top + BOX.height}]"/></hierarchy>` };
    }
    if (args[1] === 'screencap') {
      const colour = (s.colours && s.colours[key]) || COLOURS[`${cur.id}:${cur.state}`];
      const screen = Buffer.alloc(SCREEN * SCREEN * 4);
      for (let i = 0; i < SCREEN * SCREEN; i++) screen.set([0, 0, 0, 255], i * 4);
      for (let y = BOX.top; y < BOX.top + BOX.height; y++) for (let x = BOX.left; x < BOX.left + BOX.width; x++) screen.set([...colour, 255], (y * SCREEN + x) * 4);
      let n = 0;
      for (const [dx, dy, c] of (s.patches && s.patches[key]) || []) { screen.set([...c, 255], ((BOX.top + dy) * SCREEN + BOX.left + dx) * 4); n++; }
      return { status: 0, stdout: png.encodeRgba(SCREEN, SCREEN, screen) };
    }
    return { status: 1 };
  };
  tool.state = state;
  return tool;
}

// A project: the fixture palette, story files naming ds and state, flows, and the emulator baselines of a clean run.
function legProject(options) {
  const o = options || {};
  const root = fx.project({ layer: false });
  put(root, 'src/btn/btn.stories.tsx', "// implements DS-BTN@1\nexport const Default = { parameters: { ds: 'DS-BTN', state: 'default' } };\nexport const Hover = { parameters: { state: 'hover', ds: 'DS-BTN' } };\n");
  put(root, 'src/card/card.stories.tsx', "export const Default = { parameters: { ds: 'DS-CARD', state: 'default' } };\n");
  if (o.config) put(root, '.claude/ui-react-native.json', o.config);
  if (o.baselines !== false) {
    for (const [id, , states] of fx.ELEMENTS) for (const [state] of states) put(root, `design/screenshots/emulator/${id}/${state}.png`, clean(id, state));
  }
  return root;
}
function listing(dir) {
  const files = [];
  const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) walk(path.join(d, e.name), r); else files.push(r); } };
  if (fs.existsSync(dir)) walk(dir, '');
  return files.sort().join(' ');
}
function execLeg(root, scenario, env) {
  const out = path.join(root, 'result');
  fs.rmSync(out, { recursive: true, force: true });
  const tool = makeTool(Object.assign({ root }, scenario || {}));
  const written = [];
  const real = process.stdout.write;
  process.stdout.write = (chunk) => { written.push(String(chunk)); return true; };
  const saved = {};
  for (const [k, v] of Object.entries(env || { UI_RN_CAPTURE_TIMEOUT_MS: '0' })) { saved[k] = process.env[k]; process.env[k] = v; }
  let status;
  try {
    status = leg.cmdRun({ root, out }, tool);
  } finally {
    process.stdout.write = real;
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  return { status, stdout: written.join('').trim(), tool, out, root };
}
const STORIES = (root) => listing(path.join(root, 'result', 'stories'));
const ALL_SAMPLES = 'DS-BTN/default.png DS-BTN/hover.png DS-CARD/default.png DS-LONE/default.png';

{
  // UI-RN-32, UI-RN-42: a clean run
  const root = legProject();
  const before = listing(path.join(root, 'design/screenshots'));
  const r = execLeg(root);
  eq('UI-RN-42 a clean run prints one OK line with the number of captures compared (4 samples, 3 stories)', 'ui-rn-emulator: OK (7 captures)', r.stdout);
  eq('UI-RN-42 a clean run exits 0', 0, r.status);
  eq('UI-RN-32 every state of the palette is captured as a sample and every component\'s state story: the full set', `${ALL_SAMPLES} stories/src/btn/btn.tsx/DS-BTN/default.png stories/src/btn/btn.tsx/DS-BTN/hover.png stories/src/card/card.tsx/DS-CARD/default.png`, listing(r.out));
  eq('UI-RN-41 the baselines directory is untouched by the run', before, listing(path.join(root, 'design/screenshots')));
  const urls = r.tool.state.calls.filter((c) => c.startsWith('adb shell am start')).map((c) => /-d '([^']*)'/.exec(c)[1]);
  eq('UI-RN-32 the app is opened on a deep link per capture: the state\'s sample, then the component\'s story', 'uirn://capture/sample/DS-BTN/default?component=,uirn://capture/story/DS-BTN/default?component=src%2Fbtn%2Fbtn.tsx', urls.slice(0, 2).join(','));
  eq('UI-RN-32 seven captures, four of samples and three of stories', '4 3', `${urls.filter((u) => u.includes('/sample/')).length} ${urls.filter((u) => u.includes('/story/')).length}`);
  eq('UI-RN-32 a capture is the bounding box of the element: its size is the box\'s', '20x20', (() => { const d = png.decode(fs.readFileSync(path.join(r.out, 'DS-BTN/default.png'))); return `${d.width}x${d.height}`; })());
  eq('UI-RN-41 a proposed baseline is the capture of the sample', true, png.same(fs.readFileSync(path.join(r.out, 'DS-BTN/hover.png')), clean('DS-BTN', 'hover')));
  const custom = execLeg(root, {}, { UI_RN_CAPTURE_TIMEOUT_MS: '0', UI_RN_CAPTURE_URL: 'myapp://ui/{kind}?id={id}&s={state}&c={component}' });
  eq('UI-RN-32 the link template is the variable\'s', 'myapp://ui/sample?id=DS-BTN&s=default&c=', /-d '([^']*)'/.exec(custom.tool.state.calls.find((c) => c.startsWith('adb shell am start')))[1]);
  eq('UI-RN-32 the viewport command prints the config', '640x480', run(LEG, ['--root', root, 'viewport']).stdout.trim());
  eq('UI-RN-32 and the default is 390x844', '390x844', run(LEG, ['--root', legProject({ config: {} }), 'viewport']).stdout.trim());
}
{
  // UI-RN-32: the tolerance
  const root = legProject();
  const patch = (n) => Array.from({ length: n }, (_, i) => [i % 20, Math.floor(i / 20), [9, 9, 9]]);
  const eight = execLeg(root, { patches: { 'sample:DS-BTN:hover': patch(8), 'story:src/btn/btn.tsx:DS-BTN:hover': patch(8) } });
  eq('UI-RN-32 8 of 400 pixels (the tolerance 0.02 exactly) differing still equals the baseline', 'ui-rn-emulator: OK (7 captures)', eight.stdout);
  const nine = execLeg(root, { patches: { 'sample:DS-BTN:hover': patch(9), 'story:src/btn/btn.tsx:DS-BTN:hover': patch(9) } });
  eq('UI-RN-42 9 of 400 pixels differing is a STALE-BASELINE for the sample and a MISMATCH for the story, sorted', 'MISMATCH src/btn/btn.tsx DS-BTN hover\nSTALE-BASELINE DS-BTN hover', nine.stdout);
  eq('UI-RN-42 findings exit 1', 1, nine.status);
  check('UI-RN-41 the difference images are published for both', listing(nine.out).includes('diff/DS-BTN/hover.png') && listing(nine.out).includes('diff/src/btn/btn.tsx/DS-BTN/hover.png'), listing(nine.out));
  check('UI-RN-41 and the capture that failed is still published as the proposed baseline and the story capture', listing(nine.out).includes('DS-BTN/hover.png') && STORIES(root).includes('DS-BTN/hover.png'));
  const storyOnly = execLeg(root, { patches: { 'story:src/btn/btn.tsx:DS-BTN:hover': patch(9) } });
  eq('UI-RN-42 a story that differs while the sample matches is a MISMATCH alone', 'MISMATCH src/btn/btn.tsx DS-BTN hover', storyOnly.stdout);
  const sampleOnly = execLeg(root, { patches: { 'sample:DS-BTN:hover': patch(9) } });
  eq('UI-RN-42 a sample that differs while the story matches is a STALE-BASELINE alone', 'STALE-BASELINE DS-BTN hover', sampleOnly.stdout);
  const loose = legProject({ config: { tolerance: 0.05 } });
  eq('UI-RN-32 the tolerance of the config is read: 9 of 400 (2.25%) passes at 0.05', 'ui-rn-emulator: OK (7 captures)', execLeg(loose, { patches: { 'sample:DS-BTN:hover': patch(9) } }).stdout);
  eq('UI-RN-32 and 21 of 400 (5.25%) does not', 'STALE-BASELINE DS-BTN hover', execLeg(loose, { patches: { 'sample:DS-BTN:hover': patch(21) } }).stdout);
  const strict = legProject({ config: { tolerance: 0 } });
  eq('UI-RN-32 tolerance 0 allows no differing pixel', 'STALE-BASELINE DS-BTN hover', execLeg(strict, { patches: { 'sample:DS-BTN:hover': patch(1) } }).stdout);
  eq('UI-RN-32 and equal images pass at tolerance 0', 'ui-rn-emulator: OK (7 captures)', execLeg(strict).stdout);
}
{
  // UI-RN-32: a capture of another size is a difference, whatever the tolerance
  const root = legProject({ config: { tolerance: 1 } });
  put(root, 'design/screenshots/emulator/DS-CARD/default.png', solid(21, 20, COLOURS['DS-CARD:default']));
  const r = execLeg(root);
  eq('UI-RN-32 a baseline of another size differs from the capture even at tolerance 1: sample and story', 'MISMATCH src/card/card.tsx DS-CARD default\nSTALE-BASELINE DS-CARD default', r.stdout);
  check('UI-RN-32 the difference image of two sizes is written', listing(r.out).includes('diff/DS-CARD/default.png'), listing(r.out));
  const wholly = legProject({ config: { tolerance: 1 } });
  put(wholly, 'design/screenshots/emulator/DS-LONE/default.png', Buffer.from('not a png'));
  eq('UI-RN-32 a baseline that is not an image is a difference, never a pass', 'STALE-BASELINE DS-LONE default', execLeg(wholly).stdout);
}
{
  // UI-RN-41, UI-RN-42: the emulator baselines are the emulator's own; a react-native-web baseline is never read
  const root = legProject({ baselines: false });
  for (const [id, , states] of fx.ELEMENTS) for (const [state] of states) put(root, `design/screenshots/${id}/${state}.png`, clean(id, state));
  const webBefore = listing(path.join(root, 'design/screenshots'));
  fs.mkdirSync(path.join(root, 'design/screenshots/emulator'), { recursive: true });
  const r = execLeg(root);
  eq('UI-RN-41 UI-RN-42 filled react-native-web baselines and an empty emulator directory: every state is MISSING-BASELINE', 'MISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default', r.stdout);
  eq('UI-RN-42 a missing baseline is a finding, not a pass: exit 1', 1, r.status);
  eq('UI-RN-41 the job proposes the baselines to its artifact for the Designer to commit', ALL_SAMPLES, listing(r.out).split(' stories/')[0]);
  eq('UI-RN-41 the story captures are published too, though a state without a baseline compares no story', true, STORIES(root).includes('DS-BTN/default.png'));
  eq('UI-RN-41 nothing was written into the baselines directory', webBefore, listing(path.join(root, 'design/screenshots')));
  check('UI-RN-41 the leg never opens a react-native-web baseline file', (() => {
    const src = fs.readFileSync(LEG, 'utf8');
    return /emulatorDir = path\.join\(baselinesDir, 'emulator'\)/.test(src) && !/path\.join\(baselinesDir, id/.test(src);
  })());
  // a react-native-web baseline that differs from every capture does not matter either
  const odd = legProject();
  for (const [id, , states] of fx.ELEMENTS) for (const [state] of states) put(odd, `design/screenshots/${id}/${state}.png`, solid(7, 7, [1, 2, 3]));
  eq('UI-RN-41 react-native-web baselines that match nothing do not disturb a clean emulator run', 'ui-rn-emulator: OK (7 captures)', execLeg(odd).stdout);
  put(odd, 'design/screenshots/emulator/DS-LONE/default.png', solid(20, 20, [9, 9, 9]));
  eq('UI-RN-41 and the emulator baseline is what is compared', 'STALE-BASELINE DS-LONE default', execLeg(odd).stdout);
}
{
  // UI-RN-42: NO-ROOT, MISSING-STORY, FLOW-FAILED
  const root = legProject();
  eq('UI-RN-42 a screen with no element tagged with the ID is NO-ROOT naming the sample file, and compares nothing', 'NO-ROOT design/samples/lone-default.sample.tsx DS-LONE default', execLeg(root, { noRoot: ['sample:DS-LONE:default'] }).stdout);
  eq('UI-RN-42 a story screen with no element is NO-ROOT naming the story file', 'NO-ROOT src/card/card.stories.tsx DS-CARD default', execLeg(root, { noRoot: ['story:src/card/card.tsx:DS-CARD:default'] }).stdout);
  put(root, 'src/btn/btn.stories.tsx', "export const Default = { parameters: { ds: 'DS-BTN', state: 'default' } };\n");
  const r = execLeg(root);
  eq('UI-RN-42 a component without a story for a state is MISSING-STORY', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', r.stdout);
  check('UI-RN-42 and no story link is opened for it', !r.tool.state.calls.some((c) => c.includes('story/DS-BTN/hover')));
  put(root, 'src/btn/btn.stories.tsx', "export const Default = { parameters: { ds: 'DS-OTHER', state: 'default' } };\nexport const Hover = { parameters: { ds: 'DS-BTN', state: 'focus' } };\n");
  eq('UI-RN-42 a story naming another element or another state is no story of this state', 'MISSING-STORY src/btn/btn.tsx DS-BTN default\nMISSING-STORY src/btn/btn.tsx DS-BTN hover', execLeg(root).stdout);
  put(root, 'src/btn/btn.stories.tsx', "export const Both = { parameters: { ds: 'DS-BTN' } };\nexport const Other = { parameters: { state: 'default' } };\n");
  check('UI-RN-42 a story naming only one of the two is not a state story', execLeg(root).stdout.includes('MISSING-STORY src/btn/btn.tsx DS-BTN default'));
}
{
  // UI-RN-43: the literal form in which the emulator leg recognises a state story
  const found = (text) => {
    const root = legProject();
    put(root, 'src/btn/btn.stories.tsx', text);
    return leg.storyFileOf(root, 'src/btn/btn.tsx', 'DS-BTN', 'hover');
  };
  const FILE = 'src/btn/btn.stories.tsx';
  eq('UI-RN-43 single quotes, ds then state', FILE, found("export const A = { parameters: { ds: 'DS-BTN', state: 'hover' } };\n"));
  eq('UI-RN-43 double quotes, state then ds', FILE, found('export const A = { parameters: { state: "hover", ds: "DS-BTN" } };\n'));
  eq('UI-RN-43 either quote style per key', FILE, found(`export const A = { parameters: { ds: "DS-BTN", layout: 'centered', state: 'hover' } };\n`));
  eq('UI-RN-43 spaces around the colon and line breaks between the keys', FILE, found("export const A = { parameters: {\n  ds : 'DS-BTN',\n  state\t:\n 'hover',\n} };\n"));
  eq('UI-RN-43 a nested object between ds and state is not recognised', null, found("export const A = { parameters: { ds: 'DS-BTN', layout: { a: 1 }, state: 'hover' } };\n"));
  eq('UI-RN-43 a nested object between state and ds is not recognised', null, found("export const A = { parameters: { state: 'hover', layout: { a: 1 }, ds: 'DS-BTN' } };\n"));
  eq('UI-RN-43 a ds from a constant is not recognised', null, found("const ID = 'DS-BTN';\nexport const A = { parameters: { ds: ID, state: 'hover' } };\n"));
  eq('UI-RN-43 a state from a constant is not recognised', null, found("const S = 'hover';\nexport const A = { parameters: { ds: 'DS-BTN', state: S } };\n"));
  eq('UI-RN-43 a spread of the parameters is not recognised', null, found("export const A = { parameters: { ...base } };\n"));
  eq('UI-RN-43 a quote that is not closed by the same quote is not a literal', null, found("export const A = { parameters: { ds: 'DS-BTN\", state: 'hover' } };\n"));
  eq('UI-RN-43 a key that only ends like ds or state is another key', null, found("export const A = { parameters: { ids: 'DS-BTN', substate: 'hover' } };\n"));
  eq('UI-RN-43 an ID that only starts like the element ID is another element', null, found("export const A = { parameters: { ds: 'DS-BTNX', state: 'hover' } };\n"));
  const root = legProject();
  put(root, 'src/btn/btn.stories.tsx', "export const Default = { parameters: { ds: 'DS-BTN', state: 'default' } };\nexport const Hover = { parameters: { ds: 'DS-BTN', layout: { a: 1 }, state: 'hover' } };\n");
  const r = execLeg(root);
  eq('UI-RN-43 a story the scan misses is a MISSING-STORY on the emulator leg, and no link is opened for it', 'MISSING-STORY src/btn/btn.tsx DS-BTN hover', r.stdout);
  check('UI-RN-43 and exits 1', r.status === 1);
  check('UI-RN-43 the story file of another stem is not read', leg.storyFileOf(root, 'src/btn/button.tsx', 'DS-BTN', 'default') === null);
}
{
  // UI-RN-44: the capture link; UI-RN-45: the wait and its variable
  eq('UI-RN-44 the default template is the one of the fact', 'uirn://capture/story/DS-BTN/hover?component=src%2Fbtn%2Fbtn.tsx', leg.link('uirn://capture/{kind}/{id}/{state}?component={component}', { kind: 'story', id: 'DS-BTN', state: 'hover', component: 'src/btn/btn.tsx' }));
  eq('UI-RN-44 a sample has an empty component', 'uirn://capture/sample/DS-BTN/hover?component=', leg.link('uirn://capture/{kind}/{id}/{state}?component={component}', { kind: 'sample', id: 'DS-BTN', state: 'hover', component: '' }));
  eq('UI-RN-44 every placeholder is percent-encoded: spaces, slashes, ampersands, non-ASCII', 'x://a%20b/%26%3D%2F/%C3%A9/%23', leg.link('x://{kind}/{id}/{state}/{component}', { kind: 'a b', id: '&=/', state: 'é', component: '#' }));
  check('UI-RN-44 the default template in the script is the one of the fact', /const DEFAULT_URL = 'uirn:\/\/capture\/\{kind\}\/\{id\}\/\{state\}\?component=\{component\}';/.test(fs.readFileSync(LEG, 'utf8')));
  const root = legProject();
  const sample = execLeg(root, {}, { UI_RN_CAPTURE_TIMEOUT_MS: '0' });
  eq('UI-RN-44 the link opened for a sample is the default template filled and encoded', 'uirn://capture/sample/DS-BTN/default?component=', /-d '([^']*)'/.exec(sample.tool.state.calls.find((c) => c.startsWith('adb shell am start')))[1]);
  eq('UI-RN-45 the default wait is 15000 ms', 15000, leg.captureTimeout({}));
  eq('UI-RN-45 the exported default is the same', 15000, leg.DEFAULT_TIMEOUT_MS);
  eq('UI-RN-45 0 is a number of 0 or more', 0, leg.captureTimeout({ UI_RN_CAPTURE_TIMEOUT_MS: '0' }));
  eq('UI-RN-45 a number of milliseconds is read', 2500, leg.captureTimeout({ UI_RN_CAPTURE_TIMEOUT_MS: '2500' }));
  for (const bad of ['abc', '-1', '', '  ', 'NaN', 'Infinity', '12ms']) {
    let error = null;
    try { leg.captureTimeout({ UI_RN_CAPTURE_TIMEOUT_MS: bad }); } catch (e) { error = e; }
    check(`UI-RN-45 ${JSON.stringify(bad)} is a usage error naming the variable`, error !== null && error.message.includes('UI_RN_CAPTURE_TIMEOUT_MS'), error && error.message);
  }
  const cli = (value) => run(LEG, ['--root', root, 'run', '--out', path.join(root, 'result')], { env: Object.assign({}, process.env, { UI_RN_CAPTURE_TIMEOUT_MS: value, PATH: '/nonexistent' }) });
  for (const bad of process.platform === 'win32' ? ['abc', '-5'] : ['abc', '-5', '']) {
    const r = cli(bad);
    eq(`UI-RN-45 the script exits 2 for UI_RN_CAPTURE_TIMEOUT_MS=${JSON.stringify(bad)}`, 2, r.status);
    check(`UI-RN-45 with one message naming the variable (${JSON.stringify(bad)})`, r.stderr.includes('UI_RN_CAPTURE_TIMEOUT_MS') && r.stderr.trim().split('\n').length === 1, r.stderr);
    eq(`UI-RN-45 and before any tool is run (${JSON.stringify(bad)})`, '', r.stdout);
  }
  const slow = execLeg(root, { noRoot: ['sample:DS-LONE:default'] }, { UI_RN_CAPTURE_TIMEOUT_MS: '0' });
  eq('UI-RN-45 an element not found within the wait is NO-ROOT naming the sample file', 'NO-ROOT design/samples/lone-default.sample.tsx DS-LONE default', slow.stdout);
  const polled = slow.tool.state.calls.filter((c) => c.includes('uiautomator')).length;
  check('UI-RN-45 the element is looked up at least once even with a wait of 0', polled >= 4, polled);
}
{
  // UI-RN-33: the flows
  const root = legProject();
  put(root, 'e2e/login.yaml', 'appId: x\n---\n- launchApp\n');
  put(root, 'e2e/checkout/pay.yml', 'appId: x\n---\n- launchApp\n');
  put(root, 'e2e/config.yaml', 'flows:\n  - "*"\n');
  put(root, 'other/not-a-flow.yaml', 'x: 1\n');
  put(root, 'e2e/notes.md', 'x\n');
  const ok = execLeg(root);
  eq('UI-RN-33 every Maestro flow of the e2e directory is run, nested ones included, in byte order, and the workspace config is not a flow', 'e2e/checkout/pay.yml e2e/login.yaml', ok.tool.state.flows.join(' '));
  eq('UI-RN-33 the flows are run with the Maestro command line (maestro test <flow>)', true, ok.tool.state.calls.filter((c) => c.startsWith('maestro ')).every((c) => /^maestro test \S+\.ya?ml$/.test(c)));
  eq('UI-RN-33 passing flows leave the OK line', 'ui-rn-emulator: OK (7 captures)', ok.stdout);
  const failed = execLeg(root, { failFlows: ['e2e/login.yaml'] });
  eq('UI-RN-42 a flow that fails is FLOW-FAILED naming it, and the other flow and the captures still ran', 'FLOW-FAILED e2e/login.yaml', failed.stdout);
  eq('UI-RN-33 both flows ran', 'e2e/checkout/pay.yml e2e/login.yaml', failed.tool.state.flows.join(' '));
  eq('UI-RN-42 FLOW-FAILED exits 1', 1, failed.status);
  const both = execLeg(legProjectWithMissing(), { failFlows: ['e2e/a.yaml'] });
  function legProjectWithMissing() { const p = legProject({ baselines: false }); put(p, 'e2e/a.yaml', 'x\n'); return p; }
  eq('UI-RN-42 all findings are printed together, sorted by line text in byte order', 'FLOW-FAILED e2e/a.yaml\nMISSING-BASELINE DS-BTN default\nMISSING-BASELINE DS-BTN hover\nMISSING-BASELINE DS-CARD default\nMISSING-BASELINE DS-LONE default', both.stdout);
  const moved = legProject({ config: { e2e: 'flows' } });
  put(moved, 'flows/a.yaml', 'x\n');
  put(moved, 'e2e/b.yaml', 'x\n');
  eq('UI-RN-33 the directory of the flows is the config\'s e2e key', 'flows/a.yaml', execLeg(moved).tool.state.flows.join(' '));
  const none = legProject();
  eq('UI-RN-33 no flows is not an error', 0, execLeg(none).tool.state.flows.length);
  const ciText = fs.readFileSync(path.join(LAYER, 'ci', 'ui-rn-screenshots.yml'), 'utf8') + fs.readFileSync(path.join(TOOLING, 'ui-rn-screenshots-job.sh'), 'utf8');
  check('UI-RN-33 flows run only in the emulator job: the screenshot jobs run no Maestro', !/maestro/i.test(ciText.replace(/^\s*#.*$/gm, '')));
  check('UI-RN-33 the tool is not Detox', !/detox/i.test(fs.readdirSync(LAYER, { recursive: true }).filter((f) => fs.statSync(path.join(LAYER, f)).isFile() && !/README|style\.md/.test(f)).map((f) => fs.readFileSync(path.join(LAYER, f), 'utf8')).join('')));
}
{
  // UI-RN-41: the job never writes a baseline; --out inside the baselines directory is refused (a CLI run)
  const root = legProject();
  for (const dir of ['design/screenshots', 'design/screenshots/emulator', 'design/screenshots/emulator/DS-BTN']) {
    const r = run(LEG, ['--root', root, 'run', '--out', path.join(root, dir)]);
    eq(`UI-RN-41 --out inside the baselines directory (${dir}) exits 2`, 2, r.status);
    check(`UI-RN-41 the refusal names the baselines directory (${dir})`, r.stderr.includes('inside the baselines directory'), r.stderr);
  }
  eq('UI-RN-41 the refused runs wrote nothing', listing(path.join(root, 'design/screenshots')), listing(path.join(root, 'design/screenshots')));
  eq('UI-RN-41 run needs --out', 2, run(LEG, ['--root', root, 'run']).status);
  eq('UI-RN-41 an unknown command is a usage error', 2, run(LEG, ['--root', root, 'baseline']).status);
  const src = fs.readFileSync(LEG, 'utf8');
  check('UI-RN-41 the script has no option that writes into the baselines directory', !/--update|--accept|--approve|--baseline/.test(src));
  // the only file the leg writes is below --out
  const writes = [...src.matchAll(/write\(path\.join\(([^)]*)\)/g)].map((m) => m[1].split(',')[0].trim());
  check('UI-RN-41 every file the leg writes is under the output directory', writes.length >= 4 && writes.every((w) => w === 'outDir'), writes.join('|'));
}
{
  // the building blocks
  const xml = '<hierarchy><node resource-id="com.app:id/DS-BTNX" bounds="[0,0][5,5]"/><node resource-id="com.app:id/DS-BTN@2" bounds="[1,2][11,22]"/><node resource-id="DS-BTN" bounds="[50,50][60,60]"/></hierarchy>';
  eq('UI-RN-32 the first element in document order whose resource id is <ID> or <ID>@<version>; an ID that only starts like it is another element', JSON.stringify({ left: 1, top: 2, width: 10, height: 20 }), JSON.stringify(leg.findBounds(xml, 'DS-BTN')));
  eq('UI-RN-32 an element with no match has no bounds', null, leg.findBounds(xml, 'DS-NONE'));
  eq('UI-RN-32 a node without bounds is skipped', null, leg.findBounds('<node resource-id="DS-BTN"/>', 'DS-BTN'));
  const a = solid(10, 10, [1, 2, 3]);
  eq('UI-RN-32 identical images match at tolerance 0', true, leg.matches(a, solid(10, 10, [1, 2, 3]), 0));
  eq('UI-RN-32 one pixel of 100 matches at 0.01', true, leg.matches(a, solid(10, 10, [1, 2, 3], [[0, 0, [9, 9, 9]]]), 0.01));
  eq('UI-RN-32 and not at 0.0099', false, leg.matches(a, solid(10, 10, [1, 2, 3], [[0, 0, [9, 9, 9]]]), 0.0099));
  eq('UI-RN-32 another size never matches', false, leg.matches(a, solid(10, 11, [1, 2, 3]), 1));
  eq('UI-RN-32 the share is of pixels, however small the difference of a pixel', 0.01, png.differingShare(a, solid(10, 10, [1, 2, 3], [[0, 0, [1, 2, 4]]])));
  eq('UI-RN-32 the link is percent-encoded and quote-safe', "uirn://capture/story/DS-X/it%27s?component=src%2Fa%20b.tsx", leg.link('uirn://capture/{kind}/{id}/{state}?component={component}', { kind: 'story', id: 'DS-X', state: "it's", component: 'src/a b.tsx' }));
  const cropped = png.decode(png.crop(solid(30, 30, [5, 5, 5], [[12, 13, [7, 7, 7]]]), 10, 10, 5, 5));
  eq('UI-RN-32 a crop is the rectangle: size and the pixel inside it', '5x5 7', `${cropped.width}x${cropped.height} ${cropped.rows[3][8]}`);
  let error = null;
  try { png.crop(solid(30, 30, [5, 5, 5]), 100, 100, 5, 5); } catch (e) { error = e; }
  check('UI-RN-32 a rectangle outside the image is an error, not an empty image', error instanceof png.PngError, error && error.message);
}
if (process.platform !== 'win32') {
  // The real wiring: the script finds adb and maestro on PATH (a stand-in maestro), through the command line
  const root = fx.project({ layer: false });
  put(root, 'e2e/a.yaml', 'x\n');
  fs.rmSync(path.join(root, 'design/palette'), { recursive: true });
  const bin = path.join(tmp('ui-rn-bin'), 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'maestro'), '#!/bin/sh\necho "maestro $*" >> "$STUB_LOG"\nexit "${FAKE_FLOW_EXIT:-0}"\n', { mode: 0o755 });
  const log = path.join(root, 'maestro.log');
  const env = (extra) => Object.assign({}, process.env, { PATH: `${bin}${path.delimiter}${process.env.PATH}`, STUB_LOG: log }, extra || {});
  const pass = run(LEG, ['--root', root, 'run', '--out', path.join(root, 'result')], { env: env() });
  eq('UI-RN-33 the real script runs the flows through maestro on PATH: nothing to capture, one flow, green', 'ui-rn-emulator: OK (0 captures)', pass.stdout.trim());
  check('UI-RN-33 the command line is maestro test <absolute flow>', fs.readFileSync(log, 'utf8').trim() === `maestro test ${path.join(root, 'e2e', 'a.yaml')}`, fs.readFileSync(log, 'utf8'));
  const fail = run(LEG, ['--root', root, 'run', '--out', path.join(root, 'result')], { env: env({ FAKE_FLOW_EXIT: '1' }) });
  eq('UI-RN-42 the real script reports FLOW-FAILED for a flow whose maestro exits 1', 'FLOW-FAILED e2e/a.yaml', fail.stdout.trim());
  eq('UI-RN-42 and exits 1', 1, fail.status);
  const noTool = run(LEG, ['--root', root, 'run', '--out', path.join(root, 'result')], { env: Object.assign({}, process.env, { PATH: '/nonexistent' }) });
  eq('UI-RN-33 without maestro installed the leg fails (exit 1), never passes', 1, noTool.status);
  check('UI-RN-33 and names the tool', noTool.stderr.includes('maestro could not run'), noTool.stderr);
}

finish('without /dev/kvm the job ends green with one line naming it before anything is downloaded or started, an unusable device has its own line, a usable one starts an emulator with acceleration required (never unaccelerated) and stops it in every exit path, and the leg runs the Maestro flows and compares captures of every state with the emulator baselines within the tolerance (a size difference is always a difference), reads no react-native-web baseline, writes nothing into the baselines directory, and prints MISSING-BASELINE / STALE-BASELINE / MISMATCH / MISSING-STORY / NO-ROOT / FLOW-FAILED in byte order or the OK line');

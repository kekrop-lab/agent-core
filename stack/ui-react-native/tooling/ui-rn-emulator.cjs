#!/usr/bin/env node
// ui-rn-emulator.cjs — the emulator leg of the release checkpoint, run against an Android emulator that is already
// booted and has the app installed (ui-rn-emulator-job.sh does both; facts UI-RN-32, UI-RN-33, UI-RN-41, UI-RN-42).
// The specification of record is that fact set; where this file and it differ, the contract wins.
//
//   node ui-rn-emulator.cjs run --out <dir> [--root <dir>]
//   node ui-rn-emulator.cjs viewport [--root <dir>]
//
// run       1. runs every Maestro flow of the `e2e` directory (`maestro test <flow>`); a flow that fails is
//              `FLOW-FAILED <flow>`;
//           2. for every element of the palette and every state of its current spec, opens the app on that state's
//              sample, captures the bounding box of the element whose testID is the element ID, and compares the
//              capture with the emulator baseline `<baselines>/emulator/<ID>/<state>.png`; then does the same for
//              the state story of every component that declares the element. It never reads a react-native-web
//              baseline (`<baselines>/<ID>/<state>.png`) and writes nothing into the baselines directory (an --out
//              inside it is refused, exit 2).
//           A capture equals its baseline when it has the baseline's size and at most the `tolerance` share of its
//           pixels differs. Findings, one per line, sorted by line text in byte order, exit 1:
//             MISSING-BASELINE <ID> <state>          no emulator baseline yet
//             STALE-BASELINE <ID> <state>            the sample capture differs from the baseline
//             MISMATCH <component> <ID> <state>      the story capture differs from the baseline
//             MISSING-STORY <component> <ID> <state> the component has no story for the state
//             NO-ROOT <file> <ID> <state>            the screen has no element tagged with the ID
//             FLOW-FAILED <flow>                     a Maestro flow failed
//           A clean run prints `ui-rn-emulator: OK (<N> captures)`, N being the captures compared with a baseline.
//           Into --out go the sample captures `<ID>/<state>.png` (the proposed emulator baselines: the Designer copies
//           them into `<baselines>/emulator/`), `stories/<component>/<ID>/<state>.png` and `diff/...`.
// viewport  prints `<width>x<height>` of the config, which the job sets on the emulator.
// Exit: 0 clean; 1 findings or the run could not be carried out; 2 usage error or bad config.
//
// The contract with the consumer's app is the facts, not this header: the capture link and the variable
// UI_RN_CAPTURE_URL (UI-RN-44), the wait UI_RN_CAPTURE_TIMEOUT_MS and NO-ROOT (UI-RN-45), the display set to the
// viewport at 160 dpi by the job (UI-RN-46), and the literal form in which a state story is recognised (UI-RN-43).
// The tools are `adb` and `maestro` on PATH; no other seam exists (UI-RN-34).

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const linkage = require('../../ui/tooling/ui-linkage.cjs');
const png = require('../../ui/tooling/ui-png.cjs');
const { isInside, listFiles } = require('../../ui/tooling/ui-files.cjs');
const { ConfigError, loadConfig } = require('./ui-rn-config.cjs');

const { UsageError, cmp } = linkage;
const NAME = 'ui-rn-emulator';
const DEFAULT_URL = 'uirn://capture/{kind}/{id}/{state}?component={component}';
const POLL_MS = 500;
const DEFAULT_TIMEOUT_MS = 15000;

class FailError extends Error {}

// The tool runs `adb`/`maestro` as the process finds them on PATH.
function spawnTool(command, args, options) {
  const r = cp.spawnSync(command, args, Object.assign({ maxBuffer: 256 * 1024 * 1024 }, options));
  if (r.error) throw new FailError(`${command} could not run: ${r.error.message}`);
  return r;
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function link(template, parts) {
  const enc = (s) => encodeURIComponent(s).replace(/'/g, '%27');
  return template.replace(/\{(kind|component|id|state)\}/g, (_, k) => enc(parts[k]));
}

// The bounds of the first node whose resource id is <id> or <id>@<version> in a uiautomator dump, or null.
function findBounds(xml, id) {
  for (const m of xml.matchAll(/<node\b[^>]*>/g)) {
    const rid = /\bresource-id="([^"]*)"/.exec(m[0]);
    const bounds = /\bbounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(m[0]);
    if (!rid || !bounds) continue;
    const value = rid[1].replace(/^.*:id\//, '').trim();
    if (value === id || value.startsWith(`${id}@`)) {
      const [l, t, r, b] = bounds.slice(1).map(Number);
      return { left: l, top: t, width: r - l, height: b - t };
    }
  }
  return null;
}

// Opens the link, waits for the element, and returns the PNG of its bounding box, or null when it never shows.
function capture(url, id, timeoutMs, tool) {
  const start = tool('adb', ['shell', `am start -W -a android.intent.action.VIEW -d '${url}'`]);
  if (start.status !== 0) throw new FailError(`adb could not open ${url}: ${String(start.stderr || start.stdout).trim().split('\n')[0]}`);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const dump = tool('adb', ['exec-out', 'uiautomator', 'dump', '/dev/tty'], { encoding: 'utf8' });
    const box = dump.status === 0 ? findBounds(dump.stdout, id) : null;
    if (box !== null && box.width > 0 && box.height > 0) {
      const shot = tool('adb', ['exec-out', 'screencap', '-p']);
      if (shot.status !== 0) throw new FailError('adb could not take a screenshot');
      try {
        return png.crop(shot.stdout, box.left, box.top, box.width, box.height);
      } catch (e) {
        throw new FailError(`the screenshot of ${id} cannot be cropped: ${e.message}`);
      }
    }
    if (Date.now() >= deadline) return null;
    sleep(POLL_MS);
  }
}

// A capture equals a baseline when it has the baseline's size and at most `tolerance` of the pixels differ.
function matches(shot, baseline, tolerance) {
  if (png.same(shot, baseline)) return true;
  const share = png.differingShare(shot, baseline);
  return share !== null && share <= tolerance;
}

// Does the stories file(s) of `component` declare a story with ds and state? Returns the story file (repository
// path) that names both in one parameters object, or null. The files are `dir/stem.stories.<ext>` beside `dir/stem.<ext>`.
function storyFileOf(root, component, id, state) {
  const dir = path.posix.dirname(component);
  const ext = path.posix.extname(component);
  const stem = path.posix.basename(component, ext);
  let entries;
  try { entries = fs.readdirSync(path.join(root, ...dir.split('/'))); } catch (_) { return null; }
  // UI-RN-43: `ds` and `state` as string literals (single or double quoted, the same quote on both ends), either
  // order, with no brace between the two keys; anything else (a constant, a spread, a nested object) is not seen.
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const literal = (key, value) => `(?<![\\w$])${key}\\s*:\\s*(?:'${esc(value)}'|"${esc(value)}")`;
  const dsRe = literal('ds', id);
  const stateRe = literal('state', state);
  const both = new RegExp(`${dsRe}[^{}]*${stateRe}|${stateRe}[^{}]*${dsRe}`);
  for (const name of entries.sort(cmp)) {
    if (!name.startsWith(`${stem}.stories.`)) continue;
    const rel = dir === '.' ? name : `${dir}/${name}`;
    if (both.test(fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8'))) return rel;
  }
  return null;
}

// UI-RN-45: the wait for the root, from UI_RN_CAPTURE_TIMEOUT_MS (default 15000 ms). A value that is not a number of 0
// or more (an empty string, text, a negative number, NaN) is a usage error naming the variable.
function captureTimeout(env) {
  const raw = env.UI_RN_CAPTURE_TIMEOUT_MS;
  if (raw === undefined) return DEFAULT_TIMEOUT_MS;
  const n = raw.trim() === '' ? NaN : Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new UsageError(`UI_RN_CAPTURE_TIMEOUT_MS must be a number of milliseconds, 0 or more, got ${JSON.stringify(raw)}`);
  return n;
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function cmdRun(o, tool = spawnTool) {
  const cfg = loadConfig(o.root);
  const outDir = path.resolve(o.out);
  const baselinesDir = path.join(o.root, ...cfg.baselines.split('/'));
  if (isInside(baselinesDir, outDir)) {
    throw new UsageError(`--out ${JSON.stringify(o.out)} is inside the baselines directory ${cfg.baselines}; the job never writes a baseline`);
  }
  const emulatorDir = path.join(baselinesDir, 'emulator');
  const built = linkage.buildMap(o.root);
  if (built.malformed) throw new FailError(built.malformed.join('\n'));
  const palette = linkage.readPalette(o.root).elements;
  const template = process.env.UI_RN_CAPTURE_URL || DEFAULT_URL;
  const timeoutMs = captureTimeout(process.env);
  const findings = [];
  let compared = 0;

  // The flows (UI-RN-33): every Maestro YAML under the e2e directory but the workspace config.
  const flows = [...listFiles(o.root, cfg.e2e, '.yaml'), ...listFiles(o.root, cfg.e2e, '.yml')]
    .filter((f) => !/(^|\/)config\.ya?ml$/.test(f)).sort(cmp);
  for (const flow of flows) {
    const r = tool('maestro', ['test', path.join(o.root, ...flow.split('/'))], { stdio: ['ignore', 'inherit', 'inherit'] });
    if (r.status !== 0) findings.push(`FLOW-FAILED ${flow}`);
  }

  // The captures (UI-RN-32, UI-RN-41, UI-RN-42): the full set, never a react-native-web baseline.
  for (const id of [...palette.keys()].sort(cmp)) {
    for (const state of palette.get(id).states) {
      const baselineFile = path.join(emulatorDir, id, `${state.name}.png`);
      const baseline = fs.existsSync(baselineFile) ? fs.readFileSync(baselineFile) : null;
      const sample = capture(link(template, { kind: 'sample', component: '', id, state: state.name }), id, timeoutMs, tool);
      if (sample === null) { findings.push(`NO-ROOT ${state.sample} ${id} ${state.name}`); continue; }
      write(path.join(outDir, id, `${state.name}.png`), sample);
      if (baseline === null) {
        findings.push(`MISSING-BASELINE ${id} ${state.name}`);
      } else {
        compared++;
        if (!matches(sample, baseline, cfg.tolerance)) {
          findings.push(`STALE-BASELINE ${id} ${state.name}`);
          const d = png.diff(baseline, sample);
          if (d !== null) write(path.join(outDir, 'diff', id, `${state.name}.png`), d);
        }
      }
      for (const component of built.map.elements[id].components) {
        const storyFile = storyFileOf(o.root, component, id, state.name);
        if (storyFile === null) { findings.push(`MISSING-STORY ${component} ${id} ${state.name}`); continue; }
        const story = capture(link(template, { kind: 'story', component, id, state: state.name }), id, timeoutMs, tool);
        if (story === null) { findings.push(`NO-ROOT ${storyFile} ${id} ${state.name}`); continue; }
        write(path.join(outDir, 'stories', ...component.split('/'), id, `${state.name}.png`), story);
        // A state without a baseline compares no story: there is nothing to judge it against.
        if (baseline === null) continue;
        compared++;
        if (!matches(story, baseline, cfg.tolerance)) {
          findings.push(`MISMATCH ${component} ${id} ${state.name}`);
          const d = png.diff(baseline, story);
          if (d !== null) write(path.join(outDir, 'diff', ...component.split('/'), id, `${state.name}.png`), d);
        }
      }
    }
  }

  const unique = [...new Set(findings)].sort(cmp);
  if (unique.length > 0) {
    process.stdout.write(unique.join('\n') + '\n');
    return 1;
  }
  process.stdout.write(`${NAME}: OK (${compared} captures)\n`);
  return 0;
}

function cmdViewport(o) {
  const { width, height } = loadConfig(o.root).viewport;
  process.stdout.write(`${width}x${height}\n`);
  return 0;
}

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), out: null };
  const value = (i, name) => {
    if (i + 1 >= argv.length) throw new UsageError(`option ${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') o.root = path.resolve(value(i++, a));
    else if (a === '--out') o.out = value(i++, a);
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (o.command === null) o.command = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (o.command !== 'run' && o.command !== 'viewport') {
    throw new UsageError(`missing or unknown command ${JSON.stringify(o.command)} (one of: run, viewport)`);
  }
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  if (o.command === 'run' && o.out === null) throw new UsageError('run needs --out <dir>');
  return o;
}

function main() {
  try {
    const o = parseArgs(process.argv.slice(2));
    process.exitCode = o.command === 'run' ? cmdRun(o) : cmdViewport(o);
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`${NAME}: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof FailError) {
      process.stderr.write(e.message.split('\n').map((l) => `${NAME}: ${l}\n`).join(''));
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

// cmdRun takes the process runner as its second argument so that the cases of the layer drive it without a device.
module.exports = { cmdRun, findBounds, matches, link, storyFileOf, captureTimeout, DEFAULT_TIMEOUT_MS };

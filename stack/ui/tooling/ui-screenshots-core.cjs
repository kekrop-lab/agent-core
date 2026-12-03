// ui-screenshots-core.cjs — the pixel screenshot check of the platform layers that render in a browser: which
// elements a run covers (`select`) and whether the Designer's samples, the baselines and the components' stories
// agree (`compare`). One implementation for stack/ui-web (facts UI-WEB-25..38) and stack/ui-react-native (UI-RN-18..23);
// each layer's `*-screenshots.cjs` is a few lines that pass its profile to `main`. Not a command: it is required.
// The specification of record is those fact sets; where this file and that contract differ, the contract wins.
//
//   <script> select (--target <ref> | --full) [--root <dir>]
//   <script> compare --elements <file> --out <dir> [--storybook <dir>] [--renderer <module>] [--release] [--root <dir>]
//   <script> check-elements --elements <file> [--root <dir>]
//
// select   prints the element IDs of the run, one per line in byte order, or the single line
//          `<name>: skipped (no affected element)` for an empty set. The affected components come from
//          ui-affected.cjs and the elements from ui-linkage.cjs (no second parser of either).
// compare  takes the IDs select printed, renders every sample of every state and the story of every
//          component that declares the element, and compares each with the committed baseline. It writes
//          into --out only: `<ID>/<state>.png` the rendering of each sample (the proposed baselines),
//          `stories/<component>/<ID>/<state>.png` each story image compared, `diff/...` a difference
//          image for each mismatch. A baseline is `design/baselines/<state>.png` in the folder of the entity
//          (UI-SCB-1). It has no option that writes a baseline and refuses an --out inside the `design/baselines`
//          folder of any entity (exit 2, UI-SCB-2). Without --release, a MISMATCH of a component that declares the element at a
//          plain-integer version below the current one (the DEBT condition of ui-linkage.cjs, read from its map) is
//          printed as the non-failing `DEBT-MISMATCH <component> <ID>@<declared> <state>, current version is <current>`
//          (UI-WEB-53, UI-WEB-62); a MISSING-STORY of such a component is likewise the non-failing
//          `DEBT-MISSING-STORY <component> <ID>@<declared> <state>, current version is <current>` (UI-WEB-61); --release,
//          which only the release jobs pass, makes both ordinary failing findings (UI-WEB-34). NO-ROOT, and a finding of a
//          component at the current version or at a declaration DEBT does not cover, stay failing (UI-WEB-63).
//          With the profile option `undeclaredState` (the web layer only, UI-WEB-126) compare also prints
//          `UNDECLARED-STATE <file> <entity> <state>` (UI-WEB-125) for a story whose `state` no state of its entity declares:
//          without --release it judges the stories of the components of the selected elements, which the run opens anyway;
//          with --release every story entry of the build, read through the renderer's `storyParams`.
// The renderer serves up to `UI_RENDER_WORKERS` calls at once (default 4, 1 = serial; UI-WEB-132, UI-LAY-8): the states of the run are
// rendered by that many workers, each state serial inside, and the findings, the files and the exit code are those of the serial run
// (UI-WEB-133, UI-LAY-9). A bad value is exit 2 naming the variable (UI-LAY-11).
// Exit: 0 success; 1 findings, or the run could not be carried out (printed); 2 usage error or bad config.
//
// --storybook is the directory of the built Storybook (default storybook-static). --renderer names a
// module in the shape described in the layer's renderer module, resolved from the current directory; it exists
// for the tests of the layer only (no environment variable selects a renderer, the CI jobs never pass the flag).
//
// The profile of a layer: { name, configRel, ConfigError, loadConfig(root) -> {tokens, style, viewport},
// tolerance(config) -> {channelTolerance, pixelTolerance}, defaultRenderer() -> module, RunError } — `name` is the script's name (the prefix of every line it prints),
// `RunError` the class of a failure to carry the run out (a browser that cannot start), `tolerance` the bounded
// comparison of images (ui-png.cjs `compare`): the web layer reads it from its config, the React Native layer
// fixes both at 0 (exact). A `STALE-BASELINE` line of two images of the same size ends with
// ` max-delta=<D> pixels=<K>`. The optional `undeclaredState: true` switches the UNDECLARED-STATE check on (the web layer sets it,
// the React Native layer does not).

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const linkage = require('./ui-linkage.cjs');
const affected = require('./ui-affected.cjs');
const png = require('./ui-png.cjs');
const { isInside } = require('./ui-files.cjs');
const { discover } = require('./ui-entities.cjs');
const { readWorkerCount, runPool } = require('./ui-workers.cjs');

const { UsageError, cmp } = linkage;
const AFFECTED_SCRIPT = path.join(__dirname, 'ui-affected.cjs');
const DEBT_MISMATCH = 'DEBT-MISMATCH ';
const DEBT_MISSING_STORY = 'DEBT-MISSING-STORY ';
const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

class FailError extends Error {}

// ---------------------------------------------------------------------------
// Palette and map
// ---------------------------------------------------------------------------

// The palette (with states and sample pointers) and the linkage map, read by the reader of stack/ui.
function loadProject(root) {
  const built = linkage.buildMap(root);
  if (built.malformed) throw new FailError(built.malformed.join('\n'));
  const read = linkage.readPalette(root);
  return { lcfg: built.cfg, map: built.map, tsconfig: built.tsconfig, palette: read.elements, entries: read.entries };
}

// ---------------------------------------------------------------------------
// Baselines (UI-SCB-1, UI-SCB-2): the baseline of a state is `design/baselines/<state>.png` in the folder of the entity
// ---------------------------------------------------------------------------

// The repo-relative path of the baseline of one state of a palette element (a base element or a block).
function baselineRel(el, stateName) {
  return `${el.dir}/design/baselines/${stateName}.png`;
}

// UI-SCB-2: --out inside the `design/baselines` folder of any entity (every level, whether or not its passport is
// valid) is a usage error, so no run proposes a baseline over a committed one. Shared by compare and by the
// accessibility gate, which writes to --out as well.
function assertOutOutsideBaselines(root, out) {
  const outDir = path.resolve(out);
  for (const e of discover(root).entries) {
    const dir = `${e.path}/design/baselines`;
    if (isInside(path.join(root, ...dir.split('/')), outDir)) {
      throw new UsageError(`--out ${JSON.stringify(out)} is inside the baselines folder ${dir} of an entity; the check never writes a baseline`);
    }
  }
}

// ---------------------------------------------------------------------------
// select (UI-WEB-31, UI-WEB-32, UI-WEB-36; UI-RN-21..23)
// ---------------------------------------------------------------------------

// UI-WEB-36: a token change and a style layer file nobody lists must each be a full run, which holds
// only when the affected config covers both directories.
function checkAffectedConfig(root, profile, layerCfg) {
  const aff = affected.loadConfig(root);
  if (affected.matchEntry(aff.tokens, layerCfg.tokens) === null) {
    throw new UsageError(`config: key "tokens" of .claude/ui-affected.json must cover the tokens directory ${JSON.stringify(layerCfg.tokens)} of ${profile.configRel}`);
  }
  if (affected.matchEntry(aff.roots, layerCfg.style) === null) {
    throw new UsageError(`config: key "roots" of .claude/ui-affected.json must cover the style directory ${JSON.stringify(layerCfg.style)} of ${profile.configRel}`);
  }
}

// Runs ui-affected.cjs with the target and returns its verdict.
function runAffected(root, target) {
  const r = cp.spawnSync(process.execPath, [AFFECTED_SCRIPT, '--target', target, '--root', root, '--json'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status === 2) throw new UsageError(r.stderr.trim().replace(/^ui-affected: /, ''));
  if (r.status !== 0) throw new FailError(r.stderr.trim() || 'ui-affected.cjs reached no verdict');
  return JSON.parse(r.stdout);
}

function cmdSelect(profile, o) {
  const layerCfg = profile.loadConfig(o.root);
  checkAffectedConfig(o.root, profile, layerCfg);
  const { map, palette, entries } = loadProject(o.root);
  const ids = new Set();
  if (o.full) {
    for (const id of palette.keys()) ids.add(id);
  } else {
    const verdict = runAffected(o.root, o.target);
    if (verdict.verdict === 'full') {
      for (const id of palette.keys()) ids.add(id);
    } else {
      // Every element declared by a component the verdict lists.
      for (const c of verdict.components) for (const id of Object.keys((map.components[c] || { implements: {} }).implements)) if (palette.has(id)) ids.add(id);
    }
    // Plus every element whose own files changed: a new or restyled element no component declares yet.
    const changed = new Set(affected.changedPaths(o.root, o.target));
    for (const [id, el] of palette) {
      // The resolved styles (a base stylesheet restyles the derived element) but only the element's OWN samples:
      // a base sample is never a file of the derived element (UI-PAL-12).
      const own = [el.path, ...el.styles, ...el.ownStates.map((s) => s.sample)];
      if (own.some((p) => changed.has(p))) ids.add(id);
    }
    // UI-WEB-39 / UI-RN-21: the layer config can alter every image, so it selects every element.
    if (changed.has(profile.configRel)) for (const id of palette.keys()) ids.add(id);
    // UI-SCB-3: a file added, edited or deleted anywhere in the `design/` subfolder of a base element or a block
    // (passport, stylesheet, samples, baselines) selects that element, so a commit of baselines is itself verified.
    // A screen and a layout have no ID, so the palette (base elements and blocks) lacks them and they select nothing; a path in no
    // entity folder selects nothing either.
    for (const e of entries) {
      if (!palette.has(e.id)) continue;
      const prefix = `${e.path}/design/`;
      for (const p of changed) if (p.startsWith(prefix)) ids.add(e.id);
    }
  }
  if (ids.size === 0) {
    process.stdout.write(`${profile.name}: skipped (no affected element)\n`);
    return 0;
  }
  process.stdout.write([...ids].sort(cmp).join('\n') + '\n');
  return 0;
}

// ---------------------------------------------------------------------------
// compare (UI-WEB-25..30; UI-RN-18..20)
// ---------------------------------------------------------------------------

function readElements(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { throw new UsageError(`--elements ${JSON.stringify(file)} is unreadable: ${e.message}`); }
  const ids = [];
  for (const line of text.split(/\r?\n/)) {
    const id = line.trim();
    if (id === '') continue;
    if (!ID_RE.test(id)) throw new UsageError(`--elements ${JSON.stringify(file)}: ${JSON.stringify(id)} is not an element ID (a file holding the output of select)`);
    ids.push(id);
  }
  return [...new Set(ids)].sort(cmp);
}

// check-elements (UI-WEB-138): the cheap half of compare's own refusal, with no browser and no Storybook, so a list with an unknown ID
// is refused before anything expensive starts. It reads the linkage config and the palette passports (and the files they point at)
// and nothing else: no tsconfig and no component scan, which its verdict does not use, so a tree holding only those files is enough
// (the on-demand tool of MCP-PIPE-13 relies on that). A malformed passport is exit 1 as in compare; an ID the palette of --root lacks is
// exit 2 naming every such ID.
function cmdCheckElements(profile, o) {
  const wanted = readElements(path.resolve(o.elements));
  if (wanted.length === 0) throw new UsageError(`--elements ${JSON.stringify(o.elements)} holds no element ID`);
  const read = linkage.readPalette(o.root);
  if (read.malformed.length > 0) throw new FailError(linkage.malformedLines(read).join('\n'));
  const palette = read.elements;
  const unknown = wanted.filter((id) => !palette.has(id));
  if (unknown.length > 0) {
    throw new UsageError(`--elements: not an element of the palette: ${unknown.join(', ')}`);
  }
  process.stdout.write(`${profile.name}: check-elements OK (${wanted.length} element${wanted.length === 1 ? '' : 's'})\n`);
  return 0;
}

function stripDot(p) {
  return p.replace(/^\.\//, '');
}

// The story entries of a built Storybook (index.json, type "story"): [{id, importPath}].
function readStoryIndex(storybookDir) {
  const file = path.join(storybookDir, 'index.json');
  let index;
  try { index = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    throw new FailError(`the built Storybook has no readable index.json at ${file}: ${e.message}`);
  }
  const entries = index && typeof index.entries === 'object' && index.entries !== null ? Object.values(index.entries) : [];
  return entries
    .filter((e) => e && e.type === 'story' && typeof e.id === 'string' && typeof e.importPath === 'string')
    .map((e) => ({ id: e.id, importPath: stripDot(e.importPath) }))
    .sort((a, b) => cmp(a.id, b.id));
}

// `dir/stem.stories.ext` belongs to the component `dir/stem.<ext>` (UI-WEB-15).
function storyFilesOf(component, stories) {
  const ext = path.posix.extname(component);
  const stem = component.slice(0, component.length - ext.length);
  return stories.filter((s) => /\.stories\.[^./]+$/.test(s.importPath) && s.importPath.replace(/\.stories\.[^./]+$/, '') === stem);
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

// UI-WEB-53, UI-WEB-61: the debt line (`prefix` is DEBT-MISMATCH or DEBT-MISSING-STORY, one judgement for both) for
// a component that declares the element at an older plain-integer version, else null (the failing finding). The map is
// the one ui-linkage.cjs builds: a canonical version is a number there and any other spelling stays a string, so a
// declaration DEBT would not cover (STALE, NEWER) is never tolerated here. An integer beyond the safe range cannot be
// ordered exactly through the map, so it stays strict too.
function debtLine(prefix, map, component, id, state, release) {
  if (release) return null;
  const declared = ((map.components[component] || {}).implements || {})[id];
  const current = map.elements[id].version;
  if (!Number.isSafeInteger(declared) || !Number.isSafeInteger(current) || declared >= current) return null;
  return `${prefix}${component} ${id}@${declared} ${state}, current version is ${current}`;
}
const debtMismatch = (map, component, id, state, release) => debtLine(DEBT_MISMATCH, map, component, id, state, release);
const debtMissingStory = (map, component, id, state, release) => debtLine(DEBT_MISSING_STORY, map, component, id, state, release);
// A line that is catch-up debt, not a failure (UI-WEB-53, UI-WEB-61).
const isDebtLine = (l) => l.startsWith(DEBT_MISMATCH) || l.startsWith(DEBT_MISSING_STORY);

// UI-WEB-125: the states each entity declares. An element's are the resolved states of its current spec (the set compare
// enumerates); a screen's or a layout's are the resolved `states` of its passport, keyed by the entity `path`.
function declaredStates(root, palette) {
  const elements = new Map();
  for (const [id, el] of palette) elements.set(id, new Set(el.states.map((s) => s.name)));
  const entities = new Map();
  for (const e of discover(root).entries) {
    if ((e.level === 'screen' || e.level === 'layout') && Array.isArray(e.states)) entities.set(e.path, new Set(e.states.map((s) => s.name)));
  }
  return { elements, entities };
}

// UI-WEB-125, UI-WEB-126: the finding line for the parameters {ds, screen, state} of one story, or null when the story is
// judged and declared or is no state story. A story with `ds` is an element story and its `screen` is ignored; a story with
// no `state` names no state and is not judged.
function undeclaredLine(declared, file, p) {
  if (!p || typeof p.state !== 'string' || p.state === '') return null;
  let entity;
  let names;
  if (typeof p.ds === 'string' && p.ds !== '') { entity = p.ds; names = declared.elements.get(entity); }
  else if (typeof p.screen === 'string' && p.screen !== '') { entity = p.screen; names = declared.entities.get(entity); }
  else return null;
  return names !== undefined && names.has(p.state) ? null : `UNDECLARED-STATE ${file} ${entity} ${p.state}`;
}

async function cmdCompare(profile, o) {
  // UI-LAY-11: a bad count is exit 2 before any other work, so before a browser starts and with nothing written.
  const workers = readWorkerCount(process.env, UsageError);
  const layerCfg = profile.loadConfig(o.root);
  const outDir = path.resolve(o.out);
  assertOutOutsideBaselines(o.root, o.out);
  const tolerance = profile.tolerance(layerCfg);
  const wanted = readElements(path.resolve(o.elements));
  const { map, palette } = loadProject(o.root);
  for (const id of wanted) if (!palette.has(id)) throw new UsageError(`--elements: ${id} is not an element of the palette`);

  const findings = [];
  let images = 0;
  const storyCache = new Map();
  const storyPending = new Map();
  let storyIndex = null;
  // UI-WEB-41 / UI-RN-34: --renderer is the only seam, for the tests of the layer; a relative path is resolved from the
  // current directory. No environment variable selects a renderer, and the CI jobs never pass the flag.
  const rendererModule = o.renderer === null ? profile.defaultRenderer() : require(path.resolve(process.cwd(), o.renderer));
  const renderer = await rendererModule.create({ viewport: layerCfg.viewport, storybookDir: path.resolve(o.root, o.storybook), root: o.root, workers });
  try {
    // A story several states match is rendered once: the first state to ask starts it and the others wait for the same result, a
    // failure included (UI-WEB-132).
    const storyOf = (storyId) => {
      if (!storyPending.has(storyId)) {
        storyPending.set(storyId, (async () => renderer.story(storyId))().then((info) => { storyCache.set(storyId, info); return info; }));
      }
      return storyPending.get(storyId);
    };
    // One state: its sample, then the stories of the components that declare its element, in the order the serial run rendered
    // them. The work of a state is serial inside; the states run up to `workers` at a time (UI-WEB-132, UI-LAY-10). It returns the
    // findings and the image count of the state; every file it writes has a path of the state alone.
    const runState = async (id, el, state) => {
      const found = [];
      let compared = 0;
      // A derived element is enumerated through its resolved states; the sample of each is its own, never a
      // base's (UI-PAL-12), so an inherited state it does not redefine has nothing to render.
      if (!el.ownStates.some((s) => s.name === state.name)) { found.push(`MISSING-SAMPLE ${id} ${state.name}`); return { found, compared }; }
      const baselineFile = path.join(o.root, ...baselineRel(el, state.name).split('/'));
      const baseline = fs.existsSync(baselineFile) ? fs.readFileSync(baselineFile) : null;
      const sample = await renderer.sample(path.join(o.root, ...state.sample.split('/')), id);
      if (sample === null) { found.push(`NO-ROOT ${state.sample} ${id} ${state.name}`); return { found, compared }; }
      write(path.join(outDir, id, `${state.name}.png`), sample);
      if (baseline === null) {
        found.push(`MISSING-BASELINE ${id} ${state.name}`);
      } else {
        compared++;
        const verdict = png.compare(sample, baseline, tolerance);
        if (!verdict.equal) {
          // A difference of size or an undecodable image has no delta to report.
          const measured = verdict.pixels === null ? '' : ` max-delta=${verdict.maxDelta} pixels=${verdict.pixels}`;
          found.push(`STALE-BASELINE ${id} ${state.name}${measured}`);
          const d = png.diff(baseline, sample);
          if (d !== null) write(path.join(outDir, 'diff', id, `${state.name}.png`), d);
        }
      }
      for (const component of map.elements[id].components) {
        if (storyIndex === null) storyIndex = readStoryIndex(path.resolve(o.root, o.storybook));
        const matches = [];
        for (const story of storyFilesOf(component, storyIndex)) {
          const info = await storyOf(story.id);
          if (info.ds === id && info.state === state.name) matches.push({ story, info });
        }
        if (matches.length === 0) { found.push(debtMissingStory(map, component, id, state.name, o.release) || `MISSING-STORY ${component} ${id} ${state.name}`); continue; }
        for (const { story, info } of matches) {
          if (info.png === null) { found.push(`NO-ROOT ${story.importPath} ${id} ${state.name}`); continue; }
          write(path.join(outDir, 'stories', ...component.split('/'), id, `${state.name}.png`), info.png);
          // A state without a baseline compares no story: there is nothing to judge it against.
          if (baseline === null) continue;
          compared++;
          if (!png.compare(info.png, baseline, tolerance).equal) {
            found.push(debtMismatch(map, component, id, state.name, o.release) || `MISMATCH ${component} ${id} ${state.name}`);
            const d = png.diff(baseline, info.png);
            if (d !== null) write(path.join(outDir, 'diff', ...component.split('/'), id, `${state.name}.png`), d);
          }
        }
      }
      return { found, compared };
    };
    // The states in the serial order: the failed run names the first of them that failed (UI-LAY-10), and the findings are
    // gathered in that order (they are sorted below, so the order only keeps the run readable).
    const states = [];
    for (const id of wanted) for (const state of palette.get(id).states) states.push({ id, el: palette.get(id), state });
    const done = await runPool(states.length, workers, (i) => runState(states[i].id, states[i].el, states[i].state));
    for (const r of done) { findings.push(...r.found); images += r.compared; }
    if (profile.undeclaredState) {
      const declared = declaredStates(o.root, palette);
      if (storyIndex === null) storyIndex = readStoryIndex(path.resolve(o.root, o.storybook));
      if (o.release) {
        // UI-WEB-126: the release run judges every story of the build.
        // A story the loop above rendered already carries its parameters (the cache); only the others are opened here.
        const params = await runPool(storyIndex.length, workers, async (i) => (storyCache.has(storyIndex[i].id) ? storyCache.get(storyIndex[i].id) : renderer.storyParams(storyIndex[i].id)));
        storyIndex.forEach((story, i) => {
          const line = undeclaredLine(declared, story.importPath, params[i]);
          if (line !== null) findings.push(line);
        });
      } else {
        // UI-WEB-126: the other runs judge only the stories of the components of the selected elements that the loop above
        // already rendered (the cache); a story it did not reach (every state of the element skipped) is not opened for this
        // check alone, the release run covers it.
        const seen = new Set();
        for (const id of wanted) {
          for (const component of map.elements[id].components) {
            for (const story of storyFilesOf(component, storyIndex)) {
              if (seen.has(story.id) || !storyCache.has(story.id)) continue;
              seen.add(story.id);
              const line = undeclaredLine(declared, story.importPath, storyCache.get(story.id));
              if (line !== null) findings.push(line);
            }
          }
        }
      }
    }
  } finally {
    await renderer.close();
  }
  const unique = [...new Set(findings)].sort(cmp);
  if (unique.length > 0) process.stdout.write(unique.join('\n') + '\n');
  // A DEBT-MISMATCH or DEBT-MISSING-STORY is printed with the findings but is not a failure; a run with only such lines is clean.
  if (unique.some((l) => !isDebtLine(l))) return 1;
  process.stdout.write(`${profile.name}: OK (${images} images)\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), target: null, full: false, elements: null, out: null, storybook: 'storybook-static', renderer: null, release: false };
  const value = (i, name) => {
    if (i + 1 >= argv.length) throw new UsageError(`option ${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') o.root = path.resolve(value(i++, a));
    else if (a === '--target') o.target = value(i++, a);
    else if (a === '--full') o.full = true;
    else if (a === '--elements') o.elements = value(i++, a);
    else if (a === '--out') o.out = value(i++, a);
    else if (a === '--storybook') o.storybook = value(i++, a);
    else if (a === '--renderer') o.renderer = value(i++, a);
    else if (a === '--release') o.release = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (o.command === null) o.command = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (o.command !== 'select' && o.command !== 'compare' && o.command !== 'check-elements') {
    throw new UsageError(`missing or unknown command ${JSON.stringify(o.command)} (one of: select, compare, check-elements)`);
  }
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  if (o.release && o.command !== 'compare') throw new UsageError('--release belongs to compare only');
  if (o.command === 'select') {
    if (o.full === (o.target !== null)) throw new UsageError('select needs exactly one of --target <ref> and --full');
    if (o.target !== null && (o.target === '' || o.target.startsWith('-'))) throw new UsageError(`invalid --target ${JSON.stringify(o.target)}`);
  } else if (o.command === 'check-elements') {
    if (o.elements === null) throw new UsageError('check-elements needs --elements <file> (one element ID per line)');
  } else {
    if (o.elements === null) throw new UsageError('compare needs --elements <file> (the output of select)');
    if (o.out === null) throw new UsageError('compare needs --out <dir>');
  }
  return o;
}

async function main(profile) {
  try {
    const o = parseArgs(process.argv.slice(2));
    if (o.command === 'select') process.exitCode = cmdSelect(profile, o);
    else if (o.command === 'check-elements') process.exitCode = cmdCheckElements(profile, o);
    else process.exitCode = await cmdCompare(profile, o);
  } catch (e) {
    if (e instanceof UsageError || e instanceof profile.ConfigError) {
      process.stderr.write(`${profile.name}: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof FailError || e instanceof affected.FailError || e instanceof profile.RunError) {
      process.stderr.write(e.message.split('\n').map((l) => `${profile.name}: ${l}\n`).join(''));
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

// The element, story and palette readers are shared with the accessibility gate of stack/ui-web (ui-web-a11y.cjs,
// UI-WA-2), which enumerates the same elements and stories.
module.exports = { main, FailError, baselineRel, assertOutOutsideBaselines, isDebtLine, debtMissingStory, loadProject, readElements, readStoryIndex, storyFilesOf, write };

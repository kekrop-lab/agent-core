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
//          With the profile option `combinations` (the web layer only, UI-WEB-267..270) a story whose `state` holds several names
//          (the preview template joins the names of an array `state` with `,`) is a combination story: for every combination that a
//          story of a component declaring a selected element names, compare composes the sample through `combinations.createComposer`
//          (ui-web-combination.cjs), renders it like a sample and compares it with `design/baselines/<token>.png`, the token being the
//          distinct names in the order of the element's states joined by `,`; each story naming it is compared with the same baseline.
//          A combination the composer refuses is the failing `UNCOMPOSABLE-COMBINATION <ID> <token> <reason>`, compared with nothing.
//          With the profile option `geometry` (the web layer only, UI-WEB-275..277) compare also judges the DOM of every state story page the run
//          renders by the geometry rules, with no baseline: it prints `GEOMETRY <rule> <file> <entity> <state> <detail>` for a violation, a
//          failing finding like MISMATCH. The renderer's `story()` returns the snapshot of the page it captured as `geometry`; the release run
//          reads the stories it has not rendered with `storyParams(id, {geometry: true})`, one navigation each. A renderer that returns no
//          `geometry` is not judged.
//          With the profile option `screenBaselines` (the web layer only, UI-WEB-281..289) select also prints the screens and layouts of the run
//          (`screen <path>` / `layout <path>` after the element IDs, UI-WEB-286) and compare reads them from `--screens <file>`: each state
//          story of such an entity (a story with `screen`, a declared string `state`, no `ds`) is rendered by the renderer's
//          `screenStory(storyId, width)` at every width of the config (`screenWidths`, else the width of `viewport`) and its whole page is
//          compared with `<path>/design/baselines/<state>@<width>.png`: `MISSING-BASELINE <path> <state>@<width>` or
//          `MISMATCH <file> <path> <state>@<width>`; the proposed baseline is written to --out as `<path>/<state>@<width>.png`.
//          With the profile option `sampleDrift` (the web layer only, UI-WEB-305..317, ui-web-sample-drift.cjs) each such story of a screen state that also has
//          a sample is compared with that sample by structure and geometry: the renderer's `sampleSnapshot(file, width)` reads the sample alone in a window as
//          wide as the content area of the story, and a difference is `SAMPLE-DRIFT <path> <state>@<width> <fact> sample=<value> story=<value>`, a failing
//          finding; a sample or story that cannot be rendered is its `render` line. No image is compared.
// The renderer serves up to `UI_RENDER_WORKERS` calls at once (default 4, 1 = serial; UI-WEB-132, UI-LAY-8): the samples and the stories
// of the run are one list of render jobs that many workers take from (UI-WEB-671), the pictures wait on disk until they are judged
// (UI-WEB-673), and the findings, the files and the exit code are those of the serial run (UI-WEB-133, UI-WEB-672, UI-LAY-9). A bad value
// is exit 2 naming the variable (UI-LAY-11).
// A story that does not open in time (the renderer throws ui-open.cjs's NotOpenedError) is opened once more, then is the finding
// `STORY-FAILED <component> <story-id> open`, and after 5 of them the run stops (UI-WEB-685..689, UI-RN-77). One whose page froze (FrozenError,
// UI-LAY-18) goes the same way, its word `frozen`; a sample of the web that no story renders is then `SAMPLE-FAILED` (UI-WEB-690, 691). Each renderer call gets
// `ids`, an array in its options, and a stopped run calls the renderer's `forget(ids)` (optional) with those of the calls after the stop.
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
// the React Native layer does not). The optional `combinations: { createComposer(root, palette) -> (id, names) -> {html, sample} | {refused} }`
// switches the combination stories on (the web layer sets it); without it the engine behaves exactly as before. The optional
// `geometry: { judge(snapshot) -> [{rule, detail}] }` switches the geometry rules on (the web layer sets it, ui-web-geometry.cjs).
// The optional `sampleDrift: { windowWidth(snapshot, removed, width), judge({sample, story, removed, width, narrowest}) }` switches the SAMPLE-DRIFT judgement on (the web layer
// sets it, ui-web-sample-drift.cjs). The optional `shotOutset: true` makes the engine read the key `shotOutset` of the states of the elements of the run (the web layer sets it, UI-WEB-296,
// UI-WEB-298): a bad value is a usage error before any image is taken, and the renderer gets the outset of a sample as the option `{shotOutset}` of
// `sample(file, id, options)` and, for a story, by asking `shotOutsetOf(ds, state)`, a function the engine passes to `create`.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');
const util = require('util');
const linkage = require('./ui-linkage.cjs');
const affected = require('./ui-affected.cjs');
const png = require('./ui-png.cjs');
const { isInside } = require('./ui-files.cjs');
const { discover } = require('./ui-entities.cjs');
const uiRoot = require('./ui-root.cjs');
const { ZERO_SIZE_ROOT } = require('./ui-browser.cjs');
const { readWorkerCount, runPool, createQueue } = require('./ui-workers.cjs');
const opening = require('./ui-open.cjs');
const records = require('./ui-run-record.cjs');
const browserLib = require('./ui-browser.cjs');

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
  const outDir = uiRoot.dirPath(root, out);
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
  // UI-WEB-627: the lines of the changed modules that select nothing go to the job log after the verdict.
  const nothing = r.stderr.split('\n').filter((l) => l.startsWith('ui-affected: nothing renders '));
  return Object.assign(JSON.parse(r.stdout), { nothing });
}

// UI-WEB-286, UI-WEB-287: the screens and layouts a run selects, as the paths of their entity folders. `all` (a full run) selects every one.
// Otherwise a screen or a layout is selected when a file of its folder changed (its `design/` subfolder and baselines included), when the
// config changed, or when it uses an element of the run, directly or through any chain of `uses` of the composition record; a selected
// layout also selects the screens that name it in `layout`, and a changed screen selects no layout. `named` are the screens and layouts the
// verdict names (UI-WEB-617).
function selectScreens(root, { all, changed, configChanged, ids, named = new Set() }, memo = {}) {
  if (memo.entries === undefined) memo.entries = discover(root).entries;
  const everything = memo.entries;
  const screens = everything.filter((e) => e.level === 'screen' || e.level === 'layout');
  if (all) return new Set(screens.map((e) => e.path));
  const chosen = new Set();
  for (const e of screens) {
    if (configChanged || named.has(e.path) || [...changed].some((p) => p.startsWith(`${e.path}/`))) chosen.add(e.path);
  }
  if (ids.size > 0 && screens.some((e) => !chosen.has(e.path))) {
    const composition = require('./ui-composition.cjs');
    // UI-SCK-43: with no adapter nobody knows who uses an element, so every screen and layout is taken: never a missed one.
    if (!composition.hasAdapter()) return new Set(screens.map((e) => e.path));
    // The composition record is read only when an element of the run could select a screen no file of which changed.
    if (memo.usedBy === undefined) {
      memo.usedBy = new Map();
      for (const { entity, composition: record } of composition.compose(root).entities) {
        for (const u of record.uses) {
          if (!memo.usedBy.has(u.path)) memo.usedBy.set(u.path, []);
          memo.usedBy.get(u.path).push(entity.path);
        }
      }
    }
    const { usedBy } = memo;
    const seen = new Set(everything.filter((e) => e.id !== null && e.id !== undefined && ids.has(e.id)).map((e) => e.path));
    const queue = [...seen];
    while (queue.length > 0) {
      for (const user of usedBy.get(queue.pop()) || []) {
        if (!seen.has(user)) { seen.add(user); queue.push(user); }
      }
    }
    for (const e of screens) if (seen.has(e.path)) chosen.add(e.path);
  }
  const layoutNames = new Set(screens.filter((e) => e.level === 'layout' && chosen.has(e.path)).map((e) => e.name));
  for (const e of screens) if (e.level === 'screen' && typeof e.layout === 'string' && layoutNames.has(e.layout)) chosen.add(e.path);
  return chosen;
}

// UI-WEB-619: the verdict and, for a full run, the first reasons, on standard error before the list of standard output.
const REASONS_PRINTED = 10;
function reportVerdict(verdict, reasons) {
  const lines = [`ui-affected: ${verdict === 'full' ? 'full run' : verdict}`, ...reasons.slice(0, REASONS_PRINTED).map((r) => `reason: ${r}`)];
  if (reasons.length > REASONS_PRINTED) lines.push(`and ${reasons.length - REASONS_PRINTED} more reasons`);
  process.stderr.write(lines.join('\n') + '\n');
}

// Plus every element whose own files changed: a new or restyled element no component declares yet.
function addOwnChanges(profile, { palette, entries }, changed, ids) {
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

// UI-WA-110: the screens and layouts `select` would name for a change of the content of one file, the same rules over one reading of the
// tree. Returns (path, relative to the application root) -> {all: true} for a full run, else {screens: Set of entity paths}.
function createFileSelection(profile, root) {
  const { map, palette, entries } = loadProject(root);
  const select = affected.createSelector(root);
  const memo = {};
  return (file) => {
    const verdict = select([file]);
    if (verdict.verdict === 'full') return { all: true };
    const ids = new Set();
    for (const c of verdict.components) for (const id of Object.keys((map.components[c] || { implements: {} }).implements)) if (palette.has(id)) ids.add(id);
    const changed = new Set([file]);
    addOwnChanges(profile, { palette, entries }, changed, ids);
    return { screens: selectScreens(root, { all: false, changed, configChanged: changed.has(profile.configRel), ids, named: new Set(verdict.screens || []) }, memo) };
  };
}

function cmdSelect(profile, o) {
  const layerCfg = profile.loadConfig(o.root);
  checkAffectedConfig(o.root, profile, layerCfg);
  const { map, palette, entries } = loadProject(o.root);
  const ids = new Set();
  let screenRun = { all: true };
  if (o.full) {
    reportVerdict('full', ['--full: requested']);
    for (const id of palette.keys()) ids.add(id);
  } else {
    const verdict = runAffected(o.root, o.target);
    reportVerdict(verdict.verdict, verdict.reasons);
    for (const line of verdict.nothing) process.stderr.write(`${line}\n`);
    screenRun = null;
    if (verdict.verdict === 'full') {
      screenRun = { all: true };
      for (const id of palette.keys()) ids.add(id);
    } else {
      // Every element declared by a component the verdict lists.
      for (const c of verdict.components) for (const id of Object.keys((map.components[c] || { implements: {} }).implements)) if (palette.has(id)) ids.add(id);
    }
    const changed = new Set(affected.changedPaths(o.root, o.target, [profile.configRel]));
    addOwnChanges(profile, { palette, entries }, changed, ids);
    if (screenRun === null) screenRun = { all: false, changed, configChanged: changed.has(profile.configRel), ids, named: new Set(verdict.screens || []) };
  }
  // UI-WEB-286: the layer that compares screens (the web one) also prints the screens and layouts of the run, `screen <path>` and
  // `layout <path>` after the element IDs, in byte order of the path; a run with none of either ends at once (UI-WEB-288).
  const screenLines = [];
  if (profile.screenBaselines) {
    const chosen = selectScreens(o.root, screenRun);
    const level = new Map(discover(o.root).entries.map((e) => [e.path, e.level]));
    for (const p of [...chosen].sort(cmp)) screenLines.push(`${level.get(p)} ${p}`);
  }
  if (ids.size === 0 && screenLines.length === 0) {
    process.stdout.write(`${profile.name}: skipped (no affected element)\n`);
    return 0;
  }
  process.stdout.write([...[...ids].sort(cmp), ...screenLines].join('\n') + '\n');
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

// UI-WEB-286, UI-WEB-288: the screens and layouts of the run, from the file of `--screens` (the `screen <path>` and `layout <path>` lines that
// select printed): the entity folder paths, each the entity of that level. A line of another shape, or an entity that is none, is a usage error.
function readScreens(file, root) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { throw new UsageError(`--screens ${JSON.stringify(file)} is unreadable: ${e.message}`); }
  const levelOf = new Map(discover(root).entries.map((e) => [e.path, e.level]));
  const paths = new Set();
  for (const line of text.split(/\r?\n/)) {
    const l = line.trim();
    if (l === '') continue;
    const m = /^(screen|layout) (\S+)$/.exec(l);
    if (m === null) throw new UsageError(`--screens ${JSON.stringify(file)}: ${JSON.stringify(l)} is not a "screen <path>" or "layout <path>" line (a file holding lines of the output of select)`);
    if (levelOf.get(m[2]) !== m[1]) throw new UsageError(`--screens ${JSON.stringify(file)}: ${m[2]} is not a ${m[1]} of the project`);
    paths.add(m[2]);
  }
  return paths;
}

// UI-WEB-283: the repo-relative path of the baseline of one state of a screen or a layout at a window width.
const screenBaselineRel = (entityPath, state, width) => `${entityPath}/design/baselines/${state}@${width}.png`;

// check-elements (UI-WEB-138): the cheap half of compare's own refusal, with no browser and no Storybook, so a list with an unknown ID
// is refused before anything expensive starts. It reads the linkage config and the palette passports (and the files they point at)
// and nothing else: no tsconfig and no component scan, which its verdict does not use, so a tree holding only those files is enough
// (the on-demand tool of MCP-PIPE-13 relies on that). A malformed passport is exit 1 as in compare; an ID the palette of --root lacks is
// exit 2 naming every such ID.
function cmdCheckElements(profile, o) {
  const wanted = readElements(uiRoot.argPath(o.root, o.elements));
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

// The scratch directory of a run, outside --out and the repository, made at the first file and removed at the end: a picture waits here
// and not in memory from its render to its judgement (UI-WEB-673), and so does a file that a judgement writes until its turn.
function createScratch() {
  let dir = null;
  let count = 0;
  const next = () => {
    if (dir === null) dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-render-'));
    return path.join(dir, String(count++));
  };
  return {
    next,
    keep(data) {
      const file = next();
      fs.writeFileSync(file, data);
      return file;
    },
    remove() {
      if (dir !== null) fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// UI-WEB-689: the places of the renderer calls in their serial order. A call of a later phase comes after every call of an earlier
// one; the states of the first phase are counted in steps of 2^24, and the combinations come after all of them.
const PHASE = 2 ** 48;
const COMBINATION_PHASE = PHASE / 2;
const LOOKUP_PHASE = PHASE;
const SCREEN_PHASE = 2 * PHASE;
// UI-WEB-691: a sample of a state or combination, or the sample side of a drift pair, is {path, id, state}: the sample file as
// `NO-ROOT` names it, the element or screen, and the state or the token of a combination.
const sampleName = (sample) => `${sample.path} ${sample.id} ${sample.state}`;
// The sample that did not open: no picture and no finding of its own.
const NOT_OPENED = Symbol('not opened');

// UI-WEB-685..689: the two attempts of each render, the stories that did not open and the stop (ui-open.cjs). The place of a story may
// still move to an earlier one (a state whose sample ends late needs it first), so every answer is computed from the places of now.
// `run` is the run record: a render is begun and ended in it, with what its renderer call kept (UI-WEB-700, UI-WEB-701).
function createOpenings(run) {
  let begun = 0;
  // The earliest place a state needs a story at, by story id.
  const places = new Map();
  // By story id, or by sample for one that no story renders: {storyId, sample, at(), renders}; `storyId` is null for the latter,
  // `sample` is what `sampleName` reads or null, and `renders` are its failed renders, each {at(), word}.
  const failed = new Map();
  const notes = [];
  const calls = [];
  // The place of the failure that ends the run (UI-LAY-10): the serial run made no render after it.
  let failedAt = Infinity;
  const stopOfNow = () => {
    const stop = opening.createStop();
    const byPlace = new Map([...failed.values()].map((f) => [f.at(), f]));
    for (const at of byPlace.keys()) stop.add(at);
    return { stop, byPlace };
  };
  const bound = () => (failed.size < opening.STOP_AFTER ? Infinity : stopOfNow().stop.last());
  return {
    bound,
    stopped: () => failed.size >= opening.STOP_AFTER,
    within: (at) => at <= bound(),
    need(storyId, at) {
      if (!places.has(storyId) || at < places.get(storyId)) places.set(storyId, at);
    },
    placeOf: (storyId) => places.get(storyId),
    failedStory: (storyId) => failed.has(`story ${storyId}`),
    failedSample: (sample) => [...failed.values()].some((f) => f.sample !== null && sampleName(f.sample) === sampleName(sample)),
    cut(at) { failedAt = Math.min(failedAt, at); },
    // The `ids` of a renderer call that opens no story, at the place `at()`.
    record(at) {
      const ids = [];
      calls.push({ at, ids });
      return ids;
    },
    // `call(options)` is the renderer call, `at()` its place, `storyId` null when the renderer alone knows it (a sample) and `sample`
    // the sample it renders or null. Returns {value}, or null when the story did not open or its page froze twice.
    // `label` is the story a sample is, where the renderer knows one (UI-RN-77).
    async open(at, storyId, sample, call, label = null) {
      // UI-WA-118: a run whose browser is lost starts no further render.
      await browserLib.stopIfLost();
      const ids = this.record(at);
      let hung = storyId;
      const key = ++begun;
      const story = storyId !== null ? storyId : label;
      run.begin(key, story !== null ? `story ${story}` : `sample ${sampleName(sample)}`);
      const { value: opened, kept } = await run.collect(() => opening.openTwice(async () => {
        let value;
        try {
          value = await call({ ids });
        } catch (e) {
          // A render open when the browser was lost is not tried again.
          await browserLib.stopIfLost(true);
          if (e instanceof opening.NotOpenedError && hung === null && e.storyId !== undefined) hung = e.storyId;
          throw e;
        }
        // An answer with no picture is an ordinary one, so no wait for the event of a loss here: a call on a page that is gone fails.
        await browserLib.stopIfLost();
        return value;
      }));
      // UI-LAY-17: after the stop, what is not of the store any more goes with the end of the render.
      const ended = () => run.end(key, this.stopped() ? { kept, forget: this.forgotten() } : { kept });
      // A sample that no story renders has its own entry and name.
      const name = hung === null ? `sample ${sampleName(sample)}` : `story ${hung}`;
      if (opened.failed) {
        const before = failed.get(name);
        const renders = [...(before === undefined ? [] : before.renders), { at, word: opened.word }];
        // UI-WEB-690: one line and one place in the count, however many renders failed; the word is that of the first of them.
        const first = () => renders.reduce((a, b) => (b.at() < a.at() ? b : a));
        failed.set(name, { name, storyId: hung, sample, renders, at: () => first().at(), word: () => first().word });
        ended();
        return null;
      }
      if (opened.second) notes.push({ at, name, word: opened.second });
      ended();
      return { value: opened.value };
    },
    // The renderer calls after the stop, those that a call before it also made left out.
    forgotten() {
      const before = new Set(calls.filter((c) => c.at() <= bound()).flatMap((c) => c.ids));
      return [...new Set(calls.filter((c) => c.at() > bound()).flatMap((c) => c.ids))].filter((id) => !before.has(id));
    },
    // The failed stories up to the stop.
    failures: () => [...failed.values()].filter((f) => f.at() <= bound()),
    // The lines of standard error, in the serial order (UI-WEB-688).
    secondAttempts: () => notes.filter((n) => n.at() <= Math.min(bound(), failedAt)).sort((a, b) => a.at() - b.at()).map((n) => opening.secondAttemptText(n.name, n.word)),
    stopText(notChecked) {
      const { stop, byPlace } = stopOfNow();
      const stoppers = stop.indexes().map((at) => byPlace.get(at));
      return opening.stoppedText(stoppers.map((f) => f.name), notChecked, stoppers.some((f) => f.word() === 'frozen'));
    },
  };
}

// UI-WEB-686: the component of the linkage map whose stories file holds the story, the first in byte order; else the story file. A
// sample story is named by the sample file. UI-WEB-691: a sample that no story renders has a line of its own kind.
function failedLine(failure, storyIndex, map) {
  if (failure.storyId === null) return `SAMPLE-FAILED ${sampleName(failure.sample)} ${failure.word()}`;
  let name = failure.sample === null ? null : failure.sample.path;
  if (name === null) {
    const story = storyIndex.find((s) => s.id === failure.storyId);
    name = Object.keys(map.components).sort(cmp).find((c) => storyFilesOf(c, [story]).length > 0) || story.importPath;
  }
  return `STORY-FAILED ${name} ${failure.storyId} ${failure.word()}`;
}

// UI-WEB-672: the judgements of one phase, numbered in the serial order. `judge(i, fn)` runs one as soon as the caller has its pictures:
// `fn(part)` judges in parts: `part(at)` gives {found, compared, emit(rel, data)} to fill, `at()` being the place of the render the part
// is made from. A part after the stop of the run (`within`, UI-LAY-17) is dropped. Files, findings and the image count reach --out and
// `totals` only once every earlier judgement has, so a failed run leaves what the serial run had left when it stopped. A write to --out
// that fails is the failure of the judgement being published, whichever call published it, and every earlier one has succeeded: `failure()`
// gives its error, the one the serial run stopped at, and `failedAt()` the `place` that its judgement was given.
function createLedger(scratch, outDir, totals, within) {
  const judged = new Map();
  let turn = 0;
  let failed = null;
  let failedPlace = Infinity;
  return {
    failure: () => failed,
    failedAt: () => failedPlace,
    judge(i, fn, place) {
      let dir = null;
      const parts = [];
      fn((at) => {
        const part = { at, found: [], compared: 0, files: new Set() };
        part.emit = (rel, data) => {
          if (dir === null) dir = scratch.next();
          write(path.join(dir, rel), data);
          part.files.add(rel);
        };
        parts.push(part);
        return part;
      });
      judged.set(i, { parts, dir, place });
      for (; judged.has(turn); turn++) {
        const unit = judged.get(turn);
        judged.delete(turn);
        for (const part of unit.parts) {
          if (!within(part.at())) continue;
          try {
            // Written as the serial run wrote it, so a write that fails, fails with the same error.
            for (const rel of part.files) write(path.join(outDir, rel), fs.readFileSync(path.join(unit.dir, rel)));
          } catch (e) {
            failed = e;
            failedPlace = unit.place;
            throw e;
          }
          totals.findings.push(...part.found);
          totals.images += part.compared;
        }
      }
    },
  };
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

// UI-PAL-34: the names of the states of an element that render nothing, and of the states that do render.
const hiddenNames = (el) => new Set(el.states.filter((s) => s.noVisual).map((s) => s.name));

// UI-WEB-568: the `NO-VISUAL-STORY <file> <ID> <state>` lines of one story, one per state with `noVisual` that its `state` names; with
// `combinations` the `state` is read as the set of UI-WEB-267. None for a story of no element of the palette.
function noVisualStoryLines(palette, file, p, combinations) {
  if (!p || typeof p.ds !== 'string' || typeof p.state !== 'string' || !palette.has(p.ds)) return [];
  const hidden = hiddenNames(palette.get(p.ds));
  if (hidden.size === 0) return [];
  const names = combinations ? [...new Set(p.state.split(','))] : [p.state];
  return names.filter((n) => hidden.has(n)).map((n) => `NO-VISUAL-STORY ${file} ${p.ds} ${n}`);
}

// UI-WEB-292: the one call gave this story its three parameters, each a string or null.
function validParams(p) {
  return typeof p === 'object' && p !== null && ['ds', 'screen', 'state'].every((k) => p[k] === null || typeof p[k] === 'string');
}

// UI-WEB-125, UI-WEB-126: the finding line for the parameters {ds, screen, state} of one story, or null when the story is
// judged and declared or is no state story. A story with `ds` is an element story and its `screen` is ignored; a story with
// no `state` names no state and is not judged. With `combinations` (the web layer, UI-WEB-272) the `state` of a story with `ds` is read
// as the set of names that UI-WEB-267 says: the story is undeclared when any name is, and the line names the distinct names in the order
// written; a story with `screen` and no `ds` reads its `state` as one name (it reads no array).
function undeclaredLine(declared, file, p, combinations) {
  if (!p || typeof p.state !== 'string' || p.state === '') return null;
  let entity;
  let names;
  let written = [p.state];
  if (typeof p.ds === 'string' && p.ds !== '') {
    entity = p.ds;
    names = declared.elements.get(entity);
    if (combinations) {
      // UI-WEB-273: a set with an empty name (`secondary,`, `,`) is undeclared with the value as written, never reduced to its other names.
      if (hasEmptyName(p.state)) return `UNDECLARED-STATE ${file} ${entity} ${p.state}`;
      written = stateNames(p.state);
    }
  } else if (typeof p.screen === 'string' && p.screen !== '') { entity = p.screen; names = declared.entities.get(entity); }
  else return null;
  if (written === null) return null;
  return names !== undefined && written.every((n) => names.has(n)) ? null : `UNDECLARED-STATE ${file} ${entity} ${written.join(',')}`;
}

// UI-WEB-267: the distinct state names that the value of `data-ui-web-state` holds, in the order written (the preview template joins the
// names of an array `state` with `,`, so a reader splits it), or null when it holds none or holds an empty name (UI-WEB-273: that set is
// undeclared, see hasEmptyName, and is compared with nothing).
function stateNames(value) {
  if (typeof value !== 'string' || value === '' || hasEmptyName(value)) return null;
  return [...new Set(value.split(','))];
}

// UI-WEB-273: whether the value is a set (it holds a `,`) with an empty name.
function hasEmptyName(value) {
  return typeof value === 'string' && value.includes(',') && value.split(',').some((n) => n === '');
}

// UI-WEB-268, UI-WEB-272: the combination that `names` (distinct) are for the element `el`, as {token, names} with the names in the order of
// its resolved states and the token those names joined by `,`; null when a name is not declared for the element.
function combinationOf(el, names) {
  const declared = el.states.map((s) => s.name);
  if (names.some((n) => !declared.includes(n))) return null;
  const ordered = declared.filter((n) => names.includes(n));
  return { token: ordered.join(','), names: ordered };
}

// Whether the value of `data-ui-web-state` stands for the one state `name` (a string `state`, or an array of one distinct name).
function isSingle(value, name) {
  const names = stateNames(value);
  return names !== null && names.length === 1 && names[0] === name;
}

const SHOT_SIDES = ['top', 'right', 'bottom', 'left'];
const NO_SHOT_OUTSET = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

// UI-WEB-298: the `shotOutset` of one state of an element as {top, right, bottom, left} in CSS px (a missing side is 0), or a UsageError
// naming the element, the state and the key when the value is not an object, names another side or has a side that is not a
// non-negative integer. A value is never ignored or coerced.
function shotOutsetOfState(id, state) {
  if (!('shotOutset' in state)) return NO_SHOT_OUTSET;
  const v = state.shotOutset;
  const bad = (why) => new UsageError(`element ${id}, state "${state.name}", key "shotOutset": ${why}`);
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw bad(`must be an object with the sides ${SHOT_SIDES.join(', ')}, got ${JSON.stringify(v)}`);
  for (const side of Object.keys(v)) {
    if (!SHOT_SIDES.includes(side)) throw bad(`names the unknown side ${JSON.stringify(side)} (known: ${SHOT_SIDES.join(', ')})`);
    if (!Number.isInteger(v[side]) || v[side] < 0) throw bad(`side "${side}" must be a non-negative integer (CSS px), got ${JSON.stringify(v[side])}`);
  }
  return { top: v.top || 0, right: v.right || 0, bottom: v.bottom || 0, left: v.left || 0 };
}

// UI-WEB-296: the `shotOutset` of a sample or story that stands for the states `names` of the element `el`: per side the maximum over
// those of the names the element declares (one name for a state, several for a combination). Zero for an element the palette lacks.
function shotOutsetOfNames(el, names) {
  const out = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!el || names === null) return out;
  for (const state of el.states) {
    if (!names.includes(state.name)) continue;
    const one = shotOutsetOfState(el.id, state);
    for (const side of SHOT_SIDES) out[side] = Math.max(out[side], one[side]);
  }
  return out;
}

// UI-WEB-275, UI-WEB-277: the `GEOMETRY <rule> <file> <entity> <state> <detail>` lines of one rendered story, from the snapshot of its page
// (`info.geometry`, null or absent when the story was not judged: no root, no state story, or a renderer that reads none). The entity is the
// `ds` of an element story, else the `screen` of a story with no `ds`; the state is the `state` of the story, or for a combination story
// (UI-WEB-268) its token. `geometry` is the profile's `{judge(snapshot) -> [{rule, detail}]}`.
function geometryLines(geometry, palette, withCombinations, file, info) {
  if (!info || !info.geometry || typeof info.state !== 'string' || info.state === '') return [];
  let entity;
  let state = info.state;
  if (typeof info.ds === 'string' && info.ds !== '') {
    entity = info.ds;
    if (withCombinations) {
      const names = stateNames(info.state);
      if (names !== null) {
        const c = palette.has(entity) && names.length > 1 ? combinationOf(palette.get(entity), names) : null;
        state = c !== null ? c.token : names.join(',');
      }
    }
  } else if (typeof info.screen === 'string' && info.screen !== '') entity = info.screen;
  else return [];
  return geometry.judge(info.geometry).map((v) => `GEOMETRY ${v.rule} ${file} ${entity} ${state} ${v.detail}`);
}

async function cmdCompare(profile, o) {
  browserLib.resetLost();
  const run = records.createRun(profile.name);
  let failure = null;
  let status = 1;
  try { status = await browserLib.unlessLost(compareRun(profile, o, run)); } catch (e) { failure = { e }; }
  // UI-WEB-700: whatever the run ran into after its browser was lost, it is that loss: one line, and no findings.
  if (browserLib.browserLost()) {
    // UI-WEB-701: a run given up never reaches the close of its renderer.
    if (browserLib.abandonedRun()) run.publish();
    process.stderr.write(`${run.line(records.LOST)}\n`);
    return 1;
  }
  if (failure !== null) throw failure.e;
  return status;
}

async function compareRun(profile, o, run) {
  // UI-LAY-11: a bad count is exit 2 before any other work, so before a browser starts and with nothing written.
  const workers = readWorkerCount(process.env, UsageError);
  const layerCfg = profile.loadConfig(o.root);
  const outDir = uiRoot.dirPath(o.root, o.out);
  assertOutOutsideBaselines(o.root, o.out);
  const tolerance = profile.tolerance(layerCfg);
  const wanted = readElements(uiRoot.argPath(o.root, o.elements));
  const { map, palette } = loadProject(o.root);
  for (const id of wanted) if (!palette.has(id)) throw new UsageError(`--elements: ${id} is not an element of the palette`);
  // UI-WEB-288: the screens and layouts of the run; only a layer that compares them reads the file, and a run with no file compares none.
  if (o.screens !== null && !profile.screenBaselines) throw new UsageError('--screens is an option of the web layer only');
  const screenPaths = o.screens === null ? new Set() : readScreens(uiRoot.argPath(o.root, o.screens), o.root);
  // UI-WEB-281: the windows of the screen comparison, the configured widths or, without the key, the width of `viewport`.
  const screenWidths = layerCfg.screenWidths || [layerCfg.viewport.width];

  // The web layer's composer of the sample of a combination (UI-WEB-267..270), or null: the React Native layer has none.
  // The composer is built at the first combination, so a run that names none never loads it.
  let composer = null;
  const combinations = profile.combinations ? {
    compose: (id, names) => {
      if (composer === null) composer = profile.combinations.createComposer(o.root, palette);
      return composer(id, names);
    },
  } : null;
  // UI-WEB-298: only a layer that reads `shotOutset` (the web layer) judges it; a bad value is exit 2 before any image is taken.
  if (profile.shotOutset) for (const id of wanted) for (const state of palette.get(id).states) shotOutsetOfState(id, state);
  const shotOutsetFor = (id, names) => (profile.shotOutset ? shotOutsetOfNames(palette.get(id), names) : NO_SHOT_OUTSET);
  const totals = { findings: [], images: 0 };
  const { findings } = totals;
  // The stories rendered: the result of the renderer, its picture replaced by the scratch file that holds it.
  const storyCache = new Map();
  let storyIndex = null;
  // UI-WEB-41 / UI-RN-34: --renderer is the only seam, for the tests of the layer; a relative path is resolved from the
  // current directory. No environment variable selects a renderer, and the CI jobs never pass the flag.
  const rendererModule = o.renderer === null ? profile.defaultRenderer() : require(path.resolve(process.cwd(), o.renderer));
  const renderer = await rendererModule.create({ viewport: layerCfg.viewport, storybookDir: uiRoot.dirPath(o.root, o.storybook, o.root), root: o.root, workers, openInTime: true, run,
    // UI-WEB-296: the manual outset of a story, asked for once the renderer has read the `ds` and the `state` of the story it shows.
    shotOutsetOf: (ds, state) => shotOutsetFor(ds, stateNames(state)) });
  const scratch = createScratch();
  const openings = createOpenings(run);
  if (typeof renderer.publish === 'function') {
    run.onAbandon(() => {
      if (openings.stopped() && typeof renderer.forget === 'function') renderer.forget(openings.forgotten());
      renderer.publish();
    });
  }
  let stopLine = null;
  try {
    const wantedSet = new Set(wanted);
    const baselineOf = (el, name) => {
      const file = path.join(o.root, ...baselineRel(el, name).split('/'));
      return fs.existsSync(file) ? fs.readFileSync(file) : null;
    };
    const isPicture = (image) => image !== null && image !== ZERO_SIZE_ROOT && image !== NOT_OPENED;

    // ---- render one job: a sample or a story, its picture put away on disk ------------------------------------------------
    // `name` is {path, id, state} of the sample: its file, the name of its story where the sample is one (UI-RN-77), and what it stands for.
    const renderSample = async (file, id, names, at, name) => {
      if (openings.failedSample(name)) return NOT_OPENED;
      const label = typeof renderer.sampleStory === 'function' ? renderer.sampleStory(file) : null;
      const opened = await openings.open(at, null, name, ({ ids }) => renderer.sample(file, id, { shotOutset: shotOutsetFor(id, names), ids }), label);
      if (opened === null) return NOT_OPENED;
      const sample = opened.value;
      return isPicture(sample) ? scratch.keep(sample) : sample;
    };
    const renderStory = async (storyId) => {
      const opened = await openings.open(() => openings.placeOf(storyId), storyId, null, (options) => renderer.story(storyId, options));
      if (opened === null) return;
      const info = opened.value;
      // UI-WEB-673: only a story of an element of the run is compared; any other keeps its parameters and no picture.
      const held = !isPicture(info.png) ? info.png : wantedSet.has(info.ds) ? scratch.keep(info.png) : true;
      storyCache.set(storyId, { ...info, png: held });
    };

    // ---- judge one state or one combination -------------------------------------------------------------------------------
    // The sample of a state or of a combination, written to --out as the proposed baseline and compared with the baseline: returns the
    // number of images compared (0 or 1).
    const judgeSample = (id, name, held, baseline, found, emit) => {
      const sample = fs.readFileSync(held);
      emit(path.join(id, `${name}.png`), sample);
      if (baseline === null) { found.push(`MISSING-BASELINE ${id} ${name}`); return 0; }
      const verdict = png.compare(sample, baseline, tolerance);
      if (!verdict.equal) {
        // A difference of size or an undecodable image has no delta to report (UI-WEB-271).
        const measured = verdict.pixels === null ? '' : ` max-delta=${verdict.maxDelta} pixels=${verdict.pixels}`;
        found.push(`STALE-BASELINE ${id} ${name}${measured}`);
        const d = png.diff(baseline, sample);
        if (d !== null) emit(path.join('diff', id, `${name}.png`), d);
      }
      return 1;
    };
    // One story that stands for the state or combination `name`: its image is written and compared with the baseline; returns 0 or 1.
    const judgeStory = (component, story, info, id, name, baseline, found, emit) => {
      // UI-WEB-568: a story that names a state with no visual has its own finding and no other one about its root or image.
      if (noVisualStoryLines(palette, story.importPath, info, combinations !== null).length > 0) return 0;
      if (info.png === null) { found.push(`NO-ROOT ${story.importPath} ${id} ${name}`); return 0; }
      if (info.png === ZERO_SIZE_ROOT) { found.push(`ZERO-SIZE-ROOT ${story.importPath} ${id} ${name}`); return 0; }
      const image = fs.readFileSync(info.png);
      emit(path.join('stories', ...component.split('/'), id, `${name}.png`), image);
      // A state without a baseline compares no story: there is nothing to judge it against.
      if (baseline === null) return 0;
      if (!png.compare(image, baseline, tolerance).equal) {
        found.push(debtMismatch(map, component, id, name, o.release) || `MISMATCH ${component} ${id} ${name}`);
        const d = png.diff(baseline, image);
        if (d !== null) emit(path.join('diff', ...component.split('/'), id, `${name}.png`), d);
      }
      return 1;
    };
    // The sample of one state, `outcome` being its render: the scratch file, null or ZERO_SIZE_ROOT; undefined for a state with no sample of
    // its own. A derived element is enumerated through its resolved states; the sample of each is its own, never a base's (UI-PAL-12), so
    // an inherited state it does not redefine has nothing to render.
    const judgeStateSample = ({ id, el, state }, outcome, part) => {
      const { found, emit } = part;
      if (outcome === NOT_OPENED) return;
      if (outcome === undefined) found.push(`MISSING-SAMPLE ${id} ${state.name}`);
      else if (outcome === null) found.push(`NO-ROOT ${state.sample} ${id} ${state.name}`);
      else if (outcome === ZERO_SIZE_ROOT) found.push(`ZERO-SIZE-ROOT ${state.sample} ${id} ${state.name}`);
      else part.compared += judgeSample(id, state.name, outcome, baselineOf(el, state.name), found, emit);
    };
    // The stories of one component that declares the element of the state.
    const judgeStateStories = ({ id, el, state }, component, stories, part, samplePlace) => {
      // A state after the stop gives nothing, whenever its stories were rendered: a part is at the later of its sample and its story.
      const at = (ids) => () => Math.max(samplePlace, ...ids.map((s) => openings.placeOf(s)));
      const matches = [];
      // A story that did not open, or was not opened because the run stopped, has no parameters.
      let unsure = false;
      for (const story of stories) {
        const info = storyCache.get(story.id);
        // One rendered after the stop, which a serial run never starts, is not judged either: a failure of that judgement is none of its.
        if (info === undefined || openings.failedStory(story.id) || !openings.within(openings.placeOf(story.id))) { unsure = true; continue; }
        // UI-WEB-267: with combinations, a story of one distinct name stands for that state however it wrote its `state`.
        if (info.ds === id && (combinations ? isSingle(info.state, state.name) : info.state === state.name)) matches.push({ story, info });
      }
      // UI-WEB-687: a story that did not open may be the one that looks missing; so may one after the stop, hence the last place.
      if (matches.length === 0 && !unsure) {
        part(at(stories.map((s) => s.id))).found.push(debtMissingStory(map, component, id, state.name, o.release) || `MISSING-STORY ${component} ${id} ${state.name}`);
      }
      const baseline = baselineOf(el, state.name);
      for (const { story, info } of matches) {
        const one = part(at([story.id]));
        one.compared += judgeStory(component, story, info, id, state.name, baseline, one.found, one.emit);
      }
    };
    const nothing = () => {};

    // UI-WEB-700: the states of UI-WEB-689, and how many of them have every render they need.
    const declaredScreens = screenPaths.size > 0 ? declaredStates(o.root, palette).entities : new Map();
    const screenStates = [...screenPaths].reduce((sum, p) => sum + (declaredScreens.has(p) ? declaredScreens.get(p).size : 0) * screenWidths.length, 0);
    let statesDone = 0;
    const statesEnded = (n = 1) => { statesDone += n; run.states(statesDone); };

    // ---- which jobs are needed --------------------------------------------------------------------------------------------
    // The serial order: the states, each its sample and then the stories of the components that declare its element. A job's place is that
    // of the first state that needs it, a judgement's number counts the sample and then each component of each state.
    const states = [];
    let units = 0;
    for (const id of wanted) {
      for (const state of palette.get(id).states) {
        if (state.noVisual) continue;
        states.push({ id, el: palette.get(id), state, unit: units });
        units += 1 + map.elements[id].components.length;
      }
    }
    // More than any build has stories.
    const place = (s, k) => s * 2 ** 24 + k;
    const queue = createQueue(openings.bound);
    const ledger = createLedger(scratch, outDir, totals, openings.within);
    // The judgements of the stories that wait for a render; the stop of the run judges them with what there is.
    const waiting = new Set();
    const sampleOk = new Set();
    // A judgement that fails stops the run at its place, like a render (UI-LAY-10). A failed write is the earliest failure there is
    // (createLedger), so nothing more starts.
    const judgeAt = (pos, unit, fn) => {
      try { ledger.judge(unit, fn, pos); } catch (e) { queue.fail(ledger.failure() === null ? pos : -1, e); }
    };
    const storyJobs = new Map();
    // A state whose sample gave a root: the stories of its components enter the list, each once (UI-WEB-126, UI-WEB-671).
    const needStories = (s) => {
      const { id, unit } = states[s];
      const components = map.elements[id].components;
      if (components.length === 0) { statesEnded(); return; }
      let componentsLeft = components.length;
      try {
        if (storyIndex === null) storyIndex = readStoryIndex(uiRoot.dirPath(o.root, o.storybook, o.root));
      } catch (e) {
        queue.fail(place(s, 1), e);
        return;
      }
      let k = 0;
      sampleOk.add(s);
      components.forEach((component, j) => {
        const stories = storyFilesOf(component, storyIndex);
        // The place of this judgement: after the last story of its component and of those before it, and before the next one. It is set once
        // these stories are counted, because a render calls `run` when the count of the whole state is reached.
        let at;
        const judgement = {
          left: 0,
          at: () => at,
          run(judge = judgeAt) {
            waiting.delete(judgement);
            if (--componentsLeft === 0) statesEnded();
            judge(at, unit + 1 + j, (part) => judgeStateStories(states[s], component, stories, part, place(s, 0)));
          },
        };
        waiting.add(judgement);
        for (const story of stories) {
          k++;
          openings.need(story.id, place(s, k));
          if (storyCache.has(story.id) || openings.failedStory(story.id)) continue;
          let entry = storyJobs.get(story.id);
          if (entry === undefined) {
            entry = { waiting: [] };
            const own = entry;
            entry.job = queue.add(place(s, k), async () => {
              await renderStory(story.id);
              for (const w of own.waiting) if (--w.left === 0) w.run();
            });
            storyJobs.set(story.id, entry);
          } else queue.lower(entry.job, place(s, k));
          entry.waiting.push(judgement);
          judgement.left++;
        }
        at = place(s, k + 0.5);
        if (judgement.left === 0) judgement.run();
      });
    };
    const sampleDone = (s, outcome) => {
      const { id, unit } = states[s];
      judgeAt(place(s, 0), unit, (part) => judgeStateSample(states[s], outcome, part(() => place(s, 0))));
      if (outcome !== undefined && isPicture(outcome)) needStories(s);
      else {
        statesEnded();
        map.elements[id].components.forEach((_, j) => judgeAt(place(s, 0), unit + 1 + j, nothing));
      }
    };
    run.total(states.length + screenStates);
    states.forEach(({ id, el, state }, s) => {
      if (!el.ownStates.some((own) => own.name === state.name)) sampleDone(s, undefined);
      else queue.add(place(s, 0), async () => sampleDone(s, await renderSample(path.join(o.root, ...state.sample.split('/')), id, [state.name], () => place(s, 0), { path: state.sample, id, state: state.name })));
    });
    try {
      await queue.drain(workers);
    } catch (e) {
      openings.cut(ledger.failure() === null ? queue.failedAt() : ledger.failedAt());
      throw e;
    }
    // What the stop left waiting, in the serial order; nothing reads the queue any more, so a failure here is thrown.
    for (const judgement of [...waiting].sort((a, b) => a.at() - b.at())) {
      judgement.run((pos, unit, fn) => {
        try { ledger.judge(unit, fn, pos); } catch (e) { openings.cut(ledger.failure() === null ? pos : ledger.failedAt()); throw e; }
      });
    }

    // One combination: composed, rendered and compared with its baseline, and each story that names it with the same baseline. `at()`
    // is its place in the serial order.
    const runCombination = async (c, at, judge) => {
      const el = palette.get(c.id);
      const composed = combinations.compose(c.id, c.names);
      // UI-WEB-270: a refusal of the composer is one failing finding; the stories and the baseline are compared with nothing.
      if (composed.refused !== undefined) { judge((part) => part(at).found.push(`UNCOMPOSABLE-COMBINATION ${c.id} ${c.token} ${composed.refused}`)); return; }
      // The page is written outside --out and the repository, once, and removed at once: the renderer reads it from a file.
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-combination-'));
      let sample;
      try {
        const page = path.join(dir, 'sample.html');
        fs.writeFileSync(page, composed.html);
        sample = await renderSample(page, c.id, c.names, at, { path: composed.sample, id: c.id, state: c.token });
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
      judge((part) => {
        const one = part(at);
        const { found, emit } = one;
        if (sample === NOT_OPENED) return;
        if (sample === null) { found.push(`NO-ROOT ${composed.sample} ${c.id} ${c.token}`); return; }
        if (sample === ZERO_SIZE_ROOT) { found.push(`ZERO-SIZE-ROOT ${composed.sample} ${c.id} ${c.token}`); return; }
        const baseline = baselineOf(el, c.token);
        one.compared += judgeSample(c.id, c.token, sample, baseline, found, emit);
        for (const { component, story, info } of c.stories) one.compared += judgeStory(component, story, info, c.id, c.token, baseline, found, emit);
      });
    };
    // The items of a later phase in the serial order: no item starts once the run is stopped or has failed, and a failure after the
    // stop is none of the serial run.
    const inOrder = async (count, placeOfItem, fn) => {
      let failure = null;
      await runPool(count, workers, async (i) => {
        try { await fn(i); } catch (e) { if (failure === null || i < failure.i) failure = { i, e }; }
      }, () => failure !== null || openings.stopped());
      if (failure !== null && openings.within(placeOfItem(failure.i))) {
        openings.cut(placeOfItem(failure.i));
        throw failure.e;
      }
    };
    // A later phase of a stopped run does not start (UI-WEB-689).
    if (combinations !== null && !openings.stopped()) {
      // UI-WEB-269: the combinations that a story names, for the elements of the run: the stories of the components that declare an element
      // which the list above rendered (the cache, as for UI-WEB-126). A combination is named by its token, so the stories of one set meet.
      if (storyIndex === null) storyIndex = readStoryIndex(uiRoot.dirPath(o.root, o.storybook, o.root));
      const named = new Map();
      for (const id of wanted) {
        for (const component of map.elements[id].components) {
          for (const story of storyFilesOf(component, storyIndex)) {
            const info = storyCache.get(story.id);
            if (info === undefined || info.ds !== id) continue;
            const names = stateNames(info.state);
            // One distinct name is a state story, and a combination story that names an undeclared state is compared with nothing (UI-WEB-272).
            if (names === null || names.length < 2) continue;
            const c = combinationOf(palette.get(id), names);
            // UI-WEB-269: a combination that holds a state with no visual is never composed; its story is NO-VISUAL-STORY (below).
            if (c === null || c.names.some((n) => hiddenNames(palette.get(id)).has(n))) continue;
            const key = `${id}\0${c.token}`;
            if (!named.has(key)) named.set(key, { id, token: c.token, names: c.names, stories: [] });
            named.get(key).stories.push({ component, story, info });
          }
        }
      }
      const list = [...named.values()].sort((a, b) => cmp(`${a.id} ${a.token}`, `${b.id} ${b.token}`));
      const combinationLedger = createLedger(scratch, outDir, totals, openings.within);
      const combinationPlace = (i) => COMBINATION_PHASE + i;
      await inOrder(list.length, combinationPlace, (i) => runCombination(list[i], () => combinationPlace(i), (fn) => combinationLedger.judge(i, fn)))
        .catch((e) => { throw combinationLedger.failure() || e; });
    }
    if (profile.undeclaredState || profile.geometry) {
      if (storyIndex === null) storyIndex = readStoryIndex(uiRoot.dirPath(o.root, o.storybook, o.root));
    }
    // UI-WEB-292, UI-WEB-293: the parameters of every story of the build, read in one call to the preview of Storybook on one page and
    // opening no story, or null when the renderer has no such call or the call fails: then the stories are opened one by one, and the
    // one line on standard error says so, before the first of them is opened. Read at most once per run.
    let allParams;
    const readAllParams = async () => {
      if (allParams !== undefined) return allParams;
      let reason = 'the renderer has no one-call read of the story parameters';
      if (typeof renderer.allStoryParams === 'function') {
        try {
          const all = await renderer.allStoryParams(storyIndex.map((s) => s.id));
          // A story the call gives nothing for is a story it would miss: the call has failed, never a lookup with a hole in it.
          const hole = storyIndex.find((s) => !validParams(all && all[s.id]));
          if (hole === undefined) { allParams = all; return allParams; }
          reason = `the call gave no usable parameters for the story ${hole.id}`;
        } catch (e) {
          await browserLib.stopIfLost(true);
          reason = String(e && e.message !== undefined ? e.message : e).split('\n')[0];
        }
      }
      process.stderr.write(`${profile.name}: slow story lookup, every story is opened: ${reason}\n`);
      allParams = null;
      return allParams;
    };
    // The parameters of story `i` for a lookup of the stories no render has read: from the cache, else from the one call, else by opening it.
    const lookupParams = async (all, i, options) => {
      const id = storyIndex[i].id;
      // UI-WEB-685: a story that did not open is not opened again, and nothing is judged from it.
      if (openings.failedStory(id)) return null;
      if (storyCache.has(id)) return storyCache.get(id);
      // A story that is a state story still needs its page for the geometry rules (UI-WEB-275), which is a render, not a lookup.
      if (all !== null && !(options && options.geometry && all[id].state)) return options && options.geometry ? { ...all[id], geometry: null } : all[id];
      const opened = await openings.open(() => LOOKUP_PHASE + i, id, null, (more) => renderer.storyParams(id, { ...options, ...more }));
      return opened === null ? null : opened.value;
    };
    const lookupAll = async (all, options) => {
      const infos = [];
      await inOrder(storyIndex.length, (i) => LOOKUP_PHASE + i, async (i) => { infos[i] = await lookupParams(all, i, options); });
      return infos;
    };
    // The release run reads every story of the build once: the stories the loop above rendered come from its result (the cache); the
    // others come from the one call, and only a state story is opened, with the geometry of its settled page when the layer judges one
    // (UI-WEB-275: one navigation per story).
    let releaseInfos = null;
    if (o.release && (profile.undeclaredState || profile.geometry) && !openings.stopped()) {
      const options = profile.geometry ? { geometry: true } : undefined;
      releaseInfos = await lookupAll(await readAllParams(), options);
    }
    // UI-WEB-282..286: the state stories of the selected screens and layouts, each rendered at every configured width. The stories are
    // found by their parameters: the release run read them above; a merge request run reads them here, with the one call for the stories
    // no render of the loops above has read (UI-WEB-292), and no geometry is taken for any story but the ones of these screens.
    let screenInfos = null;
    // UI-WEB-689: what the stop of the run left unchecked among the states that the passports of the screens declare, each once per width.
    let screensUnchecked = null;
    if (screenPaths.size > 0 && !openings.stopped()) {
      if (storyIndex === null) storyIndex = readStoryIndex(uiRoot.dirPath(o.root, o.storybook, o.root));
      if (releaseInfos !== null) screenInfos = releaseInfos;
      else {
        screenInfos = await lookupAll(await readAllParams());
      }
      const declared = declaredStates(o.root, palette);
      const entities = discover(o.root).entries;
      const entityAt = new Map(entities.map((e) => [e.path, e]));
      const narrowest = Math.min(...screenWidths);
      // UI-WEB-305, UI-WEB-308: the pair of a state of a screen that has a sample, and the IDs of the blocks of the layout that the screen names, which the story
      // shows and the sample lacks. A layout that is missing or has no readable slots removes none.
      const pairOf = (entity, state) => {
        const e = entityAt.get(entity);
        if (!profile.sampleDrift || e === undefined || e.level !== 'screen' || !Array.isArray(e.states)) return null;
        const own = e.states.find((st) => st.name === state);
        if (own === undefined || typeof own.sample !== 'string') return null;
        const layout = entities.find((x) => x.level === 'layout' && x.name === e.layout);
        const removed = layout !== undefined && Array.isArray(layout.slots) ? layout.slots.flatMap((slot) => slot.blocks) : [];
        return { sampleFile: path.join(o.root, ...own.sample.split('/')), removed, name: { path: own.sample, id: entity, state } };
      };
      const jobs = [];
      storyIndex.forEach((story, i) => {
        const info = screenInfos[i];
        if (!info || info.ds || !screenPaths.has(info.screen) || typeof info.state !== 'string' || info.state === '') return;
        // A state the entity does not declare is the finding of UI-WEB-125 and is compared with nothing.
        const names = declared.entities.get(info.screen);
        if (names === undefined || !names.has(info.state)) return;
        const pair = pairOf(info.screen, info.state);
        for (const width of screenWidths) jobs.push({ story, entity: info.screen, state: info.state, width, pair });
      });
      // UI-WEB-306, UI-WEB-315, UI-WEB-316: the SAMPLE-DRIFT lines of one pair at one width. The sample is rendered alone in a window as wide as the content
      // area of the story; a side that cannot be rendered makes the one `render` line instead of the comparison.
      // The message of a failed side is the first non-empty line of its error; no error, or an empty message, is no message (UI-WEB-316).
      const firstLine = (e) => {
        const text = e !== null && e !== undefined && typeof e.message === 'string' ? e.message : '';
        return text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/).find((l) => l.trim() !== '') || '';
      };
      const driftLines = async (entity, name, width, pair, at, shot, storyFailure, storyError = null) => {
        const drift = profile.sampleDrift;
        const snapshot = shot === null ? null : shot.geometry;
        let storyWhy = storyFailure;
        if (storyWhy === null) storyWhy = shot.png === null ? 'no-root' : !snapshot || !snapshot.drift ? 'error' : null;
        let sample = null;
        let sampleWhy = null;
        let sampleError = null;
        try {
          fs.readFileSync(pair.sampleFile);
        } catch (e) { sampleWhy = 'unreadable'; sampleError = e; }
        if (sampleWhy === null) {
          try {
            // A renderer that cannot give a snapshot, or gives none, has no error behind the failure: only an error of reading or rendering is a message (UI-WEB-316).
            if (typeof renderer.sampleSnapshot !== 'function') sampleWhy = 'error';
            else {
              const window = storyWhy === null ? drift.windowWidth(snapshot, new Set(pair.removed), width) : width;
              const opened = await openings.open(at, null, pair.name, (more) => renderer.sampleSnapshot(pair.sampleFile, window, more));
              // UI-WEB-691: a pair whose sample froze has no SAMPLE-DRIFT line at this width.
              if (opened === null) return [];
              sample = opened.value;
              if (!sample || !sample.drift) sampleWhy = 'error';
            }
          } catch (e) {
            if (e instanceof browserLib.LostError) throw e;
            sampleWhy = e && e.reason === 'unreadable' ? 'unreadable' : 'error'; sampleError = e;
          }
        }
        const label = `SAMPLE-DRIFT ${entity} ${name}`;
        if (storyWhy !== null || sampleWhy !== null) {
          // The story's message first, then the sample's; a side that rendered or has no message adds nothing, not even a separator.
          const why = [storyWhy !== null ? firstLine(storyError) : '', sampleWhy !== null ? firstLine(sampleError) : ''].filter((m) => m !== '').join('; ');
          return [`${label} render sample=${sampleWhy || 'ok'} story=${storyWhy || 'ok'}${why === '' ? '' : `: ${why}`}`];
        }
        return drift.judge({ sample, story: snapshot, removed: new Set(pair.removed), width, narrowest: width === narrowest })
          .map((d) => `${label} ${d.fact} sample=${d.sample} story=${d.story}`);
      };
      const screenLedger = createLedger(scratch, outDir, totals, openings.within);
      const screenPlace = (i) => SCREEN_PHASE + i;
      // A stop in the lookup above leaves the whole screen phase unstarted.
      const comparing = !openings.stopped();
      // A state at a width is done when each of its stories is; one that no story shows needs no render.
      const stateOf = ({ entity, state, width }) => `${entity} ${state} ${width}`;
      const rendersLeft = new Map();
      for (const job of jobs) rendersLeft.set(stateOf(job), (rendersLeft.get(stateOf(job)) || 0) + 1);
      if (comparing) statesEnded(Math.max(0, screenStates - rendersLeft.size));
      const screenJob = async (i) => {
        const { story, entity, state, width, pair } = jobs[i];
        const found = [];
        const judged = (compared, emit = () => {}) => screenLedger.judge(i, (part) => {
          const one = part(() => screenPlace(i));
          emit(one.emit);
          one.found.push(...found);
          one.compared = compared;
        }, screenPlace(i));
        const name = `${state}@${width}`;
        const baselineFile = path.join(o.root, ...screenBaselineRel(entity, state, width).split('/'));
        const baseline = fs.existsSync(baselineFile) ? fs.readFileSync(baselineFile) : null;
        let shot;
        try {
          const opened = await openings.open(() => screenPlace(i), story.id, null, (more) => renderer.screenStory(story.id, width, more));
          // UI-WEB-687: no line of this render, the `render` line of a drift pair included.
          if (opened === null) { judged(0); return; }
          shot = opened.value;
        } catch (e) {
          // UI-WEB-316: a story that does not render is the finding of its pair, never the end of the run; a state with no pair keeps the failure.
          if (pair === null || e instanceof browserLib.LostError) throw e;
          found.push(...await driftLines(entity, name, width, pair, () => screenPlace(i), null, 'error', e));
          judged(0);
          return;
        }
        if (pair !== null) found.push(...await driftLines(entity, name, width, pair, () => screenPlace(i), shot, null));
        // A story that gives no page at this width (its parameters changed between the two reads) is no screen state story: nothing to compare.
        if (shot.png === null) { found.push(`NO-ROOT ${story.importPath} ${entity} ${name}`); judged(0); return; }
        const rel = path.join(...entity.split('/'), `${name}.png`);
        // UI-WEB-282: the page is judged by the geometry rules at every width, with or without a baseline.
        if (profile.geometry) found.push(...geometryLines(profile.geometry, palette, false, story.importPath, { ds: null, screen: entity, state, geometry: shot.geometry }));
        if (baseline === null) { found.push(`MISSING-BASELINE ${entity} ${name}`); judged(0, (emit) => emit(rel, shot.png)); return; }
        judged(1, (emit) => {
          emit(rel, shot.png);
          if (!png.compare(shot.png, baseline, tolerance).equal) {
            found.push(`MISMATCH ${story.importPath} ${entity} ${name}`);
            const d = png.diff(baseline, shot.png);
            if (d !== null) emit(path.join('diff', rel), d);
          }
        });
      };
      if (comparing) await inOrder(jobs.length, screenPlace, async (i) => {
        await screenJob(i);
        const left = rendersLeft.get(stateOf(jobs[i])) - 1;
        rendersLeft.set(stateOf(jobs[i]), left);
        if (left === 0) statesEnded();
      }).catch((e) => {
        if (screenLedger.failure() === null) throw e;
        openings.cut(screenLedger.failedAt());
        throw screenLedger.failure();
      });
      if (comparing && openings.stopped()) screensUnchecked = jobs.filter((_, i) => !openings.within(screenPlace(i))).length;
    }
    // Story `i` as the loops below may judge it: what a lookup or a render read of it, up to the stop (UI-LAY-17). A render that did
    // not open left nothing here; what another render of the same story read is judged (UI-WEB-687).
    const infoAt = (i) => {
      const { id } = storyIndex[i];
      if (storyCache.has(id)) return cached(id);
      return releaseInfos !== null && openings.within(LOOKUP_PHASE + i) ? releaseInfos[i] : undefined;
    };
    const cached = (id) => (storyCache.has(id) && openings.within(openings.placeOf(id)) ? storyCache.get(id) : undefined);
    if (profile.geometry) {
      // UI-WEB-275: every story the run rendered is judged by the geometry rules: the cache for a run without --release, the whole build with it.
      storyIndex.forEach((story, i) => {
        const info = infoAt(i);
        // UI-WEB-568: a story that names a state with no visual has that one finding in place of its GEOMETRY lines.
        if (noVisualStoryLines(palette, story.importPath, info, combinations !== null).length > 0) return;
        findings.push(...geometryLines(profile.geometry, palette, combinations !== null, story.importPath, info));
      });
    }
    // UI-WEB-568: the stories that name a state with no visual, among those UI-WEB-126 says: every story of the build for a release run of
    // the web layer, else the ones of the run's components that the loops above rendered.
    if (releaseInfos !== null && profile.undeclaredState) {
      storyIndex.forEach((story, i) => findings.push(...noVisualStoryLines(palette, story.importPath, infoAt(i), combinations !== null)));
    } else if (storyIndex !== null) {
      for (const id of wanted) {
        for (const component of map.elements[id].components) {
          for (const story of storyFilesOf(component, storyIndex)) {
            findings.push(...noVisualStoryLines(palette, story.importPath, cached(story.id), combinations !== null));
          }
        }
      }
    }
    if (profile.undeclaredState) {
      const declared = declaredStates(o.root, palette);
      if (o.release) {
        // UI-WEB-126: the release run judges every story of the build.
        // A story the loop above rendered already carries its parameters (the cache); only the others are opened here.
        storyIndex.forEach((story, i) => {
          const line = undeclaredLine(declared, story.importPath, infoAt(i), combinations !== null);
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
              if (seen.has(story.id) || cached(story.id) === undefined) continue;
              seen.add(story.id);
              const line = undeclaredLine(declared, story.importPath, cached(story.id), combinations !== null);
              if (line !== null) findings.push(line);
            }
          }
        }
        // The stories of the selected screens and layouts (UI-WEB-126), read for the comparison above.
        if (screenInfos !== null) {
          storyIndex.forEach((story, i) => {
            // A lookup after the stop may be done when other workers ran beside it, and not with one (UI-LAY-9).
            const info = openings.within(LOOKUP_PHASE + i) ? screenInfos[i] : undefined;
            if (!info || info.ds || !screenPaths.has(info.screen)) return;
            const line = undeclaredLine(declared, story.importPath, info, combinations !== null);
            if (line !== null) findings.push(line);
          });
        }
      }
    }
    // ---- the stories that did not open (UI-WEB-686..689) --------------------------------------------------------------------
    const failures = openings.failures();
    if (failures.length > 0) {
      if (storyIndex === null) storyIndex = readStoryIndex(uiRoot.dirPath(o.root, o.storybook, o.root));
      findings.push(...failures.map((f) => failedLine(f, storyIndex, map)));
    }
    if (openings.stopped()) {
      // A state of an element is unchecked when its sample, or a story it needs, comes after the stop.
      const elements = states.filter((st, s) => st.el.ownStates.some((own) => own.name === st.state.name) && (!openings.within(place(s, 0))
        || (sampleOk.has(s) && map.elements[st.id].components.some((c) => storyFilesOf(c, storyIndex).some((x) => !openings.within(openings.placeOf(x.id))))))).length;
      if (screensUnchecked === null) {
        const declared = declaredStates(o.root, palette).entities;
        screensUnchecked = [...screenPaths].reduce((sum, p) => sum + (declared.has(p) ? declared.get(p).size : 0) * screenWidths.length, 0);
      }
      stopLine = openings.stopText(elements + screensUnchecked);
    }
  } finally {
    // In a run that fails part way too: the lines of the second attempts, and nothing kept of a render after the stop (UI-WEB-647).
    for (const text of openings.secondAttempts()) process.stderr.write(`${profile.name}: ${text}\n`);
    if (openings.stopped() && typeof renderer.forget === 'function') renderer.forget(openings.forgotten());
    scratch.remove();
    await renderer.close();
  }
  if (stopLine !== null) process.stderr.write(`${profile.name}: ${stopLine}\n`);
  const unique = [...new Set(findings)].sort(cmp);
  if (unique.length > 0) process.stdout.write(unique.join('\n') + '\n');
  // A DEBT-MISMATCH or DEBT-MISSING-STORY is printed with the findings but is not a failure; a run with only such lines is clean.
  if (unique.some((l) => !isDebtLine(l))) return 1;
  process.stdout.write(`${profile.name}: OK (${totals.images} images)\n`);
  return 0;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), target: null, full: false, elements: null, screens: null, out: null, storybook: 'storybook-static', renderer: null, release: false };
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
    else if (a === '--screens') o.screens = value(i++, a);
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
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  o.root = uiRoot.appRootOf(o.root);
  if (o.release && o.command !== 'compare') throw new UsageError('--release belongs to compare only');
  if (o.screens !== null && o.command !== 'compare') throw new UsageError('--screens belongs to compare only');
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
    } else if (opening.gaveUpABrowser()) {
      // Rethrown, Node would report it only after the exit below had ended the process with 0.
      process.stderr.write(`${util.inspect(e, { maxStringLength: Infinity })}\n`);
      process.exitCode = 1;
    } else {
      throw e;
    }
  } finally {
    // UI-LAY-19: here, with the work and the exit code of the command done, never inside the close of the renderer.
    opening.endIfGivenUp();
    // UI-WEB-700: what a lost browser left unsettled may hold the process open.
    if (browserLib.abandonedRun()) setImmediate(() => process.stdout.write('', () => process.stderr.write('', () => process.exit())));
  }
}

// The element, story and palette readers are shared with the accessibility gate of stack/ui-web (ui-web-a11y.cjs,
// UI-WA-2), which enumerates the same elements and stories.
module.exports = { main, FailError, noVisualStoryLines, validParams, stateNames, combinationOf, baselineRel, assertOutOutsideBaselines, isDebtLine, debtMissingStory, loadProject, readElements, readStoryIndex, storyFilesOf, write, selectScreens, createFileSelection };

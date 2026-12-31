// ui-web-shot-key.cjs — the key of one render of the screenshot job (facts UI-WEB-631 to UI-WEB-641): a hash over the content of
// everything its picture depends on. Not a command: it is required. Node core only; the only program it starts is `git`, to list the files.
//
// Owns: the source tree of the key, which files are in every key and which enter by reference, the walk of the references of scripts,
// stylesheets and markup, the judgement of the build configuration, and the environment of the render.
//
// Deliberately NOT here: the store (ui-web-shot-store.cjs), which render a run needs (the engine), a second scan of imports of scripts
// (ui-linkage.cjs), the reading of a tsconfig chain (ui-linkage.cjs), the token reader (ui-story-parameters.cjs), and what of a page is
// a comment or a script and the judging of the scripts of a sample page (ui-web-sample-script.cjs).
//
// The one rule of this file: what it cannot tell widens the key, never narrows it (UI-WEB-631). Every form it accepts as harmless is
// on a closed list; whatever is not on it puts the content of the whole source tree into the key (UI-WEB-637, UI-WEB-638).
//
// API
//   createKeyer({root, env, versions?, profile?}) -> keyer, `root` the application root. `profile` is what another job that keeps results
//     changes: {format, outDirs, settings(text), moreVersions(env)}: the marker of its keys, its output folders (no source), the settings
//     file as the text its keys hold, and more versions of its environment. Without it the keys are those of the screenshot job.
//     keyer.unusable        null, or why no key of this run may be used at all (UI-WEB-636, UI-WEB-639)
//     keyer.firstWhole()    null, or the first cause that put the whole source tree into a key so far (UI-WEB-655)
//     keyer.story(file, {storyId, width, outset})     a story or a state story at one width; `file` repo-relative
//     keyer.sample(file, {id, outset})                the sample of a state
//     keyer.page(html, sampleFile, {id, outset})      the composed sample of a combination, `sampleFile` the page it was composed into
//     keyer.snapshot(file, {width})                   the sample read for the drift judgement
//       each -> {key, holds(file): whether the key holds the content of that repo-relative file, whole: null | cause}
//     keyer.stories()       {files: [the stories files], closed: whether the configuration takes no other files as stories}
//   for a key that is not that of a story (an application screen of the accessibility job, UI-WA-99):
//     keyer.files           the source tree (UI-WEB-638), repo-relative, sorted
//     keyer.contentOf(file) the hash of the bytes of a file, or null when it has none of its own
//     keyer.screen({files, what, variables}) -> {key, files, whole: null | cause}; `files` null stands for the whole source tree
//     keyer.screenDoubt()   null, or why no screen key may be used

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { builtinModules } = require('module');
const linkage = require('../../ui/tooling/ui-linkage.cjs');
const affected = require('../../ui/tooling/ui-affected.cjs');
const uiRoot = require('../../ui/tooling/ui-root.cjs');
const { discover } = require('../../ui/tooling/ui-entities.cjs');
// Only the comments that are surely comments are blanked: the tokens can take real text for one, and a lost name narrows a key.
const { blankSureComments } = require('../../ui/tooling/ui-screen-walk.cjs');
const { tokenize, brackets } = require('../../ui/tooling/ui-story-parameters.cjs');
const webConfig = require('./ui-web-config.cjs');
const { readPage, judgeScript } = require('./ui-web-sample-script.cjs');
const sourceMaps = require('../../ui/tooling/ui-source-maps.cjs');

const { cmp } = linkage;
const FORMAT = 'ui-web-shot-key/1';

const SCRIPT_RE = /\.(?:[cm]?[jt]sx?)$/i;
const STYLE_RE = /\.(?:css|scss|sass|less|pcss)$/i;
const MARKUP_RE = /\.(?:html|htm)$/i;
const SVG_RE = /\.svg$/i;
// Files a page loads as they are: they name no other file.
const LEAF_RE = /\.(?:json|png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mp3|wav|ogg|pdf|txt|md|csv|tsv)$/i;
// UI-WEB-635: the kinds that may enter by reference alone.
const REFERENCE_KIND_RE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|mdx|css|scss|sass|less|pcss|html|htm|svg|png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf|eot)$/i;
const STORY_RE = /\.stories\.(?:[^/]*\.)?(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|mdx|vue|svelte|astro)$/;
// UI-WEB-653: the glob forms that are read completely: a last segment `*.stories.` followed by extensions STORY_RE knows, plain or as
// `@(a|b)` or `{a,b}`, and no extended pattern in the folders. Every other form may take a file this module does not see as a story.
const STORY_EXT = '(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|mdx|vue|svelte|astro)';
const STORY_GLOB_RE = new RegExp(`^(?:[^()!|]*/)?\\*\\.stories\\.(?:${STORY_EXT}|@\\((?:${STORY_EXT}\\|)*${STORY_EXT}\\)|\\{(?:${STORY_EXT},)*${STORY_EXT}\\})$`);
const BASELINE_RE = /(?:^|\/)design\/baselines\//;
const STORYBOOK = '.storybook';
const ENTRY_EXTS = ['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'mtsx', 'cts', 'ctsx'];
const ENTRY_NAMES = ['main', 'preview', 'manager', 'middleware', 'config', 'addons', 'vitest.setup', 'test-runner'];
const HTML_ENTRIES = ['preview-head.html', 'preview-body.html', 'manager-head.html'];
// The directories of the job: the dependency cache and what the job writes (UI-WEB-638).
const NOT_SOURCE = ['.ui-deps-cache/', 'ui-web-screenshots/', 'storybook-static/'];
const RESOLVE_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts', '.json'];
const STYLE_EXTS = ['.scss', '.sass', '.css', '.less'];
// File-name variants a bundler may prefer to the plain file.
const VARIANTS = ['web', 'ios', 'android', 'native', 'windows', 'macos', 'tv'];
// The manifest of a folder may name the file that wins for it (UI-WEB-632).
const FOLDER_ENTRIES = ['main', 'module', 'browser', 'source', 'style', 'sass', 'exports'];
// The functions of a stylesheet that take a path.
const SINKS = 'url|src|data-uri|load-css|image-size|image-width|image-height|svg-load|inline-svg|image-url|font-url|asset-url';
// The functions that take a list of images, among them paths as strings.
const IMAGE_LISTS = '-webkit-image-set|image-set|-webkit-cross-fade|cross-fade|image';
// The functions of CSS, Sass and Less that take no path. A call of any other one that neither the tree defines nor a package brings, with a
// computed argument, may be building a path, so it widens (UI-WEB-674).
const PLAIN_FUNCTIONS = new Set(`abs acos adjust adjust-color adjust-hue alpha anchor anchor-size append asin atan atan2 attr blackness blend blue blur brightness
call calc calc-args calc-name ceil change change-color channel circle clamp color color-mix comparable compatible complement conic-gradient
contain-intrinsic contrast content-exists cos counter counters cubic-bezier darken deep-merge deep-remove desaturate device-cmyk
difference dir div drop-shadow e element ellipse env escape exp fade fade-in fade-out fadein fadeout feature-exists fit-content floor format
function-exists get get-function global-variable-exists grayscale green has has-key has-slash host host-context hsl hsla hsv hsva hue
hue-rotate hwb hypot ie-hex-str if index insert inset inspect invert is is-bracketed is-in-gamut is-legacy is-missing
is-powerless iscolor isdefined isem iskeyword isnumber ispercentage ispixel isruleset isstring isunit isurl join keys lab lang layer
lch length light-dark lighten lightness linear linear-gradient list-separator local log luma luminance map map-deep-merge map-deep-remove
map-get map-has-key map-keys map-merge map-remove map-set map-values matrix matrix3d max merge min minmax mix mixin-exists mod
module-functions module-mixins module-variables multiply negation ng-deep not nth nth-child nth-last-child nth-last-of-type nth-of-type oklab
oklch opacify opacity overlay paint palette-mix part path percentage perspective polygon pow quote radial-gradient random range rect red
rem remove repeat repeating-conic-gradient repeating-linear-gradient repeating-radial-gradient replace rgb rgba rotate rotate3d rotatex
rotatey rotatez round same saturate saturation scale scale-color scale3d scalex scaley scalez screen scroll selector selector-append
selector-extend selector-nest selector-parse selector-replace selector-unify selectors separator sepia set set-nth shade shape sign simple-selectors
sin skew skewx skewy slash slice slotted softlight space spin split sqrt steps str-index str-insert str-length str-slice string supports
symbols tan tint to-gamut to-lower-case to-space to-upper-case translate translate3d translatex translatey translatez transparentize
type-of unify unique-id unit unitless unquote values var variable-exists view where whiteness xywh zip zoom matches any -webkit-any -moz-any
url-prefix domain regexp view-transition-group view-transition-image-pair view-transition-old view-transition-new highlight cue future past
current state heading has-popover nth-col nth-last-col toggle attr-is symbol resolution image-rect paint-order leader target-counter
target-counters target-text running string-set content type calc-size sibling-index sibling-count media style scroll-state if-env first
-moz-calc -webkit-calc -webkit-gradient -webkit-linear-gradient -moz-linear-gradient format-percentage percentage unitless keywords
color-contrast contrast-color device-cmyk ray superellipse`.split(/\s+/));
const QUERIES = new Set(['', 'raw', 'url', 'inline', 'no-inline', 'worker']);
// UI-WEB-640: the settings of the layer that only judge a picture, and the widths, which are part of the key of their own renders.
const NOT_IN_KEY = new Set(['channelTolerance', 'pixelTolerance', 'screenWidths', sourceMaps.SWITCH_KEY]);

// ---------------------------------------------------------------------------
// The known set-ups (UI-WEB-637)
// ---------------------------------------------------------------------------

// The framework this layer knows by itself; a framework layer brings its own as `tooling/ui-<layer>-shot-key.cjs` beside this one.
const FRAMEWORKS = new Set(['@storybook/react-vite']);
function frameworkLayers() {
  const stack = path.join(__dirname, '..', '..');
  const files = fs.readdirSync(stack).sort(cmp).map((layer) => path.join(stack, layer, 'tooling', `ui-${layer}-shot-key.cjs`)).filter((f) => fs.existsSync(f));
  return new Map(files.map((f) => require(f)).map((m) => [m.framework, m]));
}
const ADDONS = new Set(['@storybook/addon-a11y', '@storybook/addon-docs', '@storybook/addon-themes', '@storybook/addon-links', '@storybook/addon-essentials',
  '@storybook/addon-interactions', '@storybook/addon-controls', '@storybook/addon-actions', '@storybook/addon-viewport', '@storybook/addon-backgrounds',
  '@storybook/addon-toolbars', '@storybook/addon-measure', '@storybook/addon-outline', '@storybook/addon-highlight', '@storybook/addon-vitest',
  '@storybook/experimental-addon-test', '@storybook/addon-onboarding', '@chromatic-com/storybook']);
const MAIN_KEYS = new Set(['stories', 'addons', 'framework', 'staticDirs', 'docs', 'core', 'features', 'typescript', 'tags', 'logLevel']);
const MAIN_IMPORTS = /^(?:@storybook\/[\w-]+(?:\/[\w-]+)?|storybook(?:\/[\w-]+)*)$/;
const VITE_IMPORTS = new Set(['vite', 'vitest/config', '@vitejs/plugin-react', '@vitejs/plugin-react-swc', 'vite-tsconfig-paths']);
const VITE_PLUGINS = new Set(['@vitejs/plugin-react', '@vitejs/plugin-react-swc', 'vite-tsconfig-paths']);
// Keys of a Vite configuration that a Storybook build does not take a file from; their value may be any expression.
const VITE_IGNORED = new Set(['server', 'preview', 'test', 'clearScreen', 'logLevel', 'appType']);
const INSTALL_RE = /^(?:npm ci|pnpm (?:install|i) --frozen-lockfile|yarn (?:install )?--(?:frozen-lockfile|immutable))(?: --(?:no-audit|no-fund|prefer-offline|ignore-scripts|silent))*$/;
const BUILD_RE = /^(?:(?:npx|pnpm(?: exec)?|yarn(?: run)?) )?storybook build(?: -o storybook-static| --output-dir storybook-static)?(?: --(?:quiet|disable-telemetry|test))*$/;
const SCRIPT_CALL_RE = /^(?:npm run|pnpm(?: run)?|yarn(?: run)?) ([\w:-]+)$/;

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
// The same text whatever the order of the keys, so a reformatted setting is the same value.
const canonical = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v !== null && typeof v === 'object') return `{${Object.keys(v).sort(cmp).map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
};
const under = (p, dir) => dir === '' || p === dir || p.startsWith(`${dir}/`);
const extOf = (p) => path.posix.extname(p).toLowerCase();

// UI-WEB-640: the settings file by its values, so that the ones that only judge are in no key, the whole tree of a key included.
function settingsOf(text) {
  try {
    return canonical(Object.fromEntries(Object.entries(JSON.parse(text.replace(/^\uFEFF/, ''))).filter(([k]) => !NOT_IN_KEY.has(k))));
  } catch (_) {
    return text;
  }
}

// ---------------------------------------------------------------------------
// The source tree (UI-WEB-638)
// ---------------------------------------------------------------------------

function git(repo, args) {
  const r = cp.spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  return r.stdout.split('\0').filter((l) => l !== '');
}

// Map path -> {kind: 'file' | 'link' | 'module', object}: every tracked file and every untracked one that no ignore rule hides.
function listTree(repo, notSource) {
  const tree = new Map();
  const add = (name, kind, object) => {
    if (name.split('/').includes('node_modules') || notSource.some((d) => name.startsWith(d)) || BASELINE_RE.test(name)) return;
    tree.set(name, { kind, object });
  };
  for (const entry of git(repo, ['ls-files', '-s', '-z'])) {
    const tab = entry.indexOf('\t');
    const [mode, object] = entry.slice(0, tab).split(' ');
    add(entry.slice(tab + 1), mode === '120000' ? 'link' : mode === '160000' ? 'module' : 'file', object);
  }
  // Git says nothing of the kind of an untracked file, so a link among them is asked of the file system.
  const isLink = (name) => {
    try { return fs.lstatSync(path.join(repo, ...name.split('/'))).isSymbolicLink(); } catch (_) { return false; }
  };
  for (const name of git(repo, ['ls-files', '-z', '--others', '--exclude-standard']).map((n) => n.replace(/\/$/, ''))) add(name, isLink(name) ? 'link' : 'file', null);
  return tree;
}

// ---------------------------------------------------------------------------
// The text of a script, and a literal value in it
// ---------------------------------------------------------------------------

const OPAQUE = Object.freeze({ opaque: true });

// The value of the literal at token `i`: {value, next}. Whatever is no literal is OPAQUE up to the next `,` of its level; a call of an
// imported name is {call: name, args} so a plugin list can be read.
function literalAt(p, i) {
  const { tokens, match } = p;
  const is = (k, v) => tokens[k] !== undefined && tokens[k].t === 'punct' && tokens[k].v === v;
  const done = (k) => k >= tokens.length || is(k, ',') || is(k, '}') || is(k, ']') || is(k, ')') || is(k, ';');
  const skip = (k) => {
    while (!done(k)) k = match[k] > k ? match[k] + 1 : k + 1;
    return { value: OPAQUE, next: k };
  };
  const tk = tokens[i];
  if (tk === undefined) return { value: OPAQUE, next: i };
  let result = null;
  if (tk.t === 'str') result = { value: tk.v, next: i + 1 };
  else if (tk.t === 'num') result = { value: Number(tk.v), next: i + 1 };
  else if (tk.t === 'id' && ['true', 'false', 'null', 'undefined'].includes(tk.v)) result = { value: tk.v === 'true' ? true : tk.v === 'false' ? false : null, next: i + 1 };
  else if (tk.t === 'id' && is(i + 1, '(')) {
    const args = [];
    let k = i + 2;
    while (k < match[i + 1]) {
      const a = literalAt(p, k);
      args.push(a.value);
      k = a.next + (is(a.next, ',') ? 1 : 0);
      if (k <= i + 2) return skip(i);
    }
    result = { value: { call: tk.v, args }, next: match[i + 1] + 1 };
  } else if (is(i, '[')) {
    const out = [];
    let k = i + 1;
    while (k < match[i]) {
      const a = literalAt(p, k);
      out.push(a.value);
      if (a.next <= k) return skip(i);
      k = a.next + (is(a.next, ',') ? 1 : 0);
    }
    result = { value: out, next: match[i] + 1 };
  } else if (is(i, '{')) {
    const out = Object.create(null);
    let k = i + 1;
    while (k < match[i]) {
      const key = tokens[k];
      if (key.t !== 'id' && key.t !== 'str') return { value: OPAQUE, next: match[i] + 1 };
      if (is(k + 1, ':')) {
        const a = literalAt(p, k + 2);
        out[key.v] = a.value;
        k = a.next;
      } else if (is(k + 1, '(')) {
        out[key.v] = OPAQUE;
        k = skip(k + 1).next;
      } else {
        out[key.v] = OPAQUE;
        k += 1;
      }
      if (is(k, ',')) k += 1;
      else if (k < match[i]) return { value: OPAQUE, next: match[i] + 1 };
    }
    result = { value: out, next: match[i] + 1 };
  }
  if (result === null) return skip(i);
  // `x satisfies T` and `x as T` keep the value; any other operator behind a literal does not.
  let k = result.next;
  if (tokens[k] !== undefined && tokens[k].t === 'id' && (tokens[k].v === 'as' || tokens[k].v === 'satisfies')) {
    while (!done(k)) k = match[k] > k ? match[k] + 1 : k + 1;
    return { value: result.value, next: k };
  }
  return done(k) || tokens[k].nl ? result : skip(i);
}

// A configuration module of a closed form: imports, at most constants that hold the exported value, one `export default`.
// Returns {value, imports: Map local name -> specifier} or null for any other form.
function readConfigModule(text) {
  let p;
  try {
    const tokens = tokenize(text);
    p = Object.assign({ tokens }, brackets(tokens));
  } catch (_) { return null; }
  const { tokens, match } = p;
  const is = (k, v) => tokens[k] !== undefined && tokens[k].t !== 'str' && tokens[k].v === v;
  const imports = new Map();
  const constants = new Map();
  let value;
  let i = 0;
  while (i < tokens.length) {
    if (is(i, ';')) { i++; continue; }
    if (is(i, 'import')) {
      let k = i + 1;
      const names = [];
      while (k < tokens.length && tokens[k].t !== 'str') {
        if (tokens[k].t === 'id' && !['type', 'as', 'from'].includes(tokens[k].v)) names.push(tokens[k].v);
        if (is(k, '(')) return null;
        k++;
      }
      if (k >= tokens.length) return null;
      for (const n of names) imports.set(n, tokens[k].v);
      if (names.length === 0) imports.set(`#${k}`, tokens[k].v);
      i = k + 1;
    } else if (is(i, 'const')) {
      let k = i + 2;
      while (k < tokens.length && !is(k, '=')) k = match[k] > k ? match[k] + 1 : k + 1;
      if (tokens[i + 1] === undefined || k >= tokens.length) return null;
      const a = literalAt(p, k + 1);
      constants.set(tokens[i + 1].v, a.value);
      i = a.next;
    } else if (is(i, 'export') && is(i + 1, 'default') && value === undefined) {
      const named = tokens[i + 2];
      if (named !== undefined && named.t === 'id' && constants.has(named.v)) { value = constants.get(named.v); i += 3; } else {
        const a = literalAt(p, i + 2);
        value = a.value;
        i = a.next;
      }
    } else return null;
  }
  if (value !== null && typeof value === 'object' && (value.call === 'defineConfig' || value.call === 'defineMain') && value.args.length === 1) value = value.args[0];
  return value === null || typeof value !== 'object' || Array.isArray(value) || value === OPAQUE || value.call !== undefined ? null : { value, imports };
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && v !== OPAQUE && v.call === undefined;
const isLiteral = (v) => v !== OPAQUE && (v === null || typeof v !== 'object' || (v.call === undefined && Object.values(v).every(isLiteral)));
const nameOf = (v) => (typeof v === 'string' ? v : isPlain(v) && typeof v.name === 'string' ? v.name : null);
const textsIn = (v, out = []) => {
  if (typeof v === 'string') out.push(v);
  else if (v !== null && typeof v === 'object' && v !== OPAQUE) for (const x of Object.values(v)) textsIn(x, out);
  return out;
};

// ---------------------------------------------------------------------------
// The paths a written one may stand for (UI-WEB-632): a bundler cuts a query or a fragment, decodes percent encoding and reads the escapes
// of CSS, and a file name may hold any of these characters itself. So each way of taking it is tried and every file found counts.
// ---------------------------------------------------------------------------

function spellings(written) {
  const out = new Set();
  const decoded = (v) => { try { return decodeURIComponent(v); } catch (_) { return v; } };
  const unescaped = (v) => v.replace(/\\(?:([0-9a-fA-F]{1,6}) ?|(.))/g, (_, hex, one) => (hex === undefined ? one : String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff))));
  for (const v of [written, written.split('?')[0].split('#')[0], written.split('?')[0]]) {
    for (const w of [v, decoded(v)]) {
      out.add(w);
      if (w.includes('\\')) out.add(unescaped(w));
    }
  }
  out.delete('');
  return [...out];
}

// ---------------------------------------------------------------------------
// The forms of a script that load (UI-WEB-638)
// ---------------------------------------------------------------------------

const GLOBALS = new Set(['globalThis', 'window', 'self', 'global']);
const DECLARES = new Set(['const', 'let', 'var', 'function', 'class', 'import', 'as', 'declare', 'namespace', 'enum', 'type', 'interface']);

const CONFIG_META = new Set(['url', 'dirname', 'filename']);

// The indices of the tokens inside `declare global`, `declare namespace` and `declare module` blocks.
function ambientTokens(tokens) {
  const out = new Set();
  const v = (i) => (tokens[i] === undefined || tokens[i].t === 'str' ? '' : tokens[i].v);
  for (let i = 0; i < tokens.length; i++) {
    if (v(i) !== 'declare' || !['global', 'namespace', 'module'].includes(v(i + 1))) continue;
    let k = i + 2;
    while (k < tokens.length && v(k) !== '{' && v(k) !== ';' && !tokens[k].nl) k++;
    for (let depth = 0; k < tokens.length && (depth > 0 || v(k) === '{'); k++) {
      depth += v(k) === '{' ? 1 : v(k) === '}' ? -1 : 0;
      out.add(k);
    }
  }
  return out;
}

// The last token of the arrow function whose `=>` is at `arrow`: its closing brace, or where its expression can end. In doubt it ends
// early, so a use after it is judged as the global one.
function arrowEnd(tokens, arrow) {
  const v = (i) => (tokens[i] === undefined || tokens[i].t === 'str' ? '' : tokens[i].v);
  const braces = v(arrow + 1) === '{';
  let depth = 0;
  for (let k = arrow + 1; k < tokens.length; k++) {
    if (['(', '[', '{'].includes(v(k))) depth++;
    else if ([')', ']', '}'].includes(v(k))) {
      if (depth === 0) return k - 1;
      depth--;
      if (depth === 0 && braces) return k;
    } else if (depth === 0 && (v(k) === ',' || v(k) === ';' || (tokens[k].nl && k > arrow + 1))) return k - 1;
  }
  return tokens.length - 1;
}

// Every use of `import.meta`, `require`, `module` and `System`, and every dynamic `import`, is of a form that is read, or it is returned
// as the cause. Read forms: `import('x')`, `require('x')`, `require.resolve('x')`, `new URL('x', import.meta.url)`, `import.meta.env`,
// `module.exports`, `module.id`, `typeof` of one of these names, one of them before `&&`, and a property, a key or a local declaration of
// one of these names, which loads nothing. A configuration script of the project may also ask where it is (`config`).
function unreadLoads(tokens, config = false) {
  const v = (i) => (tokens[i] === undefined || tokens[i].t === 'str' ? '' : tokens[i].v);
  const str = (i) => tokens[i] !== undefined && tokens[i].t === 'str';
  const dot = (i) => v(i) === '.' || v(i) === '?.';
  const literalCall = (open) => v(open) === '(' && str(open + 1) && (v(open + 2) === ')' || v(open + 2) === ',');
  // A name the file declares itself is not the global one. `declare` describes the global, alone or as a block.
  const ambient = ambientTokens(tokens);
  const local = new Set();
  const parameters = [];
  tokens.forEach((tk, i) => {
    if (tk.t !== 'id' || !['require', 'module', 'System'].includes(tk.v)) return;
    if (DECLARES.has(v(i - 1)) && v(i - 1) !== 'declare' && v(i - 2) !== 'declare' && !ambient.has(i)) local.add(tk.v);
    // The one parameter of an arrow function is local in that function alone.
    const arrow = v(i + 1) === '=>' ? i + 1 : v(i - 1) === '(' && v(i + 1) === ')' && v(i + 2) === '=>' ? i + 2 : null;
    if (arrow !== null) parameters.push({ name: tk.v, from: i, to: arrowEnd(tokens, arrow) });
  });
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    if (tk.t !== 'id') continue;
    const ofGlobal = dot(i - 1) && GLOBALS.has(v(i - 2));
    const property = dot(i - 1) && !ofGlobal;
    if (tk.v === 'import' && !property) {
      if (dot(i + 1) && v(i + 2) === 'meta') {
        const member = dot(i + 3) && tokens[i + 4] !== undefined ? tokens[i + 4].v : null;
        const asset = member === 'url' && v(i - 1) === ',' && str(i - 2) && v(i - 3) === '(' && v(i - 4) === 'URL' && v(i - 5) === 'new' && (v(i + 5) === ')' || v(i + 5) === ',');
        if (member !== 'env' && !asset && !(config && CONFIG_META.has(member))) out.push(`import.meta${member === null ? '' : `.${member}`}`);
      } else if (v(i + 1) === '(' && !literalCall(i + 1)) out.push('import() with a computed argument');
      continue;
    }
    if (tk.v !== 'require' && tk.v !== 'module' && tk.v !== 'System') continue;
    // Through the global object the loading name is not one the scan of imports reads.
    if (ofGlobal) { out.push(`${v(i - 2)}.${tk.v}`); continue; }
    // A property of something, a key of an object or of a type, and a name of the file's own.
    if (property || (v(i + 1) === ':' && (v(i - 1) === '{' || v(i - 1) === ',' || v(i - 1) === ';' || tk.nl)) || DECLARES.has(v(i - 1)) || local.has(tk.v) || parameters.some((p) => p.name === tk.v && i >= p.from && i <= p.to)) continue;
    // `typeof X` and `X &&` load nothing and hand nothing on: `X && y` is `X` only when it is falsy. `typeof X(…)` and `typeof X.y`
    // are of what the call or the member gives, so they are judged as those.
    if ((v(i - 1) === 'typeof' && !['.', '?.', '(', '[', '<'].includes(v(i + 1))) || v(i + 1) === '&&') continue;
    if (tk.v === 'require' && (literalCall(i + 1) || (v(i + 1) === '.' && v(i + 2) === 'resolve' && literalCall(i + 3)))) continue;
    if (tk.v === 'module' && v(i + 1) === '.' && (v(i + 2) === 'exports' || v(i + 2) === 'id')) continue;
    out.push(`${tk.v} used in a way that is not read`);
  }
  return out;
}

// The same for a text the tokens cannot be read from: what is left of those names once the read forms are taken out.
function unreadLoadsInText(code, config = false) {
  const rest = (config ? code.replace(/\bimport\s*\.\s*meta\s*\.\s*(?:url|dirname|filename)\b/g, ' ') : code)
    .replace(/\bnew\s+URL\s*\(\s*(['"`])[^'"`$\n]*\1\s*,\s*import\s*\.\s*meta\s*\.\s*url\s*(?=[,)])/g, ' ')
    .replace(/\bimport\s*\.\s*meta\s*\.\s*env\b/g, ' ')
    .replace(/\brequire\s*(?:\.\s*resolve\s*)?\(\s*(['"])[^'"\n]*\1\s*(?=[,)])/g, ' ')
    .replace(/\bmodule\s*\.\s*(?:exports|id)\b/g, ' ')
    .replace(/\btypeof\s+(?:require|module|System)\b(?!\s*(?:\?\.|[.(\[<]))/g, ' ')
    .replace(/(?<![\w$.])(?:require|module|System)\s*&&(?!=)/g, ' ');
  const found = /\bimport\s*(?:\.\s*meta\b|\/\*)|(?<![\w$.])(?:require|module|System)\b(?!\s*:)/.exec(rest);
  return found === null ? [] : [`${found[0].trim()} used in a way that is not read`];
}

// ---------------------------------------------------------------------------
// The environment of the render (UI-WEB-639)
// ---------------------------------------------------------------------------

function versionsOfTheJob() {
  const out = { node: process.versions.node, platform: process.platform, arch: process.arch, playwright: 'absent', browser: 'absent' };
  // The one the image carries (NODE_PATH) comes first: it is there before and after the install, and a Playwright of the project's own is
  // in the key through the lockfile (UI-WEB-636).
  const image = (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean).map((d) => () => path.join(d, 'playwright', 'package.json'));
  const lookups = [...image, () => require.resolve('playwright/package.json'), () => require.resolve('playwright/package.json', { paths: [uiRoot.packageLookupDir()] })];
  for (const lookup of lookups) {
    try {
      const manifest = lookup();
      out.playwright = JSON.parse(fs.readFileSync(manifest, 'utf8')).version;
      const core = path.dirname(require.resolve('playwright-core/package.json', { paths: [path.dirname(manifest)] }));
      const chromium = JSON.parse(fs.readFileSync(path.join(core, 'browsers.json'), 'utf8')).browsers.find((b) => b.name === 'chromium');
      if (chromium) out.browser = `${chromium.revision} ${chromium.browserVersion}`;
      break;
    } catch (_) { /* looked up from the next place; a job with no Playwright starts no browser either */ }
  }
  return out;
}

const TOOL_CONFIG_RE = /^(?:eslint|prettier|stylelint|playwright|vitest|jest|commitlint|lint-staged)(?:[.-][\w-]+)*\.config\./;
const BUILD_VARIABLE_RE = /^(?:TZ|LANG|LC_.*|NODE_ENV|BABEL_ENV|NODE_OPTIONS|STORYBOOK_.*|VITE_.*|BROWSERSLIST.*)$/;

// The variables a configuration script reads: {names}, or {all: true} for a computed name or the environment as a whole.
function environmentReads(code) {
  const names = [];
  const re = /\b(?:process\s*\.\s*env|import\s*\.\s*meta\s*\.\s*env)\b(\s*(?:\?\.|\.)\s*([A-Za-z_$][\w$]*)|\s*(?:\?\.)?\[\s*(['"`])([^'"`$]+)\3\s*\])?/g;
  let m;
  while ((m = re.exec(code)) !== null) {
    if (m[1] === undefined) return { all: true };
    names.push(m[2] !== undefined ? m[2] : m[4]);
  }
  return /\bloadEnv\s*\(/.test(code) ? { all: true } : { names };
}

// ---------------------------------------------------------------------------
// The keyer
// ---------------------------------------------------------------------------

// What the screenshot job puts into a key that another job may put differently.
const SHOTS = { format: FORMAT, outDirs: NOT_SOURCE, settings: settingsOf, moreVersions: () => ({}) };

function createKeyer({ root, env = process.env, versions = null, profile = SHOTS }) {
  const notSource = profile.outDirs;
  const appRoot = fs.realpathSync(root);
  const repo = fs.realpathSync(uiRoot.repoRootOf(root));
  const app = path.relative(repo, appRoot).split(path.sep).join('/');
  const inApp = (rel) => path.posix.normalize(app === '' ? rel : `${app}/${rel}`);
  const abs = (rel) => path.join(repo, ...rel.split('/'));
  const tree = listTree(repo, notSource);
  // UI-WEB-699: a layer config file with nothing but the source-map switch is in no key, as an absent one.
  for (const rel of sourceMaps.LAYER_CONFIGS) {
    try {
      if (tree.has(rel) && sourceMaps.holdsNoOtherKey(fs.readFileSync(path.join(repo, ...rel.split('/')), 'utf8'))) tree.delete(rel);
    } catch (_) { /* a file that cannot be read stays and is judged by what reads it */ }
  }
  const treeFiles = [...tree.keys()].sort(cmp);
  const filesUnder = (dir) => treeFiles.filter((f) => under(f, dir));

  const hashes = new Map();
  const hashOf = (rel) => {
    let h = hashes.get(rel);
    if (h !== undefined) return h;
    const entry = tree.get(rel);
    try {
      if (entry !== undefined && entry.kind === 'module') h = `module:${entry.object}`;
      else if (fs.lstatSync(abs(rel)).isSymbolicLink()) h = `link:${fs.readlinkSync(abs(rel))}`;
      else if (rel === webConfig.CONFIG_REL) h = sha(profile.settings(fs.readFileSync(abs(rel), 'utf8')));
      else if (rel === sourceMaps.RN_CONFIG) h = sha(sourceMaps.keyedSettings(fs.readFileSync(abs(rel), 'utf8')));
      else h = sha(fs.readFileSync(abs(rel)));
    } catch (_) { h = 'absent'; }
    hashes.set(rel, h);
    return h;
  };
  let treeHash = null;
  const wholeTree = () => (treeHash === null ? (treeHash = sha(canonical(treeFiles.map((f) => [f, hashOf(f)])))) : treeHash);
  const readText = (rel) => {
    try {
      if (fs.lstatSync(abs(rel)).isSymbolicLink()) return null;
      return fs.readFileSync(abs(rel), 'utf8');
    } catch (_) { return null; }
  };
  const readJson = (rel) => {
    const text = readText(rel);
    if (text === null) return undefined;
    try { return JSON.parse(text.replace(/^﻿/, '')); } catch (_) { return null; }
  };

  // ---- the project ----------------------------------------------------------------------------------------------------
  const layer = webConfig.loadConfig(appRoot);
  const lcfg = linkage.loadConfig(appRoot);
  const acfg = affected.loadConfig(appRoot);
  const entries = discover(appRoot).entries;
  const design = readJson('.claude/ui-design.json');
  const designDir = inApp(design && typeof design.designDir === 'string' ? design.designDir : 'design');
  const uiRoots = [...lcfg.components, ...entries.map((e) => e.path), ...acfg.roots].map(inApp);
  const firstLevel = new Set();
  for (const r of uiRoots) {
    const rest = app === '' ? r : r.slice(app.length + 1);
    if (rest !== '' && rest !== '.' && !rest.startsWith('..')) firstLevel.add(inApp(rest.split('/')[0]));
  }

  const byReferenceAlone = (rel) => {
    const name = path.posix.basename(rel);
    if (!REFERENCE_KIND_RE.test(name) || name.startsWith('.') || name.includes('.config.')) return false;
    const parts = rel.split('/').slice(0, -1);
    if (parts.includes('__mocks__')) return false;
    return parts.includes(STORYBOOK) || under(rel, designDir) || [...firstLevel].some((d) => under(rel, d)) || uiRoots.some((d) => d !== '.' && under(rel, d));
  };
  const leftOut = (rel) => {
    if (/\.(?:md|markdown)$/i.test(rel) || (SCRIPT_RE.test(rel) && /\.(?:spec|test)\./.test(path.posix.basename(rel)))) return true;
    if (entries.some((e) => rel.startsWith(`${inApp(e.path)}/design/`))) return true;
    if (rel === 'docs/facts.lock') return true;
    return rel.startsWith('.claude/') && !rel.startsWith('.claude/stack/') && !/^\.claude\/ui-[^/]*\.json$/.test(rel) && rel !== uiRoot.LAYOUT_FILE;
  };

  // ---- the manifests and the path mappings ------------------------------------------------------------------------------
  const scan = linkage.scanProject(repo);
  const declared = new Map();
  const overridden = [];
  for (const json of scan.manifests) {
    for (const group of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [name, spec] of Object.entries(json[group] || {})) if (!declared.has(name) || /^(?:file|link|portal):/.test(spec)) declared.set(name, String(spec));
    }
    for (const group of [json.overrides, json.resolutions, json.pnpm && json.pnpm.overrides]) {
      for (const [name, spec] of Object.entries(group || {})) if (/^(?:file|link|portal):/.test(String(spec))) overridden.push(name);
    }
  }
  for (const name of overridden) declared.set(name, 'link:');

  let sharedWhole = null;
  let firstCause = null;
  const widenShared = (cause) => { if (sharedWhole === null) sharedWhole = cause; };
  const mappings = [];
  for (const config of scan.configs.filter((c) => tree.has(c)).sort(cmp)) {
    try {
      const ts = linkage.loadTsconfig(repo, { tsconfig: config });
      for (const pattern of ts.patterns) {
        const targets = pattern.targets.filter((t) => !t.split('/').includes('node_modules'));
        if (targets.length === 0) continue;
        if (pattern.exact && declared.has(pattern.prefix)) widenShared(`${config}: "paths" swaps the package ${pattern.prefix}`);
        mappings.push(Object.assign({}, pattern, { targets }));
      }
      if (ts.baseUrl !== null) mappings.push({ prefix: '', suffix: '', exact: false, base: true, targets: [ts.baseUrl === '.' ? '*' : `${ts.baseUrl}/*`] });
    } catch (e) {
      widenShared(`${config} cannot be read: ${String(e.message).split('\n')[0]}`);
    }
  }

  const staticDirs = [];
  const includePaths = [];

  // ---- the references of one file -------------------------------------------------------------------------------------
  // Every tree file a path may stand for, for any bundler the layer covers: the file, its extensions and platform variants, its index
  // files, and what the manifest of a folder names; for a stylesheet also the partials and import-only files of Sass. So the order a bundler tries them in does
  // not matter. A manifest of a folder that cannot be read is said to `out`, which widens (UI-WEB-632, UI-WEB-638).
  // Every path a file of the tree can be named by: itself, without one or two endings, without the `_` of a partial, and its folders.
  // A path outside this set stands for no file, so nothing is tried for it: most strings of a project name none.
  let nameable = null;
  const canName = (clean) => {
    if (nameable === null) {
      nameable = new Set(['']);
      for (const f of treeFiles) {
        const folder = path.posix.dirname(f);
        let name = f;
        for (let i = 0; i < 3; i++) {
          nameable.add(name);
          const base = path.posix.basename(name);
          if (base.startsWith('_')) nameable.add(path.posix.join(folder, base.slice(1)));
          name = name.replace(/(?!^)\.[^./]*$/, '');
        }
        for (let d = folder; d !== '.' && !nameable.has(`${d}/`); d = path.posix.dirname(d)) {
          nameable.add(d);
          nameable.add(`${d}/`);
        }
      }
    }
    return nameable.has(clean) || nameable.has(clean.replace(/\.(?:js|jsx|mjs|cjs)$/, ''));
  };
  // Sass loads an import-only file (`x.import.scss`) for `@import` in place of the normal file of that name, so it can win too
  // (UI-WEB-632). A reference that writes its extension has the import-only file of that extension; one without has that of any
  // extension, and those of a folder's index.
  const importOnly = (p) => {
    const written = /\.(?:scss|sass|css)$/.exec(p);
    const name = written === null ? p : p.slice(0, written.index);
    const names = [name, path.posix.join(path.posix.dirname(name), `_${path.posix.basename(name)}`)];
    if (written !== null) return names.map((n) => `${n}.import${written[0]}`);
    names.push(`${name}/index`, `${name}/_index`);
    return names.flatMap((n) => ['.scss', '.sass', '.css'].map((x) => `${n}.import${x}`));
  };
  const candidates = (p, out = null, style = false, seen = new Set()) => {
    const clean = p === '.' ? '' : p.replace(/\/+$/, '');
    if (clean === '..' || clean.startsWith('../') || seen.has(clean)) return [];
    seen.add(clean);
    if (!canName(clean)) return [];
    const found = new Set();
    const add = (f) => { if (tree.has(f)) found.add(f); };
    const under1 = (name) => (clean === '' ? name : `${clean}/${name}`);
    add(clean);
    const stem = clean.replace(/\.(?:js|jsx|mjs|cjs)$/, '');
    if (stem !== clean) for (const x of ['.ts', '.tsx', '.mts', '.cts']) add(stem + x);
    for (const x of RESOLVE_EXTS) {
      add(clean + x);
      add(under1(`index${x}`));
      for (const v of VARIANTS) {
        add(`${clean}.${v}${x}`);
        add(under1(`index.${v}${x}`));
      }
    }
    if (style && clean !== '') {
      const partial = path.posix.join(path.posix.dirname(clean), `_${path.posix.basename(clean)}`);
      add(partial);
      for (const x of STYLE_EXTS) for (const n of [clean + x, partial + x, `${clean}/index${x}`, `${clean}/_index${x}`]) add(n);
      for (const n of importOnly(clean)) add(n);
    }
    const manifest = under1('package.json');
    if (clean !== '' && clean !== app && tree.has(manifest)) {
      const json = readJson(manifest);
      const why = (text) => { if (out !== null) out.causes.push(`${manifest}: ${text}`); };
      if (!isObject(json)) why('cannot be read');
      else {
        for (const entry of textsIn(FOLDER_ENTRIES.map((k) => json[k]).filter((v) => v !== undefined))) {
          if (entry.includes('*')) { why(`the entry ${JSON.stringify(entry)} is computed`); continue; }
          const target = path.posix.join(clean, entry);
          const looked = seen.has(target);
          const files = candidates(target, out, style, seen);
          if (files.length === 0 && !looked) why(`the entry ${JSON.stringify(entry)} is no file of the source tree`);
          for (const f of files) found.add(f);
        }
      }
    }
    return [...found];
  };

  // A string of a stylesheet, a page or a configuration that names a file or a folder of the source tree, whatever stands around it, is a
  // reference. `bases` are the folders a relative one may be meant from. With `folders` a folder stands for every file in it.
  let longest = null;
  const longestName = () => (longest === null ? (longest = treeFiles.reduce((n, f) => Math.max(n, encodeURI(f).length), 0)) : longest);
  const loose = (out, from, written, { bases, style = false, folders = false }) => {
    // Harmless to pass over: a string longer than any path of the tree with its query names no file; a quoted string holds no line
    // break or NUL that a name could; `http:`, `data:` and other schemes are no file of the tree, and `//host` is the network.
    if (written.length > longestName() + 200 || /[\n\0]/.test(written) || /^(?!file:)(?:[a-z][\w+.-]+:|\/\/)/i.test(written)) return;
    // A `file:` address, and in a configuration a pattern over files, say a file that cannot be told. In a stylesheet or a page a `*`
    // is expanded by nothing, so it names no file.
    if (/^file:/i.test(written)) { out.causes.push(`${from}: ${JSON.stringify(written)} is a file address`); return; }
    if (written.includes('*')) {
      if (folders && written.includes('/')) out.causes.push(`${from}: ${JSON.stringify(written)} is a pattern over files`);
      return;
    }
    const places = [];
    for (const spec of spellings(written)) {
      // Harmless: a path that goes through node_modules is a third-party file, in the key through the lockfile (UI-WEB-636).
      if (path.posix.normalize(spec).split('/').includes('node_modules')) continue;
      if (spec.startsWith('/')) places.push(...staticDirs.filter((d) => d.to === '' || spec.startsWith(`/${d.to}/`)).map((d) => path.posix.join(d.from, spec.slice(d.to.length + 1))), inApp(spec.slice(1)));
      else places.push(...[...new Set([...bases, ...staticDirs.filter((d) => d.to === '').map((d) => d.from)])].map((b) => path.posix.join(b, spec)));
    }
    for (const p of new Set(places)) {
      out.targets.push(...candidates(p, out, style));
      // Not the folder the reference stands in or one above it: `.` says nothing.
      if (folders && p !== '.' && p !== app && !under(path.posix.dirname(from), p)) out.targets.push(...filesUnder(p.replace(/\/+$/, '')));
    }
  };

  const lost = (out, from, spec, why = 'cannot be resolved') => out.causes.push(`${from}: ${JSON.stringify(spec)} ${why}`);
  // A path that names no file of the tree: an ignored file and one outside the repository cannot be told, a missing one neither.
  // UI-WEB-633: in what a page loads, a path inside the source tree that no file is at and git does not ignore is in the key as missing.
  // Asked once for a path: many samples link the same missing file.
  const ignoredAnswers = new Map();
  const ignores = (p) => {
    if (!ignoredAnswers.has(p)) ignoredAnswers.set(p, cp.spawnSync('git', ['-C', repo, 'check-ignore', '-q', '--no-index', '--', `./${p}`]).status !== 1);
    return ignoredAnswers.get(p);
  };
  const missing = (out, from, spec, p) => {
    if (BASELINE_RE.test(p)) return;
    const inside = p !== '..' && !p.startsWith('../') && !path.posix.isAbsolute(p);
    const there = inside && fs.existsSync(abs(p));
    if (out.page && inside && !there && !notSource.some((d) => p.startsWith(d)) && !ignores(p)) out.absent.push(p);
    else lost(out, from, spec, there ? 'names a file that is not in the source tree' : 'cannot be resolved');
  };
  const inStatic = (spec) => staticDirs.some((d) => {
    const rest = d.to === '' ? spec.slice(1) : spec.startsWith(`/${d.to}/`) ? spec.slice(d.to.length + 2) : null;
    return rest !== null && tree.has(path.posix.join(d.from, rest));
  });
  const packageName = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);

  const packageFiles = (out, from, spec, name) => {
    const pkg = scan.packages.get(name);
    if (pkg.dir === '') return lost(out, from, spec, 'names the package of the repository root');
    const entriesOfPackage = [...['source', 'module', 'main', 'types', 'typings'].map((k) => pkg.json[k]), ...textsIn(pkg.json.exports || [])]
      // Harmless to leave a pattern entry out: every file of the package is in the key below, what a pattern can name included.
      .filter((v) => typeof v === 'string' && !v.includes('*'));
    const built = entriesOfPackage.find((v) => candidates(path.posix.join(pkg.dir, v)).length === 0);
    if (built !== undefined) return lost(out, from, spec, `names a package whose entry ${JSON.stringify(built)} is no file of the source tree`);
    for (const f of filesUnder(pkg.dir)) out.targets.push(f);
    return undefined;
  };

  // One specifier of an import of a script.
  // `mapped` holds the names the maps have already put in the place of another on this way, so a cycle of maps ends.
  const moduleRef = (out, from, written, mapped = new Set()) => {
    // Harmless: the network is never kept (UI-WEB-644), `data:` is in the text that names it, `node:` is the runtime.
    if (/^(?:https?:|data:|node:)/.test(written) || written.startsWith('//')) return undefined;
    if (written.includes('!') || written.startsWith('virtual:') || written.startsWith('#') || written.includes('\0')) return lost(out, from, written, 'is loaded by a loader or a virtual module');
    const q = written.indexOf('?');
    if (q !== -1 && !QUERIES.has(written.slice(q + 1))) return lost(out, from, written, 'is loaded by an unknown loader');
    let spec = q === -1 ? written : written.slice(0, q);
    if (spec === '.' || spec === '..') spec = `${spec}/index`;
    // Harmless: a third-party file, in the key through the lockfile (UI-WEB-636).
    if (path.posix.normalize(spec).split('/').includes('node_modules')) return undefined;
    if (spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/')) {
      // Harmless: a file of a static directory is in every key.
      if (spec.startsWith('/') && spellings(spec).some(inStatic)) return undefined;
      const places = spellings(written.startsWith('/') || written.startsWith('.') ? written : spec).map((x) => (x.startsWith('/') ? inApp(x.slice(1)) : path.posix.join(path.posix.dirname(from), x === '.' || x === '..' ? `${x}/index` : x)));
      const found = [...new Set(places.flatMap((p) => candidates(p, out)))];
      if (found.length === 0) return missing(out, from, written, places[places.length - 1].split('?')[0]);
      out.targets.push(...found);
      return undefined;
    }
    // What a map of a manifest that applies to the importer puts in the place of this package.
    for (const m of manifestsOf(from)) {
      out.targets.push(...(m.packages.get(packageName(spec)) || []), ...(m.packages.get(spec) || []));
      for (const other of [...(m.named.get(packageName(spec)) || []), ...(m.named.get(spec) || [])]) {
        if (mapped.has(other)) continue;
        mapped.add(other);
        moduleRef(out, from, other, mapped);
      }
    }
    let claimed = false;
    let found = false;
    for (const m of mappings) {
      const hit = m.exact ? spec === m.prefix : spec.length >= m.prefix.length + m.suffix.length && spec.startsWith(m.prefix) && spec.endsWith(m.suffix);
      if (!hit) continue;
      const matched = m.exact ? '' : spec.slice(m.prefix.length, spec.length - m.suffix.length);
      for (const t of m.targets) {
        const files = candidates(path.posix.normalize(t.replace('*', matched)), out);
        if (files.length > 0) { out.targets.push(...files); found = true; }
      }
      if (!m.base && m.prefix !== '') claimed = true;
    }
    if (found) return undefined;
    if (claimed) return lost(out, from, written);
    const name = packageName(spec);
    if (scan.packages.has(name)) return packageFiles(out, from, written, name);
    if (declared.has(name)) return /^(?:file|link|portal|workspace):/.test(declared.get(name)) ? lost(out, from, written, 'is a package of the repository that cannot be found') : undefined;
    // Harmless: a module of the runtime that no path mapping of the project claims and no package of the repository has the name of,
    // asked last because a bundler loads such a package in its place (UI-WEB-636).
    if (builtinModules.includes(name)) return undefined;
    return lost(out, from, written);
  };

  // One reference of a stylesheet: `importing` for @import, @use, @forward and composes, else a url().
  const styleRef = (out, from, written, importing) => {
    // Harmless: `url("")` loads nothing, a `#fragment` is of the same document, `sass:` is the compiler, the network is never kept.
    if (written === '' || /^(?:https?:|data:|sass:|#(?!\{))/.test(written) || written.startsWith('//')) return undefined;
    if (/#\{|@\{|\$|var\(|\*/.test(written)) return lost(out, from, written, 'is computed');
    if (/^tailwindcss(?:\/|$)/.test(written)) return lost(out, from, written, 'scans the source tree');
    const spec = written.split('?')[0].split('#')[0];
    // Harmless: a third-party file, in the key through the lockfile.
    if (path.posix.normalize(spec).split('/').includes('node_modules')) return undefined;
    if (spec.startsWith('~')) return declared.has(packageName(spec.replace(/^~\/?/, ''))) && !scan.packages.has(packageName(spec.slice(1))) ? undefined : lost(out, from, written);
    const all = spellings(written);
    if (spec.startsWith('/')) {
      // Harmless: a file of a static directory is in every key.
      if (all.some(inStatic)) return undefined;
      const found = all.map((x) => inApp(x.slice(1))).filter((p) => tree.has(p));
      if (found.length === 0) return missing(out, from, written, inApp(spec.slice(1)));
      out.targets.push(...found);
      if (importing) out.targets.push(...found.flatMap(importOnly).filter((p) => tree.has(p)));
      return undefined;
    }
    const bases = [path.posix.dirname(from), ...(importing ? [...includePaths, app === '' ? '.' : app] : [])];
    for (const b of bases) {
      const found = all.flatMap((x) => (importing ? candidates(path.posix.join(b, x), out, true) : tree.has(path.posix.join(b, x)) ? [path.posix.join(b, x)] : []));
      if (found.length > 0) {
        out.targets.push(...new Set(found));
        return undefined;
      }
    }
    const name = packageName(spec);
    if (!spec.startsWith('.') && declared.has(name)) {
      return scan.packages.has(name) ? packageFiles(out, from, written, name) : undefined;
    }
    return missing(out, from, written, path.posix.join(path.posix.dirname(from), all[all.length - 1].split('?')[0]));
  };

  // The arguments of the call whose `(` is at `open`: {parts: the arguments split at the commas of that call, text}.
  const argumentsAt = (code, open) => {
    let depth = 0;
    let quote = null;
    let from = open + 1;
    const parts = [];
    for (let i = open; i < code.length; i++) {
      const c = code[i];
      if (quote !== null) {
        if (c === '\\') i++;
        else if (c === quote || c === '\n') quote = null;
      } else if (c === '"' || c === '\'') quote = c;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) {
        parts.push(code.slice(from, i));
        return { parts: parts.map((x) => x.trim()), text: code.slice(open + 1, i).trim() };
      } else if (c === ',' && depth === 1) {
        parts.push(code.slice(from, i));
        from = i + 1;
      }
    }
    return { parts: [code.slice(open + 1).trim()], text: code.slice(open + 1).trim() };
  };

  // The functions and mixins the stylesheets of the tree define.
  let defined = null;
  const definedInTree = (name) => {
    if (defined === null) {
      defined = new Set();
      for (const f of treeFiles.filter((x) => STYLE_RE.test(x))) {
        const re = /@(?:function|mixin)\s+([\w-]+)|(?:^|[{};])\s*[.#]([\w-]+)\s*\([^)]*\)\s*(?:when[^{]*)?\{/gm;
        const text = readText(f) || '';
        let m;
        while ((m = re.exec(text)) !== null) defined.add((m[1] || m[2]).replace(/_/g, '-'));
      }
    }
    return defined.has(name.replace(/_/g, '-'));
  };

  // UI-WEB-674: where a function or mixin the tree does not define comes from. What a URL of @use, @forward or @import names:
  // 'builtin', 'package' (a third-party package), {files} of the tree, or 'unknown'.
  const moduleOf = (from, url) => {
    if (url.startsWith('sass:')) return 'builtin';
    for (const base of [path.posix.dirname(from), ...includePaths, app === '' ? '.' : app]) {
      const files = candidates(path.posix.join(base, url), null, true);
      if (files.length > 0) return { files };
    }
    const spec = url.replace(/^(?:pkg:|~\/?)/, '');
    const name = packageName(spec);
    return spec.split('/').includes('node_modules') || (declared.has(name) && !scan.packages.has(name)) ? 'package' : 'unknown';
  };
  // The URLs of the @use, @forward and @import statements of a stylesheet: {rule, url, as}.
  const modulesIn = (text) => {
    const found = [];
    const re = /@(use|forward|import)\s*(?:\([^)]*\)\s*)?((?:(?:"[^"\n]*"|'[^'\n]*')\s*,?\s*)+)(?:as\s+([\w-]+|\*))?/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      for (const quoted of m[2].match(/"[^"\n]*"|'[^'\n]*'/g)) found.push({ rule: m[1], url: quoted.slice(1, -1), as: m[3] });
    }
    return found;
  };
  // Whether a stylesheet of the tree hands on what a package defines.
  const handsOnPackage = (files, seen = new Set()) => files.some((file) => {
    if (seen.has(file) || !STYLE_RE.test(file)) return false;
    seen.add(file);
    return modulesIn(readText(file) || '').filter((u) => u.rule !== 'use' || u.as === '*').some((u) => {
      const module = moduleOf(file, u.url);
      return module === 'package' || (module.files !== undefined && handsOnPackage(module.files, seen));
    });
  });
  // Whether a package's members can be called by their bare name somewhere: Sass and Less keep one namespace for what is imported, so
  // an import in any stylesheet of the project counts.
  let barePackage = null;
  const barePackageMembers = () => {
    if (barePackage === null) {
      barePackage = treeFiles.filter((f) => /\.(?:scss|sass|less)$/i.test(f))
        .some((f) => modulesIn(readText(f) || '').some((u) => (u.rule !== 'use' || u.as === '*') && !u.url.endsWith('.css') && moduleOf(f, u.url) === 'package'));
    }
    return barePackage;
  };
  // Whether the call of a name the tree does not define is one of a package: `ns.name` by what the @use of `ns` names, a bare name by
  // whether any package brings its members into the one namespace.
  const fromPackage = (from, code, called) => {
    const dot = called.indexOf('.');
    if (dot === -1) return barePackageMembers();
    const namespace = called.slice(0, dot);
    return modulesIn(code).filter((u) => u.rule === 'use')
      .filter((u) => (u.as || path.posix.basename(u.url.replace(/^sass:/, '')).replace(/\.\w+$/, '').replace(/^_/, '')) === namespace)
      .some((u) => {
        const module = moduleOf(from, u.url);
        return module === 'package' || (module.files !== undefined && handsOnPackage(module.files));
      });
  };

  const styleRefs = (out, from, text) => {
    // Comments go, strings stay: `//` starts a comment only outside a string and a url(), which the first alternatives take whole.
    const code = text.replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|url\(\s*[^'")\s][^)]*\))|\/\*[\s\S]*?\*\/|((?:^|\s)\/\/[^\n]*)/g, (all, keep, line) => (keep !== undefined ? keep : line !== undefined && extOf(from) === '.css' ? line : ' '));
    if (/@(?:tailwind|source|plugin|config)\b/.test(code)) lost(out, from, code.match(/@(?:tailwind|source|plugin|config)\b/)[0], 'makes the build read other files');
    let m;
    // A function that takes a path: a literal is that path, anything else is computed.
    const sinks = new RegExp(`(?<![\\w-])(${SINKS})\\(`, 'gi');
    while ((m = sinks.exec(code)) !== null) {
      const name = m[1].toLowerCase();
      const call = argumentsAt(code, m.index + m[0].length - 1);
      const value = name === 'data-uri' ? call.parts[call.parts.length - 1] : name === 'load-css' ? call.parts[0] : call.text;
      if (value === '' || /^["']?data:/i.test(value)) continue;
      const quoted = /^"((?:[^"\\\n]|\\.)*)"$|^'((?:[^'\\\n]|\\.)*)'$/.exec(value);
      if (quoted !== null) styleRef(out, from, quoted[1] !== undefined ? quoted[1] : quoted[2], name === 'load-css');
      else if (/[$"'+]|#\{|@\{|var\(/.test(value)) lost(out, from, `${name}(${value.slice(0, 60)})`, 'is computed');
      else styleRef(out, from, value, name === 'load-css');
    }
    // A list of images: its strings are paths, and a computed part of it is one too. A url() inside is read above.
    const lists = new RegExp(`(?<![\\w.-])(${IMAGE_LISTS})\\(`, 'gi');
    while ((m = lists.exec(code)) !== null) {
      // A mixin of the project of the same name is read where it is defined.
      if (definedInTree(m[1])) continue;
      const rest = argumentsAt(code, m.index + m[0].length - 1).text.replace(/(?<![\w-])(?:url|type)\((?:"[^"]*"|'[^']*'|[^)"'])*\)/gi, '');
      if (/\$|#\{|@\{|var\(|\+/.test(rest) || (extOf(from) === '.less' && /(?:^|[\s,(~])@[\w-]/.test(rest))) lost(out, from, `${m[1]}(${rest.slice(0, 60)})`, 'is computed');
      else for (const quoted of rest.match(/"[^"]*"|'[^']*'/g) || []) styleRef(out, from, quoted.slice(1, -1), false);
    }
    const statements = /@(?:import|use|forward|reference)\b([^;{}]*)|(?:@value\b[^;{}]*?\bfrom\s+)([^;{}]*)|:import\(([^)]*)\)|\bcomposes\s*:[^;{}]*?\bfrom\s+([^;{}]*)/g;
    while ((m = statements.exec(code)) !== null) {
      // `@use "x" with (...)`: the strings behind `with`, `show` and `hide` are values, not files. A url() is read above.
      const written = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4];
      const masked = written.replace(/"[^"]*"|'[^']*'/g, (q) => '_'.repeat(q.length));
      const cut = /\b(?:with|show|hide|as)\b/.exec(masked);
      const head = written.slice(0, cut === null ? written.length : cut.index).replace(/url\([^)]*\)/gi, '').replace(/^\s*\([^)]*\)/, '');
      const texts = head.match(/"[^"]*"|'[^']*'/g);
      if (texts === null) {
        if (m[4] !== undefined && written.trim() === 'global') continue;
        if (!/url\(/i.test(written)) lost(out, from, m[0].trim().slice(0, 60), 'names its file in a way that is not read');
        continue;
      }
      if (/\+/.test(head.replace(/"[^"]*"|'[^']*'/g, ''))) lost(out, from, m[0].trim().slice(0, 60), 'is computed');
      for (const t of texts) styleRef(out, from, t.slice(1, -1), true);
    }
    // Any other function: a computed argument may be a path it builds. One the project defines is read where it is defined, and one of a
    // package does not widen (UI-WEB-674; the accepted limit of UI-WEB-641).
    const calls = /(?<![\w$-])((?:[\w-]+\.)?-{0,2}[A-Za-z_][\w-]*)\(/g;
    const lessVariable = extOf(from) === '.less' ? /(?:^|[\s,(~])@[\w-]/ : /(?!)/;
    while ((m = calls.exec(code)) !== null) {
      const name = m[1].split('.').pop().toLowerCase();
      if (PLAIN_FUNCTIONS.has(name) || new RegExp(`^(?:${SINKS}|${IMAGE_LISTS})$`).test(name) || definedInTree(m[1].split('.').pop())) continue;
      const argument = argumentsAt(code, m.index + m[0].length - 1).text;
      if ((/\$|#\{|@\{/.test(argument) || lessVariable.test(argument)) && !fromPackage(from, code, m[1])) lost(out, from, `${m[1]}(${argument.slice(0, 60)})`, 'is a function that is not known, with a computed argument');
    }
    // Every other string, and whatever stands around it.
    const strings = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'/g;
    const bases = [path.posix.dirname(from), ...includePaths, app === '' ? '.' : app];
    while ((m = strings.exec(code)) !== null) loose(out, from, m[1] !== undefined ? m[1] : m[2], { bases, style: true });
  };

  // The `<style>` elements of a page as the expression `<style\b[^>]*>([\s\S]*?)<\/style` finds them, in one pass: the expression
  // reads the rest of the page again for every `<style` that nothing ends.
  const styleElements = (page) => {
    const found = [];
    const start = /<style\b/gi;
    const close = /<\/style/gi;
    let m;
    while ((m = start.exec(page)) !== null) {
      const end = page.indexOf('>', start.lastIndex);
      if (end === -1) break;
      close.lastIndex = end + 1;
      const stop = close.exec(page);
      if (stop === null) break;
      found.push({ from: end + 1, to: stop.index });
      start.lastIndex = close.lastIndex;
    }
    return found;
  };

  // The start tags of a text as the expression `<name (text | "..." | '...')* >` finds them, [name, what stands behind it], in one
  // pass: where each position ends is computed once, from the back.
  const startTags = (page) => {
    const stops = new Int32Array(page.length + 1).fill(-1);
    let quote = -1;
    let apostrophe = -1;
    for (let k = page.length - 1; k >= 0; k--) {
      const c = page[k];
      if (c === '>') stops[k] = k;
      else if (c === '"') {
        if (quote !== -1) stops[k] = stops[quote + 1];
        quote = k;
      } else if (c === '\'') {
        if (apostrophe !== -1) stops[k] = stops[apostrophe + 1];
        apostrophe = k;
      } else stops[k] = stops[k + 1];
    }
    const found = [];
    const name = /<([A-Za-z][\w:-]*)/g;
    let m;
    while ((m = name.exec(page)) !== null) {
      const stop = stops[name.lastIndex];
      if (stop === -1) continue;
      found.push([m[1], page.slice(name.lastIndex, stop)]);
      name.lastIndex = stop + 1;
    }
    return found;
  };

  // UI-WEB-693: the scripts of a sample page. Each is read as loading nothing, or the key widens. Returns the page without their text.
  const sampleScripts = (out, from, text, decode) => {
    const page = readPage(text);
    if (page.doubt !== null) lost(out, from, '<script>', `is in a page that is not read with certainty: ${page.doubt}`);
    const folder = path.posix.dirname(from);
    const judged = (code, scriptFolder, where) => {
      const read = judgeScript(code);
      if (read.doubt !== null) return lost(out, from, where, `runs a script that is not read as loading nothing: ${read.doubt}`);
      // UI-WEB-679: a string that names a file, seen from the page or from the script, is a reference.
      for (const value of read.strings) loose(out, from, value, { bases: [folder, scriptFolder] });
      return undefined;
    };
    for (const { attributes, text: code } of page.scripts) {
      const other = [...attributes.keys()].find((name) => !/^(?:src|type|defer|async|id|nonce|nomodule|crossorigin|data-[\w.-]*)$/.test(name));
      if (other !== undefined) lost(out, from, other, 'is an attribute of a script that is not read');
      const type = decode(attributes.get('type') || '').trim().toLowerCase();
      if (!['', 'module', 'text/javascript', 'application/javascript'].includes(type)) lost(out, from, type, 'is a type of script that is not read');
      else if (code.trim() !== '') judged(code, folder, '<script>');
      if (!attributes.has('src')) continue;
      const written = decode(attributes.get('src')).trim();
      // A character reference that is not decoded here names another file in the browser.
      if (/&(?:#|[a-z][a-z0-9]*;)/i.test(written)) lost(out, from, written, 'is a script address that is not read');
      // The file the browser takes: no query, no fragment, percent encoding read. Every other spelling found is judged too.
      let actual = null;
      try { actual = decodeURIComponent(written.split('?')[0].split('#')[0]); } catch (_) { actual = null; }
      const found = actual === null || actual === '' || /^(?:[a-z][\w+.-]*:|[/\\])/i.test(written) || !tree.has(path.posix.join(folder, actual))
        ? [] : [...new Set(spellings(written).map((x) => path.posix.join(folder, x)).filter((p) => tree.has(p)))];
      if (found.length === 0) lost(out, from, written, 'is a script that is no file of the source tree');
      for (const file of found) {
        out.targets.push(file);
        const script = tree.get(file).kind === 'file' ? readText(file) : null;
        if (script === null) lost(out, from, written, 'is a script that cannot be read');
        else judged(script, path.posix.dirname(file), written);
      }
    }
    return page.markup;
  };

  // UI-WEB-633: the texts of a page that are searched for elements: the page without what is surely a comment, and apart from it the
  // content of each element that holds text, so that nothing in one hides or swallows what follows. The page with every `<!--` to
  // `-->` blanked is searched too: what it finds, a reference inside such an element included, stays in the key.
  const viewsOf = (text) => {
    const { comments, texts } = readPage(text);
    // A `<style>` stays in place for its stylesheet; its content is never searched for elements.
    const apart = texts.filter((t) => t.tag !== 'style' && t.to > t.from);
    let clean = '';
    let kept = 0;
    for (const [from, to] of [...comments, ...apart.map((t) => [t.from, t.to])].sort((a, b) => a[0] - b[0])) {
      clean += `${text.slice(kept, from)} `;
      kept = to;
    }
    clean += text.slice(kept);
    return new Set([text.replace(/<!--[\s\S]*?(?:-->|$)/g, ' '), clean, ...apart.map((t) => text.slice(t.from, t.to))]);
  };

  // The references of a page or an SVG file, as a browser that reads it from the checkout loads them. `kind` 'head' is an HTML entry file
  // of Storybook, whose addresses are read from the built Storybook: its own folder, the application root or a static directory.
  // 'template' is markup a script names, which a build loads nothing through: only the strings that name a file count.
  const markupRefs = (out, from, text, kind = 'page') => {
    const decode = (v) => v.replace(/&(amp|quot|apos|lt|gt);|&#(\d+);|&#[xX]([0-9a-fA-F]+);/g, (all, n, dec, hex) => {
      if (n !== undefined) return { amp: '&', quot: '"', apos: '\'', lt: '<', gt: '>' }[n];
      const code = parseInt(dec === undefined ? hex : dec, dec === undefined ? 16 : 10);
      return code <= 0x10ffff ? String.fromCodePoint(code) : all;
    });
    const folder = path.posix.dirname(from);
    const bases = kind === 'page' ? [folder] : [folder, app === '' ? '.' : app];
    const load = (value) => {
      // Harmless in a template: the build loads nothing through its addresses, and what they name is in the key by the strings below.
      if (kind === 'template') return undefined;
      const written = decode(value).trim();
      // Harmless: nothing is loaded from the file system by an empty address, a fragment, the network, `data:`, `mailto:` or `about:`.
      if (written === '' || written.startsWith('#') || /^(?:https?:|data:|mailto:|about:)/i.test(written) || written.startsWith('//')) return undefined;
      if (/&#?\w+;|\{\{|^[a-z][\w+.-]*:/i.test(written)) return lost(out, from, written, 'is a reference that is not read');
      let spec = written.split('?')[0].split('#')[0];
      try { spec = decodeURIComponent(spec); } catch (_) { return lost(out, from, written); }
      if (kind === 'head') {
        const before = out.targets.length;
        loose(out, from, written, { bases });
        if (out.targets.length === before && !inStatic(spec.startsWith('/') ? spec : `/${spec}`)) lost(out, from, written);
        return undefined;
      }
      if (spec.startsWith('/')) return lost(out, from, written, 'is read from the root of the file system');
      const found = spellings(written).map((x) => path.posix.join(folder, x)).filter((p) => tree.has(p));
      if (found.length === 0) return missing(out, from, written, path.posix.join(folder, spec));
      out.targets.push(...found);
      return undefined;
    };
    // A script of a sample page is read; in an SVG file, and in every page that is no sample render, it widens.
    const read = kind === 'page' && out.page === true && MARKUP_RE.test(from);
    const views = viewsOf(read ? sampleScripts(out, from, text, decode) : text);
    // What one attribute loads or runs. `linksStyle`: its element is a link of a stylesheet.
    const attribute = (tag, name, value, linksStyle) => {
      // Whatever the attribute: a value that names a file of the tree is a reference.
      loose(out, from, decode(value).trim(), { bases });
      // A list of paths in one attribute.
      const listed = decode(value).split(/[\s,]+/);
      if (listed.length > 1) for (const one of listed) if (/[./]/.test(one)) loose(out, from, one, { bases });
      for (const quoted of decode(value).match(/"[^"]*"|'[^']*'/g) || []) loose(out, from, quoted.slice(1, -1), { bases });
      if (kind === 'template') {
        // A stylesheet a component template links is compiled with the component.
        if (name === 'href' && tag === 'link' && linksStyle) styleRef(out, from, decode(value).trim(), true);
        else if (name === 'style') styleRefs(out, from, decode(value));
        return;
      }
      if (name.startsWith('on') || name === 'srcdoc') lost(out, from, name, 'runs a script or holds a page of its own');
      else if (name === 'style') styleRefs(out, from, decode(value));
      else if (name === 'srcset' || name === 'imagesrcset') for (const part of value.split(/,\s+|,(?=\S*\s)/)) load(part.trim().split(/\s+/)[0].replace(/,$/, ''));
      else if (['src', 'xlink:href', 'poster', 'background'].includes(name) || (name === 'href' && !['a', 'area', 'base'].includes(tag)) || (name === 'data' && tag === 'object')) load(value);
      else if (name === 'href' && tag === 'base') lost(out, from, '<base href>', 'moves every reference');
      else if (name === 'xml:base') lost(out, from, name, 'moves every reference');
      else if (name === 'http-equiv' && /refresh/i.test(value)) lost(out, from, '<meta refresh>', 'loads another page');
      else if (/url\(/i.test(value)) styleRefs(out, from, decode(value));
    };
    const searched = (page) => {
      const styles = styleElements(page);
      for (const style of styles) styleRefs(out, from, page.slice(style.from, style.to));
      if (/<\?xml-stylesheet/i.test(page) && kind !== 'template') lost(out, from, '<?xml-stylesheet', 'is not read');
      // The elements are searched without the content of the style elements.
      let unstyled = '';
      let kept = 0;
      for (const style of styles) {
        unstyled += page.slice(kept, style.from);
        kept = style.to;
      }
      unstyled += page.slice(kept);
      for (const [name, rest] of startTags(unstyled)) {
        const tag = name.toLowerCase();
        // `svg:script` in an SVG file runs too.
        if (tag.slice(tag.lastIndexOf(':') + 1) === 'script' && kind !== 'template' && !read) lost(out, from, '<script>', 'runs a script');
        const linksStyle = /rel\s*=\s*["']?stylesheet/i.test(rest);
        const attributes = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
        let a;
        while ((a = attributes.exec(rest)) !== null) attribute(tag, a[1].toLowerCase(), a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '', linksStyle);
      }
    };
    for (const view of views) searched(view);
    // UI-WEB-633, UI-WEB-693: a sample page is also read tag by tag as a browser splits it, which finds what the expressions miss
    // behind a quote inside a value. Both readings are in the key.
    if (read) {
      const { tags, texts } = readPage(text);
      for (const style of texts) if (style.tag === 'style') styleRefs(out, from, text.slice(style.from, style.to));
      for (const { tag, attributes } of tags) {
        const linksStyle = /^stylesheet/i.test(attributes.get('rel') || '');
        for (const [name, value] of attributes) attribute(tag, name, value, linksStyle);
      }
    }
  };

  const CSS_TAGS = new Set(['css', 'scss', 'less', 'keyframes', 'createGlobalStyle', 'injectGlobal']);

  // UI-WEB-632: a stylesheet or a template written inside a script goes through the reader of a file of that kind, whatever stands in
  // it. A substitution is a computed part, which widens where it loads a path. Also: a component whose styles, template or their files
  // are not written out as literals cannot be read.
  // Returns the literals it read as a stylesheet or a template.
  const scriptTexts = (out, from, text, tokens, literals) => {
    const read = [];
    const v = (i) => (tokens[i] === undefined || tokens[i].t === 'str' ? '' : tokens[i].v);
    const open = [];
    const parent = tokens.map((tk, i) => {
      const above = open.length === 0 ? -1 : open[open.length - 1];
      if (tk.t === 'punct' && ['(', '[', '{'].includes(tk.v)) open.push(i);
      else if (tk.t === 'punct' && [')', ']', '}'].includes(tk.v)) open.pop();
      return above;
    });
    const keyBefore = (i) => (v(i - 1) === ':' && tokens[i - 2] !== undefined ? tokens[i - 2].v : null);
    const kindOf = (literal) => {
      const at = literal.at;
      const above = parent[at] === undefined ? (open.length === 0 ? -1 : open[open.length - 1]) : parent[at];
      const key = keyBefore(at) || (v(above) === '[' ? keyBefore(above) : null);
      if (key === 'styles') return 'style';
      if (key === 'template') return 'markup';
      if (text[literal.from] !== '`') return null;
      if (v(at - 1) === 'html') return 'markup';
      if (CSS_TAGS.has(v(at - 1))) return 'style';
      // styled.a`...`, styled(B)`...`, styled.a.attrs(c)<D>`...`
      for (let i = at - 1; i >= Math.max(0, at - 24); i--) {
        if (v(i) === 'styled') return 'style';
        if ([';', '=', '{', '}'].includes(v(i))) break;
      }
      return null;
    };
    for (const literal of literals) {
      let inner = text.slice(literal.from + 1, literal.to - 1);
      if (literal.substituted) {
        let flat = '';
        for (let i = 0, depth = 0; i < inner.length; i++) {
          if (depth === 0 && inner[i] === '$' && inner[i + 1] === '{') { depth = 1; i++; flat += '#{x}'; } else if (depth > 0) depth += inner[i] === '{' ? 1 : inner[i] === '}' ? -1 : 0;
          else flat += inner[i];
        }
        inner = flat;
      }
      const kind = kindOf(literal);
      if (kind !== null) read.push(literal);
      if (kind === 'style') styleRefs(out, from, inner);
      else if (kind === 'markup') markupRefs(out, from, inner, 'template');
      // Styles written where no key or tag says so, by what only a stylesheet holds.
      else if (/url\(|@(?:import|use|forward|value)\b|load-css|composes\s*:/.test(inner)) styleRefs(out, from, inner);
      // Every string that names a file next to the script, however it is spelled.
      if (!literal.substituted) {
        for (const spelled of spellings(inner)) {
          const p = path.posix.join(path.posix.dirname(from), spelled);
          if (tree.has(p)) out.targets.push(p);
        }
      }
    }
    // UI-WEB-638: what a component names as its styles, its template or their files is literals, or nobody can tell.
    // Metadata that is not an object written in place, or that has another spread into it, may name anything.
    for (let i = 0; i < tokens.length; i++) {
      if (v(i) !== '@' || v(i + 1) !== 'Component' || v(i + 2) !== '(' || v(i + 3) === ')') continue;
      const object = i + 3;
      if (v(object) !== '{' || tokens.some((_, k) => parent[k] === object && v(k) === '...')) lost(out, from, '@Component', 'has metadata that is not written in place');
    }
    const literal = (i) => tokens[i] !== undefined && tokens[i].t === 'str';
    const ends = (i) => v(i) === ',' || v(i) === '}';
    for (let i = 0; i < tokens.length; i++) {
      const name = tokens[i].v;
      if (!['templateUrl', 'styleUrl', 'styleUrls', 'template', 'styles'].includes(name) || v(parent[i]) !== '{' || v(parent[i] - 1) !== '(' || v(parent[i] - 2) !== 'Component') continue;
      // A shorthand or a method of that name is no literal either.
      let good = v(i + 1) === ':' && literal(i + 2) && ends(i + 3);
      let values = good ? [tokens[i + 2].v] : [];
      if (!good && v(i + 1) === ':' && v(i + 2) === '[' && (name === 'styleUrls' || name === 'styles')) {
        let k = i + 3;
        while (literal(k)) { values.push(tokens[k].v); k += v(k + 1) === ',' ? 2 : 1; }
        good = v(k) === ']' && ends(k + 1);
      }
      if (!good) lost(out, from, name, 'is computed');
      else if (/Url/.test(name)) {
        for (const value of values) if (!spellings(value).some((x) => tree.has(path.posix.join(path.posix.dirname(from), x)))) lost(out, from, value, 'is no file of the source tree');
      }
    }
    return read;
  };

  const scriptRefs = (out, from, text) => {
    const code = blankSureComments(from, text);
    let tokens = null;
    const literals = [];
    try { tokens = tokenize(text, [], literals); } catch (_) { tokens = null; }
    for (const load of linkage.nonLiteralLoads(code)) lost(out, from, load, 'cannot be followed');
    // UI-WEB-638: a use of a loading name that is not fully read. A config of the project may ask for its own place; what it does
    // with it, its closed form judges.
    const config = configScripts.has(from);
    for (const load of tokens === null ? unreadLoadsInText(code, config) : unreadLoads(tokens, config)) lost(out, from, load, 'cannot be followed');
    // new URL(x, import.meta.url): x is a file of the build.
    const assets = /\bnew\s+URL\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?((?:'[^'\n]*'|"[^"\n]*"|`[^`$]*`)?)([^;]{0,200}?)import\s*\.\s*meta\s*\.\s*url/g;
    let m;
    while ((m = assets.exec(code)) !== null) {
      if (m[1] === '' || !/^\s*,\s*(?:\/\*[\s\S]*?\*\/\s*)?$/.test(m[2])) lost(out, from, 'new URL(..., import.meta.url)', 'has no literal path');
      else {
        const spec = m[1].slice(1, -1);
        moduleRef(out, from, /^(?:\.|\/|[a-z][\w+.-]+:)/i.test(spec) ? spec : `./${spec}`);
      }
    }
    // What a stylesheet or a template inside the script imports is its own, read above: blanked here, so it is no import of the script.
    const texts = tokens === null ? [] : scriptTexts(out, from, text, tokens, literals);
    let script = code;
    for (const literal of texts) script = script.slice(0, literal.from + 1) + ' '.repeat(literal.to - literal.from - 2) + script.slice(literal.to - 1);
    for (const spec of linkage.specifiersOf(script)) moduleRef(out, from, spec);
    const resolved = /\brequire\s*\.\s*resolve\s*\(\s*(?:\/\*[\s\S]*?\*\/\s*)?(['"])([^'"\n]+)\1/g;
    while ((m = resolved.exec(code)) !== null) moduleRef(out, from, m[2]);
    if (tokens !== null) return;
    // A text the tokens cannot be read from (quotes in JSX text): every quoted text is taken as a literal of no known place, and a
    // component cannot be read at all.
    if (/@Component\b/.test(code)) lost(out, from, '@Component', 'is in a file that cannot be read');
    const strings = /'([^'\\\n]*)'|"([^"\\\n]*)"|`([^`\\]*)`/g;
    while ((m = strings.exec(code)) !== null) {
      const value = m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3];
      if (/url\(|@(?:import|use|forward|value)\b|load-css|composes\s*:|<style/.test(value)) (/<\w/.test(value) ? markupRefs : styleRefs)(out, from, value.replace(/\$\{[^}]*\}/g, '#{x}'), 'template');
      for (const spelled of spellings(value)) {
        const p = path.posix.join(path.posix.dirname(from), spelled);
        if (tree.has(p)) out.targets.push(p);
      }
    }
  };

  // UI-WEB-632: the maps of the manifests that apply to a file, its own folder's, each parent's and the root's: `browser`, `alias`,
  // `imports` and `exports`. A file named on either side is loaded where the other is; a map that cannot be told widens.
  const manifestMaps = new Map();
  const mapsOf = (manifest) => {
    let read = manifestMaps.get(manifest);
    if (read !== undefined) return read;
    // `swaps` (by file) and `named` (by specifier) hold the targets that are names of packages: resolved as an import of that name.
    read = { edges: new Map(), packages: new Map(), swaps: new Map(), named: new Map(), cause: null };
    manifestMaps.set(manifest, read);
    const folder = path.posix.dirname(manifest) === '.' ? '' : path.posix.dirname(manifest);
    const json = readJson(manifest);
    if (!isObject(json)) { read.cause = `${manifest} cannot be read`; return read; }
    const why = (text) => { if (read.cause === null) read.cause = `${manifest}: ${text}`; };
    const filesAt = (written) => [...new Set(spellings(written).flatMap((x) => candidates(path.posix.join(folder, x))))];
    const add = (map, a, b) => { if (!map.has(a)) map.set(a, new Set()); map.get(a).add(b); };
    // `exports` and `imports` of the manifest of the application and of the repository act on an import of the package by its own name
    // and on a `#` import, and each widens where it is met.
    const own = manifest === 'package.json' || manifest === inApp('package.json');
    for (const field of own ? ['browser', 'alias'] : ['browser', 'alias', 'imports', 'exports']) {
      // Harmless: `browser` or `exports` as one string is an entry of the folder, which `candidates` takes.
      if (!isObject(json[field])) continue;
      const subpaths = field === 'imports' || field === 'exports';
      for (const [key, value] of Object.entries(json[field])) {
        for (const leaf of textsIn(value)) {
          if (key.includes('*') || leaf.includes('*')) {
            // Harmless in a package of the repository below the application: such a map serves imports of the package by its name, and
            // those take every file of its folder.
            const whole = subpaths && typeof json.name === 'string' && !leaf.includes('..');
            if (!whole) why(`"${field}" holds a pattern`);
            continue;
          }
          const relative = leaf.startsWith('.') || leaf.startsWith('/');
          const values = relative || filesAt(leaf).length > 0 ? filesAt(leaf.replace(/^\//, './')) : [];
          if (relative && values.length === 0) why(`"${field}" names ${JSON.stringify(leaf)}, which is no file of the source tree`);
          // A bare target of `browser` or `alias` is a name a bundler resolves, also where a file of the folder has that name too.
          const name = !subpaths && !relative && (values.length === 0 || scan.packages.has(packageName(leaf))) ? leaf : null;
          // A key that is a path, a bare name of a package, or a subpath or a condition of `imports` and `exports`.
          const keys = key.startsWith('.') || key.startsWith('/') ? filesAt(key.replace(/^\//, './')) : [];
          if (!key.startsWith('.') && !key.startsWith('#') && !key.startsWith('/')) {
            if (name !== null) add(read.named, key, name);
            const files = filesAt(key);
            if (files.length > 0 && !subpaths) keys.push(...files);
            else if (values.length > 0) read.packages.set(key, [...(read.packages.get(key) || []), ...values]);
          }
          for (const a of keys) {
            for (const b of values) { add(read.edges, a, b); add(read.edges, b, a); }
            if (name !== null) add(read.swaps, a, name);
          }
        }
      }
    }
    return read;
  };
  const manifestsOf = (file) => {
    const out = [];
    for (let folder = path.posix.dirname(file); ; folder = path.posix.dirname(folder)) {
      const manifest = folder === '.' ? 'package.json' : `${folder}/package.json`;
      if (tree.has(manifest)) out.push(mapsOf(manifest));
      if (folder === '.') return out;
    }
  };

  // {targets, causes} of one file, once. `asPage` is a file a browser reads itself (a sample and what it frames); a markup file a script
  // names is a component template, which a build loads nothing through.
  const memo = new Map();
  const refs = (file, asPage) => {
    const id = `${asPage ? 'p' : 'm'}${file}`;
    let out = memo.get(id);
    if (out !== undefined) return out;
    out = { targets: [], causes: [], absent: [], page: asPage };
    memo.set(id, out);
    const entry = tree.get(file);
    if (entry === undefined) out.causes.push(`${file} is not in the source tree`);
    else if (entry.kind === 'link') out.causes.push(`${file} is a symbolic link`);
    else if (entry.kind === 'module') out.causes.push(`${file} is a submodule`);
    else if (LEAF_RE.test(file)) return out;
    else {
      const text = readText(file);
      if (text === null) out.causes.push(`${file} cannot be read`);
      // A page runs a script by a script element alone, and that one is judged where the element is read (UI-WEB-693).
      else if (SCRIPT_RE.test(file)) { if (!asPage) scriptRefs(out, file, text); }
      else if (STYLE_RE.test(file)) styleRefs(out, file, text);
      else if (MARKUP_RE.test(file)) markupRefs(out, file, text, asPage ? 'page' : file.split('/').includes(STORYBOOK) && HTML_ENTRIES.includes(path.posix.basename(file)) ? 'head' : 'template');
      else if (SVG_RE.test(file)) markupRefs(out, file, text);
      else out.causes.push(`${file} is of a kind whose references are not read`);
    }
    return out;
  };

  // UI-WEB-637: a replacement file of Angular is loaded where the file it replaces is.
  const replacements = new Map();

  // The closure of the start files: {files, absent, cause}.
  const closure = (starts, asPage, first = null) => {
    const files = new Set();
    const absent = new Set();
    let cause = first;
    const queue = [];
    const visit = (f, page) => {
      if (files.has(f)) return;
      files.add(f);
      queue.push([f, page]);
    };
    for (const f of starts) visit(f, asPage);
    for (let i = 0; i < queue.length; i++) {
      const [file, page] = queue[i];
      const r = refs(file, page);
      if (cause === null && r.causes.length > 0) cause = r.causes[0];
      for (const p of r.absent) absent.add(p);
      // Whatever a page loads, the browser reads; a markup file a script names is a template.
      for (const t of r.targets) visit(t, page);
      for (const t of replacements.get(file) || []) visit(t, page);
      // A page a browser reads from the checkout goes through no bundler.
      if (page) continue;
      for (const manifest of manifestsOf(file)) {
        if (cause === null && manifest.cause !== null) cause = manifest.cause;
        for (const t of manifest.edges.get(file) || []) visit(t, page);
        for (const name of manifest.swaps.get(file) || []) {
          const swapped = { targets: [], causes: [], absent: [], page };
          moduleRef(swapped, file, name);
          if (cause === null && swapped.causes.length > 0) cause = swapped.causes[0];
          for (const t of swapped.targets) visit(t, page);
        }
      }
    }
    return { files, absent, cause };
  };

  // ---- the configuration (UI-WEB-634, UI-WEB-637) -----------------------------------------------------------------------
  const roots = new Set();
  // Files in every key that are not walked from here.
  const served = new Set();
  const configScripts = new Set();
  const storyGlobs = [];
  const addFile = (rel) => { if (tree.has(rel)) roots.add(rel); };
  // UI-WEB-634: the files of these directories are in every key. A script there is walked by whoever imports it: a story helper of
  // `.storybook/` reaches the application, and a build loads it only through a story or an entry file.
  const addDir = (dir) => { for (const f of filesUnder(dir)) (SCRIPT_RE.test(f) ? served : roots).add(f); };
  // UI-WEB-634: a static directory that cannot be told puts the whole tree into every key.
  const addStatic = (from, to, why) => {
    if (from.split('/').includes('node_modules')) return;
    const files = from === '..' || from.startsWith('../') ? [] : filesUnder(from);
    if (files.length === 0 && (!from || from.startsWith('..') || fs.existsSync(abs(from)))) return widenShared(`${why}: the static directory ${from} holds no file of the source tree`);
    staticDirs.push({ from, to: (to || '').replace(/^\/+|\/+$/g, '') });
    for (const f of files) served.add(f);
    return undefined;
  };
  // Every file or folder a configuration names by a literal string, seen from its folder and from the application root (UI-WEB-637).
  const named = (value, from) => {
    const out = { targets: [], causes: [] };
    for (const t of textsIn(value)) loose(out, from, t, { bases: [path.posix.dirname(from), app === '' ? '.' : app], folders: true });
    for (const f of out.targets) addFile(f);
    if (out.causes.length > 0) widenShared(out.causes[0]);
  };

  // What a framework layer is given to say what its build takes: this layer names none.
  const project = {
    inApp,
    readJson,
    has: (rel) => tree.has(rel),
    isPackage: (name) => declared.has(name),
    widen: (why) => { widenShared(why); },
    addFile,
    named,
    addStatic,
    includePath: (rel) => includePaths.push(rel),
    replace: (from, to) => replacements.set(from, [...(replacements.get(from) || []), to]),
  };

  const readVite = (framework) => {
    const found = ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs'].map((x) => inApp(`vite.config.${x}`)).filter((f) => tree.has(f));
    if (framework !== '@storybook/react-vite') return;
    addStatic(inApp('public'), '', 'the public folder of Vite');
    for (const rel of found) {
      roots.add(rel);
      configScripts.add(rel);
      const config = readConfigModule(readText(rel) || '');
      if (config === null) { widenShared(`${rel} is not a configuration that can be read`); continue; }
      const other = [...config.imports.values()].find((s) => !VITE_IMPORTS.has(s) && !/^(?:node:)?(?:path|url)$/.test(s));
      if (other !== undefined) widenShared(`${rel} imports ${JSON.stringify(other)}`);
      // The directories of the public folder are served, not named; `outDir` is what the build writes.
      named(Object.entries(config.value).filter(([key, v]) => !VITE_IGNORED.has(key) && key !== 'publicDir' && key !== 'plugins' && key !== 'base').map(([, v]) => v), rel);
      for (const [key, value] of Object.entries(config.value)) {
        if (VITE_IGNORED.has(key)) continue;
        if (key === 'plugins' && Array.isArray(value)) {
          for (const plugin of value) {
            const from = isPlain(plugin) || !plugin || plugin.call === undefined ? undefined : config.imports.get(plugin.call);
            if (!VITE_PLUGINS.has(from) || plugin.args.length > 0) widenShared(`${rel}: a plugin or a plugin option that is not known to add nothing`);
          }
        } else if (key === 'base' && typeof value === 'string') continue;
        else if ((key === 'build' || key === 'define') && isLiteral(value)) continue;
        else if (key === 'resolve' && isPlain(value) && Object.keys(value).every((k) => k === 'dedupe') && isLiteral(value)) continue;
        else if (key === 'publicDir' && typeof value === 'string') addStatic(inApp(value), '', rel);
        else if (key === 'publicDir' && value === false) continue;
        else widenShared(`${rel}: the option ${JSON.stringify(key)} is not known to add nothing`);
      }
    }
  };

  const readMain = (dir) => {
    const rel = ENTRY_EXTS.map((x) => `${dir}/main.${x}`).find((f) => tree.has(f));
    if (rel === undefined) return;
    const config = readConfigModule(readText(rel) || '');
    if (config === null) return widenShared(`${rel} is not a configuration that can be read`);
    const other = [...config.imports.values()].find((s) => !MAIN_IMPORTS.test(s));
    if (other !== undefined) widenShared(`${rel} imports ${JSON.stringify(other)}`);
    const main = config.value;
    for (const key of Object.keys(main)) if (!MAIN_KEYS.has(key)) widenShared(`${rel}: the option ${JSON.stringify(key)} is not known to add nothing`);
    for (const s of [].concat(main.stories || [OPAQUE])) {
      if (typeof s === 'string') storyGlobs.push(s);
      else storyGlobs.push(isPlain(s) && typeof s.files === 'string' ? s.files : '**');
    }
    const framework = nameOf(main.framework);
    const known = layers.get(framework);
    if (!FRAMEWORKS.has(framework) && known === undefined) widenShared(`${rel}: the framework ${JSON.stringify(framework)} is not known`);
    const options = isPlain(main.framework) ? main.framework.options : undefined;
    if (options !== undefined && !(isPlain(options) && Object.entries(options).every(([k, v]) => k === 'strictMode' && typeof v === 'boolean'))) widenShared(`${rel}: an option of the framework is not known to add nothing`);
    for (const addon of [].concat(main.addons || [])) {
      if (!ADDONS.has(nameOf(addon))) widenShared(`${rel}: the addon ${JSON.stringify(nameOf(addon))} is not known to add nothing`);
      if (isPlain(addon) && !isLiteral(addon)) widenShared(`${rel}: an option of an addon is computed`);
    }
    for (const key of ['docs', 'core', 'features', 'typescript']) {
      if (main[key] !== undefined && !(isLiteral(main[key]) && !textsIn(main[key]).some((t) => t.startsWith('.') || t.startsWith('/')))) widenShared(`${rel}: the option ${JSON.stringify(key)} is computed or names a path`);
    }
    if (isPlain(main.core) && main.core.builder !== undefined && nameOf(main.core.builder) !== '@storybook/builder-vite') widenShared(`${rel}: a builder of its own`);
    if (main.staticDirs !== undefined) {
      if (!Array.isArray(main.staticDirs)) widenShared(`${rel}: "staticDirs" is computed`);
      for (const s of [].concat(main.staticDirs)) {
        const from = typeof s === 'string' ? s : isPlain(s) ? s.from : undefined;
        if (typeof from !== 'string') widenShared(`${rel}: an entry of "staticDirs" is computed`);
        else addStatic(path.posix.join(dir, from), isPlain(s) ? s.to : '', rel);
      }
    }
    if (known !== undefined) known.read(project);
    readVite(framework);
    // `stories` are globs, `staticDirs` are read above and are served as they are.
    named(Object.entries(main).filter(([key]) => key !== 'stories' && key !== 'staticDirs').map(([, v]) => v), rel);
    return undefined;
  };

  // UI-WEB-637: a configuration of a compiler or of a style processor at either root can give a story what no import names.
  const foreignConfigs = () => {
    const at = [...new Set(['', app])];
    for (const f of treeFiles) {
      const dir = path.posix.dirname(f) === '.' ? '' : path.posix.dirname(f);
      const name = path.posix.basename(f);
      if (!at.includes(dir) && !f.split('/').includes(STORYBOOK)) continue;
      if (/^(?:babel\.config\.|\.babelrc|tailwind\.config\.|webpack\.config\.|postcss\.config\.|\.postcssrc|uno\.config\.)/.test(name)) {
        const json = /postcss/.test(name) ? readJson(f) : null;
        if (!(json && isPlain(json.plugins) && Object.keys(json.plugins).every((p) => p === 'autoprefixer'))) widenShared(`${f} configures a compiler or a style processor`);
      }
      if (name === 'package.json') {
        const json = readJson(f);
        if (json && (json.babel !== undefined || json.postcss !== undefined)) widenShared(`${f} configures a compiler or a style processor`);
      }
    }
  };

  const layers = frameworkLayers();
  const storybookDirs = new Set([inApp(STORYBOOK)]);
  for (const f of treeFiles) {
    const parts = f.split('/');
    const at = parts.lastIndexOf(STORYBOOK);
    if (at !== -1 && at !== parts.length - 1) storybookDirs.add(parts.slice(0, at + 1).join('/'));
  }
  for (const dir of [...storybookDirs].sort(cmp)) {
    for (const name of ENTRY_NAMES) for (const x of ENTRY_EXTS) addFile(`${dir}/${name}.${x}`);
    for (const h of HTML_ENTRIES) {
      addFile(`${dir}/${h}`);
      if (/<script\b/i.test(readText(`${dir}/${h}`) || '')) widenShared(`${dir}/${h} runs a script`);
    }
    for (const x of ENTRY_EXTS) if (tree.has(`${dir}/main.${x}`)) configScripts.add(`${dir}/main.${x}`);
  }
  for (const dir of [...storybookDirs].sort(cmp)) readMain(dir);
  if (!ENTRY_EXTS.some((x) => tree.has(inApp(`${STORYBOOK}/main.${x}`)))) widenShared(`there is no ${inApp(STORYBOOK)}/main file`);
  foreignConfigs();
  for (const dir of [layer.style, layer.tokens, ...acfg.tokens, ...acfg.globalBase]) addDir(inApp(dir));

  // UI-WEB-636, UI-WEB-637, UI-WEB-639: the commands of the project's own, and the variables a configuration reads.
  let unusable = null;
  // UI-WEB-636: an install of the project's own that is not the standard one may put anything into node_modules.
  let installWhole = null;
  const install = env.UI_WEB_INSTALL || '';
  const build = env.UI_WEB_STORYBOOK_BUILD || '';
  const scripts = (readJson(inApp('package.json')) || {}).scripts || {};
  const standard = (command, ...forms) => {
    const call = SCRIPT_CALL_RE.exec(command.trim());
    const own = call !== null && typeof scripts[call[1]] === 'string' && scripts[`pre${call[1]}`] === undefined && scripts[`post${call[1]}`] === undefined;
    const run = own ? scripts[call[1]].trim() : command.trim();
    return forms.some((re) => re.test(run));
  };
  if (install !== '' && !standard(install, INSTALL_RE)) {
    installWhole = 'UI_WEB_INSTALL is not the standard install';
    widenShared(installWhole);
  }
  if (build !== '' && !standard(build, BUILD_RE, ...[...layers.values()].map((l) => l.buildCommand))) widenShared('UI_WEB_STORYBOOK_BUILD is not the standard Storybook build');
  if (install !== '' && !['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock'].some((l) => tree.has(inApp(l)))) unusable = 'an install command of the project and no lockfile, so the installed versions are not known';

  const variables = new Set(Object.keys(env).filter((n) => BUILD_VARIABLE_RE.test(n)));
  for (const f of closure([...configScripts], false).files) {
    if (!SCRIPT_RE.test(f) || !tree.has(f)) continue;
    const read = environmentReads(blankSureComments(f, readText(f) || ''));
    if (read.all) unusable = `${f} reads the environment by a computed name or as a whole`;
    else for (const n of read.names) variables.add(n);
  }

  // ---- what every key holds (UI-WEB-634, UI-WEB-635, UI-WEB-639, UI-WEB-640) ---------------------------------------------
  const common = closure([...roots].sort(cmp), false, null);
  if (common.cause !== null) widenShared(common.cause);
  const shared = new Map();
  for (const f of treeFiles) if (!byReferenceAlone(f) && !leftOut(f)) shared.set(f, hashOf(f));
  // A link among the files served as they are stands for a content that is not seen (UI-WEB-638).
  for (const f of served) if (tree.get(f).kind === 'link') widenShared(`${f} is a symbolic link`);
  for (const f of [...common.files, ...served]) shared.set(f, hashOf(f));
  const envFiles = [];
  for (const dir of [...new Set(['', app])]) {
    let names = [];
    try { names = fs.readdirSync(abs(dir === '' ? '.' : dir)); } catch (_) { names = []; }
    for (const n of names) if (n.startsWith('.env')) envFiles.push(path.posix.join(dir, n));
  }
  for (const f of envFiles) shared.set(f, hashOf(f));
  const job = {
    image: env.CI_JOB_IMAGE || env.UI_WEB_IMAGE || '',
    versions: versions || { ...versionsOfTheJob(), ...profile.moreVersions(env) },
    install,
    build,
    variables: [...variables].sort(cmp).map((n) => [n, env[n] === undefined ? null : env[n]]),
    viewport: layer.viewport,
  };
  firstCause = sharedWhole;
  const base = sha(canonical({ format: profile.format, job, shared: [...shared].sort((a, b) => cmp(a[0], b[0])), whole: sharedWhole === null ? null : wholeTree() }));

  const keyOf = (what, closed, extra = null) => {
    const whole = sharedWhole !== null ? sharedWhole : closed.cause;
    if (firstCause === null) firstCause = whole;
    const files = [...closed.files].sort(cmp);
    const absent = [...closed.absent].sort(cmp);
    const key = sha(canonical({ base, what, extra, files: files.map((f) => [f, hashOf(f)]), absent, whole: whole === null ? null : wholeTree() }));
    const own = new Set([...files, ...absent, ...common.absent]);
    return { key, holds: (f) => shared.has(f) || own.has(f) || (whole !== null && tree.has(f)), whole };
  };
  // UI-WA-99: the variables any configuration file of the project reads, not only those of the Storybook build. The files under .claude are
  // the vendored tools, and a linter, a formatter and a test runner put nothing into what the application serves.
  let screenWorld = null;
  const screenEnvironment = () => {
    if (screenWorld === null) {
      const vendored = (f) => f.split('/').includes('.claude');
      const configs = treeFiles.filter((f) => SCRIPT_RE.test(f) && !vendored(f) && /(?:^|\.)config\./.test(path.posix.basename(f)) && !TOOL_CONFIG_RE.test(path.posix.basename(f)));
      const names = new Set(variables);
      let why = null;
      for (const f of closure(configs, false).files) {
        if (!SCRIPT_RE.test(f) || !tree.has(f) || vendored(f)) continue;
        const read = environmentReads(blankSureComments(f, readText(f) || ''));
        if (read.all) why = `${f} reads the environment by a computed name or as a whole`;
        else for (const n of read.names) names.add(n);
      }
      screenWorld = { names, why };
    }
    return screenWorld;
  };
  // UI-WEB-636: in every key, wherever they lie.
  const manifests = treeFiles.filter((f) => ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'yarn.lock'].includes(path.posix.basename(f)));
  // The states of one entry hold the same list, so each list is walked once.
  const heldLists = new Map();
  const heldBy = (files) => {
    let held = heldLists.get(files);
    if (held !== undefined) return held;
    // A link stands for a content that is not seen (UI-WEB-638), so no narrower list than the tree is taken with one.
    const listed = files === null ? null : [...new Set([...files, ...manifests])];
    const linked = listed === null ? undefined : listed.find((f) => tree.get(f) && tree.get(f).kind === 'link');
    const whole = installWhole !== null ? installWhole : linked !== undefined ? `${linked} is a symbolic link` : files === null ? 'the whole tree is asked for' : null;
    const list = [...new Set([...(whole === null ? listed : treeFiles), ...(files || []), ...envFiles])].sort(cmp);
    held = { files: list, whole, digest: sha(canonical(list.map((f) => [f, hashOf(f)]))) };
    heldLists.set(files, held);
    return held;
  };
  const screenKey = ({ files, what, variables: named = [] }) => {
    const world = screenEnvironment();
    const held = heldBy(files);
    const names = [...new Set([...world.names, ...named])].sort(cmp);
    const key = sha(canonical({ format: profile.format, job: { ...job, variables: names.map((n) => [n, env[n] === undefined ? null : env[n]]) }, what, files: held.digest }));
    return { key, files: held.files, whole: held.whole };
  };
  // The hash of the bytes, which the hash of a key is not for the settings, a link and a submodule.
  const contents = new Map();
  const contentOf = (rel) => {
    let h = contents.get(rel);
    if (h !== undefined) return h;
    try {
      h = fs.lstatSync(abs(rel)).isSymbolicLink() ? null : sha(fs.readFileSync(abs(rel)));
    } catch (_) { h = null; }
    contents.set(rel, h);
    return h;
  };
  const outsetOf = (o) => (o ? { top: o.top || 0, right: o.right || 0, bottom: o.bottom || 0, left: o.left || 0 } : { top: 0, right: 0, bottom: 0, left: 0 });

  return {
    unusable,
    firstWhole: () => firstCause,
    files: treeFiles,
    contentOf,
    screen: screenKey,
    screenDoubt: () => (unusable !== null ? unusable : screenEnvironment().why),
    story: (file, { storyId, width = null, outset = null }) => keyOf({ kind: 'story', storyId, width, outset: outsetOf(outset) }, closure([file], false)),
    sample: (file, { id, outset = null }) => keyOf({ kind: 'sample', file, id, outset: outsetOf(outset) }, closure([file], true)),
    snapshot: (file, { width }) => keyOf({ kind: 'snapshot', file, width }, closure([file], true)),
    page: (html, sampleFile, { id, outset = null }) => {
      // The <base> the composer adds holds the path of the checkout; the references are read from the folder of the sample it stands for.
      const page = html.replace(/<base href="[^"]*">/, '');
      const out = { targets: [], causes: [], absent: [], page: true };
      markupRefs(out, sampleFile, page);
      const closed = closure(out.targets, true, out.causes[0] || null);
      for (const p of out.absent) closed.absent.add(p);
      return keyOf({ kind: 'page', file: sampleFile, id, outset: outsetOf(outset) }, closed, sha(page));
    },
    stories: () => ({ files: treeFiles.filter((f) => STORY_RE.test(f)), closed: storyGlobs.length > 0 && storyGlobs.every((g) => STORY_GLOB_RE.test(g)) }),
  };
}

module.exports = { FORMAT, NOT_IN_KEY, createKeyer, canonical, versionsOfTheJob };

// tests/lib/ui-app-root-ci-cases.cjs — the cases of tests/ui-app-root-ci.test.sh (facts UI-ROOT-20 to UI-ROOT-23, UI-ROOT-25 to
// UI-ROOT-29, UI-ROOT-35, UI-ROOT-36): the CI fragments of the four UI layers, found by DIRECTORY (every `*.yml` under
// stack/<layer>/ci/, never a name list), are read as a project sees them, for the repository root and for the application
// root `app` (tests/lib/app-root-render.cjs), and every path of a fragment that names a file or a folder of the application
// is held to the rule: below `app/`, or `**/…`, or one of the paths that never move. A new unmarked path added to any
// fragment later turns this red; the case "a planted path" proves that once, in memory. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, finish } = require('./ui-assert.cjs');
const yaml = require('./mini-yaml.cjs');
const { renderFragment, TOKEN, MARKER } = require('./app-root-render.cjs');

const REPO = path.join(__dirname, '..', '..');
const LAYERS = ['ui', 'ui-web', 'ui-react-native', 'angular', 'react'];
const APP = 'app';

// ---- the fragments, by directory ----------------------------------------------------------------------------------------
const fragments = [];
for (const layer of LAYERS) {
  const dir = path.join(REPO, 'stack', layer, 'ci');
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.yml')).sort();
  check(`UI-ROOT-23 the layer ${layer} has at least one CI fragment`, names.length > 0, dir);
  for (const n of names) fragments.push({ layer, name: n, rel: `stack/${layer}/ci/${n}`, text: fs.readFileSync(path.join(dir, n), 'utf8').replace(/\r\n/g, '\n') });
}
check('UI-ROOT-23 the five layers hold twenty or more fragments between them (a glob that matches nothing is not a pass)', fragments.length >= 20, String(fragments.length));

// ---- every literal path of a parsed fragment, by where it stands ----------------------------------------------------------
// inputs: the default of each `*_INPUT` variable; changes: each entry of `rules:changes:paths`; files: each file of `cache:key:files`.
function pathsOf(doc) {
  const out = { inputs: [], changes: [], files: [], artifacts: [], cachePaths: [], variables: {} };
  (function walk(node, trail) {
    if (Array.isArray(node)) {
      node.forEach((v) => walk(v, trail));
      return;
    }
    if (node === null || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if (k === 'variables' && v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [name, value] of Object.entries(v)) {
          out.variables[name] = value;
          if (/_INPUT$/.test(name)) out.inputs.push({ name, value });
        }
      }
      if (k === 'changes' && v && Array.isArray(v.paths)) out.changes.push(...v.paths);
      if (k === 'key' && v && typeof v === 'object' && Array.isArray(v.files)) out.files.push(...v.files);
      if (k === 'artifacts' && v && Array.isArray(v.paths)) out.artifacts.push(...v.paths);
      if (k === 'cache' && Array.isArray(v)) for (const e of v) if (e && Array.isArray(e.paths)) out.cachePaths.push(...e.paths);
      walk(v, trail.concat(k));
    }
  })(doc, []);
  return out;
}

// The paths of UI-ROOT-21 that never carry the token: a pattern from `**/`, a path of `.claude/`, `.gitlab-ci.yml`, a variable reference.
const NEVER_MOVE = (p) => p.startsWith('**/') || p.startsWith('.claude/') || p === '.gitlab-ci.yml' || /^\$\{?[A-Z0-9_]+\}?$/.test(p);
const belowApp = (p) => p.startsWith(`${APP}/`);

// Every literal path of the text, rendered for `app`, that is neither below app/ nor exempt: the offenders of UI-ROOT-23.
function offenders(text) {
  const p = pathsOf(yaml.parseFragment(text, APP));
  return [...p.changes, ...p.files, ...p.inputs.map((i) => i.value)].filter((v) => !belowApp(v) && !NEVER_MOVE(v));
}

for (const f of fragments) {
  eq(`UI-ROOT-23 ${f.rel}: rendered for ${APP}, no literal path of the application is left anchored at the repository root`, '[]', JSON.stringify(offenders(f.text)));
  check(`UI-ROOT-23 ${f.rel}: the rendered text holds no token`, !renderFragment(f.text, APP).includes(TOKEN));
  check(`UI-ROOT-22 ${f.rel}: rendered for the repository root, the text holds no token, no marker and no trace of the application root`, !/@app-root|app-root-only/.test(renderFragment(f.text, '.')));
  // The comment lines are part of the managed block: a fragment adds none about the application root, since one without the marker
  // would stand in the block of every project (UI-ROOT-22, UI-ROOT-29). A marked line is the only place the words may stand.
  const wordy = f.text.split('\n').filter((l) => /^\s*#/.test(l) && /app-?root|application root/i.test(l));
  eq(`UI-ROOT-22 ${f.rel}: no comment line speaks of the application root`, '[]', JSON.stringify(wordy));
  const p = pathsOf(yaml.parse(f.text));
  for (const v of [...p.changes, ...p.files, ...p.inputs.map((i) => i.value)]) {
    if (!v.includes(TOKEN)) continue;
    check(`UI-ROOT-20 ${f.rel}: the token stands at the start of the path ${v} and the path holds no variable`, v.startsWith(TOKEN) && v.indexOf(TOKEN) === v.lastIndexOf(TOKEN) && !v.includes('$'), v);
    check(`UI-ROOT-21 ${f.rel}: ${v} is not a path that never moves`, !NEVER_MOVE(v));
  }
}

// ---- a planted path: the test is red for a new unmarked path (UI-ROOT-23: "including one added later") ---------------------------
{
  const shots = fragments.find((f) => f.rel === 'stack/ui-web/ci/ui-web-screenshots.yml');
  check('UI-ROOT-23 the planted-path fixture starts from a fragment with no offender', offenders(shots.text).length === 0);
  const plantedChange = shots.text.replace("          - '@app-root/yarn.lock'\n", "          - '@app-root/yarn.lock'\n          - 'webpack.config.js'\n");
  check('UI-ROOT-23 (fixture) the planted change entry is in the text', plantedChange !== shots.text);
  eq('UI-ROOT-23 a planted rules:changes entry without the token is named', '["webpack.config.js"]', JSON.stringify(offenders(plantedChange)));
  const plantedInput = shots.text.replace('UI_WEB_STYLE_INPUT: "@app-root/design/style/**/*"', 'UI_WEB_STYLE_INPUT: "design/style/**/*"');
  eq('UI-ROOT-23 a default of an input variable without the token is named', '["design/style/**/*"]', JSON.stringify(offenders(plantedInput)));
  const plantedFile = shots.text.replace('          - @app-root/pnpm-lock.yaml\n', '          - pnpm-lock.yaml\n');
  eq('UI-ROOT-23 a cache lockfile without the token is named', '["pnpm-lock.yaml"]', JSON.stringify(offenders(plantedFile)));
  const exempt = shots.text.replace("          - '@app-root/yarn.lock'\n", "          - '@app-root/yarn.lock'\n          - '**/webpack.config.js'\n          - '.claude/extra.json'\n          - '$UI_WEB_EXTRA_INPUT'\n");
  eq('UI-ROOT-21 a pattern from **/, a path of .claude/ and a variable reference are not offenders', '[]', JSON.stringify(offenders(exempt)));
}

// ---- the `script:` lines: a word that names an application path must carry the token, or be on the list below with its reason ------------------
// A checker started from the repository root finds the application itself, and a job script resolves its own paths; a word of a script line
// that names a folder or a file of the application is therefore the exception, and each one is listed here by fragment.
const SCRIPT_WORD_EXCEPTIONS = [
  { fragment: 'stack/angular/ci/angular-structure.yml', word: 'src', reason: 'angular-structure.mjs finds the src folder below the application root by itself, so its argument stays the folder name' },
  { fragment: 'stack/react/ci/react-structure.yml', word: 'src', reason: 'react-structure.mjs finds the src folder below the application root by itself, so its argument stays the folder name' },
];
const APP_WORD = /^(src|design|packages?|libs?|public|assets)(\/.*)?$|^(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|angular\.json|tsconfig[^/]*\.json|\.prettierignore|\.nvmrc)$/;
function scriptLines(doc) {
  const out = [];
  (function walk(node) {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (node === null || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      if ((k === 'script' || k === 'before_script' || k === 'after_script') && Array.isArray(v)) out.push(...v.filter((l) => typeof l === 'string'));
      else walk(v);
    }
  })(doc);
  return out;
}
// Words of the script lines of a fragment text (as written, tokens included) that name an application path without the token.
function scriptOffenders(text) {
  const words = [];
  for (const line of scriptLines(yaml.parse(text))) {
    for (const raw of line.split(/\s+/)) {
      const w = raw.replace(/^['"]+|['"]+$/g, '');
      if (APP_WORD.test(w)) words.push(w);
    }
  }
  return words;
}
for (const f of fragments) {
  const allowed = SCRIPT_WORD_EXCEPTIONS.filter((e) => e.fragment === f.rel).map((e) => e.word);
  eq(`UI-ROOT-23 ${f.rel}: every word of a script line that names an application path carries the token or is on the list of exceptions`, '[]', JSON.stringify(scriptOffenders(f.text).filter((w) => !allowed.includes(w))));
}
for (const e of SCRIPT_WORD_EXCEPTIONS) {
  const f = fragments.find((x) => x.rel === e.fragment);
  check(`UI-ROOT-23 the exception ${e.word} of ${e.fragment} is still a word of that fragment, and has a reason`, f !== undefined && scriptOffenders(f.text).includes(e.word) && e.reason.length > 20);
}
{
  const fmt = fragments.find((f) => f.rel === 'stack/ui-web/ci/ui-web-format.yml');
  const planted = fmt.text.replace('  script:\n', '  script:\n    - node check.cjs src design/style\n');
  check('UI-ROOT-23 (fixture) the planted script line is in the text', planted !== fmt.text);
  eq('UI-ROOT-23 a planted script line with application paths and no token is named', '["src","design/style"]', JSON.stringify(scriptOffenders(planted)));
  eq('UI-ROOT-23 the same words with the token are not', '[]', JSON.stringify(scriptOffenders(fmt.text.replace('  script:\n', '  script:\n    - node check.cjs @app-root/src @app-root/design/style\n'))));
}

// ---- the markers: only the two format jobs carry one ---------------------------------------------------------------------------
{
  const marked = fragments.filter((f) => f.text.split('\n').some((l) => l.endsWith(MARKER))).map((f) => f.rel);
  eq('UI-ROOT-36 the only fragments with a marked line are the two format jobs', JSON.stringify(['stack/ui-react-native/ci/ui-rn-format.yml', 'stack/ui-web/ci/ui-web-format.yml']), JSON.stringify(marked.sort()));
  for (const [rel, job, input, style] of [
    ['stack/ui-web/ci/ui-web-format.yml', 'ui-web-format', 'UI_WEB_FORMAT_INPUT', 'UI_WEB_STYLE_INPUT'],
    ['stack/ui-react-native/ci/ui-rn-format.yml', 'ui-react-native-format', 'UI_RN_FORMAT_INPUT', 'UI_RN_STYLE_INPUT'],
  ]) {
    const f = fragments.find((x) => x.rel === rel);
    eq(`UI-ROOT-36 ${rel}: exactly one line is marked`, 1, f.text.split('\n').filter((l) => l.endsWith(MARKER)).length);
    const prettier = `prettier --check --ignore-unknown --no-error-on-unmatched-pattern "$${input}" "$${style}"`;
    eq(`UI-ROOT-36 ${rel}: for the repository root the script is the one prettier line, unchanged`, JSON.stringify([prettier]), JSON.stringify(yaml.parseFragment(f.text, '.')[job].script));
    eq(`UI-ROOT-36 ${rel}: for ${APP} the line before it makes prettier use the ignore files of ${APP}/ and nothing else changes`,
      JSON.stringify([`prettier() { command prettier --ignore-path ${APP}/.gitignore --ignore-path ${APP}/.prettierignore "$@"; }`, prettier]), JSON.stringify(yaml.parseFragment(f.text, APP)[job].script));
    check(`UI-ROOT-36 ${rel}: the marked line comes right before the prettier line`, f.text.includes(`${MARKER}\n    - ${prettier}\n`));
  }
}

// ---- UI-ROOT-27: the defaults of the input variables, for the root and for app -------------------------------------------------
const rootDoc = (f) => pathsOf(yaml.parseFragment(f.text, '.'));
const appDoc = (f) => pathsOf(yaml.parseFragment(f.text, APP));
{
  const all = (fn) => Object.assign({}, ...fragments.map((f) => Object.fromEntries(fn(f).inputs.map((i) => [i.name, i.value]))));
  const root = all(rootDoc);
  const app = all(appDoc);
  for (const [name, def] of Object.entries({
    UI_WEB_STYLE_INPUT: 'design/style/**/*', UI_WEB_TOKENS_INPUT: 'design/tokens/**/*', UI_WEB_ENTITIES_INPUT: 'src/**/design/**/*', UI_WEB_COMPONENTS_INPUT: 'src/**/*.css',
    UI_WEB_FORMAT_INPUT: 'src/**/*', UI_WEB_BOARD_DESIGN_INPUT: 'src/**/design/**/*', UI_WEB_BOARD_GLOBAL_INPUT: 'design/**/*', UI_WEB_BOARD_SOURCE_INPUT: 'src/**/*',
    UI_RN_STYLE_INPUT: 'design/style/**/*', UI_RN_TOKENS_INPUT: 'design/tokens/**/*', UI_RN_DESIGN_INPUT: 'src/**/design/**/*', UI_RN_FORMAT_INPUT: 'src/**/*',
    UI_RN_COMPONENTS_INPUT: 'src/**/*.styles*.ts', UI_RN_SCREENS_INPUT: 'src/{features/*/screens,app/layouts}/**/*',
  })) {
    eq(`UI-ROOT-27 ${name} is ${def} for the repository root`, def, root[name]);
    eq(`UI-ROOT-27 ${name} is ${APP}/${def} for ${APP}`, `${APP}/${def}`, app[name]);
  }
  for (const name of ['UI_WEB_SOURCE_INPUT', 'UI_RN_SOURCE_INPUT']) {
    check(`UI-ROOT-21 ${name} starts with **/ and is the same for the root and for ${APP}`, root[name].startsWith('**/') && root[name] === app[name], root[name]);
  }
}

// ---- UI-ROOT-25: a `rules:changes` entry that names a variable is left as it is ------------------------------------------------
for (const f of fragments) {
  const ref = (p) => p.changes.filter((v) => v.startsWith('$'));
  eq(`UI-ROOT-25 ${f.rel}: the entries that name a variable are the same for the root and for ${APP}`, JSON.stringify(ref(rootDoc(f))), JSON.stringify(ref(appDoc(f))));
  eq(`UI-ROOT-25 ${f.rel}: the literal entries of the root are the same set of paths as for ${APP} below ${APP}/ (the exempt ones unchanged)`,
    JSON.stringify(rootDoc(f).changes.filter((v) => !v.startsWith('$')).map((v) => (NEVER_MOVE(v) ? v : `${APP}/${v}`))), JSON.stringify(appDoc(f).changes.filter((v) => !v.startsWith('$'))));
}

// ---- UI-ROOT-26 and UI-ROOT-35: the lockfiles of the cache key, and what does not move ------------------------------------------
const LOCKS = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock' };
for (const f of fragments) {
  const root = yaml.parseFragment(f.text, '.');
  const app = yaml.parseFragment(f.text, APP);
  // The cache entries: prefix, paths and policy of each, and the lockfile of each key, for the root and for app.
  const cachesOf = (doc) => Object.entries(doc).flatMap(([name, job]) => (job && Array.isArray(job.cache) ? job.cache.map((e) => ({ name, e })) : []));
  const rc = cachesOf(root);
  const ac = cachesOf(app);
  eq(`UI-ROOT-26 ${f.rel}: the same cache entries for the root and for ${APP}`, rc.length, ac.length);
  rc.forEach((r, i) => {
    const a = ac[i];
    if (!r.e.key || !r.e.key.files) {
      eq(`UI-ROOT-26 ${f.rel} ${r.name}: an entry with no lockfile is the same`, JSON.stringify(r.e), JSON.stringify(a.e));
      return;
    }
    const tool = /ui-deps-(npm|pnpm|yarn)/.exec(r.e.key.prefix)[1];
    eq(`UI-ROOT-26 ${f.rel} ${r.name}: the ${tool} key is derived from the one lockfile of the repository root`, JSON.stringify([LOCKS[tool]]), JSON.stringify(r.e.key.files));
    eq(`UI-ROOT-26 ${f.rel} ${r.name}: the ${tool} key is derived from the one lockfile of ${APP}`, JSON.stringify([`${APP}/${LOCKS[tool]}`]), JSON.stringify(a.e.key.files));
    eq(`UI-ROOT-26 ${f.rel} ${r.name}: the prefix, the paths and the policy of the ${tool} entry do not depend on the application root`, JSON.stringify({ prefix: r.e.key.prefix, paths: r.e.paths, policy: r.e.policy }), JSON.stringify({ prefix: a.e.key.prefix, paths: a.e.paths, policy: a.e.policy }));
  });
  // Artifacts, the cache folders and the three download-store variables read the same for every value (UI-ROOT-35).
  const ra = pathsOf(root);
  const aa = pathsOf(app);
  eq(`UI-ROOT-35 ${f.rel}: the artifact paths do not depend on the application root`, JSON.stringify(ra.artifacts), JSON.stringify(aa.artifacts));
  eq(`UI-ROOT-35 ${f.rel}: the cache folders do not depend on the application root`, JSON.stringify(ra.cachePaths), JSON.stringify(aa.cachePaths));
  for (const v of ['npm_config_cache', 'npm_config_store_dir', 'YARN_CACHE_FOLDER']) {
    if (ra.variables[v] === undefined) continue;
    check(`UI-ROOT-35 ${f.rel}: ${v} stays absolute under $CI_PROJECT_DIR and is the same for ${APP}`, ra.variables[v].startsWith('$CI_PROJECT_DIR/.ui-deps-cache/') && ra.variables[v] === aa.variables[v], ra.variables[v]);
  }
  check(`UI-ROOT-35 ${f.rel}: no artifact path and no cache folder carries the token`, ![...pathsOf(yaml.parse(f.text)).artifacts, ...pathsOf(yaml.parse(f.text)).cachePaths].some((p) => p.includes(TOKEN)));
}

// ---- UI-ROOT-25, UI-ROOT-28: the filter of a merge request pipeline for `app`, and a hook value used as written ----------------------------
// The rules are evaluated by tests/lib/ci-rules-eval.cjs (modelled on what GitLab CE was measured to do with `changes:paths`): a literal entry
// carries `app/`, an entry that names a variable takes the value of the variable, and a value a hook sets is matched as written, from the
// repository root, with nothing added to it.
{
  const ev = require('./ci-rules-eval.cjs');
  const BASE = { CI_DEFAULT_BRANCH: 'main' };
  const mr = (changed) => ({ vars: Object.assign({}, BASE, { CI_PIPELINE_SOURCE: 'merge_request_event', CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main', CI_COMMIT_BRANCH: undefined }), changed });
  const web = fragments.find((f) => f.rel === 'stack/ui-web/ci/ui-web-format.yml');
  const shots = fragments.find((f) => f.rel === 'stack/ui-web/ci/ui-web-screenshots.yml');
  const included = (f, job, changed, hook) => {
    const hooks = hook ? { [`.${job}-project`]: hook } : {};
    return ev.evaluate(ev.resolveJob(yaml.parseFragment(f.text, APP), job, hooks), mr(changed)).included;
  };
  eq('UI-ROOT-25 UI-ROOT-27 a change below app/src starts the format job through the default of the variable', true, included(web, 'ui-web-format', ['app/src/x.ts']));
  eq('UI-ROOT-27 a change in src/ of the repository root does not start it: the default names app/src', false, included(web, 'ui-web-format', ['src/x.ts']));
  eq('UI-ROOT-25 a change of app/.prettierignore starts the format job: the literal entry carries the folder', true, included(web, 'ui-web-format', ['app/.prettierignore']));
  eq('UI-ROOT-25 a change of the .prettierignore of the repository root does not', false, included(web, 'ui-web-format', ['.prettierignore']));
  eq('UI-ROOT-25 UI-ROOT-26 a change of app/yarn.lock starts the screenshot job, one of the repository root does not', JSON.stringify([true, false]), JSON.stringify([included(shots, 'ui-web-screenshots', ['app/yarn.lock']), included(shots, 'ui-web-screenshots', ['yarn.lock'])]));
  eq('UI-ROOT-21 a change of .claude/ui-web.json starts the job whatever the application root is', true, included(web, 'ui-web-format', ['.claude/ui-web.json']));
  const hook = { variables: { UI_WEB_FORMAT_INPUT: 'app/packages/**/*' } };
  eq('UI-ROOT-28 a hook value is matched as written: app/packages/**/* starts the job for app/packages/a.ts', true, included(web, 'ui-web-format', ['app/packages/a.ts'], hook));
  eq('UI-ROOT-28 the default it replaced no longer starts the job: nothing is added to the hook value', false, included(web, 'ui-web-format', ['app/src/x.ts'], hook));
  eq('UI-ROOT-28 a hook value written without the folder is not given the application root: it matches the repository root only', JSON.stringify([false, true]), JSON.stringify([included(web, 'ui-web-format', ['app/packages/a.ts'], { variables: { UI_WEB_FORMAT_INPUT: 'packages/**/*' } }), included(web, 'ui-web-format', ['packages/a.ts'], { variables: { UI_WEB_FORMAT_INPUT: 'packages/**/*' } })]));
  const job = ev.resolveJob(yaml.parseFragment(web.text, APP), 'ui-web-format', { '.ui-web-format-project': hook });
  eq('UI-ROOT-28 the value reaches the script of the job unchanged', 'app/packages/**/*', job.variables.UI_WEB_FORMAT_INPUT);
  check('UI-ROOT-28 the script line passes the two variables as they are, with no folder in front', job.script.includes('prettier --check --ignore-unknown --no-error-on-unmatched-pattern "$UI_WEB_FORMAT_INPUT" "$UI_WEB_STYLE_INPUT"'), job.script.join(' | '));
}

// ---- UI-ROOT-29: the READMEs of the two layers -----------------------------------------------------------------------------------
for (const [layer, cmds] of [
  ['ui-web', ['UI_WEB_INSTALL', 'UI_WEB_STORYBOOK_BUILD', 'UI_WEB_APP_START', 'UI_WEB_ROUTES']],
  ['ui-react-native', ['UI_RN_INSTALL', 'UI_RN_STORYBOOK_BUILD', 'UI_RN_APP_START', 'UI_RN_ROUTES']],
]) {
  const readme = fs.readFileSync(path.join(REPO, 'stack', layer, 'README.md'), 'utf8').replace(/\r\n/g, '\n');
  const lines = readme.split('\n');
  const inputs = [...new Set(fragments.filter((f) => f.layer === layer).flatMap((f) => rootDoc(f).inputs.map((i) => i.name)))];
  check(`UI-ROOT-29 ${layer}: the fragments of the layer define input variables`, inputs.length >= 6, String(inputs.length));
  for (const name of inputs) {
    check(`UI-ROOT-29 ${layer}: the README names ${name} next to "relative to the repository root"`, lines.some((l) => l.includes(`\`${name}\``) && l.includes('relative to the repository root') && l.includes('as written')), name);
  }
  for (const name of cmds) {
    check(`UI-ROOT-29 ${layer}: the README names ${name} next to "application root" and says it runs there`, lines.some((l) => l.includes(`\`${name}\``) && /run in the application root/.test(l)), name);
  }
  check(`UI-ROOT-29 ${layer}: the README says the lockfile of the install is looked for in the application root`, /lockfile of the install is looked for in the application root/.test(readme));
  check(`UI-ROOT-29 UI-WEB-42 ${layer}: no place still says the one lockfile is in the repository root`, !readme.includes('one lockfile in the repository root'));
}

finish('the CI fragments of the UI layers carry the application-root token on every path of the application and nowhere else, render for the repository root with no trace of it and for app with every path below app/, a planted unmarked path is named, the two format jobs carry the one marked line, and the READMEs state the base of each input variable and of each whole-command variable');

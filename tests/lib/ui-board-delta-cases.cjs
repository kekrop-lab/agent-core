// tests/lib/ui-board-delta-cases.cjs — the cases of tests/ui-board-delta.test.sh (facts UI-BRD-38 to UI-BRD-47, and UI-BRD-1, UI-BRD-3, UI-BRD-5,
// UI-BRD-16 as they stand since the marks): the board generator stack/ui/tooling/ui-board.cjs is RUN on fixture projects that are real git
// repositories made here (tests/lib/ui-board-fixture.cjs, written for the web and for React Native), with tags, a tag on the built commit, a
// shallow clone, a git that fails and a build time that is fixed. Node core only, plus `git` on PATH. No browser: a web state is a frame
// onto the copied sample, a React Native state a frame onto a story of a stand-in Storybook index.

'use strict';

const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { check, eq, tmp, put, finish } = require('./ui-assert.cjs');
const fx = require('./ui-board-fixture.cjs');
const { stackDir } = require('./ui-layers.cjs');

const SCRIPT = path.join(stackDir(), 'ui', 'tooling', 'ui-board.cjs');
const P = Object.fromEntries(Object.entries(fx.ENT).map(([k, e]) => [k, e.dir]));
const TIME = '2026-12-02T10:20:30Z';
const NO_TAG = 'No previous release tag was found: every entity is new.';
const NO_TAG_LINK = 'Changes (no previous release tag: every entity is new)';
const NO_MARKS = 'No change marks: --root is not in a git work tree.';

// ---------------------------------------------------------------------------------------------------------------------------
// git, for the fixtures only: the identity is inline and no configuration of the machine is read
// ---------------------------------------------------------------------------------------------------------------------------
const GIT_ENV = Object.assign({}, process.env, {
  GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_CONFIG_GLOBAL: path.join(__dirname, 'no-such-gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0',
});
function git(cwd, ...args) {
  const r = cp.spawnSync('git', args, { cwd, encoding: 'utf8', env: GIT_ENV });
  if (r.error || r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${r.error ? r.error.message : r.stderr}`);
  return r.stdout.trim();
}
const commit = (repo, message) => { git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', message); };
const newRepo = () => { const d = tmp('ui-board-delta'); git(d, 'init', '-q'); return d; };

// ---------------------------------------------------------------------------------------------------------------------------
// the board, run
// ---------------------------------------------------------------------------------------------------------------------------
const rm = (p) => fs.rmSync(p, { recursive: true, force: true });
// `env` is added to the environment of the run; GIT_CEILING_DIRECTORIES keeps a git of a fixture from looking above its directory.
function board(root, args, env) {
  const merged = Object.assign({}, process.env, { GIT_CONFIG_GLOBAL: GIT_ENV.GIT_CONFIG_GLOBAL });
  // Windows names the variable `Path`: a replacement of PATH must not leave the old spelling beside the new one.
  if (env && env.PATH !== undefined) for (const k of Object.keys(merged)) if (/^path$/i.test(k)) delete merged[k];
  const r = cp.spawnSync(process.execPath, [SCRIPT, '--root', root, ...args], { encoding: 'utf8', cwd: root, env: Object.assign(merged, env || {}) });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: path.join(root, 'ui-board') };
}
const build = (root, ...extra) => board(root, ['build', '--build-time', TIME, ...extra]);
const readText = (...p) => fs.readFileSync(path.join(...p), 'utf8');
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const mainOf = (html) => html.slice(html.indexOf('<main>'), html.indexOf('</main>'));
const hash = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function snap(dir) {
  const out = {};
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) visit(child); else out[child] = hash(fs.readFileSync(path.join(dir, child)));
    }
  };
  visit('');
  return JSON.stringify(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}
const htmlPages = (out) => {
  const found = [];
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(out, rel), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) { if (child !== 'files' && child !== 'storybook') visit(child); } else if (child.endsWith('.html')) found.push(child);
    }
  };
  visit('');
  return found.sort();
};
// The pages the page shell makes: index, delta and the entities.
const shellPages = (out) => htmlPages(out).filter((f) => f === 'index.html' || f === 'delta.html' || f.startsWith('entities/'));

// What the delta page lists: kind -> {count, items: [[href or null, text]]}.
function deltaLists(html) {
  const lists = {};
  for (const m of html.matchAll(/<section>\n<h2>(new|changed|removed) \(([0-9]+)\)<\/h2>\n<ul>\n([\s\S]*?)\n<\/ul>\n<\/section>/g)) {
    const items = [...m[3].matchAll(/<li>(?:<a href="([^"]*)">)?([^<]*)(?:<\/a>)?<\/li>/g)].map((x) => [x[1] === undefined ? null : decode(x[1]), decode(x[2])]);
    lists[m[1]] = { count: Number(m[2]), items };
  }
  return lists;
}
// The marks on the tree lines of a page: entity path -> mark text.
function treeMarks(html) {
  const marks = {};
  for (const m of html.matchAll(/<a href="[^"]*?entities\/([^"]*)\.html"[^>]*>[^<]*<\/a>(?: <span class="mark">[^<]*<\/span>)?(?: <span class="delta">([^<]*)<\/span>)?<\/li>/g)) {
    if (m[2] !== undefined) marks[decode(m[1])] = m[2];
  }
  return marks;
}
const sorted = (o) => JSON.stringify(Object.entries(o).sort((a, b) => (a[0] < b[0] ? -1 : 1)));

// ---------------------------------------------------------------------------------------------------------------------------
// the fixture history
// ---------------------------------------------------------------------------------------------------------------------------
const ext = (platform) => (platform === 'web' ? 'html' : 'sample.tsx');
const sampleOf = (platform, key, state) => fx.samplePath(platform, fx.ENT[key], state || 'default');
const comment = (platform) => (platform === 'web' ? '<!-- edit -->\n' : '// edit\n');
const append = (root, rel, text) => fs.appendFileSync(path.join(root, ...rel.split('/')), text);

// A base element that the fixture project does not have: its folder, its passport, one state, its stylesheet and its template.
function addBase(root, platform, dir, name, id, Comp) {
  const sample = `${dir}/design/samples/default.${ext(platform)}`;
  put(root, sample, platform === 'web' ? `<!DOCTYPE html>\n<html>\n<body>\n<p>${name}</p>\n</body>\n</html>\n` : `import React from 'react';\nexport default function Sample() {\n  return null;\n}\n`);
  put(root, `${dir}/design/${name}.css`, `.${name} { color: inherit; }\n`);
  put(root, `${dir}/design/${name}.json`, JSON.stringify({ level: 'base', id, version: 1, sizes: ['regular'], variants: [], states: [{ name: 'default', sample }], events: [], textSlots: [], styles: [`${dir}/design/${name}.css`] }, null, 2));
  put(root, `${dir}/${platform === 'web' ? `${name}.component.ts` : `${Comp}.tsx`}`, platform === 'web'
    ? `import { Component } from '@angular/core';\n\n@Component({ selector: 'ds-${name}', template: '<p></p>' })\nexport class ${Comp}Component {}\n`
    : `import React from 'react';\nimport { View } from 'react-native';\nexport function ${Comp}() {\n  return <View />;\n}\n`);
}
const BADGE = 'src/ui/base/controls/badge';
const CHIP = 'src/ui/base/controls/chip';

// The stand-in for the built Storybook of a React Native board (the same index shape as tests/lib/ui-board-cases.cjs): a story for each
// sample of the tree as it is, plain ones of .ui-board-samples for screens and layouts, and the composed story of each screen state.
function storybook(root) {
  const dir = tmp('ui-board-delta-sb');
  const samples = [];
  const visit = (rel) => {
    for (const d of fs.readdirSync(path.join(root, ...(rel === '' ? [] : rel.split('/'))), { withFileTypes: true })) {
      const child = rel === '' ? d.name : `${rel}/${d.name}`;
      if (d.isDirectory()) { if (!['.git', 'ui-board', 'node_modules'].includes(d.name)) visit(child); } else if (child.endsWith('.sample.tsx')) samples.push(child);
    }
  };
  visit('');
  const entries = {};
  samples.forEach((rel, i) => {
    const plain = rel.startsWith('src/features/') && rel.includes('/screens/') || rel.startsWith('src/app/layouts/');
    entries[`s${i}`] = { id: `${plain ? 'plain' : 'rn'}--sample${i}`, type: 'story', name: rel, importPath: `./${plain ? '.ui-board-samples' : '.ui-rn-samples'}/samples.stories.tsx` };
  });
  [[P.home, 'default'], [P.home, 'empty'], [P.settings, 'default']].forEach(([p, s], i) => {
    if (fs.existsSync(path.join(root, ...p.split('/')))) entries[`c${i}`] = { id: `composed--story${i}`, type: 'story', name: `${p}#${s}`, importPath: './.ui-board-samples/composed.stories.tsx' };
  });
  put(dir, 'index.json', { v: 5, entries });
  put(dir, 'iframe.html', '<!doctype html><title>storybook</title>\n');
  return dir;
}

// A project with a history. Tags on three commits (a lightweight old one, a lightweight and an annotated one), tags that are no release tag,
// a release tag that is no ancestor of the built commit, then the built commit with every kind of change:
//   new      badge (committed), chip (only in the working tree, with `uncommitted`)
//   changed  button (a sample edited), toggle (a story file beside the component added), icon (a baseline added), summary (a file mode),
//            home (a file of its design folder deleted)
//   removed  lost (the folder deleted)
//   none     field (its component code and a test), main (an edit only in the working tree), and the files no entity owns
// `sub` puts the project in a folder of the repository, which is then --root.
function history(platform, opts) {
  const o = Object.assign({ sub: null, uncommitted: true }, opts);
  const repo = newRepo();
  const root = o.sub === null ? repo : path.join(repo, o.sub);
  fs.mkdirSync(root, { recursive: true });
  fx.build(root, platform);
  put(root, 'design/style/tokens.css', ':root { --a: 1; }\n');
  put(root, `${P.home}/design/notes.txt`, 'notes\n');
  commit(repo, 'base');
  git(repo, 'tag', 'v0.9.0');
  put(root, 'CHANGELOG.md', 'one\n');
  commit(repo, 'one');
  git(repo, 'tag', 'v1.9.0');
  put(root, 'CHANGELOG.md', 'two\n');
  commit(repo, 'two');
  git(repo, 'tag', '-a', 'v1.10.0', '-m', 'release');
  // None of these is a release tag of the form vX.Y.Z.
  for (const t of ['v2.0.0-rc1', 'v1.11', 'x1.20.0', 'release-3']) git(repo, 'tag', t);
  // A release tag whose commit is no ancestor of the built commit.
  const side = git(repo, 'commit-tree', git(repo, 'rev-parse', 'HEAD^{tree}'), '-p', 'HEAD', '-m', 'side');
  git(repo, 'tag', 'v3.0.0', side);

  const rel = (p) => (o.sub === null ? p : `${o.sub}/${p}`);
  append(root, sampleOf(platform, 'button'), comment(platform));
  put(root, `${P.toggle}/toggle.stories.${platform === 'web' ? 'ts' : 'tsx'}`, 'export default {};\n');
  put(root, `${P.icon}/design/baselines/default.png`, Buffer.from([137, 80, 78, 71]));
  fs.rmSync(path.join(root, ...`${P.home}/design/notes.txt`.split('/')));
  append(root, `${P.field}/${platform === 'web' ? 'field.component.ts' : 'Field.tsx'}`, '// code\n');
  put(root, `${P.field}/field.spec.ts`, 'export {};\n');
  append(root, 'design/style/tokens.css', ':root { --b: 2; }\n');
  put(root, 'src/stories/other.stories.ts', 'export default {};\n');
  rm(path.join(root, ...P.lost.split('/')));
  addBase(root, platform, BADGE, 'badge', 'DS-BADGE', 'Badge');
  // The mode goes into the index after everything is added, so that a file system that keeps modes cannot reset it.
  git(repo, 'add', '-A');
  git(repo, 'update-index', '--chmod=+x', rel(sampleOf(platform, 'summary')));
  git(repo, 'commit', '-q', '-m', 'built commit');
  if (o.uncommitted) {
    addBase(root, platform, CHIP, 'chip', 'DS-CHIP', 'Chip');
    append(root, sampleOf(platform, 'field'), comment(platform));
    append(root, `${P.main}/design/samples/default.${ext(platform)}`, comment(platform));
  }
  return { repo, root };
}

const EXPECT = (o) => ({
  new: o.uncommitted === false ? [BADGE] : [BADGE, CHIP],
  changed: [P.summary, P.home, P.button, P.icon, P.toggle].sort(),
  removed: [P.lost],
  entities: o.uncommitted === false ? 10 : 11,
});

// The delta page, the index, the tree and every entity page of a board that compared with `tag` and found the changes of `exp`.
function verifyMarks(label, r, tag, exp) {
  const out = r.out;
  eq(`${label} exits 0`, 0, r.status);
  check(`${label} the last line says the number of entity pages`, r.stdout.endsWith(`ui-board: wrote ${exp.entities} entities\n`), r.stdout);
  const delta = readText(out, 'delta.html');
  const index = readText(out, 'index.html');
  check(`UI-BRD-42 ${label} the first line of the delta page names the tag`, mainOf(delta).startsWith(`<main>\n<p>Compared with ${tag}</p>\n`), mainOf(delta).slice(0, 80));
  const lists = deltaLists(delta);
  const link = (p) => [`entities/${p}.html`, p];
  for (const kind of ['new', 'changed', 'removed']) {
    const paths = exp[kind];
    eq(`UI-BRD-40 UI-BRD-42 ${label} the ${kind} list: the entities in byte order of path, each with its count`, JSON.stringify(paths.length === 0 ? undefined : { count: paths.length, items: paths.map((p) => (kind === 'removed' ? [null, p] : link(p))) }), JSON.stringify(lists[kind]));
  }
  eq(`UI-BRD-42 ${label} the lists come in the order new, changed, removed`, JSON.stringify(Object.keys(lists)), JSON.stringify(['new', 'changed', 'removed'].filter((k) => exp[k].length > 0)));
  check(`UI-BRD-42 ${label} the first link of the content of the index is the link to the delta page, with the tag`, /^<main>\n<h1>[^<]*<\/h1>\n<p><a href="delta\.html">Changes since [^<]*<\/a><\/p>/.test(mainOf(index)) && mainOf(index).includes(`<a href="delta.html">Changes since ${tag}</a>`), mainOf(index).slice(0, 120));
  const marked = Object.fromEntries([...exp.new.map((p) => [p, 'new']), ...exp.changed.map((p) => [p, 'changed'])]);
  eq(`UI-BRD-42 ${label} the tree line of an entity carries its mark, an unmarked entity none`, sorted(marked), sorted(treeMarks(index)));
  eq(`UI-BRD-42 ${label} the tree of the delta page is the same`, sorted(marked), sorted(treeMarks(delta)));
  const pages = htmlPages(out).filter((f) => f.startsWith('entities/'));
  eq(`UI-BRD-40 ${label} one page per entity of the build, none for a removed one`, exp.entities, pages.length);
  check(`UI-BRD-40 ${label} a removed entity has no page`, exp.removed.every((p) => !fs.existsSync(path.join(out, 'entities', ...`${p}.html`.split('/')))));
  for (const f of pages) {
    const p = f.slice('entities/'.length, -'.html'.length);
    const main = mainOf(readText(out, f));
    const name = path.posix.basename(p);
    if (marked[p] === undefined) check(`UI-BRD-42 ${label} ${p} is unmarked, and its page has no mark`, !main.includes('class="delta"'), main.slice(0, 120));
    else check(`UI-BRD-42 ${label} the top of the page of ${p} carries the mark ${marked[p]}`, main.startsWith(`<main>\n<h1>${name}</h1>\n<p class="delta">${marked[p]}</p>\n`), main.slice(0, 120));
  }
}

// ---------------------------------------------------------------------------------------------------------------------------
// the previous release tag, the three kinds of mark, on both platforms (UI-BRD-38 to UI-BRD-40, UI-BRD-42, UI-BRD-1)
// ---------------------------------------------------------------------------------------------------------------------------
for (const platform of ['web', 'rn']) {
  const opts = {};
  const h = history(platform, opts);
  const sb = platform === 'rn' ? ['--storybook', storybook(h.root)] : [];
  const r = build(h.root, ...sb);
  const label = `[${platform}]`;
  verifyMarks(`UI-BRD-38 UI-BRD-39 UI-BRD-40 ${label} v1.10.0 is the previous release tag (the highest by number, an annotated tag counted, a prerelease tag, a short one, a foreign prefix, a non-ancestor ignored)`, r, 'v1.10.0', EXPECT({ uncommitted: true }));
  check(`UI-BRD-40 ${label} an entity only in the working tree is new`, readText(r.out, 'delta.html').includes(`entities/${CHIP}.html`));
  // UI-BRD-5, UI-BRD-1: the delta page is one more page of the shell, and the files copied are still those of UI-BRD-5
  check(`UI-BRD-5 UI-BRD-1 ${label} delta.html is made by the page shell: the tree, the content and the page script`, /<nav>[\s\S]*<\/nav>\n<main>[\s\S]*<\/main>\n<script>/.test(readText(r.out, 'delta.html')));
}

// a root that is a folder of the repository: the paths are relative to --root (UI-BRD-40)
{
  const h = history('web', { sub: 'app' });
  verifyMarks('UI-BRD-40 UI-BRD-38 [web in a sub folder] the marks of a root below the top of the work tree are the same', build(h.root), 'v1.10.0', EXPECT({ uncommitted: true }));
}

// ---------------------------------------------------------------------------------------------------------------------------
// no previous tag, a tag on the built commit, and what the tag is compared with (UI-BRD-38, UI-BRD-41)
// ---------------------------------------------------------------------------------------------------------------------------
function allNew(label, r) {
  eq(`UI-BRD-41 ${label} exits 0`, 0, r.status);
  check(`UI-BRD-41 ${label} the last line`, r.stdout.endsWith('ui-board: wrote 10 entities\n'), r.stdout);
  const delta = readText(r.out, 'delta.html');
  check(`UI-BRD-41 UI-BRD-42 ${label} the first line of the delta page is the line that no tag was found`, mainOf(delta).startsWith(`<main>\n<p>${NO_TAG}</p>\n`), mainOf(delta).slice(0, 120));
  const lists = deltaLists(delta);
  eq(`UI-BRD-41 ${label} every entity is new, and nothing is changed or removed`, JSON.stringify(['new', 10]), JSON.stringify([Object.keys(lists).join(), lists.new.count]));
  check(`UI-BRD-41 UI-BRD-42 ${label} the link of the index has a text of its own, and is the first link of the content`, /^<main>\n<h1>[^<]*<\/h1>\n<p><a href="delta\.html">/.test(mainOf(readText(r.out, 'index.html'))) && mainOf(readText(r.out, 'index.html')).includes(`<a href="delta.html">${NO_TAG_LINK}</a>`));
  eq(`UI-BRD-41 ${label} every tree line is marked new`, 10, Object.values(treeMarks(readText(r.out, 'index.html'))).filter((m) => m === 'new').length);
}
{
  const repo = newRepo();
  fx.build(repo, 'web');
  commit(repo, 'only');
  allNew('UI-BRD-41 a history with no tag', build(repo));

  git(repo, 'tag', 'v1.0.0');
  allNew('UI-BRD-38 UI-BRD-41 the only release tag points at the built commit', build(repo));
  git(repo, 'tag', '-d', 'v1.0.0');

  git(repo, 'tag', 'v1.0.0-rc1');
  allNew('UI-BRD-38 UI-BRD-41 a prerelease tag is no release tag', build(repo));

  // no tag and no entity at all
  const bare = newRepo();
  put(bare, 'README.md', 'x\n');
  commit(bare, 'only');
  const none = build(bare);
  eq('UI-BRD-41 UI-BRD-42 a root with no entity and no tag exits 0', 0, none.status);
  check('UI-BRD-41 UI-BRD-42 the delta page says the line of no tag, then `No entities.`, and shows no list', mainOf(readText(none.out, 'delta.html')).startsWith(`<main>\n<p>${NO_TAG}</p>\n<p>No entities.</p>\n`) && !readText(none.out, 'delta.html').includes('<h2>'), mainOf(readText(none.out, 'delta.html')));
  check('UI-BRD-41 UI-BRD-42 the index link is the text of its own', mainOf(readText(none.out, 'index.html')).includes(`<a href="delta.html">${NO_TAG_LINK}</a>`));

  // the pipeline of a tag compares with the release before it
  put(repo, 'CHANGELOG.md', 'x\n');
  commit(repo, 'x');
  git(repo, 'tag', '-a', 'v1.0.0', '-m', 'one', 'HEAD~1');
  git(repo, 'tag', '-a', 'v1.1.0', '-m', 'two');
  const same = build(repo);
  eq('UI-BRD-38 a tag on the built commit is dropped and the release before it is compared with: exits 0', 0, same.status);
  const delta = readText(same.out, 'delta.html');
  check('UI-BRD-38 UI-BRD-42 the compared tag is v1.0.0, and nothing changed since it', mainOf(delta).startsWith('<main>\n<p>Compared with v1.0.0</p>\n<p>No changes since v1.0.0</p>\n') && !delta.includes('<h2>'), mainOf(delta));
  check('UI-BRD-42 the index names that tag and no entity is marked', mainOf(readText(same.out, 'index.html')).includes('<a href="delta.html">Changes since v1.0.0</a>') && Object.keys(treeMarks(readText(same.out, 'index.html'))).length === 0);
  check('UI-BRD-42 no entity page carries a mark', htmlPages(same.out).filter((f) => f.startsWith('entities/')).every((f) => !readText(same.out, f).includes('class="delta"')));
}

// ---------------------------------------------------------------------------------------------------------------------------
// outside a git work tree: no marks, and no error (UI-BRD-43)
// ---------------------------------------------------------------------------------------------------------------------------
{
  const root = tmp('ui-board-delta-nogit');
  fx.build(root, 'web');
  const r = build(root);
  eq('UI-BRD-43 a build outside a git work tree exits 0', 0, r.status);
  check('UI-BRD-43 the last line is the usual one', r.stdout === 'ui-board: wrote 10 entities\n', r.stdout);
  check('UI-BRD-43 no delta page', !fs.existsSync(path.join(r.out, 'delta.html')));
  const index = readText(r.out, 'index.html');
  check('UI-BRD-43 the index carries the line, and no link to a delta page', mainOf(index).includes(`<p>${NO_MARKS}</p>`) && !index.includes('delta.html'));
  check('UI-BRD-43 no tree line and no entity page carries a mark', !index.includes('class="delta"') && htmlPages(r.out).every((f) => !readText(r.out, f).includes('class="delta"')));
  // a `.git` file, as a work tree of a linked checkout has, counts as well: the work tree is told by the entry and nothing else
  const linked = tmp('ui-board-delta-gitfile');
  fx.build(linked, 'web');
  fs.writeFileSync(path.join(linked, '.git'), 'gitdir: ./nowhere\n');
  const l = build(linked, '--out', 'out');
  eq('UI-BRD-43 UI-BRD-44 a `.git` file with no repository behind it is a git failure, not a build with no marks', 2, l.status);
}

// ---------------------------------------------------------------------------------------------------------------------------
// a git failure is exit 2 and writes nothing (UI-BRD-44, UI-BRD-46, UI-BRD-3)
// ---------------------------------------------------------------------------------------------------------------------------
function refused(label, r, what) {
  eq(`${label} exits 2`, 2, r.status);
  check(`${label} one message on standard error (git's own text may run over several lines) that names ${what}, and nothing on standard output`, r.stdout === '' && r.stderr.endsWith('\n') && r.stderr.startsWith('ui-board: ') && what.test(r.stderr), r.stderr);
  check(`${label} nothing is written`, !fs.existsSync(r.out));
}
{
  const hollow = tmp('ui-board-delta-hollow');
  fx.build(hollow, 'web');
  fs.mkdirSync(path.join(hollow, '.git'));
  // an empty `.git` folder is no repository; the ceiling keeps git from finding one above the temporary directory
  refused('UI-BRD-44 UI-BRD-46 UI-BRD-3 a `.git` folder that is no repository', board(hollow, ['build', '--build-time', TIME], { GIT_CEILING_DIRECTORIES: path.dirname(hollow) }), /^ui-board: git rev-parse --verify HEAD\^\{commit\} failed: .+/);

  const unborn = tmp('ui-board-delta-unborn');
  git(unborn, 'init', '-q');
  fx.build(unborn, 'web');
  refused('UI-BRD-44 a repository with no commit', build(unborn), /^ui-board: git rev-parse --verify HEAD\^\{commit\} failed: .+/);

  const h = history('web', { uncommitted: false });
  const empty = tmp('ui-board-delta-nopath');
  const env = { PATH: empty, Path: empty };
  refused('UI-BRD-44 a git that cannot run', board(h.root, ['build', '--build-time', TIME], env), /^ui-board: git rev-parse .* cannot run: /);

  // a shallow clone: the fetch that deepens it is exit 2 when it fails, naming the command
  const shallow = (name) => {
    const dir = path.join(tmp('ui-board-delta-shallow'), name);
    git(h.repo, 'clone', '-q', '--depth', '1', pathToFileURL(h.repo).href, dir);
    return dir;
  };
  const noOrigin = shallow('a');
  git(noOrigin, 'remote', 'remove', 'origin');
  refused('UI-BRD-44 UI-BRD-46 a shallow clone with no remote origin', build(noOrigin), /^ui-board: git fetch --tags --unshallow origin failed: .+/);
  const lostOrigin = shallow('b');
  git(lostOrigin, 'remote', 'set-url', 'origin', path.join(h.repo, 'nowhere'));
  refused('UI-BRD-44 a shallow clone whose origin cannot be fetched from', build(lostOrigin), /^ui-board: git fetch --tags --unshallow origin failed: .+/);
}

// ---------------------------------------------------------------------------------------------------------------------------
// a shallow clone lacks the tag: the build fetches it, and a clone that is not shallow is never fetched (UI-BRD-44)
// ---------------------------------------------------------------------------------------------------------------------------
{
  const h = history('web', { uncommitted: false });
  const dir = path.join(tmp('ui-board-delta-clone'), 'clone');
  git(h.repo, 'clone', '-q', '--depth', '1', pathToFileURL(h.repo).href, dir);
  eq('UI-BRD-44 the clone is shallow', 'true', git(dir, 'rev-parse', '--is-shallow-repository'));
  eq('UI-BRD-44 and it holds no release tag', '', git(dir, 'tag', '--list', 'v*'));
  const r = build(dir);
  verifyMarks('UI-BRD-44 UI-BRD-38 [shallow clone] the build fetches the tags and the history, then compares with v1.10.0', r, 'v1.10.0', EXPECT({ uncommitted: false }));
  eq('UI-BRD-44 the clone is no longer shallow', 'false', git(dir, 'rev-parse', '--is-shallow-repository'));
  check('UI-BRD-44 the release tags are there', git(dir, 'tag', '--list', 'v1.10.0') === 'v1.10.0');

  // not shallow: a tag that only the remote has is not fetched, so there is no tag (UI-BRD-41)
  const full = path.join(tmp('ui-board-delta-full'), 'full');
  git(h.repo, 'clone', '-q', '--no-tags', pathToFileURL(h.repo).href, full);
  eq('UI-BRD-44 the full clone has no tag', '', git(full, 'tag', '--list'));
  git(h.repo, 'tag', 'v1.9.5', 'HEAD~2');
  allNewOf('UI-BRD-44 UI-BRD-41 a clone that is not shallow is not fetched: a tag only the remote has is not found', build(full));
  eq('UI-BRD-44 the build fetched nothing into the full clone', '', git(full, 'tag', '--list'));
}
function allNewOf(label, r) {
  eq(`${label}: exits 0`, 0, r.status);
  check(`${label}: the line that no tag was found`, mainOf(readText(r.out, 'delta.html')).startsWith(`<main>\n<p>${NO_TAG}</p>\n`));
}

// ---------------------------------------------------------------------------------------------------------------------------
// the build time (UI-BRD-45, UI-BRD-46, UI-BRD-3) and the byte-identity of builds with the same input (UI-BRD-47, UI-BRD-16)
// ---------------------------------------------------------------------------------------------------------------------------
{
  const h = history('web', { uncommitted: false });
  const a = build(h.root);
  eq('UI-BRD-45 build with --build-time exits 0', 0, a.status);
  // later builds replace this output directory, so what they are compared with is taken now
  const snapA = snap(a.out);
  const textsA = Object.fromEntries(htmlPages(a.out).map((f) => [f, readText(a.out, f)]));
  const pages = shellPages(a.out);
  check('UI-BRD-45 UI-BRD-5 every page the page shell makes shows the line `Built <time>` once: the index, the delta page and each entity page',
    pages.length === 12 && pages.every((f) => readText(a.out, f).split(`<p class="built">Built ${TIME}</p>`).length === 2), pages.join());
  check('UI-BRD-45 a composed page is frame content and shows no build time', htmlPages(a.out).filter((f) => f.startsWith('composed/')).length > 0
    && htmlPages(a.out).filter((f) => f.startsWith('composed/')).every((f) => !readText(a.out, f).includes('Built ')));

  // the same input twice, in place and over the earlier output
  const b = build(h.root);
  eq('UI-BRD-47 UI-BRD-16 the same tree, the same time and the same history: byte-identical, the marker included', snapA, snap(b.out));
  // another work tree of the same history: a clone has the commits and the tags, and the working tree is the committed one
  const copy = path.join(tmp('ui-board-delta-copy'), 'copy');
  git(h.repo, 'clone', '-q', pathToFileURL(h.repo).href, copy);
  const c = build(copy);
  eq('UI-BRD-47 UI-BRD-16 a clone of the history, built in another directory, is byte-identical', snapA, snap(c.out));

  // the time is an input: another time changes the line `Built` and nothing else
  const t2 = '2027-01-31T23:59:59Z';
  const d = board(h.root, ['build', '--build-time', t2]);
  eq('UI-BRD-45 another --build-time exits 0', 0, d.status);
  const swap = (s) => s.split(`Built ${t2}`).join(`Built ${TIME}`);
  check('UI-BRD-45 UI-BRD-47 a build of another time differs in the line `Built` alone', htmlPages(d.out).join() === Object.keys(textsA).join()
    && htmlPages(d.out).every((f) => swap(readText(d.out, f)) === textsA[f]) && htmlPages(d.out).some((f) => readText(d.out, f) !== textsA[f]));
  check('UI-BRD-16 UI-BRD-47 the pages carry no time but the build time', Object.values(textsA).every((text) => (text.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/g) || []).every((m) => `${m}Z` === TIME)));

  // an uncommitted edit changes no page: the history is the input, not the working tree
  append(h.root, sampleOf('web', 'field'), '<!-- not committed -->\n');
  const e = build(h.root);
  check('UI-BRD-47 UI-BRD-40 an uncommitted edit of an entity file marks nothing as changed', Object.keys(deltaLists(readText(e.out, 'delta.html'))).join() === 'new,changed,removed'
    && !deltaLists(readText(e.out, 'delta.html')).changed.items.some(([, p]) => p === P.field));

  // the clock, read once, in whole seconds
  const before = new Date().toISOString().slice(0, 19);
  const k = board(h.root, ['build']);
  const after = new Date().toISOString().slice(0, 19);
  eq('UI-BRD-45 with no --build-time the build exits 0', 0, k.status);
  const times = new Set(shellPages(k.out).map((f) => /<p class="built">Built ([^<]*)<\/p>/.exec(readText(k.out, f))[1]));
  const only = [...times][0];
  check('UI-BRD-45 all pages of a build show one time, from the clock, in the form YYYY-MM-DDTHH:MM:SSZ', times.size === 1 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(only) && only.slice(0, 19) >= before && only.slice(0, 19) <= after, `${[...times]} ${before} ${after}`);

  // a time of another form is exit 2, with nothing written
  const fresh = history('web', { uncommitted: false });
  for (const bad of ['2026-12-02', '2026-12-02T10:20:30', '2026-12-02T10:20:30+00:00', '2026-12-02 10:20:30Z', '2026-12-02T10:20:30.123Z', '2026-12-02T10:20:30z', '2026-13-02T10:20:30Z', '2026-02-30T10:20:30Z', '2026-12-02T24:00:00Z', 'now', '']) {
    const r = board(fresh.root, ['build', '--build-time', bad]);
    eq(`UI-BRD-45 UI-BRD-46 UI-BRD-3 --build-time ${JSON.stringify(bad)} is exit 2`, 2, r.status);
    check(`UI-BRD-45 UI-BRD-46 --build-time ${JSON.stringify(bad)}: one message naming the option, nothing written`, r.stdout === '' && /^ui-board: --build-time .+\n$/.test(r.stderr) && !fs.existsSync(r.out), r.stderr);
  }
  const bare = board(fresh.root, ['build', '--build-time']);
  eq('UI-BRD-45 UI-BRD-3 --build-time with no value is exit 2', 2, bare.status);
  check('UI-BRD-45 that message names the option', /^ui-board: option --build-time needs a time\n$/.test(bare.stderr), bare.stderr);
  const stories = board(fresh.root, ['stories', '--build-time', TIME]);
  eq('UI-BRD-45 the command stories takes no --build-time', 2, stories.status);
}

finish('the board marks entities new, changed and removed against the previous release tag of a git fixture (both platforms, a root below the top of the work tree), names the tag on the index and the delta page, says that no tag was found, builds with no marks outside a git work tree, exits 2 on a git failure and on a shallow clone it cannot deepen, fetches the tag of a shallow clone, shows the build time on every page, and builds byte-identical pages from one tree, time and history');

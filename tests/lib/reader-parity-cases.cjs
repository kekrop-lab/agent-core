// tests/lib/reader-parity-cases.cjs — the cases of tests/reader-parity.test.sh: our own readers of scripts and styles beside the real
// parsers, on the test corpora of those parsers, and on the tests of Jest.
//
// Five comparisons:
//   imports          the module names specifiersOf finds, against those the TypeScript parser reads. A name it misses is a difference.
//   comments         what ui-story-parameters' tokenize and ui-screen-walk's blankSureComments take for a comment, against the comments
//                    of the TypeScript parser. tokenize must agree both ways; blankSureComments leaves out on purpose, so only text it
//                    blanks outside a comment is a difference.
//   key-files        the files Sass loads for a case of sass-spec, against the files the key of a picture holds. A wider key is none.
//
//   test-cases       the cases, marks and assertion counts weakened-tests-read finds in the test files of Jest, against the same definition
//                    of the check read on the tree of the TypeScript parser. Compared is a case with a literal name and a
//                    function: its count, and its marks in both directions, those of its options and of the marking statements in it
//                    included (not whether a mark is conditional, nor the marks of a case that is not compared). The marks of the file
//                    are compared too. A case read where no test call stands is a difference, and so is a file that is not read.
//
//   entry-files      the files esbuild loads for the package.json tests of esbuild, against the files the key of a picture holds: each
//                    package of a test once as a folder imported by a relative path and once as a package of the repository. A wider key
//                    is none, and a key of the whole folder or tree is not compared.
//
// Every difference has to be in tests/reader-parity-known.json, and every entry there needs a difference that still exists. Each
// comparison states how many cases it compared and fails below a floor, so a corpus that is gone or no longer read never passes.
//
// The parsers and corpora are not in the repository: READERS_PARITY_DIR is the folder of the image
// scripts/docker/agent-core-own-parsers (node_modules/, typescript/, sass-spec/, jest/, esbuild/). Without it the run prints SKIP, unless
// READERS_PARITY_REQUIRE=1.
//
// The scripts, the Sass cases, the test files and the manifests are parts that share nothing, so each runs in a process of its own (this file with
// the name of the part as its argument), at the same time. A child writes one JSON object; the parent checks and
// prints once all have ended, in an order that does not depend on which was first.

'use strict';

const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { check, finish, tmp: newTmp, put } = require('./ui-assert.cjs');
const { reached } = require('./case-guard.cjs');

const REPO = path.resolve(__dirname, '..', '..');
const DIR = process.env.READERS_PARITY_DIR;
if (!DIR) {
  if (process.env.READERS_PARITY_REQUIRE === '1') {
    process.stderr.write('ERROR: READERS_PARITY_DIR is not set, and READERS_PARITY_REQUIRE=1 asks for the parsers and corpora\n');
    process.exit(1);
  }
  reached();
  process.stdout.write('SKIP: tests/reader-parity needs the parsers and corpora of the image agent-core-own-parsers (READERS_PARITY_DIR)\n');
  process.exit(0);
}

const ts = require(path.resolve(DIR, 'node_modules', 'typescript'));
const sass = require(path.resolve(DIR, 'node_modules', 'sass'));
const { specifiersOf } = require('../../stack/ui/tooling/ui-linkage.cjs');
const { tokenize } = require('../../stack/ui/tooling/ui-story-parameters.cjs');
const { blankSureComments } = require('../../stack/ui/tooling/ui-screen-walk.cjs');
const { createKeyer } = require('../../stack/ui-web/tooling/ui-web-shot-key.cjs');
const { parseConfig } = require('../../tooling/weakened-tests.cjs');
const { readTestFile, Unreadable } = require('../../tooling/weakened-tests-read.cjs');

const KNOWN_FILE = path.join(__dirname, '..', 'reader-parity-known.json');
const COMPARISONS = ['imports', 'comments', 'key-files', 'test-cases', 'entry-files'];
// The fewest cases a comparison may run on, about 1% under the measured count: the corpora are pinned by hash, so there is no noise, and a
// reader that starts to refuse more files fails here. Measured: imports 12303, tokenize 12294, blankSureComments 12303, key-files 626,
// test-cases 5403, entry-files 56.
const FLOORS = { imports: 12200, 'comments/tokenize': 12200, 'comments/blankSureComments': 12200, 'key-files': 620, 'test-cases': 5340, 'entry-files': 55 };

const found = new Map(COMPARISONS.map((c) => [c, new Set()]));
const compared = Object.fromEntries(Object.keys(FLOORS).map((k) => [k, 0]));
const differs = (comparison, id) => found.get(comparison).add(id);
const lower = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const posix = (p) => p.split(path.sep).join('/');
const made = [];
const tmp = (prefix) => {
  const dir = newTmp(prefix);
  made.push(dir);
  return dir;
};

function filesUnder(root, keep, out = []) {
  for (const e of fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => lower(a.name, b.name))) {
    const full = path.join(root, e.name);
    if (e.isDirectory()) filesUnder(full, keep, out);
    else if (e.isFile() && keep(e.name)) out.push(full);
  }
  return out;
}

// --- imports and comments ---------------------------------------------------------------------------------------------------------

// The TypeScript tests hold a few files as UTF-16, as their byte order mark says.
function decode(buffer) {
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return buffer.toString('utf16le', 2);
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return Buffer.from(buffer.subarray(2)).swap16().toString('utf16le');
  return buffer.toString('utf8').replace(/^\uFEFF/, '');
}

const KIND = { '.ts': ts.ScriptKind.TS, '.mts': ts.ScriptKind.TS, '.cts': ts.ScriptKind.TS, '.tsx': ts.ScriptKind.TSX, '.js': ts.ScriptKind.JS, '.mjs': ts.ScriptKind.JS, '.cjs': ts.ScriptKind.JS, '.jsx': ts.ScriptKind.JSX };

// The nodes in which `//` and `/*` are text: whatever stands outside them and reads so is a comment.
const TEXT_KINDS = new Set([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.RegularExpressionLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail, ts.SyntaxKind.JsxText]);
const LINE_END_RE = /[\n\r\u2028\u2029]/g;

// {names, comments: [[start, end)]} as the parser reads them.
function readByParser(sf, text) {
  const names = new Set();
  // {start: end} of every node of TEXT_KINDS
  const texts = new Map();
  const literal = (node) => node !== undefined && ts.isStringLiteralLike(node);
  const take = (node) => { if (literal(node)) names.add(node.text); };
  // A list of nodes still to read, not a recursion: a long chain of operators is nested too deep for the stack.
  const rest = [sf];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) take(node.moduleSpecifier);
    else if (ts.isExternalModuleReference(node)) take(node.expression);
    else if (ts.isImportTypeNode(node)) { if (ts.isLiteralTypeNode(node.argument)) take(node.argument.literal); }
    else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) take(node.arguments[0]);
    }
    // A text of JSX has no white space or comment before it: what looks like one is a part of it.
    if (TEXT_KINDS.has(node.kind) && node.end > node.pos) texts.set(node.kind === ts.SyntaxKind.JsxText ? node.pos : node.getStart(sf), node.end);
    ts.forEachChild(node, (child) => { rest.push(child); });
  };
  while (rest.length > 0) visit(rest.pop());

  const comments = [];
  const starts = [...texts.keys()].sort((a, b) => a - b);
  let k = 0;
  // The first line of a script may name its interpreter.
  for (let i = text.startsWith('#!') ? text.indexOf('\n') + 1 : 0; i < text.length;) {
    while (k < starts.length && starts[k] < i) k++;
    if (starts[k] === i) { i = texts.get(i); continue; }
    if (text[i] === '/' && text[i + 1] === '/') {
      LINE_END_RE.lastIndex = i;
      const m = LINE_END_RE.exec(text);
      comments.push([i, m === null ? text.length : m.index]);
      i = comments[comments.length - 1][1];
    } else if (text[i] === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      comments.push([i, end === -1 ? text.length : end + 2]);
      i = comments[comments.length - 1][1];
    } else i++;
  }
  return { names, comments };
}

// The end of a comment without the line end a reader may count into it.
const trimmed = (text, [from, to]) => `${from}-${from + text.slice(from, to).replace(/\s+$/, '').length}`;

function compareScripts(corpus) {
  const roots = ['tests/cases', 'src'].map((r) => path.join(corpus, ...r.split('/')));
  const files = roots.flatMap((r) => filesUnder(r, (name) => path.extname(name) in KIND));
  for (const file of files) {
    const id = posix(path.relative(corpus, file));
    const text = decode(fs.readFileSync(file));
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, KIND[path.extname(file)]);
    if (sf.parseDiagnostics.length > 0) continue;
    const { names, comments } = readByParser(sf, text);

    compared.imports++;
    const ours = new Set(specifiersOf(text));
    for (const name of names) if (!ours.has(name)) differs('imports', `${id} :: ${JSON.stringify(name)}`);

    const inComment = new Uint8Array(text.length);
    for (const [from, to] of comments) inComment.fill(1, from, to);

    compared['comments/blankSureComments']++;
    const blanked = blankSureComments(file, text);
    if (blanked.length !== text.length) differs('comments', `${id} :: blankSureComments changes the length`);
    else {
      for (let i = 0; i < text.length; i++) {
        // White space blanked into other white space (the indentation before a comment) loses nothing.
        if (blanked[i] !== text[i] && inComment[i] === 0 && /\S/.test(text[i])) { differs('comments', `${id} :: blankSureComments blanks what is no comment`); break; }
      }
    }

    const seen = [];
    // A refusal is an answer of its own: every reader of the tokens takes such a file for one it cannot read.
    try { tokenize(text, seen); } catch (e) {
      if (e.constructor.name !== 'Unreadable') throw e;
      continue;
    }
    compared['comments/tokenize']++;
    const real = new Set(comments.map((c) => trimmed(text, c)));
    const read = new Set(seen.map((c) => trimmed(text, c)));
    if ([...read].some((c) => !real.has(c))) differs('comments', `${id} :: tokenize reads a comment where there is none`);
    if ([...real].some((c) => !read.has(c))) differs('comments', `${id} :: tokenize misses a comment`);
  }
}

// --- the files in the picture key ------------------------------------------------------------------------------------------------

// The files of a HRX archive: {path: content}. A boundary `<===>` with no path opens a comment.
function unpack(text) {
  const out = new Map();
  const boundary = /^<(=+)>/.exec(text);
  if (boundary === null) return out;
  const marker = `<${boundary[1]}>`;
  const parts = text.split(new RegExp(`^${marker}(?: |(?=\\n)|$)`, 'm')).slice(1);
  for (let i = 0; i < parts.length; i++) {
    const at = parts[i].indexOf('\n');
    const name = (at === -1 ? parts[i] : parts[i].slice(0, at)).trim();
    if (name === '' || name.endsWith('/')) continue;
    let body = at === -1 ? '' : parts[i].slice(at + 1);
    // The line end before the next boundary belongs to the boundary.
    if (i < parts.length - 1) body = body.replace(/\n$/, '');
    out.set(name, body);
  }
  return out;
}

// The stylesheets of the spec folder, laid out as sass-spec runs it (every archive is the folder of its name): {path: content}, and
// for each the unit it was written in, the folder of its archive or its own.
function readSpec(spec) {
  const files = new Map();
  const units = new Map();
  const take = (rel, body, unit) => {
    // Sass reads no other file, and the expected outputs of the cases are the larger part of the corpus.
    if (!/\.(?:scss|sass|css)$/.test(rel) || /(?:^|\/)output[^/]*\.css$/.test(rel)) return;
    files.set(rel, body);
    units.set(rel, unit);
  };
  for (const file of filesUnder(spec, () => true)) {
    const rel = posix(path.relative(spec, file));
    if (!rel.endsWith('.hrx')) take(rel, fs.readFileSync(file, 'utf8'), path.posix.dirname(rel));
    else {
      const folder = rel.slice(0, -'.hrx'.length);
      for (const [name, body] of unpack(fs.readFileSync(file, 'utf8'))) take(`${folder}/${name}`, body, folder);
    }
  }
  return { files, units };
}

// Sass loads a file only for these, the name of an at-rule written with escapes included; a stylesheet without them has nothing to
// compare and is not compiled.
const LOADS_RE = /@(?:use|import|forward)\b|@[\w-]*\\|load-css/;

// The smallest project the key accepts: whatever stands in src/widgets enters a key only by reference.
const PROJECT = {
  'package.json': { name: 'app', devDependencies: { '@storybook/react-vite': '1', vite: '1' } },
  'package-lock.json': '{"lockfileVersion": 3}',
  '.claude/ui-web.json': { viewport: '800x600' },
  '.claude/ui-linkage.json': { components: ['src/widgets'] },
  '.storybook/main.ts': "const config = { stories: ['../src/**/*.stories.@(ts|tsx)'], framework: '@storybook/react-vite' };\nexport default config;\n",
  'src/widgets/unreferenced.scss': '.a{}\n',
};

const INPUT_RE = /(?:^|\/)input\.s[ac]ss$/;

// One project holds every case that loads a file, so one keyer reads it once.
function compareKeys(corpus) {
  const { files, units } = readSpec(path.join(corpus, 'spec'));
  const spec = tmp('reader-parity-spec');
  // An input that loads nothing is not compiled, and no other case names it: it is left out of the tree. Most files of the corpus are
  // such inputs, and writing them was time for nothing.
  for (const [rel, body] of files) if (!INPUT_RE.test(rel) || LOADS_RE.test(body)) put(spec, rel, body);
  const real = fs.realpathSync(spec);
  const loading = [];
  for (const [input, body] of [...files].sort((a, b) => lower(a[0], b[0]))) {
    if (!INPUT_RE.test(input) || !LOADS_RE.test(body)) continue;
    let loaded;
    try {
      const result = sass.compile(path.join(spec, ...input.split('/')), { logger: sass.Logger.silent });
      loaded = result.loadedUrls.filter((u) => u.protocol === 'file:').map((u) => posix(path.relative(real, fs.realpathSync(fileURLToPath(u)))));
    } catch (_) {
      // Most of these cases ask for an error: Sass loads nothing that could be compared.
      continue;
    }
    loaded = loaded.filter((f) => f !== input);
    if (loaded.length > 0) loading.push({ input, loaded });
  }

  const root = tmp('reader-parity-project');
  for (const [rel, content] of Object.entries(PROJECT)) put(root, rel, content);
  const widgets = path.join(root, 'src', 'widgets');
  // The whole unit of each case, so that the key meets the same neighbours as Sass.
  const wanted = new Set(loading.map((c) => units.get(c.input)));
  const written = new Set(loading.flatMap((c) => c.loaded));
  for (const [rel, body] of files) if (wanted.has(units.get(rel)) || written.has(rel)) put(widgets, rel, body);
  const cases = loading.map(({ input, loaded }) => {
    const story = `src/widgets/${path.posix.dirname(input)}/parity.stories.ts`;
    put(root, story, `import './${path.posix.basename(input)}';\n`);
    return { input, story, loaded };
  });
  cp.execFileSync('git', ['-C', root, 'init', '-q']);
  const keyer = createKeyer({ root, env: {}, versions: {} });
  let widened = 0;
  for (const { input, story, loaded } of cases) {
    const key = keyer.story(story, { storyId: 'a', width: 1 });
    // A key that holds the whole tree holds every loaded file: it misses nothing and shows nothing.
    if (key.whole !== null) widened++;
    else {
      compared['key-files']++;
      if (key.holds('src/widgets/unreferenced.scss')) throw new Error(`${input}: the key holds a file nothing names, so this comparison proves nothing`);
    }
    for (const f of loaded) if (!key.holds(`src/widgets/${f}`)) differs('key-files', `${input} :: ${f}`);
  }
  return widened;
}

// --- the cases of test files -------------------------------------------------------------------------------------------------------

// The file names that hold tests, as Jest takes them, and the type tests beside them.
const TEST_FILE_RE = /(?:\.(?:test|spec)(?:-d)?\.|\/__tests__\/[^/]*\.)[mc]?[jt]sx?$/;
// The defaults of the check, as a project without settings of its own has them.
const TEST_CONFIG = parseConfig('{"testFiles": ["**"]}');
const MODIFIERS = ['each', 'for', 'skip', 'only', 'todo', 'concurrent', 'sequential', 'serial', 'parallel', 'fails', 'failing', 'skipIf', 'runIf', 'fixme', 'fail', 'slow', 'shuffle'];
const assertionName = (name) => TEST_CONFIG.assertions.some((p) => (p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p));

// The dotted parts of a callee, through calls, member accesses and tagged tables; null when it does not start at a name.
function chain(e) {
  if (ts.isIdentifier(e)) return [e.text];
  if (ts.isPropertyAccessExpression(e)) {
    const parts = chain(e.expression);
    return parts && [...parts, e.name.text];
  }
  if (ts.isCallExpression(e) || ts.isNonNullExpression(e)) return chain(e.expression);
  if (ts.isTaggedTemplateExpression(e)) return chain(e.tag);
  return null;
}

// {suite, marks, modifiers} of a call of a test or suite function, or null.
function testCall(node) {
  const parts = chain(node.expression);
  if (parts === null) return null;
  let used = 0;
  let suite = false;
  for (let k = 1; k <= parts.length; k++) {
    const dotted = parts.slice(0, k).join('.');
    if (TEST_CONFIG.suiteCalls.includes(dotted)) { suite = true; used = k; } else if (TEST_CONFIG.testCalls.includes(dotted)) { suite = false; used = k; }
  }
  const modifiers = parts.slice(used);
  if (used === 0 || modifiers.some((m) => !MODIFIERS.includes(m) && !TEST_CONFIG.marks.includes(m))) return null;
  return { suite, modifiers, marks: [parts.slice(0, used).join('.'), ...modifiers].filter((m) => TEST_CONFIG.marks.includes(m)) };
}

function isAssertion(node) {
  const parts = [];
  let e = node.expression;
  while (ts.isPropertyAccessExpression(e)) {
    parts.unshift(e.name.text);
    e = e.expression;
  }
  if (ts.isIdentifier(e)) parts.unshift(e.text);
  const called = testCall(node);
  if (called !== null && called.marks.length > 0) return false;
  return parts.some(assertionName) || assertionName(parts.join('.'));
}

function assertionsIn(body) {
  let count = 0;
  const visit = (node) => {
    if (ts.isCallExpression(node) && isAssertion(node)) {
      // Calls on the result of a counted one belong to the same assertion.
      let inner = node.expression;
      while (ts.isPropertyAccessExpression(inner) || ts.isNonNullExpression(inner) || ts.isCallExpression(inner)) {
        if (ts.isCallExpression(inner) && isAssertion(inner)) break;
        inner = inner.expression;
      }
      if (!ts.isCallExpression(inner)) count++;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  return count;
}

// The marks named in the options objects among the arguments (as the check takes them): every key but one set to `false`.
function optionMarks(args) {
  return args.filter(ts.isObjectLiteralExpression).flatMap((object) => object.properties)
    .filter((p) => (ts.isPropertyAssignment(p) && p.initializer.kind !== ts.SyntaxKind.FalseKeyword) || ts.isShorthandPropertyAssignment(p))
    .map((p) => p.name.text)
    .filter((key) => TEST_CONFIG.marks.includes(key));
}

// These take an argument list of their own before the one that holds the name, so that inner call declares and marks nothing.
const TAKES_ARGUMENTS = new Set(['each', 'for', 'skipIf', 'runIf']);
const isFunction = (node) => ts.isArrowFunction(node) || ts.isFunctionExpression(node);

// The cases and suites of a parsed file with their marks, the marks of the file itself, and the lines on which a test call starts.
function casesByParser(sf) {
  const cases = [];
  const lines = new Set();
  const file = { marks: new Set() };
  const line = (node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  // `around` is what a marking statement here marks: the file, a compared case or suite, or null inside one that is not compared.
  const visit = (node, inCase, around) => {
    let inside = inCase;
    let marked = around;
    const called = ts.isCallExpression(node) ? testCall(node) : null;
    if (called !== null) {
      lines.add(line(node));
      const args = [...node.arguments];
      const [first, ...rest] = args;
      const functions = rest.filter(isFunction);
      const literal = first !== undefined && (ts.isStringLiteralLike(first) || ts.isTemplateExpression(first));
      const nameless = !literal && functions.length === 0;
      const callback = first !== undefined && isFunction(first);
      const curried = ts.isCallExpression(node.parent) && node.parent.expression === node && TAKES_ARGUMENTS.has(called.modifiers[called.modifiers.length - 1]);
      if (curried) {
        // The outer call is the one read.
      } else if (called.marks.length > 0 && (inCase || args.length === 0 || callback || nameless)) {
        // A marking statement declares nothing and marks what it stands in.
        if (around !== null) for (const mark of called.marks) around.marks.add(mark);
      } else if (args.length > 0 && !((nameless || callback) && called.modifiers.length > 0)) {
        marked = null;
        if (literal && functions.length > 0) {
          const name = first.getText(sf).slice(1, -1).replace(/\s+/g, ' ').trim();
          marked = { name, line: line(node), marks: new Set([...called.marks, ...optionMarks(args)]), assertions: called.suite ? null : assertionsIn(functions[functions.length - 1].body) };
          cases.push(marked);
        }
        if (!called.suite) inside = true;
      }
    }
    ts.forEachChild(node, (child) => visit(child, inside, marked));
  };
  visit(sf, false, file);
  return { cases, file, lines };
}

function compareTests(corpus) {
  for (const full of filesUnder(corpus, () => true)) {
    const id = posix(path.relative(corpus, full));
    if (!TEST_FILE_RE.test(`/${id}`)) continue;
    const bytes = fs.readFileSync(full);
    const sf = ts.createSourceFile(full, decode(bytes), ts.ScriptTarget.Latest, true, KIND[path.extname(full)]);
    if (sf.parseDiagnostics.length > 0) continue;
    let nodes;
    try { nodes = readTestFile(id, bytes, TEST_CONFIG); } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      differs('test-cases', `${id} :: the file is not read`);
      continue;
    }
    const { cases, file, lines } = casesByParser(sf);
    const declared = nodes.filter((n) => !n.file);
    const taken = new Set();
    const differ = (where, what) => differs('test-cases', `${id} :: ${where}: ${what}`);
    const compareMarks = (where, theirs, ours) => {
      for (const mark of theirs) if (!ours.has(mark)) differ(where, `the mark ${mark} is not read`);
      for (const mark of ours.keys()) if (!theirs.has(mark)) differ(where, `the mark ${mark} is read and is not there`);
    };
    const whole = nodes.find((n) => n.file);
    compareMarks('the file', file.marks, whole === undefined ? new Map() : whole.marks);
    for (const c of cases) {
      compared['test-cases']++;
      const ours = declared.find((n) => !taken.has(n) && n.line === c.line && n.name === c.name);
      if (ours === undefined) { differ(`line ${c.line}`, 'a case is not read'); continue; }
      taken.add(ours);
      compareMarks(`line ${c.line}`, c.marks, ours.marks);
      if (c.assertions !== null && ours.assertions !== c.assertions) differ(`line ${c.line}`, `${ours.assertions} assertions read, the parser has ${c.assertions}`);
    }
    for (const n of declared) if (!lines.has(n.line)) differ(`line ${n.line}`, 'a case is read where no test call stands');
  }
}

// --- the entry files of package manifests ------------------------------------------------------------------------------------------

const GO_PROJECT = '/Users/user/project/';
const PACKAGE_RE = /^(?:src\/)?node_modules\/((?:@[^/]+\/)?[^/]+)\//;
const SCRIPT_FILE_RE = /\.[mc]?[jt]sx?$/;

// The tests of a Go test file of esbuild: {name, files: {path: content}, entries}. The file is read as text, nothing of it runs.
function goTests(source) {
  return source.replace(/\r/g, '').split(/^func /m).slice(1).map((body) => {
    const files = {};
    for (const m of body.matchAll(/"(\/[^"\n]*)":\s*(`[^`]*`|"(?:[^"\\\n]|\\.)*")/g)) files[m[1]] = m[2][0] === '`' ? m[2].slice(1, -1) : JSON.parse(m[2]);
    const entries = /entryPaths:\s*\[\]string\{([^}]*)\}/.exec(body);
    return { name: /^(\w+)/.exec(body)[1], files, entries: entries === null ? [] : [...entries[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]) };
  });
}

// The files of a test relative to its project, or null when one stands outside it.
function projectFiles(test) {
  const files = {};
  for (const [full, body] of Object.entries(test.files)) {
    if (!full.startsWith(GO_PROJECT)) return null;
    const rel = path.posix.normalize(full.slice(GO_PROJECT.length));
    if (rel === '.' || rel.startsWith('..') || path.posix.isAbsolute(rel) || /[<>:"|?*\\]/.test(rel)) return null;
    files[rel] = body;
  }
  return files;
}

// The packages of a test as folders of the project that are imported by a relative path: the entry fields of a manifest apply then,
// `exports` does not.
function asFolders(files, packages) {
  const moved = {};
  for (const [rel, body] of Object.entries(files)) moved[rel.replace(/^(?:src\/)?node_modules\//, 'local/')] = body;
  for (const [rel, body] of Object.entries(moved)) {
    if (!SCRIPT_FILE_RE.test(rel)) continue;
    moved[rel] = body.replace(/((?:from\s*|import\s*\(?\s*|require\(\s*))(['"])([^'"\n]+)\2/g, (all, head, quote, spec) => {
      if (![...packages].some((name) => spec === name || spec.startsWith(`${name}/`))) return all;
      const to = path.posix.relative(path.posix.dirname(rel), `local/${spec}`);
      return `${head}${quote}${to.startsWith('.') ? to : `./${to}`}${quote}`;
    });
  }
  return moved;
}

// The packages of a test as packages of the repository, each with its name in its manifest.
function asWorkspace(files, packages) {
  const moved = {};
  for (const [rel, body] of Object.entries(files)) {
    const own = /^(?:src\/)?node_modules\/((?:@[^/]+\/)?[^/]+)\/package\.json$/.exec(rel);
    let text = body;
    // A manifest that does not parse stays as it is written.
    if (own !== null) try { text = JSON.stringify({ name: own[1], ...JSON.parse(body) }); } catch (_) { text = body; }
    moved[rel.replace(/^(?:src\/)?node_modules\//, 'packages/')] = text;
  }
  for (const name of packages) if (!(`packages/${name}/package.json` in moved)) moved[`packages/${name}/package.json`] = JSON.stringify({ name });
  return moved;
}

// The files esbuild loads for the entries, or null when it refuses the build.
async function loadedByEsbuild(esbuild, files, entries) {
  const root = fs.realpathSync(tmp('reader-parity-build'));
  for (const [rel, body] of Object.entries(files)) put(root, rel, body);
  try {
    const result = await esbuild.build({
      entryPoints: entries.map((e) => path.join(root, e)), absWorkingDir: root, outdir: path.join(root, 'zz-out'), write: false,
      bundle: true, metafile: true, logLevel: 'silent', format: 'esm', platform: 'browser', jsx: 'automatic', external: ['react/*'],
    });
    return Object.keys(result.metafile.inputs).filter((f) => !f.includes(':') && !f.startsWith('..') && fs.existsSync(path.join(root, f)));
  } catch (e) {
    if (!Array.isArray(e.errors)) throw e;
    return null;
  }
}

// One project per build, its files under a folder of components, where a file enters a key by reference alone; anywhere else it is in
// every key and nothing could be missed. Returns whether the key is narrow enough to compare.
function compareEntries(id, files, entries, loaded) {
  const root = tmp('reader-parity-manifest');
  for (const [rel, content] of Object.entries(PROJECT)) put(root, rel, content);
  for (const [rel, body] of Object.entries(files)) put(root, `src/widgets/${rel}`, body);
  put(root, 'src/widgets/zz-unreferenced.js', 'export default 1;\n');
  put(root, 'zz-story/parity.stories.ts', entries.map((e) => `import '../src/widgets/${e}';\n`).join(''));
  cp.execFileSync('git', ['-C', root, 'init', '-q']);
  const key = createKeyer({ root, env: {}, versions: {} }).story('zz-story/parity.stories.ts', { storyId: 'a', width: 1 });
  // A key that holds the whole tree, or the whole folder (a test that imports itself by its own name), misses nothing and shows nothing.
  if (key.whole !== null || key.holds('src/widgets/zz-unreferenced.js')) return false;
  compared['entry-files']++;
  for (const f of loaded) if (path.posix.basename(f) !== 'package.json' && !key.holds(`src/widgets/${f}`)) differs('entry-files', `${id} :: ${f}`);
  return true;
}

async function compareManifests(corpus) {
  const esbuild = require(path.resolve(DIR, 'node_modules', 'esbuild'));
  let widened = 0;
  const compare = (id, files, entries, loaded) => { if (!compareEntries(id, files, entries, loaded)) widened++; };
  for (const test of goTests(fs.readFileSync(path.join(corpus, 'internal', 'bundler_tests', 'bundler_packagejson_test.go'), 'utf8'))) {
    const files = projectFiles(test);
    if (files === null) continue;
    const entries = test.entries.map((e) => e.slice(GO_PROJECT.length));
    const packages = new Set(Object.keys(files).map((f) => PACKAGE_RE.exec(f)).filter((m) => m !== null).map((m) => m[1]));
    if (packages.size === 0) {
      const loaded = await loadedByEsbuild(esbuild, files, entries);
      if (loaded !== null) compare(`plain ${test.name}`, files, entries, loaded);
      continue;
    }
    const folders = asFolders(files, packages);
    const local = await loadedByEsbuild(esbuild, folders, entries);
    if (local !== null) compare(`folder ${test.name}`, folders, entries, local.filter((f) => !/(^|\/)node_modules\//.test(f)));
    // What esbuild loads from node_modules stands for the same files of a package of the repository.
    const installed = await loadedByEsbuild(esbuild, files, entries);
    if (installed === null) continue;
    const toPackages = (f) => f.replace(/^(?:src\/)?node_modules\//, 'packages/');
    compare(`workspace ${test.name}`, asWorkspace(files, packages), entries.map(toPackages), installed.map(toPackages));
  }
  await esbuild.stop();
  return widened;
}

// --- the watched files -----------------------------------------------------------------------------------------------------------

// The group of this test is selected by a change of any file of the repository that was loaded here (scripts/ci-test-groups/selection.map).
function checkWatched(loaded) {
  const map = fs.readFileSync(path.join(REPO, 'scripts', 'ci-test-groups', 'selection.map'), 'utf8');
  const patterns = map.split('\n').filter((l) => /^watch tests-readers\s/.test(l)).flatMap((l) => l.trim().split(/\s+/).slice(2));
  const matches = (file) => patterns.some((p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(file));
  check('the readers were loaded from the repository', loaded.length > 3, loaded.length);
  for (const file of loaded) check(`selection.map watches ${file} for tests-readers`, matches(file), 'add it to a "watch tests-readers" line');
}

// --- the list ----------------------------------------------------------------------------------------------------------------------

function checkList(ran) {
  const known = JSON.parse(fs.readFileSync(KNOWN_FILE, 'utf8'));
  const listed = new Map(COMPARISONS.map((c) => [c, new Set()]));
  for (const entry of known) {
    const ok = entry !== null && typeof entry === 'object' && listed.has(entry.comparison) && typeof entry.case === 'string' && typeof entry.reason === 'string' && entry.reason !== '';
    check('an entry of the list names a comparison, a case and a reason', ok, JSON.stringify(entry));
    if (!ok) continue;
    check(`the list names ${entry.comparison} ${entry.case} once`, !listed.get(entry.comparison).has(entry.case));
    listed.get(entry.comparison).add(entry.case);
  }
  // The comparisons of a half that did not report are left out: its failure stands above, and every entry would look stale.
  for (const comparison of COMPARISONS.filter((c) => ran.includes(c))) {
    for (const id of [...found.get(comparison)].sort(lower)) check(`${comparison}: a difference that is not in the list`, listed.get(comparison).has(id), id);
    for (const id of [...listed.get(comparison)].sort(lower)) check(`${comparison}: an entry of the list with no difference left`, found.get(comparison).has(id), id);
  }
}

// --- the parts ----------------------------------------------------------------------------------------------------------------

const HALVES = {
  scripts: {
    comparisons: ['imports', 'comments'],
    run: () => {
      compareScripts(path.resolve(DIR, 'typescript'));
      return {};
    },
  },
  sass: { comparisons: ['key-files'], run: () => ({ widened: compareKeys(path.resolve(DIR, 'sass-spec')) }) },
  tests: { comparisons: ['test-cases'], run: () => {
    compareTests(path.resolve(DIR, 'jest'));
    return {};
  } },
  manifests: { comparisons: ['entry-files'], run: async () => ({ widened: await compareManifests(path.resolve(DIR, 'esbuild')) }) },
};

// The child: compares one half and writes what it found.
async function runHalf(name) {
  const started = Date.now();
  const extra = await HALVES[name].run();
  const seconds = (Date.now() - started) / 1000;
  const loaded = Object.keys(require.cache).map((f) => posix(path.relative(REPO, f))).filter((f) => /^(?:stack|tooling)\//.test(f));
  const differences = Object.fromEntries(HALVES[name].comparisons.map((c) => [c, [...found.get(c)]]));
  process.stdout.write(`${JSON.stringify({ half: name, compared, differences, loaded, seconds, ...extra })}\n`);
  // Removing the trees takes tens of seconds, and the container of a CI job is thrown away whole.
  if (!process.env.CI) for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
  reached();
}

// {result} of the child, or {failure}: why there is none. A child that did not end well never counts, whatever it wrote.
function startHalf(name) {
  return new Promise((resolve) => {
    const child = cp.spawn(process.execPath, [__filename, name], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    const fail = (why) => resolve({ failure: `${why}\n${Buffer.concat(err).toString('utf8').trim().slice(-4000)}`.trim() });
    child.on('error', (e) => fail(`did not start: ${e.message}`));
    child.on('close', (status, signal) => {
      if (signal !== null) return fail(`was killed by ${signal}`);
      if (status !== 0) return fail(`exited ${status}`);
      const text = Buffer.concat(out).toString('utf8').trim();
      if (text === '') return fail('exited 0 and printed nothing');
      try {
        const result = JSON.parse(text);
        if (result.half !== name) return fail('printed no result of its half');
        return resolve({ result });
      } catch (e) {
        return fail(`printed a result that cannot be read: ${e.message}`);
      }
    });
  });
}

async function main() {
  const started = Date.now();
  const names = Object.keys(HALVES);
  const ended = await Promise.all(names.map(startHalf));
  const results = {};
  names.forEach((name, i) => {
    check(`the ${name} half ran to its end`, ended[i].failure === undefined, ended[i].failure);
    if (ended[i].failure === undefined) results[name] = ended[i].result;
  });
  const ran = [];
  const loaded = new Set();
  for (const [name, result] of Object.entries(results)) {
    for (const f of result.loaded) loaded.add(f);
    for (const comparison of HALVES[name].comparisons) {
      ran.push(comparison);
      for (const id of result.differences[comparison]) differs(comparison, id);
    }
    for (const key of Object.keys(compared)) compared[key] += result.compared[key];
  }

  const size = (c) => found.get(c).size;
  if (results.scripts) {
    process.stdout.write(`imports: ${compared.imports} script files, ${size('imports')} differences\n`);
    process.stdout.write(`comments: ${compared['comments/tokenize']} files read by tokenize, ${compared['comments/blankSureComments']} by blankSureComments, ${size('comments')} differences\n`);
  }
  if (results.sass) process.stdout.write(`key-files: ${compared['key-files']} Sass cases that load a file with a narrow key (${results.sass.widened} more with the whole tree in the key), ${size('key-files')} differences\n`);
  if (results.tests) process.stdout.write(`test-cases: ${compared['test-cases']} cases of the parser in the tests of Jest, ${size('test-cases')} differences\n`);
  if (results.manifests) process.stdout.write(`entry-files: ${compared['entry-files']} builds of the package.json tests of esbuild with a narrow key (${results.manifests.widened} more with the whole folder or tree), ${size('entry-files')} differences\n`);
  const seconds = (name) => (results[name] ? `${results[name].seconds.toFixed(1)} s` : 'none');
  process.stdout.write(`time: scripts ${seconds('scripts')}, Sass ${seconds('sass')}, tests ${seconds('tests')}, manifests ${seconds('manifests')}, all at once ${((Date.now() - started) / 1000).toFixed(1)} s\n`);
  // READERS_PARITY_WRITE=<file> writes what was found, to draft entries of the list from.
  if (process.env.READERS_PARITY_WRITE) {
    fs.writeFileSync(process.env.READERS_PARITY_WRITE, JSON.stringify(COMPARISONS.flatMap((c) => [...found.get(c)].sort(lower).map((id) => ({ comparison: c, case: id }))), null, 1));
  }

  for (const [name, floor] of Object.entries(FLOORS)) {
    if (ran.includes(name.split('/')[0])) check(`${name} compares at least ${floor} cases`, compared[name] >= floor, compared[name]);
  }
  if (ran.length === COMPARISONS.length) checkWatched([...loaded].sort(lower));
  checkList(ran);
  finish('the readers of scripts, styles, test files and package manifests agree with TypeScript, Sass and esbuild on their corpora, up to the listed differences');
}

const half = process.argv[2];
if (half === undefined) {
  main().catch((e) => {
    process.stderr.write(`ERROR: ${e.stack}\n`);
    process.exit(1);
  });
} else if (Object.prototype.hasOwnProperty.call(HALVES, half)) {
  runHalf(half).catch((e) => {
    process.stderr.write(`ERROR: ${e.stack}\n`);
    process.exit(1);
  });
} else throw new Error(`no half of the comparison is named ${JSON.stringify(half)}`);

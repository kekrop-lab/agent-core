// tests/lib/ui-web-embed-convert-scope-cases.cjs — the cases of tests/ui-web-embed.test.sh for the path scope of `ui-web-embed.cjs convert`
// (facts UI-WEB-320 to UI-WEB-328): `convert [--dry-run] [<path>...]` converts, marks and reports only the sample files under the paths, reads
// the palette and every sample in full, withholds the marks it would infer into a sample outside the scope and says so with
// `CONVERT-MARKS-OUT-OF-SCOPE`, and refuses a path that is empty, missing or outside the project root before anything is written. The
// fixture is a project of neutral elements in several trees. The command runs in process and the usage errors run through the real command
// line. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const { check, eq, tmp, put, run, finish, readText } = require('./ui-assert.cjs');
const fx = require('./ui-web-fixture.cjs');

const SCRIPT = path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-embed.cjs');
const embed = require(SCRIPT);
const { UsageError } = require(path.join(fx.repo, 'stack', 'ui', 'tooling', 'ui-linkage.cjs'));
const { ConfigError } = require(path.join(fx.repo, 'stack', 'ui-web', 'tooling', 'ui-web-config.cjs'));

const BTN_DIR = 'src/ui/base/controls/btn';
const TAG_DIR = 'src/ui/base/controls/tag';
const PA = 'src/ui/base/controls/pa';
const PAB = 'src/ui/base/controls/pab';
const NONE = 'src/ui/base/controls/none';
const CARD_DIR = 'src/ui/base/controls/card';
const CARD_SAMPLE = '<article data-ds="DS-CARD@1" class="card">\n  <button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n</article>\n';
const CARD_COPY = '<article data-ds="DS-CARD@1" class="card">\n    <button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n  </article>';
const sample = (dir) => `${dir}/design/samples/default.html`;

const BTN_MARKED = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-text="text-1">Go</button>\n';
const BTN_PLAIN = '<button data-ds="DS-BUTTON@1" class="btn" title="tip">Go</button>\n';
const TAG_PLAIN = '<span data-ds="DS-TAG@1" class="tag"></span>\n';
const btn = (label, attrs = '') => `<button data-ds="DS-BUTTON@1" class="btn" title="tip"${attrs}>${label}</button>`;
const tag = (label) => `<span data-ds="DS-TAG@1" class="tag">${label}</span>`;
const page = (id, cls, ...inner) => `<main data-ds="${id}@1" class="${cls}">\n  <p class="${cls}__row">row</p>\n${inner.map((x) => `  ${x}\n`).join('')}</main>\n`;
const SUMMARY = (e, c, u, a, dry = false) => `ui-web-embed: convert${dry ? ' --dry-run' : ''} ${e} elements marked, ${c} copies converted, ${u} unmatched, ${a} ambiguous`;
const at = (rel, n) => `${rel}:${n}`;

function passport(id, dir, lower) {
  return { level: 'base', id, version: 1, sizes: [], variants: [], states: [{ name: 'default', sample: sample(dir) }], events: [], textSlots: [], styles: [`${dir}/design/${lower}.css`] };
}

// A project of a button, a tag and two page trees (`pa` and `pab`, a name that starts with the other), each page holding copies given by
// `pages`; `btnSample` is the sample of the button, marked or not. `extra` replaces or adds files by repo-relative path.
function project({ btnSample = BTN_MARKED, pa = [btn('Add')], pab = [btn('Save')], extra = {}, card = false } = {}) {
  const root = tmp('ui-web-embed-scope');
  const els = [['DS-BUTTON', BTN_DIR, 'btn'], ['DS-TAG', TAG_DIR, 'tag'], ['DS-PAGE-A', PA, 'pa'], ['DS-PAGE-AB', PAB, 'pab']];
  // The card element (outside both trees) embeds a button copy in its own sample.
  if (card) els.push(['DS-CARD', CARD_DIR, 'card']);
  for (const [id, dir, lower] of els) {
    put(root, `${dir}/design/${lower}.json`, passport(id, dir, lower));
    put(root, `${dir}/design/${lower}.css`, `.${lower} { }\n`);
  }
  put(root, '.claude/ui-web.json', {});
  const files = {
    [sample(BTN_DIR)]: btnSample, [sample(TAG_DIR)]: TAG_PLAIN,
    [sample(PA)]: page('DS-PAGE-A', 'pa', ...pa), [sample(PAB)]: page('DS-PAGE-AB', 'pab', ...pab),
    [`${NONE}/readme.txt`]: 'no sample here\n',
  };
  if (card) files[sample(CARD_DIR)] = CARD_SAMPLE;
  for (const [rel, content] of Object.entries(Object.assign(files, extra))) put(root, rel, content);
  return root;
}

const read = (root, rel) => fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
function tree(root) {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = rel === '' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) walk(path.join(dir, e.name), p);
      else out.push(`${p}:${fs.statSync(path.join(dir, e.name)).mtimeMs}:${fs.readFileSync(path.join(dir, e.name)).toString('base64')}`);
    }
  };
  walk(root, '');
  return out.sort().join('\n');
}

// Runs `convert` in process as the command line does; `paths` are repo-relative and made absolute. Returns {code, lines, error}.
async function conv(root, paths = [], options = [], after = false) {
  try {
    const r = await embed.refresh(embed.parseArgs(['convert', '--root', root, ...(after ? [] : options), ...paths.map((p) => (path.isAbsolute(p) || p === '' ? p : path.join(root, ...p.split('/')))), ...(after ? options : [])]));
    return { code: r.code, lines: r.lines, error: null };
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) return { code: 2, lines: [], error: e.message };
    throw e;
  }
}
const sum = (r) => `${r.code} ${r.lines.join('|')}`;

(async () => {
  const PA_COPY = (n) => `CONVERT-COPY ${at(sample(PA), n)} DS-BUTTON default`;
  const PAB_COPY = (n) => `CONVERT-COPY ${at(sample(PAB), n)} DS-BUTTON default`;
  const PA_DONE = page('DS-PAGE-A', 'pa', btn('Add', ' data-ds-state="default" data-ds-text="text-1"'));
  const PAB_DONE = page('DS-PAGE-AB', 'pab', btn('Save', ' data-ds-state="default" data-ds-text="text-1"'));

  // ---- UI-WEB-320, UI-WEB-321, UI-WEB-324: a directory limits the run to the samples below it -----------------------------------------------
  {
    const root = project();
    const pab = read(root, sample(PAB));
    const r = await conv(root, [PA]);
    eq('UI-WEB-320 UI-WEB-324 convert with one tree prints the lines and the summary of that tree only', `0 ${PA_COPY(3)}|${SUMMARY(0, 1, 0, 0)}`, sum(r));
    eq('UI-WEB-320 the tree in the path is rewritten', PA_DONE, read(root, sample(PA)));
    eq('UI-WEB-320 UI-WEB-321 the other tree, whose name starts with the name of the path, is byte-identical (a directory holds whole path components)', pab, read(root, sample(PAB)));
    eq('UI-WEB-322 the sample of the element outside the scope is read and not written', BTN_MARKED, read(root, sample(BTN_DIR)));
    eq('UI-WEB-320 the other tree converted on its own afterwards gives its own lines', `0 ${PAB_COPY(3)}|${SUMMARY(0, 1, 0, 0)}`, sum(await conv(root, [PAB])));
    eq('UI-WEB-320 and is rewritten', PAB_DONE, read(root, sample(PAB)));
  }

  // ---- UI-WEB-320, UI-WEB-208: no path is the whole tree, as the root as a path --------------------------------------------------------------------
  {
    const a = project();
    const b = project();
    const all = await conv(a);
    eq('UI-WEB-320 with no path the whole project is converted: both trees are in the lines and the summary', `0 ${PA_COPY(3)}|${PAB_COPY(3)}|${SUMMARY(0, 2, 0, 0)}`, sum(all));
    eq('UI-WEB-320 UI-WEB-208 both trees are written', `${PA_DONE}${PAB_DONE}`, read(a, sample(PA)) + read(a, sample(PAB)));
    eq('UI-WEB-321 the project root itself is a valid path and holds every sample: the run is that of no path', sum(all), sum(await conv(b, [b])));
    eq('UI-WEB-321 and gives the same files', tree(a).replace(/:[0-9.]+:/g, ':'), tree(b).replace(/:[0-9.]+:/g, ':'));
  }

  // ---- UI-WEB-320, UI-WEB-324: --dry-run lists the scope and writes nothing --------------------------------------------------------------------------
  {
    const root = project();
    const before = tree(root);
    const dry = await conv(root, [PA], ['--dry-run']);
    eq('UI-WEB-320 UI-WEB-324 convert --dry-run with one tree lists that tree only and says --dry-run in the summary', `0 ${PA_COPY(3)}|${SUMMARY(0, 1, 0, 0, true)}`, sum(dry));
    eq('UI-WEB-320 the dry run writes nothing', before, tree(root));
    const real = await conv(root, [PA]);
    eq('UI-WEB-324 the numbers of the dry run are those of the real run with the same paths', sum(dry).replace(' --dry-run', ''), sum(real));
    const dry2 = await conv(project(), [PA], ['--dry-run'], true);
    eq('UI-WEB-320 the options and the paths come in any order', sum(dry), sum(dry2));
  }

  // ---- UI-WEB-321: a file, a path given twice, a path nested in another, the order, the spelling of the path ------------------------------------------
  {
    const once = await conv(project(), [PA]);
    const reference = sum(once);
    const rootRef = project();
    await conv(rootRef, [PA]);
    const spellings = [
      ['twice', [PA, PA]], ['nested', [PA, `${PA}/design`]], ['nested first', [`${PA}/design/samples`, PA]], ['the file itself', [sample(PA)]],
      ['the file and its tree', [sample(PA), PA]], ['a trailing separator', [`${PA}/`]], ['dot segments', [`${PA}/../pa/./design/..`]],
      ['a path with no sample beside it', [NONE, PA]],
    ];
    for (const [name, paths] of spellings) {
      const root = project();
      const r = await conv(root, paths);
      eq(`UI-WEB-321 ${name}: the output is that of the run with the tree once`, reference, sum(r));
      eq(`UI-WEB-321 ${name}: the files are those of the run with the tree once`, `${read(rootRef, sample(PA))}${read(rootRef, sample(PAB))}`, `${read(root, sample(PA))}${read(root, sample(PAB))}`);
    }
    const two = await conv(project(), [PAB, PA]);
    const two2 = await conv(project(), [PA, PAB]);
    eq('UI-WEB-321 the scope is the union of the paths whatever their order', `0 ${PA_COPY(3)}|${PAB_COPY(3)}|${SUMMARY(0, 2, 0, 0)}`, sum(two));
    eq('UI-WEB-321 the order of the paths changes nothing', sum(two), sum(two2));
    const file = project();
    await conv(file, [sample(PA)]);
    eq('UI-WEB-321 a path that names a file puts that file in the scope and no other', true, read(file, sample(PA)) === PA_DONE && read(file, sample(PAB)) === page('DS-PAGE-AB', 'pab', btn('Save')));
  }

  // ---- UI-WEB-321, UI-WEB-324: a path with no sample file under it is an empty scope ------------------------------------------------------------------
  {
    const root = project();
    const before = tree(root);
    for (const [name, p] of [['a directory with no sample', NONE], ['a file that is no sample', `${NONE}/readme.txt`], ['the samples folder of no entity', `${NONE}`]]) {
      eq(`UI-WEB-321 UI-WEB-324 ${name}: the summary has four zeros and the exit is 0`, `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root, [p])));
    }
    eq('UI-WEB-324 an empty scope in a dry run says --dry-run', `0 ${SUMMARY(0, 0, 0, 0, true)}`, sum(await conv(root, [NONE], ['--dry-run'])));
    eq('UI-WEB-321 an empty scope writes nothing', before, tree(root));
  }

  // ---- UI-WEB-323: the usage errors, decided before anything is written ----------------------------------------------------------------------------
  {
    const root = project();
    const before = tree(root);
    const cases = [
      ['a path that does not exist', [path.join(root, 'src/ui/base/controls/missing')], path.join(root, 'src/ui/base/controls/missing')],
      ['an empty path', [''], null],
      ['a path outside the project root', [path.join(root, '..')], path.join(root, '..')],
      ['a path that leaves the root and comes back by another name', [`${root}/../elsewhere`], `${root}/../elsewhere`],
    ];
    for (const [name, paths, named] of cases) {
      for (const opts of [[], ['--dry-run']]) {
        const r = await conv(root, [PA, ...paths], opts);
        eq(`UI-WEB-323 ${name}${opts.length > 0 ? ' with --dry-run' : ''}: exit 2 and no line`, '2 ', `${r.code} ${r.lines.join('|')}`);
        eq(`UI-WEB-323 ${name}${opts.length > 0 ? ' with --dry-run' : ''}: no file is written, whatever the other paths hold`, before, tree(root));
        if (named !== null) check(`UI-WEB-323 ${name}: the message names the path as it was given`, r.error.includes(JSON.stringify(named)), r.error);
      }
    }
    // The first bad path is the one named, in the order given.
    const first = await conv(root, [PA, 'src/ui/base/controls/missing-one', 'src/ui/base/controls/missing-two']);
    check('UI-WEB-323 the first bad path is the one the message names', first.error.includes('missing-one') && !first.error.includes('missing-two'), first.error);
    const out = path.join(root, '..');
    const outside = await conv(root, [path.join(root, 'src/ui/base/controls/missing-late'), out]);
    check('UI-WEB-323 a path outside the root is named before a later path that does not exist (the order given)', outside.error.includes('missing-late'), outside.error);
    // The real command line: exit 2 on the standard error, nothing on the standard output.
    for (const [name, args] of [['a missing path', [PA, 'nowhere']], ['an empty path', ['']], ['a path outside the root', ['..']]]) {
      const r = run(SCRIPT, ['convert', '--root', root, ...args], { cwd: root });
      eq(`UI-WEB-323 the command line, ${name}: exit 2, an empty standard output`, '2 true', `${r.status} ${r.stdout === ''}`);
      check(`UI-WEB-323 the command line, ${name}: the message starts with ui-web-embed and names the path`, r.stderr.startsWith('ui-web-embed: convert') && (args[args.length - 1] === '' ? r.stderr.includes('empty') : r.stderr.includes(JSON.stringify(args[args.length - 1]))), r.stderr);
    }
    eq('UI-WEB-323 the command line writes nothing on exit 2', before, tree(root));
    // The paths are resolved against the current directory, not against --root.
    const cli = run(SCRIPT, ['convert', '--root', root, 'controls/pa'], { cwd: path.join(root, 'src', 'ui', 'base') });
    eq('UI-WEB-321 a relative path is resolved against the current directory of the process', `0 ${PA_COPY(3)}|${SUMMARY(0, 1, 0, 0)}`, `${cli.status} ${cli.stdout.trimEnd().split('\n').join('|')}`);
    const against = run(SCRIPT, ['convert', '--root', root, 'pa'], { cwd: root });
    eq('UI-WEB-323 the same word, from the root, names nothing: exit 2', 2, against.status);
    // --only and an unknown option stay refused.
    const only = await conv(project(), [PA], ['--only', 'DS-BUTTON']);
    eq('UI-WEB-320 --only stays refused for convert, with paths too', 2, only.code);
    const unknown = run(SCRIPT, ['convert', '--root', root, '-x', PA], { cwd: root });
    eq('UI-WEB-320 a word that starts with - and is no option is an unknown option, never a path', '2 true', `${unknown.status} ${unknown.stderr.includes('unknown option -x')}`);
    const other = run(SCRIPT, ['refresh', '--root', root, PA], { cwd: root });
    eq('UI-WEB-320 the other commands take no path', 2, other.status);
  }

  // ---- UI-WEB-322, UI-WEB-324: findings outside the scope change neither the output nor the exit status -----------------------------------------------
  {
    const bad = [btn('Save', ' id="x"'), '<div data-ds="DS-BUTTON@1" class="btn"/>'];
    const loose = btn('Save', ' id="x"');
    const root = project({ pab: [loose] });
    const inside = await conv(root, [PA]);
    eq('UI-WEB-322 UI-WEB-324 an unmatched copy outside the scope is named in no line, counted in no number and leaves the exit at 0', `0 ${PA_COPY(3)}|${SUMMARY(0, 1, 0, 0)}`, sum(inside));
    const both = await conv(root, [PAB]);
    check('UI-WEB-324 the same copy is a finding of the run that has its tree in the scope', both.code === 1 && both.lines.some((l) => l.startsWith(`CONVERT-UNMATCHED ${at(sample(PAB), 3)} DS-BUTTON no state matches;`)) && both.lines[both.lines.length - 1] === SUMMARY(0, 0, 1, 0), sum(both));
    const root2 = project({ pab: [bad[1]] });
    const inside2 = await conv(root2, [PA]);
    eq('UI-WEB-322 UI-WEB-324 a file outside the scope that cannot be parsed gets no EMBED-UNPARSABLE line and no count', `0 ${PA_COPY(3)}|${SUMMARY(0, 1, 0, 0)}`, sum(inside2));
    const own2 = await conv(root2, [PAB]);
    eq('UI-WEB-324 the same file is EMBED-UNPARSABLE and one unmatched in the run that has it in the scope', `1 EMBED-UNPARSABLE ${sample(PAB)}|${SUMMARY(0, 0, 1, 0)}`, sum(own2));
  }

  // ---- UI-WEB-325, UI-WEB-326: the marks inferred for a sample outside the scope are withheld and the run says so ------------------------------------
  {
    const root = project({ btnSample: BTN_PLAIN });
    const before = tree(root);
    const notice = `CONVERT-MARKS-OUT-OF-SCOPE ${sample(BTN_DIR)} DS-BUTTON default`;
    const unmatched = `CONVERT-UNMATCHED ${at(sample(PA), 3)} DS-BUTTON no state matches; default first differs at line 3: text`;
    const r = await conv(root, [PA], ['--dry-run']);
    eq('UI-WEB-325 UI-WEB-326 the sample outside the scope gets no mark, the copy is unmatched and the notice names the sample, the element and the state, sorted with the others', `1 ${notice}|${unmatched}|${SUMMARY(0, 0, 1, 0, true)}`, sum(r));
    eq('UI-WEB-326 no CONVERT-MARK line of the withheld mark is printed', false, r.lines.some((l) => l.startsWith('CONVERT-MARK ')));
    eq('UI-WEB-326 the dry run prints the notice as a real run does and writes nothing', before, tree(root));
    const real = await conv(root, [PA]);
    eq('UI-WEB-326 the real run prints the same lines', sum(r).replace(' --dry-run', ''), sum(real));
    eq('UI-WEB-325 the sample outside the scope is not written and the file of the scope is not either', before, tree(root));
    // One line per sample however many copies there are, and the exit is that of the unmatched copies alone.
    const many = project({ btnSample: BTN_PLAIN, pa: [btn('Add'), btn('Again'), btn('More')] });
    const m = await conv(many, [PA]);
    eq('UI-WEB-326 one notice for the sample, however many copies of its element are unmatched; the numbers count the copies only', 1, m.lines.filter((l) => l.startsWith('CONVERT-MARKS-OUT-OF-SCOPE')).length);
    eq('UI-WEB-324 UI-WEB-326 the notice is counted in none of the numbers', SUMMARY(0, 0, 3, 0), m.lines[m.lines.length - 1]);
    // The notice is cleared by adding the path of the sample file.
    const cleared = await conv(root, [PA, sample(BTN_DIR)]);
    eq('UI-WEB-328 the notice is cleared by adding the path of the sample file: the mark is written and the copy converted, no notice', `0 ${PA_COPY(3)}|CONVERT-MARK ${at(sample(BTN_DIR), 1)} DS-BUTTON default text text-1|${SUMMARY(1, 1, 0, 0)}`, sum(cleared));
    eq('UI-WEB-325 the mark is in the sample that is in the scope', BTN_MARKED, read(root, sample(BTN_DIR)));
    eq('UI-WEB-328 a second run with the same paths changes no file and prints the same lines', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(root, [PA, sample(BTN_DIR)])));
    // A run with no path never prints it; one that has no unmatched copy of the element in the scope prints none either.
    const none = project({ btnSample: BTN_PLAIN });
    const full = await conv(none);
    eq('UI-WEB-326 a run with no path never prints the notice', false, full.lines.some((l) => l.startsWith('CONVERT-MARKS-OUT-OF-SCOPE')));
    eq('UI-WEB-326 and marks the sample, as before', 1, (read(none, sample(BTN_DIR)).match(/data-ds-text="text-1"/g) || []).length);
    const noCopy = project({ btnSample: BTN_PLAIN, pab: [] });
    eq('UI-WEB-326 a scope with no copy of the element prints no notice, though the sample was withheld: all zeros, exit 0', `0 ${SUMMARY(0, 0, 0, 0)}`, sum(await conv(noCopy, [PAB])));
    // An ambiguity of the sample outside the scope is no finding and the notice stands for it.
    const amb = project({ extra: { [sample(PAB)]: page('DS-PAGE-AB', 'pab', tag('x')) }, pa: [tag('y')] });
    const ar = await conv(amb, [PA]);
    eq('UI-WEB-325 UI-WEB-326 an inference that finds the sample outside the scope ambiguous is neither printed nor in effect; the notice is printed', `1 CONVERT-MARKS-OUT-OF-SCOPE ${sample(TAG_DIR)} DS-TAG default|CONVERT-UNMATCHED ${at(sample(PA), 3)} DS-TAG no state matches; default first differs at line 3: text|${SUMMARY(0, 0, 1, 0)}`, sum(ar));
    const own = await conv(amb, [PA, sample(TAG_DIR)]);
    eq('UI-WEB-325 with the sample in the scope the ambiguity is a finding and the copy is unmatched for it', `1 CONVERT-AMBIGUOUS ${at(sample(TAG_DIR), 1)} DS-TAG default empty element holds text|CONVERT-UNMATCHED ${at(sample(PA), 3)} DS-TAG marks of DS-TAG ambiguous|${SUMMARY(0, 0, 1, 1)}`, sum(own));
  }

  // ---- UI-WEB-320, UI-WEB-322: a copy nested in a copy, and the copies of a file outside the scope ----------------------------------------------------
  {
    const root = project({ card: true, pa: [CARD_COPY], pab: [CARD_COPY] });
    const pab = read(root, sample(PAB));
    const before = tree(root);
    // The sample of the card holds a copy of its own: left outside the scope it stays a copy, so an instance of the card would read a sample
    // `check` refuses, and the card copy is not converted (UI-WEB-585).
    const alone = await conv(root, [PA], ['--dry-run']);
    eq('UI-WEB-585 UI-WEB-587 a card whose sample keeps a copy outside the scope stays a copy, the button in it converted', `1 ${PA_COPY(4)}|CONVERT-UNMATCHED ${at(sample(PA), 3)} DS-CARD check: EMBED-SOURCE-UNPARSABLE line 3 DS-CARD|${SUMMARY(0, 1, 1, 0, true)}`, sum(alone));
    const scope = [PA, sample(CARD_DIR)];
    const dry = await conv(root, scope, ['--dry-run']);
    eq('UI-WEB-320 UI-WEB-322 a scoped file whose copy nests another copy has both converted, inner first, and only the lines of the scope are printed', `0 CONVERT-COPY ${at(sample(CARD_DIR), 2)} DS-BUTTON default|CONVERT-COPY ${at(sample(PA), 3)} DS-CARD default|${PA_COPY(4)}|${SUMMARY(0, 3, 0, 0, true)}`, sum(dry));
    eq('UI-WEB-320 the dry run writes nothing', before, tree(root));
    const r = await conv(root, scope);
    eq('UI-WEB-320 the real run prints the same lines', sum(dry).replace(' --dry-run', ''), sum(r));
    const inner = '<button data-ds="DS-BUTTON@1" class="btn" title="tip" data-ds-state="default">Go</button>';
    eq('UI-WEB-320 the outer and the inner copy are both instances in the file of the scope', page('DS-PAGE-A', 'pa', `<article data-ds="DS-CARD@1" class="card" data-ds-state="default">\n    ${inner}\n  </article>`), read(root, sample(PA)));
    eq('UI-WEB-322 the file outside the scope, whose copies are converted in memory for the judgement, is byte-identical', pab, read(root, sample(PAB)));
  }

  // ---- UI-WEB-327, UI-WEB-328: the text the layer gives the Designer ----------------------------------------------------------------------------------
  {
    const style = readText(path.join(fx.repo, 'stack', 'ui-web', 'style.md'));
    const section = style.slice(style.indexOf('<!-- id: embedded -->'), style.indexOf('<!-- id: baselines -->'));
    check('UI-WEB-327 the text gives the form `convert [--dry-run] [<path>...]` and says the run is limited to the sample files under the paths, files or directories', /convert \[--dry-run\] \[<path>\.\.\.\]/.test(section) && /files? or director/.test(section) && /sample files under/.test(section));
    check('UI-WEB-327 the text says the palette and every sample are still read in full, the trees left out are never written, and a path that does not exist or lies outside the project root is a usage error that writes nothing', /read in full/.test(section) && /never written/.test(section) && /does not exist or lies outside the project root/.test(section) && /writes nothing/.test(section));
    check('UI-WEB-327 the text says that "once per project" may be one run per tree', /one run per tree/.test(section));
    check('UI-WEB-328 the text says CONVERT-MARKS-OUT-OF-SCOPE is a notice and no finding and how it is cleared: the path of the sample file added to the paths', /CONVERT-MARKS-OUT-OF-SCOPE <file> <ID> <state>/.test(section) && /no finding/.test(section) && /the path of that sample file added to the paths/.test(section));
    check('UI-WEB-328 the text says a second run with the same paths changes nothing and that its numbers count only the files of the scope', /second run with the same paths/.test(section) && /count only the files of the scope/.test(section) && /only by a run that includes them/.test(section));
  }

  finish('ui-web-embed convert path scope (one tree rewritten and the other byte-identical, --dry-run, files and directories, duplicates and nesting, empty scope, usage errors before any write, findings outside the scope, withheld marks and their notice, the text the Designer reads)');
})().catch((e) => { process.stderr.write(`${e && e.stack ? e.stack : e}\n`); process.exit(1); });

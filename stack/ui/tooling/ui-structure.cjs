#!/usr/bin/env node
// ui-structure.cjs — the structure checks of the shared `stack/ui` layer (the UI-SCK facts).
//
// Owns: the verdicts about how the UI entities are put together: a base element uses no palette entity, a block uses
// only base elements and blocks, a screen and a layout use only blocks and layout containers, a screen embeds no
// screen, the "built from" of a passport equals what its template uses, code has a `design/` subfolder (the merge
// gate), a block that is only a base element plus part elements (`base-pair`), a base element whose ID has a
// listed domain word as a segment of its ID, of an own variant name or of an own state name (`domain-word`), a component
// below a `_support/` folder of a group or a domain whose template uses a base element, a block, a screen or a layout
// (`support-palette`; an unreadable `_support/` template is a `template` finding), a sentence that stands twice in the
// `note` of one passport (`repeated-note`: a line by default, a finding under `failRepeatedNotes`), and at the release
// checkpoint a designed entity with no code that an implemented screen reaches fails.
//
// Deliberately NOT here: reading a template (ui-composition.cjs is the one reader), finding an entity
// (ui-entities.cjs), the paint-versus-layout rule of a stylesheet and the folder rules (the platform layers' lints),
// and any CI wiring (ci/ui-structure.yml). It reads the one optional config file `.claude/ui-structure.json`
// (UI-SCK-22) and writes nothing.
//
// Node core only (no third-party dependency), no build step. Run from the repository root or the application root:
//   node ui-structure.cjs check [--root <dir>] [--release]
// Output: one stdout line per finding, `<entity path>: [ui-structure/<rule>] <message>` (the path of the component file
// for `support-palette` and for a `template` finding of a `_support/` component), sorted, then the lines
// `repeated note: <entity path>: <message>` (no findings), sorted, then with --release
// the lines `designed, not implemented: <entity path>`, then the last line `ui-structure: OK` or
// `ui-structure: <n> findings`.
// Exit: 0 no finding; 1 at least one finding; 2 usage error (an unknown command or option, a --root that is not a
// directory, a config file that UI-SCK-22 or UI-SCK-24 rejects, a directory of the old layout under the root,
// UI-ENT-6, a broken or doubled composition adapter, or no adapter while an entity has code, UI-SCK-37 to UI-SCK-39:
// the message on stderr, nothing on stdout).

'use strict';

const fs = require('fs');
const path = require('path');
const entities = require('./ui-entities.cjs');
const composition = require('./ui-composition.cjs');
const uiRoot = require('./ui-root.cjs');

const { UsageError, cmp, isFile } = entities;

// The platform layers to select when none supplies a composition adapter. Used by that one message only, never by the
// recognition; a test of the source repository holds it equal to the layers that declare `compositionAdapter`.
const PLATFORM_LAYERS = ['stack/angular', 'stack/react', 'stack/ui-react-native'];

// ---------------------------------------------------------------------------
// Code (UI-SCK-13)
// ---------------------------------------------------------------------------

const CODE_EXT_RE = /\.(?:ts|tsx|js|jsx|html)$/;
const NOT_CODE_RE = /\.(?:spec|test|stories)\.|\.d\.ts$/;

// True when the entity folder holds a source file outside its `design/` subfolder that is no test, story or
// declaration file, at any depth.
function hasCode(root, folder) {
  const visit = (rel) => {
    let list;
    try { list = fs.readdirSync(path.join(root, ...rel.split('/')), { withFileTypes: true }); } catch (_) { return false; }
    for (const e of list) {
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || (rel === folder && e.name === 'design')) continue;
        if (visit(`${rel}/${e.name}`)) return true;
      } else if (e.isFile() && CODE_EXT_RE.test(e.name) && !NOT_CODE_RE.test(e.name)) return true;
    }
    return false;
  };
  return visit(folder);
}

// The folders below the root whose path is one of the five entity shapes (found by the path alone), without
// `node_modules` and `.git`.
function shapedFolders(root) {
  const found = [];
  const visit = (rel) => {
    let list;
    try { list = fs.readdirSync(path.join(root, ...(rel === '' ? [] : rel.split('/'))), { withFileTypes: true }); } catch (_) { return; }
    for (const e of list) {
      if (!e.isDirectory() || e.name === 'node_modules' || e.name === '.git') continue;
      const child = rel === '' ? e.name : `${rel}/${e.name}`;
      if (entities.levelOfPath(child).level !== null) found.push(child);
      visit(child);
    }
  };
  visit('');
  return found.sort(cmp);
}

// ---------------------------------------------------------------------------
// The config (UI-SCK-22)
// ---------------------------------------------------------------------------

const CONFIG_FILE = '.claude/ui-structure.json';
const CONFIG_KEYS = ['partElements', 'domainWords', 'failRepeatedNotes'];

// Returns {partElements: [unique IDs], domainWords: [words, unique ignoring case, first spelling kept], failRepeatedNotes: boolean};
// an absent file is all defaults, anything the file gets wrong is a UsageError
// naming the key, so a typo in the file never switches the rule off silently.
function readConfig(root) {
  const file = uiRoot.configFile(root, CONFIG_FILE);
  const config = { partElements: [], domainWords: [], failRepeatedNotes: false };
  if (!isFile(file)) return config;
  let spec;
  try { spec = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch (e) {
    throw new UsageError(`${CONFIG_FILE} cannot be read as JSON: ${e.message}`);
  }
  if (spec === null || typeof spec !== 'object' || Array.isArray(spec)) throw new UsageError(`${CONFIG_FILE} must be a JSON object`);
  for (const key of Object.keys(spec)) {
    if (!CONFIG_KEYS.includes(key)) throw new UsageError(`${CONFIG_FILE}: unknown key ${key} (known: ${CONFIG_KEYS.join(', ')})`);
  }
  if ('partElements' in spec) {
    const list = spec.partElements;
    if (!Array.isArray(list)) throw new UsageError(`${CONFIG_FILE}: partElements must be an array of palette element IDs`);
    for (const id of list) {
      if (typeof id !== 'string' || !entities.ID_RE.test(id)) throw new UsageError(`${CONFIG_FILE}: partElements entry ${JSON.stringify(id)} must match DS-[A-Z0-9]+(-[A-Z0-9]+)*`);
    }
    config.partElements = [...new Set(list)];
  }
  if ('domainWords' in spec) {
    const list = spec.domainWords;
    if (!Array.isArray(list)) throw new UsageError(`${CONFIG_FILE}: domainWords must be an array of words`);
    const seen = new Set();
    for (const w of list) {
      // UI-SCK-25: only an entry that can equal one whole ID segment is valid, so a typo never switches the rule off
      if (typeof w !== 'string' || !/^[A-Za-z0-9]+$/.test(w)) throw new UsageError(`${CONFIG_FILE}: domainWords: invalid word ${JSON.stringify(w)}`);
      if (!seen.has(w.toUpperCase())) { seen.add(w.toUpperCase()); config.domainWords.push(w); }
    }
  }
  if ('failRepeatedNotes' in spec) {
    if (typeof spec.failRepeatedNotes !== 'boolean') throw new UsageError(`${CONFIG_FILE}: failRepeatedNotes must be true or false`);
    config.failRepeatedNotes = spec.failRepeatedNotes;
  }
  return config;
}

// ---------------------------------------------------------------------------
// Repeated sentences of a note (UI-SCK-46, UI-SCK-47)
// ---------------------------------------------------------------------------

const MIN_SENTENCE = 40;
const SHOWN_SENTENCE = 80;
const ABBREVIATIONS = new Set(['etc', 'vs', 'cf', 'approx', 'no', 'fig', 'mr', 'mrs', 'dr', 'incl']);
// opening mark -> closing mark
const PAIRS = new Map([['(', ')'], ['[', ']'], ['{', '}'], ['"', '"'], ['\u201C', '\u201D'], ['\u00AB', '\u00BB'], ['`', '`'], ["'", "'"], ['\u2018', '\u2019']]);
// The single quotes double as apostrophes, so they open and close only where an apostrophe does not stand.
const SINGLE_OPEN = new Set(["'", '\u2018']);
const SINGLE_CLOSE = new Set(["'", '\u2019']);

// True when the `.`, `?` or `!` at `i`, which stands outside every bracket and quote, ends a sentence. Every doubt
// answers no: two sentences joined can only miss a repeat, a sentence cut in two could report one that is none.
function endsSentence(text, i) {
  if (i + 1 === text.length) return true;
  if (!/\s/.test(text[i + 1])) return false;
  let next = i + 1;
  while (next < text.length && /\s/.test(text[next])) next++;
  if (next === text.length) return true;
  if (/^[\p{Ll}\p{Nd}]/u.test(text.slice(next, next + 2))) return false;
  if (text[i] !== '.') return true;
  let from = i;
  while (from > 0 && /[\p{L}\p{N}.]/u.test(text[from - 1])) from--;
  const word = text.slice(from, i);
  return !(/^\p{L}$/u.test(word) || word.includes('.') || ABBREVIATIONS.has(word.toLowerCase()));
}

function sentencesOf(note) {
  const out = [];
  const open = []; // the closing marks still awaited, innermost last
  let start = 0;
  for (let i = 0; i < note.length; i++) {
    const c = note[i];
    if (c === open[open.length - 1] && !(SINGLE_CLOSE.has(c) && /^\p{L}/u.test(note.slice(i + 1, i + 3)))) open.pop();
    else if (PAIRS.has(c) && (!SINGLE_OPEN.has(c) || i === 0 || /[\s([{]/.test(note[i - 1]))) open.push(PAIRS.get(c));
    else if (open.length === 0 && (c === '.' || c === '?' || c === '!') && endsSentence(note, i)) {
      out.push(note.slice(start, i + 1));
      start = i + 1;
    }
  }
  out.push(note.slice(start));
  return out;
}

// The different sentences of at least 40 characters that stand more than once in `note`, white space collapsed, in the
// order of their first place.
function repeatedSentences(note) {
  const count = new Map();
  for (const raw of sentencesOf(note)) {
    const sentence = raw.replace(/\s+/g, ' ').trim();
    if ([...sentence].length >= MIN_SENTENCE) count.set(sentence, (count.get(sentence) || 0) + 1);
  }
  return [...count].filter(([, n]) => n > 1).map(([sentence]) => sentence);
}

// UI-SCK-48: the one message of a passport.
function repeatedNoteMessage(repeated) {
  // a quoted rule marker would make a line that is no finding count as one (UI-SCK-48)
  const sentence = repeated[0].split('[ui-structure/').join('(ui-structure/');
  const first = [...sentence];
  const shown = first.length > SHOWN_SENTENCE ? `${first.slice(0, SHOWN_SENTENCE).join('')}...` : sentence;
  return `its note repeats sentences (${repeated.length}), the first: "${shown}"`;
}

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------

const at = (u) => `at ${u.file}:${u.line}`;
const ids = (list) => [...list].sort(cmp).join(', ');

// Returns {findings: [{path, rule, message}], notes: [{path, message}], designed: [path]}; `notes` fail nothing.
function runChecks(root, options) {
  const config = readConfig(root);
  const { entities: all, problems, support } = composition.compose(root);
  // UI-SCK-39: with no adapter no template is read, so code that cannot be judged is refused; a designed entity needs none.
  if (!composition.hasAdapter() && all.some((x) => hasCode(root, x.entity.path))) {
    throw new UsageError(`no layer supplies a composition adapter, so no template can be read; select a platform layer: ${PLATFORM_LAYERS.slice(0, -1).join(', ')} or ${PLATFORM_LAYERS[PLATFORM_LAYERS.length - 1]}`);
  }
  const findings = [];
  const notes = [];
  const add = (p, rule, message) => findings.push({ path: p, rule, message });

  // An entity with a problem is judged by the rule `entity` alone: its template set or passport set is not known.
  const broken = new Set();
  for (const p of problems) {
    const entityPath = path.posix.dirname(path.posix.dirname(p.path));
    broken.add(entityPath);
    add(entityPath, 'entity', `${p.code}: ${p.reason}`);
  }
  // UI-SCK-24: a part ID that names no base element or block is a typo, and a typo must not switch the rule off
  const known = new Set(all.map((x) => x.entity).filter((e) => (e.level === 'base' || e.level === 'block') && e.id !== null && e.id !== undefined).map((e) => e.id));
  const unknown = config.partElements.filter((id) => !known.has(id));
  if (unknown.length > 0) throw new UsageError(unknown.map((id) => `${CONFIG_FILE}: partElements: unknown palette element ${id}`).join('\n'));
  const judged = all.filter((x) => !broken.has(x.entity.path));
  const ents = judged.map((x) => x.entity);
  const coded = new Map(ents.map((e) => [e.path, hasCode(root, e.path)]));

  // UI-SCK-46, UI-SCK-48: the note as this passport writes it, never resolved through `extends`
  for (const e of ents) {
    if (typeof e.data.note !== 'string') continue;
    const repeated = repeatedSentences(e.data.note);
    if (repeated.length === 0) continue;
    if (config.failRepeatedNotes) add(e.path, 'repeated-note', repeatedNoteMessage(repeated));
    else notes.push({ path: e.path, message: repeatedNoteMessage(repeated) });
  }

  for (const { entity: e, composition: c } of judged) {
    for (const u of c.unreadable) add(e.path, 'template', `cannot be read: ${u.reason} ${at(u)}`);

    if (e.level === 'base') {
      // UI-SCK-9: the internal markup of a base element is free, only a use of a palette entity is not
      for (const u of c.uses) {
        if (u.level === 'base' || u.level === 'block') add(e.path, 'base-palette', `uses the palette entity ${u.id !== null ? u.id : u.path} (${u.path}) ${at(u)}`);
      }
    } else if (e.level === 'screen' || e.level === 'layout') {
      // UI-SCK-10, UI-SCK-11: a screen's use of a screen is `nested-screen`'s, a layout's slot is allowed
      for (const u of c.uses) {
        const wrong = u.level === 'base' || u.level === 'layout' || (e.level === 'layout' && u.level === 'screen');
        if (wrong) add(e.path, 'composition', `uses the ${u.level} ${u.path}, not a block, ${at(u)}`);
        if (e.level === 'screen' && u.level === 'screen') add(e.path, 'nested-screen', `embeds the screen ${u.path} ${at(u)}`);
      }
      for (const f of c.foreign) add(e.path, 'composition', `element ${f.name} is neither a block nor a layout container, ${at(f)}`);
      if (e.level === 'screen') for (const s of c.slots) add(e.path, 'nested-screen', `has a slot, a screen embeds no screen, ${at(s)}`);
    } else if (e.level === 'block') {
      // UI-SCK-19: the layout markup of a block is free, so a foreign element is not reported
      for (const u of c.uses) {
        if (u.level === 'screen' || u.level === 'layout') add(e.path, 'composition', `uses the ${u.level} ${u.path}, not a base element or a block, ${at(u)}`);
      }
    }

    // UI-SCK-12: the passport set against the template set. An entity with no code has no template to match: it is
    // designed, not implemented, and is the release checkpoint's to judge, not this rule's.
    if ((e.level === 'block' || e.level === 'screen' || e.level === 'layout') && c.unreadable.length === 0 && coded.get(e.path)) {
      const used = new Set(c.uses.filter((u) => u.id !== null).map((u) => u.id));
      // the passport's slots of a layout are in `entity.data`, the record's `slots` are template places (UI-SCK-20)
      const listed = new Set(e.level === 'layout' ? e.data.slots.flatMap((s) => s.blocks) : e.builtFrom);
      const missing = [...used].filter((x) => !listed.has(x));
      const extra = [...listed].filter((x) => !used.has(x));
      if (missing.length > 0 || extra.length > 0) {
        const parts = [];
        if (missing.length > 0) parts.push(`missing ${ids(missing)}`);
        if (extra.length > 0) parts.push(`extra ${ids(extra)}`);
        add(e.path, 'built-from', `builtFrom differs from the template: ${parts.join('; ')}`);
      }
    }
  }

  // UI-SCK-30, UI-SCK-31: a `_support/` component is no entity, so nothing else reads its template; a palette entity it
  // draws would be missing from `built-from` and `base-palette` with a green run. Judged on every run, whatever the
  // problems of the discovery, and by the path of the component file.
  for (const { file, composition: c } of support) {
    for (const u of c.unreadable) add(file, 'template', `cannot be read: ${u.reason} ${at(u)}`);
    for (const u of c.uses) {
      add(file, 'support-palette', `draws the ${u.level} ${u.id !== null ? u.id : u.path} ${at(u)}; make the component a block or a base element in its own folder, or draw the markup in the template of its user`);
    }
  }

  // UI-SCK-21, UI-SCK-23: a block of one base element and part elements only, when no one else uses that base element
  if (config.partElements.length > 0) {
    const parts = new Set(config.partElements);
    const baseById = new Map(ents.filter((e) => e.level === 'base' && e.id).map((e) => [e.id, e]));
    for (const b of ents) {
      if (b.level !== 'block' || typeof b.singleUserBase === 'string') continue;
      const rest = b.builtFrom.filter((id) => !parts.has(id));
      if (rest.length !== 1 || rest.length === b.builtFrom.length || !baseById.has(rest[0])) continue;
      const base = baseById.get(rest[0]);
      const used = ents.some((o) => o !== b && (o.level === 'layout' ? o.data.slots.some((s) => s.blocks.includes(base.id)) : (o.level === 'block' || o.level === 'screen') && o.builtFrom.includes(base.id)));
      if (used) continue;
      add(b.path, 'base-pair', `is built only from the base element ${base.path} and the part elements ${ids(b.builtFrom.filter((id) => parts.has(id)))}; merge them into one base element that draws its own parts (UI-STR-2)`);
    }
  }

  // UI-SCK-26, UI-SCK-27, UI-SCK-28: a base element is named by what it is, and its variants and states by their look;
  // a listed domain word as a whole segment of its ID, of an own variant name or of an own state name is a finding.
  // `own` is the passport as written, so a name taken over through `extends` is judged at the element that declares it.
  if (config.domainWords.length > 0) {
    const hasWord = (name, w) => name.toUpperCase().split('-').includes(w.toUpperCase());
    for (const b of ents) {
      if (b.level !== 'base') continue;
      if (typeof b.id === 'string') {
        for (const w of config.domainWords) {
          if (hasWord(b.id, w)) add(b.path, 'domain-word', `its ID ${b.id} has the domain word ${w}; a base element is named by what it is, not by a product domain (UI-DSG-39)`);
        }
      }
      const names = [['variant', b.own.variants], ['state', b.own.states.map((s) => s.name)]];
      for (const [kind, list] of names) {
        for (const name of list) {
          for (const w of config.domainWords) {
            if (hasWord(name, w)) add(b.path, 'domain-word', `its ${kind} ${name} has the domain word ${w}; a variant or a state is named by its look (UI-STR-13)`);
          }
        }
      }
    }
  }

  // UI-SCK-13: the merge gate, on every run
  for (const folder of shapedFolders(root)) {
    const name = path.posix.basename(folder);
    if (isFile(path.join(root, ...folder.split('/'), 'design', `${name}.json`))) continue;
    if (hasCode(root, folder)) add(folder, 'design-first', `has code and no design/${name}.json`);
  }

  // UI-SCK-14: the release checkpoint
  const designed = [];
  if (options.release) {
    const byId = new Map();
    const layouts = new Map();
    for (const e of ents) {
      if (e.id !== null && e.id !== undefined) byId.set(e.id, e);
      if (e.level === 'layout') layouts.set(e.name, e);
    }
    const refs = (e) => {
      if (e.level === 'screen') return [...(layouts.has(e.layout) ? [layouts.get(e.layout)] : []), ...e.builtFrom.map((i) => byId.get(i)).filter(Boolean)];
      if (e.level === 'block') return e.builtFrom.map((i) => byId.get(i)).filter(Boolean);
      if (e.level === 'layout') return e.data.slots.flatMap((s) => s.blocks).map((i) => byId.get(i)).filter(Boolean);
      return [];
    };
    const reachedFrom = new Map(); // entity path -> the first screen with code, in byte order, that reaches it
    for (const screen of ents) {
      if (screen.level !== 'screen' || !coded.get(screen.path)) continue;
      const seen = new Set([screen.path]);
      const todo = [screen];
      while (todo.length > 0) {
        for (const r of refs(todo.pop())) {
          if (seen.has(r.path)) continue;
          seen.add(r.path);
          if (!reachedFrom.has(r.path)) reachedFrom.set(r.path, screen.path);
          todo.push(r);
        }
      }
    }
    for (const e of ents) {
      if (coded.get(e.path)) continue;
      if ((e.level === 'base' || e.level === 'block' || e.level === 'layout') && reachedFrom.has(e.path)) {
        add(e.path, 'release-design', `has no code but is reached from the screen ${reachedFrom.get(e.path)}`);
      } else designed.push(e.path);
    }
    designed.sort(cmp);
  }

  findings.sort((a, b) => cmp(a.path, b.path) || cmp(a.rule, b.rule) || cmp(a.message, b.message));
  notes.sort((a, b) => cmp(a.path, b.path));
  return { findings, notes, designed };
}

// ---------------------------------------------------------------------------
// Command line
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  let command = null;
  let root = process.cwd();
  let release = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') {
      if (i + 1 >= argv.length) throw new UsageError('--root needs a directory');
      root = argv[++i];
    } else if (a === '--release') release = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a} (known: --root <dir>, --release)`);
    else if (command === null) {
      if (a !== 'check') throw new UsageError(`unknown command ${a} (known: check)`);
      command = a;
    } else throw new UsageError(`unexpected argument ${a}`);
  }
  if (command === null) throw new UsageError('missing command (known: check)');
  if (!entities.isDirectory(root)) throw new UsageError(`--root ${root} is not a directory`);
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  return { root: uiRoot.appRootOf(path.resolve(root)), release };
}

function main() {
  try {
    const { root, release } = parseArgs(process.argv.slice(2));
    const { findings, notes, designed } = runChecks(root, { release });
    const lines = [...new Set(findings.map((f) => `${f.path}: [ui-structure/${f.rule}] ${f.message}`))];
    const out = [...lines, ...notes.map((n) => `repeated note: ${n.path}: ${n.message}`), ...designed.map((p) => `designed, not implemented: ${p}`)];
    out.push(lines.length === 0 ? 'ui-structure: OK' : `ui-structure: ${lines.length} findings`);
    process.stdout.write(`${out.join('\n')}\n`);
    process.exitCode = lines.length === 0 ? 0 : 1;
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`ui-structure: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { runChecks, hasCode, repeatedSentences, PLATFORM_LAYERS };

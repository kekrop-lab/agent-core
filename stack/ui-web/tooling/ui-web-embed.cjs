#!/usr/bin/env node
// ui-web-embed.cjs — refreshes the copies of OTHER elements that a palette sample embeds (a button inside a page sample), each
// from the story of that element, so a markup change of one element is no hand edit of every sample that shows it. The
// specification of record is the facts UI-WEB-150 to UI-WEB-160 (UI-WEB-3 for the config key); where this file and that
// contract differ, the contract wins.
//
//   node ui-web-embed.cjs refresh [--only <ID>[:<state>]]... [--storybook <dir>] [--adopt-state] [--root <dir>]
//   node ui-web-embed.cjs check   [--only <ID>[:<state>]]... [--elements <file>] [--storybook <dir>] [--release] [--root <dir>]
//
// What it does, in short:
//   - the samples are the files the `sample` pointers of every element, screen and layout name; the copies are the elements
//     tagged `data-ds` that are not the sample's own element (UI-WEB-152), and a copy names its state with `data-ds-state`;
//   - a copy of X in state S is replaced whole by the first element tagged X of the page of the story with `ds` X and `state` S
//     (UI-WEB-151), serialized with the live state of its form controls (UI-WEB-158) and passed through the cleanup module of the
//     config key `embedCleanup`, when set (UI-WEB-156). The command opens no story of the element a sample belongs to, so a screen
//     or a layout with no story of its own is covered, and the sample's own markup is never touched (UI-WEB-151, UI-WEB-155);
//   - a copy with a non-empty `data-ds-change` is an extension and stays (UI-WEB-159); a copy with no state is reported;
//   - `--adopt-state` writes `data-ds-state` on a stateless copy that equals exactly one story of its element (UI-WEB-160).
// `check` (UI-WEB-161 to UI-WEB-166, UI-WEB-169) is `refresh` that writes nothing: the same replacement is built for each copy that
// names a state, and a copy that differs from it in any byte is `EMBED-DRIFT` (a copy tagged with an older plain-integer version is
// the non-failing `DEBT-EMBED-DRIFT` unless `--release`). A copy with no state is not judged and only counted. `--elements` limits the
// copies to those of the listed elements, in every sample.
// A story is found among the stories of the components that declare the element (the linkage map, as the screenshot check and the
// accessibility gate do), by the body attributes of its page (UI-WEB-123). The command writes only sample files, never a baseline.
//
// Exit: 0 no finding; 1 a finding, or a browser or Storybook failure; 2 a usage error or a bad config (UI-WEB-154).
// `--root` is the root of the project, as for the other scripts of the layer. `refresh()` takes its browser driver as a parameter
// for the tests of the layer; the command line never passes one, and no option or variable substitutes a renderer.

'use strict';

const fs = require('fs');
const path = require('path');
const { CONFIG_REL, ConfigError, loadConfig } = require('./ui-web-config.cjs');
const { UsageError, cmp } = require('../../ui/tooling/ui-linkage.cjs');
const core = require('../../ui/tooling/ui-screenshots-core.cjs');
const { BrowserError } = require('../../ui/tooling/ui-browser.cjs');
const { readWorkerCount, runPool } = require('../../ui/tooling/ui-workers.cjs');
const markup = require('./ui-web-markup.cjs');
const { VOID } = require('./ui-web-class-ownership.cjs');

const NAME = 'ui-web-embed';
// A version token that ui-linkage.cjs reads as a plain integer (its CANONICAL_VERSION_RE): the DEBT condition is judged on it alone.
const CANONICAL_VERSION_RE = /^(?:0|[1-9][0-9]*)$/;
const ID_RE = /^DS-[A-Z0-9]+(?:-[A-Z0-9]+)*$/;

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const o = { command: null, root: process.cwd(), only: [], storybook: 'storybook-static', adoptState: false, elements: null, release: false };
  const value = (i, name) => {
    if (i + 1 >= argv.length) throw new UsageError(`option ${name} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') o.root = path.resolve(value(i++, a));
    else if (a === '--only') {
      const v = value(i++, a);
      const [id, ...rest] = v.split(':');
      const state = rest.length === 0 ? null : rest.join(':');
      if (!ID_RE.test(id) || (state !== null && state === '')) throw new UsageError(`--only ${JSON.stringify(v)} is not <ID> or <ID>:<state>`);
      o.only.push({ id, state });
    } else if (a === '--storybook') o.storybook = value(i++, a);
    else if (a === '--adopt-state') o.adoptState = true;
    else if (a === '--elements') o.elements = value(i++, a);
    else if (a === '--release') o.release = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (o.command === null) o.command = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (o.command !== 'refresh' && o.command !== 'check') throw new UsageError(`missing or unknown command ${JSON.stringify(o.command)} (the commands are: refresh, check)`);
  // The options belong to one command each (UI-WEB-169): a refusal, never a silent ignore.
  if (o.command === 'check' && o.adoptState) throw new UsageError('--adopt-state is an option of refresh, not of check');
  if (o.command === 'refresh' && o.elements !== null) throw new UsageError('--elements is an option of check, not of refresh');
  if (o.command === 'refresh' && o.release) throw new UsageError('--release is an option of check, not of refresh');
  if (!fs.existsSync(o.root) || !fs.statSync(o.root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(o.root)} is not a directory`);
  return o;
}

// ---------------------------------------------------------------------------
// The cleanup module (UI-WEB-156)
// ---------------------------------------------------------------------------

// The function `cleanEmbeddedMarkup` of the module the config key names, or the identity with no key. A module that cannot be
// loaded or has no such function is a bad config, decided before anything is written.
function loadCleanup(root, cfg) {
  if (cfg.embedCleanup === null) return (text) => text;
  const file = path.join(root, ...cfg.embedCleanup.split('/'));
  let mod;
  try {
    mod = require(file);
  } catch (e) {
    throw new ConfigError(`config: key "embedCleanup" names ${JSON.stringify(cfg.embedCleanup)}, which cannot be loaded as a module: ${String(e.message).split('\n')[0]}`);
  }
  if (mod === null || typeof mod !== 'object' || typeof mod.cleanEmbeddedMarkup !== 'function') {
    throw new ConfigError(`config: key "embedCleanup" names ${JSON.stringify(cfg.embedCleanup)}, which exports no function cleanEmbeddedMarkup`);
  }
  return mod.cleanEmbeddedMarkup;
}

// ---------------------------------------------------------------------------
// Samples and their copies (UI-WEB-152)
// ---------------------------------------------------------------------------

const tagIdOf = (raw) => raw.trim().split('@')[0];

// Whether a `data-ds-change` value holds at least one change (UI-MCK-6): the `|`-separated parts, each trimmed, an empty one dropped.
const hasChange = (raw) => raw.split('|').some((part) => part.trim() !== '');

// The copies of one sample: [{el, id, state (trimmed, '' when none), extension}] in document order. `shown` is the set of IDs of
// the entities whose own state the sample shows; an element tagged with one of them is the sample's own element, not a copy.
// An element nested in a copy belongs to it. A copy that no end tag closes cannot be cut out whole: ParseError.
function copiesOf(text, shown) {
  const els = markup.elements(text);
  const isCopy = new Set();
  const copies = [];
  for (const el of els) {
    if (!el.attrs.has('data-ds')) continue;
    const id = tagIdOf(el.attrs.get('data-ds'));
    if (id === '' || shown.has(id)) continue;
    // `/>` ends only a void element (and foreign content); on any other element a browser ignores the slash, so the copy would
    // be cut short at its start tag. Refused, never guessed.
    if (el.selfClosing && !VOID.has(el.name)) throw new markup.ParseError(`the copy <${el.name}> tagged ${id} at line ${markup.lineOf(text, el.start)} is written self-closing`);
    let inside = false;
    for (let p = el.parent; p >= 0; p = els[p].parent) if (isCopy.has(p)) { inside = true; break; }
    if (inside) continue;
    if (!el.closed) throw new markup.ParseError(`the element <${el.name}> tagged ${id} at line ${markup.lineOf(text, el.start)} is never closed`);
    isCopy.add(el.index);
    copies.push({
      el, id,
      state: (el.attrs.get('data-ds-state') || '').trim(),
      extension: el.attrs.has('data-ds-change') && hasChange(el.attrs.get('data-ds-change')),
    });
  }
  // The scanner models explicit end tags only. HTML also lets <p>, <li>, <td>, <option> and others lose their end tag, and a
  // browser then closes them where the scanner cannot know; so where a sample has a copy to cut out and any element no end tag
  // closes, the nesting is not certain and the file is refused whole rather than written on a guess.
  const open = els.find((e) => !e.closed);
  if (copies.length > 0 && open !== undefined) {
    throw new markup.ParseError(`the element <${open.name}> at line ${markup.lineOf(text, open.start)} has no end tag (an implied end tag is not read)`);
  }
  return copies;
}

// `--only` selection: a copy is selected when no `--only` is given, or one names its element and either no state or its state.
function selected(only, copy) {
  return only.length === 0 || only.some((o) => o.id === copy.id && (o.state === null || o.state === copy.state));
}

// ---------------------------------------------------------------------------
// Editing a start tag
// ---------------------------------------------------------------------------

// The edit that makes `data-ds-state="<state>"` the attribute of the start tag `tag` (start, tagEnd, selfClosing, spans) of
// `text`: the existing attribute replaced as written, else a new one before the `>` (or `/>`). Offsets are of `text`.
function stateEdit(text, tag, state) {
  const attr = `data-ds-state="${state}"`;
  const existing = tag.spans.find((s) => s.name === 'data-ds-state');
  if (existing) return { start: existing.start, end: existing.end, insert: attr };
  let at = tag.tagEnd - 1;
  if (tag.selfClosing && text[at - 1] === '/') at--;
  return { start: at, end: at, insert: ` ${attr}` };
}

// The first start tag of cleaned markup, in the shape stateEdit takes.
function rootTag(text) {
  const t = markup.tokenize(text).find((x) => x.type === 'start');
  if (t === undefined) throw new markup.ParseError('the markup has no element');
  return { start: t.start, tagEnd: t.end, selfClosing: t.selfClosing, spans: t.spans };
}

// UI-WEB-160: the text of a copy or of a story for the exact comparison: the VALUE of `data-ds` left out (the copy may carry an
// older version of the tag), and an empty `data-ds-state` left out, which says the same as none (UI-WEB-152).
function comparable(text) {
  const tag = rootTag(text);
  const edits = [];
  for (const s of tag.spans) {
    if (s.name === 'data-ds') {
      edits.push({ start: s.valueStart, end: s.valueEnd, insert: s.valueStart === s.valueEnd ? '=""' : '""' });
    } else if (s.name === 'data-ds-state' && text.slice(s.valueStart, s.valueEnd).replace(/^["']|["']$/g, '').trim() === '') {
      let from = s.start;
      while (from > tag.start && /\s/.test(text[from - 1])) from--;
      edits.push({ start: from, end: s.end, insert: '' });
    }
  }
  return markup.applyEdits(text, edits);
}

// ---------------------------------------------------------------------------
// refresh
// ---------------------------------------------------------------------------

// Writes `text` to `abs` whole or not at all: a temporary file beside it, renamed over it.
function writeWhole(abs, text) {
  const tmp = `${abs}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, abs);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (_) { /* the original is untouched either way */ }
    throw new core.FailError(`cannot write ${abs}: ${e.message}`);
  }
}

// Runs `refresh` or, when `o.command` is `check`, the check (the same function: `check` builds each replacement and compares, writes
// nothing). It returns {code, lines}: `lines` is the output (the sorted finding and extension lines, then the OK line
// when there is no finding). `deps.renderer` is a renderer module (`create({viewport, storybookDir, workers})`, see ui-web-renderer.cjs
// with its `storyMarkup`); it is the seam of the tests of the layer, the command line never passes it. Throws UsageError and
// ConfigError (exit 2) before anything is written, and FailError and BrowserError (exit 1).
async function run(o, deps = {}) {
  const isCheck = o.command === 'check';
  const workers = readWorkerCount(process.env, UsageError);
  const cfg = loadConfig(o.root);
  const clean = loadCleanup(o.root, cfg);
  const { map, palette, entries } = core.loadProject(o.root);

  // --only: an element of the palette and a state it declares.
  for (const { id, state } of o.only) {
    const el = palette.get(id);
    if (!el) throw new UsageError(`--only ${id}: not an element of the palette`);
    if (state !== null && !el.states.some((s) => s.name === state)) throw new UsageError(`--only ${id}:${state}: ${id} declares no state ${state}`);
  }

  // --elements: the IDs the check judges the copies of, in every sample. The file is read before anything of Storybook is.
  let listed = null;
  if (o.elements !== null) {
    listed = new Set(core.readElements(path.resolve(o.elements)));
    for (const id of listed) if (!palette.has(id)) throw new UsageError(`--elements: ${id} is not an element of the palette`);
  }

  // The sample files, and for each the IDs of the entities whose own state it shows. A pointer inside the baselines folder of an
  // entity is a usage error (UI-SCB-2): the command writes only samples.
  const shownBy = new Map();
  const ownStates = (e) => (e.own && Array.isArray(e.own.states) ? e.own.states : []);
  for (const e of entries) {
    for (const s of ownStates(e)) {
      if (typeof s.sample !== 'string') continue;
      if (!shownBy.has(s.sample)) shownBy.set(s.sample, new Set());
      if (e.id !== null && e.id !== undefined) shownBy.get(s.sample).add(e.id);
    }
  }
  for (const rel of shownBy.keys()) {
    for (const e of entries) {
      if (rel.startsWith(`${e.path}/design/baselines/`)) {
        throw new UsageError(`the sample pointer ${rel} lies inside the baselines folder ${e.path}/design/baselines of an entity; the command never writes a baseline`);
      }
    }
  }

  // Every sample read and scanned. An unparsable one is a finding and stays as it is.
  const files = [];
  const lines = [];
  let failing = false;
  const finding = (line) => { failing = true; lines.push(line); };
  for (const rel of [...shownBy.keys()].sort(cmp)) {
    const abs = path.join(o.root, ...rel.split('/'));
    let text;
    let copies;
    let bytes;
    try {
      bytes = fs.readFileSync(abs);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      // A file that is not there holds no marked copy: the check skips it silently (UI-WEB-172), refresh reports it.
      if (!isCheck) finding(`EMBED-UNPARSABLE ${rel}`);
      continue;
    }
    // UI-WEB-172: the check judges a file whose bytes contain `data-ds-state` and no other, whatever its markup or encoding, so a sample
    // written before the marks existed never fails a run. The test is on the raw bytes (latin1 keeps ASCII and never throws).
    if (isCheck && !bytes.toString('latin1').includes('data-ds-state')) continue;
    try {
      // Decoded strictly and with the BOM kept: a file that is not valid UTF-8 would not come back byte for byte, so it is refused.
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      copies = copiesOf(text, shownBy.get(rel));
    } catch (e) {
      if (e instanceof markup.ParseError || e instanceof TypeError) { finding(`EMBED-UNPARSABLE ${rel}`); continue; }
      throw e;
    }
    files.push({ rel, abs, text, copies: copies.filter((c) => selected(o.only, c) && (listed === null || listed.has(c.id))) });
  }

  // The stories to open: those of the elements whose copies need one (an extension never does). A copy with a state needs the
  // story of that state; with `--adopt-state` a stateless copy needs every story of its element.
  const needs = (c) => !c.extension && (o.adoptState ? c.state === '' : c.state !== '');
  const wantedIds = new Set();
  for (const f of files) for (const c of f.copies) if (needs(c)) wantedIds.add(c.id);
  const storiesOf = new Map();
  let storyIndex = null;
  const storyIds = new Set();
  for (const id of [...wantedIds].sort(cmp)) {
    const found = new Map();
    if (palette.has(id)) {
      if (storyIndex === null) storyIndex = core.readStoryIndex(path.resolve(o.root, o.storybook));
      for (const component of map.elements[id].components) for (const s of core.storyFilesOf(component, storyIndex)) found.set(s.id, s);
    }
    storiesOf.set(id, [...found.keys()].sort(cmp));
    for (const sid of found.keys()) storyIds.add(sid);
  }
  const infos = new Map();
  if (storyIds.size > 0) {
    const rendererModule = deps.renderer || require('./ui-web-renderer.cjs');
    const renderer = await rendererModule.create({ viewport: cfg.viewport, storybookDir: path.resolve(o.root, o.storybook), root: o.root, workers });
    try {
      const ids = [...storyIds].sort(cmp);
      const got = await runPool(ids.length, workers, (i) => renderer.storyMarkup(ids[i]));
      ids.forEach((sid, i) => infos.set(sid, got[i]));
    } finally {
      await renderer.close();
    }
  }

  // The cleaned markup of a story, once: {text} or {failed}.
  const cleaned = new Map();
  const cleanedStory = (sid) => {
    if (!cleaned.has(sid)) {
      try {
        const out = clean(infos.get(sid).markup);
        if (typeof out !== 'string') throw new TypeError('cleanEmbeddedMarkup returned a non-string');
        // The cleanup module is project code: its result must still be exactly one closed element, with no text or sibling around
        // it, tagged with the ID of the story. Anything else would be written over a copy as another shape.
        rootTag(out);
        const els = markup.elements(out);
        const root = els[0];
        if (root.start !== 0 || !root.closed || root.end !== out.length || !root.attrs.has('data-ds') || tagIdOf(root.attrs.get('data-ds')) !== infos.get(sid).ds) {
          throw new Error('the cleaned markup is not one element tagged with the ID of the story');
        }
        cleaned.set(sid, { text: out });
      } catch (_) {
        cleaned.set(sid, { failed: true });
      }
    }
    return cleaned.get(sid);
  };
  // The stories of X with state S: the ids whose page says so.
  const storiesFor = (id, state) => (storiesOf.get(id) || []).filter((sid) => infos.get(sid).ds === id && infos.get(sid).state === state);

  let refreshed = 0;
  let unchanged = 0;
  let adopted = 0;
  let compared = 0;
  let unmarked = 0;
  const results = [];
  for (const f of files) {
    const edits = [];
    for (const c of f.copies) {
      const at = `${f.rel}:${markup.lineOf(f.text, c.el.start)}`;
      if (c.extension) { lines.push(`EMBED-EXTENSION ${at} ${c.id}`); unchanged++; continue; }
      if (o.adoptState) {
        if (c.state !== '') { unchanged++; continue; }
        // The copy as written, cleaned, against every state story of the element; exactly one equal story names the state.
        let state = null;
        try {
          const mine = comparable(clean(f.text.slice(c.el.start, c.el.end)));
          const declared = new Set(palette.get(c.id) ? palette.get(c.id).states.map((s) => s.name) : []);
          const equal = [];
          let undecidable = false;
          for (const sid of storiesOf.get(c.id) || []) {
            const info = infos.get(sid);
            if (info.ds !== c.id || !info.state || !declared.has(info.state)) continue;
            const story = cleanedStory(sid);
            // "Exactly one" is decided on the whole set of state stories: one that has no root or cannot be cleaned could be
            // another match, so the copy is undecidable and stays reported.
            if (info.markup === null || story.failed) { undecidable = true; break; }
            if (comparable(story.text) === mine) equal.push(info.state);
          }
          if (!undecidable && equal.length === 1) state = equal[0];
        } catch (_) {
          // A copy that cannot be cleaned or read has no state we can name; it stays reported, and the refresh run after
          // the adoption names the failure for it.
        }
        if (state === null) { finding(`EMBED-NO-STATE ${at} ${c.id}`); continue; }
        edits.push(stateEdit(f.text, { start: c.el.start, tagEnd: c.el.tagEnd, selfClosing: c.el.selfClosing, spans: c.el.spans }, state));
        adopted++;
        continue;
      }
      if (c.state === '') {
        // The check judges a marked copy only (UI-WEB-162): an unmarked one has no state to look a story up by.
        if (isCheck) unmarked++; else finding(`EMBED-NO-STATE ${at} ${c.id}`);
        continue;
      }
      const tail = `${at} ${c.id} ${c.state}`;
      const hits = storiesFor(c.id, c.state);
      if (hits.length === 0) { finding(`EMBED-MISSING-STORY ${tail}`); continue; }
      if (hits.length > 1) { finding(`EMBED-AMBIGUOUS-STORY ${tail}`); continue; }
      if (infos.get(hits[0]).markup === null) { finding(`EMBED-NO-ROOT ${tail}`); continue; }
      const story = cleanedStory(hits[0]);
      let replacement;
      try {
        if (story.failed) throw new Error('the cleanup failed');
        // The copy keeps the `data-ds-state` the sample had; everything else is the story's.
        replacement = markup.applyEdits(story.text, [stateEdit(story.text, rootTag(story.text), c.state)]);
      } catch (_) {
        finding(`EMBED-CLEAN-FAILED ${tail}`);
        continue;
      }
      const current = f.text.slice(c.el.start, c.el.end);
      if (isCheck) {
        compared++;
        if (replacement === current) continue;
        // UI-WEB-164: a copy tagged with an older plain-integer version is catch-up debt, tolerated unless `--release`.
        const tag = c.el.attrs.get('data-ds').trim();
        const declared = tag.slice(tag.indexOf('@') + 1);
        const version = map.elements[c.id].version;
        if (!o.release && tag.includes('@') && CANONICAL_VERSION_RE.test(declared) && Number.isSafeInteger(Number(declared)) && Number.isSafeInteger(version) && Number(declared) < version) {
          lines.push(`DEBT-EMBED-DRIFT ${at} ${c.id}@${declared} ${c.state}, current version is ${version}`);
        } else {
          finding(`EMBED-DRIFT ${tail}`);
        }
        continue;
      }
      if (replacement === current) { unchanged++; continue; }
      edits.push({ start: c.el.start, end: c.el.end, insert: replacement });
      refreshed++;
    }
    if (edits.length > 0) results.push({ f, text: markup.applyEdits(f.text, edits) });
  }

  // Nothing is written before every lookup is done, so a browser failure above leaves every sample as it was.
  for (const r of results) writeWhole(r.f.abs, r.text);

  const out = [...lines].sort(cmp);
  if (failing) return { code: 1, lines: out };
  if (isCheck) out.push(`${NAME}: OK (${compared} checked, ${unmarked} unmarked)`);
  else out.push(o.adoptState ? `${NAME}: OK (${adopted} adopted, ${unchanged} unchanged)` : `${NAME}: OK (${refreshed} refreshed, ${unchanged} unchanged)`);
  return { code: 0, lines: out };
}

async function main() {
  try {
    const o = parseArgs(process.argv.slice(2));
    const r = await run(o);
    process.stdout.write(`${r.lines.join('\n')}\n`);
    process.exitCode = r.code;
  } catch (e) {
    if (e instanceof UsageError || e instanceof ConfigError) {
      process.stderr.write(`${NAME}: ${e.message}\n`);
      process.exitCode = 2;
    } else if (e instanceof core.FailError || e instanceof BrowserError) {
      process.stderr.write(e.message.split('\n').map((l) => `${NAME}: ${l}\n`).join(''));
      process.exitCode = 1;
    } else {
      throw e;
    }
  }
}

if (require.main === module) main();

module.exports = { refresh: run, check: run, run, parseArgs, copiesOf, comparable, CONFIG_REL };

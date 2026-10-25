#!/usr/bin/env node
// VENDORED from agent-core@v2.16.2 — do not edit here; open a task in agent-core
// docs-facts.cjs — the checker for the opt-in `stack/docs` layer.
//
// Owns: parsing governed docs into facts, fingerprints, the lock file, the staleness rules, test
// coverage, limits, and the commands `check`, `impact`, `accept`, `init`, `scopes`, `pack`, and the bounded search commands
// `toc`, `find`, `show` (§9). The specification of
// record is stack/docs/docs-facts.md; section numbers cited below (§N) refer to it, and where this
// file and that contract differ, the contract wins.
//
// Assets (§1, §3, §4): a fact may list design mockups; repo files are hashed into the lock, external
// links are only recorded.
//
// Translation (§14) adds `translate-plan` and `translate-apply`, self-contained in the section
// banner "Translation"; neither touches the lock, and `check` never reads the translation tree.
//
// Deliberately NOT here: any hook wiring, CI wiring or bootstrap seeding (separate pieces), and any
// command beyond those listed above. New commands are added to the COMMANDS table at the bottom, each
// reusing the shared model builders (loadConfig / buildModel / loadLock / ...), so a later command
// never needs to touch the existing ones.
//
// Node core only (no third-party dependency), no build step. Run from the repository root:
//   node docs-facts.cjs [--root <dir>] check | impact | accept <ID...> | init
//     | scopes | pack <scope> [--part N] | toc [<area>] | find <words...> | show <ID> [--deps N]
//     | translate-plan <lang> | translate-apply <lang> <file>
// `--root` overrides the working directory as the repository root (used by tests).
// Exit: 0 success; 1 the command found failures or refused; 2 usage error.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');

const ID_RE = /^[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*-[0-9]+$/;
const FP_RE = /^[0-9a-f]{16}$/;
const CONFIG_REL = '.claude/docs-facts.json';
const SEARCH_EXCLUDED_SEGMENTS = ['.git', '.claude'];

// ---------------------------------------------------------------------------
// Config (§8)
// ---------------------------------------------------------------------------

function defaultConfig() {
  return {
    docsPaths: ['docs'],
    testPaths: [],
    lockPath: 'docs/facts.lock',
    baseRef: 'origin/HEAD',
    limits: { factsPerFile: 50, bodyLines: 10, bodyChars: 1000 },
    coverageThreshold: 100,
    translationPath: 'docs-translated',
    translationChunk: 40,
    consistency: { maxFactsPerPack: 200, maxContextFacts: 50 },
    search: { maxTocLines: 500, maxResults: 20, maxDepth: 3 },
  };
}

// A configured path must stay inside the repository: the lock, docs and tests are all
// repo-root-relative by contract, and an escaping path would read or write outside the checkout.
function normalizeRelPath(value, key, errors) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`config: ${key} must be a non-empty string path, got ${JSON.stringify(value)}`);
    return null;
  }
  if (value.includes('\\')) {
    errors.push(`config: ${key} entry ${JSON.stringify(value)} must use "/" separators`);
    return null;
  }
  const n = path.posix.normalize(value).replace(/\/+$/, '') || '.';
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n) || n === '..' || n.startsWith('../')) {
    errors.push(`config: ${key} entry ${JSON.stringify(value)} must be a repo-root-relative path inside the repository`);
    return null;
  }
  return n;
}

function isDirectory(p) {
  try { return fs.statSync(p).isDirectory(); } catch (_) { return false; }
}

function loadConfig(root) {
  const errors = [];
  const cfg = defaultConfig();
  const file = path.join(root, CONFIG_REL);
  if (fs.existsSync(file)) {
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
    } catch (e) {
      return { cfg, errors: [`config: ${CONFIG_REL} is not valid JSON: ${e.message}`] };
    }
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      return { cfg, errors: [`config: ${CONFIG_REL} must be one JSON object`] };
    }
    const known = ['docsPaths', 'testPaths', 'lockPath', 'baseRef', 'limits', 'coverageThreshold', 'consistency', 'search', 'translationPath', 'translationChunk'];
    for (const k of Object.keys(raw)) {
      if (!known.includes(k)) errors.push(`config: unknown key ${JSON.stringify(k)} (known: ${known.join(', ')})`);
    }
    const pathList = (key, nonEmpty) => {
      if (!(key in raw)) return;
      const v = raw[key];
      if (!Array.isArray(v) || (nonEmpty && v.length === 0)) {
        errors.push(`config: ${key} must be ${nonEmpty ? 'a non-empty' : 'an'} array of directory paths`);
        return;
      }
      const out = [];
      for (const e of v) {
        const n = normalizeRelPath(e, key, errors);
        if (n !== null && !out.includes(n)) out.push(n);
      }
      cfg[key] = out;
    };
    pathList('docsPaths', true);
    pathList('testPaths', false);
    if ('lockPath' in raw) {
      const n = normalizeRelPath(raw.lockPath, 'lockPath', errors);
      if (n !== null) cfg.lockPath = n;
    }
    if ('baseRef' in raw) {
      if (typeof raw.baseRef !== 'string' || raw.baseRef.trim() === '') errors.push('config: baseRef must be a non-empty git ref string');
      else cfg.baseRef = raw.baseRef;
    }
    if ('limits' in raw) {
      const l = raw.limits;
      if (l === null || typeof l !== 'object' || Array.isArray(l)) {
        errors.push('config: limits must be an object');
      } else {
        for (const k of Object.keys(l)) {
          if (!['factsPerFile', 'bodyLines', 'bodyChars'].includes(k)) {
            errors.push(`config: unknown key "limits.${k}" (known: factsPerFile, bodyLines, bodyChars)`);
          } else if (!Number.isInteger(l[k]) || l[k] < 1) {
            errors.push(`config: limits.${k} must be an integer >= 1, got ${JSON.stringify(l[k])}`);
          } else {
            cfg.limits[k] = l[k];
          }
        }
      }
    }
    if ('consistency' in raw) {
      const c = raw.consistency;
      if (c === null || typeof c !== 'object' || Array.isArray(c)) {
        errors.push('config: consistency must be an object');
      } else {
        for (const k of Object.keys(c)) {
          if (!['maxFactsPerPack', 'maxContextFacts'].includes(k)) {
            errors.push(`config: unknown key "consistency.${k}" (known: maxFactsPerPack, maxContextFacts)`);
          } else if (!Number.isInteger(c[k]) || c[k] < 1) {
            errors.push(`config: consistency.${k} must be an integer >= 1, got ${JSON.stringify(c[k])}`);
          } else {
            cfg.consistency[k] = c[k];
          }
        }
      }
    }
    if ('search' in raw) {
      const c = raw.search;
      if (c === null || typeof c !== 'object' || Array.isArray(c)) {
        errors.push('config: search must be an object');
      } else {
        for (const k of Object.keys(c)) {
          if (!['maxTocLines', 'maxResults', 'maxDepth'].includes(k)) {
            errors.push(`config: unknown key "search.${k}" (known: maxTocLines, maxResults, maxDepth)`);
          } else if (!Number.isInteger(c[k]) || c[k] < 1) {
            errors.push(`config: search.${k} must be an integer >= 1, got ${JSON.stringify(c[k])}`);
          } else {
            cfg.search[k] = c[k];
          }
        }
      }
    }
    if ('coverageThreshold' in raw) {
      const t = raw.coverageThreshold;
      if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > 100) {
        errors.push(`config: coverageThreshold must be a number between 0 and 100, got ${JSON.stringify(t)}`);
      } else {
        cfg.coverageThreshold = t;
      }
    }
    if ('translationPath' in raw) {
      const n = normalizeRelPath(raw.translationPath, 'translationPath', errors);
      if (n === '.') errors.push('config: translationPath must be a directory below the repository root, not the root itself');
      else if (n !== null) cfg.translationPath = n;
    }
    if ('translationChunk' in raw) {
      const c = raw.translationChunk;
      if (!Number.isInteger(c) || c < 1) errors.push(`config: translationChunk must be an integer >= 1, got ${JSON.stringify(c)}`);
      else cfg.translationChunk = c;
    }
  }
  // A stale path must not silently cover nothing, so existence is part of validity.
  for (const key of ['docsPaths', 'testPaths']) {
    for (const p of cfg[key]) {
      if (!isDirectory(path.join(root, p))) errors.push(`config: ${key} directory ${JSON.stringify(p)} does not exist`);
    }
  }
  if (isDirectory(path.join(root, cfg.lockPath))) errors.push(`config: lockPath ${JSON.stringify(cfg.lockPath)} is a directory, not a file`);
  // A lock named *.md inside a docs path would be parsed as governed docs and fail the facts-only rule.
  if (/\.md$/i.test(cfg.lockPath) && cfg.docsPaths.some((d) => d === '.' || cfg.lockPath.startsWith(d + '/'))) {
    errors.push(`config: lockPath ${JSON.stringify(cfg.lockPath)} would be governed as a docs file (a *.md under docsPaths); give it another extension`);
  }
  // A docs path inside the translation tree would be wholly excluded from governance (§14), silently.
  for (const d of cfg.docsPaths) {
    if (d === cfg.translationPath || d.startsWith(cfg.translationPath + '/')) {
      errors.push(`config: docsPaths entry ${JSON.stringify(d)} lies inside translationPath ${JSON.stringify(cfg.translationPath)}, which governance ignores entirely (§14)`);
    }
  }
  return { cfg, errors };
}

// The generated translation tree is never governed docs, never a searched test file, never a
// before-text source (§14): a stale or odd translation must not affect any existing command.
function underTranslation(cfg, rel) {
  return rel === cfg.translationPath || rel.startsWith(cfg.translationPath + '/');
}

// ---------------------------------------------------------------------------
// Parser (§1-§3)
// ---------------------------------------------------------------------------

function normalizedBody(body) {
  return body.replace(/[ \t\r\n]+/g, ' ').trim();
}

function fingerprint(body) {
  return crypto.createHash('sha256').update(normalizedBody(body), 'utf8').digest('hex').slice(0, 16);
}

// Content hash of an asset file: the same width as a fingerprint, over the raw bytes (a binary file is fine).
function fileHash(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
}

// The value a dependent or a test reference records for a fact (§4.1): the fingerprint when the fact
// has no repo-file asset, otherwise a digest of the fingerprint and the asset hashes, so a changed
// asset reaches dependents and test references exactly as a changed body does. For a fact without
// assets it equals the fingerprint, which keeps every lock written before assets existed valid.
function stampOf(fp, assetHashes) {
  const paths = Object.keys(assetHashes || {}).sort(byteCompare);
  if (paths.length === 0) return fp;
  const text = [fp, ...paths.map((p) => `${p} ${assetHashes[p]}`)].join('\n');
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

// One `assets:` entry (§3 rule 4): an http(s) link, or a repo-root-relative file path. Returns
// {type, ref} or {error}. Existence is checked later, against the file system (buildModel).
function classifyAsset(e) {
  if (/^https?:\/\//.test(e)) {
    if (/\s/.test(e) || /^https?:\/\/$/.test(e)) return { error: 'is not a usable link (no whitespace, and something after the scheme)' };
    return { type: 'url', ref: e };
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:\/\//.test(e)) return { error: 'has an unsupported scheme (only http:// and https:// links are allowed)' };
  if (e.includes('\\')) return { error: 'must use "/" separators' };
  if (e.endsWith('/')) return { error: 'names a directory; an asset is one file' };
  const n = path.posix.normalize(e);
  if (n.startsWith('/') || /^[A-Za-z]:/.test(n) || n === '..' || n.startsWith('../') || n === '.') {
    return { error: 'must be a repo-root-relative file path inside the repository' };
  }
  return { type: 'path', ref: n };
}

// Metadata is a bold-key list directly under the heading, then exactly one blank line, then the body.
// The old bare "kind:" / "depends:" / "assets:" lines are refused with a message naming the new shape.
const META_RE = /^- \*\*(kind|depends|assets):\*\*(.*)$/;
const OLD_META_RE = /^(kind|depends|assets):/;
const NEW_SHAPE_HINT = 'write the metadata as a bold-key list ("- **kind:** req", optional "- **depends:** <IDs>", optional "- **assets:** <entries>") followed by one blank line, not as bare "kind:" lines';

// Parses one file's text. `err(line, msg, cls)` receives every violation; a caller that only wants
// the facts (before-text lookup in an old revision) passes a no-op.
function parseDocument(text, file, err) {
  const facts = [];
  if (text.charCodeAt(0) === 0xFEFF) {
    err(1, 'file starts with a byte-order mark', 'structure');
    text = text.slice(1);
  }
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[lines.length - 1] === '') lines.pop();

  let cur = null;

  const finish = () => {
    if (!cur) return;
    const c = cur;
    cur = null;
    if (c.invalid) return;
    let a = 0;
    let b = c.body.length;
    while (a < b && c.body[a].text.trim() === '') a++;
    while (b > a && c.body[b - 1].text.trim() === '') b--;
    const bodyLines = c.body.slice(a, b);
    const body = bodyLines.map((l) => l.text).join('\n');
    if (bodyLines.length === 0) err(c.line, `fact ${c.id} has an empty body`, 'structure');
    facts.push({
      id: c.id, title: c.title, kind: c.kind, depends: c.depends, dependsLine: c.dependsLine,
      assets: c.assets, assetsLine: c.assetsLine,
      file, line: c.line, bodyLine: bodyLines.length ? bodyLines[0].n : c.line + 1,
      body, bodyLineCount: bodyLines.length, bodyChars: [...body].length, fp: fingerprint(body),
    });
  };

  const parseKind = (c, n, val) => {
    const v = val.trim();
    if (v === 'req' || v === 'info') c.kind = v;
    else err(n, `kind must be exactly "req" or "info", got ${JSON.stringify(v)}`, 'structure');
  };

  const parseDepends = (c, n, v) => {
    c.dependsLine = n;
    if (v.trim() === '') { err(n, 'depends: has an empty value', 'structure'); return; }
    const seen = new Set();
    for (const raw of v.split(',')) {
      const e = raw.trim();
      if (e === '') err(n, 'depends: has an empty entry', 'structure');
      else if (!ID_RE.test(e)) err(n, `depends: entry ${JSON.stringify(e)} is not a valid ID`, 'structure');
      else if (seen.has(e)) err(n, `depends: lists ${e} more than once`, 'structure');
      else { seen.add(e); c.depends.push(e); }
    }
  };

  const parseAssets = (c, n, v) => {
    c.assetsLine = n;
    if (v.trim() === '') { err(n, 'assets: has an empty value', 'structure'); return; }
    const seen = new Set();
    for (const raw of v.split(',')) {
      const e = raw.trim();
      if (e === '') { err(n, 'assets: has an empty entry', 'structure'); continue; }
      const a = classifyAsset(e);
      if (a.error) { err(n, `assets: entry ${JSON.stringify(e)} ${a.error}`, 'structure'); continue; }
      if (seen.has(a.ref)) { err(n, `assets: lists ${a.ref} more than once`, 'structure'); continue; }
      seen.add(a.ref);
      c.assets.push(a);
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = i + 1;
    if (line.startsWith('### ')) {
      finish();
      const m = /^### (\S+) — (.*)$/.exec(line);
      if (!m || !ID_RE.test(m[1]) || m[2].trim() === '') {
        err(n, `malformed fact heading ${JSON.stringify(line)}: expected "### <ID> — <title>" with a valid ID and a non-empty title`, 'structure');
        cur = { invalid: true };
      } else {
        cur = { id: m[1], title: m[2].trim(), kind: null, depends: [], dependsLine: null, assets: [], assetsLine: null, line: n, body: [], stage: 'kind' };
      }
      continue;
    }
    // Any other ATX heading (# to ######) is an error wherever it sits: a fact body never contains one,
    // which is what keeps free-standing section headings out of a facts-only file. No fenced-code
    // awareness, consistent with the "### " rule.
    if (/^#{1,6} /.test(line)) {
      err(n, `free-standing heading ${JSON.stringify(line)}: a docs file holds only facts, and a fact body must not contain a line starting with "#" and a space`, 'structure');
      continue;
    }
    if (!cur) {
      if (line.trim() !== '') err(n, 'content outside a fact block (only blank lines are allowed before the first fact heading)', 'structure');
      continue;
    }
    if (cur.invalid) continue;
    const mm = META_RE.exec(line);
    const isMeta = mm !== null || OLD_META_RE.test(line);
    if (cur.stage === 'kind') {
      if (mm && mm[1] === 'kind') {
        parseKind(cur, n, mm[2]);
        cur.stage = 'depends';
        continue;
      }
      err(n, `the line directly after the heading of ${cur.id} must be "- **kind:** req" or "- **kind:** info"; ${NEW_SHAPE_HINT}`, 'structure');
      cur.stage = 'zone';
      if (line.trim() === '' || isMeta) continue;
      cur.stage = 'body';
    } else if (cur.stage === 'depends') {
      // After kind: the optional depends item, then the optional assets item.
      if (mm && mm[1] === 'depends') { cur.stage = 'assets'; parseDepends(cur, n, mm[2]); continue; }
      if (mm && mm[1] === 'assets') { cur.stage = 'sep'; parseAssets(cur, n, mm[2]); continue; }
      cur.stage = 'sep';
    } else if (cur.stage === 'assets') {
      if (mm && mm[1] === 'assets') { cur.stage = 'sep'; parseAssets(cur, n, mm[2]); continue; }
      cur.stage = 'sep';
    }
    if (cur.stage === 'sep') {
      // Exactly one blank line separates the metadata list from the body.
      if (line.trim() === '') { cur.stage = 'gap'; continue; }
      if (isMeta) {
        err(n, `metadata item out of position in ${cur.id} (kind first, then depends, then assets, each once); ${NEW_SHAPE_HINT}`, 'structure');
        continue;
      }
      err(n, `fact ${cur.id} needs exactly one blank line between its metadata list and its body`, 'structure');
      cur.stage = 'body';
    } else if (cur.stage === 'gap') {
      if (line.trim() === '') {
        err(n, `fact ${cur.id} has more than one blank line between its metadata list and its body (exactly one is required)`, 'structure');
        continue;
      }
      cur.stage = 'body';
    } else if (cur.stage === 'zone') {
      // Recovery after a structure error: skip blanks and stray metadata lines until the body starts.
      if (line.trim() === '') continue;
      if (isMeta) {
        err(n, `metadata item out of position in ${cur.id}; ${NEW_SHAPE_HINT}`, 'structure');
        continue;
      }
      cur.stage = 'body';
    }
    cur.body.push({ n, text: line });
  }
  finish();
  return facts;
}

// ---------------------------------------------------------------------------
// Corpus model
// ---------------------------------------------------------------------------

function walkFiles(root, relDir, out) {
  let entries;
  try { entries = fs.readdirSync(path.join(root, relDir), { withFileTypes: true }); } catch (_) { return; }
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const e of entries) {
    const rel = relDir === '.' ? e.name : `${relDir}/${e.name}`;
    if (e.isDirectory()) walkFiles(root, rel, out);
    else if (e.isFile()) out.push(rel);
  }
}

function isBinary(buf) {
  return buf.subarray(0, 8000).includes(0);
}

// token -> true when the maximal run of [A-Za-z0-9-] equals a fact ID: exactly the whole-token
// rule of §5 (not preceded or followed by [A-Za-z0-9-]).
function scanTestFile(text, factIds) {
  const found = new Map(); // id -> [{line, text}]
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const toks = lines[i].match(/[A-Za-z0-9-]+/g);
    if (!toks) continue;
    for (const t of new Set(toks)) {
      if (!factIds.has(t)) continue;
      if (!found.has(t)) found.set(t, []);
      found.get(t).push({ line: i + 1, text: lines[i].replace(/\r$/, '').trim() });
    }
  }
  return found;
}

// Fact-content rules (docs-facts.md#fact-content, mechanical part).

// Blank out inline code spans (matching backtick runs on one line) so rules 1 and 2 skip them. An
// unmatched run is ordinary text. Blanking keeps every other character in place.
function maskInlineCode(line) {
  let out = '';
  let i = 0;
  while (i < line.length) {
    if (line[i] !== '`') { out += line[i++]; continue; }
    let j = i;
    while (j < line.length && line[j] === '`') j++;
    const runLen = j - i;
    let k = j;
    let close = -1;
    while (k < line.length) {
      if (line[k] !== '`') { k++; continue; }
      let m = k;
      while (m < line.length && line[m] === '`') m++;
      if (m - k === runLen) { close = m; break; }
      k = m;
    }
    if (close < 0) { out += line.slice(i, j); i = j; continue; }
    out += ' '.repeat(close - i);
    i = close;
  }
  return out;
}

const TRACKER_REF = /(?<![A-Za-z0-9&])[#!][0-9]+/g;
const TRACKER_URL = /\S*\/-\/(?:issues|merge_requests)\/\S*/g;
const DATE_TOKEN = /(?<![A-Za-z0-9_-])[0-9]{4}-[0-9]{2}-[0-9]{2}(?![A-Za-z0-9_-])/g;

// A stem (basename without its last extension, or the whole basename with none) is test-shaped when
// it matches one of four clauses. They are deliberately narrow: a fixture such as "pom.xml" or
// "latest.yaml" must neither make a public file name a hit nor turn an ordinary word into one.
const TEST_SHAPED_CLAUSES = [
  /Test/,                          // 1: "Test" (capital T, lowercase rest) anywhere
  /(?<![A-Za-z])(?:test|TEST)(?![a-z])/, // 2: test/TEST at a word edge: not "latest", "testing", "MyTESTcase"
  /[a-z0-9]IT$/,                   // 3: suffix IT after a lowercase letter or digit: not "AUDIT", "IT"
  /(?:Spec|[._-]spec)$/,           // 4: suffix Spec, or spec after ".", "_" or "-"
];

// Names the third fact-content rule refuses: for every test file the coverage scan read whose stem is
// test-shaped, its full basename and its stem. A file whose stem is not test-shaped contributes nothing.
function testNameSet(testFileList) {
  const names = new Set();
  for (const f of testFileList) {
    const base = f.slice(f.lastIndexOf('/') + 1);
    if (!base) continue;
    const dot = base.lastIndexOf('.');
    const stem = dot > 0 ? base.slice(0, dot) : base;
    if (!TEST_SHAPED_CLAUSES.some((re) => re.test(stem))) continue;
    names.add(base);
    names.add(stem);
  }
  return names;
}

function checkFactContent(fact, testNames, addErr) {
  const scan = (line, text, exempt) => {
    const seen = new Set();
    const hit = (rule, tok) => {
      const key = `${rule}\u0000${tok}`;
      if (seen.has(key)) return;
      seen.add(key);
      addErr(fact.file, line, `fact ${fact.id} breaks ${rule}: ${tok}`, 'content');
    };
    if (!exempt) {
      const plain = maskInlineCode(text);
      for (const re of [TRACKER_REF, TRACKER_URL]) {
        for (const m of plain.matchAll(re)) hit('fact-content-tracker-ref', m[0]);
      }
      for (const m of plain.matchAll(DATE_TOKEN)) hit('fact-content-date', m[0]);
    }
    if (testNames.size) {
      for (const t of text.match(/[A-Za-z0-9_.-]+/g) || []) {
        // A trailing dot is sentence punctuation, never part of a file name: a name that ends a
        // sentence ("... XTest.java.") is still a hit.
        const name = t.replace(/\.+$/, '');
        if (testNames.has(name)) hit('fact-content-test-name', name);
      }
    }
  };
  scan(fact.line, fact.title, false);
  const lines = fact.body.split('\n');
  // A fence closes only on a line of the same marker character, at least as long as the opening run
  // and with nothing else on it (CommonMark); any other fence-looking line inside is plain content.
  let open = null; // {ch, len} while inside a fenced block
  for (let i = 0; i < lines.length; i++) {
    let fenceLine = false;
    if (open) {
      const m = /^ {0,3}(`{3,}|~{3,})[ 	]*$/.exec(lines[i]);
      if (m && m[1][0] === open.ch && m[1].length >= open.len) { open = null; fenceLine = true; }
    } else {
      const m = /^ {0,3}(`{3,}|~{3,})/.exec(lines[i]);
      if (m) { open = { ch: m[1][0], len: m[1].length }; fenceLine = true; }
    }
    scan(fact.bodyLine + i, lines[i], fenceLine || open !== null);
  }
}

const loc = (file, line) => (line ? `${file}:${line}` : file);

function buildModel(root, cfg) {
  const errors = []; // {loc, msg, cls}
  const addErr = (file, line, msg, cls) => errors.push({ loc: loc(file, line), msg, cls });

  const mdFiles = [];
  for (const d of cfg.docsPaths) walkFiles(root, d, mdFiles);
  const docFiles = [...new Set(mdFiles.filter((f) => /\.md$/i.test(f) && !underTranslation(cfg, f)))].sort();

  const facts = new Map();
  const factList = [];
  const filesFactCount = new Map();
  for (const f of docFiles) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    const parsed = parseDocument(text, f, (line, msg, cls) => addErr(f, line, msg, cls));
    filesFactCount.set(f, parsed.length);
    for (const fact of parsed) {
      if (facts.has(fact.id)) {
        const first = facts.get(fact.id);
        addErr(f, fact.line, `duplicate ID ${fact.id} (first defined at ${loc(first.file, first.line)})`, 'structure');
        continue;
      }
      facts.set(fact.id, fact);
      factList.push(fact);
    }
    if (parsed.length > cfg.limits.factsPerFile) {
      addErr(f, 0, `${parsed.length} facts exceed the limit of ${cfg.limits.factsPerFile} per file; split the file`, 'limit');
    }
  }
  for (const fact of factList) {
    if (fact.bodyLineCount > cfg.limits.bodyLines || fact.bodyChars > cfg.limits.bodyChars) {
      addErr(fact.file, fact.line,
        `fact ${fact.id} body is ${fact.bodyLineCount} lines / ${fact.bodyChars} characters, over the limit of ${cfg.limits.bodyLines} lines / ${cfg.limits.bodyChars} characters; split the fact`, 'limit');
    }
    for (const dep of fact.depends) {
      if (dep === fact.id) addErr(fact.file, fact.dependsLine, `fact ${fact.id} depends on itself`, 'self-dependency');
      else if (!facts.has(dep)) addErr(fact.file, fact.dependsLine, `fact ${fact.id} depends on ${dep}, which names no fact`, 'structure');
    }
    // Mention implies depends: a body token that is exactly the ID of another existing fact must be
    // listed in this fact's depends, so a change of the mentioned fact reaches this one. Tokens are
    // maximal runs of [A-Za-z0-9-] (the same whole-token rule as a test reference), so "SHA-256" or
    // "UTF-8" count only if a fact of that name exists; a fact's own ID is ignored; code spans count
    // like any other text. Each missing ID is reported once, at its first line. The class is
    // 'mention', not 'structure': the docs stay readable, so impact and accept keep working while the
    // missing entries are being added.
    const listed = new Set(fact.depends);
    const reported = new Set();
    const bodyLines = fact.body.split('\n');
    for (let i = 0; i < bodyLines.length; i++) {
      for (const tok of bodyLines[i].match(/[A-Za-z0-9-]+/g) || []) {
        if (tok === fact.id || listed.has(tok) || reported.has(tok) || !facts.has(tok)) continue;
        reported.add(tok);
        addErr(fact.file, fact.bodyLine + i, `fact ${fact.id} mentions ${tok} in its body but does not list it in depends; add ${tok} to the depends of ${fact.id}`, 'mention');
      }
    }
  }

  // Assets (§3 rule 4, §4): a path entry must be an existing file other than governed docs or the
  // lock; its content hash is what the lock records. A URL entry is never touched.
  const docSetForAssets = new Set(docFiles);
  const assetPaths = new Set();
  const hashCache = new Map();
  for (const fact of factList) {
    fact.assetHashes = {};
    for (const a of fact.assets) {
      if (a.type !== 'path') continue;
      assetPaths.add(a.ref);
      const where = (msg) => addErr(fact.file, fact.assetsLine, `fact ${fact.id}: asset ${a.ref} ${msg}`, 'asset');
      if (docSetForAssets.has(a.ref) || a.ref === cfg.lockPath) { where('is a governed docs file or the lock, not a mockup; keep assets outside the docs it governs'); continue; }
      if (!hashCache.has(a.ref)) {
        let h = null;
        try {
          if (fs.statSync(path.join(root, a.ref)).isFile()) h = fileHash(fs.readFileSync(path.join(root, a.ref)));
        } catch (_) { /* reported below: absent or unreadable */ }
        hashCache.set(a.ref, h);
      }
      const h = hashCache.get(a.ref);
      if (h === null) where('does not exist as a file in the repository');
      else fact.assetHashes[a.ref] = h;
    }
    fact.stamp = stampOf(fact.fp, fact.assetHashes);
  }

  // No cycle detection: a depends cycle is legal, since every mention must now be recorded and mutual
  // cross-references are a normal shape. Every traversal of depends is one hop or keeps a seen set, so
  // none can loop; only a self-dependency is refused (above).

  // Test references (§5, §8).
  const docSet = new Set(docFiles);
  const factIds = new Set(facts.keys());
  const testFiles = [];
  for (const d of cfg.testPaths) walkFiles(root, d, testFiles);
  const refs = new Map(); // test file -> Map(id -> [{line,text}])
  const scannedTestFiles = [];
  for (const f of [...new Set(testFiles)].sort()) {
    if (docSet.has(f) || f === cfg.lockPath || underTranslation(cfg, f) || assetPaths.has(f)) continue;
    if (f.split('/').some((s) => SEARCH_EXCLUDED_SEGMENTS.includes(s))) continue;
    const buf = fs.readFileSync(path.join(root, f));
    if (isBinary(buf)) continue;
    scannedTestFiles.push(f);
    const found = scanTestFile(buf.toString('utf8'), factIds);
    if (found.size) refs.set(f, found);
  }

  // Fact content (docs-facts.md#fact-content): tracker references, dates and test-file names. Class
  // 'content' blocks nothing but check, like 'mention': the docs stay readable.
  const testNames = testNameSet(scannedTestFiles);
  for (const fact of factList) checkFactContent(fact, testNames, addErr);

  // Coverage (§5): info facts are in neither count; zero req facts passes.
  const reqIds = factList.filter((f) => f.kind === 'req').map((f) => f.id).sort();
  const covered = new Set();
  for (const m of refs.values()) for (const id of m.keys()) covered.add(id);
  const uncovered = reqIds.filter((id) => !covered.has(id));
  const coverage = { total: reqIds.length, covered: reqIds.length - uncovered.length, uncovered };

  return { errors, docFiles, facts, factList, refs, coverage };
}

// ---------------------------------------------------------------------------
// Lock (§4.2)
// ---------------------------------------------------------------------------

function loadLock(root, lockRel) {
  const file = path.join(root, lockRel);
  if (!fs.existsSync(file)) return { status: 'missing' };
  const bad = (problem) => ({ status: 'malformed', problem });
  let lock;
  try { lock = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return bad(`not valid JSON: ${e.message}`); }
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(lock)) return bad('top level is not an object');
  for (const k of Object.keys(lock)) if (!['version', 'facts', 'tests'].includes(k)) return bad(`unknown key ${JSON.stringify(k)}`);
  if (lock.version !== 1) return bad(`version must be the integer 1, got ${JSON.stringify(lock.version)}`);
  if (!isObj(lock.facts)) return bad('"facts" must be an object');
  if (!isObj(lock.tests)) return bad('"tests" must be an object');
  const checkFp = (v, where) => (typeof v === 'string' && FP_RE.test(v) ? null : bad(`${where} is not a 16-hex fingerprint: ${JSON.stringify(v)}`));
  for (const [id, e] of Object.entries(lock.facts)) {
    if (!ID_RE.test(id)) return bad(`facts key ${JSON.stringify(id)} is not a valid ID`);
    if (!isObj(e)) return bad(`facts.${id} must be an object`);
    for (const k of Object.keys(e)) if (!['fingerprint', 'depends', 'kind', 'assets'].includes(k)) return bad(`facts.${id} has unknown key ${JSON.stringify(k)}`);
    const r = checkFp(e.fingerprint, `facts.${id}.fingerprint`);
    if (r) return r;
    if (e.kind !== 'req' && e.kind !== 'info') return bad(`facts.${id}.kind must be "req" or "info", got ${JSON.stringify(e.kind)}`);
    if (!isObj(e.depends)) return bad(`facts.${id}.depends must be an object`);
    for (const [d, fp] of Object.entries(e.depends)) {
      if (!ID_RE.test(d)) return bad(`facts.${id}.depends key ${JSON.stringify(d)} is not a valid ID`);
      const r2 = checkFp(fp, `facts.${id}.depends.${d}`);
      if (r2) return r2;
    }
    if ('assets' in e) {
      if (!isObj(e.assets)) return bad(`facts.${id}.assets must be an object`);
      for (const [p, h] of Object.entries(e.assets)) {
        if (p === '') return bad(`facts.${id}.assets has an empty path key`);
        const r3 = checkFp(h, `facts.${id}.assets.${p}`);
        if (r3) return r3;
      }
    }
  }
  for (const [f, m] of Object.entries(lock.tests)) {
    if (!isObj(m)) return bad(`tests.${f} must be an object`);
    for (const [id, fp] of Object.entries(m)) {
      if (!ID_RE.test(id)) return bad(`tests.${f} key ${JSON.stringify(id)} is not a valid ID`);
      const r = checkFp(fp, `tests.${f}.${id}`);
      if (r) return r;
    }
  }
  return { status: 'ok', lock };
}

const byteCompare = (a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

// Hand-written so key order is byte order for every key; JSON.stringify would hoist integer-like
// keys (a test file named "2024") ahead of the rest and break the stable-diff guarantee.
function serializeLock(v, indent) {
  indent = indent || '';
  if (v !== null && typeof v === 'object') {
    const keys = Object.keys(v).sort(byteCompare);
    if (keys.length === 0) return '{}';
    const inner = indent + '  ';
    return '{\n' + keys.map((k) => `${inner}${JSON.stringify(k)}: ${serializeLock(v[k], inner)}`).join(',\n') + '\n' + indent + '}';
  }
  return JSON.stringify(v);
}

// A fact's lock entry. `assets` is written only when the fact has repo-file assets, so a lock for a
// corpus without assets is byte-identical to one written before assets existed.
function factLockEntry(f, model) {
  const depends = {};
  for (const d of f.depends) depends[d] = model.facts.get(d).stamp;
  const entry = { fingerprint: f.fp, depends, kind: f.kind };
  if (Object.keys(f.assetHashes).length) entry.assets = Object.assign({}, f.assetHashes);
  return entry;
}

function lockFromModel(model) {
  const lock = { version: 1, facts: {}, tests: {} };
  for (const f of model.factList) lock.facts[f.id] = factLockEntry(f, model);
  for (const [file, m] of model.refs) {
    lock.tests[file] = {};
    for (const id of m.keys()) lock.tests[file][id] = model.facts.get(id).stamp;
  }
  return lock;
}

function writeLock(root, lockRel, lock) {
  const file = path.join(root, lockRel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const text = serializeLock(lock) + '\n';
  const same = fs.existsSync(file) && fs.readFileSync(file, 'utf8') === text;
  if (!same) fs.writeFileSync(file, text, 'utf8');
  return !same;
}

// ---------------------------------------------------------------------------
// Staleness (§4.3) — the single implementation behind check, impact and accept
// ---------------------------------------------------------------------------

function computeStaleness(model, lock) {
  const changed = []; // {fact, why: 'new'|'changed'}
  const dependents = []; // {fact, reasons[]}
  const testRefs = []; // {file, id, why, occ}
  const orphans = []; // {id} or {id, file}

  // Why a fact's asset set or asset content differs from the lock (§4.3), with path and old/new hash.
  const assetReasons = (f, e) => {
    const locked = e.assets || {};
    const out = [];
    for (const p of Object.keys(f.assetHashes).sort(byteCompare)) {
      if (!(p in locked)) out.push(`asset ${p} was added (${f.assetHashes[p]})`);
      else if (locked[p] !== f.assetHashes[p]) out.push(`asset ${p} changed (${locked[p]} -> ${f.assetHashes[p]})`);
    }
    for (const p of Object.keys(locked).sort(byteCompare)) {
      if (!(p in f.assetHashes)) out.push(`asset ${p} was removed (was ${locked[p]})`);
    }
    return out;
  };

  for (const f of model.factList) {
    const e = lock.facts[f.id];
    if (!e) { changed.push({ fact: f, why: 'new' }); continue; }
    if (e.fingerprint !== f.fp) { changed.push({ fact: f, why: 'changed', lockedKind: e.kind, assetReasons: assetReasons(f, e) }); continue; }
    // A kind change alters what coverage counts, so it is reviewed like a body change (§4.3); the
    // lock's kind is therefore always current when check is green.
    if (e.kind !== f.kind) { changed.push({ fact: f, why: 'kind changed', lockedKind: e.kind, assetReasons: assetReasons(f, e) }); continue; }
    const reasons = assetReasons(f, e);
    const cur = new Set(f.depends.filter((d) => model.facts.has(d)));
    for (const d of [...cur].sort()) {
      if (!(d in e.depends)) reasons.push(`dependency ${d} was added`);
      else if (e.depends[d] !== model.facts.get(d).stamp) reasons.push(`dependency ${d} changed`);
    }
    for (const d of Object.keys(e.depends).sort()) {
      if (!cur.has(d)) reasons.push(`dependency ${d} was removed`);
    }
    if (reasons.length) dependents.push({ fact: f, reasons });
  }

  for (const file of [...model.refs.keys()].sort()) {
    const m = model.refs.get(file);
    for (const id of [...m.keys()].sort()) {
      const locked = lock.tests[file] && lock.tests[file][id];
      const fp = model.facts.get(id).stamp;
      if (locked === undefined) testRefs.push({ file, id, why: 'new reference', occ: m.get(id) });
      else if (locked !== fp) testRefs.push({ file, id, why: 'fact changed since the reference was accepted', occ: m.get(id) });
    }
  }

  for (const id of Object.keys(lock.facts).sort()) {
    if (!model.facts.has(id)) orphans.push({ id });
  }
  for (const file of Object.keys(lock.tests).sort()) {
    for (const id of Object.keys(lock.tests[file]).sort()) {
      const m = model.refs.get(file);
      if (!m || !m.has(id)) orphans.push({ id, file });
    }
  }
  return { changed, dependents, testRefs, orphans };
}

const isClean = (s) => !s.changed.length && !s.dependents.length && !s.testRefs.length && !s.orphans.length;

// ---------------------------------------------------------------------------
// Before text (§9) — git only supplies the text shown beside a lock-defined change
// ---------------------------------------------------------------------------

function git(root, args) {
  try {
    return childProcess.execFileSync('git', ['-C', root, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28,
    });
  } catch (_) {
    return null;
  }
}

function makeBeforeLookup(root, cfg) {
  let index = null;
  const build = () => {
    index = new Map();
    const mb = git(root, ['merge-base', cfg.baseRef, 'HEAD']);
    let rev = mb && mb.trim() ? mb.trim() : null;
    if (!rev && git(root, ['rev-parse', '--verify', 'HEAD^{commit}'])) rev = 'HEAD';
    if (!rev) return;
    const listing = git(root, ['ls-tree', '-r', '--name-only', '-z', rev, '--', ...cfg.docsPaths]);
    if (!listing) return;
    for (const p of listing.split('\0').filter((x) => /\.md$/i.test(x) && !underTranslation(cfg, x)).sort()) {
      const text = git(root, ['show', `${rev}:./${p}`]);
      if (text === null) continue;
      for (const f of parseDocument(text, p, () => {})) if (!index.has(f.id)) index.set(f.id, f.body);
    }
  };
  return (id) => {
    if (!index) build();
    return index.has(id) ? index.get(id) : null;
  };
}

// ---------------------------------------------------------------------------
// Shared command plumbing
// ---------------------------------------------------------------------------

const indentBlock = (text, pad) => text.split('\n').map((l) => (l === '' ? '' : pad + l)).join('\n');
// Errors that make a lock command (impact, accept, init) refuse: a parse error, or an asset that cannot be hashed.
const blocksLock = (e) => e.cls === 'structure' || e.cls === 'asset';
const fmtErr = (e) => (e.loc ? `${e.loc}: ${e.msg}` : e.msg);

// Loads config + model; returns {fail: [...lines]} when config is invalid (fails every command).
function load(ctx) {
  const { cfg, errors } = loadConfig(ctx.root);
  if (errors.length) return { fail: errors };
  return { cfg, model: buildModel(ctx.root, cfg) };
}

function staleLines(s, model) {
  const lines = [];
  for (const c of s.changed) lines.push(`${loc(c.fact.file, c.fact.line)}: stale: ${c.fact.id} is a ${c.why} fact${c.assetReasons && c.assetReasons.length ? ` (${c.assetReasons.join('; ')})` : ''}; review it, then accept ${c.fact.id}`);
  for (const d of s.dependents) lines.push(`${loc(d.fact.file, d.fact.line)}: stale: ${d.fact.id}: ${d.reasons.join('; ')}; review it, then accept ${d.fact.id}`);
  for (const t of s.testRefs) lines.push(`${t.file}:${t.occ[0].line}: stale: test reference to ${t.id} (${t.why}); review it, then accept ${t.id}`);
  for (const o of s.orphans) {
    lines.push(o.file ? `${o.file}: orphan: lock records a test reference to ${o.id} that no longer exists; accept ${o.id} or run init`
      : `orphan: lock has an entry for ${o.id}, which no longer exists; accept ${o.id} or run init`);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function cmdCheck(ctx, args) {
  if (args.length) return usage(ctx, 'check takes no arguments');
  const l = load(ctx);
  if (l.fail) return failWith(ctx, l.fail);
  const { cfg, model } = l;
  const problems = model.errors.map(fmtErr);

  const lockRes = loadLock(ctx.root, cfg.lockPath);
  if (lockRes.status === 'missing') problems.push(`${cfg.lockPath}: lock file is missing; run "init" to create it`);
  else if (lockRes.status === 'malformed') problems.push(`${cfg.lockPath}: lock file is malformed (${lockRes.problem}); run "init" to start over`);
  else problems.push(...staleLines(computeStaleness(model, lockRes.lock), model));

  const cov = model.coverage;
  const pct = cov.total === 0 ? 100 : (cov.covered / cov.total) * 100;
  const covLine = `coverage: ${cov.covered}/${cov.total} req facts (${cov.total === 0 ? '100' : pct.toFixed(1)}%), threshold ${cfg.coverageThreshold}%`;
  if (cov.total > 0 && cfg.coverageThreshold > 0 && cfg.testPaths.length === 0) {
    problems.push('config: testPaths is empty but req facts exist and coverageThreshold is above 0; set "testPaths" in .claude/docs-facts.json to the directories holding your tests');
  } else if (cov.covered * 100 < cfg.coverageThreshold * cov.total) {
    problems.push(`coverage ${pct.toFixed(1)}% is below the threshold ${cfg.coverageThreshold}%; uncovered req facts: ${cov.uncovered.join(', ')}`);
  }

  if (problems.length) {
    ctx.out(`FAIL: ${problems.length} problem(s)`);
    for (const p of problems) ctx.out(`  ${p}`);
    ctx.out(covLine);
    if (cov.uncovered.length) ctx.out(`uncovered req facts: ${cov.uncovered.join(', ')}`);
    return 1;
  }
  ctx.out(`OK: ${model.factList.length} facts in ${model.docFiles.length} file(s)`);
  ctx.out(covLine);
  return 0;
}

function cmdImpact(ctx, args) {
  if (args.length) return usage(ctx, 'impact takes no arguments (the baseline is the "baseRef" config key)');
  const l = load(ctx);
  if (l.fail) return failWith(ctx, l.fail);
  const { cfg, model } = l;
  const structural = model.errors.filter(blocksLock);
  if (structural.length) {
    return failWith(ctx, ['the docs cannot be read reliably; fix these first:', ...structural.map((e) => `  ${fmtErr(e)}`)]);
  }
  const lockRes = loadLock(ctx.root, cfg.lockPath);
  if (lockRes.status === 'missing') return failWith(ctx, [`${cfg.lockPath}: lock file is missing; run "init" to create it`]);
  if (lockRes.status === 'malformed') return failWith(ctx, [`${cfg.lockPath}: lock file is malformed (${lockRes.problem}); run "init" to start over`]);

  const s = computeStaleness(model, lockRes.lock);
  if (isClean(s)) return 0;
  const before = makeBeforeLookup(ctx.root, cfg);
  const out = [];
  out.push(`IMPACT: ${s.changed.length} changed/new fact(s), ${s.dependents.length + s.testRefs.length} other stale item(s), ${s.orphans.length} orphan(s)`);

  if (s.changed.length) {
    out.push('', 'CHANGED FACTS');
    for (const c of s.changed) {
      const b = before(c.fact.id);
      out.push(`${c.fact.id} (${loc(c.fact.file, c.fact.line)}) [${c.why}]`);
      if (c.lockedKind && c.lockedKind !== c.fact.kind) out.push(`  kind: ${c.lockedKind} -> ${c.fact.kind}`);
      for (const r of c.assetReasons || []) out.push(`  ${r}`);
      out.push('  before:', b === null ? '    (no before text)' : indentBlock(b, '    '));
      out.push('  after:', indentBlock(c.fact.body, '    '));
    }
  }
  if (s.dependents.length) {
    out.push('', 'STALE DEPENDENTS (review whether the changed dependency alters their meaning)');
    for (const d of s.dependents) {
      out.push(`${d.fact.id} (${loc(d.fact.file, d.fact.line)}): ${d.reasons.join('; ')}`);
      out.push(indentBlock(d.fact.body, '    '));
    }
  }
  if (s.testRefs.length) {
    out.push('', 'STALE TEST REFERENCES (review whether the test still matches the fact)');
    for (const t of s.testRefs) {
      out.push(`${t.file}: ${t.id} (${t.why})`);
      for (const o of t.occ.slice(0, 3)) out.push(`    ${t.file}:${o.line}: ${o.text}`);
      if (t.occ.length > 3) out.push(`    (+${t.occ.length - 3} more line(s))`);
      out.push(`  fact ${t.id} (${loc(model.facts.get(t.id).file, model.facts.get(t.id).line)}):`);
      out.push(indentBlock(model.facts.get(t.id).body, '    '));
    }
  }
  if (s.orphans.length) {
    out.push('', 'ORPHANS (lock entries naming something that no longer exists; accept the ID to drop them)');
    for (const o of s.orphans) out.push(o.file ? `${o.file}: ${o.id} (test reference gone)` : `${o.id} (fact gone)`);
  }
  for (const line of out) ctx.out(line);
  return 0;
}

function cmdAccept(ctx, args) {
  if (args.length === 0) return usage(ctx, 'accept needs at least one ID');
  const l = load(ctx);
  if (l.fail) return failWith(ctx, l.fail);
  const { cfg, model } = l;
  const structural = model.errors.filter(blocksLock);
  if (structural.length) {
    return failWith(ctx, ['nothing accepted; the docs cannot be read reliably, fix these first:', ...structural.map((e) => `  ${fmtErr(e)}`)]);
  }
  const lockRes = loadLock(ctx.root, cfg.lockPath);
  if (lockRes.status === 'missing') return failWith(ctx, [`${cfg.lockPath}: lock file is missing; run "init" to create it`]);
  if (lockRes.status === 'malformed') return failWith(ctx, [`${cfg.lockPath}: lock file is malformed (${lockRes.problem}); run "init" to start over`]);

  const lock = JSON.parse(JSON.stringify(lockRes.lock));
  const ids = [...new Set(args)].sort();
  const unknown = [];
  for (const id of ids) {
    const f = model.facts.get(id);
    let touchedOrphan = false;
    if (f) {
      lock.facts[id] = factLockEntry(f, model);
    } else if (id in lock.facts) {
      delete lock.facts[id];
      touchedOrphan = true;
    }
    for (const file of Object.keys(lock.tests)) {
      const m = model.refs.get(file);
      const live = !!(m && m.has(id));
      if (f && live) {
        lock.tests[file][id] = f.stamp;
      } else if (id in lock.tests[file]) {
        delete lock.tests[file][id];
        touchedOrphan = true;
      }
    }
    if (f) {
      for (const [file, m] of model.refs) {
        if (m.has(id)) {
          lock.tests[file] = lock.tests[file] || {};
          lock.tests[file][id] = f.stamp;
        }
      }
    }
    if (!f && !touchedOrphan) unknown.push(id);
  }
  if (unknown.length) {
    return failWith(ctx, [`nothing accepted; unknown ID(s): ${unknown.join(', ')} (no such fact and no orphan lock entry)`]);
  }
  for (const file of Object.keys(lock.tests)) if (Object.keys(lock.tests[file]).length === 0) delete lock.tests[file];
  const wrote = writeLock(ctx.root, cfg.lockPath, lock);
  ctx.out(`accepted: ${ids.join(', ')} (${wrote ? `${cfg.lockPath} updated` : 'already up to date, no change'})`);
  return 0;
}

function cmdInit(ctx, args) {
  if (args.length) return usage(ctx, 'init takes no arguments');
  const l = load(ctx);
  if (l.fail) return failWith(ctx, l.fail);
  const { cfg, model } = l;
  const structural = model.errors.filter(blocksLock);
  if (structural.length) {
    return failWith(ctx, ['lock not written; the docs cannot be read reliably, fix these first:', ...structural.map((e) => `  ${fmtErr(e)}`)]);
  }
  writeLock(ctx.root, cfg.lockPath, lockFromModel(model));
  ctx.out(`init: wrote ${cfg.lockPath} (${model.factList.length} facts, ${[...model.refs.values()].reduce((n, m) => n + m.size, 0)} test references)`);
  return 0;
}

// ---------------------------------------------------------------------------
// Translation (§14) — a generated, human-only copy; never read by check, never touches the lock
// ---------------------------------------------------------------------------

const LANG_RE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const TR_HEADER_PREFIX = '<!-- GENERATED';

function translationDir(cfg, lang) { return `${cfg.translationPath}/${lang}`; }

function renderTranslationFile(lang, srcFile, entries) {
  const out = [
    `${TR_HEADER_PREFIX} by docs-facts.cjs translate-apply; language: ${lang}; source: ${srcFile}. Human-only copy: never edit by hand. To correct anything, fix the English fact, then run translate-plan and translate-apply. -->`,
    '',
  ];
  for (const e of entries) out.push(`### ${e.id} — ${e.title}`, `source: ${e.fp} ${e.tfp}`, e.body, '');
  return out.join('\n');
}

// Reads the whole translation tree of one language: id -> {id, title, fp, body, file}, where `file`
// is the SOURCE path the entry currently sits under. Returns errors when a file is not in the
// generated shape (hand-edited): the fix is to delete that file and re-plan.
function loadTranslation(root, cfg, lang) {
  const dir = translationDir(cfg, lang);
  const entries = new Map();
  const errors = [];
  const files = [];
  walkFiles(root, dir, files);
  for (const f of files.filter((x) => /\.md$/i.test(x))) {
    const srcFile = f.slice(dir.length + 1);
    const lines = fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n').split('\n');
    if (lines[lines.length - 1] === '') lines.pop();
    const bad = (n, msg) => errors.push(`${loc(f, n)}: ${msg}; the file is generated, delete it and run translate-plan again`);
    if (!lines.length || !lines[0].startsWith(TR_HEADER_PREFIX)) { bad(1, 'missing the generated-file header'); continue; }
    let cur = null;
    const finish = () => {
      if (!cur) return;
      const body = cur.body.join('\n').replace(/^\n+|\s+$/g, '');
      if (body === '') bad(cur.n, `entry ${cur.id} has an empty body`);
      else if (entries.has(cur.id)) bad(cur.n, `duplicate translated entry ${cur.id} (also in ${entries.get(cur.id).file})`);
      else entries.set(cur.id, { id: cur.id, title: cur.title, fp: cur.fp, tfp: cur.tfp, body, file: srcFile });
      cur = null;
    };
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('### ')) {
        finish();
        const m = /^### (\S+) — (.+)$/.exec(line);
        const sm = /^source: ([0-9a-f]{16}) ([0-9a-f]{16})$/.exec(lines[i + 1] || '');
        if (!m || !ID_RE.test(m[1]) || !sm) { bad(i + 1, 'malformed translated entry (expected "### <ID> — <title>" then "source: <16-hex body fingerprint> <16-hex title token>")'); continue; }
        cur = { id: m[1], title: m[2].trim(), fp: sm[1], tfp: sm[2], n: i + 1, body: [] };
        i++;
      } else if (cur) {
        cur.body.push(line);
      } else if (line.trim() !== '') {
        bad(i + 1, 'content outside a translated entry');
      }
    }
    finish();
  }
  return { entries, errors };
}

// Shared by translate-plan / translate-apply: validates the language, loads config + a readable
// corpus + the existing translation. Returns {fail} or the loaded state.
function loadTranslationState(ctx, lang) {
  if (!LANG_RE.test(lang || '')) return { fail: [`language ${JSON.stringify(lang)} must be a code like "ru" or "pt-BR"`] };
  const l = load(ctx);
  if (l.fail) return { fail: l.fail };
  const { cfg, model } = l;
  const structural = model.errors.filter((e) => e.cls === 'structure');
  if (structural.length) return { fail: ['the docs cannot be read reliably; fix these first:', ...structural.map((e) => `  ${fmtErr(e)}`)] };
  const tr = loadTranslation(ctx.root, cfg, lang);
  if (tr.errors.length) return { fail: tr.errors };
  return { cfg, model, lang, existing: tr.entries };
}

function cmdTranslatePlan(ctx, args) {
  if (args.length !== 1) return usage(ctx, 'translate-plan needs exactly one argument: the language code');
  const st = loadTranslationState(ctx, args[0]);
  if (st.fail) return failWith(ctx, st.fail);
  const { cfg, model, lang, existing } = st;
  const todo = [];
  const moves = [];
  for (const f of model.factList) {
    const e = existing.get(f.id);
    // The title token lives only in the translation tree (never the lock): a renamed English title
    // is planned like a changed body, so the translated title cannot silently go stale (§14).
    if (!e) todo.push({ fact: f, why: 'new' });
    else if (e.fp !== f.fp) todo.push({ fact: f, why: 'changed' });
    else if (e.tfp !== fingerprint(f.title)) todo.push({ fact: f, why: 'title changed' });
    if (e && e.file !== f.file) moves.push({ id: f.id, from: e.file, to: f.file });
  }
  const drops = [...existing.keys()].filter((id) => !model.facts.has(id)).sort();
  const shown = todo.slice(0, cfg.translationChunk);
  ctx.out(`TRANSLATE-PLAN ${lang}: ${todo.length} to translate (${shown.length} listed), ${drops.length} to drop, ${moves.length} to move`);
  for (const t of shown) {
    ctx.out(`FACT ${t.fact.id} (${t.fact.file}) [${t.why}]`);
    ctx.out(`  title: ${t.fact.title}`);
    ctx.out('  body:');
    ctx.out(indentBlock(t.fact.body, '    '));
  }
  // DROP/MOVE need no agent work (translate-apply handles all of them), so they are capped like
  // facts and the rest is only counted.
  for (const id of drops.slice(0, cfg.translationChunk)) ctx.out(`DROP ${id}`);
  if (drops.length > cfg.translationChunk) ctx.out(`... and ${drops.length - cfg.translationChunk} more DROP`);
  for (const m of moves.slice(0, cfg.translationChunk)) ctx.out(`MOVE ${m.id}: ${m.from} -> ${m.to}`);
  if (moves.length > cfg.translationChunk) ctx.out(`... and ${moves.length - cfg.translationChunk} more MOVE`);
  if (todo.length > shown.length) ctx.out(`REMAINING: ${todo.length - shown.length} more; run translate-apply, then translate-plan again`);
  return 0;
}

function cmdTranslateApply(ctx, args) {
  if (args.length !== 2) return usage(ctx, 'translate-apply needs exactly two arguments: the language code and the translations JSON file');
  const st = loadTranslationState(ctx, args[0]);
  if (st.fail) return failWith(ctx, st.fail);
  const { cfg, model, lang, existing } = st;
  let input;
  try { input = JSON.parse(fs.readFileSync(path.resolve(args[1]), 'utf8').replace(/^﻿/, '')); } catch (e) {
    return failWith(ctx, [`cannot read translations ${JSON.stringify(args[1])}: ${e.message}`]);
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return failWith(ctx, ['the translations file must be one JSON object mapping fact ID -> text, or ID -> {"title", "body"}']);
  }
  // Validate everything before any write: a bad batch changes nothing.
  const problems = [];
  const fresh = new Map();
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  for (const id of Object.keys(input).sort()) {
    const f = model.facts.get(id);
    if (!f) { problems.push(`${id}: names no fact`); continue; }
    const v = input[id];
    if (isObj(v) && Object.keys(v).some((k) => k !== 'title' && k !== 'body')) { problems.push(`${id}: only "title" and "body" are allowed`); continue; }
    const body = typeof v === 'string' ? v : (isObj(v) ? v.body : undefined);
    const title = isObj(v) && 'title' in v ? v.title : f.title;
    if (typeof body !== 'string' || body.trim() === '') { problems.push(`${id}: translated body must be a non-empty string`); continue; }
    if (typeof title !== 'string' || title.trim() === '' || /[\r\n]/.test(title)) { problems.push(`${id}: translated title must be a non-empty single line`); continue; }
    const text = body.replace(/\r\n/g, '\n').replace(/^\n+|\s+$/g, '');
    if (text.split('\n').some((l) => l.startsWith('### '))) { problems.push(`${id}: a translated body must not contain a line starting with "### "`); continue; }
    fresh.set(id, { id, title: title.trim(), fp: f.fp, tfp: fingerprint(f.title), body: text, file: f.file });
  }
  if (problems.length) return failWith(ctx, ['nothing written:', ...problems.map((p) => `  ${p}`)]);

  // Final entry per live fact: a fresh translation wins; otherwise the existing entry is kept as is
  // (its OLD fingerprint, so a still-untranslated changed fact stays in the plan); facts gone from
  // the source are dropped; every kept entry follows its fact's current source file.
  const byFile = new Map();
  let dropped = 0;
  for (const id of existing.keys()) if (!model.facts.has(id)) dropped++;
  for (const f of model.factList) {
    const e = fresh.get(f.id) || existing.get(f.id);
    if (!e) continue;
    if (!byFile.has(f.file)) byFile.set(f.file, []);
    byFile.get(f.file).push(e);
  }
  const dir = translationDir(cfg, lang);
  const wanted = new Map();
  for (const [src, list] of byFile) wanted.set(`${dir}/${src}`, renderTranslationFile(lang, src, list));
  const present = [];
  walkFiles(ctx.root, dir, present);
  let written = 0;
  let removed = 0;
  // Only generated .md files are ever deleted or overwritten; anything else under the language
  // directory is not ours.
  for (const f of present) {
    if (/\.md$/i.test(f) && !wanted.has(f)) { fs.unlinkSync(path.join(ctx.root, f)); removed++; }
  }
  for (const [f, text] of wanted) {
    const abs = path.join(ctx.root, f);
    if (fs.existsSync(abs) && fs.readFileSync(abs, 'utf8') === text) continue;
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    // temp + rename per file: a crash never leaves a half-written translation file.
    const tmp = `${abs}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, abs);
    written++;
  }
  // Prune directories left empty by removed files, never the language root itself.
  const prune = (rel) => {
    let ents;
    try { ents = fs.readdirSync(path.join(ctx.root, rel), { withFileTypes: true }); } catch (_) { return; }
    for (const e of ents) if (e.isDirectory()) prune(`${rel}/${e.name}`);
    if (rel !== dir && fs.readdirSync(path.join(ctx.root, rel)).length === 0) fs.rmdirSync(path.join(ctx.root, rel));
  };
  prune(dir);
  ctx.out(`translate-apply ${lang}: ${fresh.size} translated, ${dropped} dropped, ${written} file(s) written, ${removed} file(s) removed`);
  return 0;
}

// ---------------------------------------------------------------------------
// Consistency scopes and packs (§13): `scopes`, `pack`. Self-contained on purpose.
// ---------------------------------------------------------------------------

// The scope of a governed file: first-level folder under its (longest matching) docsPaths root, or
// the root itself for a file directly in it.
function scopeOfFile(file, roots) {
  let best = null;
  for (const r of roots) {
    const prefix = r === '.' ? '' : r + '/';
    if (file.startsWith(prefix) && (best === null || r.length > best.length)) best = r;
  }
  const prefix = best === '.' ? '' : best + '/';
  const rest = file.slice(prefix.length);
  const i = rest.indexOf('/');
  return i === -1 ? best : (prefix + rest.slice(0, i));
}

// Whole files, in path order, filled greedily up to maxFacts; a file is never split, so a single
// file over the cap becomes a pack of its own.
function buildScopes(model, cfg) {
  const byScope = new Map(); // scope -> Map(file -> facts[])
  for (const f of model.docFiles) {
    const facts = model.factList.filter((x) => x.file === f);
    if (!facts.length) continue;
    const sc = scopeOfFile(f, cfg.docsPaths);
    if (!byScope.has(sc)) byScope.set(sc, new Map());
    byScope.get(sc).set(f, facts);
  }
  const scopes = [];
  for (const name of [...byScope.keys()].sort(byteCompare)) {
    const packs = [];
    let cur = null;
    for (const [file, facts] of byScope.get(name)) {
      if (cur && cur.count + facts.length > cfg.consistency.maxFactsPerPack) cur = null;
      if (!cur) { cur = { files: [], count: 0 }; packs.push(cur); }
      cur.files.push({ file, facts });
      cur.count += facts.length;
    }
    scopes.push({ name, packs, count: packs.reduce((n, p) => n + p.count, 0) });
  }
  return scopes;
}

function loadScopes(ctx) {
  const l = load(ctx);
  if (l.fail) return { fail: l.fail };
  // A limit error (an over-cap file, an oversized fact) is refused too: the per-file limit is what
  // bounds a pack when a single file exceeds maxFactsPerPack.
  const blocking = l.model.errors.filter((e) => e.cls === 'structure' || e.cls === 'limit');
  if (blocking.length) {
    return { fail: ['the docs cannot be packed reliably, fix these first:', ...blocking.map((e) => `  ${fmtErr(e)}`)] };
  }
  return { cfg: l.cfg, model: l.model, scopes: buildScopes(l.model, l.cfg) };
}

function cmdScopes(ctx, args) {
  if (args.length) return usage(ctx, 'scopes takes no arguments');
  const r = loadScopes(ctx);
  if (r.fail) return failWith(ctx, r.fail);
  if (r.scopes.length === 0) { ctx.out('no scopes: the corpus holds no facts'); return 0; }
  for (const s of r.scopes) {
    const nFiles = s.packs.reduce((n, p) => n + p.files.length, 0);
    ctx.out(`${s.name}\t${nFiles} file(s)\t${s.count} fact(s)\t${s.packs.length} pack(s)`);
  }
  return 0;
}

function cmdPack(ctx, args) {
  let scopeName = null;
  let part = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--part') {
      const v = args[i + 1];
      if (v === undefined || !/^[1-9][0-9]*$/.test(v) || part !== null) return usage(ctx, '--part needs one integer >= 1');
      part = Number(v);
      i++;
    } else if (scopeName === null && !args[i].startsWith('--')) {
      scopeName = args[i];
    } else {
      return usage(ctx, `unexpected argument ${JSON.stringify(args[i])}`);
    }
  }
  if (scopeName === null) return usage(ctx, 'pack needs a scope (see "scopes")');
  const r = loadScopes(ctx);
  if (r.fail) return failWith(ctx, r.fail);
  const scope = r.scopes.find((s) => s.name === scopeName);
  if (!scope) return failWith(ctx, [`unknown scope ${JSON.stringify(scopeName)} (known: ${r.scopes.map((s) => s.name).join(', ') || 'none'})`]);
  const total = scope.packs.length;
  if (part === null && total > 1) {
    return failWith(ctx, [`scope ${scopeName} is split into ${total} packs; name one with --part 1..${total}`]);
  }
  const n = part === null ? 1 : part;
  if (n > total) return failWith(ctx, [`scope ${scopeName} has ${total} pack(s); --part ${n} does not exist`]);
  const pack = scope.packs[n - 1];

  const inPack = new Set();
  for (const f of pack.files) for (const x of f.facts) inPack.add(x.id);
  // Boundary neighbours: outside the pack, linked by a depends edge in either direction.
  const context = new Map(); // id -> reasons[]
  const note = (id, why) => { if (!context.has(id)) context.set(id, []); context.get(id).push(why); };
  for (const fact of r.model.factList) {
    if (inPack.has(fact.id)) {
      for (const d of fact.depends) if (!inPack.has(d)) note(d, `dependency of ${fact.id}`);
    } else {
      for (const d of fact.depends) if (inPack.has(d)) note(fact.id, `depends on ${d}`);
    }
  }
  // Bounded and deterministic (ID order): a hub fact many others depend on must not turn a pack
  // into a read-everything dump. Omitted IDs are listed, without bodies.
  const allCtxIds = [...context.keys()].sort(byteCompare);
  const ctxIds = allCtxIds.slice(0, r.cfg.consistency.maxContextFacts);
  const omitted = allCtxIds.slice(ctxIds.length);

  const out = [];
  out.push(`PACK ${scopeName}${total > 1 ? ` part ${n}/${total}` : ''}: ${pack.count} fact(s), ${ctxIds.length} context fact(s)`);
  const emit = (f, extra) => {
    out.push('', `### ${f.id} — ${f.title}`, `- **kind:** ${f.kind}`);
    if (f.depends.length) out.push(`- **depends:** ${f.depends.join(', ')}`);
    if (extra) out.push(`- **context:** ${extra}`);
    out.push('', f.body);
  };
  for (const f of pack.files) {
    out.push('', `FILE ${f.file}`);
    for (const x of f.facts) emit(x, null);
  }
  if (ctxIds.length) {
    out.push('', 'CONTEXT (outside this pack; compare against the facts above, report nothing about context facts alone)');
    for (const id of ctxIds) {
      const f = r.model.facts.get(id);
      emit(f, `${f.file}; ${[...new Set(context.get(id))].join('; ')}`);
    }
  }
  if (omitted.length) out.push('', `CONTEXT truncated: ${ctxIds.length} of ${allCtxIds.length} shown; omitted: ${omitted.join(', ')}`);
  for (const line of out) ctx.out(line);
  return 0;
}

// ---------------------------------------------------------------------------
// Search (§9): `toc`, `find`, `show`. Bounded by the `search.*` config caps, deterministic, plain
// text: an agent looks facts up without ever reading a whole file or the whole corpus. Read-only.
// ---------------------------------------------------------------------------

// Search needs only a readable corpus: limit errors do not stop a lookup, structure errors do (a
// half-parsed fact would be shown wrongly).
function loadSearch(ctx) {
  const l = load(ctx);
  if (l.fail) return { fail: l.fail };
  const structural = l.model.errors.filter((e) => e.cls === 'structure');
  if (structural.length) return { fail: ['the docs cannot be searched reliably; fix these first:', ...structural.map((e) => `  ${fmtErr(e)}`)] };
  return { cfg: l.cfg, model: l.model };
}

function cmdToc(ctx, args) {
  if (args.length > 1) return usage(ctx, 'toc takes at most one argument: an area (see the first-level names it prints)');
  const r = loadSearch(ctx);
  if (r.fail) return failWith(ctx, r.fail);
  const scopes = buildScopes(r.model, r.cfg);
  const area = args.length ? args[0] : null;
  let chosen = scopes;
  if (area !== null) {
    chosen = scopes.filter((s) => s.name === area);
    if (!chosen.length) return failWith(ctx, [`unknown area ${JSON.stringify(area)} (known: ${scopes.map((s) => s.name).join(', ') || 'none'})`]);
  }
  // Each line remembers its area so a truncation line can name the areas that were cut.
  const lines = [];
  for (const s of chosen) {
    const nFiles = s.packs.reduce((n, p) => n + p.files.length, 0);
    lines.push({ area: s.name, text: `AREA ${s.name} (${nFiles} file(s), ${s.count} fact(s))` });
    for (const p of s.packs) {
      for (const f of p.files) {
        lines.push({ area: s.name, text: `  FILE ${f.file}` });
        for (const x of f.facts) lines.push({ area: s.name, text: `    ${x.id} — ${x.title}` });
      }
    }
  }
  if (!lines.length) { ctx.out('no facts: the corpus holds none'); return 0; }
  const cap = r.cfg.search.maxTocLines;
  for (const l of lines.slice(0, cap)) ctx.out(l.text);
  if (lines.length > cap) {
    const cut = [...new Set(lines.slice(cap).map((l) => l.area))];
    const named = cut.slice(0, 20).join(', ') + (cut.length > 20 ? `, ... (+${cut.length - 20} more)` : '');
    ctx.out(`TOC truncated: ${cap} of ${lines.length} lines shown; narrow with "toc <area>"; areas cut: ${named}`);
  }
  return 0;
}

function cmdFind(ctx, args) {
  if (args.length === 0) return usage(ctx, 'find needs at least one word');
  // An empty word is a substring of everything: it would match the whole corpus under a meaningless header.
  if (args.some((w) => w.trim() === '')) return usage(ctx, 'find words must not be empty or whitespace-only');
  const r = loadSearch(ctx);
  if (r.fail) return failWith(ctx, r.fail);
  const words = args.map((w) => w.toLowerCase());
  const hits = [];
  for (const f of r.model.factList) {
    const title = f.title.toLowerCase();
    const hay = title + '\n' + f.body.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    // Title-hits first: a fact whose title contains any of the words outranks a body-only match.
    hits.push({ fact: f, rank: words.some((w) => title.includes(w)) ? 0 : 1 });
  }
  hits.sort((a, b) => a.rank - b.rank || byteCompare(a.fact.id, b.fact.id));
  const cap = r.cfg.search.maxResults;
  ctx.out(`FIND ${JSON.stringify(args.join(' '))}: ${hits.length} match(es), ${Math.min(hits.length, cap)} shown`);
  for (const h of hits.slice(0, cap)) ctx.out(`${h.fact.id} — ${h.fact.title} (${loc(h.fact.file, h.fact.line)})`);
  if (hits.length > cap) ctx.out(`... ${hits.length - cap} more result(s); add words to narrow`);
  return 0;
}

function cmdShow(ctx, args) {
  let id = null;
  let deps = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--deps') {
      const v = args[i + 1];
      if (v === undefined || !/^[0-9]+$/.test(v) || deps !== null) return usage(ctx, '--deps needs one integer >= 0');
      deps = Number(v);
      i++;
    } else if (id === null && !args[i].startsWith('--')) {
      id = args[i];
    } else {
      return usage(ctx, `unexpected argument ${JSON.stringify(args[i])}`);
    }
  }
  if (id === null) return usage(ctx, 'show needs a fact ID');
  const r = loadSearch(ctx);
  if (r.fail) return failWith(ctx, r.fail);
  const f = r.model.facts.get(id);
  if (!f) return failWith(ctx, [`unknown fact ${JSON.stringify(id)}; use "find" or "toc" to look it up`]);
  const depth = deps === null ? 0 : deps;
  if (depth > r.cfg.search.maxDepth) return failWith(ctx, [`--deps ${depth} is over the limit search.maxDepth = ${r.cfg.search.maxDepth}`]);
  const cap = r.cfg.search.maxResults;

  const emit = (x, head) => {
    ctx.out(`${head} ${x.id} — ${x.title} (${loc(x.file, x.line)})`);
    ctx.out(`- **kind:** ${x.kind}`);
    if (x.depends.length) ctx.out(`- **depends:** ${x.depends.join(', ')}`);
    if (x.assets.length) ctx.out(`- **assets:** ${x.assets.map((a) => a.ref).join(', ')}`);
    ctx.out('');
    ctx.out(x.body);
  };
  emit(f, 'FACT');

  // Breadth-first over depends, each dependency once, in ID order within a level.
  const seen = new Set([id]);
  let level = [id];
  const found = []; // {fact, depth}
  for (let d = 1; d <= depth; d++) {
    const next = [];
    for (const cur of level) for (const dep of r.model.facts.get(cur).depends) if (!seen.has(dep)) { seen.add(dep); next.push(dep); }
    next.sort(byteCompare);
    for (const n of next) found.push({ fact: r.model.facts.get(n), depth: d });
    level = next;
  }
  for (const x of found.slice(0, cap)) { ctx.out(''); emit(x.fact, `DEPENDENCY (depth ${x.depth})`); }
  if (found.length > cap) ctx.out(`\n... ${found.length - cap} more dependenc(ies) not shown; lower --deps`);

  const dependents = r.model.factList.filter((x) => x.depends.includes(id)).map((x) => x.id).sort(byteCompare);
  ctx.out('');
  ctx.out(dependents.length ? `DEPENDENTS (direct): ${dependents.slice(0, cap).join(', ')}${dependents.length > cap ? `, ... (${dependents.length - cap} more)` : ''}` : 'DEPENDENTS (direct): none');
  return 0;
}

function failWith(ctx, lines) {
  for (const x of lines) ctx.err(x.startsWith('config:') || x.startsWith(' ') ? x : `ERROR: ${x}`);
  return 1;
}

function usage(ctx, msg) {
  if (msg) ctx.err(`ERROR: ${msg}`);
  ctx.err('usage: docs-facts.cjs [--root <dir>] check | impact | accept <ID...> | init | scopes | pack <scope> [--part N] | toc [<area>] | find <words...> | show <ID> [--deps N] | translate-plan <lang> | translate-apply <lang> <file>');
  return 2;
}

// Extension point: a later command is one more entry here, taking (ctx, args) and returning an
// exit code; ctx carries {root, out, err}.
const COMMANDS = { check: cmdCheck, impact: cmdImpact, accept: cmdAccept, init: cmdInit, scopes: cmdScopes, pack: cmdPack,
  toc: cmdToc, find: cmdFind, show: cmdShow,
  'translate-plan': cmdTranslatePlan, 'translate-apply': cmdTranslateApply,
};

function main(argv, io) {
  const ctx = { root: process.cwd(), out: io.out, err: io.err };
  const args = argv.slice();
  if (args[0] === '--root') {
    if (args.length < 2) return usage(ctx, '--root needs a directory');
    ctx.root = path.resolve(args[1]);
    args.splice(0, 2);
  }
  const cmd = args.shift();
  if (!cmd || !Object.prototype.hasOwnProperty.call(COMMANDS, cmd)) {
    return usage(ctx, cmd ? `unknown command ${JSON.stringify(cmd)}` : 'no command given');
  }
  return COMMANDS[cmd](ctx, args);
}

module.exports = {
  main, COMMANDS, loadConfig, parseDocument, fingerprint, buildModel, loadLock, serializeLock,
  lockFromModel, writeLock, computeStaleness, makeBeforeLookup,
};

if (require.main === module) {
  const code = main(process.argv.slice(2), {
    out: (s) => process.stdout.write(s + '\n'),
    err: (s) => process.stderr.write(s + '\n'),
  });
  process.exitCode = code;
}

#!/usr/bin/env node
// VENDORED from agent-core@v2.66.1 — do not edit here; open a task in agent-core
// docs-facts.cjs — the checker for the opt-in `stack/docs` layer.
//
// Owns: parsing governed docs into facts, fingerprints, the lock file, the staleness rules, test
// coverage, limits, and the commands `check`, `impact`, `accept`, `init`, `baseline`, `scopes`, `pack`, and the bounded search commands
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
// Linked repositories (§8, §18): an optional `linkedRepositories` config list names other repositories
// whose lock files are committed here as copies. `check` and `accept` read only those copies (offline);
// the two network commands `linked-fetch` and `linked-compare` are self-contained in the section banner
// "Linked repositories" and are the only code that touches the network.
//
// Requirements layer (stack/requirements): the opt-in `requirements` config (`path` or `linked`,
// `implementers`) adds the implements/implemented-by checks to `check`; the command `requirements-gate`
// (section banner "Requirements change gate") is the offline job body of the merge-request gate.
//
// Deliberately NOT here: any hook wiring, CI wiring or bootstrap seeding (separate pieces), and any
// command beyond those listed above. New commands are added to the COMMANDS table at the bottom, each
// reusing the shared model builders (loadConfig / buildModel / loadLock / ...), so a later command
// never needs to touch the existing ones.
//
// Node core only (no third-party dependency), no build step. Run from the repository root:
//   node docs-facts.cjs [--root <dir>] check | impact | accept <ID...> | init | baseline
//     | scopes | pack <scope> [--part N] | toc [<area>] | find <words...> | show <ID> [--deps N]
//     | translate-plan <lang> | translate-apply <lang> <file> | linked-fetch [--out <dir>] | linked-compare
//     | requirements-gate
// `--root` overrides the working directory as the repository root (used by tests).
// Exit: 0 success; 1 the command found failures or refused; 2 usage error.

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');
const http = require('http');
const https = require('https');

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
    linkedRepositories: [],
    requirements: null, // {path, linked, implementers} when the opt-in requirements check is active (path xor linked)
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

// The optional `linkedRepositories` list (docs-facts.md section 18). Each entry names the producer's
// GitLab project path, the branch whose head holds the lock, where the committed copy lives here and,
// optionally, where the lock lives in the producer. A project or copy path named twice is refused: one
// copy file cannot hold two repositories, and one repository has one copy.
function parseLinkedRepositories(v, errors) {
  const key = 'linkedRepositories';
  if (!Array.isArray(v)) { errors.push(`config: ${key} must be an array of linked-repository entries`); return []; }
  const out = [];
  const seenProject = new Set();
  const seenCopy = new Set();
  v.forEach((e, i) => {
    const at = `${key}[${i}]`;
    if (e === null || typeof e !== 'object' || Array.isArray(e)) { errors.push(`config: ${at} must be an object`); return; }
    const known = ['project', 'branch', 'copyPath', 'lockPath'];
    for (const k of Object.keys(e)) if (!known.includes(k)) errors.push(`config: unknown key "${at}.${k}" (known: ${known.join(', ')})`);
    const before = errors.length;
    const entry = { project: null, branch: null, copyPath: null, lockPath: 'docs/facts.lock' };
    if (typeof e.project !== 'string' || !/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(e.project)) {
      errors.push(`config: ${at}.project must be a GitLab project path such as "group/project", got ${JSON.stringify(e.project)}`);
    } else entry.project = e.project;
    if (typeof e.branch !== 'string' || !/^[^\s-]\S*$/.test(e.branch)) {
      errors.push(`config: ${at}.branch must be a non-empty branch name without whitespace, got ${JSON.stringify(e.branch)}`);
    } else entry.branch = e.branch;
    const cp = normalizeRelPath(e.copyPath, `${at}.copyPath`, errors);
    if (cp !== null) entry.copyPath = cp;
    if ('lockPath' in e) {
      const lp = normalizeRelPath(e.lockPath, `${at}.lockPath`, errors);
      if (lp !== null) entry.lockPath = lp;
    }
    if (errors.length !== before) return;
    if (seenProject.has(entry.project)) { errors.push(`config: ${at}.project ${JSON.stringify(entry.project)} is named twice`); return; }
    if (seenCopy.has(entry.copyPath)) { errors.push(`config: ${at}.copyPath ${JSON.stringify(entry.copyPath)} is named twice`); return; }
    seenProject.add(entry.project);
    seenCopy.add(entry.copyPath);
    out.push(entry);
  });
  return out;
}

// The optional `requirements` object (stack/requirements; REQ-CHK-1, REQ-XR-1, REQ-XR-9): the package is
// either a local directory (`path`) or the facts of a linked repository's lock copy (`linked`), never both.
// `implementers` (package side only) lists the repositories that implement the package. Returns the
// normalized {path, linked, implementers} or null after pushing every error that was found.
const IMPLEMENTER_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
function parseRequirements(r, cfg, errors) {
  if (r === null || typeof r !== 'object' || Array.isArray(r)) { errors.push('config: requirements must be an object'); return null; }
  const before = errors.length;
  for (const k of Object.keys(r)) {
    if (!['path', 'linked', 'implementers', 'baseline'].includes(k)) errors.push(`config: unknown key "requirements.${k}" (known: path, linked, implementers, baseline)`);
  }
  const out = { path: null, linked: null, implementers: null };
  if ('path' in r && 'linked' in r) errors.push('config: requirements.path and requirements.linked are both set; exactly one of them is allowed');
  else if (!('path' in r) && !('linked' in r)) errors.push('config: requirements needs the key "path" (the requirements package directory) or the key "linked" (a linked repository that holds the package)');
  else if ('path' in r) out.path = normalizeRelPath(r.path, 'requirements.path', errors);
  else if (typeof r.linked !== 'string') errors.push(`config: requirements.linked must be the project path of a linkedRepositories entry, got ${JSON.stringify(r.linked)}`);
  else if (!cfg.linkedRepositories.some((e) => e.project === r.linked)) {
    errors.push(`config: requirements.linked ${JSON.stringify(r.linked)} names no entry of linkedRepositories`);
  } else out.linked = r.linked;
  // The adoption baseline file (opt-in, REQ-BASE-1, REQ-XR-28): allowed with `path` and with `linked` alike.
  if ('baseline' in r) {
    const b = normalizeRelPath(r.baseline, 'requirements.baseline', errors);
    if (b !== null) out.baseline = b;
  }
  if ('implementers' in r) {
    const key = 'requirements.implementers';
    if ('linked' in r) errors.push(`config: ${key} cannot be set together with requirements.linked; only the repository that keeps the package lists its implementers`);
    if (!Array.isArray(r.implementers) || r.implementers.length === 0) {
      errors.push(`config: ${key} must be a non-empty array of implementing-repository entries`);
    } else {
      const list = [];
      const names = new Set();
      const projects = new Set();
      let selfSeen = false;
      r.implementers.forEach((e, i) => {
        const at = `${key}[${i}]`;
        if (e === null || typeof e !== 'object' || Array.isArray(e)) { errors.push(`config: ${at} must be an object`); return; }
        for (const k of Object.keys(e)) if (!['name', 'project', 'self'].includes(k)) errors.push(`config: unknown key "${at}.${k}" (known: name, project, self)`);
        const entry = { name: null, project: null, self: false };
        let ok = true;
        if (typeof e.name !== 'string' || !IMPLEMENTER_NAME_RE.test(e.name)) {
          errors.push(`config: ${at}.name must match [a-z0-9]+(-[a-z0-9]+)*, got ${JSON.stringify(e.name)}`); ok = false;
        } else if (names.has(e.name)) { errors.push(`config: ${at}.name ${JSON.stringify(e.name)} is used twice`); ok = false; }
        else entry.name = e.name;
        if (('project' in e) === ('self' in e)) { errors.push(`config: ${at} needs exactly one of "project" and "self"`); ok = false; }
        else if ('self' in e) {
          if (e.self !== true) { errors.push(`config: ${at}.self must be true, got ${JSON.stringify(e.self)}`); ok = false; }
          else if (selfSeen) { errors.push(`config: ${at}.self is used twice`); ok = false; }
          else entry.self = true;
        } else if (typeof e.project !== 'string' || !cfg.linkedRepositories.some((x) => x.project === e.project)) {
          errors.push(`config: ${at}.project ${JSON.stringify(e.project)} names no entry of linkedRepositories`); ok = false;
        } else if (projects.has(e.project)) { errors.push(`config: ${at}.project ${JSON.stringify(e.project)} is used twice`); ok = false; }
        else entry.project = e.project;
        if (!ok) return;
        names.add(entry.name);
        if (entry.self) selfSeen = true; else projects.add(entry.project);
        list.push(entry);
      });
      out.implementers = list;
    }
  }
  return errors.length === before ? out : null;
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
    const known = ['docsPaths', 'testPaths', 'lockPath', 'baseRef', 'limits', 'coverageThreshold', 'consistency', 'search', 'translationPath', 'translationChunk', 'linkedRepositories', 'requirements'];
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
    if ('linkedRepositories' in raw) cfg.linkedRepositories = parseLinkedRepositories(raw.linkedRepositories, errors);
    // After linkedRepositories: `linked` and `implementers` refer to its entries.
    if ('requirements' in raw) cfg.requirements = parseRequirements(raw.requirements, cfg, errors);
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
  // The package must be a real directory inside the governed docs, or "everything under it is a
  // requirement" would silently cover nothing or something no check reads.
  if (cfg.requirements && cfg.requirements.path !== null) {
    const rp = cfg.requirements.path;
    if (!isDirectory(path.join(root, rp))) errors.push(`config: requirements.path directory ${JSON.stringify(rp)} does not exist`);
    else if (!cfg.docsPaths.some((d) => d === '.' || rp === d || rp.startsWith(d + '/'))) {
      errors.push(`config: requirements.path ${JSON.stringify(rp)} lies outside every docsPaths directory`);
    }
  }
  // The baseline file must not be a directory, lie under a local package, or be governed as a docs file.
  if (cfg.requirements && cfg.requirements.baseline !== undefined) {
    const bl = cfg.requirements.baseline;
    const rp = cfg.requirements.path;
    if (isDirectory(path.join(root, bl))) errors.push(`config: requirements.baseline ${JSON.stringify(bl)} is a directory, not a file`);
    else if (rp !== null && (bl === rp || bl.startsWith(rp + '/') || rp === '.')) errors.push(`config: requirements.baseline ${JSON.stringify(bl)} lies under the requirements package ${JSON.stringify(rp)}`);
    else if (/\.md$/i.test(bl) && cfg.docsPaths.some((d) => d === '.' || bl.startsWith(d + '/')) && !underTranslation(cfg, bl)) {
      errors.push(`config: requirements.baseline ${JSON.stringify(bl)} would be governed as a docs file (a *.md under docsPaths); give it another extension`);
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
// With the requirements check active (opts given to parseDocument) a `status` item exists as well,
// then the optional `implemented-by` item (REQ-XR-11); without the check these lines stay ordinary text,
// exactly as before.
const META_RE_REQ = /^- \*\*(kind|depends|assets|status|implemented-by):\*\*(.*)$/;
const IMPLEMENTS_RE = /^implements:(.*)$/;
const NEW_SHAPE_HINT = 'write the metadata as a bold-key list ("- **kind:** req", optional "- **depends:** <IDs>", optional "- **assets:** <entries>") followed by one blank line, not as bare "kind:" lines';

// Parses one file's text. `err(line, msg, cls)` receives every violation; a caller that only wants
// the facts (before-text lookup in an old revision) passes a no-op. `opts` is given only when the
// requirements check is active: {isRequirementFile, out}; the file-level `implements:` line is
// returned through `opts.out.implements` ({line, ids}) so the array result keeps its shape.
// `opts.implementers` is the Set of names the package config lists (null when it lists none).
function parseDocument(text, file, err, opts) {
  const layer = !!opts;
  const metaRe = layer ? META_RE_REQ : META_RE;
  const isReqFile = layer && !!opts.isRequirementFile;
  const implementerNames = layer && opts.implementers ? opts.implementers : null;
  let seenText = false;
  let implementsSeen = false;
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
    if (isReqFile && implementerNames && c.status === 'approved' && c.implLine === null) {
      err(c.line, `approved requirement ${c.id} has no implemented-by item; name the implementing repositories with "- **implemented-by:** <names>" after the status item`, 'structure');
    }
    if (isReqFile && c.statusLine === null) {
      err(c.line, `requirement ${c.id} has no status item; add "- **status:** draft" or "- **status:** approved" after its other metadata items`, 'structure');
    }
    facts.push({
      id: c.id, title: c.title, kind: c.kind, depends: c.depends, dependsLine: c.dependsLine,
      assets: c.assets, assetsLine: c.assetsLine, status: c.status || null, implementedBy: c.implementedBy, implLine: c.implLine,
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

  const parseStatus = (c, n, v) => {
    c.statusLine = n;
    const s = v.trim();
    if (!isReqFile) err(n, `fact ${c.id} is not a requirement (its file lies outside the requirements package) and must not carry a status item`, 'structure');
    else if (s === 'draft' || s === 'approved') c.status = s;
    else err(n, `status of requirement ${c.id} must be exactly "draft" or "approved", got ${JSON.stringify(s)}`, 'structure');
  };

  // The `implemented-by` item (REQ-XR-11): names from the package config's `implementers`, only on a
  // requirement and only when the config lists implementers. Every error is a structure error.
  const parseImplementedBy = (c, n, v) => {
    c.implLine = n;
    if (!isReqFile) { err(n, `fact ${c.id} is not a requirement (its file lies outside the requirements package) and must not carry an implemented-by item`, 'structure'); return; }
    if (!implementerNames) { err(n, `requirement ${c.id} carries an implemented-by item but .claude/docs-facts.json lists no requirements.implementers; configure them or drop the item`, 'structure'); return; }
    if (v.trim() === '') { err(n, `implemented-by of requirement ${c.id} has an empty value`, 'structure'); return; }
    const seen = new Set();
    for (const raw of v.split(',')) {
      const e = raw.trim();
      if (e === '') err(n, `implemented-by of requirement ${c.id} has an empty entry`, 'structure');
      else if (seen.has(e)) err(n, `implemented-by of requirement ${c.id} lists ${e} more than once`, 'structure');
      else if (!implementerNames.has(e)) err(n, `implemented-by of requirement ${c.id} names ${JSON.stringify(e)}, which requirements.implementers does not list (known: ${[...implementerNames].join(', ')})`, 'structure');
      else { seen.add(e); c.implementedBy.push(e); }
    }
  };

  // The file-level `implements:` line (requirements check only): the first non-blank line of an
  // implementation fact file, a comma-separated list of requirement IDs.
  const parseImplements = (n, v) => {
    if (isReqFile) { err(n, 'a file under the requirements package holds requirements and must not carry an implements: line', 'structure'); return; }
    if (implementsSeen) { err(n, 'a second implements: line; a file carries exactly one', 'structure'); return; }
    if (seenText) { err(n, 'the implements: line must be the first non-blank line of the file, before the first fact heading', 'structure'); return; }
    implementsSeen = true;
    const ids = [];
    if (v.trim() === '') err(n, 'implements: has an empty value', 'structure');
    else {
      const seen = new Set();
      for (const raw of v.split(',')) {
        const e = raw.trim();
        if (e === '') err(n, 'implements: has an empty entry', 'structure');
        else if (!ID_RE.test(e)) err(n, `implements: entry ${JSON.stringify(e)} is not a valid ID`, 'structure');
        else if (seen.has(e)) err(n, `implements: lists ${e} more than once`, 'structure');
        else { seen.add(e); ids.push(e); }
      }
    }
    opts.out.implements = { line: n, ids };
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
        cur = { id: m[1], title: m[2].trim(), kind: null, depends: [], dependsLine: null, assets: [], assetsLine: null, status: null, statusLine: null, implementedBy: [], implLine: null, line: n, body: [], stage: 'kind' };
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
      if (line.trim() === '') continue;
      if (layer) {
        const im = IMPLEMENTS_RE.exec(line);
        if (im) { parseImplements(n, im[1]); seenText = true; continue; }
        seenText = true;
      }
      err(n, 'content outside a fact block (only blank lines are allowed before the first fact heading)', 'structure');
      continue;
    }
    if (cur.invalid) continue;
    if (layer && IMPLEMENTS_RE.test(line)) {
      err(n, 'an implements: line is only allowed as the first non-blank line of a file, before the first fact heading', 'structure');
      continue;
    }
    const mm = metaRe.exec(line);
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
      if (mm && mm[1] === 'assets') { cur.stage = layer ? 'status' : 'sep'; parseAssets(cur, n, mm[2]); continue; }
      if (layer && mm && mm[1] === 'status') { cur.stage = 'impl'; parseStatus(cur, n, mm[2]); continue; }
      cur.stage = 'sep';
    } else if (cur.stage === 'assets') {
      if (mm && mm[1] === 'assets') { cur.stage = layer ? 'status' : 'sep'; parseAssets(cur, n, mm[2]); continue; }
      if (layer && mm && mm[1] === 'status') { cur.stage = 'impl'; parseStatus(cur, n, mm[2]); continue; }
      cur.stage = 'sep';
    } else if (cur.stage === 'status') {
      if (mm && mm[1] === 'status') { cur.stage = 'impl'; parseStatus(cur, n, mm[2]); continue; }
      cur.stage = 'sep';
    } else if (cur.stage === 'impl') {
      if (mm && mm[1] === 'implemented-by') { cur.stage = 'sep'; parseImplementedBy(cur, n, mm[2]); continue; }
      cur.stage = 'sep';
    }
    if (cur.stage === 'sep') {
      // Exactly one blank line separates the metadata list from the body.
      if (line.trim() === '') { cur.stage = 'gap'; continue; }
      if (isMeta) {
        err(n, `metadata item out of position in ${cur.id} (kind first, then depends, then assets${layer ? `, then status${implementerNames ? ', then implemented-by' : ''}` : ''}, each once); ${NEW_SHAPE_HINT}`, 'structure');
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

// The facts of the committed lock copies (docs-facts.md section 18): id -> [{id, project, file, stamp}]
// in config order. A copy is read as a repository file, never fetched. Each unusable copy is one
// structure error naming its file; a fact ID held by two corpora is reported by the caller.
function loadLinkedCopies(root, cfg, addErr) {
  const found = new Map();
  const copies = new Map(); // project -> {entry, lock} of every usable copy
  for (const e of cfg.linkedRepositories) {
    const abs = path.join(root, e.copyPath);
    const who = `linked repository ${e.project}`;
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      addErr(e.copyPath, 0, `${who}: lock copy is missing; run the linked-fetch CI job and commit its artifact unchanged`, 'structure');
      continue;
    }
    // A producer's requirementPins and requirementIds are tolerated; they are read only for the copies the
    // requirements config names (REQ-XR-3, REQ-XR-14), see buildModel.
    const res = parseLockText(fs.readFileSync(abs, 'utf8'), true, true, true);
    if (res.status !== 'ok') {
      addErr(e.copyPath, 0, `${who}: lock copy is unusable: ${res.problem}`, 'structure');
      continue;
    }
    copies.set(e.project, { entry: e, lock: res.lock });
    for (const [id, entry] of Object.entries(res.lock.facts)) {
      if (!found.has(id)) found.set(id, []);
      found.get(id).push({ id, project: e.project, file: e.copyPath, stamp: stampOf(entry.fingerprint, entry.assets) });
    }
  }
  return { found, copies };
}

// Requirements check (opt-in through the config key requirements.path or requirements.linked): the kind of a fact follows
// from its file. A file under the package path holds requirements, every other governed file holds
// implementation facts.
function isRequirementPath(cfg, file) {
  if (!cfg.requirements || cfg.requirements.path === null) return false;
  const p = cfg.requirements.path;
  return p === '.' || file === p || file.startsWith(p + '/');
}

// The options of parseDocument for one governed file; undefined when the requirements check is off.
function parseOptsFor(cfg, file) {
  if (!cfg.requirements) return undefined;
  const impl = cfg.requirements.implementers;
  return { isRequirementFile: isRequirementPath(cfg, file), out: {}, implementers: impl ? new Set(impl.map((e) => e.name)) : null };
}

// The adoption baseline: {files:[...]} in the file named by requirements.baseline. Returns
// {entries:[...]} or {problem}. A missing file is an empty baseline (the key may be set before the
// recording); text that is not the exact shape is a problem naming the key.
function parseBaselineText(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { return { problem: `not valid JSON (${e.message})` }; }
  if (j === null || typeof j !== "object" || Array.isArray(j)) return { problem: "must be one JSON object with the single key \"files\"" };
  const keys = Object.keys(j);
  if (keys.length !== 1 || keys[0] !== "files") return { problem: `must hold the single key "files", got ${keys.map((k) => JSON.stringify(k)).join(", ") || "none"}` };
  if (!Array.isArray(j.files) || j.files.some((x) => typeof x !== "string" || x === "")) return { problem: "\"files\" must be an array of non-empty path strings" };
  const seen = new Set();
  for (const x of j.files) {
    if (seen.has(x)) return { problem: `holds the entry ${x} twice` };
    seen.add(x);
  }
  return { entries: j.files.slice() };
}

function loadBaseline(root, cfg) {
  const rel = cfg.requirements && cfg.requirements.baseline;
  if (rel === undefined) return null;
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return { path: rel, entries: [], exists: false };
  const r = parseBaselineText(fs.readFileSync(abs, "utf8"));
  if (r.problem) return { path: rel, entries: [], exists: true, problem: r.problem };
  return { path: rel, entries: r.entries, exists: true };
}

// With stack/ui selected, the design directory and the `design/` subfolder of every entity hold the files of a design
// Task, which a fact never lists as assets (stack/ui/design.md#routing): the doc-first gate treats an asset as a fact
// file, so a Designer's own commit would be refused. Mirrors the Designer write-boundary hook's reading of its config
// (.claude/ui-design.json), so a config that hook refuses is refused here too; the entity subfolders are recognised
// by the path alone, by the five shapes of UI-ENT-2, which this module states itself because a docs layer never
// imports the tooling of stack/ui. With the project layout file naming an `appRoot`, the design directory and the entity shapes lie
// below that application root (UI-ROOT-17); the layout file is read through the shared reader of the core tooling, which no layer owns,
// and a file it refuses is an {error} like a refused ui-design.json. Returns {dirs, prefix} (lower-cased, '/'-separated; `prefix` is
// the application root and a '/', or '') , {error} or null (rule off).
const UI_LAYER = 'stack/ui';
const UI_DESIGN_CONFIG = '.claude/ui-design.json';
const UI_DESIGN_KEYS = ['styleLayer', 'designDir'];
function uiRel(file, key, value) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${file}: "${key}" must be a non-empty string path`);
  if (value.includes('\\')) throw new Error(`${file}: "${key}" ("${value}") must use "/" separators`);
  const n = path.posix.normalize(value).replace(/\/+$/, '');
  if (n === '' || n === '.' || n === '..' || n.startsWith('/') || n.startsWith('../') || /^[A-Za-z]:/.test(n)) {
    throw new Error(`${file}: "${key}" ("${value}") must be a repo-relative path below the repository root`);
  }
  return n;
}
function uiReadJson(root, rel) {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) return {};
  let doc;
  try { doc = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { throw new Error(`${rel}: unreadable (${e.message})`); }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) throw new Error(`${rel}: the top level must be a JSON object`);
  return doc;
}
function uiDesignDirs(root) {
  let layers = null;
  try {
    const m = /^# layers:(.*)$/m.exec(fs.readFileSync(path.join(root, '.claude', 'instructions.yml'), 'utf8'));
    if (m) layers = m[1].split(',').map((x) => x.trim());
  } catch (_) { /* no manifest: not selected */ }
  if (!layers || !layers.includes(UI_LAYER)) return null;
  try {
    const appValue = require('../../../tooling/project-layout.cjs').resolve(root).value;
    const prefix = appValue === '.' ? '' : `${appValue.toLowerCase()}/`;
    const design = uiReadJson(root, UI_DESIGN_CONFIG);
    for (const k of Object.keys(design)) {
      if (!UI_DESIGN_KEYS.includes(k)) throw new Error(`${UI_DESIGN_CONFIG}: unknown key "${k}" (allowed: ${UI_DESIGN_KEYS.join(', ')})`);
    }
    if (design.styleLayer !== undefined) {
      if (!Array.isArray(design.styleLayer)) throw new Error(`${UI_DESIGN_CONFIG}: "styleLayer" must be an array of repo-relative paths`);
      design.styleLayer.forEach((p) => uiRel(UI_DESIGN_CONFIG, 'styleLayer', p));
    }
    const designDir = design.designDir === undefined ? 'design' : uiRel(UI_DESIGN_CONFIG, 'designDir', design.designDir);
    return { dirs: [prefix + designDir.toLowerCase()], prefix };
  } catch (e) {
    return { error: e.message };
  }
}

// The five shapes of UI-ENT-2 on the segments of a lower-cased path: src/ui/base/<group>/<name>,
// src/ui/blocks/<domain>/<name>, src/features/<feature>/blocks/<name>, src/features/<feature>/screens/<name>
// and src/app/layouts/<name>.
function uiEntityShape(s) {
  if (s[0] !== 'src') return false;
  if (s.length === 5 && s[1] === 'ui') return s[2] === 'base' || s[2] === 'blocks';
  if (s.length === 5 && s[1] === 'features') return s[3] === 'blocks' || s[3] === 'screens';
  return s.length === 4 && s[1] === 'app' && s[2] === 'layouts';
}
// True when the lower-cased repo path equals the `design/` subfolder of an entity folder or lies below it; `prefix` is the
// application root and a '/' (or '') and a path outside the application root is no entity folder.
function uiInEntityDesign(low, prefix) {
  if (!low.startsWith(prefix)) return false;
  const segs = low.slice(prefix.length).split('/');
  for (let i = 1; i < segs.length; i++) {
    if (segs[i] === 'design' && uiEntityShape(segs.slice(0, i))) return true;
  }
  return false;
}

function buildModel(root, cfg) {
  const errors = []; // {loc, msg, cls}
  const addErr = (file, line, msg, cls) => errors.push({ loc: loc(file, line), msg, cls });

  const mdFiles = [];
  for (const d of cfg.docsPaths) walkFiles(root, d, mdFiles);
  const docFiles = [...new Set(mdFiles.filter((f) => /\.md$/i.test(f) && !underTranslation(cfg, f)))].sort();

  const facts = new Map();
  const factList = [];
  const filesFactCount = new Map();
  const reqActive = !!cfg.requirements;
  const pathActive = reqActive && cfg.requirements.path !== null;
  const linkedProject = reqActive ? cfg.requirements.linked : null;
  const implementers = reqActive ? cfg.requirements.implementers : null;
  // REQ-CHK-21: the package and the implementation fact files that pin it are in this repository when
  // requirements.path is set and implementers is absent or names a self entry; only there a differing
  // pinned stamp is a debt line instead of a failure.
  const pinDebtActive = pathActive && (!implementers || implementers.some((e) => e.self));
  const implementsByFile = new Map(); // implementation fact file -> {line, ids}
  // Approved requirement IDs that some implementer does not name yet: a debt line of check, never an
  // error (REQ-CHK-14, REQ-XR-15, REQ-CHK-20).
  const approvedNotImplemented = new Set();
  let baseline = null; // {path, entries, exists, problem?} when requirements.baseline is set
  const unlinkedReqFiles = []; // implementation fact files with a req fact and no implements line
  const parsedByFile = new Map();
  for (const f of docFiles) {
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    const isRequirementFile = isRequirementPath(cfg, f);
    const popts = parseOptsFor(cfg, f);
    const parsed = parseDocument(text, f, (line, msg, cls) => addErr(f, line, msg, cls), popts);
    filesFactCount.set(f, parsed.length);
    parsedByFile.set(f, parsed);
    if (popts && popts.out.implements) implementsByFile.set(f, popts.out.implements);
    for (const fact of parsed) {
      fact.isRequirement = isRequirementFile;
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
  // Lock copies: the further corpora. An ID in more than one corpus is a structure error naming each
  // place; the own fact then wins the lookup, the first copy wins among copies.
  const ext = new Map(); // id -> {id, project, file, stamp}
  const linkedNames = cfg.linkedRepositories.map((e) => e.project).join(', ');
  let copies = new Map();
  if (cfg.linkedRepositories.length) {
    const loaded = loadLinkedCopies(root, cfg, addErr);
    copies = loaded.copies;
    for (const [id, holders] of loaded.found) {
      const places = [];
      if (facts.has(id)) places.push(loc(facts.get(id).file, facts.get(id).line));
      for (const h of holders) places.push(`${h.file} (linked repository ${h.project})`);
      if (places.length > 1) addErr(holders[0].file, 0, `duplicate ID ${id} across corpora: found in ${places.join(' and ')}`, 'structure');
      ext.set(id, holders[0]);
    }
  }

  // requirements.linked (REQ-XR-3): the requirements are the facts of that copy listed in its
  // requirementIds, id -> stamp. A copy that lacks the key, or lists an ID its facts do not hold, is a
  // structure error naming the copy; its other facts stay implementation facts of the other repository.
  const linkedReqs = new Map();
  const linkedUsable = !!(linkedProject && copies.has(linkedProject));
  if (linkedUsable) {
    const { entry, lock } = copies.get(linkedProject);
    if (!Array.isArray(lock.requirementIds)) {
      addErr(entry.copyPath, 0, `linked repository ${linkedProject}: lock copy has no requirementIds, so no fact of it is a requirement; the repository must set requirements.path and run init, then the copy is refreshed`, 'structure');
    } else {
      for (const id of lock.requirementIds) {
        if (!(id in lock.facts)) addErr(entry.copyPath, 0, `linked repository ${linkedProject}: requirementIds names ${id}, which its facts do not hold`, 'structure');
        else linkedReqs.set(id, stampOf(lock.facts[id].fingerprint, lock.facts[id].assets));
      }
    }
  }
  // The stamp of a requirement by its plain ID, null when the ID is none (an own requirement under
  // requirements.path, or a requirement of the linked copy under requirements.linked).
  const requirementStamp = (id) => {
    const own = facts.get(id);
    if (own) return own.isRequirement ? own.stamp : null;
    return linkedReqs.has(id) ? linkedReqs.get(id) : null;
  };

  for (const fact of factList) {
    if (fact.bodyLineCount > cfg.limits.bodyLines || fact.bodyChars > cfg.limits.bodyChars) {
      addErr(fact.file, fact.line,
        `fact ${fact.id} body is ${fact.bodyLineCount} lines / ${fact.bodyChars} characters, over the limit of ${cfg.limits.bodyLines} lines / ${cfg.limits.bodyChars} characters; split the fact`, 'limit');
    }
    for (const dep of fact.depends) {
      if (dep === fact.id) addErr(fact.file, fact.dependsLine, `fact ${fact.id} depends on itself`, 'self-dependency');
      else if (!facts.has(dep) && !ext.has(dep)) {
        addErr(fact.file, fact.dependsLine, cfg.linkedRepositories.length
          ? `fact ${fact.id} depends on ${dep}, which names no fact in the own docs or in the lock copies of the linked repositories (${linkedNames})`
          : `fact ${fact.id} depends on ${dep}, which names no fact`, 'structure');
      }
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
        if (tok === fact.id || listed.has(tok) || reported.has(tok) || (!facts.has(tok) && !ext.has(tok))) continue;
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
  const uiDirs = uiDesignDirs(root);
  if (uiDirs && uiDirs.error) addErr('.claude', null, `stack/ui is selected but its configuration is refused: ${uiDirs.error}`, 'design-asset');
  for (const fact of factList) {
    fact.assetHashes = {};
    for (const a of fact.assets) {
      if (a.type !== 'path') continue;
      assetPaths.add(a.ref);
      if (uiDirs && uiDirs.dirs) {
        const low = a.ref.toLowerCase();
        if (uiDirs.dirs.some((d) => low === d || low.startsWith(d + '/')) || uiInEntityDesign(low, uiDirs.prefix)) {
          addErr(fact.file, fact.assetsLine, `fact ${fact.id}: asset ${a.ref} lies in the design directory or in the design subfolder of an entity of stack/ui, whose files a fact never lists as assets; fix: remove ${a.ref} from the assets of ${fact.id}`, 'design-asset');
        }
      }
      const where = (msg) => addErr(fact.file, fact.assetsLine, `fact ${fact.id}: asset ${a.ref} ${msg}`, 'asset');
      // Requirements check: the stamp of a requirement covers its assets, and the package is written by one role,
      // so a repo-file asset outside the package could not be changed without a second role.
      if (reqActive && isRequirementPath(cfg, fact.file) && !isRequirementPath(cfg, a.ref)) {
        addErr(fact.file, fact.assetsLine, `requirement ${fact.id}: asset ${a.ref} lies outside the requirements package ${cfg.requirements.path}; keep a requirement's repo-file assets inside the package`, 'structure');
        continue;
      }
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
  for (const id of linkedReqs.keys()) factIds.add(id); // a test must not name a requirement of the copy either (REQ-XR-7)
  const testFiles = [];
  for (const d of cfg.testPaths) walkFiles(root, d, testFiles);
  const refs = new Map(); // test file -> Map(id -> [{line,text}])
  const scannedTestFiles = [];
  for (const f of [...new Set(testFiles)].sort()) {
    if (docSet.has(f) || f === cfg.lockPath || underTranslation(cfg, f) || assetPaths.has(f) || cfg.linkedRepositories.some((e) => e.copyPath === f)) continue;
    if (f.split('/').some((s) => SEARCH_EXCLUDED_SEGMENTS.includes(s))) continue;
    const buf = fs.readFileSync(path.join(root, f));
    if (isBinary(buf)) continue;
    scannedTestFiles.push(f);
    const found = scanTestFile(buf.toString('utf8'), factIds);
    if (found.size) refs.set(f, found);
  }

  // Requirements check. A test never references a requirement (it is covered through the
  // implementation facts that name it): each such reference is reported and dropped, so it is neither
  // recorded in the lock nor counted by coverage.
  if (reqActive) {
    for (const [file, found] of [...refs.entries()]) {
      for (const id of [...found.keys()]) {
        if (facts.has(id) ? !facts.get(id).isRequirement : !linkedReqs.has(id)) continue;
        addErr(file, found.get(id)[0].line, `test file ${file} references requirement ${id} directly; a requirement is covered through the implementation facts that name it, so reference those facts in the test instead`, 'requirements');
        found.delete(id);
      }
      if (found.size === 0) refs.delete(file);
    }
    const named = new Set();
    for (const imp of implementsByFile.values()) for (const id of imp.ids) named.add(id);
    // The adoption baseline exempts the files it lists (never by hand beyond removal; see the base
    // comparison in check). unlinked = every file the recording command writes.
    baseline = loadBaseline(root, cfg);
    if (baseline && baseline.problem) addErr(baseline.path, 0, `requirements.baseline: the file ${baseline.problem}`, 'requirements');
    const listed = new Set(baseline ? baseline.entries : []);
    for (const [file, parsed] of parsedByFile) {
      if (isRequirementPath(cfg, file)) continue;
      const firstReq = parsed.find((x) => x.kind === 'req');
      if (firstReq && !implementsByFile.has(file)) unlinkedReqFiles.push(file);
      if (firstReq && !implementsByFile.has(file) && !listed.has(file)) {
        addErr(file, firstReq.line, `implementation fact file ${file} holds req fact ${firstReq.id} but has no "implements:" line; add one as its first non-blank line naming the requirement(s) it implements`, 'requirements');
      }
    }
    // A stale entry: the file left the corpus (or is a requirement file), or it is linked now.
    if (baseline) {
      for (const entry of baseline.entries) {
        const parsed = parsedByFile.get(entry);
        const why = !parsed || isRequirementPath(cfg, entry) ? "names no implementation fact file of the corpus"
          : implementsByFile.has(entry) ? "now carries an implements: line" : null;
        if (why) addErr(baseline.path, 0, `stale baseline entry ${entry} ${why}; remove it from the baseline`, 'requirements');
      }
    }
    for (const fact of factList) {
      if (!implementers && fact.isRequirement && fact.status === 'approved' && !named.has(fact.id)) {
        approvedNotImplemented.add(fact.id);
      }
    }
  }

  // Cross-repository coverage of the package (REQ-XR-14 to REQ-XR-17). What an implementing repository
  // names comes from the requirementPins of its committed lock copy (every pinned file counts); the
  // entry with `self` names what the own implementation fact files list. An implementer whose copy is
  // unusable is skipped here: the copy's own error is already reported. A draft is never red.
  const implementerNamed = new Map(); // implementer name -> {entry, named: Set, usable}
  if (implementers) {
    for (const e of implementers) {
      const named = new Set();
      let usable = true;
      if (e.self) {
        for (const imp of implementsByFile.values()) for (const id of imp.ids) named.add(id);
      } else if (copies.has(e.project)) {
        const pins = copies.get(e.project).lock.requirementPins || {};
        for (const m of Object.values(pins)) for (const id of Object.keys(m)) named.add(id);
      } else usable = false;
      implementerNamed.set(e.name, { entry: e, named, usable });
    }
    for (const fact of factList) {
      if (!fact.isRequirement || fact.status !== 'approved') continue;
      const listed = new Set(fact.implementedBy);
      for (const e of implementers) {
        const st = implementerNamed.get(e.name);
        if (!st.usable) continue;
        const names = st.named.has(fact.id);
        const who = `implementing repository ${e.name} (${e.self ? 'this repository' : e.project})`;
        if (listed.has(e.name) && !names) {
          approvedNotImplemented.add(fact.id); // unnamed by several listed repositories still counts once
        } else if (!listed.has(e.name) && names) {
          addErr(fact.file, fact.line, `${who} names approved requirement ${fact.id}, but its implemented-by does not list ${e.name}; add it or remove the implements entry there`, 'requirements');
        }
      }
    }
  }

  // Fact content (docs-facts.md#fact-content): tracker references, dates and test-file names. Class
  // 'content' blocks nothing but check, like 'mention': the docs stay readable.
  const testNames = testNameSet(scannedTestFiles);
  for (const fact of factList) checkFactContent(fact, testNames, addErr);

  // Coverage (§5): info facts are in neither count; zero req facts passes.
  // A requirement is covered through implementation, never by a test, so it is in neither count.
  const reqIds = factList.filter((f) => f.kind === 'req' && !f.isRequirement).map((f) => f.id).sort();
  const covered = new Set();
  for (const m of refs.values()) for (const id of m.keys()) covered.add(id);
  const uncovered = reqIds.filter((id) => !covered.has(id));
  const coverage = { total: reqIds.length, covered: reqIds.length - uncovered.length, uncovered };

  return {
    errors, docFiles, facts, factList, refs, coverage, requirementsActive: reqActive, implementsByFile, baseline, unlinkedReqFiles: unlinkedReqFiles.sort(byteCompare), ext, linked: cfg.linkedRepositories,
    approvedNotImplemented, pathActive, pinDebtActive, linkedProject, linkedUsable, requirementStamp, implementerNamed,
  };
}

// ---------------------------------------------------------------------------
// Lock (§4.2)
// ---------------------------------------------------------------------------

function loadLock(root, lockRel, reqActive, idsActive) {
  const file = path.join(root, lockRel);
  if (!fs.existsSync(file)) return { status: 'missing' };
  return parseLockText(fs.readFileSync(file, 'utf8'), false, reqActive, idsActive);
}

// Which optional lock keys the own lock may carry: requirementPins under requirements.path or .linked,
// requirementIds under requirements.path only (REQ-XR-2).
const lockKeys = (cfg) => [!!cfg.requirements, !!(cfg.requirements && cfg.requirements.path !== null)];

// Validates lock text; shared by the own lock, the committed copies and the fetched locks, so all
// three accept exactly the same format. For a copy or a fetched lock (forCopy) an unknown version is reported first and flagged
// (`unknownVersion`): a producer on a newer tag may add keys, and "unknown key" would then hide
// the real reason (docs-facts.md section 18).
function parseLockText(text, forCopy, reqActive, idsActive) {
  const bad = (problem) => ({ status: 'malformed', problem });
  let lock;
  try { lock = JSON.parse(text); } catch (e) { return bad(`not valid JSON: ${e.message}`); }
  const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(lock)) return bad('top level is not an object');
  if (forCopy && 'version' in lock && lock.version !== 1) {
    return { status: 'malformed', unknownVersion: true, problem: `unknown format version ${JSON.stringify(lock.version)} (this tool reads version 1)` };
  }
  const topKeys = ['version', 'facts', 'tests'];
  if (reqActive) topKeys.push('requirementPins');
  if (idsActive) topKeys.push('requirementIds');
  for (const k of Object.keys(lock)) if (!topKeys.includes(k)) return bad(`unknown key ${JSON.stringify(k)}`);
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
  if ('requirementPins' in lock) {
    if (!isObj(lock.requirementPins)) return bad('"requirementPins" must be an object');
    for (const [file, m] of Object.entries(lock.requirementPins)) {
      if (!isObj(m)) return bad(`requirementPins.${file} must be an object`);
      for (const [id, fp] of Object.entries(m)) {
        if (!ID_RE.test(id)) return bad(`requirementPins.${file} key ${JSON.stringify(id)} is not a valid ID`);
        const r = checkFp(fp, `requirementPins.${file}.${id}`);
        if (r) return r;
      }
    }
  }
  if ('requirementIds' in lock) {
    if (!Array.isArray(lock.requirementIds)) return bad('"requirementIds" must be an array');
    let prev = null;
    for (const id of lock.requirementIds) {
      if (typeof id !== 'string' || !ID_RE.test(id)) return bad(`requirementIds entry ${JSON.stringify(id)} is not a valid ID`);
      if (prev !== null && byteCompare(prev, id) >= 0) return bad('"requirementIds" must be sorted and without duplicates');
      prev = id;
    }
  }
  return { status: 'ok', lock };
}

const byteCompare = (a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

// Hand-written so key order is byte order for every key; JSON.stringify would hoist integer-like
// keys (a test file named "2024") ahead of the rest and break the stable-diff guarantee.
function serializeLock(v, indent) {
  indent = indent || '';
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]';
    const inner = indent + '  ';
    return '[\n' + v.map((x) => inner + serializeLock(x, inner)).join(',\n') + '\n' + indent + ']';
  }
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
  // An external dependency is pinned with the stamp its lock copy gives, in the same map as an internal one.
  for (const d of f.depends) depends[d] = (model.facts.has(d) ? model.facts.get(d) : model.ext.get(d)).stamp;
  const entry = { fingerprint: f.fp, depends, kind: f.kind };
  if (Object.keys(f.assetHashes).length) entry.assets = Object.assign({}, f.assetHashes);
  return entry;
}

// The pins of one implementation fact file: the current fingerprint of each requirement its
// `implements` names. A name that is no requirement is skipped (check reports it) and a file
// without the line has no pins. The fingerprint is the body hash only, so a status change never
// moves a pin.
function pinsOfFile(model, file) {
  const imp = model.implementsByFile.get(file);
  const pins = {};
  if (!imp) return pins;
  for (const id of imp.ids) {
    const stamp = model.requirementStamp(id);
    if (stamp !== null) pins[id] = stamp;
  }
  return pins;
}

// The sorted IDs of the requirements under the package path: the lock key requirementIds (REQ-XR-2).
const requirementIdsOf = (model) => model.factList.filter((f) => f.isRequirement).map((f) => f.id).sort(byteCompare);

function lockFromModel(model) {
  const lock = { version: 1, facts: {}, tests: {} };
  if (model.pathActive) lock.requirementIds = requirementIdsOf(model);
  if (model.requirementsActive) {
    lock.requirementPins = {};
    for (const file of model.implementsByFile.keys()) {
      const pins = pinsOfFile(model, file);
      if (Object.keys(pins).length) lock.requirementPins[file] = pins;
    }
  }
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
  const pins = []; // {file, line, id, why, pinned?, current?}: implementation file vs requirement pin
  const pinOrphans = []; // {file, id}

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
    const cur = new Set(f.depends.filter((d) => model.facts.has(d) || model.ext.has(d)));
    const listed = new Set(f.depends);
    const linkedNames = model.linked.map((x) => x.project).join(', ');
    for (const d of [...cur].sort()) {
      // Only an external dependency carries a repository suffix, so the text for an internal one is unchanged.
      const own = model.facts.has(d);
      const stamp = own ? model.facts.get(d).stamp : model.ext.get(d).stamp;
      const where = own ? '' : ` (linked repository ${model.ext.get(d).project})`;
      if (!(d in e.depends)) reasons.push(`dependency ${d}${where} was added`);
      else if (e.depends[d] !== stamp) reasons.push(`dependency ${d}${where} changed`);
    }
    for (const d of Object.keys(e.depends).sort()) {
      if (cur.has(d)) continue;
      // Still listed in depends but held by no corpus: the pinned fact was deleted from its copy.
      if (model.linked.length && listed.has(d)) reasons.push(`pinned external fact ${d} is absent from the lock copies of the linked repositories (${linkedNames})`);
      else reasons.push(`dependency ${d} was removed`);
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
  if (model.requirementsActive) {
    const lp = lock.requirementPins || {};
    for (const file of [...model.implementsByFile.keys()].sort(byteCompare)) {
      const imp = model.implementsByFile.get(file);
      const pinned = lp[file] || {};
      for (const id of imp.ids) {
        const stamp = model.requirementStamp(id);
        if (stamp === null) continue; // an unusable name is reported by check itself
        if (!(id in pinned)) pins.push({ file, line: imp.line, id, why: 'not pinned yet' });
        else if (pinned[id] !== stamp) pins.push({ file, line: imp.line, id, why: 'pinned requirement stamp differs from the current one', pinned: pinned[id], current: stamp, debt: model.pinDebtActive });
      }
    }
    for (const file of Object.keys(lp).sort(byteCompare)) {
      const imp = model.implementsByFile.get(file);
      for (const id of Object.keys(lp[file]).sort(byteCompare)) {
        if (!imp || !imp.ids.includes(id)) pinOrphans.push({ file, id });
      }
    }
  }
  return { changed, dependents, testRefs, orphans, pins, pinOrphans };
}

const isClean = (s) => !s.changed.length && !s.dependents.length && !s.testRefs.length && !s.orphans.length
  && !s.pins.length && !s.pinOrphans.length;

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
      const popts = parseOptsFor(cfg, p);
      for (const f of parseDocument(text, p, () => {}, popts)) if (!index.has(f.id)) index.set(f.id, f.body);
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

// A pin flagged debt (REQ-CHK-21) is printed by check as a debt line, not as a failure; impact and
// accept still see it in s.pins.
function staleLines(s, model) {
  const lines = [];
  for (const c of s.changed) lines.push(`${loc(c.fact.file, c.fact.line)}: stale: ${c.fact.id} is a ${c.why} fact${c.assetReasons && c.assetReasons.length ? ` (${c.assetReasons.join('; ')})` : ''}; review it, then accept ${c.fact.id}`);
  for (const d of s.dependents) lines.push(`${loc(d.fact.file, d.fact.line)}: stale: ${d.fact.id}: ${d.reasons.join('; ')}; review it, then accept ${d.fact.id}`);
  for (const t of s.testRefs) lines.push(`${t.file}:${t.occ[0].line}: stale: test reference to ${t.id} (${t.why}); review it, then accept ${t.id}`);
  // With requirements.linked the message names the repository the requirement comes from (REQ-XR-5).
  const from = model && model.linkedProject ? ` of linked repository ${model.linkedProject}` : '';
  for (const p of s.pins) {
    if (p.debt) continue;
    lines.push(`${loc(p.file, p.line)}: stale: ${p.file} implements ${p.id}${from} (${p.why}${p.pinned ? `: ${p.pinned} -> ${p.current}` : ''}); review the file against ${p.id}, then accept a fact of ${p.file}`);
  }
  for (const o of s.pinOrphans) {
    lines.push(`${o.file}: orphan: lock pins ${o.id} for this file, which no longer lists it in implements; accept a fact of the file or run init`);
  }
  for (const o of s.orphans) {
    lines.push(o.file ? `${o.file}: orphan: lock records a test reference to ${o.id} that no longer exists; accept ${o.id} or run init`
      : `orphan: lock has an entry for ${o.id}, which no longer exists; accept ${o.id} or run init`);
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

// One rule for "this runs in a CI job", shared by every check that behaves differently there: the
// environment variable CI is set and non-empty (GitLab sets it to "true", other runners to other values).
function inCiJob(env) {
  return Boolean(env && env.CI);
}

// A name in an `implements` line must be an existing requirement. Only `check` reports this, so
// init and accept still run while a name is being fixed. When the lock still pins a name that no
// fact bears any more, the message says the requirement is gone.
function implementsNameLines(model, lock) {
  const lines = [];
  for (const file of [...model.implementsByFile.keys()].sort(byteCompare)) {
    const imp = model.implementsByFile.get(file);
    for (const id of imp.ids) {
      const r = model.facts.get(id);
      if (model.requirementStamp(id) !== null) continue;
      const where = loc(file, imp.line);
      const pinned = !!(lock && lock.requirementPins && lock.requirementPins[file] && id in lock.requirementPins[file]);
      if (model.linkedProject) {
        // REQ-XR-4, REQ-XR-6: the name is looked up in the requirements of the linked copy only. An
        // unusable copy is reported once by its own error, not once per name.
        const p = model.linkedProject;
        if (!model.linkedUsable) continue;
        if (r) lines.push(`${where}: ${file} implements ${id}, which is an own fact of this repository, not a requirement of linked repository ${p}`);
        else if (pinned) lines.push(`${where}: ${file} implements ${id}, but that requirement is gone from linked repository ${p} (the copy does not list it any more after the lock pinned it); drop it from the implements line`);
        else if (model.ext.has(id)) lines.push(`${where}: ${file} implements ${id}, which is a fact of linked repository ${p} but no requirement (the copy does not list it in requirementIds)`);
        else lines.push(`${where}: ${file} implements ${id}, which names no requirement of linked repository ${p}`);
        continue;
      }
      if (r) lines.push(`${where}: ${file} implements ${id}, which is an implementation fact, not a requirement`);
      else if (pinned) {
        lines.push(`${where}: ${file} implements ${id}, but that requirement is gone (it was removed after the lock pinned it); drop it from the implements line`);
      } else lines.push(`${where}: ${file} implements ${id}, which names no fact`);
    }
  }
  return lines;
}

// Shrink-only comparison: the head baseline against the baseline the BASE names. The path is read from
// the config at the base commit, never taken from the head config: a head that moves the configured
// path would otherwise find no file at the new path and look like the recording. Returns
// {problems, notes}. Nothing is compared when the base config is absent or has no requirements.baseline
// key (that commit records the baseline); a named file that is absent at the base is an empty baseline,
// so every head entry is growth.
// The base commit: in a merge-request pipeline (CI set and CI_MERGE_REQUEST_DIFF_BASE_SHA set, both not
// empty) that commit itself, so no target-branch ref has to be fetched and the config's baseRef is not
// read (the config is the merge request's own text, so it could otherwise move its own base). Any other
// CI job does not compare: nothing names a base there, and a failure the consumer cannot fix in a
// vendored job would only make the pipeline red. Outside CI it is the merge base of baseRef and HEAD,
// as for impact. In a merge-request pipeline an unresolvable base, an unreadable or unparsable base
// config or an unreadable base baseline fails, so a shallow clone cannot make the comparison silently
// pass in the one place that enforces it; elsewhere it is skipped with one note.
function compareBaselineWithBase(root, cfg, baseline, env) {
  const problems = [];
  const notes = [];
  const inCi = inCiJob(env);
  const diffBase = inCi && env.CI_MERGE_REQUEST_DIFF_BASE_SHA ? env.CI_MERGE_REQUEST_DIFF_BASE_SHA : '';
  if (inCi && !diffBase) {
    notes.push('baseline: comparison with the base did not run (this CI job is not a merge-request pipeline, so CI_MERGE_REQUEST_DIFF_BASE_SHA is not set and nothing names the base)');
    return { problems, notes };
  }
  const baseRef = diffBase || cfg.baseRef;
  const refLabel = diffBase ? 'the base commit (CI_MERGE_REQUEST_DIFF_BASE_SHA)' : 'baseRef';
  const cannot = (why) => {
    if (diffBase) problems.push(`requirements.baseline: cannot compare with the base: ${why}; ${refLabel} is ${JSON.stringify(baseRef)}, so fetch enough history for it to be in the clone`);
    else notes.push(`baseline: comparison with the base did not run (${why}; ${refLabel} is ${JSON.stringify(baseRef)})`);
    return { problems, notes };
  };
  let rev = null;
  if (diffBase) {
    // Only a hex object name is passed to git, so the value can never be read as an option.
    const out = /^[0-9a-f]{7,64}$/i.test(diffBase) ? git(root, ['rev-parse', '--verify', '--quiet', `${diffBase}^{commit}`]) : null;
    rev = out && out.trim() ? out.trim() : null;
    if (!rev) return cannot('the variable CI_MERGE_REQUEST_DIFF_BASE_SHA names a commit that is not in the clone');
  } else {
    const mb = git(root, ['merge-base', cfg.baseRef, 'HEAD']);
    rev = mb && mb.trim() ? mb.trim() : null;
    if (!rev) return cannot('no merge base of the base ref and HEAD could be resolved');
  }
  const cfgListing = git(root, ['ls-tree', '-z', rev, '--', CONFIG_REL]);
  if (cfgListing === null) return cannot(`the tree of ${rev} could not be read`);
  if (cfgListing === '') return { problems, notes }; // no config at the base: this is the recording
  const cfgText = git(root, ['show', `${rev}:./${CONFIG_REL}`]);
  if (cfgText === null) return cannot('the config at the base could not be read or parsed');
  let baseCfg = null;
  try { baseCfg = JSON.parse(cfgText); } catch (_) { return cannot(`the config at the base could not be read or parsed`); }
  const req = baseCfg && typeof baseCfg === 'object' ? baseCfg.requirements : undefined;
  if (req === undefined || req === null || typeof req !== 'object' || !('baseline' in req)) return { problems, notes }; // the base does not name a baseline: the recording
  const errs = [];
  const basePath = normalizeRelPath(req.baseline, 'requirements.baseline', errs);
  if (basePath === null) return cannot('the config at the base names no usable requirements.baseline');
  const listing = git(root, ['ls-tree', '-z', rev, '--', basePath]);
  if (listing === null) return cannot(`the tree of ${rev} could not be read`);
  let baseEntries = []; // a file absent at the base is an empty baseline
  if (listing !== '') {
    const text = git(root, ['show', `${rev}:./${basePath}`]);
    const base = text === null ? { problem: 'unreadable' } : parseBaselineText(text);
    if (base.problem) return cannot(`the baseline ${basePath} at the base could not be read (${base.problem})`);
    baseEntries = base.entries;
  }
  const had = new Set(baseEntries);
  for (const e of baseline.entries) {
    if (!had.has(e)) problems.push(`${baseline.path}: baseline entry ${e} is not in the baseline ${basePath} at the base of ${JSON.stringify(baseRef)}; the baseline only shrinks, so remove the entry and link the file with an implements: line`);
  }
  return { problems, notes };
}

function cmdBaseline(ctx, args) {
  if (args.length) return usage(ctx, 'baseline takes no arguments');
  const l = load(ctx);
  if (l.fail) return failWith(ctx, l.fail);
  const { cfg, model } = l;
  if (!cfg.requirements || cfg.requirements.baseline === undefined) {
    return failWith(ctx, ['baseline: the config key requirements.baseline is not set; set it to the path of the baseline file first']);
  }
  const rel = cfg.requirements.baseline;
  if (fs.existsSync(path.join(ctx.root, rel))) {
    return failWith(ctx, [`baseline: ${rel} exists already; the baseline is recorded once and entries are only removed, by editing the file`]);
  }
  const structural = model.errors.filter(blocksLock);
  if (structural.length) {
    return failWith(ctx, ['baseline not written; the docs cannot be read reliably, fix these first:', ...structural.map((e) => `  ${fmtErr(e)}`)]);
  }
  const abs = path.join(ctx.root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, JSON.stringify({ files: model.unlinkedReqFiles }, null, 2) + '\n', 'utf8');
  ctx.out(`baseline: wrote ${rel} (${model.unlinkedReqFiles.length} file(s))`);
  return 0;
}

function cmdCheck(ctx, args) {
  if (args.length) return usage(ctx, 'check takes no arguments');
  const l = load(ctx);
  if (l.fail) return failWith(ctx, l.fail);
  const { cfg, model } = l;
  const problems = model.errors.map(fmtErr);

  const notes = [];
  // REQ-CHK-20: the debt line exists only where the package is local, and is printed at zero too, like
  // the baseline line.
  if (model.pathActive) notes.push(`approved, not implemented: ${model.approvedNotImplemented.size}`);
  // REQ-CHK-21: where the package is in this repository, a pin whose stamp differs is listed here, after
  // the count (printed at zero too), so the implementation Task can find what it owes; never a failure.
  const lockRes = loadLock(ctx.root, cfg.lockPath, ...lockKeys(cfg));
  const staleness = lockRes.status === 'ok' ? computeStaleness(model, lockRes.lock) : null;
  if (model.pinDebtActive) {
    const debtPins = staleness ? staleness.pins.filter((p) => p.debt) : [];
    notes.push(`stale pins, debt: ${debtPins.length}`);
    for (const p of debtPins) notes.push(`  ${p.file} -> ${p.id}`);
  }
  if (model.baseline) {
    notes.push(`baseline: ${model.baseline.entries.length} file(s) still without implements`);
    if (!model.baseline.problem) {
      const cmp = compareBaselineWithBase(ctx.root, cfg, model.baseline, ctx.env);
      problems.push(...cmp.problems);
      notes.push(...cmp.notes);
    }
  }

  if (model.requirementsActive) problems.push(...implementsNameLines(model, lockRes.status === 'ok' ? lockRes.lock : null));
  if (lockRes.status === 'missing') problems.push(`${cfg.lockPath}: lock file is missing; run "init" to create it`);
  else if (lockRes.status === 'malformed') problems.push(`${cfg.lockPath}: lock file is malformed (${lockRes.problem}); run "init" to start over`);
  else {
    problems.push(...staleLines(staleness, model));
    // REQ-XR-2: the copy a repository that implements the package reads learns which facts are
    // requirements from this key, so a stale one is red until init or any accept rewrites it.
    if (model.pathActive) {
      const want = requirementIdsOf(model);
      const have = lockRes.lock.requirementIds;
      if (!Array.isArray(have) || have.length !== want.length || have.some((x, i) => x !== want[i])) {
        problems.push(`${cfg.lockPath}: requirementIds ${Array.isArray(have) ? 'differs from' : 'is missing and must list'} the IDs under the package path ${cfg.requirements.path}; run init, or accept any fact, to rewrite it`);
      }
    }
  }

  // In a CI job the config and the DOCS_LINKED_REPOSITORIES gate of the docs-linked-* jobs must agree, so
  // the strict release comparison cannot silently disappear (or run with nothing to compare). CI is
  // detected by inCiJob; outside CI the variable is not read.
  if (inCiJob(ctx.env)) {
    const gate = ctx.env.DOCS_LINKED_REPOSITORIES === 'true';
    if (cfg.linkedRepositories.length && !gate) {
      problems.push('config: linkedRepositories lists linked repositories but the CI/CD variable DOCS_LINKED_REPOSITORIES is not "true", so the docs-linked-* jobs are not created; set DOCS_LINKED_REPOSITORIES to "true"');
    } else if (!cfg.linkedRepositories.length && gate) {
      problems.push('config: the CI/CD variable DOCS_LINKED_REPOSITORIES is "true" but .claude/docs-facts.json lists no linkedRepositories; configure them or unset DOCS_LINKED_REPOSITORIES');
    }
  }

  // REQ-XR-20: the same agreement for the change gate of the requirements package.
  if (inCiJob(ctx.env) && cfg.requirements) {
    const gate = ctx.env.REQUIREMENTS_CHANGE_GATE === 'true';
    if (cfg.requirements.implementers && !gate) {
      problems.push('config: requirements.implementers lists implementing repositories but the CI/CD variable REQUIREMENTS_CHANGE_GATE is not "true", so the job requirements-change-gate is not created; set REQUIREMENTS_CHANGE_GATE to "true"');
    } else if (!cfg.requirements.implementers && gate) {
      problems.push('config: the CI/CD variable REQUIREMENTS_CHANGE_GATE is "true" but .claude/docs-facts.json lists no requirements.implementers; configure them or unset REQUIREMENTS_CHANGE_GATE');
    }
  } else if (inCiJob(ctx.env) && !cfg.requirements && ctx.env.REQUIREMENTS_CHANGE_GATE === 'true') {
    problems.push('config: the CI/CD variable REQUIREMENTS_CHANGE_GATE is "true" but .claude/docs-facts.json lists no requirements.implementers; configure them or unset REQUIREMENTS_CHANGE_GATE');
  }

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
    for (const n of notes) ctx.out(n);
    if (cov.uncovered.length) ctx.out(`uncovered req facts: ${cov.uncovered.join(', ')}`);
    return 1;
  }
  ctx.out(`OK: ${model.factList.length} facts in ${model.docFiles.length} file(s)`);
  ctx.out(covLine);
  for (const n of notes) ctx.out(n);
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
  const lockRes = loadLock(ctx.root, cfg.lockPath, ...lockKeys(cfg));
  if (lockRes.status === 'missing') return failWith(ctx, [`${cfg.lockPath}: lock file is missing; run "init" to create it`]);
  if (lockRes.status === 'malformed') return failWith(ctx, [`${cfg.lockPath}: lock file is malformed (${lockRes.problem}); run "init" to start over`]);

  const s = computeStaleness(model, lockRes.lock);
  if (isClean(s)) return 0;
  const before = makeBeforeLookup(ctx.root, cfg);
  const out = [];
  out.push(`IMPACT: ${s.changed.length} changed/new fact(s), ${s.dependents.length + s.testRefs.length + s.pins.length} other stale item(s), ${s.orphans.length + s.pinOrphans.length} orphan(s)`);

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
  if (s.pins.length) {
    out.push('', 'STALE REQUIREMENT PINS (review the implementation file against the requirement, then accept a fact of the file)');
    for (const p of s.pins) out.push(`${p.file}: ${p.id} (${p.why}${p.pinned ? `: ${p.pinned} -> ${p.current}` : ''})`);
  }
  if (s.pinOrphans.length) {
    out.push('', 'ORPHAN REQUIREMENT PINS (accept a fact of the file or run init to drop them)');
    for (const o of s.pinOrphans) out.push(`${o.file}: ${o.id} (no longer listed in implements)`);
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
  const lockRes = loadLock(ctx.root, cfg.lockPath, ...lockKeys(cfg));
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
    // Accepting a fact of an implementation file re-records that whole file's requirement pins (an
    // orphan pin included); accepting a requirement writes none.
    if (f && model.requirementsActive && !f.isRequirement) {
      lock.requirementPins = lock.requirementPins || {};
      const pins = pinsOfFile(model, f.file);
      if (Object.keys(pins).length) lock.requirementPins[f.file] = pins;
      else delete lock.requirementPins[f.file];
    }
    if (!f && !touchedOrphan) unknown.push(id);
  }
  if (unknown.length) {
    return failWith(ctx, [`nothing accepted; unknown ID(s): ${unknown.join(', ')} (no such fact and no orphan lock entry)`]);
  }
  for (const file of Object.keys(lock.tests)) if (Object.keys(lock.tests[file]).length === 0) delete lock.tests[file];
  if (model.requirementsActive) lock.requirementPins = lock.requirementPins || {};
  if (model.pathActive) lock.requirementIds = requirementIdsOf(model);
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
// Requirements change gate (REQ-XR-19 to REQ-XR-25, REQ-XR-29) — the command behind the CI job
// requirements-change-gate. Offline: it reads the working tree (the merge request's head) and the base
// commit through git (configuration, requirements and lock copies at BOTH, so a merge request cannot
// hide an affected repository by editing the files the gate would otherwise trust), and the predefined
// merge-request variables. It makes no API request and uses no token.
// ---------------------------------------------------------------------------

const escapeRegExp = (x) => x.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

// The approved requirements of the package path at the base commit: id -> stamp (REQ-XR-21). Assets are
// hashed from the base tree too, so a changed mockup counts as a change like a changed body. Returns
// null when the base cannot be read.
function approvedRequirementsAt(root, cfg, base) {
  // A base without a local package (no requirements config, or a linked package) has no approved requirements.
  if (!cfg.requirements || cfg.requirements.path === null) return new Map();
  const listing = git(root, ['ls-tree', '-r', '--name-only', '-z', base, '--', cfg.requirements.path]);
  if (listing === null) return null;
  const out = new Map();
  for (const p of listing.split('\0').filter((x) => /\.md$/i.test(x) && !underTranslation(cfg, x)).sort()) {
    if (!isRequirementPath(cfg, p)) continue;
    const text = git(root, ['show', `${base}:./${p}`]);
    if (text === null) continue;
    for (const fact of parseDocument(text, p, () => {}, parseOptsFor(cfg, p))) {
      if (fact.status !== 'approved') continue;
      const hashes = {};
      for (const a of fact.assets) {
        if (a.type !== 'path') continue;
        let buf = null;
        try {
          buf = childProcess.execFileSync('git', ['-C', root, 'show', `${base}:./${a.ref}`], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 28 });
        } catch (_) { /* absent at the base: hashed as absent, so it differs from any real file */ }
        hashes[a.ref] = buf === null ? 'absent' : fileHash(buf);
      }
      out.set(fact.id, stampOf(fact.fp, hashes));
    }
  }
  return out;
}

// The configuration the base commit holds (REQ-XR-21, REQ-XR-22): only the keys the gate needs, parsed
// with the same validators as the head's. No file at the base is no configuration; an unparsable or
// invalid one is a problem (fail closed: it cannot be reasoned about).
function configAtBase(root, base) {
  const cfg = defaultConfig();
  const text = git(root, ['show', `${base}:./${CONFIG_REL}`]);
  if (text === null) return { cfg };
  let raw;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { return { problem: `${CONFIG_REL} at the base is not valid JSON: ${e.message}` }; }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { problem: `${CONFIG_REL} at the base is not one JSON object` };
  const errors = [];
  if ('linkedRepositories' in raw) cfg.linkedRepositories = parseLinkedRepositories(raw.linkedRepositories, errors);
  if ('translationPath' in raw) {
    const n = normalizeRelPath(raw.translationPath, 'translationPath', errors);
    if (n !== null) cfg.translationPath = n;
  }
  if ('requirements' in raw) cfg.requirements = parseRequirements(raw.requirements, cfg, errors);
  if (errors.length) return { problem: `${CONFIG_REL} at the base is unusable: ${errors.join('; ')}` };
  return { cfg };
}

// The requirement IDs each implementing repository (project) names at the base: the requirementPins of
// its lock copy at the copyPath of the BASE configuration. A copy that is absent or unusable at the base
// names nothing there (the head's own copy is read separately).
function namedAtBase(root, base, bcfg) {
  const out = new Map();
  const impl = bcfg.requirements && bcfg.requirements.implementers;
  if (!impl) return out;
  for (const e of impl) {
    if (e.self) continue;
    const entry = bcfg.linkedRepositories.find((x) => x.project === e.project);
    const ids = new Set();
    const text = entry ? git(root, ['show', `${base}:./${entry.copyPath}`]) : null;
    const res = text === null ? null : parseLockText(text, true, true, true);
    if (res && res.status === 'ok') for (const m of Object.values(res.lock.requirementPins || {})) for (const id of Object.keys(m)) ids.add(id);
    out.set(e.project, ids);
  }
  return out;
}

function cmdRequirementsGate(ctx, args) {
  if (args.length) return usage(ctx, 'requirements-gate takes no arguments');
  // REQ-XR-29: the base first and always, so a head that deleted its configuration still fails closed.
  const base = (ctx.env.CI_MERGE_REQUEST_DIFF_BASE_SHA || '').trim();
  if (!/^[0-9a-f]{7,64}$/.test(base)) {
    return failWith(ctx, ['CI_MERGE_REQUEST_DIFF_BASE_SHA is not set to a commit id; the gate runs only in a merge-request pipeline and needs that variable to read the base']);
  }
  if (git(ctx.root, ['rev-parse', '--verify', '--quiet', `${base}^{commit}`]) === null) {
    return failWith(ctx, [`the base commit ${base} named by CI_MERGE_REQUEST_DIFF_BASE_SHA is not in this clone; enough history has to be fetched (GIT_DEPTH: 0)`]);
  }
  const l = load(ctx);
  if (l.fail) return failWith(ctx, l.fail);
  const { cfg, model } = l;
  const structural = model.errors.filter(blocksLock);
  if (structural.length) {
    return failWith(ctx, ['the docs cannot be read reliably; fix these first:', ...structural.map((e) => `  ${fmtErr(e)}`)]);
  }
  const bc = configAtBase(ctx.root, base);
  if (bc.problem) return failWith(ctx, [bc.problem]);
  const bcfg = bc.cfg;
  const headImpl = cfg.requirements && cfg.requirements.implementers;
  const baseImpl = bcfg.requirements && bcfg.requirements.implementers;
  if (!headImpl && !baseImpl) { ctx.out('requirements-gate: no requirements.implementers configured at the base or the head; nothing to do'); return 0; }

  // REQ-XR-21: the approved requirements under the BASE's package path, against those under the HEAD's, by ID.
  const before = approvedRequirementsAt(ctx.root, bcfg, base);
  if (before === null) return failWith(ctx, [`the requirements under ${bcfg.requirements.path} at the base commit ${base} cannot be listed`]);
  const head = new Map(model.factList.filter((x) => x.isRequirement).map((x) => [x.id, x.stamp]));
  const changed = [];
  for (const id of [...before.keys()].sort(byteCompare)) {
    if (!head.has(id)) changed.push({ id, why: 'removed' });
    else if (head.get(id) !== before.get(id)) changed.push({ id, why: 'edited' });
  }

  // REQ-XR-22: the union over base and head, each from its own configuration, of the implementing
  // repositories (never the package itself) whose lock copy names a changed requirement.
  const named = new Map(); // project -> Set of IDs named at the base or the head
  for (const [project, ids] of namedAtBase(ctx.root, base, bcfg)) named.set(project, new Set(ids));
  for (const e of headImpl || []) {
    if (e.self) continue;
    if (!named.has(e.project)) named.set(e.project, new Set());
    for (const id of model.implementerNamed.get(e.name).named) named.get(e.project).add(id);
  }
  const affected = new Map(); // project -> [ids]
  for (const [project, ids] of named) {
    const hit = changed.map((c) => c.id).filter((id) => ids.has(id));
    if (hit.length) affected.set(project, hit);
  }

  // REQ-XR-23, REQ-XR-24: the description comes from a predefined variable; a reference is the project path,
  // "#", digits, as a whole token. Whether the Issue exists is not checked (REQ-XR-25).
  const description = ctx.env.CI_MERGE_REQUEST_DESCRIPTION || '';
  const truncated = ctx.env.CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED === 'true';
  const problems = [];
  for (const [project, ids] of [...affected.entries()].sort((a, b) => byteCompare(a[0], b[0]))) {
    const re = new RegExp(`(?<![A-Za-z0-9_./-])${escapeRegExp(project)}#[0-9]+(?![A-Za-z0-9_])`);
    if (re.test(description)) continue;
    problems.push(`affected implementing repository ${project} has no Issue reference ${project}#<iid> in the merge request description; it names the changed approved requirement(s) ${ids.join(', ')}` +
      (truncated ? '; the description was cut by GitLab (CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED is "true"), so the references have to stand early in it' : ''));
  }
  if (problems.length) {
    ctx.out(`FAIL: ${problems.length} problem(s)`);
    for (const p of problems) ctx.out(`  ${p}`);
    return 1;
  }
  ctx.out(`OK: ${changed.length} changed approved requirement(s), ${affected.size} affected implementing repositor${affected.size === 1 ? 'y' : 'ies'}, each referenced in the merge request description`);
  return 0;
}

// ---------------------------------------------------------------------------
// Linked repositories (§18) — the only code that touches the network. `check` and `accept` never call
// into this section; they read the committed lock copies as repository files.
// ---------------------------------------------------------------------------

const LINKED_TIMEOUT_MS = 30000;

// The API base of the fetch: the optional AGENT_CORE_CI_SERVER_URL (a bare scheme://host[:port]) wins,
// because CI_API_V4_URL may name a host that does not resolve inside a job container.
function linkedApiBase(env) {
  const o = env.AGENT_CORE_CI_SERVER_URL;
  if (o !== undefined && o !== '') {
    if (!/^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::[0-9]{1,5})?$/.test(o)) {
      throw new Error(`AGENT_CORE_CI_SERVER_URL ${JSON.stringify(o)} is malformed; it must be a bare scheme://host[:port]: no path, no user information, a numeric port`);
    }
    return `${o}/api/v4`;
  }
  const c = env.CI_API_V4_URL;
  if (c === undefined || c === '') throw new Error('neither AGENT_CORE_CI_SERVER_URL nor CI_API_V4_URL is set; the fetch has no API base');
  return c.replace(/\/+$/, '');
}

function httpGet(url, headers) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, { headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.setTimeout(LINKED_TIMEOUT_MS, () => req.destroy(new Error(`no answer within ${LINKED_TIMEOUT_MS / 1000} s`)));
    req.on('error', reject);
  });
}

// One linked repository's lock at the head of the configured branch. The branch is used as written:
// project metadata of another project is not readable with a job token, so no default branch is looked up.
async function fetchLinkedLock(base, token, e) {
  const url = `${base}/projects/${encodeURIComponent(e.project)}/repository/files/${encodeURIComponent(e.lockPath)}/raw?ref=${encodeURIComponent(e.branch)}`;
  let res;
  try {
    res = await httpGet(url, { 'JOB-TOKEN': token });
  } catch (err) {
    throw new Error(`linked repository ${e.project}: the request failed: ${err.message}`);
  }
  if (res.status !== 200) {
    const hint = res.status === 401 || res.status === 403 || res.status === 404
      ? '; check that the CI/CD job token allowlist of that repository names this project, and that its lock path and branch exist' : '';
    throw new Error(`linked repository ${e.project}: HTTP ${res.status} for ${e.lockPath} at ${e.branch}${hint}`);
  }
  const parsed = parseLockText(res.body.toString('utf8'), true, true, true);
  if (parsed.status !== 'ok') throw new Error(`linked repository ${e.project}: the fetched file is not a usable lock: ${parsed.problem}`);
  return { entry: e, buf: res.body, lock: parsed.lock };
}

// Fetches every configured lock; returns {results, problems}. Nothing is written by the caller unless
// problems is empty, so a failed run leaves no partial artifact.
async function fetchAllLinked(ctx, cfg) {
  const base = linkedApiBase(ctx.env);
  const token = ctx.env.CI_JOB_TOKEN;
  if (token === undefined || token === '') throw new Error('CI_JOB_TOKEN is not set; the fetch authenticates with the job token');
  const results = [];
  const problems = [];
  for (const e of cfg.linkedRepositories) {
    try { results.push(await fetchLinkedLock(base, token, e)); } catch (err) { problems.push(err.message); }
  }
  return { results, problems };
}

// Shared prologue of the two network commands; returns {cfg} or {code}.
function linkedPrologue(ctx, name) {
  const { cfg, errors } = loadConfig(ctx.root);
  if (errors.length) return { code: failWith(ctx, errors) };
  if (cfg.linkedRepositories.length === 0) {
    ctx.out(`${name}: no linked repositories configured; nothing to do`);
    return { code: 0 };
  }
  return { cfg };
}

async function cmdLinkedFetch(ctx, args) {
  let outDir = 'linked-locks';
  if (args.length === 2 && args[0] === '--out') outDir = args[1];
  else if (args.length) return usage(ctx, 'linked-fetch takes only --out <dir>');
  const outProblems = [];
  const out = normalizeRelPath(outDir, '--out', outProblems);
  if (out === null) return failWith(ctx, outProblems);
  const pro = linkedPrologue(ctx, 'linked-fetch');
  if (pro.cfg === undefined) return pro.code;
  let fetched;
  try { fetched = await fetchAllLinked(ctx, pro.cfg); } catch (err) { return failWith(ctx, [err.message]); }
  if (fetched.problems.length) return failWith(ctx, ['nothing written, so no partial artifact exists; the requests failed:', ...fetched.problems.map((p) => `  ${p}`)]);
  for (const r of fetched.results) {
    const target = path.join(ctx.root, out, r.entry.copyPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, r.buf);
    const committed = path.join(ctx.root, r.entry.copyPath);
    const state = !fs.existsSync(committed) ? 'no committed copy yet' : Buffer.compare(fs.readFileSync(committed), r.buf) === 0 ? 'identical to the committed copy' : 'differs from the committed copy';
    ctx.out(`linked-fetch: ${r.entry.project}@${r.entry.branch} -> ${out}/${r.entry.copyPath} (${r.buf.length} bytes, ${state})`);
  }
  return 0;
}

// Compares the pins of the own lock with the live locks, in memory. A pin is a dependency entry of an
// own lock fact whose ID is not itself an own fact.
async function cmdLinkedCompare(ctx, args) {
  if (args.length) return usage(ctx, 'linked-compare takes no arguments');
  const pro = linkedPrologue(ctx, 'linked-compare');
  if (pro.cfg === undefined) return pro.code;
  const cfg = pro.cfg;
  const lockRes = loadLock(ctx.root, cfg.lockPath, ...lockKeys(cfg));
  if (lockRes.status === 'missing') return failWith(ctx, [`${cfg.lockPath}: lock file is missing; run "init" to create it`]);
  if (lockRes.status === 'malformed') return failWith(ctx, [`${cfg.lockPath}: lock file is malformed (${lockRes.problem}); run "init" to start over`]);
  let fetched;
  try { fetched = await fetchAllLinked(ctx, cfg); } catch (err) { return failWith(ctx, [err.message]); }
  if (fetched.problems.length) return failWith(ctx, fetched.problems);

  const names = cfg.linkedRepositories.map((e) => e.project).join(', ');
  const problems = [];
  let pins = 0;
  for (const ownId of Object.keys(lockRes.lock.facts).sort()) {
    const deps = lockRes.lock.facts[ownId].depends;
    for (const extId of Object.keys(deps).sort()) {
      if (extId in lockRes.lock.facts) continue;
      pins++;
      const holder = fetched.results.find((r) => extId in r.lock.facts);
      if (!holder) {
        problems.push(`${ownId}: pinned external fact ${extId} is absent from the live locks of the linked repositories (${names})`);
        continue;
      }
      const live = holder.lock.facts[extId];
      const stamp = stampOf(live.fingerprint, live.assets);
      if (stamp !== deps[extId]) {
        problems.push(`${ownId}: external fact ${extId} of linked repository ${holder.entry.project} differs from its pin (pinned ${deps[extId]}, live ${stamp}); review it, then accept ${ownId}`);
      }
    }
  }
  if (problems.length) {
    ctx.out(`FAIL: ${problems.length} problem(s)`);
    for (const p of problems) ctx.out(`  ${p}`);
    return 1;
  }
  ctx.out(`OK: ${pins} pinned external fact(s) match the live locks of ${cfg.linkedRepositories.length} linked repositor${cfg.linkedRepositories.length === 1 ? 'y' : 'ies'}`);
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
      for (const d of fact.depends) if (!inPack.has(d) && r.model.facts.has(d)) note(d, `dependency of ${fact.id}`);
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
    if (f.status) out.push(`- **status:** ${f.status}`);
    if (f.implementedBy && f.implementedBy.length) out.push(`- **implemented-by:** ${f.implementedBy.join(', ')}`);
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
    if (x.status) ctx.out(`- **status:** ${x.status}`);
    if (x.implementedBy && x.implementedBy.length) ctx.out(`- **implemented-by:** ${x.implementedBy.join(', ')}`);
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
    for (const cur of level) for (const dep of r.model.facts.get(cur).depends) if (!seen.has(dep) && r.model.facts.has(dep)) { seen.add(dep); next.push(dep); }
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
  ctx.err('usage: docs-facts.cjs [--root <dir>] check | impact | accept <ID...> | init | baseline | scopes | pack <scope> [--part N] | toc [<area>] | find <words...> | show <ID> [--deps N] | translate-plan <lang> | translate-apply <lang> <file> | linked-fetch [--out <dir>] | linked-compare | requirements-gate');
  return 2;
}

// Extension point: a later command is one more entry here, taking (ctx, args) and returning an
// exit code; ctx carries {root, out, err}.
const COMMANDS = { check: cmdCheck, impact: cmdImpact, accept: cmdAccept, init: cmdInit, baseline: cmdBaseline, scopes: cmdScopes, pack: cmdPack,
  toc: cmdToc, find: cmdFind, show: cmdShow,
  'translate-plan': cmdTranslatePlan, 'translate-apply': cmdTranslateApply,
  'linked-fetch': cmdLinkedFetch, 'linked-compare': cmdLinkedCompare,
  'requirements-gate': cmdRequirementsGate,
};

function main(argv, io) {
  const ctx = { root: process.cwd(), out: io.out, err: io.err, env: io.env || process.env };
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
  // The two network commands are asynchronous and return a promise; every other command returns its exit code.
  Promise.resolve(main(process.argv.slice(2), {
    out: (s) => process.stdout.write(s + '\n'),
    err: (s) => process.stderr.write(s + '\n'),
  })).then((code) => { process.exitCode = code; }, (e) => {
    process.stderr.write(`ERROR: ${e && e.message ? e.message : e}\n`);
    process.exitCode = 1;
  });
}

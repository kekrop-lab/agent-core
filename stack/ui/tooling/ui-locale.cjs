#!/usr/bin/env node
// ui-locale.cjs — the locale check of the shared `stack/ui` layer: missing and unused keys and locale
// parity of JSON locale files. The specification of record is the UI-LOC facts; where this
// file and that contract differ, the contract wins.
//
// Owns: reading the key catalogue of the locale files, finding the keys the code uses, and printing
// one finding per line. Deliberately NOT here: any judgement of wording, key naming, placeholders or
// the completeness of a plural set (UI-LOC-13), any platform or framework knowledge beyond JSON locale
// files and the literal call shapes of UI-LOC-4, any CI wiring (ci/ui-locale.yml).
//
// Node core only; reads only the working tree (no git history, no network, no evaluation of code).
//   node ui-locale.cjs [--root <dir>] check
// Exit: 0 clean; 1 findings (one per line, byte order); 2 usage error or bad config.
//
// Project config (all keys optional), `.claude/ui-locale.json`:
//   localeDir, sourceLocale, sources, usagePatterns, dynamicPrefixes, layout, defaultNamespace

'use strict';

const fs = require('fs');
const path = require('path');
const { UsageError, cmp, normalizeRel } = require('./ui-linkage.cjs');
const uiRoot = require('./ui-root.cjs');

const CONFIG_REL = '.claude/ui-locale.json';
const CONFIG_KEYS = ['localeDir', 'sourceLocale', 'sources', 'usagePatterns', 'dynamicPrefixes', 'layout', 'defaultNamespace'];
const SOURCE_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.html'];
const PLURAL_RE = /^(.+)_(?:zero|one|two|few|many|other)$/;

// UI-LOC-4: a string literal passed to t() / $t() / x.t(), or piped into translate. The closing quote
// must be followed by `,` or `)` (or the pipe), so a concatenation or a template with a substitution is
// not read as a plain key. Each pattern has exactly one capture group, as a configured one must.
const DEFAULT_PATTERNS = [
  '(?<![\\w$])\\$?t\\(\\s*"([^"\\\\\\n]+)"\\s*[,)]',
  "(?<![\\w$])\\$?t\\(\\s*'([^'\\\\\\n]+)'\\s*[,)]",
  '"([^"\\\\\\n]+)"\\s*\\|\\s*translate\\b',
  "'([^'\\\\\\n]+)'\\s*\\|\\s*translate\\b",
];

// ---------------------------------------------------------------------------
// Config (UI-LOC-2, UI-LOC-14)
// ---------------------------------------------------------------------------

function stringArray(cfgKey, v) {
  if (!Array.isArray(v) || !v.every((s) => typeof s === 'string')) {
    throw new UsageError(`config: key "${cfgKey}" must be an array of strings`);
  }
  return v;
}

function groupCount(source) {
  // Appending an empty alternative makes the engine match the empty string, and the match array then
  // holds one slot per capture group.
  return new RegExp(`(?:${source})|`).exec('').length - 1;
}

function loadConfig(root) {
  const cfg = {
    localeDir: 'locales', sourceLocale: 'en', sources: ['src'], usagePatterns: DEFAULT_PATTERNS,
    dynamicPrefixes: [], layout: 'file', defaultNamespace: 'translation',
  };
  const file = uiRoot.configFile(root, CONFIG_REL);
  if (!fs.existsSync(file)) return cfg;
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new UsageError(`config: ${CONFIG_REL} is unreadable: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new UsageError(`config: ${CONFIG_REL} must be a JSON object`);
  }
  for (const key of Object.keys(raw)) {
    const v = raw[key];
    if (!CONFIG_KEYS.includes(key)) {
      throw new UsageError(`config: unknown key "${key}" in ${CONFIG_REL} (known: ${CONFIG_KEYS.join(', ')})`);
    }
    if (key === 'localeDir') {
      const r = normalizeRel(v);
      if (r.error) throw new UsageError(`config: key "localeDir" ${r.error}, got ${JSON.stringify(v)}`);
      uiRoot.checkConfiguredPath(root, CONFIG_REL, 'localeDir', r.path);
      cfg.localeDir = r.path;
    } else if (key === 'sourceLocale') {
      if (typeof v !== 'string' || v === '' || /[/\\]/.test(v) || v === '.' || v === '..') {
        throw new UsageError(`config: key "sourceLocale" must be a locale name without path separators, got ${JSON.stringify(v)}`);
      }
      cfg.sourceLocale = v;
    } else if (key === 'sources') {
      cfg.sources = stringArray(key, v).map((e) => {
        const r = normalizeRel(e);
        if (r.error) throw new UsageError(`config: key "sources" entry ${JSON.stringify(e)} ${r.error}`);
        uiRoot.checkConfiguredPath(root, CONFIG_REL, 'sources', r.path);
        return r.path;
      });
    } else if (key === 'usagePatterns') {
      cfg.usagePatterns = stringArray(key, v);
      for (const p of cfg.usagePatterns) {
        let n;
        try { n = groupCount(p); } catch (e) { throw new UsageError(`config: key "usagePatterns" entry ${JSON.stringify(p)} is not a valid expression: ${e.message}`); }
        if (n !== 1) throw new UsageError(`config: key "usagePatterns" entry ${JSON.stringify(p)} must have exactly one capture group, has ${n}`);
      }
    } else if (key === 'dynamicPrefixes') {
      cfg.dynamicPrefixes = stringArray(key, v);
    } else if (key === 'layout') {
      if (v !== 'file' && v !== 'namespaced') throw new UsageError(`config: key "layout" must be "file" or "namespaced", got ${JSON.stringify(v)}`);
      cfg.layout = v;
    } else if (typeof v !== 'string' || v === '' || v.includes(':')) {
      throw new UsageError(`config: key "defaultNamespace" must be a non-empty string without ":", got ${JSON.stringify(v)}`);
    } else {
      cfg.defaultNamespace = v;
    }
  }
  checkFileSources(root, cfg);
  return cfg;
}

// UI-LOC-2, UI-LOC-5: a file named in `sources` that the scan would not read is refused, never skipped
// silently. Judged after all keys are read, because the rules need `localeDir`.
function checkFileSources(root, cfg) {
  for (const entry of cfg.sources) {
    if (statOf(root, entry)?.isFile()) {
      const why = exclusion(entry, cfg.localeDir);
      if (why) throw new UsageError(`config: key "sources" entry ${JSON.stringify(entry)} is a file the scan does not read: ${why}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Locale files (UI-LOC-3, UI-LOC-10, UI-LOC-15)
// ---------------------------------------------------------------------------

// Flattens one parsed locale file into `keys` (full key -> true) with the namespace prefix. Returns the
// reason the file is malformed, or null.
function flatten(node, prefix, keys) {
  for (const name of Object.keys(node).sort(cmp)) {
    const v = node[name];
    const key = prefix === '' ? name : `${prefix}.${name}`;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      const why = flatten(v, key, keys);
      if (why) return why;
    } else if (typeof v !== 'string') {
      const kind = v === null ? 'null' : Array.isArray(v) ? 'an array' : `a ${typeof v}`;
      return `the value of "${key}" is ${kind}, not a string`;
    } else {
      if (keys.has(key)) return `the key "${key}" is reached twice`;
      keys.add(key);
    }
  }
  return null;
}

// Reads one locale file; returns {keys:Set} or {reason}. `nsPrefix` is "<namespace>:" or "".
function readLocaleFile(abs, nsPrefix) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(abs, 'utf8').replace(/^﻿/, ''));
  } catch (e) {
    return { reason: `not valid JSON: ${e.message}` };
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return { reason: 'the top level is not an object' };
  const inner = new Set();
  const why = flatten(data, '', inner);
  if (why) return { reason: why };
  return { keys: new Set([...inner].map((k) => nsPrefix + k)) };
}

function listDir(abs) {
  try { return fs.readdirSync(abs, { withFileTypes: true }); } catch (_) { return []; }
}

// Returns {locales: Map locale -> {keys:Set, namespaces:Set}, malformed:[line]}.
function loadLocales(root, cfg) {
  const locales = new Map();
  const malformed = [];
  const dirAbs = path.join(root, ...cfg.localeDir.split('/'));
  const entries = listDir(dirAbs).sort((a, b) => cmp(a.name, b.name));
  const relOf = (...parts) => path.posix.join(cfg.localeDir, ...parts);
  if (cfg.layout === 'file') {
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith('.json')) continue;
      const locale = e.name.slice(0, -'.json'.length);
      const r = readLocaleFile(path.join(dirAbs, e.name), '');
      if (r.reason) { malformed.push(`MALFORMED ${relOf(e.name)}: ${r.reason}`); continue; }
      locales.set(locale, { keys: r.keys, namespaces: new Set() });
    }
  } else {
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const loc = { keys: new Set(), namespaces: new Set() };
      locales.set(d.name, loc);
      for (const f of listDir(path.join(dirAbs, d.name)).sort((a, b) => cmp(a.name, b.name))) {
        if (!f.isFile() || !f.name.endsWith('.json')) continue;
        const ns = f.name.slice(0, -'.json'.length);
        const rel = relOf(d.name, f.name);
        if (ns.includes(':')) { malformed.push(`MALFORMED ${rel}: the namespace name contains ":"`); continue; }
        const r = readLocaleFile(path.join(dirAbs, d.name, f.name), `${ns}:`);
        if (r.reason) { malformed.push(`MALFORMED ${rel}: ${r.reason}`); continue; }
        loc.namespaces.add(ns);
        for (const k of r.keys) loc.keys.add(k);
      }
    }
  }
  return { locales, malformed };
}

// UI-LOC-8: the plural base a key would belong to. In a namespaced key the folding acts on the path after
// the ":"; the last segment is the one after the last "." (a key without "." is its own last segment).
function pluralBase(key) {
  const colon = key.indexOf(':');
  const head = colon < 0 ? '' : key.slice(0, colon + 1);
  const rest = colon < 0 ? key : key.slice(colon + 1);
  const dot = rest.lastIndexOf('.');
  const m = PLURAL_RE.exec(rest.slice(dot + 1));
  return m ? head + rest.slice(0, dot + 1) + m[1] : null;
}

// UI-LOC-8, UI-LOC-9: the units of comparison of one locale, Map unit -> its keys. A key is a form of a
// plural group only when its base also has an `_other` key in the same locale (the namespace is part of the
// key); the unit of a group is its base, the unit of any other key is the key itself.
function unitsOf(keys) {
  const units = new Map();
  for (const key of keys) {
    const base = pluralBase(key);
    const unit = base !== null && keys.has(`${base}_other`) ? base : key;
    if (!units.has(unit)) units.set(unit, []);
    units.get(unit).push(key);
  }
  return units;
}

// ---------------------------------------------------------------------------
// Key usage (UI-LOC-5, UI-LOC-16)
// ---------------------------------------------------------------------------

function statOf(rootAbs, rel) {
  try { return fs.statSync(path.join(rootAbs, ...rel.split('/'))); } catch (_) { return null; }
}

// UI-LOC-5: why a file is not read, or null. The same rules hold for a file named in `sources` and for one
// found by the walk; only the skipped directories are a rule of the walk alone.
function exclusion(rel, localeDir) {
  const name = path.posix.basename(rel);
  if (!SOURCE_EXTS.includes(path.posix.extname(name))) return `its extension is not one of ${SOURCE_EXTS.join(', ')}`;
  if (/\.(?:spec|test)\./.test(name)) return 'it is a *.spec.* or *.test.* file';
  if (rel.startsWith(`${localeDir}/`)) return `it lies in the locale directory "${localeDir}"`;
  return null;
}

function walk(rootAbs, rel, localeDir, out) {
  for (const e of listDir(path.join(rootAbs, ...rel.split('/'))).sort((a, b) => cmp(a.name, b.name))) {
    const childRel = rel === '.' ? e.name : `${rel}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
      if (childRel === localeDir) continue;
      walk(rootAbs, childRel, localeDir, out);
    } else if (e.isFile() && !exclusion(childRel, localeDir)) {
      out.push(childRel);
    }
  }
}

function normalizeKey(cfg, key) {
  if (cfg.layout !== 'namespaced') return key;
  return key.includes(':') ? key : `${cfg.defaultNamespace}:${key}`;
}

// Returns Map key -> first file (byte order) that uses it.
function loadUsage(root, cfg) {
  const files = [];
  // An entry is a directory to walk or a file (already checked by loadConfig); an absent one is empty.
  for (const entry of cfg.sources) {
    const stat = statOf(root, entry);
    if (stat?.isFile()) files.push(entry);
    else if (stat?.isDirectory()) walk(root, entry, cfg.localeDir, files);
  }
  const sorted = [...new Set(files)].sort(cmp);
  const used = new Map();
  for (const rel of sorted) {
    const text = fs.readFileSync(path.join(root, ...rel.split('/')), 'utf8');
    for (const src of cfg.usagePatterns) {
      const re = new RegExp(src, 'g');
      let m;
      while ((m = re.exec(text)) !== null) {
        if (m[0] === '') re.lastIndex++;
        if (m[1] === undefined || m[1] === '') continue;
        const key = normalizeKey(cfg, m[1]);
        if (!used.has(key)) used.set(key, rel);
      }
    }
  }
  return used;
}

// ---------------------------------------------------------------------------
// The check (UI-LOC-6, UI-LOC-7, UI-LOC-9, UI-LOC-11, UI-LOC-17, UI-LOC-18)
// ---------------------------------------------------------------------------

function cmdCheck(root) {
  const cfg = loadConfig(root);
  const { locales, malformed } = loadLocales(root, cfg);
  // UI-LOC-10: an unreadable catalogue gives no trustworthy verdict, so only the malformed files show.
  if (malformed.length > 0) {
    process.stdout.write(malformed.sort(cmp).join('\n') + '\n');
    return 1;
  }
  const used = loadUsage(root, cfg);
  const source = locales.get(cfg.sourceLocale) || { keys: new Set(), namespaces: new Set() };
  const sourceUnits = unitsOf(source.keys);
  const findings = [];

  // UI-LOC-6: a used key must be a key of the source locale, or the base of a plural group.
  for (const [key, file] of used) {
    if (!source.keys.has(key) && !sourceUnits.has(key)) findings.push(`MISSING ${key} ${file}`);
  }
  // UI-LOC-7: a unit nobody used (for a group: neither its base nor any form), outside the dynamic prefixes.
  const prefixes = cfg.dynamicPrefixes.map((p) => normalizeKey(cfg, p));
  for (const [unit, members] of sourceUnits) {
    if (used.has(unit) || members.some((k) => used.has(k))) continue;
    if (prefixes.some((p) => unit.startsWith(p))) continue;
    findings.push(`UNUSED ${unit}`);
  }
  // UI-LOC-18: an entry that no key of any locale is equal to or below exempts any future key under it
  // from UNUSED without covering one today. Reported as written in the config; the comparison uses the
  // same normalised form as the UNUSED exemption above.
  cfg.dynamicPrefixes.forEach((entry, i) => {
    const covered = [...locales.values()].some((loc) => [...loc.keys].some((k) => k.startsWith(prefixes[i])));
    if (!covered) findings.push(`DEAD-PREFIX ${entry}: covers no key`);
  });
  // UI-LOC-9, UI-LOC-17: parity of every other locale with the source locale.
  for (const [name, loc] of locales) {
    if (name === cfg.sourceLocale) continue;
    const skip = new Set();
    for (const ns of source.namespaces) if (!loc.namespaces.has(ns)) { findings.push(`PARITY-MISSING-NAMESPACE ${name} ${ns}`); skip.add(`${ns}:`); }
    for (const ns of loc.namespaces) if (!source.namespaces.has(ns)) { findings.push(`PARITY-EXTRA-NAMESPACE ${name} ${ns}`); skip.add(`${ns}:`); }
    const skipped = (k) => [...skip].some((p) => k.startsWith(p));
    const units = unitsOf(loc.keys);
    for (const u of sourceUnits.keys()) if (!units.has(u) && !skipped(u)) findings.push(`PARITY-MISSING ${name} ${u}`);
    for (const u of units.keys()) if (!sourceUnits.has(u) && !skipped(u)) findings.push(`PARITY-EXTRA ${name} ${u}`);
  }

  if (findings.length > 0) {
    process.stdout.write(findings.sort(cmp).join('\n') + '\n');
    return 1;
  }
  process.stdout.write(`ui-locale: OK (${locales.size} locales, ${sourceUnits.size} keys)\n`);
  return 0;
}

const COMMANDS = { check: cmdCheck };

function parseArgs(argv) {
  let root = process.cwd();
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--root') {
      if (i + 1 >= argv.length) throw new UsageError('option --root needs a directory');
      root = path.resolve(argv[++i]);
    } else if (a.startsWith('-')) {
      throw new UsageError(`unknown option ${a}`);
    } else {
      positional.push(a);
    }
  }
  if (positional.length === 0) throw new UsageError(`missing command (one of: ${Object.keys(COMMANDS).join(', ')})`);
  if (positional.length > 1) throw new UsageError(`unexpected argument ${JSON.stringify(positional[1])}`);
  if (!Object.prototype.hasOwnProperty.call(COMMANDS, positional[0])) {
    throw new UsageError(`unknown command ${JSON.stringify(positional[0])} (one of: ${Object.keys(COMMANDS).join(', ')})`);
  }
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new UsageError(`--root ${JSON.stringify(root)} is not a directory`);
  // UI-ROOT-5: the project root is the application root, whichever directory the command starts in.
  return { command: positional[0], root: uiRoot.appRootOf(root) };
}

function main() {
  try {
    const { command, root } = parseArgs(process.argv.slice(2));
    process.exitCode = COMMANDS[command](root);
  } catch (e) {
    if (e instanceof UsageError) {
      process.stderr.write(`ui-locale: ${e.message}\n`);
      process.exitCode = 2;
    } else {
      throw e;
    }
  }
}

main();

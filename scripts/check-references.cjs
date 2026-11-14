#!/usr/bin/env node
'use strict';
// ---------------------------------------------------------------------------
// check-references — the mechanical guard for the most frequent review finding
// of a release: text is moved, deleted or renumbered, but a reference to it
// ("workflow.md §8", "see `docs/x.md`") stays behind and leads an agent into
// the void or to the wrong rule.
//
// The root cause is the section NUMBER: renumbering silently retargets every
// reference. So references go through stable anchors instead:
//   * an anchor is an HTML comment on its own line directly above a heading,
//         <!-- id: merge-gate -->
//     (lowercase kebab-case, unique within its file);
//   * a reference is  <file>#<slug>  (e.g. workflow.md#merge-gate), or #<slug>
//     for an anchor in the same file;
//   * `§N` stays in headings for reading (consumer overrides are numbered by
//     the vendored section they replace) but is REJECTED as a reference.
//
// Same tier as scripts/check-task-numbers.sh: a real check over THIS
// repository's own tree, never vendored. Node built-ins only, one pass over
// the files, so the wall time stays in seconds.
//
// Scanned (markdown only): core/, stack/, tooling/ (*.md), README.md and the
// PROJECT-OWNED files under .claude/ (every *.md not listed in
// .claude/instructions.yml — the vendored copies are the same text as their
// sources). docs/ is not scanned.
// Shipped non-markdown files (*.cjs, *.js, *.sh, *.yml, *.json under core/, stack/,
// tooling/) get ONLY the docs/ rule below, never the anchor/section rules.
//
// Findings (each names file:line, the reference and why):
//   * <file>#<slug> whose file does not exist or has no such anchor;
//   * #<slug> with no such anchor in the same file;
//   * a duplicate anchor in a file, a malformed slug, an anchor comment not
//     directly above a heading;
//   * a `§N` used as a reference;
//   * in shipped text, a path to a file or directory that EXISTS in this
//     repository's docs/ (a consumer has no such file); a docs/ path that does
//     not exist here, such as docs/facts.lock, is a consumer-side path and is
//     not checked; the same holds for a path wrapped across two lines;
//   * a checked path that does not exist. In shipped text (core/, stack/,
//     tooling/) only paths into the shipped instruction trees (core/, stack/,
//     tooling/, and .claude/ spellings that map to them) are checked — any
//     other path there names a consumer-side file. In this repository's own
//     files (README.md, project-owned .claude/) every repo path is checked.
//     Links [text](relative) are checked everywhere.
//
// A vendored spelling (.claude/workflow.md, .claude/tooling/x.sh) resolves to
// its source (core/workflow.md, tooling/x.sh) the way instructions.yml maps
// them. A bare file name (workflow.md) resolves against every file of that
// name; the reference holds if ANY of them has the anchor.
//
// A deliberate exception is marked ON THE LINE with the literal comment
//   <!-- check-references: allow -->
// never by a central allowlist.
//
// Usage: node scripts/check-references.cjs [--repo <path>]
// Prints "FOUND: <file>:<line>: <reference> — <why>" per finding and exits 1;
// prints one OK line and exits 0 on a clean scan.
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');

const ALLOW_MARKER = '<!-- check-references: allow -->';
const SHIPPED_ROOTS = ['core', 'stack', 'tooling'];
const OWN_ROOTS = ['core', 'docs', 'scripts', 'tooling', 'stack', 'tests', 'adoption', '.claude'];
const FILE_EXT = 'md|cjs|sh|json|yml|yaml|xml';
const SLUG_RE = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function parseArgs(argv) {
  let repo = '.';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo' && i + 1 < argv.length) repo = argv[++i];
    else {
      process.stderr.write(`ERROR: unrecognized argument '${argv[i]}'\nUsage: node scripts/check-references.cjs [--repo <path>]\n`);
      process.exit(2);
    }
  }
  return path.resolve(repo);
}

const REPO = parseArgs(process.argv.slice(2));
const toPosix = (p) => p.split(path.sep).join('/');

// --- file index ------------------------------------------------------------
const SKIP_DIRS = new Set(['.git', 'node_modules', 'worktrees', 'secrets', '.markers']);
const allFiles = [];
function walk(dir) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of entries) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      walk(path.join(dir, e.name));
    } else if (e.isFile()) {
      allFiles.push(toPosix(path.relative(REPO, path.join(dir, e.name))));
    }
  }
}
walk(REPO);
const fileSet = new Set(allFiles);
const dirSet = new Set();
for (const f of allFiles) {
  const parts = f.split('/');
  for (let i = 1; i < parts.length; i++) dirSet.add(parts.slice(0, i).join('/'));
}
const byBase = new Map();
for (const f of allFiles) {
  const b = path.posix.basename(f);
  if (!byBase.has(b)) byBase.set(b, []);
  byBase.get(b).push(f);
}

// Vendored set from the manifest: lines "<sha256>  <path>".
const vendored = new Set();
try {
  for (const l of fs.readFileSync(path.join(REPO, '.claude/instructions.yml'), 'utf8').split(/\r?\n/)) {
    const m = /^[0-9a-f]{64}\s+(\S+)/.exec(l);
    if (m) vendored.add(m[1]);
  }
} catch (e) { /* no manifest: nothing is vendored */ }

// A role a stack layer ships lands in a consumer at the path a core role's files do
// (.claude/skills/<role>/SKILL.md, .claude/agents/<role>.md, .claude/templates/project_patterns/<role>.md),
// while its source sits in the layer: a reference to the installed path resolves to the layer source.
// Read inline, not through tooling/layer-roles.cjs: this script is run from copies by its own oracle, and
// the manifests are validated by the size-budget and install paths; a malformed one is skipped here.
const layerRoleSource = new Map();
for (const f of allFiles.filter((p) => /^stack\/[^/]+\/layer\.json$/.test(p))) {
  const layer = path.posix.dirname(f);
  let roles = [];
  try { roles = JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8')).roles || []; } catch (e) { continue; }
  if (!Array.isArray(roles)) continue;
  for (const r of roles) {
    if (!r || typeof r.name !== 'string') continue;
    const dests = {
      skill: `.claude/skills/${r.name}/SKILL.md`,
      agent: `.claude/agents/${r.name}.md`,
      patterns: `.claude/templates/project_patterns/${r.name}.md`,
    };
    for (const k of Object.keys(dests)) if (typeof r[k] === 'string') layerRoleSource.set(dests[k], `${layer}/${r[k]}`);
  }
}

// --- anchors ---------------------------------------------------------------
const anchorCache = new Map();
const lineCache = new Map();
function readLines(rel) {
  if (!lineCache.has(rel)) lineCache.set(rel, fs.readFileSync(path.join(REPO, rel), 'utf8').split(/\r?\n/));
  return lineCache.get(rel);
}
const ANCHOR_LINE = /^<!--\s*id:\s*(\S*)\s*-->\s*$/;
// A rule tag opens a bullet ("* §3 text", "* §2 §4 text"): it DEFINES the tag a
// consumer override is numbered by (stack/modules), it does not reference it.
const RULE_TAG_RUN = /^(\s*[*-]\s+)(?:§\d+\s+)+/;
const HEADING_LINE = /^(#{1,6}\s|\*\*|\s*[*-]\s+§\d)/;
// {slugs:Set, problems:[{line,msg}]} for one file; fenced code is skipped.
function anchorsOf(rel) {
  if (anchorCache.has(rel)) return anchorCache.get(rel);
  const slugs = new Set();
  const problems = [];
  const lines = readLines(rel);
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const fm = /^\s*(```+|~~~+)/.exec(lines[i]);
    if (fm) { if (!fence) fence = fm[1][0]; else if (fm[1][0] === fence) fence = null; continue; }
    if (fence) continue;
    const m = ANCHOR_LINE.exec(lines[i]);
    if (!m) continue;
    const slug = m[1];
    if (!SLUG_RE.test(slug)) {
      problems.push({ line: i + 1, ref: lines[i].trim(), msg: `malformed anchor slug "${slug}" (lowercase kebab-case, starts with a letter)` });
      continue;
    }
    if (slugs.has(slug)) {
      problems.push({ line: i + 1, ref: lines[i].trim(), msg: `duplicate anchor "${slug}" in this file` });
    }
    slugs.add(slug);
    let j = i + 1;
    while (j < lines.length && lines[j].trim() === '') j++;
    if (j >= lines.length || !HEADING_LINE.test(lines[j])) {
      problems.push({ line: i + 1, ref: lines[i].trim(), msg: 'anchor is not directly above a heading' });
    }
  }
  const r = { slugs, problems };
  anchorCache.set(rel, r);
  return r;
}

// --- file resolution -------------------------------------------------------
function resolveFile(token, fromRel) {
  const t = token.replace(/^\.\//, '');
  const out = new Set();
  const add = (p) => { if (fileSet.has(p)) out.add(p); };
  if (t.startsWith('.claude/')) {
    const p = t.slice('.claude/'.length);
    add('core/' + p);
    if (p.startsWith('tooling/') || p.startsWith('stack/')) add(p);
    if (p.startsWith('commands/')) add('tooling/' + p);
    if (layerRoleSource.has(t)) add(layerRoleSource.get(t));
    // Project-owned file (not in the manifest): the literal path is the source.
    if (fileSet.has(t) && !vendored.has(t)) out.add(t);
    return [...out];
  }
  if (t.includes('/')) {
    add(t);
    add(path.posix.join(path.posix.dirname(fromRel), t));
    if (out.size === 0) {
      // partial path ("architect/SKILL.md", "skills/coder/SKILL.md")
      for (const f of byBase.get(path.posix.basename(t)) || []) {
        if (f.endsWith('/' + t) && !vendored.has(f)) out.add(f);
      }
    }
    return [...out];
  }
  for (const f of byBase.get(t) || []) if (!vendored.has(f)) out.add(f);
  return [...out];
}

// docs/ paths the shipped stack/docs layer names as a convention for consumers, never as a file of this repo.
const CONSUMER_DOCS_CONVENTIONS = ['docs/assets', 'docs/facts.lock'];

// --- git-ignored / consumer-side paths -------------------------------------
const VENDORED_SUBTREES = ['tooling', 'skills', 'agents', 'commands', 'templates', 'stack', 'output-styles'];
const ignoredCache = new Map();
// A `git check-ignore` process costs ~60 ms to start on Windows, so the paths are not asked one by one:
// the scan runs twice. The first run only COLLECTS the paths gitIgnored() is asked about (the set is the
// same whatever the answers are: every call site queries a path derived from the text alone), then
// prefetchIgnored() asks git once for all of them, and the second run reads the answers from the cache.
let collectingIgnored = false;
const collectedIgnored = new Set();
function gitIgnoredNow(p) {
  try {
    const cp = require('child_process');
    // A directory-only rule ("/dir/") matches a path that does not exist only with the trailing slash.
    return [p, p + '/'].some((q) => cp.spawnSync('git', ['-C', REPO, 'check-ignore', '-q', '--', q], { stdio: 'ignore' }).status === 0);
  } catch (e) { return false; }
}
function prefetchIgnored(paths) {
  if (paths.size === 0) return;
  const cp = require('child_process');
  const asked = [];
  for (const p of paths) asked.push(p, p + '/');
  const r = cp.spawnSync('git', ['-C', REPO, 'check-ignore', '--stdin', '-z'], { input: asked.join('\0') + '\0', encoding: 'utf8', maxBuffer: 1 << 28 });
  // Status 1 = none of the paths is ignored. Anything else (git missing, or one path git refuses, e.g. one
  // outside the repository, which aborts the whole batch) leaves the cache empty: gitIgnored() then asks per path,
  // exactly as before.
  if (r.error || (r.status !== 0 && r.status !== 1)) return;
  const hit = new Set(String(r.stdout).split('\0'));
  for (const p of paths) ignoredCache.set(p, hit.has(p) || hit.has(p + '/'));
}
function gitIgnored(p) {
  if (collectingIgnored) { collectedIgnored.add(p); return false; }
  if (ignoredCache.has(p)) return ignoredCache.get(p);
  const r = gitIgnoredNow(p);
  ignoredCache.set(p, r);
  return r;
}
// In SHIPPED text a .claude/ path outside the vendored-mapped subtrees is a consumer's own
// file; a git-ignored path is local runtime state (.claude/secrets/).
function consumerOrLocal(p, shipped) {
  if (shipped && p.startsWith('.claude/')) {
    const seg = p.split('/')[1];
    if (!VENDORED_SUBTREES.includes(seg)) return true;
    if (/^\.claude\/skills\/[^/]+\/project_patterns\.md$/.test(p)) return true;
  }
  return gitIgnored(p);
}
function dirExists(p) {
  const t = p.replace(/^\.claude\//, '');
  return dirSet.has(p) || (p.startsWith('.claude/') && (dirSet.has('core/' + t) || dirSet.has(t) || dirSet.has('tooling/' + t) ||
    [...layerRoleSource.keys()].some((k) => k.startsWith(p + '/'))));
}
function pathResolves(p, rel) {
  if (p.startsWith('.claude/')) return resolveFile(p, rel).length > 0 || dirExists(p);
  if (fileSet.has(p) || dirSet.has(p)) return true;
  // A stack layer's files name their paths relative to the layer root, the
  // way they land in a consumer (stack/docs/tooling/x.cjs is tooling/x.cjs).
  const layer = /^(stack\/[^/]+)\//.exec(rel);
  return !!layer && (fileSet.has(`${layer[1]}/${p}`) || dirSet.has(`${layer[1]}/${p}`));
}

// --- scanning --------------------------------------------------------------
const FILE_RE = `(?:[\\w.\\-]+/)*[\\w.\\-]+\\.(?:${FILE_EXT})`;
const FILE_ANCHOR_RE = new RegExp(`(${FILE_RE})#([A-Za-z][\\w-]*)`, 'g');
// A same-file #slug: not glued to a word, path, another # or "](" link opener.
const SAME_ANCHOR_RE = /(?<![\w/#&.)-])(?<!\]\()#([a-z][a-z0-9-]*[a-z0-9])(?![\w/])/g;
const SECTION_RE = /§§?\s*\d/;
const TICK_RE = /`([^`\n]+)`/g;
// <file> "Heading", <file>, "Heading", `<file>`'s "Heading", SKILL "Heading" (straight or curly quotes).
const HEADING_NAME_RE = new RegExp(`(?:${FILE_RE}|\\bSKILL)\`?(?:'s)?[\\s,;:(\\u2014\\u2192>-]*(?:\\bsection\\b\\s*)?["\\u201c][A-Z\`][^"\\u201d\\n]{1,80}["\\u201d]`, 'g');
// A docs/... path not glued to a word, path or dot before it (so stack/docs/x and
// docs-translated/ru/docs/x are not matched).
const DOCS_REF_RE = /(?<![\w/.-])docs\/[\w.\-/#]+/g;
const LINK_RE = /\]\(([^)\s]+)\)/g;

// A docs/ path broken by a line wrap: the line ends in a path fragment and the next line,
// once its comment prefix (//, #, *) and indent are stripped, continues the path. Returns the
// joined docs/ path that EXISTS here, else null. The continuation must open with a word character, so a bare "docs/" followed by "...", "#" or "." never collapses to the docs directory itself. Prose such as "under docs/" + "is a ..." joins
// to a path that does not exist, so it stays free.
const WRAP_TAIL_RE = /(?<![\w/.-])docs\/[\w.\-/#]*$/;
// The continuation must open with a word character: a bare "docs/" followed by "...", "#" or "."
// would otherwise collapse to the docs directory itself and report ordinary prose.
const WRAP_HEAD_RE = /^\w[\w.\-/#]*/;
const WRAP_PREFIX_RE = /^\s*(?:\/\/|#|\*)*\s*/;
function wrappedDocsRef(lines, idx) {
  const line = lines[idx];
  if (idx + 1 >= lines.length || !line.includes('docs/')) return null;
  const tail = WRAP_TAIL_RE.exec(line);
  if (!tail) return null;
  const next = lines[idx + 1];
  if (next.includes(ALLOW_MARKER)) return null;
  const head = WRAP_HEAD_RE.exec(next.replace(WRAP_PREFIX_RE, ''));
  if (!head) return null;
  const dp = (tail[0] + head[0]).replace(/#.*$/, '').replace(/[.,;:)]+$/, '').replace(/\/+$/, '');
  if (CONSUMER_DOCS_CONVENTIONS.some((c) => dp === c || dp.startsWith(c + '/'))) return null;
  return fileSet.has(dp) || dirSet.has(dp) ? dp : null;
}

function placeholderish(s) {
  return /[<>*{}$|]|\.\.\.|\\|\s|\bvX\.Y\.Z\b/.test(s);
}

function scanFile(rel, findings) {
  const lines = readLines(rel);
  const shipped = SHIPPED_ROOTS.includes(rel.split('/')[0]);
  for (const p of anchorsOf(rel).problems) findings.push(`${rel}:${p.line}: ${p.ref} — ${p.msg}`);
  let fence = null;
  lines.forEach((line, idx) => {
    const lineNo = idx + 1;
    const fm = /^\s*(```+|~~~+)/.exec(line);
    if (fm) { if (!fence) fence = fm[1][0]; else if (fm[1][0] === fence) fence = null; return; }
    if (fence) return; // code fences hold examples and templates, not live references
    if (line.includes(ALLOW_MARKER)) return;
    if (ANCHOR_LINE.test(line)) return;
    const report = (ref, why) => findings.push(`${rel}:${lineNo}: ${ref} — ${why}`);
    let m;

    // §N is no longer a valid way to reference a section.
    const tagless = rel.startsWith('stack/modules/') ? line.replace(RULE_TAG_RUN, '$1') : line;
    if (SECTION_RE.test(tagless)) {
      const sm = /§§?\s*\d+(?:\.\d+)*/.exec(tagless);
      report(sm[0], 'section-number reference; reference the stable anchor <file>#<slug> instead');
    }

    // A heading named in quotes next to a file (or a role's "SKILL") is the
    // third, unchecked way to point at a section: rejected like §N.
    HEADING_NAME_RE.lastIndex = 0;
    while ((m = HEADING_NAME_RE.exec(line))) {
      report(m[0], 'heading-name reference; reference the stable anchor <file>#<slug> instead');
    }

    // <file>#<slug>
    FILE_ANCHOR_RE.lastIndex = 0;
    const anchorSpans = [];
    while ((m = FILE_ANCHOR_RE.exec(line))) {
      anchorSpans.push([m.index, m.index + m[0].length]);
      const cands = resolveFile(m[1], rel);
      if (cands.length === 0) { report(m[0], `file "${m[1]}" does not exist`); continue; }
      // docs/ is not anchored (not scanned): a link into it keeps its renderer-made
      // heading fragment, so only the file itself is checked there.
      if (cands.every((c) => c.startsWith('docs/'))) continue;
      if (!cands.some((c) => c.endsWith('.md') && anchorsOf(c).slugs.has(m[2]))) {
        report(m[0], `no anchor "${m[2]}" in ${cands.join(', ')}`);
      }
    }
    // #<slug> in the same file (skip text already consumed as <file>#<slug>)
    SAME_ANCHOR_RE.lastIndex = 0;
    while ((m = SAME_ANCHOR_RE.exec(line))) {
      if (anchorSpans.some(([s, e]) => m.index >= s && m.index < e)) continue;
      if (!anchorsOf(rel).slugs.has(m[1])) report(`#${m[1]}`, `no anchor "${m[1]}" in this file`);
    }

    // Shipped text must not point into THIS repository's docs/ tree: a consumer has no such file.
    // A docs/ path that does not exist here is a consumer-side path (docs/facts.lock) and stays unchecked.
    if (shipped) {
      DOCS_REF_RE.lastIndex = 0;
      while ((m = DOCS_REF_RE.exec(line))) {
        const dp = m[0].replace(/#.*$/, '').replace(/[.,;:)]+$/, '').replace(/\/+$/, '');
        // docs/assets is the stack/docs layer's own recommended consumer-side convention for fact assets; this
        // repository now has such a folder too, which does not make the shipped mention a pointer into it.
        if (CONSUMER_DOCS_CONVENTIONS.some((c) => dp === c || dp.startsWith(c + '/'))) continue;
        if (fileSet.has(dp) || dirSet.has(dp)) report(dp, "shipped instructions must not reference this repository's docs/");
      }
      const wrapped = wrappedDocsRef(lines, idx);
      if (wrapped) report(wrapped, "shipped instructions must not reference this repository's docs/ (path wrapped across two lines)");
    }

    // backticked repo paths
    TICK_RE.lastIndex = 0;
    while ((m = TICK_RE.exec(line))) {
      let p = m[1].trim();
      if (placeholderish(p)) continue;
      p = p.replace(/#[\w-]*$/, '').replace(/:\d+$/, '').replace(/\/+$/, '');
      if (!p.includes('/')) continue;
      const root = p.split('/')[0];
      if (!OWN_ROOTS.includes(root)) continue;
      // Shipped text: only paths into the shipped trees are ours to check.
      if (shipped && !(SHIPPED_ROOTS.includes(root) || (root === '.claude' && !consumerOrLocal(p, true)))) continue;
      if (!pathResolves(p, rel) && !consumerOrLocal(p, shipped)) report(`\`${m[1]}\``, 'path does not exist');
    }

    // markdown links to a relative target
    LINK_RE.lastIndex = 0;
    while ((m = LINK_RE.exec(line))) {
      const target = m[1].split('#')[0];
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target) || placeholderish(target)) continue;
      const abs = path.posix.normalize(path.posix.join(path.posix.dirname(rel), target)).replace(/\/+$/, '');
      if (!fileSet.has(abs) && !dirSet.has(abs)) report(`](${m[1]})`, 'link target does not exist');
    }
  });
}

// Shipped non-markdown files (.cjs/.js/.sh/.yml/.json): only the docs/ rule applies (no anchors, no §N, no path checks).
const NON_MD_RE = /\.(?:cjs|js|sh|yml|json)$/;
function scanDocsOnly(rel, findings) {
  readLines(rel).forEach((line, idx) => {
    if (line.includes(ALLOW_MARKER)) return;
    DOCS_REF_RE.lastIndex = 0;
    let m;
    while ((m = DOCS_REF_RE.exec(line))) {
      const dp = m[0].replace(/#.*$/, '').replace(/[.,;:)]+$/, '').replace(/\/+$/, '');
      if (CONSUMER_DOCS_CONVENTIONS.some((c) => dp === c || dp.startsWith(c + '/'))) continue;
      if (fileSet.has(dp) || dirSet.has(dp)) findings.push(`${rel}:${idx + 1}: ${dp} — shipped instructions must not reference this repository's docs/`);
    }
    const wrapped = wrappedDocsRef(readLines(rel), idx);
    if (wrapped) findings.push(`${rel}:${idx + 1}: ${wrapped} — shipped instructions must not reference this repository's docs/ (path wrapped across two lines)`);
  });
}

function inScope(f) {
  if (!f.endsWith('.md')) return false;
  if (f === 'README.md') return true;
  if (/^(core|stack|tooling)\//.test(f)) return true;
  if (f.startsWith('.claude/')) return !vendored.has(f);
  return false;
}

const findings = [];
const scanned = allFiles.filter(inScope).sort();
if (scanned.length === 0) {
  process.stderr.write(`ERROR: no in-scope *.md files under '${REPO}' (core/, stack/, tooling/, README.md, project-owned .claude/)\n`);
  process.exit(1);
}
// Collecting run (findings discarded; only scanFile() asks gitIgnored()), one batched git call, then the real run: see gitIgnored().
collectingIgnored = true;
for (const f of scanned) scanFile(f, []);
collectingIgnored = false;
prefetchIgnored(collectedIgnored);
for (const f of scanned) scanFile(f, findings);
const scannedNonMd = allFiles.filter((f) => NON_MD_RE.test(f) && /^(core|stack|tooling)\//.test(f)).sort();
for (const f of scannedNonMd) scanDocsOnly(f, findings);

if (findings.length > 0) {
  for (const f of findings) process.stdout.write(`FOUND: ${f}\n`);
  process.stderr.write(`\nERROR: ${findings.length} reference(s) do not resolve in ${scanned.length} scanned .md file(s) and ${scannedNonMd.length} shipped non-markdown file(s). Fix the reference, or mark a deliberate exception on that line with '${ALLOW_MARKER}'.\n`);
  process.exit(1);
}
process.stdout.write(`OK: every anchor/path reference resolves in ${scanned.length} .md file(s) scanned (docs/ rule also over ${scannedNonMd.length} non-markdown file(s))\n`);

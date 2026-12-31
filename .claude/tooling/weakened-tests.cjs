#!/usr/bin/env node
// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * weakened-tests — names each test a merge request removed or weakened and wants a reason for it (facts TOOL-TEST-1
 * to TOOL-TEST-15). Runs as the CI job tooling-weakened-tests
 * (tooling/ci/weakened-tests.yml) and by hand before a push:
 *
 *   node .claude/tooling/weakened-tests.cjs [--base <ref>] [--description <file>]
 *
 * Exit status: 0 no unsettled finding (or no .claude/weakened-tests.json: the check is off), 1 unsettled findings,
 * 2 the check could not be made.
 *
 * Classified hybrid, Task #1469 — the CI job and a hand run before a push use the same script; it reads the local
 * repository only, with no network access and no token.
 *
 * Owns the config, the matching of cases between two commits, the findings, the reason lines and git. Reading a test
 * file is weakened-tests-read.cjs.
 */
'use strict';

const fs = require('fs');
const { execFileSync } = require('child_process');
const { readTestFile, Unreadable } = require('./weakened-tests-read.cjs');

const CONFIG_PATH = '.claude/weakened-tests.json';
const BASE_VARIABLE = 'CI_MERGE_REQUEST_DIFF_BASE_SHA';
const DEFAULTS = {
  testCalls: ['it', 'test', 'fit', 'xit', 'xtest'],
  suiteCalls: ['describe', 'fdescribe', 'xdescribe', 'test.describe'],
  testAnnotations: ['Test', 'ParameterizedTest', 'RepeatedTest', 'TestFactory', 'TestTemplate'],
  assertions: ['expect', 'assert*', 'verify', 'fail'],
  marks: ['skip', 'only', 'todo', 'fail', 'fails', 'failing', 'fixme', 'xfail', 'skipIf', 'runIf', 'xit', 'xtest', 'fit', 'xdescribe',
    'fdescribe', 'Disabled', 'Ignore'],
};
const NEARLY = 0.9;
const NEARLY_MIN_TOKENS = 20;

// ---- config ---------------------------------------------------------------------------------------------------------

function parseConfig(text) {
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`${CONFIG_PATH} is not JSON: ${e.message}`);
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${CONFIG_PATH} must be a JSON object`);
  const known = ['testFiles', ...Object.keys(DEFAULTS)];
  for (const key of Object.keys(raw)) {
    if (!known.includes(key)) throw new Error(`${CONFIG_PATH}: unknown key "${key}" (known: ${known.join(', ')})`);
    if (!Array.isArray(raw[key]) || raw[key].some((v) => typeof v !== 'string' || v === '')) {
      throw new Error(`${CONFIG_PATH}: "${key}" must be a list of non-empty strings`);
    }
  }
  if (raw.testFiles === undefined || raw.testFiles.length === 0) {
    throw new Error(`${CONFIG_PATH}: "testFiles" is required and must be a non-empty list of path patterns`);
  }
  return { ...DEFAULTS, ...raw };
}

// `*` stands for any part of one name, `**` for any number of directories.
function globToRegExp(pattern) {
  const segments = pattern.split('/');
  let source = '';
  segments.forEach((segment, i) => {
    const last = i === segments.length - 1;
    if (segment === '**') {
      source += last ? '.*' : '(?:[^/]*/)*';
    } else {
      source += segment.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + (last ? '' : '/');
    }
  });
  return new RegExp(`^${source}$`);
}

// ---- likeness of two bodies -----------------------------------------------------------------------------------------

// The length of the longest common subsequence of two token lists, or -1 when more than `maxEdits` insertions and
// deletions lie between them (Myers' O(ND) difference algorithm). `meter` is charged the work done.
function commonLength(a, b, maxEdits, meter) {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  meter.used += head + tail;
  if (Math.abs(n - m) > maxEdits) return -1;
  const limit = Math.min(maxEdits, n + m);
  const furthest = new Int32Array(2 * limit + 3);
  const zero = limit + 1;
  for (let d = 0; d <= limit; d++) {
    meter.used += d + 1;
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && furthest[zero + k - 1] < furthest[zero + k + 1]) ? furthest[zero + k + 1] : furthest[zero + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[head + x] === b[head + y]) { x++; y++; meter.used++; }
      furthest[zero + k] = x;
      if (x >= n && y >= m) return head + tail + (n + m - d) / 2;
    }
  }
  return -1;
}

// What the matching needs of a case, computed once.
function profile(c) {
  if (c.profile === undefined) {
    const bag = new Map();
    for (const t of c.body) bag.set(t, (bag.get(t) || 0) + 1);
    c.profile = { key: c.body.join('\u0000'), bag };
  }
  return c.profile;
}

// The share of the longer body that stands in the other in the same order.
function similarity(a, b, meter) {
  const longer = Math.max(a.body.length, b.body.length);
  if (longer === 0) return 1;
  return commonLength(a.body, b.body, a.body.length + b.body.length, meter) / longer;
}

// The same share when the two bodies are nearly the same, otherwise 0.
function nearShare(a, b, meter) {
  const short = Math.min(a.body.length, b.body.length);
  const long = Math.max(a.body.length, b.body.length);
  const needed = Math.ceil(NEARLY * long - 1e-9);
  if (short < NEARLY_MIN_TOKENS || short < needed) return 0;
  // no common subsequence is longer than what the two token bags share
  let [few, many] = [profile(a).bag, profile(b).bag];
  if (few.size > many.size) [few, many] = [many, few];
  let shared = 0;
  for (const [t, count] of few) shared += Math.min(count, many.get(t) || 0);
  meter.used += few.size;
  if (shared < needed) return 0;
  const common = commonLength(a.body, b.body, a.body.length + b.body.length - 2 * needed, meter);
  return common >= needed ? common / long : 0;
}

// ---- matching (TOOL-TEST-4) -----------------------------------------------------------------------------------------

const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byPlace = (x, y) => order(x.path, y.path) || x.line - y.line;

// What comparing unmatched cases may cost in one run: the pairs compared and the token steps spent on them. Beyond
// either, cases stay unmatched and so `gone` (TOOL-TEST-13).
const BOUNDS = { pairs: 300000, steps: 300000000 };

const groupBy = (list, keyOf) => {
  const groups = new Map();
  for (const item of list) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
};

// The heads of near length that can be nearly the same as a base case. A head that shares enough tokens with it holds
// one of any `length - needed + 1` of its tokens, so only the heads that hold one of its rarest are looked at.
function candidateIndex(heads) {
  const holding = new Map(); // token -> heads whose body holds it
  for (const h of heads) {
    if (h.body.length < NEARLY_MIN_TOKENS) continue;
    for (const t of profile(h).bag.keys()) {
      if (!holding.has(t)) holding.set(t, []);
      holding.get(t).push(h);
    }
  }
  return (b, meter, most) => {
    const length = b.body.length;
    if (length < NEARLY_MIN_TOKENS) return [];
    let probes = length - Math.ceil(NEARLY * length - 1e-9) + 1;
    const found = new Set();
    const count = (t) => holding.get(t)?.length || 0;
    // the rarest first, so that the heads most likely to be the same are found before the cap of one case is reached
    for (const [t, times] of [...profile(b).bag].sort((x, y) => count(x[0]) - count(y[0]))) {
      for (const h of holding.get(t) || []) {
        meter.used++;
        if (h.body.length >= NEARLY * length - 1e-9 && NEARLY * h.body.length <= length + 1e-9) found.add(h);
        if (found.size >= most) break;
      }
      probes -= times;
      if (probes <= 0 || found.size >= most || meter.used > meter.steps) break;
    }
    return [...found];
  };
}

// Matches the cases of the base to those of the head, one to one; returns a Map base case -> head case.
// Cases of one body are interchangeable to every step, so bodies are compared once for each distinct one.
function matchCases(base, head, bounds = BOUNDS) {
  const matched = new Map();
  const taken = new Set();
  const meter = { used: 0, pairs: 0, steps: bounds.steps };
  const spent = () => meter.used > meter.steps || meter.pairs >= bounds.pairs;
  const openBase = () => base.filter((b) => !matched.has(b)).sort(byPlace);
  const openHead = () => head.filter((h) => !taken.has(h)).sort(byPlace);

  // The free members of a list of heads in their order, all of them or those of one file.
  const queues = new WeakMap(); // list -> Map path ('' for any) -> {list, at}
  const front = (list, path) => {
    let byPath = queues.get(list);
    if (byPath === undefined) {
      byPath = groupBy(list, (h) => h.path);
      for (const [key, members] of byPath) byPath.set(key, { members, at: 0 });
      byPath.set('', { members: list, at: 0 });
      queues.set(list, byPath);
    }
    const queue = byPath.get(path);
    if (queue === undefined) return undefined;
    while (queue.at < queue.members.length && taken.has(queue.members[queue.at])) queue.at++;
    return queue.members[queue.at];
  };
  // Matches pairs that are all equally good, `choices` being [bases, heads] lists: those of one file first, then in
  // the order of path and line.
  const assign = (choices) => {
    const open = new Map(); // base case -> the lists of heads it may take
    for (const [bases, heads] of choices) {
      for (const b of bases) {
        if (matched.has(b)) continue;
        if (!open.has(b)) open.set(b, []);
        open.get(b).push(heads);
      }
    }
    const inPlace = [...open.keys()].sort(byPlace);
    for (const samePath of [true, false]) {
      for (const b of inPlace) {
        if (matched.has(b)) continue;
        let best;
        for (const heads of open.get(b)) {
          const h = front(heads, samePath ? b.path : '');
          if (h !== undefined && (best === undefined || byPlace(h, best) < 0)) best = h;
        }
        if (best === undefined) continue;
        matched.set(b, best);
        taken.add(best);
      }
    }
  };

  // One step: within each group, equal bodies in order, then the others by likeness.
  const step = (groupOf, { equal, candidates, score }) => {
    const keyOf = (c) => `${groupOf(c)}\u0000\u0000${profile(c).key}`;
    const baseBodies = groupBy(openBase(), keyOf);
    const headBodies = groupBy(openHead(), keyOf);
    if (equal) {
      for (const [key, bases] of baseBodies) if (headBodies.has(key) && equal(bases[0])) assign([[bases, headBodies.get(key)]]);
    }
    if (!score) return;
    const stands = new Map(); // one free head of each body -> all heads of that body
    for (const heads of headBodies.values()) {
      const h = heads.find((x) => !taken.has(x));
      if (h !== undefined) stands.set(h, heads);
    }
    const groups = groupBy([...stands.keys()], groupOf);
    const look = candidates ? candidates([...stands.keys()]) : (b) => groups.get(groupOf(b)) || [];
    const open = [...baseBodies.values()].filter((bases) => bases.some((b) => !matched.has(b)));
    // the share of one body in the pairs that may be compared: with many like each other, none takes it all
    const most = Math.max(16, Math.floor(bounds.pairs / (open.length || 1)));
    const pairs = [];
    for (const bases of open) {
      if (spent()) break;
      for (const h of look(bases[0], meter, most)) {
        if (spent()) break;
        meter.pairs++;
        const likeness = score(bases[0], h);
        if (likeness !== null) pairs.push({ bases, heads: stands.get(h), likeness });
      }
    }
    pairs.sort((x, y) => y.likeness - x.likeness);
    for (let from = 0, to = 0; from < pairs.length; from = to) {
      while (to < pairs.length && pairs[to].likeness === pairs[from].likeness) to++;
      assign(pairs.slice(from, to).map((x) => [x.bases, x.heads]));
    }
  };

  // 1. same file, same full name, whatever the body: equal bodies, then the more alike, then what is left in order
  const place = (c) => `${c.path}\u0000${c.fullName}`;
  const twice = groupBy([...base, ...head], place);
  step(place, { equal: () => true, score: (b, h) => (twice.get(place(b)).length === 2 ? 1 : similarity(b, h, meter)) });
  const left = groupBy(openHead(), place);
  for (const [key, bases] of groupBy(openBase(), place)) if (left.has(key)) assign([[bases, left.get(key)]]);
  // 2. another file, same full name (those of one file are matched by now), body the same or nearly the same
  step((c) => c.fullName, { equal: () => true, score: (b, h) => nearShare(b, h, meter) || null });
  // 3. another full name, body the same and not empty (those of one name are matched by now)
  step(() => '', { equal: (b) => b.body.length > 0 });
  // 4. another full name, body nearly the same
  step(() => '', { candidates: candidateIndex, score: (b, h) => nearShare(b, h, meter) || null });
  return matched;
}

// ---- marks (TOOL-TEST-14) -------------------------------------------------------------------------------------------

// The marks that are findings, as a Map head node (case, suite or file) -> the names of the marks written on it.
function newMarks(base, head, matched) {
  const origin = new Map([...matched].map(([b, h]) => [h, b])); // head case -> the base case it was
  const under = new Map(); // head node -> the cases under it, a case under itself
  for (const h of head.filter((n) => !n.suite)) {
    for (let p = h; p !== null; p = p.parent) {
      if (!under.has(p)) under.set(p, []);
      under.get(p).push(h);
    }
  }
  const sameSuite = (b, node) => b.suite && Boolean(b.file) === Boolean(node.file) && b.fullName === node.fullName;
  const suitesByName = new Map(); // full name -> the suites and files of the base that have it
  for (const b of base) {
    if (!b.suite) continue;
    if (!suitesByName.has(b.fullName)) suitesByName.set(b.fullName, []);
    suitesByName.get(b.fullName).push(b);
  }
  const before = (node) => (suitesByName.get(node.fullName) || []).filter((b) => sameSuite(b, node));
  const found = new Map();
  for (const node of head) {
    for (const [mark, conditional] of node.marks) {
      const cases = under.get(node) || [];
      let isNew;
      if (cases.length === 0) {
        // a suite or file with no case is compared by its full name; no case that existed comes under it
        isNew = !conditional && !before(node).some((b) => b.carried.has(mark));
      } else {
        const lacking = cases.filter((c) => !origin.get(c)?.carried.has(mark));
        const existed = cases.filter((c) => origin.has(c));
        // an added case is none where the suite carried the mark: under its name in this file, or (renamed, moved)
        // every case that existed under it had the mark from above
        const stood = () => before(node).some((b) => b.path === node.path && b.carried.has(mark))
          || (node.suite && existed.length > 0 && existed.every((c) => origin.get(c).parent?.carried.has(mark)));
        isNew = lacking.some((c) => origin.has(c)) || (!conditional && lacking.length > 0 && !stood());
      }
      if (!isNew) continue;
      if (!found.has(node)) found.set(node, []);
      found.get(node).push(mark);
    }
  }
  return found;
}

// ---- findings (TOOL-TEST-5 to TOOL-TEST-7) --------------------------------------------------------------------------

// `files`: [{path, base, head}], the content of a test file on each side as a Buffer, or null where it is absent.
// Returns the findings {kind, path, line, name, ...}, ordered by path and line.
function compare(files, config, bounds) {
  const findings = [];
  const base = []; // the nodes of each side, of the readable files
  const head = [];
  const absent = new Map(); // path of a removed file -> its cases
  for (const file of files) {
    const read = (bytes) => (bytes === null ? [] : readTestFile(file.path, bytes, config).map((n) => Object.assign(n, { path: file.path })));
    const sides = [];
    let atHead = true; // the head is read first: the line of an unreadable file is a line of the head
    try {
      sides[1] = read(file.head);
      atHead = false;
      sides[0] = read(file.base);
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e;
      const why = atHead ? e.message : `${e.message}, at the merge base`;
      findings.push({ kind: 'unreadable', path: file.path, name: file.path, line: atHead ? e.line : 1, why });
      continue;
    }
    base.push(...sides[0]);
    head.push(...sides[1]);
    if (file.head === null) absent.set(file.path, sides[0].filter((n) => !n.suite));
  }

  const baseCases = base.filter((n) => !n.suite);
  const headCases = head.filter((n) => !n.suite);
  const matched = matchCases(baseCases, headCases, bounds);
  const finding = (kind, node, more) => findings.push({ kind, path: node.path, line: node.line, name: node.fullName, ...more });

  const removed = new Set();
  for (const [path, cases] of absent) {
    if (cases.length === 0 || cases.some((c) => matched.has(c))) continue;
    cases.forEach((c) => removed.add(c));
    findings.push({ kind: 'file', path, name: path, line: cases[0].line, cases: cases.length });
  }
  for (const b of baseCases) {
    const h = matched.get(b);
    if (h === undefined) {
      if (!removed.has(b)) finding('gone', b);
    } else if (h.assertions < b.assertions) {
      finding('assertions', b, { before: b.assertions, now: h.assertions });
    }
  }

  newMarks(base, head, matched).forEach((marks, node) => finding('mark', node, { marks }));

  return findings.sort((a, b) => order(a.path, b.path) || a.line - b.line || order(a.kind, b.kind) || order(a.name, b.name));
}

// ---- reason lines (TOOL-TEST-8, TOOL-TEST-9) ------------------------------------------------------------------------

const squeeze = (s) => s.replace(/\s+/g, ' ').trim();

// Sets `reason` on the findings the description settles; returns the lines that settle nothing, each with why.
function applyReasons(findings, description) {
  const useless = [];
  for (const line of description.split(/\r\n|\r|\n/)) {
    const m = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?test-reason\s*:(.*)$/i.exec(line);
    if (m === null) continue;
    const parts = /^\s*(gone|assertions|mark|file|unreadable)\s+(.*)$/i.exec(m[1]);
    const kind = parts && parts[1].toLowerCase();
    const rest = parts ? squeeze(parts[2]) : '';
    // the name may hold dashes of its own, so each finding's name is tried, the longest first
    const named = findings
      .filter((f) => f.kind === kind)
      .map((f) => {
        const name = squeeze(f.name);
        if (!rest.startsWith(name)) return null;
        const tail = rest.slice(name.length);
        if (tail === '') return { f, name, reason: '' };
        const dash = /^ ?(?:--|\u2013|\u2014)(.*)$/.exec(tail);
        return dash && { f, name, reason: dash[1].trim() };
      })
      .filter(Boolean)
      .sort((a, b) => b.name.length - a.name.length);
    const best = named.filter((c) => c.name === named[0].name);
    const report = (why) => useless.push({ line: line.trim(), why });
    if (best.length === 0) report(/--|\u2013|\u2014/.test(m[1]) ? 'names no finding' : 'has no reason or names no finding');
    else if (best[0].reason === '' || best[0].reason === '<reason>') report('has no reason');
    else {
      const open = best.find((c) => c.f.reason === undefined);
      if (open === undefined) report('repeats a settled one');
      else open.f.reason = best[0].reason;
    }
  }
  return useless;
}

// ---- report (TOOL-TEST-10) ------------------------------------------------------------------------------------------

function renderReport(findings, useless, { truncated }) {
  const out = [];
  for (const f of findings) {
    let detail = '';
    if (f.kind === 'assertions') detail = `  (${f.before} before, ${f.now} now)`;
    if (f.kind === 'file') detail = `  (${f.cases} test case(s))`;
    if (f.kind === 'mark') detail = `  (${f.marks.join(', ')})`;
    if (f.kind === 'unreadable') detail = `  (${f.why})`;
    out.push(`${f.path}:${f.line}  ${f.kind}  ${f.name}${detail}`);
    if (f.reason !== undefined) out.push(`    settled: ${f.reason}`);
  }
  if (useless.length > 0) {
    out.push('', 'test-reason lines that settle nothing:');
    for (const u of useless) out.push(`  ${u.why}: ${u.line}`);
  }
  const open = findings.filter((f) => f.reason === undefined);
  if (open.length === 0) {
    out.push(`weakened-tests: OK (${findings.length} finding(s), all settled)`);
    return out.join('\n');
  }
  out.push('');
  if (truncated) out.push('The merge request description was cut by GitLab: the test-reason lines have to stand early in it.');
  out.push('After editing the description, start a new pipeline. Lines for the description, each with its reason filled in:', '');
  for (const f of open) out.push(`test-reason: ${f.kind} ${f.name} -- <reason>`);
  out.push('', `weakened-tests: FAILED (${open.length} of ${findings.length} finding(s) have no reason)`);
  return out.join('\n');
}

// ---- git ------------------------------------------------------------------------------------------------------------

function git(cwd, args, input) {
  return execFileSync('git', args, { cwd, input, maxBuffer: 1 << 30, stdio: ['pipe', 'pipe', 'pipe'] });
}

function commitOf(cwd, ref) {
  try {
    return git(cwd, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).toString().trim();
  } catch {
    return null;
  }
}

// The test files that differ between two commits, with the content of each side.
function changedTestFiles(root, base, head, patterns) {
  const fields = git(root, ['diff', '--raw', '-z', '--no-renames', '--no-abbrev', base, head]).toString().split('\0');
  const files = [];
  const wanted = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const path = fields[i + 1];
    if (!patterns.some((p) => p.test(path))) continue;
    const [oldMode, newMode, oldId, newId] = fields[i].slice(1).split(' ');
    if (oldId === newId) continue;
    const file = { path, base: null, head: null };
    // only a regular file has test text: a link or a submodule counts as absent
    if (oldMode.startsWith('100')) wanted.push([file, 'base', oldId]);
    if (newMode.startsWith('100')) wanted.push([file, 'head', newId]);
    files.push(file);
  }
  if (wanted.length === 0) return files;
  const blobs = git(root, ['cat-file', '--batch'], wanted.map(([, , id]) => `${id}\n`).join(''));
  let at = 0;
  for (const [file, side, id] of wanted) {
    const end = blobs.indexOf(10, at);
    const [, type, size] = blobs.toString('utf8', at, end).split(' ');
    if (type !== 'blob') throw new Error(`git cannot give the content of ${file.path} (${id})`);
    file[side] = blobs.subarray(end + 1, end + 1 + Number(size));
    at = end + 2 + Number(size);
  }
  return files;
}

// ---- the command ----------------------------------------------------------------------------------------------------

function parseArguments(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    if ((argv[i] !== '--base' && argv[i] !== '--description') || argv[i + 1] === undefined) {
      throw new Error(`unknown or incomplete argument "${argv[i]}" (usage: weakened-tests.cjs [--base <ref>] [--description <file>])`);
    }
    out[argv[i].slice(2)] = argv[i + 1];
  }
  return out;
}

// Returns {status, text}; throws when the check cannot be made.
function run(argv, env, cwd) {
  const args = parseArguments(argv);
  const root = git(cwd, ['rev-parse', '--show-toplevel']).toString().trim();
  // the source branch's tip: in a merged-results pipeline HEAD is a merge with the target branch
  const head = commitOf(root, (args.base === undefined && env.CI_MERGE_REQUEST_SOURCE_BRANCH_SHA) || 'HEAD');
  if (head === null) throw new Error('the repository has no commit to check');
  if (git(root, ['ls-tree', '--name-only', head, '--', CONFIG_PATH]).length === 0) {
    return { status: 0, text: `weakened-tests: OK (the check is off: no ${CONFIG_PATH})` };
  }
  const config = parseConfig(git(root, ['cat-file', 'blob', `${head}:${CONFIG_PATH}`]).toString('utf8'));

  let base;
  if (args.base !== undefined) {
    const ref = commitOf(root, args.base);
    if (ref === null) throw new Error(`--base ${args.base} names no commit of this repository`);
    base = git(root, ['merge-base', ref, head]).toString().trim();
  } else {
    if (!env[BASE_VARIABLE]) {
      throw new Error(`${BASE_VARIABLE} is not set: outside a merge request pipeline pass --base <ref>; in one, enough history has to be fetched`);
    }
    base = commitOf(root, env[BASE_VARIABLE]);
    if (base === null) throw new Error(`the commit of ${BASE_VARIABLE} (${env[BASE_VARIABLE]}) is not in the clone: enough history has to be fetched`);
  }

  let description = '';
  if (args.description !== undefined) description = fs.readFileSync(args.description, 'utf8');
  else if (args.base === undefined) description = env.CI_MERGE_REQUEST_DESCRIPTION || '';

  const findings = compare(changedTestFiles(root, base, head, config.testFiles.map(globToRegExp)), config);
  const useless = applyReasons(findings, description);
  const text = renderReport(findings, useless, { truncated: env.CI_MERGE_REQUEST_DESCRIPTION_IS_TRUNCATED === 'true' });
  return { status: findings.some((f) => f.reason === undefined) ? 1 : 0, text };
}

module.exports = { run, compare, applyReasons, parseConfig, globToRegExp, changedTestFiles };

if (require.main === module) {
  try {
    const { status, text } = run(process.argv.slice(2), process.env, process.cwd());
    process.stdout.write(`${text}\n`);
    process.exitCode = status;
  } catch (e) {
    process.stderr.write(`weakened-tests: ERROR: ${e.message}${e.stderr ? `\n${e.stderr}` : ''}\n`);
    process.exitCode = 2;
  }
}

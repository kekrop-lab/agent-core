'use strict';
/*
 * Case table for tests/measure-start-context.test.sh — the offline oracle for
 * scripts/measure-start-context.cjs (Task #722). A small hand-built transcript with known token
 * numbers is measured and compared to values worked out by hand below; nothing here starts a
 * `claude` session or reads the real ~/.claude transcripts.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SCRIPT = path.join(REPO_ROOT, 'scripts', 'measure-start-context.cjs');
const M = require(SCRIPT);

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-start-context-test-'));
process.on('exit', () => fs.rmSync(WORK, { recursive: true, force: true }));

const cases = [];
const def = (label, fn) => cases.push({ label, fn });
const eq = (a, b, what) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what || 'value'}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
};
const near = (a, b, what) => {
  if (Math.abs(a - b) > 1e-6) throw new Error(`${what || 'value'}: expected ${b}, got ${a}`);
};

// ---- the fixture transcript -------------------------------------------------------------------------
// Call 1: context 10 + 0 + 1000 = 1010; asks for two reads (one instruction file, one worktree subject file).
// Call 2: context 5 + 1010 + 415 = 1430, i.e. 400 above call 1's context + output (20): split 300:100 by result length.
//         Its first line carries a partial output (1); the LAST line (30) is the final usage. Asks for one more read.
// Call 3: context 5 + 1430 + 225 = 1660, i.e. 200 above call 2's context + output (30): all to the one result.
const u = (input, output, cacheRead, cacheWrite) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheWrite });
const asst = (id, usage, content) => ({ type: 'assistant', timestamp: '2026-10-01T10:00:00.000Z', message: { id, usage, content } });
const use = (id, file) => ({ type: 'tool_use', id, name: 'Read', input: { file_path: file } });
const res = (id, len) => ({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'x'.repeat(len) }] } });
const FIXTURE_LINES = [
  { type: 'user', timestamp: '2026-10-01T09:59:59.000Z', message: { role: 'user', content: 'Task #123, branch task/123-x. Do the work.' } },
  asst('m1', u(10, 20, 0, 1000), [use('t1', 'C:\\repo\\.claude\\skills\\coder\\SKILL.md'), use('t2', 'C:\\repo\\.claude\\worktrees\\agent-a\\core\\workflow.md')]),
  res('t1', 300),
  res('t2', 100),
  asst('m2', u(5, 1, 1010, 415), [{ type: 'text', text: 'thinking' }]),
  asst('m2', u(5, 30, 1010, 415), [use('t3', '/repo/.claude/skills/coder/project_patterns.md')]),
  res('t3', 200),
  asst('m3', u(5, 10, 1430, 225), [{ type: 'text', text: 'done' }]),
];
const FIXTURE = `${FIXTURE_LINES.map((l) => JSON.stringify(l)).join('\n')}\n`;

def('instructionFile: the instruction files under .claude and skills/<role>/ count, a worktree subject file does not', () => {
  const ok = (p) => M.instructionFile(p);
  eq(ok('C:\\r\\.claude\\skills\\coder\\SKILL.md'), 'SKILL.md');
  eq(ok('/r/.claude/skills/reviewer/project_patterns.md'), 'project_patterns.md');
  eq(ok('/r/.claude/workflow.md'), 'workflow.md');
  eq(ok('/r/.claude/field-notes.md'), 'field-notes.md');
  eq(ok('/r/.claude/AGENTS.md'), 'AGENTS.md');
  eq(ok('/r/.claude/worktrees/agent-a/core/workflow.md'), null, 'worktree subject file');
  eq(ok('/r/.claude/worktrees/agent-a/.claude/workflow.md'), 'workflow.md', 'the worktree own vendored copy');
  eq(ok('/r/core/workflow.md'), null, 'no .claude segment');
  eq(ok('/r/.claude/notes.md'), null, 'not an instruction basename');
  eq(ok('/r/x.claude/workflow.md'), null, 'a segment merely ending in .claude');
  eq(ok('C:\\Users\\u\\.claude\\projects\\p\\sess\\tool-results\\hook-abc-1-stdout.txt'), 'hook-output (persisted SessionStart text)', 'a too-large hook output read back');
  eq(ok('/r/tool-results/other.txt'), null);
  eq(ok(undefined), null);
});

def('median and range, odd and even counts, empty input', () => {
  eq(M.median([3, 1, 2]), 2);
  eq(M.median([4, 1, 2, 3]), 2.5);
  eq(M.median([]), null);
  eq(M.range([5, 2, 9]), [2, 9]);
  eq(M.range([]), null);
});

def('analyze: calls grouped by message id, last line wins, first-call context, totals', () => {
  const a = M.analyze(FIXTURE);
  eq(a.calls, 3);
  eq(a.firstCallContext, 1010);
  eq(a.task, 123);
  eq(a.totals, { input: 20, output: 60, cacheRead: 2440, cacheWrite: 1640 });
  eq(a.processedTokens, 20 + 60 + 2440 + 1640);
  near(a.weightedCost, 20 + 1640 * 1.25 + 2440 * 0.1 + 60 * 5, 'weighted cost');
});

def('analyze: a read costs the context growth across the call that receives it, split by result length', () => {
  const a = M.analyze(FIXTURE);
  eq(a.reads.map((r) => [r.file, r.tokens, r.call, r.callsAfter]), [['SKILL.md', 300, 1, 1], ['project_patterns.md', 200, 2, 0]]);
  eq(a.instructionTokens, 500);
  eq(a.readPaths.length, 3, 'every Read is listed, instruction or not');
  eq(a.toolCalls, { Read: 3 });
});

def('analyze: shares use (1 + calls after) for processed and 1.25 + 0.1 x calls after for weighted', () => {
  const a = M.analyze(FIXTURE);
  near(a.processedShare, (300 * 2 + 200 * 1) / (20 + 60 + 2440 + 1640), 'processed share');
  near(a.weightedShare, (300 * (1.25 + 0.1) + 200 * 1.25) / 2614, 'weighted share');
});

def('analyze: no API call in the text gives null, never a zero-filled row', () => {
  eq(M.analyze('not json\n{"type":"system"}\n'), null);
});

def('analyze: the same facts come out of a stream-json shaped run (no timestamps, result event ignored)', () => {
  const lines = FIXTURE_LINES.map((l) => { const c = Object.assign({}, l); delete c.timestamp; return c; });
  lines.push({ type: 'result', subtype: 'success', total_cost_usd: 0.5 });
  const a = M.analyze(`${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  eq([a.calls, a.firstCallContext, a.instructionTokens, a.startedAt], [3, 1010, 500, null]);
});

def('aggregate: medians, ranges and per-file read tokens over several dispatches', () => {
  const a = M.analyze(FIXTURE);
  const b = Object.assign({}, a, { calls: 5, instructionTokens: 700, firstCallContext: 2000, reads: [{ file: 'SKILL.md', tokens: 700 }] });
  const s = M.aggregate([a, b]);
  eq(s.n, 2);
  eq(s.calls, { median: 4, range: [3, 5] });
  eq(s.instructionTokens, { median: 600, range: [500, 700] });
  eq(s.readTokensByFile['SKILL.md'], { n: 2, median: 500, range: [300, 700] });
});

def('measureBaseline: filters by role and window, skips a dispatch that read no instruction file, copies no transcript text', () => {
  const root = path.join(WORK, 'projects');
  const put = (session, agent, role, text) => {
    const dir = path.join(root, session, 'subagents');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `agent-${agent}.jsonl`), text);
    if (role) fs.writeFileSync(path.join(dir, `agent-${agent}.meta.json`), JSON.stringify({ agentType: role }));
  };
  put('s1', 'aaa', 'coder', FIXTURE);
  put('s1', 'bbb', 'reviewer', FIXTURE);
  put('s1', 'ccc', 'Explore', FIXTURE); // a role outside the sample
  put('s2', 'ddd', null, FIXTURE); // no meta: unusable
  put('s2', 'eee', 'coder', `${FIXTURE_LINES.slice(0, 1).concat(asst('z1', u(1, 1, 0, 100), [])).map((l) => JSON.stringify(l)).join('\n')}\n`); // reads nothing
  const all = M.measureBaseline(root, {});
  eq(Object.keys(all.dispatches).sort(), ['coder', 'reviewer']);
  eq(all.dispatches.coder.map((d) => d.id), ['aaa']);
  eq(all.summary.coder.instructionTokens.median, 500);
  const none = M.measureBaseline(root, { since: '2026-10-02T00:00:00Z' });
  eq(Object.keys(none.dispatches), [], 'window after the fixture start');
  const only = M.measureBaseline(root, { roles: ['reviewer'] });
  eq(Object.keys(only.dispatches), ['reviewer']);
  if (JSON.stringify(all).includes('Do the work')) throw new Error('the baseline output carries transcript text');
});

def('buildRows + renderTable: paired runs give the footprint, both differences, the estimate and the growth flag', () => {
  const dispatch = (calls, first, instr, weighted) => ({ calls, firstCallContext: first, instructionTokens: instr, weightedCost: weighted, weightedShare: 0.2, reads: [] });
  const rowsOf = [dispatch(10, 1000, 100, 100000), dispatch(30, 1200, 300, 300000), dispatch(20, 1100, 200, 200000)];
  const baseline = { dispatches: { coder: rowsOf }, summary: { coder: M.aggregate(rowsOf) } };
  const run = (tree, role, first, instr, reads) => ({ tree, role, firstCallContext: first, instructionTokens: instr, reads: reads || [] });
  const runs = [run('before', 'coder', 1100, 400), run('after', 'coder', 900, 100), run('before', 'qa', 1000, 0), run('after', 'qa', 1050, 0)];
  const rows = M.buildRows(baseline, runs);
  eq(rows.map((r) => r.role), ['coder', 'qa']);
  const c = rows[0];
  eq([c.realFirst, c.realInstr, c.realTotal], [1100, 200, 1300]);
  eq([c.beforeTotal, c.afterTotal, c.delta], [1500, 1000, -500]);
  near(c.deltaPct, -500 / 1500, 'delta pct');
  // Estimate against real dispatches: first-call shift (900 - 1100) plus the reads change (100 - 200).
  eq(c.estVsReal, -300);
  near(c.estVsRealPct, -300 / 1300, 'estimate pct');
  eq([c.grew, c.grewVsReal], [false, false]);
  eq(c.N, 20);
  // Weighted saving: 200 first-call tokens x (1.25 + 0.1 x 19) + 100 read tokens x (1.25 + 0.1 x 17) over the median weighted cost 200000.
  near(c.weightedSaving, (200 * 3.15 + 100 * 2.95) / 200000, 'weighted saving');
  near(c.instrShareAfter, (100 * 2.95) / (200000 - 925), 'after share of the reads');
  eq(c.instrShareBefore, 0.2);
  const q = rows[1];
  eq([q.grew, q.realTotal, q.estVsReal, q.weightedSaving], [true, null, null, null], 'qa has no baseline and grew by 50');
  const table = M.renderTable(rows);
  if (!/^\| coder \|/m.test(table) || !/-500 \(-33\.3%\)/.test(table) || !/\+50 \(\+5\.0%\)/.test(table)) throw new Error(`unexpected table:\n${table}`);
});

def('buildRows: the Architect control gets the field-notes median added once, and not twice when it read it itself', () => {
  const fn = { file: 'field-notes.md', tokens: 27000 };
  const baseline = { dispatches: { coder: [{ reads: [fn] }, { reads: [Object.assign({}, fn, { tokens: 29000 })] }] }, summary: {} };
  const mk = (reads) => [
    { tree: 'before', role: 'architect', firstCallContext: 50000, instructionTokens: 6000, reads },
    { tree: 'after', role: 'architect', firstCallContext: 55000, instructionTokens: 0, reads: [] },
  ];
  const added = M.buildRows(baseline, mk([{ file: 'SKILL.md', tokens: 6000 }]))[0];
  eq([added.beforeInstr, added.beforeTotal], [34000, 84000]);
  const own = M.buildRows(baseline, mk([fn]))[0];
  eq(own.beforeInstr, 6000, 'already read by the control itself');
});

def('buildTrees: before is the vendored .claude untouched, after has core/ laid over it; both carry their own Architect output style', () => {
  const trees = M.buildTrees(REPO_ROOT, path.join(WORK, 'out'));
  const read = (...p) => fs.readFileSync(path.join(...p), 'utf8');
  eq(read(trees.after, '.claude', 'agents', 'coder.md'), read(REPO_ROOT, 'core', 'agents', 'coder.md'));
  eq(read(trees.before, '.claude', 'agents', 'coder.md'), read(REPO_ROOT, '.claude', 'agents', 'coder.md'));
  eq(read(trees.after, 'core', 'output-styles', 'architect.md'), read(REPO_ROOT, 'core', 'output-styles', 'architect.md'));
  // "before" carries the vendored style once a re-vendor has landed it, the assembled source until then.
  const vendored = path.join(REPO_ROOT, '.claude', 'output-styles', 'architect.md');
  eq(read(trees.before, 'core', 'output-styles', 'architect.md'), fs.existsSync(vendored) ? read(vendored) : read(REPO_ROOT, 'core', 'output-styles', 'architect.md'));
  if (!fs.existsSync(path.join(trees.after, '.claude', 'AGENTS.md'))) throw new Error('project-owned .claude files must survive the overlay');
  if (fs.existsSync(path.join(trees.before, '.claude', 'secrets')) || fs.existsSync(path.join(trees.before, '.claude', 'worktrees'))) throw new Error('machine-local .claude state was copied');
});

def('sessionArgs: a role runs as --agent <role>, the Architect as a plain top-level session, always strict MCP', () => {
  const a = M.sessionArgs('coder', 'sonnet', '1.5', '/m.json');
  const i = a.indexOf('--agent');
  eq(a[i + 1], 'coder');
  eq(a.includes('--strict-mcp-config') && a.includes('--no-session-persistence'), true);
  eq(M.sessionArgs('architect', 'sonnet', '1.5', '/m.json').includes('--agent'), false);
});

const cli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

def('CLI: an unknown mode and a missing required option exit 2 with a named reason', () => {
  const r = cli('frobnicate');
  eq(r.status, 2);
  const b = cli('before');
  eq(b.status, 2);
  if (!/--projects-dir/.test(b.stderr)) throw new Error(`stderr: ${b.stderr}`);
});

def('CLI run: a scratch directory inside this repository is refused before any session starts', () => {
  const r = cli('run', '--out', path.join(REPO_ROOT, 'tests', 'scratch-should-not-exist'));
  eq(r.status, 2);
  if (!/inside this repository/.test(r.stderr)) throw new Error(`stderr: ${r.stderr}`);
  if (fs.existsSync(path.join(REPO_ROOT, 'tests', 'scratch-should-not-exist'))) throw new Error('the refused directory was created');
});

def('CLI before: prints rows and a median line for a projects directory', () => {
  const root = path.join(WORK, 'projects-cli');
  const dir = path.join(root, 's', 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'agent-q.jsonl'), FIXTURE);
  fs.writeFileSync(path.join(dir, 'agent-q.meta.json'), JSON.stringify({ agentType: 'coder' }));
  const r = cli('before', '--projects-dir', root);
  eq(r.status, 0);
  if (!/coder:/.test(r.stdout) || !/median n=1: calls 3 \(3-3\), instruction 500/.test(r.stdout)) throw new Error(`stdout: ${r.stdout}`);
});

let failed = 0;
for (const c of cases) {
  try {
    c.fn();
  } catch (e) {
    failed += 1;
    process.stdout.write(`FAIL [${c.label}]\n  ${e.message}\n`);
  }
}
if (failed) {
  process.stdout.write(`${failed} of ${cases.length} case(s) failed\n`);
  process.exit(1);
}
process.stdout.write(`OK: measure-start-context: ${cases.length} cases (instruction-file classification, context-delta attribution, shares, baseline walk and filters, row/table join, scratch trees, argument shape, CLI refusals)\n`);

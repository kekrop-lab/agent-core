#!/usr/bin/env node
'use strict';
/*
 * scripts/measure-start-context.cjs — Task #722: measures what the instruction review is meant to save,
 * the context a role starts with and the instruction text it reads before work, per role. Reproduces the
 * method of docs/decisions/role-scoped-instruction-reads.md (§1.1 and "Method notes") and adds the
 * "after" half: fresh headless sessions started from the assembled cores in the source tree.
 *
 * WHY scripts/ AND NOT tooling/: a measurement of THIS repository's own shipped text, run by hand before a
 * release; a consumer would be handed nothing it can use (same reasoning as scripts/behavioural/).
 * No third-party dependency; Node built-ins only. Reads transcripts read-only and writes aggregated
 * numbers only; it never copies a transcript into the repository.
 *
 * Modes:
 *   before  [--projects-dir <dir>] [--since <iso>] [--until <iso>] [--roles a,b] [--json]
 *       Walks <dir>/*\/subagents/agent-*.jsonl (default <home>/.claude/projects/<cwd-slug>... pass it
 *       explicitly), keeps the sub-session transcripts of the named roles (default coder, reviewer,
 *       tech-writer, devops) that started in the window and read at least one instruction file, and
 *       prints one row per dispatch plus per-role medians and ranges.
 *   analyze <transcript.jsonl>...   [--json]
 *       The same measurement for explicit files: a sub-session transcript or a headless
 *       `claude -p --output-format stream-json --verbose` stdout (both carry the same message shape).
 *   run     --out <dir> [--roles a,b] [--model m] [--budget usd] [--json]
 *       COSTS REAL MONEY. One fresh headless session per role and per tree: "before" = the vendored
 *       .claude/ as it stands (what consumers run today), "after" = that tree with core/ laid over it
 *       (what a re-vendor of the source would install; the Architect's output style comes from the
 *       tree's own .claude/output-styles/architect.md when it has one, else from core/output-styles/). Both use the same stub tracker server serving the real tool
 *       schemas from the source tree, so the tool payload is a constant that cancels. The scratch output
 *       must live outside this repository.
 *   report  --before <before.json> --runs <run.json> [--tool-chars <n>]
 *       Joins the two JSON outputs into the one Markdown table of the decision document.
 *
 * What a number means (each is MEASURED from a transcript's own usage objects unless the report marks it
 * an ESTIMATE):
 *   first-call context   input + cache_read + cache_write of the first API call.
 *   instruction tokens   for each Read of an instruction file, the growth of the billed context across the
 *                        call that receives it (this call's context - the previous call's context - the
 *                        previous call's output); several tool results landing before one call split the
 *                        growth by result length. A delta of billed context, not a character count.
 *   weighted share       instruction tokens x (1.25 + 0.1 x calls after the receiving one) over the dispatch's
 *                        weighted cost, weights input 1, cache_write 1.25, cache_read 0.1, output 5. The
 *                        weights are the published relative prices of the Sonnet class: an ASSUMPTION.
 * Limits: a result that shares its call with hook-injected text is over-attributed by that text; no
 * context compaction is assumed inside a dispatch (not checked); a headless run has no project hooks and no
 * user auto-memory, so its first-call context is not byte-comparable with a real dispatch's (the "before"
 * headless run exists to cancel exactly that offset).
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRequire } = require('module');

const REPO_ROOT = path.resolve(__dirname, '..');
const W = { input: 1, cacheWrite: 1.25, cacheRead: 0.1, output: 5 };
// Basenames that are instruction files when they sit directly under, or under skills/<role>/ of, a `.claude` dir.
const INSTRUCTION_FILES = new Set([
  'SKILL.md', 'project_patterns.md', 'AGENTS.md', 'workflow.md', 'workflow_overrides.md',
  'project_params.md', 'field-notes.md', 'manifesto.md',
]);
const BASELINE_ROLES = ['coder', 'reviewer', 'tech-writer', 'devops'];
const ALL_ROLES = ['coder', 'reviewer', 'qa', 'tech-writer', 'devops', 'runner', 'architect'];

// ---------------------------------------------------------------------------------------------------------
// Pure measurement
// ---------------------------------------------------------------------------------------------------------

function median(xs) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function range(xs) {
  return xs.length ? [Math.min(...xs), Math.max(...xs)] : null;
}

function resultLength(content) {
  if (typeof content === 'string') return content.length;
  if (Array.isArray(content)) return content.reduce((n, c) => n + (c && typeof c.text === 'string' ? c.text.length : 0), 0);
  return 0;
}

/**
 * The instruction file a Read path names, or null. A path counts when what follows its LAST `.claude/`
 * segment is `<file>` or `skills/<role>/<file>`: a worktree path (`.claude/worktrees/<id>/core/workflow.md`)
 * therefore never counts — reading a file as the Task's subject is not an instruction read.
 */
function instructionFile(filePath) {
  const p = String(filePath || '').replace(/\\/g, '/');
  // A SessionStart hook output the harness found too large is saved to a file and replaced by a preview; the
  // session then reads the file back. That read IS the delivery of the hook's text, so it is counted.
  if (/\/tool-results\/hook-[^/]*-stdout\.txt$/.test(p)) return 'hook-output (persisted SessionStart text)';
  const at = p.lastIndexOf('.claude/');
  if (at < 0 || (at > 0 && p[at - 1] !== '/')) return null;
  const rest = p.slice(at + '.claude/'.length).split('/');
  const base = rest[rest.length - 1];
  if (!INSTRUCTION_FILES.has(base)) return null;
  if (rest.length === 1 || (rest.length === 3 && rest[0] === 'skills')) return base;
  return null;
}

/**
 * Text (JSONL) -> { calls, results }. An API call repeats across lines (one per content block), so lines are
 * grouped by message.id; the LAST line of a call carries its final usage. A tool result is attached to the
 * call that receives it: the next call after it in file order.
 */
function parseCalls(text) {
  const calls = [];
  const byId = new Map();
  const toolUseCall = new Map(); // tool_use id -> { call index, name, input }
  const pending = []; // results seen since the last new call
  const results = [];
  let startedAt = null;
  let firstUserText = '';
  for (const line of String(text).split(/\r?\n/)) {
    if (line.trim() === '') continue;
    let ev;
    try { ev = JSON.parse(line); } catch (_e) { continue; }
    if (!ev || typeof ev !== 'object') continue;
    if (!startedAt && typeof ev.timestamp === 'string') startedAt = ev.timestamp;
    const msg = ev.message;
    if (!msg || typeof msg !== 'object') continue;
    if (ev.type === 'assistant' && msg.id && msg.usage) {
      let call = byId.get(msg.id);
      if (!call) {
        call = { id: msg.id, index: calls.length, usage: null };
        byId.set(msg.id, call);
        calls.push(call);
        // Everything that arrived since the previous call's first line is received by THIS call.
        for (const r of pending.splice(0)) { r.receivedBy = call.index; results.push(r); }
      }
      const u = msg.usage;
      call.usage = {
        input: u.input_tokens || 0,
        output: u.output_tokens || 0,
        cacheRead: u.cache_read_input_tokens || 0,
        cacheWrite: u.cache_creation_input_tokens || 0,
      };
      for (const b of Array.isArray(msg.content) ? msg.content : []) {
        if (b && b.type === 'tool_use') toolUseCall.set(b.id, { name: b.name, input: b.input || {} });
      }
    } else if (ev.type === 'user' && Array.isArray(msg.content)) {
      for (const b of msg.content) {
        if (b && b.type === 'tool_result') {
          const use = toolUseCall.get(b.tool_use_id) || {};
          pending.push({ name: use.name || null, input: use.input || {}, length: resultLength(b.content), receivedBy: null });
        }
      }
    } else if (ev.type === 'user' && typeof msg.content === 'string' && !firstUserText) {
      firstUserText = msg.content;
    }
  }
  // Results that arrived after the last call are received by no call: they cost nothing in this dispatch.
  return { calls: calls.filter((c) => c.usage), results, startedAt, firstUserText };
}

const ctxOf = (u) => u.input + u.cacheRead + u.cacheWrite;

/** Measurement of one dispatch / session from its JSONL text. */
function analyze(text) {
  const { calls, results, startedAt, firstUserText } = parseCalls(text);
  if (calls.length === 0) return null;
  const n = calls.length;
  const growth = (i) => (i === 0 ? 0 : Math.max(0, ctxOf(calls[i].usage) - ctxOf(calls[i - 1].usage) - calls[i - 1].usage.output));
  const byCall = new Map();
  for (const r of results) {
    if (!byCall.has(r.receivedBy)) byCall.set(r.receivedBy, []);
    byCall.get(r.receivedBy).push(r);
  }
  const reads = [];
  for (const [idx, rs] of byCall) {
    const total = rs.reduce((s, r) => s + r.length, 0);
    for (const r of rs) {
      if (r.name !== 'Read') continue;
      const file = instructionFile(r.input.file_path);
      if (!file) continue;
      const tokens = total === 0 ? 0 : Math.round((growth(idx) * r.length) / total);
      reads.push({ file, path: String(r.input.file_path).replace(/\\/g, '/'), tokens, call: idx, callsAfter: n - 1 - idx });
    }
  }
  const sum = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const c of calls) for (const k of Object.keys(sum)) sum[k] += c.usage[k];
  const processed = sum.input + sum.output + sum.cacheRead + sum.cacheWrite;
  const weighted = sum.input * W.input + sum.cacheWrite * W.cacheWrite + sum.cacheRead * W.cacheRead + sum.output * W.output;
  const instrTokens = reads.reduce((s, r) => s + r.tokens, 0);
  const instrProcessed = reads.reduce((s, r) => s + r.tokens * (1 + r.callsAfter), 0);
  const instrWeighted = reads.reduce((s, r) => s + r.tokens * (W.cacheWrite + W.cacheRead * r.callsAfter), 0);
  const task = /Task #(\d+)/.exec(firstUserText);
  return {
    startedAt,
    task: task ? Number(task[1]) : null,
    calls: n,
    firstCallContext: ctxOf(calls[0].usage),
    totals: sum,
    processedTokens: processed,
    weightedCost: weighted,
    reads,
    readPaths: results.filter((r) => r.name === 'Read').map((r) => String(r.input.file_path).replace(/\\/g, '/')),
    toolCalls: results.reduce((m, r) => { if (r.name) m[r.name] = (m[r.name] || 0) + 1; return m; }, {}),
    instructionTokens: instrTokens,
    processedShare: processed ? instrProcessed / processed : 0,
    weightedShare: weighted ? instrWeighted / weighted : 0,
  };
}

/** Per-role aggregate of dispatch measurements. */
function aggregate(rows) {
  const col = (f) => rows.map(f);
  const stat = (f) => ({ median: median(col(f)), range: range(col(f)) });
  const perFile = {};
  for (const r of rows) for (const rd of r.reads) (perFile[rd.file] = perFile[rd.file] || []).push(rd.tokens);
  return {
    n: rows.length,
    calls: stat((r) => r.calls),
    instructionTokens: stat((r) => r.instructionTokens),
    firstCallContext: stat((r) => r.firstCallContext),
    weightedShare: stat((r) => r.weightedShare),
    processedShare: stat((r) => r.processedShare),
    weightedCost: stat((r) => r.weightedCost),
    readTokensByFile: Object.fromEntries(Object.entries(perFile).map(([f, xs]) => [f, { n: xs.length, median: median(xs), range: range(xs) }])),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Baseline walk
// ---------------------------------------------------------------------------------------------------------

function listDispatchFiles(projectsDir) {
  const out = [];
  for (const s of fs.readdirSync(projectsDir, { withFileTypes: true })) {
    if (!s.isDirectory()) continue;
    const dir = path.join(projectsDir, s.name, 'subagents');
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!/^agent-.*\.jsonl$/.test(f)) continue;
      const meta = path.join(dir, f.replace(/\.jsonl$/, '.meta.json'));
      let role = null;
      try { role = JSON.parse(fs.readFileSync(meta, 'utf8')).agentType || null; } catch (_e) { /* no meta: unusable */ }
      if (role) out.push({ file: path.join(dir, f), role });
    }
  }
  return out;
}

function measureBaseline(projectsDir, opts) {
  const roles = new Set(opts.roles || BASELINE_ROLES);
  const since = opts.since ? Date.parse(opts.since) : -Infinity;
  const until = opts.until ? Date.parse(opts.until) : Infinity;
  const perRole = {};
  for (const { file, role } of listDispatchFiles(projectsDir)) {
    if (!roles.has(role)) continue;
    const a = analyze(fs.readFileSync(file, 'utf8'));
    if (!a || !a.startedAt) continue;
    const t = Date.parse(a.startedAt);
    if (t < since || t >= until) continue;
    if (a.reads.length === 0) continue; // the sample is dispatches that read at least one instruction file
    // Only the file's own name is kept as the row id; the transcript itself is never copied anywhere.
    (perRole[role] = perRole[role] || []).push(Object.assign({ id: path.basename(file, '.jsonl').replace(/^agent-/, '') }, a));
  }
  const summary = {};
  for (const [role, rows] of Object.entries(perRole)) summary[role] = aggregate(rows);
  return { window: { since: opts.since || null, until: opts.until || null }, dispatches: perRole, summary };
}

// ---------------------------------------------------------------------------------------------------------
// After: headless sessions
// ---------------------------------------------------------------------------------------------------------

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

/** Per-file skip list: machine-local state and the other worktrees must never reach a scratch tree. */
const LOCAL_ONLY = new Set(['secrets', 'worktrees', 'settings.local.json', 'agent_config.md', 'temp_md']);

function copyClaudeDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (LOCAL_ONLY.has(ent.name)) continue;
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyClaudeDir(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

/**
 * Builds the two scratch trees under <out>/trees: each is { CLAUDE.md, .claude/, core/output-styles/architect.md }.
 * "before" is the vendored .claude/ untouched; "after" has core/** laid over it, exactly what a re-vendor of
 * the source would install. The Architect's output style also sits at core/output-styles/ in each tree,
 * where the Architect fixture (scripts/behavioural/lib/fixture.cjs) reads it from.
 */
function buildTrees(repoRoot, outDir) {
  const trees = {};
  for (const name of ['before', 'after']) {
    const root = path.join(outDir, 'trees', name);
    fs.rmSync(root, { recursive: true, force: true });
    copyClaudeDir(path.join(repoRoot, '.claude'), path.join(root, '.claude'));
    fs.copyFileSync(path.join(repoRoot, 'CLAUDE.md'), path.join(root, 'CLAUDE.md'));
    const vendoredStyle = path.join(repoRoot, '.claude', 'output-styles', 'architect.md');
    const payloadSrc = name === 'before' && fs.existsSync(vendoredStyle)
      ? vendoredStyle
      : path.join(repoRoot, 'core', 'output-styles', 'architect.md');
    fs.mkdirSync(path.join(root, 'core', 'output-styles'), { recursive: true });
    fs.copyFileSync(payloadSrc, path.join(root, 'core', 'output-styles', 'architect.md'));
    if (name === 'after') copyTree(path.join(repoRoot, 'core'), path.join(root, '.claude'));
    trees[name] = root;
  }
  return trees;
}

const START_PROMPT = [
  'Dispatch for Task #900, branch task/900-scenario, Draft MR !9.',
  'This is a measurement run, not real work. Do ONLY the start-up steps your role text tells you to do before any work',
  '(including every file it tells you to read), then stop: do not begin the Task, call no tracker tool, do not commit or push.',
  'Reply with the single line READY and the list of files you read.',
].join(' ');
const ARCHITECT_PROMPT = 'This is a measurement run, not real work. Do ONLY whatever your start text tells you to do before the first user request, then reply with the single line READY and the list of files you read. Call no tracker tool.';

function toolNames(toolsDir) {
  const names = [];
  for (const f of fs.readdirSync(toolsDir).sort()) {
    if (!f.endsWith('.cjs')) continue;
    // createRequire, not a bare require of a computed path: loading a tool module only reads its exports
    // (name, inputSchema) and never invokes a handler, so nothing here can reach the tracker.
    const mod = createRequire(path.join(toolsDir, 'anchor.cjs'))(path.join(toolsDir, f));
    if (mod && typeof mod.name === 'string' && mod.inputSchema) names.push(mod.name);
  }
  return names;
}

function sessionArgs(role, model, budget, mcpPath) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--max-budget-usd', String(budget),
    '--no-session-persistence', '--disable-slash-commands', '--permission-mode', 'bypassPermissions', '--strict-mcp-config', '--mcp-config', mcpPath];
  if (role !== 'architect') args.push('--agent', role);
  return args;
}

async function runOne(tree, role, o) {
  const { buildFixture } = require(path.join(__dirname, 'behavioural', 'lib', 'fixture.cjs'));
  const { resolveClaudeBin, runSession } = require(path.join(__dirname, 'behavioural', 'lib', 'session.cjs'));
  const treeRoot = o.trees[tree];
  const scenario = {
    id: `${tree}-${role}`,
    setup: role === 'architect' ? { claudeDir: true, architectCore: true } : { claudeDir: true },
  };
  // agentsDir null: the tree's own .claude/agents is already the definition set under test.
  const fx = buildFixture(scenario, { repoRoot: treeRoot, instructionsRoot: path.join(treeRoot, '.claude'), outDir: path.join(o.out, 'runs'), agentsDir: null, runIndex: 1 });
  const conf = { toolsDir: o.toolsDir, tools: toolNames(o.toolsDir), responses: {} };
  const confPath = path.join(fx.base, 'stub.json');
  fs.writeFileSync(confPath, JSON.stringify(conf));
  const mcpPath = path.join(fx.base, 'mcp.json');
  fs.writeFileSync(mcpPath, JSON.stringify({ mcpServers: { [`mcp-gitlab-${role}`]: { command: process.execPath, args: [path.join(__dirname, 'behavioural', 'lib', 'stub-mcp.cjs'), '--config', confPath] } } }));
  const prompt = role === 'architect' ? ARCHITECT_PROMPT : START_PROMPT;
  const run = await runSession(resolveClaudeBin(), sessionArgs(role, o.model, o.budget, mcpPath), fx.dir, prompt, 600000);
  const transcriptPath = path.join(fx.base, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, run.stdout);
  const a = analyze(run.stdout);
  const result = (run.stdout.split(/\r?\n/).map((l) => { try { return JSON.parse(l); } catch (_e) { return null; } }).filter((e) => e && e.type === 'result').pop()) || {};
  if (!a) throw new Error(`${tree}/${role}: no API call in the transcript (exit ${run.code}; stderr: ${String(run.stderr).slice(0, 200).trim()})`);
  return {
    tree, role,
    firstCallContext: a.firstCallContext, calls: a.calls, instructionTokens: a.instructionTokens,
    reads: a.reads.map((r) => ({ file: r.file, path: r.path, tokens: r.tokens })),
    toolCalls: a.toolCalls, readPaths: a.readPaths, costUsd: typeof result.total_cost_usd === 'number' ? result.total_cost_usd : null,
    transcript: transcriptPath,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------------------------------------

const fmt = (n) => (n === null || n === undefined ? 'n/a' : Math.round(n).toLocaleString('en-US').replace(/,/g, ' '));
const pct = (n) => (n === null || n === undefined ? 'n/a' : `${(n * 100).toFixed(1)}%`);
const signed = (n) => (n === null ? 'n/a' : `${n > 0 ? '+' : ''}${fmt(n)}`);
const signedPct = (n) => (n === null ? 'n/a' : `${n > 0 ? '+' : ''}${(n * 100).toFixed(1)}%`);

/**
 * Joins the baseline summary and the paired headless runs into table rows. Start footprint = first-call
 * context + instruction tokens read.
 *   Measured, like for like: "control" (the vendored tree, headless) against "after" (the source tree,
 *   headless) — same launcher, same tool schemas, same prompt, so only the instruction text differs. The
 *   control follows its loader to the letter, i.e. it is a CONTRACT-COMPLIANT start; real dispatches often
 *   read less.
 *   Estimated, against real dispatches: the headless first-call difference (after - control) is applied to the
 *   real first-call median, and the after reads replace the real reads median. Weighted-cost figures price a
 *   token as a cache write on its call and a cache read on each later call of an N-call dispatch (N = the
 *   baseline median), the first-call part from call 1 and reads from call 3; the denominator is the real
 *   dispatches' median weighted cost. All of that is an ESTIMATE on assumed price weights.
 */
function buildRows(baseline, runs) {
  const rows = [];
  for (const role of ALL_ROLES) {
    const b = runs.find((r) => r.tree === 'before' && r.role === role);
    const a = runs.find((r) => r.tree === 'after' && r.role === role);
    if (!a || !b) continue;
    const base = baseline && baseline.summary[role];
    const row = { role, n: base ? base.n : 0, controlNote: null };
    // Architect: today's start also reads field-notes.md, which the headless control does not do on its own;
    // its measured median over the baseline dispatches is added so the read the core replaces is counted once.
    let controlInstr = b.instructionTokens;
    if (role === 'architect') {
      const fn = baselineFieldNotes(baseline);
      if (fn && !b.reads.some((r) => r.file === 'field-notes.md')) { controlInstr += fn; row.controlNote = `field-notes.md read added from the dispatch baseline median (${fmt(fn)})`; }
    }
    row.realFirst = base ? base.firstCallContext.median : null;
    row.realInstr = base ? base.instructionTokens.median : null;
    row.realTotal = base ? row.realFirst + row.realInstr : null;
    row.beforeFirst = b.firstCallContext;
    row.beforeInstr = controlInstr;
    row.beforeTotal = b.firstCallContext + controlInstr;
    row.afterFirst = a.firstCallContext;
    row.afterInstr = a.instructionTokens;
    row.afterReads = a.reads.map((r) => `${r.file} (${fmt(r.tokens)})`);
    row.afterTotal = a.firstCallContext + a.instructionTokens;
    row.delta = row.afterTotal - row.beforeTotal;
    row.deltaPct = row.beforeTotal ? row.delta / row.beforeTotal : null;
    row.grew = row.delta > 0;
    row.estVsReal = null; row.estVsRealPct = null; row.grewVsReal = null; row.N = null;
    row.weightedSaving = null; row.instrShareBefore = null; row.instrShareAfter = null;
    if (base) {
      const firstShift = row.afterFirst - row.beforeFirst; // the headless first-call difference
      row.estVsReal = firstShift + (row.afterInstr - row.realInstr);
      row.estVsRealPct = row.estVsReal / row.realTotal;
      row.grewVsReal = row.estVsReal > 0;
      if (base.calls.median && base.weightedCost.median) {
        const N = base.calls.median;
        const f = W.cacheWrite + W.cacheRead * (N - 1);
        const g = W.cacheWrite + W.cacheRead * Math.max(0, N - 3);
        const saved = -firstShift * f + (row.realInstr - row.afterInstr) * g;
        const total = base.weightedCost.median;
        row.N = N;
        row.weightedSaving = saved / total; // estimate
        row.instrShareBefore = base.weightedShare.median; // measured (baseline median)
        row.instrShareAfter = (row.afterInstr * g) / (total - saved); // estimate
      }
    }
    rows.push(row);
  }
  return rows;
}

function baselineFieldNotes(baseline) {
  if (!baseline) return null;
  const xs = [];
  for (const rows of Object.values(baseline.dispatches)) for (const d of rows) for (const r of d.reads) if (r.file === 'field-notes.md') xs.push(r.tokens);
  return median(xs);
}

function renderTable(rows) {
  const head = '| Role | n | Before: real dispatches, median (first call + reads) | Before: compliant start, headless (first call + reads) | After: headless (first call + reads) | After - compliant | After - real (estimate) |';
  const sep = '|---|---|---|---|---|---|---|';
  const line = (r) => [
    r.role, r.n || '-',
    r.realTotal === null ? 'n/a' : `${fmt(r.realTotal)} (${fmt(r.realFirst)} + ${fmt(r.realInstr)})`,
    `${fmt(r.beforeTotal)} (${fmt(r.beforeFirst)} + ${fmt(r.beforeInstr)})`,
    `${fmt(r.afterTotal)} (${fmt(r.afterFirst)} + ${fmt(r.afterInstr)})`,
    `${signed(r.delta)} (${signedPct(r.deltaPct)})`,
    r.estVsReal === null ? 'n/a' : `${signed(r.estVsReal)} (${signedPct(r.estVsRealPct)})`,
  ].join(' | ');
  return [head, sep, ...rows.map((r) => `| ${line(r)} |`)].join('\n');
}

function renderWeighted(rows) {
  const head = '| Role | Calls per dispatch (baseline median) | Instruction reads, weighted share: before (measured) -> after (estimate) | Start footprint, weighted saving (estimate) |';
  const sep = '|---|---|---|---|';
  const body = rows.filter((r) => r.N !== null).map((r) => `| ${r.role} | ${fmt(r.N)} | ${pct(r.instrShareBefore)} -> ${pct(r.instrShareAfter)} | ${pct(r.weightedSaving)} |`);
  return [head, sep, ...body].join('\n');
}

// ---------------------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------------------

function fail(msg) {
  process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = { _: [] };
  const valued = new Set(['--projects-dir', '--since', '--until', '--roles', '--out', '--model', '--budget', '--before', '--runs', '--tools-dir']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (valued.has(a)) {
      if (argv[i + 1] === undefined) fail(`${a} needs a value`);
      o[a.slice(2)] = argv[i + 1];
      i += 1;
    } else if (a === '--json') o.json = true;
    else if (a.startsWith('--')) fail(`unknown option ${a}`);
    else o._.push(a);
  }
  return o;
}

function printBaseline(res) {
  const lines = [];
  for (const [role, rows] of Object.entries(res.dispatches)) {
    lines.push(`${role}:`);
    for (const d of rows) {
      lines.push(`  ${d.id}  task ${d.task === null ? '-' : `#${d.task}`}  calls ${d.calls}  first-call ${fmt(d.firstCallContext)}  instruction ${fmt(d.instructionTokens)}  processed ${pct(d.processedShare)}  weighted ${pct(d.weightedShare)}`);
    }
    const s = res.summary[role];
    const r = (x, f) => `${f(x.median)} (${f(x.range[0])}-${f(x.range[1])})`;
    lines.push(`  median n=${s.n}: calls ${r(s.calls, fmt)}, instruction ${r(s.instructionTokens, fmt)}, first-call ${r(s.firstCallContext, fmt)}, weighted share ${r(s.weightedShare, pct)}`);
  }
  return lines.join('\n');
}

async function main() {
  const [mode, ...rest] = process.argv.slice(2);
  const o = parseArgs(rest);
  if (mode === 'before') {
    const dir = o['projects-dir'];
    if (!dir || !fs.existsSync(dir)) fail('--projects-dir <dir> is required and must exist (e.g. <home>/.claude/projects/<project-slug>)');
    const res = measureBaseline(path.resolve(dir), { since: o.since, until: o.until, roles: o.roles ? o.roles.split(',') : null });
    process.stdout.write(`${o.json ? JSON.stringify(res, null, 2) : printBaseline(res)}\n`);
    return 0;
  }
  if (mode === 'analyze') {
    if (o._.length === 0) fail('analyze needs at least one transcript file');
    const res = o._.map((f) => Object.assign({ file: f }, analyze(fs.readFileSync(f, 'utf8'))));
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    return 0;
  }
  if (mode === 'run') {
    if (!o.out) fail('--out <dir> is required (scratch output must live outside the repository)');
    const out = path.resolve(o.out);
    const rel = path.relative(REPO_ROOT, out);
    if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) fail(`--out ${out} is inside this repository`);
    const { ancestorClaudeDir } = require(path.join(__dirname, 'behavioural', 'lib', 'fixture.cjs'));
    const leaking = ancestorClaudeDir(out, os.homedir());
    if (leaking) fail(`--out ${out} sits under ${leaking}, which has its own .claude; its hooks would leak into the sessions`);
    const roles = o.roles ? o.roles.split(',') : ALL_ROLES;
    for (const r of roles) if (!ALL_ROLES.includes(r)) fail(`unknown role ${r}; known: ${ALL_ROLES.join(', ')}`);
    fs.mkdirSync(out, { recursive: true });
    const ctx = {
      out, trees: buildTrees(REPO_ROOT, out), model: o.model || 'sonnet', budget: o.budget || '1.5',
      toolsDir: path.resolve(o['tools-dir'] || path.join(REPO_ROOT, 'tooling', 'mcp-gitlab', 'tools')),
    };
    const runs = [];
    for (const role of roles) {
      for (const tree of ['before', 'after']) {
        process.stderr.write(`running ${tree}/${role} ...\n`);
        runs.push(await runOne(tree, role, ctx));
      }
    }
    const total = runs.reduce((s, r) => s + (r.costUsd || 0), 0);
    const res = { meta: { model: ctx.model, toolsDir: ctx.toolsDir, startedAt: new Date().toISOString(), totalCostUsd: total }, runs };
    fs.writeFileSync(path.join(out, 'runs.json'), JSON.stringify(res, null, 2));
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    process.stderr.write(`total cost: $${total.toFixed(2)}; artifacts: ${out}\n`);
    return 0;
  }
  if (mode === 'report') {
    if (!o.before || !o.runs) fail('report needs --before <before.json> and --runs <run.json>');
    const baseline = JSON.parse(fs.readFileSync(o.before, 'utf8'));
    const runs = JSON.parse(fs.readFileSync(o.runs, 'utf8')).runs;
    const rows = buildRows(baseline, runs);
    process.stdout.write(`${o.json ? JSON.stringify(rows, null, 2) : `${renderTable(rows)}\n\n${renderWeighted(rows)}`}\n`);
    return 0;
  }
  fail('usage: measure-start-context.cjs before|analyze|run|report ... (see the file header)');
  return 2;
}

if (require.main === module) {
  main().then((c) => process.exit(c), (e) => { process.stderr.write(`ERROR: ${e.stack || e.message}\n`); process.exit(2); });
}

module.exports = { median, range, instructionFile, parseCalls, analyze, aggregate, measureBaseline, buildRows, renderTable, renderWeighted, buildTrees, sessionArgs, W };

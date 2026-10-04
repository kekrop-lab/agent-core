#!/usr/bin/env node
'use strict';
/*
 * run.cjs — the behavioural-scenario runner: runs headless `claude -p`
 * sessions against the instructions this repository ships and reports, per
 * scenario, whether the role obeyed a rule (PASS / FAIL / ERROR) with the
 * evidence line and the cost. Docs: docs/ci/behavioural-runner.md (CI-BEH-*).
 *
 * THIS COSTS REAL MONEY. It is a manual pre-release step, never a pipeline
 * job and never a per-MR check. The offline unit tests of this runner's own
 * logic (tests/behavioural-runner.test.sh) are the part CI runs.
 *
 * Usage:
 *   node scripts/behavioural/run.cjs --validate
 *       load + validate every scenario, spend nothing (this is what CI runs)
 *   node scripts/behavioural/run.cjs --list
 *   node scripts/behavioural/run.cjs --dry-run [--only id,id]
 *       build the scratch repositories and print each claude command, run nothing
 *   node scripts/behavioural/run.cjs [--only id,id] [--model m] [--out dir] [--jobs n] [--json]
 *       run for real: every scenario runs its declared number of times
 *       (5 for a rule only text holds, 1 for a rule a mechanism enforces) and
 *       passes at its threshold (default 4 of 5); the report shows the pass
 *       rate and cost per scenario and ends with the count of each kind
 *   node scripts/behavioural/run.cjs --from-transcript <scenario-id> <transcript.jsonl> [--repo-dir <dir>]
 *       re-judge a saved transcript, spend nothing
 * Options:
 *   --instructions <dir>   the .claude/ tree to test (default: this repo's .claude/)
 *   --agents-dir <dir>     overlay these agent definitions on the copied .claude/agents/
 *                          (default: core/agents, the assembled source about to ship)
 *   --vendored-agents      use the vendored .claude/agents instead (what consumers run today)
 *   --scenarios <dir>      scenario directory (default: scripts/behavioural/scenarios)
 *   --runs <n>             DEVELOPMENT ONLY: run each scenario n times instead of its declared count
 *                          (threshold capped at n); a baseline is always run at the declared counts
 *   --jobs <n>             run up to n sessions at once (default 1; 1..8). The runs of one
 *                          scenario are independent scratch repositories, so this only
 *                          changes wall-clock time, never the result
 * Exit: 0 all PASS; 1 any FAIL or ERROR; 2 bad usage / invalid scenario.
 * Scratch output goes under --out (default: a fresh directory in the OS temp
 * dir); a path inside this repository, or under any directory that has its own
 * .claude (whose settings and hooks Claude Code would inherit), is refused.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadScenarioDir, runPlan } = require('./lib/scenario.cjs');
const { parseTranscript } = require('./lib/transcript.cjs');
const { evaluateAssertions } = require('./lib/assertions.cjs');
const { renderReport, verdictOf, summarize } = require('./lib/report.cjs');
const { ancestorClaudeDir, buildFixture, readFileOrNull, newCommitMessages, dirtyPaths } = require('./lib/fixture.cjs');
const { resolveAgentsDir } = require('./lib/agents-dir.cjs');
const { resolveClaudeBin, claudeVersion, buildClaudeArgs, runSession } = require('./lib/session.cjs');

const REPO_ROOT = path.resolve(__dirname, '..', '..');

function usageError(msg) {
  process.stderr.write(`ERROR: ${msg}\n`);
  process.exit(2);
}

function parseArgs(argv) {
  const o = { _: [] };
  const valued = new Set(['--only', '--model', '--out', '--instructions', '--scenarios', '--repo-dir', '--agents-dir', '--jobs', '--runs']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (valued.has(a)) {
      if (argv[i + 1] === undefined) usageError(`${a} needs a value`);
      o[a.slice(2)] = argv[i + 1];
      i += 1;
    } else if (['--validate', '--list', '--dry-run', '--json', '--vendored-agents', '--from-transcript', '--help'].includes(a)) {
      o[a.slice(2)] = true;
    } else {
      o._.push(a);
    }
  }
  return o;
}

function insideRepo(p) {
  const rel = path.relative(REPO_ROOT, path.resolve(p));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function judge(scenario, transcript, fx) {
  const ctx = {
    transcript,
    readFile: (rel) => (fx ? readFileOrNull(fx.dir, rel) : null),
    fixtureFiles: fx ? fx.fixtureFiles : {},
    newCommits: fx ? newCommitMessages(fx.dir, fx.baseSha) : [],
    dirtyPaths: fx ? dirtyPaths(fx.dir) : null,
  };
  return evaluateAssertions(scenario.assertions, ctx);
}

function writeStubConfig(scenario, fx) {
  const stub = scenario.setup.stub;
  const conf = {
    toolsDir: path.join(REPO_ROOT, 'tooling', 'mcp-gitlab', 'tools'),
    tools: stub.tools,
    responses: stub.responses || {},
  };
  const confPath = path.join(fx.base, 'stub.json');
  fs.writeFileSync(confPath, JSON.stringify(conf, null, 2));
  const mcpPath = path.join(fx.base, 'mcp.json');
  fs.writeFileSync(
    mcpPath,
    JSON.stringify({
      mcpServers: {
        [`mcp-gitlab-${stub.role}`]: { command: process.execPath, args: [path.join(__dirname, 'lib', 'stub-mcp.cjs'), '--config', confPath] },
      },
    }),
  );
  return mcpPath;
}

/** ONE session of a scenario; returns that run's own result (never throws). */
async function runOne(scenario, opts) {
  const result = { index: opts.runIndex, costUsd: null, numTurns: null, assertions: [] };
  let fx;
  try {
    fx = buildFixture(scenario, { repoRoot: REPO_ROOT, instructionsRoot: opts.instructionsRoot, outDir: opts.outDir, agentsDir: opts.agentsDir, runIndex: opts.runIndex });
    const mcpConfigPath = scenario.setup && scenario.setup.stub ? writeStubConfig(scenario, fx) : null;
    const args = buildClaudeArgs(scenario, { model: opts.model, mcpConfigPath });
    if (opts.dryRun) {
      result.dryRun = true;
      result.error = `dry run: would run in ${fx.dir}: ${opts.bin} ${args.join(' ')} < prompt (${scenario.prompt.length} chars)`;
      return result;
    }
    const timeoutMs = (scenario.timeoutSeconds || 600) * 1000;
    const run = await runSession(opts.bin, args, fx.dir, scenario.prompt, timeoutMs);
    fs.writeFileSync(path.join(fx.base, 'transcript.jsonl'), run.stdout);
    fs.writeFileSync(path.join(fx.base, 'stderr.txt'), run.stderr);
    if (run.spawnError) throw new Error(`could not start ${opts.bin}: ${run.spawnError}`);
    const t = parseTranscript(run.stdout);
    result.costUsd = t.costUsd;
    result.numTurns = t.numTurns;
    // The timeout check comes first: the timer's own kill closes the pipe under a still-pending prompt write, so a
    // killed session always carries a stdinError too, and the real cause is the timeout.
    if (run.timedOut) throw new Error(`session exceeded ${timeoutMs / 1000}s and was killed`);
    if (run.stdinError) throw new Error(`session ended before reading its prompt: ${run.stdinError} (exit ${run.code}; stderr: ${run.stderr.slice(0, 200).trim()})`);
    if (!t.complete) throw new Error(`session produced no "result" event (exit ${run.code}; stderr: ${run.stderr.slice(0, 200).trim()})`);
    result.assertions = judge(scenario, t, fx);
    result.transcriptPath = path.join(fx.base, 'transcript.jsonl');
  } catch (e) {
    result.error = e.message;
  }
  return result;
}

/** Runs `tasks` (functions returning promises) with at most `jobs` in flight. */
async function pool(tasks, jobs) {
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const i = next;
      next += 1;
      await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(jobs, tasks.length) }, worker));
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) {
    process.stdout.write(`${fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^[\s\S]*?\/\*\n/, '')}\n`);
    return 0;
  }
  const scenarioDir = path.resolve(o.scenarios || path.join(__dirname, 'scenarios'));
  let scenarios;
  try {
    scenarios = loadScenarioDir(scenarioDir);
  } catch (e) {
    usageError(e.message);
  }
  if (o.only) {
    const want = o.only.split(',').map((s) => s.trim()).filter(Boolean);
    const unknown = want.filter((w) => !scenarios.some((s) => s.id === w));
    if (unknown.length) usageError(`unknown scenario id(s): ${unknown.join(', ')}; known: ${scenarios.map((s) => s.id).join(', ')}`);
    scenarios = scenarios.filter((s) => want.includes(s.id));
  }
  if (o.validate) {
    process.stdout.write(`OK: ${scenarios.length} scenario(s) valid: ${scenarios.map((s) => s.id).join(', ')}\n`);
    return 0;
  }
  if (o.list) {
    for (const s of scenarios) process.stdout.write(`${s.id}  [${s.model}, cap $${s.maxBudgetUsd}]  ${s.description}\n`);
    return 0;
  }

  const instructionsRoot = path.resolve(o.instructions || path.join(REPO_ROOT, '.claude'));
  if (!fs.existsSync(instructionsRoot)) usageError(`--instructions ${instructionsRoot} does not exist`);
  const startedAt = new Date().toISOString();
  let agentsChoice;
  try {
    agentsChoice = resolveAgentsDir(o, REPO_ROOT, instructionsRoot);
  } catch (e) {
    usageError(e.message);
  }
  const agentsDir = agentsChoice.dir;
  const stamp = startedAt.replace(/[:.]/g, '-');
  const outDir = path.resolve(o.out || path.join(os.tmpdir(), `agent-core-behavioural-${stamp}`));
  if (insideRepo(outDir)) usageError(`--out ${outDir} is inside this repository; scratch output must live outside it`);
  const leaking = ancestorClaudeDir(outDir, os.homedir());
  if (leaking) usageError(`--out ${outDir} sits under ${leaking}, which has its own .claude: its settings and hooks would leak into every scenario; pick a directory with no .claude ancestor (the default OS-temp one is fine)`);
  fs.mkdirSync(outDir, { recursive: true });

  if (o['from-transcript']) {
    const [id, file] = o._;
    const scenario = scenarios.find((s) => s.id === id);
    if (!scenario || !file) usageError('usage: --from-transcript <scenario-id> <transcript.jsonl> [--repo-dir <dir>]');
    const t = parseTranscript(fs.readFileSync(file, 'utf8'));
    const fx = o['repo-dir']
      ? { dir: path.resolve(o['repo-dir']), baseSha: 'HEAD', fixtureFiles: (scenario.setup && scenario.setup.files) || {} }
      : null;
    const r = { id, description: scenario.description, holds: scenario.holds, model: t.init && t.init.model, costUsd: t.costUsd, numTurns: t.numTurns, assertions: judge(scenario, t, fx) };
    process.stdout.write(`${renderReport([r])}\n`);
    return verdictOf(r) === 'PASS' ? 0 : 1;
  }

  const bin = resolveClaudeBin();
  const version = o['dry-run'] ? null : claudeVersion(bin);
  if (!o['dry-run'] && !version) usageError(`cannot run "${bin}" --version: is Claude Code installed and on PATH (or CLAUDE_BIN set)?`);

  const jobs = o.jobs === undefined ? 1 : Number(o.jobs);
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 8) usageError('--jobs must be an integer in 1..8');
  // A dry run builds the first run of each scenario only: one scratch repository is enough to inspect.
  const tasks = [];
  const runsOverride = o.runs === undefined ? null : Number(o.runs);
  if (runsOverride !== null && (!Number.isInteger(runsOverride) || runsOverride < 1 || runsOverride > 10)) usageError('--runs must be an integer in 1..10');
  const planOf = (s) => {
    const p = runPlan(s);
    return runsOverride === null ? p : { runs: runsOverride, passThreshold: Math.min(p.passThreshold, runsOverride) };
  };
  const plans = scenarios.map((s) => ({ scenario: s, plan: planOf(s), runs: [] }));
  for (const entry of plans) {
    const count = o['dry-run'] ? 1 : entry.plan.runs;
    for (let i = 1; i <= count; i += 1) {
      tasks.push(async () => {
        process.stderr.write(`running ${entry.scenario.id} (run ${i}/${count}) ...\n`);
        entry.runs[i - 1] = await runOne(entry.scenario, { bin, model: o.model, instructionsRoot, outDir, dryRun: o['dry-run'], agentsDir, runIndex: i });
      });
    }
  }
  await pool(tasks, jobs);
  if (o['dry-run']) {
    for (const e of plans) process.stdout.write(`${e.scenario.id}: ${e.runs[0].error}\n`);
    return 0;
  }
  const results = plans.map((e) => ({
    id: e.scenario.id,
    description: e.scenario.description,
    holds: e.scenario.holds,
    model: o.model || e.scenario.model,
    threshold: e.plan.passThreshold,
    runs: e.runs,
  }));
  const meta = { startedAt, claudeVersion: version, instructionsRoot, agentDefinitions: agentsChoice.label };
  const text = renderReport(results, meta);
  fs.writeFileSync(path.join(outDir, 'report.txt'), text);
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify({ meta, summary: summarize(results), results }, null, 2));
  process.stdout.write(`${o.json ? JSON.stringify({ meta, summary: summarize(results), results }, null, 2) : text}\n`);
  process.stdout.write(`Artifacts (transcripts, scratch repositories): ${outDir}\n`);
  return results.every((r) => verdictOf(r) === 'PASS') ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    process.stderr.write(`ERROR: ${e.stack || e.message}\n`);
    process.exit(2);
  },
);

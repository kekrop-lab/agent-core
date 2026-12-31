#!/bin/sh
# Docs facts checked here (docs/tooling, docs/report):
#   SCR-17 — one Markdown table, a column per project directory, no transcript text or path; usage and exit 2
#   SCR-18 — the rows and how each is computed
#   REP-TOKEN-23 — which prompt opens a round, merge-only rounds, later rounds done fresh
# ---------------------------------------------------------------------------
# Oracle for Task #1485: scripts/measure-dispatch-cost.cjs over made-up transcripts with a first round, resumed
# rounds, merge rounds and a later round done fresh, with the expected sums. Self-contained, needs node.
#
# Usage: sh tests/measure-dispatch-cost.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const script = path.join(process.env.REPO_ROOT, 'scripts', 'measure-dispatch-cost.cjs');
const workDir = process.env.WORK_DIR;
const failures = [];
function eq(label, actual, expected) {
  if (actual !== expected) failures.push('FAIL [' + label + ']: expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

const first = path.join(workDir, 'secret-project');
const empty = path.join(workDir, 'empty-project');
const dir = path.join(first, 'session', 'subagents');
fs.mkdirSync(dir, { recursive: true });
fs.mkdirSync(empty);

const prompt = (content, extra) => Object.assign({ type: 'user', message: { content } }, extra);
const later = (text) => prompt('The coordinator sent a message while you were working:\n' + text, { isMeta: true });
let n = 0;
const request = (input, read, write, output, id) => ({
  type: 'assistant',
  message: { id: id || 'm' + (n += 1), usage: { input_tokens: input, cache_read_input_tokens: read, cache_creation_input_tokens: write, output_tokens: output } },
});
function transcript(name, agentType, records) {
  fs.writeFileSync(path.join(dir, 'agent-' + name + '.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'agent-' + name + '.meta.json'), JSON.stringify({ agentType }));
}

transcript('a', 'coder', [
  prompt('SECRET-TEXT do the task'),
  // first round, 230k: one request written twice (largest output counts) and a second one
  request(100000, 0, 0, 10000, 'dup'),
  request(100000, 0, 0, 20000, 'dup'),
  request(0, 100000, 10000, 0),
  prompt([{ type: 'tool_result', content: 'x' }]),
  prompt('This session is being continued', { isCompactSummary: true }),
  prompt('<task-notification>done</task-notification>'),
  prompt('<system-reminder>note</system-reminder>'),
  // resumed, history 150k: 20k
  later('fix the thread'),
  request(0, 150000, 0, 1000),
  // resumed merge-only, history 450k: 45k
  later('Merge origin/master into the branch, nothing else'),
  request(0, 450000, 0, 0),
  // resumed, history 50k, two calls: 10k, 5k per call
  later('fix more'),
  request(0, 50000, 0, 0),
  request(0, 50000, 0, 0),
  // resumed, history exactly 100k (the band includes its lower bound): 50k
  later('fix again'),
  request(0, 100000, 0, 8000),
  // a round with no request is not counted
  later('never answered'),
]);
transcript('b', 'coder', [prompt('Task #1.\nRework round 2: fix the thread'), request(0, 0, 50000, 0)]);
transcript('c', 'devops', [prompt('Merge master into the branch. Nothing else.'), request(40000, 0, 0, 0)]);
transcript('d', 'reviewer', [prompt('review it'), request(60000, 0, 0, 0)]);
transcript('e', 'qa', [prompt('not counted'), request(999000, 0, 0, 0)]);

const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

// REP-TOKEN-23: one project directory per prompt, so each column says how that one first prompt was judged.
const pad = 'x'.repeat(260);
const merge = [
  'Task #1: merge-only round.', 'A merge only, please.', 'Set mergeOnly.', 'This is a MERGE ROUND.',
  'This round only merges the default branch.', 'A `merge`-only round.',
  'Merge master into the branch. Nothing else.', 'Branch x. Fetch origin and merge `origin/master`. No other change.',
  'Your branch: git merge the current default branch into it. Change nothing else.', '1. Merge it, nothing else.',
  'Rework round 2: merge-only.',
];
const work = [
  'Do the task, never merge master. Nothing else.', 'First git merge origin/master into it. Nothing else.',
  'Merge master, then fix the thread. Nothing else.', 'Merge master first. Nothing else.',
  'This is not a merge-only round.', 'Not merge only.', 'Merge master into the branch.',
  pad + ' merge-only', pad + '. Merge master. Nothing else.',
];
const reworked = 'Rework round 3: fix.\nMerge master. Nothing else.';
const cases = [...merge, ...work, reworked].map((text, i) => {
  const project = path.join(workDir, 'case' + i);
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'agent-x.jsonl'), [prompt(text), request(1000, 0, 0, 0)].map((r) => JSON.stringify(r)).join('\n'));
  fs.writeFileSync(path.join(project, 'agent-x.meta.json'), JSON.stringify({ agentType: 'coder' }));
  return project;
});
const table = run(cases).stdout.split('\n');
const cells = (label) => table.find((line) => line.startsWith('| ' + label)).split('|').slice(2, -1).map((c) => c.trim());
const mergeFresh = cells('merge-only round done fresh');
const laterFresh = cells('Coder, median cost of a later round done fresh');
const firstRound = cells('Coder, median cost of a first round');
[...merge, ...work, reworked].forEach((text, i) => {
  const isMerge = i < merge.length;
  const isRework = text === reworked;
  const label = 'judged: ' + text.slice(-60);
  eq(label, mergeFresh[i], isMerge ? '1k (1)' : '-');
  eq(label + ' (later)', laterFresh[i], isRework ? '1k' : '-');
  eq(label + ' (first)', firstRound[i], isMerge || isRework ? '-' : '1k');
});

const res = run([first, empty]);
eq('exit', res.status, 0);
const rows = [
  '| | project 1 | project 2 |',
  '|---|---|---|',
  '| all rounds: count; cost | 8; 555k | - |',
  '| share of later rounds in that cost | 48 % | - |',
  '| share of that cost in later rounds starting above 400k of history | 8 % | - |',
  '| Coder, median cost of a first round | 230k | - |',
  '| Coder, median cost of a later round done fresh (not merge-only) | 100k | - |',
  '| Coder, median cost of a resumed round, history 100k to 200k | 50k | - |',
  '| Coder, median cost of a resumed round, history 200k to 400k | - | - |',
  '| Coder, median cost of a resumed round, history above 400k | 45k | - |',
  '| Coder, median cost of one call, resumed round below 100k | 5k | - |',
  '| Coder, median cost of one call, resumed round above 400k | 45k | - |',
  '| merge-only round done fresh: median cost (count) | 40k (1) | - |',
  '| merge-only round resumed: median cost (count) | 45k (1) | - |',
];
eq('table', res.stdout, rows.join('\n') + '\n');
eq('no text, path or name', /SECRET|secret-project|empty-project/.test(res.stdout), false);

for (const [label, args] of [['no argument', []], ['not a directory', [path.join(workDir, 'gone')]], ['a file', [script]]]) {
  const bad = run(args);
  eq(label + ': exit', bad.status, 2);
  eq(label + ': usage', /^usage: /.test(bad.stderr), true);
  eq(label + ': no table', bad.stdout, '');
}

if (failures.length) {
  process.stderr.write(failures.join('\n') + '\n');
  process.exitCode = 1;
} else {
  caseGuard.reached();
  process.stdout.write('OK: measure-dispatch-cost table, rounds and usage cases passed\n');
}
NODE_EOF

REPO_ROOT="$REPO_ROOT" WORK_DIR="$WORK_DIR" node "$RUNNER"

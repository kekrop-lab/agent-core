// tests/lib/heredoc-cost-cases.cjs -- exemptHeredocBodies (tooling/hooks/shell-tokenize.cjs) reads a hostile command with tens of
// thousands of heredocs, or of unterminated openers, in linear time (MCP-FENCE-34 / TOOL-CRED-24). Judged by the cost ratio of
// tests/lib/cost-ratio-rows.cjs, never by a time in milliseconds, which a loaded runner moves. The number of exempt ranges is
// asserted exactly. Run by tests/hook-tokenizers.test.sh. Usage: node tests/lib/heredoc-cost-cases.cjs <shell-tokenize.cjs>
// Exit: 0 and no output when every row passes, 1 with one line per failed check.

'use strict';

const { reached } = require('./case-guard.cjs');
const { ratioRows } = require('./cost-ratio-rows.cjs');

const { exemptHeredocBodies } = require(process.argv[2]);

const lines = (units, shape) => {
  const out = [];
  for (let i = 0; i < units; i++) out.push(...shape(i));
  return out.join('\n');
};
// `reps` reads the input that many times a run: enough for the 8 small runs of the row to add up to about 150 ms of CPU time or more.
const row = (label, n, reps, shape, exempt) => ({
  label,
  n,
  reps,
  build: (units) => lines(units, shape),
  work: (text) => exemptHeredocBodies(text).length,
  expected: (units) => String(exempt(units)),
});

const rows = [
  row('terminated heredocs', 16000, 7, (i) => ["cat > f <<'EOF'", `body ${i}`, 'EOF'], (units) => units),
  row('unterminated openers, one delimiter', 16000, 11, (i) => ["cat > f <<'EOF'", `body ${i}`], () => 0),
  // Same delimiter, a terminator without the S3 close line: every opener meets the same dead terminator.
  row('a terminator without its close line', 16000, 10, () => ['git commit -m "$(cat <<\'EOF\'', 'body', 'EOF', 'x'], () => 0),
  // Distinct delimiters: no two openers share a terminator search.
  row('unterminated openers, distinct delimiters', 16000, 12, (i) => [`cat > f <<'D${i}'`, 'body'], () => 0),
];

let failed = 0;
ratioRows(rows, 'exempt-heredoc-linear-time', (name, ok, detail) => {
  if (ok) return;
  failed++;
  process.stdout.write(`${name}: ${detail}\n`);
}).then(() => { reached(); process.exit(failed ? 1 : 0); }, (e) => { process.stdout.write(`${e.stack}\n`); process.exit(1); });

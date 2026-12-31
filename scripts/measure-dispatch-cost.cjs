#!/usr/bin/env node
/*
 * measure-dispatch-cost.cjs <project-dir>... — the cost of first and later rounds of sub-sessions, taken from local
 * Claude Code transcripts (facts SCR-17, SCR-18, REP-TOKEN-23). Project-owned, never vendored; writes nothing, uses
 * no network, and prints no text of a transcript, no path and no project name.
 *
 * Exit: 0 with one Markdown table; 2 with the usage for no argument or an argument that is not a directory.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROLES = ['coder', 'tech-writer', 'reviewer', 'devops'];
// Merge-only (REP-TOKEN-23): said outright, or a sentence that only asks for the merge in a prompt that rules out
// anything else. A bare "merge master" is not enough: first prompts say "never merge master" or "first merge, then".
const MERGE_SAID = /(?<!\bnot (?:a )?)\b(?:merge-only|merge only|mergeOnly|merge round|only merges the default branch)\b/i;
const MERGE_SENTENCE =
  /(?:^|[.:] )(?:\d\. )?(?:(?:git )?fetch[^.:]*?(?:,| and) )?(?:git )?merge (?:it|(?:the )?(?:current )?(?:origin\/)?(?:master|main|default branch))\b.*?(?=\.(?: |$)|$)/gi;
const NOTHING_ELSE = /\bnothing else\b|\bno other change\b/i;
const REWORK_LINE = /^Rework round \d/im;
const LATER_PROMPT = 'The coordinator sent a message';

function transcripts(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) transcripts(p, out);
    else if (/^agent-.*\.jsonl$/.test(e.name)) out.push(p);
  }
  return out;
}

// Line by line: a transcript can be larger than the longest string Node can hold.
function eachLine(file, onLine) {
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let parts = [];
    let read;
    while ((read = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      const chunk = buffer.subarray(0, read);
      let from = 0;
      let newline;
      while ((newline = chunk.indexOf(10, from)) !== -1) {
        parts.push(chunk.subarray(from, newline));
        onLine(Buffer.concat(parts).toString('utf8'));
        parts = [];
        from = newline + 1;
      }
      if (from < read) parts.push(Buffer.from(chunk.subarray(from)));
    }
    if (parts.length) onLine(Buffer.concat(parts).toString('utf8'));
  } finally {
    fs.closeSync(fd);
  }
}

/** The text of a user record that is a prompt, or null (tool results, summaries, notifications, reminders). */
function promptText(e, first) {
  const content = e.message && e.message.content;
  let text = null;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content) && !content.some((b) => b.type === 'tool_result')) text = content.map((b) => b.text || '').join('');
  if (!text || e.isCompactSummary || /^<(task-notification|system-reminder)/.test(text)) return null;
  if (first) return e.isMeta ? null : text;
  return text.startsWith(LATER_PROMPT) ? text : null;
}

/** Whether the prompt `text` asks for a merge of the default branch and nothing more. */
function isMergeOnly(text) {
  const prompt = text.replace(/^The coordinator sent a message[^\n]*\n/, '').replace(/`/g, '');
  const head = prompt.slice(0, 260).replace(/\s+/g, ' ');
  if (MERGE_SAID.test(head)) return true;
  if (REWORK_LINE.test(prompt) || !NOTHING_ELSE.test(prompt.replace(/\s+/g, ' '))) return false;
  return (head.match(MERGE_SENTENCE) || []).some((sentence) => !/\b(?:then|first)\b/i.test(sentence));
}

/** The rounds of one transcript that hold at least one model request. */
function roundsOf(file) {
  const rounds = [];
  const requests = new Map(); // message id -> { round, output }
  let line = 0;
  eachLine(file, (raw) => {
    line += 1;
    let e;
    try {
      e = JSON.parse(raw);
    } catch {
      return;
    }
    if (e.type === 'user') {
      const text = promptText(e, rounds.length === 0);
      if (text === null) return;
      const mergeOnly = isMergeOnly(text);
      const first = rounds.length === 0;
      const doneFresh = first && (mergeOnly || REWORK_LINE.test(text));
      rounds.push({ later: !first || doneFresh, fresh: doneFresh, mergeOnly, calls: 0, history: 0, tokens: 0, output: 0 });
      return;
    }
    const u = e.type === 'assistant' && e.message && e.message.usage;
    if (!u || !rounds.length) return;
    const input = u.input_tokens || 0;
    const cacheRead = u.cache_read_input_tokens || 0;
    const cacheWrite = u.cache_creation_input_tokens || 0;
    const context = input + cacheRead + cacheWrite;
    if (context === 0) return; // a harness-made record, not a request
    const id = e.message.id || `line-${line}`;
    const output = u.output_tokens || 0;
    const seen = requests.get(id);
    if (seen) {
      seen.round.output += Math.max(0, output - seen.output);
      seen.output = Math.max(seen.output, output);
      return;
    }
    const round = rounds[rounds.length - 1];
    requests.set(id, { round, output });
    if (!round.calls) round.history = context;
    round.calls += 1;
    round.tokens += input + 0.1 * cacheRead + 2 * cacheWrite;
    round.output += output;
  });
  return rounds.filter((r) => r.calls).map((r) => Object.assign(r, { cost: r.tokens + 5 * r.output }));
}

function roundsUnder(dir) {
  const rows = [];
  for (const file of transcripts(dir, [])) {
    let role;
    try {
      role = JSON.parse(fs.readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')).agentType;
    } catch {
      continue;
    }
    if (ROLES.includes(role)) for (const r of roundsOf(file)) rows.push(Object.assign(r, { role }));
  }
  return rows;
}

const sum = (rounds) => rounds.reduce((total, r) => total + r.cost, 0);
const median = (values) => values.slice().sort((a, b) => a - b)[Math.floor(values.length / 2)];
const thousands = (n) => `${Math.round(n / 1000)}k`;
const medianCost = (rounds) => (rounds.length ? thousands(median(rounds.map((r) => r.cost))) : '-');
const perCall = (rounds) => (rounds.length ? thousands(median(rounds.map((r) => r.cost / r.calls))) : '-');
const share = (part, whole) => (whole > 0 && part.length ? `${Math.round((100 * sum(part)) / whole)} %` : '-');

function column(rows) {
  const total = sum(rows);
  const later = rows.filter((r) => r.later);
  const coder = rows.filter((r) => r.role === 'coder');
  const resumed = coder.filter((r) => r.later && !r.fresh);
  const band = (low, high) => resumed.filter((r) => r.history >= low && r.history < high);
  const merge = (fresh) => {
    const part = rows.filter((r) => r.later && r.mergeOnly && r.fresh === fresh);
    return part.length ? `${medianCost(part)} (${part.length})` : '-';
  };
  return [
    ['all rounds: count; cost', rows.length ? `${rows.length}; ${thousands(total)}` : '-'],
    ['share of later rounds in that cost', share(later, total)],
    ['share of that cost in later rounds starting above 400k of history', share(later.filter((r) => r.history > 400000), total)],
    ['Coder, median cost of a first round', medianCost(coder.filter((r) => !r.later))],
    ['Coder, median cost of a later round done fresh (not merge-only)', medianCost(coder.filter((r) => r.fresh && !r.mergeOnly))],
    ['Coder, median cost of a resumed round, history 100k to 200k', medianCost(band(100000, 200000))],
    ['Coder, median cost of a resumed round, history 200k to 400k', medianCost(band(200000, 400000))],
    ['Coder, median cost of a resumed round, history above 400k', medianCost(band(400000, Infinity))],
    ['Coder, median cost of one call, resumed round below 100k', perCall(band(0, 100000))],
    ['Coder, median cost of one call, resumed round above 400k', perCall(band(400000, Infinity))],
    ['merge-only round done fresh: median cost (count)', merge(true)],
    ['merge-only round resumed: median cost (count)', merge(false)],
  ];
}

function isDirectory(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function main(dirs) {
  if (!dirs.length || !dirs.every(isDirectory)) {
    process.stderr.write('usage: node scripts/measure-dispatch-cost.cjs <project-dir>...\n');
    return 2;
  }
  const columns = dirs.map((d) => column(roundsUnder(d)));
  const lines = [
    `| | ${dirs.map((_, i) => `project ${i + 1}`).join(' | ')} |`,
    `|---|${dirs.map(() => '---|').join('')}`,
    ...columns[0].map(([label], row) => `| ${label} | ${columns.map((c) => c[row][1]).join(' | ')} |`),
  ];
  process.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));

#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
'use strict';
/*
 * rule-hit-report — reads the local rule-hit journal
 * (`tooling/rule-hit-journal.cjs`) and prints three short tables that let the
 * instructions be pruned by data instead of by eye:
 *
 *   1. HIT COUNTS per rule over a period, most-hit first. A rule that fires
 *      all the time is one agents keep tripping over: either its refusal
 *      text or the core instruction behind it does not explain itself.
 *   2. PROTECTIVE rules (secrets, identity, destructive git, cross-project
 *      boundary, vendored writes — class in `rule-registry.cjs`, #726), with
 *      their hits, "kept regardless": a guard that almost never fires is
 *      worth keeping, so they are never offered as removal candidates.
 *      Then REVIEW: the PROCEDURAL rules with zero hits in the period.
 *      Printed only when the journal itself spans at least --min-days
 *      (default 30) between its first and last line; below that the report
 *      says the period is too short, because zero hits over a short window
 *      means nothing. The header states the period covered and that rules
 *      held only by instruction text are not in this report.
 *   3. REPEAT HITS PER SESSION: the rules one session hit most times in a
 *      row, the sharpest sign of an agent that did not understand the
 *      refusal.
 *
 * Usage: node tooling/rule-hit-report.cjs [--days N] [--top N] [--min-days N] [--journal FILE] [--json]
 *   --days     period length in days, ending now (default 90)
 *   --top      rows per table (default 15)
 *   --min-days minimum journal span (first to last line) before the review
 *              list is printed (default 30)
 *   --journal  a specific journal file; default is this process's own
 *              journal path (`rule-hit-journal.cjs`), rotated generations
 *              (`.1`, `.2`, ...) included
 *   --json     machine-readable output instead of the tables
 * Exit: 0 on a report (including an empty journal), 2 on a usage error.
 *
 * A read-only report: it never writes the journal and never mutates anything.
 * A malformed line is skipped and counted, never fatal.
 *
 * Classified agent-facing, Task #719 — the Architect (or any role) reads it
 * before a release to see which rules fire constantly and which never do;
 * see docs/decisions/tooling-execution-contexts.md.
 */

const fs = require('fs');
const path = require('path');
const journal = require('./rule-hit-journal.cjs');
const registry = require('./rule-registry.cjs');

const DAY_MS = 24 * 60 * 60 * 1000;

/** Every readable generation of `file` (`file`, `file.1`, ...), oldest-first order is irrelevant: the report sorts by ts. */
function journalFiles(file) {
  const out = [];
  for (let n = 0; n <= 9; n++) {
    const candidate = n === 0 ? file : `${file}.${n}`;
    if (fs.existsSync(candidate)) out.push(candidate);
  }
  return out;
}

/** Parses every line of `files`; returns `{ entries, malformed }`. */
function readEntries(files) {
  const entries = [];
  let malformed = 0;
  for (const file of files) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const line of text.split('\n')) {
      if (line.trim() === '') continue;
      let e;
      try {
        e = JSON.parse(line);
      } catch {
        malformed++;
        continue;
      }
      if (!e || typeof e.rule !== 'string' || typeof e.ts !== 'string' || Number.isNaN(Date.parse(e.ts))) {
        malformed++;
        continue;
      }
      entries.push(e);
    }
  }
  return { entries, malformed };
}

/**
 * Builds the report object. Pure: `entries` (parsed journal lines), `now`
 * (ms), `days`, `top` and the declared `rules` map (id -> {source, kind}).
 */
function buildReport({ entries, now, days, top, rules, malformed, minDays = 30 }) {
  const since = now - days * DAY_MS;
  const inPeriod = entries.filter((e) => Date.parse(e.ts) >= since);

  const byRule = new Map();
  const bySessionRule = new Map(); // `${session}\0${rule}` -> count
  for (const e of inPeriod) {
    const r = byRule.get(e.rule) || { rule: e.rule, kind: e.kind || null, hits: 0, sessions: new Set(), last: e.ts };
    r.hits++;
    if (e.session_id) r.sessions.add(e.session_id);
    if (e.ts > r.last) r.last = e.ts;
    byRule.set(e.rule, r);
    if (e.session_id) {
      const key = `${e.session_id}\0${e.rule}`;
      bySessionRule.set(key, (bySessionRule.get(key) || 0) + 1);
    }
  }

  const counts = [...byRule.values()]
    .map((r) => ({ rule: r.rule, kind: r.kind, hits: r.hits, sessions: r.sessions.size, last: r.last, declared: Object.prototype.hasOwnProperty.call(rules, r.rule) }))
    .sort((a, b) => b.hits - a.hits || a.rule.localeCompare(b.rule));

  // A protective rule is never a removal candidate: it is listed in its own
  // block with its hit count, whatever that count is.
  const protective = Object.keys(rules)
    .filter((id) => rules[id].class === 'protective')
    .sort()
    .map((id) => ({ rule: id, hits: byRule.has(id) ? byRule.get(id).hits : 0 }));
  const neverHit = Object.keys(rules)
    .filter((id) => !byRule.has(id) && rules[id].class !== 'protective')
    .sort();

  const repeats = [...bySessionRule.entries()]
    .map(([key, hits]) => {
      const [session, rule] = key.split('\0');
      return { session, rule, hits };
    })
    .filter((r) => r.hits > 1)
    .sort((a, b) => b.hits - a.hits || a.rule.localeCompare(b.rule))
    .slice(0, top);

  let first = null;
  let last = null;
  for (const e of entries) {
    if (first === null || e.ts < first) first = e.ts;
    if (last === null || e.ts > last) last = e.ts;
  }
  const journalSpanDays = first === null ? 0 : Math.floor((Date.parse(last) - Date.parse(first)) / DAY_MS);
  const reviewListShown = journalSpanDays >= minDays;

  return {
    days,
    totalHits: inPeriod.length,
    journalCoversFrom: first,
    journalCoversTo: last,
    journalSpanDays,
    minDays,
    reviewListShown,
    malformedLines: malformed || 0,
    counts: counts.slice(0, top),
    countsTotalRules: counts.length,
    protective,
    neverHit: reviewListShown ? neverHit : [],
    declaredRules: Object.keys(rules).length,
    repeats,
  };
}

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s : s + ' '.repeat(n - s.length);
}

/**
 * Width of a rule-id column: the longest id in the table plus one space, never
 * below the base width — so an id as wide as the column cannot run into the
 * next cell (it used to print "...-missing0").
 */
function colWidth(ids, base) {
  return Math.max(base, ...ids.map((s) => String(s).length + 1));
}

/** Renders the report as the three short tables. */
function render(rep) {
  const lines = [];
  lines.push(`Rule-hit report — last ${rep.days} days, ${rep.totalHits} hits.`);
  lines.push(
    rep.journalCoversFrom
      ? `Journal covers ${rep.journalCoversFrom} to ${rep.journalCoversTo} (${rep.journalSpanDays} days)${rep.malformedLines ? `; ${rep.malformedLines} malformed line(s) skipped` : ''}. A rule is only provably unused for the part of the period the journal covers.`
      : 'Journal is empty or absent — nothing has fired yet (or the journal was never written).',
  );
  lines.push('Rules held only by instruction text are not in this report.');
  lines.push('');
  lines.push(`1. Hit counts (top ${rep.counts.length} of ${rep.countsTotalRules} rules that fired)`);
  if (rep.counts.length === 0) lines.push('   (none)');
  else {
    const w = colWidth(rep.counts.map((c) => c.rule + (c.declared ? '' : ' *')), 46);
    lines.push(`   ${pad('rule', w)}${pad('kind', 9)}${pad('hits', 7)}${pad('sessions', 10)}last`);
    for (const c of rep.counts) {
      lines.push(`   ${pad(c.rule + (c.declared ? '' : ' *'), w)}${pad(c.kind || '-', 9)}${pad(c.hits, 7)}${pad(c.sessions, 10)}${c.last.slice(0, 10)}`);
    }
    if (rep.counts.some((c) => !c.declared)) lines.push('   * not in the registry (a tool refusal derived at run time)');
  }
  lines.push('');
  const protHits = rep.protective.reduce((n, p) => n + p.hits, 0);
  lines.push(`2. Protective, ${protHits} hits — kept regardless (${rep.protective.length} rules)`);
  if (rep.protective.length === 0) lines.push('   (none)');
  const pw = colWidth(rep.protective.map((p) => p.rule), 46);
  for (const p of rep.protective) lines.push(`   ${pad(p.rule, pw)}${p.hits}`);
  lines.push('');
  if (rep.reviewListShown) {
    lines.push(`   Review — ${rep.neverHit.length} procedural rules with no hits in the period (to look at, not to delete blindly)`);
    if (rep.neverHit.length === 0) lines.push('   (none)');
    for (const id of rep.neverHit) lines.push(`   ${id}`);
  } else {
    lines.push(`   Review list not printed: the journal covers ${rep.journalSpanDays} days, fewer than the ${rep.minDays} needed — the period is too short for "no hits" to mean anything.`);
  }
  lines.push('');
  lines.push('3. Repeat hits within one session (same rule hit again and again)');
  if (rep.repeats.length === 0) lines.push('   (none)');
  else {
    const rw = colWidth(rep.repeats.map((r) => r.rule), 46);
    lines.push(`   ${pad('rule', rw)}${pad('hits', 7)}session`);
    for (const r of rep.repeats) lines.push(`   ${pad(r.rule, rw)}${pad(r.hits, 7)}${r.session.slice(0, 8)}`);
  }
  return lines.join('\n') + '\n';
}

function parseArgs(argv) {
  const opts = { days: 90, top: 15, minDays: 30, journal: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--days' || a === '--top' || a === '--min-days' || a === '--journal') {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      if (a === '--journal') opts.journal = v;
      else {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1) throw new Error(`${a} needs a positive integer, got "${v}"`);
        opts[a === '--min-days' ? 'minDays' : a.slice(2)] = n;
      }
    } else throw new Error(`unknown argument "${a}"`);
  }
  return opts;
}

function main(argv, now) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    process.stderr.write(`ERROR: ${err.message}\nUsage: node tooling/rule-hit-report.cjs [--days N] [--top N] [--min-days N] [--journal FILE] [--json]\n`);
    return 2;
  }
  const file = opts.journal ? path.resolve(opts.journal) : journal.journalPath();
  const { entries, malformed } = readEntries(journalFiles(file));
  const rep = buildReport({ entries, now, days: opts.days, top: opts.top, rules: registry.RULES, malformed, minDays: opts.minDays });
  process.stdout.write(opts.json ? JSON.stringify(rep, null, 2) + '\n' : render(rep));
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2), Date.now()));

module.exports = { buildReport, render, readEntries, journalFiles, parseArgs };

#!/usr/bin/env node
// VENDORED from agent-core@v1.27.0 — do not edit here; open a task in agent-core
/*
 * mine-severity — the mechanical severity thread-tag matcher and summarizer
 * behind core/task-close.md's mining step: MR discussions → per-round
 * review/QA thread counts and `by_severity`. Owner's decision (recorded on
 * #219): mining is a mechanical tool, not agentic reading — the Architect no
 * longer reads thread bodies by eye to bucket them. This script implements
 * the canonical scale and accepted shapes #218 fixed in core/task-close.md
 * and core/skills/reviewer/SKILL.md §5 / core/skills/qa/SKILL.md §5; it does
 * not re-decide them. Node, `.cjs`, following the precedent of
 * tooling/hooks/shell-tokenize.cjs: the input is GitLab discussions JSON,
 * and parsing it in POSIX `sh` without `jq` (absent from the `alpine:3.20`
 * CI base) would be the wrong tool.
 *
 * Round bucketing (which review/QA dispatch window a thread falls in) is
 * DELIBERATELY NOT done here — core/task-close.md buckets threads into
 * rounds by their timestamps against the dispatch windows, and only the
 * Architect holds those windows. This script emits raw per-thread records
 * (or raw totals); the caller does the windowing.
 *
 * Usage:
 *   node tooling/mine-severity.cjs --classify [file]
 *     Reads one thread body (stdin, or <file> if given) and prints exactly
 *     one word on stdout: blocker | critical | major | minor | none. This
 *     is the unit the table-driven oracle (tests/mine-severity.test.sh)
 *     tables against.
 *
 *   node tooling/mine-severity.cjs [--counts] [file]
 *     Reads a GitLab discussions JSON document — the shape
 *     `GET projects/:id/merge_requests/:iid/discussions` returns (stdin, or
 *     <file> if given).
 *       default: prints one TAB-separated record per discussion, one per
 *       line, in the document's own order: discussion id, the first note's
 *       `created_at`, its author's username, and its severity bucket.
 *       --counts: prints the `by_severity` object instead —
 *       {"blocker":N,"critical":N,"major":N,"minor":N,"none":N} — with
 *       untagged threads reported separately under "none" rather than
 *       silently dropped from the total.
 *
 * Matching rules (the contract tests/mine-severity.test.sh's table encodes):
 *   - The tag is read from the START of the thread body: first
 *     non-whitespace, allowing the surrounding `**` of the Reviewer/QA
 *     thread template's own bold marker (core/skills/reviewer/SKILL.md §5,
 *     core/skills/qa/SKILL.md §5). A severity word appearing later, inside
 *     prose, is NOT a hit — that is the false positive this anchor exists
 *     to prevent.
 *   - Accepted: `[Severity: X]` (canonical) and `[X]` (bare), each
 *     optionally preceded by a `[bug]` prefix, as QA's binding uses.
 *     Whitespace around the colon is tolerated.
 *   - Matching is case-insensitive across the WHOLE tag, not only the level
 *     word: the literal keywords `Severity` and `bug` match in any case too
 *     (e.g. `**[SEVERITY: Major]**` and `**[BUG][Minor]**` are both hits,
 *     same as `**[Severity: Major]**` and `**[bug][Minor]**`). This is
 *     deliberate — a matcher that rejected `**[SEVERITY: Major]**` while
 *     accepting `**[Severity: Major]**` would reintroduce the silent
 *     unmineable-tag failure #215 exists to remove. The emitted bucket name
 *     is always lowercase regardless of the tag's own casing.
 *   - Anything else, including a thread with no tag at all, is `none` —
 *     never a guess.
 *
 * Project facts — which of these shapes a project's roles actually EMIT —
 * live in the consumer's own reviewer/qa project_patterns.md
 * (core/task-close.md's own "Per-Project Parameters" section). This script
 * accepts every shape the portable model defines, regardless of which one a
 * given project's roles are pinned to: the binding narrows what is
 * written, it does not narrow what is accepted here.
 */

'use strict';

const fs = require('fs');

// Anchored at the start of the (already-not-yet-trimmed) body: skips
// leading whitespace, then an optional literal "**" bold marker, then an
// optional "[bug]" prefix, then the severity bracket itself — either
// "[Severity: X]" (whitespace around the colon tolerated) or bare "[X]".
// Deliberately does NOT allow any other whitespace/punctuation between
// these pieces — those are the only tolerances the spec names for
// placement/shape (the bold wrapper, and whitespace around the colon);
// anything looser there would risk matching text that was never meant to
// be a tag. The trailing /i flag applies to the WHOLE pattern, not just
// the level-word alternation: it also makes the literal keywords
// "severity" and "bug" case-insensitive, so "SEVERITY"/"Severity"/"bug"/
// "BUG" all match. That is intentional, not an oversight — see the
// "Matching rules" header comment above for why (the alternative, case
// -sensitive keywords, would silently drop a differently-cased tag).
const TAG_RE = /^\s*(?:\*\*)?(?:\[bug\])?\[(?:severity\s*:\s*)?(blocker|critical|major|minor)\]/i;

/**
 * Classifies one thread body. Returns the lowercase bucket name, or `none`
 * for anything that does not match TAG_RE at the very start (including a
 * non-string body, e.g. a missing/undefined first note).
 */
function classify(body) {
  if (typeof body !== 'string') return 'none';
  const m = TAG_RE.exec(body);
  if (!m) return 'none';
  return m[1].toLowerCase();
}

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function readInput(filePath) {
  return filePath ? fs.readFileSync(filePath, 'utf8') : readStdin();
}

/**
 * Prints this file's own header "Usage:"..."Matching rules" block to
 * stderr, stripping the leading " * " comment prefix off each line — the
 * header comment is the single source for the flags, exactly as the other
 * `tooling/` scripts' own usage() functions extract from their own header.
 */
function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Matching rules', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  const classifyMode = argv.includes('--classify');
  const countsMode = argv.includes('--counts');
  if (classifyMode && countsMode) {
    process.stderr.write('ERROR: --classify and --counts are mutually exclusive\n');
    usage();
  }

  const fileArg = argv.find((a) => a !== '--classify' && a !== '--counts');

  if (classifyMode) {
    const body = readInput(fileArg);
    process.stdout.write(classify(body) + '\n');
    return;
  }

  const raw = readInput(fileArg);
  let discussions;
  try {
    discussions = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`ERROR: input is not valid JSON: ${e.message}\n`);
    process.exit(1);
  }
  if (!Array.isArray(discussions)) {
    process.stderr.write(
      'ERROR: input is not a JSON array of discussions (the shape GET projects/:id/merge_requests/:iid/discussions returns)\n',
    );
    process.exit(1);
  }

  const records = discussions.map((d) => {
    const notes = Array.isArray(d && d.notes) ? d.notes : [];
    const first = notes[0] || {};
    return {
      id: d && d.id,
      createdAt: first.created_at,
      author: first.author && first.author.username,
      bucket: classify(first.body),
    };
  });

  if (countsMode) {
    const counts = { blocker: 0, critical: 0, major: 0, minor: 0, none: 0 };
    for (const r of records) counts[r.bucket]++;
    process.stdout.write(JSON.stringify(counts) + '\n');
    return;
  }

  for (const r of records) {
    process.stdout.write([r.id, r.createdAt, r.author, r.bucket].join('\t') + '\n');
  }
}

main();

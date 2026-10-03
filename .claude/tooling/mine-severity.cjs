#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * mine-severity — the mechanical severity thread-tag matcher and summarizer
 * behind docs/task-report.md's mining step: MR discussions → per-round
 * review/QA thread counts and `by_severity`. Owner's decision (recorded on
 * #219): mining is a mechanical tool, not agentic reading — the Architect no
 * longer reads thread bodies by eye to bucket them. This script implements
 * the canonical scale and accepted shapes #218 fixed in docs/task-report.md
 * and core/skills/reviewer/SKILL.md ("Threads") / core/skills/qa/SKILL.md ("Findings"); it does
 * not re-decide them. Node, `.cjs`, following the precedent of
 * tooling/hooks/shell-tokenize.cjs: the input is GitLab discussions JSON,
 * and parsing it in POSIX `sh` without `jq` (absent from the `alpine:3.20`
 * CI base) would be the wrong tool.
 *
 * Round bucketing (which review/QA dispatch window a thread falls in) is
 * DELIBERATELY NOT done here — docs/task-report.md buckets threads into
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
 *     Reads a discussions JSON document (stdin, or <file> if given) in
 *     EITHER of two accepted shapes, auto-detected from the document's own
 *     top-level structure — no flag needed:
 *       - GitLab's own raw shape: the bare array
 *         `GET projects/:id/merge_requests/:iid/discussions` returns
 *         (`[{id, notes:[{created_at, author:{username}, body}, ...]}, ...]`).
 *       - mcp-gitlab's `mr_thread_list` tool shape (#287,
 *         tooling/mcp-gitlab/tools/mr-thread-list.cjs): an object carrying a
 *         top-level `threads` array, `{mrIid, threads:[{id, notes:[{author,
 *         createdAt, body, resolvable, resolved, position}, ...]}, ...]}`.
 *         Feed this tool's own JSON payload (the second line of its tools/call
 *         text result) straight in — no extraction beyond that line.
 *     A bare array is read as the first (raw) shape; an object carrying a
 *     `threads` array is read as the second (mr_thread_list) shape and
 *     adapted, by `fromMcpThreadListShape()` below, into the SAME internal
 *     per-discussion record the raw path already produces — so the
 *     extraction/classification logic below has exactly ONE reader of
 *     discussion shape, never two independently-maintained ones. Anything
 *     else (neither a bare array nor an object with a `threads` array) is
 *     rejected up front, same as invalid JSON.
 *       default: prints one TAB-separated record per discussion, one per
 *       line, in the document's own order: discussion id, the first note's
 *       created-at, its author's username, and its severity bucket.
 *       --counts: prints the `by_severity` object instead —
 *       {"blocker":N,"critical":N,"major":N,"minor":N,"none":N} — with
 *       untagged threads reported separately under "none" rather than
 *       silently dropped from the total.
 *
 * Matching rules (the contract tests/mine-severity.test.sh's table encodes):
 *   - The tag is read from the START of the thread body: first
 *     non-whitespace, allowing the surrounding `**` of the Reviewer/QA
 *     thread template's own bold marker (core/skills/reviewer/SKILL.md "Threads",
 *     core/skills/qa/SKILL.md "Findings"). A severity word appearing later, inside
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
 * (docs/task-report.md's own "Per-Project Parameters" section). This script
 * accepts every shape the portable model defines, regardless of which one a
 * given project's roles are pinned to: the binding narrows what is
 * written, it does not narrow what is accepted here.
 *
 * Classified agent-facing, Task #445 — the Architect's own report-mining
 * tool; pure local JSON processor; not wired into any CI
 * job. See docs/decisions/tooling-execution-contexts.md.
 *
 * REQUIRABLE AS A LIBRARY, Task #477 — `classify()` is now also exported via
 * `module.exports`, so `report_finalize`'s own in-process mining
 * (`tooling/mcp-gitlab/tools/lib/report-mining.cjs`) can reuse the exact same
 * tag-matching rule this CLI enforces, rather than a second copy of TAG_RE
 * drifting out of sync with it. `main()` — which reads `process.argv` and
 * calls `process.exit()` — stays behind a `require.main === module` guard so
 * a `require()` of this file never runs the CLI entry point or touches
 * `process.exit` as a side effect of loading; every existing CLI invocation
 * (`node tooling/mine-severity.cjs ...`) is unaffected.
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
 * True when `parsed` is mcp-gitlab's `mr_thread_list` tool shape (#287,
 * tooling/mcp-gitlab/tools/mr-thread-list.cjs): a plain object carrying a
 * top-level `threads` array — never GitLab's own raw discussions shape,
 * which is a bare array at the top level. This is the whole detection rule;
 * no flag is needed because the two accepted shapes are structurally
 * disjoint at the top level.
 */
function isMcpThreadListShape(parsed) {
  return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray(parsed.threads);
}

/**
 * Adapter for the `mr_thread_list` tool shape — translates it into the SAME
 * internal discussion-array shape the raw-GitLab-shape path already
 * produces (`[{id, notes:[{created_at, author:{username}, body}, ...]}, ...]`),
 * so the extraction/classification logic below has exactly ONE reader of
 * discussion shape, never two independently-maintained ones. Only the
 * fields that logic actually reads (id, and each note's created_at/author
 * username/body) are carried across — `resolvable`/`resolved`/`position`
 * are the tool's own fields this script has no use for (mining reads
 * severity tags off note bodies, not resolution state), so they are
 * deliberately dropped here rather than smuggled into a shape the rest of
 * this file does not expect.
 */
function fromMcpThreadListShape(parsed) {
  return parsed.threads.map((t) => ({
    id: t && t.id,
    notes: (Array.isArray(t && t.notes) ? t.notes : []).map((n) => ({
      created_at: n && n.createdAt,
      author: { username: n && n.author },
      body: n && n.body,
    })),
  }));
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
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`ERROR: input is not valid JSON: ${e.message}\n`);
    process.exit(1);
  }

  let discussions;
  if (Array.isArray(parsed)) {
    // GitLab's own raw discussions shape — read as-is, unchanged.
    discussions = parsed;
  } else if (isMcpThreadListShape(parsed)) {
    // mcp-gitlab's mr_thread_list tool shape (#287) — adapted into the same
    // internal record shape the raw path above already produces.
    discussions = fromMcpThreadListShape(parsed);
  } else {
    process.stderr.write(
      'ERROR: input is neither a JSON array of discussions (GET projects/:id/merge_requests/:iid/discussions) ' +
        'nor an object carrying a top-level "threads" array (mcp-gitlab\'s mr_thread_list tool shape, #287)\n',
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

// CLI entry point only when run directly (`node tooling/mine-severity.cjs
// ...`) — never when `require()`d as a library (Task #477's own
// `report-mining.cjs`), so loading this module never reads `process.argv`
// or calls `process.exit()` as a side effect.
if (require.main === module) {
  main();
}

module.exports = { classify };

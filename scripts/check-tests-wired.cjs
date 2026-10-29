#!/usr/bin/env node
/*
 * scripts/check-tests-wired.cjs — Task #333: proves every tests/*.test.sh
 * file actually runs in CI by EXECUTION EVIDENCE, never by reading
 * .gitlab-ci.yml text.
 *
 * WHY THIS LIVES IN scripts/, NOT tooling/. Everything under tooling/ is
 * vendored to consumers (see .claude/instructions.yml, the tooling layer) —
 * it implements a PORTABLE piece of the methodology that applies to any
 * project vendoring agent-core. This script instead asserts a fact about
 * THIS repository's own artifacts: its own tests/*.test.sh naming
 * convention and its own tests/.markers/ execution-evidence directory. A
 * consumer is never handed this file to run against its own CI, the same
 * reasoning that keeps scripts/contract-check.cjs and
 * scripts/backfill-report-mined-fields.cjs out of tooling/ despite both
 * being Node/.cjs tools.
 *
 * THE DEFECT THIS GUARDS AGAINST (#328's own origin, caught by the
 * Reviewer on MR !360 during the #321 run). .gitlab-ci.yml wired almost
 * every test file as its own named job (since Task #858 the files are listed
 * in scripts/ci-test-groups/*.list and run by a few grouped jobs); the one
 * glob, `tests/mcp-gitlab-*.test.sh` (then the mcp-gitlab-test job, now a
 * line in core.list), picks up a whole family at once. A new tests/*.test.sh
 * file whose job (or list line) nobody remembered to add is therefore never executed — and the pipeline goes green anyway,
 * because nothing ran and nothing failed. That happened to
 * tests/backfill-report-mined-fields-transport.test.sh (#321 rework round
 * 2): pipeline 3062 went green while that test had never once run in CI.
 *
 * WHY EVERY PRIOR MODEL WAS ABANDONED RATHER THAN PATCHED AGAIN (#333, see
 * the Task's own `kekrop-task-park/1` answer comment for the full
 * exchange). Five rounds of shell scanning across #328 and #333's own
 * initial commit each closed a real false-`wired` vector and each
 * introduced a new one, because the fix was itself new shell-parsing
 * surface. Rework r2 replaced scanning with a hand-declared manifest
 * (scripts/wired-manifest.json, since deleted) compared by whole-item
 * equality; r3 cross-checked the manifest's own fields against themselves.
 * Two vectors stayed open in r3, both in the "reports wired when nothing
 * runs" direction, and both were reachable with no shell-parsing knowledge
 * at all — a path-boundary substring match, and a filename merely MENTIONED
 * inside a genuinely-invoked script item (`echo tests/decoy.test.sh && sh
 * tests/real.test.sh`, an ordinary CI pattern, no deliberate authoring
 * required). Every one of these models answers the same question by
 * INFERENCE — does this text, when a shell evaluates it, run that file? —
 * and inference is exactly where every one of these holes came from.
 * Off-the-shelf shell parsers (tree-sitter-bash, bashlex, mvdan.cc/sh) were
 * considered and rejected in the same exchange: a better parser narrows the
 * class without closing it, and the real seams — YAML scalar extraction,
 * then GitLab variable expansion, then shell — survive any parser swap.
 *
 * THE MODEL, AS OF #333's REPLACEMENT ROUND — EVIDENCE, NOT INFERENCE. Each
 * tests/*.test.sh file sources tests/lib/mark-ran.sh at its own top, before
 * any other work, which writes an empty marker file named after itself into
 * a fixed directory (tests/.markers/ by default) the moment the file STARTS
 * running. Every job whose script invokes a tests/*.test.sh file publishes
 * that directory as a `when: always` artifact, so a failing test still
 * hands over its marker. This tool's entire job is then a plain SET
 * COMPARISON — no YAML, no shell, nothing to parse or fool:
 *   - a real tests/*.test.sh file with no matching marker is `unwired` — it
 *     did not run (or its job never declared the marker directory as an
 *     artifact, which is observationally the same fact this guard cares
 *     about: nobody can show the file ran);
 *   - a marker with no matching real tests/*.test.sh file is `stale_marker`
 *     — a renamed or deleted test whose leftover marker (or a marker-naming
 *     bug in tests/lib/mark-ran.sh itself) would otherwise go unnoticed.
 * There is no text left to fool: both vectors that stayed open under every
 * previous model are unreachable by construction, not closed one at a time,
 * because there is no invocation string here to substring-match, echo, or
 * glue an unrelated claim onto.
 *
 * TRUST BOUNDARY. This tool trusts two things it does not itself verify:
 * that tests/lib/mark-ran.sh is genuinely sourced at the top of every
 * tests/*.test.sh file (a missing source line looks identical to a job that
 * never ran the file — both end up `unwired`, which is the safe direction,
 * not a silent pass), and that every job invoking a test file declares
 * tests/.markers/ as a `when: always` artifact so the marker actually
 * reaches this job's own workspace (a missing artifact declaration also
 * surfaces as `unwired`, for the same reason). Both are CI-wiring facts,
 * not something a plain set comparison over two directory listings could
 * ever confirm on its own — see .gitlab-ci.yml's own per-job comments for
 * the artifact wiring, and tests/check-tests-wired.test.sh for how a
 * missing/renamed file is exercised against this tool's own logic.
 *
 * THE COST, ACCEPTED DELIBERATELY (recorded in the Task, not merely
 * implied here). This guard is no longer answerable locally before a push
 * the way the manifest model was: there is no committed declaration to
 * check against, only markers a real CI run (or a full local run of the
 * whole suite) actually produced. And the failure mode has inverted from
 * every prior model: a wiring mistake here produces a false `unwired` — a
 * red pipeline for a test that may have genuinely run, if its job forgot
 * its artifact declaration — never a false `wired`. Loud and safe, on
 * purpose, not a wart to file down.
 *
 * SKIPPED MARKERS (Task #945). A merge-request pipeline runs only the test groups the change can
 * affect (scripts/ci-select-tests.sh); a group the selection skipped writes, for each test file
 * of its list, an empty tests/.markers/<name>.test.sh.skipped instead of running it
 * (scripts/ci-run-test-group.sh). A test file with such a marker counts as accounted for - it
 * is in a list, its group deliberately did not run - and is reported as skipped in the OK line.
 * A file with neither marker is still `unwired`, so a test in no list stays red on every
 * pipeline, skipped groups or not; a skipped marker for a missing test file is `stale_marker`.
 * Full pipelines (tag, release branch, FORCE_FULL_TESTS) write no skipped marker.
 *
 * Usage:
 *   node scripts/check-tests-wired.cjs
 *     [--tests-dir <path>]    default: tests under the cwd
 *     [--markers-dir <path>]  default: tests/.markers under the cwd
 *   Run from the repository root with no flags for the real check this
 *   Task's own CI job (check-tests-wired) runs, after every test job has
 *   published its markers artifact. The flags exist so
 *   tests/check-tests-wired.test.sh can drive the SAME code path against
 *   synthetic fixtures instead of this repository's real tree.
 *
 * Exit: 0 and a single OK line when the marker set and the real
 * tests/*.test.sh directory listing are identical; one FOUND: line per
 * finding (`unwired` / `stale_marker`) and exit 1 otherwise.
 */

'use strict';

const fs = require('fs');
const path = require('path');

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Exit:', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

/**
 * Pure core: given the real tests/*.test.sh basenames and the real marker
 * basenames (both plain arrays of filenames, e.g. "foo.test.sh"), returns
 * every finding from the plain set-difference in both directions. No I/O —
 * the CLI below reads the filesystem, the oracle feeds fixtures directly,
 * same split as every other checker in this repository
 * (tooling/check-status-transitions.cjs's checkTransitions(), the
 * superseded checkWiring() this file used to export).
 */
function checkWiring(testBasenames, markerBasenames, skippedBasenames = []) {
  const testSet = new Set(testBasenames);
  const markerSet = new Set(markerBasenames);
  const skippedSet = new Set(skippedBasenames);
  const findings = [];

  for (const file of testBasenames) {
    if (!markerSet.has(file) && !skippedSet.has(file)) {
      findings.push({ kind: 'unwired', file: `tests/${file}` });
    }
  }

  for (const file of skippedBasenames) {
    if (!testSet.has(file)) {
      findings.push({ kind: 'stale_marker', file: `tests/${file}` });
    }
  }

  for (const marker of markerBasenames) {
    if (!testSet.has(marker)) {
      findings.push({ kind: 'stale_marker', file: `tests/${marker}` });
    }
  }

  return {
    findings,
    totalCount: testBasenames.length,
    markerCount: markerBasenames.length,
    skippedCount: testBasenames.filter((f) => !markerSet.has(f) && skippedSet.has(f)).length,
  };
}

function formatFinding(f) {
  switch (f.kind) {
    case 'unwired':
      return `unwired\t${f.file}\tno execution marker recorded for this file — either it never ran, or the job that runs it never published tests/.markers/ (see .gitlab-ci.yml's own per-job comment) as a when: always artifact`;
    case 'stale_marker':
      return `stale_marker\t${f.file}\tan execution marker exists for this file, but it is not in the real tests/ directory listing — a renamed or deleted test, or a naming defect in tests/lib/mark-ran.sh`;
    default:
      return `unknown-finding-kind\t${JSON.stringify(f)}`;
  }
}

function readTestBasenames(testsDir) {
  if (!fs.existsSync(testsDir) || !fs.statSync(testsDir).isDirectory()) {
    process.stderr.write(`ERROR: tests directory not found: ${testsDir}\n`);
    process.exit(2);
  }
  return fs
    .readdirSync(testsDir)
    .filter((name) => name.endsWith('.test.sh'))
    .sort();
}

/**
 * The markers directory legitimately does not exist yet on a tree where no
 * test has ever run under this model (a fresh checkout, or a local
 * invocation before running the suite by hand) — that is not itself an
 * error, it just means every real test file below is reported `unwired`,
 * which is the honest, safe answer for "nothing has proven it ran".
 */
function readMarkerBasenames(markersDir) {
  if (!fs.existsSync(markersDir) || !fs.statSync(markersDir).isDirectory()) {
    return [];
  }
  return fs
    .readdirSync(markersDir)
    .filter((name) => name.endsWith('.test.sh'))
    .sort();
}

/** The skipped markers (<name>.test.sh.skipped) of groups the test selection skipped, as the test basenames. */
function readSkippedBasenames(markersDir) {
  if (!fs.existsSync(markersDir) || !fs.statSync(markersDir).isDirectory()) {
    return [];
  }
  return fs
    .readdirSync(markersDir)
    .filter((name) => name.endsWith('.test.sh.skipped'))
    .map((name) => name.slice(0, -'.skipped'.length))
    .sort();
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  let testsDir = path.join(process.cwd(), 'tests');
  let markersDir = path.join(process.cwd(), 'tests', '.markers');

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--tests-dir') {
      testsDir = argv[++i];
    } else if (argv[i] === '--markers-dir') {
      markersDir = argv[++i];
    } else {
      process.stderr.write(`ERROR: unrecognized argument: ${argv[i]}\n`);
      usage();
    }
  }

  const testBasenames = readTestBasenames(testsDir);
  const markerBasenames = readMarkerBasenames(markersDir);

  const result = checkWiring(testBasenames, markerBasenames, readSkippedBasenames(markersDir));

  if (result.findings.length === 0) {
    process.stdout.write(
      `OK: ${result.totalCount} tests/*.test.sh file(s) each have a matching execution marker, ` +
        `${result.markerCount} marker(s) found, none stale` +
        (result.skippedCount > 0 ? `, ${result.skippedCount} skipped by the test selection` : '') +
        '\n',
    );
    return;
  }

  for (const f of result.findings) {
    process.stdout.write(`FOUND: ${formatFinding(f)}\n`);
  }
  process.stderr.write(`ERROR: ${result.findings.length} finding(s) — see FOUND lines above\n`);
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = { checkWiring };

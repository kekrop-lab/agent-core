#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tooling/milestone-reconcile-outcome.cjs — the four-rule decision
 * (the release plan's milestone-reconciled step, #347) `milestone-reconcile.sh` applies to
 * each item in ITS OWN "milestoned but not merged" bucket, plus the report
 * extraction that decision's two inputs come from.
 *
 * Kept as a standalone Node module — never embedded as a shell `node -e`
 * block inside milestone-reconcile.sh itself — for two reasons: it reuses
 * `tooling/mcp-gitlab/tools/lib/report-schema.cjs`'s own
 * `findReportNote`/`extractReport` rather than re-deriving "find the
 * kekrop-task-report/1 fenced JSON block among a Task's notes" a second time
 * by hand in a shell script (that parsing is real, nested, escaped JSON —
 * grep/sed/awk cannot do it safely, unlike every OTHER REST/GraphQL response
 * that script already reads, which is flat enough for a line-oriented tool);
 * and it is unit-testable in isolation, without a live GitLab instance or
 * even a curl call, which a shell `node -e` heredoc embedded in the `.sh`
 * file would not be. `tooling/milestone-reconcile.sh` and
 * `tooling/mcp-gitlab/` ship in the same vendored layer (both under
 * `tooling/`), so this require path is always available wherever this
 * script is.
 *
 * Two independent pieces, kept in one file because neither is useful
 * without the other for this script's own purpose:
 *
 *   extractOutcomeFacts(notes) — given a Task's REST notes array (exactly
 *   the shape `GET projects/:id/issues/:iid/notes` returns), finds its
 *   kekrop-task-report/1 report, if any, and returns
 *   `{ found, draft, commits, outcome }`. `commits` is a number only when
 *   the report is FINALIZED (`draft: false`) and carries a `code` object
 *   with a numeric `commits` — every other case (no report at all, a report
 *   still `draft: true`, a finalized report with `code: null` or no `code`
 *   key) reads as `commits: null`, "unknown", never guessed at as zero
 *   (`docs/task-report.md`'s own zero-hallucination stance, applied here to a
 *   READER of the schema rather than a writer of it). `outcome` is the
 *   report's own `outcome` field verbatim, or `null` when absent/not set.
 *
 *   classifyItem(facts, mergedIidsInRange) — applies the four rules
 *   the release plan's milestone-reconciled step documents (this Task's own architecture
 *   decision, #347):
 *     1. commits > 0                         -> block (no matching merge —
 *        strictly stronger than the pre-#347 behaviour, which never checked
 *        commits at all for this bucket).
 *     2. commits === 0 && outcome recorded    -> no-diff (a decision, not a
 *        mistake) — UNLESS outcome.value is "absorbed" and the named
 *        absorbedBy iid is not itself one of mergedIidsInRange, which still
 *        blocks (rule 4: the one outcome value that makes a claim about
 *        ANOTHER Task's work is verified mechanically, never taken on
 *        trust).
 *     3. commits === 0 && no outcome          -> block (a no-diff Task that
 *        never recorded why).
 *     4. commits === null (no finalized report to read a commit count from
 *        at all) -> block, fail-safe: "unknown" is never silently treated
 *        as "zero", which would let an item skip this gate simply because
 *        its report was never mined or never finalized.
 *   Returns `{ bucket: "block" | "no-diff", reason }` — `reason` is always a
 *   human-readable string naming exactly which rule fired and why, never a
 *   bare bucket name on its own.
 *
 * CLI mode (invoked from `milestone-reconcile.sh`, which owns every curl
 * call and every GitLab credential this module never touches itself — no
 * network, no token, here): reads one small JSON payload on stdin,
 * `{ "notes": [...], "mergedIidsInRange": [...] }`, and prints exactly one
 * line to stdout: `BLOCK: <reason>` or `NO-DIFF: <reason>`. The caller has
 * already fetched everything this module reads; this module never talks to
 * GitLab directly.
 *
 * Classified agent-facing, Task #445 — pure logic sibling of
 * tooling/milestone-reconcile.sh, invoked only from it; never run
 * standalone with GitLab access. See
 * docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

const path = require('path');

const { findReportNote } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));

/**
 * See this file's own header for the full contract. `notes` is expected in
 * the shape GitLab's REST notes-list endpoint returns (an array of objects
 * each carrying at least `body`) — `findReportNote` already tolerates any
 * order and any number of unrelated notes mixed in.
 */
function extractOutcomeFacts(notes) {
  const found = findReportNote(Array.isArray(notes) ? notes : []);
  if (!found) {
    return { found: false, draft: null, commits: null, outcome: null };
  }
  const report = found.report;
  const draft = report.draft === true;
  if (draft) {
    // A still-open report has not been mined yet — its code/outcome fields
    // are not trustworthy answers to "how many commits shipped", they are
    // simply not there yet. Reading commits as 0 here would silently treat
    // "not yet measured" as "measured zero".
    return { found: true, draft: true, commits: null, outcome: null };
  }
  const commits =
    report.code && typeof report.code === 'object' && !Array.isArray(report.code) && typeof report.code.commits === 'number'
      ? report.code.commits
      : null;
  const outcome = report.outcome === undefined || report.outcome === null ? null : report.outcome;
  return { found: true, draft: false, commits, outcome };
}

/**
 * `mergedIidsInRange` — the SAME Task-iid set `milestone-reconcile.sh`
 * already derives as git truth for this reconciliation window (its own
 * `$GIT_IIDS_FILE`) — every Task iid attributed to a merged MR whose
 * landing commit fell in `--previous-tag..--release-ref`. Rule 4 below
 * checks an `outcome: absorbed` claim against exactly this set, never a
 * separately-fetched one: "did the absorbing Task actually ship in THIS
 * SAME range" is the only question that check can honestly answer.
 */
function classifyItem(facts, mergedIidsInRange) {
  const merged = new Set((Array.isArray(mergedIidsInRange) ? mergedIidsInRange : []).map((v) => String(v)));
  const commits = facts && typeof facts.commits === 'number' ? facts.commits : null;
  const outcome = facts ? facts.outcome : null;

  // Rule 4 (fail-safe half): "unknown" is never treated as "zero".
  if (commits === null) {
    let reason;
    if (!facts || !facts.found) {
      reason = 'no execution report found — cannot confirm code.commits is 0';
    } else if (facts.draft) {
      reason = 'execution report is still a draft (not finalized) — cannot confirm code.commits is 0';
    } else {
      reason = 'execution report carries no code.commits — cannot confirm it is 0';
    }
    return { bucket: 'block', reason };
  }

  // Rule 1.
  if (commits > 0) {
    return {
      bucket: 'block',
      reason: `code.commits is ${commits} (> 0) but no matching landing commit was found in range`,
    };
  }

  // From here on, commits === 0.

  // Rule 3.
  if (!outcome || typeof outcome !== 'object' || Array.isArray(outcome)) {
    return { bucket: 'block', reason: 'code.commits is 0 and the report carries no outcome' };
  }

  // Rule 2 + rule 4 (verification half).
  if (outcome.value === 'absorbed') {
    const absorbedBy = outcome.absorbedBy;
    if (!merged.has(String(absorbedBy))) {
      return {
        bucket: 'block',
        reason: `outcome is "absorbed" into #${absorbedBy}, but #${absorbedBy} did not merge in this same range`,
      };
    }
    return { bucket: 'no-diff', reason: `absorbed into #${absorbedBy} (confirmed merged in range)` };
  }
  if (outcome.value === 'no-change') {
    return { bucket: 'no-diff', reason: 'no-change (investigated, no code needed)' };
  }
  return {
    bucket: 'block',
    reason: `outcome.value is ${JSON.stringify(outcome.value)}, neither "no-change" nor "absorbed"`,
  };
}

function runCli() {
  let input = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    input += chunk;
  });
  process.stdin.on('end', () => {
    let payload;
    try {
      payload = JSON.parse(input);
    } catch (e) {
      process.stderr.write('ERROR: milestone-reconcile-outcome.cjs: stdin is not valid JSON: ' + e.message + '\n');
      process.exitCode = 1;
      return;
    }
    const facts = extractOutcomeFacts(payload.notes);
    const result = classifyItem(facts, payload.mergedIidsInRange);
    process.stdout.write((result.bucket === 'block' ? 'BLOCK: ' : 'NO-DIFF: ') + result.reason + '\n');
  });
}

module.exports = { extractOutcomeFacts, classifyItem };

if (require.main === module) {
  runCli();
}

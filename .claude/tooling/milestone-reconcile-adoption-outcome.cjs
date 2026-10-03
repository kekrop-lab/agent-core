#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tooling/milestone-reconcile-adoption-outcome.cjs — the per-Task adoption-
 * entry classification `milestone-reconcile-adoption.sh` applies to every
 * closed Task carrying the version milestone, plus the report extraction
 * that classification's input comes from. Sibling of, and deliberately
 * shaped like, `tooling/milestone-reconcile-outcome.cjs` (#347) — same
 * reasons for existing as a standalone Node module rather than an inline
 * `node -e` block: it reuses `report-schema.cjs`'s own `findReportNote`
 * instead of re-deriving "find the kekrop-task-report/1 fenced JSON block
 * among a Task's notes" a second time by hand, and it is unit-testable in
 * isolation, without a live GitLab instance or even a curl call.
 *
 * Two independent pieces, kept in one file for the same reason the sibling
 * module does:
 *
 *   extractAdoptionFacts(notes) — given a Task's REST notes array (exactly
 *   the shape `GET projects/:id/issues/:iid/notes` returns), finds its
 *   kekrop-task-report/1 report, if any, and returns
 *   `{ found, draft, adoptionEntryText }`. `adoptionEntryText` is a string
 *   only when the report is FINALIZED (`draft: false`) and the field is
 *   itself a non-empty string — every other case (no report at all, a
 *   report still `draft: true`, a finalized report with no
 *   `adoptionEntryText`) reads as `adoptionEntryText: null`, "unknown",
 *   never guessed at as "no entry needed" (the same zero-hallucination
 *   stance `milestone-reconcile-outcome.cjs` already applies to `commits`).
 *
 *   classifyAdoption(facts) — sorts a Task into exactly one of three
 *   buckets:
 *     * "missing" — no finalized report to read an answer from at all (no
 *       report, a still-draft report, or a finalized report with no
 *       `adoptionEntryText`). This is never read as "no entry needed": an
 *       unanswered question and a deliberate "no" are different facts, and
 *       conflating them would let a Task that simply skipped the close-time
 *       question pass as reconciled.
 *     * "no-entry-needed" — the recorded text itself is the project's own
 *       documented negative-answer sentinel, a leading "no adoption entry"
 *       (case-insensitive prefix match — the former close procedure's own worked
 *       example: "no adoption entry: internal refactor, no consumer-facing
 *       knob introduced"; `report-finalize.cjs`'s own tool-schema
 *       description names the identical phrase). A Task recording this
 *       answer correctly needs no representation in the adoption-notes
 *       file — that is a recorded decision, not a gap. **Except a QUALIFIED
 *       negative (#404):** the sentinel followed immediately by "for" — "no
 *       adoption entry FOR <some scoped part>: ..." — narrows the negative to
 *       one part of the Task rather than denying the whole Task, and this
 *       project's own #392 is the measured incident: its recorded text opens
 *       "no adoption entry for the hooks-from-source half:" and then goes on
 *       to describe two changes that DO reach a consumer (a `bootstrap.sh`
 *       SIGPIPE race, a BusyBox `sha256sum` dependency). A prefix match alone
 *       cannot see the second half of that sentence, so a scoped negative is
 *       classified "requires-entry" instead — never silently trusted as a
 *       blanket "no". This is a deliberate fail-toward-requiring choice, not
 *       an attempt at full natural-language understanding: a spurious
 *       "missing" is visible and cheap to resolve (an entry that turns out to
 *       already exist), while a false "not needed" is exactly the defect
 *       class this script exists to catch.
 *     * "requires-entry" — any other non-empty recorded text: a drafted
 *       adoption entry that the release checklist's adoption-notes-assembly
 *       step (`core/workflow.md` §12) must fold into the file.
 *   Returns `{ bucket, reason }` — `reason` is always the human-readable
 *   text behind the classification (the recorded answer itself for
 *   "no-entry-needed"/"requires-entry", or an explanation of what is
 *   missing for "missing"), never a bare bucket name on its own.
 *
 * CLI mode (invoked from `milestone-reconcile-adoption.sh`, which owns
 * every curl call and every GitLab credential this module never touches
 * itself — no network, no token, here): reads one small JSON payload on
 * stdin, `{ "notes": [...] }`, and prints exactly one line to stdout:
 * `MISSING: <reason>`, `NO-ENTRY-NEEDED: <reason>` or
 * `REQUIRES-ENTRY: <reason>`. The caller has already fetched the notes;
 * this module never talks to GitLab directly.
 *
 * Classified agent-facing, Task #445 — pure logic sibling of
 * tooling/milestone-reconcile-adoption.sh, invoked only from it; never run
 * standalone with GitLab access. See
 * docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

const path = require('path');

const { findReportNote } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));

// The project's own documented negative-answer sentinel — see this file's
// own header, "no-entry-needed" bucket, for the two places that phrase is
// already recorded verbatim. Matched as a case-insensitive PREFIX of the
// trimmed field, never a substring search anywhere in it: a drafted entry
// that happens to mention "no adoption entry" mid-sentence while still
// being a real entry must never be misclassified as the negative answer.
const NO_ENTRY_SENTINEL_PREFIX = 'no adoption entry';

// #404 — a QUALIFIED negative: the sentinel immediately followed by "for"
// scopes the "no" to one named part of the Task ("no adoption entry FOR the
// hooks-from-source half: ...") rather than denying the whole Task. See this
// file's own header, "no-entry-needed" bucket, for the #392 incident this
// closes and the fail-toward-requiring reasoning. `\bfor\b` (not a bare
// substring) so a sentinel followed by an unrelated word starting with "for"
// (there is none in practice, but the boundary costs nothing) never
// false-positives.
const QUALIFIED_NEGATIVE_RE = /^no adoption entry\s+for\b/i;

/**
 * See this file's own header for the full contract. `notes` is expected in
 * the shape GitLab's REST notes-list endpoint returns (an array of objects
 * each carrying at least `body`) — `findReportNote` already tolerates any
 * order and any number of unrelated notes mixed in.
 */
function extractAdoptionFacts(notes) {
  const found = findReportNote(Array.isArray(notes) ? notes : []);
  if (!found) {
    return { found: false, draft: null, adoptionEntryText: null };
  }
  const report = found.report;
  const draft = report.draft === true;
  if (draft) {
    // A still-open report has not answered the adoption question yet — its
    // adoptionEntryText is not there yet, not a silent "nothing to record".
    return { found: true, draft: true, adoptionEntryText: null };
  }
  const text = typeof report.adoptionEntryText === 'string' ? report.adoptionEntryText : null;
  return { found: true, draft: false, adoptionEntryText: text };
}

function classifyAdoption(facts) {
  if (!facts || !facts.found) {
    return { bucket: 'missing', reason: 'no execution report found — the adoption-entry question was never recorded' };
  }
  if (facts.draft) {
    return {
      bucket: 'missing',
      reason: 'execution report is still a draft (not finalized) — the adoption-entry answer is not readable yet',
    };
  }
  const text = facts.adoptionEntryText;
  if (typeof text !== 'string' || text.trim() === '') {
    return {
      bucket: 'missing',
      reason: 'finalized report carries no adoptionEntryText — neither a drafted entry nor an explicit "no adoption entry" answer was recorded',
    };
  }
  const trimmed = text.trim();
  if (trimmed.toLowerCase().startsWith(NO_ENTRY_SENTINEL_PREFIX)) {
    // #404: a QUALIFIED negative ("no adoption entry FOR <part>: ...") is
    // never trusted as a blanket "no" — see QUALIFIED_NEGATIVE_RE's own
    // comment and this file's header for the #392 incident and the
    // fail-toward-requiring reasoning.
    if (QUALIFIED_NEGATIVE_RE.test(trimmed)) {
      return { bucket: 'requires-entry', reason: trimmed };
    }
    return { bucket: 'no-entry-needed', reason: trimmed };
  }
  return { bucket: 'requires-entry', reason: trimmed };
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
      process.stderr.write('ERROR: milestone-reconcile-adoption-outcome.cjs: stdin is not valid JSON: ' + e.message + '\n');
      process.exitCode = 1;
      return;
    }
    const facts = extractAdoptionFacts(payload.notes);
    const result = classifyAdoption(facts);
    const label = result.bucket === 'missing' ? 'MISSING' : result.bucket === 'no-entry-needed' ? 'NO-ENTRY-NEEDED' : 'REQUIRES-ENTRY';
    process.stdout.write(label + ': ' + result.reason + '\n');
  });
}

module.exports = { extractAdoptionFacts, classifyAdoption };

if (require.main === module) {
  runCli();
}

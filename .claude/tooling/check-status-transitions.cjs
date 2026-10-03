#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * check-status-transitions — the mechanical audit of a Task's status history
 * against the status graph this file's own ALLOWED_TRANSITIONS table carries
 * (policy.cjs's TASK_GRAPH binds to it; core/workflow.md §3 no longer
 * restates it — the `status_transition` tool names the legal moves on
 * refusal): reads one Task's `resource_label_events` and reports every event
 * outside that table, without inferring anything it does not already say.
 * #233's own motivation: two orchestrators reading §3 in prose alone can
 * disagree about whether a given back-edge (e.g. `review → tests`) is legal
 * — this script settles it mechanically, against the table below. Node, `.cjs`, stdlib
 * only, following the precedent of tooling/mine-severity.cjs: the input is
 * GitLab resource_label_events JSON, and parsing it in POSIX `sh` without
 * `jq` (absent from the `alpine:3.20` CI base) would be the wrong tool.
 * Read-only: this script never calls the GitLab API itself and never
 * mutates anything — the caller fetches the JSON and feeds it in, exactly
 * like tooling/mine-severity.cjs is handed MR discussions JSON.
 *
 * Usage:
 *   node tooling/check-status-transitions.cjs [file]
 *     Reads a GitLab resource_label_events JSON array — the shape
 *     `GET projects/:id/issues/:iid/resource_label_events` returns (stdin,
 *     or <file> if given). Prints one TAB-separated finding per line, in
 *     event order: kind, event id(s), created_at, detail. Prints a single
 *     `OK: ...` line and exits 0 when there are none. Prints every finding
 *     prefixed `FOUND:` and exits 1 when there is at least one.
 *
 * What it checks (three shapes, all read straight off the event stream,
 * never by asking the tracker anything further):
 *
 *   1. illegal_transition — a `status::*` label was added going from the
 *      Task's previously active status to one this file's ALLOWED_TRANSITIONS
 *      table does not list as legal from there. The park edge (any in-flight
 *      stage -> `status::awaiting-answer`) is always legal; the resume edge
 *      out of `status::awaiting-answer` is checked against the SPECIFIC
 *      stage the Task was parked from (tracked across the event stream),
 *      never against the static table — the table itself only says "back
 *      to the stage it was parked from", which is inherently a per-Task,
 *      per-park fact, not a fixed edge. When the parked-from stage is
 *      itself unknown (the Task's very first-ever label was
 *      `status::awaiting-answer`, so there is nothing to compare against),
 *      the resume is not flagged — an unknown baseline is never treated as
 *      a violation, per the zero-hallucination principle this whole
 *      toolchain follows.
 *
 *   2. overlap — after applying one action's label mutations, the Task is
 *      left carrying two (or more) `status::*` labels at once — a shape the
 *      status lifecycle assumes never happens (`workflow.md` §3), so its
 *      presence in the event stream is itself the finding, independent of
 *      whichever specific labels are involved.
 *
 *   3. handoff_without_advance — a `handoff::done` OR `handoff::answered`
 *      REMOVE event occurs in an action that carries no `status::*` label
 *      event at all (neither an add nor a remove). the coupled handoff mechanic
 *      (workflow.md §3; `handoff_accept`/`status_transition`) requires removing `handoff::done` and moving the
 *      status together, in the same action; closing a Task legitimately
 *      removes the current `status::*` label (no replacement — the terminal
 *      step) in the SAME action as clearing `handoff::done`, so a status
 *      REMOVE alone still counts as "the coupled mechanic honoured" — only a
 *      handoff removal with NO status event whatsoever, add or remove, is
 *      the violation.
 *
 *      DECIDED (#341, workflow.md §11's scope item 3): this finding EXTENDS
 *      to `handoff::answered`, deliberately, rather than staying scoped to
 *      `handoff::done` alone. The two labels are removed by the exact same
 *      shape of coupled action — `status-transition.cjs`'s own resume-out-
 *      of-`status::awaiting-answer` path removes `handoff::answered` in the
 *      SAME PUT as the status move, the identical discipline
 *      `handoff-accept.cjs` already applies to `handoff::done` — so a
 *      `handoff::answered` REMOVE with no accompanying status event is
 *      exactly as diagnostic of "the coupled mechanic broke" as a
 *      `handoff::done` one is; there is no plausible legitimate path that
 *      removes it any other way. Treating them identically also means one
 *      finding kind, not two near-duplicate ones, for a reader to learn.
 *      This inherits the SAME blind spot the `handoff::done` check always
 *      had (a future legitimate removal path this script does not know
 *      about would go unflagged as "clean" rather than miscategorized) —
 *      that risk is not new here, only shared across a second label.
 *
 * Blind spot, on the record rather than papered over: a deleted or renamed
 * label anonymizes its own history (field-notes.md §1) — a past event whose
 * `label` now reads `null` cannot be classified as a `status::*` event, a
 * `handoff::done` event, or anything else. Every such event is reported as
 * `unclassifiable` and excluded from the three checks above (it is neither
 * confirmed innocent nor confirmed a violation) — never silently dropped
 * from the output.
 *
 * "Action" grouping — the mechanical stand-in for "the same API call": this
 * script groups events by an EXACT `created_at` string match. A single
 * `add_labels=`/`remove_labels=` PUT (workflow.md §3's own worked example)
 * produces several resource_label_events rows that this GitLab instance
 * timestamps identically; two genuinely separate actions a human or agent
 * fires back-to-back essentially never land on the exact same millisecond.
 * This is a heuristic, stated as one rather than asserted as certain — the
 * same discipline tooling/closing-keyword-guard.sh's own header applies to
 * its regex heuristic.
 *
 * Classified agent-facing, Task #445 — the Architect's own mechanical check
 * for the status-transition table below (workflow.md §3 audit); pure local JSON tool
 * (caller fetches resource_label_events, this script reports); not wired
 * into any CI job. See docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

const fs = require('fs');

const STATUS_PREFIX = 'status::';
// Both signalling labels the "coupled removal" check watches (#341) — see
// the "What it checks" §3 header comment above for why handoff::answered
// was folded into the SAME finding rather than given one of its own.
const HANDOFF_LABEL_NAMES = ['handoff::done', 'handoff::answered'];
const AWAITING_ANSWER = 'status::awaiting-answer';

// The status graph (workflow.md §3 no longer restates it). policy.cjs's
// TASK_GRAPH binds to this object by `require`, so there is one copy.
const ALLOWED_TRANSITIONS = {
  'status::backlog': ['status::planning', 'status::ready'],
  'status::planning': ['status::ready', 'status::tests', 'status::impl'],
  'status::ready': ['status::tests', 'status::impl'],
  'status::tests': ['status::impl'],
  'status::impl': ['status::review'],
  'status::review': ['status::impl', 'status::verify'],
  'status::verify': ['status::impl'],
};

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function readInput(filePath) {
  return filePath ? fs.readFileSync(filePath, 'utf8') : readStdin();
}

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * What it checks', start);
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
 * Classifies one raw resource_label_events row into the shape the checker
 * cares about, or null for one that is neither status::*, handoff::done,
 * nor a null-label (unclassifiable) row — irrelevant to every check here.
 */
function relevantKind(event) {
  if (!event || (event.label === null || event.label === undefined)) return 'unclassifiable';
  const name = event.label && event.label.name;
  if (typeof name !== 'string') return 'unclassifiable';
  if (HANDOFF_LABEL_NAMES.includes(name)) return 'handoff';
  if (name.startsWith(STATUS_PREFIX)) return 'status';
  return null;
}

/**
 * Runs the three checks over a resource_label_events array (already parsed
 * JSON). Returns an array of finding objects, in the order they were found.
 * Pure function — no I/O, so the oracle can feed it fixtures directly if it
 * ever wants to (the shell oracle here instead drives the CLI end-to-end,
 * same as tests/mine-severity.test.sh does for its own script).
 */
function checkTransitions(events) {
  const findings = [];

  const relevant = events
    .map((e) => ({ raw: e, kind: relevantKind(e) }))
    .filter((e) => e.kind !== null);

  // Chronological order, `id` as the tiebreaker for events sharing a
  // timestamp — defensive; the API already returns events in this order.
  relevant.sort((a, b) => {
    const ta = a.raw.created_at || '';
    const tb = b.raw.created_at || '';
    if (ta < tb) return -1;
    if (ta > tb) return 1;
    return (a.raw.id || 0) - (b.raw.id || 0);
  });

  // Group by exact created_at — see the header comment's "Action grouping".
  const groups = [];
  for (const e of relevant) {
    const key = e.raw.created_at;
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.events.push(e);
    } else {
      groups.push({ key, events: [e] });
    }
  }

  const activeStatuses = new Set();
  let currentStatus = null;
  let parkedFrom; // undefined until the first park; null means "unknown origin"

  for (const group of groups) {
    for (const e of group.events) {
      if (e.kind === 'unclassifiable') {
        findings.push({
          kind: 'unclassifiable',
          id: e.raw.id,
          createdAt: e.raw.created_at,
          action: e.raw.action,
        });
      }
    }

    const statusAdds = group.events.filter((e) => e.kind === 'status' && e.raw.action === 'add');
    const statusRemoves = group.events.filter((e) => e.kind === 'status' && e.raw.action === 'remove');
    const handoffRemoves = group.events.filter((e) => e.kind === 'handoff' && e.raw.action === 'remove');

    const fromStatus = currentStatus;

    for (const e of statusRemoves) {
      activeStatuses.delete(e.raw.label.name);
    }

    for (const e of statusAdds) {
      const label = e.raw.label.name;
      activeStatuses.add(label);

      const isTransition = fromStatus !== null && label !== fromStatus;
      if (isTransition) {
        if (label === AWAITING_ANSWER) {
          parkedFrom = fromStatus;
          // legal — any in-flight stage may park.
        } else if (fromStatus === AWAITING_ANSWER) {
          if (parkedFrom !== null && parkedFrom !== undefined && label !== parkedFrom) {
            findings.push({
              kind: 'illegal_transition',
              id: e.raw.id,
              createdAt: e.raw.created_at,
              from: fromStatus,
              to: label,
              expected: parkedFrom,
            });
          }
          // parkedFrom unknown -> nothing to compare against, not flagged.
        } else {
          const legal = ALLOWED_TRANSITIONS[fromStatus] || [];
          if (!legal.includes(label)) {
            findings.push({
              kind: 'illegal_transition',
              id: e.raw.id,
              createdAt: e.raw.created_at,
              from: fromStatus,
              to: label,
            });
          }
        }
      } else if (fromStatus === null && label === AWAITING_ANSWER) {
        // First-ever label is a park with no prior stage to record.
        parkedFrom = null;
      }

      currentStatus = label;
    }

    if (statusAdds.length === 0 && statusRemoves.length > 0) {
      // A status was removed with nothing added in the same action: the
      // terminal step (closing), legal from wherever the route ends.
      currentStatus = null;
    }

    if (activeStatuses.size > 1) {
      findings.push({
        kind: 'overlap',
        createdAt: group.key,
        labels: Array.from(activeStatuses),
      });
    }

    if (handoffRemoves.length > 0 && statusAdds.length === 0 && statusRemoves.length === 0) {
      for (const e of handoffRemoves) {
        findings.push({
          kind: 'handoff_without_advance',
          id: e.raw.id,
          createdAt: e.raw.created_at,
          label: e.raw.label.name,
        });
      }
    }
  }

  return findings;
}

function formatFinding(f) {
  switch (f.kind) {
    case 'unclassifiable':
      return [
        'unclassifiable',
        f.id,
        f.createdAt,
        `action=${f.action} — label came back null (deleted/renamed label; field-notes.md §1) — cannot tell if this was a status::*/handoff::done event`,
      ].join('\t');
    case 'illegal_transition':
      return [
        'illegal_transition',
        f.id,
        f.createdAt,
        f.expected !== undefined
          ? `${f.from} -> ${f.to} (resume from status::awaiting-answer expected ${f.expected})`
          : `${f.from} -> ${f.to} not in this script's ALLOWED_TRANSITIONS table`,
      ].join('\t');
    case 'overlap':
      return [
        'overlap',
        '',
        f.createdAt,
        `Task carried ${f.labels.length} status::* labels at once: ${f.labels.join(', ')}`,
      ].join('\t');
    case 'handoff_without_advance':
      return [
        'handoff_without_advance',
        f.id,
        f.createdAt,
        `${f.label} removed with no status::* label event (add or remove) in the same action`,
      ].join('\t');
    default:
      return `unknown-finding-kind\t\t\t${JSON.stringify(f)}`;
  }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  const fileArg = argv[0];
  const raw = readInput(fileArg);

  let events;
  try {
    events = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`ERROR: input is not valid JSON: ${e.message}\n`);
    process.exit(1);
  }
  if (!Array.isArray(events)) {
    process.stderr.write(
      'ERROR: input is not a JSON array of resource_label_events (the shape GET projects/:id/issues/:iid/resource_label_events returns)\n',
    );
    process.exit(1);
  }

  const findings = checkTransitions(events);

  if (findings.length === 0) {
    process.stdout.write(`OK: no illegal status::* transitions, no overlapping status::* labels, no unadvanced handoff::done/handoff::answered removals (${events.length} event(s) scanned)\n`);
    return;
  }

  for (const f of findings) {
    process.stdout.write(`FOUND: ${formatFinding(f)}\n`);
  }
  process.stderr.write(`ERROR: ${findings.length} finding(s) — see FOUND lines above\n`);
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = { checkTransitions, ALLOWED_TRANSITIONS };

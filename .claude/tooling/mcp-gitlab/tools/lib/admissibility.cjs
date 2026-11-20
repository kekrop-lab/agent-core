// VENDORED from agent-core@v2.35.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/admissibility.cjs — the "may this Task be started?" gate
 * (agent-core Task #704, child of Issue #701), called by `status-transition.cjs`
 * as its own small, separately named step so a sibling pre-dispatch check
 * (the rework-cap one) composes next to it rather than into it.
 *
 * THE RULE (previously prose in workflow.md §11, now carried by this code):
 * a Task is admissible when every BARE-IID dependency in its `depends-on` is
 * closed and it does not carry `blocked`. A Task naming an OPAQUE reference
 * (`kind: 'external'`) is judged by the label alone — this module never makes
 * a cross-project call and never resolves an opaque reference, so `blocked`
 * is the only signal that can exist for that half.
 *
 * WHEN IT APPLIES — a Task's FIRST move into a dispatchable stage, i.e.
 * leaving one of PRE_START_STATUSES (`status::planning` / `status::ready`;
 * `status::backlog` has no edge into a dispatchable stage at all). Later
 * stage moves of an already-started Task (impl -> review, review -> impl
 * rework, ...) are deliberately NOT gated: the work is already under way, a
 * dependency that reopened or a `blocked` label added mid-flight is a
 * decision for the Architect and the user, not a reason for a rework hand-
 * back to refuse and strand a branch with a live MR. A resume out of the park
 * is not gated either: a Task parked before it started resumes to
 * `status::ready` (not dispatchable), and one resuming into a dispatchable
 * stage was started already.
 *
 * ONE READER FOR depends-on: the parsed value comes from
 * `work-items.cjs`'s `shapeWorkItem(node).dependsOn` — the same reader
 * `work_item_get` returns — never a second parser here. An unparseable
 * (`legacy-prose`) or absent value is refused, naming it: the contract is
 * HALT-and-ask, never a guess. Dependency states are one REST lookup per
 * bare iid through `work-items.cjs`'s `checkInternalDependsOnState` (REST
 * vocabulary "opened"/"closed" — never compared against GraphQL's
 * OPEN/CLOSED, which is what the Task's own `node.state` carries).
 */

'use strict';

const policy = require('../../policy.cjs');
const wi = require('../../work-items.cjs');

// The statuses a Task is in BEFORE any dispatch has happened and from which
// the graph has an edge into a dispatchable stage (check-status-transitions'
// ALLOWED_TRANSITIONS: planning -> tests/impl, ready -> tests/impl).
const PRE_START_STATUSES = ['status::planning', 'status::ready'];

/** True when this move is a Task's first entry into a dispatchable stage — the only move the gate applies to. */
function appliesTo({ itemType, from, to }) {
  return itemType === 'task' && policy.isDispatchableTaskStatus(itemType, to) && PRE_START_STATUSES.includes(from);
}

/**
 * Pure decision. `dependsOn` is the parsed `{format, entries, raw}`;
 * `unresolved` the bare-iid entries GitLab 404'd; `details` the per-iid
 * `{link, state, title}` of the resolved ones (REST state vocabulary).
 * Returns `{ok:true}` or `{ok:false, rule:'admissibility', reason, ...}`.
 */
function evaluate({ iid, labels, dependsOn, unresolved, details }) {
  const problems = [];
  const list = Array.isArray(labels) ? labels : [];
  const carriesBlocked = list.includes(policy.BLOCKED_LABEL);
  const openDependencies = (details || []).filter((d) => d.state !== 'closed');
  const unresolvedDependencies = unresolved || [];
  const unreadable = !dependsOn || !Array.isArray(dependsOn.entries);
  const opaque = !unreadable ? dependsOn.entries.filter((e) => e && e.kind === 'external') : [];

  if (unreadable) {
    const fmt = dependsOn ? dependsOn.format : 'absent';
    problems.push(
      fmt === 'absent'
        ? 'it carries no depends-on at all (an explicit empty list is the way to say "depends on nothing")'
        : `its depends-on cannot be parsed (${JSON.stringify(dependsOn.raw)})`,
    );
  }
  if (openDependencies.length > 0) {
    problems.push(
      'open dependencies: ' + openDependencies.map((d) => `#${d.link} "${d.title}" (${d.state})`).join('; '),
    );
  }
  if (unresolvedDependencies.length > 0) {
    problems.push(
      'dependencies that do not exist on this project: ' + unresolvedDependencies.map((e) => `#${e.link}`).join(', '),
    );
  }
  if (carriesBlocked) {
    problems.push(
      opaque.length > 0
        ? `it carries "blocked" and names an opaque reference (${opaque.map((e) => e.link).join(', ')}), which only the label can judge`
        : 'it carries "blocked"',
    );
  }
  if (problems.length === 0) return { ok: true, rule: 'admissibility' };

  return {
    ok: false,
    rule: 'admissibility',
    reason:
      `Task #${iid} cannot be started: ${problems.join('; ')}. Wait for the dependencies to close, or have the ` +
      'user decide to drop the dependency (work_item_update with the new dependsOn); clear a stale "blocked" ' +
      'with item_unblock once every dependency is resolved; fix the depends-on field before retrying when it ' +
      'is unreadable (workflow.md §7).',
    iid,
    openDependencies,
    unresolvedDependencies,
    blocked: carriesBlocked,
    dependsOnFormat: dependsOn ? dependsOn.format : 'absent',
  };
}

/**
 * The gate itself: reads the already-fetched work-item `node` (never a
 * second GraphQL read), looks up each bare-iid dependency's state, decides.
 * An opaque reference triggers no lookup at all.
 */
async function check(client, projectId, iid, node) {
  const shaped = wi.shapeWorkItem(node);
  const dependsOn = shaped.dependsOn;
  let unresolved = [];
  let details = [];
  if (dependsOn && Array.isArray(dependsOn.entries)) {
    const state = await wi.checkInternalDependsOnState(client, projectId, dependsOn.entries);
    unresolved = state.unresolved;
    details = state.details;
  }
  const labels = [];
  if (shaped.labels.blocked) labels.push(policy.BLOCKED_LABEL);
  return evaluate({ iid, labels, dependsOn, unresolved, details });
}

module.exports = { PRE_START_STATUSES, appliesTo, evaluate, check };

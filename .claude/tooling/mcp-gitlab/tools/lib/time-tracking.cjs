// VENDORED from agent-core@v2.48.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/time-tracking.cjs — the one shared reader/writer behind the two
 * Architect-only time-tracking tools `time_tracking_get` and
 * `time_tracking_correct` (agent-core Task #675, child of Issue #671, Ask
 * item 2). Not itself a tool module (it lives under lib/ so server.cjs's
 * auto-discovery never tries to register it).
 *
 * WHY THIS EXISTS. Before this, no tool in the family could read what a
 * Task had been billed or correct it: a consumer Architect tried a `/spend
 * -Xh` quick action through `comment_post`, could not tell whether anything
 * landed, and the Task kept ~40 h of phantom time (Issue #671).
 *
 * MEASURED, NOT ASSUMED — which GitLab API this CE instance actually
 * supports for individual timelogs (GitLab 19.2.0 CE). PROVENANCE, recorded
 * plainly: at the time no MCP tool or declared script could list/delete a
 * timelog or send a signed add_spent_time, so the measurement was made by
 * hand-composed one-off GraphQL/REST calls (a scratch script over this
 * repo's own gitlab.cjs client under the Coder role's own Developer PAT,
 * against Task #675 only; every probe write was deleted again and the Task
 * ended at total 0). That is a ONE-OFF DEVIATION from the channel rule
 * (an operation neither the MCP nor a declared script covers is an
 * escalation), accepted by the Architect for this measurement only — NOT a
 * procedure to repeat. Any future measurement of this kind goes through the
 * Architect, or through time_tracking_get / time_tracking_correct, which now
 * cover exactly these operations. Findings:
 *   - REST: `GET .../issues/:iid/time_stats` works (estimate + total only —
 *     no per-entry data); `GET .../issues/:iid/timelogs` and `.../spent_time`
 *     are both HTTP 404. REST has NO list-timelogs and NO delete-timelog
 *     endpoint at all. REST `POST .../add_spent_time` accepts a SIGNED
 *     `duration` ("60s", "-30s"): a negative value is stored as a NEGATIVE
 *     timelog entry (timeSpent: -30), and is refused with HTTP 400 "Time to
 *     subtract exceeds the total time spent" when it would take the total
 *     below zero. A bare unitless number is hours, so this module always
 *     sends an explicit "s" suffix.
 *   - GraphQL: `Issue.timelogs(first/after)` -> `TimelogConnection { count,
 *     totalSpentTime, pageInfo, nodes }`, each `Timelog { id (gid), timeSpent
 *     (Int seconds, negative for a subtraction), spentAt, summary, user {
 *     username }, note { id } }`; `Issue.timeEstimate`/`totalTimeSpent` are
 *     Int seconds. `project(fullPath){ issue(iid) }` resolves a Task too
 *     (GraphQL's Issue type covers every work item type stored in the
 *     issues table). Mutation `timelogDelete(input:{id})` works for the
 *     entry's own author and for a Maintainer (the node's own
 *     `userPermissions.adminTimelog` says which) and returns `{errors,
 *     timelog}`; deleting an unknown id is a GraphQL-level "does not exist
 *     or you don't have permission" error, not a payload `errors` entry.
 *     Mutation `timelogCreate(input:{issuableId,timeSpent,...})` EXISTS but
 *     REFUSES a negative amount ("Time spent must start with a number.") —
 *     which is why a signed ADJUSTMENT goes through REST add_spent_time, not
 *     GraphQL, even though list and delete are GraphQL-only.
 * So: list + delete = GraphQL; signed adjust = REST add_spent_time; every
 * read (before and after) = one GraphQL query, TIME_TRACKING_QUERY below.
 *
 * THE QUERY TEXT IS THE SINGLE SOURCE — scripts/contract-check.cjs's
 * `graphql-time-tracking` contract point reads this exact backtick constant
 * off this file's own source (extractBacktickConst), never a second
 * hand-typed copy of the same live query.
 *
 * READ-BACK IS THE ONLY SUCCESS CRITERION. `verifyDelete`/`verifyAdjust`
 * compare a second, independent read against what the write was supposed to
 * change; the write response's own status/payload is never trusted alone.
 * A disagreement is thrown as GitlabVerificationError (asToolResult turns it
 * into a normal refused result carrying before/after).
 */

'use strict';

const gitlab = require('../../gitlab.cjs');

// Cap on the pagination walk: a Task with more than PAGE_SIZE * MAX_PAGES
// timelogs is refused loudly rather than silently truncated — a truncated
// list would make the read-back arithmetic below lie.
// Must equal the literal `first: 100` in TIME_TRACKING_QUERY below (that text is read verbatim by
// scripts/contract-check.cjs, so it cannot interpolate this constant).
const PAGE_SIZE = 100;
const MAX_PAGES = 20;

const TIME_TRACKING_QUERY = `
  query($fullPath: ID!, $iid: String!, $after: String) {
    project(fullPath: $fullPath) {
      issue(iid: $iid) {
        id
        iid
        timeEstimate
        totalTimeSpent
        timelogs(first: 100, after: $after) {
          count
          totalSpentTime
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            id
            timeSpent
            spentAt
            summary
            user {
              username
            }
            note {
              id
            }
          }
        }
      }
    }
  }
`;

const TIMELOG_DELETE_MUTATION = `
  mutation($id: TimelogID!) {
    timelogDelete(input: { id: $id }) {
      errors
      timelog {
        id
        timeSpent
      }
    }
  }
`;

const TIMELOG_GID_PREFIX = 'gid://gitlab/Timelog/';

/** "gid://gitlab/Timelog/2048" -> 2048 (null when the gid is not a Timelog gid). */
function numericTimelogId(gid) {
  if (typeof gid !== 'string' || !gid.startsWith(TIMELOG_GID_PREFIX)) return null;
  const n = Number(gid.slice(TIMELOG_GID_PREFIX.length));
  return Number.isInteger(n) && n > 0 ? n : null;
}

function shapeTimelog(n) {
  return {
    id: numericTimelogId(n && n.id),
    gid: n && n.id,
    username: n && n.user ? n.user.username : null,
    seconds: n && n.timeSpent,
    spentAt: n && n.spentAt,
    summary: n && n.summary !== undefined ? n.summary : null,
    noteId: n && n.note ? n.note.id : null,
  };
}

/**
 * Reads the Task's time_stats (estimate, total) and EVERY timelog entry,
 * walking the cursor pagination to the end. Returns null when GraphQL cannot
 * resolve the Task at all (a real refusal case for the caller, never "no
 * time"). Throws on transport/GraphQL errors and on exceeding the page cap.
 */
async function fetchTimeTracking({ client, projectFullPath, taskIid }) {
  let after = null;
  let head = null;
  const nodes = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await client.graphql({
      query: TIME_TRACKING_QUERY,
      variables: { fullPath: projectFullPath, iid: String(taskIid), after },
    });
    const issue = res && res.data && res.data.project && res.data.project.issue;
    if (!issue) return null;
    const conn = issue.timelogs || { nodes: [], pageInfo: { hasNextPage: false } };
    if (page === 0) head = issue;
    for (const n of conn.nodes || []) nodes.push(n);
    if (!conn.pageInfo || !conn.pageInfo.hasNextPage) {
      return {
        taskIid: Number(issue.iid),
        issueGid: head.id,
        timeEstimateSeconds: head.timeEstimate,
        totalSpentSeconds: issue.totalTimeSpent,
        timelogCount: nodes.length,
        timelogs: nodes.map(shapeTimelog),
      };
    }
    after = conn.pageInfo.endCursor;
  }
  throw new gitlab.GitlabRequestError(
    `Task #${taskIid} has more than ${PAGE_SIZE * MAX_PAGES} timelog entries — refusing to read a truncated list, ` +
      'which would make every before/after total comparison unreliable',
  );
}

function totals(t) {
  return { totalSpentSeconds: t.totalSpentSeconds, timelogCount: t.timelogCount };
}

function verificationError(message, before, after, expected) {
  return new gitlab.GitlabVerificationError(
    `${message} before=${JSON.stringify(totals(before))}, after=${JSON.stringify(totals(after))} — refusing to ` +
      "report success from the write request's own status alone.",
    { expected: JSON.stringify(expected), actual: JSON.stringify(totals(after)) },
  );
}

/**
 * Compares the after-delete read against the before-delete read: the named
 * entry must be gone, the count must drop by exactly one, the total by
 * exactly that entry's seconds, and no OTHER entry may have changed
 * membership. Returns normally on a match, throws GitlabVerificationError
 * otherwise.
 */
function verifyDelete(before, after, removed) {
  const expectedTotal = before.totalSpentSeconds - removed.seconds;
  const expectedCount = before.timelogCount - 1;
  const expected = { totalSpentSeconds: expectedTotal, timelogCount: expectedCount };
  if (after.timelogs.some((t) => t.gid === removed.gid)) {
    throw verificationError(`timelog ${removed.id} is still present after timelogDelete.`, before, after, expected);
  }
  if (after.totalSpentSeconds !== expectedTotal || after.timelogCount !== expectedCount) {
    throw verificationError(
      `timelog ${removed.id} is gone but the totals do not show exactly its removal ` +
        `(expected total ${expectedTotal}s and ${expectedCount} entries).`,
      before,
      after,
      expected,
    );
  }
}

/**
 * Compares the after-adjust read against the before-adjust read: exactly one
 * new entry (id absent from `before`) carrying exactly the signed seconds
 * (and the summary, when one was sent), the count up by one, the total moved
 * by exactly `seconds`. Returns the new entry, or throws
 * GitlabVerificationError.
 */
function verifyAdjust(before, after, seconds, summary) {
  const expected = { totalSpentSeconds: before.totalSpentSeconds + seconds, timelogCount: before.timelogCount + 1 };
  const knownGids = new Set(before.timelogs.map((t) => t.gid));
  const added = after.timelogs.filter((t) => !knownGids.has(t.gid));
  if (added.length !== 1) {
    throw verificationError(
      `expected exactly one new timelog entry after the adjustment, found ${added.length}.`,
      before,
      after,
      expected,
    );
  }
  const entry = added[0];
  if (entry.seconds !== seconds || (summary !== undefined && entry.summary !== summary)) {
    throw verificationError(
      `the new timelog entry ${entry.id} does not carry what was sent (sent ${seconds}s` +
        `${summary !== undefined ? ` with summary ${JSON.stringify(summary)}` : ''}, stored ${entry.seconds}s with ` +
        `summary ${JSON.stringify(entry.summary)}).`,
      before,
      after,
      expected,
    );
  }
  if (after.totalSpentSeconds !== expected.totalSpentSeconds || after.timelogCount !== expected.timelogCount) {
    throw verificationError(
      `the new entry landed but the totals do not show exactly the requested change ` +
        `(expected total ${expected.totalSpentSeconds}s and ${expected.timelogCount} entries).`,
      before,
      after,
      expected,
    );
  }
  return entry;
}

module.exports = {
  TIME_TRACKING_QUERY,
  TIMELOG_DELETE_MUTATION,
  TIMELOG_GID_PREFIX,
  numericTimelogId,
  fetchTimeTracking,
  verifyDelete,
  verifyAdjust,
  totals,
};

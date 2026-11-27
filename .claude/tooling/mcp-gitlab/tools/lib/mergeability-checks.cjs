// VENDORED from agent-core@v2.39.2 — do not edit here; open a task in agent-core
/*
 * tools/lib/mergeability-checks.cjs — the HOST'S OWN mergeability-check list
 * (agent-core Task #630, child of Issue #628; the shape measured live by
 * Task #629, recorded on Issue #628's own comment thread). `mr_merge_checks`
 * folds this into its own output as a distinct, clearly-labelled section
 * (this file's own header, and mr-merge-checks.cjs's own): it is a SECOND,
 * INDEPENDENT authority from this project's own methodology legs
 * (tools/lib/merge-gate.cjs) — GitLab's own merge-gate opinion, not ours —
 * and the two are never merged indistinguishably into one list.
 *
 * MEASURED, NOT GUESSED (#629's own comment on Issue #628):
 *   - `MergeRequest.mergeabilityChecks: [MergeRequestMergeabilityCheck!]!`
 *     on GraphQL — REST has no equivalent (a deep, nested-object scan of the
 *     single-MR REST response found only the already-known scalar fields
 *     `merge_status`/`detailed_merge_status` and, one level deeper,
 *     `user.can_merge` — never a per-check list).
 *   - Each entry: `{ identifier: MergeabilityCheckIdentifier!, status:
 *     MergeabilityCheckStatus! }`.
 *   - Identifiers are UPPER_SNAKE_CASE (`CI_MUST_PASS`, `DRAFT_STATUS`,
 *     `CONFLICT`, `MERGE_TIME`, `NEED_REBASE`, ... — 18 values measured on
 *     this instance) — the planning-time hypothesis (`ci_must_pass`, lower
 *     snake case, per GitLab's own developer docs) was wrong in exactly this
 *     detail, the same class of REST/GraphQL vocabulary mismatch #286 found
 *     before. This module never case-normalizes an identifier on the way in
 *     — doing so would hide the next such mismatch instead of surfacing it.
 *   - Statuses: `SUCCESS`, `CHECKING`, `FAILED`, `INACTIVE`, `WARNING` — a
 *     CLOSED, 5-value vocabulary, unlike the open-ended identifier set
 *     above. `INACTIVE` is the host's OWN not-applicable representation
 *     ("disabled via settings" — confirmed live on `MERGE_TIME`/
 *     `NEED_REBASE`). `CHECKING` means the host has not finished deciding —
 *     not a pass, not (yet) a fail. Neither is ever collapsed into our own
 *     tri-state vocabulary (pass/fail/not-applicable): this module renders
 *     every entry VERBATIM — identifier and status exactly as GitLab
 *     returned them — the caller decides what, if anything, each status
 *     means for its own purposes.
 *
 * READ-ONLY. This module issues exactly one GraphQL query and mutates
 * nothing — the only tool that calls it, mr_merge_checks, is a dry run by
 * construction (workflow_overrides.md §6's own read-only diagnostic
 * doctrine).
 *
 * THE QUERY TEXT IS THE SINGLE SOURCE — scripts/contract-check.cjs's own
 * `graphql-mergeability-checks` contract point reads this exact backtick
 * constant off this file's own source (via extractBacktickConst, the same
 * discipline WORK_ITEM_QUERY already uses out of work-items.cjs), never a
 * second, independently hand-typed copy of the same live query — the
 * "two copies of one live query" drift agent-core Task #629's own comment on
 * Issue #628 names as exactly the class of defect this repository has
 * already paid for more than once.
 */

'use strict';

const MERGEABILITY_CHECKS_QUERY = `
  query($fullPath: ID!, $iid: String!) {
    project(fullPath: $fullPath) {
      mergeRequest(iid: $iid) {
        mergeabilityChecks {
          identifier
          status
        }
      }
    }
  }
`;

/**
 * Runs MERGEABILITY_CHECKS_QUERY against `client` (a gitlab.cjs client,
 * `.graphql({query, variables})`) for the MR named by `projectFullPath`
 * (this project's own config `projectPath`, never the numeric project id —
 * GraphQL's own `fullPath` argument) and `mrIid`. Returns the raw entries
 * array — `[{identifier, status}, ...]`, each field exactly as GitLab
 * returned it, never reshaped — or `null` when GraphQL could not resolve the
 * MR at all (a real refusal case for the caller to report, not silently
 * treated as "no checks"). Propagates any transport/GraphQL error
 * (gitlab.cjs's own `graphqlRequest` already throws a GitlabRequestError on
 * either) — the caller decides how to surface that.
 */
async function fetchMergeabilityChecks({ client, projectFullPath, mrIid }) {
  const res = await client.graphql({
    query: MERGEABILITY_CHECKS_QUERY,
    variables: { fullPath: projectFullPath, iid: String(mrIid) },
  });
  const mr = res && res.data && res.data.project && res.data.project.mergeRequest;
  if (!mr) return null;
  const checks = Array.isArray(mr.mergeabilityChecks) ? mr.mergeabilityChecks : [];
  return checks.map((c) => ({ identifier: c && c.identifier, status: c && c.status }));
}

module.exports = {
  MERGEABILITY_CHECKS_QUERY,
  fetchMergeabilityChecks,
};

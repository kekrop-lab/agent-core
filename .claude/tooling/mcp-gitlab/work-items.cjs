#!/usr/bin/env node
// VENDORED from agent-core@v2.54.0 — do not edit here; open a task in agent-core
/*
 * mcp-gitlab/work-items.cjs — the GraphQL/REST plumbing shared by the five
 * work-item tools (#252, child of the mcp-gitlab server Issue #248):
 * work_item_create, work_item_update, work_item_get, work_item_children,
 * work_item_list. Not a tool module itself — lives OUTSIDE tools/, a
 * sibling of gitlab.cjs/policy.cjs/labels.cjs, exactly where a shared,
 * non-tool module belongs (server.cjs auto-discovers every `*.cjs` file
 * directly inside tools/ and would fail startup on a bare helper file
 * dropped there — context.cjs's own header comment gives the full
 * reasoning, not repeated here).
 *
 * WHY GraphQL for creation and hierarchy, REST for everything else
 * — "Tasks are GraphQL-only. The REST issues API cannot
 * create or move a work item of type Task." Once created, a Task (like an
 * Issue) is addressable via REST `projects/:id/issues/<iid>` for
 * everything else — title, description, labels, milestone — so this module
 * uses REST for those, and reserves GraphQL for exactly the two operations
 * REST cannot do: creating a work item of an arbitrary type, and reading or
 * changing its hierarchy (parent/children) widget. This keeps the GraphQL
 * surface this module depends on as small as the methodology actually
 * requires, rather than re-deriving every field through the newer,
 * less-stable API for its own sake.
 *
 * Work-item type ids and this project's own GraphQL "full path" (its
 * namespace/project path, required by `workItemCreate`'s `namespacePath`
 * input, which is NOT the same as the numeric project id every other
 * tool module in this family uses) are queried once and cached for the
 * life of this process (server.cjs's own header sanctions this: "a future
 * GitLab-specific tool module MAY cache something scoped to its own
 * process lifetime, e.g. a work-item type id looked up once per run") —
 * never hardcoded, and never re-fetched on every call.
 *
 * DERIVED, NOT DUPLICATED — every business rule (work-item type enum,
 * kind:: enum, entry-status graphs, the depends-on schema, the two-part
 * description schema, the structural label-set rule) lives once, in
 * `policy.cjs`, and is required here rather than re-implemented. This
 * module's own job is strictly "how the validated shape reaches GitLab and
 * comes back", not "what shape is valid" — the same division gitlab.cjs
 * (HOW) and policy.cjs (WHAT) already establish for the rest of this tool
 * family.
 */

'use strict';

const policy = require('./policy.cjs');
const { GitlabRequestError, restPaginated } = require('./gitlab.cjs');

// ---------------------------------------------------------------------------
// Small refusal-shape helpers — same two-shape convention every validator in
// this family uses (never a bare boolean).
// ---------------------------------------------------------------------------

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

// ---------------------------------------------------------------------------
// GraphQL's WorkItemState enum ("OPEN"/"CLOSED") vs. REST's own issue state
// ("opened"/"closed") — two different vocabularies for the same fact (#286).
// EVERY `state` field this module reads via GraphQL — a work item's own
// top-level `state` (WORK_ITEM_QUERY above) and the hierarchy widget's
// `children[].state` alike — carries the GraphQL vocabulary, never the REST
// one. Comparing either directly against a REST-shaped literal ('opened'/
// 'closed') silently disagrees with real GitLab every time: three call
// sites did exactly that (item_close, item_reopen, work_item_list's
// parent-scoped state filter) and a test fixture agreed with the bug rather
// than with GitLab, which is why none of them caught it. Every GraphQL
// state comparison in this tool family goes through these two names —
// never a bare 'opened'/'closed'/'OPEN'/'CLOSED' string literal compared
// against a GraphQL-sourced field again.
// ---------------------------------------------------------------------------

const GRAPHQL_STATE_OPEN = 'OPEN';
const GRAPHQL_STATE_CLOSED = 'CLOSED';

/**
 * Maps a REST-vocabulary state filter value ("opened"/"closed" — the
 * vocabulary every tool's own input schema documents to its caller) onto
 * the GraphQL vocabulary a GraphQL-sourced `state` field actually carries,
 * so the two can be compared. Returns null for anything else (including
 * empty/absent) — the caller decides how to treat that itself, this never
 * guesses.
 */
function graphqlStateFromRestFilter(restState) {
  if (restState === 'opened') return GRAPHQL_STATE_OPEN;
  if (restState === 'closed') return GRAPHQL_STATE_CLOSED;
  return null;
}

// ---------------------------------------------------------------------------
// Per-process caches — full path and work-item type ids are per-instance
// facts that never change within one server run (see file header).
// ---------------------------------------------------------------------------

const fullPathCache = new Map();
const typeIdCache = new Map();

/** Resets both per-process caches — test-only hook, never called by a tool handler. */
function resetCachesForTest() {
  fullPathCache.clear();
  typeIdCache.clear();
}

/** Resolves and caches this project's own GraphQL "full path" (namespace/project), from its numeric id. */
async function fetchProjectFullPath(client, projectId) {
  if (fullPathCache.has(projectId)) return fullPathCache.get(projectId);
  const res = await client.rest({ method: 'GET', path: `/projects/${projectId}` });
  // New field read here? scripts/contract-check.cjs's violationsForRest* /
  // violationsForWorkItems* must be re-derived (see that file's own
  // header) — #294 rework r2 (this read is a subset of rest-project's own
  // checked fields).
  const fullPath = res.json && res.json.path_with_namespace;
  if (typeof fullPath !== 'string' || fullPath.trim() === '') {
    throw new Error(`mcp-gitlab/work-items: could not resolve a GraphQL full path for project id ${projectId}`);
  }
  fullPathCache.set(projectId, fullPath);
  return fullPath;
}

const WORK_ITEM_TYPE_IDS_QUERY = `
query WorkItemTypeIds($fullPath: ID!) {
  project(fullPath: $fullPath) {
    workItemTypes {
      nodes { id name }
    }
  }
}`;

/** Resolves and caches {Issue: <gid>, Task: <gid>} for `fullPath` — queried per instance, never hardcoded (#252's own Scope line). */
async function fetchWorkItemTypeIds(client, fullPath) {
  if (typeIdCache.has(fullPath)) return typeIdCache.get(fullPath);
  const res = await client.graphql({ query: WORK_ITEM_TYPE_IDS_QUERY, variables: { fullPath } });
  // New field read here? scripts/contract-check.cjs's violationsForRest* /
  // violationsForWorkItems* must be re-derived (see that file's own header) —
  // #289 rework r3, line 181.
  const nodes = (res.data && res.data.project && res.data.project.workItemTypes && res.data.project.workItemTypes.nodes) || [];
  const map = {};
  for (const n of nodes) {
    if (n && typeof n.name === 'string') map[n.name] = n.id;
  }
  for (const wanted of policy.WORK_ITEM_TYPES) {
    if (!map[wanted]) {
      throw new Error(`mcp-gitlab/work-items: GitLab reported no work-item type id for "${wanted}" on project "${fullPath}"`);
    }
  }
  typeIdCache.set(fullPath, map);
  return map;
}

// ---------------------------------------------------------------------------
// Reading — one GraphQL query shared by get/children/create's own parent
// validation/list's own parent filter. Widgets come back as a flat array of
// objects, one per matched inline fragment; each widget's OWN fields are
// unique across the four requested here, so presence of a field identifies
// which widget it came from — no __typename discriminator needed.
// ---------------------------------------------------------------------------

const WORK_ITEM_QUERY = `
query WorkItemByIid($fullPath: ID!, $iids: [String!]) {
  project(fullPath: $fullPath) {
    workItems(iids: $iids) {
      nodes {
        id
        iid
        title
        state
        workItemType { name }
        widgets {
          ... on WorkItemWidgetDescription { description }
          ... on WorkItemWidgetLabels { labels { nodes { title } } }
          ... on WorkItemWidgetMilestone { milestone { id iid title state } }
          ... on WorkItemWidgetHierarchy {
            parent { id iid title workItemType { name } }
            children { nodes { id iid title state workItemType { name } } }
          }
          ... on WorkItemWidgetAssignees { assignees { nodes { id username } } }
        }
      }
    }
  }
}`;

/** Fetches one work item's raw GraphQL node by iid, or null when GitLab has none by that iid. */
async function fetchWorkItemNodeByIid(client, fullPath, iid) {
  const res = await client.graphql({ query: WORK_ITEM_QUERY, variables: { fullPath, iids: [String(iid)] } });
  const nodes = (res.data && res.data.project && res.data.project.workItems && res.data.project.workItems.nodes) || [];
  return nodes[0] || null;
}

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #289 rework r3, line 181.
/** Pulls description/labels/milestone/hierarchy/assignees out of a raw node's flat `widgets` array (see query comment above). */
function parseWidgets(node) {
  const widgets = Array.isArray(node.widgets) ? node.widgets : [];
  let description = null;
  let labelTitles = [];
  let milestone = null;
  let parent = null;
  let children = null;
  let assignees = null;
  for (const w of widgets) {
    if (!w || typeof w !== 'object') continue;
    if (Object.prototype.hasOwnProperty.call(w, 'description')) description = w.description;
    if (w.labels && Array.isArray(w.labels.nodes)) labelTitles = w.labels.nodes.map((l) => l.title);
    if (Object.prototype.hasOwnProperty.call(w, 'milestone')) milestone = w.milestone;
    if (Object.prototype.hasOwnProperty.call(w, 'parent') || Object.prototype.hasOwnProperty.call(w, 'children')) {
      parent = w.parent || null;
      children = w.children && Array.isArray(w.children.nodes) ? w.children.nodes : [];
    }
    if (Object.prototype.hasOwnProperty.call(w, 'assignees')) {
      assignees = w.assignees && Array.isArray(w.assignees.nodes) ? w.assignees.nodes : [];
    }
  }
  return { description, labelTitles, milestone, parent, children, assignees };
}

const REPO_LABEL_RE = /^repo::/;
const KIND_LABEL_RE = /^kind::/;
const STATUS_LABEL_RE = /^status::/;
const ISSUE_STATUS_LABEL_RE = /^issue::/;

/** Splits a flat label-title list into the families a read returns separately (#252's own Scope line: "labels split by family"). */
function splitLabels(itemType, labelTitles) {
  const list = Array.isArray(labelTitles) ? labelTitles : [];
  const statusRe = itemType === 'Task' ? STATUS_LABEL_RE : ISSUE_STATUS_LABEL_RE;
  const kind = list.find((l) => KIND_LABEL_RE.test(l)) || null;
  const status = list.find((l) => statusRe.test(l)) || null;
  const repo = list.find((l) => REPO_LABEL_RE.test(l)) || null;
  const blocked = list.includes(policy.BLOCKED_LABEL);
  const others = list.filter((l) => l !== kind && l !== status && l !== repo && l !== policy.BLOCKED_LABEL);
  return { kind, status, repo, blocked, others };
}

/** Extracts the trailing numeric id out of a GraphQL gid string, e.g. "gid://gitlab/Milestone/136" -> 136. */
function idFromGid(gid) {
  if (typeof gid !== 'string') return null;
  const m = /\/(\d+)$/.exec(gid);
  return m ? Number(m[1]) : null;
}

/**
 * Shapes one raw GraphQL node into the parsed structure every read tool
 * returns (#252's own Scope line: "return parsed structure: description
 * split into its two parts, depends-on as an array, labels split by
 * family, parent, milestone. Children come from the hierarchy widget").
 *
 * Read is PERMANENTLY tolerant of the pre-#263 legacy description shapes —
 * not a migration bridge to be deleted later (#263's own Task text) — via
 * `policy.parseDescriptionLegacyTolerant`, never the strict
 * `policy.parseDescription`. `description` never claims a language-header
 * split it did not actually find (`description.noLanguageBlock` says so
 * explicitly rather than silently defaulting to "en" as if that were
 * known); `description.legacy` is `dependsOn.format !== 'new'`.
 * `dependsOn` is no longer a bare array: it is `{format, entries, raw}`,
 * where `format` is one of `'new'` (the fenced kekrop-depends-on/1 block,
 * `entries` fully validated), `'legacy-list'` / `'legacy-none'` (a
 * parseable pre-#263 line — bare-iid entries carry `kind:'unresolved'`,
 * since resolving task-vs-issue needs a live lookup this offline function
 * never makes), `'legacy-prose'` (a `depends-on:` value found but not
 * mechanically parseable — `entries: null`), or `'absent'` (no depends-on
 * text anywhere at all — also `entries: null`, and DELIBERATELY never the
 * same value `legacy-none`'s genuine `entries: []` reports: "absent and
 * empty are different facts", this Task's own spine). `description` is
 * `null` only when GitLab's own description field was not a string at all
 * (defensive — not observed on a real item).
 *
 * `assignee` (agent-core Task #582) is the current assignee, or explicit
 * `null` when the item genuinely has none — never omitted, so "unassigned"
 * and "not read" are never conflated. GitLab CE carries at most one
 * assignee (`tools/lib/assignee.cjs`'s own "CE HAS EXACTLY ONE ASSIGNEE"
 * note); this reads the first entry of the widget's own `assignees` list
 * rather than exposing a raw array, mirroring that same modelling choice on
 * the read side.
 */
function shapeWorkItem(node) {
  const type = node.workItemType && node.workItemType.name;
  const { description, labelTitles, milestone, parent, children, assignees } = parseWidgets(node);
  const descParts = typeof description === 'string' ? policy.parseDescriptionLegacyTolerant(description) : null;
  // The Facts field (MCP-WI-17) belongs to Tasks only: an Issue's shape carries no `facts` key at all. For a Task it
  // is null when absent and [] when explicitly empty; an unreadable stored block is null plus a `factsError`.
  const factsShape = {};
  if (type === 'Task') {
    factsShape.facts = descParts && descParts.ok ? descParts.facts : null;
    if (descParts && descParts.ok && descParts.factsError) factsShape.factsError = descParts.factsError;
    // The UI-elements field (MCP-WI-29), Tasks only, read the same way with its own `uiElementsError`.
    factsShape.uiElements = descParts && descParts.ok ? descParts.uiElements : null;
    if (descParts && descParts.ok && descParts.uiElementsError) factsShape.uiElementsError = descParts.uiElementsError;
  }
  // The requirement field (MCP-WI-20) is the Issue-side mirror: a Task's shape carries no `requirements` key at all.
  // For an Issue it is null when absent and [] when explicitly empty; an unreadable stored block is null plus a
  // `requirementsError`.
  if (type === 'Issue') {
    factsShape.requirements = descParts && descParts.ok ? descParts.requirements : null;
    if (descParts && descParts.ok && descParts.requirementsError) factsShape.requirementsError = descParts.requirementsError;
  }
  return {
    iid: Number(node.iid),
    gid: node.id,
    type,
    title: node.title,
    state: node.state,
    ...factsShape,
    description:
      descParts && descParts.ok
        ? {
            summary: descParts.summary,
            summaryLanguage: descParts.summaryLanguage,
            english: descParts.english,
            legacy: descParts.dependsOn.format !== 'new',
            noLanguageBlock: descParts.noLanguageBlock,
          }
        : null,
    dependsOn: descParts && descParts.ok ? descParts.dependsOn : { format: 'absent', entries: null, raw: null },
    labels: splitLabels(type, labelTitles),
    milestone: milestone
      ? { id: idFromGid(milestone.id), iid: milestone.iid, title: milestone.title, state: milestone.state }
      : null,
    parent: parent
      ? { iid: Number(parent.iid), title: parent.title, type: parent.workItemType && parent.workItemType.name }
      : null,
    children: Array.isArray(children)
      ? children.map((c) => ({
          iid: Number(c.iid),
          title: c.title,
          state: c.state,
          type: c.workItemType && c.workItemType.name,
        }))
      : [],
    assignee:
      Array.isArray(assignees) && assignees.length > 0
        ? { username: assignees[0].username, id: idFromGid(assignees[0].id) }
        : null,
  };
}

// ---------------------------------------------------------------------------
// Milestone / depends-on existence checks — REST, shared by create and
// update (#252's own Scope: "milestone must exist and be open"; "internal
// depends-on links must resolve to existing items; external ones are
// shape-checked only").
// ---------------------------------------------------------------------------

/** Resolves one milestone by its numeric project-level id (not iid — same convention milestone_get already uses). Refuses if absent or not "active" (open). */
async function resolveOpenMilestone(client, projectId, milestoneId) {
  let json;
  try {
    const res = await client.rest({ method: 'GET', path: `/projects/${projectId}/milestones/${milestoneId}` });
    // New field read here? scripts/contract-check.cjs's violationsForRest* /
    // violationsForWorkItems* must be re-derived (see that file's own
    // header) — #294 rework r2 (this read is a subset of rest-milestone's
    // own checked fields).
    json = res.json;
  } catch (e) {
    if (e instanceof GitlabRequestError && e.statusCode === 404) {
      return refuse('milestone', `milestone ${milestoneId} does not exist`, { milestoneId });
    }
    throw e;
  }
  if (!json || json.state !== 'active') {
    return refuse('milestone', `milestone ${milestoneId} is not open (state=${json && json.state})`, { milestoneId });
  }
  return ok('milestone', { milestone: json });
}

/** Checks every INTERNAL (task/issue) depends-on entry resolves to an existing item on this project. External entries are never probed (shape-checked only, policy.cjs's own doctrine). Returns the list of entries that did NOT resolve — empty means all good. */
async function findUnresolvedInternalDependsOn(client, projectId, dependsOnList) {
  const unresolved = [];
  for (const entry of dependsOnList) {
    if (!entry || entry.kind === 'external') continue;
    try {
      // eslint-disable-next-line no-await-in-loop -- dependency existence checks are inherently sequential, one small list per call
      await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${entry.link}` });
    } catch (e) {
      if (e instanceof GitlabRequestError && e.statusCode === 404) {
        unresolved.push(entry);
        continue;
      }
      throw e;
    }
  }
  return unresolved;
}

/**
 * Combined existence + state check for INTERNAL (task/issue) depends-on
 * entries — ONE round of GitLab lookups serving both things
 * `work_item_create` needs from the same list (#324): which entries fail
 * to resolve at all (the pre-existing "unresolved" refusal, the same
 * outcome `findUnresolvedInternalDependsOn` above reports), and which
 * RESOLVED ones are already closed — so `blocked` (workflow.md §7's
 * "creation-time consequence") can be derived in the SAME creation step,
 * never a second, independent round of lookups over the same iids.
 * External entries are skipped entirely here, exactly like
 * `findUnresolvedInternalDependsOn` — never resolved, per policy.cjs's own
 * doctrine; `policy.deriveBlocked` treats their mere presence as
 * always-open regardless of what this function reports.
 * Returns `{ unresolved, closedInternalIids }`: `unresolved` is the same
 * shape `findUnresolvedInternalDependsOn` returns (entries whose GET
 * 404'd); `closedInternalIids` is every internal entry's `link` whose
 * GitLab `state` reads "closed" — exactly the second argument
 * `policy.deriveBlocked` expects. `details` (#704) is the same lookup's
 * per-entry `{link, state, title}` for every entry that DID resolve (REST
 * vocabulary: "opened"/"closed"), so a caller that must NAME an open
 * dependency (status_transition's admissibility refusal) needs no second
 * round of GETs.
 */
async function checkInternalDependsOnState(client, projectId, dependsOnList) {
  const unresolved = [];
  const closedInternalIids = [];
  const details = [];
  for (const entry of dependsOnList) {
    if (!entry || entry.kind === 'external') continue;
    let json;
    try {
      // eslint-disable-next-line no-await-in-loop -- dependency existence/state checks are inherently sequential, one small list per call
      const res = await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${entry.link}` });
      json = res.json;
    } catch (e) {
      if (e instanceof GitlabRequestError && e.statusCode === 404) {
        unresolved.push(entry);
        continue;
      }
      throw e;
    }
    if (json && json.state === 'closed') closedInternalIids.push(entry.link);
    details.push({ link: entry.link, state: json && json.state, title: json && json.title });
  }
  return { unresolved, closedInternalIids, details };
}

/**
 * Creates a plain `relates_to` link for a flat list of ALREADY-INTERNAL
 * target iids — the #646 counterpart of `createRelatesToLinks` below, which
 * takes a full depends-on entry list instead. `work_item_update`'s own
 * RELATED-link sync step (#646, child of Issue #643) calls this directly
 * with the specific iids its own sync plan says to add, never a fabricated
 * depends-on entry list; `createRelatesToLinks` is now a thin wrapper over
 * this so the actual POST loop lives in exactly one place.
 */
async function createRelatesToLinksForIids(client, projectId, sourceIid, iids) {
  const created = [];
  for (const targetIid of iids) {
    // eslint-disable-next-line no-await-in-loop -- one small list per call, deliberately serial
    await client.rest({
      method: 'POST',
      path: `/projects/${projectId}/issues/${sourceIid}/links`,
      body: { target_project_id: projectId, target_issue_iid: targetIid, link_type: 'relates_to' },
    });
    created.push(targetIid);
  }
  return created;
}

/** Creates a plain `relates_to` link for every INTERNAL depends-on entry (#252's own Scope: "also create a plain related link for navigation" — decoration, not truth; this project's own depends-on field stays authoritative, GitLab CE has no blocking link type). */
async function createRelatesToLinks(client, projectId, sourceIid, dependsOnList) {
  const iids = dependsOnList.filter((entry) => entry && entry.kind !== 'external').map((entry) => entry.link);
  return createRelatesToLinksForIids(client, projectId, sourceIid, iids);
}

// ---------------------------------------------------------------------------
// RELATED-link read/remove (#645, child of Issue #643's "no tool can remove
// or list a RELATED link" gap) — shared by work_item_links (read) and
// work_item_link_remove (Architect-only mutation), placed next to
// createRelatesToLinks above since #646 (the sibling sync Task) reuses this
// same plumbing rather than writing a second copy.
// ---------------------------------------------------------------------------

const RELATES_TO_LINK_TYPE = 'relates_to';

/**
 * Shapes one raw REST issue-link row (GET/DELETE .../issues/:iid/links[...])
 * into the compact form this module's two callers share: `targetIid`/
 * `targetProjectId` (GitLab always returns the OTHER end of the link,
 * whichever project it lives in — never the calling item itself),
 * `sameProject` (compared against `currentProjectId`, the project id the
 * caller is actually pinned to — never inferred from a full-path string),
 * `targetTitle`/`targetState` (REST vocabulary, "opened"/"closed" — this is a
 * REST response, never compared against a GraphQL-sourced field, so no
 * translation is needed here unlike `graphqlStateFromRestFilter` above),
 * `linkType` and `issueLinkId` (the one value `DELETE .../links/:issue_link_id`
 * actually needs).
 */
function shapeIssueLink(currentProjectId, raw) {
  const targetProjectId = raw.project_id;
  return {
    targetIid: Number(raw.iid),
    targetProjectId: Number(targetProjectId),
    sameProject: Number(targetProjectId) === Number(currentProjectId),
    targetTitle: raw.title,
    targetState: raw.state,
    linkType: raw.link_type,
    issueLinkId: raw.issue_link_id,
  };
}

/** Lists one item's own RELATED links via REST `GET .../issues/:iid/links`, shaped by `shapeIssueLink`. */
async function fetchIssueLinks(client, projectId, iid) {
  const res = await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${iid}/links` });
  // New field read here? scripts/contract-check.cjs's violationsForRest* /
  // violationsForWorkItems* must be re-derived (see that file's own
  // header) — #645.
  const raw = Array.isArray(res.json) ? res.json : [];
  return raw.map((l) => shapeIssueLink(projectId, l));
}

/**
 * Removes one RELATED link by its own `issueLinkId` via REST
 * `DELETE .../issues/:iid/links/:issue_link_id`. The caller has already
 * resolved `issueLinkId` from a prior `fetchIssueLinks` read in the SAME
 * call — this module makes no attempt at optimistic concurrency between the
 * two.
 */
async function deleteIssueLink(client, projectId, iid, issueLinkId) {
  const res = await client.rest({ method: 'DELETE', path: `/projects/${projectId}/issues/${iid}/links/${issueLinkId}` });
  return res.json;
}

/**
 * Reduces one item's own parsed `dependsOn` (the `{format, entries, raw}`
 * shape `shapeWorkItem`'s own `dependsOn` field) to the flat list of
 * INTERNAL (bare-iid, non-`external`) target iids the divergence check and
 * the depends-on removal guard both need — never the raw entries array
 * itself, which still carries `kind`/possibly-string `link` values neither
 * caller wants to re-filter by hand.
 *
 * `computable` is `false` ONLY for `format:'legacy-prose'` — genuinely
 * unparseable text this module cannot honestly reduce to an iid list at all
 * (never guessed as empty). `format:'absent'` (no depends-on text
 * whatsoever) is the one legacy shape that DOES resolve to a real, computable
 * empty list — "nothing was ever written" is itself a known fact, unlike
 * "some text was written but could not be parsed". `iids` is always `[]`
 * when `computable` is `false` — never populated with a partial guess.
 */
function internalDependsOnIids(dependsOn) {
  if (!dependsOn || dependsOn.format === 'legacy-prose') return { computable: false, iids: [] };
  if (!Array.isArray(dependsOn.entries)) return { computable: true, iids: [] };
  const iids = dependsOn.entries.filter((e) => e && e.kind !== 'external').map((e) => Number(e.link));
  return { computable: true, iids };
}

/**
 * `work_item_links`'s own divergence report (#645's Scope line 1):
 * `linkedNotInDependsOn` — a same-project `relates_to` link whose target no
 * internal depends-on entry names; `dependsOnNotLinked` — an internal
 * depends-on entry with no matching same-project `relates_to` link.
 * Restricted to same-project `relates_to` links on purpose (#645's own
 * Scope line): a cross-project link, or a link of any other `link_type`, is
 * never a candidate for either side of this comparison.
 *
 * Returns `{computable:false, reason, linkedNotInDependsOn:null,
 * dependsOnNotLinked:null}` when `dependsOn` is unparseable
 * (`internalDependsOnIids`'s own `computable:false` case) — "never as an
 * empty list" (#645's own Scope line: a legacy item whose depends-on cannot
 * be parsed must report that explicitly) — otherwise
 * `{computable:true, reason:null, linkedNotInDependsOn:[...],
 * dependsOnNotLinked:[...]}`.
 */
function computeLinkDependsOnDivergence(dependsOn, links) {
  const internal = internalDependsOnIids(dependsOn);
  if (!internal.computable) {
    return {
      computable: false,
      reason:
        `depends-on format is "${dependsOn && dependsOn.format}" — text is present but not mechanically ` +
        'parseable, so divergence cannot be computed',
      linkedNotInDependsOn: null,
      dependsOnNotLinked: null,
    };
  }
  const sameProjectRelatesTo = (Array.isArray(links) ? links : []).filter(
    (l) => l && l.sameProject === true && l.linkType === RELATES_TO_LINK_TYPE,
  );
  const linkedIids = sameProjectRelatesTo.map((l) => l.targetIid);
  const linkedNotInDependsOn = linkedIids.filter((iid) => !internal.iids.includes(iid));
  const dependsOnNotLinked = internal.iids.filter((iid) => !linkedIids.includes(iid));
  return { computable: true, reason: null, linkedNotInDependsOn, dependsOnNotLinked };
}

// ---------------------------------------------------------------------------
// Time estimate — a SECOND REQUEST, deliberately (#570). `time_estimate` is
// NOT a field on `PUT /projects/:id/issues/:iid` (patchIssue's own REST
// resource above) — it is GitLab's own dedicated
// `POST /projects/:id/issues/:iid/time_estimate?duration=...` (and
// `.../reset_time_estimate` to clear), so the single-request coupling every
// other write in this family relies on is physically unavailable here.
// work-item-create.cjs/work-item-update.cjs each call this AFTER their own
// primary mutation has already succeeded, and each catches a failure from it
// locally rather than letting it propagate: the work item (or its other
// fields) already exists/changed by that point, and this repository's own
// doctrine is "never roll back a created work item to make the pair look
// atomic" (#570's own Task text) — a half-applied write is honest, a faked
// rollback is not. See those two files' own call sites for the exact result
// shape a partial failure comes back as.
// ---------------------------------------------------------------------------

/**
 * Sets (`seconds > 0`) or clears (`seconds === 0`) one issue/Task's time
 * estimate via GitLab's own DEDICATED endpoints. `seconds` must already be a
 * validated non-negative integer (`policy.validateEstimateSeconds`) — this
 * function does no bounds-checking of its own.
 *
 * `seconds === 0` clears via `reset_time_estimate` rather than
 * `time_estimate?duration=0s` — measured empirically to produce the
 * IDENTICAL stored result either way (`time_estimate: 0`,
 * `human_time_estimate: null`) — chosen for the self-documenting dedicated
 * "clear" endpoint instead of relying on an incidental zero value the
 * duration parser happens to accept the same way.
 *
 * A positive value is sent as `duration=<seconds>s` — the trailing "s" IS
 * REQUIRED, not decorative. Measured empirically against the live instance
 * (#570): GitLab's own duration parser (`Gitlab::TimeTrackingFormatter`)
 * treats a BARE, unitless number as HOURS, not seconds —
 * `duration=125` stored `time_estimate: 450000` (125 HOURS = 450000
 * seconds), not 125 seconds as a caller who assumed "bare number = seconds"
 * would expect; `duration=125s` stored exactly `time_estimate: 125`. Every
 * caller of this function goes through the "s"-suffixed form, so that
 * defect class can never reach a caller of the MCP tools themselves.
 */
async function setTimeEstimate(client, projectId, iid, seconds) {
  if (seconds === 0) {
    const res = await client.rest({ method: 'POST', path: `/projects/${projectId}/issues/${iid}/reset_time_estimate` });
    return res.json;
  }
  const res = await client.rest({
    method: 'POST',
    path: `/projects/${projectId}/issues/${iid}/time_estimate`,
    query: { duration: `${seconds}s` },
  });
  return res.json;
}

// ---------------------------------------------------------------------------
// Mutations — the two operations REST cannot do.
// ---------------------------------------------------------------------------

const WORK_ITEM_CREATE_MUTATION = `
mutation WorkItemCreate($input: WorkItemCreateInput!) {
  workItemCreate(input: $input) {
    workItem { id iid title }
    errors
  }
}`;

/**
 * Creates a bare work item (type + title, optionally parented) via GraphQL
 * — everything else (description, labels, milestone) is set by a follow-up
 * REST PATCH (`patchIssue` below), never here. Returns `{ok:true, iid, gid,
 * title}` or `{ok:false, errors}` — a GitLab-reported creation error (e.g.
 * an invalid parent) is a business-level refusal, not a transport failure,
 * so this function never throws for it (mirrors every other validator in
 * this family: a refusal is data, not an exception).
 */
async function createWorkItem(client, { fullPath, typeId, title, parentGid }) {
  const input = { title, workItemTypeId: typeId, namespacePath: fullPath };
  if (parentGid) input.hierarchyWidget = { parentId: parentGid };
  const res = await client.graphql({ query: WORK_ITEM_CREATE_MUTATION, variables: { input } });
  const payload = res.data && res.data.workItemCreate;
  const errors = (payload && payload.errors) || [];
  if (errors.length > 0) {
    return refuse('work-item-create', `GitLab refused workItemCreate: ${errors.join('; ')}`, { errors });
  }
  const workItem = payload && payload.workItem;
  if (!workItem) {
    return refuse('work-item-create', 'workItemCreate returned no workItem and no errors — unexpected GitLab response shape', {});
  }
  return ok('work-item-create', { iid: Number(workItem.iid), gid: workItem.id, title: workItem.title });
}

const WORK_ITEM_UPDATE_PARENT_MUTATION = `
mutation WorkItemUpdateParent($input: WorkItemUpdateInput!) {
  workItemUpdate(input: $input) {
    workItem { id iid }
    errors
  }
}`;

/** Reassigns (or clears, when `parentGid` is null) one work item's parent via the hierarchy widget — the one hierarchy change REST cannot make. */
async function setWorkItemParent(client, { gid, parentGid }) {
  const input = { id: gid, hierarchyWidget: { parentId: parentGid } };
  const res = await client.graphql({ query: WORK_ITEM_UPDATE_PARENT_MUTATION, variables: { input } });
  const payload = res.data && res.data.workItemUpdate;
  const errors = (payload && payload.errors) || [];
  if (errors.length > 0) {
    return refuse('work-item-update-parent', `GitLab refused workItemUpdate: ${errors.join('; ')}`, { errors });
  }
  return ok('work-item-update-parent', {});
}

// ---------------------------------------------------------------------------
// REST — every field a Task/Issue is addressable for once it exists.
// ---------------------------------------------------------------------------

/**
 * Applies title/description/label-add/label-remove/milestone/state changes
 * via one REST PUT. Every param is optional; an absent one is left
 * untouched. Labels are ALWAYS additive/removal (add_labels/remove_labels),
 * never the full-set `labels=` field (workflow.md §3). `stateEvent`
 * (#270, item_close/item_reopen) is GitLab's own `state_event` PUT field
 * (`'close'`/`'reopen'`) — carried in the SAME request as any label change
 * passed alongside it, which is what makes item_close/item_reopen's own
 * "remove the status label AND close, together" coupling possible: this
 * function already builds one request body from whichever fields are
 * present, exactly like every other coupled caller in this family
 * (status-transition.cjs, handoff-accept.cjs) already relies on.
 *
 * `description`, when given, is verified post-write (#282, this module's own
 * mandatory post-write verification, gitlab.cjs) — this is the ONE call site both work_item_create (the
 * create-then-PATCH-description sequence, work-item-create.cjs) and
 * work_item_update route their description write through, so adding the
 * check here covers both without duplicating it. The largest non-ASCII body
 * in the system (the Issue/Task description, carrying the
 * communication-language summary block) previously left this call with no
 * post-write check at all — the empirically-confirmed default
 * (`predictStoredValue` in gitlab.cjs — CR stripped, all trailing newlines
 * stripped) is exactly what a live re-fetch showed an Issue/Task description
 * actually undergoes, so no custom `transform` is needed here.
 *
 * `assigneeIds` (#566, derived automatically by `tools/lib/assignee.cjs` —
 * never a caller-supplied argument on any tool's own inputSchema) rides the
 * SAME PUT as the label change, exactly like `stateEvent` above: a second
 * request would reopen the window this whole coupled-request family exists
 * to close (status already moved, assignee not yet set). Omitted (not an
 * array) means "leave the assignee field completely untouched" — the
 * absent-config and non-dispatchable-move degrade cases assignee.cjs's own
 * file header names — never an implicit clear. GitLab CE has exactly one
 * assignee; every caller of this function already sends a single-element
 * array or omits the field entirely, never pretends otherwise here either.
 */
async function patchIssue(client, projectId, iid, { title, description, addLabels, removeLabels, milestoneId, stateEvent, assigneeIds } = {}) {
  const body = {};
  if (typeof title === 'string') body.title = title;
  if (typeof description === 'string') body.description = description;
  if (Array.isArray(addLabels) && addLabels.length > 0) body.add_labels = addLabels.join(',');
  if (Array.isArray(removeLabels) && removeLabels.length > 0) body.remove_labels = removeLabels.join(',');
  if (typeof milestoneId === 'number') body.milestone_id = milestoneId;
  if (typeof stateEvent === 'string' && stateEvent.trim() !== '') body.state_event = stateEvent;
  if (Array.isArray(assigneeIds)) body.assignee_ids = assigneeIds;

  const issuePath = `/projects/${projectId}/issues/${iid}`;
  const verify =
    typeof description === 'string'
      ? {
          field: 'description',
          expected: description,
          refetch: { method: 'GET', path: issuePath, extract: (json) => json.description },
        }
      : undefined;

  const res = await client.rest({ method: 'PUT', path: issuePath, body, verify });
  return res.json;
}

/**
 * Lists issues (Issues and Tasks alike) via REST, with the state/labels/
 * milestone-title filters GitLab's own issues-list endpoint supports.
 * Paginates to the end via gitlab.cjs's own `restPaginated` (#330; #327's
 * shared helper) — this used to stop at a hardcoded `per_page: 100` with no
 * loop past it, so a project with more than 100 matching items silently
 * lost the rest. `work_item_list` (and, through it, a run's own frontier
 * computation) reads this list as complete; a short read here silently
 * drops work items from a run's scope. Full pagination is deliberately KEPT
 * as the default here (#355's sweep) — unlike `pipeline_list`, this list's
 * completeness is load-bearing for scope computation and its typical caller
 * (state-filtered) stays small; the fix below is narrower than the one
 * `pipeline_list` got.
 *
 * `maxPages`, when given, is passed straight through to `restPaginated`
 * (#355's sweep of the tools #330/#343 touched): before this, an exhausted
 * page-guard here threw a refusal telling the caller to "raise maxPages
 * explicitly" with no such parameter reachable through `work_item_list`'s
 * own `inputSchema` at all — the identical dead end `pipeline_list` had.
 * This does NOT change the default (still full pagination, on purpose, see
 * above) — it only gives a caller who is genuinely listing more than the
 * generic 2000-row safety bound covers a real way past it.
 */
async function listIssues(client, projectId, { state, labels, milestoneTitle, maxPages } = {}) {
  const query = {};
  if (typeof state === 'string' && state.trim() !== '') query.state = state;
  if (Array.isArray(labels) && labels.length > 0) query.labels = labels.join(',');
  if (typeof milestoneTitle === 'string' && milestoneTitle.trim() !== '') query.milestone = milestoneTitle;
  const opts = {};
  if (Number.isInteger(maxPages) && maxPages > 0) opts.maxPages = maxPages;
  return restPaginated(client, `/projects/${projectId}/issues`, query, opts);
}

// New field read here? scripts/contract-check.cjs's violationsForRest* /
// violationsForWorkItems* must be re-derived (see that file's own header) —
// #289 rework r3, line 181.
/** Shapes one REST issue-list entry into the compact form work_item_list returns. */
function shapeListEntry(issue) {
  return {
    iid: issue.iid,
    title: issue.title,
    state: issue.state,
    type: issue.issue_type || issue.type,
    labels: Array.isArray(issue.labels) ? issue.labels : [],
    milestone: issue.milestone ? { id: issue.milestone.id, title: issue.milestone.title, state: issue.milestone.state } : null,
  };
}

module.exports = {
  resetCachesForTest,
  fetchProjectFullPath,
  fetchWorkItemTypeIds,
  fetchWorkItemNodeByIid,
  parseWidgets,
  splitLabels,
  idFromGid,
  shapeWorkItem,
  resolveOpenMilestone,
  findUnresolvedInternalDependsOn,
  checkInternalDependsOnState,
  createRelatesToLinks,
  createRelatesToLinksForIids,
  RELATES_TO_LINK_TYPE,
  shapeIssueLink,
  fetchIssueLinks,
  deleteIssueLink,
  internalDependsOnIids,
  computeLinkDependsOnDivergence,
  createWorkItem,
  setWorkItemParent,
  setTimeEstimate,
  patchIssue,
  listIssues,
  shapeListEntry,
  REPO_LABEL_RE,
  KIND_LABEL_RE,
  STATUS_LABEL_RE,
  ISSUE_STATUS_LABEL_RE,
  GRAPHQL_STATE_OPEN,
  GRAPHQL_STATE_CLOSED,
  graphqlStateFromRestFilter,
};

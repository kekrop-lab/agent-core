#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the work-item tool family added under tooling/mcp-gitlab/tools/
# by #252 (parent #248, deps #249/#250/#251/#261/#262): work_item_create,
# work_item_update, work_item_get, work_item_children, work_item_list, plus
# their shared tooling/mcp-gitlab/work-items.cjs plumbing. Same shape and
# spirit as tests/mcp-gitlab-report.test.sh: deliberately at the repository
# ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), speaking BOTH the REST surface (project /
# issues / milestones / issue-links) and the GraphQL surface (workItemTypes,
# workItemCreate, workItemUpdate's hierarchyWidget, workItems(iids:...))
# these tool handlers actually call, and a throwaway PAT file written into a
# scratch directory. Connection facts (host/projectId/role/secretsDir/
# repoLabel) are supplied the way context.cjs documents: environment
# variables, never a call argument.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#252's own
# "Oracle" text).
#
# Scenarios (per #252's own Oracle section):
#   1. Each required field of work_item_create missing in turn is refused
#      (type, title, kind, status, dependsOn, summary, summaryLanguage,
#      english) — proven against a base payload that is otherwise valid.
#   2. A non-entry status (status::impl, not status::backlog) is refused.
#   3. A closed milestone is refused.
#   4. A Task parented to a Task (not an Issue) is refused; an Issue given a
#      parent at all is refused.
#   5. A repo::* label passed by the caller (in "labels") is refused.
#  5b. "follow-up" (#269, a provenance marker per workflow.md §7 — see
#      tools/lib/user-label-guard.cjs) is refused when passed alongside a
#      milestone or a non-empty depends-on, and accepted with neither.
#  5c. "follow-up" (#269 rework round 1) is refused when "english" carries no
#      plain "#N" origin reference at all, and refused when its only "#N" is
#      wrapped in a closing keyword ("Fixes #123") — accepted only once a
#      genuinely plain reference ("Follow-up of #123") is present.
#  5d. "follow-up" (#269 rework round 2) is refused when "english"'s only
#      "#N"-shaped text carries an owner/repo prefix ("kekrop-lab/other-
#      project#123") — BARE_REF_RE deliberately excludes a cross-project
#      reference from counting as the required in-project "#N" origin.
#  5e. "follow-up" (#271, follow-up of #269) — BARE_REF_RE's shape fix in
#      both directions: a genuinely bare "#N" immediately after a period or
#      a hyphen is ACCEPTED (the #269 over-refusal this task fixes), and a
#      nested-group cross-project path ("group/sub/project#123") and a full
#      URL ending in "#123" are still REFUSED, same as 5d's plain
#      "owner/repo#123" case.
#   6. A happy-path create: a depends-on array (one internal task link, one
#      external link) round-trips through create and a subsequent
#      work_item_get, byte-exact as parsed structure — proving the
#      fenced-block round trip AND that repo::/kind::/status:: land as the
#      server's own values, never the caller's.
#   7. An unresolved internal depends-on entry (an iid that does not exist)
#      is refused, and no work item is created for it.
#   8. work_item_children reads a just-created child via the hierarchy
#      widget (never REST links) — the stub records no GET to the REST
#      links endpoint for this case.
#   9. work_item_update: kind change swaps the kind:: label (old removed,
#      new added, never a bystander label touched); a status/repo/blocked
#      argument is not even an accepted input (schema-level, asserted by a
#      thrown/refused call); a parent reassignment (Task moved to a
#      different Issue) round-trips via a follow-up work_item_get; the
#      description's post-write verify (patchIssue's shared plumbing, #282)
#      catches a mangled re-fetch rather than staying green on a mismatch.
#  10. work_item_list: state/labels/milestoneTitle filters against the REST
#      issues endpoint, and a parent filter that reads the hierarchy widget
#      instead (children of one parent) — including a parent+state
#      combination (#286): the hierarchy widget's own children carry
#      GraphQL's WorkItemState enum ("OPEN"/"CLOSED"), never this tool's
#      REST-vocabulary "state" input ("opened"/"closed"), so a parent with
#      one open and one closed child proves the filter tells them apart
#      instead of silently returning nothing; an unrecognized "state" value
#      is refused rather than silently matching nothing.
#  11. MCP_GITLAB_REPO_LABEL missing or misconfigured (context.cjs's own
#      documented contract for this knob): work_item_create fails LOUDLY in
#      both cases and creates nothing — every case above this point sets
#      the env var first, so nothing exercises the "not configured" path
#      without this case.
#
# Usage: sh tests/mcp-gitlab-work-items.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-work-items-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md §3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-work-items-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';
const REPO_LABEL = 'repo::agent-core';

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const workItemCreate = loadTool('work-item-create.cjs');
const workItemUpdate = loadTool('work-item-update.cjs');
const workItemGet = loadTool('work-item-get.cjs');
const workItemChildren = loadTool('work-item-children.cjs');
const workItemList = loadTool('work-item-list.cjs');

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
const TYPE_NAME_BY_GID = { [TYPE_GIDS.Issue]: 'Issue', [TYPE_GIDS.Task]: 'Task' };

const milestones = new Map([
  [5, { id: 5, title: 'v1.0', state: 'active' }],
  [6, { id: 6, title: 'v0.9', state: 'closed' }],
]);

function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}
function iidFromGidWI(gid) {
  const m = /\/(\d+)$/.exec(String(gid));
  return m ? Number(m[1]) : null;
}

const items = new Map();
function seed(iid, type, title, labels, parentIid) {
  items.set(iid, {
    iid,
    gid: gidWI(iid),
    type,
    title,
    state: 'opened',
    description: '',
    labels: new Set(labels),
    milestoneId: null,
    parentIid: parentIid || null,
  });
}
seed(10, 'Issue', 'Parent Issue', ['kind::chore', 'issue::backlog', REPO_LABEL]);
seed(11, 'Task', 'Wrong-type parent candidate', ['kind::chore', 'status::backlog', REPO_LABEL], 10);
seed(12, 'Task', 'Closed child of parent Issue (#286 parent+state filter)', ['kind::chore', 'status::impl', REPO_LABEL], 10);
items.get(12).state = 'closed';
seed(20, 'Task', 'Dependency A', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(21, 'Issue', 'Dependency B', ['kind::chore', 'issue::backlog', REPO_LABEL]);
let nextIid = 100;

function childrenOf(parentIid) {
  return Array.from(items.values()).filter((v) => v.parentIid === parentIid);
}
function shapeParentRef(iid) {
  const p = items.get(iid);
  if (!p) return null;
  return { id: p.gid, iid: String(p.iid), title: p.title, workItemType: { name: p.type } };
}
// Real GitLab's GraphQL WorkItemState enum is "OPEN"/"CLOSED" — a different
// vocabulary from this fixture's own internal `item.state` ("opened"/
// "closed", the REST vocabulary the REST issues endpoint below responds
// with verbatim). A GraphQL response (a work item's own top-level `state`,
// AND the hierarchy widget's `children[].state` alike) that echoed
// `item.state` unchanged would itself agree with the work-item-list.cjs
// bug this file's Case 10 exists to catch (#286) — translate explicitly.
function graphqlStateOf(item) {
  return item.state === 'closed' ? 'CLOSED' : 'OPEN';
}
function shapeChildRef(v) {
  return { id: v.gid, iid: String(v.iid), title: v.title, state: graphqlStateOf(v), workItemType: { name: v.type } };
}
function shapeNode(item) {
  const milestone = item.milestoneId
    ? {
        id: 'gid://gitlab/Milestone/' + item.milestoneId,
        iid: item.milestoneId,
        title: milestones.get(item.milestoneId).title,
        state: milestones.get(item.milestoneId).state,
      }
    : null;
  return {
    id: item.gid,
    iid: String(item.iid),
    title: item.title,
    state: graphqlStateOf(item),
    workItemType: { name: item.type },
    widgets: [
      { description: item.description },
      { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
      { milestone },
      { parent: item.parentIid ? shapeParentRef(item.parentIid) : null, children: { nodes: childrenOf(item.iid).map(shapeChildRef) } },
    ],
  };
}

const linkRequests = [];

// #282: patchIssue's own description post-write verify — one-shot mangle
// toggle, same idiom as tests/mcp-gitlab-client.test.sh's own mangleNextEcho.
let mangleNextIssueDescriptionRefetch = false;

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};

  if (q.indexOf('workItemTypes') !== -1) {
    return {
      data: {
        project: {
          workItemTypes: { nodes: [{ id: TYPE_GIDS.Issue, name: 'Issue' }, { id: TYPE_GIDS.Task, name: 'Task' }] },
        },
      },
    };
  }

  if (q.indexOf('workItemCreate(') !== -1) {
    const input = variables.input || {};
    const typeName = TYPE_NAME_BY_GID[input.workItemTypeId];
    if (!typeName) return { data: { workItemCreate: { workItem: null, errors: ['unknown workItemTypeId'] } } };
    let parentIid = null;
    if (input.hierarchyWidget && input.hierarchyWidget.parentId) {
      parentIid = iidFromGidWI(input.hierarchyWidget.parentId);
      if (!items.has(parentIid)) return { data: { workItemCreate: { workItem: null, errors: ['parent does not exist'] } } };
    }
    const iid = nextIid++;
    items.set(iid, {
      iid,
      gid: gidWI(iid),
      type: typeName,
      title: input.title,
      state: 'opened',
      description: '',
      labels: new Set(),
      milestoneId: null,
      parentIid,
    });
    const created = items.get(iid);
    return { data: { workItemCreate: { workItem: { id: created.gid, iid: String(created.iid), title: created.title }, errors: [] } } };
  }

  if (q.indexOf('workItemUpdate(') !== -1) {
    const input = variables.input || {};
    const targetIid = iidFromGidWI(input.id);
    const item = items.get(targetIid);
    if (!item) return { data: { workItemUpdate: { workItem: null, errors: ['work item not found'] } } };
    if (input.hierarchyWidget) {
      item.parentIid = input.hierarchyWidget.parentId ? iidFromGidWI(input.hierarchyWidget.parentId) : null;
    }
    return { data: { workItemUpdate: { workItem: { id: item.gid, iid: String(item.iid) }, errors: [] } } };
  }

  if (q.indexOf('workItems(iids') !== -1) {
    const iids = (variables.iids || []).map(Number);
    const nodes = iids.map((iid) => items.get(iid)).filter(Boolean).map(shapeNode);
    return { data: { project: { workItems: { nodes } } } };
  }

  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }

    if (req.method === 'POST' && pathname === '/api/graphql') {
      send(200, handleGraphQL(parsedBody));
      return;
    }

    const projectBase = '/api/v4/projects/' + PROJECT_ID;

    if (req.method === 'GET' && pathname === projectBase) {
      send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
      return;
    }

    const milestoneMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/milestones\\/(\\d+)$'));
    if (req.method === 'GET' && milestoneMatch) {
      const m = milestones.get(Number(milestoneMatch[1]));
      if (!m) {
        send(404, { message: '404 Milestone Not Found' });
      } else {
        send(200, m);
      }
      return;
    }

    const linksMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/links$'));
    if (req.method === 'POST' && linksMatch) {
      linkRequests.push({ sourceIid: Number(linksMatch[1]), body: parsedBody });
      send(201, { link_type: parsedBody.link_type });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const iid = Number(issueMatch[1]);
      const item = items.get(iid);
      if (req.method === 'GET') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
        } else {
          // #282: patchIssue's own description verify (gitlab.cjs's
          // performVerification) re-fetches through THIS route right after
          // the PUT below — `description` must be present here for that
          // comparison to have anything to check against. The one-shot
          // mangle toggle corrupts it for the mismatch-detection case only.
          const description = mangleNextIssueDescriptionRefetch ? item.description + ' MANGLED-ON-ECHO' : item.description;
          mangleNextIssueDescriptionRefetch = false;
          send(200, { iid: item.iid, title: item.title, state: item.state, description });
        }
        return;
      }
      if (req.method === 'PUT') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
          return;
        }
        if (typeof parsedBody.title === 'string') item.title = parsedBody.title;
        if (typeof parsedBody.description === 'string') item.description = parsedBody.description;
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        }
        if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') {
          parsedBody.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        }
        if (typeof parsedBody.milestone_id === 'number') item.milestoneId = parsedBody.milestone_id;
        send(200, { iid: item.iid, title: item.title, description: item.description });
        return;
      }
    }

    if (req.method === 'GET' && pathname === projectBase + '/issues') {
      const stateFilter = url.searchParams.get('state');
      const labelsFilter = url.searchParams.get('labels');
      const milestoneFilter = url.searchParams.get('milestone');
      let list = Array.from(items.values());
      if (stateFilter) list = list.filter((it) => it.state === stateFilter);
      if (labelsFilter) {
        const wanted = labelsFilter.split(',');
        list = list.filter((it) => wanted.every((l) => it.labels.has(l)));
      }
      if (milestoneFilter) {
        list = list.filter((it) => it.milestoneId && milestones.get(it.milestoneId).title === milestoneFilter);
      }
      send(
        200,
        list.map((it) => ({
          iid: it.iid,
          title: it.title,
          state: it.state,
          issue_type: it.type.toLowerCase(),
          labels: Array.from(it.labels),
          milestone: it.milestoneId
            ? { id: it.milestoneId, title: milestones.get(it.milestoneId).title, state: milestones.get(it.milestoneId).state }
            : null,
        })),
      );
      return;
    }

    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function validCreateArgs(overrides) {
  return Object.assign(
    {
      type: 'Task',
      title: 'A new Task',
      kind: 'chore',
      status: 'status::backlog',
      dependsOn: [],
      summary: 'English body',
      summaryLanguage: 'en',
      english: 'English body',
    },
    overrides,
  );
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_REPO_LABEL = REPO_LABEL;

  // ===== Case 1: each required field missing in turn is refused =========
  const requiredFields = ['type', 'title', 'kind', 'status', 'dependsOn', 'summary', 'summaryLanguage', 'english'];
  for (const field of requiredFields) {
    const args = validCreateArgs();
    delete args[field];
    const res = await workItemCreate.handler(args);
    assertTrue(
      'create-missing-' + field + '-refused',
      res.isError === true,
      'expected a refusal with "' + field + '" omitted, got: ' + JSON.stringify(res),
    );
  }

  // ===== Case 2: non-entry status refused =================================
  const nonEntryStatus = await workItemCreate.handler(validCreateArgs({ status: 'status::impl' }));
  assertTrue(
    'create-non-entry-status-refused',
    nonEntryStatus.isError === true && /entry state/.test(textOf(nonEntryStatus)),
    JSON.stringify(nonEntryStatus),
  );

  // ===== Case 3: closed milestone refused ==================================
  const closedMilestone = await workItemCreate.handler(validCreateArgs({ milestoneId: 6 }));
  assertTrue(
    'create-closed-milestone-refused',
    closedMilestone.isError === true && /not open/.test(textOf(closedMilestone)),
    JSON.stringify(closedMilestone),
  );

  // ===== Case 4: Task parented to a Task refused; Issue-with-parent refused
  const taskParent = await workItemCreate.handler(validCreateArgs({ parent: 11 }));
  assertTrue(
    'create-task-parented-to-task-refused',
    taskParent.isError === true && /parent may only be an Issue/.test(textOf(taskParent)),
    JSON.stringify(taskParent),
  );
  const issueWithParent = await workItemCreate.handler(
    validCreateArgs({ type: 'Issue', status: 'issue::backlog', parent: 10 }),
  );
  assertTrue(
    'create-issue-with-parent-refused',
    issueWithParent.isError === true && /takes no parent/.test(textOf(issueWithParent)),
    JSON.stringify(issueWithParent),
  );

  // ===== Case 5: a repo::* label passed by the caller is refused, BY THE
  // TOOL'S OWN repoAttempt GUARD SPECIFICALLY =============================
  // work-item-create.cjs's own repoAttempt guard is not the only thing that
  // can refuse this call: policy.cjs's unrelated "exactly-one-repo"
  // structural rule (validateLabelSet) also refuses it downstream, because
  // a caller-supplied repo::* label plus the server's own repoLabel add up
  // to two repo::* labels in the final set. That structural refusal's own
  // message ("one or more structural label rules violated", with a
  // violations array whose detail is `found 2:
  // ["repo::agent-core","repo::agent-core"]`) ALSO contains the substring
  // "repo::" — via the label values it echoes back, not via any wording of
  // its own — so a bare /repo::/ regex cannot tell the two refusals apart.
  // Assert on the guard's own wording instead, which the structural
  // refusal's message never contains.
  //
  // Verified by construction: with the repoAttempt guard block deleted from
  // work-item-create.cjs (leaving only the extraLabels declaration behind),
  // this file's suite still printed a clean "OK: ..." line — the case
  // stayed green under the OLD (bare /repo::/) assertion, refused instead
  // by the downstream structural rule. Restoring the guard and switching
  // the assertion to the wording below is what makes deleting the guard
  // again turn this case red.
  const repoAttempt = await workItemCreate.handler(validCreateArgs({ labels: [REPO_LABEL] }));
  assertTrue(
    'create-repo-label-input-refused',
    repoAttempt.isError === true &&
      /is a repo::\* label/.test(textOf(repoAttempt)) &&
      /never an accepted input/.test(textOf(repoAttempt)),
    JSON.stringify(repoAttempt),
  );

  // ===== Case 5b: "follow-up" (#269) — a PROVENANCE marker, refused when it
  // would carry a milestone or a non-empty depends-on (workflow.md §7's own
  // creation-time invariants), accepted when the item genuinely has neither.
  // This is the oracle case that fails if #269's enforcement is removed.
  const followUpBeforeCount = items.size;
  const followUpWithMilestone = await workItemCreate.handler(
    validCreateArgs({ labels: ['follow-up'], milestoneId: 5 }),
  );
  assertTrue(
    'create-follow-up-with-milestone-refused',
    followUpWithMilestone.isError === true &&
      /cannot also carry a/.test(textOf(followUpWithMilestone)) &&
      /milestoneId/.test(textOf(followUpWithMilestone)),
    JSON.stringify(followUpWithMilestone),
  );
  assertTrue('create-follow-up-with-milestone-nothing-created', items.size === followUpBeforeCount, 'an item was created despite the refusal');

  const followUpWithDependsOn = await workItemCreate.handler(
    validCreateArgs({ labels: ['follow-up'], dependsOn: [{ link: 20, kind: 'task' }] }),
  );
  assertTrue(
    'create-follow-up-with-depends-on-refused',
    followUpWithDependsOn.isError === true &&
      /requires/.test(textOf(followUpWithDependsOn)) &&
      /dependsOn: \[\]/.test(textOf(followUpWithDependsOn)),
    JSON.stringify(followUpWithDependsOn),
  );
  assertTrue('create-follow-up-with-depends-on-nothing-created', items.size === followUpBeforeCount, 'an item was created despite the refusal');

  // ===== Case 5c: "follow-up" (#269 rework round 1) — the origin invariant
  // (workflow.md §7: "Its origin ... is named in its description as a plain
  // `#N` reference, never a closing keyword"). This is the oracle case that
  // fails if the origin-reference enforcement is removed: with
  // hasPlainOriginReference's call site deleted from work-item-create.cjs
  // (leaving only the milestone/depends-on checks behind), both refusals
  // below stop happening and the calls succeed instead.
  const followUpNoReference = await workItemCreate.handler(
    validCreateArgs({ title: 'Follow-up with no origin reference at all', labels: ['follow-up'] }),
  );
  assertTrue(
    'create-follow-up-no-reference-refused',
    followUpNoReference.isError === true &&
      /as a plain/.test(textOf(followUpNoReference)) &&
      /never a closing keyword/.test(textOf(followUpNoReference)),
    JSON.stringify(followUpNoReference),
  );
  assertTrue('create-follow-up-no-reference-nothing-created', items.size === followUpBeforeCount, 'an item was created despite the refusal');

  // A reference IS present, but only inside a closing-keyword phrase — still
  // refused, since §7 requires the reference to never be a closing keyword.
  const followUpClosingKeywordOnly = await workItemCreate.handler(
    validCreateArgs({
      title: 'Follow-up whose only reference is a closing keyword',
      labels: ['follow-up'],
      summary: 'Fixes #123 in the payment flow.',
      english: 'Fixes #123 in the payment flow.',
    }),
  );
  assertTrue(
    'create-follow-up-closing-keyword-only-refused',
    followUpClosingKeywordOnly.isError === true &&
      /as a plain/.test(textOf(followUpClosingKeywordOnly)) &&
      /never a closing keyword/.test(textOf(followUpClosingKeywordOnly)),
    JSON.stringify(followUpClosingKeywordOnly),
  );
  assertTrue(
    'create-follow-up-closing-keyword-only-nothing-created',
    items.size === followUpBeforeCount,
    'an item was created despite the refusal',
  );

  // Happy path: follow-up with no milestone, an empty depends-on, AND a
  // plain (non-closing-keyword) "#N" origin reference in "english" succeeds.
  const followUpHappy = await workItemCreate.handler(
    validCreateArgs({
      title: 'A genuine follow-up',
      labels: ['follow-up'],
      summary: 'Follow-up of #123 — a genuine unplanned addition found mid-run.',
      english: 'Follow-up of #123 — a genuine unplanned addition found mid-run.',
    }),
  );
  assertTrue('create-follow-up-happy-ok', followUpHappy.isError === false, JSON.stringify(followUpHappy));
  if (followUpHappy.isError === false) {
    const followUpCreated = jsonOf(followUpHappy);
    assertTrue(
      'create-follow-up-happy-label-present',
      followUpCreated.labels &&
        Array.isArray(followUpCreated.labels.others) &&
        followUpCreated.labels.others.includes('follow-up'),
      JSON.stringify(followUpCreated.labels),
    );
  }

  // ===== Case 5d (#269 rework round 2): a follow-up whose ONLY "#N"-shaped
  // text carries an owner/repo prefix is refused — BARE_REF_RE deliberately
  // excludes that shape (work-item-create.cjs's own header comment: such a
  // reference names an item in a DIFFERENT project's tracker, not "the Task
  // or MR discussion" this follow-up came out of). This is the oracle case
  // that fails if BARE_REF_RE regresses to the earlier, unanchored
  // `/#[0-9]+/`: that pattern matched the "#123" tail of
  // "kekrop-lab/other-project#123" exactly like a genuinely bare reference,
  // so this call would wrongly succeed instead of being refused.
  const followUpBeforeCrossProject = items.size;
  const followUpCrossProjectOnly = await workItemCreate.handler(
    validCreateArgs({
      title: 'Follow-up whose only reference is cross-project',
      labels: ['follow-up'],
      summary: 'Follow-up of kekrop-lab/other-project#123.',
      english: 'Follow-up of kekrop-lab/other-project#123.',
    }),
  );
  assertTrue(
    'create-follow-up-cross-project-reference-only-refused',
    followUpCrossProjectOnly.isError === true &&
      /as a plain/.test(textOf(followUpCrossProjectOnly)) &&
      /never a closing keyword/.test(textOf(followUpCrossProjectOnly)),
    JSON.stringify(followUpCrossProjectOnly),
  );
  assertTrue(
    'create-follow-up-cross-project-reference-only-nothing-created',
    items.size === followUpBeforeCrossProject,
    'an item was created despite the refusal',
  );

  // ===== Case 5e (#271, follow-up of #269): BARE_REF_RE's shape fix ======
  // #269 rejected a genuinely bare "#N" whenever the single character right
  // before it was itself part of REF_RE's path charset — including a plain
  // period or hyphen that has nothing to do with a path. Accepted direction
  // first: a reference following a period, one following a hyphen, one at
  // the very start of the field, one after a closing bracket mid-sentence,
  // and one whose slash is separated from "#" by an intervening non-path
  // character (a stray space directly before "#") all still count as the
  // required plain "#N" origin. This is the oracle case that fails if
  // BARE_REF_RE regresses to #269's own
  // `/(?<![A-Za-z0-9_./-])#[0-9]+/`: that lookbehind inspects only the one
  // character before "#", so "ref.#123" and "pre-work-#123" below would be
  // wrongly refused (their preceding character, '.' or '-', is itself in
  // the excluded charset) even though neither is a cross-project reference.
  // The last entry ("owner/repo #271") is the shape work-item-create.cjs's
  // own header comment names (#271, review round 1 on !298): no earlier
  // case here separates the slash from "#" by whitespace, so nothing
  // exercised it before this line.
  const followUpAcceptedShapes = [
    'See ref.#271 for the background.',
    'Found while doing pre-work-#271 on the same file.',
    '#271 is the origin of this follow-up.',
    'Noted in [review]#271 mid-sentence.',
    'Follow-up of owner/repo #271, a stray space sits right before the reference.',
  ];
  for (const english of followUpAcceptedShapes) {
    const beforeCount = items.size;
    const res = await workItemCreate.handler(
      validCreateArgs({ title: 'Follow-up accepted shape: ' + english, labels: ['follow-up'], summary: english, english }),
    );
    assertTrue('create-follow-up-accepted-shape-ok: ' + english, res.isError === false, JSON.stringify(res));
    if (res.isError === false) {
      assertTrue('create-follow-up-accepted-shape-count: ' + english, items.size === beforeCount + 1, 'no item was created despite acceptance');
    }
  }

  // Refused direction: a nested-group cross-project path, a full URL ending
  // in "#123", and a stray space sitting BEFORE the slash (not between the
  // slash and "#") must still be refused, exactly like 5d's plain
  // "owner/repo#123" — this is the oracle case that fails if the fix
  // regresses the OTHER way, e.g. by dropping the lookbehind's slash check
  // entirely (accepting every "#N" regardless of what precedes it): all
  // three calls below would then wrongly succeed. The last entry pins the
  // boundary against the accepted-direction case just above it: only a
  // space directly before "#" excuses the reference — a space earlier in
  // the run, with the slash still sitting directly against the path text
  // that touches "#", does not.
  const followUpRefusedShapes = [
    'Follow-up of kekrop-lab/kekrop-framework/back/core#271.',
    'See https://gitlab.example.invalid/kekrop-lab/other-project#271 for context.',
    'Follow-up of owner /repo#271, the slash still touches the reference.',
  ];
  for (const english of followUpRefusedShapes) {
    const beforeCount = items.size;
    const res = await workItemCreate.handler(
      validCreateArgs({ title: 'Follow-up refused shape: ' + english, labels: ['follow-up'], summary: english, english }),
    );
    assertTrue(
      'create-follow-up-refused-shape-refused: ' + english,
      res.isError === true && /as a plain/.test(textOf(res)) && /never a closing keyword/.test(textOf(res)),
      JSON.stringify(res),
    );
    assertTrue('create-follow-up-refused-shape-nothing-created: ' + english, items.size === beforeCount, 'an item was created despite the refusal');
  }

  // ===== Case 7: unresolved internal depends-on refused, nothing created =
  const beforeUnresolvedCount = items.size;
  const unresolvedDep = await workItemCreate.handler(
    validCreateArgs({ dependsOn: [{ link: 999, kind: 'task' }] }),
  );
  assertTrue(
    'create-unresolved-depends-on-refused',
    unresolvedDep.isError === true && /do not resolve/.test(textOf(unresolvedDep)),
    JSON.stringify(unresolvedDep),
  );
  assertTrue('create-unresolved-depends-on-nothing-created', items.size === beforeUnresolvedCount, 'an item was created despite the refusal');

  // ===== Case 6: happy-path create; depends-on round-trips via get ========
  const createRes = await workItemCreate.handler(
    validCreateArgs({
      title: 'Task with dependencies',
      dependsOn: [{ link: 20, kind: 'task' }, { link: 'https://example.invalid/x', kind: 'external' }],
      parent: 10,
    }),
  );
  assertTrue('create-happy-path-ok', createRes.isError === false, JSON.stringify(createRes));
  const created = jsonOf(createRes);
  assertTrue('create-sets-kind-label', created.labels.kind === 'kind::chore', JSON.stringify(created));
  assertTrue('create-sets-status-label', created.labels.status === 'status::backlog', JSON.stringify(created));
  assertTrue('create-sets-server-repo-label', created.labels.repo === REPO_LABEL, JSON.stringify(created));
  assertTrue('create-sets-parent', created.parent && created.parent.iid === 10, JSON.stringify(created));
  // dependsOn is {format, entries, raw} as of #263 (permanent legacy
  // tolerance on read) — a freshly created item always reads back
  // format:'new', entries the fully-validated array.
  assertTrue(
    'create-depends-on-has-two-entries',
    created.dependsOn.format === 'new' && Array.isArray(created.dependsOn.entries) && created.dependsOn.entries.length === 2,
    JSON.stringify(created),
  );
  assertTrue(
    'create-relates-to-link-created-for-internal-only',
    linkRequests.length === 1 && linkRequests[0].sourceIid === created.iid && linkRequests[0].body.target_issue_iid === 20,
    JSON.stringify(linkRequests),
  );

  const getAfterCreate = await workItemGet.handler({ iid: created.iid });
  assertTrue('get-after-create-ok', getAfterCreate.isError === false, JSON.stringify(getAfterCreate));
  const fetched = jsonOf(getAfterCreate);
  assertTrue(
    'get-depends-on-roundtrips-byte-exact',
    JSON.stringify(fetched.dependsOn) === JSON.stringify(created.dependsOn),
    'expected ' + JSON.stringify(created.dependsOn) + ' got ' + JSON.stringify(fetched.dependsOn),
  );
  assertTrue(
    'get-description-parts-roundtrip',
    fetched.description.english === 'English body' && fetched.description.summaryLanguage === 'en',
    JSON.stringify(fetched),
  );

  // ===== Case 8: work_item_children reads via the hierarchy widget =======
  const childrenRes = await workItemChildren.handler({ iid: 10 });
  assertTrue('children-ok', childrenRes.isError === false, JSON.stringify(childrenRes));
  const childrenParsed = jsonOf(childrenRes);
  assertTrue(
    'children-includes-newly-created-task',
    childrenParsed.children.some((c) => c.iid === created.iid),
    JSON.stringify(childrenParsed),
  );

  // ===== Case 9a: work_item_update kind change swaps the label cleanly ===
  const kindUpdateRes = await workItemUpdate.handler({ iid: created.iid, kind: 'bug' });
  assertTrue('update-kind-ok', kindUpdateRes.isError === false, JSON.stringify(kindUpdateRes));
  const kindUpdated = jsonOf(kindUpdateRes);
  assertTrue('update-kind-new-label-present', kindUpdated.labels.kind === 'kind::bug', JSON.stringify(kindUpdated));
  assertTrue(
    'update-kind-status-untouched',
    kindUpdated.labels.status === 'status::backlog',
    JSON.stringify(kindUpdated),
  );
  assertTrue(
    'update-kind-repo-untouched',
    kindUpdated.labels.repo === REPO_LABEL,
    JSON.stringify(kindUpdated),
  );

  // ===== Case 9b: status/repo/blocked are not accepted input on update ===
  const statusUpdateAttempt = await workItemUpdate.handler({ iid: created.iid, status: 'status::review' });
  assertTrue(
    'update-status-not-accepted',
    statusUpdateAttempt.isError === true,
    'work_item_update must refuse an unrecognized "status" argument (additionalProperties:false in its own ' +
      'schema; the handler itself never reads it) — got: ' + JSON.stringify(statusUpdateAttempt),
  );

  // ===== Case 9c: parent reassignment round-trips via a follow-up get ====
  const reparentRes = await workItemUpdate.handler({ iid: created.iid, parent: 21 });
  assertTrue('update-reparent-ok', reparentRes.isError === false, JSON.stringify(reparentRes));
  const reparented = jsonOf(reparentRes);
  assertTrue('update-reparent-sets-new-parent', reparented.parent && reparented.parent.iid === 21, JSON.stringify(reparented));
  const getAfterReparent = await workItemGet.handler({ iid: created.iid });
  assertTrue(
    'get-after-reparent-confirms',
    jsonOf(getAfterReparent).parent.iid === 21,
    JSON.stringify(jsonOf(getAfterReparent)),
  );

  // ===== Case 9d: work_item_update's description verify catches a
  // mismatch (#282) — patchIssue's own post-write verify (gitlab.cjs's
  // performVerification), armed via the stub's one-shot mangle toggle on
  // the automatic GET re-fetch right after the PUT. Proves the check
  // actually fires rather than only ever staying green (the whole point of
  // this Task, #286 having already shown a green suite can lie once).
  mangleNextIssueDescriptionRefetch = true;
  const mismatchEnglish = 'Mismatch english body that the stub will corrupt on re-fetch.';
  const descMismatchRes = await workItemUpdate.handler({
    iid: created.iid,
    summary: mismatchEnglish, // summaryLanguage "en" requires summary === english verbatim
    summaryLanguage: 'en',
    english: mismatchEnglish,
    dependsOn: [],
  });
  // Defensive: never let an armed toggle leak into a later, unrelated case
  // if renderDescription (or anything else) refused before any HTTP call
  // was even made — the assertion below still fails loudly in that case,
  // this only protects every case that runs after it.
  mangleNextIssueDescriptionRefetch = false;
  assertTrue(
    'update-description-verify-catches-mismatch',
    descMismatchRes.isError === true && textOf(descMismatchRes).indexOf('post-write verification failed') !== -1,
    'work_item_update did not report a post-write verification failure: ' + JSON.stringify(descMismatchRes),
  );

  // ===== Case 10: work_item_list filters ==================================
  const listByLabel = await workItemList.handler({ labels: ['kind::bug'] });
  assertTrue('list-by-label-ok', listByLabel.isError === false, JSON.stringify(listByLabel));
  assertTrue(
    'list-by-label-includes-updated-item',
    jsonOf(listByLabel).items.some((it) => it.iid === created.iid),
    JSON.stringify(jsonOf(listByLabel)),
  );

  const listByMilestone = await workItemCreate.handler(validCreateArgs({ title: 'Milestoned Task', milestoneId: 5 }));
  assertTrue('create-with-open-milestone-ok', listByMilestone.isError === false, JSON.stringify(listByMilestone));
  const listMilestoneRes = await workItemList.handler({ milestoneTitle: 'v1.0' });
  assertTrue(
    'list-by-milestone-title-ok',
    listMilestoneRes.isError === false &&
      jsonOf(listMilestoneRes).items.some((it) => it.iid === jsonOf(listByMilestone).iid),
    JSON.stringify(listMilestoneRes),
  );

  const listByParent = await workItemList.handler({ parent: 10 });
  assertTrue('list-by-parent-ok', listByParent.isError === false, JSON.stringify(listByParent));
  assertTrue(
    'list-by-parent-excludes-non-children',
    !jsonOf(listByParent).items.some((it) => it.iid === jsonOf(listByMilestone).iid),
    JSON.stringify(jsonOf(listByParent)),
  );
  assertTrue(
    'list-by-parent-includes-both-children-unfiltered',
    jsonOf(listByParent).items.some((it) => it.iid === 11) && jsonOf(listByParent).items.some((it) => it.iid === 12),
    JSON.stringify(jsonOf(listByParent)),
  );

  // Parent + state filter (#286): children come from the hierarchy widget,
  // whose own `state` field carries GraphQL's WorkItemState enum ("OPEN"/
  // "CLOSED"), never this tool's REST-vocabulary input ("opened"/"closed").
  // Comparing them unfixed always disagreed and silently returned an empty
  // list, never a refusal — parent 10 has one open child (11) and one
  // closed child (12) precisely so this can be told apart from "matched
  // nothing because both happen to be closed" or similar coincidences.
  const listByParentOpen = await workItemList.handler({ parent: 10, state: 'opened' });
  assertTrue('list-by-parent-state-opened-ok', listByParentOpen.isError === false, JSON.stringify(listByParentOpen));
  assertTrue(
    'list-by-parent-state-opened-includes-open-child',
    jsonOf(listByParentOpen).items.some((it) => it.iid === 11),
    JSON.stringify(jsonOf(listByParentOpen)),
  );
  assertTrue(
    'list-by-parent-state-opened-excludes-closed-child',
    !jsonOf(listByParentOpen).items.some((it) => it.iid === 12),
    JSON.stringify(jsonOf(listByParentOpen)),
  );

  const listByParentClosed = await workItemList.handler({ parent: 10, state: 'closed' });
  assertTrue('list-by-parent-state-closed-ok', listByParentClosed.isError === false, JSON.stringify(listByParentClosed));
  assertTrue(
    'list-by-parent-state-closed-includes-closed-child',
    jsonOf(listByParentClosed).items.some((it) => it.iid === 12),
    JSON.stringify(jsonOf(listByParentClosed)),
  );
  assertTrue(
    'list-by-parent-state-closed-excludes-open-child',
    !jsonOf(listByParentClosed).items.some((it) => it.iid === 11),
    JSON.stringify(jsonOf(listByParentClosed)),
  );

  const listByParentBadState = await workItemList.handler({ parent: 10, state: 'bogus' });
  assertTrue(
    'list-by-parent-state-invalid-refused',
    listByParentBadState.isError === true,
    JSON.stringify(listByParentBadState),
  );

  // ===== Case 11: MCP_GITLAB_REPO_LABEL missing/misconfigured fails LOUDLY,
  // never silently creates an item with no repo::* label (context.cjs's own
  // documented contract for this knob) =====================================
  const savedRepoLabelEnv = process.env.MCP_GITLAB_REPO_LABEL;

  // 11a. Missing entirely: work-item-create.cjs's own `if (!repoLabel)`
  // guard refuses before any GitLab call is made.
  const beforeMissingCount = items.size;
  delete process.env.MCP_GITLAB_REPO_LABEL;
  const missingRepoLabel = await workItemCreate.handler(
    validCreateArgs({ title: 'Must never be created (missing MCP_GITLAB_REPO_LABEL)' }),
  );
  assertTrue(
    'create-missing-repo-label-env-refused',
    missingRepoLabel.isError === true && /MCP_GITLAB_REPO_LABEL/.test(textOf(missingRepoLabel)),
    JSON.stringify(missingRepoLabel),
  );
  assertTrue(
    'create-missing-repo-label-env-nothing-created',
    items.size === beforeMissingCount,
    'an item was created despite the missing-MCP_GITLAB_REPO_LABEL refusal',
  );

  // 11b. Misconfigured (set, but not a "repo::" label at all): the truthy
  // check above lets this value through, but it can never round-trip as a
  // valid repo::* label, so policy.cjs's own "exactly-one-repo" structural
  // rule (validateLabelSet) — run BEFORE work_item_create ever calls
  // wi.createWorkItem — refuses it downstream, still ahead of any mutating
  // GitLab call.
  const beforeMisconfiguredCount = items.size;
  process.env.MCP_GITLAB_REPO_LABEL = 'not-a-repo-label';
  const misconfiguredRepoLabel = await workItemCreate.handler(
    validCreateArgs({ title: 'Must never be created (misconfigured MCP_GITLAB_REPO_LABEL)' }),
  );
  assertTrue(
    'create-misconfigured-repo-label-env-refused',
    misconfiguredRepoLabel.isError === true,
    JSON.stringify(misconfiguredRepoLabel),
  );
  assertTrue(
    'create-misconfigured-repo-label-env-nothing-created',
    items.size === beforeMisconfiguredCount,
    'an item was created despite the misconfigured-MCP_GITLAB_REPO_LABEL refusal',
  );

  process.env.MCP_GITLAB_REPO_LABEL = savedRepoLabelEnv;

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-work-items.test.sh cases passed (required-field refusals, non-entry-status/' +
      'closed-milestone/wrong-parent-type/repo-label-input/unresolved-depends-on refusals, follow-up ' +
      'provenance-invariant refusals + happy path (#269), create+get ' +
      'depends-on round trip, hierarchy-widget children, update kind-swap/status-not-accepted/reparent, ' +
      'list state+labels+milestoneTitle+parent filters (incl. parent+state, #286), missing/misconfigured ' +
      'MCP_GITLAB_REPO_LABEL refusals)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"

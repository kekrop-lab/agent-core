#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for #263 (parent #248, dep #252): permanent legacy-item tolerance
# on READ (tooling/mcp-gitlab/policy.cjs's classifyLegacyDependsOn /
# parseDescriptionLegacyTolerant, work-items.cjs's shapeWorkItem), the
# "write upgrades" discipline already enforced by work_item_update/
# work_item_create's own required-all-four-parts rule, and the one-off
# migration tool tools/work-item-migrate-legacy.cjs
# (work_item_migrate_legacy). Same shape and spirit as
# tests/mcp-gitlab-work-items.test.sh: deliberately at the repository ROOT,
# outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), speaking the REST + GraphQL surfaces these
# tool handlers actually call, and a throwaway PAT file written into a
# scratch directory. Connection facts are supplied via environment
# variables, never a call argument (context.cjs's own documented contract).
#
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#263's own
# "Oracle" text: "Its test file is picked up by the shared tests-core
# CI job (#250) — this Task adds no CI job and edits neither
# .gitlab-ci.yml nor .claude/project_params.md").
#
# Scenarios (per #263's own Oracle section):
#   1. Each legacy shape reads back without error and without fabrication,
#      via work_item_get: an explicit "none" (format legacy-none, entries
#      []), a parseable bare-iid list (format legacy-list, entries with
#      kind:'unresolved'), a prose depends-on (format legacy-prose,
#      entries:null), and an item with no depends-on text at all (format
#      absent, entries:null) — absent and legacy-none are asserted
#      DISTINCT, never collapsed into the same shape. Already-new-format
#      items round-trip exactly as tests/mcp-gitlab-work-items.test.sh
#      already proves; not repeated here.
#   2. work_item_update on a legacy-list item, given a full new dependsOn,
#      upgrades it: a follow-up work_item_get reads back format:'new'.
#   3. work_item_migrate_legacy(dryRun:true) over every seeded open item:
#      asserted to make NO write (no PUT carrying a description reaches the
#      stub), and to report exactly: already-new items in alreadyNew,
#      mechanically-migratable legacy items in wouldMigrate, the prose item
#      and the absent item both in cannotHandle (named by iid, with a
#      reason), a closed item passed via iids skipped and never touched.
#   4. work_item_migrate_legacy(dryRun:false) actually performs the writes
#      for the mechanically-migratable items only: a follow-up
#      work_item_get on the migrated item reads back format:'new'; the
#      prose item's raw description is UNCHANGED on the stub (never
#      written); cannotHandle still names the prose item by iid/reason —
#      "refused at write time with the item named", never silently
#      normalized. The migrated item's RAW stub description is also
#      asserted directly (not only via the legacy-tolerant read): it
#      contains the new fenced kekrop-depends-on/1 block and NO surviving
#      raw legacy "depends-on:" line — a duplicate found by review would
#      fail this assertion.
#   5. work_item_migrate_legacy refuses when "dryRun" is omitted (never
#      defaulted) and when a bare-iid entry does not resolve to a real item.
#   6. Round-2 review finding: an item whose `summary` and `english` are
#      genuinely DIFFERENT strings (a real language header is present) can
#      still independently carry the exact same raw legacy line in BOTH —
#      once as leading text folded into `english`, once again inside the
#      `**RU:** ...` header block folded into `summary`. Migration must
#      strip both copies; asserted on the migrated item's RAW stub
#      description (never the legacy-tolerant read, which would report
#      format:'new' and hide a duplicate still sitting in the header).
#
# Usage: sh tests/mcp-gitlab-legacy.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts (docs/mcp) checked here:
#   MCPT-31 - work_item_get reports depends-on as {format, entries, raw}, absent and none distinct
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-legacy-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-legacy-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';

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

const workItemGet = loadTool('work-item-get.cjs');
const workItemUpdate = loadTool('work-item-update.cjs');
const workItemMigrateLegacy = loadTool('work-item-migrate-legacy.cjs');

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };

function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

const items = new Map();
function seed(iid, type, title, state, description) {
  items.set(iid, {
    iid,
    gid: gidWI(iid),
    type,
    title,
    state,
    description,
    labels: new Set(['kind::chore', type === 'Task' ? 'status::backlog' : 'issue::backlog', 'repo::agent-core']),
  });
}

// One item per legacy shape, plus one already-new item and one CLOSED item
// (must never be listed/touched by the migration sweep).
seed(10, 'Task', 'Dependency target A', 'opened', '**RU:** Резюме А\n\n---\n\nEnglish A\n\n```kekrop-depends-on/1\n[]\n```');
seed(20, 'Issue', 'Dependency target B (an Issue, not a Task)', 'opened', '**RU:** Резюме B\n\n---\n\nEnglish B\n\n```kekrop-depends-on/1\n[]\n```');
seed(100, 'Task', 'Already new format', 'opened', '**RU:** Резюме\n\n---\n\nEnglish new\n\n```kekrop-depends-on/1\n[]\n```');
seed(101, 'Task', 'Legacy explicit none', 'opened', '**RU:** Резюме none\n\n---\n\ndepends-on: none\n\nEnglish body none');
seed(102, 'Task', 'Legacy parseable list', 'opened', '**RU:** Резюме list\n\n---\n\ndepends-on: 10, 20\n\nEnglish body list');
seed(103, 'Task', 'Legacy prose', 'opened', 'Parent: #3. depends-on: kekrop-lab/other-project#12 (closed — done). Blocks #5.');
seed(104, 'Task', 'Legacy absent', 'opened', '**RU:** Резюме absent\n\n---\n\nEnglish body absent, no depends-on anywhere.');
seed(200, 'Task', 'Closed legacy item — must never be touched', 'closed', 'depends-on: 10');
// Round-2 review finding: the raw legacy line appears TWICE, independently,
// once as leading text ahead of the header (folded into `english` by
// splitLegacyDescriptionBody) and once again INSIDE the `**RU:**` header
// block itself (folded into `summary`, not `english`) — so `summary` and
// `english` end up genuinely different strings, each still carrying its
// own copy of the same raw line. classifyLegacyDependsOn's own regex finds
// the FIRST occurrence (the leading one) as `raw`, and that value strips
// cleanly out of `english`; a `summary === english` gate then skips the
// second copy still sitting inside the rendered header.
seed(
  105,
  'Task',
  'Legacy dup line in both summary and english (round-2 finding)',
  'opened',
  'depends-on: 10\n\n**RU:** Резюме duplicate.\ndepends-on: 10\n\n---\n\nEnglish body duplicate.',
);

let putLog = [];

// Real GitLab's GraphQL WorkItemState enum is "OPEN"/"CLOSED" — a different
// vocabulary from this fixture's own internal `item.state` ("opened"/
// "closed", the REST vocabulary this fixture's own REST handlers respond
// with verbatim). A GraphQL response fixture that echoed `item.state`
// unchanged would agree with the same class of GraphQL/REST state-vocabulary
// mismatch #286 fixed in item-close.cjs/item-reopen.cjs/work-item-list.cjs
// and in the sibling fixtures tests/mcp-gitlab-status.test.sh and
// tests/mcp-gitlab-work-items.test.sh — translate explicitly so the stub is
// honest about what a GraphQL `workItems(iids:...)` query actually returns.
// Currently inert here: work-item-migrate-legacy.cjs never compares
// node.state (it filters via REST's own state=opened instead), so this
// fixture fix has no test that goes red on revert — see the commit message
// for what would have to change in the tool for it to bite.
function graphqlStateOf(item) {
  return item.state === 'closed' ? 'CLOSED' : 'OPEN';
}

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: item.title,
    state: graphqlStateOf(item),
    workItemType: { name: item.type },
    widgets: [
      { description: item.description },
      { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
      { milestone: null },
      { parent: null, children: { nodes: [] } },
    ],
  };
}

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};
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

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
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

    // #646: work_item_update's own RELATED-link sync now reads/writes
    // `.../issues/:iid/links` whenever a call carries "dependsOn" — this
    // file's own scope is the legacy-depends-on TEXT upgrade, not link
    // mechanics (already covered by tests/mcp-gitlab-work-items.test.sh), so
    // this stub answers the minimum honest shape: no item here ever starts
    // with a real link (a legacy "depends-on:" line never created one), and
    // a link-creation POST is simply accepted.
    const linksMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/links$'));
    if (req.method === 'GET' && linksMatch) {
      send(200, []);
      return;
    }
    if (req.method === 'POST' && linksMatch) {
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
          // #282: patchIssue's own description post-write verify
          // (gitlab.cjs's performVerification) re-fetches through THIS
          // route right after a PUT carrying a description — `description`
          // must be present here or every migrate-legacy write throws a
          // spurious GitlabVerificationError against this stub.
          send(200, { iid: item.iid, title: item.title, state: item.state, description: item.description });
        }
        return;
      }
      if (req.method === 'PUT') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
          return;
        }
        putLog.push({ iid, body: parsedBody });
        if (typeof parsedBody.description === 'string') item.description = parsedBody.description;
        send(200, { iid: item.iid, title: item.title, description: item.description });
        return;
      }
    }

    if (req.method === 'GET' && pathname === projectBase + '/issues') {
      const stateFilter = url.searchParams.get('state');
      let list = Array.from(items.values());
      if (stateFilter) list = list.filter((it) => it.state === stateFilter);
      send(
        200,
        list.map((it) => ({
          iid: it.iid,
          title: it.title,
          state: it.state,
          issue_type: it.type.toLowerCase(),
          labels: Array.from(it.labels),
          milestone: null,
        })),
        // TASK #343: work_item_list (listIssues) goes through gitlab.cjs's
        // restPaginated, which now reads X-Next-Page rather than the
        // response's own length to decide "last page".
        { 'X-Next-Page': '' },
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

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_REPO_LABEL = 'repo::agent-core';

  // #688: work_item_update now reads the project's communication_language
  // (an absent file = English, independent of this machine's real
  // .claude/agent_config.md) and its cached project config.
  process.env.MCP_GITLAB_AGENT_CONFIG = path.join(workDir, 'agent-config-absent.md');
  const legacyProjectConfigPath = path.join(workDir, 'legacy-project-config.json');
  fs.writeFileSync(
    legacyProjectConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'kekrop-lab/agent-core/instructions',
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::agent-core' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = legacyProjectConfigPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  // ===== Case 1: each legacy shape reads back without error/fabrication ==
  const getNone = jsonOf(await workItemGet.handler({ iid: 101 }));
  assertTrue('none-format', getNone.dependsOn.format === 'legacy-none', JSON.stringify(getNone.dependsOn));
  assertTrue('none-entries-empty-array', Array.isArray(getNone.dependsOn.entries) && getNone.dependsOn.entries.length === 0, JSON.stringify(getNone.dependsOn));

  const getList = jsonOf(await workItemGet.handler({ iid: 102 }));
  assertTrue('list-format', getList.dependsOn.format === 'legacy-list', JSON.stringify(getList.dependsOn));
  assertTrue(
    'list-entries-unresolved-kind',
    getList.dependsOn.entries.length === 2 && getList.dependsOn.entries.every((e) => e.kind === 'unresolved'),
    JSON.stringify(getList.dependsOn),
  );
  assertTrue(
    'list-entries-links',
    getList.dependsOn.entries.map((e) => e.link).join(',') === '10,20',
    JSON.stringify(getList.dependsOn),
  );

  const getProse = jsonOf(await workItemGet.handler({ iid: 103 }));
  assertTrue('prose-format', getProse.dependsOn.format === 'legacy-prose', JSON.stringify(getProse.dependsOn));
  assertTrue('prose-entries-null-never-guessed', getProse.dependsOn.entries === null, JSON.stringify(getProse.dependsOn));

  const getAbsent = jsonOf(await workItemGet.handler({ iid: 104 }));
  assertTrue('absent-format', getAbsent.dependsOn.format === 'absent', JSON.stringify(getAbsent.dependsOn));
  assertTrue('absent-entries-null-never-fabricated-empty', getAbsent.dependsOn.entries === null, JSON.stringify(getAbsent.dependsOn));

  assertTrue(
    'absent-and-none-are-distinct-facts',
    JSON.stringify(getAbsent.dependsOn) !== JSON.stringify(getNone.dependsOn),
    JSON.stringify({ absent: getAbsent.dependsOn, none: getNone.dependsOn }),
  );

  // ===== Case 2: work_item_update upgrades a legacy item on write ========
  const updateRes = await workItemUpdate.handler({
    iid: 102,
    summary: 'Резюме list upgraded',
    summaryLanguage: 'ru',
    english: 'English body list upgraded\n\n## Done when\n\nThe item is upgraded.',
    dependsOn: [{ link: 10, kind: 'task' }, { link: 20, kind: 'issue' }],
  });
  assertTrue('update-upgrades-ok', updateRes.isError === false, JSON.stringify(updateRes));
  const getAfterUpdate = jsonOf(await workItemGet.handler({ iid: 102 }));
  assertTrue('update-upgrades-to-new-format', getAfterUpdate.dependsOn.format === 'new', JSON.stringify(getAfterUpdate.dependsOn));
  assertTrue(
    'update-upgrades-entries-round-trip',
    JSON.stringify(getAfterUpdate.dependsOn.entries) === JSON.stringify([{ link: 10, kind: 'task' }, { link: 20, kind: 'issue' }]),
    JSON.stringify(getAfterUpdate.dependsOn),
  );

  // Re-seed #102 back to its legacy shape for the migration-tool cases below
  // (the update above already proved write-upgrades; the migration tool's
  // own job is exercised fresh, independent of this case's mutation).
  items.get(102).description = '**RU:** Резюме list\n\n---\n\ndepends-on: 10, 20\n\nEnglish body list';
  putLog = [];

  // ===== Case 3: migrate dry-run — no write, exact report =================
  const dryRunRes = await workItemMigrateLegacy.handler({ dryRun: true, iids: [100, 101, 102, 103, 104, 200] });
  assertTrue('dry-run-ok', dryRunRes.isError === false, JSON.stringify(dryRunRes));
  const dryRun = jsonOf(dryRunRes);
  assertTrue('dry-run-no-writes', putLog.length === 0, JSON.stringify(putLog));
  assertTrue('dry-run-already-new', dryRun.alreadyNew.length === 1 && dryRun.alreadyNew[0] === 100, JSON.stringify(dryRun));
  assertTrue(
    'dry-run-would-migrate-none-and-list',
    dryRun.wouldMigrate.map((e) => e.iid).sort((x, y) => x - y).join(',') === '101,102',
    JSON.stringify(dryRun),
  );
  const cannotHandleIids = dryRun.cannotHandle.map((e) => e.iid).sort((x, y) => x - y);
  assertTrue('dry-run-cannot-handle-prose-and-absent', cannotHandleIids.join(',') === '103,104', JSON.stringify(dryRun));
  const proseEntry = dryRun.cannotHandle.find((e) => e.iid === 103);
  assertTrue('dry-run-prose-named-by-iid', proseEntry && proseEntry.title === 'Legacy prose', JSON.stringify(proseEntry));
  assertTrue('dry-run-prose-reason-mentions-prose', /prose/.test(proseEntry.reason), JSON.stringify(proseEntry));
  const absentEntry = dryRun.cannotHandle.find((e) => e.iid === 104);
  assertTrue(
    'dry-run-absent-reason-names-fabrication-refusal',
    absentEntry && /fabrication/.test(absentEntry.reason),
    JSON.stringify(absentEntry),
  );
  assertTrue(
    'dry-run-closed-item-skipped-not-cannot-handle',
    dryRun.skippedNotOpen.some((e) => e.iid === 200) && !cannotHandleIids.includes(200) && !dryRun.alreadyNew.includes(200),
    JSON.stringify(dryRun),
  );

  // ===== Case 4: migrate for real — writes only the migratable items =====
  const closedDescBefore = items.get(200).description;
  const proseDescBefore = items.get(103).description;
  const realRunRes = await workItemMigrateLegacy.handler({ dryRun: false, iids: [100, 101, 102, 103, 104, 200] });
  assertTrue('real-run-ok', realRunRes.isError === false, JSON.stringify(realRunRes));
  const realRun = jsonOf(realRunRes);
  assertTrue(
    'real-run-migrated-none-and-list-only',
    realRun.migrated.map((e) => e.iid).sort((x, y) => x - y).join(',') === '101,102',
    JSON.stringify(realRun),
  );
  assertTrue('real-run-writes-exactly-two', putLog.length === 2, JSON.stringify(putLog));
  assertTrue('real-run-closed-item-never-written', items.get(200).description === closedDescBefore, items.get(200).description);
  assertTrue(
    'real-run-prose-item-never-written-refused-named',
    items.get(103).description === proseDescBefore &&
      realRun.cannotHandle.some((e) => e.iid === 103 && /prose/.test(e.reason)),
    JSON.stringify({ desc: items.get(103).description, cannotHandle: realRun.cannotHandle }),
  );

  const getMigrated101 = jsonOf(await workItemGet.handler({ iid: 101 }));
  assertTrue('real-run-101-now-new-format', getMigrated101.dependsOn.format === 'new', JSON.stringify(getMigrated101.dependsOn));
  const getMigrated102 = jsonOf(await workItemGet.handler({ iid: 102 }));
  assertTrue(
    'real-run-102-now-new-format-resolved-kinds',
    getMigrated102.dependsOn.format === 'new' &&
      JSON.stringify(getMigrated102.dependsOn.entries) === JSON.stringify([{ link: 10, kind: 'task' }, { link: 20, kind: 'issue' }]),
    JSON.stringify(getMigrated102.dependsOn),
  );

  // The migrated item's RAW stub description (never re-parsed through the
  // legacy-tolerant reader, which would only ever report format:'new' and
  // hide a duplicate inside its own `english` field) must carry the new
  // fenced block and NOT still carry the raw legacy line next to it — the
  // review finding this Task's fix exists to close (a stub PUT was
  // reproduced leaving BOTH the old "depends-on:" line and the new fenced
  // block in the same body).
  const rawMigrated101 = items.get(101).description;
  const rawMigrated102 = items.get(102).description;
  assertTrue(
    'real-run-101-raw-body-has-new-block',
    /```kekrop-depends-on\/1/.test(rawMigrated101),
    rawMigrated101,
  );
  assertTrue(
    'real-run-101-raw-body-no-surviving-legacy-line',
    !/^[ \t]*depends-on:/im.test(rawMigrated101),
    rawMigrated101,
  );
  assertTrue(
    'real-run-102-raw-body-has-new-block',
    /```kekrop-depends-on\/1/.test(rawMigrated102),
    rawMigrated102,
  );
  assertTrue(
    'real-run-102-raw-body-no-surviving-legacy-line',
    !/^[ \t]*depends-on:/im.test(rawMigrated102),
    rawMigrated102,
  );

  // ===== Case 5: dryRun omitted refused; unresolved bare-iid refused =====
  const missingDryRun = await workItemMigrateLegacy.handler({ iids: [100] });
  assertTrue('missing-dry-run-refused', missingDryRun.isError === true, JSON.stringify(missingDryRun));

  items.get(101).description = '**RU:** Резюме\n\n---\n\ndepends-on: 9999\n\nEnglish';
  const unresolvedRes = await workItemMigrateLegacy.handler({ dryRun: true, iids: [101] });
  assertTrue('unresolved-bare-iid-ok-call', unresolvedRes.isError === false, JSON.stringify(unresolvedRes));
  const unresolved = jsonOf(unresolvedRes);
  assertTrue(
    'unresolved-bare-iid-reported-cannot-handle',
    unresolved.cannotHandle.length === 1 && unresolved.cannotHandle[0].iid === 101 && /does not exist/.test(unresolved.cannotHandle[0].reason),
    JSON.stringify(unresolved),
  );

  // ===== Case 6: summary and english independently carry the SAME raw ====
  // legacy line (round-2 review finding) — `summary !== english`, so a
  // `summary === english` gate would skip the summary strip entirely and
  // let its copy of the line survive, permanently, inside the rendered
  // header. The fix strips `summary` unconditionally instead.
  const dup105RunRes = await workItemMigrateLegacy.handler({ dryRun: false, iids: [105] });
  assertTrue('dup-summary-english-real-run-ok', dup105RunRes.isError === false, JSON.stringify(dup105RunRes));
  const dup105Run = jsonOf(dup105RunRes);
  assertTrue(
    'dup-summary-english-migrated',
    dup105Run.migrated.length === 1 && dup105Run.migrated[0].iid === 105,
    JSON.stringify(dup105Run),
  );
  // Assert on the RAW stub description directly — never the legacy-tolerant
  // read, which would report format:'new' and hide a duplicate folded
  // inside its own `english`/`summary` field (same rationale as Case 4's
  // raw check).
  const rawMigrated105 = items.get(105).description;
  assertTrue(
    'dup-summary-english-raw-body-has-new-block',
    /```kekrop-depends-on\/1/.test(rawMigrated105),
    rawMigrated105,
  );
  assertTrue(
    'dup-summary-english-raw-body-no-surviving-legacy-line-anywhere',
    !/^[ \t]*depends-on:/im.test(rawMigrated105),
    rawMigrated105,
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-legacy.test.sh cases passed (legacy-none/legacy-list/legacy-prose/absent read without ' +
      'fabrication, absent vs. legacy-none distinct, write-upgrades on update, migrate dry-run exact report with ' +
      'no writes, migrate real-run writes only mechanically-migratable items and refuses/names the prose item, ' +
      'closed items never touched, missing-dryRun and unresolved-bare-iid refusals, duplicate raw legacy line ' +
      'in both summary and english stripped from both, unconditionally)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"

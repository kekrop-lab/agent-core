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
# Picked up by the shared tests-core CI job (#250) via its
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
#  5h. #345: EVERY structural family (kind::/status::/issue::/repo::/
#      blocked/handoff::/review::/qa::) is refused through "labels", via the
#      ONE canonical source (structuralFamilyOf, tools/lib/user-label-
#      guard.cjs) label_add/label_remove already consulted — closing the gap
#      where this tool's own list never named handoff::/review::/qa:: at
#      all. "follow-up" is deliberately excluded from this list (its own
#      dedicated case below).
#  5b. "follow-up" (#269, a provenance marker per workflow.md §7 — see
#      tools/lib/user-label-guard.cjs) is refused when passed alongside a
#      milestone, and accepted without one.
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
#  5f. "follow-up" (#332, reversing #269's original stance): a non-empty
#      "dependsOn" naming a KNOWN, still-OPEN internal dependency is no
#      longer refused outright — it is ACCEPTED and the created item comes
#      back carrying "blocked", derived by the same shared machinery (#324)
#      every other item goes through.
#  5g. "follow-up" (#332): the same known dependency, but already CLOSED at
#      creation time, is accepted WITHOUT "blocked" — the milestone and
#      origin-reference refusals (5b-5e) still fire unchanged, and
#      "dependsOn: []" (the happy path after 5c) is still accepted.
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
#  9b2. #345: EVERY structural family (kind::/status::/issue::/repo::/
#      blocked/handoff::/review::/qa::), PLUS "follow-up" (no exception here
#      — unlike work_item_create), is refused through work_item_update's
#      "labels" argument, via the SAME canonical source as Case 5h. Before
#      #345 this tool had NO test anywhere passing it a "labels" argument at
#      all, and its own hand-maintained list never named handoff::/review::/
#      qa:: — the defect this Task exists to close.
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
#  12. #324's own "blocked" derivation matrix — every cell workflow.md §7's
#      "Creation-time consequence" names (empty depends-on; one/several
#      internal entries open/closed, task AND issue kind; an external
#      entry alone; an external entry alongside all-closed internal
#      entries — the cell most likely to be got wrong; an external entry
#      alongside an open internal entry), run for BOTH Task and Issue.
#      Each scenario also asserts the write shape: exactly one
#      label-mutating PUT per create, "blocked" (when derived) landing in
#      that SAME add_labels payload alongside the pre-existing
#      kind::/status::(or issue::)/repo:: labels, never a second, separate
#      call. The pre-existing happy-path case (6) and the follow-up happy
#      path (5b) are also asserted directly: the former derives "blocked"
#      (an open internal Task plus an external link), the latter never can
#      (an empty depends-on, by construction).
#  13. #324: the milestone assignment stays in the SAME write as the
#      derived "blocked" label, unaffected by the derivation.
#  14. #324 guard regressions: "blocked" passed through "labels" is STILL
#      refused now that it is also a derived output; an audit-found gap
#      (kind:: closed-vocabulary refusal, enforced since #249 but untested
#      anywhere in this repository before #324) is closed.
#  15. #324: item_block on an item work_item_create itself already derived
#      as blocked is idempotent and sends no redundant write — the two
#      mechanisms agree rather than fight.
#  16. #369: work_item_update recomputes "blocked" in the SAME call whenever
#      the update carries "dependsOn", via the SAME policy.deriveBlocked()
#      every other call site uses — mirroring item_unblock's own three
#      outcomes exactly, never "set the label to derived.blocked" directly:
#      16a. adding a dependency after the fact (a known-open internal Task)
#           SETS the label, in the same PUT's add_labels.
#      16b. dropping the last dependency ("dependsOn: []") CLEARS it, in the
#           same PUT's remove_labels.
#      16c. an item naming only an external/opaque reference whose label was
#           hand-cleared (the human prerogative workflow.md §3 describes,
#           simulated directly on the fixture — no tool here performs it,
#           and item_unblock itself refuses this exact case) is NOT restored
#           by a later, unrelated update naming the same external reference.
#      16d. the SAME external-only case, but starting from the label
#           genuinely PRESENT (no hand-clear): an unrelated update naming the
#           same external reference, with no open internal dependency, MUST
#           leave the label standing -- outcome (b) is a true no-op in BOTH
#           directions, not merely "was already absent, stayed absent" (16c
#           alone cannot distinguish a correct no-op from a regression that
#           blindly clears the label, since 16c's remove_labels is already a
#           no-op either way; see the mutation this case catches below).
#  17. #570: work_item_create's optional "estimateSeconds" — a SECOND,
#      physically separate request (GitLab's time_estimate is not a PUT
#      field) made only after the item already exists:
#      17a. a positive value sets it via the dedicated endpoint with the
#           REQUIRED "s" duration suffix (a bare unitless duration is HOURS
#           on real GitLab, not seconds — measured empirically; the stub
#           server refuses any other shape, so a regression that dropped the
#           suffix fails loudly here).
#      17b. 0 clears it via the DEDICATED reset endpoint, never "duration=0s".
#      17c. omitted entirely sends no second request at all, and the
#           returned object carries no "estimate" field.
#      17d/17e. a negative or fractional value is refused BEFORE anything is
#           created — nothing gets created half-formed.
#      17f. the estimate call itself fails AFTER the item already exists:
#           the whole call still succeeds (the item is real, its iid is
#           returned) and the failure is named explicitly in an "estimate"
#           field — never swallowed, never rolled back.
#  18. #570: work_item_update's own "estimateSeconds" — the same
#      dedicated-endpoint contract, run AFTER every other requested change
#      on an item that ALREADY exists (same ordering as Case 17):
#      18a. a positive value sets it alongside an ordinary title change in
#           the SAME call, proving the estimate write runs in addition to,
#           not instead of, the ordinary patchIssue path.
#      18b. 0 clears it via the dedicated reset endpoint.
#      18c. an invalid value is refused before any write — the item's title
#           (requested in the same call) stays untouched, no PUT is sent.
#      18d. the estimate call fails after the title change already applied:
#           the whole call still succeeds, the title change is real, and the
#           estimate failure is named explicitly.
#  19. #574: "follow-up" is TASK-ONLY (workflow.md §7's loose-end fork scopes
#      the marker to the Task branch; the Issue branch is an ordinary Issue,
#      never carrying it) — requesting it alongside "type": "Issue" is
#      refused, before either of the marker's own milestone/origin-reference
#      checks ever run, and nothing is created. An Issue-shaped loose end
#      (issue::backlog, no parent, no marker, a plain "#N" origin reference
#      in its own "english") still creates cleanly through the exact same
#      entry-status/label-set machinery every other Issue already uses.
#  20. #582: work_item_get surfaces the current assignee — {username, id}
#      for a genuinely assigned item, explicit null (never an absent key,
#      never a raw array) for one that has none. The actual mutation of the
#      assignee (status_transition/handoff_accept's own derivation) is
#      tests/mcp-gitlab-assignee.test.sh's own surface; this file only
#      proves the READ side against a directly-seeded fixture.
#  21. #688: the content checks never block a legitimate create/update --
#      every EXEMPTION is proven against the stub (the rules and their
#      refusals are tests/mcp-gitlab-work-item-checks.test.sh's surface):
#      with milestones required, a follow-up Task is created without one, an
#      ordinary Task is refused (nothing created) until it carries
#      "milestoneId" or "noMilestone": true; an Issue needs no Done-when
#      section while a Task without one is refused (nothing created);
#      work_item_update holds a Task's changed description to the same rule
#      (no write sent), never an Issue's, and never a title-only update; a
#      Russian project accepts a correct Russian summary on create and
#      update and refuses an English one.
#
# Usage: sh tests/mcp-gitlab-work-items.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-CONF-9 — usesMilestones refusal
#   MCP-WI-1 — work items created and read through GraphQL
#   MCP-WI-2 — children come from the hierarchy widget
#   MCP-WI-3 — state is compared in the GraphQL OPEN/CLOSED vocabulary
#   MCP-WI-4 — labels are added or removed individually
#   MCP-WI-36 — work_item_update refuses to take the last open Task out of an issue::planned Issue
#   MCP-WI-37 — work_item_create with park creates a Task already parked with its question posted
#   MCP-WI-7 — work_item_update keeps relates_to links in step with dependsOn
#   MCP-WI-8 — assigning a parent that is still a dependency is refused
#   MCP-WI-9 — a GitLab-side parent refusal reports what was already written
#   MCP-WI-10 — work_item_create links its dependencies after the item exists
#   MCP-WI-11 — work_item_links lists links and reports divergence
#   MCP-WI-12 — work_item_link_remove removes one relates_to link
#   MCPT-31 - work_item_get returns one Task or Issue parsed into parts (with mcp-gitlab-legacy and mcp-gitlab-assignee)
#   MCPT-32 - work_item_list: an invalid state is refused naming it (no-parent path: tests/mcp-gitlab-work-item-list-state.test.sh, bug #804)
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-work-items-test.$$)"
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
// #324: item_block, loaded here (not only in tests/mcp-gitlab-status.test.sh)
// specifically to prove idempotency against an item work_item_create ITSELF
// already derived as blocked — the interaction between the two tools, not
// item_block in isolation (already covered on its own by the status suite).
const itemBlock = loadTool('item-block.cjs');
// #645 (child of Issue #643): work_item_links (read) and its Architect-only
// removal sibling.
const workItemLinks = loadTool('work-item-links.cjs');
const workItemLinkRemove = loadTool('work-item-link-remove.cjs');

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
  [7, { id: 7, title: 'v1.1', state: 'active' }],
]);

function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}
function iidFromGidWI(gid) {
  const m = /\/(\d+)$/.exec(String(gid));
  return m ? Number(m[1]) : null;
}

const items = new Map();
function seed(iid, type, title, labels, parentIid, assignee) {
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
    // #570: GitLab's own time_estimate fields — 0/null are its own "unset"
    // shape, matched here for the same reason the milestone fixture matches
    // GitLab's own null-vs-absent shape.
    timeEstimate: 0,
    humanTimeEstimate: null,
    // agent-core Task #582: {id, username} or null — this file's own tools
    // never SET this (that is status-transition.cjs/handoff-accept.cjs's
    // own surface, covered by tests/mcp-gitlab-assignee.test.sh); it exists
    // here only so work_item_get's own READ side has a genuinely assigned
    // fixture to prove against, alongside every other item's default
    // (unassigned) null.
    assignee: assignee || null,
  });
}
seed(10, 'Issue', 'Parent Issue', ['kind::chore', 'issue::backlog', REPO_LABEL]);
seed(11, 'Task', 'Wrong-type parent candidate', ['kind::chore', 'status::backlog', REPO_LABEL], 10);
seed(12, 'Task', 'Closed child of parent Issue (#286 parent+state filter)', ['kind::chore', 'status::impl', REPO_LABEL], 10);
items.get(12).state = 'closed';
seed(20, 'Task', 'Dependency A', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(21, 'Issue', 'Dependency B', ['kind::chore', 'issue::backlog', REPO_LABEL]);
// #324: closed counterparts of 20/21 — the blocked-derivation matrix needs
// at least one OPEN and one CLOSED internal dependency of EACH kind (task
// AND issue) to exercise every cell workflow.md §7's rule names.
seed(22, 'Task', 'Dependency A (closed)', ['kind::chore', 'status::impl', REPO_LABEL]);
items.get(22).state = 'closed';
seed(23, 'Issue', 'Dependency B (closed)', ['kind::chore', 'issue::resolved', REPO_LABEL]);
items.get(23).state = 'closed';
// agent-core Task #582: a genuinely assigned fixture — work_item_get's own
// dedicated read-side case (Case 20 below) proves it comes back as
// {username, id}, never a raw array, alongside 10/11/12/20/21/22/23 above
// each proving the unassigned "explicit null" default the same case checks.
seed(24, 'Task', 'Assigned to a project member (#582 read side)', ['kind::chore', 'status::impl', REPO_LABEL], null, {
  id: 502,
  username: 'stub-coder',
});
// #645 (child of Issue #643): fixtures for work_item_links/work_item_link_remove.
seed(40, 'Task', 'No-links source (#645)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(41, 'Task', 'Divergence source (#645)', ['kind::chore', 'status::backlog', REPO_LABEL]);
// A real fenced kekrop-depends-on/1 block, written directly (bypassing
// work_item_create) so the two internal entries below can be left partially
// UNLINKED on purpose — createRelatesToLinks would otherwise link every
// internal entry automatically, defeating the "dependsOnNotLinked" half of
// this fixture.
items.get(41).description = 'Body text.\n\n```kekrop-depends-on/1\n[{"link":20,"kind":"task"},{"link":21,"kind":"issue"}]\n```';
seed(42, 'Task', 'Unparseable legacy depends-on (#645)', ['kind::chore', 'status::backlog', REPO_LABEL]);
items.get(42).description = 'Intro text.\n\ndepends-on: not a clean parseable list\n\nMore text.';
seed(43, 'Task', 'Remove-target A (#645)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(44, 'Task', 'Remove-target B (#645)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(45, 'Task', 'Non-relates_to link target (#645)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(50, 'Task', 'Reverse-direction source (#645, no dependsOn of its own)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(51, 'Task', 'Reverse-direction target (#645, depends on #50)', ['kind::chore', 'status::backlog', REPO_LABEL]);
items.get(51).description = 'Body text.\n\n```kekrop-depends-on/1\n[{"link":50,"kind":"task"}]\n```';

// #646 (child of Issue #643): fixtures for work_item_update's own
// RELATED-link sync + parent pre-check.
seed(60, 'Task', 'Sync base (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(61, 'Task', 'Sync dep A (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(64, 'Task', 'Sync stray link target (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(66, 'Task', 'Self-heal base (#646, dependsOn names #61 but no link exists yet)', ['kind::chore', 'status::backlog', REPO_LABEL]);
items.get(66).description = 'Body text.\n\n```kekrop-depends-on/1\n[{"link":61,"kind":"task"}]\n```';
seed(75, 'Task', 'Partial-failure item (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(76, 'Task', 'Partial-failure dep old (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
items.get(75).description = 'Body text.\n\n```kekrop-depends-on/1\n[{"link":76,"kind":"task"}]\n```';
seed(77, 'Task', 'Partial-failure dep new (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(80, 'Task', 'Parent precheck source - in dependsOn (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(82, 'Issue', 'Parent precheck target Issue - in dependsOn (#646)', ['kind::chore', 'issue::backlog', REPO_LABEL]);
items.get(80).description = 'Body text.\n\n```kekrop-depends-on/1\n[{"link":82,"kind":"issue"}]\n```';
seed(83, 'Task', 'Parent precheck source - stray link (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(84, 'Issue', 'Parent precheck target Issue - stray link (#646)', ['kind::chore', 'issue::backlog', REPO_LABEL]);
seed(90, 'Task', 'Incident repro base (#646)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(91, 'Issue', 'Incident repro parent Issue (#646)', ['kind::chore', 'issue::backlog', REPO_LABEL]);
items.get(90).description = 'Body text.\n\n```kekrop-depends-on/1\n[{"link":91,"kind":"issue"}]\n```';
// #646 rework r1 (Reviewer, MR !692, Critical): the pre-check ALLOWS this
// call through (the proposed parent, #94, is neither in the effective
// dependsOn nor linked) but the simulated GraphQL mutation still refuses
// for an unrelated reason — proving the refusal carries "linkSync"/
// "primaryUpdateApplied" for a failure OUTSIDE the pre-check's own two
// cases, not only the two it already detects.
seed(92, 'Task', 'Outside-precheck parent-failure source (#646 r1)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(93, 'Task', 'Outside-precheck dependency (#646 r1)', ['kind::chore', 'status::backlog', REPO_LABEL]);
seed(94, 'Issue', 'Outside-precheck valid parent Issue (#646 r1)', ['kind::chore', 'issue::backlog', REPO_LABEL]);
items.get(92).description = 'Body text.\n\n```kekrop-depends-on/1\n[{"link":93,"kind":"task"}]\n```';

let nextIid = 100;

// #645: a global store of RELATED links, keyed by an opaque "issue_link_id"
// (real GitLab: one row visible from BOTH ends of the link, each end
// reporting the SAME issue_link_id — never a per-direction id). Cross-project
// links reference a target this stub project does not itself hold (no
// `items.get` lookup for that end) — exactly work_item_links'/
// work_item_link_remove's own "outside this server's own reach" case.
const issueLinksStore = [];
let nextLinkId = 500;
function addLink(aIid, aProjectId, bIid, bProjectId, linkType) {
  const aItem = aProjectId === PROJECT_ID ? items.get(aIid) : null;
  const bItem = bProjectId === PROJECT_ID ? items.get(bIid) : null;
  const id = nextLinkId++;
  issueLinksStore.push({
    id,
    aIid,
    aProjectId,
    aTitle: aItem ? aItem.title : 'cross-project item',
    aState: aItem ? aItem.state : 'opened',
    bIid,
    bProjectId,
    bTitle: bItem ? bItem.title : 'cross-project item',
    bState: bItem ? bItem.state : 'opened',
    linkType,
  });
  return id;
}
// #646 (child of Issue #643): links pre-existing BEFORE any work_item_update
// call runs in Case 23 below — mirrors how a real project accumulates
// RELATED links over time, and lets the sync/pre-check assertions reason
// about state that already existed.
addLink(75, PROJECT_ID, 76, PROJECT_ID, 'relates_to');
addLink(83, PROJECT_ID, 84, PROJECT_ID, 'relates_to');
addLink(90, PROJECT_ID, 91, PROJECT_ID, 'relates_to');
addLink(92, PROJECT_ID, 93, PROJECT_ID, 'relates_to');
const deleteLinkRequests = [];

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
      // agent-core Task #582: WorkItemWidgetAssignees — empty when
      // unassigned (every item's own default), one entry when seeded with
      // one (item 24).
      { assignees: { nodes: item.assignee ? [{ id: 'gid://gitlab/User/' + item.assignee.id, username: item.assignee.username }] : [] } },
    ],
  };
}

const linkRequests = [];
// #324: every REST PUT to /issues/:iid — the one write-shape assertion this
// Task's own Scope demands ("exactly one label-mutating request per
// create"; "blocked arrives in the SAME add_labels payload as
// kind::/status::/repo::"). Recorded here rather than only inferred from
// the final label set, so a regression to a second, follow-up PUT (the
// exact failure mode §7's "same creation step" wording exists to close)
// would be caught even if the final labels still happened to come out
// right.
const issuePutRequests = [];

// #282: patchIssue's own description post-write verify — one-shot mangle
// toggle, same idiom as tests/mcp-gitlab-client.test.sh's own mangleNextEcho.
let mangleNextIssueDescriptionRefetch = false;

// #570: every time_estimate/reset_time_estimate request this stub receives,
// in order — proves setTimeEstimate's own request shape (the "s" suffix,
// the dedicated reset endpoint for 0) without inferring it back from the
// item's own stored fields alone. A one-shot toggle, same idiom as
// mangleNextIssueDescriptionRefetch above, forces the NEXT estimate request
// (either endpoint) to fail with a 500 — the case that forces the estimate
// call to fail after a successful create/update, per #570's own "Done when".
const estimateRequests = [];
let forceNextEstimateFailure = false;

// #646: a one-shot toggle, same idiom as forceNextEstimateFailure above,
// forces the NEXT relates_to link write (POST .../links OR DELETE
// .../links/:id, whichever the sync attempts first) to fail with a 500 —
// proves work_item_update's own RELATED-link sync reports a partial failure
// honestly rather than swallowing it or failing the whole call.
let forceNextLinkFailure = false;

// #1048: the notes the stub holds, and the one-shot toggle failing the NEXT note POST.
const notesStore = new Map();
let nextNoteId = 9000;
let forceNextNoteFailure = false;

// #646 rework r1 (Reviewer, MR !692, Critical): a one-shot toggle forcing
// the NEXT workItemUpdate hierarchy-widget GraphQL mutation to refuse for a
// reason OUTSIDE the up-front pre-check's own two cases (never "still
// linked", never "still in dependsOn") — simulating any other GitLab-side
// hierarchy rule (a cyclic hierarchy, a closed item, ...) the pre-check
// never claimed to cover. Checked BEFORE the "stillLinked" business-rule
// check in handleGraphQL's own workItemUpdate branch, so it fires
// regardless of the link/dependsOn state the call is otherwise reasoning
// about.
let forceNextParentAssignmentFailure = false;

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
    if (input.hierarchyWidget && input.hierarchyWidget.parentId) {
      const proposedParentIid = iidFromGidWI(input.hierarchyWidget.parentId);
      // #646 rework r1: a forced, UNRELATED hierarchy refusal — checked
      // FIRST, before the "stillLinked" business rule below, so a test can
      // arm it against a call the pre-check itself would otherwise ALLOW
      // through (proving the refusal path this rework round adds handles a
      // reason the pre-check never claimed to cover).
      if (forceNextParentAssignmentFailure) {
        forceNextParentAssignmentFailure = false;
        return {
          data: {
            workItemUpdate: {
              workItem: null,
              errors: ['simulated GitLab hierarchy refusal unrelated to linking (#646 rework r1 test)'],
            },
          },
        };
      }
      // #646: mirrors GitLab's own REAL refusal (Issue #643's own quoted
      // incident: "#103 cannot be added: cannot assign a linked work item as
      // a parent") whenever a same-project relates_to link still exists
      // between the two — so a work-item-update.cjs regression that runs the
      // parent assignment BEFORE the RELATED-link sync is actually caught by
      // this suite's own end-to-end call, not merely documented in prose.
      const stillLinked = issueLinksStore.some(
        (l) =>
          l.linkType === 'relates_to' &&
          ((l.aIid === targetIid && l.aProjectId === PROJECT_ID && l.bIid === proposedParentIid && l.bProjectId === PROJECT_ID) ||
            (l.bIid === targetIid && l.bProjectId === PROJECT_ID && l.aIid === proposedParentIid && l.aProjectId === PROJECT_ID)),
      );
      if (stillLinked) {
        return {
          data: {
            workItemUpdate: {
              workItem: null,
              errors: [`#${proposedParentIid} cannot be added: cannot assign a linked work item as a parent`],
            },
          },
        };
      }
    }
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
      const sourceIid = Number(linksMatch[1]);
      linkRequests.push({ sourceIid, body: parsedBody });
      // #646: same one-shot forced-failure idiom as time_estimate below —
      // checked BEFORE the write actually lands in issueLinksStore, so a
      // forced failure here leaves no trace of the link the caller was
      // trying to create, exactly like a real failed POST would.
      if (forceNextLinkFailure) {
        forceNextLinkFailure = false;
        send(500, { message: 'stub: forced relates_to link POST failure (#646)' });
        return;
      }
      // #645: also record this link in the queryable store, so a happy-path
      // create's own relates_to link (createRelatesToLinks) is visible to a
      // later work_item_links GET, same as a real GitLab instance would show.
      addLink(sourceIid, PROJECT_ID, parsedBody.target_issue_iid, parsedBody.target_project_id, parsedBody.link_type);
      send(201, { link_type: parsedBody.link_type });
      return;
    }

    // #645: GET .../issues/:iid/links (work_item_links' own read) — returns
    // the OTHER end of every link this iid participates in, whichever
    // project it lives in.
    if (req.method === 'GET' && linksMatch) {
      const iid = Number(linksMatch[1]);
      if (!items.has(iid)) {
        send(404, { message: '404 Issue Not Found' });
        return;
      }
      const rows = issueLinksStore.filter(
        (l) => (l.aIid === iid && l.aProjectId === PROJECT_ID) || (l.bIid === iid && l.bProjectId === PROJECT_ID),
      );
      const out = rows.map((l) => {
        const mine = l.aIid === iid && l.aProjectId === PROJECT_ID;
        const other = mine
          ? { iid: l.bIid, projectId: l.bProjectId, title: l.bTitle, state: l.bState }
          : { iid: l.aIid, projectId: l.aProjectId, title: l.aTitle, state: l.aState };
        return {
          iid: other.iid,
          project_id: other.projectId,
          title: other.title,
          state: other.state,
          issue_link_id: l.id,
          link_type: l.linkType,
        };
      });
      send(200, out);
      return;
    }

    // #645: DELETE .../issues/:iid/links/:issue_link_id (work_item_link_remove).
    const linkDeleteMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/links\\/(\\d+)$'),
    );
    if (req.method === 'DELETE' && linkDeleteMatch) {
      const iid = Number(linkDeleteMatch[1]);
      const linkId = Number(linkDeleteMatch[2]);
      deleteLinkRequests.push({ iid, linkId });
      // #646: same one-shot forced-failure idiom as the POST handler above —
      // checked BEFORE the real removal, so a forced failure leaves the link
      // genuinely still in issueLinksStore, exactly like a real failed
      // DELETE would.
      if (forceNextLinkFailure) {
        forceNextLinkFailure = false;
        send(500, { message: 'stub: forced relates_to link DELETE failure (#646)' });
        return;
      }
      const idx = issueLinksStore.findIndex(
        (l) => l.id === linkId && ((l.aIid === iid && l.aProjectId === PROJECT_ID) || (l.bIid === iid && l.bProjectId === PROJECT_ID)),
      );
      if (idx === -1) {
        send(404, { message: '404 Issue Link Not Found' });
        return;
      }
      const [removed] = issueLinksStore.splice(idx, 1);
      send(200, { link_type: removed.linkType });
      return;
    }

    // #570: GitLab's own DEDICATED time-tracking endpoints — never a PUT
    // field (see work-items.cjs's own setTimeEstimate header for why). The
    // stub deliberately answers with a REALISTIC shape (time_estimate,
    // human_time_estimate) rather than an echo, and REJECTS a unitless
    // duration exactly like real GitLab's own duration parser does not
    // treat as seconds — this test only ever sends the "<n>s"-suffixed form
    // (setTimeEstimate's own contract), so a regression that dropped the
    // suffix would show up as a wrong stored value here, not a silent pass.
    const timeEstimateMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/time_estimate$'),
    );
    if (req.method === 'POST' && timeEstimateMatch) {
      const iid = Number(timeEstimateMatch[1]);
      const item = items.get(iid);
      const duration = url.searchParams.get('duration');
      estimateRequests.push({ iid, endpoint: 'time_estimate', duration });
      if (forceNextEstimateFailure) {
        forceNextEstimateFailure = false;
        send(500, { message: 'stub: forced time_estimate failure (#570)' });
        return;
      }
      if (!item) {
        send(404, { message: '404 Issue Not Found' });
        return;
      }
      const secondsMatch = /^([0-9]+)s$/.exec(String(duration || ''));
      if (!secondsMatch) {
        // Real GitLab treats a unitless number as HOURS, not seconds
        // (#570's own live-instance measurement) — the stub refuses outright
        // instead of silently reproducing that footgun, since every real
        // caller of setTimeEstimate always sends the "s"-suffixed form.
        send(400, { message: 'stub: duration "' + duration + '" is not in the "<n>s" shape this test ever sends' });
        return;
      }
      item.timeEstimate = Number(secondsMatch[1]);
      item.humanTimeEstimate = item.timeEstimate + 's';
      send(200, { time_estimate: item.timeEstimate, total_time_spent: 0, human_time_estimate: item.humanTimeEstimate, human_total_time_spent: null });
      return;
    }

    const resetTimeEstimateMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/reset_time_estimate$'),
    );
    if (req.method === 'POST' && resetTimeEstimateMatch) {
      const iid = Number(resetTimeEstimateMatch[1]);
      const item = items.get(iid);
      estimateRequests.push({ iid, endpoint: 'reset_time_estimate', duration: null });
      if (forceNextEstimateFailure) {
        forceNextEstimateFailure = false;
        send(500, { message: 'stub: forced reset_time_estimate failure (#570)' });
        return;
      }
      if (!item) {
        send(404, { message: '404 Issue Not Found' });
        return;
      }
      item.timeEstimate = 0;
      item.humanTimeEstimate = null;
      send(200, { time_estimate: 0, total_time_spent: 0, human_time_estimate: null, human_total_time_spent: null });
      return;
    }

    // #1048: notes (the park question work_item_create posts) — POST stores, the post-write verify GET reads it
    // back; a one-shot toggle forces the NEXT POST to fail after the item and its label move already exist.
    const noteMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes(?:\\/(\\d+))?$'));
    if (noteMatch) {
      const noteIid = Number(noteMatch[1]);
      if (req.method === 'POST') {
        if (forceNextNoteFailure) {
          forceNextNoteFailure = false;
          send(500, { message: 'stub: forced note POST failure (#1048)' });
          return;
        }
        const id = nextNoteId++;
        notesStore.set(id, { id, iid: noteIid, body: parsedBody.body });
        send(201, { id, body: parsedBody.body });
        return;
      }
      if (req.method === 'GET' && noteMatch[2]) {
        const n = notesStore.get(Number(noteMatch[2]));
        if (!n) send(404, { message: '404 Note Not Found' });
        else send(200, { id: n.id, body: n.body });
        return;
      }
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
        issuePutRequests.push({ iid, body: parsedBody });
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
      globalThis.__lastIssuesStateParam = stateFilter; // lets a case see what state value reached GitLab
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
        // TASK #343: work_item_list (listIssues/restPaginated) now reads
        // X-Next-Page rather than the response's own length to decide "last
        // page".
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

// #688: every Task body must carry a completion-condition section; this
// suffix is appended wherever a fixture body is meant to be a valid Task body
// (the dedicated #688 cases below build their own bodies explicitly).
const DONE_WHEN = '\n\n## Done when\n\nThe case passes.';

function validCreateArgs(overrides) {
  return Object.assign(
    {
      type: 'Task',
      title: 'A new Task',
      kind: 'chore',
      status: 'status::backlog',
      dependsOn: [],
      summary: 'English body' + DONE_WHEN,
      summaryLanguage: 'en',
      english: 'English body' + DONE_WHEN,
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

  // #688: work_item_create/work_item_update read the project's own
  // communication_language (a deliberately ABSENT file here = English,
  // independent of this machine's real .claude/agent_config.md) and its
  // cached project config (`workItems`). Milestones are NOT required by
  // default here; the #688 cases flip workItemsConfig() on explicitly.
  const NO_AGENT_CONFIG = path.join(workDir, 'agent-config-absent.md');
  process.env.MCP_GITLAB_AGENT_CONFIG = NO_AGENT_CONFIG;
  const workItemsProjectConfigPath = path.join(workDir, 'work-items-project-config.json');
  fs.writeFileSync(
    workItemsProjectConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: REPO_LABEL },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = workItemsProjectConfigPath;
  const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
  ctxLib.loadAndCacheProjectConfig();
  // The cached object is returned by reference, so a case can switch the
  // optional `workItems` block on and off without a second process.
  function setWorkItemsConfig(block) {
    const cfg = ctxLib.getProjectConfig();
    if (block === undefined) delete cfg.workItems;
    else cfg.workItems = block;
  }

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

  // ===== Case 3b (#1045): any open milestone is accepted — a later open version milestone (id 7) beside v1.0 (id 5)
  const laterOpenMilestone = await workItemCreate.handler(validCreateArgs({ title: 'Task in a later open milestone (#1045)', milestoneId: 7 }));
  assertTrue(
    'create-later-open-milestone-accepted',
    laterOpenMilestone.isError !== true,
    JSON.stringify(laterOpenMilestone),
  );
  // The recorded milestone is the property: an ignored milestoneId would leave the item without one.
  assertTrue(
    'create-later-open-milestone-recorded',
    items.get(jsonOf(laterOpenMilestone).iid).milestoneId === 7,
    JSON.stringify(jsonOf(laterOpenMilestone)),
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

  // ===== Case 5h (#345): EVERY structural family refused through "labels",
  // via the ONE canonical source (structuralFamilyOf,
  // tools/lib/user-label-guard.cjs) label_add/label_remove already
  // consulted — closing the gap where this tool carried its OWN,
  // independently-maintained list that simply never named handoff::/
  // review::/qa:: at all (found by the Reviewer of MR !376, #341, while
  // checking an unrelated claim). "follow-up" is deliberately NOT in this
  // list — Case 5b below is its own dedicated, narrower exception, since
  // creation is the one place it may legitimately be requested.
  const structuralFamilyLabelsCreate = [
    'kind::chore',
    'status::impl',
    'issue::planned',
    REPO_LABEL,
    'blocked',
    'handoff::done',
    'review::approved',
    'qa::passed',
  ];
  for (const structuralLabel of structuralFamilyLabelsCreate) {
    const structuralRes = await workItemCreate.handler(validCreateArgs({ labels: [structuralLabel] }));
    assertTrue(
      'create-structural-family-refused-' + structuralLabel,
      structuralRes.isError === true,
      'expected work_item_create to refuse label "' + structuralLabel + '" — got: ' + JSON.stringify(structuralRes),
    );
  }

  // ===== Case 19 (#574): "follow-up" is TASK-ONLY — refused outright on an
  // Issue, checked BEFORE the milestone/origin-reference invariants below
  // (an Issue with a milestone AND the marker would otherwise report the
  // wrong reason). Nothing is created.
  const followUpOnIssueBeforeCount = items.size;
  const followUpOnIssueBody = 'Loose end too big for one Task. #42 is the origin.';
  const followUpOnIssue = await workItemCreate.handler(
    validCreateArgs({
      type: 'Issue',
      status: 'issue::backlog',
      title: 'Not a follow-up, an Issue',
      labels: ['follow-up'],
      summary: followUpOnIssueBody,
      english: followUpOnIssueBody,
    }),
  );
  assertTrue(
    'create-follow-up-on-issue-refused',
    followUpOnIssue.isError === true && /only marks a Task/.test(textOf(followUpOnIssue)),
    JSON.stringify(followUpOnIssue),
  );
  assertTrue(
    'create-follow-up-on-issue-nothing-created',
    items.size === followUpOnIssueBeforeCount,
    'an item was created despite the refusal',
  );

  // ===== Case 19 (#574): an Issue-shaped loose end (no marker, just
  // issue::backlog plus a plain "#N" origin reference) creates cleanly ====
  const issueLooseEndBody = 'Found while working #42, does not fit in one Task.';
  const issueLooseEndRes = await workItemCreate.handler(
    validCreateArgs({
      type: 'Issue',
      status: 'issue::backlog',
      title: 'A loose end too big for one Task',
      summary: issueLooseEndBody,
      english: issueLooseEndBody,
    }),
  );
  assertTrue('create-issue-loose-end-ok', issueLooseEndRes.isError === false, JSON.stringify(issueLooseEndRes));
  if (issueLooseEndRes.isError === false) {
    const issueLooseEnd = jsonOf(issueLooseEndRes);
    assertTrue(
      'create-issue-loose-end-status',
      issueLooseEnd.labels.status === 'issue::backlog',
      JSON.stringify(issueLooseEnd.labels),
    );
    assertTrue(
      'create-issue-loose-end-no-marker',
      !(issueLooseEnd.labels.others || []).includes('follow-up'),
      JSON.stringify(issueLooseEnd.labels),
    );
    assertTrue('create-issue-loose-end-no-parent', issueLooseEnd.parent === null, JSON.stringify(issueLooseEnd));
  }

  // ===== Case 5b: "follow-up" (#269) — a PROVENANCE marker, refused when it
  // would carry a milestone (workflow.md §7's own creation-time invariant:
  // a follow-up is by definition unscheduled), accepted when the item
  // genuinely has none. This is the oracle case that fails if #269's
  // milestone enforcement is removed.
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

  // ===== Case 5f (#332): a follow-up's "dependsOn" is no longer refused
  // outright merely for being non-empty — workflow.md §7 bans an INFERRED
  // dependency, not the field itself, and #332 dropped this tool's blanket
  // refusal accordingly. A follow-up naming a KNOWN, still-OPEN internal
  // dependency (iid 20, seeded above) is ACCEPTED and comes back carrying
  // "blocked" — derived by the SAME machinery (#324) every other item goes
  // through, never a follow-up-specific carve-out. This is the oracle case
  // that fails if the old blanket "dependsOn: []" refusal for follow-up is
  // reintroduced: the call would refuse instead of creating an item.
  const followUpKnownOpenDep = await workItemCreate.handler(
    validCreateArgs({
      title: 'Follow-up with a known open dependency',
      labels: ['follow-up'],
      dependsOn: [{ link: 20, kind: 'task' }],
      summary: 'Follow-up of #123 — overlaps the file surface #20 is still editing.' + DONE_WHEN,
      english: 'Follow-up of #123 — overlaps the file surface #20 is still editing.' + DONE_WHEN,
    }),
  );
  assertTrue(
    'create-follow-up-known-open-dep-ok',
    followUpKnownOpenDep.isError === false,
    JSON.stringify(followUpKnownOpenDep),
  );
  if (followUpKnownOpenDep.isError === false) {
    const created = jsonOf(followUpKnownOpenDep);
    assertTrue(
      'create-follow-up-known-open-dep-label-present',
      created.labels && Array.isArray(created.labels.others) && created.labels.others.includes('follow-up'),
      JSON.stringify(created.labels),
    );
    assertTrue(
      'create-follow-up-known-open-dep-blocked',
      created.labels.blocked === true,
      JSON.stringify(created.labels),
    );
    assertTrue(
      'create-follow-up-known-open-dep-records-dependency',
      created.dependsOn.format === 'new' &&
        Array.isArray(created.dependsOn.entries) &&
        created.dependsOn.entries.length === 1,
      JSON.stringify(created.dependsOn),
    );
  }

  // ===== Case 5g (#332): the same known dependency, but already CLOSED at
  // creation time (iid 22, seeded above) — accepted, and NOT blocked, since
  // an already-closed bare-iid dependency derives "blocked: false" exactly
  // like it would for any other item (#324's own derivation matrix, Case
  // 12). This is the oracle case that fails if a follow-up's "blocked"
  // derivation were ever special-cased instead of reusing the shared rule.
  const followUpKnownClosedDep = await workItemCreate.handler(
    validCreateArgs({
      title: 'Follow-up with a known, already-closed dependency',
      labels: ['follow-up'],
      dependsOn: [{ link: 22, kind: 'task' }],
      summary: 'Follow-up of #123 — the file surface #22 was editing, now closed.' + DONE_WHEN,
      english: 'Follow-up of #123 — the file surface #22 was editing, now closed.' + DONE_WHEN,
    }),
  );
  assertTrue(
    'create-follow-up-known-closed-dep-ok',
    followUpKnownClosedDep.isError === false,
    JSON.stringify(followUpKnownClosedDep),
  );
  if (followUpKnownClosedDep.isError === false) {
    const created = jsonOf(followUpKnownClosedDep);
    assertTrue(
      'create-follow-up-known-closed-dep-not-blocked',
      created.labels.blocked === false,
      JSON.stringify(created.labels),
    );
  }

  // Cases 5f/5g each created a real item on success — re-baseline the
  // "nothing created" count the refusal cases below compare against, or
  // their own assertions would fail against the two genuine successes above.
  const followUpAfterDepCasesCount = items.size;

  // ===== Case 5c: "follow-up" (#269 rework round 1) — the origin invariant
  // (workflow.md §7: "Its origin ... is named in its description as a plain
  // `#N` reference, never a closing keyword"). This is the oracle case that
  // fails if the origin-reference enforcement is removed: with
  // hasPlainOriginReference's call site deleted from work-item-create.cjs
  // (leaving only the milestone check behind), both refusals below stop
  // happening and the calls succeed instead.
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
  assertTrue('create-follow-up-no-reference-nothing-created', items.size === followUpAfterDepCasesCount, 'an item was created despite the refusal');

  // A reference IS present, but only inside a closing-keyword phrase — still
  // refused, since §7 requires the reference to never be a closing keyword.
  const followUpClosingKeywordOnly = await workItemCreate.handler(
    validCreateArgs({
      title: 'Follow-up whose only reference is a closing keyword',
      labels: ['follow-up'],
      summary: 'Fixes #123 in the payment flow.' + DONE_WHEN,
      english: 'Fixes #123 in the payment flow.' + DONE_WHEN,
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
    items.size === followUpAfterDepCasesCount,
    'an item was created despite the refusal',
  );

  // Happy path (#332: dependsOn: [] must still be accepted — validCreateArgs'
  // own default, not overridden here): follow-up with no milestone, the
  // ordinary empty depends-on, AND a plain (non-closing-keyword) "#N" origin
  // reference in "english" succeeds.
  const followUpHappy = await workItemCreate.handler(
    validCreateArgs({
      title: 'A genuine follow-up',
      labels: ['follow-up'],
      summary: 'Follow-up of #123 — a genuine unplanned addition found mid-run.' + DONE_WHEN,
      english: 'Follow-up of #123 — a genuine unplanned addition found mid-run.' + DONE_WHEN,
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
    // An empty depends-on list can never derive "blocked" (no internal
    // entry, no external entry) — asserted directly here rather than only
    // inferred. Unlike before #332, this is no longer a GUARANTEE the tool
    // enforces for every follow-up (Case 5f above now derives "blocked: true"
    // for one with a known open dependency); it is simply what "dependsOn: []"
    // itself always derives, for any item.
    assertTrue('create-follow-up-happy-never-blocked', followUpCreated.labels.blocked === false, JSON.stringify(followUpCreated.labels));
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
      summary: 'Follow-up of kekrop-lab/other-project#123.' + DONE_WHEN,
      english: 'Follow-up of kekrop-lab/other-project#123.' + DONE_WHEN,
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
      validCreateArgs({ title: 'Follow-up accepted shape: ' + english, labels: ['follow-up'], summary: english + DONE_WHEN, english: english + DONE_WHEN }),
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
      validCreateArgs({ title: 'Follow-up refused shape: ' + english, labels: ['follow-up'], summary: english + DONE_WHEN, english: english + DONE_WHEN }),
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
  // linkRequests already carries entries from cases 5f/5g above (#332: a
  // follow-up's own known-dependency links) — re-baseline here so this
  // case's own "exactly one link, for THIS create" assertion below is not
  // fooled by requests those earlier, unrelated creates made.
  const linkRequestsBeforeCase6 = linkRequests.length;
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
  // #324: this happy path's own dependsOn (an open internal Task #20 PLUS
  // an external link) is exactly the cell that must derive "blocked" —
  // asserted here rather than only in the dedicated matrix below, so the
  // pre-existing happy-path case itself proves the two mechanisms agree.
  assertTrue('create-happy-path-derives-blocked', created.labels.blocked === true, JSON.stringify(created.labels));
  // dependsOn is {format, entries, raw} as of #263 (permanent legacy
  // tolerance on read) — a freshly created item always reads back
  // format:'new', entries the fully-validated array.
  assertTrue(
    'create-depends-on-has-two-entries',
    created.dependsOn.format === 'new' && Array.isArray(created.dependsOn.entries) && created.dependsOn.entries.length === 2,
    JSON.stringify(created),
  );
  const newLinkRequests = linkRequests.slice(linkRequestsBeforeCase6);
  assertTrue(
    'create-relates-to-link-created-for-internal-only',
    newLinkRequests.length === 1 &&
      newLinkRequests[0].sourceIid === created.iid &&
      newLinkRequests[0].body.target_issue_iid === 20,
    JSON.stringify(newLinkRequests),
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
    fetched.description.english === 'English body' + DONE_WHEN && fetched.description.summaryLanguage === 'en',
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

  // ===== Case 9a2: MCP-POL-9 — kind change is portable, no docs layer needed ===
  assertTrue(
    'kind-change-no-docs-layer',
    !fs.existsSync(path.join(workDir, '.claude', 'docs-facts.json')),
    'this fixture project must be one without .claude/docs-facts.json',
  );
  const changeCreateRes = await workItemCreate.handler(validCreateArgs({ title: 'A change Task', kind: 'change' }));
  assertTrue('MCP-POL-9: create-kind-change-ok', changeCreateRes.isError === false, JSON.stringify(changeCreateRes));
  assertTrue(
    'MCP-POL-9: create-kind-change-label',
    jsonOf(changeCreateRes).labels.kind === 'kind::change',
    JSON.stringify(jsonOf(changeCreateRes)),
  );
  const changeUpdateRes = await workItemUpdate.handler({ iid: created.iid, kind: 'change' });
  assertTrue(
    'MCP-POL-9: update-kind-change-ok',
    changeUpdateRes.isError === false && jsonOf(changeUpdateRes).labels.kind === 'kind::change',
    JSON.stringify(changeUpdateRes),
  );
  // Restore the kind Case 9a left, so the later list-by-kind::bug case still sees this item.
  await workItemUpdate.handler({ iid: created.iid, kind: 'bug' });
  const beforeUnknownKind = items.size;
  const unknownKindRes = await workItemCreate.handler(validCreateArgs({ kind: 'constraint' }));
  assertTrue(
    'MCP-POL-9: create-unknown-kind-still-refused',
    unknownKindRes.isError === true &&
      ['chore', 'feature', 'bug', 'change'].every((k) => textOf(unknownKindRes).includes(k)) &&
      items.size === beforeUnknownKind,
    JSON.stringify(unknownKindRes),
  );

  // ===== Case 9a3: VEN-KIND-10 — a layer kind is accepted only while its layer is selected ===
  // The tools read the selected layers from the working directory they run in, so the case switches into
  // a fixture project that records stack/ui and vendors its manifest, then into one that does not.
  {
    const mkLayerProject = (name, layersLine) => {
      const dir = path.join(workDir, name);
      fs.mkdirSync(path.join(dir, '.claude', 'stack', 'ui'), { recursive: true });
      fs.writeFileSync(path.join(dir, '.claude', 'instructions.yml'), '# layers: ' + layersLine + '\n');
      fs.writeFileSync(
        path.join(dir, '.claude', 'stack', 'ui', 'layer.json'),
        JSON.stringify({ kinds: [{ name: 'design', follows: 'feature', route: ['coder'] }] }),
      );
      return dir;
    };
    const selectedProject = mkLayerProject('layer-kind-selected', 'core,tooling,stack/ui');
    const unselectedProject = mkLayerProject('layer-kind-unselected', 'core,tooling');
    const originalCwd = process.cwd();
    try {
      process.chdir(selectedProject);
      const layerCreate = await workItemCreate.handler(validCreateArgs({ title: 'A design Task', kind: 'design' }));
      assertTrue(
        'VEN-KIND-10: create-layer-kind-ok',
        layerCreate.isError === false && jsonOf(layerCreate).labels.kind === 'kind::design',
        JSON.stringify(layerCreate),
      );
      const layerUpdate = await workItemUpdate.handler({ iid: created.iid, kind: 'design' });
      assertTrue(
        'VEN-KIND-10: update-layer-kind-ok',
        layerUpdate.isError === false && jsonOf(layerUpdate).labels.kind === 'kind::design',
        JSON.stringify(layerUpdate),
      );
      await workItemUpdate.handler({ iid: created.iid, kind: 'bug' });

      process.chdir(unselectedProject);
      const beforeLayerKind = items.size;
      const layerCreateRefused = await workItemCreate.handler(validCreateArgs({ title: 'A design Task', kind: 'design' }));
      assertTrue(
        'VEN-KIND-10: create-layer-kind-refused-when-not-selected',
        layerCreateRefused.isError === true &&
          /core declaration/.test(textOf(layerCreateRefused)) &&
          /layer\.json/.test(textOf(layerCreateRefused)) &&
          items.size === beforeLayerKind,
        JSON.stringify(layerCreateRefused),
      );
      const layerUpdateRefused = await workItemUpdate.handler({ iid: created.iid, kind: 'design' });
      assertTrue(
        'VEN-KIND-10: update-layer-kind-refused-when-not-selected',
        layerUpdateRefused.isError === true && /core declaration/.test(textOf(layerUpdateRefused)),
        JSON.stringify(layerUpdateRefused),
      );
    } finally {
      process.chdir(originalCwd);
    }
  }

  // ===== Case 9b: status/repo/blocked are not accepted input on update ===
  const statusUpdateAttempt = await workItemUpdate.handler({ iid: created.iid, status: 'status::review' });
  assertTrue(
    'update-status-not-accepted',
    statusUpdateAttempt.isError === true,
    'work_item_update must refuse an unrecognized "status" argument (additionalProperties:false in its own ' +
      'schema; the handler itself never reads it) — got: ' + JSON.stringify(statusUpdateAttempt),
  );

  // ===== Case 9b2 (#345): EVERY structural family refused through
  // work_item_update's "labels" argument, via the SAME
  // `structuralFamilyOf` (tools/lib/user-label-guard.cjs) work_item_create
  // and label_add/label_remove already consult. Before #345 this file had
  // NO case anywhere calling work_item_update with a "labels" argument at
  // all: `work_item_update({iid, labels: ['handoff::done']})` (or
  // review::approved, qa::passed) went straight through as an ordinary
  // user label, defeating the merge-gate legs those two families carry
  // (workflow.md §6) and handoff_accept's own single-request coupling
  // (§3) — the defect this Task (#345) exists to close, found by the
  // Reviewer of MR !376 (#341) while checking an unrelated claim. Unlike
  // work_item_create, "follow-up" IS included here: this tool has no
  // legitimate path to attach that provenance marker after creation.
  const structuralFamilyLabelsUpdate = structuralFamilyLabelsCreate.concat(['follow-up']);
  for (const structuralLabel of structuralFamilyLabelsUpdate) {
    const structuralUpdateRes = await workItemUpdate.handler({ iid: created.iid, labels: [structuralLabel] });
    assertTrue(
      'update-structural-family-refused-' + structuralLabel,
      structuralUpdateRes.isError === true,
      'expected work_item_update to refuse label "' + structuralLabel + '" — got: ' + JSON.stringify(structuralUpdateRes),
    );
  }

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
  const mismatchEnglish = 'Mismatch english body that the stub will corrupt on re-fetch.' + DONE_WHEN;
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

  // MCPT-32. Each result is exactly {iid, title, state, type, labels, milestone}; with "parent", a state word other
  // than opened/closed is refused naming it; the no-parent path and the before-any-request property are pinned in
  // tests/mcp-gitlab-work-item-list-state.test.sh (bug #804).
  assertTrue(
    'list-item-shape',
    jsonOf(listByLabel).items.length > 0 &&
      jsonOf(listByLabel).items.every((it) => JSON.stringify(Object.keys(it).sort()) === JSON.stringify(['iid', 'labels', 'milestone', 'state', 'title', 'type'])),
    JSON.stringify(jsonOf(listByLabel).items[0]),
  );
  const listBadState = await workItemList.handler({ parent: 10, state: 'bogus-state' });
  assertTrue(
    'list-invalid-state-with-parent-refused-naming-it',
    listBadState.isError === true && textOf(listBadState).includes('bogus-state'),
    JSON.stringify(listBadState),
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

  // ===== Case 12 (#324): the "blocked" derivation matrix — every cell
  // workflow.md §7's "Creation-time consequence" names, table-driven, for
  // BOTH Task and Issue. Dependency fixtures: 20 (Task, open), 21 (Issue,
  // open), 22 (Task, closed), 23 (Issue, closed) — every combination of
  // kind (task/issue) and state (open/closed) is available without adding
  // yet more seed items. Each scenario also asserts the write shape in the
  // SAME pass: exactly one label-mutating PUT per create, and "blocked"
  // (when derived) landing in that SAME add_labels payload — never a
  // second, follow-up call (§7's "same creation step").
  const EXTERNAL_LINK = 'https://example.invalid/matrix-324';
  const blockedMatrix = [
    { name: 'empty-dependsOn', dependsOn: [], expectedBlocked: false },
    { name: 'one-internal-task-open', dependsOn: [{ link: 20, kind: 'task' }], expectedBlocked: true },
    { name: 'one-internal-task-closed', dependsOn: [{ link: 22, kind: 'task' }], expectedBlocked: false },
    { name: 'one-internal-issue-open', dependsOn: [{ link: 21, kind: 'issue' }], expectedBlocked: true },
    { name: 'one-internal-issue-closed', dependsOn: [{ link: 23, kind: 'issue' }], expectedBlocked: false },
    {
      name: 'several-internal-all-closed',
      dependsOn: [{ link: 22, kind: 'task' }, { link: 23, kind: 'issue' }],
      expectedBlocked: false,
    },
    {
      name: 'several-internal-at-least-one-open',
      dependsOn: [{ link: 22, kind: 'task' }, { link: 21, kind: 'issue' }],
      expectedBlocked: true,
    },
    { name: 'external-alone', dependsOn: [{ link: EXTERNAL_LINK, kind: 'external' }], expectedBlocked: true },
    {
      // The cell most likely to be got wrong by an implementation that
      // treats "unresolved" as "internal-only": the external entry alone
      // decides it, even though every INTERNAL entry here is already closed.
      name: 'external-plus-all-internal-closed',
      dependsOn: [
        { link: 22, kind: 'task' },
        { link: 23, kind: 'issue' },
        { link: EXTERNAL_LINK, kind: 'external' },
      ],
      expectedBlocked: true,
    },
    {
      name: 'external-plus-open-internal',
      dependsOn: [{ link: 20, kind: 'task' }, { link: EXTERNAL_LINK, kind: 'external' }],
      expectedBlocked: true,
    },
  ];

  for (const itemType of ['Task', 'Issue']) {
    for (const scenario of blockedMatrix) {
      const beforePutCount = issuePutRequests.length;
      const args = validCreateArgs({
        type: itemType,
        status: itemType === 'Issue' ? 'issue::backlog' : 'status::backlog',
        title: 'Blocked matrix: ' + itemType + ' / ' + scenario.name,
        dependsOn: scenario.dependsOn,
      });
      const res = await workItemCreate.handler(args);
      const label = 'blocked-matrix-' + itemType + '-' + scenario.name;
      assertTrue(label + '-ok', res.isError === false, JSON.stringify(res));
      if (res.isError === false) {
        const createdItem = jsonOf(res);
        assertTrue(
          label + '-blocked',
          createdItem.labels.blocked === scenario.expectedBlocked,
          'expected blocked=' + scenario.expectedBlocked + ' got ' + JSON.stringify(createdItem.labels),
        );
        const newPuts = issuePutRequests.slice(beforePutCount);
        assertTrue(label + '-one-put-request', newPuts.length === 1, 'expected exactly one PUT, got ' + newPuts.length);
        if (newPuts.length === 1) {
          const addLabels = String(newPuts[0].body.add_labels || '').split(',');
          assertTrue(
            label + '-blocked-in-same-add-labels',
            addLabels.includes('blocked') === scenario.expectedBlocked,
            'add_labels=' + JSON.stringify(addLabels) + ' expectedBlocked=' + scenario.expectedBlocked,
          );
          // The structural labels this SAME write already carried before
          // #324 must still be present alongside "blocked" — proving the
          // derivation was ADDED to the existing write, never replaced it.
          assertTrue(
            label + '-kind-status-repo-still-in-same-add-labels',
            addLabels.some((l) => l.indexOf('kind::') === 0) &&
              addLabels.some((l) => l.indexOf(itemType === 'Issue' ? 'issue::' : 'status::') === 0) &&
              addLabels.indexOf(REPO_LABEL) !== -1,
            'add_labels=' + JSON.stringify(addLabels),
          );
        }
      }
    }
  }

  // ===== Case 13 (#324): the milestone assignment in the SAME write stays
  // unaffected by the derivation — not silently dropped, not moved to a
  // second call.
  const beforePutCountMilestone = issuePutRequests.length;
  const blockedWithMilestone = await workItemCreate.handler(
    validCreateArgs({
      title: 'Blocked with milestone (#324)',
      dependsOn: [{ link: 20, kind: 'task' }],
      milestoneId: 5,
    }),
  );
  assertTrue('create-blocked-with-milestone-ok', blockedWithMilestone.isError === false, JSON.stringify(blockedWithMilestone));
  if (blockedWithMilestone.isError === false) {
    const createdBlockedMilestone = jsonOf(blockedWithMilestone);
    assertTrue(
      'create-blocked-with-milestone-blocked',
      createdBlockedMilestone.labels.blocked === true,
      JSON.stringify(createdBlockedMilestone),
    );
    assertTrue(
      'create-blocked-with-milestone-milestone-set',
      createdBlockedMilestone.milestone && createdBlockedMilestone.milestone.id === 5,
      JSON.stringify(createdBlockedMilestone),
    );
    const newPuts = issuePutRequests.slice(beforePutCountMilestone);
    assertTrue('create-blocked-with-milestone-one-put', newPuts.length === 1, 'expected exactly one PUT, got ' + newPuts.length);
    if (newPuts.length === 1) {
      assertTrue(
        'create-blocked-with-milestone-milestone-in-same-put',
        newPuts[0].body.milestone_id === 5,
        JSON.stringify(newPuts[0].body),
      );
      assertTrue(
        'create-blocked-with-milestone-blocked-in-same-put',
        String(newPuts[0].body.add_labels || '').split(',').includes('blocked'),
        JSON.stringify(newPuts[0].body),
      );
    }
  }

  // ===== Case 14 (#324): guard regressions — "blocked" is STILL refused as
  // literal caller input now that it is also a DERIVED output, and an
  // audit-found gap (kind:: closed-vocabulary refusal, enforced since #249
  // but untested anywhere in this repository before #324) is closed.
  const blockedAsInput = await workItemCreate.handler(validCreateArgs({ labels: ['blocked'] }));
  assertTrue(
    'create-blocked-label-input-refused',
    blockedAsInput.isError === true &&
      /structural label family/.test(textOf(blockedAsInput)) &&
      /use the dedicated/.test(textOf(blockedAsInput)),
    JSON.stringify(blockedAsInput),
  );

  const invalidKind = await workItemCreate.handler(validCreateArgs({ kind: 'not-a-real-kind' }));
  assertTrue(
    'create-invalid-kind-refused',
    invalidKind.isError === true && /not an accepted kind:: value/.test(textOf(invalidKind)),
    JSON.stringify(invalidKind),
  );

  // ===== Case 15 (#324): item_block on an item work_item_create ITSELF
  // already derived as blocked is idempotent and issues no redundant
  // write — the two mechanisms agree rather than fight (workflow.md §3's
  // "always derived ... never set or left off independently").
  const alreadyBlocked = await workItemCreate.handler(
    validCreateArgs({ title: 'Already blocked at creation (#324)', dependsOn: [{ link: 20, kind: 'task' }] }),
  );
  assertTrue('create-already-blocked-ok', alreadyBlocked.isError === false, JSON.stringify(alreadyBlocked));
  if (alreadyBlocked.isError === false) {
    const alreadyBlockedItem = jsonOf(alreadyBlocked);
    assertTrue('create-already-blocked-blocked', alreadyBlockedItem.labels.blocked === true, JSON.stringify(alreadyBlockedItem));
    const beforeIdempotentPutCount = issuePutRequests.length;
    const idempotentBlock = await itemBlock.handler({ iid: alreadyBlockedItem.iid });
    assertTrue('item-block-idempotent-ok', idempotentBlock.isError === false, JSON.stringify(idempotentBlock));
    const idempotentBlockResult = jsonOf(idempotentBlock);
    assertTrue(
      'item-block-idempotent-reports-already-blocked',
      idempotentBlockResult.alreadyBlocked === true,
      JSON.stringify(idempotentBlockResult),
    );
    assertTrue(
      'item-block-idempotent-no-redundant-write',
      issuePutRequests.length === beforeIdempotentPutCount,
      'item_block sent a PUT against an item already carrying "blocked" — expected none',
    );
  }

  // ===== Case 16 (#369): work_item_update recomputes "blocked" in the SAME
  // call whenever the update carries "dependsOn" — mirroring item_unblock's
  // own three outcomes exactly, never "set the label to derived.blocked"
  // directly (16c below is the proof: the external/opaque case is NEVER
  // touched mechanically, in either direction).
  const beforeCase16Count = items.size;
  const case16Created = jsonOf(
    await workItemCreate.handler(validCreateArgs({ title: 'Case 16 base (#369)', dependsOn: [] })),
  );
  assertTrue('case16-base-created', items.size === beforeCase16Count + 1, 'expected exactly one item created');
  assertTrue('case16-base-not-blocked', case16Created.labels.blocked === false, JSON.stringify(case16Created));

  // ---- 16a: adding a dependency after the fact SETS the label -----------
  const beforePutCount16a = issuePutRequests.length;
  const addDepRes = await workItemUpdate.handler({
    iid: case16Created.iid,
    summary: 'Case 16 base (#369)' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Case 16 base (#369)' + DONE_WHEN,
    dependsOn: [{ link: 20, kind: 'task' }],
  });
  assertTrue('case16a-update-ok', addDepRes.isError === false, JSON.stringify(addDepRes));
  const case16aUpdated = jsonOf(addDepRes);
  assertTrue('case16a-blocked-set', case16aUpdated.labels.blocked === true, JSON.stringify(case16aUpdated));
  const puts16a = issuePutRequests.slice(beforePutCount16a);
  assertTrue('case16a-one-put', puts16a.length === 1, 'expected exactly one PUT, got ' + puts16a.length);
  if (puts16a.length === 1) {
    assertTrue(
      'case16a-blocked-in-add-labels',
      String(puts16a[0].body.add_labels || '').split(',').includes('blocked'),
      JSON.stringify(puts16a[0].body),
    );
  }

  // ---- 16b: removing the last dependency (dependsOn: []) CLEARS the label
  const beforePutCount16b = issuePutRequests.length;
  const removeDepRes = await workItemUpdate.handler({
    iid: case16Created.iid,
    summary: 'Case 16 base (#369)' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Case 16 base (#369)' + DONE_WHEN,
    dependsOn: [],
  });
  assertTrue('case16b-update-ok', removeDepRes.isError === false, JSON.stringify(removeDepRes));
  const case16bUpdated = jsonOf(removeDepRes);
  assertTrue('case16b-blocked-cleared', case16bUpdated.labels.blocked === false, JSON.stringify(case16bUpdated));
  const puts16b = issuePutRequests.slice(beforePutCount16b);
  assertTrue('case16b-one-put', puts16b.length === 1, 'expected exactly one PUT, got ' + puts16b.length);
  if (puts16b.length === 1) {
    assertTrue(
      'case16b-blocked-in-remove-labels',
      String(puts16b[0].body.remove_labels || '').split(',').includes('blocked'),
      JSON.stringify(puts16b[0].body),
    );
  }

  // ---- 16c: an opaque/external reference whose label was hand-cleared is
  // NEVER brought back by an unrelated update — the server resolves neither
  // direction of the opaque half (workflow.md §3). Create an item with only
  // an external reference (derives "blocked": true at creation — the same
  // "external-alone" matrix cell as Case 12), then simulate the Architect's
  // own hand-clear directly on the fixture — no tool here performs it;
  // item_unblock itself REFUSES to touch this exact case (its own outcome
  // 2) — standing in for the out-of-band label_remove/Architect action
  // workflow.md §3 describes. Proves an unrelated update naming the SAME
  // external reference does not restore the label.
  const case16cExternal = 'https://example.invalid/case-16c-hand-cleared';
  const case16cCreated = jsonOf(
    await workItemCreate.handler(
      validCreateArgs({
        title: 'Case 16c external, hand-cleared (#369)',
        dependsOn: [{ link: case16cExternal, kind: 'external' }],
      }),
    ),
  );
  assertTrue('case16c-base-blocked-at-creation', case16cCreated.labels.blocked === true, JSON.stringify(case16cCreated));

  // ---- 16d: the SAME external-only item, label genuinely PRESENT (no
  // hand-clear) -- an unrelated update naming the same external reference,
  // with no open internal dependency, must leave the label standing. This
  // is the direction 16c alone cannot prove: 16c starts with the label
  // already absent, so its remove_labels assertion is a no-op under BOTH a
  // correct implementation and a regression that collapses outcome (b) into
  // "always remove" -- 16c's own base fixture already had the label removed
  // by the point any PUT is issued, so a PUT that (wrongly) omits the label
  // from add_labels looks identical to one that (correctly) leaves it alone.
  // Run this BEFORE the hand-clear below, while blocked is still true.
  const beforePutCount16d = issuePutRequests.length;
  const unrelatedUpdateRes16d = await workItemUpdate.handler({
    iid: case16cCreated.iid,
    summary: 'Case 16d external, label present (#369) - retitled' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Case 16d external, label present (#369) - retitled' + DONE_WHEN,
    dependsOn: [{ link: case16cExternal, kind: 'external' }],
  });
  assertTrue('case16d-update-ok', unrelatedUpdateRes16d.isError === false, JSON.stringify(unrelatedUpdateRes16d));
  const case16dUpdated = jsonOf(unrelatedUpdateRes16d);
  assertTrue('case16d-blocked-stays-true', case16dUpdated.labels.blocked === true, JSON.stringify(case16dUpdated));
  const puts16d = issuePutRequests.slice(beforePutCount16d);
  if (puts16d.length > 0) {
    assertTrue(
      'case16d-blocked-never-in-remove-labels',
      !String(puts16d[puts16d.length - 1].body.remove_labels || '').split(',').includes('blocked'),
      JSON.stringify(puts16d),
    );
  }
  items.get(case16cCreated.iid).labels.delete('blocked');
  const beforePutCount16c = issuePutRequests.length;
  const unrelatedUpdateRes = await workItemUpdate.handler({
    iid: case16cCreated.iid,
    summary: 'Case 16c external, hand-cleared (#369) - retitled' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Case 16c external, hand-cleared (#369) - retitled' + DONE_WHEN,
    dependsOn: [{ link: case16cExternal, kind: 'external' }],
  });
  assertTrue('case16c-update-ok', unrelatedUpdateRes.isError === false, JSON.stringify(unrelatedUpdateRes));
  const case16cUpdated = jsonOf(unrelatedUpdateRes);
  assertTrue('case16c-blocked-not-restored', case16cUpdated.labels.blocked === false, JSON.stringify(case16cUpdated));
  const puts16c = issuePutRequests.slice(beforePutCount16c);
  if (puts16c.length > 0) {
    assertTrue(
      'case16c-blocked-never-in-add-labels',
      !String(puts16c[puts16c.length - 1].body.add_labels || '').split(',').includes('blocked'),
      JSON.stringify(puts16c),
    );
  }

  // ---- 16e (#689): an update that INTRODUCES an opaque reference the item
  // did not name before SETS the label, exactly like creation does (a new
  // opaque reference always counts as open). case16Created carries no
  // dependency and no label at this point (16b cleared it).
  const beforePutCount16e = issuePutRequests.length;
  const addOpaqueRes = await workItemUpdate.handler({
    iid: case16Created.iid,
    summary: 'Case 16 base (#369)' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Case 16 base (#369)' + DONE_WHEN,
    dependsOn: [{ link: 'https://example.invalid/case-16e-new-opaque', kind: 'external' }],
  });
  assertTrue('case16e-update-ok', addOpaqueRes.isError === false, JSON.stringify(addOpaqueRes));
  assertTrue('case16e-blocked-set', jsonOf(addOpaqueRes).labels.blocked === true, JSON.stringify(jsonOf(addOpaqueRes)));
  const puts16e = issuePutRequests.slice(beforePutCount16e);
  assertTrue(
    'case16e-blocked-in-add-labels',
    puts16e.length === 1 && String(puts16e[0].body.add_labels || '').split(',').includes('blocked'),
    JSON.stringify(puts16e),
  );
  // ...and dropping that opaque reference again (dependsOn: []) clears it:
  // nothing opaque is named any more, so the "never remove" guard is moot.
  const dropOpaqueRes = await workItemUpdate.handler({
    iid: case16Created.iid,
    summary: 'Case 16 base (#369)' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Case 16 base (#369)' + DONE_WHEN,
    dependsOn: [],
  });
  assertTrue('case16e-drop-ok', dropOpaqueRes.isError === false, JSON.stringify(dropOpaqueRes));
  assertTrue('case16e-drop-blocked-cleared', jsonOf(dropOpaqueRes).labels.blocked === false, JSON.stringify(jsonOf(dropOpaqueRes)));

  // ===== Case 17 (#570): work_item_create "estimateSeconds" — the optional
  // time_estimate field, set via a SECOND, physically separate request
  // (never a PUT field) made ONLY after the item already exists.

  // 17a: a positive value sets time_estimate via the dedicated endpoint,
  // with the REQUIRED "s" suffix (#570's own live-instance measurement: a
  // bare unitless duration is HOURS, not seconds, on real GitLab — the stub
  // above refuses anything else, so a regression dropping the suffix would
  // fail loudly here rather than silently storing the wrong value).
  const create17a = jsonOf(await workItemCreate.handler(validCreateArgs({ title: 'Case 17a (#570)', estimateSeconds: 90 })));
  assertTrue('case17a-estimate-ok', create17a.estimate && create17a.estimate.ok === true, JSON.stringify(create17a));
  assertTrue('case17a-estimate-seconds', create17a.estimate && create17a.estimate.seconds === 90, JSON.stringify(create17a));
  const lastReq17a = estimateRequests[estimateRequests.length - 1];
  assertTrue(
    'case17a-request-shape',
    lastReq17a.iid === create17a.iid && lastReq17a.endpoint === 'time_estimate' && lastReq17a.duration === '90s',
    JSON.stringify(lastReq17a),
  );

  // 17b: 0 clears via the DEDICATED reset endpoint, never "duration=0s".
  const create17b = jsonOf(await workItemCreate.handler(validCreateArgs({ title: 'Case 17b (#570)', estimateSeconds: 0 })));
  assertTrue('case17b-estimate-ok', create17b.estimate && create17b.estimate.ok === true, JSON.stringify(create17b));
  assertTrue('case17b-estimate-seconds-zero', create17b.estimate && create17b.estimate.seconds === 0, JSON.stringify(create17b));
  const lastReq17b = estimateRequests[estimateRequests.length - 1];
  assertTrue(
    'case17b-reset-endpoint',
    lastReq17b.iid === create17b.iid && lastReq17b.endpoint === 'reset_time_estimate',
    JSON.stringify(lastReq17b),
  );

  // 17c: omitted entirely — no second request at all, and no "estimate"
  // field on the returned object (never a bare "estimate: null" claiming a
  // measurement that was never taken).
  const requestCountBefore17c = estimateRequests.length;
  const create17c = jsonOf(await workItemCreate.handler(validCreateArgs({ title: 'Case 17c (#570)' })));
  assertTrue('case17c-no-estimate-field', !Object.prototype.hasOwnProperty.call(create17c, 'estimate'), JSON.stringify(create17c));
  assertTrue(
    'case17c-no-request-sent',
    estimateRequests.length === requestCountBefore17c,
    'expected no time_estimate request for an omitted estimateSeconds',
  );

  // 17d/17e: an invalid estimateSeconds is refused BEFORE anything is
  // created — same "nothing gets created half-formed" contract as every
  // other required-field/range check in this tool.
  const itemCountBefore17d = items.size;
  const create17d = await workItemCreate.handler(validCreateArgs({ title: 'Case 17d (#570)', estimateSeconds: -5 }));
  assertTrue('case17d-negative-refused', create17d.isError === true, JSON.stringify(create17d));
  assertTrue('case17d-nothing-created', items.size === itemCountBefore17d, 'expected no item created for a refused estimateSeconds');
  const create17e = await workItemCreate.handler(validCreateArgs({ title: 'Case 17e (#570)', estimateSeconds: 1.5 }));
  assertTrue('case17e-fractional-refused', create17e.isError === true, JSON.stringify(create17e));

  // 17f: the estimate call fails AFTER the item already exists — the
  // partial-failure policy this Task exists to pin down. The whole call
  // still SUCCEEDS (the item is real and usable), and the failure is named
  // explicitly rather than swallowed or rolled back.
  forceNextEstimateFailure = true;
  const create17f = await workItemCreate.handler(validCreateArgs({ title: 'Case 17f (#570)', estimateSeconds: 42 }));
  assertTrue('case17f-call-still-succeeds', create17f.isError === false, JSON.stringify(create17f));
  const create17fJson = jsonOf(create17f);
  assertTrue('case17f-item-exists', Number.isInteger(create17fJson.iid) && items.has(create17fJson.iid), JSON.stringify(create17fJson));
  assertTrue('case17f-estimate-failed', create17fJson.estimate && create17fJson.estimate.ok === false, JSON.stringify(create17fJson));
  assertTrue(
    'case17f-estimate-requested-seconds',
    create17fJson.estimate && create17fJson.estimate.requestedSeconds === 42,
    JSON.stringify(create17fJson),
  );
  assertTrue(
    'case17f-estimate-error-present',
    !!(create17fJson.estimate && typeof create17fJson.estimate.error === 'string' && create17fJson.estimate.error.length > 0),
    JSON.stringify(create17fJson),
  );

  // ===== Case 18 (#570): work_item_update "estimateSeconds" — same
  // dedicated-endpoint contract, run AFTER every other requested change, on
  // an item that ALREADY exists (consistent ordering with Case 17 above).
  const base18 = jsonOf(await workItemCreate.handler(validCreateArgs({ title: 'Case 18 base (#570)' })));

  // 18a: a positive value sets it, alongside an ordinary title change in the
  // SAME call — proves the estimate write runs IN ADDITION TO, not instead
  // of, the ordinary patchIssue path.
  const update18a = jsonOf(
    await workItemUpdate.handler({ iid: base18.iid, title: 'Case 18a retitled (#570)', estimateSeconds: 150 }),
  );
  assertTrue('case18a-title-applied', update18a.title === 'Case 18a retitled (#570)', JSON.stringify(update18a));
  assertTrue(
    'case18a-estimate-ok',
    update18a.estimate && update18a.estimate.ok === true && update18a.estimate.seconds === 150,
    JSON.stringify(update18a),
  );
  const lastReq18a = estimateRequests[estimateRequests.length - 1];
  assertTrue(
    'case18a-request-shape',
    lastReq18a.iid === base18.iid && lastReq18a.endpoint === 'time_estimate' && lastReq18a.duration === '150s',
    JSON.stringify(lastReq18a),
  );

  // 18b: 0 clears via the dedicated reset endpoint on update too.
  const update18b = jsonOf(await workItemUpdate.handler({ iid: base18.iid, estimateSeconds: 0 }));
  assertTrue(
    'case18b-estimate-ok-zero',
    update18b.estimate && update18b.estimate.ok === true && update18b.estimate.seconds === 0,
    JSON.stringify(update18b),
  );
  const lastReq18b = estimateRequests[estimateRequests.length - 1];
  assertTrue(
    'case18b-reset-endpoint',
    lastReq18b.iid === base18.iid && lastReq18b.endpoint === 'reset_time_estimate',
    JSON.stringify(lastReq18b),
  );

  // 18c: an invalid value is refused — and, since it is validated BEFORE any
  // write in this call, the item's title (also requested in the same call)
  // is left untouched, and no PUT is ever sent.
  const beforePutCount18c = issuePutRequests.length;
  const update18c = await workItemUpdate.handler({ iid: base18.iid, title: 'should never land (#570)', estimateSeconds: -1 });
  assertTrue('case18c-refused', update18c.isError === true, JSON.stringify(update18c));
  assertTrue('case18c-no-put-sent', issuePutRequests.length === beforePutCount18c, 'expected no PUT for a refused estimateSeconds');
  assertTrue(
    'case18c-title-unchanged',
    items.get(base18.iid).title !== 'should never land (#570)',
    'title must stay unchanged after a refused update',
  );

  // 18d: the estimate call fails AFTER the title change already applied —
  // the whole call still succeeds, the applied change is real, and the
  // estimate failure is named explicitly rather than swallowed.
  forceNextEstimateFailure = true;
  const update18d = await workItemUpdate.handler({ iid: base18.iid, title: 'Case 18d retitled (#570)', estimateSeconds: 7 });
  assertTrue('case18d-call-still-succeeds', update18d.isError === false, JSON.stringify(update18d));
  const update18dJson = jsonOf(update18d);
  assertTrue('case18d-title-applied', update18dJson.title === 'Case 18d retitled (#570)', JSON.stringify(update18dJson));
  assertTrue('case18d-estimate-failed', update18dJson.estimate && update18dJson.estimate.ok === false, JSON.stringify(update18dJson));
  assertTrue(
    'case18d-estimate-requested-seconds',
    update18dJson.estimate && update18dJson.estimate.requestedSeconds === 7,
    JSON.stringify(update18dJson),
  );

  // ===== Case 20 (#582): work_item_get surfaces the current assignee =====
  // — {username, id} when assigned, explicit null (never an absent key)
  // when not. GitLab CE carries at most one; this proves the single-value
  // shape, never a raw array, and that "unassigned" and "not read" stay
  // distinguishable.
  const get24 = jsonOf(await workItemGet.handler({ iid: 24 }));
  assertTrue(
    'case20-assigned-has-assignee',
    !!get24.assignee,
    JSON.stringify(get24.assignee),
  );
  if (get24.assignee) {
    assertTrue('case20-assigned-username', get24.assignee.username === 'stub-coder', JSON.stringify(get24.assignee));
    assertTrue('case20-assigned-id', get24.assignee.id === 502, JSON.stringify(get24.assignee));
  }
  const get10 = jsonOf(await workItemGet.handler({ iid: 10 }));
  assertTrue(
    'case20-unassigned-has-assignee-key',
    Object.prototype.hasOwnProperty.call(get10, 'assignee'),
    JSON.stringify(get10),
  );
  assertTrue('case20-unassigned-null', get10.assignee === null, JSON.stringify(get10.assignee));

  // ===== Case 21 (#645, child of Issue #643): work_item_links ============
  // 21a: no links at all.
  const links40 = jsonOf(await workItemLinks.handler({ iid: 40 }));
  assertTrue('links-no-links-empty', Array.isArray(links40.links) && links40.links.length === 0, JSON.stringify(links40));
  assertTrue(
    'links-no-links-divergence-computable-empty',
    links40.divergence.computable === true &&
      links40.divergence.linkedNotInDependsOn.length === 0 &&
      links40.divergence.dependsOnNotLinked.length === 0,
    JSON.stringify(links40.divergence),
  );

  // 21b: divergence in both directions, plus a cross-project link. #41's own
  // dependsOn names internal entries 20 and 21 (seeded above). Only 20 and
  // 22 get a same-project relates_to link here — 21 stays unlinked (a
  // depends-on entry with no mirror) and 22/555 stay unnamed by dependsOn (a
  // link with no depends-on entry); 555 additionally lives in a DIFFERENT
  // project (999), so it must never count toward either divergence side.
  addLink(41, PROJECT_ID, 20, PROJECT_ID, 'relates_to');
  addLink(41, PROJECT_ID, 22, PROJECT_ID, 'relates_to');
  addLink(41, PROJECT_ID, 555, 999, 'relates_to');
  const links41 = jsonOf(await workItemLinks.handler({ iid: 41 }));
  assertTrue('links-div-count', Array.isArray(links41.links) && links41.links.length === 3, JSON.stringify(links41));
  const cross41 = links41.links.find((l) => l.targetIid === 555);
  assertTrue(
    'links-cross-project-flagged',
    !!cross41 && cross41.sameProject === false && cross41.targetProjectId === 999,
    JSON.stringify(cross41),
  );
  const same41 = links41.links.find((l) => l.targetIid === 20);
  assertTrue('links-same-project-flagged', !!same41 && same41.sameProject === true, JSON.stringify(same41));
  // Reviewer (MR !690, Major): targetTitle/targetState were read off the raw
  // REST row (shapeIssueLink) but never asserted anywhere — proven against
  // item #20's own seeded title/state, which addLink's own stub reads live
  // off the `items` map rather than echoing a caller-supplied value.
  assertTrue('links-target-title', !!same41 && same41.targetTitle === 'Dependency A', JSON.stringify(same41));
  assertTrue('links-target-state', !!same41 && same41.targetState === 'opened', JSON.stringify(same41));
  assertTrue('links-dependson-format-new', links41.dependsOn.format === 'new', JSON.stringify(links41.dependsOn));
  assertTrue('links-divergence-computable-41', links41.divergence.computable === true, JSON.stringify(links41.divergence));
  assertTrue(
    'links-divergence-linked-not-in-dependson',
    JSON.stringify(links41.divergence.linkedNotInDependsOn.slice().sort()) === JSON.stringify([22]),
    JSON.stringify(links41.divergence),
  );
  assertTrue(
    'links-divergence-dependson-not-linked',
    JSON.stringify(links41.divergence.dependsOnNotLinked.slice().sort()) === JSON.stringify([21]),
    JSON.stringify(links41.divergence),
  );

  // 21c: a legacy item whose depends-on cannot be mechanically parsed
  // reports divergence.computable:false, never a fabricated empty list.
  const links42 = jsonOf(await workItemLinks.handler({ iid: 42 }));
  assertTrue('links-legacy-format', links42.dependsOn.format === 'legacy-prose', JSON.stringify(links42.dependsOn));
  assertTrue('links-legacy-not-computable', links42.divergence.computable === false, JSON.stringify(links42.divergence));
  assertTrue(
    'links-legacy-no-fabricated-lists',
    links42.divergence.linkedNotInDependsOn === null && links42.divergence.dependsOnNotLinked === null,
    JSON.stringify(links42.divergence),
  );

  // 21d: a missing item is refused, not silently reported as "no links".
  const linksMissing = await workItemLinks.handler({ iid: 9876 });
  assertTrue('links-missing-item-refused', linksMissing.isError === true, JSON.stringify(linksMissing));

  // ===== Case 22 (#645): work_item_link_remove ============================
  addLink(43, PROJECT_ID, 44, PROJECT_ID, 'relates_to');
  addLink(43, PROJECT_ID, 45, PROJECT_ID, 'blocks'); // never a real CE link_type — proves the defensive guard fires anyway

  // 22a: refused for a non-relates_to link_type; nothing removed.
  const removeNonRelatesTo = await workItemLinkRemove.handler({ iid: 43, targetIid: 45 });
  assertTrue(
    'link-remove-non-relates-to-refused',
    removeNonRelatesTo.isError === true && /not "relates_to"/.test(jsonOf(removeNonRelatesTo).error),
    JSON.stringify(removeNonRelatesTo),
  );
  assertTrue(
    'link-remove-non-relates-to-still-present',
    (await workItemLinks.handler({ iid: 43 }).then(jsonOf)).links.some((l) => l.targetIid === 45),
    'the blocks-type link must still be present after the refused remove',
  );

  // 22b: refused when no link to the named target exists.
  const removeNoSuchLink = await workItemLinkRemove.handler({ iid: 43, targetIid: 12345 });
  assertTrue('link-remove-no-such-link-refused', removeNoSuchLink.isError === true, JSON.stringify(removeNoSuchLink));

  // 22c: refused when the target is still named in THIS item's own
  // dependsOn (the forward direction) — #41 depends on #20 (seeded in Case
  // 21b's own fixture, still linked from that case).
  const removeForwardDepends = await workItemLinkRemove.handler({ iid: 41, targetIid: 20 });
  assertTrue(
    'link-remove-forward-depends-on-refused',
    removeForwardDepends.isError === true && /also a depends-on entry/.test(textOf(removeForwardDepends)),
    JSON.stringify(removeForwardDepends),
  );

  // 22d: refused when the TARGET's own dependsOn names the source (the
  // reverse direction) — #50 carries no dependsOn of its own, but #51
  // depends on #50.
  addLink(50, PROJECT_ID, 51, PROJECT_ID, 'relates_to');
  const removeReverseDepends = await workItemLinkRemove.handler({ iid: 50, targetIid: 51 });
  assertTrue(
    'link-remove-reverse-depends-on-refused',
    removeReverseDepends.isError === true && /also a depends-on entry on the other end/.test(textOf(removeReverseDepends)),
    JSON.stringify(removeReverseDepends),
  );
  assertTrue(
    'link-remove-reverse-depends-on-still-present',
    (await workItemLinks.handler({ iid: 50 }).then(jsonOf)).links.some((l) => l.targetIid === 51),
    'the reverse-depended-on link must survive the refused remove',
  );

  // 22e: ambiguity — the SAME targetIid linked from two different target
  // projects is refused outright, naming the candidates, until
  // "targetProjectId" disambiguates it.
  addLink(43, PROJECT_ID, 47, PROJECT_ID, 'relates_to');
  addLink(43, PROJECT_ID, 47, 999, 'relates_to');
  const removeAmbiguous = await workItemLinkRemove.handler({ iid: 43, targetIid: 47 });
  assertTrue(
    'link-remove-ambiguous-refused',
    removeAmbiguous.isError === true && /ambiguous/.test(textOf(removeAmbiguous)),
    JSON.stringify(removeAmbiguous),
  );
  const removeDisambiguated = await workItemLinkRemove.handler({ iid: 43, targetIid: 47, targetProjectId: 999 });
  assertTrue('link-remove-disambiguated-ok', removeDisambiguated.isError === false, JSON.stringify(removeDisambiguated));
  const linksAfterDisambiguated = jsonOf(await workItemLinks.handler({ iid: 43 }));
  assertTrue(
    'link-remove-disambiguated-only-cross-removed',
    !linksAfterDisambiguated.links.some((l) => l.targetIid === 47 && l.targetProjectId === 999) &&
      linksAfterDisambiguated.links.some((l) => l.targetIid === 47 && l.targetProjectId === PROJECT_ID),
    JSON.stringify(linksAfterDisambiguated),
  );

  // 22f: the happy path — a plain relates_to link with neither end naming
  // the other in dependsOn is removed, and the DELETE actually reached the
  // stub with the right issue_link_id.
  const deleteRequestsBefore = deleteLinkRequests.length;
  const removeOk = await workItemLinkRemove.handler({ iid: 43, targetIid: 44 });
  assertTrue('link-remove-ok', removeOk.isError === false, JSON.stringify(removeOk));
  const removeOkJson = jsonOf(removeOk);
  assertTrue('link-remove-ok-reports-target', removeOkJson.removed && removeOkJson.removed.targetIid === 44, JSON.stringify(removeOkJson));
  assertTrue('link-remove-ok-sent-one-delete', deleteLinkRequests.length === deleteRequestsBefore + 1, JSON.stringify(deleteLinkRequests));
  const linksAfterRemove = jsonOf(await workItemLinks.handler({ iid: 43 }));
  assertTrue(
    'link-remove-ok-gone-from-list',
    !linksAfterRemove.links.some((l) => l.targetIid === 44),
    JSON.stringify(linksAfterRemove),
  );

  // ===== Case 23 (#646, child of Issue #643): work_item_update's own
  // RELATED-link sync + parent pre-check, plus work_item_create's sibling
  // create-time refusal. =====================================================

  // 23a: adding a dependency to an item with none yet creates exactly one
  // relates_to link, for the one internal entry — never for the external
  // one (proven both by the POST count and by "linkSync.added").
  const linkRequestsBefore23a = linkRequests.length;
  const syncAddRes = await workItemUpdate.handler({
    iid: 60,
    summary: 'Sync base (#646), now depends on #61' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Sync base (#646), now depends on #61' + DONE_WHEN,
    dependsOn: [{ link: 61, kind: 'task' }, { link: 'https://example.invalid/case23a', kind: 'external' }],
  });
  assertTrue('sync-add-ok', syncAddRes.isError === false, JSON.stringify(syncAddRes));
  // Guarded (never a bare dereference of "linkSync") — a mutated/regressed
  // implementation can legitimately come back isError:true here, in which
  // case there is no "linkSync" field to inspect at all; asserting that
  // directly, unconditionally, would throw an UNCAUGHT exception out of this
  // test runner instead of a clean, reported FAIL (this file's own guarded-
  // block convention, e.g. "if (followUpHappy.isError === false) {...}").
  if (syncAddRes.isError === false) {
    const syncAdded = jsonOf(syncAddRes);
    assertTrue(
      'sync-add-reports-added',
      syncAdded.linkSync && JSON.stringify(syncAdded.linkSync.added) === JSON.stringify([61]),
      JSON.stringify(syncAdded.linkSync),
    );
    assertTrue(
      'sync-add-nothing-removed',
      syncAdded.linkSync && syncAdded.linkSync.removed.length === 0,
      JSON.stringify(syncAdded.linkSync),
    );
    assertTrue(
      'sync-add-nothing-failed',
      syncAdded.linkSync && syncAdded.linkSync.failed.length === 0,
      JSON.stringify(syncAdded.linkSync),
    );
  }
  assertTrue(
    'sync-add-sent-exactly-one-link-post',
    linkRequests.length === linkRequestsBefore23a + 1,
    'expected exactly one POST .../links for the one internal entry — the external entry must never get one',
  );
  const links60AfterAdd = jsonOf(await workItemLinks.handler({ iid: 60 }));
  assertTrue(
    'sync-add-link-visible',
    links60AfterAdd.links.length === 1 &&
      links60AfterAdd.links[0].targetIid === 61 &&
      links60AfterAdd.links[0].sameProject === true &&
      links60AfterAdd.links[0].linkType === 'relates_to',
    JSON.stringify(links60AfterAdd),
  );

  // 23b: seed a stray (manual, never named by dependsOn) same-project link
  // and a cross-project link, BEFORE the real removal below, so that removal
  // proves neither is ever a candidate for either side of the sync.
  addLink(60, PROJECT_ID, 64, PROJECT_ID, 'relates_to');
  addLink(60, PROJECT_ID, 9001, 999, 'relates_to');

  // 23c: dropping #61 from dependsOn removes ITS OWN link only — the stray
  // (#64) and cross-project (#9001) links from 23b survive untouched.
  const syncRemoveRes = await workItemUpdate.handler({
    iid: 60,
    summary: 'Sync base (#646), dependency dropped' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Sync base (#646), dependency dropped' + DONE_WHEN,
    dependsOn: [],
  });
  assertTrue('sync-remove-ok', syncRemoveRes.isError === false, JSON.stringify(syncRemoveRes));
  if (syncRemoveRes.isError === false) {
    const syncRemoveJson = jsonOf(syncRemoveRes);
    assertTrue(
      'sync-remove-reports-removed',
      syncRemoveJson.linkSync && JSON.stringify(syncRemoveJson.linkSync.removed) === JSON.stringify([61]),
      JSON.stringify(syncRemoveJson.linkSync),
    );
    assertTrue(
      'sync-remove-nothing-added',
      syncRemoveJson.linkSync && syncRemoveJson.linkSync.added.length === 0,
      JSON.stringify(syncRemoveJson.linkSync),
    );
  }
  const links60AfterRemove = jsonOf(await workItemLinks.handler({ iid: 60 }));
  assertTrue(
    'sync-remove-link-gone',
    !links60AfterRemove.links.some((l) => l.targetIid === 61),
    JSON.stringify(links60AfterRemove),
  );
  assertTrue(
    'sync-remove-stray-survives',
    links60AfterRemove.links.some((l) => l.targetIid === 64),
    JSON.stringify(links60AfterRemove),
  );
  assertTrue(
    'sync-remove-cross-project-survives',
    links60AfterRemove.links.some((l) => l.targetIid === 9001 && l.sameProject === false),
    JSON.stringify(links60AfterRemove),
  );

  // 23d: self-heal — an item whose dependsOn ALREADY names #61 but whose
  // link was never created (fixture #66) gets it created by an update that
  // leaves "dependsOn" UNCHANGED from what it already was.
  const syncSelfHealRes = await workItemUpdate.handler({
    iid: 66,
    summary: 'Self-heal base (#646), unrelated retitle' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Self-heal base (#646), unrelated retitle' + DONE_WHEN,
    dependsOn: [{ link: 61, kind: 'task' }],
  });
  assertTrue('sync-self-heal-ok', syncSelfHealRes.isError === false, JSON.stringify(syncSelfHealRes));
  if (syncSelfHealRes.isError === false) {
    const syncSelfHealJson = jsonOf(syncSelfHealRes);
    assertTrue(
      'sync-self-heal-added',
      syncSelfHealJson.linkSync && JSON.stringify(syncSelfHealJson.linkSync.added) === JSON.stringify([61]),
      JSON.stringify(syncSelfHealJson.linkSync),
    );
  }
  const links66AfterHeal = jsonOf(await workItemLinks.handler({ iid: 66 }));
  assertTrue(
    'sync-self-heal-link-visible',
    links66AfterHeal.links.some((l) => l.targetIid === 61),
    JSON.stringify(links66AfterHeal),
  );

  // 23e: a partial failure — dropping #76 (its link removal SUCCEEDS) while
  // adding #77 (its link creation is forced to FAIL) in the SAME call —
  // reported honestly, never silent, and never fails the whole call.
  forceNextLinkFailure = true; // consumed by the ADD attempt (#77), which the sync always attempts first
  const syncPartialRes = await workItemUpdate.handler({
    iid: 75,
    summary: 'Partial-failure item (#646), re-planned' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Partial-failure item (#646), re-planned' + DONE_WHEN,
    dependsOn: [{ link: 77, kind: 'task' }],
  });
  // Defensive: never let an armed toggle leak into a later, unrelated case
  // if the call refused before ever reaching a link POST/DELETE — same
  // idiom as mangleNextIssueDescriptionRefetch's own reset after Case 9d.
  forceNextLinkFailure = false;
  assertTrue('sync-partial-call-still-succeeds', syncPartialRes.isError === false, JSON.stringify(syncPartialRes));
  if (syncPartialRes.isError === false) {
    const syncPartialJson = jsonOf(syncPartialRes);
    assertTrue(
      'sync-partial-add-failed-reported',
      syncPartialJson.linkSync &&
        syncPartialJson.linkSync.failed.length === 1 &&
        syncPartialJson.linkSync.failed[0].action === 'add' &&
        syncPartialJson.linkSync.failed[0].targetIid === 77,
      JSON.stringify(syncPartialJson.linkSync),
    );
    assertTrue(
      'sync-partial-remove-still-succeeded',
      syncPartialJson.linkSync && JSON.stringify(syncPartialJson.linkSync.removed) === JSON.stringify([76]),
      JSON.stringify(syncPartialJson.linkSync),
    );
  }
  const links75AfterPartial = jsonOf(await workItemLinks.handler({ iid: 75 }));
  assertTrue(
    'sync-partial-old-link-gone',
    !links75AfterPartial.links.some((l) => l.targetIid === 76),
    JSON.stringify(links75AfterPartial),
  );
  assertTrue(
    'sync-partial-new-link-absent-after-failed-add',
    !links75AfterPartial.links.some((l) => l.targetIid === 77),
    JSON.stringify(links75AfterPartial),
  );

  // 23f: parent pre-check — refused when the proposed parent is still named
  // in the item's own (effective) dependsOn.
  const parentInDependsOnRes = await workItemUpdate.handler({ iid: 80, parent: 82 });
  assertTrue(
    'sync-parent-refused-in-dependson',
    parentInDependsOnRes.isError === true && /still named in #80's own "dependsOn"/.test(jsonOf(parentInDependsOnRes).error),
    JSON.stringify(parentInDependsOnRes),
  );
  assertTrue(
    'sync-parent-refused-in-dependson-untouched',
    items.get(80).parentIid === null,
    'parent must stay unset after the refusal',
  );

  // 23g: parent pre-check — refused when a stray relates_to link to the
  // proposed parent would survive this call, naming work_item_link_remove.
  const parentStrayLinkRes = await workItemUpdate.handler({ iid: 83, parent: 84 });
  assertTrue(
    'sync-parent-refused-stray-link',
    parentStrayLinkRes.isError === true &&
      /work_item_link_remove/.test(textOf(parentStrayLinkRes)) &&
      /stray link/.test(textOf(parentStrayLinkRes)),
    JSON.stringify(parentStrayLinkRes),
  );
  assertTrue(
    'sync-parent-refused-stray-link-untouched',
    items.get(83).parentIid === null,
    'parent must stay unset after the refusal',
  );

  // 23h (the #643 incident's own re-plan, in ONE call): dropping the
  // dependency AND assigning that same item as parent must succeed — the
  // sync removes the stale link before the parent assignment runs.
  const incidentRes = await workItemUpdate.handler({
    iid: 90,
    summary: 'Incident repro base (#646), re-planned as a child' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Incident repro base (#646), re-planned as a child' + DONE_WHEN,
    dependsOn: [],
    parent: 91,
  });
  assertTrue('sync-incident-ok', incidentRes.isError === false, JSON.stringify(incidentRes));
  if (incidentRes.isError === false) {
    const incidentJson = jsonOf(incidentRes);
    assertTrue('sync-incident-parent-set', incidentJson.parent && incidentJson.parent.iid === 91, JSON.stringify(incidentJson));
    assertTrue(
      'sync-incident-link-removed',
      incidentJson.linkSync && JSON.stringify(incidentJson.linkSync.removed) === JSON.stringify([91]),
      JSON.stringify(incidentJson.linkSync),
    );
  }
  const links90AfterIncident = jsonOf(await workItemLinks.handler({ iid: 90 }));
  assertTrue(
    'sync-incident-link-gone',
    !links90AfterIncident.links.some((l) => l.targetIid === 91),
    JSON.stringify(links90AfterIncident),
  );

  // 23i (#646, work_item_create's own sibling pre-check): a Task created
  // with both "parent" and a "dependsOn" naming that SAME parent is refused
  // up front — before the item exists.
  const beforeCreateParentDepRefusal = items.size;
  const createParentDepRefusal = await workItemCreate.handler(
    validCreateArgs({
      title: 'Refused: parent also named in dependsOn (#646)',
      parent: 10,
      dependsOn: [{ link: 10, kind: 'issue' }],
    }),
  );
  assertTrue(
    'create-parent-in-dependson-refused',
    createParentDepRefusal.isError === true &&
      /also named in this item's own "dependsOn"/.test(jsonOf(createParentDepRefusal).error),
    JSON.stringify(createParentDepRefusal),
  );
  assertTrue(
    'create-parent-in-dependson-nothing-created',
    items.size === beforeCreateParentDepRefusal,
    'an item was created despite the refusal',
  );

  // ===== Case 23j (#646 rework r1, Reviewer, MR !692, Critical): a parent
  // assignment that fails for a reason OUTSIDE the up-front pre-check's own
  // two cases — after the primary write AND the RELATED-link sync have
  // already landed for real — must carry "linkSync" and
  // "primaryUpdateApplied" in its own refusal, never a bare error. #92
  // depends on #93 (linked); the proposed parent (#94) is neither in the
  // effective dependsOn nor linked, so the pre-check itself ALLOWS this
  // call through — the forced GraphQL refusal below is deliberately
  // unrelated to either of the pre-check's own two cases.
  forceNextParentAssignmentFailure = true;
  const outsidePrecheckRes = await workItemUpdate.handler({
    iid: 92,
    summary: 'Outside-precheck parent-failure source (#646 r1), retitled' + DONE_WHEN,
    summaryLanguage: 'en',
    english: 'Outside-precheck parent-failure source (#646 r1), retitled' + DONE_WHEN,
    dependsOn: [],
    parent: 94,
  });
  // Defensive: never let an armed toggle leak into a later, unrelated case
  // if the call refused before ever reaching the hierarchy mutation — same
  // idiom as mangleNextIssueDescriptionRefetch's own reset after Case 9d.
  forceNextParentAssignmentFailure = false;
  assertTrue(
    'outside-precheck-refused',
    outsidePrecheckRes.isError === true,
    JSON.stringify(outsidePrecheckRes),
  );
  if (outsidePrecheckRes.isError === true) {
    const outsidePrecheckJson = jsonOf(outsidePrecheckRes);
    assertTrue(
      'outside-precheck-refusal-names-gitlab-reason',
      /simulated GitLab hierarchy refusal/.test(outsidePrecheckJson.error),
      JSON.stringify(outsidePrecheckJson),
    );
    assertTrue(
      'outside-precheck-reports-primary-write-applied',
      outsidePrecheckJson.primaryUpdateApplied === true,
      JSON.stringify(outsidePrecheckJson),
    );
    assertTrue(
      'outside-precheck-reports-link-sync',
      outsidePrecheckJson.linkSync &&
        JSON.stringify(outsidePrecheckJson.linkSync.removed) === JSON.stringify([93]) &&
        outsidePrecheckJson.linkSync.added.length === 0 &&
        outsidePrecheckJson.linkSync.failed.length === 0,
      JSON.stringify(outsidePrecheckJson.linkSync),
    );
  }
  // The refusal's own claims are backed by REAL state, not merely reported:
  // the primary write (description) really landed, the link to #93 is
  // really gone, and the parent was genuinely never assigned (GitLab itself
  // refused the hierarchy mutation).
  const getAfterOutsidePrecheck = jsonOf(await workItemGet.handler({ iid: 92 }));
  assertTrue(
    'outside-precheck-title-really-changed',
    getAfterOutsidePrecheck.description &&
      getAfterOutsidePrecheck.description.english === 'Outside-precheck parent-failure source (#646 r1), retitled' + DONE_WHEN,
    JSON.stringify(getAfterOutsidePrecheck),
  );
  assertTrue(
    'outside-precheck-parent-not-assigned',
    getAfterOutsidePrecheck.parent === null,
    JSON.stringify(getAfterOutsidePrecheck),
  );
  const links92AfterOutsidePrecheck = jsonOf(await workItemLinks.handler({ iid: 92 }));
  assertTrue(
    'outside-precheck-link-really-removed',
    !links92AfterOutsidePrecheck.links.some((l) => l.targetIid === 93),
    JSON.stringify(links92AfterOutsidePrecheck),
  );

  // ===== Case 23k (#646 rework r1, Architect scope decision): work_item_
  // create's own link-creation step, forced to fail for ONE of two internal
  // dependsOn entries — the item must still exist (never rolled back), and
  // the result must name exactly which link landed and which failed, never
  // a bare error naming nothing about the created item.
  forceNextLinkFailure = true; // consumed by the FIRST link POST attempt (#20, entries[0])
  const createItemsBefore = items.size;
  const createPartialLinkRes = await workItemCreate.handler(
    validCreateArgs({
      title: 'Create with one failing link (#646 r1)',
      dependsOn: [{ link: 20, kind: 'task' }, { link: 21, kind: 'issue' }],
    }),
  );
  forceNextLinkFailure = false; // defensive, same idiom as the update-side reset above
  assertTrue('create-partial-link-ok', createPartialLinkRes.isError === false, JSON.stringify(createPartialLinkRes));
  assertTrue(
    'create-partial-link-item-created',
    items.size === createItemsBefore + 1,
    'the item must exist despite the link failure — never rolled back',
  );
  if (createPartialLinkRes.isError === false) {
    const createPartialLinkJson = jsonOf(createPartialLinkRes);
    assertTrue(
      'create-partial-link-reports-iid',
      Number.isInteger(createPartialLinkJson.iid) && createPartialLinkJson.iid > 0,
      JSON.stringify(createPartialLinkJson),
    );
    assertTrue(
      'create-partial-link-reports-added',
      createPartialLinkJson.linkSync && JSON.stringify(createPartialLinkJson.linkSync.added) === JSON.stringify([21]),
      JSON.stringify(createPartialLinkJson.linkSync),
    );
    assertTrue(
      'create-partial-link-reports-failed',
      createPartialLinkJson.linkSync &&
        createPartialLinkJson.linkSync.failed.length === 1 &&
        createPartialLinkJson.linkSync.failed[0].targetIid === 20 &&
        typeof createPartialLinkJson.linkSync.failed[0].error === 'string',
      JSON.stringify(createPartialLinkJson.linkSync),
    );
    const linksAfterPartialCreate = jsonOf(await workItemLinks.handler({ iid: createPartialLinkJson.iid }));
    assertTrue(
      'create-partial-link-only-successful-link-visible',
      linksAfterPartialCreate.links.length === 1 && linksAfterPartialCreate.links[0].targetIid === 21,
      JSON.stringify(linksAfterPartialCreate),
    );
  }

  // ===== Case 21 (#688): the content checks must never block a legitimate
  // create/update. The refusals themselves (and every rule's edge cases) are
  // tests/mcp-gitlab-work-item-checks.test.sh's surface; here each EXEMPTION
  // is proven against the stub, i.e. it reaches GitLab and creates for real.
  // The project is switched to "uses milestones" for this whole case.
  setWorkItemsConfig({ usesMilestones: true });

  // 21a. a follow-up Task carries no milestone (workflow.md §7) — and is NOT
  // refused for the missing one although the project requires them.
  const followUpNoMsRes = await workItemCreate.handler(
    validCreateArgs({
      title: 'Follow-up without a milestone (#688)',
      labels: ['follow-up'],
      summary: 'Follow-up of #123 — found mid-run.' + DONE_WHEN,
      english: 'Follow-up of #123 — found mid-run.' + DONE_WHEN,
    }),
  );
  assertTrue('c21a-follow-up-task-needs-no-milestone', followUpNoMsRes.isError === false, textOf(followUpNoMsRes));

  // 21b. an ordinary Task without a milestone is refused (nothing created) ...
  const countBefore21 = items.size;
  const taskNoMsRes = await workItemCreate.handler(validCreateArgs({ title: 'Ordinary Task, no milestone (#688)' }));
  assertTrue(
    'c21b-task-without-milestone-refused',
    taskNoMsRes.isError === true && /milestone-required/.test(textOf(taskNoMsRes)),
    textOf(taskNoMsRes),
  );
  assertTrue('c21b-refused-create-created-nothing', items.size === countBefore21, 'items grew from ' + countBefore21 + ' to ' + items.size);
  // ... while the milestone, or the explicit "none", lets the same create through.
  const taskWithMsRes = await workItemCreate.handler(validCreateArgs({ title: 'Task with milestone (#688)', milestoneId: 5 }));
  assertTrue('c21b-task-with-milestone-ok', taskWithMsRes.isError === false, textOf(taskWithMsRes));
  const taskNoneRes = await workItemCreate.handler(validCreateArgs({ title: 'Task with explicit none (#688)', noMilestone: true }));
  assertTrue('c21b-task-explicit-none-ok', taskNoneRes.isError === false, textOf(taskNoneRes));
  if (taskNoneRes.isError === false) {
    assertTrue('c21b-explicit-none-carries-no-milestone', items.get(jsonOf(taskNoneRes).iid).milestoneId === null);
  }

  // 21c. an Issue is never held to the completion-condition rule.
  const issueNoDoneRes = await workItemCreate.handler(
    validCreateArgs({
      type: 'Issue',
      status: 'issue::backlog',
      title: 'Issue with no Done-when section (#688)',
      summary: 'A large step, no completion section.',
      english: 'A large step, no completion section.',
      milestoneId: 5,
    }),
  );
  assertTrue('c21c-issue-needs-no-done-when', issueNoDoneRes.isError === false, textOf(issueNoDoneRes));
  // ... but a Task still is, and nothing is created for it.
  const countBeforeTaskNoDone = items.size;
  const taskNoDoneRes = await workItemCreate.handler(
    validCreateArgs({ title: 'Task without Done-when (#688)', summary: 'x', english: 'x', milestoneId: 5 }),
  );
  assertTrue(
    'c21c-task-without-done-when-refused',
    taskNoDoneRes.isError === true && /completion-condition/.test(textOf(taskNoDoneRes)),
    textOf(taskNoDoneRes),
  );
  assertTrue('c21c-refused-task-created-nothing', items.size === countBeforeTaskNoDone);

  // 21d. work_item_update: a Task's description change must keep its
  // completion condition; an Issue's never needs one; a call that changes no
  // description is not checked at all.
  seed(70, 'Task', 'Update subject Task (#688)', ['kind::chore', 'status::backlog', REPO_LABEL]);
  seed(71, 'Issue', 'Update subject Issue (#688)', ['kind::chore', 'issue::backlog', REPO_LABEL]);
  const putsBefore21d = issuePutRequests.length;
  const updTaskNoDone = await workItemUpdate.handler({
    iid: 70, summary: 'No section.', summaryLanguage: 'en', english: 'No section.', dependsOn: [],
  });
  assertTrue(
    'c21d-update-task-without-done-when-refused',
    updTaskNoDone.isError === true && /completion-condition/.test(textOf(updTaskNoDone)),
    textOf(updTaskNoDone),
  );
  assertTrue('c21d-refused-update-sent-no-write', issuePutRequests.length === putsBefore21d);
  const updTaskDone = await workItemUpdate.handler({
    iid: 70, summary: 'Has it.' + DONE_WHEN, summaryLanguage: 'en', english: 'Has it.' + DONE_WHEN, dependsOn: [],
  });
  assertTrue('c21d-update-task-with-done-when-ok', updTaskDone.isError === false, textOf(updTaskDone));
  const updIssueNoDone = await workItemUpdate.handler({
    iid: 71, summary: 'No section.', summaryLanguage: 'en', english: 'No section.', dependsOn: [],
  });
  assertTrue('c21d-update-issue-needs-no-done-when', updIssueNoDone.isError === false, textOf(updIssueNoDone));
  const updTitleOnly = await workItemUpdate.handler({ iid: 70, title: 'Retitled, no description part (#688)' });
  assertTrue('c21d-title-only-update-not-checked', updTitleOnly.isError === false, textOf(updTitleOnly));

  // 21e. a Russian project: a correct Russian summary creates and updates for
  // real (the language rule must not block the legitimate case).
  const RU_AGENT_CONFIG_688 = path.join(workDir, 'agent-config-ru-688.md');
  fs.writeFileSync(RU_AGENT_CONFIG_688, '    communication_language: ru\n', 'utf8');
  process.env.MCP_GITLAB_AGENT_CONFIG = RU_AGENT_CONFIG_688;
  const ruCreateRes = await workItemCreate.handler(
    validCreateArgs({
      title: 'Russian-project Task (#688)',
      summary: 'Краткое описание задачи.',
      summaryLanguage: 'ru',
      english: 'English body.' + DONE_WHEN,
      milestoneId: 5,
    }),
  );
  assertTrue('c21e-russian-project-correct-summary-ok', ruCreateRes.isError === false, textOf(ruCreateRes));
  const ruWrongRes = await workItemCreate.handler(
    validCreateArgs({ title: 'Russian-project Task, English summary (#688)', milestoneId: 5 }),
  );
  assertTrue(
    'c21e-russian-project-english-summary-refused',
    ruWrongRes.isError === true && /summary-language/.test(textOf(ruWrongRes)),
    textOf(ruWrongRes),
  );
  const ruUpdateRes = await workItemUpdate.handler({
    iid: 70,
    summary: 'Новое краткое описание.',
    summaryLanguage: 'ru',
    english: 'New English body.' + DONE_WHEN,
    dependsOn: [],
  });
  assertTrue('c21e-russian-project-update-ok', ruUpdateRes.isError === false, textOf(ruUpdateRes));
  process.env.MCP_GITLAB_AGENT_CONFIG = NO_AGENT_CONFIG;
  setWorkItemsConfig(undefined);

  // ===== Case 24 (#1048, MCP-WI-36): re-parenting the last open Task out of an issue::planned Issue is refused =====
  seed(700, 'Issue', 'Planned Issue with one open Task (#1048)', ['kind::chore', 'issue::planned', REPO_LABEL]);
  seed(701, 'Task', 'Sole open child of the planned Issue (#1048)', ['kind::chore', 'status::backlog', REPO_LABEL], 700);
  seed(702, 'Issue', 'Move target Issue (#1048)', ['kind::chore', 'issue::backlog', REPO_LABEL]);
  seed(703, 'Issue', 'Planned Issue with two open Tasks (#1048)', ['kind::chore', 'issue::planned', REPO_LABEL]);
  seed(704, 'Task', 'First open child (#1048)', ['kind::chore', 'status::backlog', REPO_LABEL], 703);
  seed(705, 'Task', 'Second open child (#1048)', ['kind::chore', 'status::backlog', REPO_LABEL], 703);
  seed(706, 'Issue', 'Backlog Issue with one open Task (#1048)', ['kind::chore', 'issue::backlog', REPO_LABEL]);
  seed(707, 'Task', 'Sole open child of a backlog Issue (#1048)', ['kind::chore', 'status::backlog', REPO_LABEL], 706);
  const putsBefore = issuePutRequests.length;
  const reparentLast = await workItemUpdate.handler({ iid: 701, parent: 702 });
  assertTrue('wi36-last-open-child-moved-to-another-issue-refused', reparentLast.isError === true && /#700/.test(textOf(reparentLast)) && /issue::planned/.test(textOf(reparentLast)), textOf(reparentLast));
  const clearLast = await workItemUpdate.handler({ iid: 701, parent: null });
  assertTrue('wi36-last-open-child-parent-cleared-refused', clearLast.isError === true && /#700/.test(textOf(clearLast)), textOf(clearLast));
  assertTrue('wi36-refusals-wrote-nothing', items.get(701).parentIid === 700 && issuePutRequests.length === putsBefore, 'parent ' + items.get(701).parentIid);
  const reparentNotLast = await workItemUpdate.handler({ iid: 705, parent: 702 });
  assertTrue('wi36-not-the-last-open-child-passes', reparentNotLast.isError === false && items.get(705).parentIid === 702, textOf(reparentNotLast));
  const reparentBacklog = await workItemUpdate.handler({ iid: 707, parent: 702 });
  assertTrue('wi36-last-child-of-a-backlog-issue-passes', reparentBacklog.isError === false && items.get(707).parentIid === 702, textOf(reparentBacklog));

  // ===== Case 25 (#1048, MCP-WI-37): work_item_create with "park" =====
  const itemCountBeforePark = items.size;
  const parkIssue = await workItemCreate.handler(
    validCreateArgs({ type: 'Issue', status: 'issue::backlog', english: 'Body', summary: 'Body', park: { role: 'architect', text: 'Which way?' } }),
  );
  assertTrue('wi37-park-refused-on-an-issue', parkIssue.isError === true && /park/.test(textOf(parkIssue)), textOf(parkIssue));
  const parkEmptyText = await workItemCreate.handler(validCreateArgs({ park: { role: 'architect', text: '   ' } }));
  assertTrue('wi37-park-empty-text-refused', parkEmptyText.isError === true && /text/.test(textOf(parkEmptyText)), textOf(parkEmptyText));
  const parkBadRole = await workItemCreate.handler(validCreateArgs({ park: { role: 'wizard', text: 'Which way?' } }));
  assertTrue('wi37-park-unknown-role-refused', parkBadRole.isError === true && /role/.test(textOf(parkBadRole)), textOf(parkBadRole));
  assertTrue('wi37-refusals-create-nothing', items.size === itemCountBeforePark, 'items grew from ' + itemCountBeforePark + ' to ' + items.size);

  const parked = await workItemCreate.handler(validCreateArgs({ title: 'Parked at birth', park: { role: 'architect', text: 'Which way, left or right?' } }));
  assertTrue('wi37-park-create-succeeds', parked.isError === false, textOf(parked));
  const parkedIid = jsonOf(parked).iid;
  const parkedLabels = Array.from(items.get(parkedIid).labels);
  assertTrue(
    'wi37-created-task-is-parked-not-at-entry-status',
    parkedLabels.includes('status::awaiting-answer') && !parkedLabels.includes('status::backlog'),
    parkedLabels.join(','),
  );
  assertTrue('wi37-result-reports-park-ok', jsonOf(parked).park && jsonOf(parked).park.ok === true && jsonOf(parked).park.parkedFrom === 'status::backlog', textOf(parked));
  const parkNotes = Array.from(notesStore.values()).filter((n) => n.iid === parkedIid);
  assertTrue('wi37-one-question-posted', parkNotes.length === 1, JSON.stringify(parkNotes));
  const parkBody = parkNotes.length === 1 ? parkNotes[0].body : '';
  assertTrue(
    'wi37-question-has-the-park-ask-shape-with-the-entry-status-as-stage',
    /kekrop-task-park\/1/.test(parkBody) && /"kind":"question"/.test(parkBody) && /"role":"architect"/.test(parkBody) && /"stage":"status::backlog"/.test(parkBody) && /Which way, left or right\?/.test(parkBody),
    parkBody,
  );

  // A failure after the item exists is reported, never rolled back, and names the call that finishes the job.
  forceNextNoteFailure = true;
  const parkedNoNote = await workItemCreate.handler(validCreateArgs({ title: 'Parked, question fails', park: { role: 'coder', text: 'A question' } }));
  assertTrue('wi37-note-failure-does-not-fail-the-create', parkedNoNote.isError === false, textOf(parkedNoNote));
  const noNoteIid = jsonOf(parkedNoNote).iid;
  const noNotePark = jsonOf(parkedNoNote).park;
  assertTrue(
    'wi37-note-failure-reported-with-the-finishing-call',
    noNotePark && noNotePark.ok === false && noNotePark.moved === true && /park_ask/.test(noNotePark.finish) && /awaiting-answer/.test(noNotePark.written),
    JSON.stringify(noNotePark),
  );
  assertTrue('wi37-note-failure-keeps-the-item-parked', items.get(noNoteIid).labels.has('status::awaiting-answer'), Array.from(items.get(noNoteIid).labels).join(','));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-work-items.test.sh cases passed (required-field refusals, non-entry-status/' +
      'closed-milestone/wrong-parent-type/repo-label-input/unresolved-depends-on refusals, EVERY structural ' +
      'family (kind::/status::/issue::/repo::/blocked/handoff::/review::/qa::) refused through work_item_create ' +
      'and work_item_update\'s own "labels" argument via the one canonical source, follow-up refused through ' +
      'work_item_update too (#345), follow-up ' +
      'provenance-invariant refusals + happy path (#269), create+get ' +
      'depends-on round trip, hierarchy-widget children, update kind-swap/status-not-accepted/reparent, ' +
      'list state+labels+milestoneTitle+parent filters (incl. parent+state, #286), missing/misconfigured ' +
      'MCP_GITLAB_REPO_LABEL refusals, blocked-derivation matrix for Task+Issue with one-PUT/same-add_labels ' +
      'write-shape assertions, milestone-unaffected-by-derivation, blocked-as-input still refused, ' +
      'invalid-kind refused, item_block idempotent against an already-derived-blocked item (#324), ' +
      'work_item_update recomputes blocked in the same call when dependsOn is given (#369): adding a ' +
      'dependency after the fact sets it, dropping the last one clears it, and a hand-cleared label on an ' +
      'item naming an external/opaque reference is never restored by an unrelated update, and #570\'s ' +
      'optional "estimateSeconds" on both create and update: the required "s" duration suffix, the ' +
      'dedicated reset endpoint for 0, an omitted value sending no second request at all, a negative/' +
      'fractional value refused before anything is created/written, and the estimate call itself failing ' +
      'after the item already exists/changed leaving the whole call successful with the failure named ' +
      'explicitly rather than swallowed or rolled back, and #582: work_item_get surfaces the current ' +
      'assignee as {username, id} when assigned and an explicit null (never an absent key) when not, and ' +
      '#645 (child of Issue #643): work_item_links reports no-links/divergence-in-both-directions/a ' +
      'cross-project link excluded from divergence/an unparseable-legacy-depends-on "computable:false" report ' +
      '(never a fabricated empty list)/a missing-item refusal, and work_item_link_remove refuses a ' +
      'non-relates_to link_type, a nonexistent target, a target still in EITHER end\'s own depends-on ' +
      '(forward and reverse), and an ambiguous targetIid until "targetProjectId" disambiguates it, then ' +
      'removes a plain unlinked relates_to link for real, and #646 (child of Issue #643): work_item_update\'s ' +
      'own RELATED-link sync on a "dependsOn" update (add for a new internal entry incl. self-heal, remove ' +
      'for a dropped one, a stray or cross-project link never touched, a partial add/remove failure reported ' +
      'honestly without failing the call) plus its parent pre-check (refused when still in dependsOn, refused ' +
      'when a surviving relates_to link exists naming work_item_link_remove, and the #643 incident\'s own ' +
      'one-call drop-dependency-and-set-parent re-plan succeeding), and work_item_create\'s sibling ' +
      'create-time refusal for a parent also named in "dependsOn", and (#646 rework r1) a parent-assignment ' +
      'refusal for a reason OUTSIDE the pre-check\'s own two cases still names "linkSync" and ' +
      '"primaryUpdateApplied", backed by real already-landed state, plus work_item_create\'s own link-creation ' +
      'step reporting a per-entry "linkSync": {added, failed} rather than a bare error, with the item never ' +
      'rolled back on a partial link failure), and #688: the exemptions of the content checks reach GitLab ' +
      '(a follow-up Task without a milestone, an explicit noMilestone, an Issue without a Done-when section, a ' +
      'title-only update, a correct Russian summary) while the same checks still refuse and create nothing)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  // Show what had already failed (it is usually the cause of the crash) and
  // close the stub server: left open, a crash here hangs the whole run
  // instead of failing it.
  for (const line of failures) process.stderr.write(line + '\n');
  process.exitCode = 1;
  server.close();
  if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"

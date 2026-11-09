#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-DISP-15 - closeDelayed {cause, reason} is accepted only with close: true; ended stays tool-stamped
# ---------------------------------------------------------------------------
# Oracle for report_patch_dispatch's "closeDelayed" marker (Task #485,
# superseding Task #484's narrower "outageDelayed" plain-string marker).
# #484 covered exactly one cause of a late close (an MCP channel outage
# between a dispatch returning and report_patch_dispatch next being
# reachable) — but closing #484 itself surfaced a SECOND cause producing the
# byte-for-byte identical corruption, with no outage at all: the orchestrator
# simply not closing a window promptly, because it was busy on a sibling
# Task. "closeDelayed" generalises the marker into an object naming the
# CAUSE from a closed set (channel-outage / orchestrator-delay / other) plus
# a mandatory non-empty "reason", replacing "outageDelayed" outright. The
# Architect's own decision on #485 settled this: "started"/"ended" stay
# permanently uncorrectable (#349's guarantee is preserved, never reopened —
# a caller-supplied timestamp was explicitly rejected), but a close delayed
# for any known cause is made READABLE AS UNRELIABLE via this marker,
# accepted only together with "close: true" in the same call.
#
# Deliberately a SEPARATE file from tests/mcp-gitlab-report.test.sh and
# tests/mcp-gitlab-report-token-split-refusal.test.sh, the same isolation
# tests/mcp-gitlab-report-outage-delayed.test.sh (retired by this Task —
# git history carries its own text) already chose, for the same reason:
# a narrowly-scoped file here never collides with concurrent edits to the
# shared report-schema.cjs/report-finalize.cjs family. Deliberately at the
# repository ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Picked up
# by the shared tests-core CI job via its tests/mcp-gitlab-*.test.sh
# glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module (the same recipe every sibling
# tests/mcp-gitlab-report*.test.sh file already uses), and a throwaway PAT
# file written into a scratch directory. Invoked directly under `node`/`sh`,
# never through the harness's own MCP tool dispatch (.claude/field-notes.md
# §12 — a live MCP server process caches its tool modules at startup, so
# exercising the CHANGE this way would silently prove nothing about code
# edited after that process last started).
#
# Scenarios:
#   1. "close: true" + {cause: "channel-outage", reason: "<non-empty>"} is
#      accepted, persists both fields verbatim on the entry, still stamps
#      "ended" from the server's own clock (never anything from the marker),
#      and round-trips through report_get.
#   2. Same as 1 but with cause "orchestrator-delay" — the second named
#      cause, the one #484's own narrower "outageDelayed" could never state.
#   3. Same as 1 but with cause "other" — the escape valve for an
#      unanticipated cause.
#   4. An ordinary "close: true" call with NO "closeDelayed" leaves the field
#      entirely ABSENT on the entry — never present as an explicit null —
#      the same "absent unless it actually applies" discipline "autoClosed"
#      already uses.
#   5. "closeDelayed" supplied WITHOUT "close: true" in the same call is
#      refused ("dispatch-patch-close-delayed-requires-close"), and mutates
#      nothing — the entry stays exactly as it was before the call.
#   6. An unrecognized "cause" value (with "close: true" and a non-empty
#      reason) is refused (agent-core #486: the STRUCTURAL shape check —
#      unknown cause/key, a missing required key, "reason" shorter than the
#      schema's own minLength — is now generic, against the shipped schema's
#      own "closeDelayed" sub-schema, all under the single "dispatch-patch-
#      close-delayed" rule name), naming the allowed set, and mutates nothing.
#   7. A missing "cause" key (with "close: true" and only "reason") is
#      refused the same way as case 6 (undefined is not one of the allowed
#      values), and mutates nothing.
#   8. An empty-string "reason" (with "close: true" and a valid "cause") is
#      refused (schema minLength: 1 — same generic "dispatch-patch-close-
#      delayed" rule as case 6), and mutates nothing.
#   9. A whitespace-only "reason" passes the schema's own minLength: 1 (it
#      only counts characters, never trims) but is refused anyway — one rule
#      the schema dialect genuinely cannot express, kept hand-coded on top
#      ("dispatch-patch-close-delayed-reason", validateNonEmptyString).
#  10. A missing "reason" key (with "close: true" and only "cause") is
#      refused the same generic way as case 6, and mutates nothing.
#  11. An unknown key INSIDE "closeDelayed" itself (e.g. "notAField") is
#      refused the same generic way as case 6, naming the allowed set, and
#      mutates nothing.
#  12. "closeDelayed: null" together with "close: true" is accepted exactly
#      like case 4 (omitted) — null means "not supplied", never a value
#      needing validation, the same "explicit null is a no-op, not a value
#      to check" convention report_finalize's own (now-removed, Task #540)
#      "tokensUnavailable" argument used to follow.
#  13. A genuinely unknown patch-level key is still refused
#      ("dispatch-patch-unknown-field"), and the refusal names "closeDelayed"
#      among the allowed keys — proving the renamed field was actually wired
#      into the allow-list, not merely accepted by accident.
#  14. A second "close: true" (with or without "closeDelayed") against an
#      entry whose window is already closed is refused
#      ("dispatch-window-already-closed") exactly as before this Task —
#      "closeDelayed" grants no bypass of the existing no-reopen rule.
#  15. The retired "outageDelayed" plain-string key is now a genuinely
#      unknown patch-level key — a patch carrying it (even together with
#      "close: true") is refused ("dispatch-patch-unknown-field"), proving
#      the old spelling was actually removed, not merely left dormant
#      alongside the new one.
#  16. A close whose server clock reads 1 ms earlier than "started" succeeds
#      with ended === started, a clockStepBackMs marker, and an unusable window.
#  17. A normal close carries no marker and stays usable.
#  18. The round-boundary auto-close and the finalize sweep clamp the same way.
#  19. Any other violation stays refused: dispatch-window-order directly, and
#      end to end an unparseable stored started (dispatch-window-unparseable);
#      an early endedOverride with a healthy clock sets no marker.
#  20. Billing readers (lateCloseReason, the close-time backfill) skip a clamped
#      window with a reason naming the clamp.
# The server clock is injected (a fake Date), so no case is timing-dependent.
#
# Usage: sh tests/mcp-gitlab-report-close-delayed.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-4 — report_patch_dispatch closes a window and accepts closeDelayed
#   REP-DISP-12 — a consumer excludes a clamped window next to the guessed bounds
#   REP-DISP-23 — a close whose clock reads earlier than started stores a zero-length window
#   REP-DISP-24 — a clamped window carries clockStepBackMs and is unusable for duration
#   REP-DISP-25 — only a server-clock window-order violation is clamped
#   REP-TOKEN-16 — isUsableWindow excludes the clock-step-back marker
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-close-delayed-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling report test's own
# runner already is).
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-close-delayed-1234567890\n', 'utf8');

const PROJECT_ID = 1;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}
function assertEq(label, actual, expected) {
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const reportOpen = loadTool('report-open.cjs');
const reportAppendDispatch = loadTool('report-append-dispatch.cjs');
const reportPatchDispatch = loadTool('report-patch-dispatch.cjs');
const reportGet = loadTool('report-get.cjs');
const {
  autoCloseOpenWindowsForNewRound,
  sweepOpenDispatchWindows,
  validateEndedNotBeforeStarted,
  stampEnded,
  isGuessedBoundEntry,
} = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const { isUsableWindow, lateCloseReason } = require(path.join(toolsDir, 'lib', 'window-usability.cjs'));
const { backfillUntrackedDispatchWindows } = require(path.join(toolsDir, 'lib', 'close-time-backfill.cjs'));

// ---- stub GitLab server: one project, notes keyed per Task iid, in memory
let notesByTask = {};
let nextId = 1;

function notesFor(taskIid) {
  if (!notesByTask[taskIid]) notesByTask[taskIid] = [];
  return notesByTask[taskIid];
}
function findNote(id) {
  for (const taskIid of Object.keys(notesByTask)) {
    const found = notesByTask[taskIid].find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const notesBaseMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/notes(?:/(\\d+))?$'));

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

    if (!notesBaseMatch) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const taskIid = notesBaseMatch[1];
    const notes = notesFor(taskIid);

    if (!notesBaseMatch[2]) {
      if (req.method === 'GET') {
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      if (req.method === 'POST') {
        const note = {
          id: nextId++,
          body: parsedBody.body,
          author: { username: 'teststub-architect' },
          created_at: new Date().toISOString(),
        };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const noteId = Number(notesBaseMatch[2]);
      const note = findNote(noteId);
      if (!note) {
        send(404, { message: 'note not found in stub' });
        return;
      }
      if (req.method === 'GET') {
        send(200, note);
        return;
      }
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        send(200, note);
        return;
      }
    }

    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

const SONNET = { family: 'sonnet', id: 'claude-sonnet-5' };

// Task #869: the server's own clock is injected, so no case depends on how
// fast two real stamps happen to land. Every no-argument `new Date()` (what
// report-schema.cjs's nowIso() reads) returns a strictly increasing fake
// time, 1 s apart, until a case pins it with `clock.fixed` to force a
// backward step. Dated constructors and Date.parse stay the real ones.
const RealDate = Date;
const clock = { now: RealDate.parse('2026-01-01T00:00:00.000Z'), fixed: null };
class FakeDate extends RealDate {
  constructor(...args) {
    if (args.length > 0) return new RealDate(...args);
    if (clock.fixed !== null) return new RealDate(clock.fixed);
    clock.now += 1000;
    return new RealDate(clock.now);
  }
}
global.Date = FakeDate;

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // Task #540: point report_finalize's own token-split resolution at a
  // directory that never exists, so it never scans this machine's real
  // "~/.claude/projects" transcript history — this file's own fixtures
  // never intend to exercise that (tools/lib/token-split-resolve.cjs's own
  // MCP_GITLAB_CLAUDE_PROJECTS_DIR override).
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  let taskIid = 600;
  async function freshOpenTaskWithOneDispatch() {
    taskIid += 1;
    const t = taskIid;
    const open = await reportOpen.handler({ taskIid: t, issue: null, branch: 'task/' + t + '-x' });
    assertTrue('setup-report-open-' + t, open.isError === false, JSON.stringify(open));
    // #551: agent_id/session_id are now REQUIRED at append time — a fixed
    // dummy pair (never asserted on; out of this file's own scope) keeps
    // this helper's single call site valid.
    const appended = await reportAppendDispatch.handler({
      taskIid: t,
      entry: { role: 'coder', kind: 'initial', model: SONNET, agent_id: 'agent-' + t, session_id: 'session-' + t },
    });
    assertTrue('setup-append-dispatch-' + t, appended.isError === false, JSON.stringify(appended));
    const report = JSON.parse((await reportGet.handler({ taskIid: t })).content[0].text).report;
    const seq = report.dispatches[0].seq;
    return { t, seq, startedBefore: report.dispatches[0].started };
  }
  async function currentEntry(t, seq) {
    const report = JSON.parse((await reportGet.handler({ taskIid: t })).content[0].text).report;
    return report.dispatches.find((d) => d.seq === seq);
  }

  // ===== Case 1: close:true + {cause: "channel-outage", reason: "..."} —
  // accepted, persisted verbatim, "ended" still server-stamped.
  const c1 = await freshOpenTaskWithOneDispatch();
  const reason1 = 'MCP channel unreachable for ~20 minutes; close call could not be made until reconnect';
  const patch1 = await reportPatchDispatch.handler({
    taskIid: c1.t,
    seq: c1.seq,
    patch: { close: true, closeDelayed: { cause: 'channel-outage', reason: reason1 } },
  });
  assertTrue('case1-accepted', patch1.isError === false, JSON.stringify(patch1));
  const entry1 = await currentEntry(c1.t, c1.seq);
  assertTrue('case1-close-delayed-persisted', !!entry1.closeDelayed, JSON.stringify(entry1));
  assertEq('case1-cause-persisted', entry1.closeDelayed.cause, 'channel-outage');
  assertEq('case1-reason-persisted', entry1.closeDelayed.reason, reason1);
  assertTrue('case1-ended-is-timestamp', typeof entry1.ended === 'string' && !Number.isNaN(Date.parse(entry1.ended)), JSON.stringify(entry1));
  assertEq('case1-started-untouched', entry1.started, c1.startedBefore);

  // ===== Case 2: cause "orchestrator-delay" — the second named cause,
  // exactly the one #484's own "outageDelayed" could never state.
  const c2 = await freshOpenTaskWithOneDispatch();
  const reason2 = 'Architect was mid-run on a sibling Task; window was left open ~72 minutes after the sub-session returned';
  const patch2 = await reportPatchDispatch.handler({
    taskIid: c2.t,
    seq: c2.seq,
    patch: { close: true, closeDelayed: { cause: 'orchestrator-delay', reason: reason2 } },
  });
  assertTrue('case2-accepted', patch2.isError === false, JSON.stringify(patch2));
  const entry2 = await currentEntry(c2.t, c2.seq);
  assertEq('case2-cause-persisted', entry2.closeDelayed.cause, 'orchestrator-delay');
  assertEq('case2-reason-persisted', entry2.closeDelayed.reason, reason2);

  // ===== Case 3: cause "other" — the escape valve.
  const c3 = await freshOpenTaskWithOneDispatch();
  const reason3 = 'host clock was paused by OS sleep between the two calls';
  const patch3 = await reportPatchDispatch.handler({
    taskIid: c3.t,
    seq: c3.seq,
    patch: { close: true, closeDelayed: { cause: 'other', reason: reason3 } },
  });
  assertTrue('case3-accepted', patch3.isError === false, JSON.stringify(patch3));
  const entry3 = await currentEntry(c3.t, c3.seq);
  assertEq('case3-cause-persisted', entry3.closeDelayed.cause, 'other');

  // ===== Case 4: ordinary close:true, no closeDelayed — field stays
  // entirely ABSENT, never an explicit null.
  const c4 = await freshOpenTaskWithOneDispatch();
  const patch4 = await reportPatchDispatch.handler({ taskIid: c4.t, seq: c4.seq, patch: { close: true } });
  assertTrue('case4-accepted', patch4.isError === false, JSON.stringify(patch4));
  const entry4 = await currentEntry(c4.t, c4.seq);
  assertTrue('case4-close-delayed-absent', !Object.prototype.hasOwnProperty.call(entry4, 'closeDelayed'), JSON.stringify(entry4));

  // ===== Case 5: closeDelayed WITHOUT close:true — refused, no mutation.
  const c5 = await freshOpenTaskWithOneDispatch();
  const patch5 = await reportPatchDispatch.handler({
    taskIid: c5.t,
    seq: c5.seq,
    patch: { closeDelayed: { cause: 'other', reason: 'channel was down' } },
  });
  assertTrue(
    'case5-refused',
    patch5.isError === true && /dispatch-patch-close-delayed-requires-close/.test(patch5.content[0].text),
    JSON.stringify(patch5),
  );
  const entry5 = await currentEntry(c5.t, c5.seq);
  assertTrue('case5-still-open', entry5.ended === null || entry5.ended === undefined, JSON.stringify(entry5));
  assertTrue('case5-no-close-delayed', !Object.prototype.hasOwnProperty.call(entry5, 'closeDelayed'), JSON.stringify(entry5));

  // ===== Case 6: unrecognized cause value — refused, no mutation.
  const c6 = await freshOpenTaskWithOneDispatch();
  const patch6 = await reportPatchDispatch.handler({
    taskIid: c6.t,
    seq: c6.seq,
    patch: { close: true, closeDelayed: { cause: 'operator-forgot', reason: 'some reason' } },
  });
  assertTrue(
    'case6-refused',
    patch6.isError === true && /dispatch-patch-close-delayed: /.test(patch6.content[0].text),
    JSON.stringify(patch6),
  );
  const entry6 = await currentEntry(c6.t, c6.seq);
  assertTrue('case6-still-open', entry6.ended === null || entry6.ended === undefined, JSON.stringify(entry6));

  // ===== Case 7: missing cause key — refused the same way as case 6.
  const c7 = await freshOpenTaskWithOneDispatch();
  const patch7 = await reportPatchDispatch.handler({
    taskIid: c7.t,
    seq: c7.seq,
    patch: { close: true, closeDelayed: { reason: 'some reason' } },
  });
  assertTrue(
    'case7-refused',
    patch7.isError === true && /dispatch-patch-close-delayed: /.test(patch7.content[0].text),
    JSON.stringify(patch7),
  );
  const entry7 = await currentEntry(c7.t, c7.seq);
  assertTrue('case7-still-open', entry7.ended === null || entry7.ended === undefined, JSON.stringify(entry7));

  // ===== Case 8: empty-string reason — refused, no mutation.
  const c8 = await freshOpenTaskWithOneDispatch();
  const patch8 = await reportPatchDispatch.handler({
    taskIid: c8.t,
    seq: c8.seq,
    patch: { close: true, closeDelayed: { cause: 'channel-outage', reason: '' } },
  });
  assertTrue(
    'case8-refused',
    patch8.isError === true && /dispatch-patch-close-delayed: /.test(patch8.content[0].text),
    JSON.stringify(patch8),
  );
  const entry8 = await currentEntry(c8.t, c8.seq);
  assertTrue('case8-still-open', entry8.ended === null || entry8.ended === undefined, JSON.stringify(entry8));

  // ===== Case 9: whitespace-only reason — refused the same way as case 8.
  const c9 = await freshOpenTaskWithOneDispatch();
  const patch9 = await reportPatchDispatch.handler({
    taskIid: c9.t,
    seq: c9.seq,
    patch: { close: true, closeDelayed: { cause: 'channel-outage', reason: '   ' } },
  });
  assertTrue(
    'case9-refused',
    patch9.isError === true && /dispatch-patch-close-delayed-reason/.test(patch9.content[0].text),
    JSON.stringify(patch9),
  );

  // ===== Case 10: missing reason key — refused the same way as case 8.
  const c10 = await freshOpenTaskWithOneDispatch();
  const patch10 = await reportPatchDispatch.handler({
    taskIid: c10.t,
    seq: c10.seq,
    patch: { close: true, closeDelayed: { cause: 'channel-outage' } },
  });
  assertTrue(
    'case10-refused',
    patch10.isError === true && /dispatch-patch-close-delayed: /.test(patch10.content[0].text),
    JSON.stringify(patch10),
  );
  const entry10 = await currentEntry(c10.t, c10.seq);
  assertTrue('case10-still-open', entry10.ended === null || entry10.ended === undefined, JSON.stringify(entry10));

  // ===== Case 11: unknown key inside closeDelayed itself — refused, no
  // mutation.
  const c11 = await freshOpenTaskWithOneDispatch();
  const patch11 = await reportPatchDispatch.handler({
    taskIid: c11.t,
    seq: c11.seq,
    patch: { close: true, closeDelayed: { cause: 'channel-outage', reason: 'x', notAField: 'y' } },
  });
  assertTrue(
    'case11-refused',
    patch11.isError === true && /dispatch-patch-close-delayed: /.test(patch11.content[0].text),
    JSON.stringify(patch11),
  );
  const entry11 = await currentEntry(c11.t, c11.seq);
  assertTrue('case11-still-open', entry11.ended === null || entry11.ended === undefined, JSON.stringify(entry11));

  // ===== Case 12: closeDelayed: null together with close:true — accepted,
  // same as omitted (case 4) — null means "not supplied".
  const c12 = await freshOpenTaskWithOneDispatch();
  const patch12 = await reportPatchDispatch.handler({ taskIid: c12.t, seq: c12.seq, patch: { close: true, closeDelayed: null } });
  assertTrue('case12-accepted', patch12.isError === false, JSON.stringify(patch12));
  const entry12 = await currentEntry(c12.t, c12.seq);
  assertTrue('case12-close-delayed-absent', !Object.prototype.hasOwnProperty.call(entry12, 'closeDelayed'), JSON.stringify(entry12));

  // ===== Case 13: a genuinely unknown patch-level key is still refused, and
  // the refusal names "closeDelayed" among the allowed keys.
  const c13 = await freshOpenTaskWithOneDispatch();
  const patch13 = await reportPatchDispatch.handler({ taskIid: c13.t, seq: c13.seq, patch: { close: true, notAField: 'x' } });
  assertTrue(
    'case13-refused',
    patch13.isError === true && /dispatch-patch-unknown-field/.test(patch13.content[0].text),
    JSON.stringify(patch13),
  );
  assertTrue('case13-allow-list-mentions-close-delayed', /closeDelayed/.test(patch13.content[0].text), JSON.stringify(patch13));

  // ===== Case 14: a second close (with or without closeDelayed) against an
  // already-closed entry is refused exactly as before this Task —
  // closeDelayed grants no bypass of the no-reopen rule.
  const c14 = await freshOpenTaskWithOneDispatch();
  const patch14a = await reportPatchDispatch.handler({ taskIid: c14.t, seq: c14.seq, patch: { close: true } });
  assertTrue('case14-setup-close-ok', patch14a.isError === false, JSON.stringify(patch14a));
  const patch14b = await reportPatchDispatch.handler({
    taskIid: c14.t,
    seq: c14.seq,
    patch: { close: true, closeDelayed: { cause: 'other', reason: 'trying to explain it away after the fact' } },
  });
  assertTrue(
    'case14-second-close-refused',
    patch14b.isError === true && /dispatch-window-already-closed/.test(patch14b.content[0].text),
    JSON.stringify(patch14b),
  );
  const entry14 = await currentEntry(c14.t, c14.seq);
  assertTrue('case14-no-close-delayed-smuggled-in', !Object.prototype.hasOwnProperty.call(entry14, 'closeDelayed'), JSON.stringify(entry14));

  // ===== Case 15: the retired "outageDelayed" plain-string key is now a
  // genuinely unknown patch-level key — refused, proving the old spelling
  // was actually removed rather than merely left dormant alongside the new
  // one.
  const c15 = await freshOpenTaskWithOneDispatch();
  const patch15 = await reportPatchDispatch.handler({
    taskIid: c15.t,
    seq: c15.seq,
    patch: { close: true, outageDelayed: 'channel was down' },
  });
  assertTrue(
    'case15-refused',
    patch15.isError === true && /dispatch-patch-unknown-field/.test(patch15.content[0].text),
    JSON.stringify(patch15),
  );
  const entry15 = await currentEntry(c15.t, c15.seq);
  assertTrue('case15-still-open', entry15.ended === null || entry15.ended === undefined, JSON.stringify(entry15));

  // ===== Case 16 (REP-DISP-23/24): the server clock reads 1 ms EARLIER than
  // the entry's "started" at close time -> the close succeeds, ended ===
  // started, clockStepBackMs holds the measured step, and the window is
  // unusable for duration.
  const c16 = await freshOpenTaskWithOneDispatch();
  const startedMs16 = RealDate.parse(c16.startedBefore);
  clock.fixed = startedMs16 - 1;
  const patch16 = await reportPatchDispatch.handler({ taskIid: c16.t, seq: c16.seq, patch: { close: true } });
  clock.fixed = null;
  assertTrue('case16-step-back-close-accepted', patch16.isError === false, JSON.stringify(patch16));
  const entry16 = await currentEntry(c16.t, c16.seq);
  assertEq('case16-ended-clamped-to-started', entry16.ended, entry16.started);
  assertEq('case16-marker-holds-measured-step', entry16.clockStepBackMs, 1);
  assertTrue('case16-window-unusable-for-duration', isUsableWindow(entry16) === false, JSON.stringify(entry16));
  assertTrue('case16-guessed-bound-reader-agrees', isGuessedBoundEntry(entry16) === true, JSON.stringify(entry16));

  // ===== Case 17 (REP-DISP-24): a normal close carries no marker and stays
  // usable.
  const c17 = await freshOpenTaskWithOneDispatch();
  const patch17 = await reportPatchDispatch.handler({ taskIid: c17.t, seq: c17.seq, patch: { close: true } });
  assertTrue('case17-normal-close-accepted', patch17.isError === false, JSON.stringify(patch17));
  const entry17 = await currentEntry(c17.t, c17.seq);
  assertTrue('case17-no-marker', !Object.prototype.hasOwnProperty.call(entry17, 'clockStepBackMs'), JSON.stringify(entry17));
  assertTrue('case17-ended-after-started', RealDate.parse(entry17.ended) > RealDate.parse(entry17.started), JSON.stringify(entry17));
  assertTrue('case17-window-usable', isUsableWindow(entry17) === true, JSON.stringify(entry17));

  // ===== Case 18 (REP-DISP-23): the round-boundary auto-close and the
  // finalize sweep clamp the same way.
  const open18 = { seq: 1, role: 'coder', kind: 'initial', started: '2026-02-01T00:00:00.000Z', ended: null };
  clock.fixed = RealDate.parse(open18.started) - 5;
  const auto18 = autoCloseOpenWindowsForNewRound([open18]).dispatches[0];
  const sweep18 = sweepOpenDispatchWindows({ dispatches: [open18] }).dispatches[0];
  clock.fixed = null;
  assertEq('case18-auto-close-ended-clamped', auto18.ended, open18.started);
  assertEq('case18-auto-close-marker', auto18.clockStepBackMs, 5);
  assertTrue('case18-auto-close-unusable', isUsableWindow(auto18) === false, JSON.stringify(auto18));
  assertEq('case18-sweep-ended-clamped', sweep18.ended, open18.started);
  assertEq('case18-sweep-marker', sweep18.clockStepBackMs, 5);
  assertTrue('case18-sweep-unusable', isUsableWindow(sweep18) === false, JSON.stringify(sweep18));

  // ===== Case 19 (REP-DISP-25): a window-order violation that is not the
  // server clock stepping back stays refused.
  const orderCheck19 = validateEndedNotBeforeStarted('2026-02-01T00:00:01.000Z', '2026-02-01T00:00:00.000Z');
  assertTrue(
    'case19-order-violation-still-refused',
    orderCheck19.ok === false && orderCheck19.rule === 'dispatch-window-order',
    JSON.stringify(orderCheck19),
  );
  const unparseable19 = stampEnded('not-a-timestamp');
  assertEq('case19-unparseable-started-not-clamped', unparseable19.clockStepBackMs, null);
  // End to end: a stored entry whose "started" is unparseable is NOT a clock
  // step, so report_patch_dispatch still refuses the close and writes neither
  // ended nor a marker.
  const c19 = await freshOpenTaskWithOneDispatch();
  const note19 = notesFor(String(c19.t)).find((n) => String(n.body).includes(c19.startedBefore));
  assertTrue('case19-setup-note-found', !!note19);
  note19.body = note19.body.split(c19.startedBefore).join('not-a-timestamp');
  const patch19 = await reportPatchDispatch.handler({ taskIid: c19.t, seq: c19.seq, patch: { close: true } });
  assertTrue(
    'case19-unparseable-started-refused',
    patch19.isError === true && /dispatch-window-unparseable/.test(patch19.content[0].text),
    JSON.stringify(patch19),
  );
  assertTrue('case19-no-marker-written', !/clockStepBackMs/.test(note19.body), note19.body);
  // The early endedOverride path with a healthy clock: the override is
  // ignored (it predates "started"), the clock stamp is used, and no marker
  // is set because the clock did not step back.
  const healthy19 = { seq: 1, role: 'coder', kind: 'initial', started: new RealDate(clock.now - 10000).toISOString(), ended: null };
  const early19 = new RealDate(clock.now - 20000).toISOString();
  const auto19 = autoCloseOpenWindowsForNewRound([healthy19], early19).dispatches[0];
  assertTrue(
    'case19-early-override-not-clamped',
    auto19.clockStepBackMs === undefined && auto19.ended !== early19 && RealDate.parse(auto19.ended) > RealDate.parse(healthy19.started),
    JSON.stringify(auto19),
  );

  // ===== Case 20 (REP-DISP-24): billing readers skip a clamped window. An
  // explicitly closed marked entry has neither closeDelayed nor autoClosed,
  // so lateCloseReason must know the marker itself.
  const marked20 = { seq: 1, started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:00:00.000Z', clockStepBackMs: 1 };
  const reason20 = lateCloseReason(marked20);
  assertTrue('case20-billing-skips-marked-window', typeof reason20 === 'string' && /clockStepBackMs/.test(reason20), String(reason20));
  assertEq('case20-unmarked-explicit-close-still-billable', lateCloseReason({ started: marked20.started, ended: '2026-02-01T00:05:00.000Z' }), null);
  const bf20 = await backfillUntrackedDispatchWindows(null, 1, 1, { dispatches: [marked20] }, 1);
  const w20 = (bf20.windows || []).find((w) => w.seq === 1);
  assertTrue(
    'case20-backfill-skip-reason-names-clamp',
    !!w20 && w20.guessedBound === true && /clock-step-back clamp/.test(w20.reason) && !/legacy zero-length/.test(w20.reason),
    JSON.stringify(bf20),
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
    'OK: all mcp-gitlab-report-close-delayed.test.sh cases passed (report_patch_dispatch\'s "closeDelayed" ' +
      'marker: accepted only together with "close: true", persists a {cause, reason} object verbatim on the ' +
      'dispatches[] entry (cause from a closed set covering channel-outage/orchestrator-delay/other) while ' +
      '"started"/"ended" stay exactly server-stamped; absent entirely (never an explicit null) when not ' +
      'supplied or supplied as null; refused when supplied without "close: true", with an unrecognized cause, ' +
      'a missing/blank reason, or an unknown key inside the object; grants no bypass of the pre-existing ' +
      'already-closed-window refusal; the unknown-field refusal names it among the allowed keys; and the ' +
      'retired "outageDelayed" plain-string spelling is now itself a genuinely unknown, refused key)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  if (failures.length > 0) process.stderr.write(failures.join('\n') + '\n');
  // The stub server is still listening; exit explicitly so a thrown case
  // fails fast instead of hanging the suite.
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"

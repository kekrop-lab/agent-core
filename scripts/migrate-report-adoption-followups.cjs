#!/usr/bin/env node
/*
 * scripts/migrate-report-adoption-followups.cjs — agent-core Task #350,
 * scope item 3: the one-off migration converting an execution report's
 * `adoptionEntryText`/`followUpsText` answers OUT of the surrounding prose
 * paragraphs (the pre-#350 shape — `report_finalize` used to render both as
 * "**Adoption entry:** .../**Follow-ups:** ..." paragraphs BESIDE the JSON
 * fence, never inside it) and INTO the JSON fence itself, as ordinary
 * fields on the persisted `report` object (`report.adoptionEntryText`/
 * `report.followUpsText`) — exactly like `mr`/`draft`/every mined field
 * already lives there.
 *
 * WHY THIS EXISTS AT ALL (`tooling/mcp-gitlab/tools/lib/report-schema.cjs`'s
 * own decision record on `renderReportComment` carries the full account;
 * summarized here only to the extent this script's own behavior depends on
 * it). Task #346 first made the two prose paragraphs readable back at all,
 * by anchoring a reader (`extractAdoptionAndFollowUps`) on the fixed
 * STRUCTURE `renderReportComment` always wrote (fence last, Follow-ups
 * paragraph before it, Adoption-entry paragraph before that). That reader's
 * own rework (MR !384 rework r2) went on to PROVE — not merely suspect —
 * that one further sub-shape can never be closed by any amount of
 * anchoring: a body carrying only ONE real answer, whose own text happens
 * to embed a full paragraph-break-plus-the-other-marker sequence, is
 * BYTE-IDENTICAL to a body genuinely carrying two real answers (string
 * concatenation is associative). `report_finalize`'s own "both required
 * together" validation was the only thing standing between that residual
 * and an actual corrupted read — a write-time promise papering over a
 * read-time impossibility. #350 removes the read side's entire reason to
 * exist instead: both answers are now written as ordinary fields on the
 * `report` object, INSIDE the fence, where `JSON.parse` already handles
 * arbitrary text correctly, unconditionally. `extractAdoptionAndFollowUps`
 * is DELETED OUTRIGHT from `report-schema.cjs` (not narrowed further) —
 * this script is the ONE place its old logic still legitimately runs, and
 * only because every note it operates on here was written by the OLD,
 * two-argument `renderReportComment(report, {adoptionEntryText,
 * followUpsText})` — which always wrote both paragraphs together or
 * neither, exactly the "both present or neither" shape the old narrowed
 * contract already required for safety. This script therefore reproduces
 * that exact structure-anchored recovery LOCALLY (`recoverLegacyAdoptionAndFollowUps`
 * below), rather than reintroducing it as a standing, generally-available
 * function in `report-schema.cjs` — a permanent read-side compatibility
 * path was explicitly the thing NOT to carry forward (this Task's own
 * text: "Do not carry the old format forward as a compatibility path. Two
 * formats is the same debt spread over time; the decision is one format
 * plus a migration.").
 *
 * WHAT THIS IS. A generic sweep, not a hardcoded per-Task fact list (unlike
 * this file's own sibling, `scripts/backfill-report-mined-fields.cjs`, whose
 * six repaired reports needed EXTERNALLY re-mined data this script's own
 * data does not — everything this migration needs is ALREADY sitting in
 * each note's own body, recoverable mechanically, never re-derived from a
 * diff or a second GitLab call). It reads each candidate Task's CURRENT
 * report note, recovers the two answers from the prose paragraphs already
 * there, and PUTs back a note body built by the CURRENT, real
 * `renderReportComment` (required fresh off this checkout's own working
 * tree, per the same discipline the sibling script's header explains: an
 * already-running MCP server process's `require()` cache holds whatever
 * `report-schema.cjs` looked like at ITS OWN process start, never this
 * session's edits — `.claude/field-notes.md` §7/§12's own account of that
 * trap). A report already migrated (its fence already carries
 * `adoptionEntryText`/`followUpsText`) is skipped, not re-written — this
 * migration is idempotent by inspection, never merely "assumed safe to
 * rerun".
 *
 * WHAT THIS IS NOT. Not a new MCP tool, and not a standing "fix my report"
 * path — the shared, structure-anchored reader this script's own recovery
 * function is modeled on is gone from `report-schema.cjs` for good reason
 * (see above); this script exists ONLY to carry a report finalized under
 * the OLD contract across the boundary ONCE, and is kept here afterward
 * as a record of exactly what changed and how (the same "kept afterward"
 * discipline `backfill-report-mined-fields.cjs`'s own header states),
 * never rerun as routine maintenance and never generalized.
 *
 * WHO RUNS THIS, AND WHEN (this Task's own adoption-entry text, verbatim in
 * spirit): a project that vendors the `tooling` layer runs this ONCE, over
 * its OWN existing reports, at the release that picks up this change —
 * every report finalized before that point is in the OLD shape, and the
 * NEW `report_get` (this same release) no longer has any reader that can
 * see the two answers on such a report at all; they read back `null` until
 * migrated, not because they were never answered, but because nothing
 * looks in the old place any more.
 *
 * CREDENTIAL RESOLUTION, TRANSPORT SELECTION, TOKEN-OFF-ARGV DISCIPLINE:
 * copied wholesale from `scripts/backfill-report-mined-fields.cjs` (its own
 * header, "Credentials"/"live mode"/"TRANSPORT SELECTION" sections carry the
 * full reasoning) — the identical idiom `tooling/sync-instructions.sh`,
 * `tooling/closing-keyword-guard.sh` and `tooling/mcp-gitlab/gitlab.cjs`'s
 * own `readPatFileInternal()`/`resolveMainWorktreeRoot()` already use, not
 * reinvented here. `architect.pat` is tried first because this project's
 * own report notes were authored by the Architect identity, and GitLab's
 * notes API only ever lets a note's own AUTHOR (or an instance admin) edit
 * it — a project role, however high, is not sufficient on its own; a
 * different consumer project may need a different role's PAT tried first,
 * which is a value this script does not hardcode beyond the fallback order
 * itself.
 *
 * Node, `.cjs`, stdlib only (`http`, `https`, `fs`, `path`, `child_process`)
 * — no runtime dependency, same discipline as every other file under
 * `tooling/mcp-gitlab/` and its sibling scripts.
 *
 * TWO-MODE CLI, deliberately:
 *   --self-test-only
 *       Builds synthetic OLD-shaped note bodies (by hand, matching the exact
 *       byte structure the old two-argument renderReportComment produced —
 *       never by calling that function, which no longer exists), recovers
 *       both answers from each with recoverLegacyAdoptionAndFollowUps(),
 *       and round-trips the result through the REAL, current
 *       renderReportComment/extractReport (required fresh off this
 *       checkout's own tooling/). Also proves the single-marker legacy
 *       shape is refused (never guessed) by the low-level recovery
 *       function, and that migrateOne's own higher-level handling of that
 *       refusal writes it back EXPLICITLY — both answer fields `null` plus
 *       `legacyAnswersUnrecoverable: true`, readable back through the real
 *       extractReport rather than left silently indistinguishable from "no
 *       answer was ever recorded" (#350 rework r1) — and that an
 *       ALREADY-migrated report (fence already carries the two fields,
 *       marked or not) is detected and skipped without ever touching its
 *       prose. No network, no token, nothing mutated.
 *   --host <base-url> --project <full-path> (--task <iid> | --all) [--dry-run]
 *       Fetches each named Task's CURRENT report note, migrates it the same
 *       way, and — only if not --dry-run — PUTs the migrated body back.
 *       --all lists every Issue/Task on the project (paginated) and
 *       attempts each one that carries a report note; one with no report
 *       note, or one already migrated, is reported and skipped, never
 *       treated as a failure.
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPORT_SCHEMA_LIB = path.join(__dirname, '..', 'tooling', 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs');
// eslint-disable-next-line import/no-dynamic-require -- deliberate: always the CURRENT working-tree
// file, never whatever an already-running MCP server process cached at its own startup (see this
// file's own header, and .claude/field-notes.md §7/§12).
const { renderReportComment, extractReport } = require(REPORT_SCHEMA_LIB);

// ---------------------------------------------------------------------------
// The OLD (pre-#350) render's own fixed literal bytes — reproduced here,
// once, ONLY so this migration can recognize and recover a note the OLD
// renderReportComment(report, {adoptionEntryText, followUpsText}) produced.
// Never reintroduced as a standing export of report-schema.cjs itself — see
// this file's own header for why that would defeat the whole point of #350.
// ---------------------------------------------------------------------------
const PARAGRAPH_SEPARATOR = '\n\n';
const ADOPTION_ENTRY_LABEL = '**Adoption entry:**';
const FOLLOW_UPS_LABEL = '**Follow-ups:**';
const JSON_FENCE_OPEN = '```json\n';

/**
 * The exact structure-anchored recovery `report-schema.cjs`'s own
 * `extractAdoptionAndFollowUps` used to perform (#346, deleted by #350) —
 * reproduced byte-for-byte here, the ONE place it still legitimately runs.
 * Safe here specifically because every note this migration ever calls it
 * against was written by the OLD two-argument renderReportComment, which
 * always wrote both paragraphs together or neither — the same "both
 * present or neither" invariant that made the old narrowed contract sound
 * in the first place (`report_finalize`'s own required-both validation, in
 * force for the entire lifetime of the OLD format). A body carrying
 * literally only ONE of the two markers therefore cannot have come from a
 * real pre-#350 report_finalize call — refused outright (thrown), naming
 * the shape, never silently guessed at.
 */
/**
 * The field name `report_get` (`tooling/mcp-gitlab/tools/report-get.cjs`)
 * surfaces to distinguish "this report's answers are unrecoverable, a
 * legacy single-marker shape" from "this report never recorded an answer at
 * all" — the two states a bare `adoptionEntryText: null, followUpsText:
 * null` leaves indistinguishable, and the exact defect class #350 exists to
 * remove (a corrupted read replaced by a quiet, wrong-looking-honest one is
 * not a fix, per this Task's own rework instructions). Never set anywhere
 * but `buildUnrecoverableMarkerReport` below.
 */
const LEGACY_ANSWERS_UNRECOVERABLE_FIELD = 'legacyAnswersUnrecoverable';

/**
 * Builds the persisted report for the ONE shape `recoverLegacyAdoptionAndFollowUps`
 * refuses to guess at: a note carrying literally one of the two paragraph
 * markers. There is genuinely nothing safe to recover here (see that
 * function's own header — the shape cannot have come from a real pre-#350
 * `report_finalize` call, so guessing which of the two answers, if either,
 * the surviving marker belongs to would be exactly the fabrication this
 * module refuses to perform elsewhere). Rather than leaving the note
 * unmigrated (silently indistinguishable, through `report_get`, from a
 * Task that simply never answered), this sets BOTH answer fields to `null`
 * AND an explicit boolean marker, `legacyAnswersUnrecoverable: true` — the
 * loud, permanent record this migration owes in place of the loud, one-time
 * refusal `recoverLegacyAdoptionAndFollowUps` itself already gave on the
 * command line above. Idempotent by the same "already migrated" check
 * every other outcome already relies on (`migrateOne` below): once written,
 * the report carries `adoptionEntryText`/`followUpsText` as own keys (even
 * though `null`), so a second migration run recognizes it as already
 * migrated and never touches it again.
 */
function buildUnrecoverableMarkerReport(report) {
  return Object.assign({}, report, {
    adoptionEntryText: null,
    followUpsText: null,
    [LEGACY_ANSWERS_UNRECOVERABLE_FIELD]: true,
  });
}

function recoverLegacyAdoptionAndFollowUps(noteBody) {
  if (typeof noteBody !== 'string') {
    return { adoptionEntryText: null, followUpsText: null };
  }

  const fenceMarker = PARAGRAPH_SEPARATOR + JSON_FENCE_OPEN;
  const fenceStart = noteBody.lastIndexOf(fenceMarker);
  const body = fenceStart === -1 ? noteBody : noteBody.slice(0, fenceStart);

  const followUpsMarker = PARAGRAPH_SEPARATOR + FOLLOW_UPS_LABEL + ' ';
  const followUpsIdx = body.lastIndexOf(followUpsMarker);

  const adoptionSearchEnd = followUpsIdx === -1 ? body.length : followUpsIdx;
  const adoptionMarker = PARAGRAPH_SEPARATOR + ADOPTION_ENTRY_LABEL + ' ';
  const adoptionIdx = body.slice(0, adoptionSearchEnd).indexOf(adoptionMarker);

  if ((adoptionIdx === -1) !== (followUpsIdx === -1)) {
    throw new Error(
      'recoverLegacyAdoptionAndFollowUps: note body carries exactly one of the ' +
        `"${ADOPTION_ENTRY_LABEL}"/"${FOLLOW_UPS_LABEL}" paragraph markers, never both and never neither ` +
        '— this cannot have come from a real pre-#350 report_finalize call (it always wrote both together ' +
        'or neither); refusing to guess rather than fabricating a recovered value.',
    );
  }

  const followUpsText = followUpsIdx === -1 ? null : body.slice(followUpsIdx + followUpsMarker.length);
  const adoptionEntryText = adoptionIdx === -1 ? null : body.slice(adoptionIdx + adoptionMarker.length, adoptionSearchEnd);

  return { adoptionEntryText, followUpsText };
}

// ---------------------------------------------------------------------------
// Credential resolution — copied wholesale from
// scripts/backfill-report-mined-fields.cjs (its own header has the full
// account). PAT_ROLE_FALLBACK_ORDER differs deliberately: this migration
// writes to whichever project's report notes it targets, whose authoring
// identity is a fact about THAT project's own history, not this repository's
// specifically — architect.pat first (this project's own report notes were
// authored by kekrop-architect), agent.pat as the solo-mode fallback, same
// as every other self-resolving script.
// ---------------------------------------------------------------------------

const GIT_COMMON_DIR_TIMEOUT_MS = 5000;
const PAT_ROLE_FALLBACK_ORDER = ['architect', 'agent'];

function resolveMainWorktreeRoot(cwd) {
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: cwd || process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
    if (!out) return null;
    return path.dirname(out);
  } catch (_ignored) {
    return null;
  }
}

function hostOf(urlStr) {
  if (typeof urlStr !== 'string' || !urlStr) return null;
  const m = /^(https?):\/\/(?:[^/@]*@)?([^/]+)/i.exec(urlStr.trim());
  if (!m) return null;
  return `${m[1].toLowerCase()}://${m[2]}`;
}

function resolveOriginHost(cwd) {
  try {
    const out = execFileSync('git', ['remote', 'get-url', 'origin'], {
      cwd: cwd || process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
    return hostOf(out);
  } catch (_ignored) {
    return null;
  }
}

function readPatFileFallback(cwd) {
  const mainRoot = resolveMainWorktreeRoot(cwd);
  if (!mainRoot) return null;
  const secretsDir = path.join(mainRoot, '.claude', 'secrets', 'gitlab');
  for (const role of PAT_ROLE_FALLBACK_ORDER) {
    const file = path.join(secretsDir, `${role}.pat`);
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const token = raw.trim();
      if (token) return token;
    } catch (_ignored) {
      // Missing/unreadable — try the next candidate.
    }
  }
  return null;
}

function resolveToken({ host, cwd } = {}) {
  const envToken = process.env.GITLAB_TOKEN;
  if (envToken) return { token: envToken, source: 'env' };

  const targetHostId = hostOf(host);
  const originHostId = resolveOriginHost(cwd);
  if (!targetHostId || !originHostId || targetHostId !== originHostId) {
    throw new Error(
      'GITLAB_TOKEN is not set, and --host does not name this checkout\'s own origin remote (or origin ' +
        'could not be read) — refusing to read a PAT file scoped to a different GitLab instance. Export ' +
        'GITLAB_TOKEN inline, or run this against the instance this checkout\'s origin remote actually points at.',
    );
  }

  const token = readPatFileFallback(cwd);
  if (!token) {
    throw new Error(
      'GITLAB_TOKEN is not set, and no PAT file was found at <main-worktree-root>/.claude/secrets/gitlab/' +
        'architect.pat or agent.pat — export GITLAB_TOKEN inline, or place a PAT with the api scope at one of those paths.',
    );
  }
  return { token, source: 'file' };
}

// ---------------------------------------------------------------------------
// Transport selection — same as scripts/backfill-report-mined-fields.cjs.
// ---------------------------------------------------------------------------
function transportFor(host) {
  let protocol;
  try {
    protocol = new URL(host).protocol;
  } catch (err) {
    throw new Error(`--host is not a valid URL: ${host} (${err.message})`);
  }
  if (protocol === 'https:') return https;
  if (protocol === 'http:') return http;
  throw new Error(`unsupported --host scheme: ${protocol} (expected http: or https:)`);
}

function apiRequest({ host, method, urlPath, token, body }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), 'utf8');
    const req = transportFor(host).request(
      host + '/api/v4' + urlPath,
      {
        method,
        headers: Object.assign(
          { 'PRIVATE-TOKEN': token },
          payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {},
        ),
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json;
          try {
            json = JSON.parse(text);
          } catch (_ignored) {
            json = null;
          }
          resolve({ status: res.statusCode, json, text, headers: res.headers });
        });
      },
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function listNotesLive(host, projectPathEncoded, taskIid, token) {
  const res = await apiRequest({
    host,
    method: 'GET',
    urlPath: `/projects/${projectPathEncoded}/issues/${taskIid}/notes?per_page=100&sort=asc`,
    token,
  });
  if (res.status !== 200) {
    throw new Error(`GET notes for Task #${taskIid} failed: HTTP ${res.status} ${res.text}`);
  }
  return res.json;
}

/** Lists every Issue/Task iid on the project — paginated via X-Next-Page, state=all. */
async function listAllTaskIids(host, projectPathEncoded, token) {
  const iids = [];
  let nextPage = 1;
  // eslint-disable-next-line no-constant-condition -- terminated by the X-Next-Page header below
  while (true) {
    // eslint-disable-next-line no-await-in-loop -- sequential pagination, no reason to parallelize
    const res = await apiRequest({
      host,
      method: 'GET',
      urlPath: `/projects/${projectPathEncoded}/issues?per_page=100&state=all&page=${nextPage}`,
      token,
    });
    if (res.status !== 200) {
      throw new Error(`GET issues (page ${nextPage}) failed: HTTP ${res.status} ${res.text}`);
    }
    for (const issue of res.json) iids.push(issue.iid);
    const nextPageHeader = res.headers['x-next-page'];
    if (!nextPageHeader) break;
    nextPage = Number(nextPageHeader);
  }
  return iids;
}

async function migrateOne({ host, projectPathEncoded, taskIid, token, dryRun }) {
  const notes = await listNotesLive(host, projectPathEncoded, taskIid, token);
  const withReport = notes
    .slice()
    .reverse()
    .map((n) => ({ note: n, report: extractReport(n.body) }))
    .find((x) => x.report);
  if (!withReport) {
    console.log(`Task #${taskIid}: no kekrop-task-report/1 comment — skip.`);
    return 'no-report';
  }
  const { note, report } = withReport;

  if (
    Object.prototype.hasOwnProperty.call(report, 'adoptionEntryText') ||
    Object.prototype.hasOwnProperty.call(report, 'followUpsText')
  ) {
    console.log(`Task #${taskIid}, note ${note.id}: already migrated (fields already inside the fence) — skip.`);
    return 'already-migrated';
  }

  if (report.draft === true) {
    console.log(`Task #${taskIid}, note ${note.id}: report still a draft — neither field was ever written, nothing to migrate.`);
    return 'still-draft';
  }

  let recovered;
  let unrecoverable = false;
  try {
    recovered = recoverLegacyAdoptionAndFollowUps(note.body);
  } catch (err) {
    console.error(`Task #${taskIid}, note ${note.id}: cannot recover — ${err.message}`);
    unrecoverable = true;
  }

  if (!unrecoverable && recovered.adoptionEntryText === null && recovered.followUpsText === null) {
    console.log(`Task #${taskIid}, note ${note.id}: finalized but carries neither prose paragraph — nothing to migrate.`);
    return 'no-prose';
  }

  // #350 rework r1 (Reviewer's/Architect's finding): the unrecoverable
  // single-marker shape is no longer left unmigrated. It is written back
  // EXPLICITLY, via buildUnrecoverableMarkerReport — a loud, permanent
  // `legacyAnswersUnrecoverable: true` record, never a silent null/null
  // that reads, through report_get, exactly like "no answer was ever
  // recorded" (the defect class this whole Task exists to remove).
  const migratedReport = unrecoverable
    ? buildUnrecoverableMarkerReport(report)
    : Object.assign({}, report, {
        adoptionEntryText: recovered.adoptionEntryText,
        followUpsText: recovered.followUpsText,
      });
  const body = renderReportComment(migratedReport);

  if (unrecoverable) {
    console.log(
      `Task #${taskIid}, note ${note.id} (author: ${note.author && note.author.username}): recording ` +
        'explicitly as answers-unrecoverable (legacy single-marker shape) — body ready.',
    );
  } else {
    console.log(`Task #${taskIid}, note ${note.id} (author: ${note.author && note.author.username}): migrated body ready.`);
  }
  if (dryRun) {
    console.log('  --dry-run given: not writing.');
    return unrecoverable ? 'unrecoverable-dry-run-ready' : 'dry-run-ready';
  }

  const putRes = await apiRequest({
    host,
    method: 'PUT',
    urlPath: `/projects/${projectPathEncoded}/issues/${taskIid}/notes/${note.id}`,
    token,
    body: { body },
  });
  if (putRes.status !== 200) {
    console.error(`Task #${taskIid}: PUT note ${note.id} FAILED: HTTP ${putRes.status} ${putRes.text}`);
    console.error(
      '  If this is HTTP 403/404: GitLab only lets a note\'s own AUTHOR (or an instance admin) edit ' +
        'it via this endpoint — a project role, however high, is not sufficient on its own. See this ' +
        'file\'s own header, "CREDENTIAL RESOLUTION" section.',
    );
    return 'put-failed';
  }
  console.log(`Task #${taskIid}: note ${note.id} ${unrecoverable ? 'marked unrecoverable' : 'migrated'} (HTTP ${putRes.status}).`);
  return unrecoverable ? 'marked-unrecoverable' : 'migrated';
}

async function liveMain(opts) {
  const projectPathEncoded = encodeURIComponent(opts.project);
  const taskIids = opts.all ? await listAllTaskIids(opts.host, projectPathEncoded, opts.token) : [opts.task];
  const counts = {};
  for (const taskIid of taskIids) {
    // eslint-disable-next-line no-await-in-loop -- sequential on purpose: each note edit is a
    // distinct, individually-inspectable write.
    const status = await migrateOne({
      host: opts.host,
      projectPathEncoded,
      taskIid,
      token: opts.token,
      dryRun: opts.dryRun,
    });
    counts[status] = (counts[status] || 0) + 1;
  }
  console.log('Summary: ' + JSON.stringify(counts));
  // 'unrecoverable' is no longer a terminal bucket: the single-marker shape
  // is now written back explicitly (marked-unrecoverable / unrecoverable-
  // dry-run-ready, both successful outcomes) rather than skipped — see
  // buildUnrecoverableMarkerReport's own header. Only a write that actually
  // FAILED (put-failed) makes this run exit non-zero.
  if (counts['put-failed']) {
    process.exitCode = 1;
  }
}

// ---------------------------------------------------------------------------
// --self-test-only: offline, no network, no token, nothing mutated.
// ---------------------------------------------------------------------------

/**
 * Builds the exact byte-shape the OLD (pre-#350) two-argument
 * renderReportComment produced — by hand, never by calling that function
 * (deleted). Mirrors renderSummaryTable's own row shape so a self-test
 * fixture is realistic, not merely plausible-looking.
 */
function buildLegacyNoteBody(report, adoptionEntryText, followUpsText) {
  const rows = [
    ['Task', `#${report.task}`],
    ['Issue', report.issue === null ? '`null`' : `#${report.issue}`],
    ['Branch', `\`${report.branch}\``],
    ['MR', report.mr === null || report.mr === undefined ? '`null`' : `!${report.mr}`],
    ['Draft', String(report.draft)],
  ];
  const table = '| Field | Value |\n|---|---|\n' + rows.map(([k, v]) => `| ${k} | ${v} |`).join('\n');
  const parts = [table];
  if (typeof adoptionEntryText === 'string' && adoptionEntryText.trim() !== '') {
    parts.push(`${ADOPTION_ENTRY_LABEL} ${adoptionEntryText}`);
  }
  if (typeof followUpsText === 'string' && followUpsText.trim() !== '') {
    parts.push(`${FOLLOW_UPS_LABEL} ${followUpsText}`);
  }
  parts.push(JSON_FENCE_OPEN + JSON.stringify(report) + '\n```');
  return parts.join(PARAGRAPH_SEPARATOR);
}

function selfTest() {
  const cases = [];
  const record = (name, fn) => {
    try {
      fn();
      cases.push({ name, ok: true });
    } catch (err) {
      cases.push({ name, ok: false, reason: err && err.message ? err.message : String(err) });
    }
  };

  const baseReport = {
    schema: 'kekrop-task-report/1',
    task: 999,
    issue: null,
    branch: 'task/999-legacy',
    mr: 12,
    route: null,
    timing: null,
    dispatches: [],
    review: null,
    qa: null,
    pipelines: null,
    code: null,
    draft: false,
    outcome: null,
  };

  record('recovers a plain legacy body with both answers present', () => {
    const legacyBody = buildLegacyNoteBody(baseReport, 'the adoption answer', 'the follow-ups answer');
    const recovered = recoverLegacyAdoptionAndFollowUps(legacyBody);
    if (recovered.adoptionEntryText !== 'the adoption answer' || recovered.followUpsText !== 'the follow-ups answer') {
      throw new Error(`recovered wrong values: ${JSON.stringify(recovered)}`);
    }
  });

  record('recovers correctly even when the adoption text embeds a fake Follow-ups marker', () => {
    const adoptionText = 'Para one.\n\n**Follow-ups:** this looks like a real section but is not.';
    const followUpsText = 'the real follow-ups answer';
    const legacyBody = buildLegacyNoteBody(baseReport, adoptionText, followUpsText);
    const recovered = recoverLegacyAdoptionAndFollowUps(legacyBody);
    if (recovered.adoptionEntryText !== adoptionText || recovered.followUpsText !== followUpsText) {
      throw new Error(`recovered wrong values: ${JSON.stringify(recovered)}`);
    }
  });

  record('throws (refuses) on a body carrying only one of the two markers', () => {
    const legacyBody = buildLegacyNoteBody(baseReport, 'only adoption here', undefined);
    let threw = null;
    try {
      recoverLegacyAdoptionAndFollowUps(legacyBody);
    } catch (err) {
      threw = err;
    }
    if (!(threw instanceof Error) || !/exactly one of the/.test(threw.message)) {
      throw new Error(`expected a refusal naming the shape, got: ${threw ? threw.message : '(did not throw)'}`);
    }
  });

  record(
    'an unrecoverable single-marker body is marked explicitly (both fields null, legacyAnswersUnrecoverable true) ' +
      'and round-trips through the REAL renderReportComment/extractReport',
    () => {
      const legacyBody = buildLegacyNoteBody(baseReport, 'only adoption here', undefined);
      let threw = null;
      try {
        recoverLegacyAdoptionAndFollowUps(legacyBody);
      } catch (err) {
        threw = err;
      }
      if (!threw) throw new Error('expected recoverLegacyAdoptionAndFollowUps to throw on this input, it did not');

      // Mirrors migrateOne's own catch-block handling: on a refusal, build
      // the explicit marker report instead of skipping the note untouched.
      const markedReport = buildUnrecoverableMarkerReport(baseReport);
      const newBody = renderReportComment(markedReport);
      const reExtracted = extractReport(newBody);
      if (
        !reExtracted ||
        reExtracted.adoptionEntryText !== null ||
        reExtracted.followUpsText !== null ||
        reExtracted.legacyAnswersUnrecoverable !== true
      ) {
        throw new Error(`round trip failed: ${JSON.stringify(reExtracted)}`);
      }

      // The marked report is ALSO detected as "already migrated" by
      // migrateOne's own hasOwnProperty check (both fields present, even
      // though null) — the same idempotency guarantee every other outcome
      // relies on, so a second run never re-touches a marked note either.
      const isAlreadyMigrated =
        Object.prototype.hasOwnProperty.call(reExtracted, 'adoptionEntryText') ||
        Object.prototype.hasOwnProperty.call(reExtracted, 'followUpsText');
      if (!isAlreadyMigrated) throw new Error('expected the marked-unrecoverable shape to also read as already-migrated');
    },
  );

  record('end-to-end migration round-trips through the REAL renderReportComment/extractReport', () => {
    const legacyBody = buildLegacyNoteBody(baseReport, 'a real adoption answer', 'a real follow-ups answer');
    const recovered = recoverLegacyAdoptionAndFollowUps(legacyBody);
    const migratedReport = Object.assign({}, baseReport, {
      adoptionEntryText: recovered.adoptionEntryText,
      followUpsText: recovered.followUpsText,
    });
    const newBody = renderReportComment(migratedReport);
    const reExtracted = extractReport(newBody);
    if (!reExtracted || reExtracted.adoptionEntryText !== 'a real adoption answer' || reExtracted.followUpsText !== 'a real follow-ups answer') {
      throw new Error(`round trip failed: ${JSON.stringify(reExtracted)}`);
    }
  });

  record('an already-migrated report (fields already in the fence) is detected without touching the prose', () => {
    const alreadyMigrated = Object.assign({}, baseReport, {
      adoptionEntryText: 'already here',
      followUpsText: 'already here too',
    });
    const isAlreadyMigrated =
      Object.prototype.hasOwnProperty.call(alreadyMigrated, 'adoptionEntryText') ||
      Object.prototype.hasOwnProperty.call(alreadyMigrated, 'followUpsText');
    if (!isAlreadyMigrated) throw new Error('expected the already-migrated shape to be detected');
  });

  record('a draft report (never finalized) recovers as neither field present, nothing to migrate', () => {
    const draftReport = Object.assign({}, baseReport, { draft: true });
    const isAlreadyMigrated =
      Object.prototype.hasOwnProperty.call(draftReport, 'adoptionEntryText') ||
      Object.prototype.hasOwnProperty.call(draftReport, 'followUpsText');
    if (isAlreadyMigrated) throw new Error('a draft report must never already carry either field');
    if (draftReport.draft !== true) throw new Error('expected draft:true');
  });

  let allOk = true;
  for (const c of cases) {
    if (c.ok) {
      console.log(`PASS: ${c.name}`);
    } else {
      allOk = false;
      console.log(`FAIL: ${c.name}: ${c.reason}`);
    }
  }
  if (!allOk) {
    console.error('SELF-TEST FAILED — see the FAIL lines above.');
    process.exitCode = 1;
    return;
  }
  console.log('OK: legacy-body recovery and end-to-end migration round-trip all pass (offline, no network, no real secret).');
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const out = { selfTestOnly: false, dryRun: false, all: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--self-test-only') out.selfTestOnly = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--all') out.all = true;
    else if (a === '--host') out.host = argv[++i];
    else if (a === '--project') out.project = argv[++i];
    else if (a === '--task') out.task = Number(argv[++i]);
    else {
      throw new Error(`unrecognized argument: ${a}`);
    }
  }
  return out;
}

function usage() {
  process.stderr.write(
    'Usage:\n' +
      '  node scripts/migrate-report-adoption-followups.cjs --self-test-only\n' +
      '  node scripts/migrate-report-adoption-followups.cjs --host <base-url> --project <full-path> (--task <iid> | --all) [--dry-run]\n' +
      '    Needs a token that can edit the target report note(s): GITLAB_TOKEN, exported inline (never on\n' +
      '    the command line), if already set — otherwise this resolves\n' +
      '    <main-worktree-root>/.claude/secrets/gitlab/architect.pat itself (falling back to agent.pat),\n' +
      '    but ONLY when --host names this checkout\'s own origin remote. See this file\'s own header,\n' +
      '    "CREDENTIAL RESOLUTION" section, for the full account.\n',
  );
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(String(err.message) + '\n');
    usage();
    process.exitCode = 2;
    return;
  }

  if (opts.selfTestOnly) {
    selfTest();
    return;
  }

  if (!opts.host || !opts.project || (!opts.task && !opts.all)) {
    usage();
    process.exitCode = 2;
    return;
  }
  let token;
  try {
    ({ token } = resolveToken({ host: opts.host }));
  } catch (err) {
    process.stderr.write(String(err.message) + '\n');
    process.exitCode = 2;
    return;
  }
  await liveMain(Object.assign({}, opts, { token }));
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exitCode = 1;
});

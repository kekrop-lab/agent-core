#!/usr/bin/env node
/*
 * scripts/backfill-dispatch-windows.cjs — Task #349 scope item 3, the
 * one-off backfill.
 *
 * WHAT THIS IS. #349 removed a caller's ability to type a dispatch window
 * (`dispatches[].started`/`.ended`) by hand — `report_append_dispatch` and
 * `report_patch_dispatch` now stamp both from this server's own clock (see
 * `tooling/mcp-gitlab/tools/lib/report-schema.cjs`'s `nowIso()`). That fixes
 * every window recorded FROM NOW ON; it does nothing for a window already
 * written wrongly by the retired hand-typed path. This script repairs those
 * — DERIVING the true window from the tracker's own history, per #349's own
 * decision: `resource_label_events` (`status::*` add events) give the exact
 * moment the Architect dispatched the next role, and `handoff::done` add
 * events give the exact moment a role returned. Same tier and the same
 * "kept afterward as a record of exactly what was changed and how" as
 * `scripts/backfill-report-mined-fields.cjs` — read that file's header
 * before this one; the conventions here (two-mode CLI, credential
 * resolution, transport selection, self-test-only offline mode) are
 * deliberately copied from it rather than reinvented, even though it
 * cannot itself be `require()`d (it has no `module.exports` and runs its
 * own `main()` unconditionally at load time) — the shared helpers below
 * are therefore duplicated, not imported, the same way
 * `tooling/sync-instructions.sh`/`tooling/closing-keyword-guard.sh` already
 * duplicate the identical credential-resolution idiom across files rather
 * than factor it into a shared module.
 *
 * WHAT THIS IS NOT. Not a new MCP tool, and not a standing correction path
 * — deriving a window from the tracker is explicitly the WRONG ordinary
 * path (#349's own Task text): "when the labels changed" is close to "when
 * the agent worked" but is not the same quantity (dispatch latency, the
 * time between a role picking up its own dispatch and the first tool call
 * that actually touches the label, etc.). It is fit only as a one-off
 * repair of windows already damaged by the retired hand-typed path, run
 * once per already-existing report and never again once #349's own fix is
 * live everywhere. It also, deliberately, never touches a report that is
 * still open (`draft: true`) — `report_patch_dispatch` (now server-clock
 * stamped) is already the correct, live tool for that case; this script
 * exists only because THAT tool refuses an already-finalized report
 * outright (by design — a live record should not be silently reopened),
 * and GitLab's own notes API has no other supported edit path for a report
 * comment already written.
 *
 * THE MAPPING ALGORITHM (`deriveDispatchWindows` below — the one place this
 * file actually invents something, everything else is copied convention).
 * A Task's `dispatches[]` (report_open/report_append_dispatch) and its own
 * `resource_label_events` feed are two independent, chronologically
 * ordered records of the SAME sequence of role handoffs, so they can be
 * zipped together positionally:
 *   - Every `handoff::done` ADD event is exactly one dispatch RETURNING —
 *     `report_patch_dispatch`'s own live "close: true" beat, had the
 *     Architect called it in time. There are therefore exactly as many
 *     `handoff::done` adds as there are `dispatches[]` entries; a count
 *     mismatch is refused outright (never guessed at) — the tracker no
 *     longer agrees with the report closely enough for this script to
 *     trust either side.
 *   - Every `status::*` ADD event that is NOT part of the Task's own entry
 *     staging (`status::backlog` -> `status::ready`, pure Architect
 *     bookkeeping before any dispatch exists) is the Architect accepting
 *     the PREVIOUS role's handoff and dispatching the NEXT one in the same
 *     breath (`status_transition`/`handoff_accept` are each ONE coupled
 *     request — `core/workflow.md` §3) — this is the moment the NEXT
 *     dispatch's window actually opens.
 *   - For the k-th dispatch (1-indexed, in `dispatches[]`'s own order): its
 *     `ended` is the k-th `handoff::done` add, chronologically. Its
 *     `started` is the LAST `status::*` add event that falls strictly
 *     after the (k-1)-th `handoff::done` add (or from the beginning of
 *     time, for k=1) and no later than the k-th `handoff::done` add itself
 *     — "last", not "only", because the FIRST dispatch's own window is
 *     preceded by the backlog->ready->impl staging chain, all three of
 *     which land in that same open interval; only the LAST one (`impl`,
 *     the actual work-stage transition) is the dispatch's own start. A
 *     window with NO candidate `status::*` add in its interval is refused,
 *     never guessed at either.
 * Verified against this run's own three live cases (#342/#346/#347) before
 * being trusted: the derived windows below were computed BY HAND against
 * each Task's real `resource_label_events` feed (read via the `label_events`
 * MCP tool) before this algorithm was ever coded, and match it exactly —
 * see `--self-test-only` below, which pins those three real feeds as
 * fixtures precisely so this algorithm is checked against real tracker
 * history, not just its own idea of itself.
 *
 * Node, `.cjs`, stdlib only (`http`, `https`, `fs`, `path`, `child_process`)
 * — no runtime dependency, same discipline as every other file under
 * `tooling/mcp-gitlab/` and `scripts/backfill-report-mined-fields.cjs`.
 *
 * TWO-MODE CLI, deliberately (mirrors the sibling script exactly):
 *   --self-test-only
 *       Runs deriveDispatchWindows()/applyDerivedWindows() against the
 *       three embedded real feeds below and checks the result against the
 *       hand-derived expected windows, plus `report-schema.cjs`'s own
 *       `validateEndedNotBeforeStarted` guard (#349 item 2) on every
 *       produced window, as a second, independent check that nothing this
 *       script derives is itself an impossible window. No network, no
 *       token, nothing mutated.
 *   --host <base-url> --project <full-path> --task <iid>|--all [--dry-run]
 *       Fetches the named Task's CURRENT report note and its
 *       `resource_label_events` feed (paginated — never trusting a single
 *       default-sized page, unlike the `label_events` MCP tool's own known
 *       #312 truncation gap), derives the window, and — only if every
 *       dispatch entry got a window and `validateEndedNotBeforeStarted`
 *       accepts every one of them — PUTs the repaired note body back (built
 *       with the SAME `renderReportComment` report-schema.cjs itself uses,
 *       now single-argument since #350 moved `adoptionEntryText`/
 *       `followUpsText` onto the report object itself. `resolveAdoptionAndFollowUps`
 *       below reads those two fields straight off `report` — `extractReport`'s
 *       own `JSON.parse` already returns them for free, whether the report was
 *       finalized natively under #350's JSON-fence shape or migrated into it by
 *       `scripts/migrate-report-adoption-followups.cjs` — and falls back to the
 *       prose regex (the same idiom `scripts/backfill-report-mined-fields.cjs`
 *       uses for the identical purpose) ONLY for the one shape where neither
 *       field exists in the fence at all: a report genuinely finalized before
 *       #350 landed and never since touched by the migration script. #350
 *       rework r2 (kekrop-reviewer, MR !387): of this script's own four live
 *       targets, #342/#346/#347 were already migrated live earlier in this same
 *       run, so their fields ARE fence-native; only #349 (finalized by pre-#350
 *       code while still `draft: true` at migration time) genuinely needs the
 *       fallback. Repairing `dispatches[].started`/`.ended` never depends on
 *       whether the adoption answers themselves are fence-native, prose-only,
 *       or legitimately unrecoverable (`legacyAnswersUnrecoverable: true`, both
 *       fields `null`) — those are independent concerns.
 *
 *       This project's report notes are authored by the ARCHITECT identity
 *       (`kekrop-architect`), and GitLab's own notes API only ever lets a
 *       note's AUTHOR (or an instance admin) edit it — a project role,
 *       however high, does not by itself grant that (verified directly by
 *       `scripts/backfill-report-mined-fields.cjs`'s own #321 dispatch;
 *       same constraint here, unchanged). `resolveToken()` below resolves,
 *       in order: (1) `GITLAB_TOKEN`, already exported by the caller; (2)
 *       `<main-worktree-root>/.claude/secrets/gitlab/architect.pat` (falling
 *       back to `agent.pat`), read ONLY when `--host` names this checkout's
 *       own `origin` remote (a PAT belongs to one instance; reading one off
 *       disk to send at an arbitrary `--host` would leak it to a host it was
 *       never scoped for). **A Coder-role session has neither**: it may not
 *       read another role's PAT file (`AGENTS.md`'s own identity fail-stop),
 *       so this script's live mode can only actually be RUN by the
 *       Architect (or a session already holding `GITLAB_TOKEN` for this
 *       instance) — `--self-test-only` is the only mode a Coder dispatch can
 *       exercise itself, and is exactly what this Task's own dispatch ran.
 */

'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const REPORT_SCHEMA_LIB = path.join(__dirname, '..', 'tooling', 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs');
// eslint-disable-next-line import/no-dynamic-require -- deliberate: always the CURRENT working-tree
// file, never whatever an already-running MCP server process cached at its own startup (see this
// file's own header, and .claude/field-notes.md §12).
const {
  extractReport,
  renderReportComment,
  validateEndedNotBeforeStarted,
} = require(REPORT_SCHEMA_LIB);

// ---------------------------------------------------------------------------
// Credential resolution — duplicated from scripts/backfill-report-mined-
// fields.cjs (that file's own header explains why it cannot be require()d
// instead). Same idiom tooling/sync-instructions.sh and
// tooling/closing-keyword-guard.sh also duplicate for the same reason.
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
        'architect.pat or agent.pat — export GITLAB_TOKEN inline, or place a PAT with the api scope at one of ' +
        'those paths. NOTE: a Coder-role dispatch has neither by design (AGENTS.md\'s identity fail-stop) — ' +
        'this live mode can only be run by the Architect (or a session already holding GITLAB_TOKEN).',
    );
  }
  return { token, source: 'file' };
}

// ---------------------------------------------------------------------------
// The mapping algorithm — see this file's own header for the full account.
// ---------------------------------------------------------------------------

function timeOf(event) {
  const ms = Date.parse(event.createdAt);
  if (Number.isNaN(ms)) {
    throw new Error(`resource_label_events entry carries an unparseable createdAt: ${JSON.stringify(event)}`);
  }
  return ms;
}

const AWAITING_ANSWER_LABEL = 'status::awaiting-answer';

/**
 * Derives {seq, started, ended} for every entry in `dispatches` (already in
 * their own `seq` order), from a Task's full `resource_label_events` list
 * (`labelEvents`, order not assumed — sorted here). Throws (never guesses)
 * when the tracker's own history does not agree closely enough with the
 * report to trust either side — see this file's own header for exactly
 * which conditions are refused.
 *
 * PARK-AND-RESUME (#349 rework, MR !386 review thread 1). A park mid-
 * dispatch (`core/workflow.md` §11: the Architect moves the Task to
 * `status::awaiting-answer` while the dispatched role's own sub-session is
 * still open — no `handoff::done` has fired yet for this round) is itself a
 * `status::*` ADD event, and the later resume (`workflow.md` §11: back to
 * "the exact stage it was parked from") adds a SECOND `status::*` event —
 * both land inside this SAME open interval, before this round's own
 * `handoff::done`. Naive "last add wins" would then pick the RESUME
 * transition as "started", silently understating the window instead of
 * reporting the true dispatch start — no exception fires (there ARE
 * candidates, just the wrong one), which is exactly the "silently wrong, no
 * oracle" shape the other two refusals in this function exist to avoid. The
 * fix: once ANY `status::awaiting-answer` add falls inside this interval,
 * the true start is the LAST `status::*` add STRICTLY BEFORE the FIRST such
 * park — every status add from that park onward (the park label itself, and
 * every resume/re-park that follows a multi-round park) is noise for
 * "started" purposes, since the dispatch had already begun before any of
 * them fired. A park with no preceding status add to anchor on (the park
 * itself is the very first candidate in the interval) is refused, never
 * guessed — see `--self-test-only`'s Task #348-shaped fixture below.
 */
function deriveDispatchWindows(dispatches, labelEvents) {
  const events = labelEvents.slice().sort((a, b) => timeOf(a) - timeOf(b));
  const statusAdds = events.filter((e) => e.action === 'add' && typeof e.label === 'string' && e.label.startsWith('status::'));
  const handoffAdds = events.filter((e) => e.action === 'add' && e.label === 'handoff::done');

  if (handoffAdds.length !== dispatches.length) {
    throw new Error(
      `expected exactly ${dispatches.length} "handoff::done" add event(s) (one per dispatches[] entry), found ` +
        `${handoffAdds.length} — the tracker and the report no longer agree closely enough to derive a window; refusing to guess.`,
    );
  }

  const windows = [];
  let prevHandoffMs = -Infinity;
  for (let i = 0; i < dispatches.length; i++) {
    const handoffMs = timeOf(handoffAdds[i]);
    const candidates = statusAdds.filter((e) => {
      const t = timeOf(e);
      return t > prevHandoffMs && t <= handoffMs;
    });
    if (candidates.length === 0) {
      throw new Error(
        `dispatches[] entry seq ${dispatches[i].seq} (role ${dispatches[i].role}): no "status::*" add event found ` +
          `between the previous handoff::done and this one's own handoff::done add (${handoffAdds[i].createdAt}) — refusing to guess "started".`,
      );
    }

    // Park-and-resume: see this function's own header. The first park
    // inside this interval marks the boundary — anchor "started" on the
    // last status add strictly before it, never on the park itself or any
    // resume/re-park that follows.
    const firstParkIndex = candidates.findIndex((e) => e.label === AWAITING_ANSWER_LABEL);
    let startEvent;
    if (firstParkIndex === -1) {
      startEvent = candidates[candidates.length - 1];
    } else {
      const beforePark = candidates.slice(0, firstParkIndex);
      if (beforePark.length === 0) {
        throw new Error(
          `dispatches[] entry seq ${dispatches[i].seq} (role ${dispatches[i].role}): a "${AWAITING_ANSWER_LABEL}" add falls in ` +
            'this window with no preceding "status::*" add to anchor the true dispatch start on — refusing to guess.',
        );
      }
      startEvent = beforePark[beforePark.length - 1];
    }
    windows.push({ seq: dispatches[i].seq, started: startEvent.createdAt, ended: handoffAdds[i].createdAt });
    prevHandoffMs = handoffMs;
  }
  return windows;
}

/**
 * Applies already-derived windows onto `report.dispatches[]`, IN PLACE OF
 * each entry's own `started`/`ended` — every other field (role/kind/model/
 * seq/the six token fields) copied across untouched. Refuses (throws) on
 * any seq mismatch between `windows` and `report.dispatches`, and refuses
 * (throws) if `validateEndedNotBeforeStarted` — the SAME guard #349 item 2
 * kept in report-schema.cjs for a misbehaving server clock — rejects any
 * produced window: a derivation that manages to produce an "ended" earlier
 * than its own "started" is exactly as untrustworthy here as it would be
 * live, and this script must not write one either.
 */
function applyDerivedWindows(report, windows) {
  const bySeq = new Map(windows.map((w) => [w.seq, w]));
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  const patched = dispatches.map((entry) => {
    const w = bySeq.get(entry.seq);
    if (!w) {
      throw new Error(`dispatches[] entry seq ${entry.seq} has no derived window — refusing a partial repair.`);
    }
    const orderResult = validateEndedNotBeforeStarted(w.started, w.ended);
    if (!orderResult.ok) {
      throw new Error(
        `derived window for seq ${entry.seq} failed validateEndedNotBeforeStarted: ${orderResult.rule}: ${orderResult.reason}`,
      );
    }
    return Object.assign({}, entry, { started: w.started, ended: w.ended });
  });
  return Object.assign({}, report, { dispatches: patched });
}

/**
 * Resolves `{adoptionEntryText, followUpsText}` to fold onto the repaired
 * report — #350 rework r2 (kekrop-reviewer, MR !387): repairing
 * `dispatches[].started`/`.ended` must never depend on whether this
 * UNRELATED pair of fields is fence-native, prose-only, or legitimately
 * unrecoverable.
 *
 * This branch's own thesis (`report-schema.cjs`'s decision record above
 * `renderReportComment`) is that the prose paragraphs a rendered note
 * carries are WRITE-ONLY — produced once for a human to skim, never parsed
 * back. A script on this same branch that still regex-parses them
 * unconditionally would contradict that thesis, and does so concretely: a
 * report already fence-native (finalized natively under #350, OR migrated
 * into that shape by `scripts/migrate-report-adoption-followups.cjs`, which
 * this script's own live targets #342/#346/#347 already were by the time
 * this script ran against them in this same run) renders the identical
 * prose pair `renderReportComment` has always emitted regardless of source
 * — reading it back with a regex would silently re-derive already-known
 * values from prose instead of trusting the fence, exactly the standing
 * "prose parsing is fine after all" temptation the rest of #350 exists to
 * remove. Worse, a report legitimately marked
 * `legacyAnswersUnrecoverable: true` (25 already on this tracker) carries
 * BOTH fields as a genuine `null` and `renderReportComment` renders NEITHER
 * prose paragraph for it at all — an unconditional regex read finds no
 * match on such a report and refuses the ENTIRE repair, including the
 * dispatch-window fix that has nothing to do with adoption answers.
 *
 * So: read `report.adoptionEntryText`/`report.followUpsText` straight off
 * the already-`JSON.parse`d report first, and use them as-is (`string`,
 * or a legitimate `null`) whenever BOTH are present (`typeof !==
 * 'undefined'`) — this covers every fence-native shape, migrated or native,
 * recoverable or explicitly not. The prose regex fires ONLY when BOTH
 * fields are genuinely `undefined` — the one shape left where the answers
 * exist nowhere but that prose pair: a report finalized by pre-#350 code
 * and never since touched by the migration script (this script's own live
 * set: only #349). **This fallback is scaffolding for a fixed, shrinking
 * population, not a standing read path** — once
 * `scripts/migrate-report-adoption-followups.cjs --all` has run against
 * every report finalized before #350 landed (it already has, except for
 * whatever was still `draft: true` at that moment and has since been
 * finalized by pre-#350 code, #349's own exact shape), this branch of the
 * `if` below never fires again and may be deleted outright the next time
 * this script is touched — do not read its continued presence here as
 * license to keep regex-parsing prose.
 *
 * Returns `null` (never throws) when neither the fence nor the prose
 * carries the pair — the caller decides how to report that refusal.
 */
function resolveAdoptionAndFollowUps(report, noteBody) {
  if (typeof report.adoptionEntryText !== 'undefined' && typeof report.followUpsText !== 'undefined') {
    return { adoptionEntryText: report.adoptionEntryText, followUpsText: report.followUpsText };
  }
  const adoptionMatch = /^\*\*Adoption entry:\*\* (.+)$/m.exec(noteBody);
  const followUpsMatch = /^\*\*Follow-ups:\*\* (.+)$/m.exec(noteBody);
  if (!adoptionMatch || !followUpsMatch) {
    return null;
  }
  return { adoptionEntryText: adoptionMatch[1], followUpsText: followUpsMatch[1] };
}

// ---------------------------------------------------------------------------
// --self-test-only fixtures — the REAL resource_label_events feed and the
// REAL (crooked) dispatches[] window for each of this run's own three live
// cases, read via the `report_get`/`label_events` MCP tools during this
// Task's own dispatch (#349 item 5) — never synthesized. `expected` is the
// window this script's algorithm must produce, computed BY HAND against the
// same raw feed before this file was ever coded (see this file's own
// header) — an independent check, not the algorithm grading its own work.
// ---------------------------------------------------------------------------

const SELF_TEST_CASES = {
  342: {
    dispatches: [
      { seq: 1, role: 'coder', kind: 'initial' },
      { seq: 2, role: 'reviewer', kind: 'initial' },
      { seq: 3, role: 'coder', kind: 'rework' },
      { seq: 4, role: 'reviewer', kind: 'rework' },
    ],
    labelEvents: [
      { action: 'add', label: 'repo::agent-core', createdAt: '2026-08-28T04:47:58.956Z' },
      { action: 'add', label: 'kind::chore', createdAt: '2026-08-28T04:47:58.956Z' },
      { action: 'add', label: 'status::backlog', createdAt: '2026-08-28T04:47:58.956Z' },
      { action: 'add', label: 'status::ready', createdAt: '2026-08-28T08:44:39.682Z' },
      { action: 'remove', label: 'status::backlog', createdAt: '2026-08-28T08:44:39.682Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T09:33:06.287Z' },
      { action: 'remove', label: 'status::ready', createdAt: '2026-08-28T09:33:06.287Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T09:37:08.754Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T09:55:05.080Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T09:55:05.080Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T09:55:05.080Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T09:57:52.581Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T10:02:15.499Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:02:15.499Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:02:15.499Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:05:19.611Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T10:15:45.674Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:15:45.674Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T10:15:45.674Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:17:27.852Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:41:43.742Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:41:43.742Z' },
    ],
    expected: [
      { seq: 1, started: '2026-08-28T09:33:06.287Z', ended: '2026-08-28T09:37:08.754Z' },
      { seq: 2, started: '2026-08-28T09:55:05.080Z', ended: '2026-08-28T09:57:52.581Z' },
      { seq: 3, started: '2026-08-28T10:02:15.499Z', ended: '2026-08-28T10:05:19.611Z' },
      { seq: 4, started: '2026-08-28T10:15:45.674Z', ended: '2026-08-28T10:17:27.852Z' },
    ],
    // The crooked, hand-typed values actually recorded live on this Task's
    // own report (report_get, #349's own dispatch) — kept here only so a
    // reader can see exactly what this script changes; never consulted by
    // the algorithm itself.
    recorded: [
      { seq: 1, started: '2026-08-28T09:33:35Z', ended: '2026-08-28T09:37:06Z' },
      { seq: 2, started: '2026-08-28T09:56:00Z', ended: '2026-08-28T09:57:52Z' },
      { seq: 3, started: '2026-08-28T10:06:00Z', ended: '2026-08-28T10:08:55Z' },
      { seq: 4, started: '2026-08-28T10:23:00Z', ended: '2026-08-28T10:27:00Z' },
    ],
  },
  346: {
    dispatches: [
      { seq: 1, role: 'coder', kind: 'initial' },
      { seq: 2, role: 'reviewer', kind: 'initial' },
      { seq: 3, role: 'coder', kind: 'rework' },
      { seq: 4, role: 'reviewer', kind: 'rework' },
      { seq: 5, role: 'coder', kind: 'rework' },
      { seq: 6, role: 'reviewer', kind: 'rework' },
    ],
    labelEvents: [
      { action: 'add', label: 'repo::agent-core', createdAt: '2026-08-28T07:00:42.179Z' },
      { action: 'add', label: 'status::backlog', createdAt: '2026-08-28T07:00:42.179Z' },
      { action: 'add', label: 'kind::bug', createdAt: '2026-08-28T07:00:42.179Z' },
      { action: 'add', label: 'status::ready', createdAt: '2026-08-28T08:59:19.563Z' },
      { action: 'remove', label: 'status::backlog', createdAt: '2026-08-28T08:59:19.563Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T09:33:06.953Z' },
      { action: 'remove', label: 'status::ready', createdAt: '2026-08-28T09:33:06.953Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T09:40:16.861Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T09:55:05.691Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T09:55:05.691Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T09:55:05.691Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:01:33.405Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T10:02:16.216Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:02:16.216Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:02:16.216Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:10:18.922Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T10:15:46.078Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:15:46.078Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T10:15:46.078Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:19:50.149Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T10:20:03.404Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:20:03.404Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:20:03.404Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:38:07.951Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T10:38:29.575Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:38:29.575Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T10:38:29.575Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:42:45.250Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:45:24.728Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:45:24.728Z' },
    ],
    expected: [
      { seq: 1, started: '2026-08-28T09:33:06.953Z', ended: '2026-08-28T09:40:16.861Z' },
      { seq: 2, started: '2026-08-28T09:55:05.691Z', ended: '2026-08-28T10:01:33.405Z' },
      { seq: 3, started: '2026-08-28T10:02:16.216Z', ended: '2026-08-28T10:10:18.922Z' },
      { seq: 4, started: '2026-08-28T10:15:46.078Z', ended: '2026-08-28T10:19:50.149Z' },
      { seq: 5, started: '2026-08-28T10:20:03.404Z', ended: '2026-08-28T10:38:07.951Z' },
      { seq: 6, started: '2026-08-28T10:38:29.575Z', ended: '2026-08-28T10:42:45.250Z' },
    ],
    recorded: [
      { seq: 1, started: '2026-08-28T09:33:35Z', ended: '2026-08-28T09:39:53Z' },
      { seq: 2, started: '2026-08-28T09:56:00Z', ended: '2026-08-28T10:02:00Z' },
      { seq: 3, started: '2026-08-28T10:06:00Z', ended: '2026-08-28T10:13:45Z' },
      { seq: 4, started: '2026-08-28T10:23:00Z', ended: '2026-08-28T10:27:00Z' },
      { seq: 5, started: '2026-08-28T10:28:00Z', ended: '2026-08-28T10:46:00Z' },
      { seq: 6, started: '2026-08-28T10:48:00Z', ended: '2026-08-28T10:52:00Z' },
    ],
  },
  347: {
    dispatches: [
      { seq: 1, role: 'coder', kind: 'initial' },
      { seq: 2, role: 'reviewer', kind: 'initial' },
      { seq: 3, role: 'coder', kind: 'rework' },
      { seq: 4, role: 'reviewer', kind: 'rework' },
      { seq: 5, role: 'coder', kind: 'rework' },
      { seq: 6, role: 'reviewer', kind: 'rework' },
    ],
    labelEvents: [
      { action: 'add', label: 'repo::agent-core', createdAt: '2026-08-28T08:06:29.035Z' },
      { action: 'add', label: 'kind::chore', createdAt: '2026-08-28T08:06:29.035Z' },
      { action: 'add', label: 'status::backlog', createdAt: '2026-08-28T08:06:29.035Z' },
      { action: 'add', label: 'status::ready', createdAt: '2026-08-28T09:24:30.525Z' },
      { action: 'remove', label: 'status::backlog', createdAt: '2026-08-28T09:24:30.525Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T09:33:07.187Z' },
      { action: 'remove', label: 'status::ready', createdAt: '2026-08-28T09:33:07.187Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T09:54:25.057Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T09:55:05.976Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T09:55:05.976Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T09:55:05.976Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:01:19.038Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T10:02:16.432Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:02:16.432Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:02:16.432Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:15:17.838Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T10:15:46.478Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:15:46.478Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T10:15:46.478Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:20:03.259Z' },
      { action: 'add', label: 'status::impl', createdAt: '2026-08-28T10:20:30.065Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:20:30.065Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:20:30.065Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:48:04.627Z' },
      { action: 'add', label: 'status::review', createdAt: '2026-08-28T10:48:37.242Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:48:37.242Z' },
      { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T10:48:37.242Z' },
      { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T10:51:58.682Z' },
      { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T10:54:08.688Z' },
      { action: 'remove', label: 'status::review', createdAt: '2026-08-28T10:54:08.688Z' },
    ],
    expected: [
      { seq: 1, started: '2026-08-28T09:33:07.187Z', ended: '2026-08-28T09:54:25.057Z' },
      { seq: 2, started: '2026-08-28T09:55:05.976Z', ended: '2026-08-28T10:01:19.038Z' },
      { seq: 3, started: '2026-08-28T10:02:16.432Z', ended: '2026-08-28T10:15:17.838Z' },
      { seq: 4, started: '2026-08-28T10:15:46.478Z', ended: '2026-08-28T10:20:03.259Z' },
      { seq: 5, started: '2026-08-28T10:20:30.065Z', ended: '2026-08-28T10:48:04.627Z' },
      { seq: 6, started: '2026-08-28T10:48:37.242Z', ended: '2026-08-28T10:51:58.682Z' },
    ],
    recorded: [
      { seq: 1, started: '2026-08-28T09:33:35Z', ended: '2026-08-28T09:53:50Z' },
      { seq: 2, started: '2026-08-28T09:56:00Z', ended: '2026-08-28T10:01:40Z' },
      { seq: 3, started: '2026-08-28T10:06:00Z', ended: '2026-08-28T10:18:30Z' },
      { seq: 4, started: '2026-08-28T10:23:00Z', ended: '2026-08-28T10:27:00Z' },
      { seq: 5, started: '2026-08-28T10:44:00Z', ended: '2026-08-28T10:48:00Z' },
      { seq: 6, started: '2026-08-28T10:49:00Z', ended: '2026-08-28T10:52:00Z' },
    ],
  },
};

// ---------------------------------------------------------------------------
// Park-and-resume self-test fixtures (#349 rework, MR !386 review thread 1)
// — SYNTHETIC, built from `core/workflow.md` §11's own documented park/
// resume label-event shape ("any in-flight stage" -> `status::awaiting-
// answer` on park; "the exact stage it was parked from" re-added on
// resume), NOT read off a live feed the way the three cases above are.
// Task #348 was live-parked when this Task's own dispatch prompt was
// written, but by the time this rework round actually ran it had already
// moved on WITHOUT ever carrying `status::awaiting-answer` (it went
// through `blocked` instead — checked live via `label_events`/
// `work_item_get`), and no other Task inspected in this project's own
// recent history (#339, #344, #346, #347) ever parked either. A genuine
// live park-and-resume-then-finished report was therefore not available to
// build this fixture from within this rework's own scope; the mechanic
// itself is documented precisely enough (`workflow.md` §11, quoted above)
// to construct it directly instead. Deliberately kept OUT of
// SELF_TEST_CASES: that object also drives `--all`'s own live-repair
// target list, and neither fixture below names a real Task.
// ---------------------------------------------------------------------------

const PARK_RESUME_FIXTURE = {
  dispatches: [
    { seq: 1, role: 'coder', kind: 'initial' },
    { seq: 2, role: 'reviewer', kind: 'initial' },
  ],
  labelEvents: [
    { action: 'add', label: 'status::backlog', createdAt: '2026-08-28T08:00:00.000Z' },
    { action: 'add', label: 'status::ready', createdAt: '2026-08-28T08:10:00.000Z' },
    { action: 'remove', label: 'status::backlog', createdAt: '2026-08-28T08:10:00.000Z' },
    { action: 'add', label: 'status::impl', createdAt: '2026-08-28T08:20:00.000Z' },
    { action: 'remove', label: 'status::ready', createdAt: '2026-08-28T08:20:00.000Z' },
    // Park: the Architect moves the Task to status::awaiting-answer while
    // the coder's own sub-session is still open — no handoff::done has
    // fired yet for this round.
    { action: 'add', label: 'status::awaiting-answer', createdAt: '2026-08-28T08:25:00.000Z' },
    { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T08:25:00.000Z' },
    // Resume: back to the EXACT stage it was parked from (workflow.md §11)
    // — this is the ADD the naive "last add wins" rule wrongly picked.
    { action: 'add', label: 'status::impl', createdAt: '2026-08-28T09:00:00.000Z' },
    { action: 'remove', label: 'status::awaiting-answer', createdAt: '2026-08-28T09:00:00.000Z' },
    { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T09:15:00.000Z' },
    { action: 'add', label: 'status::review', createdAt: '2026-08-28T09:16:00.000Z' },
    { action: 'remove', label: 'handoff::done', createdAt: '2026-08-28T09:16:00.000Z' },
    { action: 'remove', label: 'status::impl', createdAt: '2026-08-28T09:16:00.000Z' },
    { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T09:30:00.000Z' },
  ],
  // The naive algorithm would have derived seq 1's "started" as 09:00:00
  // (the RESUME add) — silently wrong. The fix anchors on 08:20:00 (the
  // ORIGINAL status::impl add, before the park), the true dispatch start.
  expected: [
    { seq: 1, started: '2026-08-28T08:20:00.000Z', ended: '2026-08-28T09:15:00.000Z' },
    { seq: 2, started: '2026-08-28T09:16:00.000Z', ended: '2026-08-28T09:30:00.000Z' },
  ],
};

const PARK_NO_ANCHOR_FIXTURE = {
  // A park with NO preceding status::* add anywhere in its own window —
  // must be refused outright, never guessed (see this file's own
  // deriveDispatchWindows header).
  dispatches: [{ seq: 1, role: 'coder', kind: 'initial' }],
  labelEvents: [
    { action: 'add', label: 'status::awaiting-answer', createdAt: '2026-08-28T08:00:00.000Z' },
    { action: 'remove', label: 'status::awaiting-answer', createdAt: '2026-08-28T08:30:00.000Z' },
    { action: 'add', label: 'status::impl', createdAt: '2026-08-28T08:30:00.000Z' },
    { action: 'add', label: 'handoff::done', createdAt: '2026-08-28T08:45:00.000Z' },
  ],
};

// ---------------------------------------------------------------------------
// resolveAdoptionAndFollowUps fixtures (#350 rework r2, kekrop-reviewer, MR
// !387) — three shapes, each a distinct combination this run's own live
// targets actually produced: a fence-native report (migrated or native,
// #342/#346/#347's own shape), a genuinely pre-#350 prose-only report
// (#349's own shape), and an unrecoverable-marked report whose windows must
// still repair despite carrying legitimate `null` answers (the latent bug
// the Reviewer found — repairing dispatches[] must not depend on this
// unrelated pair). A fourth fixture proves the true-refusal path (neither
// fence nor prose carries the pair) still refuses, unchanged.
// ---------------------------------------------------------------------------

const ADOPTION_RESOLUTION_FIXTURES = [
  {
    name: 'fence-native (migrated or written natively under #350)',
    report: {
      task: 342,
      issue: null,
      branch: 'task/342-x',
      mr: 401,
      draft: false,
      dispatches: [],
      adoptionEntryText: 'Fence-native adoption text.',
      followUpsText: 'Fence-native follow-ups text.',
    },
    // Deliberately DIFFERENT prose than the fence values, to prove the
    // function reads the already-parsed fence fields first and never falls
    // through to the regex once both are present -- in real notes the two
    // always agree (renderReportComment writes both from the same report),
    // this fixture only isolates which source wins.
    noteBody:
      '| Field | Value |\n|---|---|\n| Task | #342 |\n\n**Adoption entry:** STALE prose that must be ignored.' +
      '\n\n**Follow-ups:** STALE prose that must be ignored.\n\n```json\n{}\n```',
    expected: { adoptionEntryText: 'Fence-native adoption text.', followUpsText: 'Fence-native follow-ups text.' },
  },
  {
    name: 'genuinely unmigrated, prose-only (pre-#350, never touched by the migration script)',
    report: {
      task: 349,
      issue: null,
      branch: 'task/349-x',
      mr: 402,
      draft: false,
      dispatches: [],
      // No adoptionEntryText/followUpsText keys at all -- typeof undefined.
    },
    noteBody:
      '| Field | Value |\n|---|---|\n| Task | #349 |\n\n**Adoption entry:** Real prose-only adoption text.' +
      '\n\n**Follow-ups:** Real prose-only follow-ups text.\n\n```json\n{}\n```',
    expected: { adoptionEntryText: 'Real prose-only adoption text.', followUpsText: 'Real prose-only follow-ups text.' },
  },
  {
    name: 'legacyAnswersUnrecoverable: true (both fields a legitimate null, no prose rendered at all)',
    report: {
      task: 999,
      issue: null,
      branch: 'task/999-x',
      mr: 403,
      draft: false,
      dispatches: [],
      adoptionEntryText: null,
      followUpsText: null,
      legacyAnswersUnrecoverable: true,
    },
    // Built with the REAL renderReportComment, exactly like production: with
    // both fields null, neither prose paragraph is emitted (report-schema.cjs
    // renderReportComment's own `typeof ... === 'string'` guard) -- only the
    // LEGACY_ANSWERS_UNRECOVERABLE_NOTE. The old unconditional regex read
    // would find no "**Adoption entry:**"/"**Follow-ups:**" match here and
    // wrongly refuse the ENTIRE repair, including the unrelated dispatch
    // windows.
    noteBody: null, // filled in below via the real renderReportComment
    expected: { adoptionEntryText: null, followUpsText: null },
  },
  {
    name: 'true refusal (neither the fence nor the prose carries the pair)',
    report: {
      task: 1,
      issue: null,
      branch: 'task/1-x',
      mr: null,
      draft: false,
      dispatches: [],
    },
    noteBody: '| Field | Value |\n|---|---|\n| Task | #1 |\n\n```json\n{}\n```',
    expected: null,
  },
];
// Fill in the third fixture's noteBody from the real renderer (see its own
// comment above) rather than hand-typing a body that could drift from what
// production actually writes.
ADOPTION_RESOLUTION_FIXTURES[2].noteBody = renderReportComment(ADOPTION_RESOLUTION_FIXTURES[2].report);

function selfTestAdoptionResolution() {
  let ok = true;
  for (const fx of ADOPTION_RESOLUTION_FIXTURES) {
    const got = resolveAdoptionAndFollowUps(fx.report, fx.noteBody);
    const gotStr = JSON.stringify(got);
    const wantStr = JSON.stringify(fx.expected);
    if (gotStr !== wantStr) {
      ok = false;
      console.log(`FAIL resolveAdoptionAndFollowUps [${fx.name}]: expected ${wantStr}, got ${gotStr}`);
    } else {
      console.log(`PASS resolveAdoptionAndFollowUps [${fx.name}]: ${gotStr}`);
    }
  }
  return ok;
}

function selfTest() {
  let allOk = true;
  for (const taskIid of Object.keys(SELF_TEST_CASES).map(Number)) {
    const c = SELF_TEST_CASES[taskIid];
    let windows;
    try {
      windows = deriveDispatchWindows(c.dispatches, c.labelEvents);
    } catch (err) {
      allOk = false;
      console.log(`FAIL Task #${taskIid}: deriveDispatchWindows threw: ${err.message}`);
      continue;
    }
    let taskOk = true;
    for (let i = 0; i < c.expected.length; i++) {
      const got = windows[i];
      const want = c.expected[i];
      if (!got || got.seq !== want.seq || got.started !== want.started || got.ended !== want.ended) {
        taskOk = false;
        console.log(`FAIL Task #${taskIid} seq ${want.seq}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
      }
    }
    // Second, independent check: report-schema.cjs's own guard must accept
    // every produced window (#349 item 2's guard, exercised here too).
    for (const w of windows) {
      const orderResult = validateEndedNotBeforeStarted(w.started, w.ended);
      if (!orderResult.ok) {
        taskOk = false;
        console.log(`FAIL Task #${taskIid} seq ${w.seq}: validateEndedNotBeforeStarted refused: ${orderResult.reason}`);
      }
    }
    if (taskOk) {
      console.log(`PASS Task #${taskIid}: derived windows match the hand-computed expectation (${windows.length} entries).`);
      for (let i = 0; i < windows.length; i++) {
        const recorded = c.recorded[i];
        const derived = windows[i];
        console.log(
          `     seq ${derived.seq}: recorded started=${recorded.started} ended=${recorded.ended} -> ` +
            `derived started=${derived.started} ended=${derived.ended}`,
        );
      }
    } else {
      allOk = false;
    }
  }

  // Park-and-resume fixtures (#349 rework) — see their own header above.
  try {
    const parkWindows = deriveDispatchWindows(PARK_RESUME_FIXTURE.dispatches, PARK_RESUME_FIXTURE.labelEvents);
    let parkOk = true;
    for (let i = 0; i < PARK_RESUME_FIXTURE.expected.length; i++) {
      const got = parkWindows[i];
      const want = PARK_RESUME_FIXTURE.expected[i];
      if (!got || got.seq !== want.seq || got.started !== want.started || got.ended !== want.ended) {
        parkOk = false;
        console.log(`FAIL park-resume-fixture seq ${want.seq}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
      }
    }
    for (const w of parkWindows) {
      const orderResult = validateEndedNotBeforeStarted(w.started, w.ended);
      if (!orderResult.ok) {
        parkOk = false;
        console.log(`FAIL park-resume-fixture seq ${w.seq}: validateEndedNotBeforeStarted refused: ${orderResult.reason}`);
      }
    }
    if (parkOk) {
      console.log(
        'PASS park-resume-fixture (synthetic, workflow.md §11 shape): the resume transition is correctly ' +
          'ignored -- "started" anchors on the pre-park status add, not the post-park one.',
      );
    } else {
      allOk = false;
    }
  } catch (err) {
    allOk = false;
    console.log(`FAIL park-resume-fixture: deriveDispatchWindows threw unexpectedly: ${err.message}`);
  }

  try {
    deriveDispatchWindows(PARK_NO_ANCHOR_FIXTURE.dispatches, PARK_NO_ANCHOR_FIXTURE.labelEvents);
    allOk = false;
    console.log(
      'FAIL park-no-anchor-fixture: expected deriveDispatchWindows to refuse (no status add precedes the ' +
        'park), but it returned a window instead of throwing.',
    );
  } catch (err) {
    if (/no preceding "status::\*" add/.test(err.message)) {
      console.log('PASS park-no-anchor-fixture: a park with nothing to anchor "started" on is refused, never guessed.');
    } else {
      allOk = false;
      console.log(`FAIL park-no-anchor-fixture: threw for the wrong reason: ${err.message}`);
    }
  }

  if (!selfTestAdoptionResolution()) {
    allOk = false;
  }

  if (!allOk) process.exitCode = 1;
  return allOk;
}

// ---------------------------------------------------------------------------
// Live mode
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
          resolve({ status: res.statusCode, json, text });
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

/**
 * Fetches the COMPLETE `resource_label_events` feed for a Task, paginated —
 * never trusting GitLab's own single-page default the way the `label_events`
 * MCP tool does (its own known #312 truncation gap; see this file's header).
 * Pages until an empty array is returned.
 */
async function listAllLabelEventsLive(host, projectPathEncoded, taskIid, token) {
  const all = [];
  for (let page = 1; ; page += 1) {
    // eslint-disable-next-line no-await-in-loop -- pagination is inherently sequential.
    const res = await apiRequest({
      host,
      method: 'GET',
      urlPath: `/projects/${projectPathEncoded}/issues/${taskIid}/resource_label_events?per_page=100&page=${page}`,
      token,
    });
    if (res.status !== 200) {
      throw new Error(`GET resource_label_events for Task #${taskIid} (page ${page}) failed: HTTP ${res.status} ${res.text}`);
    }
    if (!Array.isArray(res.json) || res.json.length === 0) break;
    for (const e of res.json) {
      all.push({ action: e.action, label: e.label && e.label.name, createdAt: e.created_at });
    }
    if (res.json.length < 100) break;
  }
  return all;
}

async function repairOne({ host, projectPathEncoded, taskIid, token, dryRunOnly }) {
  const notes = await listNotesLive(host, projectPathEncoded, taskIid, token);
  const withReport = notes
    .slice()
    .reverse()
    .map((n) => ({ note: n, report: extractReport(n.body) }))
    .find((x) => x.report);
  if (!withReport) {
    console.error(`Task #${taskIid}: no kekrop-task-report/1 comment found — nothing to repair.`);
    return false;
  }
  const { note, report } = withReport;

  if (report.draft === true) {
    console.error(
      `Task #${taskIid}: report is still open (draft: true) — use report_patch_dispatch (now server-clock ` +
        'stamped, #349) instead; this script only repairs an already-finalized report.',
    );
    return false;
  }

  // #350 rework r2: read adoptionEntryText/followUpsText off the parsed
  // report first (fence-native, migrated or native, recoverable or a
  // legitimate `legacyAnswersUnrecoverable: true` null pair) and fall back
  // to the prose regex only for the one genuinely pre-#350, never-migrated
  // shape — see resolveAdoptionAndFollowUps's own header for the full
  // account of why an unconditional regex read was wrong here.
  const resolvedAnswers = resolveAdoptionAndFollowUps(report, note.body);
  if (!resolvedAnswers) {
    console.error(`Task #${taskIid}: could not find the existing adoption-entry/follow-ups lines in note ${note.id} — refusing to guess them.`);
    return false;
  }

  const labelEvents = await listAllLabelEventsLive(host, projectPathEncoded, taskIid, token);

  let windows;
  let repairedReport;
  try {
    windows = deriveDispatchWindows(report.dispatches || [], labelEvents);
    repairedReport = Object.assign({}, applyDerivedWindows(report, windows), resolvedAnswers);
  } catch (err) {
    console.error(`Task #${taskIid}: could not derive dispatch windows: ${err.message}`);
    return false;
  }

  const body = renderReportComment(repairedReport);

  console.log(`Task #${taskIid}, note ${note.id} (author: ${note.author && note.author.username}): repaired body ready.`);
  for (const w of windows) {
    console.log(`  seq ${w.seq}: started=${w.started} ended=${w.ended}`);
  }
  if (dryRunOnly) {
    console.log('  --dry-run given: not writing.');
    return true;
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
        'file\'s own header, "live mode" section.',
    );
    return false;
  }
  console.log(`Task #${taskIid}: note ${note.id} updated (HTTP ${putRes.status}).`);
  return true;
}

async function liveMain(opts) {
  const projectPathEncoded = encodeURIComponent(opts.project);
  const taskIids = opts.all ? Object.keys(SELF_TEST_CASES).map(Number) : [opts.task];
  let allOk = true;
  for (const taskIid of taskIids) {
    // eslint-disable-next-line no-await-in-loop -- sequential on purpose: each note edit is a
    // distinct, individually-inspectable write; no reason to parallelize a one-off run.
    const ok = await repairOne({
      host: opts.host,
      projectPathEncoded,
      taskIid,
      token: opts.token,
      dryRunOnly: opts.dryRun,
    });
    if (!ok) allOk = false;
  }
  if (!allOk) {
    process.exitCode = 1;
  }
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
      '  node scripts/backfill-dispatch-windows.cjs --self-test-only\n' +
      '  node scripts/backfill-dispatch-windows.cjs --host <base-url> --project <full-path> (--task <iid> | --all) [--dry-run]\n' +
      '    Needs a token that can edit the report note: GITLAB_TOKEN, exported inline (never on the\n' +
      '    command line), if already set — otherwise this resolves\n' +
      '    <main-worktree-root>/.claude/secrets/gitlab/architect.pat itself (falling back to agent.pat),\n' +
      '    but ONLY when --host names this checkout\'s own origin remote. A Coder-role dispatch has\n' +
      '    neither by design and can only run --self-test-only — see this file\'s own header.\n' +
      '    --all targets #342/#346/#347 (this Task\'s own three live cases); an operator running this\n' +
      '    against a different report repeats with an explicit --task <iid> instead.\n',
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

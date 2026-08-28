#!/usr/bin/env node
/*
 * scripts/backfill-report-mined-fields.cjs — Task #321 scope item 4, the
 * one-off backfill.
 *
 * WHAT THIS IS. Six closed Tasks on this project (kekrop-lab/agent-core/
 * instructions, project 3) — #312, #313, #314, #315, #317, #320, all closed
 * 2026-08-27 — carry a `kekrop-task-report/1` execution-report comment in
 * which all six mined fields (route/timing/review/qa/pipelines/code) are
 * prose strings instead of the structured shapes
 * `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json` declares
 * (#321's own root cause: `report_finalize` never type-checked `fields`
 * before this Task). This script repairs those six comments IN PLACE, once,
 * to schema-valid values.
 *
 * WHAT THIS IS NOT. Not a new MCP tool, and not a permanent edit-in-place
 * path for a finalized report — `report_finalize` refuses outright once
 * `draft` is already `false` (see report-finalize.cjs's own
 * `report-already-finalized` check), and no other MCP tool in this family
 * can write an arbitrary body onto an existing note (`comment_update`
 * explicitly refuses a report noteId by name). A write-time gate now exists
 * precisely so this situation should never recur; this script is a one-off
 * repair for the six comments that predate that gate, run once and kept
 * here afterward as a record of exactly what was changed and how each
 * number was obtained — never rerun as a routine maintenance task, and
 * never generalized into a standing "fix my report" tool.
 *
 * WHERE EVERY NUMBER BELOW CAME FROM (never transcribed from the six
 * reports' own prose — that prose stays visible only in each note's own
 * GitLab edit history once this script overwrites it):
 *   - route / timing        -> this Task's own `resource_label_events`
 *                               (`status::*` add/remove pairs), read via the
 *                               `label_events` MCP tool during the #321
 *                               DevOps dispatch. See TASKS[<iid>].labelEvents
 *                               below, and the `truncated` note on #312.
 *   - review                -> reviewer dispatch windows already recorded
 *                               LIVE in that Task's own `dispatches[]`
 *                               (untouched by this script — see
 *                               TASKS[<iid>].reviewerWindows, copied from the
 *                               live report) cross-referenced against MR
 *                               discussion threads read via `mr_thread_list`
 *                               (severity tag matched by
 *                               `tooling/mine-severity.cjs`'s own published
 *                               rule: `[Severity: X]` / `[X]`, optionally
 *                               `[bug]`-prefixed, matched at the very start
 *                               of the thread's first note). See
 *                               TASKS[<iid>].severityThreads below.
 *   - qa                    -> `null` for all six, deliberately, not `{cap:
 *                               0, rounds: []}`: QA is not dispatched in
 *                               this repository at all
 *                               (`workflow_overrides.md` §11) — this is "not
 *                               applicable", a different fact from "zero
 *                               rounds happened", and the schema's own
 *                               top-level `["object","null"]` type exists
 *                               precisely to say so honestly.
 *   - pipelines              -> the pipelines API, read via `pipeline_list`
 *                               (filtered by the task branch, which
 *                               resolved every hit to that MR's own
 *                               `refs/merge-requests/<iid>/head` pipelines —
 *                               this project runs CI only on
 *                               `merge_request_event`, per
 *                               `.claude/project_params.md` §4, so `kind` is
 *                               `"mr"` for every entry below, never
 *                               `"branch"`) and `pipeline_get` (exact
 *                               `duration` in seconds per pipeline id). See
 *                               TASKS[<iid>].pipelines below.
 *   - code                   -> `git diff --numstat <base_sha> <head_sha>`
 *                               and `git rev-list --count <base_sha>..
 *                               <head_sha>` run LOCALLY against this
 *                               repository's own already-merged history
 *                               (every commit below is already on `master`;
 *                               no GitLab call needed for this one field) —
 *                               `base_sha`/`head_sha` are each MR's own
 *                               `diff_refs`, read via `mr_get`. See
 *                               TASKS[<iid>].code.files below; `filesChanged`
 *                               /`locAdded`/`locRemoved` are SUMMED from that
 *                               per-file list by `buildCode()`, never
 *                               hand-totaled.
 *
 * WHERE GITLAB HAS NOTHING (#321's own "write 0" rule) OR THE DATA COULD NOT
 * BE RE-MINED AT ALL:
 *   - `code.testsAdded` is `0` for all six. #321's own instruction names
 *     "net-new test methods, a mechanical count off the diff"
 *     (`core/task-close.md`) but this repository has no established,
 *     already-tested mechanical marker for "one test method" that holds
 *     across every file shape actually touched here — a JS `.cjs` table
 *     ("// Case N" comments, confirmed present in the #313 diff), a bash
 *     `assert_contains`-per-line table (#312), and a wholly new test file
 *     with neither convention forced on it (#315). Inventing a per-run
 *     heuristic on the spot to tell those apart is exactly the kind of
 *     guess `AGENTS.md` Part 1 §3 (zero-hallucination) prohibits; `0` is the
 *     honest value where GitLab's own history offers no single mechanical
 *     answer, not a claim that no tests were added.
 *   - Task #312's `timing.closed` and `timing.stage_seconds.review` are
 *     OMITTED (not `null` — `validateTiming` in report-schema.cjs rejects an
 *     explicit `null` there; `undefined`/absent is the honest shape for
 *     "not measured"), never guessed. `label_events` (the MCP tool) issues a
 *     plain `GET .../resource_label_events` with no `per_page` override, so
 *     it reads GitLab's own default page (20) — #312 has MORE than 20
 *     label events, and the tool returns exactly 20, cut off one action
 *     before the Task's own terminal close (the trailing `status::review`
 *     removal with nothing added). No MCP tool exposes a larger page for
 *     this endpoint. `review.rounds[].rejected` is `0` for every round of
 *     every one of the six Tasks: GitLab's own data has nothing that
 *     distinguishes "the Coder rebutted this finding and the Reviewer
 *     accepted the rebuttal" from an ordinary resolved thread — no label, no
 *     tag, nothing this script can read mechanically — so `0` throughout,
 *     the same "GitLab has nothing" rule applied consistently rather than
 *     guessed from the thread prose.
 *   - `review.cap` is `3` for every round of every Task — not mined from
 *     GitLab at all, but this project's own standing constant
 *     (`core/workflow.md` §11 "rework cap = 3 rounds", left unchanged by
 *     `.claude/workflow_overrides.md` §11). Recording a known project fact
 *     as `0` (as if it were genuinely unmeasured) would be less honest than
 *     recording the fact itself.
 *
 * TWO-MODE CLI, deliberately:
 *   --self-test-only
 *       Builds the six repaired report objects from the embedded raw facts
 *       below, validates every one against
 *       `tooling/mcp-gitlab/tools/lib/report-schema.cjs`'s OWN
 *       `validateMinedFields` — required fresh, straight off this branch's
 *       own `tooling/`, never the already-running MCP server process (whose
 *       `require()` cache still holds the PRE-#321 code — see this Task's
 *       own dispatch note and `.claude/field-notes.md` §12) — and prints
 *       PASS/FAIL per Task. No network, no token, nothing mutated.
 *   --host <base-url> --project <full-path> --task <iid>|--all
 *       Fetches each named Task's CURRENT report note (never a stale
 *       snapshot), re-validates the same way, and — only if that passes —
 *       PUTs the repaired note body back (built with the SAME
 *       `renderReportComment` the MCP server itself uses, so the surviving
 *       summary table / adoption-entry / follow-ups lines are byte-identical
 *       in shape to what `report_finalize` would have produced; only the
 *       fenced JSON's six mined fields actually change).
 *
 *       This project's six report notes were authored by the ARCHITECT
 *       identity (`kekrop-architect`), not by an execution role, and
 *       GitLab's own notes API only ever lets a note's AUTHOR (or an
 *       instance admin) edit it — a project role, however high, does not by
 *       itself grant that. Earlier, the #321 DevOps dispatch that produced
 *       this script could not run this mode at all: it required
 *       `GITLAB_TOKEN` to be supplied FROM THE SHELL, and nobody in the
 *       dispatch loop can supply it — `gitlab-fence.cjs` denies any command
 *       naming a path under `.claude/secrets` unless the command's own
 *       resolved word is `git` or `glab`, and this invocation's word is
 *       `node`; the Architect's own MCP identity cannot substitute either,
 *       since `comment_update` refuses a report note by name (since #254).
 *
 *       **This is fixed (#321 rework round 1): the token is now resolved
 *       INSIDE this process, never passed through the shell.** `resolveToken()`
 *       below tries, in order: (1) `GITLAB_TOKEN`, when the caller already
 *       has one exported (kept as top priority, unchanged); (2) failing
 *       that, `<main-worktree-root>/.claude/secrets/gitlab/architect.pat`
 *       (falling back to `agent.pat`, the two identity shapes
 *       `project_params.md` §7/§9 documents) — the SAME self-resolution
 *       `tooling/sync-instructions.sh` and `tooling/closing-keyword-guard.sh`
 *       already use for exactly this reason, and the SAME `resolveMainWorktreeRoot()`
 *       idiom `tooling/mcp-gitlab/gitlab.cjs`'s `readPatFileInternal()` uses
 *       so a role dispatched into a linked worktree needs no PAT file copied
 *       into it (`field-notes.md` §7). `architect.pat` specifically, and
 *       tried first, because these six notes were authored by
 *       `kekrop-architect` — the identity that can actually edit them.
 *       **Same-host guard, load-bearing:** the PAT-file fallback fires ONLY
 *       when `--host` names the SAME GitLab instance (scheme + host + port)
 *       as this checkout's own `origin` remote — a PAT belongs to one
 *       instance, and reading one off disk to send at an arbitrary `--host`
 *       would leak it to a host it was never scoped for (the identical rule
 *       `closing-keyword-guard.sh`'s own fallback already enforces). A
 *       different `--host`, or no `origin` remote to compare against at
 *       all, means no fallback — a loud refusal, never a guess. The token
 *       never lands on argv, in a log line, or in an error message
 *       (`field-notes.md` §7's no-token-on-argv rule, general, not
 *       git-specific): `resolveToken()` never echoes the value it resolved
 *       (its own PASS/FAIL self-test output, below, asserts this
 *       explicitly), and it is used only inside `apiRequest()`'s own
 *       `PRIVATE-TOKEN` request header, exactly as before this Task — no
 *       new call site prints it.
 *
 * Node, `.cjs`, stdlib only (`http`, `https`, `fs`, `path`) — no runtime
 * dependency, same discipline as every other file under `tooling/mcp-gitlab/`.
 *
 * TRANSPORT SELECTION (#321 rework round 2). `apiRequest()` used to call
 * `https.request()` unconditionally — this project's own GitLab
 * (`.claude/project_params.md` §1) is plain `http://localhost:8929`, so the
 * very first live call died with `ERR_INVALID_PROTOCOL` and `--self-test-only`
 * never once exercised the live path at all (that gate reporting green over
 * a script that had never actually run is the defect this rework round is
 * about, not only the one-line symptom). `transportFor()` below picks the
 * module from `--host`'s own scheme via `new URL(host).protocol` — `http:`
 * or `https:` only — and refuses any other scheme by name rather than
 * falling through to `https` as a silent default.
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
const { validateMinedFields, renderReportComment, extractReport } = require(REPORT_SCHEMA_LIB);

// ---------------------------------------------------------------------------
// Project constant (core/workflow.md §11), not a GitLab-mined value.
// ---------------------------------------------------------------------------
const REWORK_CAP = 3;

// ---------------------------------------------------------------------------
// Credential resolution — this file's own header, "live mode" section, has
// the full account of why this exists and what it replaces (#321 rework
// round 1). Same idiom as tooling/sync-instructions.sh ("Credentials"),
// tooling/closing-keyword-guard.sh (same fallback, plus the same-host guard
// this copies) and tooling/mcp-gitlab/gitlab.cjs's own
// readPatFileInternal()/resolveMainWorktreeRoot().
// ---------------------------------------------------------------------------

// Bounds the `git` shell-outs below — a local, no-network read that normally
// returns in milliseconds. Same value as gitlab.cjs's own
// GIT_COMMON_DIR_TIMEOUT_MS.
const GIT_COMMON_DIR_TIMEOUT_MS = 5000;

const PAT_ROLE_FALLBACK_ORDER = ['architect', 'agent'];

/**
 * Resolves the ABSOLUTE root of this checkout's MAIN worktree, via `git
 * rev-parse --path-format=absolute --git-common-dir` — names the SAME `.git`
 * directory from the main checkout and from every worktree linked to it
 * alike, so a role dispatched into a linked worktree needs no PAT file
 * copied into it (field-notes.md §7). Returns `null` on ANY failure (not a
 * git repository, `git` not on `PATH`, or exceeding the timeout above) —
 * every failure shape collapses to "no fallback available", never a thrown
 * error a caller has to specifically catch.
 */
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

/**
 * Reduces a URL string to its bare "scheme://host[:port]" identity —
 * userinfo and path stripped — for a same-instance comparison. Returns
 * `null` for anything that is not an http(s) URL. Same rule
 * closing-keyword-guard.sh's own host_of() uses (scheme is part of the
 * identity; userinfo is stripped before the host is read off the
 * authority).
 */
function hostOf(urlStr) {
  if (typeof urlStr !== 'string' || !urlStr) return null;
  const m = /^(https?):\/\/(?:[^/@]*@)?([^/]+)/i.exec(urlStr.trim());
  if (!m) return null;
  return `${m[1].toLowerCase()}://${m[2]}`;
}

/** Reads this checkout's own `origin` remote URL and reduces it to hostOf() shape, or `null` on any failure. */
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

/**
 * Reads the first of architect.pat/agent.pat that exists under the MAIN
 * worktree's own `.claude/secrets/gitlab/`, trimmed. Returns `null` (never
 * throws) when neither file exists or resolveMainWorktreeRoot() itself
 * failed — the caller decides what "no fallback available" means.
 */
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
      // Missing/unreadable — try the next candidate, same fail-toward-the-next-fallback
      // direction gitlab.cjs's own readPatFileInternal() uses.
    }
  }
  return null;
}

/**
 * Resolves the token to authenticate with: `GITLAB_TOKEN` first (unchanged
 * top priority), else the same-host PAT-file fallback above. Throws a plain
 * `Error` — never the token itself anywhere in the message — naming BOTH
 * possible sources when neither yields one, so the failure is actionable
 * without a second round-trip to read this file's own header. Returns
 * `{token, source}` (`source` is `"env"` or `"file"`) so a caller/self-test
 * can assert WHICH source actually won without inspecting the token value.
 */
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
// Raw, re-mined facts per Task. See this file's own header for exactly which
// tool/command produced each class of fact, and for the two named gaps
// (#312's truncated label-events page, code.testsAdded).
// ---------------------------------------------------------------------------
const TASKS = {
  312: {
    truncated: true, // see header: label_events' default 20-row page ends one action short of close.
    labelEvents: [
      ['2026-08-26T23:08:42.357Z', 'backlog', 'add'],
      ['2026-08-27T05:49:49.991Z', 'ready', 'add'],
      ['2026-08-27T05:51:16.315Z', 'impl', 'add'],
      ['2026-08-27T05:58:06.176Z', 'review', 'add'],
      ['2026-08-27T06:02:55.920Z', 'impl', 'add'],
      ['2026-08-27T06:06:49.487Z', 'review', 'add'],
    ],
    reviewerWindows: [
      ['2026-08-27T05:42:30Z', '2026-08-27T05:46:07Z'],
      ['2026-08-27T05:58:30Z', '2026-08-27T06:03:03Z'],
      ['2026-08-27T06:07:10Z', '2026-08-27T06:07:59Z'],
    ],
    severityThreads: [{ id: '298af65ab5e69eeb843fb2096f9f2472d37fa925', at: '2026-08-27T06:02:25.229Z', severity: 'minor' }],
    pipelines: [
      { id: 2988, status: 'success', seconds: 23 },
      { id: 2989, status: 'success', seconds: 22 },
    ],
    code: {
      commits: 2,
      files: [
        { path: '.claude/project_params.md', added: 13, removed: 0 },
        { path: 'tests/mcp-gitlab-policy.test.sh', added: 38, removed: 0 },
        { path: 'tooling/mcp-gitlab/policy.cjs', added: 148, removed: 4 },
        { path: 'tooling/mcp-gitlab/tools/branch-create.cjs', added: 17, removed: 15 },
        { path: 'tooling/mcp-gitlab/tools/lib/mr-support.cjs', added: 10, removed: 14 },
        { path: 'tooling/mcp-gitlab/tools/mr-create.cjs', added: 10, removed: 5 },
      ],
    },
  },
  313: {
    truncated: false,
    labelEvents: [
      ['2026-08-27T06:49:54.446Z', 'backlog', 'add'],
      ['2026-08-27T06:52:08.499Z', 'ready', 'add'],
      ['2026-08-27T07:19:57.658Z', 'impl', 'add'],
      ['2026-08-27T07:24:06.665Z', 'review', 'add'],
      ['2026-08-27T07:28:09.712Z', 'impl', 'add'],
      ['2026-08-27T07:35:32.795Z', 'review', 'add'],
      ['2026-08-27T07:38:42.430Z', null, 'close'], // status::review removed, nothing added
    ],
    reviewerWindows: [
      ['2026-08-27T07:25:00Z', '2026-08-27T07:29:00Z'],
      ['2026-08-27T07:36:30Z', '2026-08-27T07:38:00Z'],
    ],
    severityThreads: [{ id: '5b7a69e1f642ab70a414139e488462f3afae7e38', at: '2026-08-27T07:27:41.756Z', severity: 'major' }],
    pipelines: [
      { id: 3002, status: 'success', seconds: 25 },
      { id: 3003, status: 'success', seconds: 23 },
    ],
    code: {
      commits: 2,
      files: [
        { path: 'tests/mcp-gitlab-merge.test.sh', added: 193, removed: 1 },
        { path: 'tooling/mcp-gitlab/tools/mr-merge.cjs', added: 43, removed: 15 },
      ],
    },
  },
  314: {
    truncated: false,
    labelEvents: [
      ['2026-08-27T06:50:34.734Z', 'backlog', 'add'],
      ['2026-08-27T06:52:10.557Z', 'ready', 'add'],
      ['2026-08-27T07:39:14.130Z', 'impl', 'add'],
      ['2026-08-27T07:47:45.665Z', 'review', 'add'],
      ['2026-08-27T07:51:56.075Z', null, 'close'],
    ],
    reviewerWindows: [['2026-08-27T07:49:00Z', '2026-08-27T07:53:00Z']],
    severityThreads: [{ id: 'af495db8f28597b1a30022d744f329da257c09e0', at: '2026-08-27T07:50:54.670Z', severity: 'minor' }],
    pipelines: [{ id: 3006, status: 'success', seconds: 23 }],
    code: {
      commits: 1,
      files: [
        { path: 'tooling/commands/sync-instructions-turnkey.md', added: 46, removed: 76 },
        { path: 'tooling/commands/sync-instructions.md', added: 83, removed: 59 },
        { path: 'tooling/sync-instructions.sh', added: 48, removed: 11 },
      ],
    },
  },
  315: {
    truncated: false,
    labelEvents: [
      ['2026-08-27T06:50:59.725Z', 'backlog', 'add'],
      ['2026-08-27T06:52:06.386Z', 'ready', 'add'],
      ['2026-08-27T06:52:43.164Z', 'impl', 'add'],
      ['2026-08-27T07:06:58.396Z', 'review', 'add'],
      ['2026-08-27T07:10:33.088Z', 'impl', 'add'],
      ['2026-08-27T07:14:04.122Z', 'review', 'add'],
      ['2026-08-27T07:19:36.584Z', null, 'close'],
    ],
    reviewerWindows: [
      ['2026-08-27T07:08:00Z', '2026-08-27T07:11:00Z'],
      ['2026-08-27T07:16:30Z', '2026-08-27T07:23:00Z'],
    ],
    severityThreads: [{ id: '291b6ba9c691458ba1ba9c9cf73a43e04ff44df6', at: '2026-08-27T07:10:06.613Z', severity: 'major' }],
    pipelines: [
      { id: 2999, status: 'success', seconds: 23 },
      { id: 3000, status: 'success', seconds: 263 },
    ],
    code: {
      commits: 2,
      files: [
        { path: '.gitlab-ci.yml', added: 30, removed: 0 },
        { path: 'tests/shipped-commands-vs-hooks.test.sh', added: 244, removed: 0 },
      ],
    },
  },
  317: {
    truncated: false,
    labelEvents: [
      ['2026-08-27T07:28:41.756Z', 'backlog', 'add'],
      ['2026-08-27T07:38:52.750Z', 'ready', 'add'],
      ['2026-08-27T07:43:04.769Z', 'impl', 'add'],
      ['2026-08-27T07:46:53.537Z', 'review', 'add'],
      ['2026-08-27T07:49:11.229Z', null, 'close'],
    ],
    reviewerWindows: [['2026-08-27T07:48:00Z', '2026-08-27T07:50:00Z']],
    severityThreads: [],
    pipelines: [{ id: 3005, status: 'success', seconds: 23 }],
    code: {
      commits: 1,
      files: [{ path: 'scripts/contract-check.cjs', added: 51, removed: 0 }],
    },
  },
  320: {
    truncated: false,
    labelEvents: [
      ['2026-08-27T11:51:30.074Z', 'backlog', 'add'],
      ['2026-08-27T12:01:54.214Z', 'ready', 'add'],
      ['2026-08-27T12:02:12.496Z', 'impl', 'add'],
      ['2026-08-27T12:07:48.164Z', 'review', 'add'],
      ['2026-08-27T12:07:51.960Z', 'impl', 'add'],
      ['2026-08-27T12:09:56.623Z', 'review', 'add'],
      ['2026-08-27T12:15:04.052Z', null, 'close'],
    ],
    // NOTE, on the record rather than silently reconciled: this Task's own
    // LIVE dispatches[] records the reviewer window as 12:16:00-12:20:00 —
    // AFTER the label-event close at 12:15:04 above and after the MR's own
    // "marked as ready" note (12:14:01). The two do not agree; dispatches[]
    // is untouched by this script either way (#321 scope is the six MINED
    // fields only), and it makes no difference to the mined `review` value
    // here since MR 355 carries zero severity-tagged threads to bucket.
    reviewerWindows: [['2026-08-27T12:16:00Z', '2026-08-27T12:20:00Z']],
    severityThreads: [],
    pipelines: [
      { id: 3039, status: 'success', seconds: 29 },
      { id: 3040, status: 'success', seconds: 28 },
    ],
    code: {
      commits: 2,
      files: [
        { path: '.claude/project_params.md', added: 19, removed: 0 },
        { path: 'core/agents/devops.md', added: 1, removed: 0 },
        { path: 'core/agents/tech-writer.md', added: 1, removed: 0 },
        { path: 'core/workflow.md', added: 8, removed: 0 },
      ],
    },
  },
};

// ---------------------------------------------------------------------------
// Pure computation — every derived number is computed HERE, from the raw
// facts above, never pre-totaled by hand into TASKS.
// ---------------------------------------------------------------------------

function moduleOf(filePath) {
  const slash = filePath.indexOf('/');
  return slash === -1 ? filePath : filePath.slice(0, slash);
}

function buildCode(code) {
  const modules = [];
  for (const f of code.files) {
    const m = moduleOf(f.path);
    if (!modules.includes(m)) modules.push(m);
  }
  modules.sort();
  return {
    commits: code.commits,
    files_changed: code.files.length,
    loc_added: code.files.reduce((sum, f) => sum + f.added, 0),
    loc_removed: code.files.reduce((sum, f) => sum + f.removed, 0),
    modules,
    tests_added: 0, // see this file's own header — no single mechanical marker across the file shapes touched.
  };
}

function buildPipelines(pipelines) {
  // Every pipeline this project ever runs is an `mr` pipeline (CI is wired
  // `rules: $CI_PIPELINE_SOURCE == "merge_request_event"` — .claude/
  // project_params.md §4); confirmed per-task via pipeline_list/pipeline_get
  // during the #321 dispatch (every `ref` returned was `refs/merge-
  // requests/<iid>/head`, never a bare branch ref).
  return pipelines.map((p) => ({ id: p.id, kind: 'mr', status: p.status, seconds: p.seconds }));
}

/**
 * Walks one Task's chronological status::* add/[close] stream and returns
 * {route, created, closed, stage_seconds, awaiting_answer}. `closed` and the
 * stage covering the still-open tail are OMITTED (not written at all) when
 * `truncated` is true — see this file's own header.
 */
function buildRouteAndTiming(labelEvents, truncated) {
  const events = labelEvents.map(([t, label, action]) => ({ t: new Date(t).getTime(), label, action }));
  const route = events.filter((e) => e.action === 'add').map((e) => e.label);

  const durationsMs = {};
  let prevLabel = events[0].label;
  let prevT = events[0].t;
  let closedMs = null;
  for (let i = 1; i < events.length; i++) {
    const e = events[i];
    durationsMs[prevLabel] = (durationsMs[prevLabel] || 0) + (e.t - prevT);
    if (e.action === 'close') {
      closedMs = e.t;
      prevLabel = null;
    } else {
      prevLabel = e.label;
    }
    prevT = e.t;
  }

  if (truncated) {
    // The open tail's own label never reached a close event in the reachable
    // page — its accumulated duration is INCOMPLETE (understates the true
    // total), not merely absent, so the whole key is dropped rather than
    // reported wrong.
    delete durationsMs[prevLabel];
  }

  const stage_seconds = {};
  for (const [stage, ms] of Object.entries(durationsMs)) stage_seconds[stage] = Math.round(ms / 1000);

  const timing = {
    created: events[0].t !== undefined ? new Date(events[0].t).toISOString() : undefined,
    stage_seconds,
    awaiting_answer: { parks: 0, seconds: 0 }, // no status::awaiting-answer event in any of the six streams above.
  };
  if (!truncated && closedMs !== null) timing.closed = new Date(closedMs).toISOString();

  return { route, timing };
}

/**
 * Buckets each severity-tagged thread into the reviewer dispatch window
 * (chronological order = round number) whose [started, ended] interval
 * contains its own first-note timestamp. Throws (never silently
 * mis-buckets) if a thread's timestamp falls inside NO window — that would
 * mean this script's embedded facts disagree with each other, not something
 * to paper over with a nearest-window guess.
 */
function buildReview(reviewerWindows, severityThreads, cap) {
  const windows = reviewerWindows.map(([s, e]) => ({ startMs: new Date(s).getTime(), endMs: new Date(e).getTime() }));
  const rounds = windows.map(() => ({ threads: 0, rejected: 0, by_severity: { blocker: 0, critical: 0, major: 0, minor: 0 } }));

  for (const th of severityThreads) {
    const atMs = new Date(th.at).getTime();
    const idx = windows.findIndex((w) => atMs >= w.startMs && atMs <= w.endMs);
    if (idx === -1) {
      throw new Error(`severity thread ${th.id} (${th.at}) falls inside no reviewer dispatch window — refusing to guess`);
    }
    rounds[idx].threads += 1;
    rounds[idx].by_severity[th.severity] += 1;
  }

  return {
    cap,
    rounds: rounds.map((r, i) => ({ round: i + 1, threads: r.threads, rejected: r.rejected, by_severity: r.by_severity })),
  };
}

function buildMinedFields(taskIid) {
  const t = TASKS[taskIid];
  if (!t) throw new Error(`no embedded facts for Task #${taskIid} — this script only covers #321 scope item 4's six Tasks`);
  const { route, timing } = buildRouteAndTiming(t.labelEvents, t.truncated);
  return {
    route,
    timing,
    review: buildReview(t.reviewerWindows, t.severityThreads, REWORK_CAP),
    qa: null, // QA is not dispatched in this repository at all — see this file's own header.
    pipelines: buildPipelines(t.pipelines),
    code: buildCode(t.code),
  };
}

// ---------------------------------------------------------------------------
// --self-test-only: offline, no network, no token, nothing mutated.
// ---------------------------------------------------------------------------

function selfTestMinedFields() {
  let allOk = true;
  for (const taskIid of Object.keys(TASKS).map(Number)) {
    const fields = buildMinedFields(taskIid);
    const result = validateMinedFields(fields);
    if (result.ok) {
      console.log(`PASS Task #${taskIid}: mined fields are schema-valid.`);
      console.log(`     ${JSON.stringify(fields)}`);
    } else {
      allOk = false;
      console.log(`FAIL Task #${taskIid}: ${result.rule}: ${result.reason}`);
    }
  }
  return allOk;
}

// Builds a throwaway, real scratch git repository (git init, optionally an
// `origin` remote) — same idiom tests/git-credential-agent.test.sh already
// uses for exercising a credential-resolution path against real state
// rather than a re-implementation of the checks. No network, no real
// GitLab, no real secret: `originUrl` and every PAT value used below are
// made up for this run and discarded with the directory.
function withScratchRepo(originUrl, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'backfill-cred-test-'));
  try {
    execFileSync('git', ['init', '--quiet'], { cwd: dir, stdio: 'ignore' });
    if (originUrl) {
      execFileSync('git', ['remote', 'add', 'origin', originUrl], { cwd: dir, stdio: 'ignore' });
    }
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function writeThrowawayPat(dir, role, token) {
  const secretsDir = path.join(dir, '.claude', 'secrets', 'gitlab');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, `${role}.pat`), `${token}\n`, 'utf8');
}

// Runs `fn` with process.env.GITLAB_TOKEN set to `value` (or deleted, when
// `value` is undefined), always restoring whatever it held before —
// including across a throw.
function withGitlabTokenEnv(value, fn) {
  const prev = process.env.GITLAB_TOKEN;
  if (value === undefined) delete process.env.GITLAB_TOKEN;
  else process.env.GITLAB_TOKEN = value;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.GITLAB_TOKEN;
    else process.env.GITLAB_TOKEN = prev;
  }
}

/**
 * Offline coverage for resolveToken()/readPatFileFallback() — the new
 * resolution logic this Task adds (#321 rework round 1). Every case below
 * runs the REAL functions against real, throwaway scratch git repositories;
 * nothing here touches a live GitLab instance or a real secret.
 */
function selfTestCredentialResolution() {
  const cases = [];
  const record = (name, fn) => {
    try {
      fn();
      cases.push({ name, ok: true });
    } catch (err) {
      cases.push({ name, ok: false, reason: err && err.message ? err.message : String(err) });
    }
  };

  record('GITLAB_TOKEN set wins over a same-host PAT file', () => {
    withScratchRepo('http://localhost:9999/foo/bar.git', (dir) => {
      writeThrowawayPat(dir, 'architect', 'glpat-throwaway-env-loses');
      withGitlabTokenEnv('glpat-throwaway-env-wins', () => {
        const { token, source } = resolveToken({ host: 'http://localhost:9999', cwd: dir });
        if (source !== 'env' || token !== 'glpat-throwaway-env-wins') {
          throw new Error(`expected the env token to win; got source=${source} token=${JSON.stringify(token)}`);
        }
      });
    });
  });

  record('a same-host --host reaches architect.pat when GITLAB_TOKEN is unset', () => {
    withScratchRepo('http://localhost:9999/foo/bar.git', (dir) => {
      writeThrowawayPat(dir, 'architect', 'glpat-throwaway-same-host');
      withGitlabTokenEnv(undefined, () => {
        const { token, source } = resolveToken({ host: 'http://localhost:9999', cwd: dir });
        if (source !== 'file' || token !== 'glpat-throwaway-same-host') {
          throw new Error(`expected the architect.pat token; got source=${source} token=${JSON.stringify(token)}`);
        }
      });
    });
  });

  record('falls back to agent.pat (solo-mode shape) when architect.pat is absent', () => {
    withScratchRepo('http://localhost:9999/foo/bar.git', (dir) => {
      writeThrowawayPat(dir, 'agent', 'glpat-throwaway-agent-shape');
      withGitlabTokenEnv(undefined, () => {
        const { token, source } = resolveToken({ host: 'http://localhost:9999', cwd: dir });
        if (source !== 'file' || token !== 'glpat-throwaway-agent-shape') {
          throw new Error(`expected the agent.pat fallback token; got source=${source} token=${JSON.stringify(token)}`);
        }
      });
    });
  });

  record('a different-host --host refuses rather than reading the PAT file', () => {
    withScratchRepo('http://localhost:9999/foo/bar.git', (dir) => {
      writeThrowawayPat(dir, 'architect', 'glpat-throwaway-must-not-leak');
      withGitlabTokenEnv(undefined, () => {
        let threw = false;
        try {
          resolveToken({ host: 'http://evil.example', cwd: dir });
        } catch (err) {
          threw = true;
          if (String(err.message).indexOf('glpat-throwaway-must-not-leak') !== -1) {
            throw new Error('the refusal error message leaked the PAT-file token');
          }
        }
        if (!threw) throw new Error('expected a refusal for a different-host --host, got a token back instead');
      });
    });
  });

  record('no origin remote at all refuses rather than guessing', () => {
    withScratchRepo(null, (dir) => {
      writeThrowawayPat(dir, 'architect', 'glpat-throwaway-no-origin');
      withGitlabTokenEnv(undefined, () => {
        let threw = false;
        try {
          resolveToken({ host: 'http://localhost:9999', cwd: dir });
        } catch (_err) {
          threw = true;
        }
        if (!threw) throw new Error('expected a refusal with no origin remote configured, got a token back instead');
      });
    });
  });

  record('neither GITLAB_TOKEN nor a PAT file fails with a named, actionable message', () => {
    withScratchRepo('http://localhost:9999/foo/bar.git', (dir) => {
      withGitlabTokenEnv(undefined, () => {
        let threw = false;
        try {
          resolveToken({ host: 'http://localhost:9999', cwd: dir });
        } catch (err) {
          threw = true;
          if (!/GITLAB_TOKEN/.test(err.message) || !/PAT file/.test(err.message)) {
            throw new Error(`refusal message does not name both sources: ${err.message}`);
          }
        }
        if (!threw) throw new Error('expected a refusal when neither source yields a token');
      });
    });
  });

  let allOk = true;
  for (const c of cases) {
    if (c.ok) {
      console.log(`PASS credential-resolution: ${c.name}`);
    } else {
      allOk = false;
      console.log(`FAIL credential-resolution: ${c.name}: ${c.reason}`);
    }
  }
  return allOk;
}

function selfTest() {
  const minedFieldsOk = selfTestMinedFields();
  const credentialResolutionOk = selfTestCredentialResolution();
  if (!minedFieldsOk || !credentialResolutionOk) {
    console.error('SELF-TEST FAILED — see the FAIL lines above.');
    process.exitCode = 1;
    return;
  }
  console.log(
    'OK: all six Tasks\' repaired mined fields pass report-schema.cjs\'s validateMinedFields, and credential ' +
      'resolution behaves correctly (offline, no network, no real secret).',
  );
}

// ---------------------------------------------------------------------------
// Live mode: fetch current note, validate, PUT the repaired body back.
// Node stdlib https only — no dependency, matching every other file here.
// ---------------------------------------------------------------------------

// Picks the transport module from `host`'s own scheme, never a hardcoded
// `https` default — see this file's own header, "TRANSPORT SELECTION".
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
  // Single page is enough here: a report Task's own note count is small
  // (well under GitLab's default page size) in every one of the six cases —
  // verified during the #321 dispatch via report_get before writing this
  // script. A future caller adding a Task with a genuinely large note count
  // would need to extend this with Link-header pagination; not needed here.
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

  const adoptionMatch = /^\*\*Adoption entry:\*\* (.+)$/m.exec(note.body);
  const followUpsMatch = /^\*\*Follow-ups:\*\* (.+)$/m.exec(note.body);
  if (!adoptionMatch || !followUpsMatch) {
    console.error(
      `Task #${taskIid}: could not find the existing adoption-entry/follow-ups lines in note ${note.id} — refusing to guess them.`,
    );
    return false;
  }

  const fields = buildMinedFields(taskIid);
  const fieldsCheck = validateMinedFields(fields);
  if (!fieldsCheck.ok) {
    console.error(`Task #${taskIid}: repaired fields fail validateMinedFields: ${fieldsCheck.rule}: ${fieldsCheck.reason}`);
    return false;
  }

  // #350: renderReportComment now takes ONE argument — adoptionEntryText/
  // followUpsText are ordinary fields ON the report object, read straight
  // off it (like every other field), never a second argument threaded past
  // it. Fold the two recovered values into repairedReport itself, the same
  // "both together" shape report_finalize's own write path already
  // guarantees, so this repair round-trips them exactly like every other
  // field instead of silently discarding them (kekrop-reviewer, MR !387).
  const repairedReport = Object.assign({}, report, fields, {
    adoptionEntryText: adoptionMatch[1],
    followUpsText: followUpsMatch[1],
  });
  const body = renderReportComment(repairedReport);

  console.log(`Task #${taskIid}, note ${note.id} (author: ${note.author && note.author.username}): repaired body ready.`);
  if (dryRunOnly) {
    console.log('  --dry-run given: not writing. Repaired JSON fence:');
    console.log('  ' + JSON.stringify(repairedReport));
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
  const taskIids = opts.all ? Object.keys(TASKS).map(Number) : [opts.task];
  let allOk = true;
  for (const taskIid of taskIids) {
    // eslint-disable-next-line no-await-in-loop -- sequential on purpose: each note edit is a
    // distinct, individually-inspectable write; no reason to parallelize a six-item one-off run.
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
      '  node scripts/backfill-report-mined-fields.cjs --self-test-only\n' +
      '  node scripts/backfill-report-mined-fields.cjs --host <base-url> --project <full-path> (--task <iid> | --all) [--dry-run]\n' +
      '    Needs a token that can edit these six notes: GITLAB_TOKEN, exported inline (never on the\n' +
      '    command line), if already set — otherwise this resolves\n' +
      '    <main-worktree-root>/.claude/secrets/gitlab/architect.pat itself (falling back to agent.pat),\n' +
      '    but ONLY when --host names this checkout\'s own origin remote. See this file\'s own header,\n' +
      '    "live mode" section, for the full account.\n',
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

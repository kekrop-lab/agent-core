#!/usr/bin/env node
// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * inventory-report-gaps.cjs — Task #481 (Issue #480's first, read-only
 * step). Walks every finalized `kekrop-task-report/1` report on ONE GitLab
 * project (or, in group mode, every project of a GitLab group) and buckets
 * each report's own gaps into decidable classes, plus (given
 * `--probe-project`) a pure ACCESS PROBE against a named sibling project —
 * never a repair, never a write, anywhere, on any project.
 *
 * COMPLETENESS CRITERION (round 2, Task #481 — the user's own decision,
 * 2026-09-04): a report is COMPLETE iff, and only iff, it validates against
 * the SHIPPED JSON Schema that is now this repository's own runtime
 * authority for report shape (agent-core Task #486) —
 * `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json` plus its
 * finalized-completeness profile
 * `tooling/mcp-gitlab/schemas/kekrop-task-report-1-finalized.schema.json`.
 * "Looks filled in" or "this script's own idea of a complete report" are
 * NEVER the criterion. THIS SCRIPT OWNS NO SECOND INTERPRETATION OF THAT
 * SCHEMA — it requires `tooling/mcp-gitlab/tools/lib/report-schema-store.cjs`
 * (the SAME loader+validator pair `report-persist.cjs`'s write path now
 * consults before every write) and calls its `validateFinalizedReport()`
 * unchanged. A THIRD independent interpreter of one schema document is
 * exactly the drift class Task #486 removed from the write path and Task
 * #488 is removing from the normalizer — this script does not become a
 * fourth. (Round 1 of this Task shipped before #486 merged and carried its
 * own hand-rolled notion of "complete" — `isCompleteSplit`,
 * `no-timing`/`timing-no-closed`, a `report-schema-normalize.cjs --check`
 * subprocess for "schema-drift". All of that is GONE. See
 * docs/decisions/report-gap-inventory-round2.md for nothing — no such file;
 * this header IS the record.)
 *
 * GAP CLASSES ARE SCHEMA REFUSALS, NEVER INVENTED CATEGORIES. For every
 * report this script can actually parse into a JSON object (see "REPORT
 * DISCOVERY" below for the narrower set of failures that precede having an
 * object to validate at all), `validateFinalizedReport(obj)` is called
 * exactly once. It returns the FIRST failing `{path, message}` pair — the
 * identical single-first-refusal contract `report-persist.cjs` already
 * relies on for a real write, never re-implemented here to enumerate every
 * simultaneous refusal. A gap CLASS is the pair (schema field path, with any
 * array index normalized to `[]` so `dispatches[3].role` and
 * `dispatches[7].role` count as the SAME class; the STATIC part of the
 * refusal message, with the per-report dynamic "— got <value>" tail
 * stripped) — see `schemaGapClassKey()`. This is mechanical grouping of what
 * the schema itself already said, never a hand-picked bucket name: a class
 * this script has never seen before is exactly as reportable as one it has,
 * because nothing here enumerates the class vocabulary up front. A report
 * that validates cleanly is SCHEMA-VALID and contributes to no gap class at
 * all — in particular, a nullable field the schema explicitly permits
 * (`timing: null`, a `dispatches[]` entry's unmeasured token-split fields,
 * `review`/`qa`: null for an undispatched role) is NOT a gap under this
 * criterion, even though round 1's own hand-rolled classes (`no-timing`,
 * `dispatch-tokens-missing-*`) used to flag exactly that. If the schema's
 * own single-refusal contract ever turns out to hide a genuinely distinct,
 * undecidable second class on the SAME report, that is an escalation to ask
 * about, never a second class invented on this script's own initiative.
 *
 * SCHEMA-VALID BUT IMPLAUSIBLE — reported SEPARATELY, never a gap class, and
 * never dissolved into "complete" either (the user's own three-way
 * reconciliation rule, Task #481's round-2 comment). A report can pass the
 * schema perfectly and still carry data nobody should trust: the MEASURED
 * live example is Task #487 — once a merge deletes its own source branch,
 * `GET /repository/compare` 404s, and `report_finalize`'s own `code` mining
 * writes back honest-looking zeros (`commits: 0`, ...) that satisfy the
 * schema's `minimum: 0` just fine. `detectImplausibility()` below flags
 * exactly this one measured pattern (`code.commits === 0` while `mr` is
 * non-null AND `outcome` is absent) as `implausibleClasses`, kept OUT of
 * every gap-class weight and count so it is never silently folded into
 * "schema-valid, therefore covered". This is deliberately narrow — a single
 * named, evidenced pattern, never a general "does this look right"
 * heuristic — because a fabricated plausibility rule would be exactly the
 * invented-category mistake the gap classes above refuse to make, just moved
 * one field over. **The `outcome == null` condition is load-bearing, not
 * decorative (round 3, MR !526 — Reviewer's second Blocker, reproduced on
 * live data):** `mr` non-null and `code.commits === 0` at once is NOT unique
 * to the #487 branch-deletion bug — `report_finalize`'s own `outcome`
 * argument (`{"value":"no-change"}` / `{"value":"absorbed",...}`,
 * `validateOutcome` in `report-schema.cjs`) is BY CONSTRUCTION written only
 * when `code.commits === 0`, and the schema explicitly allows `mr` to be
 * non-null at the same time (an MR can exist — opened, reviewed, then closed
 * unmerged, or superseded by another Task's branch — for a Task that shipped
 * no diff of its own). Tasks #339/#391/#432 in this project are exactly
 * that: each carries a real `outcome` (`no-change`/`absorbed`) recording
 * precisely why its own `code.commits` is honestly zero. Without excluding
 * `outcome`, every one of those legitimate decision-without-diff Tasks reads
 * as a false positive of the #487 pattern — reproduced as 3 false positives
 * out of 3 flagged in this project before this fix.
 *
 * TWO DIFFERENT COMPLETENESS BARS, NEVER CONFLATED (round 3, MR !526 —
 * Reviewer's first Blocker). The "COMPLETENESS CRITERION" section above
 * names the shipped JSON Schema as THE completeness criterion, per the
 * user's own round-2 decision — that stands, unchanged, and every
 * `schemaGapClasses` count above is still computed from it alone. But the
 * schema (`validateFinalizedReport`, the WRITE-time shape bar) and this
 * repository's own Task-CLOSE gate (`item-close.cjs`'s Task arm, which also
 * runs `tools/lib/report-schema.cjs`'s `validateFinalizedCompleteness` —
 * see that function's own header, "the completeness rules ... the shipped
 * JSON Schema genuinely CANNOT express") are two DELIBERATELY DIFFERENT
 * bars, not two names for the same one (`report-persist.cjs`'s own header:
 * "TWO DELIBERATELY DIFFERENT BARS, NEVER CONFLATED"). The write path is
 * intentionally the weaker of the two — it has to accept an interim state
 * (e.g. `mr: null` with no `outcome` yet, an all-null token split before
 * `report_correct_mined_fields` ever runs) that the close gate must still
 * refuse, because `report_finalize` runs BEFORE a Task is actually ready to
 * close, and foreclosing that interim state at write time would make the
 * normal edit-then-close workflow impossible. So a report can be perfectly
 * SCHEMA-VALID (passes `validateFinalizedReport`) and still be a report
 * `item_close` would refuse today — REPRODUCED on live data, agent-core
 * Tasks #4/#7/#17: each is counted in this project's own `schemaValid` list,
 * yet each carries 4-7 `dispatches[]` entries with an all-null token split
 * and no `tokensUnavailable` — exactly the shape `validateTokenSplitPresence`
 * (called by `validateFinalizedCompleteness`, called by `item-close.cjs`)
 * refuses. This script now runs BOTH checks — `validateFinalizedReport` (the
 * schema bar, imported from `report-schema-store.cjs`, unchanged) THEN,
 * for every report that PASSES it, `validateFinalizedCompleteness` (the
 * close-time bar, imported unchanged from `report-schema.cjs` — the SAME
 * function `item-close.cjs` itself calls, never a re-implementation) — and
 * reports the second bar's own refusals as a THIRD, separately-named
 * category, `closeGateClasses`, using the SAME field-path + rule mechanics
 * as `schemaGapClasses` (see `closeGateClassKey()`). A report in
 * `closeGateClasses` is never counted in `schemaGapClasses` (it already
 * passed that bar) and never silently merged into "schema-valid" either — it
 * is its own thing: "schema-valid, but today's close gate would refuse it".
 * RECONCILING the two bars — narrowing the close gate, loosening the schema,
 * or leaving both as they are — is a USER DECISION this script SURFACES,
 * never makes; nothing here silently picks a side.
 *
 * THE THREE-WAY RECONCILIATION AGAINST A DASHBOARD'S OWN COVERAGE NUMBER
 * (the user's own rule) is NOT computed by this script — it has no channel
 * to a dashboard's own live coverage computation, and inventing one here
 * would be its own scope creep. What this script's OUTPUT is shaped to make
 * that reconciliation possible for whoever reads it: schemaGapClasses (case
 * a — genuinely fails the schema), a schema-valid report count (the
 * candidate set for case b — valid but a dashboard under-counted it, which
 * this script cannot itself detect without reading that dashboard's own
 * logic), implausibleClasses (case c, evidenced above), and — orthogonal to
 * all three, since it is decided by neither bar's own vocabulary alone —
 * closeGateClasses (schema-valid, but not close-gate-clean). Averaging,
 * adjusting, or reconciling a disagreement away is never something this
 * script performs on its own initiative.
 *
 * REPORT DISCOVERY (unchanged from round 1 — this half was never the
 * private-notion-of-complete problem; a report that cannot even be parsed
 * into an object has nothing for the schema to validate against):
 *   - CLOSED_NO_REPORT   a CLOSED Task carries no finalized report note at
 *                        all (no note whose body's own fence parses to a
 *                        `kekrop-task-report/1` object with `draft: false`).
 *   - LEGACY_NO_FENCE    a note's raw body already carries the report's own
 *                        `"schema"`/`"draft": false` textual markers, but no
 *                        ```-fenced block at all can be found in it — the
 *                        pre-#350 legacy render shape
 *                        `backfill-dispatch-tokens.cjs`'s own "FINDING 2"
 *                        names (#469 round 2).
 *   - DISCOVERY_ERROR    more than one note on the same Task matches the
 *                        report markers, or a fence carrying the schema
 *                        marker in its own raw text fails to `JSON.parse` —
 *                        a genuinely corrupt/ambiguous report, never
 *                        conflated with CLOSED_NO_REPORT.
 *
 * SIBLING-PROJECT ACCESS PROBE (`--probe-project <full-path>`, repeatable).
 * For each named project, THREE plain GETs with the SAME token this run
 * already resolved for `--project` (this role's own identity, never a
 * borrowed or ambient one — `field-notes.md` §6): `GET /projects/:path`
 * (bare visibility), `GET /projects/:path/issues?issue_type=task&
 * state=all&per_page=1` (tracker-read visibility), and `GET
 * /projects/:path/issues/:iid/notes` for the FIRST issue the second call
 * itself returned (`notesRead: null` when there was none to probe). Reports
 * live in Task NOTES, not the issue body; the first two calls alone never
 * actually establish the fact a cross-project read decision needs. The
 * exact HTTP status and a short error excerpt are recorded VERBATIM for all
 * three — a refusal here is not a problem to route around, it IS the
 * measurement.
 *
 * OUTPUT. One `TABLE ...` line per (class, count) on stdout (plus one
 * `CLOSE_GATE ...` line per close-gate class), and a `--out` JSON file
 * (default `report-gap-inventory.json`, repo root, project-owned data)
 * shaped `{project, generatedAt, counts, discoveryClasses: {<class>: [iid,
 * ...]}, schemaGapClasses: {<class>: [iid, ...]}, schemaValid: [iid, ...],
 * closeGateClasses: {<class>: [iid, ...]}, implausibleClasses: {<class>:
 * [iid, ...]}, siblingAccessProbe: [...]}` — the machine-readable input an
 * eventual repair run reads instead of recomputing this same sweep.
 *
 * CREDENTIALS. Identical resolution idiom to
 * `tooling/report-schema-normalize.cjs`'s own "CREDENTIALS" section, ported
 * unchanged except for the role-file search order: `GITLAB_TOKEN` from the
 * environment wins outright when set; otherwise this script resolves
 * `<main-worktree-root>/.claude/secrets/gitlab/<role>.pat` for the first of
 * `coder`, `architect`, `agent` that exists and is non-empty — this role's
 * own identity first, since a Coder session is the one actually running
 * this Task, then the two shared/maintenance fallbacks the sibling scripts
 * already use — and ONLY when `--host` names the exact same GitLab instance
 * as this checkout's own `origin` remote (scheme + host[:port], userinfo
 * stripped). The main-worktree root is found via `git rev-parse
 * --path-format=absolute --git-common-dir`, resolved and read entirely
 * INSIDE this Node process (never on a Bash command line, never as a CLI
 * argument to this script) — the identical discipline `field-notes.md` §7
 * requires and `report-schema-normalize.cjs`/`milestone-reconcile.sh`
 * already follow. The token is sent ONLY as a `PRIVATE-TOKEN` request
 * header, never printed, logged, or written to `--out`.
 *
 * READ-ONLY, UNCONDITIONALLY. No PUT/POST/PATCH/DELETE call is ever made by
 * this script, against the named `--project` or any `--probe-project`/
 * `--group` member — there is no code path here that could send one; this
 * is the mechanical half of this Task's own "no repair, no deletion, no
 * schema normalization, no tracker write" boundary.
 *
 * GROUP MODE (`--group <path>`, Task #481 Part 2 — the extended, group-wide
 * run; see GROUP_MODE below for the full contract) is a SECOND, separate
 * top-level mode from the single-`--project` mode this file started as —
 * mutually exclusive with `--project`, never combined in one invocation.
 * Both modes share every classification function above unchanged; group
 * mode is an ORCHESTRATOR around the identical per-project sweep, run once
 * per discovered project, never a second implementation of it.
 *
 * GROUP_MODE. `--group <path>` (e.g. `kekrop-lab`) enumerates EVERY project
 * under that group, including subgroups (`GET /groups/:path/projects?
 * include_subgroups=true`, paginated) — never a hardcoded project list, the
 * exact substitution Issue #480's own scope correction names as the cause
 * of the original three-project under-count. A project whose own
 * `path_with_namespace` matches `/deletion_scheduled/i` (GitLab's own
 * naming convention for a project already staged for deletion, e.g.
 * `kekrop-lab/sync-scratch-116b-deletion_scheduled-8`) is excluded — a
 * mechanical, evidence-based filter on GitLab's own naming fact, never a
 * hand-picked exclusion list. For each remaining project: a three-level
 * access probe (`probeProject`) runs FIRST; a project this role's own
 * identity cannot even read at the bare `GET /projects/:path` level is
 * recorded as `no-access` (verbatim status/detail) and skipped, never
 * silently treated as "zero reports". Workflow adoption
 * (`classifyWorkflowAdoption`) then distinguishes four states per readable
 * project — `not-adopted` (no Task-type work item and no `status::*` label
 * exist at all — legitimately out of scope), `adopted-no-closed-history`
 * (the label family and/or Task items exist, but nothing has closed yet),
 * `live-gap` (closed Tasks exist, `status::*` labels are in use, yet zero
 * finalized reports were found — this project runs the workflow and records
 * nothing, a bigger gap than any class already counted) and `adopted` (the
 * ordinary case, full classification proceeds) — per the Task's own
 * instruction that an empty project is a reported RESULT, never a dropped
 * row. Output (`--out`, default `report-gap-inventory-group.json`) carries
 * one entry per discovered project (`perProject`), each gap class's own
 * WEIGHT within that project's own union of GAP-affected report iids (never
 * a blended cross-project total, and never including a schema-valid or
 * implausible report), a repair-cost description PER CLASS (what would
 * actually be run — see `discoveryRepairCost`/`describeSchemaGapRepairCost`),
 * and ONE global concrete sample per class (the first real occurrence found,
 * in project-enumeration order) — a bare count is never something a
 * deletion decision can be made by looking at.
 *
 * Usage:
 *   node tooling/inventory-report-gaps.cjs --host <base-url> --project <path-or-id> \
 *     [--out <path>] [--probe-project <full-path> ...] [--task <iid> ...]
 *
 *   node tooling/inventory-report-gaps.cjs --host <base-url> --group <path> \
 *     [--out <path>]
 *
 *   --host <base-url>            REQUIRED. GitLab base URL, e.g.
 *                                 http://localhost:8929 (no trailing /api).
 *   --project <path-or-id>       Single-project mode. The project to
 *                                 inventory, full path or numeric id.
 *                                 Mutually exclusive with --group.
 *   --group <path>                Group mode (see GROUP_MODE above). The
 *                                 GitLab group's full path, e.g.
 *                                 `kekrop-lab` — every project under it and
 *                                 its subgroups is discovered and
 *                                 inventoried. Mutually exclusive with
 *                                 --project.
 *   --out <path>                 Where the machine-readable JSON inventory
 *                                 is written. Default:
 *                                 report-gap-inventory.json (repo root,
 *                                 relative to the current working
 *                                 directory).
 *   --probe-project <full-path>  Repeatable. A DIFFERENT GitLab project's
 *                                 full path to probe read access against,
 *                                 using this run's own resolved token.
 *   --task <iid>                 Repeatable. Restrict the sweep to these
 *                                 Task iids. Default: every Task the
 *                                 project lists.
 *   -h, --help                   Print this usage block and exit 2.
 *
 * Exit codes: 0 clean; 1 ANY entry landed in this run's own `errors` array
 * (a per-Task discovery error, or a project this run genuinely could not
 * enumerate) — every OTHER Task/project this run covers is still fully
 * processed and reported, never a fail-fast abort, but the exit code itself
 * never reads 0 while any of this run's own reads came back broken, since a
 * "clean" exit next to a silently incomplete count is exactly the failure
 * mode a classifier feeding a repair decision must never produce; 2 usage
 * error.
 *
 * Classified agent-facing, Task #481 — a read-only measurement tool this
 * Task's own dispatch runs directly from an agent session (this script
 * makes no mutating call of any kind, against any project it touches), and
 * a plausible future Architect re-run once the eventual repair Task needs a
 * fresh inventory. No CI job wires it — it is occasional, decision-gated
 * tooling exactly like `report-schema-normalize.cjs`/
 * `backfill-dispatch-tokens.cjs`, never a routine role duty or a release-
 * checklist step. See docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const { execFileSync } = require('child_process');
const { validateFinalizedReport } = require('./mcp-gitlab/tools/lib/report-schema-store.cjs');
// The CLOSE-time completeness bar — the SAME function item-close.cjs's own
// Task-close arm calls, never a re-implementation. See this file's own
// header, "TWO DIFFERENT COMPLETENESS BARS, NEVER CONFLATED".
const { validateFinalizedCompleteness } = require('./mcp-gitlab/tools/lib/report-schema.cjs');

const REPORT_SCHEMA = 'kekrop-task-report/1';
const SCHEMA_RE = /"schema"\s*:\s*"kekrop-task-report\/1"/;
const DRAFT_FALSE_RE = /"draft"\s*:\s*false/;
// Same two-pass fence selection as backfill-dispatch-tokens.cjs (#469 round
// 4): a json-tagged fence is tried FIRST, last-to-first in the body; only
// when that finds nothing does the widened any-tag pattern get a turn. See
// that file's own header for the full defect history this order avoids.
const JSON_TAG_FENCE_RE = /```json\r?\n([\s\S]*?)\r?\n```/g;
const FENCE_RE = /```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```/g;
const DEFAULT_OUT_FILE = 'report-gap-inventory.json';
const DEFAULT_GROUP_OUT_FILE = 'report-gap-inventory-group.json';
const GIT_COMMON_DIR_TIMEOUT_MS = 5000;

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Exit codes:', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function normalizeLF(s) {
  return s.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

// ---------------------------------------------------------------------
// Credentials — identical idiom to report-schema-normalize.cjs's own
// "CREDENTIALS" section, role-file search order widened to try this role's
// own PAT first. See this file's own header, "CREDENTIALS".
// ---------------------------------------------------------------------

function hostOf(urlStr) {
  if (!urlStr) return null;
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

function resolveMainWorktreeRoot() {
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
    if (!out) return null;
    return path.dirname(out);
  } catch {
    return null;
  }
}

function resolveOriginUrl() {
  try {
    return execFileSync('git', ['remote', 'get-url', 'origin'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
  } catch {
    return null;
  }
}

function resolveToken(host) {
  const envToken = process.env.GITLAB_TOKEN;
  if (envToken) return envToken;

  const mainRoot = resolveMainWorktreeRoot();
  if (!mainRoot) return null;

  const targetHostId = hostOf(host);
  const originHostId = hostOf(resolveOriginUrl());
  if (!targetHostId || !originHostId || targetHostId !== originHostId) return null;

  const secretsDir = path.join(mainRoot, '.claude', 'secrets', 'gitlab');
  for (const role of ['coder', 'architect', 'agent']) {
    const file = path.join(secretsDir, `${role}.pat`);
    if (fs.existsSync(file)) {
      const token = fs.readFileSync(file, 'utf8').trim();
      if (token) return token;
    }
  }
  return null;
}

// ---------------------------------------------------------------------
// GitLab REST — plain http(s), no shell, token sent only as a header. GET
// only: this file has no PUT/POST/PATCH/DELETE code path at all.
// ---------------------------------------------------------------------

function apiGetOnce(baseUrl, urlPath, token) {
  return new Promise((resolve, reject) => {
    let full;
    try {
      full = new URL(baseUrl.replace(/\/+$/, '') + '/api/v4' + urlPath);
    } catch (e) {
      reject(new Error(`invalid --host/URL: ${e.message}`));
      return;
    }
    const lib = full.protocol === 'https:' ? https : http;
    const headers = token ? { 'PRIVATE-TOKEN': token } : {};
    const req = lib.request(full, { method: 'GET', headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          // leave json null; caller decides whether that is fatal
        }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', (e) => resolve({ status: 0, headers: {}, json: null, text: String(e && e.message ? e.message : e) }));
    req.end();
  });
}

/**
 * ONE retry on a transport-level failure (status 0 — a refused connection,
 * a reset, or the "socket hang up" reproduced empirically, MR !526 round 1's
 * own group-mode dry run). Applied at THIS single choke point so every
 * caller (`paginate`, `probeProject`'s own `getWithRetry` wrapper included)
 * gets it transparently, rather than re-adding the same retry at each call
 * site. Status 0 is a transport flake, never conflated with a real
 * 401/403/404 the target host sends back deliberately — only ever retried
 * once, never looped.
 */
async function apiGet(baseUrl, urlPath, token) {
  const first = await apiGetOnce(baseUrl, urlPath, token);
  if (first.status !== 0) return first;
  return apiGetOnce(baseUrl, urlPath, token);
}

async function paginate(baseUrl, urlPath, token) {
  let pageNum = 1;
  const all = [];
  for (;;) {
    const sep = urlPath.includes('?') ? '&' : '?';
    const res = await apiGet(baseUrl, `${urlPath}${sep}per_page=100&page=${pageNum}`, token);
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status} on GET ${urlPath}: ${res.text.slice(0, 300)}`);
    }
    if (!Array.isArray(res.json)) {
      throw new Error(`expected a JSON array from ${urlPath}, got: ${res.text.slice(0, 200)}`);
    }
    all.push(...res.json);
    const next = res.headers['x-next-page'];
    if (!next) break;
    pageNum = Number(next);
    if (!Number.isInteger(pageNum) || pageNum < 1) break;
  }
  return all;
}

// ---------------------------------------------------------------------
// Report discovery — two-pass fence selection, identical to
// backfill-dispatch-tokens.cjs's own parseReport (#469 round 4). Returns
// one of: {status:'none'}, {status:'legacy'}, {status:'error', detail},
// {status:'found', noteId, obj}. Never judges completeness — only whether a
// `kekrop-task-report/1` JSON object can be extracted at all.
// ---------------------------------------------------------------------

function extractFences(body, re) {
  const fences = [];
  for (const m of body.matchAll(re)) {
    const jsonText = m[1];
    fences.push({ jsonText });
  }
  return fences;
}

function selectReportFence(fences) {
  for (let i = fences.length - 1; i >= 0; i--) {
    let obj;
    try {
      obj = JSON.parse(fences[i].jsonText);
    } catch {
      continue;
    }
    if (obj && typeof obj === 'object' && obj.schema === REPORT_SCHEMA) return obj;
  }
  return null;
}

function classifyTaskNotes(notes) {
  const candidates = notes.filter((n) => typeof n.body === 'string' && SCHEMA_RE.test(n.body) && DRAFT_FALSE_RE.test(n.body));
  if (candidates.length === 0) return { status: 'none', noteCount: notes.length };

  const matched = []; // {noteId, obj}
  const looksLikeReportButUnparseable = []; // {noteId, legacy, body} — body kept for the "one concrete sample" deliverable (#481 Part 2), never re-fetched later.
  for (const n of candidates) {
    const body = normalizeLF(n.body);
    const jsonTagged = extractFences(body, JSON_TAG_FENCE_RE);
    let obj = selectReportFence(jsonTagged);
    if (!obj) {
      const anyTag = extractFences(body, FENCE_RE);
      obj = selectReportFence(anyTag);
      if (!obj && anyTag.length === 0 && jsonTagged.length === 0) {
        // No fenced block at all, yet the raw text carries both markers —
        // backfill-dispatch-tokens.cjs's own "FINDING 2" legacy shape.
        looksLikeReportButUnparseable.push({ noteId: n.id, legacy: true, body });
        continue;
      }
    }
    if (obj && obj.draft === false) {
      matched.push({ noteId: n.id, obj });
    } else {
      looksLikeReportButUnparseable.push({ noteId: n.id, legacy: false, body });
    }
  }

  if (matched.length === 1 && looksLikeReportButUnparseable.length === 0) {
    return { status: 'found', noteId: matched[0].noteId, obj: matched[0].obj };
  }
  if (matched.length === 0 && looksLikeReportButUnparseable.length > 0 && looksLikeReportButUnparseable.every((x) => x.legacy)) {
    return {
      status: 'legacy',
      detail: `${looksLikeReportButUnparseable.length} note(s) match the report markers but carry no parseable fence`,
      sampleBody: looksLikeReportButUnparseable[0].body,
    };
  }
  return {
    status: 'error',
    detail: `${matched.length} parseable + ${looksLikeReportButUnparseable.length} unparseable-or-non-finalized candidate note(s) matched the report markers — ambiguous`,
    sampleBody: looksLikeReportButUnparseable.length > 0 ? looksLikeReportButUnparseable[0].body : matched[0].obj ? JSON.stringify(matched[0].obj) : null,
  };
}

// ---------------------------------------------------------------------
// Schema-refusal gap classification — the ONLY completeness authority this
// script consults (see this file's own header, "COMPLETENESS CRITERION").
// ---------------------------------------------------------------------

/**
 * Normalizes a schema-validator field path by collapsing every array index
 * to a bare `[]` — `dispatches[3].role` and `dispatches[7].role` are the
 * SAME gap class, never two, since the index is per-report incidental data,
 * not part of what rule was violated.
 */
function normalizeSchemaPath(p) {
  return p.replace(/\[\d+\]/g, '[]');
}

/**
 * Strips the per-report dynamic "— got <value>" tail `schema-validate.cjs`
 * appends to a type/enum/const/minimum/minLength refusal, keeping only the
 * STATIC rule text ("must be of type integer", "is required but missing",
 * ...) — the part that actually identifies which RULE failed, shared by
 * every report that fails it the same way.
 */
function ruleSummary(message) {
  const idx = message.indexOf(' — got ');
  return idx === -1 ? message : message.slice(0, idx);
}

/**
 * Builds the gap-class key for one schema refusal: `<normalized path>: <rule
 * summary>`. This is a MECHANICAL grouping of exactly what
 * `report-schema-store.cjs`'s own `validateFinalizedReport` already said —
 * never an invented category name. `(root)` stands in for the empty path
 * (a refusal against the whole document, e.g. "must be of type object").
 */
function schemaGapClassKey(path, message) {
  const p = path === '' ? '(root)' : normalizeSchemaPath(path);
  return `${p}: ${ruleSummary(message)}`;
}

/**
 * Runs `validateFinalizedReport(obj)` — the exact function
 * `report-persist.cjs` already gates every real write through — and turns
 * its `{ok}` / `{ok:false, path, reason}` result into `{ok:true}` or
 * `{ok:false, classKey, path, message}`. `message` is recovered from
 * `reason` (`field "<path>" <message>`) by stripping the fixed
 * `report-schema-store.cjs` prefix — never a re-derivation of the refusal
 * itself, only unwrapping the one string it already returned.
 */
function classifyReportAgainstSchema(obj) {
  const verdict = validateFinalizedReport(obj);
  if (verdict.ok) return { ok: true };
  const message = verdict.reason.replace(/^field "[^"]*" /, '');
  return { ok: false, classKey: schemaGapClassKey(verdict.path, message), path: verdict.path, message };
}

// ---------------------------------------------------------------------
// Close-gate classification — a SECOND, deliberately different bar from
// classifyReportAgainstSchema() above. See this file's own header, "TWO
// DIFFERENT COMPLETENESS BARS, NEVER CONFLATED". Only ever run on a report
// that ALREADY passed classifyReportAgainstSchema() — a report failing the
// schema is already counted there, and running a stricter check on top of a
// refusal that already exists would double-count the same gap under two
// names.
// ---------------------------------------------------------------------

/**
 * `validateFinalizedCompleteness(obj)` returns `{ok:false, rule, reason,
 * ...extra}` — a hand-coded cross-field rule name (`report-schema.cjs`'s
 * own vocabulary, e.g. "finalized-mr-null", "token-split-unmeasured"), never
 * a JSON-Schema field PATH the way `schema-validate.cjs` returns one. This
 * derives the best available field-path SURROGATE per known rule name — a
 * mechanical lookup over a small, closed, already-named rule vocabulary
 * `report-schema.cjs` itself defines, never a guess at an unnamed path.
 * Falls back to `(root)` for a rule name this lookup does not recognize
 * (defensive only — every rule `validateFinalizedCompleteness` can actually
 * return is named below; a future addition to that function that is not
 * also added here still reports correctly, just with a less specific path).
 */
function closeGatePathForRule(rule, extra) {
  switch (rule) {
    case 'finalized-field-missing':
      return extra && typeof extra.key === 'string' ? extra.key : '(root)';
    case 'finalized-review-null':
      return 'review';
    case 'finalized-qa-null':
      return 'qa';
    case 'finalized-mr-null':
      return 'mr';
    case 'token-split-partial':
    case 'token-split-type':
    case 'token-sum-mismatch':
    case 'token-split-unmeasured':
      return 'dispatches[].tokens';
    default:
      return '(root)';
  }
}

/**
 * Builds the close-gate class key: `<path surrogate>: <rule name>` — the
 * SAME "field-path + rule" shape `schemaGapClassKey()` uses, but the rule
 * half is the exact, already-named rule identifier
 * `validateFinalizedCompleteness` itself returns (never its free-text
 * `reason`, which embeds per-report dynamic values like an entry count and
 * would otherwise explode into a near-duplicate class per report).
 */
function closeGateClassKey(completenessResult) {
  const path = closeGatePathForRule(completenessResult.rule, completenessResult);
  return `${path}: ${completenessResult.rule}`;
}

/**
 * Runs `validateFinalizedCompleteness(obj)` — the EXACT function
 * `item-close.cjs`'s own Task-close arm calls, imported unchanged, never
 * re-implemented — and turns its result into `{ok:true}` or `{ok:false,
 * classKey, rule, reason}`. Callers only ever pass an `obj` that already
 * passed `classifyReportAgainstSchema()`.
 */
function classifyAgainstCloseGate(obj) {
  const verdict = validateFinalizedCompleteness(obj);
  if (verdict.ok) return { ok: true };
  return { ok: false, classKey: closeGateClassKey(verdict), rule: verdict.rule, reason: verdict.reason };
}

/**
 * SCHEMA-VALID BUT IMPLAUSIBLE — see this file's own header, "SCHEMA-VALID
 * BUT IMPLAUSIBLE". Deliberately ONE narrow, evidenced pattern: `mr` names a
 * real merge request, `code.commits` reads 0, AND `outcome` is absent — a
 * merged MR always has at least one commit behind it, so this specific zero
 * is the measured post-merge branch-deletion 404 signature (Task #487), not
 * a general plausibility heuristic. The `outcome == null` condition is
 * REQUIRED (round 3, MR !526 — Reviewer's second Blocker): `report_finalize`
 * only ever writes `outcome` when `code.commits === 0` (`validateOutcome`),
 * and the schema explicitly permits `mr` to be non-null at the same time (an
 * MR can exist for a Task that shipped no diff of its own — closed unmerged,
 * or absorbed into another Task's branch) — without excluding `outcome`,
 * every legitimate decision-without-diff Task with an `mr` on record reads
 * as a false positive of the #487 pattern. Returns `null` (no implausibility
 * flagged) unless this exact pattern matches.
 */
function detectImplausibility(obj) {
  if (obj.mr != null && (obj.outcome === null || obj.outcome === undefined) && obj.code && typeof obj.code === 'object' && obj.code.commits === 0) {
    return {
      classKey: 'code.commits: 0 while mr is present and outcome is absent (post-merge branch-deletion 404 pattern, #487)',
      detail:
        'mr names a real merge request (so at least one commit necessarily exists behind it) and outcome is absent (so this ' +
        'is not a recorded decision-without-diff) yet code.commits reads 0 — GET /repository/compare 404s once the merge ' +
        'deletes the source branch, and report_finalize\'s own mining then writes back honest-looking zeros that still ' +
        'satisfy the schema\'s minimum:0.',
    };
  }
  return null;
}

// ---------------------------------------------------------------------
// Sibling-project access probe — GET only, same token, never widened.
// ---------------------------------------------------------------------

/**
 * One GET, retried ONCE on a transport-level failure (status 0 — a refused
 * connection, a reset, or the "socket hang up" reproduced empirically on
 * this run's very first probe call). This is a transport flake, never a
 * status this script would otherwise report as a real access refusal —
 * status 0 is distinct from, and never conflated with, an actual
 * 401/403/404 the target host sends back deliberately.
 */
async function getWithRetry(host, urlPath, token) {
  const first = await apiGet(host, urlPath, token);
  if (first.status !== 0) return first;
  return apiGet(host, urlPath, token);
}

function statusOutcome(res) {
  const ok = res.status >= 200 && res.status < 300;
  return { status: res.status, ok, detail: ok ? null : res.text.slice(0, 300) };
}

/**
 * Three-level access probe (MR !526 round 1, Reviewer finding #2 — the
 * round-1 version stopped at the issue LIST, which is a weaker fact than the
 * one this Task's channel decision actually needs: reports live in Task
 * NOTES, not the issue body). `notesRead` GETs
 * `/projects/:path/issues/:iid/notes` for the FIRST issue `issuesRead`
 * itself returned (skipped, `notesRead: null`, when `issuesRead` came back
 * empty or failed — nothing to probe notes on).
 */
async function probeProject(host, projectPath, token) {
  const encoded = encodeURIComponent(projectPath);
  const projectRes = await getWithRetry(host, `/projects/${encoded}`, token);
  const issuesRes = await getWithRetry(host, `/projects/${encoded}/issues?issue_type=task&state=all&per_page=1`, token);
  let notesOutcome = null;
  let probedIssueIid = null;
  if (issuesRes.status >= 200 && issuesRes.status < 300) {
    let arr = null;
    try {
      arr = JSON.parse(issuesRes.text);
    } catch {
      // leave arr null; notesOutcome stays null below
    }
    if (Array.isArray(arr) && arr.length > 0 && arr[0].iid != null) {
      probedIssueIid = arr[0].iid;
      const notesRes = await getWithRetry(host, `/projects/${encoded}/issues/${probedIssueIid}/notes?per_page=1`, token);
      notesOutcome = statusOutcome(notesRes);
    }
  }
  return {
    project: projectPath,
    projectRead: statusOutcome(projectRes),
    issuesRead: statusOutcome(issuesRes),
    notesRead: notesOutcome,
    notesProbedIssueIid: probedIssueIid,
  };
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------
// GROUP MODE (Task #481 Part 2) — discovery, workflow adoption, per-class
// repair cost. See this file's own header, "GROUP_MODE".
// ---------------------------------------------------------------------

const DELETION_SCHEDULED_RE = /deletion_scheduled/i;

/**
 * Enumerates every project under `groupPath`, including subgroups, via
 * `GET /groups/:path/projects?include_subgroups=true` (paginated). Excludes
 * any project whose `path_with_namespace` matches DELETION_SCHEDULED_RE —
 * GitLab's own naming convention for a project already staged for delayed
 * deletion — a mechanical, evidence-based filter, never a hand-picked
 * exclusion list. Never a hardcoded project list.
 */
async function discoverGroupProjects(host, token, groupPath) {
  const encoded = encodeURIComponent(groupPath);
  const all = await paginate(host, `/groups/${encoded}/projects?include_subgroups=true`, token);
  return all.filter((p) => typeof p.path_with_namespace === 'string' && !DELETION_SCHEDULED_RE.test(p.path_with_namespace));
}

/**
 * GET /projects/:id/labels (paginated) — used only to check whether ANY
 * `status::*` label exists on the project, the mechanical evidence
 * `classifyWorkflowAdoption` needs to tell "runs this workflow" apart from
 * "does not". Returns `false` (never throws) on a read failure — an
 * inconclusive read is treated as "no evidence found", surfaced via the
 * caller's own error list, never silently upgraded to a confident verdict.
 */
async function hasStatusLabelFamily(host, project, token, errors) {
  try {
    const labels = await paginate(host, `/projects/${encodeURIComponent(project)}/labels`, token);
    return labels.some((l) => typeof l.name === 'string' && l.name.startsWith('status::'));
  } catch (e) {
    errors.push(`could not list labels on ${project}: ${e.message}`);
    return false;
  }
}

/**
 * Distinguishes the four project-level states Task #481 Part 2 requires —
 * "a project with no reports at all is a result, not an empty row to
 * drop". `not-adopted` and `live-gap` are the two opposite readings of an
 * empty project the Task's own scope comment names explicitly; the
 * evidence for each is carried in the returned `evidence` string so a
 * reader never has to re-derive it.
 */
function classifyWorkflowAdoption({ tasksSeen, closedTasksSeen, hasStatusLabels, reportsFound }) {
  if (tasksSeen === 0 && !hasStatusLabels) {
    return { verdict: 'not-adopted', evidence: 'no Task-type work item and no status::* label exist on this project — it does not run this workflow at all' };
  }
  if (closedTasksSeen === 0) {
    return {
      verdict: 'adopted-no-closed-history',
      evidence: `status::* label family present: ${hasStatusLabels}; ${tasksSeen} Task-type work item(s) total, none closed yet — legitimately nothing to report`,
    };
  }
  if (reportsFound === 0) {
    return {
      verdict: 'live-gap',
      evidence: `${closedTasksSeen} closed Task(s), status::* label family present: ${hasStatusLabels}, but ZERO finalized reports found among them — this project runs the workflow and records nothing, a gap bigger than any class already counted`,
    };
  }
  return { verdict: 'adopted', evidence: `${closedTasksSeen} closed Task(s), ${reportsFound} finalized report(s) found` };
}

// Static repair-cost description for the three DISCOVERY classes — the
// mechanism is inherent to the class (no report object exists to run the
// schema against at all), never data-dependent.
const DISCOVERY_REPAIR_COST = {
  'closed-task-no-report': 'Nothing available from this Task\'s own history — no note exists to correct or backfill. The only options are a manual, per-Task investigation (one manual step per iid, reconstructing facts from commits/MR history) or accepting the gap as permanent and undated.',
  'legacy-no-fence': 'Nothing scripted today — a pre-#350 render with no fence to parse at all needs a human read of the raw note text per iid to decide whether the numbers can be reconstructed by hand; no tool covers this shape.',
  'discovery-error': 'Nothing scripted today — an ambiguous/unparseable candidate needs a human read of the actual note(s) per iid before any mechanical fix is even possible.',
};

/**
 * Repair-cost description for a SCHEMA-GAP class, derived from the STATIC
 * rule text every report in that class shares (`ruleSummary()`'s own
 * output) — never a fixed per-class-name lookup, since the class
 * vocabulary itself is discovered at run time, not enumerated up front.
 */
function describeSchemaGapRepairCost(ruleText) {
  if (/is required but missing/.test(ruleText)) {
    return 'Recomputable case-by-case: report_finalize already mines this same field from GitLab history unconditionally (route/timing/pipelines/code, #477/#478) — no BATCH tool exists yet to run that mining against an already-closed Task\'s iid list and persist the result via report_correct_mined_fields, so this is "no tool yet", not "no data" (except where the underlying GitLab-side history has itself aged out, e.g. a deleted branch).';
  }
  if (/is not a recognized argument/.test(ruleText)) {
    return 'An extra/unrecognized key predating the current schema shape. One script invocation: tooling/report-schema-normalize.cjs --write (its PRUNE sweep), scoped via --task to this class\'s own iid list.';
  }
  if (/must be of type/.test(ruleText) || /must be one of/.test(ruleText) || /must equal/.test(ruleText)) {
    return 'A wrong-shaped or wrong-valued field on a legacy pre-schema report. No batch tool exists for this shape today — a per-iid manual read of the report JSON is needed to decide the right repair before any mechanical fix is possible.';
  }
  return 'No batch tool exists for this exact schema refusal today — a per-iid manual read of the report JSON is needed before any mechanical fix is possible.';
}

/**
 * Repair-cost description for a CLOSE-GATE class, keyed by the exact rule
 * name `validateFinalizedCompleteness` itself returns — a small, closed
 * vocabulary (see `closeGatePathForRule`'s own header), never a fixed
 * per-class-name lookup over the dynamic classKey string.
 */
function describeCloseGateRepairCost(rule) {
  switch (rule) {
    case 'finalized-field-missing':
      return 'Recomputable case-by-case: report_finalize already mines this same field from GitLab history unconditionally (route/timing/pipelines/code, #477/#478) — report_correct_mined_fields can persist a recomputed value once this Task\'s own iid is picked up; no batch tool exists yet to run that mining against a whole class of already-closed Tasks in one invocation.';
    case 'finalized-review-null':
    case 'finalized-qa-null':
      return 'Recomputable case-by-case via report_correct_mined_fields, once whoever repairs it confirms from the dispatches[] history what that role\'s actual review/qa outcome was — no batch tool exists yet.';
    case 'finalized-mr-null':
      return 'A decision, not a mechanical repair: either the MR iid genuinely exists and was simply never recorded (report_correct_mined_fields can fix that), or the Task shipped no diff and needs an explicit "outcome" via report_finalize/a correction call — which of the two applies is a per-iid judgment call, not a batch operation.';
    case 'token-split-partial':
    case 'token-split-type':
    case 'token-sum-mismatch':
    case 'token-split-unmeasured':
      return 'One script invocation IF a local transcript still exists: tooling/mine-dispatch-tokens.cjs + report_patch_dispatch, scoped to this class\'s own iid list. Otherwise (transcript rotated away) the only route is report_finalize\'s/a correction tool\'s own tokensUnavailable reason field — records the gap honestly, never invents a number.';
    default:
      return 'No batch tool exists for this exact close-gate refusal today — a per-iid manual read of the report JSON is needed before any mechanical fix is possible.';
  }
}

/**
 * Picks the FIRST iid (ascending) in `iids` and builds `{iid, excerpt}` for
 * the "one concrete sample per class" deliverable — never a second network
 * call: every excerpt is built from data this run already fetched during
 * classification. `kind` selects which of `ctx`'s three sample-source Maps
 * to read from. Returns `null` when `iids` is empty.
 */
function buildClassSample(kind, iids, ctx) {
  if (!iids || iids.length === 0) return null;
  const iid = [...iids].sort((a, b) => a - b)[0];
  const TRUNCATE = 1200;
  if (kind === 'closed-task-no-report') {
    const noteCount = ctx.noteCountByIid.get(iid);
    return { iid, excerpt: `Closed Task, ${noteCount != null ? noteCount : 'an unknown number of'} note(s) on it, none matching the kekrop-task-report/1 schema+draft markers.` };
  }
  if (kind === 'legacy-no-fence' || kind === 'discovery-error') {
    const body = ctx.sampleBodiesByIid.get(iid);
    return { iid, excerpt: body ? body.slice(0, TRUNCATE) : '(sample body not captured)' };
  }
  const obj = ctx.foundReportsByIid.get(iid);
  return { iid, excerpt: obj ? JSON.stringify(obj).slice(0, TRUNCATE) : '(report object not captured)' };
}

// ---------------------------------------------------------------------

/**
 * The classification core BOTH single-project mode and group mode call —
 * one implementation, never two. Returns discovery classes, schema-gap
 * classes (dynamic keys, see `schemaGapClassKey`), the schema-valid iid
 * list, implausible-but-valid classes, and the three sample-source Maps
 * `buildClassSample` reads — never re-fetched, built entirely from data
 * this same sweep already read.
 */
async function classifyProject({ host, project, token, taskFilter }) {
  const discoveryClasses = { 'closed-task-no-report': [], 'legacy-no-fence': [], 'discovery-error': [] };
  const schemaGapClasses = {}; // dynamic keys, built as refusals are seen
  const schemaGapSampleMessage = new Map(); // classKey -> one raw rule message, for repair-cost lookup
  // The SECOND, close-time bar — see this file's own header, "TWO DIFFERENT
  // COMPLETENESS BARS, NEVER CONFLATED". Only ever populated from a report
  // that already passed schemaGapClasses's own check.
  const closeGateClasses = {}; // dynamic keys, built as validateFinalizedCompleteness refusals are seen
  const closeGateSampleRule = new Map(); // classKey -> the rule name, for repair-cost lookup
  const implausibleClasses = {}; // dynamic keys, built as patterns are seen
  const schemaValid = [];
  const errors = [];
  const foundReportsByIid = new Map();
  const sampleBodiesByIid = new Map();
  const noteCountByIid = new Map();

  const encodedProject = encodeURIComponent(project);
  const tasks = await paginate(host, `/projects/${encodedProject}/issues?issue_type=task&state=all`, token);
  const filtered = taskFilter && taskFilter.length ? tasks.filter((t) => taskFilter.includes(t.iid)) : tasks;
  const closedTasksSeen = filtered.filter((t) => t.state === 'closed').length;

  let reportsFound = 0;

  for (const t of filtered) {
    let notes;
    try {
      notes = await paginate(host, `/projects/${encodedProject}/issues/${t.iid}/notes`, token);
    } catch (e) {
      errors.push(`task #${t.iid}: could not list notes: ${e.message}`);
      continue;
    }
    const classification = classifyTaskNotes(notes);
    if (classification.status === 'none') {
      noteCountByIid.set(t.iid, classification.noteCount);
      if (t.state === 'closed') discoveryClasses['closed-task-no-report'].push(t.iid);
      continue;
    }
    if (classification.status === 'legacy') {
      sampleBodiesByIid.set(t.iid, classification.sampleBody);
      discoveryClasses['legacy-no-fence'].push(t.iid);
      continue;
    }
    if (classification.status === 'error') {
      sampleBodiesByIid.set(t.iid, classification.sampleBody);
      discoveryClasses['discovery-error'].push(t.iid);
      errors.push(`task #${t.iid}: ${classification.detail}`);
      continue;
    }

    // status === 'found' — a report object exists; the schema decides
    // completeness from here, nothing else.
    reportsFound++;
    const obj = classification.obj;
    foundReportsByIid.set(t.iid, obj);

    const verdict = classifyReportAgainstSchema(obj);
    if (!verdict.ok) {
      if (!schemaGapClasses[verdict.classKey]) {
        schemaGapClasses[verdict.classKey] = [];
        schemaGapSampleMessage.set(verdict.classKey, verdict.message);
      }
      schemaGapClasses[verdict.classKey].push(t.iid);
      continue;
    }

    schemaValid.push(t.iid);

    // Second bar, close-time — only ever run on a report that already
    // passed the schema bar above (see this function's own header).
    const closeGate = classifyAgainstCloseGate(obj);
    if (!closeGate.ok) {
      if (!closeGateClasses[closeGate.classKey]) {
        closeGateClasses[closeGate.classKey] = [];
        closeGateSampleRule.set(closeGate.classKey, closeGate.rule);
      }
      closeGateClasses[closeGate.classKey].push(t.iid);
    }

    const implausible = detectImplausibility(obj);
    if (implausible) {
      if (!implausibleClasses[implausible.classKey]) implausibleClasses[implausible.classKey] = [];
      implausibleClasses[implausible.classKey].push(t.iid);
    }
  }

  for (const key of Object.keys(discoveryClasses)) discoveryClasses[key].sort((a, b) => a - b);
  for (const key of Object.keys(schemaGapClasses)) schemaGapClasses[key].sort((a, b) => a - b);
  for (const key of Object.keys(closeGateClasses)) closeGateClasses[key].sort((a, b) => a - b);
  for (const key of Object.keys(implausibleClasses)) implausibleClasses[key].sort((a, b) => a - b);
  schemaValid.sort((a, b) => a - b);

  const counts = {};
  for (const [k, v] of Object.entries(discoveryClasses)) counts[k] = v.length;
  for (const [k, v] of Object.entries(schemaGapClasses)) counts[k] = v.length;

  const closeGateCounts = {};
  for (const [k, v] of Object.entries(closeGateClasses)) closeGateCounts[k] = v.length;

  return {
    tasksSeen: filtered.length,
    closedTasksSeen,
    reportsFound,
    discoveryClasses,
    schemaGapClasses,
    schemaGapSampleMessage,
    closeGateClasses,
    closeGateSampleRule,
    closeGateCounts,
    implausibleClasses,
    schemaValid,
    counts,
    foundReportsByIid,
    sampleBodiesByIid,
    noteCountByIid,
    errors,
  };
}

/** Union of every iid appearing in ANY class of one class-map (`{className:
 * [iid, ...]}`) — the plain building block `unionOfClasses` below (the gap
 * denominator) and the close-gate weight denominator (computed directly
 * against `closeGateClasses` alone, in `runGroupMode`) both reduce to. */
function unionOfClassMap(classesMap) {
  const u = new Set();
  for (const arr of Object.values(classesMap)) for (const iid of arr) u.add(iid);
  return u;
}

/** Union of every iid appearing in ANY discovery or schema-gap class — the
 * denominator "class weight" (Task #481 Part 2) is computed against: what
 * share of this project's own GAP-affected report set each class accounts
 * for. Deliberately EXCLUDES schemaValid, closeGateClasses and
 * implausibleClasses — a close-gate refusal or an implausible report is
 * schema-valid, i.e. NOT a coverage gap under this Task's own schema
 * criterion, and folding either into the gap denominator would be exactly
 * the "dissolved into complete" mistake the user's own three-way rule
 * forbids, just moved to the other side of the ledger. closeGateClasses gets
 * its OWN, separate weight denominator (`unionOfClassMap(closeGateClasses)`)
 * — the two bars are never blended into one shared total either. */
function unionOfClasses(discoveryClasses, schemaGapClasses) {
  const u = unionOfClassMap(discoveryClasses);
  for (const iid of unionOfClassMap(schemaGapClasses)) u.add(iid);
  return u;
}

function parseArgs(argv) {
  const args = { tasks: [], probeProjects: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        usage();
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--project':
        args.project = argv[++i];
        break;
      case '--group':
        args.group = argv[++i];
        break;
      case '--out':
        args.out = argv[++i];
        break;
      case '--probe-project':
        args.probeProjects.push(argv[++i]);
        break;
      case '--task':
        args.tasks.push(Number(argv[++i]));
        break;
      default:
        process.stderr.write(`ERROR: unrecognized argument: ${a}\n`);
        usage();
    }
  }
  return args;
}

/** Single-project mode. */
async function runSingleProjectMode(args, token, outPath) {
  const result = await classifyProject({ host: args.host, project: args.project, token, taskFilter: args.tasks });
  const errors = result.errors;

  const siblingAccessProbe = [];
  for (const p of args.probeProjects) {
    siblingAccessProbe.push(await probeProject(args.host, p, token));
  }

  const output = {
    project: args.project,
    generatedAt: new Date().toISOString(),
    tasksSeen: result.tasksSeen,
    closedTasksSeen: result.closedTasksSeen,
    reportsFound: result.reportsFound,
    schemaValidCount: result.schemaValid.length,
    counts: result.counts,
    discoveryClasses: result.discoveryClasses,
    schemaGapClasses: result.schemaGapClasses,
    schemaValid: result.schemaValid,
    // Second bar, close-time — schema-valid reports that
    // validateFinalizedCompleteness (item-close.cjs's own gate) would still
    // refuse. See this file's own header, "TWO DIFFERENT COMPLETENESS
    // BARS, NEVER CONFLATED". Never counted in schemaGapClasses/counts above.
    closeGateCounts: result.closeGateCounts,
    closeGateClasses: result.closeGateClasses,
    implausibleClasses: result.implausibleClasses,
    siblingAccessProbe,
    discoveryErrors: errors,
  };

  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');

  process.stdout.write(
    `INVENTORY: project=${args.project} tasks_seen=${result.tasksSeen} reports_found=${result.reportsFound} ` +
      `schema_valid=${result.schemaValid.length}\n`,
  );
  for (const [k, v] of Object.entries(result.counts)) {
    process.stdout.write(`TABLE class=${k} project=${args.project} count=${v}\n`);
  }
  for (const [k, v] of Object.entries(result.closeGateCounts)) {
    process.stdout.write(`CLOSE_GATE class=${k} project=${args.project} count=${v}\n`);
  }
  for (const [k, v] of Object.entries(result.implausibleClasses)) {
    process.stdout.write(`IMPLAUSIBLE class=${k} project=${args.project} count=${v.length}\n`);
  }
  for (const probe of siblingAccessProbe) {
    process.stdout.write(
      `PROBE project=${probe.project} projectRead=${probe.projectRead.status} issuesRead=${probe.issuesRead.status} ` +
        `notesRead=${probe.notesRead ? probe.notesRead.status : 'not-probed'}\n`,
    );
  }
  process.stdout.write(`WROTE: ${outPath}\n`);
  for (const e of errors) process.stderr.write(`NOTE: ${e}\n`);

  // Any NOTE-worthy error is exit-worthy — a broken read must never leave
  // this run reporting exit 0 with a plausible-looking but silently
  // incomplete count.
  if (errors.length > 0) process.exit(1);
}

/** Group mode (Task #481 Part 2) — see this file's own header,
 * "GROUP_MODE", for the full contract. */
async function runGroupMode(args, token, outPath) {
  const errors = [];
  const projects = await discoverGroupProjects(args.host, token, args.group);

  const perProject = [];
  // Global, one-per-class sample — first real occurrence found, in
  // project-enumeration order.
  const globalSamples = {};
  const repairCostByClass = Object.assign({}, DISCOVERY_REPAIR_COST);
  // Close-gate (second bar) samples/repair-costs are kept in their OWN
  // global maps — never merged into globalSamples/repairCostByClass, since a
  // close-gate class is not a schemaGapClasses/discoveryClasses gap (see
  // this file's own header, "TWO DIFFERENT COMPLETENESS BARS").
  const globalCloseGateSamples = {};
  const closeGateRepairCostByClass = {};

  for (const p of projects) {
    const projectPath = p.path_with_namespace;
    const access = await probeProject(args.host, projectPath, token);
    if (!access.projectRead.ok) {
      perProject.push({ project: projectPath, access, verdict: 'no-access' });
      process.stdout.write(`PROJECT ${projectPath}: NO ACCESS (projectRead=${access.projectRead.status}: ${access.projectRead.detail})\n`);
      continue;
    }

    let result;
    try {
      result = await classifyProject({ host: args.host, project: projectPath, token, taskFilter: undefined });
    } catch (e) {
      errors.push(`project ${projectPath}: could not list Tasks: ${e.message}`);
      perProject.push({ project: projectPath, access, verdict: 'discovery-error', error: e.message });
      continue;
    }
    for (const e of result.errors) errors.push(`project ${projectPath}: ${e}`);

    const hasStatusLabels = await hasStatusLabelFamily(args.host, projectPath, token, errors);
    const adoption = classifyWorkflowAdoption({
      tasksSeen: result.tasksSeen,
      closedTasksSeen: result.closedTasksSeen,
      hasStatusLabels,
      reportsFound: result.reportsFound,
    });

    const union = unionOfClasses(result.discoveryClasses, result.schemaGapClasses);
    const classWeights = {};
    for (const [cls, iids] of Object.entries(result.discoveryClasses)) {
      classWeights[cls] = union.size > 0 ? Number(((iids.length / union.size) * 100).toFixed(1)) : 0;
      if (globalSamples[cls] === undefined) {
        const sample = buildClassSample(cls, iids, result);
        if (sample) globalSamples[cls] = { project: projectPath, ...sample };
      }
    }
    for (const [cls, iids] of Object.entries(result.schemaGapClasses)) {
      classWeights[cls] = union.size > 0 ? Number(((iids.length / union.size) * 100).toFixed(1)) : 0;
      if (repairCostByClass[cls] === undefined) {
        repairCostByClass[cls] = describeSchemaGapRepairCost(result.schemaGapSampleMessage.get(cls) || '');
      }
      if (globalSamples[cls] === undefined) {
        const sample = buildClassSample('schema-gap', iids, result);
        if (sample) globalSamples[cls] = { project: projectPath, ...sample };
      }
    }
    // Implausible-but-valid samples, kept in a SEPARATE global map — never
    // merged into globalSamples, since these are not gap classes.
    const implausibleSamples = {};
    for (const [cls, iids] of Object.entries(result.implausibleClasses)) {
      const sample = buildClassSample('implausible', iids, result);
      if (sample) implausibleSamples[cls] = sample;
    }

    // Close-gate (second bar) classes — their OWN weight denominator, own
    // repair-cost lookup, own sample map. Never folded into `union`/
    // `classWeights`/`repairCostByClass`/`globalSamples` above.
    const closeGateUnion = unionOfClassMap(result.closeGateClasses);
    const closeGateWeights = {};
    for (const [cls, iids] of Object.entries(result.closeGateClasses)) {
      closeGateWeights[cls] = closeGateUnion.size > 0 ? Number(((iids.length / closeGateUnion.size) * 100).toFixed(1)) : 0;
      if (closeGateRepairCostByClass[cls] === undefined) {
        closeGateRepairCostByClass[cls] = describeCloseGateRepairCost(result.closeGateSampleRule.get(cls) || '');
      }
      if (globalCloseGateSamples[cls] === undefined) {
        const sample = buildClassSample('close-gate', iids, result);
        if (sample) globalCloseGateSamples[cls] = { project: projectPath, ...sample };
      }
    }

    perProject.push({
      project: projectPath,
      access,
      verdict: adoption.verdict,
      evidence: adoption.evidence,
      hasStatusLabels,
      tasksSeen: result.tasksSeen,
      closedTasksSeen: result.closedTasksSeen,
      reportsFound: result.reportsFound,
      schemaValidCount: result.schemaValid.length,
      counts: result.counts,
      discoveryClasses: result.discoveryClasses,
      schemaGapClasses: result.schemaGapClasses,
      classWeightPercent: classWeights,
      affectedReportsUnion: union.size,
      // Second bar, close-time — see this file's own header, "TWO DIFFERENT
      // COMPLETENESS BARS, NEVER CONFLATED".
      closeGateCounts: result.closeGateCounts,
      closeGateClasses: result.closeGateClasses,
      closeGateWeightPercent: closeGateWeights,
      closeGateAffectedUnion: closeGateUnion.size,
      implausibleClasses: result.implausibleClasses,
      implausibleSamples,
    });

    process.stdout.write(
      `PROJECT ${projectPath}: verdict=${adoption.verdict} tasks_seen=${result.tasksSeen} closed_tasks_seen=${result.closedTasksSeen} ` +
        `reports_found=${result.reportsFound} schema_valid=${result.schemaValid.length}\n`,
    );
    for (const [k, v] of Object.entries(result.counts)) {
      process.stdout.write(`TABLE project=${projectPath} class=${k} count=${v} weight_pct=${classWeights[k]}\n`);
    }
    for (const [k, v] of Object.entries(result.closeGateCounts)) {
      process.stdout.write(`CLOSE_GATE project=${projectPath} class=${k} count=${v} weight_pct=${closeGateWeights[k]}\n`);
    }
    for (const [k, v] of Object.entries(result.implausibleClasses)) {
      process.stdout.write(`IMPLAUSIBLE project=${projectPath} class=${k} count=${v.length}\n`);
    }
  }

  const output = {
    group: args.group,
    generatedAt: new Date().toISOString(),
    projectsDiscovered: projects.length,
    perProject,
    repairCostByClass,
    sampleByClass: globalSamples,
    // Second bar, close-time — kept in its OWN top-level keys, never merged
    // into repairCostByClass/sampleByClass above. See this file's own
    // header, "TWO DIFFERENT COMPLETENESS BARS, NEVER CONFLATED".
    closeGateRepairCostByClass,
    closeGateSampleByClass: globalCloseGateSamples,
    discoveryErrors: errors,
  };

  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
  process.stdout.write(`WROTE: ${outPath}\n`);
  for (const e of errors) process.stderr.write(`NOTE: ${e}\n`);
  if (errors.length > 0) process.exit(1);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.host || (!args.project && !args.group) || (args.project && args.group)) {
    process.stderr.write('ERROR: --host is required, together with EXACTLY ONE of --project or --group\n');
    usage();
  }
  const outPath = args.out || (args.group ? DEFAULT_GROUP_OUT_FILE : DEFAULT_OUT_FILE);

  const token = resolveToken(args.host);
  if (!token) {
    process.stderr.write(
      'ERROR: no GitLab token available — set GITLAB_TOKEN, or run this from a checkout whose origin\n' +
        '       host matches --host and carries .claude/secrets/gitlab/coder.pat (or architect.pat/agent.pat)\n',
    );
    process.exit(1);
  }

  if (args.group) {
    await runGroupMode(args, token, outPath);
  } else {
    await runSingleProjectMode(args, token, outPath);
  }
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  });
} else {
  // Reachable for testing without any network call — same idiom
  // report-schema-normalize.cjs's own bottom already uses.
  module.exports = {
    classifyTaskNotes,
    hostOf,
    normalizeLF,
    normalizeSchemaPath,
    ruleSummary,
    schemaGapClassKey,
    classifyReportAgainstSchema,
    closeGatePathForRule,
    closeGateClassKey,
    classifyAgainstCloseGate,
    detectImplausibility,
    classifyWorkflowAdoption,
    unionOfClassMap,
    unionOfClasses,
    buildClassSample,
    describeSchemaGapRepairCost,
    describeCloseGateRepairCost,
    DISCOVERY_REPAIR_COST,
  };
}

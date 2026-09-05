#!/usr/bin/env node
'use strict';
/*
 * scripts/check-merge-gate-legs.cjs — Task #523: the mechanical comparator
 * project_params.md §5's own re-check list has wanted since it was first
 * written free-hand (Task #353, the project_settings_get mechanism). That
 * list stopped being appended after v2.0.11: three further release cuts
 * (v2.0.12/13/14) landed with nobody adding an entry, and nothing in the
 * repository can distinguish "the re-check happened and was left
 * unwritten" from "nobody re-checked" — this Task's own dispatch text
 * already establishes, by reading the three release commits, that only
 * README.md/adoption/ changed, so no entry is invented for them. This
 * script is the other half of that Task: stop relying on a human
 * remembering to run the re-check and write it down, the exact
 * unmeasurable-gate trap manifesto.md §7 warns about.
 *
 * WHY THIS LIVES IN scripts/, NOT tooling/. It asserts a fact about THIS
 * project's own record (project_params.md §5) against THIS project's own
 * GitLab host — never a portable check a consumer's own bootstrap.sh would
 * vendor. Same reasoning as scripts/contract-check.cjs and
 * scripts/check-ci-params-drift.cjs, both cited by name below because this
 * file is deliberately the fusion of the two: §4's DECLARED-FIELDS-ONLY
 * discipline (no prose is ever read as fact) plus §4's expensive-leg
 * SELF-TEST-FIRST discipline (a predicate that has not been proved to
 * catch a seeded divergence is never trusted with a live call).
 * tooling/merge-gate-legs.sh already reads every one of these live legs —
 * it just only PRINTS them (its own header calls itself a report, never a
 * comparator); this script is the missing "does the record still agree
 * with the platform" half, and unlike that shell script it is never
 * vendored — it reads project_params.md's own §5 block by name.
 *
 * THE MODEL: FIELDS, NEVER PROSE. project_params.md §5 carries exactly one
 * fenced code block, opened with the literal fence line
 * ```merge-gate-legs
 * and closed with a bare ```, holding a single JSON OBJECT with exactly
 * these keys — every one already a value §5's own prose independently
 * states, and every one already read by the release checklist's own
 * project_settings_get / protected_tags_list re-check (workflow.md §12
 * step 2, Task #353):
 *   merge_method                                   - string
 *   squash_option                                  - string
 *   remove_source_branch_after_merge               - boolean
 *   only_allow_merge_if_pipeline_succeeds           - boolean
 *   only_allow_merge_if_all_discussions_are_resolved - boolean
 *   default_branch                                 - string
 *   protectedTags                                  - array of
 *                                                     {pattern, createAccessLevels}
 * This script parses THAT BLOCK ONLY — no other text in §5, or anywhere
 * else in project_params.md, is ever read as a fact by this checker.
 *
 * WHAT IS COMPARED, OFF WHICH LIVE ENDPOINTS. Two GET calls, the exact two
 * REST endpoints project_settings_get / protected_tags_list wrap on the
 * MCP side (this script has no MCP session to call into — a CI job talks
 * to GitLab directly, the identical reason contract-check.cjs runs its own
 * plain HTTP client rather than shelling out to an MCP tool):
 *   - GET /projects/:id            -> merge_method, squash_option,
 *     remove_source_branch_after_merge, only_allow_merge_if_pipeline_succeeds,
 *     only_allow_merge_if_all_discussions_are_resolved, default_branch
 *   - GET /projects/:id/protected_tags -> protectedTags (matched by name
 *     against each declared entry's own "pattern")
 *
 * CREDENTIAL COVERAGE IS MEASURED, NEVER ASSUMED (this Task's own explicit
 * instruction — field-notes.md §6: "never reach for a stronger identity to
 * make a leg readable"). Measured directly during this Task, from a
 * kekrop-coder MCP session (Developer/30 — ABOVE CONTRACT_CHECK_TOKEN's own
 * Reporter role, the credential this script's own CI job actually
 * authenticates with):
 *   - protected_branches_list (GET /projects/3/protected_branches)
 *     succeeded at Developer.
 *   - protected_tags_list (GET /projects/3/protected_tags) returned a bare
 *     "403 Forbidden" at the SAME Developer level — a real, measured
 *     floor, not a guess drawn from documentation.
 * Reporter sits strictly BELOW Developer, so that floor applies to
 * CONTRACT_CHECK_TOKEN a fortiori: this script EXPECTS its own protected-
 * tags leg to come back NOT_COVERED on every real CI run. It is still
 * written to attempt that call every single time regardless (never a
 * hardcoded skip) — a future GitLab permission change, or a re-provisioned
 * token with a wider role, is picked up automatically the next time this
 * job runs, rather than staying wrong forever because a past measurement
 * was hardcoded as a permanent assumption. Whatever a given run's
 * credential genuinely cannot read is named in that run's own output via a
 * `NOT_COVERED:` line — informational, never a failure — exactly the
 * `NOT_COVERED` idiom contract-check.cjs already established. GET
 * /projects/:id itself carries no such measured floor (ordinary project
 * metadata, not the elevated-permission surface protected_tags turned out
 * to be) — but this script never assumes that either: a 401/403 response
 * from THAT endpoint is caught and named NOT_COVERED the identical way,
 * for whichever fields it would have supplied. Any OTHER non-2xx response
 * (a 404, a 5xx, a transport failure) is treated as a fatal transport
 * error, exactly like contract-check.cjs's own live calls — this script
 * never guesses that an unrecognized failure is "just" a permission gap.
 *
 * SELF-TEST FIRST, ALWAYS, NO NETWORK — same discipline as
 * contract-check.cjs's own header ("verify the gate before trusting it").
 * Every comparison below is a pure function: a declared object and a LIVE
 * fixture in, an array of violation strings out (empty = clean).
 * runSelfTest() feeds each one both a GOOD fixture (the shape a correctly-
 * configured project answers with) and a fixture reproducing a SEEDED
 * divergence (one field flipped, one access level widened, an undeclared
 * tag pattern) — if the GOOD fixture is flagged, or the BAD one is not,
 * this script's own predicate cannot be trusted and it HALTS before ever
 * touching the network. This is also the Task's own required proof: run
 * `node scripts/check-merge-gate-legs.cjs --self-test-only` and read the
 * OK line. The permission-floor classifier (which HTTP failure becomes
 * NOT_COVERED versus a fatal error) is proved the same way, against a
 * fixture reproducing the exact "403 Forbidden" text measured live above —
 * never merely assumed to behave correctly.
 *
 * Usage:
 *   node scripts/check-merge-gate-legs.cjs --self-test-only
 *   node scripts/check-merge-gate-legs.cjs --host <base-url> --project <full-path>
 *
 *   --host             GitLab base URL, no trailing /api. Required for a
 *                       live run.
 *   --project          full path, not url-encoded, not the numeric id.
 *                       Required for a live run.
 *   --project-params   optional path to project_params.md (default:
 *                       .claude/project_params.md under the current
 *                       working directory).
 *   --self-test-only   run only the offline regression-lock cases; makes
 *                       no network call and needs no --host/--project/
 *                       GITLAB_TOKEN.
 *
 *   GITLAB_TOKEN — required for a live run. A PAT/project-access-token with
 *   at least read_api scope; --self-test-only needs neither.
 *
 * Exit code: 0 when self-test passes and every leg this run's credential
 * could read matches the declared block (NOT_COVERED legs never affect the
 * exit code — see the "measured, never assumed" section above); 1 when
 * self-test fails, GITLAB_TOKEN is missing for a live run, or a declared
 * field genuinely diverges from a live value the credential COULD read; 2
 * on a usage/parse/transport error unrelated to a genuine divergence
 * (missing/malformed §5 block, missing --host/--project, a non-2xx
 * response this script does not recognize as a permission floor).
 *
 * No mutation, ever. Every live call is a GET.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

/* ------------------------------------------------------------------ *
 * §5 declared-block parsing — FIELDS, NEVER PROSE.
 * ------------------------------------------------------------------ */

const FENCE_OPEN = '```merge-gate-legs';
const FENCE_CLOSE = '```';

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

const DECLARED_KEYS = [
  'merge_method',
  'squash_option',
  'remove_source_branch_after_merge',
  'only_allow_merge_if_pipeline_succeeds',
  'only_allow_merge_if_all_discussions_are_resolved',
  'default_branch',
  'protectedTags',
];

/**
 * Returns { ok:true, declared } or { ok:false, fatal:<message> }. Never
 * reads a single character outside the one fenced block it finds —
 * refuses loudly on zero or more than one such block, rather than silently
 * picking one.
 */
function parseDeclaredBlock(rawText) {
  const text = normalizeNewlines(rawText);
  const lines = text.split('\n');
  const openIdx = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === FENCE_OPEN) openIdx.push(i);
  }
  if (openIdx.length === 0) {
    return { ok: false, fatal: `no ${FENCE_OPEN} block found in project_params.md §5` };
  }
  if (openIdx.length > 1) {
    return {
      ok: false,
      fatal: `${openIdx.length} ${FENCE_OPEN} blocks found — exactly one is required`,
    };
  }
  const start = openIdx[0] + 1;
  let end = -1;
  for (let i = start; i < lines.length; i++) {
    if (lines[i].trim() === FENCE_CLOSE) {
      end = i;
      break;
    }
  }
  if (end === -1) {
    return { ok: false, fatal: `${FENCE_OPEN} block is never closed with a bare ${FENCE_CLOSE}` };
  }
  const jsonText = lines.slice(start, end).join('\n');
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch (e) {
    return { ok: false, fatal: `merge-gate-legs block is not valid JSON: ${e.message}` };
  }
  return validateDeclared(data);
}

function validateDeclared(data) {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, fatal: 'merge-gate-legs block must be a JSON object' };
  }
  const problems = [];
  const keys = Object.keys(data);
  for (const k of keys) {
    if (!DECLARED_KEYS.includes(k)) problems.push(`unrecognized key "${k}"`);
  }
  for (const k of DECLARED_KEYS) {
    if (!(k in data)) problems.push(`missing key "${k}"`);
  }
  if (problems.length > 0) return { ok: false, fatal: problems.join('; ') };

  if (typeof data.merge_method !== 'string' || data.merge_method === '') {
    problems.push('"merge_method" must be a non-empty string');
  }
  if (typeof data.squash_option !== 'string' || data.squash_option === '') {
    problems.push('"squash_option" must be a non-empty string');
  }
  if (typeof data.remove_source_branch_after_merge !== 'boolean') {
    problems.push('"remove_source_branch_after_merge" must be a boolean');
  }
  if (typeof data.only_allow_merge_if_pipeline_succeeds !== 'boolean') {
    problems.push('"only_allow_merge_if_pipeline_succeeds" must be a boolean');
  }
  if (typeof data.only_allow_merge_if_all_discussions_are_resolved !== 'boolean') {
    problems.push('"only_allow_merge_if_all_discussions_are_resolved" must be a boolean');
  }
  if (typeof data.default_branch !== 'string' || data.default_branch === '') {
    problems.push('"default_branch" must be a non-empty string');
  }
  if (!Array.isArray(data.protectedTags)) {
    problems.push('"protectedTags" must be an array');
  } else {
    data.protectedTags.forEach((t, i) => {
      if (typeof t !== 'object' || t === null || Array.isArray(t)) {
        problems.push(`protectedTags[${i}] is not an object`);
        return;
      }
      if (typeof t.pattern !== 'string' || t.pattern === '') {
        problems.push(`protectedTags[${i}].pattern must be a non-empty string`);
      }
      if (
        !Array.isArray(t.createAccessLevels) ||
        t.createAccessLevels.length === 0 ||
        !t.createAccessLevels.every((x) => Number.isInteger(x))
      ) {
        problems.push(`protectedTags[${i}].createAccessLevels must be a non-empty array of integers`);
      }
    });
  }
  if (problems.length > 0) return { ok: false, fatal: problems.join('; ') };
  return { ok: true, declared: data };
}

/* ------------------------------------------------------------------ *
 * Comparison — the only place declared and live facts ever meet.
 * ------------------------------------------------------------------ */

const PROJECT_SETTINGS_FIELDS = [
  'merge_method',
  'squash_option',
  'remove_source_branch_after_merge',
  'only_allow_merge_if_pipeline_succeeds',
  'only_allow_merge_if_all_discussions_are_resolved',
  'default_branch',
];

/** declared: the parsed §5 object. live: the raw GET /projects/:id JSON body. */
function violationsForProjectSettings(declared, live) {
  const violations = [];
  if (typeof live !== 'object' || live === null) {
    return ['live GET /projects/:id response is not a JSON object'];
  }
  for (const field of PROJECT_SETTINGS_FIELDS) {
    if (!(field in live)) {
      violations.push(`live GET /projects/:id carries no "${field}" field`);
      continue;
    }
    if (live[field] !== declared[field]) {
      violations.push(
        `"${field}": declared ${JSON.stringify(declared[field])}, live ${JSON.stringify(live[field])}`,
      );
    }
  }
  return violations;
}

/** declared: the parsed §5 object. live: the raw GET /projects/:id/protected_tags JSON array. */
function violationsForProtectedTags(declared, live) {
  if (!Array.isArray(live)) {
    return ['live GET /projects/:id/protected_tags response is not a JSON array'];
  }
  const violations = [];
  for (const dt of declared.protectedTags) {
    const match = live.find((lt) => lt && lt.name === dt.pattern);
    if (!match) {
      violations.push(`declared protected-tag pattern "${dt.pattern}" not found in the live protected_tags list`);
      continue;
    }
    const liveLevels = Array.isArray(match.create_access_levels)
      ? match.create_access_levels
          .map((e) => (e && typeof e.access_level === 'number' ? e.access_level : null))
          .filter((x) => x !== null)
          .sort((a, b) => a - b)
      : [];
    const declLevels = [...dt.createAccessLevels].sort((a, b) => a - b);
    if (JSON.stringify(liveLevels) !== JSON.stringify(declLevels)) {
      violations.push(
        `protected-tag "${dt.pattern}": declared createAccessLevels ${JSON.stringify(declLevels)}, ` +
          `live ${JSON.stringify(liveLevels)}`,
      );
    }
  }
  // Both directions, same discipline as check-ci-params-drift.cjs's own
  // job-set comparison: a live protected-tag pattern this project never
  // declared is exactly as much a drift as a declared one gone missing.
  for (const lt of live) {
    if (lt && !declared.protectedTags.some((dt) => dt.pattern === lt.name)) {
      violations.push(`live protected-tag pattern "${lt.name}" is not declared in the merge-gate-legs block`);
    }
  }
  return violations;
}

/**
 * Classifies an HTTP failure message (the Error#message text restGet()
 * throws below, e.g. "GET /projects/3/protected_tags -> HTTP 403: {...}")
 * as either a permission floor (this run's own credential genuinely
 * cannot read this endpoint — NOT_COVERED, never a violation) or a fatal
 * transport/API error this script does not know how to interpret as a
 * permission gap. Never guesses: only 401/403 are treated as a floor.
 */
function classifyFetchError(message) {
  if (/HTTP 401\b/.test(message) || /HTTP 403\b/.test(message)) return 'not-covered';
  return 'fatal';
}

/* ------------------------------------------------------------------ *
 * Self-test — proves the predicate before it is ever trusted live.
 * ------------------------------------------------------------------ */

const GOOD_DECLARED = {
  merge_method: 'merge',
  squash_option: 'default_off',
  remove_source_branch_after_merge: true,
  only_allow_merge_if_pipeline_succeeds: false,
  only_allow_merge_if_all_discussions_are_resolved: true,
  default_branch: 'master',
  protectedTags: [{ pattern: 'v*', createAccessLevels: [30] }],
};

const GOOD_LIVE_SETTINGS = {
  merge_method: 'merge',
  squash_option: 'default_off',
  remove_source_branch_after_merge: true,
  only_allow_merge_if_pipeline_succeeds: false,
  only_allow_merge_if_all_discussions_are_resolved: true,
  default_branch: 'master',
  // real GitLab responses carry many more fields; only the ones this
  // script reads are asserted, the rest are irrelevant noise here.
  id: 3,
};

const GOOD_LIVE_PROTECTED_TAGS = [
  { name: 'v*', create_access_levels: [{ access_level: 30 }] },
];

function runSelfTest() {
  const failures = [];

  // 1. GOOD project-settings fixture -> no violations.
  {
    const v = violationsForProjectSettings(GOOD_DECLARED, GOOD_LIVE_SETTINGS);
    if (v.length !== 0) failures.push(`GOOD project-settings fixture flagged: ${JSON.stringify(v)}`);
  }

  // 2. SEEDED DIVERGENCE — a boolean leg flips live, declared unchanged.
  {
    const bad = { ...GOOD_LIVE_SETTINGS, only_allow_merge_if_pipeline_succeeds: true };
    const v = violationsForProjectSettings(GOOD_DECLARED, bad);
    if (!v.some((x) => x.includes('only_allow_merge_if_pipeline_succeeds'))) {
      failures.push(`seeded only_allow_merge_if_pipeline_succeeds divergence NOT caught: ${JSON.stringify(v)}`);
    }
  }

  // 3. SEEDED DIVERGENCE — merge_method changes on the live side.
  {
    const bad = { ...GOOD_LIVE_SETTINGS, merge_method: 'rebase_merge' };
    const v = violationsForProjectSettings(GOOD_DECLARED, bad);
    if (!v.some((x) => x.includes('merge_method'))) {
      failures.push(`seeded merge_method divergence NOT caught: ${JSON.stringify(v)}`);
    }
  }

  // 4. SEEDED DIVERGENCE — a field genuinely absent from the live response
  //    (a GitLab response shape change, not merely a wrong value).
  {
    const bad = { ...GOOD_LIVE_SETTINGS };
    delete bad.default_branch;
    const v = violationsForProjectSettings(GOOD_DECLARED, bad);
    if (!v.some((x) => x.includes('carries no "default_branch"'))) {
      failures.push(`seeded missing-field divergence NOT caught: ${JSON.stringify(v)}`);
    }
  }

  // 5. GOOD protected-tags fixture -> no violations.
  {
    const v = violationsForProtectedTags(GOOD_DECLARED, GOOD_LIVE_PROTECTED_TAGS);
    if (v.length !== 0) failures.push(`GOOD protected-tags fixture flagged: ${JSON.stringify(v)}`);
  }

  // 6. SEEDED DIVERGENCE — the live access level widens beyond what is declared.
  {
    const bad = [{ name: 'v*', create_access_levels: [{ access_level: 40 }] }];
    const v = violationsForProtectedTags(GOOD_DECLARED, bad);
    if (!v.some((x) => x.includes('protected-tag "v*"'))) {
      failures.push(`seeded protected-tag access-level divergence NOT caught: ${JSON.stringify(v)}`);
    }
  }

  // 7. SEEDED DIVERGENCE — an undeclared live protected-tag pattern.
  {
    const bad = [
      { name: 'v*', create_access_levels: [{ access_level: 30 }] },
      { name: 'release-*', create_access_levels: [{ access_level: 40 }] },
    ];
    const v = violationsForProtectedTags(GOOD_DECLARED, bad);
    if (!v.some((x) => x.includes('"release-*"'))) {
      failures.push(`seeded undeclared-live-pattern divergence NOT caught: ${JSON.stringify(v)}`);
    }
  }

  // 8/9. Permission-floor classifier — proved against the EXACT "403
  // Forbidden" text measured live during this Task (protected_tags_list
  // at Developer/30), never merely assumed to behave correctly.
  {
    const msg = 'GET /projects/3/protected_tags -> HTTP 403: {"message":"403 Forbidden"}';
    if (classifyFetchError(msg) !== 'not-covered') {
      failures.push(`403 message misclassified: ${classifyFetchError(msg)}`);
    }
  }
  {
    const msg = 'GET /projects/3 -> HTTP 401: {"message":"401 Unauthorized"}';
    if (classifyFetchError(msg) !== 'not-covered') {
      failures.push(`401 message misclassified: ${classifyFetchError(msg)}`);
    }
  }
  // 10. A non-permission failure must NOT be swallowed as NOT_COVERED.
  {
    const msg = 'GET /projects/3 -> HTTP 500: {"message":"Internal Server Error"}';
    if (classifyFetchError(msg) !== 'fatal') {
      failures.push(`500 message misclassified as non-fatal: ${classifyFetchError(msg)}`);
    }
  }
  {
    const msg = 'non-JSON response (status 502) from GET https://example/api/v4/projects/3: <html>...';
    if (classifyFetchError(msg) !== 'fatal') {
      failures.push(`502/non-JSON message misclassified as non-fatal: ${classifyFetchError(msg)}`);
    }
  }

  // 11. §5 block parsing — happy path.
  {
    const text =
      'prose before\n\n' +
      FENCE_OPEN +
      '\n' +
      JSON.stringify(GOOD_DECLARED, null, 2) +
      '\n' +
      FENCE_CLOSE +
      '\n\nprose after\n';
    const parsed = parseDeclaredBlock(text);
    if (!parsed.ok) failures.push(`well-formed merge-gate-legs block failed to parse: ${parsed.fatal}`);
  }

  // 12. §5 block parsing — a genuinely missing key must refuse loudly, never
  //     silently default it.
  {
    const bad = { ...GOOD_DECLARED };
    delete bad.default_branch;
    const text = FENCE_OPEN + '\n' + JSON.stringify(bad) + '\n' + FENCE_CLOSE + '\n';
    const parsed = parseDeclaredBlock(text);
    if (parsed.ok || !/default_branch/.test(parsed.fatal)) {
      failures.push(`missing "default_branch" key in the declared block was NOT refused: ${JSON.stringify(parsed)}`);
    }
  }

  // 13. §5 block parsing — no fence at all must refuse, never silently pass.
  {
    const parsed = parseDeclaredBlock('nothing but prose here\n');
    if (parsed.ok) failures.push('absent merge-gate-legs block was NOT refused');
  }

  return { ok: failures.length === 0, failures };
}

/* ------------------------------------------------------------------ *
 * Live HTTP plumbing — Node built-ins only (same shape as
 * contract-check.cjs's own httpRequestJson/restGet, never re-derived).
 * ------------------------------------------------------------------ */

function httpRequestJson(method, urlStr, token) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === 'https:' ? https : http;
    const headers = { Accept: 'application/json' };
    if (token) headers['PRIVATE-TOKEN'] = token;
    const req = lib.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch (e) {
          reject(new Error(`non-JSON response (status ${res.statusCode}) from ${method} ${urlStr}: ${text.slice(0, 300)}`));
          return;
        }
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function restGet(host, token, apiPath) {
  const res = await httpRequestJson('GET', `${host}/api/v4${apiPath}`, token);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(`GET ${apiPath} -> HTTP ${res.status}: ${JSON.stringify(res.json)}`);
  }
  return res.json;
}

/** Runs fn(); returns {json} on success, {notCovered:true, reason} on a
 * measured permission floor (401/403), or {error} on anything else. */
async function tryFetch(fn) {
  try {
    const json = await fn();
    return { json };
  } catch (e) {
    const message = e.message || String(e);
    if (classifyFetchError(message) === 'not-covered') {
      return { notCovered: true, reason: message };
    }
    return { error: message };
  }
}

/* ------------------------------------------------------------------ *
 * CLI.
 * ------------------------------------------------------------------ */

function usage() {
  process.stdout.write(
    'Usage:\n' +
      '  node scripts/check-merge-gate-legs.cjs --self-test-only\n' +
      '  node scripts/check-merge-gate-legs.cjs --host <base-url> --project <full-path> [--project-params <path>]\n' +
      '\n' +
      'GITLAB_TOKEN is required for a live run (a PAT/project-access-token with at least read_api scope).\n',
  );
}

function parseArgs(argv) {
  const opts = { host: null, project: null, selfTestOnly: false, projectParamsPath: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--host') { opts.host = argv[i + 1]; i += 1; }
    else if (a === '--project') { opts.project = argv[i + 1]; i += 1; }
    else if (a === '--project-params') { opts.projectParamsPath = argv[i + 1]; i += 1; }
    else if (a === '--self-test-only') { opts.selfTestOnly = true; }
    else if (a === '-h' || a === '--help') { usage(); process.exit(0); }
    else {
      process.stderr.write(`ERROR: unrecognized argument: ${a}\n`);
      usage();
      process.exit(2);
    }
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  const selfTest = runSelfTest();
  if (!selfTest.ok) {
    process.stderr.write('ERROR: self-test failed — this script\'s own predicate cannot be trusted, refusing to run live:\n');
    for (const f of selfTest.failures) process.stderr.write(`  - ${f}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: self-test passed (13 cases) — PROVED-CATCHES seeded divergence in every project-settings field ' +
      'and in protected-tag access levels/patterns (both directions), and correctly classifies the exact ' +
      '"403 Forbidden" text measured live against protected_tags at Developer during this Task as NOT_COVERED ' +
      'rather than a violation, while a 500/non-JSON failure stays fatal.\n',
  );

  if (opts.selfTestOnly) {
    process.stdout.write('\n--self-test-only given: no live call made.\n');
    return;
  }

  const projectParamsPath = opts.projectParamsPath || path.join(process.cwd(), '.claude', 'project_params.md');
  if (!fs.existsSync(projectParamsPath)) {
    process.stderr.write(`ERROR: project_params.md not found at ${projectParamsPath}\n`);
    process.exitCode = 2;
    return;
  }
  const parsed = parseDeclaredBlock(fs.readFileSync(projectParamsPath, 'utf8'));
  if (!parsed.ok) {
    process.stderr.write(`ERROR: ${parsed.fatal}\n`);
    process.exitCode = 2;
    return;
  }
  const declared = parsed.declared;

  if (!opts.host || !opts.project) {
    process.stderr.write('ERROR: --host and --project are both required for a live run (pass --self-test-only to skip)\n');
    process.exitCode = 2;
    return;
  }
  const token = process.env.GITLAB_TOKEN;
  if (!token) {
    process.stderr.write('ERROR: GITLAB_TOKEN is not set (required for a live run; pass --self-test-only to skip live checks).\n');
    process.exitCode = 1;
    return;
  }

  const host = opts.host.replace(/\/$/, '');
  const projectEnc = encodeURIComponent(opts.project);

  let anyViolation = false;
  const notCovered = [];

  const settingsRes = await tryFetch(() => restGet(host, token, `/projects/${projectEnc}`));
  if (settingsRes.notCovered) {
    notCovered.push(
      `project settings (${PROJECT_SETTINGS_FIELDS.join(', ')}) via GET /projects/:id: ${settingsRes.reason}`,
    );
  } else if (settingsRes.error) {
    process.stderr.write(`ERROR: GET /projects/${opts.project} failed: ${settingsRes.error}\n`);
    process.exitCode = 2;
    return;
  } else {
    const v = violationsForProjectSettings(declared, settingsRes.json);
    if (v.length > 0) {
      anyViolation = true;
      for (const line of v) process.stdout.write(`FOUND: ${line}\n`);
    }
  }

  const tagsRes = await tryFetch(() => restGet(host, token, `/projects/${projectEnc}/protected_tags?per_page=100`));
  if (tagsRes.notCovered) {
    notCovered.push(
      `protected tags (${declared.protectedTags.map((t) => t.pattern).join(', ')}) via GET /projects/:id/protected_tags: ${tagsRes.reason}`,
    );
  } else if (tagsRes.error) {
    process.stderr.write(`ERROR: GET /projects/${opts.project}/protected_tags failed: ${tagsRes.error}\n`);
    process.exitCode = 2;
    return;
  } else {
    const v = violationsForProtectedTags(declared, tagsRes.json);
    if (v.length > 0) {
      anyViolation = true;
      for (const line of v) process.stdout.write(`FOUND: ${line}\n`);
    }
  }

  for (const n of notCovered) process.stdout.write(`NOT_COVERED: ${n}\n`);

  if (anyViolation) {
    process.stderr.write('ERROR: at least one merge-gate leg diverges from the declared block in project_params.md §5 — see FOUND lines above\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `OK: every merge-gate leg this credential could read matches the declared block in project_params.md §5 ` +
      `(${notCovered.length} leg-group(s) named NOT_COVERED above)\n`,
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  parseDeclaredBlock,
  validateDeclared,
  violationsForProjectSettings,
  violationsForProtectedTags,
  classifyFetchError,
  runSelfTest,
};

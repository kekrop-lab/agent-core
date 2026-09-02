#!/usr/bin/env node
/*
 * scripts/check-script-api-facts-drift.cjs — Task #439: a mechanical check
 * that every script reaching the GitLab API on its own (never through the
 * MCP server, `docs/mcp-gitlab.md`) is DECLARED, in `.claude/project_params.md`'s
 * own `script-api-facts` fenced block, and that the declaration has not
 * drifted from what the file itself now says. Modeled directly on
 * `scripts/check-ci-params-drift.cjs` (the `ci-job-facts` block, DECLARED
 * FIELDS ONLY, no prose fallback) and `scripts/check-tests-wired.cjs` (a
 * plain SET COMPARISON between what the tree actually contains and what is
 * declared) — this file repeats that shape, it does not invent a new one.
 *
 * WHY THIS EXISTS. #433's own framing: an undeclared direct API call is an
 * invisible bypass of the MCP channel every role is otherwise fenced into.
 * #445 put a machine-matchable `Classified <bucket>, Task #<iid> — <reason>.`
 * marker in the header of every root-level `tooling/*.sh`/`tooling/*.cjs`
 * file, answering WHO may run it. This script answers a DIFFERENT question
 * for the narrower subset of those files (plus `scripts/`, which #445
 * deliberately left unmarked — see "SCOPE" below) that actually reach
 * GitLab's own API: WHERE it reaches, WITH WHAT CREDENTIAL, and WHY NO MCP
 * TOOL COVERS IT — turning what used to be an invisible bypass into a
 * standing, reviewable row (the Task's own "the last field is the entire
 * point").
 *
 * THE DECLARATION MODEL: FIELDS, NEVER PROSE — NO FALLBACK, mirroring
 * check-ci-params-drift.cjs exactly. `.claude/project_params.md` carries
 * exactly one fenced block, opened with the literal fence line
 * ```script-api-facts
 * and closed with a bare ``` — containing a JSON array, one object per
 * API-reaching script, with exactly these keys:
 *   script            - the file's own repo-relative path, e.g.
 *                        "tooling/merge-gate-legs.sh" (string)
 *   executionContext  - for a "tooling/*.sh"/"tooling/*.cjs" entry: one of
 *                        the five bucket words #445's own marker format
 *                        uses ("human-only", "agent-facing", "ci-only",
 *                        "hybrid", "vendoring-engine") — READ FROM the
 *                        file's own `Classified <bucket>, Task #<iid> —
 *                        ...` header marker, never re-derived or
 *                        hand-transcribed; this script cross-checks it
 *                        against that marker on every run (see "WHY THE
 *                        MARKER, NOT A SECOND TABLE" below). For a
 *                        "scripts/*" entry (#445 never marked that
 *                        directory — see "SCOPE"): the fixed sentinel
 *                        string "ci-only-by-directory", asserting that the
 *                        directory placement itself is the declaration
 *                        (`scripts/` is this repository's own, never-
 *                        vendored release/CI-publish tier — see
 *                        `docs/decisions/tooling-execution-contexts.md`,
 *                        "Already correctly separated") — nothing to
 *                        cross-check against a marker there, because none
 *                        exists by design.
 *   endpoints         - array of strings, one GitLab endpoint per element,
 *                        shaped "METHOD /path/:with/:params" (a trailing
 *                        " (...)" parenthetical is allowed and ignored by
 *                        this checker — free-text detail for a human
 *                        reader, e.g. query-string params). An element may
 *                        instead read "SEE_OWN_HEADER: <marker text>" for a
 *                        script whose own header already enumerates a large
 *                        endpoint surface in full (contract-check.cjs's own
 *                        CONTRACT_POINTS table is the one case here) —
 *                        duplicating that list a second place would
 *                        recreate the exact drift this Task exists to
 *                        prevent; this checker instead requires the named
 *                        marker text to still appear, literally, in the
 *                        file.
 *   credential        - free-text string naming the credential the script
 *                        authenticates with and how it is resolved (env
 *                        var, CI/CD variable, architect.pat/agent.pat
 *                        fallback, ...) — not mechanically re-verified
 *                        against the file (see "WHAT THIS SCRIPT DOES NOT
 *                        VERIFY" below); #436 (the credential-boundary
 *                        Task) is this repository's own forward pointer for
 *                        turning this into a hard, tested fact per script.
 *   reasonKind        - exactly one of "no-tool-possible" (the Task's own
 *                        "no tool CAN exist here" bucket: CI with no MCP
 *                        server reachable, a different GitLab project than
 *                        this server is pinned to, a standalone CLI script
 *                        invoked outside any agent session at all, or a
 *                        script whose whole point is to independently
 *                        verify what an MCP tool's own transport returns —
 *                        routing it through that same tool would be
 *                        circular) or "no-tool-yet" (the Task's own "debt
 *                        anybody can count" bucket: the read is otherwise a
 *                        plain, coverable GitLab operation and simply has
 *                        no MCP tool for it yet).
 *   reason            - required, non-empty free-text string explaining
 *                        reasonKind for THIS script.
 *   trackedBy         - a positive integer Task iid when reasonKind is
 *                        "no-tool-yet" (the Task tracking the gap — see
 *                        "CROSS-CHECK AGAINST #426" below), or JSON `null`
 *                        when reasonKind is "no-tool-possible" (nothing to
 *                        track: the gap is permanent by design, not a
 *                        missing tool).
 *
 * WHY THE MARKER, NOT A SECOND TABLE (the Task's own explicit instruction:
 * "read it, never re-derive it and never hand-transcribe it, and make the
 * check prove the declaration has not diverged from the headers"). For every
 * declared "tooling/*.sh"/"tooling/*.cjs" entry this script re-greps that
 * file's own header for the identical, deliberately narrow pattern
 * `docs/decisions/tooling-execution-contexts.md` already documents and
 * verified (`Classified (human-only|agent-facing|ci-only|hybrid|
 * vendoring-engine)`) and fails the run the instant the live marker and the
 * declared `executionContext` disagree — the header is authoritative, this
 * declaration is a derivative, exactly as that decision record states for
 * #445's own table. This is deliberately the SAME strict pattern, not a bare
 * `Classified` grep: `tooling/merge-gate-legs.sh` line 31 also carries an
 * unrelated `Classified ENFORCED` marker (a branch-protection-outcome fact,
 * nothing to do with execution context) — the collision guard the Task's own
 * text names explicitly.
 *
 * SCOPE — WHAT COUNTS AS "REACHES THE GITLAB API", AND ITS LIMITS. The sweep
 * is deliberately NOT a naive `grep -l curl` (the Task's own instruction) —
 * `scripts/install.sh.in` and `tooling/git-credential-agent.sh` both mention
 * `curl` in prose/usage text without ever authenticating against this
 * project's own GitLab API, and a naive scan would false-positive both. The
 * signal this script actually looks for is narrower and keys off
 * AUTHENTICATED-API shape, not the word "curl":
 *   - the literal substring "api/v4" (every REST call in this tree, shell or
 *     Node, is built against that fixed path prefix);
 *   - the literal substring "PRIVATE-TOKEN" (the header name every curl_auth()
 *     idiom and every direct Node http(s) call in this tree sends the PAT
 *     under);
 *   - a Node `https.request(`/`http.request(` call (the LIVE-mode shape
 *     `tooling/backfill-dispatch-tokens.cjs`, `tooling/report-schema-
 *     normalize.cjs` and `scripts/contract-check.cjs` each use, no curl
 *     involved at all);
 *   - a bare `fetch(` call (none currently in this tree, kept as a signal
 *     since it is the other idiomatic Node HTTP shape).
 * This is a POSITIVE-EVIDENCE sweep — a hit means "this text looks like it
 * authenticates against a GitLab REST/GraphQL endpoint", never a semantic
 * proof that the code path is live/reachable/still-called. Two blind spots
 * were MEASURED, not hypothesized, in a sibling detector during #444 in this
 * same run, and apply here just as directly — this checker inherits both,
 * not merely echoes them as a disclaimer:
 *   1. A path-scoped match cannot find a claim that names a script with NO
 *      path at all. This script's own sweep is immune to that SPECIFIC
 *      failure (it globs every file under `tooling/`/`scripts/` by
 *      directory, never by name), but the analogous blind spot still exists
 *      one level up: a script that reaches the API only through a
 *      same-directory helper it `require()`s/sources BY NAME, with no
 *      "api/v4"/"PRIVATE-TOKEN"/`https?.request(`/`fetch(` text in the
 *      calling file itself, is invisible to this sweep — it would need its
 *      own declared entry naming the helper, not the caller, and nothing
 *      here catches a caller that silently omits that entry.
 *   2. This checker cannot tell CODE from COMMENT any more than #444's own
 *      detector could tell PROVENANCE from a live, tense-bearing claim — a
 *      file whose ONLY match is inside a comment describing another script,
 *      or a `printf`/string-literal example, is textually indistinguishable
 *      from a real call site to this sweep. A false-positive candidate must
 *      still be given a real declared entry (this repository accepted that
 *      cost once already: `scripts/install.sh.in` would need one the moment
 *      any future edit adds an "api/v4"-shaped string to it, even in a
 *      comment) — there is no code path in this script that tries to
 *      disambiguate by tense or context, because #444 already showed that
 *      kind of classification is where the false confidence comes from, not
 *      where it goes away.
 *   3. A script whose API call is built from string CONCATENATION or a
 *      runtime-computed URL template with no literal "api/v4" substring
 *      anywhere in its own source (e.g. a base URL assembled purely from
 *      variables) would also be invisible to this sweep — none of the 19
 *      root-level `tooling/*.sh`/`tooling/*.cjs` files or the 6 root-level
 *      `scripts/*.sh`/`scripts/*.cjs` files currently do this (verified:
 *      every real call site in this tree keeps the literal `/api/v4` prefix
 *      or `PRIVATE-TOKEN` header name intact in source), but nothing here
 *      would catch it if one started to.
 *
 * WHAT THIS SCRIPT DOES NOT VERIFY (stated once here rather than implied by
 * omission — the same discipline #438 requires of the hook, and #340's own
 * "WHAT REMAINS TRUSTED" list already sets for this file's own sibling):
 *   - that a declared "endpoints" entry is the COMPLETE list a script calls
 *     (only that each declared one still appears, literally, somewhere in
 *     the file — see "endpoints" above for the SEE_OWN_HEADER escape valve);
 *   - that "credential" is actually true of the running code (free text,
 *     never re-derived from the file — #436's own scope, not this script's);
 *   - that a "no-tool-possible" script really has no legitimate tool-backed
 *     alternative today, or that a "no-tool-yet" script's `trackedBy` Task is
 *     still open (both are point-in-time human judgements this script
 *     records, never re-litigates);
 *   - anything about `tooling/hooks/**`, `tooling/mcp-gitlab/**` or
 *     `tooling/commands/**` — already correctly separated by directory
 *     (`docs/decisions/tooling-execution-contexts.md`), and about any
 *     `tooling/*.sh`/`tooling/*.cjs` or `scripts/*.sh`/`scripts/*.cjs` file
 *     that never trips the SCOPE signal above (a pure local-logic tool never
 *     needs a row here at all).
 *
 * Usage:
 *   node scripts/check-script-api-facts-drift.cjs
 *     [--project-params <path>]  default: .claude/project_params.md under cwd
 *     [--repo-root <path>]       default: cwd
 *   Run from the repository root with no flags for the real check the
 *   check-script-api-facts-drift CI job runs. The flags exist so
 *   tests/check-script-api-facts-drift.test.sh can drive the SAME code path
 *   against synthetic fixtures instead of this repository's real tree.
 *
 * Exit: 0 and a single OK line when the sweep and the declaration agree
 * exactly (plus one informational NOTE line per "no-tool-yet" row, so that
 * set is enumerable straight from a clean run's own output); one FOUND: line
 * per finding otherwise, and exit 1; a malformed/absent/duplicated fenced
 * block is a fatal, loud refusal, exit 2, same posture as
 * check-ci-params-drift.cjs.
 */

'use strict';

const fs = require('fs');
const path = require('path');

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Exit:', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

/* ---------------------------------------------------------------------- *
 * SCOPE — the real-tree sweep.
 * ---------------------------------------------------------------------- */

// Deliberately narrower than a bare "curl" grep — see this file's own
// header, "SCOPE", for why each signal was picked and what it still misses.
const API_SIGNAL_RE = /api\/v4|PRIVATE-TOKEN|https?\.request\(|\bfetch\(/;

const SCAN_DIRS = [
  { dir: 'tooling', prefix: 'tooling' },
  { dir: 'scripts', prefix: 'scripts' },
];

// This checker's own basename — excluded from its own sweep, on purpose,
// not as scope evasion. Its header and this very regex must literally
// quote the strings it looks for ("api/v4", "PRIVATE-TOKEN", ...) to
// document what SCOPE actually matches; that quoting alone trips the
// signal against itself (verified empirically the first time this script
// ran against the real tree — exactly blind spot #2 in its own header,
// code vs. comment, reproduced by its own source). A script whose only
// "hit" is this self-reference is not reaching any API; a genuine future
// live call added to THIS file would need a real declared entry the same
// as any other, since the exclusion is keyed on filename, not content.
const SELF_BASENAME = path.basename(__filename);

/**
 * Root-level ".sh"/".cjs" files directly under each SCAN_DIRS entry — never
 * recursive, so "tooling/hooks/**", "tooling/mcp-gitlab/**" and
 * "tooling/commands/**" are excluded by construction, matching #445's own
 * scope (its own decision record: "already correctly separated — not this
 * Task's problem").
 */
function listCandidateFiles(repoRoot) {
  const out = [];
  for (const { dir, prefix } of SCAN_DIRS) {
    const full = path.join(repoRoot, dir);
    if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) continue;
    for (const name of fs.readdirSync(full)) {
      if (!/\.(sh|cjs)$/.test(name)) continue;
      if (prefix === 'scripts' && name === SELF_BASENAME) continue;
      const filePath = path.join(full, name);
      if (!fs.statSync(filePath).isFile()) continue;
      out.push(`${prefix}/${name}`);
    }
  }
  return out.sort();
}

/**
 * Pure core: given every candidate's own text (relPath -> content), returns
 * the relPaths that actually trip the API signal — i.e. the REAL,
 * mechanically-observed set this checker declares against.
 */
function detectApiReaching(fileTexts) {
  const found = [];
  for (const [relPath, text] of fileTexts) {
    if (API_SIGNAL_RE.test(text)) found.push(relPath);
  }
  return found.sort();
}

/* ---------------------------------------------------------------------- *
 * project_params.md §4 extraction — the "script-api-facts" fenced block
 * ONLY, same fence-parsing shape as check-ci-params-drift.cjs's own
 * parseManifest().
 * ---------------------------------------------------------------------- */

const FENCE_OPEN = '```script-api-facts';
const FENCE_CLOSE = '```';

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

function parseManifest(rawText) {
  const text = normalizeNewlines(rawText);
  const lines = text.split('\n');
  const openIdx = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === FENCE_OPEN) openIdx.push(i);
  }
  if (openIdx.length === 0) {
    return { ok: false, fatal: `no ${FENCE_OPEN} block found in project_params.md` };
  }
  if (openIdx.length > 1) {
    return { ok: false, fatal: `${openIdx.length} ${FENCE_OPEN} blocks found — exactly one is required` };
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
    return { ok: false, fatal: `script-api-facts block is not valid JSON: ${e.message}` };
  }
  if (!Array.isArray(data)) {
    return { ok: false, fatal: 'script-api-facts block must be a JSON array' };
  }
  return { ok: true, entries: data };
}

/* ---------------------------------------------------------------------- *
 * Entry schema validation.
 * ---------------------------------------------------------------------- */

const SCHEMA_KEYS = ['script', 'executionContext', 'endpoints', 'credential', 'reasonKind', 'reason', 'trackedBy'];
const MARKER_CONTEXTS = ['human-only', 'agent-facing', 'ci-only', 'hybrid', 'vendoring-engine'];
const SCRIPTS_DIR_CONTEXT = 'ci-only-by-directory';
const REASON_KINDS = ['no-tool-possible', 'no-tool-yet'];

function validateEntry(entry) {
  const problems = [];
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    return ['entry is not a JSON object'];
  }
  const keys = Object.keys(entry);
  for (const k of keys) {
    if (!SCHEMA_KEYS.includes(k)) problems.push(`unrecognized key "${k}"`);
  }
  for (const k of SCHEMA_KEYS) {
    if (!(k in entry)) problems.push(`missing key "${k}"`);
  }
  if (problems.length > 0) return problems;

  if (typeof entry.script !== 'string' || entry.script === '') {
    problems.push('"script" must be a non-empty string');
  }
  const isToolingEntry = typeof entry.script === 'string' && /^tooling\/[^/]+\.(sh|cjs)$/.test(entry.script);
  const isScriptsEntry = typeof entry.script === 'string' && /^scripts\/[^/]+\.(sh|cjs)$/.test(entry.script);
  if (typeof entry.script === 'string' && !isToolingEntry && !isScriptsEntry) {
    problems.push(`"script" must name a root-level tooling/*.sh|*.cjs or scripts/*.sh|*.cjs path, got "${entry.script}"`);
  }
  if (typeof entry.executionContext !== 'string' || entry.executionContext === '') {
    problems.push('"executionContext" must be a non-empty string');
  } else if (isToolingEntry && !MARKER_CONTEXTS.includes(entry.executionContext)) {
    problems.push(`"executionContext" for a tooling/ entry must be one of ${MARKER_CONTEXTS.join(', ')}, got "${entry.executionContext}"`);
  } else if (isScriptsEntry && entry.executionContext !== SCRIPTS_DIR_CONTEXT) {
    problems.push(`"executionContext" for a scripts/ entry must be "${SCRIPTS_DIR_CONTEXT}", got "${entry.executionContext}"`);
  }
  if (!Array.isArray(entry.endpoints) || entry.endpoints.length === 0 || !entry.endpoints.every((x) => typeof x === 'string' && x !== '')) {
    problems.push('"endpoints" must be a non-empty array of non-empty strings');
  }
  if (typeof entry.credential !== 'string' || entry.credential === '') {
    problems.push('"credential" must be a non-empty string');
  }
  if (typeof entry.reasonKind !== 'string' || !REASON_KINDS.includes(entry.reasonKind)) {
    problems.push(`"reasonKind" must be one of ${REASON_KINDS.join(', ')}`);
  }
  if (typeof entry.reason !== 'string' || entry.reason === '') {
    problems.push('"reason" must be a non-empty string');
  }
  if (entry.reasonKind === 'no-tool-yet') {
    if (!Number.isInteger(entry.trackedBy) || entry.trackedBy <= 0) {
      problems.push('"trackedBy" must be a positive integer when reasonKind is "no-tool-yet"');
    }
  } else if (entry.trackedBy !== null) {
    problems.push('"trackedBy" must be null when reasonKind is "no-tool-possible"');
  }
  return problems;
}

/* ---------------------------------------------------------------------- *
 * Endpoint presence — mechanical, literal, documented as such.
 * ---------------------------------------------------------------------- */

function endpointMissing(endpoint, text) {
  const seeOwnHeader = endpoint.match(/^SEE_OWN_HEADER:\s*(.+)$/);
  if (seeOwnHeader) {
    const marker = seeOwnHeader[1].trim();
    return marker !== '' && !text.includes(marker);
  }
  // Strip a trailing " (...)" free-text parenthetical, then the leading
  // METHOD word, then split the path into '/'-separated segments — every
  // segment that is not a ":param" placeholder must appear literally
  // somewhere in the file.
  const withoutParen = endpoint.replace(/\s*\([^)]*\)\s*$/, '');
  const withoutMethod = withoutParen.replace(/^[A-Z]+\s+/, '');
  const segments = withoutMethod.split('/').filter((s) => s !== '' && !s.startsWith(':'));
  return segments.some((seg) => !text.includes(seg));
}

/* ---------------------------------------------------------------------- *
 * Classified-marker cross-check (tooling/ entries only).
 * ---------------------------------------------------------------------- */

const CLASSIFIED_RE = /Classified (human-only|agent-facing|ci-only|hybrid|vendoring-engine)/;

function liveClassifiedBucket(text) {
  const m = text.match(CLASSIFIED_RE);
  return m ? m[1] : null;
}

/* ---------------------------------------------------------------------- *
 * Comparison — the only place declared and real facts ever meet.
 * ---------------------------------------------------------------------- */

function compare(manifestEntries, candidatePaths, fileTexts, repoRoot) {
  const findings = [];
  const bySeenScript = new Map();
  const candidateSet = new Set(candidatePaths);
  const textOf = new Map(fileTexts);

  for (const entry of manifestEntries) {
    const problems = validateEntry(entry);
    const scriptName = entry && typeof entry.script === 'string' ? entry.script : '(unnamed)';
    if (problems.length > 0) {
      findings.push({ kind: 'malformed_entry', script: scriptName, detail: problems.join('; ') });
      continue;
    }

    if (bySeenScript.has(entry.script)) {
      findings.push({ kind: 'duplicate_entry', script: entry.script });
      continue;
    }
    bySeenScript.set(entry.script, entry);

    const absPath = path.join(repoRoot, entry.script);
    if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
      findings.push({ kind: 'missing_file', script: entry.script, detail: 'declared script does not exist on disk' });
      continue;
    }

    if (!candidateSet.has(entry.script)) {
      findings.push({
        kind: 'stale_entry',
        script: entry.script,
        detail: 'declared, but the file no longer trips the API-reaching signal — remove the entry, or it is a false positive that needs re-confirming',
      });
      continue;
    }

    const text = textOf.get(entry.script) || '';

    const isToolingEntry = /^tooling\/[^/]+\.(sh|cjs)$/.test(entry.script);
    if (isToolingEntry) {
      const liveBucket = liveClassifiedBucket(text);
      if (liveBucket === null) {
        findings.push({ kind: 'context_marker_missing', script: entry.script, detail: 'no Classified <bucket>, Task #<iid> marker found in this file\'s own header' });
      } else if (liveBucket !== entry.executionContext) {
        findings.push({
          kind: 'context_mismatch',
          script: entry.script,
          detail: `declared executionContext "${entry.executionContext}" does not match the file's own live Classified marker "${liveBucket}"`,
        });
      }
    }

    for (const endpoint of entry.endpoints) {
      if (endpointMissing(endpoint, text)) {
        findings.push({ kind: 'endpoint_not_found', script: entry.script, detail: endpoint });
      }
    }
  }

  for (const candidate of candidatePaths) {
    if (!bySeenScript.has(candidate)) {
      findings.push({ kind: 'undeclared_candidate', script: candidate, detail: 'reaches the GitLab API (api/v4 / PRIVATE-TOKEN / http(s).request( / fetch( found) but has no script-api-facts entry' });
    }
  }

  return findings;
}

function formatFinding(f) {
  return `${f.kind}\t${f.script}${f.detail ? '\t' + f.detail : ''}`;
}

/* ---------------------------------------------------------------------- *
 * CLI
 * ---------------------------------------------------------------------- */

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  let projectParamsPath = path.join(process.cwd(), '.claude', 'project_params.md');
  let repoRoot = process.cwd();

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project-params') {
      projectParamsPath = argv[++i];
    } else if (argv[i] === '--repo-root') {
      repoRoot = argv[++i];
    } else {
      process.stderr.write(`ERROR: unrecognized argument: ${argv[i]}\n`);
      usage();
    }
  }

  if (!fs.existsSync(projectParamsPath)) {
    process.stderr.write(`ERROR: project_params.md not found at ${projectParamsPath}\n`);
    process.exit(2);
  }

  const manifest = parseManifest(fs.readFileSync(projectParamsPath, 'utf8'));
  if (!manifest.ok) {
    process.stderr.write(`ERROR: ${manifest.fatal}\n`);
    process.exit(2);
  }

  const allRelPaths = listCandidateFiles(repoRoot);
  const allFiles = allRelPaths.map((relPath) => [relPath, fs.readFileSync(path.join(repoRoot, relPath), 'utf8')]);

  const candidatePaths = detectApiReaching(allFiles);
  const findings = compare(manifest.entries, candidatePaths, allFiles, repoRoot);

  process.stdout.write(
    'NOTE: not mechanically checked — "endpoints" completeness (only literal presence of each declared ' +
      'one is checked), "credential" truthfulness, and whether a "no-tool-possible" reason still holds\n',
  );

  const noToolYetRows = manifest.entries
    .filter((e) => e && e.reasonKind === 'no-tool-yet')
    .map((e) => `${e.script}: ${e.endpoints.join(', ')} (tracked by #${e.trackedBy})`);
  for (const row of noToolYetRows) {
    process.stdout.write(`NOTE: no-tool-yet — ${row}\n`);
  }

  if (findings.length === 0) {
    process.stdout.write(
      `OK: ${manifest.entries.length} script-api-facts entries match the real tree exactly ` +
        `(${candidatePaths.length} API-reaching script(s) found under tooling/ and scripts/, ` +
        `${noToolYetRows.length} declared no-tool-yet row(s))\n`,
    );
    return;
  }

  for (const f of findings) {
    process.stdout.write(`FOUND: ${formatFinding(f)}\n`);
  }
  process.stderr.write(`ERROR: ${findings.length} finding(s) — see FOUND lines above\n`);
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = {
  listCandidateFiles,
  detectApiReaching,
  parseManifest,
  validateEntry,
  endpointMissing,
  liveClassifiedBucket,
  compare,
  API_SIGNAL_RE,
  FENCE_OPEN,
  FENCE_CLOSE,
  MARKER_CONTEXTS,
  SCRIPTS_DIR_CONTEXT,
  REASON_KINDS,
};

#!/usr/bin/env node
/*
 * scripts/check-ci-params-drift.cjs — Task #340: a mechanical check that
 * .claude/project_params.md §4's own per-job facts match the jobs
 * .gitlab-ci.yml actually defines, reading DECLARED FIELDS ONLY — never a
 * word of surrounding prose.
 *
 * WHY THIS FILE EXISTS A SECOND TIME. Task #331 shipped a same-named
 * predecessor that read §4's prose directly: it classified every `apk add`/
 * `alpine:3.20` mention in the surrounding markdown text as either a LIVE
 * claim or part of a "corrective disclaimer" construct, using hand-tuned
 * syntactic rules (balanced parens, a negation phrase, a fixed lookback
 * window in its very first version). Two rework rounds each closed one
 * concrete bypass and produced a new one in the same logic — a fixed-length
 * lookback window with no relation to what it was near; an unclosed paren
 * that swallowed the rest of an entry; a negated trigger phrase that still
 * satisfied the trigger; a second live claim smuggled inside an otherwise-
 * legitimate disclaimer's own parenthetical. The user's ruling on #331 (see
 * that Task's own `kekrop-task-park/1` answer comment): a document checked
 * mechanically must not be prose in an arbitrary style — it must be
 * checkable facts. #331 landed only its factual corrections and dropped the
 * prose-scanning checker entirely (commit 6c0f744); this file is the
 * from-scratch replacement #331 promised, and #340's own scope.
 *
 * THE MODEL: FIELDS, NEVER PROSE — NO FALLBACK. §4 now carries exactly one
 * fenced code block, opened with the literal fence line
 * ```ci-job-facts
 * and closed with a bare ``` — containing a JSON array, one object per CI
 * job, with exactly these keys:
 *   job              - the real .gitlab-ci.yml job name (string)
 *   stage            - the job's stage: (string)
 *   image            - the job's image: (string)
 *   installs         - packages this job's own script installs via
 *                      `apk add`, in the order they appear (array of
 *                      strings, [] when the job runs no apk add at all)
 *   rules            - a canonical trigger classification (string): one of
 *                      "mr" (runs on every merge-request pipeline),
 *                      "mr-always" (same, plus `when: always` — still runs
 *                      after an earlier verify-stage job already failed),
 *                      "manual" (`when: manual`, no `rules:` block),
 *                      "tag" (the vX.Y.Z / this-project-only tag rule),
 *                      "tag-or-release-branch" (that tag rule OR the
 *                      chore/release-vX.Y.Z branch rule), or
 *                      "default" (no job-level `rules:`/`when:` at all —
 *                      runs whenever the pipeline itself is created, per
 *                      the file's top-level `workflow:` rules)
 *   command          - the job's own `script:` list, EXACTLY, as an array
 *                      of strings — one element per list item, comments
 *                      already excluded (a YAML comment has zero effect on
 *                      what actually runs, so it is not part of this fact
 *                      any more than #340's own prose is); a `- |` literal
 *                      block scalar becomes ONE array element holding its
 *                      dedented multi-line text
 *   successSignature - the exact literal text of this job's own clean-run
 *                      `echo "..."` line, when — and ONLY when — the LAST
 *                      element of `command` invokes exactly one
 *                      `sh`/`bash <script>` (with or without trailing
 *                      flags — earlier `command` elements, e.g. an
 *                      `export ...`/`apk add ...`/`git fetch ...` line, are
 *                      fine and ignored for this purpose); `null` for every
 *                      job outside that shape, and for the one job that IS
 *                      in that shape but whose own "OK: ..." text is built
 *                      from more than one concatenated string literal in
 *                      its source rather than one contiguous line
 *                      (`backfill-report-mined-fields-transport-test`) —
 *                      this script only ever looks for a byte-for-byte
 *                      contiguous match, deliberately, never a second
 *                      string-concatenation-aware reader (this script
 *                      deliberately checks nothing else here — see "WHAT
 *                      REMAINS TRUSTED" below)
 * The checker parses THIS BLOCK ONLY. There is no secondary path that reads
 * the markdown prose beside it, before it, or after it, under any
 * condition — not for a missing field, not for a field this script does not
 * recognize, not as a fallback when the block itself is absent. A missing
 * or unparsable block is a fatal, loud refusal (exit 2), never a silent
 * "nothing to check". This is the structural guarantee #331's model never
 * had: prose sitting next to a correct or incorrect field cannot move the
 * verdict, because nothing here ever reads it. See
 * tests/check-ci-params-drift.test.sh for cases that plant the exact
 * historical bypass phrasings (an unclosed paren, a negated trigger phrase,
 * a corrective-looking parenthetical hiding a live claim) as prose beside
 * BOTH a correct and an incorrect field, and show the verdict is identical
 * either way — proving those four classes structurally impossible here,
 * not merely absent from this run.
 *
 * WHAT THIS SCRIPT MECHANICALLY VERIFIES, PER JOB:
 *   1. EXISTENCE, BOTH DIRECTIONS — every real job in .gitlab-ci.yml has
 *      exactly one `ci-job-facts` entry (`job_no_entry` otherwise), and
 *      every entry names a real job (`entry_no_job` otherwise); a job named
 *      twice in the block is `duplicate_entry`.
 *   2. stage / image — the declared value equals the job's real `stage:`/
 *      `image:` value, exactly (`stage_mismatch` / `image_mismatch`).
 *   3. installs — the declared list equals (as a SET — order does not
 *      matter here, unlike `command` below) the package list this script
 *      finds after an `apk add`/`apk add --no-cache` invocation anywhere in
 *      the job's real `script:` (`installs_mismatch`, reporting both a
 *      false claim and a missing one by name). This is the exact defect
 *      class #331 exists because of — a job wrongly documented as running
 *      `apk add` on `alpine:3.20` when it actually runs on the prebuilt
 *      `agent-core-ci:1` image, and the mirror case, a real `apk add` step
 *      landing with the doc never updated to say so.
 *   4. rules — the declared canonical trigger equals the one this script
 *      derives from the job's own real `rules:`/`when:` block
 *      (`rules_mismatch`). An unrecognized real shape (a `rules:` block
 *      this script's own classifyRules() does not have a bucket for) is
 *      reported by name rather than silently guessed at
 *      (`rules_unrecognized`) — a new rule shape needs this script's own
 *      vocabulary extended, deliberately, not a heuristic stretched to
 *      cover it.
 *   5. command — the declared array equals the job's own real `script:`
 *      list, element for element, in order, comments already excluded on
 *      the real side (`command_mismatch`, naming the first differing
 *      index and both values).
 *   6. successSignature — when declared non-null, its exact text must
 *      appear verbatim somewhere in the ONE script file `command` names
 *      (`tests/<name>.test.sh` for the project's own oracles, or a vendored
 *      script under `.claude/tooling/` for the two non-test-file cases,
 *      `closing-keyword-guard` and `instructions-drift`) — `signature_
 *      missing` if it does not. Declaring a non-null signature for a job
 *      whose `command` does not END in a `sh`/`bash <script>` invocation
 *      is refused outright as a malformed entry (`signature_unsupported_
 *      command`) — this script does not attempt to locate an `OK: ...`
 *      line inside a `for` loop or a multi-line `node scripts/*.cjs ...`
 *      invocation; those jobs must declare `successSignature: null`.
 *
 * WHAT REMAINS TRUSTED, NOT MECHANICALLY VERIFIED (stated here and in this
 * script's own runtime NOTE lines, per this Task's own scope item 4 — a
 * redesign that leaves this boundary vague has not paid for itself):
 *   - `successSignature: null` jobs — every `node scripts/*.cjs` invocation,
 *     every loop-bodied job (`mcp-gitlab-test`'s `for t in
 *     tests/mcp-gitlab-*.test.sh`), and every multi-step publish job
 *     (`publish-release`, `publish-maven-parent`, `contract-check`,
 *     `sync-instructions`) have NO clean-success text checked against
 *     anything at all. A wrong or stale `OK: ...` line quoted in this
 *     project's own prose about one of these jobs (there is none left to
 *     quote — that prose is gone, see below) would not be caught here.
 *   - Any `.gitlab-ci.yml` key this script does not read at all:
 *     `variables:`, `artifacts:`, `interruptible:`, `needs:`/`dependencies:`,
 *     job ORDER, and stage ORDER. None of these are part of the declared
 *     schema and none are compared to anything.
 *   - Whether the `command` a job declares is actually CORRECT — only that
 *     it matches what `.gitlab-ci.yml` says. A job and its own entry could
 *     agree on a script line that is itself wrong (a typo'd flag, a path
 *     that doesn't exist); this script proves the DOCUMENT and the PIPELINE
 *     DEFINITION agree with each other, not that either one is right.
 *   - Everything about a `successSignature`'s own SOURCE file beyond "this
 *     exact string appears somewhere in it" — not that it is inside an
 *     `echo` statement specifically, not that it is on the CLEAN-run path
 *     rather than some other branch, not that it is the ONLY such string in
 *     the file.
 *   - Every fact about a job entirely outside the eight schema keys above —
 *     this script has no opinion on prose ABOUT a job (why it exists, what
 *     Task added it, what it replaced) because it never reads any prose
 *     at all, per the model above. #340 also compressed that prose in §4
 *     itself to short, clearly-labelled "context, not verified" notes,
 *     precisely because nothing here — or anywhere — checks it; keeping it
 *     terse is what keeps it honest about that.
 *
 * Usage:
 *   node scripts/check-ci-params-drift.cjs
 *     [--gitlab-ci <path>]       default: .gitlab-ci.yml under the cwd
 *     [--project-params <path>] default: .claude/project_params.md under cwd
 *     [--repo-root <path>]      default: the cwd — where a successSignature
 *                                check resolves a `tests/...`/`.claude/...`
 *                                script path from
 *   Run from the repository root with no flags for the real check this
 *   Task's own CI job runs. The flags exist so
 *   tests/check-ci-params-drift.test.sh can drive the SAME code path
 *   against synthetic fixtures instead of this repository's real tree.
 *
 * Exit: 0 and a single OK line (plus the NOTE lines above) when every real
 * job has a matching, agreeing entry and vice versa; one FOUND: line per
 * finding and exit 1 otherwise; exit 2 on a fatal parse/schema problem that
 * makes comparison impossible at all (no `ci-job-facts` block, more than
 * one, invalid JSON, or a malformed entry).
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

const RULES_MR = "$CI_PIPELINE_SOURCE == \"merge_request_event\"";

/**
 * core.autocrlf=true (the Git for Windows installer default — see this
 * project's own "Known noise" bullet for the drift guard) materializes
 * every text file in this working tree as CRLF. A bare "." in a JS regex
 * never matches a line terminator, \r included, so an un-normalized CRLF
 * line silently fails every "$"-anchored match this file makes. Every text
 * this script reads is normalized through this ONE function first — never
 * conditionally, never only on Windows — so behaviour is identical on a
 * CRLF working tree and on the CI Linux runner's own LF checkout.
 */
function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

/* ---------------------------------------------------------------------- *
 * .gitlab-ci.yml extraction — real facts, never inferred from prose.
 * ---------------------------------------------------------------------- */

function indentOf(line) {
  let n = 0;
  while (n < line.length && line[n] === ' ') n++;
  return n;
}

function isTopLevelKey(line) {
  return /^[A-Za-z0-9_./-]+:\s*$/.test(line);
}

/**
 * Splits the real .gitlab-ci.yml text into top-level blocks (job name ->
 * raw line array of its own body, exclusive of the "name:" line itself).
 * "stages" and "workflow" are recognized as reserved, non-job top-level
 * keys and excluded from the returned map.
 */
function splitTopLevelBlocks(text) {
  const lines = text.split('\n');
  const boundaries = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length === 0) continue;
    if (line[0] === ' ' || line[0] === '\t' || line[0] === '#') continue;
    if (isTopLevelKey(line)) {
      boundaries.push(i);
    }
  }
  const blocks = new Map();
  for (let b = 0; b < boundaries.length; b++) {
    const startLine = boundaries[b];
    const name = lines[startLine].slice(0, -1).trim();
    const end = b + 1 < boundaries.length ? boundaries[b + 1] : lines.length;
    if (name === 'stages' || name === 'workflow') continue;
    blocks.set(name, lines.slice(startLine + 1, end));
  }
  return blocks;
}

function findField(bodyLines, key) {
  const re = new RegExp('^  ' + key + ':\\s*(.*)$');
  for (const line of bodyLines) {
    const m = line.match(re);
    if (m) return m[1].trim();
  }
  return null;
}

/**
 * Extracts the real "rules:" block (list of {if, when}) plus a job-level
 * bare "when:" (only meaningful when there is no rules: block at all —
 * this file's only such case is sync-instructions' `when: manual`).
 */
function extractRules(bodyLines) {
  const entries = [];
  let jobLevelWhen = null;
  let inRules = false;
  let pendingIf = null;

  for (const line of bodyLines) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const indent = indentOf(line);

    if (indent === 2 && /^rules:\s*$/.test(trimmed)) {
      inRules = true;
      continue;
    }
    if (indent === 2 && /^when:\s*(.+)$/.test(trimmed)) {
      const m = trimmed.match(/^when:\s*(.+)$/);
      jobLevelWhen = m[1].trim();
      inRules = false;
      continue;
    }
    if (inRules && indent === 4) {
      const m = trimmed.match(/^-\s*if:\s*'(.*)'\s*$/);
      if (m) {
        if (pendingIf) entries.push(pendingIf);
        pendingIf = { if: m[1], when: null };
        continue;
      }
      // any other 4-indent line inside "rules:" ends the rules block
      if (pendingIf) entries.push(pendingIf);
      pendingIf = null;
      inRules = false;
      continue;
    }
    if (inRules && indent === 6 && pendingIf) {
      const m = trimmed.match(/^when:\s*(.+)$/);
      if (m) {
        pendingIf.when = m[1].trim();
        continue;
      }
    }
    if (indent <= 2 && inRules) {
      if (pendingIf) entries.push(pendingIf);
      pendingIf = null;
      inRules = false;
    }
  }
  if (pendingIf) entries.push(pendingIf);
  return { entries, jobLevelWhen };
}

function classifyRules(rules) {
  const { entries, jobLevelWhen } = rules;
  if (entries.length === 0) {
    if (jobLevelWhen === 'manual') return 'manual';
    return 'default';
  }
  if (entries.length === 1) {
    const e = entries[0];
    if (e.if === RULES_MR) {
      if (e.when === 'always') return 'mr-always';
      if (e.when === null) return 'mr';
    }
    if (/CI_COMMIT_TAG/.test(e.if) && /CI_PROJECT_ID == "3"/.test(e.if) && e.when === null) {
      return 'tag';
    }
  }
  if (entries.length === 2) {
    const hasTag = entries.some(
      (e) => /CI_COMMIT_TAG/.test(e.if) && /CI_PROJECT_ID == "3"/.test(e.if) && e.when === null,
    );
    const hasReleaseBranch = entries.some(
      (e) =>
        /CI_COMMIT_BRANCH/.test(e.if) &&
        /chore\\\/release-v/.test(e.if) &&
        /CI_PROJECT_ID == "3"/.test(e.if) &&
        e.when === null,
    );
    if (hasTag && hasReleaseBranch) return 'tag-or-release-branch';
  }
  return 'unrecognized:' + JSON.stringify(rules);
}

/**
 * Extracts the real "script:" list as an array of strings, comments
 * excluded — a "- |" literal block scalar collapses to ONE array element
 * holding its own dedented multi-line text.
 */
function extractScript(bodyLines) {
  const items = [];
  let i = 0;
  let inScript = false;

  while (i < bodyLines.length) {
    const line = bodyLines[i];
    const trimmed = line.trim();
    if (!inScript) {
      if (indentOf(line) === 2 && /^script:\s*$/.test(trimmed)) {
        inScript = true;
      }
      i++;
      continue;
    }
    if (trimmed === '') {
      i++;
      continue;
    }
    if (trimmed.startsWith('#')) {
      i++;
      continue;
    }
    const indent = indentOf(line);
    if (indent < 4) break; // dedent out of the script: list entirely

    if (/^-\s*\|\s*$/.test(trimmed)) {
      // literal block scalar: collect subsequent lines until dedent
      i++;
      let baseIndent = null;
      const literalLines = [];
      while (i < bodyLines.length) {
        const l = bodyLines[i];
        if (l.trim() === '') {
          literalLines.push('');
          i++;
          continue;
        }
        const lIndent = indentOf(l);
        if (baseIndent === null) baseIndent = lIndent;
        if (lIndent < baseIndent) break;
        literalLines.push(l.slice(baseIndent));
        i++;
      }
      while (literalLines.length > 0 && literalLines[literalLines.length - 1] === '') {
        literalLines.pop();
      }
      items.push(literalLines.join('\n'));
      continue;
    }

    const m = trimmed.match(/^-\s(.*)$/);
    if (m) {
      items.push(m[1].replace(/\s+$/, ''));
      i++;
      continue;
    }
    // an unrecognized script: line shape — stop rather than guess
    break;
  }
  return items;
}

function extractInstalls(scriptItems) {
  const installs = [];
  for (const item of scriptItems) {
    const m = item.match(/^apk add(?:\s+--no-cache)?\s+(.*)$/);
    if (!m) continue;
    const rest = m[1].replace(/>\s*\/dev\/null\s*$/, '').trim();
    for (const tok of rest.split(/\s+/)) {
      if (tok === '' || tok.startsWith('-')) continue;
      installs.push(tok);
    }
  }
  return installs;
}

function parseGitlabCi(rawText) {
  const text = normalizeNewlines(rawText);
  const blocks = splitTopLevelBlocks(text);
  const jobs = new Map();
  for (const [name, body] of blocks) {
    const stage = findField(body, 'stage');
    const image = findField(body, 'image');
    const rules = extractRules(body);
    const script = extractScript(body);
    jobs.set(name, {
      stage,
      image,
      rulesRaw: rules,
      rules: classifyRules(rules),
      command: script,
      installs: extractInstalls(script),
    });
  }
  return jobs;
}

/* ---------------------------------------------------------------------- *
 * project_params.md §4 extraction — the "ci-job-facts" fenced block ONLY.
 * ---------------------------------------------------------------------- */

const FENCE_OPEN = '```ci-job-facts';
const FENCE_CLOSE = '```';

/**
 * Returns { ok:true, entries } or { ok:false, fatal:<message> }. Never
 * reads a single character of markdown outside the one fenced block it
 * finds — refuses loudly on zero or more than one such block, rather than
 * silently picking one.
 */
function parseManifest(rawText) {
  const text = normalizeNewlines(rawText);
  const openIdx = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === FENCE_OPEN) openIdx.push(i);
  }
  if (openIdx.length === 0) {
    return { ok: false, fatal: `no ${FENCE_OPEN} block found in project_params.md` };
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
    return { ok: false, fatal: `ci-job-facts block is not valid JSON: ${e.message}` };
  }
  if (!Array.isArray(data)) {
    return { ok: false, fatal: 'ci-job-facts block must be a JSON array' };
  }
  return { ok: true, entries: data };
}

const SCHEMA_KEYS = ['job', 'stage', 'image', 'installs', 'rules', 'command', 'successSignature'];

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
  if (typeof entry.job !== 'string' || entry.job === '') problems.push('"job" must be a non-empty string');
  if (typeof entry.stage !== 'string' || entry.stage === '') problems.push('"stage" must be a non-empty string');
  if (typeof entry.image !== 'string' || entry.image === '') problems.push('"image" must be a non-empty string');
  if (!Array.isArray(entry.installs) || !entry.installs.every((x) => typeof x === 'string')) {
    problems.push('"installs" must be an array of strings');
  }
  if (typeof entry.rules !== 'string' || entry.rules === '') problems.push('"rules" must be a non-empty string');
  if (!Array.isArray(entry.command) || entry.command.length === 0 || !entry.command.every((x) => typeof x === 'string')) {
    problems.push('"command" must be a non-empty array of strings');
  }
  if (entry.successSignature !== null && typeof entry.successSignature !== 'string') {
    problems.push('"successSignature" must be a string or null');
  }
  return problems;
}

/* ---------------------------------------------------------------------- *
 * Comparison — the only place declared and real facts ever meet.
 * ---------------------------------------------------------------------- */

function setEq(a, b) {
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.length === sb.length && sa.every((v, i) => v === sb[i]);
}

/**
 * Resolves the ONE script file a job's "command" invokes, when the LAST
 * element of command is a "sh"/"bash <path> [args...]" line — returns the
 * path, or null when command does not end in that shape (a
 * successSignature on such a job is refused as malformed by the caller,
 * never silently skipped here). Earlier elements (an `export ...`, a
 * `git fetch ...`, an `apk add ...`) are allowed and ignored for this
 * purpose — only the final, actually-run script matters for locating its
 * own clean-success text.
 */
function singleInvocationPath(command) {
  if (command.length === 0) return null;
  const last = command[command.length - 1];
  const m = last.match(/^(sh|bash)\s+(\S+)(?:\s|$)/);
  return m ? m[2] : null;
}

function compare(manifestEntries, realJobs, repoRoot) {
  const findings = [];
  const byJob = new Map();

  for (const entry of manifestEntries) {
    const problems = validateEntry(entry);
    if (problems.length > 0) {
      findings.push({
        kind: 'malformed_entry',
        job: entry && entry.job ? entry.job : '(unnamed)',
        detail: problems.join('; '),
      });
      continue;
    }
    if (byJob.has(entry.job)) {
      findings.push({ kind: 'duplicate_entry', job: entry.job });
      continue;
    }
    if (entry.successSignature !== null && singleInvocationPath(entry.command) === null) {
      findings.push({
        kind: 'signature_unsupported_command',
        job: entry.job,
        detail: 'successSignature is non-null but command does not end in a "sh|bash <path>" invocation',
      });
      continue;
    }
    byJob.set(entry.job, entry);
  }

  for (const job of realJobs.keys()) {
    if (!byJob.has(job)) findings.push({ kind: 'job_no_entry', job });
  }
  for (const job of byJob.keys()) {
    if (!realJobs.has(job)) findings.push({ kind: 'entry_no_job', job });
  }

  for (const [job, entry] of byJob) {
    const real = realJobs.get(job);
    if (!real) continue;

    if (entry.stage !== real.stage) {
      findings.push({ kind: 'stage_mismatch', job, detail: `declared "${entry.stage}", real "${real.stage}"` });
    }
    if (entry.image !== real.image) {
      findings.push({ kind: 'image_mismatch', job, detail: `declared "${entry.image}", real "${real.image}"` });
    }
    if (!setEq(entry.installs, real.installs)) {
      findings.push({
        kind: 'installs_mismatch',
        job,
        detail: `declared [${entry.installs.join(', ')}], real [${real.installs.join(', ')}]`,
      });
    }
    if (real.rules.startsWith('unrecognized:')) {
      findings.push({ kind: 'rules_unrecognized', job, detail: real.rules });
    } else if (entry.rules !== real.rules) {
      findings.push({ kind: 'rules_mismatch', job, detail: `declared "${entry.rules}", real "${real.rules}"` });
    }
    if (entry.command.length !== real.command.length) {
      findings.push({
        kind: 'command_mismatch',
        job,
        detail: `declared ${entry.command.length} script line(s), real ${real.command.length}`,
      });
    } else {
      for (let i = 0; i < entry.command.length; i++) {
        if (entry.command[i] !== real.command[i]) {
          findings.push({
            kind: 'command_mismatch',
            job,
            detail: `line ${i}: declared [${entry.command[i]}], real [${real.command[i]}]`,
          });
          break;
        }
      }
    }
    if (entry.successSignature !== null) {
      const scriptPath = singleInvocationPath(entry.command);
      const fullPath = path.isAbsolute(scriptPath) ? scriptPath : path.join(repoRoot, scriptPath);
      let source = null;
      try {
        source = normalizeNewlines(fs.readFileSync(fullPath, 'utf8'));
      } catch (e) {
        findings.push({ kind: 'signature_missing', job, detail: `script not found: ${scriptPath}` });
      }
      if (source !== null && !source.includes(entry.successSignature)) {
        findings.push({ kind: 'signature_missing', job, detail: `not found verbatim in ${scriptPath}` });
      }
    }
  }

  return findings;
}

function formatFinding(f) {
  return `${f.kind}\t${f.job}${f.detail ? '\t' + f.detail : ''}`;
}

/* ---------------------------------------------------------------------- *
 * CLI
 * ---------------------------------------------------------------------- */

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  let gitlabCiPath = path.join(process.cwd(), '.gitlab-ci.yml');
  let projectParamsPath = path.join(process.cwd(), '.claude', 'project_params.md');
  let repoRoot = process.cwd();

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--gitlab-ci') {
      gitlabCiPath = argv[++i];
    } else if (argv[i] === '--project-params') {
      projectParamsPath = argv[++i];
    } else if (argv[i] === '--repo-root') {
      repoRoot = argv[++i];
    } else {
      process.stderr.write(`ERROR: unrecognized argument: ${argv[i]}\n`);
      usage();
    }
  }

  if (!fs.existsSync(gitlabCiPath)) {
    process.stderr.write(`ERROR: .gitlab-ci.yml not found at ${gitlabCiPath}\n`);
    process.exit(2);
  }
  if (!fs.existsSync(projectParamsPath)) {
    process.stderr.write(`ERROR: project_params.md not found at ${projectParamsPath}\n`);
    process.exit(2);
  }

  const realJobs = parseGitlabCi(fs.readFileSync(gitlabCiPath, 'utf8'));
  const manifest = parseManifest(fs.readFileSync(projectParamsPath, 'utf8'));

  if (!manifest.ok) {
    process.stderr.write(`ERROR: ${manifest.fatal}\n`);
    process.exit(2);
  }

  const findings = compare(manifest.entries, realJobs, repoRoot);

  process.stdout.write(
    'NOTE: not mechanically checked — successSignature:null jobs (node scripts/*.cjs invocations, ' +
      'loop-bodied jobs, multi-step publish jobs) have no clean-run text verified at all\n',
  );
  process.stdout.write(
    'NOTE: not mechanically checked — .gitlab-ci.yml keys outside stage/image/installs/rules/script: ' +
      'variables:, artifacts:, interruptible:, needs:/dependencies:, job order, stage order\n',
  );
  process.stdout.write(
    'NOTE: not mechanically checked — whether a matching declared/real command is itself CORRECT, only ' +
      'that the document and the pipeline definition agree with each other\n',
  );

  if (findings.length === 0) {
    process.stdout.write(
      `OK: ${manifest.entries.length} ci-job-facts entries match .gitlab-ci.yml exactly ` +
        `(${realJobs.size} real job(s), field-by-field: stage, image, installs, rules, command, ` +
        'successSignature where declared)\n',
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
  parseGitlabCi,
  parseManifest,
  validateEntry,
  classifyRules,
  extractScript,
  extractInstalls,
  extractRules,
  compare,
  singleInvocationPath,
  FENCE_OPEN,
  FENCE_CLOSE,
};

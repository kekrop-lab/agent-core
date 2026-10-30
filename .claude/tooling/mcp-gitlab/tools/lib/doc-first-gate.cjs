// VENDORED from agent-core@v2.19.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/doc-first-gate.cjs — the doc-first merge-gate legs (agent-core
 * Task #749, child of Issue #746): the mechanical half of the stack/docs
 * layer's doc-first workflow, evaluated by BOTH `mr_merge` and
 * `mr_merge_checks` through `merge-gate.cjs`'s `evaluateDocFirstLegs`
 * wrapper. The contract it implements is `stack/docs/docs-facts.md` §15.5
 * (checks 1-6) and §15.6 (the honest limits); where this file and that
 * contract disagree, the contract wins. This module owns the gathering of
 * the inputs and the decisions; it renders nothing (the two callers do).
 *
 * ACTIVATION. The legs apply only when `.claude/docs-facts.json` exists at
 * the MR head (the layer is selected). Absent -> every leg is reported
 * `not-applicable`, never a pass and never a block, so a project that did not
 * select the layer sees no behaviour change at all. Any OTHER read failure
 * of that file (not a 404) fails the leg set closed ("doc-first-inputs"):
 * "could not tell whether the layer is on" must never read as "off".
 *
 * RULE NAMES (one leg each, in this evaluation order):
 *   doc-first-branch          check 6 — branch/kind resolution
 *   doc-first-code-needs-docs check 1 — feature: code change needs a fact-file change
 *   doc-first-facts-first     check 2 — fact-file commit precedes every code commit
 *   doc-first-author          check 3 — fact-file commits authored by the Tech-Writer
 *   doc-first-req-coverage    check 4 — added/changed req facts have a test reference
 *   doc-first-bug-evidence    check 5 — bug: a new test reference to an existing fact
 *   doc-first-bug-facts-kept  check 11 (Task #818, #827) — bug: no fact added, removed, edited or demoted (measured over the locks)
 *   doc-first-existing-facts-kept check 9 — chore: no existing fact edited or removed
 *   doc-first-change-facts    check 10 — change: at least one fact edited or removed and none added; change and feature: every edited or removed fact listed in the Task's Facts field
 *   doc-first-feature-adds-fact (Task #827) — feature: at least one fact added
 *   chore-no-behaviour-change (Task #801) — chore: the Reviewer's no-behaviour-change verdict label
 *   bug-confirmed             check 8 (Task #818) — bug: the Reviewer's bug verdict label
 *   doc-first-inputs          not a contract check: an input could not be read/parsed
 *
 * TECH-WRITER IDENTITY (MCP-MR-17). The commit email is `roles["tech-writer"].email`
 * (policy.cjs validates the optional `email` key); it is never hardcoded here and
 * never taken from the config the server loaded at start. It is read at check time
 * from the project config file (same repository path the server loads its own from)
 * at the tip of the MR's TARGET branch. Only when `.claude/docs-facts.json` is
 * absent at that tip (the MR itself introduces the docs layer) is it read at the
 * MR head instead; otherwise the MR head's config is never consulted, so an MR
 * cannot name its own author as the Tech-Writer. A non-404 read error or an
 * unparseable config fails closed as `doc-first-inputs`. Absent in the chosen
 * source while a fact-file commit exists -> `doc-first-author` fails naming that
 * key, never a guess.
 *
 * BRANCH SET. Reuses policy.cjs's `validateBranchName` (the shipped defaults
 * plus `naming["extra-branches"]`), never a second list. `matched ===
 * "task-branch"` is a task branch; any other match is a declared non-task
 * branch (check 3 only); no match is refused.
 *
 * ASSETS (agent-core Task #750). A fact's design mockups are recorded in the lock as
 * `facts.<ID>.assets` (path -> content hash; contract section 1.1). A fact whose
 * `assets` differ between the base and the head lock counts as a changed fact for
 * check 4 (the same "added or changed req fact" definition), and a path that is an
 * asset of any fact in either lock is a fact file for checks 1-3, never a code
 * change. External links are not in the lock, so they never count. The lock is
 * therefore read in every mode (the asset paths are needed by checks 1-3); an
 * ABSENT head lock is an empty lock where neither check 4 nor 5 applies, and a
 * malformed one fails the leg set closed as always.
 *
 * MERGE COMMITS are excluded from checks 2/3 (§15.5 definitions): a commit
 * with more than one parent is never fetched or counted, which is also the
 * honest limit §15.6 records for a fact change hidden in a conflict
 * resolution.
 *
 * Every function here is read-only (GETs only).
 */

'use strict';

const path = require('path');

const ctxLib = require('../../context.cjs');
const { restPaginated } = require('../../gitlab.cjs');
const policy = require('../../policy.cjs');
// Pure (no require of its own): the one parser of the Task's Facts field, shared with the admission check.
const { parseFacts } = require('./facts-field.cjs');

const DOCS_FACTS_CONFIG_PATH = '.claude/docs-facts.json';
const TECH_WRITER_ROLE = 'tech-writer';
// Reviewer sign-off label a chore MR needs under the layer (MCP-MR-22); lives on the MR like review::approved.
const CHORE_VERDICT_LABEL = policy.REVIEW_NO_BEHAVIOUR_CHANGE_LABEL;
// Reviewer sign-off label a bug MR needs under the layer (MCP-MR-29); same lifetime and exemptions as the chore one.
const BUG_VERDICT_LABEL = policy.REVIEW_BUG_CONFIRMED_LABEL;

const RULE = {
  branch: 'doc-first-branch',
  codeNeedsDocs: 'doc-first-code-needs-docs',
  factsFirst: 'doc-first-facts-first',
  author: 'doc-first-author',
  reqCoverage: 'doc-first-req-coverage',
  bugEvidence: 'doc-first-bug-evidence',
  bugFactsKept: 'doc-first-bug-facts-kept',
  existingFactsKept: 'doc-first-existing-facts-kept',
  changeFacts: 'doc-first-change-facts',
  featureAddsFact: 'doc-first-feature-adds-fact',
  choreVerdict: 'chore-no-behaviour-change',
  bugVerdict: 'bug-confirmed',
  inputs: 'doc-first-inputs',
};

// Which checks (by rule) apply to which resolved mode — §15.5 check 6.
const APPLICABLE = {
  feature: [RULE.codeNeedsDocs, RULE.factsFirst, RULE.author, RULE.reqCoverage, RULE.changeFacts, RULE.featureAddsFact],
  change: [RULE.codeNeedsDocs, RULE.factsFirst, RULE.author, RULE.reqCoverage, RULE.changeFacts],
  bug: [RULE.factsFirst, RULE.author, RULE.reqCoverage, RULE.bugEvidence, RULE.bugFactsKept],
  chore: [RULE.author, RULE.reqCoverage, RULE.existingFactsKept],
  declared: [RULE.author],
};

const LEG_ORDER = [
  RULE.branch, RULE.codeNeedsDocs, RULE.factsFirst, RULE.author, RULE.reqCoverage, RULE.bugEvidence,
  RULE.bugFactsKept, RULE.existingFactsKept, RULE.changeFacts, RULE.featureAddsFact, RULE.choreVerdict, RULE.bugVerdict,
];

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}
function fail(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}
function notApplicable(rule, reason) {
  return { ok: true, rule, notApplicable: true, reason };
}

function allNotApplicable(reason) {
  return LEG_ORDER.map((rule) => ({ leg: rule, result: notApplicable(rule, reason) }));
}

function inputsFailure(reason, extra) {
  return [{ leg: RULE.inputs, result: fail(RULE.inputs, reason, extra) }];
}

/** Reads one raw file at a ref. Resolves `{text}` or `{absent:true}` (404); any other failure throws. */
async function readRaw(client, projectId, filePath, ref) {
  try {
    const res = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, `/repository/files/${encodeURIComponent(filePath)}/raw`),
      query: { ref },
    });
    return { text: typeof res.text === 'string' ? res.text : '' };
  } catch (err) {
    if (err && err.statusCode === 404) return { absent: true };
    throw err;
  }
}

// Same normalization as the layer script's normalizeRelPath: posix-normalize, drop trailing
// slashes, an empty result is the repository root ".". A configured path with a backslash is
// rejected by the script itself, so it is only folded here.
function normRel(p) {
  return path.posix.normalize(String(p).replace(/\\/g, '/')).replace(/\/+$/, '') || '.';
}
const normDir = normRel;
const normFile = normRel;

/** Parses `.claude/docs-facts.json` into the three path settings this gate needs, with the layer's own defaults. Throws a descriptive Error on a malformed value. */
function parseDocsConfig(text) {
  let cfg;
  try {
    cfg = JSON.parse(text);
  } catch (err) {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} is not valid JSON: ${err.message}`);
  }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} must be a JSON object`);
  }
  const docsPaths = cfg.docsPaths === undefined ? ['docs'] : cfg.docsPaths;
  if (!Array.isArray(docsPaths) || docsPaths.length === 0 || docsPaths.some((d) => typeof d !== 'string' || d.trim() === '')) {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} "docsPaths" must be a non-empty array of directory paths`);
  }
  const lockPath = cfg.lockPath === undefined ? 'docs/facts.lock' : cfg.lockPath;
  if (typeof lockPath !== 'string' || lockPath.trim() === '') {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} "lockPath" must be a non-empty file path`);
  }
  const translationPath = cfg.translationPath === undefined ? 'docs-translated' : cfg.translationPath;
  if (typeof translationPath !== 'string' || translationPath.trim() === '') {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} "translationPath" must be a non-empty directory path`);
  }
  if (normDir(translationPath) === '.') {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} "translationPath" must not be the repository root`);
  }
  return {
    docsPaths: docsPaths.map(normDir),
    lockPath: normFile(lockPath),
    translationPath: normDir(translationPath),
  };
}

/** Parses a lock file's text into `{facts, tests}`; a missing text is an empty lock (§15.5 inputs). Throws on a malformed lock. */
function parseLock(text, what) {
  if (text === null) return { facts: {}, tests: {} };
  let lock;
  try {
    lock = JSON.parse(text);
  } catch (err) {
    throw new Error(`the lock file at ${what} is not valid JSON: ${err.message}`);
  }
  if (!lock || typeof lock !== 'object' || !lock.facts || typeof lock.facts !== 'object' || !lock.tests || typeof lock.tests !== 'object') {
    throw new Error(`the lock file at ${what} has no "facts"/"tests" objects`);
  }
  // A lock checks 4/5 would silently misread is malformed (contract section 4.2): the wrong version, or
  // a fact entry without a valid fingerprint/kind (a lock written before kind was recorded).
  if (lock.version !== 1) {
    throw new Error(`the lock file at ${what} has version ${JSON.stringify(lock.version)}, expected 1`);
  }
  for (const [id, entry] of Object.entries(lock.facts)) {
    if (!entry || typeof entry !== 'object' || !/^[0-9a-f]{16}$/.test(entry.fingerprint) || (entry.kind !== 'req' && entry.kind !== 'info')) {
      throw new Error(`the lock file at ${what} has a malformed entry for fact ${id} (needs a 16-hex fingerprint and kind "req" or "info"; re-run docs-facts init/accept)`);
    }
    // Optional repo-file asset hashes (path -> 16-hex), absent for a fact without assets.
    if ('assets' in entry) {
      const a = entry.assets;
      const bad = !a || typeof a !== 'object' || Array.isArray(a) ||
        Object.entries(a).some(([p, h]) => p === '' || typeof h !== 'string' || !/^[0-9a-f]{16}$/.test(h));
      if (bad) {
        throw new Error(`the lock file at ${what} has a malformed "assets" for fact ${id} (needs an object of non-empty path to 16-hex hash; re-run docs-facts init/accept)`);
      }
    }
  }
  for (const [file, ids] of Object.entries(lock.tests)) {
    if (!ids || typeof ids !== 'object' || Array.isArray(ids)) {
      throw new Error(`the lock file at ${what} has a malformed tests entry for ${file}`);
    }
  }
  return { facts: lock.facts, tests: lock.tests };
}

/** The repo-file asset map of one lock fact entry (path -> hash); empty when the entry has none. */
function assetsOf(entry) {
  return entry && entry.assets && typeof entry.assets === 'object' ? entry.assets : {};
}

/** True when two asset maps hold exactly the same paths with the same hashes. */
function sameAssets(a, b) {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((p) => Object.prototype.hasOwnProperty.call(b, p) && b[p] === a[p]);
}

/** Every path that is an asset of some fact in any of the given parsed locks. */
function assetPathsOf(...locks) {
  const out = new Set();
  for (const lock of locks) {
    for (const entry of Object.values(lock.facts)) for (const p of Object.keys(assetsOf(entry))) out.add(normFile(p));
  }
  return out;
}

function classifier(config, assetPaths) {
  const assets = assetPaths || new Set();
  const inTranslation = (p) => p === config.translationPath || p.startsWith(`${config.translationPath}/`);
  // Case-insensitive extension and "." as a docs root, both exactly as the layer script governs files.
  // An asset file is handled as a fact file (checks 1-3) and is never a code change, even where it lies
  // under a code directory.
  const isFactFile = (p) =>
    assets.has(p) || (/\.md$/i.test(p) && !inTranslation(p) && config.docsPaths.some((d) => d === '.' || p.startsWith(`${d}/`)));
  const isCodeChange = (p) => !isFactFile(p) && p !== config.lockPath && !inTranslation(p);
  return { isFactFile, isCodeChange };
}

function pathsOfDiff(diffs) {
  const out = new Set();
  for (const d of diffs) {
    for (const p of [d && d.new_path, d && d.old_path]) {
      if (typeof p === 'string' && p !== '') out.add(normFile(p));
    }
  }
  return [...out];
}

/** Reads the MR diff's changed paths (base..head), refusing a list that cannot be confirmed complete (the same defense the not-applicable-diff leg applies). */
async function readMrDiffPaths({ client, projectId, mr, mrIid }) {
  const refs = mr.diff_refs || {};
  const res = await client.rest({
    method: 'GET',
    path: ctxLib.projectPath(projectId, '/repository/compare'),
    query: { from: refs.base_sha, to: refs.head_sha },
  });
  const diffs = Array.isArray(res.json && res.json.diffs) ? res.json.diffs : [];
  const raw = mr.changes_count;
  if (typeof raw !== 'string' || raw === '' || /\+\s*$/.test(raw.trim()) || Number(raw) !== diffs.length) {
    throw new Error(
      `MR !${mrIid}: repository/compare returned ${diffs.length} changed file(s) but the MR's own changes_count is ` +
        `${JSON.stringify(raw)} — the file list cannot be confirmed complete, so the doc-first checks refuse rather than trust it`,
    );
  }
  return pathsOfDiff(diffs);
}

/** MR commits, oldest first, non-merge only, each with its touched paths. */
async function readMrCommits({ client, projectId, mrIid }) {
  const all = await restPaginated(client, ctxLib.projectPath(projectId, `/merge_requests/${mrIid}/commits`));
  // The API answers newest first; the order rule (check 2) needs oldest first.
  const oldestFirst = all.slice().reverse();
  const commits = [];
  for (const c of oldestFirst) {
    if (!c || typeof c.id !== 'string') continue;
    if (Array.isArray(c.parent_ids) && c.parent_ids.length > 1) continue; // merge commit — excluded (§15.5)
    // eslint-disable-next-line no-await-in-loop -- one commit at a time keeps the request count predictable
    const diffs = await restPaginated(client, ctxLib.projectPath(projectId, `/repository/commits/${c.id}/diff`));
    commits.push({
      sha: c.id,
      short: c.short_id || c.id.slice(0, 8),
      title: c.title || '',
      authorEmail: typeof c.author_email === 'string' ? c.author_email : '',
      paths: pathsOfDiff(diffs),
    });
  }
  return commits;
}

/** Resolves the Task kind for a `task/<iid>-...` branch from its `kind::` label. Returns `{kind}` or `{reason}`. */
async function readTaskKind({ client, projectId, branch }) {
  const m = /^task\/(\d+)-/.exec(branch);
  if (!m) return { reason: `branch "${branch}" carries no Task iid` };
  const iid = Number(m[1]);
  let res;
  try {
    res = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/issues/${iid}`) });
  } catch (err) {
    return { reason: `could not read Task #${iid} named by branch "${branch}": ${err.message}` };
  }
  const labels = Array.isArray(res.json && res.json.labels) ? res.json.labels : [];
  const kinds = labels.filter((l) => typeof l === 'string' && l.startsWith('kind::'));
  if (kinds.length !== 1) {
    return { reason: `Task #${iid} (branch "${branch}") carries ${kinds.length} kind:: label(s), expected exactly one` };
  }
  const value = kinds[0].slice('kind::'.length);
  const valid = policy.validateKind(value);
  if (!valid.ok) {
    return { reason: `Task #${iid}'s label "${kinds[0]}": ${valid.reason}` };
  }
  // A layer kind selects the legs of the core kind it follows (VEN-KIND-4); a core kind follows itself.
  const followed = policy.effectiveKind(value);
  // The description rides along: the Facts field (MCP-MR-35) is read from this same response, so it is as fresh as the kind.
  const description = res.json && typeof res.json.description === 'string' ? res.json.description : '';
  return { kind: followed, label: value, iid, description };
}

/**
 * Added, edited and removed facts between two parsed locks (MCP-MR-32): measured over the locks, never the diff text,
 * either fact kind. Edited = a different body fingerprint, or kind req -> info (a demotion drops the coverage
 * obligation, so it must be a visible decision). kind info -> req, depends and assets are metadata, never an edit.
 */
function factChanges(baseLock, headLock) {
  const edited = [];
  const removed = [];
  const added = Object.keys(headLock.facts).filter((id) => !Object.prototype.hasOwnProperty.call(baseLock.facts, id));
  for (const id of Object.keys(baseLock.facts)) {
    const b = baseLock.facts[id];
    const h = headLock.facts[id];
    if (!h) removed.push(id);
    else if (b.fingerprint !== h.fingerprint || (b.kind === 'req' && h.kind === 'info')) edited.push(id);
  }
  return { added: added.sort(), edited: edited.sort(), removed: removed.sort() };
}

function listText(items, max) {
  const shown = items.slice(0, max || 10);
  return shown.join(', ') + (items.length > shown.length ? `, ... (${items.length - shown.length} more)` : '');
}

/**
 * Resolves the Tech-Writer commit email for one MR (MCP-MR-17). Resolves
 * `{email}` (a string, or undefined when the chosen source declares none);
 * throws on a non-404 read error or an unparseable config (the caller fails
 * closed as doc-first-inputs).
 */
async function resolveTechWriterEmail({ client, projectId, mr, headRef }) {
  const target = mr.target_branch;
  if (typeof target !== 'string' || target === '') {
    throw new Error('the MR reports no "target_branch" to read the Tech-Writer email at');
  }
  // Resolve the target's CURRENT tip once and read both the marker and the config at that sha, so a tip that
  // moves between the two reads cannot mix two commits into one decision.
  const branchRes = await client.rest({
    method: 'GET',
    path: ctxLib.projectPath(projectId, `/repository/branches/${encodeURIComponent(target)}`),
  });
  const tipSha = branchRes && branchRes.json && branchRes.json.commit && branchRes.json.commit.id;
  if (typeof tipSha !== 'string' || tipSha === '') throw new Error(`the tip of target branch "${target}" could not be resolved`);
  const layerAtTarget = await readRaw(client, projectId, DOCS_FACTS_CONFIG_PATH, tipSha);
  // Adoption: the target has no docs layer yet, so the MR head is the only config that can name the Tech-Writer.
  const ref = layerAtTarget.absent ? headRef : tipSha;
  const configPath = ctxLib.getProjectConfigRepoPath();
  const raw = await readRaw(client, projectId, configPath, ref);
  if (raw.absent) return { email: undefined };
  let parsed;
  try {
    parsed = JSON.parse(raw.text);
  } catch (err) {
    throw new Error(`${configPath} at ${ref} is not valid JSON: ${err.message}`);
  }
  const role = parsed && parsed.roles && parsed.roles[TECH_WRITER_ROLE];
  return { email: role && typeof role.email === 'string' ? role.email : undefined };
}

/**
 * Evaluates every doc-first leg for one MR. Returns an array of
 * `{leg, result}` where `result` is a merge-gate leg result
 * (`{ok, rule, reason?, notApplicable?, ...extra}`), in evaluation order.
 * Never throws on an input problem: it returns a single failing
 * "doc-first-inputs" entry instead. `naming` is the project config's
 * `naming` object; the Tech-Writer email is resolved here (see TECH-WRITER IDENTITY).
 */
async function evaluateDocFirstLegs({ client, projectId, mr, mrIid, naming }) {
  const refs = mr.diff_refs || {};
  const headRef = typeof refs.head_sha === 'string' && refs.head_sha !== '' ? refs.head_sha : mr.sha;
  const baseRef = refs.base_sha;
  if (typeof headRef !== 'string' || headRef === '') {
    return inputsFailure(`MR !${mrIid} reports no head sha (diff_refs.head_sha / sha) to read ${DOCS_FACTS_CONFIG_PATH} at.`);
  }

  let configRaw;
  try {
    configRaw = await readRaw(client, projectId, DOCS_FACTS_CONFIG_PATH, headRef);
  } catch (err) {
    return inputsFailure(`could not tell whether the stack/docs layer is selected: reading ${DOCS_FACTS_CONFIG_PATH} at ${headRef} failed: ${err.message}`);
  }
  if (configRaw.absent) {
    return allNotApplicable(`no ${DOCS_FACTS_CONFIG_PATH} at the MR head — the stack/docs layer is not selected for this project`);
  }

  let config;
  try {
    config = parseDocsConfig(configRaw.text);
  } catch (err) {
    return inputsFailure(err.message);
  }

  // ---- check 6: branch rule ------------------------------------------------
  const branch = mr.source_branch;
  const branchCheck = policy.validateBranchName(branch, naming);
  if (!branchCheck.ok) {
    const legs = allNotApplicable('not evaluated: the branch rule refused this MR');
    legs[0] = {
      leg: RULE.branch,
      result: fail(
        RULE.branch,
        `MR !${mrIid}'s source branch "${branch}" is outside this project's declared branch set, so its doc-first kind ` +
          `cannot be decided (check 6): ${branchCheck.reason} Fix: use a declared branch pattern, or declare the ` +
          'branch in the project config under naming["extra-branches"].',
        { branch },
      ),
    };
    return legs;
  }

  let mode;
  let branchOk;
  let taskDescription = '';
  let taskIid = null;
  if (branchCheck.matched === 'task-branch') {
    const k = await readTaskKind({ client, projectId, branch });
    if (!k.kind) {
      const legs = allNotApplicable('not evaluated: the branch rule refused this MR');
      legs[0] = {
        leg: RULE.branch,
        result: fail(
          RULE.branch,
          `MR !${mrIid}'s Task kind cannot be resolved (check 6): ${k.reason}. Fix: give the Task exactly one kind:: ` +
            `label from the accepted set (${policy.acceptedKinds().join(', ')}; ${policy.KIND_DECLARED_IN}); the gate never guesses a kind.`,
          { branch },
        ),
      };
      return legs;
    }
    mode = k.kind;
    taskDescription = k.description;
    taskIid = k.iid;
    branchOk = ok(RULE.branch, { branch, mode, taskIid: k.iid });
  } else {
    mode = 'declared';
    branchOk = ok(RULE.branch, { branch, mode, matched: branchCheck.matched });
  }

  const active = new Set(APPLICABLE[mode]);
  const skip = (rule) => notApplicable(rule, `does not apply to ${mode === 'declared' ? `a declared non-task branch (${branchCheck.matched})` : `a kind::${mode} Task`} (§15.5 check 6)`);

  // The Task's Facts field, as it is now (MCP-MR-35): read by the bug-evidence and change-facts legs only (change and feature). An absent
  // block is an empty list; a malformed one cannot be trusted either way, so the leg set fails closed.
  let taskFacts = [];
  if (mode === 'bug' || mode === 'change' || mode === 'feature') {
    const parsed = parseFacts(taskDescription);
    if (!parsed.ok) {
      return inputsFailure(`MR !${mrIid}: the Facts field of Task #${taskIid} is malformed, so the kind::${mode} legs cannot read it: ${parsed.reason}`);
    }
    taskFacts = parsed.value === null ? [] : parsed.value;
  }

  // ---- gather inputs -------------------------------------------------------
  let commits;
  let diffPaths = null;
  let headLock = null;
  let baseLock = null;
  try {
    commits = await readMrCommits({ client, projectId, mrIid });
    const needsDiff = active.has(RULE.codeNeedsDocs) || active.has(RULE.factsFirst);
    if (needsDiff) diffPaths = await readMrDiffPaths({ client, projectId, mr, mrIid });
    // Read in every mode: the asset paths in either lock decide what is a fact file (checks 1-3). Only
    // checks 4/5 need the head lock to exist.
    const lockRequired = active.has(RULE.reqCoverage) || active.has(RULE.bugEvidence);
    const headRaw = await readRaw(client, projectId, config.lockPath, headRef);
    if (headRaw.absent && lockRequired) throw new Error(`the lock file ${config.lockPath} does not exist at the MR head ${headRef} (run docs-facts init/accept)`);
    headLock = parseLock(headRaw.absent ? null : headRaw.text, `${config.lockPath}@head`);
    if (typeof baseRef === 'string' && baseRef !== '') {
      const baseRaw = await readRaw(client, projectId, config.lockPath, baseRef);
      baseLock = parseLock(baseRaw.absent ? null : baseRaw.text, `${config.lockPath}@base`);
    } else {
      baseLock = parseLock(null, 'base');
    }
  } catch (err) {
    return inputsFailure(`MR !${mrIid}: a doc-first input could not be read: ${err.message}`);
  }

  const cls = classifier(config, assetPathsOf(headLock, baseLock));
  const factCommits = commits.filter((c) => c.paths.some(cls.isFactFile));
  const results = [{ leg: RULE.branch, result: branchOk }];

  // ---- check 1: code needs docs (feature) -----------------------------------
  if (!active.has(RULE.codeNeedsDocs)) {
    results.push({ leg: RULE.codeNeedsDocs, result: skip(RULE.codeNeedsDocs) });
  } else {
    const code = diffPaths.filter(cls.isCodeChange);
    const facts = diffPaths.filter(cls.isFactFile);
    results.push({
      leg: RULE.codeNeedsDocs,
      result:
        code.length > 0 && facts.length === 0
          ? fail(
              RULE.codeNeedsDocs,
              `MR !${mrIid} (${mode}): code changed without docs (check 1): ${listText(code)} changed and no fact file did. ` +
                'Fix: hand the requirement to the Tech-Writer, who adds or changes the facts in this same branch before the code.',
              { codePaths: code },
            )
          : ok(RULE.codeNeedsDocs, { codeChanges: code.length, factFileChanges: facts.length }),
    });
  }

  // ---- check 2: facts first --------------------------------------------------
  if (!active.has(RULE.factsFirst)) {
    results.push({ leg: RULE.factsFirst, result: skip(RULE.factsFirst) });
  } else {
    const diffHasFact = diffPaths.some(cls.isFactFile);
    const diffHasCode = diffPaths.some(cls.isCodeChange);
    const firstFact = commits.findIndex((c) => c.paths.some(cls.isFactFile));
    const codeIdx = commits.map((c, i) => (c.paths.some(cls.isCodeChange) ? i : -1)).filter((i) => i >= 0);
    let result;
    if (!diffHasFact || !diffHasCode || firstFact < 0 || codeIdx.length === 0) {
      result = ok(RULE.factsFirst, { applies: false });
    } else {
      const early = codeIdx.filter((i) => i <= firstFact).map((i) => commits[i]);
      result =
        early.length === 0
          ? ok(RULE.factsFirst, { firstFactCommit: commits[firstFact].sha })
          : fail(
              RULE.factsFirst,
              `MR !${mrIid} did not put its facts first (check 2): the first commit touching a fact file is ` +
                `${commits[firstFact].short}, but code-changing commit(s) ${early.map((c) => c.short).join(', ')} are not later than it ` +
                '(a single commit touching both does not count). Fix: reorder so a commit changing only facts (and the lock/translation) ' +
                'precedes every commit that changes code.',
              { firstFactCommit: commits[firstFact].sha, offendingCommits: early.map((c) => c.sha) },
            );
    }
    results.push({ leg: RULE.factsFirst, result });
  }

  // ---- check 3: author --------------------------------------------------------
  // Resolved only when there is something to check, so an MR without fact-file commits costs no extra reads.
  let techWriterEmail;
  if (active.has(RULE.author) && factCommits.length > 0) {
    try {
      ({ email: techWriterEmail } = await resolveTechWriterEmail({ client, projectId, mr, headRef }));
    } catch (err) {
      return inputsFailure(`could not read the Tech-Writer commit email (check 3, MCP-MR-17): ${err.message}`);
    }
  }
  if (!active.has(RULE.author)) {
    results.push({ leg: RULE.author, result: skip(RULE.author) });
  } else if (factCommits.length === 0) {
    results.push({ leg: RULE.author, result: ok(RULE.author, { factFileCommits: 0 }) });
  } else if (typeof techWriterEmail !== 'string' || techWriterEmail.trim() === '') {
    results.push({
      leg: RULE.author,
      result: fail(
        RULE.author,
        `MR !${mrIid} has commit(s) touching fact files (${factCommits.map((c) => c.short).join(', ')}) but the project config ` +
          `declares no Tech-Writer commit email (check 3). Fix: add "email" to roles["${TECH_WRITER_ROLE}"] in the project config ` +
          '(the commit email recorded for that role in project_params.md).',
        { factCommits: factCommits.map((c) => c.sha) },
      ),
    });
  } else {
    const want = techWriterEmail.trim().toLowerCase();
    const bad = factCommits.filter((c) => c.authorEmail.toLowerCase() !== want);
    results.push({
      leg: RULE.author,
      result:
        bad.length === 0
          ? ok(RULE.author, { factFileCommits: factCommits.length })
          : fail(
              RULE.author,
              `MR !${mrIid} has fact-file commit(s) not authored by the Tech-Writer (check 3): ` +
                `${bad.map((c) => `${c.short} (author ${JSON.stringify(c.authorEmail)})`).join(', ')}; expected author email ` +
                `${JSON.stringify(techWriterEmail)}. Fix: only the Tech-Writer edits fact files — drop those changes from the ` +
                'commit(s) and hand the fact change to the Tech-Writer.',
              { offendingCommits: bad.map((c) => c.sha), expectedEmail: techWriterEmail },
            ),
    });
  }

  // ---- check 4: req facts covered ----------------------------------------------
  if (!active.has(RULE.reqCoverage)) {
    results.push({ leg: RULE.reqCoverage, result: skip(RULE.reqCoverage) });
  } else {
    const covered = new Set();
    for (const file of Object.keys(headLock.tests)) {
      for (const id of Object.keys(headLock.tests[file] || {})) covered.add(id);
    }
    const changedReq = [];
    for (const id of Object.keys(headLock.facts)) {
      const h = headLock.facts[id] || {};
      if (h.kind !== 'req') continue;
      const b = baseLock.facts[id];
      if (!b || b.fingerprint !== h.fingerprint || b.kind !== h.kind || !sameAssets(assetsOf(b), assetsOf(h))) changedReq.push(id);
    }
    const uncovered = changedReq.filter((id) => !covered.has(id)).sort();
    results.push({
      leg: RULE.reqCoverage,
      result:
        uncovered.length === 0
          ? ok(RULE.reqCoverage, { changedReqFacts: changedReq.length })
          : fail(
              RULE.reqCoverage,
              `MR !${mrIid} adds or changes req fact(s) with no test reference at head (check 4): ${listText(uncovered)}. ` +
                'Fix: add a test that names each fact ID under a configured test path, then run docs-facts accept so the lock records the reference.',
              { uncoveredFacts: uncovered },
            ),
    });
  }

  // ---- check 5: bug evidence ---------------------------------------------------
  if (!active.has(RULE.bugEvidence)) {
    results.push({ leg: RULE.bugEvidence, result: skip(RULE.bugEvidence) });
  } else {
    const added = [];
    for (const file of Object.keys(headLock.tests)) {
      for (const id of Object.keys(headLock.tests[file] || {})) {
        const inBase = baseLock.tests[file] && Object.prototype.hasOwnProperty.call(baseLock.tests[file], id);
        if (!inBase && Object.prototype.hasOwnProperty.call(headLock.facts, id)) added.push(`${file}:${id}`);
      }
    }
    // MCP-MR-28: each new reference must name a fact the Task lists; an absent or empty field lists nothing.
    // Pairs are "file:ID"; a fact ID never holds a colon-free ambiguity here because the ID is the last segment.
    const listed = new Set(taskFacts);
    const idOf = (pair) => pair.slice(pair.lastIndexOf(':') + 1);
    const unlisted = added.filter((pair) => !listed.has(idOf(pair)));
    results.push({
      leg: RULE.bugEvidence,
      result:
        added.length > 0 && unlisted.length > 0
          ? fail(
              RULE.bugEvidence,
              `MR !${mrIid} (bug): new test reference(s) name a fact the Task's Facts field does not list (check 5): ` +
                `${unlisted.map((pair) => `${pair.slice(0, pair.lastIndexOf(':'))} names ${idOf(pair)}`).join('; ')}; the field lists ` +
                `${taskFacts.length === 0 ? 'no fact' : listText(taskFacts)}. Fix: reference only the violated facts the Task names, ` +
                'or correct the Task\'s Facts field (it is read at merge time).',
              { unlistedReferences: unlisted, taskFacts },
            )
          : added.length > 0
            ? ok(RULE.bugEvidence, { newTestReferences: added })
            : fail(
              RULE.bugEvidence,
              `MR !${mrIid} (bug) adds no test reference to an existing fact (check 5): the head lock has no (test file, fact ID) pair ` +
                'absent from the base lock whose ID names a fact at head. Fix: add a test that references a fact named in the Facts field ' +
                '(if no fact covers the behaviour, route through the Tech-Writer to add it first), then run docs-facts accept.',
              {},
            ),
    });
  }

  // ---- checks 11, 9, 10 and the feature-adds-fact rule (MCP-MR-27, 32..34), measured over the base and head locks.
  const changes = factChanges(baseLock, headLock);
  const touchedFacts = [...changes.edited.map((id) => `${id} (edited)`), ...changes.removed.map((id) => `${id} (removed)`)];
  if (!active.has(RULE.bugFactsKept)) {
    results.push({ leg: RULE.bugFactsKept, result: skip(RULE.bugFactsKept) });
  } else {
    // Author is irrelevant: a Tech-Writer commit does not satisfy it. Metadata changes (info -> req, depends, assets) pass.
    const offending = [...changes.added.map((id) => `${id} (added)`), ...touchedFacts];
    results.push({
      leg: RULE.bugFactsKept,
      result:
        offending.length === 0
          ? ok(RULE.bugFactsKept)
          : fail(
              RULE.bugFactsKept,
              `MR !${mrIid} (bug) adds, removes, edits or demotes fact(s) (check 11): ${offending.join(', ')}. A bug changes no fact; ` +
                'Fix: drop those fact changes from this MR. If the fact itself is wrong, the item is a kind::change (or a kind::feature ' +
                'when a fact is missing): relabel the Task.',
              { addedFacts: changes.added, editedFacts: changes.edited, removedFacts: changes.removed },
            ),
    });
  }
  if (!active.has(RULE.existingFactsKept)) {
    results.push({ leg: RULE.existingFactsKept, result: skip(RULE.existingFactsKept) });
  } else {
    results.push({
      leg: RULE.existingFactsKept,
      result:
        touchedFacts.length === 0
          ? ok(RULE.existingFactsKept)
          : fail(
              RULE.existingFactsKept,
              `MR !${mrIid} (${mode}) edits or removes existing fact(s) (check 9): ${touchedFacts.join(', ')}. Only a kind::change or kind::feature Task may. ` +
                'Fix: make the Task a kind::change (or a kind::feature when the MR also adds a fact) listing these facts in its Facts field, or split the edit out.',
              { editedFacts: changes.edited, removedFacts: changes.removed },
            ),
    });
  }
  if (!active.has(RULE.changeFacts)) {
    results.push({ leg: RULE.changeFacts, result: skip(RULE.changeFacts) });
  } else {
    const listed = new Set(taskFacts);
    const unlistedFacts = [...changes.edited, ...changes.removed].filter((id) => !listed.has(id)).sort();
    let result;
    if (mode === 'change' && changes.added.length > 0) {
      result = fail(
        RULE.changeFacts,
        `MR !${mrIid} (change) adds fact(s) (check 10): ${listText(changes.added)}. A change adds no fact; an MR that adds one is a feature. ` +
          'Fix: relabel the Task kind::feature, or drop the added fact(s).',
        { addedFacts: changes.added },
      );
    } else if (mode === 'change' && touchedFacts.length === 0) {
      result = fail(
        RULE.changeFacts,
        `MR !${mrIid} (change) edits or removes no existing fact (check 10): none was found between the base and head locks. ` +
          'Fix: a kind::change Task changes at least one existing fact; if the MR only adds facts the Task is a kind::feature.',
        { editedFacts: [], removedFacts: [] },
      );
    } else if (unlistedFacts.length > 0) {
      result = fail(
        RULE.changeFacts,
        `MR !${mrIid} (${mode}) edits or removes fact(s) the Task's Facts field does not list (check 10): ${unlistedFacts.join(', ')}. ` +
          'Fix: add them to the Task\'s Facts field (it is read at merge time).',
        { unlistedFacts, taskFacts },
      );
    } else {
      result = ok(RULE.changeFacts, { editedFacts: changes.edited, removedFacts: changes.removed });
    }
    results.push({ leg: RULE.changeFacts, result });
  }
  if (!active.has(RULE.featureAddsFact)) {
    results.push({ leg: RULE.featureAddsFact, result: skip(RULE.featureAddsFact) });
  } else {
    results.push({
      leg: RULE.featureAddsFact,
      result:
        changes.added.length > 0
          ? ok(RULE.featureAddsFact, { addedFacts: changes.added })
          : fail(
              RULE.featureAddsFact,
              `MR !${mrIid} (feature) adds no fact (doc-first-feature-adds-fact): no fact is in the head lock and absent from the base lock. ` +
                'Fix: a kind::feature Task adds at least one fact; if the MR only edits or removes existing facts the Task is a kind::change.',
              { addedFacts: [] },
            ),
    });
  }

  // ---- chore verdict (Task #801, MCP-MR-22/23): only a kind::chore task branch needs the label.
  // The kind was already resolved above (an unresolvable kind refused there), so no second refusal here.
  // The bug verdict (MCP-MR-29/30) is the same shape, so both go through one helper.
  const verdictLeg = (rule, forMode, label, missingText) => {
    if (mode !== forMode) {
      return notApplicable(rule, `does not apply to ${mode === 'declared' ? `a declared non-task branch (${branchCheck.matched})` : `a kind::${mode} Task`}`);
    }
    if (
      Array.isArray(mr.labels) &&
      mr.labels.includes(policy.REVIEW_NOT_APPLICABLE_LABEL) &&
      !mr.labels.includes(policy.APPROVAL_LABEL_BY_ROLE.reviewer)
    ) {
      // Review is waived (the approval leg is satisfied by review::not-applicable alone): no Reviewer is dispatched, so
      // nobody could set the verdict. The not-applicable-diff leg already proves the diff carries no executable logic.
      return notApplicable(rule, `review is waived by ${policy.REVIEW_NOT_APPLICABLE_LABEL}; the not-applicable-diff leg checks the diff`);
    }
    const labels = Array.isArray(mr.labels) ? mr.labels : [];
    return labels.includes(label)
      ? ok(rule, { label })
      : fail(rule, `MR !${mrIid} belongs to a kind::${forMode} Task but carries no "${label}" label. ${missingText}`, { labels, missingLabel: label });
  };
  results.push({
    leg: RULE.choreVerdict,
    result: verdictLeg(
      RULE.choreVerdict,
      'chore',
      CHORE_VERDICT_LABEL,
      'The Reviewer adds it after confirming the diff changes no behaviour and contradicts no fact; if the diff changes behaviour the Task is not a chore.',
    ),
  });
  results.push({
    leg: RULE.bugVerdict,
    result: verdictLeg(
      RULE.bugVerdict,
      'bug',
      BUG_VERDICT_LABEL,
      "The Reviewer adds it after confirming the new test asserts what the Task's named facts say and the code now matches them; otherwise the Task is not a bug.",
    ),
  });

  return results;
}

module.exports = {
  DOCS_FACTS_CONFIG_PATH,
  TECH_WRITER_ROLE,
  CHORE_VERDICT_LABEL,
  BUG_VERDICT_LABEL,
  RULE,
  LEG_ORDER,
  parseDocsConfig,
  parseLock,
  readRaw,
  assetPathsOf,
  classifier,
  evaluateDocFirstLegs,
};

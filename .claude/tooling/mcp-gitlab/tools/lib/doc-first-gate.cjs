// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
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
 * ACTIVATION AND TWO CONFIGS (Task #982, MCP-MR-43, MCP-MR-44). The legs read
 * `.claude/docs-facts.json` at BOTH the MR base (diff_refs.base_sha, the side
 * that already supplies the base lock) and the MR head, so an MR cannot
 * reclassify its own paths by editing the config. They apply when it exists at
 * either side; absent at both -> every leg is reported `not-applicable`, never a
 * pass and never a block, so a project that did not select the layer sees no
 * behaviour change at all. A side whose config is absent uses the other side's.
 * Any OTHER read failure (not a 404) or an unparseable config fails the leg set
 * closed ("doc-first-inputs"): "could not tell whether the layer is on" must
 * never read as "off". Classification takes the reading that keeps a check
 * applying: see classifier().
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
 *   chore-no-behaviour-change (Task #801) — kind::chore only: the Reviewer's no-behaviour-change verdict label
 *   bug-confirmed             check 8 (Task #818) — bug: the Reviewer's bug verdict label
 *   requirements-package-author   (Task #961, REQ-ANL-16) — every MR: a commit touching a file of the requirements package is authored by the Analyst
 *   requirements-edit-returns-draft (Task #961, REQ-ANL-18) — every MR: an approved requirement whose stamp changed is no longer approved at head
 *   doc-first-inputs          not a contract check: an input could not be read/parsed
 *
 * REQUIREMENTS PACKAGE (Task #961). The two requirements-* legs and the exceptions of checks 3, 4 and 9 apply only
 * where the package path `requirements.path` is set (REQ-ANL-17): it is read from `.claude/docs-facts.json` at the
 * tip of the TARGET branch, and from the MR head only when the target tip has no such file, so an MR cannot move
 * the package by editing the key. Absent -> both legs are `not-applicable` and nothing of checks 3, 4 and 9 changes.
 * The Analyst's commit email is `roles.analyst.email`, read from the project config at the same ref as the
 * Tech-Writer's (MCP-MR-17). The status of a requirement lives in its fact file, not in the lock, so the draft leg
 * reads the package files at base and head (only when a stamp changed, or for a `kind::requirements` Task).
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
 * with more than one parent is never counted, which is also the honest limit
 * §15.6 records for a fact change hidden in a conflict resolution. Its paths
 * are read only to account for the MR's paths (confirmCommitPaths).
 *
 * Every function here is read-only (GETs, and local git reads).
 */

'use strict';

const crypto = require('crypto');
const path = require('path');

const ctxLib = require('../../context.cjs');
const { restPaginated } = require('../../gitlab.cjs');
const policy = require('../../policy.cjs');
// Pure (no require of its own): the one parser of the Task's Facts field, shared with the admission check.
const { readMrChangedDiffsDetailed } = require('./mr-support.cjs');
const { walkRecursiveTreeEntries, diffCommitTrees } = require('./repo-tree.cjs');
const commitPaths = require('./commit-paths.cjs');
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
  packageAuthor: 'requirements-package-author',
  editReturnsDraft: 'requirements-edit-returns-draft',
  inputs: 'doc-first-inputs',
};

// Which checks (by rule) apply to which resolved mode — §15.5 check 6. The two requirements legs apply to
// every MR (they are not-applicable on their own where the package path is not set).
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
  RULE.packageAuthor, RULE.editReturnsDraft,
];

const ANALYST_ROLE = 'analyst';
// The layer kind of a Task that edits the requirements package; it follows chore (REQ-ANL-14, REQ-ANL-19).
const REQUIREMENTS_KIND_LABEL = 'requirements';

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
  // MCP-MR-41: the copyPath of every linked repository is a lock copy, never a code change. A malformed
  // entry is skipped, not thrown on: the layer script (docs-facts check) owns the config validation, and a
  // skipped copyPath only leaves that path classified as code, the stricter side.
  const linked = Array.isArray(cfg.linkedRepositories) ? cfg.linkedRepositories : [];
  const linkedCopyPaths = linked
    .filter((e) => e && typeof e === 'object' && typeof e.copyPath === 'string' && e.copyPath.trim() !== '')
    .map((e) => normFile(e.copyPath));
  return {
    docsPaths: docsPaths.map(normDir),
    lockPath: normFile(lockPath),
    translationPath: normDir(translationPath),
    linkedCopyPaths,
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

/** The classification of ONE parsed config (the predicates classifier() combines across the base and head configs). */
function classifierOf(config, assetPaths) {
  const assets = assetPaths || new Set();
  const inTranslation = (p) => p === config.translationPath || p.startsWith(`${config.translationPath}/`);
  // Case-insensitive extension and "." as a docs root, both exactly as the layer script governs files.
  // An asset file is handled as a fact file (checks 1-3) and is never a code change, even where it lies
  // under a code directory.
  const isFactFile = (p) =>
    assets.has(p) || (/\.md$/i.test(p) && !inTranslation(p) && config.docsPaths.some((d) => d === '.' || p.startsWith(`${d}/`)));
  // MCP-MR-41: besides fact files, the lock and the translation tree, a linked repository's lock copy and a
  // non-Markdown file inside a docs directory (a .gitkeep, a moved folder's marker) are never code. A docs path
  // "." is excluded from the last rule: every file of the repository would then be non-code.
  const linkedCopies = new Set(config.linkedCopyPaths || []);
  const isDocsNonMarkdown = (p) => !/\.md$/i.test(p) && config.docsPaths.some((d) => d !== '.' && p.startsWith(`${d}/`));
  const isCodeChange = (p) =>
    !isFactFile(p) && p !== config.lockPath && !inTranslation(p) && !linkedCopies.has(p) && !isDocsNonMarkdown(p);
  return { isFactFile, isCodeChange, isLock: (p) => p === config.lockPath };
}

/**
 * The doc-first path classification over the base and the head config (MCP-MR-43, MCP-MR-44): always the reading
 * that keeps a check applying, so an MR cannot reclassify its own paths by editing the config.
 *   isCodeChange        code if ANY config says code (exempt only when exempt under all);
 *   isFactFile          a fact file for checks 1/2 only if EVERY config says so (fewer fact files = the code check bites);
 *   isFactFileForAuthor a fact file for check 3 if ANY config says so (more commits need the Tech-Writer);
 *   isLock              the lock only under every config;
 *   perConfig           each config's own predicates, for check 2 (evaluated once per config, fails if any fails).
 * A single config (or a one-element list) reduces to the plain per-config reading. `assetPaths` is the union of both locks.
 */
function classifier(configs, assetPaths) {
  const per = (Array.isArray(configs) ? configs : [configs]).map((c) => classifierOf(c, assetPaths));
  return {
    isFactFile: (p) => per.every((c) => c.isFactFile(p)),
    isFactFileForAuthor: (p) => per.some((c) => c.isFactFile(p)),
    isCodeChange: (p) => per.some((c) => c.isCodeChange(p)),
    isLock: (p) => per.every((c) => c.isLock(p)),
    // Check 2 is not monotone in the fact-file set (a smaller set makes it not apply and pass), so it is evaluated once
    // per config with that config's own predicates (MCP-MR-44).
    perConfig: per,
  };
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

/**
 * Reads the MR diff's changed paths (base..head) from the complete MR diff read, refusing a list that cannot be
 * confirmed complete (Task #1162: no longer capped at repository/compare's 1000 entries; the not-applicable-diff leg
 * uses the same read). Returns `{paths, fromTrees}`: `fromTrees` is true when the MR overflowed and its list came from
 * the base/head tree comparison.
 */
async function readMrDiffPaths({ client, projectId, mr, mrIid }) {
  let read;
  try {
    read = await readMrChangedDiffsDetailed({ client, projectId, mr, mrIid });
  } catch (err) {
    throw new Error(`MR !${mrIid}: ${err.message} — so the doc-first checks refuse rather than trust it`);
  }
  return { paths: pathsOfDiff(read.diffs), fromTrees: read.fromTrees };
}

/**
 * MR commits, oldest first. `commits` are the non-merge ones (checks 2 and 3 judge these, on the paths
 * confirmCommitPaths adds); `merges` are the merge commits, kept apart and never judged (§15.5) but needed by it.
 */
async function readMrCommits({ client, projectId, mrIid }) {
  const all = await restPaginated(client, ctxLib.projectPath(projectId, `/merge_requests/${mrIid}/commits`));
  // The API answers newest first; the order rule (check 2) needs oldest first.
  const oldestFirst = all.slice().reverse();
  const commits = [];
  const merges = [];
  for (const c of oldestFirst) {
    if (!c || typeof c.id !== 'string') continue;
    const base = {
      sha: c.id,
      short: c.short_id || c.id.slice(0, 8),
      firstParent: Array.isArray(c.parent_ids) && typeof c.parent_ids[0] === 'string' ? c.parent_ids[0] : null,
    };
    if (Array.isArray(c.parent_ids) && c.parent_ids.length > 1) { // merge commit — excluded from the checks (§15.5)
      merges.push(base);
      continue;
    }
    commits.push(Object.assign(base, {
      title: c.title || '',
      authorEmail: typeof c.author_email === 'string' ? c.author_email : '',
    }));
  }
  return { commits, merges };
}

/**
 * A commit's paths as a whole list that needs no confirmation: kept from an earlier call, or read from the local
 * repository (MCP-MR-50, MCP-MR-53). null when neither has it (MCP-MR-51).
 */
async function wholePathsOf(projectId, commit) {
  const kept = commitPaths.cacheGet(projectId, commit.sha);
  if (kept !== undefined && kept.complete) return kept.paths;
  if (commit.firstParent === null) return null;
  const local = await commitPaths.shareRead(
    `local ${projectId} ${commit.firstParent} ${commit.sha}`,
    () => commitPaths.readLocalCommitPaths(commit.firstParent, commit.sha),
  );
  return local === null ? null : [...new Set(local.map(normFile))];
}

/**
 * Gives every non-merge commit its `paths`, trustworthy (Task #1167, MCP-MR-50..54). Checks 2 (facts first) and 3
 * (fact-file commit author) judge each commit by them, so a list that hides a fact file lets it through.
 *   Source, per commit: a whole list from the cache or the local repository; else GET /repository/commits/:sha/diff,
 *   which is truncated for a commit over the instance diff limits and carries no completeness signal; else the trees.
 *   The commit diff is not read at all when the MR itself overflowed (`mrRead.fromTrees`): it is not trusted there.
 *   Detection: the union of every non-merge commit's paths must contain every path of the MR's complete changed-path
 *   set (`mrRead.paths`, from readMrChangedDiffs).
 *   Fallback: every commit without a whole list gets its paths from its tree against its FIRST parent's tree, compared
 *   level by level (diffCommitTrees; a tree listing is read once per call).
 *   Merge commits: a merge can legitimately carry a path no non-merge commit touches (the default branch renamed R to R2
 *   while the branch edited R; a conflict resolution equal to neither side). Each merge's difference to its first
 *   parent (local repository, else trees) therefore adds its paths to the set that ACCOUNTS for the MR's paths, and to
 *   nothing else: they are never attributed to a commit, so checks 2 and 3 keep excluding merge commits.
 *   Still inconsistent afterwards (the accounted set still misses an MR path), or a tree that cannot be read: throws
 *   naming it (the caller refuses under doc-first-inputs).
 * Known residual, accepted (MCP-MR-52): in an MR that did NOT overflow, a truncated commit diff read from the API whose
 * hidden paths all also appear in another commit is not detected. It closes when the local repository holds all the
 * commits, because those lists are whole; walking trees for every other commit on every gate call is too costly.
 * Only the lists of a call that passes this function are kept, a commit diff marked as not whole.
 */
async function confirmCommitPaths({ client, projectId, mrIid, commits, merges, mrRead, call }) {
  // One report per commit whose paths are in (MCP-MR-56); the second count is the pass that reads trees.
  const counter = (what, total) => {
    let done = 0;
    return () => {
      done += 1;
      if (call) call.progress(`doc-first: ${what} of commit ${done} of ${total}`);
    };
  };
  const pathsRead = counter('paths', commits.length);
  const whole = await commitPaths.mapBounded(commits, async (c) => {
    const paths = await wholePathsOf(projectId, c);
    if (paths !== null) pathsRead();
    return paths;
  });
  const paths = whole.slice();
  const unread = commits.map((_c, i) => i).filter((i) => whole[i] === null);
  const missingFrom = (lists) => {
    const set = new Set();
    for (const list of lists) if (list !== null) for (const p of list) set.add(p);
    return mrRead.paths.filter((p) => !set.has(p));
  };
  const accept = (mergePaths) => {
    commits.forEach((c, i) => commitPaths.cachePut(projectId, c.sha, paths[i], whole[i] !== null));
    mergePaths.forEach((list, i) => commitPaths.cachePut(projectId, merges[i].sha, list, true));
    return commits.map((c, i) => Object.assign({}, c, { paths: paths[i] }));
  };

  if (!mrRead.fromTrees) {
    await commitPaths.mapBounded(unread, async (i) => {
      const c = commits[i];
      const kept = commitPaths.cacheGet(projectId, c.sha);
      paths[i] = kept !== undefined
        ? kept.paths
        : await commitPaths.shareRead(
          `diff ${projectId} ${c.sha}`,
          async () => pathsOfDiff(await restPaginated(client, ctxLib.projectPath(projectId, `/repository/commits/${c.sha}/diff`))),
        );
      pathsRead();
    });
  }
  if ((!mrRead.fromTrees || unread.length === 0) && missingFrom(paths).length === 0) return accept([]);

  const fromTrees = async (c, merge) => {
    if (c.firstParent === null) {
      throw new Error(`MR !${mrIid}: commit ${c.short} carries no parent id, so its paths cannot be derived from the trees`);
    }
    try {
      return pathsOfDiff(await diffCommitTrees(client, projectId, c.firstParent, c.sha));
    } catch (err) {
      const what = `${err && err.treeSha === c.firstParent ? 'first-parent of ' : ''}${merge ? 'merge ' : ''}commit ${c.short}`;
      throw new Error(`MR !${mrIid}: the ${what} tree (${err && err.treeSha}) cannot be read, so the commit paths cannot be confirmed: ${err.message}`);
    }
  };
  const treesRead = counter('trees', unread.length);
  await commitPaths.mapBounded(unread, async (i) => {
    paths[i] = await fromTrees(commits[i], false);
    whole[i] = paths[i];
    treesRead();
  });
  const mergePaths = await commitPaths.mapBounded(merges, async (m) => (await wholePathsOf(projectId, m)) || fromTrees(m, true));
  const stillMissing = missingFrom(paths.concat(mergePaths));
  if (stillMissing.length > 0) {
    throw new Error(
      `MR !${mrIid}: the commits' paths (read from their trees) still miss ${stillMissing.length} path(s) of the MR's changed files, ` +
        `first: ${stillMissing.slice(0, 5).join(', ')} — the per-commit paths cannot be confirmed complete`,
    );
  }
  return accept(mergePaths);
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
 * Resolves the tip of the MR's target branch and whether it holds the docs config (MCP-MR-17): the one place the
 * commit emails (resolveRoleEmail) and the package path (resolveRequirementsPath) take their ref from. Throws on
 * a non-404 read error (the caller fails closed as doc-first-inputs).
 */
async function resolveTarget({ client, projectId, mr }) {
  const target = mr.target_branch;
  if (typeof target !== 'string' || target === '') {
    throw new Error('the MR reports no "target_branch" to read the project config and the docs config at');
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
  return { tipSha, layerAtTarget };
}

/** The commit email a role declares in the project config (`roles.<role>.email`), at the ref MCP-MR-17 names. */
async function resolveRoleEmail({ client, projectId, target, headRef, role }) {
  // Adoption: the target has no docs layer yet, so the MR head is the only config that can name the role.
  const ref = target.layerAtTarget.absent ? headRef : target.tipSha;
  const configPath = ctxLib.getProjectConfigRepoPath();
  const raw = await readRaw(client, projectId, configPath, ref);
  if (raw.absent) return { email: undefined };
  let parsed;
  try {
    parsed = JSON.parse(raw.text);
  } catch (err) {
    throw new Error(`${configPath} at ${ref} is not valid JSON: ${err.message}`);
  }
  const entry = parsed && parsed.roles && parsed.roles[role];
  return { email: entry && typeof entry.email === 'string' ? entry.email : undefined };
}

/**
 * The normalized package path of the requirements layer (REQ-ANL-17): `requirements.path` of the docs config at
 * the target tip, or of the MR head's config only when the target tip has none. null = the key is absent (layer
 * not selected, or no "path" in it: an implementing repository). Throws on a malformed key: "could not tell" must never read as "off".
 */
function resolveRequirementsPath(target, headConfigText) {
  const text = target.layerAtTarget.absent ? headConfigText : target.layerAtTarget.text;
  let cfg;
  try {
    cfg = JSON.parse(text);
  } catch (err) {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} on the target branch is not valid JSON: ${err.message}`);
  }
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error(`${DOCS_FACTS_CONFIG_PATH} must be a JSON object`);
  if (cfg.requirements === undefined) return null;
  const r = cfg.requirements;
  if (!r || typeof r !== 'object' || Array.isArray(r)) {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} "requirements" must be an object`);
  }
  // No "path" key = an implementing repository (requirements.linked / baseline): there is no local package, so
  // both package legs are not-applicable. Whether the rest of the object is coherent is docs-facts check's job.
  if (!Object.prototype.hasOwnProperty.call(r, 'path')) return null;
  if (typeof r.path !== 'string' || r.path.trim() === '') {
    throw new Error(`${DOCS_FACTS_CONFIG_PATH} "requirements.path" must be a non-empty string when present`);
  }
  return normDir(r.path);
}

/** The stamp of a lock fact entry (docs-facts.cjs stampOf): the fingerprint, or a digest of it and the asset hashes. */
function stampOfEntry(entry) {
  const assets = assetsOf(entry);
  const paths = Object.keys(assets).sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));
  if (paths.length === 0) return entry.fingerprint;
  const text = [entry.fingerprint, ...paths.map((p) => `${p} ${assets[p]}`)].join('\n');
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

/** `{id -> status word or null}` of every fact heading of one fact file's text; the status item sits in the metadata block under the heading. */
function statusesOfText(text) {
  const out = new Map();
  const lines = String(text).replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const h = /^### (\S+) — /.exec(lines[i]);
    if (!h) continue;
    let status = null;
    for (let j = i + 1; j < lines.length && lines[j].trim() !== '' && !lines[j].startsWith('### '); j += 1) {
      const m = /^- \*\*status:\*\*\s*(\S+)\s*$/.exec(lines[j]);
      if (m) status = m[1];
    }
    out.set(h[1], status);
  }
  return out;
}

/** The .md blobs under the package path at one ref; a missing directory is an empty list. */
async function listPackageFiles({ client, projectId, reqPath, ref }) {
  let entries;
  try {
    // Keyset walk: the package path may be '.', the whole repository, which the 2000-row offset reader cannot list.
    entries = await walkRecursiveTreeEntries(client, projectId, ref, reqPath === '.' ? null : reqPath);
  } catch (err) {
    if (err && err.statusCode === 404) return [];
    throw err;
  }
  return entries
    .filter((e) => e && e.type === 'blob' && typeof e.path === 'string' && /\.md$/i.test(e.path))
    .map((e) => normFile(e.path));
}

/**
 * The status of every requirement at the base and at the head of the MR, read from the fact files of the package
 * (the lock does not hold it). A file the MR did not touch has one text at both refs, so it is read once.
 * Returns `{baseStatus, headStatus}` (Map id -> status word or null); every ID in the package is a key.
 */
async function readPackageStatuses({ client, projectId, reqPath, baseRef, headRef, diffPaths }) {
  const headFiles = await listPackageFiles({ client, projectId, reqPath, ref: headRef });
  const baseFiles = typeof baseRef === 'string' && baseRef !== '' ? await listPackageFiles({ client, projectId, reqPath, ref: baseRef }) : [];
  const touched = new Set(diffPaths);
  const files = [...new Set([...headFiles, ...baseFiles])];
  const headStatus = new Map();
  const baseStatus = new Map();
  const readAll = async (list, fn) => {
    // A bounded fan-out: a package of hundreds of files must not open hundreds of requests at once.
    for (let i = 0; i < list.length; i += 8) {
      // eslint-disable-next-line no-await-in-loop -- one batch of eight at a time
      await Promise.all(list.slice(i, i + 8).map(fn));
    }
  };
  await readAll(files, async (file) => {
    const head = headFiles.includes(file) ? await readRaw(client, projectId, file, headRef) : { absent: true };
    const inBase = baseFiles.includes(file);
    // A touched file is read at base too; an untouched one is identical at both refs.
    const base = !inBase ? { absent: true } : touched.has(file) ? await readRaw(client, projectId, file, baseRef) : head;
    if (!head.absent) for (const [id, st] of statusesOfText(head.text)) headStatus.set(id, st);
    if (!base.absent) for (const [id, st] of statusesOfText(base.text)) baseStatus.set(id, st);
  });
  return { baseStatus, headStatus };
}

/**
 * Evaluates every doc-first leg for one MR. Returns an array of
 * `{leg, result}` where `result` is a merge-gate leg result
 * (`{ok, rule, reason?, notApplicable?, ...extra}`), in evaluation order.
 * Never throws on an input problem: it returns a single failing
 * "doc-first-inputs" entry instead. `naming` is the project config's
 * `naming` object; the Tech-Writer email is resolved here (see TECH-WRITER IDENTITY).
 */
async function evaluateDocFirstLegs({ client, projectId, mr, mrIid, naming, call }) {
  const refs = mr.diff_refs || {};
  const headRef = typeof refs.head_sha === 'string' && refs.head_sha !== '' ? refs.head_sha : mr.sha;
  const baseRef = refs.base_sha;
  if (typeof headRef !== 'string' || headRef === '') {
    return inputsFailure(`MR !${mrIid} reports no head sha (diff_refs.head_sha / sha) to read ${DOCS_FACTS_CONFIG_PATH} at.`);
  }

  const hasBase = typeof baseRef === 'string' && baseRef !== '';
  let headRaw;
  let baseRaw = { absent: true };
  let readingAt = headRef;
  try {
    headRaw = await readRaw(client, projectId, DOCS_FACTS_CONFIG_PATH, headRef);
    if (hasBase) {
      readingAt = baseRef;
      baseRaw = await readRaw(client, projectId, DOCS_FACTS_CONFIG_PATH, baseRef);
    }
  } catch (err) {
    return inputsFailure(`could not tell whether the stack/docs layer is selected: reading ${DOCS_FACTS_CONFIG_PATH} at ${readingAt} failed: ${err.message}`);
  }
  if (headRaw.absent && baseRaw.absent) {
    return allNotApplicable(`no ${DOCS_FACTS_CONFIG_PATH} at the MR base or the MR head — the stack/docs layer is not selected for this project`);
  }

  // A side without a config uses the other side's (MCP-MR-43): adoption reads the head, a removal still reads the base.
  let headConfig = null;
  let baseConfig = null;
  try {
    if (!headRaw.absent) headConfig = parseDocsConfig(headRaw.text);
  } catch (err) {
    return inputsFailure(`at the MR head: ${err.message}`);
  }
  try {
    if (!baseRaw.absent) baseConfig = parseDocsConfig(baseRaw.text);
  } catch (err) {
    return inputsFailure(`at the MR base: ${err.message}`);
  }
  const configAtHead = headConfig || baseConfig;
  const configAtBase = baseConfig || headConfig;
  const configs = baseConfig && headConfig ? [baseConfig, headConfig] : [configAtHead];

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
  let taskLabel = null;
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
    taskLabel = k.label;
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
    const read = await readMrCommits({ client, projectId, mrIid });
    commits = read.commits;
    // The MR's complete changed-path set is read in every mode now: it is what the per-commit paths (checks 2 and 3,
    // and 3 applies in every mode) are confirmed against (Task #1167).
    const mrRead = await readMrDiffPaths({ client, projectId, mr, mrIid });
    diffPaths = mrRead.paths;
    commits = await confirmCommitPaths({ client, projectId, mrIid, commits, merges: read.merges, mrRead, call });
    // Read in every mode: the asset paths in either lock decide what is a fact file (checks 1-3). Only
    // checks 4/5 need the head lock to exist.
    const lockRequired = active.has(RULE.reqCoverage) || active.has(RULE.bugEvidence);
    // Each side's lock is read at its own config's lockPath (MCP-MR-44).
    const headLockRaw = await readRaw(client, projectId, configAtHead.lockPath, headRef);
    if (headLockRaw.absent && lockRequired) throw new Error(`the lock file ${configAtHead.lockPath} does not exist at the MR head ${headRef} (run docs-facts init/accept)`);
    headLock = parseLock(headLockRaw.absent ? null : headLockRaw.text, `${configAtHead.lockPath}@head`);
    if (hasBase) {
      const baseLockRaw = await readRaw(client, projectId, configAtBase.lockPath, baseRef);
      baseLock = parseLock(baseLockRaw.absent ? null : baseLockRaw.text, `${configAtBase.lockPath}@base`);
    } else {
      baseLock = parseLock(null, 'base');
    }
  } catch (err) {
    return inputsFailure(`MR !${mrIid}: a doc-first input could not be read: ${err.message}`);
  }

  const cls = classifier(configs, assetPathsOf(headLock, baseLock));

  // ---- the requirements package (REQ-ANL-16..19): its path, and the statuses the draft leg and the
  // requirements-Task exceptions need. Resolved once; every ref comes from resolveTarget.
  let target;
  let reqPath = null;
  let pkg = null;
  // A requirements Task edits the package on purpose: checks 4 and 9 leave the package facts out for it (REQ-ANL-19).
  const reqTask = mode === 'chore' && taskLabel === REQUIREMENTS_KIND_LABEL;
  // An approved requirement whose stamp changed between the two locks; the fact files then say whether it is still approved.
  const editCandidates = Object.keys(baseLock.facts).filter(
    (id) => headLock.facts[id] && stampOfEntry(baseLock.facts[id]) !== stampOfEntry(headLock.facts[id]),
  );
  try {
    target = await resolveTarget({ client, projectId, mr });
    reqPath = resolveRequirementsPath(target, headRaw.absent ? baseRaw.text : headRaw.text);
    if (reqPath !== null && (reqTask || editCandidates.length > 0)) {
      const paths = diffPaths;
      // An edit of a requirement always changes a file of the package or one of its assets, both in the MR diff; an MR
      // touching neither cannot have edited one, so the package is not read (a cost saving, not a weaker check).
      const inPkg = (p) => !cls.isLock(p) && (reqPath === '.' || p === reqPath || p.startsWith(`${reqPath}/`));
      const candidateAssets = new Set();
      for (const id of editCandidates) {
        for (const lk of [baseLock, headLock]) for (const p of Object.keys(assetsOf(lk.facts[id]))) candidateAssets.add(normFile(p));
      }
      if (paths.some((p) => inPkg(p) || candidateAssets.has(p))) {
        pkg = await readPackageStatuses({ client, projectId, reqPath, baseRef, headRef, diffPaths: paths });
      }
    }
  } catch (err) {
    return inputsFailure(`MR !${mrIid}: the requirements package inputs could not be read (REQ-ANL-17): ${err.message}`);
  }
  // A file of the package (the lock is never one, even where the package path covers it).
  const inPackage = (p) => reqPath !== null && !cls.isLock(p) && (reqPath === '.' || p === reqPath || p.startsWith(`${reqPath}/`));
  // Check 3 judges the fact files outside the package; a commit touching only the package is the Analyst leg's.
  const factCommits = commits.filter((c) => c.paths.some((p) => cls.isFactFileForAuthor(p) && !inPackage(p)));
  const inPackageId = (id) => pkg !== null && (pkg.baseStatus.has(id) || pkg.headStatus.has(id));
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
    // MCP-MR-44: evaluated under each present config with its own predicates; the first failing evaluation is the result.
    const evalFactsFirst = (c) => {
      const diffHasFact = diffPaths.some(c.isFactFile);
      const diffHasCode = diffPaths.some(c.isCodeChange);
      const firstFact = commits.findIndex((cm) => cm.paths.some(c.isFactFile));
      const codeIdx = commits.map((cm, i) => (cm.paths.some(c.isCodeChange) ? i : -1)).filter((i) => i >= 0);
      if (!diffHasFact || !diffHasCode || firstFact < 0 || codeIdx.length === 0) return ok(RULE.factsFirst, { applies: false });
      const early = codeIdx.filter((i) => i <= firstFact).map((i) => commits[i]);
      return early.length === 0
        ? ok(RULE.factsFirst, { firstFactCommit: commits[firstFact].sha })
        : fail(
            RULE.factsFirst,
            `MR !${mrIid} did not put its facts first (check 2): the first commit touching a fact file is ` +
              `${commits[firstFact].short}, but code-changing commit(s) ${early.map((cm) => cm.short).join(', ')} are not later than it ` +
              '(a single commit touching both does not count). Fix: reorder so a commit changing only facts (and the lock/translation) ' +
              'precedes every commit that changes code.',
            { firstFactCommit: commits[firstFact].sha, offendingCommits: early.map((cm) => cm.sha) },
          );
    };
    const evals = cls.perConfig.map(evalFactsFirst);
    const result = evals.find((e) => e.ok === false) || evals.find((e) => e.applies !== false) || evals[0];
    results.push({ leg: RULE.factsFirst, result });
  }

  // ---- check 3: author --------------------------------------------------------
  // Resolved only when there is something to check, so an MR without fact-file commits costs no extra reads.
  let techWriterEmail;
  if (active.has(RULE.author) && factCommits.length > 0) {
    try {
      ({ email: techWriterEmail } = await resolveRoleEmail({ client, projectId, target, headRef, role: TECH_WRITER_ROLE }));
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
      if (reqTask && inPackageId(id)) continue; // REQ-ANL-19: a requirement is not covered by a test
      if (!b || b.fingerprint !== h.fingerprint || b.kind !== h.kind || !sameAssets(assetsOf(b), assetsOf(h))) changedReq.push(id);
    }
    // MCP-MR-49: a requirement of the package is covered through a tested fact outside the package that names it in
    // depends (the coverage docs-facts states); a test may not name it directly. Every other fact keeps the direct rule.
    const coveredThrough = new Set();
    for (const [fid, f] of Object.entries(headLock.facts)) {
      if (!covered.has(fid) || inPackageId(fid)) continue;
      for (const dep of Object.keys((f && f.depends) || {})) coveredThrough.add(dep);
    }
    const isCovered = (id) => (inPackageId(id) ? coveredThrough.has(id) : covered.has(id));
    const uncovered = changedReq.filter((id) => !isCovered(id)).sort();
    const uncoveredPkg = uncovered.filter((id) => inPackageId(id));
    const uncoveredDirect = uncovered.filter((id) => !inPackageId(id));
    results.push({
      leg: RULE.reqCoverage,
      result:
        uncovered.length === 0
          ? ok(RULE.reqCoverage, { changedReqFacts: changedReq.length })
          : fail(
              RULE.reqCoverage,
              `MR !${mrIid} adds or changes req fact(s) with no test coverage at head (check 4): ${listText(uncovered)}. ` +
                [
                  uncoveredDirect.length > 0
                    ? `Fix for ${listText(uncoveredDirect)}: add a test that names each fact ID under a configured test path, then run docs-facts accept so the lock records the reference.`
                    : '',
                  uncoveredPkg.length > 0
                    ? `Fix for ${listText(uncoveredPkg)} (a requirement of the package, which a test may not name): name it in the depends of an implementation fact outside the package and reference that fact from a test, then run docs-facts accept.`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' '),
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
    // REQ-ANL-19: a requirements Task adds, edits and removes requirements, so the facts of the package are left out;
    // an implementation fact edited in the same MR is still named.
    const outside = (id) => !(reqTask && inPackageId(id));
    const choreTouched = reqTask
      ? [...changes.edited.filter(outside).map((id) => `${id} (edited)`), ...changes.removed.filter(outside).map((id) => `${id} (removed)`)]
      : touchedFacts;
    results.push({
      leg: RULE.existingFactsKept,
      result:
        choreTouched.length === 0
          ? ok(RULE.existingFactsKept)
          : fail(
              RULE.existingFactsKept,
              `MR !${mrIid} (${mode}) edits or removes existing fact(s) (check 9): ${choreTouched.join(', ')}. Only a kind::change or kind::feature Task may. ` +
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

  // ---- chore verdict (Task #801, MCP-MR-22/23): only a task branch whose own label is kind::chore needs it; a layer
  // kind that follows chore runs every other chore leg but not this one (VEN-KIND-4).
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
    result:
      mode === 'chore' && taskLabel !== 'chore'
        ? notApplicable(RULE.choreVerdict, `does not apply to a kind::${taskLabel} Task: only kind::chore itself is asked for the verdict`)
        : verdictLeg(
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

  // ---- requirements-package-author (REQ-ANL-16): every commit touching a file of the package is the Analyst's.
  if (reqPath === null) {
    results.push({ leg: RULE.packageAuthor, result: notApplicable(RULE.packageAuthor, 'the project config sets no requirements.path, so no requirements package is selected') });
  } else {
    const pkgCommits = commits.filter((c) => c.paths.some(inPackage));
    let analystEmail;
    if (pkgCommits.length > 0) {
      try {
        ({ email: analystEmail } = await resolveRoleEmail({ client, projectId, target, headRef, role: ANALYST_ROLE }));
      } catch (err) {
        return inputsFailure(`could not read the Analyst commit email (${RULE.packageAuthor}, REQ-ANL-16): ${err.message}`);
      }
    }
    const first = (c) => c.paths.find(inPackage);
    if (pkgCommits.length === 0) {
      results.push({ leg: RULE.packageAuthor, result: ok(RULE.packageAuthor, { packageCommits: 0 }) });
    } else if (typeof analystEmail !== 'string' || analystEmail.trim() === '') {
      results.push({
        leg: RULE.packageAuthor,
        result: fail(
          RULE.packageAuthor,
          `MR !${mrIid} has commit(s) touching the requirements package (${pkgCommits.map((c) => `${c.short}: ${first(c)}`).join(', ')}) but the project config ` +
            `declares no Analyst commit email (${RULE.packageAuthor}). Fix: add "email" to roles["${ANALYST_ROLE}"] in the project config ` +
            '(the commit email recorded for that role in project_params.md).',
          { packageCommits: pkgCommits.map((c) => c.sha) },
        ),
      });
    } else {
      const want = analystEmail.trim().toLowerCase();
      const wrongAuthor = pkgCommits.filter((c) => c.authorEmail.toLowerCase() !== want);
      // A package file and another fact file in one commit cannot be judged against one identity (REQ-ANL-16).
      const mixed = pkgCommits.filter((c) => c.paths.some((p) => cls.isFactFileForAuthor(p) && !inPackage(p)));
      const problems = [
        ...wrongAuthor.map((c) => `${c.short} (author ${JSON.stringify(c.authorEmail)}) touches ${c.paths.filter(inPackage).join(', ')}`),
        ...mixed
          .filter((c) => !wrongAuthor.includes(c))
          .map((c) => `${c.short} touches both ${c.paths.filter(inPackage).join(', ')} and ${c.paths.filter((p) => cls.isFactFileForAuthor(p) && !inPackage(p)).join(', ')}`),
      ];
      results.push({
        leg: RULE.packageAuthor,
        result:
          problems.length === 0
            ? ok(RULE.packageAuthor, { packageCommits: pkgCommits.length })
            : fail(
                RULE.packageAuthor,
                `MR !${mrIid} has commit(s) that break the author rule of the requirements package (${RULE.packageAuthor}): ${problems.join('; ')}; ` +
                  `expected author email ${JSON.stringify(analystEmail)}, and no commit mixing a package file with another fact file. ` +
                  'Fix: only the Analyst edits the package, in commits of their own; drop those changes from the commit(s) and hand them to the Analyst.',
                { offendingCommits: [...new Set([...wrongAuthor, ...mixed].map((c) => c.sha))], expectedEmail: analystEmail },
              ),
      });
    }
  }

  // ---- requirements-edit-returns-draft (REQ-ANL-18): the status comes from the fact files, never from the lock.
  if (reqPath === null) {
    results.push({ leg: RULE.editReturnsDraft, result: notApplicable(RULE.editReturnsDraft, 'the project config sets no requirements.path, so no requirements package is selected') });
  } else {
    const stillApproved = editCandidates
      .filter((id) => pkg !== null && pkg.baseStatus.get(id) === 'approved' && pkg.headStatus.get(id) === 'approved')
      .sort();
    results.push({
      leg: RULE.editReturnsDraft,
      result:
        stillApproved.length === 0
          ? ok(RULE.editReturnsDraft, { editedApproved: 0 })
          : fail(
              RULE.editReturnsDraft,
              `MR !${mrIid} edits approved requirement(s) that are still approved at head (${RULE.editReturnsDraft}): ${listText(stillApproved)}. ` +
                'Fix: an edited requirement returns to "- **status:** draft"; the owner approves the new wording again (REQ-ANL-9).',
              { editedApproved: stillApproved },
            ),
    });
  }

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
  stampOfEntry,
  readRaw,
  listPackageFiles,
  normRel,
  assetPathsOf,
  classifier,
  evaluateDocFirstLegs,
};

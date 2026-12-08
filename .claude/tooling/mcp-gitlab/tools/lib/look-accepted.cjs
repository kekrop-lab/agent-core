// VENDORED from agent-core@v2.51.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/look-accepted.cjs — the "look accepted" record and the merge-gate leg that reads it (Task #1265, part of
 * Issue #1263; facts MCP-LOOK-1..9, UI-SCB-4).
 *
 * A changed baseline is self-approving without this leg: a role commits what the CI artifact proposes and the pipeline
 * goes green. The leg refuses a merge request with a baseline change until the Architect has recorded, with the
 * `mr_look_accept` tool, that the owner looked at it and agreed, for a head that is still current.
 *
 * WHAT THE GATE PROVES, AND WHAT IT DOES NOT (MCP-LOOK-8). Only that a record exists, was posted by the Architect
 * identity and is not stale. That the owner really looked rests on the Architect's discipline; no owner action exists
 * in GitLab and none is checked. This is a recorded, owner-granted downgrade: do not add an owner check here.
 *
 * ONE EVALUATOR, TWO CALLERS: merge-gate.cjs exports `evaluateBaselineLookAcceptedLeg`, which mr_merge and
 * mr_merge_checks both call, like every other leg. Read-only: nothing is written, nothing waits.
 *
 * THE ARCHITECT IDENTITY is `roles.architect.username` of the project config, never the identity of the session that
 * runs the leg: mr_merge_checks runs under any role, and a Coder's own check must judge the same record the Architect's
 * merge will.
 *
 * STALENESS (MCP-LOOK-5). A record names the head it accepted. It is stale when a commit that follows that sha in the
 * MR adds, changes, deletes or renames a baseline file. "Follows" is read off the commits' parents (a commit follows
 * the sha when the sha is an ancestor of it inside the MR's own commit list), never off the list order, which the host
 * does not promise. A merge of the target into the source branch brings in commits the target already holds; it counts
 * only for a baseline path whose result differs from both parents (a conflict resolution), or when it brings in
 * something the target does not hold; otherwise every other merge request's baseline change on the target would make
 * the record stale.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const { restPaginated } = require('../../gitlab.cjs');
const { fetchAllPages, readMrChangedDiffs } = require('./mr-support.cjs');
const uiGuard = require('./ui-stale-guard.cjs');

const RULE = 'baseline-look-accepted';
const SCHEMA = 'kekrop-look-accepted/1';
const SHA_RE = /^[0-9a-f]{40}$/;
// ```kekrop-look-accepted/1 ... ```: one block of compact JSON. \r? so a note saved with CRLF reads like its LF twin.
const BLOCK_RE = /```kekrop-look-accepted\/1\r?\n([\s\S]*?)\r?\n```/g;

// A baseline is any file below a `design/baselines/` folder (UI-SCB-1: the folder of an entity's `design/` subfolder),
// whatever its name; recognised by its path alone, because a deleted file has no content to inspect. A path another
// layer defines as a baseline joins this list.
const BASELINE_PATH_RES = [/(?:^|\/)design\/baselines\/[^/].*$/];

function isBaselinePath(p) {
  return typeof p === 'string' && p !== '' && BASELINE_PATH_RES.some((re) => re.test(p));
}

/** The note text `mr_look_accept` posts: one sentence for a human reader, then the fenced record. */
function renderRecord(sha) {
  return (
    `Look accepted for the head ${sha} of this merge request: the owner saw its board and agreed (recorded by the Architect).\n\n` +
    '```' + SCHEMA + '\n' + JSON.stringify({ sha }) + '\n```'
  );
}

/** The valid full shas of the record blocks of one note body; a malformed block or one with a short or odd sha counts as `malformed`. */
function parseBlocks(body) {
  const shas = [];
  let malformed = 0;
  for (const m of String(body === undefined || body === null ? '' : body).matchAll(BLOCK_RE)) {
    let parsed;
    try {
      parsed = JSON.parse(m[1]);
    } catch (e) {
      malformed += 1;
      continue;
    }
    const sha = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof parsed.sha === 'string' ? parsed.sha.toLowerCase() : null;
    if (sha === null || !SHA_RE.test(sha)) malformed += 1;
    else shas.push(sha);
  }
  return { shas, malformed };
}

/**
 * Sorts the notes of an MR into the records that count and the ones that are ignored (MCP-LOOK-2): only a note by the
 * Architect identity with a well-formed block counts. System notes carry no record.
 */
function classifyNotes(notes, architectUsername) {
  const valid = [];
  let foreign = 0;
  let malformed = 0;
  for (const note of Array.isArray(notes) ? notes : []) {
    if (!note || note.system === true) continue;
    const { shas, malformed: bad } = parseBlocks(note.body);
    if (shas.length === 0 && bad === 0) continue;
    const author = note.author && typeof note.author.username === 'string' ? note.author.username : null;
    if (author !== architectUsername) {
      foreign += shas.length + bad;
      continue;
    }
    malformed += bad;
    for (const sha of shas) valid.push({ sha, noteId: note.id });
  }
  return { valid, foreign, malformed };
}

function fail(reason, extra) {
  return Object.assign({ ok: false, rule: RULE, reason }, extra || {});
}

const WHAT_TO_DO =
  'Show the owner the board of this merge request and, after the owner agrees, record the acceptance with ' +
  'mr_look_accept (Architect), then repeat the merge.';

/** The commits of `commits` that follow `sha` (it is an ancestor of them inside the list). */
function commitsAfter(commits, sha) {
  const following = new Set([sha]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of commits) {
      if (following.has(c.id)) continue;
      if ((c.parent_ids || []).some((p) => following.has(p))) {
        following.add(c.id);
        grew = true;
      }
    }
  }
  following.delete(sha);
  return commits.filter((c) => following.has(c.id));
}

/**
 * The baseline paths a commit changes (against its first parent). For a merge of the target into the source branch
 * (every parent beyond the first is already held by the target) only a path whose merge result also differs from each
 * of those other parents counts: that is a conflict resolution, the one baseline content such a merge makes that the
 * owner could not have seen. THROWS when a read fails.
 */
async function baselinePathsOfCommit({ client, projectId, mr, commit }) {
  const parents = Array.isArray(commit.parent_ids) ? commit.parent_ids : [];
  let otherParents = [];
  if (parents.length > 1) {
    let allHeld = true;
    for (const parent of parents.slice(1)) {
      const res = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, '/repository/compare'),
        query: { from: mr.target_branch, to: parent },
      });
      if (!res.json || !Array.isArray(res.json.commits)) {
        throw new Error(`repository/compare returned no "commits" array for ${mr.target_branch}..${parent}`);
      }
      if (res.json.commits.length > 0) allHeld = false;
    }
    if (allHeld) otherParents = parents.slice(1);
  }
  const diffs = await restPaginated(client, ctxLib.projectPath(projectId, `/repository/commits/${commit.id}/diff`), {}, { maxPages: 100 });
  let paths = new Set();
  for (const d of diffs) {
    for (const p of [d && d.old_path, d && d.new_path]) if (isBaselinePath(p)) paths.add(p);
  }
  for (const parent of otherParents) {
    if (paths.size === 0) break;
    const res = await client.rest({
      method: 'GET',
      path: ctxLib.projectPath(projectId, '/repository/compare'),
      query: { from: parent, to: commit.id },
    });
    if (!res.json || !Array.isArray(res.json.diffs)) {
      throw new Error(`repository/compare returned no "diffs" array for ${parent}..${commit.id}`);
    }
    const differs = new Set();
    for (const d of res.json.diffs) {
      for (const p of [d && d.old_path, d && d.new_path]) if (isBaselinePath(p)) differs.add(p);
    }
    paths = new Set([...paths].filter((p) => differs.has(p)));
  }
  return [...paths];
}

async function evaluateBaselineLookAcceptedLeg({ client, projectId, mr, mrIid }) {
  const na = (reason) => ({ ok: true, rule: RULE, notApplicable: true, reason });
  const config = ctxLib.getProjectConfig();

  // MCP-LOOK-7: without stack/ui there is no read beyond the layer detection itself.
  let selected;
  try {
    selected = await uiGuard.isSelected(client, projectId, config.defaultBranch);
  } catch (err) {
    return fail(`could not read whether stack/ui is selected at "${config.defaultBranch}" (${err.message}) — refusing rather than reading "could not tell" as "not selected"`, { failedRead: 'layer' });
  }
  if (!selected) return na('stack/ui is not selected in this project');

  let diffs;
  try {
    diffs = await readMrChangedDiffs({ client, projectId, mr, mrIid });
  } catch (err) {
    return fail(`MR !${mrIid}: its changed files cannot be read completely (${err.message}), so a baseline change cannot be ruled out`, { failedRead: 'diff' });
  }
  const changed = new Set();
  for (const d of diffs) {
    for (const p of [d && d.old_path, d && d.new_path]) if (isBaselinePath(p)) changed.add(p);
  }
  const baselinePaths = [...changed].sort();
  if (baselinePaths.length === 0) return na(`MR !${mrIid} changes no baseline file`);

  const architect = config.roles && config.roles.architect && config.roles.architect.username;
  if (typeof architect !== 'string' || architect === '') {
    return fail('the project config names no roles.architect.username, so no "look accepted" record can be attributed to the Architect', { baselinePaths, failedRead: 'config' });
  }

  const mrPath = ctxLib.projectPath(projectId, `/merge_requests/${mrIid}`);
  let notes;
  try {
    notes = await fetchAllPages(client, `${mrPath}/notes`);
  } catch (err) {
    return fail(`MR !${mrIid}: its notes cannot be read (${err.message}), so no "look accepted" record can be found`, { baselinePaths, failedRead: 'notes' });
  }
  const { valid, foreign, malformed } = classifyNotes(notes, architect);
  const listing = `MR !${mrIid} changes baseline file(s): ${baselinePaths.join(', ')}. `;
  if (valid.length === 0) {
    const ignored = foreign + malformed;
    const why = ignored === 0
      ? 'No "look accepted" record exists on it.'
      : `No valid "look accepted" record by the Architect exists on it (${foreign} by another identity and ${malformed} malformed one(s) were ignored).`;
    return fail(`${listing}${why} ${WHAT_TO_DO}`, { baselinePaths, case: ignored === 0 ? 'no-record' : 'no-valid-record' });
  }

  let commits;
  try {
    commits = await fetchAllPages(client, `${mrPath}/commits`);
  } catch (err) {
    return fail(`MR !${mrIid}: its commits cannot be read (${err.message}), so a record cannot be judged current`, { baselinePaths, failedRead: 'commits' });
  }
  const ids = new Set(commits.map((c) => c.id));
  const touched = new Map(); // commit id -> its baseline paths; one diff read per commit across all records
  const staleReasons = [];
  for (const record of valid) {
    if (!ids.has(record.sha)) {
      staleReasons.push(`the record of note ${record.noteId} names ${record.sha}, which is no commit of this MR`);
      continue;
    }
    let stale = null;
    for (const commit of commitsAfter(commits, record.sha)) {
      if (!touched.has(commit.id)) {
        try {
          touched.set(commit.id, await baselinePathsOfCommit({ client, projectId, mr, commit }));
        } catch (err) {
          return fail(`MR !${mrIid}: the files of commit ${commit.id} cannot be read (${err.message}), so a record cannot be judged current`, { baselinePaths, failedRead: 'commit-diff' });
        }
      }
      const paths = touched.get(commit.id);
      if (paths.length > 0) {
        stale = `the record of note ${record.noteId} names ${record.sha}, but commit ${commit.id} after it changes baseline file(s) ${paths.join(', ')}`;
        break;
      }
    }
    if (stale === null) return { ok: true, rule: RULE, baselinePaths, acceptedSha: record.sha, noteId: record.noteId };
    staleReasons.push(stale);
  }
  return fail(`${listing}Every valid "look accepted" record is stale: ${staleReasons.join('; ')}. ${WHAT_TO_DO}`, { baselinePaths, case: 'stale' });
}

module.exports = { RULE, SCHEMA, isBaselinePath, renderRecord, parseBlocks, classifyNotes, evaluateBaselineLookAcceptedLeg };

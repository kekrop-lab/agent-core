#!/usr/bin/env node
// VENDORED from agent-core@v2.19.0 — do not edit here; open a task in agent-core
/*
 * mcp-gitlab/labels.cjs — the mandatory-label-family provisioner behind the
 * `labels_ensure` and `label_create` tools (#261, child of the mcp-gitlab
 * server Issue #248). Node, `.cjs`, no dependency beyond this family's own
 * `policy.cjs` and `gitlab.cjs` — same precedent as every other file under
 * `tooling/mcp-gitlab/`. Not a tool module itself (it lives OUTSIDE
 * `tools/`, on purpose): `server.cjs` auto-discovers every `*.cjs` file
 * directly inside `tools/` and requires the exact `{name, description,
 * inputSchema, handler}` shape from each one — a shared library file placed
 * there would fail that validation. `tools/labels-ensure.cjs` and
 * `tools/label-create.cjs` both `require('../labels.cjs')` instead of
 * duplicating this module's logic or its data.
 *
 * WHY THIS EXISTS (#261's own "Why"): `tooling/provision-tracker.sh`
 * already provisions this exact label set once, by hand, at project setup.
 * A server that REQUIRES the vocabulary (policy.cjs's structural label-set
 * rules, `validateLabelSet`) must be able to GUARANTEE it exists on a fresh
 * consumer project, or its own rules are unenforceable there.
 *
 * `handoff::answered` (#341) is provisioned here for the SAME reason
 * `provision-tracker.sh`'s own header states for the four hand-typed
 * signalling names below: an already-provisioned project (this one
 * included) never re-runs that onboarding script, so `labels_ensure` is the
 * only path that ever brings a NEW signalling label into existence on it —
 * this module and that script must keep listing the identical set, by hand,
 * on both sides.
 *
 * `handoff::question` (#567) joins the same set, for the identical reason:
 * an execution role's OTHER end-of-dispatch signal, alongside
 * `handoff::done` — added by the widened `handoff_signal` tool
 * (`kind: "question"`) when a sub-session escalates an ambiguity per
 * workflow.md §11, in place of the earlier "stop and mutate nothing" text.
 *
 * NEVER DESTROY A LABEL — the hard rule this whole module is graded on
 * (field-notes.md §1, restated here because it is this file's own
 * governing constraint, not merely a cross-reference): deleting a project
 * label ANONYMIZES its entire history — every surviving
 * `resource_label_events` row that named it reads `label: null` afterwards
 * — and RENAMING one rewrites what those same historical events display,
 * retroactively, because the reference is live, not a snapshot. Neither
 * operation exists anywhere in this file, not as a flag, not as an escape
 * hatch: there is no `deleteLabel`/`renameLabel` function here, and neither
 * exported tool advertises one (`tests/mcp-gitlab-labels-provision.test.sh`
 * asserts this against the SERVER'S OWN advertised tool list, never by
 * probing for a runtime error). Provisioning is additive and idempotent
 * only: an already-present label is left completely untouched (never
 * re-coloured, never re-described), and a name collision that this module
 * cannot silently resolve (`createUserLabel` below) is a REFUSAL naming the
 * conflict, never a silent overwrite.
 *
 * DERIVED, NOT DUPLICATED — the mandatory kind::/status::/issue:: NAME SETS
 * below are computed from policy.cjs's own exported constants
 * (`KIND_VALUES`, `TASK_GRAPH`, `ISSUE_GRAPH`, `BLOCKED_LABEL`), bound by
 * `require`, exactly the same precedent policy.cjs itself already uses for
 * `check-status-transitions.cjs`'s `ALLOWED_TRANSITIONS` — never a second,
 * hand-typed copy of "the label vocabulary" (#261's own dispatch
 * instruction). Only SEVEN pure signalling labels have no equivalent
 * anywhere in policy.cjs at all (`handoff::done`, `handoff::answered`,
 * `handoff::question`, `qa::passed`, `review::approved`,
 * `review::not-applicable`, `follow-up`) — those are the one legitimate
 * hand-typed name set in this module, because there is nothing to derive
 * them from. `handoff::answered` (#341) joined this set for the identical
 * reason the other four are here: it is a signalling label read relative to
 * `status::awaiting-answer`, never a `status::` value of its own
 * (workflow.md §3's own distinction between the two families), so
 * policy.cjs's status graphs have nothing to derive it from either.
 * `review::not-applicable` (#516) joined it the same way: it sits on an MR,
 * alongside `review::approved`, not on a status graph — the merge gate's
 * review leg accepts either one, and `mr_merge` additionally checks the
 * MR's own changed paths before honouring it (see tools/mr-merge.cjs's own
 * header) — a checked carve-out, never a self-signed waiver. `handoff::question`
 * (#567) joined it for the same reason as `handoff::answered`: a signalling
 * label read relative to whatever status the Task is currently at, never a
 * `status::` value of its own, so there is nothing in policy.cjs's status
 * graphs to derive it from either.
 *
 * COLOURS/DESCRIPTIONS ARE TRANSCRIBED BY HAND from
 * `tooling/provision-tracker.sh`'s own `LABELS` table — that script is
 * bash, so this Node module cannot `require` it the way it requires
 * `policy.cjs`. This is the SAME drift shape `policy.cjs`'s own
 * `PROJECT_CONFIG_SCHEMA` loader already documents and accepts for its own
 * reason: kept in sync only by a human/Architect edit to both files at
 * once, never by construction. What IS enforced by construction is the
 * NAME SET: `assertVocabularyInSync()` below throws at module load time if
 * this file's own colour/description table and policy.cjs's derived name
 * set ever disagree on which names exist — so a future edit to either file
 * that drops or adds a name fails loudly here instead of silently
 * diverging.
 *
 * `repo::*` IS DELIBERATELY OUT OF `provision-tracker.sh`'s OWN TABLE (its
 * own header: "provisioning them per project would shadow the shared group
 * label") — so this module has no reference colour/description for it
 * either. `ensureLabels()` therefore only ever touches ONE specific
 * `repo::*` label when the caller names it explicitly (`repoLabel`), using
 * this module's OWN default colour/description (documented at
 * `REPO_LABEL_DEFAULT_COLOR`/`REPO_LABEL_DEFAULT_DESCRIPTION` below, since
 * there is no canonical source to transcribe) — created if absent, and
 * otherwise never touched, exactly like every other label here.
 */

'use strict';

const policy = require('./policy.cjs');
const { GitlabRequestError, restPaginated } = require('./gitlab.cjs');

// ---------------------------------------------------------------------------
// Small refusal-shape helpers — same two-shape convention policy.cjs's own
// validators use (never a bare boolean): a refusal always names the rule
// that fired and the value it rejected.
// ---------------------------------------------------------------------------

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

class LabelsProvisionError extends Error {}

// ---------------------------------------------------------------------------
// Mandatory-family name sets — derived from policy.cjs, see header comment.
// ---------------------------------------------------------------------------

const KIND_LABEL_NAMES = policy.KIND_VALUES.map((k) => `kind::${k}`);

const TASK_STATUS_LABEL_NAMES = Array.from(
  new Set(
    [].concat(
      policy.TASK_GRAPH.entryStates,
      Object.keys(policy.TASK_GRAPH.transitions),
      policy.TASK_GRAPH.parkLabel ? [policy.TASK_GRAPH.parkLabel] : [],
    ),
  ),
);

const ISSUE_STATUS_LABEL_NAMES = Array.from(
  new Set(
    [].concat(
      policy.ISSUE_GRAPH.entryStates,
      Object.keys(policy.ISSUE_GRAPH.transitions),
      policy.ISSUE_GRAPH.terminalState ? [policy.ISSUE_GRAPH.terminalState] : [],
    ),
  ),
);

const BLOCKED_LABEL_NAME = policy.BLOCKED_LABEL;

// The one hand-typed set — see header comment: nothing in policy.cjs governs
// these nine, so there is nothing to derive them from.
const SIGNALLING_LABEL_NAMES = [
  'handoff::done',
  'handoff::answered',
  'handoff::question',
  'qa::passed',
  'review::approved',
  'review::not-applicable',
  'review::no-behaviour-change',
  'review::bug-confirmed',
  'follow-up',
];

const MANDATORY_LABEL_NAMES = Array.from(
  new Set(
    [].concat(KIND_LABEL_NAMES, TASK_STATUS_LABEL_NAMES, ISSUE_STATUS_LABEL_NAMES, [BLOCKED_LABEL_NAME], SIGNALLING_LABEL_NAMES),
  ),
);

// ---------------------------------------------------------------------------
// Colours/descriptions — transcribed by hand from provision-tracker.sh's own
// LABELS table (see header comment for why this cannot be a `require`).
// ---------------------------------------------------------------------------

const LABEL_METADATA = {
  'kind::chore': { color: '#777777', description: 'Housekeeping work outside a code module' },
  'kind::feature': { color: '#1F75CB', description: 'New user-facing capability' },
  'kind::bug': {
    color: '#B03A2E',
    description: 'A defect found outside an active Task run (a defect found inside one is an MR thread, not an item)',
  },
  'kind::change': { color: '#8E44AD', description: 'Changes previously specified behaviour (edits or removes an existing requirement)' },
  'status::backlog': { color: '#95A5A6', description: 'Created, not started' },
  'status::planning': { color: '#428BCA', description: 'Architect: plan + contracts' },
  'status::ready': {
    color: '#16A085',
    description: 'Architect: discussed and sliced, ready to dispatch without further planning',
  },
  'status::impl': { color: '#F0AD4E', description: 'Coder: implementation to green' },
  'status::tests': { color: '#E9967A', description: 'QA: failing (red) tests, test-first' },
  'status::review': { color: '#AD4363', description: 'Reviewer: audit' },
  'status::verify': {
    color: '#5CB85C',
    description: 'QA/Runner: run + adversarial edge-case tests, execution oracle',
  },
  'status::awaiting-answer': {
    color: '#ED9121',
    description: 'Parked: sub-session escalation or rework cap hit; awaiting user decision',
  },
  'issue::backlog': {
    color: '#B0BEC5',
    description: 'Issue created, not yet sliced into Tasks (coarse roll-up)',
  },
  'issue::planned': {
    color: '#2E86C1',
    description: 'Issue sliced into Tasks; authoritative lifecycle is on its Tasks',
  },
  'issue::resolved': {
    color: '#1E8449',
    description: 'All child Tasks closed; Architect sets this on closing the last one',
  },
  'handoff::done': {
    color: '#5cb85c',
    description:
      "Completion flag set by the finishing execution role on its own Task: step done, ball in Architect's court. Orthogonal to status::*; read relative to it. A claim, not an oracle.",
  },
  'handoff::answered': {
    color: '#5cb85c',
    description:
      'The user answered a park question (kekrop-task-park/1): ball back in Architect\'s court. Removed coupled with the resume out of status::awaiting-answer, same discipline as handoff::done. status::awaiting-answer without it means still waiting on the user.',
  },
  'handoff::question': {
    color: '#E67E22',
    description:
      "An execution role's other end-of-dispatch signal, alongside handoff::done: set on its own Task when a " +
      'sub-session escalates an ambiguity per workflow.md §11, its one tracker act for a STOP. Ball in ' +
      "Architect's court, same as handoff::done. Removed coupled with the Architect's next move on the Task — " +
      'into the park (status::awaiting-answer) or into the next dispatch — never a bare label_remove.',
  },
  'qa::passed': {
    color: '#5cb85c',
    description:
      'QA signed off on the MR after the verify pass: threads resolved, adversarial tests green; architect may merge. Symmetric to review::approved',
  },
  'review::approved': {
    color: '#6699cc',
    description:
      'Reviewer signed off on the MR: audit clean, no open threads. Orthogonal to status::*; read relative to it. Symmetric to qa::passed',
  },
  'review::not-applicable': {
    color: '#8E44AD',
    description:
      'Review is skipped for this MR because its entire value is a measurement no independent re-run could add ' +
      'anything to (workflow_overrides.md §6/§11). Architect-only; mr_merge accepts it in place of review::approved ' +
      'ONLY after confirming the MR\'s own changed paths touch no executable logic.',
  },
  'review::no-behaviour-change': {
    color: '#2980B9',
    description:
      "Reviewer's chore verdict on the MR under the stack/docs layer: the diff changes no behaviour and contradicts no fact. " +
      "Required by mr_merge on a kind::chore Task's MR; lives on the MR beside review::approved, never on the Task.",
  },
  'review::bug-confirmed': {
    color: '#2980B9',
    description:
      "Reviewer's bug verdict on the MR under the stack/docs layer: the new test asserts what the Task's named facts say and the code now matches them. " +
      "Required by mr_merge on a kind::bug Task's MR; lives on the MR beside review::approved, never on the Task.",
  },
  blocked: {
    color: '#D9534F',
    description:
      'Visual marker: this task has at least one open dependency (depends-on line stays authoritative for same-project deps; label is authoritative, hand-maintained, for cross-project ones)',
  },
  'follow-up': {
    color: '#F39C12',
    description:
      "Created directly, mid-run, as a loose end (workflow.md §7): no milestone, status::backlog, depends-on records only a known dependency (never inferred). Filter to review in bulk what was created on your behalf",
  },
};

// Fail loudly, at require() time, on any drift between policy.cjs's derived
// name set and this file's own hand-transcribed metadata table — see header
// comment. Every consumer of this module (both tools, the test oracle)
// requires this file first, so the check runs before anything else here can
// be called.
(function assertVocabularyInSync() {
  const metadataKeys = Object.keys(LABEL_METADATA);
  const missing = MANDATORY_LABEL_NAMES.filter((n) => !Object.prototype.hasOwnProperty.call(LABEL_METADATA, n));
  const extra = metadataKeys.filter((n) => !MANDATORY_LABEL_NAMES.includes(n));
  if (missing.length > 0 || extra.length > 0) {
    throw new LabelsProvisionError(
      'labels.cjs vocabulary drift: policy.cjs\'s derived mandatory-family names and this module\'s own ' +
        `colour/description table disagree (missing metadata for: ${JSON.stringify(missing)}; metadata entries ` +
        `with no mandatory-family source: ${JSON.stringify(extra)})`,
    );
  }
})();

/** Every mandatory label, as {name, color, description}, sorted by name. */
function mandatoryLabelSpecs() {
  return MANDATORY_LABEL_NAMES.slice()
    .sort()
    .map((name) => Object.assign({ name }, LABEL_METADATA[name]));
}

// Colour of a layer-declared kind label (VEN-KIND-11); its description is the manifest's own.
const LAYER_KIND_COLOR = '#34495E';

/**
 * The `kind::<name>` labels of the selected layers' kinds, as {name, color, description}, in
 * declaration order. They are NOT part of MANDATORY_LABEL_NAMES (the core vocabulary the metadata table
 * above is checked against): they exist only while their layer is selected, so a layer that is not
 * selected gets no label and an existing one is never touched (VEN-KIND-11).
 */
function layerKindLabelSpecs(projectDir) {
  return policy.layerKinds(projectDir).map((k) => ({
    name: `kind::${k.name}`,
    color: LAYER_KIND_COLOR,
    description: k.description || `Kind declared by ${k.layer} (follows kind::${k.follows})`,
  }));
}

// ---------------------------------------------------------------------------
// Structural-family membership — what `label_create` refuses.
// ---------------------------------------------------------------------------

const STRUCTURAL_PREFIX_RE = [/^kind::/, /^status::/, /^issue::/, /^repo::/];

/**
 * True when `name` belongs to a structural family (kind::, status::,
 * issue::, repo::, or one of the fixed signalling labels including
 * `blocked`) — i.e. a name that `label_create` must refuse and that only
 * `labels_ensure` (or the group-level owner, for repo::*) may bring into
 * existence.
 *
 * Comparison is CASE-INSENSITIVE and ignores SURROUNDING whitespace
 * (`.trim().toLowerCase()`) — deliberately MORE PERMISSIVE than the server's
 * own notion of "the same name", not a mirror of it. Measured directly
 * against this GitLab CE instance (Reviewer, MR !279, throwaway labels
 * created then deleted — brand-new, so no `resource_label_events` history to
 * anonymize, field-notes.md §1):
 *   - Case is NOT collapsed server-side: `POST .../labels` with
 *     "zzreviewer-probe::case-test" and then "ZZReviewer-Probe::Case-Test"
 *     both answered `201 Created` as two separate, independent labels.
 *     GitLab treats case-varied label names as DISTINCT.
 *   - Surrounding whitespace IS stripped before the uniqueness check:
 *     re-posting the same text padded with leading/trailing spaces answered
 *     `400` ("has already been taken") against the label already created.
 * So this check is a DELIBERATE POLICY OF THIS MODULE, not an approximation
 * of server behaviour: the server would happily create "Kind::Chore"
 * alongside "kind::chore" as two unrelated labels, and this function refuses
 * that anyway, because a case-varied near-duplicate of a mandatory-family
 * name is exactly the confusion this module exists to prevent for a human or
 * tool skimming the label list — "stricter than the server" is the intended
 * outcome here, not a gap to close by relaxing this check to match GitLab.
 * The "::" scope separator itself needs no special handling beyond this:
 * `STRUCTURAL_PREFIX_RE` matches a plain string prefix, so a suffix with
 * extra internal whitespace around the separator (e.g. "kind:: chore")
 * already matched `/^kind::/` before the whitespace-handling change — only
 * whitespace LEADING the whole name (" kind::chore") needed the added
 * `.trim()` to still be caught.
 */
function isStructuralLabelName(name) {
  if (typeof name !== 'string') return false;
  const normalized = name.trim().toLowerCase();
  if (normalized.length === 0) return false;
  if (STRUCTURAL_PREFIX_RE.some((re) => re.test(normalized))) return true;
  if (normalized === BLOCKED_LABEL_NAME.toLowerCase()) return true;
  if (SIGNALLING_LABEL_NAMES.some((n) => n.toLowerCase() === normalized)) return true;
  return false;
}

// ---------------------------------------------------------------------------
// repo::* — created if absent, only when explicitly named by the caller;
// never touched otherwise. No reference metadata exists for it (see header
// comment), so this module carries its own default.
// ---------------------------------------------------------------------------

const REPO_LABEL_PREFIX_RE = /^repo::/;
const REPO_LABEL_DEFAULT_COLOR = '#428BCA';
const REPO_LABEL_DEFAULT_DESCRIPTION =
  'Group-level repository marker, shared across every project in the group. Created here only if the caller ' +
  'named it explicitly and it was absent; never edited, deleted or renamed afterwards.';

// ---------------------------------------------------------------------------
// GitLab I/O — thin wrappers over the client `createClient()` returns
// (gitlab.cjs, #251). Every write here is additive-only: POST to create,
// never PUT/DELETE against a label.
// ---------------------------------------------------------------------------

/**
 * Fetches every existing label name on `projectId`, paginated the same way
 * provision-tracker.sh's own read loop is (bounded at 20 pages of 100 —
 * matched to that same precedent; a project with more labels than that is
 * out of scope for this safety bound).
 */
// #330: used to be its own duplicated page-walking loop that, unlike
// gitlab.cjs's restPaginated (#327), handed back whatever it had collected
// so far when the page-guard bound was exhausted instead of refusing — the
// exact defect #327 fixed one level down, reintroduced here. Now delegates
// to restPaginated, the one place that loop is written, and folds the
// result into the same Set shape every caller here already expects.
async function fetchExistingLabelNames(client, projectId) {
  const list = await restPaginated(client, `/projects/${projectId}/labels`);
  const names = new Set();
  for (const label of list) {
    if (label && typeof label.name === 'string') names.add(label.name);
  }
  return names;
}

/** POSTs one new label. Never called for a name already known to exist. */
function createLabel(client, projectId, spec) {
  return client.rest({
    method: 'POST',
    path: `/projects/${projectId}/labels`,
    body: { name: spec.name, color: spec.color, description: spec.description || '' },
  });
}

// ---------------------------------------------------------------------------
// Server-caught collision detection — the honest half of the fix (Reviewer
// finding, MR !279, Critical). A pre-check-then-POST is NEVER atomic: a race
// (two concurrent writers for the same name) or a server-side notion of
// "the same name" a pre-check missed both land on the POST instead of the
// GET. Recognizing GitLab's own duplicate-title validation response lets
// every write path below turn that POST failure into the SAME
// `refuse('name-collision', ...)` shape a pre-check collision already
// produces — a caller must not be able to tell which path caught it.
// ---------------------------------------------------------------------------

// GitLab's own duplicate-title validation message, seen verbatim from this
// family's own test stub (`{"message":["Title has already been taken"]}`)
// and matching the standard Rails uniqueness-validation wording. Matched
// loosely (case-insensitive, no fixed field name) so a slightly different
// wrapping (a hash keyed by "title" vs. a bare array) still matches.
// Deliberately NOT keyed off HTTP status alone: a 4xx can just as easily
// mean an invalid colour/name value, which must stay a genuine, unhandled
// error rather than a manufactured name-collision refusal.
const LABEL_NAME_TAKEN_RE = /already\s*(?:been\s*)?taken|already\s*exists/i;

/** True when `err` is a GitLab REST failure whose body names a duplicate label title. */
function isLabelNameTakenError(err) {
  if (!(err instanceof GitlabRequestError)) return false;
  const text = String((err.responseText !== undefined ? err.responseText : err.message) || '');
  return LABEL_NAME_TAKEN_RE.test(text);
}

/**
 * Idempotently ensures every mandatory-family label exists on `projectId`
 * (create-if-absent only — an already-present label is left completely
 * untouched, per this module's own governing rule). When `repoLabel` is
 * given (a "repo::" name), it is folded into the same create-if-absent pass
 * using this module's own repo:: default metadata; when omitted, no
 * repo::* handling happens at all in this call. Returns
 * `{created: [...names], alreadyExisted: [...names], total}`.
 */
async function ensureLabels(client, projectId, { repoLabel, projectDir } = {}) {
  if (repoLabel !== undefined && repoLabel !== null) {
    if (typeof repoLabel !== 'string' || !REPO_LABEL_PREFIX_RE.test(repoLabel)) {
      throw new LabelsProvisionError(`repoLabel must be a "repo::" label name, got: ${JSON.stringify(repoLabel)}`);
    }
  }

  const specs = mandatoryLabelSpecs().concat(layerKindLabelSpecs(projectDir));
  if (repoLabel) {
    specs.push({ name: repoLabel, color: REPO_LABEL_DEFAULT_COLOR, description: REPO_LABEL_DEFAULT_DESCRIPTION });
  }

  const existing = await fetchExistingLabelNames(client, projectId);

  const created = [];
  const alreadyExisted = [];
  for (const spec of specs) {
    if (existing.has(spec.name)) {
      alreadyExisted.push(spec.name);
      continue; // additive-only, idempotent: never touch an already-present label
    }
    try {
      // eslint-disable-next-line no-await-in-loop -- one label at a time, deliberately serial
      await createLabel(client, projectId, spec);
      created.push(spec.name);
    } catch (err) {
      // The pre-check above (fetchExistingLabelNames) is a snapshot, not a
      // lock: a collision GitLab itself catches here — a concurrent
      // labels_ensure run, or a server-side notion of "already taken" the
      // exact-match pre-check missed — means the label already occupies
      // that name, exactly the outcome "already existed" describes. Any
      // other failure (a malformed colour, a transport error) is not this
      // module's to swallow and keeps propagating.
      if (!isLabelNameTakenError(err)) throw err;
      alreadyExisted.push(spec.name);
    }
  }

  return { created, alreadyExisted, total: specs.length };
}

/**
 * Creates exactly one USER label (e.g. "module::server") — refuses up
 * front for a structural-family name (`isStructuralLabelName`), and
 * refuses on a name collision against the project's existing labels rather
 * than silently leaving it alone or overwriting it. Returns the ok/refuse
 * shape; never throws for either refusal case.
 */
async function createUserLabel(client, projectId, { name, color, description } = {}) {
  if (typeof name !== 'string' || name.trim() === '') {
    return refuse('label-name', 'name must be a non-empty string', { name });
  }
  if (typeof color !== 'string' || color.trim() === '') {
    return refuse('label-color', 'color must be a non-empty string (a "#RRGGBB" hex value)', { name, color });
  }
  if (isStructuralLabelName(name)) {
    return refuse(
      'structural-family',
      `"${name}" belongs to a structural label family (kind::, status::, issue::, repo::, or a fixed ` +
        'signalling label) — provisioned only via labels_ensure and the vocabulary it enforces, never via a ' +
        'user label creation',
      { name },
    );
  }

  // Client-side pre-check: case-insensitive, trimmed — matching
  // `isStructuralLabelName`'s own normalization above, and for the same
  // reason (see that function's doc comment): a client-side "same name"
  // rule stricter than the server's own is what let a case-varied
  // near-duplicate slip through undetected in the first place. This is
  // STILL only a pre-check, never a lock — see the try/catch around the
  // POST below for the half that keeps the refusal honest even when this
  // snapshot was stale, or simply wrong about what the server considers
  // the same name.
  const existing = await fetchExistingLabelNames(client, projectId);
  const normalizedTarget = name.trim().toLowerCase();
  const collidingExisting = Array.from(existing).find((n) => n.trim().toLowerCase() === normalizedTarget);
  if (collidingExisting) {
    return refuse(
      'name-collision',
      `a label named "${name}" already exists${collidingExisting === name ? '' : ` (as "${collidingExisting}")`} — ` +
        'refusing to overwrite it (renaming or deleting a label anonymizes or rewrites its history, field-notes.md §1)',
      { name },
    );
  }

  try {
    await createLabel(client, projectId, { name, color, description: description || '' });
  } catch (err) {
    // The pre-check above can never be atomic: a race (two concurrent
    // label_create calls for the same name) or a server-side notion of
    // "the same name" it did not anticipate both land here instead of the
    // GET above. GitLab's own answer is honoured the SAME way a pre-check
    // collision already is — the same refuse('name-collision', ...) shape
    // — so a caller can never tell which path caught it (Reviewer finding,
    // MR !279, Critical).
    if (!isLabelNameTakenError(err)) throw err;
    return refuse(
      'name-collision',
      `a label named "${name}" already exists (caught by GitLab itself, not this module's own pre-check) — ` +
        'refusing to overwrite it (renaming or deleting a label anonymizes or rewrites its history, field-notes.md §1)',
      { name },
    );
  }
  return ok('label-create', { name, color, description: description || '' });
}

module.exports = {
  KIND_LABEL_NAMES,
  layerKindLabelSpecs,
  TASK_STATUS_LABEL_NAMES,
  ISSUE_STATUS_LABEL_NAMES,
  BLOCKED_LABEL_NAME,
  SIGNALLING_LABEL_NAMES,
  MANDATORY_LABEL_NAMES,
  LABEL_METADATA,
  mandatoryLabelSpecs,
  isStructuralLabelName,
  REPO_LABEL_DEFAULT_COLOR,
  REPO_LABEL_DEFAULT_DESCRIPTION,
  fetchExistingLabelNames,
  createLabel,
  isLabelNameTakenError,
  ensureLabels,
  createUserLabel,
  LabelsProvisionError,
};

// CLI for tooling/provision-tracker.sh (VEN-KIND-11): `node labels.cjs layer-kind-labels [projectDir]` prints one
// `name|color|description` row per kind of the selected layers, so the script and labels_ensure read the same set.
if (require.main === module) {
  if (process.argv[2] !== 'layer-kind-labels') {
    process.stderr.write('usage: node labels.cjs layer-kind-labels [projectDir]\n');
    process.exit(2);
  }
  // '|' separates the fields of a provisioning row, so it (and a line break) cannot stay in a description.
  const rows = layerKindLabelSpecs(process.argv[3]).map((s) => `${[s.name, s.color, s.description.replace(/[|\r\n]+/g, ' ')].join('|')}\n`);
  process.stdout.write(rows.join(''));
}

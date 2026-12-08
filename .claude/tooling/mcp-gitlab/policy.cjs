#!/usr/bin/env node
// VENDORED from agent-core@v2.52.0 — do not edit here; open a task in agent-core
/*
 * mcp-gitlab/policy — every methodology rule the future MCP-gitlab server
 * refuses on, expressed as validated DATA rather than compiled into a
 * request handler (#249). This is the foundation module of the
 * `tooling/mcp-gitlab/` gateway (#248's Issue): #250 wires the JSON-RPC
 * skeleton around it, #251 the GitLab HTTP client — neither is this file's
 * concern, and this file makes no network call and defines no protocol
 * shape of its own (Out of scope, #249's own Task text).
 *
 * Every validator here returns a plain object, NEVER a bare boolean: a
 * refusal always names the rule that fired, the value that was rejected,
 * and (where the rule is a finite set/graph) what would have been accepted
 * — that object is what an agent reads and acts on, not a stack trace.
 *
 * No dependency beyond Node's own `fs` — same precedent as
 * tooling/check-status-transitions.cjs and tooling/mine-severity.cjs: this
 * is a library first (`module.exports`), with a small CLI wrapper so the
 * table-driven shell oracle (tests/mcp-gitlab-policy.test.sh) can drive it
 * exactly like those two scripts' own oracles do, one subcommand per rule
 * area. `server.cjs` (#250) is expected to `require('./policy.cjs')`
 * directly rather than shelling out to the CLI form — the CLI exists for
 * the oracle, not as this module's primary interface.
 *
 * Usage (CLI form — see USAGE below, kept in sync by hand):
 *   node tooling/mcp-gitlab/policy.cjs work-item-type <value>
 *   node tooling/mcp-gitlab/policy.cjs kind <value> [projectDir]
 *   node tooling/mcp-gitlab/policy.cjs estimate-seconds <value>
 *       Bounds work_item_create/work_item_update's optional "estimateSeconds"
 *       field (#570) to a non-negative integer — <value> is parsed with
 *       Number() first, so a non-numeric string is rejected the same way a
 *       negative or fractional one is.
 *   node tooling/mcp-gitlab/policy.cjs model <family> <id>
 *   node tooling/mcp-gitlab/policy.cjs status-transition <task|issue> <from> <to> [parkedFrom]
 *       <from> is a status:: or issue:: label, or the literal "none" for
 *       "freshly created, nothing carried yet" (checks entry states).
 *       <to> may be the literal "none" for a Task only, meaning "close"
 *       (workflow.md §3's terminal step: remove the current label, add
 *       none) — Issue has no such removal-based terminal step (see
 *       ISSUE_GRAPH below) and refuses <to>="none".
 *       [parkedFrom] only matters when <from> is the Task park state
 *       (status::awaiting-answer); omit it otherwise.
 *   node tooling/mcp-gitlab/policy.cjs labels <task|issue> <comma,separated,labels>
 *   node tooling/mcp-gitlab/policy.cjs depends-on-serialize [file]
 *       Reads a JSON array of {"link":...,"kind":...} entries (stdin, or
 *       <file> if given) and prints the fenced kekrop-depends-on/1 block.
 *   node tooling/mcp-gitlab/policy.cjs depends-on-parse [file]
 *       Reads text CONTAINING a fenced kekrop-depends-on/1 block (stdin, or
 *       <file> if given) and prints the parsed-and-validated result as JSON.
 *   node tooling/mcp-gitlab/policy.cjs render-description [file]
 *       Reads a JSON object {"summary":...,"summaryLanguage":...,
 *       "english":...,"dependsOn":[...]} (stdin, or <file>) and prints the
 *       rendered description text.
 *   node tooling/mcp-gitlab/policy.cjs parse-description [file]
 *       Reads a rendered description text (stdin, or <file>) and prints the
 *       parsed parts as JSON — a read never returns markdown, only parts.
 *   node tooling/mcp-gitlab/policy.cjs tag-name <value>
 *   node tooling/mcp-gitlab/policy.cjs tag-kind <value> [namingJson]
 *       Final-or-pre-release tag classifier tag_create calls (#721): accepts
 *       a final vX.Y.Z or a release-candidate name (default
 *       `^v\d+\.\d+\.\d+-rc\.[1-9]\d*$`, or the regex source in
 *       [namingJson]'s own `naming["pre-release-tag"]`) and reports which
 *       kind matched. release_create keeps using `tag-name` (final only).
 *   node tooling/mcp-gitlab/policy.cjs task-branch <value>
 *   node tooling/mcp-gitlab/policy.cjs release-branch <value>
 *   node tooling/mcp-gitlab/policy.cjs revendor-branch <value>
 *   node tooling/mcp-gitlab/policy.cjs branch-name <value> [namingJson]
 *       The ONE shared branch-name validator branch_create/mr_create both
 *       call (#312): tries the task-branch pattern, the release-branch
 *       pattern, the shipped re-vendor default
 *       (`^chore\/agent-core-v\d+\.\d+\.\d+$`), then each pattern declared
 *       in [namingJson]'s own `naming["extra-branches"]` array of
 *       regex-source strings. [namingJson] is optional inline compact-JSON
 *       (default: nothing declared), e.g.
 *       {"extra-branches":["^foo\/.*$"]}. A refusal enumerates every
 *       pattern actually tried.
 *   node tooling/mcp-gitlab/policy.cjs permission <role> <tool> [argsJson] [contextJson]
 *       Checks whether <role> may call tool <tool>, per the per-role
 *       permission matrix (#262). <role> is the ALREADY-RESOLVED identity
 *       the caller speaks for — this subcommand never derives one, and there
 *       is no argument that lets a caller claim a different role than the
 *       one it was invoked with. [argsJson]/[contextJson] are optional
 *       inline compact-JSON objects (default `{}`): [argsJson] is the same
 *       "arguments" object a real "tools/call" request would carry;
 *       [contextJson] carries facts about THIS session that a narrowing rule
 *       may need but that never travels as a call argument (e.g.
 *       `{"ownTaskIid":262}` for the session's own assigned Task).
 *   node tooling/mcp-gitlab/policy.cjs architect-only-consistency [optionsJson]
 *       Asserts ARCHITECT_ONLY_TOOLS agrees with the actual enforcement data
 *       (READ_TOOLS + ROLE_TOOL_MATRIX) in BOTH directions (#257 review, MR
 *       !282, Major finding — see the Design notes bullet below). [optionsJson]
 *       is an optional inline compact-JSON object (default `{}`) with any of
 *       `toolNames` (a real tool-name inventory to check for staleness by
 *       omission — the oracle supplies this from tools/*.cjs; omitted or `[]`
 *       skips that direction), `readTools`, `roleToolMatrix`,
 *       `architectOnlyTools` (each overriding the module's own real constant,
 *       for the oracle to synthesize a deliberately-inconsistent scenario
 *       without ever editing this file's own data).
 *   node tooling/mcp-gitlab/policy.cjs tool-modules-consistency [optionsJson]
 *       Asserts every tool name named in READ_TOOLS, ARCHITECT_ONLY_TOOLS or
 *       any ROLE_TOOL_MATRIX entry has a REAL, registered tools/*.cjs module
 *       behind it (#270 — the permanent form of the sweep that found
 *       mr_label_verify routed with no module ever registered for it).
 *       [optionsJson] is an optional inline compact-JSON object (default
 *       `{}`) with any of `toolNames` (the real tool-name inventory to check
 *       against — REQUIRED for this check to do anything; omitted or `[]`
 *       skips it entirely), `readTools`, `roleToolMatrix`,
 *       `architectOnlyTools` (each overriding the module's own real
 *       constant, same convention as architect-only-consistency above).
 *
 *   Every subcommand prints exactly one line of compact JSON to stdout and
 *   exits 0 (a REFUSAL is a normal, successful CLI invocation — it is the
 *   printed `"ok":false` that carries the verdict, exactly like every other
 *   validator return value in this module). The CLI exits non-zero only on
 *   its OWN usage error (unknown subcommand, missing required argument, or
 *   unparsable JSON input) — never to encode a policy refusal.
 *
 * Design notes the oracle's table depends on, recorded here rather than
 * only in a Task description that will not ship with this file:
 *
 *   - Two status graphs (TASK_GRAPH, ISSUE_GRAPH), each declaring its own
 *     entryStates, transitions and terminal handling — see their own
 *     comments below for why they differ in shape (Task can be closed by
 *     removing its status label with no replacement; Issue's terminal
 *     state, `issue::resolved`, is a label that is REACHED and kept, never
 *     removed). Both graphs are the source of the status tables (workflow.md
 *     §3 and §2 no longer restate them —
 *     `status_transition` names the legal moves on refusal).
 *   - TASK_GRAPH's non-park transitions are bound to
 *     tooling/check-status-transitions.cjs's own ALLOWED_TRANSITIONS table
 *     by `require`, never hand-copied (#249's own Task text) — the two
 *     modules read the SAME object, so a future edit to the table cannot
 *     make them disagree silently. ISSUE_GRAPH has no analogous checker
 *     module to require — it is declared here and nowhere else.
 *   - `depends-on` is serialized as a fenced code block whose INFO STRING
 *     (the text right after the opening ``` fence) carries the schema tag
 *     `kekrop-depends-on/1`, and whose body is a single-line compact JSON
 *     array — never pretty-printed, so a round trip's exact text is
 *     trivial to assert in a shell oracle without a JSON-aware diff tool.
 *   - The description schema's "two required parts" (English body + the
 *     project-language summary) collapse to ONE body in the English case
 *     (workflow.md §2: "When it resolves to English, descriptions are
 *     plain English — no block"). Since a single rendered body cannot carry
 *     two independent English texts, renderDescription REFUSES up front
 *     when summaryLanguage is "en" and summary !== english, rather than
 *     silently dropping one of them — this is what makes
 *     parse(render(x)) recover x exactly in the English case too.
 *   - Role permissions (#262) are a SEPARATE data shape from every rule
 *     above: they gate WHO may call a tool at all, never what a call's own
 *     payload must look like. The default posture is DENY — a tool absent
 *     from a role's own matrix entry is refused, so a brand-new tool added
 *     to the server later cannot silently widen any role's authority; only
 *     the Architect gets blanket access. `checkToolPermission` never learns
 *     the caller's role itself — the caller supplies an already-resolved
 *     role string, exactly like every other validator here is handed
 *     already-parsed data rather than asked to go fetch it. That caller was,
 *     at the time this was written (#262), "the eventual server-side
 *     enforcement point, out of THIS Task's scope" — a gap that stood for a
 *     long time: `server.cjs` did not actually call this function on its
 *     live "tools/call" path until #334 wired it in (`handleToolsCall`,
 *     keyed on `MCP_GITLAB_ROLE`). Two Architect-only, illustrative tool names
 *     (`status_transition`, `mr_merge`) are deliberately named in
 *     TOOL_SUGGESTIONS despite not being registered by any tool module yet:
 *     they exist only so a refusal on them can name the Architect-only
 *     operation methodology already reserves (workflow.md §3, §6) as "what
 *     you should have called instead" — not a claim that those tools exist.
 *   - ARCHITECT_ONLY_TOOLS (#257) is a documented INVENTORY, not itself
 *     consulted by checkToolPermission — the default-deny posture already
 *     refuses any of its six names for every non-Architect role, via
 *     READ_TOOLS/ROLE_TOOL_MATRIX alone. Left alone, that makes the list
 *     pure decoration: nothing stops it from drifting away from what it
 *     claims to describe (#257 review, MR !282, Major finding — the same
 *     "documentation asserts one thing, enforcement does another" class
 *     already reworked twice in this epic, #249 and #262). checkArchitect-
 *     OnlyToolsConsistency (below) makes the claim an enforced invariant
 *     instead of a comment: it fails if a name in ARCHITECT_ONLY_TOOLS is
 *     nonetheless reachable by some non-Architect role (the list would be
 *     lying), or if a genuinely registered tool name unreachable by any
 *     non-Architect role is missing from ARCHITECT_ONLY_TOOLS (the list has
 *     gone stale by omission). It is a pure function over explicit,
 *     optionally-overridden data — never reading the filesystem or
 *     `require()`-ing a tool module itself — so the oracle
 *     (tests/mcp-gitlab-permissions.test.sh) can synthesize a deliberately
 *     inconsistent scenario in either direction without ever editing this
 *     file's own READ_TOOLS/ROLE_TOOL_MATRIX/ARCHITECT_ONLY_TOOLS, and can
 *     separately feed it the REAL tool-name inventory (read from
 *     tools/*.cjs) to check the actual, current wiring.
 *   - The machine-readable project-values file this Task's Scope names
 *     (".claude/mcp-gitlab.json or equivalent") is represented here only as
 *     a SCHEMA + loader (PROJECT_CONFIG_SCHEMA, validateProjectConfig,
 *     loadProjectConfig) — creating that file for THIS repository's own
 *     `.claude/` is deliberately not done by this Task (its dispatch scope
 *     is this file plus its own test file); drift note, one line, per the
 *     Task's own ask: this loader treats every field as a value TRANSCRIBED
 *     BY HAND from project_params.md's prose tables into the JSON file —
 *     nothing here parses project_params.md itself, so the two can only be
 *     kept in sync by a human/Architect edit to both at once, never by
 *     construction.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// The table tooling/check-status-transitions.cjs (#233) already implements — bound by
// `require`, never hand-copied (see header comment above).
const { ALLOWED_TRANSITIONS: TASK_TRANSITIONS } = require(
  path.join(__dirname, '..', 'check-status-transitions.cjs'),
);

// The release_plan step list and the validation of the "releasePlan" config block (agent-core Task #705).
// Pure data/validation, deliberately free of any policy.cjs import, so this require cannot become a cycle.
const { validateReleasePlanConfig } = require('./tools/lib/release-plan-steps.cjs');

// The Facts field format (Task #817): a pure module with no require of its own, so this file stays free of the
// GitLab client. The layer checks over the field live in tools/lib/facts-layer.cjs, which the tools require.
const factsField = require('./tools/lib/facts-field.cjs');
// The Issue-side twin (the requirement field, Task #974), pure for the same reason.
const requirementsField = require('./tools/lib/requirements-field.cjs');
// The UI-elements block of a Task (MCP-WI-29): pure like the two above.
const uiElementsField = require('./tools/lib/ui-elements-field.cjs');
const { isProjectLevelTokenType } = require('./tools/lib/token-types.cjs');

// The core role list and the reader of the roles a selected layer ships (MCP-LROLE-4). Loaded here, once, so
// the role set below is the one every consumer of this module reads.
const layerRoles = require('../layer-roles.cjs');

// ---------------------------------------------------------------------------
// Small refusal-shape helpers — every validator below returns one of these
// two shapes, never a bare boolean.
// ---------------------------------------------------------------------------

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

// ---------------------------------------------------------------------------
// Enums: work-item type, kind::, model family
// ---------------------------------------------------------------------------

const WORK_ITEM_TYPES = ['Issue', 'Task'];

function validateWorkItemType(value) {
  if (WORK_ITEM_TYPES.includes(value)) return ok('work-item-type', { value });
  return refuse('work-item-type', `"${value}" is not a recognized work-item type`, {
    value,
    allowed: WORK_ITEM_TYPES,
  });
}

// The core `kind::` set — the ONE declaration of kind names in the tools (VEN-KIND-8). A layer adds
// kinds in the `kinds` key of its manifest (stack/<layer>/layer.json, VEN-KIND-1); the accepted set
// every reader uses is this array plus the selected layers' kinds, see acceptedKinds(). The
// declaration stays on ONE line: tooling/layer-roles.cjs reads it as text at bootstrap time.
const KIND_VALUES = ['chore', 'feature', 'bug', 'change'];

/**
 * The kinds declared by the selected layers of the project at `projectDir` (default: the working
 * directory the server runs in): [{ layer, name, follows, route, description }]. Read on every call,
 * never cached, so a re-vendor is seen at once (a tool description is fixed at server start).
 */
function layerKinds(projectDir) {
  return layerRoles.kindsOfConsumer(projectDir || process.cwd(), KIND_VALUES);
}

/** Core kinds plus the kinds of the selected layers (VEN-KIND-8). */
function acceptedKinds(projectDir) {
  return KIND_VALUES.concat(layerKinds(projectDir).map((k) => k.name));
}

/**
 * The core kind a Task of `kind::<name>` is treated as wherever the docs layer decides by kind
 * (VEN-KIND-4); a core kind follows itself; null for a kind outside the accepted set.
 */
function effectiveKind(name, projectDir) {
  if (KIND_VALUES.includes(name)) return name;
  const entry = layerKinds(projectDir).find((k) => k.name === name);
  return entry ? entry.follows : null;
}

/** `effectiveKind` of a full `kind::<name>` label; null for anything else or an undeclared kind. */
function effectiveKindOfLabel(label, projectDir) {
  if (typeof label !== 'string' || !label.startsWith('kind::')) return null;
  return effectiveKind(label.slice('kind::'.length), projectDir);
}

// Where kinds are declared — named by every refusal of an undeclared kind (VEN-KIND-9).
const KIND_DECLARED_IN =
  `kinds are declared in the core declaration (${KIND_VALUES.join(', ')}) ` +
  'and in the "kinds" key of a selected layer\'s stack/<layer>/layer.json';

/** The wording of a refusal for a kind outside the accepted set (VEN-KIND-9). */
function kindRefusalText(value, accepted) {
  return `"${value}" is not an accepted kind:: value (accepted: ${accepted.join(', ')}); ${KIND_DECLARED_IN}`;
}

/** The `kind` parameter description of the item tools, generated from the accepted set (VEN-KIND-10/12). */
function kindParamDescription(projectDir) {
  const extra = layerKinds(projectDir);
  if (extra.length === 0) return `One of the portable kind:: values (${KIND_VALUES.join('/')}).`;
  return `One of the accepted kind:: values (${KIND_VALUES.concat(extra.map((k) => k.name)).join('/')}).`;
}

function validateKind(value, projectDir) {
  const accepted = acceptedKinds(projectDir);
  if (accepted.includes(value)) return ok('kind', { value });
  return refuse('kind', kindRefusalText(value, accepted), {
    value,
    allowed: accepted,
  });
}

// ---------------------------------------------------------------------------
// Time estimate — the optional "estimateSeconds" field on work_item_create/
// work_item_update (#570). This validator only bounds TYPE/RANGE (a
// non-negative integer number of seconds); the value is a human-set milestone
// input with no honest source to derive it from (that Task's own "Explicitly
// not done" section), so nothing here judges whether a given number is
// plausible. `0` is a legitimate value — it means "clear the estimate", not
// "refused" — the CALLER (work-item-create.cjs/work-item-update.cjs) decides
// what to DO with 0 vs. a positive value; this function only says whether the
// number itself is well-formed.
//
// The UNIT-SUFFIX defect this value later has to be protected from (GitLab's
// own duration parser treats a bare unitless number as HOURS, not seconds —
// measured empirically, #570) is NOT this validator's concern either: it is
// fixed once, at the one call site that ever builds a "duration" string
// (work-items.cjs's own setTimeEstimate), never by asking every caller to
// remember an "s" suffix by hand.
// ---------------------------------------------------------------------------

function validateEstimateSeconds(value) {
  if (!Number.isInteger(value) || value < 0) {
    return refuse(
      'estimate-seconds',
      `"estimateSeconds" must be a non-negative integer number of seconds, got ${JSON.stringify(value)}`,
      { value },
    );
  }
  return ok('estimate-seconds', { value });
}

// Model FAMILY is a closed enum; the exact model id is carried separately as
// a free string precisely so a new model release under an existing family
// never invalidates this enum (#249's own Task text).
const MODEL_FAMILIES = ['sonnet', 'opus', 'haiku', 'fable'];

function validateModel(value) {
  const family = value && value.family;
  const id = value && value.id;
  if (!MODEL_FAMILIES.includes(family)) {
    return refuse('model-family', `"${family}" is not a recognized model family`, {
      family,
      id,
      allowed: MODEL_FAMILIES,
    });
  }
  if (typeof id !== 'string' || id.trim() === '') {
    return refuse('model-id', 'model id must be a non-empty free string', { family, id });
  }
  return ok('model', { family, id });
}

// ---------------------------------------------------------------------------
// Status graphs — Task (status::*) and Issue (issue::*)
// ---------------------------------------------------------------------------

const STATUS_PARK_LABEL = 'status::awaiting-answer';

// Task: entry state is `status::backlog` — the one state workflow.md §3
// itself calls the accepted-not-started starting point, and the one
// §7's follow-up rule names explicitly ("status::backlog ... never
// status::ready — nobody has agreed it yet"). Transitions come from
// tooling/check-status-transitions.cjs's ALLOWED_TRANSITIONS (bound, not
// copied). The park state (status::awaiting-answer) is handled specially,
// not as a fixed table row, because its legal RESUME edge is a per-Task,
// per-park fact (the specific stage it was parked from), never a static
// edge in the table — same reasoning check-status-transitions.cjs's own
// header comment gives for treating it outside ALLOWED_TRANSITIONS. Task
// has NO terminal status LABEL: closing removes the current one and adds
// none (workflow.md §3's terminal step) — represented here as `to === null`
// being legal from any non-null, non-park `from`.
const TASK_GRAPH = {
  itemType: 'task',
  entryStates: ['status::backlog'],
  transitions: TASK_TRANSITIONS,
  parkLabel: STATUS_PARK_LABEL,
  removalTerminal: true, // closing removes the label, adds nothing
};

// Issue: the table — entry state, allowed transitions, terminal handling —
// is declared here and nowhere else (workflow.md no longer
// restates it; see the file header's Design notes bullet on why
// ISSUE_GRAPH has no `require`-bound checker module the way TASK_GRAPH does): a linear
// backlog -> planned -> resolved route (each stage may also skip straight to
// resolved, since nothing says planning is mandatory), entering at
// `issue::backlog` and terminating by REACHING `issue::resolved` — kept on
// the item, never removed, unlike Task's remove-on-close terminal step.
const ISSUE_GRAPH = {
  itemType: 'issue',
  entryStates: ['issue::backlog'],
  transitions: {
    'issue::backlog': ['issue::planned', 'issue::resolved'],
    'issue::planned': ['issue::resolved'],
  },
  parkLabel: null, // workflow.md never names an issue::awaiting-answer state
  removalTerminal: false, // resolved is reached and kept, never removed
  terminalState: 'issue::resolved',
};

function graphFor(itemType) {
  if (itemType === 'task') return TASK_GRAPH;
  if (itemType === 'issue') return ISSUE_GRAPH;
  return null;
}

// ---------------------------------------------------------------------------
// Dispatchable Task statuses (agent-core Task #558)
// ---------------------------------------------------------------------------

/**
 * The stages where an execution role is actually dispatched
 * (core/workflow.md's own status table: "dispatched to an execution role" /
 * "tests being written" / "in the Reviewer's hands, MR open" / "in QA's
 * hands") — as opposed to `status::backlog`/`status::planning`/
 * `status::ready` (Architect-only, nothing to dispatch yet) or the park
 * state (nothing runs while parked). THE ONE authoritative list —
 * `status-transition.cjs`, `handoff-accept.cjs` and
 * `tools/lib/round-boundary.cjs` all consult `isDispatchableTaskStatus`
 * below rather than each hand-copying this set; a future stage added to
 * `TASK_TRANSITIONS` is dispatchable or not by being added here, once, not
 * by every caller guessing consistently.
 */
const DISPATCHABLE_TASK_STATUSES = ['status::impl', 'status::tests', 'status::review', 'status::verify'];

/**
 * True when entering `status` (Task only — an Issue is never dispatched,
 * ISSUE_GRAPH has no counterpart list) requires a round declaration
 * (agent-core Task #558) before the transition is allowed to happen at
 * all. `itemType !== 'task'` always returns false without inspecting
 * `status` — never a hardcoded exemption a caller could forget to check.
 */
function isDispatchableTaskStatus(itemType, status) {
  if (itemType !== 'task') return false;
  return DISPATCHABLE_TASK_STATUSES.includes(status);
}

/**
 * Validates one proposed status transition against the named graph.
 *   from: a status:: or issue:: label currently on the item, or `null` for
 *         "freshly created, nothing carried yet" (checks entry states).
 *   to:   the label being added, or `null` for Task's removal-based close
 *         (illegal for Issue — see ISSUE_GRAPH.removalTerminal).
 *   parkedFrom: only consulted when `from` is the Task graph's park label;
 *         the specific stage the Task was parked from. Unlike
 *         check-status-transitions.cjs's own retrospective audit (which
 *         treats an unrecoverable parkedFrom as "not flagged" — it is
 *         auditing history it cannot always fully reconstruct), THIS
 *         validator gates a transition about to happen: an unsupplied
 *         parkedFrom on a resume attempt is refused, not waved through,
 *         because granting an ungated resume risks landing on an arbitrary
 *         stage.
 */
function validateStatusTransition(itemType, { from, to, parkedFrom } = {}) {
  const graph = graphFor(itemType);
  if (!graph) {
    return refuse('status-transition', `"${itemType}" is not a recognized item type for a status graph`, {
      itemType,
      allowed: ['task', 'issue'],
    });
  }

  // Entry check: nothing carried yet.
  if (from === null || from === undefined) {
    if (graph.entryStates.includes(to)) {
      return ok('status-transition', { itemType, from: null, to });
    }
    return refuse('status-transition', `"${to}" is not an entry state for ${itemType}`, {
      itemType,
      from: null,
      to,
      allowed: graph.entryStates,
    });
  }

  // Recognized-state check: from here on `from` is non-null, so it must name
  // a real state of THIS graph before it is allowed to fall into the Close
  // and Park branches below — neither of those branches inspects `from`
  // against the graph itself (they key off `to`), so a bogus/typo'd `from`
  // (e.g. "status::bogus-typo") previously fell through as a silent "ok"
  // instead of being refused (mcp-gitlab review, MR !273, Major finding on
  // this function). A recognized state is: an entry state, a key of the
  // transition table (i.e. it has at least one outgoing edge), the park
  // label, or the graph's own terminal state if it declares one (a terminal
  // state such as issue::resolved has no outgoing edge and so is never a
  // `transitions` key — omitting it here would misreport a legitimate
  // terminal `from` as "not recognized" instead of falling through to the
  // graph's real answer, e.g. ISSUE_GRAPH's "no removal-based terminal step").
  const knownStates = graph.entryStates
    .concat(Object.keys(graph.transitions))
    .concat(graph.parkLabel ? [graph.parkLabel] : [])
    .concat(graph.terminalState ? [graph.terminalState] : []);
  if (!knownStates.includes(from)) {
    return refuse('status-transition', `"${from}" is not a recognized ${itemType} status`, {
      itemType,
      from,
      to,
      allowed: Array.from(new Set(knownStates)),
    });
  }

  // Close: Task only, removal-based, legal from any non-null, non-park from.
  if (to === null || to === undefined) {
    if (!graph.removalTerminal) {
      return refuse(
        'status-transition',
        `${itemType} has no removal-based terminal step — reach ${graph.terminalState || 'its terminal label'} instead`,
        { itemType, from, to: null },
      );
    }
    if (from === graph.parkLabel) {
      return refuse('status-transition', `cannot close directly from the park state (${graph.parkLabel}) — resume first`, {
        itemType,
        from,
        to: null,
      });
    }
    return ok('status-transition', { itemType, from, to: null });
  }

  // Park: any non-null, non-already-parked stage may park (Task only).
  if (to === graph.parkLabel) {
    if (from === graph.parkLabel) {
      return refuse('status-transition', 'already parked — cannot park from the park state itself', {
        itemType,
        from,
        to,
      });
    }
    return ok('status-transition', { itemType, from, to });
  }

  // Resume: from the park state, legal ONLY back to the exact parkedFrom.
  if (from === graph.parkLabel) {
    if (parkedFrom === null || parkedFrom === undefined) {
      return refuse('status-transition', 'resume from the park state requires an explicit parkedFrom', {
        itemType,
        from,
        to,
      });
    }
    if (to === parkedFrom) {
      return ok('status-transition', { itemType, from, to });
    }
    return refuse('status-transition', `resume from ${graph.parkLabel} must return to ${parkedFrom}, not ${to}`, {
      itemType,
      from,
      to,
      allowed: [parkedFrom],
    });
  }

  // Ordinary edge: looked up in the graph's own transition table.
  const legal = graph.transitions[from] || [];
  if (legal.includes(to)) {
    return ok('status-transition', { itemType, from, to });
  }
  return refuse('status-transition', `${from} -> ${to} is not a legal transition for ${itemType}`, {
    itemType,
    from,
    to,
    allowed: legal,
  });
}

// ---------------------------------------------------------------------------
// Label rules
// ---------------------------------------------------------------------------

const REPO_LABEL_RE = /^repo::/;
const KIND_LABEL_RE = /^kind::/;
const STATUS_LABEL_RE = /^status::/;
const ISSUE_STATUS_LABEL_RE = /^issue::/;
const BLOCKED_LABEL = 'blocked';

/**
 * Structural label-set rules (workflow.md §2's vocabulary plus #249's own
 * Task text): exactly one status:: or issue:: label (matching the item type),
 * exactly one repo::*, exactly one kind::. `module::*` and any other label
 * carry no structural rule (workflow_overrides.md §2 — this repository has
 * none, but a consumer's module::* labels are still free-form here).
 * `blocked`'s OWN rule ("not a free label but the output of the
 * block/unblock operation") is deliberately not enforced by counting here
 * — see deriveBlocked() below, which is how a caller computes whether
 * `blocked` belongs on the item at all, rather than this function silently
 * accepting or rejecting whatever presence a caller happened to pass in.
 */
function validateLabelSet(itemType, labels, projectDir) {
  const graph = graphFor(itemType);
  if (!graph) {
    return refuse('label-set', `"${itemType}" is not a recognized item type`, {
      itemType,
      allowed: ['task', 'issue'],
    });
  }
  const list = Array.isArray(labels) ? labels : [];
  const violations = [];

  const statusRe = itemType === 'task' ? STATUS_LABEL_RE : ISSUE_STATUS_LABEL_RE;
  const statusMatches = list.filter((l) => statusRe.test(l));
  if (statusMatches.length !== 1) {
    violations.push({
      rule: itemType === 'task' ? 'exactly-one-status' : 'exactly-one-issue-status',
      detail: `found ${statusMatches.length}: ${JSON.stringify(statusMatches)}`,
    });
  }

  const repoMatches = list.filter((l) => REPO_LABEL_RE.test(l));
  if (repoMatches.length !== 1) {
    violations.push({ rule: 'exactly-one-repo', detail: `found ${repoMatches.length}: ${JSON.stringify(repoMatches)}` });
  }

  const kindMatches = list.filter((l) => KIND_LABEL_RE.test(l));
  if (kindMatches.length !== 1) {
    violations.push({ rule: 'exactly-one-kind', detail: `found ${kindMatches.length}: ${JSON.stringify(kindMatches)}` });
  }
  // A single kind:: label must also be one the project accepts (VEN-KIND-9); the check fails closed.
  if (kindMatches.length === 1) {
    const accepted = acceptedKinds(projectDir);
    const value = kindMatches[0].slice('kind::'.length);
    if (!accepted.includes(value)) violations.push({ rule: 'kind-declared', detail: kindRefusalText(value, accepted) });
  }

  if (violations.length === 0) return ok('label-set', { itemType, labels: list });
  return refuse('label-set', 'one or more structural label rules violated', { itemType, labels: list, violations });
}

/**
 * `blocked` is never set/removed as a free label — it is the OUTPUT of this
 * computation (workflow.md §3): blocked whenever at least one internal
 * (task/issue) dependency is not yet in `closedInternalIids`, or at least
 * one external (opaque) dependency is present at all (an opaque reference
 * always counts as open — it is never resolved mechanically, ever).
 * Pure/offline by construction (#249's own "Out of scope: network"):
 * `closedInternalIids` is supplied by the caller (the GitLab client, #251's
 * concern), never fetched here.
 */
function deriveBlocked(dependsOnList, closedInternalIids) {
  const closed = new Set((closedInternalIids || []).map(String));
  const list = Array.isArray(dependsOnList) ? dependsOnList : [];
  const openInternal = list.filter((e) => e && (e.kind === 'task' || e.kind === 'issue') && !closed.has(String(e.link)));
  const external = list.filter((e) => e && e.kind === 'external');
  const blocked = openInternal.length > 0 || external.length > 0;
  return {
    blocked,
    label: BLOCKED_LABEL,
    openInternal,
    external,
  };
}

// ---------------------------------------------------------------------------
// depends-on — fixed serialization, schema kekrop-depends-on/1
// ---------------------------------------------------------------------------

const DEPENDS_ON_SCHEMA = 'kekrop-depends-on/1';
const DEPENDS_ON_KINDS = ['task', 'issue', 'external'];

/**
 * Validates ONE depends-on entry's shape. Internal (`task`/`issue`) links
 * are validated for shape only here — existence against this project's own
 * tracker is a network concern, out of this module's scope (#251's
 * client); this module hands the caller a clean list to resolve. External
 * links are validated for shape only, PERIOD — they are never resolved,
 * under any condition (workflow.md §7).
 */
function validateDependsOnEntry(entry) {
  if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
    return refuse('depends-on-entry', 'entry must be an object with "link" and "kind"', { entry });
  }
  const { link, kind } = entry;
  if (!DEPENDS_ON_KINDS.includes(kind)) {
    return refuse('depends-on-entry', `"${kind}" is not a recognized depends-on kind`, {
      entry,
      allowed: DEPENDS_ON_KINDS,
    });
  }
  if (kind === 'external') {
    if (typeof link !== 'string' || link.trim() === '') {
      return refuse('depends-on-entry', 'an external link must be a non-empty string (never resolved, shape only)', {
        entry,
      });
    }
    return ok('depends-on-entry', { entry });
  }
  // task | issue — a bare iid of THIS project.
  if (!Number.isInteger(link) || link <= 0) {
    return refuse('depends-on-entry', `a "${kind}" link must be a positive integer bare iid`, { entry });
  }
  return ok('depends-on-entry', { entry });
}

function validateDependsOnList(list) {
  if (!Array.isArray(list)) {
    return refuse('depends-on-list', 'depends-on must be a JSON array ([] means "none", written explicitly)', {
      value: list,
    });
  }
  const errors = [];
  list.forEach((entry, index) => {
    const result = validateDependsOnEntry(entry);
    if (!result.ok) errors.push(Object.assign({ index }, result));
  });
  if (errors.length > 0) {
    return refuse('depends-on-list', 'one or more entries failed validation', { value: list, errors });
  }
  return ok('depends-on-list', { value: list });
}

// `\r?\n` on both fence lines: a description saved with CRLF (edited in the GitLab UI on Windows) must read like its
// LF twin (Task #871); the lazy body never swallows the `\r` of the closing line break.
const DEPENDS_ON_FENCE_RE = new RegExp(
  '```' + DEPENDS_ON_SCHEMA.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '\\r?\\n([\\s\\S]*?)\\r?\\n```',
);

/**
 * Serializes a validated depends-on list as the fixed fenced block: the
 * fence's own INFO STRING carries the schema tag, the body is compact
 * (single-line) JSON — never pretty-printed, so round-tripping is a plain
 * string comparison for the oracle. Throws (via a refusal-shaped Error,
 * see wrapOrThrow below) rather than silently serializing invalid data.
 */
function serializeDependsOn(list) {
  const validation = validateDependsOnList(list);
  if (!validation.ok) return validation;
  const body = JSON.stringify(list);
  const text = '```' + DEPENDS_ON_SCHEMA + '\n' + body + '\n```';
  return ok('depends-on-serialize', { text });
}

/**
 * Extracts and parses the fenced kekrop-depends-on/1 block out of a larger
 * text (a full rendered description, or just the block itself). The block
 * is REQUIRED to be present — "[] means none and is written explicitly"
 * (#249's own Task text): a description with no depends-on block at all is
 * a refusal, never silently treated as "none".
 */
function parseDependsOn(text) {
  if (typeof text !== 'string') {
    return refuse('depends-on-parse', 'input must be a string', { value: text });
  }
  const match = DEPENDS_ON_FENCE_RE.exec(text);
  if (!match) {
    return refuse('depends-on-parse', `no fenced ${DEPENDS_ON_SCHEMA} block found — "none" must still be written explicitly as []`, {});
  }
  let list;
  try {
    list = JSON.parse(match[1]);
  } catch (e) {
    return refuse('depends-on-parse', `fenced block body is not valid JSON: ${e.message}`, { raw: match[1] });
  }
  const validation = validateDependsOnList(list);
  if (!validation.ok) return refuse('depends-on-parse', 'parsed block failed depends-on validation', { validation });
  return ok('depends-on-parse', { value: list, matchedText: match[0] });
}

// ---------------------------------------------------------------------------
// Legacy depends-on tolerance (#263) — READ side. PERMANENT, not a
// migration bridge to delete later: every item created before #249 wrote
// its dependency as free text — `depends-on: <comma list>` (or
// `depends-on: none`) on its own line, sometimes with no such line at all,
// sometimes with the phrase folded into an ordinary sentence instead of its
// own line (unparseable prose). A read must tell these four shapes apart
// rather than ever collapsing an unknown one down to the same `[]` an
// explicit "none" produces — that is exactly the fabrication this project
// already refused once (the "no invented summary/none" precedent this
// Task's own text restates for this field: "absent and empty are different
// facts"). WRITE tolerance is the opposite of this and needs no code here:
// work_item_create/work_item_update already require `dependsOn` as a
// fully-specified, schema-valid array whenever they touch a description at
// all (never a partial set — see work-item-update.cjs) — a raw legacy
// string has never been able to reach GitLab through those two tools. The
// one place a genuine legacy value is ever given a chance to become a
// write is the one-off migration tool
// (tools/work-item-migrate-legacy.cjs); it calls `classifyLegacyDependsOn`
// below to decide, per item, whether it can resolve a real
// `renderDescription` call or must refuse and report the item by name —
// never guess (see that file's own header).
// ---------------------------------------------------------------------------

// A legacy `depends-on:` line lives on its own line (case-insensitive
// label); this project's own live history shows a bare-integer list
// ("252, 259") or the literal "none" — never workflow.md's later `#<n>`
// convention, which postdates every item this module has actually had to
// read.
const LEGACY_DEPENDS_ON_LINE_RE = /^[ \t]*depends-on:[ \t]*(.*)$/im;
const LEGACY_BARE_IID_TOKEN_RE = /^#?(\d+)$/;
const LEGACY_OPAQUE_TOKEN_RE = /^[A-Za-z0-9_][A-Za-z0-9_.\-/]*#\d+$/;

/**
 * Blanks out fenced and inline code spans, LENGTH-PRESERVING (every removed
 * character becomes a space), so a later regex's `.index` still lines up
 * with the original text. Exists because a description that merely
 * DISCUSSES this convention — e.g. this very Task's own parent Issue #248,
 * "Task #224 carries a prose `depends-on:` no machine can parse" — quotes
 * the field name inside backticks; without stripping, that quotation reads
 * as a false-positive legacy value on an item that in truth has none at
 * all (measured live against #248 while building this function — see
 * `tests/mcp-gitlab-legacy.test.sh`). A real legacy `depends-on:` line, in
 * every item this repository has ever actually carried, is never itself
 * written inside a code span.
 */
function stripCodeSpans(text) {
  return text.replace(/```[\s\S]*?```/g, (m) => ' '.repeat(m.length)).replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
}

/**
 * Parses the VALUE half of a legacy `depends-on:` line (the text after the
 * colon) into structured entries, or reports it unparseable (`ok:false`) —
 * never a partial/best-guess result. A bare iid's kind is reported as
 * "unresolved", NEVER guessed as "task" or "issue": this module makes no
 * network call (file header, `policy.cjs`'s own top comment), so which of
 * the two a given iid actually is is not a fact this function can know —
 * resolving it against the live project is the migration tool's job, not
 * this pure classifier's.
 */
function parseLegacyDependsOnValue(raw) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (value === '') return { ok: false };
  if (value.toLowerCase() === 'none') return { ok: true, empty: true, entries: [] };
  const tokens = value.split(',').map((t) => t.trim());
  const entries = [];
  for (const token of tokens) {
    if (token === '') return { ok: false };
    const bare = LEGACY_BARE_IID_TOKEN_RE.exec(token);
    if (bare) {
      entries.push({ link: Number(bare[1]), kind: 'unresolved' });
      continue;
    }
    if (LEGACY_OPAQUE_TOKEN_RE.test(token)) {
      entries.push({ link: token, kind: 'external' });
      continue;
    }
    return { ok: false };
  }
  return { ok: true, empty: false, entries };
}

/**
 * Classifies a full description text's legacy depends-on state. Returns
 * exactly one of four shapes, always `{format, entries, raw}`:
 *   - `{format:'legacy-none', entries:[], raw}` — an explicit "none".
 *   - `{format:'legacy-list', entries:[...], raw}` — a parseable list
 *     (bare-iid entries carry `kind:'unresolved'` — see
 *     `parseLegacyDependsOnValue` above).
 *   - `{format:'legacy-prose', entries:null, raw}` — the word "depends-on:"
 *     appears in the text SOMEWHERE (its own line or mid-sentence) but the
 *     value could not be parsed cleanly — `entries` stays `null`, never a
 *     guessed `[]`.
 *   - `{format:'absent', entries:null, raw:null}` — no "depends-on" text
 *     anywhere at all. Deliberately distinct from `legacy-none`: "nothing
 *     was ever written" and "none was written explicitly" are different
 *     facts (#263's own Task text) and must never collapse into one
 *     another.
 */
function classifyLegacyDependsOn(text) {
  const body = typeof text === 'string' ? text : '';
  const stripped = stripCodeSpans(body);
  const lineMatch = LEGACY_DEPENDS_ON_LINE_RE.exec(stripped);
  if (lineMatch) {
    const parsed = parseLegacyDependsOnValue(lineMatch[1]);
    const raw = lineMatch[0].trim();
    if (parsed.ok) {
      return { format: parsed.empty ? 'legacy-none' : 'legacy-list', entries: parsed.entries, raw };
    }
    return { format: 'legacy-prose', entries: null, raw };
  }
  // "depends-on:" mentioned mid-paragraph rather than on its own line (e.g.
  // "... depends-on: kekrop-lab/x#12 (closed — ...). Blocks ...") — still a
  // real legacy value, still never mechanically parseable, still reported
  // rather than silently treated as absent. A short context window around
  // the match gives a human enough to act on without claiming a parse.
  const mention = /depends-on\s*:/i.exec(stripped);
  if (mention) {
    const start = Math.max(0, mention.index - 40);
    const end = Math.min(stripped.length, mention.index + 80);
    return { format: 'legacy-prose', entries: null, raw: stripped.slice(start, end).trim() };
  }
  return { format: 'absent', entries: null, raw: null };
}

// ---------------------------------------------------------------------------
// Description schema — English body + project-language summary, rendered
// ---------------------------------------------------------------------------

const DESCRIPTION_HEADER_RE = /^\*\*([A-Za-z]{2,}):\*\*[ \t]*([\s\S]*?)\n\n---\n\n([\s\S]*)$/;
// Same language-header pattern, but not anchored to the start of the text —
// a legacy item's `**RU:**`/`---` split is not always the very first thing
// in the description (e.g. a legacy `depends-on:` line, or a "Dependency
// note" paragraph, sits ABOVE it). Used only by the legacy-tolerant path
// below; the strict `parseDescription`/`renderDescription` pair keeps the
// anchored version, since every description this project's own tools
// render always puts the header at position 0.
const DESCRIPTION_HEADER_SEARCH_RE = /\*\*([A-Za-z]{2,}):\*\*[ \t]*([\s\S]*?)\n\n---\n\n([\s\S]*)$/;

/**
 * Renders a description from its two REQUIRED parts (workflow.md §2) plus
 * the depends-on block. Neither part may be omitted — this function never
 * accepts a raw description string. See the file header comment for why
 * the English-language case additionally requires summary === english.
 */
function renderDescription({ summary, summaryLanguage, english, dependsOn, facts, requirements, uiElements } = {}) {
  if (typeof summary !== 'string' || summary.trim() === '') {
    return refuse('description-render', 'summary is required and must be a non-empty string', {});
  }
  if (typeof summaryLanguage !== 'string' || summaryLanguage.trim() === '') {
    return refuse('description-render', 'summaryLanguage is required and must be a non-empty string', {});
  }
  if (typeof english !== 'string' || english.trim() === '') {
    return refuse('description-render', 'english is required and must be a non-empty string', {});
  }
  const dependsOnResult = serializeDependsOn(dependsOn);
  if (!dependsOnResult.ok) return refuse('description-render', 'dependsOn failed validation', { dependsOnResult });

  const lang = summaryLanguage.toLowerCase();
  let body;
  if (lang === 'en') {
    if (summary !== english) {
      return refuse(
        'description-render',
        'summaryLanguage is "en" but summary !== english — a single rendered body cannot carry two independent English texts',
        { summary, english },
      );
    }
    body = english;
  } else {
    body = `**${lang.toUpperCase()}:** ${summary}\n\n---\n\n${english}`;
  }

  // The Facts block (Task descriptions only, MCP-POL-10) follows the depends-on block; `undefined` writes no block at
  // all (absent), `[]` writes the explicit empty one.
  let factsText = '';
  if (facts !== undefined && facts !== null) {
    const factsResult = factsField.serializeFacts(facts);
    if (!factsResult.ok) return refuse('description-render', 'facts failed validation', { factsResult });
    factsText = `\n\n${factsResult.text}`;
  }

  // The requirement block (Issue descriptions only, MCP-POL-11) takes the same place after the depends-on block. A
  // description carries one of the two fields, never both: each parser reads only the terminal fence.
  let requirementsText = '';
  if (requirements !== undefined && requirements !== null) {
    if (factsText !== '') return refuse('description-render', 'a description carries a Facts block or a requirements block, never both', {});
    const requirementsResult = requirementsField.serializeRequirements(requirements);
    if (!requirementsResult.ok) return refuse('description-render', 'requirements failed validation', { requirementsResult });
    requirementsText = `\n\n${requirementsResult.text}`;
  }

  // The UI-elements block (Task descriptions only, MCP-WI-29) is the terminal fence: after the Facts block when both
  // are present.
  let uiElementsText = '';
  if (uiElements !== undefined && uiElements !== null) {
    if (requirementsText !== '') return refuse('description-render', 'a description carries a requirements block or a UI-elements block, never both', {});
    const uiResult = uiElementsField.serializeUiElements(uiElements);
    if (!uiResult.ok) return refuse('description-render', 'uiElements failed validation', { uiResult });
    uiElementsText = `\n\n${uiResult.text}`;
  }

  const text = `${body}\n\n${dependsOnResult.text}${factsText}${requirementsText}${uiElementsText}`;
  return ok('description-render', { text });
}

/**
 * Parses a rendered description back into its parts — a read returns the
 * parts, never markdown (#249's own Task text). The depends-on block is
 * extracted first (and is REQUIRED — see parseDependsOn); the remainder is
 * checked against the language-header pattern, falling back to "plain
 * English, no block" per workflow.md §2.
 */
function parseDescription(text) {
  if (typeof text !== 'string') {
    return refuse('description-parse', 'input must be a string', { value: text });
  }
  const dependsOnResult = parseDependsOn(text);
  if (!dependsOnResult.ok) return refuse('description-parse', 'depends-on block missing or invalid', { dependsOnResult });

  const factsResult = factsField.parseFacts(text);
  if (!factsResult.ok) return refuse('description-parse', 'facts block invalid', { factsResult });
  const requirementsResult = requirementsField.parseRequirements(text);
  if (!requirementsResult.ok) return refuse('description-parse', 'requirements block invalid', { requirementsResult });
  const uiElementsResult = uiElementsField.parseUiElements(text);
  if (!uiElementsResult.ok) return refuse('description-parse', 'uiElements block invalid', { uiElementsResult });

  // Line endings are normalised on the parts (a read only): a CRLF description yields the same parts as its LF twin.
  const body = text.slice(0, text.indexOf(dependsOnResult.matchedText)).replace(/(?:\r?\n)+$/, '').replace(/\r\n/g, '\n');

  const headerMatch = DESCRIPTION_HEADER_RE.exec(body);
  if (headerMatch) {
    const summaryLanguage = headerMatch[1].toLowerCase();
    const summary = headerMatch[2];
    const english = headerMatch[3];
    return ok('description-parse', {
      summary, summaryLanguage, english, dependsOn: dependsOnResult.value, facts: factsResult.value, requirements: requirementsResult.value, uiElements: uiElementsResult.value,
    });
  }

  // No header block: plain English, no separate summary (workflow.md §2).
  return ok('description-parse', {
    summary: body,
    summaryLanguage: 'en',
    english: body,
    dependsOn: dependsOnResult.value,
    facts: factsResult.value,
    requirements: requirementsResult.value,
    uiElements: uiElementsResult.value,
  });
}

/**
 * Best-effort language-header split for the legacy-tolerant path only (see
 * `classifyLegacyDependsOn`'s file-header section) — unlike
 * `DESCRIPTION_HEADER_RE`/`parseDescription` above, this does NOT assume the
 * header sits at position 0: a legacy item's `**RU:**`/`---` split is
 * sometimes preceded by a legacy `depends-on:` line or a free-text
 * "Dependency note" paragraph (this project's own live history — #263's own
 * Task text). Nothing preceding the header is discarded: it is folded into
 * `english`, ahead of the tail that already followed `---`, so a legacy
 * read never silently drops text.
 */
function splitLegacyDescriptionBody(trimmed) {
  const match = DESCRIPTION_HEADER_SEARCH_RE.exec(trimmed);
  if (!match) {
    return { summary: trimmed, summaryLanguage: 'en', english: trimmed, noLanguageBlock: true };
  }
  const leading = trimmed.slice(0, match.index).replace(/\n+$/, '');
  const summaryLanguage = match[1].toLowerCase();
  const summary = match[2];
  const englishTail = match[3];
  const english = leading ? `${leading}\n\n${englishTail}` : englishTail;
  return { summary, summaryLanguage, english, noLanguageBlock: false };
}

/**
 * Legacy-tolerant description parse — the permanent READ counterpart to
 * `parseDescription` above, not a migration bridge (see the "Legacy
 * depends-on tolerance (#263)" section header). Prefers the strict
 * new-format parse (a real fenced `kekrop-depends-on/1` block) whenever one
 * is present; falls back to `classifyLegacyDependsOn` plus
 * `splitLegacyDescriptionBody` otherwise. NEVER refuses on a string input —
 * a read must always come back with SOME structure, explicit about what it
 * does and does not know (`dependsOn.format`, `noLanguageBlock`), rather
 * than throwing the caller back to "no result at all" for text this
 * project's own history is full of.
 */
function parseDescriptionLegacyTolerant(text) {
  if (typeof text !== 'string') {
    return refuse('description-parse-legacy-tolerant', 'input must be a string', { value: text });
  }

  // The Facts block is read on its own and never refuses this tolerant read: an unreadable block is reported as
  // `factsError` with `facts` null, and the text is stripped of every such block so it cannot leak into a legacy body.
  const factsResult = factsField.parseFacts(text);
  const factsParts = factsResult.ok ? { facts: factsResult.value } : { facts: null, factsError: factsResult.reason };
  // Read-only path: normalise CRLF once the Facts block is stripped, so every regex below sees plain `\n`.
  // The requirement block of an Issue is read and stripped the same way, with its own `requirementsError`.
  const requirementsResult = requirementsField.parseRequirements(text);
  Object.assign(factsParts, requirementsResult.ok
    ? { requirements: requirementsResult.value }
    : { requirements: null, requirementsError: requirementsResult.reason });
  // The UI-elements block of a Task is read and stripped the same way, with its own `uiElementsError`.
  const uiElementsResult = uiElementsField.parseUiElements(text);
  Object.assign(factsParts, uiElementsResult.ok
    ? { uiElements: uiElementsResult.value }
    : { uiElements: null, uiElementsError: uiElementsResult.reason });
  text = requirementsField.stripRequirements(factsField.stripFacts(uiElementsField.stripUiElements(text))).replace(/\r\n/g, '\n');

  const strict = parseDependsOn(text);
  if (strict.ok) {
    const body = text.slice(0, text.indexOf(strict.matchedText)).replace(/\n+$/, '');
    const headerMatch = DESCRIPTION_HEADER_RE.exec(body);
    const parts = headerMatch
      ? { summary: headerMatch[2], summaryLanguage: headerMatch[1].toLowerCase(), english: headerMatch[3] }
      : { summary: body, summaryLanguage: 'en', english: body };
    return ok(
      'description-parse-legacy-tolerant',
      Object.assign({}, parts, {
        noLanguageBlock: !headerMatch,
        dependsOn: { format: 'new', entries: strict.value, raw: null },
      }, factsParts),
    );
  }

  const legacy = classifyLegacyDependsOn(text);
  const parts = splitLegacyDescriptionBody(text.replace(/\n+$/, ''));
  return ok(
    'description-parse-legacy-tolerant',
    Object.assign({ summary: parts.summary, summaryLanguage: parts.summaryLanguage, english: parts.english }, {
      noLanguageBlock: parts.noLanguageBlock,
      dependsOn: legacy,
    }, factsParts),
  );
}

// ---------------------------------------------------------------------------
// Naming rules — tag, task branch, release branch, the shipped re-vendor
// branch, plus any project-declared extras. The PATTERNS are project config
// (a consumer's own tag/branch conventions); the REQUIREMENT that they be
// checked at all is not (#249's own Task text). Defaults below are THIS
// repository's own conventions (project_params.md §3/§9).
// ---------------------------------------------------------------------------

const DEFAULT_TAG_PATTERN = /^v\d+\.\d+\.\d+$/;
const DEFAULT_TASK_BRANCH_PATTERN = /^task\/\d+-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DEFAULT_RELEASE_BRANCH_PATTERN = /^chore\/release-v\d+\.\d+\.\d+$/;
// #312: the branch tooling/apply.sh itself hardcodes on EVERY consumer's
// re-vendor (`BRANCH="chore/agent-core-$TAG"`) — a third SHIPPED DEFAULT,
// not a per-project config choice, because the shipped tooling produces it
// everywhere, not just here (this repository's own case, project_params.md
// §3/§9, is one instance of a pattern every consumer hits).
const DEFAULT_REVENDOR_BRANCH_PATTERN = /^chore\/agent-core-v\d+\.\d+\.\d+$/;

function validateAgainstPattern(rule, value, pattern) {
  if (typeof value !== 'string' || !pattern.test(value)) {
    return refuse(rule, `"${value}" does not match ${pattern}`, { value, pattern: pattern.source });
  }
  return ok(rule, { value, pattern: pattern.source });
}

function validateTagName(value, pattern) {
  return validateAgainstPattern('tag-name', value, pattern || DEFAULT_TAG_PATTERN);
}

// #721: release-candidate tags (vX.Y.Z-rc.N) for test-stand deliveries. N is
// an integer from 1 (no rc.0, no leading zeros), lower-case "rc" only — an
// ambiguous spelling would let a mistyped name start a pipeline.
const DEFAULT_PRERELEASE_TAG_PATTERN = /^v\d+\.\d+\.\d+-rc\.[1-9]\d*$/;

/**
 * compilePreReleaseTagPattern — resolves the pre-release tag pattern: this
 * project's `naming["pre-release-tag"]` (one regex-source string) when
 * declared, else DEFAULT_PRERELEASE_TAG_PATTERN. A declared value that is not
 * a non-empty string or not a usable RegExp source is a refusal, never
 * silently ignored — a typo must not quietly fall back to the default and
 * hide that the project's own pattern is not in force.
 */
function compilePreReleaseTagPattern(naming) {
  const raw = naming && naming['pre-release-tag'];
  if (raw === undefined || raw === null) {
    return ok('pre-release-tag-pattern', { pattern: DEFAULT_PRERELEASE_TAG_PATTERN, source: 'default' });
  }
  if (typeof raw !== 'string' || raw.trim() === '') {
    return refuse('pre-release-tag-pattern', '"naming[\\"pre-release-tag\\"]", when present, must be a non-empty regex-source string', {
      value: raw,
    });
  }
  try {
    return ok('pre-release-tag-pattern', { pattern: new RegExp(raw), source: 'project' });
  } catch (e) {
    return refuse('pre-release-tag-pattern', `"naming[\\"pre-release-tag\\"]" is not a valid regex source: ${e.message}`, {
      value: raw,
    });
  }
}

/**
 * validateTagKind — accepts a tag name that is EITHER a final release
 * (DEFAULT_TAG_PATTERN) OR a pre-release (see above), reporting which as
 * `kind` ("release" | "pre-release"). Final is tried first, so a project
 * override can never reclassify a final tag as a pre-release. Used by
 * tag_create only; release_create stays final-only via validateTagName.
 */
function validateTagKind(value, naming) {
  const compiled = compilePreReleaseTagPattern(naming);
  if (!compiled.ok) {
    return refuse('tag-name', compiled.reason, { value });
  }
  const pre = compiled.pattern;
  if (typeof value === 'string') {
    if (DEFAULT_TAG_PATTERN.test(value)) {
      return ok('tag-name', { value, kind: 'release', pattern: DEFAULT_TAG_PATTERN.source });
    }
    if (pre.test(value)) {
      return ok('tag-name', { value, kind: 'pre-release', pattern: pre.source });
    }
  }
  return refuse(
    'tag-name',
    `"${value}" matches neither the final release pattern ${DEFAULT_TAG_PATTERN} nor the pre-release pattern ${pre}`,
    { value, tried: [DEFAULT_TAG_PATTERN.source, pre.source] },
  );
}

function validateTaskBranch(value, pattern) {
  return validateAgainstPattern('task-branch', value, pattern || DEFAULT_TASK_BRANCH_PATTERN);
}

function validateReleaseBranch(value, pattern) {
  return validateAgainstPattern('release-branch', value, pattern || DEFAULT_RELEASE_BRANCH_PATTERN);
}

function validateRevendorBranch(value, pattern) {
  return validateAgainstPattern('revendor-branch', value, pattern || DEFAULT_REVENDOR_BRANCH_PATTERN);
}

/**
 * validateBranchName — the ONE shared branch-name validator every tool that
 * checks a branch name calls (#312), replacing branch_create's and
 * mr_create's own hand-rolled two-pattern checks. Tries, IN ORDER: this
 * project's task-branch pattern, its release-branch pattern, the shipped
 * re-vendor default (DEFAULT_REVENDOR_BRANCH_PATTERN above — every
 * consumer's own re-vendor branch, never a per-project config choice), then
 * each pattern this project has declared under `naming["extra-branches"]`
 * (an OPTIONAL array of regex-source strings on the project config's
 * `naming` object — PROJECT_CONFIG_SCHEMA below). `naming` itself, or its
 * `extra-branches` key, may be omitted/null/undefined entirely: a project
 * declaring nothing extra behaves exactly as it did before #312 (plus the
 * re-vendor default, which is not "extra" — it is always tried). A refusal
 * ENUMERATES EVERY PATTERN ACTUALLY TRIED (label + source), so the next
 * person hitting it sees exactly what this project accepts, not just "no
 * match" (#312's own Done-when #3).
 *
 * `naming["extra-branches"]` entries that are not usable RegExp sources
 * (not a non-empty string, or a string `new RegExp()` itself rejects) are a
 * refusal in their own right — a silently-skipped malformed entry would let
 * a typo in a project's own config quietly narrow what it thinks it
 * declared, without ever being told.
 */
function validateBranchName(value, naming) {
  const rawExtra = naming && naming['extra-branches'];
  const extraPatterns = [];
  if (rawExtra !== undefined && rawExtra !== null) {
    if (!Array.isArray(rawExtra)) {
      return refuse('branch-name', '"naming[\\"extra-branches\\"]" must be an array of pattern strings', {
        value,
        naming,
      });
    }
    const entryErrors = [];
    rawExtra.forEach((source, index) => {
      if (typeof source !== 'string' || source.trim() === '') {
        entryErrors.push({ index, source, reason: 'must be a non-empty string' });
        return;
      }
      try {
        extraPatterns.push(new RegExp(source));
      } catch (e) {
        entryErrors.push({ index, source, reason: e.message });
      }
    });
    if (entryErrors.length > 0) {
      return refuse('branch-name', 'one or more naming["extra-branches"] entries are not valid regex sources', {
        value,
        naming,
        entryErrors,
      });
    }
  }

  const attempts = [
    { label: 'task-branch', pattern: DEFAULT_TASK_BRANCH_PATTERN },
    { label: 'release-branch', pattern: DEFAULT_RELEASE_BRANCH_PATTERN },
    { label: 're-vendor-branch', pattern: DEFAULT_REVENDOR_BRANCH_PATTERN },
  ].concat(extraPatterns.map((pattern, index) => ({ label: `extra-branch[${index}]`, pattern })));

  if (typeof value === 'string') {
    for (const attempt of attempts) {
      if (attempt.pattern.test(value)) {
        return ok('branch-name', { value, matched: attempt.label, pattern: attempt.pattern.source });
      }
    }
  }

  const triedText = attempts.map((a) => `${a.label} (${a.pattern.source})`).join(', ');
  return refuse('branch-name', `"${value}" matches none of the branch patterns this project accepts: ${triedText}`, {
    value,
    tried: attempts.map((a) => ({ label: a.label, pattern: a.pattern.source })),
  });
}

// ---------------------------------------------------------------------------
// Project-values config — schema + loader only (see file header: creating
// the actual file for this repository's own .claude/ is not this Task's
// surface). Drift note (one line, per the Task's own ask): every field here
// is a value TRANSCRIBED BY HAND from project_params.md's prose tables —
// this loader never parses project_params.md itself, so the two stay in
// sync only by a human/Architect edit to both at once, never by
// construction.
// ---------------------------------------------------------------------------

const PROJECT_CONFIG_SCHEMA = 'kekrop-mcp-gitlab-config/1';

function validateProjectConfig(config) {
  if (!config || typeof config !== 'object') {
    return refuse('project-config', 'config must be an object', { value: config });
  }
  if (config.schema !== PROJECT_CONFIG_SCHEMA) {
    return refuse('project-config', `schema must be "${PROJECT_CONFIG_SCHEMA}"`, { value: config.schema });
  }
  const requiredStrings = ['host', 'projectPath', 'defaultBranch'];
  for (const key of requiredStrings) {
    if (typeof config[key] !== 'string' || config[key].trim() === '') {
      return refuse('project-config', `"${key}" is required and must be a non-empty string`, { key });
    }
  }
  if (!Number.isInteger(config.projectId) || config.projectId <= 0) {
    return refuse('project-config', '"projectId" is required and must be a positive integer', {
      value: config.projectId,
    });
  }
  if (!config.labels || typeof config.labels !== 'object') {
    return refuse('project-config', '"labels" is required and must be an object', {});
  }
  if (!config.roles || typeof config.roles !== 'object') {
    return refuse('project-config', '"roles" is required and must be an object (role -> {username, patFile})', {});
  }
  // Each role entry may carry an OPTIONAL "email", the commit identity
  // recorded for that role in project_params.md. The doc-first merge gate
  // reads roles["tech-writer"].email to check who authored a fact-file
  // commit, from this config file at the MR's target-branch tip (the MR head
  // only when the target has no docs layer yet), not from the copy this server
  // loaded at start; a present-but-malformed value is refused here rather
  // than silently never matching at merge time.
  for (const [roleKey, roleEntry] of Object.entries(config.roles)) {
    if (roleEntry && typeof roleEntry === 'object' && roleEntry.email !== undefined && roleEntry.email !== null) {
      if (typeof roleEntry.email !== 'string' || !/^[^@\s]+@[^@\s]+$/.test(roleEntry.email)) {
        return refuse('project-config', `"roles.${roleKey}.email", when present, must be an email address string`, { role: roleKey, value: roleEntry.email });
      }
    }
  }
  // #579: "naming" itself is OPTIONAL, not merely its "extra-branches" key —
  // the template (core/templates/mcp-gitlab-config.json) and
  // validateBranchName's own runtime tolerance both already promised this;
  // this validator was the one strict holdout. Absent, null and an empty
  // `{}` are all legitimate and mean "this project declares no extra branch
  // patterns", identical to before #312. A present-but-non-object value
  // (a string, a number, ...) is still malformed and refused.
  if (config.naming !== undefined && config.naming !== null) {
    if (typeof config.naming !== 'object') {
      return refuse('project-config', '"naming", when present, must be an object (tag/task-branch/release-branch patterns)', {});
    }
    // #312: "naming[\"extra-branches\"]" is OPTIONAL — a project that declares
    // nothing here behaves identically to before #312 (validateBranchName's
    // own contract). When present, it must actually be usable: an array of
    // non-empty regex-source strings, checked the same way
    // validateBranchName's own runtime guard checks it, so a malformed config
    // is refused here rather than only surfacing later as a confusing
    // "matches none of the patterns" refusal on the first branch it should
    // have accepted.
    if (config.naming['extra-branches'] !== undefined && config.naming['extra-branches'] !== null) {
      const extra = config.naming['extra-branches'];
      if (!Array.isArray(extra)) {
        return refuse('project-config', '"naming[\\"extra-branches\\"]", when present, must be an array of pattern strings', {});
      }
      for (let i = 0; i < extra.length; i += 1) {
        const source = extra[i];
        if (typeof source !== 'string' || source.trim() === '') {
          return refuse('project-config', `"naming[\\"extra-branches\\"][${i}]" must be a non-empty string`, { index: i, value: source });
        }
        try {
          // eslint-disable-next-line no-new -- validity check only, the RegExp itself is discarded
          new RegExp(source);
        } catch (e) {
          return refuse('project-config', `"naming[\\"extra-branches\\"][${i}]" is not a valid regex source: ${e.message}`, {
            index: i,
            value: source,
          });
        }
      }
    }
  }
  // #721: "naming[\"pre-release-tag\"]" is OPTIONAL — one regex-source string
  // overriding the default release-candidate pattern; checked by the same
  // helper tag_create consults at runtime, so config load and use agree.
  if (config.naming && typeof config.naming === 'object') {
    const pre = compilePreReleaseTagPattern(config.naming);
    if (!pre.ok) {
      return refuse('project-config', pre.reason, {});
    }
  }
  // agent-core Task #624 (child of Issue #620): "barrier" is OPTIONAL,
  // exactly like "naming" above — a project that declares no CI-job merge
  // barrier behaves identically whether the key is absent, null, {}, or
  // present with an empty "jobs" array (mr-merge.cjs's own barrier leg
  // treats all four the same way: no barrier declared, today's behaviour
  // byte-for-byte). When present, "jobs" (also optional within it) must be
  // an array of non-empty, DISTINCT strings — the CI job names mr_merge
  // reads individually from a pipeline's own job list, never inferred from
  // the pipeline's own aggregate status (see mr-merge.cjs's own header for
  // why: a job whose "rules:" stopped matching is simply absent, and the
  // pipeline is still reported "success").
  if (config.barrier !== undefined && config.barrier !== null) {
    if (typeof config.barrier !== 'object') {
      return refuse('project-config', '"barrier", when present, must be an object ({ "jobs": [...] })', {});
    }
    if (config.barrier.jobs !== undefined && config.barrier.jobs !== null) {
      const jobs = config.barrier.jobs;
      if (!Array.isArray(jobs)) {
        return refuse('project-config', '"barrier.jobs", when present, must be an array of job-name strings', {});
      }
      const seen = new Set();
      for (let i = 0; i < jobs.length; i += 1) {
        const name = jobs[i];
        if (typeof name !== 'string' || name.trim() === '') {
          return refuse('project-config', `"barrier.jobs[${i}]" must be a non-empty string`, { index: i, value: name });
        }
        if (seen.has(name)) {
          return refuse('project-config', `"barrier.jobs" carries a duplicate job name: ${JSON.stringify(name)}`, { value: name });
        }
        seen.add(name);
      }
    }
  }
  // "groupWrites" is OPTIONAL and boolean-only (absent = false): it switches
  // the Architect's group-level tools on (tools/lib/group-guard.cjs). Any
  // other type is refused, so a string "true" never silently leaves them
  // closed while the owner believes they are open.
  if (config.groupWrites !== undefined && typeof config.groupWrites !== 'boolean') {
    return refuse('project-config', '"groupWrites", when present, must be a boolean (true or false)', {
      key: 'groupWrites',
      value: config.groupWrites,
    });
  }
  // "secretSinkDirs" (MCP-CONF-18) is OPTIONAL: the absolute directories a file secret sink may write into
  // (tools/lib/secret-sink.cjs). Absent = empty = every file sink refused. A wrong shape is refused here so a
  // typo never silently leaves a sink closed, or opens one on a relative path that means a different place per cwd.
  if (config.secretSinkDirs !== undefined) {
    const dirs = config.secretSinkDirs;
    if (!Array.isArray(dirs)) {
      return refuse('project-config', '"secretSinkDirs", when present, must be an array of absolute directory paths', {
        key: 'secretSinkDirs',
      });
    }
    const seenDirs = new Set();
    for (let i = 0; i < dirs.length; i += 1) {
      const dir = dirs[i];
      if (typeof dir !== 'string' || dir.trim() === '') {
        return refuse('project-config', `"secretSinkDirs[${i}]" must be a non-empty string`, { key: 'secretSinkDirs', index: i });
      }
      if (!path.isAbsolute(dir)) {
        return refuse('project-config', `"secretSinkDirs[${i}]" must be an absolute path: ${JSON.stringify(dir)}`, {
          key: 'secretSinkDirs',
          index: i,
        });
      }
      // Compared after normalisation so "/a/b" and "/a/b/" count as the same entry.
      const normalized = path.resolve(dir);
      if (seenDirs.has(normalized)) {
        return refuse('project-config', `"secretSinkDirs" carries a duplicate entry: ${JSON.stringify(dir)}`, {
          key: 'secretSinkDirs',
          index: i,
        });
      }
      seenDirs.add(normalized);
    }
  }
  // #688: "workItems" is OPTIONAL, exactly like "naming"/"barrier" — absent,
  // null and {} all mean "declares nothing" (milestones not required, the
  // default completion headings). work_item_create/work_item_update read it
  // through tools/lib/work-item-checks.cjs's resolveSettings.
  if (config.workItems !== undefined && config.workItems !== null) {
    const wiCfg = config.workItems;
    if (typeof wiCfg !== 'object' || Array.isArray(wiCfg)) {
      return refuse('project-config', '"workItems", when present, must be an object', {});
    }
    if (wiCfg.usesMilestones !== undefined && wiCfg.usesMilestones !== null && typeof wiCfg.usesMilestones !== 'boolean') {
      return refuse('project-config', '"workItems.usesMilestones", when present, must be a boolean', {
        value: wiCfg.usesMilestones,
      });
    }
    if (wiCfg.completionHeadings !== undefined && wiCfg.completionHeadings !== null) {
      const headings = wiCfg.completionHeadings;
      if (!Array.isArray(headings) || headings.length === 0) {
        return refuse(
          'project-config',
          '"workItems.completionHeadings", when present, must be a non-empty array of heading strings',
          {},
        );
      }
      const seenHeadings = new Set();
      for (let i = 0; i < headings.length; i += 1) {
        const heading = headings[i];
        if (typeof heading !== 'string' || heading.trim() === '' || /[\r\n]/.test(heading)) {
          return refuse(
            'project-config',
            `"workItems.completionHeadings[${i}]" must be a non-empty single-line string`,
            { index: i, value: heading },
          );
        }
        const key = heading.trim().toLowerCase();
        if (seenHeadings.has(key)) {
          return refuse('project-config', `"workItems.completionHeadings" carries a duplicate heading: ${JSON.stringify(heading)}`, {
            value: heading,
          });
        }
        seenHeadings.add(key);
      }
    }
  }
  // #684: "noModules" is OPTIONAL — a project with no module map declares
  // `"noModules": true`, and label_create then refuses a module::* name.
  // Absent, null and false all mean "not declared" (module::* allowed).
  if (config.noModules !== undefined && config.noModules !== null && typeof config.noModules !== 'boolean') {
    return refuse('project-config', '"noModules", when present, must be a boolean', { value: config.noModules });
  }
  // agent-core Task #702: the three OPTIONAL close-time blocks the report/close tools read
  // (tools/lib/close-config.cjs owns their meaning; this validator only guarantees a malformed value is
  // refused at startup rather than surfacing as a confusing refusal on the first close). Each is absent,
  // null, or an object, exactly like "naming"/"barrier" above; unknown keys inside (e.g. "_comment") are
  // tolerated, never interpreted.
  const closeConfigCheck = validateCloseConfigBlocks(config);
  if (!closeConfigCheck.ok) return closeConfigCheck;
  // agent-core Task #705: the OPTIONAL "releasePlan" block release_plan reads (its step list, and a project's
  // added/removed/reordered steps) — tools/lib/release-plan-steps.cjs owns its meaning and its validation.
  const releasePlanReason = validateReleasePlanConfig(config.releasePlan);
  if (releasePlanReason !== null) return refuse('project-config', releasePlanReason, {});
  // Task #864 (MCP-CONF-12/13): the OPTIONAL "reviewNotApplicable.logicPaths" list the review::not-applicable
  // diff leg reads. A present but invalid value is refused here, never silently replaced by the built-in list.
  const logicPathsCheck = validateReviewNotApplicableConfig(config.reviewNotApplicable);
  if (!logicPathsCheck.ok) return logicPathsCheck;
  return ok('project-config', { config });
}

// "reviewNotApplicable" is absent, null, or an object (unknown keys such as "_comment" tolerated); inside it,
// "logicPaths" is absent/null or a non-empty array of relative path strings: a directory prefix ending in "/"
// or an exact file path. An absolute path or a ".." segment is refused: the leg compares against repository-
// relative diff paths, so such an entry could never match (or would reach outside the repository).
function validateReviewNotApplicableConfig(block) {
  if (block === undefined || block === null) return ok('project-config');
  if (typeof block !== 'object' || Array.isArray(block)) {
    return refuse('project-config', '"reviewNotApplicable", when present, must be an object ({ "logicPaths": [...] })', {});
  }
  const list = block.logicPaths;
  if (list === undefined || list === null) return ok('project-config');
  if (!Array.isArray(list) || list.length === 0) {
    return refuse(
      'project-config',
      '"reviewNotApplicable.logicPaths", when present, must be a non-empty array of path strings (an empty array is refused, never read as "use the built-in list")',
      { value: list },
    );
  }
  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    if (typeof entry !== 'string' || entry.trim() === '') {
      return refuse('project-config', `"reviewNotApplicable.logicPaths[${i}]" must be a non-empty string`, { index: i, value: entry });
    }
    // Matching is byte-exact against git's repository-relative POSIX paths (MCP-CONF-12), so an entry that is
    // not already in that normalized form could never match and would silently disable the leg (MCP-CONF-13).
    if (entry !== entry.trim()) {
      return refuse(
        'project-config',
        `"reviewNotApplicable.logicPaths[${i}]" must not have leading or trailing whitespace: ${JSON.stringify(entry)}`,
        { index: i, value: entry },
      );
    }
    if (entry.includes('\\')) {
      return refuse(
        'project-config',
        `"reviewNotApplicable.logicPaths[${i}]" must use "/" separators, not a backslash: ${JSON.stringify(entry)}`,
        { index: i, value: entry },
      );
    }
    if (entry.startsWith('/') || /^[A-Za-z]:/.test(entry)) {
      return refuse(
        'project-config',
        `"reviewNotApplicable.logicPaths[${i}]" must be a repository-relative path, not an absolute one: ${JSON.stringify(entry)}`,
        { index: i, value: entry },
      );
    }
    // One trailing "/" marks a directory prefix and is not an empty segment.
    const segments = (entry.endsWith('/') ? entry.slice(0, -1) : entry).split('/');
    if (segments.includes('..')) {
      return refuse(
        'project-config',
        `"reviewNotApplicable.logicPaths[${i}]" must not contain a ".." segment: ${JSON.stringify(entry)}`,
        { index: i, value: entry },
      );
    }
    if (segments.some((seg) => seg === '.' || seg === '')) {
      return refuse(
        'project-config',
        `"reviewNotApplicable.logicPaths[${i}]" must be a normalized path with no "." or empty segment (no leading "./", no "a//b"): ${JSON.stringify(entry)}`,
        { index: i, value: entry },
      );
    }
  }
  return ok('project-config');
}

// A positive integer cap, the shape both "reworkCap.review" and "reworkCap.qa" take.
function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function validateCloseConfigBlocks(config) {
  if (config.reworkCap !== undefined && config.reworkCap !== null) {
    if (typeof config.reworkCap !== 'object' || Array.isArray(config.reworkCap)) {
      return refuse('project-config', '"reworkCap", when present, must be an object ({ "review": <n>, "qa": <n> })', {});
    }
    for (const loop of ['review', 'qa']) {
      const v = config.reworkCap[loop];
      if (v !== undefined && v !== null && !isPositiveInteger(v)) {
        return refuse('project-config', `"reworkCap.${loop}", when present, must be a positive integer`, { value: v });
      }
    }
  }
  if (config.testsAdded !== undefined && config.testsAdded !== null) {
    const rule = config.testsAdded;
    if (typeof rule !== 'object' || Array.isArray(rule)) {
      return refuse('project-config', '"testsAdded", when present, must be an object ({ "fixed": <n> } or { "pattern": "<regex>" })', {});
    }
    const hasFixed = rule.fixed !== undefined && rule.fixed !== null;
    const hasPattern = rule.pattern !== undefined && rule.pattern !== null;
    if (hasFixed && hasPattern) {
      return refuse('project-config', '"testsAdded" declares both "fixed" and "pattern" — name exactly one rule', {});
    }
    if (hasFixed && !(Number.isInteger(rule.fixed) && rule.fixed >= 0)) {
      return refuse('project-config', '"testsAdded.fixed", when present, must be a non-negative integer', { value: rule.fixed });
    }
    if (hasPattern) {
      for (const key of ['pattern', 'paths']) {
        if (rule[key] === undefined || rule[key] === null) continue;
        if (typeof rule[key] !== 'string' || rule[key].trim() === '') {
          return refuse('project-config', `"testsAdded.${key}", when present, must be a non-empty regex source string`, { value: rule[key] });
        }
        try {
          // eslint-disable-next-line no-new -- validity check only, the RegExp itself is discarded
          new RegExp(rule[key]);
        } catch (e) {
          return refuse('project-config', `"testsAdded.${key}" is not a valid regex source: ${e.message}`, { value: rule[key] });
        }
      }
    } else if (rule.paths !== undefined && rule.paths !== null) {
      return refuse('project-config', '"testsAdded.paths" only narrows a "pattern" rule — declare "pattern" or drop "paths"', {});
    }
  }
  if (config.closeSteps !== undefined && config.closeSteps !== null) {
    if (typeof config.closeSteps !== 'object' || Array.isArray(config.closeSteps)) {
      return refuse('project-config', '"closeSteps", when present, must be an object ({ "afterFinalize": [...], "afterClose": [...] })', {});
    }
    for (const stage of ['afterFinalize', 'afterClose']) {
      const steps = config.closeSteps[stage];
      if (steps === undefined || steps === null) continue;
      if (!Array.isArray(steps)) {
        return refuse('project-config', `"closeSteps.${stage}", when present, must be an array of step strings`, {});
      }
      for (let i = 0; i < steps.length; i += 1) {
        if (typeof steps[i] !== 'string' || steps[i].trim() === '') {
          return refuse('project-config', `"closeSteps.${stage}[${i}]" must be a non-empty string`, { index: i, value: steps[i] });
        }
      }
    }
  }
  return ok('project-config', {});
}

function loadProjectConfig(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    return refuse('project-config-load', `could not read "${filePath}": ${e.message}`, { filePath });
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return refuse('project-config-load', `"${filePath}" is not valid JSON: ${e.message}`, { filePath });
  }
  return validateProjectConfig(parsed);
}

// ---------------------------------------------------------------------------
// Role permissions (#262) — the per-role tool matrix workflow.md §3 already
// mandates in prose, expressed here as data + a checker function, so a
// future request handler can REFUSE rather than merely document a rule an
// agent must remember to re-apply on every call. See the file header's
// "Design notes" bullet on role permissions for the shape rationale.
//
// The role passed to checkToolPermission is always the caller's OWN,
// already-resolved identity — never taken from a call's own arguments. How
// a real session's identity is resolved and reaches this check at all is
// the session-wiring Task's concern (Out of scope, #262's own Task text);
// this module only ever consumes a role string it is handed.
// ---------------------------------------------------------------------------

// The core roles, then (appended once ROLE_TOOL_MATRIX is defined, see "Roles shipped by selected layers"
// below) the roles of the selected layers (MCP-LROLE-4). The same array object throughout, so a consumer that
// destructures it at load time sees the final set.
// There is exactly one role set: every piece that needs it (.mcp.json generation, the pre-approval list, the launch
// validation, the report/park schemas, the permission checks) reads this export, and none keeps a list of its own
// (MCP-LROLE-4). A new consumer of the role list requires this module; it never copies the names.
const ROLES = layerRoles.CORE_ROLES.slice();

// Roles with blanket access to every tool, present or future — the
// Architect only (workflow.md §3: the sole role that creates, re-parents,
// re-prioritizes and re-statuses Issues/Tasks, and the sole role that
// merges one per workflow.md §6; deletion authority was deliberately
// withdrawn, never implemented — see workflow.md §3).
const FULL_ACCESS_ROLES = ['architect'];

// Tool names classified as read-only, callable by every role including
// Runner ("reads only" — #262's own Task text). This is an explicit
// ALLOW-LIST, never a naming convention (e.g. a "read_*" prefix) inferred
// from tool names — no such convention exists yet, and inventing one here
// would bind every future tool module to a shape this Task was never asked
// to define. `health` is the first tool this repository ever registered
// (#250); #257 adds the branches/tags/pipelines/milestones/label-events
// read-only tool set it registers (every one of them reads GitLab state and
// mutates nothing — branch_create/branch_delete/tag_create and the three
// milestone-mutating tools are deliberately NOT here, see ROLE_TOOL_MATRIX's
// own comment below for why). A later Task registering a genuine read-only
// GitLab tool adds its name here as part of that Task, the same way
// ROLE_TOOL_MATRIX itself grows — this list is never auto-derived.
// #254 adds report_get and comments_list: a role reading its own Task's
// execution report or its comment thread — including a parked question
// addressed to it — is reading tracker data it can already see, and needs
// to. This is the Architect's own routing decision, per
// workflow.md §3/§11 — see the ARCHITECT_ONLY_TOOLS comment below for
// the opposite routing of #254's seven WRITE tools.
// #252 adds work_item_get, work_item_children and work_item_list: reading a
// work item (parsed structure), its children (hierarchy widget), or a
// filtered list is a read like every other tool above — never gated any
// tighter than the rest of this list. work_item_create/work_item_update are
// NOT here (see ARCHITECT_ONLY_TOOLS below): creating/editing a tracker
// item is the Architect's exclusive authority (workflow.md §3), unlike
// reading one.
// #255 adds mr_get, mr_list and mr_discussions: reading a merge request's
// own state or its discussion threads mutates nothing, exactly like the
// other read-only tools above — mr_create/mr_update (draft-only for a
// non-Architect role) and the mr_thread_* write tools stay in each role's
// own ROLE_TOOL_MATRIX entry, never here.
// #287 adds mr_thread_list: reading every discussion thread's own notes
// (bodies, ids, resolvable/resolved flags, diff position) mutates nothing
// either — every role needs it (a Coder reads its own rework list, a
// Reviewer finds its own threads to resolve, the Architect mines them),
// exactly the same reasoning as mr_discussions's own counts-only sibling
// immediately above.
// #326 adds pipeline_jobs: listing one pipeline's own jobs (id, name,
// stage, status, duration, web URL) mutates nothing, exactly like
// pipeline_list/pipeline_get/job_log already sitting in this same list —
// it exists to make job_log/job_retry's own jobId reachable at all, so it
// gets the identical every-role-including-Runner read access those two
// pipeline-level reads already have, not a narrower one.
// #429 adds release_get/release_list: reading a published Release exposes
// nothing an execution role could not already read from the Releases page —
// unlike release_create/release_update/release_delete (ARCHITECT_ONLY_TOOLS
// below, "the Architect owns releases"), a plain read is not a release act.
// #430 adds protected_branches_list/protected_tags_list (child of the #426
// audit): reading a project's protected-ref rules (push/merge/create access
// levels, allow_force_push) mutates nothing and exposes no credential — the
// same reasoning as every other name in this list, unlike the genuinely
// variable_get in ARCHITECT_ONLY_TOOLS below (which returns an actual
// secret value; variable_list omits values and is DevOps's, #899). Deliberately NOT create/update/delete for
// protected refs — that stays out of scope entirely (Task #430's own Scope
// line): changing who may push to a protected branch is a security-boundary
// act, its own Task with its own argument if it is ever wanted.
// #633 adds pipeline_wait: a read-only, BLOCKING wait for one pipeline to
// reach a terminal status (mirrors tooling/pipeline-wait.sh's own tested
// semantics — see tools/pipeline-wait.cjs's own header for the full
// contract and the harness-ceiling measurement its default timeout is
// derived from). It merges nothing, retries nothing, cancels nothing —
// exactly the same class of operation as pipeline_get/pipeline_list right
// above it, which every role already reaches. Routed here per this Task's
// own dispatch instruction ("READ_TOOLS is the obvious home ... a Coder
// waiting on its own MR pipeline is the case that does not exist today") —
// recorded here as a proposal for the Architect to confirm, the same
// posture #630's mr_merge_checks comment above already models, not a
// silent choice.
const READ_TOOLS = [
  'health',
  'branch_get',
  'branch_compare',
  'pipeline_list',
  'pipeline_get',
  'pipeline_jobs',
  'pipeline_wait',
  'job_log',
  // job_artifact_get: read-only toward GitLab (it writes only local files under temp_md/artifacts/), so every role gets it like job_log.
  'job_artifact_get',
  'milestone_list',
  'milestone_get',
  'milestone_items',
  'label_events',
  'report_get',
  'comments_list',
  'work_item_get',
  'work_item_children',
  'work_item_list',
  'mr_get',
  'mr_list',
  'mr_discussions',
  'mr_thread_list',
  // #630 (child of Issue #628): mr_merge_checks — a READ-ONLY dry run of the
  // mr_merge gate (tools/lib/merge-gate.cjs's own shared evaluator; mutates
  // nothing, never plays a barrier job, never posts a thread). DELIBERATELY
  // WIDER than mr_merge itself (which stays Architect-only in
  // ARCHITECT_ONLY_TOOLS below, since merging/un-drafting is the Architect's
  // own act, workflow.md §6) — this tool merges nothing, so it belongs to
  // the same class of operation every other name in this list already is.
  // Two concrete cases from this milestone's own run argued for this: a
  // Coder could not see why its own MR would not merge (no path to mr_merge
  // itself, which is Architect-only by design, nor to anything that would
  // show it the SAME verdict without merging), and a Coder could not post
  // its own measurement on #629 because comment_post is Architect-only
  // (a separate, unrelated gap this entry does not close). Recorded here as
  // a decision, not a silent widening — see this Task's own handoff.
  'mr_merge_checks',
  'release_get',
  'release_list',
  'protected_branches_list',
  'protected_tags_list',
  // #645 (child of Issue #643) adds work_item_links: reading an item's own
  // RELATED links (REST GET .../issues/:iid/links) plus its divergence
  // against "dependsOn" mutates nothing and exposes no credential — the
  // same reasoning as work_item_get/work_item_children right above it.
  // work_item_link_remove is NOT here (see ARCHITECT_ONLY_TOOLS below):
  // removing a structural link is the Architect's exclusive authority,
  // exactly like work_item_create/work_item_update.
  'work_item_links',
];

// Tool names deliberately absent from BOTH READ_TOOLS and every
// non-Architect role's own ROLE_TOOL_MATRIX entry, on purpose: branch
// creation from a Task and every milestone mutation are the Architect's
// exclusive authority (workflow.md §3), and cutting a tag is the
// Architect's own act (workflow.md §12). This list is not consulted by
// checkToolPermission — the default-deny posture already refuses any tool
// absent from a role's own entry — it exists purely as a documented,
// intentional inventory so a future edit does not "discover" these names
// missing from READ_TOOLS and add them by mistake, thinking the omission
// was an oversight rather than the point (#257).
const ARCHITECT_ONLY_TOOLS = [
  'branch_create',
  'branch_delete',
  'tag_create',
  'milestone_create',
  'milestone_update', // #593 — replaces milestone_rename (removed): title and/or description, one tool
  'milestone_close',
  'milestone_reopen', // #788 — the inverse of milestone_close
  // label_create / labels_ensure (#261) landed on master after this list
  // was first written on #257's own branch and were merged in afterwards
  // — genuinely Architect-only in ROLE_TOOL_MATRIX already, just missing
  // from this documented inventory until now.
  'label_create',
  'labels_ensure',
  // #254's seven execution-report/park/comment WRITE tools: the `dispatches` list is
  // recorded live and known only to the orchestrating Architect, and workflow.md §11 is explicit that an
  // execution role hitting an ambiguity stops, signals `handoff::question`
  // (agent-core Task #567) and returns its question — the Architect still
  // writes the park comment itself, because an execution role's only tracker
  // mutation is `handoff::done` OR `handoff::question` (workflow.md §3), never
  // the park comment. report_get and comments_list — the two READ operations
  // #254 also adds — are routed the opposite way, into READ_TOOLS above, not
  // here.
  'report_open',
  'report_append_dispatch',
  // #302's report_patch_dispatch: the two-beat scheme's second beat, closing
  // an already-appended dispatches[] entry's `ended` and/or merging its
  // measured token split — the same Architect-exclusive authority as
  // report_append_dispatch immediately above, over the same record.
  'report_patch_dispatch',
  'report_finalize',
  // #344's report_correct_mined_fields: the only way to change a mined
  // field on an ALREADY-finalized report — never a silent overwrite (see
  // that tool's own header) — the same Architect-exclusive authority as
  // report_finalize immediately above, over the same record.
  'report_correct_mined_fields',
  // #447's report_correct_authored_text: a DISTINCT tool from
  // report_correct_mined_fields immediately above, for adoptionEntryText/
  // followUpsText specifically (authored prose, not a mined computation —
  // see that tool's own header) — the same Architect-exclusive authority,
  // over the same corrections[] record.
  'report_correct_authored_text',
  // #470's report_correct_dispatch_entry: corrects a dispatches[] entry's
  // role/kind/model, identified by its own seq — the same Architect-
  // exclusive authority as report_append_dispatch/report_patch_dispatch
  // above, over the same record. Unlike its two report_correct_* siblings
  // immediately above, it applies to a still-draft report too, not only an
  // already-finalized one — see that tool's own header.
  'report_correct_dispatch_entry',
  // #517's report_correct_branch: repairs an already-stored "branch" value —
  // the same Architect-exclusive authority as report_open above, over the
  // same field. Like report_correct_dispatch_entry immediately above (and
  // unlike report_correct_mined_fields/report_correct_authored_text), it
  // applies to a still-draft report too, not only an already-finalized one —
  // see that tool's own header for why (report_finalize mines the diff
  // before ever persisting, so a "code-diff-unreadable" refusal leaves the
  // report permanently draft with no other way to reach it).
  'report_correct_branch',
  'park_ask',
  'park_answer',
  'comment_post',
  'comment_update',
  // #252's two write tools: creating or editing a tracker item (Issue/Task)
  // is the Architect's exclusive authority (workflow.md §3, "the ONLY role
  // that creates ... / re-parents ... / re-statuses ..."), unlike reading
  // one — see the READ_TOOLS comment above for the opposite routing of
  // #252's three read tools (work_item_get/work_item_children/work_item_list).
  'work_item_create',
  'work_item_update',
  // #645's work_item_link_remove (child of Issue #643): removing a
  // structural RELATED link is the same Architect-exclusive authority over
  // a tracker item as work_item_create/work_item_update immediately above —
  // no non-Architect role's ROLE_TOOL_MATRIX entry names it. Its own
  // read-only sibling, work_item_links, is routed the opposite way, into
  // READ_TOOLS above (same split as work_item_get/work_item_update's own).
  'work_item_link_remove',
  // #256's mr_merge: merging (and the un-drafting it performs as part of the
  // same call) is the Architect's own action (workflow.md §6) — no
  // non-Architect role's ROLE_TOOL_MATRIX entry names it, mirroring how
  // mr_create/mr_update are draft-narrowed for those roles instead of
  // absent outright.
  'mr_merge',
  // #415's mr_close (the single Task of #406): closing an MR that must
  // never be merged is the same Architect-exclusive authority over the
  // same object as mr_merge immediately above (workflow.md §6) — no
  // non-Architect role's ROLE_TOOL_MATRIX entry names it either.
  'mr_close',
  // #1265's mr_look_accept: the "look accepted" record is worth something only because the Architect posts it after the
  // owner agreed; the merge gate trusts a record by the Architect identity alone, so no other role's ROLE_TOOL_MATRIX entry
  // names the tool.
  'mr_look_accept',
  // #1081's mr_pipeline_create: starting a merge-request pipeline for a head the
  // gate refused as pipeline-not-run (skipped or never created) is the same
  // Architect authority as pipeline_retry/job_play below; no other role's
  // ROLE_TOOL_MATRIX entry names it.
  'mr_pipeline_create',
  // #263's work_item_migrate_legacy: the one-off migration of currently-open
  // legacy items mutates tracker items exactly like work_item_create/
  // work_item_update above — the Architect's exclusive authority
  // (workflow.md §3) — no non-Architect role's ROLE_TOOL_MATRIX entry names
  // it, including a dry run (still a privileged sweep over this project's
  // own open items, not a read any other role's own READ_TOOLS entry
  // covers).
  'work_item_migrate_legacy',
  // #253's four owned operations: status changes, blocking/unblocking and
  // accepting a handoff are the Architect's exclusive authority
  // (workflow.md §3) -- no non-Architect role's ROLE_TOOL_MATRIX entry
  // names any of them. label_add/label_remove join them for the same
  // reason every execution role is read-only on the tracker except the
  // handoff::done carve-out (workflow.md §3): mutating a USER label on an
  // item is not that carve-out either.
  'status_transition',
  'item_block',
  'item_unblock',
  'handoff_accept',
  'label_add',
  'label_remove',
  // #270's item_close/item_reopen: the close/reopen operations #253
  // explicitly deferred out of its own scope and #252 never picked up.
  // Closing/reopening a Task changes its status::* label exactly like
  // status_transition/handoff_accept above (workflow.md §3) — the same
  // Architect-exclusive authority, not the handoff::done carve-out.
  // Extended to Issue (Architect scope decision, #270 rework r1, per
  // the former close procedure's "Parent-Issue Closure Sweep"): closing/reopening an
  // Issue mutates issue::resolved the same Architect-exclusive way, even
  // though the label mechanics differ from Task's (added-and-kept, never
  // removed — see item-close.cjs/item-reopen.cjs's own headers). #270's
  // release_create: cutting a release tag is already Architect-only via
  // tag_create above; creating the Release object that ships WITH it
  // (workflow_overrides.md §12) carries the identical authority, never a
  // non-Architect role's own ROLE_TOOL_MATRIX entry.
  'item_close',
  'item_reopen',
  'release_create',
  // #428's release_update (child of the #426 audit): editing the
  // description/name of an ALREADY-PUBLISHED Release — the repair path that
  // was missing when the v2.0.11 release notes shipped carrying tracker
  // iids in violation of adoption/README.md's "No tracker references" rule,
  // with no way to fix the text afterward (release_create refuses on an
  // existing tag; release_delete + re-create destroys the artifact the
  // public mirror was seeded from). Same Architect-exclusive authority as
  // release_create/release_delete/tag_create — no non-Architect role's own
  // ROLE_TOOL_MATRIX entry names it, and it is absent from READ_TOOLS (it
  // is a write).
  'release_update',
  // #288's seven tools close the three operations Matrix #280 §5.2 found
  // with NO tool at all — project CI/CD variables, tag/Release deletion,
  // pipeline/job retry. All three are Architect-only by the Task's own
  // routing decision (workflow.md §3, §12): variable_list/variable_get/
  // variable_set because the release path needs them and a Developer-role
  // token gets an identical, reason-free 403 on both read and write
  // (field-notes.md §6 — a permission floor, never something an execution
  // role escalates around on its own). Since #899 only variable_get stays
  // here: the DevOps identity is a project Maintainer and its own
  // ROLE_TOOL_MATRIX entry carries variable_list and variable_set (never
  // variable_get, which returns a value); tag_delete/release_delete because
  // both are destructive, rare, and already the Architect's own act
  // (workflow.md §12, same as tag_create/release_create above);
  // pipeline_retry/job_retry because retrying is the same authority as the
  // status/merge operations already listed here, reserved for the
  // infrastructure-flake case an execution role escalates rather than
  // handling itself.
  'variable_get',
  // Group-level CI/CD variables: Architect-only like the project ones, and
  // additionally closed unless the project config opts in with groupWrites
  // (tools/lib/group-guard.cjs decides that, from the config alone).
  'group_variable_list',
  'group_variable_get',
  'group_variable_set',
  'group_variable_delete',
  'tag_delete',
  'release_delete',
  'pipeline_retry',
  'job_retry',
  // #361's pipeline_cancel/job_cancel: the missing cancel operation
  // field-notes.md §9 prescribes ("cancel any superseded pipelines") but no
  // tool could perform — cancelling is the same authority as retrying
  // (pipeline_retry/job_retry immediately above), reserved for the
  // human/Architect decision this Task's own Scope names explicitly ("the
  // decision to cancel stays the human's/Architect's; the tool only
  // executes it"). No non-Architect role's ROLE_TOOL_MATRIX entry names
  // either, and both are absent from READ_TOOLS — these are writes.
  'pipeline_cancel',
  'job_cancel',
  // #427's job_play (child of the #426 audit): the confirmed gap that
  // actually blocked the v2.0.11 release cut — playing a manual job
  // (`when: manual`, e.g. `sync-instructions`) had no tool at all, and
  // job_retry is not a substitute (403 "Job is not retryable" on a job that
  // never ran — GitLab behaving correctly, retry only applies to
  // already-finished work). Same authority as job_retry/job_cancel/
  // pipeline_retry/pipeline_cancel immediately above: a release/pipeline
  // act, never a step any execution role's own work requires — no
  // non-Architect role's ROLE_TOOL_MATRIX entry names it, and it is absent
  // from READ_TOOLS (it is a write).
  'job_play',
  // #322's sibling_issue_create: the one cross-project WRITE workflow.md §7
  // grants at all is the Architect's own — filing a NEW Issue into a
  // DIFFERENT project's tracker. No non-Architect role's ROLE_TOOL_MATRIX
  // entry names it and it is absent from READ_TOOLS, so the same
  // default-deny posture already governing every other name in this list
  // covers it too; listed here so it is a documented, intentional inventory
  // entry rather than a future edit "discovering" it missing by mistake.
  'sibling_issue_create',
  // #353's project_settings_get: reads a project's own live merge-gate/
  // branch settings (merge_method, squash_option,
  // remove_source_branch_after_merge, only_allow_merge_if_pipeline_succeeds,
  // only_allow_merge_if_all_discussions_are_resolved, default_branch) — the
  // re-check the release plan's merge-gate-settings step needs against project_params.md at
  // every release cut, which is the Architect's own checklist step. No
  // non-Architect role's ROLE_TOOL_MATRIX entry names it and it is absent
  // from READ_TOOLS, on purpose: unlike the other read-only tools in that
  // list, this one exists ONLY to serve an Architect-owned release step, not
  // a fact any execution role needs day to day — a narrow, deliberately
  // scoped read, never a generic "GET any project field" pass-through the
  // fence exists to close (#248/#259's own doctrine: a missing operation is
  // a missing TOOL, never grounds to open a general channel).
  'project_settings_get',
  // #627's project_settings_set: the write counterpart to
  // project_settings_get, immediately above — corrects a project's own
  // live merge-gate settings (mergeMethod, squashOption,
  // removeSourceBranchAfterMerge, onlyAllowMergeIfPipelineSucceeds,
  // onlyAllowMergeIfAllDiscussionsAreResolved; default_branch deliberately
  // excluded, a different blast radius) when the getter's own release-cut
  // re-check finds a live value that disagrees with project_params.md.
  // Same authority as the getter: shared project state, not a fact any
  // execution role's own Task work changes. No non-Architect role's
  // ROLE_TOOL_MATRIX entry names it, and it is absent from READ_TOOLS (it
  // is a write).
  'project_settings_set',
  // #1114's registry/job-token/cleanup-policy tools: project-level
  // Container Registry access, the CI/CD job token inbound allowlist and the
  // registry cleanup policy are shared project state, the same authority as
  // project_settings_get/set above. No non-Architect role's ROLE_TOOL_MATRIX
  // entry names any of them, and none is in READ_TOOLS (the three reads are
  // Architect-only on purpose, like project_settings_get).
  'container_registry_get',
  'container_registry_set',
  'job_token_allowlist_list',
  'job_token_allowlist_add',
  'job_token_allowlist_remove',
  'registry_cleanup_policy_get',
  'registry_cleanup_policy_set',
  // #592's item_unschedule: the one coupled route out of a milestone
  // (clearing milestone_id AND, for an Issue leaving issue::planned,
  // de-planning its classifier back to issue::backlog, in one request) —
  // the same Architect-exclusive authority as work_item_update's own
  // milestoneId field and status_transition's own issue::* moves, over the
  // same two facts. No non-Architect role's ROLE_TOOL_MATRIX entry names
  // it, and it is absent from READ_TOOLS (it is a write).
  'item_unschedule',
  // Task #647's protected_branch_protect (child of Issue #644): the ONE
  // create in the protected-ref family — protected_branches_list/
  // protected_tags_list right above (READ_TOOLS) stay strictly read-only,
  // and this tool itself is CREATE-ONLY (Issue #644's own scope decision:
  // updating an existing rule or unprotecting stay a human's own act in the
  // GitLab UI, never this tool's job). Same Architect-exclusive authority
  // as every other write in this list — "the Architect is the identity
  // that should set it (Maintainer, the owner of repository settings)"
  // (Issue #644's own framing). No non-Architect role's ROLE_TOOL_MATRIX
  // entry names it, and it is absent from READ_TOOLS (it is a write).
  'protected_branch_protect',
  // Task #675's time_tracking_get / time_tracking_correct (child of Issue #671):
  // read a Task's billed time entry by entry (time_stats + every timelog) and
  // correct it (delete one entry by id, or add a signed adjustment), every write
  // verified by read-back. Billed time is Task bookkeeping the Architect owns —
  // the same authority as report_finalize's close-time backfill and
  // handoff_accept's timeLogged marking — never a step an execution role needs.
  // No non-Architect role's ROLE_TOOL_MATRIX entry names either, and neither is
  // in READ_TOOLS (the getter is deliberately Architect-only too: it exists to
  // serve the correction, and a Developer-visible list of other authors' billed
  // entries is not something any role's own Task work calls for).
  'time_tracking_get',
  'time_tracking_correct',
  // Task #705's release_plan (child of Issue #701): the release checklist as a read-only, stateless tool —
  // every step's state read from the host, plus the next action. The Architect owns releases
  // (workflow.md §12), so no non-Architect role's ROLE_TOOL_MATRIX entry names it, and it is absent from
  // READ_TOOLS: unlike the plain reads there, it exists only to serve the Architect's release drive.
  'release_plan',
];

/**
 * NO `narrowHandoffOwnTaskOnly` FUNCTION HERE — DELETED BY DESIGN (#335,
 * closing the #334 rework r1 exemption). #334 rework r1 first wrote this
 * rule ("`handoff_signal` may only target the session's OWN Task",
 * workflow.md §3's execution-role carve-out) and left it defined-but-unwired
 * because `checkToolPermission` had no `context.ownTaskIid` to consult.
 * #335's own scope was to settle that exemption one way or the other rather
 * than let it sit — this rule is deleted, not fixed, because there is no
 * live fact this server could ever check it against, in a way
 * `narrowResolveOwnThreadOnly` (kept, and now actually wired — see below)
 * genuinely does not share:
 *
 *   - A GitLab MR thread's author is an INTRINSIC, GitLab-recorded property
 *     of the THREAD ITSELF — `GET .../discussions/<id>` returns it
 *     regardless of who asks or when, so the server can independently VERIFY
 *     a claim about it (fetch the real note, read its real author, compare
 *     to who is actually calling — see `resolveThreadAuthorRoleContext` in
 *     `server.cjs`).
 *   - "The session's own Task" has no GitLab-side counterpart at all. This
 *     server resolves a caller's identity to a ROLE (`coder`, `reviewer`,
 *     ...) — a fact fixed for the whole process lifetime and already fully
 *     enforced by `ROLE_TOOL_MATRIX` itself — never to a Task iid, which
 *     changes on every call and is never recorded anywhere GitLab-side as
 *     "the Task this particular call is about". A dispatched sub-session
 *     reuses the SAME per-role process across every Task that role is ever
 *     handed over the process's lifetime, including concurrent Tasks in
 *     separate worktrees under one role identity (`.claude/field-notes.md`
 *     §11, §7) — there is no per-call slot for this fact to live in even in
 *     principle, and a caller-supplied `context.ownTaskIid` would be exactly
 *     the same kind of unverifiable claim `args.taskIid` already is:
 *     checking one caller-supplied value against another proves nothing.
 *   - The three candidates #335's own Task text asked to be weighed: (1) a
 *     caller-claimed value the server verifies against the tracker — dead
 *     on arrival here, per the point above, there is no tracker-side truth
 *     to verify a Task-ownership claim against; (2) one server process per
 *     dispatched ROLE — already true (`.mcp.json` registers a separate
 *     `mcp-gitlab-<role>` server per role) and does not help: the unresolved
 *     axis was never "which role", it was "which Task", and one process per
 *     role is reused across every Task, and every concurrent worktree, that
 *     role is ever dispatched to; (3) the rule belongs outside the server —
 *     correct here. It already lives in the role contract ("add ... to your OWN
 *     Task") as the acting role's own discipline, backed by a real,
 *     already-existing downstream safety net: `handoff_accept` is the
 *     Architect's own deliberate, human-verified act — the Architect checks
 *     the actual diff/report against the NAMED Task before ever advancing
 *     its status, so a handoff signalled on the wrong Task is caught before
 *     it has any consequence, never silently trusted through. A post-hoc
 *     `resource_label_events` audit (the fourth option `check-status-
 *     transitions.cjs` already models for a related class of breach) was
 *     considered and rejected for the same underlying reason as candidate 1:
 *     an audit needs an independent fact to compare against, and none
 *     exists here — `check-status-transitions.cjs` catches an illegal
 *     status EDGE because workflow.md §3's graph is itself the independent
 *     fact; there is no graph of "which Task belongs to which dispatch" to
 *     check a `handoff::done` add against.
 *
 * `ROLE_TOOL_MATRIX` below still maps `handoff_signal` to `null` for every
 * role that carries it — the TOOL-level grant ("may this role call
 * `handoff_signal` at all") is enforced; "only on its own Task" is, and
 * stays, the acting role's own discipline plus the Architect's own review —
 * never this server's job, not because nobody got round to it, but because
 * this architecture gives the server no fact to enforce it with.
 */

/**
 * Narrowing rule: Coder / DevOps / Tech-Writer may create or update a
 * merge request only as a Draft (the Coder contract's "never mark it
 * ready" rule, workflow.md §6) — never ready-for-merge.
 */
function narrowMrDraftOnly(args) {
  if (!args || args.draft !== true) {
    return refuse(
      'permission-narrow',
      'mr_create/mr_update is permitted only with draft:true for this role — marking an MR ready is the Architect\'s action',
      { args },
    );
  }
  return null;
}

/**
 * Narrowing rule: DevOps may use the runner tools only on the pinned project. A group level, a named group
 * and a named other project are the Architect's alone (they also need groupWrites and the ancestor guard
 * in tools/lib/group-guard.cjs, which the tool runs for the Architect). Refused here, from the arguments
 * alone, so the DevOps server never even reaches the guard with such a call.
 */
function narrowPinnedProjectOnly(args) {
  const a = args || {};
  if (a.level === 'group' || a.group !== undefined || a.project !== undefined) {
    return refuse(
      'permission-narrow',
      'this role may use the runner tools only on the pinned project: omit "level" (or use "project"), "group" and "project"; ' +
        'group runners and other projects are the Architect\'s',
      { args },
    );
  }
  return null;
}

/**
 * Narrowing rule: Reviewer/QA may resolve only a thread it authored itself
 * ("threads (create/reply/resolve own)" — #262's own Task text).
 *
 * `threadAuthorRole` is read from `context`, never from `args` (mcp-gitlab
 * review, MR !278, Blocker finding on this function): `args` is the tool
 * call's own, agent-authored payload — a caller controls it completely and
 * could satisfy an `args.threadAuthorRole` check for ANY thread simply by
 * naming itself as that thread's author, making the rule vacuous as
 * originally coded. `context` is the trusted channel a narrowing rule reads
 * a caller-independent fact from.
 *
 * WIRED INTO `ROLE_TOOL_MATRIX` (#335, replacing #334 rework r1's
 * deliberate non-wiring). #334 rework r1 assumed this rule needed the exact
 * same missing per-dispatch identity channel `narrowHandoffOwnTaskOnly`
 * needed, and unwired both together with one shared rationale. #335 found
 * that assumption wrong for THIS rule specifically: unlike "the session's
 * own Task" (a fact with no GitLab-side counterpart at all — see the
 * comment where `narrowHandoffOwnTaskOnly` used to live, just above), "who
 * actually authored this specific thread" IS a GitLab-recorded fact,
 * intrinsic to the thread itself and independent of any session/dispatch
 * state — `GET .../discussions/<id>` returns the same real author no matter
 * who asks or when. And the CALLING identity is independently knowable too,
 * without any project-specific config: `GET /user`, authenticated with
 * WHATEVER PAT this process is holding, returns exactly who that PAT
 * belongs to, straight from GitLab. Comparing those two live facts —
 * "who does GitLab say created this thread" vs. "who does GitLab say I
 * am" — answers the question with NO caller-supplied claim anywhere in the
 * chain, and needs no project-specific "username -> role" table (this
 * project's own `PROJECT_CONFIG_SCHEMA`/`loadProjectConfig` above stay
 * exactly as unused as before; a role's own username never has to be
 * looked up to run this check, only compared for equality against another
 * username fetched the same way). `server.cjs`'s own
 * `resolveThreadAuthorRoleContext` does exactly this, BEFORE calling
 * `checkToolPermission`, and sets `context.threadAuthorRole` to `role`
 * itself when the two usernames match (trivially "yes, mine") or to the
 * actual GitLab username of the real author when they do not (a more
 * useful refusal message than a guessed role name, and this function
 * neither needs nor assumes it is a recognized role string — see the
 * inequality check below, which works identically either way). This
 * function itself still makes no network call of its own (this module's
 * own header, "no network call") — the two live reads happen in
 * `server.cjs`, which is where a narrowing rule needing a genuinely
 * per-call fact was always documented as having to resolve it (this
 * doc-comment's own text, unchanged from before #335: "the trusted caller
 * ... must resolve it per call, BEFORE invoking this check").
 *
 * A caller that omits `mrIid`/`discussionId` from `args`, or names a
 * discussion GitLab cannot find, or hits any other lookup failure, gets NO
 * `context.threadAuthorRole` at all (`server.cjs` fails that lookup CLOSED,
 * never open) — this function's own "missing context" refusal below covers
 * that case exactly as it always did; it is not a new failure mode this
 * wiring introduces.
 */
function narrowResolveOwnThreadOnly(args, context, role) {
  const threadAuthorRole = context && context.threadAuthorRole;
  if (!threadAuthorRole) {
    return refuse(
      'permission-narrow',
      'mr_thread_resolve requires the session context to declare the resolved threadAuthorRole (looked up from the actual GitLab thread by the trusted caller, never taken from the call\'s own arguments)',
      { context },
    );
  }
  if (threadAuthorRole !== role) {
    return refuse(
      'permission-narrow',
      `role "${role}" may resolve only a thread it authored itself, not one authored by "${threadAuthorRole}"`,
      { role, threadAuthorRole },
    );
  }
  return null;
}

// Which verify/approval label each role may add via `mr_label_verify`
// (#262's own Task text: "the approval/verify label on the MR" — the two
// labels this repository actually provisions for exactly this purpose,
// the project's own label list).
const APPROVAL_LABEL_BY_ROLE = { reviewer: 'review::approved', qa: 'qa::passed' };

// #516: the Architect-only carve-out mr_merge's own approval leg also
// accepts, in place of APPROVAL_LABEL_BY_ROLE.reviewer, for a
// measurement-only MR (workflow_overrides.md §6/§11) — checked, never
// trusted, by mr-merge.cjs itself before honouring it (see that module's own
// header). Absent from APPROVAL_LABEL_BY_ROLE on purpose: no role name maps
// to it there, so narrowApprovalLabelOnly below refuses it from Reviewer/QA
// exactly like any other label that is not their own — only the Architect
// (FULL_ACCESS_ROLES, unnarrowed) may ever add it via mr_label_verify.
const REVIEW_NOT_APPLICABLE_LABEL = 'review::not-applicable';

// #801: the Reviewer's second sign-off label, the chore verdict under the stack/docs layer
// (MCP-MR-22/24). Unlike REVIEW_NOT_APPLICABLE_LABEL the Reviewer itself may add it; the merge
// gate's chore-no-behaviour-change leg (doc-first-gate.cjs) requires it on a chore Task's MR.
const REVIEW_NO_BEHAVIOUR_CHANGE_LABEL = 'review::no-behaviour-change';
// The Reviewer's bug verdict (MCP-MR-29/31): same lifetime and exemptions, required on a kind::bug Task's MR.
const REVIEW_BUG_CONFIRMED_LABEL = 'review::bug-confirmed';
const EXTRA_APPROVAL_LABELS_BY_ROLE = { reviewer: [REVIEW_NO_BEHAVIOUR_CHANGE_LABEL, REVIEW_BUG_CONFIRMED_LABEL] };

/**
 * Narrowing rule: Reviewer/QA may only ADD their own role's verify label —
 * never a different label, and never a removal (labels are additive-only
 * across this whole toolchain, workflow.md §3).
 */
function narrowApprovalLabelOnly(args, context, role) {
  const expected = APPROVAL_LABEL_BY_ROLE[role];
  const action = args && args.action;
  const label = args && args.label;
  if (action !== 'add') {
    return refuse('permission-narrow', 'mr_label_verify may only ADD a label, never remove one', { action });
  }
  if (expected === undefined) {
    // A layer role granted this tool by its manifest has no verify label: only a core role's sign-off is one.
    return refuse('permission-narrow', `role "${role}" has no verify label to add via mr_label_verify`, { role, label });
  }
  const extra = EXTRA_APPROVAL_LABELS_BY_ROLE[role] || [];
  if (label !== expected && !extra.includes(label)) {
    const allowed = [expected].concat(extra);
    return refuse(
      'permission-narrow',
      `role "${role}" may only add the ${allowed.map((l) => `"${l}"`).join(' or ')} label via mr_label_verify`,
      { role, label, allowed: extra.length === 0 ? expected : allowed },
    );
  }
  return null;
}

/**
 * Narrowing rule: DevOps may call the token tools only for a project-level token type (the Maintainer
 * access it holds on the project). A group-level type, an unknown type and a missing type are refused here,
 * so a type added to token-types.cjs reaches DevOps only when its level is "project".
 */
function narrowProjectLevelTokensOnly(args) {
  const type = args && args.type;
  if (!isProjectLevelTokenType(type)) {
    return refuse(
      'permission-narrow',
      'this role may manage project-level tokens only (type "project_access" or "project_deploy"); group-level tokens are the Architect\'s',
      { type },
    );
  }
  return null;
}

// Baseline matrix (#262's own Task text is the shape; this is its data
// form). Each non-Architect role's entry names exactly the tools it may
// call and, where methodology narrows the call further, the narrowing
// function consulted after the tool-name match already succeeded. `reads`
// gates every role that may call any tool in READ_TOOLS; Runner's own entry
// has no `tools` beyond that.
//
// FINAL STATE, #335 (replacing #334 rework r1's shared "both unenforced,
// for one shared reason" holding position — the two rules turned out NOT to
// be architecturally identical once actually weighed):
//
//   - `handoff_signal` maps to `null` for every role that carries it — TOOL
//     level grant only, no argument-level narrowing. PERMANENT: there is no
//     function to wire in any more (see the comment where
//     `narrowHandoffOwnTaskOnly` used to live, above) — "own Task only"
//     stays the acting role's own discipline plus the Architect's own
//     `handoff_accept` review, by deliberate, recorded decision, not by
//     omission.
//   - `mr_thread_resolve` maps to `narrowResolveOwnThreadOnly` for
//     Reviewer/QA — NOW ENFORCED. `server.cjs`'s own
//     `resolveThreadAuthorRoleContext` resolves `context.threadAuthorRole`
//     live, from GitLab itself, before this matrix is ever consulted for
//     this tool — see that function's own header and
//     `narrowResolveOwnThreadOnly`'s own doc-comment above for the full
//     mechanism (two live GitLab reads, no project-specific config, no
//     per-dispatch identity channel needed).
const ROLE_TOOL_MATRIX = {
  coder: {
    reads: true,
    tools: {
      handoff_signal: null, // no argument-level narrowing — permanent, see comment above the matrix
      mr_create: narrowMrDraftOnly,
      mr_update: narrowMrDraftOnly,
      mr_thread_reply: null,
    },
  },
  devops: {
    reads: true,
    tools: {
      handoff_signal: null, // no argument-level narrowing — permanent, see comment above the matrix
      mr_create: narrowMrDraftOnly,
      mr_update: narrowMrDraftOnly,
      mr_thread_reply: null,
      // #899: the DevOps identity is a project Maintainer for project-level CI/CD
      // administration. Project variables only (neither tool takes a group), and
      // never variable_get: it returns a value, and DevOps never reads one.
      variable_list: null,
      variable_set: null,
      variable_delete: null,
      // Runners of the pinned project only: the group level and other projects are the Architect's.
      runner_list: narrowPinnedProjectOnly,
      runner_create: narrowPinnedProjectOnly,
      runner_update: narrowPinnedProjectOnly,
      runner_delete: narrowPinnedProjectOnly,
      runner_enable_for_project: narrowPinnedProjectOnly,
      runner_disable_for_project: narrowPinnedProjectOnly,
      // #905: project-level access tokens on the same Maintainer contract; a group type is refused.
      token_list: narrowProjectLevelTokensOnly,
      token_create: narrowProjectLevelTokensOnly,
      token_rotate: narrowProjectLevelTokensOnly,
      token_revoke: narrowProjectLevelTokensOnly,
    },
  },
  'tech-writer': {
    reads: true,
    tools: {
      handoff_signal: null, // no argument-level narrowing — permanent, see comment above the matrix
      mr_create: narrowMrDraftOnly,
      mr_update: narrowMrDraftOnly,
      mr_thread_reply: null,
    },
  },
  reviewer: {
    reads: true,
    tools: {
      handoff_signal: null, // no argument-level narrowing — permanent, see comment above the matrix
      mr_thread_create: null,
      mr_thread_reply: null,
      mr_thread_resolve: narrowResolveOwnThreadOnly, // enforced — see comment above the matrix
      mr_label_verify: narrowApprovalLabelOnly,
    },
  },
  qa: {
    reads: true,
    tools: {
      handoff_signal: null, // no argument-level narrowing — permanent, see comment above the matrix
      mr_thread_create: null,
      mr_thread_reply: null,
      mr_thread_resolve: narrowResolveOwnThreadOnly, // enforced — see comment above the matrix
      mr_label_verify: narrowApprovalLabelOnly,
    },
  },
  runner: {
    reads: true,
    tools: {},
  },
};

// ---------------------------------------------------------------------------
// Roles shipped by selected layers (MCP-LROLE-4..6). Read at load from the manifests next to this file: the
// vendored `.claude/stack/<layer>/layer.json` files of a consumer (the layers its `# layers:` line records),
// every layer of `stack/` in this repository's source tree. A layer role is a ROLE_TOOL_MATRIX entry like a
// core role's: the read tools, plus the write tools its manifest declares (`like` / `add` / `remove`), each
// with the narrowing the core roles apply to it, so every check above and below covers it with no special case.
// An unreadable or invalid manifest fails this module's load, naming the layer: a server must not start with a
// role set that silently lost a layer's roles.
// ---------------------------------------------------------------------------
// Tools that no core role holds and a layer manifest may `add` to its role (MCP-LROLE-2): the Architect holds every tool already, so the name
// is in no other list - not READ_TOOLS (every role would hold it) and not ARCHITECT_ONLY_TOOLS (a layer may not add one of those). They
// carry no argument-level narrowing. `ui_screenshots_run` (MCP-PIPE-11) starts the on-demand screenshot pipeline the Designer's loop needs.
const LAYER_ADDABLE_TOOLS = ['ui_screenshots_run'];

const LAYER_ROLES = (function loadLayerRoles() {
  const coreRoleKeys = Object.keys(ROLE_TOOL_MATRIX);
  const coreMatrix = {};
  for (const r of coreRoleKeys) coreMatrix[r] = Object.keys(ROLE_TOOL_MATRIX[r].tools);
  let entries;
  try {
    entries = layerRoles.rolesAt(path.resolve(__dirname, '..', '..'), () => ({
      matrix: coreMatrix,
      architectOnlyTools: ARCHITECT_ONLY_TOOLS,
      readTools: READ_TOOLS,
      registered: null, // tool modules cannot be listed here (they require this file); the preflight and the consistency checks do
    }));
  } catch (e) {
    throw new Error(`mcp-gitlab misconfiguration: the layer role manifests cannot be read, so the role set is unknown: ${e.message}`);
  }
  for (const e of entries) {
    const tools = {};
    for (const tool of layerRoles.declaredWriteTools(e.tools, coreMatrix, READ_TOOLS)) {
      // The narrowing of the base role first, then of the first core role that holds the tool (an added tool).
      const holders = (e.tools && e.tools.like ? [e.tools.like] : []).concat(coreRoleKeys);
      const holder = holders.find((r) => Object.prototype.hasOwnProperty.call(ROLE_TOOL_MATRIX[r].tools, tool));
      if (holder === undefined && LAYER_ADDABLE_TOOLS.includes(tool)) {
        tools[tool] = null;
        continue;
      }
      if (holder === undefined) {
        // Fail closed: a tool no core role holds is neither read, Architect-only nor reachable by any role, so
        // granting it (unnarrowed) would mask the consistency check that flags exactly that tool.
        throw new Error(`mcp-gitlab misconfiguration: layer role "${e.name}" declares "${tool}", which no core role holds`);
      }
      tools[tool] = ROLE_TOOL_MATRIX[holder].tools[tool];
    }
    ROLE_TOOL_MATRIX[e.name] = { reads: true, tools, layer: e.layer };
    ROLES.push(e.name);
  }
  return entries.map((e) => ({ name: e.name, layer: e.layer }));
})();

// Named tool names for the "what you should have called instead" half of a
// refusal (see the file header's "Design notes" bullet). `status_transition`
// IS a real, registered tool as of #253 (see ARCHITECT_ONLY_TOOLS above),
// same as `mr_merge` since #256; this suggestion text still applies
// verbatim to the default-deny refusal a non-Architect role hits calling
// either one.
const TOOL_SUGGESTIONS = {
  status_transition:
    'status transitions are the Architect\'s sole authority (workflow.md §3) — signal completion with handoff_signal on your own Task instead',
  mr_merge:
    'merging a merge request is the Architect\'s sole action (workflow.md §6) — leave the MR as a Draft and wait for review',
};

/** Every tool name `role` may currently call — `['*']` for a full-access role. */
function permittedToolsFor(role) {
  if (FULL_ACCESS_ROLES.includes(role)) return ['*'];
  const entry = ROLE_TOOL_MATRIX[role];
  if (!entry) return [];
  const reads = entry.reads ? READ_TOOLS.slice() : [];
  return reads.concat(Object.keys(entry.tools));
}

/**
 * Checks whether `role` may call tool `tool` with `args`, given `context`
 * (session-declared facts a narrowing rule may need but that never travel
 * as a call argument — e.g. `ownTaskIid`). Default posture is DENY: a tool
 * absent from `role`'s own entry (and not in READ_TOOLS when the role has
 * `reads`) is refused, regardless of whether that tool is registered by any
 * real module — this check is deliberately independent of server.cjs's own
 * tool registry, exactly like every other rule in this file.
 *
 * `context` remains part of this function's own signature for two reasons
 * now (#335): `narrowMrDraftOnly`/`narrowApprovalLabelOnly` still run here
 * reading only `args`, and — as of #335 — `narrowResolveOwnThreadOnly`
 * genuinely reads `context.threadAuthorRole`, resolved live by `server.cjs`'s
 * own `resolveThreadAuthorRoleContext` before this function is ever called
 * for `mr_thread_resolve` (see that rule's own doc-comment and the comment
 * above `ROLE_TOOL_MATRIX` for the mechanism). `handoff_signal` still maps to
 * `null` — no narrowing function is consulted for it at all, permanently
 * (see the comment where `narrowHandoffOwnTaskOnly` used to live, above): a
 * real per-call fact exists for thread authorship but not for "the session's
 * own Task", so the two rules #334 rework r1 originally unwired together for
 * one shared reason ended up resolved differently.
 */
function checkToolPermission(role, tool, args, context) {
  if (typeof role !== 'string' || role.trim() === '') {
    return refuse('permission', 'role is required and must be a non-empty string', { role });
  }
  if (!ROLES.includes(role)) {
    return refuse('permission', `"${role}" is not a recognized role`, { role, allowed: ROLES });
  }
  if (typeof tool !== 'string' || tool.trim() === '') {
    return refuse('permission', 'tool is required and must be a non-empty string', { tool });
  }

  if (FULL_ACCESS_ROLES.includes(role)) {
    return ok('permission', { role, tool });
  }

  const entry = ROLE_TOOL_MATRIX[role];
  if (entry && entry.reads && READ_TOOLS.includes(tool)) {
    return ok('permission', { role, tool });
  }

  const narrow = entry ? entry.tools[tool] : undefined;
  if (entry && Object.prototype.hasOwnProperty.call(entry.tools, tool)) {
    if (typeof narrow === 'function') {
      const violation = narrow(args, context, role, tool);
      if (violation) {
        return Object.assign({}, violation, { role, tool });
      }
    }
    return ok('permission', { role, tool });
  }

  const refusal = refuse(
    'permission',
    `role "${role}" may not call tool "${tool}" — not listed for this role, default posture is deny`,
    { role, tool, allowed: permittedToolsFor(role) },
  );
  return TOOL_SUGGESTIONS[tool] ? Object.assign(refusal, { suggestion: TOOL_SUGGESTIONS[tool] }) : refusal;
}

/**
 * Consistency assertion for ARCHITECT_ONLY_TOOLS (#257 review, MR !282,
 * Major finding — see this file's own header "Design notes" bullet for the
 * full rationale). Fails in BOTH directions:
 *
 *   - a name IN `architectOnlyTools` that is nonetheless reachable by some
 *     non-Architect role, via `readTools` or any role's own
 *     `roleToolMatrix` entry — the list would be lying about being
 *     Architect-only;
 *   - a name in `toolNames` (a real tool-name inventory the caller
 *     supplies — this function never reads the filesystem itself) that is
 *     unreachable by any non-Architect role AND absent from
 *     `architectOnlyTools` — the list has gone stale by omission.
 *
 * `options.readTools`/`options.roleToolMatrix`/`options.architectOnlyTools`
 * each default to this module's own real READ_TOOLS/ROLE_TOOL_MATRIX/
 * ARCHITECT_ONLY_TOOLS — overriding one lets the oracle synthesize a
 * deliberately inconsistent scenario without ever editing this file's own
 * data (mirrors `context` in narrowResolveOwnThreadOnly: caller-supplied,
 * trusted data, never re-derived from `args`). `options.toolNames`
 * defaults to `[]`, which vacuously skips the staleness direction — the
 * caller must supply a real inventory (e.g. read from tools/*.cjs) for
 * that direction to mean anything.
 *
 * DELIBERATELY NOT EXTENDED TO ASSERT `server.cjs` ACTUALLY CALLS
 * `checkToolPermission` (#334's own "is this specific failure now
 * impossible to reintroduce silently" question). This function is a pure,
 * offline comparison over DATA (`readTools`/`roleToolMatrix`/
 * `architectOnlyTools`) — it has no way to observe a CALL PATH at all,
 * because it never reads `server.cjs`'s own source or runs it. The only two
 * ways to extend it toward "is the gate actually wired" both reproduce the
 * exact class of failure this whole Task exists to fix: (a) a textual
 * search for `checkToolPermission(` inside `server.cjs`'s source would pass
 * even if that call sat on a dead branch, behind a stale conditional, or
 * had been commented out — proving the CHARACTERS exist, not that the
 * dispatch path actually reaches them, i.e. exactly the gap between
 * "documented" and "enforced" #334 itself is about; (b) monkey-patching or
 * mocking `checkToolPermission` and asserting it was invoked would require
 * either a test double this module does not provide (and should not, to
 * stay a pure function with no test-only seams) or a require-cache trick
 * fragile enough to break on the next unrelated refactor. The genuinely
 * strong guarantee is BEHAVIOURAL, not textual: `tests/mcp-gitlab-server.
 * test.sh`'s own permission-gate section drives real `tools/call` requests
 * through the REAL, un-mocked `server.cjs` subprocess and asserts the
 * ACTUAL refusal a non-Architect role gets calling a real
 * ARCHITECT_ONLY_TOOLS name — that test is red against any future
 * regression that silently un-wires the gate (deleting the call, gating it
 * on the wrong condition, swallowing the refusal), in a way no static
 * "is this text present" check inside this file ever could be, because it
 * exercises the call path itself rather than inferring something about it
 * from source text.
 */
/** " (held by layer role x, y)" when a layer role's declared set holds `tool`, else "" (MCP-LROLE-7). */
function layerRoleHoldersNote(tool, roleToolMatrix) {
  const holders = Object.keys(roleToolMatrix).filter(
    (r) => roleToolMatrix[r].layer && Object.prototype.hasOwnProperty.call(roleToolMatrix[r].tools || {}, tool),
  );
  return holders.length === 0 ? '' : ` (held by layer role ${holders.join(', ')})`;
}

function checkArchitectOnlyToolsConsistency(options) {
  const opts = options || {};
  const toolNames = Array.isArray(opts.toolNames) ? opts.toolNames : [];
  const readTools = Array.isArray(opts.readTools) ? opts.readTools : READ_TOOLS;
  const roleToolMatrix = opts.roleToolMatrix && typeof opts.roleToolMatrix === 'object' ? opts.roleToolMatrix : ROLE_TOOL_MATRIX;
  const architectOnlyTools = Array.isArray(opts.architectOnlyTools) ? opts.architectOnlyTools : ARCHITECT_ONLY_TOOLS;
  const layerAddableTools = Array.isArray(opts.layerAddableTools) ? opts.layerAddableTools : LAYER_ADDABLE_TOOLS;

  const reachableByNonArchitect = new Set(readTools);
  for (const role of Object.keys(roleToolMatrix)) {
    for (const tool of Object.keys(roleToolMatrix[role].tools)) {
      reachableByNonArchitect.add(tool);
    }
  }

  const violations = [];

  for (const tool of architectOnlyTools) {
    if (reachableByNonArchitect.has(tool)) {
      violations.push(
        `"${tool}" is listed in ARCHITECT_ONLY_TOOLS but is reachable by a non-Architect role (via READ_TOOLS or a role's own matrix entry)` +
          layerRoleHoldersNote(tool, roleToolMatrix),
      );
    }
  }

  // A layer-addable tool is reachable by a layer role only where its layer is selected, so it is accounted for here by its own list; it may
  // be neither Architect-only nor held by every role, and no core role holds it.
  for (const tool of layerAddableTools) {
    if (architectOnlyTools.includes(tool) || readTools.includes(tool)) {
      violations.push(`"${tool}" is listed in LAYER_ADDABLE_TOOLS and also in ${architectOnlyTools.includes(tool) ? 'ARCHITECT_ONLY_TOOLS' : 'READ_TOOLS'}: a layer-addable tool is held by the Architect and by the layer roles that add it, no one else`);
    }
    for (const role of Object.keys(roleToolMatrix)) {
      if (!roleToolMatrix[role].layer && Object.prototype.hasOwnProperty.call(roleToolMatrix[role].tools, tool)) {
        violations.push(`"${tool}" is listed in LAYER_ADDABLE_TOOLS but the core role "${role}" holds it`);
      }
    }
  }

  for (const tool of toolNames) {
    if (!reachableByNonArchitect.has(tool) && !architectOnlyTools.includes(tool) && !layerAddableTools.includes(tool)) {
      violations.push(
        `"${tool}" is unreachable by any non-Architect role but is absent from ARCHITECT_ONLY_TOOLS (stale by omission)`,
      );
    }
  }

  if (violations.length > 0) {
    return refuse('architect-only-tools-consistency', violations.join('; '), { violations });
  }
  return ok('architect-only-tools-consistency', { checkedToolNames: toolNames.length });
}

/**
 * The permanent sweep #270 exists to make permanent (its own dispatch text:
 * "the highest-value part of this Task; do not let it become a smoke
 * test"): a reviewer found, BY HAND, that policy.cjs had routed
 * `mr_label_verify` into the `reviewer`/`qa` ROLE_TOOL_MATRIX entries since
 * #262 with no `tools/mr-label-verify.cjs` module ever registered behind
 * it — a name this module's own data claims is reachable, that the server's
 * auto-discovery (server.cjs) would never actually expose. This function
 * makes that class of drift a CI-caught failure instead of a lucky manual
 * catch: it asserts every tool name appearing in `READ_TOOLS`,
 * `ARCHITECT_ONLY_TOOLS`, or any `ROLE_TOOL_MATRIX` entry's own `tools` keys
 * is present in `options.toolNames` — a REAL tool-name inventory the caller
 * supplies (this function never reads the filesystem itself, same
 * "caller-supplied trusted data" convention `checkArchitectOnlyToolsConsistency`
 * already uses for its own staleness direction, immediately above).
 *
 * Deliberately NOT the same check as `checkArchitectOnlyToolsConsistency`:
 * that function asserts ARCHITECT_ONLY_TOOLS agrees with READ_TOOLS/
 * ROLE_TOOL_MATRIX's own REACHABILITY data (an internal-consistency
 * question, entirely offline); this one asserts those SAME lists agree with
 * what is actually REGISTERED on disk (an existence question against the
 * real tools/*.cjs inventory) — the mr_label_verify gap satisfied the first
 * check perfectly (it was consistently routed) while failing this one
 * outright (no module existed). Neither function subsumes the other.
 *
 * `options.readTools`/`options.architectOnlyTools`/`options.roleToolMatrix`
 * each default to this module's own real data, exactly like
 * `checkArchitectOnlyToolsConsistency`'s own options — overridable so the
 * oracle can synthesize a deliberately-inconsistent scenario without ever
 * editing this file's own constants. `options.toolNames` defaults to `[]`,
 * which SKIPS the whole check (vacuously `ok:true`) rather than reporting
 * every named tool as "missing" — the caller must supply a real inventory
 * (e.g. read from tools/*.cjs, the same way server.cjs's own auto-discovery
 * does) for this to mean anything at all.
 */
function checkToolModulesRegistered(options) {
  const opts = options || {};
  const toolNames = Array.isArray(opts.toolNames) ? opts.toolNames : [];
  const readTools = Array.isArray(opts.readTools) ? opts.readTools : READ_TOOLS;
  const roleToolMatrix = opts.roleToolMatrix && typeof opts.roleToolMatrix === 'object' ? opts.roleToolMatrix : ROLE_TOOL_MATRIX;
  const architectOnlyTools = Array.isArray(opts.architectOnlyTools) ? opts.architectOnlyTools : ARCHITECT_ONLY_TOOLS;
  const layerAddableTools = Array.isArray(opts.layerAddableTools) ? opts.layerAddableTools : LAYER_ADDABLE_TOOLS;

  if (toolNames.length === 0) {
    return ok('tool-modules-registered', { skipped: true, reason: 'no real tool-name inventory supplied' });
  }

  const registered = new Set(toolNames);
  const named = new Set(readTools);
  for (const tool of architectOnlyTools) named.add(tool);
  for (const tool of layerAddableTools) named.add(tool);
  for (const role of Object.keys(roleToolMatrix)) {
    for (const tool of Object.keys(roleToolMatrix[role].tools || {})) named.add(tool);
  }

  const missing = Array.from(named)
    .filter((tool) => !registered.has(tool))
    .sort();

  if (missing.length > 0) {
    return refuse(
      'tool-modules-registered',
      `named in policy.cjs (READ_TOOLS/ARCHITECT_ONLY_TOOLS/ROLE_TOOL_MATRIX) but no registered tools/*.cjs ` +
        `module exports this name: ${missing.map((t) => t + layerRoleHoldersNote(t, roleToolMatrix)).join(', ')}`,
      { missing },
    );
  }
  return ok('tool-modules-registered', { checkedNamedTools: named.size, checkedRegisteredTools: registered.size });
}

// ---------------------------------------------------------------------------
// CLI wrapper — see the header comment's Usage block, the single source for
// the flags below.
// ---------------------------------------------------------------------------

function readStdin() {
  return fs.readFileSync(0, 'utf8');
}

function readInput(filePath) {
  return filePath ? fs.readFileSync(filePath, 'utf8') : readStdin();
}

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage');
  const end = src.indexOf(' * Design notes', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function printJson(result) {
  process.stdout.write(JSON.stringify(result) + '\n');
}

function parseStatusArg(raw) {
  return raw === 'none' ? null : raw;
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('-h') || argv.includes('--help')) usage();

  const [cmd, ...rest] = argv;

  switch (cmd) {
    case 'work-item-type':
      return printJson(validateWorkItemType(rest[0]));
    case 'kind':
      return printJson(validateKind(rest[0], rest[1]));
    case 'estimate-seconds':
      return printJson(validateEstimateSeconds(Number(rest[0])));
    case 'model':
      return printJson(validateModel({ family: rest[0], id: rest[1] }));
    case 'status-transition': {
      const [itemType, fromRaw, toRaw, parkedFromRaw] = rest;
      return printJson(
        validateStatusTransition(itemType, {
          from: parseStatusArg(fromRaw),
          to: parseStatusArg(toRaw),
          parkedFrom: parkedFromRaw === undefined ? undefined : parseStatusArg(parkedFromRaw),
        }),
      );
    }
    case 'labels': {
      const [itemType, csv] = rest;
      const labels = csv ? csv.split(',').filter((s) => s !== '') : [];
      return printJson(validateLabelSet(itemType, labels));
    }
    case 'depends-on-serialize': {
      const raw = readInput(rest[0]);
      let list;
      try {
        list = JSON.parse(raw);
      } catch (e) {
        process.stderr.write(`ERROR: input is not valid JSON: ${e.message}\n`);
        process.exit(1);
      }
      const result = serializeDependsOn(list);
      if (result.ok) {
        process.stdout.write(result.text + '\n');
      } else {
        printJson(result);
      }
      return;
    }
    case 'depends-on-parse': {
      const raw = readInput(rest[0]);
      return printJson(parseDependsOn(raw));
    }
    case 'render-description': {
      const raw = readInput(rest[0]);
      let input;
      try {
        input = JSON.parse(raw);
      } catch (e) {
        process.stderr.write(`ERROR: input is not valid JSON: ${e.message}\n`);
        process.exit(1);
      }
      const result = renderDescription(input);
      if (result.ok) {
        process.stdout.write(result.text + '\n');
      } else {
        printJson(result);
      }
      return;
    }
    case 'parse-description': {
      const raw = readInput(rest[0]);
      return printJson(parseDescription(raw));
    }
    case 'tag-name':
      return printJson(validateTagName(rest[0]));
    case 'tag-kind': {
      const [value, namingRaw] = rest;
      let naming;
      if (namingRaw !== undefined) {
        try {
          naming = JSON.parse(namingRaw);
        } catch (e) {
          process.stderr.write(`ERROR: namingJson is not valid JSON: ${e.message}\n`);
          process.exit(1);
        }
      }
      return printJson(validateTagKind(value, naming));
    }
    case 'task-branch':
      return printJson(validateTaskBranch(rest[0]));
    case 'release-branch':
      return printJson(validateReleaseBranch(rest[0]));
    case 'revendor-branch':
      return printJson(validateRevendorBranch(rest[0]));
    case 'branch-name': {
      const [value, namingRaw] = rest;
      let naming;
      if (namingRaw !== undefined) {
        try {
          naming = JSON.parse(namingRaw);
        } catch (e) {
          process.stderr.write(`ERROR: namingJson is not valid JSON: ${e.message}\n`);
          process.exit(1);
        }
      }
      return printJson(validateBranchName(value, naming));
    }
    case 'permission': {
      const [role, tool, argsRaw, contextRaw] = rest;
      let args = {};
      let context = {};
      if (argsRaw !== undefined) {
        try {
          args = JSON.parse(argsRaw);
        } catch (e) {
          process.stderr.write(`ERROR: argsJson is not valid JSON: ${e.message}\n`);
          process.exit(1);
        }
      }
      if (contextRaw !== undefined) {
        try {
          context = JSON.parse(contextRaw);
        } catch (e) {
          process.stderr.write(`ERROR: contextJson is not valid JSON: ${e.message}\n`);
          process.exit(1);
        }
      }
      return printJson(checkToolPermission(role, tool, args, context));
    }
    case 'architect-only-consistency': {
      const raw = rest[0];
      let options = {};
      if (raw !== undefined) {
        try {
          options = JSON.parse(raw);
        } catch (e) {
          process.stderr.write(`ERROR: optionsJson is not valid JSON: ${e.message}\n`);
          process.exit(1);
        }
      }
      return printJson(checkArchitectOnlyToolsConsistency(options));
    }
    case 'tool-modules-consistency': {
      const raw = rest[0];
      let options = {};
      if (raw !== undefined) {
        try {
          options = JSON.parse(raw);
        } catch (e) {
          process.stderr.write(`ERROR: optionsJson is not valid JSON: ${e.message}\n`);
          process.exit(1);
        }
      }
      return printJson(checkToolModulesRegistered(options));
    }
    default:
      process.stderr.write(`ERROR: unknown subcommand "${cmd}"\n`);
      usage();
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  WORK_ITEM_TYPES,
  validateWorkItemType,
  KIND_VALUES,
  KIND_DECLARED_IN,
  layerKinds,
  acceptedKinds,
  effectiveKind,
  effectiveKindOfLabel,
  kindRefusalText,
  kindParamDescription,
  validateKind,
  validateEstimateSeconds,
  MODEL_FAMILIES,
  validateModel,
  STATUS_PARK_LABEL,
  TASK_GRAPH,
  ISSUE_GRAPH,
  validateStatusTransition,
  BLOCKED_LABEL,
  validateLabelSet,
  deriveBlocked,
  DEPENDS_ON_SCHEMA,
  DEPENDS_ON_KINDS,
  validateDependsOnEntry,
  validateDependsOnList,
  serializeDependsOn,
  parseDependsOn,
  LEGACY_DEPENDS_ON_LINE_RE,
  stripCodeSpans,
  parseLegacyDependsOnValue,
  classifyLegacyDependsOn,
  renderDescription,
  parseDescription,
  parseDescriptionLegacyTolerant,
  DEFAULT_TAG_PATTERN,
  DEFAULT_TASK_BRANCH_PATTERN,
  DEFAULT_RELEASE_BRANCH_PATTERN,
  DEFAULT_REVENDOR_BRANCH_PATTERN,
  validateTagName,
  validateTagKind,
  compilePreReleaseTagPattern,
  DEFAULT_PRERELEASE_TAG_PATTERN,
  validateTaskBranch,
  validateReleaseBranch,
  validateRevendorBranch,
  validateBranchName,
  PROJECT_CONFIG_SCHEMA,
  validateProjectConfig,
  loadProjectConfig,
  DISPATCHABLE_TASK_STATUSES,
  isDispatchableTaskStatus,
  ROLES,
  LAYER_ROLES,
  FULL_ACCESS_ROLES,
  READ_TOOLS,
  ARCHITECT_ONLY_TOOLS,
  LAYER_ADDABLE_TOOLS,
  ROLE_TOOL_MATRIX,
  TOOL_SUGGESTIONS,
  APPROVAL_LABEL_BY_ROLE,
  REVIEW_NOT_APPLICABLE_LABEL,
  REVIEW_NO_BEHAVIOUR_CHANGE_LABEL,
  REVIEW_BUG_CONFIRMED_LABEL,
  permittedToolsFor,
  checkToolPermission,
  checkArchitectOnlyToolsConsistency,
  checkToolModulesRegistered,
};

// VENDORED from agent-core@v2.56.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/release-plan-steps.cjs — the release checklist as DATA (agent-core Task #705): the ordered step
 * list `release_plan` walks, each step's instruction text, and the resolution of a project's own declared
 * variations (added, removed, reordered steps) on top of it. Pure: no I/O, no GitLab call. The I/O that
 * decides whether a step is done lives in release-plan-checks.cjs; the tool itself is tools/release-plan.cjs.
 * Never auto-discovered as a tool (a file under tools/lib/ is invisible to server.cjs's scan).
 *
 * WHY THE CHECKLIST LIVES HERE AND NOT IN core/workflow.md. The checklist was ~15k characters of prose the
 * Architect read in advance and followed from memory at every release, in every consumer. A tool that
 * returns the procedure together with its state when asked costs only the step that is next, and cannot be
 * half-remembered. core/workflow.md §12 keeps the ownership line and the pointer to the tool; the per-step
 * instruction texts below are the former checklist, moved.
 *
 * THE STEPS, IN ORDER (id — how the tool knows its state). "check" = read from the host; "manual" = the tool
 * can only list the instruction (a human or a dispatched role performs it) and the caller says it is done
 * with `confirmed`. A step's state comes ONLY from its own check or from `confirmed`: a manual step stays
 * manual until confirmed, a checked step whose read failed (or whose measured answer is negative where the
 * check cannot decide) stays manual, and no step is ever reported done by implication from another one.
 *   milestone-work-complete  check   milestone v<X.Y.Z> exists and has no open item
 *   findings-read            manual  recurring-findings read (judgment, never blocks the cut)
 *   cut-branch               check   branch chore/release-v<X.Y.Z> exists (or its release MR is merged)
 *   docs-actualized          check*  README on the release branch mentions the version; else manual
 *   merge-gate-settings      check*  live project settings equal the declared expectedSettings; where
 *                                    none are declared, manual with the live values as evidence
 *   version-file             manual  DevOps sets the single-source version
 *   release-verification     manual  DevOps runs the release-verification recipe and reports the proof
 *   expensive-tier           check   the release branch's newest pipeline for its head commit is green
 *   executed-tests           check   the release branch pipeline's executed test count is not below the
 *                                    previous release's; a drop stays manual until the user accepts the reason
 *   adoption-notes           manual  the declared file's existence is evidence only: the undercount check
 *                                    of milestone-reconcile-adoption.sh has to be run and confirmed
 *   ui-board-reviewed        manual  only where `stack/ui` is selected (the `# layers:` line of .claude/instructions.yml
 *                                    at the default branch): the owner reviews the release board and gives the go.
 *                                    The id is known in every project; buildPlan drops the step where not selected
 *   release-mr-merged        check   the release MR into the default branch is merged
 *   milestone-reconciled     check   milestone v<X.Y.Z> is closed (milestone_close refuses with open items;
 *                                    the reconcile script's own lists cannot be read from the host)
 *   release-notes            manual  Tech-Writer drafts, the Architect reviews
 *   tag-and-release          check   annotated tag v<X.Y.Z> AND its Release object exist
 *   publish                  check   the tag's newest pipeline is green
 *   local-sweep              manual  task-cleanup.sh on the release branch, then its removing --sweep
 *                                    of every remaining worktree and local branch (always last, built-in)
 * (check* = checks when it can, otherwise degrades to a manual step rather than guessing.)
 * The order is the former checklist's with one deliberate reading: the milestone reconcile runs after the
 * release MR merges and before the release notes, and the tag is created together with the Release object, so
 * the notes come first and tag-and-release after.
 *
 * HOW A PROJECT DECLARES VARIATIONS — the OPTIONAL "releasePlan" key of its own mcp-gitlab-config.json
 * (never vendored text):
 *   "notApplicable":      { "<step id>": "<reason>" }     a step this project does not run, recorded with why
 *   "steps":              [ { "id", "title", "instruction", "after"|"before": "<step id>", "check": {...} } ]
 *                         an added step; without after/before it goes to the end. "check" is optional:
 *                         { "kind": "pipeline-job", "job": "<CI job name>", "ref": "<ref>" } (default ref: the
 *                         release branch) or { "kind": "mr-merged", "sourceBranch": "<branch>" }. Without a
 *                         check the step is manual.
 *   "move":               [ { "id": "<step id>", "after"|"before": "<step id>" } ]   a reordered step
 *   "adoptionNotesPath":  "adoption/{tag}.md"             where this project keeps its adoption notes
 *   "expectedSettings":   { "mergeMethod", "squashOption", "removeSourceBranchAfterMerge",
 *                           "onlyAllowMergeIfPipelineSucceeds", "onlyAllowMergeIfAllDiscussionsAreResolved" }
 * Strings may use {version} (X.Y.Z), {tag} (vX.Y.Z), {branch} (chore/release-vX.Y.Z), {default} (default branch).
 * Inserts are applied in declared order (so an added step may be positioned relative to an earlier-declared
 * added step), then moves. A reference to an unknown step id is a configuration error, never ignored.
 */

'use strict';

const BUILTIN_STEPS = [
  {
    id: 'milestone-work-complete',
    title: 'Milestone {tag} exists and every item in it is closed',
    kind: 'check',
    instruction:
      'Finish every open item of milestone {tag}, or take it out of the milestone with the user (item_unschedule, or move it to ' +
      'the next milestone). Milestones are named v<X.Y.Z> after the release tag, always project-level; any open one may be ' +
      'pre-created best-guess (milestone_create if none exists; at the cut, first rename every other open milestone whose title equals or sorts below the cut tag (none is affected when there is no such milestone) ' +
      'with milestone_update to unused titles strictly above the cut tag and below the lowest unaffected open milestone, keeping their order and naming every rename in the report ' +
      '(no room: ask the user before the cut), then rename the released one to the cut tag if it differs). ' +
      'Nothing is cut over an unfinished milestone.',
  },
  {
    id: 'findings-read',
    title: 'Recurring-findings read',
    kind: 'manual',
    instruction:
      'Judgment step, never blocks the cut. Read the review and QA threads (mr_thread_list) of the milestone\'s closed Tasks\' ' +
      'merge requests and group them by the violated rule (the thread\'s "Pattern Violated" line, or the rule the finding ' +
      'otherwise names). A rule violated in two or more threads is a mechanization candidate: put it to the user with the thread ' +
      'references and a proposed mechanism (lint, hook or CI job); the user decides per candidate, and on "yes" you file a ' +
      '`follow-up` Task. "No candidates" is a valid outcome and is stated explicitly, never skipped silently. Neither an ' +
      'unanswered list nor a "no" holds up any later step.',
  },
  {
    id: 'cut-branch',
    title: 'Release branch {branch} cut from {default}',
    kind: 'check',
    instruction:
      'Cut {branch} from {default} with branch_create. Cut it with enough lead time to absorb the findings of the expensive ' +
      'tier (step expensive-tier is a discovery, not a confirmation). The branch then stays open, receiving kind::bug fix ' +
      'branches cut from it, until the release MR merges.',
  },
  {
    id: 'docs-actualized',
    title: 'README and every version-referencing document actualized on {branch}',
    kind: 'check',
    instruction:
      'Actualize the README and every version-referencing document on {branch} (a release with a stale README is not done). ' +
      'The version lives in exactly one place, the project\'s single source; never copy it into a second file. Where the ' +
      'release branch is protected above an execution role\'s identity, a dispatched role commits and returns without pushing ' +
      'and the Architect performs the push; where it is not, every role pushes its own commits.',
  },
  {
    id: 'merge-gate-settings',
    title: 'Merge-gate enforcement states re-checked against what the host answers',
    kind: 'check',
    instruction:
      'Re-check the merge-gate enforcement states recorded in project_params.md against the host: project_settings_get (merge ' +
      'method, squash, remove-source-branch, green-pipeline-required, discussions-resolved), protected_branches_list (the ' +
      'release-branch rule: the release MR\'s own merge should be blocked by the host wherever possible) and protected_tags_list ' +
      '(whether the release tag pattern is protected). Correct a drifted live value with project_settings_set, or record the ' +
      'new truth in project_params.md if the host is right. Declare "expectedSettings" under "releasePlan" in the project ' +
      'config to have the five project settings compared mechanically.',
  },
  {
    id: 'version-file',
    title: 'Single-source version set to {version}',
    kind: 'manual',
    instruction:
      'Dispatch DevOps to set the single-source version to {version} on {branch}. Record this step under "notApplicable" in the ' +
      'project config where there is no version file.',
  },
  {
    id: 'release-verification',
    title: 'Release-verification recipe run at {version}',
    kind: 'manual',
    instruction:
      'Dispatch DevOps to run the release-verification recipe recorded in project_params.md at {version}; DevOps reports the ' +
      'proof (the command and its output). Record this step under "notApplicable" where there is nothing to build or verify.',
  },
  {
    id: 'expensive-tier',
    title: 'Release branch pipeline (expensive tier) green for the head commit',
    kind: 'check',
    instruction:
      'The release branch\'s own pipeline runs the expensive tier: a discovery, not a confirmation. File each red finding as an ' +
      'ordinary kind::bug Task and triage it into exactly one of: FIX NOW (this milestone, branch cut from {branch}, merged ' +
      'back once its own MR is green); ACCEPT FOR NOW (filed the same way AND recorded in the check\'s baseline/known-issues ' +
      'set, so the gate still fails on anything not in it; never merge past a red pipeline, it is an explicit, reviewable act that leaves a tracker item, and closing ' +
      'that Task removes the baseline entry; available only to a check whose finding names its own address, a failing ' +
      'end-to-end test has no honest baseline, so the only way to defer one is to disable it, visibly marked, with the ' +
      'justifying Task referenced at the disable site); DEFER (next milestone, or none). ' +
      'Re-run the release branch\'s pipeline after every such merge; the release MR does not open on a red branch. Arrange the ' +
      'wake-up explicitly: pipeline_wait for one bounded check, or tooling/pipeline-wait.sh as a background script when the tier ' +
      'is expected to run long.',
  },
  {
    id: 'executed-tests',
    title: 'Executed test count of the release branch pipeline not below the previous release\'s',
    kind: 'check',
    instruction:
      'A green pipeline shows the tests that ran passed, not that the tests which should have run did. The step compares the ' +
      'test count of the release branch pipeline with that of the previous release\'s branch pipeline. It waits while the ' +
      'release branch pipeline is not green (see expensive-tier). It is not-applicable, with the reason as evidence, where a ' +
      'side has no JUnit report or there is no previous release. When the count dropped the step stays manual: list the ' +
      'milestone\'s merged MRs that removed test files or touched build or CI files, put both counts and those suspects in ' +
      'front of the user, and pass executed-tests in confirmed only after the user has explicitly accepted the reason. Never ' +
      'confirm it on your own judgment; no MR description line or config key turns a drop into done.',
  },
  {
    id: 'adoption-notes',
    title: 'Adoption notes assembled on {branch}',
    kind: 'check',
    instruction:
      'Where the project keeps an adoption-notes channel, assemble the file on {branch} BEFORE the release MR opens (once the ' +
      'release branch is green every shipping Task is closed with a finalized report; after the merge the branch may be gone). ' +
      'Tech-Writer walks the milestone\'s closed Tasks, reads each recorded adoption-entry answer (report_get, ' +
      'adoptionEntryText) and, where at least one is non-empty, writes the file: each entry is a decision a consumer must make, ' +
      'with the command verbatim where it can only be acted on by running something. Where none is non-empty the file stays ' +
      'absent (the normal, majority case). Confirm mechanically: run tooling/milestone-reconcile-adoption.sh against the ' +
      'milestone title; this step is not done while its undercount check blocks, unless every entry it reports missing is ' +
      'explicitly justified (a consolidation of several entries into one section is the ordinary, legitimate cause); once that ' +
      'check passes (or its missing entries are justified), confirm this step. The ' +
      'Architect reviews the file like the release notes. An entry recorded only after the release branch has merged ships in ' +
      'the NEXT release\'s file with a one-line note naming the version that carried its code; a release already cut is never ' +
      'retrofitted. Record this step under "notApplicable" where the project keeps no such channel, and declare ' +
      '"adoptionNotesPath" under "releasePlan" where it does.',
  },
  {
    id: 'ui-board-reviewed',
    title: 'Release board of {branch} reviewed by the owner',
    kind: 'manual',
    instruction:
      'Open the release board artifact of the newest pipeline of {branch}: the job `ui-web-board-release` and/or ' +
      '`ui-react-native-board-release`, whichever this project runs. Read the delta index of the board first, put what changed ' +
      'in front of the owner and ask for the go. Pass this step in `confirmed` only after the owner has given the go, never on ' +
      'your own judgment. Record it under "notApplicable" where the project never reviews a release board.',
  },
  {
    id: 'release-mr-merged',
    title: 'Release MR {branch} -> {default} merged',
    kind: 'check',
    instruction:
      'Open the merge request {branch} -> {default} (mr_create) and merge it: repeat-call mr_merge until it merges (the wait is ' +
      'already covered by that loop). It does not open while the release branch\'s pipeline is red, nor while the adoption-notes ' +
      'step is open.',
  },
  {
    id: 'milestone-reconciled',
    title: 'Milestone {tag} reconciled against git truth and closed',
    kind: 'check',
    instruction:
      'Reconcile milestone {tag} against git truth in both directions, then close it. Refresh the tags first: ' +
      '`git fetch --tags --force` (a plain fetch never updates a tag that already exists locally). Run ' +
      'tooling/milestone-reconcile.sh against the milestone title and the previous tag; it derives git truth from the GitLab MR ' +
      'API (merged MRs into the default branch and the release branch, by landing-commit ancestry) and prints four lists: merged ' +
      'but unmilestoned, milestoned but not merged, unattributable, and the never-blocking no-diff decisions. Sweep-assign the ' +
      'milestone to every shipped item and sweep off every item assigned mid-cycle but not shipped (remove it, or move it to the ' +
      'next milestone if still open). The step is not done while any of the first three lists is non-empty, unless every ' +
      'remaining entry is explicitly justified. A Task that shipped a decision instead of a diff is classified by its finalized ' +
      'report\'s outcome (code.commits 0 with an outcome recorded goes to the no-diff list; "absorbed" additionally needs the ' +
      'absorbing Task merged in the same range). Then milestone_close.',
  },
  {
    id: 'release-notes',
    title: 'Release notes for {tag} drafted and reviewed',
    kind: 'manual',
    instruction:
      'Dispatch Tech-Writer to write the release notes for {tag}. The dispatch is Task-less (no Task iid): the Tech-Writer makes no tracker call and its chat reply is the result. Source ONLY from the reconciled milestone\'s closed items (never ' +
      'an unreconciled milestone, no commit-log mining): one line per shipped item rewritten for the reader, grouped by the ' +
      'project\'s layer/module structure, internal housekeeping collapsed or omitted, no tracker iid links, the SemVer bump and ' +
      'its rationale first. A no-diff-decision Task is included like any other reconciled item. The Architect reviews the ' +
      'draft before the tag exists; a project publishing to more than one host finishes every channel\'s review first, never ' +
      'twice. Keep this distinct from the adoption notes (decisions a consumer must make, assembled earlier on the release ' +
      'branch).',
  },
  {
    id: 'tag-and-release',
    title: 'Annotated tag {tag} and its Release object created together',
    kind: 'check',
    instruction:
      'Run release_create with tagName {tag}, ref {default} and the reviewed notes as description: one call mints the annotated ' +
      'tag and its Release object together, atomically. Review of the notes finishes before the tag exists. Where the host has ' +
      'no Release object, the reviewed text becomes `git tag -a`\'s own message. Never move or recreate an existing tag.',
  },
  {
    id: 'publish',
    title: 'Publish/deploy pipeline of {tag} green',
    kind: 'check',
    instruction:
      'Publish/deploy per project_params.md. It is wired to depend on the expensive tier\'s own jobs succeeding, so nothing ships ' +
      'on a red result. Watch the tag pipeline with pipeline_wait on ref {tag}. Record this step under "notApplicable" where ' +
      'there is nothing to publish.',
  },
  {
    id: 'local-sweep',
    title: 'Local worktrees and branches of the release swept',
    kind: 'manual',
    instruction:
      'First run `sh .claude/tooling/task-cleanup.sh {branch}` from the main checkout: it removes the release branch\'s own worktrees ' +
      'and its local branch with every safety rule of that script (the release branch is not a Task, so closing a Task never runs ' +
      'this cleanup for it). Then, only when no execution sub-session of this project is live (a just-spawned worktree sits at ' +
      'the default branch tip and counts as merged), run `sh .claude/tooling/task-cleanup.sh --sweep`: it removes every clean, ' +
      'unlocked linked worktree, every orphan folder under `.claude/worktrees/` and every local branch that is merged into the ' +
      'default branch, then lists each remaining worktree and local branch with the reason it stays (unmerged HEAD or branch, ' +
      'uncommitted changes, untracked files, lock, a folder that could not be deleted). Decide on each listed item yourself and ' +
      'remove it only when its work is known to be finished or worthless; ask the owner about any item you cannot decide. Pass ' +
      'this step in `confirmed` once that is done. Record it under "notApplicable" where a project keeps no local worktrees.',
  },
];

const BUILTIN_STEP_IDS = BUILTIN_STEPS.map((s) => s.id);

const SETTINGS_KEYS = [
  'mergeMethod',
  'squashOption',
  'removeSourceBranchAfterMerge',
  'onlyAllowMergeIfPipelineSucceeds',
  'onlyAllowMergeIfAllDiscussionsAreResolved',
];
const MERGE_METHODS = ['merge', 'rebase_merge', 'ff'];
const SQUASH_OPTIONS = ['never', 'always', 'default_on', 'default_off'];
const CHECK_KINDS = ['pipeline-job', 'mr-merged'];
const RELEASE_PLAN_KEYS = ['_comment', 'notApplicable', 'steps', 'move', 'adoptionNotesPath', 'expectedSettings'];
const ID_PATTERN = /^[a-z][a-z0-9-]*$/;
const TEMPLATE_VARS = ['version', 'tag', 'branch', 'default'];

/** Replaces {version}/{tag}/{branch}/{default} in `text`. */
function expand(text, vars) {
  return String(text).replace(/\{(version|tag|branch|default)\}/g, (_m, name) => vars[name]);
}

// Names every {placeholder} in `text` that is not one of TEMPLATE_VARS, so a typo is refused at startup.
function unknownPlaceholders(text) {
  const bad = [];
  const re = /\{([a-zA-Z]+)\}/g; // only a bare {word} is a placeholder: other braces (JSON, ${VAR}) are literal text
  let m = re.exec(text);
  while (m) {
    if (!TEMPLATE_VARS.includes(m[1])) bad.push(m[0]);
    m = re.exec(text);
  }
  return bad;
}

/**
 * Applies a project's "releasePlan" declaration to the built-in list and returns the ordered step list
 * (each entry a shallow copy: id, title, kind, instruction, check, custom). THROWS an Error naming the
 * offending id on any inconsistency (unknown id, duplicate id, both after and before): the validator
 * turns that into a startup refusal, and the tool never sees an inconsistent plan.
 */
function resolvePlan(releasePlan) {
  const rp = releasePlan && typeof releasePlan === 'object' ? releasePlan : {};
  const list = BUILTIN_STEPS.map((s) => ({ id: s.id, title: s.title, kind: s.kind, instruction: s.instruction, check: null, custom: false }));

  const place = (entry, position, what) => {
    const hasAfter = position.after !== undefined && position.after !== null;
    const hasBefore = position.before !== undefined && position.before !== null;
    if (hasAfter && hasBefore) throw new Error(`${what} names both "after" and "before" — name at most one`);
    if (!hasAfter && !hasBefore) {
      list.push(entry);
      return;
    }
    const anchorId = hasAfter ? position.after : position.before;
    const idx = list.findIndex((s) => s.id === anchorId);
    if (idx === -1) {
      throw new Error(`${what} is positioned relative to unknown step ${JSON.stringify(anchorId)} (known at this point: ${list.map((s) => s.id).join(', ')})`);
    }
    list.splice(hasAfter ? idx + 1 : idx, 0, entry);
  };

  const added = Array.isArray(rp.steps) ? rp.steps : [];
  added.forEach((s, i) => {
    const what = `releasePlan.steps[${i}] (${JSON.stringify(s && s.id)})`;
    if (list.some((x) => x.id === s.id)) throw new Error(`${what} duplicates an existing step id`);
    place(
      { id: s.id, title: s.title, kind: s.check ? 'check' : 'manual', instruction: s.instruction, check: s.check || null, custom: true },
      s,
      what,
    );
  });

  const moves = Array.isArray(rp.move) ? rp.move : [];
  moves.forEach((mv, i) => {
    const what = `releasePlan.move[${i}] (${JSON.stringify(mv && mv.id)})`;
    const from = list.findIndex((s) => s.id === mv.id);
    if (from === -1) throw new Error(`${what} names an unknown step id`);
    if (mv.after === mv.id || mv.before === mv.id) throw new Error(`${what} is positioned relative to itself`);
    const [entry] = list.splice(from, 1);
    place(entry, mv, what);
  });

  const na = rp.notApplicable && typeof rp.notApplicable === 'object' ? rp.notApplicable : {};
  for (const id of Object.keys(na)) {
    if (id === '_comment') continue;
    if (!list.some((s) => s.id === id)) throw new Error(`releasePlan.notApplicable names unknown step id ${JSON.stringify(id)} (known: ${list.map((s) => s.id).join(', ')})`);
  }
  return list;
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim() !== '';
}

/**
 * Validates the "releasePlan" config block: returns `null` when it is absent/valid, else a reason string.
 * Called by policy.cjs's validateProjectConfig so a malformed declaration refuses the server at startup rather
 * than surfacing on the first release.
 */
function validateReleasePlanConfig(rp) {
  if (rp === undefined || rp === null) return null;
  if (typeof rp !== 'object' || Array.isArray(rp)) return '"releasePlan", when present, must be an object';
  for (const key of Object.keys(rp)) {
    if (!RELEASE_PLAN_KEYS.includes(key)) return `"releasePlan.${key}" is not a recognized key (known: ${RELEASE_PLAN_KEYS.join(', ')})`;
  }
  const strings = [];
  if (rp.notApplicable !== undefined && rp.notApplicable !== null) {
    if (typeof rp.notApplicable !== 'object' || Array.isArray(rp.notApplicable)) return '"releasePlan.notApplicable", when present, must be an object (step id -> reason)';
    for (const [id, reason] of Object.entries(rp.notApplicable)) {
      if (id === '_comment') continue;
      if (!isNonEmptyString(reason)) return `"releasePlan.notApplicable.${id}" must be a non-empty reason string`;
    }
  }
  if (rp.steps !== undefined && rp.steps !== null) {
    if (!Array.isArray(rp.steps)) return '"releasePlan.steps", when present, must be an array';
    for (let i = 0; i < rp.steps.length; i += 1) {
      const s = rp.steps[i];
      const at = `"releasePlan.steps[${i}]"`;
      if (!s || typeof s !== 'object' || Array.isArray(s)) return `${at} must be an object`;
      for (const key of Object.keys(s)) {
        if (!['id', 'title', 'instruction', 'after', 'before', 'check', '_comment'].includes(key)) return `${at}.${key} is not a recognized key`;
      }
      if (!isNonEmptyString(s.id) || !ID_PATTERN.test(s.id)) return `${at}.id must be a lowercase kebab-case string`;
      if (!isNonEmptyString(s.title)) return `${at}.title must be a non-empty string`;
      if (!isNonEmptyString(s.instruction)) return `${at}.instruction must be a non-empty string`;
      for (const key of ['after', 'before']) {
        if (s[key] !== undefined && s[key] !== null && !isNonEmptyString(s[key])) return `${at}.${key} must be a step id string`;
      }
      strings.push(s.title, s.instruction);
      if (s.check !== undefined && s.check !== null) {
        const c = s.check;
        if (typeof c !== 'object' || Array.isArray(c)) return `${at}.check must be an object`;
        if (!CHECK_KINDS.includes(c.kind)) return `${at}.check.kind must be one of ${JSON.stringify(CHECK_KINDS)}`;
        const allowed = c.kind === 'pipeline-job' ? ['kind', 'job', 'ref'] : ['kind', 'sourceBranch'];
        for (const key of Object.keys(c)) {
          if (!allowed.includes(key)) return `${at}.check.${key} is not a recognized key for kind ${c.kind}`;
        }
        if (c.kind === 'pipeline-job') {
          if (!isNonEmptyString(c.job)) return `${at}.check.job must be a non-empty CI job name`;
          if (c.ref !== undefined && !isNonEmptyString(c.ref)) return `${at}.check.ref must be a non-empty string`;
          if (c.ref) strings.push(c.ref);
        } else {
          if (!isNonEmptyString(c.sourceBranch)) return `${at}.check.sourceBranch must be a non-empty branch name`;
          strings.push(c.sourceBranch);
        }
      }
    }
  }
  if (rp.move !== undefined && rp.move !== null) {
    if (!Array.isArray(rp.move)) return '"releasePlan.move", when present, must be an array';
    for (let i = 0; i < rp.move.length; i += 1) {
      const mv = rp.move[i];
      const at = `"releasePlan.move[${i}]"`;
      if (!mv || typeof mv !== 'object' || Array.isArray(mv)) return `${at} must be an object`;
      for (const key of Object.keys(mv)) {
        if (!['id', 'after', 'before', '_comment'].includes(key)) return `${at}.${key} is not a recognized key`;
      }
      if (!isNonEmptyString(mv.id)) return `${at}.id must be a step id string`;
      const n = (isNonEmptyString(mv.after) ? 1 : 0) + (isNonEmptyString(mv.before) ? 1 : 0);
      if (n !== 1) return `${at} must name exactly one of "after" / "before"`;
    }
  }
  if (rp.adoptionNotesPath !== undefined && rp.adoptionNotesPath !== null) {
    if (!isNonEmptyString(rp.adoptionNotesPath)) return '"releasePlan.adoptionNotesPath", when present, must be a non-empty path template';
    strings.push(rp.adoptionNotesPath);
  }
  if (rp.expectedSettings !== undefined && rp.expectedSettings !== null) {
    const es = rp.expectedSettings;
    if (typeof es !== 'object' || Array.isArray(es)) return '"releasePlan.expectedSettings", when present, must be an object';
    for (const [key, value] of Object.entries(es)) {
      if (key === '_comment') continue;
      if (!SETTINGS_KEYS.includes(key)) return `"releasePlan.expectedSettings.${key}" is not a recognized setting (known: ${SETTINGS_KEYS.join(', ')})`;
      if (key === 'mergeMethod' && !MERGE_METHODS.includes(value)) return `"releasePlan.expectedSettings.mergeMethod" must be one of ${JSON.stringify(MERGE_METHODS)}`;
      if (key === 'squashOption' && !SQUASH_OPTIONS.includes(value)) return `"releasePlan.expectedSettings.squashOption" must be one of ${JSON.stringify(SQUASH_OPTIONS)}`;
      if (key !== 'mergeMethod' && key !== 'squashOption' && typeof value !== 'boolean') return `"releasePlan.expectedSettings.${key}" must be a boolean`;
    }
  }
  for (const text of strings) {
    const bad = unknownPlaceholders(text);
    if (bad.length > 0) return `releasePlan declares an unknown placeholder ${bad.join(', ')} (known: ${TEMPLATE_VARS.map((v) => `{${v}}`).join(', ')}) in ${JSON.stringify(text)}`;
  }
  try {
    resolvePlan(rp);
  } catch (e) {
    return e.message;
  }
  return null;
}

/**
 * The ONE reader of a project's "this step does not apply" record: true exactly when the "releasePlan" config
 * block names `stepId` under "notApplicable". release_plan and report_finalize (for the adoption-notes step)
 * both ask it, so the two can never disagree about what the config says.
 */
function isStepNotApplicable(releasePlan, stepId) {
  const na = releasePlan && typeof releasePlan === 'object' && releasePlan.notApplicable && typeof releasePlan.notApplicable === 'object'
    ? releasePlan.notApplicable
    : {};
  return Object.prototype.hasOwnProperty.call(na, stepId);
}

module.exports = { BUILTIN_STEPS, BUILTIN_STEP_IDS, SETTINGS_KEYS, expand, resolvePlan, validateReleasePlanConfig, isStepNotApplicable };

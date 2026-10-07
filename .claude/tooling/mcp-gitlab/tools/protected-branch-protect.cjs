// VENDORED from agent-core@v2.11.2 — do not edit here; open a task in agent-core
/*
 * tools/protected-branch-protect.cjs — `protected_branch_protect` (Task
 * #647, child of Issue #644). Architect-only. The one CREATE tool this
 * family has ever had for a protected-branch rule — `protected_branches_list`
 * (Task #430) stayed strictly read-only, and Issue #644's own scope decision
 * (2026-09-24, recorded on that Issue) is CREATE-ONLY: this tool never
 * updates an existing rule and never unprotects one. Rationale, verbatim
 * from the Issue: GitLab CE's own update of an existing rule's access
 * levels is awkward, and the only generic way to "update" one (unprotect,
 * then re-protect) opens a window with the branch genuinely unprotected —
 * exactly the kind of weakening act better left to a human, in the GitLab
 * UI, than to an automated tool. Protected TAGS are out of scope entirely
 * (no consumer need today, per the Issue) — this tool touches
 * `protected_branches` only, never `protected_tags`.
 *
 * THREE OUTCOMES, NEVER A FOURTH:
 *   1. No rule for this exact `name` exists yet -> `POST
 *      projects/:id/protected_branches` with the given levels and
 *      `allow_force_push`; reports the created rule (`before: null,
 *      after: <rule>`).
 *   2. A rule for this exact `name` already exists and MATCHES (push level,
 *      merge level, force-push, each a plain role-level grant with no
 *      user_id/group_id) -> success, NO write, reported as unchanged
 *      (`before` and `after` are the SAME already-existing rule) — the
 *      idempotent-retry case #647's own "Done when" asks for.
 *   3. A rule for this exact `name` already exists and DIFFERS in any of
 *      those three respects — INCLUDING an access level that names a
 *      specific user/group rather than a plain role level, which counts as
 *      "differs" unconditionally, never silently treated as equal — ->
 *      REFUSED, naming the current rule and the requested one side by side,
 *      and saying plainly that changing or removing an existing protection
 *      rule is a human's own act in the GitLab UI, never this tool's job.
 *      No write in this branch either.
 *
 * PRECHECK REUSES `protected_branches_list.cjs`'s OWN LIST+SHAPE PATH,
 * NEVER A DUPLICATED READ (#647's own "Done when" text: "reuse whatever
 * protected_branches_list uses — do not duplicate the shaping code"). The
 * `shapeProtectedBranch` reshape now lives in the shared
 * `tools/lib/protected-branch-shape.cjs` (extracted from
 * protected-branches-list.cjs in the SAME commit that adds this module —
 * see that shared module's own header); this precheck calls the SAME
 * `restPaginated(... '/protected_branches' ...)` read that tool itself
 * uses and searches the returned, already-shaped list for an entry whose
 * `name` matches exactly (GitLab enforces unique names among protected-
 * branch rules, so at most one entry can ever match) — never GitLab's
 * separate single-name `GET .../protected_branches/:name` endpoint, which
 * this repository's own tool family has never yet exercised live and would
 * be a second, unverified read path for no benefit over the one this
 * family already trusts.
 *
 * ACCESS LEVELS ARE RESTRICTED TO GITLAB'S THREE PLAIN ROLE LEVELS — `0`
 * (No one), `30` (Developers + Maintainers), `40` (Maintainers) — refused
 * by name for any other integer (#647's own Scope line). GitLab's REST API
 * also accepts a `user_id`/`group_id`-scoped access level on the WRITE
 * side, and this tool's own `diffFrom` comparison below already treats any
 * EXISTING rule carrying one as "differs" unconditionally (see "THREE
 * OUTCOMES" above) — but this tool never SENDS one itself; its own
 * `pushAccessLevel`/`mergeAccessLevel` inputs are a plain role-level
 * integer, nothing else, so the rule it creates is always the simple,
 * auditable shape a human reading `project_params.md`'s own hand-carried
 * facts already expects.
 *
 * `allowForcePush` DEFAULTS TO `false` WHEN OMITTED (#647's own Scope
 * line) — never silently `true`; the POST body always carries an explicit
 * boolean either way, never an absent key relying on GitLab's own server-
 * side default (which happens to also be `false` today, but this tool
 * never depends on that agreeing forever).
 *
 * ARCHITECT-ONLY (#647's own title, mirroring Issue #644's own framing:
 * "The Architect is the identity that should set it (Maintainer, the owner
 * of repository settings)") — routed into `policy.cjs`'s
 * `ARCHITECT_ONLY_TOOLS` in the SAME commit that adds this module; no
 * non-Architect role's own `ROLE_TOOL_MATRIX` entry names it, and it is
 * absent from `READ_TOOLS` (it is a write, unlike its read-only
 * `protected_branches_list` sibling).
 *
 * NEVER EXERCISED AGAINST THE REAL GITLAB INSTANCE FROM THIS TASK'S OWN
 * BRANCH — per this Task's own "Not required and not to be attempted by
 * the Coder" line, a live call is the Architect's own post-merge
 * measurement; this module is proven only against
 * tests/mcp-gitlab-protected-branch-protect.test.sh's own local stub
 * server, exactly like project-settings-set.cjs's own equivalent note.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { restPaginated } = require('../gitlab.cjs');
const { shapeProtectedBranch } = require('./lib/protected-branch-shape.cjs');

// GitLab's own three plain role levels for a protected-branch access level
// (push/merge alike) — the only values this tool ever accepts as INPUT. A
// rule already carrying a DIFFERENT access-level shape (a user/group-scoped
// grant, or more than one entry) is still handled — see diffFrom below — it
// is simply never something this tool can be asked to CREATE.
const ALLOWED_ACCESS_LEVELS = [0, 30, 40];
const ACCESS_LEVEL_VOCAB_DESCRIPTION = '0 = No one, 30 = Developers + Maintainers, 40 = Maintainers';

function isValidAccessLevel(v) {
  return Number.isInteger(v) && ALLOWED_ACCESS_LEVELS.includes(v);
}

/**
 * True when `v` names no specific user/group — GitLab CE's REAL response
 * (measured live against this project's own `chore/release-v*` rule via
 * `protected_branches_list`, MR !691 review thread) OMITS the `user_id`/
 * `group_id` keys ENTIRELY for a plain role-level grant, rather than
 * sending them as an explicit `null` — `shapeAccessLevel`'s plain property
 * read (`a.user_id`) then yields `undefined`, never `null`, for that shape.
 * This project's OWN test fixtures (written before this was measured live)
 * used an explicit `null`, which is why a strict `=== null` check passed
 * every stub case yet was unreachable on the real instance: the idempotent
 * no-op case #647 exists for. `undefined` and `null` are therefore treated
 * identically here, on purpose — never narrowed back to `=== null` alone.
 */
function isUnscoped(v) {
  return v === null || v === undefined;
}

/**
 * True only when `levels` is EXACTLY one entry, that entry's own
 * `accessLevel` equals `expected`, and it names no specific user/group
 * (`userId`/`groupId` both unscoped per `isUnscoped` above) — a plain
 * role-level grant. Multiple entries, a user/group-scoped entry, or a
 * differing access level are all "not a match" here; the caller (diffFrom)
 * is what turns that into a named difference.
 */
function isPlainRoleLevelMatch(levels, expected) {
  if (!Array.isArray(levels) || levels.length !== 1) return false;
  const only = levels[0];
  return only.accessLevel === expected && isUnscoped(only.userId) && isUnscoped(only.groupId);
}

/**
 * Compares an EXISTING, already-shaped rule (protected-branch-shape.cjs's
 * own shapeProtectedBranch output) against the requested
 * {pushAccessLevel, mergeAccessLevel, allowForcePush} — returns an array of
 * {field, current, requested} for every respect in which they differ, empty
 * when they agree on all three. A user/group-scoped or multi-entry access
 * level is caught by isPlainRoleLevelMatch's own "not a match" branch above,
 * so it always surfaces here as a difference, never silently treated as
 * equal to a plain role-level request — #647's own Scope line, verbatim.
 */
function diffFrom(existing, requested) {
  const diffs = [];
  if (!isPlainRoleLevelMatch(existing.pushAccessLevels, requested.pushAccessLevel)) {
    diffs.push({ field: 'pushAccessLevel', current: existing.pushAccessLevels, requested: requested.pushAccessLevel });
  }
  if (!isPlainRoleLevelMatch(existing.mergeAccessLevels, requested.mergeAccessLevel)) {
    diffs.push({ field: 'mergeAccessLevel', current: existing.mergeAccessLevels, requested: requested.mergeAccessLevel });
  }
  if (existing.allowForcePush !== requested.allowForcePush) {
    diffs.push({ field: 'allowForcePush', current: existing.allowForcePush, requested: requested.allowForcePush });
  }
  return diffs;
}

module.exports = {
  name: 'protected_branch_protect',
  description:
    'Creates a protected-branch rule for a branch name or wildcard pattern (e.g. "chore/release-v*") — the ' +
    'ONLY create in this family (Task #647, child of Issue #644): no update, no unprotect, anywhere here. ' +
    'Three outcomes: no rule with this exact "name" -> creates it, reporting {before: null, after: <rule>}; ' +
    'a rule with this exact "name" already exists and matches (push level, merge level, force-push, each a ' +
    'plain role-level grant) -> success, no write, reported unchanged; a rule with this "name" exists and ' +
    'differs in any respect — INCLUDING one scoped to a specific user/group rather than a plain role level, ' +
    'which always counts as "differs" — -> refused, naming the current rule and the requested one side by ' +
    'side; changing or removing an existing rule stays a human\'s own act in the GitLab UI. ' +
    `"pushAccessLevel"/"mergeAccessLevel" accept only GitLab's plain role levels (${ACCESS_LEVEL_VOCAB_DESCRIPTION}) ` +
    '— refused by name for anything else. "allowForcePush" defaults to false when omitted. Architect-only.',
  inputSchema: {
    type: 'object',
    properties: {
      name: {
        type: 'string',
        description: 'A branch name or wildcard pattern (e.g. "chore/release-v*"). Required, non-empty.',
      },
      pushAccessLevel: {
        type: 'integer',
        description: `Required. One of ${JSON.stringify(ALLOWED_ACCESS_LEVELS)} (${ACCESS_LEVEL_VOCAB_DESCRIPTION}).`,
      },
      mergeAccessLevel: {
        type: 'integer',
        description: `Required. One of ${JSON.stringify(ALLOWED_ACCESS_LEVELS)} (${ACCESS_LEVEL_VOCAB_DESCRIPTION}).`,
      },
      allowForcePush: {
        type: 'boolean',
        description: 'Optional, defaults to false.',
      },
    },
    required: ['name', 'pushAccessLevel', 'mergeAccessLevel'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (typeof a.name !== 'string' || a.name.trim() === '') {
      return ctxLib.refusedResult('protected_branch_protect requires a non-empty "name"');
    }
    if (!isValidAccessLevel(a.pushAccessLevel)) {
      return ctxLib.refusedResult(
        `protected_branch_protect "pushAccessLevel" must be one of ${JSON.stringify(ALLOWED_ACCESS_LEVELS)} ` +
          `(${ACCESS_LEVEL_VOCAB_DESCRIPTION}), got ${JSON.stringify(a.pushAccessLevel)}`,
      );
    }
    if (!isValidAccessLevel(a.mergeAccessLevel)) {
      return ctxLib.refusedResult(
        `protected_branch_protect "mergeAccessLevel" must be one of ${JSON.stringify(ALLOWED_ACCESS_LEVELS)} ` +
          `(${ACCESS_LEVEL_VOCAB_DESCRIPTION}), got ${JSON.stringify(a.mergeAccessLevel)}`,
      );
    }
    const allowForcePushGiven = Object.prototype.hasOwnProperty.call(a, 'allowForcePush');
    if (allowForcePushGiven && typeof a.allowForcePush !== 'boolean') {
      return ctxLib.refusedResult(
        `protected_branch_protect "allowForcePush" must be an exact boolean, got ${JSON.stringify(a.allowForcePush)}`,
      );
    }
    const allowForcePush = allowForcePushGiven ? a.allowForcePush : false;

    const requested = {
      pushAccessLevel: a.pushAccessLevel,
      mergeAccessLevel: a.mergeAccessLevel,
      allowForcePush,
    };

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      // Precheck — the SAME list+shape path protected_branches_list.cjs
      // itself uses (see this file's own header). GitLab enforces unique
      // rule names, so at most one entry can ever match "name" exactly.
      const list = await restPaginated(client, ctxLib.projectPath(projectId, '/protected_branches'), {});
      const existing = list.map(shapeProtectedBranch).find((r) => r.name === a.name) || null;

      if (existing === null) {
        const res = await client.rest({
          method: 'POST',
          path: ctxLib.projectPath(projectId, '/protected_branches'),
          body: {
            name: a.name,
            push_access_level: a.pushAccessLevel,
            merge_access_level: a.mergeAccessLevel,
            allow_force_push: allowForcePush,
          },
        });
        const created = shapeProtectedBranch(res.json || {});
        return ctxLib.textResult({ created: true, unchanged: false, before: null, after: created });
      }

      const diffs = diffFrom(existing, requested);
      if (diffs.length === 0) {
        return ctxLib.textResult({ created: false, unchanged: true, before: existing, after: existing });
      }

      return ctxLib.refusedResult(
        `a protected-branch rule for "${a.name}" already exists and differs from the requested rule in ` +
          `${diffs.map((d) => d.field).join(', ')} — changing or removing an existing protection rule is a ` +
          'human\'s own act in the GitLab UI, never protected_branch_protect\'s job. ' +
          `current=${JSON.stringify(existing)}, requested=${JSON.stringify(requested)}, differences=${JSON.stringify(diffs)}`,
        { name: a.name, current: existing, requested, differences: diffs },
      );
    });
  },
};

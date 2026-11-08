// VENDORED from agent-core@v2.22.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/protected-branch-shape.cjs — Task #647 (child of Issue #644):
 * extracted from tools/protected-branches-list.cjs (TASK #430) so
 * tools/protected-branch-protect.cjs's own precheck can reuse the IDENTICAL
 * `GET projects/:id/protected_branches` response shaping, rather than a
 * second, independently-maintained copy of the same reshape (#647's own
 * "Done when" text: "reuse whatever protected_branches_list uses — do not
 * duplicate the shaping code"). Lives under tools/lib/, the one
 * non-tool-module subdirectory server.cjs's own auto-discovery deliberately
 * does not recurse into (server.cjs's own header, "TOOL MODULES ARE
 * AUTO-DISCOVERED" — every `*.cjs` file DIRECTLY inside tools/ must be a
 * {name, description, inputSchema, handler} module; this file is neither).
 *
 * New field read here? scripts/contract-check.cjs's violationsForRest* /
 * violationsForWorkItems* must be re-derived (see that file's own header)
 * — #292. This module reads no field neither
 * protected-branches-list.cjs (its own prior sole caller) nor
 * protected-branch-protect.cjs (its new second caller) did not already
 * read before this extraction — a pure move, not a new read.
 */

'use strict';

function shapeAccessLevel(a) {
  return {
    accessLevel: a.access_level,
    accessLevelDescription: a.access_level_description,
    userId: a.user_id,
    groupId: a.group_id,
  };
}

function shapeProtectedBranch(b) {
  return {
    id: b.id,
    name: b.name,
    pushAccessLevels: Array.isArray(b.push_access_levels) ? b.push_access_levels.map(shapeAccessLevel) : [],
    mergeAccessLevels: Array.isArray(b.merge_access_levels) ? b.merge_access_levels.map(shapeAccessLevel) : [],
    allowForcePush: b.allow_force_push,
  };
}

module.exports = { shapeAccessLevel, shapeProtectedBranch };

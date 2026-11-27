// VENDORED from agent-core@v2.39.3 — do not edit here; open a task in agent-core
/*
 * tools/lib/job-token-allowlist.cjs — the shared read and endpoint paths of
 * the three job-token allowlist tools (#1114). The inbound allowlist of a
 * project is two GitLab lists: projects under `/job_token_scope/allowlist`
 * and groups under `/job_token_scope/groups_allowlist`. Both are read to the
 * end through `restPaginated` (never a silently partial first page) and
 * reduced to `{kind, id, path}` entries, so the list tool, the before-read and
 * the after-read-back of add/remove all compare the identical shape.
 */

'use strict';

const ctxLib = require('../../context.cjs');
const gitlab = require('../../gitlab.cjs');

const PROJECT_LIST = '/job_token_scope/allowlist';
const GROUP_LIST = '/job_token_scope/groups_allowlist';

// GitLab's documented groups_allowlist response is a basic group object
// carrying {id, web_url, name} — no full_path. The group's path is the part of
// web_url after the first "/groups/" path segment, wherever it sits: an
// instance under a relative URL root serves "/gitlab/groups/a/b". `name` is a
// display name, never a path, so there is no fallback to it: an entry whose
// path cannot be derived is refused.
function groupPath(g) {
  if (typeof g.web_url === 'string') {
    try {
      const m = /\/groups\/(.+?)\/?$/.exec(new URL(g.web_url).pathname);
      if (m) return decodeURIComponent(m[1]);
    } catch (e) {
      // not a parseable URL: refused below
    }
  }
  throw new gitlab.GitlabRequestError(`job token allowlist group ${JSON.stringify(g.id)} carries no web_url with a /groups/ path — cannot report a path for it`);
}

// The projects_allowlist response is a basic project object; its
// path_with_namespace is documented. name_with_namespace is a display name,
// so there is no fallback to it.
function projectPath(p) {
  if (typeof p.path_with_namespace === 'string' && p.path_with_namespace !== '') return p.path_with_namespace;
  throw new gitlab.GitlabRequestError(`job token allowlist project ${JSON.stringify(p.id)} carries no path_with_namespace — cannot report a path for it`);
}

async function readEntries(client, projectId) {
  const projects = await gitlab.restPaginated(client, ctxLib.projectPath(projectId, PROJECT_LIST));
  const groups = await gitlab.restPaginated(client, ctxLib.projectPath(projectId, GROUP_LIST));
  return [
    ...projects.map((p) => ({ kind: 'project', id: p.id, path: projectPath(p) })),
    ...groups.map((g) => ({ kind: 'group', id: g.id, path: groupPath(g) })),
  ];
}

const keyOf = (e) => `${e.kind}:${e.id}`;

/**
 * Validates the exactly-one-target contract shared by add and remove; returns
 * `{ target }` or `{ refusal }` (a refused tool result), before any request.
 */
function parseTarget(toolName, a) {
  const hasProject = Object.prototype.hasOwnProperty.call(a, 'targetProjectId');
  const hasGroup = Object.prototype.hasOwnProperty.call(a, 'targetGroupId');
  if (hasProject === hasGroup) {
    return {
      refusal: ctxLib.refusedResult(
        `${toolName} requires exactly one of targetProjectId/targetGroupId, got ${hasProject ? 'both' : 'neither'}`,
      ),
    };
  }
  const field = hasProject ? 'targetProjectId' : 'targetGroupId';
  const id = a[field];
  if (!Number.isSafeInteger(id) || id <= 0) {
    return { refusal: ctxLib.refusedResult(`${toolName} "${field}" must be a positive integer id, got ${JSON.stringify(id)}`) };
  }
  return { target: { kind: hasProject ? 'project' : 'group', id } };
}

function listPath(kind, projectId) {
  return ctxLib.projectPath(projectId, kind === 'project' ? PROJECT_LIST : GROUP_LIST);
}

/**
 * Compares the after-read-back with the expected key set; throws the
 * verification error naming before, requested and after when they differ.
 */
function assertExactly(toolName, before, after, target, expectedKeys) {
  const got = after.map(keyOf).sort();
  const want = expectedKeys.slice().sort();
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  throw new gitlab.GitlabVerificationError(
    `${toolName} sent a write but the read-back after the write does not show exactly the expected allowlist — ` +
      "refusing to report success from the write request's own status code alone. " +
      `before=${JSON.stringify(before)}, requested=${JSON.stringify(target)}, after=${JSON.stringify(after)}`,
    { expected: JSON.stringify(want), actual: JSON.stringify(got) },
  );
}

module.exports = { readEntries, keyOf, parseTarget, listPath, assertExactly };

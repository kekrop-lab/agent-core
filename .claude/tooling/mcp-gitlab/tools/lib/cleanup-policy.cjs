// VENDORED from agent-core@v2.51.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/cleanup-policy.cjs — the field table and read shared by
 * `registry_cleanup_policy_get` and `registry_cleanup_policy_set` (#1114), so
 * the schema, validation, PUT body and the before/after compare walk one list.
 * The vocabularies are GitLab's documented container expiration policy
 * values (Projects API, `container_expiration_policy_attributes`).
 */

'use strict';

const FIELDS = [
  { key: 'enabled', kind: 'boolean' },
  { key: 'cadence', kind: 'enum', vocab: ['1d', '7d', '14d', '1month', '3month'] },
  { key: 'keep_n', kind: 'enum', vocab: [1, 5, 10, 25, 50, 100] },
  { key: 'older_than', kind: 'enum', vocab: ['7d', '14d', '30d', '90d'] },
  // Non-empty only: GitLab reads an empty regex back as null, which the
  // read-back compare would report as a false disagreement.
  { key: 'name_regex', kind: 'string' },
  { key: 'name_regex_keep', kind: 'string' },
];

/** The policy fields off a raw `GET /projects/:id` body; a field GitLab omits is left out. */
function readPolicy(project) {
  const raw = (project && project.container_expiration_policy) || {};
  const out = {};
  for (const f of FIELDS) {
    if (Object.prototype.hasOwnProperty.call(raw, f.key)) out[f.key] = raw[f.key];
  }
  return out;
}

/** Returns an error message for an invalid value of field `f`, or null. */
function validateValue(f, v) {
  if (f.kind === 'boolean') return typeof v === 'boolean' ? null : `must be an exact boolean, got ${JSON.stringify(v)}`;
  if (f.kind === 'enum') return f.vocab.includes(v) ? null : `must be one of ${JSON.stringify(f.vocab)}, got ${JSON.stringify(v)}`;
  return typeof v === 'string' && v.length > 0 ? null : `must be a non-empty string, got ${JSON.stringify(v)}`;
}

module.exports = { FIELDS, readPolicy, validateValue };

/*
 * tests/lib/tree-listing.cjs — what GET /repository/tree answers for a fake GitLab, from the file rows of one commit:
 * the direct children of `path` (or everything below it when recursive), directories included, a directory's id being
 * a digest of everything below it as in git. File rows are passed through as they are, a repeated one included.
 */

'use strict';

const crypto = require('crypto');

function treeListing(fileRows, dir, recursive) {
  const prefix = dir ? dir + '/' : '';
  const out = [];
  const dirs = new Map();
  for (const row of fileRows) {
    if (row.type === 'tree' || !row.path.startsWith(prefix)) continue;
    const parts = row.path.slice(prefix.length).split('/');
    for (let i = 1; i < (recursive ? parts.length : Math.min(parts.length, 2)); i += 1) {
      const full = prefix + parts.slice(0, i).join('/');
      if (!dirs.has(full)) dirs.set(full, { name: parts[i - 1], type: 'tree', path: full, mode: '040000' });
    }
    if (recursive || parts.length === 1) out.push(row);
  }
  for (const d of dirs.values()) {
    const below = fileRows.filter((r) => r.type !== 'tree' && r.path.startsWith(d.path + '/'));
    const text = below.map((r) => r.path.slice(d.path.length) + ' ' + r.id + ' ' + r.mode).sort().join('\n');
    out.push(Object.assign({ id: crypto.createHash('sha1').update(text).digest('hex') }, d));
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

module.exports = { treeListing };

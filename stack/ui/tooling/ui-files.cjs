// ui-files.cjs — the two file-system helpers the platform layers' scripts share (stack/ui-web, stack/ui-react-native).
// Not a command: it is required, never run. Node core only.

'use strict';

const fs = require('fs');
const path = require('path');

// True when `abs` is the directory `dirAbs` or lies inside it.
function isInside(dirAbs, abs) {
  const rel = path.relative(dirAbs, abs);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

// Every file below a directory with the given extension, repo-root-relative with "/", in byte order.
function listFiles(root, relDir, ext) {
  const out = [];
  const visit = (rel) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, ...rel.split('/')), { withFileTypes: true }); } catch (_) { return; }
    for (const e of entries) {
      const child = rel === '.' ? e.name : `${rel}/${e.name}`;
      if (e.isDirectory()) visit(child);
      else if (e.isFile() && e.name.endsWith(ext)) out.push(child);
    }
  };
  visit(relDir);
  return out.sort((a, b) => (Buffer.compare(Buffer.from(a), Buffer.from(b))));
}

module.exports = { isInside, listFiles };

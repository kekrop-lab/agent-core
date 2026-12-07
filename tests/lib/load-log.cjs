// tests/lib/load-log.cjs — a preload (`node --require`) that appends the file name of every module the process loads whose name contains
// the text in $LOAD_LOG_MATCH to the file $LOAD_LOG, so a case can tell whether a script loaded a module. Node core only.

'use strict';

const fs = require('fs');
const Module = require('module');

const load = Module._load;
Module._load = function patched(request, parent, isMain) {
  const resolved = Module._resolveFilename(request, parent, isMain);
  if (process.env.LOAD_LOG && resolved.includes(process.env.LOAD_LOG_MATCH || '')) fs.appendFileSync(process.env.LOAD_LOG, `${resolved}\n`);
  return load.apply(this, arguments);
};

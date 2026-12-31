#!/usr/bin/env node
/*
 * neighbour-tracker-shim — stands between claude and the tracker server of the
 * session of `neighbour.cjs ask`. claude gives an MCP server its own
 * environment, which holds the `env` of the neighbour's settings; this starts
 * the server with the environment in the file named by its second argument and
 * with nothing of its own.
 *
 *   node neighbour-tracker-shim.cjs <server program> <environment file>
 *
 * stdin and stdout are the server's own. It ends when the server ends, with its
 * code; ending it ends the server (on Windows the job object Node puts a child
 * in does that, elsewhere the signal is passed on).
 *
 * Classified vendoring-engine, Task #1499 — started only as a part of
 * `neighbour.cjs ask`; no command and nothing to run by hand.
 */
'use strict';

const fs = require('fs');
const { spawn } = require('child_process');

const [program, envFile] = process.argv.slice(2);
if (!program || !envFile) throw new Error('neighbour-tracker-shim takes the server program and the environment file');

const child = spawn(process.execPath, [program], {
  env: JSON.parse(fs.readFileSync(envFile, 'utf8')), stdio: 'inherit', windowsHide: true,
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => child.kill(signal));
child.on('error', (e) => {
  process.stderr.write(`neighbour-tracker-shim: cannot start ${program}: ${e.message}\n`);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code === null ? 1 : code;
});

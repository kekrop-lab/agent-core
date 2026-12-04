// tests/lib/ui-assert.cjs — the assertion helper and the scratch-directory helpers shared by the Node case
// files of the stack/ui and stack/ui-web tests. Node core only. A case file calls check/eq as it goes and
// finish() last: a failure lists every failed case (label, expected, actual) and exits 1, a clean run prints
// one OK line.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const { reached } = require('./case-guard.cjs');
const { readText } = require('./read-text.cjs');

const failures = [];
let count = 0;
const scratch = [];

function check(label, ok, detail) {
  count++;
  if (!ok) failures.push(`FAIL [${label}]${detail === undefined ? '' : `: ${detail}`}`);
}

function eq(label, expected, actual) {
  count++;
  if (expected !== actual) failures.push(`FAIL [${label}]: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}

// A new empty scratch directory, removed by finish().
function tmp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`));
  scratch.push(d);
  return d;
}

// Writes text (or a Buffer) to <root>/<rel>, creating the directories.
function put(root, rel, content) {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  // An object is written as JSON, a string or a Buffer as it is.
  fs.writeFileSync(abs, typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content));
}

// Runs `node <script> <args>` and returns {status, stdout, stderr}.
function run(script, args, options) {
  const r = cp.spawnSync(process.execPath, [script, ...args], Object.assign({ encoding: 'utf8' }, options));
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

function finish(okLine) {
  for (const d of scratch) fs.rmSync(d, { recursive: true, force: true });
  if (failures.length > 0) {
    process.stderr.write(`${failures.length} case(s) failed:\n${failures.join('\n')}\n`);
    process.exit(1);
  }
  // The summary is reached: lift the SCR-15 guard before the OK line.
  reached();
  process.stdout.write(`OK: ${okLine} (${count} checks)\n`);
}

// Line-based pin test: the line ends of a job script are LF or CRLF depending on the checkout, the pin is the same.
function pinsPlaywright(text, version) {
  return text.split(/\r?\n/).includes(`PLAYWRIGHT_VERSION=${version}`);
}

module.exports = { check, eq, tmp, put, run, finish, reached, pinsPlaywright, readText };

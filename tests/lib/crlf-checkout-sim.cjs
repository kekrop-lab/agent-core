// tests/lib/crlf-checkout-sim.cjs — makes a Linux (or any) host behave like a Windows checkout with CRLF line endings
// for the test suite (Task #1231). Preloaded with `NODE_OPTIONS="--require tests/lib/crlf-checkout-sim.cjs"` and
// `CRLF_ROOT=<repository root>`: every STRING read (readFileSync with an encoding) of a file below CRLF_ROOT comes back
// with CRLF line ends, exactly as autocrlf would materialise it. Buffer reads and files outside the root (fixtures
// written to a temp directory) are untouched. A test that reads a repository file and matches a literal "\n" in it
// fails under this preload; the fix is to read through readText() of tests/lib/ui-assert.cjs, which normalises once.
//
// Usage: CRLF_ROOT="$PWD" NODE_OPTIONS="--require $PWD/tests/lib/crlf-checkout-sim.cjs" sh tests/<name>.test.sh

'use strict';

const fs = require('fs');
const path = require('path');

if (!process.env.CRLF_ROOT) throw new Error('crlf-checkout-sim: CRLF_ROOT must name the repository root');
const ROOT = path.resolve(process.env.CRLF_ROOT).toLowerCase();
const original = fs.readFileSync;

fs.readFileSync = function readFileSync(file) {
  const result = original.apply(this, arguments);
  if (typeof result !== 'string') return result;
  let abs;
  try { abs = path.resolve(typeof file === 'string' ? file : String(file)).toLowerCase(); } catch { return result; }
  // .git internals and installed packages are not a checkout's text files.
  if (!abs.startsWith(ROOT) || abs.includes(`${path.sep}.git${path.sep}`) || abs.includes('node_modules')) return result;
  return result.replace(/\r?\n/g, '\r\n');
};

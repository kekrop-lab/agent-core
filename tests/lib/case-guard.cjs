// tests/lib/case-guard.cjs — SCR-15: a Node case file counts as failed from its start and passes only once it
// reaches its own summary. Requiring this module arms the guard (a failing process.exitCode); the file calls
// reached() at its summary. Node exits with process.exitCode when nothing is left to run, so both a hang on a
// promise that never settles (nothing else holds the event loop) and an early natural exit end non-zero,
// where Node would otherwise exit 0 with the remaining checks silently never run.

'use strict';

// A distinct code, so reached() can tell an untouched guard from an exit code the file set itself.
const UNREACHED = 86;
process.exitCode = UNREACHED;

// Called at the summary. Clears only the guard's own code: a failure the file recorded in process.exitCode
// (or an explicit process.exit(1)) is never masked.
function reached() {
  if (process.exitCode === UNREACHED) process.exitCode = 0;
}

module.exports = { reached };

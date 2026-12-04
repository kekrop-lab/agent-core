// tests/lib/force-rerun-error.cjs — a `node --require` preload for the hook tests (TOOL-HOOKS-7): makes the guard's re-run
// under the master tokenizer reading throw, by replacing the `rerun` function a hook hands to
// shell-tokenize.cjs `nextReading(rerun, onError)`. It reaches the error path that no input can reach on purpose, to prove
// the error ends as it would on master for that guard (a deny on the PowerShell path of the commit guards, otherwise allow).
// Usage: node --require tests/lib/force-rerun-error.cjs tooling/hooks/<guard>.cjs < payload.json
'use strict';

const path = require('path');

const tokenizer = require(path.join(__dirname, '..', '..', 'tooling', 'hooks', 'shell-tokenize.cjs'));
const original = tokenizer.nextReading;
tokenizer.nextReading = (rerun, onError) => original(() => { throw new Error('forced error in the master re-run'); }, onError);

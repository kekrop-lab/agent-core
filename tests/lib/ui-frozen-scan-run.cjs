// tests/lib/ui-frozen-scan-run.cjs — one accessibility scan in a process of its own, so that a case can kill a run that hangs: the
// real driver with short limits of UI-LAY-15 and UI-LAY-18, which the command line has no option for. Used by
// tests/lib/ui-frozen-browser-cases.cjs as `node ui-frozen-scan-run.cjs <layer> <project root> <built Storybook> <limit of a call, ms>`.
// The findings go to standard output, the lines of the run to standard error, and the exit code is that of the scan.

'use strict';

const path = require('path');

const [layer, root, storybook, callMs] = process.argv.slice(2);
const repo = path.resolve(__dirname, '..', '..');
const name = layer === 'ui-web' ? 'ui-web-a11y' : 'ui-rn-a11y';
const gate = require(path.join(repo, 'stack', layer, 'tooling', `${name}.cjs`));
const core = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
const PROFILE = layer === 'ui-web'
  ? { name, rootAttr: 'data-ds', storyAttrs: { ds: 'data-ui-web-ds', state: 'data-ui-web-state' } }
  : { name, rootAttr: 'data-testid', storyAttrs: { ds: 'data-ui-rn-ds', state: 'data-ui-rn-state' } };

const options = { root, elements: path.join(root, 'elements.txt'), out: path.join(root, 'out'), storybook, routes: null, release: false, screenIds: null, workers: 2 };
gate.runScan(options, (o) => core.createDriver(PROFILE, Object.assign({ navigationTimeoutMs: 20000, markerTimeoutMs: 20000, callTimeoutMs: Number(callMs) }, o)))
  .then((result) => {
    const out = gate.renderScan(result);
    process.stdout.write(out.text);
    process.exitCode = out.status;
  })
  .catch((e) => { process.stderr.write(`${e.stack}\n`); process.exitCode = 3; });

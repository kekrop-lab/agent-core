// tests/lib/crlf-checkout-cases.cjs — the cases of tests/crlf-checkout.test.sh (Task #1231; facts UI-WEB-49, UI-RN-52, SCR-3).
// A Windows autocrlf checkout materialises text files with CRLF. This file loads tests/lib/crlf-checkout-sim.cjs, which makes
// every string read of a repository file come back CRLF on any host, and then checks the three places a CRLF checkout used to
// break, each through the one reader (readText) and the one pin helper (pinsPlaywright) the suite shares. Fast on purpose: the
// specific checks, never the full suites that hold them.
'use strict';

// No case reaches the host of the pipeline it runs in.
require('./closed-env.cjs');

const path = require('path');
const cp = require('child_process');
const fs = require('fs');

const REPO = path.resolve(__dirname, '..', '..');
// The simulation reads its root from the environment; set before it loads, so the case runs the same from any caller.
process.env.CRLF_ROOT = REPO;
require('./crlf-checkout-sim.cjs');
const { check, eq, tmp, finish, readText, pinsPlaywright } = require('./ui-assert.cjs');

const rawRead = (...p) => fs.readFileSync(path.join(REPO, ...p), 'utf8');

// The recorded Playwright version of a layer: the `| Playwright | x.y.z |` row of its README table.
function recorded(layer) {
  const m = /^\| Playwright \| ([^|]+?) \|$/m.exec(readText(path.join(REPO, 'stack', layer, 'README.md')));
  return m ? m[1] : null;
}

// ---- UI-WEB-49 and UI-RN-52: the job body pins the recorded Playwright version, on a CRLF checkout too ---------
for (const [fact, layer, job] of [['UI-WEB-49', 'ui-web', 'ui-web-screenshots-job.sh'], ['UI-RN-52', 'ui-react-native', 'ui-rn-screenshots-job.sh']]) {
  const raw = rawRead('stack', layer, 'tooling', job);
  check(`${fact} the simulation is on: the job body reads with CRLF line ends`, raw.includes('\r\n'));
  const version = recorded(layer);
  check(`${fact} the README table of ${layer} records a Playwright version`, version !== null && /^\d+\.\d+\.\d+$/.test(version), version);
  const body = readText(path.join(REPO, 'stack', layer, 'tooling', job));
  check(`${fact} the job body of ${layer} pins the recorded Playwright version on a CRLF checkout`, pinsPlaywright(body, version));
  check(`${fact} the pin helper finds the pin in the raw CRLF text as well`, pinsPlaywright(raw, version));
  check(`${fact} the raw CRLF text, matched by line with the old trailing-LF comparison, would not (the defect)`, !raw.includes(`PLAYWRIGHT_VERSION=${version}\n`));
  check(`${fact} another version is not the pin`, !pinsPlaywright(raw, '0.0.0'));
}

// ---- SCR-3: the seeded part of the AGENTS.md template is found in a CRLF template ----------------------------------
{
  const roles = path.join(REPO, 'tooling', 'layer-roles.cjs');
  const seeded = (file, env) => cp.spawnSync(process.execPath, [roles, 'seeded-agents-md', '--file', file], { encoding: 'utf8', env: Object.assign({}, process.env, env) });
  const dir = tmp('crlf-checkout');
  const lf = readText(path.join(REPO, 'core', 'templates', 'AGENTS.md'));
  const copy = path.join(dir, 'AGENTS-crlf.md');
  fs.writeFileSync(copy, lf.replace(/\n/g, '\r\n'));
  const expected = seeded(path.join(REPO, 'core', 'templates', 'AGENTS.md'), { NODE_OPTIONS: '' });
  const fromCopy = seeded(copy, { NODE_OPTIONS: '' });
  eq('SCR-3 a CRLF copy of the template is seeded (exit)', 0, fromCopy.status);
  eq('SCR-3 the seeded text of a CRLF copy is the one of the LF template', expected.stdout, fromCopy.stdout);
  check('SCR-3 the seeded text starts at the heading below the boundary', fromCopy.stdout.startsWith('# <project> Guidelines\n'), fromCopy.stdout.slice(0, 40));
  // The same command on the repository template under the simulation, as in a CRLF working tree.
  const simulated = seeded(path.join(REPO, 'core', 'templates', 'AGENTS.md'), { CRLF_ROOT: REPO, NODE_OPTIONS: `--require ${path.join(__dirname, 'crlf-checkout-sim.cjs')}` });
  eq('SCR-3 the repository template read as CRLF is seeded (exit)', 0, simulated.status);
  eq('SCR-3 and gives the same seeded text', expected.stdout, simulated.stdout);
}

finish('a CRLF checkout is read as LF: the job bodies pin the recorded Playwright version of both web layers and the AGENTS.md template is seeded');

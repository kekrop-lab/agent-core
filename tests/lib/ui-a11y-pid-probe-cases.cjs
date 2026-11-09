// tests/lib/ui-a11y-pid-probe-cases.cjs — the pid probe the web and React Native job cases use to prove that the started
// application is stopped (UI-WA-18, UI-RNA-16). A live process started by sh must read as alive through the probe and, once
// killed, as gone; a probe in the wrong pid namespace (Node's process.kill under MSYS) reads the live one as gone, which made
// "the started process is stopped" pass or fail by luck.

'use strict';

const { check, finish } = require('./ui-assert.cjs');
const probe = require('./pid-probe.cjs');

(async () => {
  const pid = probe.startBackground();
  check('UI-WA-18 UI-RNA-16 the pid probe sees a live process the shell started', Number.isInteger(pid) && probe.alive(pid), `pid ${pid}`);
  probe.kill(pid);
  check('UI-WA-18 UI-RNA-16 the pid probe sees that process gone once it is killed', await probe.dead(pid), `pid ${pid}`);
  check('UI-WA-18 UI-RNA-16 the pid probe reports a pid nobody holds as gone', probe.alive(99999999) === false);
  finish('the pid probe of the started-application checks: a live shell-started process is alive, a killed one is gone');
})().catch((e) => { process.stderr.write(`${e.stack}\n`); process.exit(1); });

// tests/lib/root-wait-hook.cjs — preloaded with `node -r` into a gate run by a test: writes to the file UI_ROOT_WAIT_LOG what each
// wait for the root of a story was handed as its bound (`rootWaitMs`, UI-WA-55), one line per wait, `none` when it was handed
// nothing and so takes its own. Without the variable it changes nothing. Used by tests/lib/ui-rn-story-wait-browser-cases.cjs.

'use strict';

const fs = require('fs');
const path = require('path');

const log = process.env.UI_ROOT_WAIT_LOG;
if (log) {
  const browser = require(path.join(__dirname, '..', '..', 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  const real = browser.waitForRoot;
  // The scan calls it through the exports of the module.
  browser.waitForRoot = (page, id, attribute, options) => {
    const handed = options && options.rootWaitMs !== undefined ? String(options.rootWaitMs) : 'none';
    fs.appendFileSync(log, `${handed}\n`);
    return real(page, id, attribute, options);
  };
}

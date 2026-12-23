// tests/lib/ui-a11y-topic-browser-cases.cjs — runs one case module of the accessibility gate for one layer: `<web|rn> <modal|shadow|frames|unscanned>`.
// Run by the tests/ui-{web,rn}-a11y-<topic>-browser.test.sh files. The shared helpers are tests/lib/ui-a11y-browser-harness.cjs.
//
// CI-only: without Playwright, its browser and @axe-core/playwright it prints a SKIP line and exits 0, unless the variable of
// the layer (UI_WEB_A11Y_REQUIRE_BROWSER / UI_RN_A11Y_REQUIRE_BROWSER, set by the CI job) is 1.

'use strict';

require('./ui-assert.cjs');
const { WEB, RN, browserCases } = require('./ui-a11y-browser-harness.cjs');

// [the cases, what a clean run says]
const TOPICS = {
  // UI-WA-60..65, UI-WA-75: the stories of a modal element and the dialog screens.
  modal: [(l) => require('./ui-a11y-modal-browser.cjs').modalCases(l.fx.repo, l.rootAttr), 'the modal stories and the dialog screens give their keyboard findings'],
  // UI-WA-77..80
  shadow: [(l) => require('./ui-a11y-shadow-browser.cjs').shadowCases(l.fx.repo, l.rootAttr), 'the keyboard walk goes through open shadow roots'],
  // UI-WA-81, UI-WA-82, UI-WA-89
  frames: [async (l) => {
    await require('./ui-a11y-frame-browser.cjs').frameCases(l.fx.repo, l.rootAttr);
    await require('./ui-a11y-lazy-frame-browser.cjs').lazyFrameCases(l.fx.repo, l.rootAttr);
  }, 'the keyboard walk goes through an iframe and scrolls to one it lands on'],
  // UI-WA-83..87
  unscanned: [(l) => require('./ui-a11y-unscanned-browser.cjs').unscannedCases(Object.assign({ repo: l.fx.repo }, l)), 'a frame left out of the axe scan is named, and a dialog that starts with a frame is checked'],
};

const [layerName, name] = process.argv.slice(2);
const l = { web: WEB, rn: RN }[layerName];
if (l === undefined || TOPICS[name] === undefined) {
  process.stderr.write(`usage: ui-a11y-topic-browser-cases.cjs <web|rn> <${Object.keys(TOPICS).join('|')}>\n`);
  process.exit(2);
}
browserCases(l, () => TOPICS[name][0](l), TOPICS[name][1]);

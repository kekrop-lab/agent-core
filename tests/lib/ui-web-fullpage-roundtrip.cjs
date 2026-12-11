// tests/lib/ui-web-fullpage-roundtrip.cjs — arms a Playwright module so that a `fullPage` capture first runs, deterministically, the
// round trip that Playwright's full-page capture makes: the window goes to 1x1 with a frame drawn there, goes back, and the shot follows
// at once. A CSS anchor-positioned element picks its position-try fallback at 1x1 and, after the way back, may keep it; whether the real
// capture leaves the element on that fallback is a race, so the oracle forces it here instead of leaning on CPU load. A capture that
// passes no `fullPage` option never takes the round trip.
//
// Two uses: `arm(playwright)` in the test process, and `node -r tests/lib/ui-web-fullpage-roundtrip.cjs <script>` for a script that
// launches its own browser (the --preload form arms the Playwright module the script will load). The count of round trips taken is in
// `arm(playwright).roundTrips()`.
//
// Node core only apart from Playwright.

'use strict';

function arm(playwright) {
  let taken = 0;
  const type = playwright.chromium;
  const launch = type.launch.bind(type);
  type.launch = async (...args) => {
    const browser = await launch(...args);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...a) => {
      const context = await newContext(...a);
      const newPage = context.newPage.bind(context);
      context.newPage = async (...b) => {
        const page = await newPage(...b);
        const screenshot = page.screenshot.bind(page);
        page.screenshot = async (options, ...rest) => {
          if (options && options.fullPage) {
            const size = page.viewportSize();
            await page.setViewportSize({ width: 1, height: 1 });
            // A frame is drawn at 1x1, so the layout of the anchored element is resolved there.
            await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
            await page.setViewportSize(size);
            taken++;
          }
          return screenshot(options, ...rest);
        };
        return page;
      };
      return context;
    };
    return browser;
  };
  return { roundTrips: () => taken };
}

// As a preload (`node -r`): arm the Playwright module the script will load, found the way the layer finds it.
if (require.main !== module && process.env.UI_WEB_ROUNDTRIP_PRELOAD === '1') {
  let playwright = null;
  for (const attempt of [() => require('playwright'), () => require(require.resolve('playwright', { paths: [process.cwd()] }))]) {
    try { playwright = attempt(); break; } catch (_) { /* try the next */ }
  }
  if (playwright !== null) arm(playwright);
}

module.exports = { arm };

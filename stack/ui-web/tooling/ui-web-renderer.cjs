// ui-web-renderer.cjs — the default renderer of ui-web-screenshots.cjs: the images of the samples and of
// the stories, taken in headless Chromium (facts UI-WEB-27, UI-WEB-28, UI-WEB-65). Not a command: it is required.
//
// A renderer is a module exporting `create({viewport, storybookDir})`, which returns (a promise of)
//   sample(file, id)   the PNG buffer of the first element tagged with the element ID in the HTML file at
//                      the absolute path `file`, or null when the page has no such element
//   story(storyId)     {ds, screen, state, png}: the `ds` and `state` parameters of the story (null when it has
//                      none), and the PNG buffer of the first element tagged with its `ds` (null when the
//                      page has none). A story with `screen`, `state` and no `ds` is {ds: null, screen, state, png: null}
//                      (read for UNDECLARED-STATE only, UI-WEB-126); any other story without both `ds` and `state` has
//                      `screen` null
//   storyParams(storyId)  {ds, screen, state}: the three story parameters of the story, each null when it has none;
//                      no root element is waited for and nothing is captured (the UI board finds the story of a
//                      state with it, UI-BRD-24)
//   close()
// `ui-web-screenshots.cjs compare --renderer <module>` replaces this module, which is how the comparison
// logic is run without a browser. The flag is for the layer's own tests only; no environment variable selects
// a renderer and the CI jobs never pass the flag.
//
// The story parameters reach the page through three attributes of <body>, data-ui-web-ds, data-ui-web-screen and
// data-ui-web-state, which the Storybook preview template (templates/storybook-preview.ts) sets for the story on
// screen (UI-WEB-123). story() reads the first and the last; storyParams() reads all three.

'use strict';

const { pathToFileURL } = require('url');
const browserLib = require('../../ui/tooling/ui-browser.cjs');

const { STORY_TIMEOUT_MS } = browserLib;

async function create({ viewport, storybookDir }) {
  const browser = await browserLib.launch();
  let server = null;
  try {
    const context = await browserLib.newContext(browser, viewport);
    const page = await context.newPage();
    // Opens the story page and returns once Storybook shows the story; a story that failed to render is a BrowserError.
    const show = async (storyId) => {
      if (server === null) server = await browserLib.serveStatic(storybookDir);
      await page.goto(`${server.url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`);
      // Storybook marks the body when the story is shown or when it failed to render.
      await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
      if ((await page.$('body.sb-show-errordisplay')) !== null) throw new browserLib.BrowserError(`the story ${storyId} failed to render`);
      await browserLib.settle(page, { hideToggle: true });
    };
    return {
      async sample(file, id) {
        await page.goto(pathToFileURL(file).href);
        await browserLib.settle(page, { hideToggle: true });
        return browserLib.shootRoot(page, id);
      },
      async storyParams(storyId) {
        // The same wait as story() for the page to be shown, and no wait for a root: the board only needs which entity and
        // state the story stands for, and a story whose root is absent is still that story (UI-BRD-34).
        try {
          await show(storyId);
        } catch (e) {
          if (e instanceof browserLib.BrowserError) throw e;
          const why = String(e.message).split('\n')[0];
          // Only the wait for Storybook's marker is a timeout of the renderer's bound; anything else is the page or the browser failing.
          throw new browserLib.BrowserError(e.name === 'TimeoutError'
            ? `the story ${storyId} shows neither its content nor an error within ${STORY_TIMEOUT_MS} ms: ${why}`
            : `the story ${storyId} cannot be shown: ${why}`);
        }
        return page.evaluate(() => ({
          ds: document.body.getAttribute('data-ui-web-ds'),
          screen: document.body.getAttribute('data-ui-web-screen'),
          state: document.body.getAttribute('data-ui-web-state'),
        }));
      },
      async story(storyId) {
        await show(storyId);
        const params = await page.evaluate(() => ({
          ds: document.body.getAttribute('data-ui-web-ds'),
          screen: document.body.getAttribute('data-ui-web-screen'),
          state: document.body.getAttribute('data-ui-web-state'),
        }));
        // A story with `ds` is an element story and its `screen` is ignored (UI-BRD-24); one with `screen` alone has no root to capture.
        if (!params.ds && params.screen && params.state) return { ds: null, screen: params.screen, state: params.state, png: null };
        if (!params.ds || !params.state) return { ds: null, screen: null, state: null, png: null };
        // A root that is still absent after the bound is NO-ROOT (png null), never a pass (UI-WEB-65).
        if ((await browserLib.waitForRoot(page, params.ds, undefined, { hideToggle: true })) === null) return { ds: params.ds, screen: null, state: params.state, png: null };
        return { ds: params.ds, screen: null, state: params.state, png: await browserLib.shootRoot(page, params.ds) };
      },
      async close() {
        if (server !== null) await server.close();
        await browser.close();
      },
    };
  } catch (e) {
    await browser.close();
    throw e;
  }
}

module.exports = { create };

// ui-web-renderer.cjs — the default renderer of ui-web-screenshots.cjs: the images of the samples and of
// the stories, taken in headless Chromium (facts UI-WEB-27, UI-WEB-28, UI-WEB-65). Not a command: it is required.
//
// A renderer is a module exporting `create({viewport, storybookDir})`, which returns (a promise of)
//   sample(file, id)   the PNG buffer of the first element tagged with the element ID in the HTML file at
//                      the absolute path `file`, or null when the page has no such element
//   story(storyId)     {ds, state, png}: the `ds` and `state` parameters of the story (null when it has
//                      none), and the PNG buffer of the first element tagged with its `ds` (null when the
//                      page has none)
//   close()
// `ui-web-screenshots.cjs compare --renderer <module>` replaces this module, which is how the comparison
// logic is run without a browser. The flag is for the layer's own tests only; no environment variable selects
// a renderer and the CI jobs never pass the flag.
//
// The story parameters reach the page through two attributes of <body>, data-ui-web-ds and
// data-ui-web-state, which the Storybook preview template (templates/storybook-preview.ts) sets for the
// story on screen.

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
    return {
      async sample(file, id) {
        await page.goto(pathToFileURL(file).href);
        await browserLib.settle(page, { hideToggle: true });
        return browserLib.shootRoot(page, id);
      },
      async story(storyId) {
        if (server === null) server = await browserLib.serveStatic(storybookDir);
        await page.goto(`${server.url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`);
        // Storybook marks the body when the story is shown or when it failed to render.
        await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
        if ((await page.$('body.sb-show-errordisplay')) !== null) throw new browserLib.BrowserError(`the story ${storyId} failed to render`);
        await browserLib.settle(page, { hideToggle: true });
        const params = await page.evaluate(() => ({
          ds: document.body.getAttribute('data-ui-web-ds'),
          state: document.body.getAttribute('data-ui-web-state'),
        }));
        if (!params.ds || !params.state) return { ds: null, state: null, png: null };
        // A root that is still absent after the bound is NO-ROOT (png null), never a pass (UI-WEB-65).
        if ((await browserLib.waitForRoot(page, params.ds, undefined, { hideToggle: true })) === null) return { ds: params.ds, state: params.state, png: null };
        return { ds: params.ds, state: params.state, png: await browserLib.shootRoot(page, params.ds) };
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

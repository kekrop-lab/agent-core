// ui-web-renderer.cjs — the default renderer of ui-web-screenshots.cjs: the images of the samples and of
// the stories, taken in headless Chromium (facts UI-WEB-27, UI-WEB-28, UI-WEB-65). Not a command: it is required.
//
// A renderer is a module exporting `create({viewport, storybookDir, workers})`, which returns (a promise of)
//   sample(file, id)   the PNG buffer of the first element tagged with the element ID (its box grown by SHOT_OUTSET_PX, UI-WEB-27) in the HTML file at
//                      the absolute path `file`, or null when the page has no such element
//   story(storyId)     {ds, screen, state, png}: the `ds` and `state` parameters of the story (null when it has
//                      none), and the PNG buffer of the first element tagged with its `ds` (null when the
//                      page has none). A story with `screen`, `state` and no `ds` is {ds: null, screen, state, png: null}
//                      (read for UNDECLARED-STATE only, UI-WEB-126); any other story without both `ds` and `state` has
//                      `screen` null
//   storyParams(storyId)  {ds, screen, state}: the three story parameters of the story, each null when it has none;
//                      the story is waited for until it has rendered (content in the story container Storybook mounts it into, because
//                      the render marker can come before the preview decorators ran); no `ds`-tagged root element is waited for, the page
//                      is not settled and nothing is captured (the UI board finds the story of a state with it, UI-BRD-24, UI-BRD-48)
//   close()
// `workers` (optional, default 1) is the most calls the renderer serves at once: each runs on a page of its own, in a browser context
// of its own, all of the one browser (UI-LAY-8, UI-LAY-10). The caller never has more calls in flight than that.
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

// UI-WEB-27: how far the captured region reaches past the root's box on every side, in CSS px. A constant of the layer, not a config
// key: a sample and a story use the same one, so their comparison stays symmetric. It holds a usual focus ring (outline width plus
// offset, or an outset shadow) that a crop to the box would cut away.
const SHOT_OUTSET_PX = 8;

async function create({ viewport, storybookDir, workers = 1 }) {
  const browser = await browserLib.launch();
  const server = browserLib.lazyServer(storybookDir);
  try {
    // A call takes a free page for its whole duration, so a story is opened one at a time on a page, as on the one page of the
    // serial renderer; with workers = 1 there is that one page.
    const pool = browserLib.pagePool(browser, viewport, workers);
    await pool.warm();
    // Opens the story page and returns once Storybook shows the story; a story that failed to render is a BrowserError.
    // `lookup` is the read of parameters only: nothing is captured, so the page is not settled (fonts, images, DOM quiet) and
    // the navigation is not held for the page's load event (UI-BRD-24, UI-BRD-34).
    const show = async (page, storyId, { lookup = false } = {}) => {
      const { url } = await server.get();
      await page.goto(`${url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`, lookup ? { waitUntil: 'domcontentloaded' } : undefined);
      // Storybook marks the body when the story is shown or when it failed to render.
      await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
      if ((await page.$('body.sb-show-errordisplay')) !== null) throw new browserLib.BrowserError(`the story ${storyId} failed to render`);
      // sb-show-main only says that Storybook started to mount the story: an asynchronous render has not necessarily run the preview
      // decorators yet, so the body attributes may still be missing. Content in the story container is the signal that this story
      // rendered; reading earlier gave a story with no parameters, i.e. a state shown as a mockup (UI-BRD-48). Not a settle: no fonts,
      // images or quiet DOM, and the same bound as the marker. #storybook-root is the container of Storybook 7+, #root the older one.
      if (lookup) {
        await page.waitForFunction(() => [document.getElementById('storybook-root'), document.getElementById('root')]
          .some((el) => el !== null && (el.childElementCount > 0 || el.textContent.trim() !== '')), undefined, { timeout: STORY_TIMEOUT_MS });
        return;
      }
      await browserLib.settle(page, { hideToggle: true });
    };
    return {
      sample: (file, id) => pool.use(async (page) => {
        await page.goto(pathToFileURL(file).href);
        await browserLib.settle(page, { hideToggle: true });
        return browserLib.shootRoot(page, id, undefined, SHOT_OUTSET_PX);
      }),
      storyParams: (storyId) => pool.use(async (page) => {
        // The same wait as story() for Storybook to show the story, then for the story to have rendered, and no settle and no wait for
        // the `ds`-tagged root: the board only needs which entity and state the story stands for, and a story whose root is absent is
        // still that story (UI-BRD-34). A story whose container stays empty is a BrowserError below, never a story with no parameters.
        // Each story is still its own navigation: Storybook has no surface to read a story's parameters inside the loaded
        // preview that is the same in every version the layer supports (the channel events and window.__STORYBOOK_PREVIEW__
        // are internal and differ between major versions; the story index carries none of our body attributes).
        try {
          await show(page, storyId, { lookup: true });
        } catch (e) {
          if (e instanceof browserLib.BrowserError) throw e;
          const why = String(e.message).split('\n')[0];
          // Only the waits for Storybook's marker and for the content of the story container are a timeout of the renderer's bound; anything else is the page or the browser failing.
          throw new browserLib.BrowserError(e.name === 'TimeoutError'
            ? `the story ${storyId} shows neither its content nor an error within ${STORY_TIMEOUT_MS} ms: ${why}`
            : `the story ${storyId} cannot be shown: ${why}`);
        }
        return page.evaluate(() => ({
          ds: document.body.getAttribute('data-ui-web-ds'),
          screen: document.body.getAttribute('data-ui-web-screen'),
          state: document.body.getAttribute('data-ui-web-state'),
        }));
      }),
      story: (storyId) => pool.use(async (page) => {
        await show(page, storyId);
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
        return { ds: params.ds, screen: null, state: params.state, png: await browserLib.shootRoot(page, params.ds, undefined, SHOT_OUTSET_PX) };
      }),
      async close() {
        await server.close();
        await browser.close();
      },
    };
  } catch (e) {
    await browser.close();
    throw e;
  }
}

module.exports = { create, SHOT_OUTSET_PX };

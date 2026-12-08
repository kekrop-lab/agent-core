// ui-rn-renderer.cjs — the default renderer of ui-rn-screenshots.cjs: the images of the samples and of the stories,
// taken in headless Chromium from the built Storybook, which renders React Native components through
// react-native-web (facts UI-RN-17, UI-RN-19). Not a command: it is required.
//
// A renderer is a module exporting `create({viewport, storybookDir, root, workers})`, which returns (a promise of)
//   sample(file, id)   the PNG buffer of the first element tagged with the element ID in the sample at the
//                      absolute path `file`, or null when the page has no such element
//   story(storyId)     {ds, state, png}: the `ds` and `state` parameters of the story (null when it has none),
//                      and the PNG buffer of the first element tagged with its `ds` (null when the page has none)
//   close()
// `workers` (optional, default 1) is the most calls the renderer serves at once, each on a page of its own in a browser context of its
// own, all of the one browser (UI-LAY-8, UI-RN-72); the caller never has more calls in flight than that.
// `ui-rn-screenshots.cjs compare --renderer <module>` replaces this module, which is how the comparison logic is
// run without a browser. The flag is for the layer's own tests only; no environment variable selects a renderer
// and the CI jobs never pass the flag.
//
// A sample is a `*.sample.tsx` component, which a browser cannot open by itself: ui-rn-samples.cjs writes
// `.ui-rn-samples/samples.stories.tsx`, one story per sample named after the sample's repository path, so the
// built Storybook renders it and this module finds it by that name. The tag a capture looks for is `data-testid`,
// the form a `testID` takes in react-native-web. The story parameters reach the page through two attributes of
// <body>, data-ui-rn-ds and data-ui-rn-state, which the Storybook preview template (templates/storybook-preview.ts)
// sets for the story on screen.

'use strict';

const fs = require('fs');
const path = require('path');
const browserLib = require('../../ui/tooling/ui-browser.cjs');

const { STORY_TIMEOUT_MS } = browserLib;
const TESTID = 'data-testid';
const SAMPLES_FILE = '.ui-rn-samples/samples.stories.tsx';

// The story id of the generated story that renders the sample at `rel` (a repository path), or null.
function sampleStoryId(storybookDir, rel) {
  const index = JSON.parse(fs.readFileSync(path.join(storybookDir, 'index.json'), 'utf8'));
  const entries = index && typeof index.entries === 'object' && index.entries !== null ? Object.values(index.entries) : [];
  const hit = entries.find((e) => e && e.type === 'story' && e.name === rel && typeof e.importPath === 'string' && e.importPath.replace(/^\.\//, '') === SAMPLES_FILE);
  return hit ? hit.id : null;
}

// `storyTimeoutMs` is the bound of the waits for the completed render and the quiet DOM of a story (UI-RN-74); a test passes a short one.
async function create({ viewport, storybookDir, root, workers = 1, storyTimeoutMs = STORY_TIMEOUT_MS }) {
  const browser = await browserLib.launch();
  const server = browserLib.lazyServer(storybookDir);
  try {
    // UI-LAY-8, UI-RN-72: up to `workers` calls at once, each on a page of its own in a browser context of its own; a call keeps its
    // page for its whole duration, so a story is opened one at a time on a page. With 1 it is the one page of the serial renderer.
    const pool = browserLib.pagePool(browser, viewport, workers);
    await pool.warm();
    const show = async (page, storyId) => {
      const { url } = await server.get();
      await page.goto(`${url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`);
      // Storybook marks the body when the story is shown or when it failed to render.
      await page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: STORY_TIMEOUT_MS });
      if ((await page.$('body.sb-show-errordisplay')) !== null) throw new browserLib.BrowserError(`the story ${storyId} failed to render`);
      // UI-RN-74: the wait for the story to have rendered and played, shared with the web layer and the a11y story scan (UI-WEB-302).
      await browserLib.waitForStoryRendered(page, storyId, { storyTimeoutMs });
      await browserLib.settle(page, { hideToggle: true });
    };
    return {
      sample(file, id) {
        const rel = path.relative(root, file).split(path.sep).join('/');
        const storyId = sampleStoryId(storybookDir, rel);
        if (storyId === null) return Promise.reject(new browserLib.BrowserError(`the built Storybook has no story for the sample ${rel}; run ui-rn-samples.cjs before the Storybook build`));
        return pool.use(async (page) => {
          await show(page, storyId);
          return browserLib.shootRoot(page, id, TESTID);
        });
      },
      story: (storyId) => pool.use(async (page) => {
        await show(page, storyId);
        const params = await page.evaluate(() => ({
          ds: document.body.getAttribute('data-ui-rn-ds'),
          state: document.body.getAttribute('data-ui-rn-state'),
        }));
        if (!params.ds || !params.state) return { ds: null, state: null, png: null };
        return { ds: params.ds, state: params.state, png: await browserLib.shootRoot(page, params.ds, TESTID) };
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

module.exports = { create, sampleStoryId, SAMPLES_FILE };

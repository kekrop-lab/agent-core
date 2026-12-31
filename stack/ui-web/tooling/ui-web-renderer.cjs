// ui-web-renderer.cjs — the default renderer of ui-web-screenshots.cjs: the images of the samples and of
// the stories, taken in headless Chromium (facts UI-WEB-27, UI-WEB-28, UI-WEB-65). Not a command: it is required.
//
// A renderer is a module exporting `create({viewport, storybookDir, workers})`, which returns (a promise of)
//   sample(file, id, {shotOutset})  the PNG buffer of the first element tagged with the element ID (its extent, UI-WEB-295, grown by SHOT_OUTSET_PX and
//                      by `shotOutset`, {top,right,bottom,left} in CSS px, UI-WEB-27, UI-WEB-296) in the HTML file at the absolute path `file`, or
//                      null when the page has no such element
//   story(storyId)     {ds, screen, state, png, geometry}: the `ds` and `state` parameters of the story (null when it has
//                      none), and the PNG buffer of the first element tagged with its `ds` (null when the
//                      page has none). A story with `screen`, `state` and no `ds` is {ds: null, screen, state, png: null}
//                      (read for UNDECLARED-STATE only, UI-WEB-126); any other story without both `ds` and `state` has
//                      `screen` null. `geometry` is the snapshot of the page that the geometry rules judge (ui-web-geometry.cjs, UI-WEB-275),
//                      read from the settled page the story was captured on, for a story that is judged; null for a story with no root
//                      (NO-ROOT) and for a story that is no state story
//   storyParams(storyId, {geometry})  {ds, screen, state}: the three story parameters of the story, each null when it has none;
//                      the story is waited for until it has rendered (content in the story container Storybook mounts it into, because
//                      the render marker can come before the preview decorators ran); no `ds`-tagged root element is waited for, the page
//                      is not settled and nothing is captured (the UI board finds the story of a state with it when the one call is unavailable,
//                      UI-BRD-24, UI-BRD-48). With
//                      `geometry: true` (the release run, for a story it has not rendered otherwise, UI-WEB-275) a story that is a state story
//                      is also settled, as story() settles it, and the result carries its `geometry`: one navigation, never a second render
//   allStoryParams(storyIds)  {<story id>: {ds, screen, state}}: the three story parameters of every story, each null when it has none, read in
//                      ONE call to the preview of Storybook on one page and opening no story (UI-WEB-292). It throws when the preview has no
//                      such call or the call fails, or when it gives nothing for one of the ids; the engine and the UI board (UI-BRD-24) then
//                      open every story (UI-WEB-293)
//   screenStory(storyId, width)  {ds, screen, state, png, geometry}: the story of a screen or a layout state (UI-WEB-282) rendered in a window
//                      `width` CSS px wide and as high as the viewport: `png` is the whole page, `geometry` the snapshot of the settled page;
//                      both null for a story that is no such state story
//   sampleSnapshot(file, width)  the geometry snapshot (ui-web-geometry.cjs) of the HTML file at the absolute path `file`, alone in a window `width` CSS px
//                      wide and as high as the viewport, settled as a sample is (UI-WEB-306). It throws an error with `reason: 'unreadable'` when the file
//                      cannot be loaded; any other failure is an error with no reason
//   close()
// Every call takes an optional `report`, an object in its last argument ({shotOutset, report}, {geometry, report}, or the argument after the
// width), which the call fills when it succeeds (UI-WEB-644): `files` the absolute paths the page loaded from the file system, `outside` the
// addresses it asked for beyond those, the built Storybook and `data:`, and `unsettled` whether the settle gave up on a picture.
// `shotOutsetOf(ds, state)` (optional, create's argument) gives the `shotOutset` of a story once its `ds` and `state` are read (UI-WEB-296).
// `openInTime` (optional, create's argument; the screenshot compare sets it, the board does not) makes a navigation or a marker wait that
// runs into its limit throw ui-open.cjs's NotOpenedError with the `storyId`, and the page of that call is closed and not used again
// (UI-LAY-15, UI-WEB-685). A sample is a file and is not under this rule.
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

const { pathToFileURL, fileURLToPath } = require('url');
const browserLib = require('../../ui/tooling/ui-browser.cjs');
const opening = require('../../ui/tooling/ui-open.cjs');
const { snapshotInPage } = require('./ui-web-geometry.cjs');

const { STORY_TIMEOUT_MS } = browserLib;
// UI-WEB-297: how long the one call waits for the preview object after the load event of the preview page. A fixed constant of the layer, no
// config key: a build whose preview has no object (an unsupported version, a custom preview) falls back at once instead of after STORY_TIMEOUT_MS.
const PREVIEW_OBJECT_MS = 5000;

// UI-WEB-27: how far the captured region reaches past the root's extent (UI-WEB-295) on every side, in CSS px. A constant of the layer, not a config
// key: a sample and a story use the same one, so their comparison stays symmetric. It holds a usual focus ring (outline width plus
// offset, or an outset shadow) that a crop to the box would cut away.
const SHOT_OUTSET_PX = 8;

const NO_OUTSET = { top: 0, right: 0, bottom: 0, left: 0 };

// `storyTimeoutMs` is the bound of the waits for the completed render and the quiet DOM (UI-WEB-302); a test passes a short one.
// `navigationTimeoutMs` and `markerTimeoutMs` are the limits of UI-LAY-15, the fixed ones unless a test passes short ones.
async function create({ viewport, storybookDir, workers = 1, shotOutsetOf = () => NO_OUTSET, storyTimeoutMs = STORY_TIMEOUT_MS, openInTime = false, navigationTimeoutMs = opening.NAVIGATION_TIMEOUT_MS, markerTimeoutMs = STORY_TIMEOUT_MS, callTimeoutMs = opening.CALL_TIMEOUT_MS }) {
  const browser = await browserLib.launch();
  const server = browserLib.lazyServer(storybookDir);
  try {
    // A call takes a free page for its whole duration, so a story is opened one at a time on a page, as on the one page of the
    // serial renderer; with workers = 1 there is that one page.
    // UI-LAY-18: the limit of a call is that of `compare`; the board (UI-BRD) keeps its behaviour.
    const pool = browserLib.pagePool(browser, viewport, workers, undefined, openInTime ? callTimeoutMs : undefined);
    await pool.warm();
    // What the page of one call asks for, read into `report` (UI-WEB-644). Without one nothing is watched.
    const retire = (storyId) => (openInTime ? opening.retireHung('ui-web-screenshots', storyId) : undefined);
    // `storyId` names the story of a call, for the finding line of one whose page froze; a sample of the web has none.
    const use = (report, fn, storyId) => pool.use(async (page) => {
      if (!report) return fn(page);
      const asked = [];
      const watch = (request) => asked.push(request.url());
      page.on('request', watch);
      try {
        const result = await fn(page);
        report.unsettled = await page.evaluate(() => Boolean(window.__uiImagesGivenUp && window.__uiImagesGivenUp.size > 0));
        const own = [...origins];
        report.files = [...new Set(asked.filter((u) => u.startsWith('file:')).map((u) => fileURLToPath(u.split('#')[0].split('?')[0])))];
        report.outside = asked.filter((u) => !/^(?:file|data|blob|about):/.test(u) && !own.some((o) => u.startsWith(`${o}/`)));
        return result;
      } finally {
        page.off('request', watch);
      }
    }, retire(storyId)).catch((e) => {
      if (e instanceof opening.FrozenError && storyId !== undefined) e.storyId = storyId;
      throw e;
    });
    // The load of a sample, which never ends when its own script does not return (UI-LAY-18).
    const open = (page, file) => {
      const url = pathToFileURL(file).href;
      return openInTime ? opening.loaded(page.goto(url, { timeout: callTimeoutMs }), page) : page.goto(url);
    };
    // The addresses the built Storybook was served from.
    const origins = new Set();
    // Opens the story page and returns once Storybook shows the story; a story that failed to render is a BrowserError.
    // `lookup` is the read of parameters only: nothing is captured, so the page is not settled (fonts, images, DOM quiet) and
    // the navigation is not held for the page's load event (UI-BRD-24, UI-BRD-34).
    const show = async (page, storyId, { lookup = false } = {}) => {
      const { url } = await server.get();
      origins.add(url);
      const opened = (promise) => (openInTime ? opening.reachedStory(promise, storyId) : promise);
      await opened(page.goto(`${url}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`,
        { ...(lookup ? { waitUntil: 'domcontentloaded' } : {}), ...(openInTime ? { timeout: navigationTimeoutMs } : {}) }));
      // Storybook marks the body when the story is shown or when it failed to render.
      await opened(page.waitForSelector('body.sb-show-main, body.sb-show-errordisplay', { state: 'attached', timeout: openInTime ? markerTimeoutMs : STORY_TIMEOUT_MS }));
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
      // The capture path (UI-WEB-302): the wait shared with the other renderers and the a11y story scan, then the settle of UI-WEB-28.
      const { rootWaitMs } = await browserLib.waitForStoryRendered(page, storyId, { storyTimeoutMs });
      await browserLib.settle(page, { hideToggle: true });
      return { rootWaitMs };
    };
    return {
      sample: (file, id, { shotOutset = NO_OUTSET, report } = {}) => use(report, async (page) => {
        await open(page, file);
        await browserLib.settle(page, { hideToggle: true });
        return browserLib.shootRoot(page, id, undefined, SHOT_OUTSET_PX, { extent: true, extra: shotOutset, settle: { hideToggle: true } });
      }),
      // UI-WEB-306: the sample as a page of its own in a window of the width given, for the SAMPLE-DRIFT judgement. The page goes back to the viewport
      // before the call ends, because the pool hands it to the next call.
      sampleSnapshot: (file, width, { report } = {}) => use(report, async (page) => {
        await page.setViewportSize({ width, height: viewport.height });
        try {
          try {
            await open(page, file);
          } catch (e) {
            if (e instanceof opening.FrozenError) throw e;
            const failure = new browserLib.BrowserError(`the sample ${file} cannot be loaded: ${String(e.message).split('\n')[0]}`);
            failure.reason = 'unreadable';
            throw failure;
          }
          await browserLib.settle(page, { hideToggle: true });
          return await page.evaluate(snapshotInPage);
        } finally {
          await page.setViewportSize({ width: viewport.width, height: viewport.height });
        }
      }),
      storyParams: (storyId, { geometry = false, report } = {}) => use(report, async (page) => {
        // The same wait as story() for Storybook to show the story, then for the story to have rendered, and no settle and no wait for
        // the `ds`-tagged root: the board only needs which entity and state the story stands for, and a story whose root is absent is
        // still that story (UI-BRD-34). A story whose container stays empty is a BrowserError below, never a story with no parameters.
        // Each story here is its own navigation: this is the slow lookup that the engine falls back to when allStoryParams fails or the
        // preview has no such call (UI-WEB-293); the story index carries none of our body attributes.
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
        const params = await page.evaluate(() => ({
          ds: document.body.getAttribute('data-ui-web-ds'),
          screen: document.body.getAttribute('data-ui-web-screen'),
          state: document.body.getAttribute('data-ui-web-state'),
        }));
        if (!geometry) return params;
        // UI-WEB-275: the page of a state story is judged by the geometry rules, so it is settled here as story() settles it; any other
        // story, and one whose root is absent, has no geometry.
        let snapshot = null;
        if (params.state) {
          if (params.ds) {
            if ((await browserLib.waitForRoot(page, params.ds, undefined, { hideToggle: true })) !== null) snapshot = await page.evaluate(snapshotInPage);
          } else if (params.screen) {
            await browserLib.settle(page, { hideToggle: true });
            snapshot = await page.evaluate(snapshotInPage);
          }
        }
        return { ...params, geometry: snapshot };
      }, storyId),
      // UI-WEB-292: the parameters of all stories from the preview's own store, on one page and with no story opened. `extract` loads the story
      // files of the build and returns the prepared stories, so the parameters are the merged ones (the preview's, the file's and the
      // story's) that the preview decorator sees: a `screen` that a file takes from a default or from an imported object is read as the
      // decorator reads it. The decorator's rule is repeated below, because the body attributes exist only for a story on screen.
      allStoryParams: (storyIds) => pool.use(async (page) => {
        const { url } = await server.get();
        // The bound of the object is counted from the load event (UI-WEB-297), so the page is waited for to load first.
        const preview = `${url}/iframe.html?viewMode=story`;
        // UI-WEB-692: with no answer it is a failed call, whose page is closed and not used again (the pool retires it).
        await (openInTime ? opening.loaded(page.goto(preview, { waitUntil: 'load', timeout: callTimeoutMs }), page) : page.goto(preview, { waitUntil: 'load' }));
        try {
          // The preview object of Storybook 10 exists from the start of its bundle and offers `extract` as a method; its store is
          // initialised a moment later, and `extract` before that is an error of the preview. A preview with no object is known after
          // PREVIEW_OBJECT_MS (UI-WEB-297), one with no `extract` at once; once the object exists the waits that remain keep the bound
          // of one story, so a slow store is not cut short, and one that never initialises ends at that bound.
          try {
            await page.waitForFunction(() => typeof window.__STORYBOOK_PREVIEW__ === 'object' && window.__STORYBOOK_PREVIEW__ !== null, undefined, { timeout: PREVIEW_OBJECT_MS });
          } catch (e) {
            if (e.name === 'TimeoutError') throw new browserLib.BrowserError(`the preview of Storybook has no object window.__STORYBOOK_PREVIEW__ within ${PREVIEW_OBJECT_MS} ms after the load of its page`);
            throw e;
          }
          if (!(await page.evaluate(() => typeof window.__STORYBOOK_PREVIEW__.extract === 'function'))) throw new browserLib.BrowserError('the preview of Storybook has no extract call');
          await page.waitForFunction(() => !!window.__STORYBOOK_PREVIEW__.storyStoreValue, undefined, { timeout: STORY_TIMEOUT_MS });
        } catch (e) {
          if (e instanceof browserLib.BrowserError) throw e;
          if (e.name === 'TimeoutError') throw new browserLib.BrowserError(`the preview of Storybook is not ready to give the stories within ${STORY_TIMEOUT_MS} ms`);
          throw new browserLib.BrowserError(`the preview of Storybook cannot be read: ${String(e.message).split('\n')[0]}`);
        }
        try {
          // No timeout of its own: loading the story files of a large build is one wait, and a hung page ends the run with the job's own limit.
          return await page.evaluate(async (ids) => {
            // includeDocsOnly: a story whose parameters say docsOnly is still a story of the index.
            const stories = await window.__STORYBOOK_PREVIEW__.extract({ includeDocsOnly: true });
            const text = (v) => (typeof v === 'string' ? v : null);
            const all = {};
            for (const id of ids) {
              const story = stories[id];
              if (!story || typeof story.parameters !== 'object' || story.parameters === null) throw new Error(`extract gave no parameters for the story ${id}`);
              const { ds, screen, state } = story.parameters;
              // The decorator of templates/storybook-preview.ts: `state` means something only with a `ds` or a `screen`, and an array of
              // names (a combination, with `ds`) is the names joined by a comma.
              const combination = typeof ds === 'string' && Array.isArray(state) && state.length > 0 && state.every((n) => typeof n === 'string');
              all[id] = { ds: text(ds), screen: text(screen), state: typeof ds === 'string' || typeof screen === 'string' ? (combination ? state.join(',') : text(state)) : null };
            }
            return all;
          }, storyIds);
        } catch (e) {
          throw new browserLib.BrowserError(`the call to the preview of Storybook failed: ${String(e.message).split('\n')[0]}`);
        }
      }, retire()),
      // UI-WEB-282: a state story of a screen or a layout in a window of the given width (the height is that of the viewport): the story is
      // settled, its geometry read and the whole page shot, from the top to the end of the document. The page goes back to the viewport
      // before the call ends, because the pool hands it to the next call. A story that is no state story of a screen has no image.
      screenStory: (storyId, width, { report } = {}) => use(report, async (page) => {
        await page.setViewportSize({ width, height: viewport.height });
        let notOpened = false;
        try {
          await show(page, storyId);
          const params = await page.evaluate(() => ({
            ds: document.body.getAttribute('data-ui-web-ds'),
            screen: document.body.getAttribute('data-ui-web-screen'),
            state: document.body.getAttribute('data-ui-web-state'),
          }));
          if (params.ds || !params.screen || !params.state) return { ...params, png: null, geometry: null };
          const geometry = await page.evaluate(snapshotInPage);
          const png = await browserLib.shootPage(page, { settleOptions: { hideToggle: true } });
          return { ...params, png, geometry };
        } catch (e) {
          notOpened = e instanceof opening.NotOpenedError;
          throw e;
        } finally {
          // UI-LAY-15: a page that did not open is closed, not reused. Its main thread may be busy, and setViewportSize waits for it.
          if (!notOpened) await page.setViewportSize({ width: viewport.width, height: viewport.height });
        }
      }, storyId),
      story: (storyId, { report } = {}) => use(report, async (page) => {
        const { rootWaitMs } = await show(page, storyId);
        const params = await page.evaluate(() => ({
          ds: document.body.getAttribute('data-ui-web-ds'),
          screen: document.body.getAttribute('data-ui-web-screen'),
          state: document.body.getAttribute('data-ui-web-state'),
        }));
        // A story with `ds` is an element story and its `screen` is ignored (UI-BRD-24); one with `screen` alone has no root to capture.
        if (!params.ds && params.screen && params.state) return { ds: null, screen: params.screen, state: params.state, png: null, geometry: await page.evaluate(snapshotInPage) };
        if (!params.ds || !params.state) return { ds: null, screen: null, state: null, png: null, geometry: null };
        // A root that is still absent after the bound is NO-ROOT (png null), never a pass (UI-WEB-65).
        if ((await browserLib.waitForRoot(page, params.ds, undefined, { hideToggle: true, rootWaitMs })) === null) return { ds: params.ds, screen: null, state: params.state, png: null, geometry: null };
        const geometry = await page.evaluate(snapshotInPage);
        return { ds: params.ds, screen: null, state: params.state, png: await browserLib.shootRoot(page, params.ds, undefined, SHOT_OUTSET_PX, { extent: true, extra: shotOutsetOf(params.ds, params.state), settle: { hideToggle: true } }), geometry };
      }, storyId),
      async close() {
        await server.close();
        // The board, which does not switch the rule on, closes as before.
        if (openInTime) await opening.closeBrowser(browser);
        else await browser.close();
      },
    };
  } catch (e) {
    await browser.close();
    throw e;
  }
}

module.exports = { create, SHOT_OUTSET_PX };

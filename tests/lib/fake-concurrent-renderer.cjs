// tests/lib/fake-concurrent-renderer.cjs — a renderer for the screenshot compare of the web and the React Native layer that needs no
// browser and completes out of order (the shape is documented in stack/ui-web/tooling/ui-web-renderer.cjs). It wraps the fake of
// tests/lib/fake-renderer.cjs, so the images are the same, and adds what the tests of UI_RENDER_WORKERS need (UI-LAY-8, UI-LAY-10):
//   - every call takes a time before it answers, 12 ms times a number that falls with the order of the calls, so the later calls of a
//     run answer first;
//   - the most calls in flight at once, and the count of calls, are written when the renderer closes, as one line
//     `max <most in flight> calls <count> workers <the workers the engine asked for>` appended to $UI_FAKE_CONCURRENT_LOG;
//   - $UI_FAKE_FAIL is a JSON object `{"<call>": <ms>}`: that call, named `sample <ID> <file name>` or `story <story id>` or
//     `params <story id>`, fails with a BrowserError after the given milliseconds instead of its time above;
//   - $UI_FAKE_ATTRIBUTE is the tag the element is found by: `data-ds` (default) or `testID`.

'use strict';

const fs = require('fs');
const path = require('path');
const { BrowserError } = require('../../stack/ui/tooling/ui-browser.cjs');
const { build } = require('./fake-renderer.cjs');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function create(options) {
  const inner = build(process.env.UI_FAKE_ATTRIBUTE || 'data-ds')(options);
  const fail = process.env.UI_FAKE_FAIL ? JSON.parse(process.env.UI_FAKE_FAIL) : {};
  let live = 0;
  let max = 0;
  let calls = 0;
  const call = async (name, fn) => {
    const n = calls++;
    live++;
    max = Math.max(max, live);
    try {
      if (Object.prototype.hasOwnProperty.call(fail, name)) {
        await pause(fail[name]);
        throw new BrowserError(`the call ${name} failed`);
      }
      await pause(12 * (6 - (n % 6)));
      return fn();
    } finally {
      live--;
    }
  };
  return {
    sample: (file, id) => call(`sample ${id} ${path.basename(file)}`, () => inner.sample(file, id)),
    story: (storyId, more) => call(`story ${storyId}`, () => inner.story(storyId, more)),
    screenStory: (storyId, width) => call(`screenStory ${storyId} ${width}`, () => inner.screenStory(storyId, width)),
    forget: (ids) => inner.forget(ids),
    storyParams: (storyId, options) => call(`params ${storyId}`, () => inner.storyParams(storyId, options)),
    async close() {
      if (process.env.UI_FAKE_CONCURRENT_LOG) fs.appendFileSync(process.env.UI_FAKE_CONCURRENT_LOG, `max ${max} calls ${calls} workers ${options.workers}\n`);
      inner.close();
    },
  };
}

module.exports = { create };

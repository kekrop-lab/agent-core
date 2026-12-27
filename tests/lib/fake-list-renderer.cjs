// tests/lib/fake-list-renderer.cjs — a renderer for the screenshot compare that shows what the list of render jobs does (facts UI-WEB-671 to
// UI-WEB-673; the cases are tests/lib/ui-render-list-cases.cjs). It wraps the fake of tests/lib/fake-renderer.cjs, so the images are the same:
//   - every call takes a time before it answers, a number of ms that depends only on $UI_LIST_SEED and the name of the call, or
//     $UI_LIST_DELAY ms for every call; calls are named as in tests/lib/fake-concurrent-renderer.cjs;
//   - $UI_LIST_FAIL is a JSON object `{"<call>": <ms>}`: that call fails with a BrowserError after the given milliseconds;
//   - with $UI_LIST_MEMORY set, the pictures still reachable are counted (a WeakRef each, after a garbage collection) before every answer;
//   - when the renderer closes, one JSON line goes to $UI_LIST_LOG: `calls` (every name in start order), `max` (the most calls in flight),
//     `stories` (the most story calls in flight) and `held` (the most pictures reachable at once) and `tracked` (the pictures counted).

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { BrowserError } = require('../../stack/ui/tooling/ui-browser.cjs');
const { build } = require('./fake-renderer.cjs');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function collector() {
  require('v8').setFlagsFromString('--expose-gc');
  return require('vm').runInNewContext('gc');
}

function create(options) {
  const inner = build(process.env.UI_LIST_ATTRIBUTE || 'data-ds')(options);
  const fail = process.env.UI_LIST_FAIL ? JSON.parse(process.env.UI_LIST_FAIL) : {};
  const gc = process.env.UI_LIST_MEMORY ? collector() : null;
  const seed = process.env.UI_LIST_SEED || '0';
  const delay = (name) => (process.env.UI_LIST_DELAY ? Number(process.env.UI_LIST_DELAY) : crypto.createHash('sha256').update(`${seed} ${name}`).digest()[0] % 24);
  const log = { calls: [], max: 0, stories: 0, held: 0, tracked: 0 };
  let live = 0;
  let stories = 0;
  let pictures = [];
  const track = (value) => {
    const picture = Buffer.isBuffer(value) ? value : value && Buffer.isBuffer(value.png) ? value.png : null;
    if (gc !== null && picture !== null) {
      pictures.push(new WeakRef(picture));
      log.tracked++;
    }
    return value;
  };
  const call = async (name, fn) => {
    log.calls.push(name);
    const story = name.startsWith('story ');
    live++;
    if (story) stories++;
    log.max = Math.max(log.max, live);
    log.stories = Math.max(log.stories, stories);
    try {
      if (Object.prototype.hasOwnProperty.call(fail, name)) {
        await pause(fail[name]);
        throw new BrowserError(`the call ${name} failed`);
      }
      await pause(delay(name));
      if (gc !== null) {
        gc();
        pictures = pictures.filter((ref) => ref.deref() !== undefined);
        log.held = Math.max(log.held, pictures.length);
        // A WeakRef read keeps its target until the running job ends.
        await pause(0);
      }
      return track(fn());
    } finally {
      live--;
      if (story) stories--;
    }
  };
  return {
    sample: (file, id) => call(`sample ${id} ${path.basename(file)}`, () => inner.sample(file, id)),
    story: (storyId) => call(`story ${storyId}`, () => inner.story(storyId)),
    storyParams: (storyId, o) => call(`params ${storyId}`, () => inner.storyParams(storyId, o)),
    screenStory: (storyId, width) => call(`screen ${storyId} ${width}`, () => inner.screenStory(storyId, width)),
    sampleSnapshot: (file, width) => call(`snapshot ${path.basename(file)} ${width}`, () => inner.sampleSnapshot(file, width)),
    async close() {
      if (process.env.UI_LIST_LOG) fs.appendFileSync(process.env.UI_LIST_LOG, `${JSON.stringify(log)}\n`);
      inner.close();
    },
  };
}

module.exports = { create };

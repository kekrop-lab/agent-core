// tests/lib/fake-renderer.cjs — a renderer for ui-web-screenshots.cjs that needs no browser (the shape is
// documented in stack/ui-web/tooling/ui-web-renderer.cjs). Used by tests/lib/ui-web-screenshots-cases.cjs
// through `--renderer`, and by tests/lib/ui-web-ci-cases.cjs, whose fixture's copy of the default renderer
// module re-exports this one (the CI jobs never pass the flag).
//
// A sample is an HTML file; the element is the first tag carrying `data-ds="<ID>"` or `data-ds="<ID>@<n>"`,
// and its look is the attribute `data-fake="r,g,b"` (a solid 4x4 image of that colour). A story is the file
// `<storybook dir>/<story id>.story.json` with `{ds, screen?, state, color}`: `ds` null makes it a story without
// element parameters (`screen` and `state` then make a screen story, UI-WEB-127), `color` null a page without the tagged element. When UI_WEB_FAKE_LOG is set the viewport
// and every call are appended to that file.

'use strict';

const fs = require('fs');
const path = require('path');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');
const { ZERO_SIZE_ROOT } = require('../../stack/ui/tooling/ui-browser.cjs');

// The colour `zero` is a root of zero size that cannot be captured (UI-WEB-570).
function solid(color) {
  if (color === 'zero') return ZERO_SIZE_ROOT;
  const [r, g, b] = color.split(',').map(Number);
  const rgba = Buffer.alloc(4 * 4 * 4);
  for (let i = 0; i < 16; i++) rgba.set([r, g, b, 255], i * 4);
  return encodeRgba(4, 4, rgba);
}

function log(line) {
  if (process.env.UI_WEB_FAKE_LOG) fs.appendFileSync(process.env.UI_WEB_FAKE_LOG, `${line}\n`);
}

// The snapshot of the page of a story for the geometry rules (UI-WEB-275): the `geometry` field of the story file as it is, null when
// there is none or when the story has a `ds` and no root (`color` null, NO-ROOT).
const geometryOf = (data) => (data.geometry && !(data.ds && data.color === null) ? data.geometry : null);

// `attribute` is the tag the element is found by: data-ds for the web layer, testID for the React Native layer.
const build = (attribute) => ({ viewport, storybookDir }) => {
  log(`viewport ${viewport.width}x${viewport.height}`);
  const renderer = {
    sample(file, id) {
      log(`sample ${path.basename(file)} ${id}`);
      const html = fs.readFileSync(file, 'utf8');
      const tag = [...html.matchAll(new RegExp(`<[^>]*\\b${attribute}="([^"]*)"[^>]*>`, 'g'))].find((m) => m[1].trim() === id || m[1].trim().startsWith(`${id}@`));
      if (!tag) return null;
      const color = /\bdata-fake="([^"]*)"/.exec(tag[0]);
      return solid(color ? color[1] : '0,0,0');
    },
    story(storyId) {
      log(`story ${storyId}`);
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      return { ds: data.ds, screen: data.screen || null, state: data.state, png: data.color === null ? null : solid(data.color), geometry: geometryOf(data) };
    },
    // A state story of a screen or a layout at a window width: the image is the solid colour of `screenColors[<width>]` of the
    // story file, else of `color`; no colour is a story that gives no page. The call is logged with its width.
    screenStory(storyId, width) {
      log(`screenStory ${storyId} ${width}`);
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      const color = (data.screenColors && data.screenColors[String(width)]) || data.color;
      if (data.ds || !data.screen || !data.state || !color) return { ds: data.ds || null, screen: data.screen || null, state: data.state || null, png: null, geometry: null };
      // A story with `fail` is one that does not render: the call throws (UI-WEB-316), with the text of `fail` as the message when it is a string; `failAt[<width>]` does so at that width only. `geometryAt[<width>]` is the snapshot at that width, else `geometry`.
      const failure = (data.failAt && data.failAt[String(width)]) || data.fail;
      if (failure) throw new Error(typeof failure === 'string' ? failure : `the story ${storyId} failed to render`);
      return { ds: null, screen: data.screen, state: data.state, png: solid(color), geometry: (data.geometryAt && data.geometryAt[String(width)]) || data.geometry || null };
    },
    // The snapshot of a sample alone in a window `width` wide (UI-WEB-306): the JSON of the comment `<!--drift {...}-->` of the file, an error with the
    // reason `unreadable` for a file with the comment `<!--unreadable-->`, an error with the message of a comment `<!--fails "<json string>"-->`, any other error for a file with neither. The call is logged with its width.
    sampleSnapshot(file, width) {
      log(`sampleSnapshot ${path.basename(file)} ${width}`);
      const html = fs.readFileSync(file, 'utf8');
      if (html.includes('<!--unreadable-->')) throw Object.assign(new Error('the sample cannot be loaded'), { reason: 'unreadable' });
      const found = /<!--drift (.*?)-->/s.exec(html);
      const failing = /<!--fails (.*?)-->/s.exec(html);
      if (failing !== null) throw new Error(JSON.parse(failing[1]));
      if (found === null) throw new Error('the sample has no snapshot');
      return JSON.parse(found[1]);
    },
    // The three parameters of a story, as the web renderer's storyParams reads them (UI-WEB-123); with `{geometry: true}` also its
    // `geometry` as story() gives it (UI-WEB-275).
    storyParams(storyId, options) {
      log(`params ${storyId}`);
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      const params = { ds: data.ds || null, screen: data.screen || null, state: data.state || null };
      return options && options.geometry ? Object.assign(params, { geometry: geometryOf(data) }) : params;
    },
    close() { log('close'); },
  };
  // UI-WEB-292: the one call that reads the parameters of every story and opens none, logged as `allParams <n>`; the same three
  // parameters as storyParams gives. UI_WEB_FAKE_ALL=none is a preview without the call (UI-WEB-293), UI_WEB_FAKE_ALL=fail one whose call fails
  // with the reason `the preview has no extract call`, UI_WEB_FAKE_ALL=hole one that gives nothing for the first story.
  if (process.env.UI_WEB_FAKE_ALL !== 'none') {
    renderer.allStoryParams = (storyIds) => {
      log(`allParams ${storyIds.length}`);
      if (process.env.UI_WEB_FAKE_ALL === 'fail') throw new Error('the preview has no extract call\nsecond line of the cause');
      const all = {};
      for (const id of storyIds) {
        const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${id}.story.json`), 'utf8'));
        all[id] = { ds: data.ds || null, screen: data.screen || null, state: data.state || null };
      }
      if (process.env.UI_WEB_FAKE_ALL === 'hole') delete all[storyIds[0]];
      return all;
    };
  }
  return renderer;
};

module.exports = { create: build('data-ds'), build };

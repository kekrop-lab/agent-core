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
//
// A story does not open in time (ui-open.cjs's NotOpenedError) in the first `hang` attempts of each of its renders, in every one with
// -1; `hangAt[<width>]` is that of one width of a screen story, and `hangOn` (a list of `story`, `screenStory`, `params`) limits it to
// those calls. A sample does not open the same way with the attribute `data-hang` of its tag; the story of a sample is `sample--<dir
// of the entity>-<state>`, the id a test puts into the index.
//
// A page freezes (ui-open.cjs's FrozenError, UI-LAY-18) by UI_FAKE_FREEZE, a JSON map from a call to the number of its first
// attempts that freeze, every one with -1. A call is `sample <file name> <id>` (a composed page is `sample.html`; no story id, as
// for a sample of the web), `sampleSnapshot <file name> <width>`, `story <story id>`, `screenStory <story id> <width>` or
// `params <story id>`.

'use strict';

const fs = require('fs');
const path = require('path');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');
const { ZERO_SIZE_ROOT } = require('../../stack/ui/tooling/ui-browser.cjs');
const { NotOpenedError, FrozenError } = require('../../stack/ui/tooling/ui-open.cjs');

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
  // The attempts of one render that did not open, by the call.
  const attempts = new Map();
  const opens = (key, hang, storyId) => {
    const n = attempts.get(key) || 0;
    attempts.set(key, n + 1);
    if (hang === -1 || n < hang) throw Object.assign(new NotOpenedError(`the story ${storyId} did not open in time`), { storyId });
  };
  const freezes = JSON.parse(process.env.UI_FAKE_FREEZE || '{}');
  const freeze = (call, more) => {
    const times = freezes[call];
    if (times === undefined) return;
    const n = attempts.get(`freeze ${call}`) || 0;
    attempts.set(`freeze ${call}`, n + 1);
    if (times === -1 || n < times) throw Object.assign(new FrozenError('a page gave no answer'), more || {});
  };
  const hung = (data, call, storyId, width) => {
    freeze(`${call} ${storyId}${width ? ` ${width}` : ''}`, { storyId });
    if (data.hangOn && !data.hangOn.includes(call)) return;
    const at = data.hangAt && data.hangAt[String(width)];
    if (at !== undefined || data.hang !== undefined) opens(`${call} ${storyId} ${width || ''}`, at !== undefined ? at : data.hang || 0, storyId);
  };
  const renderer = {
    sample(file, id) {
      log(`sample ${path.basename(file)} ${id}`);
      freeze(`sample ${path.basename(file)} ${id}`);
      const entity = path.basename(path.dirname(path.dirname(path.dirname(file))));
      const html = fs.readFileSync(file, 'utf8');
      const tag = [...html.matchAll(new RegExp(`<[^>]*\\b${attribute}="([^"]*)"[^>]*>`, 'g'))].find((m) => m[1].trim() === id || m[1].trim().startsWith(`${id}@`));
      if (!tag) return null;
      const hang = /\bdata-hang="([^"]*)"/.exec(tag[0]);
      if (hang !== null) {
        const storyId = `sample--${entity}-${path.basename(file).split('.')[0]}`;
        opens(`sample ${storyId}`, Number(hang[1]), storyId);
      }
      const color = /\bdata-fake="([^"]*)"/.exec(tag[0]);
      return solid(color ? color[1] : '0,0,0');
    },
    story(storyId, more) {
      log(`story ${storyId}`);
      if (more && more.ids) more.ids.push(`story:${storyId}`);
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      hung(data, 'story', storyId);
      return { ds: data.ds, screen: data.screen || null, state: data.state, png: data.color === null ? null : solid(data.color), geometry: geometryOf(data) };
    },
    // A state story of a screen or a layout at a window width: the image is the solid colour of `screenColors[<width>]` of the
    // story file, else of `color`; no colour is a story that gives no page. The call is logged with its width.
    screenStory(storyId, width) {
      log(`screenStory ${storyId} ${width}`);
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      hung(data, 'screenStory', storyId, width);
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
      freeze(`sampleSnapshot ${path.basename(file)} ${width}`);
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
      hung(data, 'params', storyId);
      const params = { ds: data.ds || null, screen: data.screen || null, state: data.state || null };
      return options && options.geometry ? Object.assign(params, { geometry: geometryOf(data) }) : params;
    },
    // The renders of the run after its stop (UI-LAY-17), as the store renderer takes them back; `story` adds its entry name to `ids`.
    forget(ids) { log(`forget ${ids.join(' ')}`); },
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

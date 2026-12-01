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

function solid(color) {
  const [r, g, b] = color.split(',').map(Number);
  const rgba = Buffer.alloc(4 * 4 * 4);
  for (let i = 0; i < 16; i++) rgba.set([r, g, b, 255], i * 4);
  return encodeRgba(4, 4, rgba);
}

function log(line) {
  if (process.env.UI_WEB_FAKE_LOG) fs.appendFileSync(process.env.UI_WEB_FAKE_LOG, `${line}\n`);
}

// `attribute` is the tag the element is found by: data-ds for the web layer, testID for the React Native layer.
const build = (attribute) => ({ viewport, storybookDir }) => {
  log(`viewport ${viewport.width}x${viewport.height}`);
  return {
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
      return { ds: data.ds, screen: data.screen || null, state: data.state, png: data.color === null ? null : solid(data.color) };
    },
    // The three parameters of a story, as the web renderer's storyParams reads them (UI-WEB-123).
    storyParams(storyId) {
      log(`params ${storyId}`);
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      return { ds: data.ds || null, screen: data.screen || null, state: data.state || null };
    },
    close() { log('close'); },
  };
};

module.exports = { create: build('data-ds'), build };

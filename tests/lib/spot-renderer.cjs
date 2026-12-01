// tests/lib/spot-renderer.cjs — a browser-free renderer for the screenshot tolerance cases (Task #1020; facts UI-WEB-28,
// UI-WEB-30, UI-RN-19). Used through `--renderer` by tests/lib/ui-web-screenshots-cases.cjs and
// tests/lib/ui-rn-screenshots-cases.cjs, in the shape documented in stack/ui-web/tooling/ui-web-renderer.cjs.
//
// Unlike tests/lib/fake-renderer.cjs (a 4x4 image, where one pixel is already 6% of it) the image here is large
// enough for a single pixel to lie far under 0.1%. A sample is an HTML or TSX file; the element is the first tag
// carrying `data-ds="<ID>"` or `testID="<ID>"`, and its look is given by attributes of that tag:
//   data-fake="r,g,b"        the solid colour (default 10,20,30)
//   data-size="WxH"          the size in pixels (default 100x100)
//   data-spots="<n>:<d>"     the first n pixels get d more levels in the red channel
// A story is the file `<storybook dir>/<story id>.story.json` with `{ds, state, color, size?, spots?}` (the same
// fields, `color` null being a page without the element); `ds` null makes it a story without state parameters.

'use strict';

const fs = require('fs');
const path = require('path');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');

// `get(name)` is the value of the look field `fake`, `size` or `spots`, or null.
function image(get) {
  const [w, h] = (get('size') || '100x100').split('x').map(Number);
  const [r, g, b] = (get('fake') || '10,20,30').split(',').map(Number);
  const [n, d] = (get('spots') || '0:0').split(':').map(Number);
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) rgba.set([i < n ? r + d : r, g, b, 255], i * 4);
  return encodeRgba(w, h, rgba);
}

function create({ storybookDir }) {
  return {
    sample(file, id) {
      const html = fs.readFileSync(file, 'utf8');
      const tag = [...html.matchAll(/<[^>]*\b(?:data-ds|testID)="([^"]*)"[^>]*>/g)].find((m) => m[1].trim() === id || m[1].trim().startsWith(`${id}@`));
      if (!tag) return null;
      return image((name) => { const m = new RegExp(`\\bdata-${name}="([^"]*)"`).exec(tag[0]); return m === null ? null : m[1]; });
    },
    story(storyId) {
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      return { ds: data.ds, screen: data.screen || null, state: data.state, png: data.color === null ? null : image((name) => (name === 'fake' ? data.color : data[name] || null)) };
    },
    storyParams(storyId) {
      const data = JSON.parse(fs.readFileSync(path.join(storybookDir, `${storyId}.story.json`), 'utf8'));
      return { ds: data.ds || null, screen: data.screen || null, state: data.state || null };
    },
    close() {},
  };
}

module.exports = { create };

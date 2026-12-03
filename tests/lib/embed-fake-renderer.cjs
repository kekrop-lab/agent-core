// tests/lib/embed-fake-renderer.cjs — a renderer for the refresh of embedded copies (stack/ui-web/tooling/ui-web-embed.cjs) and for
// ui-web-screenshots.cjs `compare --renderer` that needs no browser. It is the seam of the tests of the layer; the shape is the one
// documented in stack/ui-web/tooling/ui-web-renderer.cjs.
//
// A story is the file `<storybook dir>/<story id>.story.json` with {ds, screen?, state, markup, throws?}: `markup` is the serialized
// first element tagged with `ds` (null for a page without it), `throws` makes the story fail to render. The image of a sample or
// of a story is a solid colour taken from a hash of the MARKUP of its tagged element with the `data-ds-state` attributes and the
// white space between tags left out, so two renderings of the same markup are equal images and any other markup is not: the
// comparison of the screenshot check then judges the markup of a page, nested elements included. `opened` lists every story
// the refresh opened (storyMarkup), in call order.
//
// Node core only.

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');
const { BrowserError } = require('../../stack/ui/tooling/ui-browser.cjs');
const { elements } = require('../../stack/ui-web/tooling/ui-web-markup.cjs');

const opened = [];

const normalize = (html) => html.replace(/\s+data-ds-state="[^"]*"/g, '').replace(/\s+/g, ' ').replace(/> </g, '><').trim();

function solid(markupText) {
  const h = crypto.createHash('sha1').update(normalize(markupText)).digest();
  const rgba = Buffer.alloc(4 * 4 * 4);
  for (let i = 0; i < 16; i++) rgba.set([h[0], h[1], h[2], 255], i * 4);
  return encodeRgba(4, 4, rgba);
}

function readStory(dir, id) {
  return JSON.parse(fs.readFileSync(path.join(dir, `${id}.story.json`), 'utf8'));
}

function create({ storybookDir }) {
  return {
    sample(file, id) {
      const text = fs.readFileSync(file, 'utf8');
      const el = elements(text).find((e) => e.attrs.has('data-ds') && e.attrs.get('data-ds').trim().split('@')[0] === id);
      return el ? solid(text.slice(el.start, el.end)) : null;
    },
    story(storyId) {
      const d = readStory(storybookDir, storyId);
      return { ds: d.ds || null, screen: d.screen || null, state: d.state || null, png: d.markup === null || d.markup === undefined ? null : solid(d.markup) };
    },
    storyParams(storyId) {
      const d = readStory(storybookDir, storyId);
      return { ds: d.ds || null, screen: d.screen || null, state: d.state || null };
    },
    storyMarkup(storyId) {
      opened.push(storyId);
      const d = readStory(storybookDir, storyId);
      if (d.throws) throw new BrowserError(`the story ${storyId} failed to render`);
      return { ds: d.ds || null, state: d.state || null, markup: d.markup === undefined ? null : d.markup };
    },
    close() {},
  };
}

module.exports = { create, opened };

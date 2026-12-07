// tests/lib/combination-renderer.cjs — a renderer for ui-web-screenshots.cjs for the cases of the combination stories
// (tests/lib/ui-web-combination-cases.cjs), with no browser. It is the fake renderer of tests/lib/fake-renderer.cjs for everything except the
// look of a sample: the sample is rendered as a solid colour taken from a hash of the WHOLE page text, so two pages that differ anywhere
// (a class on the root, an attribute of an inner element) differ in colour, which the fake's `data-fake` attribute on the root cannot say.
// The `<base>` that the job adds to a composed page names a scratch folder that differs from run to run, so it is left out of the hash.
// Node core only.

'use strict';

const fs = require('fs');
const crypto = require('crypto');
const { encodeRgba } = require('../../stack/ui/tooling/ui-png.cjs');
const fake = require('./fake-renderer.cjs');

// The colour "r,g,b" of a page text.
function colorOfPage(text) {
  const h = crypto.createHash('sha1').update(text.replace(/<base href="[^"]*">/g, '')).digest();
  return `${h[0]},${h[1]},${h[2]}`;
}

function solid(color) {
  const [r, g, b] = color.split(',').map(Number);
  const rgba = Buffer.alloc(4 * 4 * 4);
  for (let i = 0; i < 16; i++) rgba.set([r, g, b, 255], i * 4);
  return encodeRgba(4, 4, rgba);
}

function create(options) {
  const inner = fake.create(options);
  return Object.assign({}, inner, {
    sample(file, id) {
      const found = inner.sample(file, id);
      // A browser that fails on a composed page (the job writes it with a <base>), for the case of the scratch folder that must go anyway.
      if (process.env.COMBINATION_RENDER_THROWS === '1' && fs.readFileSync(file, 'utf8').includes('<base href=')) throw new Error('the browser failed on the composed page');
      return found === null ? null : solid(colorOfPage(fs.readFileSync(file, 'utf8')));
    },
  });
}

module.exports = { create, colorOfPage };

// tests/lib/outset-renderer.cjs — a renderer for ui-web-screenshots.cjs for the cases of the manual shot outset (tests/lib/ui-web-shot-outset-cases.cjs),
// with no browser: the fake renderer of tests/lib/fake-renderer.cjs that also records the `shotOutset` the engine hands to it. A sample call is
// logged as `sample <file name> <ID> <shotOutset as JSON>`, a story call as `story <story id> <the outset the engine gives for its ds and state>`,
// to the file named by OUTSET_LOG (UI-WEB-296). Node core only.

'use strict';

const fs = require('fs');
const path = require('path');
const fake = require('./fake-renderer.cjs');

const log = (line) => { if (process.env.OUTSET_LOG) fs.appendFileSync(process.env.OUTSET_LOG, `${line}\n`); };

function create(options) {
  const inner = fake.create(options);
  return Object.assign({}, inner, {
    sample(file, id, extra) {
      log(`sample ${path.basename(file)} ${id} ${JSON.stringify(extra && extra.shotOutset)}`);
      return inner.sample(file, id);
    },
    story(storyId) {
      const info = inner.story(storyId);
      log(`story ${storyId} ${JSON.stringify(options.shotOutsetOf(info.ds, info.state))}`);
      return info;
    },
  });
}

module.exports = { create };

// angular-embed-cleanup.cjs — the cleanup module of the Angular layer for the refresh of embedded copies in samples
// (facts UI-ANG-77, UI-ANG-78; the refresh itself is stack/ui-web/tooling/ui-web-embed.cjs, UI-WEB-150). A consumer sets
// the key `embedCleanup` of .claude/ui-web.json to the vendored path of this file (UI-ANG-79). Not a command: it is required.
//
// `cleanEmbeddedMarkup(markup)` takes the serialization of one story element and returns it without what Angular rendering
// and a story helper leave in it, and with every other byte unchanged:
//   - every comment node (the anchors Angular leaves for its template blocks);
//   - every attribute named ng-reflect-*, _ngcontent-*, _nghost-* and the attribute ng-version;
//   - every attribute whose name starts with data-story- (what a Storybook-only helper adds, UI-ANG-78);
//   - every element carrying data-story-wrapper, replaced by its content (a wrapper a helper adds around a story's content).
// It needs no browser and no DOM: it edits the text by offset with the markup scanner of stack/ui-web (an Angular layer
// always has stack/ui-web next to it), so a class, the data-ds tag, a static attribute and the form-control attributes that
// the generic serialization wrote (UI-WEB-158) stay byte for byte.

'use strict';

const { tokenize, elements, applyEdits } = require('../../ui-web/tooling/ui-web-markup.cjs');

const WRAPPER = 'data-story-wrapper';

function isLeftover(name) {
  return name.startsWith('ng-reflect-') || name.startsWith('_ngcontent-') || name.startsWith('_nghost-') || name === 'ng-version' || name.startsWith('data-story-');
}

function cleanEmbeddedMarkup(markup) {
  if (typeof markup !== 'string') throw new TypeError(`cleanEmbeddedMarkup needs the markup as a string, got ${typeof markup}`);
  const edits = [];
  for (const t of tokenize(markup)) {
    if (t.type === 'comment') edits.push({ start: t.start, end: t.end, insert: '' });
  }
  for (const el of elements(markup)) {
    if (el.spans.some((s) => s.name === WRAPPER)) {
      // The whole start tag goes, its attributes with it, and the end tag that closes it; the content stays. A wrapper that
      // no end tag closes loses its start tag only.
      edits.push({ start: el.start, end: el.tagEnd, insert: '' });
      if (!el.void && el.closed) edits.push({ start: el.closeStart, end: el.end, insert: '' });
      continue;
    }
    for (const span of el.spans) {
      if (!isLeftover(span.name)) continue;
      // The whitespace before the attribute goes with it, so no double space is left in the tag.
      let from = span.start;
      while (from > el.start && /\s/.test(markup[from - 1])) from--;
      edits.push({ start: from, end: span.end, insert: '' });
    }
  }
  return applyEdits(markup, edits);
}

module.exports = { cleanEmbeddedMarkup };

// ui-web-combination.cjs — the sample of a combination of states for the screenshot job (facts UI-WEB-267 to UI-WEB-270). Not a command:
// ui-web-screenshots.cjs hands it to the shared engine as the `combinations.compose` of the web profile. Node core only.
//
// The sample of a combination is composed as `ui-web-embed` composes an instance of several states (UI-WEB-220, UI-WEB-221): the
// composition itself is `compose` of ui-web-embed-compose.cjs, called with the same sources (the root of the sample of the base state and
// those of the other named states, each read with the mark rules of ui-web-embed.cjs) and no override. The sample files are read as
// they are: a nested instance in a sample is as `ui-web-embed refresh` left it, which its `check` keeps current.
//
// The composed root is put in place of the root of the page of the base state, so the page keeps its own stylesheets, and a `<base>` is
// added so that those stylesheets and fonts are found from the page that the job writes into a scratch folder. The page is then rendered like
// any sample (UI-WEB-27).

'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const markup = require('./ui-web-markup.cjs');
const { compose } = require('./ui-web-embed-compose.cjs');
const { readMarks, sampleResolver, sheetReader, hasDs, tagIdOf, oneLine, ownedAttributesOf, listedRefusal } = require('./ui-web-embed.cjs');

const tokens = markup.htmlTokens;

// The composer of one run: `composer(id, names, baseFor)` for the element `id` of `palette` (the palette of ui-linkage.cjs) and `names`, the
// distinct names of the combination in the order of the resolved states of the element (its token, UI-WEB-268), at least two.
// Returns {html, sample} (the page to render and the repo-relative sample file whose page it is), or {refused: line}, the finding line
// of the composer for the refusal without its `<file>:<line>` position (UI-WEB-270).
// `baseFor(sample)`, optional, is the `href` of the `<base>` for the page of the repo-relative `sample` when the page is to be put
// somewhere other than a scratch folder that reads the repository (the board, UI-BRD-88); the job passes none and gets the file URL.
function createComposer(root, palette) {
  const readSheets = sheetReader(root, palette);
  const loaded = new Map();
  // Where a sample of the palette holds `data-ds-text-inline`, a node of a nested instance may hold phrasing markup, by the sample of its own element
  // (UI-WEB-662). The composition takes that permission from the resolver and every byte from the files (UI-WEB-274).
  let permit;
  const permitted = (T, els) => {
    if (permit === undefined) {
      const used = [...palette.values()].some((el) => el.states.some((s) => {
        if (typeof s.sample !== 'string') return false;
        const f = loadFile(s.sample);
        return !f.error && f.text.includes(markup.INLINE);
      }));
      permit = used ? sampleResolver(root, palette) : (text, list) => ({ T: text, els: list });
    }
    return permit(T, els);
  };
  // A sample file, strictly decoded as ui-web-embed reads it: {text, els}, or {error, missing}.
  const loadFile = (rel) => {
    if (loaded.has(rel)) return loaded.get(rel);
    let r;
    try {
      const bytes = fs.readFileSync(path.join(root, ...rel.split('/')));
      const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      r = { text, els: markup.elements(text) };
    } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'EISDIR' || e instanceof TypeError || e instanceof markup.ParseError) r = { error: true, missing: e.code === 'ENOENT' || e.code === 'EISDIR' };
      else throw e;
    }
    loaded.set(rel, r);
    return r;
  };

  // The source of the sample of one state for the composition: {T, els, marks, rootClasses, sample, file, root}, or {fail: {sample, reason}}.
  const sourceOf = (id, state) => {
    const declared = palette.get(id).states.find((s) => s.name === state);
    const rel = declared === undefined ? undefined : declared.sample;
    const bad = (reason) => ({ fail: { sample: rel === undefined ? '-' : rel, reason: oneLine(reason) } });
    if (rel === undefined) return bad(`sample missing: ${id} declares no sample for the state ${state}`);
    // UI-WEB-608: an element with a refused listed name has no usable sample.
    const refusedName = listedRefusal(palette, id, readSheets);
    if (refusedName !== null) return bad(refusedName);
    const f = loadFile(rel);
    if (f.error) return bad(f.missing ? `sample missing: ${rel} does not exist` : `sample unparsable: the file ${rel} is not valid UTF-8 markup`);
    const R = f.els.find((e) => hasDs(e) && tagIdOf(e.attrs.get('data-ds')) === id);
    if (R === undefined) return bad(`sample unparsable: no element of the file carries data-ds ${id}`);
    if (!R.closed) return bad(`sample unparsable: the root element of ${id} has no end tag`);
    const inside = f.els.filter((e) => e.start > R.start && e.start < R.end);
    const listed = ownedAttributesOf(palette, id);
    const marked = listed.length > 0 || [R, ...inside].some((e) => e.attrs.has('data-ds-text') || e.attrs.has('data-ds-slot') || e.attrs.has('data-ds-attr'));
    if (marked && inside.some((e) => !e.closed)) return bad('sample unparsable: an element inside the root has no end tag, so the nesting is uncertain');
    let T;
    let els;
    let marks;
    try {
      T = f.text.slice(R.start, R.end);
      els = markup.elements(T);
      const shown = permitted(T, els);
      marks = readMarks(shown.T, shown.els, readSheets, id, palette.get(id).customProperties || [], undefined, null, null, listed);
    } catch (e) {
      if (e instanceof markup.ParseError) return bad(`sample unparsable: the expansion of the sample cannot be parsed: ${e.message}`);
      throw e;
    }
    if (marks.error !== undefined) return bad(marks.error);
    if (els.length === 0 || !els[0].closed) return bad('sample unparsable: the root of the expanded sample has no end tag');
    return { T, els, marks, rootClasses: tokens(els[0].attrs.get('class')), sample: rel, file: f, root: R };
  };

  // The page of `host` (a source) with its root replaced by `text`, and a `<base>` for the folder of the host file.
  const pageOf = (host, text, baseFor) => {
    const f = host.file;
    const dirUrl = baseFor === undefined ? `${pathToFileURL(path.join(root, ...host.sample.split('/').slice(0, -1))).href}/` : baseFor(host.sample);
    let page = f.text.slice(0, host.root.start) + text + f.text.slice(host.root.end);
    const tag = `<base href="${dirUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">`;
    // After the start tag of <head> when the page has one, else after the doctype, else at the very start (never before the doctype, which
    // would put the page in quirks mode).
    const head = f.els.find((e) => e.name === 'head' && e.start < host.root.start);
    if (head !== undefined) return page.slice(0, head.tagEnd) + tag + page.slice(head.tagEnd);
    const doctype = /^(﻿?\s*<!doctype[^>]*>)/i.exec(page);
    const at = doctype !== null ? doctype[1].length : (page.startsWith('﻿') ? 1 : 0);
    page = page.slice(0, at) + tag + page.slice(at);
    return page;
  };

  return (id, names, baseFor) => {
    const element = palette.get(id);
    const tail = `${id} ${names.join(',')}`;
    const refuse = (line) => ({ refused: line });
    const unparsable = (sample, reason) => refuse(`EMBED-SOURCE-UNPARSABLE ${tail} ${sample} ${oneLine(reason)}`);
    // As for an instance (UI-WEB-220): the base state contributes no change, so only the other names are composed with its sample.
    const base = element.base;
    if (base === null) return refuse(`EMBED-NO-BASE ${tail}`);
    const named = names.filter((n) => n !== base);
    const baseSrc = named.length === 1 ? null : sourceOf(id, base);
    const srcs = (baseSrc === null ? [] : [baseSrc]).concat(named.map((n) => sourceOf(id, n)));
    const bad = srcs.find((s) => s.fail !== undefined);
    if (bad !== undefined) return unparsable(bad.fail.sample, bad.fail.reason);
    if (baseSrc === null) return { html: pageOf(srcs[0], srcs[0].T, baseFor), sample: srcs[0].sample };
    const composed = compose(baseSrc, named.map((name, i) => ({ name, src: srcs[i + 1] })), { entries: [], slots: [] });
    if (composed.large) return refuse(`EMBED-TOO-LARGE ${tail}`);
    if (composed.unusable !== undefined) return unparsable(composed.unusable.sample, `sample unusable for the combination: ${composed.why}`);
    if (composed.conflicts !== undefined) {
      // One finding per combination (UI-WEB-270): the first conflict the composer reports.
      const c = composed.conflicts[0];
      return refuse(`EMBED-STATE-CONFLICT ${tail} ${c.place} ${c.s1} ${c.s2}`);
    }
    let els;
    try { els = markup.elements(composed.text); } catch (e) { if (!(e instanceof markup.ParseError)) throw e; els = []; }
    const shown = els.length === 0 ? null : permitted(composed.text, els);
    const marks = shown === null ? { error: 'sample unparsable: the composed text cannot be parsed' } : readMarks(shown.T, shown.els, readSheets, id, palette.get(id).customProperties || [], undefined, null, null, ownedAttributesOf(palette, id));
    if (marks.error !== undefined) return unparsable(baseSrc.sample, marks.error.replace('mark rule broken: ', 'mark rule broken in the composed text: '));
    if (!els[0].closed) return unparsable(baseSrc.sample, 'sample unparsable: the root of the composed text has no end tag');
    return { html: pageOf(baseSrc, composed.text, baseFor), sample: baseSrc.sample };
  };
}

module.exports = { createComposer };

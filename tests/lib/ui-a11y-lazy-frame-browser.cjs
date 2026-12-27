// tests/lib/ui-a11y-lazy-frame-browser.cjs — a lazy `iframe` is loaded before the page is checked, and the walk scrolls to an
// `iframe` it lands on (UI-WA-89), in a real browser; run by the lazy-frames topic of the web layer. A page and its frames come from one loopback server that notes every request: a page of a frame
// that is asked for, and every focus a button of a frame reports. A screen is opened on `localhost`, so a frame on 127.0.0.1 is
// of another origin. No case has a limit in seconds: whether the walk waited in vain is told by the reads of a frame that ran into
// their bound.

'use strict';

const http = require('http');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const { eq, tmp, put } = require('./ui-assert.cjs');

// Farther from the window than the distance at which the browser loads a lazy frame by itself.
const FAR = '<div style="height:5000px"></div>';

const html = (body, style = '') => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>lazy</title><style>body{font:16px sans-serif;margin:24px}button{font:16px sans-serif;padding:6px 12px}.bare:focus,.bare:focus-visible{outline:none}${style}</style></head><body>\n${body}\n</body></html>\n`;
// Chromium never matches `iframe:focus` while the frame has the focus, so the look of an `iframe` is what its document draws.
const NONE = 'iframe,iframe:focus,iframe:focus-visible{outline:none}';

// A frame document: two buttons that report their focus to the server. `extra` follows them.
const controls = (name, attrs = '', extra = '') => html([1, 2].map((k) => `<button type="button" id="b${k}" ${attrs} onfocus="new Image().src='/focus/${name}/${k}?'+Math.random()">${k}</button>`).join(' ') + extra);
const lazy = (src, style = '') => `<iframe title="Frame ${src.length}" loading="lazy" src="${src}" width="500" height="80" ${style}></iframe>`;
const button = (name) => `<p><button type="button">${name}</button></p>`;

// The engine, with a count of the reads of a frame that ran into their bound. The waits of the axe scan are not counted: it asks
// every frame at once, also one the walk has not come to.
function engine(repo) {
  const browserLib = require(path.join(repo, 'stack', 'ui', 'tooling', 'ui-browser.cjs'));
  const core = require.resolve(path.join(repo, 'stack', 'ui', 'tooling', 'ui-a11y-core.cjs'));
  const race = browserLib.raceDeadline;
  const counted = { reads: 0 };
  browserLib.raceDeadline = async (promise, deadline) => {
    const inRead = /\bat (async )?read(Frame)? /.test(new Error().stack);
    const value = await race(promise, deadline);
    if (inRead && value === browserLib.EXPIRED) counted.reads++;
    return value;
  };
  // The engine takes the function when it is loaded, so it is loaded again here and left to others as it was.
  const loaded = require.cache[core];
  delete require.cache[core];
  const fresh = require(core);
  browserLib.raceDeadline = race;
  require.cache[core] = loaded;
  return Object.assign({ counted }, fresh);
}

async function lazyFrameCases(repo, rootAttr) {
  const { createDriver, resultLines, counted } = engine(repo);
  const pages = {};
  let requests = [];
  const server = http.createServer((req, res) => {
    const file = new URL(req.url, 'http://127.0.0.1').pathname.slice(1);
    requests.push(file);
    const page = pages[file];
    if (page === null) return; // never answered
    if (page === undefined) { res.writeHead(file.startsWith('focus/') ? 204 : 404).end(); return; }
    const send = () => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(typeof page === 'string' ? page : page.body); };
    if (typeof page === 'string') send(); else setTimeout(send, page.delay);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const other = `http://127.0.0.1:${server.address().port}`;
  const app = `http://localhost:${server.address().port}`;
  let driver = null;
  try {
    driver = await createDriver({ name: 'lazy-frame-cases', rootAttr, storyAttrs: { ds: 'data-ds-id', state: 'data-state' } }, { viewport: { width: 800, height: 600 }, storybookDir: __dirname, appOrigin: app });

    // Runs the screen and returns its keyboard and dialog lines, the frames reporting focus and the reads that ran into their bound.
    const screen = async (id, body, style, steps = [], selector = undefined) => {
      pages[`${id}.html`] = html(body, style);
      requests = [];
      const state = { id, screen: id, state: null, path: `/${id}.html`, steps, setup: null, dialog: selector, allowEmpty: false };
      counted.reads = 0;
      const result = await driver.checkScreen(app, state).catch((e) => ({ failed: e.message.split('\n')[0] }));
      const lines = result.failed !== undefined ? [`SCREEN-FAILED ${result.failed}`] : resultLines(`- screen ${id}`, result, state).filter((l) => !l.startsWith('AXE'));
      const focused = [...new Set(requests.filter((r) => r.startsWith('focus/')).map((r) => r.slice(6)))].sort();
      return { lines: lines.sort().join('\n'), focused: focused.join(' '), expired: counted.reads, notScanned: (result.framesNotScanned || []).join(' ') };
    };
    const both = (...names) => names.flatMap((n) => [`${n}/1`, `${n}/2`]).sort().join(' ');
    // A screen whose frames are all walked through and that gives `expected`.
    const walked = async (facts, what, id, body, style, names, expected = [], steps, selector) => {
      const run = await screen(id, body, style, steps, selector);
      eq(`${facts} lazy frame ${what}: its keyboard and dialog findings`, expected.join('\n'), run.lines);
      eq(`${facts} lazy frame ${what}: the walk went through the buttons of each frame`, both(...names), run.focused);
      return run;
    };

    const five = ['f1', 'f2', 'f3', 'f4', 'f5'];
    for (const n of five) pages[`${n}.html`] = controls(n);
    const fiveRun = await walked('UI-WA-89 UI-WA-81', 'five far below the fold', 'five', button('Before') + five.map((n) => FAR + lazy(`${n}.html`)).join('') + button('After'), '', five);
    eq('UI-WA-89 lazy frame five: no read of a frame ran into its bound', 0, fiveRun.expired);

    // One screen holds the frames that stand in different places and look different, so one walk goes through them all. The buttons
    // of a `bare` frame draw no focus look. `paints` paints itself when it loses the focus, so its two captures differ by its content
    // and not by a focus look. `first` is the first stop of its outer frame, far below the fold of it.
    const names = ['scroll', 'shadow', 'inner', 'first', 'header', 'large', 'smooth', 'slow', 'ring-same', 'ring-other', 'none-same', 'none-other', 'paints'];
    for (const n of names) pages[`${n}.html`] = controls(n, n.startsWith('none-') ? 'class="bare"' : '');
    pages['slow.html'] = { body: controls('slow'), delay: 1500 };
    pages['paints.html'] = controls('paints', 'class="bare"', "<script>document.getElementById('b1').addEventListener('blur', function () { document.body.style.background = '#fc0'; });</script>");
    pages['outer.html'] = html(`${button('Outer')}${FAR}${lazy('inner.html')}`);
    pages['outer-first.html'] = html(`${FAR}${lazy('first.html')}`);
    const framed = (name, src = `${name}.html`, style = '') => FAR + lazy(src, `id="${name}" ${style}`);
    const places = [
      '<header style="position:sticky;top:0;height:200px;background:#333"></header>', button('Before'),
      `<div style="height:300px;overflow:auto">${framed('scroll')}</div>`,
      `${FAR}<x-box></x-box><script>customElements.define('x-box', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = ${JSON.stringify(lazy('shadow.html'))}; } });</script>`,
      `<p><iframe title="Outer" src="outer.html" width="600" height="200"></iframe></p>`,
      `<p><iframe title="Outer first" src="outer-first.html" width="600" height="200"></iframe></p>`,
      framed('header'), framed('large', 'large.html', 'style="width:1200px;height:1500px"'), framed('smooth'), framed('slow'),
      framed('ring-same'), framed('ring-other', `${other}/ring-other.html`),
      framed('none-same'), framed('none-other', `${other}/none-other.html`), framed('paints'), button('After'),
    ].join('');
    const placesRun = await walked('UI-WA-89 UI-WA-10 UI-WA-77 UI-WA-81', 'in a scroll container, a shadow root and nested frames, under a sticky header, larger than the window, on a smooth page, answered late, with and without a focus look', 'places',
      places, 'html{scroll-behavior:smooth}', names,
      ['none-other', 'none-same', 'paints'].map((n) => `KEYBOARD-FOCUS-NOT-VISIBLE - screen places body > iframe#${n}`));
    eq('UI-WA-89 lazy frame places: no read of a frame ran into its bound', 0, placesRun.expired);

    pages['held.html'] = controls('held', '', "<script>document.getElementById('b2').addEventListener('keydown', function (e) { if (e.key === 'Tab') e.preventDefault(); });</script>");
    await walked('UI-WA-89 UI-WA-81', 'that holds Tab', 'heldp', button('Before') + FAR + lazy('held.html') + button('After'), '', ['held'],
      ['KEYBOARD-TRAP - screen heldp body > iframe:nth-child(3)', 'KEYBOARD-UNREACHABLE - screen heldp body > p:nth-child(4) > button:nth-child(1)']);

    pages['dlg.html'] = controls('dlg');
    await walked('UI-WA-89 UI-WA-35', 'in a dialog', 'in-dialog',
      `<button type="button" id="open">Open</button><dialog aria-label="Player" style="height:300px">${button('First')}${FAR}${lazy('dlg.html')}</dialog><script>document.getElementById('open').addEventListener('click', function () { document.querySelector('dialog').showModal(); });</script>`,
      '', ['dlg'], [], [{ click: '#open' }], 'dialog');

    // A menu that closes when the focus leaves it for nowhere: nothing the gate does before the walk may look like that.
    pages['menu.html'] = controls('menu');
    await walked('UI-WA-89 UI-WA-71', 'in a menu that closes on focusout, with a button after it', 'menup',
      `${button('Before')}${FAR}<div id="m">${lazy('menu.html')}${button('Item')}</div><script>document.getElementById('m').addEventListener('focusout', function (e) { if (e.relatedTarget === null) this.hidden = true; });</script>`,
      '', ['menu']);

    // The page sees the attribute change and change back, once each: a page that renders it again starts no loop.
    pages['watched.html'] = controls('watched');
    await walked('UI-WA-89', 'whose attribute the page watches', 'watchedp',
      `${button('Before')}${FAR}${lazy('watched.html', 'id="w"')}<script>var w = document.getElementById('w'); new MutationObserver(function () { new Image().src = '/loading/' + w.getAttribute('loading') + '?' + Math.random(); }).observe(w, { attributes: true, attributeFilter: ['loading'] });</script>`,
      '', ['watched']);
    eq('UI-WA-89 lazy frame: the attribute is set to eager and put back, once', 'loading/eager loading/lazy', requests.filter((r) => r.startsWith('loading/')).sort().join(' '));

    // A story is a file, so its frame is of another origin.
    pages['story.html'] = controls('story');
    const dir = tmp('ui-a11y-lazy');
    try {
      put(dir, 'story.html', html(`<div ${rootAttr}="DS-BTN@1">${FAR}${lazy(`${other}/story.html`)}</div>`));
      requests = [];
      const story = await driver.checkUrl(pathToFileURL(path.join(dir, 'story.html')).href, 'DS-BTN');
      eq('UI-WA-89 lazy frame of a story: no keyboard finding', '', resultLines('story DS-BTN lazy', story).filter((l) => !l.startsWith('AXE')).join('\n'));
      eq('UI-WA-89 lazy frame of a story: the walk went through its buttons', both('story'), [...new Set(requests.filter((r) => r.startsWith('focus/')).map((r) => r.slice(6)))].sort().join(' '));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    pages['mute.html'] = null;
    const mute = await screen('mutep', button('Before') + FAR + lazy('mute.html', 'id="m"') + button('After'), '');
    eq('UI-WA-89 UI-WA-82 lazy frame of a server that never answers: only the finding of an `iframe` that draws nothing, and no trap', 'KEYBOARD-FOCUS-NOT-VISIBLE - screen mutep body > iframe#m', mute.lines);
    eq('UI-WA-89 UI-WA-82 lazy frame of a server that never answers has had its wait: the walk does not wait for it again', 0, mute.expired);
    // A lazy frame the page adds during the walk is not there for the load before it, so its read waits: the counter sees that.
    const added = await screen('addedp', `${button('Before')}<script>document.querySelector('button').addEventListener('focus', function () { var f = document.createElement('iframe'); f.title = 'Late'; f.loading = 'lazy'; f.src = 'mute.html'; document.body.appendChild(f); }, { once: true });</script>`, '');
    eq('UI-WA-82 a read of a frame that never answers runs into its bound, so the counts above can see one', true, added.expired > 0);
    eq('UI-WA-89 UI-WA-85 lazy frame of a server that never answers is named as not scanned', 'body > iframe#m', mute.notScanned);
    // Tab goes from a frame that is loaded and judged on into one that never answers.
    pages['before.html'] = controls('before');
    const after = await screen('afterp', button('Before') + lazy('before.html') + FAR + lazy('mute.html', 'id="m"') + button('After'), '');
    eq('UI-WA-89 UI-WA-82 a frame that never answers after one that does: no trap', 'KEYBOARD-FOCUS-NOT-VISIBLE - screen afterp body > iframe#m', after.lines);

    driver.takeBlocked();
    await screen('blockedp', button('Before') + FAR + lazy('http://example.invalid/widget.html') + button('After'), '');
    eq('UI-WA-89 UI-WA-24 the request of a lazy frame of another host is recorded', 'http://example.invalid/widget.html screen blockedp',
      [...new Set(driver.takeBlocked().map((b) => `${b.url} ${b.where}`))].join('\n'));
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    if (driver !== null) await driver.close();
  }
}

module.exports = { lazyFrameCases };

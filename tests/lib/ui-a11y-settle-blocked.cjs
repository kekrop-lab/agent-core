// tests/lib/ui-a11y-settle-blocked.cjs — the settle wait on a page whose main thread is blocked for good (UI-WA-47, UI-WA-48), shared by the
// web and React Native browser cases. A page that is busy in a synchronous loop never answers an in-page call, so a wait that
// relies on one could run past the 10 s bound. The page changes its DOM every 50 ms (it never goes quiet) and its main thread is
// blocked for good after a delay that starts with the load event, with no setup: 1.5 s after the load (the first in-page calls are answered, the wait for quiet
// is the one that is never answered) and at once (the settle of fonts and images, the first in-page call, is never answered; a loop that starts before the load event would fail the navigation itself, a different finding).
// The run is killed at SETTLE_RUN_LIMIT_MS (below), so a hang is a failed case, not a hung test.

'use strict';

// id: the screen, named in the beacon the page sends on load (a synchronous request, so it has reached the server before the loop starts).
const blockedHtml = (id, delayMs) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Blocked</title></head><body>
<h1>Blocked</h1><p><button type="button">Save</button></p><p id="tick">0</p>
<script>setInterval(function () { document.getElementById("tick").textContent = String(Math.random()); }, 50);
addEventListener('load', function () { var x = new XMLHttpRequest(); x.open('GET', '/api/beacon?w=${id}', false); x.send(); setTimeout(function () { for (;;) { /* the main thread never returns */ } }, ${delayMs}); });</script>
</body></html>
`;

// ctx: { fs, path, check, eq, put, node, root, settleDir, configFile, envName, url } — the helpers and paths of the calling case file.
// The screen "broken" (a button with no name, a page of SETTLE_PAGES) follows the blocked ones to show that the run goes on.
async function runBlockedCases(ctx) {
  const { fs, path, check, eq, put, node, root, settleDir, configFile, envName, url, marks } = ctx;
  // Only the requests of this run count: the page of "broken" was already asked for by the run before.
  for (const k of Object.keys(marks)) delete marks[k];
  put(settleDir, 'blocked.html', blockedHtml('blocked', 1500));
  put(settleDir, 'blocked-now.html', blockedHtml('blocked-now', 0));
  put(root, configFile, { screens: [{ id: 'blocked', path: '/blocked.html' }, { id: 'blocked-now', path: '/blocked-now.html' }, { id: 'broken', path: '/broken.html' }] });
  const began = Date.now();
  // One worker: the wait is read between consecutive screens (below), which only follows the serial order. The run with the default
  // count follows these cases.
  const bl = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-blocked')], { [envName]: url, UI_RENDER_WORKERS: '1' }, SETTLE_RUN_LIMIT_MS);
  const took = Date.now() - began;
  check('UI-WA-47 UI-WA-48 a screen whose main thread is blocked for good, late or from the start, ends within the bound, the run is not left hanging', !bl.timedOut, `killed after ${took} ms`);
  eq('UI-WA-47 UI-WA-48 a screen whose main thread is blocked for good, late or from the start, is SCREEN-FAILED settle and the next screen is checked', [
    'AXE - screen broken button-name',
    'SCREEN-FAILED - screen blocked settle',
    'SCREEN-FAILED - screen blocked-now settle',
  ].join('\n'), bl.stdout.trim().split('\n').map((l) => (l.startsWith('AXE ') ? l.split(' ').slice(0, 5).join(' ') : l)).join('\n'));
  check('UI-WA-47 UI-WA-48 a screen whose main thread is blocked has no raw axe result, the next screen has', !fs.existsSync(path.join(root, 'out-blocked/axe/screens/blocked.json')) && !fs.existsSync(path.join(root, 'out-blocked/axe/screens/blocked-now.json')) && fs.existsSync(path.join(root, 'out-blocked/axe/screens/broken.json')));
  // The wait of a blocked page cannot be read from the page, so it is read from the server: from the beacon the page sends on load to the
  // first request of the next screen. It holds the 10 s wait and the close of the blocked page's context and the navigation to the next
  // one, but not browser start-up nor the load of the blocked page; the run's total wall time is not asserted (it is load-sensitive).
  for (const [id, next] of [['blocked', 'blocked-now'], ['blocked-now', 'broken']]) {
    const from = marks[`beacon:${id}`];
    const to = marks[`get:/${next}.html`];
    const span = from === undefined || to === undefined ? null : to - from;
    check(`UI-WA-47 UI-WA-48 the screen ${id}, blocked for good, waits about 10 s (${SETTLE_SPAN_FLOOR_MS} to ${SETTLE_BLOCKED_CEILING_MS} ms from its load to the next screen), not more`, span !== null && span >= SETTLE_SPAN_FLOOR_MS && span <= SETTLE_BLOCKED_CEILING_MS, String(span));
  }
  // The default count (4 pages): the screens run at once, so no span between them is read, but the run still ends within the limit and
  // prints the same lines as the serial run, and the same files exist (UI-LAY-9).
  const beganMany = Date.now();
  const many = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-blocked-many')], { [envName]: url, UI_RENDER_WORKERS: '' }, SETTLE_RUN_LIMIT_MS);
  check('UI-WA-47 UI-LAY-9 with the default count the run with the blocked screens ends within the bound, it is not left hanging', !many.timedOut, `killed after ${Date.now() - beganMany} ms`);
  eq('UI-LAY-9 UI-WA-47 with the default count the blocked screens give the same output and exit code as with one worker', JSON.stringify([bl.status, bl.stdout]), JSON.stringify([many.status, many.stdout]));
  check('UI-LAY-9 with the default count the raw results written are those of the serial run', fs.existsSync(path.join(root, 'out-blocked-many/axe/screens/broken.json')) && !fs.existsSync(path.join(root, 'out-blocked-many/axe/screens/blocked.json')) && !fs.existsSync(path.join(root, 'out-blocked-many/axe/screens/blocked-now.json')));
}

// The two polling screens of the settle case never go quiet, so each one's wait ends only at the bound (UI-WA-47). `polls` holds the
// first and last /api/poll request of each screen, as the page made them: their span is the wait itself, not the time the run took.
// The ceiling is the 10 s bound plus 10 s of slack for a stalled event loop; a loaded runner delays start-up and loads, which are not in
// the span, while a wait with no bound lets the span grow until the run is killed at SETTLE_RUN_LIMIT_MS (timedOut, or a span past the
// ceiling). The floor shows the wait really ran to the bound and the page was not simply cut short.
const SETTLE_RUN_LIMIT_MS = 180000;
const SETTLE_SPAN_CEILING_MS = 20000;
const SETTLE_SPAN_FLOOR_MS = 8000;
// A blocked screen: the 20 s ceiling plus 10 s of margin for closing the context of a page that never answers and opening the next one.
const SETTLE_BLOCKED_CEILING_MS = 30000;
function checkSettleBound(check, run, took, polls, windows) {
  check('UI-WA-47 the scan of two screens that never settle ends, it is not killed at the limit (an unbounded wait never ends)', !run.timedOut, `killed after ${took} ms`);
  for (const w of windows) {
    const span = polls[w] === undefined ? null : polls[w].last - polls[w].first;
    check(`UI-WA-47 the screen ${w} that never settles waits about 10 s (${SETTLE_SPAN_FLOOR_MS} to ${SETTLE_SPAN_CEILING_MS} ms of polling), not more`, span !== null && span >= SETTLE_SPAN_FLOOR_MS && span <= SETTLE_SPAN_CEILING_MS, String(span));
  }
}

module.exports = { runBlockedCases, checkSettleBound, SETTLE_RUN_LIMIT_MS };

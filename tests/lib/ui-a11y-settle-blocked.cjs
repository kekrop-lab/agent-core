// tests/lib/ui-a11y-settle-blocked.cjs — the settle wait on a page whose main thread is blocked for good (UI-WA-47, UI-WA-48), shared by the
// web and React Native browser cases. A page that is busy in a synchronous loop never answers an in-page call, so a wait that
// relies on one could run past the 10 s bound. The page changes its DOM every 50 ms (it never goes quiet) and its main thread is
// blocked for good after a delay that starts with the load event, with no setup: 1.5 s after the load (the first in-page calls are answered, the wait for quiet
// is the one that is never answered) and at once (the settle of fonts and images, the first in-page call, is never answered; a loop that starts before the load event would fail the navigation itself, a different finding).
// The run is killed at 70 s, so a hang is a failed case, not a hung test.

'use strict';

const blockedHtml = (delayMs) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Blocked</title></head><body>
<h1>Blocked</h1><p><button type="button">Save</button></p><p id="tick">0</p>
<script>setInterval(function () { document.getElementById("tick").textContent = String(Math.random()); }, 50);
addEventListener('load', function () { setTimeout(function () { for (;;) { /* the main thread never returns */ } }, ${delayMs}); });</script>
</body></html>
`;

// ctx: { fs, path, check, eq, put, node, root, settleDir, configFile, envName, url } — the helpers and paths of the calling case file.
// The screen "broken" (a button with no name, a page of SETTLE_PAGES) follows the blocked ones to show that the run goes on.
async function runBlockedCases(ctx) {
  const { fs, path, check, eq, put, node, root, settleDir, configFile, envName, url } = ctx;
  put(settleDir, 'blocked.html', blockedHtml(1500));
  put(settleDir, 'blocked-now.html', blockedHtml(0));
  put(root, configFile, { screens: [{ id: 'blocked', path: '/blocked.html' }, { id: 'blocked-now', path: '/blocked-now.html' }, { id: 'broken', path: '/broken.html' }] });
  const began = Date.now();
  const bl = await node(['scan', '--root', root, '--elements', path.join(root, 'skip.txt'), '--out', path.join(root, 'out-blocked')], { [envName]: url }, 70000);
  const took = Date.now() - began;
  check('UI-WA-47 UI-WA-48 a screen whose main thread is blocked for good, late or from the start, ends within the bound, the run is not left hanging', !bl.timedOut, `killed after ${took} ms`);
  eq('UI-WA-47 UI-WA-48 a screen whose main thread is blocked for good, late or from the start, is SCREEN-FAILED settle and the next screen is checked', [
    'AXE - screen broken button-name',
    'SCREEN-FAILED - screen blocked settle',
    'SCREEN-FAILED - screen blocked-now settle',
  ].join('\n'), bl.stdout.trim().split('\n').map((l) => (l.startsWith('AXE ') ? l.split(' ').slice(0, 5).join(' ') : l)).join('\n'));
  check('UI-WA-47 UI-WA-48 a screen whose main thread is blocked has no raw axe result, the next screen has', !fs.existsSync(path.join(root, 'out-blocked/axe/screens/blocked.json')) && !fs.existsSync(path.join(root, 'out-blocked/axe/screens/blocked-now.json')) && fs.existsSync(path.join(root, 'out-blocked/axe/screens/broken.json')));
  check('UI-WA-47 UI-WA-48 each blocked screen costs about 10 s of wait, not more', took < 40000, String(took));
}

module.exports = { runBlockedCases };

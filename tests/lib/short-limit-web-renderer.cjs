// tests/lib/short-limit-web-renderer.cjs — the real renderer of the web or the React Native screenshot compare with short limits of the
// navigation and of the marker wait (UI-LAY-15), for the browser cases of a story that does not open: the command has no option for them.
// UI_OPEN_LAYER names the layer (`ui-web` or `ui-react-native`), UI_OPEN_LIMIT_MS the limit. Used through `--renderer`.

'use strict';

const path = require('path');

const layer = process.env.UI_OPEN_LAYER;
const real = require(path.join(__dirname, '..', '..', 'stack', layer, 'tooling', layer === 'ui-web' ? 'ui-web-renderer.cjs' : 'ui-rn-renderer.cjs'));
const limit = Number(process.env.UI_OPEN_LIMIT_MS);

// UI_OPEN_CALL_MS, when set, is the limit of one call to a page (UI-LAY-18).
const call = process.env.UI_OPEN_CALL_MS === undefined ? {} : { callTimeoutMs: Number(process.env.UI_OPEN_CALL_MS) };

module.exports = { create: (options) => real.create({ ...options, ...call, navigationTimeoutMs: limit, markerTimeoutMs: limit }) };

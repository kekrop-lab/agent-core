// tests/lib/app-root-render.cjs — what a CI fragment becomes in the managed block of `.gitlab-ci.yml` for a given
// application root (the token and marker rules of the vendoring facts), written from the facts and used by the tests of the UI
// fragments to read a fragment "as a project sees it" without a real bootstrap run. The one case file that runs the
// real bootstrap.sh over the same fragments (tests/ui-app-root-block.test.sh) holds this function equal to it, so the
// two cannot drift. Node core only.

'use strict';

const TOKEN = '@app-root/';
const MARKER = '# @app-root-only';

// appRoot is `.` (the repository root) or the folder. The token becomes `<appRoot>/`, or nothing for the root; a line
// that ends with the marker is kept without the marker (and the spaces before it) for a folder and removed with its line
// break for the root. The marker is read at the end of a line only.
function renderFragment(text, appRoot) {
  const root = appRoot === '.' || appRoot === '' || appRoot === undefined;
  const prefix = root ? '' : `${appRoot}/`;
  const out = [];
  for (const line of text.split('\n')) {
    let l = line;
    if (l.endsWith(MARKER)) {
      if (root) continue;
      l = l.slice(0, -MARKER.length).replace(/\s+$/, '');
    }
    out.push(l.split(TOKEN).join(prefix));
  }
  return out.join('\n');
}

module.exports = { renderFragment, TOKEN, MARKER };

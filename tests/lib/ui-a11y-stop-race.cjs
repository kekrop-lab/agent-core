// tests/lib/ui-a11y-stop-race.cjs — the forced interleaving of the stop of the application (UI-WA-18, UI-RNA-16), shared by the
// web and React Native job cases. The job's wrapper writes $APP_DIR/status when the application dies; a plain `rm -rf` that
// started listing the directory before that write fails with "Directory not empty", and under `set -eu` that turns a clean
// run into exit 1. The race window is a few microseconds, so a stand-in for `rm` (active only with RACE_APP_RM set, and only for
// a directory holding the application's pid file) forces it: it lists the entries, waits (bounded) until `status` exists, removes
// only the entries it listed and then refuses the directory the way rm does. Any other call passes through to the real rm.

'use strict';

const cp = require('child_process');

const realRm = () => cp.spawnSync('sh', ['-c', 'command -v rm'], { encoding: 'utf8' }).stdout.trim();

const rmStandIn = () => `#!/bin/sh
REAL=${JSON.stringify(realRm())}
[ -n "\${RACE_APP_RM:-}" ] || exec "$REAL" "$@"
for last; do :; done
[ -f "$last/pid" ] || exec "$REAL" "$@"
entries="$(ls -A "$last")"
n=0
while [ ! -f "$last/status" ] && [ "$n" -lt 50 ]; do sleep 0.1; n=$((n + 1)); done
for e in $entries; do "$REAL" -rf "$last/$e"; done
if [ -n "$(ls -A "$last")" ]; then
  echo "rm: cannot remove '$last': Directory not empty" >&2
  exit 1
fi
exec "$REAL" -rf "$last"
`;

module.exports = { rmStandIn };

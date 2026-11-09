// tests/lib/pid-probe.cjs — the pid probe shared by the web and React Native job cases (UI-WA-18, UI-RNA-16).
// The pid a job records is the one `sh` printed (`echo $$`). Under Git Bash/MSYS that is an MSYS pid, not a Windows pid, so
// Node's process.kill(pid, 0) probes the wrong namespace: Windows rounds a pid down to a multiple of 4, so it answers "alive" when
// some unrelated process owns the rounded number and "gone" for the real process otherwise. Probe with the shell's own `kill -0`.

'use strict';

const cp = require('child_process');

const alive = (pid) => cp.spawnSync('sh', ['-c', 'kill -0 "$1" 2>/dev/null', 'sh', String(pid)]).status === 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Waits, bounded (3 s), until the process is gone.
async function dead(pid) {
  for (let i = 0; i < 30; i++) { if (!alive(pid)) return true; await sleep(100); }
  return false;
}

// Starts a long sleep in the background of a shell and returns the pid that shell printed.
const startBackground = () => Number(cp.spawnSync('sh', ['-c', 'sleep 30 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).stdout.trim());
const kill = (pid) => { cp.spawnSync('sh', ['-c', 'kill "$1" 2>/dev/null', 'sh', String(pid)]); };

module.exports = { alive, dead, sleep, startBackground, kill };

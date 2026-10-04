#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-13 - the miner is local, read-only and never run by a pipeline
# ---------------------------------------------------------------------------
# Oracle for REP-TOKEN-13 (docs/report/tokens.md): the token miner and the
# backfill run only on the machine that holds the transcripts, never in CI —
# the miner is a local, read-only, on-demand tool, never wired into a pipeline.
#
# Cases:
#   1. Wiring: no CI definition in this repository (the root .gitlab-ci.yml
#      and every shipped CI template under stack/*/ci/) executes
#      mine-dispatch-tokens.cjs or backfill-dispatch-tokens.cjs as a pipeline
#      step. A CI job may only run their test files (`sh tests/*.test.sh`),
#      which use committed synthetic fixtures; a comment naming the tools is
#      not a step.
#   2. Read-only: mining a transcript leaves every byte of the transcript
#      fixture tree unchanged.
#   3. A CI-like filesystem with no transcripts: pointing the miner at a
#      session file that does not exist is a loud refusal (non-zero exit,
#      nothing written), never a silent empty result.
#
# Deliberately at the repository ROOT, outside every vendored layer; picked up
# by the shared mcp-gitlab-test CI job's tests/mcp-gitlab-*.test.sh glob.
# Self-contained: no token, no network.
#
# Usage: sh tests/mcp-gitlab-token-miner-local-only.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MINER="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"
FIXTURE_DIR="$SCRIPT_DIR/fixtures/mine-dispatch-tokens"

[ -f "$MINER" ] || { echo "ERROR: miner not found at $MINER" >&2; exit 1; }
[ -d "$FIXTURE_DIR" ] || { echo "ERROR: fixture directory not found at $FIXTURE_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-token-miner-local-only-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell expands nothing in the Node source below.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const repoRoot = process.env.REPO_ROOT;
const miner = process.env.MINER;
const fixtureDir = process.env.FIXTURE_DIR;
const workDir = process.env.WORK_DIR;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

// ---- Case 1: no CI definition runs the miner or the backfill as a step -----
const ciFiles = [path.join(repoRoot, '.gitlab-ci.yml')];
const stackDir = path.join(repoRoot, 'stack');
for (const layer of fs.readdirSync(stackDir)) {
  const ciDir = path.join(stackDir, layer, 'ci');
  if (!fs.existsSync(ciDir)) continue;
  for (const f of fs.readdirSync(ciDir)) {
    if (/\.ya?ml$/.test(f)) ciFiles.push(path.join(ciDir, f));
  }
}
assertTrue('ci-files-found', ciFiles.length >= 2, JSON.stringify(ciFiles));
const toolRe = /(mine|backfill)-dispatch-tokens\.cjs/;
for (const file of ciFiles) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (/^\s*#/.test(line)) return; // a comment is not a pipeline step
    if (toolRe.test(line)) {
      fail('ci-runs-token-tool-' + path.basename(file) + ':' + (i + 1), 'a non-comment CI line names the token tool: ' + line.trim());
    }
  });
}

// ---- Case 2: mining is read-only ------------------------------------------
function treeHash(dir) {
  const h = crypto.createHash('sha256');
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name);
      if (fs.statSync(p).isDirectory()) walk(p);
      else {
        h.update(path.relative(dir, p));
        h.update(fs.readFileSync(p));
      }
    }
  };
  walk(dir);
  return h.digest('hex');
}
const before = treeHash(fixtureDir);
const mined = spawnSync(process.execPath, [miner, '--session', path.join(fixtureDir, 'session-fixture.jsonl'), '--all'], { encoding: 'utf8' });
assertTrue('mine-fixture-exits-zero', mined.status === 0, 'status=' + mined.status + ' stderr=' + mined.stderr);
assertTrue('mine-fixture-produces-output', mined.stdout.trim().length > 0, 'empty stdout');
assertTrue('mine-leaves-transcripts-byte-identical', treeHash(fixtureDir) === before, 'the fixture tree changed after a mining run');

// ---- Case 3: no transcript present (the CI filesystem) is a loud refusal ---
const absent = path.join(workDir, 'no-such-dir', 'session.jsonl');
const refused = spawnSync(process.execPath, [miner, '--session', absent, '--all'], { encoding: 'utf8' });
assertTrue('absent-transcript-exits-nonzero', refused.status !== 0 && refused.status !== null, 'status=' + refused.status);
assertTrue('absent-transcript-says-not-found', /not found/i.test(refused.stderr), refused.stderr);
assertTrue('absent-transcript-no-result-written', refused.stdout.trim() === '', 'stdout=' + refused.stdout);
assertTrue('absent-transcript-creates-nothing', !fs.existsSync(path.dirname(absent)), 'the missing directory was created');

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stdout.write('FAIL: ' + failCount + ' case(s) failed\n');
  process.exit(1);
}
process.stdout.write('OK: token miner is local-only, read-only and absent from CI: all cases passed\n');
NODE_EOF

REPO_ROOT="$REPO_ROOT" MINER="$MINER" FIXTURE_DIR="$FIXTURE_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"

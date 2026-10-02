'use strict';
/*
 * agents-dir.cjs — decides which agent definitions a run loads. The default
 * is the assembled SOURCE (core/agents), because the pre-release run must
 * test what is about to ship, not the previous tag's vendored copy under
 * .claude/agents. --vendored-agents opts back into the vendored text (what
 * consumers run today); --agents-dir <dir> names another directory. Pure
 * apart from one existence check, so the offline test can drive it.
 */

const fs = require('fs');
const path = require('path');

/**
 * @returns {{dir: string|null, label: string}} dir null = keep the vendored
 *   .claude/agents copy; label is what the report header prints.
 */
function resolveAgentsDir(opts, repoRoot, instructionsRoot) {
  if (opts['vendored-agents'] && opts['agents-dir']) {
    throw new Error('--vendored-agents and --agents-dir are mutually exclusive');
  }
  if (opts['vendored-agents']) {
    return { dir: null, label: `${path.join(instructionsRoot, 'agents')} (vendored)` };
  }
  const dir = path.resolve(opts['agents-dir'] || path.join(repoRoot, 'core', 'agents'));
  if (!fs.existsSync(dir)) {
    throw new Error(`agent definitions directory ${dir} does not exist (use --vendored-agents to test the vendored .claude/agents instead)`);
  }
  return { dir, label: `${dir}${opts['agents-dir'] ? '' : ' (assembled source, default)'}` };
}

module.exports = { resolveAgentsDir };

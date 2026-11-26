#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/hooks-inventory.md): TOOL-HOOKS-4 (every denial is answered with a
# message file outside every worktree, removed after the commit).
# ---------------------------------------------------------------------------
# Oracle for Task #849. The commit-message-guard denial names ONE concrete example command. This test
# (1) extracts that example from the real denial text (never a second hand-copied string), then
# (2) runs it, with the inline GIT_AUTHOR_*/GIT_COMMITTER_* identity prefix every commit needs, through
# EVERY Bash PreToolUse hook wired in .claude/settings.json and asserts none denies it, and
# (3) checks the agent definitions no longer tell roles to keep the file inside the worktree and carry no commit-message
# recipe of their own: the denial text is where the recipe is stated.
#
# Usage: sh tests/commit-message-file-advice.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists each failed check and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

REPO_ROOT="$REPO_ROOT" node <<'NODE'
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = process.env.REPO_ROOT;
const failures = [];
const fail = (m) => failures.push(m);

// Hook commands as wired: every Bash-matching PreToolUse entry of the project settings.
const settings = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
const hooks = [];
for (const entry of settings.hooks.PreToolUse) {
  if (!/(^|\|)Bash(\||$)/.test(entry.matcher)) continue;
  for (const h of entry.hooks) hooks.push(h.command);
}
if (hooks.length < 5) fail('expected at least 5 wired Bash PreToolUse hooks, found ' + hooks.length);

function runHook(command, payload) {
  const cmd = command.replace(/\$CLAUDE_PROJECT_DIR/g, root);
  const r = spawnSync(cmd, { shell: true, input: JSON.stringify(payload), encoding: 'utf8',
    env: Object.assign({}, process.env, { CLAUDE_PROJECT_DIR: root }) });
  return (r.stdout || '') + (r.stderr || '');
}
const bashPayload = (command) => ({ tool_name: 'Bash', cwd: root, tool_input: { command } });

// (1) the example, taken from a real denial (`git commit -F -` is always denied).
const denial = runHook(hooks.find((c) => c.includes('commit-message-guard')), bashPayload('git commit -F -'));
let reason;
try { reason = JSON.parse(denial).hookSpecificOutput.permissionDecisionReason; } catch (e) { reason = ''; }
const m = /`(m=\$\(mktemp\)[^`]*)`/.exec(reason || '');
if (!m) {
  fail('the denial text carries no `m=$(mktemp)...` example: ' + denial);
} else {
  const example = m[1];
  if (!/rm -f/.test(example)) fail('the example does not remove the file after the commit: ' + example);
  if (!/outside every worktree/.test(reason)) fail('the denial text does not say the file lives outside every worktree');

  // (2) identity prefix: the Coder pair recorded in project_params.md section 7.
  const params = fs.readFileSync(path.join(root, '.claude', 'project_params.md'), 'utf8');
  const id = /\|\s*Coder\s*\|\s*`([^`]+)`\s*\|\s*`([^`]+)`/.exec(params);
  if (!id) fail('no Coder identity row found in project_params.md');
  else {
    const prefix = `GIT_AUTHOR_NAME=${id[1]} GIT_AUTHOR_EMAIL=${id[2]} GIT_COMMITTER_NAME=${id[1]} GIT_COMMITTER_EMAIL=${id[2]} `;
    const command = example.replace(/git commit /, prefix + 'git commit ');
    for (const h of hooks) {
      const out = runHook(h, bashPayload(command));
      if (/"permissionDecision"\s*:\s*"deny"/.test(out)) fail('a wired hook denies the example (' + h + '): ' + out);
    }
  }
}

// (3) no agent definition still says to keep the message file inside the worktree.
for (const role of ['coder', 'qa', 'devops', 'tech-writer']) {
  const text = fs.readFileSync(path.join(root, 'core', 'agents', role + '.md'), 'utf8');
  if (/inside your worktree/.test(text)) fail(`core/agents/${role}.md still says "inside your worktree"`);
  if (/-F <file>|mktemp. file/.test(text)) fail(`core/agents/${role}.md carries a commit-message recipe of its own; the commit-message-guard denial states it`);
}

if (failures.length) {
  console.error(failures.map((f) => 'FAIL: ' + f).join('\n'));
  process.exit(1);
}
console.log('OK: commit-message-file-advice (the denial example passes ' + hooks.length + ' wired Bash hooks; agent advice aligned)');
NODE

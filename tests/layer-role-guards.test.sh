#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for the hooks that name roles, as they treat a role a selected layer ships: the dispatch
# guard (label, role, isolation, live server), the session-hygiene role-skill gate, and the two agent-identity
# guards (the commit identity and the push credential), which read the identity table. Every case runs the REAL
# hook under Node, feeding it a payload on stdin, against real copies of tooling/ laid out like a consumer's
# `.claude/tooling` (the vendored layout) and like this repository's source tree, with fixture layer roles
# (tests/lib/layer-role-runtime-fixture.sh); no bootstrap run.
#
# Facts covered:
#   MCP-LROLE-11   a role of a selected layer is checked like a core execution role (label forms, role in the
#                  label equal to subagent_type, isolation, the layer role's own live MCP server); a label whose
#                  role is not in the set is refused by the role-mismatch check; a subagent_type that is not a
#                  role of the set (an unselected layer's role included) passes untouched, like Explore: the
#                  harness refuses it for want of an agent definition, not the guard; the Architect is not an
#                  execution role; core behaviour is unchanged
#   MCP-LROLE-17   the banner of a layer role is its name with each hyphen part capitalised and joined
#                  (designer -> Designer, ui-designer -> UiDesigner), stamped as the manifesto's Silent Mode
#                  rule requires of every role; the role-skill gate recognises exactly it
#   TOOL-HOOKS-12  the role-skill gate knows the roles of the selected layers
#   TOOL-HOOKS-13  the execution roles the guard scopes itself to are the six core ones and the selected layers'
#   MCP-LROLE-14   the commit-identity guard accepts a layer role's identity pair from its row of the identity
#                  table, refuses a pair that matches no row, and the table reader names the role of the row from
#                  its PAT file; neither identity guard keeps a list of role names
#   MCP-LROLE-15   with no layer that ships roles the guard's scope is the six core roles
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job (POSIX tools
# only). Needs bash, node on PATH; no network.
#
# Usage: bash tests/layer-role-guards.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"
. "$SCRIPT_DIR/lib/layer-role-runtime-fixture.sh"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-role-guards-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

C="$WORK_DIR/consumer"
mkdir -p "$C/.claude"
cp -R "$REPO_ROOT/tooling" "$C/.claude/tooling"
rt_layers "$C/.claude"
rt_manifest "$C/.claude" fixtools3 "$(rt_entry designer)" "$(rt_entry ui-designer)"
S="$WORK_DIR/source"
mkdir -p "$S"
cp -R "$REPO_ROOT/tooling" "$S/tooling"
cp -R "$REPO_ROOT/core" "$S/core"
rt_layers "$S"

# The identity table of the commit-identity fixture: the Scribe row is a layer role's (its GitLab user and its
# PAT file name differ, as the Tech-Writer's do), the Lurker has no row.
mkdir -p "$WORK_DIR/proj/.claude"
cat > "$WORK_DIR/proj/.claude/project_params.md" <<'PARAMS'
## 7. Agent identities

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `test-coder` | `test-coder@example.local` | `.claude/secrets/gitlab/coder.pat` |
| Scribe | `test-scribe-user` | `test-scribe@example.local` | `.claude/secrets/gitlab/scribe.pat` |

## 8. Next
PARAMS

cat > "$WORK_DIR/harness.cjs" <<'JS'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const [, , work, repoRoot, consumer, source] = process.argv;
const failures = [];
const fail = (label, msg) => failures.push(`FAIL [${label}]: ${msg}`);
const MD = '·';

function hookRun(hookFile, payload, env) {
  const r = spawnSync(process.execPath, [hookFile], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { RULE_HIT_JOURNAL_DIR: work }, env || {}),
  });
  return (r.stdout || '') + (r.stderr || '');
}
const denied = (out) => out.includes('"permissionDecision":"deny"');

// ---- dispatch-guard ---------------------------------------------------------------------------------------
const label = (role, key, subject) => `${role} ${MD} ${key} ${MD} ${subject || 'subject'}`;
function dispatch(tree, mode, subagent, description, isolation, env) {
  const hook = mode === 'consumer' ? path.join(tree, '.claude', 'tooling', 'hooks', 'dispatch-guard.cjs') : path.join(tree, 'tooling', 'hooks', 'dispatch-guard.cjs');
  const input = { subagent_type: subagent, description };
  if (isolation !== undefined) input.isolation = isolation;
  return hookRun(hook, { tool_name: 'Agent', tool_input: input }, Object.assign({ CLAUDE_PROJECT_DIR: path.join(work, 'noproject') }, env || {}));
}
function expect(name, out, verdict, frag) {
  const got = denied(out) ? 'deny' : out.trim() === '' ? 'allow' : 'other';
  if (got !== verdict) fail(name, `expected ${verdict}, got ${got}: ${out.slice(0, 300)}`);
  if (frag && !out.includes(frag)) fail(name, `output lacks [${frag}]: ${out.slice(0, 300)}`);
}
const setLayers = (line) => fs.writeFileSync(path.join(consumer, '.claude', 'instructions.yml'), `# instructions\n# layers: ${line}\n`);

setLayers('core,tooling,stack/fixtools');
for (const [mode, tree] of [['consumer', consumer], ['source tree', source]]) {
  const m = `11 ${mode}:`;
  expect(`${m} a layer role with a good label and isolation is admitted`, dispatch(tree, mode.split(' ')[0], 'scribe', label('scribe', '#12'), 'worktree'), 'allow');
  expect(`${m} the MR-keyed form`, dispatch(tree, mode.split(' ')[0], 'lurker', label('lurker', '!4', 'rework r1'), 'worktree'), 'allow');
  expect(`${m} the release form`, dispatch(tree, mode.split(' ')[0], 'scribe', label('scribe', 'release v1.2.3'), 'worktree'), 'allow');
  expect(`${m} a malformed label is denied`, dispatch(tree, mode.split(' ')[0], 'scribe', 'scribe - #12 - subject', 'worktree'), 'deny', 'grammar');
  expect(`${m} a label naming another role is denied as a role mismatch`, dispatch(tree, mode.split(' ')[0], 'scribe', label('coder', '#12'), 'worktree'), 'deny', 'role mismatch');
  expect(`${m} and the other way round`, dispatch(tree, mode.split(' ')[0], 'coder', label('scribe', '#12'), 'worktree'), 'deny', 'role mismatch');
  expect(`${m} a label whose role is in no set is a role mismatch`, dispatch(tree, mode.split(' ')[0], 'scribe', label('nobody', '#12'), 'worktree'), 'deny', 'role mismatch');
  expect(`${m} isolation other than "worktree" is denied`, dispatch(tree, mode.split(' ')[0], 'scribe', label('scribe', '#12'), true), 'deny', 'isolation');
  expect(`${m} a missing isolation is denied`, dispatch(tree, mode.split(' ')[0], 'scribe', label('scribe', '#12'), undefined), 'deny', 'isolation');
  expect(`${m} a core role is checked as before (good)`, dispatch(tree, mode.split(' ')[0], 'coder', label('coder', '#12'), 'worktree'), 'allow');
  expect(`${m} a core role is checked as before (bad isolation)`, dispatch(tree, mode.split(' ')[0], 'coder', label('coder', '#12'), 'none'), 'deny', 'isolation');
  expect(`${m} the Architect is not an execution role: out of scope`, dispatch(tree, mode.split(' ')[0], 'architect', 'whatever', 'none'), 'allow');
  expect(`${m} a subagent_type outside the set passes untouched`, dispatch(tree, mode.split(' ')[0], 'general-purpose', 'whatever', 'none'), 'allow');
}
// the role of a layer that is not selected is out of the set, so its dispatch is out of the guard's scope
expect('11 consumer: the role of an unselected layer (labeler) passes untouched', dispatch(consumer, 'consumer', 'labeler', 'whatever', 'none'), 'allow');
setLayers('core,tooling,stack/fixtools2');
expect('11 consumer: once its layer is selected the same dispatch is checked', dispatch(consumer, 'consumer', 'labeler', 'whatever', 'none'), 'deny', 'grammar');
expect('11 and a good one is admitted', dispatch(consumer, 'consumer', 'labeler', label('labeler', '#3'), 'worktree'), 'allow');
setLayers('core,tooling');
expect('11 deselected: the layer role is out of scope again', dispatch(consumer, 'consumer', 'scribe', 'whatever', 'none'), 'allow');
expect('15 no layer roles: a core role is checked exactly as before', dispatch(consumer, 'consumer', 'qa', 'qa - nope', 'worktree'), 'deny', 'grammar');
for (const core of ['coder', 'qa', 'reviewer', 'devops', 'runner', 'tech-writer']) {
  expect(`15 no layer roles: ${core} is in scope`, dispatch(consumer, 'consumer', core, 'x', 'worktree'), 'deny', 'grammar');
}
// a manifest that cannot be read leaves the core roles guarded
setLayers('core,tooling,stack/fixtools');
const mpath = path.join(consumer, '.claude', 'stack', 'fixtools', 'layer.json');
const goodManifest = fs.readFileSync(mpath, 'utf8');
fs.writeFileSync(mpath, '{ "roles": [ \n');
expect('11 an unreadable manifest: the core roles stay guarded', dispatch(consumer, 'consumer', 'coder', 'x', 'worktree'), 'deny', 'grammar');
fs.writeFileSync(mpath, goodManifest);

// leg 4: the layer role's OWN server decides
function startLine(sup, child) {
  return `2026-01-01T00:00:00.000Z [supervisor] starting supervisor_pid=${sup} parent_pid=1 child_pid=${child} child=server.cjs role=x`;
}
const dead = Number(spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout);
const proj = path.join(work, 'liveproj');
const logDir = path.join(proj, '.claude', 'logs', 'mcp-gitlab');
fs.mkdirSync(logDir, { recursive: true });
fs.writeFileSync(path.join(logDir, 'scribe-supervisor.log'), startLine(dead, dead) + '\n');
fs.writeFileSync(path.join(logDir, 'lurker-supervisor.log'), startLine(process.pid, process.pid) + '\n');
const env = { CLAUDE_PROJECT_DIR: proj };
expect('11 a layer role whose own server is provably dead is denied', dispatch(consumer, 'consumer', 'scribe', label('scribe', '#12'), 'worktree', env), 'deny', 'mcp-gitlab-scribe');
expect('11 a layer role whose own server is alive is admitted', dispatch(consumer, 'consumer', 'lurker', label('lurker', '#12'), 'worktree', env), 'allow');
expect('11 another role\'s dead server does not matter (coder has no log)', dispatch(consumer, 'consumer', 'coder', label('coder', '#12'), 'worktree', env), 'allow');

// ---- session-hygiene: the role-skill gate knows a layer role -------------------------------------------------
function transcript(...texts) {
  const f = path.join(work, `t${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(f, texts.map((t) => JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } })).join('\n') + '\n');
  return f;
}
function skill(skillName, banner, tree, mode) {
  const hook = mode === 'consumer' ? path.join(tree, '.claude', 'tooling', 'hooks', 'session-hygiene.cjs') : path.join(tree, 'tooling', 'hooks', 'session-hygiene.cjs');
  return hookRun(hook, { tool_name: 'Skill', tool_input: { skill: skillName }, transcript_path: transcript(banner) });
}
expect('11 session-hygiene: a layer role skill invoked in a Coder session is a role conflict', skill('scribe', '[Claude Log | Coder] Starting work...', consumer, 'consumer'), 'deny', 'Scribe');
expect('11 session-hygiene: a core skill invoked in a layer role session is a role conflict', skill('coder', '[Claude Log | Scribe] Starting work...', consumer, 'consumer'), 'deny', 'Scribe');
expect('11 session-hygiene: the same layer role again is no conflict', skill('scribe', '[Claude Log | Scribe] Starting work...', consumer, 'consumer'), 'allow');
expect('11 session-hygiene: source tree reads the layers too', skill('scribe', '[Claude Log | Coder] x', source, 'source'), 'deny', 'Scribe');
// MCP-LROLE-17: the derived banner spelling, for a single-part and a hyphenated name
setLayers('core,tooling,stack/fixtools3');
expect('17 designer -> Designer: the skill is gated', skill('designer', '[Claude Log | Coder] x', consumer, 'consumer'), 'deny', 'Designer');
expect('17 ui-designer -> UiDesigner: the skill is gated', skill('ui-designer', '[Claude Log | Coder] x', consumer, 'consumer'), 'deny', 'UiDesigner');
expect('17 and its banner is recognised in another role\'s session', skill('coder', '[Claude Log | UiDesigner] x', consumer, 'consumer'), 'deny', 'UiDesigner');
expect('17 another spelling of the banner is not recognised (the role is not protected)', skill('coder', '[Claude Log | Uidesigner] x', consumer, 'consumer'), 'allow');
setLayers('core,tooling');
expect('15 session-hygiene: with the layer deselected its skill is no role skill', skill('scribe', '[Claude Log | Coder] x', consumer, 'consumer'), 'allow');
expect('15 session-hygiene: core roles are gated as before', skill('qa', '[Claude Log | Coder] x', consumer, 'consumer'), 'deny', 'QA');

// ---- the agent-identity guards read the identity table -------------------------------------------------------------
const idt = require(path.join(repoRoot, 'tooling', 'hooks', 'identity-table.cjs'));
const table = idt.parseIdentityTable(fs.readFileSync(path.join(work, 'proj', '.claude', 'project_params.md'), 'utf8'));
const scribeRow = table.find((r) => r.username === 'test-scribe-user');
if (!scribeRow || scribeRow.role !== 'scribe') fail('14 the table reader names a layer role from its PAT file', JSON.stringify(table));
const commitHook = path.join(repoRoot, 'tooling', 'hooks', 'commit-identity-guard.cjs');
function commit(name, email) {
  const cmd = `GIT_AUTHOR_NAME="${name}" GIT_AUTHOR_EMAIL="${email}" GIT_COMMITTER_NAME="${name}" GIT_COMMITTER_EMAIL="${email}" git commit -F msg.txt`;
  return hookRun(commitHook, { tool_name: 'Bash', tool_input: { command: cmd }, cwd: path.join(work, 'proj') });
}
expect('14 a layer role\'s own pair is accepted', commit('test-scribe-user', 'test-scribe@example.local'), 'allow');
expect('14 a core role\'s pair is accepted as before', commit('test-coder', 'test-coder@example.local'), 'allow');
expect('14 one role\'s name with another\'s email is refused', commit('test-scribe-user', 'test-coder@example.local'), 'deny');
expect('14 an identity that matches no row is refused as before', commit('test-lurker', 'test-lurker@example.local'), 'deny');
for (const f of ['commit-identity-guard.cjs', 'push-credential-guard.cjs', 'identity-table.cjs']) {
  const src = fs.readFileSync(path.join(repoRoot, 'tooling', 'hooks', f), 'utf8');
  // a core execution role name as a string literal is a list of roles in the making (the Architect literal is a
  // semantic exemption of the push guard, not a list); comments quote names in backticks
  const hit = /['"](coder|devops|reviewer|runner|tech-writer|qa)['"]/.exec(src);
  if (hit) fail(`14 ${f} keeps no list of role names`, `found ${hit[0]}`);
}

if (failures.length) { process.stderr.write(failures.join('\n') + '\n'); process.exit(1); }
JS

OUT="$(node "$WORK_DIR/harness.cjs" "$WORK_DIR" "$REPO_ROOT" "$C" "$S" 2>&1)" || {
  printf '%s\n' "$OUT" >&2
  echo "FAILED: layer-role guard cases" >&2
  exit 1
}
echo "OK: the dispatch guard, the role-skill gate and the identity guards treat a selected layer's roles like core roles and ignore an unselected layer's (cases 11, 14, 15)"

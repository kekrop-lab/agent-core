#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for the MCP server's view of the roles a selected layer ships: the role set (`ROLES`),
# the per-role policy grant, the server launch validation and the consistency checks. Node-level against real
# copies of tooling/ placed like a consumer's `.claude/tooling` (the vendored layout) and like this repository's
# source tree, with fixture layer roles (tests/lib/layer-role-runtime-fixture.sh); no bootstrap run.
#
# Facts covered:
#   MCP-LROLE-4   ROLES is the seven core roles, then the roles of the selected layers in manifest order; a
#                 consumer reads the vendored manifests of the layers its `# layers:` line records, the source
#                 tree every layer with a manifest; a layer that is not selected is never read
#   MCP-LROLE-5   MCP_GITLAB_ROLE=<layer role> is accepted exactly when its layer is selected and reads
#                 <secrets dir>/<role>.pat, a role no selected layer declares is refused by name, a missing PAT
#                 file is never replaced by another role's, an invalid manifest fails the launch naming the layer
#   MCP-LROLE-6   the policy grants a layer role exactly its declared set (read tools + base + add - remove),
#                 refuses every other tool with a core role's refusal, keeps the Architect unchanged and applies
#                 the narrowing of the base to the tools the layer role holds
#                 (a declared tool that no core role holds fails the policy load instead of being granted)
#   MCP-LROLE-7   the consistency checks cover the declared sets and name the layer role and the tool
#   MCP-LROLE-10  a layer role's `roles` entry in the project config has a core role's shape and is validated
#                 like one; the entry of a role outside the set is inert
#   MCP-LROLE-15  with no layer that ships roles, ROLES is the same array in the same order and the matrix has
#                 the core roles only
#   MCP-ID-1      the launch validation reads ROLES from policy.cjs: unset is a fail-stop, an unknown value is
#                 refused by name
#   MCP-CONF-6    the role map of the config takes a layer role's key
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the tests-core CI job (POSIX tools
# only). Needs bash, node on PATH; no network.
#
# Usage: bash tests/layer-role-policy.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"
. "$SCRIPT_DIR/lib/layer-role-runtime-fixture.sh"

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/layer-role-policy-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# A consumer-shaped tree (the vendored layout: policy at .claude/tooling/mcp-gitlab/policy.cjs, manifests at
# .claude/stack/<layer>/layer.json, the selection in .claude/instructions.yml) and a source-shaped one.
C="$WORK_DIR/consumer"
mkdir -p "$C/.claude"
cp -R "$REPO_ROOT/tooling" "$C/.claude/tooling"
rt_layers "$C/.claude"
S="$WORK_DIR/source"
mkdir -p "$S"
cp -R "$REPO_ROOT/tooling" "$S/tooling"
cp -R "$REPO_ROOT/core" "$S/core"
rt_layers "$S"
# a layer directory without a manifest ships no roles in the source tree
mkdir -p "$S/stack/fixplain"
printf '# plain\n' > "$S/stack/fixplain/note.md"

printf '# instructions\n# layers: core,tooling,stack/fixtools\n' > "$C/.claude/instructions.yml"

cat > "$WORK_DIR/harness.cjs" <<'JS'
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [, , work, repoRoot, consumer, source] = process.argv;
const failures = [];
const fail = (label, msg) => failures.push(`FAIL [${label}]: ${msg}`);
const eq = (label, want, got) => { if (JSON.stringify(want) !== JSON.stringify(got)) fail(label, `expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`); };
const has = (label, text, frag) => { if (!String(text).includes(frag)) fail(label, `lacks [${frag}] in: ${text}`); };

const CORE = ['architect', 'coder', 'devops', 'tech-writer', 'reviewer', 'qa', 'runner'];

// One probe = one fresh node process (the policy reads its manifests at load). Returns parsed JSON or { loadError }.
fs.writeFileSync(path.join(work, 'probe.cjs'), `
const path = require('path');
const policyPath = process.argv[2];
let policy;
try { policy = require(policyPath); } catch (e) { process.stdout.write(JSON.stringify({ loadError: e.message })); process.exit(0); }
const asks = JSON.parse(process.argv[3] || '[]');
const toolsDir = path.join(path.dirname(policyPath), 'tools');
const toolNames = require('fs').readdirSync(toolsDir).filter((n) => n.endsWith('.cjs')).map((n) => require(path.join(toolsDir, n)).name);
const out = {
  roles: policy.ROLES,
  layerRoles: policy.LAYER_ROLES,
  matrixRoles: Object.keys(policy.ROLE_TOOL_MATRIX),
  read: policy.READ_TOOLS,
  permitted: {},
  checks: asks.map(([role, tool, args]) => { const r = policy.checkToolPermission(role, tool, args, {}); return { role, tool, ok: r.ok, rule: r.rule, reason: r.reason }; }),
  archOnly: policy.checkArchitectOnlyToolsConsistency({ toolNames }),
  registered: policy.checkToolModulesRegistered({ toolNames }),
};
for (const r of policy.ROLES) out.permitted[r] = policy.permittedToolsFor(r);
// MCP-LROLE-7: a declared set that breaks a consistency check fails it naming the layer role and the tool.
const bad = Object.assign({}, policy.ROLE_TOOL_MATRIX, { scribe: { reads: true, layer: 'stack/fixtools', tools: { status_transition: null, ghost_tool: null } } });
out.badArch = policy.checkArchitectOnlyToolsConsistency({ roleToolMatrix: bad, toolNames });
out.badReg = policy.checkToolModulesRegistered({ roleToolMatrix: bad, toolNames });
process.stdout.write(JSON.stringify(out));
`);
function probe(policyPath, asks) {
  const out = execFileSync(process.execPath, [path.join(work, 'probe.cjs'), policyPath, JSON.stringify(asks || [])], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(out);
}
const CP = path.join(consumer, '.claude', 'tooling', 'mcp-gitlab', 'policy.cjs');
const SP = path.join(source, 'tooling', 'mcp-gitlab', 'policy.cjs');
const setLayers = (line) => fs.writeFileSync(path.join(consumer, '.claude', 'instructions.yml'), `# instructions\n# layers: ${line}\n`);

const READ = probe(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'policy.cjs')).read;
const asks = [
  // [role, tool, args]
  ['scribe', 'work_item_get', {}],            // a read tool: every role
  ['scribe', 'handoff_signal', {}],           // base (tech-writer)
  ['scribe', 'mr_thread_reply', {}],          // base
  ['scribe', 'mr_create', { draft: true }],   // base, narrowed to draft
  ['scribe', 'mr_create', { draft: false }],  // base, narrowing applies like to a core role
  ['scribe', 'mr_thread_create', {}],         // added
  ['scribe', 'mr_update', { draft: true }],   // removed
  ['scribe', 'mr_thread_resolve', {}],        // neither added nor in the base
  ['scribe', 'status_transition', {}],        // Architect-only
  ['scribe', 'mr_merge', {}],                 // Architect-only
  ['tech-writer', 'mr_update', { draft: true }], // the base role itself is unchanged
  ['lurker', 'work_item_get', {}],
  ['lurker', 'handoff_signal', {}],           // no tools at all: no write tool
  ['lurker', 'mr_create', { draft: true }],
  ['architect', 'status_transition', {}],     // the Architect is unchanged
  ['architect', 'mr_merge', {}],
];

// ---- consumer, layer fixtools selected -----------------------------------------------------------------------
let p = probe(CP, asks);
eq('4 consumer: ROLES = core, then the selected layer roles in manifest order', CORE.concat(['scribe', 'lurker']), p.roles);
eq('4 consumer: LAYER_ROLES names each role and its layer', [{ name: 'scribe', layer: 'stack/fixtools' }, { name: 'lurker', layer: 'stack/fixtools' }], p.layerRoles);
eq('4 a layer that is not selected adds nothing (labeler is in fixtools2)', false, p.roles.includes('labeler'));
eq('6 scribe holds exactly the read tools + base + add - remove', READ.concat(['handoff_signal', 'mr_create', 'mr_thread_reply', 'mr_thread_create']), p.permitted.scribe);
eq('6 lurker holds exactly the read tools', READ, p.permitted.lurker);
eq('6 the base role is unchanged', READ.concat(['handoff_signal', 'mr_create', 'mr_update', 'mr_thread_reply']), p.permitted['tech-writer']);
eq('6 the Architect keeps blanket access', ['*'], p.permitted.architect);
const verdict = (role, tool, i) => p.checks.filter((c) => c.role === role && c.tool === tool)[i || 0];
for (const [role, tool, i, ok] of [
  ['scribe', 'work_item_get', 0, true], ['scribe', 'handoff_signal', 0, true], ['scribe', 'mr_thread_reply', 0, true],
  ['scribe', 'mr_create', 0, true], ['scribe', 'mr_create', 1, false], ['scribe', 'mr_thread_create', 0, true],
  ['scribe', 'mr_update', 0, false], ['scribe', 'mr_thread_resolve', 0, false], ['scribe', 'status_transition', 0, false],
  ['scribe', 'mr_merge', 0, false], ['tech-writer', 'mr_update', 0, true], ['lurker', 'work_item_get', 0, true],
  ['lurker', 'handoff_signal', 0, false], ['lurker', 'mr_create', 0, false], ['architect', 'status_transition', 0, true],
  ['architect', 'mr_merge', 0, true],
]) {
  const v = verdict(role, tool, i);
  eq(`6 ${role} / ${tool}${i ? ' (second ask)' : ''} -> ${ok ? 'allowed' : 'refused'}`, ok, v && v.ok);
}
// a refusal is a core role's refusal: the default-deny one, or the narrowing one, with the role and tool named
{
  const v = verdict('scribe', 'mr_thread_resolve');
  eq('6 a tool outside the set is refused by the permission rule', 'permission', v.rule);
  has('6 the refusal names the role', v.reason, 'role "scribe"');
  has('6 the refusal names the tool', v.reason, '"mr_thread_resolve"');
  eq('6 same ask of a core role that lacks it gets the same rule', 'permission', probe(CP, [['tech-writer', 'mr_thread_resolve', {}]]).checks[0].rule);
  eq('6 the narrowing refusal of the base applies', 'permission-narrow', verdict('scribe', 'mr_create', 1).rule);
  eq('6 and is the one the core role gets', verdict('scribe', 'mr_create', 1).rule, probe(CP, [['tech-writer', 'mr_create', { draft: false }]]).checks[0].rule);
}
eq('7 the Architect-only consistency check holds for the real declared sets', true, p.archOnly.ok);
eq('7 the registered-module check holds for the real declared sets', true, p.registered.ok);
eq('7 a declared set holding an Architect-only tool fails the check', false, p.badArch.ok);
has('7 the failure names the layer role', p.badArch.reason, 'layer role scribe');
has('7 the failure names the tool', p.badArch.reason, '"status_transition"');
eq('7 a declared set naming an unregistered tool fails the check', false, p.badReg.ok);
has('7 the failure names the tool and the layer role', p.badReg.reason, 'ghost_tool (held by layer role scribe)');

// ---- both layers selected: manifest order follows the `# layers:` line ------------------------------------------
setLayers('core,tooling,stack/fixtools2,stack/fixtools');
p = probe(CP, [['labeler', 'mr_label_verify', { action: 'add', label: 'review::approved' }], ['labeler', 'mr_thread_resolve', {}], ['labeler', 'mr_thread_create', {}], ['reviewer', 'mr_label_verify', { action: 'add', label: 'review::approved' }]]);
eq('4 the order is the order of the layers line, then manifest order', CORE.concat(['labeler', 'scribe', 'lurker']), p.roles);
eq('6 labeler = reviewer minus mr_thread_resolve', READ.concat(['handoff_signal', 'mr_thread_create', 'mr_thread_reply', 'mr_label_verify']), p.permitted.labeler);
eq('6 a removed tool is refused', false, p.checks[1].ok);
eq('6 a kept tool is allowed', true, p.checks[2].ok);
// the verify label belongs to the sign-off roles: a layer role holding the tool has none to add
eq('6 mr_label_verify is held by labeler but refused for lack of a verify label', false, p.checks[0].ok);
eq('6 as a narrowing refusal', 'permission-narrow', p.checks[0].rule);
has('6 which says so', p.checks[0].reason, 'no verify label');
eq('6 the core reviewer still may', true, p.checks[3].ok);

// ---- deselected: a manifest on disk of a layer the line does not record is never read -----------------------------
setLayers('core,tooling');
p = probe(CP);
eq('4 deselected layers: ROLES is the core array in the core order', CORE, p.roles);
eq('15 and the matrix holds the core roles only', ['coder', 'devops', 'tech-writer', 'reviewer', 'qa', 'runner'], p.matrixRoles);
eq('15 and no layer role is reported', [], p.layerRoles);
setLayers('core,tooling,stack/fixplain');
eq('15 a selected layer without a manifest ships no roles', CORE, probe(CP).roles);

// ---- the same, read from this repository's source tree ------------------------------------------------------------
p = probe(SP, [['scribe', 'mr_thread_create', {}]]);
eq('4 source tree: every layer with a manifest counts as selected', CORE.concat(['scribe', 'lurker', 'labeler']), p.roles);
eq('4 source tree: a layer directory without a manifest ships nothing', false, p.roles.includes('fixplain'));
eq('6 source tree: the declared set is granted', true, p.checks[0].ok);
// a layer of this repository that ships roles later only appends to the core array
eq('15 this repository: the core roles come first, in the core order', CORE, probe(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'policy.cjs')).roles.slice(0, 7));

// ---- a manifest that cannot be read fails the launch, naming the layer ---------------------------------------------
setLayers('core,tooling,stack/fixtools');
const manifestPath = path.join(consumer, '.claude', 'stack', 'fixtools', 'layer.json');
const good = fs.readFileSync(manifestPath, 'utf8');
fs.writeFileSync(manifestPath, '{ "roles": [ \n');
p = probe(CP);
has('5 an invalid manifest fails the load', p.loadError, 'stack/fixtools/layer.json');
has('5 and says the role set is unknown', p.loadError, 'role set is unknown');
fs.writeFileSync(manifestPath, JSON.stringify({ roles: [{ name: 'coder', skill: 'a', agent: 'b', patterns: 'c' }] }));
p = probe(CP);
has('5 a role named like a core role fails the load', p.loadError, 'role name "coder" declared by stack/fixtools/layer.json');
fs.writeFileSync(manifestPath, JSON.stringify({ roles: [{ name: 'scribe', skill: 'a', agent: 'b', patterns: 'c', tools: { like: 'architect' } }] }));
p = probe(CP);
has('5 a tools declaration that is not valid fails the load', p.loadError, '"like"');
fs.writeFileSync(manifestPath, JSON.stringify({ roles: [{ name: 'scribe', skill: 'a', agent: 'b', patterns: 'c', tools: { add: ['ghost_tool'] } }] }));
p = probe(CP);
has('6 a declared tool no core role holds fails the load (fail closed, never granted unnarrowed)', p.loadError, 'layer role "scribe" declares "ghost_tool", which no core role holds');
fs.writeFileSync(manifestPath, good);

// ---- the server launch: MCP_GITLAB_ROLE, the PAT file, no fallback ----------------------------------------------------
fs.writeFileSync(path.join(work, 'launch.cjs'), `
const path = require('path');
const dir = path.join(process.argv[2], '.claude', 'tooling', 'mcp-gitlab');
const ctx = require(path.join(dir, 'context.cjs'));
const gitlab = require(path.join(dir, 'gitlab.cjs'));
const r = {};
try { r.context = ctx.resolveContext(); } catch (e) { r.contextError = e.message; }
if (r.context) {
  try { const c = gitlab.createClient({ host: r.context.host, role: r.context.role, secretsDir: r.context.secretsDir }); r.client = typeof c === 'object'; } catch (e) { r.clientError = e.message; }
}
process.stdout.write(JSON.stringify(r));
`);
function launch(role, secrets) {
  const env = Object.assign({}, process.env, { MCP_GITLAB_HOST: 'http://127.0.0.1:1', MCP_GITLAB_PROJECT_ID: '7', MCP_GITLAB_SECRETS_DIR: secrets });
  if (role === null) delete env.MCP_GITLAB_ROLE; else env.MCP_GITLAB_ROLE = role;
  return JSON.parse(execFileSync(process.execPath, [path.join(work, 'launch.cjs'), consumer], { encoding: 'utf8', env }));
}
const secrets = path.join(work, 'secrets');
fs.mkdirSync(secrets, { recursive: true });
fs.writeFileSync(path.join(secrets, 'scribe.pat'), 'glpat-scribe\n');
fs.writeFileSync(path.join(secrets, 'coder.pat'), 'glpat-coder\n');
fs.writeFileSync(path.join(secrets, 'agent.pat'), 'glpat-agent\n');
let l = launch('scribe', secrets);
eq('5 a selected layer role launches and builds its client from its own PAT file', true, l.client);
l = launch('lurker', secrets);
eq('5 a selected layer role without a PAT file is a fail-stop naming that file', undefined, l.client);
has('5 the error names the missing role file', l.clientError, 'lurker.pat');
eq('5 and does not fall back to another role\'s or the shared PAT', false, /glpat/.test(JSON.stringify(l)));
l = launch('labeler', secrets);
eq('5 a role of a layer that is not selected is refused at startup', undefined, l.context);
has('5 by name', l.contextError, '"labeler"');
has('5 listing the roles it does know', l.contextError, '"scribe"');
l = launch('nobody', secrets);
has('ID-1 an unknown value is refused by name', l.contextError, '"nobody"');
l = launch(null, secrets);
has('ID-1 an unset role is a fail-stop', l.contextError, 'MCP_GITLAB_ROLE');
l = launch('coder', secrets);
eq('ID-1 a core role launches as before', true, l.client);

// ---- the project config: a layer role's key has a core role's shape ------------------------------------------------------
fs.writeFileSync(path.join(work, 'config.cjs'), `
const policy = require(process.argv[2]);
const base = { schema: 'kekrop-mcp-gitlab-config/1', host: 'http://x', projectPath: 'g/p', projectId: 3, defaultBranch: 'main', labels: { repo: 'repo::x' } };
const run = (roles) => { const r = policy.validateProjectConfig(Object.assign({}, base, { roles })); return { ok: r.ok, reason: r.reason }; };
process.stdout.write(JSON.stringify({
  withLayerRole: run({ coder: { username: 'u', patFile: 'p' }, scribe: { username: 'kekrop-scribe', patFile: '.claude/secrets/gitlab/scribe.pat', email: 'scribe@example.invalid' } }),
  badEmail: run({ scribe: { username: 'u', patFile: 'p', email: 'not-an-email' } }),
  leftover: run({ coder: { username: 'u', patFile: 'p' }, ghost: { username: 'u', patFile: 'p' } }),
}));
`);
const cfg = JSON.parse(execFileSync(process.execPath, [path.join(work, 'config.cjs'), CP], { encoding: 'utf8' }));
eq('10 a layer role key with {username, patFile, email} is valid', true, cfg.withLayerRole.ok);
eq('10 its optional email is validated like a core role\'s', false, cfg.badEmail.ok);
has('10 naming the key', cfg.badEmail.reason, 'roles.scribe.email');
eq('10 the entry of a role outside the set is inert, never an error', true, cfg.leftover.ok);

if (failures.length) { process.stderr.write(failures.join('\n') + '\n'); process.exit(1); }
JS

OUT="$(node "$WORK_DIR/harness.cjs" "$WORK_DIR" "$REPO_ROOT" "$C" "$S" 2>&1)" || {
  printf '%s\n' "$OUT" >&2
  echo "FAILED: layer-role policy cases" >&2
  exit 1
}
echo "OK: the MCP policy grants a layer role exactly its declared tool set; ROLES, the launch validation, the config shape and the consistency checks cover the selected layers' roles (cases 4-7, 10, 15, ID-1)"

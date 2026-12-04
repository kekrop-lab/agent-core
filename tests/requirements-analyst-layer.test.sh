#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for what the `stack/requirements` layer declares for the Analyst role and the kind `requirements`: the
# manifest (stack/requirements/layer.json), the role files it names, the tool set, the banner, the role text, the
# kind and its route, the routing rows of the layer index and the budget entries. Node-level: the manifest is read by
# the one reader bootstrap and the MCP server use (tooling/layer-roles.cjs, tooling/mcp-gitlab/policy.cjs); the
# preflight runs against a scratch git copy of the working tree. No bootstrap run, no network.
#
#   A  the manifest entry and the files it names; the patterns template leaves the project specifics open
#   B  installed with the layer, absent without it; the role is known to the MCP server and reads its own PAT
#   C  the MCP tool set: the Tech-Writer's, one server prefix in the agent definition
#   D  the banner, the contract section of the agent definition, the hook wiring
#   E  the role text: the four challenges, statuses, the approval record, no record means no approval
#   F  the kind `requirements`, its route and the layer index rows; no core file names the layer
#   G  the Reviewer's checklist; the budget entries
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list.
# Needs bash, git and node on PATH.
#
# Usage: bash tests/requirements-analyst-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/requirements/analyst.md):
#   REQ-ANL-2  the manifest declares the Analyst with skill, agent, patterns and hook; project specifics stay placeholders
#   REQ-ANL-3  the tool set is the Tech-Writer's; the agent definition grants exactly one mcp__mcp-gitlab- prefix
#   REQ-ANL-4  the identity row of the role is provisioned and the server reads analyst.pat (provisioning: requirements-analyst-provision.test.sh)
#   REQ-ANL-5  the Analyst stamps the banner [Claude Log | Analyst] through the manifesto's Silent Mode rule; its skill carries no banner line of its own
#   REQ-ANL-6  the contract section of the agent definition equals the skill body
#   REQ-ANL-7  the four challenges; the requirement is written after the owner's answer
#   REQ-ANL-8  draft by default; approved only on the owner's recorded approval, quoted in the final message
#   REQ-ANL-9  the form of the approval record
#   REQ-ANL-12 the hook is the single block-style frontmatter entry of the agent and nothing is wired in settings
#   REQ-ANL-14 the kind requirements follows chore, route Analyst then Reviewer
#   REQ-ANL-15 the Reviewer's checklist for the approval records and the write set
#   REQ-ANL-20 the budget entries exist and the core budget passes
#   REQ-ANL-21 the index rows
#   REQ-ANL-22 the record is read on the parent Issue; no record means no approval
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/requirements-analyst-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# The scratch source for the preflight: the working-tree copy of core/, tooling/ and the two layers, committed.
SRC="$WORK_DIR/src"
mkdir -p "$SRC/stack"
cp -R "$REPO_ROOT/core" "$SRC/core"
cp -R "$REPO_ROOT/tooling" "$SRC/tooling"
cp -R "$REPO_ROOT/stack/requirements" "$SRC/stack/requirements"
cp -R "$REPO_ROOT/stack/docs" "$SRC/stack/docs"
git -C "$SRC" init -q
git -C "$SRC" config core.autocrlf false
git -C "$SRC" add -A >/dev/null 2>&1
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.invalid \
  GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.invalid \
  git -C "$SRC" -c commit.gpgsign=false commit -q -m "fixture source"

cat > "$WORK_DIR/harness.cjs" <<'JS'
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const [, , repoRoot, work, src] = process.argv;
const lr = require(path.join(repoRoot, 'tooling', 'layer-roles.cjs'));
const policy = require(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'policy.cjs'));
const gitlab = require(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'gitlab.cjs'));
const LAYER = path.join(repoRoot, 'stack', 'requirements');
const failures = [];
let cases = 0;
function check(label, ok, detail) {
  cases++;
  if (!ok) failures.push(`FAIL [${label}]: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}
const { readText } = require(path.join(repoRoot, 'tests', 'lib', 'read-text.cjs'));
const read = (...p) => readText(path.join(...p));
const manifestText = read(LAYER, 'layer.json');
const manifest = JSON.parse(manifestText);

function preflight(layers) {
  return execFileSync(process.execPath, [path.join(repoRoot, 'tooling', 'layer-roles.cjs'), 'preflight', '--source', src, '--tag', 'HEAD', '--layers', layers], { encoding: 'utf8' });
}
// A consumer project: the recorded layers and, for a selected layer, its vendored manifest.
function consumer(name, layersLine, withManifest) {
  const dir = path.join(work, name);
  fs.mkdirSync(path.join(dir, '.claude', 'stack', 'requirements'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'instructions.yml'), `# layers: ${layersLine}\n`);
  if (withManifest) fs.writeFileSync(path.join(dir, '.claude', 'stack', 'requirements', 'layer.json'), manifestText);
  return dir;
}

// ---- A: the manifest -----------------------------------------------------------------------
const entry = (manifest.roles || []).find((e) => e.name === 'analyst');
check('REQ-ANL-2 a role entry named analyst', !!entry, manifest);
for (const f of ['skill', 'agent', 'patterns', 'hook']) {
  check(`REQ-ANL-2 the entry names ${f} and the file exists`, entry && typeof entry[f] === 'string' && fs.existsSync(path.join(LAYER, entry[f])), entry && entry[f]);
}
let entries = [];
try {
  entries = lr.validateManifest('stack/requirements', manifestText, (rel) => fs.existsSync(path.join(LAYER, rel)));
  check('REQ-ANL-2 the shipped manifest validates', entries.some((e) => e.name === 'analyst'), entries);
  lr.checkHookWiring('stack/requirements', entries.find((e) => e.name === 'analyst'), read(LAYER, entry.agent));
  check('REQ-ANL-2 the agent file carries the hook entry the manifest requires', true);
} catch (e) {
  check('REQ-ANL-2 the shipped manifest and its hook wiring validate', false, e.message);
}
check('REQ-ANL-2 the layer still requires stack/docs', JSON.stringify(manifest.requires) === '["stack/docs"]', manifest.requires);
const patterns = read(LAYER, entry.patterns);
for (const key of ['Who the product owner is', 'Language the requirements', 'Terms of the product']) {
  const line = patterns.split('\n').find((l) => l.startsWith('* ') && l.includes(key));
  check(`REQ-ANL-2 the template leaves "${key}" a placeholder`, !!line && /<[^>]+>/.test(line), line);
}

// ---- B: installed with the layer, absent without it ------------------------------------------
const withLayer = preflight('core,tooling,stack/requirements').split('\n').filter(Boolean);
const dests = withLayer.map((l) => l.split('\t')[2]);
for (const d of ['.claude/skills/analyst/SKILL.md', '.claude/agents/analyst.md', '.claude/templates/project_patterns/analyst.md']) {
  check(`REQ-ANL-2 installed with the layer: ${d}`, dests.includes(d), dests.filter((x) => /analyst|layer\.json/.test(x)));
}
const without = preflight('core,tooling').split('\n').filter(Boolean);
check('REQ-ANL-2 absent without the layer: nothing of the Analyst is installed', !without.some((l) => /analyst/.test(l)), without.filter((l) => /analyst/.test(l)));
check('REQ-ANL-2 the role set of a consumer with the layer has the Analyst', lr.rolesOfConsumer(consumer('with', 'core,tooling,stack/docs,stack/requirements', true)).map((e) => e.name).includes('analyst'), 'with');
check('REQ-ANL-2 the role set of a consumer without the layer has none', lr.rolesOfConsumer(consumer('without', 'core,tooling', false)).length === 0, 'without');
// REQ-ANL-4: the server knows the role and reads analyst.pat; the identity row is provisioned by the existing tooling.
check('REQ-ANL-4 the MCP server counts analyst among its roles', policy.ROLES.includes('analyst'), policy.ROLES);
const secrets = path.join(work, 'secrets');
fs.mkdirSync(secrets, { recursive: true });
fs.writeFileSync(path.join(secrets, 'analyst.pat'), 'glpat-analyst-stub\n');
let clientErr = null;
try { gitlab.createClient({ host: 'http://127.0.0.1:1', role: 'analyst', secretsDir: secrets }); } catch (e) { clientErr = e; }
check('REQ-ANL-4 a client for the role reads analyst.pat', clientErr === null, clientErr && clientErr.message);
const emptySecrets = path.join(work, 'secrets-empty');
fs.mkdirSync(emptySecrets, { recursive: true });
let missingErr = null;
try { gitlab.createClient({ host: 'http://127.0.0.1:1', role: 'analyst', secretsDir: emptySecrets }); } catch (e) { missingErr = e; }
check('REQ-ANL-4 without analyst.pat (and agent.pat) the client fails naming analyst.pat', missingErr !== null && /analyst\.pat/.test(missingErr.message), missingErr && missingErr.message);

// ---- C: the tool set -----------------------------------------------------------------------------
check('REQ-ANL-3 the tools declaration is {"like":"tech-writer"} and nothing else', JSON.stringify(entry.tools) === '{"like":"tech-writer"}', entry.tools);
const analystTools = policy.permittedToolsFor('analyst').slice().sort();
const writerTools = policy.permittedToolsFor('tech-writer').slice().sort();
check('REQ-ANL-3 the Analyst holds exactly the Tech-Writer\'s tools', analystTools.length > 0 && JSON.stringify(analystTools) === JSON.stringify(writerTools), { analystTools, writerTools });
check('REQ-ANL-3 it holds no Architect-only tool', policy.ARCHITECT_ONLY_TOOLS.every((t) => !analystTools.includes(t)), analystTools);
check('REQ-ANL-3 it holds the read tools of every role', policy.READ_TOOLS.every((t) => analystTools.includes(t)), analystTools);
check('REQ-ANL-3 a tool outside the set is refused', policy.checkToolPermission('analyst', 'mr_merge', {}, {}).ok === false, 'mr_merge');
const agentText = read(LAYER, entry.agent);
const agentFm = agentText.split('\n---\n')[0];
check('REQ-ANL-3 the tools line names exactly one mcp__mcp-gitlab- prefix, mcp__mcp-gitlab-analyst', /^tools: .*mcp__mcp-gitlab-analyst\s*$/m.test(agentFm) && (agentFm.match(/mcp__mcp-gitlab-/g) || []).length === 1, agentFm.split('\n').filter((l) => /^tools:/.test(l)));
check('REQ-ANL-3 and no other server prefix anywhere in the agent definition\'s tool grants', !/mcp__mcp-gitlab-(?!analyst\b)/.test(agentText.split('## Role contract')[0].replace(/`mcp__mcp-gitlab-analyst`/g, '')), 'prefix');

// ---- D: the banner, the contract, the hook wiring -------------------------------------------------
const skillText = read(LAYER, entry.skill);
const banner = entry.name.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
check('REQ-ANL-5 the banner name of the role analyst is Analyst', banner === 'Analyst', banner);
for (const f of [entry.skill, entry.agent]) {
  const text = read(LAYER, f);
  check(`REQ-ANL-5 ${f} carries no banner line of its own (the Silent Mode rule of the manifesto stamps [Claude Log | Analyst])`, !text.includes('[Claude Log | Analyst]'), f);
  check(`REQ-ANL-5 ${f} is titled as the role Analyst`, /^# Role: Analyst\b/m.test(text), f);
  check(`REQ-ANL-5 ${f} stamps no other role's banner`, !/\[Claude Log \| (?!Analyst\]|<Role>\])/.test(text), f);
}
const skillBody = skillText.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^\n+/, '');
const agentContract = agentText.split('\n## Role contract\n')[1] || '';
check('REQ-ANL-6 the agent\'s generated contract section is the skill\'s body, byte for byte', agentContract.replace(/^\n+/, '').replace(/^Generated before release[^\n]*\n\n/, '') === skillBody, 'contract differs from SKILL.md');
const hookItems = lr.frontmatterPreToolUse(agentText);
check('REQ-ANL-12 the agent carries exactly one PreToolUse entry on the file-writing tools', hookItems.length === 1 && hookItems[0].matcher === 'Write|Edit|MultiEdit|NotebookEdit' && hookItems[0].commands.join('|') === 'node "$CLAUDE_PROJECT_DIR/.claude/stack/requirements/hooks/analyst-write-boundary.cjs"', hookItems);
check('REQ-ANL-12 in block style', /hooks:\n  PreToolUse:\n    - matcher: "Write\|Edit\|MultiEdit\|NotebookEdit"\n      hooks:\n        - type: command\n/.test(agentFm + '\n'), agentFm);
check('REQ-ANL-12 this repository\'s settings.json names no Analyst hook', !/analyst-write-boundary/.test(read(repoRoot, '.claude', 'settings.json')), 'settings');
const others = fs.readdirSync(path.join(repoRoot, 'core', 'agents')).filter((f) => /analyst-write-boundary/.test(read(repoRoot, 'core', 'agents', f)));
check('REQ-ANL-12 no core agent file mentions the hook', others.length === 0, others);

// ---- E: the role text -------------------------------------------------------------------------------
check('REQ-ANL-7 the skill names the four challenges', ['contradiction between requirements', 'an error state, an empty state, a permission or a limit', 'wording that no test could decide', 'names no concrete standard and no measurable target'].every((s) => skillText.includes(s)), skillText);
check('REQ-ANL-7 the requirement is written only after the owner has answered, the answer recorded as the wording', /Write the requirement only after the owner has answered, and record the answer as the requirement's wording/.test(skillText), skillText);
check('REQ-ANL-8 a new or reworked requirement carries draft', /Every requirement you add or rework carries `- \*\*status:\*\* draft`/.test(skillText), skillText);
check('REQ-ANL-8 approved only on the owner\'s record, quoted in the final message', /Set `approved` only when the Issue that is the parent of your Task carries the owner's approval record/.test(skillText) && /Your final message quotes each record you relied on/.test(skillText), skillText);
check('REQ-ANL-9 the record names the requirement ID and quotes the owner; an agent\'s statement is not a record', /names the requirement ID and quotes the owner's approving words/.test(skillText) && /A statement by an agent that the owner approved is not a record/.test(skillText), skillText);
const reqDoc = read(LAYER, 'requirements.md');
const approvalSec = (reqDoc.split('<!-- id: approval-record -->')[1] || '').split('<!-- id: review-requirements -->')[0];
check('REQ-ANL-9 the layer document states the form of the record', /names each approved requirement by its ID and quotes the owner's approving words/.test(approvalSec) && /Only the owner's own word counts/.test(approvalSec) && /A later edit of a requirement needs a new record/.test(approvalSec), approvalSec);
check('REQ-ANL-22 the record is read on the parent Issue and no parent means no approval', /Take the parent with `work_item_get` and its comments with `comments_list`/.test(skillText) && /has no parent Issue/.test(skillText), skillText);
check('REQ-ANL-22 no record means draft, said in the final message and asked through the Task', /leave the requirement `draft`, say so in the final message and ask the owner through your Task/.test(skillText) && /Never set `approved` on a record you cannot quote/.test(skillText), skillText);
check('REQ-ANL-22 a record that cannot be found counts as absent', /or the record cannot be found, there is no approval/.test(skillText), skillText);
check('REQ-ANL-10 the role stops on a configuration refusal of the hook', /When the hook refuses with a configuration message/.test(skillText) && /STOP and report it/.test(skillText), skillText);
check('REQ-ANL-11 the lock goes through accept, never a file-writing tool', /written only by `node \.claude\/stack\/docs\/tooling\/docs-facts\.cjs accept <ID>`/.test(skillText), skillText);
check('REQ-ANL-11 the role writes no implementation fact, code or test', /Never write an implementation fact, code or a test/.test(skillText), skillText);

// ---- F: the kind and the index -----------------------------------------------------------------------
const kinds = lr.validateKinds('stack/requirements', manifestText, policy.KIND_VALUES).filter((k) => k.name === 'requirements');
check('REQ-ANL-14 one kind entry named requirements', kinds.length === 1, kinds);
check('REQ-ANL-14 the route is Analyst then Reviewer', JSON.stringify(kinds[0].route) === '["analyst","reviewer"]', kinds[0].route);
check('REQ-ANL-14 the label has a description', typeof kinds[0].description === 'string' && kinds[0].description.length > 0, kinds[0]);
check('REQ-ANL-14 the kind follows chore', kinds[0].follows === 'chore', kinds[0]);
check('REQ-ANL-14 the route has no Tech-Writer stage', !kinds[0].route.includes('tech-writer'), kinds[0].route);
check('REQ-ANL-14 every route element is a role of the project', (() => { try { lr.checkKindRoutes(lr.CORE_ROLES.concat('analyst'), [{ layer: 'stack/requirements', entries: kinds }]); return true; } catch (e) { return false; } })(), 'route');
check('REQ-ANL-14 a project that selects the layer accepts kind::requirements', lr.kindsOfConsumer(consumer('k-with', 'core,tooling,stack/docs,stack/requirements', true), policy.KIND_VALUES).some((k) => k.name === 'requirements'), 'k-with');
check('REQ-ANL-14 a project that does not select it does not', lr.kindsOfConsumer(consumer('k-without', 'core,tooling', true), policy.KIND_VALUES).length === 0, 'k-without');
check('REQ-ANL-14 the doc-first decisions resolve kind::requirements as chore', policy.effectiveKindOfLabel('kind::requirements', consumer('k-eff', 'core,tooling,stack/docs,stack/requirements', true)) === 'chore', 'effective');

const rows = read(LAYER, 'index.md').split('\n').filter((l) => /^\|/.test(l)).slice(2).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const rowsOf = (role) => rows.filter((r) => r[0] === role);
check('REQ-ANL-21 an architect row routes a kind::requirements Task to the routing text', rowsOf('architect').some((r) => r[2].startsWith('on-demand:') && r[2].includes('kind::requirements') && r[2].includes('requirements.md#routing')), rowsOf('architect'));
check('REQ-ANL-21 an architect row routes the approval record', rowsOf('architect').some((r) => r[2].startsWith('on-demand:') && r[2].includes('requirements.md#approval-record')), rowsOf('architect'));
check('REQ-ANL-21 the analyst has a row to the writing section', rowsOf('analyst').some((r) => r[1] === 'requirements.md' && r[2].startsWith('on-demand:') && r[2].includes('requirements.md#writing')), rowsOf('analyst'));
const reviewerRows = rowsOf('reviewer').filter((r) => r[2].includes('kind::requirements'));
check('REQ-ANL-21 exactly one reviewer row is triggered by the merge request of a kind::requirements Task', reviewerRows.length === 1 && reviewerRows[0][2].startsWith('on-demand:') && reviewerRows[0][2].includes('merge request of a `kind::requirements` Task') && reviewerRows[0][2].includes('requirements.md#review-requirements'), reviewerRows);
for (const r of rows.filter((x) => ['architect', 'analyst', 'reviewer', 'tech-writer'].includes(x[0]))) {
  for (const m of r[2].matchAll(/([a-z-]+\.md)#([a-z-]+)/g)) {
    check(`REQ-ANL-21 the anchor ${m[1]}#${m[2]} exists`, read(LAYER, m[1]).includes(`<!-- id: ${m[2]} -->`), r);
  }
}
check('REQ-ANL-21 the layer document carries no tracker number', !/(^|[^&\w])#\d+\b/.test(reqDoc), 'requirements.md');
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const leaking = walk(path.join(repoRoot, 'core'), []).filter((f) => /kind::requirements|requirements\.md#/.test(fs.readFileSync(f, 'utf8')));
check('REQ-ANL-21 no core file names kind::requirements or the layer\'s text', leaking.length === 0, leaking);
check('REQ-ANL-14 the manifest repeats no routing row', !/requirements\.md/.test(manifestText), 'layer.json');

// ---- G: the Reviewer's checklist and the budgets ---------------------------------------------------------
const review = reqDoc.split('<!-- id: review-requirements -->')[1] || '';
check('REQ-ANL-15 the checklist checks the approval record of every requirement newly approved', /approved\` at the head and was not \`approved\` at the base/.test(review) && /names its ID and quotes the owner/.test(review), review);
check('REQ-ANL-15 and that every diff path lies in the package or is the lock', /Every path the diff touches lies in the requirements package or is the lock/.test(review), review);
check('REQ-ANL-15 and that the wording passes the four challenges', /four challenges/.test(review), review);
check('REQ-ANL-22 a requirement approved with no record found is a failed item', /A record that cannot be found counts as absent; a requirement approved without one is a failed item/.test(review), review);
const budgets = JSON.parse(read(repoRoot, 'scripts', 'core-budgets.json'));
check('REQ-ANL-20 an analyst core budget entry', Number.isInteger(budgets.budgets.analyst) && budgets.budgets.analyst > 0, budgets.budgets);
check('REQ-ANL-20 an analyst tool payload entry', Number.isInteger(budgets.toolPayloads.analyst) && budgets.toolPayloads.analyst > 0, budgets.toolPayloads);
let budgetOut = '';
try {
  budgetOut = execFileSync(process.execPath, [path.join(repoRoot, 'scripts', 'check-core-budget.cjs')], { encoding: 'utf8' });
} catch (e) {
  budgetOut = 'FAILED: ' + (e.stdout || '') + (e.stderr || '');
}
check('REQ-ANL-20 the core budget check passes with the entries', /^OK: every core is within its size budget/m.test(budgetOut) && /\sanalyst\s/.test(budgetOut), budgetOut);

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`${cases} cases`);
JS

OUT="$(node "$WORK_DIR/harness.cjs" "$REPO_ROOT" "$WORK_DIR" "$SRC" 2>&1)" && RC=0 || RC=$?
if [ "$RC" -ne 0 ]; then
  echo "$OUT"
  echo "FAIL: requirements-analyst-layer.test.sh"
  exit 1
fi
echo "OK: requirements-analyst-layer.test.sh -- $OUT (REQ-ANL-2, REQ-ANL-3, REQ-ANL-4, REQ-ANL-5, REQ-ANL-6, REQ-ANL-7, REQ-ANL-8, REQ-ANL-9, REQ-ANL-12, REQ-ANL-14, REQ-ANL-15, REQ-ANL-20, REQ-ANL-21, REQ-ANL-22)"

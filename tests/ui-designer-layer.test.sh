#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for what the `stack/ui` layer declares for the Designer role and the kind `design`: the manifest
# (stack/ui/layer.json), the role files it names, the tool set, the banner, the kind and its route, and the
# routing rows of the layer index. Node-level: the layer's own manifest is read by the one reader the
# bootstrap and the MCP server use (tooling/layer-roles.cjs, tooling/mcp-gitlab/policy.cjs); the preflight
# runs against a scratch git copy of the working tree. No bootstrap run (tests/ui-designer-install.test.sh
# does the one real install), no network.
#
#   A  the manifest entry and the files it names; the patterns template leaves the project specifics open
#   B  installed with the layer, absent without it (the preflight's install list, the consumer role set)
#   C  the MCP tool set: the Tech-Writer's, plus the reading of a CI job artifact, nothing Architect-only
#   D  the session banner `[Claude Log | Designer]`
#   E  the kind `design`: label, followed core kind, route; accepted only while the layer is selected
#   F  the layer index: Architect rows (routing, cutting) and Designer rows, each pointing at an anchor that exists
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list.
# Needs bash, git and node on PATH.
#
# Usage: bash tests/ui-designer-layer.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
#
# Docs facts checked here (docs/ui/designer.md):
#   UI-DSG-2  — the manifest declares the Designer with skill, agent, patterns and hook; project specifics stay placeholders
#   UI-DSG-18 — the skill and the agent state the interactive mockup beside the static matrix
#   UI-DSG-3  — the tool set is the Tech-Writer's plus ui_screenshots_run (the reading of a CI job artifact is a read tool of every role)
#   UI-DSG-52 — the web layer text routed to the Designer gives the loop of ui_screenshots_run, with the full merge request pipeline as the verifier
#   UI-DSG-53 — the Designer names only the elements it changed
#   UI-DSG-55 — the baselines item of the checklist accepts a file equal to a proposed baseline of the on-demand job
#   UI-DSG-30 — the agent definition grants the harness tool Artifact and exactly one mcp__mcp-gitlab- prefix; no Skill call to publish
#   UI-DSG-31 — one artifact per design Task, republished to the same URL, the URL recorded in the merge request description
#   UI-DSG-32 — without the tool or on a failed publish: a Warning line with local paths, nothing extra committed
#   UI-DSG-33 — the routing text tells the Architect how option comparison reaches the user
#   UI-DSG-37 — the approval rule publishes the mockup folder through the Artifact tool's files and checks the published references after every publish
#   UI-DSG-4  — the Designer stamps the banner `[Claude Log | Designer]` through the manifesto's Silent Mode rule; its skill carries no banner line of its own
#   UI-DSG-10 — the kind `design` with the route Designer then Reviewer
#   UI-DSG-11 — the kind `design` follows `chore`
#   UI-DSG-24 — a reviewer row routes the merge request of a kind::design Task to the check that its diff stays inside the write set
#   UI-DSG-9  — the hook judges the file-writing tools only; the role text says so
#   UI-DSG-23 — the Architect's additions are index rows for the architect role, never core text
#   UI-SCB-5  — one on-demand architect row routes a look-changing merge request to design.md#look-acceptance; both name mr_look_accept and the changes page
#   UI-SCB-6  — the owner gets the link to the changes page and is asked for a verdict, never an element alone, a crop or PNG baselines
#   UI-SCB-7  — "look accepted" only after the owner's ok for that merge request, again after a later baseline change; the baseline commit is not the acceptance
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/ui-designer-layer-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# The scratch source for the preflight: the working-tree copy of core/, tooling/ and stack/ui, committed.
SRC="$WORK_DIR/src"
mkdir -p "$SRC/stack"
cp -R "$REPO_ROOT/core" "$SRC/core"
cp -R "$REPO_ROOT/tooling" "$SRC/tooling"
cp -R "$REPO_ROOT/stack/ui" "$SRC/stack/ui"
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
const LAYER = path.join(repoRoot, 'stack', 'ui');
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
  fs.mkdirSync(path.join(dir, '.claude', 'stack', 'ui'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'instructions.yml'), `# layers: ${layersLine}\n`);
  if (withManifest) fs.writeFileSync(path.join(dir, '.claude', 'stack', 'ui', 'layer.json'), manifestText);
  return dir;
}

// ---- A: the manifest -----------------------------------------------------------------------
const entry = (manifest.roles || []).find((e) => e.name === 'designer');
check('UI-DSG-2 a role entry named designer', !!entry, manifest);
for (const f of ['skill', 'agent', 'patterns', 'hook']) {
  check(`UI-DSG-2 the entry names ${f} and the file exists`, entry && typeof entry[f] === 'string' && fs.existsSync(path.join(LAYER, entry[f])), entry && entry[f]);
}
// The reader that bootstrap runs accepts the manifest and its frontmatter wiring.
let entries = [];
try {
  entries = lr.validateManifest('stack/ui', manifestText, (rel) => fs.existsSync(path.join(LAYER, rel)));
  check('UI-DSG-2 the shipped manifest validates', entries.some((e) => e.name === 'designer'), entries);
  lr.checkHookWiring('stack/ui', entries.find((e) => e.name === 'designer'), read(LAYER, entry.agent));
  check('UI-DSG-2 the agent file carries the hook entry the manifest requires', true);
} catch (e) {
  check('UI-DSG-2 the shipped manifest and its hook wiring validate', false, e.message);
}
const patterns = read(LAYER, entry.patterns);
for (const key of ['Target platforms', 'Brand', 'Locales', 'Breakpoints']) {
  const line = patterns.split('\n').find((l) => l.startsWith('* ') && l.includes(key));
  check(`UI-DSG-2 the template leaves "${key}" a placeholder`, !!line && /<[^>]+>/.test(line), line);
}
check('UI-DSG-2 the template names the render command as a placeholder', /Render command[\s\S]*<command>/.test(patterns), patterns);

// ---- B: installed with the layer, absent without it -------------------------------------------
const withLayer = preflight('core,tooling,stack/ui').split('\n').filter(Boolean);
const dests = withLayer.map((l) => l.split('\t')[2]);
for (const d of ['.claude/skills/designer/SKILL.md', '.claude/agents/designer.md', '.claude/templates/project_patterns/designer.md']) {
  check(`UI-DSG-2 installed with the layer: ${d}`, dests.includes(d), dests.filter((x) => /designer|layer\.json/.test(x)));
}
const without = preflight('core,tooling').split('\n').filter(Boolean);
check('UI-DSG-2 absent without the layer: nothing of the Designer is installed', !without.some((l) => /designer/.test(l)), without.filter((l) => /designer/.test(l)));
check('UI-DSG-2 the role set of a consumer with the layer has the Designer', lr.rolesOfConsumer(consumer('with', 'core,tooling,stack/ui', true)).map((e) => e.name).includes('designer'), 'with');
check('UI-DSG-2 the role set of a consumer without the layer has none', lr.rolesOfConsumer(consumer('without', 'core,tooling', false)).length === 0, 'without');
check('UI-DSG-2 a manifest left behind by a deselected layer is never read', lr.rolesOfConsumer(consumer('stale', 'core,tooling', true)).length === 0, 'stale');

// ---- C: the tool set -----------------------------------------------------------------------------
check('UI-DSG-3 the tools declaration is {"like":"tech-writer","add":["ui_screenshots_run"]} and nothing else', JSON.stringify(entry.tools) === '{"like":"tech-writer","add":["ui_screenshots_run"]}', entry.tools);
const designerTools = policy.permittedToolsFor('designer').slice().sort();
const writerTools = policy.permittedToolsFor('tech-writer').slice().sort();
check('UI-DSG-3 MCP-PIPE-11 the Designer holds exactly the Tech-Writer\'s tools plus ui_screenshots_run', JSON.stringify(designerTools) === JSON.stringify(writerTools.concat(['ui_screenshots_run']).sort()), { designerTools, writerTools });
check('UI-DSG-3 it holds ui_screenshots_run and the Tech-Writer does not', designerTools.includes('ui_screenshots_run') && !writerTools.includes('ui_screenshots_run'), designerTools);
check('UI-DSG-3 it holds job_artifact_get', designerTools.includes('job_artifact_get'), designerTools);
check('UI-DSG-3 it holds no Architect-only tool', policy.ARCHITECT_ONLY_TOOLS.every((t) => !designerTools.includes(t)), designerTools);
check('UI-DSG-3 job_artifact_get is a read tool every role holds, so the entry needs no add for it', !(entry.tools.add || []).includes('job_artifact_get') && policy.READ_TOOLS.includes('job_artifact_get'), 'READ_TOOLS');
check('UI-DSG-3 a tool outside the set is refused', policy.checkToolPermission('designer', 'mr_merge', {}, {}).ok === false, 'mr_merge');
const agentFm = read(LAYER, entry.agent).split('\n---\n')[0];
check('UI-DSG-3 the agent definition grants its own server only', /^tools: .*mcp__mcp-gitlab-designer\s*$/m.test(agentFm) && (agentFm.match(/mcp__mcp-gitlab-/g) || []).length === 1, agentFm.split('\n').filter((l) => /^tools:/.test(l)));

// UI-DSG-30: the harness tool Artifact is granted besides the one MCP prefix.
const toolsLine = agentFm.split('\n').find((l) => /^tools:/.test(l)) || '';
const toolItems = toolsLine.replace(/^tools:\s*/, '').split(',').map((s) => s.trim());
check('UI-DSG-30 the tools line names Artifact', toolItems.includes('Artifact'), toolsLine);
check('UI-DSG-30 it still names exactly one mcp__mcp-gitlab- prefix, its own', toolItems.filter((s) => s.startsWith('mcp__mcp-gitlab-')).join() === 'mcp__mcp-gitlab-designer' && (agentFm.match(/mcp__mcp-gitlab-/g) || []).length === 1, toolsLine);
const skillText = read(LAYER, entry.skill);
const approval = (skillText.split('<!-- id: approval -->')[1] || '').split('\n## Gate and commits')[0];
check('UI-DSG-30 the approval rule names the Artifact tool and no Skill call', approval.includes('your own `Artifact` tool') && /Do not call the Skill tool/.test(approval), approval);
// UI-DSG-31: one artifact per design Task.
check('UI-DSG-31 one artifact per design Task, republished to the same URL', /One artifact per design Task/.test(approval) && /republishes to the same URL \(a new version, never a new artifact\)/.test(approval), approval);
check('UI-DSG-31 the URL is recorded in the merge request description and given in the final message', /Record the URL in the description of the Task's merge request/.test(approval) && /give it in your final message/.test(approval), approval);
// UI-DSG-32: the fallback hands back local paths and commits nothing extra.
check('UI-DSG-32 without the tool or on a failed publish the hand-off goes on and nothing extra is committed', /When the `Artifact` tool is absent or the publish fails, do not stop the hand-off and commit nothing extra/.test(approval), approval);
check('UI-DSG-32 the Warning line names the failure, the error verbatim, and the absolute paths', /`Warning:` line naming the failure/.test(approval) && /error verbatim/.test(approval) && /absolute paths of the mockup's entry HTML file and of the rendered screenshots/.test(approval), approval);
check('UI-DSG-32 screenshots stay outside the repository; only an approved-state baseline is committed', /outside the repository or in a git-ignored directory/.test(approval) && /approved-state baseline fetched from the CI job artifact/.test(approval), approval);
check('UI-DSG-32 a missing artifact tool is no longer a STOP-and-ask', !/STOP and ask/.test(approval), approval);
// UI-DSG-22 / UI-MCK-3: the mockup folder is published as it is through `files`; nothing is bundled or pasted inline.
check('UI-DSG-22 the entry HTML is the page and the referenced files go through the tool\'s files at the same relative path', /the entry HTML is the page/.test(approval) && /through the tool's `files` at the same relative path/.test(approval) && /ui-pseudo-locale\.js` included/.test(approval), approval);
check('UI-DSG-22 nothing is pasted inline and the old bundled wording is gone', /Paste nothing inline/.test(approval) && !/bundled/i.test(approval), approval);
// UI-DSG-37: the post-publish check of the published references, with its honest limit.
check('UI-DSG-37 after every publish the published files are listed with the Artifact list of scope files', /After every publish, the first and every republish, list the artifact's published files \(the `Artifact` list with scope `files`\)/.test(approval), approval);
check('UI-DSG-37 every relative reference of every published HTML and CSS file must resolve to a published file', /every relative reference in every published HTML and CSS file/.test(approval) && ['script `src`', 'stylesheet `href`', 'CSS `url()`', 'image `src`', 'link between the mockup\'s pages'].every((k) => approval.includes(k)), approval);
check('UI-DSG-37 an unresolved reference is fixed and republished before the hand-off', /Fix a reference that does not resolve and republish before the hand-off \(UI-DSG-37\)/.test(approval), approval);
check('UI-DSG-37 the text states the limit: completeness of what was published, not rendered behaviour', /no browser on the published page/.test(approval) && /not rendered behaviour/.test(approval), approval);
check('UI-DSG-37 the agent file carries the same publish and check rules', /through the tool's `files` at the same relative path/.test(read(LAYER, entry.agent)) && /\(UI-DSG-37\)/.test(read(LAYER, entry.agent)), 'agent.md');
// The agent file's generated contract is the skill's body, as the Translator's layer checks.
const skillBody = skillText.replace(/^---\n[\s\S]*?\n---\n/, '').replace(/^\n+/, '');
const agentContract = read(LAYER, entry.agent).split('\n## Role contract\n')[1] || '';
check('UI-DSG-30 the agent\'s generated contract section is the skill\'s body', agentContract.replace(/^\n+/, '').endsWith(skillBody.replace(/\n+$/, '') + '\n'), 'contract differs from SKILL.md');
// UI-DSG-52, UI-DSG-53: the loop of the on-demand run is in the text of stack/ui-web routed to the Designer (the job is web-only), not in the role core.
{
  const webStyle = readText(path.join(repoRoot, 'stack', 'ui-web', 'style.md'));
  const section = (webStyle.split('<!-- id: baselines -->')[1] || '');
  const line = section.split('\n').find((l) => l.includes('`ui_screenshots_run`')) || '';
  check('UI-DSG-52 the web layer text tells the Designer to take baselines during the Task with ui_screenshots_run', /^\* Take baselines during the Task with `ui_screenshots_run`/.test(line), line);
  check('UI-DSG-52 it gives the loop: push, run, wait as the result says, fetch the artifact of the named job with job_artifact_get, commit the proposed files unchanged, repeat per iteration', /push the branch, run it, wait as its result says, fetch the artifact of the job it names with `job_artifact_get`, and commit the proposed `<ID>\/<state>\.png` unchanged as `design\/baselines\/<state>\.png`; repeat per iteration/.test(line), line);
  check('UI-DSG-52 it never waits for a full pipeline or renders locally, and names the full merge request pipeline as the verifier', /Never wait for a full pipeline to get a baseline, and never produce one locally/.test(section) && /full merge request pipeline is the verifier: hand off when its `ui-web-screenshots` job is green/.test(section), section);
  check('UI-DSG-53 it limits the run to the elements the Designer changed', /naming only the elements you changed/.test(line), line);
  const index = readText(path.join(repoRoot, 'stack', 'ui-web', 'index.md')).split('\n').find((l) => l.startsWith('| designer | style.md |')) || '';
  check('UI-DSG-52 the designer row of the web layer index routes to style.md#baselines for taking baselines', /taking baselines in a design Task \(style\.md#baselines/.test(index), index);
  check('UI-DSG-52 the role core states no loop of its own: the designer skill still forbids a local baseline', /Never produce a baseline locally/.test(skillText) && !skillText.includes('ui_screenshots_run'), 'skill');
}
// UI-DSG-55: the checklist item of the baselines accepts a file equal to a proposed baseline of the on-demand job.
{
  const item = (read(LAYER, 'design.md').split('\n').find((l) => /^10\. \*\*Baselines\.\*\*/.test(l))) || '';
  check('UI-DSG-55 the baselines item accepts a file equal to a proposed baseline in the artifact of ui-web-screenshots-ondemand as one of ui-web-screenshots', /A file equal to a proposed baseline in the artifact of the on-demand job `ui-web-screenshots-ondemand` counts as one from the artifact of `ui-web-screenshots`/.test(item), item);
  check('UI-DSG-55 UI-DSG-27 a baseline differing from the artifact, or changed in another kind of Task, is still a failed item', /A baseline changed in a Task of another kind, or differing from the artifact, is a failed item/.test(item), item);
}
// UI-DSG-18: the mockup is interactive besides the static matrix, in the skill and in the agent's copy of it.
const interactive = /The mockup is also interactive: every interaction the requirements name works in it \(UI-DSG-18\)\./;
check('UI-DSG-18 the skill states the interactive mockup beside the static matrix', interactive.test(skillText), 'SKILL.md');
check('UI-DSG-18 the agent file states the same', interactive.test(read(LAYER, entry.agent)), 'agent.md');
check('UI-DSG-18 the patterns template calls the render command a render of the static frames', /static frames; the mockup is also interactive/.test(patterns), 'patterns.md');
// UI-DSG-33: the Architect's routing text.
const routing = (read(LAYER, 'design.md').split('<!-- id: routing -->')[1] || '').split('<!-- id: cutting -->')[0];
check('UI-DSG-33 the routing names the artifact link as the way options reach the user', /compares design options through the link of the artifact the Designer publishes/.test(routing), routing);
check('UI-DSG-33 on the fallback the Architect shows the local files the Designer named', /show the user the files it named/.test(routing) && /`Warning:` line with local file paths/.test(routing), routing);
check('UI-DSG-33 a design Task never asks for screenshots attached to the merge request or committed', /Write no request for screenshots attached to the merge request or committed in it/.test(routing), routing);

// ---- D: the banner ---------------------------------------------------------------------------------
const banner = entry.name.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
check('UI-DSG-4 the banner name of the role designer is Designer', banner === 'Designer', banner);
for (const f of [entry.skill, entry.agent]) {
  const text = read(LAYER, f);
  check(`UI-DSG-4 ${f} carries no banner line of its own (the Silent Mode rule of the manifesto stamps [Claude Log | Designer])`, !text.includes('[Claude Log | Designer]'), f);
  check(`UI-DSG-4 ${f} is titled as the role ${banner}`, new RegExp(`^# Role: ${banner}\\b`, 'm').test(text), f);
  check(`UI-DSG-4 ${f} stamps no other role's banner`, !/\[Claude Log \| (?!Designer\]|<Role>\])/.test(text), f);
}

// ---- E: the kind -----------------------------------------------------------------------------------------
// The layer also ships kind::translation (Translator); this file judges the design kind only.
const kinds = lr.validateKinds('stack/ui', manifestText, policy.KIND_VALUES).filter((k) => k.name === 'design');
check('UI-DSG-10 one kind entry named design', kinds.length === 1 && kinds[0].name === 'design', kinds);
check('UI-DSG-10 the route is Designer then Reviewer', JSON.stringify(kinds[0].route) === '["designer","reviewer"]', kinds[0].route);
check('UI-DSG-10 the label has a description', typeof kinds[0].description === 'string' && kinds[0].description.length > 0, kinds[0]);
check('UI-DSG-10 the route has no Tech-Writer stage', !kinds[0].route.includes('tech-writer'), kinds[0].route);
check('UI-DSG-10 every route element is a role of the project', (() => { try { lr.checkKindRoutes(lr.CORE_ROLES.concat('designer'), [{ layer: 'stack/ui', entries: kinds }]); return true; } catch (e) { return false; } })(), 'route');
check('UI-DSG-10 the route is refused where the layer does not ship the Designer', (() => { try { lr.checkKindRoutes(lr.CORE_ROLES, [{ layer: 'stack/ui', entries: kinds }]); return false; } catch (e) { return /designer/.test(e.message); } })(), 'route');
check('UI-DSG-10 a project that selects the layer accepts kind::design', lr.kindsOfConsumer(consumer('k-with', 'core,tooling,stack/ui', true), policy.KIND_VALUES).some((k) => k.name === 'design'), 'k-with');
check('UI-DSG-10 a project that does not select it does not', lr.kindsOfConsumer(consumer('k-without', 'core,tooling', true), policy.KIND_VALUES).length === 0, 'k-without');
check('UI-DSG-11 the kind follows chore', kinds[0].follows === 'chore', kinds[0]);
check('UI-DSG-11 the doc-first decisions resolve kind::design as chore', policy.effectiveKindOfLabel('kind::design', consumer('k-eff', 'core,tooling,stack/ui', true)) === 'chore', 'effective');
check('UI-DSG-11 and not as a kind that needs facts', policy.effectiveKind('design', consumer('k-eff', 'core,tooling,stack/ui', true)) !== 'feature', 'effective');

// ---- F: the layer index -----------------------------------------------------------------------------------
const rows = read(LAYER, 'index.md').split('\n').filter((l) => /^\|/.test(l)).slice(2).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const rowsOf = (role) => rows.filter((r) => r[0] === role);
check('UI-DSG-23 the architect has an index row', rowsOf('architect').length >= 1, rows);
check('UI-DSG-23 the architect rows are on-demand', rowsOf('architect').every((r) => r[2].startsWith('on-demand:')), rowsOf('architect'));
check('UI-DSG-23 an architect row routes kind::design', rowsOf('architect').some((r) => r[2].includes('kind::design') && r[2].includes('design.md#routing')), rowsOf('architect'));
check('UI-DSG-23 an architect row cuts Tasks from the estimate', rowsOf('architect').some((r) => r[2].includes('design.md#cutting')), rowsOf('architect'));
check('UI-DSG-23 the designer has rows for the flow and the palette', ['design.md', 'palette.md'].every((f) => rowsOf('designer').some((r) => r[1] === f)), rowsOf('designer'));
check('UI-DSG-23 the rows of the other roles are kept', rowsOf('coder').some((r) => r[1] === 'palette.md') &&rowsOf('reviewer').some((r) => r[1] === 'palette.md'), rows);
for (const r of rows.filter((x) => x[0] === 'architect' || x[0] === 'designer' || (x[0] === 'reviewer' && x[1] === 'design.md'))) {
  const file = path.join(LAYER, r[1]);
  check(`UI-DSG-23 the file of the ${r[0]} row exists: ${r[1]}`, fs.existsSync(file), r);
  if (!fs.existsSync(file)) continue;
  const text = readText(file);
  for (const m of r[2].matchAll(/([a-z-]+\.md)#([a-z0-9-]+)/g)) {
    const anchorText = readText(path.join(LAYER, m[1]));
    check(`UI-DSG-23 the anchor ${m[1]}#${m[2]} exists`, anchorText.includes(`<!-- id: ${m[2]} -->`), r);
  }
  check(`UI-DSG-23 ${r[1]} is read for its own role: no tracker number`, !/(^|[^&\w])#\d+\b/.test(text), r[1]);
}
// UI-SCB-5..7: the architect row for a look change and the section it routes to.
const lookRows = rowsOf('architect').filter((r) => r[1] === 'design.md' && r[2].includes('design.md#look-acceptance'));
const designText = readText(path.join(LAYER, 'design.md'));
const lookSection = designText.includes('<!-- id: look-acceptance -->') ? designText.split('<!-- id: look-acceptance -->')[1] : '';
check('UI-SCB-5 one on-demand architect row routes to design.md#look-acceptance', lookRows.length === 1 && lookRows[0][2].startsWith('on-demand:'), rowsOf('architect'));
check('UI-SCB-5 the row names both triggers', lookRows.length === 1 && /diff changes a baseline/.test(lookRows[0][2]) && /changes the look of an element, a screen or a layout/.test(lookRows[0][2]), lookRows);
check('UI-SCB-5 the row and the section name the tool mr_look_accept', lookRows.length === 1 && lookRows[0][2].includes('`mr_look_accept`') && lookSection.includes('`mr_look_accept`'), lookRows);
check('UI-SCB-5 the section names the changes page of the board', lookSection.includes('ui-board.cjs build --changes') && lookSection.includes('changes page'), 'section');
check('UI-SCB-5 no core file carries the row or the section', !walk(path.join(repoRoot, 'core'), []).some((f) => /look-acceptance|mr_look_accept/.test(fs.readFileSync(f, 'utf8'))), 'core');
check('UI-SCB-6 the owner gets the link and a verdict is asked', /give the owner the link to the changes page/.test(lookSection) && /ask for a verdict/.test(lookSection), 'section');
check('UI-SCB-6 never an element alone, a cropped region or PNG baselines', /Never show the owner an element alone, a cropped region or PNG baseline files/.test(lookSection), 'section');
check('UI-SCB-6 the page shows whole screens as before and after', /every screen and layout that uses it, as a before and an after frame/.test(lookSection), 'section');
check('UI-SCB-7 the record follows the owner ok for that merge request only', /only after the owner's explicit ok for that merge request in the session/.test(lookSection), 'section');
check('UI-SCB-7 a later baseline change needs a new ok', /makes the record stale/.test(lookSection) && /only after a new ok/.test(lookSection), 'section');
check('UI-SCB-7 never on own judgment, a hand-off or a green pipeline', /Never record it on your own judgment, on a role's hand-off or on a green pipeline/.test(lookSection), 'section');
check('UI-SCB-7 the committed CI-artifact baselines are not the acceptance', /baselines the CI artifact proposes\. That commit is not the acceptance and does not replace showing the board/.test(lookSection), 'section');
// No core text carries the Architect's additions: a project without the layer reads none of them.
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const leaking = walk(path.join(repoRoot, 'core'), []).filter((f) => /kind::design|design\.md#/.test(fs.readFileSync(f, 'utf8')));
check('UI-DSG-23 no core file names kind::design or the layer\'s design text', leaking.length === 0, leaking);

// UI-DSG-24: one on-demand reviewer row for the merge request of a kind::design Task, routing to the diff check.
const reviewRows = rowsOf('reviewer').filter((r) => r[1] === 'design.md');
check('UI-DSG-24 exactly one reviewer row routes to design.md', reviewRows.length === 1, rows);
check('UI-DSG-24 it is on-demand and triggered by the merge request of a kind::design Task', reviewRows.length === 1 && reviewRows[0][2].startsWith('on-demand:') && reviewRows[0][2].includes('kind::design') && reviewRows[0][2].includes('design.md#review-diff'), reviewRows);
const designDoc = read(LAYER, 'design.md');
const para = designDoc.split('<!-- id: review-diff -->')[1] || '';
check('UI-DSG-24 the paragraph states every diff path lies inside the allowed write set', /every path the merge request touches lies inside the Designer's allowed write set/.test(para), para);
check('UI-DSG-24 it names the style layer, the design directory and the design/ subfolder of every entity folder', ['style layer', 'design directory', '`design/` subfolder of every entity folder'].every((w) => para.includes(w)), para);
check('UI-DSG-24 it names the shell writes the hook does not judge', /shell command/.test(para), para);
// The row lives in the layer's index only: no other layer's index carries it.
const otherIndexes = fs.readdirSync(path.join(repoRoot, 'stack')).filter((d) => d !== 'ui' && fs.existsSync(path.join(repoRoot, 'stack', d, 'index.md')));
check('UI-DSG-24 no other layer index carries a design.md row', otherIndexes.every((d) => !/design\.md/.test(read(repoRoot, 'stack', d, 'index.md'))), otherIndexes);
// The Scope text tells the truth about the hook (UI-DSG-9): the file-writing tools only.
for (const g of [entry.skill, entry.agent]) {
  const text = read(LAYER, g);
  check('UI-DSG-9 ' + g + ' says the hook covers the file-writing tools only', /Write, Edit, MultiEdit and NotebookEdit/.test(text) && /does not catch a write made by a shell command/.test(text), g);
  check('UI-DSG-9 ' + g + ' no longer claims a shell command is fenced', !/no way around/.test(text), g);
}

if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`${cases} cases`);
JS

OUT="$(node "$WORK_DIR/harness.cjs" "$REPO_ROOT" "$WORK_DIR" "$SRC" 2>&1)" && RC=0 || RC=$?
if [ "$RC" -ne 0 ]; then
  echo "$OUT"
  echo "FAIL: ui-designer-layer.test.sh"
  exit 1
fi
echo "OK: ui-designer-layer.test.sh -- $OUT (UI-DSG-2, UI-DSG-3, UI-DSG-18, UI-DSG-30, UI-DSG-31, UI-DSG-32, UI-DSG-33, UI-DSG-37, UI-DSG-4, UI-DSG-9, UI-DSG-10, UI-DSG-11, UI-DSG-23, UI-DSG-24)"

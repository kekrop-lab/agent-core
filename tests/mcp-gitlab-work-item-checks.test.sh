#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-CONF-9 — usesMilestones: work_item_create refuses an item with no milestone
#   MCP-CONF-10 — a Task body must state its completion condition under a declared heading
#   MCP-WI-6 — summary, language and English body checks
# ---------------------------------------------------------------------------
# Oracle for the three content checks work_item_create / work_item_update run
# before writing anything (#688, child of Issue #687):
#   - summary language against the project's own communication_language
#     (language-code match for every non-English language, plus a script
#     check for the languages that have a table row — today `ru`/Cyrillic);
#   - milestone presence where the project declares it uses milestones
#     (`workItems.usesMilestones`), with its exemptions (a follow-up Task;
#     the explicit `noMilestone: true`);
#   - a Task's completion-condition section ("Done when"/"Oracle" by default,
#     project-configurable via `workItems.completionHeadings`); an Issue is
#     never checked.
# Targets tooling/mcp-gitlab/tools/lib/work-item-checks.cjs (pure rules),
# policy.cjs's validateProjectConfig (the `workItems` block) and — to prove the
# handlers actually CALL the rules — the real work_item_create /
# work_item_update handlers, driven only as far as their up-front refusals
# (every refusal asserted here happens before any GitLab request, so no stub
# server is needed). The cases that need a SUCCESSFUL create/update (the
# exemptions reaching GitLab) live in tests/mcp-gitlab-work-items.test.sh,
# which owns the stub GitLab.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the
# shared tests-core CI job's tests/mcp-gitlab-*.test.sh glob (no
# .gitlab-ci.yml edit). Needs `node` on PATH. Self-contained: no network, no
# token; the project's language is a throwaway agent_config file named by
# MCP_GITLAB_AGENT_CONFIG, never this machine's real .claude/agent_config.md.
#
# Usage: sh tests/mcp-gitlab-work-item-checks.test.sh
# Exit: 0 and one OK line on a clean run; a failure lists every failed case
# and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$MCP_DIR" ] || { echo "ERROR: mcp-gitlab directory not found at $MCP_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-work-item-checks-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const fs = require('fs');
const path = require('path');

const mcpDir = process.env.MCP_DIR;
const workDir = process.env.WORK_DIR;

const checks = require(path.join(mcpDir, 'tools', 'lib', 'work-item-checks.cjs'));
const scriptLib = require(path.join(mcpDir, 'tools', 'lib', 'non-latin-script.cjs'));
const policy = require(path.join(mcpDir, 'policy.cjs'));
const ctxLib = require(path.join(mcpDir, 'context.cjs'));
const workItemCreate = require(path.join(mcpDir, 'tools', 'work-item-create.cjs'));
const workItemUpdate = require(path.join(mcpDir, 'tools', 'work-item-update.cjs'));

let failCount = 0;
const failures = [];
function check(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const RU = { isEnglish: false, raw: 'ru', normalized: 'ru', filePath: 'agent_config.md', reason: null };
const EN = { isEnglish: true, raw: 'en', normalized: 'en', filePath: 'agent_config.md', reason: null };
const RU_SUMMARY = 'Краткое описание на русском';

// ---- 1. summary language ------------------------------------------------
function lang(summaryLanguage, summary, l) {
  return checks.checkSummaryLanguage({ summary, summaryLanguage }, l);
}
check('lang-english-project-unchanged-any-language', lang('ru', 'no cyrillic here', EN).ok === true);
check('lang-english-fallback-unchanged', lang('xx', 'plain', { isEnglish: true, raw: null, normalized: null, filePath: 'x' }).ok === true);
check('lang-ru-matching-code-and-cyrillic-ok', lang('ru', RU_SUMMARY, RU).ok === true);
check('lang-ru-mixed-latin-cyrillic-ok', lang('ru', 'Fix the bug: исправление', RU).ok === true);
const wrongCode = lang('en', RU_SUMMARY, RU);
check('lang-ru-project-en-code-refused', wrongCode.ok === false && wrongCode.rule === 'summary-language', JSON.stringify(wrongCode));
check('lang-refusal-says-what-to-pass', /pass summaryLanguage "ru"/.test(wrongCode.reason || ''), wrongCode.reason);
const noScript = lang('ru', 'English text only, no Cyrillic', RU);
check('lang-ru-no-cyrillic-refused', noScript.ok === false && noScript.rule === 'summary-script', JSON.stringify(noScript));
check('lang-script-refusal-says-what-to-do', /write the summary in that language/.test(noScript.reason || ''), noScript.reason);
check('lang-ru-digits-and-punctuation-only-refused', lang('ru', '123 — (#688)', RU).ok === false);
check('lang-region-subtag-agrees', lang('ru-RU', RU_SUMMARY, RU).ok === true);
check('lang-project-underscore-locale-agrees', lang('ru', RU_SUMMARY, { isEnglish: false, raw: 'ru_RU', normalized: 'ru_ru', filePath: 'x' }).ok === true);
check('lang-project-english-name-agrees', lang('ru', RU_SUMMARY, { isEnglish: false, raw: 'russian', normalized: 'russian', filePath: 'x' }).ok === true);
check('lang-project-english-name-still-script-checked', lang('ru', 'latin only', { isEnglish: false, raw: 'russian', normalized: 'russian', filePath: 'x' }).ok === false);
check('lang-case-insensitive-code', lang('RU', RU_SUMMARY, RU).ok === true);
const DE = { isEnglish: false, raw: 'de', normalized: 'de', filePath: 'x' };
check('lang-other-language-code-match-only-ok', lang('de', 'Nur lateinische Buchstaben', DE).ok === true);
check('lang-other-language-wrong-code-refused', lang('en', 'Nur lateinische Buchstaben', DE).ok === false);
const ZZ = { isEnglish: false, raw: 'zz', normalized: 'zz', filePath: 'x' };
check('lang-unrecognized-language-code-match-only', lang('zz', 'anything', ZZ).ok === true && lang('en', 'anything', ZZ).ok === false);

// the shared script test itself
check('script-hasLetterOfScript-cyrillic', scriptLib.hasLetterOfScript('привет', 'Cyrillic') === true);
check('script-hasLetterOfScript-latin-is-not-cyrillic', scriptLib.hasLetterOfScript('hello', 'Cyrillic') === false);
check('script-hasLetterOfScript-non-string', scriptLib.hasLetterOfScript(undefined, 'Cyrillic') === false);

// ---- 2. milestone presence ----------------------------------------------
function ms(over) {
  return checks.checkMilestone(Object.assign({ usesMilestones: true, milestoneId: undefined, noMilestone: undefined, isFollowUp: false }, over));
}
const msMissing = ms({});
check('ms-required-and-missing-refused', msMissing.ok === false && msMissing.rule === 'milestone-required', JSON.stringify(msMissing));
check('ms-refusal-names-both-ways-out', /milestoneId/.test(msMissing.reason) && /noMilestone/.test(msMissing.reason), msMissing.reason);
check('ms-given-ok', ms({ milestoneId: 5 }).ok === true);
check('ms-null-id-counts-as-missing', ms({ milestoneId: null }).ok === false);
check('ms-explicit-none-ok', ms({ noMilestone: true }).ok === true);
check('ms-noMilestone-false-is-not-none', ms({ noMilestone: false }).ok === false);
check('ms-follow-up-exempt', ms({ isFollowUp: true }).ok === true);
check('ms-not-declared-not-required', ms({ usesMilestones: false }).ok === true);
const msBoth = ms({ milestoneId: 5, noMilestone: true });
check('ms-both-contradict-refused', msBoth.ok === false && msBoth.rule === 'milestone-contradiction', JSON.stringify(msBoth));
check('ms-both-refused-even-when-not-required', ms({ usesMilestones: false, milestoneId: 5, noMilestone: true }).ok === false);

// ---- 3. completion condition ---------------------------------------------
function cc(itemType, english, headings) {
  return checks.checkCompletionCondition({ itemType, english, headings });
}
const OK_BODIES = {
  'heading-h2': 'Body.\n\n## Done when\n\nThe tools refuse.',
  'heading-h1': '# Done when\nIt works.',
  'heading-h4': '#### Done when\nIt works.',
  'oracle-heading': 'Body.\n\n## Oracle\n\nRun the test.',
  'lowercase': '## done when\nit works',
  'colon': '## Done when:\nit works',
  'plain-label-with-text': 'Done when: the tools refuse.',
  'bold-label-with-text': '**Done when:** the tools refuse.',
  'bold-label-then-lines': '**Done when**\n\nthe tools refuse.',
  'plain-label-then-lines': 'Done when:\n- the tools refuse',
  'crlf': 'Body\r\n\r\n## Done when\r\n\r\nWorks.\r\n',
  'extra-space-in-heading': '## Done   when\nWorks',
  'section-before-another-heading': '## Done when\nWorks\n\n## Notes\nx',
};
for (const [name, body] of Object.entries(OK_BODIES)) {
  check('cc-task-accepts-' + name, cc('Task', body).ok === true, JSON.stringify(body));
}
const BAD_BODIES = {
  'no-section': 'Just a description of the work.',
  'empty': '',
  'heading-without-content': '## Done when\n',
  'heading-then-only-next-heading': '## Done when\n\n## Notes\ntext',
  'heading-then-blank-lines-end': '## Done when\n\n\n',
  'label-colon-empty': 'Done when:',
  'longer-word': '## Done whenever\nsomething',
  'mid-sentence': 'The work is finished once it is done when everything passes.',
  'wrong-heading': '## Acceptance\nIt works.',
  'oracle-prefix-word': '## Oracles\nIt works.',
  'bold-empty': '**Done when:**',
};
for (const [name, body] of Object.entries(BAD_BODIES)) {
  const r = cc('Task', body);
  check('cc-task-refuses-' + name, r.ok === false && r.rule === 'completion-condition', JSON.stringify(body) + ' -> ' + JSON.stringify(r));
}
const ccRefusal = cc('Task', 'nothing');
check('cc-refusal-says-what-to-do', /add it to "english"/.test(ccRefusal.reason) && /"Done when" or "Oracle"/.test(ccRefusal.reason), ccRefusal.reason);
check('cc-issue-never-checked', cc('Issue', 'Just a description.').ok === true);
check('cc-issue-never-checked-empty', cc('Issue', '').ok === true);
check('cc-custom-headings-accepted', cc('Task', '## Acceptance criteria\nx', ['Acceptance criteria']).ok === true);
check('cc-custom-headings-replace-default', cc('Task', '## Done when\nx', ['Acceptance criteria']).ok === false);
check('cc-custom-heading-with-regex-chars-is-literal', cc('Task', '## Done (when)\nx', ['Done (when)']).ok === true && cc('Task', '## Done when\nx', ['Done (when)']).ok === false);
check('cc-empty-headings-fall-back-to-default', cc('Task', '## Done when\nx', []).ok === true);

// ---- settings defaults ----------------------------------------------------
const defaults = checks.resolveSettings({});
check('settings-default-not-required', defaults.usesMilestones === false);
check('settings-default-headings', JSON.stringify(defaults.completionHeadings) === JSON.stringify(['Done when', 'Oracle']), JSON.stringify(defaults));
check('settings-undefined-config', checks.resolveSettings(undefined).usesMilestones === false);
const declared = checks.resolveSettings({ workItems: { usesMilestones: true, completionHeadings: ['Acceptance'] } });
check('settings-declared', declared.usesMilestones === true && declared.completionHeadings[0] === 'Acceptance', JSON.stringify(declared));
check('settings-non-boolean-uses-milestones-is-false', checks.resolveSettings({ workItems: { usesMilestones: 'true' } }).usesMilestones === false);

// ---- project config validation ---------------------------------------------
const baseConfig = {
  schema: 'kekrop-mcp-gitlab-config/1',
  host: 'http://example.invalid',
  projectPath: 'group/project',
  projectId: 42,
  defaultBranch: 'main',
  labels: { repo: 'repo::example' },
  roles: {},
};
function cfg(workItems, hasKey) {
  const c = Object.assign({}, baseConfig);
  if (hasKey !== false) c.workItems = workItems;
  return policy.validateProjectConfig(c);
}
check('cfg-absent-ok', cfg(undefined, false).ok === true);
check('cfg-null-ok', cfg(null).ok === true);
check('cfg-empty-ok', cfg({}).ok === true);
check('cfg-full-ok', cfg({ usesMilestones: true, completionHeadings: ['Done when', 'Oracle'] }).ok === true);
check('cfg-uses-milestones-null-ok', cfg({ usesMilestones: null }).ok === true);
check('cfg-not-object-refused', cfg('yes').ok === false);
check('cfg-array-refused', cfg([]).ok === false);
const badBool = cfg({ usesMilestones: 'true' });
check('cfg-uses-milestones-non-boolean-refused', badBool.ok === false && /usesMilestones/.test(badBool.reason), JSON.stringify(badBool));
check('cfg-headings-not-array-refused', cfg({ completionHeadings: 'Done when' }).ok === false);
check('cfg-headings-empty-array-refused', cfg({ completionHeadings: [] }).ok === false);
check('cfg-headings-blank-entry-refused', cfg({ completionHeadings: ['Done when', '  '] }).ok === false);
check('cfg-headings-non-string-refused', cfg({ completionHeadings: [3] }).ok === false);
check('cfg-headings-multiline-refused', cfg({ completionHeadings: ['Done\nwhen'] }).ok === false);
const dupHeading = cfg({ completionHeadings: ['Oracle', 'oracle'] });
check('cfg-headings-duplicate-refused', dupHeading.ok === false && /duplicate/.test(dupHeading.reason), JSON.stringify(dupHeading));
// this repository's own committed config must stay valid and declare milestones
const repoConfig = policy.loadProjectConfig(path.join(mcpDir, '..', '..', '.claude', 'mcp-gitlab-config.json'));
check('cfg-repo-config-valid', repoConfig.ok === true, JSON.stringify(repoConfig));
check('cfg-repo-config-declares-milestones', repoConfig.ok && repoConfig.config.workItems && repoConfig.config.workItems.usesMilestones === true);
const templateConfig = JSON.parse(fs.readFileSync(path.join(mcpDir, '..', '..', 'core', 'templates', 'mcp-gitlab-config.json'), 'utf8'));
check('cfg-template-ships-workItems-block', templateConfig.workItems && templateConfig.workItems.usesMilestones === false, JSON.stringify(templateConfig.workItems));

// ---- handler wiring: the real handlers refuse, before any request -----------
function writeAgentConfig(name, language) {
  const p = path.join(workDir, name);
  fs.writeFileSync(p, language === null ? '# nothing\n' : '    communication_language: ' + language + '\n', 'utf8');
  return p;
}
const RU_CONFIG = writeAgentConfig('agent-ru.md', 'ru');
const EN_CONFIG = writeAgentConfig('agent-en.md', 'en');

const projectConfigPath = path.join(workDir, 'project-config.json');
fs.writeFileSync(projectConfigPath, JSON.stringify(Object.assign({}, baseConfig, { naming: {} })), 'utf8');
process.env.MCP_GITLAB_PROJECT_CONFIG = projectConfigPath;
ctxLib.loadAndCacheProjectConfig();
function setWorkItems(block) {
  const c = ctxLib.getProjectConfig();
  if (block === undefined) delete c.workItems;
  else c.workItems = block;
}

const BODY = 'English body.\n\n## Done when\n\nIt works.';
function createArgs(over) {
  return Object.assign(
    {
      type: 'Task',
      title: 'T',
      kind: 'chore',
      status: 'status::backlog',
      dependsOn: [],
      summary: BODY,
      summaryLanguage: 'en',
      english: BODY,
    },
    over,
  );
}
function errText(res) {
  return res && res.content && res.content[0] ? res.content[0].text : '';
}
function refusedWith(res, rule) {
  if (!res || res.isError !== true) return false;
  try {
    return JSON.parse(errText(res)).rule === rule;
  } catch (e) {
    return false;
  }
}

(async () => {
  // language, on create
  process.env.MCP_GITLAB_AGENT_CONFIG = RU_CONFIG;
  const wrongLangRes = await workItemCreate.handler(createArgs({ summaryLanguage: 'en' }));
  check('h-create-wrong-language-refused', refusedWith(wrongLangRes, 'summary-language'), errText(wrongLangRes));
  const noCyrRes = await workItemCreate.handler(createArgs({ summaryLanguage: 'ru' }));
  check('h-create-no-cyrillic-refused', refusedWith(noCyrRes, 'summary-script'), errText(noCyrRes));
  const ruIssueRes = await workItemCreate.handler(createArgs({ type: 'Issue', status: 'issue::backlog', summaryLanguage: 'ru' }));
  check('h-create-language-also-checked-for-an-issue', refusedWith(ruIssueRes, 'summary-script'), errText(ruIssueRes));

  // language, on update (before any lookup)
  const updWrongLang = await workItemUpdate.handler({
    iid: 1, summary: RU_SUMMARY, summaryLanguage: 'de', english: BODY, dependsOn: [],
  });
  check('h-update-wrong-language-refused', refusedWith(updWrongLang, 'summary-language'), errText(updWrongLang));
  const updNoCyr = await workItemUpdate.handler({
    iid: 1, summary: BODY, summaryLanguage: 'ru', english: BODY, dependsOn: [],
  });
  check('h-update-no-cyrillic-refused', refusedWith(updNoCyr, 'summary-script'), errText(updNoCyr));

  // completion condition, on create (English project from here on)
  process.env.MCP_GITLAB_AGENT_CONFIG = EN_CONFIG;
  const noCondRes = await workItemCreate.handler(createArgs({ summary: 'No section.', english: 'No section.' }));
  check('h-create-task-without-done-when-refused', refusedWith(noCondRes, 'completion-condition'), errText(noCondRes));
  setWorkItems({ completionHeadings: ['Acceptance'] });
  const customRes = await workItemCreate.handler(createArgs());
  check('h-create-config-headings-replace-default', refusedWith(customRes, 'completion-condition'), errText(customRes));
  setWorkItems(undefined);

  // milestone, on create
  setWorkItems({ usesMilestones: true });
  const noMsRes = await workItemCreate.handler(createArgs());
  check('h-create-milestone-required-refused', refusedWith(noMsRes, 'milestone-required'), errText(noMsRes));
  const bothRes = await workItemCreate.handler(createArgs({ milestoneId: 5, noMilestone: true }));
  check('h-create-milestone-contradiction-refused', refusedWith(bothRes, 'milestone-contradiction'), errText(bothRes));
  setWorkItems(undefined);

  // the schema declares the new input
  check('h-create-schema-declares-noMilestone', workItemCreate.inputSchema.properties.noMilestone && workItemCreate.inputSchema.properties.noMilestone.type === 'boolean');

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-work-item-checks.test.sh cases passed (summary language: English project unchanged, ' +
      'language-code match incl. region/locale/name forms, Cyrillic script check for ru only, other languages code-match-only; ' +
      'milestone presence incl. both exemptions and the contradiction; completion-condition section shapes accepted/refused, ' +
      'Issue never checked, project-configurable headings; workItems config validation; and the real create/update handlers refusing)\n',
  );
})().catch((e) => {
  // A handler that wrongly got past its up-front checks tries to reach
  // GitLab and throws here (no GitLab is configured in this file): report
  // what had failed so far, then the crash, so the cause is readable.
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: uncaught exception in test runner (a handler reached GitLab?): ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"

// tests/lib/ci-workflow-rules-block-cases.cjs — cases of tests/ci-workflow-rules-block.test.sh.
// Extracts the fenced yaml block of core/ci-workflow-rules.md, parses it, and evaluates the rules the way
// GitLab does for the subset used: the first rule whose `if:` is true decides; `when: never` drops the pipeline.
'use strict';

const fs = require('fs');
const path = require('path');
const { parse } = require('./mini-yaml.cjs');
const { reached } = require('./case-guard.cjs');

const file = path.join(__dirname, '..', '..', 'core', 'ci-workflow-rules.md');
const md = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const m = /```yaml\n([\s\S]*?)\n```/.exec(md);
const failures = [];
const check = (name, cond) => { if (!cond) failures.push(name); };

if (!m) {
  console.error('FAIL: no fenced yaml block in core/ci-workflow-rules.md');
  process.exit(1);
}
const yamlText = m[1];
let rules;
try {
  rules = parse(yamlText).workflow.rules;
} catch (e) {
  console.error(`FAIL: the shipped block does not parse: ${e.message}`);
  process.exit(1);
}
check('CI-WFR-1: block has rules', Array.isArray(rules) && rules.length >= 5);

// CI-WFR-1: every `- if:` line is directly preceded by a comment line carrying the reason.
const lines = yamlText.split('\n');
lines.forEach((l, n) => {
  if (/^\s*- if:/.test(l)) check(`CI-WFR-1: rule at line ${n + 1} has a reason comment`, n > 0 && /^\s*#\s*\S/.test(lines[n - 1]));
});

// Evaluator for the `if:` subset: `$VAR =~ /re/`, `$VAR == "x"`, bare `$VAR`, joined by `&&`.
function holds(expr, vars) {
  return expr.split('&&').every((t) => {
    const term = t.trim();
    let mm = /^\$(\w+)\s*=~\s*\/(.*)\/$/.exec(term);
    if (mm) return vars[mm[1]] !== undefined && new RegExp(mm[2]).test(vars[mm[1]]);
    mm = /^\$(\w+)\s*==\s*"(.*)"$/.exec(term);
    if (mm) return vars[mm[1]] === mm[2];
    mm = /^\$(\w+)$/.exec(term);
    if (mm) return Boolean(vars[mm[1]]);
    throw new Error(`unsupported if expression: ${term}`);
  });
}
function runs(vars) {
  for (const r of rules) {
    if (holds(r.if, vars)) return r.when !== 'never';
  }
  return false;
}
const idx = (re) => rules.findIndex((r) => re.test(r.if));

const mr = { CI_PIPELINE_SOURCE: 'merge_request_event' };
const push = (branch, open) => ({ CI_PIPELINE_SOURCE: 'push', CI_COMMIT_BRANCH: branch, ...(open ? { CI_OPEN_MERGE_REQUESTS: 'g/p!1' } : {}) });

// CI-WFR-2
check('CI-WFR-2: merge request runs', runs(mr));
check('CI-WFR-2: tag v1.2.3 runs', runs({ CI_COMMIT_TAG: 'v1.2.3' }));
check('CI-WFR-2: tag v1.2 does not run', !runs({ CI_COMMIT_TAG: 'v1.2' }));
// CI-WFR-3
check('CI-WFR-3: task branch push never (no MR)', !runs(push('task/12-x', false)));
check('CI-WFR-3: task branch push never (MR open)', !runs(push('task/12-x', true)));
// CI-WFR-4
check('CI-WFR-4: release branch push runs with MR open', runs(push('chore/release-v1.2.3', true)));
check('CI-WFR-4: release branch push runs without MR', runs(push('chore/release-v1.2.3', false)));
const iRel = idx(/chore/);
const iOpen = idx(/CI_OPEN_MERGE_REQUESTS/);
check('CI-WFR-4: release rule exists', iRel >= 0 && iOpen >= 0);
check('CI-WFR-4: release rule stands before the open-MR rule', iRel >= 0 && iRel < iOpen);
// CI-WFR-5
check('CI-WFR-5: other branch push never with MR open', !runs(push('feature/x', true)));
check('CI-WFR-5: other branch push runs without MR', runs(push('feature/x', false)));

if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL [${f}]`);
  console.error(`ERROR: ${failures.length} case(s) failed`);
  process.exit(1);
}
reached();
console.log('OK: shipped workflow:rules block parses, every rule has a reason, and CI-WFR-1..5 hold (MR/tag run, task branch never, release branch runs before the open-MR rule, other branch never with MR open else runs)');

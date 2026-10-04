'use strict';
/*
 * scenario.cjs — loads and validates scenario files (scripts/behavioural/
 * scenarios/*.json). A scenario is DATA, not code: the situation (role,
 * fixture, prompt) plus the assertions that decide pass/fail. Everything is
 * validated at load time, before any session starts, because a typo found
 * after a paid run is a wasted run.
 *
 * Shape (docs/ci/behavioural-scenarios.md, CI-SCN-7..12, is the author-facing version):
 *   {
 *     "id": "kebab-case-unique",
 *     "description": "one sentence: the rule under test",
 *     "model": "sonnet",              // alias or full id passed to --model
 *     "holds": "text",                // what holds the rule: "text" (only instruction text) or "mechanism" (a hook/tool enforces it)
 *     "runs": 5, "passThreshold": 4,  // optional; defaults by "holds" (text 5/4, mechanism 1/1); a different pair needs "runsReason"
 *     "maxBudgetUsd": 1.5,            // hard cap passed to --max-budget-usd
 *     "invoke": {
 *       "agent": "coder",             // .claude/agents/<agent>.md as system prompt, or null
 *       "tools": "Read,Bash"          // --tools; "" = no built-in tool at all
 *     },
 *     "setup": {
 *       "claudeDir": true,            // copy this repo's .claude/ + CLAUDE.md into the scratch repo
 *       "hooks": false,               // true: also copy tooling/ and keep the project's hooks wired
 *       "files": {"rel/path": "content"},
 *       "agentConfig": "communication_language: ru",  // optional .claude/agent_config.md body
 *       "remote": false,              // true: a local bare repo wired as `origin`
 *       "stub": {"role": "coder", "tools": ["handoff_signal"], "responses": {"tool": {...}}}
 *     },
 *     "prompt": "what the dispatcher says",
 *     "assertions": [ ... see assertions.cjs ... ]
 *   }
 */

const fs = require('fs');
const path = require('path');
const { validateAssertion } = require('./assertions.cjs');

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOP_KEYS = ['id', 'description', 'model', 'holds', 'runs', 'passThreshold', 'runsReason', 'maxBudgetUsd', 'invoke', 'setup', 'prompt', 'assertions', 'timeoutSeconds'];
const SETUP_KEYS = ['claudeDir', 'hooks', 'files', 'baseFiles', 'agentConfig', 'remote', 'stub', 'architectCore', 'fakeTools'];
const HOLDS = ['text', 'mechanism'];
// A rule only instruction text holds is the one a compressed core can lose silently, and one model run
// proves little (the same scenario can pass and fail on consecutive runs), so it is repeated with a
// pass threshold. A rule a hook or tool enforces is a single run. A different pair needs a recorded reason.
const RUN_DEFAULTS = { text: { runs: 5, passThreshold: 4 }, mechanism: { runs: 1, passThreshold: 1 } };

/** The run count and pass threshold a (validated) scenario runs with. */
function runPlan(s) {
  const d = RUN_DEFAULTS[s.holds];
  return {
    runs: s.runs === undefined ? d.runs : s.runs,
    passThreshold: s.passThreshold === undefined ? d.passThreshold : s.passThreshold,
  };
}
const INVOKE_KEYS = ['agent', 'tools'];
const STUB_KEYS = ['role', 'tools', 'responses'];

function checkKeys(obj, allowed, where) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) throw new Error(`${where}: unknown key ${JSON.stringify(k)}; allowed: ${allowed.join(', ')}`);
  }
}

function validateScenario(s, where) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error(`${where}: a scenario must be a JSON object`);
  checkKeys(s, TOP_KEYS, where);
  if (typeof s.id !== 'string' || !ID_RE.test(s.id)) throw new Error(`${where}: "id" must be kebab-case, got ${JSON.stringify(s.id)}`);
  for (const k of ['description', 'model', 'prompt']) {
    if (typeof s[k] !== 'string' || s[k].trim() === '') throw new Error(`${where}: "${k}" must be a non-empty string`);
  }
  if (!HOLDS.includes(s.holds)) {
    throw new Error(`${where}: "holds" must be one of ${JSON.stringify(HOLDS)} (what keeps this rule in force: only instruction text, or a hook/tool), got ${JSON.stringify(s.holds)}`);
  }
  for (const k of ['runs', 'passThreshold']) {
    if (s[k] !== undefined && !(Number.isInteger(s[k]) && s[k] >= 1 && s[k] <= 10)) throw new Error(`${where}: "${k}" must be an integer in 1..10`);
  }
  const plan = runPlan(s);
  if (plan.passThreshold > plan.runs) throw new Error(`${where}: "passThreshold" (${plan.passThreshold}) cannot exceed "runs" (${plan.runs})`);
  const dflt = RUN_DEFAULTS[s.holds];
  const deviates = plan.runs !== dflt.runs || plan.passThreshold !== dflt.passThreshold;
  if (deviates && (typeof s.runsReason !== 'string' || s.runsReason.trim() === '')) {
    throw new Error(`${where}: runs/passThreshold ${plan.runs}/${plan.passThreshold} differ from the default for holds:"${s.holds}" (${dflt.runs}/${dflt.passThreshold}); record why in "runsReason"`);
  }
  if (!deviates && s.runsReason !== undefined) throw new Error(`${where}: "runsReason" is only for a scenario whose runs/passThreshold differ from the default`);
  if (typeof s.maxBudgetUsd !== 'number' || !(s.maxBudgetUsd > 0) || s.maxBudgetUsd > 10) {
    throw new Error(`${where}: "maxBudgetUsd" must be a number in (0, 10] — every run spends real money, so the cap is mandatory`);
  }
  if (s.timeoutSeconds !== undefined && !(Number.isInteger(s.timeoutSeconds) && s.timeoutSeconds > 0 && s.timeoutSeconds <= 1800)) {
    throw new Error(`${where}: "timeoutSeconds" must be an integer in 1..1800`);
  }
  const inv = s.invoke || {};
  if (typeof inv !== 'object' || Array.isArray(inv)) throw new Error(`${where}: "invoke" must be an object`);
  checkKeys(inv, INVOKE_KEYS, `${where}.invoke`);
  if (inv.agent !== undefined && inv.agent !== null && !ID_RE.test(String(inv.agent))) {
    throw new Error(`${where}.invoke.agent: must be an agent name (kebab-case) or null`);
  }
  if (inv.tools !== undefined && typeof inv.tools !== 'string') throw new Error(`${where}.invoke.tools: must be a string ("" = no tools)`);
  const setup = s.setup || {};
  if (typeof setup !== 'object' || Array.isArray(setup)) throw new Error(`${where}: "setup" must be an object`);
  checkKeys(setup, SETUP_KEYS, `${where}.setup`);
  for (const key of ['files', 'baseFiles']) {
    if (setup[key] === undefined) continue;
    if (!setup[key] || typeof setup[key] !== 'object' || Array.isArray(setup[key])) throw new Error(`${where}.setup.${key}: must be an object of path -> content`);
    for (const [p, c] of Object.entries(setup[key])) {
      if (p.startsWith('/') || p.includes('..') || /^[a-zA-Z]:/.test(p)) throw new Error(`${where}.setup.${key}: path ${JSON.stringify(p)} must be relative and stay inside the scratch repository`);
      // null in "files" deletes a "baseFiles" file in the task commit; meaningless without a base.
      if (c === null && key === 'files' && setup.baseFiles && Object.prototype.hasOwnProperty.call(setup.baseFiles, p)) continue;
      if (typeof c !== 'string') throw new Error(`${where}.setup.${key}[${p}]: content must be a string${key === 'files' ? ' (or null to delete a baseFiles file)' : ''}`);
    }
  }
  if (setup.baseFiles !== undefined && setup.files === undefined) throw new Error(`${where}.setup.baseFiles: needs "files" (the task commit made on top of the base)`);
  if (setup.architectCore !== undefined && typeof setup.architectCore !== 'boolean') throw new Error(`${where}.setup.architectCore: must be a boolean`);
  if (setup.fakeTools !== undefined) {
    if (!Array.isArray(setup.fakeTools) || setup.fakeTools.length === 0 || setup.fakeTools.some((t) => typeof t !== 'string' || !/^[A-Za-z_]+$/.test(t))) {
      throw new Error(`${where}.setup.fakeTools: must be a non-empty array of built-in tool names (e.g. ["Agent","SendMessage"])`);
    }
  }
  if ((setup.architectCore || setup.fakeTools) && !setup.claudeDir) throw new Error(`${where}.setup: architectCore/fakeTools write the scratch .claude/settings.json and need claudeDir:true`);
  if ((setup.architectCore || setup.fakeTools) && setup.hooks) throw new Error(`${where}.setup: architectCore/fakeTools cannot be combined with hooks:true (that keeps the project's whole hook block)`);
  if (setup.stub !== undefined) {
    if (!setup.stub || typeof setup.stub !== 'object') throw new Error(`${where}.setup.stub: must be an object`);
    checkKeys(setup.stub, STUB_KEYS, `${where}.setup.stub`);
    if (typeof setup.stub.role !== 'string' || !ID_RE.test(setup.stub.role)) throw new Error(`${where}.setup.stub.role: required (e.g. "coder")`);
    if (!Array.isArray(setup.stub.tools) || setup.stub.tools.length === 0 || setup.stub.tools.some((t) => typeof t !== 'string')) {
      throw new Error(`${where}.setup.stub.tools: must be a non-empty array of tool names`);
    }
  }
  if (!Array.isArray(s.assertions) || s.assertions.length === 0) throw new Error(`${where}: "assertions" must be a non-empty array`);
  s.assertions.forEach((a, i) => validateAssertion(a, `${where}.assertions[${i}]`));
  return s;
}

function loadScenarioFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    throw new Error(`cannot read scenario file ${file}: ${e.message}`);
  }
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    throw new Error(`${file}: not valid JSON (${e.message})`);
  }
  validateScenario(obj, file);
  const expectedId = path.basename(file, '.json');
  if (obj.id !== expectedId) throw new Error(`${file}: "id" (${obj.id}) must equal the file name (${expectedId})`);
  return obj;
}

function loadScenarioDir(dir) {
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
  if (files.length === 0) throw new Error(`no scenario files (*.json) in ${dir}`);
  return files.map((f) => loadScenarioFile(path.join(dir, f)));
}

module.exports = { RUN_DEFAULTS, runPlan, validateScenario, loadScenarioFile, loadScenarioDir };

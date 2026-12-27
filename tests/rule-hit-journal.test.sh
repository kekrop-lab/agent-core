#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the rule-hit journal (Task #719, Issue #712): the shared writer
# tooling/rule-hit-journal.cjs, its wiring into the hooks under
# tooling/hooks/ and into tooling/mcp-gitlab/server.cjs, the rule registry
# tooling/rule-registry.cjs, the refusal-text rule extractor
# tooling/mcp-gitlab/refusal-rule.cjs and the report tooling/rule-hit-report.cjs.
# Lives at the repository ROOT, outside every vendored layer, and drives the
# WORKING TREE copies as real subprocesses — the same shape as its sibling
# oracles (tests/mcp-gitlab-call-journal.test.sh, tests/git-bans-guard.test.sh).
#
# Scenarios:
#   1. WRITER — one well-formed line per record(); exactly the allowlisted
#      fields; no free text and no secret ever reaches the file (a payload
#      stuffed with a command line and a token leaves neither behind); an
#      unusable rule id / kind drops the line; an unusable role is written as
#      null; the main-checkout root is found from inside a linked worktree.
#   2. FAIL-SAFE — record() never throws on an unwritable journal directory,
#      and a hook's stdout verdict is byte-identical with a working and a
#      broken journal.
#   3. HOOK WIRING — real hook subprocesses: a deny writes its rule id, role
#      and session; a hint writes its row id; an allowed call writes nothing.
#   4. REGISTRY — every rule id a hook can emit is declared, and every
#      declared hook rule is still emitted by its hook.
#   5. SERVER WIRING — a real server.cjs subprocess: a handler refusal is
#      journaled under the rule name its own text carries, a permission
#      refusal and a schema refusal under their own gate names, an ok call and
#      a throw write nothing.
#   6. REPORT — counts, never-hit, repeat hits, the period filter, malformed
#      lines, rotated generations, empty journal, usage errors.
#
# Usage: sh tests/rule-hit-journal.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero. Needs node on PATH; no network, no token.
#
# Docs facts checked here (docs/mcp):
#   MCP-DIAG-19 — every server refusal is recorded in the rule-hit journal
#   MCP-DIAG-20 — a rule-hit line carries only allowlisted tokens
#   TLS-14 - rule-registry.cjs declares the rule ids and classes each as protective or procedural
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333) — see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$REPO_ROOT/tooling/rule-hit-journal.cjs" ] || { echo "ERROR: tooling/rule-hit-journal.cjs not found" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/rule-hit-journal-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# A minimal valid project config for the server subprocess of scenario 5.
cat > "$WORK_DIR/project-config.json" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 1,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": {},
  "naming": {}
}
EOF

cat > "$WORK_DIR/harness.cjs" <<'HARNESSEOF'
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = process.argv[2];
const workDir = process.argv[3];
const projectConfig = process.argv[4];

const journalMod = require(path.join(repoRoot, 'tooling', 'rule-hit-journal.cjs'));
const registry = require(path.join(repoRoot, 'tooling', 'rule-registry.cjs'));
const { ruleFromReason } = require(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'refusal-rule.cjs'));
const report = require(path.join(repoRoot, 'tooling', 'rule-hit-report.cjs'));
const { readText } = require(path.join(repoRoot, 'tests', 'lib', 'read-text.cjs'));

let failCount = 0;
function check(label, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label + (!cond && detail ? ' :: ' + detail : ''));
  if (!cond) failCount++;
}
function lines(file) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}
let counter = 0;
function freshDir() {
  const d = path.join(workDir, 'j' + counter++);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function withJournalDir(dir, fn) {
  const prev = process.env.RULE_HIT_JOURNAL_DIR;
  process.env.RULE_HIT_JOURNAL_DIR = dir;
  try {
    return fn();
  } finally {
    if (prev === undefined) delete process.env.RULE_HIT_JOURNAL_DIR;
    else process.env.RULE_HIT_JOURNAL_DIR = prev;
  }
}

// ---------------------------------------------------------------- 1. WRITER
const SECRET = 'glpat-SuperSecretTokenValue1234';
{
  const dir = freshDir();
  const file = path.join(dir, journalMod.JOURNAL_FILE);
  withJournalDir(dir, () => {
    journalMod.record({
      source: 'git-bans-guard',
      rule: 'git-bans-guard:force-push',
      kind: 'deny',
      payload: {
        agent_type: 'coder',
        agent_id: 'agent-abc123',
        session_id: 'sess-1',
        tool_name: 'Bash',
        tool_input: { command: `git push --force https://u:${SECRET}@h/x.git` },
        token: SECRET,
        transcript_path: '/home/x/.claude/projects/p/s.jsonl',
      },
    });
  });
  const got = lines(file);
  check('writer-one-line', got.length === 1, JSON.stringify(got));
  const e = got[0] || {};
  const keys = Object.keys(e).sort().join(',');
  check('writer-exact-allowlisted-fields', keys === 'agent_id,kind,role,rule,schema,session_id,source,ts', keys);
  check('writer-field-values', e.rule === 'git-bans-guard:force-push' && e.kind === 'deny' && e.role === 'coder' && e.agent_id === 'agent-abc123' && e.session_id === 'sess-1' && e.schema === 'rule-hit/1');
  check('writer-ts-is-iso', typeof e.ts === 'string' && !Number.isNaN(Date.parse(e.ts)));
  const raw = fs.readFileSync(file, 'utf8');
  check('writer-no-secret-no-command-text', !raw.includes(SECRET) && !raw.includes('git push') && !raw.includes('x.git') && !raw.includes('projects'));

  // An unusable value is nulled, never written through; an unusable id drops the line.
  withJournalDir(dir, () => {
    journalMod.record({ rule: 'a-hook:leg', kind: 'deny', role: `evil ${SECRET}`, sessionId: 'has spaces and ' + SECRET });
    journalMod.record({ rule: `no colon ${SECRET}`, kind: 'deny' });
    journalMod.record({ rule: 'a-hook:leg', kind: 'bogus-kind' });
    journalMod.record({});
    journalMod.record(null);
  });
  const after = lines(file);
  check('writer-bad-field-nulled-line-kept', after.length === 2 && after[1].role === null && after[1].session_id === null, JSON.stringify(after));
  check('writer-bad-rule-or-kind-dropped', after.length === 2);
  check('writer-bad-values-never-reach-file', !fs.readFileSync(file, 'utf8').includes(SECRET));

  // Worktree resolution: <main>/.git/worktrees/w1 is where a linked worktree's gitdir points.
  const main = path.join(workDir, 'main-checkout');
  const wt = path.join(main, '.claude', 'worktrees', 'agent-x');
  fs.mkdirSync(path.join(main, '.git', 'worktrees', 'agent-x'), { recursive: true });
  fs.mkdirSync(path.join(wt, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(wt, '.git'), 'gitdir: ' + path.join(main, '.git', 'worktrees', 'agent-x') + '\n');
  check('root-from-linked-worktree-subdir-is-main-checkout', path.resolve(journalMod.mainCheckoutRoot(path.join(wt, 'sub'))) === path.resolve(main));
  check('root-from-main-checkout', path.resolve(journalMod.mainCheckoutRoot(main)) === path.resolve(main));
  const prev = process.env.RULE_HIT_JOURNAL_DIR;
  delete process.env.RULE_HIT_JOURNAL_DIR;
  const p = journalMod.journalPath(path.join(wt, 'sub'));
  if (prev !== undefined) process.env.RULE_HIT_JOURNAL_DIR = prev;
  check('journal-path-default-is-main-claude-logs', path.resolve(p) === path.resolve(path.join(main, '.claude', 'logs', 'rule-hits.jsonl')), p);
}

// -------------------------------------------------------------- 2. FAIL-SAFE
{
  const blocker = path.join(workDir, 'a-regular-file');
  fs.writeFileSync(blocker, 'x');
  let threw = false;
  withJournalDir(path.join(blocker, 'sub'), () => {
    try {
      journalMod.record({ rule: 'x-hook:leg', kind: 'deny' });
    } catch {
      threw = true;
    }
  });
  check('failsafe-record-never-throws-on-unwritable-dir', threw === false);

  // The catch path itself: an exception raised INSIDE record() (here a payload
  // whose getter throws) must be swallowed too.
  let threw2 = false;
  try {
    journalMod.record({
      rule: 'x-hook:leg',
      kind: 'deny',
      payload: {
        get agent_type() {
          throw new Error('hostile payload');
        },
      },
    });
  } catch {
    threw2 = true;
  }
  check('failsafe-record-never-throws-on-internal-error', threw2 === false);
}

// ----------------------------------------------------------- 3. HOOK WIRING
function runHook(hook, payload, journalDir) {
  const r = spawnSync(process.execPath, [path.join(repoRoot, 'tooling', 'hooks', hook)], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: Object.assign({}, process.env, { RULE_HIT_JOURNAL_DIR: journalDir }),
  });
  return { stdout: r.stdout, status: r.status };
}
function bashPayload(command, extra) {
  return Object.assign({ tool_name: 'Bash', tool_input: { command }, session_id: 'sess-hook', agent_id: 'agent-h1', agent_type: 'coder', cwd: workDir }, extra || {});
}
{
  const dir = freshDir();
  const file = path.join(dir, journalMod.JOURNAL_FILE);
  const forcePush = runHook('git-bans-guard.cjs', bashPayload('git push --force origin main'), dir);
  check('hook-deny-verdict-unchanged', forcePush.status === 0 && /"permissionDecision":"deny"/.test(forcePush.stdout));
  let got = lines(file);
  check('hook-deny-journaled-with-rule-role-session', got.length === 1 && got[0].rule === 'git-bans-guard:force-push' && got[0].kind === 'deny' && got[0].role === 'coder' && got[0].agent_id === 'agent-h1' && got[0].session_id === 'sess-hook', JSON.stringify(got));

  runHook('git-bans-guard.cjs', bashPayload(`git push https://u:${SECRET}@h/x.git main`), dir);
  got = lines(file);
  check('hook-credential-leg-has-own-rule', got.length === 2 && got[1].rule === 'git-bans-guard:credential-arg', JSON.stringify(got));
  check('hook-journal-has-no-secret-or-command', !fs.readFileSync(file, 'utf8').includes(SECRET) && !fs.readFileSync(file, 'utf8').includes('x.git'));

  const allowed = runHook('git-bans-guard.cjs', bashPayload('git status'), dir);
  check('hook-allow-writes-nothing', allowed.stdout === '' && lines(file).length === 2);

  runHook('gitlab-fence.cjs', bashPayload('glab issue list'), dir);
  runHook('gitlab-fence.cjs', bashPayload('cat .claude/secrets/gitlab/coder.pat'), dir);
  runHook('push-credential-guard.cjs', bashPayload('git push origin main'), dir);
  runHook('commit-message-guard.cjs', bashPayload('git commit -m "Closes #5"'), dir);
  const rules = lines(file).map((l) => l.rule);
  check('hook-other-legs-journaled', ['gitlab-fence:glab-direct', 'gitlab-fence:pat-read', 'push-credential-guard:missing-recipe', 'commit-message-guard:closing-keyword'].every((r) => rules.includes(r)), rules.join(','));

  // Hint hook: a successful commit produces the commit-then-push hint and one hint line.
  const hintDir = freshDir();
  const hint = runHook(
    'after-command-hints.cjs',
    { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'git commit -m "x"' }, tool_response: { stdout: 'done', exit_code: 0 }, session_id: 'sess-hint', cwd: workDir },
    hintDir,
  );
  const hintLines = lines(path.join(hintDir, journalMod.JOURNAL_FILE));
  check('hint-journaled-with-row-id-and-output-unchanged', /additionalContext/.test(hint.stdout) && hintLines.length === 1 && hintLines[0].rule === 'after-command-hints:git-commit-then-push' && hintLines[0].kind === 'hint', JSON.stringify(hintLines));

  // Fail-safe at the hook level: identical stdout with a journal that cannot be written.
  const blocker = path.join(workDir, 'blocker-file-2');
  fs.writeFileSync(blocker, 'x');
  const broken = runHook('git-bans-guard.cjs', bashPayload('git push --force origin main'), path.join(blocker, 'sub'));
  check('hook-verdict-identical-with-broken-journal', broken.stdout === forcePush.stdout && broken.status === 0);
}

// ------------------------------------------------------------- 4. REGISTRY
{
  const hooksDir = path.join(repoRoot, 'tooling', 'hooks');
  const patterns = [
    /,\s*'([a-z][a-z-]*)',\s*input\)/g, // deny(msg, 'leg', input)
    /\btag\('([a-z][a-z-]*)'/g,
    /failedLegs\.push\('([a-z][a-z-]*)'/g,
    /recordRuleHit\('([a-z][a-z-]*)'/g,
    /verdict === [A-Za-z_.]+\) return '([a-z][a-z-]*)'/g, // gitlab-fence legOf()
    /^  return '([a-z][a-z-]*)';\n\}/gm, // legOf()'s final fall-through
    /\? '(recursion-bound)'/g,
    /^\s*'([a-z][a-z-]*)',\n\s*input,\n\s*\);/gm, // multi-line deny(...)
  ];
  const declared = Object.assign({}, registry.HOOK_DENIES, registry.HOOK_HINTS);
  for (const [hook, legs] of Object.entries(declared)) {
    const src = readText(path.join(hooksDir, hook + '.cjs'));
    const used = new Set();
    for (const re of patterns) {
      let m;
      re.lastIndex = 0;
      while ((m = re.exec(src)) !== null) used.add(m[1]);
    }
    if (hook === 'after-command-hints') {
      const re = /^\s*id: '([a-z][a-z-]*)',/gm;
      let m;
      while ((m = re.exec(src)) !== null) used.add(m[1]);
    }
    const missing = [...used].filter((l) => !legs.includes(l));
    check(`registry-${hook}-every-used-leg-declared`, missing.length === 0, 'used but not declared: ' + missing.join(','));
    const stale = legs.filter((l) => !used.has(l));
    check(`registry-${hook}-every-declared-leg-used`, stale.length === 0, 'declared but not used: ' + stale.join(','));
  }
  const hookFilesWithJournal = fs
    .readdirSync(hooksDir)
    .filter((f) => f.endsWith('.cjs') && fs.readFileSync(path.join(hooksDir, f), 'utf8').includes('rule-hit-journal'))
    .map((f) => f.replace(/\.cjs$/, ''))
    .sort();
  check('registry-covers-exactly-the-journaling-hooks', JSON.stringify(hookFilesWithJournal) === JSON.stringify(Object.keys(declared).sort()), hookFilesWithJournal.join(','));
  const ids = Object.keys(registry.RULES);
  check('registry-ids-all-match-writer-pattern', ids.every((id) => journalMod.RULE_ID_RE.test(id)), ids.filter((id) => !journalMod.RULE_ID_RE.test(id)).join(','));
  check('registry-entries-carry-source-and-kind', ids.every((id) => registry.RULES[id].source === id.split(':')[0] && ['deny', 'hint', 'refusal'].includes(registry.RULES[id].kind)));
}

// ----------------------------------------------------- 5. REFUSAL EXTRACTOR
{
  const TOKENISH = 'ghp-abcdef1234567890';
  const cases = [
    ['mr_merge', 'ERROR: mr_merge refused (approval): not approved\n{"rule":"approval"}', 'approval'],
    ['item_close', 'task-report-invalid: Task #5 report bad', 'task-report-invalid'],
    ['mr_merge', '(closing-keyword) title carries Closes #1', 'closing-keyword'],
    // a name the registry does not declare for THIS tool is not journaled, whatever pattern found it
    ['mr_merge', 'ERROR: mr_merge refused (made-up-rule): x', 'unclassified'],
    ['item_close', 'ERROR: item_close refused (approval): x', 'unclassified'],
    ['some_tool', 'task-report-invalid: x', 'unclassified'],
    // echoed caller text must never become the id (both unanchored shapes the reviewer named)
    ['mr_merge', `ERROR: title is bad: user text refused (${TOKENISH}) here`, 'unclassified'],
    ['mr_merge', `ERROR: mr_merge refused (approval): echoed refused (${TOKENISH})`, 'approval'],
    ['mr_merge', 'ERROR: title is bad: user text refused (approval) here', 'unclassified'], // a registered name, echoed
    ['mr_merge', `something went wrong, body had "rule": "${TOKENISH}" in it`, 'unclassified'],
    ['mr_merge', `ERROR: bad arg: {"rule":"approval"} echoed`, 'unclassified'],
    ['mr_merge', JSON.stringify({ error: 'x', rule: TOKENISH }), 'unclassified'],
    ['mr_merge', JSON.stringify({ error: `echo refused (approval)` }), 'unclassified'],
    ['mr_merge', 'some plain prose refusal', 'unclassified'],
    ['mr_merge', 'Task: prose with a colon', 'unclassified'],
    ['mr_merge', '', 'unclassified'],
    ['mr_merge', null, 'unclassified'],
    [undefined, 'ERROR: mr_merge refused (approval): x', 'unclassified'],
  ];
  for (const [tool, text, want] of cases) {
    const got = ruleFromReason(text, tool);
    check(`extract-${tool}-${String(want)}-${JSON.stringify(text).slice(0, 30)}`, got === want, `got ${got}`);
  }
}

// ------------------------------------------- 5a. TOOL LEGS PINNED TO THE CODE
{
  const tools = path.join(repoRoot, 'tooling', 'mcp-gitlab', 'tools');
  const read = (f) => fs.readFileSync(path.join(tools, f), 'utf8');
  const sources = {
    mr_merge: ['lib/merge-gate.cjs', 'mr-merge.cjs', '../call-context.cjs'],
    status_transition: ['lib/round-boundary.cjs'],
    handoff_accept: ['lib/round-boundary.cjs'],
    item_close: ['item-close.cjs'],
    sibling_issue_create: ['sibling-issue-create.cjs'],
  };
  for (const [tool, legs] of Object.entries(registry.TOOL_REFUSALS)) {
    check(`tool-legs-${tool}-has-a-source-to-pin-against`, Array.isArray(sources[tool]), 'add a source file for ' + tool);
    if (!sources[tool]) continue;
    const text = sources[tool].map(read).join('\n');
    for (const leg of legs) {
      // A refusal the code really builds: fail('leg' / refuse('leg' (possibly on the next line),
      // or an item-close refusal text that starts with `leg:`. An ok-result's `rule: 'leg'` does not count.
      // sibling_issue_create names its rule in the refusal payload (`rule: 'leg'`), which the journal reads from the JSON.
      const payloadRule = tool === 'sibling_issue_create' ? '|\\brule: \'' + leg + '\'' : '';
      const re = new RegExp('\\b(?:fail|refuse|refusal|CallStoppedError)\\(\\s*\'' + leg + '\'|' + String.fromCharCode(96) + leg + ': ' + payloadRule);
      check(`tool-leg-${tool}:${leg}-is-produced-by-the-code`, re.test(text));
    }
  }
  // The cross-project tool's refusals are JSON payloads carrying `rule`: the shape refusedResult really emits.
  for (const leg of ['target-repo-label-missing', 'sibling-issue-write-permission']) {
    check(`sibling-refusal-payload-journals-as-${leg}`, ruleFromReason(JSON.stringify({ error: 'x', rule: leg }), 'sibling_issue_create') === leg);
    check(`sibling-rule-${leg}-is-protective`, registry.RULES['sibling_issue_create:' + leg] && registry.RULES['sibling_issue_create:' + leg].class === 'protective');
  }
  // Behavioural half for the round gate: the real validator's refusals map to declared legs.
  const rb = require(path.join(tools, 'lib', 'round-boundary.cjs'));
  const none = rb.validateRoundDeclaration({});
  const both = rb.validateRoundDeclaration({ dispatch: {}, notDispatching: 'x' });
  check('round-validator-refusal-ids-are-declared-for-both-tools', ['status_transition', 'handoff_accept'].every((t) => [none, both].every((r) => r.ok === false && Object.prototype.hasOwnProperty.call(registry.RULES, `${t}:${r.rule}`))), JSON.stringify([none.rule, both.rule]));
  check('round-validator-refusal-text-journals-under-its-rule', ruleFromReason(`ERROR: status_transition refused (${none.rule}): x`, 'status_transition') === none.rule);
  // The old, never-refused ids must stay out.
  check('registry-has-no-ok-result-rule-ids', !registry.RULES['status_transition:round-open'] && !registry.RULES['status_transition:round-declaration']);
}

// ---------------------------------------------------------- 5b. SERVER WIRING
{
  const toolsDir = path.join(workDir, 'tools');
  fs.mkdirSync(toolsDir, { recursive: true });
  fs.writeFileSync(
    path.join(toolsDir, 'health.cjs'),
    `'use strict';
module.exports = {
  name: 'health',
  description: 'stub',
  inputSchema: { type: 'object', properties: { mode: { type: 'string' } }, required: ['mode'], additionalProperties: false },
  handler(args) {
    if (args.mode === 'ok') return { isError: false, content: [{ type: 'text', text: 'OK' }] };
    if (args.mode === 'named') return { isError: true, content: [{ type: 'text', text: 'ERROR: health refused (approval): ${SECRET} not approved' }] };
    if (args.mode === 'plain') return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'business refusal' }) }] };
    throw new Error('boom');
  },
};
`,
  );
  fs.writeFileSync(
    path.join(toolsDir, 'mr-merge.cjs'),
    `'use strict';
module.exports = { name: 'mr_merge', description: 'stub', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, handler() { return { isError: false, content: [{ type: 'text', text: 'ran' }] }; } };
`,
  );
  const dir = freshDir();
  const call = (id, name, args) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
  const input =
    [
      call(1, 'health', { mode: 'ok' }),
      call(2, 'health', { mode: 'named' }),
      call(3, 'health', { mode: 'plain' }),
      call(4, 'health', { mode: 'throw' }),
      call(5, 'health', { mode: 'ok', extra: 1 }),
      call(6, 'mr_merge', {}),
      call(7, 'does-not-exist', {}),
    ].join('\n') + '\n';
  const r = spawnSync(process.execPath, [path.join(repoRoot, 'tooling', 'mcp-gitlab', 'server.cjs')], {
    input,
    encoding: 'utf8',
    env: Object.assign({}, process.env, {
      MCP_GITLAB_ROLE: 'coder',
      MCP_GITLAB_TOOLS_DIR: toolsDir,
      MCP_GITLAB_LOG_DIR: path.join(workDir, 'mcp-logs'),
      MCP_GITLAB_PROJECT_CONFIG: projectConfig,
      RULE_HIT_JOURNAL_DIR: dir,
      CLAUDE_CODE_SESSION_ID: 'sess-server',
    }),
  });
  check('server-exit-zero', r.status === 0, String(r.status) + r.stderr);
  const got = lines(path.join(dir, journalMod.JOURNAL_FILE));
  const rules = got.map((g) => g.rule).sort();
  const want = ['health:schema-invalid', 'health:unclassified', 'health:unclassified', 'mr_merge:permission-denied'];
  check('server-journals-exactly-the-refusals', JSON.stringify(rules) === JSON.stringify(want), rules.join(','));
  check('server-lines-carry-kind-role-session', got.length > 0 && got.every((g) => g.kind === 'refusal' && g.role === 'coder' && g.session_id === 'sess-server'), JSON.stringify(got));
  check('server-journal-has-no-secret-or-refusal-text', !fs.readFileSync(path.join(dir, journalMod.JOURNAL_FILE), 'utf8').includes(SECRET) && !fs.readFileSync(path.join(dir, journalMod.JOURNAL_FILE), 'utf8').includes('not approved'));
}

// --------------------------------------------------------------- 6. REPORT
{
  // The real clock, not a fixed date: the CLI cases count their period back from the day they run.
  const NOW = Date.now();
  const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();
  const mk = (rule, ts, session, kind) => JSON.stringify({ schema: 'rule-hit/1', ts, rule, source: rule.split(':')[0], kind: kind || 'deny', role: 'coder', agent_id: null, session_id: session });
  const dir = freshDir();
  const file = path.join(dir, 'rule-hits.jsonl');
  const body = [
    mk('git-bans-guard:force-push', daysAgo(1), 's-aaaaaaaa'),
    mk('git-bans-guard:force-push', daysAgo(1), 's-aaaaaaaa'),
    mk('git-bans-guard:force-push', daysAgo(2), 's-aaaaaaaa'),
    mk('git-bans-guard:force-push', daysAgo(3), 's-bbbbbbbb'),
    mk('gitlab-fence:glab-direct', daysAgo(5), 's-bbbbbbbb'),
    mk('mr_merge:some-new-rule', daysAgo(5), 's-cccccccc', 'refusal'),
    mk('session-hygiene:role-conflict', daysAgo(200), 's-old'), // outside the period
    'this is not json',
    JSON.stringify({ rule: 'x:y' }), // no ts
  ].join('\n');
  fs.writeFileSync(file, body + '\n');
  // A rotated generation is read too.
  fs.writeFileSync(file + '.1', mk('gitlab-fence:glab-direct', daysAgo(10), 's-dddddddd') + '\n');
  const { entries, malformed } = report.readEntries(report.journalFiles(file));
  check('report-reads-rotated-generation-and-counts-malformed', entries.length === 8 && malformed === 2, `${entries.length}/${malformed}`);
  const rep = report.buildReport({ entries, now: NOW, days: 90, top: 10, rules: registry.RULES, malformed });
  check('report-counts-sorted-desc', rep.counts[0].rule === 'git-bans-guard:force-push' && rep.counts[0].hits === 4 && rep.counts[0].sessions === 2, JSON.stringify(rep.counts));
  check('report-period-excludes-old-hit', !rep.counts.some((c) => c.rule === 'session-hygiene:role-conflict') && rep.totalHits === 7, String(rep.totalHits));
  check('report-never-hit-lists-unseen-declared-rules', rep.neverHit.includes('session-hygiene:role-conflict') && rep.neverHit.includes('mr_merge:approval') && !rep.neverHit.includes('git-bans-guard:force-push') && !rep.neverHit.includes('gitlab-fence:glab-direct'));
  check('report-flags-undeclared-rule', rep.counts.find((c) => c.rule === 'mr_merge:some-new-rule').declared === false);
  check('report-repeats-per-session', rep.repeats.length > 0 && rep.repeats[0].rule === 'git-bans-guard:force-push' && rep.repeats[0].hits === 3 && rep.repeats[0].session === 's-aaaaaaaa', JSON.stringify(rep.repeats));
  check('report-wider-period-sees-old-hit', report.buildReport({ entries, now: NOW, days: 365, top: 10, rules: registry.RULES, malformed }).counts.some((c) => c.rule === 'session-hygiene:role-conflict'));
  check('report-journal-covers-from', rep.journalCoversFrom === daysAgo(200));

  const run = (args) => spawnSync(process.execPath, [path.join(repoRoot, 'tooling', 'rule-hit-report.cjs'), ...args], { encoding: 'utf8' });
  const text = run(['--journal', file, '--days', '3650']);
  check('report-cli-prints-three-tables', text.status === 0 && /1\. Hit counts/.test(text.stdout) && /2\. Protective, \d+ hits — kept regardless/.test(text.stdout) && /3\. Repeat hits/.test(text.stdout) && /git-bans-guard:force-push/.test(text.stdout), text.stdout + text.stderr);
  const json = run(['--journal', file, '--json']);
  const jsonRep = json.status === 0 ? JSON.parse(json.stdout) : { counts: [] };
  // No --days: the default period is 90 days, and the entry of 200 days ago is left out of it.
  check('report-cli-json-parses', jsonRep.days === 90 && jsonRep.totalHits === 7 && !jsonRep.counts.some((c) => c.rule === 'session-hygiene:role-conflict'), json.stdout + json.stderr);
  const empty = run(['--journal', path.join(dir, 'absent.jsonl')]);
  check('report-empty-journal-exits-zero-and-says-so', empty.status === 0 && /empty or absent/.test(empty.stdout), empty.stdout);
  // #734: an id as wide as (or wider than) the old 46-char column must still be separated from its count.
  check('report-empty-journal-protective-id-separated-from-count', /sibling_issue_create:target-repo-label-missing\s+0/.test(empty.stdout) && !/sibling_issue_create:target-repo-label-missing0/.test(empty.stdout), empty.stdout);
  const longId = 'x-'.repeat(30) + 'long-rule-id';
  const wide = report.render({ days: 1, totalHits: 1, journalCoversFrom: null, malformedLines: 0, counts: [{ rule: longId, declared: true, kind: 'k', hits: 1, sessions: 1, last: '2026-01-01T00:00:00Z' }], countsTotalRules: 1, protective: [{ rule: longId, hits: 5 }], neverHit: [], reviewListShown: false, repeats: [{ rule: longId, hits: 2, session: 'abcdefgh' }] });
  const wideLines = wide.split('\n').filter((l) => l.includes(longId));
  check('report-id-wider-than-old-column-keeps-a-space', wideLines.length === 3 && wideLines.every((l) => l.includes(longId + ' ')), wide);
  // --- #726: classes, protective block, review list gating, header ---
  const classes = Object.entries(registry.RULES).map(([id, r]) => [id, r.class]);
  check('registry-every-rule-has-a-class', classes.every(([, c]) => c === 'protective' || c === 'procedural'), JSON.stringify(classes.filter(([, c]) => c !== 'protective' && c !== 'procedural')));
  check('registry-protective-set-is-exactly-the-declared-table', Object.entries(registry.PROTECTIVE).every(([s, legs]) => legs.every((l) => registry.RULES[s + ':' + l] && registry.RULES[s + ':' + l].class === 'protective')) && Object.values(registry.PROTECTIVE).flat().length === classes.filter(([, c]) => c === 'protective').length);
  check('registry-classifies-the-named-protective-areas', ['git-bans-guard:force-push', 'git-bans-guard:no-verify', 'gitlab-secrets-file-fence:secrets-path', 'commit-identity-guard:identity-mismatch', 'vendored-file-write-fence:vendored-file-write', 'gitlab-fence:curl-host'].every((id) => registry.RULES[id].class === 'protective') && registry.RULES['mr_merge:approval'].class === 'procedural' && registry.RULES['after-command-hints:git-commit-then-push'].class === 'procedural');
  check('report-protective-never-a-removal-candidate', !rep.neverHit.some((id) => registry.RULES[id].class === 'protective') && rep.neverHit.length > 0 && rep.neverHit.every((id) => registry.RULES[id].class === 'procedural'));
  const protBlock = rep.protective.find((p) => p.rule === 'git-bans-guard:remote-set-url');
  check('report-protective-block-lists-zero-hit-rules-with-counts', protBlock && protBlock.hits === 0 && rep.protective.find((p) => p.rule === 'git-bans-guard:force-push').hits === 4 && rep.protective.length === classes.filter(([, c]) => c === 'protective').length, JSON.stringify(rep.protective));
  check('report-cli-protective-block-and-review-title', /Protective, \d+ hits — kept regardless/.test(text.stdout) && /git-bans-guard:remote-set-url\s+0/.test(text.stdout) && /Review — \d+ procedural rules/.test(text.stdout) && !/removal candidates/.test(text.stdout), text.stdout);
  check('report-header-states-period-and-blind-spot', /Journal covers .* to .* \(199 days\)/.test(text.stdout) && /Rules held only by instruction text are not in this report\./.test(text.stdout), text.stdout);
  const shortFile = path.join(dir, 'short.jsonl');
  fs.writeFileSync(shortFile, [mk('git-bans-guard:force-push', daysAgo(1), 's-x'), mk('gitlab-fence:glab-direct', daysAgo(10), 's-x')].join('\n') + '\n');
  const short = run(['--journal', shortFile]);
  const shortRep = JSON.parse(run(['--journal', shortFile, '--json']).stdout);
  check('report-short-period-suppresses-review-list', short.status === 0 && /too short/.test(short.stdout) && !/Review — /.test(short.stdout) && shortRep.neverHit.length === 0 && shortRep.reviewListShown === false && /Protective, \d+ hits/.test(short.stdout) && /Rules held only by instruction text/.test(short.stdout), short.stdout);
  const lowered = run(['--journal', shortFile, '--min-days', '5']);
  check('report-min-days-flag-lowers-the-bar', /Review — \d+ procedural rules/.test(lowered.stdout) && !/too short/.test(lowered.stdout), lowered.stdout);
  // Boundary of the minimum-period gate, through buildReport WITHOUT minDays so the signature default (30) is pinned too.
  const spanReport = (spanDays) => report.buildReport({ entries: [{ rule: 'git-bans-guard:force-push', ts: daysAgo(spanDays + 1) }, { rule: 'git-bans-guard:force-push', ts: daysAgo(1) }], now: NOW, days: 90, top: 10, rules: registry.RULES, malformed: 0 });
  check('report-review-list-shown-at-exactly-30-days', spanReport(30).journalSpanDays === 30 && spanReport(30).reviewListShown === true && spanReport(30).neverHit.length > 0, JSON.stringify(spanReport(30).journalSpanDays));
  check('report-review-list-hidden-at-29-days', spanReport(29).journalSpanDays === 29 && spanReport(29).reviewListShown === false && spanReport(29).neverHit.length === 0, JSON.stringify(spanReport(29).journalSpanDays));
  const bad = run(['--days', 'abc']);
  check('report-usage-error-exits-two', bad.status === 2 && /ERROR/.test(bad.stderr));
  const unknown = run(['--nope']);
  check('report-unknown-arg-exits-two', unknown.status === 2);
}

if (failCount > 0) process.exit(1);
console.log('HARNESS-ALL-PASS');
HARNESSEOF

set +e
OUTPUT="$(node "$WORK_DIR/harness.cjs" "$REPO_ROOT" "$WORK_DIR" "$WORK_DIR/project-config.json" 2>&1)"
EXIT=$?
set -e
printf '%s\n' "$OUTPUT"

if [ "$EXIT" -ne 0 ] || ! printf '%s' "$OUTPUT" | grep -q 'HARNESS-ALL-PASS'; then
  echo "FAIL: rule-hit journal scenario(s) failed (see PASS/FAIL lines above)" >&2
  exit 1
fi

echo "OK: rule-hit journal writer shape/no-secret/fail-safe, hook + server wiring, registry pin, refusal extractor and report all passed"

// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
'use strict';
/*
 * rule-registry — the declared universe of rule ids the rule-hit journal
 * (`tooling/rule-hit-journal.cjs`, Task #719) can see, so the report can say
 * which rules NEVER fired: a rule that is not listed here can only show up
 * when it fires, and a rule that never fires is exactly what the report is
 * for.
 *
 * ONE ENTRY PER RULE ID, ID = `<source>:<leg>`:
 *   - a hook's deny or hint: source is the hook's file name, leg its refusal
 *     (`git-bans-guard:force-push`) or, for the shared hint hook, the hint
 *     row's own id (`after-command-hints:git-commit-then-push`);
 *   - an MCP tool refusal: source is the tool name, leg the rule name the
 *     refusal already carries (`mr_merge:approval`).
 * Tool refusals are derived from the refusal text at run time
 * (`mcp-gitlab/refusal-rule.cjs`), so a tool rule missing from this list is
 * still journaled when it fires; the list only decides what the report can
 * call "never hit". Only the legs worth watching are listed for tools — the
 * merge gate and the round gates — not every `permission-denied` of every
 * tool.
 *
 * AN ENTRY IS AN OBJECT, NOT A BARE FLAG, ON PURPOSE: it carries `kind` and,
 * since Task #726, `class` — `protective` (secrets and credentials, commit and
 * push identity, destructive or history-rewriting git, the cross-project
 * boundary, writes to vendored files: worth keeping because it almost never
 * fires, so the report never offers it as a removal candidate) or
 * `procedural` (everything else). The classes are declared explicitly, per
 * rule id, in PROTECTIVE/PROCEDURAL below — never defaulted — and
 * `tests/rule-hit-journal.test.sh` fails a rule id that has no class (or two).
 * A `recursion-bound`/`module-load-failure` leg takes the class of the guard it
 * belongs to: it is that guard failing closed.
 *
 * `tests/rule-hit-journal.test.sh` pins this list against the code: every id
 * a hook passes to its journal call must be listed, and every hook id listed
 * must still be used, so the registry cannot drift from the hooks.
 *
 * Classified agent-facing, Task #719 — a data module read by the report and
 * by the oracle.
 */

const HOOK_DENIES = {
  'bash-host-guard': ['unscoped-walk', 'recursion-bound'],
  'commit-identity-guard': ['identity-mismatch', 'recursion-bound', 'powershell-module-load-failure', 'powershell-unanalysable'],
  'commit-message-guard': [
    'module-load-failure',
    'recursion-bound',
    'stdin-message-file',
    'here-string-message',
    'non-latin-message',
    'closing-keyword',
    'powershell-module-load-failure', 'powershell-unanalysable',
  ],
  'dispatch-guard': ['label-grammar', 'label-role-mismatch', 'isolation', 'mcp-server-down'],
  'git-bans-guard': [
    'credential-arg',
    'remote-set-url',
    'config-remote-url',
    'no-verify',
    'force-push',
    'kill-by-name',
    'recursion-bound',
    'powershell-module-load-failure', 'powershell-unanalysable',
  ],
  'gitlab-fence': ['glab-direct', 'gitlab-admin', 'pat-read', 'curl-host', 'curl-host-unknown', 'powershell-unanalysable', 'bash-unanalysable', 'module-load-failure', 'recursion-bound'],
  'gitlab-secrets-file-fence': ['secrets-path', 'path-unresolvable', 'secrets-pattern'],
  'glab-identity': ['inline-token-missing', 'recursion-bound', 'powershell-module-load-failure', 'powershell-unanalysable'],
  'push-credential-guard': ['missing-recipe', 'ownership', 'recursion-bound', 'powershell-module-load-failure', 'powershell-unanalysable'],
  'script-allowlist-guard': [
    'no-marker',
    'not-agent-facing',
    'architect-only',
    'recursion-bound',
    'powershell-module-load-failure', 'powershell-unanalysable',
  ],
  'session-hygiene': ['role-conflict'],
  'vendored-file-write-fence': ['vendored-file-write'],
};

const HOOK_HINTS = {
  'after-command-hints': [
    'git-push-access-denied',
    'git-commit-push-failed',
    'git-commit-then-push',
    'git-switch-own-branch',
    'git-placeholder-worktree',
    'curl-pipe-python-stdin',
    'python-c-backtick',
    'mojibake-roundtrip',
  ],
  'version-check': ['pin-behind-latest'],
};

// Tool refusal legs worth watching for "never fires" (see header). Each must
// be a refusal the code can really produce — the oracle pins them against the
// source (tests/rule-hit-journal.test.sh) — and refusal-rule.cjs journals a
// tool's refusal under its own name only when it is listed here.
const ROUND_REFUSALS = [
  'round-declaration-required',
  'round-declaration-ambiguous',
  'round-open-report-not-open',
  'round-open-report-already-finalized',
];
const TOOL_REFUSALS = {
  mr_merge: [
    'already-running',
    'approval',
    'barrier',
    'barrier-broken',
    'barrier-failed',
    'barrier-not-started',
    'barrier-running',
    'branch-currency',
    'call-budget',
    'closing-keyword',
    'mr-state',
    'not-applicable-diff',
    'pipeline',
    'pipeline-awaiting-action',
    'pipeline-not-run',
    'pipeline-running',
    'sha',
    'unresolved-threads',
  ],
  status_transition: ROUND_REFUSALS,
  handoff_accept: ROUND_REFUSALS,
  item_close: ['task-report-invalid', 'task-report-incomplete'],
  // The one cross-project write: its refusals guard the boundary (#732).
  sibling_issue_create: ['target-repo-label-missing', 'sibling-issue-write-permission'],
};

// The protective set (#726). A leg of a protective guard that fails closed
// (recursion-bound, module-load-failure) is protective with it. `no-verify`
// is protective too: it switches off the commit and push hooks wholesale
// (a consumer's secret scanners included), the same manifesto §7 ban as
// `force-push` — one reason, one class. `kill-by-name` is protective as well:
// it keeps one session from taking down the MCP servers and the other sessions
// on the host, and it almost never fires.
const PROTECTIVE = {
  'commit-identity-guard': ['identity-mismatch', 'recursion-bound', 'powershell-module-load-failure', 'powershell-unanalysable'],
  'git-bans-guard': [
    'credential-arg',
    'remote-set-url',
    'config-remote-url',
    'no-verify',
    'force-push',
    'kill-by-name',
    'recursion-bound',
    'powershell-module-load-failure', 'powershell-unanalysable',
  ],
  'gitlab-fence': ['glab-direct', 'gitlab-admin', 'pat-read', 'curl-host', 'curl-host-unknown', 'powershell-unanalysable', 'bash-unanalysable', 'module-load-failure', 'recursion-bound'],
  'gitlab-secrets-file-fence': ['secrets-path', 'path-unresolvable', 'secrets-pattern'],
  'glab-identity': ['inline-token-missing', 'recursion-bound', 'powershell-module-load-failure', 'powershell-unanalysable'],
  'push-credential-guard': ['missing-recipe', 'ownership', 'recursion-bound', 'powershell-module-load-failure', 'powershell-unanalysable'],
  'vendored-file-write-fence': ['vendored-file-write'],
  sibling_issue_create: ['target-repo-label-missing', 'sibling-issue-write-permission'],
};

// Every other declared rule, listed explicitly so a new id must be classified.
const PROCEDURAL = {
  'bash-host-guard': ['unscoped-walk', 'recursion-bound'],
  'commit-message-guard': [
    'module-load-failure',
    'recursion-bound',
    'stdin-message-file',
    'here-string-message',
    'non-latin-message',
    'closing-keyword',
    'powershell-module-load-failure', 'powershell-unanalysable',
  ],
  'dispatch-guard': ['label-grammar', 'label-role-mismatch', 'isolation', 'mcp-server-down'],
  'script-allowlist-guard': [
    'no-marker',
    'not-agent-facing',
    'architect-only',
    'recursion-bound',
    'powershell-module-load-failure', 'powershell-unanalysable',
  ],
  'session-hygiene': ['role-conflict'],
  'after-command-hints': [
    'git-push-access-denied',
    'git-commit-push-failed',
    'git-commit-then-push',
    'git-switch-own-branch',
    'git-placeholder-worktree',
    'curl-pipe-python-stdin',
    'python-c-backtick',
    'mojibake-roundtrip',
  ],
  'version-check': ['pin-behind-latest'],
  mr_merge: [
    'already-running',
    'approval',
    'barrier',
    'barrier-broken',
    'barrier-failed',
    'barrier-not-started',
    'barrier-running',
    'branch-currency',
    'call-budget',
    'closing-keyword',
    'mr-state',
    'not-applicable-diff',
    'pipeline',
    'pipeline-awaiting-action',
    'pipeline-not-run',
    'pipeline-running',
    'sha',
    'unresolved-threads',
  ],
  status_transition: ROUND_REFUSALS,
  handoff_accept: ROUND_REFUSALS,
  item_close: ['task-report-invalid', 'task-report-incomplete'],
};

/** id -> class, from the two explicit tables; an id listed in both is a conflict the test catches. */
function classOf(id) {
  const [source, ...rest] = id.split(':');
  const leg = rest.join(':');
  const inP = (PROTECTIVE[source] || []).includes(leg);
  const inQ = (PROCEDURAL[source] || []).includes(leg);
  if (inP && inQ) return 'conflict';
  return inP ? 'protective' : inQ ? 'procedural' : null;
}

/** id -> { source, kind, class } for every declared rule; `class` is null when unclassified (a test failure). */
function buildRules() {
  const rules = {};
  const add = (table, kind) => {
    for (const [source, legs] of Object.entries(table)) {
      for (const leg of legs) rules[`${source}:${leg}`] = { source, kind, class: classOf(`${source}:${leg}`) };
    }
  };
  add(HOOK_DENIES, 'deny');
  add(HOOK_HINTS, 'hint');
  add(TOOL_REFUSALS, 'refusal');
  return rules;
}

const RULES = buildRules();

module.exports = { RULES, HOOK_DENIES, HOOK_HINTS, TOOL_REFUSALS, PROTECTIVE, PROCEDURAL, classOf };

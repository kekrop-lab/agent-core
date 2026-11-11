#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/hooks-powershell-guards.md, docs/tooling/hooks-powershell.md):
#   TOOL-PSG-1  git-bans-guard applies its rules to a PowerShell call (force push, hook skipping, remote repoint, credential argument)
#   TOOL-PSG-2  commit-message-guard applies its rules to a PowerShell call (closing keyword, non-Latin letter, here-string, stdin, -m quoting)
#   TOOL-PSG-3  commit-identity-guard applies its rules to a PowerShell call (identity from `$env:NAME = 'value'` statements)
#   TOOL-PSG-4  push-credential-guard applies its rules to a PowerShell call (the provisioned-role-remote check and the commit-ownership leg)
#   TOOL-PSG-5  script-allowlist-guard applies its rules to a PowerShell call (the allowlist of tooling scripts)
#   TOOL-PSG-6  glab-identity applies its rule to a PowerShell call (`$env:GITLAB_TOKEN = ...` earlier in the call)
#   TOOL-PSG-7  bash-host-guard stays on the Bash tool only, on purpose (a PowerShell payload is allowed)
#   TOOL-PS-6   a PowerShell command a guard cannot analyse, and a missing shared module, are denied
# ---------------------------------------------------------------------------
# Oracle for the six PreToolUse shell guards on PowerShell-tool payloads
# (payloads with tool_name PowerShell, Task #903): git-bans-guard,
# commit-message-guard, commit-identity-guard, push-credential-guard,
# script-allowlist-guard and glab-identity, plus the contrast that
# bash-host-guard allows a PowerShell payload. Every case runs the REAL hook as
# a subprocess, the way Claude Code does, against the WORKING TREE copy; allow =
# empty stdout, deny = a JSON body with "permissionDecision":"deny".
#
# Mutation proof, in this file: for each guard the PowerShell branch is removed
# from a COPY of the hooks (the early return that lets only Bash through is put
# back), and the guard's PowerShell cases must turn red - every deny case for
# five guards, at least one case for glab-identity (whose Bash path also denies
# a plain `glab` with no `export`).
#
# It lives at the repository root outside every vendored layer and is picked up
# by the core CI test group. Needs node and git; no network.
#
# Usage: sh tests/powershell-guards.test.sh
# Exit: 0 and one OK line on a clean run; every failed case listed, non-zero
# exit otherwise.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

[ -f "$REPO_ROOT/tooling/hooks/powershell-guard.cjs" ] || { echo "ERROR: powershell-guard.cjs not found under $REPO_ROOT/tooling/hooks" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH (the fixtures are real scratch repositories)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/powershell-guards-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

PG_TEST_REPO_ROOT="$REPO_ROOT" \
PG_TEST_WORK_DIR="$WORK_DIR" \
node - <<'NODE'
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repo = process.env.PG_TEST_REPO_ROOT;
const work = process.env.PG_TEST_WORK_DIR;
const BT = '`'; // the PowerShell escape character

function git(cwd, args, env) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...(env || {}) } });
  if (r.status !== 0) throw new Error('git ' + args.join(' ') + ' failed: ' + r.stderr);
  return r.stdout;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const PARAMS = [
  '# Params',
  '',
  '## 6. Something else',
  '',
  '## 7. Agent identities',
  '',
  '| Role | GitLab username | Commit email | PAT file |',
  '|---|---|---|---|',
  '| Coder | `scr-coder` | `scr-coder@scr.local` | `.claude/secrets/gitlab/coder.pat` |',
  '| Reviewer | `scr-reviewer` | `scr-reviewer@scr.local` | `.claude/secrets/gitlab/reviewer.pat` |',
  '',
  '* **Architect:** `scr-architect` / `scr-architect@scr.local`, PAT `.claude/secrets/gitlab/architect.pat`.',
  '',
  '## 8. Next',
  '',
].join('\n');

// A scratch repository with an origin, an identities table and one commit
// per role: the push-ownership and identity fixtures.
const REMOTE = path.join(work, 'remote.git');
const REPO = path.join(work, 'repo');
git(work, ['init', '-q', '--bare', REMOTE]);
git(work, ['init', '-q', REPO]);
git(REPO, ['remote', 'add', 'origin', REMOTE]);
git(REPO, ['config', 'core.autocrlf', 'false']);
// Provisioned role remotes (the shape tooling/provision-push-remotes.sh writes) plus one role url without a credential section.
for (const role of ['coder', 'reviewer', 'architect']) {
  git(REPO, ['remote', 'add', role, 'http://' + role + '@localhost:8929/grp/proj.git']);
  git(REPO, ['config', '--add', 'credential.http://' + role + '@localhost:8929.helper', '']);
  git(REPO, ['config', '--add', 'credential.http://' + role + '@localhost:8929.helper', '!"/x/.claude/tooling/git-credential-agent.sh" "localhost:8929" --by-user "/x/pats"']);
}
git(REPO, ['remote', 'add', 'analyst', 'http://analyst@localhost:8929/grp/proj.git']);
fs.mkdirSync(path.join(REPO, '.claude'), { recursive: true });
fs.writeFileSync(path.join(REPO, '.claude', 'project_params.md'), PARAMS);
function commitAs(name, email, file) {
  fs.appendFileSync(path.join(REPO, file), file + '\n');
  git(REPO, ['add', file]);
  git(REPO, ['commit', '-q', '-m', 'c ' + file], {
    GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email,
  });
}
commitAs('A Human', 'human@example.com', 'base.txt');
git(REPO, ['branch', '-M', 'master']);
git(REPO, ['push', '-q', 'origin', 'master']);
git(REPO, ['fetch', '-q', 'origin']);
git(REPO, ['checkout', '-q', '-B', 'feat', 'origin/master']);
commitAs('scr-coder', 'scr-coder@scr.local', 'coder.txt');

// A directory that is not a repository (the push ownership leg cannot run there).
const PLAIN = path.join(work, 'plain');
fs.mkdirSync(PLAIN, { recursive: true });
fs.writeFileSync(path.join(PLAIN, 'msg-keyword.txt'), 'Subject\n\nCloses #7\n');
fs.writeFileSync(path.join(PLAIN, 'msg-clean.txt'), 'Subject\n\nPart of #7\n');

// A project for the script allowlist: classified scripts directly in tooling/.
const SA = path.join(work, 'sa');
fs.mkdirSync(path.join(SA, 'tooling', 'hooks'), { recursive: true });
fs.writeFileSync(path.join(SA, 'tooling', 'agent.sh'), '#!/bin/sh\n# Classified agent-facing, Task #1 - fixture.\n');
fs.writeFileSync(path.join(SA, 'tooling', 'ci.sh'), '#!/bin/sh\n# Classified ci-only, Task #1 - fixture.\n');
fs.writeFileSync(path.join(SA, 'tooling', 'ci.cjs'), '// Classified ci-only, Task #1 - fixture.\n');
fs.writeFileSync(path.join(SA, 'tooling', 'none.sh'), '#!/bin/sh\n# no marker\n');
fs.writeFileSync(path.join(SA, 'tooling', 'hooks', 'x.cjs'), '// not governed\n');

// ---------------------------------------------------------------------------
// Hook copies: a full set (for the mutations) and a set without a module.
// ---------------------------------------------------------------------------
function copyTooling(destRoot, omit) {
  const hooksDest = path.join(destRoot, 'tooling', 'hooks');
  fs.mkdirSync(hooksDest, { recursive: true });
  for (const f of fs.readdirSync(path.join(repo, 'tooling', 'hooks'))) {
    if (f.endsWith('.cjs') && !(omit || []).includes(f)) fs.copyFileSync(path.join(repo, 'tooling', 'hooks', f), path.join(hooksDest, f));
  }
  fs.copyFileSync(path.join(repo, 'tooling', 'rule-hit-journal.cjs'), path.join(destRoot, 'tooling', 'rule-hit-journal.cjs'));
  fs.copyFileSync(path.join(repo, 'tooling', 'closing-keyword-guard.sh'), path.join(destRoot, 'tooling', 'closing-keyword-guard.sh'));
  fs.cpSync(path.join(repo, 'tooling', 'mcp-gitlab', 'tools', 'lib'), path.join(destRoot, 'tooling', 'mcp-gitlab', 'tools', 'lib'), { recursive: true });
  return hooksDest;
}

function hookPath(hooksDir, guard) {
  return path.join(hooksDir, guard + '.cjs');
}

function run(hooksDir, guard, tool, command, opts) {
  const o = opts || {};
  const payload = { tool_name: tool, tool_input: { command } };
  if (o.cwd) payload.cwd = o.cwd;
  const r = spawnSync(process.execPath, [hookPath(hooksDir, guard)], {
    input: JSON.stringify(payload),
    env: { ...process.env, CLAUDE_PROJECT_DIR: o.projectDir || repo },
    encoding: 'utf8',
  });
  let verdict = 'allow';
  let reason = '';
  if (r.stdout) {
    const out = JSON.parse(r.stdout);
    verdict = out.hookSpecificOutput.permissionDecision;
    reason = out.hookSpecificOutput.permissionDecisionReason;
  }
  return { verdict, reason, status: r.status };
}

// ---------------------------------------------------------------------------
// Cases: [fact, guard, name, command, expect, options]. options: cwd,
// projectDir, contains (a substring of the deny reason).
// ---------------------------------------------------------------------------
const cases = [];
function add(fact, guard, name, command, expect, options) {
  cases.push({ fact, guard, name, command, expect, options: options || {} });
}
const UNANALYSABLE = 'could not be analysed';

// --- TOOL-PSG-1 git-bans-guard -------------------------------------------
const GB = 'git-bans-guard';
add('TOOL-PSG-1', GB, 'force-push-denied', 'git push --force origin main', 'deny', { contains: 'force-push' });
add('TOOL-PSG-1', GB, 'force-push-short-flag-denied', 'git push -f origin main', 'deny');
add('TOOL-PSG-1', GB, 'force-with-lease-denied', 'git push --force-with-lease origin main', 'deny');
add('TOOL-PSG-1', GB, 'plus-refspec-denied', 'git push origin +HEAD:main', 'deny');
add('TOOL-PSG-1', GB, 'call-operator-force-push-denied', "& git push --force origin main", 'deny');
add('TOOL-PSG-1', GB, 'start-process-force-push-denied', "Start-Process git -ArgumentList 'push','--force','origin','main'", 'deny');
add('TOOL-PSG-1', GB, 'start-process-argument-string-denied', "Start-Process -FilePath git -ArgumentList 'push --force origin main' -NoNewWindow", 'deny');
add('TOOL-PSG-1', GB, 'git-exe-with-directory-denied', "& 'C:\\Program Files\\Git\\cmd\\git.exe' push --force origin main", 'deny');
add('TOOL-PSG-1', GB, 'quoted-words-denied', 'git "push" \'--force\' origin main', 'deny');
add('TOOL-PSG-1', GB, 'backtick-split-word-denied', 'git pu' + BT + 'sh --for' + BT + 'ce origin main', 'deny');
add('TOOL-PSG-1', GB, 'later-statement-denied', 'Write-Output ok; git status; git push -f', 'deny');
add('TOOL-PSG-1', GB, 'script-block-denied', 'Invoke-Command -ScriptBlock { git push --force }', 'deny');
add('TOOL-PSG-1', GB, 'nested-pwsh-denied', "pwsh -NoProfile -Command \"git push --force\"", 'deny');
add('TOOL-PSG-1', GB, 'nested-bash-denied', "bash -c 'git push --force origin main'", 'deny');
add('TOOL-PSG-1', GB, 'no-verify-commit-denied', "git commit --no-verify -m 'x'", 'deny', { contains: 'hooks' });
add('TOOL-PSG-1', GB, 'remote-set-url-denied', 'git remote set-url origin https://example.invalid/x.git', 'deny');
add('TOOL-PSG-1', GB, 'config-remote-url-denied', 'git config remote.origin.url https://example.invalid/x.git', 'deny');
add('TOOL-PSG-1', GB, 'credential-argument-denied', "git push 'https://user:secret@example.invalid/x.git' main", 'deny', { contains: 'credential-shaped' });
add('TOOL-PSG-1', GB, 'credential-in-c-value-denied', "git -c 'remote.origin.pushurl=https://user:secret@example.invalid/x.git' push origin main", 'deny');
add('TOOL-PSG-1', GB, 'unanalysable-computed-command-denied', '& $tool push --force', 'deny', { contains: UNANALYSABLE });
add('TOOL-PSG-1', GB, 'unanalysable-unterminated-quote-denied', "git push 'origin", 'deny', { contains: UNANALYSABLE });
add('TOOL-PSG-1', GB, 'unanalysable-invoke-expression-denied', 'Invoke-Expression $cmd', 'deny', { contains: UNANALYSABLE });
add('TOOL-PSG-1', GB, 'plain-push-allowed', 'git push origin main', 'allow');
add('TOOL-PSG-1', GB, 'push-dry-run-allowed', 'git push -n origin main', 'allow');
add('TOOL-PSG-1', GB, 'status-allowed', 'git status', 'allow');
add('TOOL-PSG-1', GB, 'commit-allowed', "git commit -m 'Add the thing'", 'allow');
add('TOOL-PSG-1', GB, 'non-git-command-allowed', 'Get-ChildItem -Recurse | Select-Object -First 3', 'allow');
add('TOOL-PSG-1', GB, 'banned-text-as-data-allowed', "Write-Output 'git push --force'", 'allow');
add('TOOL-PSG-1', GB, 'config-read-allowed', 'git config remote.origin.url', 'allow');

// --- TOOL-PSG-2 commit-message-guard -------------------------------------
const CM = 'commit-message-guard';
const cm = { cwd: PLAIN };
add('TOOL-PSG-2', CM, 'closing-keyword-double-quotes-denied', 'git commit -m "Closes #1"', 'deny', Object.assign({ contains: 'closing-keyword' }, cm));
add('TOOL-PSG-2', CM, 'closing-keyword-single-quotes-denied', "git commit -m 'Fixes #2'", 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-call-operator-denied', '& git commit -m "Resolves #3"', 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-start-process-denied', "Start-Process git -ArgumentList 'commit','-m','Closes #4' -Wait", 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-backtick-escape-denied', 'git commit -m "Cl' + BT + 'oses #5"', 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-doubled-quote-escape-denied', "git commit -m 'It''s done, closes #6'", 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-long-flag-denied', 'git commit --message="Closes #7"', 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-bundled-am-denied', 'git commit -am "Closes #8"', 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-in-file-denied', 'git commit -F msg-keyword.txt', 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-nested-bash-denied', "bash -c 'git commit -m \"Closes #9\"'", 'deny', cm);
add('TOOL-PSG-2', CM, 'closing-keyword-after-other-commands-denied', 'Get-Date; git add .; git commit -m "Closes #10"', 'deny', cm);
add('TOOL-PSG-2', CM, 'non-latin-letter-denied', 'git commit -m "Fix \u0418"', 'deny', Object.assign({ contains: 'not English' }, cm));
add('TOOL-PSG-2', CM, 'here-string-denied', "git commit -m @'\nSubject\n\nBody\n'@", 'deny', Object.assign({ contains: 'here-string' }, cm));
add('TOOL-PSG-2', CM, 'double-quoted-here-string-denied', 'git commit -m @"\nSubject\n"@', 'deny', cm);
add('TOOL-PSG-2', CM, 'here-string-in-long-message-flag-denied', "git commit --message=@'\nSubject\n'@", 'deny', Object.assign({ contains: 'here-string' }, cm));
add('TOOL-PSG-2', CM, 'here-string-in-start-process-argument-list-denied', "Start-Process git -ArgumentList 'commit','-m',@'\nSubject\n'@", 'deny', Object.assign({ contains: 'here-string' }, cm));
add('TOOL-PSG-2', CM, 'here-string-in-parentheses-denied', "git commit -m (@'\nSubject\n'@)", 'deny', Object.assign({ contains: 'here-string' }, cm));
add('TOOL-PSG-2', CM, 'stdin-message-denied', "'Subject' | git commit -F -", 'deny', Object.assign({ contains: 'stdin' }, cm));
add('TOOL-PSG-2', CM, 'unanalysable-denied', "git commit -m 'Closes #11", 'deny', Object.assign({ contains: UNANALYSABLE }, cm));
add('TOOL-PSG-2', CM, 'unanalysable-computed-command-denied', '& $g commit -m x', 'deny', Object.assign({ contains: UNANALYSABLE }, cm));
add('TOOL-PSG-2', CM, 'plain-message-allowed', 'git commit -m "Add the guard"', 'allow', cm);
add('TOOL-PSG-2', CM, 'reference-without-keyword-allowed', "git commit -m 'Part of #12'", 'allow', cm);
add('TOOL-PSG-2', CM, 'reference-in-file-allowed', 'git commit -F msg-clean.txt', 'allow', cm);
add('TOOL-PSG-2', CM, 'call-operator-clean-allowed', '& git commit -m "Refs #13"', 'allow', cm);
add('TOOL-PSG-2', CM, 'keyword-outside-a-commit-allowed', 'Write-Output "Closes #14"', 'allow', cm);
add('TOOL-PSG-2', CM, 'other-git-command-allowed', 'git log --oneline', 'allow', cm);
add('TOOL-PSG-2', CM, 'non-latin-text-outside-a-commit-allowed', 'Write-Output "\u0418"', 'allow', cm);

// --- TOOL-PSG-3 commit-identity-guard ------------------------------------
const CI = 'commit-identity-guard';
const ci = { cwd: REPO };
const ids = (n, e) =>
  "$env:GIT_AUTHOR_NAME = '" + n + "'; $env:GIT_AUTHOR_EMAIL = '" + e + "'; $env:GIT_COMMITTER_NAME = '" + n +
  "'; $env:GIT_COMMITTER_EMAIL = '" + e + "'; ";
const coder = ids('scr-coder', 'scr-coder@scr.local');
add('TOOL-PSG-3', CI, 'recorded-identity-allowed', coder + 'git commit -F msg.txt', 'allow', ci);
add('TOOL-PSG-3', CI, 'recorded-identity-call-operator-allowed', coder + '& git commit -F msg.txt', 'allow', ci);
add('TOOL-PSG-3', CI, 'recorded-identity-start-process-allowed', coder + "Start-Process git -ArgumentList 'commit','-F','msg.txt'", 'allow', ci);
add('TOOL-PSG-3', CI, 'recorded-identity-glued-assignments-allowed',
  "$env:GIT_AUTHOR_NAME='scr-reviewer';$env:GIT_AUTHOR_EMAIL='scr-reviewer@scr.local';$env:GIT_COMMITTER_NAME='scr-reviewer';$env:GIT_COMMITTER_EMAIL='scr-reviewer@scr.local'; git commit -F msg.txt", 'allow', ci);
add('TOOL-PSG-3', CI, 'recorded-identity-lower-case-names-allowed',
  "$env:git_author_name = 'scr-coder'; $env:git_author_email = 'scr-coder@scr.local'; $env:git_committer_name = 'scr-coder'; $env:git_committer_email = 'scr-coder@scr.local'; git commit -F msg.txt", 'allow', ci);
add('TOOL-PSG-3', CI, 'no-identity-denied', 'git commit -F msg.txt', 'deny', Object.assign({ contains: 'identity does not match' }, ci));
add('TOOL-PSG-3', CI, 'another-roles-email-with-this-name-denied', ids('scr-coder', 'scr-reviewer@scr.local') + 'git commit -F msg.txt', 'deny', ci);
add('TOOL-PSG-3', CI, 'unrecorded-identity-denied', ids('someone-else', 'someone@example.com') + 'git commit -F msg.txt', 'deny', ci);
add('TOOL-PSG-3', CI, 'committer-missing-denied',
  "$env:GIT_AUTHOR_NAME = 'scr-coder'; $env:GIT_AUTHOR_EMAIL = 'scr-coder@scr.local'; git commit -F msg.txt", 'deny', ci);
add('TOOL-PSG-3', CI, 'identity-set-after-the-commit-denied', 'git commit -F msg.txt; ' + coder, 'deny', ci);
add('TOOL-PSG-3', CI, 'computed-identity-denied',
  "$env:GIT_AUTHOR_NAME = $name; $env:GIT_AUTHOR_EMAIL = 'scr-coder@scr.local'; $env:GIT_COMMITTER_NAME = 'scr-coder'; $env:GIT_COMMITTER_EMAIL = 'scr-coder@scr.local'; git commit -F msg.txt", 'deny', ci);
add('TOOL-PSG-3', CI, 'identity-set-by-set-item-denied',
  "Set-Item env:GIT_AUTHOR_NAME 'scr-coder'; Set-Item env:GIT_AUTHOR_EMAIL 'scr-coder@scr.local'; Set-Item env:GIT_COMMITTER_NAME 'scr-coder'; Set-Item env:GIT_COMMITTER_EMAIL 'scr-coder@scr.local'; git commit -F msg.txt", 'deny', ci);
add('TOOL-PSG-3', CI, 'start-process-without-identity-denied', "Start-Process git -ArgumentList 'commit','-m','x'", 'deny', ci);
add('TOOL-PSG-3', CI, 'merge-without-identity-denied', 'git merge origin/master', 'deny', ci);
add('TOOL-PSG-3', CI, 'nested-bash-commit-without-identity-denied', "bash -c 'git commit -m x'", 'deny', ci);
add('TOOL-PSG-3', CI, 'unanalysable-denied', "$env:GIT_AUTHOR_NAME = 'x'; & $g commit", 'deny', Object.assign({ contains: UNANALYSABLE }, ci));
add('TOOL-PSG-3', CI, 'merge-abort-allowed', 'git merge --abort', 'allow', ci);
add('TOOL-PSG-3', CI, 'merge-ff-only-allowed', 'git merge --ff-only origin/master', 'allow', ci);
add('TOOL-PSG-3', CI, 'status-allowed', 'git status', 'allow', ci);
add('TOOL-PSG-3', CI, 'non-git-command-allowed', 'Get-ChildItem', 'allow', ci);

// --- TOOL-PSG-4 push-credential-guard ------------------------------------
const PC = 'push-credential-guard';
const pc = { cwd: REPO };
const NOT_PROVISIONED = 'not a push to a provisioned role remote';
add('TOOL-PSG-4', PC, 'origin-push-denied', 'git push origin main', 'deny', Object.assign({ contains: NOT_PROVISIONED }, pc));
add('TOOL-PSG-4', PC, 'origin-push-call-operator-denied', '& git push origin main', 'deny', pc);
add('TOOL-PSG-4', PC, 'origin-push-start-process-denied', "Start-Process git -ArgumentList 'push','origin','main'", 'deny', pc);
add('TOOL-PSG-4', PC, 'bare-push-denied', 'git push', 'deny', Object.assign({ contains: 'git push <role> HEAD:<task-branch>' }, pc));
add('TOOL-PSG-4', PC, 'unprovisioned-role-url-denied', 'git push analyst main', 'deny', Object.assign({ contains: 'sh .claude/tooling/provision-push-remotes.sh' }, pc));
add('TOOL-PSG-4', PC, 'old-recipe-denied', "git -c credential.helper= -c 'credential.helper=!x.sh' push coder main", 'deny', Object.assign({ contains: '`-c` or `--config-env` option is not accepted' }, pc));
add('TOOL-PSG-4', PC, 'non-credential-config-option-denied', 'git -c remote.coder.pushurl=https://other-host/x.git push coder main', 'deny', pc);
add('TOOL-PSG-4', PC, 'config-env-statement-denied', "$env:GIT_CONFIG_COUNT = '1'; git push coder main", 'deny', Object.assign({ contains: 'exactly as `-c` does' }, pc));
add('TOOL-PSG-4', PC, 'config-env-set-item-denied', "Set-Item env:GIT_CONFIG_PARAMETERS \"'remote.coder.pushurl=x'\"; git push coder main", 'deny', pc);
add('TOOL-PSG-4', PC, 'repo-env-statement-denied', "$env:GIT_DIR = 'C:/x/other/.git'; git push coder main", 'deny', Object.assign({ contains: 'exactly as a global `--git-dir`' }, pc));
add('TOOL-PSG-4', PC, 'repo-env-work-tree-denied', "$env:GIT_WORK_TREE = 'C:/x/other'; git push coder main", 'deny', pc);
add('TOOL-PSG-4', PC, 'repo-env-set-item-denied', "Set-Item env:GIT_COMMON_DIR 'C:/x/other/.git'; git push coder main", 'deny', pc);
add('TOOL-PSG-4', PC, 'abbreviated-repo-option-denied', 'git push --rep=origin coder main', 'deny', Object.assign({ contains: 'abbreviated long option' }, pc));
add('TOOL-PSG-4', PC, 'abbreviated-receive-pack-denied', 'git push --receive-p coder origin main', 'deny', pc);
add('TOOL-PSG-4', PC, 'abbreviated-exec-denied', 'git push --ex coder origin main', 'deny', pc);
add('TOOL-PSG-4', PC, 'known-flags-allowed', 'git push --dry-run coder main', 'allow', pc);
add('TOOL-PSG-4', PC, 'credential-option-double-quoted-denied', 'git -c "credential.helper=!x.sh" push coder main', 'deny', pc);
add('TOOL-PSG-4', PC, 'push-in-a-later-statement-denied', 'Get-Date; git push origin main', 'deny', pc);
add('TOOL-PSG-4', PC, 'nested-bash-push-denied', "bash -c 'git push origin main'", 'deny', pc);
add('TOOL-PSG-4', PC, 'set-location-denied', 'Set-Location . ; git push coder main', 'deny', Object.assign({ contains: 'no `cd` and no global option' }, pc));
add('TOOL-PSG-4', PC, 'dash-C-denied', 'git -C . push coder main', 'deny', pc);
add('TOOL-PSG-4', PC, 'not-a-repository-denied', 'git push coder main', 'deny', { cwd: PLAIN, contains: 'could not be read' });
add('TOOL-PSG-4', PC, 'unanalysable-denied', '& $g push origin main', 'deny', Object.assign({ contains: UNANALYSABLE }, pc));
add('TOOL-PSG-4', PC, 'role-remote-push-allowed', 'git push coder main', 'allow', pc);
add('TOOL-PSG-4', PC, 'role-remote-call-operator-push-allowed', '& git push coder main', 'allow', pc);
add('TOOL-PSG-4', PC, 'role-remote-start-process-push-allowed', "Start-Process git -ArgumentList 'push','coder','main'", 'allow', pc);
add('TOOL-PSG-4', PC, 'role-remote-nested-bash-push-allowed', "bash -c 'git push coder main'", 'allow', pc);
add('TOOL-PSG-4', PC, 'non-push-git-allowed', 'git fetch origin', 'allow', pc);
add('TOOL-PSG-4', PC, 'non-git-allowed', 'Write-Output "git push origin main"', 'allow', pc);
// The commit-ownership leg: a coder commit pushed to the reviewer's remote.
add('TOOL-PSG-4', PC, 'ownership-wrong-remote-denied', 'git push reviewer feat', 'deny', { cwd: REPO, contains: 'belong to the `coder` role' });
add('TOOL-PSG-4', PC, 'ownership-own-remote-allowed', 'git push coder feat', 'allow', { cwd: REPO });
add('TOOL-PSG-4', PC, 'ownership-architect-remote-allowed', 'git push architect feat', 'allow', { cwd: REPO });

// --- TOOL-PSG-5 script-allowlist-guard -----------------------------------
const SAG = 'script-allowlist-guard';
const sa = { cwd: SA, projectDir: SA };
add('TOOL-PSG-5', SAG, 'ci-only-script-call-operator-denied', '& ./tooling/ci.sh', 'deny', Object.assign({ contains: 'ci-only' }, sa));
add('TOOL-PSG-5', SAG, 'ci-only-script-backslash-path-denied', '& .\\tooling\\ci.sh', 'deny', sa);
add('TOOL-PSG-5', SAG, 'ci-only-script-upper-case-extension-denied', '& ./tooling/CI.SH', 'deny', sa);
add('TOOL-PSG-5', SAG, 'ci-only-script-dot-sourced-denied', '. ./tooling/ci.sh', 'deny', sa);
add('TOOL-PSG-5', SAG, 'ci-only-script-via-bash-denied', 'bash tooling/ci.sh', 'deny', sa);
add('TOOL-PSG-5', SAG, 'ci-only-script-via-node-denied', 'node tooling/ci.cjs', 'deny', sa);
add('TOOL-PSG-5', SAG, 'ci-only-script-via-node-exe-denied', 'node.exe ./tooling/ci.cjs', 'deny', sa);
add('TOOL-PSG-5', SAG, 'ci-only-script-start-process-denied', "Start-Process bash -ArgumentList 'tooling/ci.sh'", 'deny', sa);
add('TOOL-PSG-5', SAG, 'ci-only-script-nested-bash-denied', "bash -c 'bash tooling/ci.sh'", 'deny', sa);
add('TOOL-PSG-5', SAG, 'unmarked-script-denied', '& ./tooling/none.sh', 'deny', Object.assign({ contains: 'Classified' }, sa));
add('TOOL-PSG-5', SAG, 'relative-script-after-set-location-denied', 'Set-Location tooling; bash ci.sh', 'deny', sa);
add('TOOL-PSG-5', SAG, 'relative-script-after-cd-path-parameter-denied', 'cd -Path:tooling; node ci.cjs', 'deny', sa);
add('TOOL-PSG-5', SAG, 'relative-script-after-skippable-cd-denied', 'cd tooling || cd ..; bash ci.sh', 'deny', sa);
add('TOOL-PSG-5', SAG, 'unanalysable-denied', '& $script', 'deny', Object.assign({ contains: UNANALYSABLE }, sa));
add('TOOL-PSG-5', SAG, 'agent-facing-script-allowed', '& ./tooling/agent.sh', 'allow', sa);
add('TOOL-PSG-5', SAG, 'agent-facing-script-via-bash-allowed', 'bash tooling/agent.sh', 'allow', sa);
add('TOOL-PSG-5', SAG, 'agent-facing-script-after-set-location-allowed', 'Set-Location tooling; bash agent.sh', 'allow', sa);
add('TOOL-PSG-5', SAG, 'start-process-working-directory-denied', "Start-Process bash -ArgumentList 'ci.sh' -WorkingDirectory tooling", 'deny', Object.assign({ contains: 'ci-only' }, sa));
add('TOOL-PSG-5', SAG, 'start-process-working-directory-first-denied', "Start-Process -WorkingDirectory tooling node 'ci.cjs'", 'deny', sa);
add('TOOL-PSG-5', SAG, 'start-process-filepath-working-directory-denied', "Start-Process -FilePath node -ArgumentList 'ci.cjs' -WorkingDirectory tooling", 'deny', sa);
add('TOOL-PSG-5', SAG, 'start-process-working-directory-colon-form-denied', "Start-Process bash -ArgumentList 'ci.sh' -WorkingDirectory:tooling", 'deny', sa);
add('TOOL-PSG-5', SAG, 'start-process-working-directory-prefix-denied', "Start-Process bash -ArgumentList 'ci.sh' -Working tooling", 'deny', sa);
add('TOOL-PSG-5', SAG, 'start-process-working-directory-nested-pwsh-denied', "Start-Process pwsh -ArgumentList '-NoProfile','-Command','bash ci.sh' -WorkingDirectory tooling", 'deny', sa);
add('TOOL-PSG-5', SAG, 'start-process-computed-working-directory-denied', "Start-Process bash -ArgumentList 'agent.sh' -WorkingDirectory $dir", 'deny', Object.assign({ contains: UNANALYSABLE }, sa));
add('TOOL-PSG-5', SAG, 'start-process-working-directory-agent-facing-allowed', "Start-Process bash -ArgumentList 'agent.sh' -WorkingDirectory tooling", 'allow', sa);
add('TOOL-PSG-5', SAG, 'start-process-working-directory-does-not-outlive-the-process-allowed', "Start-Process -FilePath hostname -WorkingDirectory tooling; bash ci.cjs", 'allow', sa);
add('TOOL-PSG-5', SAG, 'script-below-tooling-hooks-allowed', 'node tooling/hooks/x.cjs', 'allow', sa);
add('TOOL-PSG-5', SAG, 'inline-node-allowed', "node -e 'console.log(1)'", 'allow', sa);
add('TOOL-PSG-5', SAG, 'nested-bash-without-script-allowed', "bash -c 'echo hi'", 'allow', sa);
add('TOOL-PSG-5', SAG, 'non-script-command-allowed', 'Get-ChildItem tooling', 'allow', sa);
add('TOOL-PSG-5', SAG, 'script-name-as-data-allowed', "Write-Output 'tooling/ci.sh'", 'allow', sa);

// --- TOOL-PSG-6 glab-identity --------------------------------------------
const GL = 'glab-identity';
add('TOOL-PSG-6', GL, 'glab-without-token-denied', 'glab api user', 'deny', { contains: 'GITLAB_TOKEN' });
add('TOOL-PSG-6', GL, 'glab-call-operator-without-token-denied', '& glab mr list', 'deny');
add('TOOL-PSG-6', GL, 'glab-start-process-without-token-denied', "Start-Process glab -ArgumentList 'api','user'", 'deny');
add('TOOL-PSG-6', GL, 'glab-exe-without-token-denied', '& glab.exe api user', 'deny');
add('TOOL-PSG-6', GL, 'token-set-after-the-glab-call-denied', "glab api user; $env:GITLAB_TOKEN = 'x'", 'deny');
add('TOOL-PSG-6', GL, 'glab-in-nested-pwsh-without-token-denied', 'pwsh -NoProfile -Command "glab api user"', 'deny');
add('TOOL-PSG-6', GL, 'glab-in-nested-bash-without-token-denied', "bash -c 'glab api user'", 'deny');
add('TOOL-PSG-6', GL, 'unanalysable-denied', '& $cli api user', 'deny', { contains: UNANALYSABLE });
add('TOOL-PSG-6', GL, 'inline-token-allowed', "$env:GITLAB_TOKEN = 'x'; glab api user", 'allow');
add('TOOL-PSG-6', GL, 'inline-token-call-operator-allowed', "$env:GITLAB_TOKEN = 'x'; & glab mr list", 'allow');
add('TOOL-PSG-6', GL, 'inline-token-glued-allowed', "$env:GITLAB_TOKEN='x'; glab api user", 'allow');
add('TOOL-PSG-6', GL, 'inline-token-from-file-allowed', '$env:GITLAB_TOKEN = (Get-Content .claude/secrets/gitlab/coder.pat); glab api user', 'allow');
add('TOOL-PSG-6', GL, 'inline-token-start-process-allowed', "$env:GITLAB_TOKEN = 'x'; Start-Process glab -ArgumentList 'api','user'", 'allow');
add('TOOL-PSG-6', GL, 'version-needs-no-token-allowed', 'glab --version', 'allow');
add('TOOL-PSG-6', GL, 'help-needs-no-token-allowed', 'glab -h', 'allow');
add('TOOL-PSG-6', GL, 'config-get-needs-no-token-allowed', 'glab config get host', 'allow');
add('TOOL-PSG-6', GL, 'non-glab-allowed', 'Get-Date', 'allow');
add('TOOL-PSG-6', GL, 'glab-as-data-allowed', "Write-Output 'glab api user'", 'allow');

// --- TOOL-PSG-7 bash-host-guard stays Bash-only --------------------------
// The guard acts only on a Windows host; the platform is forced to win32 in a
// child process so the contrast holds on any host.
function runBashHostGuard(tool) {
  const script =
    'Object.defineProperty(process, "platform", { value: "win32" }); require(process.argv[1]);';
  const r = spawnSync(process.execPath, ['-e', script, path.join(repo, 'tooling', 'hooks', 'bash-host-guard.cjs')], {
    input: JSON.stringify({ tool_name: tool, tool_input: { command: 'find / -name x' } }),
    encoding: 'utf8',
  });
  return r.stdout;
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------
let failures = 0;
let count = 0;
function fail(label, detail) {
  failures++;
  process.stdout.write('FAIL [' + label + '] ' + detail + '\n');
}
function checkTrue(fact, name, ok, detail) {
  count++;
  if (!ok) fail(fact + ': ' + name, detail);
}

const realHooks = path.join(repo, 'tooling', 'hooks');
for (const c of cases) {
  count++;
  const r = run(realHooks, c.guard, 'PowerShell', c.command, c.options);
  const label = c.fact + ': ' + c.guard + '/' + c.name;
  if (r.verdict !== c.expect) {
    fail(label, 'expected ' + c.expect + ', got ' + r.verdict + (r.reason ? ' (' + r.reason.slice(0, 200) + ')' : ''));
  } else if (c.expect === 'deny' && c.options.contains && !r.reason.includes(c.options.contains)) {
    fail(label, 'deny reason lacks [' + c.options.contains + ']: ' + r.reason.slice(0, 300));
  }
}

// TOOL-PSG-7: Bash gets the deny on the win32 host, PowerShell the allow.
const bashHostBash = runBashHostGuard('Bash');
const bashHostPs = runBashHostGuard('PowerShell');
checkTrue('TOOL-PSG-7', 'bash-host-guard-denies-the-bash-walk-of-the-msys-root', bashHostBash.includes('"permissionDecision":"deny"'), 'Bash payload: [' + bashHostBash.slice(0, 200) + ']');
checkTrue('TOOL-PSG-7', 'bash-host-guard-allows-the-same-text-on-the-powershell-tool', bashHostPs === '', 'PowerShell payload: [' + bashHostPs.slice(0, 200) + ']');

// TOOL-PS-6 / PSG: a missing shared module is a deny on the PowerShell path
// and costs the Bash path nothing.
const MODULE_GUARDS = [
  [GB, 'git push origin main', {}],
  [CM, 'git commit -m "x"', cm],
  [CI, 'git commit -m "x"', ci],
  [PC, 'git push origin main', pc],
  [SAG, 'node tooling/agent.sh', sa],
  [GL, 'glab --version', {}],
];
for (const omit of ['powershell-guard.cjs', 'powershell-tokenize.cjs']) {
  const dir = path.join(work, 'without-' + omit);
  const hooks = copyTooling(dir, [omit]);
  for (const [guard, command, options] of MODULE_GUARDS) {
    const ps = run(hooks, guard, 'PowerShell', command, options);
    checkTrue('TOOL-PS-6', guard + '-denies-a-powershell-call-without-' + omit, ps.verdict === 'deny' && ps.reason.includes('PowerShell command could not be'), 'verdict ' + ps.verdict + ': ' + ps.reason.slice(0, 200));
    const bash = run(hooks, guard, 'Bash', 'echo hello', options);
    checkTrue('TOOL-PS-6', guard + '-still-allows-an-unrelated-bash-call-without-' + omit, bash.verdict === 'allow', 'Bash verdict ' + bash.verdict);
  }
}

// ---------------------------------------------------------------------------
// Mutation proof: put back the Bash-only gate of each guard in a copy of the
// hooks and require its PowerShell cases to turn red.
// ---------------------------------------------------------------------------
const BASH_ONLY_GATE = {
  'git-bans-guard': ["if (toolName !== 'Bash' && !isPowerShell) return allow();", "if (toolName !== 'Bash') return allow();"],
  'commit-message-guard': ["if (toolName !== 'Bash' && !isPs) return allow();", "if (toolName !== 'Bash') return allow();"],
  'commit-identity-guard': ["if (toolName !== 'Bash' && !isPs) return allow();", "if (toolName !== 'Bash') return allow();"],
  'push-credential-guard': ["if (toolName !== 'Bash' && !isPowerShell) return allow();", "if (toolName !== 'Bash') return allow();"],
  'script-allowlist-guard': ["if (toolName !== 'Bash' && !isPowerShell) return allow();", "if (toolName !== 'Bash') return allow();"],
  'glab-identity': ["if (typeof toolName === 'string' && toolName.toLowerCase() === 'powershell') return mainPowerShell(input, command);", ''],
};
for (const guard of Object.keys(BASH_ONLY_GATE)) {
  const dir = path.join(work, 'mutated-' + guard);
  const hooks = copyTooling(dir, []);
  const file = hookPath(hooks, guard);
  const [from, to] = BASH_ONLY_GATE[guard];
  const source = fs.readFileSync(file, 'utf8');
  if (!source.includes(from)) {
    fail('mutation: ' + guard, 'the PowerShell branch anchor was not found in the hook; update BASH_ONLY_GATE: ' + from);
    continue;
  }
  fs.writeFileSync(file, source.replace(from, () => to));
  const own = cases.filter((c) => c.guard === guard);
  const denyCases = own.filter((c) => c.expect === 'deny');
  let flipped = 0;
  let denyFlipped = 0;
  for (const c of own) {
    const r = run(hooks, guard, 'PowerShell', c.command, c.options);
    if (r.verdict !== c.expect) {
      flipped++;
      if (c.expect === 'deny') denyFlipped++;
    }
  }
  count++;
  if (guard === 'glab-identity') {
    // The Bash path reads the same text with the Bash tokenizer: it still denies a plain `glab`.
    if (flipped < 1 || denyFlipped < 1) fail('mutation: ' + guard, 'removing the PowerShell branch turned ' + flipped + ' case(s) red (' + denyFlipped + ' deny)');
  } else if (denyFlipped !== denyCases.length) {
    fail('mutation: ' + guard, 'removing the PowerShell branch turned only ' + denyFlipped + ' of ' + denyCases.length + ' deny case(s) red');
  }
}

// Targeted mutations: take one branch out of a guard and require the cases
// that exercise exactly that branch to turn red.
const TARGETED_MUTATIONS = [
  {
    name: 'start-process-working-directory',
    guard: 'script-allowlist-guard',
    from: 'const wd = startProcessWorkingDirectory(cmd.args);',
    to: 'const wd = null;',
    cases: /^start-process-(computed-)?working-directory|^start-process-filepath-working|^start-process-working-directory-(first|colon|prefix|nested)/,
  },
  {
    name: 'here-string-anywhere-in-a-word',
    guard: 'commit-message-guard',
    from: "const HERE_STRING_SOURCE_RE = /(^|[=(,:\\s])@",
    to: "const HERE_STRING_SOURCE_RE = /^@",
    cases: /^here-string-in-/,
  },
];
for (const m of TARGETED_MUTATIONS) {
  const hooks = copyTooling(path.join(work, 'targeted-' + m.name), []);
  const file = hookPath(hooks, m.guard);
  const source = fs.readFileSync(file, 'utf8');
  count++;
  if (!source.includes(m.from)) {
    fail('mutation: ' + m.name, 'anchor not found in ' + m.guard + '; update TARGETED_MUTATIONS: ' + m.from);
    continue;
  }
  fs.writeFileSync(file, source.replace(m.from, () => m.to));
  const targeted = cases.filter((c) => c.guard === m.guard && c.expect === 'deny' && m.cases.test(c.name));
  const flipped = targeted.filter((c) => run(hooks, m.guard, 'PowerShell', c.command, c.options).verdict !== 'deny');
  if (targeted.length === 0 || flipped.length !== targeted.length) {
    fail('mutation: ' + m.name, 'removing the branch turned ' + flipped.length + ' of ' + targeted.length + ' targeted deny case(s) red');
  }
}

// ---------------------------------------------------------------------------
// The tokenizer's assignment record (what TOOL-PSG-3 and TOOL-PSG-6 read).
// ---------------------------------------------------------------------------
const { analyse } = require(path.join(repo, 'tooling', 'hooks', 'powershell-tokenize.cjs'));
const a = analyse("$env:A = 'x y'; $env:B='z'; $env:C = $v; $env:D += 'q'; $n = 3; git status");
checkTrue('TOOL-PSG-3', 'tokenizer-reports-assignments', a.ok && a.assignments.length === 5, JSON.stringify(a));
if (a.ok) {
  const by = Object.fromEntries(a.assignments.map((x) => [x.name, x]));
  checkTrue('TOOL-PSG-3', 'spaced-assignment-value', by['env:A'] && by['env:A'].value === 'x y' && by['env:A'].dynamic === false, JSON.stringify(by['env:A']));
  checkTrue('TOOL-PSG-3', 'glued-assignment-value', by['env:B'] && by['env:B'].value === 'z' && by['env:B'].dynamic === false, JSON.stringify(by['env:B']));
  checkTrue('TOOL-PSG-3', 'computed-assignment-is-dynamic', by['env:C'] && by['env:C'].dynamic === true, JSON.stringify(by['env:C']));
  checkTrue('TOOL-PSG-3', 'compound-assignment-is-dynamic', by['env:D'] && by['env:D'].dynamic === true, JSON.stringify(by['env:D']));
  checkTrue('TOOL-PSG-3', 'assignment-precedes-the-later-command', a.commands.findIndex((c) => c.base === 'git') >= by['env:A'].at, JSON.stringify(a.commands.map((c) => c.base)));
}

// ---------------------------------------------------------------------------
// Wiring (TOOL-PSG-8 is checked in full by the bootstrap tests; here the
// repository's own settings.json and bootstrap.sh).
// ---------------------------------------------------------------------------
function matchersFor(settings, marker) {
  const out = [];
  for (const group of settings.hooks.PreToolUse || []) {
    for (const h of group.hooks || []) if (typeof h.command === 'string' && h.command.includes(marker)) out.push(group.matcher);
  }
  return out;
}
const settings = JSON.parse(fs.readFileSync(path.join(repo, '.claude', 'settings.json'), 'utf8'));
const bootstrap = fs.readFileSync(path.join(repo, 'bootstrap.sh'), 'utf8');
for (const guard of ['git-bans-guard', 'commit-message-guard', 'commit-identity-guard', 'push-credential-guard', 'script-allowlist-guard', 'glab-identity']) {
  const m = matchersFor(settings, 'tooling/hooks/' + guard + '.cjs');
  checkTrue('TOOL-PSG-8', guard + '-wired-on-bash-and-powershell-in-this-repository', m.length === 1 && m[0] === 'Bash|PowerShell', 'matchers: ' + JSON.stringify(m));
  const re = new RegExp("upsert\\(group\\(data\\.hooks, 'PreToolUse'\\), '" + guard.replace(/-/g, '\\-') + "\\.cjs', [A-Z_]+, 'Bash\\|PowerShell'\\)");
  checkTrue('TOOL-PSG-8', guard + '-upserted-by-bootstrap-with-bash-powershell', re.test(bootstrap), 'bootstrap.sh does not upsert ' + guard + '.cjs with Bash|PowerShell');
}
const hostMatchers = matchersFor(settings, 'tooling/hooks/bash-host-guard.cjs');
checkTrue('TOOL-PSG-7', 'bash-host-guard-stays-on-bash-in-this-repository', hostMatchers.length === 1 && hostMatchers[0] === 'Bash', 'matchers: ' + JSON.stringify(hostMatchers));
checkTrue('TOOL-PSG-7', 'bash-host-guard-stays-on-bash-in-bootstrap', /upsert\(group\(data\.hooks, 'PreToolUse'\), 'bash-host-guard\.cjs', BASH_HOST_GUARD, 'Bash'\)/.test(bootstrap), 'bootstrap.sh does not upsert bash-host-guard.cjs with Bash');
const wired = spawnSync(process.execPath, [path.join(repo, 'tooling', 'check-hooks-wired.cjs')], { cwd: repo, encoding: 'utf8' });
checkTrue('TOOL-PSG-8', 'check-hooks-wired-accepts-the-entries', wired.status === 0, 'check-hooks-wired exited ' + wired.status + ': ' + (wired.stdout + wired.stderr).slice(0, 300));

if (failures > 0) {
  process.stderr.write('ERROR: ' + failures + ' case(s) failed\n');
  process.exit(1);
}
process.stdout.write('OK: all powershell-guards.test.sh cases passed (' + count + ' checks, six PreToolUse shell guards on PowerShell payloads, mutation proof included)\n');
NODE

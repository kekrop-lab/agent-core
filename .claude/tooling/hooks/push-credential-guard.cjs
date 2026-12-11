#!/usr/bin/env node
// VENDORED from agent-core@v2.53.1 — do not edit here; open a task in agent-core
/*
 * push-credential-guard — a PreToolUse hook on the Bash and PowerShell tools
 * (Task #449; PowerShell since #903: the same legs on the `git push` commands
 * the shared PowerShell tokenizer resolves, through `./powershell-guard.cjs`; a
 * PowerShell command it cannot analyse is DENIED, where the Bash path below
 * fails open). Rebuilt at Task #1042 (TOOL-CRED-4..8, 14): it denies a resolved
 * `git push` unless the remote it names is a PROVISIONED ROLE REMOTE.
 *
 * THE DEFECTS THIS GUARD EXISTS FOR.
 *   - Issue #448: a dispatched role ran a bare `git push origin HEAD:<branch>`,
 *     the ambient Git Credential Manager answered with a cached token belonging
 *     to a DIFFERENT agent user, the push succeeded, the commits were correctly
 *     authored, and the only trace was the MR's "added N commits" byline.
 *   - Issue #1041: the guard's own earlier answer (a `-c credential.helper=`
 *     reset plus a `-c credential.helper='!...'` entry on the push command line)
 *     is refused by the Claude Code harness inside a worktree-isolated agent, so
 *     no dispatched role could push at all. The credential routing is now
 *     PERSISTENT repository configuration written once per clone by
 *     `tooling/provision-push-remotes.sh` (TOOL-CRED-5), and a role selects its
 *     identity only by the remote it names: `git push <role> HEAD:<branch>`.
 *
 * THE ALLOWANCE CHECK (TOOL-CRED-7). A `git push` is allowed only when the remote
 * it names exists in the repository the command targets with a url
 * `<scheme>://<role>@<host>[:<port>]/...` AND the repository-local config holds
 * that url's `[credential "<scheme>://<role>@<host>[:<port>]"]` section with
 * exactly the empty reset and then the agent helper. The reset matters: a
 * `<role>@host` url with NO section falls through to the global credential
 * manager and its stored human credential (measured at Task #1042, the #448 hole
 * again). `origin`, a bare push, a url or path as remote, an unknown remote, a
 * remote with a `pushurl` and a remote without that section are therefore denied.
 *   - ANY `-c`/`--config-env` global option on a push is denied (round 1 of #1042:
 *     not only `credential.*`): `remote.<name>.pushurl`, `url.<base>.insteadOf` or
 *     `include` would redirect the push to an address whose credential routing is
 *     not the role's. The old recipe is not accepted, so one push path exists. The
 *     same for a `GIT_CONFIG`, `GIT_CONFIG_COUNT`/`_KEY_<n>`/`_VALUE_<n>`,
 *     `GIT_CONFIG_PARAMETERS`, `GIT_CONFIG_GLOBAL` or `GIT_CONFIG_SYSTEM` name anywhere
 *     in the command text (`resolveCommand` drops env assignments, so the text is
 *     scanned); a variable exported by an earlier tool call is a known, unreachable limit.
 *   - A `GIT_DIR`, `GIT_WORK_TREE` or `GIT_COMMON_DIR` name in the command text of a
 *     push is denied the same way (round 2 of #1042): they are the environment twins of
 *     the global `--git-dir`/`--work-tree`, and git would operate on another repository
 *     than the one whose config the check reads.
 *   - KNOWN LIMIT, not inspected: a `HOME`/`XDG_CONFIG_HOME`/`USERPROFILE` override can
 *     swap the GLOBAL config (and with it the credential manager) for a push; the guard
 *     reads only the repository's own config and no environment value.
 *   - git accepts any unambiguous PREFIX of a long option (`--rep=origin` is
 *     `--repo=origin`), so a `--` push option that is not on the guard's list of
 *     known flags is denied instead of guessed at; a bundled short cluster with `o` too.
 *   - A global `-C`/`--git-dir`/`--work-tree`, a `cd`/`pushd` in the command, a
 *     missing `cwd` and a failed or timed-out `git` call DENY: the repository the
 *     check must read is then unknown, and a guard that cannot read the config
 *     cannot vouch for the push.
 *   - `--dry-run`/`-n` is a push attempt like any other (it still contacts the
 *     remote). Every role is checked alike, the Architect's session included,
 *     in the main checkout and in a linked worktree (they share one `.git/config`).
 *
 * THIS GUARD DOES NOT RESOLVE THE ACTING ROLE (Tasks #455, #879). No signal tells a
 * dispatched role's identity while it runs: a dispatched sub-session's banner
 * reaches the transcript only afterwards, so a banner scan would confidently
 * return the orchestrating Architect and deny every correct push (or advise a
 * role to push under the Architect's identity). The message therefore prints
 * `<role>` as a placeholder and the commit-ownership leg below keys on the
 * COMMITS' identity, never on who is acting.
 *
 * THE COMMIT-OWNERSHIP LEG (Task #870, TOOL-CRED-14..18) runs after the allowance
 * check. The role is the user of the remote's url; the pushed commits are computed
 * from the command alone (`git rev-list <src>... --not --remotes`), each COMMITTER
 * is resolved to a role through the shared section-7 table (`identity-table.cjs`),
 * and the push is denied when a commit's role differs from the remote's role.
 * `architect` is exempt (TOOL-CRED-12). It fails open in every case where the set
 * or a role cannot be established (TOOL-CRED-16) and every git call is
 * time-bounded. Known limits: TOOL-CRED-18. The exclusion is `--remotes` (every
 * remote-tracking ref), not `--remotes=<remote>`: a role remote is push-only (no
 * fetch refspec), so it has no tracking refs of its own and the narrower form
 * would count the branch's whole history, other roles' commits included.
 *
 * REUSED, NEVER RESTATED: `./shell-tokenize.cjs` (tokenizer, segments, substitution
 * bodies, here-doc bodies), `./command-resolve.cjs` (env/wrapper/`sh -c`/`eval`/
 * subshell resolution), `./identity-table.cjs`, `./native-path.cjs`. Each is
 * `require()`d inside a try/catch; the guard fails open when the tokenizer, the
 * resolver or the path module is missing (a missing identity table disables only
 * the ownership leg).
 *
 * Segment/recursion shape, modeled on `git-bans-guard.cjs`'s `checkSegment()`/
 * `evaluateCommandString()`: every segment is resolved via `command-resolve.cjs`,
 * and the guard recurses into a `sh -c`/`bash -c`/`eval` operand, every `$(...)`/
 * backtick body and every here-doc BODY, bounded by the shared
 * `MAX_RECURSION_DEPTH` and failing CLOSED once that bound is reached with content
 * uninspected.
 *
 * A HEREDOC BODY WHOSE OPENER LINE HAS AN EXEMPT SHAPE IS NOT JUDGED (Task #1233;
 * TOOL-CRED-9, TOOL-CRED-24..28): `cat`/`tee` to a file, `git commit -F -` and
 * `git commit -m "$(cat <<'DELIM'` with a quoted delimiter, so a document that merely
 * quotes a `git push` is allowed. The one shape allow-list is
 * `shellTokenize.exemptHeredocBodies()` in `./shell-tokenize.cjs`, shared with
 * `gitlab-fence.cjs` and `commit-identity-guard.cjs`, never copied; `main()` cuts the
 * exempt bodies out of the raw text once, before any parsing. Every other heredoc body
 * keeps being recursed into, fail closed, and the deny message then says why.
 *
 * THE DENY MESSAGE IS THE ONE HOME OF THE PUSH COMMAND (TOOL-CRED-8, Task #698). It
 * prints `git push <role> <the denied push's own arguments>`; when provisioning is
 * missing, the provisioning command and who runs it; the placeholder-branch route
 * for a push with no explicit refspec; the heredoc-authoring rule. The failure side
 * of a push (Access denied after it ran) is `after-command-hints.cjs`'s.
 *
 * The journal leg is still named `missing-recipe` (the rule-registry vocabulary the
 * rule-hit journal and its report key on; renaming it would orphan history).
 *
 * Known, accepted gaps, the same bounded best-effort direction every sibling accepts:
 *   - Global git options this guard does not recognize (anything `-`-prefixed that is
 *     not `-C`/`-c`/`--work-tree`/`--git-dir`/a self-contained `--foo=bar` token) are
 *     skipped one token at a time (`git-bans-guard.cjs`'s `skipGlobalOptions()`).
 *   - A shell variable in the push command is not resolved (undecidable), so a remote
 *     spelled through a variable is read as the literal text.
 *
 * Fails OPEN on: unparsable stdin JSON, a missing `tool_input.command`, a missing
 * tokenizer/resolver module, and any exception in the matching logic outside the
 * config read (a failed config read is a deny, above).
 */

'use strict';

const fs = require('fs');
const { execFileSync } = require('child_process');

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

let commandResolve;
try {
  commandResolve = require('./command-resolve.cjs');
} catch {
  commandResolve = null;
}

// The ownership leg's two helpers (Task #870): the shared §7 reader
// (`identity-table.cjs`, extracted from `commit-identity-guard.cjs` so the
// table is never read by a second copy) and the MSYS path translation. A
// load failure of `identity-table.cjs` disables the ownership leg only; one of
// `native-path.cjs` (the allowance check needs it to read the config) fails
// the whole guard open.
let identityTable;
try {
  identityTable = require('./identity-table.cjs');
} catch {
  identityTable = null;
}
let nativePath;
try {
  nativePath = require('./native-path.cjs');
} catch {
  nativePath = null;
}

// Rule-hit journal (#719): one line per deny, fail-safe — a journal failure
// (or a missing module) never changes this hook's verdict.
let ruleHitJournal = null;
try {
  ruleHitJournal = require('../rule-hit-journal.cjs');
} catch {
  ruleHitJournal = null;
}

function recordRuleHit(rule, payload) {
  try {
    if (ruleHitJournal && typeof rule === 'string') {
      ruleHitJournal.record({ source: 'push-credential-guard', rule: 'push-credential-guard:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the verdict
  }
}

// The leg that produced the verdict about to be returned — set where the
// message is built (`tag`), read by main() when it denies. A deny verdict
// propagates straight up, so the last tag set is the verdict's own leg.
let lastLeg = null;
function tag(leg, message) {
  lastLeg = leg;
  return message;
}

function allow() {
  // #1240: the command was judged under the new tokenizer reading; judge it under the master reading too (a deny there
  // exits), then allow. See shell-tokenize.cjs, "TWO READINGS".
  if (shellTokenize) shellTokenize.nextReading(main);
  process.exit(0);
}

function deny(reason, rule, payload) {
  recordRuleHit(rule, payload);
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

function readStdin() {
  try {
    // Cached: the guard may run main() a second time under the other tokenizer reading (#1240).
    return shellTokenize ? shellTokenize.cachedStdin(() => fs.readFileSync(0, 'utf8')) : fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// Every git call here is bounded: a stuck git must never hang a push. In the
// allowance check a timeout is a deny (the config could not be read); in the
// ownership leg it is an allow (TOOL-CRED-19, item 4). The env override exists
// only so the test can force the timeout path deterministically (a 1 ms bound)
// instead of sleeping 5 s; an unset or non-positive value keeps the 5000 ms
// default.
const GIT_TIMEOUT_MS =
  Number.parseInt(process.env.PUSH_CREDENTIAL_GUARD_GIT_TIMEOUT_MS, 10) > 0
    ? Number.parseInt(process.env.PUSH_CREDENTIAL_GUARD_GIT_TIMEOUT_MS, 10)
    : 5000;

function runGit(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: GIT_TIMEOUT_MS,
    windowsHide: true,
  });
}

/**
 * Resolves `gitArgs` (the tokens AFTER the resolved command word `git`
 * itself) into `{ cValues, relocated, subIdx }`: `cValues` is every `-c`'s own
 * VALUE token (and every `--config-env`'s `name=ENV` value), `relocated` is true
 * when a global `-C`/`--git-dir`/`--work-tree` moves the repository the command
 * targets, and `subIdx` is the index, into `gitArgs`, of the first
 * subcommand-candidate token (`gitArgs.length` when none is present). Mirrors
 * `git-bans-guard.cjs`'s `skipGlobalOptions()` global-option skip (same
 * documented, accepted gap for an unrecognized global-flag shape).
 */
function collectGlobalOptions(gitArgs) {
  const cValues = [];
  let relocated = false;
  let i = 0;
  while (i < gitArgs.length) {
    const t = gitArgs[i];
    if (t === '-C' || t === '--work-tree' || t === '--git-dir') {
      relocated = true;
      i += 2; // these take a separate value token
      continue;
    }
    if (t === '-c') {
      cValues.push(gitArgs[i + 1]);
      i += 2;
      continue;
    }
    if (t === '--config-env') {
      cValues.push(gitArgs[i + 1]);
      i += 2;
      continue;
    }
    if (t.startsWith('--config-env=')) {
      cValues.push(t.slice('--config-env='.length));
      i += 1;
      continue;
    }
    if (/^--(git-dir|work-tree)=/.test(t) || /^-C./.test(t)) {
      relocated = true;
      i += 1;
      continue;
    }
    if (t.startsWith('--') && t.includes('=')) {
      i += 1; // a self-contained `--foo=bar` token
      continue;
    }
    if (t.startsWith('-')) {
      i += 1; // any other single-token global flag — best-effort skip
      continue;
    }
    break;
  }
  return { cValues, relocated, subIdx: i };
}

// Environment names that inject git configuration. Matched anywhere in the command text (a prefix assignment, an
// `export`, a `$env:` statement, a wrapped or heredoc string), because `resolveCommand` drops the assignments.
// Known limit: a variable exported by an EARLIER tool call is invisible to a PreToolUse hook.
const CONFIG_ENV_RE = /(^|[^A-Za-z0-9_])GIT_CONFIG(_COUNT|_KEY_\d+|_VALUE_\d+|_PARAMETERS|_GLOBAL|_SYSTEM)?(?![A-Za-z0-9_])/i;
// The environment twins of `--git-dir`/`--work-tree`: git then operates on another repository than the one whose
// config the allowance check reads from the cwd. Scanned the same way as the names above.
const REPO_ENV_RE = /(^|[^A-Za-z0-9_])GIT_(DIR|WORK_TREE|COMMON_DIR)(?![A-Za-z0-9_])/i;
// Known limit (not inspected): a `HOME` / `XDG_CONFIG_HOME` / `USERPROFILE` override can swap the GLOBAL config (and
// with it the credential manager) without any of the names above; the guard reads only the repository's own config.

// `git push` options that take a SEPARATE value token.
const PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--repo']);
// The one push option value the guard lets through (TOOL-CRED-21), as `-o`, `--push-option=` or `--push-option `.
const ALLOWED_PUSH_OPTION = 'ci.skip';
// Options after which the commit set is not "what the refspecs name".
const PUSH_UNCOMPUTABLE_FLAGS = new Set(['--all', '--mirror', '--delete', '-d', '--tags', '--prune']);
// The `--` options of `git push` this guard positively recognises. git's parse-options accepts any unambiguous
// PREFIX of a long option (`--rep=origin` is `--repo=origin`), so a token that
// is merely prefix-like cannot be told from a remote-carrying option by name: every other `--` option is
// unrecognised and the push is denied rather than guessed at (`unrecognisedPushOption`).
// `--receive-pack` and `--exec` are deliberately absent (TOOL-CRED-23): each runs a program.
const PUSH_KNOWN_LONG_FLAGS = new Set([
  '--all', '--mirror', '--delete', '--tags', '--prune', '--dry-run', '--porcelain', '--force', '--force-with-lease',
  '--force-if-includes', '--no-force-with-lease', '--no-force-if-includes', '--thin', '--no-thin', '--verbose',
  '--quiet', '--progress', '--no-progress', '--set-upstream', '--follow-tags', '--no-follow-tags', '--atomic',
  '--no-atomic', '--verify', '--no-verify', '--signed', '--no-signed', '--recurse-submodules',
  '--no-recurse-submodules', '--ipv4', '--ipv6', '--push-option', '--no-tags',
]);
// Of those, the ones whose `=value` form is accepted (a self-contained token).
const PUSH_KNOWN_EQ_FLAGS = new Set(['--force-with-lease', '--force-if-includes', '--signed', '--recurse-submodules', '--push-option']);

/**
 * The first push option the guard cannot positively place, or `null`: a `--` option that is not a known flag
 * (exact, or exact before `=` for the flags that take one) and not the `--repo` family (which is handled as a
 * remote taken from an option), a `-o` / `--push-option` whose value is not exactly `ci.skip` (TOOL-CRED-21), or a
 * short-option cluster containing `o` (its value token would be read as the remote). Options after a bare `--` are positional.
 */
function unrecognisedPushOption(pushArgs) {
  for (let i = 0; i < pushArgs.length; i++) {
    const a = pushArgs[i];
    if (a === '--') return null;
    if (a === '--repo' || a.startsWith('--repo=')) continue;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const name = eq === -1 ? a : a.slice(0, eq);
      if (!PUSH_KNOWN_LONG_FLAGS.has(name) || (eq !== -1 && !PUSH_KNOWN_EQ_FLAGS.has(name))) return a;
      // TOOL-CRED-21: a push option is a server-side directive; `ci.skip` is the only value let through.
      if (name === '--push-option') {
        const value = eq === -1 ? pushArgs[i + 1] : a.slice(eq + 1);
        if (value !== ALLOWED_PUSH_OPTION) return a;
      }
      if (eq === -1 && PUSH_VALUE_OPTIONS.has(name)) i += 1; // its value is the next token
      continue;
    }
    if (a === '-o') {
      if (pushArgs[i + 1] !== ALLOWED_PUSH_OPTION) return a; // also a missing value
      i += 1;
      continue;
    }
    // A short cluster with `o` (`-fo`) or an attached value (`-oci.skip`): its value token would be read as the remote.
    if (/^-[A-Za-z]*o/.test(a)) return a;
    if (PUSH_VALUE_OPTIONS.has(a)) i += 1;
  }
  return null;
}

/**
 * Index, into `pushArgs`, of the remote the push names (the first positional),
 * `-1` for a bare push, or `null` when the remote comes from `--repo` (not resolved).
 */
function remoteIndexOf(pushArgs) {
  for (let i = 0; i < pushArgs.length; i++) {
    const a = pushArgs[i];
    if (a === '--') return i + 1 < pushArgs.length ? i + 1 : -1;
    if (a === '--repo' || a.startsWith('--repo=')) return null;
    if (PUSH_VALUE_OPTIONS.has(a)) {
      i += 1;
      continue;
    }
    if (a.startsWith('-')) continue;
    return i;
  }
  return -1;
}

// ---------------------------------------------------------------------------
// The allowance check's repository reads.
// ---------------------------------------------------------------------------

// A remote name safe to put into a `remote.<name>.url` config key; a url, a path
// or a drive letter never is (and is then "not a role remote" without any git call).
const REMOTE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
// `<scheme>://<role>@<host>[:<port>]` plus an optional `/path`; the role is a plain name.
const ROLE_URL_RE = /^(https?):\/\/([A-Za-z0-9-]+)@([^/@\s]+)(\/.*)?$/;

/** `git config --local --get[-all] <key>` lines, or `null` when the key is unset (exit 1). Throws on any other failure. */
function configLines(cwd, getFlag, key) {
  try {
    const out = runGit(cwd, ['config', '--local', getFlag, key]);
    return out.replace(/\r?\n$/, '').split(/\r?\n/);
  } catch (e) {
    if (e && e.status === 1) return null;
    throw e;
  }
}

/**
 * The provisioning state of the remote a push names, read from the repository
 * `cwd` targets (a linked worktree shares the main checkout's `.git/config`).
 * `{ ok: true, role }`, `{ ok: false, kind }` with kind one of `no-remote`,
 * `not-role-remote`, `no-section`, or `{ ok: false, kind: 'error' }` when git failed.
 */
function provisionState(cwd, remote) {
  if (!REMOTE_NAME_RE.test(remote)) return { ok: false, kind: 'not-role-remote' };
  try {
    const url = configLines(cwd, '--get', 'remote.' + remote + '.url');
    if (url === null) return { ok: false, kind: 'no-remote' };
    // A `pushurl` replaces the url for a push: the credential section checked
    // below would then describe a url the push does not use.
    if (configLines(cwd, '--get', 'remote.' + remote + '.pushurl') !== null) return { ok: false, kind: 'not-role-remote' };
    const m = ROLE_URL_RE.exec(url[0]);
    if (!m) return { ok: false, kind: 'not-role-remote' };
    const role = m[2].toLowerCase();
    const section = configLines(cwd, '--get-all', 'credential.' + m[1] + '://' + m[2] + '@' + m[3] + '.helper');
    // Exactly the empty reset, then the agent helper: anything else lets another helper answer first.
    if (
      section === null ||
      section.length !== 2 ||
      section[0] !== '' ||
      !section[1].startsWith('!') ||
      !section[1].includes('git-credential-agent.sh')
    ) {
      return { ok: false, kind: 'no-section' };
    }
    return { ok: true, role };
  } catch {
    return { ok: false, kind: 'error' };
  }
}

// ---------------------------------------------------------------------------
// The deny messages (TOOL-CRED-8). Each text is its own chain, so the largest
// one stays under the hook-text ceiling of scripts/core-budgets.json.
// ---------------------------------------------------------------------------

const MSG_HEAD =
  '**Blocked: `git push` that is not a push to a provisioned role remote.** A bare or `origin` push falls ' +
  'through to the ambient credential manager and lands under another identity, silently (Issue #448); the ' +
  'harness refuses a command-time `-c credential.helper` in a worktree (Issue #1041), so the credential ' +
  'routing is repository configuration written once per clone, and your role is the remote you name. ';

const MSG_PUSH_PLAIN =
  'Never add `-c`, a token, a path or a command substitution to a push. `<role>` is your own role\'s name ' +
  '(`coder`, `tech-writer`, `reviewer`, ...).';

const MSG_PROVISION =
  ' The remote is not provisioned (no such remote, or no credential section for its url). Run ' +
  '`sh .claude/tooling/provision-push-remotes.sh` once per clone from the main checkout; a dispatched role ' +
  'cannot run it and escalates to the Architect.';

const MSG_CD =
  ' This command changes the repository the push targets (`cd`/`pushd`, or a global `-C`, `--git-dir`, ' +
  '`--work-tree`), so its remote configuration cannot be read: push from the checkout itself, with no ' +
  '`cd` and no global option.';

const MSG_CONFIG_OPTION =
  ' A `-c` or `--config-env` option is not accepted on a push (any key): `credential.*` would replace the ' +
  'routing, and `remote.<name>.pushurl`, `url.<base>.insteadOf` or `include` would send the push to an ' +
  'address the role\'s credential section does not cover, where the global credential manager answers. ' +
  'The routing is the remote\'s repository configuration, never a command-time injection.';

const MSG_CONFIG_ENV =
  ' A `GIT_CONFIG`, `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_<n>`, `GIT_CONFIG_VALUE_<n>`, `GIT_CONFIG_PARAMETERS`, ' +
  '`GIT_CONFIG_GLOBAL` or `GIT_CONFIG_SYSTEM` setting in a command that pushes is not accepted: it injects ' +
  'configuration (a `pushurl`, an `insteadOf`, a helper) exactly as `-c` does.';

const MSG_REPO_ENV =
  ' A `GIT_DIR`, `GIT_WORK_TREE` or `GIT_COMMON_DIR` setting in a command that pushes is not accepted: it ' +
  'makes git operate on another repository than the one whose remote configuration the guard reads, ' +
  'exactly as a global `--git-dir` or `--work-tree` does.';

const MSG_UNRECOGNISED_OPTION =
  ' This push carries an option the guard cannot place (git accepts an abbreviated long option, so `--rep=...` ' +
  'is `--repo=...` and would take the repository from the option): use only the full, standard push flags, ' +
  'and name the role remote as the first non-option word. The only push option accepted is `-o ci.skip`.';

const MSG_UNREADABLE =
  ' The repository\'s remote configuration could not be read (a failed or timed-out `git` call, or no ' +
  'working directory), and a push the guard cannot check is refused.';

/**
 * Placeholder-branch route (Task #698; a worktree on a harness-named
 * `worktree-agent-<id>` branch while the Task branch is held by another
 * worktree). Printed only when the refused push carries no explicit
 * `<src>:<dst>` refspec — a push that already names one is past this trap.
 * A bare push from the local branch this route creates refuses client-side
 * under push.default=simple (local and upstream names differ), which is why
 * the refspec is mandatory.
 */
function placeholderBranchNote(pushArgs) {
  if (pushArgs.some((a) => typeof a === 'string' && a.includes(':'))) return '';
  return (
    ' If your worktree sits on a placeholder branch (`worktree-agent-<id>`) rather than the Task ' +
    'branch, the Task branch is held by another worktree and a plain `git push` refuses client-side ' +
    '(push.default=simple: local and upstream branch names differ): run `git fetch origin <task-branch>`, ' +
    'then `git checkout -b <local-name> origin/<task-branch>`, and confirm with `git status -sb` that the new ' +
    'branch is neither ahead of nor behind `origin/<task-branch>` before any work (a mismatch means someone ' +
    'else pushed: STOP, never rebase past it); commit there and push by explicit refspec ' +
    '`HEAD:<task-branch>` with the command above — never a bare `git push`, and never reach into the ' +
    'other worktree.'
  );
}

/**
 * Printed only when the refused push sits inside a here-doc body: that body was judged because the
 * command matches no exempt heredoc shape (TOOL-CRED-24), so it may run as shell code.
 */
const HEREDOC_NOTE =
  ' The refused text sits inside a here-doc body that was judged because the command matches no exempt ' +
  'heredoc shape (only `cat`/`tee` to a file, `git commit -F -` and `git commit -m "$(cat <<\'EOF\'` with a quoted ' +
  'delimiter, and no grouping around them, are exempt): it may run as shell code. Write a document through ' +
  '`cat`/`tee` (`cat > file <<\'EOF\'`) or with the `Edit`/`Write` tool.';

/**
 * `git push <role> <the denied push's own arguments>`: the remote token of the
 * denied push becomes `<role>`, every other argument is kept verbatim, and a
 * push naming no refspec after the remote gets the `HEAD:<task-branch>` placeholder.
 */
function pushCommandFor(pushArgs, remoteIdx) {
  let parts = pushArgs.slice();
  let roleIdx = remoteIdx;
  if (remoteIdx === null) {
    // The remote came from `--repo`: drop that option and let the role stand where the remote belongs.
    parts = [];
    for (let i = 0; i < pushArgs.length; i++) {
      if (pushArgs[i] === '--repo') i += 1;
      else if (!pushArgs[i].startsWith('--repo=')) parts.push(pushArgs[i]);
    }
    roleIdx = parts.findIndex((a) => !a.startsWith('-'));
    if (roleIdx === -1) roleIdx = parts.length;
    parts.splice(roleIdx, 0, '<role>');
  } else if (remoteIdx === -1) {
    roleIdx = parts.length; // a bare push: the role goes last, after any flags
    parts.push('<role>');
  } else {
    parts[remoteIdx] = '<role>';
  }
  if (roleIdx === parts.length - 1) parts.push('HEAD:<task-branch>');
  return 'git push ' + parts.join(' ');
}

function notProvisionedMessage(extra, ctx, pushArgs, remoteIdx, provisioning) {
  return tag('missing-recipe',
    MSG_HEAD +
    'Push with the plain command `' + pushCommandFor(pushArgs, remoteIdx) + '`. ' +
    MSG_PUSH_PLAIN +
    extra +
    (provisioning ? MSG_PROVISION : '') +
    placeholderBranchNote(pushArgs) +
    (ctx.inHeredoc ? HEREDOC_NOTE : '')
  );
}

// ---------------------------------------------------------------------------
// COMMIT-OWNERSHIP LEG (Task #870; TOOL-CRED-14..18). Runs only AFTER the
// allowance check passed; EVERY case where the set or a role cannot be
// established allows the push (TOOL-CRED-16): this leg is a tripwire for the
// observed incident (a role pushing another role's commits), never a reason to
// block a push it cannot reason about.
// ---------------------------------------------------------------------------

/** Remote name and source refs the push command names, or `null` (uncomputable). */
function pushTargets(pushArgs) {
  const positional = [];
  for (let i = 0; i < pushArgs.length; i++) {
    const a = pushArgs[i];
    if (a === '--') {
      positional.push(...pushArgs.slice(i + 1));
      break;
    }
    if (PUSH_UNCOMPUTABLE_FLAGS.has(a)) return null;
    if (PUSH_VALUE_OPTIONS.has(a)) {
      i += 1;
      continue;
    }
    if (a.startsWith('--repo=')) return null; // the remote comes from an option: not resolved here
    if (a.startsWith('-')) continue;
    positional.push(a);
  }
  if (positional.length === 0) return null; // bare push: remote and branch come from config
  const remote = positional[0];
  const sources = [];
  for (const spec of positional.slice(1)) {
    const noForce = spec.startsWith('+') ? spec.slice(1) : spec;
    const colon = noForce.indexOf(':');
    const src = colon === -1 ? noForce : noForce.slice(0, colon);
    if (src === '') return null; // `:dst` deletes a ref
    if (src.startsWith('-') || /[*?\[]/.test(src)) return null;
    sources.push(src);
  }
  if (sources.length === 0) sources.push('HEAD'); // `git push <remote>` pushes the current branch
  return { remote, sources };
}

function ownershipDenyMessage(remoteRole, commitRoles) {
  const roles = [...commitRoles].sort();
  if (roles.length > 1) {
    return tag('ownership',
      '**Blocked: this push carries commits of several roles to one non-architect remote** (Task #870). ' +
      'The commits being pushed belong to ' + roles.map((r) => '`' + r + '`').join(' and ') +
      ' (by committer identity), the remote is `' + remoteRole + '`. One non-architect remote ' +
      'cannot carry both: push each role\'s commits separately to that role\'s own remote ' +
      '(' + roles.map((r) => '`' + r + '`').join(', ') + '), or, for a release-branch push the ' +
      'Architect owns, use the `architect` remote.'
    );
  }
  return tag('ownership',
    '**Blocked: this push goes to the `' + remoteRole + '` remote but its commits belong to the `' + roles[0] +
    '` role** (Task #870 — a role pushing through another role\'s remote lands the push under the wrong ' +
    'GitLab user). The commits being pushed are identified by committer identity in the project\'s ' +
    'agent-identities table. Fix: push to the commits\' own role\'s remote — replace `' + remoteRole +
    '` with `' + roles[0] + '` in the same push command and re-run it.'
  );
}

/**
 * The ownership verdict for one push whose allowance check already passed.
 * Returns a deny message or `null` (allow). Never throws: every failure is "allow".
 */
function ownershipVerdict(pushArgs, remoteRole, cwd) {
  try {
    if (!identityTable) return null;
    if (remoteRole === null || remoteRole === 'architect') return null;

    const targets = pushTargets(pushArgs);
    if (targets === null) return null;

    // One `--format` line per commit, marked with \x01 so a header line can
    // never be mistaken for data. `--remotes` (every remote-tracking ref), not
    // the named remote's own: a role remote is push-only and has none.
    const out = runGit(cwd, [
      'rev-list',
      '--format=%x01%cn%x09%ce',
      ...targets.sources,
      '--not',
      '--remotes',
    ]);
    const committers = [];
    for (const line of out.split(/\r?\n/)) {
      if (!line.startsWith('\x01')) continue;
      const [name, email] = line.slice(1).split('\t');
      committers.push({ name, email });
    }
    if (committers.length === 0) return null;

    const table = identityTable.loadIdentityTable(cwd);
    if (table.length === 0) return null;
    const commitRoles = new Set();
    for (const c of committers) {
      const row = table.find((r) => r.username === c.name && r.email === c.email);
      // An unlisted identity (a human) or a row with no role is skipped per
      // commit; the other commits are still checked (TOOL-CRED-16, item 3).
      if (row && row.role) commitRoles.add(row.role);
    }
    if ([...commitRoles].every((r) => r === remoteRole)) return null;
    return ownershipDenyMessage(remoteRole, commitRoles);
  } catch {
    return null;
  }
}

/**
 * Checks one resolved `git <gitArgs...>` invocation (`gitArgs` = argv AFTER
 * the resolved command word `git`). Returns a deny-reason string, or `null`
 * when this is not a `push` invocation, or when it is and every leg passes.
 */
function checkGitInvocation(gitArgs, ctx) {
  const { cValues, relocated, subIdx } = collectGlobalOptions(gitArgs);
  if (gitArgs[subIdx] !== 'push') return null;
  const pushArgs = gitArgs.slice(subIdx + 1);
  const remoteIdx = remoteIndexOf(pushArgs);

  // ANY `-c`/`--config-env` is denied, not only `credential.*`: `remote.<name>.pushurl`, `url.<base>.insteadOf` or an
  // `include` redirect the push to an address whose credential routing is not the role's (the global credential
  // manager answers), while this guard reads only the repository's own config.
  if (cValues.length > 0) {
    return notProvisionedMessage(MSG_CONFIG_OPTION, ctx, pushArgs, remoteIdx, false);
  }
  if (ctx.envConfig) {
    return notProvisionedMessage(MSG_CONFIG_ENV, ctx, pushArgs, remoteIdx, false);
  }
  if (ctx.envRepo) {
    return notProvisionedMessage(MSG_REPO_ENV, ctx, pushArgs, remoteIdx, false);
  }
  const badOption = unrecognisedPushOption(pushArgs);
  if (badOption !== null) {
    return notProvisionedMessage(MSG_UNRECOGNISED_OPTION, ctx, pushArgs, remoteIdx, false);
  }
  if (relocated || ctx.cdPresent) {
    return notProvisionedMessage(MSG_CD, ctx, pushArgs, remoteIdx, false);
  }
  if (remoteIdx === null || remoteIdx === -1) {
    // A bare push, or a remote taken from `--repo`: no named role remote.
    return notProvisionedMessage('', ctx, pushArgs, remoteIdx, false);
  }
  // A library module that cannot load fails the guard OPEN (header, "Fails OPEN"), like every sibling.
  if (!nativePath) return null;
  if (typeof ctx.cwd !== 'string' || ctx.cwd === '') {
    return notProvisionedMessage(MSG_UNREADABLE, ctx, pushArgs, remoteIdx, false);
  }
  const cwd = nativePath.toNativePath(ctx.cwd);

  const state = provisionState(cwd, pushArgs[remoteIdx]);
  if (!state.ok) {
    if (state.kind === 'error') return notProvisionedMessage(MSG_UNREADABLE, ctx, pushArgs, remoteIdx, false);
    return notProvisionedMessage('', ctx, pushArgs, remoteIdx, state.kind === 'no-remote' || state.kind === 'no-section');
  }

  // Allowed so far: the commit-ownership leg (TOOL-CRED-14).
  return ownershipVerdict(pushArgs, state.role, cwd);
}

/**
 * Evaluates one already-tokenized segment. Returns a deny message or
 * `null`. `depth` bounds the `sh -c`/`bash -c`/`eval` recursion, the same
 * shared bound every sibling in this family uses. Modeled directly on
 * `git-bans-guard.cjs`'s own `checkSegment()` — see this file's own header,
 * "Segment/recursion shape".
 */
function checkSegment(segment, depth, ctx) {
  const { command, args } = commandResolve.resolveCommand(segment);
  if (command === null) return null;
  const base = shellTokenize.commandBasename(command);

  if (base === 'git') {
    const verdict = checkGitInvocation(args, ctx);
    if (verdict !== null) return verdict;
  }

  if (commandResolve.SHELL_WRAPPERS.has(base)) {
    const cIdx = commandResolve.findShellDashC(args);
    if (cIdx !== -1 && cIdx + 1 < args.length) {
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = evaluateCommandString(args[cIdx + 1], depth + 1, ctx);
      if (nested !== null) return nested;
    }
  }

  if (commandResolve.EVAL_WRAPPERS.has(base)) {
    const evalString = commandResolve.evalOperandString(args);
    if (evalString !== null) {
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = evaluateCommandString(evalString, depth + 1, ctx);
      if (nested !== null) return nested;
    }
  }

  return null;
}

/** Evaluates one command-line string, top-level or a `-c`/`eval` recursion. */
function evaluateCommandString(commandText, depth, ctx) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);
  for (const segment of segments) {
    const verdict = checkSegment(segment, depth, ctx);
    if (verdict !== null) return verdict;
  }

  // Fail CLOSED, not open, once the bound is reached with a
  // substitution or here-doc body still left uninspected (see
  // command-resolve.cjs's own header for the full decision); when neither
  // is present at this level, hitting the bound denies nothing.
  const substitutions = shellTokenize.collectSubstitutions(tokens);
  const heredocs = shellTokenize.collectHeredocs(tokens);
  if (substitutions.length > 0 || heredocs.length > 0) {
    if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
    for (const body of substitutions) {
      const verdict = evaluateCommandString(body, depth + 1, ctx);
      if (verdict !== null) return verdict;
    }
    for (const heredoc of heredocs) {
      const verdict = evaluateCommandString(heredoc.body, depth + 1, Object.assign({}, ctx, { inHeredoc: true }));
      if (verdict !== null) return verdict;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// PowerShell calls (#903). The same allowance check and ownership leg on the
// `git push` commands the shared PowerShell tokenizer resolves (`git`,
// `& git`, `Start-Process git`, `git.exe`); the remote, the push arguments and
// any `-c credential.*` option are read after PowerShell quoting is resolved. A
// command the tokenizer cannot analyse, a missing shared module and any error
// on this path are DENIED - the opposite of the Bash path's fail-open.
// ---------------------------------------------------------------------------

const PS_LOAD_FAILURE_MESSAGE =
  '**Blocked: this PowerShell command could not be checked.** `tooling/hooks/powershell-guard.cjs` (the ' +
  'shared PowerShell support of push-credential-guard) failed to load, and a PowerShell call is refused ' +
  'when it cannot be analysed. Restore the file and retry, or use the Bash tool.';

// PowerShell moves the working directory with cd/chdir/sl/Set-Location,
// pushd/Push-Location, or Start-Process -WorkingDirectory: the repository a
// push targets is then unknowable from the hook's own cwd (the push is denied).
const PS_CD_RE = /(^|[\s;&|(`{])(cd|chdir|sl|pushd|set-location|push-location)(\s|$)|-workingdirectory/i;

function loadPowershellGuard() {
  try {
    return require('./powershell-guard.cjs');
  } catch {
    return null;
  }
}

/** Returns null (allow), a deny message, or `{ unanalysable: reason }`. */
function evaluatePowerShell(psGuard, commandText, ctx) {
  const analysis = psGuard.analyse(commandText);
  if (!analysis.ok) return { unanalysable: analysis.reason };
  for (const cmd of analysis.commands) {
    if (cmd.base !== 'git') continue;
    const verdict = checkGitInvocation(cmd.args, ctx);
    if (verdict !== null) return verdict;
  }
  // A `bash -c` string inside the PowerShell text: the Bash pipeline.
  for (const nested of analysis.nested) {
    if (!shellTokenize || !commandResolve) return { unanalysable: 'a nested shell string and the Bash tokenizer is missing' };
    const verdict = evaluateCommandString(nested.command, 1, ctx);
    if (verdict !== null) return verdict;
  }
  return null;
}

function mainPowerShell(input, command) {
  const psGuard = loadPowershellGuard();
  if (!psGuard) return deny(PS_LOAD_FAILURE_MESSAGE, 'powershell-module-load-failure', input);
  let verdict;
  try {
    const ctx = { inHeredoc: false, cwd: input.cwd, cdPresent: PS_CD_RE.test(command), envConfig: CONFIG_ENV_RE.test(command), envRepo: REPO_ENV_RE.test(command), shell: 'powershell' };
    verdict = evaluatePowerShell(psGuard, command, ctx);
  } catch {
    verdict = { unanalysable: 'internal error' };
  }
  if (verdict === null) return allow();
  if (typeof verdict === 'object') {
    return deny(
      psGuard.unanalysableMessage('push-credential-guard', 'a `git push` to a remote that is not a provisioned role remote', verdict.unanalysable),
      'powershell-unanalysable',
      input,
    );
  }
  const leg = commandResolve && verdict === commandResolve.RECURSION_BOUND_DENY_MESSAGE ? 'recursion-bound' : lastLeg;
  return deny(verdict, leg, input);
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const toolName = input && input.tool_name;
  const isPowerShell = typeof toolName === 'string' && toolName.toLowerCase() === 'powershell';
  if (toolName !== 'Bash' && !isPowerShell) return allow();

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  if (isPowerShell) return mainPowerShell(input, command);

  // Module load failure — fails OPEN, this project's own established
  // default for this hook family; see header comment, "Fails OPEN".
  if (!shellTokenize || !commandResolve) return allow();

  let verdict;
  try {
    // TOOL-CRED-9: the bodies of the exempt heredoc shapes are not judged; they are cut out once, here,
    // on the raw text, so no later check (the recursion, the `cd` and env scans) reads them.
    const judged = shellTokenize.stripExemptHeredocBodies(command);
    // `cdPresent`: a `cd`/`pushd` anywhere makes the repository a push
    // targets unknowable from the hook's own cwd (the push is denied).
    const cdPresent = /(^|[\s;&|(`])(cd|pushd)(\s|$)/.test(judged);
    verdict = evaluateCommandString(judged, 0, { inHeredoc: false, cwd: input.cwd, cdPresent, envConfig: CONFIG_ENV_RE.test(judged), envRepo: REPO_ENV_RE.test(judged) });
  } catch {
    return allow();
  }
  if (verdict !== null) {
    const leg = verdict === commandResolve.RECURSION_BOUND_DENY_MESSAGE ? 'recursion-bound' : lastLeg;
    return deny(verdict, leg, input);
  }
  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every Bash call.
  allow();
}

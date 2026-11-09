#!/usr/bin/env node
// VENDORED from agent-core@v2.24.1 — do not edit here; open a task in agent-core
/*
 * push-credential-guard — a PreToolUse hook on the Bash and PowerShell tools
 * (Task #449; PowerShell since #903: the same recipe and ownership legs on the
 * `git push` commands the shared PowerShell tokenizer resolves, through
 * `./powershell-guard.cjs`; a PowerShell command it cannot analyse is DENIED,
 * where the Bash path below fails open). Denies a resolved `git push` invocation unless its own command line
 * carries BOTH halves of the read-only credential-helper recipe (the one
 * its own deny message prints): a leading `-c credential.helper=`
 * reset (empty value), THEN a `-c credential.helper='!...'` entry naming a
 * PAT file. This is the fix for Issue #448: a dispatched role ran a
 * bare `git push origin HEAD:<branch>`, the ambient Git Credential Manager
 * answered with a cached token belonging to a DIFFERENT agent user, the
 * push succeeded, the commits were correctly authored, and the only trace
 * was the MR's "added N commits" system-note byline — no error, no red
 * pipeline.
 *
 * WHY THIS IS THE FIX, NOT A FOURTH LEG BOLTED ONTO AN EXISTING
 * GUARD — the three neighbouring guards each stop one step short of this
 * property:
 *   - `commit-identity-guard.cjs` checks the COMMIT's author/committer —
 *     it passed, correctly, on the #448 incident: the commits themselves
 *     were never misattributed, only the PUSH was.
 *   - `git-bans-guard.cjs` denies the PRESENCE of a credential-shaped
 *     argument, a force-push, `--no-verify`, `remote set-url` — a bare
 *     `git push` carries none of those; there is nothing for that guard's
 *     four legs to catch here.
 *   - A shared-checkout isolation hook (withdrawn at #465, removed at #803)
 *     covered WHICH CHECKOUT a command runs in, not WHICH IDENTITY it runs
 *     as, and was scoped to a dispatched sub-session only — this guard is
 *     NOT so scoped (see "THE ARCHITECT IS NOT CARVED OUT" below).
 *
 * WHY A NEW SIBLING FILE, NOT A MERGE — same precedent `git-bans-guard.cjs`'s
 * own header already recorded for the identical question: every prior leg
 * of this hook class landed as its own file, never folded into a
 * neighbour, because each one's OWN property is genuinely distinct
 * (branch state / message content / author identity / network+gate-bypass
 * / now: push credential configuration).
 *
 * THE ARCHITECT IS NOT CARVED OUT. The removed branch-state hook exempted
 * the interactive Architect session because recovering a corrupted shared
 * checkout is its own job and blocking it would remove the only recovery
 * path. No such argument exists here: an Architect pushing bare has the identical defect (#448's
 * own header names the orchestrating Architect explicitly — it works in
 * the main checkout and pushes merges/tags from there, which no
 * worktree-based measure ever reaches), and it has no legitimate need to
 * push without naming its own PAT. Every role is checked alike.
 *
 * ALSO, UNLIKE a branch-state guard: this guard does NOT care
 * which checkout (main vs. a linked worktree) the call runs in — the
 * credential-configuration defect is identical either way, so there is no
 * `isMainCheckout()`-style cwd check here at all.
 *
 * RECIPE COMPLETENESS — the ONE check this guard performs. The resolved
 * `git push` invocation's own argv (global options only, i.e. BEFORE
 * the `push` subcommand word — `-c` is not a valid `push` argument in
 * real git) must carry, in order: a `-c` whose value is the literal
 * string `credential.helper=` (the empty-value reset), THEN a later
 * `-c` whose value matches `^credential\.helper=!` (a shell-command
 * helper entry). Order matters, not just presence: `credential.helper`
 * is a multi-valued git config key, and an empty value RESETS the
 * accumulated list up to that point in config-application order — a
 * helper entry configured BEFORE the reset is cleared away by it, not
 * the other way round. Either half missing, or the reset coming after
 * (or not before) the helper entry, denies with the recipe-missing
 * message.
 *
 * REMOVED, DELIBERATELY, AND NEVER TO BE RE-ADDED WITHOUT A NEW SIGNAL
 * (Task #455): this hook used to carry a SECOND, independent leg —
 * "PAT ownership" — that additionally required the helper entry's own
 * named PAT file to match the resolved acting role's `<role>.pat` (or the
 * shared `agent.pat`). It is gone because it CANNOT be implemented
 * correctly under this harness, not because the property it wanted
 * stopped mattering. The MEASURED mechanism, not just the conclusion:
 * role resolution for that leg scanned `input.transcript_path`
 * for the last `[Claude Log | <Role>]` banner inside a transcript entry of
 * type `assistant` (only `type === 'assistant'` entries were read). A DISPATCHED sub-session's own banner never lands in
 * the transcript as an `assistant` entry while that sub-session is
 * actually running — the harness only ever quotes it afterward, inside a
 * `user`-type completion-summary entry, once the dispatch has already
 * finished. So that scan does not FAIL inside a dispatched
 * sub-session — it SUCCEEDS, confidently, and returns the ORCHESTRATING
 * ARCHITECT's own banner (the last one an `assistant` entry actually
 * carries at that point), never the dispatched role's own. The removed
 * leg therefore denied every single correctly-configured push a
 * dispatched role ever made (a Coder pushing with its own `coder.pat`,
 * exactly per the recipe above, still got "expected `architect.pat`,
 * found `coder.pat`") — worse than the hole it was meant to close, and
 * #448's own description had already said as much before this leg was
 * ever added ("would close a second hole that has not yet been observed;
 * the observed one is the missing configuration, not a wrong file").
 * There is no signal available to this hook, from inside a dispatched
 * sub-session, that distinguishes "the Architect is acting" from "a role
 * the Architect dispatched is acting"; re-emitting or reformatting the
 * banner does not change where the harness writes it. Do not re-add a
 * role-ownership leg to this hook without first finding a transcript
 * signal that actually reflects a dispatched sub-session's own identity
 * WHILE it is running, not only after it has finished.
 *
 * THIS HOOK DOES NOT RESOLVE THE ACTING ROLE AT ALL, NOT EVEN FOR THE
 * REMEDY TEXT (Task #879). It once did, to name the acting role's PAT file
 * in the remedy; that was NOT cosmetic. Inside a dispatched sub-session the
 * resolution always yields the orchestrating Architect, so a denied Coder
 * was told to push with `architect.pat` — a file the commit-ownership leg
 * below exempts, so following the advice would pass every guard and push
 * silently under the Architect's identity (the #448 defect, produced by
 * this guard's own advice) while the same message said "never another
 * role's file". The remedy therefore always prints the generic
 * `<role>.pat (or agent.pat)` placeholder and the resolver module is gone.
 *
 * THE COMMIT-OWNERSHIP LEG (Task #870, TOOL-CRED-14..18) IS NOT THAT LEG
 * COMING BACK. It never asks "who is acting"; it keys on the COMMITS' identity:
 * the pushed commits are computed from the command alone, each committer is
 * resolved to a role through the shared §7 table (`identity-table.cjs`), and
 * the push is denied when a commit's role differs from the role of the
 * `<role>.pat` the push names (`architect.pat` exempt). It fails open in every
 * case where the set or a role cannot be established (TOOL-CRED-16) and every
 * git call is time-bounded. Known limits are stated in TOOL-CRED-18.
 *
 * `git push --dry-run`/`-n` IS STILL A PUSH ATTEMPT FOR THIS GUARD (Task
 * #449's own scope decision) — matches `git-bans-guard.cjs`'s own
 * documented reading of the identical flag (`push -n` is `--dry-run`, never
 * `--no-verify` — that hook's own `NO_VERIFY_FLAGS.push` deliberately
 * excludes `-n` for exactly this reason). This guard does not special-case
 * `--dry-run`/`-n` at all: any resolved `git push` invocation, dry-run or
 * not, is subject to the check above, since a real `--dry-run` still
 * contacts the remote to compute what it would push.
 *
 * READY-TO-PASTE REMEDY (Task #449's own scope decision: "the remedy has to
 * be cheaper to obey than to work around" — the observed #448 failure was a
 * SHORTENED command, not an attempt to bypass this guard). **Reworked at
 * Task #458 into a TWO-STEP remedy — the single-command `$SECRETS_DIR/<role>.pat`
 * form this hook used to print here is gone, because it does not run.**
 * Task #458 measured, from inside an actual dispatched worktree, that the
 * harness's own worktree-isolation sandbox refuses ANY command that
 * captures a `git` invocation via `$(...)` substitution — INCLUDING a bare
 * `SECRETS_DIR="$(dirname "$(git rev-parse ...)")"` assignment with no push
 * anywhere in the same command, the exact shape the old remedy pasted
 * verbatim. A role denied by this guard from inside a dispatched
 * worktree — the normal case Issue #448 is about — was being handed a
 * ready-to-paste command that would be refused AGAIN, by a different layer:
 * routed straight back into the trap this guard exists to close. The
 * literal `.claude/secrets/gitlab/<role>.pat` path this remedy used to
 * reject for the opposite reason (it only exists in the main checkout, not
 * in an isolated dispatch worktree) is STILL never printed bare — but a
 * dispatched role can resolve the main checkout's own root itself, from
 * `git`, without ever capturing a `git` invocation in a substitution: run
 * `git rev-parse --path-format=absolute --git-common-dir` as its own plain
 * command and take its PARENT directory. The remedy below is therefore TWO
 * commands, not one: (1) that standalone `git rev-parse`, to be run first
 * and read directly, its output never captured into a variable; (2) the
 * push command itself, with the PAT-file argument spelled out as
 * `<checkout-root>/.claude/secrets/gitlab/<role>.pat` — a template for the
 * caller to fill in with the PARENT directory step (1) just printed, never
 * a value this hook resolves for them (it has no shell of its own to run
 * step (1) in). `<role>.pat (or agent.pat)` is always the generic
 * placeholder, never a resolved role's file (see "THIS HOOK DOES NOT
 * RESOLVE THE ACTING ROLE" above). The trailing `push` arguments are reused
 * VERBATIM from the actual invocation being denied (so the remedy targets
 * the same remote/refspec the blocked command already named), and the
 * helper script path uses the portable, vendored form every role's own
 * `core/agents/<role>.md` repository-rules step already teaches
 * (`.claude/tooling/git-credential-agent.sh`) — the one concrete piece this
 * hook genuinely cannot resolve on the caller's behalf is the remote's own
 * host, left as the documented `<host>[:<port>]` placeholder (resolving it
 * would mean an extra `git remote`/`git config` shell-out on every single
 * `git push` this hook inspects, for a value Task #449's own scope line
 * never asked this hook to fill in).
 *
 * Reused, never restated: `./shell-tokenize.cjs` (tokenizer, segments,
 * substitution bodies, here-doc bodies), `./command-resolve.cjs`
 * (env/wrapper/`sh -c`/`eval`/subshell resolution). `require()`d the
 * same defensive way as every sibling in this family: inside a try/catch
 * that fails open if either is missing or throws at load time.
 *
 * Segment/recursion shape — modeled directly on `git-bans-guard.cjs`'s own
 * `checkSegment()`/`evaluateCommandString()` pair (same task: "recognize a
 * `git <verb>`-shaped invocation, wrapped or not, and return a deny message
 * or `null`"): resolves every segment via `command-resolve.cjs`, recurses
 * into a `sh -c`/`bash -c`/`eval` wrapper's own operand string, into every
 * `$(...)`/backtick substitution body, and into every here-doc BODY
 * (`shellTokenize.collectHeredocs()`), bounded by the shared
 * `MAX_RECURSION_DEPTH` — fail CLOSED, not open, once that bound is reached
 * with content still left uninspected (`command-resolve.cjs`'s own header,
 * "Recursion bound — fail CLOSED, not open"), the same posture every
 * sibling in this family already applies.
 *
 * A DOCUMENT THAT MERELY QUOTES A `git push` RECIPE TRIPS THIS SAME
 * RECURSION (Task #471) — a known, accepted false positive, not a bug to
 * route around. The heredoc-body recursion above cannot tell document text
 * that QUOTES a push command apart from a real one about to run — the same
 * class of limit already accepted for `gitlab-fence.cjs`'s inability to see
 * through shell-variable expansion (this repo's `core/field-notes.md` §7).
 * Removing the recursion would close the false positive by reopening the
 * real hole it exists to close (a genuine push smuggled inside a heredoc,
 * never inspected), so the fix lives in HOW a document gets authored, not
 * in this hook: the deny message itself carries the rule when the refused
 * push sits inside a heredoc body (Task #698 — a document is written with
 * the `Edit`/`Write` tool, never through a Bash heredoc, and the two-step
 * route for a role whose tool allowlist has no `Write`).
 *
 * THE DENY MESSAGE IS THE ONE HOME OF THE PUSH RECIPES (Task #698). It
 * carries, where relevant to the refused command: how to resolve the
 * secrets directory from a worktree, the complete push command, the
 * placeholder-branch route (no explicit refspec on the refused push), and
 * the heredoc-authoring rule (refused text inside a heredoc body). The
 * instruction text no longer repeats them; the failure side of a push (a
 * credential helper intercepting, a prefix assignment not expanding) is
 * `after-command-hints.cjs`'s, a sibling hook that runs AFTER the command.
 *
 * Known, accepted gaps (documented, not silently uncovered) — the same
 * bounded, best-effort direction every sibling in this hook family already
 * accepts for the identical shapes:
 *   - Global git options this guard does not recognize as such (anything
 *     `-`-prefixed that is not `-C`/`-c`/`--work-tree`/`--git-dir`/a
 *     self-contained `--foo=bar` token) are skipped one token at a time —
 *     `git-bans-guard.cjs`'s own `skipGlobalOptions()` already documents and
 *     accepts the identical shape of gap.
 *   - Bundled short flags on `push` itself are not inspected at all — this
 *     guard's own check never looks at `push`'s own argv beyond reusing
 *     it verbatim in the remedy text, so there is nothing here for a
 *     bundled flag to hide from.
 *
 * Fails OPEN on: unparsable stdin JSON, a missing/absent
 * `tool_input.command`, any of the three required modules missing or
 * throwing at load time, and any exception anywhere in this guard's own
 * matching logic — the same discipline every sibling in this hook family
 * already applies.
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
// load failure disables ONLY the ownership leg (fail open), never the
// recipe check above it.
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
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// The empty-value reset — cleared exact-match, never a prefix/regex (an
// empty value is the ONE git-documented way to reset the accumulated
// credential.helper list, see header comment, "RECIPE COMPLETENESS").
const RESET_VALUE = 'credential.helper=';
// A shell-command helper entry — `!` marks it as "run this command",
// git-credential(1)'s own documented shape for a non-builtin helper.
const HELPER_ENTRY_RE = /^credential\.helper=!/;

/**
 * Resolves `gitArgs` (the tokens AFTER the resolved command word `git`
 * itself) into `{ cValues, subIdx }`: `cValues` is every `-c`'s own VALUE
 * token, in left-to-right order, found among git's own GLOBAL options
 * (before the subcommand word — `-c` is never a valid `push`-subcommand
 * argument in real git, only a global one); `subIdx` is the index, into
 * `gitArgs`, of the first subcommand-candidate token (`gitArgs.length` when
 * none is present). Mirrors `git-bans-guard.cjs`'s own `skipGlobalOptions()`
 * global-option skip (same documented, accepted gap for an unrecognized
 * global-flag shape), widened here to also CAPTURE each `-c`'s own value
 * rather than merely skipping past it, since this guard needs those values.
 */
function collectGlobalDashC(gitArgs) {
  const cValues = [];
  let i = 0;
  while (i < gitArgs.length) {
    const t = gitArgs[i];
    if (t === '-C' || t === '--work-tree' || t === '--git-dir') {
      i += 2; // these take a separate value token
      continue;
    }
    if (t === '-c') {
      cValues.push(gitArgs[i + 1]);
      i += 2;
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
  return { cValues, subIdx: i };
}

/**
 * Builds the TWO-STEP ready-to-paste remedy (header comment,
 * "READY-TO-PASTE REMEDY", reworked at Task #458). `pushArgs` is the ACTUAL
 * invocation's own argv after the `push` word — reused verbatim so the
 * remedy targets the same remote/refspec. Returns `{ resolveCmd, pushCmd }`,
 * never a single combined string — combining the two into one command is
 * exactly the shape the worktree-isolation sandbox refuses (see header
 * comment).
 */
function readyToPasteCommand(pushArgs) {
  // `<checkout-root>/.claude/secrets/gitlab/<role>.pat` — a TEMPLATE for the
  // caller to fill in with the PARENT directory `resolveCmd` below prints,
  // never a value this hook resolves itself (it has no shell of its own to
  // run `resolveCmd` in, and — as of Task #458 — no substitution is ever
  // used to combine the two steps into one). Emitted with the placeholder
  // literal on purpose: seeing `.claude/secrets/gitlab/` here is expected
  // and correct now, unlike before Task #458 (see header comment).
  // Always the generic placeholder (Task #879): no signal names the acting
  // role reliably, and a wrong concrete file name is a security defect.
  const patFile = '<checkout-root>/.claude/secrets/gitlab/<role>.pat (or agent.pat)';
  const pushTail = pushArgs.length > 0 ? pushArgs.join(' ') : 'origin <branch>';
  const pushCmd =
    'git -c credential.helper= -c credential.helper=\'!".claude/tooling/git-credential-agent.sh" ' +
    '"<host>[:<port>]" "' +
    patFile +
    '"\' push ' +
    pushTail;
  return {
    resolveCmd: 'git rev-parse --path-format=absolute --git-common-dir',
    pushCmd,
  };
}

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
    'then `git checkout -b <local-name> origin/<task-branch>`, and confirm `git rev-parse HEAD` equals ' +
    '`git rev-parse origin/<task-branch>` before any work (a mismatch means someone else pushed: STOP, ' +
    'never rebase past it); commit there and push by explicit refspec `HEAD:<task-branch>` with the command ' +
    'above — never a bare `git push`, and never reach into the other worktree.'
  );
}

/**
 * Printed only when the refused push sits inside a here-doc body (Task
 * #698): a document that merely QUOTES a push recipe is read as a real push
 * (the recursion into every here-doc body is the point of the check —
 * without it a genuine push could hide there — and quoted text cannot be
 * told apart from a command).
 */
const HEREDOC_NOTE =
  ' The refused text sits inside a here-doc body: a document that merely quotes a push recipe is ' +
  'denied the same way. Write such a document with the `Edit`/`Write` tool, never through a Bash ' +
  'here-doc; with no `Write` tool, create the file empty with a command that carries no push text ' +
  '(`: > path/to/file.md`), then fill it with `Edit`.';

// Printed only for a refused PowerShell push (#903): the recipe above is the
// same two `-c` entries; what changes is the quoting around the second one.
const POWERSHELL_NOTE =
  ' In PowerShell, write the `-c` entries as literal strings (single quotes around the whole ' +
  '`credential.helper=!...` entry); this guard reads them after PowerShell quoting is resolved, and a ' +
  'variable or subexpression in the entry hides the `credential.helper=!` text from it.';

function missingRecipeMessage(problem, ctx, pushArgs) {
  const { resolveCmd, pushCmd } = readyToPasteCommand(pushArgs);
  return tag('missing-recipe',
    '**Blocked: `git push` with no explicit credential configuration** (Issue #448 — a dispatched ' +
    "role's bare push falls through to the ambient credential manager and lands under a DIFFERENT " +
    'agent user\'s identity, silently: the push succeeds, the commits are correctly authored, and the ' +
    'only trace is the MR\'s "added N commits" system-note byline — no error, no red pipeline).** ' +
    'Every `git push` must carry BOTH halves of the read-only credential-helper recipe ' +
    'on the SAME command line: a leading `-c credential.helper=` reset ' +
    '(empty value), THEN a `-c credential.helper=\'!...\'` entry naming your own PAT file. Problem: ' +
    problem +
    '. Ready to paste, as TWO SEPARATE commands — never combine them into one, a worktree-isolation ' +
    'sandbox refuses a `git` invocation captured via shell command substitution even standalone ' +
    '(Task #458): (1) run `' +
    resolveCmd +
    '` and take its PARENT directory as `<checkout-root>`; (2) then run `' +
    pushCmd +
    '` with `<checkout-root>` replaced by that literal path. Spell every path as a plain literal — ' +
    'never a shell variable and never a command substitution anywhere in the push command (this guard ' +
    'reads the literal `credential.helper=!` text of the command line, and a variable hides it). ' +
    "`<host>[:<port>]` is the `origin` remote's own host without the scheme; if your own PAT file does " +
    "not exist, retry once with `agent.pat` in the same directory — never another role's file." +
    placeholderBranchNote(pushArgs) +
    (ctx.inHeredoc ? HEREDOC_NOTE : '') +
    (ctx.shell === 'powershell' ? POWERSHELL_NOTE : '')
  );
}

// ---------------------------------------------------------------------------
// COMMIT-OWNERSHIP LEG (Task #870; TOOL-CRED-14..18). Runs only AFTER the
// recipe check passed. For a push whose helper entry names `<role>.pat`, the
// commits being pushed are computed from the command alone
// (`git rev-list <src>... --not --remotes=<remote>`, the shapes measured in
// TOOL-CRED-11), each COMMITTER is resolved to a role through the shared §7
// table (`identity-table.cjs`), and the push is denied when any commit's role
// differs from the PAT's role. `architect.pat` is exempt (TOOL-CRED-12);
// `agent.pat` (the shared fallback the recipe message itself offers) names no
// role and is exempt too (TOOL-CRED-14, known limit TOOL-CRED-18 item 4). EVERY case where the set or a role cannot be
// established allows the push (TOOL-CRED-16): this leg is a tripwire for the
// observed incident (a role pushing with another role's token), never a
// reason to block a push it cannot reason about.
// ---------------------------------------------------------------------------

// Every git call here is bounded: a stuck git must never hang a push. A
// timeout throws, the catch in `ownershipVerdict()` turns it into "allow"
// (TOOL-CRED-19, item 5). The env override exists only so the test can force
// the timeout path deterministically (a 1 ms bound) instead of sleeping 5 s;
// an unset or non-positive value keeps the 5000 ms default.
const OWNERSHIP_GIT_TIMEOUT_MS =
  Number.parseInt(process.env.PUSH_CREDENTIAL_GUARD_GIT_TIMEOUT_MS, 10) > 0
    ? Number.parseInt(process.env.PUSH_CREDENTIAL_GUARD_GIT_TIMEOUT_MS, 10)
    : 5000;

// `git push` options that take a SEPARATE value token.
const PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--receive-pack', '--exec', '--repo']);
// Options after which the commit set is not "what the refspecs name".
const PUSH_UNCOMPUTABLE_FLAGS = new Set(['--all', '--mirror', '--delete', '-d', '--tags', '--prune']);

function runGit(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: OWNERSHIP_GIT_TIMEOUT_MS,
    windowsHide: true,
  });
}

/** `<role>` of the `<role>.pat` the helper entry names, or `null`. */
function patRoleOf(cValues, helperIdx) {
  const helper = cValues[helperIdx];
  const matches = [...helper.matchAll(/([A-Za-z0-9_-]+)\.pat\b/g)];
  if (matches.length === 0) return null;
  return matches[matches.length - 1][1].toLowerCase();
}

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
  // A URL (or a path) has no remote-tracking refs: the exclusion would
  // over-count (TOOL-CRED-11).
  if (/[/:\\@]/.test(remote)) return null;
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

function ownershipDenyMessage(patRole, commitRoles) {
  const roles = [...commitRoles].sort();
  if (roles.length > 1) {
    return tag('ownership',
      '**Blocked: this push carries commits of several roles under one non-architect PAT** (Task #870). ' +
      'The commits being pushed belong to ' + roles.map((r) => '`' + r + '`').join(' and ') +
      ' (by committer identity), the PAT you named is `' + patRole + '.pat`. One non-architect PAT ' +
      'cannot carry both: push each role\'s commits separately with that role\'s own PAT ' +
      '(' + roles.map((r) => '`' + r + '.pat`').join(', ') + '), or, for a release-branch push the ' +
      'Architect owns, use `architect.pat`.'
    );
  }
  return tag('ownership',
    '**Blocked: this push is made with `' + patRole + '.pat` but its commits belong to the `' + roles[0] +
    '` role** (Task #870 — a role pushing with another role\'s token lands the push under the wrong ' +
    'GitLab user). The commits being pushed are identified by committer identity in the project\'s ' +
    'agent-identities table. Fix: push with the commits\' own role\'s PAT — replace `' + patRole +
    '.pat` with `' + roles[0] + '.pat` in the credential-helper entry and re-run the same push.'
  );
}

/**
 * The ownership verdict for one push whose recipe already passed. Returns a
 * deny message or `null` (allow). Never throws: every failure is "allow".
 */
function ownershipVerdict(gitArgs, subIdx, patRole, ctx) {
  try {
    if (!identityTable || !nativePath) return null;
    if (patRole === null || patRole === 'architect' || patRole === 'agent') return null;
    // A global `-C`/`--git-dir`/`--work-tree` or a `cd`/`pushd` anywhere in the
    // command moves the repository the push targets: unresolvable here.
    if (ctx.cdPresent) return null;
    for (const t of gitArgs.slice(0, subIdx)) {
      if (t === '-C' || t === '--git-dir' || t === '--work-tree' || /^--(git-dir|work-tree)=/.test(t) || /^-C./.test(t)) {
        return null;
      }
    }
    if (typeof ctx.cwd !== 'string' || ctx.cwd === '') return null;
    const cwd = nativePath.toNativePath(ctx.cwd);

    const targets = pushTargets(gitArgs.slice(subIdx + 1));
    if (targets === null) return null;
    const remotes = runGit(cwd, ['remote']).split(/\r?\n/).map((r) => r.trim());
    if (!remotes.includes(targets.remote)) return null;

    // One `--format` line per commit, marked with \x01 so a header line can
    // never be mistaken for data.
    const out = runGit(cwd, [
      'rev-list',
      '--format=%x01%cn%x09%ce',
      ...targets.sources,
      '--not',
      '--remotes=' + targets.remote,
    ]);
    const committers = [];
    for (const line of out.split(/\r?\n/)) {
      if (!line.startsWith('\x01')) continue;
      const [name, email] = line.slice(1).split('\t');
      committers.push({ name, email });
    }
    if (committers.length === 0) return null;

    const table = identityTable.loadIdentityTable(ctx.cwd);
    if (table.length === 0) return null;
    const commitRoles = new Set();
    for (const c of committers) {
      const row = table.find((r) => r.username === c.name && r.email === c.email);
      // An unlisted identity (a human) or a row with no role is skipped per
      // commit; the other commits are still checked (TOOL-CRED-16, item 3).
      if (row && row.role) commitRoles.add(row.role);
    }
    if ([...commitRoles].every((r) => r === patRole)) return null;
    return ownershipDenyMessage(patRole, commitRoles);
  } catch {
    return null;
  }
}

/**
 * Checks one resolved `git <gitArgs...>` invocation (`gitArgs` = argv AFTER
 * the resolved command word `git`). Returns a deny-reason string, or `null`
 * when this is not a `push` invocation, or when it is and this guard's
 * check (header comment, "RECIPE COMPLETENESS") passes.
 */
function checkGitInvocation(gitArgs, ctx) {
  const { cValues, subIdx } = collectGlobalDashC(gitArgs);
  const subcommand = gitArgs[subIdx];
  if (subcommand !== 'push') return null;
  const pushArgs = gitArgs.slice(subIdx + 1);

  const resetIdx = cValues.findIndex((v) => v === RESET_VALUE);
  const helperIdx = cValues.findIndex((v) => typeof v === 'string' && HELPER_ENTRY_RE.test(v));

  // Recipe completeness (header comment, "RECIPE COMPLETENESS"). Order
  // matters: the reset must come BEFORE the helper entry.
  if (resetIdx === -1 && helperIdx === -1) {
    return missingRecipeMessage(
      'no leading `-c credential.helper=` reset and no `-c credential.helper=\'!...\'` entry found ' +
        'at all',
      ctx,
      pushArgs,
    );
  }
  if (resetIdx === -1) {
    return missingRecipeMessage('no leading `-c credential.helper=` reset found', ctx, pushArgs);
  }
  if (helperIdx === -1) {
    return missingRecipeMessage(
      'no `-c credential.helper=\'!...\'` entry naming a PAT file found',
      ctx,
      pushArgs,
    );
  }
  if (resetIdx > helperIdx) {
    return missingRecipeMessage(
      'the `-c credential.helper=` reset must come BEFORE the `-c credential.helper=\'!...\'` entry, ' +
        'not after',
      ctx,
      pushArgs,
    );
  }

  // Recipe complete: the commit-ownership leg (TOOL-CRED-14).
  return ownershipVerdict(gitArgs, subIdx, patRoleOf(cValues, helperIdx), ctx);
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
// PowerShell calls (#903). The same recipe check and ownership leg on the
// `git push` commands the shared PowerShell tokenizer resolves (`git`,
// `& git`, `Start-Process git`, `git.exe`); the `-c credential.helper=`
// entries are read after PowerShell quoting is resolved. A command the
// tokenizer cannot analyse, a missing shared module and any error on this path
// are DENIED - the opposite of the Bash path's fail-open.
// ---------------------------------------------------------------------------

const PS_LOAD_FAILURE_MESSAGE =
  '**Blocked: this PowerShell command could not be checked.** `tooling/hooks/powershell-guard.cjs` (the ' +
  'shared PowerShell support of push-credential-guard) failed to load, and a PowerShell call is refused ' +
  'when it cannot be analysed. Restore the file and retry, or use the Bash tool.';

// PowerShell moves the working directory with cd/chdir/sl/Set-Location,
// pushd/Push-Location, or Start-Process -WorkingDirectory: the repository a
// push targets is then unknowable from the hook's own cwd (the ownership leg
// fails open, as for Bash).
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
    const ctx = { inHeredoc: false, cwd: input.cwd, cdPresent: PS_CD_RE.test(command), shell: 'powershell' };
    verdict = evaluatePowerShell(psGuard, command, ctx);
  } catch {
    verdict = { unanalysable: 'internal error' };
  }
  if (verdict === null) return allow();
  if (typeof verdict === 'object') {
    return deny(
      psGuard.unanalysableMessage('push-credential-guard', 'a `git push` without the read-only credential-helper recipe', verdict.unanalysable),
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
    // `cdPresent`: a `cd`/`pushd` anywhere makes the repository a push
    // targets unknowable from the hook's own cwd (the ownership leg fails open).
    const cdPresent = /(^|[\s;&|(`])(cd|pushd)(\s|$)/.test(command);
    verdict = evaluateCommandString(command, 0, { inHeredoc: false, cwd: input.cwd, cdPresent });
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

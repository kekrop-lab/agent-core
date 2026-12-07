#!/usr/bin/env node
// VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core
/*
 * commit-identity-guard — a PreToolUse hook on the Bash and PowerShell tools
 * (#376, widened from `git commit` alone to every commit-creating git verb by
 * #673 — see "VERB SET" below; PowerShell since #903: the same rules on the
 * commands the shared PowerShell tokenizer resolves to `git`, through
 * `./powershell-guard.cjs`, with the identity read from `$env:NAME = 'value'`
 * statements earlier in the call; a PowerShell command it cannot analyse is
 * DENIED, where the Bash path below fails open). It denies a `git commit` (or other commit-creating verb)
 * invocation whose statically-known
 * `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/
 * `GIT_COMMITTER_EMAIL` env vars are missing, or present but not a
 * username/email pair actually recorded in `.claude/project_params.md` §7's
 * own role table — catching a misattributed commit at the moment it costs a
 * re-exported env var instead of a red flag on the release-notes step and a
 * force-push the release checklist does not itself authorize (#376's own
 * measurement: two misattributions in one release, `kekrop-techwriter@
 * kekrop-lab` instead of `@kekrop.local` landing as commit af6ef89, and a
 * separate Coder-caught `@users.noreply.localhost` slip on #372 — caught by a
 * human or by the agent itself after the fact, never by a mechanism).
 *
 * VERB SET (#670/#673) — not only `git commit`. Every git subcommand that can
 * record a commit needs the same per-invocation identity: `commit`, `merge`
 * (incl. `--continue`), `pull` (merge or rebase mode), `cherry-pick`,
 * `revert`, `rebase` (incl. `pull --rebase`) and `am`, each incl.
 * `--continue`. Consumer evidence: a dispatched Coder ran `git merge
 * origin/master` without the env and the merge commit (in a consumer project,
 * 6af5185) landed under the machine's human identity, because this hook only
 * looked at `git commit`. Everything below ("WHAT IS CHECKED", the WIDENING
 * leg, the recursion/export handling) applies to every verb in the set
 * unchanged; the deny message names the actual verb.
 *
 * EXEMPTIONS — forms that PROVABLY create no commit stay allowed without the
 * env (`createsNoCommit()`); anything not listed fails CLOSED:
 *   - `--abort`, `--quit` (merge/cherry-pick/revert/rebase/am): they discard
 *     or forget in-progress state and record nothing.
 *   - `--show-current-patch` (rebase/am): a read-only inspection.
 *   - `merge --ff-only`, `pull --ff-only`: either fast-forwards (no new
 *     commit) or refuses. Measured: `--ff-only` wins over a `pull.rebase=true`
 *     config, so it is safe for `pull` as well.
 *   - `merge --no-commit`, `merge --squash`: stop before the commit by
 *     definition. NOT exempt for `pull` — a `pull.rebase` config would still
 *     rebase and commit, which the command text alone cannot rule out.
 *   - `cherry-pick`/`revert` `--no-commit` and a bare `-n`: index/worktree
 *     only. (`-n` means `--no-stat` for merge/pull, so it exempts nothing there.)
 *   - Every merge/pull exemption is VOIDED by a flag that can undo it:
 *     `--no-ff`, `--ff`, `--commit`, `--rebase[=...]`, or a short cluster
 *     containing `r` (`-r`, `-rq`) — fail closed, never a false allow.
 *   - Deliberately NOT exempt: `--skip` (rebase/am/cherry-pick/revert resume
 *     the sequence and can commit the next step), `--continue`, `--edit-todo`,
 *     `--dry-run`-style forms, and any other flag nobody proved commit-free.
 * Global options this hook does not recognize remain the same accepted gap
 * `git commit` always had.
 *
 * ALIASES (#677) — a git alias is resolved from git's own config at check time,
 * so `git ci` (alias.ci=commit) is judged exactly like `git commit`:
 *   - SOURCE: ONE bounded (`GIT_CONFIG_TIMEOUT_MS`) `git config -z
 *     --get-regexp '^alias\.'` per hook run, read lazily (only when a git
 *     subcommand is not already a covered verb), cached for that run. It is the
 *     merged repo-local + global + system view, i.e. what `git <alias>` itself
 *     expands. An inline `git -c alias.x=... x` is honoured and wins, as in git.
 *   - EXPANSION: followed through alias-to-alias chains (a cycle is dropped —
 *     git itself refuses an alias loop, so it can never commit), with the
 *     expansion's own words + the invocation's arguments judged by the same
 *     verb set and `createsNoCommit()` exemptions as a literal verb. A name that
 *     is already a covered verb is never looked up (git ignores an alias that
 *     shadows a built-in). Harmless aliases (e.g. to `status`) stay allowed.
 *   - SHELL ALIASES (`!cmd`): the body is re-scanned as a command string, with
 *     the aliased invocation's own env carried in (git runs it as a child), so
 *     `!git commit -a` needs the identity and `!echo hi` does not. A body this
 *     hook cannot finish classifying — one that nests/recurses past
 *     `MAX_RECURSION_DEPTH`, e.g. a self-referencing alias — fails CLOSED (the
 *     shared recursion-bound deny): requiring the env is the safe direction. An
 *     opaque script (`!./hook.sh`) is not looked into; that is an accepted gap,
 *     the same one `sh script.sh` has.
 *   - FAILURE POSTURE: a failure to read the alias config (git missing, an
 *     unparsable config file, timeout, not a repository) yields "no aliases
 *     known" and the command is judged on its literal words — it never blocks
 *     an ordinary command. An alias that exists only in a config this process
 *     cannot see (e.g. one defined behind `git -C other-dir`) is an accepted gap.
 *
 * ALIASES AND VERBS LEFT UNGUARDED (#677): `commit-tree` IS in the verb set
 * (plumbing that writes a pushable commit object). `stash` and `notes` are
 * deliberately NOT: they write local refs (`refs/stash`, `refs/notes/*`) that
 * are almost never pushed, so a misattributed object there rarely reaches the
 * remote; guarding them would deny routine, harmless use.
 *
 * WHY A PreToolUse HOOK, NOT A CI JOB — the decision `.claude/project_params.md`
 * §8 records in full; summarized here because this is "where the mechanism
 * is defined": #376 named exactly the same two channels #276 already chose
 * between for the closing-keyword class (`commit-message-guard.cjs`, this
 * hook's own sibling and structural model) and the answer is the same for
 * the same reason. A CI job over the merged commit range (the
 * `closing-keyword-guard` shape) only ever REPORTS after the fact — by the
 * time it runs, the misattributed commit already exists, and a spoiled
 * attribution, once pushed, is repairable only by a force-push, which
 * `.claude/workflow_overrides.md` §12's own release checklist does not
 * itself authorize. A `PreToolUse` hook PREVENTS instead: it intercepts the
 * actual `git commit` invocation before it ever runs, mechanically, the same
 * way `commit-message-guard.cjs` already does for a closing keyword — see
 * that hook's own header, "WHY A PreToolUse HOOK", for the fuller three-way
 * comparison (an MCP tool the role commits through was rejected there for
 * the same reason it is not reconsidered here: `git` is deliberately kept
 * OUTSIDE `tooling/mcp-gitlab/`, `gitlab-fence.cjs`'s own carve-out).
 *
 * WIRED UNCONDITIONALLY (bootstrap.sh, alongside `commit-message-guard.cjs`
 * and `bash-host-guard.cjs`) — deliberately NOT gated on `mcpJsonCommitted()`
 * the way `gitlab-fence.cjs`/`gitlab-secrets-file-fence.cjs` are, for the
 * identical reason `commit-message-guard.cjs`'s own header already states:
 * `git commit` was never meant to be an MCP tool call, so there is no
 * "adopted the replacement" condition to gate on — a misattributed commit is
 * a hazard for every consumer of this vendored `tooling` layer, adopted or
 * not.
 *
 * WHAT IT READS THE TABLE FROM — deliberately never a second, hand-copied
 * list. `.claude/project_params.md` §7 ("Agent identities") is this
 * project's OWN, per-project value set (host, ids, labels, gate commands,
 * identities — never process prose, see that file's own header) — a
 * consumer vendoring this layer has its own §7 with its own usernames and
 * domains. This hook therefore re-reads that file's own §7 section, live,
 * at check time (`parseIdentityTable()` below), rather than carrying any
 * literal username/email anywhere in this script — the SAME "one table, one
 * source" discipline this repository already applies to its shared
 * tokenizer (`shell-tokenize.cjs`, #204) and to `closing-keywords.cjs`'s own
 * `buildHitRegex()` (`commit-message-guard.cjs` never hand-copies the
 * keyword vocabulary either, see that hook's own header). A missing file, a
 * missing/renumbered §7 heading, or a section with nothing parseable (a
 * fresh consumer whose table is still `<...>` placeholders) is a DATA-SOURCE
 * failure, not a mechanism failure — this hook fails OPEN in that case,
 * exactly like `commit-message-guard.cjs` fails open when
 * `closing-keywords.cjs`/`closing-keyword-guard.sh` cannot be read (that
 * hook's own header, "Fail-open on every other unexpected path"): a guard
 * that blocks every commit because its OWN data source is temporarily
 * unreadable is worse than the misattribution class it exists to reduce.
 *
 * Table shape parsed (bounded, not a general Markdown parser):
 *   1. Every `|`-delimited row inside the §7 section (from the `## 7.`
 *      heading up to the next `## <digit>` heading, or end of file) whose
 *      THIRD cell contains an `@` — this is what tells a real identity row
 *      (`| Coder | \`kekrop-coder\` | \`kekrop-coder@kekrop.local\` | ... |`)
 *      apart from the header row (`Commit email`, no `@`) and the
 *      `|---|---|---|---|` separator row, with no need to match the header
 *      text itself (which a consumer could plausibly reword). Backticks are
 *      stripped from cell 2 (username) and cell 3 (email); a cell still
 *      carrying an unfilled `<...>` placeholder is skipped, not treated as a
 *      real identity.
 *   2. Every inline `` `name` / `email` `` pair anywhere else in the §7
 *      section text — this project's own Architect row is a bullet, not a
 *      table row (`**Architect:** \`kekrop-architect\` /
 *      \`kekrop-architect@kekrop.local\``), and the interactive session's
 *      own commits (when the Architect commits directly) are exactly as
 *      real a target for this class of defect as an execution role's.
 * Neither pass hardcodes a role name — a consumer's own §7 can add or rename
 * rows freely; this hook re-derives the valid set every time it runs, never
 * once at load time, so a table edit takes effect on the very next `git
 * commit` with no hook restart needed (there is no cache here for
 * `.claude/tooling/mcp-gitlab/server.cjs`'s own `require()`-cache caveat
 * to apply to).
 *
 * WHAT IS CHECKED, per recognized `git commit` (or other commit-creating
 * verb, see VERB SET) occurrence: all four vars
 * must be present (a role never relies on an ambient/global git identity —
 * `git config user.*` is itself prohibited in a shared checkout,
 * `.claude/field-notes.md` §7 — so "missing" is exactly as real a hazard as
 * "wrong"), and `GIT_AUTHOR_NAME`+`GIT_AUTHOR_EMAIL` must be a pair actually
 * recorded together in the table (never a username from one row paired with
 * an email from another), independently for `GIT_COMMITTER_*` too — #376's
 * own scope line ("Do not widen the check beyond author/committer
 * conformance to the recorded table") asks for exactly this, no more.
 *
 * WIDENING — checkout-local `git config user.name`/`user.email` (a second,
 * independent leg alongside the env-var leg above): a resolved LOCAL
 * identity in the checkout is exactly as real a hazard as a missing/wrong
 * `GIT_AUTHOR_*`/`GIT_COMMITTER_*` pair, because every checkout of this
 * repository shares one `.git/config` (a linked worktree included) — a
 * value left there by an earlier dispatch silently outlives that dispatch's
 * own session and is read by whichever role commits next, by `git config
 * user.name` itself, and by anything else that trusts it (e.g. a sync
 * script that intentionally preserves "your own identity" rather than
 * overwrite it with a placeholder). Recorded decisions for this leg:
 *   - CHANNEL: this same hook, not a new file, a session-preflight step, or
 *     an `instructions-drift.sh` addition. It already owns both the
 *     interception point (`PreToolUse` on a `git commit` Bash invocation)
 *     and the §7 role table this leg's remedy message points back to — a
 *     separate check with its own wiring would catch the same violation a
 *     beat later (only at the next drift-guard/preflight run) and would
 *     duplicate, not share, the table this hook already re-reads live.
 *   - BEHAVIOUR: REFUSE, never auto-clear. Unsetting `user.name`/
 *     `user.email` on the caller's behalf mutates the checkout's own state
 *     without being asked to. The refusal message therefore names the
 *     offending key(s) and the value(s) found, and spells out the exact
 *     remedy (`git config --unset user.name` / `git config --unset
 *     user.email`, run by whoever owns the checkout) rather than performing
 *     it.
 *   - SCOPE: `--local` only (`git config --local --get user.name`/
 *     `user.email`), never the merged view a bare `git config user.name`
 *     returns. A `--global`/system-level value is machine-wide state this
 *     project has no authority over and no reason to block a commit for;
 *     the hazard this leg exists to catch — a value silently shared across
 *     every worktree of ONE checkout — lives only at the repository-local
 *     level, which is also the only scope this hook can resolve without
 *     reaching outside the checkout it was invoked against.
 *   - FAIL-OPEN POSTURE: this leg is DELIBERATELY INDEPENDENT of
 *     `.claude/project_params.md`/§7 — it fires purely off the checkout's
 *     own `git config`, so a missing/unparsable `project_params.md` (the
 *     existing fail-open condition for the author/committer-vs-table leg
 *     above) never suppresses it. Symmetrically, this leg itself fails open
 *     when the checkout is not a git repository at all, or `git` cannot be
 *     invoked — `--local` itself errors in that case, which reads as "no
 *     violation found", exactly like every other data-source failure this
 *     hook already tolerates (see "Module load failure" and "Fail-open on
 *     every other unexpected path" below). The `git config --local --get`
 *     call itself is bounded by `GIT_CONFIG_TIMEOUT_MS` (same idiom as
 *     `gitlab-host-discovery.cjs`'s own `GIT_SHOW_TIMEOUT_MS`) so a stuck
 *     git process cannot hang this PreToolUse hook indefinitely; a timeout
 *     is caught by the same try/catch and reads as "no violation found",
 *     the identical fail-open shape as every other failure on this leg.
 *   - CLEARING a value already present in a given checkout is a separate,
 *     explicit action outside this hook's own change — this file only adds
 *     the mechanical detection.
 *
 * Reused, never restated:
 *   - `./shell-tokenize.cjs` for quote-aware, order-sensitive command
 *     parsing — the SAME shared tokenizer every hook in this family already
 *     consumes (#204).
 *   - `./command-resolve.cjs` for wrapper resolution (`env`, a bare `(...)`
 *     subshell, `nice`/`nohup`/`command`/`xargs`/`timeout`/`exec`) once this
 *     hook's OWN leading-assignment capture (below) has already stripped the
 *     assignment tokens it actually needs the VALUES of — `resolveCommand()`
 *     itself discards assignment values, it only tells the caller what
 *     command is ultimately run, so this hook captures the four identity
 *     vars itself, BEFORE handing the remainder to `resolveCommand()`.
 *
 * Segment/recursion shape — modeled directly on `commit-message-guard.cjs`'s
 * own `collectGitCommitMessages()` (same task, "recognize every `git commit`
 * in this command string, wrapped or not"), crossed with `glab-identity.cjs`'s
 * own `export`-scoping discipline (same task, "track an inline credential
 * across segments of one command string"):
 *   - A standalone `export NAME=value ...` segment updates a running
 *     "exported so far" map for the FOUR identity vars only, persisting
 *     forward to later segments of the SAME command string (never backward,
 *     never across a separate Bash tool call — env vars do not persist
 *     across tool calls either way). A bare `export NAME` with no `=value`
 *     on the SAME token contributes nothing (this hook cannot know what
 *     value an already-set shell variable holds) — the safe direction, since
 *     "unknown" reads as "not found" for that var, which is the deny-leaning
 *     outcome, not a false allow.
 *   - A segment that resolves (via `command-resolve.cjs`, after this hook's
 *     own leading-assignment capture) to `git [<global opts>] commit
 *     [<args>]` is a recognized occurrence: its effective identity is the
 *     running exported map, OVERRIDDEN by any of the four vars this
 *     segment's OWN leading `NAME=value` prefix set (a prefix on the command
 *     itself always wins over an earlier `export`, matching real shell
 *     semantics for one child process's environment).
 *   - `sh -c`/`bash -c`/`eval` wrapped strings, `$(...)`/backtick
 *     substitution bodies, AND every here-doc BODY (#397 — the exact class
 *     #388 already closed in `gitlab-fence.cjs`, see that hook's own
 *     header, "Here-doc body recursion": `sh <<EOF ... EOF` feeds its
 *     script from stdin, never via `-c`, so a `git commit` hidden inside
 *     such a body reached this hook's checks unimpeded before this Task)
 *     are recursed into exactly like `commit-message-guard.cjs` already
 *     does (except the bodies of the exempt heredoc shapes of TOOL-CRED-24, cut out of the
 *     command text once at the top by `shellTokenize.stripExemptHeredocBodies()`, #1233),
 *     bounded by the shared `MAX_RECURSION_DEPTH`, the substitution
 *     and here-doc legs combined under ONE bound check. The exported map
 *     does NOT carry across a recursion boundary — each recursive call
 *     starts with an empty one — the SAME deliberate simplification
 *     `glab-identity.cjs`'s own header already documents and accepts for
 *     its own substitution recursion: real subshells DO inherit an
 *     exported variable, but the only consequence of not modeling that
 *     here is a possible OVER-cautious deny, never a new false allow.
 *   - An assignment passed as one of a WRAPPER's own arguments rather than
 *     as a shell prefix before the wrapper word (`env GIT_AUTHOR_NAME=x git
 *     commit ...`, as opposed to `GIT_AUTHOR_NAME=x env git commit ...`) is
 *     NOT captured — a stated, accepted gap, not an oversight: this hook's
 *     own leading-assignment capture runs once, before the FIRST non-
 *     assignment token, and does not additionally parse a resolved
 *     wrapper's own argument list for a second round of assignments nested
 *     inside it. The after-the-fact release-notes step remains the backstop
 *     for this one shape, exactly as it was before this Task existed.
 *
 * Module load failure (`shell-tokenize.cjs`/`command-resolve.cjs` missing) —
 * fails OPEN here, unlike `commit-message-guard.cjs`'s own narrower
 * fail-CLOSED leg for the identical case. That fail-closed leg was earned at
 * #276 rework r2 by a live Reviewer measurement specific to THAT hook (a
 * deleted `command-resolve.cjs` silently disabled the whole closing-keyword
 * check); no equivalent measurement exists yet for this hook, and this
 * project's own established default for every OTHER hook in this family
 * (`glab-identity.cjs`, `bash-host-guard.cjs`) is fail-open on a load
 * failure — a guard that can itself block every `git commit` in a session
 * over its own missing dependency is worse than the class of defect it
 * exists to reduce. Revisit this leg specifically if a future rework round
 * measures a live bypass through it, the same way #276 rework r2 did for its
 * sibling.
 *
 * Fail-open on every other unexpected path — same discipline as the rest of
 * this hook family: wrong tool, malformed stdin, an unreadable/unparsable
 * `.claude/project_params.md`, a §7 section with nothing parseable in it, or
 * an exception anywhere in this hook's own matching logic.
 */

'use strict';

const fs = require('fs');
const { execFileSync } = require('child_process');

const { toNativePath } = require('./native-path.cjs');
// The one §7 reader this hook family shares (Task #870) — also used by
// push-credential-guard.cjs's commit-ownership leg.
const { loadIdentityTable } = require('./identity-table.cjs');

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

// `getLocalConfigValue()`'s `git config --local --get` is a local,
// no-network read and normally returns in milliseconds, but this hook runs
// synchronously in front of every `git commit` (PreToolUse) — a stuck git
// process (e.g. lock contention) would hang every commit with no visible
// cause. Same bound and naming idiom as `gitlab-host-discovery.cjs`'s own
// `GIT_SHOW_TIMEOUT_MS`. A timeout is caught by the existing try/catch below
// and returns `null`, i.e. it fails open, consistent with this leg's
// documented FAIL-OPEN POSTURE (header comment, "WIDENING"). The same bound
// covers `repoRootOf()`'s `git rev-parse --show-toplevel`; its timeout falls
// back to the cwd-relative table path (the table-missing fail-open).
const GIT_CONFIG_TIMEOUT_MS = 5000;

// The four vars this hook cares about — see the header comment, "WHAT IS
// CHECKED". Never widened to any other env var (#376's own boundary line).
const IDENTITY_VARS = new Set([
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
]);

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
      ruleHitJournal.record({ source: 'commit-identity-guard', rule: 'commit-identity-guard:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the verdict
  }
}

function allow() {
  // #1240: the command was judged under the new tokenizer reading; judge it under the master reading too (a deny there
  // exits), then allow. See shell-tokenize.cjs, "TWO READINGS".
  if (shellTokenize) shellTokenize.nextReading(main, denyOnPowerShellError);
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

function pairIsValid(table, name, email) {
  return table.some((row) => row.username === name && row.email === email);
}

/**
 * Reads ONE `git config --local --get <key>` value from the checkout at
 * `nativeCwd` (already run through `toNativePath()`) — see the header
 * comment, "WIDENING" / SCOPE, for why `--local` specifically. Returns
 * `null` — never throws — when the key is unset, when `nativeCwd` is not
 * inside a git repository at all (`--local` itself fails in that case), or
 * on any other `git` invocation failure (e.g. `git` not on `PATH`); the
 * caller treats `null` as "no violation", never as an error to surface.
 */
function getLocalConfigValue(nativeCwd, key) {
  try {
    const out = execFileSync('git', ['-C', nativeCwd, 'config', '--local', '--get', key], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_CONFIG_TIMEOUT_MS,
    }).toString();
    const trimmed = out.replace(/\r?\n$/, '');
    return trimmed === '' ? null : trimmed;
  } catch {
    return null;
  }
}

/**
 * The WIDENED leg itself (header comment, "WIDENING"): checks the checkout
 * at `nativeCwd` for a resolved repository-local `user.name`/`user.email`.
 * Returns a list of `{key, value}` problems — empty when neither is set, or
 * when the check itself could not run (fails open, same as every other
 * data-source failure this hook tolerates).
 */
function localConfigIdentityProblems(nativeCwd) {
  const problems = [];
  const name = getLocalConfigValue(nativeCwd, 'user.name');
  if (name !== null) problems.push({ key: 'user.name', value: name });
  const email = getLocalConfigValue(nativeCwd, 'user.email');
  if (email !== null) problems.push({ key: 'user.email', value: email });
  return problems;
}

// Every git subcommand that can create a commit (#670/#673) — see the header
// comment, "VERB SET". `commit` itself is never exempted.
// `commit-tree` (#677) is plumbing that writes a commit object directly — the
// object is pushable once a ref points at it, so it needs the same identity.
// `stash` and `notes` are deliberately NOT here — see the header, "ALIASES AND
// VERBS LEFT UNGUARDED".
const COMMIT_CREATING_VERBS = new Set([
  'commit',
  'commit-tree',
  'merge',
  'pull',
  'cherry-pick',
  'revert',
  'rebase',
  'am',
]);

// Per-hook-invocation context for alias resolution (#677): the checkout the
// hook payload ran against, and a lazily-read, cached `alias.*` table. Set once
// by `main()` before any segment is inspected; the hook is a one-shot process,
// so a module-level value cannot leak between commands.
const aliasContext = { cwd: null, table: undefined };

/**
 * Reads every `alias.<name>` entry visible to git from the hook's checkout
 * (repo-local, global and system scope merged — the same view `git <alias>`
 * itself uses) as a `Map<lowercased name, expansion>`, ONCE per hook run,
 * through ONE bounded `git config` child. Any failure — git missing, a config
 * file git cannot parse, a timeout, not a repository (global config is still
 * read there) — yields an EMPTY map, i.e. "no aliases known": an unreadable
 * alias config must never block an ordinary command (header, "ALIASES").
 */
function getAliasTable() {
  if (aliasContext.table !== undefined) return aliasContext.table;
  const table = new Map();
  aliasContext.table = table;
  if (aliasContext.cwd === null) return table;
  try {
    const out = execFileSync('git', ['-C', aliasContext.cwd, 'config', '-z', '--get-regexp', '^alias\\.'], {
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_CONFIG_TIMEOUT_MS,
    }).toString();
    // `-z`: each entry is `key\nvalue\0`, so a value may itself span lines.
    for (const entry of out.split('\0')) {
      const nl = entry.indexOf('\n');
      if (nl === -1) continue; // a valueless `[alias] x` key expands to nothing usable
      const name = entry.slice('alias.'.length, nl).toLowerCase();
      if (name !== '') table.set(name, entry.slice(nl + 1));
    }
  } catch {
    // fail open: keep whatever (nothing) was collected
  }
  return table;
}

/**
 * Splits `gitArgs` (the words after the `git` token) into git's own GLOBAL
 * options and the subcommand word: `{sub, rest, inlineAliases}` where
 * `inlineAliases` holds every `-c alias.<name>=<expansion>` seen among the
 * global options (an inline alias wins over the config table, as in git
 * itself). Returns `null` when there is no subcommand word at all. Mirrors
 * `commit-message-guard.cjs`'s own `findCommitArgs()` global-option skip
 * (deliberately narrow; an unrecognized global-option shape just means "not a
 * covered verb"). `-C <dir>` is skipped, not followed: aliases are resolved
 * against the hook's own checkout (accepted gap, header "ALIASES").
 */
function splitGlobalOptions(gitArgs) {
  const inlineAliases = new Map();
  let i = 0;
  while (i < gitArgs.length) {
    const t = gitArgs[i];
    if (t === '-C' || t === '-c') {
      if (t === '-c' && i + 1 < gitArgs.length) {
        const kv = gitArgs[i + 1];
        const eq = kv.indexOf('=');
        if (eq > 0 && /^alias\./i.test(kv)) inlineAliases.set(kv.slice('alias.'.length, eq).toLowerCase(), kv.slice(eq + 1));
      }
      i += 2;
      continue;
    }
    if (t.startsWith('--') && t.includes('=')) {
      i += 1;
      continue;
    }
    if (t.startsWith('-')) {
      i += 1;
      continue;
    }
    break;
  }
  if (i >= gitArgs.length) return null;
  return { sub: gitArgs[i], rest: gitArgs.slice(i + 1), inlineAliases };
}

/**
 * Expands `sub` through git aliases (#677) until it names a commit-creating
 * verb. Returns `{verb, rest, via}` (`via` = the first alias name followed),
 * `{shell, via}` for a `!`-prefixed shell alias (the caller re-scans its body
 * as a command string), or `null` when `sub` is not an alias at all, is a
 * harmless one, or the chain loops (git itself refuses an alias loop, so it
 * can never create a commit). A name that is already a covered verb is never
 * looked up — git ignores an alias that shadows a built-in.
 */
function resolveAliasChain(sub, rest, inlineAliases) {
  const seen = new Set();
  let via = null;
  let current = sub;
  let args = rest;
  for (;;) {
    if (COMMIT_CREATING_VERBS.has(current)) return via === null ? null : { verb: current, rest: args, via };
    const key = current.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    const expansion = inlineAliases.has(key) ? inlineAliases.get(key) : getAliasTable().get(key);
    if (expansion === undefined) return null;
    if (via === null) via = current;
    if (expansion.startsWith('!')) return { shell: expansion.slice(1), via };
    const words = shellTokenize.groupSegments(shellTokenize.tokenize(expansion))[0] || [];
    const next = splitGlobalOptions(words);
    if (next === null) return null;
    for (const [k, v] of next.inlineAliases) inlineAliases.set(k, v);
    current = next.sub;
    args = next.rest.concat(args);
  }
}

/**
 * True when `args` (the words after the verb) prove the invocation creates no
 * commit — see the header comment, "EXEMPTIONS", for the reason behind each
 * rule. Fails CLOSED (returns `false`, i.e. "still needs the identity env")
 * for any form not listed, and for any listed form that also carries a flag
 * which could override it.
 */
function createsNoCommit(verb, args) {
  if (verb === 'commit') return false;
  const has = (t) => args.includes(t);

  // Aborting/quitting/inspecting an in-progress operation never records a
  // commit. `pull` has no such forms; `--skip` is deliberately NOT here (it
  // resumes the sequence and can commit the next step).
  if (verb !== 'pull' && (has('--abort') || has('--quit'))) return true;
  if ((verb === 'rebase' || verb === 'am') && has('--show-current-patch')) return true;

  // cherry-pick/revert: `--no-commit`/`-n` applies changes to the index only.
  // (`-n` is the long-standing short form there; for merge/pull `-n` means
  // `--no-stat`, so the short form is honoured for these two verbs only, and
  // only as a bare token — never inside a flag cluster.)
  if ((verb === 'cherry-pick' || verb === 'revert') && (has('--no-commit') || has('-n'))) return true;

  if (verb === 'merge' || verb === 'pull') {
    // A flag that can re-enable a merge commit or switch `pull` to rebase
    // mode voids every exemption below. A short-flag cluster containing `r`
    // (`-rq`) is treated as `--rebase` — over-cautious, never a false allow.
    const overrides = args.some(
      (t) =>
        t === '--no-ff' ||
        t === '--ff' ||
        t === '--commit' ||
        t === '--rebase' ||
        t.startsWith('--rebase=') ||
        /^-[A-Za-z]*r[A-Za-z]*$/.test(t),
    );
    if (overrides) return false;
    // `--ff-only` either fast-forwards or aborts (measured to also win over a
    // `pull.rebase=true` config, so it holds for `pull` too).
    if (has('--ff-only')) return true;
    // `--no-commit`/`--squash` stop short of the commit for `merge` itself.
    // NOT honoured for `pull`: a `pull.rebase` config would still rebase and
    // commit under them, and that cannot be ruled out from the command text.
    if (verb === 'merge' && (has('--no-commit') || has('--squash'))) return true;
  }
  return false;
}

/**
 * Resolves the index, among `gitArgs` (the words after the `git` token
 * itself), past `git`'s own GLOBAL options to the subcommand word. Returns
 * `{verb, rest}` when that word is one of `COMMIT_CREATING_VERBS`, else
 * `null`. Mirrors `commit-message-guard.cjs`'s own `findCommitArgs()`
 * global-option skip exactly (deliberately narrow, fails open — i.e. "not a
 * covered verb" — on any global-option shape it does not recognize).
 */
function findCommitCreatingVerb(gitArgs) {
  const split = splitGlobalOptions(gitArgs);
  if (split === null) return null;
  if (COMMIT_CREATING_VERBS.has(split.sub)) return { verb: split.sub, rest: split.rest, via: null };
  // Not a covered verb by name: it may still be an alias (#677) — only
  // consulted here, so a literal covered verb never pays for a config read.
  const resolved = resolveAliasChain(split.sub, split.rest, split.inlineAliases);
  if (resolved === null) return null;
  if (resolved.shell !== undefined) return { shell: resolved.shell, via: resolved.via };
  return { verb: resolved.verb, rest: resolved.rest, via: resolved.via };
}

/**
 * Recognizes `git [<global opts>] <commit-creating verb> [<args>]` at the
 * start of `tokens` (one already-tokenized segment) and, when it matches and
 * is not a provably commit-free form, returns the verb and this segment's OWN
 * leading `NAME=value` identity-var assignments (captured BEFORE
 * `command-resolve.cjs`'s own wrapper resolution runs, since that resolution
 * discards assignment values — see the header comment, "Reused, never
 * restated"). Returns `null` when the segment does not resolve to such an
 * invocation at all.
 */
function resolveGitCommitSegment(tokens) {
  if (!commandResolve || !shellTokenize) return null;
  const stripped = commandResolve.stripBareSubshellParens(tokens);

  const assignments = new Map();
  let i = 0;
  while (i < stripped.length && shellTokenize.ENV_ASSIGN_RE.test(stripped[i])) {
    const eq = stripped[i].indexOf('=');
    const name = stripped[i].slice(0, eq);
    if (IDENTITY_VARS.has(name)) assignments.set(name, stripped[i].slice(eq + 1));
    i += 1;
  }
  const rest = stripped.slice(i);
  if (rest.length === 0) return null; // bare assignment(s), no command

  const { command, args } = commandResolve.resolveCommand(rest);
  if (command === null) return null;
  if (shellTokenize.commandBasename(command) !== 'git') return null;
  const found = findCommitCreatingVerb(args);
  if (!found) return null;
  // A shell alias (`!...`): its body is a command string the CALLER re-scans,
  // carrying this segment's env (header, "ALIASES").
  if (found.shell !== undefined) return { assignments, shell: found.shell, via: found.via };
  if (createsNoCommit(found.verb, found.rest)) return null;

  return { assignments, verb: found.verb, via: found.via };
}

/**
 * Walks every segment of `commandText`, collecting one `Map` (of whichever
 * of the four identity vars were determinable) per recognized `git commit`
 * (or other commit-creating verb, see VERB SET)
 * occurrence — directly, or nested inside a `sh -c`/`eval` wrapper's own
 * inner string, a `$(...)`/backtick substitution body, or a here-doc BODY
 * (#397), recursively, up to `MAX_RECURSION_DEPTH` — see the header
 * comment, "Segment/recursion shape", for the full account of why the
 * exported map resets at each recursion boundary. `outFlags.truncated` is
 * set `true` the instant the bound is reached with a `-c`/`eval` string, a
 * substitution body, or a here-doc body still left uninspected — this hook
 * can no longer rule out an unverifiable identity hiding in there, so
 * `main()` denies on that flag BEFORE it ever falls through to "no
 * occurrences found" (see command-resolve.cjs's own header, "Recursion
 * bound — fail CLOSED, not open", for the full decision this replaces the
 * prior fail-open-at-the-bound posture with).
 */
function collectGitCommitOccurrences(commandText, depth, outOccurrences, outFlags, inheritedEnv) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);
  // `inheritedEnv` is only ever passed for a shell-alias body (#677): git runs
  // it as a child of the aliased invocation, which carries that invocation's
  // own env. Every other recursion boundary starts empty (header).
  const exportedMap = new Map(inheritedEnv || []);

  for (const segment of segments) {
    if (segment.length > 0 && segment[0] === 'export') {
      for (let k = 1; k < segment.length; k++) {
        const t = segment[k];
        const eq = t.indexOf('=');
        if (eq > 0) {
          const name = t.slice(0, eq);
          if (IDENTITY_VARS.has(name)) exportedMap.set(name, t.slice(eq + 1));
        }
      }
      continue;
    }

    const resolved = resolveGitCommitSegment(segment);
    if (resolved) {
      const effective = new Map(exportedMap);
      for (const [k, v] of resolved.assignments) effective.set(k, v);
      if (resolved.shell !== undefined) {
        // Shell alias: classify by what its body runs. A body that records no
        // commit is allowed; one that nests past the bound fails CLOSED via the
        // same `truncated` flag every other recursion leg uses.
        if (depth >= commandResolve.MAX_RECURSION_DEPTH) {
          outFlags.truncated = true;
        } else {
          collectGitCommitOccurrences(resolved.shell, depth + 1, outOccurrences, outFlags, effective);
        }
        continue;
      }
      outOccurrences.push({ env: effective, verb: resolved.verb, via: resolved.via });
      continue;
    }

    const { command, args } = commandResolve.resolveCommand(segment);
    if (command === null) continue;
    const base = shellTokenize.commandBasename(command);

    if (commandResolve.SHELL_WRAPPERS.has(base)) {
      const cIdx = commandResolve.findShellDashC(args);
      if (cIdx === -1 || cIdx + 1 >= args.length) continue;
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) {
        outFlags.truncated = true;
        continue;
      }
      collectGitCommitOccurrences(args[cIdx + 1], depth + 1, outOccurrences, outFlags);
      continue;
    }

    if (commandResolve.EVAL_WRAPPERS.has(base)) {
      const evalString = commandResolve.evalOperandString(args);
      if (evalString === null) continue;
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) {
        outFlags.truncated = true;
        continue;
      }
      collectGitCommitOccurrences(evalString, depth + 1, outOccurrences, outFlags);
    }
  }

  // #397 — every here-doc BODY this level's own tokenize() pass surfaced is
  // recursed into the same way a substitution body already is, combined
  // under ONE bound check (see the header comment, "Segment/recursion
  // shape"): fail CLOSED at the bound, never silently allowed.
  const substitutions = shellTokenize.collectSubstitutions(tokens);
  const heredocs = shellTokenize.collectHeredocs(tokens);
  if (substitutions.length > 0 || heredocs.length > 0) {
    if (depth >= commandResolve.MAX_RECURSION_DEPTH) {
      outFlags.truncated = true;
    } else {
      for (const body of substitutions) {
        collectGitCommitOccurrences(body, depth + 1, outOccurrences, outFlags);
      }
      for (const heredoc of heredocs) {
        // A body judged here matches no exempt shape (TOOL-CRED-9): tag what it holds for the deny message.
        const before = outOccurrences.length;
        collectGitCommitOccurrences(heredoc.body, depth + 1, outOccurrences, outFlags);
        for (let o = before; o < outOccurrences.length; o++) outOccurrences[o].inHeredoc = true;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// PowerShell calls (#903). The same identity rules on the commit-creating `git`
// commands the shared PowerShell tokenizer resolves (`git`, `& git`,
// `Start-Process git`, `git.exe`). The identity comes from `$env:NAME = 'value'`
// statements earlier in the same call, which take the place of the Bash
// `NAME=value` prefix and `export NAME=value`; a name set in any other way
// (`Set-Item env:`, `[Environment]::SetEnvironmentVariable`), a computed value
// or a compound `+=` reads as "not set", the deny-leaning direction. A command
// the tokenizer cannot analyse, a missing shared module and any error on this
// path are DENIED - the opposite of the Bash path's fail-open.
// ---------------------------------------------------------------------------

const PS_LOAD_FAILURE_MESSAGE =
  '**Blocked: this PowerShell command could not be checked.** `tooling/hooks/powershell-guard.cjs` (the ' +
  'shared PowerShell support of commit-identity-guard) failed to load, and a PowerShell call is refused ' +
  'when it cannot be analysed. Restore the file and retry, or use the Bash tool.';

function loadPowershellGuard() {
  try {
    return require('./powershell-guard.cjs');
  } catch {
    return null;
  }
}

/**
 * Collects every commit-creating `git` occurrence of a PowerShell command into
 * `outOccurrences` (same record shape as the Bash walk, plus `shell`). Returns
 * null, or `{ unanalysable: reason }`.
 */
function collectPowerShellOccurrences(psGuard, commandText, outOccurrences, outFlags) {
  const analysis = psGuard.analyse(commandText);
  if (!analysis.ok) return { unanalysable: analysis.reason };
  for (let i = 0; i < analysis.commands.length; i++) {
    const cmd = analysis.commands[i];
    if (cmd.base !== 'git') continue;
    const found = findCommitCreatingVerb(cmd.args);
    if (!found) continue;
    const env = psGuard.envBefore(analysis, i, IDENTITY_VARS);
    if (found.shell !== undefined) {
      // A git shell alias (`!...`) runs through sh and inherits this env.
      collectGitCommitOccurrences(found.shell, 1, outOccurrences, outFlags, env);
      continue;
    }
    if (createsNoCommit(found.verb, found.rest)) continue;
    outOccurrences.push({ env, verb: found.verb, via: found.via, shell: 'powershell' });
  }
  // A `bash -c` string inside the PowerShell text: the Bash pipeline.
  for (const nested of analysis.nested) {
    if (!shellTokenize || !commandResolve) return { unanalysable: 'a nested shell string and the Bash tokenizer is missing' };
    collectGitCommitOccurrences(nested.command, 1, outOccurrences, outFlags);
  }
  return null;
}

const PS_IDENTITY_HINT =
  ' In PowerShell, set the four variables as `$env:GIT_AUTHOR_NAME = \'...\'` statements (likewise ' +
  '`GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME`, `GIT_COMMITTER_EMAIL`) earlier in the SAME call, each with a ' +
  'literal value; a value computed from a variable, `+=`, `Set-Item env:` and ' +
  '`[Environment]::SetEnvironmentVariable` are not read.';

// Appended when the refused commit sits inside a here-doc body: only a body whose opener line has an
// exempt shape (TOOL-CRED-24) is skipped, every other body is judged.
const HEREDOC_NOTE =
  ' The refused text sits inside a here-doc body that was judged because the command matches no exempt ' +
  'heredoc shape (only `cat`/`tee` to a file, `git commit -F -` and `git commit -m "$(cat <<\'EOF\'` with a quoted ' +
  'delimiter, and no grouping around them, are exempt): it may run as shell code. Write a document through ' +
  '`cat`/`tee` (`cat > file <<\'EOF\'`) or with the `Edit`/`Write` tool.';

function denyMessage(problems, occurrence) {
  const g = (name) => occurrence.env.get(name) || '<unset>';
  const verbTag = '`git ' + occurrence.verb + '`' + (occurrence.via ? ' (via git alias `' + occurrence.via + '`)' : '');
  const found =
    `AUTHOR_NAME=${g('GIT_AUTHOR_NAME')} AUTHOR_EMAIL=${g('GIT_AUTHOR_EMAIL')} ` +
    `COMMITTER_NAME=${g('GIT_COMMITTER_NAME')} COMMITTER_EMAIL=${g('GIT_COMMITTER_EMAIL')}`;
  return (
    '**Blocked: ' +
    verbTag +
    " identity does not match this project's recorded role table, or the " +
    'checkout itself carries a repository-local identity.** ' +
    'This project never sets `git config user.*` (a shared `.git/config` across every worktree, ' +
    '`.claude/field-notes.md` §7) — commit identity comes ONLY from `GIT_AUTHOR_NAME`/' +
    '`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL`, exported (or prefixed) inline ' +
    'in the SAME command string as this ' +
    verbTag +
    ' (every git verb that can create a commit is covered, not only `git commit`), set to the exact username/email pair ' +
    'recorded for your role in `.claude/project_params.md` §7. A spoiled attribution, once pushed, ' +
    'is repairable only by a force-push the release checklist does not itself authorize. ' +
    'Problem(s): ' +
    problems.join('; ') +
    '. Found: ' +
    found +
    '. Remedy: if a `user.name`/`user.email` problem is listed above, run `git config --unset ' +
    'user.name` and/or `git config --unset user.email` yourself in this checkout — this hook never ' +
    'clears it for you, since doing so would mutate your machine state unasked; then retry with all ' +
    'four `GIT_AUTHOR_*`/`GIT_COMMITTER_*` vars set to a matching row from §7.' +
    (occurrence.shell === 'powershell' ? PS_IDENTITY_HINT : '') +
    (occurrence.inHeredoc ? HEREDOC_NOTE : '')
  );
}

// Set by main() once the payload is a PowerShell call, so the last-resort catch below denies.
let onPowerShellPath = false;

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const toolName = input && input.tool_name;
  const isPs = typeof toolName === 'string' && toolName.toLowerCase() === 'powershell';
  if (toolName !== 'Bash' && !isPs) return allow();
  onPowerShellPath = isPs;

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  let psGuard = null;
  if (isPs) {
    psGuard = loadPowershellGuard();
    if (!psGuard) return deny(PS_LOAD_FAILURE_MESSAGE, 'powershell-module-load-failure', input);
  }

  // Module load failure fails OPEN here — see the header comment, "Module
  // load failure", for why this differs from commit-message-guard.cjs's own
  // narrower fail-CLOSED leg for the identical case. (The PowerShell path
  // needs the Bash modules only for a git alias or a nested `bash -c` string;
  // a failure there is caught below and denied.)
  if (!isPs && (!shellTokenize || !commandResolve)) return allow();

  const cwdInput =
    (typeof input.cwd === 'string' && input.cwd !== '' && input.cwd) ||
    process.env.CLAUDE_PROJECT_DIR ||
    process.cwd();
  aliasContext.cwd = toNativePath(cwdInput);

  const occurrences = [];
  const recursionFlags = { truncated: false };
  if (isPs) {
    let psVerdict;
    try {
      psVerdict = collectPowerShellOccurrences(psGuard, command, occurrences, recursionFlags);
    } catch {
      // The PowerShell failure direction is deny, never the outer catch's allow.
      psVerdict = { unanalysable: 'internal error' };
    }
    if (psVerdict !== null) {
      return deny(
        psGuard.unanalysableMessage('commit-identity-guard', 'a commit-creating `git` command and the identity it runs under', psVerdict.unanalysable),
        'powershell-unanalysable',
        input,
      );
    }
  } else {
    try {
      // TOOL-CRED-9: the bodies of the exempt heredoc shapes are cut out here, once, on the raw text.
      collectGitCommitOccurrences(shellTokenize.stripExemptHeredocBodies(command), 0, occurrences, recursionFlags);
    } catch {
      return allow();
    }
  }

  // Fail CLOSED, not open: a `-c`/`eval` string or a substitution
  // body was left uninspected because it nests deeper than
  // MAX_RECURSION_DEPTH — this hook can no longer rule out an unverifiable
  // identity hiding in there, so it denies BEFORE the "no occurrences
  // found" shortcut immediately below, regardless of what (if anything)
  // was actually found elsewhere in the command.
  if (recursionFlags.truncated) return deny(commandResolve.RECURSION_BOUND_DENY_MESSAGE, 'recursion-bound', input);

  if (occurrences.length === 0) return allow();

  // WIDENED LEG (header comment, "WIDENING") — deliberately evaluated BEFORE
  // (and independently of) the identity-table load below: it fires purely
  // off the checkout's own repository-local `git config`, so a missing or
  // unparsable `.claude/project_params.md`/§7 — the existing fail-open
  // condition for the author/committer-vs-table leg — never suppresses it.
  const localConfigProblems = localConfigIdentityProblems(toNativePath(cwdInput));
  const localConfigProblemStrings = localConfigProblems.map(
    (p) => `checkout-local git config carries ${p.key}=${p.value}`,
  );

  const table = loadIdentityTable(cwdInput);
  const tableUsable = table.length > 0; // data-source failure — see header comment; scoped to THIS leg only

  for (const occ of occurrences) {
    const problems = [...localConfigProblemStrings];

    if (!tableUsable) {
      if (problems.length > 0) return deny(denyMessage(problems, occ), 'identity-mismatch', input);
      continue;
    }

    const authorName = occ.env.get('GIT_AUTHOR_NAME');
    const authorEmail = occ.env.get('GIT_AUTHOR_EMAIL');
    if (!authorName || !authorEmail) {
      problems.push('GIT_AUTHOR_NAME/GIT_AUTHOR_EMAIL not both set inline');
    } else if (!pairIsValid(table, authorName, authorEmail)) {
      problems.push(`author ${authorName} <${authorEmail}> does not match any recorded role identity`);
    }

    const committerName = occ.env.get('GIT_COMMITTER_NAME');
    const committerEmail = occ.env.get('GIT_COMMITTER_EMAIL');
    if (!committerName || !committerEmail) {
      problems.push('GIT_COMMITTER_NAME/GIT_COMMITTER_EMAIL not both set inline');
    } else if (!pairIsValid(table, committerName, committerEmail)) {
      problems.push(`committer ${committerName} <${committerEmail}> does not match any recorded role identity`);
    }

    if (problems.length > 0) return deny(denyMessage(problems, occ), 'identity-mismatch', input);
  }

  return allow();
}

// The PowerShell path fails CLOSED (#903): an unexpected error there is a deny. Also the handler for an error in the
// guard's re-run under the master tokenizer reading (shell-tokenize.cjs, "TWO READINGS"), so that error ends as it does on master.
function denyOnPowerShellError() {
  if (onPowerShellPath) {
    deny(
      '**Blocked: this PowerShell command could not be checked (internal error in commit-identity-guard).** ' +
        'Rephrase it as a plain command with literal arguments, or use the Bash tool.',
      'powershell-unanalysable',
    );
  }
}

try {
  main();
} catch {
  denyOnPowerShellError();
  // Fail-open on any other unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every `git commit`.
  allow();
}

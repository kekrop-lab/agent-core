#!/usr/bin/env node
// VENDORED from agent-core@v2.52.0 — do not edit here; open a task in agent-core
/*
 * git-bans-guard — a PreToolUse hook on the Bash and PowerShell tools (Task
 * #381; PowerShell since #903, see "POWERSHELL CALLS" below). Denies
 * four `git` invocation shapes that were, before this Task, forbidden ONLY
 * in prose (every role's own agent-def, `.claude/field-notes.md` §7,
 * `manifesto.md` §7) with no mechanism behind any of them — a search of
 * `tooling/hooks/*.cjs` for `push`/`set-url`/`no-verify` before this Task
 * turned up exactly one hit, `version-check.cjs`'s own unrelated
 * `git ls-remote`. Sibling hooks already covered `git commit`'s message
 * (`commit-message-guard.cjs`) and its author/committer identity
 * (`commit-identity-guard.cjs`) — neither of them, and no other guard, ever
 * looked at `git remote`, a credential on a `git` command line, or a
 * force-push/`--no-verify` shape at all.
 *
 * WHY A NEW SIBLING FILE, NOT A MERGE INTO AN EXISTING GUARD (Task #381's
 * own first "scope of work" item — Architect decision, recorded here per
 * that item's own instruction). Every prior leg of this hook class landed
 * as its own file (`commit-message-guard.cjs`, `commit-identity-guard.cjs`), never folded into a neighbour, and this
 * guard's own subject keeps that precedent rather than breaking it:
 *   - NOT a shared-checkout isolation hook (one existed, was withdrawn at
 *     #465 and removed at #803) — its property was the shared checkout's own
 *     BRANCH STATE (which ref is checked out, whether it was force-moved),
 *     scoped to a DISPATCHED EXECUTION ROLE only. This guard's
 *     four legs are about the NETWORK (a leaked credential, a repointed
 *     remote) and about BYPASSING THIS PROJECT'S OWN GATES (a force-push,
 *     `--no-verify`) — an entirely different property, and one that binds
 *     EVERY session, the Architect's own included (`manifesto.md` §7 names
 *     no role carve-out for either ban). Task #381's own boundary line is
 *     explicit: do not widen the branch-state hook's verb set — that guard
 *     is about branch state, this one is about the network and about
 *     bypassing gates.
 *   - NOT `commit-identity-guard.cjs` — that hook's property is WHO authored
 *     a commit (an attribution defect, repairable only by a force-push the
 *     release checklist does not itself authorize). This guard's properties
 *     are a live secret landing in the process list/transcript, and a
 *     mutation reaching the remote/bypassing a hook outright — a materially
 *     different consequence (an active leak or an active bypass, not a
 *     wrong name in history), and `depends-on: #381 -> #379` was set for a
 *     PARALLEL-DISPATCH collision reason only (both Tasks touch the same
 *     `tooling/hooks/` family and could plausibly have landed in the same
 *     file), not because the two properties are actually one guard's job.
 *   - `depends-on: #379` (this Task's own dependency) is satisfied — #379
 *     landed as `commit-identity-guard.cjs`'s own "WIDENING" leg (the
 *     checkout-local `git config user.name`/`user.email` check), a SEPARATE
 *     file from this one. That confirms the split this header argues for:
 *     #379's own property (attribution) stayed inside `commit-identity-
 *     guard.cjs`; this Task's four properties (network + gate-bypass) get
 *     their own file instead of being folded into that one, or into
 *     a branch-state hook, on the strength of the same "different
 *     property, different file" precedent.
 *
 * THE FOUR LEGS (Task #381's own "scope of work" item 2) — every one of
 * them a git INVOCATION shape, matched the way the removed branch-state hook
 * matched its own `checkout`/`switch`/`stash`/`reset`/`branch -f`: resolve the segment's command via `command-resolve.cjs`,
 * confirm the resolved command word is `git`, then inspect its own argv.
 * UNLIKE that branch-state hook, this guard fires for EVERY
 * session, not only a dispatched execution role — see "NOT a shared-checkout
 * isolation hook" above for why that scoping does not apply here.
 *
 *   1. `git remote set-url` — denied UNCONDITIONALLY, no escape at all
 *      (there is no legitimate reason to ever run it in a shared checkout).
 *      Every worktree of this repository shares ONE `.git/config`
 *      (`.claude/field-notes.md` §7) — rewriting a remote URL here silently
 *      repoints every OTHER checkout's own pushes onto whatever credential
 *      this command names, the same shared-`.git/config` hazard #379 closed
 *      for `git config user.*`, but with a worse consequence (a repointed
 *      push credential, not a misattributed commit). WIDENED at rework
 *      round 1 (Reviewer Minor finding, folded into this Task by the
 *      Architect's own decision): `git config remote.<name>.url <value>`
 *      and `git config --replace-all remote.<name>.url <value>` (and the
 *      identical `remote.<name>.pushurl` spelling) reach the exact same end
 *      state through a different subcommand shape (`config`, not `remote
 *      set-url`) and are now denied the same way — see leg 1's own
 *      implementation, `checkGitInvocation()`'s `subcommand === 'config'`
 *      branch, and "Known, accepted gaps" below for the exact boundary of
 *      what this widening does and does not cover.
 *   2. A credential-shaped argument (`://<something>:<something>@`) ANYWHERE
 *      on a resolved `git` invocation's own argv — matched by REGEX SHAPE
 *      ONLY (`CREDENTIAL_SHAPE_RE` below), never by reading a real PAT or
 *      comparing against one (Task #381's own instruction: "the guard must
 *      not read a PAT in order to recognize one"). Deliberately NOT scoped
 *      to `git push`, or to any particular flag name (`-c
 *      remote.<name>.pushurl=`/`-c remote.<name>.url=` specifically): a
 *      single shape check over the WHOLE argv catches the bare-URL form
 *      (`git push http://user:token@host/x.git branch`) and the `-c`-value
 *      form (the value is just another argv token by the time this guard
 *      sees it) with no need to separately name every `-c` key that could
 *      carry one — the flag NAME is not the hazard, the embedded credential
 *      is. Denied UNCONDITIONALLY — see `.claude/field-notes.md` §7's own
 *      "never put the token on the `git push` command line, in ANY form"
 *      and its documented reason (session transcript + machine process
 *      list) for why there is no permission that makes this legitimate; the
 *      sanctioned route is the plain `git push <role> HEAD:<branch>` to a
 *      role remote that same section documents (Task #1042), whose
 *      credential routing is repository configuration and never puts a
 *      credential shape on argv at all (verified below never to trip this
 *      guard — see "tests/git-bans-guard.test.sh").
 *   3. `git push --force` / `-f` / `--force-with-lease[=...]`, OR a
 *      force-moving `+<refspec>` positional (e.g. `git push origin
 *      +HEAD:branch`) — Task #381 asked this guard to decide explicitly
 *      whether the `+<refspec>` form is covered, rather than leave it
 *      silently uncovered: it IS covered here, matched the same way as the
 *      flag forms (any push argv token starting with `+`) — real git has no
 *      OTHER meaning for a leading `+` on a push refspec, so this costs no
 *      known false-allow.
 *   4. `--no-verify` on `git commit` OR `git push`, PLUS `git commit`'s own
 *      `-n` alias — NEVER `git push -n`, which is `--dry-run`, an entirely
 *      different and harmless flag (`git-push(1)`; `git-commit(1)`'s own
 *      `-n` is documented as `--no-verify` directly). `NO_VERIFY_FLAGS`
 *      below deliberately keys this per-subcommand rather than sharing one
 *      flag set between `commit` and `push`, specifically so this
 *      distinction cannot be lost to a later "simplification".
 *
 * LEGS 3 AND 4 ARE THE TASK'S ACTUAL DECISION, NOT A DETAIL (Task #381's
 * own "scope of work" item 3 — read before touching this guard again). Both
 * are legitimate WITH THE USER'S EXPLICIT PERMISSION (`manifesto.md` §7)
 * — but a `PreToolUse` hook runs BEFORE the user has said anything in this
 * turn, so it cannot see that permission at all, ever, structurally, not as
 * a bug to fix. The Architect's recorded decision: **refuse UNCONDITIONALLY,
 * every time, with no exception this hook can distinguish** — never attempt
 * to detect consent from surrounding chat text, an environment variable, a
 * marker token in the command string, or any other signal
 * (`manifesto.md` §3's Zero Hallucination Policy names exactly this class of
 * invented permission-detection and forbids it). The refusal message for
 * both legs states the ACTUAL legitimate route explicitly, so a blocked
 * agent does not go hunting for a bypass: the user's own permission is
 * exercised as a SEPARATE ACTION, OUTSIDE this session's Bash tool
 * entirely — the user runs the force-push / hook-bypassing command
 * themselves, in their own terminal, where no `PreToolUse` hook of this
 * harness ever intercepts it. The blocked agent's own job is to stop and
 * ask, never to retry with a workaround inside this same session.
 *
 * FIFTH LEG (#1232) — a command that terminates processes by name or image
 * instead of by PID (`taskkill /IM`, `pkill`, `killall`, `Stop-Process
 * -Name`, a kill fed by `pgrep`/`pidof`, ...), denied unconditionally in a
 * Bash and a PowerShell call. A leg of this guard rather than a new hook
 * because every hook process costs a Node start on every call while a leg
 * costs matching time only; the property differs from legs 1-4 (host safety,
 * not git), but the command resolution it needs is exactly this guard's.
 * The rules live in `./kill-by-name-rules.cjs` (header there: forms, gaps,
 * measurement). Failure directions are this guard's own: Bash allows a
 * payload or tokenizer it cannot use, PowerShell denies a command it cannot
 * analyse and a missing rules module.
 *
 * Reused, never restated: `./shell-tokenize.cjs` (tokenizer, segments,
 * substitution bodies, here-doc bodies) and `./command-resolve.cjs`
 * (env/wrapper/`sh -c`/`eval`/subshell resolution) — the SAME shared parse
 * every sibling in this family already consumes, never a bespoke regex over
 * the raw command string. `require()`d the same defensive way as every
 * sibling: inside a try/catch that fails open if either module is missing or
 * throws at load time.
 *
 * COVERAGE, STATED EXACTLY (Reviewer Blocker finding, rework round 1 —
 * this paragraph replaces an earlier, overstated claim): `evaluateCommandString()`
 * recurses into every segment, into every `$(...)`/backtick substitution
 * body (`shellTokenize.collectSubstitutions()`), into a `sh -c`/`bash -c`/
 * `eval` wrapper's own operand string, AND — closing the actual gap this
 * finding measured — into every here-doc body `shellTokenize.collectHeredocs()`
 * surfaces, quoted or unquoted delimiter alike. Before this round, a plain
 * `sh <<'EOF'` / `bash <<EOF` (stdin-fed, no `-c` at all) was a full,
 * untested bypass of ALL FOUR legs at once — `checkSegment()` saw only the
 * bare `sh`/`bash` segment with no `-c` to resolve, so the here-doc body
 * was never inspected. Verified empirically against the real hook before
 * the fix (both quoted- and unquoted-delimiter forms let `git push --force`
 * and `git commit --no-verify` through); regression-locked in
 * `tests/git-bans-guard.test.sh`. What remains genuinely UNCOVERED, stated
 * so this claim cannot overstate again: a script piped into a shell's own
 * stdin from anywhere OTHER than a here-doc (`echo '...' | sh`, `sh <
 * file.sh`) — neither is a here-doc, `command-resolve.cjs` resolves neither
 * as a `-c` operand, and this Task's own scope never asked for a general
 * stdin-content tracer.
 *
 * Segment/recursion shape — modeled directly on the removed branch-state
 * hook's own `checkSegment()`/`evaluateCommandString()` pair (same
 * task: "recognize a `git <verb>`-shaped invocation, wrapped or not, and
 * return a deny message or `null`"), NOT `commit-identity-guard.cjs`'s own
 * exported-`Map` recursion: none of this guard's four legs needs to track
 * an env-var VALUE across segments the way that hook's identity vars do —
 * every fact this guard checks (a credential shape, a flag, a subcommand
 * name) lives directly in the resolved argv `command-resolve.cjs` already
 * hands back, so the simpler pair-of-functions shape is the right fit, not
 * an unnecessary divergence from the sibling nearer in subject.
 *
 * Module load failure (`shell-tokenize.cjs`/`command-resolve.cjs` missing)
 * — fails OPEN, this project's own established DEFAULT for every hook in
 * this family (`glab-identity.cjs`, `bash-host-guard.cjs`,
 * `commit-identity-guard.cjs`) EXCEPT `commit-message-guard.cjs`'s own
 * narrower fail-CLOSED leg, which was earned at #276 rework r2 by a LIVE
 * Reviewer measurement specific to that hook (a deleted `command-
 * resolve.cjs` silently disabled its whole closing-keyword check). No
 * equivalent measurement exists yet for this guard; a guard that can itself
 * block every `git` invocation in a session over its own missing dependency
 * is worse than the class of defect it exists to reduce. Revisit this
 * choice specifically if a future rework round measures a live bypass
 * through it, the same way #276 rework r2 did for its own sibling.
 *
 * Known, accepted gaps (documented, not silently uncovered):
 *   - Bundled short flags (`-fn`, `-an`, ...) are NOT recognized — only the
 *     exact tokens `-f`/`-n` and the exact/prefixed long forms are matched.
 *     Same bounded precedent `commit-message-guard.cjs` already established
 *     for its own one bundled form (`-am`, and ONLY that one, per that
 *     hook's own header comment) — a combined-short-flag parser for every
 *     git flag this guard cares about is not worth the complexity for a
 *     shape real usage in this project's own agent-defs never produces.
 *   - Global git options this guard does not recognize as such (anything
 *     `-`-prefixed that is not `-C`/`-c`/`--work-tree`/`--git-dir`/a
 *     self-contained `--foo=bar` token) are skipped one token at a time,
 *     the SAME best-effort direction the removed branch-state hook took for
 *     the identical shape of gap.
 *   - `git config [--replace-all] remote.<name>.url <value>` and the
 *     `remote.<name>.pushurl` spelling ARE covered as of rework round 1
 *     (Reviewer Minor finding, folded in by the Architect) — see leg 1
 *     above. The boundary of that widening, stated exactly so it cannot be
 *     mistaken for a general `git config` gate: ONLY a SET/replace of one of
 *     those two keys is matched (a key token immediately followed by a
 *     non-flag value token, `findRemoteUrlConfigSet()` below) — a READ
 *     (`git config remote.origin.url` with no value, `git config --get
 *     remote.origin.url`) is not a mutation and stays allowed; `git config
 *     --unset remote.<name>.url` REMOVES the key rather than repointing it
 *     to an attacker-controlled value — a different consequence, not named
 *     by this Task's own scope, so it stays unmatched; a `git config` flag
 *     that itself takes a value ahead of the key (e.g. `--file <path>`) can
 *     be misread as the key/value pair — the same best-effort "skip one
 *     flag token at a time" gap already accepted immediately above for
 *     `skipGlobalOptions()`; and any OTHER `git config` key (e.g.
 *     `core.autocrlf`) is untouched — this widening is scoped to exactly
 *     the two remote-URL keys named above, never a blanket `git config`
 *     write gate.
 *   - Case shape (rework round 2, Reviewer Critical finding, now FIXED —
 *     recorded here so the fix's own boundary is explicit rather than
 *     re-discovered): `REMOTE_URL_CONFIG_KEY_RE` is now case-INSENSITIVE, so
 *     `remote.origin.URL`, `Remote.origin.url` and `remote.origin.PushUrl`
 *     are all matched the same as the lowercase form — mirroring real git,
 *     which treats a config SECTION (`remote`) and VARIABLE (`url`/
 *     `pushurl`) as case-insensitive while the SUBSECTION (the remote's own
 *     name) stays case-sensitive; `[^.]+` was already case-blind for the
 *     subsection, so the `i` flag changes nothing there. No residual
 *     case-shape gap is known to remain in this leg after the fix. An
 *     `=`-joined single-token form (`git config remote.origin.url=<value>`)
 *     was checked and ruled OUT (rework round 2, Reviewer) — real git itself
 *     rejects that shape as an invalid key, so it needs no guard of its own.
 *
 * POWERSHELL CALLS (#903) — a payload whose `tool_name` is `PowerShell` is
 * split by the shared PowerShell tokenizer (`./powershell-tokenize.cjs`, reached
 * through `./powershell-guard.cjs` and loaded only for such a payload) and every
 * command it resolves to `git` — plain, `& git`, `Start-Process git`, `git.exe`
 * — goes through the same four legs as a Bash `git`, with the same refusals; a
 * `bash -c` string it hands back goes through the Bash pipeline above. **The
 * failure direction differs on purpose: a PowerShell command the tokenizer
 * cannot analyse, a missing shared module and any error on this path are
 * DENIED**, where the Bash path fails open (PowerShell reaches a command through
 * variables, aliases and `Invoke-Expression`, so an unreadable command is
 * exactly where a banned one can sit).
 *
 * Fails OPEN on (Bash path): unparsable stdin JSON, a missing/absent
 * `tool_input.command`, and any exception anywhere in this guard's own
 * matching logic — the same discipline every sibling in this hook family
 * already applies.
 */

'use strict';

const fs = require('fs');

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

// The kill-by-name leg's matching rules (#1232, see the header, "FIFTH LEG").
// Missing: the Bash path allows (this family's default), the PowerShell path
// denies (`mainPowerShell` below).
let killRules;
try {
  killRules = require('./kill-by-name-rules.cjs');
} catch {
  killRules = null;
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
      ruleHitJournal.record({ source: 'git-bans-guard', rule: 'git-bans-guard:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the verdict
  }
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

// Leg 2 — shape-only credential detector (header comment, item 2): a
// scheme, `://`, a non-empty userinfo, a `:`, a non-empty secret, then `@` —
// none of it ever compared against a real PAT.
const CREDENTIAL_SHAPE_RE = /:\/\/[^/\s@]+:[^/\s@]+@/;

// Leg 1 widening (rework round 1) — the two `git config` keys that reach
// the same shared `.git/config` state `git remote set-url` writes to.
// CASE-INSENSITIVE (rework round 2, Reviewer Critical finding): real git
// config treats the SECTION (`remote`) and the VARIABLE (`url`/`pushurl`)
// as case-INSENSITIVE — only the subsection (the remote's own name,
// `[^.]+` here) is case-sensitive — so `remote.origin.URL`,
// `Remote.origin.url` and `remote.origin.PushUrl` all name the exact same
// key real git reads/writes, and a case-sensitive match here was a full
// bypass of this leg by capitalizing one letter (verified empirically: `git
// config remote.origin.URL <value>` succeeds against real git, and a
// lowercase `--get remote.origin.url` reads back that same value). The `i`
// flag also loosens the subsection match — but `[^.]+` was already a
// case-blind wildcard there, so this costs nothing and widens only in the
// safe (deny-more) direction this file's own header already leans toward.
const REMOTE_URL_CONFIG_KEY_RE = /^remote\.[^.]+\.(url|pushurl)$/i;

// git commit's own `-n` IS `--no-verify` (git-commit(1)); git push's own
// `-n` is `--dry-run` instead, an entirely different and harmless flag — see
// header comment, leg 4, for why these two sets are deliberately NOT shared.
const NO_VERIFY_FLAGS = {
  commit: new Set(['--no-verify', '-n']),
  push: new Set(['--no-verify']),
};

/**
 * Resolves the index, among `gitArgs` (the tokens AFTER the resolved
 * command word `git` itself), past git's own GLOBAL options up to the first
 * subcommand candidate. Mirrors the removed branch-state hook's
 * global-option skip (same documented,
 * accepted gap for an unrecognized global-flag shape).
 */
function skipGlobalOptions(gitArgs) {
  let i = 0;
  while (i < gitArgs.length) {
    const t = gitArgs[i];
    if (t === '-C' || t === '-c' || t === '--work-tree' || t === '--git-dir') {
      i += 2; // these take a separate value token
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
  return i;
}

// Returns the ARGUMENT POSITION (0-based, into `gitArgs` — the argv AFTER
// the resolved `git` command word) of the first credential-shaped token, or
// -1 if none matches. Deliberately returns an INDEX, never the token itself
// (#381 rework round 1, Reviewer Blocker finding): the deny message below
// must name where the match was found without ever reproducing the matched
// value — see that call site's own comment for why.
function findCredentialTokenIndex(gitArgs) {
  for (let i = 0; i < gitArgs.length; i++) {
    if (CREDENTIAL_SHAPE_RE.test(gitArgs[i])) return i;
  }
  return -1;
}

function hasAnyFlag(subArgs, flagSet) {
  return subArgs.some((a) => flagSet.has(a));
}

/**
 * Leg 1 widening (rework round 1, "Known, accepted gaps" above for the
 * exact boundary) — returns the matched key (`remote.<name>.url` or
 * `remote.<name>.pushurl`) when `subArgs` (a `git config`'s own argv, AFTER
 * the `config` subcommand word) is SETTING one of those two keys — i.e. the
 * key token is immediately followed by a non-flag VALUE token. Returns
 * `null` for a READ (no value follows, e.g. `git config remote.origin.url`
 * or `git config --get remote.origin.url`) and for any OTHER key entirely
 * (e.g. `core.autocrlf`) — this never widens into a blanket `git config`
 * write gate, only these two remote-URL keys. Skips leading flag tokens
 * (`--replace-all`, `--global`, ...) the same best-effort, one-token-at-a-
 * time direction `skipGlobalOptions()` above already uses; a flag that
 * itself consumes a separate value token ahead of the key (e.g. `--file
 * <path>`) is a documented, accepted gap of that same shape.
 */
function findRemoteUrlConfigSet(subArgs) {
  for (let i = 0; i < subArgs.length; i++) {
    const t = subArgs[i];
    if (t.startsWith('-')) continue; // a flag — skip past it, keep scanning for the key
    if (!REMOTE_URL_CONFIG_KEY_RE.test(t)) return null; // first non-flag token is some OTHER key
    const value = subArgs[i + 1];
    if (value !== undefined && !value.startsWith('-')) return t; // a value follows — this SETS the key
    return null; // no value (or only another flag) follows — a READ, not a set
  }
  return null;
}

/** Leg 3 (header comment) — force flags plus a force-moving `+<refspec>`. */
function hasForcePush(subArgs) {
  return subArgs.some(
    (a) =>
      a === '-f' ||
      a === '--force' ||
      a === '--force-with-lease' ||
      a.startsWith('--force-with-lease=') ||
      a.startsWith('+'),
  );
}

/**
 * Checks one resolved `git <gitArgs...>` invocation (`gitArgs` = argv AFTER
 * the resolved command word `git` — global options, subcommand, and the
 * subcommand's own args, all still present) against the four bans (header
 * comment, "THE FOUR LEGS"). Returns a deny-reason string, or `null` when
 * none of the four fires. The credential-shape check runs FIRST and over
 * EVERY token regardless of subcommand — it is the cheapest, most universal
 * check, and independent of which subcommand is actually being invoked.
 */
// The leg that produced the verdict the evaluator is about to return — set at
// the moment a message is built (`tag`), read by main() when it denies. A
// deny verdict propagates straight up the recursion, so the last tag set is
// the one for the verdict actually returned.
let lastLeg = null;
function tag(leg, message) {
  lastLeg = leg;
  return message;
}

function checkGitInvocation(gitArgs) {
  const credIndex = findCredentialTokenIndex(gitArgs);
  if (credIndex !== -1) {
    // Deliberately NEVER interpolate the matched token (or any substring of
    // it) into this message (#381 rework round 1, Reviewer Blocker
    // finding): doing so would reproduce the very secret this leg exists to
    // keep out of the session transcript, in the SAME transcript, the
    // instant the leg fires — defeating its own stated purpose. Only the
    // 0-based argument POSITION is named, never the value.
    return tag('credential-arg',
      '**Blocked: a credential-shaped argument (`://<user>:<secret>@`) on a `git` command line ' +
      '(argument position ' + credIndex + ' after the resolved `git` command word).** Matched by ' +
      'SHAPE alone, never by reading or comparing against a real secret — and the matched VALUE is ' +
      'never reproduced in this message, deliberately, so a blocked command never re-leaks the ' +
      'secret it is blocking into this same transcript. This form puts a live token in this ' +
      'session\'s own transcript AND in the machine\'s process list, where any other process on the ' +
      'host can read it (`.claude/field-notes.md` §7). There is no permission that makes this ' +
      'legitimate — push to your role remote instead: `git push <role> HEAD:<branch>` — its credential ' +
      'routing is repository configuration (written once per clone by ' +
      '`sh .claude/tooling/provision-push-remotes.sh`), so no credential is ever passed on a ' +
      'command line at all.'
    );
  }

  const subIdx = skipGlobalOptions(gitArgs);
  const subcommand = gitArgs[subIdx];
  if (subcommand === undefined) return null;
  const subArgs = gitArgs.slice(subIdx + 1);

  if (subcommand === 'remote' && subArgs[0] === 'set-url') {
    return tag('remote-set-url',
      '**Blocked: `git remote set-url` is never run against this shared checkout.** Every worktree ' +
      'of this repository shares ONE `.git/config` (`.claude/field-notes.md` §7) — rewriting a remote ' +
      'URL here silently repoints every OTHER checkout\'s own pushes onto whatever credential this ' +
      'command names. There is no permission that makes this legitimate; a push goes to your role ' +
      'remote (`git push <role> HEAD:<branch>`, provisioned once per clone by ' +
      '`sh .claude/tooling/provision-push-remotes.sh`, `.claude/field-notes.md` §7) — never by ' +
      'rewriting a remote itself.'
    );
  }

  if (subcommand === 'config') {
    const key = findRemoteUrlConfigSet(subArgs);
    if (key !== null) {
      return tag('config-remote-url',
        '**Blocked: `git config ' + key + ' <value>` reaches the same shared `.git/config` state ' +
        '`git remote set-url` writes to — a different subcommand spelling, the identical ' +
        'consequence.** Every worktree of this repository shares ONE `.git/config` ' +
        '(`.claude/field-notes.md` §7) — setting `' + key + '` here silently repoints every OTHER ' +
        'checkout\'s own pushes onto whatever value this command names. There is no permission that ' +
        'makes this legitimate; a push goes to your role remote (a push to any other remote is ' +
        'refused by `push-credential-guard.cjs`, whose refusal prints the exact command; the ' +
        'remotes are provisioned once per clone by `sh .claude/tooling/provision-push-remotes.sh`) ' +
        '— never by rewriting a remote itself.'
      );
    }
  }

  if (subcommand === 'commit' && hasAnyFlag(subArgs, NO_VERIFY_FLAGS.commit)) {
    return tag('no-verify', noVerifyDenyMessage('commit', true));
  }

  if (subcommand === 'push') {
    if (hasAnyFlag(subArgs, NO_VERIFY_FLAGS.push)) return tag('no-verify', noVerifyDenyMessage('push', false));
    if (hasForcePush(subArgs)) {
      return tag('force-push',
        '**Blocked: a force-push shape on `git push`** (`-f`/`--force`/`--force-with-lease`, or a ' +
        'force-moving `+<refspec>`). `manifesto.md` §7 forbids this without the user\'s EXPLICIT ' +
        'permission — and this hook runs BEFORE the user has said anything in this turn, so it cannot ' +
        'see that permission at all; it never guesses consent from surrounding text, an environment ' +
        'variable, or a marker in the command itself (`manifesto.md` §3). If the user has genuinely ' +
        'authorized a force-push, that permission is exercised as a SEPARATE action, OUTSIDE this ' +
        'session\'s Bash tool entirely — the user runs the force-push themselves, in their own ' +
        'terminal. Stop here and ask; do not retry with a workaround.'
      );
    }
  }

  return null;
}

function noVerifyDenyMessage(subcommand, dashNAlso) {
  const flags = dashNAlso ? '`--no-verify`/`-n`' : '`--no-verify`';
  return (
    '**Blocked: ' +
    flags +
    ' on `git ' +
    subcommand +
    '` bypasses this project\'s own commit/push hooks.** `manifesto.md` §7 forbids bypassing hooks ' +
    'without the user\'s EXPLICIT permission — and this hook runs BEFORE the user has said anything in ' +
    'this turn, so it cannot see that permission at all; it never guesses consent from surrounding ' +
    'text, an environment variable, or a marker in the command itself (`manifesto.md` §3). If the user ' +
    'has genuinely authorized bypassing hooks, that permission is exercised as a SEPARATE action, ' +
    'OUTSIDE this session\'s Bash tool entirely — the user runs the command themselves, in their own ' +
    'terminal. Stop here and ask; do not retry with a workaround.'
  );
}

/**
 * Evaluates one already-tokenized segment. Returns a deny message or
 * `null`. `depth` bounds the `sh -c`/`bash -c`/`eval` recursion, the same
 * shared bound (`commandResolve.MAX_RECURSION_DEPTH`) every sibling in this
 * family uses. Modeled directly on the removed branch-state hook's own
 * `checkSegment()` — see header comment, "Segment/recursion shape".
 */
function checkSegment(segment, depth) {
  const { command, args } = commandResolve.resolveCommand(segment);
  if (command === null) return null;
  const base = shellTokenize.commandBasename(command);

  if (base === 'git') {
    const verdict = checkGitInvocation(args);
    if (verdict !== null) return verdict;
  }

  if (commandResolve.SHELL_WRAPPERS.has(base)) {
    const cIdx = commandResolve.findShellDashC(args);
    if (cIdx !== -1 && cIdx + 1 < args.length) {
      // Fail CLOSED at the bound: see command-resolve.cjs's own
      // header, "Recursion bound — fail CLOSED, not open".
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = evaluateCommandString(args[cIdx + 1], depth + 1);
      if (nested !== null) return nested;
    }
  }

  if (commandResolve.EVAL_WRAPPERS.has(base)) {
    const evalString = commandResolve.evalOperandString(args);
    if (evalString !== null) {
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = evaluateCommandString(evalString, depth + 1);
      if (nested !== null) return nested;
    }
  }

  return null;
}

/** Evaluates one command-line string, top-level or a `-c`/`eval` recursion. */
function evaluateCommandString(commandText, depth) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);
  for (const segment of segments) {
    const verdict = checkSegment(segment, depth);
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
      const verdict = evaluateCommandString(body, depth + 1);
      if (verdict !== null) return verdict;
    }
    // Here-doc bodies (#381 rework round 1, Reviewer Blocker finding): a
    // `sh <<'EOF' ... EOF` / `bash <<EOF ... EOF` invocation feeds its
    // script from stdin, never via `-c`, so `checkSegment()`'s own
    // `-c`/`eval` recursion above never reaches it — recurse into every
    // here-doc body the same way, quoted or unquoted delimiter alike (both
    // shapes were a full bypass of all four legs before this fix).
    for (const heredoc of heredocs) {
      const verdict = evaluateCommandString(heredoc.body, depth + 1);
      if (verdict !== null) return verdict;
    }
  }
  return null;
}

// PowerShell calls (#903): the same four legs, on `git` as the PowerShell
// tokenizer resolves it (`git`, `& git`, `Start-Process git`, `git.exe`). The
// failure direction differs from the Bash path on purpose, as in
// gitlab-fence: a command the tokenizer cannot analyse, a missing shared
// module and any error on this path are DENIED, never allowed.
const PS_LOAD_FAILURE_MESSAGE =
  '**Blocked: this PowerShell command could not be checked.** `tooling/hooks/powershell-guard.cjs` or ' +
  '`tooling/hooks/kill-by-name-rules.cjs` (the shared support of git-bans-guard) failed to load, and a PowerShell call is refused when it ' +
  'cannot be analysed. Restore the file and retry, or use the Bash tool.';

function loadPowershellGuard() {
  try {
    return require('./powershell-guard.cjs');
  } catch {
    return null;
  }
}

/** Returns null (allow), a deny message, or `{ unanalysable: reason }`. */
function evaluatePowerShell(psGuard, commandText) {
  const analysis = psGuard.analyse(commandText);
  if (!analysis.ok) return { unanalysable: analysis.reason };
  for (const cmd of analysis.commands) {
    if (cmd.base !== 'git') continue;
    const verdict = checkGitInvocation(cmd.args);
    if (verdict !== null) return verdict;
  }
  // Leg 5: termination by process name or image, over the same commands and
  // the same nested `bash -c` strings.
  const killForm = killRules.evaluatePowerShell(analysis.commands, analysis.nested, analysis.assignments);
  if (killForm !== null) return tag('kill-by-name', killRules.denyMessage(killForm));
  // A `bash -c` string inside the PowerShell text: the Bash pipeline above.
  for (const nested of analysis.nested) {
    if (!shellTokenize || !commandResolve) return { unanalysable: 'a nested shell string and the Bash tokenizer is missing' };
    const verdict = evaluateCommandString(nested.command, 1);
    if (verdict !== null) return verdict;
  }
  return null;
}

function mainPowerShell(input, command) {
  const psGuard = loadPowershellGuard();
  if (!psGuard || !killRules) return deny(PS_LOAD_FAILURE_MESSAGE, 'powershell-module-load-failure', input);
  let verdict;
  try {
    verdict = evaluatePowerShell(psGuard, command);
  } catch {
    verdict = { unanalysable: 'internal error' };
  }
  if (verdict === null) return allow();
  if (typeof verdict === 'object') {
    return deny(
      psGuard.unanalysableMessage('git-bans-guard', 'a force-push, a hook-skipping flag, a remote repoint and a credential on a `git` command line, and the termination of processes by name', verdict.unanalysable),
      'powershell-unanalysable',
      input,
    );
  }
  const leg = verdict === (commandResolve && commandResolve.RECURSION_BOUND_DENY_MESSAGE) ? 'recursion-bound' : lastLeg;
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
  // default for this hook family; see header comment, "Module load
  // failure", for the full rationale and why this differs from
  // commit-message-guard.cjs's own narrower fail-CLOSED leg.
  if (!shellTokenize || !commandResolve) return allow();

  let verdict;
  try {
    verdict = evaluateCommandString(command, 0);
    // Leg 5 (kill by name), after the git legs: its evaluator never throws and
    // allows on a missing tokenizer.
    if (verdict === null && killRules) {
      const killForm = killRules.evaluateBash(command);
      if (killForm !== null) verdict = tag('kill-by-name', killRules.denyMessage(killForm));
    }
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

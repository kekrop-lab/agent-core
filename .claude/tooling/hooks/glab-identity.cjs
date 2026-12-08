#!/usr/bin/env node
// VENDORED from agent-core@v2.51.0 — do not edit here; open a task in agent-core
/*
 * glab-identity guard — a PreToolUse hook on the Bash and PowerShell tools
 * (PowerShell since #903, see "PowerShell calls" at `mainPowerShell()` below:
 * the token is a `$env:GITLAB_TOKEN = ...` statement earlier in the call, and
 * a PowerShell command the shared tokenizer cannot analyse is DENIED, where the
 * Bash path fails open). It denies a
 * `glab` invocation whose command string carries no inline `GITLAB_TOKEN`.
 * As of #283 no agent-def mandates a `glab` invocation at all (agents use
 * the MCP tools exclusively); this guard now enforces the discipline for
 * the human/CI escape hatch (`.claude/workflow.md` §9): export the token
 * inline, in the same shell invocation as the `glab` call, never fall
 * through to the ambient shared `glab` config. Without this guard a role
 * that forgets the inline export still succeeds — under the ambient
 * identity — and the misattribution is caught only after the fact, by
 * re-fetching and noticing the wrong author. Part of #90 / #89.
 *
 * This is a Node .cjs script, not a bash hook, for the same reason
 * session-hygiene.cjs / version-check.cjs are: `node` is already a hard
 * `tooling`-layer precondition (bootstrap.sh checks for it before writing
 * anything), and a bash hook would not run on a Windows consumer.
 *
 * Tokenizer — SHARED with bash-host-guard.cjs (#204; was two independently
 * maintained copies before it, and #203's here-doc defect is exactly the
 * kind of thing that drifting apart cost double to fix). Loaded from
 * `./shell-tokenize.cjs`, INSIDE a try/catch that fails open: if the module
 * is missing or throws at require time, this hook allows the call rather
 * than crashing — a guard that dies at load time would break every Bash
 * call in a consumer's session, strictly worse than the identity bug it
 * exists to prevent. See that module's own header for the full tokenizer
 * contract, including its here-doc awareness (closing #203: a prose line
 * inside a here-doc that merely BEGINS with `glab` is no longer misread as
 * a tokenless invocation of it).
 *
 * Matching contract — POSITION- AND ORDER-AWARE, not substring/naive-split
 * (Task #90 rework history, MR !99):
 *   - Round 1 replaced a whole-string `GITLAB_TOKEN=` regex (tricked by an
 *     unrelated `grep`/`echo` mentioning that text) and a naive
 *     `split(/\s+/)` (which let a quoted argument's contents, e.g.
 *     `-f "title=Some --version thing"`, leak a bare `--version` into the
 *     token-free exception list) with a quote-aware tokenizer plus
 *     position-based per-segment analysis.
 *   - Round 2 closed a third case of the same family: a
 *     `GITLAB_TOKEN=… glab …` PREFIX assignment is scoped to that one
 *     command only in real shell semantics — it does not carry over to a
 *     later `glab` call chained with `&&`/`;` — but round 1's check still
 *     answered "does the token appear ANYWHERE in the command string",
 *     which let `GITLAB_TOKEN=abc glab api projects/3 && glab api user`
 *     (the second call genuinely tokenless) through. The fix makes the
 *     scope of a token assignment first-class and ORDER-sensitive:
 *
 *       * `export GITLAB_TOKEN=…` as its OWN command sets it for the shell
 *         — it satisfies every SUBSEQUENT segment in the same command
 *         string, never a preceding one.
 *       * A `GITLAB_TOKEN=…` PREFIX on a segment (e.g.
 *         `GITLAB_TOKEN=… glab …`) satisfies ONLY that segment.
 *       * A bare `GITLAB_TOKEN=…` assignment with no command and no
 *         `export` keyword (a plain shell-local variable in real bash) is
 *         inert: it does not persist to later segments (bash does not
 *         export a plain assignment to child processes) and — having no
 *         command of its own — cannot scope to anything either.
 *       * Each `glab` segment that needs a token is satisfied by whichever
 *         of the first two applies, evaluated in the command's own
 *         left-to-right order; nothing else counts.
 *
 * The pipeline, in full (`tokenize()` / `groupSegments()` /
 * `commandBasename()` live in `shell-tokenize.cjs` now; only
 * `analyzeSegment()` and `main()` below are specific to this hook):
 *
 *   1. `tokenize()` walks the raw command character-by-character. `'...'`
 *      and `"..."` spans are consumed as a single opaque unit (quote
 *      syntax stripped, contents kept literally — a real shell's own
 *      quote-removal step, simplified) and can never contribute a
 *      separate token or a separate operator, however much whitespace or
 *      punctuation they contain. Only OUTSIDE a quote are `;`, `&&`,
 *      `||`, `|`, `&` and a newline recognized as command-separating
 *      operators. A `$(...)` or `` `...` `` command-substitution span is
 *      ALSO treated as one opaque unit regardless of quoting (matching
 *      nested parens / the closing backtick), rather than being split at
 *      `$(`/`)` — round 1 split there, which fragmented the mandated
 *      UNQUOTED substitution idiom actually used in this project's own
 *      history (`GITLAB_TOKEN=$(cat …) glab …`) into three segments and
 *      lost the leading-assignment token that made it work; treating the
 *      whole substitution as opaque data for OUTER word-splitting purposes
 *      keeps that idiom correct, WITHOUT going back to giving up on a
 *      `glab` call nested INSIDE a substitution — see "Substitution
 *      recursion" below (#316), which closes that half of the original
 *      trade this paragraph used to describe as accepted. A here-doc
 *      (`<<`/`<<-` and its body, #204) is opaque the same way, for the same
 *      OUTER reason, and is likewise recursed into as of #316 (see below).
 *   2. `groupSegments()` cuts the resulting token stream into "simple
 *      commands" at each operator boundary (the operator itself is
 *      discarded — which specific one joined two commands does not
 *      matter here, only that one ended and the next began).
 *   3. `analyzeSegment()` classifies ONE segment. A segment whose first
 *      token is literally `export` is — in real shell semantics — the
 *      `export` builtin's own argument list from end to end; none of its
 *      later words is a separate command invocation. Every other segment
 *      may carry a `NAME=value` PREFIX (zero or more, before the actual
 *      command word) that scopes to that command alone. Either way, the
 *      exception list (`--version`, `--help`/`-h`, `config get`) is
 *      decided by ARGUMENT POSITION (`args[0]`, and `args[1]` for
 *      `config get`), never list membership.
 *   4. `commandNeedsDenial()` (formerly the body of `main()` itself, #316)
 *      walks the segments of ONE command-line STRING in order, carrying one
 *      boolean (`exported`) forward: it starts false, flips to true the
 *      instant a standalone `export GITLAB_TOKEN=…` segment is seen, and —
 *      being carried strictly forward — never retroactively satisfies a
 *      `glab` call that already ran earlier in the SAME string. A `glab`
 *      segment is satisfied by ITS OWN prefix OR by `exported` being true
 *      at the point it is reached; nothing else. `main()` calls this once
 *      for the top-level command text.
 *
 * Substitution recursion (#316) — CLOSED, no longer an accepted gap:
 * `commandNeedsDenial()` recurses into every `$(...)`/backtick body
 * `shell-tokenize.cjs` surfaces at each level (that module's own header,
 * "Substitution surfacing"/"Here-doc bodies"), through the SAME function,
 * bounded by `MAX_RECURSION_DEPTH` (reused from `./command-resolve.cjs`,
 * the same shared constant `gitlab-fence.cjs`/`commit-message-guard.cjs`
 * already bound their OWN `-c`/`eval` recursion to, rather than a second,
 * independently-typed literal — falls back to a local `6` if that module
 * fails to load, same fail-open discipline every load in this hook family
 * already has). **This hook does NOT gain `sh -c`/`eval` unwrapping as
 * part of this Task** — it never had any (unlike `gitlab-fence.cjs`/
 * `commit-message-guard.cjs`), and closing the substitution gap does not
 * require it: a substitution written inside a DOUBLE-quoted `-c` argument
 * is still caught, because real POSIX expands `$(...)` inside double quotes
 * regardless of the outer wrapper, so this hook's own top-level scan
 * already sees it directly; only a substitution inside a SINGLE-quoted
 * `-c`/`eval` argument stays an (unchanged, pre-existing, still accepted)
 * gap, exactly like `sh -c "glab whoami"` itself already was before this
 * Task and stays after it. The `exported` boolean does NOT carry across a
 * recursion boundary into a substitution body — each recursive call starts
 * with `exported = false` — a deliberate simplification (real subshells DO
 * inherit an exported variable, but modeling that precisely was not needed
 * by any required case and would cost real complexity for no case this
 * hook's own oracle exercises); the ONLY consequence is a possible
 * over-cautious deny of a `glab` call inside a substitution whose token was
 * genuinely exported earlier in the outer string — the safe direction, not
 * a new false-allow.
 *
 * Here-doc body recursion (#397) — CLOSED, no longer an accepted gap:
 * `commandNeedsDenial()` below also recurses into every here-doc body
 * `shell-tokenize.cjs`'s `collectHeredocs()` surfaces at each level, through
 * the SAME function, combined with the substitution recursion under ONE
 * bound check — the exact class #388 already closed in `gitlab-fence.cjs`
 * (see that hook's own header, "Here-doc body recursion") and #381 closed
 * in `git-bans-guard.cjs` first: `sh <<EOF ... EOF`/`bash <<'EOF' ... EOF`
 * feeds its script from stdin, never via `-c`, so this hook's own lack of
 * `-c`/`eval` unwrapping would not have seen it either. A `glab` call with
 * no satisfying token sitting inside such a body reached the API unimpeded
 * before this Task. `exported` does NOT carry across this recursion
 * boundary either, same deliberate simplification as for a substitution
 * body (see "Substitution recursion" above).
 *
 * Deliberately still a heuristic, not a shell parser, and the following
 * are known, accepted gaps rather than oversights: no variable expansion,
 * no alias/function resolution, no `&`-backgrounding reordering (segments
 * are still read left-to-right as written); a `glab` call hidden inside a
 * script or file this hook cannot see (`bash foo.sh`), OR inside an
 * UNRESOLVED `sh -c`/`eval` wrapper (this hook does not unwrap either, see
 * "Substitution recursion" above), is invisible to it; the hook checks for
 * SYNTACTIC assignment presence and scope only — it cannot and does not
 * verify the exported value is a real/valid credential. (Here-docs, and a
 * `$(...)`/backtick command substitution, are no longer on this list — #204
 * and #316 closed those gaps respectively; see shell-tokenize.cjs's
 * header.)
 *
 * Fail-open by design, on every unexpected path: malformed/unreadable
 * stdin, an exception anywhere in the matching logic, or the shared
 * tokenizer module failing to load. A guard that can itself break every
 * Bash call in a session is worse than the identity bug it exists to
 * prevent.
 */

'use strict';

const fs = require('fs');

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

// #316 — required ONLY to reuse the shared MAX_RECURSION_DEPTH constant
// gitlab-fence.cjs/commit-message-guard.cjs already bind their own `-c`/
// `eval` recursion to, so a THIRD independently-typed `= 6` literal is not
// introduced (this project's own established lesson: two independently-typed
// copies of this exact constant were themselves treated as a defect worth
// unifying, see command-resolve.cjs's own header). This hook does NOT use
// command-resolve.cjs for anything else — no wrapper/env/eval resolution is
// added here, see the header comment's own "Substitution recursion" note for
// why that stays out of this Task's scope. Falls back to a local literal on
// load failure, same fail-open discipline as shellTokenize above.
let commandResolve;
try {
  commandResolve = require('./command-resolve.cjs');
} catch {
  commandResolve = null;
}
const MAX_RECURSION_DEPTH = commandResolve ? commandResolve.MAX_RECURSION_DEPTH : 12;

// The ONE canonical fail-closed-at-the-bound message, reused from
// command-resolve.cjs rather than a local rewrite (see that module's own
// header, "Recursion bound — fail CLOSED, not open"); falls back to a
// local literal on load failure, same discipline as MAX_RECURSION_DEPTH
// immediately above.
const RECURSION_BOUND_DENY_MESSAGE = commandResolve
  ? commandResolve.RECURSION_BOUND_DENY_MESSAGE
  : '**Blocked: this command nests deeper than this guard can inspect.** Simplify the command, or ' +
    'run it yourself, unwrapped, in your own terminal.';

// An environment-variable assignment prefix, e.g. `GITLAB_TOKEN=xxx` or
// `FOO=bar` — recognized only against a whole (already quote-stripped)
// token, never a substring anywhere in a larger string. Shared text with
// shell-tokenize.cjs's own copy; kept local here too since this hook must
// still work (its own logic, not this constant) even when the shared
// module fails to load.
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;
const GITLAB_TOKEN_ASSIGN_RE = /^GITLAB_TOKEN=/;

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
      ruleHitJournal.record({ source: 'glab-identity', rule: 'glab-identity:' + rule, kind: 'deny', payload });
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

/**
 * Classifies one "simple command" (array of already quote-stripped word
 * tokens), given whether `GITLAB_TOKEN` has already been `export`-ed by an
 * EARLIER segment in the same command string (`exportedSoFar`).
 *
 * Returns:
 *   - `{ isExportStatement: true, setsGitlabToken }` when the segment's
 *     first token is literally `export` — real shell semantics make the
 *     ENTIRE segment the export builtin's own argument list, so it never
 *     invokes a separate command, and `setsGitlabToken` reports whether
 *     `GITLAB_TOKEN` (as `GITLAB_TOKEN=…`, or the bare name marking an
 *     already-set shell variable for export) was among those arguments —
 *     the caller carries this forward as `exported` for later segments.
 *   - `{ isGlab: false }` when the segment invokes something other than
 *     `glab` (including a bare `NAME=value` assignment with no command
 *     and no `export` — inert in real bash: not persisted, and with no
 *     command of its own to scope to).
 *   - `{ isGlab: true, allowedWithoutToken, satisfied }` when the segment
 *     invokes `glab`: `allowedWithoutToken` is the token-free
 *     local-inspection exception (decided by ARGUMENT POSITION, never
 *     membership); `satisfied` is true when this segment's OWN
 *     `GITLAB_TOKEN=…` prefix is present, or `exportedSoFar` was already
 *     true when this segment was reached.
 */
function analyzeSegment(tokens, exportedSoFar) {
  if (tokens.length === 0) return { isGlab: false };

  if (tokens[0] === 'export') {
    let setsGitlabToken = false;
    for (let k = 1; k < tokens.length; k++) {
      if (tokens[k] === 'GITLAB_TOKEN' || GITLAB_TOKEN_ASSIGN_RE.test(tokens[k])) {
        setsGitlabToken = true;
      }
    }
    return { isExportStatement: true, setsGitlabToken };
  }

  let i = 0;
  let localToken = false;
  while (i < tokens.length && ENV_ASSIGN_RE.test(tokens[i])) {
    if (GITLAB_TOKEN_ASSIGN_RE.test(tokens[i])) localToken = true;
    i++;
  }
  if (i >= tokens.length) return { isGlab: false }; // bare assignment(s), no command: inert
  if (shellTokenize.commandBasename(tokens[i]) !== 'glab') return { isGlab: false };

  const args = tokens.slice(i + 1);
  const allowedWithoutToken =
    args[0] === '--version' ||
    args[0] === '--help' ||
    args[0] === '-h' ||
    (args[0] === 'config' && args[1] === 'get');

  return { isGlab: true, allowedWithoutToken, satisfied: localToken || exportedSoFar };
}

/**
 * Evaluates ONE command-line STRING (the top-level `tool_input.command`, or
 * a substitution/here-doc body surfaced by THIS level's own tokenize() pass
 * — #316, #397) for a `glab` invocation lacking a satisfying token,
 * recursively descending into every `$(...)`/backtick body AND every
 * here-doc body this level's tokenizer surfaces, bounded by
 * `MAX_RECURSION_DEPTH`. Returns `'match'` the instant an unsatisfied
 * `glab` segment is found ANYWHERE (this level or any recursion) — see the
 * header comment, "Substitution recursion"/"Here-doc body recursion", for
 * why `exported` does NOT carry across a recursion boundary — `'bound'`
 * when the bound is reached with a substitution or here-doc body still
 * left uninspected (fail CLOSED, not open, see command-resolve.cjs's own
 * header, "Recursion bound — fail CLOSED, not open" — this replaces the prior
 * "fail-open AT the bound" posture this function used to document), or
 * `false` when neither applies. The caller (`main()`) picks the deny
 * message from this three-way result.
 */
function commandNeedsDenial(commandText, depth) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);

  let exported = false;
  for (const segment of segments) {
    const analysis = analyzeSegment(segment, exported);
    if (analysis.isExportStatement) {
      if (analysis.setsGitlabToken) exported = true;
      continue;
    }
    if (analysis.isGlab && !analysis.allowedWithoutToken && !analysis.satisfied) {
      return 'match';
    }
  }

  // #397 — every here-doc BODY this level's own tokenize() pass surfaced is
  // recursed into the same way a substitution body already is, combined
  // under ONE bound check (see the header comment, "Here-doc body
  // recursion"): fail CLOSED at the bound, never silently allowed.
  const substitutions = shellTokenize.collectSubstitutions(tokens);
  const heredocs = shellTokenize.collectHeredocs(tokens);
  if (substitutions.length > 0 || heredocs.length > 0) {
    if (depth >= MAX_RECURSION_DEPTH) return 'bound';
    for (const body of substitutions) {
      const verdict = commandNeedsDenial(body, depth + 1);
      if (verdict) return verdict;
    }
    for (const heredoc of heredocs) {
      const verdict = commandNeedsDenial(heredoc.body, depth + 1);
      if (verdict) return verdict;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// PowerShell calls (#903). A `glab` the shared PowerShell tokenizer resolves
// (`glab`, `& glab`, `Start-Process glab`, `glab.exe`) needs a
// `$env:GITLAB_TOKEN = ...` statement earlier in the same call - PowerShell has
// no per-command `NAME=value` prefix, so this is the counterpart of
// `export GITLAB_TOKEN=...`. As in Bash, only the syntactic presence of the
// assignment counts (its value may be computed, e.g. from a file), and the same
// three arguments need no token. A command the tokenizer cannot analyse, a
// missing shared module and any error on this path are DENIED - the opposite
// of the Bash path's fail-open.
// ---------------------------------------------------------------------------

const PS_LOAD_FAILURE_MESSAGE =
  '**Blocked: this PowerShell command could not be checked.** `tooling/hooks/powershell-guard.cjs` (the ' +
  'shared PowerShell support of glab-identity) failed to load, and a PowerShell call is refused when it ' +
  'cannot be analysed. Restore the file and retry, or use the Bash tool.';

const PS_NO_TOKEN_MESSAGE =
  '**Blocked: `glab` call with no inline `GITLAB_TOKEN`.** In PowerShell, set the token with a ' +
  '`$env:GITLAB_TOKEN = ...` statement earlier in the SAME call, before the `glab` command (env vars do ' +
  'not persist across separate tool calls, and without it the call silently succeeds under the ambient ' +
  'shared `glab` config, misattributing the mutation). Token-free forms that never reach the API — ' +
  '`glab --version`, `glab --help`/`-h`, `glab config get ...` — are allowed without one; nothing else is.';

function loadPowershellGuard() {
  try {
    return require('./powershell-guard.cjs');
  } catch {
    return null;
  }
}

/** Returns false (allow), 'match', 'bound', or `{ unanalysable: reason }`. */
function powershellNeedsDenial(psGuard, commandText) {
  const analysis = psGuard.analyse(commandText);
  if (!analysis.ok) return { unanalysable: analysis.reason };
  for (let i = 0; i < analysis.commands.length; i++) {
    const cmd = analysis.commands[i];
    if (cmd.base !== 'glab') continue;
    const args = cmd.args;
    const allowedWithoutToken =
      args[0] === '--version' || args[0] === '--help' || args[0] === '-h' || (args[0] === 'config' && args[1] === 'get');
    if (allowedWithoutToken) continue;
    const tokenSet = analysis.assignments.some((a) => a.at <= i && /^env:GITLAB_TOKEN$/i.test(a.name));
    if (!tokenSet) return 'match';
  }
  // A `bash -c` string inside the PowerShell text: the Bash pipeline (it does
  // not see a token set by the PowerShell statements, the safe direction).
  for (const nested of analysis.nested) {
    if (!shellTokenize) return { unanalysable: 'a nested shell string and the Bash tokenizer is missing' };
    const verdict = commandNeedsDenial(nested.command, 1);
    if (verdict) return verdict;
  }
  return false;
}

function mainPowerShell(input, command) {
  const psGuard = loadPowershellGuard();
  if (!psGuard) return deny(PS_LOAD_FAILURE_MESSAGE, 'powershell-module-load-failure', input);
  let verdict;
  try {
    verdict = powershellNeedsDenial(psGuard, command);
  } catch {
    verdict = { unanalysable: 'internal error' };
  }
  if (!verdict) return allow();
  if (typeof verdict === 'object') {
    return deny(
      psGuard.unanalysableMessage('glab-identity', 'a `glab` call and the token it runs with', verdict.unanalysable),
      'powershell-unanalysable',
      input,
    );
  }
  if (verdict === 'bound') return deny(RECURSION_BOUND_DENY_MESSAGE, 'recursion-bound', input);
  return deny(PS_NO_TOKEN_MESSAGE, 'inline-token-missing', input);
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  // The tool name is not filtered here for Bash (the hook is wired on the
  // shell tools only); a PowerShell payload takes its own path.
  const toolName = input && input.tool_name;
  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  if (typeof toolName === 'string' && toolName.toLowerCase() === 'powershell') return mainPowerShell(input, command);

  // The shared tokenizer failed to load at require time — fail open rather
  // than crash (see the header comment and #204's scope point 3).
  if (!shellTokenize) return allow();

  const verdict = commandNeedsDenial(command, 0);
  if (!verdict) return allow();
  if (verdict === 'bound') return deny(RECURSION_BOUND_DENY_MESSAGE, 'recursion-bound', input);

  return deny(
    '**Blocked: `glab` call with no inline `GITLAB_TOKEN`.** Every `glab` invocation that can ' +
      'reach the GitLab API must carry its token inline: either as an `export GITLAB_TOKEN=…` ' +
      'statement earlier in the SAME command string, or as a `GITLAB_TOKEN=…` prefix on that ' +
      'exact call — env vars do not persist across separate tool calls, a prefix on one `glab` ' +
      'call does not cover a later one chained with `&&`/`;`, and without it the call silently ' +
      'succeeds under the ambient shared `glab` config, misattributing the mutation. Required ' +
      'form: `export GITLAB_TOKEN="$(cat .claude/secrets/gitlab/<role>.pat)" && glab ...` or ' +
      '`GITLAB_TOKEN=... glab ...` (see `.claude/workflow.md` §9). ' +
      'Token-free forms that never reach the API — `glab --version`, `glab --help`/`-h`, ' +
      '`glab config get ...` — are allowed without one; nothing else is.',
    'inline-token-missing',
    input,
  );
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the other hooks
  // in this file's family: a broken guard must never block every Bash call.
  allow();
}

#!/usr/bin/env node
// VENDORED from agent-core@v2.0.4 — do not edit here; open a task in agent-core
/*
 * bash-host-guard — a PreToolUse hook on the Bash tool. On a Windows host
 * ONLY, it denies a `find` invocation that performs an unscoped walk of the
 * MSYS root — `find /`, `find /proc` (including `/proc/registry*`), and the
 * `cd / && find .` shape — the trap documented in `.claude/field-notes.md`
 * §10 (Task #196): Git-for-Windows' MSYS layer maps `/proc/registry*` onto
 * the live Windows registry, so an unscoped `find /` walks the whole
 * registry tree through that mapping and can run for a very long time,
 * pinning a CPU core and leaving an orphaned process behind when the
 * spawning session ends (the IDE plugin does not reliably terminate its own
 * process tree). The guard's value is stopping the process from ever being
 * spawned, which makes the underlying orphaning harmless. Part of #197 /
 * #196.
 *
 * Platform scope (CRITICAL): this fires ONLY when `process.platform ===
 * 'win32'`. On a POSIX host `find /` is merely expensive, not pathological
 * (no registry mapping exists there) — denying it there would be a
 * behavioural change no consumer asked for, so the guard exits clean and
 * immediately off Windows, before even reading stdin.
 *
 * This is a Node .cjs script, not a bash hook, for the same reason
 * session-hygiene.cjs / glab-identity.cjs / version-check.cjs are: `node` is
 * already a hard `tooling`-layer precondition (bootstrap.sh checks for it
 * before writing anything), and a bash hook would not run on a Windows
 * consumer in the first place.
 *
 * Tokenizer — SHARED with glab-identity.cjs (#204; was two independently
 * maintained copies before it, and #203's here-doc defect is exactly the
 * kind of thing that drifting apart cost double to fix). Loaded from
 * `./shell-tokenize.cjs`, INSIDE a try/catch that fails open: if the module
 * is missing or throws at require time, this hook allows the call rather
 * than crashing — a guard that dies at load time would break every Bash
 * call in a consumer's session, strictly worse than the orphaned-process
 * trap it exists to prevent. See that module's own header for the full
 * tokenizer contract, including its here-doc awareness (closing #203: a
 * prose line inside a here-doc that merely BEGINS with `find /` is no
 * longer misread as an invocation of it).
 *
 * Matching contract — same quote-aware, order-sensitive tokenizer/segment
 * pipeline `glab-identity.cjs` uses (see `shell-tokenize.cjs`'s header for
 * the full rationale), applied to two independent conditions instead of
 * one:
 *
 *   1. Direct: a `find` segment whose search-root argument(s) — the leading
 *      non-option arguments, skipping only a leading `-H`/`-L`/`-P` — include
 *      `/`, `/proc`, or anything matching `/proc/registry*`. Denied
 *      immediately, regardless of what came before it in the command string.
 *   2. Indirect (`cd / && find .`): a `cd` segment whose sole argument is
 *      exactly `/` sets a carried-forward `cwdIsRoot` flag, exactly the way
 *      `glab-identity.cjs` carries `exported` forward across segments; ANY
 *      later `cd` to something else (including bare `cd`, which goes to
 *      `$HOME`, not root) clears it. A `find` segment reached while
 *      `cwdIsRoot` is true, with no explicit non-option path argument or
 *      with `.`/`./` as its only one, is denied — it walks the root exactly
 *      as directly as case 1, just via the shell's current directory rather
 *      than an explicit argument.
 *
 * Deliberately erring toward under-denying, per the Task's own instruction:
 * a false deny on a legitimate scoped search (`find /c/dev/... -name
 * '*.md'`) is the worse failure, so ONLY the two conditions above trigger a
 * deny — every more exotic variant (a relative `cd` chain that lands on
 * root, `find` invoked through a variable, a wrapper script) stays covered
 * by the documentation in `.claude/field-notes.md` §10, not by this
 * mechanical check. Known, accepted gaps, same family as `glab-identity.cjs`
 * lists for itself: no variable expansion, no alias/function resolution, a
 * `find` call hidden inside a script this hook cannot see, OR inside an
 * UNRESOLVED `sh -c`/`eval` wrapper (this hook does not unwrap either kind —
 * see "Substitution recursion" below for why that stays out of scope), is
 * invisible to it. (Here-docs, and a `$(...)`/backtick command substitution,
 * are no longer on this list — #204 and #316 closed those gaps
 * respectively; see shell-tokenize.cjs's header.)
 *
 * Substitution recursion (#316) — CLOSED, no longer an accepted gap:
 * `commandNeedsDenial()` below recurses into every `$(...)`/backtick body
 * `shell-tokenize.cjs` surfaces at each level (that module's own header,
 * "Substitution surfacing"/"Here-doc bodies"), through the SAME function,
 * bounded by `MAX_RECURSION_DEPTH` (reused from `./command-resolve.cjs`,
 * the same shared constant `gitlab-fence.cjs`/`commit-message-guard.cjs`
 * already bind their OWN `-c`/`eval` recursion to, rather than a third,
 * independently-typed literal — falls back to a local `6` if that module
 * fails to load). **This hook does NOT gain `sh -c`/`eval` unwrapping as
 * part of this Task** — it never had any, and closing the substitution gap
 * does not require it: a substitution written inside a DOUBLE-quoted `-c`
 * argument is still caught directly (real POSIX expands `$(...)` inside
 * double quotes regardless of the outer wrapper), so only a substitution
 * inside a SINGLE-quoted `-c`/`eval` argument stays an unchanged,
 * pre-existing, still-accepted gap — see `glab-identity.cjs`'s own header
 * for the fuller account of this same decision, shared verbatim by both
 * hooks. `cwdIsRoot` does NOT carry across a recursion boundary into a
 * substitution body — each recursive call starts with `cwdIsRoot = false`
 * — the same deliberate simplification `glab-identity.cjs` makes for
 * `exported`, for the same reason (no required case needs the extra
 * complexity of modeling real cwd inheritance across a subshell boundary,
 * and the only consequence of skipping it is an occasional MISSED indirect
 * `cd / && find .`-shaped denial fully inside one substitution body, not a
 * new false-allow of a DIRECT `find /`, which is still caught unconditionally
 * regardless of any `cwdIsRoot` state).
 *
 * Fail-open by design, on every unexpected path: wrong platform, malformed
 * stdin, an exception anywhere in the matching logic, or the shared
 * tokenizer module failing to load. A guard that can itself block every
 * Bash call is worse than the orphaned-process trap it exists to prevent.
 */

'use strict';

const fs = require('fs');

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

// #316 — required ONLY to reuse the shared MAX_RECURSION_DEPTH constant, see
// glab-identity.cjs's own header comment for the full rationale (identical
// here). This hook does NOT use command-resolve.cjs for anything else — no
// wrapper/env/eval resolution is added, see the header's "Substitution
// recursion" note. Falls back to a local literal on load failure.
let commandResolve;
try {
  commandResolve = require('./command-resolve.cjs');
} catch {
  commandResolve = null;
}
const MAX_RECURSION_DEPTH = commandResolve ? commandResolve.MAX_RECURSION_DEPTH : 6;

function allow() {
  process.exit(0);
}

function deny(reason) {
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

const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;

/**
 * Strips leading `NAME=value` assignment prefixes from a segment's tokens
 * and returns `{ command, args }` — `command` is `null` when the segment is
 * a bare assignment with nothing to run.
 */
function commandAndArgs(tokens) {
  let i = 0;
  while (i < tokens.length && ENV_ASSIGN_RE.test(tokens[i])) i++;
  if (i >= tokens.length) return { command: null, args: [] };
  return { command: tokens[i], args: tokens.slice(i + 1) };
}

function isDeniedRoot(pathArg) {
  return pathArg === '/' || pathArg === '/proc' || /^\/proc\/registry/.test(pathArg);
}

/**
 * Returns the leading search-root argument(s) of a `find` invocation's
 * argument list — the non-option arguments before the first recognized
 * expression flag, skipping over a leading `-H`/`-L`/`-P` (the only options
 * GNU/POSIX `find` allows BEFORE the path list).
 */
function findRootArgs(args) {
  const roots = [];
  let i = 0;
  while (i < args.length && (args[i] === '-H' || args[i] === '-L' || args[i] === '-P')) i++;
  while (i < args.length && !args[i].startsWith('-')) {
    roots.push(args[i]);
    i++;
  }
  return roots;
}

const DENY_MESSAGE =
  '**Blocked: unscoped `find` walk of the MSYS root on a Windows host.** `find /`, `find /proc` ' +
  '(including `/proc/registry*`), and `cd / && find .` all walk Git-for-Windows\' MSYS root, which ' +
  'maps `/proc/registry*` onto the live Windows registry — the walk runs for a very long time, pins ' +
  'a CPU core, and can be left running as an orphaned process after the session ends. Scope the ' +
  'search path instead: `find /c/dev/<project> -name "*.md"` (or wherever the actual target lives), ' +
  'or use `rg --files` / the Glob and Grep tools, which never touch the registry mapping. If a genuinely ' +
  'wide search is unavoidable, bound it with `timeout` so a runaway walk cannot outlive the session. ' +
  'See `.claude/field-notes.md` §10 for the full account.';

/**
 * Evaluates ONE command-line STRING (the top-level `tool_input.command`, or
 * a substitution body surfaced by THIS level's own tokenize() pass — #316)
 * for an unscoped-root `find` invocation, recursively descending into every
 * `$(...)`/backtick body this level's tokenizer surfaces, bounded by
 * `MAX_RECURSION_DEPTH` (fail-open AT the bound, same discipline
 * `gitlab-fence.cjs`'s own `-c`/`eval` recursion already uses). Returns true
 * the instant a denial-worthy `find` is found ANYWHERE (this level or any
 * recursion) — see the header comment, "Substitution recursion", for why
 * `cwdIsRoot` does NOT carry across a recursion boundary.
 */
function commandNeedsDenial(commandText, depth) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);

  let cwdIsRoot = false;
  for (const segment of segments) {
    const { command: cmd, args } = commandAndArgs(segment);
    if (cmd === null) continue;
    const base = shellTokenize.commandBasename(cmd);

    if (base === 'cd') {
      cwdIsRoot = args.length === 1 && args[0] === '/';
      continue;
    }

    if (base !== 'find') continue;

    const roots = findRootArgs(args);
    if (roots.some(isDeniedRoot)) return true;

    const indirectRoot =
      cwdIsRoot && (roots.length === 0 || roots.every((r) => r === '.' || r === './'));
    if (indirectRoot) return true;
  }

  if (depth < MAX_RECURSION_DEPTH) {
    for (const body of shellTokenize.collectSubstitutions(tokens)) {
      if (commandNeedsDenial(body, depth + 1)) return true;
    }
  }

  return false;
}

function main() {
  if (process.platform !== 'win32') return allow();

  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  // The shared tokenizer failed to load at require time — fail open rather
  // than crash (see the header comment and #204's scope point 3).
  if (!shellTokenize) return allow();

  if (commandNeedsDenial(command, 0)) return deny(DENY_MESSAGE);

  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the other hooks
  // in this file's family: a broken guard must never block every Bash call.
  allow();
}

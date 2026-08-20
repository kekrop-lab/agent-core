#!/usr/bin/env node
// VENDORED from agent-core@v1.25.0 — do not edit here; open a task in agent-core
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
 * Matching contract — same quote-aware, order-sensitive tokenizer/segment
 * pipeline `glab-identity.cjs` uses (see that file's header for the full
 * rationale), applied to two independent conditions instead of one:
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
 * `find` call hidden inside a script this hook cannot see, or nested inside
 * a `$(...)`/backtick command substitution, is invisible to it.
 *
 * Fail-open by design, on every unexpected path: wrong platform, malformed
 * stdin, an exception anywhere in the matching logic. A guard that can
 * itself block every Bash call is worse than the orphaned-process trap it
 * exists to prevent.
 */

'use strict';

const fs = require('fs');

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

/**
 * Consumes a `$(...)`/backtick command-substitution span starting at
 * `startIdx` (the character right after the opening `$(`/backtick),
 * matching nested parens (for `$(...)`) and skipping over nested quotes so
 * an unmatched delimiter inside a quote inside the substitution does not
 * end it prematurely. Returns the index just past the matching closer, or
 * `command.length` if the span is unterminated (best-effort: never throws,
 * never loops forever — `i` strictly advances every iteration).
 */
function consumeParenSubstitution(command, startIdx) {
  let i = startIdx;
  let depth = 1;
  const n = command.length;
  while (i < n && depth > 0) {
    const c = command[i];
    if (c === '"' || c === "'") {
      const q = c;
      i++;
      while (i < n && command[i] !== q) {
        if (q === '"' && command[i] === '\\' && i + 1 < n) {
          i += 2;
          continue;
        }
        i++;
      }
      i++; // skip closing quote if present
      continue;
    }
    if (c === '(') { depth++; i++; continue; }
    if (c === ')') { depth--; i++; continue; }
    i++;
  }
  return i;
}

function consumeBacktickSubstitution(command, startIdx) {
  let i = startIdx;
  const n = command.length;
  while (i < n && command[i] !== '`') {
    if (command[i] === '\\' && i + 1 < n) {
      i += 2;
      continue;
    }
    i++;
  }
  if (i < n) i++; // include the closing backtick
  return i;
}

/**
 * Quote-aware tokenizer — identical contract to `glab-identity.cjs`'s own
 * (see that file's header for the full rationale). Returns a flat array of
 * `{type: 'op', value}` / `{type: 'word', value}` entries.
 */
function tokenize(command) {
  const tokens = [];
  let word = null; // string | null — null means "no word currently open"
  const n = command.length;
  let i = 0;

  function flushWord() {
    if (word !== null) {
      tokens.push({ type: 'word', value: word });
      word = null;
    }
  }
  function appendToWord(s) {
    word = (word === null ? '' : word) + s;
  }
  function pushOp(value, len) {
    flushWord();
    tokens.push({ type: 'op', value });
    i += len;
  }

  while (i < n) {
    const c = command[i];
    const c2 = command[i + 1];

    if (c === '"' || c === "'") {
      const quote = c;
      i++;
      let content = '';
      while (i < n && command[i] !== quote) {
        if (quote === '"' && command[i] === '\\' && i + 1 < n) {
          content += command[i + 1];
          i += 2;
          continue;
        }
        content += command[i];
        i++;
      }
      i++; // skip the closing quote if present; harmless past-end if not
      appendToWord(content);
      continue;
    }

    if (c === '\\' && i + 1 < n) {
      if (command[i + 1] === '\n') {
        // POSIX line continuation: `\` immediately followed by a newline is
        // elided entirely outside quotes — neither character contributes to
        // the current word (unlike every other backslash-escape below,
        // which makes the next char literal). Getting this wrong is exactly
        // the bug this branch existed to reintroduce: without this special
        // case, `\n` would be appended literally into the word ahead of the
        // `c === '\n'` check further down, corrupting the following token
        // (`\nfind` instead of `find`) and reopening the multi-line bypass
        // via the extremely common `cmd && \` line-continuation idiom.
        i += 2;
        continue;
      }
      // Backslash-escape outside quotes: the next char is literal.
      appendToWord(command[i + 1]);
      i += 2;
      continue;
    }

    // `\n` is checked BEFORE the generic whitespace test below: `\s` in a JS
    // regex matches `\n` too, so testing whitespace first would swallow a
    // line break as an ordinary word-separator and never reach the `pushOp`
    // that turns it into a genuine segment-terminating operator token — the
    // same way `;`/`&&`/`|` are. A line break is not a word-separator here;
    // it is a command boundary, exactly like a POSIX shell treats it.
    if (c === '\n') { pushOp('\n', 1); continue; }

    if (/\s/.test(c)) {
      flushWord();
      i++;
      continue;
    }

    if (c === '$' && c2 === '(') {
      const end = consumeParenSubstitution(command, i + 2);
      appendToWord(command.slice(i, end));
      i = end;
      continue;
    }
    if (c === '`') {
      const end = consumeBacktickSubstitution(command, i + 1);
      appendToWord(command.slice(i, end));
      i = end;
      continue;
    }

    if (c === ';') { pushOp(';', 1); continue; }
    if (c === '&' && c2 === '&') { pushOp('&&', 2); continue; }
    if (c === '&') { pushOp('&', 1); continue; }
    if (c === '|' && c2 === '|') { pushOp('||', 2); continue; }
    if (c === '|') { pushOp('|', 1); continue; }

    appendToWord(c);
    i++;
  }
  flushWord();
  return tokens;
}

/** Cuts a token stream into "simple commands" (arrays of word strings) at each operator boundary. */
function groupSegments(tokens) {
  const segments = [];
  let current = [];
  for (const t of tokens) {
    if (t.type === 'op') {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push(t.value);
    }
  }
  if (current.length) segments.push(current);
  return segments;
}

/** Basename of a command token: strips a path prefix and a `.exe` suffix. */
function commandBasename(token) {
  return token.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '');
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

  const segments = groupSegments(tokenize(command));

  let cwdIsRoot = false;
  for (const segment of segments) {
    const { command: cmd, args } = commandAndArgs(segment);
    if (cmd === null) continue;
    const base = commandBasename(cmd);

    if (base === 'cd') {
      cwdIsRoot = args.length === 1 && args[0] === '/';
      continue;
    }

    if (base !== 'find') continue;

    const roots = findRootArgs(args);
    if (roots.some(isDeniedRoot)) return deny(DENY_MESSAGE);

    const indirectRoot =
      cwdIsRoot && (roots.length === 0 || roots.every((r) => r === '.' || r === './'));
    if (indirectRoot) return deny(DENY_MESSAGE);
  }

  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the other hooks
  // in this file's family: a broken guard must never block every Bash call.
  allow();
}

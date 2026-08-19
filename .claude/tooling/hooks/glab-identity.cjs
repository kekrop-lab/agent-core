#!/usr/bin/env node
// VENDORED from agent-core@v1.24.0 — do not edit here; open a task in agent-core
/*
 * glab-identity guard — a PreToolUse hook on the Bash tool. It denies a
 * `glab` invocation whose command string carries no inline `GITLAB_TOKEN`,
 * the mechanical enforcement of the identity discipline every agent-def
 * already mandates in prose (`.claude/agents/<role>.md` step 3,
 * `.claude/field-notes.md` §6, `.claude/workflow.md` §9): export the token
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
 * The pipeline, in full:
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
 *      whole substitution as opaque data fixes that, at the cost of no
 *      longer inspecting a `glab` call nested INSIDE a substitution (see
 *      the accepted-gaps paragraph below — a deliberate, documented
 *      trade for correctness on the real, load-bearing pattern).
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
 *   4. `main()` walks the segments in order, carrying one boolean
 *      (`exported`) forward: it starts false, flips to true the instant a
 *      standalone `export GITLAB_TOKEN=…` segment is seen, and — being
 *      carried strictly forward — never retroactively satisfies a `glab`
 *      call that already ran earlier in the same string. A `glab` segment
 *      is satisfied by ITS OWN prefix OR by `exported` being true at the
 *      point it is reached; nothing else.
 *
 * Deliberately still a heuristic, not a shell parser, and the following
 * are known, accepted gaps rather than oversights: no variable expansion,
 * no alias/function resolution, no here-docs, no `&`-backgrounding
 * reordering (segments are still read left-to-right as written); a `glab`
 * call hidden inside a script or file this hook cannot see (`bash
 * foo.sh`), or nested inside a `$(...)`/backtick command substitution
 * (see point 1 above), is invisible to it; the hook checks for SYNTACTIC
 * assignment presence and scope only — it cannot and does not verify the
 * exported value is a real/valid credential.
 *
 * Fail-open by design, on every unexpected path: malformed/unreadable
 * stdin, an exception anywhere in the matching logic. A guard that can
 * itself break every Bash call in a session is worse than the identity bug
 * it exists to prevent.
 */

'use strict';

const fs = require('fs');

// An environment-variable assignment prefix, e.g. `GITLAB_TOKEN=xxx` or
// `FOO=bar` — recognized only against a whole (already quote-stripped)
// token, never a substring anywhere in a larger string.
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;
const GITLAB_TOKEN_ASSIGN_RE = /^GITLAB_TOKEN=/;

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
 * Quote-aware tokenizer. Returns a flat array of `{type: 'op', value}` /
 * `{type: 'word', value}` entries. Quote syntax (`'...'` / `"..."`,
 * including a `\"`-escaped character inside a double-quoted span) is
 * stripped; the literal content becomes part of the current word. A
 * `$(...)`/backtick command substitution — quoted or not — is kept intact
 * as opaque text glued onto the current word, never split apart and never
 * treated as an operator boundary. See the header comment for exactly
 * what this buys and what it deliberately gives up.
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
        // (`\nglab` instead of `glab`) and reopening the multi-line bypass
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

    // Command substitution — opaque, glued onto the current word, never a
    // segment boundary. Checked before the operator checks below so a bare
    // `$(` never falls through to being treated as ordinary text one char
    // at a time (which would still be safe, just not opaque).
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

    // Operators — recognized ONLY here, i.e. never while inside a quote or
    // a command substitution (both branches above already consumed their
    // whole span before control reaches this point). Two-char forms are
    // checked before their single-char prefix so `&&`/`||` are not
    // mistaken for `&`/`|`.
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
  if (commandBasename(tokens[i]) !== 'glab') return { isGlab: false };

  const args = tokens.slice(i + 1);
  const allowedWithoutToken =
    args[0] === '--version' ||
    args[0] === '--help' ||
    args[0] === '-h' ||
    (args[0] === 'config' && args[1] === 'get');

  return { isGlab: true, allowedWithoutToken, satisfied: localToken || exportedSoFar };
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  const segments = groupSegments(tokenize(command));

  let sawGlab = false;
  let denyNeeded = false;
  let exported = false;
  for (const segment of segments) {
    const analysis = analyzeSegment(segment, exported);
    if (analysis.isExportStatement) {
      if (analysis.setsGitlabToken) exported = true;
      continue;
    }
    if (analysis.isGlab) {
      sawGlab = true;
      if (!analysis.allowedWithoutToken && !analysis.satisfied) denyNeeded = true;
    }
  }
  if (!sawGlab) return allow();
  if (!denyNeeded) return allow();

  return deny(
    '**Blocked: `glab` call with no inline `GITLAB_TOKEN`.** Every `glab` invocation that can ' +
      'reach the GitLab API must carry its token inline: either as an `export GITLAB_TOKEN=…` ' +
      'statement earlier in the SAME command string, or as a `GITLAB_TOKEN=…` prefix on that ' +
      'exact call — env vars do not persist across separate tool calls, a prefix on one `glab` ' +
      'call does not cover a later one chained with `&&`/`;`, and without it the call silently ' +
      'succeeds under the ambient shared `glab` config, misattributing the mutation. Required ' +
      'form: `export GITLAB_TOKEN="$(cat .claude/secrets/gitlab/<role>.pat)" && glab ...` or ' +
      '`GITLAB_TOKEN=... glab ...` (see `.claude/field-notes.md` §6, `.claude/workflow.md` §9). ' +
      'Token-free forms that never reach the API — `glab --version`, `glab --help`/`-h`, ' +
      '`glab config get ...` — are allowed without one; nothing else is.',
  );
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the other hooks
  // in this file's family: a broken guard must never block every Bash call.
  allow();
}

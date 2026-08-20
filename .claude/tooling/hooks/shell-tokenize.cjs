// VENDORED from agent-core@v1.26.0 — do not edit here; open a task in agent-core
/*
 * shell-tokenize — the shared quote-aware, order-sensitive shell tokenizer
 * `tooling/hooks/glab-identity.cjs` and `tooling/hooks/bash-host-guard.cjs`
 * both consume. It used to be two independently maintained copies; #203
 * found a defect (here-doc bodies misread as separate commands) that would
 * otherwise have had to be fixed twice, and the maintainer's decision on
 * that Task's own open point was to factor the tokenizer together instead.
 * This module is the result: #204.
 *
 * A LIBRARY, not a hook. No dependencies, no I/O, Node built-ins only. It
 * is never wired into settings.json and never reads stdin itself — both
 * callers still own their own `main()`, their own stdin read, and their own
 * fail-open `try { main() } catch { allow() }` wrapper.
 *
 * Pipeline (unchanged from the two pre-#204 copies, see either hook's own
 * history for the full round-by-round rationale):
 *   1. `tokenize()` walks the raw command character-by-character. `'...'`
 *      and `"..."` spans are consumed as a single opaque unit (quote syntax
 *      stripped, contents kept literally) and can never contribute a
 *      separate token or a separate operator, however much whitespace or
 *      punctuation they contain. A `$(...)` or `` `...` `` command
 *      substitution span is likewise treated as one opaque unit regardless
 *      of quoting. Only OUTSIDE a quote/substitution are `;`, `&&`, `||`,
 *      `|`, `&` and a newline recognized as command-separating operators.
 *   2. `groupSegments()` cuts the resulting token stream into "simple
 *      commands" at each operator boundary (the operator itself is
 *      discarded).
 *   3. `commandBasename()` strips a path prefix and a `.exe` suffix off a
 *      command token, so `./glab`, `/usr/bin/glab` and `glab.exe` all match
 *      the same way plain `glab` does (and likewise for `find`).
 *   4. `ENV_ASSIGN_RE` recognizes a `NAME=value` assignment-prefix token —
 *      shared text, each caller applies it against its own segment shape
 *      (glab-identity also special-cases a standalone `export` segment;
 *      bash-host-guard does not need to).
 *
 * Here-doc awareness (new in #204, closing #203): on an unquoted `<<` or
 * `<<-` followed by a delimiter word (bare, `'quoted'` or `"quoted"`),
 * `tokenize()` now consumes everything from the end of that physical line
 * up to and including the terminating delimiter line as ONE opaque unit —
 * the same way a quoted span or a `$(...)` substitution already is. The
 * body never contributes a word boundary, a command word, or an operator,
 * so a line of PROSE inside a here-doc that merely begins with `glab` or
 * `find /` is no longer misread as an invocation of either. `<<-`
 * additionally strips leading tabs before comparing a candidate line
 * against the delimiter (matching real shell semantics for that variant).
 * An unterminated here-doc (no closing delimiter line before the end of
 * the string) consumes to the end of the string rather than falling back
 * to line-by-line scanning — the fail-open direction, consistent with
 * every other "can't fully parse this" branch in this module. This does
 * NOT weaken #198's fix: a newline OUTSIDE a here-doc body is still a real
 * segment boundary, exactly as before.
 *
 * Deliberately still a heuristic, not a shell parser, and the following
 * are known, accepted gaps rather than oversights: no variable expansion,
 * no alias/function resolution, no `&`-backgrounding reordering (segments
 * are still read left-to-right as written); a command hidden inside a
 * script or file this module cannot see (`bash foo.sh`), or nested inside
 * a `$(...)`/backtick command substitution, is invisible to it. Here-string
 * syntax (`<<<word`, a bash extension) is deliberately NOT recognized as a
 * here-doc — its word is a single token with no body to consume, unlike
 * `<<`/`<<-` — so `tryParseHeredocStart()` bails out on a third `<` and the
 * `<<<` is left as ordinary literal text, the same conservative fallback
 * this tokenizer already applies to every other construct it does not
 * specifically recognize.
 */

'use strict';

// An environment-variable assignment prefix, e.g. `GITLAB_TOKEN=xxx` or
// `FOO=bar` — recognized only against a whole (already quote-stripped)
// token, never a substring anywhere in a larger string.
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;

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
 * Attempts to parse a here-doc START at `startIdx` (which must point at the
 * first of the two `<` characters already confirmed by the caller). Returns
 * `null` when there is nothing parseable here (no delimiter word present,
 * an unterminated quoted delimiter, or a third `<` marking `<<<` here-string
 * syntax instead) — the caller then falls back to treating `<<` as ordinary
 * literal text, same as any other unrecognized construct. On success,
 * returns `{ delim, stripTabs, nextIndex }`: `delim` is the delimiter's
 * literal text (quotes stripped when it was quoted), `stripTabs` is true
 * for the `<<-` variant, and `nextIndex` is the index right past the parsed
 * delimiter, from which normal tokenizing resumes on the same physical
 * line (a here-doc operator can be followed by more real syntax before the
 * line ends, e.g. a pipe).
 */
function tryParseHeredocStart(command, startIdx) {
  const n = command.length;
  let i = startIdx + 2; // past the confirmed "<<"
  let stripTabs = false;
  if (command[i] === '-') { stripTabs = true; i++; }
  // Skip spaces/tabs (not newline) between the operator and the delimiter.
  while (i < n && (command[i] === ' ' || command[i] === '\t')) i++;
  if (i >= n) return null;

  const c = command[i];
  if (c === '\n' || c === ';' || c === '&' || c === '|') return null; // no delimiter word present
  if (c === '<') return null; // "<<<" here-string — not a here-doc, see header comment

  let delim = '';
  if (c === '"' || c === "'") {
    const quote = c;
    i++;
    while (i < n && command[i] !== quote) {
      if (quote === '"' && command[i] === '\\' && i + 1 < n) {
        delim += command[i + 1];
        i += 2;
        continue;
      }
      delim += command[i];
      i++;
    }
    if (i >= n) return null; // unterminated quote in the delimiter itself — bail, treat as literal
    i++; // skip closing quote
  } else {
    while (i < n && !/\s/.test(command[i]) && command[i] !== ';' && command[i] !== '&' && command[i] !== '|') {
      delim += command[i];
      i++;
    }
  }
  if (delim === '') return null;
  return { delim, stripTabs, nextIndex: i };
}

/**
 * Consumes the body/bodies of one or more QUEUED here-docs, starting right
 * after the newline that ended the physical line carrying their opening
 * `<<`/`<<-` operator(s) (real shells process multiple here-docs on one
 * line in the order their operators appeared). For each queued here-doc,
 * scans forward line by line until a line — with leading tabs stripped
 * first when that here-doc is the `<<-` variant — exactly matches its
 * delimiter. A non-matching line is swallowed whole, newline included, and
 * scanning continues on the next line. The transition newline BETWEEN two
 * queued here-docs' bodies is swallowed too (their bodies are contiguous),
 * but the newline that ends the LAST here-doc's terminator line is
 * deliberately left unconsumed, so the main tokenize() loop reaches it and
 * treats it as a real, ordinary command-separating operator, exactly as it
 * would if no here-doc had been there at all. An unterminated here-doc (no
 * matching line before the end of the string) consumes straight to the end
 * of the string — the fail-open direction — and no further queued here-doc
 * has anything left to consume. Returns the index to resume tokenizing
 * from.
 */
function consumeHeredocBodies(command, afterNewlineIdx, pending) {
  const n = command.length;
  let i = afterNewlineIdx;
  for (let k = 0; k < pending.length; k++) {
    const { delim, stripTabs } = pending[k];
    const isLast = k === pending.length - 1;
    for (;;) {
      const nlIdx = command.indexOf('\n', i);
      const lineEnd = nlIdx === -1 ? n : nlIdx;
      const line = command.slice(i, lineEnd);
      const compareLine = stripTabs ? line.replace(/^\t+/, '') : line;
      if (compareLine === delim) {
        if (nlIdx === -1) {
          i = n; // terminator was itself the last line, no trailing newline
        } else if (isLast) {
          i = nlIdx; // leave the trailing newline for normal processing
        } else {
          i = nlIdx + 1; // consume it — the next queued here-doc's body follows directly
        }
        break;
      }
      if (nlIdx === -1) {
        i = n; // unterminated — consume to end of string, fail-open direction
        break;
      }
      i = nlIdx + 1; // this whole line is body content — swallow it and its newline, keep scanning
    }
    if (i >= n) break; // nothing left on which any remaining queued here-doc could match
  }
  return i;
}

/**
 * Quote-aware, here-doc-aware tokenizer. Returns a flat array of
 * `{type: 'op', value}` / `{type: 'word', value}` entries. See the header
 * comment for the full contract.
 */
function tokenize(command) {
  const tokens = [];
  let word = null; // string | null — null means "no word currently open"
  let pendingHeredocs = []; // queued {delim, stripTabs} entries awaiting their bodies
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
        // and reopening the multi-line bypass via the extremely common
        // `cmd && \` line-continuation idiom.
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
    // line break as an ordinary word-separator and never reach the
    // here-doc-body / pushOp handling below. A line break is not a
    // word-separator here; it is a command boundary (or a here-doc-body
    // transition), exactly like a POSIX shell treats it.
    if (c === '\n') {
      if (pendingHeredocs.length) {
        i = consumeHeredocBodies(command, i + 1, pendingHeredocs);
        pendingHeredocs = [];
        continue;
      }
      pushOp('\n', 1);
      continue;
    }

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

    // Here-doc start — recognized only OUTSIDE a quote/substitution (both
    // handled above already). A successful parse queues the delimiter for
    // consumeHeredocBodies() and contributes NOTHING to the token stream
    // (it is a redirection, not a command word); the rest of this physical
    // line keeps tokenizing normally afterward, exactly as real shell
    // syntax after a here-doc operator (e.g. a trailing pipe) still would.
    // A failed parse (no delimiter, or "<<<") appends BOTH `<` characters as
    // ordinary literal text in one step and advances past both — this
    // tokenizer's standing behaviour for anything it does not specifically
    // recognize. Advancing by only one character here (leaving the second
    // `<` for the next loop iteration) would be wrong, not merely
    // stylistically different: for `<<<word`, a failed parse at the first
    // `<` (i, i+1) would re-present the SECOND and THIRD `<` as a fresh
    // "<<" pair on the very next iteration, and that pair's own
    // tryParseHeredocStart() call — starting two characters further in —
    // finds "word" sitting right where a delimiter is expected and parses
    // it as a genuine here-doc start. A single `<<<word` here-string would
    // then open a real (bogus) here-doc whose body silently swallows
    // everything that follows on subsequent lines, including a real,
    // token-bearing command — reported against exactly this construct
    // (#204 rework r1). Consuming both characters together, in the SAME
    // step that decided the parse failed, means the second and third `<`
    // are never re-examined as a new pair at all.
    if (c === '<' && c2 === '<') {
      const heredoc = tryParseHeredocStart(command, i);
      if (heredoc) {
        flushWord();
        pendingHeredocs.push({ delim: heredoc.delim, stripTabs: heredoc.stripTabs });
        i = heredoc.nextIndex;
        continue;
      }
      appendToWord('<<');
      i += 2;
      continue;
    }

    // Operators — recognized ONLY here, i.e. never while inside a quote, a
    // command substitution or a here-doc body (all consumed opaquely
    // above). Two-char forms are checked before their single-char prefix so
    // `&&`/`||` are not mistaken for `&`/`|`.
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

module.exports = {
  ENV_ASSIGN_RE,
  tokenize,
  groupSegments,
  commandBasename,
};

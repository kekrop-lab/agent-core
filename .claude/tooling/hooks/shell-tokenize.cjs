// VENDORED from agent-core@v2.53.0 — do not edit here; open a task in agent-core
/*
 * shell-tokenize — the shared quote-aware, order-sensitive shell tokenizer
 * `tooling/hooks/glab-identity.cjs`, `tooling/hooks/bash-host-guard.cjs` AND
 * `tooling/hooks/gitlab-fence.cjs` (added by #259, after this header last
 * named only the first two — corrected here) all consume. It used to be two
 * independently maintained copies; #203 found a defect (here-doc bodies
 * misread as separate commands) that would otherwise have had to be fixed
 * twice, and the maintainer's decision on that Task's own open point was to
 * factor the tokenizer together instead. This module is the result: #204.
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
 * Substitution surfacing (#316, closing the fence family's own former
 * "known, accepted gap" that let a `$(...)`/backtick body run every check
 * free): the OUTER tokenization contract above is UNCHANGED — a
 * `$(...)`/backtick span is still consumed as exactly one opaque unit for
 * word-splitting purposes, so every existing caller's segment/command-word
 * resolution stays byte-for-byte what it was before this Task. What is new
 * is additive: `tokenize()` now ALSO records the INNER body (delimiters
 * stripped) of every substitution it consumes — one level deep only; a
 * substitution NESTED inside another is surfaced only when a caller
 * recursively re-tokenizes the OUTER body that contains it, exactly like a
 * `sh -c` string's own inner content already is — into a single,
 * order-of-appearance list attached to the returned token array as
 * `tokens.substitutions` (a non-index own property on the plain array
 * `tokenize()` already returned; indexing, `for...of` iteration and
 * `JSON.stringify()` on that array are all unaffected, so every existing
 * caller is unaffected). `collectSubstitutions(tokens)` below is the
 * one-line accessor: feed `tokenize()`'s result to `groupSegments()` exactly
 * as before for the OUTER check, and ALSO to `collectSubstitutions()` to get
 * the bodies to re-evaluate. A caller re-evaluates each body by tokenizing
 * it afresh and running its OWN matching pipeline over it again,
 * recursively, bounded by its OWN `MAX_RECURSION_DEPTH` and its OWN
 * fail-open-at-the-bound / fail-open-on-throw discipline — this module
 * supplies the bodies, never the recursion itself, so a substitution body
 * and a `-c`/`eval` string both feed the SAME single recursive matching
 * function a caller already has, never a second, parallel one.
 *
 * WHERE a substitution is surfaced from (real POSIX expansion rules, not
 * this tokenizer's own convenience): a bare/unquoted `$(...)`/backtick span
 * (already handled pre-#316) and one appearing INSIDE a double-quoted span
 * (NEW at #316 — real POSIX still performs command substitution inside
 * double quotes; only word-splitting and pathname expansion are suppressed
 * there, not substitution itself) are both surfaced. A span inside a
 * SINGLE-quoted span is NEVER surfaced — real POSIX suppresses substitution,
 * along with everything else, inside single quotes unconditionally; that
 * quote branch is untouched by this Task for exactly that reason. Finding a
 * `$(`/backtick that starts INSIDE a double-quoted span now delegates to
 * the SAME `consumeParenSubstitution()`/`consumeBacktickSubstitution()`
 * helpers the unquoted case already used (which already correctly skip a
 * nested quote/paren while looking for the true matching closer), rather
 * than the double-quote loop's own naive "copy until the next `"`" scan —
 * which would (and, before this Task, silently did) treat a `"` that is
 * actually inside the substitution's own nested quoting (e.g.
 * `"$(cat "file")"`) as the OUTER quote's own closer, cutting the token off
 * early. This is a genuine correctness fix in previously-untested territory,
 * not merely new surfacing: for every case already in this project's own
 * oracle (none of which nests a quote inside a double-quoted substitution),
 * the two code paths produce byte-for-byte the same `value`/`raw` output —
 * verified by running `tests/hook-tokenizers.test.sh` unchanged before
 * adding any new case for this Task.
 *
 * Here-doc bodies — the decision this Task's own instructions required
 * stated explicitly, not left implied: an UNQUOTED here-doc delimiter
 * (`<<EOF`) still expands `$(...)`/backtick content in its body under real
 * POSIX rules (only word-splitting/pathname expansion are suppressed there —
 * the identical rule already stated above for a double-quoted span); a
 * QUOTED delimiter (`<<'EOF'`, `<<"EOF"`) suppresses ALL expansion in its
 * body, verbatim, like single quotes. This module now tracks which case a
 * queued here-doc is (`tryParseHeredocStart()`'s new `quoted` field) and, at
 * `consumeHeredocBodies()` time, scans an UNQUOTED here-doc's own body
 * region for `$(...)`/backtick spans (`scanForSubstitutions()` below),
 * surfacing their bodies into the same list; a QUOTED here-doc body is left
 * completely unscanned, exactly as before. The body itself STILL
 * contributes no token/word/operator either way — unchanged from #204: a
 * here-doc body is opaque for OUTER tokenization regardless of whether its
 * delimiter was quoted; only whether this module also looks INSIDE it for a
 * substitution to surface differs by that one bit. `scanForSubstitutions()`
 * is deliberately simpler than the double-quote case: it does not
 * special-case a backslash before `$`/backtick (real POSIX gives an
 * unquoted here-doc body the same five-character backslash-special-set a
 * double-quoted string has; this module does not attempt that finer
 * distinction here) — the only consequence of skipping it is a possible
 * FALSE surfacing of an intentionally-escaped `\$(...)` literal, which only
 * makes a caller re-check a body that turns out to be inert text, the safe
 * (over-cautious, never under-catching) direction every heuristic in this
 * module already leans toward.
 *
 * Here-doc body SURFACING, whole (#357, closing tooling/hooks/
 * commit-message-guard.cjs's own blind spot to the `cat > <file> <<'EOF'
 * ... EOF && git commit -F <file>` idiom `.claude/field-notes.md` §8 itself
 * recommends): distinct from the `$(...)`/backtick surfacing above, which
 * only pulls a SUBSTITUTION found INSIDE a body back out. This is the body
 * TEXT ITSELF, for every here-doc, quoted or not — `tokenize()` now also
 * records, in encounter order, `{delim, quoted, body, precedingWords}` for
 * each one it consumes, attached as `tokens.heredocs` (a non-index own
 * property, exactly like `tokens.substitutions` — every existing caller
 * that indexes/iterates/`JSON.stringify()`s `tokens` is unaffected).
 * `collectHeredocs(tokens)` below is the one-line accessor, parallel to
 * `collectSubstitutions()`. `body` is the exact source slice between the
 * opening line and the terminator line (terminator excluded), for BOTH the
 * quoted and unquoted case — unlike the substitution-surfacing feature
 * above, a caller wanting the body TEXT itself needs it regardless of
 * whether its own expansions were suppressed; a caller that also cares
 * about expansion inside it already has `collectSubstitutions()` for that
 * half. `precedingWords` is the escape-processed `value` of every word
 * token belonging to the SAME still-open simple command as the `<<`/`<<-`
 * operator itself — i.e. exactly the words `groupSegments()` would put in
 * this here-doc's own segment, captured at the moment the operator is
 * recognized (after an explicit `flushWord()`, so a word glued directly
 * onto the operator with no separating space, e.g. `cat >file<<EOF`, is
 * included too). It exists for exactly one purpose so far: a caller
 * matching a `>`/`>>` redirect TARGET against something else it already
 * knows the literal text of (`commit-message-guard.cjs`'s own
 * `extractHeredocRedirectTarget()`) without re-deriving segment-cutting
 * logic a second time — `wordsSinceLastOpValues()` below computes it by
 * scanning backward from the in-progress `tokens` array for the last `op`
 * entry, the same boundary `groupSegments()` itself cuts at, so the two can
 * never disagree about where one simple command ends and the next begins.
 * Deliberately NOT itself a redirect-target parser: this module has no
 * concept of "the target of a `>`" at all (`>`/`>>` are not recognized
 * operators here — see `tryParseHeredocStart()`'s own comment on why a
 * plain redirect character is not this tokenizer's concern); it hands a
 * caller the raw word list for the surrounding simple command and lets that
 * caller's OWN heuristic decide what, if anything, looks like a redirect
 * target in it.
 *
 * Deliberately still a heuristic, not a shell parser, and the following
 * are known, accepted gaps rather than oversights: no variable expansion,
 * no alias/function resolution, no `&`-backgrounding reordering (segments
 * are still read left-to-right as written); a command hidden inside a
 * script or file this module cannot see (`bash foo.sh`) is invisible to it
 * — a `$(...)`/backtick command substitution is NO LONGER on this list, see
 * "Substitution surfacing" above (#316). Here-string
 * syntax (`<<<word`, a bash extension) is deliberately NOT recognized as a
 * here-doc — its word is a single token with no body to consume, unlike
 * `<<`/`<<-` — so `tryParseHeredocStart()` bails out on a third `<` and the
 * `<<<` is left as ordinary literal text, the same conservative fallback
 * this tokenizer already applies to every other construct it does not
 * specifically recognize.
 *
 * Backslash-escape rules, ALL THREE contexts stated in one place, per-context
 * (#278 — the double-quote rule below used to be wrong; the other two were
 * already correct and are restated here only because #278 asked for them to
 * be verified and documented alongside the fix, not because either changed):
 *   - **Inside double quotes** (the branch in `tokenize()`'s main quote
 *     handling): a backslash retains its special (escaping) meaning ONLY
 *     when the very next character is one of `$`, a backtick, `"`, another
 *     `\`, or a newline — those five, exactly as POSIX's "Double-Quotes"
 *     rule states, and nothing else. In EVERY other case the backslash is
 *     an ordinary literal character and stays in the token, immediately
 *     followed by the character after it (also literal) — `\d` inside
 *     double quotes is the TWO characters `\` and `d`, not `d` alone. This
 *     was the actual defect: the pre-#278 code treated ANY `\X` inside
 *     double quotes as a two-character escape producing just `X`, silently
 *     dropping every backslash in a double-quoted Windows path
 *     (`"C:\dev\...\secrets\..."`) — since none of `d`/`e`/`v`/`.`/`s`/... is
 *     in the five-character special set, a real POSIX shell (where this
 *     rule already held) preserves every one of those backslashes
 *     literally and opens the real file, while the pre-fix tokenizer's own
 *     idea of the argument no longer named a path under the secrets
 *     directory at all — a live fence bypass on the very platform this
 *     repository runs on (gitlab-fence.cjs's secrets-path leg), found live
 *     by the Reviewer against the real hook on Windows, #278.
 *   - **Outside quotes** (the plain-backslash branch, right after the quote
 *     branch in `tokenize()`'s main loop): a backslash ALWAYS escapes the
 *     very next character, unconditionally — there is no five-character
 *     special set here, unlike inside double quotes; POSIX states this as
 *     "A backslash that is not quoted shall preserve the literal value of
 *     the following character", with the single stated exception of a
 *     newline right after it (a real line continuation — elided entirely,
 *     see that branch's own comment). This was ALREADY correct before #278
 *     and is UNCHANGED by it — verified empirically against real Git-Bash
 *     on the platform this repository runs on: `echo C:\dev\x` prints
 *     `C:devx`, matching this tokenizer's own output for the same string,
 *     both before and after #278. The practical consequence, stated
 *     because it is easy to miss: an UNQUOTED Windows path typed with
 *     single backslashes is not actually a viable secrets-fence bypass
 *     EITHER before or after this Task, because the SAME character this
 *     tokenizer drops is dropped by the real shell too — the command a
 *     real shell would actually run never reaches the real file in the
 *     first place. `gitlab-fence.cjs`'s own raw-text secrets check (see
 *     that hook's header, "Secrets-path matching, raw-text leg") closes
 *     this form anyway, as belt-and-suspenders, not because the
 *     escape-processed token itself could ever have been made to carry the
 *     real path outside quotes without breaking real shell semantics.
 *   - **Inside single quotes** (the same quote branch as double quotes,
 *     `quote === "'"` at that point): a backslash has NO special meaning at
 *     all and is always a literal character, including a backslash
 *     immediately followed by the closing quote character itself (which
 *     therefore cannot be embedded via `\'` the way `\"` can be inside
 *     double quotes — real shells do not support that either; a single
 *     quote cannot contain a literal single quote by ANY escape, only by
 *     closing the quote and concatenating a separately-quoted or escaped
 *     one). The code path is the same loop as the double-quote branch, but
 *     its one `quote === '"'` guard is false throughout for a single-quoted
 *     span, so every character — backslash included — falls straight
 *     through to the plain `content += command[i]; i++;` line with no
 *     special-casing at all; this was already correct before #278 and is
 *     unchanged by it.
 *
 * `raw` on a `{type: 'word', ...}` token (new in #278, alongside the fix
 * above): the UNPROCESSED source slice — quotes, backslashes, everything —
 * that produced `value`, captured once at `flushWord()` time via the open
 * word's start index. It exists for exactly one purpose so far: a caller
 * that ALSO wants to test a token's ORIGINAL text, before any of the
 * escape-processing above ran, alongside the processed `value` — see
 * `groupSegments()`'s own `field` parameter and `gitlab-fence.cjs`'s
 * secrets-path leg, which is the only current reader of it. `raw` is not
 * itself escape-processed or quote-stripped in any way; it is exactly the
 * substring of the original command string.
 */

'use strict';

// An environment-variable assignment prefix, e.g. `GITLAB_TOKEN=xxx` or
// `FOO=bar` — recognized only against a whole (already quote-stripped)
// token, never a substring anywhere in a larger string.
const ENV_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*=/;

/*
 * TWO READINGS (#1240). The tokenizer is a heuristic, and every fix that makes it read more like a shell can also
 * make it read a command differently from how the guards were proven against it. So a guard judges a command under
 * BOTH readings and denies when EITHER denies; a fix can then only add denials, never remove one:
 *   - 'master': the tokenizer exactly as it was before #1240 (comments only when a caller asks with
 *     `{ comments: true }`, no `$'...'` reading, the old here-doc delimiter reader);
 *   - 'new': comments for every caller, `$'...'` as ANSI-C quoting, the here-doc delimiter unquoted as bash does.
 * `currentReading` is module state, so the whole recursion of a guard (substitution bodies, `sh -c` strings,
 * here-doc bodies) stays in one reading. A hook process starts in 'new'; its allow() calls `nextReading(main)`,
 * which re-runs the guard's own main() once under 'master' (stdin is cached by `cachedStdin`); the re-run denies
 * and exits, or allows and returns. `opts.reading` on tokenize() selects one reading for that call (tests).
 * SHELL_TOKENIZE_READINGS=master pins a process to the master reading alone: it is how the tests measure what
 * master denies; any other value leaves both readings on.
 */
const MASTER_ONLY = process.env.SHELL_TOKENIZE_READINGS === 'master';
let currentReading = MASTER_ONLY ? 'master' : 'new';
let stdinCache = null;

function isMasterReading() { return currentReading === 'master'; }

/** Runs fn under the named reading ('master' or 'new') and restores the previous one. */
function withReading(reading, fn) {
  if (reading !== 'master' && reading !== 'new') throw new Error('unknown tokenizer reading: ' + reading);
  const previous = currentReading;
  currentReading = reading;
  try { return fn(); } finally { currentReading = previous; }
}

/** The stdin text, read once: a guard re-run under the second reading needs the same payload. */
function cachedStdin(read) {
  if (stdinCache === null) stdinCache = read();
  return stdinCache;
}

/**
 * Called from a hook's allow(): when this process has judged the command under the 'new' reading only, re-run the
 * guard's main() under 'master'. A deny in the re-run exits the process; an allow returns here and the caller exits 0.
 * An error in the re-run goes to `onError`, the guard's own outer-catch behaviour (the same code its tail runs), so the
 * error ends as it would on master for that guard: a deny where master denies (the PowerShell path of the commit guards),
 * otherwise the fail-open return.
 */
function nextReading(rerun, onError) {
  if (MASTER_ONLY || currentReading !== 'new') return;
  currentReading = 'master';
  try {
    rerun();
  } catch (error) {
    if (typeof onError === 'function') onError(error);
  }
}

/**
 * Reads an ANSI-C string `$'...'` whose opening `$'` starts at `startIdx`. Inside it a backslash
 * escapes the next character, so `\'` does not end the string (a plain `'...'` span cannot
 * hold a quote at all, which is why the two need separate readers). Returns `{ value, end, closed }`:
 * `value` is the string as bash expands it, `end` the index just past the closing quote, or
 * `command.length` when unterminated.
 *
 * The end is found first, pair by pair as bash's lexer does, and the content is decoded after.
 * Decoding follows bash (measured against bash 5.3): a NUL ends the string (`\0`, `\x00`, `\u0000`,
 * `\c@`, `\400`), so `$'git\x00' push` is the command `git`; `\c?` is DEL; `\c\\` is 0x1c; an escape
 * that does not decode (`\x` with no digit, `\z`, a code point above 0x10ffff) keeps its backslash.
 * `\u`/`\U` above 0x7f decode as in a UTF-8 locale (bash in the C locale keeps them literal); either
 * way the word holds a non-ASCII character and never equals a command name a guard looks for.
 */
const ANSI_C_SIMPLE = { a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };

function consumeAnsiCString(command, startIdx) {
  const n = command.length;
  const bodyStart = startIdx + 2;
  let j = bodyStart;
  while (j < n && command[j] !== "'") j += command[j] === '\\' ? 2 : 1;
  const closed = j < n;
  const body = command.slice(bodyStart, Math.min(j, n));
  let value = '';
  let ended = false; // a NUL was produced: the rest of the string is dropped, as bash does
  function emit(text) { if (!ended) value += text; }
  function emitCode(code) { if (code === 0) ended = true; else emit(String.fromCharCode(code)); }
  let i = 0;
  while (i < body.length) {
    if (body[i] !== '\\' || i + 1 >= body.length) { emit(body[i]); i++; continue; }
    const e = body[i + 1];
    let m;
    if (Object.prototype.hasOwnProperty.call(ANSI_C_SIMPLE, e)) {
      emit(ANSI_C_SIMPLE[e]);
      i += 2;
    } else if (/[0-7]/.test(e)) {
      m = /^[0-7]{1,3}/.exec(body.slice(i + 1, i + 4));
      emitCode(parseInt(m[0], 8) & 0xff);
      i += 1 + m[0].length;
    } else if (e === 'x' && (m = /^[0-9a-fA-F]{1,2}/.exec(body.slice(i + 2, i + 4)))) {
      emitCode(parseInt(m[0], 16));
      i += 2 + m[0].length;
    } else if ((e === 'u' || e === 'U') && (m = new RegExp('^[0-9a-fA-F]{1,' + (e === 'u' ? 4 : 8) + '}').exec(body.slice(i + 2, i + 10))) && parseInt(m[0], 16) <= 0x10ffff) {
      const cp = parseInt(m[0], 16);
      if (cp === 0) ended = true; else emit(String.fromCodePoint(cp));
      i += 2 + m[0].length;
    } else if (e === 'c' && i + 2 < body.length) {
      const ch = body[i + 2];
      if (ch === '?') { emitCode(0x7f); i += 3; }
      else if (ch === '\\') { emitCode(0x1c); i += 3; if (body[i] === '\\') i++; }
      else { emitCode(ch.toUpperCase().charCodeAt(0) & 0x1f); i += 3; }
    } else {
      emit('\\' + e); // an escape that does not decode keeps its backslash, as in bash
      i += 2;
    }
  }
  return { value, end: closed ? j + 1 : n, closed };
}

/**
 * Consumes a `$(...)`/backtick command-substitution span starting at
 * `startIdx` (the character right after the opening `$(`/backtick),
 * matching nested parens (for `$(...)`) and skipping over nested quotes so
 * an unmatched delimiter inside a quote inside the substitution does not
 * end it prematurely. Returns the index just past the matching closer, or
 * `command.length` if the span is unterminated (best-effort: never throws,
 * never loops forever — `i` strictly advances every iteration).
 *
 * Top-level backslash (#316 fix, found while adding substitution
 * surfacing): a bare `\"`/`\'` reached BEFORE this scan has entered any
 * quote span must NOT be read as opening one — mirroring `tokenize()`'s own
 * "outside quotes, backslash always escapes the very next character" rule
 * (see the module header, "Backslash-escape rules" — outside-quotes leg).
 * This is a genuine PRE-EXISTING defect, not new surfacing behaviour: a
 * realistic `sh -c "X=$(git commit -m \"Fixes #123\")"` (an escaped quote
 * INSIDE a substitution, itself inside an outer double-quoted `-c`
 * argument — a shape no case in this project's own oracle exercised before
 * #316) used to make this scan misread the escaped `\"` as a REAL quote
 * open, then run past the substitution's true closing `)` looking for a
 * closing quote that was never really there, corrupting both the outer
 * word boundary and the surfaced body. Checked empirically (this Task):
 * the pre-fix scan silently swallowed the substitution's real closing
 * paren AND the outer `-c` argument's own closing quote into one
 * mis-parsed span. No existing test in this project's own oracle exercises
 * a backslash inside a `$(...)` at this scan's own top level, so this fix
 * changes no currently-tested OUTER tokenization output — it only corrects
 * behaviour that was already wrong in previously-untested territory.
 */
function consumeParenSubstitution(command, startIdx, skipComments) {
  let i = startIdx;
  let depth = 1;
  let braceDepth = 0; // inside `${ ... }` a `#` is pattern text (`${y%% #*}`), never a comment (#911)
  const n = command.length;
  while (i < n && depth > 0) {
    const c = command[i];
    if (c === '\\' && i + 1 < n) { i += 2; continue; }
    // `$$` is the PID: its second `$` never opens an expansion, so `$${` leaves the counter alone.
    if (skipComments && c === '$' && command[i + 1] === '$') { i += 2; continue; }
    if (skipComments && c === '$' && command[i + 1] === '{') { braceDepth++; i += 2; continue; }
    if (skipComments && c === '}' && braceDepth > 0) { braceDepth--; i++; continue; }
    // #911 (opt-in, same mode as tokenize()'s `comments`): a `#` opening a word is a comment to the
    // end of the line, so an apostrophe or paren in it must not open a quote or change the depth.
    // Word start = the body's start, whitespace or a shell operator before it; `${#x}`, `$#`, `a#b`
    // have `{`, `$` or a word character before the `#` and stay ordinary text.
    if (skipComments && braceDepth === 0 && c === '#' && (i === startIdx || /[\s;&|()<>]/.test(command[i - 1]))) {
      while (i < n && command[i] !== '\n') i++;
      continue;
    }
    // `$'...'` is ANSI-C quoting: `\'` inside it is not a closer (the `$$` pair above already
    // consumed a PID's second `$`, so a `$'` reached here is a real opener).
    if (!isMasterReading() && c === '$' && command[i + 1] === "'") { i = consumeAnsiCString(command, i).end; continue; }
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
  // `closed` (#316) — true iff a real matching `)` was found (depth reached
  // 0); false when the span ran to the end of the string unterminated. A
  // caller uses this to know whether `end` itself points PAST a real closing
  // paren (so the body excludes it, `end - 1`) or is simply `command.length`
  // (so the body runs all the way to `end`, nothing to exclude) — see every
  // call site below, both the pre-existing ones and the new ones this Task
  // added.
  return { end: i, closed: depth === 0 };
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
  const closed = i < n; // found the closing backtick — see consumeParenSubstitution()'s own comment
  if (i < n) i++; // include the closing backtick
  return { end: i, closed };
}

/**
 * Applies the SAME double-quote backslash-escape rule `tokenize()`'s own
 * double-quote loop uses (the module header, "Backslash-escape rules" —
 * double-quotes leg: a backslash is stripped ONLY when immediately followed
 * by one of `$`, a backtick, `"`, another `\`, or a newline; every other
 * `\X` pair stays literal) to an arbitrary string. Used ONLY to re-derive
 * the escape-processed text of a `$(...)`/backtick substitution's OWN raw
 * span when that substitution sits INSIDE a double-quoted span (#316) — see
 * the call sites in `tokenize()` itself for the full "why" (byte-for-byte
 * parity with pre-#316 behaviour, and correctness for a caller's own
 * recursive re-tokenization of the surfaced body). Deliberately a FLAT,
 * single-pass rule applied to the whole raw span regardless of any further
 * nested `$(...)`/quote structure inside it — real bash's own recursive
 * quote-removal for a substitution nested inside a substitution nested
 * inside a double-quoted span is genuinely more intricate than this; this
 * function stays a heuristic approximation, consistent with the rest of
 * this module, not a claim of exhaustive correctness at arbitrary nesting
 * depth (no case in this project's own oracle needs more).
 */
function unescapeDoubleQuoteSpan(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    if (text[i] === '\\' && i + 1 < n) {
      const escaped = text[i + 1];
      if (escaped === '$' || escaped === '`' || escaped === '"' || escaped === '\\' || escaped === '\n') {
        out += escaped;
        i += 2;
        continue;
      }
    }
    out += text[i];
    i++;
  }
  return out;
}

/**
 * Scans `command[start, end)` for `$(...)`/backtick substitution spans and
 * pushes each one's INNER body (delimiters stripped) onto `substitutions`,
 * in order — used for a here-doc body (#316; see this module's own header,
 * "Here-doc bodies"). Deliberately simpler than the double-quote case in
 * `tokenize()` itself: no backslash-escape special-casing (see the header
 * comment for why that is a safe, over-cautious simplification, not an
 * oversight) and no word/token production of any kind — a here-doc body
 * contributes nothing to the OUTER token stream either way, only to this
 * side list.
 */
// A backtick body is never `$(( ))` arithmetic, even when its text starts with `(`: it is recorded
// on the list as a Set so a caller can tell the two apart (#908). The text alone is ambiguous, so
// the same text from a `$(...)` is treated as a backtick body too, which is the stricter reading.
function pushBacktickBody(substitutions, body) {
  substitutions.push(body);
  (substitutions.backtickBodies || (substitutions.backtickBodies = new Set())).add(body);
}

function scanForSubstitutions(command, start, end, substitutions, skipComments) {
  let j = start;
  while (j < end) {
    if (command[j] === '$' && command[j + 1] === '(') {
      const sub = consumeParenSubstitution(command, j + 2, skipComments);
      const bodyEnd = sub.closed ? sub.end - 1 : sub.end;
      substitutions.push(command.slice(j + 2, bodyEnd));
      j = sub.end;
      continue;
    }
    if (command[j] === '`') {
      const sub = consumeBacktickSubstitution(command, j + 1);
      const bodyEnd = sub.closed ? sub.end - 1 : sub.end;
      pushBacktickBody(substitutions, command.slice(j + 1, bodyEnd));
      j = sub.end;
      continue;
    }
    j++;
  }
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
function tryParseHeredocStartNew(command, startIdx) {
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

  // The delimiter is one shell word: its quote parts (`'..'`, `".."`, `$'..'`, `$".."`, a backslash) are removed and any
  // of them makes the body unexpanded. A delimiter read literally (`$'EOF'` as the text `$'EOF'`) never matches its
  // terminator line, and the unterminated body would then swallow every later command.
  let delim = '';
  let quoted = false;
  while (i < n && !/\s/.test(command[i]) && !';&|<>'.includes(command[i])) {
    const d = command[i];
    // A command substitution is part of the delimiter word, taken literally: its parens do not end the word.
    if (d === '$' && command[i + 1] === '(') {
      const sub = consumeParenSubstitution(command, i + 2, true);
      delim += command.slice(i, sub.end);
      i = sub.end;
    } else if (d === '`') {
      const sub = consumeBacktickSubstitution(command, i + 1);
      delim += command.slice(i, sub.end);
      i = sub.end;
    } else if (d === '$' && command[i + 1] === "'") {
      quoted = true;
      const ansi = consumeAnsiCString(command, i);
      if (!ansi.closed) return null; // unterminated quote in the delimiter itself — bail, treat as literal
      delim += ansi.value;
      i = ansi.end;
    } else if (d === '"' || d === "'" || (d === '$' && command[i + 1] === '"')) {
      quoted = true; // #316 — see this module's own header, "Here-doc bodies"
      const quote = d === '$' ? '"' : d;
      i += d === '$' ? 2 : 1;
      while (i < n && command[i] !== quote) {
        // Inside double quotes bash removes a backslash only before $, a backtick, ", \ and a newline.
        if (quote === '"' && command[i] === '\\' && i + 1 < n && '$`"\\\n'.includes(command[i + 1])) {
          delim += command[i + 1];
          i += 2;
          continue;
        }
        delim += command[i];
        i++;
      }
      if (i >= n) return null; // unterminated quote in the delimiter itself — bail, treat as literal
      i++; // skip closing quote
    } else if (d === '\\' && i + 1 < n) {
      quoted = true;
      delim += command[i + 1];
      i += 2;
    } else {
      delim += d;
      i++;
    }
  }
  if (delim === '') return null;
  return { delim, stripTabs, quoted, nextIndex: i };
}

/** The master reading of a here-doc start: the delimiter word is read as written, with no quote removal beyond one quoted span. */
function tryParseHeredocStartMaster(command, startIdx) {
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
  let quoted = false;
  if (c === '"' || c === "'") {
    quoted = true; // #316 — see this module's own header, "Here-doc bodies"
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
  return { delim, stripTabs, quoted, nextIndex: i };
}

function tryParseHeredocStart(command, startIdx) {
  return isMasterReading() ? tryParseHeredocStartMaster(command, startIdx) : tryParseHeredocStartNew(command, startIdx);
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
 * from. `heredocsOut` (#357) receives one `{delim, quoted, body,
 * precedingWords}` record per queued here-doc, terminated or not — see the
 * module header, "Here-doc body SURFACING, whole".
 */
function consumeHeredocBodies(command, afterNewlineIdx, pending, substitutions, heredocsOut, skipComments) {
  const n = command.length;
  let i = afterNewlineIdx;
  for (let k = 0; k < pending.length; k++) {
    const { delim, stripTabs, quoted, precedingWords } = pending[k];
    const isLast = k === pending.length - 1;
    const bodyStart = i; // #316 — remember where THIS here-doc's own body begins
    for (;;) {
      const nlIdx = command.indexOf('\n', i);
      const lineEnd = nlIdx === -1 ? n : nlIdx;
      const line = command.slice(i, lineEnd);
      const compareLine = stripTabs ? line.replace(/^\t+/, '') : line;
      if (compareLine === delim) {
        // #316 — an UNQUOTED delimiter's body still expands substitutions;
        // a QUOTED one suppresses them entirely (see this module's own
        // header, "Here-doc bodies"). Scanned BEFORE `i` advances past the
        // terminator line, so [bodyStart, i) is exactly the body content,
        // excluding the terminator line itself.
        if (!quoted) scanForSubstitutions(command, bodyStart, i, substitutions, skipComments);
        // #357 — the body TEXT itself, quoted or not (see the module
        // header, "Here-doc body SURFACING, whole").
        heredocsOut.push({ delim, quoted, body: command.slice(bodyStart, i), precedingWords: precedingWords || [] });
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
        // Unterminated — consume to end of string, fail-open direction. The
        // body scanned here (#316) is everything from bodyStart to the end
        // of the string, the same fail-open-toward-checking-more direction
        // as everywhere else in this module.
        if (!quoted) scanForSubstitutions(command, bodyStart, n, substitutions, skipComments);
        heredocsOut.push({ delim, quoted, body: command.slice(bodyStart, n), precedingWords: precedingWords || [] });
        i = n;
        break;
      }
      i = nlIdx + 1; // this whole line is body content — swallow it and its newline, keep scanning
    }
    if (i >= n) break; // nothing left on which any remaining queued here-doc could match
  }
  return i;
}

/**
 * Scans `tokens` (the in-progress token array `tokenize()` has built SO
 * FAR) backward for the last `{type: 'op', ...}` entry and returns the
 * escape-processed `value` of every `{type: 'word', ...}` entry after it,
 * in order — exactly the word list `groupSegments()` would later put in the
 * STILL-OPEN simple command at this point, without re-deriving
 * `groupSegments()`'s own cutting logic a second time (#357; see the
 * module header, "Here-doc body SURFACING, whole", for why a here-doc
 * needs this and what it is used for).
 */
function wordsSinceLastOpValues(tokens) {
  let start = 0;
  for (let k = tokens.length - 1; k >= 0; k--) {
    if (tokens[k].type === 'op') {
      start = k + 1;
      break;
    }
  }
  const out = [];
  for (let k = start; k < tokens.length; k++) {
    if (tokens[k].type === 'word') out.push(tokens[k].value);
  }
  return out;
}

/**
 * Quote-aware, here-doc-aware tokenizer. Returns a flat array of
 * `{type: 'op', value}` / `{type: 'word', value}` entries. See the header
 * comment for the full contract.
 *
 * Comments (#908, on for every caller since #1240): a `#` that opens a word, outside quotes, starts a
 * comment to the end of the line, as in a POSIX shell. Its characters are dropped from the stream (an
 * apostrophe or a `<<` in it neither flips the quoting nor opens a here-doc) and the texts are exposed as
 * `tokens.comments`, so a caller can still scan them. `opts.comments === false` turns it off.
 * `$'...'` is read as ANSI-C quoting (`consumeAnsiCString`): a backslash escapes the next character.
 */
function tokenize(command, opts) {
  if (opts && opts.reading && opts.reading !== currentReading) {
    return withReading(opts.reading, () => tokenize(command, Object.assign({}, opts, { reading: undefined })));
  }
  const tokens = [];
  let word = null; // string | null — null means "no word currently open"
  let wordStart = null; // index in `command` where the OPEN word began — see
  // `raw` below; re-armed every iteration the word is closed, so it always
  // names the position of whichever char actually opens the next word,
  // regardless of which branch (quote, backslash, substitution, plain char)
  // turns out to be the one that does it.
  let pendingHeredocs = []; // queued {delim, stripTabs, quoted, precedingWords} entries awaiting their bodies
  const substitutions = []; // #316 — every $(...)/backtick body surfaced at THIS level, in order
  const heredocs = []; // #357 — every here-doc's own {delim, quoted, body, precedingWords}, in order
  const comments = []; // the comment texts, in order
  // A comment is a comment for every guard: a heredoc opener or a quote inside one must never change what the next line is.
  const skipComments = isMasterReading() ? !!(opts && opts.comments) : !(opts && opts.comments === false);
  let braceDepth = 0; // open `${` expansions: a `#` inside one is pattern text, not a comment (#911)
  // True from the opening word of a `((` arithmetic command until the word that closes it: `#` is no comment in there.
  let inArith = false;
  const n = command.length;
  let i = 0;

  function flushWord() {
    if (word !== null) {
      // `raw` is the UNPROCESSED source slice that produced `value` — quote
      // characters, backslashes and all, exactly as written on the command
      // line. It exists so a caller can ALSO test the pre-escape-processing
      // text of a token (`gitlab-fence.cjs`'s secrets-path leg does this,
      // #278): POSIX escape rules can legitimately erase information a raw
      // substring test would still catch (outside quotes, an unquoted
      // backslash always consumes itself AND makes the following character
      // literal — see the plain backslash branch below — which is exactly
      // why an unquoted Windows path's `\` separators disappear from
      // `value` even once double-quote handling is POSIX-correct; `raw`
      // still carries them). `word`/`wordStart` already span exactly the
      // characters that built this one token — including all its quoted
      // and unquoted parts — so a single slice at flush time is both
      // sufficient and exact, no separate tracking needed.
      const raw = command.slice(wordStart, i);
      const last = tokens[tokens.length - 1];
      if (!inArith && raw.startsWith('((') && !raw.endsWith('))') && (!last || last.type === 'op')) inArith = true;
      else if (inArith && raw.endsWith('))')) inArith = false;
      tokens.push({ type: 'word', value: word, raw });
      word = null;
      wordStart = null;
    }
  }
  function appendToWord(s) {
    word = (word === null ? '' : word) + s;
  }
  function pushOp(value, len) {
    flushWord();
    tokens.push({ type: 'op', value });
    if (value === '\n') inArith = false;
    i += len;
  }

  while (i < n) {
    if (word === null) wordStart = i;
    const c = command[i];
    const c2 = command[i + 1];

    // `#` opens a comment where a word would start. `(` and `)` are shell metacharacters that this tokenizer keeps in a
    // word, so a lone bare `(` or a run of bare `)` counts as no word (`(# note`). That is decided from the SOURCE span
    // of the open word, never its decoded value: a quoted, escaped or ANSI-C paren is a word character (`echo ")"#x`),
    // and inside a `((` arithmetic command `#` is no comment (`inArith`): where it is ambiguous the `#` stays text.
    // Master reading: only a `#` where no word is open, and only when the caller asked for comments.
    const startsComment = isMasterReading()
      ? word === null
      : !inArith && (word === null || /^(\(|\)+)$/.test(command.slice(wordStart, i)));
    if (skipComments && c === '#' && startsComment && braceDepth === 0) {
      let j = i;
      while (j < n && command[j] !== '\n') j++;
      comments.push(command.slice(i, j));
      i = j;
      continue;
    }

    if (!isMasterReading() && c === '$' && c2 === "'") {
      const ansi = consumeAnsiCString(command, i);
      appendToWord(ansi.value);
      i = ansi.end;
      continue;
    }

    if (c === '"' || c === "'") {
      const quote = c;
      i++;
      let content = '';
      while (i < n && command[i] !== quote) {
        if (quote === '"' && command[i] === '\\' && i + 1 < n) {
          const escaped = command[i + 1];
          // POSIX double-quote escaping: a backslash retains its special
          // (escaping) meaning ONLY when immediately followed by one of
          // `$`, a backtick, `"`, another `\`, or a newline — those five,
          // and nothing else (#278; this branch used to unconditionally
          // eat ANY `\X` pair here, which is the outside-quotes rule, not
          // the double-quote one — see the plain-backslash branch further
          // below for that correct outside-quotes behaviour, kept
          // unchanged). Getting this wrong is exactly how a quoted Windows
          // path's `\` separators used to vanish: `"C:\dev\...\secrets\..."`
          // would lose every backslash before an ordinary letter, so the
          // resulting token no longer named a path under the secrets
          // directory at all, even though a real POSIX shell — where this
          // same rule already holds — preserves every one of those
          // backslashes literally and opens the real file.
          if (escaped === '$' || escaped === '`' || escaped === '"' || escaped === '\\' || escaped === '\n') {
            content += escaped;
            i += 2;
            continue;
          }
          // Not one of the five: the backslash has no special meaning
          // inside double quotes here, and stays a literal character —
          // pushed on its own so the very next loop iteration reprocesses
          // `escaped` as an ordinary character (correctly handling the
          // (astronomically unlikely, but not disallowed) case where
          // `escaped` is itself a backslash starting a NEW two-character
          // look-ahead, e.g. `\` followed by `\$`).
          content += command[i];
          i++;
          continue;
        }
        // #316 — command substitution INSIDE a double-quoted span. Real
        // POSIX still performs `$(...)`/backtick substitution here (only
        // word-splitting/pathname expansion are suppressed by the quotes,
        // not substitution itself) — see this module's own header,
        // "Substitution surfacing", for the full account, including why
        // this delegates to the SAME consume*Substitution() helpers the
        // unquoted case already uses rather than a naive scan for the next
        // `"`. Deliberately gated on `quote === '"'`: a single-quoted span
        // suppresses substitution entirely and must never reach here (it
        // cannot: this whole branch lives inside the `quote === '"'`
        // backslash-escape check above it, but is re-stated here as an
        // explicit condition since it is reached by a DIFFERENT path than
        // that escape check). The substitution's own RAW span is run
        // through `unescapeDoubleQuoteSpan()` (below) — the outer
        // double-quote layer's escaping applies uniformly across its WHOLE
        // content, substitution included, so a `\"` inside the substitution
        // (e.g. `"$(git commit -m \"Fixes #123\")"`) must be resolved to a
        // literal `"` the SAME way it would be immediately outside the
        // substitution, both for the outer word's `value` (byte-for-byte
        // parity with what pre-#316 code — which had no $(...) awareness
        // inside double quotes at all and simply ran the WHOLE span through
        // this same escape rule — already produced) and for the surfaced
        // BODY a caller recurses into (a caller's fresh re-tokenization of
        // a body that still carried a literal backslash would misread
        // `\"Fixes` as one non-splitting word instead of real quote syntax,
        // truncating a collected message at the first whitespace — found
        // empirically while adding this Task's own test case).
        if (quote === '"' && command[i] === '$' && command[i + 1] === '(') {
          const subStart = i + 2;
          const sub = consumeParenSubstitution(command, subStart, skipComments);
          const bodyEnd = sub.closed ? sub.end - 1 : sub.end;
          const processedBody = unescapeDoubleQuoteSpan(command.slice(subStart, bodyEnd));
          substitutions.push(processedBody);
          content += '$(' + processedBody + (sub.closed ? ')' : '');
          i = sub.end;
          continue;
        }
        if (quote === '"' && command[i] === '`') {
          const subStart = i + 1;
          const sub = consumeBacktickSubstitution(command, subStart);
          const bodyEnd = sub.closed ? sub.end - 1 : sub.end;
          const processedBody = unescapeDoubleQuoteSpan(command.slice(subStart, bodyEnd));
          pushBacktickBody(substitutions, processedBody);
          content += '`' + processedBody + (sub.closed ? '`' : '');
          i = sub.end;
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
        i = consumeHeredocBodies(command, i + 1, pendingHeredocs, substitutions, heredocs, skipComments);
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
      const subStart = i + 2;
      const sub = consumeParenSubstitution(command, subStart, skipComments);
      const bodyEnd = sub.closed ? sub.end - 1 : sub.end; // #316 — surface the inner body
      substitutions.push(command.slice(subStart, bodyEnd));
      appendToWord(command.slice(i, sub.end));
      i = sub.end;
      continue;
    }
    if (c === '`') {
      const subStart = i + 1;
      const sub = consumeBacktickSubstitution(command, subStart);
      const bodyEnd = sub.closed ? sub.end - 1 : sub.end; // #316 — surface the inner body
      pushBacktickBody(substitutions, command.slice(subStart, bodyEnd));
      appendToWord(command.slice(i, sub.end));
      i = sub.end;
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
        // #357 — captured AFTER flushWord() so a word glued directly onto
        // the operator (`cat >file<<EOF`, no separating space) is already
        // in `tokens` and therefore included — see the module header,
        // "Here-doc body SURFACING, whole".
        const precedingWords = wordsSinceLastOpValues(tokens);
        pendingHeredocs.push({ delim: heredoc.delim, stripTabs: heredoc.stripTabs, quoted: heredoc.quoted, precedingWords });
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

    if (skipComments) {
      // `$$` is the PID: the `{` after it is literal, so consume the pair (a `$$(` is left to the
      // substitution branch above, which reads the second `$`).
      if (c === '$' && c2 === '$' && command[i + 2] !== '(') {
        appendToWord('$$');
        i += 2;
        continue;
      }
      if (c === '$' && c2 === '{') braceDepth++;
      else if (c === '}' && braceDepth > 0) braceDepth--;
    }
    appendToWord(c);
    i++;
  }
  flushWord();
  // #316 — attach the surfaced substitution-body list as an own property of
  // the returned array, not a changed return SHAPE: every existing caller
  // that indexes/iterates/JSON.stringifies `tokens` is unaffected (a
  // non-index own property is invisible to all three), and
  // `collectSubstitutions()` below is the one accessor a caller actually
  // uses. See this module's own header, "Substitution surfacing".
  tokens.substitutions = substitutions;
  // #357 — attach the surfaced here-doc list the same additive way; see
  // this module's own header, "Here-doc body SURFACING, whole".
  tokens.heredocs = heredocs;
  tokens.comments = comments;
  return tokens;
}

/**
 * Cuts a token stream into "simple commands" (arrays of word strings) at
 * each operator boundary. `field` selects which per-token string ends up in
 * the returned arrays — `'value'` (the default, and the only thing every
 * caller needed before #278) is the escape-processed word; `'raw'` is its
 * unprocessed source-text counterpart (see `tokenize()`'s own `flushWord()`
 * comment for why it exists). Calling this twice on the SAME `tokens` array
 * with the two different field names yields two segment arrays that are
 * shape-for-shape identical (same segment count, same per-segment token
 * count, same order) — only the strings inside differ — so a caller that
 * needs both (`gitlab-fence.cjs`'s secrets-path leg) can zip them by index
 * without re-tokenizing.
 */
function groupSegments(tokens, field) {
  const key = field === 'raw' ? 'raw' : 'value';
  const segments = [];
  let current = [];
  for (const t of tokens) {
    if (t.type === 'op') {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push(t[key]);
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
 * Returns every `$(...)`/backtick substitution BODY (delimiters stripped)
 * `tokenize()` surfaced for this command text — from ordinary unquoted
 * text, from inside a double-quoted span, and from the body of an
 * UNQUOTED-delimiter here-doc; NEVER from inside a single-quoted span or a
 * QUOTED-delimiter here-doc (real POSIX suppresses substitution in both) —
 * see `tokenize()`'s own header, "Substitution surfacing" / "Here-doc
 * bodies", for the full account (#316). Flat, order-of-appearance,
 * independent of which token/segment/here-doc a body came from: a
 * substitution runs wherever it appears, regardless of position, so a
 * caller recurses into every one of these the same way, uniformly — feed
 * each body back through `tokenize()`/`groupSegments()`/this same
 * accessor, recursively, bounded by the CALLER's own `MAX_RECURSION_DEPTH`
 * (this module has no opinion on that bound — see the header comment).
 */
/** True when `body` was surfaced from a backtick substitution (see pushBacktickBody). */
function isBacktickBody(tokens, body) {
  const set = tokens && tokens.substitutions && tokens.substitutions.backtickBodies;
  return !!set && set.has(body);
}

function collectSubstitutions(tokens) {
  return (tokens && tokens.substitutions) || [];
}

/**
 * Returns every here-doc `{delim, quoted, body, precedingWords}` record
 * `tokenize()` surfaced for this command text, in encounter order — see
 * this module's own header, "Here-doc body SURFACING, whole" (#357), for
 * the full account of what each field means and its known limits.
 */
function collectHeredocs(tokens) {
  return (tokens && tokens.heredocs) || [];
}

// ---------------------------------------------------------------------------
// The shape allow-list of the heredoc exemption (TOOL-CRED-24..28, TOOL-HOOKS-17).
//
// A heredoc body is data, not judged, ONLY when its opener line is one of three exact shapes (S1
// `cat`/`tee` to a file, S2 `git commit -F -`, S3 `git commit -m "$(cat <<'DELIM'`) and the text
// around it passes the context rules. This works on the RAW text with plain line and character
// rules and never asks the tokenizer where a body starts: a rule that parsed the shell to find
// "the dangerous case" was found incomplete four times, a closed list of strict shapes cannot be.
// Everything else is judged, fail closed. The fence and both guards call it; never copy it.
// ---------------------------------------------------------------------------

const PLAIN_CLASS = 'A-Za-z0-9._/@%+=:,-';
const PLAIN_RUN_RE = new RegExp('[' + PLAIN_CLASS + ']+', 'y');
// An opener line holds printable ASCII, spaces and tabs only (no CR, no other control character).
const OPENER_CHARS_RE = /^[\t\x20-\x7e]*$/;
const IDENTITY_ASSIGN_RE = /^(GIT_AUTHOR_NAME|GIT_AUTHOR_EMAIL|GIT_COMMITTER_NAME|GIT_COMMITTER_EMAIL)=[A-Za-z0-9._/@%+=:,-]+$/;
// S3 opener, whole line: [assignments] git commit [plain words] -m "$(cat <<'DELIM'
const S3_OPENER_RE = new RegExp(
  '^[ \\t]*((?:[A-Za-z_]+=[' + PLAIN_CLASS + ']+[ \\t]+)*)git[ \\t]+commit((?:[ \\t]+[' + PLAIN_CLASS + ']+)*)' +
  '[ \\t]+-m[ \\t]+"\\$\\(cat[ \\t]+<<(-?)([\'"])([' + PLAIN_CLASS + ']+)\\4[ \\t]*$');
// The line after an S3 terminator: `)"` at the line start, then blanks and plain words only.
const S3_CLOSE_RE = new RegExp('^\\)"(?:[ \\t]+[' + PLAIN_CLASS + ']+)*[ \\t]*$');
// Before an opener line none of these may occur (TOOL-CRED-28): they could hide a heredoc operator,
// a quoted span or a comment that the tokenizer and the shell read differently.
const CONTEXT_BAN_RE = /['"`\\#$<{}()]/;
const GROUPING_WORDS = new Set(['if', 'then', 'elif', 'else', 'fi', 'while', 'until', 'for', 'do', 'done', 'case', 'esac', 'select', 'function', 'coproc']);

// Parses a simple opener line (S1 or S2). Returns { words, redirs, heredocs } or null for any
// character or construct outside the shape.
function lexSimpleOpener(line) {
  const words = [];
  const heredocs = [];
  let redirs = 0;
  let i = 0;
  while (i < line.length) {
    const c = line[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    // A digit right before a redirection operator is a file-descriptor prefix (`2>`, `3<<`): not a shape.
    const prevIsDigit = i > 0 && line[i - 1] >= '0' && line[i - 1] <= '9';
    if (c === '<') {
      const m = /^<<(-?)(?:'([A-Za-z0-9._/@%+=:,-]+)'|"([A-Za-z0-9._/@%+=:,-]+)")/.exec(line.slice(i));
      if (!m || prevIsDigit) return null;
      i += m[0].length;
      // The delimiter ends at its closing quote: a glued character would extend the shell's delimiter word.
      if (i < line.length && line[i] !== ' ' && line[i] !== '\t') return null;
      heredocs.push({ delim: m[2] !== undefined ? m[2] : m[3], stripTabs: m[1] === '-' });
      continue;
    }
    if (c === '>') {
      if (prevIsDigit) return null;
      i += line[i + 1] === '>' ? 2 : 1;
      while (line[i] === ' ' || line[i] === '\t') i++;
      PLAIN_RUN_RE.lastIndex = i;
      const m = PLAIN_RUN_RE.exec(line);
      if (!m) return null;
      i += m[0].length;
      redirs++;
      continue;
    }
    PLAIN_RUN_RE.lastIndex = i;
    const m = PLAIN_RUN_RE.exec(line);
    if (!m) return null;
    words.push(m[0]);
    i += m[0].length;
  }
  return { words, redirs, heredocs };
}

// Counts the leading identity assignments (each GIT_AUTHOR_*/GIT_COMMITTER_* name at most once) in
// front of the `git` word; null when another word stands there, a name repeats or `git` is absent.
function takeIdentityAssignments(words) {
  const seen = new Set();
  let n = 0;
  while (n < words.length && words[n] !== 'git') {
    const m = IDENTITY_ASSIGN_RE.exec(words[n]);
    if (!m || seen.has(m[1])) return null;
    seen.add(m[1]);
    n++;
  }
  return n < words.length ? n : null;
}

/** The shape of one opener line: { delim, stripTabs, s3 } or null when it matches none of S1-S3. */
function matchOpenerLine(line) {
  if (!OPENER_CHARS_RE.test(line)) return null;
  const s3 = S3_OPENER_RE.exec(line);
  if (s3) {
    const prefix = s3[1].split(/[ \t]+/).filter((w) => w !== '');
    if (prefix.length > 0 && takeIdentityAssignments(prefix.concat('git')) !== prefix.length) return null;
    return { delim: s3[5], stripTabs: s3[3] === '-', s3: true };
  }
  const lex = lexSimpleOpener(line);
  if (!lex || lex.heredocs.length !== 1) return null;
  const { words, redirs, heredocs } = lex;
  const shape = { delim: heredocs[0].delim, stripTabs: heredocs[0].stripTabs, s3: false };
  if (words[0] === 'cat' || words[0] === 'tee') {
    if (redirs > 1) return null;
    // `tee` takes `-a` as its only option; every other word is a plain file name.
    if (words[0] === 'tee' && words.some((w) => w.startsWith('-') && w !== '-a')) return null;
    return shape;
  }
  // S2: [identity assignments] git commit [plain words] with the pair `-F -`, and no redirection.
  const g = takeIdentityAssignments(words);
  if (g === null || redirs !== 0 || words[g + 1] !== 'commit') return null;
  const rest = words.slice(g + 2);
  const f = rest.indexOf('-F');
  return f !== -1 && rest[f + 1] === '-' ? shape : null;
}

/**
 * The ONE allow-list of exempt heredoc bodies (TOOL-CRED-24..28). Takes the raw text of one command
 * string and returns the character ranges `{ start, end }` (end exclusive) of the heredoc bodies that
 * are not judged by the push guard, the commit guard and the fence's glob rule: the lines after an
 * opener line of shape S1/S2/S3 up to its exact terminator line. Returns [] when no opener matches or
 * when the text around the heredocs holds grouping or compound syntax (TOOL-CRED-28).
 */
function exemptHeredocBodies(commandText) {
  if (typeof commandText !== 'string' || commandText.indexOf('<<') === -1) return [];
  const lines = commandText.split('\n');
  const starts = [];
  let off = 0;
  for (const l of lines) { starts.push(off); off += l.length + 1; }
  const endOf = (j) => starts[j] + lines[j].length;

  const accepted = []; // { opener, bodyStart, bodyEnd, term, close }: line indexes and body offsets
  // Linear time (a hostile command may hold tens of thousands of openers, with equal or distinct
  // delimiters): ONE pass indexes, per delimiter form (word, strip-tabs flag), the ascending line
  // positions where a line equals it; the first terminator after an opener is then a binary search.
  // The banned-character scan reads only text not read before.
  let plainIdx = null; // line text -> line positions
  let tabIdx = null; // line text without leading tabs -> line positions
  const buildIndex = () => {
    plainIdx = new Map();
    tabIdx = new Map();
    const add = (m, key, j) => { const a = m.get(key); if (a) a.push(j); else m.set(key, [j]); };
    for (let j = 0; j < lines.length; j++) {
      add(plainIdx, lines[j], j);
      add(tabIdx, lines[j].replace(/^\t+/, ''), j);
    }
  };
  // First line position > after whose text equals the delimiter form, or -1.
  const firstTerminatorAfter = (delim, stripTabs, after) => {
    if (!plainIdx) buildIndex();
    const pos = (stripTabs ? tabIdx : plainIdx).get(delim);
    if (!pos) return -1;
    let lo = 0;
    let hi = pos.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pos[mid] > after) hi = mid; else lo = mid + 1; }
    return lo < pos.length ? pos[lo] : -1;
  };
  let from = 0; // end of the last accepted heredoc: the text before it was already found clean
  let banned = false; // text before the current opener holds a banned character (stays so for every later opener)
  let k = 0;
  while (k < lines.length) {
    const shape = lines[k].indexOf('<<') === -1 ? null : matchOpenerLine(lines[k]);
    let cand = null;
    if (shape) {
      const j = firstTerminatorAfter(shape.delim, shape.stripTabs, k);
      // the FIRST line equal to the delimiter ends the body, whatever follows it
      if (j !== -1 && (!shape.s3 || (j + 1 < lines.length && S3_CLOSE_RE.test(lines[j + 1])))) {
        cand = { opener: k, bodyStart: starts[k + 1], bodyEnd: starts[j], term: j, close: shape.s3 ? j + 1 : -1 };
      }
    }
    if (!cand) { k++; continue; }
    // TOOL-CRED-28: the text before the opener line, outside the earlier accepted heredocs, must hold
    // none of the banned characters. Text before `from` was already checked clean.
    if (!banned && CONTEXT_BAN_RE.test(commandText.slice(from, starts[k]))) banned = true;
    const last = cand.close === -1 ? cand.term : cand.close;
    if (!banned) {
      accepted.push(cand);
      from = endOf(last);
    }
    k = last + 1;
  }
  if (accepted.length === 0) return [];

  // TOOL-CRED-28, last item: the text outside the exempt bodies, apart from S3's fixed `"$(` and `)"`,
  // holds no grouping or compound syntax.
  let outside = '';
  from = 0;
  for (const a of accepted) {
    let head = commandText.slice(from, a.bodyStart);
    if (a.close !== -1) head = head.replace(/"\$\((?=cat[ \t]+<<[^\n]*\n$)/, '');
    outside += head;
    from = a.bodyEnd;
    if (a.close !== -1) {
      outside += commandText.slice(from, starts[a.close]); // the terminator line stays
      outside += commandText.slice(starts[a.close] + 2, endOf(a.close)); // the close line loses its `)"`
      from = endOf(a.close);
    }
  }
  outside += commandText.slice(from);
  if (/[{}()]/.test(outside)) return [];
  const runs = outside.match(new RegExp('[_' + PLAIN_CLASS + ']+', 'g')) || [];
  if (runs.some((w) => GROUPING_WORDS.has(w))) return [];
  return accepted.map((a) => ({ start: a.bodyStart, end: a.bodyEnd }));
}

/** `commandText` with every exempt heredoc body (exemptHeredocBodies) cut out: the view of a guard that never judges them. */
function stripExemptHeredocBodies(commandText) {
  let out = '';
  let from = 0;
  for (const r of exemptHeredocBodies(commandText)) { out += commandText.slice(from, r.start); from = r.end; }
  return out + commandText.slice(from);
}

module.exports = {
  withReading,
  cachedStdin,
  nextReading,
  exemptHeredocBodies,
  stripExemptHeredocBodies,
  ENV_ASSIGN_RE,
  tokenize,
  groupSegments,
  commandBasename,
  collectSubstitutions,
  isBacktickBody,
  collectHeredocs,
};

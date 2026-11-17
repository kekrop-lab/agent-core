// VENDORED from agent-core@v2.35.0 — do not edit here; open a task in agent-core
/*
 * powershell-tokenize - the shared PowerShell command tokenizer, the
 * counterpart of `shell-tokenize.cjs` for the PowerShell tool (#900, parent
 * #897). A hook that guards the PowerShell tool requires this module the same
 * way a Bash hook requires `shell-tokenize.cjs` + `command-resolve.cjs`; it
 * owns the PowerShell SYNTAX only and decides nothing about what is allowed.
 *
 * API (CommonJS, built-ins only, no third-party dependency):
 *
 *   analyse(text) -> { ok: true,  commands: Command[], nested: Nested[],
 *                      assignments: Assignment[] }
 *                  | { ok: false, reason: string }
 *
 *     `ok: false` means the text could not be analysed statically. The
 *     consumer decides what that means; the PowerShell guards DENY (the
 *     opposite of the Bash family's fail-open, see below).
 *
 *     Command = { name, base, args, raw, web, via, computed }
 *       name  the command word as PowerShell resolves it (quotes and
 *             backtick escapes removed)
 *       base  `name` reduced to what decides its identity: lowercased,
 *             directory and module qualifier (`Microsoft.PowerShell.Utility\`)
 *             removed, a trailing `.exe` removed. Empty for a quoted
 *             string in command position without `&` (an expression, not a
 *             command; its raw text is still reported so a path reference
 *             inside it is not lost).
 *       args  dequoted argument words; a `Start-Process -ArgumentList`
 *             list is expanded into its elements
 *       raw   the source text of every word of the statement, command word
 *             included (the escape-free view for path matching)
 *       web   true when `base` is a web command (see WEB_COMMANDS)
 *       via   'direct' | 'call-operator' | 'start-process'
 *       computed  true for a web command with a computed (non-literal)
 *             argument: a variable, subexpression, parenthesised expression
 *             or splat, other than the value of a parameter that never
 *             carries a URL (`-Headers`, `-Body`, `-OutFile`, ...)
 *     Assignment = { name, value, dynamic, at }
 *       a `$env:NAME = 'value'` / `$NAME='value'` assignment statement (the
 *       guards read the commit identity and the inline token from these).
 *       name is the variable as written (`env:GIT_AUTHOR_NAME`), value the
 *       dequoted first word on the right, dynamic true when that word is
 *       computed (a variable, subexpression) or the right side is not a
 *       single word, at the number of commands collected before this
 *       statement, so a guard can tell an assignment from a later command.
 *     Nested = { dialect: 'sh', command }
 *       a `bash -c` / `sh -c` string that this module cannot tokenize (it is
 *       not PowerShell); the consumer evaluates it with its Bash pipeline.
 *
 * What is resolved: single quotes (literal, `''` escape), double quotes
 * (backtick escapes, `""` escape, `$()` bodies), the smart quotes PowerShell
 * also accepts, backtick escapes and line continuation, here-strings,
 * comments, `;` `|` `||` `&&` newline and a lone `&` as separators, the `&`
 * call operator and `.` dot-sourcing, `$()` / `@()` / `()` subexpressions and
 * `{}` script blocks and `@{}` hashtables (their bodies are analysed as
 * commands of their own), `$x = <command>` assignment prefixes, `--%`,
 * `Start-Process <exe> -ArgumentList ...`, `Invoke-Expression` / `iex` of a
 * literal string, and the nested shells `pwsh` / `powershell` (`-c`,
 * `-Command`, `-EncodedCommand`, or a positional command), `cmd /c`
 * (analysed as PowerShell text, which covers `&`, `|` and double quotes), and
 * `bash` / `sh` / `zsh` / `dash` / `ksh` `-c` (reported in `nested`).
 *
 * Command names are matched case-insensitively, as PowerShell resolves them.
 *
 * UNANALYSABLE -> `ok: false` (a decided design point, not an oversight):
 * an unterminated quote / here-string / comment / bracket, an unmatched
 * closer, a call operator whose target is computed at run time (`& $cmd`,
 * `& (Get-Command x)`), `Invoke-Expression` without a literal string
 * (including one fed by the pipeline), a `Start-Process` whose target cannot
 * be read, an undecodable `-EncodedCommand`, a nested shell reading its
 * commands from stdin, and nesting deeper than MAX_RECURSION_DEPTH. The Bash
 * guards fail open because a guard that dies breaks every call and the
 * guarded class is narrow; PowerShell reaches a command through variables,
 * `Invoke-Expression`, script blocks and aliases, so a command this module
 * cannot read is exactly where a guarded one can sit.
 *
 * An array argument (`'a', 'b'`, `'a','b'`, `@('a','b')`, a comma followed
 * by a line break, a nested `@(...)`) contributes every item to `args`; an
 * `@(...)` that cannot be rebuilt into items is unanalysable when a launcher
 * receives it. Any executable named `pwsh*` or `powershell*` is a launcher. A
 * nested shell whose command text is computed (`pwsh -c $cmd`) is unanalysable.
 *
 * A wildcard (`*`, `?`, `[`) in an invocation target - a command word, the
 * target of `&` / `.`, a Start-Process program, a nested launcher's command
 * word - is unanalysable; a wildcard in an ordinary argument is not.
 *
 * A `pwsh` / `powershell` flag outside the two fixed lists below
 * (PS_VALUE_FLAGS, PS_SWITCH_FLAGS) is unanalysable, and every failure of this
 * module, a stack overflow included, comes back as `ok: false`, never as an
 * exception (the consumer must not be able to fail open on it).
 *
 * Deliberate limits, named (they are the facts' list of what is not caught):
 * a command hidden inside a script file (`pwsh -File x.ps1`, `.\x.ps1`); a
 * `bash -c` string that itself starts `pwsh -c` (the consumer's Bash pipeline
 * does not resolve PowerShell); alias or function indirection (`Set-Alias x
 * irm`); .NET clients (`[System.Net.WebClient]`) and `Start-BitsTransfer`;
 * `wsl <cmd>` and `Invoke-Command ([scriptblock]::Create(...))`; a computed
 * or wildcard secrets path. A computed command word or web URL is not on this
 * list: it is unanalysable or `computed`, so the consumer denies it.
 */

'use strict';

const MAX_RECURSION_DEPTH = 12;

// Web commands: the cmdlets, the Windows PowerShell aliases of
// Invoke-WebRequest, and the native programs (`.exe` is stripped from `base`).
const WEB_COMMANDS = new Set(['invoke-webrequest', 'invoke-restmethod', 'iwr', 'irm', 'curl', 'wget']);

// Any executable named like a PowerShell host is a launcher: pwsh, pwsh-preview,
// powershell, powershell_ise (the `.exe` suffix and the directory are already
// removed from `base`).
const isPsShell = (base) => base.startsWith('pwsh') || base.startsWith('powershell');
const SH_SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh']);
const START_PROCESS = new Set(['start-process', 'saps', 'start']);
const INVOKE_EXPRESSION = new Set(['invoke-expression', 'iex']);

const SINGLE_QUOTES = '\'\u2018\u2019\u201a\u201b';
const DOUBLE_QUOTES = '"\u201c\u201d\u201e';
const isSingle = (c) => c !== undefined && SINGLE_QUOTES.includes(c);
const isDouble = (c) => c !== undefined && DOUBLE_QUOTES.includes(c);
const isSpace = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\u00a0' || c === '\f' || c === '\v';

const ESCAPES = { n: '\n', t: '\t', r: '\r', 0: '\0', a: '\x07', b: '\b', f: '\f', v: '\v' };

class Unanalysable extends Error {}

// ---------------------------------------------------------------------------
// Skipping helpers: each returns the index just past the construct it starts
// at, or throws Unanalysable when the construct never ends.
// ---------------------------------------------------------------------------

function skipSingle(text, i) {
  let j = i + 1;
  while (j < text.length) {
    if (isSingle(text[j])) {
      if (isSingle(text[j + 1])) {
        j += 2;
        continue;
      }
      return j + 1;
    }
    j++;
  }
  throw new Unanalysable('unterminated single-quoted string');
}

const MAX_NESTING = 200;

function skipDouble(text, i, level = 0) {
  if (level > MAX_NESTING) throw new Unanalysable('nesting too deep');
  let j = i + 1;
  while (j < text.length) {
    const c = text[j];
    if (c === '`') {
      j += 2;
    } else if (isDouble(c)) {
      if (isDouble(text[j + 1])) {
        j += 2;
        continue;
      }
      return j + 1;
    } else if (c === '$' && text[j + 1] === '(') {
      j = findClose(text, j + 1, level + 1) + 1;
    } else {
      j++;
    }
  }
  throw new Unanalysable('unterminated double-quoted string');
}

const HERE_START = /^@['"\u2018\u2019\u201c\u201d][ \t]*\r?\n/;

function hereStringEnd(text, i) {
  const m = HERE_START.exec(text.slice(i, i + 64));
  if (!m) return -1;
  const q = text[i + 1];
  const closers = isSingle(q) ? SINGLE_QUOTES : DOUBLE_QUOTES;
  // The terminator is a quote followed by `@` at the start of a line.
  for (let j = i + m[0].length - 1; j < text.length; j++) {
    if (text[j] === '\n' && closers.includes(text[j + 1]) && text[j + 2] === '@') return j + 3;
  }
  throw new Unanalysable('unterminated here-string');
}

function skipLineComment(text, i) {
  const nl = text.indexOf('\n', i);
  return nl === -1 ? text.length : nl;
}

/**
 * Index of the next significant character after a comma: whitespace, line
 * breaks, backtick-newline, `# ...` line comments and `<# ... #>` block
 * comments are all whitespace to PowerShell inside an array literal.
 */
function skipArrayTrivia(text, i) {
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (isSpace(c) || c === '\n') i++;
    else if (c === '`' && text[i + 1] === '\n') i += 2;
    else if (c === '`' && text[i + 1] === '\r' && text[i + 2] === '\n') i += 3;
    else if (c === '#') i = skipLineComment(text, i);
    else if (c === '<' && text[i + 1] === '#') i = skipBlockComment(text, i);
    else break;
  }
  return i;
}

/** Index after spaces and block comments only (what may sit between an item and its comma). */
function skipInlineTrivia(text, i) {
  const n = text.length;
  while (i < n) {
    if (isSpace(text[i])) i++;
    else if (text[i] === '<' && text[i + 1] === '#') i = skipBlockComment(text, i);
    else break;
  }
  return i;
}

function skipBlockComment(text, i) {
  const end = text.indexOf('#>', i + 2);
  if (end === -1) throw new Unanalysable('unterminated block comment');
  return end + 2;
}

/**
 * Index of the bracket closing the `(` or `{` at `open`, skipping quotes,
 * here-strings, comments and escapes on the way.
 */
function findClose(text, open, level = 0) {
  if (level > MAX_NESTING) throw new Unanalysable('nesting too deep');
  const stack = [];
  let i = open;
  while (i < text.length) {
    const c = text[i];
    if (c === '`') {
      i += 2;
    } else if (isSingle(c)) {
      i = skipSingle(text, i);
    } else if (isDouble(c)) {
      i = skipDouble(text, i, level + 1);
    } else if (c === '@' && hereStringEnd(text, i) !== -1) {
      i = hereStringEnd(text, i);
    } else if (c === '<' && text[i + 1] === '#') {
      i = skipBlockComment(text, i);
    } else if (c === '#' && (i === 0 || /[\s;({|]/.test(text[i - 1]))) {
      i = skipLineComment(text, i);
    } else if (c === '(' || c === '{') {
      stack.push(c === '(' ? ')' : '}');
      i++;
    } else if (c === ')' || c === '}') {
      if (stack.pop() !== c) throw new Unanalysable('mismatched bracket');
      if (stack.length === 0) return i;
      i++;
    } else {
      i++;
    }
  }
  throw new Unanalysable('unterminated bracket');
}

// ---------------------------------------------------------------------------
// Tokenizer: text -> statements (arrays of words) + the bodies found inside
// subexpressions and script blocks.
// ---------------------------------------------------------------------------

function tokenize(text) {
  const statements = [];
  const bodies = [];
  let words = [];
  let cur = null;

  const startWord = () => {
    if (!cur) cur = { value: '', raw: '', dynamic: false, items: null, seg: '', op: false };
    return cur;
  };
  const add = (raw, value) => {
    const w = startWord();
    w.raw += raw;
    w.value += value;
    w.seg += value;
  };
  // Closes the current array item. A segment that is exactly one `@(...)` group
  // contributes the items of that group (flattened), anything else its text.
  const pushSegment = (w) => {
    if (w.segGroup && w.seg === w.segGroup.raw) w.items.push(...w.segGroup.items);
    else w.items.push(w.seg);
    w.seg = '';
    w.segGroup = null;
  };
  const endWord = () => {
    if (!cur) return;
    if (cur.items) pushSegment(cur);
    else if (cur.segGroup && cur.seg === cur.segGroup.raw) cur.items = cur.segGroup.items.slice();
    // A splat (`@args`) is a computed argument list.
    if (/^@[A-Za-z_]/.test(cur.raw)) cur.dynamic = true;
    delete cur.seg;
    delete cur.segGroup;
    words.push(cur);
    cur = null;
  };
  const endStatement = () => {
    endWord();
    if (words.length) statements.push(words);
    words = [];
  };

  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];

    if (isSpace(c)) {
      // Whitespace before a comma does not end the word: `'a' , 'b'` is one array.
      const j = skipInlineTrivia(text, i);
      if (cur && text[j] === ',') i = j;
      else {
        endWord();
        i++;
      }
    } else if (c === '\n' || c === ';') {
      endStatement();
      i++;
    } else if (c === '|') {
      endStatement();
      i += text[i + 1] === '|' ? 2 : 1;
    } else if (c === '&') {
      if (text[i + 1] === '&') {
        endStatement();
        i += 2;
      } else if (cur && text[i - 1] === '>') {
        add('&', '&'); // the `&` of a `2>&1` redirection
        i++;
      } else if (words.length === 0 && !cur) {
        words.push({ value: '&', raw: '&', dynamic: false, items: null, op: true });
        i++;
      } else {
        endStatement(); // a lone `&` after a command: background operator
        i++;
      }
    } else if (c === '`') {
      if (text[i + 1] === '\n' || (text[i + 1] === '\r' && text[i + 2] === '\n')) {
        endWord(); // line continuation
        i += text[i + 1] === '\n' ? 2 : 3;
      } else if (i + 1 >= n) {
        i++;
      } else {
        add(text.substr(i, 2), text[i + 1]);
        i += 2;
      }
    } else if (isSingle(c)) {
      const end = skipSingle(text, i);
      let v = '';
      for (let j = i + 1; j < end - 1; j++) {
        if (isSingle(text[j]) && isSingle(text[j + 1])) j++;
        v += text[j];
      }
      add(text.slice(i, end), v);
      i = end;
    } else if (isDouble(c)) {
      const end = skipDouble(text, i);
      let v = '';
      let dynamic = false;
      for (let j = i + 1; j < end - 1; j++) {
        const ch = text[j];
        if (ch === '`') {
          v += ESCAPES[text[j + 1]] !== undefined ? ESCAPES[text[j + 1]] : text[j + 1];
          j++;
        } else if (isDouble(ch) && isDouble(text[j + 1])) {
          v += ch;
          j++;
        } else if (ch === '$' && text[j + 1] === '(') {
          const close = findClose(text, j + 1);
          bodies.push(text.slice(j + 2, close));
          v += text.slice(j, close + 1);
          dynamic = true;
          j = close;
        } else {
          if (ch === '$') dynamic = true;
          v += ch;
        }
      }
      add(text.slice(i, end), v);
      if (dynamic) cur.dynamic = true;
      i = end;
    } else if (c === '@' && hereStringEnd(text, i) !== -1) {
      const end = hereStringEnd(text, i);
      const start = text.indexOf('\n', i) + 1;
      const body = text.slice(start, end - 3 > start ? end - 3 : start);
      add(text.slice(i, end), body);
      if (isDouble(text[i + 1])) {
        for (let j = body.indexOf('$('); j !== -1; j = body.indexOf('$(', j + 1)) {
          const close = findClose(body, j + 1);
          bodies.push(body.slice(j + 2, close));
          cur.dynamic = true;
          j = close;
        }
        if (body.includes('$')) cur.dynamic = true;
      }
      i = end;
    } else if (c === '<' && text[i + 1] === '#') {
      const j = skipInlineTrivia(text, i);
      if (cur && text[j] === ',') i = j; // `'a' <# c #>, 'b'`
      else {
        endWord();
        i = skipBlockComment(text, i);
      }
    } else if (c === '#' && !cur) {
      i = skipLineComment(text, i);
    } else if (c === '$' && text[i + 1] === '(') {
      const close = findClose(text, i + 1);
      bodies.push(text.slice(i + 2, close));
      add(text.slice(i, close + 1), text.slice(i, close + 1));
      cur.dynamic = true;
      i = close + 1;
    } else if (c === '$' && text[i + 1] === '{') {
      const close = text.indexOf('}', i + 2);
      if (close === -1) throw new Unanalysable('unterminated ${...} variable');
      add(text.slice(i, close + 1), text.slice(i, close + 1));
      cur.dynamic = true;
      i = close + 1;
    } else if (c === '$') {
      add('$', '$');
      cur.dynamic = true;
      i++;
    } else if (c === '@' && (text[i + 1] === '(' || text[i + 1] === '{')) {
      const close = findClose(text, i + 1);
      const body = text.slice(i + 2, close);
      const raw = text.slice(i, close + 1);
      bodies.push(body);
      add(raw, raw);
      if (text[i + 1] === '(') {
        const array = arrayItems(body);
        if (array) {
          cur.segGroup = { raw, items: array.items };
          if (array.dynamic) cur.dynamic = true;
        } else {
          // An `@(...)` the items of which cannot be rebuilt: computed.
          cur.dynamic = true;
          cur.badArray = true;
        }
      }
      i = close + 1;
    } else if (c === '(' || c === '{') {
      const close = findClose(text, i);
      bodies.push(text.slice(i + 1, close));
      add(text.slice(i, close + 1), text.slice(i, close + 1));
      if (c === '(') cur.dynamic = true;
      i = close + 1;
    } else if (c === ')' || c === '}') {
      throw new Unanalysable('unmatched ' + c);
    } else if (c === ',') {
      const w = startWord();
      if (!w.items) w.items = [];
      pushSegment(w);
      w.raw += ',';
      w.value += ',';
      i++;
      // Whitespace, line breaks and comments after a comma continue the same array.
      i = skipArrayTrivia(text, i);
    } else if (c === '-' && !cur && text.startsWith('--%', i) && (i + 3 >= n || /\s/.test(text[i + 3]))) {
      // Stop-parsing token: the rest of the line (up to a pipe) is literal.
      let end = i + 3;
      while (end < n && text[end] !== '\n' && text[end] !== '|') end++;
      words.push({ value: '--%', raw: '--%', dynamic: false, items: null, op: false });
      for (const piece of text.slice(i + 3, end).split(/\s+/)) {
        if (piece) words.push({ value: piece, raw: piece, dynamic: false, items: null, op: false });
      }
      i = end;
    } else {
      add(c, c);
      i++;
    }
  }
  endStatement();
  return { statements, bodies };
}

/**
 * The elements of an `@(...)` body, one per statement, each a single word (a
 * comma list contributes all its items). Returns null when a statement is
 * more than one word (a command inside `@()`): such an array cannot be
 * rebuilt into items.
 */
function arrayItems(body) {
  const { statements } = tokenize(body);
  const items = [];
  let dynamic = false;
  for (const st of statements) {
    if (st.length !== 1 || st[0].op) return null;
    // A bare word is a command invocation (`@(Get-Date)`), not an element; an
    // element starts with a quote, a digit, a variable, a bracket or a sign.
    if (!(isSingle(st[0].raw[0]) || isDouble(st[0].raw[0]) || /^[$(\[\d+\-@,.]/.test(st[0].raw))) return null;
    if (st[0].dynamic) dynamic = true;
    if (st[0].items) items.push(...st[0].items);
    else items.push(st[0].value);
  }
  return { items, dynamic };
}

// ---------------------------------------------------------------------------
// Analysis: statements -> commands, resolving the wrappers described above.
// ---------------------------------------------------------------------------

/** Identity of a command word: lowercase, no directory/module qualifier, no `.exe`. */
function normaliseName(name) {
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  let base = (slash === -1 ? name : name.slice(slash + 1)).toLowerCase();
  if (base.endsWith('.exe')) base = base.slice(0, -4);
  return base;
}

const isParam = (w) => /^-[A-Za-z?]/.test(w.value);
const paramName = (value) => value.replace(/^-/, '').replace(/:.*$/, '').toLowerCase();
const isPrefixOf = (given, full, min) => given.length >= min && full.startsWith(given);

const SP_VALUE_PARAMS = [
  ['filepath', 1],
  ['argumentlist', 3],
  ['workingdirectory', 3],
  ['verb', 2],
  ['windowstyle', 7],
  ['redirectstandardoutput', 16],
  ['redirectstandarderror', 16],
  ['redirectstandardinput', 15],
  ['credential', 2],
  ['environment', 2],
];
const SP_SWITCHES = [
  ['wait', 4],
  ['nonewwindow', 2],
  ['passthru', 2],
  ['loaduserprofile', 2],
  ['usenewenvironment', 2],
];

// cmd.exe constructs this tokenizer does not model: the commands after them
// (`call glab`, `start /b glab`, `if 1==1 glab`, `for ... do glab`) and
// computed command words (`%X%`). Inside a `cmd /c` text they are unanalysable.
const CMD_COMPOUND = new Set(['call', 'start', 'if', 'for']);

function analyseText(text, depth, out, dialect) {
  if (depth > MAX_RECURSION_DEPTH) throw new Unanalysable('nesting deeper than ' + MAX_RECURSION_DEPTH + ' levels');
  // cmd.exe drops a caret escape before parsing (`g^lab` runs glab).
  const source = dialect === 'cmd' ? text.replace(/\^(.)/gs, '$1') : text;
  const { statements, bodies } = tokenize(source);
  for (const body of bodies) analyseText(body, depth + 1, out);
  for (const words of statements) {
    if (dialect === 'cmd') checkCmdHead(words);
    if (words.length > 0) analyseStatement(words, depth, out);
  }
}

function checkCmdHead(words) {
  // cmd.exe accepts redirections before the command word (`>nul glab`,
  // `2>nul glab`, `<nul glab`, `2>&1 glab`, `> nul glab`): skip them.
  while (words.length > 0) {
    const w = words[0].value;
    if (/^\d*(?:>>?|<)&?\S/.test(w)) words.shift();
    else if (/^\d*(?:>>?|<)&?$/.test(w)) words.splice(0, 2);
    else break;
  }
  const head = words[0];
  if (!head) return;
  if (words.some((w) => w.value.includes('%') || w.raw.includes('%'))) {
    throw new Unanalysable('a cmd /c text with a %VAR% expansion');
  }
  if (head.value.startsWith('@') || CMD_COMPOUND.has(normaliseName(head.value))) {
    throw new Unanalysable('a cmd /c text with a compound or @-prefixed command (' + head.value + ')');
  }
}

/**
 * Records a `$var = value` statement in `out.assignments` (see the header,
 * Assignment). `glued` is the `$x=value` form (one word); otherwise the
 * variable, the operator and the value are separate words. A compound
 * operator (`+=`, `-=`) leaves a value that depends on the earlier one, so it
 * is reported as computed.
 */
function recordAssignment(list, glued, out) {
  let name;
  let operator;
  let valueWord;
  let extraWords;
  let computed = false;
  if (glued) {
    const m = /^\$\{?([\w:.]+)\}?([+\-*/%]?)=/.exec(list[0].raw);
    if (!m) {
      // A quote or escape inside the variable name: not a name this module reads.
      name = list[0].value.replace(/^\$\{?/, '').replace(/\}?[+\-*/%]?=.*$/s, '');
      operator = '';
      computed = true;
    } else {
      name = m[1];
      operator = m[2];
    }
    const restRaw = m ? list[0].raw.slice(m[0].length) : '';
    if (restRaw !== '') {
      let words = null;
      try {
        const statements = tokenize(restRaw).statements;
        if (statements.length === 1) words = statements[0];
      } catch {
        words = null;
      }
      if (words === null || words.length !== 1) computed = true;
      else valueWord = words[0];
      extraWords = list.length - 1;
    } else {
      valueWord = list[1];
      extraWords = Math.max(0, list.length - 2);
    }
  } else {
    name = list[0].value.replace(/^\$\{?/, '').replace(/\}$/, '');
    operator = list[1].value.slice(0, -1);
    valueWord = list[2];
    extraWords = Math.max(0, list.length - 3);
  }
  const value = valueWord ? (valueWord.items ? valueWord.items.join(',') : valueWord.value) : '';
  out.assignments.push({
    name,
    value,
    dynamic: computed || operator !== '' || extraWords > 0 || Boolean(valueWord && valueWord.dynamic) || !valueWord,
    at: out.commands.length,
  });
}

function analyseStatement(words, depth, out) {
  let list = words;

  // `$x = irm ...` / `$x=irm ...` / `$x += ...`: the command is on the right.
  const assign = /^\$\{?[\w:.]+\}?[+\-*/%]?=/.exec(list[0].value);
  if (assign && !list[0].op) {
    recordAssignment(list, true, out);
    const rest = list[0].value.slice(assign[0].length);
    if (rest) list = [{ value: rest, raw: rest, dynamic: false, items: null, op: false }, ...list.slice(1)];
    else list = list.slice(1);
  } else if (list.length > 1 && /^\$\{?[\w:.]+\}?$/.test(list[0].value) && /^[+\-*/%]?=$/.test(list[1].value)) {
    recordAssignment(list, false, out);
    list = list.slice(2);
  }
  if (list.length === 0) return;

  let idx = 0;
  let via = 'direct';
  if (list[0].op || (list[0].raw === '.' && list.length > 1)) {
    via = 'call-operator';
    idx = 1;
  }
  if (idx >= list.length) return;
  const head = list[idx];
  if (via === 'call-operator' && head.dynamic) {
    throw new Unanalysable('the command after the call operator is computed at run time');
  }
  const rawAll = list.map((w) => w.raw);
  const quotedHead = isSingle(head.raw[0]) || isDouble(head.raw[0]);
  const rest = list.slice(idx + 1);

  // A quoted string (or a variable / .NET expression) in command position
  // without `&` is an expression, not a command: keep its text, give it no identity.
  if ((quotedHead || head.dynamic || head.raw[0] === '[') && via === 'direct') {
    out.commands.push({ name: head.value, base: '', args: rest.map((w) => w.value), raw: rawAll, web: false, via, computed: false });
    return;
  }

  emit(head.value, rest, rawAll, via, depth, out);
}

// PowerShell expands wildcards in a command name (`& C:/x/gl*.exe`, `gl?b`,
// `[g]lab.exe`), so such a target can reach any command without spelling it.
const hasWildcard = (text) => /[*?[]/.test(text);

function emit(name, restWords, rawAll, via, depth, out) {
  if (hasWildcard(name)) throw new Unanalysable('a wildcard in the command name ' + name);
  const base = normaliseName(name);
  if (START_PROCESS.has(base)) {
    const sp = resolveStartProcess(restWords);
    out.commands.push({ name, base, args: expandWords(restWords).args, raw: rawAll, web: false, via, computed: false });
    emitStartProcess(sp, rawAll, depth, out);
    return;
  }

  const { args, dyn } = expandWords(restWords);
  // An `@(...)` argument the items of which cannot be rebuilt (a command inside)
  // cannot be inspected; a splat handed to a launcher is a computed argument list.
  if (restWords.some((w) => w.badArray)) {
    throw new Unanalysable('an array argument of ' + base + ' cannot be rebuilt into its items');
  }
  if (isLauncher(base) && restWords.some(isSplat)) {
    throw new Unanalysable('a splatted argument of ' + base + ' is computed at run time');
  }
  const web = WEB_COMMANDS.has(base);
  out.commands.push({ name, base, args, raw: rawAll, web, via, computed: web && hasComputedUrl(restWords) });

  if (INVOKE_EXPRESSION.has(base)) {
    const literal = firstPositional(restWords, ['command', 'c']);
    if (!literal || literal.dynamic) {
      throw new Unanalysable('Invoke-Expression without a literal string argument');
    }
    // An array given to Invoke-Expression is joined with spaces before it runs.
    analyseText(literal.items ? literal.items.join(' ') : literal.value, depth + 1, out);
    return;
  }
  descendIntoShell(base, args, dyn, depth, out);
}

// Value parameters of the web commands that never carry the URL: a computed
// value there (`-Headers $h`, `-OutFile $path`) says nothing about the host.
const WEB_NON_URL_PARAMS = [
  ['headers', 2], ['body', 2], ['method', 2], ['contenttype', 2], ['outfile', 2], ['infile', 2],
  ['credential', 2], ['token', 2], ['authentication', 2], ['timeoutsec', 2], ['useragent', 2],
  ['proxy', 5], ['proxycredential', 6], ['websession', 2], ['sessionvariable', 2], ['maximumredirection', 2],
  ['maximumretrycount', 9], ['retryintervalsec', 2], ['transferencoding', 2], ['form', 2],
  ['certificate', 6], ['certificatethumbprint', 12], ['responseheaderssessionvariable', 3], ['statuscodevariable', 3],
];

/**
 * True when a web command has an argument that is computed instead of literal
 * (a variable, a subexpression, a parenthesised expression, a splat `@args`),
 * apart from the values of the parameters that never carry a URL.
 */
function hasComputedUrl(words) {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (isParam(w)) {
      const colon = w.value.indexOf(':');
      const name = paramName(w.value);
      if (WEB_NON_URL_PARAMS.some(([full, min]) => isPrefixOf(name, full, min))) {
        if (colon === -1) i++; // the next word is that parameter's value
        continue;
      }
      if (colon !== -1 && /[$(@]/.test(w.value.slice(colon + 1))) return true;
      continue;
    }
    if (w.dynamic || /^@[A-Za-z_]/.test(w.raw)) return true;
  }
  return false;
}

/**
 * The argument list a command receives: a word that is an array literal
 * contributes every item (PowerShell passes each element as its own argument).
 * `dyn` says, per resulting argument, whether it is computed at run time.
 */
function expandWords(words) {
  const args = [];
  const dyn = [];
  for (const w of words) {
    const items = w.items ? w.items : [w.value];
    for (const item of items) {
      args.push(item);
      dyn.push(Boolean(w.dynamic));
    }
  }
  return { args, dyn };
}

const isSplat = (w) => /^@[A-Za-z_]/.test(w.raw);
const isLauncher = (base) => isPsShell(base) || base === 'cmd' || SH_SHELLS.has(base);

function firstPositional(words, valueParams) {
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (isParam(w)) {
      const colon = w.value.indexOf(':');
      const name = paramName(w.value);
      if (valueParams.includes(name)) return colon !== -1 ? { value: w.value.slice(colon + 1), dynamic: w.dynamic } : words[i + 1];
      continue;
    }
    return w;
  }
  return undefined;
}

// `-ArgumentList:'a','b'`: the value after the first colon of the source text,
// tokenized on its own so the array form keeps its items.
function colonValueWord(w) {
  const rest = w.raw.slice(w.raw.indexOf(':') + 1);
  const statements = tokenize(rest).statements;
  if (statements.length !== 1 || statements[0].length !== 1) {
    throw new Unanalysable('the value of ' + w.value.slice(0, w.value.indexOf(':')) + ' cannot be rebuilt');
  }
  return statements[0][0];
}

function resolveStartProcess(words) {
  if (words.some(isSplat)) throw new Unanalysable('a splatted Start-Process argument is computed at run time');
  let file = null;
  let argWord = null;
  const positional = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!isParam(w)) {
      positional.push(w);
      continue;
    }
    const colon = w.value.indexOf(':');
    const name = paramName(w.value);
    const valueParam = SP_VALUE_PARAMS.find(([full, min]) => isPrefixOf(name, full, min));
    if (valueParam) {
      const val = colon !== -1 ? colonValueWord(w) : words[++i];
      if (!val) throw new Unanalysable('Start-Process parameter -' + name + ' has no value');
      if (valueParam[0] === 'filepath') file = val;
      else if (valueParam[0] === 'argumentlist') argWord = val;
    } else if (!SP_SWITCHES.some(([full, min]) => isPrefixOf(name, full, min))) {
      throw new Unanalysable('unknown Start-Process parameter ' + w.value);
    }
  }
  if (!file) file = positional.shift();
  if (!argWord) argWord = positional.shift();
  if (!file) throw new Unanalysable('Start-Process without a program');
  if (file.dynamic) throw new Unanalysable('the Start-Process program is computed at run time');
  if (hasWildcard(file.value)) throw new Unanalysable('a wildcard in the Start-Process program ' + file.value);
  return { file, argWord };
}

function emitStartProcess(sp, rawAll, depth, out) {
  const { file, argWord } = sp;
  const base = normaliseName(file.value);
  let args = [];
  if (argWord) {
    if (argWord.badArray) throw new Unanalysable('the Start-Process argument list cannot be rebuilt into its items');
    if (argWord.items) {
      args = argWord.items.slice();
    } else if (/\s/.test(argWord.value)) {
      // A single string is split the way the command line is: quote-aware.
      const toks = tokenize(argWord.value).statements;
      args = toks.length === 1 ? toks[0].map((w) => w.value) : [argWord.value];
    } else {
      args = [argWord.value];
    }
  }
  const isShell = isPsShell(base) || base === 'cmd' || SH_SHELLS.has(base) || WEB_COMMANDS.has(base);
  if (argWord && argWord.dynamic && isShell) {
    throw new Unanalysable('the Start-Process argument list is computed at run time');
  }
  out.commands.push({ name: file.value, base, args, raw: rawAll, web: WEB_COMMANDS.has(base), via: 'start-process', computed: false });
  descendIntoShell(base, args, args.map(() => false), depth, out);
}

// The flags of pwsh / powershell (7.x and Windows PowerShell 5.1): [full name,
// shortest accepted prefix, extra documented short forms]. Two fixed lists on
// purpose: a flag in neither is unanalysable, because it may take a value and
// reading that value as the command string would hide the real `-c`.
const PS_VALUE_FLAGS = [
  ['executionpolicy', 2, ['ep']],
  ['windowstyle', 1, []],
  ['outputformat', 1, ['of']],
  ['inputformat', 2, ['if']],
  ['configurationname', 4, []],
  ['configurationfile', 14, []],
  ['custompipename', 3, []],
  ['encodedarguments', 8, ['ea']],
  ['settingsfile', 3, []],
  ['version', 1, []],
  ['workingdirectory', 2, ['wd', 'wo']],
  ['psconsolefile', 3, []],
];
const PS_SWITCH_FLAGS = [
  ['nologo', 3, []],
  ['noprofile', 3, []],
  ['noprofileloadtime', 4, []],
  ['noninteractive', 4, []],
  ['noexit', 3, []],
  ['mta', 3, []],
  ['sta', 3, []],
  ['interactive', 1, []],
  ['login', 1, []],
  ['help', 1, ['?']],
  ['sshservermode', 4, []],
];
const flagMatches = (name, [full, min, aliases]) => aliases.includes(name) || (name.length >= min && full.startsWith(name));

// Every character pwsh accepts as a flag prefix: the hyphen, the slash, and the
// en dash, em dash and horizontal bar (U+2013..U+2015). A word starting with
// one of them is a flag, never a positional command or a script path.
const FLAG_PREFIX_DASHES = String.fromCharCode(0x2013, 0x2014, 0x2015);
const isFlagPrefix = (c) => c === '-' || c === '/' || (c !== undefined && FLAG_PREFIX_DASHES.includes(c));

function stdinLaunch(base) {
  return new Unanalysable(base + ' reads its commands from stdin or has no command to analyse');
}

// The command text a nested shell runs must be literal: a computed text
// (`pwsh -c $cmd`, `pwsh -c "$cmd mr list"`) is expanded by the outer shell
// at run time and can name any command.
function requireLiteral(base, dyn) {
  if (dyn.some(Boolean)) throw new Unanalysable('the command text of ' + base + ' is computed at run time');
}

function descendIntoPowerShell(base, args, dyn, depth, out) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-') throw stdinLaunch(base);
    if (!isFlagPrefix(a[0])) {
      const positionalText = args.slice(i).join(' ');
      if (positionalText.trim() === '') throw stdinLaunch(base); // pwsh '' : an empty command text reads stdin
      requireLiteral(base, dyn.slice(i));
      analyseText(positionalText, depth + 1, out);
      return;
    }
    // `-Command:text` carries its value in the same word.
    const colon = a.indexOf(':');
    let name = colon === -1 ? a : a.slice(0, colon);
    while (isFlagPrefix(name[0])) name = name.slice(1);
    name = name.toLowerCase();
    const inline = colon === -1 ? null : a.slice(colon + 1);
    const following = args.slice(i + 1);
    if (name === 'c' || (name.length >= 2 && 'command'.startsWith(name))) {
      const text = (inline ? [inline, ...following] : following).join(' ');
      if (text.trim() === '') throw stdinLaunch(base); // no command, or an empty one: stdin
      requireLiteral(base, (inline ? [dyn[i]] : []).concat(dyn.slice(i + 1)));
      if (text.trim() === '-') throw stdinLaunch(base); // `-Command -`: the command text is stdin
      analyseText(text, depth + 1, out);
      return;
    }
    if (name === 'cwa' || (name.length >= 8 && 'commandwithargs'.startsWith(name))) {
      const text = inline || following[0];
      if (!text || text.trim() === '') throw stdinLaunch(base);
      if (text.trim() === '-') throw stdinLaunch(base);
      requireLiteral(base, [inline ? dyn[i] : dyn[i + 1]]);
      analyseText(text, depth + 1, out);
      return;
    }
    if (name === 'e' || name === 'ec' || (name.length >= 2 && 'encodedcommand'.startsWith(name))) {
      const b64 = inline || following[0];
      if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64) || (inline ? dyn[i] : dyn[i + 1])) throw new Unanalysable('undecodable -EncodedCommand');
      analyseText(Buffer.from(b64, 'base64').toString('utf16le'), depth + 1, out);
      return;
    }
    if (name === 'f' || (name.length >= 2 && 'file'.startsWith(name))) {
      if ((inline || following[0]) === '-') throw stdinLaunch(base); // `-File -`: the script is stdin
      return; // a script file: the documented limit
    }
    if (PS_VALUE_FLAGS.some((flag) => flagMatches(name, flag))) {
      if (inline === null) i++;
    } else if (!PS_SWITCH_FLAGS.some((flag) => flagMatches(name, flag))) {
      throw new Unanalysable('unrecognised ' + base + ' parameter ' + a);
    }
  }
  // No -Command, -File or -EncodedCommand and no positional command: the
  // launch reads stdin (or starts an interactive host), which is never inspected.
  throw stdinLaunch(base);
}

function descendIntoShell(base, args, dyn, depth, out) {
  if (isPsShell(base)) {
    descendIntoPowerShell(base, args, dyn, depth, out);
  } else if (base === 'cmd') {
    for (let i = 0; i < args.length; i++) {
      const m = /^\/[ckr]/i.exec(args[i]);
      if (m) {
        const attached = args[i].slice(2);
        const inner = [attached, ...args.slice(i + 1)].filter((s) => s !== '').join(' ');
        requireLiteral(base, dyn.slice(i));
        analyseText(inner, depth + 1, out, 'cmd');
        return;
      }
    }
  } else if (SH_SHELLS.has(base)) {
    descendIntoSh(base, args, dyn, out);
  }
}

// The flags of bash / sh (and the other POSIX-style shells in SH_SHELLS): the
// single-letter switches, the value flags `-o` / `+o` / `-O` / `+O` (their
// values are skipped, also inside a cluster such as `-eo pipefail`), and the
// long options. Anything else is unanalysable. `c` marks that the command
// string is the first operand after the options.
const SH_SWITCH_LETTERS = 'abefhiklmnprstuvxBCDEHPT';
const SH_LONG_SWITCHES = ['norc', 'noprofile', 'login', 'posix', 'restricted', 'verbose', 'version', 'help', 'debugger', 'dump-po-strings', 'dump-strings', 'noediting', 'protected'];
const SH_LONG_VALUE_FLAGS = ['rcfile', 'init-file'];

function descendIntoSh(base, args, dyn, out) {
  let hasC = false;
  let i = 0;
  for (; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      i++;
      break;
    }
    if ((a[0] !== '-' && a[0] !== '+') || a === '-' || a === '+') break; // the first operand
    if (a.startsWith('--')) {
      const name = a.slice(2).split('=')[0];
      if (SH_LONG_VALUE_FLAGS.includes(name)) {
        if (!a.includes('=')) i++;
      } else if (!SH_LONG_SWITCHES.includes(name)) {
        throw new Unanalysable('unrecognised ' + base + ' parameter ' + a);
      }
      continue;
    }
    let values = 0;
    for (const ch of a.slice(1)) {
      if (ch === 'c' && a[0] === '-') hasC = true;
      else if (ch === 'o' || ch === 'O') values++;
      else if (!SH_SWITCH_LETTERS.includes(ch)) throw new Unanalysable('unrecognised ' + base + ' parameter ' + a);
    }
    i += values;
  }
  // The operand after the options: the command string with -c, else a script
  // file (the documented limit).
  if (hasC && i < args.length) {
    requireLiteral(base, [dyn[i]]);
    out.nested.push({ dialect: 'sh', command: args[i] });
  }
}

/**
 * Analyses a PowerShell command line. Never throws: an unanalysable text, a
 * stack overflow or an internal error comes back as `{ ok: false, reason }`.
 */
function analyse(text) {
  const out = { commands: [], nested: [], assignments: [] };
  try {
    analyseText(String(text), 0, out);
  } catch (e) {
    if (e instanceof Unanalysable) return { ok: false, reason: e.message };
    // A stack overflow on pathological nesting, or any unforeseen defect: the
    // PowerShell failure direction is deny, so it is a verdict, not an exception.
    if (e instanceof RangeError) return { ok: false, reason: 'nesting too deep' };
    return { ok: false, reason: 'internal error' };
  }
  return { ok: true, commands: out.commands, nested: out.nested, assignments: out.assignments };
}

module.exports = { analyse, tokenize, normaliseName, WEB_COMMANDS, MAX_RECURSION_DEPTH };

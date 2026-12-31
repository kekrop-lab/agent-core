/*
 * weakened-tests-read — the reader of tooling/weakened-tests.cjs (facts TOOL-TEST-2, TOOL-TEST-3, TOOL-TEST-6,
 * TOOL-TEST-7, TOOL-TEST-14, TOOL-TEST-15): a test file's text in, its test cases and suites out.
 *
 * Classified agent-facing, Task #1469 — a library without a CLI, required only by weakened-tests.cjs.
 *
 * Lexical, not a parser of either language: it tells comments, strings, regular expressions, template literals
 * and JSX text from code, pairs the brackets, and finds test calls (call form) or annotated methods (Java).
 * Where it cannot tell where something ends it throws Unreadable; it never guesses a boundary.
 *
 * No input may hang it: every step that reads text or tokens, a second time included, is charged to one work limit
 * per file that grows linearly with the file, and nesting has a limit of its own. A file over either is Unreadable.
 *
 * Deliberately not owned here: matching cases between two revisions, findings, reasons and git.
 */
'use strict';

class Unreadable extends Error {
  constructor(message, offset) {
    super(message);
    this.offset = offset;
  }
}

// The work one file may cost: so much per byte, and a floor for small files. An ordinary file costs a few units per byte.
const WORK_PER_BYTE = 40;
const WORK_FLOOR = 100000;
const MAX_NESTING = 400;

// Over a limit: not a reading that may be tried another way, so no backtracking catches it.
class OverLimit extends Unreadable {}

function workMeter(length) {
  const limit = WORK_PER_BYTE * length + WORK_FLOOR;
  return {
    used: 0,
    spend(units, offset) {
      this.used += units;
      if (this.used > limit) throw new OverLimit('reading it takes more work than the limit', offset || 0);
    },
  };
}

const ID = /[\p{ID_Start}$_#][\p{ID_Continue}$\u200c\u200d]*/uy;
const PUNCTUATORS = ['===', '!==', '**=', '&&=', '||=', '??=', '...', '=>', '->', '::', '==', '!=', '<=', '>=', '&&', '||',
  '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**'];
// after one of these words an expression starts, so `/` opens a regular expression and `<` a JSX element
const BEFORE_EXPRESSION = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case',
  'do', 'else', 'yield', 'await', 'default']);
const OPENERS = { '(': ')', '[': ']', '{': '}', '${': '}', '`(': '`)' };

// ---- the call form (JavaScript and TypeScript) ----------------------------------------------------------------------

function tokenizeJs(text, jsx, work) {
  const out = [];
  const n = text.length;
  let i = 0;
  let nesting = 0;
  const conditions = []; // per open `(`: whether it is the condition of an if/while/for
  const push = (t, v, s, e) => {
    work.spend(1 + e - s, s);
    out.push({ t, v, s, e });
  };
  const nested = (read) => {
    if (++nesting > MAX_NESTING) throw new OverLimit('nested too deeply', i);
    try {
      read();
    } finally {
      nesting--;
    }
  };

  // JSX has to be closed: an opening tag with no closing tag of its name further on is none. Name -> last offset.
  const closings = new Map();
  if (jsx) for (const m of text.matchAll(/<\/\s*([\p{ID_Start}$_][\p{ID_Continue}$.:-]*)?/gu)) closings.set(m[1] || '', m.index);
  const notJsx = new Set(); // offsets of a `<` that was tried and is no element

  // whether the token at `at` ends an operand, so that a `/` after it divides and a `<` compares
  const endsOperand = (at) => {
    const tk = out[at];
    if (tk === undefined) return false;
    if (tk.t === 'id') return !BEFORE_EXPRESSION.has(tk.v) || out[at - 1]?.v === '.';
    if (tk.t !== 'p') return true;
    if (tk.v === ')') return !tk.condition;
    if (tk.v === ']' || tk.v === '`)') return true;
    // a postfix operator or a non-null `!` leaves an operand behind, a prefix one (`return !x`) does not
    return (tk.v === '++' || tk.v === '--' || tk.v === '!') && endsOperand(at - 1);
  };
  const operandBefore = () => endsOperand(out.length - 1);

  const blank = () => {
    const from = i;
    for (;;) {
      if (i < n && /\s/.test(text[i])) { i++; continue; }
      if (text[i] === '/' && text[i + 1] === '/') {
        while (i < n && text[i] !== '\n') i++;
        continue;
      }
      if (text[i] === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        if (end === -1) {
          work.spend(n - i, i);
          throw new Unreadable('unterminated comment', i);
        }
        i = end + 2;
        continue;
      }
      work.spend(i - from, i);
      return;
    }
  };

  const word = () => {
    ID.lastIndex = i;
    const m = ID.exec(text);
    if (m === null) return false;
    push('id', m[0], i, ID.lastIndex);
    i = ID.lastIndex;
    return true;
  };

  const string = (quote, multiline) => {
    let j = i + 1;
    while (j < n && text[j] !== quote && (multiline || text[j] !== '\n')) j += !multiline && text[j] === '\\' ? (text[j + 1] === '\r' ? 3 : 2) : 1;
    if (text[j] !== quote) {
      work.spend(j - i, i);
      throw new Unreadable('unterminated string', i);
    }
    push('str', text.slice(i, j + 1), i, j + 1);
    i = j + 1;
  };

  const template = () => {
    const open = i;
    push('p', '`(', i, i + 1);
    i++;
    let start = i;
    const chunk = () => { if (i > start) push('str', text.slice(start, i), start, i); };
    for (;;) {
      if (i >= n) {
        work.spend(i - start, open);
        throw new Unreadable('unterminated template literal', open);
      }
      if (text[i] === '\\') { i += 2; continue; }
      if (text[i] === '`') break;
      if (text[i] === '$' && text[i + 1] === '{') {
        chunk();
        push('p', '${', i, i + 2);
        i += 2;
        nested(() => code(true));
        start = i;
        continue;
      }
      i++;
    }
    chunk();
    push('p', '`)', i, i + 1);
    i++;
  };

  const regex = () => {
    let inClass = false;
    let j = i + 1;
    for (; j < n && text[j] !== '\n'; j++) {
      if (text[j] === '\\') j++;
      else if (text[j] === '[') inClass = true;
      else if (text[j] === ']') inClass = false;
      else if (text[j] === '/' && !inClass) {
        push('re', text.slice(i, j + 1), i, j + 1);
        i = j + 1;
        return true;
      }
    }
    work.spend(j - i, i);
    return false;
  };

  const punct = (v) => { push('p', v, i, i + v.length); i += v.length; };

  const expect = (v) => {
    if (!text.startsWith(v, i)) throw new Unreadable('not a JSX element', i);
    punct(v);
  };

  const braces = () => {
    punct('{');
    nested(() => code(true));
  };

  const jsxName = () => {
    const m = /^[\p{ID_Start}$_][\p{ID_Continue}$.:-]*/u.exec(text.slice(i, i + 200));
    if (m === null) return false;
    push('id', m[0], i, i + m[0].length);
    i += m[0].length;
    return true;
  };

  // A JSX element or fragment from its `<`. Text between tags is not code: a quote or `//` in it means nothing.
  const element = () => {
    punct('<');
    blank();
    let name = '';
    if (jsxName()) {
      name = out[out.length - 1].v;
      blank();
      // `<T,>` and `<T extends X>` open the type parameters of a generic arrow function, not an element
      if (text[i] === ',' || /^extends\b/.test(text.slice(i, i + 8))) throw new Unreadable('not a JSX element', i);
      if (text[i] === '<') {
        for (let depth = 0; i < n;) {
          if (text[i] === '<') depth++;
          else if (text[i] === '>') depth--;
          if (!word()) punct(text[i]);
          if (depth === 0) break;
          blank();
        }
      }
      for (;;) {
        blank();
        if (text.startsWith('/>', i)) { punct('/'); punct('>'); return; }
        if (text[i] === '>') break;
        if (text[i] === '{') { braces(); continue; }
        if (!jsxName()) throw new Unreadable('not a JSX element', i);
        blank();
        if (text[i] !== '=') continue;
        punct('=');
        blank();
        if (text[i] === '"' || text[i] === '\'') string(text[i], true);
        else if (text[i] === '{') braces();
        else if (text[i] === '<') nested(element);
        else throw new Unreadable('not a JSX element', i);
      }
    }
    expect('>');
    if (!(closings.get(name) >= i)) throw new Unreadable('not a JSX element', i);
    for (;;) {
      if (i >= n) throw new Unreadable('unterminated JSX element', i);
      if (text.startsWith('</', i)) {
        punct('<');
        punct('/');
        blank();
        jsxName();
        blank();
        expect('>');
        return;
      }
      if (text[i] === '<') { nested(element); continue; }
      if (text[i] === '{') { braces(); continue; }
      const start = i;
      while (i < n && text[i] !== '<' && text[i] !== '{') i++;
      work.spend(i - start, start);
      const words = text.slice(start, i).replace(/\s+/g, ' ').trim();
      if (words !== '') push('str', words, start, i);
    }
  };

  // Reads code up to the end of the text, or up to the `}` that closes what the caller opened.
  function code(inner) {
    let depth = 0;
    for (;;) {
      blank();
      if (i >= n) {
        if (inner) throw new Unreadable('unclosed brace', n);
        return;
      }
      const c = text[i];
      if (c === '\'' || c === '"') { string(c, false); continue; }
      if (c === '`') { nested(template); continue; }
      if (word()) continue;
      if (/[0-9]/.test(c)) {
        const start = i;
        while (i < n && /[\w.]/.test(text[i])) i++;
        push('num', text.slice(start, i), start, i);
        continue;
      }
      if (c === '/' && !operandBefore() && regex()) continue;
      if (c === '<' && jsx && !notJsx.has(i) && !operandBefore() && /[\p{ID_Start}$_>]/u.test(text[i + 1] || '')) {
        const at = i;
        const size = out.length;
        const open = conditions.length;
        try {
          nested(element);
          continue;
        } catch (e) {
          if (!(e instanceof Unreadable) || e instanceof OverLimit) throw e;
          notJsx.add(at);
          i = at;
          out.length = size;
          conditions.length = open;
        }
      }
      if (c === '{') depth++;
      if (c === '}') {
        if (inner && depth === 0) { punct('}'); return; }
        depth--;
      }
      if (c === '(') {
        const before = out[out.length - 1]?.v;
        conditions.push(before === 'if' || before === 'while' || before === 'for' || (before === 'await' && out[out.length - 2]?.v === 'for'));
      }
      punct(PUNCTUATORS.find((x) => text.startsWith(x, i)) || c);
      if (c === ')') out[out.length - 1].condition = conditions.pop() === true;
    }
  }

  if (text.startsWith('#!')) while (i < n && text[i] !== '\n') i++;
  code(false);
  return out;
}

// ---- the annotation form (Java) -------------------------------------------------------------------------------------

function tokenizeJava(text) {
  const out = [];
  const n = text.length;
  let i = 0;
  const push = (t, e) => { out.push({ t, v: text.slice(i, e), s: i, e }); i = e; };
  while (i < n) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (text.startsWith('//', i)) {
      while (i < n && text[i] !== '\n') i++;
      continue;
    }
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) throw new Unreadable('unterminated comment', i);
      i = end + 2;
      continue;
    }
    if (text.startsWith('"""', i)) {
      let j = i + 3;
      while (j < n && !text.startsWith('"""', j)) j += text[j] === '\\' ? 2 : 1;
      if (j >= n) throw new Unreadable('unterminated text block', i);
      push('str', j + 3);
      continue;
    }
    if (c === '"' || c === '\'') {
      let j = i + 1;
      while (j < n && text[j] !== c && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      if (text[j] !== c) throw new Unreadable('unterminated literal', i);
      push('str', j + 1);
      continue;
    }
    ID.lastIndex = i;
    if (ID.test(text)) { push('id', ID.lastIndex); continue; }
    const num = /[0-9][\w.]*/y;
    num.lastIndex = i;
    if (num.test(text)) { push('num', num.lastIndex); continue; }
    const p = PUNCTUATORS.find((x) => text.startsWith(x, i)) || c;
    push('p', i + p.length);
  }
  return out;
}

// ---- what both forms share ------------------------------------------------------------------------------------------

function pair(tokens) {
  const match = new Array(tokens.length).fill(-1);
  const stack = [];
  tokens.forEach((tk, i) => {
    if (tk.t !== 'p') return;
    if (Object.prototype.hasOwnProperty.call(OPENERS, tk.v)) stack.push(i);
    else if (tk.v === ')' || tk.v === ']' || tk.v === '}' || tk.v === '`)') {
      const open = stack.pop();
      if (open === undefined || OPENERS[tokens[open].v] !== tk.v) throw new Unreadable('unbalanced brackets', tk.s);
      match[open] = i;
      match[i] = open;
    }
  });
  if (stack.length > 0) throw new Unreadable('unclosed bracket', tokens[stack[stack.length - 1]].s);
  return match;
}

const isP = (tk, v) => tk !== undefined && tk.t === 'p' && tk.v === v;
const isId = (tk, v) => tk !== undefined && tk.t === 'id' && (v === undefined || tk.v === v);
const isDot = (tk) => isP(tk, '.') || isP(tk, '?.');

// punctuators that no type holds: with one of them inside, a `<` compares or shifts
const NOT_IN_TYPE = new Set(['&&', '||', '??', '==', '===', '!=', '!==', '!', '<=', '>=', '?.', '++', '--', '*', '**', '/', '%',
  '^', '+=', '-=', '*=', '/=', '%=', '**=', '&=', '|=', '^=', '&&=', '||=', '??=']);
const typeLists = new WeakMap(); // tokens -> (index of a `<` -> index of the `>` that closes it)

// Every `<...>` of a file that may be a list of types, found in one pass so that the time stays linear however many
// `<` never close. A `;` ends only the lists since the last bracket: it also separates the members of an object type.
function typeListsOf(tokens) {
  let closes = typeLists.get(tokens);
  if (closes !== undefined) return closes;
  closes = new Map();
  const open = []; // the `<` and brackets not closed yet: a `<` as its index, a bracket as -1
  const inList = () => open.length > 0 && open[open.length - 1] >= 0;
  const dropLists = () => { while (inList()) open.pop(); };
  tokens.forEach((tk, i) => {
    if (tk.t !== 'p') return;
    if (tk.v === '<') open.push(i);
    else if (tk.v === '>') {
      if (inList()) closes.set(open.pop(), i);
    } else if (Object.prototype.hasOwnProperty.call(OPENERS, tk.v)) open.push(-1);
    else if (tk.v === ')' || tk.v === ']' || tk.v === '}' || tk.v === '`)') {
      dropLists();
      open.pop();
    } else if (tk.v === ';') dropLists();
    else if (NOT_IN_TYPE.has(tk.v)) open.length = 0;
  });
  typeLists.set(tokens, closes);
  return closes;
}

// The `(` after a short `<...>` that starts at the `<` at `at`, or `at`. It does not ask what stands between the two.
function afterShortTypeArguments(tokens, at) {
  let depth = 0;
  let brackets = 0;
  for (let i = at; i < tokens.length && i < at + 100; i++) {
    if (tokens[i].t === 'p' && Object.prototype.hasOwnProperty.call(OPENERS, tokens[i].v)) brackets++;
    else if (isP(tokens[i], ')') || isP(tokens[i], ']') || isP(tokens[i], '}')) brackets--;
    if (brackets < 0) return at;
    if (isP(tokens[i], '<')) depth++;
    else if (isP(tokens[i], '>')) depth--;
    else if (isP(tokens[i], '>=') || isP(tokens[i], ';')) return at;
    if (depth === 0) return isP(tokens[i + 1], '(') ? i + 1 : at;
  }
  return at;
}

// The token after the `<...>` of a type argument list that starts at `at`, a `(` or the template of a tagged call, or
// `at` when there is no such list.
function afterTypeArguments(tokens, at) {
  if (!isP(tokens[at], '<')) return at;
  const short = afterShortTypeArguments(tokens, at);
  if (short !== at) return short;
  const close = typeListsOf(tokens).get(at);
  if (close === undefined) return at;
  return isP(tokens[close + 1], '(') || isP(tokens[close + 1], '`(') ? close + 1 : at;
}

const matchesName = (name, patterns) => patterns.some((p) => (p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : name === p));

// The assertions among the tokens [from, to): calls with a matching name or a matching part of the dotted name.
// Further calls on the result of a counted one belong to the same assertion (TOOL-TEST-3).
function countAssertions(tokens, match, from, to, config) {
  const patterns = config.assertions;
  const chained = new Set(); // closing brackets of the calls of a counted chain
  let count = 0;
  for (let i = from; i < to; i++) {
    if (!isId(tokens[i])) continue;
    const open = afterTypeArguments(tokens, i + 1);
    if (!isP(tokens[open], '(') || isId(tokens[i - 1], 'function')) continue;
    let start = i;
    while (isDot(tokens[start - 1]) && isId(tokens[start - 2])) start -= 2;
    const parts = [];
    for (let k = start; k <= i; k += 2) parts.push(tokens[k].v);
    // `test.fail()` marks its case and is no check of it, whatever its name matches; a bare `fail()` is one
    const called = testCallAt(tokens, match, start, config);
    if (called !== null && called.open === open && writtenMarks(called, config).length > 0) continue;
    let receiver = start - 2;
    if (isP(tokens[receiver], '!')) receiver--;
    if (isDot(tokens[start - 1]) && chained.has(receiver)) {
      chained.add(match[open]);
    } else if (parts.some((p) => matchesName(p, patterns)) || matchesName(parts.join('.'), patterns)) {
      count++;
      chained.add(match[open]);
    }
  }
  return count;
}

const squeeze = (s) => s.replace(/\s+/g, ' ').trim();
const lineAt = (text) => {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  };
};

// ---- call form: cases and suites ------------------------------------------------------------------------------------

const MODIFIERS = ['each', 'for', 'skip', 'only', 'todo', 'concurrent', 'sequential', 'serial', 'parallel', 'fails',
  'failing', 'skipIf', 'runIf', 'fixme', 'fail', 'slow', 'shuffle'];
// these take an argument list of their own (the table, the condition) before the one that holds the name
const TAKES_ARGUMENTS = new Set(['each', 'for', 'skipIf', 'runIf']);

// The call of a test or suite function that starts at token `i`, or null.
function testCallAt(tokens, match, i, config) {
  if (!isId(tokens[i]) || isDot(tokens[i - 1]) || isId(tokens[i - 1], 'function') || isId(tokens[i - 1], 'new')) return null;
  let head = null;
  let pos = i;
  let dotted = tokens[i].v;
  const longest = Math.max(...[...config.testCalls, ...config.suiteCalls].map((c) => c.split('.').length), 1);
  for (let k = i, parts = 1; ; k += 2, parts++) {
    if (config.suiteCalls.includes(dotted)) { head = { name: dotted, suite: true }; pos = k + 1; }
    else if (config.testCalls.includes(dotted)) { head = { name: dotted, suite: false }; pos = k + 1; }
    if (parts >= longest || !isDot(tokens[k + 1]) || !isId(tokens[k + 2])) break;
    dotted += `.${tokens[k + 2].v}`;
  }
  if (head === null) return null;
  const modifiers = [];
  const literals = new Map(); // modifier -> its own argument, when that is the literal `true` or `false`
  const ownArgument = (open) => {
    const value = match[open] === open + 2 && isId(tokens[open + 1]) ? tokens[open + 1].v : null;
    if (value === 'true' || value === 'false') literals.set(modifiers[modifiers.length - 1], value);
  };
  let taken = true; // whether the last modifier already got its own argument list
  for (;;) {
    if (isDot(tokens[pos]) && isId(tokens[pos + 1])) {
      const m = tokens[pos + 1].v;
      if (!MODIFIERS.includes(m) && !config.marks.includes(m)) return null;
      modifiers.push(m);
      taken = !TAKES_ARGUMENTS.has(m);
      pos += 2;
      continue;
    }
    const open = afterTypeArguments(tokens, pos);
    if (!taken && isP(tokens[open], '`(')) { pos = match[open] + 1; taken = true; continue; }
    if (!isP(tokens[open], '(')) return null;
    const next = match[open] + 1;
    // the call of a table may carry type arguments of its own: `each([...])<T>('name', ...)`
    if (!taken && (isP(tokens[afterTypeArguments(tokens, next)], '(') || isDot(tokens[next]) || isP(tokens[next], '`('))) {
      ownArgument(open);
      pos = match[open] + 1;
      taken = true;
      continue;
    }
    if (isP(tokens[match[open] + 1], '{')) return null; // a method definition
    return { head, modifiers, literals, open, close: match[open], start: i };
  }
}

// The top-level arguments of the call that opens at `open`, each a token range [from, to).
function argumentsOf(tokens, match, open) {
  const args = [];
  let from = open + 1;
  for (let i = open + 1; i <= match[open]; i++) {
    if (i === match[open] || isP(tokens[i], ',')) {
      if (i > from) args.push([from, i]);
      from = i + 1;
    } else if (match[i] > i) {
      i = match[i];
    }
  }
  return args;
}

const holdsFunction = (tokens, [from, to]) => tokens.slice(from, to).some((tk) => isP(tk, '=>') || isId(tk, 'function'));

// These take a condition of their own. Whether the mark of one is conditional, by the literal it is given; null: it is no
// mark at all, since `skipIf(false)` and `runIf(true)` always run.
const OWN_CONDITION = {
  skipIf: (literal) => (literal === 'false' ? null : literal !== 'true'),
  runIf: (literal) => (literal === 'true' ? null : literal !== 'false'),
};

// The marks among the function name and the modifiers of a call.
const writtenMarks = (call, config) => [call.head.name, ...call.modifiers]
  .filter((m) => config.marks.includes(m) && OWN_CONDITION[m]?.(call.literals.get(m)) !== null);

// The marks of the options objects among the arguments, as [name, conditional] (TOOL-TEST-15).
function optionMarks(tokens, match, args, config) {
  const marks = [];
  for (const [from, to] of args) {
    if (!isP(tokens[from], '{') || match[from] !== to - 1) continue;
    for (const [start, end] of argumentsOf(tokens, match, from)) {
      const key = tokens[start].t === 'str' ? tokens[start].v.slice(1, -1) : tokens[start].v;
      if (!config.marks.includes(key)) continue;
      // `{ skip }` takes the value of a variable
      if (end === start + 1) { marks.push([key, true]); continue; }
      if (!isP(tokens[start + 1], ':')) continue;
      const value = tokens[start + 2];
      const whole = end === start + 3;
      if (whole && isId(value, 'false')) continue;
      const literal = (whole && (value.t === 'str' || value.t === 'num' || isId(value, 'true') || isId(value, 'null')))
        // a template literal without a substitution
        || (isP(value, '`(') && match[start + 2] === end - 1 && tokens.slice(start + 3, end - 1).every((tk) => tk.t === 'str'));
      marks.push([key, !literal]);
    }
  }
  return marks;
}

// Whether an argument after the name brings a function: a text that only mentions one does not.
const bringsFunction = (tokens, [from, to]) => tokens[from].t !== 'str' && !isP(tokens[from], '`(') && holdsFunction(tokens, [from, to]);

// A mark written twice on one node is conditional only when every writing of it is (TOOL-TEST-14).
const addMark = (marks, name, conditional) => marks.set(name, conditional && marks.get(name) !== false);

// Whether an argument is a function itself, not a value computed with one.
function isCallback(tokens, match, [from, to]) {
  if (isId(tokens[from], 'function') || (isId(tokens[from], 'async') && isId(tokens[from + 1], 'function'))) return true;
  for (let i = from; i < to; i++) {
    if (isP(tokens[i], '=>')) return true;
    if (match[i] > i) i = match[i];
  }
  return false;
}

// The range of the body of a case: the inside of its function, the whole argument when a wrapper holds the function.
function bodyOf(tokens, match, args) {
  const functions = args.slice(1).filter((a) => holdsFunction(tokens, a));
  if (functions.length === 0) return args.length > 1 ? [args[1][0], args[args.length - 1][1]] : [0, 0];
  const [from, to] = functions[functions.length - 1];
  for (let i = from; i < to; i++) {
    if (isP(tokens[i], '=>')) return isP(tokens[i + 1], '{') && match[i + 1] === to - 1 ? [i + 2, to - 1] : [i + 1, to];
    if (isId(tokens[i], 'function')) {
      let k = i + 1;
      while (k < to && !isP(tokens[k], '(')) k++;
      while (k < to && !isP(tokens[k], '{')) k = isP(tokens[k], '(') ? match[k] + 1 : k + 1;
      return k < to && match[k] === to - 1 ? [k + 1, to - 1] : [from, to];
    }
    if (match[i] > i) {
      // the function sits inside a group: a wrapper call, so the argument as a whole is the body
      if (holdsFunction(tokens, [i, match[i] + 1]) && !isP(tokens[match[i] + 1], '=>')) return [from, to];
      i = match[i];
    }
  }
  return [from, to];
}

function readCalls(path, text, jsx, config, work) {
  const tokens = tokenizeJs(text, jsx, work);
  const match = pair(tokens);
  const line = lineAt(text);
  const nodes = [];
  const open = []; // the declared nodes around the current token
  let file = null; // the whole file, a node only when a marking statement stands at its top level
  for (let i = 0; i < tokens.length; i++) {
    const call = testCallAt(tokens, match, i, config);
    if (call === null) continue;
    while (open.length > 0 && open[open.length - 1].end < i) open.pop();
    // the arguments are read several times below, and a case around others reads them again
    work.spend(call.close - i + open.length, tokens[i].s);
    const args = argumentsOf(tokens, match, call.open);
    const written = writtenMarks(call, config);
    let name = null;
    let literal = false;
    if (args.length > 0) {
      const [from, to] = args[0];
      if (to === from + 1 && tokens[from].t === 'str') {
        literal = true;
        name = tokens[from].v.slice(1, -1);
      } else if (isP(tokens[from], '`(') && match[from] === to - 1) {
        literal = true;
        name = text.slice(tokens[from].e, tokens[to - 1].s);
      } else {
        name = text.slice(tokens[from].s, tokens[to - 1].e);
      }
    }
    const inCase = open.some((node) => !node.suite);
    // without a literal name, only a function after it makes the first argument a name; otherwise it is a condition
    const nameless = !literal && !args.slice(1).some((a) => bringsFunction(tokens, a));
    const callback = args.length > 0 && isCallback(tokens, match, args[0]);
    // a marking statement (`test.skip(condition)` and the like) declares nothing and marks what it stands in
    const statement = written.length > 0 && (inCase || args.length === 0 || callback || nameless);
    // the condition of a statement is its first argument, unless that is a name or the literal `true`
    const onCondition = statement && args.length > 0 && !literal && !(args[0][1] === args[0][0] + 1 && isId(tokens[args[0][0]], 'true'));
    const marks = written.map((m) => [m, OWN_CONDITION[m] ? OWN_CONDITION[m](call.literals.get(m)) : onCondition]);
    if (statement) {
      let around = open[open.length - 1];
      if (around === undefined) {
        if (file === null) {
          file = { suite: true, file: true, name: path, marks: new Map(), parent: null, line: line(tokens[i].s), body: [], assertions: 0 };
        }
        around = file;
      }
      for (const [m, conditional] of marks) addMark(around.marks, m, conditional);
      continue;
    }
    // `test.slow()` and the like: a modifier without a name declares nothing
    if (args.length === 0 || ((nameless || callback) && call.modifiers.length > 0)) continue;
    const node = {
      suite: call.head.suite, name: squeeze(name), marks: new Map(), parent: null,
      line: line(tokens[i].s), end: call.close, body: [], assertions: 0,
    };
    for (const [m, conditional] of [...marks, ...optionMarks(tokens, match, args, config)]) addMark(node.marks, m, conditional);
    node.parent = [...open].reverse().find((o) => o.suite) || null;
    if (!node.suite) {
      const [from, to] = bodyOf(tokens, match, args);
      node.body = tokens.slice(from, to).map((tk) => tk.v);
      node.assertions = countAssertions(tokens, match, from, to, config);
    }
    nodes.push(node);
    open.push(node);
  }
  if (file !== null) {
    for (const node of nodes) if (node.parent === null) node.parent = file;
    nodes.push(file);
  }
  return nodes;
}

// ---- annotation form: methods and classes ---------------------------------------------------------------------------

const TYPE_WORDS = new Set(['class', 'interface', 'enum', 'record']);

// The `{` or `;` that ends a method header whose `)` stands before `at`, or -1: then what looked like a method is none
// (an annotated enum constant with arguments, for one).
function methodBody(tokens, match, at) {
  let k = at;
  while (isP(tokens[k], '[') || isP(tokens[k], ']')) k++;
  if (isId(tokens[k], 'throws') || isId(tokens[k], 'default')) {
    const fallback = tokens[k].v === 'default';
    for (k++; k < tokens.length; k++) {
      const tk = tokens[k];
      if (isP(tk, ';') || (!fallback && isP(tk, '{'))) return k;
      if (isP(tk, '}') || isP(tk, ')') || isP(tk, ']')) return -1;
      if (match[k] > k) k = match[k];
    }
    return -1;
  }
  return isP(tokens[k], '{') || isP(tokens[k], ';') ? k : -1;
}

function readJava(text, config, work) {
  const tokens = tokenizeJava(text);
  work.spend(text.length, 0);
  const match = pair(tokens);
  const line = lineAt(text);
  const nodes = [];
  const open = []; // the classes around the current token
  let pending = []; // the annotations of the declaration being read
  // a suffix, as in `DisabledOnOs`, states a condition; `Disabled("why")` states none
  const suffixes = (a, m) => a.startsWith(m) && /^\p{Lu}/u.test(a.slice(m.length));
  const marksOf = (annotations) => new Map(annotations
    .filter((a) => config.marks.some((m) => a === m || suffixes(a, m)))
    .map((a) => [a, config.marks.some((m) => suffixes(a, m))]));
  const isTest = (a) => config.testAnnotations.some((t) => a === t || t.endsWith(`.${a}`));
  for (let i = 0; i < tokens.length; i++) {
    const tk = tokens[i];
    while (open.length > 0 && open[open.length - 1].end < i) open.pop();
    if (isP(tk, '@') && isId(tokens[i + 1]) && !isId(tokens[i + 1], 'interface')) {
      let k = i + 1;
      while (isP(tokens[k + 1], '.') && isId(tokens[k + 2])) k += 2;
      pending.push(tokens[k].v);
      i = isP(tokens[k + 1], '(') ? match[k + 1] : k;
      continue;
    }
    if (isId(tk) && TYPE_WORDS.has(tk.v) && !isDot(tokens[i - 1]) && isId(tokens[i + 1]) && !isP(tokens[i + 1], '(')) {
      let k = i + 2;
      // a header ends at its body; a `;`, `=` or closing bracket first means the word was a name, not a type
      while (k < tokens.length && !['{', '}', ';', '=', ')', ']'].some((v) => isP(tokens[k], v))) k = match[k] > k ? match[k] + 1 : k + 1;
      work.spend(k - i, tk.s);
      if (k >= tokens.length) throw new Unreadable('a class without a body', tk.s);
      if (!isP(tokens[k], '{')) continue;
      const node = {
        suite: true, name: tokens[i + 1].v, marks: marksOf(pending), parent: open[open.length - 1] || null,
        line: line(tk.s), end: match[k], body: [], assertions: 0,
      };
      nodes.push(node);
      open.push(node);
      pending = [];
      i = k;
      continue;
    }
    if (pending.length > 0 && isId(tk) && isP(tokens[i + 1], '(') && !isDot(tokens[i - 1])) {
      const annotations = pending;
      pending = [];
      const k = methodBody(tokens, match, match[i + 1] + 1);
      work.spend((k < 0 ? match[i + 1] : k) - i, tk.s);
      if (k < 0) continue;
      if (annotations.some(isTest)) {
        const [from, to] = isP(tokens[k], '{') ? [k + 1, match[k]] : [k, k];
        nodes.push({
          suite: false, name: tk.v, marks: marksOf(annotations), parent: open[open.length - 1] || null,
          line: line(tk.s), end: isP(tokens[k], '{') ? match[k] : k,
          body: tokens.slice(from, to).map((t) => t.v), assertions: countAssertions(tokens, match, from, to, config),
        });
      }
      i = isP(tokens[k], '{') ? match[k] : k;
      continue;
    }
    if (isP(tk, ';') || isP(tk, '{') || isP(tk, '}') || isP(tk, '=')) pending = [];
  }
  return nodes;
}

// ---- the entry ------------------------------------------------------------------------------------------------------

const CALL_EXTENSIONS = /\.(?:js|jsx|ts|tsx|mjs|cjs|mts|cts)$/;

// The cases and suites of one test file, or Unreadable (its `line` says where). `bytes` is the file's content;
// `stats.work` receives the work the file cost.
function readTestFile(path, bytes, config, stats = {}) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw Object.assign(new Unreadable('not UTF-8 text', 0), { line: 1 });
  }
  let nodes;
  const work = workMeter(text.length);
  try {
    if (path.endsWith('.java')) nodes = readJava(text, config, work);
    else if (CALL_EXTENSIONS.test(path)) nodes = readCalls(path, text, !/\.[mc]?ts$/.test(path), config, work);
    else throw new Unreadable('neither a call-form nor a Java file name', 0);
    nameNodes(nodes, work);
  } catch (e) {
    if (e instanceof Unreadable) e.line = lineAt(text)(e.offset);
    throw e;
  } finally {
    stats.work = work.used;
  }
  return nodes;
}

// The full name of each node and the marks it carries, its own and those of what stands around it.
function nameNodes(nodes, work) {
  for (const node of nodes) {
    for (let p = node; p !== null; p = p.parent) work.spend(1, 0);
    const names = [node.name];
    // a whole file is named by its path and is no part of the names inside it
    for (let p = node.parent; p !== null && !p.file; p = p.parent) names.unshift(p.name);
    node.fullName = names.join(' > ');
    // what the node carries, written on it or on a suite around it
    node.carried = new Set();
    for (let p = node; p !== null; p = p.parent) for (const m of p.marks.keys()) node.carried.add(m);
  }
}

module.exports = { readTestFile, Unreadable };

// ui-story-parameters.cjs — what a source file says about the `parameters` of Storybook stories (UI-AFF-35), read without running it.
//
// Owns: a tokenizer for TS and JS (JSX included as far as the tokens go) and, over its tokens, the writes of a `parameters` property, the
// assignments to one, the re-exports, the module-level string constants and whether the parameters of a stories file are readable.
//
// Deliberately NOT here: imports and their resolution (ui-linkage.cjs), and what a readable story seeds (ui-story-helpers.cjs). It is no
// full parser and it tells no type from code: whatever it does not understand is reported as unreadable, never guessed. Where a form is
// told by the tokens around it, the answer is yes only when no other reading is left. Node core only.

'use strict';

const PUNCTUATORS = ['>>>=', '===', '!==', '**=', '<<=', '>>=', '&&=', '||=', '??=', '...', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.',
  '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**', '<<'];
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=']);
const KEYWORDS_BEFORE_EXPRESSION = new Set(['return', 'case', 'from', 'import', 'typeof', 'in', 'of', 'else', 'delete', 'void', 'throw', 'new', 'do', 'yield', 'await', 'export', 'default']);
const ID_START = /[\p{L}_$#]/u;
const ID_PART = /[\p{L}\p{N}\p{M}_$\u200c\u200d]/u;
const OPEN = { '(': ')', '[': ']', '{': '}' };

class Unreadable extends Error {}

// Tokens: {t: 'id' | 'str' | 'num' | 'punct' | 'regex', v, nl} — `nl` says a line break lies before the token. A template literal with a
// substitution is the tokens of its substitutions between parentheses, so it is never a string literal. `comments`, when given, receives the
// [start, end) of every comment.
// `literals`, when given, receives {from, to, at, substituted} for every string and template literal: its place in the text, its quotes
// included, and the index of the first token it gave.
function tokenize(text, comments = [], literals = null) {
  const out = [];
  let i = 0;
  let nl = false;
  const n = text.length;
  const push = (t, v) => { out.push({ t, v, nl }); nl = false; };
  const string = (quote) => {
    let j = i + 1;
    while (j < n && text[j] !== quote) {
      if (text[j] === '\n') throw new Unreadable('unterminated string');
      j += text[j] === '\\' ? 2 : 1;
    }
    if (j >= n) throw new Unreadable('unterminated string');
    if (literals !== null) literals.push({ from: i, to: j + 1, at: out.length, substituted: false });
    push('str', text.slice(i + 1, j));
    i = j + 1;
  };
  const template = () => {
    let j = i + 1;
    let start = j;
    let substituted = false;
    const literal = { from: i, to: i, at: out.length, substituted: false };
    if (literals !== null) literals.push(literal);
    for (;;) {
      if (j >= n) throw new Unreadable('unterminated template literal');
      if (text[j] === '\\') { j += 2; continue; }
      if (text[j] === '`') break;
      if (text[j] === '$' && text[j + 1] === '{') {
        substituted = true;
        push('punct', '(');
        i = j + 2;
        code(true);
        push('punct', ')');
        j = i;
        start = j;
        continue;
      }
      j++;
    }
    if (!substituted) push('str', text.slice(start, j));
    literal.substituted = substituted;
    literal.to = j + 1;
    i = j + 1;
  };
  // The `/` that closes a regular expression that starts at `i`, or -1. A scan that finds none reads to the end of its line, and a line of
  // many `/` would be read once for each: after the first such scan the answers for every position are computed once, from the back.
  let ends = null;
  const endsOfRegex = () => {
    // For a position, outside and inside a class.
    const outside = new Int32Array(n + 2).fill(-1);
    const inside = new Int32Array(n + 2).fill(-1);
    for (let j = n - 1; j >= 0; j--) {
      const c = text[j];
      if (c === '\n') continue;
      const next = c === '\\' ? j + 2 : j + 1;
      outside[j] = c === '/' ? j : (c === '[' ? inside : outside)[next];
      inside[j] = (c === ']' ? outside : inside)[next];
    }
    return outside;
  };
  const regexEnd = () => {
    if (ends !== null) return ends[i + 1];
    let inClass = false;
    for (let j = i + 1; j < n && text[j] !== '\n'; j++) {
      if (text[j] === '\\') j++;
      else if (text[j] === '[') inClass = true;
      else if (text[j] === ']') inClass = false;
      else if (text[j] === '/' && !inClass) return j;
    }
    ends = endsOfRegex();
    return -1;
  };
  // Reads code up to the end, or up to the `}` that closes a template substitution.
  function code(substitution) {
    let depth = 0;
    while (i < n) {
      const c = text[i];
      if (c === '\n') { nl = true; i++; continue; }
      if (/\s/.test(c)) { i++; continue; }
      if (c === '/' && text[i + 1] === '/') {
        const from = i;
        while (i < n && text[i] !== '\n') i++;
        comments.push([from, i]);
        continue;
      }
      if (c === '/' && text[i + 1] === '*') {
        const end = text.indexOf('*/', i + 2);
        if (end === -1) throw new Unreadable('unterminated comment');
        if (text.slice(i, end).includes('\n')) nl = true;
        comments.push([i, end + 2]);
        i = end + 2;
        continue;
      }
      if (c === '\'' || c === '"') {
        // an apostrophe in JSX text ("it's") would swallow what follows it
        const before = out[out.length - 1];
        if (i > 0 && ID_PART.test(text[i - 1]) && !(before && before.t === 'id' && KEYWORDS_BEFORE_EXPRESSION.has(before.v))) throw new Unreadable('a quote inside a word');
        string(c);
        continue;
      }
      if (c === '`') { template(); continue; }
      if (ID_START.test(c)) {
        let j = i + 1;
        while (j < n && ID_PART.test(text[j])) j++;
        push('id', text.slice(i, j));
        i = j;
        continue;
      }
      if (/[0-9]/.test(c)) {
        let j = i + 1;
        while (j < n && /[\w.]/.test(text[j])) j++;
        push('num', text.slice(i, j));
        i = j;
        continue;
      }
      if (c === '/') {
        const prev = out[out.length - 1];
        const operand = prev && (prev.t === 'str' || prev.t === 'num' || (prev.t === 'id' && !KEYWORDS_BEFORE_EXPRESSION.has(prev.v))
          || (prev.t === 'punct' && (prev.v === ')' || prev.v === ']' || prev.v === '<')));
        // `/>` closes a JSX tag, `</` opens a closing one
        const end = operand || text[i + 1] === '>' ? -1 : regexEnd();
        if (end !== -1) {
          push('regex', text.slice(i, end + 1));
          i = end + 1;
          continue;
        }
      }
      if (c === '{') depth++;
      if (c === '}') {
        if (substitution && depth === 0) { i++; return; }
        depth--;
      }
      const p = PUNCTUATORS.find((x) => text.startsWith(x, i)) || c;
      push('punct', p);
      i += p.length;
    }
    if (substitution) throw new Unreadable('unterminated template literal');
  }
  code(false);
  return out;
}

// The bracket pairs of the tokens: match[i] is the partner of a bracket, parent[i] the innermost opening bracket around token i (-1 none).
function brackets(tokens) {
  const match = new Array(tokens.length).fill(-1);
  const parent = new Array(tokens.length).fill(-1);
  const stack = [];
  tokens.forEach((tk, i) => {
    parent[i] = stack.length > 0 ? stack[stack.length - 1] : -1;
    if (tk.t !== 'punct') return;
    if (Object.prototype.hasOwnProperty.call(OPEN, tk.v)) stack.push(i);
    else if (tk.v === ')' || tk.v === ']' || tk.v === '}') {
      const o = stack.pop();
      if (o === undefined || OPEN[tokens[o].v] !== tk.v) throw new Unreadable('unbalanced brackets');
      match[o] = i;
      match[i] = o;
      parent[i] = parent[o];
    }
  });
  if (stack.length > 0) throw new Unreadable('unbalanced brackets');
  return { match, parent };
}

function analyzer(tokens) {
  const { match, parent } = brackets(tokens);
  const v = (i) => (tokens[i] === undefined ? undefined : tokens[i].v);
  const isP = (i, x) => tokens[i] !== undefined && tokens[i].t === 'punct' && tokens[i].v === x;
  const isId = (i, x) => tokens[i] !== undefined && tokens[i].t === 'id' && (x === undefined || tokens[i].v === x);

  // Whether a `(...)` group is certainly a parameter list: an arrow follows it at once, it belongs to `function`, or a body follows it on
  // the same line (a method). Anything else, an arrow with a return type included, may be a call.
  const isParameterList = (open) => {
    if (isP(match[open] + 1, '=>')) return true;
    if (isId(open - 1, 'function') || (isId(open - 1) && isId(open - 2, 'function'))) return true;
    const body = match[open] + 1;
    return isP(body, '{') && !tokens[body].nl && isId(open - 1) && !['if', 'while', 'for', 'switch', 'await', 'with'].includes(v(open - 1));
  };

  // Whether a `{` or `[` certainly declares names: behind `const`, `let`, `var` or `import`, in a parameter list, or in such a pattern.
  const patternMemo = new Map();
  const isPattern = (open) => {
    let r = patternMemo.get(open);
    if (r !== undefined) return r;
    patternMemo.set(open, false);
    const prev = open - 1;
    const up = parent[open];
    r = (isId(prev) && ['const', 'let', 'var', 'import'].includes(v(prev)))
      || (up !== -1 && (isP(up, '{') || isP(up, '[')) && ['{', ',', '[', ':'].includes(v(prev)) && isPattern(up))
      || (up !== -1 && isP(up, '(') && (isP(prev, '(') || isP(prev, ',')) && isParameterList(up));
    patternMemo.set(open, r);
    return r;
  };

  // Whether a `{` certainly opens an object (a type literal is read the same way): the only braces whose keys are written properties.
  const objectMemo = new Map();
  const isObject = (open) => {
    let r = objectMemo.get(open);
    if (r !== undefined) return r;
    objectMemo.set(open, false);
    const prev = open - 1;
    const up = parent[open];
    const after = match[open] + 1;
    r = false;
    if (!isPattern(open) && !isP(after, '=') && !isId(after, 'of') && !isId(after, 'in')) {
      if (['=', '&', '|', '<', '?', '...', '&&', '||', '??'].some((x) => isP(prev, x)) || isId(prev, 'return') || isId(prev, 'default')) r = true;
      else if (isP(prev, ':')) r = up !== -1 && isP(up, '{') && isObject(up);
      else if (up !== -1 && isP(up, '[')) r = (isP(prev, '[') || isP(prev, ',')) && !isPattern(up) && !isP(match[up] + 1, '=');
      // an argument: the group is followed by nothing that would make it a parameter list
      else if (up !== -1 && isP(up, '(') && (isP(prev, '(') || isP(prev, ','))) r = ends(match[up] + 1) || isP(match[up] + 1, '.');
    }
    objectMemo.set(open, r);
    return r;
  };

  // Whether an expression certainly ends before token j.
  const ends = (j) => {
    const tk = tokens[j];
    if (tk === undefined) return true;
    if (tk.t === 'punct') return [',', '}', ')', ']', ';'].includes(tk.v);
    return tk.nl && tk.t === 'id' && !['in', 'instanceof', 'as', 'satisfies'].includes(tk.v);
  };

  // The token behind a type of the plain forms that starts at token j (names with type arguments and `[]`, strings, joined by `|` or `&`),
  // or -1 for every other form.
  const typeRead = (from) => {
    let j = from;
    for (;;) {
      if (tokens[j] !== undefined && tokens[j].t === 'str') j++;
      else if (isId(j)) {
        j++;
        while (isP(j, '.') && isId(j + 1)) j += 2;
        if (isP(j, '<')) {
          let depth = 0;
          for (; j < tokens.length; j++) {
            if (isP(j, '<')) depth++;
            else if (isP(j, '>')) {
              depth--;
              if (depth === 0) break;
            } else if (tokens[j].t !== 'id' && tokens[j].t !== 'str' && !['.', ',', '[', ']', '|', '&'].includes(v(j))) return -1;
          }
          if (depth !== 0) return -1;
          j++;
        }
      } else return -1;
      while (isP(j, '[') && isP(j + 1, ']')) j += 2;
      if (!isP(j, '|') && !isP(j, '&')) return j;
      j++;
    }
  };

  // Whether the value that ends before token j ends there, `as` and `satisfies` with a plain type behind it at most; the token behind it,
  // else -1.
  const valueEnd = (from) => {
    let j = from;
    while (j !== -1 && (isId(j, 'as') || isId(j, 'satisfies'))) j = typeRead(j + 1);
    return j !== -1 && ends(j) ? j : -1;
  };

  // The end of the member chain that starts at token i (`parameters.a[0].b`): the index of the token after it and the names in it.
  const chain = (i) => {
    const names = [];
    let j = i + 1;
    for (;;) {
      if ((isP(j, '.') || isP(j, '?.')) && isId(j + 1)) { names.push(v(j + 1)); j += 2; continue; }
      if (isP(j, '[')) {
        if (tokens[j + 1] && tokens[j + 1].t === 'str' && match[j] === j + 2) names.push(v(j + 1));
        j = match[j] + 1;
        continue;
      }
      if (isP(j, '!')) { j++; continue; }
      return { after: j, names };
    }
  };

  // Whether token i lies in the first argument of `Object.assign(` (or names the property of `Object.defineProperty(`).
  const isObjectWrite = (i) => {
    for (let o = parent[i]; o !== -1; o = parent[o]) {
      if (!isP(o, '(') || !isId(o - 3, 'Object') || !isP(o - 2, '.')) continue;
      if (v(o - 1) === 'defineProperty') return true;
      if (v(o - 1) !== 'assign') continue;
      for (let j = o + 1; j < i; j++) {
        if (isP(j, ',') && parent[j] === o) return false;
      }
      return true;
    }
    return false;
  };

  // The object literal that starts at `open`: {spread, computed, props: Map name -> [value token ranges or null for a method]}.
  const literal = (open) => {
    const res = { spread: false, computed: false, props: new Map() };
    let start = open + 1;
    for (let j = open + 1; j <= match[open]; j++) {
      if (match[j] > j) { j = match[j]; continue; }
      if (j !== match[open] && !isP(j, ',')) continue;
      if (j > start) {
        if (isP(start, '...')) res.spread = true;
        else if (isP(start, '[')) res.computed = true;
        else {
          let k = start;
          while (['get', 'set', 'async'].includes(v(k)) && isId(k + 1) && k + 1 < j) k++;
          const name = v(k);
          let value = null;
          if (k === start && k + 1 === j && isId(k)) value = [k, j];
          else if (k === start && isP(k + 1, ':')) value = [k + 2, j];
          if (!res.props.has(name)) res.props.set(name, []);
          res.props.get(name).push(value);
        }
      }
      start = j + 1;
    }
    return res;
  };

  // Every write of a `parameters` property and every assignment to one: {writes: [{open}] (open: the `{` of an object literal value, else -1),
  // assigns: [names of the member chain]}.
  const writes = [];
  const assigns = [];
  const valueWrite = (at) => {
    const open = isP(at, '{') ? at : -1;
    // `{…}.x` or `{…} || y` is no literal
    const ok = open !== -1 && valueEnd(match[open] + 1) !== -1;
    writes.push({ open: ok ? open : -1 });
  };
  tokens.forEach((tk, i) => {
    if (tk.v !== 'parameters' || (tk.t !== 'id' && tk.t !== 'str')) return;
    const up = parent[i];
    if (tk.t === 'str') {
      if (isP(i + 1, ':') && up !== -1 && isP(up, '{')) { if (!isPattern(up)) valueWrite(i + 2); return; }
      if (isP(i - 1, '[') && isP(i + 1, ']')) {
        if (isP(i + 2, ':')) { valueWrite(i + 3); return; }
        const c = chain(i - 2);
        if (ASSIGN.has(v(c.after))) assigns.push(c.names);
        return;
      }
      if (isObjectWrite(i)) assigns.push([]);
      return;
    }
    const c = chain(i);
    const member = isP(i - 1, '.') || isP(i - 1, '?.');
    const declared = ['const', 'let', 'var'].includes(v(i - 1));
    if (!declared && (ASSIGN.has(v(c.after)) || isP(c.after, '++') || isP(c.after, '--'))) { assigns.push(c.names); return; }
    if (isObjectWrite(i)) { assigns.push(c.names); return; }
    if (member || up === -1 || !isP(up, '{')) return;
    const keyPlace = ['{', ',', ';'].includes(v(i - 1)) || ['get', 'set', 'async', 'static', 'readonly', 'public', 'private', 'protected', 'override'].includes(v(i - 1));
    if (!keyPlace || isPattern(up)) return;
    if (isP(i + 1, ':')) valueWrite(i + 2);
    else if (isP(i + 1, ',') || isP(i + 1, '}') || isP(i + 1, '(')) writes.push({ open: -1 });
  });

  // Whether a member access follows the expression that ends before token j.
  const accessed = (j) => {
    while (isP(j, '!') && !tokens[j].nl) j++;
    return isP(j, '.') || isP(j, '?.') || isP(j, '[');
  };
  // UI-AFF-47: the only appearances of the name `parameters` that leave a file readable, in a type as in code. Whatever is not listed here
  // hands the object on, or may.
  const allowed = (i) => {
    // a string that is the name is never allowed
    if (tokens[i].t !== 'id' || isP(i - 1, '...')) return false;
    // a member read that another member access follows
    if (isP(i - 1, '.') || isP(i - 1, '?.')) return accessed(i + 1);
    // a bare name that a member access follows
    if (accessed(i + 1)) return true;
    // a declared name
    if (['const', 'let', 'var', 'function', 'class'].includes(v(i - 1)) || isP(i + 1, '=>')) return true;
    const up = parent[i];
    if (up === -1) return false;
    const starts = ['{', ',', ';', '['].includes(v(i - 1));
    // a property key that is written, a method included
    if (isP(up, '{') && (isP(i + 1, ':') || isP(i + 1, '('))) return starts && isObject(up);
    // a name that a pattern declares
    if ((isP(up, '{') || isP(up, '[')) && isPattern(up)) return (starts || isP(i - 1, ':')) && [',', '}', ']', '='].includes(v(i + 1));
    // a function parameter
    return isP(up, '(') && ['(', ','].includes(v(i - 1)) && [')', ',', ':', '=', '?'].includes(v(i + 1)) && isParameterList(up);
  };
  const escapes = tokens.filter((tk, i) => tk.v === 'parameters' && (tk.t === 'id' || tk.t === 'str') && !allowed(i)).length;

  const imported = new Set();
  let reexports = false;
  tokens.forEach((tk, i) => {
    if (tk.t !== 'id' || isP(i - 1, '.')) return;
    if (tk.v === 'import' && !isP(i + 1, '(') && !isP(i + 1, '.')) {
      // the clause ends at the specifier; a string before `as` is the name of an import (ES2022)
      for (let j = i + 1; j < tokens.length && !isId(j, 'from') && (tokens[j].t !== 'str' || isId(j + 1, 'as')) && !isP(j, ';'); j++) {
        if (isId(j) && v(j) !== 'type' && v(j) !== 'as') imported.add(v(j));
      }
    }
  });
  tokens.forEach((tk, i) => {
    if (tk.t !== 'id' || tk.v !== 'export' || isP(i - 1, '.')) return;
    if (isP(i + 1, '*')) reexports = true;
    else if (isP(i + 1, '{')) {
      if (isId(match[i + 1] + 1, 'from')) reexports = true;
      for (let j = i + 2; j < match[i + 1]; j++) if (isId(j) && imported.has(v(j))) reexports = true;
    } else if (isId(i + 1, 'default') && isId(i + 2) && imported.has(v(i + 2))) reexports = true;
  });

  // The module-level `const`s of the file that are a plain string literal: name -> {value, at: the token of the declared name}.
  const constants = () => {
    const out = new Map();
    for (let i = 0; i < tokens.length; i++) {
      if (!isId(i, 'const') || parent[i] !== -1) continue;
      for (let j = i + 1; isId(j); j++) {
        let k = j + 1;
        if (isP(k, ':')) k = typeRead(k + 1);
        if (k === -1 || !isP(k, '=') || tokens[k + 1] === undefined || tokens[k + 1].t !== 'str') break;
        const end = valueEnd(k + 2);
        if (end === -1) break;
        out.set(v(j), { value: v(k + 1), at: j });
        // the next declarator, if any
        if (!isP(end, ',')) break;
        j = end;
      }
    }
    return out;
  };

  // Whether every appearance of a constant is one that cannot bind the name again: its declaration, one of the `values` read, a member
  // name or a property key. Any other may be a parameter or a pattern that shadows it.
  const unshadowed = (name, at, values) => tokens.every((tk, i) => tk.t !== 'id' || tk.v !== name || i === at || values.has(i)
    || isP(i - 1, '.') || isP(i - 1, '?.')
    || (isP(i + 1, ':') && (isP(i - 1, '{') || isP(i - 1, ',')) && parent[i] !== -1 && isP(parent[i], '{')));

  const hasKey = () => tokens.some((tk, i) => (tk.v === 'ds' || tk.v === 'screen') && (tk.t === 'id' || tk.t === 'str')
    && (isP(i + 1, ':') || isP(i + 1, ',') || isP(i + 1, '}')) && parent[i] !== -1 && isP(parent[i], '{') && !isPattern(parent[i]));

  const namesKey = () => tokens.some((tk) => (tk.v === 'ds' || tk.v === 'screen') && (tk.t === 'id' || tk.t === 'str'));

  return { tokens, match, writes, assigns, escapes, reexports, literal, constants, unshadowed, valueEnd, hasKey, namesKey };
}

// The analysis of a source text, or null when it cannot be tokenized.
function analyze(text) {
  try {
    return analyzer(tokenize(text));
  } catch (e) {
    if (e instanceof Unreadable) return null;
    throw e;
  }
}

// The `ds` and `screen` values a stories file states, {ds: [], screen: []}, or null when it is not readable so far as the file alone says
// (UI-AFF-35); what the other modules of its walk write, and whether each value names an element or a screen, is the caller's check.
function ownParameters(a) {
  if (a === null || a.reexports || a.assigns.length > 0 || a.escapes > 0) return null;
  const found = { ds: [], screen: [] };
  let constants = null;
  // constant name -> the tokens where it is read as a value
  const read = new Map();
  for (const w of a.writes) {
    if (w.open === -1) return null;
    const lit = a.literal(w.open);
    if (lit.spread || lit.computed) return null;
    for (const key of ['ds', 'screen']) {
      for (const value of lit.props.get(key) || []) {
        if (value === null) return null;
        const [from] = value;
        const tk = a.tokens[from];
        if (tk === undefined || a.valueEnd(from + 1) === -1) return null;
        if (tk.t === 'str') { found[key].push(tk.v); continue; }
        if (tk.t !== 'id') return null;
        if (constants === null) constants = a.constants();
        if (!constants.has(tk.v)) return null;
        if (!read.has(tk.v)) read.set(tk.v, new Set());
        read.get(tk.v).add(from);
        found[key].push(constants.get(tk.v).value);
      }
    }
  }
  for (const [name, values] of read) if (!a.unshadowed(name, constants.get(name).at, values)) return null;
  return found.ds.length + found.screen.length > 0 ? found : null;
}

// Whether a module that is no stories file and no `.storybook` module writes a `parameters` property that names `ds` or `screen`. An object
// with a spread or a computed key may name them, and so may a value that is no literal in a module that writes such a key somewhere.
function namesStoryKeys(a) {
  if (a.escapes > 0 && a.namesKey()) return true;
  for (const names of a.assigns) {
    if (names.includes('ds') || names.includes('screen') || a.hasKey()) return true;
  }
  for (const w of a.writes) {
    if (w.open === -1) { if (a.hasKey()) return true; continue; }
    const lit = a.literal(w.open);
    if (lit.spread || lit.computed || lit.props.has('ds') || lit.props.has('screen')) return true;
  }
  return false;
}

module.exports = { analyze, ownParameters, namesStoryKeys, tokenize, brackets, ASSIGN };

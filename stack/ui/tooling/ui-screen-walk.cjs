// ui-screen-walk.cjs — the screen walk of ui-affected.cjs (UI-AFF-38 to UI-AFF-46, UI-AFF-50 to UI-AFF-56, UI-WEB-629, UI-WEB-630): which screens and layouts a changed script reaches by
// its importers, and when nobody can tell.
//
// Owns: the importer graph over every script the application can bundle, where a way of the walk ends, the narrowing of barrels, the application entries, the dead modules and the
// doubts of that walk. The graph is built once per run and shared by every changed file.
//
// Deliberately NOT here: the verdict (ui-affected.cjs), a second parser or resolver (specifiers, resolver, loads that cannot be followed,
// symbolic links and story readers are those of ui-story-helpers.cjs and ui-linkage.cjs, the token reader is that of
// ui-story-parameters.cjs). No type is told from code. Every form read here is one of a closed list; whatever is not in it widens.
// Node core only. Under-selection is the failure that must never happen.

'use strict';

const fs = require('fs');
const cp = require('child_process');
const path = require('path');
const linkage = require('./ui-linkage.cjs');
const { tokenize, brackets, ASSIGN } = require('./ui-story-parameters.cjs');
const { quotedTexts } = require('./ui-story-helpers.cjs');

const { cmp } = linkage;
const SCRIPT_RE = /\.(?:[cm]?[jt]sx?)$/;
const HELPER_EXT_RE = /\.(?:ts|tsx|js|jsx)$/;
const TEST_RE = /\.(?:spec|test)\./;
const STORY_RE = /\.stories\.(?:[^/]*\.)?(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|mdx|vue|svelte|astro)$/;
// UI-AFF-44: stories files that no walk can read.
const UNWALKED_RE = /\.(?:mdx|vue|svelte|astro)$/;
const VARIANTS = ['ios', 'android', 'native', 'web', 'windows', 'macos', 'tv'];
const VARIANT_RE = new RegExp(`\\.(?:${VARIANTS.join('|')})$`);
const SB_DIRS = ['.storybook', '.rnstorybook'];
const SB_ENTRY_RE = /^(?:main|preview|manager|middleware|config|addons|vitest\.setup|test-runner)\.(?:js|jsx|mjs|cjs|ts|tsx|mts|mtsx|cts|ctsx)$/;
const SB_HTML = ['preview-head.html', 'preview-body.html', 'manager-head.html'];
// UI-WEB-630: what a file of no screen wraps by, and what a screen wraps by as a whole.
const WRAP_ELEMENT_RE = /<(?:Outlet|router-outlet|ng-content|[\w.$-]*Provider)(?![\w.$-])|\buseOutlet\b/;
const OUTLET_RE = /<(?:Outlet|router-outlet)(?![\w.$-])|\buseOutlet\b/;
const STYLESHEET_RE = /\.(?:css|scss|sass|less)$/;
// UI-AFF-56: the ends of a compiled name, which its TypeScript source has too
const JS_END_RE = /\.(?:js|jsx|mjs|cjs)$/;
// what a comment may be, for a script whose tokens cannot be told: it takes more away than the comments, never less
const LOOSE_COMMENT_RE = /\/\*[\s\S]*?\*\/|\/\/.*$/gm;
// UI-WEB-629: `import()` or `require()` of a template literal; a substitution holds no brace and no backtick.
const TEMPLATE_LOAD_RE = /(?<![.\w$])(?:import|require)\s*\(\s*`((?:\\.|\$\{[^{}`]*\}|[^`\\$]|\$(?!\{))*)`\s*(?=[,)])/g;
const ROUTE_TEXT_RE = /\bload(?:Component|Children)\b|<Route\b/;
const ALL = null;

const base = (rel) => path.posix.basename(rel);
const dir = (rel) => path.posix.dirname(rel);
const stem = (rel) => rel.replace(/\.[^./]+$/, '');
const sbDirOf = (rel) => {
  const parts = rel.split('/');
  const at = parts.findIndex((s) => SB_DIRS.includes(s));
  return at === -1 || at === parts.length - 1 ? null : parts.slice(0, at + 1).join('/');
};

// ---------------------------------------------------------------------------
// What a script says, read from its tokens
// ---------------------------------------------------------------------------

function parse(text) {
  try {
    const tokens = tokenize(text);
    return Object.assign({ tokens }, brackets(tokens));
  } catch (_) {
    return null;
  }
}

const isV = (tk, v) => tk !== undefined && tk.t !== 'str' && tk.v === v;
const isName = (tk) => tk !== undefined && (tk.t === 'id' || tk.t === 'str');

// The names of the entries of `{ a, b as c, type d }` between the braces at `open`: {from: [first names], to: [given names]}, else null.
function braceNames(p, open) {
  const { tokens, match } = p;
  const from = [];
  const to = [];
  let segment = [];
  const flush = () => {
    if (segment.length > 1 && segment[0].v === 'type' && segment[1].v !== 'as') segment = segment.slice(1);
    if (segment.length === 0) return true;
    if (segment.length === 1) { from.push(segment[0].v); to.push(segment[0].v); }
    else if (segment.length === 3 && segment[1].v === 'as') { from.push(segment[0].v); to.push(segment[2].v); }
    else return false;
    segment = [];
    return true;
  };
  for (let i = open + 1; i < match[open]; i++) {
    if (isV(tokens[i], ',')) { if (!flush()) return null; }
    else if (isName(tokens[i])) segment.push(tokens[i]);
    else return null;
  }
  return flush() ? { from, to } : null;
}

// The `import` and `export … from` statements of a closed form: {spec: index of the specifier token, names: [taken] or ALL, exporting,
// given: [[taken, given]], star, typeOnly, start, end}.
function statementsFrom(p) {
  const { tokens, match } = p;
  const out = [];
  tokens.forEach((tk, i) => {
    if (tk.t !== 'id' || (tk.v !== 'import' && tk.v !== 'export') || isV(tokens[i - 1], '.')) return;
    const exporting = tk.v === 'export';
    let k = i + 1;
    let typeOnly = false;
    if (isV(tokens[k], 'type') && !isV(tokens[k + 1], 'from') && !isV(tokens[k + 1], ',')) { typeOnly = true; k++; }
    const names = [];
    const given = [];
    let all = false;
    let star = false;
    if (!exporting && tokens[k] !== undefined && tokens[k].t === 'id' && tokens[k].v !== 'from') {
      names.push('default');
      k++;
      if (isV(tokens[k], ',')) k++;
    }
    if (isV(tokens[k], '{')) {
      const b = braceNames(p, k);
      if (b === null) return;
      names.push(...b.from);
      given.push(...b.to.map((to, n) => [b.from[n], to]));
      k = match[k] + 1;
    } else if (isV(tokens[k], '*')) {
      all = true;
      star = true;
      k++;
      if (isV(tokens[k], 'as')) { given.push([null, tokens[k + 1] && tokens[k + 1].v]); star = false; k += 2; }
    }
    if (!isV(tokens[k], 'from') || tokens[k + 1] === undefined || tokens[k + 1].t !== 'str') return;
    out.push({ spec: k + 1, names: all ? ALL : names, exporting, given, star, typeOnly, start: i, end: k + 2 });
  });
  return out;
}

// The one member that `import('x').then((m) => m.A)`, `.then(m => m.A)` or `.then(({ A }) => A)` takes, `at` being the specifier; else null.
function thenMember(p, at) {
  const { tokens } = p;
  const v = (i) => (tokens[i] === undefined || tokens[i].t === 'str' ? '' : tokens[i].v);
  const id = (i) => (tokens[i] !== undefined && tokens[i].t === 'id' ? tokens[i].v : null);
  if (v(at - 1) !== '(' || v(at - 2) !== 'import' || v(at + 1) !== ')' || v(at + 2) !== '.' || v(at + 3) !== 'then' || v(at + 4) !== '(') return null;
  let k = at + 5;
  if (v(k) === '(' && v(k + 1) === '{' && id(k + 2) !== null && v(k + 3) === '}' && v(k + 4) === ')' && v(k + 5) === '=>') {
    return id(k + 6) === id(k + 2) && v(k + 7) === ')' ? id(k + 2) : null;
  }
  let param;
  if (v(k) === '(' && id(k + 1) !== null && v(k + 2) === ')') { param = id(k + 1); k += 3; } else if (id(k) !== null) { param = id(k); k += 1; } else return null;
  return v(k) === '=>' && id(k + 1) === param && v(k + 2) === '.' && id(k + 3) !== null && v(k + 4) === ')' ? id(k + 3) : null;
}

// What each specifier of a script takes (ALL or a set of names), and the specifiers it loads by value.
function loadsOf(text, p) {
  const takes = new Map();
  const values = new Set();
  const specs = new Set(linkage.specifiersOf(text));
  if (p === null) return { takes, values, specs };
  const { tokens } = p;
  const forms = new Map(statementsFrom(p).map((s) => [s.spec, s]));
  tokens.forEach((tk, i) => {
    if (tk.t !== 'str' || !specs.has(tk.v)) return;
    const form = forms.get(i);
    let names = ALL;
    if (form !== undefined) {
      names = form.names;
      if (!form.typeOnly) values.add(tk.v);
    } else {
      const member = thenMember(p, i);
      if (member !== null) names = [member];
      if (isV(tokens[i - 1], 'import') || (isV(tokens[i - 1], '(') && (isV(tokens[i - 2], 'import') || isV(tokens[i - 2], 'require')))) values.add(tk.v);
    }
    const before = takes.get(tk.v);
    if (names === ALL || before === ALL) takes.set(tk.v, ALL);
    else takes.set(tk.v, new Set([...(before || []), ...names]));
  });
  return { takes, values, specs };
}

// A barrel: every statement is `export * from`, `export * as n from` or `export { … } from` (UI-AFF-40), else null.
function barrelOf(p) {
  if (p === null || p.tokens.length === 0) return null;
  const forms = new Map(statementsFrom(p).filter((s) => s.exporting).map((s) => [s.start, s]));
  const out = [];
  let i = 0;
  while (i < p.tokens.length) {
    const s = forms.get(i);
    if (s === undefined) return null;
    out.push(s);
    i = isV(p.tokens[s.end], ';') ? s.end + 1 : s.end;
  }
  return out;
}

const DECLARATORS = new Set(['import', 'export', 'const', 'let', 'var', 'function', 'class', 'interface', 'type', 'enum', 'declare']);

// The names a module exports itself, `default` included: {names, stars: [specifiers]}, or null when not every one can be read.
function exportsIn(p) {
  if (p === null) return null;
  const { tokens, match, parent } = p;
  if (tokens.some((t) => t.t === 'id' && (t.v === 'exports' || t.v === 'module'))) return null;
  const names = new Set();
  const stars = [];
  const word = (i) => (tokens[i] !== undefined && tokens[i].t === 'id' ? tokens[i].v : null);
  for (let i = 0; i < tokens.length; i++) {
    if (parent[i] !== -1 || tokens[i].t !== 'id' || tokens[i].v !== 'export') continue;
    let k = i + 1;
    if (word(k) === 'declare') k++;
    if (word(k) === 'type' && (isV(tokens[k + 1], '{') || isV(tokens[k + 1], '*'))) k++;
    if (isV(tokens[k], '*')) {
      if (word(k + 1) === 'as' && isName(tokens[k + 2])) names.add(tokens[k + 2].v);
      else if (word(k + 1) === 'from' && tokens[k + 2] !== undefined && tokens[k + 2].t === 'str') stars.push(tokens[k + 2].v);
      else return null;
      continue;
    }
    if (isV(tokens[k], '{')) {
      const b = braceNames(p, k);
      if (b === null) return null;
      for (const n of b.to) names.add(n);
      continue;
    }
    if (word(k) === 'default') { names.add('default'); continue; }
    if (word(k) === 'abstract' || word(k) === 'async') k++;
    const kind = word(k);
    if (kind === 'const' && word(k + 1) === 'enum') k++;
    if (kind === 'function' && isV(tokens[k + 1], '*')) k++;
    if (!['const', 'let', 'var', 'function', 'class', 'interface', 'enum', 'type'].includes(kind) || word(k + 1) === null) return null;
    names.add(word(k + 1));
    if (kind === 'const' || kind === 'let' || kind === 'var') {
      // a second declarator would export a name that is not seen: a comma before the next statement is unreadable
      for (let j = k + 2; j < tokens.length; j++) {
        const t = tokens[j];
        if (isV(t, ';') || (t.nl && t.t === 'id' && DECLARATORS.has(t.v))) break;
        if (isV(t, ',')) return null;
        if (match[j] > j) j = match[j];
      }
    }
  }
  return { names, stars };
}

const NOT_A_CALLEE = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'typeof', 'in', 'of', 'delete', 'void', 'throw', 'case', 'else', 'do', 'await', 'yield', 'extends', 'as', 'satisfies', 'new', 'from', 'keyof', 'is', 'default']);
const NOT_A_TAG = new Set([...NOT_A_CALLEE, 'import', 'type', 'module', 'declare', 'readonly', 'asserts', 'export', 'get', 'set', 'static', 'async']);
const STARTERS = new Set(['import', 'export', 'const', 'let', 'var', 'function', 'class', 'interface', 'type', 'enum', 'abstract', 'async', 'declare', '@', ';']);
const MODIFIERS = new Set(['async', 'static', 'get', 'set', 'public', 'private', 'protected', 'readonly', 'override', '*']);
const BUILT = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);

// Whether loading the script runs nothing but declarations (UI-AFF-41); `external(spec)` says a package no file of the project holds.
// A construct that is not understood is loud.
function isQuiet(p, external) {
  if (p === null) return false;
  const { tokens, match, parent } = p;
  const n = tokens.length;
  const v = (i) => (tokens[i] === undefined || tokens[i].t === 'str' ? '' : tokens[i].v);
  const outside = new Set();
  for (const s of statementsFrom(p)) {
    if (s.exporting || !external(tokens[s.spec].v)) continue;
    for (let i = s.start + 1; i < s.spec - 1; i++) if (tokens[i].t === 'id' && !['type', 'as', 'from'].includes(tokens[i].v)) outside.add(tokens[i].v);
  }
  // UI-AFF-53: `X.member = <literal>` on a name the file declares; `at` is the `=`
  const declared = new Set();
  for (let i = 1; i < n; i++) if (parent[i] === -1 && ['const', 'let', 'var', 'function', 'class'].includes(v(i - 1)) && tokens[i].t === 'id') declared.add(tokens[i].v);
  const literalSet = (at) => {
    const name = tokens[at - 3];
    const value = tokens[at + 1];
    const after = tokens[at + 2];
    return name !== undefined && declared.has(name.v) && v(at - 2) === '.' && tokens[at - 1].t === 'id' && v(at) === '='
      && (at === 3 || v(at - 4) === ';' || v(at - 4) === '}' || name.nl)
      && value !== undefined && (value.t === 'str' || value.t === 'num' || ['true', 'false', 'null'].includes(value.v))
      && (after === undefined || v(at + 2) === ';' || (after.nl && after.t === 'id'));
  };
  // an import that binds no name is a side effect wherever its statement starts; that of a stylesheet is quiet
  for (let i = 0; i < n; i++) {
    if (parent[i] !== -1 || v(i) !== 'import' || v(i - 1) === '.' || v(i + 1) === '(' || v(i + 1) === '.') continue;
    const next = tokens[i + 1];
    if (next === undefined || (next.t === 'str' && !STYLESHEET_RE.test(next.v)) || (v(i + 1) === '{' && v(i + 2) === '}')) return false;
  }
  // every statement at the top starts as a declaration, an import or a re-export does
  for (let i = 0; i < n; i++) {
    const t = tokens[i];
    if (parent[i] !== -1 || !(i === 0 || v(i - 1) === ';' || (v(i - 1) === '}' && t.nl && t.t === 'id' && !['from', 'as', 'satisfies'].includes(t.v)))) continue;
    // a closing bracket after the last `;` of a body has the parent of its opening one
    if (isV(t, '}') || isV(t, ')') || isV(t, ']')) continue;
    // the specifier of a stylesheet import is the string that follows `import`
    if (t.t === 'str' && v(i - 1) === 'import') continue;
    if (literalSet(i + 3)) continue;
    if (t.t === 'str' || !STARTERS.has(t.v)) return false;
  }
  const fieldBodies = new Set();
  // the body `{` of a function or method whose parameters end at `close`, a return type skipped; -1 when there is none
  const bodyAfter = (close) => {
    if (v(close + 1) === '{') return close + 1;
    if (v(close + 1) !== ':') return -1;
    for (let k = close + 2; k < n; k++) {
      if (v(k) === ';' || v(k) === '=' || v(k) === '}' || v(k) === ')') return -1;
      if (v(k) === '{' && ![':', '|', '&', '<', ','].includes(v(k - 1))) return k;
      if (match[k] > k) k = match[k];
    }
    return -1;
  };
  // whether the callee chain that ends at the token `at` starts at an allowed binding
  const allowedCallee = (at) => {
    let k = at;
    if (v(k) === '?.') k--;
    for (;;) {
      if (v(k) === '>' || v(k) === '>>') {
        let depth = 0;
        for (; k >= 0; k--) {
          if (v(k) === '>') depth++;
          else if (v(k) === '>>') depth += 2;
          else if (v(k) === '<') depth--;
          if (depth === 0) break;
        }
        k--;
      } else if (v(k) === ')' || v(k) === ']') k = match[k] - 1;
      else if (tokens[k] !== undefined && tokens[k].t === 'id') {
        if (v(k - 1) !== '.' && v(k - 1) !== '?.') break;
        k -= 2;
      } else return false;
    }
    const root = tokens[k].v;
    if (v(k - 1) === 'new' || outside.has(root)) return true;
    if (root === 'Symbol') return k === at;
    return root === 'Object' && v(k + 1) === '.' && v(k + 2) === 'freeze' && k + 2 === at;
  };
  for (let i = 0; i < n; i++) {
    const t = tokens[i];
    const before = tokens[i - 1];
    if (t.t === 'str') {
      // a tagged template without a substitution is a name followed by a string
      const tagged = before !== undefined && !t.nl && ((before.t === 'id' && !NOT_A_TAG.has(before.v)) || v(i - 1) === ']' || (v(i - 1) === ')' && v(i + 1) === ''));
      if (tagged && !allowedCallee(i - 1)) return false;
      continue;
    }
    const word = t.v;
    if (word === 'static' && v(i + 1) === '{') return false;
    if (word === 'import' && v(i + 1) === '(') return false;
    if (word === 'delete' || word === '++' || word === '--') return false;
    if (word === 'class' || word === 'enum') {
      let k = i + 1;
      while (k < n && v(k) !== '{') k = match[k] > k ? match[k] + 1 : k + 1;
      fieldBodies.add(k);
      continue;
    }
    if (word === 'interface') {
      let k = i + 1;
      while (k < n && v(k) !== '{') k++;
      if (k < n) i = match[k];
      continue;
    }
    if (word === '{' && v(i - 1) === '=' && v(i - 3) === 'type') { i = match[i]; continue; }
    if (word === 'function') {
      let k = i + 1;
      while (k < n && v(k) !== '(') k++;
      if (k >= n) return false;
      const body = bodyAfter(match[k]);
      i = body === -1 ? match[k] : match[body];
      continue;
    }
    if (word === '=>') {
      let k = i + 1;
      if (v(k) === '{') { i = match[k]; continue; }
      for (let first = true; k < n; first = false) {
        if (!first && (tokens[k].nl || [',', ';', ':', '=', ')', ']', '}'].includes(v(k)))) break;
        k = match[k] > k ? match[k] + 1 : k + 1;
      }
      i = k - 1;
      continue;
    }
    if (word === 'new') {
      if (!(outside.has(v(i + 1)) || (BUILT.has(v(i + 1)) && v(i + 2) !== '.'))) return false;
      continue;
    }
    if (word === '@') {
      if (!outside.has(v(i + 1))) return false;
      continue;
    }
    if (word === '(') {
      const close = match[i];
      if (v(close + 1) === '=>') { i = close; continue; }
      // a method of a class or an object literal: its name follows the start of a member, and a body follows its parameters
      if (parent[i] !== -1 && v(parent[i]) === '{' && before !== undefined && before.t !== 'punct') {
        const lead = v(i - 2);
        const body = bodyAfter(close);
        if (body !== -1 && !tokens[body].nl && (['{', ',', ';', '}', ')'].includes(lead) || MODIFIERS.has(lead) || before.nl)) { i = match[body]; continue; }
      }
      const called = before !== undefined && ((before.t === 'id' && !NOT_A_CALLEE.has(before.v)) || [')', ']', '>', '>>', '?.'].includes(v(i - 1)));
      if (called && !allowedCallee(i - 1)) return false;
      continue;
    }
    if (ASSIGN.has(word)) {
      if (parent[i] === -1 && literalSet(i)) continue;
      if (parent[i] !== -1) {
        if (word === '=' && fieldBodies.has(parent[i])) continue;
        return false;
      }
      let inDeclaration = false;
      for (let k = i - 1; k >= 0 && word === '='; k--) {
        if (['const', 'let', 'var', 'type'].includes(v(k))) { inDeclaration = true; break; }
        if (v(k) === '=' || v(k) === ';' || tokens[k].nl) break;
        if (match[k] !== -1 && match[k] < k) k = match[k];
      }
      if (!inDeclaration) return false;
    }
  }
  return true;
}

// Whether a script is a route file (UI-AFF-42).
function isRouteFile(text, p) {
  if (ROUTE_TEXT_RE.test(text)) return true;
  if (p === null) return false;
  const { tokens, parent } = p;
  const keys = new Map();
  tokens.forEach((tk, i) => {
    const open = parent[i];
    if (open === -1 || tokens[open].v !== '{' || !isName(tk)) return;
    const before = tokens[i - 1].v;
    const after = tokens[i + 1] === undefined ? '' : tokens[i + 1].v;
    if ((before !== '{' && before !== ',') || ![':', ',', '}'].includes(after)) return;
    if (!keys.has(open)) keys.set(open, new Set());
    keys.get(open).add(tk.v);
  });
  return [...keys.values()].some((k) => k.has('path') && (k.has('component') || k.has('element') || k.has('lazy')));
}

// `children` other than as a key of an object literal, in a .tsx or .jsx file. Only a `children: [` and a key of a literal that directly
// follows `=` are told for certain to be keys.
function usesChildren(text, p) {
  if (p === null) return /\bchildren\b/.test(text);
  const { tokens, parent } = p;
  return tokens.some((tk, i) => {
    if (tk.t !== 'id' || tk.v !== 'children') return false;
    if (!isV(tokens[i + 1], ':')) return true;
    if (isV(tokens[i + 2], '[')) return false;
    const open = parent[i];
    return !(open > 0 && isV(tokens[open], '{') && isV(tokens[open - 1], '='));
  });
}

// The literal `templateUrl` values of a script.
function templateUrls(text, p) {
  if (!text.includes('templateUrl')) return [];
  if (p === null) return [...text.matchAll(/\btemplateUrl\s*:\s*(['"`])([^'"`$\n]+)\1/g)].map((m) => m[2]);
  const { tokens } = p;
  const out = [];
  tokens.forEach((tk, i) => {
    if (isName(tk) && tk.v === 'templateUrl' && isV(tokens[i + 1], ':') && tokens[i + 2] !== undefined && tokens[i + 2].t === 'str'
      && (isV(tokens[i + 3], ',') || isV(tokens[i + 3], '}'))) out.push(tokens[i + 2].v);
  });
  return out;
}

// --- the comments that are surely comments ---------------------------------
// The tokens can take for a comment what is none (JSX text, a regular expression after `)`), and then a real string is lost without a
// word. So the readers of names drop only a comment that starts its line, and only while nothing before it could make such a line a part
// of a string or of a text: every doubt keeps the rest of the file, which widens.
const PIECE_RE = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|\/\*.*?\*\/|\/\/.*|\/\*|[/'"`]/g;
const JSX_RE = /<[A-Za-z>/]|\/>/;
// whether a piece of a template literal leaves a substitution open, in which a further literal may start
const opensSubstitution = (text) => {
  let rest = text;
  for (let before = null; before !== rest;) {
    before = rest;
    rest = rest.replace(/\$?\{[^{}]*\}/g, '');
  }
  return rest.includes('${');
};

// What the code of one line leaves behind: 'code', 'comment' (a block comment runs on), 'template' (a literal runs on) or 'doubt'.
function afterCode(line, jsx) {
  if (/\\\r?$/.test(line)) return 'doubt';
  let slash = false;
  let state = 'code';
  let outside = '';
  let at = 0;
  for (const m of line.matchAll(PIECE_RE)) {
    const piece = m[0];
    outside += line.slice(at, m.index);
    at = m.index + piece.length;
    if (piece.startsWith('//')) { at = line.length; break; }
    if (piece === '/*') {
      if (slash) return 'doubt';
      state = 'comment';
      break;
    }
    if (piece === '/') { slash = true; outside += piece; }
    else if (piece === '"' || piece === '\'') { if (!slash) return 'doubt'; }
    else if (piece === '`') {
      if (slash || opensSubstitution(line.slice(at))) return 'doubt';
      state = 'template';
      break;
    } else if (piece[0] === '`' && opensSubstitution(piece)) return 'doubt';
  }
  if (state === 'code') outside += line.slice(at);
  // behind a slash that may start a regular expression, a backtick or `/*` may stand in it
  if (slash && /`|\/\*/.test(line)) return 'doubt';
  return jsx && JSX_RE.test(outside) ? 'doubt' : state;
}

// `text` of the script `file` with its sure comments blanked: a `//` line, or a block comment that starts its line.
function blankSureComments(file, text) {
  const jsx = !/\.[cm]?ts$/.test(file);
  const lines = text.split('\n');
  const blank = (s) => s.replace(/[^\r]/g, ' ');
  // 'comment': a block comment that started its line; 'kept': one that started behind code and stays
  let state = 'code';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let from = 0;
    if (state === 'comment' || state === 'kept') {
      const end = line.indexOf('*/');
      if (state === 'comment') lines[i] = end === -1 ? blank(line) : blank(line.slice(0, end + 2)) + line.slice(end + 2);
      if (end === -1) continue;
      from = end + 2;
    } else if (state === 'template') {
      const close = /^(?:[^`\\]|\\.)*`/.exec(line);
      if (opensSubstitution(close === null ? line : close[0])) break;
      if (close === null) continue;
      from = close[0].length;
    } else if (/^\s*\/\//.test(line)) {
      lines[i] = blank(line);
      continue;
    } else if (/^\s*\/\*/.test(line)) {
      const start = line.indexOf('/*');
      const end = line.indexOf('*/', start + 2);
      // a comment that nothing closes is none
      if (end === -1 && !lines.slice(i + 1).some((l) => l.includes('*/'))) break;
      lines[i] = end === -1 ? blank(line) : blank(line.slice(0, end + 2)) + line.slice(end + 2);
      if (end === -1) { state = 'comment'; continue; }
      from = end + 2;
    }
    state = afterCode(line.slice(from), jsx);
    if (state === 'doubt') break;
    if (state === 'comment') state = 'kept';
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------

// `ctx`: {shared (of ui-story-helpers.cjs), map, entries, uiRoots, tsconfig, getGraph, componentsOf(id)}. Paths inside are relative to the
// repository root; the paths handed in and out are relative to the application root.
function createScreenWalk(ctx) {
  const { repo, prefix, read, isFile, appRel, resolve, info, walk, namedByStrings, lostTemplates, listing, readable } = ctx.shared;
  const abs = (rel) => path.join(repo, ...rel.split('/'));
  const below = (rel) => rel.startsWith(prefix);

  const memo = (fn) => {
    const cache = new Map();
    return (key) => {
      if (!cache.has(key)) cache.set(key, fn(key));
      return cache.get(key);
    };
  };

  const screenEntries = ctx.entries.filter((e) => e.level === 'screen' || e.level === 'layout');
  const screenByPath = new Map(screenEntries.map((e) => [e.path, e]));
  const everyScreen = screenEntries.map((e) => e.path);
  // the screen or layout whose entity folder, outside design/, holds the file
  const screenOf = memo((file) => {
    if (!below(file)) return null;
    const rel = appRel(file);
    for (let d = dir(rel); d !== '.'; d = dir(d)) {
      if (screenByPath.has(d)) return rel.startsWith(`${d}/design/`) ? null : screenByPath.get(d);
    }
    return null;
  });
  const isComponent = (file) => below(file) && Object.prototype.hasOwnProperty.call(ctx.map.components, appRel(file));

  // --- the files ------------------------------------------------------------
  const tracked = listing().files;
  // the scripts the graph may hold; the vendored tools under .claude take no part
  const candidates = new Set(tracked.filter((f) => SCRIPT_RE.test(f) && !TEST_RE.test(base(f)) && !f.split('/').includes('node_modules')
    && !(below(f) && appRel(f).startsWith('.claude/'))));
  const mdxFiles = new Set(tracked.filter((f) => f.endsWith('.mdx')));
  const variantStems = new Set();
  for (const f of candidates) if (VARIANT_RE.test(stem(f))) variantStems.add(stem(f).replace(VARIANT_RE, ''));
  const keys = new Map();
  const keyOf = (file) => {
    let key = keys.get(file);
    if (key === undefined) {
      const s = stem(file).replace(VARIANT_RE, '');
      key = variantStems.has(s) ? s : file;
      keys.set(file, key);
    }
    return key;
  };

  const groups = new Map();
  for (const f of candidates) {
    const key = keyOf(f);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  // a script and its platform variants
  const siblings = (file) => groups.get(keyOf(file)) || [file];

  const parsed = memo((file) => parse(read(file)));
  const loads = memo((file) => loadsOf(read(file), parsed(file)));
  const barrel = memo((file) => barrelOf(parsed(file)));

  // The specifiers of a script that no resolver finds but a platform variant has: what reaches <name> reaches its variants.
  const variantTarget = (from, spec) => {
    for (const s of [spec, `${spec}/index`]) {
      for (const x of VARIANTS) {
        const hit = resolve(from, `${s}.${x}`);
        if (hit !== null) return hit;
      }
    }
    return null;
  };
  // the script a specifier of a file stands for; one look-up for each folder and specifier
  const targets = new Map();
  const lookUp = (from, spec) => {
    let t = resolve(from, spec === '.' || spec === '..' ? `${spec}/index` : spec);
    if (t === null) {
      const w = resolve.workspace(spec);
      if (w.kind === 'file') t = w.file;
    }
    return t === null ? variantTarget(from, spec) : t;
  };
  const targetOf = (from, spec) => {
    const at = `${dir(from)}\0${spec}`;
    let t = targets.get(at);
    if (t === undefined) {
      t = lookUp(from, spec);
      targets.set(at, t);
    }
    return t;
  };

  // UI-WEB-629: the folders a template names, relative to the repository root; none when it names no folder part
  const templateFolders = (from, head) => {
    const at = head.lastIndexOf('/');
    if (at === -1) return [];
    if (/^\.\.?\//.test(head)) {
      return /^(?:\.\.?\/)+$/.test(head.slice(0, at + 1)) ? [] : [path.posix.normalize(path.posix.join(dir(from), head.slice(0, at)))];
    }
    const out = [];
    for (const p of ctx.tsconfig.patterns) {
      if (p.exact || p.prefix === '' || !head.startsWith(p.prefix)) continue;
      const rest = head.slice(p.prefix.length);
      for (const t of p.targets) {
        const full = `${prefix}${t.replace('*', rest)}`;
        out.push(path.posix.normalize(full.slice(0, full.lastIndexOf('/'))));
      }
    }
    return out;
  };
  // {targets, rest}: the files that the readable template loads of a script load, and its text without those loads
  const templateLoads = memo((file) => {
    const out = [];
    let found = false;
    const rest = read(file).replace(TEMPLATE_LOAD_RE, (whole, body) => {
      const first = body.indexOf('${');
      if (first === -1) return whole;
      const folders = templateFolders(file, body.slice(0, first));
      if (folders.length === 0) return whole;
      const end = body.slice(body.lastIndexOf('}') + 1);
      // the end of a TypeScript source that a compiled end names
      const source = JS_END_RE.test(end) ? end.replace(JS_END_RE, '') : null;
      const ends = (t) => {
        if (t.endsWith(end)) return true;
        if (!SCRIPT_RE.test(t)) return false;
        const names = [stem(t), stem(t).replace(VARIANT_RE, '')];
        return names.some((x) => x.endsWith(end)) || (source !== null && /\.tsx?$/.test(t) && names.some((x) => x.endsWith(source)));
      };
      const hit = tracked.filter((t) => folders.some((d) => t.startsWith(`${d}/`)) && !TEST_RE.test(base(t)) && ends(t));
      // a template that names no file is no such import: it stays a load that cannot be followed
      if (hit.length === 0) return whole;
      found = true;
      out.push(...hit);
      return "import('')";
    });
    return found ? { targets: out, rest } : { targets: out, rest: null };
  });

  // the text of a script with its comments blanked as the tokens tell them, else the whole text. They may take real text for a comment,
  // so this text serves only the readers for which a lost word widens.
  const code = memo((file) => {
    const text = read(file);
    const comments = [];
    try { tokenize(text, comments); } catch (_) { return text; }
    let out = '';
    let at = 0;
    for (const [from, to] of comments) {
      out += text.slice(at, from) + text.slice(from, to).replace(/[^\n]/g, ' ');
      at = to;
    }
    return out + text.slice(at);
  });
  // the text for the readers of names, for which a lost word selects too little: only the sure comments are blanked (UI-AFF-55)
  const kept = memo((file) => blankSureComments(file, read(file)));
  // What the strings of a text name from the folder of a script.
  const namedIn = (file, text) => {
    if (sbDirOf(file) !== null || text.includes('.storybook')) return namedByStrings(file, text);
    const out = [];
    for (const [, literal] of quotedTexts(text)) {
      if (literal === '.' || literal === './' || literal.includes('\0')) continue;
      const p = path.posix.normalize(path.posix.join(dir(file), literal)).replace(/\/+$/, '');
      const js = /\.(?:js|jsx|mjs|cjs)$/.test(p) ? [`${stem(p)}.ts`, `${stem(p)}.tsx`] : [];
      const hit = [p, ...js, ...['ts', 'tsx', 'js', 'jsx'].map((x) => `${p}.${x}`)].find((f) => candidates.has(f));
      if (hit !== undefined) out.push(hit);
    }
    return out;
  };
  // What the string literals of a script name, besides the files it imports: {names, doubted}. The comments are blanked only when the
  // whole text names one, so that few scripts are read twice. `doubted` are the names that the tokens put into a comment: they are
  // followed, but they do not count as an importer that rules an unknown entry out.
  const namedScripts = (file, imports) => {
    const more = (text) => namedIn(file, text).filter((t) => !imports.has(t));
    if (sbDirOf(file) === null && more(read(file)).length === 0) return { names: [], doubted: new Set() };
    const names = more(kept(file));
    const firm = new Set(names.length > 0 ? more(code(file)) : []);
    return { names, doubted: new Set(names.filter((t) => !firm.has(t))) };
  };

  // What a script of the graph loads: {imports: files by a specifier, strings: files a literal or a template load names, lost: the loads
  // that cannot be followed}.
  const loadsFrom = memo((file) => {
    const own = info(file);
    const imports = new Set(own.targets);
    const template = templateLoads(file);
    let unresolved = own.unresolved;
    if (template.rest !== null) {
      const nonLiteral = (l) => l.endsWith('with a non-literal argument');
      unresolved = [...unresolved.filter((l) => !nonLiteral(l)), ...linkage.nonLiteralLoads(template.rest).filter(nonLiteral)];
    }
    const lost = [];
    for (const load of unresolved) {
      const hit = variantTarget(file, load);
      if (hit === null) lost.push(load);
      else imports.add(hit);
    }
    const strings = new Set(template.targets);
    const named = namedScripts(file, imports);
    const doubted = new Set([...named.doubted].filter((t) => !strings.has(t)));
    for (const t of named.names) strings.add(t);
    for (const t of lostTemplates.get(file) || []) lost.push(t);
    return { imports, strings, doubted, lost };
  });

  // --- application entries (UI-AFF-43) -------------------------------------
  const entrySet = new Set();
  {
    const add = (value, from) => {
      if (typeof value !== 'string' || value === '') return;
      const clean = value.split(/[?#]/)[0];
      const p = clean.startsWith('/') ? path.posix.normalize(`${prefix}.${clean}`) : path.posix.normalize(path.posix.join(dir(from), clean));
      const hit = [p, ...['ts', 'tsx', 'js', 'jsx'].map((x) => `${p}.${x}`)].find((f) => candidates.has(f) && below(f));
      if (hit !== undefined) entrySet.add(hit);
    };
    const json = (f) => { try { return JSON.parse(read(f)); } catch (_) { return null; } };
    for (const f of tracked) {
      if (base(f) === 'index.html' && below(f)) {
        for (const m of read(f).replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b[^>]*?\ssrc\s*=\s*(["'])([^"']+)\1/gi)) add(m[2], f);
      } else if (base(f) === 'angular.json' || base(f) === 'project.json') {
        const j = json(f);
        const projects = base(f) === 'angular.json' ? Object.values((j && j.projects) || {}) : [j];
        for (const project of projects) {
          const builds = (project && (project.architect || project.targets)) || {};
          const options = (builds.build && builds.build.options) || {};
          add(options.main, f);
          add(options.browser, f);
        }
      }
    }
    const manifest = json(`${prefix}package.json`);
    if (manifest !== null) add(manifest.main, `${prefix}package.json`);
    for (const x of ['js', 'ts', 'tsx']) if (candidates.has(`${prefix}index.${x}`)) entrySet.add(`${prefix}index.${x}`);
  }

  // --- the graph (UI-AFF-50) -----------------------------------------------
  const inGraph = new Set();
  const graphMdx = new Set();
  {
    const inApp = (f) => below(f) || sbDirOf(f) !== null;
    const whole = ctx.uiRoots.includes('.');
    const folders = new Set(['app', 'pages']);
    const addFolder = (rel) => { if (rel.includes('/')) folders.add(rel.slice(0, rel.indexOf('/'))); };
    for (const r of ctx.uiRoots) folders.add(r.split('/')[0]);
    for (const f of entrySet) addFolder(appRel(f));
    for (const f of tracked) if (below(f) && sbDirOf(f) !== null) addFolder(appRel(sbDirOf(f)) + '/');
    const starts = [...candidates].filter((f) => {
      if (sbDirOf(f) !== null || entrySet.has(f)) return true;
      if (!below(f)) return false;
      const rel = appRel(f);
      return whole || /^App\.(?:ts|tsx|js|jsx)$/.test(rel) || (rel.includes('/') && folders.has(rel.slice(0, rel.indexOf('/'))));
    }).filter((f) => !whole || inApp(f));
    const queue = [];
    const add = (t) => {
      if (candidates.has(t)) {
        for (const x of siblings(t)) if (!inGraph.has(x)) { inGraph.add(x); queue.push(x); }
      } else if (mdxFiles.has(t) && !graphMdx.has(t)) { graphMdx.add(t); queue.push(t); }
    };
    for (const f of starts) add(f);
    for (const f of mdxFiles) if (below(f) && appRel(f).split('/').slice(0, -1).some((d) => d === 'app' || d === 'pages')) add(f);
    for (let head = 0; head < queue.length; head++) {
      const file = queue[head];
      if (graphMdx.has(file)) { for (const t of info(file).targets) add(t); continue; }
      const own = loadsFrom(file);
      for (const t of [...own.imports, ...own.strings]) add(t);
    }
  }
  const files = [...inGraph];

  // importers of a key: from -> whether a string literal or a template load names it, so that every name is taken
  const importers = new Map();
  const unresolvedLoads = [];
  // `key\0from` of the importers that no doubt about a comment touches
  const sureImporters = new Set();
  const edge = (from, to, byString, sure = true) => {
    if (!inGraph.has(to)) return;
    const key = keyOf(to);
    if (sure) sureImporters.add(`${key}\0${from}`);
    if (!importers.has(key)) importers.set(key, new Map());
    const m = importers.get(key);
    m.set(from, m.get(from) === true || byString);
  };
  for (const file of files) {
    const own = loadsFrom(file);
    for (const t of own.imports) edge(file, t, false);
    for (const t of own.strings) edge(file, t, true, !own.doubted.has(t));
    for (const load of own.lost) unresolvedLoads.push(`${appRel(file)}: ${load}`);
  }
  const importersOf = (file) => importers.get(keyOf(file)) || new Map();

  // --- what a file is ------------------------------------------------------
  const templatesOf = memo((file) => templateUrls(read(file), parsed(file))
    .map((u) => path.posix.normalize(path.posix.join(dir(file), u))));
  // the text of a script without its comments
  const bare = memo((file) => (parsed(file) === null ? read(file).replace(LOOSE_COMMENT_RE, '') : code(file)));
  const holds = (file, re) => re.test(read(file)) && re.test(bare(file));
  const isComponentFile = memo((file) => /\.(?:tsx|jsx)$/.test(file) || holds(file, /@Component\(/));
  // the same, where a component file that is not told would select too little
  const mayBeComponentFile = (file) => isComponentFile(file) || /@Component\(/.test(kept(file));
  const wraps = memo((file) => [file, ...templatesOf(file)].some((f) => WRAP_ELEMENT_RE.test(read(f)))
    || (/\.(?:tsx|jsx)$/.test(file) && usesChildren(read(file), parsed(file))));
  const routeFile = memo((file) => barrel(file) === null && isRouteFile(holds(file, ROUTE_TEXT_RE) ? bare(file) : '', parsed(file)));
  // the names under which a component file gives its components: a class of `@Component`, or a capitalised name of a .tsx or .jsx file
  const componentNames = memo((file) => {
    const out = new Set();
    if (/\.(?:tsx|jsx)$/.test(file)) {
      const own = moduleExports(file);
      for (const n of own === null ? [] : own.names) if (n === 'default' || (/^[A-Z]/.test(n) && /[a-z]/.test(n))) out.add(n);
    }
    const p = parsed(file);
    if (p === null) return out;
    const { tokens, match } = p;
    tokens.forEach((tk, i) => {
      if (!isV(tk, '@') || !isV(tokens[i + 1], 'Component') || !isV(tokens[i + 2], '(')) return;
      let k = match[i + 2] + 1;
      while (isV(tokens[k], 'export') || isV(tokens[k], 'default') || isV(tokens[k], 'abstract')) {
        if (tokens[k].v === 'default') out.add('default');
        k++;
      }
      if (isV(tokens[k], 'class') && tokens[k + 1] !== undefined) out.add(tokens[k + 1].v);
    });
    return out;
  });
  // UI-WEB-630: a screen wraps as a whole, by an outlet in any file or template of its folder
  const screenWraps = memo((entity) => tracked.some((f) => {
    if (!f.startsWith(`${prefix}${entity}/`) || f.startsWith(`${prefix}${entity}/design/`) || TEST_RE.test(base(f))) return false;
    if (!SCRIPT_RE.test(f) && !f.endsWith('.html')) return false;
    return [f, ...(SCRIPT_RE.test(f) ? templatesOf(f) : [])].some((x) => OUTLET_RE.test(read(x)));
  }));
  // the screen or layout where a way that enters a file of it has passed one that ends ways; null for none and for a wrapping screen
  const endsAt = (file) => {
    const s = screenOf(file);
    return s === null || (s.level === 'screen' && screenWraps(s.path)) ? null : s.path;
  };
  const external = (from) => (spec) => resolve(from, spec) === null && !resolve.unresolvable(from, spec)
    && resolve.workspace(spec).kind === 'external' && variantTarget(from, spec) === null;
  const quiet = memo((file) => barrel(file) !== null || isQuiet(parsed(file), external(file)));

  // --- barrels -------------------------------------------------------------
  const moduleExports = memo((file) => exportsIn(parsed(file)));
  // every name a file exports, through its `export *`, or ALL
  const exportsOf = (file, seen = new Set()) => {
    if (seen.has(file)) return new Set();
    seen.add(file);
    const own = moduleExports(file);
    if (own === null) return ALL;
    const out = new Set(own.names);
    for (const spec of own.stars) {
      const t = targetOf(file, spec);
      const sub = t === null || !inGraph.has(t) ? ALL : exportsOf(t, seen);
      if (sub === ALL) return ALL;
      for (const n of sub) if (n !== 'default') out.add(n);
    }
    return out;
  };
  // what a script takes from each key it loads: ALL or a set of names
  const takesByKey = memo((from) => {
    const l = loads(from);
    const out = new Map();
    for (const spec of l.specs) {
      const t = targetOf(from, spec);
      if (t === null || !inGraph.has(t)) continue;
      const key = keyOf(t);
      const names = l.takes.get(spec);
      const before = out.get(key);
      out.set(key, names === undefined || names === ALL || before === ALL ? ALL : new Set([...(before || []), ...names]));
    }
    return out;
  });
  const takeOf = (from, key) => (takesByKey(from).has(key) ? takesByKey(from).get(key) : ALL);
  // the statements of a barrel by the key they re-export
  const reexports = memo((from) => {
    const out = new Map();
    for (const s of barrel(from)) {
      const t = targetOf(from, parsed(from).tokens[s.spec].v);
      if (t === null || !inGraph.has(t)) continue;
      const key = keyOf(t);
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(s);
    }
    return out;
  });
  const exported = memo((file) => exportsOf(file));
  // the names a barrel gives of a file it re-exports: a set, or ALL (also when no statement of it re-exports the file)
  const givenBy = (from, target, names) => {
    const out = new Set();
    const statements = reexports(from).get(keyOf(target));
    if (statements === undefined) return ALL;
    for (const s of statements) {
      if (s.star) {
        const all = names === ALL ? exported(target) : names;
        if (all === ALL) return ALL;
        for (const n of all) if (n !== 'default') out.add(n);
      } else {
        for (const [a, b] of s.given) if (a === null || names === ALL || names.has(a)) out.add(b);
      }
    }
    return out;
  };

  // Climbs from a file to its importers. `open(importer)` false ends a way there. With `mounted`, a way that has passed a screen or
  // layout ends where the application mounts it (UI-AFF-51). Returns the files of the walk. A state is a file and the entity passed; it is
  // visited again only when it can lead further: more names, something that runs at load, or a barrel that holds more than that entity.
  const climb = (start, open, mounted) => {
    const states = new Map();
    const reached = new Set([start]);
    const queue = [];
    const visit = (file, passed, names, loud, own) => {
      reached.add(file);
      const id = `${file}\0${passed}`;
      const before = states.get(id);
      if (before === undefined) {
        const state = { file, passed, names, loud, own };
        states.set(id, state);
        queue.push(state);
        return;
      }
      let grown = (loud && !before.loud) || (!own && before.own);
      if (before.names !== ALL) {
        if (names === ALL) {
          before.names = ALL;
          grown = true;
        } else if ([...names].some((x) => !before.names.has(x))) {
          before.names = new Set([...before.names, ...names]);
          grown = true;
        }
      }
      if (grown) {
        before.loud = before.loud || loud;
        before.own = before.own && own;
        queue.push(before);
      }
    };
    const first = screenOf(start) !== null && isComponentFile(start) ? endsAt(start) : null;
    visit(start, mounted && first !== null ? first : '', ALL, false, false);
    for (let head = 0; head < queue.length; head++) {
      const s = queue[head];
      const file = s.file;
      const past = s.passed !== '';
      // UI-AFF-51: a route shows the screen at an address of its own
      if (past && routeFile(file) && (screenOf(file) === null || screenOf(file).path !== s.passed)) continue;
      const loud = s.loud || !quiet(file);
      const story = STORY_RE.test(base(file));
      // a barrel through which only the passed entity or a route file is taken
      const mount = past && s.own && barrel(file) !== null;
      for (const [from, byString] of importersOf(file)) {
        if (from === file || (story && sbDirOf(from) !== null) || !open(from)) continue;
        if (mount && barrel(from) === null && screenOf(from) === null && !(mayBeComponentFile(from) && !routeFile(from))) {
          if (routeFile(from)) continue;
          const take = byString ? ALL : takeOf(from, keyOf(file));
          if (take !== ALL && [...take].every((x) => nameLeads(file, x, isPage))) continue;
        }
        let names = ALL;
        if (!byString && !loud) {
          if (barrel(from) !== null) {
            names = givenBy(from, file, s.names);
            if (names !== ALL && names.size === 0) continue;
          } else if (s.names !== ALL) {
            const take = takeOf(from, keyOf(file));
            if (take !== ALL && ![...take].some((x) => s.names.has(x))) continue;
          }
        }
        const passed = mounted ? (endsAt(from) || s.passed) : '';
        const own = passed !== '' && barrel(from) !== null
          && (mount || routeFile(file) || (screenOf(file) !== null && screenOf(file).path === passed));
        visit(from, passed, names, loud, own);
      }
    }
    return reached;
  };

  // --- an application-wide barrel (UI-AFF-52) ------------------------------
  const leadsToScreen = (file) => (screenOf(file) !== null && isComponentFile(file)) || routeFile(file);
  const targetIn = (from, s) => {
    const t = targetOf(from, parsed(from).tokens[s.spec].v);
    return t === null || !inGraph.has(t) ? null : t;
  };
  // whether every name of a barrel, or one, leads to what `good(file, name)` accepts, in the target and in each of its variants
  const allLead = (file, good, seen = new Set()) => {
    if (seen.has(file)) return true;
    seen.add(file);
    return barrel(file).every((s) => {
      const t = targetIn(file, s);
      return t !== null && siblings(t).every((x) => (barrel(x) !== null ? allLead(x, good, seen) : good(x, null)));
    });
  };
  const nameLeads = (file, name, good, seen = new Set()) => {
    const at = `${file}\0${name}`;
    if (seen.has(at)) return true;
    seen.add(at);
    let found = false;
    for (const s of barrel(file)) {
      const t = targetIn(file, s);
      let from = null;
      let at = null;
      if (s.star) {
        if (t === null) return false;
        const all = siblings(t).map((x) => [x, exported(x)]);
        if (all.some(([, names]) => names === ALL)) return false;
        at = all.filter(([, names]) => names.has(name)).map(([x]) => x);
        if (at.length === 0) continue;
        from = name;
      } else {
        const hit = s.given.find(([, b]) => b === name);
        if (hit === undefined) continue;
        if (t === null) return false;
        from = hit[0];
        at = siblings(t);
      }
      found = true;
      for (const x of at) {
        if (from === null) { if (barrel(x) !== null ? !allLead(x, good) : !good(x, null)) return false; }
        else if (barrel(x) !== null ? !nameLeads(x, from, good, seen) : !good(x, from)) return false;
      }
    }
    return found;
  };
  const isPage = (file, name) => name !== null && screenOf(file) !== null && componentNames(file).has(name);
  // `wide` holds the files on an application-wide way
  const onlyRoutesTaken = (start, wide, seen = new Set()) => {
    if (seen.has(start)) return true;
    seen.add(start);
    for (const from of importersOf(start).keys()) {
      if (from === start || !wide.has(from)) continue;
      if (barrel(from) !== null) { if (!onlyRoutesTaken(from, wide, seen)) return false; continue; }
      const take = takeOf(from, keyOf(start));
      if (take === ALL || importersOf(start).get(from) ? !allLead(start, leadsToScreen) : ![...take].every((x) => nameLeads(start, x, leadsToScreen))) return false;
    }
    return true;
  };
  // the files of the open walk from which it goes on to an application entry
  const toEntry = (open) => {
    const down = new Map();
    for (const f of open) {
      for (const from of importersOf(f).keys()) {
        if (!open.has(from)) continue;
        if (!down.has(from)) down.set(from, []);
        down.get(from).push(f);
      }
    }
    const out = new Set([...open].filter((f) => entrySet.has(f)));
    for (const f of out) for (const t of down.get(f) || []) out.add(t);
    return out;
  };

  // --- Storybook entries (UI-AFF-44) ---------------------------------------
  let storybook = null;
  const loadedByStorybook = () => {
    if (storybook !== null) return storybook;
    const seen = new Set();
    const open = new Set();
    for (const f of tracked) {
      const d = sbDirOf(f);
      if (d === null || dir(f) !== d) continue;
      if (SB_ENTRY_RE.test(base(f)) && isFile(f)) seen.add(f);
      if (SB_HTML.includes(base(f)) && /<script\b/i.test(read(f))) open.add(d);
    }
    // a stories file is loaded, but what it imports is loaded by that story alone
    for (const from of seen) {
      if (STORY_RE.test(base(from))) continue;
      for (const t of [...info(from).targets, ...namedByStrings(from, kept(from))]) seen.add(t);
    }
    storybook = new Set([...seen].filter((f) => sbDirOf(f) !== null && !STORY_RE.test(base(f))));
    for (const f of files) if (open.has(sbDirOf(f))) storybook.add(f);
    return storybook;
  };

  // --- dead modules (UI-AFF-45) --------------------------------------------
  const uiRootPaths = ctx.uiRoots.map((r) => (r === '.' ? prefix : `${prefix}${r}/`));
  // The strings that hold a slash, each from a quote to the next, of the data files and of the scripts. git reads them in one run, far
  // faster than this script reads large data files; it reads comments too, so a script that has a hit is asked again without them.
  // `data`: sets of name tails of the data files. `scripts`: name tail -> the scripts that have the hit.
  const tailOf = (literal) => literal.split(/[?#]/)[0].split('/').slice(-2).join('/');
  let named = null;
  const namedInData = () => {
    if (named !== null) return named;
    // no setting of the user changes the output, and no attribute makes a file binary; only the files that are read are searched
    const env = Object.assign({}, process.env);
    for (const name of ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS']) delete env[name];
    const searched = ['*.html', '*.json', '*.js', '*.jsx', '*.ts', '*.tsx', '*.mjs', '*.cjs', '*.mts', '*.cts'];
    const r = cp.spawnSync('git', ['-C', repo, 'grep', '--no-color', '--no-line-number', '--no-column', '--no-recurse-submodules', '-a', '-z', '-o', '-E', "[\"'`][^\"'`]*/[^\"'`]*", '--', ...searched], { encoding: 'utf8', maxBuffer: 1024 * 1024 * 1024, env });
    if (r.error || (r.status !== 0 && r.status !== 1)) throw new Error(`git grep failed in ${repo}: ${r.error ? r.error.message : r.stderr.trim()}`);
    named = { data: { tails: new Set(), local: new Set(), everywhere: new Set() }, scripts: new Map() };
    for (const line of r.stdout.split('\n')) {
      const at = line.indexOf('\0');
      const f = line.slice(0, at);
      if (at === -1) continue;
      const data = /\.(?:html|json)$/.test(f);
      const script = SCRIPT_RE.test(f);
      if (!data && !script) continue;
      const literal = line.slice(at + 2).split(/[?#]/)[0];
      const tail = tailOf(literal);
      if (data) {
        named.data.everywhere.add(tail);
        named.data.tails.add(tail);
      } else {
        if (!named.scripts.has(tail)) named.scripts.set(tail, new Set());
        named.scripts.get(tail).add(f);
      }
      if (f.endsWith('.json') && literal.startsWith('./')) named.data.local.add(`${dir(f)}\0${literal}`);
    }
    return named;
  };
  // the name tails of the strings of a script, its comments left out (UI-AFF-45, UI-AFF-55)
  const stringTails = memo((file) => new Set((kept(file).match(/["'`][^"'`\n]*\/[^"'`\n]*/g) || []).map((x) => tailOf(x.slice(1)))));
  // which scripts count for each set of names
  const countsFor = { everywhere: (f) => !TEST_RE.test(base(f)), tails: (f) => !uiRootPaths.some((r) => f.startsWith(r)) };
  // whether a string of a set of names ends in the name of the file
  const namedBy = (file, set) => {
    const folder = dir(file);
    const plain = stem(base(file)).replace(VARIANT_RE, '');
    // as written, without its extension or its platform, and as the compiled script
    const own = [...new Set([base(file), ...[stem(base(file)), plain].flatMap((x) => [x, `${x}.js`, `${x}.jsx`, `${x}.mjs`, `${x}.cjs`])])];
    const tails = own.map((name) => `${base(folder)}/${name}`);
    if (plain === 'index') tails.push(`${base(dir(folder))}/${base(folder)}`);
    const data = namedInData();
    const hit = (t) => data.data[set].has(t) || [...(data.scripts.get(t) || [])].some((f) => countsFor[set](f) && stringTails(f).has(t));
    return tails.some(hit) || own.some((name) => data.data.local.has(`${folder}\0./${name}`));
  };
  // UI-AFF-45: no string of a data file or of a script outside the UI roots ends in the name of the file
  const unnamed = memo((file) => below(file) && /^src\/(?:features|ui)\//.test(appRel(file)) && !namedBy(file, 'tails'));

  // --- a file that only tests import (UI-AFF-55) ---------------------------
  let byTests = null;
  const testImported = (file) => {
    if (byTests === null) {
      byTests = new Set();
      for (const t of tracked) {
        if (!SCRIPT_RE.test(t) || !TEST_RE.test(base(t)) || t.split('/').includes('node_modules')) continue;
        for (const spec of linkage.specifiersOf(bare(t))) {
          const x = targetOf(t, spec);
          if (x !== null) byTests.add(keyOf(x));
        }
      }
    }
    return byTests.has(keyOf(file));
  };
  // a file router loads by place
  const placed = (file) => {
    if (!below(file)) return false;
    const rel = appRel(file);
    return /^(?:app|pages|src\/pages)\//.test(rel) || (rel.startsWith('src/app/') && /\.(?:tsx|jsx)$/.test(rel));
  };
  const testOnly = memo((file) => ![...importersOf(file).keys()].some((from) => from !== file) && testImported(file) && !placed(file)
    && !namedBy(file, 'everywhere'));
  // not loaded by name, so that a way that ends here selects nothing
  const deadAlone = (file) => testOnly(file) || (!isComponent(file) && screenOf(file) === null && !STORY_RE.test(base(file)) && !entrySet.has(file) && unnamed(file));

  // --- doubts that no file of the walk decides (UI-AFF-46) -----------------
  const firstOf = (list) => list.sort(cmp)[0] || null;
  const unfollowed = firstOf(unresolvedLoads);
  const symlink = firstOf(listing().links.filter((link) => {
    let target;
    try { target = fs.readlinkSync(abs(link)); } catch (_) { target = read(link); }
    const to = path.posix.normalize((path.isAbsolute(target) ? path.relative(repo, target) : path.posix.join(dir(link), target)).split(path.sep).join('/'));
    if (!below(link) && !below(to)) return false;
    let folder = false;
    try { folder = fs.statSync(abs(to)).isDirectory(); } catch (_) { /* a missing target is no folder */ }
    return SCRIPT_RE.test(link) || SCRIPT_RE.test(to) || folder;
  }).map(appRel));
  const unwalked = tracked.filter((f) => STORY_RE.test(base(f)) && UNWALKED_RE.test(f) && isFile(f));
  // UI-AFF-46: pages no walk reads that may import a script of it
  const pages = [...tracked.filter((f) => below(f) && /\.(?:vue|svelte|astro)$/.test(f) && !STORY_RE.test(base(f)) && isFile(f)),
    ...[...graphMdx].filter((f) => !STORY_RE.test(base(f)))];

  // --- stories (UI-AFF-44) -------------------------------------------------
  const storySeeds = memo((file) => {
    const story = { file, walk: HELPER_EXT_RE.test(file) ? walk([file]) : new Set([file]) };
    const screens = new Set();
    const seeds = readable(story);
    // a readable file whose elements all have a component gives only what it names
    const named = seeds !== null && seeds.ds.every((id) => ctx.map.elements[id].components.length > 0);
    const components = new Set(named ? [] : ctx.getGraph().reachFrom(appRel(file)));
    if (named) {
      for (const id of seeds.ds) for (const c of ctx.componentsOf(id)) components.add(c);
      for (const s of seeds.screen) screens.add(s);
    } else {
      for (const f of story.walk) if (screenOf(f) !== null) screens.add(screenOf(f).path);
    }
    return { components, screens, named };
  });

  // --- loaded by an application-wide barrel or route file (UI-AFF-42) ------
  const loadedScreens = (start) => {
    const out = new Set();
    const seen = new Set([start]);
    for (const file of seen) {
      // what a script loads cannot be told: naming some screens would miss the others, so none is named and every one is taken
      if (parsed(file) === null && loads(file).specs.size > 0) return new Set();
      const s = screenOf(file);
      if (s !== null && file !== start && mayBeComponentFile(file)) out.add(s.path);
      const values = [...loads(file).values].map((spec) => targetOf(file, spec));
      for (const t of [...values, ...templateLoads(file).targets]) if (t !== null && inGraph.has(t)) for (const x of siblings(t)) seen.add(x);
    }
    return out;
  };

  // {components: the component files of the walk, stories: what the stories of the walk seed, screens, doubt: {why, always} or null, dead}
  const of = (p) => {
    const file = `${prefix}${p}`;
    const out = { components: new Set(), screens: new Set(), stories: new Set(), doubt: null, dead: false };
    // no file of the graph, a symbolic link among them: the doubts that no walk decides come first (UI-AFF-46)
    if (!inGraph.has(file)) {
      let why = `unknown entry (${p})`;
      if (unfollowed !== null) why = `unfollowed load (${unfollowed})`;
      else if (symlink !== null) why = `symbolic link (${symlink})`;
      out.doubt = { why, always: false };
      return out;
    }
    const reached = [...climb(file, () => true, true)];
    const reachedKeys = new Set(reached.map(keyOf));
    // UI-AFF-54: what a way reaches that passes no route file and no application entry above the changed file
    let direct = null;
    const reachedDirectly = (f) => {
      if (direct === null) direct = climb(file, (from) => STORY_RE.test(base(from)) || !(routeFile(from) || entrySet.has(from)), true);
      return direct.has(f);
    };
    let story = false;
    for (const f of reached) {
      const isStory = STORY_RE.test(base(f));
      if (isStory) story = true;
      // an unreadable story that mounts the whole application says nothing about which part of it changed
      if (isStory && !storySeeds(f).named && !reachedDirectly(f)) continue;
      if (isComponent(f)) out.components.add(appRel(f));
      if (screenOf(f) !== null) out.screens.add(screenOf(f).path);
      if (isStory) {
        const seeds = storySeeds(f);
        for (const c of seeds.components) out.stories.add(c);
        for (const s of seeds.screens) out.screens.add(s);
      }
    }

    // UI-AFF-42, UI-AFF-43: the ways that pass no screen; a screen that wraps ends none.
    const own = screenOf(file);
    let unknown = null;
    if (own !== null && isComponentFile(file)) {
      if (own.level === 'screen' && screenWraps(own.path)) for (const s of everyScreen) out.screens.add(s);
    } else {
      const open = climb(file, (from) => { const s = screenOf(from); return s === null || (s.level === 'screen' && screenWraps(s.path)); }, false);
      const wide = toEntry(open);
      if (wide.size > 0) {
        const narrow = !wraps(file) && (barrel(file) !== null ? onlyRoutesTaken(file, wide) : routeFile(file));
        const loaded = narrow ? loadedScreens(file) : new Set();
        for (const s of loaded.size > 0 ? loaded : everyScreen) out.screens.add(s);
      }
      unknown = firstOf([...open].filter((f) => !entrySet.has(f) && !STORY_RE.test(base(f)) && sbDirOf(f) === null
        && ![...importersOf(f).keys()].some((from) => from !== f && sureImporters.has(`${keyOf(f)}\0${from}`)) && !deadAlone(f)).map(appRel));
    }

    const loaded = firstOf(reached.filter((f) => loadedByStorybook().has(f)).map(appRel));
    const imports = (f, stories) => info(f).targets.some((t) => reachedKeys.has(keyOf(t)) && (stories || !STORY_RE.test(base(t))));
    const mdx = firstOf(unwalked.filter((f) => imports(f, true)).map(appRel));
    const importer = firstOf(pages.filter((f) => imports(f, false)).map(appRel));
    let why = null;
    if (loaded !== null) why = `loaded by Storybook (${loaded})`;
    else if (unfollowed !== null) why = `unfollowed load (${unfollowed})`;
    else if (symlink !== null) why = `symbolic link (${symlink})`;
    else if (mdx !== null) why = `unreadable stories file (${mdx})`;
    else if (importer !== null) why = `unreadable importer (${importer})`;
    else if (unknown !== null) why = `unknown entry (${unknown})`;
    if (why !== null) out.doubt = { why, always: loaded !== null };
    out.dead = why === null && !story && out.components.size === 0 && out.screens.size === 0
      && reached.every((f) => testOnly(f) || (!entrySet.has(f) && unnamed(f)));
    return out;
  };

  // UI-AFF-26: the scripts that name a template by a literal `templateUrl`, from their folder.
  let templates = null;
  const templateScripts = (p) => {
    if (templates === null) {
      templates = new Map();
      for (const f of files) {
        if (!below(f) || parsed(f) === null) continue;
        for (const t of templatesOf(f)) {
          if (!templates.has(t)) templates.set(t, []);
          templates.get(t).push(appRel(f));
        }
      }
    }
    return templates.get(`${prefix}${p}`) || [];
  };

  return { of, templateScripts, everyScreen };
}

module.exports = { createScreenWalk, blankSureComments };

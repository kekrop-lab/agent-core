// Structure checker of stack/react (facts UI-RCT-40 to UI-RCT-50, UI-RCT-54, UI-RCT-55, UI-RCT-58, UI-RCT-59,
// UI-RCT-71, UI-RCT-72): checks the source directory of a
// project against structure.md, the styles of a palette component and the styles and JSX of the feature components
// against invariants.md#styles-and-behaviour, and the inline-disable ban of invariants.md#linter that the ESLint config
// cannot check.
//
//   node react-structure.mjs <src-dir>
//
// One finding per stdout line, `<path>[:<line>]: [react-structure/<rule>] <message>`, then a summary line;
// folders that hold only design are named in one `waiting for code:` line before it (UI-ANG-82).
// Exit 0: no finding. Exit 1: at least one finding. Exit 2: a usage error (message on stderr, nothing on stdout).
// The repository root is the current directory: the entities (base elements, blocks, screens, layouts) are found there
// through ui-entities.cjs of stack/ui; no config file is read but `tsconfig.json`, for the path aliases.
// It reads files and writes nothing.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { posix, relative, resolve } from 'node:path';

// What this checker shares with the one of stack/angular, vendored with stack/ui-web, which both layers require.
import {
  STYLE_EXT, TEXT_ATTRIBUTES, scan, lineStarts, lineAt, walk, dirOf, nameOf, hasDescription, declaredElements,
  snippet, discover, findingList, placeList, paletteSize, featureIndex, featureLayout, palette, disableBan, expectedStyles,
  stylesDifference, runChecker,
} from '../../ui-web/tooling/ui-web-structure.mjs';

const require = createRequire(import.meta.url);
// The one scan of JSX and the one reader of imports (stack/ui), and the recognition of an element (UI-RCT-11 to 13).
const { scanJsx, ScanError, importBindings, moduleSpecifiers, importResolver, wordsInCode } = require('../../ui/tooling/ui-composition.cjs');
const { loadTsconfig, makeResolver } = require('../../ui/tooling/ui-linkage.cjs');
const { classify } = require('./ui-react-composition.cjs');

const SCRIPT_EXT = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const CSS_MODULE = /\.module\.(?:css|scss|sass|less)$/;
const TEST_OR_STORY = /\.(?:test|stories)\./;

const inDesign = (rel) => rel.split('/').includes('design');
// UI-RCT-42: what a component and a hook are. The design/ folder is the Designer's and holds no code of either.
const isComponent = (rel) => !inDesign(rel) && /^\p{Lu}.*\.tsx$/u.test(nameOf(rel)) && !/\.(?:test|stories)\.tsx$/.test(rel);
const isHook = (rel) => !inDesign(rel) && /^use\p{Lu}.*\.ts$/u.test(nameOf(rel)) && !/\.(?:test|d)\.ts$/.test(rel);
// A specifier without the query or fragment a bundler reads.
const withoutQuery = (spec) => spec.replace(/(?!^)[?#].*$/, '');

// ---- the description of a public component (UI-RCT-45) ---------------------------------------------------------------
const NAME = '[\\p{ID_Start}$_][\\p{ID_Continue}$]*';

// The declarations in the code of a file: local name -> {start (with its `export` words), exported, word, after (the
// offset behind the name)} of the first one.
function declarationsOf(text) {
  const declarations = new Map();
  for (const word of ['function', 'class', 'const', 'let', 'var']) {
    for (const end of wordsInCode(text, word, false)) {
      const declared = new RegExp(`^(?:\\s*\\*)?\\s*(${NAME})`, 'u').exec(text.slice(end, end + 200));
      if (declared === null) continue;
      const at = end - word.length;
      const before = /(?:\bexport\s+(?:default\s+)?)?(?:\bdeclare\s+)?(?:\babstract\s+)?(?:\basync\s+)?$/.exec(text.slice(Math.max(0, at - 60), at));
      const start = at - before[0].length;
      const found = declarations.get(declared[1]);
      if (found === undefined || start < found.start) {
        declarations.set(declared[1], { start, exported: before[0].startsWith('export'), word, after: end + declared[0].length });
      }
    }
  }
  return declarations;
}

// The expression that starts at `from`, without its comments: up to a `;`, a closing bracket of an outer level, or a
// line break that neither the line before nor the one after continues. Strings and templates are passed over.
function expressionAt(text, from) {
  let out = '';
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    const skipped = /^(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.exec(c === '/' ? text.slice(i) : '');
    if (skipped !== null) {
      i += skipped[0].length - 1;
      continue;
    }
    if (c === '"' || c === '\'' || c === '`') {
      let e = i + 1;
      while (e < text.length && text[e] !== c) e += text[e] === '\\' ? 2 : 1;
      out += text.slice(i, e + 1);
      i = e;
      continue;
    }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && c === ';') break;
    else if (depth === 0 && c === '\n' && out.trim() !== '' && !/(?:=>|[=,(&|?:.<])\s*$/.test(out) && !/^\s*(?:[.?:&|>(]|as\b|satisfies\b)/.test(text.slice(i + 1))) {
      break;
    }
    out += c;
  }
  return out.trim();
}

// The declaration that a file exports as `name`, else as its default export: the offset it starts at (with its `export`
// words), or null when the file declares no such thing.
function exportedDeclaration(text, name) {
  const declarations = declarationsOf(text);
  // `name` as a value in an expression: not a member, not a tag
  const mention = new RegExp(`(?<![.</\\p{ID_Continue}$])${name.replace(/\$/g, '\\$')}(?![\\p{ID_Continue}$])`, 'u');
  if (declarations.get(name)?.exported) return declarations.get(name).start;

  let named = null; // the local name a list exports as `name`
  let asDefault = null; // the local name of the default export
  let inline = null; // a default export that declares no name of ours
  for (const end of wordsInCode(text, 'export', false)) {
    const rest = text.slice(end, end + 2000);
    const list = /^\s*\{([^}]*)\}(?!\s*from\b)/.exec(rest);
    if (list !== null) {
      for (const item of list[1].split(',')) {
        const [local, exported = local] = item.trim().split(/\s+as\s+/);
        if (exported === name) named = local;
        else if (exported === 'default') asDefault = local;
      }
      continue;
    }
    const byDefault = /^\s*default\s+/.exec(rest);
    if (byDefault === null) continue;
    const value = rest.slice(byDefault[0].length);
    const plain = new RegExp(`^(${NAME})\\s*(?:;|$|\\n)`, 'u').exec(value);
    const wrapped = new RegExp(`^${NAME}(?:\\.${NAME})*\\s*\\(\\s*(${NAME})\\s*[,)]`, 'u').exec(value);
    if (plain !== null) asDefault = plain[1];
    // `memo(forwardRef(Row))`, `Row as FC`, `connect(map)(Row)`: a default export that uses the declaration of the
    // file's name exports it, unless it declares a function or a class of that name itself
    else if (declarations.has(name) && usesName(expressionAt(text, end + byDefault[0].length), name, mention)) asDefault = name;
    else if (wrapped !== null && declarations.has(wrapped[1])) asDefault = wrapped[1];
    else inline = end - 'export'.length;
  }
  for (const local of [declarations.has(name) && asDefault === name ? name : null, named, asDefault]) {
    if (local !== null && declarations.has(local)) return declarations.get(local).start;
  }
  return inline;
}

const usesName = (expression, name, mention) =>
  mention.test(expression) && !new RegExp(`\\b(?:function|class)\\s*\\*?\\s*${name.replace(/\$/g, '\\$')}(?![\\p{ID_Continue}$])`, 'u').test(expression);

// ---- a component of the same file (UI-RCT-59) ------------------------------------------------------------------------
// A string or a template that closes on its own line, so that an apostrophe of a JSX text opens none.
const QUOTED = /^(["'`])(?:\\.|(?!\1)[^\\\n])*\1/;
const COMMENT = /^(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/)/;

// The offset behind the `=` that assigns a declared name, searched from the offset behind the name, or -1. A type
// annotation is passed by its brackets: a `;`, a `,` or a `=` inside them ends nothing.
function assignedAt(text, from) {
  let depth = 0;
  let typed = false;
  for (let i = from; i < text.length; i++) {
    const c = text[i];
    const passed = c === '/' ? COMMENT.exec(text.slice(i)) : '"\'`'.includes(c) ? QUOTED.exec(text.slice(i)) : null;
    if (passed !== null) i += passed[0].length - 1;
    else if (c === '=' && text[i + 1] === '>') i++; // the arrow of a function type closes no `<`
    else if (depth === 0 && c === '=') return i + 1;
    else if (!typed && !/[\s:]/.test(c)) return -1; // neither a type nor a value follows the name
    else if ('<([{'.includes(c)) depth++;
    else if ('>)]}'.includes(c)) depth--;
    else if (depth === 0 && (c === ';' || c === ',')) return -1;
    if (depth < 0) return -1;
    typed ||= c === ':';
  }
  return -1;
}

// The offset after the bracket that closes the one at `from`, or -1.
function closing(source, from, open, close) {
  let depth = 0;
  for (let i = from; i < source.length; i++) {
    const quoted = QUOTED.exec(source[i] === '"' || source[i] === '\'' || source[i] === '`' ? source.slice(i) : '');
    if (quoted !== null) i += quoted[0].length - 1;
    else if (source[i] === open) depth++;
    // the `>` of an arrow closes no type argument list
    else if (source[i] === close && !(close === '>' && source[i - 1] === '=') && --depth === 0) return i + 1;
  }
  return -1;
}

// What the initializer of a constant is, told from its head: {local} for a function or a class written in place,
// {name} for an alias of another name, {lazy} for a dynamic import, null for anything else. A call is a wrapper: it is
// judged by its first argument (`memo(forwardRef(X))`), a curried one by the argument of its last call. A hook is none.
function headOf(expression, calleeName) {
  const source = expression.trim();
  if (/^(?:async\s+)?(?:function|class)\b/.test(source) || new RegExp(`^(?:async\\s+)?${NAME}\\s*=>`, 'u').test(source)) return { local: true };
  const generics = source.startsWith('<') ? closing(source, 0, '<', '>') : 0;
  const rest = source.slice(Math.max(generics, 0)).replace(/^async\s*(?=\()/, '').trimStart();
  if (rest.startsWith('(')) {
    const end = closing(rest, 0, '(', ')');
    if (end === -1) return null;
    const behind = rest.slice(end).trimStart();
    if (/^(?::[^=]*)?=>/.test(behind)) return { local: true };
    // parentheses around a value
    return /^(?:$|[,)]|(?:as|satisfies)\b)/.test(behind) ? headOf(rest.slice(1, end - 1), calleeName) : null;
  }
  const head = new RegExp(`^${NAME}(?:\\.${NAME})*`, 'u').exec(source);
  if (head === null) return null;
  let after = source.slice(head[0].length).trimStart();
  if (after.startsWith('<')) {
    const end = closing(after, 0, '<', '>');
    if (end === -1) return null;
    after = after.slice(end).trimStart();
  }
  if (!after.startsWith('(')) {
    return /^(?:$|[,)]|(?:as|satisfies)\b)/.test(after) && !head[0].includes('.') ? { name: head[0] } : null;
  }
  const callee = calleeName(head[0]);
  if (/^use\p{Lu}/u.test(callee)) return null;
  let end = closing(after, 0, '(', ')');
  while (end !== -1 && after.slice(end).trimStart().startsWith('(')) {
    after = after.slice(end).trimStart();
    end = closing(after, 0, '(', ')');
  }
  if (end === -1) return null;
  const inner = after.slice(1, end - 1);
  if (callee !== 'lazy') return headOf(inner, calleeName);
  const imported = /\bimport\s*\(\s*(['"`])([^'"`$]+)\1/.exec(inner);
  if (imported === null) return null;
  const member = new RegExp(`\\bdefault\\s*:\\s*${NAME}\\.(${NAME})`, 'u').exec(inner);
  return { lazy: { source: imported[2], imported: member === null ? 'default' : member[1] } };
}

// True when the tag `name`, which no import binds, is a component of the file: a function or a class of its own, or a
// constant that wraps a function written here. A constant that only wraps or aliases an imported component is judged
// as that import, and a lazy one by what it imports.
function ownComponent(text, name, declarations, allowed, seen = new Set()) {
  const declared = declarations.get(name);
  if (declared === undefined || seen.has(name)) return false;
  seen.add(name);
  if (declared.word === 'function' || declared.word === 'class') return true;
  const value = assignedAt(text, declared.after);
  if (value === -1) return false;
  const head = headOf(expressionAt(text, value), allowed.calleeName);
  if (head === null) return false;
  if (head.local) return true;
  if (head.lazy) return allowed.lazy(head.lazy.source, head.lazy.imported);
  return allowed.imported(head.name) ?? ownComponent(text, head.name, declarations, allowed, seen);
}

// The `/** */` comment that ends right before `start`, in the form hasDescription() reads.
function describedAt(text, start) {
  const head = text.slice(0, start).trimEnd();
  const from = head.lastIndexOf('/**');
  if (from === -1 || head.indexOf('*/', from + 2) !== head.length - 2) return false;
  return hasDescription(text, [{ kind: 'block', end: head.length, raw: head.slice(from) }], start);
}

// ---- the `style` of a palette component (UI-RCT-71, UI-RCT-72) ---------------------------------------------------------
const NOT_A_LITERAL = 'style is not an object literal: write the object in the attribute';
const notAllowed = (property) => `style property ${property.replace(/\s+/g, ' ')} is not allowed: set only custom properties listed in customProperties`;

// The offset of the bracket that closes the one at `from`, when the brackets between them pair up, else -1.
function pairOf(mask, from, to) {
  const open = [];
  for (let i = from; i < to; i++) {
    if ('([{'.includes(mask[i])) open.push(')]}'['([{'.indexOf(mask[i])]);
    else if (')]}'.includes(mask[i])) {
      if (open.pop() !== mask[i]) return -1;
      if (open.length === 0) return i;
    }
  }
  return -1;
}

// What may follow the literal and a closing parenthesis around it: type assertions, up to the end.
const TYPE = `(?:${NAME}(?:\\.${NAME})*|\\{[^{}]*\\})(?:\\s*\\[\\s*\\])*`;
const ASSERTIONS = new RegExp(`^\\s*(?:as\\s+${TYPE}(?:\\s*[|&]\\s*${TYPE})*\\s*)*$`, 'u');

// The braces of the object literal that the expression between `from` and `to` is, or null.
function literalAt(mask, from, to) {
  const at = from + mask.slice(from, to).search(/\S|$/);
  if (mask[at] !== '(' && mask[at] !== '{') return null;
  const end = pairOf(mask, at, to);
  if (end === -1) return null;
  // the type arguments of an asserted type, from the innermost list out
  let tail = mask.slice(end + 1, to);
  while (tail !== (tail = tail.replace(/<[^<>]*>/g, '')));
  if (!ASSERTIONS.test(tail)) return null;
  return mask[at] === '{' ? [at, end] : literalAt(mask, at + 1, end);
}

// The message of one property of the literal (the text between its commas), '' when it is allowed, null when it cannot
// be read.
function propertyProblem(source, mask, allowed) {
  if (mask.startsWith('...')) return notAllowed(source);
  const at = /^(?:(?:get|set|async)\s+(?=[^\s(:<])|\*\s*)*/.exec(mask)[0].length;
  // a string is filled in the mask, so a quoted key reads like a name
  const end = mask[at] === '[' ? pairOf(mask, at, mask.length) + 1 : at + /^[^\s:(<=]*/.exec(mask.slice(at))[0].length;
  if (end <= at) return null;
  const key = source.slice(at, end);
  const behind = mask.slice(end);
  // a method, an accessor or a shorthand property
  if (at > 0 || behind === '' || /^\s*[(<]/.test(behind)) return notAllowed(key);
  if (!/^\s*:\s*\S/.test(behind)) return null;
  return '"\''.includes(key[0]) && allowed.has(key.slice(1, -1)) ? '' : notAllowed(key);
}

// The messages of one `style` attribute of a palette component, `value` being that of the scan: none without braces.
function styleProblems(value, allowed) {
  if (value === undefined) return [NOT_A_LITERAL];
  const { source, mask } = value;
  // a `/` behind a `}` may divide or open a regular expression, which would hide what follows; `\0` marks a piece that
  // the scan passed over without being certain of it
  if (/\}\s*\//.test(mask) || mask.includes('\0')) return [NOT_A_LITERAL];
  const literal = literalAt(mask, 0, mask.length);
  if (literal === null) return [NOT_A_LITERAL];
  const parts = [];
  let start = literal[0] + 1;
  for (let i = start, depth = 0; i <= literal[1]; i++) {
    if (i === literal[1] || (depth === 0 && mask[i] === ',')) {
      parts.push([start, i]);
      start = i + 1;
    } else if ('([{'.includes(mask[i])) depth++;
    else if (')]}'.includes(mask[i])) depth--;
  }
  const messages = [];
  for (const [n, [from, to]] of parts.entries()) {
    const at = from + mask.slice(from, to).search(/\S|$/);
    const end = at + mask.slice(at, to).trimEnd().length;
    // nothing stands after a trailing comma, or in an empty literal
    if (at === end && n === parts.length - 1) continue;
    const message = at === end ? null : propertyProblem(source.slice(at, end), mask.slice(at, end), allowed);
    if (message === null) return [NOT_A_LITERAL];
    if (message !== '') messages.push(message);
  }
  return messages;
}

// ---- the check -------------------------------------------------------------------------------------------------------
function check(root) {
  // The entities of the current directory; a directory of the old layout there is a UsageError raised before any file
  // is read (UI-ANG-68), never a fallback and never an empty result.
  const repoRoot = process.cwd();
  const discovered = discover(repoRoot);
  const { files, dirs } = walk(root);
  const fileSet = new Set(files);
  const { add, sorted, waits } = findingList('react-structure', root);

  // The path of a file below the source directory, as the root-relative one the resolver and the entities speak of.
  const repoPath = (rel) => relative(repoRoot, resolve(root, rel)).replace(/\\/g, '/') || '.';

  const cache = new Map();
  const parsed = (rel) => {
    if (!cache.has(rel)) {
      const text = readFileSync(`${root}/${rel}`, 'utf8').replace(/^﻿/, '');
      const plain = /\.[cm]?ts$/.test(rel);
      const comments = new Map();
      let elements = [];
      let error = null;
      try {
        elements = scanJsx(text, { detail: true, comments, plain });
      } catch (e) {
        if (!(e instanceof ScanError)) throw e;
        error = e;
      }
      cache.set(rel, { text, starts: lineStarts(text), plain, comments, elements, error });
    }
    return cache.get(rel);
  };
  // The stylesheets the side-effect imports of a file name, with their lines.
  const styleImports = (rel) => {
    const s = parsed(rel);
    return moduleSpecifiers(s.text, s.plain)
      .filter((m) => m.kind === 'side-effect' && STYLE_EXT.test(withoutQuery(m.source)))
      .map((m) => ({ spec: withoutQuery(m.source), line: lineAt(s.starts, m.offset) }));
  };
  let aliases = null;
  // The root-relative path an imported stylesheet names (UI-ANG-60): a relative specifier by path, an alias of
  // tsconfig.json through it, anything else as written.
  const stylePath = (rel, spec) => {
    if (spec.startsWith('./') || spec.startsWith('../')) return posix.normalize(posix.join(posix.dirname(repoPath(rel)), spec));
    aliases ??= makeResolver(repoRoot, loadTsconfig(repoRoot, { tsconfig: null }));
    return aliases(repoPath(rel), spec) ?? spec;
  };

  const components = files.filter(isComponent);
  const hooks = files.filter(isHook);
  const declaring = new Set(components.filter((rel) => declaredElements(parsed(rel).text).length > 0));

  // jsx-file (UI-RCT-55)
  for (const rel of files) {
    if (rel.endsWith('.jsx') && !inDesign(rel)) add(rel, undefined, 'jsx-file', '.jsx file, the code is TypeScript');
  }

  // unit-folder, unit-test, screen-test (UI-RCT-43)
  const perDir = new Map();
  for (const rel of components) perDir.set(dirOf(rel), (perDir.get(dirOf(rel)) ?? 0) + 1);
  for (const [dir, n] of perDir) {
    if (n > 1) add(dir, undefined, 'unit-folder', `holds ${n} components, one per folder`);
  }
  const beside = (rel, name) => fileSet.has(dirOf(rel) === '' ? name : `${dirOf(rel)}/${name}`);
  for (const rel of components) {
    const base = nameOf(rel).slice(0, -4);
    if (beside(rel, `${base}.test.tsx`)) continue;
    const screen = /^features\/[^/]+\/screens\//.test(rel);
    add(rel, undefined, screen ? 'screen-test' : 'unit-test', `no ${base}.test.tsx beside it`);
  }
  for (const rel of hooks) {
    const base = nameOf(rel).slice(0, -3);
    if (!beside(rel, `${base}.test.ts`) && !beside(rel, `${base}.test.tsx`)) add(rel, undefined, 'unit-test', `no ${base}.test.ts beside it`);
  }

  // palette-size, feature-index, feature-layout, palette (UI-RCT-44)
  paletteSize(add, files, dirs);
  featureIndex(add, fileSet, dirs, waits);
  featureLayout(add, components);
  palette(add, dirs, components, waits);

  // description (UI-RCT-45)
  for (const rel of components) {
    const s = parsed(rel);
    const start = exportedDeclaration(s.text, nameOf(rel).slice(0, -4));
    if (start !== null && !describedAt(s.text, start)) {
      add(rel, lineAt(s.starts, start), 'description', 'public component has no description comment');
    }
  }

  // feature-styles (UI-RCT-46). Nothing in a `design/` folder is read; a palette component of a feature is judged by
  // palette-styles.
  for (const rel of files) {
    if (rel.startsWith('features/') && !inDesign(rel) && STYLE_EXT.test(rel)) add(rel, undefined, 'feature-styles', 'style file in a feature');
  }
  for (const rel of components) {
    if (!rel.startsWith('features/') || declaring.has(rel)) continue;
    const s = parsed(rel);
    const links = styleImports(rel);
    // A screen may import exactly one stylesheet, `design/<screen>.css` of its folder.
    const screen = /^features\/[^/]+\/screens\/([^/]+)\/[^/]+$/.exec(rel);
    const ownLink = screen !== null && links.length === 1 && stylePath(rel, links[0].spec) === posix.join(repoPath(dirOf(rel)), `design/${screen[1]}.css`);
    if (!ownLink) for (const l of links) add(rel, l.line, 'feature-styles', 'stylesheet imported in a feature component');
  }

  // inline-styles (UI-RCT-47), and the <style> elements of every file: under the features a finding of feature-styles
  // (UI-RCT-46), elsewhere of inline-styles; a file whose JSX cannot be read is reported, never passed unread.
  const unreadable = (rel, rule) => add(rel, parsed(rel).error.line, rule, `the JSX cannot be read: ${parsed(rel).error.reason}`);
  const featureComponent = (rel) => rel.startsWith('features/') && isComponent(rel);
  const entityById = new Map();
  for (const e of discovered.entries) if (e.id !== null && !entityById.has(e.id)) entityById.set(e.id, e);
  for (const rel of files) {
    if (!/\.(?:tsx|jsx|ts|js)$/.test(rel) || inDesign(rel) || TEST_OR_STORY.test(nameOf(rel))) continue;
    const s = parsed(rel);
    if (s.error !== null && !featureComponent(rel)) unreadable(rel, 'inline-styles');
    // In a palette component a `style` of custom properties is no finding (UI-RCT-71); the messages of one line are one
    // finding (UI-RCT-72).
    const allowed = declaring.has(rel)
      ? new Set(declaredElements(s.text).flatMap((id) => entityById.get(id)?.own?.customProperties ?? []))
      : null;
    const byLine = new Map();
    for (const el of s.elements) {
      for (const a of el.attrs) {
        if (a.name !== 'style') continue;
        if (allowed === null) {
          add(rel, a.line, 'inline-styles', 'style prop');
          continue;
        }
        const messages = styleProblems(a.value, allowed);
        if (messages.length === 0) continue;
        if (!byLine.has(a.line)) byLine.set(a.line, new Set());
        for (const message of messages) byLine.get(a.line).add(message);
      }
      if (el.name !== 'style') continue;
      const rule = rel.startsWith('features/') ? 'feature-styles' : 'inline-styles';
      // on a line with a `style` finding of the same rule the two messages are one finding
      if (rule === 'inline-styles' && byLine.has(el.line)) byLine.get(el.line).add('<style> element in a component');
      else add(rel, el.line, rule, '<style> element in a component');
    }
    for (const [line, messages] of byLine) add(rel, line, 'inline-styles', [...messages].join(' | '));
    for (const m of moduleSpecifiers(s.text, s.plain)) {
      if (CSS_MODULE.test(withoutQuery(m.source))) add(rel, lineAt(s.starts, m.offset), 'inline-styles', 'CSS Module import');
    }
  }

  // screen-template (UI-RCT-49): a component of `ui` or of `features` is what a feature component may hold besides the
  // containers and `Outlet`.
  const owner = (file) => {
    const below = relative(resolve(root), resolve(repoRoot, file)).replace(/\\/g, '/');
    return /^(?:ui|features)\//.test(below) ? file : null;
  };
  const resolveImport = importResolver(repoRoot, owner);
  for (const rel of components) {
    if (!rel.startsWith('features/')) continue;
    const s = parsed(rel);
    if (s.error !== null) {
      unreadable(rel, 'screen-template');
      continue;
    }
    const bindings = importBindings(s.text);
    const declarations = declarationsOf(s.text);
    const from = repoPath(rel);
    const judge = (name) => classify(name, bindings, (source, imported) => resolveImport(from, source, imported), null).kind;
    // the name a callee has in the module it comes from: `lazy` renamed on import, or a member of React, is `lazy`
    const calleeName = (called) => {
      const [first, member, more] = called.split('.');
      const bound = bindings.get(first);
      if (member === undefined) return bound?.source === 'react' ? bound.imported : called;
      const react = bound === undefined ? first === 'React' : bound.source === 'react' && (bound.imported === '*' || bound.imported === 'default');
      return react && more === undefined ? member : called;
    };
    const allowed = {
      calleeName,
      // null: the name is no import
      imported: (name) => (bindings.has(name) ? judge(name) !== 'foreign' : null),
      lazy: (source, imported) => resolveImport(from, source, imported) !== null,
    };
    const byLine = new Map(); // line -> messages: one line, one finding
    const found = (line, message) => {
      if (!byLine.has(line)) byLine.set(line, []);
      if (!byLine.get(line).includes(message)) byLine.get(line).push(message);
    };
    for (const el of s.elements) {
      let kind = judge(el.name);
      if (kind === 'foreign' && /^\p{Lu}/u.test(el.name) && !bindings.has(el.name) && ownComponent(s.text, el.name, declarations, allowed)) kind = 'use';
      // a <style> element is the finding of feature-styles already; one place, one finding
      if (kind === 'foreign' && el.name !== 'style') found(el.line, `element <${el.name}> is not allowed in a feature template`);
      if (kind === 'nothing') {
        for (const a of el.attrs) {
          if (TEXT_ATTRIBUTES.has(a.name) && a.literal !== null && a.literal.trim() !== '') found(a.line, `attribute ${a.name} on <${el.name}> holds visible text`);
        }
      }
      // the content of a script or a style element is code, not text
      if (el.name !== 'style' && el.name !== 'script') {
        for (const t of el.texts) found(t.line, `text "${snippet(t.text)}" in a feature template`);
      }
    }
    for (const [line, list] of byLine) add(rel, line, 'screen-template', list.join(' | '));
  }

  // palette-styles (UI-RCT-48): the problems of one place are one line.
  const { problem, flush } = placeList();
  const expectedOf = expectedStyles(discovered);
  for (const rel of declaring) {
    const s = parsed(rel);
    const { expected, failed } = expectedOf(rel, declaredElements(s.text), problem);
    // a component whose JSX cannot be read is reported above
    if (failed || s.error !== null) continue;
    const links = styleImports(rel);
    const message = stylesDifference(expected, new Set(links.map((l) => stylePath(rel, l.spec))));
    if (message === null) continue;
    const declared = exportedDeclaration(s.text, nameOf(rel).slice(0, -4));
    problem(rel, links[0]?.line ?? (declared === null ? 1 : lineAt(s.starts, declared)), 1, message);
  }
  flush(add, 'palette-styles');

  // disable-ban (UI-RCT-50)
  disableBan(add, {
    files,
    isScript: (rel) => SCRIPT_EXT.test(rel),
    read: (rel) => parsed(rel).text,
    commentsOf: (rel, text) => {
      const s = parsed(rel);
      return s.plain || s.error !== null ? scan(text).comments : [...s.comments.values()].sort((a, b) => a.start - b.start);
    },
    prefixes: ['boundaries/', 'react-boundaries/'],
  });

  return sorted();
}

process.exitCode = runChecker('react-structure', process.argv.slice(2), check);

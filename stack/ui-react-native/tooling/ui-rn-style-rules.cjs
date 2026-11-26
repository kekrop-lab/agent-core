// ui-rn-style-rules.cjs — the two ESLint rules of the React Native layer (facts UI-RN-10..13): what a style file
// (`*.styles.ts`, `*.styles.ios.ts`, `*.styles.android.ts`) may import and what a value in it may be. Not a
// command: eslint.config.cjs registers it as the plugin `ui-rn`.
//
//   ui-rn/style-imports  the only module a style file may import, re-export from, `import()` or `require()` is the
//                        token file `<style>/tokens.ts` (UI-RN-10)
//   ui-rn/style-values   no raw colour, font family, font weight or nonzero size in a style object, and nothing the
//                        rule cannot judge (UI-RN-11, UI-RN-12, UI-RN-13)
//
// The judgement is a function of the syntax tree (`importFindings`, `valueFindings`), so it does not depend on the
// parser: ESLint feeds it the tree the TypeScript parser built, and a file that parser rejects never reaches it
// (ESLint reports the parse error itself, a failure that names file and line, UI-RN-13). Each finding is
// {line, message}. Node core only.

'use strict';

const path = require('path');

// The four properties whose value is a proportion, not a size (UI-RN-11).
const PROPORTION_PROPS = new Set(['flex', 'flexGrow', 'flexShrink', 'aspectRatio']);
const COLOUR_FUNCTION_RE = /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\(/i;
const HEX_COLOUR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const NUMERIC_STRING_RE = /^[0-9]+(?:\.[0-9]+)?$/;
// The CSS named colours; `transparent` is deliberately absent (UI-RN-11).
const COLOUR_KEYWORDS = new Set((
  'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue ' +
  'chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey ' +
  'darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray ' +
  'darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen ' +
  'fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender ' +
  'lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey ' +
  'lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen ' +
  'linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen ' +
  'mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange ' +
  'orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple ' +
  'rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue ' +
  'slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
).split(' '));

// A wrapper that only carries a type: `x as const`, `x satisfies T`, `<T>x`, `x!`.
function unwrap(node) {
  let n = node;
  while (n && (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression' || n.type === 'TSNonNullExpression' || n.type === 'TSTypeAssertion')) n = n.expression;
  return n;
}

const lineOf = (node) => (node && node.loc && node.loc.start ? node.loc.start.line : 1);

// Calls visit(node) for every node of the tree, parents first.
function walk(node, visit) {
  if (node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) { for (const n of node) walk(n, visit); return; }
  if (typeof node.type !== 'string') return;
  visit(node);
  for (const key of Object.keys(node)) {
    if (key === 'parent' || key === 'loc' || key === 'range' || key === 'tokens' || key === 'comments') continue;
    walk(node[key], visit);
  }
}

// ---------------------------------------------------------------------------
// ui-rn/style-imports (UI-RN-10)
// ---------------------------------------------------------------------------

// The module specifier of a node that loads one, or undefined when the node loads none. `null` means a specifier
// that is not a string literal (a computed `import()` or `require()`), which no rule can judge.
function specifierOf(node) {
  const literal = (n) => (n && n.type === 'Literal' && typeof n.value === 'string' ? n.value : null);
  switch (node.type) {
    case 'ImportDeclaration': return literal(node.source);
    case 'ExportAllDeclaration': return literal(node.source);
    case 'ExportNamedDeclaration': return node.source ? literal(node.source) : undefined;
    case 'ImportExpression': return literal(node.source);
    case 'TSImportEqualsDeclaration': {
      const ref = node.moduleReference;
      return ref && ref.type === 'TSExternalModuleReference' ? literal(ref.expression) : undefined;
    }
    case 'TSImportType': {
      const arg = node.argument;
      return literal(arg && arg.type === 'TSLiteralType' ? arg.literal : arg);
    }
    case 'CallExpression': {
      const callee = unwrap(node.callee);
      if (callee && callee.type === 'Identifier' && callee.name === 'require') return literal(node.arguments[0]);
      return undefined;
    }
    default: return undefined;
  }
}

// `file` is the absolute path of the style file, `tokensFile` the absolute path of `<style>/tokens.ts`. A specifier
// is the token file when it is relative and, resolved from the file's directory, names tokens.ts with or without
// its extension.
function isTokenModule(specifier, file, tokensFile) {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return false;
  const target = path.resolve(path.dirname(file), specifier);
  const bare = tokensFile.replace(/\.ts$/, '');
  return target === bare || target === tokensFile;
}

function importFindings(ast, { file, tokensFile }) {
  const findings = [];
  walk(ast, (node) => {
    const spec = specifierOf(node);
    if (spec === undefined) return;
    if (spec === null) {
      findings.push({ line: lineOf(node), message: 'a style file loads only the token file by a string literal; this load names a computed module' });
    } else if (!isTokenModule(spec, file, tokensFile)) {
      findings.push({ line: lineOf(node), message: `a style file may import only the token file ${path.basename(tokensFile)} by a relative specifier, not ${JSON.stringify(spec)}` });
    }
  });
  return findings;
}

// ---------------------------------------------------------------------------
// ui-rn/style-values (UI-RN-11..13)
// ---------------------------------------------------------------------------

// The local names the file binds from the token file: {named: Set of identifiers, namespaces: Set of `* as` names}.
function tokenBindings(ast, ctx) {
  const named = new Set();
  const namespaces = new Set();
  for (const node of (ast.body || [])) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type') continue;
    const spec = node.source && node.source.value;
    if (typeof spec !== 'string' || !isTokenModule(spec, ctx.file, ctx.tokensFile)) continue;
    for (const s of node.specifiers) {
      if (s.type === 'ImportSpecifier' && s.importKind !== 'type') named.add(s.local.name);
      else if (s.type === 'ImportNamespaceSpecifier') namespaces.add(s.local.name);
    }
  }
  return { named, namespaces };
}

function propertyName(prop) {
  if (prop.computed) return null;
  const k = prop.key;
  if (k.type === 'Identifier') return k.name;
  if (k.type === 'Literal') return String(k.value);
  return null;
}

// True for a token constant: a name imported from the token file, or `ns.name` of a namespace import.
function isTokenRef(node, bindings) {
  const n = unwrap(node);
  if (n.type === 'Identifier') return bindings.named.has(n.name);
  if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && bindings.namespaces.has(n.object.name)) return true;
  return false;
}

// True when an arithmetic expression holds a token constant somewhere.
function hasToken(node, bindings) {
  const n = unwrap(node);
  if (isTokenRef(n, bindings)) return true;
  if (n.type === 'BinaryExpression') return hasToken(n.left, bindings) || hasToken(n.right, bindings);
  if (n.type === 'UnaryExpression') return hasToken(n.argument, bindings);
  return false;
}

// Judges the expression `node` that is the value of property `prop` (or an operand inside it); pushes findings.
function judgeValue(node, prop, bindings, findings, inArithmetic) {
  const n = unwrap(node);
  const at = (message) => findings.push({ line: lineOf(n), message });
  if (isTokenRef(n, bindings)) return;
  switch (n.type) {
    case 'Literal': {
      const v = n.value;
      if (typeof v === 'number') {
        if (inArithmetic === 'scale') return; // an operand of * or / (UI-RN-12)
        if (inArithmetic) { at(`${prop}: the number ${n.raw} is an operand of "${inArithmetic}"; a number literal in arithmetic over tokens is an operand of * or / only`); return; }
        if (v !== 0 && !PROPORTION_PROPS.has(prop)) at(`${prop}: the raw number ${n.raw} is a design value; use a token constant`);
        return;
      }
      if (typeof v === 'string') {
        if (inArithmetic) { at(`${prop}: a string literal ${JSON.stringify(v)} in arithmetic over tokens`); return; }
        if (prop === 'fontFamily') at(`fontFamily: the string ${JSON.stringify(v)} is a design value; use a token constant`);
        else if (prop === 'fontWeight' && NUMERIC_STRING_RE.test(v.trim())) at(`fontWeight: the numeric string ${JSON.stringify(v)} is a design value; use a token constant`);
        else if (HEX_COLOUR_RE.test(v.trim()) || COLOUR_FUNCTION_RE.test(v.trim()) || COLOUR_KEYWORDS.has(v.trim().toLowerCase())) at(`${prop}: the colour ${JSON.stringify(v)} is a design value; use a token constant`);
        return;
      }
      if (typeof v === 'boolean' || v === null) { if (inArithmetic) at(`${prop}: ${n.raw} in arithmetic over tokens`); return; }
      at(`${prop}: a literal of this kind (${n.raw}) cannot be judged`);
      return;
    }
    case 'UnaryExpression':
      // A sign changes no value's kind, so the operand is judged where the sign stands.
      if (n.operator === '-' || n.operator === '+') { judgeValue(n.argument, prop, bindings, findings, inArithmetic); return; }
      at(`${prop}: the expression "${n.operator}" cannot be judged`);
      return;
    case 'BinaryExpression': {
      const scale = n.operator === '*' || n.operator === '/';
      if (!scale && n.operator !== '+' && n.operator !== '-') { at(`${prop}: the operator "${n.operator}" is not arithmetic over tokens`); return; }
      // A subtree made only of number literals is the raw number it computes, wherever it stands (UI-RN-12): `4 * 2`,
      // `space2 + 4 * 2`, `8 / 2 + space2`. Only a literal beside a token (`space2 * 2`) is a scale factor.
      if (!hasToken(n, bindings)) { at(`${prop}: arithmetic with no token constant is a raw value; use a token constant`); return; }
      const mode = scale ? 'scale' : n.operator;
      judgeValue(n.left, prop, bindings, findings, mode);
      judgeValue(n.right, prop, bindings, findings, mode);
      return;
    }
    case 'ObjectExpression':
    case 'ArrayExpression':
      if (inArithmetic) at(`${prop}: an object or array inside arithmetic over tokens`);
      else if (n.type === 'ArrayExpression') for (const el of n.elements) if (el !== null) judgeValue(el, prop, bindings, findings, false);
      // an object is judged property by property by the ObjectExpression visitor
      return;
    default:
      at(`${prop}: a ${n.type === 'Identifier' ? `name "${n.name}" that is not imported from the token file` : n.type} cannot be judged; a style file holds literals and token expressions only`);
  }
}

function valueFindings(ast, ctx) {
  const findings = [];
  const bindings = tokenBindings(ast, ctx);
  walk(ast, (node) => {
    if (node.type !== 'ObjectExpression') return;
    for (const p of node.properties) {
      if (p.type === 'SpreadElement') {
        if (!isTokenRef(p.argument, bindings)) findings.push({ line: lineOf(p), message: 'a spread of a value that is not a token constant cannot be judged' });
        continue;
      }
      if (p.type !== 'Property') continue;
      if (p.computed) { findings.push({ line: lineOf(p), message: 'a computed key cannot be judged; a style object has literal keys' }); continue; }
      const name = propertyName(p);
      if (p.kind !== 'init' || p.method) { findings.push({ line: lineOf(p), message: `${name}: a method or accessor is logic; a style object holds values only` }); continue; }
      judgeValue(p.value, name, bindings, findings, false);
    }
  });
  return findings.sort((a, b) => a.line - b.line);
}

// ---------------------------------------------------------------------------
// ESLint plugin
// ---------------------------------------------------------------------------

function makeRule(findingsOf, description) {
  return {
    meta: { type: 'problem', docs: { description }, schema: [{ type: 'object', properties: { tokensFile: { type: 'string' } }, required: ['tokensFile'], additionalProperties: false }] },
    create(context) {
      const options = context.options[0];
      return {
        Program(ast) {
          for (const f of findingsOf(ast, { file: context.filename, tokensFile: options.tokensFile })) {
            context.report({ loc: { start: { line: f.line, column: 0 }, end: { line: f.line, column: 1 } }, message: f.message });
          }
        },
      };
    },
  };
}

const plugin = {
  meta: { name: 'ui-rn' },
  rules: {
    'style-imports': makeRule(importFindings, 'a style file imports the token file only'),
    'style-values': makeRule(valueFindings, 'a style object holds token constants, keywords, zero and proportions only'),
  },
};

module.exports = { plugin, importFindings, valueFindings, isTokenModule, walk, unwrap, lineOf, propertyName };

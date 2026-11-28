// ui-rn-screen-rules.cjs — the two screen rules of the React Native layer (facts UI-RN-56..59). Not a command:
// eslint.config.cjs registers them in the plugin `ui-rn` beside the two style rules.
//
//   ui-rn/screen-markup       a screen component (a .tsx/.jsx file in the folder of a screen or layout entity)
//                             renders layout containers, palette components and other screens only: no other
//                             element, no text in the markup, no text-carrying prop on a container (UI-RN-57, UI-RN-58)
//   ui-rn/screen-style-props  the stylesheet of a block, a screen or a layout holds layout properties only (UI-RN-59);
//                             the values stay judged by ui-rn/style-values
//
// The judgement is a function of the syntax tree (`markupFindings`, `stylePropFindings`), like the style rules, so it
// does not depend on the parser. `markupFindings` takes the import resolver as a function, so the tests need no file
// system. Each finding is {line, message}. Node core only, apart from the linkage reader of stack/ui.

'use strict';

const path = require('path');
const { walk, unwrap, lineOf, propertyName } = require('./ui-rn-style-rules.cjs');
const linkage = require('../../ui/tooling/ui-linkage.cjs');

const CONTAINERS = new Set(['View', 'ScrollView', 'SafeAreaView', 'KeyboardAvoidingView', 'FlatList', 'SectionList']);
// SafeAreaView is also the export of the safe-area package, which most React Native projects use instead of the
// deprecated react-native one; both are the same container.
const CONTAINER_SOURCES = new Set(['react-native', 'react-native-safe-area-context']);
const TEXT_PROPS = new Set(['accessibilityLabel', 'accessibilityHint', 'placeholder', 'title', 'label']);

const LAYOUT_KEYS = new Set([
  'display', 'flex', 'flexBasis', 'flexDirection', 'flexGrow', 'flexShrink', 'flexWrap', 'justifyContent', 'alignItems',
  'alignSelf', 'alignContent', 'gap', 'rowGap', 'columnGap', 'width', 'height', 'minWidth', 'maxWidth', 'minHeight',
  'maxHeight', 'aspectRatio', 'overflow', 'direction',
]);
const SPACING_KEY_RE = /^(?:padding|margin)(?:[A-Z][A-Za-z]*)?$/;
// Style properties whose value is itself an object: a key that is not a layout key and holds an object literal is
// the name of a style object (`{ container: { gap: space2 } }`), except these, which are properties.
const OBJECT_VALUED_PROPS = new Set(['shadowOffset', 'textShadowOffset']);

const isLayoutKey = (name) => LAYOUT_KEYS.has(name) || SPACING_KEY_RE.test(name);

// ---------------------------------------------------------------------------
// ui-rn/screen-markup (UI-RN-57, UI-RN-58)
// ---------------------------------------------------------------------------

// Local name -> {source, imported} of every value import of the file; imported is the exported name, 'default' or '*'.
function importBindings(ast) {
  const map = new Map();
  for (const node of (ast.body || [])) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type' || typeof node.source.value !== 'string') continue;
    for (const s of node.specifiers) {
      if (s.type === 'ImportSpecifier') {
        if (s.importKind === 'type') continue;
        map.set(s.local.name, { source: node.source.value, imported: s.imported.name !== undefined ? s.imported.name : s.imported.value });
      } else if (s.type === 'ImportDefaultSpecifier') map.set(s.local.name, { source: node.source.value, imported: 'default' });
      else if (s.type === 'ImportNamespaceSpecifier') map.set(s.local.name, { source: node.source.value, imported: '*' });
    }
  }
  return map;
}

const under = (file, dirs) => dirs.some((d) => d === '.' || file === d || file.startsWith(`${d}/`));

// The name an element is written with, for a message: `Text`, `React.Fragment`, `svg:rect`.
function elementName(name) {
  if (name.type === 'JSXIdentifier') return name.name;
  if (name.type === 'JSXMemberExpression') return `${elementName(name.object)}.${name.property.name}`;
  if (name.type === 'JSXNamespacedName') return `${name.namespace.name}:${name.name.name}`;
  return '?';
}

// 'container' | 'fragment' | 'palette' | 'screen' for an allowed element, otherwise {reason}.
function classify(name, bindings, ctx) {
  const viaImport = (b) => {
    if (CONTAINER_SOURCES.has(b.source)) return CONTAINERS.has(b.imported) ? 'container' : { reason: `${JSON.stringify(b.source)} is not a palette component or another screen` };
    if (b.source === 'react') return b.imported === 'Fragment' ? 'fragment' : { reason: 'it is not a container, a palette component or another screen' };
    const target = ctx.resolve(ctx.file, b.source);
    if (target === null) return { reason: `its import ${JSON.stringify(b.source)} does not resolve to a palette component or another screen` };
    if (under(target, ctx.screenFolders)) return 'screen';
    if (under(target, ctx.components)) return 'palette';
    return { reason: `${target} is neither under a component directory of the linkage config nor in the folder of a screen or layout entity` };
  };
  if (name.type === 'JSXIdentifier') {
    const b = bindings.get(name.name);
    if (b === undefined) return CONTAINERS.has(name.name) ? 'container' : { reason: `${name.name} is neither imported as a palette component or another screen nor a container` };
    return viaImport(b);
  }
  if (name.type === 'JSXMemberExpression' && name.object.type === 'JSXIdentifier') {
    const b = bindings.get(name.object.name);
    if (name.property.name === 'Fragment' && (b === undefined ? name.object.name === 'React' : b.source === 'react')) return 'fragment';
    if (b === undefined) return { reason: `${name.object.name} is not imported` };
    // A member of a react-native namespace (`RN.Text`, `Animated.View`) is a primitive that is no listed container.
    if (CONTAINER_SOURCES.has(b.source) || b.source === 'react') return { reason: 'it is not a container, a palette component or another screen' };
    return viaImport(b);
  }
  return { reason: 'a namespaced element is not a container, a palette component or another screen' };
}

// ctx: {file: root-relative posix path, screenFolders: the root-relative folders of the screen and layout entities, components: root-relative posix dirs,
//       resolve(fromRel, spec) -> root-relative path | null}
function markupFindings(ast, ctx) {
  const findings = [];
  const bindings = importBindings(ast);
  const at = (line, message) => findings.push({ line, message });
  const checkChildren = (children) => {
    for (const c of children) {
      if (c.type === 'JSXText') {
        const m = /\S/.exec(c.value);
        if (m === null) continue;
        // JSXText starts at the line break that precedes the text; the finding names the line of the text itself.
        const lead = c.value.slice(0, m.index).split('\n').length - 1;
        at(lineOf(c) + lead, `the text ${JSON.stringify(c.value.trim())} is written in the markup; a screen has no text of its own, text reaches a palette component through its inputs`);
      } else if (c.type === 'JSXExpressionContainer') {
        const e = unwrap(c.expression);
        if (e && e.type === 'Literal' && typeof e.value === 'string') at(lineOf(c), `the string literal ${JSON.stringify(e.value)} is a child of the markup; a screen has no text of its own`);
        else if (e && e.type === 'TemplateLiteral') at(lineOf(c), 'a template literal is a child of the markup; a screen has no text of its own');
      }
    }
  };
  walk(ast, (node) => {
    if (node.type === 'JSXFragment') { checkChildren(node.children); return; }
    if (node.type !== 'JSXElement') return;
    const opening = node.openingElement;
    const shown = elementName(opening.name);
    const kind = classify(opening.name, bindings, ctx);
    // The text inside a forbidden element goes with the element: `<Text>Hi</Text>` is one finding, not two.
    if (typeof kind !== 'object') checkChildren(node.children);
    if (typeof kind === 'object') {
      at(lineOf(opening), `the element <${shown}> is not allowed in a screen: ${kind.reason}; a screen renders the containers ${[...CONTAINERS].join(', ')}, a fragment, palette components and other screens only`);
      return;
    }
    if (kind !== 'container') return;
    for (const a of opening.attributes) {
      if (a.type !== 'JSXAttribute' || a.name.type !== 'JSXIdentifier' || !TEXT_PROPS.has(a.name.name)) continue;
      at(lineOf(a), `the prop ${a.name.name} on the container <${shown}> carries text; a container has none, text lives in a palette component's inputs`);
    }
  });
  return findings.sort((a, b) => a.line - b.line);
}

// ---------------------------------------------------------------------------
// ui-rn/screen-style-props (UI-RN-59)
// ---------------------------------------------------------------------------

function stylePropFindings(ast) {
  const findings = [];
  const at = (node, message) => findings.push({ line: lineOf(node), message });
  // Object literals already judged or deliberately skipped (the inside of a flagged key), so none is judged twice.
  const seen = new Set();
  const markInside = (node) => walk(node, (n) => { if (n.type === 'ObjectExpression') seen.add(n); });
  // `Object.freeze({...})` around a style object changes nothing about it.
  const styleObject = (node) => {
    const n = unwrap(node);
    if (n.type === 'CallExpression' && n.arguments.length === 1 && n.callee.type === 'MemberExpression' && !n.callee.computed
      && n.callee.object.type === 'Identifier' && n.callee.object.name === 'Object' && n.callee.property.name === 'freeze') return styleObject(n.arguments[0]);
    return n;
  };
  const judgeObject = (obj) => {
    seen.add(obj);
    for (const p of obj.properties) {
      if (p.type !== 'Property' || p.computed) continue; // a spread or a computed key is for ui-rn/style-values
      const name = propertyName(p);
      if (name === null) continue;
      const v = styleObject(p.value);
      if (!isLayoutKey(name) && v.type === 'ObjectExpression' && !OBJECT_VALUED_PROPS.has(name)) { judgeObject(v); continue; }
      markInside(p.value);
      if (!isLayoutKey(name)) {
        at(p, `the key ${name} is not a layout property; the stylesheet of a block, a screen or a layout holds layout only (display, flex*, justifyContent, alignItems, alignSelf, alignContent, gap, rowGap, columnGap, padding*, margin*, width, height, min and max sizes, aspectRatio, overflow, direction); colour, border, shadow, font, opacity, transform, position and zIndex belong to a palette element`);
        continue;
      }
      if (name === 'display' && !(v.type === 'Literal' && (v.value === 'flex' || v.value === 'none'))) at(p, 'the key display must have the value "flex" or "none" in the stylesheet of a block, a screen or a layout');
    }
  };
  // Every object literal in the file is a style object wherever it stands (wrapped in a call, an array, a conditional,
  // a function's return), like the value rule, so no shape hides a key from this rule. Parents come first, so the
  // outermost literal is judged and its nested ones are reached through judgeObject or marked seen.
  walk(ast, (node) => { if (node.type === 'ObjectExpression' && !seen.has(node)) judgeObject(node); });
  return findings.sort((a, b) => a.line - b.line);
}

// ---------------------------------------------------------------------------
// ESLint rules
// ---------------------------------------------------------------------------

// One import resolver per project root, so the tsconfig is read once per ESLint run and not once per file.
const resolvers = new Map();
function resolverFor(root) {
  if (!resolvers.has(root)) {
    const cfg = linkage.loadConfig(root);
    resolvers.set(root, linkage.makeResolver(root, linkage.loadTsconfig(root, cfg)));
  }
  return resolvers.get(root);
}

const reportAt = (context, f) => context.report({ loc: { start: { line: f.line, column: 0 }, end: { line: f.line, column: 1 } }, message: f.message });

const rules = {
  'screen-markup': {
    meta: {
      type: 'problem',
      docs: { description: 'a screen component renders layout containers, palette components and other screens, and no text' },
      schema: [{ type: 'object', properties: { root: { type: 'string' }, screenFolders: { type: 'array', items: { type: 'string' } }, components: { type: 'array', items: { type: 'string' } } }, required: ['root', 'screenFolders', 'components'], additionalProperties: false }],
    },
    create(context) {
      const o = context.options[0];
      return {
        Program(ast) {
          const file = path.relative(o.root, context.filename).split(path.sep).join('/');
          for (const f of markupFindings(ast, { file, screenFolders: o.screenFolders, components: o.components, resolve: resolverFor(o.root) })) reportAt(context, f);
        },
      };
    },
  },
  'screen-style-props': {
    meta: { type: 'problem', docs: { description: 'the stylesheet of a block, a screen or a layout holds layout properties only' }, schema: [] },
    create(context) {
      return { Program(ast) { for (const f of stylePropFindings(ast)) reportAt(context, f); } };
    },
  },
};

module.exports = { rules, markupFindings, stylePropFindings, CONTAINERS, isLayoutKey };

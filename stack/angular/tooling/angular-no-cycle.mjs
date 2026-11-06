// Cycle check of stack/angular (invariants.md#layers, #feature-entry and #linter; fact UI-ANG-29): features may not
// form an import cycle among themselves, and neither may the groups of the palette. eslint-plugin-boundaries judges
// one import at a time and cannot see a cycle, so this rule builds the graph itself. Shipped beside
// eslint.boundaries.mjs, which registers it as `angular-boundaries/no-cycle` with the directories of `ui` and
// `features`.
//
// A node is a direct subfolder of the features directory (a feature) or of the ui directory (a palette group). An
// edge is any import (static, re-export, side-effect, `require()`, dynamic or `import('x').T`, type-only or not) from
// a file of one node that reaches a file of another node. A deep path counts as an edge too, so a cycle is reported
// even while the deep import is itself refused. An import of a node by its own member is no edge, and a one-way
// import between two nodes is no cycle. A file sitting directly in the features or ui directory (a barrel) is no
// node, so the walk goes through it: a cycle that runs through a barrel is found.
//
// Specifiers are resolved as the linkage of stack/ui resolves them (UI-LNK-17, UI-LNK-19, UI-LNK-22, UI-LNK-20): a
// relative specifier by path, any other through the `baseUrl` and `paths` of the tsconfig (`tsconfig.json`
// at the working directory, with its relative `extends` chain). A package specifier no mapping resolves is no edge.
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

// The tsconfig reader and the resolver are the ones of the stack/ui linkage, vendored beside this layer
// (.claude/stack/ui/tooling), so that one mapping rule serves both.
const { loadTsconfig, makeResolver } = createRequire(import.meta.url)('../../ui/tooling/ui-linkage.cjs');

const SOURCE_FILE = /\.tsx?$/;
const CACHE_MS = 3000;
const caches = new Map();

// Removes comments and replaces every string literal by a numbered placeholder `"§n"`, so that text which only looks
// like an import (inside a comment or a string) is never matched. Returns the code and the literals.
function maskedCode(text) {
  const literals = [];
  let code = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
      code += ' ';
    } else if (c === '"' || c === "'" || c === '`') {
      let j = i + 1;
      while (j < text.length && text[j] !== c && (c === '`' || text[j] !== '\n')) j += text[j] === '\\' ? 2 : 1;
      const body = text.slice(i + 1, j);
      // A template with a substitution is no fixed specifier.
      literals.push(c === '`' && body.includes('${') ? null : body);
      code += `"§${literals.length - 1}"`;
      i = j + 1;
    } else {
      code += c;
      i++;
    }
  }
  return { code, literals };
}

const FROM_RE = /\b(?:import|export)\b[^;"]*?(?<![\w$.])from\s*"§(\d+)"/g;
const SIDE_EFFECT_RE = /(?<![\w$.])import\s*"§(\d+)"/g;
const CALL_RE = /(?<![\w$.])(?:require|import)\s*\(\s*"§(\d+)"\s*\)/g;

function specifiersOf(text) {
  const { code, literals } = maskedCode(text);
  const out = new Set();
  for (const re of [FROM_RE, SIDE_EFFECT_RE, CALL_RE]) {
    for (const m of code.matchAll(re)) {
      const spec = literals[Number(m[1])];
      if (spec !== null && spec !== undefined) out.add(spec);
    }
  }
  return [...out];
}

function* sourceFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(full);
    else if (SOURCE_FILE.test(entry.name)) yield full;
  }
}

const posix = (p) => p.split(path.sep).join('/');

// One walker per (working directory, node root): it knows the nodes, resolves specifiers and lists the
// nodes a file reaches. `rootRel` is the node root relative to the working directory, with forward slashes.
function walkerOf(cwd, rootRel) {
  const key = `${cwd}\n${rootRel}`;
  const cached = caches.get(key);
  if (cached !== undefined && Date.now() - cached.at < CACHE_MS) return cached.walker;
  const resolve = makeResolver(cwd, loadTsconfig(cwd, { tsconfig: null }));
  const rootAbs = path.join(cwd, ...rootRel.split('/'));

  // The node of a root-relative file: its name, 'barrel' for a file next to the nodes, null outside the root.
  const nodeOf = (fileRel) => {
    if (!fileRel.startsWith(`${rootRel}/`)) return null;
    const parts = fileRel.slice(rootRel.length + 1).split('/');
    return parts.length === 1 ? 'barrel' : parts[0];
  };

  // The nodes other than `own` that `fileRel` (with source `text`) reaches, directly or through barrels.
  const edgesOf = (fileRel, text, own) => {
    const edges = new Set();
    const seen = new Set([fileRel]);
    const follow = (from, source) => {
      for (const spec of specifiersOf(source)) {
        const target = resolve(from, spec);
        if (target === null) continue;
        const node = nodeOf(target);
        if (node === 'barrel') {
          if (seen.has(target)) continue;
          seen.add(target);
          follow(target, readFileSync(path.join(cwd, ...target.split('/')), 'utf8'));
        } else if (node !== null && node !== own) {
          edges.add(node);
        }
      }
    };
    follow(fileRel, text);
    return edges;
  };

  const graph = new Map();
  for (const entry of readdirSync(rootAbs, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const edges = new Set();
    for (const file of sourceFiles(path.join(rootAbs, entry.name))) {
      const rel = posix(path.relative(cwd, file));
      for (const target of edgesOf(rel, readFileSync(file, 'utf8'), entry.name)) edges.add(target);
    }
    graph.set(entry.name, edges);
  }
  const walker = { graph, nodeOf, edgesOf };
  caches.set(key, { at: Date.now(), walker });
  return walker;
}

// The shortest path from `from` to `goal` along the edges (both ends included), or null. Neighbours are visited in
// name order so the reported cycle is the same on every run.
function pathBetween(graph, from, goal) {
  const parent = new Map([[from, null]]);
  const queue = [from];
  while (queue.length > 0) {
    const node = queue.shift();
    for (const next of [...(graph.get(node) ?? [])].sort()) {
      if (parent.has(next)) continue;
      parent.set(next, node);
      if (next === goal) {
        const chain = [];
        for (let at = goal; at !== null; at = parent.get(at)) chain.unshift(at);
        return chain;
      }
      queue.push(next);
    }
  }
  return null;
}

const KINDS = [
  { option: 'features', messageId: 'featureCycle' },
  { option: 'ui', messageId: 'paletteCycle' },
];

export default {
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { ui: { type: 'string' }, features: { type: 'string' } },
        additionalProperties: false,
      },
    ],
    messages: {
      featureCycle: '[angular-boundaries/feature-cycle] features import each other in a cycle: {{cycle}}.',
      paletteCycle: '[angular-boundaries/palette-cycle] palette groups import each other in a cycle: {{cycle}}.',
    },
  },
  create(context) {
    const cwd = path.resolve(context.cwd);
    const fileRel = posix(path.relative(cwd, path.resolve(context.filename)));
    const options = context.options[0] ?? {};
    for (const { option, messageId } of KINDS) {
      if (options[option] === undefined) continue;
      const rootRel = options[option].replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
      // Only a file inside a node folder is checked; a barrel next to the nodes is not a member of any.
      if (!fileRel.startsWith(`${rootRel}/`) || fileRel.slice(rootRel.length + 1).split('/').length < 2) continue;
      const own = fileRel.slice(rootRel.length + 1).split('/')[0];
      return {
        Program(node) {
          const walker = walkerOf(cwd, rootRel);
          // The file under lint may differ from disk (an editor buffer): its own edges come from its text.
          for (const target of [...walker.edgesOf(fileRel, context.sourceCode.text, own)].sort()) {
            const back = pathBetween(walker.graph, target, own);
            if (back === null) continue;
            context.report({
              node,
              loc: { line: 1, column: 0 },
              messageId,
              data: { cycle: [own, ...back].join(' -> ') },
            });
          }
        },
      };
    }
    return {};
  },
};

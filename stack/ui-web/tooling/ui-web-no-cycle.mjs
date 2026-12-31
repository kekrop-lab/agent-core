// ui-web-no-cycle.mjs — the cycle rule of the boundaries configs of the web framework layers (`stack/angular`,
// `stack/react`): features may not form an import cycle among themselves, and neither may the groups of the palette.
// eslint-plugin-boundaries judges one import at a time and cannot see a cycle, so this rule builds the graph itself. A
// layer makes its own rule of it with noCycleRule() and registers it with the directories of `ui` and `features`.
//
// A node is a direct subfolder of the features directory (a feature) or a palette group: a direct subfolder of
// `ui/base` or of `ui/blocks` (named `base/<group>` or `blocks/<domain>`, so a base group and a domain of the same name
// are two nodes). An edge is any import (static, re-export, side-effect, `require()`, dynamic or `import('x').T`, type-only or not) from
// a file of one node that reaches a file of another node. A deep path counts as an edge too, so a cycle is reported
// even while the deep import is itself refused. An import of a node by its own member is no edge, and a one-way
// import between two nodes is no cycle. A file sitting directly in the features directory, or in the ui directory
// outside every group (a barrel), is no node, so the walk goes through it: a cycle that runs through a barrel is found.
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
// The application root of `.claude/project-layout.json` (UI-ROOT-8): the directories of the options and the tsconfig lie below it.
const { appRootOf } = createRequire(import.meta.url)('../../ui/tooling/ui-root.cjs');

const CACHE_MS = 3000;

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

// The keyword and the `from` with no quote or semicolon between them, read in one pass, so that a text of many keywords is read once.
const FROM_SCAN_RE = /\b(?:import|export)\b|[;"]|(?<![\w$.])from\s*"§(\d+)"/g;
const SIDE_EFFECT_RE = /(?<![\w$.])import\s*"§(\d+)"/g;
const CALL_RE = /(?<![\w$.])(?:require|import)\s*\(\s*"§(\d+)"\s*\)/g;
// The name of an import or export may be a string (ES2022), in the braces and after `* as`. The scan above stops at its quote, so these two
// read the statement by its grammar. A default binding is read only behind white space, so that no run of text is read from two keywords.
const BRACES_FROM_RE = /\b(?:import|export)\b\s*(?:type\b\s*)?(?:(?<=\s)[^\s{},;"*=()]+\s*,\s*)?\{(?:"§\d+"|[^{};"])*\}\s*from\s*"§(\d+)"/g;
const STAR_FROM_RE = /\b(?:import|export)\b\s*(?:type\b\s*)?\*\s*as\s*"§\d+"\s*from\s*"§(\d+)"/g;

export function specifiersOf(text) {
  const { code, literals } = maskedCode(text);
  const out = new Set();
  const add = (number) => {
    const spec = literals[Number(number)];
    if (spec !== null && spec !== undefined) out.add(spec);
  };
  let open = false;
  for (const m of code.matchAll(FROM_SCAN_RE)) {
    if (m[1] === undefined) open = m[0].length > 1;
    else {
      if (open) add(m[1]);
      open = false;
    }
  }
  for (const re of [SIDE_EFFECT_RE, CALL_RE, BRACES_FROM_RE, STAR_FROM_RE]) {
    for (const m of code.matchAll(re)) add(m[1]);
  }
  return [...out];
}

function* sourceFiles(dir, sourceFile) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sourceFiles(full, sourceFile);
    else if (sourceFile.test(entry.name)) yield full;
  }
}

const posix = (p) => p.split(path.sep).join('/');

// The node of the parts of a path below the root: 'barrel' when it is no member of a node.
function nodeOfParts(grouped, parts) {
  if (!grouped) return parts.length === 1 ? 'barrel' : parts[0];
  return parts.length >= 3 && (parts[0] === 'base' || parts[0] === 'blocks') ? `${parts[0]}/${parts[1]}` : 'barrel';
}

// One walker per (working directory, node root): it knows the nodes, resolves specifiers and lists the
// nodes a file reaches. `rootRel` is the node root relative to the working directory, with forward slashes.
function walkerOf({ caches, sourceFile, specifiers }, cwd, rootRel, grouped) {
  const key = `${cwd}\n${rootRel}\n${grouped}`;
  const cached = caches.get(key);
  if (cached !== undefined && Date.now() - cached.at < CACHE_MS) return cached.walker;
  const resolve = makeResolver(cwd, loadTsconfig(cwd, { tsconfig: null }));
  const rootAbs = path.join(cwd, ...rootRel.split('/'));

  // The node of a root-relative file: its name, 'barrel' for a file next to the nodes, null outside the root. In the
  // grouped root (ui) a node is `base/<group>` or `blocks/<domain>`; any other file below the root is a barrel.
  const nodeOf = (fileRel) => {
    if (!fileRel.startsWith(`${rootRel}/`)) return null;
    return nodeOfParts(grouped, fileRel.slice(rootRel.length + 1).split('/'));
  };

  // The nodes other than `own` that `fileRel` (with source `text`) reaches, directly or through barrels.
  const edgesOf = (fileRel, text, own) => {
    const edges = new Set();
    const seen = new Set([fileRel]);
    const follow = (from, source) => {
      for (const spec of specifiers(from, source)) {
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
  // The folders that hold the nodes: the root itself, or `base` and `blocks` below it (either may be absent).
  const holders = grouped ? ['base', 'blocks'].map((d) => [d, path.join(rootAbs, d)]) : [['', rootAbs]];
  for (const [prefix, holderAbs] of holders) {
    let entries;
    try {
      entries = readdirSync(holderAbs, { withFileTypes: true });
    } catch (error) {
      if (grouped && error.code === 'ENOENT') continue;
      throw error;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const name = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      const edges = new Set();
      for (const file of sourceFiles(path.join(holderAbs, entry.name), sourceFile)) {
        const rel = posix(path.relative(cwd, file));
        for (const target of edgesOf(rel, readFileSync(file, 'utf8'), name)) edges.add(target);
      }
      graph.set(name, edges);
    }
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
  { option: 'features', messageId: 'featureCycle', grouped: false },
  { option: 'ui', messageId: 'paletteCycle', grouped: true },
];

// The rule of one layer: `prefix` names it in the messages, `sourceFile` matches the files of a node that are read, and
// `specifiers(fileRel, text)` gives the module specifiers of one file (specifiersOf() by default).
export function noCycleRule({ prefix, sourceFile, specifiers = (from, text) => specifiersOf(text) }) {
  const graphs = { caches: new Map(), sourceFile, specifiers };
  return {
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
        featureCycle: `[${prefix}/feature-cycle] features import each other in a cycle: {{cycle}}.`,
        paletteCycle: `[${prefix}/palette-cycle] palette groups import each other in a cycle: {{cycle}}.`,
      },
    },
    create(context) {
      // Without a layout file the application root is the directory ESLint runs in, as it was.
      const cwd = appRootOf(path.resolve(context.cwd));
      const fileRel = posix(path.relative(cwd, path.resolve(context.filename)));
      const options = context.options[0] ?? {};
      for (const { option, messageId, grouped } of KINDS) {
        if (options[option] === undefined) continue;
        const rootRel = options[option].replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
        // Only a file inside a node folder is checked; a barrel next to the nodes is not a member of any.
        if (!fileRel.startsWith(`${rootRel}/`)) continue;
        const own = nodeOfParts(grouped, fileRel.slice(rootRel.length + 1).split('/'));
        if (own === 'barrel') continue;
        return {
          Program(node) {
            const walker = walkerOf(graphs, cwd, rootRel, grouped);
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
}

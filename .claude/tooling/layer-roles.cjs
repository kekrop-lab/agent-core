// VENDORED from agent-core@v2.67.0 — do not edit here; open a task in agent-core
/*
 * layer-roles — the one reader of the per-layer manifest `stack/<name>/layer.json` and the one place
 * that decides which roles a project has: the core roles plus the roles declared by its selected
 * layers (the VEN-ROLE facts). bootstrap.sh uses it to validate and install a selected layer's roles;
 * the size-budget and hook-wiring checks use it to enumerate roles, so none of them carries a list
 * of role names of its own.
 *
 * The manifest is one JSON object. This module owns only its `roles`, `kinds` and `projectFiles` keys (`kinds`,
 * Task #927, declares extra `kind::` values with their route, the VEN-KIND facts; `projectFiles`, Task #947, declares
 * the project-owned files under .claude/ the layer asks the consumer to create, the VEN-PFILE facts): every other top-level key
 * and every other key of a role or kind entry is ignored, and the file is only ever read, never rewritten,
 * so a later feature that adds keys to the same manifest keeps working (VEN-ROLE-4).
 *
 * `localChecks` (Task #1135, the VEN-LCHK facts) declares the layer's cheap local checks, `{ name, command }` entries that
 * tooling/layer-checks.sh runs. Its entries are validated like role entries: the same `name` rule, a duplicate name
 * refused, any other key of an entry ignored.
 *
 * The same reader owns the `requires` key (the VEN-LREQ facts): the layers a layer needs. Resolving a
 * selection into its effective set (auto-include, orphaning, unknown, cycle, malformed) lives here
 * too, so there is one parser of the manifest.
 *
 * A role entry may carry an optional `tools` object (the MCP-LROLE facts): the role's MCP tool set, declared by
 * reference to a core role (`like`) plus (`add`) and minus (`remove`) named tools. This module owns the
 * syntax check, the semantic check against the pinned tag's policy, and the resolution of the declared
 * write-tool list; the MCP server's policy.cjs applies the result (MCP-LROLE-4..6).
 *
 * Classified vendoring-engine, Task #922 — a library plus a small CLI that bootstrap.sh runs from the pinned
 * tag; it is not meant to be run by hand.
 *
 * CLI (bootstrap.sh, provision-identities.sh):
 *   node layer-roles.cjs roles --project <dir> [--only layer]
 *       Prints the role set of a consumer project, one name per line: the core roles, then the roles of
 *       the layers recorded in its `# layers:` line (MCP-LROLE-4, MCP-LROLE-12); `--only layer` omits the core roles.
 *   node layer-roles.cjs installed-roles --target <dir>
 *       Prints the layer role names the target's CURRENT (pre-sync) vendored manifests declare, so the
 *       `.mcp.json` entry and the pre-approval name of a deselected layer's role can be removed (MCP-LROLE-9).
 *   node layer-roles.cjs preflight --source <repo> --tag <tag> --layers <a,b,...>
 *       Validates every selected stack layer's manifest and the role-name collisions against the
 *       tag's tree, before bootstrap.sh writes anything. Prints one tab-separated line per file
 *       to install: `file<TAB><source path in the repo><TAB><destination under the target>`. Exit 1 with
 *       the reason on stderr when anything is invalid. For a role with a `hook` it also verifies that the
 *       layer's own `agent` file carries exactly the frontmatter `PreToolUse` entry of VEN-ROLE-20.
 *       The same run validates every layer's `kinds` block, kind-name collisions and kind routes (VEN-KIND-6/7), and
 *       every layer's `projectFiles` (shape, no vendored destination, no duplicate: VEN-PFILE-3..5).
 *   node layer-roles.cjs resolve --source <repo> --tag <tag> --layers <a,b,...> [--current <a,b,...>]
 *       Resolves the requested layers into the effective set (VEN-LREQ-3..9). Prints the effective
 *       set (comma-separated) on the first line, then one `auto<TAB><layer><TAB><required by>` line
 *       per auto-included layer. `--current` is the target's recorded `# layers:` set; pass it only
 *       for an explicit selection (it enables the orphaning refusal). Exit 1 with the reason on stderr.
 *   node layer-roles.cjs local-checks --project <dir>
 *       Prints the local checks of the selected layers of a consumer project in layer order, then declaration
 *       order, one `name<TAB>command` line each (tooling/layer-checks.sh runs them). Exit 1 with the reason on
 *       stderr, naming the file, when `.claude/instructions.yml` or a selected manifest is unreadable or invalid.
 *   node layer-roles.cjs seeded-agents-md --file <template>
 *       Prints the part of the AGENTS.md template that bootstrap.sh seeds into a consumer's .claude/AGENTS.md
 *       (SCR-3): the VENDORED header dropped, everything up to and including the first standalone `---` line
 *       dropped, then the blank lines right after it. The size budget measures exactly this text.
 *   node layer-roles.cjs installed-hooks --target <dir>
 *       Prints the vendored hook destinations the target's CURRENT (pre-sync) layer manifests
 *       declared, so a settings.json entry an earlier version wrote for one of them can be removed
 *       (VEN-ROLE-8, VEN-ROLE-10). An unreadable manifest is skipped: it cannot name a hook that
 *       was ever wired.
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// The core roles. The one list the runtime pieces that must not load the MCP policy read (the dispatch
// guard, the identity provisioning); policy.cjs builds its role set from it too, so no piece keeps a
// second copy. Order is the order of policy.cjs's matrix. A test pins it to the directories of core/skills/.
const CORE_ROLES = ['architect', 'coder', 'devops', 'tech-writer', 'reviewer', 'qa', 'runner'];

const NAME_RE = /^[a-z][a-z0-9-]*$/;
const REQUIRED_FIELDS = ['name', 'skill', 'agent', 'patterns'];
// The interpreter a wired hook is run with, by extension (the same two the other vendored hooks use).
const HOOK_INTERPRETERS = { '.cjs': 'node', '.js': 'node', '.mjs': 'node', '.sh': 'bash' };

// The matcher of a layer role's frontmatter hook: the file-writing tools (VEN-ROLE-8).
const HOOK_MATCHER = 'Write|Edit|MultiEdit|NotebookEdit';

const TOOLS_KEYS = ['like', 'add', 'remove'];

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// A layer-relative path: a non-empty string that stays inside the layer.
function checkRelPath(label, where, field, value) {
  if (typeof value !== 'string' || value === '') {
    throw new Error(`${label}: ${where} field "${field}" must be a non-empty string path relative to the layer root`);
  }
  const norm = path.posix.normalize(value);
  if (value.includes('\\') || value.endsWith('/') || path.posix.isAbsolute(value) || norm === '..' || norm.startsWith('../') || norm !== value) {
    throw new Error(`${label}: ${where} field "${field}" ("${value}") must be a normalized path relative to the layer root, inside the layer`);
  }
}

function parseManifestDoc(label, text) {
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new Error(`${label}: not valid JSON (${e.message})`);
  }
  if (!isPlainObject(doc)) throw new Error(`${label}: the top level must be a JSON object`);
  return doc;
}

function checkNameList(label, named, key, value) {
  if (!Array.isArray(value) || value.some((n) => typeof n !== 'string' || n === '')) {
    throw new Error(`${label}: ${named} field "tools.${key}" must be an array of non-empty tool-name strings`);
  }
  return value.slice();
}

/**
 * Validates the optional `tools` object of one role entry (the MCP-LROLE facts) and returns it normalized
 * (`{like, add, remove}`, absent keys as null / []), or null when the entry declares none.
 * The syntax is always checked. The names are checked against the policy only when `toolsCtx` is given:
 * a function returning `{ architectOnlyTools, matrix, registered }` (`matrix`: core role -> write-tool
 * names, the Architect absent; `registered`: null to skip, else a function returning the names of the
 * registered tool modules). It is a function so the policy is loaded only for a manifest that actually
 * declares tools.
 */
function validateTools(label, named, raw, toolsCtx) {
  if (raw === undefined) return null;
  const where = `${label}: ${named} field "tools"`;
  if (!isPlainObject(raw)) throw new Error(`${where} must be an object with the optional keys ${TOOLS_KEYS.join(', ')}`);
  for (const k of Object.keys(raw)) {
    if (!TOOLS_KEYS.includes(k)) throw new Error(`${where} has the unknown key "${k}" (allowed: ${TOOLS_KEYS.join(', ')})`);
  }
  if (raw.like !== undefined && (typeof raw.like !== 'string' || raw.like === '')) {
    throw new Error(`${where} key "like" must be the name of a core role (a string)`);
  }
  const tools = {
    like: raw.like === undefined ? null : raw.like,
    add: raw.add === undefined ? [] : checkNameList(label, named, 'add', raw.add),
    remove: raw.remove === undefined ? [] : checkNameList(label, named, 'remove', raw.remove),
  };
  if (!toolsCtx) return tools;
  const ctx = toolsCtx();
  if (tools.like !== null && !Object.prototype.hasOwnProperty.call(ctx.matrix, tools.like)) {
    // A layer role is never a base (MCP-LROLE-3), and the Architect holds every tool, so it is no base either.
    throw new Error(`${where} key "like" ("${tools.like}") must name a core role other than the Architect (one of ${Object.keys(ctx.matrix).join(', ')})`);
  }
  const registered = ctx.registered ? ctx.registered() : null;
  const base = tools.like === null ? [] : ctx.matrix[tools.like];
  for (const key of ['add', 'remove']) {
    for (const n of tools[key]) {
      if (registered && !registered.includes(n)) {
        throw new Error(`${where} key "${key}" names "${n}", which no registered tool module carries`);
      }
      if (key === 'add' && ctx.architectOnlyTools.includes(n)) {
        throw new Error(`${where} key "add" names "${n}", a tool reserved to the Architect`);
      }
      if (key === 'remove' && !base.includes(n)) {
        throw new Error(`${where} key "remove" names "${n}", which is not a write tool of the base role${tools.like === null ? ' (no "like" is given)' : ` "${tools.like}"`}`);
      }
    }
  }
  return tools;
}

/**
 * The write tools a layer role holds, in order: those of its base role, then the added ones, minus the removed
 * ones (MCP-LROLE-2). The read tools every role holds are not listed. `matrix` is as in validateTools.
 */
function declaredWriteTools(tools, matrix, readTools) {
  const out = tools && tools.like !== null ? matrix[tools.like].slice() : [];
  if (!tools) return out;
  for (const n of tools.add) if (!out.includes(n) && !readTools.includes(n)) out.push(n);
  return out.filter((n) => !tools.remove.includes(n));
}

/**
 * The command a layer role's frontmatter hook runs (VEN-ROLE-19): the interpreter its extension selects and
 * the double-quoted vendored hook path rooted at $CLAUDE_PROJECT_DIR. `entry` is a validated role entry.
 */
function hookCommand(entry) {
  return `${entry.hookInterpreter} "$CLAUDE_PROJECT_DIR/${entry.dest.hook}"`;
}

// A YAML scalar as written in the frontmatter: single- or double-quoted, or plain.
function yamlScalar(raw) {
  const v = raw.trim();
  if (v.length >= 2 && v[0] === "'" && v[v.length - 1] === "'") return v.slice(1, -1).replace(/''/g, "'");
  if (v.length >= 2 && v[0] === '"' && v[v.length - 1] === '"') return v.slice(1, -1).replace(/\\(["\\])/g, '$1');
  return v;
}

/**
 * The `hooks.PreToolUse` entries of an agent definition's YAML frontmatter, each as
 * `{ matcher, commands }`. Block-style YAML only (what the hook documentation shows); a flow-style
 * `PreToolUse: [...]` throws, so an entry this reader cannot see is never taken for absent.
 * No frontmatter, no `hooks` key or no `PreToolUse` key: an empty list.
 */
function frontmatterPreToolUse(text) {
  const all = text.replace(/\r/g, '').split('\n');
  if (all[0] !== '---') return [];
  const end = all.indexOf('---', 1);
  if (end < 0) return [];
  const lines = all.slice(1, end).filter((l) => l.trim() !== '' && !/^\s*#/.test(l));
  const indentOf = (l) => /^ */.exec(l)[0].length;
  // The block under a key: the lines indented deeper than the key line.
  const blockOf = (arr, from, keyIndent) => {
    const out = [];
    for (let i = from + 1; i < arr.length && indentOf(arr[i]) > keyIndent; i++) out.push(arr[i]);
    return out;
  };
  // What follows `key:` on a line, a trailing YAML comment dropped; null when the line is not that key. A block
  // key has nothing left; anything else is a flow or scalar value, which this reader does not follow.
  const valueOf = (l, key) => {
    const m = new RegExp(`^\\s*${key}:(.*)$`).exec(l);
    return m ? m[1].replace(/(^|\s)#.*$/, '').trim() : null;
  };
  const hooksAt = lines.findIndex((l) => /^hooks:/.test(l));
  if (hooksAt < 0) return [];
  if (valueOf(lines[hooksAt], 'hooks') !== '') throw new Error('the frontmatter "hooks" value must be a block-style mapping');
  const hooksBlock = blockOf(lines, hooksAt, 0);
  const preAt = hooksBlock.findIndex((l) => valueOf(l, 'PreToolUse') !== null);
  if (preAt < 0) return [];
  if (valueOf(hooksBlock[preAt], 'PreToolUse') !== '') {
    throw new Error('the frontmatter "PreToolUse" value must be a block-style list');
  }
  const pre = blockOf(hooksBlock, preAt, indentOf(hooksBlock[preAt]));
  const itemIndent = pre.length ? indentOf(pre[0]) : 0;
  const items = [];
  for (const l of pre) {
    if (indentOf(l) === itemIndent && /^\s*-(\s|$)/.test(l)) items.push({ matcher: null, commands: [] });
    const item = items[items.length - 1];
    if (!item) throw new Error('the frontmatter "PreToolUse" list must be written as "- " items');
    const m = /^\s*(?:-\s+)?(matcher|command):\s*(.*)$/.exec(l);
    if (!m) continue;
    if (m[1] === 'command') item.commands.push(yamlScalar(m[2]));
    else if (item.matcher === null) item.matcher = yamlScalar(m[2]);
  }
  return items;
}

/**
 * Verifies that an agent definition's frontmatter wires a role's hook as VEN-ROLE-8 and VEN-ROLE-20 require:
 * exactly one `PreToolUse` entry, with the matcher of the file-writing tools and the one command of
 * VEN-ROLE-19. Throws an Error naming the layer, the entry and the `agent` path; returns nothing.
 */
function checkHookWiring(layer, entry, agentText) {
  const where = `${layer}/layer.json: role entry "${entry.name}" field "agent" (${entry.agent})`;
  const want = hookCommand(entry);
  const how = `the frontmatter must carry exactly one hooks.PreToolUse entry with matcher ${HOOK_MATCHER} and command ${want}`;
  let items;
  try {
    items = frontmatterPreToolUse(agentText);
  } catch (e) {
    throw new Error(`${where}: ${e.message}; ${how}`);
  }
  if (items.length === 0) throw new Error(`${where} has no hooks.PreToolUse entry for its "hook"; ${how}`);
  const commands = [].concat(...items.map((i) => i.commands));
  if (items.length > 1 || commands.length > 1) {
    throw new Error(`${where} has ${items.length} hooks.PreToolUse entries with ${commands.length} command(s); ${how}`);
  }
  if (items[0].matcher !== HOOK_MATCHER || commands[0] !== want) {
    throw new Error(`${where} wires matcher ${JSON.stringify(items[0].matcher)} and command ${JSON.stringify(commands[0])}, which is not what its "hook" requires; ${how}`);
  }
}

/**
 * Parses and validates one layer manifest. `layer` is the layer path as selected (`stack/ui`);
 * `exists(relPath)` answers whether a layer-relative file exists (pass null to skip the existence
 * check, for a consumer-side read where the files already sit at their destinations). `toolsCtx` is as in
 * validateTools (null: the `tools` syntax only).
 * Returns the role entries with their source paths and install destinations; throws an Error that
 * names the layer, the entry and the offending field or path.
 */
function validateManifest(layer, text, exists, toolsCtx) {
  const label = `${layer}/layer.json`;
  const doc = parseManifestDoc(label, text);
  if (doc.roles === undefined) return [];
  if (!Array.isArray(doc.roles)) throw new Error(`${label}: "roles" must be an array of role entries`);

  const entries = [];
  const fileOwner = new Map();
  doc.roles.forEach((raw, i) => {
    const where = `role entry #${i + 1}`;
    if (!isPlainObject(raw)) throw new Error(`${label}: ${where} must be a JSON object`);
    for (const f of REQUIRED_FIELDS) {
      if (raw[f] === undefined) throw new Error(`${label}: ${where} lacks the required field "${f}"`);
    }
    if (typeof raw.name !== 'string' || !NAME_RE.test(raw.name)) {
      throw new Error(`${label}: ${where} field "name" (${JSON.stringify(raw.name)}) must match ${NAME_RE}`);
    }
    const named = `role entry "${raw.name}"`;
    const fields = ['skill', 'agent', 'patterns'].concat(raw.hook === undefined ? [] : ['hook']);
    for (const f of fields) {
      checkRelPath(label, named, f, raw[f]);
      if (exists && !exists(raw[f])) {
        throw new Error(`${label}: ${named} field "${f}" names ${layer}/${raw[f]}, which does not exist in the layer`);
      }
      // One file has one destination; the same file under two fields or two roles has no sane meaning.
      if (fileOwner.has(raw[f])) {
        throw new Error(`${label}: ${named} field "${f}" names ${raw[f]}, which is already named by ${fileOwner.get(raw[f])}`);
      }
      fileOwner.set(raw[f], `${named} field "${f}"`);
    }
    let hookInterpreter = null;
    if (raw.hook !== undefined) {
      hookInterpreter = HOOK_INTERPRETERS[path.posix.extname(raw.hook)];
      if (!hookInterpreter) {
        throw new Error(`${label}: ${named} field "hook" ("${raw.hook}") must end in one of ${Object.keys(HOOK_INTERPRETERS).join(', ')}`);
      }
    }
    const tools = validateTools(label, named, raw.tools, toolsCtx);
    entries.push({
      layer,
      name: raw.name,
      tools,
      skill: raw.skill,
      agent: raw.agent,
      patterns: raw.patterns,
      hook: raw.hook === undefined ? null : raw.hook,
      hookInterpreter,
      // Destinations under the consumer's .claude/ — where a core role's files land. The hook keeps
      // its layer path (it is an ordinary layer file).
      dest: {
        skill: `.claude/skills/${raw.name}/SKILL.md`,
        agent: `.claude/agents/${raw.name}.md`,
        patterns: `.claude/templates/project_patterns/${raw.name}.md`,
        hook: raw.hook === undefined ? null : `.claude/${layer}/${raw.hook}`,
      },
    });
  });
  return entries;
}

/**
 * Refuses a role name already taken: by a core role, by another entry of the same layer or by
 * another selected layer. `coreRoles` is an iterable of names; `perLayer` is [{ layer, entries }].
 */
function checkCollisions(coreRoles, perLayer) {
  const owner = new Map();
  for (const r of coreRoles) owner.set(r, 'core');
  for (const { layer, entries } of perLayer) {
    for (const e of entries) {
      if (owner.has(e.name)) {
        const other = owner.get(e.name);
        throw new Error(
          `role name "${e.name}" declared by ${layer}/layer.json collides with ` +
            (other === 'core' ? 'the core role of the same name' : `the role declared by ${other}`),
        );
      }
      owner.set(e.name, `${layer}/layer.json`);
    }
  }
}

// Role names under core/skills/ of a source tree — the core roles come from core/ alone.
function coreRolesOfTree(root) {
  const dir = path.join(root, 'core', 'skills');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory()).sort();
}

/**
 * Roles of this repository's SOURCE tree: every layer directory with a manifest counts as selected
 * (VEN-ROLE-14). Returns the validated entries; the existence check runs against the layer tree.
 * `toolsCtx` is as in validateTools.
 */
function rolesOfSourceTree(root, toolsCtx) {
  const stackDir = path.join(root, 'stack');
  const perLayer = [];
  if (fs.existsSync(stackDir)) {
    for (const name of fs.readdirSync(stackDir).sort()) {
      const manifest = path.join(stackDir, name, 'layer.json');
      if (!fs.existsSync(manifest)) continue;
      const layer = `stack/${name}`;
      const entries = validateManifest(layer, fs.readFileSync(manifest, 'utf8'), (rel) => {
        const f = path.join(stackDir, name, rel);
        return fs.existsSync(f) && fs.statSync(f).isFile();
      }, toolsCtx);
      perLayer.push({ layer, entries });
    }
  }
  checkCollisions(coreRolesOfTree(root), perLayer);
  return perLayer.reduce((all, p) => all.concat(p.entries), []);
}

// The `# layers:` line of a consumer's .claude/instructions.yml, as a list ([] when absent).
function selectedLayersOfConsumer(projectDir) {
  const f = path.join(projectDir, '.claude', 'instructions.yml');
  if (!fs.existsSync(f)) return [];
  const m = /^#\s*layers:\s*(.*)$/m.exec(fs.readFileSync(f, 'utf8').replace(/\r/g, ''));
  return m ? m[1].split(',').map((s) => s.trim()).filter(Boolean) : [];
}

/**
 * Roles of a CONSUMER: the layers recorded in its `# layers:` line (VEN-ROLE-14), read from the
 * vendored `.claude/stack/<layer>/layer.json`. A layer that is not recorded is never read.
 * `toolsCtx` is as in validateTools.
 */
function rolesOfConsumer(projectDir, toolsCtx) {
  const out = [];
  for (const layer of selectedLayersOfConsumer(projectDir)) {
    if (!layer.startsWith('stack/')) continue;
    const manifest = path.join(projectDir, '.claude', layer, 'layer.json');
    if (!fs.existsSync(manifest)) continue;
    out.push(...validateManifest(layer, fs.readFileSync(manifest, 'utf8'), null, toolsCtx));
  }
  return out;
}

/**
 * The layer role entries a runtime piece sees from where it lives (MCP-LROLE-4): `base` is the directory two
 * levels above it (`.claude/` for a vendored copy, the repository root for the source tree). A base holding an
 * `instructions.yml` is a consumer's `.claude/`: the layers recorded in its `# layers:` line count. Otherwise
 * every layer of `<base>/stack/` with a manifest counts, as in a check of the source tree. Throws, naming the
 * layer and its manifest, when a manifest is unreadable or invalid, or a role name is taken by a core role,
 * another entry or another layer.
 */
function rolesAt(base, toolsCtx) {
  if (!fs.existsSync(path.join(base, 'stack'))) return [];
  if (fs.existsSync(path.join(base, 'instructions.yml'))) {
    const entries = rolesOfConsumer(path.dirname(base), toolsCtx);
    const perLayer = [];
    for (const e of entries) {
      let p = perLayer.find((x) => x.layer === e.layer);
      if (!p) perLayer.push((p = { layer: e.layer, entries: [] }));
      p.entries.push(e);
    }
    checkCollisions(CORE_ROLES, perLayer);
    return entries;
  }
  return rolesOfSourceTree(base, toolsCtx);
}

/** The role set seen from `base` (see rolesAt): the core roles, then the layer roles in manifest order. */
function roleNamesAt(base) {
  return CORE_ROLES.concat(rolesAt(base).map((e) => e.name));
}

// A required layer is spelled like a --layers entry: stack/<name>, one directory level (VEN-LREQ-2).
const LAYER_RE = /^stack\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * The `requires` of one manifest as a de-duplicated list of strings ([] when the key is absent).
 * Throws on a key that is not an array of strings (VEN-LREQ-7); the shape of a name is checked by the
 * resolver, which also knows whether the layer exists.
 */
function parseRequires(layer, text) {
  const label = `${layer}/layer.json`;
  const doc = parseManifestDoc(label, text);
  if (doc.requires === undefined) return [];
  if (!Array.isArray(doc.requires) || doc.requires.some((r) => typeof r !== 'string')) {
    throw new Error(`${label}: "requires" must be an array of layer names (strings)`);
  }
  return Array.from(new Set(doc.requires));
}

/**
 * Resolves a requested layer list into the effective set (VEN-LREQ-3..8).
 *   requested   layers in order (the implicit core,tooling already first)
 *   current     the target's recorded layers when the selection is explicit, else null
 *   readManifest(layer)  manifest text or null when the layer ships none
 *   layerExists(layer)   whether the layer is non-empty at the tag
 * Returns { effective: [...], auto: [{ layer, by }] }. Throws an Error naming the layers involved.
 */
function resolveLayers({ requested, current, readManifest, layerExists }) {
  const base = Array.from(new Set(requested.filter(Boolean)));
  const reqCache = new Map();
  const requiresOf = (layer) => {
    if (!layer.startsWith('stack/')) return [];
    if (!reqCache.has(layer)) {
      const text = readManifest(layer);
      const list = text === null ? [] : parseRequires(layer, text);
      for (const r of list) {
        if (!LAYER_RE.test(r) || !layerExists(r)) {
          throw new Error(
            `${layer}/layer.json requires "${r}", which is not a stack layer that exists at the tag (expected stack/<name>, non-empty)`,
          );
        }
      }
      reqCache.set(layer, list);
    }
    return reqCache.get(layer);
  };

  // Cycle check over everything reachable from the request, before anything else is decided.
  const state = new Map();
  const walk = (layer, trail) => {
    if (state.get(layer) === 'done') return;
    if (state.get(layer) === 'open') {
      const cycle = trail.slice(trail.indexOf(layer)).concat(layer);
      throw new Error(`layer requirements form a cycle: ${cycle.join(' -> ')}`);
    }
    state.set(layer, 'open');
    for (const r of requiresOf(layer)) walk(r, trail.concat(layer));
    state.set(layer, 'done');
  };
  for (const layer of base) walk(layer, []);

  // Discovery order: breadth-first from the requested layers (VEN-LREQ-5).
  const effective = base.slice();
  const auto = [];
  for (let i = 0; i < effective.length; i++) {
    for (const r of requiresOf(effective[i])) {
      if (!effective.includes(r)) {
        effective.push(r);
        auto.push({ layer: r, by: effective[i] });
      }
    }
  }

  // Orphaning: a layer vendored now, absent from an explicit selection, still required by a kept one.
  if (current) {
    const reach = (layer, seen) => {
      for (const r of requiresOf(layer)) {
        if (!seen.has(r)) {
          seen.add(r);
          reach(r, seen);
        }
      }
      return seen;
    };
    for (const dependent of base) {
      for (const r of reach(dependent, new Set())) {
        if (current.includes(r) && !base.includes(r)) {
          throw new Error(
            `the selection drops ${r} but keeps ${dependent}, which requires it (directly or through another layer): both must stay or both must go`,
          );
        }
      }
    }
  }
  return { effective, auto };
}

// ---------------------------------------------------------------------------
// Layer kinds (Task #927, the VEN-KIND facts)
// ---------------------------------------------------------------------------

const KIND_REQUIRED_FIELDS = ['name', 'follows', 'route'];

/**
 * Parses and validates the `kinds` block of one layer manifest (VEN-KIND-1/2/6). `coreKinds` is the
 * core declaration (the MCP policy module's KIND_VALUES), passed in so this file stays one
 * self-contained module that bootstrap.sh can run from the pinned tag. Returns
 * [{ layer, name, follows, route, description }] (`[]` for an absent or empty block); throws an Error
 * naming the layer, the entry and the offending field.
 */
function validateKinds(layer, text, coreKinds) {
  const label = `${layer}/layer.json`;
  const doc = parseManifestDoc(label, text);
  if (doc.kinds === undefined) return [];
  if (!Array.isArray(doc.kinds)) throw new Error(`${label}: "kinds" must be an array of kind entries`);
  return doc.kinds.map((raw, i) => {
    const where = `kind entry #${i + 1}`;
    if (!isPlainObject(raw)) throw new Error(`${label}: ${where} must be a JSON object`);
    for (const f of KIND_REQUIRED_FIELDS) {
      if (raw[f] === undefined) throw new Error(`${label}: ${where} lacks the required field "${f}"`);
    }
    if (typeof raw.name !== 'string' || !NAME_RE.test(raw.name)) {
      throw new Error(`${label}: ${where} field "name" (${JSON.stringify(raw.name)}) must match ${NAME_RE}`);
    }
    const named = `kind entry "${raw.name}"`;
    if (typeof raw.follows !== 'string' || !coreKinds.includes(raw.follows)) {
      throw new Error(`${label}: ${named} field "follows" (${JSON.stringify(raw.follows)}) must be one of the core kinds (${coreKinds.join(', ')})`);
    }
    if (!Array.isArray(raw.route) || raw.route.length === 0 || raw.route.some((r) => typeof r !== 'string' || !NAME_RE.test(r))) {
      throw new Error(`${label}: ${named} field "route" must be a non-empty array of role names`);
    }
    if (raw.description !== undefined && (typeof raw.description !== 'string' || raw.description === '')) {
      throw new Error(`${label}: ${named} field "description" must be a non-empty string when present`);
    }
    return {
      layer,
      name: raw.name,
      follows: raw.follows,
      route: raw.route.slice(),
      description: raw.description === undefined ? null : raw.description,
    };
  });
}

/**
 * Refuses a kind name already taken: by a core kind, by another entry of the same layer or by another
 * selected layer (VEN-KIND-7). `perLayer` is [{ layer, entries }].
 */
function checkKindCollisions(coreKinds, perLayer) {
  const owner = new Map();
  for (const k of coreKinds) owner.set(k, 'core');
  for (const { layer, entries } of perLayer) {
    for (const e of entries) {
      if (owner.has(e.name)) {
        const other = owner.get(e.name);
        throw new Error(
          `kind name "${e.name}" declared by ${layer}/layer.json collides with ` +
            (other === 'core' ? 'the core kind of the same name' : `the kind declared by ${other}`),
        );
      }
      owner.set(e.name, `${layer}/layer.json`);
    }
  }
}

/** Refuses a route element that is not a role of the project (VEN-KIND-3/6); `roleNames` is core plus selected layers. */
function checkKindRoutes(roleNames, perLayer) {
  const roles = new Set(roleNames);
  for (const { layer, entries } of perLayer) {
    for (const e of entries) {
      for (const r of e.route) {
        if (!roles.has(r)) {
          throw new Error(
            `${layer}/layer.json: kind entry "${e.name}" field "route" names "${r}", which is not a role of the project (core roles plus the roles of the selected layers)`,
          );
        }
      }
    }
  }
}

/**
 * The core kinds declared by the MCP policy module's source text (`const KIND_VALUES = [...]`, one line).
 * Read as text because bootstrap.sh runs this file alone, from the pinned tag, with no sibling module.
 */
function parseCoreKinds(text) {
  const m = /^const KIND_VALUES = \[([^\]]*)\];/m.exec(text);
  const kinds = m ? m[1].split(',').map((s) => s.trim().replace(/^'(.*)'$/, '$1')).filter(Boolean) : [];
  if (kinds.length === 0 || kinds.some((k) => !NAME_RE.test(k))) {
    throw new Error('cannot read the core kinds: tooling/mcp-gitlab/policy.cjs has no single-line "const KIND_VALUES = [...]" declaration');
  }
  return kinds;
}

function coreKindsAtTag(source, tag) {
  return parseCoreKinds(git(source, ['show', `${tag}:tooling/mcp-gitlab/policy.cjs`]));
}

/**
 * Kinds of a CONSUMER (or of this repository's own .claude/): the layers recorded in the `# layers:`
 * line, read from the vendored `.claude/stack/<layer>/layer.json` (VEN-KIND-8). A layer that is not
 * recorded is never read. A manifest that does not validate contributes no kind: bootstrap refused it
 * before install, so this only fails closed on a hand-damaged file (an undeclared kind is refused).
 */
function kindsOfConsumer(projectDir, coreKinds) {
  const out = [];
  for (const layer of selectedLayersOfConsumer(projectDir)) {
    if (!layer.startsWith('stack/')) continue;
    const manifest = path.join(projectDir, '.claude', layer, 'layer.json');
    if (!fs.existsSync(manifest)) continue;
    try {
      out.push(...validateKinds(layer, fs.readFileSync(manifest, 'utf8'), coreKinds));
    } catch (e) {
      // Fails closed: this layer contributes no kind.
    }
  }
  return out;
}

function git(source, args) {
  return execFileSync('git', ['-C', source].concat(args), { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

// Runs in a child process against the extracted tooling/ of a tag (argv[1]): prints the facts of its policy
// that the `tools` check needs, as one JSON object.
const POLICY_PROBE = `
const fs = require('fs');
const path = require('path');
const dir = process.argv[1];
const policy = require(path.join(dir, 'mcp-gitlab', 'policy.cjs'));
const toolsDir = path.join(dir, 'mcp-gitlab', 'tools');
const matrix = {};
for (const r of Object.keys(policy.ROLE_TOOL_MATRIX)) matrix[r] = Object.keys(policy.ROLE_TOOL_MATRIX[r].tools);
process.stdout.write(JSON.stringify({
  matrix,
  architectOnlyTools: policy.ARCHITECT_ONLY_TOOLS,
  readTools: policy.READ_TOOLS,
  registered: fs.readdirSync(toolsDir).filter((n) => n.endsWith('.cjs')).map((n) => require(path.join(toolsDir, n)).name),
}));
`;

/**
 * The policy of the pinned tag as the `toolsCtx` validateTools wants it. The tag's `tooling/` is extracted to a
 * scratch directory (the policy requires its sibling modules) and loaded from there, so the declared names are
 * checked against the tools of the tag being vendored, never against whatever this module sits next to. Returns
 * `{ provider, cleanup }`; nothing is extracted until the provider is first called.
 */
// Every child process of the tools check has a time limit (a hung tool module or a stuck tar must not hang the
// bootstrap before it has written anything) and a failure that names the step. LAYER_ROLES_STEP_TIMEOUT_MS
// overrides the 60 s default (the test of the error path sets it tiny).
function stepTimeoutMs() {
  const n = Number(process.env.LAYER_ROLES_STEP_TIMEOUT_MS);
  return Number.isInteger(n) && n > 0 ? n : 60000;
}
function step(name, fn) {
  try {
    return fn();
  } catch (e) {
    const why = e && e.code === 'ETIMEDOUT' ? `timed out after ${stepTimeoutMs()} ms` : String((e && e.stderr) || (e && e.message) || e).trim().split('\n').pop();
    throw new Error(`a "tools" declaration cannot be checked: ${name} failed (${why})`);
  }
}

function tagPolicyContext(source, tag) {
  let dir = null;
  let ctx = null;
  const provider = () => {
    if (ctx) return ctx;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'layer-roles-tag-'));
    const tar = step(`extracting tooling/ of tag ${tag}`, () =>
      execFileSync('git', ['-C', source, 'archive', '--format=tar', tag, 'tooling'], { maxBuffer: 256 * 1024 * 1024, timeout: stepTimeoutMs(), stdio: ['ignore', 'pipe', 'pipe'] }));
    // cwd rather than -C: a Windows drive letter in -C reads as a remote host to GNU tar.
    step('unpacking tooling/ with tar', () => execFileSync('tar', ['-x'], { cwd: dir, input: tar, timeout: stepTimeoutMs(), stdio: ['pipe', 'pipe', 'pipe'] }));
    // A child process, not a require: the tag's policy and its tool modules are loaded where they were
    // extracted, with their own module cache, and nothing of them stays loaded in this process.
    const facts = JSON.parse(step(`loading tooling/mcp-gitlab/policy.cjs of tag ${tag}`, () =>
      execFileSync(process.execPath, ['-e', POLICY_PROBE, path.join(dir, 'tooling')], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: stepTimeoutMs() })));
    const matrix = {};
    for (const r of CORE_ROLES) if (facts.matrix[r]) matrix[r] = facts.matrix[r];
    ctx = { matrix, architectOnlyTools: facts.architectOnlyTools, readTools: facts.readTools, registered: () => facts.registered };
    return ctx;
  };
  const cleanup = () => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  };
  return { provider, cleanup };
}

// ---------------------------------------------------------------------------------------------------------
// projectFiles (the VEN-PFILE facts): the project-owned files under .claude/ a layer asks the consumer to create.
// bootstrap.sh never writes them. The drift guard (tooling/instructions-drift.sh: plain sh + awk, no node) reads
// the same key from the vendored manifest and keeps its own copy of the VEN-PFILE-3 shape rule, so a change of
// the rule here is a change there too (tests/layer-project-files.test.sh pins the two together).
// ---------------------------------------------------------------------------------------------------------
const PROJECT_FILE_PREFIX = '.claude/';

/**
 * The `projectFiles` of one manifest as a list of paths ([] when the key is absent). Throws, naming the layer,
 * the key and the offending entry, on anything but an array of normalized forward-slash paths under .claude/
 * with no duplicate (VEN-PFILE-3, VEN-PFILE-4 second sentence).
 */
function validateProjectFiles(layer, text) {
  const label = `${layer}/layer.json`;
  const doc = parseManifestDoc(label, text);
  if (doc.projectFiles === undefined) return [];
  if (!Array.isArray(doc.projectFiles)) throw new Error(`${label}: "projectFiles" must be an array of paths under ${PROJECT_FILE_PREFIX}`);
  const seen = new Set();
  doc.projectFiles.forEach((v, i) => {
    const where = `${label}: "projectFiles" entry #${i + 1} (${JSON.stringify(v)})`;
    if (typeof v !== 'string' || v === '') throw new Error(`${where} must be a non-empty string`);
    // A control character (a newline decoded from an escape) cannot be a path the guard's line-based list holds.
    if (/[\u0000-\u001f]/.test(v)) throw new Error(`${where} must not contain a control character`);
    if (v.includes('\\')) throw new Error(`${where} must use "/" as its only separator`);
    if (!v.startsWith(PROJECT_FILE_PREFIX) || v.length === PROJECT_FILE_PREFIX.length) {
      throw new Error(`${where} must be a relative path that starts with ${PROJECT_FILE_PREFIX} and names a file under it (no absolute path, no other top-level directory)`);
    }
    // A segment test, not path.normalize: "." and ".." (a way out of .claude/) and an empty segment (a doubled or trailing "/").
    if (v.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')) {
      throw new Error(`${where} must be normalized: no ".", ".." or empty segment and no trailing "/"`);
    }
    if (seen.has(v)) throw new Error(`${where} is declared twice in the same manifest`);
    seen.add(v);
  });
  return doc.projectFiles.slice();
}

/**
 * Refuses a declared path that is the destination of a vendored file, or that two layers declare (VEN-PFILE-4).
 * `perLayer` is [{ layer, files }]; `vendoredDests` is an iterable of destination paths under the target.
 */
function checkProjectFileCollisions(perLayer, vendoredDests) {
  const vendored = new Set(vendoredDests);
  const owner = new Map();
  for (const { layer, files } of perLayer) {
    for (const f of files) {
      if (vendored.has(f)) {
        throw new Error(`${layer}/layer.json: "projectFiles" entry (${JSON.stringify(f)}) is the destination of a vendored file; one path cannot be both hash-guarded and project-owned`);
      }
      if (owner.has(f)) {
        throw new Error(`${layer}/layer.json: "projectFiles" entry (${JSON.stringify(f)}) is already declared by ${owner.get(f)}/layer.json`);
      }
      owner.set(f, layer);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------
// localChecks (the VEN-LCHK facts): the cheap local checks a layer declares, run by tooling/layer-checks.sh.
// ---------------------------------------------------------------------------------------------------------
const LOCAL_CHECK_REQUIRED_FIELDS = ['name', 'command'];

/**
 * The `localChecks` of one manifest as [{ layer, name, command }] ([] when the key is absent or empty). Throws an
 * Error naming the layer, the entry and the offending field on anything but an array of objects with a role-style
 * `name` and a non-empty single-line `command` string (VEN-LCHK-2). Other keys of an entry are ignored (VEN-ROLE-4).
 */
function validateLocalChecks(layer, text) {
  const label = `${layer}/layer.json`;
  const doc = parseManifestDoc(label, text);
  if (doc.localChecks === undefined) return [];
  if (!Array.isArray(doc.localChecks)) throw new Error(`${label}: "localChecks" must be an array of check entries`);
  const seen = new Set();
  return doc.localChecks.map((raw, i) => {
    const where = `check entry #${i + 1}`;
    if (!isPlainObject(raw)) throw new Error(`${label}: ${where} must be a JSON object`);
    for (const f of LOCAL_CHECK_REQUIRED_FIELDS) {
      if (raw[f] === undefined) throw new Error(`${label}: ${where} lacks the required field "${f}"`);
    }
    if (typeof raw.name !== 'string' || !NAME_RE.test(raw.name)) {
      throw new Error(`${label}: ${where} field "name" (${JSON.stringify(raw.name)}) must match ${NAME_RE}`);
    }
    const named = `check entry "${raw.name}"`;
    if (typeof raw.command !== 'string' || raw.command.trim() === '') {
      throw new Error(`${label}: ${named} field "command" must be a non-empty string`);
    }
    // The runner hands the checks over as a line-based list, so a command cannot span lines (as a projectFiles path cannot).
    if (/[\r\n]/.test(raw.command)) throw new Error(`${label}: ${named} field "command" must be a single line`);
    if (seen.has(raw.name)) throw new Error(`${label}: ${named} is declared twice in the same manifest`);
    seen.add(raw.name);
    return { layer, name: raw.name, command: raw.command };
  });
}

/** Refuses a check name already declared by another selected layer (a same-layer duplicate is refused by validateLocalChecks). */
function checkLocalCheckCollisions(perLayer, filePrefix = '') {
  const owner = new Map();
  for (const { layer, entries } of perLayer) {
    for (const e of entries) {
      if (owner.has(e.name)) {
        throw new Error(`check name "${e.name}" declared by ${filePrefix}${layer}/layer.json collides with the check declared by ${filePrefix}${owner.get(e.name)}/layer.json`);
      }
      owner.set(e.name, layer);
    }
  }
}

/**
 * The local checks of a CONSUMER: the layers recorded in the `# layers:` line (VEN-ROLE-14), read from the vendored
 * `.claude/stack/<layer>/layer.json`, in layer order then declaration order; a layer that is not recorded is never
 * read, a recorded layer with no manifest declares none. Throws an Error naming the unreadable or invalid file.
 */
function localChecksOfConsumer(projectDir) {
  const yml = path.join(projectDir, '.claude', 'instructions.yml');
  if (!fs.existsSync(yml) || !fs.statSync(yml).isFile()) throw new Error('.claude/instructions.yml is missing or unreadable');
  const perLayer = [];
  for (const layer of selectedLayersOfConsumer(projectDir)) {
    if (!layer.startsWith('stack/')) continue;
    const manifest = path.join(projectDir, '.claude', layer, 'layer.json');
    if (!fs.existsSync(manifest)) continue;
    let text;
    try {
      text = fs.readFileSync(manifest, 'utf8');
    } catch (e) {
      throw new Error(`.claude/${layer}/layer.json is unreadable (${e.message})`);
    }
    try {
      perLayer.push({ layer, entries: validateLocalChecks(layer, text) });
    } catch (e) {
      throw new Error(`.claude/${e.message}`);
    }
  }
  checkLocalCheckCollisions(perLayer, '.claude/');
  return perLayer.reduce((all, p) => all.concat(p.entries), []);
}

// Where a source file of the tag lands under the target: the mapping of bootstrap.sh's copy loop, with the
// installed role files redirected to where a core role's files live (VEN-ROLE-7).
function destOfSource(src, roleDest) {
  if (roleDest.has(src)) return roleDest.get(src);
  if (src.startsWith('core/')) return `.claude/${src.slice('core/'.length)}`;
  if (src.startsWith('tooling/commands/')) return `.claude/commands/${src.slice('tooling/commands/'.length)}`;
  if (src.startsWith('tooling/mods/')) return `.claude/skills/${src.slice('tooling/mods/'.length)}`;
  return `.claude/${src}`;
}

// Validates the selected layers' manifests against the tag's tree; returns the install plan lines.
function preflight(source, tag, layers) {
  const coreRoles = git(source, ['ls-tree', '--name-only', tag, 'core/skills/'])
    .split('\n').filter(Boolean).map((p) => path.posix.basename(p));
  const perLayer = [];
  const projectFilesPerLayer = [];
  const localChecksPerLayer = [];
  const policyCtx = tagPolicyContext(source, tag);
  try {
    for (const layer of layers) {
      if (!layer.startsWith('stack/')) continue;
      const files = new Set(git(source, ['ls-tree', '-r', '--name-only', tag, '--', layer]).split('\n').filter(Boolean));
      if (!files.has(`${layer}/layer.json`)) continue;
      const text = git(source, ['show', `${tag}:${layer}/layer.json`]);
      const entries = validateManifest(layer, text, (rel) => files.has(`${layer}/${rel}`), policyCtx.provider);
      // The layer author writes the frontmatter hook entry; it is verified here, before anything is written (VEN-ROLE-20).
      for (const e of entries) {
        if (e.hook) checkHookWiring(layer, e, git(source, ['show', `${tag}:${layer}/${e.agent}`]));
      }
      perLayer.push({ layer, entries });
      projectFilesPerLayer.push({ layer, files: validateProjectFiles(layer, text) });
      localChecksPerLayer.push({ layer, entries: validateLocalChecks(layer, text) });
    }
  } finally {
    policyCtx.cleanup();
  }
  checkCollisions(coreRoles, perLayer);
  checkLocalCheckCollisions(localChecksPerLayer);
  // projectFiles (VEN-PFILE-5): refused before the first byte is written. The vendored destinations are
  // enumerated only when some layer declares a file; a role file lands where a core role's does, not at its layer path.
  if (projectFilesPerLayer.some((p) => p.files.length > 0)) {
    const roleDest = new Map();
    for (const { layer, entries } of perLayer) {
      for (const e of entries) {
        for (const f of ['skill', 'agent', 'patterns']) roleDest.set(`${layer}/${e[f]}`, e.dest[f]);
      }
    }
    const vendoredDests = [];
    for (const layer of layers) {
      for (const src of git(source, ['ls-tree', '-r', '--name-only', tag, '--', layer]).split('\n').filter(Boolean)) {
        vendoredDests.push(destOfSource(src, roleDest));
      }
    }
    checkProjectFileCollisions(projectFilesPerLayer, vendoredDests);
  }
  // Kinds (VEN-KIND-6/7): judged against the core kinds declared in the TAG's policy module and the
  // roles of every selected layer, before the first byte is written.
  const coreKinds = coreKindsAtTag(source, tag);
  const kindsPerLayer = perLayer.map(({ layer }) => ({
    layer,
    entries: validateKinds(layer, git(source, ['show', `${tag}:${layer}/layer.json`]), coreKinds),
  }));
  checkKindCollisions(coreKinds, kindsPerLayer);
  checkKindRoutes(coreRoles.concat(...perLayer.map((p) => p.entries.map((e) => e.name))), kindsPerLayer);
  const lines = [];
  for (const { layer, entries } of perLayer) {
    for (const e of entries) {
      for (const f of ['skill', 'agent', 'patterns']) lines.push(`file\t${layer}/${e[f]}\t${e.dest[f]}`);
    }
  }
  return lines;
}

// Resolves the requested layers against the tag's tree; returns the CLI output lines.
function resolveAtTag(source, tag, requested, current) {
  const quiet = (args) =>
    execFileSync('git', ['-C', source].concat(args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  const { effective, auto } = resolveLayers({
    requested,
    current,
    readManifest: (layer) => {
      try {
        return quiet(['show', `${tag}:${layer}/layer.json`]);
      } catch (e) {
        return null;
      }
    },
    layerExists: (layer) => quiet(['ls-tree', '-r', '--name-only', tag, '--', layer]).trim() !== '',
  });
  return [effective.join(',')].concat(auto.map((a) => `auto\t${a.layer}\t${a.by}`));
}

// The entries of the manifests currently vendored in a target (every layer directory holding one). An
// unreadable or invalid manifest is skipped: a run that validates first could not have installed it.
function installedEntries(target) {
  const stackDir = path.join(target, '.claude', 'stack');
  const out = [];
  if (!fs.existsSync(stackDir)) return out;
  for (const name of fs.readdirSync(stackDir).sort()) {
    const manifest = path.join(stackDir, name, 'layer.json');
    if (!fs.existsSync(manifest)) continue;
    try {
      out.push(...validateManifest(`stack/${name}`, fs.readFileSync(manifest, 'utf8'), null));
    } catch (e) {
      // see above
    }
  }
  return out;
}

// Vendored hook destinations declared by the manifests currently vendored in a target.
function installedHooks(target) {
  return installedEntries(target).filter((e) => e.dest.hook).map((e) => e.dest.hook);
}

// Layer role names declared by the manifests currently vendored in a target.
function installedRoles(target) {
  return installedEntries(target).map((e) => e.name);
}

// The one definition of the seeded part of core/templates/AGENTS.md: bootstrap.sh seeds the consumer's AGENTS.md
// through the `seeded-agents-md` command and scripts/core-texts.cjs measures this same function's result, so the
// boundary rule exists once. The text is expected with LF line ends: both callers normalise at read (readLf, the command below).
// Returns null when the text has no standalone `---` line (bootstrap then refuses to seed rather than write nothing).
function seededAgentsMd(text) {
  const lines = text.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  const boundary = lines.indexOf('---');
  if (boundary < 0) return null;
  let start = boundary + 1;
  while (start < lines.length && /^\s*$/.test(lines[start])) start++;
  return lines.slice(start).map((l) => l + '\n').join('');
}

function main(argv) {
  const cmd = argv[0];
  const opt = {};
  for (let i = 1; i < argv.length; i += 2) opt[argv[i]] = argv[i + 1];
  const emit = (lines) => {
    if (lines.length) process.stdout.write(lines.join('\n') + '\n');
  };
  if (cmd === 'preflight') {
    if (!opt['--source'] || !opt['--tag'] || opt['--layers'] === undefined) throw new Error('preflight needs --source, --tag and --layers');
    return emit(preflight(opt['--source'], opt['--tag'], opt['--layers'].split(',').filter(Boolean)));
  }
  if (cmd === 'resolve') {
    if (!opt['--source'] || !opt['--tag'] || opt['--layers'] === undefined) throw new Error('resolve needs --source, --tag and --layers');
    const current = opt['--current'] === undefined ? null : opt['--current'].split(',').map((s) => s.trim()).filter(Boolean);
    return emit(resolveAtTag(opt['--source'], opt['--tag'], opt['--layers'].split(',').filter(Boolean), current));
  }
  if (cmd === 'seeded-agents-md') {
    if (!opt['--file']) throw new Error('seeded-agents-md needs --file');
    // Normalised once at read: a CRLF checkout (autocrlf) must find the `---` boundary like an LF one (#1231).
    const body = seededAgentsMd(fs.readFileSync(opt['--file'], 'utf8').replace(/\r\n/g, '\n').replace(/^<!-- VENDORED from agent-core@[^\n]*\n/, ''));
    if (body === null) throw new Error(`${opt['--file']} has no standalone '---' preamble boundary`);
    process.stdout.write(body);
    return;
  }
  if (cmd === 'installed-hooks') {
    if (!opt['--target']) throw new Error('installed-hooks needs --target');
    return emit(installedHooks(opt['--target']));
  }
  if (cmd === 'installed-roles') {
    if (!opt['--target']) throw new Error('installed-roles needs --target');
    return emit(installedRoles(opt['--target']));
  }
  if (cmd === 'local-checks') {
    if (!opt['--project']) throw new Error('local-checks needs --project');
    return emit(localChecksOfConsumer(opt['--project']).map((c) => `${c.name}\t${c.command}`));
  }
  if (cmd === 'roles') {
    if (!opt['--project']) throw new Error('roles needs --project');
    const layerNames = rolesOfConsumer(opt['--project']).map((e) => e.name);
    return emit(opt['--only'] === 'layer' ? layerNames : CORE_ROLES.concat(layerNames));
  }
  throw new Error('usage: layer-roles.cjs preflight|resolve|installed-hooks|installed-roles|roles|local-checks|seeded-agents-md ...');
}

module.exports = {
  CORE_ROLES,
  seededAgentsMd,
  validateManifest,
  validateTools,
  parseRequires,
  resolveLayers,
  validateKinds,
  validateProjectFiles,
  validateLocalChecks,
  checkLocalCheckCollisions,
  localChecksOfConsumer,
  checkProjectFileCollisions,
  checkKindCollisions,
  checkKindRoutes,
  parseCoreKinds,
  kindsOfConsumer,
  declaredWriteTools,
  checkCollisions,
  coreRolesOfTree,
  rolesOfSourceTree,
  rolesOfConsumer,
  rolesAt,
  roleNamesAt,
  selectedLayersOfConsumer,
  HOOK_INTERPRETERS,
  HOOK_MATCHER,
  hookCommand,
  frontmatterPreToolUse,
  checkHookWiring,
};

if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exitCode = 1;
  }
}

/*
 * scripts/core-texts.cjs — Task #714: the one definition of "which texts are a core", shared by
 * scripts/check-core-budget.cjs (size ceiling) and scripts/check-core-reads.cjs (no read instruction).
 *
 * WHAT COUNTS (this repository's OWN cores only — a consumer's own text cannot be checked from here):
 *   * "universal"  = what EVERY session receives through CLAUDE.md: core/manifesto.md (Part 1 of AGENTS.md)
 *                    plus ONLY the part of core/templates/AGENTS.md below its `---` boundary, the part bootstrap.sh seeds
 *                    into a consumer's AGENTS.md (the preamble above it is filling instructions nobody loads; the
 *                    boundary is defined once, by seededAgentsMd in tooling/layer-roles.cjs, which bootstrap.sh runs
 *                    too). Concatenated in that order, LF-normalised. The module lifecycle is not part of it: it is the opt-in
 *                    stack/modules layer, which only a consumer that selects it receives.
 *   * one core per execution role = core/agents/<role>.md, taken from a FRESH in-memory assembly by
 *                    scripts/assemble-cores.cjs (never the committed file, so a stale output cannot hide
 *                    growth; `assemble-cores --check` separately proves the committed file equals it).
 *   * "architect"  = the output style core/output-styles/architect.md (the main session's system prompt), likewise freshly assembled.
 *   * one core per role a stack layer ships = that layer's agent file as declared in its layer.json (the layer
 *                    carries the finished file; nothing is assembled), labelled with the role name.
 * NOT counted: the vendored workflow and field-notes documents (not auto-loaded), a consumer's project_patterns.md or
 * overrides, and every skill/stack file a role reads on demand. They are reference material, not a core.
 *
 * Why scripts/ and not tooling/: release machinery of this repository, never vendored.
 */
'use strict';

const path = require('path');
const { readLf, skillBody, assemble, outputs, ARCHITECT_OUT } = require('./assemble-cores.cjs');
const { rolesOfSourceTree, seededAgentsMd } = require('../tooling/layer-roles.cjs');

const UNIVERSAL_FILES = [
  'core/manifesto.md',
  'core/templates/AGENTS.md',
];

// Returns [{ label, files, text }]; label is the budget key ("universal", a role name, "architect").
function coreTexts(root) {
  const list = [];
  const parts = UNIVERSAL_FILES.map((f) => readLf(path.join(root, f)));
  const seeded = seededAgentsMd(parts[1]);
  if (seeded === null) throw new Error("core/templates/AGENTS.md has no standalone '---' preamble boundary");
  parts[1] = seeded;
  list.push({ label: 'universal', files: UNIVERSAL_FILES, text: parts.join('\n') });
  for (const o of outputs(root)) {
    const text = assemble(readLf(o.head), skillBody(readLf(o.skill), o.skill), o.head);
    const label = o.out === ARCHITECT_OUT
      ? 'architect' : path.basename(o.out, '.md');
    list.push({ label, files: [o.out], text });
  }
  // A role a stack layer ships (its layer.json, VEN-ROLE-13): the layer carries the finished agent
  // file, so that file IS the role's core; every layer directory with a manifest counts here.
  for (const e of rolesOfSourceTree(root)) {
    const file = `${e.layer}/${e.agent}`;
    list.push({ label: e.name, files: [file], text: readLf(path.join(root, file)) });
  }
  return list;
}

function repoRootFromArgv(argv) {
  let root = path.resolve(__dirname, '..');
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo-root') root = path.resolve(argv[++i] || '');
    else rest.push(argv[i]);
  }
  return { root, rest };
}

module.exports = { coreTexts, repoRootFromArgv, UNIVERSAL_FILES };

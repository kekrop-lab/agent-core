#!/usr/bin/env node
// VENDORED from agent-core@v2.67.0 — do not edit here; open a task in agent-core
/*
 * tooling/check-hooks-wired.cjs — proves, from the two real artifacts a
 * live Claude Code session actually reads, that every hook path
 * `.claude/settings.json` names is real and every hook file on disk is
 * actually reachable from it. Never a comparison of two hand-maintained
 * lists: `.claude/settings.json` IS the wiring (the same JSON Claude Code
 * itself loads), and the `.claude/tooling/hooks/` directory listing IS the
 * disk state — this tool reads both and reports the symmetric difference,
 * nothing inferred, nothing hand-transcribed.
 *
 * THE TWO-TREE DISTINCTION THIS EXISTS TO GUARD, STATED EXPLICITLY. A
 * project vendors its instructions with `bootstrap.sh` at a pinned tag: the
 * files a live session ORDINARILY loads sit under `.claude/tooling/hooks/`
 * (the VENDORED copy), never under `tooling/hooks/` (the SOURCE tree this
 * repository itself authors from, one directory up). For every consumer of
 * this project, `.claude/settings.json` always references the vendored
 * path — every "command" string in it is built from
 * `$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/...` — but a config change and
 * the payload it points at do not land in the same commit as a rule: a
 * hook gets wired into `.claude/settings.json` and added to the SOURCE
 * tree in the same commit, then reaches the VENDORED tree only later, at
 * the project's own next deliberate re-vendor. In the gap between those two
 * events, `.claude/settings.json` references a file that genuinely does
 * not exist yet on the tree a session actually reads — and every hook here
 * fails OPEN (a thrown `Cannot find module` from a PreToolUse hook does not
 * block the tool call), so the gap is silent unless something reads the
 * SAME tree a session reads.
 *
 * THIS REPOSITORY ITSELF IS THE ONE DELIBERATE EXCEPTION (#392). Since
 * `.claude/settings.json` is project-owned, never vendored, this repo's OWN
 * copy repoints every hook `command` string to the SOURCE tree instead —
 * `$CLAUDE_PROJECT_DIR/tooling/hooks/...`, no `.claude/` prefix — precisely
 * to close the gap the previous paragraph describes for THIS repository's
 * own dogfooding sessions: a hook takes effect the hour it is written,
 * never a tag late (`AGENTS.md` Part 2 §1 — running a script out of
 * `tooling/` is a command, not a piece of shipped instruction text, so
 * nothing here asks anyone to obey an unshipped rule). So this tool cannot
 * hardcode ONE tree to check any more: it reads BOTH possible anchors out
 * of every `command` string it finds — `.claude/tooling/hooks/<path>` (the
 * VENDORED anchor, what every consumer's `.claude/settings.json` uses) and
 * bare `tooling/hooks/<path>` (the SOURCE anchor, what only THIS
 * repository's own `.claude/settings.json` uses) — and checks whichever
 * anchor(s) are actually referenced against their OWN corresponding
 * directory. See "SOURCE-EXECUTION MODE" below for exactly how the two
 * anchors change what gets checked, and why blindly running the ORIGINAL
 * vendored-only check unchanged, once `.claude/settings.json` no longer
 * references `.claude/tooling/hooks/` at all, is not merely wrong but
 * actively misleading: hookRefs becomes empty, so the missing_on_disk leg
 * trivially finds nothing (a silent, false "nothing wrong" on that leg
 * alone) while the orphan_on_disk leg — which still runs unconditionally
 * against the now-fully-unreferenced vendored directory — reports EVERY
 * vendored hook file as orphaned: not a vacuous pass overall, but a loud,
 * spurious, wholesale failure on a tree the repointed config was never
 * pointing at again on purpose. Measured directly against this repository's
 * own tree during #392: all 14 files under `.claude/tooling/hooks/` came
 * back `orphan_on_disk`, none of them a genuine defect.
 *
 * WHY THIS LIVES IN tooling/, NOT scripts/. `.claude/settings.json`
 * referencing `.claude/tooling/hooks/*` by a `command` string built from
 * `$CLAUDE_PROJECT_DIR` is not a fact about THIS repository — it is the
 * standard shape `bootstrap.sh` seeds into EVERY consumer that vendors the
 * `tooling` layer (see `tooling/instructions-drift.sh`'s own header for the
 * identical "source copy here, vendored copy there" duality). A consumer
 * has the exact same seam and can hit the exact same silent-gap defect the
 * moment it wires a new hook ahead of its own next re-vendor. `scripts/` is
 * reserved for a check that asserts something true only of THIS
 * repository's own artifacts (see `scripts/check-tests-wired.cjs`'s own
 * header for that boundary, stated the other way round) — this tool has no
 * such repository-specific fact to assert, so it belongs in the vendorable
 * layer instead, the same reasoning that already placed
 * `tooling/instructions-drift.sh` there.
 *
 * TWO INVOCATION SITES, ONE FILE — same duality as
 * `tooling/instructions-drift.sh`: this repository itself runs it FROM
 * SOURCE (`node tooling/check-hooks-wired.cjs`, since its own
 * `.claude/tooling/` is vendored from an older pinned tag and the source
 * copy is the current one); a consumer runs the VENDORED copy instead
 * (`node .claude/tooling/check-hooks-wired.cjs`). Either way the working
 * directory is the repository root, and either way the DEFAULT paths this
 * tool resolves are the SAME two directories — `.claude/tooling/hooks/`
 * (`--hooks-dir`) and `tooling/hooks/` (`--source-hooks-dir`) — regardless
 * of which copy of this script itself is running; which of the two is
 * actually CHECKED is decided from evidence (see "SOURCE-EXECUTION MODE"
 * below), never from which copy is executing.
 *
 * THE MODEL — EVIDENCE, NOT INFERENCE, IN BOTH DIRECTIONS.
 *   1. Every hook path actually referenced, AND which anchor it uses. This
 *      tool JSON-parses `.claude/settings.json` (never regexes the raw
 *      file — a malformed settings file is a hard error, not something to
 *      guess through) and walks the WHOLE parsed structure for every
 *      property literally named "command", at any depth, under any key —
 *      never a hardcoded `hooks.PreToolUse[*].hooks[*].command` path, and
 *      never restricted to one matcher, precisely so a hook wired under a
 *      matcher or an event this tool's author never anticipated (a new
 *      PreToolUse matcher, a new top-level event, a consumer's own `subagentStatusLine`,
 *      anything to come) is covered automatically. Each such command string
 *      is then scanned for every `(\.claude/)?tooling/hooks/<path>`
 *      occurrence — the exact substring every hook's own command is built
 *      from, EITHER anchor — and bucketed by whether the optional
 *      `.claude/` prefix matched: a VENDORED reference or a SOURCE one.
 *   2. Direction one: does it exist? Every referenced name is checked with
 *      a real `fs.existsSync` against the real directory listing of ITS OWN
 *      anchor's directory. A referenced name absent from disk is
 *      `missing_on_disk` — the exact shape of the defect that motivated
 *      this tool, and a hard failure: a config that points at nothing is
 *      never a warning here.
 *   3. Direction two (the symmetric case): does it wire back? Every file
 *      genuinely on disk under the ACTIVE anchor's own directory (see
 *      "SOURCE-EXECUTION MODE" for which one that is) must be reachable
 *      from a directly-referenced hook, either directly or transitively —
 *      several files there are legitimate `require()`d helper modules
 *      (never invoked by `.claude/settings.json` directly, only pulled in
 *      by a hook that is), so "not literally in a command string" alone
 *      would misreport every one of them. This tool therefore also scans
 *      every on-disk `.cjs` file for its own `require('./<name>')`
 *      statements (same-directory relative requires only — a require that
 *      resolves outside that one hooks directory, e.g. into the
 *      `mcp-gitlab` tree, is not this tool's concern and is left alone) and
 *      walks the resulting graph, breadth-first, from the directly-
 *      referenced set. A file reached by neither route is `orphan_on_disk`
 *      — a file nothing wired ever loads, the disk-side mirror of the same
 *      "referenced but not real" defect, reported with equal severity.
 *
 * SOURCE-EXECUTION MODE (#392) — WHICH ANCHOR IS "ACTIVE", DECIDED BY
 * EVIDENCE, NOT BY WHICH COPY OF THIS SCRIPT IS RUNNING. Whenever AT LEAST
 * ONE `command` string references the SOURCE anchor (bare `tooling/hooks/`,
 * this repository's own current shape), this tool treats the SOURCE tree as
 * the one a live session actually reads for THIS project and runs the full
 * two-direction check against `--source-hooks-dir` instead of
 * `--hooks-dir`. The VENDORED tree is deliberately NOT orphan-checked in
 * this mode: it is expected to sit there fully unreferenced (still guarded
 * by the drift check — its BYTES still have to match the manifest — just no
 * longer the copy any hook command names), and reporting all of it as
 * `orphan_on_disk` would not be evidence of a defect, only evidence this
 * tool never learned the project's own sanctioned shape. A LEFTOVER
 * vendored-anchor reference alongside an active source-anchor one (a
 * partial-migration mistake — one command string repointed, another one
 * forgotten) is still checked for existence against `--hooks-dir` — that
 * half of the vendored-tree evidence is never simply dropped — just never
 * orphan-checked. When NO `command` string references the source anchor at
 * all — every consumer, always, and this repository itself before #392 —
 * this tool's behaviour is EXACTLY what it always was: the vendored tree,
 * both directions, no change. This is what keeps a total, catastrophic
 * loss of wiring (every hook command deleted from `.claude/settings.json`,
 * vendored tree still full of real files) a loud failure rather than a
 * silent pass: with zero references of EITHER anchor, `sourceRefs.length`
 * is zero, so this tool still falls into the unchanged vendored-only path
 * and still reports every real vendored file `orphan_on_disk` — the source-
 * anchor-aware branch above never accidentally OMITS this repository's
 * previous total-loss guarantee, it only adds a second thing to be evidence
 * for.
 *
 * WHY THE SYMMETRIC DIRECTION IS ALSO FATAL, NOT MERELY REPORTED. The
 * require-graph walk is exact, not a heuristic guess over shell text (the
 * five-round history `scripts/check-tests-wired.cjs`'s own header records
 * for THAT tool's earlier, abandoned shell-scanning models is not repeated
 * here): a same-directory `require('./x.cjs')` literal is the only shape
 * every current helper dependency in `.claude/tooling/hooks/` actually
 * uses, so there is nothing here for a hand-authored guess to get wrong. A
 * dynamically built require path pointing at another same-directory file
 * would, in principle, be invisible to this scan and could read as a false
 * `orphan_on_disk` — the loud, safe direction (matching every other guard
 * in this project's own family: a false `unwired`/`orphan` costs a reviewer
 * a look at one file; a false `wired` costs the exact silent gap this tool
 * exists to close).
 *
 * TRUST BOUNDARY. This tool trusts that `.claude/settings.json` is valid
 * JSON (a parse failure is reported and treated as a hard error, never
 * silently skipped) and that a hook module's own dependency on a sibling
 * file is expressed as a literal `require('./<name>')` — the shape every
 * hook in this tree already uses. It does not execute any hook, does not
 * inspect Node's own module cache, and asserts nothing about what a hook
 * DOES once loaded — only that the two trees it inspects agree with each
 * other on what exists and what is reachable.
 *
 * A THIRD ANCHOR, FOR AN OPT-IN STACK LAYER THAT SHIPS A HOOK. A layer such as
 * `stack/docs` vendors its hook under `.claude/stack/<layer>/tooling/hooks/`, never
 * under `.claude/tooling/hooks/`, and its settings.json `command` names that path. Such a
 * reference is recognised FIRST and removed from the command string before the two anchors
 * above are matched, because its tail (`tooling/hooks/<x>`) would otherwise be misread as a
 * SOURCE-anchor reference and flip the whole check into source-execution mode. Each layer
 * directory under `--stack-dir` that holds a `tooling/hooks/` is checked in BOTH directions
 * like any other anchor: a referenced file must exist there, and every file there must be
 * wired (so a layer whose hook was vendored but never wired — or whose wiring was removed —
 * fails loudly, exactly as an orphan under the main anchor does). A layer that ships no hook
 * contributes nothing; with no `--stack-dir` on disk the check is unchanged.
 *
 * LAYER ROLE HOOKS (VEN-ROLE-15). A layer that ships a role (its `layer.json`, read by
 * `layer-roles.cjs`) may name a write-boundary hook at any path inside the layer. The hook of every
 * SELECTED layer's role is expected: it must exist in the layer and be named by a command of the
 * frontmatter `hooks.PreToolUse` of the role's agent definition (`.claude/agents/<name>.md` in a
 * project, the manifest's `agent` file in source-execution mode), else the same `missing_on_disk` /
 * `orphan_on_disk` findings follow. It is NEVER wired in settings.json (a settings hook fires in every
 * session, not only for the role): a settings.json command naming it is the finding
 * `layer_role_hook_in_settings`. "Selected" is the `# layers:` line of `.claude/instructions.yml` in a
 * project, and every layer directory with a manifest in source-execution mode; a layer that is not
 * selected is never read. A role hook under a layer's `tooling/hooks/` is not an orphan of the
 * stack-layer check above for the same reason.
 *
 * THE GITLAB FENCE HOOKS ARE WIRED CONDITIONALLY, SO "UNWIRED" IS NOT ALWAYS A FINDING (#744).
 * `bootstrap.sh` vendors `gitlab-fence.cjs` and its file-tool sibling
 * `gitlab-secrets-file-fence.cjs` into every consumer of the `tooling` layer, but wires them into
 * `.claude/settings.json` ONLY when the project's own committed `.mcp.json` names exactly one
 * determinable GitLab host (`field-notes.md` §11) — the fence arms only where its MCP replacement
 * exists. A consumer with no such `.mcp.json` therefore has both files on disk and unwired BY DESIGN,
 * and reporting them `orphan_on_disk` was a false finding. This tool applies the SAME arming
 * predicate as `bootstrap.sh`: it `require()`s `gitlab-host-discovery.cjs` from its own tooling tree
 * (`hooks/` beside this script — vendored for a consumer, source here) and asks `discoverGitlabHostResult(<project dir>).known` — the very
 * function (and the very bytes) the fence and bootstrap use, never a second copy of the rule. NOT
 * armed → the two fence files (and whatever they `require()`) are exempt from the orphan direction;
 * armed → an unwired fence file is still an `orphan_on_disk` failure, exactly as before. A
 * `missing_on_disk` finding is never exempted, and a discovery module that cannot be loaded or
 * throws falls toward "armed" (no exemption) — the loud direction.
 *
 * Usage:
 *   node tooling/check-hooks-wired.cjs
 *     [--settings <path>]          default: .claude/settings.json under cwd
 *     [--hooks-dir <path>]         default: .claude/tooling/hooks under cwd
 *                                  (the VENDORED anchor)
 *     [--source-hooks-dir <path>]  default: tooling/hooks under cwd (the
 *                                  SOURCE anchor, #392)
 *     [--project-dir <path>]       default: cwd — the repository whose committed
 *                                  .mcp.json decides whether the GitLab fence
 *                                  hooks are armed (#744)
 *     [--stack-dir <path>]         default: the `stack` directory beside the
 *                                  settings file (.claude/stack) — the opt-in
 *                                  stack layers' vendored trees
 *   Run from the repository root with no flags for the real check. The
 *   flags exist so a table-driven oracle can drive the SAME code path
 *   against synthetic fixtures instead of this repository's real tree.
 *
 * Exit: 0 and a single OK line when every referenced hook path (of whichever
 * anchor is ACTIVE — see "SOURCE-EXECUTION MODE" above) resolves to a real
 * file AND every real file under the active anchor's own directory resolves
 * back to a reference (directly or transitively); one FOUND: line per
 * finding (`missing_on_disk` / `orphan_on_disk`) and exit 1 otherwise.
 *
 * Classified ci-only, Task #445 — wired only in CI (the `wire-check` stage
 * job, and `revendor-rehearsal`); needs no GitLab token at all (pure local
 * filesystem/JSON diff); no role's SKILL.md or agent-def names it as
 * something to run directly.
 */

'use strict';

const fs = require('fs');
const path = require('path');

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Exit:', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

/**
 * Recursively walks a parsed JSON value for every property literally named
 * "command" whose value is a string, at any depth, under any key — never a
 * hardcoded structural path. Returns a plain array of those strings, in
 * discovery order (duplicates possible and harmless; extractHookRefs below
 * dedupes).
 */
function extractCommandStrings(node, out) {
  out = out || [];
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) extractCommandStrings(item, out);
    return out;
  }
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (key === 'command' && typeof value === 'string') {
      out.push(value);
    } else {
      extractCommandStrings(value, out);
    }
  }
  return out;
}

// The two literals this tool deliberately hardcodes: the substrings every
// hook command is built from, EITHER anchor (#392) — the optional capture
// group distinguishes the VENDORED anchor (".claude/" prefix present) from
// the SOURCE one (bare "tooling/hooks/", no ".claude/" prefix). This is not
// "today's specific path" in the sense the symmetric-case reasoning above
// warns against — it is the two anchors themselves, the fact this whole
// tool exists to check against, never the name of an individual hook file.
// The optional group is anchored at the SAME match start as the literal
// "tooling/hooks/" that follows it, so a vendored reference
// (".claude/tooling/hooks/x.cjs") is captured and consumed as ONE match
// starting at its own ".claude/" — the inner "tooling/hooks/x.cjs"
// substring is never independently re-matched a second time, since the
// global regex's lastIndex has already advanced past the whole first match.
const HOOK_REF_RE = /(\.claude\/)?tooling\/hooks\/([^"'\s]+)/g;
// The stack-layer anchor: `.claude/stack/<layer>/tooling/hooks/<path>` (layer = one path segment).
const STACK_HOOK_REF_RE = /\.claude\/stack\/([^/"'\s]+)\/tooling\/hooks\/([^"'\s]+)/g;

/**
 * Given the array of raw "command" strings, returns the sorted, deduped sets
 * of hook paths each anchor actually references — { vendored, source } —
 * "vendored" relative to .claude/tooling/hooks/ (the ".claude/"-prefixed
 * anchor), "source" relative to tooling/hooks/ (the bare anchor, #392).
 */
function extractHookRefs(commandStrings) {
  const vendored = new Set();
  const source = new Set();
  const stack = {};
  for (const raw of commandStrings) {
    // Stack-layer references first, and blanked out, so their `tooling/hooks/` tail is never
    // re-read as a source-anchor reference below.
    STACK_HOOK_REF_RE.lastIndex = 0;
    let sm;
    while ((sm = STACK_HOOK_REF_RE.exec(raw)) !== null) {
      if (!stack[sm[1]]) stack[sm[1]] = new Set();
      stack[sm[1]].add(sm[2]);
    }
    STACK_HOOK_REF_RE.lastIndex = 0;
    const cmd = raw.replace(STACK_HOOK_REF_RE, ' ');
    HOOK_REF_RE.lastIndex = 0;
    let m;
    while ((m = HOOK_REF_RE.exec(cmd)) !== null) {
      (m[1] ? vendored : source).add(m[2]);
    }
  }
  const stackOut = {};
  for (const layer of Object.keys(stack).sort()) stackOut[layer] = Array.from(stack[layer]).sort();
  return { vendored: Array.from(vendored).sort(), source: Array.from(source).sort(), stack: stackOut };
}

const REQUIRE_RE = /require\(\s*['"]\.\/([^'"]+)['"]\s*\)/g;

/**
 * Given one hook file's own source text, returns the sorted, deduped set of
 * same-directory sibling files it require()s (bare filenames, e.g.
 * "shell-tokenize.cjs") — never a require resolving outside the hooks
 * directory (a relative require reaching into a sibling vendored tree, or a
 * bare package name, is simply not matched by this pattern and is left
 * alone on purpose).
 */
function extractRequireEdges(content) {
  const edges = new Set();
  REQUIRE_RE.lastIndex = 0;
  let m;
  while ((m = REQUIRE_RE.exec(content)) !== null) {
    edges.add(m[1]);
  }
  return Array.from(edges).sort();
}

/**
 * Pure core, no I/O — mirrors scripts/check-tests-wired.cjs's own
 * checkWiring() split so a table-driven oracle can feed it synthetic
 * fixtures directly. hookRefs: sorted array of names extracted from
 * .claude/settings.json's own command strings. diskFiles: sorted array of
 * basenames actually present under .claude/tooling/hooks/. requireGraph:
 * { [basename]: string[] } — each on-disk .cjs file's own same-directory
 * require edges (extractRequireEdges's own output, keyed by the file it
 * came from).
 */
function checkHooksWired(hookRefs, diskFiles, requireGraph, extraRoots) {
  const diskSet = new Set(diskFiles);
  const findings = [];

  for (const ref of hookRefs) {
    if (!diskSet.has(ref)) {
      findings.push({ kind: 'missing_on_disk', file: ref });
    }
  }

  // Breadth-first reachability from every directly-referenced-and-real
  // hook, walking the require graph. A file never reached this way — not
  // directly referenced, and not require()d by anything that is, even
  // transitively — is an orphan: nothing wired ever loads it.
  // extraRoots (#744): files deliberately unwired in this project (the GitLab fence hooks when no
  // host is configured) — treated as reachable, together with whatever they require().
  const reachable = new Set(hookRefs.concat(extraRoots || []).filter((r) => diskSet.has(r)));
  const queue = Array.from(reachable);
  while (queue.length > 0) {
    const current = queue.shift();
    const edges = requireGraph[current] || [];
    for (const edge of edges) {
      if (diskSet.has(edge) && !reachable.has(edge)) {
        reachable.add(edge);
        queue.push(edge);
      }
    }
  }
  for (const file of diskFiles) {
    if (!reachable.has(file)) {
      findings.push({ kind: 'orphan_on_disk', file });
    }
  }

  return { findings };
}

function formatFinding(f, settingsPath, hooksDirPath) {
  switch (f.kind) {
    case 'missing_on_disk':
      return `missing_on_disk\t${f.file}\treferenced by a "command" string in ${settingsPath}, but no such file exists under ${hooksDirPath} — a hook wired ahead of the vendored payload that carries it, or a stale reference to a removed file`;
    case 'orphan_on_disk':
      return `orphan_on_disk\t${f.file}\tpresent under ${hooksDirPath}, but not directly referenced by any "command" string in ${settingsPath} and not require()d (even transitively) by any file that is — nothing wired ever loads it`;
    case 'layer_role_hook_in_settings':
      return `layer_role_hook_in_settings\t${f.file}\ta layer role's write-boundary hook is named by a "command" string in ${settingsPath}; it must be wired only in the frontmatter of the role's agent definition, a settings.json hook binds every session`;
    default:
      return `unknown-finding-kind\t${JSON.stringify(f)}`;
  }
}

function readSettings(settingsPath) {
  if (!fs.existsSync(settingsPath)) {
    process.stderr.write(`ERROR: settings file not found: ${settingsPath}\n`);
    process.exit(2);
  }
  const raw = fs.readFileSync(settingsPath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    process.stderr.write(`ERROR: ${settingsPath} is not valid JSON: ${err.message}\n`);
    process.exit(2);
  }
  return parsed;
}

function readHooksDir(hooksDirPath) {
  if (!fs.existsSync(hooksDirPath) || !fs.statSync(hooksDirPath).isDirectory()) {
    process.stderr.write(`ERROR: hooks directory not found: ${hooksDirPath}\n`);
    process.exit(2);
  }
  return fs
    .readdirSync(hooksDirPath)
    .filter((name) => fs.statSync(path.join(hooksDirPath, name)).isFile())
    .sort();
}

function buildRequireGraph(hooksDirPath, diskFiles) {
  const graph = {};
  for (const file of diskFiles) {
    if (!file.endsWith('.cjs')) continue;
    const content = fs.readFileSync(path.join(hooksDirPath, file), 'utf8');
    graph[file] = extractRequireEdges(content);
  }
  return graph;
}

/**
 * Runs the ordinary, single-anchor, two-direction check against one
 * directory and formats its findings against it — the exact shape this
 * tool always ran, applied once per ACTIVE anchor (see main() below for
 * which anchor(s) are active and why).
 */
function runDirectionCheck(hookRefs, hooksDirPath, settingsPath, extraRoots) {
  const diskFiles = readHooksDir(hooksDirPath);
  const requireGraph = buildRequireGraph(hooksDirPath, diskFiles);
  const { findings } = checkHooksWired(hookRefs, diskFiles, requireGraph, extraRoots);
  return {
    diskFileCount: diskFiles.length,
    formatted: findings.map((f) => formatFinding(f, settingsPath, hooksDirPath)),
  };
}

// The two hooks bootstrap.sh wires only when the project's committed .mcp.json names a host (#744).
const GITLAB_FENCE_HOOKS = ['gitlab-fence.cjs', 'gitlab-secrets-file-fence.cjs'];

/**
 * Returns the fence hook basenames that are legitimately unwired in this project: both of them when
 * the project has no determinable GitLab host, none when it has one (or when that cannot be told).
 * Uses gitlab-host-discovery.cjs from this script's OWN tooling tree (`hooks/` beside it) — the same
 * function bootstrap.sh's mcpJsonCommitted() calls, so the arming rule has exactly one definition. The
 * path is a `path.join(__dirname, ...)` literal on purpose: this repository's API-reach drift scanner follows only
 * that shape, never a path computed from a flag. A consumer runs the vendored copy of this script, so
 * the module is the vendored one; this repository runs it from source, so it is the source one.
 */
function unwiredFenceExemptions(projectDir) {
  try {
    const { discoverGitlabHostResult } = require(path.join(__dirname, 'hooks', 'gitlab-host-discovery.cjs'));
    return discoverGitlabHostResult(projectDir).known === true ? [] : GITLAB_FENCE_HOOKS;
  } catch (e) {
    return [];
  }
}

// Names of the layer directories under stackDirPath that hold a tooling/hooks/ directory.
function layersWithHooks(stackDirPath) {
  if (!fs.existsSync(stackDirPath) || !fs.statSync(stackDirPath).isDirectory()) return [];
  return fs
    .readdirSync(stackDirPath)
    .filter((name) => {
      const d = path.join(stackDirPath, name, 'tooling', 'hooks');
      return fs.existsSync(d) && fs.statSync(d).isDirectory();
    })
    .sort();
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  let settingsPath = path.join(process.cwd(), '.claude', 'settings.json');
  let vendoredHooksDirPath = path.join(process.cwd(), '.claude', 'tooling', 'hooks');
  let sourceHooksDirPath = path.join(process.cwd(), 'tooling', 'hooks');
  let stackDirPath = null;
  let projectDirPath = process.cwd();

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--settings') {
      settingsPath = argv[++i];
    } else if (argv[i] === '--hooks-dir') {
      vendoredHooksDirPath = argv[++i];
    } else if (argv[i] === '--source-hooks-dir') {
      sourceHooksDirPath = argv[++i];
    } else if (argv[i] === '--project-dir') {
      projectDirPath = argv[++i];
    } else if (argv[i] === '--stack-dir') {
      stackDirPath = argv[++i];
    } else {
      process.stderr.write(`ERROR: unrecognized argument: ${argv[i]}\n`);
      usage();
    }
  }

  if (stackDirPath === null) stackDirPath = path.join(path.dirname(settingsPath), 'stack');
  const settings = readSettings(settingsPath);
  const commandStrings = extractCommandStrings(settings, []);
  const { vendored: vendoredRefs, source: sourceRefs, stack: stackRefs } = extractHookRefs(commandStrings);

  const okLines = [];
  const foundLines = [];

  if (sourceRefs.length > 0) {
    // Source-execution mode (#392) — see this file's own header,
    // "SOURCE-EXECUTION MODE". The SOURCE tree is the one a live session
    // actually reads for this project; it gets the full two-direction
    // check. The VENDORED tree is deliberately never orphan-checked here —
    // it is expected to sit fully unreferenced by design — but a LEFTOVER
    // vendored-anchor reference (a partial-migration mistake) is still
    // checked for existence, never silently dropped.
    const sourceResult = runDirectionCheck(
      sourceRefs,
      sourceHooksDirPath,
      settingsPath,
      unwiredFenceExemptions(projectDirPath),
    );
    foundLines.push(...sourceResult.formatted);
    if (sourceResult.formatted.length === 0) {
      okLines.push(
        `OK: ${sourceRefs.length} hook path(s) referenced in ${settingsPath} each exist under ${sourceHooksDirPath} ` +
          `(source tree — hooks run from source, see AGENTS.md Part 2 §1), ${sourceResult.diskFileCount} file(s) ` +
          `on disk each reachable from one of them\n`,
      );
    }

    if (vendoredRefs.length > 0) {
      const vendoredDiskFiles = readHooksDir(vendoredHooksDirPath);
      const vendoredDiskSet = new Set(vendoredDiskFiles);
      const leftoverMissing = vendoredRefs.filter((ref) => !vendoredDiskSet.has(ref));
      for (const ref of leftoverMissing) {
        foundLines.push(formatFinding({ kind: 'missing_on_disk', file: ref }, settingsPath, vendoredHooksDirPath));
      }
      if (leftoverMissing.length === 0) {
        okLines.push(
          `OK: ${vendoredRefs.length} leftover vendored-anchor reference(s) in ${settingsPath} still resolve under ` +
            `${vendoredHooksDirPath} (not orphan-checked in source-execution mode)\n`,
        );
      }
    }
  } else {
    // Vendored-only mode — every other consumer, always, and this
    // repository itself before #392: unchanged behaviour, including the
    // catastrophic-total-loss guarantee (zero refs of either anchor still
    // runs this branch and still orphan-checks the vendored tree in full).
    const vendoredResult = runDirectionCheck(
      vendoredRefs,
      vendoredHooksDirPath,
      settingsPath,
      unwiredFenceExemptions(projectDirPath),
    );
    foundLines.push(...vendoredResult.formatted);
    if (vendoredResult.formatted.length === 0) {
      okLines.push(
        `OK: ${vendoredRefs.length} hook path(s) referenced in ${settingsPath} each exist under ${vendoredHooksDirPath}, ` +
          `${vendoredResult.diskFileCount} file(s) on disk each reachable from one of them\n`,
      );
    }
  }

  // The roles the SELECTED layers ship (VEN-ROLE-14): in source-execution mode this repository's own
  // layer directories with a manifest, otherwise the `# layers:` line of the project's instructions.yml.
  // Read before the stack-layer check below, which must not take a role hook for an orphan.
  const sourceMode = sourceRefs.length > 0;
  let roleEntries = [];
  let layerRoles = null;
  try {
    layerRoles = require('./layer-roles.cjs');
    roleEntries = sourceMode ? layerRoles.rolesOfSourceTree(projectDirPath) : layerRoles.rolesOfConsumer(projectDirPath);
  } catch (e) {
    foundLines.push(`invalid_layer_manifest\t${e.message}`);
  }
  // Role hooks standing directly in a layer's tooling/hooks/, by layer directory name: wired in an agent
  // frontmatter, so legitimately unreferenced by settings.json (the roots of the stack-layer check).
  const roleHookRoots = {};
  for (const e of roleEntries) {
    if (e.hook && path.posix.dirname(e.hook) === 'tooling/hooks') {
      const key = e.layer.replace(/^stack\//, '');
      (roleHookRoots[key] = roleHookRoots[key] || []).push(path.posix.basename(e.hook));
    }
  }

  // Stack-layer hooks (see header, "A THIRD ANCHOR"): every layer that either vendors a hook
  // directory or is referenced by a command is checked in both directions.
  const stackLayers = Array.from(new Set([...layersWithHooks(stackDirPath), ...Object.keys(stackRefs)])).sort();
  for (const layer of stackLayers) {
    const dir = path.join(stackDirPath, layer, 'tooling', 'hooks');
    const refs = stackRefs[layer] || [];
    if (!fs.existsSync(dir)) {
      for (const ref of refs) foundLines.push(formatFinding({ kind: 'missing_on_disk', file: ref }, settingsPath, dir));
      continue;
    }
    const res = runDirectionCheck(refs, dir, settingsPath, roleHookRoots[layer]);
    foundLines.push(...res.formatted);
    if (res.formatted.length === 0) {
      okLines.push(
        `OK: ${refs.length} stack-layer hook path(s) for ${layer} referenced in ${settingsPath} each exist under ${dir}, ` +
          `${res.diskFileCount} file(s) on disk each reachable from one of them\n`,
      );
    }
  }

  // Write-boundary hooks of the roles the SELECTED layers ship (VEN-ROLE-15): each must be on disk and
  // named by a command of the frontmatter hooks.PreToolUse of its role's agent definition, and by no
  // settings.json command (that would bind every session, not only the role).
  const allCommands = commandStrings.join('\n');
  let roleHookCount = 0;
  for (const e of roleEntries) {
    if (!e.hook) continue;
    roleHookCount++;
    const layerDir = sourceMode
      ? path.join(projectDirPath, e.layer)
      : path.join(stackDirPath, e.layer.replace(/^stack\//, ''));
    const agentFile = sourceMode ? path.join(layerDir, e.agent) : path.join(projectDirPath, e.dest.agent);
    const onDisk = fs.existsSync(path.join(layerDir, e.hook));
    let wired = false;
    try {
      const want = layerRoles.hookCommand(e);
      wired =
        fs.existsSync(agentFile) &&
        layerRoles.frontmatterPreToolUse(fs.readFileSync(agentFile, 'utf8')).some((item) => item.commands.includes(want));
    } catch (err) {
      foundLines.push(`invalid_agent_frontmatter\t${agentFile}: ${err.message}`);
      continue;
    }
    if (!onDisk) foundLines.push(formatFinding({ kind: 'missing_on_disk', file: e.hook }, agentFile, layerDir));
    else if (!wired) foundLines.push(formatFinding({ kind: 'orphan_on_disk', file: e.hook }, agentFile, layerDir));
    if (allCommands.includes(`${e.layer}/${e.hook}`)) {
      foundLines.push(formatFinding({ kind: 'layer_role_hook_in_settings', file: e.hook }, settingsPath, layerDir));
    }
  }
  if (roleHookCount > 0 && foundLines.length === 0) {
    okLines.push(`OK: ${roleHookCount} layer role hook(s) each exist in their layer and are wired in the frontmatter of their role's agent definition, none in ${settingsPath}\n`);
  }

  if (foundLines.length === 0) {
    for (const line of okLines) process.stdout.write(line);
    return;
  }

  for (const line of foundLines) {
    process.stdout.write(`FOUND: ${line}\n`);
  }
  process.stderr.write(`ERROR: ${foundLines.length} finding(s) — see FOUND lines above\n`);
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = {
  extractCommandStrings,
  extractHookRefs,
  extractRequireEdges,
  checkHooksWired,
};

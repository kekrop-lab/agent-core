#!/usr/bin/env node
// VENDORED from agent-core@v2.0.6 — do not edit here; open a task in agent-core
/*
 * commit-identity-guard — a PreToolUse hook on the Bash tool (#376). It
 * denies a `git commit` invocation whose statically-known
 * `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/
 * `GIT_COMMITTER_EMAIL` env vars are missing, or present but not a
 * username/email pair actually recorded in `.claude/project_params.md` §7's
 * own role table — catching a misattributed commit at the moment it costs a
 * re-exported env var instead of a red flag on the release-notes step and a
 * force-push the release checklist does not itself authorize (#376's own
 * measurement: two misattributions in one release, `kekrop-techwriter@
 * kekrop-lab` instead of `@kekrop.local` landing as commit af6ef89, and a
 * separate Coder-caught `@users.noreply.localhost` slip on #372 — caught by a
 * human or by the agent itself after the fact, never by a mechanism).
 *
 * WHY A PreToolUse HOOK, NOT A CI JOB — the decision `.claude/project_params.md`
 * §8 records in full; summarized here because this is "where the mechanism
 * is defined": #376 named exactly the same two channels #276 already chose
 * between for the closing-keyword class (`commit-message-guard.cjs`, this
 * hook's own sibling and structural model) and the answer is the same for
 * the same reason. A CI job over the merged commit range (the
 * `closing-keyword-guard` shape) only ever REPORTS after the fact — by the
 * time it runs, the misattributed commit already exists, and a spoiled
 * attribution, once pushed, is repairable only by a force-push, which
 * `.claude/workflow_overrides.md` §12's own release checklist does not
 * itself authorize. A `PreToolUse` hook PREVENTS instead: it intercepts the
 * actual `git commit` invocation before it ever runs, mechanically, the same
 * way `commit-message-guard.cjs` already does for a closing keyword — see
 * that hook's own header, "WHY A PreToolUse HOOK", for the fuller three-way
 * comparison (an MCP tool the role commits through was rejected there for
 * the same reason it is not reconsidered here: `git` is deliberately kept
 * OUTSIDE `tooling/mcp-gitlab/`, `gitlab-fence.cjs`'s own carve-out).
 *
 * WIRED UNCONDITIONALLY (bootstrap.sh, alongside `commit-message-guard.cjs`
 * and `bash-host-guard.cjs`) — deliberately NOT gated on `mcpJsonCommitted()`
 * the way `gitlab-fence.cjs`/`gitlab-secrets-file-fence.cjs` are, for the
 * identical reason `commit-message-guard.cjs`'s own header already states:
 * `git commit` was never meant to be an MCP tool call, so there is no
 * "adopted the replacement" condition to gate on — a misattributed commit is
 * a hazard for every consumer of this vendored `tooling` layer, adopted or
 * not.
 *
 * WHAT IT READS THE TABLE FROM — deliberately never a second, hand-copied
 * list. `.claude/project_params.md` §7 ("Agent identities") is this
 * project's OWN, per-project value set (host, ids, labels, gate commands,
 * identities — never process prose, see that file's own header) — a
 * consumer vendoring this layer has its own §7 with its own usernames and
 * domains. This hook therefore re-reads that file's own §7 section, live,
 * at check time (`parseIdentityTable()` below), rather than carrying any
 * literal username/email anywhere in this script — the SAME "one table, one
 * source" discipline this repository already applies to its shared
 * tokenizer (`shell-tokenize.cjs`, #204) and to `closing-keywords.cjs`'s own
 * `buildHitRegex()` (`commit-message-guard.cjs` never hand-copies the
 * keyword vocabulary either, see that hook's own header). A missing file, a
 * missing/renumbered §7 heading, or a section with nothing parseable (a
 * fresh consumer whose table is still `<...>` placeholders) is a DATA-SOURCE
 * failure, not a mechanism failure — this hook fails OPEN in that case,
 * exactly like `commit-message-guard.cjs` fails open when
 * `closing-keywords.cjs`/`closing-keyword-guard.sh` cannot be read (that
 * hook's own header, "Fail-open on every other unexpected path"): a guard
 * that blocks every commit because its OWN data source is temporarily
 * unreadable is worse than the misattribution class it exists to reduce.
 *
 * Table shape parsed (bounded, not a general Markdown parser):
 *   1. Every `|`-delimited row inside the §7 section (from the `## 7.`
 *      heading up to the next `## <digit>` heading, or end of file) whose
 *      THIRD cell contains an `@` — this is what tells a real identity row
 *      (`| Coder | \`kekrop-coder\` | \`kekrop-coder@kekrop.local\` | ... |`)
 *      apart from the header row (`Commit email`, no `@`) and the
 *      `|---|---|---|---|` separator row, with no need to match the header
 *      text itself (which a consumer could plausibly reword). Backticks are
 *      stripped from cell 2 (username) and cell 3 (email); a cell still
 *      carrying an unfilled `<...>` placeholder is skipped, not treated as a
 *      real identity.
 *   2. Every inline `` `name` / `email` `` pair anywhere else in the §7
 *      section text — this project's own Architect row is a bullet, not a
 *      table row (`**Architect:** \`kekrop-architect\` /
 *      \`kekrop-architect@kekrop.local\``), and the interactive session's
 *      own commits (when the Architect commits directly) are exactly as
 *      real a target for this class of defect as an execution role's.
 * Neither pass hardcodes a role name — a consumer's own §7 can add or rename
 * rows freely; this hook re-derives the valid set every time it runs, never
 * once at load time, so a table edit takes effect on the very next `git
 * commit` with no hook restart needed (there is no cache here for
 * `.claude/tooling/mcp-gitlab/server.cjs`'s own `require()`-cache caveat,
 * `.claude/field-notes.md` §12, to apply to).
 *
 * WHAT IS CHECKED, per recognized `git commit` occurrence: all four vars
 * must be present (a role never relies on an ambient/global git identity —
 * `git config user.*` is itself prohibited in a shared checkout,
 * `.claude/field-notes.md` §7 — so "missing" is exactly as real a hazard as
 * "wrong"), and `GIT_AUTHOR_NAME`+`GIT_AUTHOR_EMAIL` must be a pair actually
 * recorded together in the table (never a username from one row paired with
 * an email from another), independently for `GIT_COMMITTER_*` too — #376's
 * own scope line ("Do not widen the check beyond author/committer
 * conformance to the recorded table") asks for exactly this, no more.
 *
 * Reused, never restated:
 *   - `./shell-tokenize.cjs` for quote-aware, order-sensitive command
 *     parsing — the SAME shared tokenizer every hook in this family already
 *     consumes (#204).
 *   - `./command-resolve.cjs` for wrapper resolution (`env`, a bare `(...)`
 *     subshell, `nice`/`nohup`/`command`/`xargs`/`timeout`/`exec`) once this
 *     hook's OWN leading-assignment capture (below) has already stripped the
 *     assignment tokens it actually needs the VALUES of — `resolveCommand()`
 *     itself discards assignment values, it only tells the caller what
 *     command is ultimately run, so this hook captures the four identity
 *     vars itself, BEFORE handing the remainder to `resolveCommand()`.
 *
 * Segment/recursion shape — modeled directly on `commit-message-guard.cjs`'s
 * own `collectGitCommitMessages()` (same task, "recognize every `git commit`
 * in this command string, wrapped or not"), crossed with `glab-identity.cjs`'s
 * own `export`-scoping discipline (same task, "track an inline credential
 * across segments of one command string"):
 *   - A standalone `export NAME=value ...` segment updates a running
 *     "exported so far" map for the FOUR identity vars only, persisting
 *     forward to later segments of the SAME command string (never backward,
 *     never across a separate Bash tool call — env vars do not persist
 *     across tool calls either way). A bare `export NAME` with no `=value`
 *     on the SAME token contributes nothing (this hook cannot know what
 *     value an already-set shell variable holds) — the safe direction, since
 *     "unknown" reads as "not found" for that var, which is the deny-leaning
 *     outcome, not a false allow.
 *   - A segment that resolves (via `command-resolve.cjs`, after this hook's
 *     own leading-assignment capture) to `git [<global opts>] commit
 *     [<args>]` is a recognized occurrence: its effective identity is the
 *     running exported map, OVERRIDDEN by any of the four vars this
 *     segment's OWN leading `NAME=value` prefix set (a prefix on the command
 *     itself always wins over an earlier `export`, matching real shell
 *     semantics for one child process's environment).
 *   - `sh -c`/`bash -c`/`eval` wrapped strings, and `$(...)`/backtick
 *     substitution bodies, are recursed into exactly like
 *     `commit-message-guard.cjs` already does, bounded by the shared
 *     `MAX_RECURSION_DEPTH`. The exported map does NOT carry across a
 *     recursion boundary — each recursive call starts with an empty one —
 *     the SAME deliberate simplification `glab-identity.cjs`'s own header
 *     already documents and accepts for its own substitution recursion: real
 *     subshells DO inherit an exported variable, but the only consequence of
 *     not modeling that here is a possible OVER-cautious deny, never a new
 *     false allow.
 *   - An assignment passed as one of a WRAPPER's own arguments rather than
 *     as a shell prefix before the wrapper word (`env GIT_AUTHOR_NAME=x git
 *     commit ...`, as opposed to `GIT_AUTHOR_NAME=x env git commit ...`) is
 *     NOT captured — a stated, accepted gap, not an oversight: this hook's
 *     own leading-assignment capture runs once, before the FIRST non-
 *     assignment token, and does not additionally parse a resolved
 *     wrapper's own argument list for a second round of assignments nested
 *     inside it. The after-the-fact release-notes step remains the backstop
 *     for this one shape, exactly as it was before this Task existed.
 *
 * Module load failure (`shell-tokenize.cjs`/`command-resolve.cjs` missing) —
 * fails OPEN here, unlike `commit-message-guard.cjs`'s own narrower
 * fail-CLOSED leg for the identical case. That fail-closed leg was earned at
 * #276 rework r2 by a live Reviewer measurement specific to THAT hook (a
 * deleted `command-resolve.cjs` silently disabled the whole closing-keyword
 * check); no equivalent measurement exists yet for this hook, and this
 * project's own established default for every OTHER hook in this family
 * (`glab-identity.cjs`, `bash-host-guard.cjs`) is fail-open on a load
 * failure — a guard that can itself block every `git commit` in a session
 * over its own missing dependency is worse than the class of defect it
 * exists to reduce. Revisit this leg specifically if a future rework round
 * measures a live bypass through it, the same way #276 rework r2 did for its
 * sibling.
 *
 * Fail-open on every other unexpected path — same discipline as the rest of
 * this hook family: wrong tool, malformed stdin, an unreadable/unparsable
 * `.claude/project_params.md`, a §7 section with nothing parseable in it, or
 * an exception anywhere in this hook's own matching logic.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

let commandResolve;
try {
  commandResolve = require('./command-resolve.cjs');
} catch {
  commandResolve = null;
}

// The four vars this hook cares about — see the header comment, "WHAT IS
// CHECKED". Never widened to any other env var (#376's own boundary line).
const IDENTITY_VARS = new Set([
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
]);

function allow() {
  process.exit(0);
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Best-effort `cygpath -w <p>` — see `commit-message-guard.cjs`'s own
 * identically-named helper for the full rationale (MSYS mount table,
 * `/tmp` special mount). Returns `null`, never throws, on any failure.
 */
function tryCygpathW(p) {
  try {
    const out = execFileSync('cygpath', ['-w', p], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    const trimmed = out.replace(/\r?\n$/, '');
    return trimmed === '' ? null : trimmed;
  } catch {
    return null;
  }
}

/**
 * Translates an MSYS-style absolute path to its native form so Node's own
 * `fs` module can read it — a no-op off Windows and for a relative path. See
 * `commit-message-guard.cjs`'s own identically-named helper for the full
 * contract; duplicated here (a small, self-contained path utility, not the
 * identity TABLE this hook's own header says never to duplicate) since
 * neither hook exports helpers for the other to `require()`.
 */
function toNativePath(p) {
  if (process.platform !== 'win32') return p;
  if (!p.startsWith('/')) return p;
  const viaCygpath = tryCygpathW(p);
  if (viaCygpath !== null) return viaCygpath;
  const m = /^\/([A-Za-z])(\/.*)?$/.exec(p);
  if (!m) return p;
  return m[1].toUpperCase() + ':' + (m[2] || '/');
}

/**
 * Parses `.claude/project_params.md` §7 ("Agent identities") into a list of
 * `{username, email}` pairs — see the header comment, "Table shape parsed",
 * for the exact bounded rules. Returns `[]` (never throws) when the §7
 * heading is absent, or when it is present but nothing in it parses as a
 * real identity — the caller treats an empty list as a data-source failure
 * and fails open, exactly like `commit-message-guard.cjs` does for a missing
 * `closing-keywords.cjs`.
 */
function parseIdentityTable(text) {
  const headingMatch = /^##\s+7\./m.exec(text);
  if (!headingMatch) return [];
  const rest = text.slice(headingMatch.index);
  const nextHeadingMatch = /\n##\s+\d/.exec(rest.slice(1));
  const section = nextHeadingMatch ? rest.slice(0, nextHeadingMatch.index + 1) : rest;

  const pairs = [];
  const seen = new Set();

  const addPair = (username, email) => {
    if (!username || !email) return;
    if (/[<>]/.test(username) || /[<>]/.test(email)) return; // unfilled `<...>` placeholder
    const key = username + ' ' + email;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ username, email });
  };

  // Pass 1 — pipe-table rows whose THIRD cell carries an `@` (see header
  // comment, item 1, for why this is the identity-row signal rather than
  // matching the header text itself).
  for (const line of section.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|')) continue;
    const rawCells = trimmed.split('|');
    // Drop the empty leading/trailing cells a `|`-bounded row always
    // produces (`"| a | b |".split("|")` -> `["", " a ", " b ", ""]`).
    const cells = rawCells.slice(1, rawCells.length - 1).map((c) => c.trim());
    if (cells.length < 3) continue;
    const email = cells[2].replace(/`/g, '').trim();
    if (!email.includes('@')) continue;
    const username = cells[1].replace(/`/g, '').trim();
    addPair(username, email);
  }

  // Pass 2 — inline `` `name` / `email` `` pairs elsewhere in the section
  // (see header comment, item 2 — this project's own Architect bullet).
  const inlineRe = /`([^`\s]+)`\s*\/\s*`([^`\s]+@[^`\s]+)`/g;
  let m;
  while ((m = inlineRe.exec(section)) !== null) {
    addPair(m[1], m[2]);
  }

  return pairs;
}

/**
 * Reads and parses `.claude/project_params.md` §7 against `cwdInput` (the
 * hook payload's own `cwd`). Returns `[]` — never throws — on any read/parse
 * failure; the caller treats that as a data-source failure and fails open.
 */
function loadIdentityTable(cwdInput) {
  try {
    const nativeCwd = toNativePath(cwdInput);
    const resolved = path.resolve(nativeCwd, '.claude', 'project_params.md');
    const text = fs.readFileSync(resolved, 'utf8');
    return parseIdentityTable(text);
  } catch {
    return [];
  }
}

function pairIsValid(table, name, email) {
  return table.some((row) => row.username === name && row.email === email);
}

/**
 * Resolves the index, among `gitArgs` (the words after the `git` token
 * itself), past `git`'s own GLOBAL options up to and including the literal
 * word `commit` — returns `true` when reached, `false` otherwise. Mirrors
 * `commit-message-guard.cjs`'s own `findCommitArgs()` global-option skip
 * exactly (deliberately narrow, fails open — i.e. "not a commit" — on any
 * global-option shape it does not recognize), but this hook only needs the
 * boolean, never `commit`'s own argument list.
 */
function hasCommitSubcommand(gitArgs) {
  let i = 0;
  while (i < gitArgs.length) {
    const t = gitArgs[i];
    if (t === '-C' || t === '-c') {
      i += 2;
      continue;
    }
    if (t.startsWith('--') && t.includes('=')) {
      i += 1;
      continue;
    }
    if (t.startsWith('-')) {
      i += 1;
      continue;
    }
    break;
  }
  return i < gitArgs.length && gitArgs[i] === 'commit';
}

/**
 * Recognizes `git [<global opts>] commit [<args>]` at the start of `tokens`
 * (one already-tokenized segment) and, when it matches, returns this
 * segment's OWN leading `NAME=value` identity-var assignments (captured
 * BEFORE `command-resolve.cjs`'s own wrapper resolution runs, since that
 * resolution discards assignment values — see the header comment,
 * "Reused, never restated"). Returns `null` when the segment does not
 * resolve to a `git commit` invocation at all.
 */
function resolveGitCommitSegment(tokens) {
  if (!commandResolve || !shellTokenize) return null;
  const stripped = commandResolve.stripBareSubshellParens(tokens);

  const assignments = new Map();
  let i = 0;
  while (i < stripped.length && shellTokenize.ENV_ASSIGN_RE.test(stripped[i])) {
    const eq = stripped[i].indexOf('=');
    const name = stripped[i].slice(0, eq);
    if (IDENTITY_VARS.has(name)) assignments.set(name, stripped[i].slice(eq + 1));
    i += 1;
  }
  const rest = stripped.slice(i);
  if (rest.length === 0) return null; // bare assignment(s), no command

  const { command, args } = commandResolve.resolveCommand(rest);
  if (command === null) return null;
  if (shellTokenize.commandBasename(command) !== 'git') return null;
  if (!hasCommitSubcommand(args)) return null;

  return { assignments };
}

/**
 * Walks every segment of `commandText`, collecting one `Map` (of whichever
 * of the four identity vars were determinable) per recognized `git commit`
 * occurrence — directly, or nested inside a `sh -c`/`eval` wrapper's own
 * inner string, or a `$(...)`/backtick substitution body, recursively, up to
 * `MAX_RECURSION_DEPTH` — see the header comment, "Segment/recursion shape",
 * for the full account of why the exported map resets at each recursion
 * boundary.
 */
function collectGitCommitOccurrences(commandText, depth, outOccurrences) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);
  const exportedMap = new Map();

  for (const segment of segments) {
    if (segment.length > 0 && segment[0] === 'export') {
      for (let k = 1; k < segment.length; k++) {
        const t = segment[k];
        const eq = t.indexOf('=');
        if (eq > 0) {
          const name = t.slice(0, eq);
          if (IDENTITY_VARS.has(name)) exportedMap.set(name, t.slice(eq + 1));
        }
      }
      continue;
    }

    const resolved = resolveGitCommitSegment(segment);
    if (resolved) {
      const effective = new Map(exportedMap);
      for (const [k, v] of resolved.assignments) effective.set(k, v);
      outOccurrences.push(effective);
      continue;
    }

    if (depth >= commandResolve.MAX_RECURSION_DEPTH) continue;
    const { command, args } = commandResolve.resolveCommand(segment);
    if (command === null) continue;
    const base = shellTokenize.commandBasename(command);

    if (commandResolve.SHELL_WRAPPERS.has(base)) {
      const cIdx = commandResolve.findShellDashC(args);
      if (cIdx === -1 || cIdx + 1 >= args.length) continue;
      collectGitCommitOccurrences(args[cIdx + 1], depth + 1, outOccurrences);
      continue;
    }

    if (commandResolve.EVAL_WRAPPERS.has(base)) {
      const evalString = commandResolve.evalOperandString(args);
      if (evalString !== null) collectGitCommitOccurrences(evalString, depth + 1, outOccurrences);
    }
  }

  if (depth < commandResolve.MAX_RECURSION_DEPTH) {
    for (const body of shellTokenize.collectSubstitutions(tokens)) {
      collectGitCommitOccurrences(body, depth + 1, outOccurrences);
    }
  }
}

function denyMessage(problems, occurrence) {
  const g = (name) => occurrence.get(name) || '<unset>';
  const found =
    `AUTHOR_NAME=${g('GIT_AUTHOR_NAME')} AUTHOR_EMAIL=${g('GIT_AUTHOR_EMAIL')} ` +
    `COMMITTER_NAME=${g('GIT_COMMITTER_NAME')} COMMITTER_EMAIL=${g('GIT_COMMITTER_EMAIL')}`;
  return (
    "**Blocked: `git commit` identity does not match this project's recorded role table.** " +
    'This project never sets `git config user.*` (a shared `.git/config` across every worktree, ' +
    '`.claude/field-notes.md` §7) — commit identity comes ONLY from `GIT_AUTHOR_NAME`/' +
    '`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL`, exported (or prefixed) inline ' +
    'in the SAME command string as this `git commit`, set to the exact username/email pair ' +
    'recorded for your role in `.claude/project_params.md` §7. A spoiled attribution, once pushed, ' +
    'is repairable only by a force-push the release checklist does not itself authorize (#377). ' +
    'Problem(s): ' +
    problems.join('; ') +
    '. Found: ' +
    found +
    '. Retry with all four vars set to a matching row from §7.'
  );
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const toolName = input && input.tool_name;
  if (toolName !== 'Bash') return allow();

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  // Module load failure fails OPEN here — see the header comment, "Module
  // load failure", for why this differs from commit-message-guard.cjs's own
  // narrower fail-CLOSED leg for the identical case.
  if (!shellTokenize || !commandResolve) return allow();

  const occurrences = [];
  try {
    collectGitCommitOccurrences(command, 0, occurrences);
  } catch {
    return allow();
  }
  if (occurrences.length === 0) return allow();

  const cwdInput =
    (typeof input.cwd === 'string' && input.cwd !== '' && input.cwd) ||
    process.env.CLAUDE_PROJECT_DIR ||
    process.cwd();

  const table = loadIdentityTable(cwdInput);
  if (table.length === 0) return allow(); // data-source failure — see header comment

  for (const occ of occurrences) {
    const problems = [];

    const authorName = occ.get('GIT_AUTHOR_NAME');
    const authorEmail = occ.get('GIT_AUTHOR_EMAIL');
    if (!authorName || !authorEmail) {
      problems.push('GIT_AUTHOR_NAME/GIT_AUTHOR_EMAIL not both set inline');
    } else if (!pairIsValid(table, authorName, authorEmail)) {
      problems.push(`author ${authorName} <${authorEmail}> does not match any recorded role identity`);
    }

    const committerName = occ.get('GIT_COMMITTER_NAME');
    const committerEmail = occ.get('GIT_COMMITTER_EMAIL');
    if (!committerName || !committerEmail) {
      problems.push('GIT_COMMITTER_NAME/GIT_COMMITTER_EMAIL not both set inline');
    } else if (!pairIsValid(table, committerName, committerEmail)) {
      problems.push(`committer ${committerName} <${committerEmail}> does not match any recorded role identity`);
    }

    if (problems.length > 0) return deny(denyMessage(problems, occ));
  }

  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every `git commit`.
  allow();
}

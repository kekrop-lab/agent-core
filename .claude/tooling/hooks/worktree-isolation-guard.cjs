#!/usr/bin/env node
// VENDORED from agent-core@v2.0.11 — do not edit here; open a task in agent-core
/*
 * worktree-isolation-guard — a PreToolUse hook on the Bash tool (Task #356).
 * `.claude/field-notes.md` §7 already states the rule in prose: more than
 * one repo-writing session sharing a single (non-worktree) working copy
 * will collide, and a dispatched sub-session must never switch branches,
 * stash, or reset the shared checkout. Before this hook, that rule lived
 * ONLY as instruction text — nothing mechanical stopped a dispatched role
 * from doing it anyway. It was hit live (Task #356's own incident report,
 * the #354 + #355 run): two sub-sessions dispatched into the SAME shared
 * checkout, one of them switched it onto a foreign branch and committed
 * there while the other was still writing uncommitted work into the same
 * tree. The Coder on that run noticed and escalated instead of committing
 * — "stop and escalate, never fix branch state yourself" is exactly the
 * behaviour this hook now enforces mechanically, for the git-level moves
 * that reproduce the incident: `checkout`, `switch`, `stash`, `reset`, and
 * a force-moving `branch -f`/`--force`.
 *
 * **Deliberately scoped to a DISPATCHED EXECUTION ROLE, never the
 * Architect's own interactive session.** Recovering from exactly this kind
 * of corruption is the Architect's own job (`architect/SKILL.md` §1 — it
 * does not write production code, but untangling a shared checkout after
 * an incident is not "writing production code"; the #354/#355 incident was
 * in fact recovered by hand, by the Architect, using these same git verbs).
 * Blocking the Architect's own session here would remove the one recovery
 * path this project actually has. A `PreToolUse` hook's payload carries no
 * field that names which role issued a given Bash call (`gitlab-fence.cjs`'s
 * own header calls this out directly, for the same reason it is
 * "deliberately session-type-blind") — so this hook reuses the SAME
 * mechanism `session-hygiene.cjs` already relies on for an analogous
 * problem: every role, the Architect included, stamps a `[Claude Log |
 * <Role>]` banner exactly once, into the shared transcript a dispatched
 * sub-session and its dispatching session both write into
 * (`workflow.md` §10/§11 — "a sub-session shares the dispatching session's
 * transcript lineage"). The LAST such banner appearing anywhere in the
 * transcript before this call is read as "whichever role is currently
 * active" — the same reading `session-hygiene.cjs` already trusts for its
 * own, differently-shaped check. This is a best-effort heuristic, not a
 * proof: two sub-sessions dispatched in genuine parallel can interleave
 * their banners in the shared transcript file, so the LAST one is not
 * guaranteed to belong to the session that issued THIS particular call.
 * The direction that ambiguity is resolved is fail-CLOSED here (deny),
 * deliberately, since the alternative is silently reproducing the very
 * incident this hook exists to catch.
 *
 * **The other half of the check: is this call's own cwd the MAIN
 * checkout, or a worktree of its own?** A role working inside a linked
 * worktree it was given is doing exactly what this project asks — none of
 * these git verbs is denied there, whatever role issued them. Resolved the
 * same way `field-notes.md` §7 / `project_params.md` §3 already resolve a
 * role's own PAT path from a worktree: `git rev-parse --path-format=
 * absolute --git-common-dir` names the SAME `.git` directory from the main
 * checkout and from every linked worktree alike; its parent is the main
 * checkout's own root. `git rev-parse --show-toplevel` names the CURRENT
 * call's own working-tree root. Equal (case-insensitively — a Windows
 * checkout) means this call is running directly in the main checkout, not
 * a worktree of its own.
 *
 * **A project whose own concurrency model is "serialize in the shared
 * checkout, no worktree at all" (`project_params.md` §3's own documented
 * fallback) still needs an active dispatch's git checkout of ITS OWN task
 * branch to succeed.** That case is not this hook's problem to solve: this
 * hook denies `checkout`/`switch`/`stash`/`reset` UNCONDITIONALLY — there is
 * no `-b`/no-force-flag carve-out for `checkout` the way there is for
 * `branch`. `git checkout -b <branch>` (the normal task-branch-setup form)
 * is denied exactly like a mid-flight branch-state MOVE, even though it only
 * CREATES a ref rather than force-moving one; the force-flag exception below
 * exists ONLY for the separate `branch` subcommand (`-f`/`--force`), never
 * for `checkout`. This is not a gap: every execution role's own agent-def
 * (`core/agents/*.md`) already forbids it from switching branches at all,
 * "whether or not the dispatch prompt repeats it" — the working tree a role
 * is given arrives already on its task branch, prepared by the Architect in
 * the shared checkout or by `git worktree add -b <branch>` (a `worktree`
 * subcommand, untouched by this hook's own `checkout`/`switch`/`stash`/
 * `reset`/`branch -f` set) for an isolated dispatch. A project on the
 * serialize fallback that needs a dispatched role to run
 * `git checkout -b <branch>` itself is asking it to violate that
 * pre-existing invariant regardless of this hook; the unconditional deny
 * here simply enforces mechanically what the invariant already required. A
 * project on that fallback that hits a false positive here is, by this
 * hook's own reading of `workflow.md` §11, already outside the
 * recorded-isolation precondition a project must satisfy before it may
 * claim worktree isolation at all — see `workflow_overrides.md` §11 for how
 * such a project records its own deviation.
 *
 * Command parsing — SHARED with `gitlab-fence.cjs` / `bash-host-guard.cjs` /
 * `commit-message-guard.cjs`: `shell-tokenize.cjs` (tokenizer) and
 * `command-resolve.cjs` (env/wrapper/`sh -c`/`eval` resolution), never a
 * bespoke regex over the raw command string — the exact discipline Task
 * #356 asked for. `require()`d the same defensive way as those siblings:
 * inside a try/catch that FAILS OPEN if either module is missing or throws
 * at load time (`bash-host-guard.cjs`'s own precedent, not
 * `gitlab-fence.cjs`'s stricter fail-closed one — this hook protects a
 * recoverable workflow-corruption property, not a hard credential/security
 * boundary, so a broken guard here must not block every Bash call in every
 * session).
 *
 * Here-doc body recursion (#397) — CLOSED, no longer an accepted gap:
 * `evaluateCommandString()` below also recurses into every here-doc body
 * `shell-tokenize.cjs`'s `collectHeredocs()` surfaces at each level, through
 * the SAME function, combined with the substitution recursion under ONE
 * bound check — the exact class #388 already closed in `gitlab-fence.cjs`
 * (see that hook's own header, "Here-doc body recursion") and #381 closed
 * in `git-bans-guard.cjs` first: `sh <<EOF ... EOF`/`bash <<'EOF' ... EOF`
 * feeds its script from stdin, never via `-c`, so a mutating `git
 * checkout`/`switch`/`stash`/`reset`/`branch -f` hidden in such a body
 * reached the shared checkout unimpeded before this Task, exactly like it
 * would if typed directly.
 *
 * Fails OPEN (allows) on: unparsable stdin JSON, a missing/absent
 * `tool_input.command`, a missing/unreadable transcript (no way to
 * determine the active role), and a `git rev-parse` call that itself fails
 * (not a git repo at this cwd, `git` not on PATH — already a hard
 * `tooling`-layer precondition elsewhere, so this is a defensive fallback,
 * not an expected path). None of these is the property this hook actually
 * protects failing to hold — they are "cannot determine", and "cannot
 * determine" allows, exactly like every sibling in this hook family.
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

// Same seven role tokens session-hygiene.cjs recognizes in a banner; the
// six EXECUTION roles are everything but Architect — see the header
// comment ("Deliberately scoped to a DISPATCHED EXECUTION ROLE").
const BANNER_RE = /\[Claude Log \| ([A-Za-z]+)\]/g;
const KNOWN_ROLES = new Set(['Architect', 'Coder', 'QA', 'Reviewer', 'Runner', 'TechWriter', 'DevOps']);
const EXECUTION_ROLES = new Set(['Coder', 'QA', 'Reviewer', 'Runner', 'TechWriter', 'DevOps']);

/**
 * Pull every assistant-authored text block out of one parsed transcript
 * entry. Duplicated from `session-hygiene.cjs` rather than required from
 * it — that file has no `module.exports` (it is a standalone script, not a
 * library), and this is a small, self-contained piece of logic, the same
 * "duplicate rather than couple to a non-library sibling" call
 * `gitlab-secrets-file-fence.cjs` already made for its own regex.
 */
function assistantText(entry) {
  if (!entry || entry.type !== 'assistant' || !entry.message) return '';
  const content = entry.message.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
}

/**
 * The LAST `[Claude Log | <Role>]` banner found anywhere in
 * `transcriptPath`, read as "whichever role is currently active" — see the
 * header comment for the full reasoning and its known best-effort limit.
 * Returns `null` when the transcript is missing/unreadable/unparsable, or
 * carries no recognized banner at all.
 */
function resolveActiveRole(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return null;
  if (!fs.existsSync(transcriptPath)) return null;
  let raw;
  try {
    raw = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return null;
  }
  let lastRole = null;
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let entry;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const text = assistantText(entry);
    if (!text) continue;
    let m;
    BANNER_RE.lastIndex = 0;
    while ((m = BANNER_RE.exec(text)) !== null) {
      if (KNOWN_ROLES.has(m[1])) lastRole = m[1];
    }
  }
  return lastRole;
}

/** One `git rev-parse ...` call from `cwd`; `null` on any failure (not a repo, `git` unavailable, ...). */
function runGitRevParse(args, cwd) {
  try {
    return execFileSync('git', ['rev-parse', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * `true` when `cwd` resolves into the MAIN checkout (not a linked worktree
 * of its own); `false` when it resolves into a linked worktree; `null` when
 * either `git rev-parse` call failed (unknown — caller treats this as
 * allow, see the header comment's "Fails OPEN" list).
 */
function isMainCheckout(cwd) {
  const commonDir = runGitRevParse(['--path-format=absolute', '--git-common-dir'], cwd);
  const topLevel = runGitRevParse(['--show-toplevel'], cwd);
  if (commonDir === null || topLevel === null) return null;
  const mainRoot = path.resolve(path.dirname(commonDir)).toLowerCase();
  const currentRoot = path.resolve(topLevel).toLowerCase();
  return mainRoot === currentRoot;
}

// The git verbs Task #356 named, at minimum, as reproducing the incident:
// switching the working tree's branch, or moving/discarding its state.
const MUTATING_GIT_SUBCOMMANDS = new Set(['checkout', 'switch', 'stash', 'reset']);

/**
 * `true` when `gitArgs` (the tokenized argument list AFTER the resolved
 * command word `git` itself) invokes one of `MUTATING_GIT_SUBCOMMANDS`, or
 * `branch` with a force-moving `-f`/`--force` flag anywhere among its own
 * arguments. Skips a small, non-exhaustive set of git's own global flags
 * that can precede the subcommand (`-C <path>`, `-c <name>=<value>`, any
 * other leading `-`-prefixed token) — a KNOWN, ACCEPTED gap for a global
 * flag shape this does not recognize (e.g. `git -C <other-repo> checkout
 * ...`, which genuinely targets a DIFFERENT repository than `cwd`'s own):
 * this hook errs toward under-denying on an unrecognized global-flag shape,
 * the same direction `bash-host-guard.cjs` already documents for its own,
 * differently-shaped case.
 */
function isMutatingGitInvocation(gitArgs) {
  let i = 0;
  while (i < gitArgs.length) {
    const a = gitArgs[i];
    if (a === '-C' || a === '-c' || a === '--work-tree' || a === '--git-dir') {
      i += 2; // these take a separate value token
      continue;
    }
    if (a.startsWith('-')) {
      i += 1;
      continue;
    }
    break;
  }
  const subcommand = gitArgs[i];
  if (subcommand === undefined) return false;
  if (MUTATING_GIT_SUBCOMMANDS.has(subcommand)) return true;
  if (subcommand === 'branch') {
    return gitArgs.slice(i + 1).some((a) => a === '-f' || a === '--force');
  }
  return false;
}

function denyMessage(subject) {
  return (
    '**Blocked: this `git ' + subject + '` call would mutate the shared checkout\'s branch state ' +
    'while a dispatched execution role\'s own session is active (Task #356).** `.claude/field-notes.md` ' +
    '§7: a linked worktree (or a role\'s own dispatch) never switches branches, stashes, or resets the ' +
    'shared checkout — that corrupts whatever the checkout\'s actual owner is doing. Do exactly what the ' +
    'Coder on the #354/#355 incident did when it hit this: STOP, do not mutate anything here, and return ' +
    'the situation as your final message for the Architect to escalate — never "fix" branch state ' +
    'yourself. If this dispatch genuinely needs its own writable checkout, that is a missing worktree to ' +
    'raise, not a reason to run this command against the shared one.'
  );
}

/**
 * Evaluates one already-tokenized segment. Returns a deny message or
 * `null`. `depth` bounds the `sh -c`/`bash -c`/`eval` recursion, same
 * discipline and same shared bound (`commandResolve.MAX_RECURSION_DEPTH`)
 * as `gitlab-fence.cjs`/`bash-host-guard.cjs`.
 */
function checkSegment(segment, depth) {
  const { command, args } = commandResolve.resolveCommand(segment);
  if (command === null) return null;
  const base = shellTokenize.commandBasename(command);

  if (base === 'git' && isMutatingGitInvocation(args)) {
    return denyMessage(args.join(' '));
  }

  if (commandResolve.SHELL_WRAPPERS.has(base)) {
    const cIdx = commandResolve.findShellDashC(args);
    if (cIdx !== -1 && cIdx + 1 < args.length) {
      // Fail CLOSED at the bound: see command-resolve.cjs's own
      // header, "Recursion bound — fail CLOSED, not open". No hook in this
      // family opts out, this one included, despite this guard's own
      // narrower "not a hard security boundary" posture elsewhere (header
      // comment) — that posture is about WHO it scopes to (a dispatched
      // execution role only), not about silently under-inspecting content
      // it does look at.
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = evaluateCommandString(args[cIdx + 1], depth + 1);
      if (nested !== null) return nested;
    }
  }

  if (commandResolve.EVAL_WRAPPERS.has(base)) {
    const evalString = commandResolve.evalOperandString(args);
    if (evalString !== null) {
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = evaluateCommandString(evalString, depth + 1);
      if (nested !== null) return nested;
    }
  }

  return null;
}

/** Evaluates one command-line string, top-level or a `-c`/`eval` recursion. */
function evaluateCommandString(commandText, depth) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);
  for (const segment of segments) {
    const verdict = checkSegment(segment, depth);
    if (verdict !== null) return verdict;
  }

  // Fail CLOSED, not open, once the bound is reached with a
  // substitution or here-doc body still left uninspected; when neither is
  // present at this level, hitting the bound denies nothing (see
  // command-resolve.cjs's own header for the full decision). #397 adds the
  // here-doc leg, combined with the substitution leg under this SAME bound
  // check (see the header comment, "Here-doc body recursion").
  const substitutions = shellTokenize.collectSubstitutions(tokens);
  const heredocs = shellTokenize.collectHeredocs(tokens);
  if (substitutions.length > 0 || heredocs.length > 0) {
    if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
    for (const body of substitutions) {
      const verdict = evaluateCommandString(body, depth + 1);
      if (verdict !== null) return verdict;
    }
    for (const heredoc of heredocs) {
      const verdict = evaluateCommandString(heredoc.body, depth + 1);
      if (verdict !== null) return verdict;
    }
  }
  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  // Cannot parse commands at all — fail open (header comment: this hook's
  // guard is not a hard security boundary, unlike gitlab-fence.cjs's).
  if (!shellTokenize || !commandResolve) return allow();

  // Only a dispatched EXECUTION role is in scope — never the Architect's
  // own interactive session (header comment).
  const activeRole = resolveActiveRole(input.transcript_path);
  if (!activeRole || !EXECUTION_ROLES.has(activeRole)) return allow();

  const cwd =
    (typeof input.cwd === 'string' && input.cwd !== '' && input.cwd) ||
    process.env.CLAUDE_PROJECT_DIR ||
    process.cwd();

  const mainCheckout = isMainCheckout(cwd);
  if (mainCheckout !== true) return allow(); // false (own worktree) or null (unknown) both allow

  const verdict = evaluateCommandString(command, 0);
  if (verdict !== null) return deny(verdict);
  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every Bash call.
  allow();
}

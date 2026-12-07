#!/usr/bin/env node
// VENDORED from agent-core@v2.49.0 — do not edit here; open a task in agent-core
/*
 * script-allowlist-guard — a PreToolUse hook on the Bash and PowerShell tools
 * (Task #438, Issue #433's "allowlist, not denylist" move; PowerShell since
 * #903 - see the PowerShell section above `mainPowerShell()`: the same
 * allowlist on the commands the shared PowerShell tokenizer resolves, and a
 * PowerShell command it cannot analyse is DENIED, where the Bash path fails
 * open). Denies an attempt to run a
 * script this project has classified as never-run-by-an-agent, and permits
 * the declared session-run set — the reverse of every prior guard in this
 * family, which denies a NAMED shape and allows everything else by default.
 * This one allows a NAMED shape (a script whose own header marks it
 * `agent-facing`/`hybrid`) and denies everything else, INCLUDING a script
 * this guard has simply never heard of. A script added later is denied
 * until someone writes it into its own header — an addition that is a diff
 * a reviewer sees. Getting around a denylist leaves no trace; getting
 * around an allowlist requires writing down that you did.
 *
 * THE THREAT MODEL, STATED HONESTLY (Task #438's own deliverable, not
 * commentary — read this before assuming more coverage than exists):
 *
 *   - This guard catches CONFUSION AND DRIFT: a role that misread an
 *     instruction and ran a script meant only for CI or only for a human at
 *     a terminal; a script invoked out of its intended context; a NEW
 *     script nobody has classified yet, run by mistake before anyone wrote
 *     its header marker.
 *   - This guard does NOT catch a session that DELIBERATELY works around
 *     it — writes a wrapper script that in turn runs a fenced one, pipes a
 *     fenced script's contents into a shell's stdin from a file this guard
 *     never resolves as a script invocation, copies a fenced script's body
 *     into an inline `-c`/`eval` string edited just enough to read
 *     differently, or renames/relocates a copy of a denied script outside
 *     the one directory shape this guard recognizes. **That hole cannot be
 *     closed by heuristics over shell text** — this is the exact same
 *     concession `gitlab-fence.cjs`'s own header already makes for shell
 *     variable expansion (its `SECRETS_PATH_RE` note): a `PreToolUse` hook
 *     reads a command LINE, never the intent behind it, and no amount of
 *     pattern-matching turns a text scanner into a judge of intent. This
 *     header does not offer a partial mitigation for that hole and does not
 *     pretend one exists — doing so would make a reader trust coverage this
 *     guard does not have, which is worse than admitting the gap plainly.
 *
 * WHAT THIS GUARD GOVERNS — narrowly, on purpose. Only an invocation that
 * resolves to a script sitting DIRECTLY inside a directory literally named
 * `tooling` at the project root, OR directly inside `.claude/tooling` (the
 * vendored mirror every consumer actually has), with a `.sh` or `.cjs`
 * extension — exactly the file set Task #445 put a `Classified` marker
 * into, and exactly the set that excludes everything else:
 * `tooling/hooks/**` (wired by explicit name in `settings.json`, never
 * invoked ad hoc), `tooling/mcp-gitlab/**` (launched by the MCP config, not
 * a script an agent runs), `tooling/commands/**` (markdown, never
 * executed), and `scripts/**` at the repository root (this project's own
 * CI-publish tier, a separate surface with its own credential-boundary
 * story — Task #436 — not this Task's scope). A script anywhere else —
 * `tests/*.test.sh`, a role's own scratch script, anything under
 * `scripts/` — is simply not this guard's concern and passes through
 * unexamined, exactly as it did before this Task.
 *
 * **"AT THE PROJECT ROOT" MEANS EVERY CHECKOUT'S OWN ROOT, MAIN OR
 * WORKTREE ALIKE (Task #547 rework round 1, closing a defect the bucket
 * added in round 1 exposed rather than merely inherited).** A linked
 * worktree under `.claude/worktrees/<name>/` is a FULL checkout — every
 * tracked `tooling/`/`.claude/tooling/` file physically exists there too,
 * nested one level deeper. `governedRelativePath()` originally recognized
 * ONLY the un-nested shape (`tooling/<file>` or `.claude/tooling/<file>`,
 * relative to `projectDir`, which is pinned to the MAIN checkout — see
 * "architect-only" below): a RELATIVE script invocation from a Bash call
 * whose own cwd already sits inside a worktree resolves, by ordinary
 * filesystem semantics, against THAT worktree's own copy — a path THREE
 * levels deeper than the recognized shape — and fell out of "governed"
 * entirely, for every bucket, before any bucket check ever ran. This was
 * always a live gap (this project isolates every fresh dispatch — every
 * dispatched role's own Bash calls run with a worktree cwd from the moment
 * of dispatch), but round 1's own `architect-only` bucket made it fatal
 * specifically for itself: the bucket denies exactly the invocation shape
 * this gap made unrecognizable, so the deny could never fire for the one
 * caller it exists to stop. `governedRelativePath()` now ALSO recognizes
 * `.claude/worktrees/<name>/tooling/<file>` and
 * `.claude/worktrees/<name>/.claude/tooling/<file>` (any worktree name, one
 * level of `tooling`/`.claude/tooling` nesting under it) as the SAME
 * governed script, normalizing the returned display path so a deny message
 * reads identically regardless of which checkout the invocation actually
 * resolved against. This closes the gap for every bucket, not only the new
 * one: a `human-only`/`ci-only` script invoked relatively from inside a
 * worktree was silently PERMITTED before this fix (never governed at all)
 * and is correctly DENIED now — a quiet pre-existing defect this rework
 * closes as a side effect, not a new restriction invented for its own sake.
 *
 * THE MARKER THIS GUARD KEYS ON — read directly off the target script's own
 * header, at check time, never a separate hand-maintained list (the same
 * "no second copy of a fact that already belongs to the file" decision
 * Task #445 recorded, and the same "read the source, don't cache a claim
 * about it" discipline `vendored-file-write-fence.cjs` already applies to
 * `.claude/instructions.yml`): `Classified <bucket>[ (<detail>)], Task
 * #<iid> — <reason>.` `<bucket>` is one of SIX closed-vocabulary words —
 * `human-only`, `agent-facing`, `ci-only`, `hybrid`, `vendoring-engine`,
 * `architect-only` (Task #547, see below) — matched by the SAME anchored
 * pattern, which catches every real marker and excludes
 * `merge-gate-legs.sh`'s unrelated `Classified ENFORCED` line. **Unconditionally permitted buckets:
 * `agent-facing` and `hybrid`** (a hybrid script genuinely has an
 * agent-session path, whether or not it ALSO has a CI path: the hybrid scripts are
 * `closing-keyword-guard.sh`, `instructions-drift.sh` and
 * `sync-instructions.sh`). **Unconditionally denied buckets: `human-only`, `ci-only`,
 * `vendoring-engine`.** `vendoring-engine` (`apply.sh`, `deep-equal.cjs`) is
 * denied here deliberately even though it is legitimate machinery: it runs
 * only as a SUBPROCESS of an already-permitted script (`sync-instructions.sh`
 * calls `apply.sh` internally) — that inner call is never a separate
 * Bash-tool invocation this hook ever sees, so this guard has no reason to
 * permit it directly, and Task #437's own record already states it is
 * "never named as something a role invokes directly on its own".
 *
 * **`architect-only` (Task #547) — CONDITIONALLY permitted, gated on the
 * Bash call's own cwd, never on identity.** This bucket exists for a
 * write-capable script in the report-repair family (the shipped ones were
 * removed by Task #799; the bucket stays for any future one) that must
 * run only from the Architect's own interactive, main-checkout session, never
 * from a dispatched Coder/Reviewer/etc. sub-session's isolated worktree.
 * TWO SIGNALS WERE MEASURED FOR THIS, NOT ONE — the choice below is the
 * SURVIVOR, not the only candidate tried (Task #547's own dispatch record):
 * an IDENTITY-based check (e.g. an `MCP_GITLAB_ROLE`-shaped environment
 * variable) was measured FIRST and DISPROVEN — that variable exists only
 * inside the MCP server's own subprocess (injected per `.mcp.json` server
 * entry), never in a plain Bash-tool process, so it reads `undefined`
 * IDENTICALLY whether the Architect or a dispatched Coder runs a standalone
 * script; a check keyed on it would be a permanent no-op on the exact path
 * it exists to police. This matches every other identity-signal search this
 * hook family has already run and failed (`CLAUDE_CODE_CHILD_SESSION`,
 * `CLAUDE_CODE_SESSION_ID` — the withdrawn
 * `checkout`/`switch`/`stash`/`reset`-denying hook failed for the
 * identical reason: neither variable, nor any `PreToolUse` payload field,
 * has ever been found to distinguish a dispatched sub-session from the
 * Architect's own interactive one). The signal that DOES hold is about
 * LOCATION, not identity: this project isolates every
 * fresh dispatch (`workflow.md` §11), so a fresh dispatch runs in a linked worktree
 * under `.claude/worktrees/<name>/` while the Architect's own interactive
 * session runs in the main checkout — and a dispatched
 * sub-session's own hooks execute with `CLAUDE_PROJECT_DIR` PINNED to the
 * main checkout (never the worktree) while the Bash call's own `cwd` is the
 * worktree. `path.relative(<projectDir>/.claude/worktrees, cwd)` therefore
 * correctly classifies the main-checkout root and a plain subdirectory of it
 * as MAIN (not inside `..`, not absolute), and both a genuinely dispatched
 * worktree and any other currently-live sibling worktree as WORKTREE — cheap
 * to compute, and reuses this file's own already-verified `toNativePath()`/
 * `initialCwd` plumbing rather than a second path-resolution idiom.
 * `architect-only` is denied when that check finds the call's own cwd inside
 * a linked worktree, permitted otherwise.
 *
 * **THE GAP THIS DOES NOT CLOSE — stated in the same breath as the
 * capability, not left implicit.** This check does NOT cover a resumed
 * dispatch that fell back to the shared main checkout (the harness's resume
 * call carries no `isolation` argument to re-create a lost worktree, and a
 * session that correctly refuses to improvise one keeps working from
 * wherever it was resumed) — from there a dispatched session's own `cwd` is
 * BYTE-IDENTICAL to the Architect's own, and this guard has no way, and no
 * heuristic ever could have one, to tell them apart. That is not
 * hypothetical: it happened twice during this very Task's own run. This
 * header does not offer a partial mitigation for that hole and does not
 * pretend one exists — doing so would make a reader trust coverage this
 * guard does not have, which is worse than admitting the gap plainly (the
 * identical posture this header's own "THE THREAT MODEL" section above
 * already takes for the deliberate-workaround hole).
 *
 * **A script with NO `Classified` marker at all is DENIED, not allowed** —
 * this is the allowlist's own logical consequence, not a separate rule: an
 * undeclared script is exactly the "nobody has written themselves in yet"
 * case this whole guard exists to make visible rather than silent. Likewise
 * a governed path this guard cannot actually READ (missing, a directory,
 * a permission error) is treated as undeclared and denied — the safe
 * direction for an allowlist is always "cannot verify -> deny", never
 * "cannot verify -> allow". The identical fail-closed direction governs
 * `architect-only`'s own cwd check below: a cwd this guard cannot resolve
 * against the worktrees root is treated as "not provably the main checkout"
 * and denied, never allowed.
 *
 * Reused, never restated: `./shell-tokenize.cjs` (tokenizer, segments,
 * substitution bodies, here-doc bodies), `./command-resolve.cjs`
 * (env/wrapper/`sh -c`/`eval`/subshell resolution) — the SAME shared parse
 * every sibling in this family already consumes — and, since MR !482 rework
 * round 2, `./native-path.cjs` (`toNativePath()`, the MSYS/win32 path-form
 * translation extracted out of `commit-message-guard.cjs`'s own
 * already-reviewed copy so this hook does not re-derive a second one). All
 * three are `require()`d the same defensive way as every sibling: inside a
 * try/catch that fails OPEN if the module is missing or throws at load
 * time — a guard that dies at load breaks every Bash call in a consumer's
 * session, which is strictly worse than what it prevents (Task #438's own
 * dispatch instruction, matching the posture `git-bans-guard.cjs`'s own
 * header already documents
 * for the identical reason).
 *
 * Segment/recursion shape — modeled on `git-bans-guard.cjs`'s own
 * `checkSegment()`/`evaluateCommandString()` pair: resolve each segment's
 * effective command via `command-resolve.cjs`, decide whether it names a
 * governed script, recurse into a `sh -c`/`bash -c`/`eval` wrapper's own
 * operand string and into every `$(...)`/backtick substitution and here-doc
 * body the same way every sibling in this family already does, bounded by
 * the shared `MAX_RECURSION_DEPTH` with the same fail-CLOSED-at-the-bound
 * posture (`command-resolve.cjs`'s own header, "Recursion bound").
 *
 * SCRIPT-PATH DETECTION — a stated, bounded heuristic, not a shell parser
 * (same posture every function in this hook family already keeps):
 *   - Direct execution: the resolved command word itself ends in `.sh` or
 *     `.cjs` (`tooling/foo.sh`, `./tooling/foo.sh`, `.claude/tooling/foo.cjs`).
 *   - Via a shell interpreter (`sh`/`bash`/`zsh`/`ksh`/`dash`, the same
 *     `command-resolve.cjs` `SHELL_WRAPPERS` set): when no `-c`-shaped flag
 *     is present (a `-c` string is a wrapped COMMAND, not a script FILE
 *     argument — that shape is handled by the existing `-c` recursion
 *     instead, which independently re-evaluates its own content), the
 *     first non-flag argument is taken as the candidate script path.
 *   - Via `node`/`nodejs`: same first-non-flag-argument rule, EXCEPT when a
 *     leading `-e`/`--eval`/`-p`/`--print` flag is present — that shape runs
 *     inline text, not a file, and is skipped for candidate-path detection
 *     the same way `-c` is skipped for a shell interpreter.
 *   - Flag-skipping is best-effort, one token at a time, the SAME documented
 *     gap `git-bans-guard.cjs`'s own `skipGlobalOptions()` already accepts
 *     for a value-taking flag this guard does not specifically recognize.
 *   - A RELATIVE candidate path is resolved against the Bash call's own
 *     EFFECTIVE working directory — `tool_input`'s sibling `cwd` field when
 *     present, tracked forward across a `cd <dir>`/`pushd <dir>` segment the
 *     SAME `&&`/`;`-joined command line takes (mirroring the segment loop
 *     `evaluateCommandString()` already walks) — never unconditionally
 *     against the project root. A prior version of this guard resolved every
 *     relative path against the project root regardless of the call's actual
 *     cwd, which let `cd tooling && node check-hooks-wired.cjs` (a `cd` then
 *     a bare relative name) and a plain `node check-hooks-wired.cjs` whose
 *     `cwd` already sat inside `tooling/` both bypass a `ci-only` script's
 *     denial outright — an undisclosed hole distinct from the wrapper hole
 *     this header discloses above, closed rather than merely documented.
 *     This cwd tracking is itself bounded, the same "stated heuristic, not a
 *     shell parser" posture as everything else in this section: it follows
 *     `cd`'s/`pushd`'s own first non-flag operand one segment at a time
 *     within ONE command string (top level, and the starting point of a
 *     `-c`/`eval` recursion) — it does not model a subshell's own cwd scope
 *     reverting on close, and a `cd`/`pushd` whose target it cannot resolve
 *     (no operand, `cd -`, `cd ~...`) simply leaves the tracked cwd unchanged
 *     rather than guess. `popd` and the directory-STACK semantics `pushd`
 *     genuinely carries are out of scope — `pushd` is tracked only as "this
 *     segment may change the cwd to its operand", the same as `cd`.
 *   - `||`-AWARE (MR !482 rework round 2, closing an undisclosed bypass in
 *     round 1's own new cwd-tracking code): the segment immediately after an
 *     `||` runs only when the segment before it FAILED, and a failed
 *     `cd`/`pushd` never actually changes the shell's cwd — so this tracker
 *     does NOT carry a `||`-guarded segment's own cwd mutation forward to
 *     the segment after it; that next segment starts from whatever cwd was
 *     effective BEFORE the guarded segment ran, exactly as a real shell
 *     would if the guarded `cd`/`pushd` had failed (the safe assumption:
 *     assuming success is the direction that lets a governed script escape
 *     ungoverned via `cd /nonexistent || cd tooling && <script>`). Every
 *     other operator (`&&`, `;`, `|`, `&`, or none) keeps the unconditional
 *     carry-forward described above.
 *   - MSYS/POSIX-FORM PATHS ON WIN32 (MR !482 rework round 2, closing the
 *     round-1 fix's own live bypass): both the effective `cwd` and a
 *     relative candidate's resolution base are routed through
 *     `native-path.cjs`'s `toNativePath()` — reused, not re-derived, from
 *     `commit-message-guard.cjs`'s own already-verified translation — before
 *     `path.resolve()` ever sees them. An un-translated MSYS-form `cwd`
 *     (`/c/dev/...`, what a real Bash-tool hook payload on this project's
 *     own win32 environment actually delivers) makes `path.resolve()`
 *     produce a path that never matches `projectDir`'s own native form,
 *     silently falling through to "not governed" — the exact live
 *     reproduction the Reviewer found against round 1's fix. See
 *     `native-path.cjs`'s own header for the full account and its bounds.
 *   - Once resolved to an absolute path, a candidate is checked to sit
 *     DIRECTLY inside a `tooling` or `.claude/tooling` directory (relative to
 *     the PROJECT root, never the effective cwd — the two are resolved from
 *     independently) with a `.sh`/`.cjs` extension — anything else (a
 *     candidate that is not a path at all, an argument, a value that happens
 *     to end in `.sh` for an unrelated reason) is simply not a governed
 *     script and this guard has nothing to say about it.
 *
 * Fails OPEN on: unparsable stdin JSON, a missing/absent
 * `tool_input.command`, a missing/throwing `shell-tokenize.cjs`/
 * `command-resolve.cjs`/`native-path.cjs` require(), and any exception
 * anywhere in this guard's own matching logic — the same discipline every
 * sibling in this hook family already applies.
 */

'use strict';

const fs = require('fs');
const path = require('path');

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

// Reused, never re-derived (MR !482 rework round 2, see the module's own
// header) — the same MSYS/win32 path-form translation
// `commit-message-guard.cjs` already carries, factored out to
// `native-path.cjs` so both hooks consume the identical, already-verified
// logic instead of two independently drifting copies.
let nativePath;
try {
  nativePath = require('./native-path.cjs');
} catch {
  nativePath = null;
}

/**
 * Translates an MSYS-style POSIX path (`/c/dev/...`, `/tmp/...`) to native
 * win32 form; a no-op everywhere else. See `native-path.cjs`'s own header
 * for the full account of why this exists and its bounds. Only called after
 * `main()` has already verified `nativePath` loaded (see the module-load
 * fail-open check below) — every call site here is reached exclusively
 * through that guarded path.
 */
function toNativePath(p) {
  return nativePath.toNativePath(p);
}

// Rule-hit journal (#719): one line per deny, fail-safe — a journal failure
// (or a missing module) never changes this hook's verdict.
let ruleHitJournal = null;
try {
  ruleHitJournal = require('../rule-hit-journal.cjs');
} catch {
  ruleHitJournal = null;
}

function recordRuleHit(rule, payload) {
  try {
    if (ruleHitJournal && typeof rule === 'string') {
      ruleHitJournal.record({ source: 'script-allowlist-guard', rule: 'script-allowlist-guard:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the verdict
  }
}

// The leg that produced the verdict about to be returned — set where the
// message is built (`tag`), read by main() when it denies. A deny verdict
// propagates straight up, so the last tag set is the verdict's own leg.
let lastLeg = null;
function tag(leg, message) {
  lastLeg = leg;
  return message;
}

function allow() {
  // #1240: the command was judged under the new tokenizer reading; judge it under the master reading too (a deny there
  // exits), then allow. See shell-tokenize.cjs, "TWO READINGS".
  if (shellTokenize) shellTokenize.nextReading(main);
  process.exit(0);
}

function deny(reason, rule, payload) {
  recordRuleHit(rule, payload);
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
    // Cached: the guard may run main() a second time under the other tokenizer reading (#1240).
    return shellTokenize ? shellTokenize.cachedStdin(() => fs.readFileSync(0, 'utf8')) : fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// The six-word closed vocabulary Task #445's format decided (widened by
// Task #547's `architect-only` addition), matched the SAME anchored way
// — never a bare "Classified" match, which would also hit
// `merge-gate-legs.sh`'s unrelated `Classified ENFORCED` line.
const CLASSIFIED_MARKER_RE = /Classified\s+(human-only|agent-facing|ci-only|hybrid|vendoring-engine|architect-only)\b/;

// Buckets an agent session may run directly, UNCONDITIONALLY. Everything
// else — including a governed script with no marker at all — is denied (see
// header, "A script with NO Classified marker"), EXCEPT `architect-only`
// (see `ARCHITECT_ONLY_BUCKET` below), which is CONDITIONALLY permitted
// based on the Bash call's own cwd rather than being in this set at all.
const PERMITTED_BUCKETS = new Set(['agent-facing', 'hybrid']);

// The one CONDITIONALLY-permitted bucket (Task #547, see header,
// "architect-only") — deliberately kept OUT of `PERMITTED_BUCKETS` above,
// since membership there means "always allowed" and this bucket is anything
// but. `checkGovernedInvocation()` branches on this constant explicitly.
const ARCHITECT_ONLY_BUCKET = 'architect-only';

// The linked-worktree root every dispatched, isolated role's own cwd sits
// under (`workflow.md` §11: every fresh dispatch is isolated) — relative to
// `projectDir`, never to the Bash call's own effective cwd, since the
// question is "does this project have a worktrees tree", a repository-layout
// fact, not a per-call one.
const WORKTREES_RELATIVE_DIR = path.join('.claude', 'worktrees');

/**
 * True when `cwd` sits inside `<projectDir>/.claude/worktrees/...` — the one
 * signal Task #547's own measurement found (see header, "architect-only"):
 * `CLAUDE_PROJECT_DIR` (this hook's own `projectDir`) is pinned to the MAIN
 * checkout for a dispatched sub-session's hooks exactly as for the
 * Architect's own interactive session, while a dispatched, isolated role's
 * own Bash-call `cwd` sits in a linked worktree under this directory. Both
 * `cwd` and `projectDir` are expected ALREADY in native form (this hook's
 * own `toNativePath()`, applied once by every caller before this function
 * ever sees either value) — this function performs no translation of its
 * own, reusing the existing plumbing rather than a second path-resolution
 * idiom. Fails CLOSED (returns `true`, "is inside a worktree", so the
 * caller denies) when `path.relative()` itself throws — the same
 * "cannot verify -> deny" direction this guard's own header already states
 * for every other unverifiable case; this is NOT the same direction as "no
 * `.claude/worktrees` in this project at all", which correctly falls through
 * to `false` (an ordinary `path.relative()` result starting with `..`) since
 * a project with none at all cannot be hiding a dispatched role's cwd inside
 * one.
 */
function isInsideWorktreesTree(cwd, projectDir) {
  const worktreesRoot = path.join(projectDir, WORKTREES_RELATIVE_DIR);
  let rel;
  try {
    rel = path.relative(worktreesRoot, cwd);
  } catch {
    return true; // cannot verify -> not provably the main checkout -> deny
  }
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

const NODE_INTERPRETERS = new Set(['node', 'nodejs']);
const NODE_INLINE_FLAGS = new Set(['-e', '--eval', '-p', '--print']);

/**
 * True when `token` (a resolved command word or a candidate argument) ends
 * in `.sh` or `.cjs` — the two extensions Task #445's own marker scan
 * covers (`tooling/*.sh tooling/*.cjs`).
 */
function looksLikeGovernedExtension(token) {
  return typeof token === 'string' && (token.endsWith('.sh') || token.endsWith('.cjs'));
}

/**
 * Best-effort first-non-flag-argument finder — every `-`-prefixed leading
 * token is skipped one at a time (see header, "Flag-skipping is
 * best-effort"), stopping at the first token that does not start with `-`.
 * Returns `null` when no such token exists.
 */
function firstNonFlagArg(args) {
  for (const t of args) {
    if (typeof t !== 'string') continue;
    if (t === '--') continue;
    if (t.startsWith('-')) continue;
    return t;
  }
  return null;
}

/**
 * Best-effort `cd`/`pushd` target extractor — reuses `firstNonFlagArg()`'s
 * own one-token-at-a-time flag skipping. Returns `null` when the operand
 * names no resolvable target (no operand at all — a bare `pushd` swaps the
 * top two directory-stack entries rather than naming a new directory, the
 * same "cannot resolve -> don't guess" bound `cd` with no operand already
 * gets — `cd -`, a bare `~`/`~user` form) — the caller then leaves the
 * tracked effective cwd unchanged rather than guess (see header,
 * "SCRIPT-PATH DETECTION" cwd-tracking note). `pushd` is tracked identically
 * to `cd` (MR !482 rework round 2, closing the Reviewer's second undisclosed
 * bypass) — both name a "change the shell's cwd to this operand" verb for
 * this heuristic's own purposes; `popd` and the directory-stack semantics
 * either verb actually carries are out of scope, same as before.
 */
function resolveCdTarget(args) {
  const target = firstNonFlagArg(args);
  if (target === null || target === '-' || target.startsWith('~')) return null;
  return target;
}

/**
 * Extracts the candidate script path this segment's resolved command
 * actually invokes, or `null` when this segment is not shaped like a script
 * invocation at all (see header, "SCRIPT-PATH DETECTION").
 */
function candidateScriptPath(command, args, psBase) {
  // `psBase` is set only for a PowerShell command: its identity is the
  // tokenizer's (lower-case, no directory, no `.exe`), and the extension test
  // is case-insensitive there (see the PowerShell section below).
  const isPs = psBase !== undefined;
  if (looksLikeGovernedExtension(isPs ? command.toLowerCase() : command)) return command;

  const base = isPs ? psBase : shellTokenize.commandBasename(command);

  if (commandResolve.SHELL_WRAPPERS.has(base)) {
    // A `-c` string is a wrapped COMMAND, not a script file — handled by
    // this hook's own `-c` recursion instead (see checkSegment()).
    if (commandResolve.findShellDashC(args) !== -1) return null;
    return firstNonFlagArg(args);
  }

  if (NODE_INTERPRETERS.has(base)) {
    // `-e`/`--eval`/`-p`/`--print` run inline text, not a file — skip
    // candidate-path detection the same way `-c` is skipped above.
    for (const t of args) {
      if (typeof t !== 'string') continue;
      if (!t.startsWith('-')) break; // first positional reached, no inline flag seen before it
      if (NODE_INLINE_FLAGS.has(t)) return null;
    }
    return firstNonFlagArg(args);
  }

  return null;
}

// A linked worktree is a FULL checkout: `.claude/worktrees/<name>/tooling/`
// and `.claude/worktrees/<name>/.claude/tooling/` physically carry the same
// tracked files as the main checkout's own `tooling/`/`.claude/tooling/`,
// one level deeper (Task #547 rework round 1, see header, "AT THE PROJECT
// ROOT MEANS EVERY CHECKOUT'S OWN ROOT"). `<name>` is matched as a single
// path segment (`[^/]+`, same shape `WORKTREES_RELATIVE_DIR`'s own
// `isInsideWorktreesTree()` consumer expects), never further nested. Kept as
// its own named pattern, tested independently of the two un-nested
// `^tooling\/...`/`^\.claude\/tooling\/...` patterns below, rather than
// folded into one combined regex — three visibly separate cases are easier
// to verify than one regex expressing all three at once.
const WORKTREE_TOOLING_RE = /^\.claude\/worktrees\/[^/]+\/(tooling|\.claude\/tooling)\/([^/]+)$/;

/**
 * True when `absPath` sits DIRECTLY inside a `tooling` or `.claude/tooling`
 * directory — checked against BOTH the main checkout (`projectDir` itself)
 * AND any linked worktree's own physical copy of the same tree (Task #547
 * rework round 1, see header) — with a `.sh`/`.cjs` extension. The exact set
 * Task #445 put `Classified` markers into (see header, "WHAT THIS GUARD
 * GOVERNS"). Case-insensitive and separator-normalized, the same "cheap
 * insurance against a case-insensitive filesystem" posture
 * `vendored-file-write-fence.cjs`'s own header already documents. The
 * returned display path is ALWAYS normalized to the un-nested
 * `tooling/<file>`/`.claude/tooling/<file>` form, even when `absPath`
 * actually resolved inside a worktree's own copy — a deny message names the
 * SAME script the SAME way regardless of which checkout answered the read,
 * and the vendored-vs-source split `denyMessageFor()` already applies to
 * the `.claude/tooling/` prefix stays correct either way.
 */
function governedRelativePath(absPath, projectDir) {
  const rel = path.relative(projectDir, absPath).split(path.sep).join('/').toLowerCase();
  if (!/\.(sh|cjs)$/.test(rel)) return null;
  if (/^tooling\/[^/]+$/.test(rel)) return rel;
  if (/^\.claude\/tooling\/[^/]+$/.test(rel)) return rel;
  const worktreeMatch = WORKTREE_TOOLING_RE.exec(rel);
  if (worktreeMatch) return worktreeMatch[1] + '/' + worktreeMatch[2];
  return null;
}

/**
 * Reads `absPath` and returns its `Classified` bucket word, or `null` when
 * the file is unreadable OR carries no recognizable marker — the caller
 * treats both the same way (see header, "A script with NO Classified
 * marker" / "a governed path this guard cannot actually READ").
 */
function readClassifiedBucket(absPath) {
  let text;
  try {
    text = fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }
  const m = CLASSIFIED_MARKER_RE.exec(text);
  return m ? m[1] : null;
}

// The vendored-mirror path prefix `governedRelativePath()` already
// recognizes (see header, "WHAT THIS GUARD GOVERNS") — reused here so the
// "no marker" deny message can tell a vendored copy from a source one and
// stop recommending an edit `vendored-file-write-fence.cjs` would itself
// deny (Task #438 rework, MR !482).
const VENDORED_TOOLING_PREFIX = '.claude/tooling/';

function denyMessageFor(displayPath, bucket) {
  if (bucket === null) {
    if (displayPath.startsWith(VENDORED_TOOLING_PREFIX)) {
      return tag('no-marker',
        '**Blocked: `' + displayPath + '` carries no `Classified` execution-context marker this guard ' +
        'can find (or the file could not be read).** This project runs an ALLOWLIST, not a denylist ' +
        '(Task #438): a script under `tooling/`/`.claude/tooling/` may be run from an agent session only ' +
        'once its own header states `Classified agent-facing` or `Classified hybrid`. `' + displayPath +
        '` is a VENDORED copy, pinned to whatever tag this project last synced — do NOT hand-edit it to ' +
        'add the marker yourself: that is exactly what `vendored-file-write-fence.cjs` and the drift ' +
        'guard exist to stop. The marker arrives, like every other vendored fact, only through the next ' +
        'deliberate re-vendor (`bootstrap.sh --target . --layers core,tooling --tag vX.Y.Z ...`) — until ' +
        'then this script is genuinely not session-runnable here; check this project\'s own docs for ' +
        'whether an un-vendored source copy exists to invoke meanwhile.'
      );
    }
    return tag('no-marker',
      '**Blocked: `' + displayPath + '` carries no `Classified` execution-context marker this guard ' +
      'can find (or the file could not be read).** This project runs an ALLOWLIST, not a denylist ' +
      '(Task #438): a script under `tooling/`/`.claude/tooling/` may be run from an agent session only ' +
      'once its own header states `Classified agent-facing` or `Classified hybrid` — an undeclared ' +
      'script is denied by default, exactly like a script nobody has written into the allowlist yet. ' +
      'If this script is genuinely meant to be run from a session, add the marker to its own header ' +
      'first (Task #445\'s format) — that addition is a diff a reviewer sees, which is the whole point.'
    );
  }
  return tag('not-agent-facing',
    '**Blocked: `' + displayPath + '` is classified `' + bucket + '`, not `agent-facing`/`hybrid`.** ' +
    'This project runs an ALLOWLIST (Task #438): only a script whose own header states ' +
    '`Classified agent-facing` or `Classified hybrid` may be run from an agent session. `' + bucket +
    '` means this script is meant to run elsewhere — a CI job, a human at a terminal, or only as an ' +
    'internal subprocess of another script — never invoked directly from here. This guard catches ' +
    'confusion and drift, never a deliberate workaround: it cannot stop a session that writes a wrapper ' +
    'around this script or pipes its contents into a shell by hand, and does not claim to.'
  );
}

/**
 * The dedicated `architect-only` deny message (Task #547, see header,
 * "architect-only") — distinct from `denyMessageFor()` above because the
 * reason is about WHERE this call is running, never about the bucket word
 * itself being unrecognized or off-limits outright: the identical script IS
 * permitted, from a different cwd, in the very same session type.
 */
function denyMessageForArchitectOnly(displayPath) {
  return tag('architect-only',
    '**Blocked: `' + displayPath + '` is classified `architect-only`, and this Bash call\'s own cwd ' +
    'sits inside a linked worktree (`.claude/worktrees/...`).** This project runs an ALLOWLIST ' +
    '(Task #438); `architect-only` (Task #547) is a write-capable report-repair script that may run ' +
    'only from the Architect\'s own interactive, main-checkout session — never from a dispatched ' +
    'Coder/Reviewer/etc. sub-session\'s isolated worktree, regardless of how confident that session is ' +
    'that this call is warranted. Run it from the main checkout instead. **Stated limit, not a partial ' +
    'guarantee:** this check cannot catch a dispatched sub-session that fell back to the shared main ' +
    'checkout (e.g. a resumed dispatch with no worktree of its own) — from there this call\'s own cwd is ' +
    'byte-identical to the Architect\'s, and no heuristic over a cwd string can tell them apart; see this ' +
    'file\'s own header, "THE GAP THIS DOES NOT CLOSE".'
  );
}

/**
 * Checks one resolved `{command, args}` invocation. Returns a deny message
 * when it names a governed, non-permitted script; `null` otherwise.
 * `cwd` is the Bash call's own EFFECTIVE working directory at this point in
 * the command line (see header, "SCRIPT-PATH DETECTION" cwd note) — a
 * RELATIVE candidate resolves against it, never unconditionally against
 * `projectDir`; `projectDir` still anchors `governedRelativePath()`'s own
 * "does this sit directly inside tooling/.claude/tooling" check, since that
 * question is about the repository's own layout, not the caller's cwd. Both
 * `cwd` and `candidate` are routed through `toNativePath()` before
 * `path.resolve()` (MR !482 rework round 2) — on win32, an un-translated
 * MSYS-form `cwd` (`/c/dev/...`, the form a real Bash-tool hook payload
 * actually delivers) makes `path.resolve()` produce garbage that never
 * matches `projectDir`'s own native form, silently falling through to
 * "not governed" — see `native-path.cjs`'s own header for the full account.
 * `cwd` is ALSO what `architect-only`'s own conditional check (Task #547,
 * see header) is gated on, via `isInsideWorktreesTree()` — reusing the
 * SAME already-native `cwd`/`projectDir` pair this function already
 * resolves for the tooling-root check, never a second resolution.
 */
function checkGovernedInvocation(command, args, projectDir, cwd, psBase) {
  let candidate = candidateScriptPath(command, args, psBase);
  if (candidate === null) return null;
  // PowerShell accepts both separators on Windows and `pwsh` on POSIX is written
  // with `/`: read a `\` as a separator so the path resolves the same everywhere.
  if (psBase !== undefined) candidate = candidate.replace(/\\/g, '/');

  let absPath;
  try {
    absPath = path.resolve(toNativePath(cwd), toNativePath(candidate));
  } catch {
    return null;
  }

  const relPath = governedRelativePath(absPath, projectDir);
  if (relPath === null) return null; // not a governed tooling-root script — not this guard's concern

  const bucket = readClassifiedBucket(absPath);
  if (bucket !== null && PERMITTED_BUCKETS.has(bucket)) return null; // agent-facing / hybrid — permitted

  if (bucket === ARCHITECT_ONLY_BUCKET) {
    // Conditionally permitted — gated on cwd, never on identity (see
    // header, "architect-only"). `cwd` here is already native form (see
    // this function's own docstring); `projectDir` is native too (resolved
    // once in main()).
    if (!isInsideWorktreesTree(toNativePath(cwd), projectDir)) return null; // main checkout — permitted
    return denyMessageForArchitectOnly(relPath);
  }

  return denyMessageFor(relPath, bucket);
}

/**
 * Evaluates one already-tokenized segment. Returns `{verdict, cwd}` —
 * `verdict` is a deny message or `null`; `cwd` is the effective working
 * directory this segment leaves behind for whatever runs next (see header,
 * "SCRIPT-PATH DETECTION" cwd note), updated when this segment is itself a
 * resolvable `cd`/`pushd`. The CALLER (`evaluateCommandString()`) decides
 * whether the NEXT segment actually inherits this returned `cwd` or reverts
 * to the cwd effective before this segment ran — that decision depends on
 * which operator joins them (`||` vs. everything else), which this function
 * has no visibility into and does not need.
 */
function checkSegment(segment, depth, projectDir, cwd) {
  const { command, args } = commandResolve.resolveCommand(segment);
  if (command === null) return { verdict: null, cwd };

  const verdict = checkGovernedInvocation(command, args, projectDir, cwd);
  if (verdict !== null) return { verdict, cwd };

  const base = shellTokenize.commandBasename(command);

  if (base === 'cd' || base === 'pushd') {
    const target = resolveCdTarget(args);
    if (target !== null) {
      try {
        cwd = path.resolve(toNativePath(cwd), toNativePath(target));
      } catch {
        // leave cwd unchanged — same "cannot resolve -> don't guess" posture
      }
    }
  }

  if (commandResolve.SHELL_WRAPPERS.has(base)) {
    const cIdx = commandResolve.findShellDashC(args);
    if (cIdx !== -1 && cIdx + 1 < args.length) {
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return { verdict: commandResolve.RECURSION_BOUND_DENY_MESSAGE, cwd };
      const nested = evaluateCommandString(args[cIdx + 1], depth + 1, projectDir, cwd);
      if (nested !== null) return { verdict: nested, cwd };
    }
  }

  if (commandResolve.EVAL_WRAPPERS.has(base)) {
    const evalString = commandResolve.evalOperandString(args);
    if (evalString !== null) {
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) return { verdict: commandResolve.RECURSION_BOUND_DENY_MESSAGE, cwd };
      const nested = evaluateCommandString(evalString, depth + 1, projectDir, cwd);
      if (nested !== null) return { verdict: nested, cwd };
    }
  }

  return { verdict: null, cwd };
}

/**
 * Like `shell-tokenize.cjs`'s own `groupSegments()`, but additionally pairs
 * each cut segment with the operator that joins it to the NEXT segment
 * (`null` for the last one) — needed only by this hook's own `||`-aware cwd
 * tracking below (MR !482 rework round 2). `shell-tokenize.cjs`'s
 * `groupSegments()` discards the operator entirely, by design (every other
 * caller in this hook family only ever needed the segment cut, never which
 * operator produced it) — reproducing the identical cutting rule locally,
 * rather than changing a module four other hooks share, keeps every other
 * caller's behaviour byte-for-byte unaffected. Segment boundaries are
 * identical to `groupSegments(tokens)` — this is purely additive
 * bookkeeping on top of the same loop.
 */
function groupSegmentsWithFollowingOps(tokens) {
  const segments = [];
  let current = [];
  for (const t of tokens) {
    if (t.type === 'op') {
      if (current.length) {
        segments.push({ words: current, followingOp: t.value });
        current = [];
      }
    } else {
      current.push(t.value);
    }
  }
  if (current.length) segments.push({ words: current, followingOp: null });
  return segments;
}

/**
 * Evaluates one command-line string, top-level or a `-c`/`eval` recursion.
 * `cwd` seeds the effective working directory `checkSegment()` tracks
 * forward across this string's own `&&`/`;`-joined segments (see header,
 * "SCRIPT-PATH DETECTION" cwd note); a recursion into a substitution/
 * here-doc body or a `-c`/`eval` operand starts from whatever cwd was
 * effective at that point in the OUTER string.
 *
 * `||`-aware (MR !482 rework round 2, closing the Reviewer's first
 * undisclosed bypass): the segment immediately AFTER an `||` runs only when
 * the segment BEFORE it FAILED — and a failed `cd`/`pushd` never changes the
 * shell's cwd. So when a segment is followed by `||`, this loop does NOT
 * carry that segment's own `cwd` mutation forward; the next segment starts
 * from the cwd in effect BEFORE the `||`-guarded segment ran, exactly as a
 * real shell would if that segment's `cd`/`pushd` had failed (which is
 * always the safe assumption here — this heuristic cannot know whether it
 * actually failed, and assuming it succeeded is the direction that lets a
 * governed script escape ungoverned, e.g. `cd /nonexistent || cd tooling &&
 * <script>` chaining onto a bogus cwd derived from the never-actually-taken
 * left branch). Every other operator (`&&`, `;`, `|`, `&`, or no operator at
 * all) keeps the prior, unconditional carry-forward.
 */
function evaluateCommandString(commandText, depth, projectDir, cwd) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = groupSegmentsWithFollowingOps(tokens);
  let effectiveCwd = cwd;
  for (const seg of segments) {
    const cwdBeforeSegment = effectiveCwd;
    const result = checkSegment(seg.words, depth, projectDir, effectiveCwd);
    if (result.verdict !== null) return result.verdict;
    effectiveCwd = seg.followingOp === '||' ? cwdBeforeSegment : result.cwd;
  }

  const substitutions = shellTokenize.collectSubstitutions(tokens);
  const heredocs = shellTokenize.collectHeredocs(tokens);
  if (substitutions.length > 0 || heredocs.length > 0) {
    if (depth >= commandResolve.MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
    for (const body of substitutions) {
      const verdict = evaluateCommandString(body, depth + 1, projectDir, effectiveCwd);
      if (verdict !== null) return verdict;
    }
    for (const heredoc of heredocs) {
      const verdict = evaluateCommandString(heredoc.body, depth + 1, projectDir, effectiveCwd);
      if (verdict !== null) return verdict;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// PowerShell calls (#903). The same allowlist on the commands the shared
// PowerShell tokenizer resolves: a command word ending in `.sh`/`.cjs` (plain,
// `& <path>`, `. <path>`, `Start-Process <path>`) or `sh`/`bash`/`node` (also
// as `Start-Process node -ArgumentList ...`) with a script operand. Differences
// from the Bash walk, all on the deny side:
//   - the extension test is case-insensitive (a Windows file system is);
//   - the tokenizer drops the operator between commands, so a working
//     directory change (`cd`, `chdir`, `sl`, `Set-Location`, `pushd`,
//     `Push-Location`) may have been skipped (`cd x || ...`) or may have
//     failed: every later relative candidate is checked against EVERY working
//     directory the call could be in (the start one and each one a `cd` target
//     adds), and denied when any of them is a governed, non-permitted script;
//   - `Start-Process ... -WorkingDirectory <dir>` resolves the child's relative
//     script operand against <dir> too (for that child, and for a launcher
//     child's own commands, until the next Start-Process - it is not a `cd`); a
//     <dir> computed at run time is unanalysable and denied;
//   - a command the tokenizer cannot analyse, a missing shared module and any
//     error on this path are DENIED - the opposite of the Bash path's fail-open.
// A `bash -c` string the tokenizer hands back goes through the Bash walk.
// ---------------------------------------------------------------------------

const PS_LOAD_FAILURE_MESSAGE =
  '**Blocked: this PowerShell command could not be checked.** `tooling/hooks/powershell-guard.cjs` (the ' +
  'shared PowerShell support of script-allowlist-guard) failed to load, and a PowerShell call is refused ' +
  'when it cannot be analysed. Restore the file and retry, or use the Bash tool.';

const PS_CD_COMMANDS = new Set(['cd', 'chdir', 'sl', 'set-location', 'pushd', 'push-location']);

function loadPowershellGuard() {
  try {
    return require('./powershell-guard.cjs');
  } catch {
    return null;
  }
}

/** The directory a PowerShell `cd`-like command names, or null (`-Path:x`, `-LiteralPath x`, a positional). */
function powershellCdTarget(args) {
  let target = null;
  for (const a of args) {
    const m = /^-(?:literalpath|path|lp):(.+)$/i.exec(a);
    if (m) {
      target = m[1];
      break;
    }
  }
  if (target === null) target = resolveCdTarget(args);
  return target === null ? null : target.replace(/\\/g, '/');
}

const PS_START_PROCESS = new Set(['start-process', 'saps', 'start']);
const PS_LAUNCHERS_RE = /^(pwsh|powershell|cmd$|bash$|sh$|zsh$|dash$|ksh$)/;

/**
 * The `-WorkingDirectory` of a Start-Process command's args (`-WorkingDirectory
 * <dir>`, `-WorkingDirectory:<dir>`, any unambiguous prefix of at least three
 * letters), as `{ value, computed }`, or null when absent. A value with a `$` or
 * a parenthesis is computed at run time and cannot be resolved.
 */
function startProcessWorkingDirectory(args) {
  for (let i = 0; i < args.length; i++) {
    const m = /^-([A-Za-z]{3,})(?::(.*))?$/s.exec(args[i]);
    if (!m || !'workingdirectory'.startsWith(m[1].toLowerCase())) continue;
    const value = m[2] !== undefined ? m[2] : args[i + 1];
    if (value === undefined) return { value: '', computed: true };
    return { value, computed: /[$(@]/.test(value) };
  }
  return null;
}

/** Returns null (allow), a deny message, or `{ unanalysable: reason }`. */
function evaluatePowerShell(psGuard, commandText, projectDir, startCwd) {
  const analysis = psGuard.analyse(commandText);
  if (!analysis.ok) return { unanalysable: analysis.reason };
  let cwds = [startCwd];
  // `Start-Process ... -WorkingDirectory <dir>` starts the child in <dir>, so a
  // relative script operand resolves there. It is not a `cd`: it lasts for the
  // Start-Process child (and what that child runs, which the tokenizer reports
  // as the records that follow it), until the next Start-Process.
  let startDirs = [];
  let everStartDirs = [];
  for (const cmd of analysis.commands) {
    if (cmd.base === '') continue; // a quoted string in command position: an expression, not a command
    if (PS_START_PROCESS.has(cmd.base)) {
      const wd = startProcessWorkingDirectory(cmd.args);
      if (wd !== null && wd.computed) return { unanalysable: 'a computed Start-Process -WorkingDirectory' };
      startDirs = [];
      if (wd !== null) {
        for (const cwd of cwds) {
          try {
            startDirs.push(path.resolve(toNativePath(cwd), toNativePath(wd.value.replace(/\\/g, '/'))));
          } catch {
            // "cannot resolve -> don't guess": this cwd contributes no directory
          }
        }
        everStartDirs = everStartDirs.concat(startDirs);
      }
    }
    for (const cwd of cwds.concat(startDirs)) {
      const verdict = checkGovernedInvocation(cmd.name, cmd.args, projectDir, cwd, cmd.base);
      if (verdict !== null) return verdict;
    }
    // The directory belongs to the Start-Process child. Only a launcher child
    // (pwsh, cmd, a POSIX shell) has commands of its own after it in the list.
    if (cmd.via === 'start-process' && !PS_LAUNCHERS_RE.test(cmd.base)) startDirs = [];
    if (PS_CD_COMMANDS.has(cmd.base)) {
      const target = powershellCdTarget(cmd.args);
      if (target !== null) {
        const added = [];
        for (const cwd of cwds) {
          try {
            added.push(path.resolve(toNativePath(cwd), toNativePath(target)));
          } catch {
            // "cannot resolve -> don't guess": this cwd contributes no new one
          }
        }
        cwds = Array.from(new Set(cwds.concat(added)));
      }
    }
  }
  for (const nested of analysis.nested) {
    if (!shellTokenize || !commandResolve) return { unanalysable: 'a nested shell string and the Bash tokenizer is missing' };
    for (const cwd of cwds.concat(everStartDirs)) {
      const verdict = evaluateCommandString(nested.command, 1, projectDir, cwd);
      if (verdict !== null) return verdict;
    }
  }
  return null;
}

function mainPowerShell(input, command) {
  const psGuard = loadPowershellGuard();
  if (!psGuard) return deny(PS_LOAD_FAILURE_MESSAGE, 'powershell-module-load-failure', input);
  let verdict;
  try {
    if (!nativePath) throw new Error('native-path.cjs is missing');
    const projectDir = toNativePath(
      process.env.CLAUDE_PROJECT_DIR ||
        (typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : null) ||
        process.cwd(),
    );
    const startCwd = toNativePath(typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : projectDir);
    verdict = evaluatePowerShell(psGuard, command, projectDir, startCwd);
  } catch {
    verdict = { unanalysable: 'internal error' };
  }
  if (verdict === null) return allow();
  if (typeof verdict === 'object') {
    return deny(
      psGuard.unanalysableMessage('script-allowlist-guard', 'a `.sh`/`.cjs` script run from `tooling` or `.claude/tooling`', verdict.unanalysable),
      'powershell-unanalysable',
      input,
    );
  }
  const leg = commandResolve && verdict === commandResolve.RECURSION_BOUND_DENY_MESSAGE ? 'recursion-bound' : lastLeg;
  return deny(verdict, leg, input);
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const toolName = input && input.tool_name;
  const isPowerShell = typeof toolName === 'string' && toolName.toLowerCase() === 'powershell';
  if (toolName !== 'Bash' && !isPowerShell) return allow();

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  if (isPowerShell) return mainPowerShell(input, command);

  // Module load failure — fails OPEN (Task #438's own dispatch instruction;
  // see header, "Reused, never restated").
  if (!shellTokenize || !commandResolve || !nativePath) return allow();

  const projectDir = toNativePath(
    process.env.CLAUDE_PROJECT_DIR ||
      (typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : null) ||
      process.cwd(),
  );

  // The Bash call's OWN effective cwd — distinct from `projectDir` above,
  // which anchors "is this path inside tooling/.claude/tooling" and falls
  // back to `input.cwd` only when `CLAUDE_PROJECT_DIR` is unset. This is
  // what a RELATIVE candidate script path actually resolves against (see
  // header, "SCRIPT-PATH DETECTION" cwd note) — falls back to `projectDir`
  // itself only when the hook payload carries no `cwd` at all. Both this and
  // `projectDir` above are routed through `toNativePath()` (MR !482 rework
  // round 2) — a raw `input.cwd`/`CLAUDE_PROJECT_DIR` on this project's own
  // win32 environment arrives in MSYS POSIX form, which `path.resolve()`
  // cannot correctly join against a relative candidate; see
  // `native-path.cjs`'s own header for the full account. `toNativePath()` is
  // a no-op for an already-native value, so this is safe to apply
  // unconditionally.
  const initialCwd = toNativePath(typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : projectDir);

  let verdict;
  try {
    verdict = evaluateCommandString(command, 0, projectDir, initialCwd);
  } catch {
    return allow();
  }
  if (verdict !== null) {
    const leg = verdict === commandResolve.RECURSION_BOUND_DENY_MESSAGE ? 'recursion-bound' : lastLeg;
    return deny(verdict, leg, input);
  }
  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every Bash call.
  allow();
}

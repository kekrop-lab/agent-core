#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * gitlab-secrets-file-fence — a PreToolUse hook on Read/Write/Edit/Glob/Grep
 * (#273). `gitlab-fence.cjs` (#259) denies a Bash command line that
 * references a path under the secrets directory, but it is wired on the
 * `Bash` matcher ONLY. Every execution role's own `tools:` frontmatter
 * (`core/agents/<role>.md`) also grants the harness's own file tools
 * directly — Read, Write, Edit, Glob, Grep — and none of those calls goes
 * through Bash at all, so none of them was ever covered: measured directly
 * in the #259 review, `Read(".claude/secrets/gitlab/<role>.pat")` returned
 * the raw token with no denial. This hook closes exactly that gap. See
 * `docs/mcp-gitlab.md` ("The fence") for the consumer-facing account of
 * what is and is not covered now.
 *
 * Deliberately a SEPARATE script from `gitlab-fence.cjs`, not a second
 * matcher group pointed at the same file: `bootstrap.sh`'s `upsert()` finds
 * an already-wired hook entry by searching for a MARKER SUBSTRING inside the
 * `command` string of every hook entry already present
 * (`h.command.includes(marker)`), and reuses that entry's own group to set
 * its `matcher`. Two `upsert()` calls for the SAME script (hence the same
 * findable marker, since the command string is identical) would not create
 * two independent groups — the second call would just overwrite the first
 * one's `matcher`, silently losing the `Bash` registration. A distinct file
 * name gives each hook its own collision-free marker; see `bootstrap.sh`'s
 * own `wire_settings_json()` for the two, gated by the identical arming
 * condition (`mcpJsonCommitted()` — this hook has no replacement of its own
 * beyond `tooling/mcp-gitlab/` either, so it arms only where that condition
 * holds, exactly like `gitlab-fence.cjs`).
 *
 * Which field each tool is checked on:
 *   - Read / Write / Edit: `tool_input.file_path` — the ONLY path field any
 *     of these three take.
 *   - Glob: `tool_input.path` (the directory to search — optional, Claude
 *     Code defaults it to the session's own cwd when absent) is resolved
 *     the same way as `file_path` above; `tool_input.pattern` (the glob
 *     expression itself) is ALSO checked, by literal substring, against the
 *     secrets directory (see SECRETS_PATH_RE below) — a pattern can spell
 *     out a path segment on its own (e.g. `.claude/secrets/**`) with no
 *     `path` override at all.
 *   - Grep: `tool_input.path` (file or directory to search — optional) is
 *     resolved the same way; `tool_input.glob` (the file-filter glob, NOT
 *     the content-search pattern) is substring-checked for the same reason
 *     as Glob's own `pattern` above. `tool_input.pattern` — the regex Grep
 *     searches file CONTENT for — is deliberately never checked: it is text
 *     to search FOR, not a path to search IN. A search pattern that happens
 *     to contain the literal string ".claude/secrets" is looking for that
 *     string inside some OTHER file's content, not reading the secrets
 *     directory itself; denying on it would be a pure false positive with
 *     no security benefit.
 *
 * Path resolution — genuinely stronger than `gitlab-fence.cjs`'s own
 * SECRETS_PATH_RE substring test, and deliberately so: every field this
 * hook checks (`file_path`/`path`) is a SINGLE well-defined path argument,
 * not free-form shell text that has to be tokenized first, so it can be —
 * and is — resolved against the real filesystem instead of pattern-matched
 * as a string. `canonicalizeWithStatus()` below:
 *   1. Lexically resolves the candidate against `baseDir` (`path.resolve`)
 *      — this alone collapses a relative path and any `..` segment, and
 *      (since `path.resolve` runs under `path.win32` on a Windows host)
 *      accepts a backslash, a forward slash, or a mix of both as a
 *      separator.
 *   2. Strips a leading Windows extended-length / device-path prefix
 *      (`\\?\`, or `\\?\UNC\` — rewritten back to an ordinary `\\` UNC
 *      prefix rather than stripped bare) from the resolved path BEFORE the
 *      ancestor walk below (Task #273 rework round 1). Without this step
 *      `fs.realpathSync` misparses `\\?\` as a UNC host/share on this
 *      Node/Windows combination and throws `EISDIR` on EVERY ancestor —
 *      confirmed empirically, Node v24.15.0 — never once succeeding, which
 *      used to fall through to step 4's OLD behaviour (return the
 *      un-realpath'd literal) and let a `\\?\`-prefixed path to the
 *      secrets directory read as ALLOW. `path.resolve()` does not do this
 *      collapsing itself (confirmed: it returns a `\\?\`-prefixed string
 *      completely unchanged), so it has to happen here, explicitly.
 *   3. Walks UP from the (now de-prefixed) resolved path to the nearest
 *      ancestor that actually exists on disk and resolves THAT ancestor
 *      with `fs.realpathSync` — which follows a real symlink, or on
 *      Windows a directory junction/reparse point, wherever the
 *      filesystem already has one — then rejoins whatever path segments do
 *      not exist yet (e.g. a `Write` target with no file on disk yet).
 *      This is why a path that reaches the secrets directory only THROUGH
 *      an already-existing symlink/junction is caught even when the
 *      literal argument string never spells out `.claude/secrets` at all —
 *      the one shape a plain substring test (SECRETS_PATH_RE,
 *      `gitlab-fence.cjs`'s own leg) cannot, by construction, ever catch.
 *   4. **Fails CLOSED, not open, when this walk reaches the filesystem
 *      root having never once resolved a real ancestor** (Task #273
 *      rework round 1) — the shape the pre-fix `\\?\` bug actually hit,
 *      generalized past that one spelling: ANY future path form
 *      `fs.realpathSync` cannot resolve at all hits this SAME rule, not a
 *      per-spelling patch. `canonicalizeWithStatus()` itself still never
 *      throws and still returns its best-effort lexical fallback as a
 *      VALUE (only an unusable/empty `candidatePath` string returns a
 *      `null` value, unchanged from before) — but it now ALSO reports, out
 *      of band, whether the walk ever actually confirmed a real ancestor.
 *      `classifyAgainstSecretsDir()` treats "never confirmed" as a third
 *      outcome, distinct from both "resolves under secrets" and "resolves
 *      elsewhere": DENY. **The cost, stated plainly:** a path this hook
 *      cannot canonicalize at all is now denied even when it would, if it
 *      COULD be resolved, turn out to point somewhere entirely unrelated
 *      to the secrets directory — a false positive traded deliberately for
 *      the alternative this Task exists to close: a false ALLOW on a path
 *      this hook cannot vouch for.
 *   5. The comparison is case-insensitive (`String.toLowerCase()`), the
 *      same discipline SECRETS_PATH_RE's own `/i` flag already applies
 *      unconditionally (a Windows path and a POSIX one alike) — cheap
 *      insurance against a case-insensitive filesystem resolving two
 *      differently-cased spellings to the SAME real location that a
 *      case-sensitive string comparison would otherwise call different.
 *
 * Deliberately DUPLICATED, not `require()`d, from `gitlab-fence.cjs`:
 * SECRETS_PATH_RE below is byte-for-byte the same pattern `gitlab-fence.cjs`
 * defines inline for its own Bash-matcher leg. It is NOT imported from a
 * shared module on purpose — unlike `shell-tokenize.cjs` (shared because it
 * is genuinely complex, stateful logic three hooks would otherwise
 * reimplement slightly differently and let drift), this is one regex
 * literal, and `gitlab-fence.cjs`'s own header names its secrets-path leg
 * as one of the two that must fail CLOSED, never open, on a broken
 * dependency. A `require()` that could itself fail to load would hand this
 * hook a NEW way to fail OPEN it does not have today — a missing/corrupt
 * shared module silently allowing every Read/Write/Edit/Glob/Grep call via
 * the outer catch-all at the bottom of this file. Duplicating the regex
 * literal keeps each file's own fail-closed guarantee independent of the
 * other file's ability to load. There are exactly two copies of this
 * pattern in this repository, both named here — if it is ever changed,
 * change both.
 *
 * Known, accepted gap — named rather than implied away (checked
 * empirically, Task #273, not merely asserted): a bare `Glob` call with NO
 * `path` override and a pattern that names no path segment at all (e.g.
 * `Glob(pattern:"**", plus a bare ".pat" extension filter)` from the
 * project root) is NOT denied by this hook. Measured: Claude Code's own
 * `Glob` tool does not honour `.gitignore` — an unrestricted recursive
 * ".pat"-extension glob from the project root DOES
 * enumerate `.claude/secrets/gitlab/<role>.pat`'s own PATH, even though
 * nothing in the call names the secrets directory at all. `Grep`, checked
 * the same way, DOES honour `.gitignore` by default (a content search for
 * the token's own known prefix, with no `path` override, found nothing,
 * because `.claude/secrets/` is git-ignored and ripgrep's default behaviour
 * skips it) — an explicit `path` override is what defeats that default,
 * which is exactly the leg this hook closes for `Grep`. The `Glob` gap is a
 * real, narrower disclosure than this hook's own "Done when" bar (#273): it
 * reveals that the file exists and where — information `project_params.md`
 * §7 already documents in plain text for every role — never its CONTENT.
 * Catching it would require this hook to reimplement Claude Code's own
 * glob-expansion algorithm well enough to decide, for an ARBITRARY pattern
 * with no path anchor, whether it could ever match a path under the
 * secrets directory — out of proportion to what an enumerated
 * regex/path-resolution check can do reliably, and not attempted here.
 * `Read` and `Grep` — the two tools that can actually return the token's
 * CONTENT — are the ones this hook exists to close, and both are closed by
 * the resolution above.
 *
 * Fail-open by design on a malformed/unreadable PAYLOAD, exactly like the
 * rest of this hook family — a broken guard must never block every
 * Read/Write/Edit/Glob/Grep call in a session (unparsable JSON, an
 * unusable `tool_name`, or a path field that is not a non-empty string,
 * all allow — see FILE_TOOLS and `canonicalizeWithStatus()`'s own `null`
 * value for those shapes). `canonicalizeWithStatus()` itself still never
 * THROWS: every filesystem call inside it is caught locally, so a broken
 * guard never crashes and never blocks on that account either.
 *
 * Fails CLOSED, not open, on a payload that parses and names a real path
 * field this hook could not resolve against the real filesystem AT ALL
 * (Task #273 rework round 1 — see "Path resolution" step 4 above). That
 * was FALSE before this rework: the ancestor walk's fallback used to treat
 * "cannot resolve this path form at all" exactly like "this segment does
 * not exist yet" and hand back the un-realpath'd literal, which then
 * compared unequal to the (normally-resolved) secrets directory and read
 * as ALLOW — confirmed live against a `\\?\`-prefixed path to a real PAT
 * file (Task #273 MR !301 review round 1, note 15512). A real-filesystem
 * check that cannot complete is not the "malformed input" case the
 * fail-open policy above was ever meant to cover — it is this hook's own
 * last line, where "could not resolve" must never silently become
 * "allow".
 */

'use strict';

const fs = require('fs');
const path = require('path');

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
      ruleHitJournal.record({ source: 'gitlab-secrets-file-fence', rule: 'gitlab-secrets-file-fence:' + rule, kind: 'deny', payload });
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
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

// Byte-for-byte identical to gitlab-fence.cjs's own SECRETS_PATH_RE — see
// the header comment ("Deliberately DUPLICATED, not require()d") for why
// this is a second copy rather than a shared import.
const SECRETS_PATH_RE = /\.claude[\\/]secrets(?:[\\/]|$)/i;

const SECRETS_DIR_SEGMENTS = ['.claude', 'secrets'];

const FILE_TOOLS = new Set(['Read', 'Write', 'Edit', 'Glob', 'Grep']);

// Windows extended-length / device-path prefixes. Only the leading-slash
// spellings matter here — this hook only ever sees these on an absolute
// path (a bare relative segment cannot carry one) — see the header
// comment's "Path resolution" step 2 for why stripping this matters and
// why `path.resolve()` itself does not do it.
const DEVICE_PATH_UNC_PREFIX = '\\\\?\\UNC\\';
const DEVICE_PATH_PREFIX = '\\\\?\\';

/**
 * Strips a leading `\\?\UNC\` (rewritten back to an ordinary `\\` UNC
 * prefix) or bare `\\?\` device-path prefix from `p`, case-insensitively.
 * Returns `p` unchanged when neither prefix is present. Never throws.
 */
function stripExtendedLengthPrefix(p) {
  if (typeof p !== 'string' || p === '') return p;
  const lower = p.toLowerCase();
  if (lower.startsWith(DEVICE_PATH_UNC_PREFIX.toLowerCase())) {
    return '\\\\' + p.slice(DEVICE_PATH_UNC_PREFIX.length);
  }
  if (lower.startsWith(DEVICE_PATH_PREFIX.toLowerCase())) {
    return p.slice(DEVICE_PATH_PREFIX.length);
  }
  return p;
}

/**
 * Best-effort canonical absolute path for `candidatePath`, resolved against
 * `baseDir`, PLUS whether the ancestor walk ever actually confirmed a real
 * filesystem entry. See the header comment's "Path resolution" section for
 * the full algorithm. Never throws.
 *
 * Returns `{ value: null, unresolved: false }` only when `candidatePath` is
 * not a usable, non-empty string (the payload-shape case — stays fail-open,
 * unchanged from before this rework).
 *
 * Otherwise always returns a non-null `value` (the best-effort lexical
 * resolution at minimum) plus `unresolved`, which is `true` exactly when
 * the walk reached the filesystem root having never once resolved a real
 * ancestor via `fs.realpathSync` — the "could not canonicalize this path
 * AT ALL" case this rework (Task #273 rework round 1) now tells apart from
 * an ordinary not-yet-existing `Write` target (which DOES resolve at least
 * one real ancestor above itself).
 */
function canonicalizeWithStatus(candidatePath, baseDir) {
  if (typeof candidatePath !== 'string' || candidatePath === '') {
    return { value: null, unresolved: false };
  }
  let resolved;
  try {
    resolved = path.resolve(baseDir, candidatePath);
  } catch {
    return { value: null, unresolved: false };
  }
  resolved = stripExtendedLengthPrefix(resolved);
  const suffix = [];
  let cur = resolved;
  for (;;) {
    let real;
    try {
      real = fs.realpathSync(cur);
    } catch {
      const parent = path.dirname(cur);
      if (parent === cur) {
        // Reached the filesystem root without ever resolving a single
        // ancestor for real — fail CLOSED (header, "Path resolution" step
        // 4): report `unresolved: true` rather than silently handing back
        // the lexical fallback as if it were trustworthy.
        return { value: resolved, unresolved: true };
      }
      suffix.unshift(path.basename(cur));
      cur = parent;
      continue;
    }
    return { value: suffix.length ? path.join(real, ...suffix) : real, unresolved: false };
  }
}

/** True when `child` is `parent` itself or lies anywhere underneath it (case-insensitive — see header). */
function isEqualOrUnder(child, parent) {
  const c = child.toLowerCase();
  const p = parent.toLowerCase();
  if (c === p) return true;
  const withSep = p.endsWith(path.sep) ? p : p + path.sep;
  return c.startsWith(withSep);
}

/**
 * Classifies `candidatePath` (a value straight out of a tool_input field —
 * possibly relative, possibly carrying `..`, possibly reaching the secrets
 * directory only through an existing symlink/junction) against the secrets
 * directory of `projectDir`. Returns one of:
 *   - `'under-secrets'` — resolves equal to or underneath the secrets dir.
 *   - `'unresolved'` — the path (or the secrets dir's own reference point)
 *     could not be canonicalized against the real filesystem AT ALL (Task
 *     #273 rework round 1's fail-closed rule — header, "Path resolution"
 *     step 4). Callers MUST treat this the same as `'under-secrets'` — a
 *     path this hook cannot vouch for is denied, never silently allowed.
 *   - `'elsewhere'` — resolved for real and genuinely lies outside the
 *     secrets directory.
 *   - `'not-applicable'` — `candidatePath` was not a usable, non-empty
 *     string (the payload-shape case; callers treat this as allow).
 */
function classifyAgainstSecretsDir(candidatePath, projectDir) {
  const secrets = canonicalizeWithStatus(path.join(...SECRETS_DIR_SEGMENTS), projectDir);
  const candidate = canonicalizeWithStatus(candidatePath, projectDir);
  if (candidate.value === null) return 'not-applicable';
  if (secrets.value === null) return 'not-applicable'; // secrets dir itself unresolvable as a string — nothing to compare against
  if (secrets.unresolved || candidate.unresolved) return 'unresolved';
  return isEqualOrUnder(candidate.value, secrets.value) ? 'under-secrets' : 'elsewhere';
}

function pathDenyMessage(toolName, field, rawValue) {
  return (
    '**Blocked: this `' + toolName + '` call\'s `' + field + '` resolves under the secrets ' +
    'directory (`.claude/secrets`).** The mcp-gitlab server already reads your role\'s own token ' +
    'directly (#248/#251) — nothing a session needs to do requires reading, writing, listing, or ' +
    'searching the secrets directory through the harness\'s own file tools either (#248/#273, ' +
    'extending the Bash-only fence of #259). This holds regardless of how the path was spelled — ' +
    'relative, with `..`, with mixed separators, or reached only through an existing ' +
    'symlink/junction — the check follows the real filesystem, not the literal argument string. If a ' +
    'command genuinely needs a human\'s credential outside the MCP\'s coverage, compose it as text ' +
    'and hand it to the human to run in their OWN external terminal — never through this session. See ' +
    'the "Escape hatch" section of `docs/mcp-gitlab.md`. (Fed value: `' + rawValue + '`.)'
  );
}

function patternDenyMessage(toolName, field, rawValue) {
  return (
    '**Blocked: this `' + toolName + '` call\'s `' + field + '` names a path under the secrets ' +
    'directory (`.claude/secrets`).** Same reasoning as the `file_path`/`path` denial this hook also ' +
    'enforces (#248/#273) — see `docs/mcp-gitlab.md`\'s "The fence" section. (Fed value: `' + rawValue + '`.)'
  );
}

/**
 * Task #273 rework round 1: the fail-closed sibling of `pathDenyMessage()`
 * — fired when `classifyAgainstSecretsDir()` returns `'unresolved'` rather
 * than `'under-secrets'`. Says PLAINLY that the path itself is not proven
 * to be inside the secrets directory, only that this hook could not tell
 * either way and denies on that basis — see header, "Path resolution"
 * step 4 for the cost this trades for.
 */
function unresolvableDenyMessage(toolName, field, rawValue) {
  return (
    '**Blocked: this `' + toolName + '` call\'s `' + field + '` could not be resolved against the ' +
    'real filesystem at all** (`fs.realpathSync` failed on every ancestor, up to the filesystem ' +
    'root — e.g. an unstripped Windows extended-length/device-path prefix hits this). A path this ' +
    'hook cannot canonicalize is a path it cannot vouch for, so it is denied rather than assumed ' +
    'safe (Task #273 rework round 1) — this is a deliberate trade: an unresolvable path to a file ' +
    'genuinely unrelated to the secrets directory is denied too, in exchange for never silently ' +
    'ALLOWing a path this hook could not actually check. If a command genuinely needs a human\'s ' +
    'credential outside the MCP\'s coverage, compose it as text and hand it to the human to run in ' +
    'their OWN external terminal — never through this session. See the "Escape hatch" section of ' +
    '`docs/mcp-gitlab.md`. (Fed value: `' + rawValue + '`.)'
  );
}

/**
 * Evaluates one already-validated `{toolName, toolInput}` pair against
 * every check this hook makes. Returns `null` on allow, or a deny-message
 * string.
 */
function evaluate(toolName, toolInput, projectDir) {
  const filePath = typeof toolInput.file_path === 'string' ? toolInput.file_path : null;
  if (filePath !== null) {
    const verdict = classifyAgainstSecretsDir(filePath, projectDir);
    if (verdict === 'under-secrets') return tag('secrets-path', pathDenyMessage(toolName, 'file_path', filePath));
    if (verdict === 'unresolved') return tag('path-unresolvable', unresolvableDenyMessage(toolName, 'file_path', filePath));
  }

  if (toolName === 'Glob' || toolName === 'Grep') {
    const dirPath = typeof toolInput.path === 'string' ? toolInput.path : null;
    if (dirPath !== null) {
      const verdict = classifyAgainstSecretsDir(dirPath, projectDir);
      if (verdict === 'under-secrets') return tag('secrets-path', pathDenyMessage(toolName, 'path', dirPath));
      if (verdict === 'unresolved') return tag('path-unresolvable', unresolvableDenyMessage(toolName, 'path', dirPath));
    }

    const patternField = toolName === 'Glob' ? 'pattern' : 'glob';
    const patternValue = toolInput[patternField];
    if (typeof patternValue === 'string' && SECRETS_PATH_RE.test(patternValue)) {
      return tag('secrets-pattern', patternDenyMessage(toolName, patternField, patternValue));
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

  const toolName = input && input.tool_name;
  const toolInput = input && input.tool_input;
  if (typeof toolName !== 'string' || !toolInput || typeof toolInput !== 'object') return allow();
  if (!FILE_TOOLS.has(toolName)) return allow();

  const projectDir =
    process.env.CLAUDE_PROJECT_DIR ||
    (typeof input.cwd === 'string' && input.cwd !== '' ? input.cwd : null) ||
    process.cwd();

  const verdict = evaluate(toolName, toolInput, projectDir);
  if (verdict !== null) return deny(verdict, lastLeg, input);
  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every file-tool call.
  allow();
}

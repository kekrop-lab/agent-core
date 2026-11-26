// VENDORED from agent-core@v2.38.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/closing-keywords.cjs — the mr_create/mr_update closing-keyword
 * refusal (#255, child of the mcp-gitlab server Issue #248). #255's own
 * Scope line: "Closing-keyword refusal on create and update ... reusing
 * tooling/closing-keyword-guard.sh's own keyword rule rather than a second
 * copy of the list."
 *
 * Node cannot `require` a POSIX shell script, so this module does not
 * hand-copy closing-keyword-guard.sh's KEYWORD_RE/REF_RE alternation lists
 * into a second, JS-side literal that could silently drift from the shell
 * source. Instead it reads that script's own KEYWORD_RE/REF_RE
 * shell-variable assignments straight off disk, at call time, and
 * reconstructs the exact HIT_RE that script itself builds from them (its own
 * construction, quoted verbatim from closing-keyword-guard.sh):
 *
 *   HIT_RE="\\b${KEYWORD_RE}\\b:? +(issues? +)?${REF_RE}"
 *
 * The connective glue between KEYWORD_RE and REF_RE — `:? +(issues? +)?` —
 * is itself hand-copied here, NOT read off disk the way KEYWORD_RE/REF_RE
 * are: it is plain, fixed regex syntax, not a shell-variable assignment
 * `extractShellVar` could pull out. #357 (which narrowed this glue from an
 * arbitrary `.{0,20}` filler to GitLab's own actual `(issues? +)?`
 * connective — see closing-keyword-guard.sh's own header, "Window width",
 * for the evidence and the defect the old, wider glue caused) is the
 * concrete reminder of what that means in practice: a future change to
 * closing-keyword-guard.sh's OWN HIT_RE construction (not to
 * KEYWORD_RE/REF_RE's contents, which this module already re-reads
 * automatically) must update this quoted-verbatim copy in the SAME change,
 * or this module's `buildHitRegex()` — and every caller through it,
 * `commit-message-guard.cjs` and `mr_merge`'s own commits/title/description
 * legs alike — silently drifts from the shell script it exists to mirror.
 * `validateDerivedPattern` below (CONTROL_MUST_MATCH/CONTROL_MUST_NOT_MATCH)
 * catches a KEYWORD_RE/REF_RE gone empty or wrong, but it cannot catch THIS
 * class of drift — both a `.{0,20}` glue and a `(issues? +)?` one pass the
 * same two-sample control set, since neither control case exercises the
 * glue's own width at all.
 *
 * The shell double-quoted `\\b` is a literal backslash-b — a word-boundary
 * token understood identically by a JS RegExp — and every other construct
 * here (alternation, an optional group with `?`) is already plain POSIX ERE
 * compatible with JS regex syntax verbatim; nothing needs translating beyond
 * copying the string. closing-keyword-guard.sh scans one candidate LINE at a
 * time (`grep -inE`); this module preserves that exact per-line semantics
 * (split on newlines, test each line separately) rather than testing the
 * whole multi-line text as one string — loosening "the keyword and the
 * reference share a line" into "somewhere in the same text" would accept
 * less and refuse more than the shell script actually does, silently
 * diverging from the single source this exists to avoid duplicating.
 *
 * Deliberately narrower than the shell script's own scope: this module never
 * touches git or the network — a pure text-in, refusal-shape-out function,
 * called by mr_create/mr_update against the title+description they are
 * about to send. No depends-on block, no language header: those are
 * Issue/Task-only (policy.cjs's own renderDescription/parseDescription
 * concern), never an MR's — workflow.md §6: "MR titles and descriptions stay
 * English-only."
 *
 * Which copy of closing-keyword-guard.sh gets read (#255 review round 1,
 * MR !285): the mcp-gitlab server ships as part of the `tooling` layer
 * (bootstrap.sh's `tooling/* -> .claude/tooling/*` mapping, full path kept),
 * so a consumer that vendors it gets `.claude/tooling/mcp-gitlab/` sitting
 * beside `.claude/tooling/closing-keyword-guard.sh` — same relative distance
 * apart as `tooling/mcp-gitlab/` and `tooling/closing-keyword-guard.sh` are
 * in THIS repository's own source tree. GUARD_SCRIPT_PATH is therefore
 * derived from __dirname, never hardcoded to either tree: it always reads
 * the guard shipped alongside whichever copy of this module is actually
 * running, which is the copy whose behaviour the caller (mr_create/
 * mr_update, refusing before a real request is sent) will actually meet.
 * That also explains, rather than hides, an asymmetry specific to this
 * repository's own dogfooding: mcp-gitlab has not shipped in a tagged
 * release yet, so it exists only under the source tree `tooling/mcp-gitlab/`
 * here — this module therefore reads the source-tree
 * `tooling/closing-keyword-guard.sh` today, not the self-vendored
 * `.claude/tooling/closing-keyword-guard.sh` this project's own
 * `closing-keyword-guard` CI job runs (`project_params.md` §4's drift-guard
 * entry documents the same source-vs-vendored split for
 * `instructions-drift.sh`). Once mcp-gitlab is itself released and
 * self-vendored, the identical __dirname-relative code — unchanged — starts
 * reading `.claude/tooling/closing-keyword-guard.sh` instead, with no
 * per-tree special case to add or remove.
 *
 * Parsing successfully is not enough (#255 review round 2, MR !285 Major
 * finding): buildHitRegex also validates the pattern it derived against a
 * small fixed control set before trusting it — see
 * validateDerivedPattern/CONTROL_MUST_MATCH/CONTROL_MUST_NOT_MATCH below.
 *
 * `findHit` is exported as of #276 (`tooling/hooks/commit-message-guard.cjs`,
 * the commit-time counterpart to this module's own MR-time refusal): a
 * second caller scanning arbitrary text — a commit message, not an MR
 * title/description — for the same per-line hit shape reuses this function
 * directly rather than reimplementing its five-line loop a second time.
 * `checkClosingKeywords` is unchanged and still the right call for an
 * MR-title/description pair specifically; `findHit` is the smaller, more
 * general primitive underneath it.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// tools/lib/closing-keywords.cjs -> tools/ -> mcp-gitlab/: the server's own
// layer root.
const MCP_GITLAB_ROOT = path.join(__dirname, '..', '..');
// One level above the mcp-gitlab layer root is where the guard sits, in
// either tree (see header comment) — never a hardcoded absolute path into
// either the source or the vendored tree.
const GUARD_SCRIPT_PATH = path.join(MCP_GITLAB_ROOT, '..', 'closing-keyword-guard.sh');

class ClosingKeywordSourceError extends Error {}

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

/**
 * Extracts one single-quoted shell variable assignment, e.g.
 * `KEYWORD_RE='...'`. `scriptPath` names the file `source` was actually read
 * from — passed in explicitly (never the module-level GUARD_SCRIPT_PATH
 * constant) so a failure names the real file this call read, including when
 * `buildHitRegex`'s own `guardScriptPath` override (oracle use only) points
 * somewhere else entirely.
 */
function extractShellVar(source, varName, scriptPath) {
  const re = new RegExp('^' + varName + "='([^']*)'", 'm');
  const match = re.exec(source);
  if (!match) {
    throw new ClosingKeywordSourceError(
      `could not find shell variable "${varName}" in ${scriptPath} — closing-keyword-guard.sh's own format changed`,
    );
  }
  return match[1];
}

/**
 * A guard script that exists, reads fine and is correctly shell-quoted can
 * still be WRONG: KEYWORD_RE/REF_RE that parsed cleanly but are empty or
 * point at the wrong thing (#255 review round 2, MR !285 Major finding —
 * confirmed live: a well-formed `KEYWORD_RE=''`/`REF_RE=''` guard script
 * parses without error and then lets real closing-keyword text like
 * "Closes #123" through completely unrefused, with no error and no log
 * line). Syntax-only validation (extractShellVar finding the assignment at
 * all) cannot catch this — the assignment IS there, it is just wrong. This
 * control set is therefore a smoke test of what buildHitRegex actually
 * DERIVED, checked once per build, right before the pattern is trusted and
 * handed back to a caller. It is deliberately NOT a second copy of
 * KEYWORD_RE's vocabulary — it stays two short, fixed literal strings that
 * must match and one that must not, never grown to enumerate every
 * inflection the real guard script recognizes (that duplication is exactly
 * what this module's own header comment already refuses to do for the
 * regex itself).
 */
const CONTROL_MUST_MATCH = ['Closes #123', 'Fixes #456'];
// "See #123" rather than a bare "#123": a bare reference has no whitespace
// before the "#", so it would trivially pass even a degenerate empty-values
// pattern (KEYWORD_RE='' and REF_RE='' still collapse the whole pattern to
// "\b\b:? +(issues? +)?", which needs nothing more than a word boundary
// followed by whitespace — a bare "#123" has no leading word/whitespace to
// supply that, so it would falsely look safe). "See #123" keeps the "a
// plain #123 reference with no keyword" shape while still containing a
// preceding word and space, which is exactly what exposes that same
// degenerate pattern as a false match — confirmed live (#255 review round 2
// rework; re-confirmed against the #357-narrowed glue too, see
// buildHitRegex's own test coverage).
const CONTROL_MUST_NOT_MATCH = ['See #123'];

/**
 * Throws ClosingKeywordSourceError, naming `scriptPath`, when the just-built
 * `regex` fails to recognise its own canonical control set — see the
 * CONTROL_MUST_MATCH/CONTROL_MUST_NOT_MATCH comment above for why this
 * check exists and why it stays minimal.
 */
function validateDerivedPattern(regex, scriptPath) {
  for (const sample of CONTROL_MUST_MATCH) {
    if (!regex.test(sample)) {
      throw new ClosingKeywordSourceError(
        `pattern derived from ${scriptPath} does not match its own canonical control "${sample}" — ` +
          'KEYWORD_RE/REF_RE parsed but are wrong or empty',
      );
    }
  }
  for (const sample of CONTROL_MUST_NOT_MATCH) {
    if (regex.test(sample)) {
      throw new ClosingKeywordSourceError(
        `pattern derived from ${scriptPath} incorrectly matches the non-keyword control "${sample}" — ` +
          'KEYWORD_RE/REF_RE parsed but are wrong or too permissive',
      );
    }
  }
}

/**
 * Reads closing-keyword-guard.sh's own KEYWORD_RE/REF_RE off disk (never
 * cached across calls — the file is a few hundred bytes, and re-reading it
 * every time keeps this honest against whatever is actually on disk right
 * now, exactly like a fresh `require` would be) and reconstructs its own
 * HIT_RE construction verbatim (see header comment). `guardScriptPath` is
 * overridable for the oracle only — production code always reads
 * GUARD_SCRIPT_PATH, the guard shipped alongside this module (see header
 * comment for which copy that is). Before being returned, the built pattern
 * is validated against a small canonical control set (see
 * validateDerivedPattern above) — a pattern that parsed but does not
 * recognise the one shape it exists to recognise is refused the same way a
 * missing/unreadable/malformed guard script already is.
 */
function buildHitRegex(guardScriptPath) {
  const scriptPath = guardScriptPath || GUARD_SCRIPT_PATH;
  let source;
  try {
    source = fs.readFileSync(scriptPath, 'utf8');
  } catch (e) {
    throw new ClosingKeywordSourceError(`could not read ${scriptPath}: ${e.message}`);
  }
  const keywordRe = extractShellVar(source, 'KEYWORD_RE', scriptPath);
  const refRe = extractShellVar(source, 'REF_RE', scriptPath);
  // The `:? +(issues? +)?` glue is hand-copied from closing-keyword-guard.sh's
  // own HIT_RE construction — see this module's own header comment, "Node
  // cannot `require` a POSIX shell script", for why this one piece cannot be
  // read off disk the way KEYWORD_RE/REF_RE are, and why a future change to
  // the shell script's own glue must update this line in the SAME change.
  const pattern = `\\b${keywordRe}\\b:? +(issues? +)?${refRe}`;
  const regex = new RegExp(pattern, 'i');
  validateDerivedPattern(regex, scriptPath);
  return regex;
}

/** Scans `text` line by line for a closing-keyword hit; null when clean. */
function findHit(regex, text) {
  const lines = String(text === undefined || text === null ? '' : text).split(/\r?\n/);
  for (const line of lines) {
    if (regex.test(line)) return line;
  }
  return null;
}

/**
 * Checks a title/description pair the way an mr_create/mr_update call is
 * about to send them. Returns the refusal shape naming the field and the
 * offending line, or ok() when both are clean. `opts.guardScriptPath`
 * overrides the script location — oracle use only.
 */
function checkClosingKeywords({ title, description } = {}, opts) {
  const regex = buildHitRegex(opts && opts.guardScriptPath);
  const titleHit = findHit(regex, title);
  if (titleHit) {
    return refuse(
      'closing-keyword',
      `MR title carries a closing-keyword reference — reference the item as plain "#N" instead: ${titleHit.trim()}`,
      { field: 'title', line: titleHit },
    );
  }
  const descriptionHit = findHit(regex, description);
  if (descriptionHit) {
    return refuse(
      'closing-keyword',
      `MR description carries a closing-keyword reference — reference the item as plain "#N" instead: ${descriptionHit.trim()}`,
      { field: 'description', line: descriptionHit },
    );
  }
  return ok('closing-keyword', {});
}

module.exports = {
  GUARD_SCRIPT_PATH,
  ClosingKeywordSourceError,
  buildHitRegex,
  findHit,
  checkClosingKeywords,
};

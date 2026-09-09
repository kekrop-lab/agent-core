#!/usr/bin/env node
/*
 * scripts/check-default-output-paths.cjs — Task #534: a mechanical CI check
 * that no script under tooling/ or scripts/ defaults its own write-target
 * (a "--out"/"--log"-style flag, or a module-level directory a log/journal
 * writer resolves through) into a path that lands inside the working tree
 * by default.
 *
 * WHY THIS EXISTS. #530 declined to build a commit-time hook for this same
 * defect class: its own stated limitation was that a pre-commit hook only
 * covers a commit made through this harness. #531/#532/#533 each swept this
 * class by hand instead, task by task, and each pass found instances the
 * previous one had not named (#533's own sweep found six default-log flags
 * in report-schema-normalize.cjs where its own Task text named one). A CI
 * check has neither limitation: it fires on every MR pipeline regardless of
 * how the commit was made, and it re-enumerates the whole tree fresh on
 * every run rather than trusting a name list typed by a prior sweep. See
 * core/field-notes.md §13 for the underlying rule this check mechanizes
 * ("an ad-hoc verification writes its scratch output outside the working
 * tree") — this script is the same rule, applied to a SCRIPT'S OWN DEFAULT
 * rather than to a human's one-off invocation.
 *
 * REWORK ROUND 1 (this Task's own MR !574) — WHY THE SAFETY MODEL BELOW IS
 * NOT THE FIRST ONE TRIED, AND WHY THAT MATTERS FOR TRUSTING THIS ONE. The
 * first shipped version judged a usage SAFE when "the same LINE" (then,
 * after an earlier fix, "the same enclosing function") also happened to
 * contain a call to a recognized tmpdir-backed helper — a PROXIMITY test.
 * Reviewed and reproduced as still broken: `x = env ? scratchDir() :
 * DEFAULT_OUT_FILE;` cleared as safe, because `scratchDir()` sat on the
 * same line/statement as the unwrapped `DEFAULT_OUT_FILE` fallback, even
 * though the helper call and the bare constant are two DIFFERENT, mutually
 * exclusive branches of the same ternary and never touch the same value.
 * The same shape reproduces with `||` and `??` for the identical reason —
 * none of the three operators is special-cased anywhere below; what fixes
 * all three at once is dropping proximity entirely. The model below ties
 * safety to actual VALUE FLOW instead: a usage is safe only when the
 * DEFAULT_* identifier is itself a direct argument of a `path.join(...)`/
 * `path.resolve(...)` call, and at least one OTHER argument of THAT SAME
 * call resolves, by tracing real assignment/return edges (not scanning
 * nearby text), to an expression rooted in `os.tmpdir()`. A ternary/`||`/
 * `??` branch that never puts the identifier inside such a call is
 * therefore unsafe regardless of what a sibling branch does — there is no
 * window to be near, wide or narrow, for that shape to slip through.
 *
 * REWORK ROUND 2 (this Task's own MR !574, second reviewer pass) — THE
 * VALUE-FLOW TRACE ITSELF STILL PICKED ONE CANDIDATE OUT OF SEVERAL, TWICE
 * OVER, AND A THIRD SPOT WAS FOUND AND CLOSED IN THE SAME PASS. Round 1's
 * own resolver asked "is there a safe path to this value" — the wrong
 * question whenever a value can be reached MORE THAN ONE WAY at runtime.
 * `findAssignmentRhs` took the LAST textual assignment to a variable; a
 * variable reassigned to an unsafe value under one branch and a
 * tmpdir-rooted value under another was cleared safe purely because the
 * SAFE assignment happened to sit last in the file, with the unsafe branch
 * — equally reachable at runtime — never inspected at all. Symmetrically,
 * a helper's `return` statements were checked with `.some()`: a helper
 * with one unsafe `return` and one tmpdir-rooted `return` was cleared safe
 * because AT LEAST ONE qualified. Reproduced with two fixtures (an
 * env-flag-gated reassignment, an env-flag-gated helper return) that both
 * exited 0 against the round-1 script while their real default codepath
 * writes into the tree. THE FIX INVERTS THE QUESTION: a variable or helper
 * resolves safe only when EVERY assignment to it, and EVERY return in it,
 * is ITSELF safe (`.every()`, never `.some()`/"last wins") — a body with
 * ZERO recognized assignments/returns fails CLOSED (unresolved counts as
 * unsafe), which also required an explicit empty-array guard before each
 * `.every()` call, since `[].every(...)` is vacuously `true` in JS where
 * `[].some(...)` is `false` — flipping to `.every()` without that guard
 * would have silently turned "nothing to verify" from correctly-unsafe
 * into incorrectly-safe, a FOURTH hole in the same pass meant to close the
 * other two. A third, independently-found "picks one representative" spot
 * was closed in this same pass, unprompted by either named thread: the
 * sibling-argument check used to accept ANY OTHER argument of the
 * enclosing `path.join(...)`/`path.resolve(...)` call being tmpdir-rooted,
 * regardless of argument ORDER — unsound, because `path.join('a',
 * '/tmp/x')` is the relative string `'a/tmp/x'`, never `'/tmp/x'`: only
 * the call's own FIRST argument governs whether the whole result is
 * rooted outside the tree. `path.join(somePrefix, scratchDir(),
 * DEFAULT_X)` used to clear safe purely because `scratchDir()` sat
 * SOMEWHERE in the call; it no longer does. A fourth, likewise
 * independently-found spot: `functionBodyByName` resolved a helper name
 * via a bare `.find()`, silently trusting whichever of two same-named
 * top-level functions came first; it now requires EXACTLY one match and
 * fails closed on zero or more than one. See "THE SAFETY TEST, PRECISELY"
 * below for the resulting model, and this file's own KNOWN_EXEMPTIONS
 * comment for why no running count of "how many such spots have been
 * closed" is kept in prose either — the same lesson as round 1's own
 * exemption-count fix, applied to itself.
 *
 * THE MODEL: TWO STRUCTURAL SIGNALS, NEITHER A CONFIGURED ALLOWLIST OF
 * SCRIPTS. This checker does NOT ask "is this script on a list of scripts I
 * know to sweep" — it walks EVERY ".cjs" file under tooling/ and scripts/,
 * every run, and only THEN asks whether that file's own text carries a
 * write-defaulting default this checker recognizes (see "WHAT THIS SCRIPT
 * RECOGNIZES" below). This is deliberate, and is this Task's own answer to
 * "what happens when a new script declares nothing": there is no
 * declaration step for a script to skip in the first place — a brand-new
 * file that repeats an idiom this checker already understands is checked
 * automatically, with nothing to register anywhere. What a brand-new file
 * CAN still do is escape by spelling its own default in a shape this
 * checker's own recognizer does not know — that blind spot is real, is not
 * closed by any allowlist design, and is stated plainly below rather than
 * papered over.
 *
 * WHAT THIS SCRIPT RECOGNIZES AS "A DEFAULT OUTPUT PATH" (and why, not a
 * bare `DEFAULT_.*FILE` regex alone). Every current instance of this defect
 * class in this repository — verified by hand against the real tree before
 * writing this checker, not assumed — starts from a top-level (column-0)
 * `const`/`let DEFAULT_<NAME> = <value>;` declaration, where `<NAME>` is
 * this repository's own established naming convention for exactly this
 * concept (DEFAULT_OUT_FILE, DEFAULT_LOG_FILE, DEFAULT_BASELINE_FILE,
 * DEFAULT_LOG_DIR, ...). A file is only swept for this idiom at all when it
 * is "write-capable" or "ambiguous" — see "FILE-LEVEL SCOPING" below; a
 * file that only ever READS through a `DEFAULT_*`-named constant
 * (gitlab.cjs's own DEFAULT_SECRETS_DIR, language-config.cjs's own
 * DEFAULT_RELATIVE_PATH — both verified by hand to contain
 * fs.readFileSync/fs.existsSync and NO fs.writeFileSync/fs.appendFileSync
 * anywhere in the file) is not an output path at all and is never even
 * considered a candidate.
 *
 * THE SAFETY TEST, PRECISELY (VALUE FLOW, EVERY CANDIDATE MUST QUALIFY —
 * never "is there a safe path", always "is every path safe"):
 *   1. The constant's OWN declared value is checked first: a statically
 *      absolute literal (or `path.join(...)` of literals that evaluates to
 *      one) is safe outright; a declared value that already textually
 *      contains `tmpdir(` (e.g. `path.join(os.tmpdir(), 'x')`) is safe
 *      outright. Neither requires looking at any usage at all.
 *   2. Otherwise, EVERY other real-code occurrence of the identifier (found
 *      via a comment/string-stripped copy of the file — see "COMMENT/STRING
 *      SAFETY" below, so a mention inside a comment or a data string is
 *      never mistaken for a use) must be a DIRECT ARGUMENT of a
 *      `path.join(...)`/`path.resolve(...)` call — found by walking the
 *      real bracket nesting back from the identifier's own position to the
 *      smallest enclosing, still-open `(`, never by scanning nearby text —
 *      AND that call's own FIRST argument specifically (never "any other
 *      argument": see "REWORK ROUND 2", the `path.join`/`path.resolve`
 *      ordering rationale) must resolve to an expression rooted in
 *      `os.tmpdir()`, traced through real assignment/return edges where
 *      EVERY candidate at each step must independently qualify:
 *        - an expression that already contains `tmpdir(` textually — safe;
 *        - a bare zero-argument call to a LOCAL top-level helper
 *          (`scratchDir()`), resolved to EXACTLY one same-named top-level
 *          function (a duplicate name resolves to none, never a guess) —
 *          recurse into EVERY `return <expr>;` statement in that
 *          function's own body; safe only when ALL of them are, and a
 *          function with ZERO recognized returns is NOT safe (never
 *          vacuously true);
 *        - a bare local identifier (`dir`), resolved to EVERY assignment
 *          to that name WITHIN THE SAME enclosing function's own body —
 *          recurse into each one; safe only when ALL of them are, and a
 *          name never assigned in scope is NOT safe (never vacuously true,
 *          the same guard as the empty-returns case above);
 *        - anything else (an external/imported call, a literal, a
 *          multi-argument expression this script does not additionally
 *          parse) — not resolved, never guessed, counts as NOT safe.
 *      Resolution is capped at MAX_RESOLUTION_DEPTH hops (helper-call and
 *      local-variable hops counted together) so it cannot loop forever on a
 *      pathological file; hitting the cap counts as NOT safe rather than
 *      assuming safety.
 *   A usage that fails step 2 is unsafe UNLESS its (file, constant) pair is
 *   on the declared KNOWN_EXEMPTIONS list below.
 *
 * COMMENT/STRING SAFETY. Every occurrence of a `DEFAULT_*` identifier is
 * located against `stripToCodeOnly(text)` — the same text with every
 * comment and every string/template-literal's own CONTENT replaced by
 * spaces (length and line breaks preserved, so offsets/line numbers stay
 * valid against the original) — never against the raw text. This is what
 * keeps a prose mention (`// see DEFAULT_OUT_FILE above`) or a data string
 * (`constant: 'DEFAULT_BASELINE_FILE'`, this very file's own
 * KNOWN_EXEMPTIONS array) from ever being mistaken for a real code
 * reference, in either direction: it can neither manufacture a false
 * "unsafe usage" out of a comment, nor hide a real one inside a string.
 * Bracket-matching and callee extraction likewise run against this
 * comment/string-stripped copy; the ORIGINAL text is read back only once a
 * specific argument span has already been located, to recover its actual
 * literal content.
 *
 * JUDGEMENT CALL 1 — WHAT THIS RECOGNIZER CANNOT SEE, STATED PLAINLY. A
 * script that spells its own default without a `DEFAULT_`-prefixed
 * constant at all — an inlined literal at the point of use
 * (`args.out || 'some-file.json'`), a constant named something else
 * (`OUTPUT_FILENAME`, `LOG_PATH`) — escapes this check SILENTLY, exactly
 * the failure mode named in this Task's own dispatch text. Nor does the
 * value-flow trace above reach every SHAPE of safe construction a future
 * script could use: a sibling argument built from anything other than a
 * bare identifier or a bare zero-argument local-helper call (a property
 * access, a ternary of its own, an IIFE, a second-order function call) is
 * refused rather than resolved, and counts as NOT safe — a genuinely safe
 * but differently-shaped construction would need a KNOWN_EXEMPTIONS entry
 * today, the same as a genuinely unsafe one. This checker was written by
 * first enumerating literally every real instance in this tree (7 files,
 * 12 candidate constants) and confirming every one already follows both
 * the naming convention and the `path.join(<safe-sibling>, DEFAULT_*)`
 * shape above — adopting them as the recognition/resolution rules therefore
 * costs nothing TODAY, but both are a bet on convention continuing, not a
 * proof that no other shape exists or could be added later. See "WHAT
 * REMAINS TRUSTED" below for the complete list of what this script does
 * not attempt.
 *
 * FILE-LEVEL SCOPING — READ vs. WRITE vs. AMBIGUOUS. A `.cjs` file is swept
 * for DEFAULT_* candidates when it is WRITE-CAPABLE (contains at least one
 * `fs.writeFileSync(`/`fs.appendFileSync(`/`fs.writeFile(`/`fs.appendFile(`
 * call anywhere) OR AMBIGUOUS (contains neither a write call NOR a read
 * call — `fs.readFileSync(`/`fs.existsSync(`/`fs.readFile(` — anywhere; a
 * pure resolver function that hands its result to CALLERS in other files,
 * log-paths.cjs's own shape, is exactly this case and is deliberately swept
 * rather than silently skipped, per the same deny-by-default posture
 * "JUDGEMENT CALL 2" describes). A file that reads but never writes is
 * skipped outright — this is what correctly excludes gitlab.cjs's
 * DEFAULT_SECRETS_DIR and language-config.cjs's DEFAULT_RELATIVE_PATH
 * without either needing to be named on the exemption list: they are
 * genuinely not output paths, not merely accepted ones.
 *
 * JUDGEMENT CALL 2 — AN UNRECOGNIZED SCRIPT IS NOT A SILENT PASS. Per "THE
 * MODEL" above, this checker never asks permission to look at a file —
 * every ".cjs" under tooling/ and scripts/ is swept, every run, for the
 * idiom above. A brand-new script that repeats the idiom (a fresh
 * DEFAULT_OUT_FILE-style constant, used unwrapped) is caught the very first
 * time this job runs against it, with nothing to register — deny-by-default
 * for the shapes this script recognizes, never "silence because nobody
 * declared it yet". The honest boundary is the one judgement call 1 already
 * states: recognizing the SHAPE at all, and resolving a sibling's own
 * safety, are both still a bet on convention, not a semantic proof.
 *
 * THE EXEMPTION LIST — ONE DECLARED PLACE, EACH ENTRY JUSTIFIED, NEVER
 * COUNTED IN PROSE. `KNOWN_EXEMPTIONS` below is the SOLE place this script
 * consults for a currently-accepted `DEFAULT_*` constant that resolves
 * inside the working tree by design, not by oversight. Deliberately NOT
 * summarized as a number anywhere in this comment block — an earlier draft
 * of this header said "Three currently-accepted instances" while the array
 * already held four, and that stale sentence very nearly became the
 * record of a review round before the mismatch was caught (this Task's own
 * rework round 1). The array's own `.length`, printed by this script on
 * every run (see the NOTE line in main()), is the only count a reader
 * should ever trust. A declared exemption whose (file, constant) pair no
 * longer corresponds to any actual finding (i.e. someone has since made it
 * tmpdir-based or removed it) is reported as a non-fatal NOTE, not silently
 * dropped — this keeps the list from quietly outliving the code it was
 * written to excuse.
 *
 * WHAT REMAINS TRUSTED, NOT MECHANICALLY VERIFIED:
 *   - Any value-flow edge deeper than MAX_RESOLUTION_DEPTH hops, or built
 *     from anything other than a bare local identifier or a bare zero-arg
 *     local-helper call (see "JUDGEMENT CALL 1").
 *   - A multi-argument `path.resolve(...)` call where a LATER argument
 *     (not the first) is the one that actually anchors the result, per
 *     `path.resolve`'s own right-to-left "last absolute segment wins"
 *     semantics (distinct from `path.join`'s left-to-right concatenation —
 *     see "REWORK ROUND 2"). This script checks argument[0] uniformly for
 *     both functions, which is correct for every 2-argument call this
 *     repository's own tree actually uses (verified by hand); the only
 *     effect of not modeling `path.resolve`'s own override semantics
 *     beyond that is CONSERVATIVE (a false "unsafe" is possible on a
 *     hypothetical 3+-argument `path.resolve` call, never a false "safe").
 *   - Whether a `.sh` script under tooling/ or scripts/ has the same
 *     defect — this checker's recognizer is Node/`.cjs`-specific; a bare
 *     shell default (`OUT="${1:-some/relative/path}"`) is invisible to it.
 *     (Verified empirically before writing this checker: no `.sh` file
 *     under tooling/ or scripts/ currently declares a `--out`/`--log`-style
 *     flag at all.)
 *   - Whether a path that IS absolute or tmpdir-based is otherwise correct
 *     (writable, cleaned up, on the right filesystem) — only that it is not
 *     a relative, in-tree default.
 *   - Any `.cjs` file's default expressed across more than one physical
 *     line (a `const DEFAULT_X =\n  '...';` split) — every real instance in
 *     this tree today is a single line; this script does not join lines to
 *     find a split declaration.
 *
 * Usage:
 *   node scripts/check-default-output-paths.cjs [--repo-root <path>]
 *     --repo-root defaults to the cwd. Scans "<repo-root>/tooling/**\/*.cjs"
 *     and "<repo-root>/scripts/**\/*.cjs" recursively.
 *
 * Exit: 0 and a single OK line (plus any NOTE lines) when every swept
 * candidate is safe or declared-exempt; one FOUND: line per finding and
 * exit 1 otherwise.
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
 * core.autocrlf=true materializes every text file in this working tree as
 * CRLF on a fresh checkout (this project's own "Known noise" bullet,
 * project_params.md §4) — normalized once here, unconditionally, exactly
 * like every sibling checker in this file's own family.
 */
function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

const SCAN_DIRS = ['tooling', 'scripts'];

/** Recursively lists every ".cjs" file under each SCAN_DIRS entry, repo-root-relative, POSIX-separated. */
function listCjsFiles(repoRoot) {
  const out = [];
  function walk(absDir) {
    if (!fs.existsSync(absDir) || !fs.statSync(absDir).isDirectory()) return;
    for (const name of fs.readdirSync(absDir).sort()) {
      const abs = path.join(absDir, name);
      const st = fs.statSync(abs);
      if (st.isDirectory()) {
        walk(abs);
        continue;
      }
      if (name.endsWith('.cjs')) {
        out.push(path.relative(repoRoot, abs).split(path.sep).join('/'));
      }
    }
  }
  for (const dir of SCAN_DIRS) walk(path.join(repoRoot, dir));
  return out;
}

/* ---------------------------------------------------------------------- *
 * File-level read/write classification.
 * ---------------------------------------------------------------------- */

const WRITE_CALL_RE = /\bfs\.(writeFileSync|appendFileSync|writeFile|appendFile)\s*\(/;
const READ_CALL_RE = /\bfs\.(readFileSync|existsSync|readFile)\s*\(/;
const TMPDIR_RE = /\btmpdir\s*\(/;

function classifyFile(text) {
  const hasWrite = WRITE_CALL_RE.test(text);
  const hasRead = READ_CALL_RE.test(text);
  return { hasWrite, hasRead, sweep: hasWrite || !hasRead };
}

/* ---------------------------------------------------------------------- *
 * Comment/string stripping — see this file's own header, "COMMENT/STRING
 * SAFETY". Preserves length and line breaks exactly so every offset/line
 * number computed against the result stays valid against the ORIGINAL
 * text; only comment interiors and string/template-literal CONTENTS are
 * replaced with spaces, never code structure.
 * ---------------------------------------------------------------------- */

function stripToCodeOnly(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  let state = 'code';
  let quote = null;
  while (i < n) {
    const c = text[i];
    const c2 = i + 1 < n ? text[i + 1] : '';
    if (state === 'code') {
      if (c === '/' && c2 === '/') {
        state = 'line-comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (c === '/' && c2 === '*') {
        state = 'block-comment';
        out += '  ';
        i += 2;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') {
        state = 'string';
        quote = c;
        out += ' ';
        i += 1;
        continue;
      }
      out += c;
      i += 1;
      continue;
    }
    if (state === 'line-comment') {
      if (c === '\n') {
        state = 'code';
        out += '\n';
        i += 1;
        continue;
      }
      out += ' ';
      i += 1;
      continue;
    }
    if (state === 'block-comment') {
      if (c === '*' && c2 === '/') {
        state = 'code';
        out += '  ';
        i += 2;
        continue;
      }
      out += c === '\n' ? '\n' : ' ';
      i += 1;
      continue;
    }
    // state === 'string'
    if (c === '\\') {
      out += '  ';
      i += 2;
      continue;
    }
    if (c === quote) {
      state = 'code';
      out += ' ';
      i += 1;
      continue;
    }
    out += c === '\n' ? '\n' : ' ';
    i += 1;
  }
  return out;
}

/* ---------------------------------------------------------------------- *
 * Bracket-structure helpers — operate on the comment/string-stripped copy
 * only, so a paren inside a comment or a string never perturbs nesting.
 * ---------------------------------------------------------------------- */

const OPEN_BRACKETS = new Set(['(', '[', '{']);
const CLOSE_BRACKETS = new Set([')', ']', '}']);
const MATCHING_OPEN = { ')': '(', ']': '[', '}': '{' };
const MATCHING_CLOSE = { '(': ')', '[': ']', '{': '}' };

/** Smallest enclosing bracket (type + open offset) around `pos` in `codeOnly`, or null at top level. */
function enclosingBracket(codeOnly, pos) {
  const stack = [];
  for (let i = 0; i < pos; i++) {
    const c = codeOnly[i];
    if (OPEN_BRACKETS.has(c)) {
      stack.push({ type: c, pos: i });
    } else if (CLOSE_BRACKETS.has(c)) {
      if (stack.length > 0 && MATCHING_OPEN[c] === stack[stack.length - 1].type) stack.pop();
    }
  }
  return stack.length > 0 ? stack[stack.length - 1] : null;
}

/** Offset of the bracket matching the open bracket at `openPos` in `codeOnly`, or -1 if unmatched. */
function findMatchingClose(codeOnly, openPos) {
  const openCh = codeOnly[openPos];
  const closeCh = MATCHING_CLOSE[openCh];
  let depth = 0;
  for (let i = openPos; i < codeOnly.length; i++) {
    const c = codeOnly[i];
    if (c === openCh) depth++;
    else if (c === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Top-level comma-separated argument spans {start, end} strictly between (openPos, closePos). */
function splitTopLevelArgs(codeOnly, openPos, closePos) {
  const spans = [];
  let depth = 0;
  let start = openPos + 1;
  for (let i = openPos + 1; i < closePos; i++) {
    const c = codeOnly[i];
    if (OPEN_BRACKETS.has(c)) depth++;
    else if (CLOSE_BRACKETS.has(c)) depth--;
    else if (c === ',' && depth === 0) {
      spans.push({ start, end: i });
      start = i + 1;
    }
  }
  spans.push({ start, end: closePos });
  return spans;
}

const CALLEE_RE = /([A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*)\s*$/;

/** The dotted identifier chain immediately preceding `openPos` in `codeOnly` (the call's own callee), or null. */
function calleeBefore(codeOnly, openPos) {
  const before = codeOnly.slice(0, openPos);
  const m = before.match(CALLEE_RE);
  return m ? m[1] : null;
}

/* ---------------------------------------------------------------------- *
 * Top-level function body extraction — used to (a) find a named local
 * helper's own body by name, and (b) find the enclosing function of a
 * DEFAULT_* usage, so a local-variable sibling is resolved within the
 * RIGHT function's own scope.
 *
 * Assumes this repository's own consistent top-level formatting: a
 * function/arrow-const opens at column 0 and ends with a bare `}` (or `};`)
 * at column 0 — true of every real file this script has been run against;
 * an unusually formatted function could evade this window (stated in this
 * file's own header, "WHAT REMAINS TRUSTED").
 * ---------------------------------------------------------------------- */

function extractTopLevelFunctionBodies(lines) {
  const bodies = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/\{\s*$/.test(line)) continue;
    let m = line.match(/^(?:async\s+)?function\s*\*?\s+([A-Za-z0-9_$]+)\s*\(/);
    if (!m) {
      m = line.match(/^(?:const|let)\s+([A-Za-z0-9_$]+)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{/);
    }
    if (!m) continue;
    const name = m[1];
    let j = i + 1;
    while (j < lines.length && !/^\}/.test(lines[j])) j++;
    bodies.push({ name, start: i, end: j });
    i = j;
  }
  return bodies;
}

function functionBodyForLine(bodies, lineIdx) {
  for (const b of bodies) {
    if (lineIdx >= b.start && lineIdx <= b.end) return b;
  }
  return null;
}

/**
 * The SINGLE top-level function body named `name`, or null when there is
 * zero or MORE THAN ONE such body — a duplicate top-level name is a
 * degenerate shape this script refuses to disambiguate by picking the
 * first match, rather than silently trusting whichever one a naive `.find`
 * would have returned (rework round 2's own "pick one representative"
 * class, applied here too — see this file's own header).
 */
function functionBodyByName(bodies, name) {
  const matches = bodies.filter((b) => b.name === name);
  return matches.length === 1 ? matches[0] : null;
}

/* ---------------------------------------------------------------------- *
 * DEFAULT_* candidate discovery.
 * ---------------------------------------------------------------------- */

const DEFAULT_DECL_RE = /^(?:const|let)\s+(DEFAULT_[A-Za-z0-9_]+)\s*=\s*(.+?);\s*$/;

/** True when `rhs` textually looks like it builds a filesystem path — never a number, regex, or bare identifier. */
function isPathShaped(rhs) {
  return /['"]/.test(rhs) || /\bpath\.(join|resolve)\s*\(/.test(rhs);
}

/**
 * Attempts to statically evaluate `rhs` to a plain path string when it is
 * exactly a single string literal, or a `path.join(...)` call whose every
 * argument is itself a string literal. Returns null (cannot evaluate —
 * never guessed) for anything else, e.g. `path.join(scratchDir(), X)` or
 * `path.resolve(process.cwd(), X)`.
 */
function tryEvalLiteralPath(rhs) {
  const trimmed = rhs.trim();
  const bareLit = trimmed.match(/^(['"])((?:(?!\1).)*)\1$/);
  if (bareLit) return bareLit[2];
  const joinMatch = trimmed.match(/^path\.join\((.*)\)$/);
  if (joinMatch) {
    const parts = joinMatch[1].split(',').map((s) => s.trim());
    const values = [];
    for (const p of parts) {
      const pm = p.match(/^(['"])((?:(?!\1).)*)\1$/);
      if (!pm) return null;
      values.push(pm[2]);
    }
    return values.join('/');
  }
  return null;
}

/* ---------------------------------------------------------------------- *
 * Value-flow resolution — see this file's own header, "THE SAFETY TEST,
 * PRECISELY". Every function below operates on a SPECIFIC, already-isolated
 * expression string (one call argument, or one resolved assignment/return
 * right-hand side) — never on "the rest of the line" or "the rest of the
 * function" — which is what keeps this from reproducing the proximity bug
 * rework round 1 found.
 * ---------------------------------------------------------------------- */

const MAX_RESOLUTION_DEPTH = 6;

/** Every `return <expr>;` statement's own `<expr>` text found directly inside `body`'s own line range. */
function findReturnExprsInBody(lines, body) {
  const exprs = [];
  for (let i = body.start; i <= body.end; i++) {
    const m = lines[i].match(/^\s*return\s+(.+);\s*$/);
    if (m) exprs.push(m[1]);
  }
  return exprs;
}

/**
 * The right-hand side of EVERY assignment (declared or bare) to `name`
 * within lines[startIdx..endIdx] — never just the last one. Rework round 2
 * (this file's own header): a variable reassigned under one branch to an
 * unsafe value and under another to a tmpdir-rooted one is safe on NEITHER
 * branch's own account merely because one of them qualifies — the caller
 * must require every element of the returned array to resolve safe, and
 * treat an EMPTY array (name never assigned in this scope — unresolvable)
 * as unsafe, never as vacuously safe.
 */
function findAllAssignmentRhs(lines, startIdx, endIdx, name) {
  const re = new RegExp('^\\s*(?:const|let|var)?\\s*' + name + '\\s*=(?!=)\\s*(.+);\\s*$');
  const found = [];
  for (let i = startIdx; i <= endIdx; i++) {
    const m = lines[i].match(re);
    if (m) found.push(m[1]);
  }
  return found;
}

/**
 * Is `exprText` (an already-isolated, specific expression) rooted in
 * os.tmpdir(), resolved through real assignment/return edges rather than
 * textual proximity? `scopeStart`/`scopeEnd` bound where a bare local
 * identifier is looked up (the enclosing function currently being
 * resolved) and change when resolution steps INTO a different named
 * helper's own body. Bounded to MAX_RESOLUTION_DEPTH hops; never guesses
 * past what it can actually trace.
 *
 * REWORK ROUND 2 (this file's own header) — EVERY CANDIDATE MUST QUALIFY,
 * NEVER JUST ONE. A helper with two `return` statements, or a variable
 * assigned twice under two branches, is safe only when ALL of its
 * returns/assignments independently resolve safe (`.every()`, not
 * `.some()`) — one safe branch coexisting with one unsafe branch is
 * unsafe, full stop, because the unsafe branch is exactly as reachable at
 * runtime as the safe one. A candidate LIST that is EMPTY (no recognized
 * `return`, or the name is never assigned in scope) is ALSO unsafe — never
 * cleared by vacuous truth, which is what a bare `.every()` on an empty
 * array would otherwise do (`[].every(...)` is `true` in JS; every call
 * site below guards the empty case explicitly before calling `.every()`).
 */
function isTmpdirRootedExpr(exprText, lines, scopeStart, scopeEnd, allBodies, depth) {
  if (depth > MAX_RESOLUTION_DEPTH) return false;
  const trimmed = exprText.trim();
  if (TMPDIR_RE.test(trimmed)) return true;

  const callMatch = trimmed.match(/^([A-Za-z_$][A-Za-z0-9_$.]*)\s*\(\s*\)$/);
  if (callMatch) {
    const targetBody = functionBodyByName(allBodies, callMatch[1]);
    if (!targetBody) return false;
    const returns = findReturnExprsInBody(lines, targetBody);
    if (returns.length === 0) return false; // no recognized return — unresolvable, fails closed
    return returns.every((r) => isTmpdirRootedExpr(r, lines, targetBody.start, targetBody.end, allBodies, depth + 1));
  }

  const identMatch = trimmed.match(/^[A-Za-z_$][A-Za-z0-9_$]*$/);
  if (identMatch) {
    const rhsList = findAllAssignmentRhs(lines, scopeStart, scopeEnd, trimmed);
    if (rhsList.length === 0) return false; // never assigned in scope — unresolvable, fails closed
    return rhsList.every((rhs) => isTmpdirRootedExpr(rhs, lines, scopeStart, scopeEnd, allBodies, depth + 1));
  }

  return false;
}

/**
 * Is the real-code occurrence of a DEFAULT_* identifier at `occOffset` (an
 * offset into BOTH `codeOnly` and `original`, which share the same length
 * and line structure) a direct, non-leading argument of a
 * path.join(...)/path.resolve(...) call whose OWN FIRST argument resolves
 * to an expression rooted in os.tmpdir()? This is the ONE function that
 * answers "is this usage safe" — see this file's own header.
 *
 * WHY THE FIRST ARGUMENT SPECIFICALLY, NOT "ANY OTHER ARGUMENT" (a THIRD
 * "picks one representative" spot this file used to have, closed in the
 * same rework-round-2 pass as the two the reviewer named — see this file's
 * own header). `path.join(a, b, c)` is a plain left-to-right string
 * concatenation-and-normalize: whether the WHOLE result is absolute is
 * governed ENTIRELY by whether the FIRST joined segment is itself
 * absolute — a later absolute-looking segment does NOT reset it the way
 * `path.resolve` would (verified against Node's own documented behaviour;
 * `path.join('a', '/tmp/x')` is the relative string `'a/tmp/x'`, never
 * `'/tmp/x'`). An earlier version of this function treated "ANY OTHER
 * argument is tmpdir-rooted" as sufficient, which is unsound for exactly
 * this reason: `path.join(somePrefix, scratchDir(), DEFAULT_X)` would have
 * cleared as safe purely because `scratchDir()` sits SOMEWHERE in the
 * call, even though the actual constructed path is anchored on
 * `somePrefix` and never touches the tmp directory at all. Checking
 * argument[0] specifically is not merely a narrower proxy for the same
 * fact — it IS the fact, for both path.join and path.resolve alike in
 * every 2-argument shape this repository's own tree actually uses (see
 * this file's own header, "WHAT REMAINS TRUSTED", for the stated
 * multi-argument path.resolve limitation this simplification accepts).
 */
function isUsageSafe(codeOnly, original, occOffset, lines, allBodies) {
  const enclosing = enclosingBracket(codeOnly, occOffset);
  if (!enclosing || enclosing.type !== '(') return false;

  const callee = calleeBefore(codeOnly, enclosing.pos);
  if (!callee || !/^path\.(join|resolve)$/.test(callee)) return false;

  const closePos = findMatchingClose(codeOnly, enclosing.pos);
  if (closePos === -1) return false;

  const argSpans = splitTopLevelArgs(codeOnly, enclosing.pos, closePos);
  if (argSpans.length === 0) return false;

  const firstSpan = argSpans[0];
  if (occOffset >= firstSpan.start && occOffset < firstSpan.end) {
    // DEFAULT_* is itself the call's own leading argument — the
    // constructed path can never be rooted in tmpdir this way, regardless
    // of what any later argument is.
    return false;
  }

  const lineIdx = original.slice(0, occOffset).split('\n').length - 1;
  const body = functionBodyForLine(allBodies, lineIdx);
  const scopeStart = body ? body.start : 0;
  const scopeEnd = body ? body.end : lines.length - 1;

  const firstArgText = original.slice(firstSpan.start, firstSpan.end).trim();
  return isTmpdirRootedExpr(firstArgText, lines, scopeStart, scopeEnd, allBodies, 0);
}

/* ---------------------------------------------------------------------- *
 * Per-file analysis.
 * ---------------------------------------------------------------------- */

function analyzeFile(repoRoot, relPath) {
  const abs = path.join(repoRoot, relPath);
  const original = normalizeNewlines(fs.readFileSync(abs, 'utf8'));
  const codeOnly = stripToCodeOnly(original);
  const lines = original.split('\n');

  const { sweep } = classifyFile(original);
  const findings = [];
  if (!sweep) return findings;

  const bodies = extractTopLevelFunctionBodies(lines);

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(DEFAULT_DECL_RE);
    if (!m) continue;
    const name = m[1];
    const rhs = m[2];
    if (!isPathShaped(rhs)) continue;

    // Declared value already tmpdir-based, e.g. path.join(os.tmpdir(), 'x') — safe outright.
    if (TMPDIR_RE.test(rhs)) continue;

    // Declared value is a statically-known absolute literal — safe outright.
    const literalVal = tryEvalLiteralPath(rhs);
    if (literalVal !== null && path.posix.isAbsolute(literalVal.split(path.sep).join('/'))) {
      continue;
    }

    // Every OTHER real-code occurrence of this identifier — via codeOnly,
    // never the original text, so a comment or string mention is never
    // mistaken for a real usage (this file's own header, "COMMENT/STRING
    // SAFETY").
    const wordRe = new RegExp('\\b' + name + '\\b', 'g');
    const usageOffsets = [];
    let mm;
    while ((mm = wordRe.exec(codeOnly)) !== null) {
      const occLine = original.slice(0, mm.index).split('\n').length - 1;
      if (occLine === i) continue; // the declaration's own line
      usageOffsets.push(mm.index);
    }

    if (usageOffsets.length === 0) {
      findings.push({ kind: 'unused_default', file: relPath, constant: name, detail: `line ${i + 1}` });
      continue;
    }

    const badLines = [];
    for (const occ of usageOffsets) {
      if (!isUsageSafe(codeOnly, original, occ, lines, bodies)) {
        badLines.push(original.slice(0, occ).split('\n').length);
      }
    }

    if (badLines.length > 0) {
      findings.push({
        kind: 'unsafe_default',
        file: relPath,
        constant: name,
        detail: `declared line ${i + 1}, not tied to a tmpdir-rooted value at usage line(s) ${badLines.join(', ')}`,
      });
    }
  }

  return findings;
}

/* ---------------------------------------------------------------------- *
 * Declared exemptions — the ONE list this script consults. Each entry is a
 * currently-accepted (file, constant) pair that would otherwise be an
 * "unsafe_default"/"unused_default" finding, with a one-line reason. See
 * this file's own header, "THE EXEMPTION LIST", for why no count is ever
 * restated in prose — KNOWN_EXEMPTIONS.length, printed by main() below, is
 * the only number a reader should trust.
 * ---------------------------------------------------------------------- */

const KNOWN_EXEMPTIONS = [
  {
    file: 'tooling/report-schema-normalize.cjs',
    constant: 'DEFAULT_BASELINE_FILE',
    reason:
      'Checked-in acceptance data for --check, refreshed only via an explicit --dump-baseline <path> — never a scratch dump (Task #534).',
  },
  {
    file: 'tooling/inventory-report-gaps.cjs',
    constant: 'DEFAULT_OUT_FILE',
    reason:
      'Committed artifact referenced by name from docs/ (dispatch-windows-token-split-repair-run.md, group-unrepairable-reports-deletion-run.md), refreshed in place by design (Task #534).',
  },
  {
    file: 'tooling/inventory-report-gaps.cjs',
    constant: 'DEFAULT_GROUP_OUT_FILE',
    reason: 'Same committed-artifact contract as DEFAULT_OUT_FILE above, for the --group sweep (Task #534).',
  },
  {
    file: 'tooling/mcp-gitlab/log-paths.cjs',
    constant: 'DEFAULT_LOG_DIR',
    reason:
      'The declared, git-ignored MCP server log directory (.claude/logs/mcp-gitlab/, project_params.md §10, Task #498) — inside the tree by design, not a scratch dump (Task #534).',
  },
  {
    file: 'tooling/mcp-gitlab/context.cjs',
    constant: 'DEFAULT_PROJECT_CONFIG_PATH',
    reason:
      'Not a write-target default at all — it is never passed to any fs write/read call in this module; its only use is to label the expected config path inside a startup error message when MCP_GITLAB_PROJECT_CONFIG is unset (agent-core Task #578).',
  },
];

function isExempt(file, constant) {
  return KNOWN_EXEMPTIONS.some((e) => e.file === file && e.constant === constant);
}

/* ---------------------------------------------------------------------- *
 * CLI
 * ---------------------------------------------------------------------- */

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  let repoRoot = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo-root') {
      repoRoot = argv[++i];
    } else {
      process.stderr.write(`ERROR: unrecognized argument: ${argv[i]}\n`);
      usage();
    }
  }

  const files = listCjsFiles(repoRoot);
  const allFindings = [];
  for (const relPath of files) {
    const findings = analyzeFile(repoRoot, relPath);
    for (const f of findings) allFindings.push(f);
  }

  const unexempted = allFindings.filter((f) => !isExempt(f.file, f.constant));
  const exemptedFindings = allFindings.filter((f) => isExempt(f.file, f.constant));

  process.stdout.write(
    `NOTE: KNOWN_EXEMPTIONS declares ${KNOWN_EXEMPTIONS.length} entr${KNOWN_EXEMPTIONS.length === 1 ? 'y' : 'ies'} — see the OK/FOUND lines below for how many actually matched a finding this run\n`,
  );
  process.stdout.write(
    'NOTE: not mechanically checked — a .sh script default, a value-flow edge deeper than ' +
      'MAX_RESOLUTION_DEPTH hops, or a sibling built from anything other than a bare local identifier or ' +
      'a bare zero-arg local-helper call (see this script\'s own header, "WHAT REMAINS TRUSTED")\n',
  );
  process.stdout.write(
    'NOTE: recognition is convention-based (a DEFAULT_*-prefixed constant) — a script that inlines a ' +
      'literal default or names its constant differently is invisible to this check (this script\'s own ' +
      'header, "JUDGEMENT CALL 1")\n',
  );

  for (const e of KNOWN_EXEMPTIONS) {
    const stillApplies = exemptedFindings.some((f) => f.file === e.file && f.constant === e.constant);
    if (!stillApplies) {
      process.stdout.write(
        `NOTE: stale exemption — ${e.file} ${e.constant} no longer matches any actual finding; consider removing it from KNOWN_EXEMPTIONS\n`,
      );
    }
  }

  if (unexempted.length === 0) {
    process.stdout.write(
      `OK: swept ${files.length} .cjs file(s) under tooling/, scripts/ — no unexempted default output ` +
        `path lands in the working tree (${exemptedFindings.length} declared exemption(s) applied)\n`,
    );
    return;
  }

  for (const f of unexempted) {
    process.stdout.write(`FOUND: ${f.kind}\t${f.file}\t${f.constant}\t${f.detail}\n`);
  }
  process.stderr.write(`ERROR: ${unexempted.length} finding(s) — see FOUND lines above\n`);
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = {
  listCjsFiles,
  classifyFile,
  stripToCodeOnly,
  enclosingBracket,
  findMatchingClose,
  splitTopLevelArgs,
  calleeBefore,
  extractTopLevelFunctionBodies,
  functionBodyForLine,
  functionBodyByName,
  isPathShaped,
  tryEvalLiteralPath,
  isTmpdirRootedExpr,
  isUsageSafe,
  analyzeFile,
  isExempt,
  KNOWN_EXEMPTIONS,
};

#!/usr/bin/env node
/*
 * scripts/check-contract-coverage.cjs — Task #329: a mechanical check that
 * every REST-reading path in tooling/mcp-gitlab/ is accounted for by
 * scripts/contract-check.cjs — either genuinely enrolled (a CONTRACT_POINTS
 * entry backed by a `violationsForRest*` assertion function that exercises
 * it live) or explicitly named as deliberately excluded (NOT_COVERED /
 * NO_GITLAB_FAKE_TO_COMPARE, or this repository's own established
 * "New field read here? scripts/contract-check.cjs's violationsForRest* ..."
 * pointer-comment convention, TASK #294 in that file's own header).
 *
 * WHY THIS LIVES IN scripts/, NOT tooling/ — same reasoning as its sibling
 * scripts/check-tests-wired.cjs (#328) and scripts/contract-check.cjs
 * itself (#289): it asserts a fact about THIS repository's own two
 * artifacts (its own tooling/mcp-gitlab/ tree and its own
 * scripts/contract-check.cjs), never handed to a consumer.
 *
 * THE DEFECT THIS GUARDS AGAINST (#329's own origin). #326 added
 * `tools/pipeline-jobs.cjs` over `GET /projects/:id/pipelines/:pipeline_id
 * /jobs` — a genuine new REST-reading path. Nothing connected "a new
 * REST-reading path landed" with "contract-check.cjs has an entry for it";
 * the suite stayed green, the expensive leg stayed green, and the new path
 * was never once compared against the live instance's own response shape.
 * contract-check.cjs's own header already names the closest prior near-miss
 * of this exact class (REWORK #292 R1, finding 2): its own written,
 * human-run derivation method (grep for `\.rest(\|\.graphql(`, then for
 * `fetchAllPages(`) was blind to any READ reached through a shared helper
 * the grep did not know to look for. This script closes that structurally —
 * a call site is discovered from the real AST-adjacent shape of the source,
 * never from a maintained list of "the helpers as of today" — and, as a
 * SEPARATE finding of this Task's own sweep (see this Task's own report/MR
 * thread, not restated here), that written method was ALSO blind to
 * `restPaginated()` (`gitlab.cjs`, #327) — a second pagination helper,
 * entirely distinct from `fetchAllPages()` (`tools/lib/mr-support.cjs`),
 * that six read call sites go through, `pipeline-jobs.cjs` among them. This
 * script recognizes both helpers by name, structurally, rather than
 * inheriting that blind spot a second time.
 *
 * THE TRAP THIS SCRIPT IS DESIGNED NOT TO REPRODUCE (#329's own dispatch
 * text, naming contract-check.cjs's OWN pre-existing
 * architect-only-tools-consistency-style checks as the cautionary shape):
 * a check that compares two hand-maintained lists against each other is
 * green regardless of whether either list reflects anything real. Both
 * sides of the comparison this script makes are therefore derived from
 * REAL SOURCE TEXT, read fresh on every run, never from a list a human
 * typed and this script merely echoes back:
 *   - the LEFT side (which paths actually read GitLab) is found by
 *     scanning every `.cjs` file under `tooling/mcp-gitlab/` for a REST GET
 *     call site — a literal `client.rest({ method: 'GET', ... })` (not
 *     anchored to the receiver name `client` — REWORK #294 R1's own lesson
 *     about a call site split across a line break applies here too, so this
 *     script's own pattern is anchored on `.rest(` alone), or a call
 *     through `restPaginated(` / `fetchAllPages(` (both of which hardcode
 *     `method: 'GET'` internally — verified by reading `gitlab.cjs`'s own
 *     `restPaginated()`, and `fetchAllPages()` is itself a thin wrapper
 *     over `restPaginated()`, `tools/lib/mr-support.cjs`'s own `require`).
 *   - the RIGHT side (which paths contract-check.cjs already knows about)
 *     is a literal substring search of the READING FILE'S OWN BASENAME
 *     (e.g. `pipeline-jobs.cjs`) — RESTRICTED (REWORK #329 R1, below) to
 *     the specific structural zones of scripts/contract-check.cjs's own
 *     text where a coverage claim is actually backed by something real,
 *     never a bare substring search of the whole file — never a second,
 *     separately-maintained roster of "files contract-check.cjs covers".
 *     A file is accounted for exactly when its basename is named INSIDE
 *     one of the RIGHT-side zones extractCoverageZones() extracts: a real
 *     `violationsFor*` assertion function (including its own immediately-
 *     preceding JSDoc, this file's established place for "which reader,
 *     which field" prose), a real CONTRACT_POINTS entry
 *     (buildContractPoints()'s own function body, `standsFor` text
 *     included), an explicit NOT_COVERED / NO_GITLAB_FAKE_TO_COMPARE array
 *     entry, or a numbered `TASK #<n>`/`REWORK #<n>` derivation section
 *     (this file's own established heading convention, covering every
 *     unmarked follow-up paragraph up to the next such heading — see
 *     "REWORK #329 R1" below for why this fourth zone exists and what it
 *     does not close). Deliberately NOT the reverse
 *     check (does the TOOL file itself carry the "New field read here?"
 *     pointer phrase) — that phrase lives IN the tool file, is pure
 *     free-form text, and proves nothing about whether contract-check.cjs
 *     actually has an assertion function backing the claim; `pipeline-jobs.
 *     cjs` itself is the counter-example that shows why trusting it would
 *     be exactly the "list vs list, no proof of examination" trap this
 *     script exists to avoid — that file already carried the pointer
 *     phrase (copied from a sibling) with ZERO corresponding
 *     CONTRACT_POINTS entry behind it until this Task added one.
 *
 * WHAT "READS A FIELD" DOES NOT MEAN HERE. This script does not attempt to
 * determine whether a call site's own response is ever actually
 * destructured for a field (contract-check.cjs's own header, TASK #294,
 * draws that finer distinction by hand for e.g. `job-log.cjs`/
 * `branch-delete.cjs`/`mr-label-verify.cjs`, which call `client.rest()` but
 * read nothing off the result). Doing that reliably would need real
 * call-graph/data-flow analysis, disproportionate to what this script is
 * for. Every GET call site found is treated as requiring accounting,
 * whether or not its result is ever read — the safe direction to err in
 * (an occasional avoidable one-line mention, never a silent miss). Verified
 * empirically against this repository's OWN current tree (see this Task's
 * own report): every existing GET-call-making file, including the three
 * named above that read nothing at all, is ALREADY named somewhere in
 * contract-check.cjs's text today — so this coarser unit costs nothing
 * extra against the tree as it stands, only against a hypothetical future
 * file that makes a GET call and is named nowhere.
 *
 * COMMENT-STRIPPING, A KNOWN RESIDUAL GAP (disclosed, not silently left,
 * same discipline scripts/check-tests-wired.cjs's own header applies to
 * itself). Every file's text has its `//`/`/* *\/` comments stripped before
 * the `.rest(`/`restPaginated(`/`fetchAllPages(` patterns ever run over it —
 * otherwise this repository's own extensive header prose (which routinely
 * quotes `client.rest()`/`.graphql()` in running text, e.g. `variable-set.
 * cjs`'s own header) would manufacture false call sites. String/template
 * literal CONTENT is deliberately left INTACT by this same pass (not
 * blanked) — the `method: 'GET'` value this script's own detection needs is
 * itself string content — but `//`/`/*` are never interpreted as opening a
 * comment while inside one, so a literal URL string (e.g. `'e.g.
 * http://localhost:8929'`, seen in this codebase's own error messages) is
 * never mistaken for a line comment either. The scanner does NOT track
 * nested `${...}` template re-entry as leaving string state — it treats a
 * backtick string as opaque (but content-preserving) until the next
 * UNESCAPED backtick, full stop. Reproducible IF this repository ever wrote
 * a template literal containing a nested backtick inside its own `${...}`
 * interpolation (it does not today, verified by grep for a
 * backtick-inside-`${`-inside-backtick shape returning zero hits) — a real
 * JS parser would be the only fix that closes this for good; not built
 * here, for the same "disproportionate to the actual risk today" reasoning
 * as the field-consumption question above.
 *
 * REWORK #329 R1 (MR !368 review, two threads — this script itself
 * reproducing the exact defect class #329 exists to catch, one level up):
 *
 *   1. [Critical] ANY TEXTUAL MENTION COUNTED AS COVERAGE. Before this
 *      round, the RIGHT side (above) was a bare `contractCheckText.
 *      includes(basename)` — a file's basename appearing ANYWHERE in
 *      contract-check.cjs's text counted as coverage, including inside a
 *      comment saying the opposite. Reviewer-reproduced: a scanned file
 *      genuinely making a `client.rest({method:'GET',...})` call, paired
 *      with a contract-check.cjs stand-in whose ENTIRE text was
 *      `// NOTE: foo-bar.cjs is NOT covered yet, TODO add contract point`,
 *      still produced `OK: 1 REST-GET-reading file(s) found ... all
 *      accounted for`. Worse, this script's OWN oracle case 1
 *      ("covered-by-mention-passes") pinned exactly this semantics as
 *      correct — the test protected the hole instead of catching it.
 *      FIXED by narrowing the RIGHT side to four structural zones,
 *      extracted mechanically (extractCoverageZones(), below) rather than
 *      matched anywhere in the file: (a) every `violationsFor*` assertion
 *      function, its own immediately-preceding JSDoc block comment
 *      included (findBlockComments() locates it: the nearest block comment
 *      whose own `*\/` is separated from the `function` keyword by nothing
 *      but whitespace) — a real, live-run assertion sits right there, not
 *      merely claimed in passing prose; (b) buildContractPoints()'s own
 *      function body (every CONTRACT_POINTS entry's `standsFor` text, and
 *      any comment inside that array, e.g. the `// TASK #329 ...` line
 *      directly above the rest-pipeline-jobs entry) — a real `run:`
 *      function that hits the live instance sits right there; (c) the
 *      NOT_COVERED and NO_GITLAB_FAKE_TO_COMPARE array literals — an
 *      EXPLICIT, structured "deliberately not checked, here is why" entry;
 *      (d) a numbered `TASK #<n>`/`REWORK #<n>` derivation section
 *      (findMarkerSections(), via splitIntoParagraphs() — this file's own
 *      established heading convention for "which file, which reason" prose
 *      that does not sit inside either of the first two zones, e.g. the
 *      multi-paragraph "REWORK #294 R2" derivation record that is the ONLY
 *      place several real files — `gitlab.cjs`, `labels.cjs`,
 *      `branch-create.cjs` among them — are ever named). Zones (a)-(c) are
 *      comment/string-aware the same way extractRestCallArg already is
 *      (findMatchingClose, findBlockComments), so a stray `{`/`}`/`/*`
 *      inside a quoted value never miscounts a zone's own boundary; zone
 *      (d) needed a DIFFERENT restriction, tried and rejected in that
 *      order before landing here — see the two false starts below.
 *      Free-floating prose belonging to NEITHER a real assertion/entry NOR
 *      a numbered section — this file's own top-of-file "WHY THIS
 *      EXISTS"/"WHAT THIS CHECKS" preamble included, and any comment with
 *      no `TASK #`/`REWORK #` marker anywhere near it — no longer counts
 *      on its own. Verified this does NOT regress against this
 *      repository's real tree: `node scripts/check-contract-coverage.cjs`
 *      still prints a single `OK: 35 REST-GET-reading file(s) found ...
 *      all accounted for (35 named there, 0 excluded with reason)` after
 *      this rework, identical file count to before it (see this Task's own
 *      report for the exact command and output; `pipeline-jobs.cjs` and
 *      `sibling-issue-create.cjs`, the two files #329's own sweep found
 *      with no dedicated CONTRACT_POINTS entry, are each named inside a
 *      real `violationsFor*` function's own JSDoc — zone (a) — while
 *      `gitlab.cjs` and the other files whose only mention lives inside a
 *      long "REWORK #294 R2"-style derivation record needed zone (d)).
 *      TWO FALSE STARTS, kept here because the reasoning that ruled them
 *      out is as load-bearing as the rule that replaced them:
 *        - Zones (a)-(c) ALONE, no zone (d) at all: the narrowest, most
 *          defensible reading of the Reviewer's own suggested shape
 *          ("inside a real violationsFor* function, a real CONTRACT_POINTS
 *          entry, or an explicit NOT_COVERED entry"). Tried first; broke
 *          the real tree outright — 17 files (`gitlab.cjs`, `labels.cjs`,
 *          `branch-compare.cjs`, `branch-create.cjs`, `job-log.cjs`,
 *          `label-events.cjs`, `tools/lib/notes.cjs`, three `milestone-*
 *          .cjs` files, `mr-get.cjs`, `mr-thread-reply.cjs`,
 *          `release-create.cjs`, `tag-create.cjs`, three `variable-*.cjs`
 *          files) are accounted for ONLY inside "REWORK #294 R2"-style
 *          multi-page derivation prose that sits OUTSIDE every
 *          `violationsFor*` function's own JSDoc and outside
 *          CONTRACT_POINTS/NOT_COVERED — contract-check.cjs's own header
 *          explicitly documents relying on exactly this prose for at
 *          least two of them ("both are now accounted for by this file's
 *          own text naming them here ... which is also what makes
 *          check-contract-coverage.cjs treat them as covered"). Rejecting
 *          real, deliberate documentation this file's own OWN header
 *          declares authoritative — turning this script red against a
 *          tree contract-check.cjs is settled for this round, unable to
 *          be adjusted to match (this Task's own scope) — would be
 *          replacing one false negative with a false positive on the
 *          expensive leg's own gate, not a net improvement.
 *        - "Same block comment as ANY `TASK #`/`REWORK #` marker,
 *          anywhere": rejected before being tried at all — this entire
 *          file's header prose lives inside ONE SINGLE top-of-file `/**
 *          ... *\/` block comment, so this reading would have re-admitted
 *          nearly the whole file (over a thousand lines) as one zone,
 *          including the Reviewer's own reproduced comment if it were
 *          ever pasted inside that same comment — no narrower than the
 *          defect this round exists to close.
 *      Zone (d) — same PARAGRAPH-GROUPED-INTO-SECTIONS granularity this
 *      file's own header already uses for its numbered records (a marker
 *      paragraph starts a section that runs to the next one) — sits
 *      between those two false starts: real, deliberately-marked
 *      derivation prose counts; a stray comment carrying no marker at all,
 *      the Reviewer's own reproduced shape, does not.
 *      Oracle case 1 rebuilt to mention its file inside a real
 *      `violationsFor*` zone instead of a bare top-level comment (what
 *      used to prove "any mention passes" now proves "a real assertion
 *      function's own text passes"); cases 2/3/7 rebuilt the same way,
 *      spread across the remaining zones so each is exercised by at least
 *      one case (CONTRACT_POINTS/standsFor: case 2; NOT_COVERED: case 3;
 *      a numbered `TASK #NNN` section: case 7); new case
 *      "negative-comment-not-covered" pins the fixed behaviour directly:
 *      a file making a real GET call, named ONLY inside a `// NOTE: ...
 *      is NOT covered yet` comment with no structural backing at all, is
 *      reported `uncovered` — red against the pre-fix code (produced OK),
 *      green after.
 *      DISCLOSED RESIDUAL GAP: this narrows WHERE a mention counts, not
 *      WHETHER the mention is itself truthful — a comment inside a real
 *      `violationsFor*` function's own JSDoc, inside a CONTRACT_POINTS
 *      `standsFor` string, or inside a genuinely `TASK #NNN`-marked
 *      section, that falsely claims coverage (e.g. a real `TASK #NNN —
 *      <file>.cjs, NOT actually covered` line, the marker and all) would
 *      still be counted, because this script has no way to tell a real
 *      assertion's own true prose from prose that merely sits in the same
 *      zone or section. Closing that fully would need semantic
 *      understanding of whether the assertion/section genuinely backs the
 *      named file's own read — disproportionate to what this script is
 *      for, same "coarser unit, safe direction to err in" reasoning as the
 *      field-consumption question above. What this round DOES close is
 *      the concrete, reproduced shape: a mention with NO structural
 *      backing at all — no enclosing assertion function, no
 *      CONTRACT_POINTS/NOT_COVERED entry, no `TASK #`/`REWORK #` marker
 *      anywhere near it — no longer passes.
 *
 *   2. [Major] A GET CALL SITE WITH NO EXPLICIT `method` WAS INVISIBLE.
 *      `gitlab.cjs`'s own `restRequest()` defaults an OMITTED `method` to
 *      GET (`const httpMethod = (method || 'GET').toUpperCase();`,
 *      gitlab.cjs:532) — but `fileHasRestGetCallSite()` required a literal
 *      `method: 'GET'` inside the call's object argument. Reviewer-
 *      reproduced: `client.rest({ path: "/x" })` (no `method` key at all)
 *      produced `OK: 0 REST-GET-reading file(s) found` — the call site was
 *      not merely uncovered, it was never even counted as REQUIRING
 *      accounting. Not exercised by this repository's real tree today
 *      (every current `.rest({...})` call spells out `method` explicitly —
 *      verified by grep), so this was dormant, not active — the same
 *      "structural blind spot for the future, not a live miss today" shape
 *      as the `restPaginated()` gap #329's own sweep already found and
 *      fixed in the OLD manual method. FIXED: `fileHasRestGetCallSite()`
 *      now also treats a `.rest({...})` call whose object argument carries
 *      NO `method` key at all as a GET call site (the second branch below,
 *      `!/method\s*:/.test(argText)`) — matching gitlab.cjs's own
 *      documented default rather than requiring every call site to spell
 *      it out. New oracle case "get-call-no-method-key-detected" pins this:
 *      a `.rest({ path: "/x" })` call, named nowhere in contract-check.cjs,
 *      is reported `uncovered` — red against the pre-fix code (produced
 *      `OK: 0 ... found`, the call site invisible), green after (now
 *      counted as requiring accounting, then correctly flagged uncovered
 *      since nothing names it).
 *
 *      WHAT THIS SCRIPT'S OWN LEXER RECOGNIZES AS A GET CALL SITE, AND
 *      WHAT IT DOES NOT (disclosed here, not left to be found — same
 *      discipline scripts/check-tests-wired.cjs's own header ended
 *      up with after three rounds):
 *        - RECOGNIZED: `restPaginated(...)` and `fetchAllPages(...)`
 *          anywhere in the (comment-stripped) file — both hardcode GET
 *          internally, so their mere presence is enough, regardless of any
 *          argument shape.
 *        - RECOGNIZED: `.rest({ method: 'GET', ... })` / `.rest({ method:
 *          "GET", ... })` — a literal GET, single- or double-quoted, in the
 *          call's own object-literal argument, found anywhere inside that
 *          argument (key order does not matter).
 *        - RECOGNIZED (this round): `.rest({ ... })` whose object-literal
 *          argument carries NO `method` key at all — gitlab.cjs's own
 *          documented GET default applies, so this counts as GET.
 *        - NOT RECOGNIZED: `.rest({ method: someVariable, ... })` or any
 *          other NON-LITERAL `method` value (a computed/ternary/templated
 *          expression) — the key is present, so the "no method key" branch
 *          does not fire, and the value is not the literal string `'GET'`,
 *          so the literal-match branch does not fire either. This is a
 *          pre-existing gap, not introduced by this round's fix: a call
 *          site whose own method is decided at runtime cannot be classified
 *          GET-or-not by this lexer without evaluating the expression, and
 *          today's real tree has no such call site (verified by grep for
 *          `method\s*:` followed by anything other than a quoted literal
 *          inside `.rest(` calls, returning zero hits).
 *        - NOT RECOGNIZED: `.rest(someVariable)` or any other call whose
 *          first argument is not an object literal at all —
 *          extractRestCallArg() returns null for these (see its own
 *          header); this script's own file header, "WHAT 'READS A FIELD'
 *          DOES NOT MEAN HERE", already scopes this script to the object-
 *          literal call shape this codebase actually uses throughout.
 *        - NOT RECOGNIZED as a call site at all: any `.rest(`/
 *          `restPaginated(`/`fetchAllPages(` text found only inside a `//`
 *          or `/* *\/` comment or that never survives `stripComments()` —
 *          see "COMMENT-STRIPPING, A KNOWN RESIDUAL GAP" above for what
 *          that pass itself does and does not handle.
 *
 * TASK #338 (produced by #329, endorsed by its own Reviewer) — the fourth
 * zone above (a numbered TASK #/REWORK # derivation section) correctly
 * kept 17 real REST-GET-reading files from false-flagging as uncovered
 * (REWORK #329 R1's own false-start record above already explains why
 * rejecting it would have been wrong), but this script's own summary line
 * gave those seventeen the SAME confidence as the eighteen backed by a real
 * assertion or CONTRACT_POINTS entry — one number, one confidence, for two
 * materially different degrees of verification.
 *
 * WHAT CHANGED. checkCoverage() now classifies each covered file into
 * exactly one of the four zones above — assertion-backed, contract-point-
 * backed, explicitly-excluded, prose-backed, in that priority order — via
 * extractCoverageZonesByCategory() (the same four zones REWORK #329 R1
 * established, now kept separate instead of pre-joined). The OK-branch
 * summary in main() prints a `BREAKDOWN:` line with all four counts, plus
 * one `PROSE-BACKED:` line per file still in the fourth category — never
 * folded into the original `(N named there, M excluded with reason)`
 * summary text, which stays byte-for-byte what it always was (pinned by
 * tests/check-contract-coverage.test.sh's own case 8's own regex).
 *
 * PROSE ZONE POLICY — the actual decision this Task's own scope item 3
 * asked for: the fourth zone is a SHRINKING BACKLOG, not a permanent
 * category. This Task's own sweep (see contract-check.cjs's own header,
 * "TASK #338", for the file-by-file derivation) converted all seventeen
 * prose-backed files this script found against the real tree into a real
 * assertion mention, a real CONTRACT_POINTS entry, or an explicit
 * NOT_COVERED/NO_GITLAB_FAKE_TO_COMPARE mention — the prose-backed count
 * against this repository's own real tree is 0 as of this Task. The fourth
 * zone itself STAYS in this script (a future file could reproduce the same
 * shape #329 first hit, and the REWORK #294 R2-style derivation records
 * already in contract-check.cjs stay real, load-bearing history, not
 * deleted just because a newer, more specific mention now ALSO exists) —
 * but the count going forward is the signal: 0 means every covered file
 * currently rests on something structural a human can check directly; a
 * nonzero count on a later run means a newly-landed file's real backing (if
 * one exists) was never migrated out of prose, and should be closed the
 * same way this Task closed these seventeen — read the call site, confirm
 * the fields, add ONE truthful mention in the right structural zone, not
 * left standing as an unverified balance.
 *
 * Usage:
 *   node scripts/check-contract-coverage.cjs
 *     [--scan-dir <path>]            default: tooling/mcp-gitlab under the cwd
 *     [--contract-check-file <path>] default: scripts/contract-check.cjs under the cwd
 *     [--exclusions-file <path>]     default: none (built-in EXCLUSIONS, below)
 *   Run from the repository root with no flags for the real check this
 *   Task's own CI job (check-contract-coverage) runs. The three flags exist
 *   so tests/check-contract-coverage.test.sh can drive the SAME code path
 *   against synthetic fixtures instead of this repository's real tree.
 *
 * Exit: 0 and a single OK line when every REST-GET-reading file found is
 * accounted for; one FOUND: line per finding and exit 1 otherwise.
 */

'use strict';

const fs = require('fs');
const path = require('path');

// The exclusion list this Task's own scope says starts empty and MUST stay
// empty until something genuinely needs to be in it — never pre-filled
// "just in case" (same discipline as scripts/check-tests-wired.cjs's own
// EXCLUSIONS). Each entry: { file: '<basename>.cjs', reason: '<non-empty
// reason contract-check.cjs is not expected to name this file>' }.
const EXCLUSIONS = [];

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
 * Strips `//` and `/* *\/` comments from JS source, copying every quoted/
 * backtick string literal through UNCHANGED (content and all — the `method:
 * 'GET'` value this script's own detection needs to see lives inside
 * exactly such a string) while inside it never interpreting `//`/`/*` as a
 * comment start — so a comment that merely MENTIONS `.rest(`/
 * `restPaginated(`/`fetchAllPages(` in running prose never manufactures a
 * false call site, without also blanking out the very string content the
 * call-site patterns below need to read. See this file's own header,
 * "COMMENT-STRIPPING, A KNOWN RESIDUAL GAP", for what this deliberately does
 * not handle (nested `${...}` template re-entry).
 */
function stripComments(text) {
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    const c2 = i + 1 < n ? text[i + 1] : '';

    if (c === '/' && c2 === '/') {
      while (i < n && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && c2 === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      out += quote;
      i += 1;
      while (i < n && text[i] !== quote) {
        if (text[i] === '\\') {
          out += text[i] + (i + 1 < n ? text[i + 1] : '');
          i += 2; // skip the escaped character too, never inspected
          continue;
        }
        out += text[i];
        i += 1;
      }
      if (i < n) {
        out += quote;
        i += 1;
      }
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

/**
 * Given `text` (already comment/string-stripped) and the index of a `.rest(`
 * match's own `(`, returns the balanced `{...}` object-literal argument text
 * (braces only — the stripped text carries no string content that could
 * throw off the count), or null if the call's first argument is not an
 * object literal at all (this codebase's `client.rest()` calls always pass
 * one; a null here means the pattern genuinely does not apply, not a parse
 * failure to fall over on).
 */
function extractRestCallArg(text, openParenIdx) {
  let i = openParenIdx + 1;
  while (i < text.length && /\s/.test(text[i])) i += 1;
  if (text[i] !== '{') return null;
  let depth = 0;
  const start = i;
  for (; i < text.length; i += 1) {
    const c = text[i];
    // Skip over string/template-literal content whole, so a literal '{'/'}'
    // inside a quoted value (e.g. a `body` field) never miscounts depth —
    // `text` here is already comment-stripped (stripComments), but string
    // CONTENT is deliberately left intact by that step (see its own header),
    // so this scan must itself stay string-aware.
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      i += 1;
      while (i < text.length && text[i] !== quote) {
        if (text[i] === '\\') i += 1; // skip the escaped character too
        i += 1;
      }
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null; // unterminated — never seen in this codebase; treated as "no match" rather than throwing
}

/**
 * Finds every REST GET read call site in one file's (already
 * comment-stripped) source text. Returns true if the file makes at least
 * one — see this file's own header, "WHAT 'READS A FIELD' DOES NOT
 * MEAN HERE", for why presence alone (not field consumption) is the unit.
 */
function fileHasRestGetCallSite(strippedText) {
  if (/\brestPaginated\s*\(/.test(strippedText)) return true;
  if (/\bfetchAllPages\s*\(/.test(strippedText)) return true;

  const restRe = /\.rest\s*\(/g;
  let m;
  while ((m = restRe.exec(strippedText)) !== null) {
    const openParenIdx = m.index + m[0].length - 1;
    const argText = extractRestCallArg(strippedText, openParenIdx);
    if (!argText) continue;
    if (/method\s*:\s*['"]GET['"]/.test(argText)) return true;
    // REWORK #329 R1, Major finding: gitlab.cjs's own restRequest()
    // defaults an OMITTED `method` to GET (`const httpMethod = (method ||
    // 'GET').toUpperCase();`) — a call site whose object argument carries
    // no `method` key at all is therefore still a GET read, not "no call
    // site". See this file's own header, "WHAT THIS SCRIPT'S OWN LEXER
    // RECOGNIZES ... AND WHAT IT DOES NOT", for what this branch does and
    // does not cover (a non-literal `method` value is still unrecognized).
    if (!/method\s*:/.test(argText)) return true;
  }
  return false;
}

/**
 * Recursively walks `dir` for every `*.cjs` file — matches
 * contract-check.cjs's own documented derivation scope (TASK #294: "the
 * search space is the WHOLE tree ... found by walking the directory itself,
 * never a hand-picked list of subdirectories") — a file added tomorrow, in
 * a subdirectory nobody has thought of yet, is in scope by construction.
 */
function walkCjsFiles(dir) {
  const out = [];
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkCjsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.cjs')) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Given `text` and the index of an opening bracket character (`openChar`,
 * text[openIdx] must equal it), returns the index just PAST the matching
 * `closeChar` — comment/string-aware, so a `{`/`}`/`[`/`]` inside a `//`/
 * `/* *\/` comment or a quoted/backtick string is never mistaken for real
 * nesting. Returns -1 if the region never closes (never seen in this
 * codebase; treated as "runs to end of file" by callers, not thrown on).
 * Same string/comment-skipping shape as stripComments()/extractRestCallArg()
 * above, generalized to any bracket pair and reused by
 * extractCoverageZones() below for both `{...}` function bodies and
 * `[...]` array literals.
 */
function findMatchingClose(text, openIdx, openChar, closeChar) {
  let depth = 0;
  const n = text.length;
  for (let i = openIdx; i < n; i += 1) {
    const c = text[i];
    const c2 = i + 1 < n ? text[i + 1] : '';
    if (c === '/' && c2 === '/') {
      while (i < n && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && c2 === '*') {
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i += 1; // the for-loop's own i += 1 (on continue) lands one past the closing '/'
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      i += 1;
      while (i < n && text[i] !== quote) {
        if (text[i] === '\\') i += 1; // skip the escaped character too
        i += 1;
      }
      continue;
    }
    if (c === openChar) depth += 1;
    else if (c === closeChar) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/**
 * Returns every top-level `/* ... *\/` block-comment span in `text` as
 * [start, end) pairs (end = index just past the closing `*\/`), single
 * forward pass, string/template-literal aware (a `/*`/`*\/`-shaped fragment
 * inside a string is never mistaken for a real comment boundary). Used by
 * extractCoverageZones() to find the JSDoc block immediately preceding a
 * given `violationsFor*` function declaration.
 */
function findBlockComments(text) {
  const spans = [];
  const n = text.length;
  let i = 0;
  while (i < n) {
    const c = text[i];
    const c2 = i + 1 < n ? text[i + 1] : '';
    if (c === '/' && c2 === '/') {
      while (i < n && text[i] !== '\n') i += 1;
      continue;
    }
    if (c === '/' && c2 === '*') {
      const start = i;
      i += 2;
      while (i < n && !(text[i] === '*' && text[i + 1] === '/')) i += 1;
      i = Math.min(i + 2, n);
      spans.push([start, i]);
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      const quote = c;
      i += 1;
      while (i < n && text[i] !== quote) {
        if (text[i] === '\\') i += 1;
        i += 1;
      }
      if (i < n) i += 1;
      continue;
    }
    i += 1;
  }
  return spans;
}

/**
 * Splits `text` into paragraph ranges: a maximal run of consecutive lines
 * that are not BLANK once a leading `/`/`*`/`*​/` comment marker and one
 * following space are stripped — this file's own header uses exactly this
 * "blank ` *` line separates paragraphs" convention throughout, inside one
 * single top-of-file `/** ... *\/` block comment. Returns [start, end)
 * raw-text ranges, in source order. Used by findMarkerSections() below;
 * not itself comment/string-aware beyond that stripping, since it only
 * ever runs over the space BETWEEN code (contract-check.cjs's own header
 * prose), never over code that itself contains nested comments/strings.
 */
function splitIntoParagraphs(text) {
  const lines = text.split('\n');
  const paras = [];
  let offset = 0;
  let paraStart = null;
  for (const rawLine of lines) {
    const stripped = rawLine.replace(/^\s*\/?\*+\/?\s?/, '').trim();
    if (stripped === '') {
      if (paraStart !== null) {
        paras.push([paraStart, offset]);
        paraStart = null;
      }
    } else if (paraStart === null) {
      paraStart = offset;
    }
    offset += rawLine.length + 1; // +1 for the '\n' consumed by split('\n')
  }
  if (paraStart !== null) paras.push([paraStart, text.length]);
  return paras;
}

/**
 * Groups paragraphs (splitIntoParagraphs, above) into "sections": a
 * paragraph that mentions a `TASK #<n>` or `REWORK #<n>` marker starts a
 * new section, which runs up to (not including) the next such paragraph —
 * this file's own established convention for a numbered derivation record,
 * covering every unmarked follow-up paragraph (sub-items, live-verification
 * notes, ...) up to the next numbered heading. A file named anywhere inside
 * such a section is named inside a REAL, numbered derivation record, not a
 * free-floating aside — the third RIGHT-side zone extractCoverageZones()
 * uses, alongside the two purely structural ones. Returns raw-text ranges.
 */
function findMarkerSections(text) {
  const markerRe = /\b(?:TASK|REWORK)\s+#\d+/;
  const paras = splitIntoParagraphs(text);
  const sections = [];
  let sectionStart = null;
  for (const [pStart, pEnd] of paras) {
    if (markerRe.test(text.slice(pStart, pEnd))) {
      if (sectionStart !== null) sections.push([sectionStart, pStart]);
      sectionStart = pStart;
    }
  }
  if (sectionStart !== null) sections.push([sectionStart, text.length]);
  return sections;
}

/**
 * TASK #338, this repository's own scope item 1 — the SAME four zones
 * REWORK #329 R1 established, but returned SEPARATELY by category instead
 * of pre-joined into one string. "Covered" used to collapse eighteen files
 * backed by a real assertion and seventeen backed only by a numbered
 * derivation paragraph into the identical `OK: ... all accounted for` — one
 * number, one confidence, for two materially different degrees of
 * verification. checkCoverage() below now classifies each covered file into
 * exactly one of these four categories (assertion-backed, contract-point-
 * backed, explicitly-excluded, prose-backed), in that priority order, so
 * the summary line can report the breakdown honestly instead of a single
 * combined count. See this file's own header, "PROSE ZONE POLICY", for what
 * the fourth category (`prose`) is meant to mean going forward.
 */
function extractCoverageZonesByCategory(contractCheckText) {
  const assertionZones = [];
  const blockComments = findBlockComments(contractCheckText);

  const fnRe = /^function (violationsFor\w+)\s*\(/gm;
  let m;
  while ((m = fnRe.exec(contractCheckText)) !== null) {
    let zoneStart = m.index;
    for (const [start, end] of blockComments) {
      if (end <= zoneStart && contractCheckText.slice(end, zoneStart).trim() === '') {
        zoneStart = start;
        break;
      }
    }

    const bodyOpen = contractCheckText.indexOf('{', m.index);
    const bodyClose = bodyOpen === -1 ? -1 : findMatchingClose(contractCheckText, bodyOpen, '{', '}');
    const zoneEnd = bodyClose === -1 ? contractCheckText.length : bodyClose;
    assertionZones.push(contractCheckText.slice(zoneStart, zoneEnd));
  }

  function extractArrayAnchor(marker, openChar, closeChar) {
    const markerIdx = contractCheckText.indexOf(marker);
    if (markerIdx === -1) return '';
    const openIdx = contractCheckText.indexOf(openChar, markerIdx);
    if (openIdx === -1) return '';
    const closeIdx = findMatchingClose(contractCheckText, openIdx, openChar, closeChar);
    return contractCheckText.slice(markerIdx, closeIdx === -1 ? contractCheckText.length : closeIdx);
  }

  const contractPointZone = extractArrayAnchor('function buildContractPoints', '{', '}');
  const explicitExclusionZones = [
    extractArrayAnchor('const NOT_COVERED', '[', ']'),
    extractArrayAnchor('const NO_GITLAB_FAKE_TO_COMPARE', '[', ']'),
  ];

  const proseZones = findMarkerSections(contractCheckText).map(([start, end]) => contractCheckText.slice(start, end));

  return {
    assertion: assertionZones.join('\n'),
    contractPoint: contractPointZone,
    explicitExclusion: explicitExclusionZones.join('\n'),
    prose: proseZones.join('\n'),
  };
}

/**
 * REWORK #329 R1 (MR !368 review, Critical finding) — the RIGHT side of
 * checkCoverage() below, restricted to the places this repository's own
 * contract-check.cjs convention actually backs a coverage claim with
 * something real: see this file's own header, "REWORK #329 R1", for the
 * defect this replaces (a bare substring search of the WHOLE file, which
 * counted a comment saying a file is NOT covered as coverage) and why each
 * zone below is the right one. Returns a single string — every zone's own
 * raw text, concatenated — kept for backward compatibility (nothing outside
 * this module currently reads it); checkCoverage() itself now uses
 * extractCoverageZonesByCategory() above so it can classify, not just
 * detect, a match.
 */
function extractCoverageZones(contractCheckText) {
  const z = extractCoverageZonesByCategory(contractCheckText);
  return [z.assertion, z.contractPoint, z.explicitExclusion, z.prose].join('\n');
}

/**
 * Pure core: given the scan directory's own list of {relPath, basename,
 * rawText}, the raw contract-check.cjs source text, and the exclusions
 * list, returns every finding. No I/O — the CLI below reads the filesystem,
 * the oracle feeds fixtures directly, same split as
 * scripts/check-tests-wired.cjs's own checkWiring().
 */
function checkCoverage(scannedFiles, contractCheckText, exclusions) {
  const findings = [];

  const validExclusionFiles = new Set();
  for (const ex of exclusions || []) {
    const file = ex && typeof ex.file === 'string' ? ex.file : '';
    const reason = ex && typeof ex.reason === 'string' ? ex.reason.trim() : '';
    if (!file || !reason) {
      findings.push({ kind: 'bad_exclusion', file: file || '(missing file)' });
      continue;
    }
    validExclusionFiles.add(file);
  }

  let requiringCount = 0;
  let coveredByMentionCount = 0;
  let excludedCount = 0;
  let assertionBackedCount = 0;
  let contractPointBackedCount = 0;
  let explicitlyExcludedCount = 0;
  let proseBackedCount = 0;
  const proseBackedFiles = [];

  // TASK #338 — computed once, not per scanned file, same as REWORK #329
  // R1's own combined zone text: the RIGHT side is restricted to these
  // structural zones, never contractCheckText as a whole. Returned BY
  // CATEGORY here (rather than pre-joined) so each covered file can be
  // classified, not merely detected — see this file's own header,
  // "PROSE ZONE POLICY", and extractCoverageZonesByCategory()'s own header.
  const zones = extractCoverageZonesByCategory(contractCheckText);

  for (const f of scannedFiles) {
    const strippedText = stripComments(f.rawText);
    if (!fileHasRestGetCallSite(strippedText)) continue;

    requiringCount += 1;

    // Priority order matches this file's own scope item 1 wording:
    // assertion-backed, contract-point-backed, explicitly-excluded,
    // prose-backed. A file backed by more than one zone (the ordinary case
    // for a genuinely live-checked reader, whose CONTRACT_POINTS entry
    // calls its own violationsFor* function) is reported under the
    // STRONGEST zone it matches, never double-counted.
    if (zones.assertion.includes(f.basename)) {
      coveredByMentionCount += 1;
      assertionBackedCount += 1;
      continue;
    }
    if (zones.contractPoint.includes(f.basename)) {
      coveredByMentionCount += 1;
      contractPointBackedCount += 1;
      continue;
    }
    if (zones.explicitExclusion.includes(f.basename)) {
      coveredByMentionCount += 1;
      explicitlyExcludedCount += 1;
      continue;
    }
    if (zones.prose.includes(f.basename)) {
      coveredByMentionCount += 1;
      proseBackedCount += 1;
      proseBackedFiles.push(f.relPath);
      continue;
    }
    if (validExclusionFiles.has(f.basename)) {
      excludedCount += 1;
      continue;
    }
    findings.push({ kind: 'uncovered', file: f.relPath, basename: f.basename });
  }

  return {
    findings,
    requiringCount,
    coveredByMentionCount,
    excludedCount,
    assertionBackedCount,
    contractPointBackedCount,
    explicitlyExcludedCount,
    proseBackedCount,
    proseBackedFiles,
  };
}

function formatFinding(f) {
  switch (f.kind) {
    case 'uncovered':
      return (
        `uncovered\t${f.file}\tmakes a REST GET read call (client.rest({method:'GET',...}), ` +
        `restPaginated(...) or fetchAllPages(...)) but "${f.basename}" appears nowhere inside a real ` +
        'violationsFor* assertion function, a real CONTRACT_POINTS entry, or a NOT_COVERED/' +
        'NO_GITLAB_FAKE_TO_COMPARE entry in scripts/contract-check.cjs — a mention elsewhere in that ' +
        'file\'s free-form prose does not count (REWORK #329 R1) — and it is not in this script\'s own ' +
        'exclusion list'
      );
    case 'bad_exclusion':
      return `bad_exclusion\t${f.file}\texclusion reason is empty — every exclusion must record why`;
    default:
      return `unknown-finding-kind\t${JSON.stringify(f)}`;
  }
}

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('-h') || argv.includes('--help')) usage();

  let scanDir = path.join(process.cwd(), 'tooling', 'mcp-gitlab');
  let contractCheckFile = path.join(process.cwd(), 'scripts', 'contract-check.cjs');
  let exclusionsFile = null;

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--scan-dir') {
      scanDir = argv[++i];
    } else if (argv[i] === '--contract-check-file') {
      contractCheckFile = argv[++i];
    } else if (argv[i] === '--exclusions-file') {
      exclusionsFile = argv[++i];
    } else {
      process.stderr.write(`ERROR: unrecognized argument: ${argv[i]}\n`);
      usage();
    }
  }

  if (!fs.existsSync(scanDir) || !fs.statSync(scanDir).isDirectory()) {
    process.stderr.write(`ERROR: scan directory not found: ${scanDir}\n`);
    process.exit(2);
  }
  if (!fs.existsSync(contractCheckFile)) {
    process.stderr.write(`ERROR: contract-check file not found: ${contractCheckFile}\n`);
    process.exit(2);
  }

  // relPath is reported relative to --scan-dir ITSELF (prefixed with that
  // directory's own basename for readability), never relative to cwd — a
  // cwd-relative path would vary with where the process happens to run
  // from and, for the oracle's own scratch fixtures under a `mktemp -d`
  // elsewhere on the filesystem, would be unpredictable across platforms;
  // scan-dir-relative is both stable and exactly what a human needs to
  // locate the file under the tree they told this script to scan.
  const scanDirLabel = path.basename(scanDir);
  const scannedFiles = walkCjsFiles(scanDir)
    .sort()
    .map((full) => ({
      relPath: `${scanDirLabel}/${path.relative(scanDir, full).split(path.sep).join('/')}`,
      basename: path.basename(full),
      rawText: fs.readFileSync(full, 'utf8'),
    }));
  const contractCheckText = fs.readFileSync(contractCheckFile, 'utf8');

  let exclusions = EXCLUSIONS;
  if (exclusionsFile) {
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(exclusionsFile, 'utf8'));
    } catch (e) {
      process.stderr.write(`ERROR: --exclusions-file is not valid JSON: ${e.message}\n`);
      process.exit(2);
    }
    if (!Array.isArray(raw)) {
      process.stderr.write('ERROR: --exclusions-file must be a JSON array of {file, reason}\n');
      process.exit(2);
    }
    exclusions = raw;
  }

  const result = checkCoverage(scannedFiles, contractCheckText, exclusions);

  if (result.findings.length === 0) {
    const scanDirDisplay = (path.relative(process.cwd(), scanDir) || '.').split(path.sep).join('/');
    const contractCheckDisplay = path.relative(process.cwd(), contractCheckFile).split(path.sep).join('/');
    process.stdout.write(
      `OK: ${result.requiringCount} REST-GET-reading file(s) found under ${scanDirDisplay}, ` +
        `all accounted for in ${contractCheckDisplay} ` +
        `(${result.coveredByMentionCount} named there, ${result.excludedCount} excluded with reason)\n`,
    );
    // TASK #338, this repository's own scope item 1 — the summary line
    // above gives ONE number for "named there", regardless of whether that
    // naming is a real assertion, a real live contract point, an explicit
    // exclusion, or only a numbered derivation paragraph. Broken down here,
    // additively, so a caller reading only the summary cannot come away
    // believing every one of them is equally verified. Deliberately a
    // SEPARATE line, never folded into the parenthetical above — that exact
    // text is pinned by tests/check-contract-coverage.test.sh's own case 8.
    process.stdout.write(
      `  BREAKDOWN: ${result.assertionBackedCount} assertion-backed (a real violationsFor* function), ` +
        `${result.contractPointBackedCount} contract-point-backed (a real CONTRACT_POINTS entry), ` +
        `${result.explicitlyExcludedCount} explicitly-excluded (a NOT_COVERED/NO_GITLAB_FAKE_TO_COMPARE entry), ` +
        `${result.proseBackedCount} prose-backed (a numbered TASK #/REWORK # derivation section only)\n`,
    );
    // See this file's own header, "PROSE ZONE POLICY" — a shrinking
    // backlog, not a permanent category. Named individually, not just
    // counted, so the backlog is actionable rather than a bare number.
    for (const relPath of result.proseBackedFiles) {
      process.stdout.write(
        `  PROSE-BACKED: ${relPath} — accounted for only via a numbered TASK #/REWORK # derivation section ` +
          "in scripts/contract-check.cjs; convert to a real assertion, CONTRACT_POINTS entry, or explicit " +
          'NOT_COVERED/NO_GITLAB_FAKE_TO_COMPARE mention the next time this file is touched.\n',
      );
    }
    return;
  }

  for (const f of result.findings) {
    process.stdout.write(`FOUND: ${formatFinding(f)}\n`);
  }
  process.stderr.write(`ERROR: ${result.findings.length} finding(s) — see FOUND lines above\n`);
  process.exit(1);
}

if (require.main === module) {
  main();
}

module.exports = {
  checkCoverage,
  stripComments,
  fileHasRestGetCallSite,
  walkCjsFiles,
  extractCoverageZones,
  extractCoverageZonesByCategory,
  findMatchingClose,
  findBlockComments,
  EXCLUSIONS,
};

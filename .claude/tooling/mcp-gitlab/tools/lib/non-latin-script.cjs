// VENDORED from agent-core@v2.42.0 — do not edit here; open a task in agent-core
/*
 * non-latin-script — the ONE shared "does this text carry letters of a
 * non-Latin script" test (#691).
 *
 * SHARED BY SEVERAL CALLERS, deliberately one definition so they can never
 * disagree about what "English-only text" means (and, via `hasLetterOfScript`,
 * what "text in script X" means — `work_item_create`'s Cyrillic-summary check
 * for a Russian project, #688):
 *   - `tooling/hooks/commit-message-guard.cjs` (#691) — refuses a `git commit`
 *     message in Cyrillic, CJK, Greek, ...: commit messages are English-only
 *     (project language contract).
 *   - `tooling/mcp-gitlab` `mr_create` / `mr_update` (#692) — the same rule for
 *     an MR title/description. Place any new caller's `require()` relative to
 *     this file (`tooling/mcp-gitlab/tools/lib/`); a hook reaches it as
 *     `../mcp-gitlab/tools/lib/non-latin-script.cjs`, the same relative
 *     distance in the source tree and in a consumer's vendored
 *     `.claude/tooling/` copy (exactly how `closing-keywords.cjs` is reached).
 *
 * WHY BY UNICODE SCRIPT, NOT "non-ASCII": English prose legitimately carries
 * non-ASCII PUNCTUATION and symbols (an em-dash, curly quotes, an arrow, a
 * multiplication sign), and a Latin-script letter with a diacritic is still
 * Latin ("naive" spelled with a diaeresis, a proper name). A non-ASCII ban
 * would refuse all of those. The rule is: any LETTER (`\p{L}`) whose script
 * is not Latin. Digits, punctuation, symbols, emoji, whitespace and combining
 * marks are never letters and are never refused.
 *
 * Pure, no I/O, no dependencies; never throws on a string input.
 */

'use strict';

// A letter that is not in the Latin script. `\p{L}` first would be redundant
// here: the negative lookahead excludes Latin letters, `\p{L}` then admits
// only letters, so punctuation/symbols/digits never match.
const NON_LATIN_LETTER_RE = /(?!\p{Script=Latin})\p{L}/u;

/**
 * Returns `null` when `text` carries no non-Latin-script letter (or is not a
 * string), otherwise the first offender as
 * `{ char, codePoint: 'U+XXXX', line: <1-based line number>, lineText }`.
 */
function findNonLatinLetter(text) {
  if (typeof text !== 'string') return null;
  const lines = text.split(/\r\n|\r|\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = NON_LATIN_LETTER_RE.exec(lines[i]);
    if (m) {
      const cp = m[0].codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
      return { char: m[0], codePoint: 'U+' + cp, line: i + 1, lineText: lines[i] };
    }
  }
  return null;
}

// Per-script regex cache: a script name comes only from a fixed in-repo table
// (never caller text), so building the expression per name is safe.
const SCRIPT_LETTER_RE_CACHE = new Map();

/**
 * True when `text` carries at least one LETTER of the named Unicode script
 * (e.g. `'Cyrillic'`). The `\p{L}` lookahead keeps combining marks and
 * punctuation that some scripts also own from counting as "a letter of the
 * language". Not a string -> false. An unknown script name throws a
 * RangeError from the RegExp constructor (a bug in the caller's table).
 */
function hasLetterOfScript(text, script) {
  if (typeof text !== 'string') return false;
  let re = SCRIPT_LETTER_RE_CACHE.get(script);
  if (!re) {
    re = new RegExp('(?=\\p{L})\\p{Script=' + script + '}', 'u');
    SCRIPT_LETTER_RE_CACHE.set(script, re);
  }
  return re.test(text);
}

module.exports = { findNonLatinLetter, NON_LATIN_LETTER_RE, hasLetterOfScript };

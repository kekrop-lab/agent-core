// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/language-config.cjs — resolves this project's own
 * `communication_language` (manifesto.md §0, `.claude/agent_config.md`) for
 * the one caller that needs to read it programmatically today:
 * status-transition.cjs's Issue-intake language-block gate (#323). No other
 * tool in this family reads this file today — `work-item-create.cjs`'s own
 * header comment explains why it deliberately does not (a vendored,
 * portable module reaching into a project's git-ignored, machine-local
 * config is a boundary that module drew on purpose, for a different check
 * than this one). This module crosses that boundary on purpose, for this
 * one gate only, because #323's own Task text requires reading the value at
 * call time rather than trusting a caller-supplied claim.
 *
 * Lives under tools/lib/, not tools/ itself, for the same reason every
 * sibling helper here does: server.cjs auto-discovers every `*.cjs` file
 * directly inside `tools/` as a standalone tool module and validates it
 * against the {name, description, inputSchema, handler} shape — a bare
 * helper dropped there would fail that validation and take the whole
 * server down at startup. A subdirectory is never scanned, so this file is
 * invisible to auto-discovery by construction.
 *
 * WHERE THE FILE LIVES: `.claude/agent_config.md`, git-ignored, one copy
 * per machine/checkout (core/templates/agent_config.md's own header). Left
 * unset, resolution is `<cwd>/.claude/agent_config.md`, falling back to the
 * MAIN worktree's own copy the same way gitlab.cjs's own
 * `readPatFileInternal()` falls back for a role's PAT file (field-notes.md
 * §7): a linked worktree carries none of the main checkout's git-ignored
 * files, agent_config.md included. This module does not import that
 * function — it is not exported from gitlab.cjs, and duplicating the small
 * git call here keeps this module self-contained rather than reaching into
 * gitlab.cjs for one helper it does not otherwise need.
 *
 * TESTABILITY: `MCP_GITLAB_AGENT_CONFIG`, when set, names the file to read
 * VERBATIM — no further lookup — the same "explicit override, no fallback"
 * shape context.cjs's own `MCP_GITLAB_SECRETS_DIR` already uses. This is
 * how a test exercises every resolution path (no file at all, an empty
 * key, an unrecognized value, a real non-English value) without writing
 * into this repository's own `.claude/` or depending on the machine's real
 * config.
 *
 * PARSING: the shipped template (core/templates/agent_config.md) and a
 * filled project copy alike render the key as one line inside an indented
 * markdown code block, `communication_language: <value>` — never JSON,
 * never YAML frontmatter. The LAST such line in the file wins (ordinary
 * "last assignment wins" reading); the template's own surrounding prose
 * never repeats that literal "key: value" shape elsewhere, so in practice
 * there is only ever one match.
 *
 * RECOGNIZED VS UNRECOGNIZED: manifesto.md §0's fallback rule is "absent
 * file, absent/empty key, or an unrecognized value" — three distinct paths
 * that all resolve to English. This module decides "recognized" the only
 * way a portable module can without shipping a full ISO-639 name table it
 * would then own forever: a plausible language TOKEN shape (letters only,
 * 2+ characters, optionally one hyphenated region/script subtag — "en",
 * "pt-BR", "russian", "zh-Hans") is accepted at face value; a genuinely
 * different, non-language string is not. This mirrors policy.cjs's own
 * closed-enum validators (KIND_VALUES, MODEL_FAMILIES) in spirit —
 * "recognized" is validated shape, not a business decision invented here —
 * while staying open-ended the way the template's own "ISO 639-1 code ...
 * or its English name" deliberately is.
 *
 * KNOWN, DELIBERATE DEPARTURE FROM §0 (rework r1, #323): shape-only
 * validation cannot tell a real-but-unlisted language ("sw" for Swahili, a
 * name this repository just never happens to use) apart from a
 * plausible-looking FAKE one ("zz", "qq-XX", a typo like "rusian") — both
 * pass LANGUAGE_TOKEN_RE identically. Telling them apart needs a closed
 * table of every real ISO 639-1 code AND its English name, which is exactly
 * the ownership this module was written to avoid (previous paragraph).
 * Narrowing the check to this repository's OWN vocabulary (en/ru) was
 * rejected instead: this file ships to every consumer via `core/`, and a
 * consumer's own `communication_language` is legitimately any real
 * language — narrowing would silently mis-fallback a genuine, merely
 * unlisted consumer language to English, trading one edge case for a more
 * common and more damaging one. The accepted cost, chosen on purpose: a
 * fake-but-plausible token is treated as "recognized non-English" and arms
 * `status-transition.cjs`'s issue-intake-language-block gate for a language
 * that does not exist — the gate then asks for a language block that will
 * never come, a spurious refusal. This is pinned by
 * `tests/mcp-gitlab-status.test.sh`'s language-gate section (the `zz`-style
 * case) precisely so it stays a tracked, deliberate trade-off, never a
 * silent regression re-discovered later as a surprise.
 *
 * REGEX SHAPE, WIDENED (rework r2, #323): rework r1 claimed the residual
 * error above ("a fake-but-plausible token") was the ONLY error direction —
 * "always a spurious refusal, never a silently-skipped required block".
 * That claim was FALSE for a value that fails LANGUAGE_TOKEN_RE outright: a
 * failing value falls into the OLDER, pre-existing "unrecognized → English"
 * fallback below, and for a genuinely non-English project the gate then
 * does not fire at all — the harmful direction the claim said could not
 * happen. Proven empirically (`node` against the shape then in force):
 * `ru_RU`/`pt_BR` (POSIX underscore locale notation), `es-419` (BCP-47 with
 * a numeric UN M.49 region), and `zh-Hans-CN` (a full three-part BCP-47
 * language+script+region tag — this same header already cited `zh-Hans` as
 * valid shape, so the region-qualified form was always the expected next
 * step, not a stretch) all failed the single-hyphenated-subtag shape the
 * regex enforced. `LANGUAGE_TOKEN_RE` is therefore widened: `_` is accepted
 * as an alternate subtag separator alongside `-`, and any number of subtag
 * groups are accepted (not just one), each an alphanumeric run (so a
 * numeric region subtag like `419` passes). `ru_RU`, `pt_BR`, `es-419` and
 * `zh-Hans-CN` are now recognized, non-English shapes, and arm the gate as
 * §0 intends; a value with no separator and digits appended directly to the
 * base run (`bananas123`) still fails the shape and stays on the
 * unrecognized-fallback path unchanged.
 *
 * THE CLAIM, NARROWED TO WHAT IS ACTUALLY TRUE: "always a spurious refusal,
 * never a silent skip" holds ONLY for a value that PASSES the (now widened)
 * `LANGUAGE_TOKEN_RE` — confirmed empirically that `ENGLISH_TOKENS` is an
 * exact-set comparison on the base subtag, never a prefix/substring match,
 * so no English-shaped value over-matches into a false non-English result
 * either. It does NOT hold in general: a real language value spelled in a
 * shape this regex still does not cover — an encoding suffix
 * (`ru_RU.UTF-8`), a private-use/extension subtag, a separator other than
 * `-`/`_` — still falls into the older "unrecognized → English" fallback
 * below, and for that shape the silent-skip risk this section exists to
 * name is real, not merely theoretical, and is NOT eliminated by this
 * rework. Closing it fully needs the closed ISO-639 table this module was
 * written to avoid owning (see above); this widening narrows the exposed
 * surface to the ordinary locale spellings people actually type, it does
 * not close it. Both widened shapes are pinned by
 * `tests/mcp-gitlab-status.test.sh`'s language-gate section (the
 * `ru_RU`/`zh-Hans-CN` cases) so the residual gap stays a named, tracked
 * fact rather than a reassuring sentence nobody re-checked against the
 * actual regex.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const GIT_COMMON_DIR_TIMEOUT_MS = 5000;

const DEFAULT_RELATIVE_PATH = path.join('.claude', 'agent_config.md');

// Same shape as gitlab.cjs's own resolveMainWorktreeRoot() (field-notes.md
// §7) — not imported from there (not exported; see file header) —
// duplicated in miniature because this module needs only this one fact.
// Returns null on ANY failure (not a git repository, git not on PATH, a
// timeout) — every failure shape collapses to "no main-worktree fallback
// available", the same fail-toward-the-plain-default direction the
// original already has.
function resolveMainWorktreeRoot() {
  try {
    const out = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: GIT_COMMON_DIR_TIMEOUT_MS,
    }).trim();
    if (!out) return null;
    return path.dirname(out);
  } catch {
    return null;
  }
}

/**
 * Resolves the path to read. `MCP_GITLAB_AGENT_CONFIG`, when set, is used
 * verbatim (see file header). Otherwise `<cwd>/.claude/agent_config.md`,
 * falling back to the main worktree's own copy when the cwd-relative one
 * does not exist. Never throws — an unresolvable path is simply returned
 * as the best-known candidate; reading it is the caller's job, and a read
 * failure there is exactly the "absent file" fallback path.
 */
function resolveAgentConfigPath() {
  const override = process.env.MCP_GITLAB_AGENT_CONFIG;
  if (typeof override === 'string' && override.trim() !== '') return override;

  const cwdCandidate = path.join(process.cwd(), DEFAULT_RELATIVE_PATH);
  if (fs.existsSync(cwdCandidate)) return cwdCandidate;

  const mainRoot = resolveMainWorktreeRoot();
  if (mainRoot) {
    const mainCandidate = path.join(mainRoot, DEFAULT_RELATIVE_PATH);
    if (path.resolve(mainCandidate) !== path.resolve(cwdCandidate) && fs.existsSync(mainCandidate)) {
      return mainCandidate;
    }
  }

  return cwdCandidate;
}

// A plausible language token — see file header "RECOGNIZED VS UNRECOGNIZED"
// and "REGEX SHAPE, WIDENED". Base run of 2+ letters, then zero or more
// subtag groups, each introduced by "-" (BCP-47) or "_" (POSIX locale
// notation, e.g. "ru_RU") and each an alphanumeric run of 2+ characters —
// alphanumeric rather than letters-only so a numeric UN M.49 region
// ("es-419") passes, and unlimited groups rather than exactly one so a
// full language+script+region tag ("zh-Hans-CN") passes too.
const LANGUAGE_TOKEN_RE = /^[a-z]{2,}([_-][a-z0-9]{2,})*$/i;

const ENGLISH_TOKENS = new Set(['en', 'english']);

/**
 * Extracts the raw value of the LAST `communication_language: <value>` line
 * in `text`, or `null` if the key is never present. A present-but-empty
 * value ("communication_language:" with nothing after the colon) is
 * returned as an empty string, not `null` — the caller's fallback rule
 * treats absent and empty identically, but the distinction is available.
 */
function extractRawValue(text) {
  const re = /^[ \t]*communication_language[ \t]*:[ \t]*(.*)$/gim;
  let match;
  let last = null;
  while ((match = re.exec(text)) !== null) {
    last = match[1].trim();
  }
  return last;
}

/**
 * Resolves this project's `communication_language` to `{ isEnglish, raw,
 * normalized, filePath, reason }`. `raw` is exactly what was found in the
 * file (or `null` if nothing was found at all, including "file absent").
 * `normalized` is the lowercase token when it matched the
 * plausible-language shape, else `null`. `isEnglish` is `true` for every
 * one of manifesto.md §0's fallback paths (no file, no/empty key,
 * unrecognized value) AND for an explicit "en"/"english" value, compared on
 * its BASE subtag so a regional variant counts too ("en-US", "en-GB",
 * "english-UK") — the file's own header already documents a subtag as
 * valid token shape ("pt-BR", "zh-Hans"), so a subtagged English value is
 * expected input, not an edge case to special-case away. `false` only for a
 * recognized, non-English value. `reason` is a short,
 * human-readable note on WHICH path was taken (null once a real non-English
 * value is confirmed) — never itself user-facing prose, just a debugging
 * aid callers may fold into a refusal.
 */
function resolveCommunicationLanguage() {
  const filePath = resolveAgentConfigPath();

  let text;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch {
    return { isEnglish: true, raw: null, normalized: null, filePath, reason: 'agent_config.md not found' };
  }

  const raw = extractRawValue(text);
  if (raw === null || raw === '') {
    return { isEnglish: true, raw, normalized: null, filePath, reason: 'communication_language key absent or empty' };
  }

  if (!LANGUAGE_TOKEN_RE.test(raw)) {
    return { isEnglish: true, raw, normalized: null, filePath, reason: `"${raw}" is not a recognized language value` };
  }

  const normalized = raw.toLowerCase();
  // Compare on the base subtag (before the first "-" OR "_" — the widened
  // LANGUAGE_TOKEN_RE now accepts either separator, see its own comment),
  // not the whole token: "en-US"/"en-GB"/"en_US" are valid token shape by
  // this file's own rule and are unambiguously English, so they must not
  // fall through to "recognized, non-English" and arm a gate that should
  // not fire.
  const baseSubtag = normalized.split(/[-_]/)[0];
  if (ENGLISH_TOKENS.has(normalized) || ENGLISH_TOKENS.has(baseSubtag)) {
    return { isEnglish: true, raw, normalized, filePath, reason: null };
  }

  return { isEnglish: false, raw, normalized, filePath, reason: null };
}

module.exports = {
  resolveCommunicationLanguage,
  resolveAgentConfigPath,
};

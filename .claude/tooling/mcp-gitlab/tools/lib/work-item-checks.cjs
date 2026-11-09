// VENDORED from agent-core@v2.23.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/work-item-checks.cjs — the three content checks `work_item_create`
 * (and, for the two that apply to a changed description, `work_item_update`)
 * run before anything is written (#688): summary language, milestone presence,
 * and the completion-condition section of a Task. Pure functions over their
 * arguments plus an injectable language/config value, so each rule is testable
 * without a GitLab stub; the handlers own only the I/O (reading the language,
 * reading the project config, fetching the item type) and the refusal shape.
 *
 * Lives under tools/lib/ for the same reason every sibling helper does:
 * server.cjs auto-discovers only `*.cjs` files directly inside `tools/`.
 *
 * 1. SUMMARY LANGUAGE (`checkSummaryLanguage`). The project's own
 *    `communication_language` is resolved by `language-config.cjs` (the same
 *    reader `status_transition`'s Issue-intake gate uses). An English project
 *    (including every fallback path that file documents: no config file, no or
 *    empty key, an unrecognized value) is checked for nothing — unchanged
 *    from before this check existed. For a recognized non-English project two
 *    things are refused: a `summaryLanguage` that names a different language
 *    (compared on the BASE subtag, so "ru", "ru-RU" and "ru_RU" agree, and the
 *    English name "russian" maps to "ru"), and a `summary` carrying no letter
 *    of that language's script. THE SCRIPT CHECK EXISTS ONLY FOR THE LANGUAGES
 *    IN `SCRIPT_BY_LANGUAGE` — today `ru` (Cyrillic). For any other
 *    non-English language, including one this file has never heard of, only
 *    the language-code match runs: this module will not guess the script of a
 *    language it has no table row for, and a row is added when a project
 *    actually needs one. The Unicode-script test itself is
 *    `non-latin-script.cjs`'s `hasLetterOfScript`, the same module the commit
 *    and MR English-only guards use.
 *
 * 2. MILESTONE (`checkMilestone`). A project declares it uses milestones with
 *    `workItems.usesMilestones: true` in its MCP project config; undeclared
 *    means not required, exactly as before. When required, a create must carry
 *    either `milestoneId` or `noMilestone: true` — the explicit "none" that
 *    workflow.md §7 allows for a backlog item or a pure tracker chore, so the
 *    rule can never block a legitimate create. A `follow-up` Task is exempt
 *    (it carries no milestone by definition, and `work_item_create` refuses
 *    one that does). Giving both is always refused: they contradict.
 *
 * 3. COMPLETION CONDITION (`checkCompletionCondition`). A Task's English body
 *    must contain a section under one of the accepted headings (project
 *    config `workItems.completionHeadings`, default `COMPLETION_HEADINGS_FALLBACK`
 *    = "Done when", "Oracle") with some content: a markdown heading line
 *    ("## Done when"), a bold label ("**Done when:**") or a plain
 *    "Done when:" line, matched case-insensitively and exactly (a longer word
 *    that merely starts with it does not count), followed by at least one
 *    non-blank line before the next heading — or text on the label line
 *    itself. An empty heading is not a condition. An Issue is never checked.
 */

'use strict';

const languageConfig = require('./language-config.cjs');
const { hasLetterOfScript } = require('./non-latin-script.cjs');

const COMPLETION_HEADINGS_FALLBACK = Object.freeze(['Done when', 'Oracle']);

// English names a project might write in `communication_language` instead of
// the code (language-config.cjs accepts both: "ru" and "russian").
const LANGUAGE_NAME_ALIASES = Object.freeze({ russian: 'ru' });

// Languages for which the script of the summary is checked. Everything else
// gets the language-code match only (see the header).
const SCRIPT_BY_LANGUAGE = Object.freeze({
  ru: Object.freeze({ script: 'Cyrillic', label: 'Cyrillic' }),
});

function baseLanguage(token) {
  const base = String(token === undefined || token === null ? '' : token)
    .trim()
    .toLowerCase()
    .split(/[-_]/)[0];
  return LANGUAGE_NAME_ALIASES[base] || base;
}

function refusal(rule, reason) {
  return { ok: false, rule, reason };
}

/**
 * `lang` is language-config.cjs's `resolveCommunicationLanguage()` result
 * (injected so a test never reads a real config file).
 */
function checkSummaryLanguage({ summary, summaryLanguage }, lang) {
  if (!lang || lang.isEnglish) return { ok: true };
  const projectLanguage = baseLanguage(lang.normalized || lang.raw);
  if (baseLanguage(summaryLanguage) !== projectLanguage) {
    return refusal(
      'summary-language',
      `summaryLanguage ${JSON.stringify(summaryLanguage)} does not match this project's communication_language ` +
        `${JSON.stringify(lang.raw)} (from ${lang.filePath}) — pass summaryLanguage ${JSON.stringify(lang.raw)} and write ` +
        '"summary" in that language, with "english" as the full English body',
    );
  }
  const scriptRow = SCRIPT_BY_LANGUAGE[projectLanguage];
  if (scriptRow && !hasLetterOfScript(summary, scriptRow.script)) {
    return refusal(
      'summary-script',
      `"summary" contains no ${scriptRow.label} letter, but this project's communication_language is ` +
        `${JSON.stringify(lang.raw)} — write the summary in that language (do not paste the English body into it)`,
    );
  }
  return { ok: true };
}

/**
 * `usesMilestones` from the project config (`workItems`), the create call's
 * own `milestoneId`/`noMilestone`, and `isFollowUp` (whether the call carries
 * the `follow-up` label). Pure presence logic only — whether the milestone
 * exists and is open stays `resolveOpenMilestone`'s check.
 */
function checkMilestone({ usesMilestones, milestoneId, noMilestone, isFollowUp }) {
  const hasId = milestoneId !== undefined && milestoneId !== null;
  const none = noMilestone === true;
  if (hasId && none) {
    return refusal(
      'milestone-contradiction',
      '"milestoneId" and "noMilestone": true contradict each other — pass one: the milestone\'s id, or ' +
        '"noMilestone": true for an item that deliberately carries none',
    );
  }
  if (!usesMilestones || isFollowUp || hasId || none) return { ok: true };
  return refusal(
    'milestone-required',
    'this project uses milestones (workItems.usesMilestones in its MCP project config), so a created item must ' +
      'carry one — pass "milestoneId" (the numeric id of an open milestone; milestone_list shows them), or ' +
      '"noMilestone": true for an item that deliberately has none (a backlog item or a pure tracker chore)',
  );
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const MARKDOWN_HEADING_RE = /^[ \t]{0,3}#{1,6}[ \t]/;
const EMPHASIS_ONLY_RE = /^[\s*_]*$/;

/**
 * True when `english` has a non-empty section under one of `headings`.
 * See the header's item 3 for the accepted shapes.
 */
function hasCompletionSection(english, headings) {
  const alternatives = headings
    .map((h) => escapeRegExp(String(h).trim()).replace(/\s+/g, '\\s+'))
    .join('|');
  // optional heading marker, optional bold opener, the heading words, optional
  // bold closer, then end of line or a colon (with optional bold closer) and
  // whatever text follows it on the same line.
  const labelRe = new RegExp(
    '^[ \\t]{0,3}(?:#{1,6}[ \\t]+)?(?:\\*\\*|__)?(?:' + alternatives + ')\\s*(?:(?:\\*\\*|__)\\s*)?(?::\\s*(?:\\*\\*|__)?\\s*(.*))?$',
    'i',
  );
  const lines = String(english === undefined || english === null ? '' : english).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const m = labelRe.exec(lines[i]);
    if (!m) continue;
    if (m[1] !== undefined && !EMPHASIS_ONLY_RE.test(m[1])) return true;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (MARKDOWN_HEADING_RE.test(lines[j])) break;
      if (lines[j].trim() !== '') return true;
    }
  }
  return false;
}

function checkCompletionCondition({ itemType, english, headings }) {
  if (itemType !== 'Task') return { ok: true };
  const accepted = Array.isArray(headings) && headings.length > 0 ? headings : COMPLETION_HEADINGS_FALLBACK;
  if (hasCompletionSection(english, accepted)) return { ok: true };
  return refusal(
    'completion-condition',
    'a Task\'s English body needs a completion-condition section — a heading line ' +
      `${accepted.map((h) => JSON.stringify(h)).join(' or ')} (e.g. "## ${accepted[0]}") followed by the concrete, ` +
      'checkable condition that makes the Task finished; add it to "english" and retry',
  );
}

/** The `workItems` block of the project config, with defaults applied. */
function resolveSettings(projectConfig) {
  const block = (projectConfig && projectConfig.workItems) || {};
  return {
    usesMilestones: block.usesMilestones === true,
    completionHeadings:
      Array.isArray(block.completionHeadings) && block.completionHeadings.length > 0
        ? block.completionHeadings
        : COMPLETION_HEADINGS_FALLBACK.slice(),
  };
}

module.exports = {
  COMPLETION_HEADINGS_FALLBACK,
  SCRIPT_BY_LANGUAGE,
  checkSummaryLanguage,
  checkMilestone,
  checkCompletionCondition,
  hasCompletionSection,
  resolveSettings,
};

// VENDORED from agent-core@v2.11.3 — do not edit here; open a task in agent-core
/*
 * refusal-rule.cjs — derives the stable RULE ID of a tool refusal for the
 * rule-hit journal (`tooling/rule-hit-journal.cjs`, Task #719).
 *
 * WHY A CENTRAL EXTRACTOR, NOT A CHANGE IN EVERY TOOL. Roughly ninety tool
 * modules already name the rule that refused a call, each in the shape its
 * own author picked (`ERROR: mr_merge refused (approval): ...`, a leading
 * `(rule) reason`, a `task-report-invalid: ...` prefix, a JSON payload with a
 * `rule` key). Rewriting every refusal to a new shape would be a repo-wide
 * churn for no behavioural gain; this module reads the existing names back
 * out of the refusal text the server already holds, in ONE place.
 *
 * A NAME IS JOURNALED ONLY WHEN IT IS THE TOOL'S OWN. Two guards, both
 * needed: (1) every text shape is anchored at the start of the refusal, where
 * the tool's own text begins — a refusal often echoes a caller-supplied value
 * further in, and an unanchored pattern would let that value become the rule
 * id; the JSON shape is parsed and only a top-level string `rule` is read;
 * (2) the name must be declared for THIS tool in `rule-registry.cjs`.
 * Anything else is `unclassified` — a visible gap in the report, never a
 * guess, and never text a caller chose.
 */

'use strict';

let RULES = {};
try {
  RULES = require('../rule-registry.cjs').RULES;
} catch {
  RULES = {};
}

const TOKEN = '[a-z][a-z0-9]*(?:-[a-z0-9]+)*';

const SHAPES = [
  // `ERROR: <tool> refused (<rule>): ...` — merge gate family.
  new RegExp(`^\\s*ERROR: [a-z_]+ refused \\((${TOKEN})\\)`),
  // `(<rule>) <reason>` — validator results rendered by mr_create/mr_update/....
  new RegExp(`^\\s*(?:ERROR:\\s*)?\\((${TOKEN})\\)`),
  // `<rule>: <reason>` — a kebab-case prefix; the hyphen keeps prose ("Note: ...") out.
  new RegExp(`^\\s*(${TOKEN}-${TOKEN}(?:-${TOKEN})*):\\s`),
];

function candidate(reason) {
  for (const re of SHAPES) {
    const m = re.exec(reason);
    if (m) return m[1];
  }
  try {
    const parsed = JSON.parse(reason);
    if (parsed && typeof parsed.rule === 'string' && new RegExp(`^${TOKEN}$`).test(parsed.rule)) return parsed.rule;
  } catch {
    // not a JSON payload
  }
  return null;
}

/**
 * The rule name of `tool`'s refusal text `reason`, or `'unclassified'` when no
 * anchored pattern finds one or the registry does not declare it for `tool`.
 * Never throws.
 */
function ruleFromReason(reason, tool) {
  try {
    if (typeof reason !== 'string' || reason === '' || typeof tool !== 'string') return 'unclassified';
    const found = candidate(reason);
    if (found !== null && Object.prototype.hasOwnProperty.call(RULES, `${tool}:${found}`)) return found;
  } catch {
    // fall through
  }
  return 'unclassified';
}

module.exports = { ruleFromReason };

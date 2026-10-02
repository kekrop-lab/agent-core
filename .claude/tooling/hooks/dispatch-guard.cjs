#!/usr/bin/env node
// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * dispatch-guard — a PreToolUse hook on the `Agent` tool (#586, child of
 * #585), modelled directly on `tooling/hooks/vendored-file-write-fence.cjs`:
 * same `allow()`/`deny()` helpers writing the identical `hookSpecificOutput`
 * JSON shape, same fail-open discipline, same header-comment density.
 *
 * WHY A GUARD IS POSSIBLE HERE, WHERE #465's WASN'T (see
 * `worktree-isolation-guard.cjs`'s own header for that earlier attempt). The
 * `Agent` tool is called ONLY by the orchestrating (Architect) session — an
 * execution role's own tool allowlist never carries it — so this hook never
 * needs the dispatched-vs-interactive predicate #465 exhausted every
 * available signal trying to evaluate and never found. It gates one caller,
 * unconditionally.
 *
 * MEASURED FACTS THIS HOOK RESTS ON (this project's own Claude Code
 * transcripts, 2026-09-09 — do not re-derive, do not assume past them):
 *   1. A `PreToolUse` payload for this tool carries `tool_name: "Agent"`,
 *      and `tool_input` carries `description`, `subagent_type`, `isolation`
 *      (and sometimes `model`). 1478 unique `Agent` calls were observed,
 *      1475 of them naming one of the six execution-role `subagent_type`
 *      values below.
 *   2. A sub-session is RESUMED through `SendMessage`, never through
 *      `Agent` — every `Agent` call is therefore a FRESH spawn. No
 *      fresh-vs-resume detection is needed here, and none may be invented:
 *      the isolation leg below is unconditional on this matcher firing at
 *      all.
 *   3. The role-in-label-vs-`subagent_type` mismatch this hook's leg 2
 *      checks for occurred 0 times in 1475 calls. That leg is kept as a
 *      cheap structural invariant, not because it has ever caught anything
 *      — say so plainly rather than overselling it.
 *   4. 152 of the last month's 1178 role dispatches carried a legitimate
 *      label with NO Task iid at all: release-checklist steps and
 *      MR-keyed reviews. A single-key `role · #iid · subject` grammar would
 *      have denied all of them — this is why `core/workflow.md` §11
 *      ("Dispatch label") now states THREE keys, not one, and why this
 *      hook enforces exactly that widened grammar, never the narrower one.
 *
 * WHAT IT DENIES. A `subagent_type` that is one of the six execution roles
 * (`coder`, `qa`, `reviewer`, `devops`, `runner`, `tech-writer`) AND at
 * least one of:
 *   1. `description` does not match the §11 grammar (below);
 *   2. the role named inside `description` is not identical to
 *      `subagent_type` itself;
 *   3. `isolation` is not exactly the string `"worktree"` (absent, or any
 *      other value — a boolean, a typo, anything else).
 *
 * THE GRAMMAR (`core/workflow.md` §11, "Dispatch label" — this hook
 * enforces a written rule, it never invents one, `manifesto.md` §3).
 * Exactly three admissible forms, the separator a single U+00B7 MIDDLE DOT
 * with exactly one space either side:
 *   `<role> · #<iid> · <subject>`             — a Task dispatch
 *   `<role> · !<mr> · <subject>`               — an MR-keyed dispatch
 *   `<role> · release vX.Y.Z · <subject>`      — a §12 release-checklist step
 * `<role>` is one of the six execution roles above; `<subject>` is
 * non-empty and does not begin with whitespace. Nothing else is
 * admissible — a rework round still names its round INSIDE `<subject>`
 * (`rework r1`), which is not a fourth key, just ordinary subject text.
 *
 * WHAT IT NEVER TOUCHES (Task #586's own recorded decisions — settled, not
 * re-litigated here):
 *   - Every OTHER `subagent_type` — `Explore`, `general-purpose`, `fork`,
 *     `claude`, `Plan`, `claude-code-guide`, `statusline-setup`, anything
 *     future — is allowed UNTOUCHED, whatever its label or isolation. This
 *     project's §11 conventions bind role dispatches, nothing else.
 *   - `model`. Out of scope on purpose: every measured `model` override in
 *     this project's own transcripts was explicitly authorized by the user
 *     (`architect/SKILL.md` §6 permits exactly that), so there is no drift
 *     here for a leg to catch. Do not add one.
 *   - There is NO escape hatch for a deliberately non-isolated role spawn.
 *     The single measured instance (`runner · #456 probe · non-isolated`,
 *     one occurrence in 1475 calls) does not justify a bypass marker living
 *     in a free-text field — exactly the kind of thing that gets typed by
 *     habit and quietly re-opens what this guard closes. A genuine future
 *     need means temporarily unwiring this hook in `.claude/settings.json`
 *     — a visible, deliberate act — never a flag this hook itself reads.
 *
 * FAIL-OPEN, ALWAYS, on every unexpected shape — same discipline as the
 * rest of this hook family: a `tool_name` other than `Agent`; malformed or
 * absent stdin; a `tool_input` that is not an object; a `subagent_type`
 * that is not a string, or not one of the six execution roles (every other
 * value allows outright, per "WHAT IT NEVER TOUCHES" above); or any
 * exception thrown anywhere in this hook's own logic.
 *
 * THE DENY MESSAGE IS ACTIONABLE, not merely a refusal: it names which of
 * the three legs failed, quotes the value actually fed for each, and prints
 * the correct grammar together with a worked example built for the
 * `subagent_type` actually passed, plus the `isolation: "worktree"`
 * requirement.
 */

'use strict';

const fs = require('fs');

// The six execution roles this hook's whole contract is scoped to — every
// other `subagent_type` is out of scope entirely, allowed untouched (see
// header, "WHAT IT NEVER TOUCHES").
const EXECUTION_ROLES = new Set(['coder', 'qa', 'reviewer', 'devops', 'runner', 'tech-writer']);

const MIDDOT = '·';

// Grammar (see header): `<role> SEP <key> SEP <subject>`, SEP a single
// U+00B7 MIDDLE DOT with exactly one space either side. `<key>` is exactly
// one of the three admissible shapes; `<subject>` is non-empty and does not
// start with whitespace (`\S.*`). `<role>` is deliberately permissive here
// (`[a-z-]+`, matches `tech-writer`'s own hyphen) — whether it is actually
// one of the six roles, and whether it equals `subagent_type`, is leg 2's
// own check below, never this regex's job.
const LABEL_RE = new RegExp(
  '^([a-z-]+) ' + MIDDOT + ' (#\\d+|!\\d+|release v\\d+\\.\\d+\\.\\d+) ' + MIDDOT + ' (\\S.*)$',
);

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

/**
 * Renders a value for inclusion in the deny message: `undefined (missing)`
 * for a genuinely absent key (JSON has no literal for that), else the
 * ordinary `JSON.stringify` rendering — never throws.
 */
function describeValue(v) {
  if (v === undefined) return 'undefined (missing)';
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * Three worked-example labels for the given role, one per admissible key —
 * used only inside the deny message, never for matching.
 */
function exampleLabels(role) {
  return [
    role + ' ' + MIDDOT + ' #123 ' + MIDDOT + ' engineering bar',
    role + ' ' + MIDDOT + ' !456 ' + MIDDOT + ' engineering bar',
    role + ' ' + MIDDOT + ' release v1.2.3 ' + MIDDOT + ' engineering bar',
  ];
}

/**
 * Builds the actionable deny message: which leg(s) failed, the fed value(s),
 * the correct grammar, and a worked example for the actual `subagent_type`.
 */
function denyMessage(subagentType, description, isolation, failures) {
  const examples = exampleLabels(subagentType);
  return (
    '**Blocked: this `Agent` dispatch of `subagent_type: "' + subagentType + '"` violates the ' +
    '`.claude/workflow.md` §11 dispatch contract.**\n' +
    'Failing leg(s):\n' +
    failures.map((f) => '- ' + f).join('\n') +
    '\n\nCorrect label grammar (§11, "Dispatch label") — exactly one of:\n' +
    '  `<role> ' + MIDDOT + ' #<iid> ' + MIDDOT + ' <subject>`\n' +
    '  `<role> ' + MIDDOT + ' !<mr> ' + MIDDOT + ' <subject>`\n' +
    '  `<role> ' + MIDDOT + ' release vX.Y.Z ' + MIDDOT + ' <subject>`\n' +
    'with `<role>` equal to the `subagent_type` actually passed (`' + subagentType + '`), the ' +
    'separator a single U+00B7 MIDDLE DOT with exactly one space either side, and ' +
    '`isolation: "worktree"` on every fresh spawn — no escape hatch for a deliberately ' +
    'non-isolated spawn (Task #586, recorded user decision, 2026-09-09).\n' +
    'Worked example for `' + subagentType + '`: `' + examples[0] + '` (or `' + examples[1] +
    '` / `' + examples[2] + '`).\n' +
    '(Fed: description=' + describeValue(description) + ', isolation=' + describeValue(isolation) + '.)'
  );
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const toolName = input && input.tool_name;
  if (toolName !== 'Agent') return allow();

  const toolInput = input && input.tool_input;
  if (!toolInput || typeof toolInput !== 'object') return allow();

  const subagentType = typeof toolInput.subagent_type === 'string' ? toolInput.subagent_type : null;
  if (subagentType === null) return allow();

  // Out of scope entirely — this project's §11 conventions bind role
  // dispatches, nothing else (see header, "WHAT IT NEVER TOUCHES").
  if (!EXECUTION_ROLES.has(subagentType)) return allow();

  const description = typeof toolInput.description === 'string' ? toolInput.description : undefined;
  const isolation = toolInput.isolation;

  const failures = [];

  if (description === undefined) {
    failures.push(
      'grammar: `description` is missing or not a string (fed: ' + describeValue(toolInput.description) + ').',
    );
  } else {
    const m = LABEL_RE.exec(description);
    if (!m) {
      failures.push(
        'grammar: the label `' + description + '` does not match `<role> ' + MIDDOT +
          ' #<iid>|!<mr>|release vX.Y.Z ' + MIDDOT + ' <subject>`.',
      );
    } else if (m[1] !== subagentType) {
      failures.push(
        'role mismatch: the label names role `' + m[1] + '`, but `subagent_type` is `' + subagentType + '`.',
      );
    }
  }

  if (isolation !== 'worktree') {
    failures.push('isolation: expected exactly `"worktree"`, fed ' + describeValue(isolation) + '.');
  }

  if (failures.length === 0) return allow();
  return deny(denyMessage(subagentType, description, isolation, failures));
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every Agent dispatch.
  allow();
}

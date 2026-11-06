#!/usr/bin/env node
// VENDORED from agent-core@v2.20.7 — do not edit here; open a task in agent-core
/*
 * Session-hygiene guard — Layer 3 (the only hard gate) of the "one session = one role"
 * contract (.claude/AGENTS.md Part 1 §8; .claude/workflow.md §10).
 *
 * Wired as a PreToolUse hook on the `Skill` tool. When a role skill is invoked, it scans
 * the current transcript for a `[Claude Log | <Role>]` banner (the marker every role emits
 * once, per Part 1 §4) from a DIFFERENT role. If found, it denies the invocation with the
 * canonical §8 block, so the incoming role cannot start mid-session.
 *
 * It rests entirely on the existing banner marker — no extra state. Any non-role skill
 * (loop, update-config, schedule, ...) is allowed through untouched.
 *
 * Fail-open by design: on any unexpected error the hook stays silent (exit 0) and lets the
 * tool proceed. The instruction layer (per-skill section 0) remains as the
 * backstop, so a buggy guard never bricks every skill invocation.
 */

'use strict';

const fs = require('fs');

// The 7 core role skills and the exact role name each one stamps into its `[Claude Log | <Role>]`
// banner (spellings such as "QA" and "DevOps" cannot be derived from the skill name, hence the table).
// Only role skills are gated; everything else is allowed. The roles of the selected layers (MCP-LROLE-4) are
// added below with a banner name derived from the role name.
const SKILL_TO_ROLE = {
  architect: 'Architect',
  coder: 'Coder',
  qa: 'QA',
  reviewer: 'Reviewer',
  runner: 'Runner',
  'tech-writer': 'TechWriter',
  devops: 'DevOps',
};

// A layer role stamps the capitalized, hyphen-free form of its name: `ui-designer` -> `UiDesigner`, the rule
// `tech-writer` -> `TechWriter` already follows. A manifest that cannot be read adds nothing: the core
// roles stay gated, and the hook stays fail-open like everywhere else in it.
try {
  const layerRoles = require('../layer-roles.cjs');
  for (const name of layerRoles.roleNamesAt(require('path').resolve(__dirname, '..', '..'))) {
    if (!Object.prototype.hasOwnProperty.call(SKILL_TO_ROLE, name)) {
      SKILL_TO_ROLE[name] = name.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join('');
    }
  }
} catch {
  // see above
}

// Matches a banner marker and captures the role token, e.g. `[Claude Log | Architect]`.
// `<Role>`-style placeholders from the docs never match ([A-Za-z] excludes `<`).
const BANNER_RE = /\[Claude Log \| ([A-Za-z]+)\]/g;

// Only real role names count as an active role banner. This rejects placeholder
// tokens that appear in prose when a session *discusses* the mechanism — e.g. the literal
// `[Claude Log | X]` from the docs/task text — which would otherwise be a false-positive
// active role and wrongly block the invocation.
const KNOWN_ROLES = new Set(Object.values(SKILL_TO_ROLE));

// Rule-hit journal (#719): one line per firing, fail-safe — a journal failure
// (or a missing module) never changes this hook's output.
let ruleHitJournal = null;
try {
  ruleHitJournal = require('../rule-hit-journal.cjs');
} catch {
  ruleHitJournal = null;
}

function recordRuleHit(rule, payload) {
  try {
    if (ruleHitJournal && typeof rule === 'string') {
      ruleHitJournal.record({ source: 'session-hygiene', rule: 'session-hygiene:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the output
  }
}

function allow() {
  // No output → normal permission flow continues for this tool call.
  process.exit(0);
}

function deny(activeRole, requestedRole, payload) {
  recordRuleHit('role-conflict', payload);
  const reason =
    `**System Block — session role conflict.** This chat already has an active role: ` +
    `**${activeRole}** (see its \`[Claude Log | ${activeRole}]\` banner above). One session = ` +
    `one role (§8). I will not act as **${requestedRole}** here. Open a new chat or \`/clear\`, ` +
    `then invoke **${requestedRole}**. Hand-off goes through the repository task, never by ` +
    `switching role mid-chat. No action taken.`;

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

/** Pull every assistant-authored text block out of one parsed transcript entry. */
function assistantText(entry) {
  if (!entry || entry.type !== 'assistant' || !entry.message) return '';
  const content = entry.message.content;
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const skill = input && input.tool_input && input.tool_input.skill;
  const requestedRole = SKILL_TO_ROLE[skill];
  if (!requestedRole) return allow(); // not one of the 7 role skills

  const transcriptPath = input && input.transcript_path;
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return allow();

  let raw;
  try {
    raw = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return allow();
  }

  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let entry;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue; // skip malformed lines
    }
    const text = assistantText(entry);
    if (!text) continue;
    let m;
    BANNER_RE.lastIndex = 0;
    while ((m = BANNER_RE.exec(text)) !== null) {
      const foundRole = m[1];
      if (!KNOWN_ROLES.has(foundRole)) continue; // ignore placeholder tokens (e.g. "X")
      if (foundRole !== requestedRole) {
        return deny(foundRole, requestedRole, input);
      }
    }
  }

  return allow();
}

main();

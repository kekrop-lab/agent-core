// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
'use strict';
/*
 * rule-hit-journal — the ONE writer of the local rule-hit journal (Task
 * #719, Issue #712). Every hook deny/hint and every MCP tool refusal calls
 * `record()` once per firing, so the instructions can be pruned by data:
 * `tooling/rule-hit-report.cjs` reads this journal and shows which rules
 * never fire and which fire constantly (a refusal text or a core
 * instruction that is not explaining itself). Protective rules (class in
 * `rule-registry.cjs`) are shown "kept regardless", never as removal
 * candidates; the procedural zero-hit list is a "review" list, printed only
 * when the journal spans a minimum period (Task #726).
 *
 * WHERE IT LIVES. `tooling/` directly, the same slot as
 * `dispatch-token-journal.cjs`: a hook (`./rule-hit-journal.cjs` from
 * `tooling/hooks/`) and the MCP server (`../rule-hit-journal.cjs` from
 * `tooling/mcp-gitlab/`) both reach it with a plain relative require, and
 * neither directory has a reach into the other. Rotation reuses the
 * existing bounded appender (`mcp-gitlab/bounded-log.cjs`).
 *
 * WHERE THE JOURNAL LIVES. `<main checkout root>/.claude/logs/rule-hits.jsonl`
 * (already git-ignored: `/.claude/logs/`). The root is the MAIN checkout even
 * when the caller runs inside a linked worktree (resolved with plain file
 * reads — the `.git` file's `gitdir:` pointer — never a `git` spawn, a hook
 * must stay cheap), so one project's hits are not fragmented across every
 * dispatched worktree. `RULE_HIT_JOURNAL_DIR` overrides the directory
 * outright (tests, or a project that wants it elsewhere).
 *
 * WHAT A LINE CARRIES, AND WHAT IT NEVER CARRIES. One JSON object per line:
 *   { schema, ts, rule, source, kind, role, agent_id, session_id }
 * Every field is an ALLOWLISTED, pattern-validated token — a rule id
 * (`<source>:<leg>`), the hook/tool name, `deny|hint|refusal`, a role name,
 * an agent/session id. There is deliberately NO free-text field: no command
 * text, no tool arguments, no refusal message, nothing a secret could ride
 * in. A value that fails its pattern is written as null (the line itself is
 * kept: the firing still counts); a rule id that fails its pattern is
 * dropped entirely.
 *
 * FAIL-SAFE. `record()` never throws and never returns a value a caller may
 * branch on: a journal failure (unwritable directory, full disk, anything)
 * must never change a hook's or a tool's verdict. Callers still wrap the
 * require itself in try/catch, as every hook-side library here does.
 *
 * Classified agent-facing, Task #719 — a library every hook and the MCP
 * server require; a role may also call it directly to inspect the journal;
 * see docs/decisions/tooling-execution-contexts.md.
 */

const fs = require('fs');
const path = require('path');

const SCHEMA = 'rule-hit/1';
const JOURNAL_FILE = 'rule-hits.jsonl';
const KINDS = ['deny', 'hint', 'refusal'];

// `<source>:<leg>` — lowercase kebab/underscore segments; tool names carry
// underscores (`mr_merge`). Bounded so a pathological value cannot bloat a line.
const RULE_ID_RE = /^[a-z][a-z0-9_-]{0,47}:[a-z0-9][a-z0-9_.-]{0,63}$/;
const SOURCE_RE = /^[a-z][a-z0-9_-]{0,47}$/;
const ROLE_RE = /^[a-z][a-z0-9-]{0,31}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// Large enough to hold months of hits (a hit is ~150 bytes), small enough to
// stay a footnote on disk.
const MAX_BYTES = 512 * 1024;
const MAX_FILES = 4;

/** Resolves the MAIN checkout root from `start` by plain file reads; `start` itself when nothing is found. */
function mainCheckoutRoot(start) {
  let dir = path.resolve(start);
  for (let i = 0; i < 40; i++) {
    const dotGit = path.join(dir, '.git');
    let st = null;
    try {
      st = fs.statSync(dotGit);
    } catch {
      st = null;
    }
    if (st && st.isDirectory()) return dir;
    if (st && st.isFile()) {
      try {
        const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'));
        if (m) {
          const gitDir = path.resolve(dir, m[1]);
          // <common>/worktrees/<name> — the common dir's parent is the main checkout.
          if (path.basename(path.dirname(gitDir)) === 'worktrees') {
            return path.dirname(path.dirname(path.dirname(gitDir)));
          }
        }
      } catch {
        // unreadable pointer: fall through to `dir`
      }
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(start);
}

/** The journal file this process writes, per this module's header. */
function journalPath(startDir) {
  const override = process.env.RULE_HIT_JOURNAL_DIR;
  if (typeof override === 'string' && override.trim() !== '') {
    return path.join(path.resolve(override), JOURNAL_FILE);
  }
  const start = startDir || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  return path.join(mainCheckoutRoot(start), '.claude', 'logs', JOURNAL_FILE);
}

function token(value, re) {
  return typeof value === 'string' && re.test(value) ? value : null;
}

/** Builds the journal object for one firing, or null when the rule id is unusable. Pure — exported for the oracle. */
function buildEntry(e) {
  const entry = e || {};
  const rule = token(entry.rule, RULE_ID_RE);
  if (rule === null) return null;
  const source = token(entry.source, SOURCE_RE) || rule.split(':')[0];
  const kind = KINDS.includes(entry.kind) ? entry.kind : null;
  if (kind === null) return null;
  const payload = entry.payload && typeof entry.payload === 'object' ? entry.payload : {};
  return {
    schema: SCHEMA,
    ts: new Date().toISOString(),
    rule,
    source,
    kind,
    // A hook payload names the dispatched role as `agent_type` (absent for
    // the top-level session); the MCP server passes its own fixed role.
    role: token(entry.role, ROLE_RE) || token(payload.agent_type, ROLE_RE),
    agent_id: token(entry.agentId, ID_RE) || token(payload.agent_id, ID_RE),
    session_id: token(entry.sessionId, ID_RE) || token(payload.session_id, ID_RE),
  };
}

/**
 * Appends one firing. `e`: `{ rule, kind: 'deny'|'hint'|'refusal', source?,
 * role?, agentId?, sessionId?, payload? }` — `payload` is the hook's parsed
 * stdin object, read ONLY for `agent_type`/`agent_id`/`session_id`. Never
 * throws; returns nothing.
 */
function record(e) {
  try {
    const entry = buildEntry(e);
    if (entry === null) return;
    const file = journalPath(e && e.payload && typeof e.payload.cwd === 'string' ? e.payload.cwd : undefined);
    const boundedLog = require('./mcp-gitlab/bounded-log.cjs');
    boundedLog.appendBounded(file, JSON.stringify(entry), { maxBytes: MAX_BYTES, maxFiles: MAX_FILES });
  } catch {
    // by contract: a journal failure never changes a verdict
  }
}

module.exports = { record, buildEntry, journalPath, mainCheckoutRoot, SCHEMA, JOURNAL_FILE, KINDS, RULE_ID_RE };

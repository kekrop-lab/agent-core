// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * active-role — the single "which role is currently active in this
 * session" resolver, extracted out of `tooling/hooks/worktree-isolation-
 * guard.cjs` (its original, already-reviewed home, Task #356) at Task #449,
 * once `tooling/hooks/push-credential-guard.cjs` turned out to need the
 * IDENTICAL resolution. Same "one table, one source" discipline this
 * project already applies to its shared tokenizer (`shell-tokenize.cjs`,
 * #204), its shared wrapper resolver (`command-resolve.cjs`, #276) and its
 * shared path translator (`native-path.cjs`, #438 rework r2) — a second,
 * independently maintained copy of a banner-scanning heuristic is exactly
 * the defect class those extractions already exist to prevent, not a
 * stylistic preference.
 *
 * NOW A COSMETIC-ONLY RESOLVER (Task #456) — its one remaining consumer is
 * `push-credential-guard.cjs`, and only to NAME a PAT file in a ready-to-paste
 * remedy string, never to gate anything. `worktree-isolation-guard.cjs`
 * (the hook this module was originally extracted OUT OF) stopped calling it
 * entirely at #456, once measurement showed WHY it could never have worked
 * there: see that hook's own header, "ROLE RESOLUTION REMOVED", for the full
 * account. This module's own resolution mechanic (below) is UNCHANGED by
 * that — `resolveActiveRole()` still does exactly what it always did, and
 * still degrades a caller's own UX-only feature (a friendlier error message)
 * rather than anything load-bearing, which is why it remains safe to keep
 * for that one narrower purpose even though it is known to resolve
 * `Architect` inside a dispatched sub-session (see below) — a wrong PAT-file
 * name in a remedy string costs nothing but requires a substitution before
 * pasting; wrong here was never a security property to keep.
 *
 * A LIBRARY, not a hook. No dependencies beyond Node built-ins, no I/O
 * beyond the plain `fs.readFileSync`/`fs.existsSync` calls below, never
 * wired into `settings.json` directly. Each CALLER still owns its own
 * `main()`, its own stdin read, and its own fail-open
 * `try { main() } catch { allow() }` wrapper — and its own `require()` of
 * this module inside a try/catch that fails open on load failure, the same
 * defensive discipline every sibling library in this family already
 * documents (`shell-tokenize.cjs`, `command-resolve.cjs`).
 *
 * WHAT THIS RESOLVES, AND WHY THE LAST BANNER IS TRUSTED — unchanged from
 * `worktree-isolation-guard.cjs`'s own original header, restated here since
 * this is still the one source: every role, the Architect included, stamps a
 * `[Claude Log | <Role>]` banner exactly once, into the shared transcript a
 * dispatched sub-session and its dispatching session both write into
 * (`core/workflow.md` §10/§11 — "a sub-session shares the dispatching
 * session's transcript lineage"). The LAST such banner appearing anywhere
 * in the transcript before a given tool call is read as "whichever role is
 * currently active". This is a best-effort heuristic, not a proof, and it
 * has a WORSE failure than mere interleaving (measured at #455/#456, not a
 * new finding here): a dispatched sub-session's OWN banner is never written
 * into the transcript as an `assistant`-typed entry while that sub-session
 * is itself still running — the harness only ever quotes it afterward,
 * inside the orchestrating session's own completion-summary `user` entry.
 * So `resolveActiveRole()`, called from inside a dispatched sub-session,
 * does not fail to resolve — it resolves CONFIDENTLY to the orchestrating
 * Architect's own last banner, every single time, for as long as that
 * sub-session runs. This is fatal for any caller that needs to know the
 * DISPATCHED role's own identity while it is acting (`worktree-isolation-
 * guard.cjs`'s former use, removed at #456); it is merely cosmetically wrong
 * for a caller that only prints the resolved name into a suggested remedy
 * (`push-credential-guard.cjs`'s only remaining use).
 *
 * `KNOWN_ROLES` — the seven role tokens `[Claude Log | <Role>]` ever
 * carries (`manifesto.md` §4 / `session-hygiene.cjs`'s own identical set).
 * `EXECUTION_ROLES` (every role but the Architect) is GONE as of #456 — it
 * existed only for `worktree-isolation-guard.cjs`'s own former gating use,
 * which no longer calls this module at all; do not re-add it speculatively
 * if a future caller wants an "execution role" predicate — see that hook's
 * own header for why a transcript-banner-based one is the wrong tool for
 * that job in the first place, and reconsider from the `CLAUDE_CODE_CHILD_SESSION`
 * environment signal (`docs/tooling-authoring.md` §1; used directly by that hook,
 * not through this module) instead.
 */

'use strict';

const fs = require('fs');

// The seven role tokens a `[Claude Log | <Role>]` banner ever carries —
// session-hygiene.cjs's own identical set.
const KNOWN_ROLES = new Set(['Architect', 'Coder', 'QA', 'Reviewer', 'Runner', 'TechWriter', 'DevOps']);

const BANNER_RE = /\[Claude Log \| ([A-Za-z]+)\]/g;

/**
 * Pull every assistant-authored text block out of one parsed transcript
 * entry.
 */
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

/**
 * The LAST `[Claude Log | <Role>]` banner found anywhere in
 * `transcriptPath`, read as "whichever role is currently active" — see this
 * module's own header for the full reasoning and its known best-effort
 * limit. Returns `null` when the transcript is missing/unreadable/
 * unparsable, or carries no recognized banner at all.
 */
function resolveActiveRole(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return null;
  if (!fs.existsSync(transcriptPath)) return null;
  let raw;
  try {
    raw = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return null;
  }
  let lastRole = null;
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let entry;
    try {
      entry = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const text = assistantText(entry);
    if (!text) continue;
    let m;
    BANNER_RE.lastIndex = 0;
    while ((m = BANNER_RE.exec(text)) !== null) {
      if (KNOWN_ROLES.has(m[1])) lastRole = m[1];
    }
  }
  return lastRole;
}

module.exports = {
  KNOWN_ROLES,
  resolveActiveRole,
};

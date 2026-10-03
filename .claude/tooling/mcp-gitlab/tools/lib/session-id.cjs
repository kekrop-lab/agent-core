// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/session-id.cjs — derives the dispatch `session_id` this server
 * itself persists onto a `dispatches[]` entry (agent-core Task #613,
 * superseding #551's "the Architect supplies it" design). #612's own
 * measurement is why: `kekrop-framework/back/core` Task #351 recorded a
 * harness-shaped `session_01...` value on all four of its dispatch
 * declarations, identical across different `agent_id`s, while the local
 * dispatch-token-journal and transcripts for those same agents carried the
 * genuine local session UUID — `tools/lib/token-split-resolve.cjs`'s Step 0
 * / Step 0.5 are both keyed on the pair (`session_id`, `agent_id`), so a
 * mismatched value silently finds zero candidates, every time, and every
 * dispatch falls through to the weaker role/task-scoped fallback.
 *
 * THE FIX: the caller stops supplying this value altogether. This MCP
 * server is ALWAYS local — `claude.exe` itself spawns it from this
 * project's own `.mcp.json` (`node tooling/mcp-gitlab/supervisor.cjs`), in
 * the SAME environment as the orchestrating session — so the server reads
 * its own `CLAUDE_CODE_SESSION_ID` directly rather than trusting a value a
 * caller typed by hand. There is nothing left to lie about, and nothing
 * left to validate against a second source of truth.
 *
 * A caller-supplied `session_id` is IGNORED, never refused, wherever a
 * tool's own transport schema still accepts the key at all (`report-
 * schema.cjs`'s `buildDispatchEntry` is the one place that reads this
 * module and discards the caller's own value) — see that function's own
 * header for why a hard refusal would break the very next dispatch in THIS
 * repository (the server runs from the `tooling/` SOURCE tree, one tag
 * ahead of the vendored `.claude/` instructions a role still obeys) and in
 * any consumer mid-upgrade.
 *
 * `deriveSessionId()` never throws and never invents a value: an absent or
 * empty `CLAUDE_CODE_SESSION_ID` returns `sessionId: null` plus a named,
 * human-readable `warning` string — the honest "not measured" case,
 * mirroring how an unmeasured token split stays `null` rather than a guess
 * (`docs/task-report.md`'s own Data Principles).
 *
 * `../health.cjs` carries its OWN, separately maintained inline copy of
 * this exact derivation — deliberately, not an oversight: that file's own
 * header states why (its long-standing "dependency-free" liveness-probe
 * property, and the `tests/mcp-gitlab-project-config.test.sh` fixture that
 * copies it alone into a minimal tools directory with no `lib/` beside it).
 * Keep the two in sync by hand if either ever changes; this is the pointer
 * in THIS direction, `health.cjs`'s own header already carries the other.
 */

'use strict';

/**
 * Reads this server's OWN process environment — never a caller argument,
 * never a second source of truth to reconcile against. Returns
 * `{sessionId, warning}`:
 *   - `sessionId`: the non-empty string `CLAUDE_CODE_SESSION_ID` names, or
 *     `null` when the variable is absent, empty, or whitespace-only.
 *   - `warning`: `null` when `sessionId` was found; otherwise a
 *     human-readable string naming exactly what was missing, meant to be
 *     surfaced verbatim in a tool result (see `report-append-dispatch.cjs`/
 *     `round-boundary.cjs`, each of which echoes it back as
 *     `sessionIdWarning`) so the gap is visible immediately, not discovered
 *     later while debugging a resolver that fell through to its fallback.
 */
function deriveSessionId() {
  const raw = process.env.CLAUDE_CODE_SESSION_ID;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return { sessionId: raw, warning: null };
  }
  return {
    sessionId: null,
    warning:
      'CLAUDE_CODE_SESSION_ID is absent/empty in this MCP server\'s own process environment — this ' +
      'dispatches[] entry persists "session_id": null. The close-time token-split resolver falls through ' +
      'to its role/task-scoped fallback for this entry, exactly as for a pre-#551 entry recorded with no ' +
      'session_id at all (agent-core Task #613).',
  };
}

module.exports = { deriveSessionId };

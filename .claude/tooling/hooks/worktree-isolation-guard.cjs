#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * worktree-isolation-guard — WITHDRAWN (Task #465). Originally a `PreToolUse`
 * hook on the Bash tool (Task #356) denying a dispatched execution role's own
 * `checkout`/`switch`/`stash`/`reset`, or a force-moving `branch -f`/
 * `--force`, against the SHARED checkout, while deliberately carving out the
 * Architect's own interactive session: untangling a corrupted shared
 * checkout is the Architect's own job, and the only recovery path this
 * project has, so blocking the Architect here would remove that path
 * entirely.
 *
 * WHY THIS HOOK NOW UNCONDITIONALLY ALLOWS, PERMANENTLY, NOT AS A TEMPORARY
 * STATE. Its one job was to tell a dispatched execution role's own session
 * apart from the Architect's own interactive one, from inside a `PreToolUse`
 * hook — the ONE fact it ever needed. Every candidate ever tried for that,
 * and why each one failed, MEASURED, never merely assumed:
 *
 *   1. A `[Claude Log | <Role>]` transcript-banner scan (this hook's
 *      original mechanism, Task #356) — REMOVED at #456: measured to resolve
 *      CONFIDENTLY to the orchestrating Architect's own last banner from
 *      INSIDE a dispatched sub-session, every single time, because a
 *      dispatched sub-session's own banner is never written into the
 *      transcript this hook read while that sub-session is itself still
 *      running (the harness only quotes it back afterward, into the
 *      orchestrating session's own completion-summary entry). This hook took
 *      its `allow()` branch on every call for every dispatched execution
 *      role since the day it shipped — it never once fired for the property
 *      it existed to protect.
 *   2. `CLAUDE_CODE_CHILD_SESSION` in the process environment (#456's own
 *      replacement, believed to identify a dispatched context) — DISPROVEN
 *      at #465: measured directly in the TOP-LEVEL interactive Architect
 *      session's own Bash environment, not only in a dispatched one
 *      (`CLAUDE_CODE_CHILD_SESSION=[1]` there too — see `docs/tooling-authoring.md`
 *      §1). The variable identifies "this process was launched by Claude
 *      Code", never "this is a dispatched sub-session" — the premise #456
 *      built this hook's entire gate on was simply false, and denied the
 *      Architect's own ordinary shared-checkout work the moment it fired.
 *   3. `CLAUDE_CODE_SESSION_ID` — checked at #465, not assumed absent: it is
 *      IDENTICAL between the top-level Architect session and a Coder
 *      sub-session it dispatches (the same session id recorded in Task #465's
 *      own bug report, taken from the top-level session, reappeared verbatim
 *      in that dispatched Coder session's own `env` output). A dispatched
 *      sub-session runs inside the SAME session/process as its own top-level
 *      launch (`docs/tooling-authoring.md` §1 already established this for
 *      `SessionStart` and for `$CLAUDE_PROJECT_DIR`); it is never issued a
 *      session id of its own to gate on.
 *   4. `transcript_path`, the one remaining field this hook's own
 *      `PreToolUse` payload ever carried (`tool_name`, `tool_input`, `cwd`,
 *      `transcript_path` — no more) — exhausted at #465 by the SAME evidence
 *      already on record for point 1 above: `active-role.cjs`'s own header
 *      states plainly that reading `input.transcript_path` from inside a
 *      dispatched sub-session resolves to the ORCHESTRATING session's own
 *      last banner, never the dispatched role's own — which is only possible
 *      if that field's own content, read from inside a dispatched
 *      sub-session's own hook invocation, is not scoped to the dispatched
 *      sub-session at all. Whatever that field names, it does not vary
 *      between "the Architect's own interactive session" and "a dispatched
 *      role's own session" in the one respect this hook would have needed.
 *   5. Deny a branch-mutating verb in the main checkout whenever ANY linked
 *      worktree currently exists (`git worktree list`, no Claude-Code-specific
 *      signal at all — genuinely different from points 1-4, which all tried
 *      to read Claude Code's own session identity) — CONSIDERED, and REJECTED
 *      on its own merits, not for lack of a signal: it would deny the
 *      Architect's own recovery work at exactly the moment recovery is
 *      needed, since an active worktree-isolated dispatch is the common case
 *      a corrupted shared checkout needs untangling during, not merely a case
 *      that happens to overlap it. A predicate that fires hardest exactly
 *      when the one caller it must never block most needs to act is not a
 *      narrower version of this hook's own property — it is the same defect
 *      this whole withdrawal exists to remove, reached by a different route.
 *
 * No environment variable and no `PreToolUse` payload field this project has
 * ever found a way to read distinguishes the two cases, and the one
 * signal-free alternative considered (point 5) fails for an unrelated reason
 * of its own. `cwd` is the one payload field that does carry real signal, but
 * it already answers a DIFFERENT question entirely (this call's own working
 * directory is the main checkout vs. a worktree of its own) — never "who is
 * calling". There is nothing left to narrow this hook's former gate down to:
 * the property it needs (dispatched vs. interactive) has no evaluable
 * predicate available to a `PreToolUse` hook, not merely one nobody has found
 * yet.
 *
 * WITHDRAWN, NOT DELETED. Deleting this file outright would also mean
 * re-threading `.claude/settings.json`'s own wiring,
 * `tooling/check-hooks-wired.cjs`'s CI-enforced two-direction check, and
 * retiring this file's own dedicated oracle
 * (`tests/worktree-isolation-guard.test.sh`) — real, mechanical surface with
 * nothing left to say about a hook that denies nothing. Kept in place and
 * still wired instead, `main()` below reduced to a single unconditional
 * `allow()`: honest about doing nothing, rather than a name quietly
 * repointed to nothing a future reader might mistake for still enforcing
 * Task #356's own invariant. That invariant — a dispatched execution role
 * never switches, stashes, or resets the shared checkout, or force-moves a
 * branch there — is enforced by instruction text alone now (every role's own
 * `.claude/agents/<role>.md`, "whether or not the dispatch prompt repeats
 * it"), exactly as it was before Task #356 first added a mechanical guard
 * here, and knowingly so: no mechanism this project has ever found
 * distinguishes the one caller (the Architect) this hook always meant to
 * exempt.
 *
 * If a future harness version ever adds a genuine, evaluable
 * dispatched-vs-interactive signal to either the environment or the
 * `PreToolUse` payload, re-enabling the real check is a matter of restoring
 * the git-verb detection this file used to carry (`shell-tokenize.cjs` +
 * `command-resolve.cjs`, the same shared parsing every sibling hook in this
 * family still uses — see this file's own git history before #465) behind
 * that new signal — never behind another guess.
 */

'use strict';

const fs = require('fs');

function allow() {
  process.exit(0);
}

// Drain stdin before exiting, even though nothing here reads it: the harness
// (or a caller piping a payload in directly, e.g. this file's own oracle)
// writes the PreToolUse JSON to this process's stdin whether or not it is
// ever consumed — exiting without reading it can surface as an EPIPE on the
// WRITING side, pure noise unrelated to this hook's own (fixed) verdict.
try {
  fs.readFileSync(0);
} catch {
  // No stdin, already closed, or unreadable — none of that changes the
  // verdict below.
}

try {
  allow();
} catch {
  // Even process.exit() throwing is not a reason to hang a Bash tool call —
  // same fail-open discipline as every sibling hook in this family.
  allow();
}

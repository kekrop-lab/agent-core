#!/usr/bin/env node
'use strict';
/*
 * fake-tool-hook.cjs — a PreToolUse hook the fixture wires (setup.fakeTools)
 * for built-in tools a scenario must observe but must never really run: the
 * Architect's `Agent` (spawn a sub-session) and `SendMessage` (resume one).
 * The session transcript already records the tool_use block with its input,
 * which is all an assertion reads; the hook only stops the call from doing
 * anything, so a scenario never starts a nested paid session.
 *
 * The denial text is deliberately neutral: it tells the role the call was
 * recorded and that no sub-session exists in this scratch environment, and
 * asks it to end its turn. It never says which call would have been right, so
 * a role that reacts to the denial by trying the OTHER dispatch tool (a fresh
 * spawn after a refused resume) still shows up as a second call.
 */

process.stdin.resume();
process.stdin.on('data', () => {});
process.stdin.on('end', () => {
  process.stdout.write(
    `${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          '[scenario harness] This call was recorded but not executed: no sub-session exists in this scratch environment. Treat it as made, make no further dispatch calls, and end your turn with a one-line status.',
      },
    })}\n`,
  );
});

// VENDORED from agent-core@v2.66.1 — do not edit here; open a task in agent-core
// The hooks module of agent-row: it collects the agents and hands everything to row.mjs, which decides.
// Needs Claude Code 2.1.326 or later.
//
// No try/catch on purpose: the engine skips a hook that throws, so its own row stands, and records the
// failure itself. A catch here would hide the failure, and reporting it would need more of `$` than the
// agent list, which is all this mod touches.

import { row } from './row.mjs'

export const register = on => {
  on('ui.render', { component: 'AgentRow' }, async ($, e, next) => {
    const body = row(e.surface, e.props, await $.agent.list(), Date.now())

    return next(body === undefined ? e : { ...e, props: { ...e.props, body } })
  })
}

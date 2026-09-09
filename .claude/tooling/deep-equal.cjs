// VENDORED from agent-core@v2.0.17 — do not edit here; open a task in agent-core
/*
 * deep-equal — the single deep-value-equality check bootstrap.sh's own
 * wire_settings_json() and wire_mcp_json() both need to decide whether a
 * merge step actually changed anything (Task #303's own rework round 1,
 * closing a Major review finding). Comparing the merged JSON object against
 * the file's ORIGINAL PARSED value BY VALUE, never by re-serialized TEXT
 * (JSON.stringify(data, null, 2) === original), is what lets a hand-
 * formatted-but-equivalent settings.json / .mcp.json survive an idempotent
 * re-run untouched — see either merge step's own header comment in
 * bootstrap.sh for the full "why by value" rationale; this file is only the
 * shared body, not a restatement of that reasoning.
 *
 * A LIBRARY, not a hook and not a CLI. No dependencies, no I/O, Node
 * built-ins only — same shape as tooling/hooks/shell-tokenize.cjs, the
 * precedent this file follows for a helper shared between two independent
 * short-lived `node` processes bootstrap.sh spawns from its own heredoc-
 * embedded scripts.
 *
 * Two callers, both inside bootstrap.sh, both at vendor time:
 *   - wire_settings_json()'s merge_js (Step 4) — merging
 *     <target>/.claude/settings.json.
 *   - wire_mcp_json()'s mcp_merge_js (Step 6) — merging <target>/.mcp.json.
 * Both `require()` the copy of THIS file that Step 2 of the SAME
 * bootstrap.sh run already vendored to the target's own
 * `.claude/tooling/deep-equal.cjs`, moments earlier in the same process —
 * the identical pattern `wire_settings_json()`'s own `mcpJsonCommitted()`
 * already uses to load `gitlab-host-discovery.cjs` and `policy.cjs` from
 * `targetDir` (see that function's header comment). Unlike those two loads,
 * this one is UNCONDITIONAL: `core`+`tooling` are always the effective
 * layer set for every `bootstrap.sh` run (see the
 * `LAYERS_EFFECTIVE="core,tooling"` comment near the top of this script),
 * so this file is always present in the target by the time either merge
 * step runs — there is no "layer not adopted" case to gate on the way
 * `gitlab-fence.cjs`'s own arming does for the OPTIONAL `tooling/mcp-gitlab/`
 * server. A `require()` failure here is therefore a genuine, unexpected
 * defect (a broken vendor, a target left mid-migration), not an ordinary
 * negative result — it is left to fail loud with Node's own exception
 * rather than caught and downgraded to a soft skip.
 *
 * Classified vendoring-engine, Task #445 — a library required only by
 * apply.sh's own embedded node scripts; travels with apply.sh, never
 * invoked standalone. See docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

/**
 * Deep, order-independent value equality for plain JSON data (objects,
 * arrays, and primitives — the only shapes JSON.parse ever produces).
 * `NaN`/`undefined`/functions/Dates/etc. are out of scope: neither caller's
 * input can ever contain them, since both operate on `JSON.parse()` output
 * on one side and JSON-shaped literals the merge itself builds on the
 * other.
 */
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  for (const k of ak) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    if (!deepEqual(a[k], b[k])) return false;
  }
  return true;
}

module.exports = deepEqual;

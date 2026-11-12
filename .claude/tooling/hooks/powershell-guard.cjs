// VENDORED from agent-core@v2.28.0 — do not edit here; open a task in agent-core
/*
 * powershell-guard - what the six PreToolUse shell guards that also cover the
 * PowerShell tool share (#903, parent #897): git-bans-guard,
 * commit-message-guard, commit-identity-guard, push-credential-guard,
 * script-allowlist-guard and glab-identity. It owns the parts that are the
 * same for all of them and decides nothing about any rule:
 *
 *   - loading the shared PowerShell tokenizer (`./powershell-tokenize.cjs`)
 *     and calling it so that a failure of any kind comes back as a verdict,
 *     never as an exception or an allow (the PowerShell failure direction is
 *     DENY, the opposite of the Bash family's fail-open: PowerShell reaches a
 *     command through variables, `Invoke-Expression` and script blocks, so a
 *     command the tokenizer cannot read is exactly where a guarded one can sit);
 *   - the one refusal text for a command that cannot be analysed;
 *   - the `$env:NAME = 'value'` assignments earlier in the same call, which
 *     replace the Bash `NAME=value` prefix and `export NAME=value`.
 *
 * A guard requires this module only when a PowerShell call arrives, so a Bash
 * call pays nothing for it. `bash-host-guard` does not use it: it stays
 * Bash-only (see its header).
 */

'use strict';

let tokenizer = null;
try {
  tokenizer = require('./powershell-tokenize.cjs');
} catch {
  tokenizer = null;
}

/** True for the tool name of a PowerShell call (the harness spells it `PowerShell`). */
function isPowerShellTool(toolName) {
  return typeof toolName === 'string' && toolName.toLowerCase() === 'powershell';
}

/**
 * Analyses a PowerShell command line. Never throws.
 * Returns `{ ok: true, commands, nested, assignments }` or `{ ok: false, reason }`.
 */
function analyse(text) {
  if (!tokenizer) {
    return { ok: false, reason: 'the PowerShell tokenizer could not be loaded' };
  }
  try {
    return tokenizer.analyse(text);
  } catch {
    return { ok: false, reason: 'internal error' };
  }
}

/** The refusal for a PowerShell command that cannot be analysed (the rephrase advice is the same for every guard). */
function unanalysableMessage(guardName, whatItChecks, reason) {
  return (
    '**Blocked: this PowerShell command could not be analysed (' + reason + ').** ' + guardName + ' checks every ' +
    'PowerShell command for ' + whatItChecks + ', and it cannot rule that out in a command it cannot read, so the ' +
    'call is refused. Rephrase it as a plain command with literal arguments: write the command name out (no ' +
    '`& $variable`, no `Invoke-Expression` of a variable or of pipeline input), close every quote and bracket, ' +
    'and pass each argument as a literal.'
  );
}

/**
 * The environment variables set by `$env:NAME = 'value'` statements before the
 * command at index `commandIndex` of `analysis.commands`, as a Map keyed by the
 * UPPER-CASED name (Windows environment names are case-insensitive, and git
 * reads them that way). Only names in `names` (upper-case) are kept. A value
 * the tokenizer reports as computed (a variable, a compound `+=`) is unknown
 * and removes the name: "unknown" must read as "not set" for the guard that
 * asks, the deny-leaning direction.
 */
function envBefore(analysis, commandIndex, names) {
  const env = new Map();
  for (const a of analysis.assignments || []) {
    if (a.at > commandIndex) continue;
    const m = /^env:(.+)$/i.exec(a.name);
    if (!m) continue;
    const name = m[1].toUpperCase();
    if (!names.has(name)) continue;
    if (a.dynamic) env.delete(name);
    else env.set(name, a.value);
  }
  return env;
}

module.exports = { isPowerShellTool, analyse, unanalysableMessage, envBefore };

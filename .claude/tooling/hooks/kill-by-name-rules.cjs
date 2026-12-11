// VENDORED from agent-core@v2.54.0 — do not edit here; open a task in agent-core
/*
 * kill-by-name-rules - the matching rules of the "no termination by process
 * name or image" leg of `git-bans-guard.cjs` (#1232). A LIBRARY, not a hook:
 * it reads no stdin, writes no verdict and is never wired into settings.json;
 * the guard that requires it owns `main()`, the deny output and the fail
 * direction (Bash allows, PowerShell denies an unreadable command).
 *
 * WHY THIS EXISTS. A Reviewer stopped a runaway local probe with
 * `taskkill /F /IM node.exe`. That kills every Node process on the host,
 * including the stdio MCP servers of every role and of every other session,
 * with no sign in the calling session of what broke. Termination by PID is
 * the only form that can only hit what the caller started.
 *
 * WHY A LEG OF AN EXISTING GUARD, NOT A NEW HOOK PROCESS. Every hook process
 * costs one Node start on every Bash and PowerShell call (measured on the
 * author's host: 60-110 ms per hook, median); a leg inside the guard that is
 * already running adds matching time only (well under 1 ms). The rule needs
 * the same command resolution `git-bans-guard.cjs` already has (wrappers,
 * `sh -c`, substitutions, here-docs, the PowerShell tokenizer), so there is
 * nothing a separate process would see that the existing one does not. The
 * logic sits in this file rather than inline because it is about 300 lines
 * of rules that have nothing to do with `git`.
 *
 * API (CommonJS, built-ins only):
 *
 *   evaluateBash(text)           -> null | form
 *   evaluatePowerShell(commands) -> null | form      (`commands` of the PowerShell tokenizer)
 *   denyMessage(form)            -> the refusal text
 *
 * `form` is a short label of the matched shape (FORMS below). It never
 * contains the image or process name from the command, and neither does the
 * message: the label is a fixed string chosen by the matcher.
 *
 * DENIED (every platform: a Windows Bash session runs `taskkill`, any host
 * runs `pkill`):
 *   - `taskkill` with `/IM` (`-IM`, `//IM`: MSYS escapes the slash; any case)
 *     or `/FI "IMAGENAME <op> ..."`, or any other `/FI` filter without a
 *     `/PID` (`/FI "USERNAME eq ..."` selects many processes);
 *   - `tskill <name>` (a number is a PID and stays allowed);
 *   - `pkill`, `killall`; `pkill` with `-P`/`-g`/`-s`/`-F` and no pattern word
 *     selects by parent, group, session or pidfile and is allowed, like the
 *     same `pgrep` options feeding a kill;
 *   - `Stop-Process -Name` (also `spps`, the `kill` alias, `-N`..`-Name` and
 *     the alias `-ProcessName` with its prefixes from `-Pr`), and `Get-Process`/`gps`/`ps` without `-Id` feeding a
 *     `Stop-Process` that names no target;
 *   - `wmic process where name=... delete | call terminate`;
 *   - a kill whose PIDs come from a by-name lookup: `kill $(pgrep x)`,
 *     `` kill `pidof x` ``, `pgrep x | xargs kill`, and a variable assigned
 *     from such a lookup earlier in the same command (`P=$(pgrep x); kill $P`);
 *     in PowerShell `Stop-Process -Id (Get-Process x).Id`, the pipeline
 *     variable (`$_`, `$PSItem`) as the target in a call that also has a
 *     `Get-Process` without `-Id` (`gps x | % { Stop-Process -Id $_.Id }`),
 *     and a variable assigned from such a `Get-Process` in the same call.
 * ALLOWED: termination by explicit PID (`Stop-Process -Id $var` included
 * when the variable is not fed by a lookup), read-only lookups (`pgrep`,
 * `tasklist`, `command -v`, `Get-Process <name>` with no terminating stage)
 * and a denied word that is only an argument or text (`echo pkill`).
 *
 * The command word after `then`, `do`, `else`, `elif`, `if`, `while`, `until`,
 * `!`, `{` and `time` is seen: `command-resolve.cjs` skips them for every guard.
 * Launchers unwrapped here on top of the resolver's: `sudo`, `doas`, `setsid`,
 * `pkexec`, `ionice`, `stdbuf`, `busybox`, `su -c "<command>"`, `runuser`
 * (`-c "<command>"` or `-u <user> -- <command>`) and `flock` (`<file> -c
 * "<command>"` or `<file> <command>`).
 *
 * Known, accepted gaps of a static pass over one command line:
 *   - a command inside a script file;
 *   - launchers with a positional argument before the command (`chrt 10`,
 *     `taskset 0x1`), `unshare`, `nsenter`, `script -c`, `find -exec`, `watch`,
 *     `parallel`;
 *   - Bash command words the static pass does not reach: after a `case` pattern
 *     (`case x in x) pkill y;; esac`), a script fed on stdin (`echo "..." | sh`,
 *     `sh <<< "..."`), and a command word held in a variable (`K=pkill; $K y`);
 *   - PowerShell variables the pass does not follow: a `foreach` loop variable
 *     over a by-name `Get-Process` result (`foreach ($q in $procs) { Stop-Process
 *     -Id $q.Id }`);
 *   - a by-name lookup that is not `pgrep`/`pidof`/`Get-Process` (`ps | grep |
 *     awk | xargs kill`, `pgrep x | while read p; do kill $p; done`);
 *   - a PowerShell kill reached through .NET or CIM
 *     (`(Get-Process x) | % { $_.Kill() }`, `Invoke-CimMethod ... Terminate`);
 *   - `skill`/`snice`, which also select by name.
 *
 * Recursion: the Bash evaluator follows `sh -c`, `eval`, `$(...)`, backticks
 * and here-doc bodies, and `cmd /c`, `pwsh -c`, `bash -c` (the PowerShell
 * tokenizer reports those itself). At `MAX_RECURSION_DEPTH` it stops and
 * returns no verdict: `git-bans-guard.cjs` runs its own evaluator over the
 * same text first and already fails closed at that bound.
 */

'use strict';

let shellTokenize = null;
let commandResolve = null;
try {
  shellTokenize = require('./shell-tokenize.cjs');
  commandResolve = require('./command-resolve.cjs');
} catch {
  shellTokenize = null;
  commandResolve = null;
}

const FORMS = {
  TASKKILL_IM: 'taskkill /IM',
  TASKKILL_FI: 'taskkill /FI IMAGENAME',
  TASKKILL_FILTER: 'taskkill /FI without /PID',
  TSKILL: 'tskill <name>',
  PKILL: 'pkill',
  KILLALL: 'killall',
  STOP_PROCESS_NAME: 'Stop-Process -Name',
  GET_PROCESS_PIPE: 'Get-Process | Stop-Process (no PID)',
  WMIC: 'wmic process where name=',
  KILL_LOOKUP: 'kill with PIDs from pgrep/pidof',
};

/** The refusal (TOOL-HOOKS-31): the matched form, the right way, the reason; never the name from the command. */
function denyMessage(form) {
  return (
    '**Blocked: `' + form + '` terminates processes by name or image, not by PID.** Run the probe under a ' +
    'timeout, record the PID of the process you started, and terminate only that PID (`kill <pid>`, ' +
    '`taskkill /PID <pid>`, `Stop-Process -Id <pid>`). Termination by name kills every process of that ' +
    'name on the host, including the MCP servers of every role and the other sessions, with no sign in ' +
    'this session that you caused it.'
  );
}

// --- shared argument rules (Bash and PowerShell words are both already dequoted) ---------------

// `/IM`, `-IM`, and the MSYS-escaped `//IM`, any case.
const IM_FLAG_RE = /^(?:\/\/?|-)im$/i;
const FI_FLAG_RE = /^(?:\/\/?|-)fi$/i;
const IMAGENAME_FILTER_RE = /^\s*imagename\s+\S+/i;
// A filter glued into one word: `"/FI IMAGENAME eq x"`.
const FI_GLUED_RE = /^(?:\/\/?|-)fi\s+imagename\s+\S+/i;

const PID_FLAG_RE = /^(?:\/\/?|-)pid$/i;
const PID_FILTER_RE = /^\s*pid\s+\S+/i;

function checkTaskkill(args) {
  let hasPid = false;
  let otherFilter = false; // a /FI filter that is neither IMAGENAME nor PID
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (IM_FLAG_RE.test(a)) return FORMS.TASKKILL_IM;
    if (FI_GLUED_RE.test(a)) return FORMS.TASKKILL_FI;
    if (PID_FLAG_RE.test(a)) hasPid = true;
    if (FI_FLAG_RE.test(a) && i + 1 < args.length) {
      if (IMAGENAME_FILTER_RE.test(args[i + 1])) return FORMS.TASKKILL_FI;
      if (!PID_FILTER_RE.test(args[i + 1])) otherFilter = true;
    }
  }
  // A filter-only kill (`/FI "USERNAME eq ..."`) selects many processes without naming a PID.
  return otherFilter && !hasPid ? FORMS.TASKKILL_FILTER : null;
}

/** `tskill <name>` kills by process name; `tskill <pid>` (all digits) is a PID kill. */
function checkTskill(args) {
  const target = args.find((a) => !/^(?:\/\/?|-)/.test(a));
  return target !== undefined && !/^\d+$/.test(target) ? FORMS.TSKILL : null;
}

// A `where` clause that selects by name: `name='x'`, `name = 'x'`, `name like '%x%'`, `name<>'x'`.
const WMIC_NAME_CLAUSE_RE = /(?:^|[\s(])name\s*(?:=|!=|<>|like\b)/i;

function checkWmic(args) {
  const lower = args.map((a) => a.toLowerCase());
  const procIdx = lower.indexOf('process');
  if (procIdx === -1) return null;
  const whereIdx = lower.indexOf('where', procIdx + 1);
  if (whereIdx === -1) return null;
  // The verb ends the clause: `delete`, or `call terminate`.
  let verbIdx = -1;
  for (let i = whereIdx + 1; i < lower.length; i++) {
    if (lower[i] === 'delete' || (lower[i] === 'call' && lower[i + 1] === 'terminate')) {
      verbIdx = i;
      break;
    }
  }
  if (verbIdx === -1) return null;
  const clause = args.slice(whereIdx + 1, verbIdx).join(' ');
  return WMIC_NAME_CLAUSE_RE.test(clause) ? FORMS.WMIC : null;
}

// --- Bash ----------------------------------------------------------------------------------------

// Launchers `command-resolve.cjs` does not unwrap and that sit in front of a kill in practice,
// with the flags that take a separate value word. `busybox` takes the applet name as the command.
const EXTRA_WRAPPERS = {
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U']),
  doas: new Set(['-u', '-C']),
  setsid: new Set(),
  pkexec: new Set(['--user']),
  ionice: new Set(['-c', '-n', '-p', '-P', '-u', '-t']),
  stdbuf: new Set(['-i', '-o', '-e']),
  busybox: new Set(),
};

/** `commandResolve.resolveCommand` plus the launchers above, to a fixed point. */
function resolveFully(words) {
  let { command, args } = commandResolve.resolveCommand(words);
  for (let guard = 0; guard < 8 && command !== null; guard++) {
    const base = shellTokenize.commandBasename(command).toLowerCase();
    if (!Object.prototype.hasOwnProperty.call(EXTRA_WRAPPERS, base)) break;
    const rest = commandResolve.skipLeadingFlags(args, EXTRA_WRAPPERS[base]);
    if (rest.length === 0) return { command: null, args: [] };
    ({ command, args } = commandResolve.resolveCommand(rest));
  }
  return { command, args };
}

// pgrep/pkill options that select by parent, group, session or pidfile, and the options that take a value word.
const SCOPE_SHORT = new Set(['P', 'g', 's', 'F']);
const SCOPE_LONG = new Set(['--parent', '--pgroup', '--session', '--pidfile']);
const VALUE_SHORT = new Set(['P', 'g', 's', 'F', 'G', 'u', 'U', 't', 'T', 'd', 'O', 'r']);
const VALUE_LONG = new Set([
  '--parent', '--pgroup', '--session', '--pidfile', '--group', '--euid', '--uid', '--terminal', '--delimiter', '--signal',
  '--older', '--runstates', '--ns', '--nslist',
]);

/**
 * True when a `pgrep`/`pkill` call selects by parent PID, group, session or pidfile and carries no
 * pattern word: that is a PID-scoped selection, not a selection by name. A pattern next to such an
 * option still selects by name.
 */
function isPidScoped(args) {
  let scoped = false;
  let pattern = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') {
      pattern = pattern || i + 1 < args.length;
      break;
    }
    if (a.startsWith('--')) {
      const name = a.split('=')[0];
      if (SCOPE_LONG.has(name)) scoped = true;
      if (!a.includes('=') && VALUE_LONG.has(name)) i++;
      continue;
    }
    if (a.length > 1 && a.startsWith('-')) {
      // A cluster of short options (`-fP 5`, `-lP5`): walk the letters; a value-taking letter ends the
      // cluster and its value is the tail of the cluster or, when there is none, the next word.
      for (let j = 1; j < a.length; j++) {
        if (SCOPE_SHORT.has(a[j])) scoped = true;
        if (VALUE_SHORT.has(a[j])) {
          if (j === a.length - 1) i++;
          break;
        }
      }
      continue;
    }
    pattern = true;
  }
  return scoped && !pattern;
}

/** True for a `pgrep`/`pidof` call that looks processes up by name. */
function isNameLookup(base, args) {
  if (base === 'pidof') return true;
  return base === 'pgrep' && !isPidScoped(args);
}

/** True when `commandText` runs a by-name `pgrep`/`pidof` as a command word anywhere (segments, substitutions, `-c` strings). */
function textRunsLookup(commandText, depth) {
  if (depth > commandResolve.MAX_RECURSION_DEPTH) return false;
  const tokens = shellTokenize.tokenize(commandText);
  for (const segment of shellTokenize.groupSegments(tokens)) {
    const { command, args } = resolveFully(segment);
    if (command !== null && isNameLookup(shellTokenize.commandBasename(command).toLowerCase(), args)) return true;
  }
  for (const body of shellTokenize.collectSubstitutions(tokens)) {
    if (textRunsLookup(body, depth + 1)) return true;
  }
  return false;
}

/** True when one dequoted word contains a `$(...)`/backtick substitution that runs a by-name lookup. */
function wordHasLookupSubstitution(word) {
  if (word.indexOf('$(') === -1 && word.indexOf('`') === -1) return false;
  return shellTokenize.collectSubstitutions(shellTokenize.tokenize(word)).some((body) => textRunsLookup(body, 1));
}

/** The variable names a word references: `$P`, `${P}`. */
function referencedVars(word) {
  const names = [];
  const re = /\$(?:\{([A-Za-z_][A-Za-z0-9_]*)[^}]*\}|([A-Za-z_][A-Za-z0-9_]*))/g;
  let m;
  while ((m = re.exec(word)) !== null) names.push(m[1] || m[2]);
  return names;
}

/** Splits a token stream into segments that remember whether they are piped from an earlier segment. */
function segmentsWithPipes(tokens) {
  const segments = [];
  let current = [];
  let pipedFrom = false; // the segment about to start is the right side of a `|`
  let lastOpWasPipe = false;
  const flush = () => {
    if (current.length) segments.push({ words: current, piped: pipedFrom });
    current = [];
  };
  for (const t of tokens) {
    if (t.type !== 'op') {
      current.push(t.value);
      lastOpWasPipe = false;
      continue;
    }
    flush();
    if (t.value === '|') {
      pipedFrom = true;
      lastOpWasPipe = true;
    } else if (lastOpWasPipe && (t.value === '&' || t.value === '\n')) {
      // `|&`, and a newline after `|`, continue the same pipeline.
    } else {
      pipedFrom = false;
      lastOpWasPipe = false;
    }
  }
  flush();
  return segments;
}

function checkBashSegment(words, state, depth) {
  const { command, args } = resolveFully(words);

  // `NAME=$(pgrep x)` assignments (also `export NAME=...`) feed a later `kill $NAME`.
  for (const w of words) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(w);
    if (!m) continue;
    if (wordHasLookupSubstitution(m[2])) state.lookupVars.add(m[1]);
    else state.lookupVars.delete(m[1]);
  }
  if (command === null) return null;
  // Lower-cased: a Windows Bash session resolves `TASKKILL.EXE` like `taskkill`.
  const base = shellTokenize.commandBasename(command).toLowerCase();

  if (base === 'export' || base === 'declare' || base === 'local' || base === 'readonly') {
    for (const w of args) {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(w);
      if (!m) continue;
      if (wordHasLookupSubstitution(m[2])) state.lookupVars.add(m[1]);
      else state.lookupVars.delete(m[1]);
    }
    return null;
  }

  // `command -v pkill` only looks the program up. Only when `command` IS the command word: a
  // `command -v` appended to a kill (`pkill x command -v`) is just two arguments.
  const head = commandResolve.commandAndArgs(words);
  if (head.command !== null && shellTokenize.commandBasename(head.command) === 'command' && /^-[pvV]*[vV][pvV]*$/.test(head.args[0] || '')) return null;

  if (base === 'pkill') return isPidScoped(args) ? null : FORMS.PKILL;
  if (base === 'killall') return FORMS.KILLALL;
  if (base === 'tskill') return checkTskill(args);
  if (base === 'taskkill') return checkTaskkill(args);
  if (base === 'wmic') return checkWmic(args);

  if (base === 'kill') {
    if (state.pipelineHasLookup) return FORMS.KILL_LOOKUP;
    for (const a of args) {
      if (wordHasLookupSubstitution(a)) return FORMS.KILL_LOOKUP;
      if (referencedVars(a).some((n) => state.lookupVars.has(n))) return FORMS.KILL_LOOKUP;
    }
    return null;
  }

  // `cmd /c "taskkill ..."` from a Bash session: the rest of the line is a command line of its own.
  if (base === 'cmd') {
    const cIdx = args.findIndex((a) => /^(?:\/\/?|-)[ck]$/i.test(a));
    if (cIdx !== -1 && cIdx + 1 < args.length && depth < commandResolve.MAX_RECURSION_DEPTH) {
      return evaluateBashText(args.slice(cIdx + 1).join(' '), depth + 1);
    }
    return null;
  }

  // `pwsh -c "Stop-Process -Name x"` from a Bash session. An unreadable PowerShell string allows (the Bash direction).
  if (base === 'pwsh' || base === 'powershell') {
    const cIdx = args.findIndex((a) => /^-c(?:ommand)?$/i.test(a));
    if (cIdx !== -1 && cIdx + 1 < args.length) {
      let psGuard = null;
      try {
        psGuard = require('./powershell-guard.cjs');
      } catch {
        return null;
      }
      const analysis = psGuard.analyse(args.slice(cIdx + 1).join(' '));
      if (analysis.ok) return evaluatePowerShell(analysis.commands, analysis.nested, analysis.assignments);
    }
    return null;
  }

  // `su [user] -c "cmd"`, `runuser [user] -c "cmd"` and `flock <file> -c "cmd"`: the string after `-c` is a command line.
  if (base === 'su' || base === 'runuser' || base === 'flock') {
    if (depth >= commandResolve.MAX_RECURSION_DEPTH) return null;
    const cIdx = args.findIndex((a) => a === '-c' || a === '--command');
    if (cIdx !== -1) return cIdx + 1 < args.length ? evaluateBashText(args[cIdx + 1], depth + 1) : null;
    // No -c: the words after the options (and, for flock, the lock file) are the command.
    if (base === 'su') return null;
    let rest = commandResolve.skipLeadingFlags(args, base === 'runuser' ? new Set(['-u', '-g', '-G']) : new Set(['-w', '-E', '--timeout', '--conflict-exit-code']));
    if (base === 'flock') rest = rest.slice(1);
    return rest.length > 0 ? evaluateBashText(rest.join(' '), depth + 1) : null;
  }

  if (commandResolve.SHELL_WRAPPERS.has(base)) {
    const cIdx = commandResolve.findShellDashC(args);
    if (cIdx !== -1 && cIdx + 1 < args.length && depth < commandResolve.MAX_RECURSION_DEPTH) {
      return evaluateBashText(args[cIdx + 1], depth + 1);
    }
  }
  if (commandResolve.EVAL_WRAPPERS.has(base)) {
    const evalString = commandResolve.evalOperandString(args);
    if (evalString !== null && depth < commandResolve.MAX_RECURSION_DEPTH) return evaluateBashText(evalString, depth + 1);
  }
  return null;
}

function evaluateBashText(commandText, depth) {
  const tokens = shellTokenize.tokenize(commandText);
  const state = { lookupVars: new Set(), pipelineHasLookup: false };
  for (const segment of segmentsWithPipes(tokens)) {
    // A pipeline's earlier members stay visible only while the chain of `|` continues.
    if (!segment.piped) state.pipelineHasLookup = false;
    const verdict = checkBashSegment(segment.words, state, depth);
    if (verdict !== null) return verdict;
    const { command, args } = resolveFully(segment.words);
    if (command !== null && isNameLookup(shellTokenize.commandBasename(command).toLowerCase(), args)) state.pipelineHasLookup = true;
  }
  if (depth >= commandResolve.MAX_RECURSION_DEPTH) return null;
  for (const body of shellTokenize.collectSubstitutions(tokens)) {
    const verdict = evaluateBashText(body, depth + 1);
    if (verdict !== null) return verdict;
  }
  for (const heredoc of shellTokenize.collectHeredocs(tokens)) {
    // Only a here-doc that a shell reads is a script. Text fed to `cat` (a commit message, a
    // note quoting `taskkill /IM`) is not a command and must stay allowed.
    const { command } = resolveFully(heredoc.precedingWords);
    if (command === null || !commandResolve.SHELL_WRAPPERS.has(shellTokenize.commandBasename(command))) continue;
    const verdict = evaluateBashText(heredoc.body, depth + 1);
    if (verdict !== null) return verdict;
  }
  return null;
}

/** Returns the matched form for a Bash command line, or `null`. Never throws; a missing tokenizer allows. */
function evaluateBash(text) {
  if (!shellTokenize || !commandResolve) return null;
  try {
    return evaluateBashText(text, 0);
  } catch {
    return null;
  }
}

// --- PowerShell ------------------------------------------------------------------------------------

const STOP_PROCESS_BASES = new Set(['stop-process', 'spps', 'kill']);
const GET_PROCESS_BASES = new Set(['get-process', 'gps', 'ps']);
// `-N`..`-Name` (the only `Stop-Process` parameter starting with N) and its alias `-ProcessName`, whose
// shortest unambiguous prefix is `-Pr` (`-Pa` is `-PassThru`, `-Pi` is `-PipelineVariable`), each with an
// optional `:value`.
const PS_NAME_PARAM_RE = /^-(?:n(?:a(?:m(?:e)?)?)?|pr(?:o(?:c(?:e(?:s(?:s(?:n(?:a(?:m(?:e)?)?)?)?)?)?)?)?)?)(?::.*)?$/i;
const PS_ID_PARAM_RE = /^-id(?::.*)?$/i;
const PS_INPUT_OBJECT_PARAM_RE = /^-inputo(?:b(?:j(?:e(?:c(?:t)?)?)?)?)?(?::.*)?$/i;
// A subexpression that runs a name lookup: `(Get-Process x).Id`, `$(gps x).Id`, `(pgrep x)`.
const PS_LOOKUP_SUBEXPRESSION_RE = /\(\s*(?:get-process|gps|ps|pgrep|pidof)\b/i;
// The pipeline variable of a script block: with a by-name `Get-Process` feeding it, `$_.Id` is a looked-up PID.
const PS_PIPELINE_VARIABLE_RE = /\$(?:_|psitem)\b/i;
// The right side of `$x = Get-Process ...` / `$x = (Get-Process ...)`.
const PS_LOOKUP_VALUE_RE = /^[@$]?\(?\s*(?:get-process|gps|ps)\b/i;
// A positional PID: a number, a variable, a parenthesised or splatted expression.
const PS_POSITIONAL_TARGET_RE = /^(?:\d+|[$(@].*)$/;

function hasParam(args, re) {
  return args.some((a) => re.test(a));
}

/**
 * `commands` is `analysis.commands` of the PowerShell tokenizer, in source order; `nested` its
 * `bash -c` strings (evaluated with the Bash rules).
 */
function evaluatePowerShell(commands, nested, assignments) {
  // Some Get-Process in this call has no -Id, so it selects by name or selects everything. Order does not
  // matter: the tokenizer reports the commands inside a script block before the statement that holds it.
  const lookupWithoutId = commands.some((c) => GET_PROCESS_BASES.has(c.base) && !hasParam(c.args || [], PS_ID_PARAM_RE));
  // Variables assigned from a by-name Get-Process in this call: `Stop-Process -Id $p.Id` then kills by name.
  const lookupVars = new Set();
  if (lookupWithoutId) {
    for (const a of assignments || []) {
      if (a.dynamic && PS_LOOKUP_VALUE_RE.test(String(a.value))) lookupVars.add(String(a.name).toLowerCase());
    }
  }
  const referencesLookupVar = (arg) => {
    const re = /\$(?:\{([^}]+)\}|([A-Za-z_][A-Za-z0-9_]*))/g;
    let m;
    while ((m = re.exec(arg)) !== null) if (lookupVars.has((m[1] || m[2]).toLowerCase())) return true;
    return false;
  };
  for (const cmd of commands) {
    const base = cmd.base;
    const args = cmd.args || [];
    if (base === 'taskkill') {
      const verdict = checkTaskkill(args);
      if (verdict !== null) return verdict;
    } else if (base === 'pkill') {
      if (!isPidScoped(args)) return FORMS.PKILL;
    } else if (base === 'killall') {
      return FORMS.KILLALL;
    } else if (base === 'tskill') {
      const verdict = checkTskill(args);
      if (verdict !== null) return verdict;
    } else if (base === 'wmic') {
      const verdict = checkWmic(args);
      if (verdict !== null) return verdict;
    } else if (STOP_PROCESS_BASES.has(base)) {
      if (hasParam(args, PS_NAME_PARAM_RE)) return FORMS.STOP_PROCESS_NAME;
      if (args.some((a) => PS_LOOKUP_SUBEXPRESSION_RE.test(a))) return FORMS.GET_PROCESS_PIPE;
      if (lookupWithoutId && args.some((a) => PS_PIPELINE_VARIABLE_RE.test(a) || referencesLookupVar(a))) return FORMS.GET_PROCESS_PIPE;
      const explicitTarget =
        hasParam(args, PS_ID_PARAM_RE) || hasParam(args, PS_INPUT_OBJECT_PARAM_RE) || args.some((a) => PS_POSITIONAL_TARGET_RE.test(a));
      if (!explicitTarget && lookupWithoutId) return FORMS.GET_PROCESS_PIPE;
    }
  }
  for (const n of nested || []) {
    const verdict = evaluateBash(n.command);
    if (verdict !== null) return verdict;
  }
  return null;
}

module.exports = { FORMS, denyMessage, evaluateBash, evaluatePowerShell };

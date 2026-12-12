#!/usr/bin/env node
// VENDORED from agent-core@v2.56.0 — do not edit here; open a task in agent-core
/*
 * after-command-hints — the ONE shared after-command hint hook (Task #698).
 * A PostToolUse / PostToolUseFailure hook that, after a tool call, looks the
 * finished call up in a TABLE of hint rows and, for every row that matches,
 * hands the agent that row's hint text as `additionalContext` (the channel
 * measured on #679 to reach a dispatched role after the command). A call no
 * row matches produces NO output at all — silent, exit 0.
 *
 * ADDING A PATTERN = ADDING ONE ROW to `HINTS` below: `{ id, tools, on,
 * match, hint }`. Nothing else changes — no new hook file, no new
 * `settings.json`/`bootstrap.sh` entry, no new process. That is the design
 * anchor: later hints (Tasks #699, #700) extend this table instead of adding
 * hook processes of their own.
 *   - `id`    a short unique name (shown nowhere to the agent; for tests).
 *   - `tools` the tool names the row applies to (`Bash` and/or `PowerShell`;
 *             both carry the command text in `tool_input.command`).
 *   - `on`    `'failure'` (the call failed), `'success'`, or `'any'`.
 *   - `match` `(ctx) => boolean`, with `ctx` = `{ toolName, input, command,
 *             output, failed, gitSubcommands }` — `command` is the Bash
 *             command text (`''` for another tool), `output` every output /
 *             error string of the call joined by newlines, `gitSubcommands`
 *             the git subcommand words the command resolves to (`['commit']`,
 *             `['push']`, ...; shell wrappers, `env`, `sh -c`, `&&` chains
 *             and substitutions resolved through the same tokenizer every
 *             sibling hook uses).
 *   - `hint`  the text handed to the agent. Several matching rows are joined
 *             by a blank line, in table order.
 *
 * WHY A HINT AND NOT A DENY. The push refusal (`push-credential-guard.cjs`)
 * stops a command BEFORE it runs, from what the command line says. The
 * failures below are only visible AFTER it ran — an "Access denied" the
 * server answered, a commit a hook rejected — so there is nothing to
 * pre-empt; the most a hook can do is tell the agent the likely cause while
 * it is still looking at the failure. A hint changes nothing about the
 * outcome, which is why this hook can never fail a call.
 *
 * FAILURE DETECTION. A failed Bash call reaches a hook one of two ways,
 * depending on the harness version, so this hook is wired on BOTH events and
 * reads whichever arrived: `PostToolUseFailure` is a failure by definition; a
 * `PostToolUse` payload counts as failed only when its own response carries
 * a non-zero exit code (`exit_code`/`exitCode`/`returncode` on the response
 * object, or a leading `Exit code N` in an `error` string). A payload with
 * no exit information at all counts as a SUCCESS — silence is the safe
 * default for a hook that must never nag a working command.
 *
 * GIT-ACTION HINTS (Task #699) are three more rows of the same table:
 *   - after a SUCCESSFUL commit: "commit means commit and push";
 *   - after a successful `git checkout` / `git switch`: work only on your own
 *     Task's branch;
 *   - after ANY git command (success or failure) run in a LINKED worktree
 *     whose current branch is a harness placeholder (`worktree-agent-*`):
 *     the placeholder recipe. `ctx.placeholder` is `{ gitDir }` for such a
 *     worktree, else null — read once per call, only when the command ran
 *     git, from the payload's `cwd` via one `git rev-parse` bounded to 3 s.
 *     This row fires AT MOST ONCE per worktree per session: a marker file in
 *     the OS temp dir, keyed by sha1(session_id + the worktree's git dir),
 *     records that it fired. A payload with no `session_id` cannot be
 *     deduplicated, so there the hint fires on every git command (still never
 *     anywhere else); an unwritable marker likewise just means it may repeat.
 *
 * SHELL-TRAP HINTS (Task #700) are four more rows, matched on the COMMAND TEXT
 * alone (success or failure alike: each trap "succeeds" while corrupting
 * data, so the hint arrives after the damage is done and says what likely
 * went wrong and how to redo it). Patterns are deliberately narrow; each
 * one's known false positives:
 *   - ps-out-file-utf8-bom: `Out-File ... -Encoding utf8` / `utf-8` on one
 *     command line (`utf8NoBOM`/`utf8BOM`/other encodings stay silent). FALSE
 *     POSITIVES: PowerShell 7+, where plain `utf8` is BOM-less; a target that
 *     tolerates a BOM (plain text, not JSON); the same words inside quoted
 *     text or an `echo`.
 *   - curl-pipe-python-stdin: `curl ... | python ... sys.stdin` (the
 *     `json.load(sys.stdin)` shape). Silent when the command itself forces
 *     UTF-8 (`PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`, `-X utf8`). FALSE
 *     POSITIVES: a pure-ASCII payload, where the codepage cannot matter; a
 *     `python` that already runs in UTF-8 mode through the environment rather
 *     than the command line. A script FILE reading stdin (no `sys.stdin` in
 *     the command text) is not detected.
 *   - python-c-backtick (Bash only — in PowerShell a backtick is the escape
 *     character): `python -c "..."` with an UNESCAPED backtick inside the
 *     double quotes, which a POSIX shell treats as command substitution.
 *     FALSE POSITIVE: a backtick-substitution the author really meant.
 *   - mojibake-roundtrip: `.encode('<cp1251|cp1252|latin-1|cp866...>')
 *     .decode('utf-8')` in one command. Silent when the same command also
 *     has `except` or `splitlines` (the line-by-line repair shape). FALSE
 *     POSITIVES: a repair that is already per-line but written without
 *     either word; a deliberate single-token conversion.
 *
 * Fails OPEN on everything: unparsable stdin, a missing tokenizer module, an
 * exception in any row's own `match` (that row is skipped, the others still
 * run). It never denies, never blocks, never exits non-zero.
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const childProcess = require('child_process');

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

let commandResolve;
try {
  commandResolve = require('./command-resolve.cjs');
} catch {
  commandResolve = null;
}

/**
 * Git global options that take a SEPARATE value token — skipped together with
 * it when looking for the subcommand word; any other `-`-prefixed token is a
 * single-token flag and skipped alone (the same best-effort reading
 * `push-credential-guard.cjs` and `git-bans-guard.cjs` already accept).
 */
const GIT_GLOBAL_OPTS_WITH_VALUE = new Set(['-C', '-c', '--work-tree', '--git-dir']);

function gitSubcommandOf(gitArgs) {
  let i = 0;
  while (i < gitArgs.length) {
    const t = gitArgs[i];
    if (GIT_GLOBAL_OPTS_WITH_VALUE.has(t)) {
      i += 2;
      continue;
    }
    if (t.startsWith('-')) {
      i += 1;
      continue;
    }
    return t;
  }
  return null;
}

/** Collects the git subcommand words one command string resolves to. */
function collectGitSubcommands(commandText, depth, out) {
  const tokens = shellTokenize.tokenize(commandText);
  for (const segment of shellTokenize.groupSegments(tokens)) {
    const { command, args } = commandResolve.resolveCommand(segment);
    if (command === null) continue;
    const base = shellTokenize.commandBasename(command);
    if (base === 'git') {
      const sub = gitSubcommandOf(args);
      if (sub !== null) out.push(sub);
    }
    if (depth >= commandResolve.MAX_RECURSION_DEPTH) continue;
    if (commandResolve.SHELL_WRAPPERS.has(base)) {
      const cIdx = commandResolve.findShellDashC(args);
      if (cIdx !== -1 && cIdx + 1 < args.length) collectGitSubcommands(args[cIdx + 1], depth + 1, out);
    }
    if (commandResolve.EVAL_WRAPPERS.has(base)) {
      const evalString = commandResolve.evalOperandString(args);
      if (evalString !== null) collectGitSubcommands(evalString, depth + 1, out);
    }
  }
  if (depth >= commandResolve.MAX_RECURSION_DEPTH) return;
  for (const body of shellTokenize.collectSubstitutions(tokens)) collectGitSubcommands(body, depth + 1, out);
  for (const heredoc of shellTokenize.collectHeredocs(tokens)) collectGitSubcommands(heredoc.body, depth + 1, out);
}

/** True when the call ran `git <sub>` for any of `subs`. */
function ranGit(ctx, ...subs) {
  return ctx.gitSubcommands.some((s) => subs.includes(s));
}

/**
 * `{ gitDir }` when `cwd` is inside a linked worktree whose current branch is
 * a harness placeholder (`worktree-agent-*`), else null. Any failure -> null.
 */
function detectPlaceholderWorktree(cwd) {
  if (typeof cwd !== 'string' || cwd === '') return null;
  try {
    const res = childProcess.spawnSync(
      'git',
      ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--abbrev-ref', 'HEAD'],
      { encoding: 'utf8', timeout: 3000, windowsHide: true },
    );
    if (res.status !== 0 || typeof res.stdout !== 'string') return null;
    const [gitDir, commonDir, branch] = res.stdout.split(/\r?\n/);
    if (!gitDir || !commonDir || !branch) return null;
    if (path.resolve(gitDir) === path.resolve(commonDir)) return null; // main checkout, not linked
    if (!/^worktree-agent-/.test(branch)) return null;
    return { gitDir: path.resolve(gitDir) };
  } catch {
    return null;
  }
}

/** True the FIRST time `key` is seen this session (records it); see header. */
function firstTimeSeen(sessionId, key) {
  if (typeof sessionId !== 'string' || sessionId === '') return true;
  try {
    const name = 'after-command-hints-' + crypto.createHash('sha1').update(sessionId + '\0' + key).digest('hex');
    const marker = path.join(os.tmpdir(), name);
    // `wx` fails with EEXIST when the marker is already there, so the check
    // and the write are ONE atomic step and two concurrent calls cannot both
    // see "first".
    fs.writeFileSync(marker, '', { flag: 'wx' });
    return true;
  } catch (e) {
    return !(e && e.code === 'EEXIST');
  }
}

// ---------------------------------------------------------------------------
// THE TABLE. One row per hint — see the header for the row shape.
// ---------------------------------------------------------------------------
const HINTS = [
  {
    // A server-side "Access denied" on a push reads exactly like a bad or
    // expired token, and every natural next move (re-check the token, re-read
    // the PAT file, suspect the role's permissions) costs time and changes
    // nothing — so name the two real causes while the agent is looking.
    id: 'git-push-access-denied',
    tools: ['Bash'],
    on: 'failure',
    match: (ctx) => ranGit(ctx, 'push') && /Access denied|Authentication failed|could not read (Username|Password)/i.test(ctx.output),
    hint:
      'A failed `git push` that says "Access denied" is almost never a bad or expired token — do not re-check ' +
      'the token, re-read the PAT file or suspect the role\'s permissions. Two causes, both about the ' +
      'credential never reaching the request: (1) the push did not go to a provisioned role remote ' +
      '(`git push <role> HEAD:<branch>`; a push to `origin` or to any remote without the role\'s credential ' +
      'section lets a pre-existing credential helper, Git Credential Manager on Git-for-Windows being ' +
      'the common one, answer with its own stored credential); (2) the role remote\'s credential ' +
      'routing in the repository config is missing or stale, or the role has no PAT file in the secrets ' +
      'directory. Never add `-c`, a token or a path to the push. Run ' +
      '`git remote -v` to see which remote the push used; a missing remote or section is fixed by ' +
      '`sh .claude/tooling/provision-push-remotes.sh`, run once per clone from the main checkout by ' +
      'the Architect or a human (a dispatched role escalates to the Architect).',
  },
  {
    // The user's standing rule for a failed commit or push: stop and report,
    // never route around the gate that refused it.
    id: 'git-commit-push-failed',
    tools: ['Bash'],
    on: 'failure',
    match: (ctx) => ranGit(ctx, 'commit', 'push'),
    hint:
      'If the failed command was a `git commit` or `git push`: STOP and report the failure. Never bypass a hook ' +
      '(`--no-verify`) and never force-push without the user\'s explicit permission.',
  },
  {
    // The standing rule is "commit" == "commit and push": a branch that never
    // left one machine is a lost-work risk and invisible to the orchestrator.
    id: 'git-commit-then-push',
    tools: ['Bash'],
    on: 'success',
    match: (ctx) => ranGit(ctx, 'commit'),
    hint: 'Commit means commit and push: push this commit now (`git push <role> HEAD:<branch>` to your role remote; add `-o ci.skip` only when your prompt says "intermediate push"), never batch.',
  },
  {
    id: 'git-switch-own-branch',
    tools: ['Bash'],
    on: 'success',
    match: (ctx) => ranGit(ctx, 'checkout', 'switch'),
    hint: 'Work only on your own Task\'s branch: never the default branch and never another Task\'s branch.',
  },
  {
    // A worktree add refuses a branch held by another worktree, so a harness
    // hands a re-dispatched role a placeholder branch instead.
    id: 'git-placeholder-worktree',
    tools: ['Bash'],
    on: 'any',
    match: (ctx) => ctx.placeholder !== null && ctx.firstInWorktree(), // placeholder is null unless the call ran git
    hint:
      'This linked worktree is on a harness placeholder branch (`worktree-agent-*`), not your Task branch; the ' +
      'Task branch is held by another worktree, so checking it out here is refused. Recipe: `git fetch origin`, ' +
      '`git checkout -b <local-name> origin/<task-branch>`, confirm `git rev-parse HEAD` equals ' +
      '`git rev-parse origin/<task-branch>`, commit there, push with `git push <role> HEAD:<task-branch>` (your role remote). ' +
      'Never act on another worktree.',
  },
  {
    id: 'ps-out-file-utf8-bom',
    tools: ['Bash', 'PowerShell'],
    on: 'any',
    match: (ctx) => /\bOut-File\b[^\r\n;|]*?-Encoding[\s:]+['"]?utf-?8['"]?(?![\w-])/i.test(ctx.command),
    hint:
      'PowerShell `Out-File -Encoding utf8` writes a UTF-8 BOM, which breaks JSON parsing of the file. If the ' +
      'file is JSON (or anything a BOM-intolerant parser reads), rewrite it without the BOM using an explicit ' +
      'no-BOM encoding API, e.g. `[System.IO.File]::WriteAllText($path, $text, (New-Object ' +
      'System.Text.UTF8Encoding($false)))`, and verify the first bytes are not EF BB BF.',
  },
  {
    id: 'curl-pipe-python-stdin',
    tools: ['Bash', 'PowerShell'],
    on: 'any',
    match: (ctx) =>
      /\bcurl\b[^|\r\n]*\|\s*(?:\w+=\S*\s+)*(?:\S*[\\/])?python[0-9.]*(?:\.exe)?(?![\w-])[\s\S]*\bsys\.stdin\b/i.test(ctx.command) &&
      !/PYTHONUTF8\s*=\s*1|PYTHONIOENCODING\s*=\s*utf-?8|\s-X\s+utf8\b/i.test(ctx.command),
    hint:
      '`curl ... | python ... sys.stdin` on Windows decodes the piped bytes with the locale codepage (commonly ' +
      'cp1251), which silently mangles non-ASCII text and can make a clean value read back as corrupt, or the ' +
      'reverse. If the data had non-ASCII text, redo it as ONE script run with `PYTHONUTF8=1`, using `urllib` ' +
      'with explicit UTF-8 encode/decode and UTF-8 file opens (no shell pipe between curl and python), and ' +
      'verify by reading the written content back.',
  },
  {
    id: 'python-c-backtick',
    tools: ['Bash'],
    on: 'any',
    match: (ctx) => /\bpython[0-9.]*(?:\.exe)?\s+(?:-\S+\s+)*-c\s+"(?:[^"\\`]|\\[\s\S])*`/i.test(ctx.command),
    hint:
      'A `python -c "..."` in double quotes in a POSIX shell lets the shell evaluate backticks as command ' +
      'substitution: text such as Markdown code spans inside the script is silently eaten while the command ' +
      'still reports success. If the script contained backticks, write it to a file and run that file ' +
      'instead of inlining it, then check the result for lost text.',
  },
  {
    id: 'mojibake-roundtrip',
    tools: ['Bash', 'PowerShell'],
    on: 'any',
    match: (ctx) =>
      // `\\*` before each quote: inside a `python -c "..."` the quotes arrive
      // backslash-escaped (`.encode(\"cp1251\")`).
      /\.encode\(\s*\\*['"](?:cp125[0-9]|windows-125[0-9]|cp866|latin-?1|iso-8859-1)\\*['"][^)]*\)\s*\.decode\(\s*\\*['"]utf-?8\\*['"]/i.test(
        ctx.command,
      ) && !/\bexcept\b|\bsplitlines\b/.test(ctx.command),
    hint:
      'An encoding round-trip such as `.encode(\'cp1251\').decode(\'utf-8\')` repairs mojibake only for text that ' +
      'is wholly mojibake: applied to a whole string that is partly clean (a genuine em-dash or other UTF-8-only ' +
      'character) it corrupts the clean part. Repair line by line, with a try/except fallback that leaves ' +
      'already-clean lines untouched, and compare against the original afterwards.',
  },
];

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
      ruleHitJournal.record({ source: 'after-command-hints', rule: 'after-command-hints:' + rule, kind: 'hint', payload });
    }
  } catch {
    // never let journaling affect the output
  }
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

/** Every string value reachable in `value` (bounded depth), joined by newlines. */
function collectStrings(value, depth, out) {
  if (typeof value === 'string') {
    out.push(value);
  } else if (depth < 3 && value !== null && typeof value === 'object') {
    for (const k of Object.keys(value)) collectStrings(value[k], depth + 1, out);
  }
}

/** See header, "FAILURE DETECTION". */
function didFail(payload) {
  if (payload.hook_event_name === 'PostToolUseFailure') return true;
  const response = payload.tool_response;
  if (response !== null && typeof response === 'object') {
    for (const k of ['exit_code', 'exitCode', 'returncode', 'return_code']) {
      if (typeof response[k] === 'number') return response[k] !== 0;
    }
  }
  if (typeof payload.error === 'string') {
    const m = /^\s*Exit code (\d+)/.exec(payload.error);
    if (m) return Number(m[1]) !== 0;
  }
  return false;
}

function main() {
  let payload;
  try {
    payload = JSON.parse(readStdin());
  } catch {
    return;
  }
  if (payload === null || typeof payload !== 'object') return;

  const toolName = payload.tool_name;
  const input = payload.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {};
  const command = typeof input.command === 'string' ? input.command : '';

  const strings = [];
  collectStrings(payload.tool_response, 0, strings);
  collectStrings(payload.error, 0, strings);

  const failed = didFail(payload);
  const gitSubcommands = [];
  if (toolName === 'Bash' && command !== '' && shellTokenize && commandResolve) {
    try {
      collectGitSubcommands(command, 0, gitSubcommands);
    } catch {
      // A command this tokenizer cannot read simply resolves to no git
      // subcommand — every git-keyed row stays silent.
    }
  }
  const placeholder = gitSubcommands.length > 0 ? detectPlaceholderWorktree(payload.cwd) : null;
  const ctx = {
    toolName,
    input,
    command,
    output: strings.join('\n'),
    failed,
    gitSubcommands,
    placeholder,
    firstInWorktree: () => placeholder !== null && firstTimeSeen(payload.session_id, placeholder.gitDir),
  };

  const hints = [];
  for (const row of HINTS) {
    if (!row.tools.includes(toolName)) continue;
    if (row.on === 'failure' && !failed) continue;
    if (row.on === 'success' && failed) continue;
    let matched = false;
    try {
      matched = row.match(ctx) === true;
    } catch {
      matched = false; // a broken row never silences the others
    }
    if (matched) {
      hints.push(row.hint);
      recordRuleHit(row.id, payload);
    }
  }
  if (hints.length === 0) return;

  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: typeof payload.hook_event_name === 'string' ? payload.hook_event_name : 'PostToolUse',
        additionalContext: hints.join('\n\n'),
      },
    }),
  );
}

try {
  main();
} catch {
  // Fail open: a broken hint hook must never disturb a tool call.
}
process.exit(0);

// VENDORED from agent-core@v2.55.0 — do not edit here; open a task in agent-core
/*
 * command-resolve — the shared "what command does this segment actually
 * run" resolver: unwraps `NAME=value` assignment prefixes, `env` (including
 * a chain of more than one, e.g. `env env ...`), a bare `(...)` subshell
 * wrapping a whole simple command, and the small, explicitly-named set of
 * process-launcher wrappers (`nice`, `nohup`, `command`, `xargs`,
 * `timeout`) — plus `findShellDashC()`, which locates a shell wrapper's own
 * `-c`-shaped flag so a CALLER can recurse into its inner string. This used
 * to be `tooling/hooks/gitlab-fence.cjs`'s own private `resolveCommand()` /
 * `skipLeadingFlags()` / `PROCESS_WRAPPER_RESOLVERS` (#259 rework r2, r3) —
 * extracted here at #276 rework r1, when the identical resolution turned
 * out to be needed by a SECOND hook, `tooling/hooks/commit-message-guard.cjs`,
 * and a rework-round Reviewer pass measured that hook re-deriving it by
 * hand instead of reusing it (`env`, `sh -c`, `timeout`, `xargs`, a nested
 * `env env`, and a bare `(...)` subshell all reached a wrapped `git commit`
 * unimpeded, none of them named in that hook's own "does not catch" list).
 *
 * WHY EXTRACTION, NOT A SECOND COPY — the same "one table, one file"
 * discipline this project already applies to its shared tokenizer
 * (`shell-tokenize.cjs`, #204) and its shared host-discovery
 * (`gitlab-host-discovery.cjs`, #275, extracted once `bootstrap.sh`'s own
 * arming check and `gitlab-fence.cjs` itself both needed the identical
 * function), applied here for the identical reason: `gitlab-fence.cjs` and
 * `commit-message-guard.cjs` both need to agree on what command a wrapper
 * ultimately runs, and a wrapper one of them learns to see through while
 * the other does not is a bug by construction, not a stylistic
 * inconsistency — the whole point of `resolveCommand()` is that its answer
 * is the SAME regardless of which hook is asking.
 *
 * **Apparent inconsistency, and why it does not apply here:** #273 deliberately
 * DUPLICATED `SECRETS_PATH_RE` (`gitlab-fence.cjs`'s own copy and
 * `gitlab-secrets-file-fence.cjs`'s own copy) rather than sharing it, on the
 * reasoning that there was no second consumer that needed to AGREE with the
 * first — each hook matches the same literal substring against a
 * differently-shaped input (a command/argument token vs. a file-tool path
 * field), and a shared module would have become a single point that could
 * fail open for both if it broke. That reasoning does not transfer here:
 * `gitlab-fence.cjs` and `commit-message-guard.cjs` do not merely happen to
 * both care about wrappers — they must produce the IDENTICAL resolved
 * command for the IDENTICAL input, because the property either hook is
 * enforcing ("no wrapper hides the real command from this check") is
 * exactly the property that breaks if the two disagree. Two independently
 * maintained copies of `PROCESS_WRAPPER_RESOLVERS` are also exactly the
 * defect class `closing-keywords.cjs`'s own header already warns against
 * for the keyword list itself (#255) — a second, hand-written copy that can
 * silently drift from the first, discovered only empirically, the way this
 * one was.
 *
 * A LIBRARY, not a hook. No dependencies beyond `./shell-tokenize.cjs`, no
 * I/O, Node built-ins only. Never wired into `settings.json` directly and
 * never reads stdin itself — both callers still own their own `main()`,
 * their own stdin read, and their own fail-open `try { main() } catch {
 * allow() }` wrapper; a failure to `require()` this module is handled by
 * each caller exactly like a failure to `require()` `shell-tokenize.cjs`
 * already is (fail open — see either caller's own header).
 *
 * `resolveCommand(tokens)` — given one already-tokenized segment (a
 * `groupSegments()` entry, or a `find -exec` clause's own tokens), returns
 * `{ command, args }`: `command` is the token actually run once every
 * `NAME=value` prefix, bare-subshell paren pair, `env` layer and known
 * process-wrapper has been unwound (or `null` when nothing runnable is left
 * — e.g. a bare `env` with nothing after it); `args` is everything that
 * command itself will see. Loops (rather than a single pass) so a CHAIN
 * (`env`, then a process wrapper, then another `env`, ...) still terminates
 * on the real target; each iteration strictly shrinks the args list (every
 * resolver here returns a strict suffix of its own input), so this always
 * terminates.
 *
 * `stripBareSubshellParens(tokens)` — the one genuinely NEW capability
 * added at extraction time, not merely moved: a literal `(` glued onto (or
 * standing as) the segment's first token, and a literal `)` glued onto (or
 * standing as) its last token, are stripped before anything else runs, so
 * `(git commit -m "Fixes #1")` resolves exactly like the unwrapped form
 * would. `shell-tokenize.cjs` does not treat `(`/`)` as operators — they
 * fall through its generic "append to the current word" case like any other
 * ordinary character — so a whole segment wrapped in a BARE subshell used
 * to arrive here with `(` glued onto its first token's front and `)` glued
 * onto its last token's end, both surviving as literal characters in
 * whatever command/value they happened to land on. This is deliberately
 * narrow, a single level, applied ONCE per segment, not a general subshell
 * grammar: a compound subshell body (`(cd /tmp && git commit ...)`) needs
 * no special handling at all here, because `shell-tokenize.cjs` already
 * splits it into separate segments at the `&&` boundary regardless of the
 * parens, and only the FIRST of those segments carries the leading `(` —
 * every later segment in the same subshell already starts at its own real
 * command word. A doubled/nested paren (`((git commit ...))`) is handled
 * for free by the same regex (`^\(+`/`\)+$`, not `^\(`/`\)$`), not because
 * nested-subshell semantics were specifically considered. What this does
 * NOT attempt: a paren appearing anywhere other than glued to the segment's
 * first/last token (e.g. inside a later argument, or unbalanced across
 * several segments) is left as ordinary literal text, exactly as before —
 * the same conservative, "still a heuristic, not a shell parser" posture
 * every function in this file and in `shell-tokenize.cjs` already keeps.
 *
 * `findShellDashC(args)` — locates a shell wrapper's (`sh`/`bash`/`zsh`/
 * `ksh`/`dash`) own `-c`-shaped LEADING flag (`-c` itself, or a combined
 * short-flag cluster containing `c`, e.g. `-lc`/`-ic`), stopping at the
 * first non-flag token (a positional there means a script FILE, not a `-c`
 * command string, per real shell option-parsing). Returns `-1` when no such
 * flag is found among the leading flags. The CALLER decides what to do with
 * the string that follows it (typically: re-tokenize it with
 * `shellTokenize.tokenize()`/`groupSegments()` and recurse, bounded by
 * `MAX_RECURSION_DEPTH`) — this module does not itself recurse into command
 * STRINGS, only resolve already-tokenized segments, so it stays usable by a
 * caller whose own recursion shape differs (`gitlab-fence.cjs` recurses
 * across every check it makes per segment; `commit-message-guard.cjs`
 * recurses only to keep looking for a `git commit`).
 *
 * `MAX_RECURSION_DEPTH` — the single shared bound EVERY consumer of this
 * module applies to its own nested-content recursion (`-c`/`eval` strings,
 * `find -exec` clauses, `$(...)`/backtick substitution bodies, here-doc
 * bodies): previously two independently-typed `= 6` constants that happened
 * to agree; now one number, so they cannot drift apart from each other by
 * accident. Raised from `6` to `12` (see "Recursion bound —
 * fail CLOSED, not open" immediately below) — a deliberate, modest doubling
 * of the prior, already-generous bound, not a guess: no case in this
 * project's own oracle, and nothing observed in real usage, needs more than
 * two or three levels of nesting (`gitlab-fence.cjs`'s own earlier header
 * already said as much of the old `6`), so `12` leaves the fail-closed path
 * below unreachable by any command a person would legitimately write, while
 * keeping a real, finite bound in place — unbounded recursion is its own
 * hazard (a pathologically self-nesting string costing unbounded
 * tokenize()/groupSegments() work), so the bound is raised, never removed.
 *
 * Recursion bound — fail CLOSED, not open (Architect decision,
 * recorded here because this is the ONE place it is made, not
 * re-litigated per hook). Previously, EVERY consumer of this bound
 * (`gitlab-fence.cjs`, `commit-message-guard.cjs`, `commit-identity-guard.cjs`,
 * `git-bans-guard.cjs`, `bash-host-guard.cjs`,
 * `glab-identity.cjs`) treated hitting `MAX_RECURSION_DEPTH` the same way: stop recursing and
 * silently answer as if nothing further was there — i.e. ALLOW. Measured
 * live: a banned command (an unauthenticated `glab` call, in the
 * reproduction) wrapped in one `$(...)` layer more than the bound reaches
 * escaped every guard in this family unimpeded, while the SAME command
 * wrapped one layer less was denied — the bound was trivially escapable by
 * adding one more wrapper, for every mechanical ban this hook family
 * enforces, not just one check in one hook. **The fix is a posture, not a
 * detection improvement: a bound that stops looking and then answers
 * "allow" is indistinguishable from one that looked and found nothing — so
 * once the bound is reached WITH CONTENT STILL LEFT UNINSPECTED (a `-c`/
 * `eval` string, a `find -exec` clause, a substitution body, or a here-doc
 * body this level's own tokenize() pass surfaced but the bound forbids
 * recursing into), the answer is DENY, never allow.** When nothing is left
 * uninspected at the bound (no wrapped content present), there is nothing
 * to fail closed ABOUT — that case still allows, exactly as before.
 * `RECURSION_BOUND_DENY_MESSAGE` below is the ONE canonical refusal text
 * every consumer uses for this case, verbatim, never a per-hook rewrite of
 * it: it states plainly that the command nests deeper than the guard can
 * inspect, and names the two legitimate routes — simplify the command, or
 * run it, unwrapped, in your own terminal — never inviting a workaround of
 * the guard itself. This module makes the decision and holds the one
 * message; EACH CONSUMER still owns its own recursion control flow (this
 * module has never itself driven that recursion — see "A LIBRARY, not a
 * hook" above) and is responsible for returning this message at its own
 * bound checkpoint instead of silently continuing past it — "no hook
 * opting out" here means every consumer's checkpoint reads the SAME
 * constant and the SAME message, not that this module reaches into a
 * consumer's own loop.
 *
 * `eval` and `exec` (#276 rework r2) — a rework-round Reviewer pass found
 * both named nowhere in this module's own gap list, or either caller's, and
 * measured live that both reach a wrapped `glab`/`git commit` unimpeded.
 * Resolved differently, because they are structurally different shapes:
 *   - `exec [-cl] [-a NAME] [COMMAND [ARG]...]` is an ordinary
 *     prefix-wrapper, EXACTLY the `PROCESS_WRAPPER_RESOLVERS` shape every
 *     other entry already has (it happens to be a shell BUILTIN rather than
 *     an external binary, which makes no difference here — this module
 *     resolves command TEXT, never asks whether a name is a builtin). Added
 *     as its own `PROCESS_WRAPPER_RESOLVERS.exec` entry; both callers get it
 *     for free through `resolveCommand()`'s own loop, no per-caller change.
 *   - `eval [arg ...]` is NOT a prefix wrapper — it has no flags, and its
 *     wrapped content is its ENTIRE operand list, space-joined into ONE
 *     string and re-parsed by the shell, the same STRING-shaped wrapping
 *     `sh -c`'s own `-c` argument already has. `resolveCommand()`'s own
 *     single-pass loop resolves only already-TOKENIZED segments (see this
 *     module's own header above, "A LIBRARY, not a hook") — it does not
 *     itself recurse into strings, exactly like it does not resolve a `-c`
 *     string in place either. `evalOperandString()` below hands the CALLER
 *     the joined string; each caller recurses into it the same way it
 *     already recurses into a `-c` string (`evaluateCommandString()` in
 *     `gitlab-fence.cjs`, `collectGitCommitMessages()` in
 *     `commit-message-guard.cjs`), bounded by the same shared
 *     `MAX_RECURSION_DEPTH`. **Why this is tractable, not "genuinely
 *     uncatchable"** — the concern raised before this was tried: `eval`'s
 *     JOIN-then-reparse is exactly what a fresh `shellTokenize.tokenize()`
 *     pass over `args.join(' ')` reproduces for STATIC operands (`eval glab
 *     whoami`, `eval "glab whoami"`, `eval 'git commit -m "Fixes #1"'` all
 *     resolve correctly — verified in `tests/hook-tokenizers.test.sh` and
 *     `commit-message-guard.cjs`'s own oracle). The one case this genuinely
 *     cannot see is the same one already accepted everywhere else in this
 *     file: `eval "$cmd"` (a VARIABLE, not literal text) — no static
 *     "glab"/"git commit" token exists anywhere on the command line for a
 *     tokenizer to find, the identical "no variable expansion" limit
 *     `gitlab-fence.cjs`'s own header already states for `curl
 *     $GITLAB_HOST/...`. That is a genuine, honest, PRE-EXISTING gap this
 *     rework does not newly introduce — not a reason to leave the static
 *     case unresolved too. **A second, more subtle honest limit, native to
 *     `eval` itself, not to this resolution:** a message-carrying value that
 *     spans MULTIPLE bare (unquoted-at-the-`eval`-boundary) operands does
 *     NOT survive `eval`'s own real join-then-resplit — `eval git commit -m
 *     "Fixes #123"` genuinely gives `git commit` a `-m` value of only
 *     `Fixes` (the SECOND parse re-splits on the space `eval`'s own join
 *     re-introduces, exactly as the real shell would), with `#123` landing
 *     as an unrelated extra positional argument — never one grouped message.
 *     This module's `args.join(' ')` reproduces that real behaviour
 *     faithfully; it is not a hook defect to "fix" by trying to preserve
 *     grouping `eval` itself does not preserve. A message survives through
 *     `eval` only when it arrives as ONE operand to begin with — e.g. `eval
 *     'git commit -m "Fixes #1"'`, where the outer single-quote makes the
 *     whole thing one operand and the inner double-quotes are literal
 *     characters `eval`'s second parse honours as real quoting.
 *
 * Known, accepted gaps — inherited unchanged from `gitlab-fence.cjs`'s own
 * pre-extraction header, restated here since this is now their one source:
 * `PROCESS_WRAPPER_RESOLVERS` covers exactly `nice`/`nohup`/`command`/
 * `xargs`/`timeout`/`exec` (plus the separately-unwound `env`, and `eval` —
 * see immediately above) — any OTHER process launcher (`setsid`, `ionice`,
 * `chrt`, `flock`, `stdbuf`, `su -c`, `sudo`, `doas`, `script -c`,
 * `unbuffer`, GNU `parallel`, a `watch` invocation, ...) passes through
 * unresolved. `xargs`'s own flag table lists the common value-taking short
 * flags but not every GNU extension. `timeout`'s mandatory DURATION
 * positional is skipped unconditionally, once, after its flags. `env -S`
 * (which re-splits a single string argument into a new argv — GNU
 * coreutils only) is not specially parsed. **What NEITHER caller's
 * resolution can ever see, by construction, not merely by omission:** a
 * wrapper's runtime-substituted argument — most concretely `xargs -I{} sh -c
 * "{}"` fed the real invocation as DATA over a pipe (`echo "git commit -m
 * \"Fixes #123\"" | xargs -I{} sh -c "{}"`) — carries no "git"/"commit"
 * token anywhere in the STATIC command-line text this module (or its
 * caller) ever reads; the actual command text is assembled by `xargs`
 * itself, per stdin line, at a point no `PreToolUse` hook observes. This is
 * the same class of gap already accepted for `-F -` (stdin) in
 * `commit-message-guard.cjs`'s own header, one level up: a wrapper can be
 * resolved only when the wrapped command's text is actually present,
 * statically, on the command line being scanned.
 *
 * Fail-open vs. fail-closed on this module ITSELF failing to `require()` is
 * each CALLER's own decision, not this module's — see `gitlab-fence.cjs`'s
 * and `commit-message-guard.cjs`'s own headers, "Module load failure — fail
 * CLOSED" (#276 rework r2). This module stays a pure library either way: no
 * I/O, no process.exit(), nothing that could itself choose a failure
 * direction.
 */

'use strict';

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

const SHELL_WRAPPERS = new Set(['sh', 'bash', 'zsh', 'ksh', 'dash']);
const MAX_RECURSION_DEPTH = 12;

// The ONE canonical refusal text every consumer of MAX_RECURSION_DEPTH uses
// when the bound is reached WITH content still left uninspected — see this
// module's own header, "Recursion bound — fail CLOSED, not open",
// for the full decision and its reason. Never rewritten per hook: the same
// string, verbatim, from every caller, so a fail-closed refusal reads
// identically regardless of which guard happened to hit the bound.
const RECURSION_BOUND_DENY_MESSAGE =
  '**Blocked: this command nests deeper than this guard can inspect** (more than ' +
  MAX_RECURSION_DEPTH +
  ' levels of `$(...)`/`` ` `` substitution, `sh -c`/`bash -c`, `eval`, `find -exec`, a here-doc ' +
  'body, or any combination of these, nested inside one another). A bound that stops looking and ' +
  'then answers "allow" would be indistinguishable from one that looked and found nothing, and would ' +
  'make every mechanical ban this hook family enforces escapable by adding one more layer of ' +
  'wrapping — so once the bound is reached with content still left uninspected, the answer is deny, ' +
  'never allow. Simplify the command so it nests no deeper than the guard can inspect, or run it ' +
  'yourself, unwrapped, in your own terminal — this guard is never something to route around from ' +
  'inside this session.';

// `eval` — a shell BUILTIN with no flags of its own (POSIX and bash agree:
// `eval [arg ...]`), structurally like a `sh -c` wrapper in that its
// wrapped content is a STRING that needs re-tokenizing, not a plain
// next-token command — so, like `sh -c`'s own `-c` argument, resolving it
// is the CALLER's job (see `evalOperandString()` below and this module's
// own header, "eval and exec" note), not something `resolveCommand()`'s own
// single-pass loop can do in place. `EVAL_WRAPPERS` is a Set (not a bare
// string) for the same reason `SHELL_WRAPPERS` is: so a caller's `.has()`
// check reads the same way for both.
const EVAL_WRAPPERS = new Set(['eval']);

// Words that open a compound command or a branch and are followed by the real command word.
// `for`/`case`/`select` are not listed: their next word is a loop variable, not a command.
const LEADING_RESERVED_WORDS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{', 'time']);

/**
 * Strips leading `NAME=value` assignment prefixes from a segment's tokens
 * and returns `{ command, args }` — `command` is `null` when the segment is
 * a bare assignment with nothing to run.
 */
function commandAndArgs(tokens) {
  let cur = tokens;
  for (;;) {
    let i = 0;
    while (i < cur.length && shellTokenize.ENV_ASSIGN_RE.test(cur[i])) i++;
    if (i >= cur.length) return { command: null, args: [] };
    if (!LEADING_RESERVED_WORDS.has(cur[i])) return { command: cur[i], args: cur.slice(i + 1) };
    // A reserved word that only introduces the command (`do pkill x`, `then git push -f`,
    // `{ cmd; }`, `time cmd`) is not the command: the next word is. `time` may carry flags
    // (`time -p cmd`). A bare subshell paren after the word is stripped again.
    const word = cur[i];
    i++;
    if (word === 'time') while (i < cur.length && /^-/.test(cur[i])) i++;
    cur = stripBareSubshellParens(cur.slice(i));
    if (cur.length === 0) return { command: null, args: [] };
  }
}

/**
 * Strips a single pair of literal `(`/`)` characters glued onto (or
 * standing as) a segment's first and last token — see this module's own
 * header, "stripBareSubshellParens", for the full contract and its
 * deliberate, stated limits. A no-op when the first token does not start
 * with `(`.
 */
function stripBareSubshellParens(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return tokens;
  const first = tokens[0];
  if (typeof first !== 'string' || !first.startsWith('(')) return tokens;

  const strippedFirst = first.replace(/^\(+/, '');
  const rest = strippedFirst === '' ? tokens.slice(1) : [strippedFirst, ...tokens.slice(1)];
  if (rest.length === 0) return rest;

  const lastIdx = rest.length - 1;
  const result = rest.slice();
  result[lastIdx] = result[lastIdx].replace(/\)+$/, '');
  return result;
}

/**
 * Resolves the command `env` would actually execute: strips leading `env`
 * flags (`-i`, `-0`, `-v`, ...), a `-u NAME`/`-U NAME` pair (the only
 * documented `env` flag that consumes a SEPARATE operand), a bare `--`
 * end-of-options marker, and any `NAME=value` assignment token, until the
 * first token that is none of those — that token is `env`'s target command.
 * Best-effort; see this module's own header, "known gaps", for what this
 * does not attempt (`env -S`, in particular).
 */
function resolveEnvCommand(args) {
  let i = 0;
  while (i < args.length) {
    const t = args[i];
    if (t === '--') { i++; break; }
    if (t === '-u' || t === '-U') { i += 2; continue; }
    if (shellTokenize.ENV_ASSIGN_RE.test(t)) { i++; continue; }
    if (t.startsWith('-') && t !== '-') { i++; continue; }
    break;
  }
  if (i >= args.length) return { command: null, args: [] };
  return { command: args[i], args: args.slice(i + 1) };
}

/**
 * Generic prefix-wrapper flag skipper — shared by every
 * `PROCESS_WRAPPER_RESOLVERS` entry below. Walks LEADING flag tokens of
 * `args`: a token in `valueFlags` consumes itself AND the following token
 * (a separate-word flag argument, e.g. `-n 10`); any other `-`-prefixed
 * token (a boolean flag, or a `--flag=value` form already glued into one
 * token by the tokenizer) consumes only itself; a bare `--` end-of-options
 * marker consumes itself and stops flag-scanning; the first token that
 * starts with neither ends the scan. Returns the remaining tokens starting
 * at that first non-flag token — the caller decides what (if anything) in
 * that remainder is the wrapped command.
 */
function skipLeadingFlags(args, valueFlags) {
  let i = 0;
  while (i < args.length) {
    const t = args[i];
    if (t === '--') { i++; break; }
    if (valueFlags.has(t)) { i += 2; continue; }
    if (t.startsWith('-') && t !== '-') { i++; continue; }
    break;
  }
  return args.slice(i);
}

/**
 * `PROCESS_WRAPPER_RESOLVERS` — a stated, bounded enumeration (see this
 * module's own header, "known, accepted gaps"), not a structural rule: no
 * position-only rule resolves a wrapper's wrapped-command position without
 * knowing that wrapper's own flag shape (`nice -n 10 CMD` and `timeout 5
 * CMD` both put a VALUE, not the wrapped command, directly after a flag).
 * Each resolver takes the wrapper's OWN args (past the wrapper's own
 * command word) and returns `{ command, args }` for the wrapped command,
 * `command: null` when none is present (e.g. a bare `nice` with no command,
 * or `xargs` with nothing but flags). Value-taking flag sets are the
 * SEPARATE-token forms only — a `--flag=value` single token needs no
 * special handling, `skipLeadingFlags()` already treats it as one opaque
 * flag token.
 */
const PROCESS_WRAPPER_RESOLVERS = {
  // `nice [-n ADJUSTMENT | --adjustment=ADJUSTMENT] [COMMAND [ARG]...]`
  nice(args) {
    const rest = skipLeadingFlags(args, new Set(['-n', '--adjustment']));
    if (rest.length === 0) return { command: null, args: [] };
    return { command: rest[0], args: rest.slice(1) };
  },
  // `nohup COMMAND [ARG]...` — no operational flags in practice; any
  // `-`-prefixed leading token (realistically only --help/--version) is
  // skipped the same conservative way as every other boolean flag here.
  nohup(args) {
    const rest = skipLeadingFlags(args, new Set());
    if (rest.length === 0) return { command: null, args: [] };
    return { command: rest[0], args: rest.slice(1) };
  },
  // `command [-pVv] COMMAND [ARG]...` — -p/-v/-V are all boolean.
  command(args) {
    const rest = skipLeadingFlags(args, new Set());
    if (rest.length === 0) return { command: null, args: [] };
    return { command: rest[0], args: rest.slice(1) };
  },
  // `xargs [OPTIONS] [COMMAND [INITIAL-ARGS]...]` — the common
  // separate-token value flags; see this module's own header for what is
  // deliberately NOT covered (-i/-l/-e's optional ATTACHED argument forms,
  // and the runtime `-I{}`-template-substitution shape, which carries no
  // static wrapped-command token at all).
  xargs(args) {
    const valueFlags = new Set(['-I', '-L', '-n', '-P', '-s', '-a', '-d', '-E']);
    const rest = skipLeadingFlags(args, valueFlags);
    if (rest.length === 0) return { command: null, args: [] };
    return { command: rest[0], args: rest.slice(1) };
  },
  // `timeout [OPTIONS] DURATION COMMAND [ARG]...` — DURATION is a
  // MANDATORY positional between the flags and the wrapped command, unlike
  // every other resolver here; skipped once, unconditionally, after flags.
  timeout(args) {
    const rest = skipLeadingFlags(args, new Set(['-k', '--kill-after', '-s', '--signal']));
    if (rest.length < 2) return { command: null, args: [] }; // no DURATION+COMMAND pair present
    return { command: rest[1], args: rest.slice(2) };
  },
  // `exec [-cl] [-a NAME] [COMMAND [ARG]...]` (a shell BUILTIN, not an
  // external binary — this resolver does not care which: it just needs the
  // wrapped command's own leading-flag shape, exactly like every entry
  // above) — added at #276 rework r2, closing the Reviewer's live finding
  // that `exec glab whoami` reached `glab` unimpeded, unnamed in this
  // file's own gap list. `-c`/`-l` are boolean (clear the environment /
  // add a leading `-` to argv[0], neither changes where the wrapped
  // command sits); `-a` takes a SEPARATE NAME operand.
  exec(args) {
    const rest = skipLeadingFlags(args, new Set(['-a']));
    if (rest.length === 0) return { command: null, args: [] };
    return { command: rest[0], args: rest.slice(1) };
  },
};

/**
 * Resolves a segment's effective `{ command, args }` past a bare-subshell
 * paren pair, any leading `NAME=value` assignments, any `env` wrapper(s),
 * AND any known process-launcher wrapper in `PROCESS_WRAPPER_RESOLVERS` —
 * see this module's own header for the full contract.
 */
function resolveCommand(tokens) {
  let { command, args } = commandAndArgs(stripBareSubshellParens(tokens));
  for (;;) {
    if (command === null) break;
    const base = shellTokenize.commandBasename(command);
    if (base === 'env') {
      ({ command, args } = resolveEnvCommand(args));
      continue;
    }
    const wrapperResolver = PROCESS_WRAPPER_RESOLVERS[base];
    if (!wrapperResolver) break;
    ({ command, args } = wrapperResolver(args));
  }
  return { command, args };
}

/**
 * Finds the index, among a shell wrapper's LEADING flag tokens, of a
 * `-c`-shaped flag (`-c` itself, or a combined short-flag cluster
 * containing `c`, e.g. `-lc`/`-ic`) — stops at the first non-flag token (a
 * positional there means a script FILE, not a `-c` command string, per real
 * shell option-parsing). Returns `-1` when no such flag is found among the
 * leading flags.
 */
function findShellDashC(args) {
  for (let i = 0; i < args.length; i++) {
    const t = args[i];
    if (t === '--') return -1;
    if (/^-[A-Za-z]*c[A-Za-z]*$/.test(t)) return i;
    if (!t.startsWith('-')) return -1;
  }
  return -1;
}

/**
 * `eval`'s own operand-joining rule, applied to an already-tokenized `eval`
 * segment's OWN args (added at #276 rework r2 — see this module's own
 * header, "eval and exec"): the real `eval` builtin concatenates ALL of its
 * operands with a single space and re-invokes the shell parser on the
 * result — this returns exactly that joined string, for the CALLER to
 * re-tokenize and re-check recursively (the same shape `findShellDashC()`'s
 * caller already uses for a `-c` string; `eval` has no flag to locate
 * first, its ENTIRE arg list is the wrapped text). Returns `null` for a
 * bare `eval` with no operands at all (a documented no-op in both POSIX and
 * bash — nothing to recurse into).
 */
function evalOperandString(args) {
  if (!Array.isArray(args) || args.length === 0) return null;
  return args.join(' ');
}

module.exports = {
  SHELL_WRAPPERS,
  EVAL_WRAPPERS,
  MAX_RECURSION_DEPTH,
  RECURSION_BOUND_DENY_MESSAGE,
  commandAndArgs,
  stripBareSubshellParens,
  resolveEnvCommand,
  skipLeadingFlags,
  PROCESS_WRAPPER_RESOLVERS,
  resolveCommand,
  findShellDashC,
  evalOperandString,
};

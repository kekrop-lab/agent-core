#!/usr/bin/env node
// VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core
/*
 * commit-message-guard — a PreToolUse hook on the Bash and PowerShell tools
 * (#276; PowerShell since #903: the same message rules on the commands the
 * shared PowerShell tokenizer resolves to `git commit`, through
 * `./powershell-guard.cjs`; a PowerShell command it cannot analyse is DENIED,
 * where the Bash path below fails open). It
 * denies a `git commit` invocation whose statically-known new message text
 * carries a closing-keyword reference next to an item reference ("Closes
 * #N", "Fixes #N", "Resolves #N", "Implements #N", ...), catching the
 * defect at the moment it costs a reworded line instead of a red pipeline,
 * a park and an authorized force-push rewriting history (#228, #254, #255,
 * #274 — four times in two releases before this Task). The protection this
 * closes a gap in front of, not a replacement for: `mr_merge` (#256) checks
 * the same thing at merge time across the whole commit range plus the MR
 * title/description, and the CI `closing-keyword-guard` job checks it again
 * on every MR pipeline (`.claude/project_params.md` §4). Both of those sit
 * AFTER the commit already exists; this hook is the third, cheapest leg,
 * sitting before it.
 *
 * THREE MORE REFUSALS, SAME HOOK (#691) — why this hook and not a sibling:
 * the three rules below are about the very same thing this hook already
 * parses, the statically-known message text of a `git commit` (same
 * tokenizer, same wrapper resolution, same `-F <file>`/here-doc
 * resolution), so a sibling hook would re-derive all of that a second time.
 * They previously lived only as prose (`workflow.md` §5, `manifesto.md` §7,
 * `field-notes.md` §8); the refusal text now carries them. Every one of the
 * three is answered by the same fix, which the denial text states: write the
 * message in English to a file outside every worktree, run `git commit -F <file>`,
 * then remove the file.
 *   - A message with a letter of a non-Latin script (Cyrillic, CJK, Greek,
 *     ...) — commit messages are English-only. Decided by Unicode script, not
 *     "non-ASCII": an em-dash, curly quotes or a diacritic Latin letter are
 *     fine. The test is the shared `../mcp-gitlab/tools/lib/non-latin-script.cjs`
 *     (also used by `mr_create`/`mr_update`, #692). Applied to `-m` text, to a
 *     `-F <file>` file read from disk, and to a heredoc-fed `-F` body alike.
 *   - A PowerShell here-string (`-m @'...'@` / `-m @"..."@`): through the POSIX
 *     Bash tool it silently yields a wrong subject (the literal `@` markers
 *     stay in the message). Recognized as an inline value that opens with `@`
 *     and ends with `@`, each on its own line, which is what the tokenizer
 *     leaves of that shape.
 *   - `-F -` / `--file=-` / `-F-` (message from stdin): this hook cannot see
 *     the eventual stdin, and the form is unreliable in this environment.
 * The script leg fails OPEN when its own library is missing (as the
 * closing-keyword leg already did); the here-string and `-F -` legs need
 * nothing beyond the tokenizer and so always run.
 *
 * WHY A PreToolUse HOOK — the decision `.claude/project_params.md` §8
 * records in full; summarized here because this is "where the mechanism is
 * defined" (this Task's own "Done when"): the Task's other two candidates
 * were rejected. An MCP tool the role commits through was rejected because
 * `git` is deliberately kept OUTSIDE `tooling/mcp-gitlab/` (`gitlab-fence.cjs`
 * denies `glab`/`curl`/`wget` on `Bash`, never `git` — `git` is its one
 * carve-out, by design, `.claude/field-notes.md` §7/§9). An agent-def step
 * ("run the guard on the message file before committing") was rejected
 * because it is discipline, not a mechanism — the same class of thing that
 * already failed four times: a role that is careful writes "fixes #N" in a
 * commit body without a beat of hesitation, because the wording is correct
 * in English and wrong only for GitLab. A PreToolUse hook is the one
 * candidate that intercepts the actual tool call before it runs, mechanically,
 * regardless of how careful or careless the role composing the message was.
 *
 * WIRED UNCONDITIONALLY (bootstrap.sh, alongside `bash-host-guard.cjs`) —
 * deliberately, NOT gated on `mcpJsonCommitted()` the way `gitlab-fence.cjs`
 * / `gitlab-secrets-file-fence.cjs` are. That gate exists because THOSE two
 * hooks deny an operation (`glab`/`curl`/`wget`/a secrets-path read) that has
 * no replacement anywhere except `tooling/mcp-gitlab/`, a separate, manually
 * adopted MCP server — arming them unconditionally would strand a consumer
 * that vendored `tooling` but never adopted the server with no way to do the
 * operation at all (`.claude/project_params.md` §8). This hook has nothing to
 * do with MCP adoption either way: `git commit` is not, and was never meant
 * to be, an MCP tool call (see the previous paragraph), so there is no
 * "adopted the replacement" condition to gate on — a closing keyword is a
 * hazard for every consumer of this vendored `tooling` layer, adopted or
 * not, exactly like the MSYS-root `find` hazard `bash-host-guard.cjs` guards
 * against. A later reader tempted to "fix" this into consistency with its
 * MCP-gated neighbours would be removing the one thing that makes it useful
 * to a consumer who has not adopted the server.
 *
 * Reused, never restated:
 *   - `./shell-tokenize.cjs` for quote-aware, order-sensitive command
 *     parsing — the SAME shared tokenizer `glab-identity.cjs` and
 *     `bash-host-guard.cjs` already consume (#204) — including its
 *     `collectHeredocs()` accessor (#357) for the heredoc-fed `-F <file>`
 *     resolution below.
 *   - `./command-resolve.cjs` for wrapper resolution (#276 rework r1, added
 *     THIS rework round — see "Wrapper resolution" below for the full
 *     account of why this was missing before and what changed).
 *   - `../mcp-gitlab/tools/lib/closing-keywords.cjs`'s `buildHitRegex()` /
 *     `findHit()` for the keyword rule itself. This hook NEVER re-derives or
 *     hand-copies KEYWORD_RE/REF_RE — `buildHitRegex()` reads
 *     `tooling/closing-keyword-guard.sh`'s own shell-variable assignments off
 *     disk at call time and reconstructs that script's own HIT_RE
 *     construction verbatim (see that module's own header for the full
 *     account, including its own control-set validation). A second,
 *     hand-written copy of the keyword list is the defect this repository
 *     has spent the most review rounds on (#255); this hook does not repeat
 *     it. `GUARD_SCRIPT_PATH` there is `__dirname`-relative, so this hook
 *     reads whichever copy of `closing-keyword-guard.sh` sits alongside
 *     whichever copy of `closing-keywords.cjs` it itself loaded — correct in
 *     both the source tree (`tooling/hooks/` + `tooling/mcp-gitlab/` +
 *     `tooling/closing-keyword-guard.sh`) and a consumer's vendored copy
 *     (`.claude/tooling/...`, same relative layout) without a per-tree
 *     special case.
 *
 * NO MASKING — reversed at #276 rework r1, measured, not argued (CRITICAL,
 * read before touching this hook again). The original version of this hook
 * masked every backtick-delimited Markdown span before scanning, on the
 * theory that it mirrors the MR title/description channel's own Markdown
 * exemption (`closing-keywords.cjs`, built for `mr_create`/`mr_update`,
 * where GitLab genuinely renders the description as Markdown and a backtick
 * code span genuinely does not become a clickable, closing reference). A
 * rework-round Reviewer pass measured that this reasoning does not carry
 * over to a commit message: on a live GitLab CE instance (a throwaway
 * project/issue), a commit whose message contained a backtick-wrapped
 * closing reference (`` `Fixes #1` ``) was pushed straight to the default
 * branch, and the issue closed anyway. **GitLab parses a commit message's
 * closing references as raw text, never through a Markdown renderer** — the
 * backtick-span exemption that is correct for an MR description is simply
 * inapplicable here, because there is no second channel this hook could
 * ever be right about: it sees commit messages, and only commit messages.
 * Masking a backtick span before scanning therefore did not narrow a false
 * positive, it manufactured a false negative — and the hook's own former
 * denial text actively taught the bypass, by naming a backtick-quoted code
 * span as the safe way to document a keyword. Both `maskCodeSpans()` and
 * every call to it are gone; every message fragment collected below is
 * scanned as raw text, unconditionally.
 *
 * **The cost, stated plainly, not discovered later:** a commit message can
 * no longer quote a closing keyword directly next to a reference AT ALL,
 * not even inside a documentation code span, not even as a "here is an
 * example of what NOT to write" illustration. That is a real, deliberate
 * narrowing of what this hook's own "must not become a nuisance"
 * instruction used to allow — accepted because the alternative is exactly
 * what the Reviewer just measured: a live, unintended issue close. The
 * refusal text (`denyMessage()` below) states the two ways this project
 * already documents to say the same thing without tripping the rule —
 * breaking the keyword across a non-adjacent split (`Close` + `s #N`) or
 * referencing the item as a plain `#N` with no keyword immediately before
 * it — so a role hitting this denial does not have to invent a workaround;
 * every dispatch prompt in this release already says exactly that.
 *
 * Wrapper resolution — SHARED with gitlab-fence.cjs, not a second,
 * independently-derived copy (#276 rework r1; this hook had NONE of it
 * before). `commandAndArgs()` / `resolveEnvCommand()` /
 * `PROCESS_WRAPPER_RESOLVERS` / `resolveCommand()` / `findShellDashC()` and
 * `SHELL_WRAPPERS`/`MAX_RECURSION_DEPTH` now live in `./command-resolve.cjs`
 * (required below, alongside `shellTokenize`) — the exact module
 * `gitlab-fence.cjs` spent two review rounds (#259 rework r1/r2) building,
 * pulled out once THIS hook needed the identical resolution and a
 * rework-round Reviewer pass measured it missing entirely: `env git commit
 * ...`, `sh -c "git commit ..."`, `timeout N git commit ...`, `xargs git
 * commit ...`, a chained `env env git commit ...`, and a bare `(git commit
 * ...)` subshell all reached a real `git commit` unimpeded, none of them
 * named in this hook's own "does not catch" list. See
 * `command-resolve.cjs`'s own header for the full contract and for why
 * EXTRACTION was the right call here and not a repeat of #273's deliberate
 * `SECRETS_PATH_RE` duplication (the short version: those two checks never
 * needed to AGREE with each other; `gitlab-fence.cjs` and this hook
 * genuinely do, because a wrapper one of them sees through and the other
 * does not is a bug by construction, not a stylistic choice). What each
 * segment of the command line is resolved through, concretely:
 *   - Any leading `NAME=value` assignment prefix(es).
 *   - A bare `(...)` subshell wrapping the whole segment
 *     (`stripBareSubshellParens()` in `command-resolve.cjs` — the one
 *     genuinely NEW capability this extraction added, not merely moved;
 *     `gitlab-fence.cjs` gained it too, for free, as a side effect of
 *     sharing the same resolver).
 *   - Any `env` wrapper, chained (`env env git commit ...` resolves through
 *     BOTH layers, not just one).
 *   - Any of the named process-launcher wrappers `resolveCommand()` knows
 *     (`nice`, `nohup`, `command`, `xargs`, `timeout`, and — #276 rework
 *     r2 — `exec`) — inherited from `gitlab-fence.cjs`'s own enumeration;
 *     none of these needed reproving here, since the algorithm is identical
 *     code, not a parallel reimplementation of it.
 *   - A `sh`/`bash`/`zsh`/`ksh`/`dash` wrapper carrying a LEADING `-c`-shaped
 *     flag: `findShellDashC()` locates it, and THIS hook (not
 *     `command-resolve.cjs`, which resolves one already-tokenized segment
 *     and does not itself recurse into strings) re-tokenizes the string
 *     that follows and searches it the same way, recursively, bounded by
 *     `MAX_RECURSION_DEPTH` (shared with `gitlab-fence.cjs`, so the two
 *     hooks cannot drift apart on how deep is "deep enough" either) — see
 *     `collectGitCommitMessages()` below.
 *   - An `eval` wrapper (#276 rework r2, a rework-round Reviewer finding —
 *     `eval git commit -m "Fixes #123"` reached a real commit unimpeded,
 *     named nowhere in this hook's own gap list): `commandResolve.
 *     evalOperandString()` space-joins ALL of `eval`'s own operands into
 *     ONE string (exactly what the real builtin does before re-invoking the
 *     shell parser), and THIS hook re-tokenizes and re-scans that string the
 *     same way it does a `-c` string — see `command-resolve.cjs`'s own
 *     header, "eval and exec", for why this is tractable for STATIC
 *     operands and what it still cannot see (`eval "$cmd"` — a variable,
 *     the same "no variable expansion" limit already accepted everywhere in
 *     this hook's own family).
 * Once a segment resolves to `git`, the existing global-option skip
 * (`findCommitArgs()`, step 1 below, UNCHANGED by this rework — resolving
 * WHICH wrapper hides `git` is a different concern from resolving `git`'s
 * OWN `-C`/`-c ` options between `git` and `commit`) runs exactly as before.
 *
 * Substitution recursion (#316) — CLOSED, no longer an unnamed gap:
 * `collectGitCommitMessages()` below also recurses into every
 * `$(...)`/backtick body `shell-tokenize.cjs` surfaces at each level (see
 * that module's own header, "Substitution surfacing"/"Here-doc bodies"),
 * through the SAME function that already recurses into a `-c`/`eval`
 * string, never a second path — so `git commit -m "$(cat some-file)"`'s
 * substitution is now itself scanned for a NESTED `git commit` the same way
 * a `-c` string's content already is, bounded by the same
 * `MAX_RECURSION_DEPTH`. This closes the SAME class of gap `gitlab-fence.cjs`
 * closes at #316 — see that hook's own header for the fuller account,
 * including which quoting shape (double vs. single) a substitution needs to
 * be caught WITHOUT this hook's own `-c`/`eval` unwrap running first.
 *
 * Here-doc BODY recursion (#397) — CLOSED, a SEPARATE gap from the
 * heredoc-fed `-F <file>` resolution above (#357), and independent of it:
 * `sh <<EOF ... EOF`/`bash <<'EOF' ... EOF` feeds its script from stdin,
 * never via `-c`, so the `-c`/`eval` recursion in "Wrapper resolution"
 * above never reaches it — a `git commit -m "Fixes #123"` line sitting
 * inside such a body reached a real commit unimpeded before this Task,
 * exactly the class #388 already closed in `gitlab-fence.cjs` (see that
 * hook's own header, "Here-doc body recursion"). `collectGitCommitMessages()`
 * now also recurses into every `{delim, quoted, body}` record
 * `shellTokenize.collectHeredocs()` surfaces at its own level — the SAME
 * `heredocs` array already computed for the `-F`/`--file` resolution
 * above, never a second `collectHeredocs()` call — through this SAME
 * function, combined with the substitution recursion under ONE bound
 * check (mirroring `gitlab-fence.cjs`/`git-bans-guard.cjs` exactly): fail
 * CLOSED at the bound, never silently allowed. This is UNCONDITIONAL —
 * every heredoc body is re-scanned as its own possible command string,
 * whether or not its own redirect target happened to match a `-F`
 * argument — because a heredoc feeding a shell's stdin carries no `-F`
 * relationship to resolve at all; it is simply executed. This does NOT
 * disturb the `-F`/`--file` resolution one paragraph above: that logic
 * reads a heredoc's body as literal MESSAGE TEXT keyed by its own redirect
 * target, entirely on the segment-loop side of this function; this
 * recursion instead treats every heredoc body as a fresh top-level command
 * string and looks for a NESTED `git commit` inside it — the two consume
 * the same `heredocs` array for two different questions, never each
 * other's output. A heredoc body that IS ordinary commit-message prose
 * (e.g. the `-F`-targeted bodies above) simply tokenizes to no recognized
 * `git commit` segment on this second pass and contributes nothing new.
 *
 * The concrete cost of UNCONDITIONAL, named rather than left implicit
 * (this project's own convention — see `gitlab-fence.cjs`'s "Process
 * substitution... a DECIDED, NAMED accepted gap"): this second pass cannot
 * tell "will be executed" from "will only be written to a file", so a
 * heredoc that never runs its body still pays the price. Verified live,
 * base `97f2cde` vs. head `542a2a5`: `cat > note.txt <<'EOF'\ngit commit -m
 * "Fixes #123"\nEOF` — which only writes that text into `note.txt` via
 * `cat` and never runs `git commit` at all — flips from `allow` to `deny`.
 * Unlike this file's neighboring hooks (`gitlab-fence.cjs`,
 * `bash-host-guard.cjs`), where a false deny only costs a nudge toward an
 * MCP tool instead of a direct `glab`/`curl`/`cat` call, the cost here is
 * real: this hook exists ONLY to guard an actual `git commit`, so an
 * ordinary documentation or scratch-file write whose heredoc body happens
 * to illustrate a bad commit-message idiom — an everyday thing to write,
 * this very file's own header a few paragraphs up among the examples — is
 * now falsely blocked even though no commit is ever created and nothing is
 * at risk. Accepted anyway: telling "will run" apart from "will only be
 * written" is exactly the class of parser this hook family has always
 * declined to become, and the false-positive is cheap to work around
 * (reword the illustrative line, or move it outside the heredoc) once a
 * reader knows why it happened — which is the point of naming it here.
 * Regression-locked as `heredoc-prose-line-denied-by-body-recursion` in
 * `tests/hook-tokenizers.test.sh`, flipped at this same commit from
 * `heredoc-prose-line-not-a-real-invocation-allowed` — read there for the
 * full account.
 *
 * What is actually scanned — the boundary of "statically known new text",
 * stated as a bounded, explicit list rather than an open-ended parser:
 *
 *   1. `git [<recognized global opts>] commit [<args>]` is recognized as a
 *      commit invocation, AFTER the wrapper resolution above has resolved a
 *      segment (or a `-c` string's own sub-segment) to `git` in the first
 *      place. Global-option skipping between `git` and `commit` is
 *      deliberately narrow: `-C <path>` and `-c <name=value>` (each a
 *      two-token global option) are consumed as pairs, any single
 *      `--foo=bar` token is consumed alone, and any other `-`-prefixed token
 *      is skipped one-at-a-time on a best-effort basis. An invocation using
 *      a global-option shape this does not recognize may simply not be
 *      classified as `commit` at all — fail OPEN, the same direction every
 *      other "can't fully parse this" branch in this hook family takes.
 *   2. Within the commit's own argument list, exactly these flags are read
 *      as carrying NEW message text, each in both its separate-token and
 *      attached/`=` forms where git itself allows both: `-m`/`--message`
 *      (repeatable — multiple occurrences are each scanned independently),
 *      `-F`/`--file` (repeatable, see below), and the one bundled short form
 *      explicitly special-cased because it is a common, everyday idiom
 *      (`git commit -am "..."`): a bare `-am` token is read as `-a` (a
 *      boolean flag) followed by `-m <next token>`. No OTHER bundled short
 *      form is recognized (e.g. `-sam`, `-amFoo` attached) — an accepted,
 *      stated gap, not an oversight: this repository's own dominant commit
 *      form is plain `git commit -F <file>` (`.claude/field-notes.md` §8),
 *      never a bundled short option.
 *   3. A `-F <file>`/`--file <file>` argument is resolved FIRST against any
 *      here-doc this same command string ALSO writes to that exact path —
 *      see "Heredoc-fed -F <file> resolution (#357)" below — and only when
 *      that resolves nothing does it fall back to the Bash tool's own
 *      working directory (the hook payload's `cwd` field, falling back to
 *      `CLAUDE_PROJECT_DIR` then `process.cwd()`) and READ FROM DISK. On a
 *      Windows host, an MSYS-style absolute path as it would actually
 *      appear in a Bash-tool command line (`/c/dev/...`, the form this
 *      project's own environment instructions mandate — and `/tmp/...`, a
 *      special MSYS mount with no drive-letter prefix at all, the shape a
 *      plain `mktemp -d` produces) is translated to its native form
 *      (`C:/dev/...`) before Node's own `fs` module — which does not
 *      understand MSYS notation — is asked to read it; see
 *      `toNativePath()` below. It tries `cygpath -w` first (the real MSYS
 *      mount table, whatever it says — this is what correctly resolves
 *      `/tmp/...`, which is not a drive-letter path); when `cygpath` is not
 *      on `PATH` or fails, it falls back to a narrower regex recognizing
 *      only the single-drive-letter shape. This translation is still a
 *      bounded heuristic even with `cygpath`: a genuine UNC path, a
 *      WSL-style `/mnt/c/...` path (a different subsystem's own mount
 *      convention, not one this MSYS-only translation attempts), or any
 *      shape `cygpath` itself cannot resolve and that also does not match
 *      the drive-letter fallback is left unchanged and resolved
 *      (successfully or not) as literal text.
 *      `-F -` (read the message from stdin) is never read — this hook does
 *      not have the eventual `git commit` process's own stdin — and since
 *      #691 it is refused outright (see "THREE MORE REFUSALS" above). A `-F <file>` naming a
 *      path this hook cannot resolve, cannot match to a here-doc in the
 *      same command string, AND cannot read from disk either (including a
 *      genuinely absent, unrelated file, or one outside the recognized
 *      MSYS/drive-letter shapes) is silently NOT scanned for that one
 *      occurrence — fail open per occurrence, not a hard refusal of the
 *      whole invocation, exactly the "must not become a nuisance"
 *      instruction this Task was given.
 *
 * Heredoc-fed `-F <file>` resolution (#357) — closes the blind spot named
 * on this repository's own #356: a multi-line commit message goes through
 * `-F <file>` here (`.claude/field-notes.md` §8 documents multi-line `-m`
 * as unreliable), and the recommended idiom writes that file with a
 * heredoc in the SAME command string, e.g. `cat > <file> <<'EOF' ... EOF &&
 * git commit -F <file>`. At interception time the file does not exist on
 * disk yet (nothing after the point of interception has run), so the
 * former behaviour fell straight to the disk-read fallback above, found
 * nothing, and silently skipped that occurrence — the cheapest of the
 * three protection legs (this hook, the CI `closing-keyword-guard` job,
 * `mr_merge`) doing nothing in exactly the one case it exists for. The
 * heredoc BODY is nevertheless raw text already sitting in the command
 * string this hook holds — `shell-tokenize.cjs`'s `collectHeredocs()`
 * (#357, added alongside this fix) now surfaces it, so this hook parses it
 * rather than guessing: for every `-F`/`--file` fragment found in a
 * segment, `findHeredocBodyForTarget()` below scans the here-docs
 * `collectHeredocs()` surfaced at the SAME tokenize() level (never a
 * different one — a `-c`/`eval`/substitution recursion level's own
 * here-docs are scoped to that level's own string, exactly like its own
 * `git commit` invocations already are) for one whose OWN redirect target
 * — `extractHeredocRedirectTarget()`'s reading of that here-doc's
 * `precedingWords` — is the EXACT SAME literal text as the `-F` argument.
 * Matched on literal, unresolved text on both sides (no variable
 * expansion attempted on either the redirect target or the `-F` argument —
 * this hook never resolves a shell variable anywhere, see the "known,
 * accepted gaps" this file already documents), so `cat > "$MSG" <<'EOF' ...
 * EOF && git commit -F "$MSG"` matches (both sides read literally as the
 * text `$MSG`) exactly as well as a literal shared filename does. Only
 * `>`/`>>` targets are recognized (`extractHeredocRedirectTarget()`'s own
 * heuristic, mirroring `shell-tokenize.cjs`'s own stated position that it
 * has no concept of a redirect operator at all) — a file-descriptor-
 * prefixed redirect (`2>file`) is not this shape and is not matched. When
 * more than one here-doc in the same command string targets the same
 * literal path, the LAST one (in encounter order) wins — the same
 * "last write wins" semantics a real `>` truncation would produce for
 * repeated writes to one path. A match is used INSTEAD of the disk-read
 * fallback (the heredoc body is what will actually populate the file once
 * this command runs; a stale on-disk file at that same path, if one
 * happens to already exist, is not what `-F` will actually read after
 * `cat >` overwrites it). No match — a `-F <file>` whose target this
 * command string never writes via a recognized `>`/`>>` here-doc redirect,
 * a filename computed some other way (a `$(...)` substitution, a variable
 * set in a DIFFERENT, earlier command this hook cannot see), or a genuinely
 * pre-existing file — falls through to the disk-read fallback exactly as
 * before this Task. Every OTHER documented fail-open case in this header
 * (a path outside the tree, the interactive editor; `-F -` is no longer one of them, refused since #691) is
 * DELIBERATELY untouched by this Task — see this Task's own "Done when".
 *   4. `--amend` combined with `-m`/`-F`/`-am` above is covered exactly like
 *      any other commit carrying one of those flags — the new text overrides
 *      whatever `--amend` would otherwise have reused, and that is what gets
 *      scanned.
 *   5. The collected text is scanned RAW — no masking of any kind (see "NO
 *      MASKING" above). A role documenting, in a commit message, which
 *      words not to write must now spell the keyword and the reference so
 *      they never sit directly adjacent on the same line (see
 *      `denyMessage()`'s own guidance text), not rely on backtick quoting to
 *      make the point safely.
 *
 * What is deliberately NOT resolved to text — a decision, not a gap
 * discovered later, since the Task named these by name and asked what this
 * hook does with them:
 *
 *   - `-C <commit>`/`--reuse-message=<commit>` and `-c <commit>`/
 *     `--reedit-message=<commit>` (commit's OWN flags, not the git global
 *     `-C`/`-c` consumed in step 1 above — position, not spelling, tells
 *     them apart, same discipline `glab-identity.cjs` already uses for its
 *     own exception list) both reuse an EXISTING commit's message rather
 *     than introducing new text on the command line — `-C` verbatim, `-c`
 *     via an editor pre-filled from it. Neither is chased down (no `git log`
 *     shell-out to resolve `<commit>` to text): the text already exists
 *     somewhere in history, was itself typed (and, if this hook was already
 *     active then, already scanned) at the point it was first committed, and
 *     the after-commit channels (`mr_merge`, the CI guard) remain the
 *     backstop for whatever the final result is.
 *   - `--fixup[=<commit>]` (with or without `--edit`/`-e`) likewise reuses
 *     or edits an existing commit's subject rather than introducing text
 *     typed fresh on this command line.
 *   - `--amend` with NO message-carrying flag at all, or a bare `git commit`
 *     with nothing recognized in step 2 above, hands control to an
 *     interactive editor. This hook cannot see what the editor produces —
 *     that text does not exist as a static artifact until the (separate)
 *     editor process exits — and, in this Claude-Code/Bash-tool environment
 *     specifically, such an invocation has no real TTY to begin with and
 *     typically fails or hangs on its own rather than actually reaching a
 *     usable editor; this hook does not additionally deny the shape itself,
 *     since doing so would also block every legitimate interactive-editor
 *     commit a human operator of a consumer project might still make outside
 *     this environment. The after-commit channels are the backstop here too.
 *   - `git merge -F <file>` (a second commit-creating invocation,
 *     `.claude/field-notes.md` §8's own generic mechanic) is out of scope:
 *     this repository's own merges to its default branch happen through the
 *     GitLab merge API, performed by the Architect, never a local
 *     `git merge` (`.claude/workflow_overrides.md` §12) — there is nothing
 *     to cover in THIS project's own practice. A consumer that does merge
 *     locally is not protected by this hook for that shape; it is protected,
 *     same as every consumer, by the two after-commit channels.
 *   - `find ... -exec git commit -m "..." \;` (or `-execdir`/`-ok`/
 *     `-okdir`) — `command-resolve.cjs` does not export `find -exec` clause
 *     extraction (`gitlab-fence.cjs` keeps that one locally; it is a
 *     structurally different, `find`-specific shape, not part of the
 *     "wrapper resolution" this rework shares), and this hook does not add
 *     its own copy. Not known to be how this project's own commits are ever
 *     composed; the after-commit channels remain the backstop if a consumer
 *     ever does compose one this way.
 *   - Any OTHER process launcher `command-resolve.cjs` itself does not
 *     resolve (`setsid`, `ionice`, `chrt`, `flock`, `stdbuf`, `su -c`,
 *     `sudo`, `doas`, `script -c`, `unbuffer`, GNU `parallel`, `watch`, ...),
 *     and `env -S`'s own argv-resplitting form — see that module's own
 *     header, "known, accepted gaps", for the authoritative list; not
 *     restated twice. `eval`/`exec` are NOT in this "not resolved" list any
 *     more as of #276 rework r2 — both are now resolved, see "Wrapper
 *     resolution" above.
 *   - **`eval "$cmd"`, or any other eval whose operand is a VARIABLE rather
 *     than static text** — `eval` itself IS resolved (see "Wrapper
 *     resolution" above), but only when its operands are literal command
 *     text on the line this hook actually reads; a variable reference
 *     carries no "git"/"commit" token anywhere in the STATIC text, the same
 *     "no variable expansion" limit already accepted for `curl
 *     $GITLAB_HOST/...` in `gitlab-fence.cjs`'s own header.
 *   - **A wrapper's runtime-substituted argument — most concretely `xargs
 *     -I{} sh -c "{}"` fed the real `git commit` invocation as DATA over a
 *     pipe** (e.g. `echo 'git commit -m "Fixes #123"' | xargs -I{} sh -c
 *     "{}"`), rather than as a token appearing anywhere in the wrapper's OWN
 *     argv — carries no "git"/"commit" token anywhere in the STATIC
 *     command-line text this hook (or `command-resolve.cjs`) ever reads; the
 *     actual command text is assembled by `xargs` itself, per stdin line, at
 *     a point no `PreToolUse` hook observes. Regression-locked as an
 *     accepted-allow case in `tests/hook-tokenizers.test.sh` (the same
 *     "cannot see data flowing through a pipe" limit `-F -` already accepts
 *     for stdin, one level up — see `command-resolve.cjs`'s own header for
 *     the fuller account).
 *
 * Module load failure — fail CLOSED for the tokenizer/resolver, but a
 * NARROWER closed set than `gitlab-fence.cjs`'s own (#276 rework r2; see
 * that hook's own header, "Module load failure — fail CLOSED", for the full
 * account of the shared finding). A rework-round Reviewer pass measured,
 * live, that deleting or corrupting `tooling/hooks/command-resolve.cjs` did
 * not merely disable this hook's own wrapper cases — it disabled the WHOLE
 * hook silently: `main()`'s own `!shellTokenize || !commandResolve` guard
 * used to return `allow()`, so `git commit -m "Fixes #123"` reached `allow`
 * exactly like an ordinary, clean commit would have. `main()` now denies any
 * command whose raw text names the word `commit` (`MODULE_LOAD_FAILURE_MESSAGE`
 * below) whenever either module is `null` — narrower than "every Bash
 * command" (`gitlab-fence.cjs`'s own choice) because THIS hook's own checks
 * are already scoped to one subcommand family, `git commit`, not to Bash as
 * a whole; denying every unrelated Bash command too would be collateral
 * this hook's own scope does not call for. The raw `\bcommit\b` scan is
 * deliberately crude (no attempt to re-derive `resolveCommand()`/
 * `findCommitArgs()` by hand without the module that computes them — see
 * `gitlab-fence.cjs`'s own header for why that would be the same
 * hand-derived-second-copy defect this file's whole "Wrapper resolution"
 * section exists to avoid): it over-denies (an unrelated command that
 * merely MENTIONS the word "commit" in a comment or argument is denied too,
 * while this degraded state lasts).
 *
 * **Quote-split forms — closed at #276 rework r3, measured, not merely
 * argued.** The scan above runs against `stripQuotesForDegradedScan(command)`
 * (below this comment block), not the raw `command` text directly, because a
 * rework-round Reviewer pass measured, live, that real bash executes
 * `git com''mit -m 'Fixes #123'` as a genuine `git commit` (`git
 * com''mit --help` opens git-commit's own help, exit 0; `git com''mit
 * --allow-empty -m test` creates a real commit) — but the raw command text
 * holds no contiguous substring `commit`, so the un-neutralized scan this
 * degraded path used to run allowed it straight through, contradicting the
 * "never under-denies a real `git commit`" claim this paragraph used to make.
 * `stripQuotesForDegradedScan()` deletes every bare `'`/`"` byte from the
 * text before the `\bcommit\b` test — mirroring what the shell itself does
 * when quoted and unquoted segments sit adjacent with no separating
 * whitespace — so `com''mit`, `com""mit` and `co"mm"it` alike read as the
 * single word `commit` for this scan, exactly like the tokenizer-backed path
 * above already recognized them. **What is still true, stated so the claim
 * does not overreach again:** this is a byte-level strip, not a parser — it
 * does not track quote nesting or type-matching, and it does NOT close every
 * way bash can splice the letters of `commit` apart. Left uncaught, named
 * rather than rounded up into "never under-denies": a backslash-escaped
 * letter split (`com\mit`) and a command- or parameter-substitution split
 * (`co$()mmit`, `co${x}mmit`, `` co`  `mmit ``). Any of those, in this
 * degraded state only, can still under-deny a real `git commit` — the
 * tokenizer-backed path (modules intact) has never had this gap, for any of
 * these forms, because `shellTokenize` performs genuine word-joining rather
 * than a textual strip.
 * A consumer that needs the degraded path to be airtight against these
 * residual forms has one real fix: restore `command-resolve.cjs` and
 * `shell-tokenize.cjs` so the tokenizer-backed path runs instead of this one.
 *
 * Fail-open on every other unexpected path — same discipline as the rest of
 * this hook family (`session-hygiene.cjs`, `glab-identity.cjs`,
 * `bash-host-guard.cjs`, `gitlab-fence.cjs`, `gitlab-secrets-file-fence.cjs`):
 * wrong tool, malformed stdin, the closing-keywords module failing to load,
 * `closing-keyword-guard.sh` itself being missing, unreadable or malformed
 * (`buildHitRegex()` throwing `ClosingKeywordSourceError` — including the
 * case its own control-set validation catches: KEYWORD_RE/REF_RE that parsed
 * but stopped recognizing their own canonical examples), or an exception
 * anywhere in this hook's own matching logic. A guard that can itself block
 * every `git commit` in a session over its own bug is worse than the four
 * rewritten-history incidents it exists to reduce the frequency of — EXCEPT
 * for the tokenizer/resolver leg immediately above, where the opposite
 * failure direction is the one that actually defeats this hook's own
 * purpose.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const CYGPATH_TIMEOUT_MS = 5000;

let shellTokenize;
try {
  shellTokenize = require('./shell-tokenize.cjs');
} catch {
  shellTokenize = null;
}

// Wrapper resolution — SHARED with gitlab-fence.cjs, see the header
// comment above ("Wrapper resolution — SHARED with gitlab-fence.cjs").
// `require()`d the same defensive way as shellTokenize, but as of #276
// rework r2 the FAILURE DIRECTION on either being null is CLOSED, not
// open — see main()'s own check below and the header comment, "Module
// load failure — fail CLOSED".
let commandResolve;
try {
  commandResolve = require('./command-resolve.cjs');
} catch {
  commandResolve = null;
}

// tooling/hooks/ -> tooling/ -> mcp-gitlab/tools/lib/closing-keywords.cjs —
// the SAME relative distance in both the source tree and a consumer's
// vendored .claude/tooling/ copy (see this file's own header, "Reused,
// never restated").
let closingKeywords;
try {
  closingKeywords = require(path.join('..', 'mcp-gitlab', 'tools', 'lib', 'closing-keywords.cjs'));
} catch {
  closingKeywords = null;
}

// #691 — the shared non-Latin-script test (see its own header; also used by
// `mr_create`/`mr_update`). Missing library: that one leg fails open.
let nonLatinScript;
try {
  nonLatinScript = require(path.join('..', 'mcp-gitlab', 'tools', 'lib', 'non-latin-script.cjs'));
} catch {
  nonLatinScript = null;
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
      ruleHitJournal.record({ source: 'commit-message-guard', rule: 'commit-message-guard:' + rule, kind: 'deny', payload });
    }
  } catch {
    // never let journaling affect the verdict
  }
}

function allow() {
  // #1240: the command was judged under the new tokenizer reading; judge it under the master reading too (a deny there
  // exits), then allow. See shell-tokenize.cjs, "TWO READINGS".
  if (shellTokenize) shellTokenize.nextReading(main, denyOnPowerShellError);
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

/**
 * Walks `commitArgs` (the words after the `commit` subcommand itself) and
 * returns the ordered list of `{source: 'inline'|'file', value}` message
 * fragments it statically recognizes — see the header comment's "recognized
 * shape" list, item 2, for exactly which flags contribute one and which
 * (deliberately) do not.
 */
function collectMessageFragments(commitArgs) {
  const messages = [];
  let i = 0;
  while (i < commitArgs.length) {
    const t = commitArgs[i];

    if (t === '-m' || t === '--message') {
      if (i + 1 < commitArgs.length) messages.push({ source: 'inline', value: commitArgs[i + 1] });
      i += 2;
      continue;
    }
    if (t.startsWith('--message=')) {
      messages.push({ source: 'inline', value: t.slice('--message='.length) });
      i += 1;
      continue;
    }
    if (t.startsWith('-m') && t.length > 2) {
      messages.push({ source: 'inline', value: t.slice(2) });
      i += 1;
      continue;
    }

    if (t === '-F' || t === '--file') {
      if (i + 1 < commitArgs.length) messages.push({ source: 'file', value: commitArgs[i + 1] });
      i += 2;
      continue;
    }
    if (t.startsWith('--file=')) {
      messages.push({ source: 'file', value: t.slice('--file='.length) });
      i += 1;
      continue;
    }
    if (t.startsWith('-F') && t.length > 2) {
      messages.push({ source: 'file', value: t.slice(2) });
      i += 1;
      continue;
    }

    // The one explicitly special-cased bundled short form (header comment,
    // item 2): `-am` == `-a` (boolean) + `-m <next token>`.
    if (t === '-am') {
      if (i + 1 < commitArgs.length) messages.push({ source: 'inline', value: commitArgs[i + 1] });
      i += 2;
      continue;
    }

    // -C/--reuse-message, -c/--reedit-message, --fixup: deliberately not
    // resolved to text (header comment, "NOT resolved" list) — skip past
    // them (best-effort, including their value token where the shape is a
    // known two-token or `=`-attached form) without contributing a message.
    if (t === '-C' || t === '-c' || t === '--reuse-message' || t === '--reedit-message' || t === '--fixup') {
      i += 2;
      continue;
    }
    if (
      t.startsWith('--reuse-message=') ||
      t.startsWith('--reedit-message=') ||
      t.startsWith('--fixup=') ||
      (t.startsWith('-C') && t.length > 2) ||
      (t.startsWith('-c') && t.length > 2)
    ) {
      i += 1;
      continue;
    }

    i += 1; // any other flag/word: best-effort skip
  }
  return messages;
}

/**
 * Resolves the index, among `gitArgs` (the words after the `git` token
 * itself, already past any wrapper), past `git`'s own GLOBAL options
 * (`-C <path>`, `-c <name=value>`, a self-contained `--foo=bar`, or any
 * other best-effort-skipped `-`-prefixed token) up to and including the
 * literal word `commit` — returning the commit's OWN argument list, or
 * `null` when the first non-option word is not literally `commit`
 * (including when nothing recognizable follows at all). See the header
 * comment's "recognized shape" list, item 1 — deliberately narrow, fails
 * open (returns null) on anything it does not recognize.
 */
function findCommitArgs(gitArgs) {
  let i = 0;
  while (i < gitArgs.length) {
    const t = gitArgs[i];
    if (t === '-C' || t === '-c') {
      i += 2; // a two-token global option: the flag and its value
      continue;
    }
    if (t.startsWith('--') && t.includes('=')) {
      i += 1; // a self-contained `--foo=bar` token
      continue;
    }
    if (t.startsWith('-')) {
      i += 1; // any other single-token global flag — best-effort skip
      continue;
    }
    break; // first non-dash token: the subcommand candidate
  }
  if (i >= gitArgs.length || gitArgs[i] !== 'commit') return null;
  return gitArgs.slice(i + 1);
}

/**
 * Best-effort `cygpath -w <p>` — understands the FULL MSYS mount table
 * (drive letters, AND a special mount like `/tmp`, which is not a
 * drive-letter shape at all and the fallback regex below cannot handle).
 * Returns `null`, never throws, when `cygpath` is not on `PATH` or fails for
 * any other reason — the caller falls back to the narrower heuristic.
 */
function tryCygpathW(p) {
  try {
    const out = execFileSync('cygpath', ['-w', p], {
      stdio: ['ignore', 'pipe', 'ignore'],
      // A hung cygpath must not hang the hook; a timeout throws into the catch
      // below and the caller takes the drive-letter fallback (same bound as
      // the git calls in this hook family).
      timeout: CYGPATH_TIMEOUT_MS,
    }).toString();
    const trimmed = out.replace(/\r?\n$/, '');
    return trimmed === '' ? null : trimmed;
  } catch {
    return null;
  }
}

/**
 * Translates an MSYS-style absolute path (`/c/dev/...`, or a special mount
 * like `/tmp/...`, the forms this project's own Bash-tool command lines
 * actually use on Windows) to its native form (`C:/dev/...`) so Node's own
 * `fs` module — which does not understand MSYS notation — can read it. A
 * no-op off Windows and for a relative path (resolved later against an
 * already-native cwd instead). Tries `cygpath -w` first (the correct,
 * general translation — it understands the real MSYS mount table, not just
 * drive letters); on any failure (not on `PATH`, or a shape it also cannot
 * resolve) falls back to a single-drive-letter regex
 * (`/c/dev/...` -> `C:/dev/...`) — still a bounded heuristic, not a full
 * MSYS path-translation layer: a genuine UNC path, a WSL-style
 * `/mnt/c/...` path, or any OTHER special mount besides a plain drive
 * letter is left unchanged by this fallback leg specifically (see the
 * header comment's item 3).
 */
function toNativePath(p) {
  if (process.platform !== 'win32') return p;
  if (!p.startsWith('/')) return p;
  const viaCygpath = tryCygpathW(p);
  if (viaCygpath !== null) return viaCygpath;
  const m = /^\/([A-Za-z])(\/.*)?$/.exec(p);
  if (!m) return p;
  return m[1].toUpperCase() + ':' + (m[2] || '/');
}

/**
 * Reads a `-F`/`--file` message fragment off disk, resolved against
 * `cwdInput` (the hook payload's own `cwd`, already validated non-empty by
 * the caller). Returns `null` — never throws — for `-F -` (stdin, never
 * read, see header comment) or any path this hook cannot resolve or read;
 * the caller treats `null` as "not scanned", not as a denial.
 */
function readMessageFile(candidate, cwdInput) {
  if (candidate === '-') return null;
  const nativeCwd = toNativePath(cwdInput);
  const nativeCandidate = toNativePath(candidate);
  const resolved = path.resolve(nativeCwd, nativeCandidate);
  try {
    return fs.readFileSync(resolved, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Reads a `>`/`>>` redirect TARGET off the end of `words` (a here-doc's own
 * `precedingWords`, see `shell-tokenize.cjs`'s header, "Here-doc body
 * SURFACING, whole") — the last recognized `>`/`>>` shape wins, matching
 * real shell semantics where the LAST redirect for a given fd is the one
 * that takes effect. Recognizes both the separated form (`>` / `>>` as its
 * own word, target the NEXT word) and the attached form with no
 * intervening space (`>file`, `>>file`, target the remainder of that SAME
 * word) — both forms this project's own recommended idiom
 * (`.claude/field-notes.md` §8) and ordinary shell usage produce. Returns
 * `null` when no recognized redirect shape is present at all — this
 * function has no concept of a file-descriptor-prefixed redirect (`2>file`)
 * or of any other shell construct; a genuinely more exotic redirect shape
 * is simply not matched, the fail-open direction for THIS helper (the
 * caller's own disk-read fallback remains the backstop either way).
 */
function extractHeredocRedirectTarget(words) {
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i];
    if (w === '>' || w === '>>') {
      return i + 1 < words.length ? words[i + 1] : null;
    }
    if (w.startsWith('>>') && w.length > 2) return w.slice(2);
    if (w.startsWith('>') && w.length > 1) return w.slice(1);
  }
  return null;
}

/**
 * Finds the here-doc among `heredocs` (one tokenize() level's own
 * `collectHeredocs()` output) whose OWN redirect target
 * (`extractHeredocRedirectTarget()` of its `precedingWords`) is the EXACT
 * SAME literal text as `targetCandidate` (a `-F`/`--file` argument's own
 * value) — see the header comment, "Heredoc-fed -F <file> resolution
 * (#357)", for the full account, including why literal (unresolved) text
 * matching is the right comparison here. Scans from the END so that when
 * more than one here-doc targets the same literal path, the LAST one
 * (encounter order) wins, matching real "last write wins" `>` truncation
 * semantics. Returns the matching heredoc record, or `null`.
 */
function findHeredocBodyForTarget(heredocs, targetCandidate) {
  for (let i = heredocs.length - 1; i >= 0; i--) {
    const target = extractHeredocRedirectTarget(heredocs[i].precedingWords || []);
    if (target !== null && target === targetCandidate) return heredocs[i];
  }
  return null;
}

function denyMessage(hitLine, source) {
  const howText =
    source === 'file'
      ? 'the message file passed via `-F`/`--file`'
      : source === 'heredoc'
        ? 'the here-doc body that would populate the `-F`/`--file` message file once this command ' +
          'actually runs (#357 — resolved from the command string itself, before the file exists on disk)'
        : 'the `-m`/`--message` text';
  return (
    '**Blocked: `git commit` message carries a closing-keyword reference.** ' +
    'A closing keyword next to an item reference ("Closes #N", "Fixes #N", "Resolves #N", ' +
    '"Implements #N") auto-closes whatever item it names the instant this commit lands on the ' +
    'default branch, through the commit-message channel GitLab scans independently of the MR ' +
    'title/description, AS RAW TEXT — never through a Markdown renderer, so a backtick-quoted ' +
    '`code span` does NOT protect a closing reference here the way it would in an MR description ' +
    '(`.claude/workflow.md` §6; measured live on this project\'s own ' +
    'GitLab CE instance — a backtick-wrapped keyword+reference in a commit message closed the ' +
    'issue it named). Found in ' +
    howText +
    ': ' +
    hitLine.trim() +
    '. This hook does not distinguish "real intent" from "documenting which words not to write" — ' +
    'quoting, with or without backticks, is never an exemption. Reference the item without the ' +
    'keyword and reference sitting adjacent: either split the keyword so it is not a live match ' +
    '(e.g. "Close" + "s #N"), or reference the item as a plain `#N` (or "Part of #N") with no ' +
    'closing keyword before it, then retry the commit.'
  );
}

// #691 — one fix for all three new refusals, stated in each denial.
const WRITE_TO_FILE_FIX =
  'Write the commit message in English to a file outside every worktree (OS temp directory) and ' +
  'remove it after the commit, e.g. ' +
  '`m=$(mktemp); printf \'%s\\n\' \'Subject\' > "$m"; git commit -F "$m"; rm -f "$m"`.';

// The PowerShell tool's own answer (#903): the Bash example above does not run
// there, and a here-string is exactly what the PowerShell caller reached for.
const PS_WRITE_TO_FILE_FIX =
  'Write the commit message in English to a file outside every worktree (the OS temp directory) with the ' +
  '`Write` tool, run `git commit -F <file>`, then remove the file after the commit.';

function nonLatinDenyMessage(hit, source, fix = WRITE_TO_FILE_FIX) {
  const where =
    source === 'file'
      ? 'the message file passed via `-F`/`--file`'
      : source === 'heredoc'
        ? 'the here-doc body that populates the `-F` message file'
        : 'the `-m`/`--message` text';
  return (
    '**Blocked: `git commit` message is not English.** Commit messages are English-only ' +
    '(project language contract); found a non-Latin-script letter ' + hit.char + ' (' + hit.codePoint +
    ') on line ' + hit.line + ' of ' + where + ': ' + hit.lineText.trim() + '. Punctuation such as an ' +
    'em-dash is fine; only letters of another script are refused. ' + fix
  );
}

const HERE_STRING_DENY_MESSAGE =
  '**Blocked: `git commit` message passed as a PowerShell here-string (an @-quote block).** ' +
  'Through the POSIX Bash tool the here-string markers are not interpreted and the commit gets a wrong ' +
  'subject (a literal `@` line). ' + WRITE_TO_FILE_FIX;

const PS_HERE_STRING_DENY_MESSAGE =
  '**Blocked: `git commit` message passed as a PowerShell here-string (an @-quote block).** ' +
  'This project refuses a here-string as a commit message on every shell; a commit message goes in a file. ' +
  PS_WRITE_TO_FILE_FIX;

const STDIN_FILE_DENY_MESSAGE =
  '**Blocked: `git commit -F -` (message from stdin).** The form fails in this environment and this ' +
  'check cannot see what would be piped in. ' + WRITE_TO_FILE_FIX;

const PS_STDIN_FILE_DENY_MESSAGE =
  '**Blocked: `git commit -F -` (message from stdin).** This check cannot see what would be piped in. ' +
  PS_WRITE_TO_FILE_FIX;

// A here-string value as the tokenizer leaves it: opens with `@` and ends
// with `@`, each separated from the body by a line break.
function isHereStringValue(value) {
  return typeof value === 'string' && /^@[\r\n]/.test(value) && /[\r\n]@$/.test(value);
}

// #276 rework r2 — see the header comment, "Module load failure — fail
// CLOSED", and the require block above.
const MODULE_LOAD_FAILURE_MESSAGE =
  '**Blocked: this project\'s commit-time closing-keyword check could not load.** ' +
  '`tooling/hooks/shell-tokenize.cjs` and/or `tooling/hooks/command-resolve.cjs` — the shared modules ' +
  'this hook (`commit-message-guard.cjs`) needs to recognize a `git commit` invocation at all, wrapped ' +
  'or not — failed to `require()`. This command\'s raw text names the word `commit`, so it MIGHT be a ' +
  'commit this hook can no longer verify; a missing or corrupted shared module must not be ' +
  'indistinguishable from "checked, found no closing keyword" (`.claude/project_params.md` §4, the ' +
  '#275 lesson). Restore or fix `tooling/hooks/command-resolve.cjs` (and/or ' +
  '`tooling/hooks/shell-tokenize.cjs`) and retry — or, if this command genuinely is not a `git commit`, ' +
  'rephrase it so its text does not contain the word `commit` (this degraded-mode check has no ' +
  'tokenizer left to tell a real commit apart from an unrelated mention of the word).';

// #276 rework r3 — see the header comment, "Quote-split forms — closed at
// #276 rework r3", for the measured live proof and the residual gap list.
// Deletes every bare `'`/`"` byte so a quote-split word (`com''mit`,
// `com""mit`, `co"mm"it`) reads as one contiguous word for the raw
// `\bcommit\b` scan below, the same way the shell itself joins adjacent
// quoted/unquoted segments with no separating whitespace into one word.
// Deliberately NOT a parser: no quote-nesting/type-matching, and it does not
// undo a backslash-escaped letter split (`com\mit`) or a command/parameter-
// substitution split (`co$()mmit`, `co${x}mmit`) — see the header comment
// for the full, named list of what is still left uncaught in this degraded
// path only.
function stripQuotesForDegradedScan(text) {
  return text.replace(/['"]/g, '');
}

/**
 * Recognizes `git [<recognized global opts>] commit [<args>]` at the START
 * of `segment` and, when it matches, returns the message fragments
 * `collectMessageFragments()`/`findCommitArgs()` find in it — `null` when
 * the segment does not resolve to a `git commit` invocation at all (either
 * because it resolves to something else entirely, or because it resolves to
 * `git` but the subcommand is not `commit`).
 */
function messagesForGitCommitSegment(segment) {
  if (!commandResolve) return null;
  const { command, args } = commandResolve.resolveCommand(segment);
  if (command === null) return null;
  if (shellTokenize.commandBasename(command) !== 'git') return null;
  const commitArgs = findCommitArgs(args);
  if (commitArgs === null) return null;
  return collectMessageFragments(commitArgs);
}

// A sentinel fragment pushed into `outMessages` in place of actually
// recursing, once `MAX_RECURSION_DEPTH` is reached with wrapped content
// still left uninspected (a `-c`/`eval` string, or a substitution body) —
// see command-resolve.cjs's own header, "Recursion bound — fail CLOSED, not
// open", for the full decision. This hook's own shape does not return a
// deny verdict AT the recursion checkpoint the way `gitlab-fence.cjs`'s
// `checkSegment()` does — it only ever ACCUMULATES fragments, deferring
// every deny decision to `main()`'s own closing-keyword scan over
// `outMessages` — so the bound is signalled the same way: as one more
// fragment `main()` recognizes and denies on sight, before it ever reaches
// the closing-keyword regex, precisely because content that could not be
// inspected might carry a closing keyword this hook can no longer rule out.
const RECURSION_BOUND_FRAGMENT = { source: 'recursion-bound', value: null };

/**
 * Walks every segment of `commandText`, collecting every `git commit`
 * message fragment found — directly, or nested inside a `sh -c`/`bash -c`
 * (or `zsh`/`ksh`/`dash -c`) wrapper's own inner string, or an `eval`
 * wrapper's own joined operand string (#276 rework r2), recursively, up to
 * `MAX_RECURSION_DEPTH` (shared with `gitlab-fence.cjs`'s own bound, see the
 * header comment's "Wrapper resolution"). Every wrapper OTHER than these two
 * STRING-shaped ones is already resolved in a single step by
 * `commandResolve.resolveCommand()` inside `messagesForGitCommitSegment()`
 * (env, a chained `env env`, `nice`/`nohup`/`command`/`xargs`/`timeout`/
 * `exec`, a bare `(...)` subshell) — this function's own recursion exists
 * ONLY for the shell-`-c` and `eval` cases, because those are the shapes
 * whose wrapped content is a STRING that itself needs re-tokenizing, not a
 * single already-tokenized segment `resolveCommand()` can unwrap in place.
 * Appends every fragment found into `outMessages` (mutated in place,
 * matching the accumulation style this hook already used before this
 * rework) — including a `RECURSION_BOUND_FRAGMENT` in place of
 * any wrapped content the bound forbids recursing into (see that constant's
 * own comment). A `-F`/`--file` fragment is resolved against the here-docs
 * THIS SAME tokenize() level surfaced (#357 — see the header comment,
 * "Heredoc-fed -F <file> resolution") before it is pushed: a match is
 * pushed as a `{source: 'heredoc', value: <body>}` fragment instead of the
 * original `{source: 'file', ...}` one, so `main()`'s own scan loop never
 * needs to touch disk for it at all. Independently of that, EVERY heredoc
 * body THIS SAME tokenize() level surfaced is also recursed into as its own
 * possible command string (#397, see the header comment "Here-doc BODY
 * recursion"), the same unconditional treatment substitution bodies already
 * get below.
 */
function collectGitCommitMessages(commandText, depth, outMessages) {
  const tokens = shellTokenize.tokenize(commandText);
  const segments = shellTokenize.groupSegments(tokens);
  const heredocs = shellTokenize.collectHeredocs(tokens);

  for (const segment of segments) {
    const fragments = messagesForGitCommitSegment(segment);
    if (fragments !== null) {
      for (const frag of fragments) {
        if (frag.source === 'file') {
          const hd = findHeredocBodyForTarget(heredocs, frag.value);
          if (hd) {
            outMessages.push({ source: 'heredoc', value: hd.body });
            continue;
          }
        }
        outMessages.push(frag);
      }
      continue;
    }

    const { command, args } = commandResolve.resolveCommand(segment);
    if (command === null) continue;
    const base = shellTokenize.commandBasename(command);

    if (commandResolve.SHELL_WRAPPERS.has(base)) {
      const cIdx = commandResolve.findShellDashC(args);
      if (cIdx === -1 || cIdx + 1 >= args.length) continue;
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) {
        outMessages.push(RECURSION_BOUND_FRAGMENT);
        continue;
      }
      collectGitCommitMessages(args[cIdx + 1], depth + 1, outMessages);
      continue;
    }

    if (commandResolve.EVAL_WRAPPERS.has(base)) {
      const evalString = commandResolve.evalOperandString(args);
      if (evalString === null) continue;
      if (depth >= commandResolve.MAX_RECURSION_DEPTH) {
        outMessages.push(RECURSION_BOUND_FRAGMENT);
        continue;
      }
      collectGitCommitMessages(evalString, depth + 1, outMessages);
    }
  }

  // #316 — recursively scan every $(...)/backtick substitution body THIS
  // level's own tokenize() pass surfaced, through this SAME function (never
  // a second, parallel scan) — a `git commit ...` hidden inside a
  // substitution is exactly as real as one inside a `-c`/`eval` string
  // above. #397 adds every here-doc BODY from the SAME `heredocs` array
  // already computed above (never a second `collectHeredocs()` call) —
  // a `git commit ...` fed to a shell's own stdin via `sh <<EOF ... EOF`
  // (no `-c` anywhere, so the SHELL_WRAPPERS recursion above never sees it)
  // is exactly as real as one inside a substitution. Combined under ONE
  // bound check (mirroring gitlab-fence.cjs/git-bans-guard.cjs exactly):
  // fail CLOSED, not open, once the bound is reached with EITHER shape of
  // body still left uninspected (`RECURSION_BOUND_FRAGMENT`, same as the
  // `-c`/`eval` cases above); when neither is present at this level at all,
  // hitting the bound signals nothing, there is simply nothing left
  // uninspected.
  const substitutions = shellTokenize.collectSubstitutions(tokens);
  if (substitutions.length > 0 || heredocs.length > 0) {
    if (depth >= commandResolve.MAX_RECURSION_DEPTH) {
      outMessages.push(RECURSION_BOUND_FRAGMENT);
    } else {
      for (const body of substitutions) {
        collectGitCommitMessages(body, depth + 1, outMessages);
      }
      for (const heredoc of heredocs) {
        collectGitCommitMessages(heredoc.body, depth + 1, outMessages);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// PowerShell calls (#903). The same message rules as the Bash path, on the
// `git commit` commands the shared PowerShell tokenizer resolves (`git`,
// `& git`, `Start-Process git`, `git.exe`); `-m` text arrives with PowerShell
// quoting already resolved (single quotes, double quotes, backtick escapes).
// A command the tokenizer cannot analyse, a missing shared module and any
// error on this path are DENIED - the opposite of the Bash path's fail-open.
// ---------------------------------------------------------------------------

const PS_LOAD_FAILURE_MESSAGE =
  '**Blocked: this PowerShell command could not be checked.** `tooling/hooks/powershell-guard.cjs` (the ' +
  'shared PowerShell support of commit-message-guard) failed to load, and a PowerShell call is refused when ' +
  'it cannot be analysed. Restore the file and retry, or use the Bash tool.';

// A PowerShell here-string in the SOURCE text of a word: `@'` or `@"` and a line
// break, at the word start or after the glue that can precede it (`--message=`,
// `(`, an array comma, `:`), so `--message=@'`, `-m (@'` and an element of an
// `-ArgumentList` array are all seen.
const HERE_STRING_SOURCE_RE = /(^|[=(,:\s])@['"‘’“”][ \t]*\r?\n/;

function loadPowershellGuard() {
  try {
    return require('./powershell-guard.cjs');
  } catch {
    return null;
  }
}

/**
 * Collects the message fragments of every `git commit` in a PowerShell
 * command into `outMessages`. Returns null, or `{ message }` for an unanalysable-command deny.
 */
function collectPowerShellMessages(psGuard, commandText, outMessages) {
  const analysis = psGuard.analyse(commandText);
  if (!analysis.ok) {
    return {
      message: psGuard.unanalysableMessage('commit-message-guard', 'a `git commit` message with a closing keyword, a non-Latin letter, a here-string or a stdin source', analysis.reason),
    };
  }
  for (const cmd of analysis.commands) {
    if (cmd.base !== 'git') continue;
    const commitArgs = findCommitArgs(cmd.args);
    if (commitArgs === null) continue;
    // The tokenizer returns a here-string's BODY; its markers survive only in the source words.
    if (cmd.raw.some((w) => HERE_STRING_SOURCE_RE.test(w))) outMessages.push({ source: 'here-string', value: null });
    for (const frag of collectMessageFragments(commitArgs)) outMessages.push(frag);
  }
  // A `bash -c` string inside the PowerShell text: the Bash pipeline.
  for (const nested of analysis.nested) {
    if (!shellTokenize || !commandResolve) {
      return {
        message: psGuard.unanalysableMessage('commit-message-guard', 'a `git commit` message', 'a nested shell string and the Bash tokenizer is missing'),
      };
    }
    collectGitCommitMessages(nested.command, 1, outMessages);
  }
  return null;
}

// Set by main() once the payload is a PowerShell call, so the last-resort catch below denies.
let onPowerShellPath = false;

function main() {
  let input;
  try {
    input = JSON.parse(readStdin());
  } catch {
    return allow();
  }

  const toolName = input && input.tool_name;
  const isPs = typeof toolName === 'string' && toolName.toLowerCase() === 'powershell';
  if (toolName !== 'Bash' && !isPs) return allow();
  onPowerShellPath = isPs;

  const command = input && input.tool_input && input.tool_input.command;
  if (typeof command !== 'string' || command.trim() === '') return allow();

  let psGuard = null;
  if (isPs) {
    psGuard = loadPowershellGuard();
    if (!psGuard) return deny(PS_LOAD_FAILURE_MESSAGE, 'powershell-module-load-failure', input);
  }

  // #276 rework r2 — fail CLOSED, not open, when the tokenizer/resolver
  // modules are missing (see the header comment, "Module load failure —
  // fail CLOSED"): without them this hook cannot recognize a `git commit`
  // invocation AT ALL, wrapped or not, so it can no longer tell a real
  // commit apart from anything else. Unlike gitlab-fence.cjs (every check
  // it makes applies to every Bash command), THIS hook's own scope is
  // narrower — only a `git commit`-shaped invocation is ever denied — so
  // the closed set here is narrower too: a crude, dependency-free literal
  // scan for the whole word "commit" (deliberately NOT an attempt to
  // re-derive resolveCommand()/findCommitArgs() by hand without the module
  // that computes them — the same hand-derived-second-copy defect
  // gitlab-fence.cjs's own header already rejects) decides whether this
  // command MIGHT be a commit this hook can no longer verify. The scan runs
  // against stripQuotesForDegradedScan(command), not the raw text directly
  // — #276 rework r3, see the header comment "Quote-split forms — closed at
  // #276 rework r3" for why and for the residual gaps this strip still
  // leaves named, not overstated. A command with no "commit" word at all,
  // even after that strip, stays allowed — this hook was never going to
  // deny it anyway, module or no module.
  // (The PowerShell path needs the Bash modules only for a nested `bash -c`
  // string, which it checks itself.)
  if (!isPs && (!shellTokenize || !commandResolve)) {
    if (/\bcommit\b/.test(stripQuotesForDegradedScan(command))) return deny(MODULE_LOAD_FAILURE_MESSAGE, 'module-load-failure', input);
    return allow();
  }

  const cwdInput =
    (typeof input.cwd === 'string' && input.cwd !== '' && input.cwd) ||
    process.env.CLAUDE_PROJECT_DIR ||
    process.cwd();

  const allMessages = [];
  if (isPs) {
    let psDeny;
    try {
      psDeny = collectPowerShellMessages(psGuard, command, allMessages);
    } catch {
      // The PowerShell failure direction is deny, never the outer catch's allow.
      psDeny = {
        message: psGuard.unanalysableMessage('commit-message-guard', 'a `git commit` message', 'internal error'),
      };
    }
    if (psDeny !== null) return deny(psDeny.message, 'powershell-unanalysable', input);
  } else {
    collectGitCommitMessages(command, 0, allMessages);
  }
  const hereStringMessage = isPs ? PS_HERE_STRING_DENY_MESSAGE : HERE_STRING_DENY_MESSAGE;
  const stdinMessage = isPs ? PS_STDIN_FILE_DENY_MESSAGE : STDIN_FILE_DENY_MESSAGE;
  const writeFix = isPs ? PS_WRITE_TO_FILE_FIX : WRITE_TO_FILE_FIX;

  // Fail CLOSED, not open: a RECURSION_BOUND_FRAGMENT means content
  // this command genuinely carries (a `-c`/`eval` string, or a substitution
  // body) was left uninspected because it nests deeper than
  // MAX_RECURSION_DEPTH — this hook can no longer rule out a closing
  // keyword hiding in there, so it denies BEFORE the closing-keyword scan
  // below, regardless of what (if anything) that scan would otherwise find.
  // Checked ahead of the `allMessages.length === 0` shortcut immediately
  // below, deliberately: a command that is ENTIRELY unresolvable content
  // (no directly-visible `git commit` at all, only a wrapper nested past
  // the bound) must still deny, not fall through as "no messages found".
  if (allMessages.some((frag) => frag.source === 'recursion-bound')) {
    return deny(commandResolve.RECURSION_BOUND_DENY_MESSAGE, 'recursion-bound', input);
  }

  if (allMessages.length === 0) return allow();

  // #691 — the three language/form refusals run first and need no
  // closing-keyword machinery (see the header comment).
  for (const frag of allMessages) {
    if (frag.source === 'file' && frag.value === '-') return deny(stdinMessage, 'stdin-message-file', input);
    if (frag.source === 'here-string') return deny(hereStringMessage, 'here-string-message', input);
    if (frag.source === 'inline' && isHereStringValue(frag.value)) return deny(hereStringMessage, 'here-string-message', input);
    if (!nonLatinScript) continue;
    const msgText =
      frag.source === 'inline' || frag.source === 'heredoc' ? frag.value : readMessageFile(frag.value, cwdInput);
    if (msgText === null || msgText === undefined) continue;
    const hit = nonLatinScript.findNonLatinLetter(msgText);
    if (hit) return deny(nonLatinDenyMessage(hit, frag.source, writeFix), 'non-latin-message', input);
  }

  // closingKeywords missing: the closing-keyword leg alone is skipped
  // (header comment, "Fail-open on every unexpected path").
  if (!closingKeywords) return allow();

  let regex;
  try {
    regex = closingKeywords.buildHitRegex();
  } catch {
    // closing-keyword-guard.sh missing/unreadable/malformed, or its derived
    // pattern failed its own control-set validation — fail open, same
    // discipline as the rest of this hook family (header comment).
    return allow();
  }

  for (const frag of allMessages) {
    // #357 — a 'heredoc' fragment already carries the resolved body text
    // (see collectGitCommitMessages()'s own comment); only a 'file'
    // fragment still needs a disk read.
    const text =
      frag.source === 'inline' || frag.source === 'heredoc' ? frag.value : readMessageFile(frag.value, cwdInput);
    if (text === null || text === undefined) continue; // unreadable file / stdin — not scanned
    // Scanned RAW — no masking of any kind (see the header comment, "NO
    // MASKING", for why the former backtick-span exemption was removed).
    const hit = closingKeywords.findHit(regex, text);
    if (hit) return deny(denyMessage(hit, frag.source), 'closing-keyword', input);
  }

  return allow();
}

// The PowerShell path fails CLOSED (#903): an unexpected error there is a deny. Also the handler for an error in the
// guard's re-run under the master tokenizer reading (shell-tokenize.cjs, "TWO READINGS"), so that error ends as it does on master.
function denyOnPowerShellError() {
  if (onPowerShellPath) {
    deny(
      '**Blocked: this PowerShell command could not be checked (internal error in commit-message-guard).** ' +
        'Rephrase it as a plain command with literal arguments, or use the Bash tool.',
      'powershell-unanalysable',
    );
  }
}

try {
  main();
} catch {
  denyOnPowerShellError();
  // Fail-open on any other unexpected error — same discipline as the rest of this
  // hook family: a broken guard must never block every `git commit`.
  allow();
}

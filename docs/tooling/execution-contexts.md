### TOOL-CTX-1 — Every root-level tooling script that a session or CI can run declares who may run it in a Classified marker in its own header
- **kind:** req
- **depends:** TOOL-CTX-9
- **assets:** docs/assets/tooling/classified-marker.txt

The marker is `Classified <bucket>[ (<detail>)], Task #<iid> — <reason>.` inside the top-of-file header comment of each runnable root-level `tooling/*.sh` and `tooling/*.cjs`.
A library module that is only `require()`d by other code carries none (`tooling/transcript-message-cache.cjs`, required by `tooling/mcp-gitlab/tools/lib/token-split-resolve.cjs`); an unmarked script is denied when it is invoked (TOOL-CTX-9). Nothing checks that every file of the directory has a marker.
`<bucket>` is one of six closed words: `human-only`, `agent-facing`, `ci-only`, `hybrid`, `vendoring-engine`, `architect-only`; the parenthetical detail is for humans, the Task number is provenance only.
The marker lives in `.sh`/`.cjs` headers, never in a vendored `.md` file.

### TOOL-CTX-2 — The marker matcher is anchored to the six bucket words so unrelated Classified text never matches
- **kind:** req
- **assets:** docs/assets/tooling/classified-marker.txt

Both matchers use the same six bucket words, anchored on the word `Classified` plus a bucket, but they are not identical: `tooling/hooks/script-allowlist-guard.cjs` uses `/Classified\s+(...)\b/` (any whitespace run, trailing word boundary) and `scripts/check-script-api-facts-drift.cjs` uses `/Classified (...)/` (one literal space, no word boundary). A marker with two spaces, or `Classified hybridX`, is read differently by the two.
It is deliberately not a bare `Classified` grep: `tooling/merge-gate-legs.sh` carries an unrelated `Classified ENFORCED` marker (a branch-protection outcome) that a bare grep would fold into this axis.

### TOOL-CTX-3 — The script header is the source of truth for a script's bucket and no second table of buckets is kept
- **kind:** info

A table of scripts per bucket beside the code is a second copy that drifts the moment a script is added or reclassified; a change in who may run a script touches only its own header.
The hook reads the marker off each invoked script's source at run time, and the declaration checker re-greps it on every run, so neither depends on a list.
Where an explicit marker and an inferred signal (for example an `architect.pat` credential-resolution block) disagree, the explicit marker wins: it answers who is meant to run the script, while a grep hit only describes where it can run.

### TOOL-CTX-4 — The six buckets mean who runs a script: a human, an agent session, CI, both, the vendoring machinery, or only the Architect
- **kind:** info
- **depends:** TOOL-CTX-12

`human-only`: a one-shot manual step or an "MCP is down" fallback, no CI and no agent session. `agent-facing`: a role runs it directly in a session. `ci-only`: wired only in CI (for example `check-hooks-wired.cjs`). `hybrid`: has both a CI path and an agent-session path (`closing-keyword-guard.sh`, `instructions-drift.sh`, `sync-instructions.sh`).
`vendoring-engine`: machinery that runs only as a subprocess of a permitted entry point (`apply.sh`, `deep-equal.cjs`), never named as something a role runs directly.
`architect-only`: a write-capable maintenance script run by hand from the main checkout (TOOL-CTX-12).

### TOOL-CTX-5 — The tooling directory was not split physically by execution context because the path cost outweighed the gain
- **kind:** info
- **depends:** TOOL-CTX-1

`tooling/` is vendored by file set in every consumer's `.claude/instructions.yml`, so a move reads as a missing entry and an orphan at once and needs an adoption note.
`instructions-drift.sh` and `sync-instructions.sh` are named by literal path in `bootstrap.sh`'s generated managed-block CI jobs, so moving either needs a generator change; both are hybrid anyway.
The marker (TOOL-CTX-1) gives the allowlist hook and the declaration check the mechanical signal a directory would, with no move.

### TOOL-CTX-6 — closing-keyword-guard.sh is hybrid because it has both a CI commit scan and an Architect manual MR-text check
- **kind:** info

The CI job scans the MR's commit range in every consumer pipeline with no API call. The MR title and description channel cannot run in CI on this GitLab version (a `CI_JOB_TOKEN` sent as `PRIVATE-TOKEN` gets HTTP 404 on that endpoint), so it is a manual pre-merge check that resolves `architect.pat`/`agent.pat` the way every agent-facing script does.
Filing it CI-only would deny a documented legitimate use; filing it agent-facing would hide that CI is its dominant path.

### TOOL-CTX-7 — Hooks, the MCP server, slash commands and the scripts directory are separated by directory rather than by marker
- **kind:** info
- **depends:** TOOL-SAPI-3

`tooling/hooks/*` are wired by explicit name into `.claude/settings.json` and never invoked ad hoc; `tooling/mcp-gitlab/**` is launched by the harness's MCP config; `tooling/commands/*` has its own `bootstrap.sh` destination carve-out (`.claude/commands/`).
`scripts/` at the repository root is not vendored: it is agent-core's own release and CI-publish tier, so its path alone declares who runs it. A `scripts/*` declaration therefore carries the fixed sentinel `ci-only-by-directory` instead of a marker (TOOL-SAPI-3).

### TOOL-CTX-8 — The script allowlist hook permits agent-facing and hybrid scripts and denies human-only, ci-only, vendoring-engine and unmarked ones
- **kind:** req

`script-allowlist-guard.cjs` is a PreToolUse hook on Bash that inverts the other guards: it allows a named shape and denies the rest, including a script it has never heard of.
It governs only a `.sh`/`.cjs` file sitting directly in `tooling` or `.claude/tooling`; `tooling/hooks/**`, `tooling/mcp-gitlab/**`, `tooling/commands/**`, `scripts/**`, tests and role scratch scripts pass through unexamined.
`vendoring-engine` is denied even though legitimate, because it only runs as a subprocess of a permitted script, a call this hook never sees.

### TOOL-CTX-9 — A governed script the hook cannot read is treated as undeclared and denied
- **kind:** req

A governed path that is missing, a directory or unreadable, and a script with no `Classified` marker at all, are denied: "cannot verify" resolves to deny, never allow.
The same direction applies to `architect-only`'s cwd check: a cwd that cannot be resolved against the worktrees root counts as not provably the main checkout and is denied.
The hook itself fails open on unparsable stdin, a missing command, a library that fails to load and any exception in its own matching.

### TOOL-CTX-10 — The hook finds a governed script invoked directly, through a shell or through node, and inside wrapped command strings
- **kind:** req

Direct: the resolved command word ends in `.sh` or `.cjs`. Via `sh`/`bash`/`zsh`/`ksh`/`dash` or `node`/`nodejs`: the first non-flag argument is the candidate, except when a `-c` flag (shells) or `-e`/`--eval`/`-p`/`--print` (node) means inline text, not a file.
It recurses into `sh -c`/`bash -c`/`eval` operands, `$(...)` and backtick bodies and here-doc bodies, bounded by the shared recursion limit and failing closed at the bound.
Flag skipping is best effort, one token at a time; it is a bounded heuristic, not a shell parser.

### TOOL-CTX-11 — A relative script path is resolved against the call's effective cwd, tracked across cd and pushd, with a failed guarded cd not carried forward
- **kind:** req

The base is the payload's `cwd`, followed through `cd <dir>`/`pushd <dir>` segments of the same command line; a `cd` or `pushd` it cannot resolve (no operand, `cd -`, `cd ~...`) leaves the tracked cwd unchanged.
A segment after `||` starts from the cwd before the guarded segment, because a failed `cd` does not move the shell (assuming success would let `cd /nonexistent || cd tooling && <script>` escape).
On win32 the cwd and the base go through `native-path.cjs`'s `toNativePath()` first, since a real payload carries MSYS-form paths (`/c/dev/...`).
It does not model a subshell's cwd reverting on close, `popd` or the pushd stack.

### TOOL-CTX-12 — An architect-only script is permitted from the main checkout and denied from a linked worktree, gated on cwd and never on identity
- **kind:** req

The cwd is classified by `path.relative(<projectDir>/.claude/worktrees, cwd)`: the main-checkout root and a plain subdirectory of it are MAIN; a dispatched worktree and any sibling worktree are WORKTREE.
It works because this project isolates every dispatch (`always`) in a worktree while the Architect's interactive session runs in the main checkout, and a dispatched session's hooks run with `CLAUDE_PROJECT_DIR` pinned to the main checkout while the Bash call's `cwd` is the worktree.
The bucket is for the write-capable report-repair family that `PUT`s an already finalized `kekrop-task-report/1` note, which `agent-facing` allows too widely and `human-only` too narrowly.

### TOOL-CTX-13 — The architect-only gate does not cover a resumed dispatch that fell back to the shared main checkout
- **kind:** info

The harness's resume call carries no `isolation` argument to re-create a lost worktree, and a session that refuses to improvise one keeps working from the main checkout, where its `cwd` is byte-identical to the Architect's. No heuristic over a cwd string can tell them apart; this happened twice during the work that introduced the tier.
The guard's header states the limit in the same breath as the capability, and offers no partial mitigation, because a guard that reads as complete when it is partial is worse than none.

### TOOL-CTX-14 — An identity-based architect-only check was measured and disproven
- **kind:** info
- **depends:** TOOL-HOOKRT-4

`MCP_GITLAB_ROLE` is injected per server entry in `.mcp.json`, so it exists only inside the MCP server's own subprocess; `node -e "console.log(process.env.MCP_GITLAB_ROLE)"` from a dispatched Bash tool prints `undefined`, identically for the Architect, so the check would be a permanent no-op on the path it must police.
`CLAUDE_CODE_CHILD_SESSION` and `CLAUDE_CODE_SESSION_ID` failed the same way for another guard (TOOL-HOOKRT-4).
Identity is not a signal this harness exposes to a hook.

### TOOL-CTX-15 — A governed script is recognized in any checkout, main or linked worktree, for every bucket
- **kind:** req

A linked worktree is a full checkout: a role's `node tooling/foo.cjs` with a relative path resolves against the worktree's own copy, three segments deeper than the shape the hook first recognized, so the script fell out of "governed" before any bucket check ran.
`governedRelativePath()` also matches `.claude/worktrees/<name>/tooling/<file>` and `.claude/worktrees/<name>/.claude/tooling/<file>` and returns the display path `tooling/<file>` regardless of checkout.
This closes the reachability gap for every bucket: `human-only` and `ci-only` scripts invoked relatively from a worktree are denied, `agent-facing` and `hybrid` stay allowed.

### TOOL-CTX-16 — The allowlist hook catches confusion and drift, not a session that deliberately works around it
- **kind:** info
- **depends:** TOOL-CTX-17

It catches a role that misread an instruction, a script run out of its context, or a new script nobody classified yet. It does not catch a wrapper script, a fenced script piped into a shell's stdin from a file, a body copied into an inline `-c`/`eval` string, or a renamed copy outside the recognized directory.
No heuristic over shell text turns a scanner into a judge of intent, and the header offers no partial mitigation. The boundary that holds is the credential: a script meant for CI or a human fails from a session because it has no token (TOOL-CTX-17).
`gitlab-fence.cjs` makes the same concession for shell-variable expansion.

### TOOL-CTX-17 — Every CI-run script sits on a side that needs no PAT file or a masked CI variable, except two deliberate local fallbacks
- **kind:** info

A credential audit asked which credential each CI-run script authenticates with and whether a session can reach it: "a rule can be worked around, a missing credential cannot".
Each script uses either no token at all, or a masked and protected CI variable with no PAT-file fallback (`publish-release.sh` and `contract-check.cjs` were confirmed to fail from a session).
The exceptions are the documented local counterparts of their own CI path: `sync-instructions.sh` and `closing-keyword-guard.sh`'s MR channel resolve `architect.pat`/`agent.pat`. No overlap was found and no code changed.

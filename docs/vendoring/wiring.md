### VEN-WIRE-1 — After vendoring, bootstrap.sh wires the layer into the consumer idempotently
- **kind:** info

Wiring covers four files: the managed blocks of `.gitlab-ci.yml`, `.gitattributes` and `.gitignore` (the same marker text and one shared stripping helper, `strip_managed_block()`, that finds a stale block by marker and never by guessing at content), and the hook entries of `.claude/settings.json`.
The tooling layer is unconditional, so wiring always runs.

### VEN-WIRE-2 — The .gitlab-ci.yml managed block holds two fixed jobs and then every layer's CI fragments
- **kind:** req

The block is delimited by `# >>> agent-core managed block ...` and `# <<< agent-core managed block ...`. Fixed jobs: `instructions-drift` (runs `sh .claude/tooling/instructions-drift.sh`) and `sync-instructions` (`when: manual`, runs `bash .claude/tooling/sync-instructions.sh`).
A re-run replaces only the block and never touches the consumer's own jobs; the file is created if absent. Marker matching tolerates a CRLF-stored file, so a Windows-edited consumer does not accumulate a second block per sync.

### VEN-WIRE-3 — Layer CI fragments are spliced into the block verbatim in a deterministic order
- **kind:** req

Each fragment `<layer>/ci/*.yml` of the selected layers follows the two fixed jobs, preceded by `# --- CI fragment from layer '<layer>': <path> (spliced verbatim) ---` and otherwise emitted byte-for-byte, without reformatting or re-indentation. Order is layer order (as `# layers:` records it), then file name.
A layer with no `ci/` directory contributes nothing; dropping a layer drops its section on the next run because the block is regenerated wholesale. The layer's vendored `ci/*.yml` files are pruned by the ordinary stale-file removal.

### VEN-WIRE-4 — All jobs in the block share one stage chosen from the consumer's stages list
- **kind:** req

The stage is `verify` if the consumer's `stages:` has it, else `test`, else the first stage; `test` when there is no `stages:` key (it is in GitLab's default list). When there is no consumer YAML to pick from (file absent or only comments), the stage is `verify` and the block declares `stages:` itself.
A fragment's own `stage:` line is part of its verbatim content and is left as written.

### VEN-WIRE-5 — The managed block never emits an include project ref and the drift guard needs no network
- **kind:** info

No `include: project: ... ref:` is emitted for `instructions-drift` or for any fragment: it would be a second pin drifting from the manifest and, for a fragment, a second top-level `include:` key, a duplicate YAML key when the consumer already has one. A fragment is always spliced in, never referenced.
`sync-instructions` is the one deliberate exception that talks to the network.

### VEN-WIRE-6 — The .gitattributes block declares LF line endings so a CRLF blob cannot break a Linux CI job
- **kind:** req

The block contains `* text=auto eol=lf` and `*.sh text eol=lf`; the third line `*.bat text eol=crlf` is added only when the target tree itself contains at least one `.bat` file (case-insensitive, `.git` pruned, so a `.bat` only in history never counts).
Nothing declares a repository's line endings by default, and a single committed CRLF `.sh` breaks a Linux-image job outright.

### VEN-WIRE-7 — The .gitignore block carries six entries the instructions forbid committing
- **kind:** req

The block lists `.claude/worktrees/` (one throwaway linked worktree per dispatched sub-session), `.claude/version-check-cache.json` and its `.claude/.version-check-cache.json.*.tmp` leftover (the `version-check.cjs` hook's cache), `temp_md/`, `.claude/secrets/` and `.claude/agent_config.md`.
Without a tracked entry the only thing keeping the worktrees directory out of `git add` is the harness's per-checkout `.git/info/exclude`, absent from a fresh clone and from CI.

### VEN-WIRE-8 — Consumer content in .gitattributes and .gitignore survives byte-for-byte around the block
- **kind:** req

A consumer's own entries above the block, below it or both survive byte-for-byte, line endings included. The wiring never reads, interprets or reorders consumer content; it strips its own previous block by marker and re-appends a fresh one.
Every `awk` run on foreign content (including the blank-line-collapsing pass) is passed `-v BINMODE=3`, forcing binary I/O so a CRLF-terminated line is not rewritten to LF on Windows Git-Bash gawk; it is a no-op on Linux. Marker matching tolerates a CRLF-stored file.

### VEN-WIRE-9 — settings.json hook wiring merges with node, leaves non-canonical entries untouched and creates the file if absent
- **kind:** req

Hook entries point at the vendored `.claude/tooling/hooks/` paths and are merged with `node` (a JSON parser, not `sed`), so every other key survives. An entry already wired at any non-canonical path (an older hand-copied `.claude/hooks/...` entry included) is left untouched and reported in one summary line, never migrated or duplicated. A file that is not valid JSON or not a JSON object is refused, never overwritten.
The top-level `subagentStatusLine` is set to the vendored `subagent-status-line.cjs` when absent or already at the canonical path; any other value (a consumer's own command, or the script repointed to a non-canonical path) is kept, the latter reported.

### VEN-WIRE-10 — The wired hooks are PreToolUse guards, after-command hints and SessionStart notices
- **kind:** info

PreToolUse guards include `session-hygiene`, `glab-identity`, `bash-host-guard`, `commit-message-guard` (closing keyword in a commit message), `commit-identity-guard` (author not matching `project_params.md` section 7), `git-bans-guard` (repointing the push remote, credential-shaped arguments, force-push, `--no-verify`), `vendored-file-write-fence`, `script-allowlist-guard`, `push-credential-guard`, `gitlab-fence` and `gitlab-secrets-file-fence`.
`after-command-hints.cjs` is wired on PostToolUse and PostToolUseFailure (`Bash|PowerShell`) as one table of pattern and hint rows. SessionStart runs `version-check.cjs` (pin versus latest tag) and `parked-tasks.cjs`. The set is whatever `bootstrap.sh` wires; this list is not exhaustive.

### VEN-WIRE-11 — One guard was removed and another reduced because a PreToolUse hook cannot tell which role is acting
- **kind:** info

The acting role was resolved from the last `[Claude Log | <Role>]` transcript banner, which resolves to the orchestrating Architect from inside every dispatched sub-session. So `worktree-isolation-guard.cjs` was first reduced to an unconditional allow and then removed (the `CLAUDE_CODE_CHILD_SESSION` variable also proved set in the top-level session, and no other signal is readable by a hook).
`push-credential-guard.cjs` keeps only its leg that denies a `git push` lacking both halves of the credential-helper recipe (a leading `-c credential.helper=` reset, then a `-c credential.helper='!...'` entry); its PAT-ownership leg was removed for the same reason.

### VEN-WIRE-12 — Notification and model settings are defaulted only when the key is absent
- **kind:** req

`agentPushNotifEnabled` and `inputNeededNotifEnabled` are set to `true` and the top-level `model` to `"opus"` only when the key is absent; an existing value, including an explicit `false` or a non-opus model, is left untouched. The default pins the interactive Architect-by-default session to the stack's cost and capability default; a consumer value or a per-session `/model` override always wins.

### VEN-WIRE-13 — Each fixed job in the managed block installs exactly the apk packages its script declares in its `# apk-deps:` line
- **kind:** req

The two jobs `bootstrap.sh` generates, `instructions-drift` and `sync-instructions`, run `apk add --no-cache` with a package set that equals, as a set, the `# apk-deps:` header line of the script each runs (`tooling/instructions-drift.sh`, `tooling/sync-instructions.sh`). A package the script declares but the job lacks, or one the job installs but the script does not declare, is a failure.
Both sides are read from the real files on every run, so there is no second hand-kept list. The comparison is static and runs no image.
A fixture reproducing the earlier defect, a job installing `coreutils` for a script declaring `coreutils, git`, is detected and names `git` as the missing package.

# Decisions & History — `.claude/project_params.md`

Companion to `.claude/project_params.md`, mirroring its structure (`core/workflow.md` §8's rule: an
instruction states rules, not rationale — the decisions, alternatives weighed, and history behind those
values live here instead). Kept apart from this directory's other, topical documents. Nothing here is
read by any checker; a stale note here blocks no pipeline.

---

## §2 — Label vocabulary (decision record)

**Why the `kind::constraint`/`status::closed`/`status::in-progress` deletions were accepted despite
anonymizing history.** Deleting a label anonymizes `resource_label_events` history rather than erasing
it — every surviving row that named one of those three now reads `label: null` (`field-notes.md` §1).
Both deletions accepted that cost deliberately, on the record, in exchange for a vocabulary that no
longer carries a kind the vendored model dropped, or contradicts it with a terminal label of its own.

## §4 — Per-job context (history)

Task numbers and a one-line why, for orientation only — nothing here is compared to `.gitlab-ci.yml` by
anything; a stale note here blocks no pipeline, which is why the checkable facts live in
`project_params.md` §4's `ci-job-facts` block instead of here.

### Why the `ci-job-facts` format exists (Task #340)

Prose drifted twice: Task #331 found nine stale image/install claims, and the syntax-heuristic
classifier built to replace it (MR !372) was bypassed and re-patched twice more. The user's ruling: "a
document we check mechanically must not be prose in an arbitrary style — it must be checkable facts."

### Pipeline auto-cancel — the incident (Task #300)

`auto_cancel_pending_pipelines` was already `enabled`, yet two superseded pipelines (2866, 2890) ran to
completion during #279 and held runner slots — the reason `interruptible: true` was worth adding to
every read/compute-only job at all.

* `publish-release` — publishes the release snapshot + tag to the public mirror
  (`scripts/publish-release.sh`); Task #84 fixed its `CI_API_V4_URL` container-unreachable defect.
* `publish-maven-parent` (Task #107) — publishes `pom.xml` to this project's own Maven Package Registry;
  artifact version = tag version; auth via `CI_JOB_TOKEN`; same container-unreachable fix as above
  (rework r1, MR !117).
* `contract-check` — see `project_params.md` §4's "Expensive leg" bullet.
* `closing-keyword-guard` — see `project_params.md` §4's dedicated bullet (MR title/description channel
  not wired).
* `closing-keyword-guard-test` (#201) — oracle for `tooling/closing-keyword-guard.sh`.
* `hook-tokenizers-test` (#205, extended #259/#273/#276) — oracle for `shell-tokenize.cjs` and the five
  hooks built on it; needs `git` (scratch repos for `gitlab-fence.cjs`'s `.mcp.json` reads).
* `worktree-isolation-guard-test` (#356) — oracle for `worktree-isolation-guard.cjs`; needs `git` (a real
  scratch repo plus a genuine linked worktree).
* `commit-identity-guard-test` (#376) — oracle for `commit-identity-guard.cjs`; Node only, a throwaway
  fixture `.claude/project_params.md`, no `git` needed.
* `sync-instructions-layers-test` (#214) — oracle for `discover_layers()` in `sync-instructions.sh`;
  bash shebang, needs `git`.
* `shipped-commands-vs-hooks-test` (#315) — oracle checking every fenced bash block in shipped command
  files against every wired PreToolUse hook; had no §4 entry until #331 found the gap.
* `shipped-commands-preprocessor-test` (#425, defect #424) — oracle checking the raw markdown text of
  every shipped command file for a `!` immediately followed by a backtick, the sequence Claude Code's
  slash-command preprocessor expands as a bash-execution directive while loading the file, before its
  body is ever read as instructions.
* `mine-severity-test` (#220, matcher #219) — oracle for `tooling/mine-severity.cjs`.
* `milestone-reconcile-outcome-test` (#347) — oracle for `tooling/milestone-reconcile-outcome.cjs` (the
  "milestoned but not merged" decision rules `workflow.md` §12 step 8 applies, concrete case #339).
* `check-status-transitions-test` (#240, checker #233) — oracle for `check-status-transitions.cjs`.
* `mine-dispatch-tokens-test` (#246) — oracle for `mine-dispatch-tokens.cjs`, against synthetic fixtures.
* `backfill-dispatch-tokens-test` (#247) — oracle for `backfill-dispatch-tokens.cjs`, offline mode only.
* `mcp-gitlab-test` (#250, family #248) — ONE shared job for every `tests/mcp-gitlab-*.test.sh` (the sole
  glob in this file). Needs `git` since #272 (`mcp-gitlab-client.test.sh` builds a scratch worktree).
* `git-credential-agent-test` (#264) — oracle for `git-credential-agent.sh`; speaks git's smart-HTTP
  protocol directly (`tests/fixtures/git-credential-agent/smart-http-bridge.cjs`), since this image's
  `git` ships no `git http-backend`.
* `merge-gate-legs-test` (#244) — oracle for `merge-gate-legs.sh`'s pure classification logic (#235).
* `bootstrap-target-resolution-test` (#275, extended #301/#303) — oracle for `bootstrap.sh`'s `--target`
  canonicalization, ARMED/NOT-wired/ARMING-CHECK-FAILED/DISARMED, and the `.mcp.json`/`settings.json`
  value-level comparison; extracts real snippets by anchor-line range.
* `bootstrap-mcp-json-test` (#290) — oracle for `bootstrap.sh`'s `.mcp.json` generation/merge; locks a
  `deepEqual()`-vs-`JSON.stringify()` fix (hand-formatted file must survive a no-op re-run byte-identical).
* `check-tests-wired` (#328, replaced #333) — the execution-evidence collector: every `tests/*.test.sh`
  sources `tests/lib/mark-ran.sh`; every job that runs one publishes `tests/.markers/` as a
  `when: always` artifact; this job (its own `wire-check` stage, after `verify`) does a plain set
  comparison — see `scripts/check-tests-wired.cjs`'s header for the three abandoned inference models it
  replaced.
* `check-tests-wired-test` (#328, rewritten #333) — oracle for `check-tests-wired.cjs`.
* `check-contract-coverage` (#329, extended #338) — mechanical check that every REST-GET-reading path
  under `tooling/mcp-gitlab/` is named in `contract-check.cjs` (or excluded with a reason); #338 added the
  per-zone `BREAKDOWN:` line (assertion-backed / contract-point-backed / excluded / prose-backed); closes
  the "two lists, neither examined" gap `tools/pipeline-jobs.cjs` (#326) fell through.
* `check-contract-coverage-test` (#329, rework r1, #338) — oracle for `check-contract-coverage.cjs`.
* `check-ci-params-drift` (#340) — the mechanical check behind this whole section's own format; see
  `check-ci-params-drift.cjs`'s header for the model and its predecessor's history (#331, MR !372).
* `check-ci-params-drift-test` (#340) — oracle for `check-ci-params-drift.cjs`, including the four
  historical bypass-class immunity cases the intro above refers to.
* `check-script-api-facts-drift` (#439) — the mechanical check behind the `script-api-facts` block; see
  `check-script-api-facts-drift.cjs`'s own header for the sweep/comparison model and its documented
  detection limits, and "Script → GitLab-API declaration (Task #439)" below for the per-entry history.
* `check-script-api-facts-drift-test` (#439) — oracle for `check-script-api-facts-drift.cjs`.
* `check-mcp-coverage-matrix-drift` (#591) — the mechanical check behind `docs/mcp-coverage-matrix.md`
  §11's own `mcp-coverage-facts` block, replacing that file's own hand-counted "53 registered tools"
  with a set comparison; see `check-mcp-coverage-matrix-drift.cjs`'s own header for the model (same
  DECLARED FIELDS ONLY shape as `check-ci-params-drift`/`check-script-api-facts-drift`, and deliberate
  reuse of the latter's own script-reach sweep rather than a third heuristic).
* `check-mcp-coverage-matrix-drift-test` (#591) — oracle for `check-mcp-coverage-matrix-drift.cjs`.
* `instructions-drift` (`bootstrap.sh`-managed) — runs the vendored drift guard; see
  `project_params.md` §4's "Known noise" bullet.
* `sync-instructions` (`bootstrap.sh`-managed, `when: manual`) — the sync button: clones agent-core at a
  resolved tag, runs `tooling/apply.sh`, pushes a result branch and opens a bump-MR; needs the masked
  group-level `AGENT_CORE_SYNC_TOKEN` variable (`api` + `write_repository`) — full contract:
  `.claude/tooling/sync-instructions.sh`.

### Script → GitLab-API declaration (Task #439)

**Why this exists.** #433 named the problem: a direct API call from a `tooling/`/`scripts/` file is an
invisible bypass of the MCP-only channel every role is otherwise fenced into. `job_play`,
`protected_branches_list`/`protected_tags_list` and `release_update` (#426's own audit) all surfaced only
at a release cut, months after the underlying script started relying on them being absent. #445 gave every
root-level `tooling/*.sh`/`tooling/*.cjs` file a machine-matchable `Classified <bucket>` marker answering
WHO may run it; this Task adds a second, narrower declaration — WHERE an API-reaching script reaches,
WITH WHAT CREDENTIAL, and WHY NO MCP TOOL COVERS IT — for exactly the subset that calls the API at all,
derived from those same headers rather than a second hand-maintained fact.

**How the 11-script set was found — not hand-picked from prose.** A first pass, following #437/#445's own
prose narrowly, would have listed the eight `tooling/` scripts the Architect/CI actually invoke plus the
two `scripts/` scripts #437's own text names (`publish-release.sh`, `contract-check.cjs`). Running the
checker's own sweep signal (`api/v4` / `PRIVATE-TOKEN` / `https?.request(` / `fetch(`, deliberately
narrower than a bare `curl` grep — see the script's own header) against the real tree instead found an
ELEVENTH: `tooling/report-schema-normalize.cjs`, which #437's own decision record had summarized as a
"pure local JSON processor" alongside `mine-severity.cjs`/`mine-dispatch-tokens.cjs` — true for those two,
but incomplete for this one, which carries the identical `architect.pat`/`agent.pat`-resolving LIVE mode
(`apiCall()`, `https.request(`) the release-checklist scripts use. This is exactly the Task's own point:
a mechanical sweep over the real tree finds what a prose summary quietly rounded off.

**The one genuine "no-tool-yet" row, cross-checked against #426.** Of the 11 declared scripts, 10 are
`"no-tool-possible"` for a structural reason (CI-only with no MCP server reachable, a different GitLab
project than this server is pinned to — `scripts/publish-release.sh`'s public-mirror calls — or a
standalone CLI script sharing one code path between its CI and manual legs on purpose). Exactly one
endpoint is genuinely `"no-tool-yet"`: `scripts/publish-release.sh`'s read of THIS project's own private
`releases/:tag` — the precondition `workflow_overrides.md` §12 needs an Architect-driven check for
("does the private Release exist before the tag pipeline fires") and currently cannot get from any MCP
tool. #429 (`release_get`/`release_list`, a child of #426) exists to close exactly this gap and was
confirmed, at this Task's own time of writing, NOT YET merged to `master` (a `local-429-work` branch
carries the commit, status still `status::awaiting-answer` with `handoff::done` — parked, not landed) —
so this is a real, currently-open debt row, not a formality.

**Two rows flagged stale, not fixed here (Follow-ups, not this Task's own scope).**
`tooling/merge-gate-legs.sh`'s own header still claims "no MCP tool exposes" the `protected_branches`
read, citing #282 closed-without-adding — `protected_branches_list`/`protected_tags_list` (#430, also a
child of #426) landed on `master` since, during this same run, making that specific header sentence
stale (the script's OWN reason for still running its own `curl` — the ENFORCED/DISCIPLINE-ONLY
classification and the `--accept-discipline`/CI-wireable exit code no tool call reproduces — still
holds regardless). `tooling/milestone-reconcile.sh`'s plain `GET /projects/:id` read (default_branch
only) is likewise now redundant, for an in-session caller, with `project_settings_get` — again not a
reason this standalone script is wrong to keep its own call, but worth a maintainer's eye.

**Every other row of #426's own six children, checked against this declaration's 11 scripts:** `job_play`
(#427) and `work_item_delete` (#431) name no read/write this declaration's scripts perform at all — out
of scope here. `pipeline_create` (#432, "decide and, if warranted") is likewise untouched by anything in
this tree. Confirmed landed on `master` as of this Task (verified by file presence under
`tooling/mcp-gitlab/tools/`, not merely by tracker label): `job-play.cjs`, `release-update.cjs`,
`protected-branches-list.cjs`, `protected-tags-list.cjs`. Confirmed NOT landed: `release-get.cjs`/
`release-list.cjs` (#429, the one no-tool-yet row above).

## §8 — Project-specific hooks (decision record)

**Task #276 — why a `PreToolUse` hook, not an MCP tool or an agent-def step.** Three candidates, decided
on merit: (1) an MCP tool the role commits through — rejected, `git` is deliberately kept OUTSIDE
`tooling/mcp-gitlab/` (`gitlab-fence.cjs`'s own carve-out), and routing commits through MCP would mean
widening that carve-out or duplicating `git commit`'s own semantics for one check; (2) a prose step in
the role's agent-def — rejected, this already failed four times (#228, #254, #255, #274) because a role
composing a commit body writes "fixes #N" without a beat of hesitation; (3) a `PreToolUse` hook on
`Bash` recognizing `git commit` — **accepted**, it intercepts the actual tool call mechanically
regardless of how careful the composing role was. Built as `tooling/hooks/commit-message-guard.cjs`,
reusing `shell-tokenize.cjs` for parsing and `closing-keywords.cjs`'s `buildHitRegex()`/`findHit()` for
the keyword rule (never a second hand-copied vocabulary). Wired **unconditionally**, like
`bash-host-guard.cjs` — deliberately NOT gated on `.mcp.json` adoption, since it has nothing to do with
`tooling/mcp-gitlab/`.

* **What it does NOT catch** (`commit-message-guard.cjs`'s own header carries the authoritative
  account): `-C`/`--reuse-message`, `-c`/`--reedit-message`, `--fixup` (reuse/edit an EXISTING message,
  not text typed fresh); `--amend` with no message flag or a bare `git commit` (hands off to an
  interactive editor); `-F -` (stdin); a `-F <file>` created later in the SAME command string; a bundled
  short option other than the special-cased `-am`; an unrecognized global-option shape; `find ... -exec
  git commit ... \;`; an unrecognized process launcher (`setsid`, `ionice`, `chrt`, `flock`, `stdbuf`,
  `su -c`, `sudo`, `doas`, `script -c`, `unbuffer`, GNU `parallel`, `watch`) and `env -S`'s
  argv-resplitting form (`eval`/`exec` are NOT in this list — see below); a wrapper's
  RUNTIME-substituted argument (`xargs -I{} sh -c "{}"` fed the real invocation as data over a pipe);
  `eval "$cmd"` (a VARIABLE, not static text); an `eval` operand spanning MULTIPLE bare operands; `git
  merge -F <file>` (out of scope — this project's merges to its default branch happen through the
  GitLab API, never a local `git merge`, `workflow_overrides.md` §12). Every one of these is still
  covered by two after-commit legs: `mr_merge` (#256, merge time, whole commit range) and the CI
  `closing-keyword-guard` job (`project_params.md` §4, every MR pipeline).
* **Wrapper resolution (#276 rework r1, Reviewer-measured, Major).** `env`/`sh -c`/`timeout`/`xargs`/
  chained wrappers/a bare `(...)` subshell all reached a real `git commit` unimpeded before this fix.
  `resolveCommand()`/`skipLeadingFlags()`/`PROCESS_WRAPPER_RESOLVERS`/`findShellDashC()` were extracted
  out of `gitlab-fence.cjs` into a shared `tooling/hooks/command-resolve.cjs`, which both hooks now
  `require()` — the same "one table, one source" discipline `shell-tokenize.cjs` (#204) and
  `gitlab-host-discovery.cjs` (#275) already established, since a wrapper one hook sees through and the other
  does not is a bug by construction here (unlike `SECRETS_PATH_RE`, #273's own deliberately-duplicated
  case, where the two consumers never needed to agree). The extraction also gained
  `stripBareSubshellParens()` for both hooks for free. `command-resolve.cjs` carries the same
  source-only lag every vendored file does: a fix landing in the source `tooling/hooks/` here does not
  reach this repo's own vendored `.claude/tooling/hooks/` copy until the next self-re-vendor (the normal
  one-tag lag, `project_params.md` §9).
* **No masking (#276 rework r1, Reviewer-measured, Blocker).** The original hook exempted a
  backtick-quoted span before scanning, mirroring the MR description channel's own Markdown exemption. A
  live Reviewer test proved this wrong for a commit message: GitLab parses a commit message's closing
  references as raw text, never through a Markdown renderer, so a backtick-quoted `` `Fixes #1` `` closed
  the issue anyway. The exemption is now GONE — every message fragment is scanned raw, so a commit
  message can no longer quote a closing keyword next to a reference at all, not even as a documentation
  example. The refusal text states the two safe ways to write the same thing: split the keyword
  (`Close` + `s #N`), or reference the item as a plain `#N` with no keyword immediately before it.
* **Module load failure fails CLOSED, per-hook scope (#276 rework r2, Reviewer-measured, Blocker, note
  15715).** Deleting/corrupting `command-resolve.cjs` used to disable EVERY check BOTH hooks make,
  silently (both fell through to `allow()`). Now each hook decides "closed" independently:
  `gitlab-fence.cjs` denies the ENTIRE command outright (no `git` carve-out, since that carve-out itself
  depends on the missing resolution); `commit-message-guard.cjs` denies only a command whose RAW text
  contains the word `commit` (a crude literal scan, narrower because this hook's own scope was already
  one subcommand family). Mutation-proved in `tests/hook-tokenizers.test.sh`.
* **`eval`/`exec` resolution (#276 rework r2, Reviewer-measured, Major, note 15716).** `eval glab
  whoami` and `eval git commit -m "Fixes #123"` bypassed both hooks before this fix. `exec` is an ordinary
  `PROCESS_WRAPPER_RESOLVERS` prefix wrapper; `eval` re-parses its whole operand list as one joined
  string (`evalOperandString()`, bounded by `MAX_RECURSION_DEPTH`) — verified tractable for static text.
  Two named, accepted limits: `eval "$cmd"` (a variable, no static token) and an `eval` operand spanning
  multiple bare operands (`eval git commit -m "Fixes #123"` genuinely gives `-m` only `Fixes`, matching
  real `eval` semantics, not a hook defect) — both regression-locked as accepted-allow cases.
* **Quote-split degraded scan (#276 rework r3, Reviewer-measured).** The raw `\bcommit\b` scan
  under-denied `git com''mit ...` (a genuine `git commit` in real bash) since the literal substring
  `commit` never appears. Fixed via `stripQuotesForDegradedScan()` (every bare `'`/`"` byte stripped
  before the test). Two named residual gaps: a backslash-escaped split (`com\mit`) and a
  command/parameter-substitution split (`co$()mmit`, `co${x}mmit`) — `gitlab-fence.cjs` does not share
  this class (its degraded mode denies unconditionally, with no raw-text scan to have a hole in).
  Regression-locked in `tests/hook-tokenizers.test.sh`.

**Task #376 — why a `PreToolUse` hook, not a CI job, for commit IDENTITY.** Found at the release-notes
step while cutting v2.0.6: `af6ef89` (`adoption/v2.0.6.md`) landed as `kekrop-techwriter@kekrop-lab`
instead of the recorded `kekrop-techwriter@kekrop.local` — the same class #372 already caught once in the
same release (`kekrop-coder@users.noreply.localhost`, fixed by the Coder itself via `--amend
--reset-author` before pushing). Two candidates, the identical pair #276 already chose between for the
closing-keyword class: (1) a CI job over the merged commit range, the `closing-keyword-guard.sh` shape —
rejected: it only ever REPORTS after the commit already exists on a pushed branch, and a spoiled
attribution is repairable only by a force-push the release checklist (`workflow_overrides.md` §12) does
not itself authorize; (2) a `PreToolUse` hook on `Bash` recognizing `git commit`, the
`commit-message-guard.cjs` shape — **accepted**, for the same reason #276 accepted it: it PREVENTS,
intercepting the actual `git commit` invocation before it ever runs, mechanically, regardless of how
careful the composing role was. Built as `tooling/hooks/commit-identity-guard.cjs`, reusing
`shell-tokenize.cjs` and `command-resolve.cjs` for parsing (the same shared modules
`commit-message-guard.cjs` itself uses) — and reading the valid username/email pairs live from
`project_params.md` §7 at check time, never a second hand-copied table (#376's own scope line 2). Wired
**unconditionally**, like `commit-message-guard.cjs` — deliberately NOT gated on `.mcp.json` adoption,
for the identical reason: `git commit` was never meant to be an MCP tool call.

* **What it checks:** every recognized `git commit` occurrence (direct, `sh -c`/`eval`-wrapped, or
  inside a `$(...)`/backtick substitution) must carry all four of `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/
  `GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL`, set inline (via `export` earlier in the same command
  string, or as a prefix on the commit segment itself — a prefix wins over an earlier `export`), and
  `GIT_AUTHOR_NAME`+`GIT_AUTHOR_EMAIL` (independently, `GIT_COMMITTER_NAME`+`GIT_COMMITTER_EMAIL`) must
  be a pair actually recorded TOGETHER in a §7 row — never a username from one row paired with an email
  from another.
* **Module-load failure fails OPEN here, unlike `commit-message-guard.cjs`'s own fail-CLOSED leg for the
  identical case** — a deliberate, recorded difference, not an oversight: that fail-closed leg was
  earned at #276 rework r2 by a LIVE Reviewer measurement specific to that hook; no equivalent
  measurement has been made for this one, and fail-open is this hook family's own established default
  everywhere else (`glab-identity.cjs`, `bash-host-guard.cjs`). Revisit if a future rework round measures
  a live bypass through it, the same way #276 rework r2 did for its sibling.
* **A missing/unreadable/placeholder-only §7 also fails open** (a data-source failure, not a mechanism
  failure) — the same discipline `commit-message-guard.cjs` already applies when `closing-keywords.cjs`
  itself cannot be read.
* **Accepted, stated gap:** an identity var passed as one of a WRAPPER's own arguments rather than as a
  shell prefix before the wrapper word (`env GIT_AUTHOR_NAME=x git commit ...`, as opposed to
  `GIT_AUTHOR_NAME=x env git commit ...`) is not captured — this hook's own leading-assignment capture
  runs once, before the first non-assignment token, and does not additionally parse a resolved wrapper's
  own argument list for a second round of assignments nested inside it.
* **Item 4 of #376's own scope (what to do about the already-landed `af6ef89`) is explicitly NOT decided
  here** — that commit is not on `master` and `v2.0.6` is not tagged as of this Task; the Architect is
  re-taking that decision separately, with the user, once the premise is re-verified.

**Wiring rule — the fence arms only where its replacement is actually present (#259 rework r2/r3,
extended to `gitlab-secrets-file-fence.cjs` at #273).** `gitlab-fence.cjs` (denies `glab`/`curl`/`wget`
and secrets-path references on `Bash`) and `gitlab-secrets-file-fence.cjs` (same secrets-path reference
on `Read`/`Write`/`Edit`/`Glob`/`Grep`) have NO replacement beyond `tooling/mcp-gitlab/`, a separately
adopted MCP server — unlike the other six hooks, which are wired unconditionally: arming either one
unconditionally would repeat, one level up at the consumer, the same defect #270 exists to prevent at
the operation. `bootstrap.sh`'s
`wire_settings_json()` gates ONLY these two entries on the target having a committed `.mcp.json` at git
HEAD naming a determinable GitLab host — via the target's own `gitlab-host-discovery.cjs`
`discoverGitlabHostResult()` (the identical function `gitlab-fence.cjs` itself uses, one function body,
not two). No `.mcp.json`, an unparsable one, an empty `mcpServers`, or one naming no usable
`MCP_GITLAB_HOST` (or more than one) reads as "not adopted": the fence is left un-wired, or actively
DISARMED if it was previously armed — the fail-toward-NOT-arming direction, opposite of the hooks' own
fail-closed leg, so an unconfigured consumer never ends up with these operations denied and no
replacement in reach. Every run reports `ARMED`/`NOT wired`/`DISARMED` as a visible log line. **This
repository is itself such a consumer:** its own `.mcp.json` (#258, one entry per role) is committed at
HEAD, so it is armed too.

**MCP server pre-approval for a dispatched sub-session (Task #301).** Found during #300: a dispatched
sub-session whose only GitLab channel is `tooling/mcp-gitlab/` found all seven `mcp-gitlab-*` servers
`⏸ Pending approval`, unable to do anything. Two separate gates, established empirically (`claude mcp
list`, cross-checked with a real `claude -p` call):

* **Workspace trust** (`hasTrustDialogAccepted` in the user's global `~/.claude.json`) — one-time,
  per-machine, per-directory; no committed file can seed it, and non-interactive `-p` mode does NOT
  auto-grant it.
* **Server pre-approval** — an `enabledMcpjsonServers` array or `enableAllProjectMcpServers` flag. Once
  trust holds, both keys and both settings files (committed/git-ignored) work identically; before trust,
  none do.
* **The explicit list, in the COMMITTED `.claude/settings.json`** (never the blanket flag, never the
  git-ignored local file) is what `bootstrap.sh` writes — the only combination that survives a fresh
  clone through `bootstrap.sh` itself.
* **A dispatched sub-session reads BOTH gates from the TOP-LEVEL session's own project directory**, never
  from whatever cwd the dispatch prompt hands it — a linked worktree carries no `~/.claude.json` entry
  and no `settings.local.json` of its own, yet works once the outer session is trusted and approved.
* **Implementation:** `wire_settings_json()`'s `merge_js` loads `policy.cjs`'s `ROLES` export (the same
  source `.mcp.json` generation uses) and writes/prunes the `mcp-gitlab-<role>` names in
  `enabledMcpjsonServers`, merged (never clobbering an unrelated entry), gated on the identical
  `mcpJsonCommitted()` condition the fence uses — reporting `ARMED`/`DISARMED`/`NOT wired`/`ARMING CHECK
  FAILED` every run, with its own distinct failure case for a `policy.cjs` load failure.
* **What no file can do:** every `ARMED` run prints that the operator must still separately run `claude`
  interactively in the target directory at least once, before the first dispatched sub-session, and
  accept its trust prompt (`docs/mcp-gitlab.md` "Approval"; `field-notes.md` §11).
* **Rehearsed end-to-end (Task #301):** a throwaway repo, bootstrapped from a real tag, confirmed `NOT
  wired` before `.mcp.json` was committed, `ARMED` (all 7 names) after, idempotent on a third run, an
  unrelated existing entry preserved, `DISARMED` (only the 7 names removed) once `.mcp.json` left HEAD
  again; with the one manual trust step applied, a `claude -p` session reached a real
  `mcp__mcp-gitlab-devops__health` call and got `OK: health check passed.`
* **This machine's own state:** the main checkout's `.claude/settings.local.json` still carries a
  manually-added `enabledMcpjsonServers` workaround from the #300 run, now redundant once this repo's own
  `.claude/settings.json` carries the same list via its next self-re-vendor. Removing it is a decision
  for whoever holds that checkout, not any dispatched role.
* **Scope check:** no other generated surface is affected by this Task — only `.mcp.json` and
  `.claude/settings.json`; `stack/java` names nothing MCP-related.

## §9 — Release & versioning (decision record)

**Why `chore/release-v*` protection stays as-is instead of lowering `push_access_level` (Task #320).**
Protecting `chore/release-v*` exposes every job on that pipeline to EVERY protected CI/CD variable,
`PUBLIC_PUBLISH_TOKEN` included (previously reached only `master` and `v*` tags) — a cost accepted
deliberately. The alternative — lowering `push_access_level` to Developer, so every execution identity
could push the release branch itself — was rejected: the CI/CD-variable exposure comes from the *ref*
being protected, not from who may push to it, so lowering the access level would change nothing there.
The Architect-pushes option (a dispatched role commits its work and returns; the Architect's Owner (50)
clears the Maintainer (40) bar) was chosen instead because it is documentation-only, while lowering the
access level is a live, Owner-only, separately-authorized settings mutation.

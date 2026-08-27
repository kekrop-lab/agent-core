# Project Parameters — agent-core / instructions

**Project-owned. Not vendored, not drift-guarded.** The project-side half of the workflow seam, written
from the shipped template (`core/templates/project_params.md`, vendored to a consumer as
`.claude/templates/project_params.md` and seeded by `bootstrap.sh` to `.claude/project_params.md`).
Because this repository is its own first consumer, this file is simultaneously the live parameter set
every agent working here reads **and** a filled-in worked example of that template.

Its companions: the vendored methodology (`.claude/workflow.md`) and this project's deviations from it
(`.claude/workflow_overrides.md`). This file holds **no process prose**: only which host, which id,
which command, which identity.

---

## 1. Tracker & repository coordinates (`workflow.md` §1, §3)

| Parameter | Value |
|---|---|
| GitLab host (base URL, no trailing `/api`) | `http://localhost:8929` |
| Project full path | `kekrop-lab/agent-core/instructions` |
| Numeric project id | `3` |
| Default branch | `master` |

The public mirror this repository publishes itself to (`https://gitlab.com/kekrop-lab/agent-core/instructions.git`)
is a publication target, not a tracker: no Issue, Task or MR ever lives there.

## 2. Label vocabulary (`workflow.md` §2, §3)

Provisioned by `tooling/provision-tracker.sh`, except where a line records otherwise.

* `kind::` — `chore`, `feature`, `bug`. `feature` is provisioned but so far unused in this repository
  (this project's work has all been `chore`-shaped so far); `bug` is used (#110). `kind::constraint` was
  deleted from project `3` (the minimal-mandatory-set decision, Task #171) — the same history-anonymization
  cost already documented above for `status::closed` applies: every surviving `resource_label_events` row
  that named it now reads `label: null` (`field-notes.md` §1), a cost accepted deliberately, on the
  record, in exchange for the vocabulary no longer carrying a kind the vendored model dropped.
* `issue::` — `backlog`, `planned`, `resolved`
* `status::` — `backlog`, `planning`, `impl`, `review`, `awaiting-answer` are the states actually used.
  `status::tests` and `status::verify` exist on the instance but have never been used here (QA is not
  dispatched — `workflow_overrides.md` §11).
* signalling — `handoff::done`, `review::approved`, `blocked`, `follow-up`. `qa::passed` exists and is
  unused (same reason). `follow-up` (id `109`, colour `#F39C12`, description matching
  `tooling/provision-tracker.sh`'s own) marks a work item created directly, mid-run, as a loose end —
  `workflow.md` §7's "Follow-ups" bullet.
* `module::` — **none, and none may be invented.** See `workflow_overrides.md` §2.
* `repo::` — group-level, shared across the `kekrop-lab` group. This project's marker: `repo::agent-core`.
  **Not provisioned** by `provision-tracker.sh` (its own "WHAT IS DELIBERATELY NOT PROVISIONED" block
  excludes `repo::*`, since a project-level copy would shadow the shared group label); it exists here
  because the group carries it.
* Closing is a *state*, not a label, and — since the `v1.16.0` adoption of the vendored terminal step
  (`workflow_overrides.md` §3) — no terminal `status::*` label exists on this project at all: closing an
  Issue/Task now removes its current `status::*` label and adds none. `status::closed` and
  `status::in-progress` (both GitLab auto-created artifacts; `status::in-progress` was never used here —
  see the `status::` bullet above) were swept off every Issue and Task and then deleted from project `3`
  at that same adoption. Deleting a label anonymizes its history rather than erasing it: every surviving
  `resource_label_events` row that named either label now reads `label: null` (`field-notes.md` §1) — a
  cost accepted deliberately, on the record, in exchange for the vocabulary no longer contradicting the
  vendored model.

## 3. Branching & concurrency (`workflow.md` §4)

* Task branch pattern: `task/<iid>-<slug>` (e.g. `task/22-tooling-lab-leaks`)
* Release branch pattern: `chore/release-v<X.Y.Z>`; the follow-up self-re-vendor uses
  `chore/agent-core-v<X.Y.Z>` (§9 below).
* **The two documents used to disagree here (#312): this repository's own `tooling/mcp-gitlab/policy.cjs`
  (the MCP server's `branch_create`/`mr_create` gate) only ever recognized the first two patterns above as
  branch names it would accept — the third one, `chore/agent-core-v<X.Y.Z>`, was already documented in
  this very bullet but was a bare 404/refusal against the server, because `tooling/apply.sh` itself
  hardcodes that exact branch name on EVERY consumer's own re-vendor, never a fact special to this
  project.** Fixed by #312: `chore/agent-core-v<X.Y.Z>` is now a **third SHIPPED DEFAULT** in
  `policy.cjs`'s own `validateBranchName` (`DEFAULT_REVENDOR_BRANCH_PATTERN`, tried unconditionally,
  alongside the task- and release-branch patterns) — never a per-project config choice, since the shipped
  `apply.sh` produces it for every consumer, not only this one. This project declares nothing under the
  project config's own optional `naming["extra-branches"]` array (`policy.cjs`'s `PROJECT_CONFIG_SCHEMA`)
  — the three patterns above are exactly the three shipped defaults, with no fourth project-specific
  pattern of its own; a future project-specific branch shape would be declared there instead of adding a
  new named slot to `policy.cjs` (#312's own "Rejected" alternative).
* `tooling/milestone-reconcile.sh` (`workflow.md` §12, step 8): `--task-branch-regex` needs no override
  here (the vendored default already matches the task branch pattern above), but
  `--exclude-branch-regex` does — this project has **two** non-task branch patterns (the release branch
  above and the self-re-vendor branch), while the vendored default only excludes the first. Pass
  `--exclude-branch-regex '^chore/(release|agent-core)-v[0-9]+\.[0-9]+\.[0-9]+$'` so a real run against
  this project's own history does not report every self-re-vendor MR as unattributable. `--release-branch`
  (Task #225 — the script's second enumeration, over the release branch's own merged MRs, catching a
  `kind::bug` Task fixed per §12 step 5) likewise needs no override here: its default,
  `chore/release-<milestone>`, already matches this project's release-branch pattern above.
* Concurrency model: **parallel dispatches, each isolated in its own git worktree.** A role that is not
  worktree-isolated is serialized instead — one repo-writing session at a time in the shared working
  copy. Every worktree shares this repository's single `.git/config`, so `field-notes.md` §7's traps
  apply in full under either mode: never `git config user.*`, never `git remote set-url`; identity and
  push credential go inline, per invocation.
* Parallelism cap (`workflow.md` §11, "the number of sub-sessions in flight at once"): **3**.
* A worktree is a fresh checkout and therefore carries none of this repository's git-ignored files:
  copy `.claude/agent_config.md` into it **before** dispatching a role there, or the role loses the
  configured `communication_language` (`field-notes.md` §7; no fail-stop guards this one, it just
  silently defaults to English — `manifesto.md` §0).
* **`.claude/secrets/` itself is deliberately NOT part of that copy — as of Task #272, nothing needs
  copying there at all, for either the MCP path or the shell path.** Before #272, this bullet instructed
  a wholesale (later, a per-role-file) `cp` of `.claude/secrets/gitlab/` into the worktree, because
  `gitlab.cjs`'s `createClient()`/`hasPatFile()` and each role's own `core/agents/<role>.md` fail-stop
  step both resolved a PAT relative to the process's own `cwd` — which, for a role dispatched into a
  worktree, is the worktree root, carrying no PAT file of its own. That `cp` stopped being available the
  moment `gitlab-fence.cjs` is armed (`git` is its one carve-out; `cp`/`mv` of a path under
  `.claude/secrets` is not — #259 rework r1), with nothing offered in its place — the gap this Task
  closes. **The fix instead teaches both consumers to resolve the credential themselves, from `git`, so
  no copy is ever needed, fence armed or not:**
  * **MCP path:** `tooling/mcp-gitlab/gitlab.cjs`'s `readPatFileInternal()` now falls back to the MAIN
    worktree's own `.claude/secrets/gitlab/<role>.pat` (via `git rev-parse --path-format=absolute
    --git-common-dir`, a plain `child_process` call the MCP server makes itself — never through the Bash
    tool `gitlab-fence.cjs` inspects, so it needs no carve-out and is simply invisible to that hook)
    whenever the default `cwd`-relative candidate has no file for that role. Verified empirically (#272):
    from a linked worktree, `--git-common-dir` still names the MAIN checkout's own `.git`, never the
    worktree's private `.git/worktrees/<name>` area, so its parent is always the main checkout's root
    regardless of which worktree the server process's own `cwd` is.
  * **Shell/`git push` path:** each role's own `core/agents/<role>.md` fail-stop and push-credential
    steps now compute `SECRETS_DIR="$(dirname "$(git rev-parse --path-format=absolute
    --git-common-dir)")/.claude/secrets/gitlab"` themselves — a bare `NAME=value` assignment, which
    `gitlab-fence.cjs` allows outright regardless of its own contents (there is no command word in that
    segment for the fence to check at all) — instead of assuming a worktree-local copy. The resolved path
    is then consumed only inside the credential helper's own `-c credential.helper=...` argument to
    `git push`, a command whose resolved word is `git` — the fence's one carve-out, exempting the WHOLE
    command regardless of what any argument names. **This ordering is load-bearing, not incidental:**
    `$SECRETS_DIR` is a shell variable, and the fence's secrets-path filter has no variable expansion (a
    documented limit of the hook itself, not specific to this recipe) — a bare, standalone
    `cat "$SECRETS_DIR/<role>.pat"` in a command that is not itself headed by `git`/`glab` is allowed and
    leaks the token straight into the transcript, verified empirically. See `field-notes.md` §7 for the
    shared recipe every role's agent-def now points at, and for the explicit discipline (never reference
    `$SECRETS_DIR` outside a command already headed by `git` or `glab`, never as a bare standalone read)
    that is the actual protection here — the fence itself cannot see the variable at all.
  * `glab` itself needs no such fix: once `gitlab-fence.cjs` is armed, a command whose resolved command
    word is `glab` is denied outright regardless of how a token embedded in it was obtained — including a
    preceding `NAME=$(cat "$SECRETS_DIR/<role>.pat")` assignment in the SAME command, which the fence never
    even inspects once the command word itself matches `glab` — so the SHELL path's own PAT resolution
    above is, in a fence-armed project, exercised by `git push` alone; the `Token:` bullet's own
    `glab`-reveal example is documented for the unfenced case (no MCP server adopted) and can never
    actually execute once the fence is armed, by design.
  * Verified empirically against this repository's own worktree layout and against a scratch repo with
    a linked worktree added the same way `git worktree add` produces one here — see this Task's own
    commit/MR for the exact commands run and their output. **Rework round 1 (MR !300 review):**
    `resolveMainWorktreeRoot()` and the fallback branch it feeds now also have a machine-checked,
    table-driven oracle (five cases added to `tests/mcp-gitlab-client.test.sh`, §4 above) rather than
    resting on the manual verification alone.
* Shared state outside the worktree (`workflow.md` §4, §11): **none — nothing is shared outside the
  worktree.** The gate here is a local shell script (the drift guard, §4 below) — there is no database
  or other rig, no fixed host port, no shared build cache, no licence server, no shared cloud tenant for
  a concurrent run to contend over.

## 4. Quality gate commands (`workflow.md` §5)

The *shape* of this project's gate deviates from the methodology — see `workflow_overrides.md` §5. The
commands themselves:

* Cheap leg — the **drift guard**, run from the repo root:
  * from source, the invocation agent-core itself uses (its own `.claude/` is pinned to the last
    released tag, so between releases the source copy is the current one):
    `sh tooling/instructions-drift.sh`
  * in CI, the `instructions-drift` job runs the vendored copy: `sh .claude/tooling/instructions-drift.sh`
  * clean-success signature (either call site): `OK: vendored hashes and file list match .claude/instructions.yml`
* Cheap leg in the merge-checkpoint pipeline (`workflow.md` §5): **runs in CI** — the `instructions-drift`
  job (`.gitlab-ci.yml`, stage `verify`, always run) executes the same drift guard on the MR pipeline,
  running the vendored copy (`sh .claude/tooling/instructions-drift.sh`) rather than the source one used
  locally/pre-commit. A green MR pipeline therefore does actually run the cheap leg here, so it counts
  toward the merge gate's "green MR pipeline" leg per `workflow.md` §6.
* Expensive leg — **the contract check (Task #289), this repository's first one.** Not a
  static-analysis / IDE-inspection pass over this repository's own code — there still is none of
  that, and this is not it — but the same *cadence* the vendored §5 reserves for the expensive leg:
  slow, needs live state, not run per-MR. `scripts/contract-check.cjs` (project-specific — never
  vendored, same tier as `scripts/publish-release.sh`) asserts that the hand-written GitLab fakes
  under `tests/mcp-gitlab-*.test.sh` answer in the SHAPE and VALUE VOCABULARY the LIVE instance
  actually uses, not merely a shape a fixture's own author once believed was right — the exact class
  of bug #286 was (a REST `state` value, `'opened'`, seeded into a node standing in for a GraphQL
  response, where the real value is `'OPEN'`; #280 §6.2 traces the three dead tools that single
  disagreement hid behind a fully green suite). Self-tests itself offline first — reproducing the
  reverted #286 fixture byte-for-byte and asserting its own predicate flags it — before ever making a
  live call; a self-test failure HALTs before any network attempt (the drift guard's own "verify the
  gate before trusting it" positive-control discipline, applied here). Deliberately read-only: every
  live call discovers and reads an item this project's own tracker ALREADY holds (`per_page=1`,
  never a hardcoded iid, never a created-then-cleaned-up throwaway) — a mutating shape check would
  litter the real tracker on every run, exactly what running this on the expensive leg rather than
  per-MR exists to avoid. Covers eight contract points (the two GraphQL queries `work-items.cjs`
  itself sends — `workItemTypes`, `workItems(iids:...)`, extracted BY TEXT from that real source file
  at run time, never a hand-copied lookalike — plus REST project/issue/merge-request/pipeline/
  milestone/branch shape+vocabulary), against the ten of this project's thirteen
  `tests/mcp-gitlab-*.test.sh` files that stub an actual GitLab-shaped HTTP fake (verified: `grep -c
  "createServer(" tests/mcp-gitlab-*.test.sh` — zero hits in exactly three). Every stub endpoint this
  Task's own read-only scope does not exercise live is NAMED, not silently skipped — printed under its
  own heading on every run (the script's own header, "Scope discipline", lists them one line per
  `tests/mcp-gitlab-*.test.sh` file); the three files that carry no GitLab fake at all
  (`tests/mcp-gitlab-permissions.test.sh`, `-policy.test.sh`, `-server.test.sh` — local-logic or
  subprocess-JSON-RPC oracles, no HTTP fake, no network) are named separately, under their own
  heading, so a reader never has to wonder whether they were simply forgotten.
  * Invocation: `node scripts/contract-check.cjs --self-test-only` (offline, no token, no network —
    the required proof this check can actually catch #286) or
    `node scripts/contract-check.cjs --host <base-url> --project <full-path>` (live; needs
    `GITLAB_TOKEN`, a PAT with at least `read_api` scope, sent as `PRIVATE-TOKEN` — same convention
    `tooling/merge-gate-legs.sh` already uses for this project's own read-only reporting scripts;
    never pass it on the command line, export it inline per `field-notes.md` §6/§7).
  * Clean-success signature (rework #289 r1 — MR !312 review; NOT_COVERED grew from 9 to 10 fake-file
    groups when the re-derivation this rework round required surfaced `tests/mcp-gitlab-status.test.sh`'s
    own PUT `.../merge_requests/:iid` stub as previously named in neither list — the finding review
    thread MR !312 line 574 raised): `OK: contract-check passed (self-test + 8 live contract points
    against <host>, 10 fake-file groups named not-covered, 3 named as carrying no GitLab fake to
    compare)`. **Unchanged text at rework #289 r2** (the remaining Major thread, and the same
    mechanical re-derivation extended to every assertion function, not only the named one — the eight
    contract points and ten/three NOT_COVERED groupings above are the same shapes, just each now
    checking every field its own production reader actually consumes; `rest-pipeline` additionally
    switched to the same discover-via-list-then-fetch-single pattern `rest-merge-request` already used,
    since `duration` was live-verified absent from the list shape). The offline self-test's own case
    count is NOT part of this quoted line (it grew from 24 to 45 at r2); `--self-test-only`'s own banner
    prints it directly and needs no separate record here.
  * CI: `.gitlab-ci.yml` `contract-check` job, stage `publish` — fires on a `vX.Y.Z` tag pipeline and
    on a `chore/release-vX.Y.Z` branch pipeline (this project's own release-branch pattern, §3 above),
    both guarded by the same `$CI_PROJECT_ID == "3"` check `publish-release`/`publish-maven-parent`
    already use and for the identical reason (the full tree of a tag is mirrored verbatim to the
    public project, also numbered "3" there but a genuinely different project, which has none of this
    private tracker's state to read). Host: `PRIVATE_API_V4_URL_OVERRIDE` (`http://gitlab:8929/api/v4`
    — §9 below) takes priority over `CI_API_V4_URL` (container-unreachable — the same defect class
    Task #84 already fixed for `publish-release.sh`), trailing `/api/v4` stripped to the bare host.
    Credential: `CONTRACT_CHECK_TOKEN`, a masked+protected CI/CD project variable this job REQUIRES
    but does not itself provision — CI/CD variable management needs a project role above Developer
    (`field-notes.md` §6), which no execution role holds; a Maintainer/Owner (the Architect) must
    provision it before this job passes for real in CI. Absent that variable the job fails loudly
    with an actionable message rather than silently skipping (this project's own no-silent-gap
    doctrine, `workflow.md` §6).
* **Known noise — the guard now tells it apart from real drift itself (Task #88).** `core.autocrlf=true`
  (the Git for Windows installer default, unset both locally and globally here) materializes vendored
  `.claude/` files as CRLF after `git checkout/merge/pull`. Check 1 (the stock `sha256sum -c --strict`
  first pass) still reports `FAILED` for each such file against the LF hashes in the manifest — that
  pass is deliberately unchanged — but a failing first pass now triggers a second pass, scoped to just
  the failing files: it recomputes each with CR stripped and sorts it into one of two buckets, reported
  in their own named blocks: **line-endings-only** (the CR-stripped hash matches — content identical,
  cause named as a CRLF working tree, does not fail the run) or **genuine drift** (content differs even
  once CR is stripped, or the file is missing — reported and decides a non-zero exit; a mixed result
  reports both blocks and still exits non-zero). On a purely CRLF working tree the guard therefore now
  exits 0 straight through to the clean-success line `OK: vendored hashes and file list match
  .claude/instructions.yml` — no bare `FAILED` wall standing in for "nothing is wrong" that a reader has
  to already know to discount. Immediately after a `bootstrap.sh` re-vendor the same files are LF and
  check 1 passes outright on its first pass, same as always. **Both copies carry this behaviour now** —
  it reached the vendored copy the CI `instructions-drift` job actually runs,
  `.claude/tooling/instructions-drift.sh`, at the `v1.15.1` self-re-vendor (`workflow_overrides.md`
  §12), one release after it landed in the source copy. This paragraph said the opposite until the
  `v1.15.2` cut, when the claim was checked against the vendored file rather than carried forward: a
  "not yet vendored" note is true only until the next re-vendor, and stops being true without anything
  editing it. Note which copy and which tree a proof quotes
  — source vs. vendored, LF vs. CRLF (or the CI Linux runner, where the CRLF case never arises at all) —
  so readers can tell what the output evidences.
* CI: `.gitlab-ci.yml`, stage `verify` — `instructions-drift` (always), `closing-keyword-guard`
  (always, Task #128 — see below), `closing-keyword-guard-test` (always on an MR pipeline, Task #201 —
  runs `tests/closing-keyword-guard.test.sh`, the repository's own table-driven oracle for
  `tooling/closing-keyword-guard.sh` added by Task #200, from the working tree rather than a vendored
  copy; clean-success signature: `OK: all closing-keyword-guard.sh table-driven cases passed
  (commit-message channel + MR title/description channel)`), `hook-tokenizers-test` (always on an MR
  pipeline, Task #205 — runs `tests/hook-tokenizers.test.sh`, the repository's own table-driven oracle
  for `tooling/hooks/shell-tokenize.cjs` (the shared here-doc-aware tokenizer added by Task #204), the
  three hooks that consume it (`glab-identity.cjs`, `bash-host-guard.cjs`, and — since Task #259 —
  `gitlab-fence.cjs`, extending this same table rather than adding a sibling job/file: the fence denying
  a `glab` invocation outright, a `curl`/`wget` call at the project's GitLab host (discovered from this
  repository's own committed `.mcp.json`, never a real network call), and a command reading a PAT file
  under the secrets directory — session-type-blind by design, `git` the one carve-out; see
  `docs/mcp-gitlab.md`), and — since Task #273 — a FOURTH hook this same job now also tests,
  `gitlab-secrets-file-fence.cjs` (the file-tool sibling of `gitlab-fence.cjs`'s own secrets-path leg,
  a PreToolUse hook on Read/Write/Edit/Glob/Grep — it does NOT itself consume `shell-tokenize.cjs`, it
  has no shell command to tokenize; every field it checks is a single well-defined path argument,
  resolved against the real filesystem instead), extending this same table again rather than adding a
  sibling job/file; from the working tree rather than a vendored copy; the only `verify`
  job needing Node — `apk add --no-cache nodejs` on the same `alpine:3.20` base the other jobs already
  use — and, since Task #259 rework r1, also `git`: `gitlab-fence.cjs` now reads its `.mcp.json`
  configuration from git HEAD on purpose (`git show HEAD:.mcp.json`), so a session it fences cannot
  disarm it by editing an uncommitted working-tree copy, and this oracle's own rework r1 cases build
  throwaway scratch git repositories to exercise that host-discovery path — so the job installs
  `apk add --no-cache nodejs git`; and — since Task #276 — a FIFTH hook this same job now also tests,
  `commit-message-guard.cjs` (a PreToolUse hook on Bash, the commit-time counterpart of `mr_merge`'s
  own merge-time closing-keyword check and the `closing-keyword-guard` job below — see §8's own record
  for the full placement decision), extending this same table again for the same "one table, one file"
  reason as its two predecessors — its `-F <file>` cases exercise the same `git`-dependent scratch-area
  idiom (a throwaway copy of `tooling/hooks/commit-message-guard.cjs` +
  `tooling/hooks/shell-tokenize.cjs` + `tooling/mcp-gitlab/tools/lib/closing-keywords.cjs` +
  `tooling/closing-keyword-guard.sh`, tampered to prove the hook re-derives its keyword pattern from the
  guard script live rather than carrying a second, hardcoded copy) already installed for the other
  jobs' own reasons — no new job dependency;
  clean-success signature: `OK: all hook-tokenizers.test.sh table-driven cases passed (glab-identity.cjs
  + bash-host-guard.cjs + gitlab-fence.cjs + gitlab-secrets-file-fence.cjs + commit-message-guard.cjs,
  shared shell-tokenize.cjs, host platform: <platform>)`, where `<platform>` is Node's own
  `process.platform` on the runner, e.g. `linux` on the GitLab CE shared/local runner),
  `sync-instructions-layers-test` (always on an MR pipeline, Task #214 — runs
  `tests/sync-instructions-layers.test.sh`, the repository's own table-driven oracle for
  `discover_layers()` in `tooling/sync-instructions.sh` (the new-layer detector, Task #139; the
  exclusion-`case` gap it closes was Task #213), from the working tree rather than a vendored copy.
  Unlike its two siblings the test's own shebang is `#!/usr/bin/env bash` (it sources the extracted
  `discover_layers()` function body, which uses `local` and bash here-strings), so the job installs
  `bash` alongside `git` (needed for the test's real-repository case, `git ls-tree -d --name-only -r
  HEAD`) on the same `alpine:3.20` base and runs `bash tests/sync-instructions-layers.test.sh`; no
  Node, no network, no secret; clean-success signature: `OK: all sync-instructions-layers table-driven
  cases passed (discover_layers() vs. exclusion case + literal genuine-layer set)`),
  `mine-severity-test` (always on an MR pipeline, Task #220 — wiring the job; the oracle and matcher
  themselves are Task #219, on the canonical four-level severity scale from Task #218 — runs
  `tests/mine-severity.test.sh`, the repository's own table-driven oracle for
  `tooling/mine-severity.cjs`, from the working tree rather than a vendored copy; needs Node — `apk add
  --no-cache nodejs` on the same `alpine:3.20` base the other jobs already use, same as
  `hook-tokenizers-test`, `git` not installed since this oracle makes no scratch git repository of its
  own; clean-success signature: `OK: all mine-severity.cjs table-driven cases passed`),
  `check-status-transitions-test` (always on an MR pipeline, Task #240 — wiring the job; the checker
  itself is Task #233 — runs `tests/check-status-transitions.test.sh`, the repository's own
  table-driven oracle for `tooling/check-status-transitions.cjs` (the mechanical checker that reads a
  Task's `resource_label_events` against `core/workflow.md` §3's "Allowed transitions" table), from the
  working tree rather than a vendored copy; needs Node — `apk add --no-cache nodejs` on the same
  `alpine:3.20` base the other jobs already use, same as `mine-severity-test`, `git` not installed
  since this oracle makes no scratch git repository of its own; clean-success signature: `OK: all
  check-status-transitions.cjs table-driven cases passed`),
  `mine-dispatch-tokens-test` (always on an MR pipeline, Task #246 — runs
  `tests/mine-dispatch-tokens.test.sh`, the repository's own table-driven oracle for
  `tooling/mine-dispatch-tokens.cjs` (the per-dispatch token-split miner behind the `dispatches[]`
  token fields `core/task-close.md`'s schema gained at #245), from the working tree rather than a
  vendored copy, against the committed SYNTHETIC fixture transcripts under
  `tests/fixtures/mine-dispatch-tokens/` (never real session transcript data — nothing under this job
  reads `~/.claude/projects`); needs Node — `apk add --no-cache nodejs` on the same `alpine:3.20` base
  the other jobs already use, `git` not installed since this oracle makes no scratch git repository of
  its own; clean-success signature: `OK: all mine-dispatch-tokens.cjs table-driven cases passed`),
  `backfill-dispatch-tokens-test` (always on an MR pipeline, Task #247 — runs
  `tests/backfill-dispatch-tokens.test.sh`, the repository's own table-driven oracle for
  `tooling/backfill-dispatch-tokens.cjs` (the batch backfill runner that maps
  `mine-dispatch-tokens.cjs`'s per-session mining across many sessions onto an existing Task report's
  own `dispatches[]` entries by the (role, kind, order) rule), from the working tree rather than a
  vendored copy, against the committed SYNTHETIC fixture transcripts and report bodies under
  `tests/fixtures/backfill-dispatch-tokens/` (never real session transcript or tracker data — every
  case runs the tool's OFFLINE mode only, `--reports-file`/`--write-out`, never `--host`/`--project`);
  needs Node — same `apk add --no-cache nodejs` on the same `alpine:3.20` base, `git` not installed
  for the same reason as its sibling; clean-success signature: `OK: all backfill-dispatch-tokens.cjs
  table-driven cases passed`),
  `mcp-gitlab-test` (always on an MR pipeline, Task #250 — ONE shared job for the whole
  `tooling/mcp-gitlab/` server family (#248's children): runs EVERY `tests/mcp-gitlab-*.test.sh` file
  the repository holds, in a loop, from the working tree rather than a vendored copy. Wired and
  documented **once**, by this Task, exactly as #248's children agreed: a later Task in the family
  (`policy.cjs` — #249, `gitlab.cjs` — #251, and whatever follows) adds only its own
  `tests/mcp-gitlab-*.test.sh` file and touches neither `.gitlab-ci.yml` nor this bullet — the same
  "add a file, not a job" reasoning already applied to `server.cjs`'s own tool-module registry. This
  Task's own first oracle is `tests/mcp-gitlab-server.test.sh`, for `tooling/mcp-gitlab/server.cjs` (the
  hand-rolled, dependency-free line-delimited JSON-RPC-over-stdio skeleton: `initialize` / `tools/list`
  / `tools/call`, a tool registry auto-discovered from `tooling/mcp-gitlab/tools/`, one trivial
  GitLab-free `health` tool shipped for this Task's own test); it drives the server as a real Node
  subprocess over stdio (a small Node harness under the test's own temp dir, never raw-text grepping of
  JSON-RPC frames whose key order this test does not control) — handshake, `tools/list`, a successful
  call, a refused call (a tool result, never a transport error), a malformed frame (a single JSON-RPC
  parse-error frame, id `null`), a notification (`notifications/initialized`, gets no response frame,
  per JSON-RPC 2.0), an unknown tool name (a transport-level error), and a missing/invalid tools
  directory at startup (exits non-zero, one stderr line naming the offending path, stdout stays
  completely empty) — plus the assertion that every non-blank line the subprocess ever wrote to stdout,
  for the whole run, parses as JSON: the "stdout carries protocol frames only" invariant `server.cjs`'s
  own header states. Needs Node (every module and test in this family is a `.cjs` file) — installed via
  `apk add --no-cache nodejs` on the same `alpine:3.20` base every other verify job already uses.
  **`git` is ALSO installed as of Task #272** (`apk add --no-cache nodejs git`): this job's own text
  previously said `git` was not needed, since no oracle in the family built a scratch git repository of
  its own — that stopped being true when `tests/mcp-gitlab-client.test.sh` gained the #272
  main-worktree-fallback cases below, which build one (`git worktree add`), same spirit as
  `tests/hook-tokenizers.test.sh`'s own `TAMPER_REPO`; no token, no network, no secret either way.
  Clean-success signature: `OK: all mcp-gitlab-server.test.sh cases
  passed (handshake + tools/list + call + refusal + malformed frame + stdout-protocol-only +
  missing/invalid configuration)` (one such line per `tests/mcp-gitlab-*.test.sh` file the job runs, as
  the family grows) and
  `git-credential-agent-test` (always on an MR pipeline, Task #264 — runs
  `tests/git-credential-agent.test.sh`, the repository's own table-driven oracle for
  `tooling/git-credential-agent.sh` (the read-only git credential helper that replaces pushing with the
  token in the command line — `field-notes.md` §7's git-identity section, and the `Push credential`
  bullet of every `core/agents/<role>.md` that pushes), from the working tree rather than a vendored
  copy: the `get`/`store`/`erase` protocol direct-invocation cases, the token's absence from a traced
  command line for the real replacement invocation, and an end-to-end `git push` over HTTP against a
  throwaway bare repository the test builds itself — served by
  `tests/fixtures/git-credential-agent/smart-http-bridge.cjs` (test-only infrastructure, not a
  shipped tool), a minimal Basic-Auth-gated implementation of git's smart-HTTP receive-pack protocol
  directly against `git receive-pack --stateless-rpc` — deliberately NOT a CGI wrapper around the real
  `git http-backend` binary, which the `alpine:3.20` image's `git` apk package does not provide
  (confirmed empirically) — so the case proves both a wrong token is rejected and the tracking ref
  updates on success, with no network beyond 127.0.0.1 and no real GitLab. Needs both `git` and
  `nodejs` — `apk add --no-cache git nodejs` on the
  same `alpine:3.20` base every other verify job already uses; no token, no secret, every credential
  the test exercises is a throwaway value it generates itself; clean-success signature: `OK: all
  git-credential-agent.sh cases passed (get/store/erase protocol + host refusal + token absent from
  traced command line + end-to-end push against a local throwaway git repository)`),
  `merge-gate-legs-test` (always on an MR pipeline, Task #244 — the Reviewer's closing recommendation
  on #235/MR !268 — runs `tests/merge-gate-legs.test.sh`, the repository's own table-driven oracle for
  the PURE classification logic of `tooling/merge-gate-legs.sh` (the read-only merge-gate-leg reporter
  added by #235): `role_scoped_access_levels()` extracted out of the real script by text range and
  sourced directly (the `sync-instructions-layers-test` technique) against role-only, user-scoped,
  group-scoped, mixed, empty-list and missing-field input blocks; the `access_level: 0` ("No one")
  sentinel versus an ordinary low role level, `--accept-discipline` validation (valid list, empty
  value, unknown leg number, zero-padded and non-numeric malformed values, a repeated flag) and the
  exit-code contract (an unnamed discipline-only leg keeps the run red, a named one does not on its
  own) all exercised by running the real script end-to-end with a stub `curl` intercepting its two GET
  calls (the `closing-keyword-guard-test` technique) — never a real network call, from the working
  tree rather than a vendored copy. No Node needed (script and oracle are both POSIX sh); `git` is NOT
  installed either, since this oracle makes no scratch git repository of its own — the bare
  `alpine:3.20` image's own `sh`/`sed`/`grep`/`mktemp` are enough; no token, no network, no secret.
  Clean-success signature: `OK: all merge-gate-legs.sh table-driven cases passed
  (role_scoped_access_levels() + access_level:0 sentinel + --accept-discipline validation +
  exit-code contract)`),
  `bootstrap-target-resolution-test` (always on an MR pipeline, Task #275 — runs
  `tests/bootstrap-target-resolution.test.sh`, the repository's own table-driven oracle for the two
  things `bootstrap.sh` itself fixed by that Task: `--target` being canonicalized to an absolute path
  immediately after argument parsing (before, a relative `--target .` — the exact form README shows —
  broke exactly one downstream consumer, `wire_settings_json()`'s embedded Node arming-check script,
  whose own `require()` resolves a relative specifier against ITS OWN mktemp-file directory, never
  against `$TARGET`), and `mcpJsonCommitted()` reporting "the check could not run at all" as a
  DISTINCT, differently-worded outcome ("ARMING CHECK FAILED") from "the check ran and genuinely found
  no determinable host" (`NOT wired`/`DISARMED`) — before the fix both collapsed to the identical
  `NOT wired` line, which is exactly why the `--target` defect went unnoticed in the first place. Both
  parts extract the REAL text out of the REAL `bootstrap.sh` (a shell snippet by anchor-line range for
  the first, the embedded Node `merge_js` heredoc by boundary range for the second — the
  `sync-instructions-layers-test`/`merge-gate-legs-test` technique) rather than pasting a hand-copied
  lookalike, from the working tree rather than a vendored copy (`bootstrap.sh` is the installer a
  CONSUMER runs, not a vendored file — the drift guard has nothing to say about it, and this is the
  first oracle to target it at all). Needs `git` (the oracle builds small scratch git repositories with
  a committed `.mcp.json`, same idiom as `hook-tokenizers-test`'s `TAMPER_REPO` and `mcp-gitlab-test`'s
  worktree cases) and `nodejs` (runs the extracted arming-check script directly) alongside `bash` — `apk
  add --no-cache bash git nodejs` on the same `alpine:3.20` base every other verify job already uses; no
  token, no network, no secret. Clean-success signature: `OK: all bootstrap-target-resolution
  table-driven cases passed (TARGET canonicalization: . / ../x / absolute + arming-check outcomes:
  ARMED / NOT wired / ARMING CHECK FAILED / DISARMED + exit status: zero for genuine negatives,
  non-zero for check-could-not-run + reuse: same target/settings.json, second-call ARMING CHECK FAILED
  via the out === original early-exit path)`),
  `bootstrap-mcp-json-test` (always on an MR pipeline, Task #290 — runs
  `tests/bootstrap-mcp-json.test.sh`, the repository's own table-driven oracle for the sixth thing
  `bootstrap.sh` itself gained by that Task: generating/merging a target's own `.mcp.json` from its
  GitLab coordinates — one `mcp-gitlab-<role>` entry per role read from the target's own vendored
  `policy.cjs` (never a second hardcoded role list), coordinates resolved from `--mcp-host`/
  `--mcp-project-id` (a mismatched pair is a usage error) or, falling back, from
  `.claude/project_params.md` §1 — a `<...>` placeholder row counting as absent, same as the file being
  missing entirely, never guessed past — and the merge-not-clobber discipline: a consumer's own
  unrelated `mcpServers` entry and an existing `mcp-gitlab-<role>` entry's own customized
  `command`/`args` both survive untouched across a re-run, only the `env` coordinate keys are
  refreshed. The specific regression this oracle locks, found and fixed during this Task's own
  rehearsal (never merely reasoned about, per this Task's own bar): comparing
  `JSON.stringify(data, null, 2) === original` (serialized TEXT) instead of parsed VALUES reformatted
  this repository's OWN hand-authored `.mcp.json` (single-line `args` arrays) into a multi-line shape
  on every idempotent re-run and reported "updated" even though no coordinate had actually changed —
  fixed by a `deepEqual()` comparison against the parsed original instead, and regression-locked here
  against a hand-formatted fixture that must come back byte-identical. Same extraction technique as
  `bootstrap-target-resolution-test` just above (real shell snippets — the `--mcp-host`/
  `--mcp-project-id` pairing preflight and the coordinate-resolution block — and the real embedded
  `mcp_merge_js` `MCP_NODE_EOF` heredoc, pulled out of the REAL `bootstrap.sh` by anchor/range) rather
  than pasting a hand-copied lookalike, from the working tree rather than a vendored copy. Needs `bash`
  and `nodejs`; no `git` — unlike its sibling above, this oracle builds no scratch git repository of its
  own, it copies the real, vendored-source `tooling/mcp-gitlab/policy.cjs` (plus its own
  `tooling/check-status-transitions.cjs` dependency, `policy.cjs`'s own `ALLOWED_TRANSITIONS` source)
  into plain fixture directories instead — `apk add --no-cache bash nodejs` on the same `alpine:3.20`
  base every other verify job already uses; no token, no network, no secret. Clean-success signature:
  `OK: all bootstrap-mcp-json.test.sh table-driven cases passed (--mcp-host/--mcp-project-id pairing
  preflight + coordinate resolution: flags / project_params.md §1 / placeholder-as-absent /
  missing-file + merge_js: SKIPPED outcomes + fresh creation + custom server path + merge preserves
  unrelated entries and existing command/args + repo-label/secrets-dir optionality + idempotent re-run +
  hand-formatted .mcp.json survives a no-op self-re-vendor byte-identical + invalid/non-object .mcp.json
  refused)`),
  `sync-instructions` (`when: manual`,
  the sync button); plus `publish-release` and `publish-maven-parent` on a `vX.Y.Z` tag (stage
  `publish`) — the latter (Task #107) publishes `pom.xml`, this repository's parent-POM artifact, to
  this project's own Maven Package Registry; see `stack/java/maven-parent.md` for the consumer-facing
  contract and §9 below for the registry coordinates.
* **`closing-keyword-guard` job (Task #128).** `.gitlab-ci.yml` `closing-keyword-guard` job, stage
  `verify`, `rules: $CI_PIPELINE_SOURCE == "merge_request_event"` (every MR pipeline): runs the
  vendored copy, `.claude/tooling/closing-keyword-guard.sh` — never the source copy under `tooling/` —
  the same way `instructions-drift` runs the vendored drift guard. It scans the commit range
  `origin/<target-branch>..HEAD` (an explicit `git fetch origin "$CI_MERGE_REQUEST_TARGET_BRANCH_NAME"`
  plus `GIT_DEPTH: "0"` first, since the pipeline's default shallow merge-ref checkout does not carry
  the target branch's history locally) and fails the job on any hit, exactly like `workflow.md` §6
  describes.
* **The MR title/description channel is NOT wired for `closing-keyword-guard` — established live, not
  from documentation, and recorded here rather than left implicit (the #115 failure mode Task #128
  exists to close):** a job's own `CI_JOB_TOKEN` on this instance/version CAN read the merge request its
  pipeline belongs to (`GET projects/:id/merge_requests/:iid` returns HTTP 200 with the full MR body,
  including title/description) — but only when sent with the `JOB-TOKEN` header. The vendored script's
  `--host`/`--project`/`--mr-iid` path hardcodes a `PRIVATE-TOKEN` header instead; the SAME
  `CI_JOB_TOKEN` sent that way gets HTTP 404. Probed empirically on pipeline 1286, job 2888 (MR !138),
  both raw responses in that job's trace. Since the script is vendored and off limits to edit, this
  mismatch cannot be closed from this project's side: wiring `GITLAB_TOKEN="$CI_JOB_TOKEN"` with those
  three flags would not degrade to "scans and finds nothing" — it would hard-fail the job on HTTP 404
  every run, keyword or not. **Consequence: the MR title/description channel stays a manual pre-merge
  check** — the Architect (or whoever is about to mark an MR ready) runs the guard by hand with a
  personal PAT (`--host http://localhost:8929 --project kekrop-lab/agent-core/instructions --mr-iid
  <iid>`, `GITLAB_TOKEN` exported inline per `field-notes.md` §6) before un-Drafting, same as any other
  manual leg of the merge gate (§5 above, "Merge strategy"). Wiring a stored PAT as a project CI/CD
  variable to close this gap instead of a manual step is a separate, heavier decision (a new secret,
  Maintainer-provisioned) — not made here, and not in this Task's scope.
* **Known-noise / clean-success signature for `closing-keyword-guard`:** a clean run prints `OK: no
  closing-keyword references found in <N> commit(s) in <range> — MR title/description was NOT scanned
  (--commit-channel-only given)` — the qualifier is the script's own, unedited output; the job adds
  nothing on top of it. **The qualifier changed at the `v2.0.0` re-vendor** and the job's invocation
  changed with it, in the same commit, as `adoption/v2.0.0.md` instructs: the vendored script now
  REFUSES a coordinates-less call outright instead of printing a qualified OK that had silently never
  read the MR description, so the flag is no longer optional here. It reads
  `(no --host/--project/--mr-iid given)` in every pipeline older than that re-vendor. A hit prints one `FOUND: commit <sha> carries a closing-keyword reference:`
  block per offending commit and exits non-zero.
* Proof of work beyond the portable minimum: nothing extra — the MR iid, the pipeline id and its
  status, and the drift-guard output line for any change touching `.claude/`.
* **Pipeline auto-cancel / `interruptible` (Task #300).** This project's `auto_cancel_pending_pipelines`
  setting was already `enabled` before this Task, yet during the #279 run two superseded pipelines on
  older branch heads (2866, 2890) ran to completion and held runner slots — had to be cancelled by
  hand. **Established, not assumed:** the setting's name says `pending`; it does not, by itself, cancel
  a pipeline already `running` — GitLab additionally requires every one of that pipeline's own running
  jobs to be marked `interruptible: true` (default `false`) before it will actually kill them.
  `interruptible` was absent from this whole file (and from `bootstrap.sh`'s generated consumer block,
  and from `stack/java/ci/`) before this Task — so the setting had nothing to act on, which is the
  actual explanation for #279's stuck pipelines, not a defect in `auto_cancel_pending_pipelines` itself
  or a misconfiguration to chase further.
  * **A live read of this project's own settings page and this GitLab instance's exact version was not
    obtainable by this role**: no `mcp__mcp-gitlab-*` tool covers a project-settings or instance-version
    read (`docs/mcp-gitlab.md`, "Operations — reference index"), and the `gitlab-fence.cjs` `PreToolUse`
    hook denies every `glab`/`curl`/`wget` call at this project's GitLab host outright, by design — the
    one intended bypass is a human running the read by hand outside Claude Code, never an agent routing
    around the fence (`docs/mcp-gitlab.md`, "The fence"). `auto_cancel_pending_pipelines: enabled` is
    therefore carried forward as already-established fact from this Task's own origin (#296/#279), not
    independently re-verified here. **The GitLab version** is not independently re-verified here either;
    `stack/java/ci/qodana.yml`'s own header records `self-hosted GitLab CE 19.2.0`, measured empirically
    during a different Task's investigation on what is very likely (never proven from this session) the
    same shared self-hosted instance every kekrop-lab project uses. On any GitLab CE this recent, a
    project-level `workflow:auto_cancel:on_new_commit` keyword (finer-grained than the classic
    `auto_cancel_pending_pipelines` toggle) is available in `.gitlab-ci.yml` itself — not adopted here:
    the classic setting plus per-job `interruptible:` already gets the observable behaviour this Task
    exists to fix, and adopting the newer keyword on top would be a second, independent decision with no
    problem left to justify it.
  * **The line drawn, by consequence, not by pipeline stage:** a job that only reads and computes is
    safe to kill mid-run, so it is marked `interruptible: true`; a job that performs an external write
    (a push to a mirror/registry, or publishing a report to a shared host) is not, since an aborted
    mid-write leaves that external state half-done. Applied to every job in this project's own
    `.gitlab-ci.yml` (`stage: verify`, plus `contract-check` despite its `stage: publish` placement — see
    that file's own header comment for the full per-job reasoning), to `bootstrap.sh`'s generated
    consumer CI block (`instructions-drift` marked, `sync-instructions` deliberately not — it pushes a
    result branch and opens a bump-MR, and separately `interruptible: true` measurably has no effect on
    a `when: manual` job on this GitLab version at all, per the finding below), and to `stack/java/ci/`
    (`java-verify` marked; `java-qodana` deliberately not, since it publishes its Qodana report to a
    shared host — see that file's own header comment). No other CI surface this repository authors for
    consumers exists at the time of this Task (`stack/` holds only the `java` layer).
  * **`interruptible: true` has no effect on a `when: manual` job on this GitLab version** — established
    empirically during a different Task's own investigation (recorded in `stack/java/ci/qodana.yml`'s
    header: a blocking `when: manual` job's superseded pipelines are never auto-cancelled regardless).
    Bears directly on `sync-instructions` above: even setting the external-write concern aside, marking
    it would have changed nothing observable.
  * **Empirical proof, on this Task's own branch (MR !329), after the `interruptible: true` changes
    above landed:** the first push (`bbb6633`, pipeline 2906) completed in 30 s, before a second push
    could be composed and land — a live illustration of this Task's own "the reclaimed-slot win may be
    negligible now" framing: post-#296 a pipeline here is fast enough that racing it by hand is not
    automatic. The
    actual race was reproduced with two commits pushed back to back: `8134c41` started pipeline 2907
    (`running`); `864b196`, pushed immediately after while 2907 was still `running`, started pipeline
    2908 and superseded it. Read back afterward: pipeline 2907 went `running` → `canceling` →
    **`canceled`** (`duration: 4`), while 2908 continued running as the new HEAD pipeline — GitLab
    auto-cancelled the superseded, `interruptible`-marked pipeline itself, no manual cancellation
    needed, closing this Task's own reproduction of the #279 defect.

## 5. Merge strategy (`workflow.md` §6)

* Merge method: **merge commit** (`merge_method: merge`; squash off by default).
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch itself on merge, so
  never also run `git push origin --delete` (it fails); only the local branch needs manual cleanup
  (`docs/gitlab-field-lessons.md`, "Merging & closing").
* Platform-enforced legs of the merge gate (`workflow.md` §6), as read from project `3` on
  2026-08-14 (re-checked at the `v1.22.0` cut on 2026-08-17, the `v1.23.0` and `v1.24.0`
  cuts on 2026-08-18, the `v1.25.0` cut on 2026-08-19, the `v1.26.0` cut on 2026-08-20, the `v1.27.0`
  cut on 2026-08-20, and the `v2.0.0` cut on 2026-08-23 per `workflow.md` §12 step 2 — all three
  live-setting values below unchanged since 2026-08-04; the fourth entry, added by Task #194, is a
  structural fact about GitLab CE rather than a live toggle, so there is nothing on it to re-read at
  that step):
  * all discussion threads resolved before merge (`only_allow_merge_if_all_discussions_are_resolved`):
    **enforced** — on since 2026-08-04. The "zero unresolved threads" leg is blocked by GitLab itself,
    and — only because this setting is on — the MR's `blocking_discussions_resolved` is truthful here
    rather than unconditionally `true` (`docs/gitlab-field-lessons.md`, "Merging & closing").
  * green pipeline required before merge (`only_allow_merge_if_pipeline_succeeds`): **deliberately off**
    (the host can enforce it, this project has not turned it on). Reason: switching it on is a separate,
    user-authorized decision, not a side effect of writing this file down. Until then the leg is the
    Architect's manual check at merge time; nothing on the platform blocks a merge over a red or missing
    pipeline.
  * no other leg is host-enforced — **not enforceable** here: `review::approved` and `qa::passed` are
    plain labels with no platform meaning, and this instance has no merge-approval rules to bind them to
    (`GET projects/3/approvals` answers 404 — the feature is not available on this GitLab CE).
  * the branch carries the default branch's current tip at merge time (`workflow.md` §6's fifth leg,
    added by Task #194): **not enforceable** here either, for the same structural reason as the other
    two — plain GitLab CE has no merged-results pipelines or merge trains to bind this leg to, unlike a
    host that offers them. Checked by hand, at merge time, by the Architect:
    `git merge-base --is-ancestor origin/master origin/<branch>`. This repository's own vendored
    `.claude/workflow.md` has carried this fifth leg since the `v1.23.0` self-re-vendor picked it up
    from `core/`; this file is project-owned, not vendored, and continues to record the state — and the
    manual check — regardless.
* This project re-checks the three live-setting values against the live project settings whenever it
  actualizes its documents at the release checklist's actualization step (`workflow.md` §12, step 2) —
  a Maintainer can flip either toggle at any time, and a stale "enforced" here would make the merge gate
  read as blocked while nothing blocks it. The fourth (default-branch-tip) entry needs no such
  re-check: it stays "not enforceable, checked by hand" until this project migrates to a host that
  offers merged-results pipelines or merge trains, which is a platform change, not a settings drift.

## 6. Document set of record (`workflow.md` §8)

* `README.md` — the design of record: the problem/adoption case, chapter 2's mandatory install steps, the
  contribution rule, and the version-facing sections — owner: Architect.
* `docs/reference.md` — the reference companion of `README.md`, cut from its former chapter 5: the layer
  seam (which files are whose), the `bootstrap.sh` flag reference and mechanics, and the `tooling` layer's
  mechanics — owner: Architect.
* `docs/internals.md` — maintainer-grade `bootstrap.sh` mechanics split out of `docs/reference.md` (the
  VENDORED-header comment-syntax rules, the executable-bit/index-staging behavior, the prune internals) —
  owner: Architect.
* `docs/mcp-gitlab.md` (Task #258) — the consumer-facing operational doc for `tooling/mcp-gitlab/`
  itself: `.mcp.json` registration (one server per role), session-fixed role resolution, where the
  server reads its PAT from and the narrower (one-file, not the whole directory) worktree copy the MCP
  path needs, tool allowlisting per role, and lifetime/recovery ("no port, no daemon, no container") —
  owner: Coder, since it documents `tooling/mcp-gitlab/` itself, a Coder-touchable root (§4 above),
  rather than this project's own governance contract the other entries here document.
* `.claude/AGENTS.md` — Parts 1-3, the always-loaded contract (portable manifesto + this project's
  context + the module-lifecycle override) — owner: Architect.
* `.claude/workflow.md` (vendored, source copy `core/workflow.md`) + `.claude/workflow_overrides.md` +
  this file — the workflow contract — owner: Architect; the vendored part changes only by re-vendoring.
* `.claude/module-lifecycle.md` (vendored, source copy `core/module-lifecycle.md`) +
  `.claude/module-lifecycle_overrides.md` — Part 3, the module-lifecycle contract — owner: Architect;
  same split. This project's override is the one-line "no modules" answer.
* There is **no** `docs/architecture.md` / `docs/framework-flow.md`: this repository has no application
  architecture of its own to document.
* `core/**`, `stack/**`, `bootstrap.sh` and `tooling/**` change only through a task-routed MR;
  `core/skills/**`, `core/agents/**` and `stack/**` prose is the Tech-Writer's usual surface.

## 7. Agent identities (`workflow.md` §9)

**Mode:** per-role (six execution roles plus the Architect, each a distinct GitLab user).

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `kekrop-coder` | `kekrop-coder@kekrop.local` | `.claude/secrets/gitlab/coder.pat` |
| Reviewer | `kekrop-reviewer` | `kekrop-reviewer@kekrop.local` | `.claude/secrets/gitlab/reviewer.pat` |
| QA | `kekrop-qa` | `kekrop-qa@kekrop.local` | `.claude/secrets/gitlab/qa.pat` |
| DevOps | `kekrop-devops` | `kekrop-devops@kekrop.local` | `.claude/secrets/gitlab/devops.pat` |
| Runner | `kekrop-runner` | `kekrop-runner@kekrop.local` | `.claude/secrets/gitlab/runner.pat` |
| Tech-Writer | `kekrop-techwriter` | `kekrop-techwriter@kekrop.local` | `.claude/secrets/gitlab/tech-writer.pat` |

* **Mind the Tech-Writer row** — it is the one place the two naming schemes diverge: the GitLab username
  has no hyphen (`kekrop-techwriter`), the PAT file name does (`tech-writer.pat`), because the file name
  is the *role* name, which is what `core/agents/tech-writer.md` hardcodes.
* The **Architect** is `kekrop-architect` / `kekrop-architect@kekrop.local`, PAT
  `.claude/secrets/gitlab/architect.pat` — the interactive session authenticates as it. It is listed
  separately because the portable loaders cover only the six execution roles above; there is no
  `.claude/agents/architect.md`.
* Project role: `kekrop-architect` is **Owner (50)** on project `3`; every execution role is
  **Developer (30)**.
* Token scopes: `api` + `write_repository`; each token in its PAT file with a trailing newline and
  nothing else.
* **Token rotation: none.** There is no rotation policy and none is implied. The GitLab instance is
  local-only (the user's own docker) and the standing decision is that only *committed* secrets matter.
  This records the honest state, not an aspiration.
* **Shared glab config carries no token for the lab host.** The user-global glab config file
  (`$HOME/AppData/Local/glab-cli/config.yml` on this machine) deliberately omits the `token:` entry under
  `hosts: localhost:8929:` — so that a forgotten inline `GITLAB_TOKEN` fails with a loud 401 instead of
  silently falling through to the Architect's identity (`field-notes.md` §6). This is **machine state, not
  repository state** — a fresh clone on another machine does not inherit it, and a consumer does not get it
  by vendoring (the portable half of the protection is the `PreToolUse` hook of Task #90). Not a rotation
  policy; the protection is orthogonal to token lifecycle. Removing this credential from the config is a
  one-time human action, never attempted by an automated session.
* `/.claude/secrets/` is git-ignored — verified, and it must stay that way before any `git add .claude`.

## 8. Project-specific hooks (`workflow.md` §10)

**None** beyond `bootstrap.sh`'s own wires. `bootstrap.sh` currently wires **eight** hook entries
(`session-hygiene.cjs`, `glab-identity.cjs`, `bash-host-guard.cjs`, `commit-message-guard.cjs` — added by
Task #276 — `gitlab-fence.cjs` — added by Task #259 — `gitlab-secrets-file-fence.cjs` — added by Task
#273 — `architect-default.txt`, `version-check.cjs`) plus the top-level `subagentStatusLine` key
(`subagent-status-line.cjs`). This bullet previously said "the four `bootstrap.sh` wires" and named only
four, omitting `bash-host-guard.cjs`; that was a stale count, corrected here rather than carried forward.
**Correction to a claim this section used to make:** it previously said `gitlab-fence.cjs` and
`gitlab-secrets-file-fence.cjs` were still source-only in this repository's OWN `.claude/settings.json`/
`.claude/tooling/hooks/`. That is no longer true — the self-re-vendor `workflow_overrides.md` §12
describes has since landed (confirmed against this branch's own `.claude/instructions.yml`, pinned
`v2.0.0`, which already lists `.claude/tooling/hooks/gitlab-secrets-file-fence.cjs`'s hash, and against
`.claude/settings.json`, which already wires both). **`commit-message-guard.cjs` (Task #276) is now the
source-only one**, for the same structural reason its two predecessors briefly were: it lives at
`tooling/hooks/commit-message-guard.cjs` and is wired into `bootstrap.sh`'s managed block, but this
repository's own `.claude/settings.json` and `.claude/tooling/hooks/` do not yet carry it — per the
Coder's own workflow contract (`skills/coder/project_patterns.md`), `.claude/` is never hand-edited, so
this repository's own sessions (including the interactive Architect one, and every dispatched execution
role) are NOT protected by it until the next self-re-vendor after the release that ships Task #276
(`workflow_overrides.md` §12), the normal one-tag lag already documented there — a fresh consumer that
vendors at or after the tag carrying #276 is protected from the day it vendors. This project's default
interactive role is **Architect**, which is what `architect-default.txt` announces.

**Task #276 — `commit-message-guard.cjs` placement decision, recorded here as the project fact it is
(the hook's own header carries the same account, summarized, as "where the mechanism is defined";
this is the fuller version).** The Task named three candidates and asked for a decision made on merit,
not on the order they were listed:
* **An MCP tool the role commits through** — rejected. `git` is deliberately kept OUTSIDE
  `tooling/mcp-gitlab/`: `gitlab-fence.cjs` denies `glab`/`curl`/`wget` on `Bash` and every secrets-path
  reference, but `git` is its own one explicit carve-out (`field-notes.md` §7/§9, `docs/mcp-gitlab.md`).
  Routing `git commit` through an MCP tool would mean either widening that carve-out (a much bigger,
  unrelated decision this Task has no mandate to make) or duplicating `git commit`'s own semantics
  (staging, `-F`, `--amend`, ...) behind a tool interface for no reason beyond this one check.
* **A step in the role's agent-def (run the guard on the message file before `git commit`)** — rejected.
  This is discipline, not a mechanism — precisely the class of thing that already failed four times
  (#228, #254, #255, #274): a role composing a commit body writes "fixes #N" without a beat of
  hesitation, because the wording is correct in English and wrong only for GitLab. A prose step an agent
  reads and might skip under context pressure is not a materially different failure mode from "nobody
  was looking at the wording at all" — it just adds one more sentence competing for attention in an
  already-long agent-def, with no mechanical enforcement behind it.
* **A `PreToolUse` hook on `Bash`, recognizing `git commit` and reading the message** — accepted. It is
  the one candidate that intercepts the actual tool call, mechanically, before it runs, regardless of how
  careful the composing role was — the same property that already makes `glab-identity.cjs` and
  `bash-host-guard.cjs` work. Built as `tooling/hooks/commit-message-guard.cjs`, reusing
  `tooling/hooks/shell-tokenize.cjs` for command parsing (per #259's own lesson, applied from the start:
  a bounded, explicitly-incomplete recognized-shape list, never a silent enumeration) and
  `tooling/mcp-gitlab/tools/lib/closing-keywords.cjs`'s `buildHitRegex()`/`findHit()` for the keyword rule
  itself (never a second, hand-copied vocabulary — #255's own defect class). Wired **unconditionally** in
  `bootstrap.sh`, like `bash-host-guard.cjs` — deliberately NOT gated on `mcpJsonCommitted()` the way
  `gitlab-fence.cjs`/`gitlab-secrets-file-fence.cjs` are, since it has nothing to do with `tooling/mcp-gitlab/`
  adoption either way; do not "fix" this into consistency with those two neighbours.
* **What it does NOT catch** (the hook's own header carries the authoritative, line-by-line account —
  summarized here, corrected at #276 rework r1 — see the next two bullets for what changed and why):
  `-C`/`--reuse-message`, `-c`/`--reedit-message` and `--fixup` (all reuse or hand-edit an EXISTING
  commit's message rather than introducing text typed fresh on the command line — not chased down via a
  `git log` shell-out); `--amend` with no message flag, or a bare `git commit`, both of which hand off to
  an interactive editor this hook cannot see into; `-F -` (stdin); a `-F <file>` whose file is created
  later in the SAME command string (e.g. a heredoc-fed `cat >` before an `&&`-chained `git commit` — this
  hook runs before the Bash tool executes anything); a bundled short option other than the one explicitly
  special-cased `-am`; a `git commit` reached through a global-option shape this hook's narrow, bounded
  skip-list does not recognize; `find ... -exec git commit ... \;` (a structurally different wrapped-
  command shape `command-resolve.cjs` does not extract — `gitlab-fence.cjs` keeps that extraction to
  itself, it is not part of the shared "wrapper resolution"); any process launcher `command-resolve.cjs`
  itself does not know (`setsid`, `ionice`, `chrt`, `flock`, `stdbuf`, `su -c`, `sudo`, `doas`,
  `script -c`, `unbuffer`, GNU `parallel`, `watch`, ...) and `env -S`'s own argv-resplitting form — **`eval`
  and `exec` are NOT in this list any more as of #276 rework r2** (see the bullet below); a
  wrapper's RUNTIME-substituted argument (`xargs -I{} sh -c "{}"` fed the real invocation as DATA over a
  pipe — no "git"/"commit" token is ever present on the static command line in that shape, the same class
  of gap already accepted for `-F -`); an `eval` operand that is a VARIABLE rather than static text
  (`eval "$cmd"` — the same "no variable expansion" limit already accepted for `curl $GITLAB_HOST/...` in
  `gitlab-fence.cjs`'s own header) or that spans MULTIPLE bare (unquoted-at-the-`eval`-boundary) operands
  (`eval git commit -m "Fixes #123"` genuinely gives `-m` only `Fixes` once `eval`'s own real
  join-then-resplit runs, with `#123` landing as an unrelated positional argument — not a hook defect, see
  `command-resolve.cjs`'s own header for the full account of why this matches real `eval` semantics); and
  `git merge -F <file>` (a second commit-creating invocation,
  `field-notes.md` §8's own generic mechanic) — out of scope because this project's own merges to its
  default branch happen through the GitLab API, performed by the Architect, never a local `git merge`
  (`workflow_overrides.md` §12). Every one of these is, deliberately, still covered by the two
  after-commit channels this hook is a THIRD, cheaper leg in front of: `mr_merge` (#256, merge-time, both
  channels, whole commit range) and the CI `closing-keyword-guard` job (§4 above, every MR pipeline).
* **Wrapper-resolution correction (#276 rework r1, Reviewer-measured, Major).** The bullet above, before
  this rework, did NOT name a wrapped `git commit` as a gap at all — it simply had none, because the
  hook had no wrapper resolution whatsoever. A rework-round Reviewer pass measured `env git commit ...`,
  `sh -c "git commit ..."`, `timeout N git commit ...`, `xargs git commit ...`, a chained `env env git
  commit ...` and a bare `(git commit ...)` subshell all reaching a real `git commit` completely
  unimpeded, and pointed out that `gitlab-fence.cjs` (#259) had already spent two review rounds building
  exactly this resolution and this hook cited that history in its own header without reusing the result.
  **Fixed by extraction, not restatement:** `resolveCommand()`/`skipLeadingFlags()`/
  `PROCESS_WRAPPER_RESOLVERS`/`findShellDashC()` moved out of `gitlab-fence.cjs` into a new shared module,
  `tooling/hooks/command-resolve.cjs`, which both hooks now `require()` — the same "one table, one
  source" discipline `shell-tokenize.cjs` (#204) and `gitlab-host-discovery.cjs` (#275) already
  established once a second consumer needed to agree with the first. **The apparent inconsistency, and
  why it does not apply:** #273 deliberately DUPLICATED `SECRETS_PATH_RE` between `gitlab-fence.cjs` and
  `gitlab-secrets-file-fence.cjs` rather than sharing it, reasoning that neither needed to AGREE with the
  other (each matches the same literal substring against a differently-shaped input, and a shared module
  would have been a single point that could fail open for both). That reasoning does not transfer here:
  `gitlab-fence.cjs` and `commit-message-guard.cjs` must produce the IDENTICAL resolved command for the
  IDENTICAL input, because a wrapper one of them sees through and the other does not is a bug by
  construction, not a stylistic choice — extraction was the default called for, and it is what was built.
  One genuinely NEW capability came out of the extraction, not merely a move: `resolveCommand()` now also
  strips a bare `(...)` subshell (`stripBareSubshellParens()`), which `gitlab-fence.cjs` inherits for free
  and never resolved before either — see `command-resolve.cjs`'s own header, and the regression-lock case
  this rework adds to `gitlab-fence.cjs`'s own oracle table (`subshell-wrapped-glab-denied`).
  `tooling/hooks/command-resolve.cjs` is, like `commit-message-guard.cjs` was at #276's first round,
  SOURCE-ONLY in this repository's own `.claude/tooling/hooks/` until the next self-re-vendor — the same
  one-tag lag already described above.
* **NO MASKING (#276 rework r1, Reviewer-measured, Blocker — reverses the "nuisance leg" decision this
  bullet used to record).** The original version of `commit-message-guard.cjs` masked a backtick-quoted
  Markdown span (inline `` `code` `` or a fenced ``` block) before scanning
  (`maskCodeSpans()`), mirroring the MR title/description channel's own Markdown exemption
  (`closing-keywords.cjs`), so a role documenting IN a commit message which words not to write would not
  be denied for quoting them. **A rework-round Reviewer pass measured, on a live GitLab CE instance (a
  throwaway project and issue), that this reasoning does not hold for a commit message:** a commit whose
  message contained a backtick-wrapped closing reference (`` `Fixes #1` ``) was pushed straight to the
  default branch, and the issue closed anyway — GitLab parses a commit message's closing references as
  raw text, never through a Markdown renderer, so the exemption that is correct for an MR description was
  actively wrong here, and the hook's own former denial text taught the bypass by naming a backtick span
  as the safe way to quote a keyword. `maskCodeSpans()` and every call to it are now GONE; every message
  fragment is scanned raw. **The cost, stated rather than discovered later:** a commit message can no
  longer quote a closing keyword directly next to a reference at all, not even inside a documentation
  code span, not even as a "here is an example of what NOT to write" illustration — a real narrowing of
  what the former "must not become a nuisance" reading allowed, accepted because the alternative is
  exactly what was just measured. The refusal text now states the two ways this project already documents
  to say the same thing safely: splitting the keyword so it is not a live adjacent match (`Close` + `s
  #N`), or referencing the item as a plain `#N`/"Part of #N" with no keyword immediately before it — every
  dispatch prompt in this release already says exactly that, so the denial itself repeats it rather than
  leaving a role to rediscover the convention.
* **Module load failure — fail CLOSED (#276 rework r2, Reviewer-measured, Blocker, note 15715).** A
  rework-round Reviewer pass measured, live, that deleting or corrupting `tooling/hooks/command-resolve.cjs`
  did not merely disable the wrapper cases both hooks resolve through it — it disabled EVERY check EITHER
  hook makes, silently: `glab ...`, `cat .claude/secrets/...` and a plain `git commit -m "Fixes #123"` all
  reached `allow`, because both `gitlab-fence.cjs` and `commit-message-guard.cjs` used to return `allow()`
  from their own `!shellTokenize || !commandResolve` guard. One broken shared file thereby disarmed BOTH
  hooks at once — the exact shared-blast-radius risk #273's own header discusses for `SECRETS_PATH_RE`,
  restated for this pair; the extraction itself (#276 rework r1, sharing `resolveCommand()` between the two
  hooks) is still the right call — what was missing was making the shared module's own absence fail closed,
  the same shape #275 already established: a check that could not run must not be indistinguishable from a
  check that ran and found nothing. **Each hook now decides "closed" independently, per its own scope —
  they do NOT deny the same set:**
  * `gitlab-fence.cjs` denies the ENTIRE command outright, no exceptions, including the `git` carve-out
    (which is itself computed by the now-unavailable `resolveCommand()`, so there is no reliable way left
    to distinguish `git` from anything else without re-deriving that resolution by hand — exactly the
    hand-derived-second-copy defect this file's own header already rejects for the wrapper table itself).
    Justification for the width: EVERY check this hook makes (the `glab` denial, the `curl`/`wget` host
    match, and the secrets-path scan) resolves through the same two modules, so losing either leaves
    nothing left to verify ANY command with — "every Bash command" genuinely is this hook's own scope once
    the modules are gone, not an overreach beyond it.
  * `commit-message-guard.cjs` denies only a command whose RAW text contains the word `commit` (a crude,
    dependency-free literal scan — deliberately not an attempt to re-derive `findCommitArgs()` by hand
    without the module that computes it). Justification for the narrower width: this hook's own checks are
    already scoped to one subcommand family, `git commit`, not to Bash as a whole, so denying an unrelated
    `ls`/`git push`/`npm test` too would be collateral its own scope does not call for — unlike
    `gitlab-fence.cjs`, whose checks were never scoped to one subcommand family to begin with.
  * Both hooks' own headers carry the full account (`gitlab-fence.cjs`: "Module load failure — fail
    CLOSED"; `commit-message-guard.cjs`: the equivalent section near the same location). Mutation-proved in
    `tests/hook-tokenizers.test.sh`: a throwaway copy of each hook's own required sibling modules, minus
    `command-resolve.cjs`, confirms each hook now denies instead of allowing — checked against the
    pre-rework code too (temporarily reverted, all new cases confirmed failing there, then restored).
* **`eval`/`exec` resolution (#276 rework r2, Reviewer-measured, Major, note 15716).** Named nowhere in
  either hook's own gap list before this rework, and measured live to bypass both: `eval glab whoami` and
  `eval git commit -m "Fixes #123"` (single-operand form) reached their targets unimpeded. Resolved
  differently, in `tooling/hooks/command-resolve.cjs` (shared by both hooks, same as every other wrapper):
  `exec` is an ordinary `PROCESS_WRAPPER_RESOLVERS` prefix wrapper (both hooks get it for free through
  `resolveCommand()`'s own loop); `eval` is NOT a prefix wrapper — it has no flags, and its wrapped content
  is its ENTIRE operand list, space-joined into one string and re-parsed, the same STRING-shaped wrapping
  `sh -c`'s own `-c` argument already has, so each hook's own `-c`-string recursion gained a second,
  parallel `eval`-string recursion (`evalOperandString()`, bounded by the same shared
  `MAX_RECURSION_DEPTH`). **Verified tractable for static text, not declared "genuinely uncatchable" as
  first suspected:** `eval glab whoami`, `eval "glab whoami"` and `eval 'git commit -m "Fixes #1"'` (a
  SINGLE eval operand, the double-quotes inside it literal characters `eval`'s own second parse honours as
  real quoting) all resolve correctly. **Two honest, named limits, not silently accepted:** (1) `eval
  "$cmd"` — a VARIABLE, not literal text — carries no static token for a tokenizer to find, the same
  "no variable expansion" limit already accepted for `curl $GITLAB_HOST/...`; (2) a message-carrying value
  spanning MULTIPLE bare (unquoted-at-the-`eval`-boundary) operands does NOT survive `eval`'s own real
  join-then-resplit — `eval git commit -m "Fixes #123"` genuinely gives `-m` only `Fixes`, with `#123`
  landing as an unrelated positional argument to `git commit`, not part of one grouped message — this
  module's `args.join(' ')` reproduces real `eval` semantics faithfully rather than a hook defect to "fix"
  by preserving grouping `eval` itself does not preserve. Both limits are regression-locked as accepted-allow
  cases in `tests/hook-tokenizers.test.sh`, not merely stated in prose.
* **Quote-split forms in `commit-message-guard.cjs`'s own degraded scan — closed at #276 rework r3,
  Reviewer-measured.** The module-load-failure bullet above, before this rework, claimed the raw
  `\bcommit\b` literal scan "can over-deny... but never under-denies a real `git commit`" — that claim was
  false as the code stood: a rework-round Reviewer pass measured, live, that real bash executes `git
  com''mit -m 'Fixes #123'` as a genuine `git commit` (`git com''mit --help` opens git-commit's own help,
  exit 0; `git com''mit --allow-empty -m test` creates a real commit), but the raw command text holds no
  contiguous substring `commit`, so the degraded-mode scan let it straight through — under-denying exactly
  the case the claim said could not happen. Fixed by scanning
  `stripQuotesForDegradedScan(command)` — every bare `'`/`"` byte deleted before the `\bcommit\b` test —
  instead of the raw text, so `com''mit`, `com""mit` and `co"mm"it` all read as one word for this scan,
  the same way the tokenizer-backed path already recognized them. **The guarantee is now scoped instead of
  overstated:** this is a byte-level strip, not a parser, and it does NOT close a backslash-escaped letter
  split (`com\mit`) or a command/parameter-substitution split (`co$()mmit`, `co${x}mmit`) — named
  explicitly, in both the hook's own header and here, rather than left implied by a claim that no longer
  holds. `gitlab-fence.cjs`
  was checked for the same class and found NOT to share it: its own degraded mode denies the entire
  command outright, unconditionally, with no raw-text scan of any kind to have this hole in — confirmed
  empirically (a quote-split `git commit` reaches the same unconditional `deny` a plain `ls -la` already
  does), and regression-locked in `tests/hook-tokenizers.test.sh`. Both fixes and the mutation proof (new
  cases confirmed failing against the pre-rework code, then passing after) are in
  `tests/hook-tokenizers.test.sh`.

**Wiring rule — the fence arms only where its replacement is actually present (#259 rework r2, Architect
decision; extended unchanged to `gitlab-secrets-file-fence.cjs` at #273, since it has no replacement of
its own either, beyond the same `tooling/mcp-gitlab/` adoption).** `gitlab-fence.cjs` denies
`glab`/`curl`/`wget` and every secrets-path reference on `Bash`; `gitlab-secrets-file-fence.cjs` denies the
same secrets-path reference on `Read`/`Write`/`Edit`/`Glob`/`Grep` — together they have NO replacement
beyond `tooling/mcp-gitlab/`, a SEPARATE, manually adopted MCP server — unlike the other six
hooks `bootstrap.sh` wires (none of which depends on a replacement a consumer might not have adopted
yet — `commit-message-guard.cjs`, Task #276, joined this unconditional group for exactly that reason:
`git commit` has nothing to do with `tooling/mcp-gitlab/` adoption either way, see its own record above),
wiring either one unconditionally would arm a fence over operations with no replacement for a
consumer that has re-vendored the `tooling` layer but never adopted the server: the same defect #270
exists to prevent, one level up, at the consumer instead of the operation. `bootstrap.sh`'s
`wire_settings_json()` (`mcpJsonCommitted()`, see its own header comment for the full rationale) now
gates the `gitlab-fence.cjs` AND `gitlab-secrets-file-fence.cjs` entries — and ONLY those two entries, the
other six stay unconditional — on the
target having a **committed `.mcp.json` at its own git HEAD that names a determinable GitLab host**.
**#259 rework r3 correction:** rework r2's own wording here previously said this was gated on "a
committed, non-empty `mcpServers` `.mcp.json`" and called that "the EXACT mechanism `gitlab-fence.cjs`
itself already uses for its own runtime host discovery" — that claim was false: a non-empty `mcpServers`
object naming no usable `MCP_GITLAB_HOST` (or more than one distinct host) satisfied the OLD bootstrap
check while the hook's own `discoverGitlabHostResult()` still returned `{known: false}` for the identical
file, which the Reviewer proved empirically with a scratch repo. The mechanism is now genuinely, not
merely descriptively, the same: `mcpJsonCommitted()` `require()`s the target's own freshly-vendored
`.claude/tooling/hooks/gitlab-host-discovery.cjs` — the module `gitlab-fence.cjs` itself now imports for
this exact function too (both extracted out of the hook file in this rework) — and calls its exported
`discoverGitlabHostResult(dir)` directly, so there is one function body, not two independently-maintained
checks that happen to agree in the common case. This is reused rather than a separately-diverging
bootstrap-time check for the same reason that hook does not trust an uncommitted working-tree edit — an
uncommitted `.mcp.json` does not arm the fence either. A target with no `.mcp.json`, an unparsable one,
one with an empty `mcpServers`, or one whose `mcpServers` names no usable `MCP_GITLAB_HOST` (or more than
one distinct host) is treated as "not adopted" and the fence is left un-wired (or actively un-wired if a
previous run had armed it and the target has since lost its determinable host) — the fail-toward-
NOT-arming direction, the opposite of that hook's own fail-closed leg, deliberately: an unconfigured
consumer must never end up with `glab`/`curl`/`wget`/`Read`/`Write`/`Edit`/`Glob`/`Grep` denied and no
replacement in reach. Every run
reports which of the three states applied (`ARMED` / `NOT wired` / `DISARMED`) as a visible bootstrap log
line, covering both hooks together — never silently. **This
repository is itself such a consumer:** its own `.mcp.json` (Task #258, one entry per role) is already
committed at HEAD, so the next self-re-vendor after the release that ships Task #273 arms both fences
here too, in the same pass that first brings both hooks themselves into `.claude/tooling/hooks/` —
intended, not an oversight.

**MCP server pre-approval for a dispatched sub-session (Task #301).** Found during the #300 run: a
DevOps sub-session dispatched under the v2.0.0 agent-defs — the first dispatch whose only GitLab channel
is `tooling/mcp-gitlab/` — found all seven `mcp-gitlab-*` servers `⏸ Pending approval`, unable to do
anything at all. **Established empirically (`claude mcp list` against a throwaway directory, cross-checked
with a real `claude -p` tool call — never derived from documentation), not assumed:**
* Two separate gates. (1) **Workspace trust** (`hasTrustDialogAccepted` on the directory's own entry in
  the user's global `~/.claude.json`) — a one-time, per-machine, per-directory decision no committed file
  can seed; non-interactive `-p` mode does NOT auto-grant it. (2) **Server pre-approval** — an
  `enabledMcpjsonServers` array or an `enableAllProjectMcpServers` flag. Once trust already holds, BOTH
  keys work identically, and BOTH the committed `.claude/settings.json` and the git-ignored
  `.claude/settings.local.json` work identically — measured across all four combinations. Before trust is
  granted, none of the four does anything.
* **The preferred form was NOT abandoned — it was confirmed to actually work, then adopted.** The explicit
  list (`enabledMcpjsonServers`, never the blanket `enableAllProjectMcpServers`) in the COMMITTED
  `.claude/settings.json` (never the git-ignored `.claude/settings.local.json`) is what `bootstrap.sh` now
  writes: it is the only one of the four combinations that reaches a consumer through `bootstrap.sh` and
  survives a fresh clone, matching this project's own doctrine that nothing widens silently (the fence
  arms only from a committed `.mcp.json`; the same "nothing auto-approves a future addition" reasoning
  applies here to the blanket flag).
* **A dispatched sub-session reads both gates from the TOP-LEVEL session's own project directory, never
  from whatever working directory a dispatch prompt hands it.** Verified by omission: a linked worktree
  carries no `~/.claude.json` entry and no `.claude/settings.local.json` of its own (worktree git-ignored
  files are never materialized — see this section's own git-identity bullets, `field-notes.md` §7), yet a
  role dispatched into one reaches the MCP tools fine once the outer session's own directory is trusted
  and approved. Copying a settings file into a worktree fixes nothing; there is nothing there to seed.
* **Implementation.** `wire_settings_json()`'s `merge_js` now also loads
  `.claude/tooling/mcp-gitlab/policy.cjs`'s `ROLES` export (the SAME source step 6's `.mcp.json`
  generation already uses — never a second, hand-typed role list) and writes/prunes the corresponding
  `mcp-gitlab-<role>` names in `enabledMcpjsonServers`, merged (never clobbering an unrelated existing
  entry) and gated on the IDENTICAL `mcpJsonCommitted()` condition `gitlab-fence.cjs`'s own wiring uses —
  `ARMED`/`DISARMED`/`NOT wired`/`ARMING CHECK FAILED`, reported every run alongside the fence's own four
  lines, with its own distinct ARMING-CHECK-FAILED case for a `policy.cjs` load failure specifically.
* **What no file can do, stated as a printed step, not silently assumed:** every `ARMED` run also prints
  that this alone is not enough — the operator must separately have run `claude` interactively in the
  target directory at least once, before the first dispatched sub-session, and accepted its trust prompt.
  `docs/mcp-gitlab.md`'s new "Approval" section carries the operator-facing version of the same step;
  `field-notes.md` §11 carries the symptom and the measurement.
* **Rehearsed end-to-end (Task #301's own proof), not merely argued:** a throwaway, non-agent-core git
  repository was bootstrapped from a real tag with `--mcp-host`/`--mcp-project-id`, following only what
  `bootstrap.sh` itself printed (generate → commit `.mcp.json` → re-run to arm, exactly as "Registration"
  already documents) — confirmed `NOT wired` before `.mcp.json` was committed, `ARMED` (all 7 role names
  written) after, idempotent on a third run, a consumer's own unrelated `enabledMcpjsonServers` entry
  preserved across a re-run, and `DISARMED` (only the 7 role names removed, the unrelated entry kept) once
  `.mcp.json` was removed from git HEAD again. With the one unavoidable manual step (workspace trust)
  applied the same way accepting the interactive dialog would, a `claude -p` session in that same
  throwaway directory reached a real `mcp__mcp-gitlab-devops__health` call and got back `OK: health check
  passed.` — proof the mechanism works end to end, not merely that the file gets written.
* **This machine's own state.** The main checkout's `.claude/settings.local.json` already carries a
  manually-added `enabledMcpjsonServers` workaround from the #300 run — now redundant once this
  repository's own `.claude/settings.json` carries the same list via the next self-re-vendor (one-tag
  lag, same as every other `bootstrap.sh`-generated entry — see the wiring-rule bullet above). Removing
  it is a decision for whoever holds that checkout, not made by any dispatched role here (`.claude/`
  drift-guard scope; a dispatched worktree session cannot write to the main checkout at all).
* **Scope check, recorded rather than left unsaid (same discipline Task #300 applied to `stack/`): no
  other CI/generated surface this repository authors for consumers is affected by this Task.** `stack/`
  (the `java` layer) names nothing MCP-related; the only generated surfaces touched are `.mcp.json`
  (already covered by "Registration" above) and `.claude/settings.json` (this bullet).

## 9. Release & versioning (`workflow.md` §12)

* Version single-source: **none — the annotated git tag `vX.Y.Z` on `master` IS the release.** There is
  no build-file version.
* The only version string actualized by hand: the `TAG=` line of the vendoring example in `README.md`
  (step 1) — named here without quoting its current value, since a copy would be stale the moment the
  next tag is cut. The `agent-core@<tag>` mention inside `.gitlab-ci.yml`'s managed block is regenerated
  by `bootstrap.sh` and is never hand-edited.
* **This project's answer to the vendored slot** (`core/templates/project_params.md`, "Release &
  versioning") **is the `TAG=` line above — no other file in this repository states the current version
  in prose.** The rule that makes that the *only* permitted line — and what every other
  version-referencing mention (a machine-written `VENDORED` header, a historical mention, a copy-paste
  placeholder such as `stack/java/maven-parent.md`'s `<parent>` version) is exempt from it — is
  `workflow.md` §8, not restated here (Task #157). It lands in `core/` via this Task, so this
  repository's own vendored `.claude/workflow.md` only picks it up at the next self-re-vendor
  following the release that ships this Task — the normal one-tag lag `workflow_overrides.md` §12
  already documents, not a broken pointer in the meantime. **The carve-out that already applied here
  before the rule had this portable home:** the `TAG=` line is exempt from its own prohibition because
  it is the actively-maintained source the value comes from, not a copy of it (Task #119, #155).
* Release-verification recipe at the target version: **none — there is nothing to build.**
* Publish/deploy after the tag: `scripts/publish-release.sh`, run by the `publish-release` CI job on a
  `vX.Y.Z` tag pipeline on project `3`, mirroring the tag's full tree to the public repository.
* **Second publish target, since Task #107: `pom.xml`, this repository's own `pom`-packaging parent
  POM** (`com.kekrop-lab.agent-core:agent-core-parent`), deployed by the `publish-maven-parent` CI job
  on the SAME `vX.Y.Z` tag pipeline, to project `3`'s own Maven Package Registry —
  `${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/packages/maven` (i.e.
  `http://localhost:8929/api/v4/projects/3/packages/maven` from outside CI, `PRIVATE_API_V4_URL_OVERRIDE`'s
  target from inside a runner job container, per the connectivity note above). **The artifact version
  equals the tag version** — the job passes `-Drevision=<tag without the leading v>` to `mvn deploy`;
  `pom.xml`'s own `<revision>` default (`0-SNAPSHOT`) is never itself published. Auth is the
  GitLab-documented CI-job-token recipe (`scripts/ci-maven-settings.xml`, an `httpHeaders` server entry
  templated by `-Dmaven.auth.header.name`/`-Dmaven.auth.header.value` so the same file also serves a
  manual rehearsal with `Private-Token` instead of `Job-Token`) — no extra CI/CD variable to provision;
  `CI_JOB_TOKEN` is already scoped to this job's own project. This is a genuinely DIFFERENT publish
  target from the bullet above: the parent POM is never mirrored to the public `gitlab.com` project —
  only this private instance's own registry, since the intended consumer is a sibling project on the
  SAME GitLab instance. See `stack/java/maven-parent.md` for the consumer-facing contract (`<parent>`,
  registry resolution, the Spring Boot BOM-import constraint) and `pom.xml`'s own header for the
  build-configuration this artifact carries.
* **CI/CD variables on project `3`** (Settings > CI/CD > Variables), used by `scripts/publish-release.sh`:
  * `PUBLIC_PUBLISH_TOKEN` — masked+protected, `api` + `write_repository` scope on the public mirror
    project. Wired.
  * `PRIVATE_API_V4_URL_OVERRIDE` — **not masked**, not protected, value `http://gitlab:8929/api/v4`.
    Preferred over the predefined `CI_API_V4_URL` (`http://localhost:8929/api/v4`, derived from this
    instance's external URL) when the script reads back this project's own private Release object,
    because `localhost` inside the `local-docker-runner` job container resolves to the container
    itself, not the GitLab host — a deterministic connect failure (exit 7), not a flake (Task #84).
    `http://gitlab:8929/api/v4` is the address empirically confirmed reachable: it answered — 401
    without a token, then 200 with a valid token against `projects/3` — rather than failing to
    connect. The runner-side mechanism that makes that address reachable (the shared Docker network
    and the runner's own network configuration) is this instance's infrastructure, not this project's
    to state: it is recorded in `kekrop-lab/infra` (`runner/config.toml`). **Wired** — the
    Architect added it as a project CI/CD variable on project `3` after Task #84 determined the
    value. Creating/updating a project CI/CD variable needs Maintainer (40+, GitLab's documented
    minimum). This project's Architect holds Owner (50), clearing that requirement with room to
    spare; every execution role, including DevOps, holds only Developer (30) (§7 above) and does
    not clear it. So DevOps only determines and records the value while the Architect wires it.
  * `CONTRACT_CHECK_TOKEN` — masked+protected, a PAT with at least `read_api` scope on project `3`,
    used by `scripts/contract-check.cjs` (§4 above, Task #289). **Wired, as of Task #293 — option (a)
    below was chosen.** A dedicated project access token (id `20`, Reporter, expires 2027-08-25 —
    deliberately not any role identity's own PAT) is this variable's value, and a protected-branch rule
    for pattern `chore/release-v*` was added alongside it. **Re-checked live at this Task, not merely
    transcribed:** `GET projects/3/protected_branches` (readable at Coder's own Developer role — unlike
    the variables endpoint below, this one is not gated above Developer) confirms the `chore/release-v*`
    entry exactly as recorded: `push_access_levels` and `merge_access_levels` both `40` (Maintainers),
    `allow_force_push: false`. Proven green on a real pipeline: pipeline `2859` on probe branch
    `chore/release-v9.9.9`, `contract-check` job — **id `9190`, not `5049`.** This Task re-read the job
    directly: `5049` 404s on this project, while job `9190` on pipeline `2859` is the real
    `contract-check` run, `stage: publish`, `status: success`, and its own trace ends
    `OK: contract-check passed (self-test + 8 live contract points against http://gitlab:8929, 10
    fake-file groups named not-covered, 3 named as carrying no GitLab fake to compare)` — the pipeline
    id and branch #293 recorded both check out; only the job id was wrong, corrected here rather than
    carried forward (this Task's own reason for existing: not repeating a since-falsified record).
    **What could NOT be independently re-verified at Coder's own Developer role, and is recorded here as
    inherited from Task #293's own close rather than re-proven:** the variable's own masked+protected
    flags and the access token's exact scope/Reporter role/expiry — `GET projects/3/variables` answers a
    bare `403` and `GET projects/3/access_tokens/20` a bare `401` at this permission level, the same
    Maintainer/Owner-only floor `field-notes.md` §6 already documents for CI/CD variable management.
    **The accepted cost, recorded alongside the decision rather than left implicit:** protecting
    `chore/release-v*` this way exposes every job on every `chore/release-v*` pipeline to EVERY
    protected CI/CD variable on this project, not only this one — **`PUBLIC_PUBLISH_TOKEN` included**,
    which before this rule reached only `master` and `v*` tags. A release-branch pipeline (and any
    `kind::bug` fix branch merged into it, per `workflow.md` §12 step 5, once its own merge lands on the
    release branch) now runs with the same publish credential a tag pipeline carries, days before that
    credential's own job (`publish-release`, gated on `$CI_COMMIT_TAG`) would ever use it — accepted as
    the tradeoff of choosing (a) over (b), not a free win.
* **Release-branch push authority (`workflow.md` §12's "who pushes to the release branch" bullet;
  checklist steps 2 and 9, dispatched to Tech-Writer).** The `chore/release-v*` protected-branch rule
  recorded just above (`push_access_levels`/`merge_access_levels` both `40`, Maintainer) sits above every
  execution identity, all Developer (§7) — Tech-Writer included. Steps 2 and 9 are the ones this project
  actually dispatches onto that branch (steps 3-4 do not apply here, `workflow_overrides.md` §12).
  **The Architect performs the push to the release branch; a role dispatched for either step commits its
  work and returns (Task #320).** The Architect holds Owner (50) on this project, clearing the Maintainer
  (40) bar with room to spare.
  * **The alternative considered and rejected: lowering `push_access_level` to Developer.** An early
    draft of Task #320 argued against this on the grounds that it would expose every protected CI/CD
    variable — `PUBLIC_PUBLISH_TOKEN` included — to release-branch pipelines. **That reasoning is wrong,
    and is corrected here rather than carried forward:** a protected variable reaches a pipeline because
    the *ref* is protected, not because of who may push to it — the exposure recorded above (the
    "accepted cost" under `CONTRACT_CHECK_TOKEN`) was created the moment `chore/release-v*` was protected
    at all, and lowering `push_access_level` alone would leave the branch protected and change that
    exposure not one bit. **The actual reason the Architect-pushes option was chosen instead:** it is
    documentation-only — this same Task changes nothing live — whereas lowering `push_access_level` is a
    live project-settings mutation, Owner-only and a separate authorization from any one release, out of
    this Task's scope.
* **Release-branch hardening — protected tags (`workflow.md` §12):** a protected-tag rule for pattern
  `v*` exists on project `3` with `create_access_levels` = access level 30 ("Developers + Maintainers").
  Tag creation is **not** restricted to the Architect — every execution identity (all Developer per §7)
  clears the bar and could create a release tag on its own. Recorded at the v1.26.0 cut, 2026-08-20;
  re-read unchanged at the v2.0.0 cut, 2026-08-23.
* Extra step this project owns, after the tag is published: re-vendor its own `.claude/` from the
  **public** mirror at that tag — see `workflow_overrides.md` §12 for why that step exists and why the
  one-tag lag it implies is normal.
* Adoption notes channel (`workflow.md` §12 step 9): `adoption/` at the repository root — deliberately
  outside every layer's own tree (`core/`, `tooling/`, `stack/<name>/`), which is what makes it
  unvendored by construction rather than by convention; full account in `docs/reference.md`'s
  "`adoption/`" bullet.
* **Milestones** — in use, one per release. Backfilled milestones v1.1.0–v1.9.0 exist (closed, Task #76,
  2026-08-07); the release checklist's milestone step (`workflow.md` §12) creates/sweeps/closes the next
  one at the next tag cut — in `.claude/workflow.md` itself that step lands only after the next
  re-vendor (`workflow_overrides.md` §12) — and a best-guess next version MAY be created ahead of the
  cut for mid-cycle assignment, per the same section.
* **SemVer policy.** The "public API" of this repository is what a consumer's `.claude/` receives:
  * **major** — either of two bases, and the second is a judgement, not a mechanical test:
    * a **break in the vendoring mechanism itself**: an incompatible change to `bootstrap.sh`'s
      invocation contract, to the `.claude/instructions.yml` manifest format, or to a vendored
      destination path, such that an existing consumer's re-vendor fails outright. None has been cut on
      this basis so far.
    * a release the maintainer deliberately marks as **significant** — a decision to signal weight,
      taken by the user at the cut, never derived from the diff. Recording it here rather than leaving
      it unwritten is the point: a major nobody can find a rule for reads as a mistake, and this one is
      not. The reason for a given cut belongs in that release's own milestone description, where it is
      written when the milestone is created rather than reconstructed at the tag.
    **`v2.0.0` is the first major, cut on the second basis.** Its milestone records the reason: the MCP
    gateway to GitLab, and that every consumer must adopt the server, the rewritten instruction text and
    the machine-readable `depends-on` format. By the first basis alone it would not have been one — a
    consumer's re-vendor at `v2.0.0` succeeds and the new fences stay disarmed until that consumer
    adopts the server.
  * **minor** — new or reshaped instruction content that a consumer picks up by re-vendoring: a new
    vendored file or layer, new role behavior, a new project-side stub the consumer must fill in. This
    is the normal bump (v1.1.0, v1.3.0, v1.4.0, v1.5.0, v1.6.0 were all of this shape).
  * **patch** — wording, comments and doc actualization only; no change to the vendored file set and no
    change to behavior a consumer depends on (v1.3.1, v1.3.2, v1.5.1).

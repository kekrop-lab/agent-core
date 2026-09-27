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

Provisioned by `tooling/provision-tracker.sh` unless noted.

* `kind::` — `chore` (used), `feature` (provisioned, unused so far), `bug` (used, #110).
  `kind::constraint` was deleted from project `3` (Task #171, the minimal-mandatory-set decision).
* `issue::` — `backlog`, `planned`, `resolved`.
* `status::` — used: `backlog`, `ready`, `impl`, `review`, `awaiting-answer` — `status::ready` is a
  mandatory stop on this project's actual route (`backlog → ready → impl → review`,
  `workflow_overrides.md` §3), an earlier omission here despite every Task passing through it. Exist on
  the instance, unused here: `status::planning` (reachable from `status::backlog` per the engine's own
  graph, but not part of this project's actual route — `workflow_overrides.md` §3), `status::tests`,
  `status::verify` (QA is not dispatched — `workflow_overrides.md` §11).
* Signalling — used: `handoff::done`, `review::approved`, `blocked`, `follow-up` (id `109`, colour
  `#F39C12`, description matching `provision-tracker.sh`; marks a work item created mid-run as a loose
  end, `workflow.md` §7). Unused: `qa::passed` (same QA reason). `handoff::answered` (#341) — the
  direction signal for `status::awaiting-answer`, modelled on `handoff::done` — **is already created on
  the live tracker**: `labels_ensure`'s own `alreadyExisted` result (Task #522's run) found it already
  present, so the earlier "not yet created" wording here was stale, not merely unfinished — no Task
  actually created it. It stays provisioned-but-so-far-unused, same as `qa::passed`.
  `review::not-applicable` (#516) — the Architect-only carve-out `mr_merge` accepts in place of
  `review::approved` for a measurement-only MR — **is now created on the live tracker**: that same
  #522 `labels_ensure` run's `created` result. It is likewise provisioned-but-so-far-unused on this
  project (no measurement-only MR has used it yet). `handoff::question` (agent-core Task #567) — the
  widened `handoff_signal` tool's other end-of-dispatch signal (`kind: "question"`), for a sub-session
  escalating an ambiguity per `workflow.md` §11 — **not yet created on the live tracker as of this
  Task**; the next `labels_ensure` run (Architect-only) brings it into existence, same path
  `handoff::answered`/`review::not-applicable` took above.
* `module::` — none, and none may be invented (`workflow_overrides.md` §2).
* `repo::` — group-level, shared across `kekrop-lab`. This project's marker: `repo::agent-core`.
  **Not** provisioned by `provision-tracker.sh` (a project-level copy would shadow the shared group
  label).
* Closing is a *state*, not a label — since the `v1.16.0` adoption of the vendored terminal step
  (`workflow_overrides.md` §3), closing removes the current `status::*` label and adds none; no terminal
  `status::*` label exists on this project. `status::closed` and `status::in-progress` (GitLab
  auto-created artifacts; the latter never used) were swept off every item and deleted from project `3`
  at that same adoption.
* **Deleting a label anonymizes its history rather than erasing it** — every surviving
  `resource_label_events` row that named `kind::constraint`, `status::closed` or `status::in-progress`
  now reads `label: null` (`field-notes.md` §1). Why both deletions accepted that cost anyway:
  `docs/decisions/project_params.md` §2.

## 3. Branching & concurrency (`workflow.md` §4)

* Task branch pattern: `task/<iid>-<slug>` (e.g. `task/22-tooling-lab-leaks`).
* Release branch pattern: `chore/release-v<X.Y.Z>`; the self-re-vendor follow-up uses
  `chore/agent-core-v<X.Y.Z>` (§9 below) — both are shipped defaults in `policy.cjs`'s
  `validateBranchName` (the third, `DEFAULT_REVENDOR_BRANCH_PATTERN`, fixed at #312 after briefly
  disagreeing with `tooling/apply.sh`'s own hardcoded output). This project declares no
  `naming["extra-branches"]` — the three shipped defaults are the whole set.
* `tooling/milestone-reconcile.sh` (`workflow.md` §12 step 8): `--task-branch-regex` needs no override
  (the vendored default matches the task pattern above). `--exclude-branch-regex` DOES need one — this
  project has two non-task branch patterns, not the vendored default's one:
  `--exclude-branch-regex '^chore/(release|agent-core)-v[0-9]+\.[0-9]+\.[0-9]+$'`. `--release-branch`
  (Task #225) needs no override (its default, `chore/release-<milestone>`, already matches).
* Isolation mode (`workflow.md` §11): **always** — every dispatch, solo or concurrent, gets its own git
  worktree; the concurrent-only opt-out is not taken. Cost is zero here: no build, markdown and shell
  only, so a fresh worktree per dispatch loses nothing.
* Concurrency model: dispatches may also run in parallel, up to the cap below — every dispatch, parallel
  or solo, is isolated in its own worktree per the isolation mode above, so no dispatch is ever
  serialized purely for lack of isolation. Every worktree shares this repository's single
  `.git/config`, so `field-notes.md` §7's identity/credential rules apply regardless.
* Parallelism cap (`workflow.md` §11): **3**.
* This repository ships its own root `.worktreeinclude` (verified empirically, `field-notes.md` §7),
  listing `.claude/agent_config.md`: the harness copies it into every worktree it creates
  automatically, no dispatch-time step needed. Add an entry there, never a manual copy, should another
  git-ignored file ever need the same treatment.
* **`.claude/secrets/` is deliberately NOT copied into a worktree (#272).** A role resolves its own PAT
  itself, from `git`, instead: the MCP server's `readPatFileInternal()` and each role's own
  push-credential step both fall back to the MAIN worktree's `.claude/secrets/gitlab/<role>.pat` via
  `git rev-parse --path-format=absolute --git-common-dir` (the same path from either the main checkout
  or a linked worktree). The shell/`git push` side resolves `SECRETS_DIR` the identical way, consumed
  only inside a `git`/`glab`-headed command per `field-notes.md` §7's discipline — never as a bare
  standalone read. Verified empirically, including a five-case table-driven oracle
  (`tests/mcp-gitlab-client.test.sh`, §4 below, added in MR !300's own rework round).
* Shared state outside the worktree: **none** — no database, fixed port, build cache, licence server or
  cloud tenant to contend over; the only gate is the local drift-guard script (§4 below).

## 4. Quality gate commands (`workflow.md` §5)

The *shape* of this project's gate deviates from the methodology — see `workflow_overrides.md` §5.

**Format (since Task #340): every CI-job fact is a DECLARED FIELD in the `ci-job-facts` block below,
never a claim made in prose.** `scripts/check-ci-params-drift.cjs` parses that block ONLY and compares
it, field by field, to what `.gitlab-ci.yml` actually says — no other text in this file, including this
paragraph, is ever read by that checker. Full model: `scripts/check-ci-params-drift.cjs`'s own header.
Why this format was adopted: `docs/decisions/project_params.md` §4.

* **Cheap leg — the drift guard**, run from the repo root: `sh tooling/instructions-drift.sh` (source;
  agent-core's own `.claude/` is pinned to the last tag between releases). CI: the `instructions-drift`
  job runs the vendored copy on every MR pipeline (see the `ci-job-facts` block for its exact
  image/script/rules/`successSignature`) and counts toward the merge gate's "green MR pipeline" leg
  (`workflow.md` §6).
* **Known interim breakage: `/sync-instructions` is genuinely blocked in THIS repository right now, by
  this repository's own `script-allowlist-guard.cjs` hook (Task #438), until the next re-vendor.** That
  hook denies any agent-session invocation of a `tooling/`/`.claude/tooling/` script carrying no
  `Classified` marker (Task #445's format) — `.claude/tooling/sync-instructions.sh`,
  `.claude/tooling/instructions-drift.sh` and `.claude/tooling/closing-keyword-guard.sh` all currently
  carry none, because agent-core's own vendored `.claude/tooling/` copy is still pinned to v2.0.11,
  which predates #445's marker rollout — even though the SOURCE copies under `tooling/` already carry
  theirs (dogfooded via `AGENTS.md` Part 2 §1's "hooks run from source" rule). The guard's own deny
  message is deliberately honest about this rather than suggesting a hand-edit of the vendored file
  (which `vendored-file-write-fence.cjs`/the drift guard above would themselves refuse): it names the
  file as a vendored copy and points at the next deliberate re-vendor. **Workaround in THIS repository
  specifically** (not available to an ordinary consumer, which has no root-level `tooling/` of its own):
  run the SOURCE copy directly, e.g. `bash tooling/sync-instructions.sh` instead of
  `bash .claude/tooling/sync-instructions.sh` — or perform the re-vendor itself
  (`bash bootstrap.sh --target . --layers core,tooling --tag vX.Y.Z --source-url
  https://gitlab.com/kekrop-lab/agent-core/instructions.git`, `AGENTS.md` Part 2 §1), which brings the
  marker into `.claude/tooling/` along with everything else the tag ships and clears this interim state
  for good.
* **Expensive leg — the contract check (Task #289).** Not a static-analysis pass (there still is none) —
  the same cadence: slow, needs live state, not run per-MR. `scripts/contract-check.cjs`
  (project-specific, never vendored) asserts that the hand-written GitLab fakes under
  `tests/mcp-gitlab-*.test.sh` answer in the SHAPE and VALUE VOCABULARY the live instance actually uses,
  not merely what a fixture's own author once believed (the #286 defect class: a REST `state` value
  `'opened'` seeded where the real value is `'OPEN'`, which hid three dead tools behind a green suite —
  #280 §6.2). Self-tests offline
  first (`--self-test-only`, no token/network) and HALTs before any live call on failure; deliberately
  read-only (discovers/reads existing tracker items only). Current coverage — thirteen contract points,
  twelve `NOT_COVERED` fake-file groups, two files carrying no fake at all — is the script's own
  header/`--self-test-only` banner's count now, not this bullet (a number that went stale under
  concurrent Tasks #343/#338 is exactly what this rewrite stopped tracking by hand).
  * Live invocation: `node scripts/contract-check.cjs --host <base-url> --project <full-path>`, needing
    `GITLAB_TOKEN` (a PAT, `read_api` scope, sent as `PRIVATE-TOKEN`, exported inline per
    `field-notes.md` §6/§7).
  * CI: the `contract-check` job (stage `publish`), fires on a `vX.Y.Z` tag or `chore/release-vX.Y.Z`
    branch pipeline, guarded by `$CI_PROJECT_ID == "3"`. Host: `PRIVATE_API_V4_URL_OVERRIDE`
    (`http://gitlab:8929/api/v4` — §9 below) over `CI_API_V4_URL` (container-unreachable, Task #84's
    defect class), trailing `/api/v4` stripped. Credential: `CONTRACT_CHECK_TOKEN`, a masked+protected
    CI/CD variable this job requires but cannot provision itself (needs Maintainer+, no execution role
    holds it) — fails loudly, never silently, if absent.
* **Known noise — CRLF (Task #88).** `core.autocrlf=true` (unset here, both locally and globally)
  materializes vendored `.claude/` files as CRLF after checkout/merge/pull. The guard's `sha256sum -c
  --strict` fails such files against the LF-hashed manifest; a second pass strips CR and sorts each
  failure into **line-endings-only** (passes) or **genuine drift** (fails, non-zero exit) — so a purely
  CRLF working tree still exits 0 to its declared `successSignature`, as of `v1.15.1`.
* **`closing-keyword-guard`'s MR title/description channel is NOT wired (Task #128 — avoiding the #115
  failure mode of silently passing off partial coverage as complete).** A job's own
  `CI_JOB_TOKEN` can read its own MR only via a `JOB-TOKEN` header; the vendored script hardcodes
  `PRIVATE-TOKEN`, which 404s for the same token (probed live: pipeline 1286, job 2888, MR !138) —
  wiring it would hard-fail every run, not "scan and find nothing". Consequence: that channel stays a
  manual pre-merge check — the Architect runs the guard by hand
  (`--host http://localhost:8929 --project kekrop-lab/agent-core/instructions --mr-iid <iid>`,
  `GITLAB_TOKEN` exported inline) before un-Drafting (§5 below). A stored-PAT CI/CD variable to close
  this gap is a separate, heavier decision, not made here.
* Proof of work beyond the portable minimum: nothing extra — MR iid, pipeline id/status, and the
  drift-guard output line for any `.claude/`-touching change.
* **Pipeline auto-cancel / `interruptible` (Task #300).** `auto_cancel_pending_pipelines` was already
  `enabled` — GitLab additionally requires every job of a still-`running` pipeline to be `interruptible:
  true` (default `false`, absent from this file before this Task) before it actually cancels them (why
  this was worth adding: `docs/decisions/project_params.md` §4).
  **Drawn by CONSEQUENCE, not stage name:** `interruptible: true` on every read/compute-only job (every
  `verify` job, plus `contract-check` despite its `publish` placement, plus `check-tests-wired`); NOT on
  a job that performs an external write (`publish-release`, `publish-maven-parent`,
  `sync-instructions`), since an aborted mid-write leaves state half-done. `interruptible: true`
  measurably has no effect on a `when: manual` job on this GitLab version (established empirically,
  `stack/java/ci/qodana.yml`'s own header) — moot for `sync-instructions` either way. **Empirical proof,
  MR !329:** commits `8134c41` then `864b196` started pipelines 2907/2908; 2907 went `running` →
  `canceling` → `canceled` (4s) with no manual cancellation. This project's own settings page / exact
  GitLab version is not independently re-readable by an execution role (no MCP tool covers it, the
  fence denies raw `glab`/`curl` calls here) — `auto_cancel_pending_pipelines: enabled` and self-hosted
  GitLab CE `19.2.0` (from `stack/java/ci/qodana.yml`'s header) are carried forward as established fact.

### CI job facts (mechanically checked — declared fields only)

Every job `.gitlab-ci.yml` defines has exactly one entry below. `scripts/check-ci-params-drift.cjs`
reads this fenced block and nothing else in this document — see that script's own header for the full
comparison model (existence both directions, stage, image, installs, rules, command, and
successSignature where declared) and its own explicit "what remains trusted" list.

```ci-job-facts
[
  {
    "job": "publish-release",
    "stage": "publish",
    "image": "alpine:3.20",
    "installs": [
      "git",
      "curl",
      "jq",
      "bash"
    ],
    "rules": "tag",
    "command": [
      "apk add --no-cache git curl jq bash >/dev/null",
      "bash scripts/publish-release.sh"
    ],
    "successSignature": null
  },
  {
    "job": "publish-maven-parent",
    "stage": "publish",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "tag",
    "command": [
      "export MAVEN_ARTIFACT_VERSION=\"${CI_COMMIT_TAG#v}\"",
      "export CI_API_V4_URL=\"${PRIVATE_API_V4_URL_OVERRIDE:-$CI_API_V4_URL}\"",
      "echo \"publish-maven-parent - publishing pom.xml as ${MAVEN_ARTIFACT_VERSION} to project ${CI_PROJECT_ID}'s Maven Package Registry via ${CI_API_V4_URL}\"",
      "mvn --batch-mode --no-transfer-progress -s scripts/ci-maven-settings.xml -Drevision=\"${MAVEN_ARTIFACT_VERSION}\" -Dmaven.auth.header.name=Job-Token -Dmaven.auth.header.value=\"${CI_JOB_TOKEN}\" deploy"
    ],
    "successSignature": null
  },
  {
    "job": "contract-check",
    "stage": "publish",
    "image": "alpine:3.20",
    "installs": [
      "nodejs"
    ],
    "rules": "tag-or-release-branch",
    "command": [
      "apk add --no-cache nodejs >/dev/null",
      "export CONTRACT_CHECK_API_V4_URL=\"${PRIVATE_API_V4_URL_OVERRIDE:-$CI_API_V4_URL}\"",
      "export CONTRACT_CHECK_HOST=\"${CONTRACT_CHECK_API_V4_URL%/api/v4}\"",
      "export GITLAB_TOKEN=\"${CONTRACT_CHECK_TOKEN:?CONTRACT_CHECK_TOKEN is not set - a Maintainer/Owner must provision a masked+protected read_api PAT CI/CD variable before this job can run live (see this job's own comment)}\"",
      "echo \"contract-check - live run against ${CONTRACT_CHECK_HOST}\"",
      "node scripts/contract-check.cjs --host \"${CONTRACT_CHECK_HOST}\" --project \"kekrop-lab/agent-core/instructions\""
    ],
    "successSignature": null
  },
  {
    "job": "check-merge-gate-legs",
    "stage": "publish",
    "image": "alpine:3.20",
    "installs": [
      "nodejs"
    ],
    "rules": "tag-or-release-branch",
    "command": [
      "apk add --no-cache nodejs >/dev/null",
      "export CONTRACT_CHECK_API_V4_URL=\"${PRIVATE_API_V4_URL_OVERRIDE:-$CI_API_V4_URL}\"",
      "export CONTRACT_CHECK_HOST=\"${CONTRACT_CHECK_API_V4_URL%/api/v4}\"",
      "export GITLAB_TOKEN=\"${CONTRACT_CHECK_TOKEN:?CONTRACT_CHECK_TOKEN is not set - a Maintainer/Owner must provision a masked+protected read_api PAT CI/CD variable before this job can run live (see this job's own comment)}\"",
      "echo \"check-merge-gate-legs - live run against ${CONTRACT_CHECK_HOST}\"",
      "node scripts/check-merge-gate-legs.cjs --host \"${CONTRACT_CHECK_HOST}\" --project \"kekrop-lab/agent-core/instructions\""
    ],
    "successSignature": null
  },
  {
    "job": "closing-keyword-guard",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "git fetch origin \"$CI_MERGE_REQUEST_TARGET_BRANCH_NAME\"",
      "sh .claude/tooling/closing-keyword-guard.sh --default-branch \"origin/${CI_MERGE_REQUEST_TARGET_BRANCH_NAME}\" --ref HEAD --commit-channel-only"
    ],
    "successSignature": "OK: no closing-keyword references found in $COMMIT_COUNT commit(s) in $RANGE — MR title/description was NOT scanned (--commit-channel-only given)"
  },
  {
    "job": "closing-keyword-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/closing-keyword-guard.test.sh"
    ],
    "successSignature": "OK: all closing-keyword-guard.sh table-driven cases passed (commit-message channel + MR title/description channel + default-posture / --commit-channel-only)"
  },
  {
    "job": "hook-tokenizers-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/hook-tokenizers.test.sh"
    ],
    "successSignature": "OK: all hook-tokenizers.test.sh table-driven cases passed (glab-identity.cjs + bash-host-guard.cjs + gitlab-fence.cjs + gitlab-secrets-file-fence.cjs + commit-message-guard.cjs, shared shell-tokenize.cjs, host platform: $HOST_PLATFORM)"
  },
  {
    "job": "version-check-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/version-check.test.sh"
    ],
    "successSignature": "OK: all version-check.test.sh table-driven cases passed (live success behind/current writes the cache, live failure warns from a same-source cache with its own cached+dated marker, a live timeout stays bounded to its own overridden budget while still warning from cache, no-cache/corrupt-cache/wrong-source-cache all degrade to silence, a failed live lookup's own detached background refresh writes a fresh cache within a bounded poll, and a forced writeCacheAtomic() rename failure still exits 0 and leaves no stray *.tmp file)"
  },
  {
    "job": "worktree-isolation-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/worktree-isolation-guard.test.sh"
    ],
    "successSignature": "OK: worktree-isolation-guard.cjs is withdrawn as of #465 and unconditionally allows every case it used to deny (direct, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike), including the exact shape that used to regress the Architect's own interactive session in the main checkout"
  },
  {
    "job": "git-bans-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/git-bans-guard.test.sh"
    ],
    "successSignature": "OK: git-bans-guard.cjs denies git remote set-url, git config [--replace-all] remote.<name>.url/pushurl sets (reads and unrelated keys stay allowed), a credential-shaped argument on a git command line (bare URL, -c remote.<name>.url=/pushurl=) without ever reproducing the matched secret in its own deny message, a force-push (-f/--force/--force-with-lease/+refspec), and --no-verify (git commit's own -n alias included, git push's own -n/--dry-run excluded) on git commit/git push — direct, sh -c-wrapped, env-wrapped, VAR=-prefixed, and here-doc-fed (quoted and unquoted delimiter alike) — while allowing an ordinary push, git remote -v/add, git push -n (dry-run), a non-git command containing the word push, a prose here-doc body, and the project's own sanctioned read-only credential-helper push recipe; and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected"
  },
  {
    "job": "commit-identity-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/commit-identity-guard.test.sh"
    ],
    "successSignature": "OK: commit-identity-guard.cjs allows a git commit whose GIT_AUTHOR_*/GIT_COMMITTER_* match a §7 row (direct prefix, export+&&, sh -c-wrapped, --amend, the Architect's own inline row, here-doc-body-fed as of #397), fails open when project_params.md/§7 is absent, denies a missing, wrong-domain, cross-role-mismatched, partially-set, decoy-section, or here-doc-body-hidden identity, and (WIDENED leg) denies a git commit whose checkout carries a repository-local user.name/user.email even with an otherwise-valid inline identity, independently of project_params.md/§7, while a non-repository checkout still fails open; and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected"
  },
  {
    "job": "vendored-file-write-fence-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/vendored-file-write-fence.test.sh"
    ],
    "successSignature": "OK: vendored-file-write-fence.cjs denies a Write or Edit whose file_path names a .claude/instructions.yml-listed path, allows the identical call for a project-owned neighbour, .claude/instructions.yml itself, and a path outside .claude/, and fails open when the manifest is absent or malformed"
  },
  {
    "job": "dispatch-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/dispatch-guard.test.sh"
    ],
    "successSignature": "OK: dispatch-guard.cjs denies a role (coder/qa/reviewer/devops/runner/tech-writer) Agent dispatch whose label misses the §11 grammar, whose label names a different role than subagent_type, or whose isolation is not exactly \\\"worktree\\\", allows every non-role subagent_type regardless of label/isolation, and fails open on every unexpected payload shape"
  },
  {
    "job": "script-allowlist-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/script-allowlist-guard.test.sh"
    ],
    "successSignature": "OK: script-allowlist-guard.cjs denies a governed tooling/.claude/tooling script (direct, sh-c-wrapped, env/timeout/nice/subshell/eval/heredoc/substitution-wrapped alike) unless its own header carries a Classified agent-facing/hybrid marker, denies an undeclared/unreadable/decoy-marker script the same way, leaves a nested tooling/hooks/ script and anything outside tooling/ (scripts/, tests/) untouched regardless of marker, never misreads a node -e/--eval inline-text invocation as a script-file invocation, resolves a relative candidate against the Bash call's own effective cwd (tracked across a cd/pushd segment, and read from the payload's own cwd with no cd at all, delivered genuinely POSIX-form via MSYS_NO_PATHCONV=1 rather than silently MSYS-converted) rather than unconditionally against the project root, does not carry a cd/pushd's own cwd mutation across an || boundary, gives a vendored-path deny message that never advises hand-editing a vendored file, is proven live against this repository's own real ci-only and hybrid scripts including the cwd-bypass, POSIX-cwd, ||-guarded and pushd shapes, (Task #547) conditionally permits the sixth architect-only bucket based on the Bash call's own cwd rather than identity -- denying it inside a linked worktree (a fresh dispatch and a sibling live worktree alike) and permitting it from the main-checkout root, a plain subdirectory of it, or a payload carrying no cwd at all, with a dedicated deny message naming the bucket and the stated resumed-dispatch-fallback gap, proven both against a fixture and against this repository's own real remine-report-fields.cjs, and (Task #547 rework round 1) recognizes the identical governed script under a linked worktree's own physical tooling/.claude/tooling copy (any worktree name, main checkout or vendored-mirror shape alike) so a PLAIN RELATIVE invocation from inside a worktree is correctly governed too -- denying architect-only and human-only alike from a worktree cwd where both were previously silently permitted, while agent-facing (direct and vendored-mirror) stays correctly permitted now that it is finally actually governed"
  },
  {
    "job": "push-credential-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/push-credential-guard.test.sh"
    ],
    "successSignature": "OK: push-credential-guard.cjs denies a git push (direct, &&/;-chained, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike) missing either half of the credential-helper recipe or carrying the two halves out of order, for every resolved role including the Architect and an unresolvable one alike, with a ready-to-paste remedy naming the resolved role's own PAT file (or a generic placeholder when unresolvable) and never the worktree-absent literal .claude/secrets/gitlab/ path; denies a heredoc used to AUTHOR a document whose own body merely quotes a bare push (the documented Task #471 false positive, never a bug to route around); and allows the full recipe regardless of which PAT file it names (the PAT-ownership leg was removed at Task #455 — see the hook's own header), an ordinary git push wrapped in --dry-run, and any non-push/non-git command"
  },
  {
    "job": "mine-severity-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/mine-severity.test.sh"
    ],
    "successSignature": "OK: all mine-severity.cjs table-driven cases passed"
  },
  {
    "job": "milestone-reconcile-outcome-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-outcome.test.sh"
    ],
    "successSignature": "OK: all milestone-reconcile-outcome.test.sh cases passed (rules 1-4 incl. #339's own no-change shape and an absorbed iid that never merged, extractOutcomeFacts against realistic REST-notes fixtures, and the CLI's stdin/stdout wiring)"
  },
  {
    "job": "milestone-reconcile-adoption-outcome-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-adoption-outcome.test.sh"
    ],
    "successSignature": "OK: all milestone-reconcile-adoption-outcome.test.sh cases passed (missing/no-entry-needed/requires-entry buckets incl. the case-insensitive, prefix-only sentinel match, extractAdoptionFacts against realistic REST-notes fixtures, and the CLI's stdin/stdout wiring)"
  },
  {
    "job": "milestone-reconcile-adoption-state-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-adoption-state.test.sh"
    ],
    "successSignature": "OK: milestone-reconcile-adoption.sh state-parsing cases passed (live lowercase vocabulary classifies correctly [#403 regression], iid/state parity mismatch refuses loudly, a genuinely empty milestone reports OK honestly, a multi-paragraph adoptionEntryText counts as one entry not several [#403 rework r1 regression], an embedded '#NNN: ' cross-reference inside adoptionEntryText never falsely trips the internal consistency assert [#403 rework r2 regression], equal counts over unequal heading-anchor sets is caught and blocks [#404 regression])"
  },
  {
    "job": "milestone-reconcile-ancestry-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/milestone-reconcile-ancestry.test.sh"
    ],
    "successSignature": "OK: milestone-reconcile.sh's local ancestry preflight refuses a non-ancestor --previous-tag before any network call, naming both resolved SHAs and the 'git fetch --tags --force' remedy [#594], and an ordinary ancestor tag still reaches the first network call [#598]"
  },
  {
    "job": "check-status-transitions-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-status-transitions.test.sh"
    ],
    "successSignature": "OK: all check-status-transitions.cjs table-driven cases passed"
  },
  {
    "job": "mode-detector-parentless-task-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/mode-detector-parentless-task.test.sh"
    ],
    "successSignature": "OK: dispatch.md and turnkey.md detect a parentless status::ready Task as Task mode, never HALT (5 scenario(s) x 2 file(s), plus cross-file consistency)"
  },
  {
    "job": "inventory-report-gaps-classify-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/inventory-report-gaps-classify.test.sh"
    ],
    "successSignature": "OK: all inventory-report-gaps.cjs classifier table-driven cases passed (classifyTaskNotes found/none/legacy/ambiguous-error/unparseable-error + normalizeSchemaPath/ruleSummary/schemaGapClassKey + classifyReportAgainstSchema valid/missing-required/nullable-not-a-gap against the real shipped schema files + detectImplausibility hit/no-mr/real-commits/outcome-present-not-flagged + closeGatePathForRule/classifyAgainstCloseGate clean/token-split-unmeasured/mr-null-no-outcome against the real validateFinalizedCompleteness + describeSchemaGapRepairCost/describeCloseGateRepairCost + unionOfClasses/unionOfClassMap/buildClassSample)"
  },
  {
    "job": "measure-shadowed-report-notes-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/measure-shadowed-report-notes.test.sh"
    ],
    "successSignature": "OK: all measure-shadowed-report-notes.cjs classifier table-driven cases passed (classifyShadowImpact zero/one/two/many + non-empty detail)"
  },
  {
    "job": "report-completeness-oracle-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/report-completeness-oracle.test.sh"
    ],
    "successSignature": "OK: all report-completeness-oracle.cjs table-driven cases passed (module self-test subprocess + classifyDispatchEntry/classifyDispatchesForReport/classifyTiming/enumerateReportNotes/measureTaskFromNotes/aggregateProject/mergeProjectSummaries + default --out outside the working tree)"
  },
  {
    "job": "mine-dispatch-tokens-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/mine-dispatch-tokens.test.sh"
    ],
    "successSignature": "OK: all mine-dispatch-tokens.cjs table-driven cases passed"
  },
  {
    "job": "backfill-dispatch-tokens-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/backfill-dispatch-tokens.test.sh"
    ],
    "successSignature": "OK: all backfill-dispatch-tokens.cjs table-driven cases passed"
  },
  {
    "job": "backfill-dispatch-tokens-live-project-check-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/backfill-dispatch-tokens-live-project-check.test.sh"
    ],
    "successSignature": "OK: backfill-dispatch-tokens.cjs LIVE mode refuses a wholly-foreign --transcripts-dir before ever listing a single Task from GitLab (agent-core Task #605)"
  },
  {
    "job": "dispatch-token-journal-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/dispatch-token-journal.test.sh"
    ],
    "successSignature": "OK: tooling/dispatch-token-journal.cjs — journalPathForTranscript, parseDispatchLabel, mineTranscriptUsage (cross-checked against mine-dispatch-tokens.cjs), buildJournalEntry, appendJournalLine/readJournalEntries round-trip and malformed-line tolerance, deriveRoundUsage (first-stop passthrough, second-stop delta, a real measured five-stop sequence summing back to its own last cumulative total, and a decrease clamped at zero), and every documented error case all verified"
  },
  {
    "job": "transcript-message-cache-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/transcript-message-cache.test.sh"
    ],
    "successSignature": "OK: tooling/transcript-message-cache.cjs — cold read (one real open) vs. warm read (zero opens, identical answer), ten consecutive sweeps byte-identical to one, appends interleaved with reads matching one cold full read at the end (including a checkpoint-then-final message.id overwrite, never a sum), a partial trailing line withheld until it grows a real newline, a shrunk/truncated file forcing a full re-read rather than a stale offset, a deleted sidecar cache costing a real re-open but never changing the answer, bucketAgentMessagesCached() agreeing byte-for-byte with mine-dispatch-tokens.cjs's own uncached bucketAgentMessages(), and a genuinely missing transcript throwing rather than guessing"
  },
  {
    "job": "subagent-token-journal-hook-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/subagent-token-journal-hook.test.sh"
    ],
    "successSignature": "OK: tooling/hooks/subagent-token-journal.cjs — a good SubagentStop payload journals exactly one entry (numbers cross-checked against mine-dispatch-tokens.cjs), malformed stdin / no agent_transcript_path / a deleted transcript / a corrupted transcript line / a blocked journal target all leave the hook exiting 0 with no stderr, and a resumed agent's second stop over the same growing transcript journals only that round's own delta usage with started equal to the first stop's own ended"
  },
  {
    "job": "report-schema-normalize-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/report-schema-normalize.test.sh"
    ],
    "successSignature": "OK: report-schema-normalize.cjs: all cases passed"
  },
  {
    "job": "sync-instructions-layers-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/sync-instructions-layers.test.sh"
    ],
    "successSignature": "OK: all sync-instructions-layers table-driven cases passed (discover_layers() vs. exclusion case + literal genuine-layer set, extract_adoption_versions()/build_adoption_section() vs. the closing-keyword gate)"
  },
  {
    "job": "shipped-commands-vs-hooks-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/shipped-commands-vs-hooks.test.sh"
    ],
    "successSignature": "OK: every shipped bash block in core/commands/*.md and tooling/commands/*.md passes every Bash-matcher PreToolUse hook ($TESTED_FILES command file(s), $TOTAL_BLOCKS bash block(s) checked)"
  },
  {
    "job": "shipped-commands-preprocessor-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/shipped-commands-preprocessor.test.sh"
    ],
    "successSignature": "OK: no shipped command file in core/commands/*.md or tooling/commands/*.md contains a preprocessor-triggering bang-backtick sequence ($TESTED_FILES command file(s) checked)"
  },
  {
    "job": "mcp-gitlab-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "set -eu\nfor t in tests/mcp-gitlab-*.test.sh; do\n  echo \"=== running $t ===\"\n  sh \"$t\"\ndone"
    ],
    "successSignature": null
  },
  {
    "job": "git-credential-agent-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/git-credential-agent.test.sh"
    ],
    "successSignature": "OK: all git-credential-agent.sh cases passed (get/store/erase protocol + host refusal + token absent from traced command line + end-to-end push against a local throwaway git repository)"
  },
  {
    "job": "merge-gate-legs-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/merge-gate-legs.test.sh"
    ],
    "successSignature": "OK: all merge-gate-legs.sh table-driven cases passed (role_scoped_access_levels() + access_level:0 sentinel + --accept-discipline validation + exit-code contract)"
  },
  {
    "job": "check-shared-checkout-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-shared-checkout.test.sh"
    ],
    "successSignature": "OK: all check-shared-checkout.sh cases passed (usage, non-checkout, clean-on-default, clean-on-foreign-branch [the reproduced #489 regression], dirty-on-default, dirty-on-foreign-branch, detached HEAD, custom default-branch argument, registered-worktree-unignored, untracked-dir-under-worktree-prefix-not-registered [the #617 regression], worktree-plus-dirty-tracked-file, worktree-ignored-via-exclude, worktree-plus-wrong-branch, worktree-plus-sibling-dirt [the review-round-1 collapsed-parent regression])"
  },
  {
    "job": "pipeline-wait-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/pipeline-wait.test.sh"
    ],
    "successSignature": "OK: all pipeline-wait.sh table-driven cases passed (success after a genuine still-running poll + failed/canceled terminal statuses + timeout distinct from both + --mr-iid head-pipeline resolution incl. no-head-pipeline refusal + unknown pipeline id + usage error makes no network call + manual/blocked awaiting-action exit 5 naming the waiting job + scheduled delayed group still waits until timeout + unrecognized status still waits until timeout + manual pipeline with a failed jobs GET still exits 5 + STATUS_GROUPS cross-checked against pipeline-poll.cjs's own real, live object and this script's own real case arms, proven to fail on real drift by mutation + classifyPipelineStatus direct unit check)"
  },
  {
    "job": "bootstrap-target-resolution-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-target-resolution.test.sh"
    ],
    "successSignature": "OK: all bootstrap-target-resolution table-driven cases passed (TARGET canonicalization: . / ../x / absolute + arming-check outcomes: ARMED / NOT wired / ARMING CHECK FAILED / DISARMED + exit status: zero for genuine negatives, non-zero for check-could-not-run + reuse: same target/settings.json, second-call ARMING CHECK FAILED via the unchanged-detection early-exit path + #301 MCP-approval sibling: ARMED writes all 7 mcp-gitlab-<role> names / NOT wired / DISARMED removes them / shares the fence's shared-check-failed outcome / its OWN distinct ARMING CHECK FAILED when policy.cjs alone is missing + #303 value-level settings.json comparison: hand-formatted-but-equivalent (4-space, reversed key order) survives untouched / a consumer's own unrelated key survives and does not itself trip changed-detection / a genuine value change is still detected and lands byte-identical to the canonical output / not-valid-JSON still refuses and exits non-zero, file untouched + #405 a non-canonically-repointed hook (array-shaped and subagentStatusLine alike) survives a re-vendor byte-identical and is named in a summary line, while a co-existing already-canonical hook in the SAME run still gets refreshed)"
  },
  {
    "job": "bootstrap-mcp-json-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-mcp-json.test.sh"
    ],
    "successSignature": "OK: all bootstrap-mcp-json.test.sh table-driven cases passed (--mcp-host/--mcp-project-id pairing preflight + coordinate resolution: flags / project_params.md §1 / placeholder-as-absent / missing-file + merge_js: SKIPPED outcomes + fresh creation + custom server path + merge preserves unrelated entries and existing command/args + repo-label/secrets-dir optionality + idempotent re-run + hand-formatted .mcp.json survives a no-op self-re-vendor byte-identical + invalid/non-object .mcp.json refused + agent-core Task #578: the MCP_PROJECT_CONFIG default-computation line standalone (omitted -> .claude/mcp-gitlab-config.json, given -> wins verbatim) and composed with the real merge_js, proving MCP_GITLAB_PROJECT_CONFIG lands unconditionally on a fresh entry even with no --mcp-project-config flag at all)"
  },
  {
    "job": "bootstrap-gitattributes-block-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-gitattributes-block.test.sh"
    ],
    "successSignature": "OK: all bootstrap-gitattributes-block.test.sh table-driven cases passed (no file created / no-block CRLF-encoded file gets the block appended with foreign content byte-for-byte / stale block updated in place / block+foreign-both-sides CRLF byte-for-byte on both sides / no-trailing-newline foreign content byte-for-byte / duplicated marker pair fully stripped down to one, foreign content between and around byte-for-byte / marker substring inside an ordinary line never mistaken for the real marker / *.bat line added only when a real .bat file exists, .git-only .bat excluded / idempotent re-run byte-identical)"
  },
  {
    "job": "bootstrap-gitlab-ci-crlf-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-gitlab-ci-crlf.test.sh"
    ],
    "successSignature": "OK: all bootstrap-gitlab-ci-crlf.test.sh table-driven cases passed (no file created / foreign CRLF job survives wire_gitlab_ci()'s own collapsing awk byte-for-byte / block+foreign-both-sides CRLF byte-for-byte on both sides / idempotent re-run byte-identical)"
  },
  {
    "job": "bootstrap-gitignore-block-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-gitignore-block.test.sh"
    ],
    "successSignature": "OK: all bootstrap-gitignore-block.test.sh table-driven cases passed (no file created / hand-maintained .gitignore content survives byte-for-byte above and below the block / second run refreshes the block in place, exactly one marker pair, a further identical run reports unchanged / seeded .claude/worktrees/ pattern actually ignores a real .claude/worktrees/<name>/ path via git check-ignore / half-deleted block — begin marker, no end marker — is refused outright by preflight_gitignore(), nothing written)"
  },
  {
    "job": "bootstrap-worktreeinclude-seed-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-worktreeinclude-seed.test.sh"
    ],
    "successSignature": "OK: all bootstrap-worktreeinclude-seed.test.sh table-driven cases passed (core/templates/.worktreeinclude carries the .claude/secrets/ warning and the .claude/agent_config.md default entry, never a VENDORED header at the source + header_for() stamps a '#'-comment header for .worktreeinclude, never HTML-comment, while an unrelated extension is unaffected + seed_project_file()'s header-strip recognizes the '#'-comment form + the REAL .worktreeinclude call: no file present -> seeded byte-for-byte / file present with unrelated content -> left untouched / consumer deliberately emptied the file -> left untouched, never re-seeded / no template vendored -> silent no-op)"
  },
  {
    "job": "bootstrap-mcp-gitlab-config-seed-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-mcp-gitlab-config-seed.test.sh"
    ],
    "successSignature": "OK: all bootstrap-mcp-gitlab-config-seed.test.sh table-driven cases passed (core/templates/mcp-gitlab-config.json carries the schema tag and ships every field as a <...> placeholder, is valid JSON, never a VENDORED header at the source + header_for() returns an EMPTY header for .json (agent-core Task #621), no longer the default HTML-comment guess + seed_project_file() + the REAL mcp-gitlab-config.json call: no file present -> seeded byte-for-byte identical to the source template and valid JSON / file present and filled in -> left untouched / no template vendored -> silent no-op / a pre-#621 target still carrying the stamped header -> header stripped back off byte-for-byte, backward compat preserved)"
  },
  {
    "job": "bootstrap-header-stamp-nul-safe-test",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "bash",
      "coreutils",
      "nodejs"
    ],
    "rules": "mr",
    "command": [
      "apk add --no-cache bash coreutils nodejs >/dev/null",
      "bash tests/bootstrap-header-stamp-nul-safe.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh's header-stamping delivers a NUL-carrying source file byte-for-byte (shebang branch + frontmatter branch, both proven against an independently-computed expectation via byte comparison AND sha256, never by re-deriving the implementation's own logic), the frontmatter branch's no-closing-marker fallback still ships unstamped, and commit-identity-guard.cjs itself carries no raw NUL byte"
  },
  {
    "job": "bootstrap-header-for-extension-coverage-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-header-for-extension-coverage.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh's header_for() carries an explicit case arm for every extension actually vendored under core/stack/tooling (structural check of the real case-pattern text, not runtime behaviour alone — verified separately to go red against the pre-#621 header_for() body, which had no case for .json or .md), no vendored extension triggers the '*)' default fallthrough warning at runtime, and a genuinely uncased extension still does (the warning mechanism itself is proven live, not vacuous)"
  },
  {
    "job": "bootstrap-vendored-json-parses-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-vendored-json-parses.test.sh"
    ],
    "successSignature": "OK: a real end-to-end bootstrap.sh run (--tag HEAD against this repository's own current checkout) vendors output whose .json files all parse — never zero, a run that finds none is itself a failure — and a .yml/.yaml file found under the same target is reported SKIPPED explicitly rather than silently ignored, since no parser is wired for that format yet"
  },
  {
    "job": "generated-ci-job-deps-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/generated-ci-job-deps.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh's generated instructions-drift/sync-instructions apk add lines match tooling/instructions-drift.sh's and tooling/sync-instructions.sh's own declared apk-deps, and the oracle itself catches the #378 historical defect shape (a script declaring git while its job installs only coreutils)"
  },
  {
    "job": "check-tests-wired",
    "stage": "wire-check",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr-always",
    "command": [
      "node scripts/check-tests-wired.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-tests-wired-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-tests-wired.test.sh"
    ],
    "successSignature": "OK: all check-tests-wired.cjs table-driven cases passed (marker-present + marker-absent + marker-for-missing-file + unwired-and-stale-both + mixed-clean-tree + missing-markers-dir + empty-tree + non-test-suffixed-marker-entry-ignored)"
  },
  {
    "job": "check-contract-coverage",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-contract-coverage.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-contract-coverage-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-contract-coverage.test.sh"
    ],
    "successSignature": "OK: all check-contract-coverage.cjs table-driven cases passed (mention-covered + restPaginated + fetchAllPages + uncovered-reported + delete-only-ignored + commented-out-call-ignored + url-in-string-detected + negative-comment-not-covered + get-call-no-method-key-detected + exclusion-with-reason + exclusion-with-empty-reason + breakdown-by-zone)"
  },
  {
    "job": "instructions-drift",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "coreutils",
      "git"
    ],
    "rules": "default",
    "command": [
      "apk add --no-cache coreutils git >/dev/null",
      "sh .claude/tooling/instructions-drift.sh"
    ],
    "successSignature": "OK: vendored hashes and file list match $MANIFEST"
  },
  {
    "job": "sync-instructions",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "bash",
      "git",
      "coreutils",
      "nodejs",
      "curl"
    ],
    "rules": "manual",
    "command": [
      "apk add --no-cache bash git coreutils nodejs curl >/dev/null",
      "bash .claude/tooling/sync-instructions.sh"
    ],
    "successSignature": null
  },
  {
    "job": "check-ci-params-drift",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-ci-params-drift.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-ci-params-drift-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-ci-params-drift.test.sh"
    ],
    "successSignature": "OK: all check-ci-params-drift.cjs table-driven cases passed (clean-pass + job_no_entry + entry_no_job + stage/image mismatch + installs mismatch both directions + rules mismatch + rules canonical variety + command mismatch + literal-block script + successSignature pass/missing/unsupported-command + duplicate/malformed entry + fatal block-missing/block-duplicated/invalid-json + four historical bypass classes structurally immune both directions)"
  },
  {
    "job": "check-script-api-facts-drift",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-script-api-facts-drift.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-script-api-facts-drift-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-script-api-facts-drift.test.sh"
    ],
    "successSignature": "OK: all check-script-api-facts-drift.cjs table-driven cases passed (clean_pass + undeclared_candidate + stale_entry + missing_file + context_mismatch + context_marker_missing + endpoint_not_found + see_own_header pass/fail + malformed_entry (no-tool-yet without trackedBy) + duplicate_entry + scripts_dir_bad_context + fatal_block_missing + indirect_undeclared_transitive + indirect_declared_pass + unresolvable_require_target)"
  },
  {
    "job": "check-mcp-coverage-matrix-drift",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-mcp-coverage-matrix-drift.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-mcp-coverage-matrix-drift-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-mcp-coverage-matrix-drift.test.sh"
    ],
    "successSignature": "OK: all check-mcp-coverage-matrix-drift.cjs table-driven cases passed (clean_pass + tool_no_entry + entry_no_tool + script_no_entry + entry_no_script + duplicate_entry + malformed_entry (unrecognized kind + stray key) + fatal block-missing/block-duplicated/invalid-json/tools-dir-missing + a non-API-reaching script correctly ignored)"
  },
  {
    "job": "check-default-output-paths",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node scripts/check-default-output-paths.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-default-output-paths-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-default-output-paths.test.sh"
    ],
    "successSignature": "OK: all check-default-output-paths.cjs table-driven cases passed (clean scratchDir-wrapped pass + unsafe bare CLI-flag default + unsafe env-override resolver (log-paths.cjs shape) + read-only file correctly never swept + real KNOWN_EXEMPTIONS entry genuinely applied + unused default flagged + non-path DEFAULT_* constant ignored + multiline helper vs. cross-flag laundering regression + stale-exemption NOTE + rework round 1's ternary/||/?? proximity false-clear regressions + comment/string mentions never mistaken for a real usage + rework round 2's reassignment-branch/helper-return-branch/zero-returns/non-leading-argument/duplicate-helper-name every()-not-some() regressions)"
  },
  {
    "job": "check-hooks-wired",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "node tooling/check-hooks-wired.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-hooks-wired-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-hooks-wired.test.sh"
    ],
    "successSignature": "OK: all check-hooks-wired.cjs table-driven cases passed (clean-tree + missing-reference + orphan + required-helper + multi-hop + non-cjs + unmatcher-shaped-key + both-directions + dedup + malformed-json + missing-hooks-dir + source-mode clean-pass/missing/orphan + source-mode leftover-vendored-ref missing/resolves + zero-refs-either-anchor never vacuous)"
  },
  {
    "job": "revendor-rehearsal",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [
      "coreutils"
    ],
    "rules": "mr",
    "command": [
      "PREVIOUS_TAG=\"$(git tag --sort=-v:refname -l 'v[0-9]*.[0-9]*.[0-9]*' | sed -n '2p')\"",
      "'[ -n \"$PREVIOUS_TAG\" ] || { echo \"ERROR - could not resolve a second-latest release tag to rehearse from\" >&2; exit 1; }'",
      "echo \"Rehearsing a re-vendor from $PREVIOUS_TAG to HEAD ($CI_COMMIT_SHA)\"",
      "OLD_TREE_DIR=\"$(mktemp -d)\"",
      "git worktree add --detach -q \"$OLD_TREE_DIR\" \"$PREVIOUS_TAG\"",
      "REHEARSAL_DIR=\"$(mktemp -d)\"",
      "git init -q \"$REHEARSAL_DIR\"",
      "cp -r \"$OLD_TREE_DIR/.claude\" \"$REHEARSAL_DIR/.claude\"",
      "cp \"$OLD_TREE_DIR/.mcp.json\" \"$REHEARSAL_DIR/.mcp.json\"",
      "git worktree remove --force \"$OLD_TREE_DIR\"",
      "cp -r tooling \"$REHEARSAL_DIR/tooling\"",
      "cp .claude/settings.json \"$REHEARSAL_DIR/.claude/settings.json\"",
      "'sed -i \"s|^# source:.*|# source: file://$CI_PROJECT_DIR|\" \"$REHEARSAL_DIR/.claude/instructions.yml\"'",
      "git -C \"$REHEARSAL_DIR\" add -A",
      "git -C \"$REHEARSAL_DIR\" -c user.email=revendor-rehearsal@ci.local -c user.name=revendor-rehearsal commit -q -m \"rehearsal - seed a consumer vendored at $PREVIOUS_TAG, with this project's own hook-source repoint already applied and its manifest source pointed at this job's own checkout (never pushed)\"",
      "git tag -f v99.99.99 HEAD",
      "apk add --no-cache coreutils >/dev/null",
      "cd \"$REHEARSAL_DIR\"",
      "AGENT_CORE_TAG=v99.99.99 AGENT_CORE_SYNC_DRY_RUN=1 bash \"$CI_PROJECT_DIR/tooling/sync-instructions.sh\"",
      "sh .claude/tooling/instructions-drift.sh",
      "node .claude/tooling/check-hooks-wired.cjs"
    ],
    "successSignature": null
  },
  {
    "job": "check-task-numbers",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh scripts/check-task-numbers.sh"
    ],
    "successSignature": null
  },
  {
    "job": "check-task-numbers-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/check-task-numbers.test.sh"
    ],
    "successSignature": "OK: all check-task-numbers.sh table-driven cases passed (bare/parenthesized/start-of-line/backtick-wrapped/colon-glued/hyphen-glued references caught + shebang/URL-fragment/placeholder-token/exemption-marker/clean-prose/file-anchor-glued excluded + no-vendor-dir/no-md-files structural errors + a stack/-only reference caught alongside a clean core/ + a tooling/ *.md reference caught while a tooling/ *.cjs reference is never scanned + recursive multi-file clean scan spanning core/ and stack/)"
  },
  {
    "job": "gitignore-diagnostic-reports-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/gitignore-diagnostic-reports.test.sh"
    ],
    "successSignature": "OK: .gitignore's report.*.json entry claims Node's default diagnostic-report shape at any depth and leaves neighbouring legitimate .json files alone, and its dedicated report-gap-inventory*.json entry claims those two root files"
  },
  {
    "job": "instructions-drift-test",
    "stage": "verify",
    "image": "alpine:3.20",
    "installs": [
      "bash",
      "git",
      "coreutils"
    ],
    "rules": "mr",
    "command": [
      "apk add --no-cache bash git coreutils >/dev/null",
      "sh tests/instructions-drift.test.sh"
    ],
    "successSignature": "OK: all instructions-drift.sh cases passed (green with an untracked .claude/worktrees/ copy of tooling/, red on a genuine tracked orphan vendored file, loud non-zero refusal instead of a silent filesystem-walk fallback outside a git checkout, green on a foreign .claude/stack/<artifactId>/ tree never listed in the manifest, and still red on a genuine orphan file under a stack/<name>/ layer name the manifest DOES list)"
  },
  {
    "job": "agent-layers-sync-test",
    "stage": "verify",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/agent-layers-sync.test.sh"
    ],
    "successSignature": "OK: all agent-layers-sync.sh table-driven cases passed (absent/empty-list no-op, version resolved via dependency management never a pom.xml text grep, stale file removed on version bump, missing agent-layer zip is a named hard error while a sibling artifact still syncs, name collision with an agent-core stack/<name> layer refused before any resolution, --check red on drift and green in step and never writes, a REAL multi-module reactor resolves a dependency declared only in a non-last module, conflicting versions across two reactor modules is a named hard error citing both versions and modules, an artifact absent from every <dependency> at all is the named 'not a dependency of the build' hard error, resolution stays correct under a consumer's own .mvn/maven.config carrying -q and under forced -Dstyle.color=always, Maven producing no resolution data at all is its own distinct 'could not resolve dependencies' hard error never collapsed into 'not a dependency', a module with its own <build><directory> overridden to an absolute path OUTSIDE the reactor's own tree still resolves correctly with nothing leaked into that external directory, and every layer validation (agent-core Task #658) now runs against a REAL, ACTUALLY-STAMPED copy of the shared AgentLayerCheck.java -- the same program the producer's own build runs, never a second hand-ported bash re-implementation -- checked before any write in both sync and --check modes: full structural completeness (a role table naming a file the zip does not actually contain is a newly-rejected named hard error) AND the agent-core-min-version marker, satisfied at an equal consumer tag, satisfied and blocked respectively at a numeric-vs-lexical v2.10.0-vs-v2.9.0 pair proving the comparison stays numeric never lexical, a malformed marker missing its leading 'v', a manifest with no parsable '# tag:' line, a marker declared at/after the role table's own header row, a marker declared more than once, a version bump whose new marker the consumer no longer satisfies leaves the previously-synced directory completely untouched, --check itself goes red on a below-minimum tag and stays green once already in sync, ordinary prose merely mentioning the marker's own term is accepted as no marker at all, and a tight differently-spaced role-table header still marks the boundary so a marker declared after it is still rejected)"
  },
  {
    "job": "agent-layer-check-test",
    "stage": "verify",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/agent-layer-check.test.sh"
    ],
    "successSignature": "OK: all AgentLayerCheck.java table-driven cases passed (valid layer, missing directory, missing index.md, missing referenced file, empty role table, duplicate/malformed/misplaced compatibility marker, a tight differently-spaced header still marking the table boundary, --marker-only reporting the version/absence/duplicate-error while skipping file-completeness checks, and every usage-error shape)"
  },
  {
    "job": "agent-layer-packaging-test",
    "stage": "verify",
    "image": "maven:3.9-eclipse-temurin-17",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/agent-layer-packaging.test.sh"
    ],
    "successSignature": "OK: agent-layer producer packaging works end to end with no agent-core <parent>, against ACTUALLY-STAMPED vendored files (real mvn package: a valid layer builds and attaches the classifier-agent-layer zip with exactly its expected entries; a broken layer fails before packaging, naming what is wrong; and the documented .mvn/ requirement for a module-relative build is reproduced -- maven-enforcer-plugin's own clear 'Some required files are missing' message, never the opaque ClassNotFoundException it replaces -- and fixed by adding an empty .mvn/ at the true root)"
  },
  {
    "job": "agent-layers-bootstrap-coexistence-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/agent-layers-bootstrap-coexistence.test.sh"
    ],
    "successSignature": "OK: bootstrap.sh coexists with stack/java's agent-layers feature (agent-core Task #652) -- ci/agent-layers-sync.yml passes the real CI-fragment preflight, a consumer's own '# agent-layers:' line survives a re-vendor verbatim, and a foreign .claude/stack/<artifactId>/ tree it names is neither pruned nor rewritten across that same re-vendor"
  },
  {
    "job": "agent-layers-ci-extends-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/agent-layers-ci-extends.test.sh"
    ],
    "successSignature": "OK: java-agent-layers-check extends: [.java-verify-defaults, .java-verify-project] in the same order as java-verify, declares no job-level image:/variables.JAVA_VERIFY_IMAGE of its own, and .java-verify-defaults carries no script:/before_script:/rules:/artifacts: to leak into it"
  }
]
```

### Per-job context

Task numbers and the one-line why behind each job — history, not read by any checker — moved to
`docs/decisions/project_params.md` §4 (`core/workflow.md` §8's rules-not-rationale split).

### Script → GitLab-API declaration (mechanically checked — declared fields only, Task #439)

Every script under `tooling/` or `scripts/` that reaches this project's own GitLab API directly (never
through the MCP server, `docs/mcp-gitlab.md`) has exactly one entry below. `scripts/check-script-api-facts-drift.cjs`
reads this fenced block and nothing else in this document — see that script's own header for the full
sweep/comparison model, its documented detection limits, and its own explicit "what this does not
verify" list. Same shape as `ci-job-facts` above: DECLARED FIELDS ONLY, no prose fallback.

**`executionContext` is read from the script's own header, never re-derived or hand-transcribed.** For a
`tooling/*.sh`/`tooling/*.cjs` entry it is one of the six bucket words `Classified <bucket>, Task
#<iid> — <reason>.` (#445, widened by #547's `architect-only`) uses, and the checker re-greps that exact marker on every run — the header is
authoritative, this table is its derivative, exactly the posture `docs/decisions/tooling-execution-contexts.md`
already states for #445's own table. `scripts/` was deliberately never marked by #445 (it is this
repository's own never-vendored release/CI-publish tier — path alone already declares who runs it, see
that decision record's "Already correctly separated"); a `scripts/*` entry below therefore carries the
fixed sentinel `"ci-only-by-directory"` instead, with nothing to cross-check a marker against.

`reasonKind` is the Task's own two-word vocabulary: `"no-tool-possible"` ("no tool CAN exist here" — CI
with no MCP server reachable, a different GitLab project than this server is pinned to, a standalone CLI
script invoked outside any agent session, or a script whose whole point is to independently verify what
an MCP tool's own transport returns) or `"no-tool-yet"` (a plain, coverable operation with no tool for it
— debt, `trackedBy` names the Task).

```script-api-facts
[
  {
    "script": "tooling/backfill-dispatch-tokens.cjs",
    "executionContext": "human-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "GITLAB_TOKEN, read from the environment ONLY — no architect.pat/agent.pat fallback on purpose (its own Classified human-only marker, Task #318): a maintenance backfill tool, never invoked from a role's routine session.",
    "reasonKind": "no-tool-possible",
    "reason": "Human-invoked maintenance tool, run outside any agent/MCP session (its own Classified human-only marker) — no role's SKILL.md or agent-def ever names it. report_patch_dispatch refuses outright on an already-finalized report and report_correct_mined_fields only round-trips unknown keys verbatim; neither reaches the one-shot dispatches[]-token backfill this script performs (its own header, PROBLEM).",
    "trackedBy": null
  },
  {
    "script": "tooling/closing-keyword-guard.sh",
    "executionContext": "hybrid",
    "endpoints": [
      "GET /projects/:id/merge_requests/:iid"
    ],
    "credential": "GITLAB_TOKEN env var (the CI leg never sets it — the MR channel is never opened in CI, §4 above); when unset on the manual leg, a same-host architect.pat/agent.pat file read (git rev-parse --git-common-dir, field-notes.md §7).",
    "reasonKind": "no-tool-possible",
    "reason": "The CI-run commit-channel scan is pure `git log`, no API call at all. The MR title/description channel is opened only by the Architect's own manual pre-merge check, sharing ONE code path with the (currently unwired) CI leg on purpose — branching in an MCP-tool call for just the manual half would fork that single script the opposite way #437 found necessary. For an in-session caller only, the identical read is already covered by mr_get.",
    "trackedBy": null
  },
  {
    "script": "tooling/merge-gate-legs.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id",
      "GET /projects/:id/protected_branches/:branch"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the local slash-command path; never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "A standalone shell script the Architect runs directly (release-checklist step 2), not an MCP tool call — and its real value is the ENFORCED/DISCIPLINE-ONLY classification against --role-level plus the --accept-discipline / CI-wireable exit-code reconciliation, which no single tool call reproduces. FINDING (not fixed by this Task): the script's own header still claims 'no MCP tool exposes' the protected_branches read, citing #282 closed-without-adding — that is now stale, since protected_branches_list/protected_tags_list (#430, child of #426) landed on master since. The raw leg-3 read is therefore reachable via protected_branches_list for an in-session caller now; this script still runs its own curl because it is a non-session CLI tool and the classification/exit-code logic still has no tool-level equivalent — see this Task's own Follow-up.",
    "trackedBy": null
  },
  {
    "script": "tooling/pipeline-wait.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/merge_requests/:iid (only when --mr-iid is given, to resolve its head pipeline)",
      "GET /projects/:id/pipelines/:pipeline_id (polled repeatedly, once per --poll-interval, until terminal or --timeout)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the same fallback and the same order as merge-gate-legs.sh/milestone-reconcile.sh, deliberately not widened to try a different role's PAT first (#491's widening was reverted as a defect); never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "pipeline_get (the MCP tool) answers instantly from whatever state the pipeline is in right now — it has no BLOCKING/wait capability at all, and adding one to an MCP tool would hold a call open for minutes, which the transport this project's MCP tools ride is not built for. This script's whole point is exactly that blocking wait, launched as a standalone background process whose own EXIT is the wake-up event, so its two GET endpoints are read the identical way pipeline_get/mr_get already do for a single in-session read, but the repeated-poll-until-terminal loop itself has no tool equivalent and is not something the MCP channel is well suited to (#497's own description).",
    "trackedBy": null
  },
  {
    "script": "tooling/milestone-reconcile.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id (default_branch only, skipped when --target-branch is given)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /projects/:id/merge_requests (paginated, per target branch)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the local slash-command path (core/workflow.md §12 step 8); never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "A standalone shell script the Architect runs directly for the release-checklist's milestone-wide sweep — comments_list/report_get cover a SINGLE Task's notes/report for an in-session caller, but this script needs every 'milestoned but not merged' item across a whole milestone plus its own four-rule outcome decision (milestone-reconcile-outcome.cjs) in one pass, which no tool batches. FINDING (not fixed here): the plain GET /projects/:id read (default_branch only) is otherwise already covered, for an in-session caller, by project_settings_get — this script keeps its own call because it is a non-session CLI tool, not because no tool exists for that one field.",
    "trackedBy": null
  },
  {
    "script": "tooling/milestone-reconcile-adoption.sh",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — the local slash-command path (core/task-close.md); never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "Same reasoning as milestone-reconcile.sh: a standalone shell script performing a milestone-wide adoption-notes reconciliation sweep (core/task-close.md) no single tool call batches; report_get covers one Task's report at a time for an in-session caller, not the whole-milestone cross-check this script performs.",
    "trackedBy": null
  },
  {
    "script": "tooling/post-mr-note.sh",
    "executionContext": "human-only",
    "endpoints": [
      "GET /projects/:id/merge_requests/:iid",
      "POST /projects/:id/merge_requests/:iid/discussions",
      "POST /projects/:id/merge_requests/:iid/discussions/:id/notes",
      "GET /projects/:id/merge_requests/:iid/notes/:id"
    ],
    "credential": "GITLAB_TOKEN, required, read from the environment only — its own header states no PAT-file fallback (Classified human-only marker, Task #318).",
    "reasonKind": "no-tool-possible",
    "reason": "Human escape hatch for when the MCP channel itself is unreachable (field-notes.md §11's health-check protocol) — a human at a bare terminal has no agent session to call mr_thread_create/mr_thread_reply from at all. For an in-session caller, the identical reads/writes are already covered by mr_thread_create, mr_thread_reply and mr_thread_list.",
    "trackedBy": null
  },
  {
    "script": "tooling/provision-identities.sh",
    "executionContext": "human-only",
    "endpoints": [
      "GET /user (admin-check, before anything else)",
      "GET /users (?username=, existence lookup)",
      "POST /users (create, admin-only)",
      "GET /projects/:id/members/:user_id (membership lookup)",
      "POST /projects/:id/members (add member)",
      "POST /users/:id/personal_access_tokens (mint token, admin-only)"
    ],
    "credential": "GITLAB_ADMIN_TOKEN, required for a real run — read from the environment only, no architect.pat/agent.pat fallback (no execution role's own PAT is ever admin-scoped); --dry-run without a working admin token skips every endpoint above and prints the manual recipe instead.",
    "reasonKind": "no-tool-possible",
    "reason": "One-shot, per-consumer onboarding, symmetric with provision-tracker.sh above — run BEFORE any project MCP server or per-role secrets exist for that consumer, so there is no session to call a tool from. Independently of that timing: creating ANOTHER GitLab user and minting a personal access token FOR that user are both admin-only GitLab operations on any edition, permanently out of scope for a project-scoped MCP server whose own credential is never an instance administrator's — no tool could cover this even inside an established session.",
    "trackedBy": null
  },
  {
    "script": "tooling/provision-tracker.sh",
    "executionContext": "human-only",
    "endpoints": [
      "GET /projects/:id/labels (paginated)",
      "POST /projects/:id/labels"
    ],
    "credential": "GITLAB_TOKEN, required for a real run — read from the environment only; --dry-run works without a token.",
    "reasonKind": "no-tool-possible",
    "reason": "One-shot, per-consumer onboarding, run BEFORE any project MCP server or secrets exist for that consumer at all — there is no session, and so no MCP tool, to call yet. Its own header already names labels_ensure as the in-session equivalent once a project IS established; this script exists specifically for the moment before that is true.",
    "trackedBy": null
  },
  {
    "script": "tooling/report-schema-normalize.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "--host/--project required flags; GITLAB_TOKEN env var, falling back (when unset) to a same-host architect.pat/agent.pat file read — same resolution as the release-checklist scripts; never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "Its own header states the point directly: none of report_correct_mined_fields (round-trips unknown keys verbatim), report_patch_dispatch (refuses outright on an already-finalized report) or comment_update (refuses a report note outright) can reach the defect class this script exists for — a stray non-schema key surviving on an already-finalized report. Occasional maintainer tool, not wired into any role's routine duties.",
    "trackedBy": null
  },
  {
    "script": "tooling/sync-instructions.sh",
    "executionContext": "hybrid",
    "endpoints": [
      "GET /projects/:id/merge_requests (search for an existing sync MR)",
      "POST /projects/:id/merge_requests (create)"
    ],
    "credential": "AGENT_CORE_SYNC_TOKEN (masked, group-level CI/CD variable in CI); falling back, when unset, to a same-host architect.pat/agent.pat file read — the local slash-command path (its own header, Credentials).",
    "reasonKind": "no-tool-possible",
    "reason": "The CI leg has no MCP server reachable at all. The local leg is deliberately the SAME script as the CI button, zero logic fork (its own header, and #437's own finding) — mr_create/mr_update already cover the identical MR search/create/update for an in-session caller, but branching this script to use them only on the local leg would break the single-code-path guarantee that makes /sync-instructions trustworthy as the CI button's documented local counterpart.",
    "trackedBy": null
  },
  {
    "script": "scripts/contract-check.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "SEE_OWN_HEADER: CONTRACT_POINTS"
    ],
    "credential": "GITLAB_TOKEN env var, required for a live run (CI: CONTRACT_CHECK_TOKEN, a masked+protected read_api project access token, exported into GITLAB_TOKEN by the contract-check job); --self-test-only needs neither.",
    "reasonKind": "no-tool-possible",
    "reason": "Its entire purpose is to independently verify the SHAPE and VALUE VOCABULARY the live GitLab instance actually returns, against which every tests/mcp-gitlab-*.test.sh fake is checked (#289's own #286 defect class) — routing that verification THROUGH the MCP tool under test would be circular and prove nothing. Also CI-only in practice (the contract-check job, tag/release-branch pipelines only) — no MCP server is reachable there either.",
    "trackedBy": null
  },
  {
    "script": "scripts/check-merge-gate-legs.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "GET /projects/:id",
      "GET /projects/:id/protected_tags"
    ],
    "credential": "GITLAB_TOKEN env var, required for a live run (CI: CONTRACT_CHECK_TOKEN, shared with contract-check.cjs — no new variable provisioned); --self-test-only needs neither.",
    "reasonKind": "no-tool-possible",
    "reason": "Its whole point is to independently compare project_params.md §5's own declared block against what the LIVE host answers, the same non-circular reasoning contract-check.cjs's own entry above already states for its own live checks — routing this THROUGH project_settings_get/protected_tags_list (the in-session MCP equivalents of these same two reads, already used for this project's own release-checklist re-check, §5) would check the record against a tool result rather than against the platform the record is supposed to describe. Also CI-only in practice (the check-merge-gate-legs job, tag/release-branch pipelines only, §4) — no MCP server is reachable there either.",
    "trackedBy": null
  },
  {
    "script": "scripts/publish-release.sh",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "GET /projects/:id/releases/:tag (this project, private — Release existence/description precondition)",
      "GET /projects/:id/releases/:tag (public mirror project)",
      "POST /projects/:id/releases (public mirror project)",
      "POST /projects/:id/releases/:tag/assets/links (public mirror project)"
    ],
    "credential": "PUBLIC_PUBLISH_TOKEN (masked+protected CI/CD variable, api + write_repository on the public mirror project) for every public-mirror call; CI_JOB_TOKEN or PRIVATE_API_TOKEN for the private-project release read.",
    "reasonKind": "no-tool-yet",
    "reason": "Runs only in the publish-release CI job (no MCP server reachable there either way). Three of the four endpoints target the PUBLIC MIRROR project on gitlab.com — a DIFFERENT project than this server is pinned to (project 3) — permanently no-tool-possible. The fourth, THIS project's own private releases/:tag read, is the one #429 (release_get/release_list) exists to close: workflow_overrides.md §12 needs to verify 'does the private Release exist before the tag pipeline fires' as an Architect-driven precondition check, and currently has no MCP tool for it at all (#429's own description). #429 is not yet merged to master as of this Task — carried here as the one genuine no-tool-yet row this declaration found.",
    "trackedBy": 429
  },
  {
    "script": "tooling/inventory-report-gaps.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /projects/:id (sibling/group-member project access probe)",
      "GET /projects/:id/issues (sibling/group-member project access probe, per_page=1)",
      "GET /groups/:id/projects (include_subgroups=true, paginated, group mode project discovery)",
      "GET /projects/:id/labels (paginated, group mode workflow-adoption status::* check)"
    ],
    "credential": "GITLAB_TOKEN env var, falling back (when unset) to a same-host coder.pat/architect.pat/agent.pat file read (this role's own PAT tried first) — never wired into CI.",
    "reasonKind": "no-tool-possible",
    "reason": "Same bulk-sweep reasoning as tooling/milestone-reconcile.sh's own declared entry: report_get/work_item_list cover ONE Task at a time for an in-session caller, but this Task's own inventory needs every Task-type work item plus every one of its notes on a whole project (or, in group mode, every project in a whole GitLab group) in one pass, which no MCP tool batches. The sibling/group-member project access is permanently no-tool-possible for a distinct, structural reason: mcp-gitlab-coder is pinned to exactly one MCP_GITLAB_PROJECT_ID and cannot address any other project in the kekrop-lab group at all (docs/mcp-gitlab.md) — establishing what this role's own identity can read there has no tool-backed path by construction, which is exactly the finding Task #481 exists to produce.",
    "trackedBy": null
  },
  {
    "script": "tooling/remine-report-fields.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates the report note)",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/resource_label_events (paginated, route/timing mining)",
      "GET /projects/:id/issues/:iid (state/closed_at, timing.closed)",
      "GET /projects/:id/pipelines (ref filter, paginated, pipelines mining)",
      "GET /projects/:id/pipelines/:id (per-pipeline duration)",
      "GET /projects/:id/merge_requests/:iid/diffs (paginated, --remine-code, code mining for an mr-backed report — the REAL, non-collapsing count Task #525's rework switched to)",
      "GET /projects/:id/merge_requests/:iid/commits (paginated, --remine-code, code mining commit count for an mr-backed report)",
      "GET /projects/:id/repository/compare (--remine-code, code mining fallback only when the report carries no mr)",
      "GET /projects/:id (--remine-code, default_branch, code mining fallback only when the report carries no mr)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — Task #491's own reverted coder.pat-first widening is deliberately never repeated here. Built directly on gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses, including its byte-safe post-write verify), never a second hand-rolled HTTP client — the one declared script in this family that reuses gitlab.cjs rather than hand-rolling its own apiCall, precisely so a mined-field correction goes through the identical applyMinedFieldsCorrection + persistReport pair report_correct_mined_fields.cjs's own handler calls.",
    "reasonKind": "no-tool-possible",
    "reason": "report_correct_mined_fields (the only tool that can correct a mined field on an already-finalized report) is a PER-REPORT MCP call, reachable only from an interactive Architect session. Task #493's own inventory recorded 28 corrections (route/timing/pipelines across gap classes 5/24/25/26 of Task #481's table) as exactly the 'no batch tool exists yet' repair cost those classes were left with — 28 hand-made MCP calls nobody could reproduce or re-run is the wrong shape, and #491 already set the precedent (a declared script the Architect runs, dry-run/--write split) one Task earlier. The same batching gap applies to the other GitLab-lab projects carrying the identical gap shape (kekrop-framework, dashboard, dnd-helper) — this script takes --host/--project as arguments and an explicit --task iid list rather than sweeping, precisely so it runs against any of them without a project-specific fork.",
    "trackedBy": null
  },
  {
    "script": "tooling/apply-token-split-averages.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated, full-project corpus scan)",
      "GET /projects/:id/issues/:iid/notes (paginated, locates each report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution and the same reasoning as remine-report-fields.cjs's own declared entry (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab indirectly, through tools/lib/token-split-average-corpus.cjs's own scanProjectForCorpus (agent-core Task #552 extraction — this script no longer builds the corpus scan or the REST calls itself) and report-persist.cjs's own persistReport, both of which are built on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client. Persists through the identical applyTokenSplitAverageCorrection + persistReport pair, mirroring remine-report-fields.cjs's own applyMinedFieldsCorrection + persistReport shape for the one field class that tool cannot reach (dispatches[]'s flat token-split fields, never a mined top-level field).",
    "reasonKind": "no-tool-possible",
    "reason": "No MCP tool can write dispatches[]'s six token-split fields onto an ALREADY-FINALIZED report at all: report_patch_dispatch refuses outright once draft=false (its own declared behaviour), and report_correct_dispatch_entry only ever touches role/kind/model, never the token split (tools/lib/report-schema.cjs's own DISPATCH_ENTRY_CORRECTION_FIELDS). Task #508's own user decision (Issue #480's residual, reversing decision №23 for one named batch) needed exactly this write, across three different GitLab-lab projects (agent-core, dnd-helper, kekrop-framework) — this script takes --host/--project/--target as arguments rather than sweeping, the same shape remine-report-fields.cjs already established for the identical cross-project need. Task #552 (Issue #537's closing pass) re-authorized a SECOND, separately-named batch under the same script and extracted its corpus/averaging arithmetic into tools/lib/token-split-average-corpus.cjs so tooling/apply-legacy-scalar-token-split.cjs (below) could reuse the identical logic — the endpoints/credential above are unchanged by that extraction, only where in the source they are issued from.",
    "trackedBy": null
  },
  {
    "script": "tooling/apply-legacy-scalar-token-split.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated, full-project corpus scan)",
      "GET /projects/:id/issues/:iid/notes (paginated, locates each report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — the identical resolution and reasoning as apply-token-split-averages.cjs's own declared entry immediately above (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab exclusively through tools/lib/token-split-average-corpus.cjs's own scanProjectForCorpus and report-persist.cjs's own persistReport — this script builds no REST call of its own at all, the same shared plumbing apply-token-split-averages.cjs reuses, so the two scripts' declared endpoints above are identical by construction, not merely by coincidence.",
    "reasonKind": "no-tool-possible",
    "reason": "agent-core Task #552 (Issue #537's closing pass). No MCP tool can write dispatches[]'s six token-split fields onto an ALREADY-FINALIZED report at all — the identical gap apply-token-split-averages.cjs's own entry above states. This script is that script's own strictly-separate sibling for the 37 legacy scalar-only entries Task #550 named (tools/lib/token-split-completeness.cjs's own isLegacyScalarOnly shape): those already carry a REAL, measured tokens grand total, so filling them with apply-token-split-averages.cjs's own wholesale average would discard a real measurement in favour of a synthetic one it does not need. Kept as a genuinely separate file (this Task's own explicit instruction, \"keep it separate code\") rather than a second branch inside apply-token-split-averages.cjs's own target check, while sharing every piece of corpus/averaging/persist plumbing through tools/lib/token-split-average-corpus.cjs so the two scripts can never compute two different answers for the same (role, kind) average.",
    "trackedBy": null
  },
  {
    "script": "tooling/apply-measured-token-splits.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates each target report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution and the same reasoning as remine-report-fields.cjs's/apply-token-split-averages.cjs's own declared entries (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab indirectly, through tooling/mcp-gitlab/gitlab.cjs's own createClient() (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and persists through the identical persistReport chokepoint every sibling script in this family already uses. The token-split VALUES it writes are never computed here at all — every one comes from spawning tooling/mine-dispatch-tokens.cjs as a subprocess (argv array via spawnSync, no shell) against LOCAL Claude Code session transcripts, never a second copy of that mining logic.",
    "reasonKind": "no-tool-possible",
    "reason": "agent-core Task #542 (Issue #537): no MCP tool can write dispatches[]'s six token-split fields onto an ALREADY-FINALIZED report at all, checked directly against the live tool set before this script was written — report_patch_dispatch refuses outright once draft=false, report_correct_dispatch_entry only ever touches role/kind/model (tools/lib/report-schema.cjs's own DISPATCH_ENTRY_CORRECTION_FIELDS), and report_correct_mined_fields only accepts route/timing/review/qa/pipelines/code (its own MINED_FIELDS) — dispatches[] is not a mined top-level field. tooling/backfill-dispatch-tokens.cjs can write this but is Classified human-only (no agent session may invoke it); tooling/apply-token-split-averages.cjs is deliberately bound to COMPUTED AVERAGES (Task #508's own one-time decision) and must stay that way. This script is the missing MEASURED-value sibling, reusing every other script's own credential/persist/discovery plumbing rather than re-deriving it. Task #545 (Issue #537's own MIXED-report residual) widened this same script with a `--mark-unresolved <iid>=<reason>` mode, reusing the identical endpoints/credential/persist chokepoint above — no MCP tool accepts a machine-readable tools/lib/token-split-reason.cjs value for a report's own `tokensUnavailable` field either (report_correct_mined_fields's own MINED_FIELDS names neither dispatches nor tokensUnavailable) — the caller supplies the reason itself, mirroring restore-missing-dispatches.cjs's own --mark-unavailable discipline for the sibling dispatchesUnavailable field, since only a human-directed correlation pass can tell TRANSCRIPT_GONE/DISPATCH_INTERRUPTED_UNREADABLE apart from ATTRIBUTION_UNRESOLVABLE.",
    "trackedBy": null
  },
  {
    "script": "tooling/restore-missing-dispatches.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates each target report note)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution and the same reasoning as remine-report-fields.cjs's/apply-measured-token-splits.cjs's own declared entries (Task #491's reverted coder.pat-first widening never repeated here). Reaches GitLab indirectly, through tooling/mcp-gitlab/gitlab.cjs's own createClient() (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and persists through the identical persistReport chokepoint every sibling script in this family already uses. Neither the restored token split nor the model family it writes is computed here: the split comes from spawning tooling/mine-dispatch-tokens.cjs as a subprocess against LOCAL Claude Code session transcripts, and the model family is derived from that same transcript's own literal \"model\" field — never a second copy of either.",
    "reasonKind": "no-tool-possible",
    "reason": "agent-core Task #544 rework r1 (Issue #537's third, separate gap): no MCP tool can append a BRAND-NEW dispatches[] entry to an ALREADY-FINALIZED report at all (report_append_dispatch/report_open only ever operate on a draft), and no tool can write the new dispatchesUnavailable field either (report_correct_mined_fields's own MINED_FIELDS names neither dispatches nor dispatchesUnavailable). This script is the missing retroactive-repair sibling to apply-measured-token-splits.cjs, one level up: that script patches an EXISTING entry's token split, this one restores or explains the ENTIRE array's own absence. Declared \"architect-only\" from the start (Task #547's own bucket, merged into master before this Task's own MR) rather than \"agent-facing\" plus a later migration commit, on the Architect's own explicit instruction.",
    "trackedBy": null
  },
  {
    "script": "tooling/fix-pipeline-kind-and-code.cjs",
    "executionContext": "architect-only",
    "endpoints": [
      "GET /projects/:id/issues/:iid/notes (paginated, locates the report note)",
      "GET /projects/:id/issues/:iid/notes/:noteId (post-write verify)",
      "PUT /projects/:id/issues/:iid/notes/:noteId",
      "GET /projects/:id/issues/:iid/resource_label_events (paginated, mineReportFields's own route/timing mining)",
      "GET /projects/:id/issues/:iid (state/closed_at, timing.closed)",
      "GET /projects/:id/merge_requests/:iid/discussions (paginated, review/qa mining, only when the report carries an mr)",
      "GET /projects/:id/pipelines (ref filter, paginated, pipelines mining)",
      "GET /projects/:id/pipelines/:id (per-pipeline duration)",
      "GET /projects/:id/merge_requests/:iid/diffs (paginated, code mining for an mr-backed report — the REAL, non-collapsing count Task #526 switched mineReportFields itself to)",
      "GET /projects/:id/merge_requests/:iid/commits (paginated, code mining commit count for an mr-backed report)",
      "GET /projects/:id/repository/compare (from/to, code mining fallback only when the report carries no mr)",
      "GET /projects/:id (default_branch, code mining fallback only when the report carries no mr)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as remine-report-fields.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated). Reaches GitLab indirectly, through tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated PLUS tools/lib/report-mining.cjs's own mineReportFields orchestrator — the SAME function report_finalize.cjs's handler calls, unchanged — never a second mining implementation, and persists through the identical applyMinedFieldsCorrection + persistReport pair report_correct_mined_fields.cjs's own handler calls.",
    "reasonKind": "no-tool-possible",
    "reason": "The identical per-report batching gap remine-report-fields.cjs's own declared entry already states, widened to two detection triggers that tool's own narrower pipelinesNeedsRemining() does not cover: an out-of-enum pipelines[].kind (Task #508 Part 2, checked against the live pipelines API rather than assumed) and a null code.files_changed (Task #508 Part 3, kekrop-framework #243 — code was previously never re-mined by any repair script at all, only pipelines[].seconds was). report_correct_mined_fields remains the only tool that can correct a mined field on an already-finalized report, and it is a per-report, interactive-session-only MCP call — this script exists for the same cross-project, no-batch-tool-yet reason, and reuses mineReportFields's own already-fixed MR-backed code path (agent-core Task #487, moved off repository/compare entirely onto the MR's own /diffs+/commits by Task #526) rather than re-deriving it.",
    "trackedBy": null
  },
  {
    "script": "tooling/measure-shadowed-report-notes.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /groups/:id/projects (include_subgroups=true, paginated, group mode project discovery)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as remine-report-fields.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated here). Built directly on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and locates/reads each note through the identical listNotes (tools/lib/notes.cjs) + extractReport (tools/lib/report-schema.cjs) pair findReportNote itself calls — never a second, hand-rolled schema detector. Read-only, unconditionally: this script makes no POST/PUT/PATCH/DELETE call anywhere in its own source.",
    "reasonKind": "no-tool-possible",
    "reason": "Same bulk-sweep reasoning as tooling/inventory-report-gaps.cjs's own declared entry: report_get/comments_list cover ONE Task's notes at a time for an in-session caller, but this Task's own measurement needs EVERY note on EVERY Task-type work item across a whole GitLab group in one pass, checking each one against extractReport() individually (never stopping at the first or newest match the way findReportNote itself deliberately does) — no MCP tool batches that, and none could without abandoning findReportNote's own single-note contract.",
    "trackedBy": null
  },
  {
    "script": "tooling/detect-timing-closed-drop.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as remine-report-fields.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated here). Built directly on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and locates/reads each note through the identical listNotes (tools/lib/notes.cjs) + findReportNote (tools/lib/report-schema.cjs) pair every sibling script in this family already uses — never a second, hand-rolled note scanner. Read-only, unconditionally: this script makes no POST/PUT/PATCH/DELETE call anywhere in its own source.",
    "reasonKind": "no-tool-possible",
    "reason": "Task #531's own sizing pass: is a corrections[] entry's own from.timing.closed ever present while the report's CURRENT timing carries no closed at all (the CARRY_FORWARD_MERGE_KEYS gap the Reviewer asked about for timing, established unreachable through every live mining caller but sized here regardless, per this Task's own instruction)? report_get covers one Task at a time for an in-session caller; this needs every already-finalized report on the whole project swept and diffed against its own correction history in one pass — no MCP tool batches that, the identical cross-Task sweep gap remine-report-fields.cjs/measure-shadowed-report-notes.cjs already declare for their own reasons.",
    "trackedBy": null
  },
  {
    "script": "tooling/report-completeness-oracle.cjs",
    "executionContext": "agent-facing",
    "endpoints": [
      "GET /projects/:id/issues (issue_type=task&state=all, paginated)",
      "GET /projects/:id/issues/:iid/notes (paginated)",
      "GET /groups/:id/projects (include_subgroups=true, paginated, group mode project discovery)"
    ],
    "credential": "architect.pat, falling back (when unset) to agent.pat — same resolution as measure-shadowed-report-notes.cjs's own declared entry, for the identical reason (Task #491's reverted coder.pat-first widening never repeated here). Built directly on tooling/mcp-gitlab/gitlab.cjs's own createClient()/restPaginated (the SAME client the MCP server itself uses) rather than a hand-rolled HTTP client, and locates/reads each note through the identical listNotes (tools/lib/notes.cjs) + extractReport (tools/lib/report-schema.cjs) pair findReportNote itself calls — never a second, hand-rolled schema detector, and never validateTokenSplitPresence (Task #543's own independence requirement). Read-only, unconditionally: this script makes no POST/PUT/PATCH/DELETE call anywhere in its own source.",
    "reasonKind": "no-tool-possible",
    "reason": "Same bulk-sweep reasoning as tooling/inventory-report-gaps.cjs's/tooling/measure-shadowed-report-notes.cjs's own declared entries: report_get/comments_list cover ONE Task at a time for an in-session caller, but this Task's own completeness oracle needs every FINALIZED report-shaped note on every Task-type work item across a whole GitLab group, classified per dispatches[] entry rather than per report, in one pass — no MCP tool batches that, and reusing the existing gate's own per-report validateTokenSplitPresence would defeat the independence this Task exists to provide (Issue #537's own measured finding: the gate's per-report shortcut is the defect this oracle checks for, not a dependency it can safely take).",
    "trackedBy": null
  },
  {
    "script": "scripts/check-mcp-coverage-matrix-drift.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": [
      "SEE_OWN_HEADER: NOT A LIVE GITLAB CALL"
    ],
    "credential": "None — this script issues no GitLab API request of its own. It require()s check-script-api-facts-drift.cjs to reuse its listCandidateFiles()/detectApiReaching() helpers (Task #591, deliberate reuse rather than a second heuristic); that sibling's own header text literally quotes the API_SIGNAL_RE strings it documents (\"api/v4\", \"PRIVATE-TOKEN\"), which its own require()-graph walk (Task #506) cannot tell apart from a genuine call site (its own documented blind spot #2, code vs. comment) — so this transitive require trips the sweep, the exact cost that sweep's own header names, as a hypothetical, for scripts/install.sh.in.",
    "reasonKind": "no-tool-possible",
    "reason": "Not a GitLab-reaching script at all — a declared, accepted false positive of the require()-graph walk's own stated, permanent limit (blind spot #2). There is no GitLab operation here to route through an MCP tool.",
    "trackedBy": null
  }
]
```

## 5. Merge strategy (`workflow.md` §6)

* Merge method: **merge commit** (`merge_method: merge`; squash off by default).
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch on merge; never run
  `git push origin --delete` (fails); only the local branch needs manual cleanup.
* Platform-enforced legs (`workflow.md` §6), as read from project `3` on 2026-08-14, re-checked at every
  cut since (`v1.22.0` 08-17, `v1.23.0`/`v1.24.0` 08-18, `v1.25.0` 08-19, `v1.26.0`/`v1.27.0` 08-20,
  `v2.0.0` 08-23, `v2.0.4` 08-29, `v2.0.5` 08-29, `v2.0.6` 08-29, `v2.0.7` 08-30, `v2.0.8` 08-30, `v2.0.9` 08-31, `v2.0.10` 08-31, `v2.0.11` 09-01, `v2.0.15` 09-05, `v2.0.16` 09-07, `v2.0.17` 09-07, `v2.1.0` 09-09, `v2.2.0` 09-09, `v2.2.1` 09-09, `v2.3.0` 09-10, `v2.4.0` 09-11, `v2.5.0` 09-13, `v2.5.1` 09-13, `v2.5.2` 09-14, `v2.6.0` 09-18, `v2.7.0` 09-23, `v2.7.1` 09-23, `v2.8.0` 09-24, `v2.9.0` 09-27, `v2.9.1` 09-27, `v2.10.0` 09-27; the `v2.0.4` re-check was the first performed via
  `project_settings_get`, #353): all three live-setting values below unchanged since 2026-08-04.
  **No re-check is on record for `v2.0.12`, `v2.0.13` or `v2.0.14` (Task #523).** The list above stopped
  being appended after `v2.0.11` — not because a re-check ran and went unwritten, but because nothing
  ran at all: those three release commits (`4c419c5`, `043bd06`, `cf57a51`) touch `README.md` and
  `adoption/` only (measured by reading each commit's own diff), and this file's own history carries no
  edit to this list across any of them. "It ran but nobody wrote it down" is unsupported by anything in
  the repository, so no entry is invented for those three cuts — the honest record is their absence.
  The `v2.0.15` 09-05 entry above is the Architect's own re-check, via `project_settings_get` +
  `protected_tags_list`: every value below matched.
  * All discussions resolved before merge (`only_allow_merge_if_all_discussions_are_resolved`):
    **enforced**, on since 2026-08-04 — only because of this, the MR's `blocking_discussions_resolved`
    is truthful here rather than unconditionally `true`.
  * Green pipeline required (`only_allow_merge_if_pipeline_succeeds`): **on**, since 2026-09-18 — the
    user's own decision ("turn it on and leave it on", Task #623), applied by the Architect via
    `project_settings_set` (measured before=`false`, after=`true`). This is no longer the "the Architect
    checks by hand at merge time" arrangement the previous wording described: the host itself now
    refuses the merge when the head pipeline is not `success`, for the API and for the web UI's Merge
    button alike.
  * No other leg is host-enforced: `review::approved`/`qa::passed` are plain labels, and
    `GET projects/3/approvals` 404s (merge-approval rules unavailable on this GitLab CE).
  * Default-branch-tip leg (`workflow.md` §6, Task #194): not enforceable here either (plain GitLab CE
    has no merged-results pipelines/merge trains) — checked by hand:
    `git merge-base --is-ancestor origin/master origin/<branch>`.
* Re-checked against live project settings at the release checklist's actualization step (`workflow.md`
  §12 step 2) — a Maintainer can flip either toggle at any time. The fourth (default-branch-tip) entry
  needs no re-check: it stays "not enforceable, checked by hand" until this project migrates to a host
  offering merged-results pipelines/merge trains.

**Format (since Task #523): the values a human re-check above is expected to find are ALSO a DECLARED
FIELD block below, never only prose** — the exact trap the paragraph above just documented (a re-check
that stopped being appended, three cuts running with no record at all) is what a human-only discipline
always eventually produces. `scripts/check-merge-gate-legs.cjs` parses the fenced block below ONLY,
never the surrounding prose, and compares it, field by field, to what the live GitLab host actually
answers — the same FIELDS-NEVER-PROSE discipline §4's own `ci-job-facts` block already established, and
the same self-test-first discipline `scripts/contract-check.cjs` already established for a check that
needs a live call. Full model, including the CREDENTIAL COVERAGE measurement below: that script's own
header.

```merge-gate-legs
{
  "merge_method": "merge",
  "squash_option": "default_off",
  "remove_source_branch_after_merge": true,
  "only_allow_merge_if_pipeline_succeeds": true,
  "only_allow_merge_if_all_discussions_are_resolved": true,
  "default_branch": "master",
  "protectedTags": [
    { "pattern": "v*", "createAccessLevels": [30] }
  ]
}
```

* **CI:** the `check-merge-gate-legs` job (stage `publish`, same `tag`/`chore/release-vX.Y.Z` rules and
  `$CI_PROJECT_ID == "3"` guard as `contract-check`, §4's `ci-job-facts` block) runs
  `node scripts/check-merge-gate-legs.cjs --host <host> --project kekrop-lab/agent-core/instructions`
  against the live host on every `vX.Y.Z` tag / release-branch pipeline, reusing `CONTRACT_CHECK_TOKEN`
  (§9 below) — no new CI/CD variable was provisioned; the two GET calls this script makes are read-only
  and `CONTRACT_CHECK_TOKEN` already carries `read_api`.
* **Credential coverage was MEASURED, not assumed, this Task (#523) — field-notes.md §6.** From a
  `kekrop-coder` MCP session (Developer/30, strictly ABOVE `CONTRACT_CHECK_TOKEN`'s own Reporter role):
  `protected_branches_list` (`GET projects/3/protected_branches`) succeeded; `protected_tags_list`
  (`GET projects/3/protected_tags`) returned a bare `403 Forbidden` at that SAME Developer level. Since
  Reporter sits below Developer, this project's own `CONTRACT_CHECK_TOKEN` is expected to hit the
  identical floor on the `protectedTags` leg above — the checker still attempts that call on every run
  (never a hardcoded skip) and names it `NOT_COVERED:` in its own output when it 403s, rather than
  silently dropping it or treating it as a divergence; the `merge_method`/`squash_option`/... leg (plain
  `GET /projects/:id`) carries no such measured floor, but the checker applies the identical
  measure-don't-assume treatment to it too. This script was not run live from this Coder session (no
  session-reachable path to `CONTRACT_CHECK_TOKEN` itself — Architect-only, `field-notes.md` §6, the
  identical "not session-reachable" fact §9 below already records for `contract-check.cjs`'s own
  credential); its first live proof of work is the `check-merge-gate-legs` job's own first tag/
  release-branch pipeline run.

## 6. Document set of record (`workflow.md` §8)

* `README.md` — design of record: problem/adoption case, install steps, contribution rule, version-facing
  sections — owner: Architect.
* `docs/reference.md` — reference companion: the layer seam, `bootstrap.sh` flag reference/mechanics, the
  `tooling` layer's mechanics — owner: Architect.
* `docs/internals.md` — maintainer-grade `bootstrap.sh` mechanics (VENDORED-header syntax,
  executable-bit/index-staging, prune internals) — owner: Architect.
* `docs/mcp-gitlab.md` (#258) — operational doc for `tooling/mcp-gitlab/`: `.mcp.json` registration,
  session-fixed role resolution, PAT resolution/worktree copy, tool allowlisting, lifetime/recovery —
  owner: **Coder** (documents a Coder-touchable root, not this project's own governance).
* `.claude/AGENTS.md` — Parts 1-3, the always-loaded contract — owner: Architect.
* `.claude/workflow.md` + `.claude/workflow_overrides.md` + this file — the workflow contract — owner:
  Architect; the vendored part changes only by re-vendoring.
* `.claude/module-lifecycle.md` + `.claude/module-lifecycle_overrides.md` — Part 3 — owner: Architect,
  same split; this project's override is the one-line "no modules" answer.
* No `docs/architecture.md`/`docs/framework-flow.md`: no application architecture to document.
* `core/**`, `stack/**`, `bootstrap.sh`, `tooling/**` change only via a task-routed MR;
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

* Tech-Writer row diverges by design: the GitLab username has no hyphen, the PAT file name does
  (`tech-writer.pat`, hardcoded by `core/agents/tech-writer.md`).
* **Architect:** `kekrop-architect` / `kekrop-architect@kekrop.local`, PAT
  `.claude/secrets/gitlab/architect.pat` — the interactive session's identity; listed separately since
  the portable loaders cover only the six execution roles (no `.claude/agents/architect.md`).
* Project role: `kekrop-architect` is **Owner (50)**; every execution role is **Developer (30)**.
* Token scopes: `api` + `write_repository`; one token per PAT file, trailing newline, nothing else.
* **Token rotation: none** — the GitLab instance is local-only (the user's own docker); only *committed*
  secrets matter here, an honest recorded state, not an aspiration.
* **Shared `glab` config carries no token for this host** (`$HOME/AppData/Local/glab-cli/config.yml`
  omits `token:` under `hosts: localhost:8929:`) — so a forgotten inline `GITLAB_TOKEN` fails loudly
  (401) instead of silently falling through to the Architect's identity. Machine state, not repository
  state — not inherited by a fresh clone or a vendoring consumer (the portable half of the protection is
  the `PreToolUse` hook of Task #90); removal is a one-time human action.
* `.claude/secrets/` is git-ignored — verified, must stay that way before any `git add .claude`.

## 8. Project-specific hooks (`workflow.md` §10)

**None beyond `bootstrap.sh`'s own wires.** `bootstrap.sh` currently wires **nine** hook entries —
`session-hygiene.cjs`, `glab-identity.cjs`, `bash-host-guard.cjs`, `commit-message-guard.cjs` (#276),
`commit-identity-guard.cjs` (#376), `gitlab-fence.cjs` (#259), `gitlab-secrets-file-fence.cjs` (#273),
`architect-default.txt`, `version-check.cjs` — plus the top-level `subagentStatusLine` key
(`subagent-status-line.cjs`). (`worktree-isolation-guard.cjs`, #356, is a tenth, wired the same
unconditional way — see `core/workflow.md` §10 for the authoritative, currently-accurate list and
count.) This project's default interactive role is **Architect** (`architect-default.txt`).

Decision record — why a `PreToolUse` hook rather than an MCP tool or an agent-def step, the
commit-message-guard mechanics, the fence's arm-only-where-adopted rule, and the MCP server
pre-approval mechanism — moved to `docs/decisions/project_params.md` §8 (`core/workflow.md` §8's
rules-not-rationale split).

## 9. Release & versioning (`workflow.md` §12)

* Version single-source: **none — the annotated git tag `vX.Y.Z` on `master` IS the release**; no
  build-file version.
* The only version string actualized by hand: the `TAG=` line of the vendoring example in `README.md`
  step 1 (not quoted here — a copy would go stale the moment the next tag is cut). The
  `agent-core@<tag>` mention in `.gitlab-ci.yml`'s managed block is regenerated by `bootstrap.sh`, never
  hand-edited.
* **This project's answer to the vendored slot is that `TAG=` line — no other file states the current
  version in prose.** The rule making it the only permitted line (and every exemption from it, e.g. a
  machine-written `VENDORED` header or `stack/java/maven-parent.md`'s `<parent>` placeholder) is
  `workflow.md` §8 (Task #157), reaching this repo's own vendored copy only at the next self-re-vendor
  (the normal one-tag lag). The `TAG=` line itself is exempt from its own prohibition because it is the
  actively-maintained source, not a copy (Task #119, #155).
* Release-verification recipe at the target version: **none — nothing to build.**
* Publish after the tag: `scripts/publish-release.sh`, run by the `publish-release` CI job on a
  `vX.Y.Z` tag pipeline on project `3`, mirroring the tag's full tree to the public repository.
* **Second publish target, since Task #107: `pom.xml`** (`com.kekrop-lab.agent-core:agent-core-parent`),
  deployed by `publish-maven-parent` on the SAME tag pipeline to project `3`'s own Maven Package Registry
  (`${CI_API_V4_URL}/projects/${CI_PROJECT_ID}/packages/maven`, i.e.
  `http://localhost:8929/api/v4/projects/3/packages/maven` from outside CI, `PRIVATE_API_V4_URL_OVERRIDE`
  inside a runner container). Artifact version **equals the tag version** (`-Drevision=<tag without v>`
  passed to `mvn deploy`; `pom.xml`'s own `<revision>` default `0-SNAPSHOT` is never published). Auth:
  the CI-job-token recipe (`scripts/ci-maven-settings.xml`, also templated for a manual rehearsal with
  `Private-Token`); no extra CI/CD variable needed. Never mirrored to the public `gitlab.com` project —
  private-instance registry only. Consumer-facing contract: `stack/java/maven-parent.md`.
* **CI/CD variables on project `3`:**
  * `PUBLIC_PUBLISH_TOKEN` — masked+protected, `api` + `write_repository` on the public mirror project.
    **Wired.**
  * `PRIVATE_API_V4_URL_OVERRIDE` — not masked, not protected, value `http://gitlab:8929/api/v4`.
    Preferred over `CI_API_V4_URL` (`localhost` is unreachable inside the runner container, Task #84);
    confirmed reachable (401 without a token, 200 with one, against `projects/3`). The network mechanism
    that makes it reachable is `kekrop-lab/infra`'s own state (`runner/config.toml`), not this
    project's. **Wired** by the Architect (Owner, clears the Maintainer-only bar for CI/CD variables)
    after Task #84.
  * `CONTRACT_CHECK_TOKEN` — masked+protected, `read_api` PAT, used by `contract-check.cjs` (§4, Task
    #289). **Wired as of Task #293** (option (a)): a dedicated project access token (id `20`, Reporter,
    expires 2027-08-25 — not any role's own PAT), alongside a `chore/release-v*` protected-branch rule
    (`push_access_levels`/`merge_access_levels` both `40`, `allow_force_push: false` — re-confirmed live
    via `GET projects/3/protected_branches`, readable at Developer). Proven green: pipeline `2859` on
    probe branch `chore/release-v9.9.9`, job **id `9190`** (corrected from a since-falsified `5049`),
    `stage: publish`, `status: success`, its own trace ending `OK: contract-check passed (self-test + 8
    live contract points against http://gitlab:8929, 10 fake-file groups named not-covered, 3 named as
    carrying no GitLab fake to compare)`. The variable's own masked+protected flags and the token's exact
    scope/role/expiry are NOT independently re-readable at Developer (`GET projects/3/variables` → 403,
    `GET projects/3/access_tokens/20` → 401) — carried forward from Task #293's own close. **Accepted
    cost:** protecting `chore/release-v*` exposes every job on that pipeline to EVERY protected CI/CD
    variable, `PUBLIC_PUBLISH_TOKEN` included (previously reached only `master` and `v*` tags) —
    alternative weighed: `docs/decisions/project_params.md` §9.
* **Per-script credential mapping (Task #436, closing out Issue #433's own audit) — the credential a
  script authenticates with, not a hook reading its command line, is what actually stops a session from
  running a CI-only script.** For every script `.gitlab-ci.yml` (via `project_params.md` §4's
  `ci-job-facts` block) actually invokes and that touches GitLab or a remote registry, in order of the
  `docs/decisions/tooling-execution-contexts.md` `Classified` bucket each carries:
  * `scripts/publish-release.sh` (no `Classified` marker — outside `tooling/`, this project's own
    release-publish tier) — `PUBLIC_PUBLISH_TOKEN` (above) plus `CI_JOB_TOKEN`/`PRIVATE_API_TOKEN` for
    the private-project read. **Not session-reachable — no PAT-file fallback exists in the script at
    all.** Confirmed by running it from a Coder session with every one of those three unset (`TAG`/
    `COMMIT_SHA` supplied so the failure isolates the credential, not the earlier `TAG` precondition):
    `PUBLIC_PUBLISH_TOKEN: PUBLIC_PUBLISH_TOKEN is not set (CI/CD variable in CI; export it yourself for
    a manual run)`, exit 1.
  * `scripts/contract-check.cjs` — `CONTRACT_CHECK_TOKEN` (above). **Not session-reachable — no
    PAT-file fallback.** Confirmed by running it live (`--host`/`--project`, `GITLAB_TOKEN` unset): the
    offline self-test still runs (86 cases, no network), then `ERROR: GITLAB_TOKEN is not set (required
    for a live run; pass --self-test-only to skip live checks).`, exit 1.
  * `scripts/check-merge-gate-legs.cjs` (§5, Task #523) — `CONTRACT_CHECK_TOKEN` (above, shared with
    `contract-check.cjs`; no new variable provisioned). **Not session-reachable — no PAT-file fallback.**
    Confirmed the identical way: the offline self-test still runs (13 cases, no network), then
    `ERROR: GITLAB_TOKEN is not set (required for a live run; pass --self-test-only to skip live
    checks).`, exit 1, with `--host`/`--project` given and `GITLAB_TOKEN` unset.
  * `tooling/closing-keyword-guard.sh` (`hybrid`) — the CI job (`closing-keyword-guard`, §4) passes
    `--commit-channel-only` and reaches no credential at all; the MR title/description channel it
    deliberately does NOT scan in CI (§4's own "not wired" note) is a separate invocation shape, the
    Architect's own manual pre-merge check, resolving `GITLAB_TOKEN` from
    `.claude/secrets/gitlab/architect.pat` (falling back to `agent.pat`) when unset — **session-reachable
    by design**, the documented local counterpart to the channel CI's `CI_JOB_TOKEN` cannot cover.
    Deliberate; not run destructively from this session (it would need a live `--host`/`--project`/
    `--mr-iid` and touch this project's own tracker as a side effect-free read, but the script itself
    warns the fallback fires against `origin`'s own host, i.e. would exercise the real credential).
  * `tooling/sync-instructions.sh` (`hybrid`) — `AGENT_CORE_SYNC_TOKEN`, masked group-level CI/CD
    variable in CI; falls back to the identical `architect.pat`/`agent.pat` resolution when unset (own
    header, "Credentials"). **Session-reachable by design** — this fallback IS what makes
    `/sync-instructions` work as the shipped local counterpart of the CI "sync-instructions" button (the
    Task's own text). Deliberate, not accidental; not exercised destructively here (a real, non-dry-run
    invocation clones agent-core, pushes a branch and opens an MR against this project's own tracker).
  * `tooling/pipeline-wait.sh` (`agent-facing`, #497) — resolves `GITLAB_TOKEN` env var, falling back to
    the identical `architect.pat`/`agent.pat` resolution (own header, "GITLAB_TOKEN"), the SAME order as
    `merge-gate-legs.sh`/`milestone-reconcile.sh` above — deliberately NOT widened to try `coder.pat` or
    any other role's PAT first (a prior attempt to widen this exact resolution order, #491, was tried and
    reverted as a defect). **Session-reachable by design** — this is the Architect's own tool, launched as
    a background process between a merge and its pipeline going green; never wired into any CI job.
  * `tooling/instructions-drift.sh` (`hybrid`) and `tooling/check-hooks-wired.cjs` (`ci-only`) —
    **neither authenticates with anything at all**: both are pure local file/hash/JSON checks with no
    network call, so there is no credential boundary to close for either. Confirmed for the latter by
    running it from this session with no token of any kind present: it completed normally (`OK: 13 hook
    path(s) referenced in .claude/settings.json ...`, exit 0) — proof that its `ci-only` marker records
    "no role is instructed to run it" (its own bucket criterion, `docs/decisions/tooling-execution-contexts.md`),
    never "a session cannot run it": for a script that touches no secret, running successfully from a
    session is not itself a boundary violation.
  * `scripts/check-ci-params-drift.cjs`, `scripts/check-tests-wired.cjs`,
    `scripts/check-contract-coverage.cjs`, `scripts/check-task-numbers.sh` — same as the previous
    bullet: pure local checks (`grep`/JSON diff over this checkout), no `GITLAB_TOKEN`/`PRIVATE-TOKEN`
    reference anywhere in any of the four, nothing to close.
  * `publish-maven-parent`'s own inline `mvn deploy` step (`.gitlab-ci.yml`, no standalone script file)
    — `CI_JOB_TOKEN` only, sent as `Job-Token`; `CI_JOB_TOKEN` cannot exist outside a running CI job and
    this step has no PAT-file fallback of its own. Not session-reachable.
  * **Net result: no accidental overlap was found to close.** The two already-closed scripts named at
    the top of this Task's own description turned out to be the whole "closable" set; every other
    CI-run script either uses no credential at all (nothing to close) or deliberately shares the
    `architect.pat`/`agent.pat` fallback as a documented local/manual counterpart to its CI path (kept,
    with the reason recorded here and in `docs/decisions/tooling-execution-contexts.md`, not removed).
* **Release-branch push authority** (`workflow.md` §12 steps 2/9, dispatched to Tech-Writer): the
  `chore/release-v*` protected-branch rule above sits above every execution identity (all Developer).
  **The Architect performs the push; a dispatched role commits its work and returns** (Task #320) — the
  Architect's Owner (50) clears the Maintainer (40) bar. Why the alternative (lowering
  `push_access_level` to Developer) was rejected instead: `docs/decisions/project_params.md` §9.
* **Protected tags:** pattern `v*`, `create_access_levels` = access level `30` (Developers +
  Maintainers) — tag creation is **not** restricted to the Architect; every execution identity clears
  the bar. Recorded at the `v1.26.0` cut (2026-08-20), re-read unchanged at `v2.0.0` (2026-08-23).
* Extra step this project owns after the tag: re-vendor its own `.claude/` from the **public** mirror at
  that tag (`workflow_overrides.md` §12).
* Adoption notes channel: `adoption/` at the repository root, outside every vendored layer's own tree
  (`docs/reference.md`'s "`adoption/`" bullet).
* **Milestones** — one per release. Backfilled `v1.1.0`-`v1.9.0` (closed, Task #76, 2026-08-07); the
  release checklist creates/sweeps/closes the next one at the next tag cut (lands only after the next
  re-vendor, `workflow_overrides.md` §12); a best-guess next version MAY be created ahead of the cut for
  mid-cycle assignment.
* **SemVer policy** — the "public API" is what a consumer's `.claude/` receives:
  * **major** — either (a) a break in the vendoring mechanism itself (none cut on this basis so far), or
    (b) a release the maintainer deliberately marks **significant** (a judgement call at the cut, reason
    recorded in that release's own milestone description). **`v2.0.0` is the first major, cut on basis
    (b)** — see its own milestone description for why.
  * **minor** — new/reshaped instruction content a consumer picks up by re-vendoring: a new vendored
    file/layer, new role behavior, a new project-side stub (the normal bump — `v1.1.0`, `v1.3.0`,
    `v1.4.0`, `v1.5.0`, `v1.6.0`).
  * **patch** — wording/comments/doc actualization only, no vendored-file-set or consumer-behavior
    change (`v1.3.1`, `v1.3.2`, `v1.5.1`).

## 10. MCP GitLab server diagnostics — logging (`docs/mcp-gitlab.md`, Task #498)

Not a `workflow.md`-mapped section — a project coordinate for the two diagnostic surfaces
`tooling/mcp-gitlab/supervisor.cjs` (the wrapper `.mcp.json` now launches, replacing a direct `node
server.cjs`) and `tooling/mcp-gitlab/call-journal.cjs` (wired into `server.cjs`'s own `handleToolsCall`)
write. Full mechanism, rationale and proofs: `docs/mcp-gitlab.md`'s "Diagnostics" section — only the
coordinate values themselves are recorded here, per this file's own "no process prose" rule.

* **Log directory:** `.claude/logs/mcp-gitlab/`, relative to the launching session's own project root
  (main checkout or a dispatched worktree alike) — override with `MCP_GITLAB_LOG_DIR`. **Git-ignored**
  (`.gitignore`'s `/.claude/logs/` entry).
* **Files, per role:** `<role>-supervisor.log` (the wrapper's captured, redacted child stderr plus its
  exit code/termination signal) and `<role>-journal.log` (one JSON line per `tools/call`: tool, server,
  role, outcome, reason, durationMs).
* **Rotation cap (`tooling/mcp-gitlab/bounded-log.cjs`):** 256 KiB per file, 5 files kept — a 1.25 MiB
  ceiling per stream, 2.5 MiB per role, a fixed **17.5 MiB worst case** across the seven roles this
  project provisions. Proven by an oracle that writes past it (`tests/mcp-gitlab-bounded-log.test.sh`),
  not asserted in prose.
* **No secret reaches either log — two separate mechanisms, each covering a different case (never
  restated here in full; see `docs/mcp-gitlab.md`'s "Diagnostics" section for the boundary between
  them).** This project's own PAT is never in `process.env` (`gitlab.cjs`'s "Token custody" — it lives
  only in a closure) and is kept out of both logs by that module's own `scrubDeep`/`scrubError` at the
  point an error is constructed, proven by `tests/mcp-gitlab-client.test.sh`. `tooling/mcp-gitlab/log-redact.cjs`
  covers the disjoint case — a secret-shaped value actually SITTING in `process.env` (this project's
  own CI/CD-style tokens, §4/§9, never the PAT) — any key matching
  `token|secret|password|credential|private[-_]?key|\bpat\b` is never written verbatim to either log,
  proven by `tests/mcp-gitlab-bounded-log.test.sh`, `tests/mcp-gitlab-supervisor.test.sh` and
  `tests/mcp-gitlab-call-journal.test.sh`.
* **Launch command:** this project's own `.mcp.json` (source-tree path, no `.claude/` prefix, this
  project's one deliberate self-re-vendor exception — §1/`docs/mcp-gitlab.md`'s "Registration") now names
  `tooling/mcp-gitlab/supervisor.cjs`, not `tooling/mcp-gitlab/server.cjs` directly, for all seven role
  entries — `bootstrap.sh`'s own generated default for an ordinary consumer changed the same way
  (`.claude/tooling/mcp-gitlab/supervisor.cjs`).
* **A third diagnostic surface, since Task #527: Node's own fatal-error report — with a real limit,
  stated here rather than left as a test-provenance footnote.** The ONE non-zero child exit this
  project ever recorded (`code=3221226505`/`0xC0000409`, `signal=none`, no stderr at all) left nothing
  beyond that bare exit code behind — `tooling/mcp-gitlab/report-guard.cjs`'s `computeReportExecArgv()`
  now has `supervisor.cjs` spawn the child with `--report-on-fatalerror` and
  `--report-directory=<the same log directory above>` on its own argv (plus
  `--report-exclude-env`/`--report-exclude-network` whenever this process's own Node recognizes them —
  checked via `process.allowedNodeEnvironmentFlags`, never assumed). **This reliably covers a genuine
  V8-level fatal error** (a heap OOM, an engine-detected stack overflow, an internal V8 CHECK — proven,
  not merely asserted: `tests/mcp-gitlab-supervisor.test.sh`'s own scenario 8 forces a real child process
  into a genuine heap OOM via `MCP_GITLAB_SUPERVISOR_CHILD_EXTRA_ARGV=--max-old-space-size=16` and asserts
  a `report.<timestamp>.<pid>.<seq>.json` file actually lands in that same directory). **It does NOT
  reliably cover a bare-abort-shaped crash** — and `0xC0000409` is
  itself Node's documented Windows exit code for a bare `process.abort()`/CRT fail-fast, the same code a
  genuine V8 FatalError leaves too except that a V8 FatalError also prints a stderr line first, which
  this project's own recorded crash did not: the missing stderr line is itself evidence this Task's
  originating incident was most likely the bare-abort shape, not the V8-detected one.
  `process.abort()`/CRT fail-fast bypasses Node's own OnFatalError path entirely (verified empirically,
  twice, on this platform — `docs/mcp-gitlab.md`'s own "A third surface" section has the full detail),
  and a host OOM-kill/`SIGKILL` never runs any Node handler at all either way. **For that likely shape of
  recurrence, the timestamped, pid-paired log lines below are the only guaranteed surface — the report
  is a bonus for the subset of fatal errors Node's own engine detects, not a substitute for the log
  lines.** **Filename carries no role** — the directory is shared across every role's own supervisor,
  unlike `<role>-supervisor.log`/`<role>-journal.log`; a report is distinguished by its own embedded pid
  and timestamp instead.
* **Report retention (`report-guard.cjs`'s `sweepReportDir()`, run once at supervisor startup AND once
  per child exit — the startup sweep is what redacts a report a prior, unsupervised-exit session left
  behind unredacted, since the exit-time sweep never ran for it): 20 files, 5 MiB
  combined, whichever cap is hit first — newest-first by mtime, oldest deleted beyond either cap.** A
  fatal report is one file per crash, not an append-only stream `bounded-log.cjs`'s byte-rotation model
  already covers, so it needed its own cap rather than inheriting that one; this is what stops a crash
  loop from filling the disk with reports. Proven by an oracle that writes past it
  (`tests/mcp-gitlab-report-guard.test.sh`), not asserted in prose.
* **No secret reaches the report either — same `log-redact.cjs` pass, applied unconditionally on top of
  the CLI flags above, not only when they are unavailable.** `sweepReportDir()` redacts every report
  file's own content the moment it sweeps it (`--report-exclude-env` only strips the report's
  `environmentVariables` object, not its `commandLine`/native-stack sections — see `report-guard.cjs`'s
  own header for why redaction runs regardless of whether the CLI flags were available). Proven at the
  unit level (`tests/mcp-gitlab-report-guard.test.sh`) and, together with the pid-paired timestamped
  supervisor-log lines gap 1/2 above prove, at the process level
  (`tests/mcp-gitlab-supervisor.test.sh`).

## 11. Time tracking — what GitLab's own `timeSpent` means here (agent-core Task #604)

Not a `workflow.md`-mapped section — a project-side definition, not vendored process. Recorded here so a
reader looking at this project's own `timeSpent`/timelog figures on a Task (`glab`/the GitLab UI, or
`report_get`'s own mined `timing`) finds the definition where they meet the number, not only in
`core/task-close.md`'s own `dispatches[]` entry documentation or in `tooling/mcp-gitlab/`'s source.

* **The figure is wall clock, never execution time.** Every second GitLab's own time tracking records for
  a Task on this project comes from one or more `dispatches[]` window spans — a role's own `started` to
  its `ended` (the moment of its handoff, or, for the one exception below, the moment the Task was
  closed). That span is measured start-to-finish: **queue time and any parked interval
  (`status::awaiting-answer`) are included**, never subtracted out. A round that sat queued for an hour
  before a sub-session actually started working reads as an hour of "time spent" the same as an hour of
  genuine work — this is a measurement of elapsed wall clock, not of effort, and the two can differ by a
  lot on a real Task here.
* **Who writes it, and under which identity.** Ordinarily, the executing role's own `handoff_signal` call
  writes the timelog for its own window(s), under that role's own GitLab identity (§7's "Agent
  identities") — every `add_spent_time` POST is attributed to whichever PAT actually made the call. **One
  confirmed, deliberate exception:** a role whose LAST dispatch on a Task died, with no later round ever
  opened to backfill it, is caught at Task close instead — `report_finalize`'s own close-time backfill
  writes that window under the ARCHITECT's own identity (the calling MCP process's own PAT — this tool is
  Architect-only, so no other identity is ever involved), because GitLab attributes a timelog to the
  authenticated caller and no other identity is available to make that call at close time. The real
  executing role is never lost — it stays on the `dispatches[]` entry itself and is restated, in plain
  words, in that one timelog's own `summary` — but GitLab's own per-person time breakdown is wrong for
  that one entry as a direct, accepted consequence: the Task's TOTAL `timeSpent` becomes correct at the
  cost of one mislabeled contributor line. This trade is stated here rather than hidden.
* **The Architect's own time is the one named, accepted gap.** No tool on this project writes a timelog
  for the Architect's own working time, and none is derived from status-transition wall clock as a stand-in
  for it — that gap is tracked on this project's own parent Issue for this Task family, not invented a
  number here.
* **Idempotency, so re-closing (or a retried close) never double-counts.** Every window this project ever
  logs — by its own role's signal or by the close-time backfill above — carries a `timeLogged` marker
  (`core/task-close.md`'s own documentation of the two-phase `timeLoggedPending`/`timeLogged` lock) the
  instant its `add_spent_time` POST is known to have landed. A Task whose every window is already marked
  makes no further spend call at all, at any later close attempt.

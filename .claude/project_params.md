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
* `status::` — used: `backlog`, `planning`, `impl`, `review`, `awaiting-answer`. Exist on the instance,
  unused here: `status::tests`, `status::verify` (QA is not dispatched — `workflow_overrides.md` §11).
* Signalling — used: `handoff::done`, `review::approved`, `blocked`, `follow-up` (id `109`, colour
  `#F39C12`, description matching `provision-tracker.sh`; marks a work item created mid-run as a loose
  end, `workflow.md` §7). Unused: `qa::passed` (same QA reason). `handoff::answered` (#341) — the
  direction signal for `status::awaiting-answer`, modelled on `handoff::done` — is defined in
  `provision-tracker.sh` and `tooling/mcp-gitlab/labels.cjs` but **not yet created on the live
  tracker**; the Architect creates it (`labels_ensure`, or a `provision-tracker.sh` re-run) and updates
  this bullet once done.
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
  now reads `label: null` (`field-notes.md` §1). Both deletions accepted this cost deliberately, on the
  record, in exchange for a vocabulary that no longer carries a kind the vendored model dropped, or
  contradicts it with a terminal label of its own.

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
* Concurrency model: **parallel dispatches, each isolated in its own git worktree**; a non-isolated role
  is serialized instead. Every worktree shares this repository's single `.git/config`, so
  `field-notes.md` §7's identity/credential rules apply under either mode.
* Parallelism cap (`workflow.md` §11): **3**.
* A worktree carries none of this repository's git-ignored files: copy `.claude/agent_config.md` into
  it before dispatching a role there, or it silently loses `communication_language` (no fail-stop guards
  this).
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
paragraph, is ever read by that checker. This exists because prose drifted twice: Task #331 found nine
stale image/install claims, and the syntax-heuristic classifier built to replace it (MR !372) was
bypassed and re-patched twice more. The user's ruling: "a document we check mechanically must not be
prose in an arbitrary style — it must be checkable facts." Full model: `scripts/check-ci-params-drift.cjs`'s
own header.

* **Cheap leg — the drift guard**, run from the repo root: `sh tooling/instructions-drift.sh` (source;
  agent-core's own `.claude/` is pinned to the last tag between releases). CI: the `instructions-drift`
  job runs the vendored copy on every MR pipeline (see the `ci-job-facts` block for its exact
  image/script/rules/`successSignature`) and counts toward the merge gate's "green MR pipeline" leg
  (`workflow.md` §6).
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
  `enabled`, yet two superseded pipelines (2866, 2890) ran to completion during #279 and held runner
  slots — GitLab additionally requires every job of a still-`running` pipeline to be `interruptible:
  true` (default `false`, absent from this file before this Task) before it actually cancels them.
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
    "job": "worktree-isolation-guard-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/worktree-isolation-guard.test.sh"
    ],
    "successSignature": "OK: worktree-isolation-guard.cjs denies a dispatched execution role's own checkout/switch/stash/reset/branch-force against the shared main checkout (direct, sh -c-wrapped, and env-wrapped alike), reads the LAST transcript banner as the active role, allows the identical commands inside a role's own worktree, and never fires for the Architect's own session or an unrecognized cwd"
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
    "job": "sync-instructions-layers-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/sync-instructions-layers.test.sh"
    ],
    "successSignature": "OK: all sync-instructions-layers table-driven cases passed (discover_layers() vs. exclusion case + literal genuine-layer set)"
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
    "job": "bootstrap-target-resolution-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "bash tests/bootstrap-target-resolution.test.sh"
    ],
    "successSignature": "OK: all bootstrap-target-resolution table-driven cases passed (TARGET canonicalization: . / ../x / absolute + arming-check outcomes: ARMED / NOT wired / ARMING CHECK FAILED / DISARMED + exit status: zero for genuine negatives, non-zero for check-could-not-run + reuse: same target/settings.json, second-call ARMING CHECK FAILED via the unchanged-detection early-exit path + #301 MCP-approval sibling: ARMED writes all 7 mcp-gitlab-<role> names / NOT wired / DISARMED removes them / shares the fence's shared-check-failed outcome / its OWN distinct ARMING CHECK FAILED when policy.cjs alone is missing + #303 value-level settings.json comparison: hand-formatted-but-equivalent (4-space, reversed key order) survives untouched / a consumer's own unrelated key survives and does not itself trip changed-detection / a genuine value change is still detected and lands byte-identical to the canonical output / not-valid-JSON still refuses and exits non-zero, file untouched)"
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
    "successSignature": "OK: all bootstrap-mcp-json.test.sh table-driven cases passed (--mcp-host/--mcp-project-id pairing preflight + coordinate resolution: flags / project_params.md §1 / placeholder-as-absent / missing-file + merge_js: SKIPPED outcomes + fresh creation + custom server path + merge preserves unrelated entries and existing command/args + repo-label/secrets-dir optionality + idempotent re-run + hand-formatted .mcp.json survives a no-op self-re-vendor byte-identical + invalid/non-object .mcp.json refused)"
  },
  {
    "job": "backfill-report-mined-fields-transport-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/backfill-report-mined-fields-transport.test.sh"
    ],
    "successSignature": null
  },
  {
    "job": "backfill-dispatch-windows-transport-test",
    "stage": "verify",
    "image": "agent-core-ci:1",
    "installs": [],
    "rules": "mr",
    "command": [
      "sh tests/backfill-dispatch-windows-transport.test.sh"
    ],
    "successSignature": null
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
      "coreutils"
    ],
    "rules": "default",
    "command": [
      "apk add --no-cache coreutils >/dev/null",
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
  }
]
```

### Per-job context (history only — not read by any checker)

Task numbers and a one-line why, for orientation only — nothing here is compared to `.gitlab-ci.yml` by
anything; a stale note here blocks no pipeline, which is why the facts live in the checked block above
instead of here.

* `publish-release` — publishes the release snapshot + tag to the public mirror
  (`scripts/publish-release.sh`); Task #84 fixed its `CI_API_V4_URL` container-unreachable defect.
* `publish-maven-parent` (Task #107) — publishes `pom.xml` to this project's own Maven Package Registry;
  artifact version = tag version; auth via `CI_JOB_TOKEN`; same container-unreachable fix as above
  (rework r1, MR !117).
* `contract-check` — see the "Expensive leg" bullet above.
* `closing-keyword-guard` — see the dedicated bullet above (MR title/description channel not wired).
* `closing-keyword-guard-test` (#201) — oracle for `tooling/closing-keyword-guard.sh`.
* `hook-tokenizers-test` (#205, extended #259/#273/#276) — oracle for `shell-tokenize.cjs` and the five
  hooks built on it; needs `git` (scratch repos for `gitlab-fence.cjs`'s `.mcp.json` reads).
* `worktree-isolation-guard-test` (#356) — oracle for `worktree-isolation-guard.cjs`; needs `git` (a real
  scratch repo plus a genuine linked worktree).
* `sync-instructions-layers-test` (#214) — oracle for `discover_layers()` in `sync-instructions.sh`;
  bash shebang, needs `git`.
* `shipped-commands-vs-hooks-test` (#315) — oracle checking every fenced bash block in shipped command
  files against every wired PreToolUse hook; had no §4 entry until #331 found the gap.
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
* `backfill-report-mined-fields-transport-test` (#321 rework r3; the oracle itself is rework r2) — oracle
  for `transportFor()`/`apiRequest()` in `backfill-report-mined-fields.cjs`, against a real
  `http.createServer()`. Its own Task round exists because r2 landed the file wired into no job at all
  (pipeline 3062 went green without it running) — `check-tests-wired` now catches exactly that gap.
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
* `instructions-drift` (`bootstrap.sh`-managed) — runs the vendored drift guard; see "Known noise" above.
* `sync-instructions` (`bootstrap.sh`-managed, `when: manual`) — the sync button: clones agent-core at a
  resolved tag, runs `tooling/apply.sh`, pushes a result branch and opens a bump-MR; needs the masked
  group-level `AGENT_CORE_SYNC_TOKEN` variable (`api` + `write_repository`) — full contract:
  `.claude/tooling/sync-instructions.sh`.

## 5. Merge strategy (`workflow.md` §6)

* Merge method: **merge commit** (`merge_method: merge`; squash off by default).
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch on merge; never run
  `git push origin --delete` (fails); only the local branch needs manual cleanup.
* Platform-enforced legs (`workflow.md` §6), as read from project `3` on 2026-08-14, re-checked at every
  cut since (`v1.22.0` 08-17, `v1.23.0`/`v1.24.0` 08-18, `v1.25.0` 08-19, `v1.26.0`/`v1.27.0` 08-20,
  `v2.0.0` 08-23, `v2.0.4` 08-29, `v2.0.5` 08-29; the `v2.0.4` re-check was the first performed via
  `project_settings_get`, #353): all three live-setting values below unchanged since 2026-08-04.
  * All discussions resolved before merge (`only_allow_merge_if_all_discussions_are_resolved`):
    **enforced**, on since 2026-08-04 — only because of this, the MR's `blocking_discussions_resolved`
    is truthful here rather than unconditionally `true`.
  * Green pipeline required (`only_allow_merge_if_pipeline_succeeds`): **deliberately off** — a separate,
    user-authorized decision, not made by writing this file. The Architect checks by hand at merge time.
  * No other leg is host-enforced: `review::approved`/`qa::passed` are plain labels, and
    `GET projects/3/approvals` 404s (merge-approval rules unavailable on this GitLab CE).
  * Default-branch-tip leg (`workflow.md` §6, Task #194): not enforceable here either (plain GitLab CE
    has no merged-results pipelines/merge trains) — checked by hand:
    `git merge-base --is-ancestor origin/master origin/<branch>`.
* Re-checked against live project settings at the release checklist's actualization step (`workflow.md`
  §12 step 2) — a Maintainer can flip either toggle at any time. The fourth (default-branch-tip) entry
  needs no re-check: it stays "not enforceable, checked by hand" until this project migrates to a host
  offering merged-results pipelines/merge trains.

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

**None beyond `bootstrap.sh`'s own wires.** `bootstrap.sh` currently wires **eight** hook entries —
`session-hygiene.cjs`, `glab-identity.cjs`, `bash-host-guard.cjs`, `commit-message-guard.cjs` (#276),
`gitlab-fence.cjs` (#259), `gitlab-secrets-file-fence.cjs` (#273), `architect-default.txt`,
`version-check.cjs` — plus the top-level `subagentStatusLine` key (`subagent-status-line.cjs`). This
project's default interactive role is **Architect** (`architect-default.txt`).

* **This repository's own lag:** `gitlab-fence.cjs` and `gitlab-secrets-file-fence.cjs` are already live
  in this repo's own `.claude/tooling/hooks/`/`.claude/settings.json` (confirmed against
  `.claude/instructions.yml`, pinned `v2.0.0`). **`commit-message-guard.cjs` (#276) and its shared
  dependency `tooling/hooks/command-resolve.cjs` are currently source-only** — wired into
  `bootstrap.sh`'s managed block but not yet in this repo's own `.claude/settings.json`/
  `.claude/tooling/hooks/` — until the next self-re-vendor after the release shipping #276 (the normal
  one-tag lag, `workflow_overrides.md` §12); a fresh consumer vendoring at or after that tag is
  protected from day one.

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
  `closing-keyword-guard` job (§4, every MR pipeline).
* **Wrapper resolution (#276 rework r1, Reviewer-measured, Major).** `env`/`sh -c`/`timeout`/`xargs`/
  chained wrappers/a bare `(...)` subshell all reached a real `git commit` unimpeded before this fix.
  `resolveCommand()`/`skipLeadingFlags()`/`PROCESS_WRAPPER_RESOLVERS`/`findShellDashC()` were extracted
  out of `gitlab-fence.cjs` into a shared `tooling/hooks/command-resolve.cjs`, which both hooks now
  `require()` — the same "one table, one source" discipline `shell-tokenize.cjs` (#204) and
  `gitlab-host-discovery.cjs` (#275) already established, since a wrapper one hook sees through and the other
  does not is a bug by construction here (unlike `SECRETS_PATH_RE`, #273's own deliberately-duplicated
  case, where the two consumers never needed to agree). The extraction also gained
  `stripBareSubshellParens()` for both hooks for free. `command-resolve.cjs` carries the same
  source-only lag noted above.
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
    variable, `PUBLIC_PUBLISH_TOKEN` included (previously reached only `master` and `v*` tags) — the
    tradeoff of choosing this option over lowering `push_access_level` instead.
* **Release-branch push authority** (`workflow.md` §12 steps 2/9, dispatched to Tech-Writer): the
  `chore/release-v*` protected-branch rule above sits above every execution identity (all Developer).
  **The Architect performs the push; a dispatched role commits its work and returns** (Task #320) — the
  Architect's Owner (50) clears the Maintainer (40) bar. The alternative (lowering `push_access_level`
  to Developer) was rejected: the CI/CD-variable exposure above comes from the *ref* being protected,
  not from who may push to it, so lowering it would change nothing there; the Architect-pushes option
  was chosen because it is documentation-only, while lowering the access level is a live, Owner-only,
  separately-authorized settings mutation.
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
    (b)** — its milestone records why: the MCP gateway to GitLab, requiring every consumer to adopt the
    server, the rewritten instruction text, and the machine-readable `depends-on` format; by basis (a)
    alone it would not have been one (a plain re-vendor succeeds; the new fences stay disarmed until
    adopted).
  * **minor** — new/reshaped instruction content a consumer picks up by re-vendoring: a new vendored
    file/layer, new role behavior, a new project-side stub (the normal bump — `v1.1.0`, `v1.3.0`,
    `v1.4.0`, `v1.5.0`, `v1.6.0`).
  * **patch** — wording/comments/doc actualization only, no vendored-file-set or consumer-behavior
    change (`v1.3.1`, `v1.3.2`, `v1.5.1`).

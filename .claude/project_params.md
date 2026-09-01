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
* Concurrency model: **parallel dispatches, each isolated in its own git worktree**; a non-isolated role
  is serialized instead. Every worktree shares this repository's single `.git/config`, so
  `field-notes.md` §7's identity/credential rules apply under either mode.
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
    "successSignature": "OK: worktree-isolation-guard.cjs denies a dispatched execution role's own checkout/switch/stash/reset/branch-force against the shared main checkout (direct, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike, as of #397), reads the LAST transcript banner as the active role, allows the identical commands inside a role's own worktree, never fires for the Architect's own session or an unrecognized cwd, and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected"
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
    "successSignature": "OK: all bootstrap-mcp-json.test.sh table-driven cases passed (--mcp-host/--mcp-project-id pairing preflight + coordinate resolution: flags / project_params.md §1 / placeholder-as-absent / missing-file + merge_js: SKIPPED outcomes + fresh creation + custom server path + merge preserves unrelated entries and existing command/args + repo-label/secrets-dir optionality + idempotent re-run + hand-formatted .mcp.json survives a no-op self-re-vendor byte-identical + invalid/non-object .mcp.json refused)"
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
    "successSignature": "OK: all instructions-drift.sh cases passed (green with an untracked .claude/worktrees/ copy of tooling/, red on a genuine tracked orphan vendored file, loud non-zero refusal instead of a silent filesystem-walk fallback outside a git checkout)"
  }
]
```

### Per-job context

Task numbers and the one-line why behind each job — history, not read by any checker — moved to
`docs/decisions/project_params.md` §4 (`core/workflow.md` §8's rules-not-rationale split).

## 5. Merge strategy (`workflow.md` §6)

* Merge method: **merge commit** (`merge_method: merge`; squash off by default).
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch on merge; never run
  `git push origin --delete` (fails); only the local branch needs manual cleanup.
* Platform-enforced legs (`workflow.md` §6), as read from project `3` on 2026-08-14, re-checked at every
  cut since (`v1.22.0` 08-17, `v1.23.0`/`v1.24.0` 08-18, `v1.25.0` 08-19, `v1.26.0`/`v1.27.0` 08-20,
  `v2.0.0` 08-23, `v2.0.4` 08-29, `v2.0.5` 08-29, `v2.0.6` 08-29, `v2.0.7` 08-30, `v2.0.8` 08-30, `v2.0.9` 08-31, `v2.0.10` 08-31, `v2.0.11` 09-01; the `v2.0.4` re-check was the first performed via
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

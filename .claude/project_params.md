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
  `workflow.md` §7's "Follow-ups" bullet. `handoff::answered` (#341) was added to the vocabulary
  `tooling/provision-tracker.sh` and `tooling/mcp-gitlab/labels.cjs` both define — the direction signal
  for `status::awaiting-answer`, modelled on `handoff::done` (`workflow.md` §3/§11) — but is **not yet
  created on this project's own live tracker**: this record is the code-level fact, not a claim that the
  label already exists on project `3`. The Architect creates it (`labels_ensure`, or a
  `provision-tracker.sh` re-run) before the feature is actually usable here, and updates this bullet once
  that is done.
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

The *shape* of this project's gate deviates from the methodology — see `workflow_overrides.md` §5.

**§4's own format, since Task #340.** Every fact this section states about a CI job — image, install
step, run rules, the invoked command, the clean-success signature — is a DECLARED FIELD in the one
`ci-job-facts` block below, never a claim made in prose. `scripts/check-ci-params-drift.cjs` parses
that block ONLY and compares it, field by field, to what `.gitlab-ci.yml` actually says; no other text
in this file — not this paragraph, not the per-job notes further down — is ever read by that checker or
can ever change its verdict. This exists because the opposite approach failed twice: Task #331 found
and fixed nine `apk add`/image claims that had gone false without anything noticing, then (MR !372)
built a checker that classified prose as a "live claim" or a "corrective disclaimer" by syntactic
heuristics — and two rework rounds each closed one real bypass in that classifier and produced a new
one (a fixed-length lookback window; an unclosed parenthesis swallowing the rest of an entry; a negated
trigger phrase; a second live claim inside a legitimate disclaimer's own parenthetical). The user's
ruling that ended it, verbatim: "a document we check mechanically must not be prose in an arbitrary
style — it must be checkable facts." See `scripts/check-ci-params-drift.cjs`'s own header for the full
model, exactly what it verifies, and exactly what it does not (a boundary stated there once, not
duplicated here where it could drift out of sync with the actual code).

* Cheap leg — the **drift guard**, run from the repo root:
  * from source, the invocation agent-core itself uses (its own `.claude/` is pinned to the last
    released tag, so between releases the source copy is the current one): `sh tooling/instructions-drift.sh`
  * in CI, the `instructions-drift` job runs the vendored copy — see the `ci-job-facts` block below for
    its exact image/script/rules; its declared `successSignature` is this leg's clean-success line.
  * A green MR pipeline actually runs this leg here (the `instructions-drift` job runs on every MR
    pipeline), so it counts toward the merge gate's "green MR pipeline" leg per `workflow.md` §6.
* Expensive leg — **the contract check (Task #289), this repository's first one.** Not a
  static-analysis / IDE-inspection pass over this repository's own code — there still is none of
  that — but the same *cadence* the vendored §5 reserves for the expensive leg: slow, needs live
  state, not run per-MR. `scripts/contract-check.cjs` (project-specific, never vendored) asserts that
  the hand-written GitLab fakes under `tests/mcp-gitlab-*.test.sh` answer in the SHAPE and VALUE
  VOCABULARY the LIVE instance actually uses, not merely a shape a fixture's own author once believed
  was right (the #286 defect class: a REST `state` value `'opened'` seeded where the real value is
  `'OPEN'`, which hid three dead tools behind a green suite — #280 §6.2). Self-tests itself offline
  first (`node scripts/contract-check.cjs --self-test-only`, no token, no network) before ever making a
  live call; a self-test failure HALTs before any network attempt. Deliberately read-only: every live
  call discovers and reads an item this project's own tracker already holds, never a created-then-
  cleaned-up throwaway. Covers thirteen contract points (Task #343 added `rest-pagination-headers`,
  comparing the page size `/pipelines`/`/merge-requests` actually return against what was requested and
  the `X-Next-Page` header `gitlab.cjs`'s `restPaginated` now reads as its own end-of-list signal,
  instead of the page-length inference GitLab never promised to honour; Task #338 and its rework round
  added two more — `rest-whoami` (`GET /user`, the identity endpoint `server.cjs`'s own
  thread-authorship narrowing reads) and `rest-note` (`GET .../issues/:iid/notes`, split out of a
  `NOT_COVERED` entry the same Task found was over-broad)) and twelve `NOT_COVERED` fake-file groups,
  plus two files named as carrying no GitLab fake at all (down from three at Task #329 — Task #338
  found `tests/mcp-gitlab-server.test.sh`'s own claim had gone stale since #335 gave it a real fixture)
  — `contract-check.cjs`'s own header and its `--self-test-only` banner are the current count's single
  source now, not this bullet, which is exactly the kind of number this rewrite stopped trying to keep
  in sync by hand, and exactly the kind of number a concurrent Task (#343, then #338, each landing on
  `master` while a different Task's own branch was in flight) would otherwise have gone stale under the
  old model.
  * Live invocation: `node scripts/contract-check.cjs --host <base-url> --project <full-path>`, needing
    `GITLAB_TOKEN` (a PAT with at least `read_api` scope, sent as `PRIVATE-TOKEN`; never on the command
    line — export it inline per `field-notes.md` §6/§7).
  * CI: the `contract-check` job below — stage `publish`, fires on a `vX.Y.Z` tag pipeline and on a
    `chore/release-vX.Y.Z` branch pipeline (this project's own release-branch pattern, §3 above), both
    guarded by the same `$CI_PROJECT_ID == "3"` check `publish-release`/`publish-maven-parent` use (the
    full tree of a tag is mirrored verbatim to the public project, also numbered "3" there but a
    genuinely different project with none of this private tracker's state). Host:
    `PRIVATE_API_V4_URL_OVERRIDE` (`http://gitlab:8929/api/v4` — §9 below) takes priority over
    `CI_API_V4_URL` (container-unreachable — the defect class Task #84 fixed for `publish-release.sh`),
    trailing `/api/v4` stripped to the bare host. Credential: `CONTRACT_CHECK_TOKEN`, a masked+protected
    CI/CD project variable this job REQUIRES but does not itself provision — CI/CD variable management
    needs a project role above Developer (`field-notes.md` §6), which no execution role holds; a
    Maintainer/Owner (the Architect) must provision it. Absent that variable the job fails loudly with
    an actionable message rather than silently skipping (this project's own no-silent-gap doctrine,
    `workflow.md` §6).
* **Known noise — the guard tells it apart from real drift (Task #88).** `core.autocrlf=true` (the Git
  for Windows installer default, unset both locally and globally here) materializes vendored `.claude/`
  files as CRLF after `git checkout/merge/pull`. `sha256sum -c --strict` fails each such file against
  the LF hashes in the manifest; a second pass, scoped to just the failing files, recomputes each with
  CR stripped and sorts it into **line-endings-only** (content identical once CR is stripped — does not
  fail the run) or **genuine drift** (reported, non-zero exit). On a purely CRLF working tree the guard
  therefore exits 0 straight through to its declared `successSignature` — both the source and the
  vendored copy carry this behaviour, as of the `v1.15.1` self-re-vendor.
* **`closing-keyword-guard`'s MR title/description channel is NOT wired — established live, not from
  documentation (the #115 failure mode Task #128 exists to close).** A job's own `CI_JOB_TOKEN` on this
  instance/version CAN read the merge request its pipeline belongs to, but only when sent with a
  `JOB-TOKEN` header; the vendored script's `--host`/`--project`/`--mr-iid` path hardcodes
  `PRIVATE-TOKEN` instead, which gets HTTP 404 for the same token (probed live on pipeline 1286, job
  2888, MR !138). Wiring those three flags would not "scan and find nothing" — it would hard-fail this
  job on every run. **Consequence: the MR title/description channel stays a manual pre-merge check** —
  the Architect (or whoever is about to mark an MR ready) runs the guard by hand with a personal PAT
  (`--host http://localhost:8929 --project kekrop-lab/agent-core/instructions --mr-iid <iid>`,
  `GITLAB_TOKEN` exported inline per `field-notes.md` §6) before un-Drafting — see §5 below, "Merge
  strategy". Wiring a stored PAT as a CI/CD variable to close this gap instead is a separate, heavier
  decision, not made here.
* Proof of work beyond the portable minimum: nothing extra — the MR iid, the pipeline id and its
  status, and the drift-guard output line for any change touching `.claude/`.
* **Pipeline auto-cancel / `interruptible` (Task #300).** `auto_cancel_pending_pipelines` was already
  `enabled` before this Task, yet two superseded pipelines (2866, 2890) ran to completion during #279
  and held runner slots. **Established, not assumed:** GitLab additionally requires every one of a
  still-`running` pipeline's own jobs to be marked `interruptible: true` (default `false`) before it
  actually kills them — `interruptible` was absent from this whole file before this Task, which is the
  actual explanation, not a defect in `auto_cancel_pending_pipelines` itself. **The line is drawn by
  CONSEQUENCE, never by stage name:** a job that only reads and computes is safe to kill mid-run and is
  marked `interruptible: true` (every `verify`-stage job, plus `contract-check` despite its `publish`
  placement, plus `check-tests-wired` in its own `wire-check` stage); a job that performs an external
  write (`publish-release`, `publish-maven-parent`, `sync-instructions` — the last one pushes a result
  branch and opens a bump-MR) is deliberately not, since an aborted mid-write leaves that state
  half-done. **`interruptible: true` measurably has no effect on a `when: manual` job on this GitLab
  version** (established empirically, recorded in `stack/java/ci/qodana.yml`'s own header) — bears on
  `sync-instructions`, whose external-write exclusion above would have been moot either way. **Empirical
  proof, MR !329:** two commits pushed back to back (`8134c41` then `864b196`) started pipelines 2907 and
  2908; 2907 went `running` → `canceling` → `canceled` (duration 4s) with no manual cancellation,
  closing this Task's own reproduction of the #279 defect. A live read of this project's own settings
  page and exact GitLab version was not obtainable by an execution role (no MCP tool covers it, and the
  fence denies every raw `glab`/`curl` call at this host by design) — `auto_cancel_pending_pipelines:
  enabled` and `self-hosted GitLab CE 19.2.0` (from `stack/java/ci/qodana.yml`'s own header) are carried
  forward as already-established fact, not independently re-verified here.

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

Task numbers and the one-line "why", for a reader's orientation. Nothing here is compared to
`.gitlab-ci.yml` by anything — a stale note here breaks no check and blocks no pipeline, which is
exactly why the facts live in their own checked block above instead of here.

* `publish-release` — publishes agent-core's own release snapshot + tag to the public mirror
  (`scripts/publish-release.sh`); Task #84 fixed its `CI_API_V4_URL` container-unreachable defect.
* `publish-maven-parent` (Task #107) — publishes `pom.xml`, this repo's parent-POM artifact, to this
  project's own Maven Package Registry; artifact version equals the tag version; auth via
  `CI_JOB_TOKEN` (`scripts/ci-maven-settings.xml`); `CI_API_V4_URL` overridden per the same
  container-unreachable defect class Task #84 fixed for `publish-release.sh` (rework r1, MR !117).
* `contract-check` — see the "Expensive leg" bullet above; this entry exists so the job appears in
  the facts block like every other.
* `closing-keyword-guard` — see the dedicated bullet above (MR title/description channel not wired).
* `closing-keyword-guard-test` (#201) — oracle for `tooling/closing-keyword-guard.sh`.
* `hook-tokenizers-test` (#205, extended #259/#273/#276) — oracle for `tooling/hooks/shell-tokenize.cjs`
  and the five hooks that consume it (`glab-identity.cjs`, `bash-host-guard.cjs`, `gitlab-fence.cjs`,
  `gitlab-secrets-file-fence.cjs`, `commit-message-guard.cjs`); needs `git` since #259 rework r1
  (`gitlab-fence.cjs` reads `.mcp.json` from `git show HEAD:...`, and this oracle builds throwaway
  scratch git repositories to exercise that path).
* `worktree-isolation-guard-test` (#356) — oracle for `tooling/hooks/worktree-isolation-guard.cjs`, the
  new PreToolUse hook that denies a dispatched execution role's own `checkout`/`switch`/`stash`/`reset`/
  `branch -f` against the shared main checkout; needs `git` (builds a real scratch repository plus a
  genuine linked worktree).
* `sync-instructions-layers-test` (#214) — oracle for `discover_layers()` in
  `tooling/sync-instructions.sh` (the new-layer detector); bash shebang (sources a function using
  bash-only syntax), needs `git` for its own real-repository case.
* `shipped-commands-vs-hooks-test` (#315) — oracle for the seam between shipped command files
  (`core/commands/*.md`, `tooling/commands/*.md`) and the PreToolUse hooks `bootstrap.sh` wires
  alongside them; every fenced bash block in every shipped command file must pass every wired hook.
  This job had NO §4 entry at all until #331 found the gap by reconciling against `.gitlab-ci.yml`.
* `mine-severity-test` (#220, matcher #219 on the scale from #218) — oracle for
  `tooling/mine-severity.cjs`.
* `milestone-reconcile-outcome-test` (#347) — oracle for
  `tooling/milestone-reconcile-outcome.cjs` (the "milestoned but not merged" four-rule decision
  `tooling/milestone-reconcile.sh` applies at `core/workflow.md` §12 step 8 — a Task can close with a
  real decision instead of a diff, the concrete case being #339).
* `check-status-transitions-test` (#240, checker #233) — oracle for
  `tooling/check-status-transitions.cjs` (reads a Task's `resource_label_events` against
  `core/workflow.md` §3's own transitions table).
* `mine-dispatch-tokens-test` (#246) — oracle for `tooling/mine-dispatch-tokens.cjs` (the per-dispatch
  token-split miner), against committed synthetic fixture transcripts, never real session data.
* `backfill-dispatch-tokens-test` (#247) — oracle for `tooling/backfill-dispatch-tokens.cjs`, offline
  mode only (`--reports-file`/`--write-out`, never `--host`/`--project`).
* `mcp-gitlab-test` (#250, family #248) — ONE shared job for every `tests/mcp-gitlab-*.test.sh` file
  (the sole glob in this file, by design: a later Task in the family adds only its own test file, never
  touches this job). Needs `git` since #272 (`tests/mcp-gitlab-client.test.sh` builds a scratch
  worktree for `resolveMainWorktreeRoot()`).
* `git-credential-agent-test` (#264) — oracle for `tooling/git-credential-agent.sh` (the read-only git
  credential helper, `field-notes.md` §7); its end-to-end case speaks git's smart-HTTP protocol
  directly (`tests/fixtures/git-credential-agent/smart-http-bridge.cjs`), since this image's `git`
  package ships no `git http-backend`.
* `merge-gate-legs-test` (#244) — oracle for the pure classification logic of
  `tooling/merge-gate-legs.sh` (the read-only merge-gate-leg reporter added by #235).
* `bootstrap-target-resolution-test` (#275, extended #301/#303) — oracle for `bootstrap.sh`'s
  `--target` canonicalization and the ARMED / NOT-wired / ARMING-CHECK-FAILED / DISARMED distinction;
  extracts the real shell/Node snippets by anchor-line range rather than a hand-copied lookalike.
* `bootstrap-mcp-json-test` (#290) — oracle for `bootstrap.sh`'s `.mcp.json` generation/merge step;
  regression-locks a `deepEqual()`-vs-`JSON.stringify()` fix (a hand-formatted `.mcp.json` must survive
  a no-op re-run byte-identical rather than being silently reformatted and reported "updated").
* `backfill-report-mined-fields-transport-test` (#321 rework r3; the oracle itself is rework r2) —
  oracle for `transportFor()`/`apiRequest()` in `scripts/backfill-report-mined-fields.cjs`, against a
  real throwaway `http.createServer()`. Exists as its own Task round because rework r2 landed the file
  wired into no job at all — pipeline 3062 went green without it ever running; `check-tests-wired`
  below now catches exactly that gap mechanically.
* `check-tests-wired` (#328, replaced #333) — the execution-evidence collector: every
  `tests/*.test.sh` sources `tests/lib/mark-ran.sh` at its own top; every job that runs one publishes
  `tests/.markers/` as a `when: always` artifact; this job (its own `wire-check` stage, strictly after
  `verify`) does a plain set comparison, never text inference — see `scripts/check-tests-wired.cjs`'s
  own header for the three abandoned inference-based models (shell scanning, then a declared manifest,
  then a cross-checked manifest) it replaced rather than patching a fourth time.
* `check-tests-wired-test` (#328, rewritten for the execution-evidence model by #333) — oracle for
  `scripts/check-tests-wired.cjs`.
* `check-contract-coverage` (#329, extended #338) — mechanical check that every REST-GET-reading path
  under `tooling/mcp-gitlab/` is named in `scripts/contract-check.cjs`'s own source text (or excluded
  with a reason); closes the exact "two lists, neither examined" gap `tools/pipeline-jobs.cjs` (#326)
  fell through. #338 added the per-zone `BREAKDOWN:` line (assertion-backed / contract-point-backed /
  explicitly-excluded / prose-backed) so a file "named there" no longer implies uniform confidence.
* `check-contract-coverage-test` (#329, extended rework r1, #338) — oracle for
  `scripts/check-contract-coverage.cjs`; #338 added the `breakdown-by-zone` case.
* `check-ci-params-drift` (#340) — the mechanical check behind this whole section's own format: reads
  the `ci-job-facts` block above and compares it, field by field, to the real `.gitlab-ci.yml`. See
  `scripts/check-ci-params-drift.cjs`'s own header for the full model and its own predecessor's
  history (#331, MR !372).
* `check-ci-params-drift-test` (#340) — oracle for `scripts/check-ci-params-drift.cjs`; includes the
  four historical bypass-class immunity cases the intro paragraph above refers to.
* `instructions-drift` (`bootstrap.sh`-managed block) — runs the vendored drift guard; see the "Known
  noise" bullet above for the autocrlf handling its declared signature covers.
* `sync-instructions` (`bootstrap.sh`-managed block, `when: manual`) — the sync button: clones
  agent-core at a resolved tag and runs that clone's `tooling/apply.sh`, then pushes a result branch
  and opens a bump-MR; needs the masked group-level `AGENT_CORE_SYNC_TOKEN` CI/CD variable
  (`api` + `write_repository`) — see `.claude/tooling/sync-instructions.sh` for the full contract.

## 5. Merge strategy (`workflow.md` §6)

* Merge method: **merge commit** (`merge_method: merge`; squash off by default).
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch itself on merge, so
  never also run `git push origin --delete` (it fails); only the local branch needs manual cleanup
  (`docs/gitlab-field-lessons.md`, "Merging & closing").
* Platform-enforced legs of the merge gate (`workflow.md` §6), as read from project `3` on
  2026-08-14 (re-checked at the `v1.22.0` cut on 2026-08-17, the `v1.23.0` and `v1.24.0`
  cuts on 2026-08-18, the `v1.25.0` cut on 2026-08-19, the `v1.26.0` cut on 2026-08-20, the `v1.27.0`
  cut on 2026-08-20, the `v2.0.0` cut on 2026-08-23, and the `v2.0.4` cut on 2026-08-29 per `workflow.md` §12 step 2 — all three
  live-setting values below unchanged since 2026-08-04, and the `v2.0.4` re-check was the first
  performed through `project_settings_get` (#353) rather than carried forward unverified; the fourth entry, added by Task #194, is a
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

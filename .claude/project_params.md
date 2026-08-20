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
* `tooling/milestone-reconcile.sh` (`workflow.md` §12, step 8): `--task-branch-regex` needs no override
  here (the vendored default already matches the task branch pattern above), but
  `--exclude-branch-regex` does — this project has **two** non-task branch patterns (the release branch
  above and the self-re-vendor branch), while the vendored default only excludes the first. Pass
  `--exclude-branch-regex '^chore/(release|agent-core)-v[0-9]+\.[0-9]+\.[0-9]+$'` so a real run against
  this project's own history does not report every self-re-vendor MR as unattributable.
* Concurrency model: **parallel dispatches, each isolated in its own git worktree.** A role that is not
  worktree-isolated is serialized instead — one repo-writing session at a time in the shared working
  copy. Every worktree shares this repository's single `.git/config`, so `field-notes.md` §7's traps
  apply in full under either mode: never `git config user.*`, never `git remote set-url`; identity and
  push credential go inline, per invocation.
* Parallelism cap (`workflow.md` §11, "the number of sub-sessions in flight at once"): **3**.
* A worktree is a fresh checkout and therefore carries none of this repository's git-ignored files:
  copy `.claude/secrets/` and `.claude/agent_config.md` into it **before** dispatching a role there, or
  the role fail-stops on a missing PAT (`field-notes.md` §7).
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
* Expensive leg — **none.** There is no static-analysis / IDE-inspection pass, because there is no code
  to analyse.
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
  for `tooling/hooks/shell-tokenize.cjs` (the shared here-doc-aware tokenizer added by Task #204) and
  the two hooks that consume it, from the working tree rather than a vendored copy; the only `verify`
  job needing Node — `apk add --no-cache nodejs` on the same `alpine:3.20` base the other jobs already
  use, `git` deliberately not installed since this oracle makes no scratch git repository of its own;
  clean-success signature: `OK: all hook-tokenizers.test.sh table-driven cases passed (glab-identity.cjs
  + bash-host-guard.cjs, shared shell-tokenize.cjs, host platform: <platform>)`, where `<platform>` is
  Node's own `process.platform` on the runner, e.g. `linux` on the GitLab CE shared/local runner),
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
  own; clean-success signature: `OK: all mine-severity.cjs table-driven cases passed`) and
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
  (no --host/--project/--mr-iid given)` — the qualifier is the script's own, unedited output; the job
  adds nothing on top of it. A hit prints one `FOUND: commit <sha> carries a closing-keyword reference:`
  block per offending commit and exits non-zero.
* Proof of work beyond the portable minimum: nothing extra — the MR iid, the pipeline id and its
  status, and the drift-guard output line for any change touching `.claude/`.

## 5. Merge strategy (`workflow.md` §6)

* Merge method: **merge commit** (`merge_method: merge`; squash off by default).
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch itself on merge, so
  never also run `git push origin --delete` (it fails); only the local branch needs manual cleanup
  (`field-notes.md` §5).
* Platform-enforced legs of the merge gate (`workflow.md` §6), as read from project `3` on
  2026-08-14 (re-checked at the `v1.22.0` cut on 2026-08-17, the `v1.23.0` and `v1.24.0`
  cuts on 2026-08-18, the `v1.25.0` cut on 2026-08-19, the `v1.26.0` cut on 2026-08-20, and the `v1.27.0`
  cut on 2026-08-20 per `workflow.md` §12 step 2 — all three
  live-setting values below unchanged since 2026-08-04; the fourth entry, added by Task #194, is a
  structural fact about GitLab CE rather than a live toggle, so there is nothing on it to re-read at
  that step):
  * all discussion threads resolved before merge (`only_allow_merge_if_all_discussions_are_resolved`):
    **enforced** — on since 2026-08-04. The "zero unresolved threads" leg is blocked by GitLab itself,
    and — only because this setting is on — the MR's `blocking_discussions_resolved` is truthful here
    rather than unconditionally `true` (`field-notes.md` §5).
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

**None** beyond the four `bootstrap.sh` wires (`session-hygiene.cjs`, `glab-identity.cjs`,
`architect-default.txt`, `version-check.cjs`), all four present in `.claude/settings.json`. This
project's default interactive role is **Architect**, which is what `architect-default.txt` announces.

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
* **Release-branch hardening — protected tags (`workflow.md` §12):** a protected-tag rule for pattern
  `v*` exists on project `3` with `create_access_levels` = access level 30 ("Developers + Maintainers").
  Tag creation is **not** restricted to the Architect — every execution identity (all Developer per §7)
  clears the bar and could create a release tag on its own. Recorded at the v1.26.0 cut, 2026-08-20.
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
  * **major** — a break in the vendoring mechanism itself: an incompatible change to `bootstrap.sh`'s
    invocation contract, to the `.claude/instructions.yml` manifest format, or to a vendored destination
    path, such that an existing consumer's re-vendor fails outright. None has been cut so far.
  * **minor** — new or reshaped instruction content that a consumer picks up by re-vendoring: a new
    vendored file or layer, new role behavior, a new project-side stub the consumer must fill in. This
    is the normal bump (v1.1.0, v1.3.0, v1.4.0, v1.5.0, v1.6.0 were all of this shape).
  * **patch** — wording, comments and doc actualization only; no change to the vendored file set and no
    change to behavior a consumer depends on (v1.3.1, v1.3.2, v1.5.1).

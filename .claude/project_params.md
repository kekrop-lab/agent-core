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

<!-- id: tracker-coordinates -->
## 1. Tracker & repository coordinates (`workflow.md#purpose-and-scope`, `workflow.md#status-lifecycle`)

| Parameter | Value |
|---|---|
| GitLab host (base URL, no trailing `/api`) | `http://localhost:8929` |
| Project full path | `kekrop-lab/agent-core/instructions` |
| Numeric project id | `3` |
| Default branch | `master` |

The public mirror this repository publishes itself to (`https://gitlab.com/kekrop-lab/agent-core/instructions.git`)
is a publication target, not a tracker: no Issue, Task or MR ever lives there.

<!-- id: label-vocabulary -->
## 2. Label vocabulary (`workflow.md#work-item-taxonomy`, `workflow.md#status-lifecycle`)

Not recorded here: the label list is GitLab's own (the project's Labels page), and `labels_ensure` creates
the mandatory set from code. This project's `repo::` marker is declared in `.mcp.json` /
`.claude/mcp-gitlab-config.json`; the history cost of deleting a label is
`docs/process/project-params.md` (PROC-PARAMS-1).

<!-- id: branching-and-concurrency -->
## 3. Branching & concurrency (`workflow.md#branch-per-task`)

* Task branch pattern: `task/<iid>-<slug>` (e.g. `task/22-tooling-lab-leaks`).
* Release branch pattern: `chore/release-v<X.Y.Z>`; the self-re-vendor follow-up uses
  `chore/agent-core-v<X.Y.Z>` (#release-and-versioning below) — both are shipped defaults in `policy.cjs`'s
  `validateBranchName` (the third, `DEFAULT_REVENDOR_BRANCH_PATTERN`, fixed at #312 after briefly
  disagreeing with `tooling/apply.sh`'s own hardcoded output). This project declares no
  `naming["extra-branches"]` — the three shipped defaults are the whole set.
* `tooling/milestone-reconcile.sh` (`workflow.md#release-and-versioning` step 8): `--task-branch-regex` needs no override
  (the vendored default matches the task pattern above). `--exclude-branch-regex` DOES need one — this
  project has two non-task branch patterns, not the vendored default's one:
  `--exclude-branch-regex '^chore/(release|agent-core)-v[0-9]+\.[0-9]+\.[0-9]+$'`. `--release-branch`
  (Task #225) needs no override (its default, `chore/release-<milestone>`, already matches).
* Isolation (`workflow.md#orchestrated-dispatch`): every dispatch, solo or concurrent, gets its own git worktree. Cost is
  zero here: no build, markdown and shell only, so a fresh worktree per dispatch loses nothing.
* Concurrency model: dispatches may also run in parallel, up to the cap below — every dispatch, parallel
  or solo, is isolated in its own worktree, so no dispatch is ever
  serialized purely for lack of isolation. Every worktree shares this repository's single
  `.git/config`, so `field-notes.md#git-identity-and-workdir-isolation`'s identity/credential rules apply regardless.
* Parallelism cap (`workflow.md#orchestrated-dispatch`): **3**.
* This repository ships its own root `.worktreeinclude` (verified empirically),
  listing `.claude/agent_config.md`: the harness copies it into every worktree it creates
  automatically, no dispatch-time step needed. Add an entry there, never a manual copy, should another
  git-ignored file ever need the same treatment.
* **`.claude/secrets/` is deliberately NOT copied into a worktree (#272).** A role resolves its own PAT
  itself instead: the MCP server's `readPatFileInternal()` falls back to the MAIN worktree's
  `.claude/secrets/gitlab/<role>.pat` via `git rev-parse --path-format=absolute --git-common-dir` (the same
  path from either the main checkout or a linked worktree). The push side resolves nothing: a push goes to
  the role remote, and the absolute secrets path was written once per clone into the shared `.git/config` by
  `tooling/provision-push-remotes.sh` (TOOL-CRED-5, `field-notes.md#git-identity-and-workdir-isolation`).
  Verified empirically, including a five-case table-driven oracle
  (`tests/mcp-gitlab-client.test.sh`, #quality-gate-commands below, added in MR !300's own rework round).
* Shared state outside the worktree: **none** — no database, fixed port, build cache, licence server or
  cloud tenant to contend over; the only gate is the local drift-guard script (#quality-gate-commands below).

<!-- id: quality-gate-commands -->
## 4. Quality gate commands (`workflow.md#commit-discipline`)

The *shape* of this project's gate deviates from the methodology — see `workflow_overrides.md#commit-discipline-override`.

**Format (since Task #340): every CI-job fact is a DECLARED FIELD in the CI job registry `scripts/registry/ci-job-facts.json`
(`docs/ci/registry.md`), never a claim made in prose.** `scripts/check-ci-params-drift.cjs` parses that registry ONLY and compares
it, field by field, to what `.gitlab-ci.yml` actually says — no other text in this file, including this
paragraph, is ever read by that checker. Full model: `scripts/check-ci-params-drift.cjs`'s own header.
Why this format was adopted: `docs/process/project-params.md` (PROC-PARAMS-2).

* **Cheap leg — `scripts/cheap-gate.sh`**, run from the repo root before every commit:
  `sh scripts/cheap-gate.sh`. One line per check, in order: the drift guard (the SOURCE copy,
  `tooling/instructions-drift.sh`; agent-core's own `.claude/` is pinned to the last tag between
  releases), `check-task-numbers`, `check-ci-params-drift`, `check-script-api-facts-drift`,
  `check-mcp-coverage-matrix-drift`, `check-core-budget`, `check-references`, `check-contract-coverage`, `check-ci-proven-tests`, `docs-facts-check` (`node .claude/stack/docs/tooling/docs-facts.cjs check`: fact size limits, staleness, `req` coverage). It runs all of them even after a failure and
  exits non-zero if any failed; no test suites (they stay in the MR pipeline). Clean-success signature
  (last line): `cheap-gate: OK (10/10 checks passed)`; a failure ends `cheap-gate: FAILED (...)` naming the
  failed checks. About 6 s locally (Windows, median of 3, measured #1070), no runner time. CI: the `instructions-drift`
  job runs the vendored copy on every MR pipeline (see `scripts/registry/ci-job-facts.json` for its exact
  image/script/rules/`successSignature`) and counts toward the merge gate's "green MR pipeline" leg
  (`workflow.md#merge-gate`).
* **Known interim breakage: `/sync-instructions` is genuinely blocked in THIS repository right now, by
  this repository's own `script-allowlist-guard.cjs` hook (Task #438), until the next re-vendor.** That
  hook denies any agent-session invocation of a `tooling/`/`.claude/tooling/` script carrying no
  `Classified` marker (Task #445's format) — `.claude/tooling/sync-instructions.sh`,
  `.claude/tooling/instructions-drift.sh` and `.claude/tooling/closing-keyword-guard.sh` all currently
  carry none, because agent-core's own vendored `.claude/tooling/` copy is still pinned to v2.0.11,
  which predates #445's marker rollout — even though the SOURCE copies under `tooling/` already carry
  theirs (dogfooded via `AGENTS.md#global-directives`'s "hooks run from source" rule). The guard's own deny
  message is deliberately honest about this rather than suggesting a hand-edit of the vendored file
  (which `vendored-file-write-fence.cjs`/the drift guard above would themselves refuse): it names the
  file as a vendored copy and points at the next deliberate re-vendor. **Workaround in THIS repository
  specifically** (not available to an ordinary consumer, which has no root-level `tooling/` of its own):
  run the SOURCE copy directly, e.g. `bash tooling/sync-instructions.sh` instead of
  `bash .claude/tooling/sync-instructions.sh` — or perform the re-vendor itself
  (`bash bootstrap.sh --target . --layers core,tooling --tag vX.Y.Z --source-url
  https://gitlab.com/kekrop-lab/agent-core/instructions.git`, `AGENTS.md#global-directives`), which brings the
  marker into `.claude/tooling/` along with everything else the tag ships and clears this interim state
  for good.
* **Expensive leg — the contract check (Task #289).** Not a static-analysis pass (there still is none) —
  the same cadence: slow, needs live state, not run per-MR. `scripts/contract-check.cjs`
  (project-specific, never vendored) asserts that the hand-written GitLab fakes under
  `tests/mcp-gitlab-*.test.sh` answer in the SHAPE and VALUE VOCABULARY the live instance actually uses,
  not merely what a fixture's own author once believed (the #286 defect class: a REST `state` value
  `'opened'` seeded where the real value is `'OPEN'`, which hid three dead tools behind a green suite —
  #280 §6.2). Self-tests offline <!-- check-references: allow -->
  first (`--self-test-only`, no token/network) and HALTs before any live call on failure; deliberately
  read-only (discovers/reads existing tracker items only). Current coverage — thirteen contract points,
  twelve `NOT_COVERED` fake-file groups, two files carrying no fake at all — is the script's own
  header/`--self-test-only` banner's count now, not this bullet (a number that went stale under
  concurrent Tasks #343/#338 is exactly what this rewrite stopped tracking by hand).
  * Live invocation: `node scripts/contract-check.cjs --host <base-url> --project <full-path>`, needing
    `GITLAB_TOKEN` (a PAT, `read_api` scope, sent as `PRIVATE-TOKEN`, exported inline per
    `field-notes.md#token-and-identity-discipline` / `field-notes.md#git-identity-and-workdir-isolation`).
  * CI: the `contract-check` job (stage `publish`), fires on a `vX.Y.Z` tag or `chore/release-vX.Y.Z`
    branch pipeline, guarded by `$CI_PROJECT_ID == "3"`. Host: `PRIVATE_API_V4_URL_OVERRIDE`
    (`http://gitlab:8929/api/v4` — #release-and-versioning below) over `CI_API_V4_URL` (container-unreachable, Task #84's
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
  `GITLAB_TOKEN` exported inline) before un-Drafting (#merge-strategy below). A stored-PAT CI/CD variable to close
  this gap is a separate, heavier decision, not made here.
* Proof of work beyond the portable minimum: nothing extra — MR iid, pipeline id/status, and the
  drift-guard output line for any `.claude/`-touching change.
* **Pipeline auto-cancel / `interruptible` (Task #300).** `auto_cancel_pending_pipelines` was already
  `enabled` — GitLab additionally requires every job of a still-`running` pipeline to be `interruptible:
  true` (default `false`, absent from this file before this Task) before it actually cancels them (why
  this was worth adding: `docs/process/project-params.md` (PROC-PARAMS-3)).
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

### CI job facts and the script → GitLab-API declaration

Moved verbatim to `scripts/registry/ci-job-facts.json` (the CI job registry, checked by `scripts/check-ci-params-drift.cjs`)
and `scripts/registry/script-api-facts.json` (the script-api registry, rule TOOL-SAPI-1, checked by
`scripts/check-script-api-facts-drift.cjs`). A new CI job or API-reaching script is declared there, not here.

<!-- id: merge-strategy -->
## 5. Merge strategy (`workflow.md#merge-gate`)

* Merge method: **merge commit** (`merge_method: merge`; squash off by default).
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch on merge; never run
  `git push origin --delete` (fails); only the local branch needs manual cleanup.
* Platform-enforced legs (`workflow.md#merge-gate`), as read from project `3` on 2026-08-14, re-checked at every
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
  * Default-branch-tip leg (Task #194, since Task #693): **enforced by `mr_merge`** (rule
    `branch-currency`) — plain GitLab CE has no merged-results pipelines/merge trains, so the tool itself
    refuses, via the repository branches/compare API, a source branch that does not contain the target
    branch's current tip (naming both SHAs; the fix is to merge `master` into the branch, wait for the new
    pipeline and call `mr_merge` again). No longer checked by hand.
* Re-checked against live project settings at the release checklist's actualization step (`workflow.md#release-and-versioning`
  step 2) — a Maintainer can flip either toggle at any time. The fourth (default-branch-tip) entry
  needs no re-check: it is enforced by `mr_merge` itself, whatever the host offers.

**Format (since Task #523): the values a human re-check above is expected to find are ALSO a DECLARED
FIELD block below, never only prose** — the exact trap the paragraph above just documented (a re-check
that stopped being appended, three cuts running with no record at all) is what a human-only discipline
always eventually produces. `scripts/check-merge-gate-legs.cjs` parses the fenced block below ONLY,
never the surrounding prose, and compares it, field by field, to what the live GitLab host actually
answers — the same FIELDS-NEVER-PROSE discipline the `scripts/registry/ci-job-facts.json` registry already established, and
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
  `$CI_PROJECT_ID == "3"` guard as `contract-check`, `scripts/registry/ci-job-facts.json`) runs
  `node scripts/check-merge-gate-legs.cjs --host <host> --project kekrop-lab/agent-core/instructions`
  against the live host on every `vX.Y.Z` tag / release-branch pipeline, reusing `CONTRACT_CHECK_TOKEN`
  (#release-and-versioning below) — no new CI/CD variable was provisioned; the two GET calls this script makes are read-only
  and `CONTRACT_CHECK_TOKEN` already carries `read_api`.
* **Credential coverage was MEASURED, not assumed, this Task (#523) — field-notes.md#token-and-identity-discipline.** From a
  `kekrop-coder` MCP session (Developer/30, strictly ABOVE `CONTRACT_CHECK_TOKEN`'s own Reporter role):
  `protected_branches_list` (`GET projects/3/protected_branches`) succeeded; `protected_tags_list`
  (`GET projects/3/protected_tags`) returned a bare `403 Forbidden` at that SAME Developer level. Since
  Reporter sits below Developer, this project's own `CONTRACT_CHECK_TOKEN` is expected to hit the
  identical floor on the `protectedTags` leg above — the checker still attempts that call on every run
  (never a hardcoded skip) and names it `NOT_COVERED:` in its own output when it 403s, rather than
  silently dropping it or treating it as a divergence; the `merge_method`/`squash_option`/... leg (plain
  `GET /projects/:id`) carries no such measured floor, but the checker applies the identical
  measure-don't-assume treatment to it too. This script was not run live from this Coder session (no
  session-reachable path to `CONTRACT_CHECK_TOKEN` itself — Architect-only, `field-notes.md#token-and-identity-discipline`, the
  identical "not session-reachable" fact #release-and-versioning below already records for `contract-check.cjs`'s own
  credential); its first live proof of work is the `check-merge-gate-legs` job's own first tag/
  release-branch pipeline run.

<!-- id: document-set-of-record -->
## 6. Document set of record (`workflow.md#durable-documentation`)

* `README.md` — design of record: problem/adoption case, install steps, contribution rule, version-facing
  sections — owner: Architect.
* `docs/vendoring/*.md` — the layer seam, `bootstrap.sh` flag reference/mechanics, the `tooling` layer's
  mechanics, as facts (`VEN-*`) — owner: Architect.
* `docs/tooling/` (#783) — facts `TOOL-*` for hooks, scripts and tooling internals, including the
  maintainer-grade `bootstrap.sh` mechanics (TOOL-VEND-*: VENDORED-header syntax,
  executable-bit/index-staging, prune internals) — owner: Tech-Writer.
* `docs/mcp/` (facts `MCP-*`, #779) — operational facts for `tooling/mcp-gitlab/`: `.mcp.json`
  registration, session-fixed role resolution, PAT resolution/worktree copy, tool allowlisting,
  lifetime/recovery, the fence, diagnostics, coverage — owner: **Coder** (documents a Coder-touchable
  root, not this project's own governance).
* `.claude/AGENTS.md` — Parts 1-2, the always-loaded contract — owner: Architect.
* `.claude/workflow.md` + `.claude/workflow_overrides.md` + this file — the workflow contract — owner:
  Architect; the vendored part changes only by re-vendoring.
* `.claude/module-lifecycle_overrides.md` — owner: Architect; the one-line "no modules" answer (the
  opt-in `stack/modules` layer is not selected here, nothing imports this file).
* No `docs/architecture.md`/`docs/framework-flow.md`: no application architecture to document. <!-- check-references: allow -->
* `core/**`, `stack/**`, `bootstrap.sh`, `tooling/**` change only via a task-routed MR;
  `core/skills/**`, `core/agents/**` and `stack/**` prose is the Tech-Writer's usual surface.

<!-- id: agent-identities -->
## 7. Agent identities (`workflow.md#agent-identities`)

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
  the portable loaders cover only the six execution roles (no `.claude/agents/architect.md`). <!-- check-references: allow -->
* Project role: `kekrop-architect` is **Owner (50)**; `kekrop-devops` is **Maintainer (40)** (project CI/CD
  administration: lists and sets project variables, never reads a value; raised by the user on 2026-10-24);
  every other execution role is **Developer (30)**.
* **Default-branch push rule (precondition for the DevOps Maintainer):** `master` allows push to **No one**
  (merge: Maintainers), so a Maintainer token used outside the MCP server cannot push to it directly.
* Token scopes: `api` + `write_repository`; one token per PAT file, trailing newline, nothing else.
* **Token rotation: none** — the GitLab instance is local-only (the user's own docker); only *committed*
  secrets matter here, an honest recorded state, not an aspiration.
* **Shared `glab` config carries no token for this host** (`$HOME/AppData/Local/glab-cli/config.yml`
  omits `token:` under `hosts: localhost:8929:`) — so a forgotten inline `GITLAB_TOKEN` fails loudly
  (401) instead of silently falling through to the Architect's identity. Machine state, not repository
  state — not inherited by a fresh clone or a vendoring consumer (the portable half of the protection is
  the `PreToolUse` hook of Task #90); removal is a one-time human action.
* `.claude/secrets/` is git-ignored — verified, must stay that way before any `git add .claude`.

<!-- id: project-hooks -->
## 8. Project-specific hooks (`workflow.md#hooks-and-session-hygiene`)

**None beyond `bootstrap.sh`'s own wires.** `bootstrap.sh` wires the hook entries below, among others (the number is not restated here: `bootstrap.sh`'s own `upsert` calls are the single source of the count) —
`session-hygiene.cjs`, `glab-identity.cjs`, `bash-host-guard.cjs`, `commit-message-guard.cjs` (#276),
`commit-identity-guard.cjs` (#376), `gitlab-fence.cjs` (#259), `gitlab-secrets-file-fence.cjs` (#273),
`version-check.cjs`, `parked-tasks.cjs` (#694 — lists parked Tasks on `startup` and `clear`, read-only through the Architect MCP client, fails open) — plus the top-level `subagentStatusLine` key
(`subagent-status-line.cjs`). (See `tooling/hooks/` and `.claude/settings.json` for the authoritative,
currently-accurate list and count.) This project's default interactive role is **Architect**, delivered as the output style `architect` (`.claude/output-styles/architect.md`, selected by `"outputStyle"`). Until this repository's own re-vendor lands that file, a stand-in SessionStart hook in `.claude/settings.json` prints the source `core/output-styles/architect.md`; the re-vendor's `bootstrap.sh` run removes the stand-in and sets the key.

Decision record — why a `PreToolUse` hook rather than an MCP tool or an agent-def step, the
commit-message-guard mechanics, the fence's arm-only-where-adopted rule, and the MCP server
pre-approval mechanism — moved to `docs/process/project-params.md` (PROC-PARAMS-7 to PROC-PARAMS-14; pre-approval also MCP-REG-11 to MCP-REG-14;
the rules-not-rationale split: PROC-AUTH-1).

<!-- id: release-and-versioning -->
## 9. Release & versioning (`workflow.md#release-and-versioning`)

* Version single-source: **none — the annotated git tag `vX.Y.Z` on `master` IS the release**; no
  build-file version.
* The only version string actualized by hand: the `TAG=` line of the vendoring example in `README.md`
  step 1 (not quoted here — a copy would go stale the moment the next tag is cut). The
  `agent-core@<tag>` mention in `.gitlab-ci.yml`'s managed block is regenerated by `bootstrap.sh`, never
  hand-edited.
* **This project's answer to the vendored slot is that `TAG=` line — no other file states the current
  version in prose.** The rule making it the only permitted line (and every exemption from it, e.g. a
  machine-written `VENDORED` header or `stack/java/maven-parent.md`'s `<parent>` placeholder) is
  `workflow.md#durable-documentation` (Task #157), reaching this repo's own vendored copy only at the next self-re-vendor
  (the normal one-tag lag). The `TAG=` line itself is exempt from its own prohibition because it is the
  actively-maintained source, not a copy (Task #119, #155).
* Release-verification recipe at the target version: **none as a standing recipe — nothing to build.** This
  repository's own release gates (`assemble-cores`: the assembled role cores must match a fresh assembly of
  `core/skills/<role>/SKILL.md` plus `scripts/agent-heads/`; the
  `revendor-rehearsal` and local `contract-check` preconditions) are steps of the `releasePlan` block of
  `.claude/mcp-gitlab-config.json`, with their commands and reasons there — the `release_plan` tool names
  each when it is next (`workflow_overrides.md#release-override` keeps the why).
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
  * `CONTRACT_CHECK_TOKEN` — masked+protected, `read_api` PAT, used by `contract-check.cjs` (#quality-gate-commands, Task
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
    alternative weighed: `docs/process/project-params.md` (PROC-PARAMS-15).
* **Per-script credential mapping (Task #436, closing out Issue #433's own audit) — the credential a
  script authenticates with, not a hook reading its command line, is what actually stops a session from
  running a CI-only script.** For every script `.gitlab-ci.yml` (via `scripts/registry/ci-job-facts.json`)
  actually invokes and that touches GitLab or a remote registry, in order of the
  `Classified` bucket each carries (TOOL-CTX-1, TOOL-CTX-4):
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
  * `scripts/check-merge-gate-legs.cjs` (#merge-strategy, Task #523) — `CONTRACT_CHECK_TOKEN` (above, shared with
    `contract-check.cjs`; no new variable provisioned). **Not session-reachable — no PAT-file fallback.**
    Confirmed the identical way: the offline self-test still runs (13 cases, no network), then
    `ERROR: GITLAB_TOKEN is not set (required for a live run; pass --self-test-only to skip live
    checks).`, exit 1, with `--host`/`--project` given and `GITLAB_TOKEN` unset.
  * `tooling/closing-keyword-guard.sh` (`hybrid`) — the CI job (`closing-keyword-guard`, #quality-gate-commands) passes
    `--commit-channel-only` and reaches no credential at all; the MR title/description channel it
    deliberately does NOT scan in CI (#quality-gate-commands's own "not wired" note) is a separate invocation shape, the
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
    "no role is instructed to run it" (its own bucket criterion, TOOL-CTX-4),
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
    with the reason recorded here and in TOOL-CTX-17, not removed).
* **Release-branch push authority** (`workflow.md#release-and-versioning` steps 2/9, dispatched to Tech-Writer): the
  `chore/release-v*` protected-branch rule above sits above every execution identity (all Developer).
  **The Architect performs the push; a dispatched role commits its work and returns** (Task #320) — the
  Architect's Owner (50) clears the Maintainer (40) bar. Why the alternative (lowering
  `push_access_level` to Developer) was rejected instead: `docs/process/project-params.md` (PROC-PARAMS-16).
* **Protected tags:** pattern `v*`, `create_access_levels` = access level `30` (Developers +
  Maintainers) — tag creation is **not** restricted to the Architect; every execution identity clears
  the bar. Recorded at the `v1.26.0` cut (2026-08-20), re-read unchanged at `v2.0.0` (2026-08-23).
* Extra step this project owns after the tag: re-vendor its own `.claude/` from the **public** mirror at
  that tag — the `revendor` step of the `releasePlan` config (`workflow_overrides.md#release-override` keeps the why).
* Adoption notes channel: `adoption/` at the repository root, outside every vendored layer's own tree
  (facts `VEN-SEAM-12` and `VEN-SEAM-13`).
* **Milestones** — one per release. Backfilled `v1.1.0`-`v1.9.0` (closed, Task #76, 2026-08-07); the
  release checklist creates/sweeps/closes the next one at the next tag cut (lands only after the next
  re-vendor, `workflow_overrides.md#release-override`); a best-guess next version MAY be created ahead of the cut for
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

## 10. MCP GitLab server diagnostics — logging (facts `MCP-DIAG-*`, Task #498)

* **Log directory:** `.claude/logs/mcp-gitlab/`, relative to the launching session's own project root
  (main checkout or a dispatched worktree alike) — override with `MCP_GITLAB_LOG_DIR`. **Git-ignored**
  (`.gitignore`'s `/.claude/logs/` entry).
* **Files, per role:** `<role>-supervisor.log` and `<role>-journal.log`; fatal-error reports
  (`report.<timestamp>.<pid>.<seq>.json`) land in the same directory.
* Rotation caps, redaction, launch command and the fatal-report limits: MCP-DIAG-3, 9, 10, 12, 13, 15..18 and MCP-REG-3.

## 11. Time tracking — what GitLab's own `timeSpent` means here (agent-core Task #604)

* **The figure is wall clock, never execution time:** a role's `dispatches[]` window from `started` to `ended`,
  queue time and parked intervals included. Who writes it, the close-time backfill exception, the
  Architect's own unrecorded time and idempotency: REP-TIME-1, REP-TIME-11, REP-TIME-12, REP-TIME-15 (`docs/report/time-tracking.md`).

## 12. CI runner concurrency (Task #860, parent #857)

* **Global `concurrent = 8`** in `/etc/gitlab-runner/config.toml` inside the `gitlab-runner` container (raised from
  `5` on 2026-10-15). The runner is shared by every project on this instance; the `deploy-dnd-helper-back`
  runner entry (`limit = 1`) is untouched. Backup of the previous file, inside the same directory:
  `config.toml.bak-2026-10-15-concurrent`. Only the global `concurrent` line was edited; no token is recorded here.
* **Measurement it rests on** (two MR pipelines of this repository started within 3 s of each other, on the
  grouped job layout of #858/#859, sampled every ~2 s): Docker VM = 16 CPU, 10.4 GB (`docker stats` limit
  `9.711GiB`), `gitlab-ce` alone holds ~4.5 GiB, so ~4.5-5.0 GB stays available (`MemAvailable`) with the CI idle.
  * At `concurrent = 5`: peak of all job containers together 595 MiB, largest single container sample
    221 MiB, lowest `MemAvailable` 4.46 GB, swap untouched (7.2 GB free), peak CPU of job containers 1391 %
    of 1600 % (host load average 16.5, i.e. the 16 CPUs were already saturated).
  * At `concurrent = 8`: peak of all job containers together 687 MiB (7 job containers at once were seen),
    largest single sample 235 MiB, lowest `MemAvailable` 4.41 GB, swap untouched, load average 24.9.
  * Both pairs green, no OOM-killed job. Wall time of the pair (creation of the first pipeline to the end of the
    last): 278 s at 5 versus 225 s at 8 (about 19 % less).
* **Why 8:** memory is not the limit (about 120 MiB per job on average, 235 MiB worst sample). Sizing at twice
  the worst sample (about 470 MiB per job) gives 8 x 470 MiB = 3.8 GB, inside the 4.4 GB that stays available
  with headroom for `gitlab-ce` growth. CPU is the limit instead: the 16 CPUs are already saturated at 5, so
  a higher value only shortens queueing of short jobs, not CPU-bound ones; a value above 8 buys little and
  eats the memory headroom. Re-measure before raising it again (new heavy jobs change the per-job figure).
* The runner configuration may also be mirrored in `kekrop-lab/infra` (`runner/config.toml`, see section 9);
  that copy is not edited by this Task.
* **KVM for an Android emulator (Task #925, parent #920).** Read-only probe of 2026-10-29: a temporary `kvm-probe`
  job (`alpine:3.20`, removed again in the next commit) on the MR pipeline of !959, pipeline 9224, job 113688.
  Nothing on the host or in the runner configuration was changed.
  * **KVM usable from a CI job: NO.** `ls -l /dev/kvm` -> `ls: /dev/kvm: No such file or directory`; the open
    check printed `KVM ABSENT`. `ls /dev` in the job lists no `kvm` (it lists `dxg`, `dri`, `vsock`, `hvc*`, `loop*`,
    `sd[a-e]`, `fuse`, `userfaultfd`, `tty*`).
  * **Free memory for a job: about 4.0 GB.** `free -m` -> `Mem: total 9948 used 5388 free 806 buff/cache 3754
    available 4010`, `Swap: 8192 total, 8154 free`; `/proc/meminfo` `MemAvailable: 4108628 kB`. The job cgroup has no
    limit of its own (`memory.max` = `max`), so a job sees the whole Docker VM; this matches the 4.4-5.0 GB measured
    above and is shared with the other concurrent jobs. `nproc` -> 8 (the VM has 16 CPUs).
  * `uname -a` -> `Linux runner-ehncibba5-project-3-concurrent-0 6.18.54.1-microsoft-standard-WSL2 #1 SMP PREEMPT_DYNAMIC
    Tue Oct  6 19:13:07 UTC 2026 x86_64`: the Docker VM is a WSL2 VM. `grep -c -E "vmx|svm" /proc/cpuinfo` -> 16, so the
    CPU virtualization flag is visible inside the VM, but no `/dev/kvm` node exists there.
  * **Why it is missing:** not a job-container issue. The runner's `[runners.docker]` settings (keys `devices`,
    `privileged`, `volumes` only): one runner has `privileged = true`, `volumes = ["ci_shared_cache:/cache",
    "qodana_reports:/reports"]` and no `devices`; the other has `privileged = false`, `volumes =
    ["/var/run/docker.sock:/var/run/docker.sock", "/cache"]`. A privileged container sees the VM's whole `/dev`,
    and that has no `kvm`, so the WSL2 kernel does not provide the device (nested virtualization / KVM not enabled
    for the VM). Not fixed here. Consequence for the RN layer: an Android emulator would run without hardware
    acceleration (boot in tens of minutes), as #925 warned.

## 13. Render measurement on the shared runner (Task #1210, parent #1206)

* **What was measured, and how.** The manual jobs `ui-render-measure*` of `.gitlab-ci.yml` (body: `scripts/ui-render-measure/job.sh`,
  measurement: `scripts/ui-render-measure/measure.cjs`, fixture generator: `scripts/ui-render-measure/generate-fixture.cjs`; Task #1212 re-runs
  them). Pipeline **16843** (MR !1254, commit `39c03a25`), jobs: `ui-render-measure` **194707** (build and solo measurements),
  `ui-render-measure-reuse` **194708** (board job on a reused build). Image `agent-core-ui-web:v1.64.1-3` (Node 26.13.0, Playwright 1.64.1),
  the job saw `nproc` 8, `cpu.max max`, `memory.max max` (no limit of its own), on the shared runner with its other tenants running (load
  average 3 to 13 at job start). Nothing on the host or in the runner configuration was changed.
* **Fixture.** 170 entities (110 base, 50 blocks, 1 layout, 9 screens), 474 stories (454 capturable element stories, 20 screen stories with no
  root), Storybook 10.6.5 with react-vite, 4 web fonts, 16 PNG backgrounds, 24 SVG mask icons; build output 13.4 MB in 509 files, 6.4 MB of it
  JavaScript. It is a lighter project than a real one: its Storybook builds in 6 s where a real Angular project takes about 2 minutes (figure of
  the Issue), so every number below that depends on the build size is a floor, and the verdict lines say what changes with the real build time.
  After the measurement the generator renamed three words to neutral UI vocabulary (the feature folder `orders` to `records`, the screen
  `checkout` to `review`, the block head `order` to `record`); only names changed, not the number, kinds or shapes of the entities and stories, so
  the figures below stand without a re-run. Every sweep produced the same image digest (`ad8283560a3b5549`): the parallel loop renders what the layer renderer renders.
* **Sampler.** Every second, whole container (for the sweeps, the lookups and the contention runs; the `exec` rows of jobs 194707 and 194708
  were taken with a version of the tool whose sampler could not tick during the command, so only their wall seconds are measured and their CPU,
  RSS and MemAvailable fields are not; the tool is corrected, the numbers of this section use only the wall seconds of those rows): job CPU from the cgroup (cores = CPU seconds per wall second), VM-wide CPU busy share from
  `/proc/stat` (it includes the other tenants of the 16-CPU VM, so it is context, not the job's own use), resident memory summed over the
  container's processes (a shared page counted twice), cgroup `memory.current` (includes page cache), lowest `MemAvailable` of the VM.

### 13.1 Render and capture of all 474 stories with N pages of one browser (job 194707)

`contexts` = one browser context per page (isolation of the layer renderer), `pages` = N pages of one context. Timeouts = stories that
exceeded `STORY_TIMEOUT_MS` (60 s); none occurred. "Err" = a story that failed for another reason.

| N | mode | wall s | stories/s | CPU avg / peak cores | VM busy avg % | peak RSS MB | peak cgroup MB | min MemAvailable MB | p50 / p95 story ms | timeouts | err |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | layer renderer (reference) | 198.4 | 2.39 | 1.36 / 2.5 | 33 | 1675 | 1463 | 3817 | 362 / 639 | 0 | 0 |
| 1 | contexts | 266.2 | 1.78 | 1.37 / 2.09 | 51 | 1642 | 1427 | 3668 | 409 / 1148 | 0 | 0 |
| 2 | contexts | 178.3 | 2.66 | 1.76 / 3.1 | 74 | 1989 | 1874 | 700 | 704 / 1173 | 0 | 0 |
| 4 | contexts | 104.2 | 4.55 | 2.38 / 4.78 | 63 | 2563 | 1914 | 2647 | 696 / 1565 | 0 | 0 |
| 8 | contexts | 97.9 | 4.84 | 2.63 / 5.1 | 71 | 3306 | 2184 | 1108 | 1291 / 3002 | 0 | 1 |
| 2 | pages | 136.9 | 3.46 | 1.85 / 3.46 | 62 | 1994 | 1659 | 903 | 485 / 908 | 0 | 0 |
| 4 | pages | 106.1 | 4.47 | 2.38 / 4.74 | 68 | 2509 | 1890 | 1237 | 714 / 1531 | 0 | 0 |
| 8 | pages | 94.3 | 5.02 | 2.69 / 5.57 | 68 | 3045 | 2020 | 971 | 1253 / 2908 | 0 | 1 |

* The N = 1 own loop (266 s) was slower than the reference through the layer renderer (198 s) on identical code paths: the VM was busier during
  it (51 % against 33 %), so the spread between two N = 1 runs (about 35 %) is the noise of the shared VM, and differences smaller than that
  between rows are not conclusions.
* Throughput rises 1.8 to 4.5 stories/s up to N = 4 and then flattens (N = 8 gives +6 % to +12 % over N = 4) while per-story latency doubles
  (p95 1.5 s to 3.0 s), the peak resident memory grows 0.5 GB (pages) to 0.7 GB (contexts) and the one failed story per N = 8 run appears (a screen story in both runs, not a
  timeout; N = 4 and below had none). One browser does not use more than 2.4 to 2.7 cores on average whatever N is.
* No row came near an out-of-memory kill; the lowest `MemAvailable` (700 MB, N = 2) was caused by other tenants of the VM (the VM was swapping
  3.5 GB before the job), not by the job (its peak cgroup memory was 1.9 GB).

### 13.2 Contention: 1, 2 and 3 such jobs started at once (jobs 194709 to 194713)

Every job renders all 474 stories with N = 1 and then N = 4 pages (contexts) of its own browser; nothing else of this repository ran. The jobs
synchronise on the wall clock: all peers of a round took the same start time T0 (pair 1796170860, trio 1796171640 epoch seconds), started their
runs 0.0 to 0.1 s after it, and no run overran its 600 s slot, so the runs overlapped for their whole length. The runner was shared with its other
tenants as before (VM load average 4 to 7 at start). The solo rows are job 194707 (13.1), repeated for comparison.

| jobs at once | job | N | wall s | stories/s | CPU avg / peak cores | VM busy avg % | peak RSS MB | min MemAvailable MB | p95 / max story ms | timeouts | err |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 (solo) | 194707 | 1 | 266.2 | 1.78 | 1.37 / 2.09 | 51 | 1642 | 3668 | 1148 / 2118 | 0 | 0 |
| 2 | 194709 | 1 | 220.6 | 2.15 | 1.35 / 2.07 | 57 | 1903 | 1926 | 669 / 798 | 0 | 0 |
| 2 | 194710 | 1 | 217.9 | 2.18 | 1.33 / 2.24 | 57 | 1710 | 1927 | 654 / 775 | 0 | 0 |
| 3 | 194711 | 1 | 379.9 | 1.25 | 1.03 / 1.78 | 77 | 1539 | 459 | 1457 / 44933 | 0 | 0 |
| 3 | 194712 | 1 | 384.1 | 1.23 | 1.00 / 2.02 | 77 | 1608 | 453 | 1484 / 48933 | 0 | 0 |
| 3 | 194713 | 1 | 422.2 | 1.12 | 1.02 / 2.29 | 76 | 2334 | 461 | 1856 / 51091 | 0 | 0 |
| 1 (solo) | 194707 | 4 | 104.2 | 4.55 | 2.38 / 4.78 | 63 | 2563 | 2647 | 1565 / 1899 | 0 | 0 |
| 2 | 194709 | 4 | 109.0 | 4.35 | 2.48 / 4.62 | 71 | 2562 | 2569 | 1471 / 1705 | 0 | 0 |
| 2 | 194710 | 4 | 109.7 | 4.32 | 2.47 / 4.99 | 71 | 2549 | 2569 | 1498 / 1788 | 0 | 0 |
| 3 | 194711 | 4 | 288.5 | 1.64 | 1.47 / 2.25 | 92 | 2124 | 446 | 4885 / 19395 | 0 | 1 |
| 3 | 194712 | 4 | 285.3 | 1.66 | 1.48 / 2.03 | 92 | 2316 | 468 | 5313 / 14220 | 0 | 2 |
| 3 | 194713 | 4 | 285.7 | 1.66 | 1.47 / 2.14 | 92 | 2015 | 470 | 4794 / 18378 | 0 | 3 |

* **Two jobs at once cost nothing.** At N = 4 each of the two ran at 95 % to 96 % of the solo throughput (4.35 and 4.32 against 4.55 stories/s), no
  failed story, the same image digest as the solo run; together they render 8.7 stories/s, and both finish in 110 s where one after the other
  they would take 208 s. At N = 1 the pair was as fast as the solo run (2.2 against 1.8 to 2.4, inside the noise of 13.1).
* **Three jobs at once are memory bound, not CPU bound.** The VM had 450 to 470 MB of `MemAvailable` left in every trio run (3 x 1.5 to 2.5 GB resident
  of jobs on top of the ~4.5 GB of `gitlab-ce` in a 9.7 GB VM, swap in use), the VM was 77 % (N = 1) to 92 % (N = 4) busy, and each job slowed down
  by 40 % to 65 % against the pair: the slowest single story took 45 to 51 s at N = 1 (the bound is 60 s) and 14 to 19 s at N = 4, p95 3x the pair's.
  At N = 4 every job of the trio lost stories (1, 2 and 3 failed stories, no timeout, so the image digests of two of the three differ from the solo
  one). The three jobs together did 4.96 stories/s at N = 4 and 3.6 at N = 1; three solo N = 4 runs one after the other take 312 s, the trio took 286 s:
  the third job gains nothing and costs correctness.
* A run is never wrong silently here: the failed stories were counted as errors by the loop (`errors`), none was taken for a pass.

### 13.3 Board job phases (fixture, job 194707, job 194708)

Wall seconds. "Board job today" runs `ui-board.cjs build --storybook storybook-static`.

| phase | seconds | note |
|---|---|---|
| job start (executor, environment, source at depth 20, cache restore) | 2.4 | log sections of job 194707 / 194708; the image is on the runner already (`if-not-present`), no pull |
| dependency install, first (`npm ci`, cache state of the first run) | 5.2 | 254 packages |
| dependency install, warm npm cache | 2.4 | |
| Storybook build | 5.7 | fixture; about 120 s for the real Angular project (Issue figure) |
| story lookup, all 474 stories, before #1207 (load event and settle) | 118.5 | 250 ms per story |
| story lookup, all 474 stories, after #1207 (`storyParams`) | 103.7 | 219 ms per story, 12 % less |
| story lookup, the 8 stories of 3 changed entities, after #1207 | 1.4 (job 194707), 7.9 (job 194708) | 162 and 924 ms per story; the two jobs ran on a differently loaded VM |
| page writing (`build` without `--storybook`: model, git delta, all 170 pages) | 0.4 | measured twice, 0.4 and 0.4 |
| copy of the Storybook into the board | < 0.1 | 13.4 MB |
| board job today, whole `build --storybook` | 95.4 / 100.6 / 96.8 | jobs 194707 twice, 194708 once; almost all of it is the lookup |
| git fetch of the previous tag, tag alone at depth 1 | 0.6 | project checkout of 71 commits, 24 to 27 MB `.git` |
| git fetch of the board (`--tags --unshallow`) | 4.2 / 0.8 | jobs 194707 / 194708 |
| download of the Storybook artifact (13.4 MB) | 0.5 | job 194708 |
| upload of a result artifact | 0.6 | |

### 13.4 The 30 s verdict (owner rule: an incremental board on the default branch must finish within 30 s in total)

The floor is the phases a job cannot skip. Incremental = only the stories of the changed entities are looked up (here 3 entities, 8 stories); the
page writing is counted in full (0.4 s), which is an upper bound.

* **Reuse the screenshots job's build as an artifact: YES.** Measured end to end on the fixture: 10.1 s inside the script (job 194708: tag fetch 0.6 +
  lookup of the 8 changed stories 7.9 + page writing 0.4 + copy 0.1, the rest is setup) plus 2.4 s job start, 0.5 s artifact download and 0.6 s artifact
  upload = **about 13.6 s**; on the quieter VM of job 194707 the lookup took 1.4 s, so 7 to 14 s. The 16 s of the budget left over
  the 13.6 s hold, per story and per entity (the fixture has about 2.7 stories per entity: 8 stories for 3 changed entities): on the runner as
  loaded as in job 194708 (924 ms per story) about 17 more stories, so about 25 stories in all, about 9 entities; on the quieter VM of job 194707
  (162 ms per story) about 100 more, so about 108 stories in all, about 40 entities. The YES is measured for the 3-entity change; the bigger changes
  are the same arithmetic on those two prices. Not measured and not covered: the artifact transfer of a much larger real Storybook (13.4 MB took 0.5 s here, so even 100 MB would
  add about 4 s), and the wait for the screenshots job itself, which is pipeline time and not job time.
* **Own Storybook build: YES on the fixture, NO on a real project.** Fixture: 2.4 start + 2.4 warm install + 5.7 build + 0.6 fetch + 1.4 to 7.9 lookup +
  0.4 pages + 0.6 upload = **13.5 to 20 s**. With the real Angular build the fixed phases alone are 2.4 + install + about 120 s build = well over
  2 minutes: **NO**, whatever the lookup costs. The rule decides: an own-build board cannot be automatic on the default branch; a reuse-the-build
  board can, as long as the lookup is limited to the changed entities (today's `build` looks up every story: 95 to 100 s for 474 stories, so the
  incremental lookup is the change this verdict assumes, not a property of the present board).

### 13.5 Recommended default worker count

* **4 pages (contexts) of one browser, with at most 2 render jobs at once.** Reasons:
  1. Alone, N = 4 reaches 91 % to 94 % of the best throughput measured (4.55 against 4.84 to 5.02 stories/s) at 2.5 GB resident instead of 3.0 to 3.3 GB,
     with half the p95 latency of N = 8, no failed story (N = 8 failed one story in each of its two runs); N = 2 gives 58 % of N = 4.
  2. Two such jobs at once keep 95 % of the solo speed each (13.2) and finish together in 110 s, so the optimistic scenario (one front-end project
     alone on the runner, a pipeline's screenshots and accessibility jobs together) is fully served by 4.
  3. Three at once are memory bound (about 2.5 GB resident per job against ~4.5 GB free): at N = 4 stories failed and the total time equalled running
     them one after the other, and lowering N to 1 did not make it safe (stories up to 51 s). So the answer to a third concurrent render job is not a
     smaller N but not running it at the same time (order it after another, or let it queue: the pessimistic scenario of the owner, which is known
     to cost only time).
  4. CPU is no reason for a larger N: one browser used 2.4 to 2.7 cores on average at N = 4 and N = 8 alike, and N = 8 is slower per story.

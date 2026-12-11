# DevOps — Project Patterns (agent-core / instructions repo)

Stack- and project-specific instances for the DevOps role in **this** repo. Swap point: replace THIS
file only on reuse — `SKILL.md` stays untouched.

## "Build system"
* There is none in the ordinary sense: this repo ships markdown, shell (`bootstrap.sh`,
  `tooling/*.sh`), and — since the `tooling/mcp-gitlab/` GitLab MCP server and its `tests/` oracle
  suite landed — a Node/CommonJS surface too (`tooling/mcp-gitlab/**/*.cjs`, a handful of sibling
  `tooling/*.cjs` tools, `scripts/*.cjs`, and `tests/**/*.test.sh` plus their `.cjs` fixtures). None of
  it compiles: a `.cjs` file runs directly under `node`, with no `package.json`, no npm dependency and
  no build/bundle step anywhere in the repository (`tooling/mcp-gitlab/server.cjs`'s and `gitlab.cjs`'s
  own header comments say so explicitly). DevOps's mechanical surface here is CI (`.gitlab-ci.yml`) +
  the drift guard (`.claude/tooling/instructions-drift.sh`, the vendored copy `.gitlab-ci.yml` actually
  runs — see `tooling/instructions-drift.sh` for the source), not a compiler/lint gate.
  Before every commit run `sh scripts/cheap-gate.sh` (the drift guard from source plus the light CI
  checks; clean-success signature: see `.claude/project_params.md#quality-gate-commands`).

## `instructions-drift` CI job
* `.gitlab-ci.yml` `instructions-drift` job (mirrors the consumers' own job of the same name):
  recomputes sha256 of every file listed in `.claude/instructions.yml` and cross-checks the vendored
  file SET against it (`.claude/tooling/instructions-drift.sh`, copied from the consumer this pattern
  was extracted from). Any hash
  mismatch, missing file, or file-list drift fails the job. Since this repo bootstraps ITSELF
  (`.claude/` here is vendored from its own `core/` at the pinned tag, see `AGENTS.md` Part 2), this
  job is the same positive-control mechanism the consumers run, just pointed at the repo's own copy.
* **Positive control (verify before trusting the gate):** `sha256sum -c --strict
  .claude/instructions.yml` green on a clean tree; a hand-edit of any vendored `.claude/*` file must
  turn it red; revert restores green. Run this locally before relying on the CI job.

## The `tests/*.test.sh` verify jobs
* This repo carries no compiler/lint tool, but it does carry a genuine, growing table-driven test
  suite at the repository root, `tests/*.test.sh` (POSIX `sh`, a few `#!/usr/bin/env bash`), each one
  exercising a specific `tooling/*.sh` script or `tooling/mcp-gitlab/**/*.cjs` module. `.gitlab-ci.yml`
  runs them in a few GROUPED `stage: verify` jobs (Task #858: `tests-core`, `tests-core-coreutils`,
  `tests-core-curl`, `tests-alpine`, `tests-maven`; a group = one image + one `apk add` package set +
  one `rules:` class), not one job per file. Which file belongs to which group, and with which
  interpreter (`sh` or `bash`), is one line in `scripts/ci-test-groups/<group>.list`;
  `scripts/ci-run-test-group.sh` runs a list's tests in parallel with a per-test log, publishes a
  JUnit report (one test case per file) and exits red naming every failed file. A
  `tests/mcp-gitlab-*.test.sh` file is picked up by the glob line in `core.list`; **every other new
  `tests/*.test.sh` file needs its own line in the right list** (a file needing another image or
  another package set means a new group job plus a `scripts/registry/ci-job-facts.json` entry). In
  practice this is done about as often by whichever role's Task adds the test file, in the same
  commit, as by DevOps separately. `agent-layers-sync-test` stays its own job (long-running, its own
  Task). **Which groups run on a merge request (Task #945):** the `test-selection` job (`.pre`
  stage, `scripts/ci-select-tests.sh`) picks them from the ONE mapping
  `scripts/ci-test-groups/selection.map` (group level, not test level; its header holds the model).
  A path no line claims, `.gitlab-ci.yml`, `scripts/ci-*`, `tests/lib/**`, `tests/fixtures/**` and
  `bootstrap.sh` run EVERY group, as do the `chore/release-v*` branch and `vX.Y.Z` tag pipelines and
  any pipeline started with the variable `FORCE_FULL_TESTS=1` ("Run pipeline" on the MR pipelines
  tab). A skipped group prints `SKIPPED`, leaves `tests/.markers/<test>.skipped` per test (accepted
  by `check-tests-wired`) and exits 0. A new group, or a new `stack/<layer>/`, needs its
  `selection.map` lines; until then the layer is unclaimed and costs a full run. **A new test file also needs the `tests/lib/mark-ran.sh` source line; the group jobs already
  carry the `artifacts:` stanza - see the next bullet.**
* Node (`nodejs` via `apk add`) is installed on the jobs that need it — every `tooling/mcp-gitlab/`
  test and a handful of sibling `tooling/*.cjs` oracles; `git` is installed on the jobs whose oracle
  builds a scratch git repository (see each job's own header comment in `.gitlab-ci.yml` for the
  per-job rationale — it is written there once per job, not duplicated here).
* Clean-success signature: each job's own `OK: ...` line, distinct per test file — `.gitlab-ci.yml`'s
  own per-job comment quotes the current one; do not hand-transcribe a second copy here that can drift.
* **`check-tests-wired` (Task #333) proves every one of these files actually ran — by execution
  evidence, never by reading `.gitlab-ci.yml` text, and it is no longer answerable locally before a
  push.** Every `tests/*.test.sh` file sources `tests/lib/mark-ran.sh` at its own top (before any other
  work, so a test that runs and then fails still leaves its marker), which writes a marker into
  `tests/.markers/` (git-ignored). Every job above that invokes a test file publishes that directory as
  a `when: always` artifact. A separate collector job, `check-tests-wired`, in its own `wire-check`
  stage strictly after `verify` (not itself one of the `verify`-stage jobs above), runs
  `node scripts/check-tests-wired.cjs` — a plain comparison of the collected marker set against the
  real `tests/` directory listing — and fails the pipeline on any file with no marker. **A brand-new
  `tests/*.test.sh` file that forgets the `mark-ran.sh` source line, or whose job forgets the
  `artifacts:` stanza, fails this collector red (`unwired`) — loud, not a silent pass, and the point of
  the model.** This replaced three earlier rounds of `.gitlab-ci.yml`-text inference (shell scanning,
  then a hand-declared manifest, then a cross-checked manifest) that each closed one false-`wired`
  vector and opened another; see `scripts/check-tests-wired.cjs`'s own header for the full history.
  Unlike the rest of this suite, a bare local `node scripts/check-tests-wired.cjs` run — with no prior
  full run of the suite that would have generated real markers — reports every file `unwired`, which is
  the accepted, honest cost of this model, not a defect to work around.

## Compiler / lint gate
* N/A — no compiled artifacts, and still no shellcheck/markdown-lint/ESLint pass wired for either the
  shell or the `.cjs` surface; do not invent one that isn't wired. The `tests/*.test.sh` suite above is
  this repo's actual mechanical check for `tooling/`-level correctness — it is a test suite, not a
  lint gate, but it is the nearest thing that actually runs per MR.
* The **expensive leg** (`workflow.md#commit-discipline`, `project_params.md#quality-gate-commands`) is `scripts/contract-check.cjs`
  (Task #289): asserts the hand-written GitLab HTTP fakes under `tests/mcp-gitlab-*.test.sh` still
  match the shape/vocabulary the LIVE GitLab instance actually returns. It runs on a `vX.Y.Z` tag
  pipeline and on a `chore/release-vX.Y.Z` branch pipeline (`.gitlab-ci.yml`'s `contract-check` job,
  stage `publish`), never per ordinary MR — `scripts/**` and this job's CI wiring are DevOps's/the
  Architect's surface, not the Coder's (`coder/project_patterns.md#target-language-and-toolchain`, the off-limits bullet).

## Release / version-bump recipe (devops/SKILL.md#release-and-versioning)
* N/A — no `${revision}`/build-file version to bump. A "release" here is a `git tag`, driven by the
  Architect (`architect/project_patterns.md`); DevOps has no build-config step in that flow.

## Repository facts
* The workflow trio (`.claude/workflow.md`, `.claude/workflow_overrides.md`, `.claude/project_params.md`) is the
  Architect's and a human's reference, not a start read. Facts that survive for you: the gate commands are
  in `project_params.md#quality-gate-commands`, the scoped-gate deviation in `workflow_overrides.md#commit-discipline-override`; see also `README.md`
  "Contribution rule" for what is specific to this repo.

## Authoring reading and declared facts

* **Before changing `tooling/hooks/`, `tooling/mcp-gitlab/` or a script that authenticates against GitLab,
  read TOOL-HOOKRT-1..9 and TOOL-CRED-1..3 (`docs/tooling/`)** (hooks run from the main checkout in a dispatched session; a hook or
  MCP-server edit takes effect from the next session; the `curl -K` shapes that keep a token off argv).
* **A CI job's declared facts** (`stage`, `image`, `installs`, `rules`, `command`, `successSignature`) live in
  `scripts/registry/ci-job-facts.json`, **a script's declared GitLab-API reach** in `scripts/registry/script-api-facts.json` — both split out of
  `project_params.md#quality-gate-commands`. Add or change the entry in the same commit as the job or script; the
  `check-ci-params-drift` and `check-script-api-facts-drift` jobs compare them against the real tree.

## Docs layer (`stack/docs`)
* Never edit a fact file under `docs/` (Tech-Writer's); `docs/facts.lock` is script-owned (`init` / `accept` only), never hand-edited; look facts up with
  `node .claude/stack/docs/tooling/docs-facts.cjs toc` / `find` / `show`. The `docs-facts-check` job
  comes from the vendored layer fragment in `.gitlab-ci.yml`'s managed block: never hand-edit it.

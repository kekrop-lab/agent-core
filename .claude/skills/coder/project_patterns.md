# Coder — Project Patterns (agent-core / instructions repo)

Project-specific instances for the Coder role in **this** repo — the layered-instructions source
itself. Swap point: replace THIS file only on reuse; the behavioral contract in `SKILL.md` stays
untouched.

The Coder **is** dispatched here. What it implements is not application code but the repo's own
artifacts: the instruction text under `core/` and `stack/<name>/`, the shell under `bootstrap.sh` and
`tooling/*.sh`, the Node MCP server under `tooling/mcp-gitlab/`, the repository's own table-driven test
suite under `tests/`, and this project's own per-project files. Several of `SKILL.md`'s stack-shaped
sections therefore have no single-language counterpart here — they are answered below per surface
rather than with one invented blanket answer.

## Target language & toolchain

* Language: **Markdown** (the instruction content — the actual product), **POSIX sh/Bash**
  (`bootstrap.sh`, most of `tooling/*.sh`, most of `tests/*.test.sh`), and **Node.js/CommonJS**
  (`tooling/mcp-gitlab/**/*.cjs` — the GitLab MCP server: `server.cjs`, `gitlab.cjs`, `policy.cjs`,
  `work-items.cjs`, `labels.cjs`, `context.cjs`, `schema-validate.cjs`, `tools/*.cjs`, `tools/lib/*.cjs`
  — plus a handful of `tooling/*.cjs` helpers outside that directory, e.g. `mine-severity.cjs`,
  `check-status-transitions.cjs`, `mine-dispatch-tokens.cjs`, `backfill-dispatch-tokens.cjs`, and the
  `.cjs` test harnesses/fixtures under `tests/`). No Java, no JVM, no `stack/<name>/` layer selected for
  this repo's own `.claude/` — `stack/java/` is authored here for other people's projects, it is not a
  fact about this code.
* **Node has no package manager surface here.** There is no `package.json` anywhere in this repository
  and no `npm install` step, by design (`tooling/mcp-gitlab/server.cjs` and `gitlab.cjs` both say so in
  their own header comments): every `.cjs` file uses only Node's built-in modules (`http`/`https`,
  `child_process`, `fs`, `path`, ...), never a third-party dependency. Do not add one, and do not invent
  a `package.json`/lockfile on your own initiative — that is an architectural decision, not a Coder-side
  addition. `node` itself must be on `PATH` to run anything under `tooling/mcp-gitlab/` or its tests; CI
  installs it via `apk add --no-cache nodejs` (see `.gitlab-ci.yml`'s own per-job comments).
* Build tool: **none.** There is no compile step for either the shell or the Node surface — a `.cjs`
  file is run directly (`node tooling/mcp-gitlab/policy.cjs ...`, `node scripts/contract-check.cjs ...`),
  never bundled or transpiled.
* Roots the Coder may touch (task permitting):
  * `core/**`, `stack/**` — the vendored instruction content this repo authors for consumers.
  * `tooling/**` — every shell script AND every `.cjs` module, including the whole
    `tooling/mcp-gitlab/` server (its `schemas/` subdirectory included).
  * `tests/**` — the repository's own table-driven oracle suite, including `tests/fixtures/**`
    (synthetic fixture data the oracles read, never real tracker/session data). This root is
    genuinely, routinely Coder work, not merely tolerated: recent history (`git log -- tests/`) shows
    the `kekrop-coder` identity editing it directly, task after task. **A Task whose deliverable is
    test coverage for `tooling/` code is ordinary Coder work here, not a reason to stop** — see "Test
    stack for new code" below; do not read the old "no test framework, STOP and raise it" wording that
    used to stand here as still governing (it described a repository state that no longer exists).
  * `bootstrap.sh`, `README.md`, `docs/**`.
  * The per-project files under `.claude/` listed below.
* **Off-limits: every vendored file under `.claude/` that `.claude/instructions.yml` lists**, and
  `.claude/instructions.yml` itself. Those are under the drift guard and are NEVER hand-edited — a hand
  edit changes the hash and turns the pipeline red. A fix for anything in them lands in `core/` or
  `tooling/` (the source), and reaches `.claude/` only through a deliberate `bootstrap.sh` re-run at a
  new pinned tag. This is the contribution rule the whole repo exists to enforce (`README.md`
  "Contribution rule"); breaking it here, in the source repo itself, is the worst possible place to
  break it.
* **Editable under `.claude/` (per-project, not vendored, not in the manifest):** `AGENTS.md`,
  `workflow_overrides.md`, `project_params.md`, `module-lifecycle_overrides.md`, every
  `skills/*/project_patterns.md`, `commands/` files this project writes itself, and the git-ignored
  `agent_config.md` / `secrets/`. Those seam files are seeded once by `bootstrap.sh` and then owned
  here — they are deliberately outside the drift guard, unlike the vendored `workflow.md` and
  `module-lifecycle.md` (both on disk since the `v1.7.0` re-vendor, both in the manifest). When in
  doubt, check `.claude/instructions.yml` — listed means off-limits.
* **Mostly not the Coder's, even though these live outside `.claude/` and outside the vendored
  manifest — but not an absolute wall either, verified against `git log` rather than assumed:**
  * `scripts/**` (`contract-check.cjs`, `backfill-report-mined-fields.cjs`, `publish-release.sh`,
    `install.sh.in`, `ci-maven-settings.xml`) — the release/CI-publish tier, run by CI jobs on a tag or
    release-branch pipeline. Routinely DevOps's/the Architect's surface per `project_params.md` §4/§9,
    but a Coder Task has authored real work here directly when the Task named it — e.g.
    `scripts/publish-release.sh` plus the new `scripts/install.sh.in` (commit `ef4cb10`, #59) and a
    repo-wide field-notes-citation sweep that touched `scripts/**` alongside `tooling/`/`tests/`
    (commit `dc87359`, #283). Touch it when your Task's own scope names it; do not wander into it
    otherwise.
  * `.gitlab-ci.yml` and any other CI-owned config — mostly DevOps's, but a Coder Task that adds a new
    test file routinely wires its own CI job in the same commit too (commits `080847c`, `55a7694`
    #315, and the dedicated wiring commit `c6e2b9a` #240 — all `kekrop-coder`); see "Wiring a new test
    file" below for the actual, mixed practice, not a strict role split.
  * `adoption/**` — an entry often starts life mid-Task, not only at release time: whichever role's
    Task introduces a consumer-facing change writes or extends `adoption/v<upcoming-version>.md`
    directly, in the same commit as the change itself, when the Task's own dispatch calls for an
    immediate consumer-facing note — e.g. `adoption/v2.0.4.md` (commit `644a320`, Task #321, Coder),
    `adoption/v1.24.0.md` (commit `6519543`, DevOps), and `adoption/v1.17.3.md`/`v1.17.4.md` (Coder,
    alongside the `stack/java/` changes they document). The Tech-Writer's own pass at release time
    (`workflow.md` §12 step 9) then collects, reconciles and rewrites the file for consumer audience —
    it is not the only writer into this directory, it is the actualization pass over what execution
    roles already started. Absent an explicit instruction to write the file yourself, the ordinary path
    stays the `adoptionEntryText` answer in your own Task's report (`report_finalize`), left for the
    Tech-Writer's pass to fold in.
  * `pom.xml` at the repository root — the published parent-POM artifact for the `stack/java/` layer
    (`AGENTS.md` Part 2 §1); touch it only when a Task explicitly names it.

## Style & idiom

* **Portability is the correctness criterion in `core/`.** A `core/*` file ships verbatim into other
  people's repositories: it must carry no project-specific fact — no tracker host, no project id, no
  module name, no internal issue number, no lab-specific username. A fact that is true only here
  belongs in `stack/<name>/`, in a fill-in `<...>` placeholder in `core/templates/`, or in this repo's
  own per-project files. The Reviewer rejects a portability leak on sight. `tooling/mcp-gitlab/` ships
  the same way — it is vendored into consumers under `tooling` too — so the same rule binds it.
* Markdown: keep the surrounding file's conventions (line width, heading depth, bullet style). Section
  numbers in `core/workflow.md` (§1-§12) and in each role's `SKILL.md` are **referenced by number** from
  other files — never renumber a section without auditing every reference to it. The same applies in
  reverse to a project's `workflow_overrides.md`: its sections are numbered by the vendored section they
  replace, never by their own sequence.
* Shell: POSIX `sh` where the file's shebang says `#!/bin/sh` (most of `tooling/*.sh` and most of
  `tests/*.test.sh` — the drift guard itself deliberately depends on sh + coreutils + awk only, no
  yq/python); a few test files need real bash features (here-strings, `local`) and say so with
  `#!/usr/bin/env bash` in their own shebang — e.g. `tests/sync-instructions-layers.test.sh`,
  `tests/bootstrap-target-resolution.test.sh`. `set -eu` (or `-euo pipefail` for bash) stays either way.
* Node/`.cjs`: CommonJS (`require`/`module.exports`), no build step, no third-party dependency (see
  "Toolchain" above). Follow the existing module shape in `tooling/mcp-gitlab/` — one file, one
  responsibility, a header comment stating what the module owns and what it deliberately does not; a
  new tool under `tools/` is auto-discovered by `server.cjs`'s own registry from that directory, never
  hand-registered a second place.
* Comments explain **why**, never what — and never by citing a tracker number **in a file that ships to
  consumers** (`core/**`, `stack/**`, `tooling/**` including `tooling/mcp-gitlab/**`): a vendored
  script's comments ship to consumers where an internal `#17` means nothing; state the reason instead.
  This repository's own root-level `tests/*.test.sh` files are the one deliberate exception — they are
  never vendored (see "Wiring a new test file" below) and routinely cite the Task that added them, the
  same way this repo's own commit messages do.

## Exception idiom (SKILL §3)

* Shell (`tooling/*.sh`, `tests/*.test.sh`): no exceptions to throw. Validate every precondition up
  front, `echo "ERROR: <what exactly was violated>" >&2` naming the offending path/value, and `exit 1`.
  `set -eu` must not be weakened to paper over a failing command; where a non-zero exit is genuinely
  expected (e.g. `find` on an absent directory) it is neutralized explicitly and the reason is
  commented.
* Node (`tooling/mcp-gitlab/**/*.cjs` and sibling `tooling/*.cjs` tools): `throw new Error(...)` /
  `Error` subclasses with a specific, actionable message naming the offending value — never a bare
  string throw, never swallowing an error silently. An MCP tool module reports a refusal as a **tool
  result** (a normal JSON-RPC response the caller sees as a refused call), never as an uncaught
  exception that would surface as a bare transport error — follow the shape already used by neighboring
  `tools/*.cjs` modules.

## Test stack for new code (SKILL §6)

* **There is a real test framework here — hand-rolled, table-driven, POSIX-first, and it is routine
  Coder work.** It lives at the repository ROOT under `tests/`, deliberately OUTSIDE every vendored
  layer (`core/`, `tooling/`, `stack/*`): a file under `tests/` is never added to
  `.claude/instructions.yml` and the drift manifest never grows because of it. There is no external
  framework dependency (no Bats, no Jest) — each oracle is a self-contained `sh`/`bash` script with its
  own hand-rolled `assert_eq`/`assert_contains` helpers and a `FAIL_COUNT`/`FAILURES` accumulator,
  printing one `OK: ...` line naming exactly what it covered on a clean run, or a `FAIL [...]` block per
  failed case and a non-zero exit otherwise. Read `tests/mcp-gitlab-policy.test.sh` or
  `tests/mcp-gitlab-server.test.sh` as the reference shape before writing a new one — every existing
  file's own header comment states what it targets, why it lives at the repo root, and how it is run.
* **Style conventions, established by every existing file:**
  * `set -eu` (or `#!/usr/bin/env bash` + its own strictness where bash features are genuinely needed),
    a `SCRIPT_DIR`/`REPO_ROOT` resolved from `$0` so the test runs correctly from any cwd, and a
    `WORK_DIR="$(mktemp -d ...)"` with `trap 'rm -rf "$WORK_DIR"' EXIT` for any scratch state.
  * Runs against the **WORKING TREE** copy of the source file it targets (e.g.
    `tooling/mcp-gitlab/policy.cjs`), never a vendored `.claude/` copy — there usually is no vendored
    counterpart to prefer for a `tooling/`-only surface.
  * Self-contained by default: no token, no network, no real GitLab call. Where a `tests/mcp-gitlab-*`
    file genuinely needs an HTTP-shaped fake to exercise `gitlab.cjs`'s REST/GraphQL calls, it builds its
    own local `http.createServer(...)` fixture rather than hitting anything live (`grep -c
    "createServer(" tests/mcp-gitlab-*.test.sh` currently finds it in most of that family; the ones that
    don't — `-permissions`, `-policy`, `-server` — are pure local-logic or subprocess-JSON-RPC oracles
    with nothing to fake).
  * A header comment states: what module/script the file targets, why it sits at the repo root outside
    every vendored layer, what CI job picks it up (see below), whether it needs `node`/`git`/`bash`
    beyond the base image, and its own `Usage:`/`Exit:` contract.
* **Wiring a new test file into CI is REQUIRED, not optional, and the exact mechanism depends on the
  name:**
  * A file named `tests/mcp-gitlab-<anything>.test.sh` is picked up **automatically** by the shared
    `mcp-gitlab-test` job's own `for t in tests/mcp-gitlab-*.test.sh` loop in `.gitlab-ci.yml` — add the
    file and it runs on the next MR pipeline, no `.gitlab-ci.yml` edit needed.
  * **Every other test file currently needs its own explicitly named job** (`sh tests/<name>.test.sh`,
    or `bash tests/<name>.test.sh` where the file needs bash) added to `.gitlab-ci.yml` — that glob is
    the sole exception, not the general rule. **In practice this wiring is done by whichever role's
    Task adds the test file, in the same commit, about as often as it is done by DevOps separately** —
    `kekrop-coder` has both wired a job alongside the test file it wrote in the same commit
    (`tests/merge-gate-legs.test.sh`, commit `080847c`; `tests/shipped-commands-vs-hooks.test.sh`,
    commit `55a7694`, #315) and added the wiring as its own dedicated follow-up commit for a test file
    an earlier Task had left unwired (`check-status-transitions-test`, commit `c6e2b9a`, #240), while
    DevOps has wired others (`mine-severity-test`, `sync-instructions-layers-test`,
    `closing-keyword-guard-test`). Wire the job yourself, in the same commit, when your Task adds a
    non-`mcp-gitlab-*` test file and nothing in the dispatch says otherwise; name the CI-wiring gap as a
    Follow-up (`SKILL.md` §4) only when you are genuinely unsure it belongs in this Task's own scope.
    **The glob-vs-named-job split itself is a known, tracked gap, not settled convenience** — folding
    every `tests/*.test.sh` file under one glob the way `mcp-gitlab-test` already does is its own
    separate Task (#328); do not attempt that unification inside an unrelated Task's scope.
* Do not create a competing test harness or pull in an external framework on your own initiative — the
  one described above already exists and is the project's answer.

## Quality gate & proof of work

* Cheap leg (`manifesto.md` §7, `.claude/workflow_overrides.md` §5): there is no compiler and no lint
  gate — the **drift guard** is the mechanical gate, and that override scopes it to commits that touch
  `.claude/`, the only tree it can report on. A change confined to `core/`, `stack/`, `tooling/`,
  `tests/`, `docs/` or `README.md` has no cheap leg to run from this guard alone. When it applies, run
  it from the repo root, from source: `sh tooling/instructions-drift.sh`. Clean-success signature:
  `OK: vendored hashes and file list match .claude/instructions.yml`.
* **For a change under `tooling/mcp-gitlab/**` or `tests/**`: run the test file(s) your change touches
  or that exercise the module you changed** (`sh tests/mcp-gitlab-<module>.test.sh`, or the specific
  file(s) your Task added/modified), from the repo root, before handoff — this is this project's
  closest analogue to a per-commit compiler/lint bar for that surface, even though it is not literally
  the drift guard. A red test here is exactly as blocking as a red drift guard.
* Do not invent a shellcheck / markdown-lint / ESLint command — none is wired in this repo, and
  asserting a gate that does not run is worse than admitting there is none.
* **Known noise on a Windows checkout (pointer, do not restate):** the CRLF caveat — why the guard
  reports per-file `FAILED` here for reasons unrelated to your change, and what to run instead — lives
  with the gate command itself, in `.claude/project_params.md` §4. Read it there before reporting a
  red guard as a finding.
* Proof of work this project demands (`.claude/workflow.md` §5, `.claude/project_params.md` §4): the MR
  iid, the pipeline id and its status, the drift-guard output line for any change touching `.claude/`,
  and the relevant `tests/*.test.sh` output line(s) for any change touching `tooling/mcp-gitlab/**` or
  `tests/**`.

## Repository workflow (SKILL §7)

* The workflow contract here is three files, read as one: `.claude/workflow.md` (the vendored
  methodology), `.claude/workflow_overrides.md` (this repo's deviations, which always win) and
  `.claude/project_params.md` (its values). Task branches are `task/<iid>-<slug>`, handoff is
  `handoff::done` added to your own Task (additive only), and the Draft MR targets `master`.
* The concurrency model (worktree-isolated or serialized) is a **value**, recorded once in
  `.claude/project_params.md` §3 — read it there rather than assuming a shape. Whichever mode is in
  force, every checkout of this repository shares one `.git/config`, so the discipline is the same:
  never `git config user.*`, never `git remote set-url`; identity and push credential go inline, per
  invocation (`field-notes.md` §7).

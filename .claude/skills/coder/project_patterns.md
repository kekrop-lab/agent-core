# Coder — Project Patterns (agent-core / instructions repo)

Project-specific instances for the Coder role in **this** repo — the layered-instructions source
itself. Swap point: replace THIS file only on reuse; the behavioral contract in `SKILL.md` stays
untouched.

The Coder **is** dispatched here. What it implements is not application code but the repo's own
artifacts: the instruction text under `core/` and `stack/<name>/`, the shell under `bootstrap.sh` and
`tooling/*.sh`, the Node MCP server under `tooling/mcp-gitlab/`, the repository's own table-driven test
suite under `tests/`, and this project's own per-project files. Several of `SKILL.md`'s stack-shaped
rules therefore have no single-language counterpart here — they are answered below per surface
rather than with one invented blanket answer.

<!-- id: target-language-and-toolchain -->
## Target language & toolchain

* Language: **Markdown** (the instruction content — the actual product), **POSIX sh/Bash**
  (`bootstrap.sh`, most of `tooling/*.sh`, most of `tests/*.test.sh`), and **Node.js/CommonJS**
  (`tooling/**/*.cjs` — every `.cjs` file anywhere under `tooling/`, the GitLab MCP server included
  (`tooling/mcp-gitlab/**/*.cjs`) as well as `tooling/hooks/*.cjs` and the sibling helper scripts
  directly under `tooling/`; `tests/**/*.cjs` — the `.cjs` test harnesses/fixtures). These globs are the
  rule, not a snapshot of today's tree — read them, never a name list, when you need to know what
  counts as Node/`.cjs` surface here. No Java, no JVM; the only `stack/<name>/` layer selected for this repo's
  own `.claude/` is `stack/docs` (see "Docs layer" below) — `stack/java/` is authored here for other people's projects, it is not a fact about
  this code.
* **Node has no package manager surface here.** There is no `package.json` anywhere in this repository
  and none is to be added: every `.cjs` file uses only Node's built-in modules, never a third-party
  dependency. Do not add one, and do not invent a `package.json`/lockfile on your own initiative — that
  is an architectural decision, not a Coder-side addition. `node` itself must be on `PATH` to run
  anything under `tooling/**/*.cjs` or `tests/**/*.cjs`.
* Build tool: **none.** There is no compile step for either the shell or the Node surface — a `.cjs`
  file is run directly, never bundled or transpiled.
* **An ad-hoc manual verification (a one-off `node`/shell invocation to reproduce or check something,
  not a committed test) never writes scratch output into the working tree** — a `mktemp -d` or this
  session's own scratchpad directory, per `core/field-notes.md#adhoc-verification`. A diagnostic-dump run (e.g.
  `--report-on-fatalerror` against `tooling/mcp-gitlab/`) additionally passes every redaction flag the
  runtime offers (`--report-exclude-env`), same section — the very surface `report-guard.cjs` protects
  in production is not something to reproduce unprotected by hand.
* Roots the Coder may touch (task permitting): `core/**`, `stack/**` (the vendored instruction content
  this repo authors for consumers); `tooling/**` (every shell script and every `.cjs` module, the whole
  `tooling/mcp-gitlab/` server included); `tests/**` (the repository's own table-driven oracle suite,
  including its fixtures — genuinely routine Coder work, see "Test stack for new code" below); plus
  `bootstrap.sh`, `README.md`, and the per-project files under `.claude/` listed below.
* **Off-limits: every vendored file under `.claude/` that `.claude/instructions.yml` lists**, and
  `.claude/instructions.yml` itself. Those are under the drift guard and are NEVER hand-edited — a hand
  edit changes the hash and turns the pipeline red. A fix for anything in them lands in `core/` or
  `tooling/` (the source), and reaches `.claude/` only through a deliberate `bootstrap.sh` re-run at a
  new pinned tag.
* **Editable under `.claude/` (per-project, not vendored, not in the manifest):** `AGENTS.md`,
  `workflow_overrides.md`, `project_params.md`, `module-lifecycle_overrides.md`, every
  `skills/*/project_patterns.md`, `commands/` files this project writes itself, and the git-ignored
  `agent_config.md` / `secrets/`. When in doubt, check `.claude/instructions.yml` — listed means
  off-limits.
* **Mostly not the Coder's, though not an absolute wall — touch only when your Task's scope names it:**
  `scripts/**` (the release/CI-publish tier, run by CI jobs on a tag or release-branch pipeline;
  routinely DevOps's/the Architect's surface per `project_params.md#quality-gate-commands` / `project_params.md#release-and-versioning`); `.gitlab-ci.yml` and other
  CI-owned config (though a Coder Task that adds a new test file routinely wires its own CI job in the
  same commit — see "Wiring a new test file" below); `adoption/**` (an entry often starts life mid-Task:
  the ordinary path is the `adoptionEntryText` answer in your own Task's report, left for the
  Tech-Writer's release-time pass to fold in — write the file directly only when your dispatch calls for
  an immediate consumer-facing note); `pom.xml` at the repository root (the published parent-POM
  artifact for the `stack/java/` layer, `AGENTS.md#global-directives`).

## Style & idiom

* **Portability is the correctness criterion in `core/`.** A `core/*` file ships verbatim into other
  people's repositories: it must carry no project-specific fact — no tracker host, no project id, no
  module name, no internal issue number, no lab-specific username. A fact that is true only here
  belongs in `stack/<name>/`, in a fill-in `<...>` placeholder in `core/templates/`, or in this repo's
  own per-project files. The Reviewer rejects a portability leak on sight. `tooling/mcp-gitlab/` ships
  the same way — it is vendored into consumers under `tooling` too — so the same rule binds it.
* Markdown: keep the surrounding file's conventions (line width, heading depth, bullet style). A section is
  **referenced by its stable anchor** (`<!-- id: slug -->` on its own line above the heading, referenced as
  `<file>.md#<slug>`), never by its `§N` number: the check-references CI job rejects a `§N` reference. The
  numbers stay in the headings for reading and are the contract a project's `workflow_overrides.md` is numbered by the vendored section it replaces;
  never delete or rename an anchor without auditing every reference to it.
* Shell: POSIX `sh` where the file's shebang says `#!/bin/sh` (most of `tooling/*.sh` and most of
  `tests/*.test.sh` — the drift guard itself deliberately depends on sh + coreutils + awk + git only
  (git is a hard dependency of its file-list check, which enumerates the vendored set via
  `git ls-files`, never a filesystem walk), no yq/python); a few test files need real bash features
  (here-strings, `local`) and say so with
  `#!/usr/bin/env bash` in their own shebang — e.g. `tests/sync-instructions-layers.test.sh`,
  `tests/bootstrap-target-resolution.test.sh`. `set -eu` (or `-euo pipefail` for bash) stays either way.
* Node/`.cjs`: CommonJS (`require`/`module.exports`), no build step, no third-party dependency (see
  "Toolchain" above). Follow the existing module shape in `tooling/mcp-gitlab/` — one file, one
  responsibility, a header comment stating what the module owns and what it deliberately does not; a
  new tool under `tools/` is auto-discovered by `server.cjs`'s own registry from that directory, never
  hand-registered a second place.
* Comments explain **why**, never what — and never by citing a tracker number **in a vendored `*.md`
  file** (`core/**/*.md`, `stack/**/*.md`, `tooling/**/*.md` — every `*.md` file anywhere under
  `tooling/`, recursively, not a fixed file list; today that scan only ever reaches the two
  `tooling/commands/*.md` files `bootstrap.sh` lands in a consumer's own `.claude/commands/`, because
  those are the only `*.md` files that currently exist under `tooling/`, but a future
  `tooling/<anything>/*.md` would be caught the same way): that surface is prose a consumer reads as
  contract, and an internal `#17` there resolves to nothing over there; state the reason instead. **A
  comment in vendored *code* — `.sh`/`.cjs` under `tooling/**` including `tooling/mcp-gitlab/**` — is
  explicitly allowed to cite one:** nobody proof-reads a shipped script as prose, the consumer just
  runs it, so an internal tracker number there costs the consumer nothing while giving the maintainer
  real defect provenance; this repo's own `scripts/check-task-numbers.sh` enforces exactly this axis
  (`*.md` only) and not the tree. This repository's own root-level `tests/*.test.sh` files are a
  further deliberate exception on top of that — they are never vendored (see "Wiring a new test file"
  below) and routinely cite the Task that added them, the same way this repo's own commit messages do.

## Exception idiom (coder/SKILL.md#code)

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

## Test stack for new code (coder/SKILL.md#test-coverage-policy)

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
    Follow-up (`coder/SKILL.md#scope`) only when you are genuinely unsure it belongs in this Task's own scope.
    **The glob-vs-named-job split itself is a known, tracked gap, not settled convenience** — folding
    every `tests/*.test.sh` file under one glob the way `mcp-gitlab-test` already does is its own
    separate Task (#328); do not attempt that unification inside an unrelated Task's scope.
* Do not create a competing test harness or pull in an external framework on your own initiative — the
  one described above already exists and is the project's answer.

## Quality gate & proof of work

* Cheap leg (`manifesto.md#commit-discipline`, `.claude/workflow_overrides.md#commit-discipline-override`): there is no compiler and no
  lint gate — run `sh scripts/cheap-gate.sh` from the repo root before every commit, whatever tree the
  change touches. It runs the drift guard (source copy) and the light CI checks (`check-task-numbers`,
  the CI-facts / script-API / MCP-matrix drift checks, `check-core-budget`, `check-references`, `check-contract-coverage`), all of them even after a
  failure. Clean-success signature (last line): `cheap-gate: OK (8/8 checks passed)`.
* **For a change under `tooling/mcp-gitlab/**` or `tests/**`: run the test file(s) your change touches
  or that exercise the module you changed** (`sh tests/mcp-gitlab-<module>.test.sh`, or the specific
  file(s) your Task added/modified), from the repo root, before handoff — this is this project's
  closest analogue to a per-commit compiler/lint bar for that surface, even though it is not literally
  the drift guard. A red test here is exactly as blocking as a red drift guard.
* Do not invent a shellcheck / markdown-lint / ESLint command — none is wired in this repo, and
  asserting a gate that does not run is worse than admitting there is none.
* **Known noise on a Windows checkout (pointer, do not restate):** the CRLF caveat — why the guard
  reports per-file `FAILED` here for reasons unrelated to your change, and what to run instead — lives
  with the gate command itself, in `.claude/project_params.md#quality-gate-commands`. Read it there before reporting a
  red guard as a finding.
* Proof of work this project demands (`.claude/workflow.md#commit-discipline`, `.claude/project_params.md#quality-gate-commands`): the MR
  iid, the pipeline id and its status, the drift-guard output line for any change touching `.claude/`,
  and the relevant `tests/*.test.sh` output line(s) for any change touching `tooling/mcp-gitlab/**` or
  `tests/**`.

## Repository facts

* Task branches are `task/<iid>-<slug>`, handoff is `handoff::done` added to your own Task (additive
  only), and the Draft MR targets `master`. The workflow trio (`.claude/workflow.md`,
  `.claude/workflow_overrides.md`, `.claude/project_params.md`) is the Architect's and a human's
  reference, not a start read.
* The concurrency model (worktree-isolated or serialized) is a **value**, recorded once in
  `.claude/project_params.md#branching-and-concurrency` — read it there rather than assuming a shape. Whichever mode is in
  force, every checkout of this repository shares one `.git/config`, so the discipline is the same:
  never `git config user.*`, never `git remote set-url`; identity and push credential go inline, per
  invocation (`field-notes.md#git-identity-and-workdir-isolation`).

## Authoring reading — read before touching these surfaces

* **Before changing `tooling/hooks/`, `tooling/mcp-gitlab/` or a shell/Node script that authenticates against
  GitLab, read TOOL-HOOKRT-1..9 and TOOL-CRED-1..3 (`docs/tooling/`):** how a dispatched sub-session's hooks run (from the main
  checkout, never your worktree), why a hook or MCP-server edit takes effect only from the next session and
  is proved by a direct subprocess run, and the `curl -K` shapes that keep a token off argv.
* **Before editing `core/**/*.md`, `stack/**/*.md` or `tooling/**/*.md`, read the facts PROC-AUTH-1 to PROC-AUTH-9 (`docs/process/instruction-authoring.md`):**
  rules not rationale, no tracker numbers in a vendored `*.md`, mechanics belong to what implements them.
* **A new CI job** is declared in `scripts/registry/ci-job-facts.json` (the CI job registry, `docs/ci/registry.md`); **a new script that reaches
  the GitLab API on its own** in `scripts/registry/script-api-facts.json` (the script-api registry, TOOL-SAPI-1). Neither lives in
  `project_params.md` any more; `check-ci-params-drift` / `check-script-api-facts-drift` read them there.

## Docs layer (`stack/docs`)

* The fact files under `docs/` are owned by the Tech-Writer alone. **Never edit a
  fact file**; a needed fact change is handed back to the Architect for a Tech-Writer round.
* `docs/facts.lock` is script-owned, never hand-edited: after adding a test that names a fact, run
  `node .claude/stack/docs/tooling/docs-facts.cjs accept <ID>` so the new reference is in the lock.
* Look facts up with `node .claude/stack/docs/tooling/docs-facts.cjs toc` / `find <terms>` / `show <ID>`
  instead of reading `docs/` wholesale.
* A `kind::bug` fix adds at least one new test under `tests/` that references the violated fact.

## Size limits: never trim to fit (PROC-AUTH-10, PROC-AUTH-11)

* Never remove or shorten existing instruction text on your own initiative to fit a size limit (a `check-core-budget` core budget,
  a tool-description or hook-text ceiling in `scripts/core-budgets.json`, or any other size ceiling), and never raise a limit on your own.
* When your change hits a limit, stop and ask through a handoff question (`handoff_signal` with `kind: "question"`). State: which limit,
  the measured size against it, what you are adding and why it needs the room, and what could be cut instead, quoted, if anything. The user decides.
* Splitting an oversized fact into several facts with every sentence kept is the docs layer's prescribed fix (`docs-facts.md#limits`)
  and needs no question; dropping or shortening a fact's content to fit the fact body limit is trimming and needs the user.

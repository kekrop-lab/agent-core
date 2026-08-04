# Coder — Project Patterns (agent-core / instructions repo)

Project-specific instances for the Coder role in **this** repo — the layered-instructions source
itself. Swap point: replace THIS file only on reuse; the behavioral contract in `SKILL.md` stays
untouched.

The Coder **is** dispatched here. What it implements is not application code but the repo's own
artifacts: the instruction text under `core/` and `stack/<name>/`, the shell under `bootstrap.sh` and
`tooling/*.sh`, and this project's own per-project files. Several of `SKILL.md`'s stack-shaped
sections therefore have no counterpart here — they are answered below with an explicit N/A rather than
an invented one.

## Target language & toolchain

* Language: **Markdown** (the instruction content — the actual product) and **POSIX sh/Bash**
  (`bootstrap.sh`, `tooling/*.sh`). No Java, no JVM, no `stack/<name>/` layer selected for this repo's
  own `.claude/` — `stack/java/` is authored here for other people's projects, it is not a fact about
  this code.
* Build tool: **none.** There is no compile step and no build command to run.
* Roots the Coder may touch (task permitting): `core/**`, `stack/**`, `tooling/**`, `bootstrap.sh`,
  `README.md`, `docs/**`, and the per-project files under `.claude/` listed below.
* **Off-limits: every vendored file under `.claude/` that `.claude/instructions.yml` lists.** Those are
  under the drift guard and are NEVER hand-edited — a hand edit changes the hash and turns the
  pipeline red. A fix for anything in them lands in `core/` or `tooling/` (the source), and reaches
  `.claude/` only through a deliberate `bootstrap.sh` re-run at a new pinned tag. This is the
  contribution rule the whole repo exists to enforce (`README.md` "Contribution rule"); breaking it
  here, in the source repo itself, is the worst possible place to break it.
* **Editable under `.claude/` (per-project, not vendored, not in the manifest):** `AGENTS.md`,
  `workflow_overrides.md`, `project_params.md`, `module-lifecycle_overrides.md`, every
  `skills/*/project_patterns.md`, `commands/` files this project writes itself, and the git-ignored
  `agent_config.md` / `secrets/`. Those three seam files are seeded once by `bootstrap.sh` and then
  owned here — they are deliberately outside the drift guard, unlike the vendored `workflow.md` and
  `module-lifecycle.md` (the latter is not on disk here yet — one-tag lag, `AGENTS.md` Part 2 §4). When
  in doubt, check `.claude/instructions.yml` — listed means off-limits. **That list is closed**: a
  file under `.claude/` that is absent from both the list and the manifest is NOT editable by default.
* **Two such files exist, and both are explicit exceptions.** `.claude/instructions.yml` is never in
  the manifest (it *is* the manifest) and is **never hand-edited**: `bootstrap.sh` generates it at
  vendoring time, and editing it to make a hash match legitimises a local edit of a vendored file —
  it disables the drift guard as a mechanism, which is the exact failure this repository exists to
  prevent. `.claude/settings.json` (hooks, permissions) is a genuine per-project file, but it changes
  only on a task that names it, never as a side effect of other work.

## Style & idiom

* **Portability is the correctness criterion in `core/`.** A `core/*` file ships verbatim into other
  people's repositories: it must carry no project-specific fact — no tracker host, no project id, no
  module name, no internal issue number, no lab-specific username. A fact that is true only here
  belongs in `stack/<name>/`, in a fill-in `<...>` placeholder in `core/templates/`, or in this
  repo's own per-project files. The Reviewer rejects a portability leak on sight.
* Markdown: keep the surrounding file's conventions (line width, heading depth, bullet style). Section
  numbers in `core/workflow.md` (§1-§12) and in each role's `SKILL.md` are **referenced by number** from
  other files — never renumber a section without auditing every reference to it. The same applies in
  reverse to a project's `workflow_overrides.md`: its sections are numbered by the vendored section they
  replace, never by their own sequence.
* Shell: POSIX `sh` where the file's shebang says `#!/bin/sh` (the drift guard deliberately depends on
  sh + coreutils + awk only, no yq/python); `set -eu` (or `-euo pipefail` for bash) stays.
* Comments explain **why**, never what — and never by citing a tracker number. A vendored script's
  comments ship to consumers where an internal `#17` means nothing; state the reason instead.

## Exception idiom (SKILL §3)

* N/A as a language construct — there are no exceptions to throw. The fail-fast equivalent in the
  shell scripts here is: validate every precondition up front, `echo "ERROR: <what exactly was
  violated>" >&2` naming the offending path/value, and `exit 1`. `set -eu` must not be weakened to
  paper over a failing command; where a non-zero exit is genuinely expected (e.g. `find` on an absent
  directory) it is neutralized explicitly and the reason is commented.

## Test stack for new code (SKILL §6)

* N/A — there is **no test framework in this repo**, no unit-test tree, and no QA role dispatched here
  to own legacy coverage. Do not create a test harness on your own initiative; if a change ever
  warrants one (e.g. a non-trivial `bootstrap.sh` feature), STOP and raise it — that is an Architect
  decision, not a Coder-side addition.
* The closest thing to an executable check is the drift guard below, plus exercising `bootstrap.sh`
  against a **scratch** target directory (never this repo's own `.claude/` in place).

## Quality gate & proof of work

* Cheap leg (`manifesto.md` §7, `.claude/workflow_overrides.md` §5): there is no compiler and no lint
  gate — the **drift guard** is the mechanical gate, and that override scopes it to commits that touch
  `.claude/`, the only tree it can report on. A change confined to `core/`, `stack/`, `tooling/`,
  `docs/` or `README.md` has no cheap leg to run. When it applies, run it from the repo root, from
  source: `sh tooling/instructions-drift.sh`. Clean-success signature:
  `OK: vendored hashes and file list match .claude/instructions.yml`.
* Do not invent a shellcheck / markdown-lint command — none is wired in this repo, and asserting a
  gate that does not run is worse than admitting there is none.
* **Known noise on a Windows checkout (pointer, do not restate):** the CRLF caveat — why the guard
  reports per-file `FAILED` here for reasons unrelated to your change, and what to run instead — lives
  with the gate command itself, in `.claude/project_params.md` §4. Read it there before reporting a
  red guard as a finding.
* Proof of work this project demands (`.claude/workflow.md` §5, `.claude/project_params.md` §4): the MR
  iid, the pipeline id and its status, and — for any change touching `.claude/` — the drift-guard
  output line.

## Repository workflow (SKILL §7)

* The workflow contract here is three files, read as one: `.claude/workflow.md` (the vendored
  methodology — until the next self-re-vendor read the source copy `core/workflow.md`),
  `.claude/workflow_overrides.md` (this repo's deviations, which always win) and
  `.claude/project_params.md` (its values). Task branches are `task/<iid>-<slug>`, handoff is
  `handoff::done` added to your own Task (additive only), and the Draft MR targets `master`.
* The concurrency model (worktree-isolated or serialized) is a **value**, recorded once in
  `.claude/project_params.md` §3 — read it there rather than assuming a shape. Whichever mode is in
  force, every checkout of this repository shares one `.git/config`, so the discipline is the same:
  never `git config user.*`, never `git remote set-url`; identity and push credential go inline, per
  invocation (`field-notes.md` §7).

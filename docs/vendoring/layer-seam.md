### VEN-SEAM-1 — The core layer is the project-agnostic behavioural contract copied verbatim into every consumer
- **kind:** info

`core/` holds the manifesto, one `SKILL.md` per role (architect, coder, devops, qa, reviewer, runner, tech-writer), `field-notes.md` (portable GitLab, git and Claude Code operating mechanics), `workflow.md` (the portable workflow methodology, carrying no project facts), `templates/` and `commands/`. It states how a role behaves, never which stack or project it works on.
Per-role dispatch definitions `core/agents/<role>.md` are generated, never hand-edited; there is no `architect.md` there because the Architect is never a sub-agent.

### VEN-SEAM-2 — Core templates are skeletons that are seeded out and filled in, never edited in place
- **kind:** info

`core/templates/` holds skeletons for the project-specific files the portable layer references but cannot ship filled in: `workflow_overrides.md`, `project_params.md`, `project_patterns/<role>.md` and `AGENTS.md` (seeded by `bootstrap.sh`), plus `agent_config.md` (copied by hand).
The templates themselves are vendored like any other core file, under `.claude/templates/`, and are drift-guarded.

### VEN-SEAM-3 — Core commands are portable prose that lands under .claude/commands/
- **kind:** info
- **depends:** PROC-PLATFORM-11

`core/commands/` ships `dispatch.md`, `close.md`, `turnkey.md` and `release-turnkey.md` (the four human gates of orchestrated dispatch; each is a short pointer, what a gate authorizes lives once in the Architect core), `onboard.md` (a one-time interview that fills `project_params.md`, the seven `project_patterns.md` files and `AGENTS.md` Part 2 section 1) and `neighbour.md` (how the Architect talks to a neighbouring project, PROC-PLATFORM-11).
They ship with core, not tooling, because they are prose, not machinery, and land at `.claude/commands/` through the ordinary `core/` prefix strip.

### VEN-SEAM-4 — The tooling layer is the executable layer vendored unconditionally with core
- **kind:** info
- **depends:** VEN-ROW-1

`tooling/` ships executable files, not prose: `apply.sh`, `instructions-drift.sh`, `sync-instructions.sh`, `provision-tracker.sh`, `provision-identities.sh`, `milestone-reconcile.sh`, `closing-keyword-guard.sh`, `post-mr-note.sh`, the hooks under `tooling/hooks/`, the Claude Code mods under `tooling/mods/` and the slash commands `sync-instructions.md` and `sync-instructions-turnkey.md`.
It is vendored into `.claude/tooling/` under the same manifest and the same drift guard as prose layers, so the tooling cannot drift per consumer. Its two carve-outs: `tooling/commands/*` lands at `.claude/commands/` and `tooling/mods/*` at `.claude/skills/` (VEN-ROW-1).

### VEN-SEAM-5 — Stack layers carry stack facts and reach roles through a generic index
- **kind:** info

`stack/<stack>/` is stack-specific but project-agnostic (`stack/java/` holds the Maven, JUnit5 and AssertJ conventions). A consumer selects it in `--layers`, not through a pointer in a core `SKILL.md`: core is copied verbatim and cannot carry a consumer-specific reference without drifting.
Each stack ships a machine-facing `index.md` (a bare role to file routing table that every role's `SKILL.md` reads generically, naming no stack) and a human-facing `README.md` that is never auto-read. A role's `project_patterns.md` stays per-project for facts the stack cannot know.

### VEN-SEAM-6 — The stack/modules layer is the opt-in module lifecycle, not a stack
- **kind:** info

`stack/modules/` has the shape of a stack layer but delivers the module lifecycle (one change is one module, Active or Frozen, Bucket A or Bucket B review closure): one file per role plus a project-owned override file that always wins.
A project without modules never selects it and receives no module text at all.

### VEN-SEAM-7 — The stack/docs layer is the opt-in documentation contract
- **kind:** info
- **depends:** UI-WEB-142

Selecting `stack/docs` vendors the fact-format contract, the checker script and the impact hook, wires the hook into `.claude/settings.json`, seeds the project-owned `.claude/docs-facts.json` once and adds the blocking `docs-facts-check` job to the managed block of `.gitlab-ci.yml`. The job runs on every pipeline but the on-demand pipeline of UI-WEB-142, where its `rules:` are the exclusion rule and `- when: on_success`.
Deselecting it removes all of that except the seeded config. A project that does not select it receives no file, hook, CI job or config from this layer.

### VEN-SEAM-8 — The report-publishing host is an instance prerequisite, not a layer
- **kind:** info
- **depends:** REP-HOST-1, REP-HOST-11

There is no report-host layer, because it would force an unanswerable question (which repository owns infrastructure vendored nowhere in particular). A report host is documented as an instance prerequisite (facts REP-HOST-1 to REP-HOST-11), the same category as the runner's `config.toml`, and is never vendored.
`bootstrap.sh` stamps a `*.conf` file with a VENDORED header (nginx has no HTML comment syntax); that is generic.

### VEN-SEAM-9 — A layer ships its own CI jobs as top-level files under its ci/ directory
- **kind:** info
- **depends:** TOOL-ROOT-17

Any layer (`core/ci/*.yml`, `tooling/ci/*.yml`, `stack/<name>/ci/*.yml`) may ship CI job fragments directly under its own `ci/` directory. They are copied like every other file of the layer (covered by the manifest and the drift guard) and additionally spliced into the agent-core managed block of `.gitlab-ci.yml`, verbatim except for the explicit root-anchor token of TOOL-ROOT-17.
No layer name is hardcoded in `bootstrap.sh` for this: the mechanism walks whichever layers `--layers` selects. Every runnable job a fragment defines must be namespaced `<layer-basename>-` (for example `java-verify` in `stack/java/ci/`).

### VEN-SEAM-10 — A fragment job extends a project-owned hook named .<job>-project
- **kind:** info

A job-level `variables:` default cannot express a `services:` entry or an extra `rules:`/`tags:` list, and the managed block regenerates the fragment verbatim. So a fragment's job `<job>` extends a hidden job `.<job>-project` that lives outside the managed block, in the consumer's own part of `.gitlab-ci.yml`, where it is theirs to fill in.
Renaming a hook later is a breaking change to the layer contract: it detaches every consumer's filled-in hook, and GitLab then fails loudly on the unresolved `extends:` target.

### VEN-SEAM-11 — A missing project-owned CI hook is seeded once as a no-op stub and never again
- **kind:** req

When a selected layer's fragment `extends:` a dot-prefixed `.<job>-project` hook that is not defined in the consumer's own `.gitlab-ci.yml`, `bootstrap.sh` seeds `.<job>-project:` with `  variables: {}` there, with a comment saying it is project-owned (a bare `{}` is rejected by GitLab CE CI Lint, "config can't be blank").
A repeat run never duplicates it and a hand-filled hook survives verbatim. The hook name is read from the fragment's own `extends:` line, never hardcoded. Presence is checked only in the consumer's own file, never through an `include:` chain: a hook moved into an included file is re-seeded and the duplicate key fails GitLab lint loudly.

### VEN-SEAM-12 — The adoption directory is not a layer and is never vendored
- **kind:** info

`adoption/v<X.Y.Z>.md` (one file per release that asks something of a consumer; a missing file means the release asks nothing; `adoption/README.md` is the format spec) sits at the repository root, outside every layer tree.
That makes "not vendored" true by construction: the copy loop maps every file of a selected layer to `.claude/<layer-path>` with no path-level exclusion, so a directory under a layer would be vendored and drift-guarded in every consumer. The notes are read directly from the tag's own tree, which the sync path has already cloned.

### VEN-SEAM-13 — apply.sh prints the adoption notes of the version range it applies
- **kind:** req
- **depends:** VEN-SYNC-22

`apply.sh` collects every `adoption/vX.Y.Z.md` strictly newer than the target's previous pin and up to and including the tag being applied, oldest first, and prints them to stdout between `ADOPTION_NOTES_BEGIN_MARKER` and `ADOPTION_NOTES_END_MARKER`, only once there is something to commit.
A first vendor with no previous pin, and an idempotent re-press where the pin already equals the tag, both print nothing. A caller that reports for a bump merge request gives the earlier pin itself (VEN-SYNC-22): the range then starts there and is printed with or without a commit.

### VEN-SEAM-14 — Project-specific content is never vendored and is seeded once from templates
- **kind:** info

Per-project and never vendored: the project-context part of a consumer's `AGENTS.md`, `workflow_overrides.md`, `project_params.md`, `module-lifecycle_overrides.md` (only with the modules layer), each role's `project_patterns.md`, the root `CLAUDE.md` (seeded directly, there is no template for two fixed lines) and the git-ignored `agent_config.md`.
This repository carries no opinion on a project's module map, tracker host or release mechanics; it carries only what is true across every consumer.

### VEN-SEAM-15 — No fenced `bash` block of a shipped slash command is denied by a wired Bash PreToolUse hook
- **kind:** req

The command files are every `.md` directly under `core/commands/` and `tooling/commands/`, found by glob so a new command is covered with no list to edit. Each fenced `bash` block is extracted in order, `$ARGUMENTS` is replaced by a benign literal, and the block is fed as a Bash tool payload to `glab-identity`, `bash-host-guard`, `gitlab-fence`, `commit-message-guard`, `commit-identity-guard` and `git-bans-guard`.
Any `"permissionDecision":"deny"` on a hook's stdout fails the check (the exit code is no signal). This proves what those hooks catch, not that a command never calls `glab` or `curl`: a call nested in a `$(...)` substitution is invisible to the tokenizing guards by design.

### VEN-SEAM-16 — A shipped slash command contains no exclamation mark directly followed by a backtick
- **kind:** req

Claude Code's slash-command preprocessor expands that two-character sequence as a bash-execution directive while loading the file, before any of it is read as instructions; it aborted an invocation once. Every line of every `.md` directly under `core/commands/` and `tooling/commands/` is scanned, prose included, and a hit is reported with file, line number and text.
Only that directive is linted: `$ARGUMENTS` substitutions and `@path` references are not.

### VEN-SEAM-17 — The stack/docs contract states what a fact may contain
- **kind:** req
- **depends:** VEN-SEAM-7

`stack/docs/docs-facts.md` has a section with the anchor `fact-content` that states, normatively, what a fact may contain: a functional requirement of the system as it is when the change carrying it merges, naming at most the public surface it is about. The section also says how duplicate and analogous requirements are written.

### VEN-SEAM-18 — The Tech-Writer and the Reviewer apply the fact-content rules
- **kind:** req
- **depends:** VEN-SEAM-17

The Tech-Writer reads the `fact-content` section whenever it edits a fact file. On every merge request whose diff changes a fact file the Reviewer checks each added or edited fact against it, and a violation is a finding owned by the fact.
Where the docs layer is selected, `docs/` holds facts only: no decision record and no verification record.

### VEN-SEAM-24 — The QA role references facts from its tests, never edits a fact file and searches the docs through the search commands
- **kind:** req

Where the docs layer is selected, the QA role references facts from the tests it writes under the test-coverage and lock-file rules, and only from files matching the project's `testPaths`. It runs `accept <ID>` for the test references its own tests add, as the Coder does.
It never edits a fact file: a needed fact change is handed back. On a bug Task each new test reference names a fact listed in the Task's Facts field. Behaviour questions are answered through the search commands.

### VEN-SEAM-19 — The fact-content section excludes history, inventories and interface detail from a fact
- **kind:** req
- **depends:** VEN-SEAM-17

The section forbids in a fact a tracker reference, a date, history, a test-file name, a derived inventory and interface detail, and names the in-code documentation as the home of interface detail. It states that `check` enforces only the mechanical part of these rules and that the rest is the Tech-Writer's duty and the Reviewer's judgement.

### VEN-SEAM-20 — A workflow override file has two section forms, replace and amend, and the project file wins in both
- **kind:** info
- **depends:** VEN-SEAM-14

`workflow_overrides.md` is project-owned and wins over the vendored workflow where it speaks. Its sections are numbered by the vendored section they act on, and a section takes one of two forms, told apart by its heading.
A heading `## N.` with no marker is the replace form, the default: the section replaces vendored section N wholesale, and no unnamed rule of N survives. A file written before the amend form existed keeps its meaning, because every unmarked section stays a replacement.

### VEN-SEAM-21 — A section headed with the amend marker changes only the points it states, each as Replaces or Adds
- **kind:** info
- **depends:** VEN-SEAM-20

A heading `## N. (amend)` changes only the points the section states. The marker stands directly after the number and a title may follow it (`## N. (amend) <title>`). Every point of vendored section N that the section does not state stays in force verbatim.
Inside the section every point opens with its action: `Replaces <name>:` for a vendored point, `Adds:` for a new point.

### VEN-SEAM-22 — A Replaces point names a vendored point unambiguously and a missing name is a HALT
- **kind:** info
- **depends:** VEN-SEAM-21

`Replaces <name>:` names the vendored point by the leading bold phrase of the vendored bullet or by quoting its first words.
When the point named by a `Replaces` does not exist in vendored section N, the reading role HALTs and reports the missing name; it never guesses which point was meant and never reads the point as an addition.
An `Adds:` point never names a vendored point.

### VEN-SEAM-23 — A project writes an override as an amend section when it keeps the rest of the vendored section
- **kind:** info
- **depends:** VEN-SEAM-20, VEN-SEAM-21

An override written as a partial edit ("vendored section N applies, except ...") under an unmarked heading is read as the replace form, which drops the rest of N. The partial edit takes the amend heading instead, with a `Replaces <name>:` or `Adds:` opening on each point.

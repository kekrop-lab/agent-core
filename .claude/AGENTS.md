# agent-core Guidelines

This file is the **always-loaded contract** and the project entry point. It imports the portable
behavioral core (`manifesto.md`, inlined as **Part 1**) and itself holds this project's context
(**Part 2**).

**This repo is its own first consumer (dogfood, #9).** `agent-core/instructions` is the **source** of
the layered instructions every other project vendors — but it also runs Claude Code sessions against
itself, so it needs the same `.claude/` workspace any consumer needs. The seam below is therefore
recursive by construction, and deliberately so:
* **VENDORED, not hand-copied** — every file listed in `.claude/instructions.yml` is synced from **this
  very repository**, at a **pinned tag**, via `bootstrap.sh --target . --layers
  core,tooling --tag vX.Y.Z --source-url https://gitlab.com/kekrop-lab/agent-core/instructions.git` —
  the exact same command any other consumer runs, just pointed at itself.
  **Local edits to any of these files are prohibited and CI-enforced** by the `instructions-drift` job
  (bootstrap's managed block in `.gitlab-ci.yml`, running the vendored
  `.claude/tooling/instructions-drift.sh`): any hand edit changes the hash and turns the pipeline red. A
  broken or ambiguous instruction found here is fixed in `core/` (the actual source, one directory up
  from `.claude/`) and reaches this repo's own `.claude/` only through the next deliberate
  `bootstrap.sh` re-run at a new tag — never by patching `.claude/*` directly. See `README.md`
  "Contribution rule".
* **Project-specific, rewritten per project** — this file's own project context (Part 2), every role's
  `project_patterns.md`, and the project-owned halves of the two vendored seams (`workflow_overrides.md`
  + `project_params.md`, #workflow-contract below; `module-lifecycle_overrides.md` — see #module-lifecycle), plus the
  git-ignored `agent_config.md`, stay per-project; they are never vendored, even though "the project"
  and "the vendoring source" happen to be the same repository here.

Exactly one `stack/<name>/` layer is selected for this repo's own `.claude/`: **`stack/docs`** (the
doc-first layer; `.claude/instructions.yml` lists it, `.claude/docs-facts.json` configures it, and `docs/`
holds only governed fact files). `stack/java/` and the opt-in `stack/modules/` are NOT selected — this is
a markdown + bash project with no Java source and no modules.

## Document Map & Rule Routing

| Kind of content | Home |
|---|---|
| AI behavior / process (how the agent works) | `manifesto.md` — Part 1 (imported here) |
| Global invariant (applies to this whole repo) | `AGENTS.md#global-directives` |
| Module lifecycle (opt-in `stack/modules` layer — not selected here) | `module-lifecycle_overrides.md#applicability-override`: "no modules — not applicable" (not imported; a record) |
| Workflow methodology (taxonomy, lifecycle, gates, dispatch, release) | `workflow.md` — vendored |
| A deviation from that methodology | `workflow_overrides.md`, numbered by the section it replaces — it always wins |
| A project coordinate (host, id, labels, gate commands, identities) | `project_params.md` — a `<...>` left unfilled there is a HALT |
| The layer seam, `bootstrap.sh` mechanics | `docs/vendoring/` facts (`VEN-SEAM-*`, `VEN-BOOT-*`) — read on demand, not restated here |
| The contribution rule | `README.md` — read on demand, not restated here |
| Rules specific to one role | that role's `project_patterns.md` under `.claude/skills/<role>/` |

---

@manifesto.md

---

## Part 2: Project Context & Patterns (agent-core / instructions)

<!-- id: global-directives -->
**1. GLOBAL DIRECTIVES**
* **Domain:** this repository IS the portable, layered instructions source for the kekrop agent
  ecosystem (`core/` + `stack/<name>/` + `bootstrap.sh`). It has no application code and no compiled
  artifacts of its own logic. Its "product" is still overwhelmingly markdown text plus one bash script,
  consumed by other repositories via `bootstrap.sh`. **The one deliberate exception, since Task #107:**
  a single `pom.xml` at the repository root — a `pom`-packaging **parent POM**, published to Maven
  Central (`org.kekrop.agent-core:agent-core-parent`, under its own version) by the `publish-maven-parent` CI job on a
  `vX.Y.Z` tag pipeline — so a Java-stack consumer resolves the build configuration
  `stack/java/build-gates.md` documents (compiler gate, surefire/failsafe, JaCoCo, the
  `${revision}`/flatten-maven-plugin convention) as an artifact instead of transcribing it by hand
  (`stack/java/maven-parent.md` is the consumer-facing contract). **The boundary stays exact:** this
  repository has no Java *source code*, no reactor, no per-module package-naming rule of its own — the
  parent POM is markdown-adjacent tooling for a layer this repo *authors for others*, published the
  same way `install.sh` is (a generated artifact of the release pipeline, not hand-maintained state).
  This repository carries no list of its consumers — that information lives in each consumer's own
  docs, never here.
* **STRICT LANGUAGE CONTRACT:** unchanged from the portable core (`manifesto.md#communication-language`) — English only for
  every file, commit message, and doc comment. There is no project-specific exception here.
* **Stack:** Markdown (the instruction content itself) + Bash (`bootstrap.sh`, `tooling/*.sh`), plus the
  one published `pom.xml` above. No Java source, no multi-module reactor, no per-module
  package-naming rule — those facts belong to `stack/java/`, a layer THIS repo authors for others to
  vendor, not a fact about this repo's own (non-Java) code.
* **Contribution rule (pointer, do not restate):** instructions are never edited inside a consumer;
  a fix lands here, in `core/` or `stack/<name>/`, and reaches consumers only through a deliberate
  `bootstrap.sh` re-run at a new pinned tag. Full text: `README.md#contribution-rule`.
* **Which copy an agent obeys: `.claude/`, always.** Every instruction a role working here follows is
  the copy under `.claude/` — the text that has actually shipped to consumers. `core/` and
  `stack/<name>/` are entered only when they are the *subject* of the work (a Coder editing them),
  never as a source of rules to obey: treating the source tree as the contract would run this
  repository on instructions no consumer has yet, jumping the queue past the rule above. The rule is
  about which instruction *text* binds a role — running a script out of `tooling/` is a command, not an
  instruction source (`project_params.md#quality-gate-commands`).
* **This repository's own hooks run from `tooling/hooks/` (source), never `.claude/tooling/hooks/`
  (vendored) — why that is legitimate here and nowhere else in `.claude/` (#392).** `.claude/settings.json`
  is project-owned, never vendored (it is not in `.claude/instructions.yml`), so repointing it is not an
  edit to shipped instruction text at all. The distinction that makes this safe is exactly the one drawn
  above: `core/`/`stack/<name>/` are **prose a consumer reads as contract** — a rule nobody has shipped
  to them yet must never bind them, so that content stays pinned to the last vendored tag, no exception,
  including for this repository's own dogfooding sessions. A hook under `tooling/hooks/` **enforces**
  instead of **saying** — it is a command a session's tool calls run through, never a sentence a role
  reads and decides whether to follow. Running the stricter, not-yet-tagged version of a mechanical guard
  a hour after it is written does not make anyone obey an unshipped RULE; it only switches on a
  MECHANISM earlier, catching a mistake this session would otherwise make silently until the next
  deliberate re-vendor (the exact gap `tooling/check-hooks-wired.cjs` measured empirically in #391:
  `git-bans-guard.cjs`/`vendored-file-write-fence.cjs` wired in `.claude/settings.json` and absent from
  the vendored tree for two tags straight). This is why the source/vendored split is drawn at `tooling/`
  specifically and could never be drawn the same way for `core/`/`stack/<name>/`: there is no "run the
  unshipped rule a session-tool-call early" analogue for prose — a role either reads the vendored
  contract or it reads nothing, there is no third, stricter-but-earlier reading of a paragraph the way
  there is a stricter-but-earlier execution of a hook.
* **Tag / versioning policy (pointer, do not restate):** a consumer always vendors an explicit **tag**
  of this repository, never a branch tip (fact `VEN-BOOT-7`, the `--tag` flag). Cutting a new tag here — when, and which layer(s) changed — is recorded
  in `README.md`'s own version-facing sections and is the Architect's call (same *when*/*which number*
  split as a consumer's release checklist), not restated as a separate policy document here.

<!-- id: workflow-contract -->
**2. Tracker & the workflow contract**
* Self-hosted GitLab, same instance as every consumer. The coordinates themselves (host, project path,
  numeric id, default branch) are **not restated here** — they live in `.claude/project_params.md#tracker-coordinates`,
  their single source.
* The workflow contract is **three files, read as one** — the same vendored/project-owned seam the roles
  use (`SKILL.md` + `project_patterns.md`):
  * `.claude/workflow.md` — the **vendored** methodology: taxonomy, status lifecycle and
    handoff, branch-per-task, commit discipline and proof of work, the MR/merge gate, the `temp_md/`
    creation gate, durable documentation, agent identities, hooks, orchestrated dispatch, the release
    checklist. It updates by re-vendoring, like every other vendored file.
  * `.claude/workflow_overrides.md` — this repo's **deviations**, numbered by the vendored section each
    replaces. **Precedence is absolute: the override always wins**, wholesale, section by section.
  * `.claude/project_params.md` — this repo's **values**: tracker coordinates, label vocabulary, gate
    commands, merge strategy, document set of record, agent identities, hooks, release/versioning. A
    value still left as a `<...>` placeholder is a **HALT**, never a guess.
* Both project-owned files are filled-in worked examples of the shipped templates
  (`core/templates/workflow_overrides.md`, `core/templates/project_params.md`) — this repo being its own
  first consumer, they are simultaneously live contract and documentation.
* The former `docs/repo_rules.md` is **gone**: its process content became `core/workflow.md`, its <!-- check-references: allow -->
  deviations `.claude/workflow_overrides.md`, and its coordinates `.claude/project_params.md`. Since the
  `v1.7.0` re-vendor no vendored file names that path any more — the loaders, the role `SKILL.md` files
  and `manifesto.md#single-role-per-session` / `manifesto.md#workflow-authority` all point at the workflow trio directly.

**3. Role usage in this repo**
* All seven roles' `SKILL.md` are vendored (behavior is portable); which of them are actually
  dispatched here is settled by `.claude/workflow_overrides.md#dispatch-override` — **Coder**, **DevOps**, **Reviewer** and
  **Tech-Writer** are, **QA** is not, and **Runner** has run exactly once, for a one-off environment
  probe (#457), never for ordinary Task work.
* **Coder is genuinely dispatched here.** Its subject is simply not application code: it implements
  this repository's own artifacts — `core/`, `stack/<name>/`, `tooling/`, `bootstrap.sh` and the
  project's own files. The details (editable vs. off-limits paths, the gate, the idiom) live in
  `.claude/skills/coder/project_patterns.md`; they are not restated here.
* **QA is the one role marked "role not used in this repo"** — a markdown + shell repository offers
  no execution oracle to verify against. Its `project_patterns.md` says so explicitly, because the
  `qa/SKILL.md#start` fail-stop HALTs a role on a missing or empty `project_patterns.md`: an
  explicit stub is the only way to record "not used here" without blocking the role.
* **The `stack/docs` layer is on, so the fact files under `docs/` are the Tech-Writer's alone.** Only the Tech-Writer edits a
  fact file under `docs/`; every other role never edits one and looks facts up
  with `docs-facts.cjs toc` / `find` / `show` (the vendored path `.claude/stack/docs/tooling/docs-facts.cjs`).
  `docs/facts.lock` is not a fact file but script-owned: written only by `docs-facts.cjs init` / `accept`,
  never by hand; the Coder runs `accept <ID>` for the test references its own tests add.
  The route by Task kind is recorded in `.claude/workflow_overrides.md#dispatch-override`.

<!-- id: module-lifecycle -->
**4. Module lifecycle — an opt-in layer this repository does not select**
* The module lifecycle (Active/Frozen, Bucket A / Bucket B review closure) is the opt-in `stack/modules`
  layer, selected through `--layers` by a consumer whose source tree has modules; a project without
  modules receives no module text at all. Nothing of it is imported here.
* **This repository's answer is one line: module-lifecycle_overrides.md#applicability-override — not applicable, there are no modules here.** Nothing is
  ever frozen, no reviewer mandate is narrowed, no `module::*` label exists. That answer is recorded in
  `.claude/module-lifecycle_overrides.md` (project-owned, not imported) and by `"noModules": true` in
  `.claude/mcp-gitlab-config.json`; do not select the layer for this repository.

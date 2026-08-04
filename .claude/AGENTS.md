# agent-core Guidelines

This file is the **always-loaded contract** and the project entry point. It imports the portable
behavioral core (`manifesto.md`, inlined as **Part 1**) and this repository's module-lifecycle override
(`module-lifecycle_overrides.md`, inlined as **Part 3**), and itself holds this project's context
(**Part 2**).

**This repo is its own first consumer (dogfood, #9).** `agent-core/instructions` is the **source** of
the layered instructions every other project vendors — but it also runs Claude Code sessions against
itself, so it needs the same `.claude/` workspace any consumer needs. The seam below is therefore
recursive by construction, and deliberately so:
* **VENDORED, not hand-copied** — every file listed in `.claude/instructions.yml` is synced from **this
  very repository**, at a **pinned tag** (`v1.6.0` today), via `bootstrap.sh --target . --layers
  core,tooling --tag v1.6.0 --source-url https://gitlab.com/kekrop-lab/agent-core/instructions.git` —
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
  + `project_params.md`, §2 below; `module-lifecycle_overrides.md`, Part 3 — see §4), plus the
  git-ignored `agent_config.md`, stay per-project; they are never vendored, even though "the project"
  and "the vendoring source" happen to be the same repository here.

`stack/<name>/` layers (e.g. `stack/java/`) are NOT selected for this repo's own `.claude/` — this is
a markdown + bash project, no stack layer applies.

## Document Map & Rule Routing

| Kind of content | Home |
|---|---|
| AI behavior / process (how the agent works) | `manifesto.md` — Part 1 (imported here) |
| Global invariant (applies to this whole repo) | `AGENTS.md` Part 2 §1 |
| Module lifecycle & review-closure process | `module-lifecycle.md` §0-§5 — vendored (until the next re-vendor read the source copy `core/module-lifecycle.md`) |
| A deviation from that model | `module-lifecycle_overrides.md`, numbered by the section it replaces — it always wins. Here: §0, "no modules — not applicable" (Part 3) |
| Workflow methodology (taxonomy, lifecycle, gates, dispatch, release) | `workflow.md` §1-§12 — vendored; until the next re-vendor read the source copy `core/workflow.md` |
| A deviation from that methodology | `workflow_overrides.md`, numbered by the section it replaces — it always wins |
| A project coordinate (host, id, labels, gate commands, identities) | `project_params.md` — a `<...>` left unfilled there is a HALT |
| The layer seam, `bootstrap.sh` mechanics, contribution rule | `README.md` — read on demand, not restated here |
| Rules specific to one role | that role's `project_patterns.md` under `.claude/skills/<role>/` |

---

@manifesto.md

---

## Part 2: Project Context & Patterns (agent-core / instructions)

**1. GLOBAL DIRECTIVES**
* **Domain:** this repository IS the portable, layered instructions source for the kekrop agent
  ecosystem (`core/` + `stack/<name>/` + `bootstrap.sh`). It has no application code, no build system,
  no compiled artifacts. Its "product" is markdown text plus one bash script, consumed by other
  repositories via `bootstrap.sh`. This repository carries no list of its consumers — that
  information lives in each consumer's own docs, never here.
* **STRICT LANGUAGE CONTRACT:** unchanged from the portable core (manifesto §0) — English only for
  every file, commit message, and doc comment. There is no project-specific exception here.
* **Stack:** Markdown (the instruction content itself) + Bash (`bootstrap.sh`, `tooling/*.sh`). No
  Java, no Maven, no per-module package-naming rules — those facts belong to `stack/java/`, a layer
  THIS repo authors for others to vendor, not a fact about this repo's own code.
* **Contribution rule (pointer, do not restate):** instructions are never edited inside a consumer;
  a fix lands here, in `core/` or `stack/<name>/`, and reaches consumers only through a deliberate
  `bootstrap.sh` re-run at a new pinned tag. Full text: `README.md` "Contribution rule".
* **Tag / versioning policy (pointer, do not restate):** a consumer always vendors an explicit **tag**
  of this repository, never a branch tip (`README.md` "Bootstrap script", the `--tag` flag). Cutting a
  new tag here — when, and which layer(s) changed — is recorded in `README.md`'s own version-facing
  sections and is the Architect's call (same *when*/*which number* split as a consumer's release
  checklist), not restated as a separate policy document here.

**2. Tracker & the workflow contract**
* Self-hosted GitLab, same instance as every consumer. The coordinates themselves (host, project path,
  numeric id, default branch) are **not restated here** — they live in `.claude/project_params.md` §1,
  their single source.
* The workflow contract is **three files, read as one** — the same vendored/project-owned seam the roles
  use (`SKILL.md` + `project_patterns.md`):
  * `.claude/workflow.md` — the **vendored** methodology, §1-§12: taxonomy, status lifecycle and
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
* **One-tag lag (expected, not a defect):** `.claude/workflow.md` lands only with the next re-vendor of
  this repository's own `.claude/` (the release checklist's self-re-vendor step). Until then the
  authoritative methodology is the **source** copy, `core/workflow.md` — the same "read from source"
  rule the drift guard and the gate command already follow here. Section numbers are identical.
* The former `docs/repo_rules.md` is **gone**: its process content became `core/workflow.md`, its
  deviations `.claude/workflow_overrides.md`, and its coordinates `.claude/project_params.md`.
* **If a vendored loader or `SKILL.md` sends you to `docs/repo_rules.md`, that file no longer exists
  here — read `core/workflow.md` + `.claude/workflow_overrides.md` + `.claude/project_params.md`
  instead.** Until the next self-re-vendor the vendored `.claude/agents/<role>.md` loaders, the role
  `SKILL.md` files and `manifesto.md` §8/§9 still name the old path (they are under the drift guard and
  must not be hand-edited); that trio is the contract they mean, and no role halts over the missing
  file.

**3. Role usage in this repo**
* All seven roles' `SKILL.md` are vendored (behavior is portable); which of them are actually
  dispatched here is settled by `.claude/workflow_overrides.md` §11 — **Coder**, **DevOps**, **Reviewer** and
  **Tech-Writer** are, **QA** is not, and **Runner** has had no work here so far.
* **Coder is genuinely dispatched here.** Its subject is simply not application code: it implements
  this repository's own artifacts — `core/`, `stack/<name>/`, `tooling/`, `bootstrap.sh` and the
  project's own files. The details (editable vs. off-limits paths, the gate, the idiom) live in
  `.claude/skills/coder/project_patterns.md`; they are not restated here.
* **QA is the one role marked "role not used in this repo"** — a markdown + shell repository offers
  no execution oracle to verify against. Its `project_patterns.md` says so explicitly, because the
  SKILL.md "Project Patterns" fail-stop HALTs a role on a missing or empty `project_patterns.md`: an
  explicit stub is the only way to record "not used here" without blocking the role.

**4. Module lifecycle (Part 3) — the second vendored seam**
* Part 3 has the same shape as the workflow contract (§2): a **vendored** model,
  `.claude/module-lifecycle.md` §0-§5 — the Active/Frozen lifecycle and the Bucket A / Bucket B
  review-closure rules — plus this repo's **project-owned** deviations,
  `.claude/module-lifecycle_overrides.md`, which always win, section by section, and are numbered by the
  vendored section they replace. The override is a filled-in worked example of
  `core/templates/module-lifecycle_overrides.md`, seeded in a consumer by `bootstrap.sh`.
* **This repository's answer is one line: §0 — not applicable, there are no modules here.** Nothing is
  ever frozen, no reviewer mandate is narrowed, no `module::*` label exists. The hand-written
  "not applicable" stub that used to be `.claude/module-lifecycle.md` is gone; that answer is now an
  override of a real model rather than a document of its own.
* **One-tag lag, identical to §2's:** the vendored `.claude/module-lifecycle.md` lands only with the
  next re-vendor of this repository's own `.claude/`. Until then read the **source** copy,
  `core/module-lifecycle.md`; section numbers are identical, and only the override below is imported
  as Part 3.

---

@module-lifecycle_overrides.md

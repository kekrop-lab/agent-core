# agent-core Guidelines

This file is the **always-loaded contract** and the project entry point. It imports the portable
behavioral core (`manifesto.md`, inlined as **Part 1**) and the module lifecycle
(`module-lifecycle.md`, inlined as **Part 3**), and itself holds this project's context (**Part 2**).

**This repo is its own first consumer (dogfood, #9).** `agent-core/instructions` is the **source** of
the layered instructions every other project vendors — but it also runs Claude Code sessions against
itself, so it needs the same `.claude/` workspace any consumer needs. The seam below is therefore
recursive by construction, and deliberately so:
* **VENDORED, not hand-copied** — every file listed in `.claude/instructions.yml` is synced from **this
  very repository**, at a **pinned tag** (`v1.5.1` today), via `bootstrap.sh --target . --layers
  core,tooling --tag v1.5.1` — the exact same command any other consumer runs, just pointed at itself.
  **Local edits to any of these files are prohibited and CI-enforced** by the `instructions-drift` job
  (bootstrap's managed block in `.gitlab-ci.yml`, running the vendored
  `.claude/tooling/instructions-drift.sh`): any hand edit changes the hash and turns the pipeline red. A
  broken or ambiguous instruction found here is fixed in `core/` (the actual source, one directory up
  from `.claude/`) and reaches this repo's own `.claude/` only through the next deliberate
  `bootstrap.sh` re-run at a new tag — never by patching `.claude/*` directly. See `README.md`
  "Contribution rule".
* **Project-specific, rewritten per project** — `module-lifecycle.md` (Part 3, a stub here — see
  below), this file's own project context (Part 2), every role's `project_patterns.md`, and the
  git-ignored `agent_config.md` stay per-project; they are never vendored, even though "the project"
  and "the vendoring source" happen to be the same repository here.

`stack/<name>/` layers (e.g. `stack/java/`) are NOT selected for this repo's own `.claude/` — this is
a markdown + bash project, no stack layer applies.

## Document Map & Rule Routing

| Kind of content | Home |
|---|---|
| AI behavior / process (how the agent works) | `manifesto.md` — Part 1 (imported here) |
| Global invariant (applies to this whole repo) | `AGENTS.md` Part 2 §1 |
| Module lifecycle & review-closure process | `module-lifecycle.md` — Part 3 (stub: not applicable, this is a docs repo) |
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

**2. Tracker**
* Self-hosted GitLab, same instance as every consumer (`http://localhost:8929`), project
  `kekrop-lab/agent-core/instructions` (id `3`). The workflow contract for this repo is its **own**
  `docs/repo_rules.md` — written from the shipped `core/templates/repo_rules.md`, and therefore also a
  filled-in worked example of that template. It is authoritative for everything the portable layer
  routes there by number: the Issue/Task taxonomy and the labels actually provisioned here (§2), the
  `status::*` lifecycle and `handoff::done` (§3), branch-per-task (§4), the quality gate and proof of
  work (§5), the MR/merge gate (§6), the `temp_md/` creation gate (§7), the document set of record
  (§8), agent identities (§9), hooks (§10), dispatch routing (§11), and the release checklist (§12).
  Read it there; no other project's copy stands in for it any more.

**3. Role usage in this repo**
* All seven roles' `SKILL.md` are vendored (behavior is portable); which of them are actually
  dispatched here is settled by `docs/repo_rules.md` §11 — **Coder**, **DevOps**, **Reviewer** and
  **Tech-Writer** are, **QA** is not, and **Runner** has had no work here so far.
* **Coder is genuinely dispatched here.** Its subject is simply not application code: it implements
  this repository's own artifacts — `core/`, `stack/<name>/`, `tooling/`, `bootstrap.sh` and the
  project's own files. The details (editable vs. off-limits paths, the gate, the idiom) live in
  `.claude/skills/coder/project_patterns.md`; they are not restated here.
* **QA is the one role marked "role not used in this repo"** — a markdown + shell repository offers
  no execution oracle to verify against. Its `project_patterns.md` says so explicitly, because the
  SKILL.md "Project Patterns" fail-stop HALTs a role on a missing or empty `project_patterns.md`: an
  explicit stub is the only way to record "not used here" without blocking the role.

---

@module-lifecycle.md

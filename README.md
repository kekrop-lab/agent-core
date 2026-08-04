# agent-core/instructions

Portable, layered instructions for AI coding agents (Architect / Coder / QA / Reviewer / Runner /
Tech-Writer / DevOps). This repository is the **single source**; a consumer project holds a **synced
copy**, never a hand-edited fork.

## Table of contents

| Chapter | Who it is for |
|---|---|
| [1. What this is and whether you need it](#1-what-this-is-and-whether-you-need-it) | Anyone deciding whether to adopt this at all: the problem it solves, the layer seam in a few lines, what lands in your repository. |
| [2. Getting to a working setup](#2-getting-to-a-working-setup) | Someone installing it. **Everything mandatory, in mandatory order** — Step 1 to Step 8, then an explicit "this works now". Read only this chapter to install. |
| [3. The CI sync button](#3-the-ci-sync-button) | Someone who wants re-vendoring to happen from a button in GitLab instead of a local command. One optional capability; skippable in full. |
| [4. What now happens by itself](#4-what-now-happens-by-itself) | Someone who has installed it and wants to know what the machinery will do unprompted — the red pipeline that is a feature, the stale-pin warning, the refused second role. Nothing to set up here. |
| [5. Reference](#5-reference) | Someone debugging, extending, or asking "which files are mine and which must I not touch". The `bootstrap.sh` invocation contract lives here. **Nobody should need this chapter to install** — if you do, chapter 2 is at fault. |
| [6. Contribution rule](#6-contribution-rule) | Anyone who found a broken or ambiguous instruction while working in a consumer project. |
| [7. License](#7-license) | — |

**Chapters are numbered and never renumbered.** Other files in this repository reference these sections
by number; new material is appended inside a chapter, never inserted as a new chapter in the middle.

---

## 1. What this is and whether you need it

### The problem

A project that works with AI coding agents accumulates instructions: how a role behaves, what the
review closure rules are, which labels the tracker uses, how a task is branched and merged. Written
once per project by hand, those instructions fossilize — each repository ends up with its own slightly
mutated copy, every improvement has to be re-discovered, and nobody can tell which copy is the correct
one.

agent-core makes that text a **vendored dependency**: it is authored here once, copied verbatim into
your repository at a **pinned tag**, and verified by a checksum manifest your own CI checks. A local
edit to a vendored file turns your pipeline red on purpose. Improvements arrive by re-vendoring at a
newer tag — a reviewable diff, never a silent drift.

You want this if you run Claude Code (or a comparable agent) against a GitLab-hosted project, with more
than one role, and you want their contract to be the same text everywhere. You do not want it if you
have a single ad-hoc prompt file you are happy to maintain by hand.

### The layer seam, in a few lines

* **`core/`** — project-agnostic, stack-agnostic behavior: the manifesto, the seven roles' `SKILL.md`,
  the dispatch loaders, the workflow methodology, the module-lifecycle model, the field notes, the
  fill-in templates, the two human gate commands. Copied verbatim into every consumer.
* **`tooling/`** — the executable layer: the drift guard, the CI sync button and its slash-command
  counterpart, the tracker-label provisioner, the Claude Code hooks. Optional, but everything in
  chapters 3 and 4 assumes it.
* **`stack/<name>/`** — stack-specific facts that are still project-agnostic (`stack/java/` today).
* **Never here:** anything true of one project only — your domain, your tracker id, your module map,
  your identities. Those live in files the consumer owns, described below and detailed in
  [chapter 5](#the-layer-seam-which-files-are-mine).

### What lands in your repository

After [chapter 2](#2-getting-to-a-working-setup), your repository contains three kinds of file:

| Kind | Where | Who owns it |
|---|---|---|
| **Vendored** — listed in `.claude/instructions.yml`, hash-checked, never hand-edited | `.claude/manifesto.md`, `.claude/workflow.md`, `.claude/module-lifecycle.md`, `.claude/skills/*/SKILL.md`, `.claude/agents/*.md`, `.claude/templates/**`, `.claude/tooling/**`, ... | agent-core; updates by re-vendoring |
| **Seeded once, then yours** — written by `bootstrap.sh` only when absent, never overwritten, never in the manifest | `.claude/workflow_overrides.md`, `.claude/project_params.md`, `.claude/module-lifecycle_overrides.md` | you |
| **Yours from the start** — `bootstrap.sh` never creates or touches them | `.claude/AGENTS.md`, `.claude/skills/*/project_patterns.md`, `.claude/agent_config.md`, `.claude/secrets/`, your own slash commands | you |

Two contracts ship as a **vendored half plus a project-owned half**, and it is worth learning the shape
once, because both halves are read as one document:

| | vendored (drift-guarded) | project-owned (seeded once, yours after that) |
|---|---|---|
| workflow methodology | `.claude/workflow.md` §1-§12 | `.claude/workflow_overrides.md` |
| module lifecycle (Part 3) | `.claude/module-lifecycle.md` §0-§5 | `.claude/module-lifecycle_overrides.md` |
| your coordinates | — | `.claude/project_params.md` |

**Precedence is absolute: the project-owned file always wins**, replacing the vendored section of the
same number **wholesale** — no partial merge. **Sections in an overrides file are numbered by the
vendored section they replace**, never by their own sequence: an override of §4 is called `## 4.` even
if it is the only section in the file. The portable layer references those sections by number, so
numbering them 1, 2, 3 as they are added makes every such reference lie silently.

The third file is different in kind: `project_params.md` holds **no prose at all**, only values — which
host, which id, which command, which identity — and it is the one file that genuinely **must be
filled**. A role that needs a value still in `<...>` form HALTs rather than guessing. The two
`*_overrides.md` files ship **filled** with a working default and may be left exactly as they are.

### What is automated and what stays manual

Chapter 2's steps, at a glance (detail is in the steps themselves):

| Step | The tooling does this for you | You do this by hand |
|---|---|---|
| 1. Clone agent-core at a tag | — | pick the tag, clone it |
| 2. Run `bootstrap.sh` | copying, hashing, writing the manifest, pruning, seeding the three project-owned files, wiring CI + hooks | decide the `--layers` value |
| 3. `.gitignore` the never-commit paths | — (nothing touches your `.gitignore`) | add three lines |
| 4. Commit the vendored diff | — | review it, `git commit`, `git push` |
| 5. Fill `.claude/project_params.md` | ships the file, pre-seeded with the questions | answer them (a `<...>` left in place is a HALT) |
| 6. Write `AGENTS.md` + seven `project_patterns.md` | ships fill-in templates under `.claude/templates/` | copy each into place and fill it in |
| 7. Agent identities | — (nothing can mint a token) | create the GitLab user(s) and PAT file(s) |
| 8. Tracker labels | `tooling/provision-tracker.sh` creates every missing label | run the script with your token |
| *(chapter 3)* CI sync-button credential | — | create a group access token + a masked/protected CI/CD variable |
| *(chapter 4)* Living with it | drift guard, stale-pin warning, session-hygiene block, sync button | review and merge each bump-MR |

Steps 3, 6 and 7 are manual **by design**, not by an omission the tooling will one day close: no script
can write your `.gitignore` policy, know your project's domain, or mint a GitLab access token.

### Conventions used in this README

`https://gitlab.com/kekrop-lab/agent-core/instructions.git` is the real, canonical clone URL of **this**
repository. It is a fact, not an example: substitute it only if you host your own fork of agent-core
somewhere else (then pass `--source-url`, Step 2).

`http://localhost:8929`, `http://gitlab:8929` and the bare group name `kekrop-lab`, wherever they
appear, denote this project's **own reference/dogfood deployment** — a self-hosted GitLab CE instance
used while building agent-core itself. Those are examples: substitute your own host and group.

---

## 2. Getting to a working setup

This chapter is the whole installation. The scenario it is written for is deliberately the hard one:
**someone deletes every agent-related file in a consumer repository — all of `.claude/`, the agent-core
block in `.gitlab-ci.yml` — and has nothing but this README open.** A first-time bootstrap of a
brand-new repository follows the exact same eight steps; there is no separate "first time" procedure.

**Prerequisites — mandatory, all of them, before Step 1:**

* A **GitLab** project acting as both your issue tracker and your git hosting — this toolchain
  (REST/`glab`, the CI jobs, the group access token in chapter 3) assumes GitLab specifically, not
  "some git host plus some tracker".
* `git` and `bash`.
* Coreutils, including `sha256sum` (the manifest and the drift guard are built on it).
* `node` — **required** by the `tooling` layer, which Step 2's command selects: without it
  `bootstrap.sh` fails preflight with `ERROR: node is required to wire .claude/settings.json`, before
  writing anything.
* `curl` — **required** by `tooling/provision-tracker.sh` (Step 8).
* Claude Code itself, obviously — this whole repository is instructions for it.

**Not needed for this chapter** — install it only if you go on to chapter 3:

* `glab`, authenticated against your GitLab host — used by the `/sync-instructions` slash command
  ([chapter 3](#3-the-ci-sync-button)) and by nothing in Steps 1-8. Skip it if you are not doing
  chapter 3.

### Step 1 — Clone agent-core at the tag you are going to vendor

> * **Mandatory**
> * **Scope:** once per machine (re-usable for every consumer project)
> * **~1 min** · prerequisite: `git`
> * **You get:** a clone at the pinned tag, i.e. a runnable `/tmp/agent-core/bootstrap.sh`

`bootstrap.sh` reads file contents **out of the tag's git objects** (`git show <tag>:<path>`), so it
needs a real git history next to it: downloading the single script file cannot work, and neither can
copying a `.claude/` directory from another repository by hand — that produces no manifest, so the
drift guard has nothing to check and the central guarantee is simply absent.

Vendoring is always pinned to a tag, never to a branch tip. To find the current latest release tag,
list tags sorted by version and take the highest `vX.Y.Z` (or check the **Tags** page of wherever you
host/fork agent-core):

```sh
git ls-remote --tags --sort='-v:refname' https://gitlab.com/kekrop-lab/agent-core/instructions.git \
  | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+$' | head -n1
```

```sh
TAG=v1.7.0   # the tag you are vendoring, from the command above
git clone --depth 1 --branch "$TAG" https://gitlab.com/kekrop-lab/agent-core/instructions.git /tmp/agent-core
```

A shallow, single-tag clone is enough.

### Step 2 — Run `bootstrap.sh` with your layer selection

> * **Mandatory**
> * **Scope:** once per consumer project (and again on every re-vendor)
> * **~1 min** · prerequisites: Step 1; `node` if you select the `tooling` layer
> * **You get:** a populated `.claude/`, a checksum manifest, the three project-owned files seeded, and
>   (with `tooling`) the CI job block and the hooks wired

`--layers` is a comma-separated list of top-level directories of agent-core to vendor:

* **`core`** — always select this. The seven roles' behavioral contracts, the manifesto, the workflow
  methodology, the module-lifecycle model, the field notes, the task-close procedure, the fill-in
  templates, and the `/dispatch` + `/close` gate commands. Nothing here is stack- or project-specific.
* **`tooling`** — select this to get the drift guard, the CI sync button, the `/sync-instructions`
  command and the Claude Code hooks wired automatically (chapters 3 and 4 assume it). The layer exists
  from tag `v1.3.0` on; vendoring it from an earlier tag fails with an explicit
  `ERROR: layer 'tooling' is empty (or does not exist) at tag …`. The `/sync-instructions` command file
  and the `version-check.cjs` SessionStart hook are newer additions within `tooling` and exist only from
  `v1.3.2` on.
* **`stack/<name>`** — one per stack your project actually uses (`stack/java` today). Adds
  stack-specific facts that a role's `project_patterns.md` (Step 6) then plugs into the generic
  `SKILL.md`.

From your consumer repository's working copy. This is the ordinary case and it runs exactly as printed —
nothing in it is a placeholder:

```sh
cd /path/to/your-consumer-repo
/tmp/agent-core/bootstrap.sh --target . --layers core,tooling --tag "$TAG"
```

Two variants modify that one command; neither is an extra run.

> * **Conditional — add your stack layer**
> * **Skip this if:** none of the `stack/<name>` layers above matches your project. Today the only one
>   is `stack/java`, so most readers skip it.
> * **What changes:** append the layer to `--layers`, i.e.
>   `--layers core,tooling,stack/java`. Vendoring `stack/java` into a project that is not Java gives
>   every role Java-specific facts about a stack you do not use.

> * **Conditional — point at your own agent-core with `--source-url`**
> * **Skip this if:** you vendor from the canonical
>   `https://gitlab.com/kekrop-lab/agent-core/instructions.git`, which is what Step 1 cloned and what
>   `bootstrap.sh` assumes by default.
> * **What changes:** append
>   `--source-url https://gitlab.example.com/your-group/agent-core.git` — the URL where **you** host or
>   fork agent-core.
> * **Why it matters either way:** without the flag, `bootstrap.sh` writes the canonical URL onto the
>   `# source:` line of `.claude/instructions.yml` regardless of where you actually cloned from in
>   Step 1 — and that line is the single pin the sync button, `/sync-instructions` and the
>   `version-check.cjs` hook all read the agent-core clone URL from later. Get it wrong in either
>   direction and the sync button fails cloning agent-core from a repository it can never reach.

This is safe to run against a dirty working tree (it never checks out the tag itself — it only reads
file contents from it) and writes only under `.claude/`, plus — when `tooling` is selected — the managed
block in `.gitlab-ci.yml` and the hook entries in `.claude/settings.json`. It does **not** commit
anything; that is Step 4. Re-running it at the same tag afterwards is a byte-identical no-op. The full
flag reference and mechanics are in [chapter 5](#bootstrapsh--flag-reference-and-mechanics).

> **Migration — read this before re-vendoring a repository that predates the module-lifecycle seam
> (agent-core `v1.7.0`).**
> If your `.claude/module-lifecycle.md` is a file **you wrote** — most often a "this project has no
> modules" stub — then it is now a **vendored path**, and this step replaces it, silently, with the
> portable Active/Frozen + Bucket A/B model. **The hazard is not the lost text** (that is still in your
> git history, and the diff of this step shows it). The hazard is a **silent semantic flip of Part 3**:
> the file said "no lifecycle applies here" and now asserts the opposite — that your project has
> modules, that §1-§5 bind every role, that reviews narrow on freeze — and the newly seeded
> `.claude/module-lifecycle_overrides.md` ships agreeing with it. Nothing reports the flip; every
> session after it silently loads a Part 3 nobody chose.
>
> **What to do:** before (or immediately after) re-vendoring, carry your old answer into
> `.claude/module-lifecycle_overrides.md` — for "no modules", delete its default section and uncomment
> the one-line `## 0. Applicability — override`. The seeded template says the same thing at the top of
> its own body. Then check that your own `.claude/AGENTS.md` imports `@module-lifecycle_overrides.md`
> next to `@module-lifecycle.md`: that file is yours, re-vendoring never rewrites it, and a copy made
> from a template older than this seam cannot import an override file that did not exist yet — so the
> answer you just wrote would sit on disk unloaded. The current template (Step 6) imports both halves.
>
> **Why no skip-if-exists guard is added instead:** it would make `bootstrap.sh` hash *your* file into
> the manifest, leaving the drift guard permanently green on content that is not the tag's — a worse
> failure than the overwrite it would prevent.

### Step 3 — Git-ignore the three paths that must never be committed

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~1 min** · prerequisite: none
> * **You get:** a `.gitignore` that keeps tokens and machine-local files out of the repository —
>   **before** the first `git add .claude`

`bootstrap.sh` never touches `.gitignore`, so nothing does this for you. Add:

```gitignore
/.claude/secrets/
/.claude/agent_config.md
temp_md/
```

* `/.claude/secrets/` — the agent PAT files (Step 7). Miss this line and you commit live tokens the
  first time you stage `.claude`.
* `/.claude/agent_config.md` — machine-local preferences (Step 6's optional tail); every machine has
  its own.
* `temp_md/` — the Architect's scratch area for staging tracker items before creating them
  (`workflow.md` §7).

Verify with `git status --porcelain .claude` before Step 4: nothing under those paths may appear.

### Step 4 — Review and commit the vendored diff

> * **Mandatory**
> * **Scope:** once per consumer project (and again on every re-vendor)
> * **~5 min** · prerequisites: Steps 2 and 3
> * **You get:** the vendored state committed and pushed, so drift is measurable from here on

What `bootstrap.sh` wrote is exactly three things, and it is worth knowing their names before you look:

1. **`.claude/`** — the vendored files themselves plus `.claude/instructions.yml` (the checksum
   manifest: `# source:`/`# tag:`/`# layers:` header, then one `sha256  path` line per vendored file),
   plus the three seeded project-owned files (`workflow_overrides.md`, `project_params.md`,
   `module-lifecycle_overrides.md` — reported by name in the script's output as "seeded" or "left
   untouched").
2. **`.gitlab-ci.yml`** — the agent-core **managed block** (only with the `tooling` layer), delimited by
   `# >>> agent-core managed block …` / `# <<< …`, carrying the `instructions-drift` job and the manual
   `sync-instructions` job. Your own jobs are outside it and untouched.
3. **`.claude/settings.json`** — three hook entries (only with the `tooling` layer) pointing at the
   vendored `.claude/tooling/hooks/` scripts. Every other key in that file survives: the merge is done
   with a JSON parser, not `sed`.

A fourth file is changed and is **yours**, not the script's: **`.gitignore`**, the three lines you added
in Step 3. Commit it in the same commit — left behind, the `.claude/secrets/` protection exists only in
your working copy and never reaches anyone else who clones the repository.

```sh
git status   # everything new/changed should be under .claude/, plus .gitlab-ci.yml and .gitignore
git add .gitignore .claude .gitlab-ci.yml
git commit -m "chore: vendor agent-core instructions (core,tooling) @ $TAG"
git push
```

Steps 5-7 add more files under `.claude/` — commit them the same way as you fill them in.

### Step 5 — Fill in `.claude/project_params.md`

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~15 min** · prerequisite: Step 2 seeded the file
> * **You get:** the coordinates every role reads — without them, roles HALT instead of working

This is the one file that ships as questions. Every `<...>` is an unanswered one, and an unanswered one
is a hard fail-stop: a role that needs a value still in `<...>` form halts with
`project parameters not configured: <which value>` rather than guess. A guessed host or project id
produces confident, wrong, hard-to-undo actions against a real tracker.

Not everything is due at once — the file states a deadline per section:

| Section | Due |
|---|---|
| §1 tracker & repository coordinates (host, full path, numeric id, default branch) | **before you dispatch any role** |
| §7 agent identities (the table every `agents/<role>.md` loader reads — Step 7) | **before you dispatch any role** |
| §6 document set of record | before the first planning pass |
| §4 quality gate commands | before the first commit ("this project has no gate" is a legitimate answer; an invented command is not) |
| §9 release & versioning | before the first release |
| §3, §5, §8 | ship fully answered — change only if your project differs |
| §2 label vocabulary | ships as what Step 8 provisions, with three per-project slots |

Delete nothing: an empty section reads as "unanswered".

Its two companions need no work unless your project genuinely deviates. `.claude/workflow_overrides.md`
ships filled with "no deviations"; `.claude/module-lifecycle_overrides.md` ships filled for a project
**with** modules — if yours has none, that is the one-line §0 override described in Step 2's migration
note. When you do write an override, number its section by the vendored section it replaces, and say
*why*: a deviation without a reason is indistinguishable from a mistake, and the next reader will "fix"
it.

### Step 6 — Write `AGENTS.md` and the seven `project_patterns.md`

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~30 min** · prerequisite: Step 2 vendored `.claude/templates/`
> * **You get:** a loadable always-on contract, and seven roles that will actually start work

`bootstrap.sh` never creates or touches these — their whole content is "what is true about *this*
project". The `core` layer vendors fill-in skeletons to `.claude/templates/`; **copy** each into its
destination and replace the `<...>` placeholders. **Never edit the copy under `.claude/templates/`** —
it is vendored and drift-guarded, so an edit there fails CI and is reverted by the next sync.

```sh
cp .claude/templates/AGENTS.md .claude/AGENTS.md
for r in architect coder devops qa reviewer runner tech-writer; do
  cp ".claude/templates/project_patterns/$r.md" ".claude/skills/$r/project_patterns.md"
done
```

**Two things to delete in every copy** — you are the copy step here, so nothing removes them for you:
the `<!-- VENDORED from agent-core@… -->` header on line 1 (your copy is *yours* — that
banner says the opposite), and the template's fill-in preamble — in `AGENTS.md` everything above the
first `---`, in a `project_patterns.md` the paragraphs above the first `##` heading. Those are filling
instructions, not contract, and they do not belong in every session's context. The three **seeded**
files of Step 2 need neither deletion: `bootstrap.sh` drops that first VENDORED line for you, and they
have no fill-in preamble at all — their opening paragraphs are the content of your file.

**`.claude/AGENTS.md`** — the always-loaded contract. It imports the vendored `@manifesto.md` as Part 1,
holds your project's context (domain, stack, which roles you actually use) as Part 2, and imports **both
halves** of the module lifecycle as Part 3 — `@module-lifecycle.md` first, `@module-lifecycle_overrides.md`
second, so precedence reads in document order. Copy the template as it is and both are loaded; there is
no import to wire by hand. Almost all of it ships written; **only Part 2 §1 (domain, stack) is
something nobody else can write for you**. No fail-stop guards this file — an unanswered slot here stops
nothing and silently lets every role guess your domain, which is worse than a halt. Answer §1 before you
dispatch anything.

**If your project has no modules**, the template offers the one documented deviation from that shape:
drop the `@module-lifecycle.md` import and keep only `@module-lifecycle_overrides.md`, whose one-line §0
("not applicable") is then the whole of Part 3. Take it in full — the template names every line that
asserts the two-file import (its opening paragraph, the two module-lifecycle rows of the routing table,
the Part 3 lead-in), and each one has to be adjusted with it or the file describes a Part 3 you no longer
have.

Nothing loads `AGENTS.md` on its own: Claude Code reads `CLAUDE.md` at the repository root, and that
file imports it. If you have no `CLAUDE.md` yet, two lines are enough:

```markdown
# <project> — Project Memory
@.claude/AGENTS.md
```

**`.claude/skills/<role>/project_patterns.md`** — one per vendored role (`architect`, `coder`, `devops`,
`qa`, `reviewer`, `runner`, `tech-writer`): the stack- and project-specific facts that role's generic
`SKILL.md` deliberately leaves out. **This is mandatory, not optional:** every `SKILL.md` fail-stops —
halts and refuses to work — the moment its own `project_patterns.md` is absent or empty.

*Worked example 1 — an ordinary role on an ordinary project* (the Coder on a Java service; the template
sections stay, the `<...>` go away):

```markdown
# Coder — Project Patterns (acme-billing)

## Target language & toolchain
* Language / version: Java 21
* Build tool: Maven — build command: `mvn -q -DskipTests package`
* Source roots the Coder may touch: `billing-core/src/main/java`, `billing-api/src/main/java`;
  off-limits: `billing-legacy/**` (frozen, see AGENTS.md Part 3)

## Style & idiom
* Naming / package conventions: `.claude/stack/java/` as written; packages `com.acme.billing.<module>`
* Immutability: entities are records; collections returned as `List.copyOf(...)`
* Constructor injection only — a field `@Autowired` is rejected on sight

## Exception idiom (SKILL §3)
* Base type: `IllegalArgumentException` for contract violations, `BillingException` for domain failures
* Validation placement: fail-fast in constructors and builders, never in getters
* Message contract: name the violated rule and the offending value

## Test stack for new code (SKILL §6)
* Frameworks: JUnit 5 + AssertJ
* Location / naming: `src/test/java`, `<ClassName>Test`
* Run a single test: `mvn -q -Dtest=InvoiceServiceTest test`

## Quality gate before every commit
* Cheap leg (`manifesto.md` §7): `mvn -q -DskipTests package` — must be warning-clean.
* Known noise: none.
```

*Worked example 2 — a role with nothing to say.* Two one-line answers are legitimate, and they mean
different things, so pick the true one rather than the convenient one. Keep both phrases **verbatim**,
so the two situations stay distinguishable at a glance:

```markdown
Role not used in this project.

There is no execution oracle here — this repository ships markdown and shell only, so no QA pass is
ever dispatched.
```

```markdown
Role used as-is: no project-specific delta.

The generic SKILL.md contract is sufficient: this project's release recipe is the one the vendored
workflow describes, with no extra steps.
```

A missing file is indistinguishable from a forgotten one, and the fail-stop cannot tell the two apart —
which is why "not used here" still needs a file that says so.

**Optional tail — `.claude/agent_config.md`** (skip this if you are happy being addressed in English).
Machine-local, never committed (Step 3 already ignored it), copied from `.claude/templates/agent_config.md`
and holding one key read by `manifesto.md` §0:

```
communication_language: en
```

An absent file, a missing key or an unrecognized value all default to English — the designed default,
not a failure. It never affects the project language contract: code, identifiers, commit messages and
branch names stay English whatever this says.

### Step 7 — Provision the agent identities

> * **Mandatory**
> * **Scope:** once per consumer project (per GitLab instance in practice)
> * **~10 min** (solo) to ~30 min (per-role) · prerequisites: Step 3's `.gitignore` line, Step 5's §7 table
> * **You get:** dispatched roles that authenticate as themselves instead of halting

Each vendored `.claude/agents/<role>.md` reads `.claude/secrets/gitlab/<role>.pat` as its very first
action, to authenticate as a dedicated GitLab user — so that role's commits and MR threads are
attributed correctly rather than to whoever happens to run Claude Code — and, if that file is absent or
empty, falls back to one shared `.claude/secrets/gitlab/agent.pat` instead of halting outright. That
single file-presence fallback is the whole mechanism behind two equally legitimate, permanent shapes:

* **Solo mode** — exactly one GitLab user and one token, saved to `.claude/secrets/gitlab/agent.pat`.
  Every role falls back to it: commits, MR threads and label changes all attribute to one identity,
  trading role-level attribution for a single seat and a single token. Every other mechanic — the
  fail-stop, additive-only labels, the Draft-MR handoff — behaves exactly as in per-role mode.
* **Per-role mode** — one GitLab user and one token **per role**, so each `<role>.pat` exists and the
  shared fallback is never reached. The loaders hardcode **only the path convention**; the usernames and
  commit emails are project facts they read from the **"Agent identities" section of your
  `.claude/project_params.md`** (§7), so nothing here imposes a naming scheme on your GitLab instance.

Either way, provisioning is yours:

* one GitLab user per identity — name them however you like, then record username + commit email per
  role in that §7 table;
* one personal access token per user, scopes `api` + `write_repository`;
* each token saved to `.claude/secrets/gitlab/<role>.pat` (`coder.pat`, `reviewer.pat`, `qa.pat`,
  `devops.pat`, `runner.pat`, `tech-writer.pat` — the file name is the *role* name, and it is the one
  piece of this the loaders hardcode), with a trailing newline and nothing else;
* the project role each user needs (and any token expiry policy) recorded in `project_params.md` §7.

**Seats are the practical argument for starting solo.** On a hosted GitLab.com free-tier group every
member counts against the plan's seat limit, so six per-role bot users spend six seats before a line of
code is written. Start solo; move to per-role when the project's usage and seat budget justify it.

A dispatched role whose own PAT file **and** the shared `agent.pat` fallback are **both** missing or
empty HALTs with "agent identity not configured" rather than falling back further, to the ambient `glab`
config — that config is shared, user-global machine state, so a silent fallback would run the whole
dispatch under whatever identity happens to be logged in and misattribute everything it writes.

### Step 8 — Provision the tracker label taxonomy

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~5 min** · prerequisites: `curl`, a PAT with `api` scope, Step 5's §1 coordinates
> * **You get:** the exact label spellings the whole status lifecycle is built on

The vendored instructions assume a fixed label taxonomy on your GitLab project, and the spellings are a
contract the roles depend on — not decoration. One script creates whatever is missing, idempotently:

```sh
GITLAB_TOKEN=<your-pat> /tmp/agent-core/tooling/provision-tracker.sh \
  --project <id-or-encoded-path> --host <your-gitlab-base-url> --dry-run
```

Review the printed delta, then drop `--dry-run` to create the missing labels. The set is `kind::chore`,
`kind::constraint`; `status::backlog|planning|tests|impl|review|verify|awaiting-answer`;
`issue::backlog|planned|resolved`; and the signalling labels `handoff::done`, `qa::passed`,
`review::approved`, `blocked`.

It only ever **creates** an absent label — never edits or deletes one — so re-running it later, or after
a partial first run, is always safe. It deliberately does **not** create `module::*` labels (those
appear organically, one per module, as the Architect records them) or `repo::*` labels (group-level,
shared across every project in the group). Closing is a *state* of the work item, not a label, so there
is no `status::closed` in the set.

### This works now

With Steps 1-8 done you have a working setup: the vendored contract in place and verified, a filled
parameter set, seven roles that will start work, provisioned identities, and a tracker whose labels
match what the instructions assume. Open a Claude Code session and dispatch.

**Nothing below this line is required to start.** Chapter 3 adds one optional capability, chapter 4
describes what the machinery already does on its own, and chapter 5 is reference material for when
something surprises you.

---

## 3. The CI sync button

Optional in full. It buys you one thing: re-vendoring at a newer agent-core tag becomes a ▶ button on a
GitLab pipeline — no local checkout, no tag bookkeeping — which opens a bump-MR you review and merge.
Without it you re-vendor by re-running Step 2, or with the `/sync-instructions` slash command described
at the end of this chapter, which needs no CI at all.

The job itself was already wired into `.gitlab-ci.yml` by Step 2 (with the `tooling` layer). What is
missing is a credential, because `CI_JOB_TOKEN` cannot push a branch or open a merge request.

### Mint the group access token and the CI/CD variable

> * **Mandatory for this chapter** (skip the whole chapter if you do not want the button)
> * **Scope:** once per GitLab **group** — every consumer project in that group shares it
> * **~5 min** · prerequisite: group-owner rights
> * **You get:** a `sync-instructions` button that can actually push and open MRs

**Your consumer project has to live in a GitLab group, not a personal namespace** — a personal
namespace has no **Settings → Access Tokens** entry at all, so this step is impossible there. Create a
group (or move the project into one) first.

1. Open the GitLab **group** that owns your consumer project (in this reference deployment,
   `kekrop-lab`).
2. Left sidebar → **Settings → Access Tokens** → **Add new token**.
3. Give it a name (e.g. `agent-core-sync`), an expiry date, role **Developer**, and scopes **`api`** and
   **`write_repository`**.
4. Create it and copy the value immediately — GitLab shows it exactly once.
5. Still under the group: **Settings → CI/CD → Variables** → **Add variable**.
6. Key: `AGENT_CORE_SYNC_TOKEN`. Value: the token from item 4 above. Check **Protect variable** and
   **Mask variable**. Save.

**How much access this token needs depends on where agent-core itself lives**, and that is decided by
host, not by group. `sync-instructions.sh` sends `AGENT_CORE_SYNC_TOKEN` to the agent-core clone URL
(read from `.claude/instructions.yml`'s `# source:` line — Step 2's `--source-url`) **only** when that
URL's host matches your own CI host (`CI_SERVER_URL`) exactly; every other host is cloned anonymously.
With the canonical default, that never matches your own instance, so the token reads exactly **one**
repository — your own consumer project, to push the sync branch and call the MR REST API — and Developer
on the owning group is enough.

The two-repository case still exists, but only when you self-host or fork agent-core onto **the same
GitLab instance** as your consumer project (via `--source-url`): then the token is sent to that clone
too and needs read access there as well, same group or not. A fork on a **different** host is not
reachable by this token however much access you grant it there — the same host check that keeps the
token off the public canonical repository keeps it off any other foreign host — so that clone stays
anonymous and fails against a private fork with a 401/404. That configuration (a private agent-core fork
on a host other than your consumer project's GitLab instance) does not work with the sync button as
shipped: either host the fork on the same instance, or make its clone URL publicly readable.

Because you checked **Protect variable**, GitLab injects `AGENT_CORE_SYNC_TOKEN` only into pipelines on
a **protected** ref. Press the manual `sync-instructions` button on a pipeline of your default
(protected) branch — pressing it on an unprotected branch's pipeline fails with
`ERROR: AGENT_CORE_SYNC_TOKEN is not set`, which reads like the variable was never provisioned even
though it was.

### If your GitLab's own URL is unreachable from inside job containers

> * **Conditional**
> * **Skip this if:** your GitLab's `external_url` is a normal address your runners can reach — the
>   usual case. You will know: without this, every network call the sync job makes fails at once.
> * **Scope:** once per GitLab group
> * **~2 min** · prerequisite: the in-network base URL your runners actually use
> * **You get:** a sync job that can reach your own coordinator

**The check**, run once from a job on your own runner (add it to any branch, read the log, delete it):

```yaml
probe-ci-url:            # temporary — delete after reading the log
  stage: verify          # or any stage your own pipeline declares
  image: alpine:3.20
  script:
    - apk add --no-cache curl >/dev/null
    - curl -sS -o /dev/null -w 'reached %{http_code}\n' "$CI_SERVER_URL"
```

Any HTTP status printed (even `302` or `401`) means the coordinator is reachable and you need nothing
here. `curl: (7) Failed to connect to …` means you do: add a second group-level CI/CD variable
`AGENT_CORE_CI_SERVER_URL`, set to the in-network base URL your runners use to reach the coordinator
(`http://gitlab:8929` on this lab's docker-network alias, purely as an illustration of the shape).

This reference deployment's `external_url` is `http://localhost:8929`, which inside a job's docker
container resolves to the container itself, not the coordinator — so every endpoint the sync job dials
fails with "Failed to connect to localhost port 8929".

**Why this cannot be autodetected — do not repeat the experiment.** The intuition is that the runner
already knows a working address, because it cloned the repository before your job body ran. It does:
`clone_url` in the runner's own `config.toml`. But that value is runner-side configuration consumed by
GitLab Runner for its own git operations, and it is **never communicated to the job**. Every predefined
variable that names a coordinator address — `CI_SERVER_URL`, `CI_SERVER_HOST`, `CI_SERVER_FQDN`,
`CI_API_V4_URL`, `CI_PROJECT_URL`, `CI_REPOSITORY_URL` — is built from `CI_SERVER_HOST`/`PORT`/`PROTOCOL`
and resolves to the unreachable `external_url`. This was established here by full job-environment dumps
from real pipelines, not by reasoning: the override is **structurally unavoidable** on this class of
deployment, not an unimplemented convenience.

### Pressing it, and the local counterpart

Press ▶ on the `sync-instructions` job of a protected-branch pipeline. It resolves the tag to sync to
(the `AGENT_CORE_TAG` pipeline variable if set, else agent-core's latest tag), re-vendors, pushes
`chore/agent-core-<tag>`, and opens a bump-MR. Review the diff under `.claude/` and merge. If the
consumer is already at that tag it exits cleanly with "already up to date" rather than failing on an
empty diff; pressing it again before the first MR is merged continues from the existing branch instead
of creating a second, divergent commit.

The same capability exists locally as the **`/sync-instructions`** slash command — useful from an open
Claude Code session with no pipeline in the loop, optionally with a tag argument
(`/sync-instructions v1.3.3`) to pin a specific tag instead of resolving the latest. It runs the very
same vendored script; its preconditions are: (a) a personal token with `api` + `write_repository`
scopes, discovered from an exported `AGENT_CORE_SYNC_TOKEN`/`GITLAB_TOKEN` or via
`glab auth status --show-token`; (b) `glab` authenticated against this project's GitLab host; (c)
`git config user.name`/`user.email` set in this working copy; (d) a clean working tree — the command
refuses a dirty one, and on success leaves you switched to `chore/agent-core-<tag>`.

Mechanics of both are in [chapter 5](#the-tooling-layer--mechanics).

---

## 4. What now happens by itself

Nothing in this chapter needs setting up. It is what the installed machinery does on its own, and each
item is a behavior people mistake for a breakage the first time they meet it.

### The drift guard going red is the feature

`instructions-drift` runs on every pipeline (wired by Step 2) and fails the build the instant a vendored
file under `.claude/` is hand-edited or missing, or an extra file appears **inside the fixed vendored
path set** that the manifest does not list. That set is enumerated by hand in the guard, point by point:

```
.claude/manifesto.md            .claude/commands/dispatch.md
.claude/field-notes.md          .claude/commands/close.md
.claude/task-close.md           .claude/commands/sync-instructions.md
.claude/workflow.md             .claude/skills/*/SKILL.md
.claude/module-lifecycle.md     .claude/agents/*.md
.claude/stack/**                .claude/tooling/**                 .claude/templates/**
```

Read the three `.claude/commands/` entries literally: the guard covers **exactly those three file
names, never that directory**. Unlike `.claude/tooling/**` and `.claude/templates/**`, which are
vendored-only and guarded whole, `.claude/commands/` is a shared namespace — any other command file you
keep there stays yours.

**Your own files under `.claude/` sit outside that set by design** and never trip this check, even
though they too live under `.claude/`: `AGENTS.md`, every role's `project_patterns.md`, `agent_config.md`,
your own slash commands, and — the sharpest case — the three seeded files
(`workflow_overrides.md`, `project_params.md`, `module-lifecycle_overrides.md`). You are *expected* to
edit those three; guarding them would turn every honest answer into a red pipeline.

So a red `instructions-drift` says one of exactly two things: someone edited a vendored file in place
(fix it upstream instead — [chapter 6](#6-contribution-rule)), or your `.claude/` tree is out of sync
with its own manifest (re-run the sync).

**One trap worth calling out, because it produces a red pipeline with no obvious cause:** the guard's
expected-file enumeration includes `.claude/field-notes.md`, added to the `core` layer in `v1.1.0`. If
your consumer was vendored before `v1.1.0` and you re-sync onto `v1.1.0` or later through the normal
path (`bootstrap.sh` / `apply.sh` / the button / `/sync-instructions`), the file is added automatically
and nothing further is needed. But if your `.claude/` tree was ever hand-maintained or partially copied
outside that path, the first re-vendor onto `>= v1.1.0` fails on a genuinely **missing** file rather
than a hash mismatch — re-running the sync (never a hand-added file) is the fix.

### The stale-pin warning

A SessionStart hook (`version-check.cjs`) compares the manifest's pinned tag against agent-core's latest
release tag and prints a warning when you are behind. It **never blocks** and never syncs anything —
acting on it is your call, via chapter 3's button or command.

### A second role in one chat is refused

A `PreToolUse` hook (`session-hygiene.cjs`, matched on the `Skill` tool) **denies the tool call
outright** — not a warning — the moment a session already carrying one role's banner is asked to act as
a different role. One session = one role (`manifesto.md` §8); role handoff goes through a tracker Task,
never by switching role mid-chat. The second SessionStart hook simply prints which role is the default
interactive one.

### The two human gates are already there

`/dispatch` and `/close` are vendored slash commands, shipped with the always-selected `core` layer.
They carry no mechanics of their own: each **is** the human authorization for one step of the
orchestrated-dispatch contract. The Architect stays in "Analysis and Plan" mode until you run
`/dispatch`, and never self-closes a Task without `/close`. Neither is sticky: each authorizes one
dispatch round, or one close.

Making the gates commands rather than magic phrases is deliberate. A gate keyed on a literal phrase is a
gate only its author can open, and — being a literal — it cannot be translated without silently becoming
a different gate. A command file states **what it authorizes**, so the semantics are written down once,
in English, and a user asking for the same thing unambiguously in any language opens the same gate;
anything short of unambiguous does not, and the Architect asks instead.

---

## 5. Reference

Everything below explains *why* the steps above work. **None of it is required reading to install** —
if you needed it for that, chapter 2 is at fault and that is a defect worth reporting.

### The layer seam: which files are mine

* **`core/`** — project-agnostic, stack-agnostic behavioral contract, copied **verbatim** into every
  consumer:
  * `core/manifesto.md` — the portable AI-behavior core (role routing, subordination,
    zero-hallucination, commit/push discipline, single-role-per-session).
  * `core/skills/<role>/SKILL.md` — the behavioral contract for each of the seven roles (`architect`,
    `coder`, `devops`, `qa`, `reviewer`, `runner`, `tech-writer`): *how* the role behaves, never *what*
    stack or project it works on.
  * `core/agents/<role>.md` — thin per-role dispatch loaders (model, tool allowlist, the
    role-load/auth boilerplate for a dispatched sub-session). The Architect is never dispatched as a
    sub-agent, so there is no `architect.md` here.
  * `core/field-notes.md` — portable GitLab CE + `glab` CLI + Claude Code operating mechanics (silent
    API no-ops, shell-quoting/encoding traps, shared-credential and git-identity clobbering, CI-wait
    discipline): what any consumer of this exact toolchain would otherwise re-learn per project.
    `manifesto.md` §9 makes reading it a mandatory gate before any tracker mutation or git/glab work.
  * `core/workflow.md` — the portable **workflow methodology** §1-§12 (work-item taxonomy, status
    lifecycle and handoff, branch-per-task, commit discipline and proof of work, the MR/merge gate, the
    scratch-file gate, durable documentation, agent identities, hooks, orchestrated dispatch, the
    release checklist). Vendored to `.claude/workflow.md`, so a consumer's workflow contract updates by
    re-vendoring instead of fossilizing at whatever was hand-written on day one. It carries no project
    facts: those live in `workflow_overrides.md` and `project_params.md`.
  * `core/module-lifecycle.md` — the portable **module lifecycle & review closure** model §0-§5 (§0
    applicability, §1 the module map, §2 Active/Frozen, §3 freezing, §4 the Bucket A / Bucket B closure
    rule, §5 changing a Frozen module). Vendored to `.claude/module-lifecycle.md`. The `AGENTS.md`
    template (Step 6) imports it and its project-owned counterpart as **Part 3** — the model, then
    `@module-lifecycle_overrides.md`, so precedence reads in document order — which is why a consumer
    that copied that template has both halves loaded without wiring anything. It answers exactly one
    question — *when does review on a piece of the codebase stop?* — and a project with no modules
    switches the whole model off with a one-line §0 override, or drops the model import entirely and
    keeps that override as the whole of Part 3.
  * `core/templates/` — skeletons for the project-specific files the portable layer references but can
    never ship filled in: `workflow_overrides.md`, `project_params.md` and
    `module-lifecycle_overrides.md` (→ **seeded** by `bootstrap.sh`, see below), plus `AGENTS.md`,
    `agent_config.md` and `project_patterns/<role>.md` (→ **copied by hand**, Step 6). They are vendored
    like any other `core/` file — so they land under `.claude/templates/` and are drift-guarded — and are
    meant to be copied/seeded out and filled in, never edited in place.
  * `core/task-close.md` — portable Task-close procedure and structured execution report schema
    (`kekrop-task-report/1`): raw-first data principles, mined-at-close fields (review/QA threads,
    pipelines, code diff), recorded-live dispatch entries, and the blocked-label sweep. Project-specific
    bindings (tracker host/project id in `.claude/project_params.md`, route/status taxonomy in
    `.claude/workflow.md` §3 plus any `workflow_overrides.md` delta) live in the consumer, while
    severity thread-tag conventions live in `project_patterns.md`.
  * `core/commands/dispatch.md` and `core/commands/close.md` — the two human gates (chapter 4). They
    ship with the always-selected `core` layer — not the optional `tooling` layer — because the gates
    the portable `manifesto.md` §1/§9 texts point at must exist in every consumer regardless of which
    optional layers it vendors. Landing at `.claude/commands/` uses the ordinary `core/*` prefix-strip
    mapping, the same one every other `core/` file uses — no separate carve-out is needed for these two,
    unlike `tooling/commands/sync-instructions.md` below.
* **`tooling/`** — the executable layer: the machinery a consumer needs to *keep* its vendored
  instructions honest and in sync. Unlike `core/` and `stack/<name>/` it ships scripts, not prose, but it
  is vendored exactly like them (into `.claude/tooling/`, under the same manifest and the same drift
  guard), so the tooling cannot drift per consumer either. Today: `tooling/apply.sh` (the sync entry
  point every consumer trampoline calls), `tooling/instructions-drift.sh` (the CI drift guard),
  `tooling/sync-instructions.sh` (the CI sync button), `tooling/commands/sync-instructions.md` (its
  local slash-command counterpart — the one destination-mapping carve-out described below),
  `tooling/provision-tracker.sh` (one-shot tracker label provisioning) and `tooling/hooks/` (the
  `session-hygiene.cjs` PreToolUse guard, the `architect-default.txt` SessionStart text, and the
  `version-check.cjs` SessionStart pin-vs-latest warning).
* **`stack/<stack>/`** — stack-specific instruction facts, still project-agnostic. `stack/java/` today
  (Maven/JUnit5/AssertJ conventions); other stacks land as they are onboarded. A consumer vendors
  `stack/<stack>/` as its own selected layer, chosen in `--layers`, not by a pointer from a core
  `SKILL.md`: `core/` is copied verbatim into every consumer, so it cannot carry a consumer-specific
  reference without drifting. Stack-layer facts reach a role through that consumer's own
  `project_patterns.md`, which stays per-project.
* **What never lives here (by design).** Anything project-specific — the project-context part of a
  consumer's `AGENTS.md`, its `workflow_overrides.md`, `project_params.md` and
  `module-lifecycle_overrides.md` (seeded once from the templates here, then owned by the consumer),
  each role's `project_patterns.md`, and the git-ignored `agent_config.md` — stays **per-project**. This
  repository has no opinion on a specific project's module map, tracker host, or release mechanics; it
  carries only what is true across every consumer.

### `bootstrap.sh` — flag reference and mechanics

`bootstrap.sh` (repo root, bash) is the "reuse by instruction" entry point: it vendors the selected
layers from a pinned tag of THIS repository into a consumer's `.claude/`, stamping every vendored file
with the VENDORED header (except `.txt` hook payloads, see below) and writing a checksum manifest the
consumer's own CI can verify without ever talking to this repository.

```sh
./bootstrap.sh --target <path-to-consumer-repo> --layers core,tooling,stack/java --tag <tag>
```

**This flag set is part of this repository's public API**, together with the manifest format and the
vendored destination paths: an incompatible change to any of them — one that makes an existing
consumer's re-vendor fail — is a **major** version bump, never a quiet one.

* `--target` — the consumer repository's working copy; its `.claude/` directory is created/updated in
  place. Required.
* `--layers` — comma-separated layer list. `core` is (almost) always selected; `tooling` is added by any
  consumer that wants the sync/drift/hook machinery; `stack/<name>` is added per the consumer's stack.
  **Required on a first run only** — on a re-sync it is read back from the target's existing
  `.claude/instructions.yml` (`# layers:`), so a trampoline needs nothing but `--target` and `--tag`.
  Passing it explicitly on a re-sync is how a layer is added or dropped.
* `--tag` — the pinned tag to vendor from. Required. Vendoring is **never** done off a branch tip —
  always a tag, so what a consumer runs under is explicit and changes only by a deliberate re-run, never
  silently under a running task. The tag must exist in `--source`'s history and must actually carry every
  selected layer: `tooling/` ships from `v1.3.0` on, so vendoring it from `v1.2.0` or older fails with
  `ERROR: layer 'tooling' is empty (or does not exist) at tag …`.
* `--source` (optional) — this repository's own working copy, if `bootstrap.sh` is not being run from
  inside it (defaults to the directory containing the script). Used only to read the pinned tag's file
  contents.
* `--source-url` (optional) — the URL recorded on the manifest's `# source:` line. Defaults to this
  repository's canonical clean URL and never trusts a working copy's `origin` remote for this purpose: an
  `origin` remote can carry a live embedded credential, or (under an in-network CI rewrite) a host alias
  that only resolves from inside a job container — neither belongs in a file a consumer commits. Whatever
  ends up recorded — the default or an explicit override — has any `user[:pass]@` userinfo stripped
  before it is written, so that line always stays the real, externally-usable clone URL.
* `-h` / `--help` — print the usage block and exit.

**Preflight, before the first byte is written.** `node` must be present when `tooling` is selected; every
selected layer must exist and be non-empty at the tag; the target's `.gitlab-ci.yml` must not have a
begin marker without an end marker; and it must not define its own top-level `instructions-drift:` or
`sync-instructions:` job outside the managed block. Each of these is a hard stop that leaves the target
untouched — a check that fired later would leave a half-wired repository behind.

**What it does, mechanically.** Reads every file of the selected layers at the pinned tag (via
`git show`, never checking out the tag as a working tree — safe to run from any branch, including a dirty
one) and copies each to its mapped destination under `<target>/.claude/` with the VENDORED header
inserted. Destination mapping is `.claude/<layer-path>` verbatim, with two carve-outs: the `core/` prefix
is stripped (its content lands directly under `.claude/`), and `tooling/commands/*` also drops its layer
prefix, landing at the fixed `.claude/commands/` path Claude Code itself requires for slash-command
discovery (a product constraint, not a project choice) rather than under `.claude/tooling/commands/` like
the rest of the layer. It then computes the sha256 of each vendored file **as it lies on disk** (header
included) and (re)writes `<target>/.claude/instructions.yml` — a `sha256sum(1)`-compatible manifest
(`#`-prefixed lines are a comment header carrying the source repo, the pinned tag and the layer set;
every other line is `sha256  path`, verifiable directly with `sha256sum -c --strict
.claude/instructions.yml`, no `yq`/`python` needed anywhere, including in CI).

The **VENDORED header** is written in each file's own comment syntax — an HTML comment for markdown, `#`
for shell, `//` for JavaScript — and placed after a shebang line or a markdown frontmatter block when
there is one, so a vendored script stays executable and a vendored `SKILL.md` keeps its frontmatter
first. One carve-out: a `.txt` hook payload (e.g. `tooling/hooks/architect-default.txt`) gets no header
at all, because that file is read verbatim into a live session's stdout (a SessionStart hook) and there
is no plain-text comment syntax that would stay invisible there — it is still hashed as-is into the
manifest and stays covered by the drift guard, so nothing is lost; the header was informational only.

The **executable bit** is carried across both ways for files that have it at the tag: a filesystem
`chmod +x`, and — when the target is a git working tree — an explicit `git add --chmod=+x` **in the
target's git index**. The second is needed on a `core.filemode=false` checkout (the default on a Windows
clone), where git ignores the on-disk bit and a later `git add -A` would stage the file as non-executable
regardless. Note the side effect: on every platform, those files are left **staged** in the target's
index.

It also **prunes**: any path listed in the consumer's previous `instructions.yml` that the new vendored
set no longer contains (a file dropped or renamed between tags, or a whole layer removed from `--layers`)
is deleted and reported. The candidate set is exactly the old manifest's path list — never a walk of
`.claude/` — so nothing the consumer owns can be caught by it, and the sync leaves a tree matching the
new manifest exactly.

**Seeding (post-vendoring, runs regardless of `--layers`).** It copies **three** project-owned files from
the `.claude/templates/` versions it has just vendored, with the VENDORED header stripped — the seeded
copy belongs to the consumer, so a "do not edit here" banner on it would say the exact opposite of what
it is for:

| Seeded to | From | What the script tells you |
|---|---|---|
| `.claude/workflow_overrides.md` | `.claude/templates/workflow_overrides.md` | ships filled with "no deviations" — edit only where this project genuinely differs |
| `.claude/project_params.md` | `.claude/templates/project_params.md` | **open it and fill it in** (a role HALTs on a value still in `<...>` form) |
| `.claude/module-lifecycle_overrides.md` | `.claude/templates/module-lifecycle_overrides.md` | ships filled for a project **with** modules — if this one has none, say so in its one-line §0 override |

The three obligations are genuinely different, which is why the script reports them in three different
sentences rather than one blanket "fill it in". Seeding happens **only when the destination does not
exist**: an existing file is reported and left byte-for-byte alone, never overwritten, because a
consumer's filled-in tracker id, agent identities and recorded deviations are irreplaceable by anything
this script knows. None of the three is listed in `instructions.yml`, so all three are deliberately
outside the drift guard — editing them is what they are for. When a template is absent (the layer
carrying it was not selected, or the pinned tag predates it) that file is silently skipped, which is not
an error.

That never-overwrite rule protects only these three destinations — **it does not protect a hand-written
`.claude/module-lifecycle.md`**, which is a vendored path now and is replaced by the copy step above. See
Step 2's migration note for the semantic flip that causes and what to do about it.

**Wiring (only when the `tooling` layer is selected).** After vendoring, `bootstrap.sh` connects the
layer to the consumer, idempotently:

* `.gitlab-ci.yml` — an agent-core **managed block**, delimited by `# >>> agent-core managed block …` /
  `# <<< agent-core managed block …`, carrying **two** jobs:
  * `instructions-drift`, which runs `sh .claude/tooling/instructions-drift.sh`;
  * `sync-instructions` (`when: manual` — the button), which runs `bash .claude/tooling/sync-instructions.sh`.

  A re-run replaces only the block and never touches the consumer's own jobs; the file is created if
  absent. Both jobs' stage is picked from the consumer's own `stages:` list (`verify` if present, else
  `test`, else the first stage; `test` when there is no `stages:` key at all — it is part of GitLab's
  default stage list). When there is no consumer YAML to pick from — the file was absent, or holds
  nothing but comments, the ordinary case for a new consumer — nothing is detected at all: the stage is
  `verify` and the managed block declares that `stages:` list itself. Marker matching tolerates a
  CRLF-stored file, so a Windows-edited consumer does not accumulate a second block per sync. No
  `include: project: … ref:` is ever emitted for
  `instructions-drift`: that would be a **second pin** drifting away from the manifest, and the drift
  guard is deliberately self-contained (it reads only files already in the repo, no network at CI time).
  `sync-instructions` is the one deliberate exception — pressing that manual button does talk to the
  network, by design.
* `.claude/settings.json` — three hook entries (PreToolUse `session-hygiene.cjs` on the `Skill` matcher;
  SessionStart `architect-default.txt` with no matcher; SessionStart `version-check.cjs` on the `startup`
  matcher) pointing at the vendored `.claude/tooling/hooks/` paths. The merge is done with `node` (a JSON
  parser, not `sed`) so every other key survives; an older hand-copied entry pointing at
  `.claude/hooks/…` is migrated in place rather than duplicated. The file is created if absent.

Both wiring writers rewrite a file only when the result actually differs, and the seeding step writes
nothing at all once the three project-owned files exist, so **a re-run at the same tag is a
byte-identical no-op**.

`bootstrap.sh` itself is **not** vendored into a consumer — the vendored *content* always comes from the
pinned tag, and so does `tooling/apply.sh`, which the consumer's trampoline runs out of a fresh clone of
this repository at that tag.

### The `tooling` layer — mechanics

`bootstrap.sh` is the low-level vendoring engine. What a consumer actually invokes is `tooling/apply.sh`,
run **from a clone of this repository checked out at the tag being applied**:

```sh
# The whole of a consumer-side entry point (CI sync-button job, slash command):
git clone --depth 1 --branch "$TAG" https://gitlab.com/kekrop-lab/agent-core/instructions.git /tmp/agent-core
/tmp/agent-core/tooling/apply.sh --target "$PWD" --tag "$TAG"
```

**The trampoline contract.** A consumer never carries sync logic of its own — its entry points are
3-5-line trampolines that clone this repository at the target tag and hand over to the `apply.sh` *of
that tag*. The logic for tag X therefore always ships with tag X: no self-update problem, no
manifest-format migration to negotiate, and no logic fork between the CI job and the slash command.

`tooling/apply.sh --target <repo> --tag <tag> [--layers …] [--source …] [--source-url …]`:

1. resolves the layer set (`--layers`, else the target manifest's `# layers:` line);
2. switches the target repo to branch `chore/agent-core-<tag>` (created off the current HEAD if absent) —
   the target's working tree must be clean, so the resulting commit is the sync and nothing else;
3. delegates the vendoring and the CI/settings wiring to `bootstrap.sh` (it never re-implements them);
4. self-checks the result by running the freshly vendored drift guard;
5. commits, with an English message recording the pin bump and the layer set.

It deliberately does **not** push and does **not** open a merge request: those belong to the entry points
that own the credentials and the review flow. Running it locally has no side effect outside the target
working copy.

**Drift guard.** `tooling/instructions-drift.sh` is the CI-side enforcement of "instructions are never
edited in place": it verifies every manifest hash (`sha256sum -c --strict`) *and* diffs the vendored file
set on disk against the manifest's file list, so an orphan or a hand-edited file fails the pipeline
(chapter 4 lists the path set it walks). It is self-contained — `sh` + coreutils + `awk`, no network, no
`yq`/`python`. Two call sites, one file: a consumer runs the vendored copy
(`sh .claude/tooling/instructions-drift.sh`, wired by the managed block), while agent-core itself runs it
from source (`sh tooling/instructions-drift.sh`), its own `.claude/` being vendored from an older pinned
tag.

**The sync button (`sync-instructions`).** A `when: manual` CI job in the same managed block, running the
vendored `tooling/sync-instructions.sh`. On top of the `apply.sh` trampoline contract it:

1. resolves the tag to sync to — the `AGENT_CORE_TAG` pipeline variable if set, else the **latest** tag of
   agent-core (`git ls-remote --tags` + version sort);
2. reads the agent-core URL from the consumer's own `.claude/instructions.yml` `# source:` line (the
   single pin — no second hardcoded URL in the job);
3. clones agent-core at that tag and runs *that clone's* `tooling/apply.sh --target "$PWD" --tag <tag>`,
   exactly per the trampoline contract — no sync logic of its own;
4. if `apply.sh` produced no commit (the consumer is already at that tag), exits `0` with an explicit
   "already up to date" message rather than failing on an empty diff;
5. otherwise pushes the result branch (`chore/agent-core-<tag>`) back to the consumer and opens a bump-MR
   via the REST API, **skipping MR creation gracefully** if one is already open for that branch — a
   re-press before the first MR is merged fetches the existing branch first, so `apply.sh` continues from
   it (finds no drift, commits nothing) instead of creating a second, divergent commit that a plain push
   would reject.

**Credentials.** The job needs the masked, protected, group-level `AGENT_CORE_SYNC_TOKEN` (Developer,
scopes `api` + `write_repository`) — `CI_JOB_TOKEN` cannot push. It always pushes the result branch and
calls the MR REST API against this consumer's own instance. Cloning agent-core is credentialed with the
same token **only when** the agent-core source host (the manifest's `# source:` line) matches this
consumer's own CI host (`CI_SERVER_URL`) — compared on the raw, **pre-rewrite** values of both, before
any `AGENT_CORE_CI_SERVER_URL` override is applied to either side. Comparing post-rewrite values would be
a tautology the moment that override is set, since the override always retargets this consumer's own CI
host onto its in-network alias, making the two sides equal by construction no matter where agent-core
actually lives. On the raw comparison: a match is the self-hosted-on-the-same-instance case; any other
host (a public, credential-free agent-core repository being the common one) is cloned anonymously, so a
token scoped to this consumer's instance is never sent to a host it was never provisioned for — which
would otherwise get a 401 instead of the anonymous 200 an unauthenticated clone gets. The job fails fast
with a clear message if the variable is unset, before touching anything.

**In-network URL override.** The optional group-level `AGENT_CORE_CI_SERVER_URL` (chapter 3) makes
`sync-instructions.sh` rewrite the scheme+host+port of this consumer's own two endpoints — the push URL
built from `CI_SERVER_URL` and the MR REST base built from `CI_API_V4_URL` — unconditionally, keeping
each URL's own path part. The agent-core source endpoint is rewritten too, but only when it already names
this consumer's own CI host on the same pre-rewrite comparison the credential decision uses: a genuinely
foreign agent-core source (the public canonical repository being the common case) is left untouched
rather than retargeted onto the in-network alias, which would otherwise clone the wrong repository
entirely. The variable must be a bare `scheme://host[:port]` base (http/https only) — anything else is
rejected with an error. It is not provisioned by `bootstrap.sh`.

**Git identity (CI).** The Runner configures push credentials (`credential.helper` / `http.extraheader`)
but never a `user.name`/`user.email` — a bare CI image has neither, and `apply.sh`'s commit step would
fail on it. `sync-instructions.sh` sets a local (non-`--global`) identity on the target checkout before
delegating, from the predefined `GITLAB_USER_NAME` / `GITLAB_USER_EMAIL` job variables (falling back to a
generic `agent-core sync` identity if those are ever absent), so the resulting commit is attributed to
whoever pressed the button.

**Image.** `alpine:3.20` with `bash git coreutils diffutils nodejs curl` installed via `apk` (mirroring
the `instructions-drift` job's style) — `node` because `apply.sh`/`bootstrap.sh` need it whenever the
`tooling` layer is selected, which it always is here by construction.

**The sync command (`/sync-instructions`).** The local, working-copy counterpart of the button, vendored
as `tooling/commands/sync-instructions.md` → `.claude/commands/sync-instructions.md` (the one
destination-mapping carve-out). **Zero logic fork with the button:** the command synthesizes the same
CI-shaped environment (`CI_SERVER_URL`, `CI_API_V4_URL`, `CI_PROJECT_ID`, `CI_PROJECT_PATH`,
`CI_DEFAULT_BRANCH`, `GITLAB_USER_NAME`/`GITLAB_USER_EMAIL`) from the working copy's own git remote and
`glab`, then runs the **same, unchanged** vendored `.claude/tooling/sync-instructions.sh`. Three
differences from the button, all by design:

* **Credential.** The button's `AGENT_CORE_SYNC_TOKEN` is a CI-only group variable; the command instead
  reads the *current user's own* personal token (an already-exported `AGENT_CORE_SYNC_TOKEN` or
  `GITLAB_TOKEN`, else `glab auth status --show-token`) — same scopes, never the shared group secret.
* **No in-network URL override.** That rewrite exists only because a CI job runs inside a docker
  container that cannot reach GitLab's own `external_url`; a local session talks to the real,
  externally-reachable host directly, so no rewrite is needed or applied.
* **Working-copy visibility.** It requires a clean working tree (`apply.sh`'s own precondition) and
  **leaves the working copy switched to `chore/agent-core-<tag>`** when it produces a sync — the same
  branch switch the button does inside its throwaway CI checkout, but visible here because this working
  copy is the one being synced. It never merges the resulting bump-MR; review its diff first, same as the
  button.

**Tracker provisioning.** `tooling/provision-tracker.sh` creates the label taxonomy the vendored
instructions assume (Step 8), with colors and descriptions baked in:

```sh
GITLAB_TOKEN=<pat> tooling/provision-tracker.sh --project <id-or-encoded-path> --host <base-url> [--dry-run]
```

It only ever creates absent labels (never edits or deletes), so re-running it is a no-op, and `--dry-run`
prints the exact delta without a single write call. `module::*` labels are **not** provisioned — agents
record them during real work, as modules actually appear — and neither are the group-level `repo::*`
labels shared across the group.

---

## 6. Contribution rule

Instructions are **never edited inside a consumer repo**. If an agent finds a broken or ambiguous
instruction while executing a task in a consumer project, it does **not** patch it locally: it **pauses
that task** (`status::awaiting-answer`, escalated to the user per that project's workflow rules) and the
fix becomes a **Task in this repository's own tracker**. Once merged here, the fix reaches every consumer
through the sync mechanism above — never by a one-off local edit that then has to be reconciled later.

A consumer's local `.claude/` copy of `core/`, `tooling/` and any selected `stack/<name>/` converges with
this repository via `bootstrap.sh` re-runs at a pinned tag — never by hand-copying files after the fact.
This repository carries no list of who currently consumes it: that information lives in each consumer's
own docs, never here.

## 7. License

MIT — see [`LICENSE`](LICENSE).

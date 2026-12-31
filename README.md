# agent-core/instructions

Portable, layered instructions for AI coding agents (Architect / Coder / QA / Reviewer / Runner /
Tech-Writer / DevOps). This repository is the **single source**; a consumer project holds a **synced
copy**, never a hand-edited fork.

**What this is.** A multi-agent, role-based AI coding workflow for [Claude Code](https://claude.com/claude-code).
Separate roles (Architect, Coder, Reviewer, Tech-Writer, DevOps and others) work through GitLab, which
serves as both the tracker and the memory bus between sessions. Humans keep the gates: nothing is
dispatched, closed or released without a human-invoked command (`/dispatch`, `/close`, `/turnkey`,
`/release-turnkey`). Every change goes through a merge request reviewed by a separate Reviewer role and
merged only on a green pipeline plus its approval. The instructions are vendored into your repository at a pinned tag
and hash-checked in CI, so a local edit turns the pipeline red.

**Who it is for.** Teams that already use GitLab and Claude Code and want a repeatable, reviewable agent
process. **Not for you** if you have no GitLab instance you control or do not use Claude Code; see
[chapter 1](#1-what-this-is-and-whether-you-need-it) for the full argument.

**Recommended install.** Hand this README to Claude Code in your repository and ask it to set up
agent-core; [chapter 2](#2-getting-to-a-working-setup) is written so that an agent can follow it end to
end. Installing by hand is the same chapter 2.

**Canonical home:** <https://gitlab.com/kekrop-lab/agent-core/instructions> (releases, `install.sh`,
contributions). Reading this on the GitHub mirror? Go there.

## Table of contents

| Chapter | Who it is for |
|---|---|
| [1. What this is and whether you need it](#1-what-this-is-and-whether-you-need-it) | Anyone deciding whether to adopt this at all: the problem it solves, the layer seam in a few lines, what lands in your repository. |
| [2. Getting to a working setup](#2-getting-to-a-working-setup) | Someone installing it. **Everything mandatory, in mandatory order** — Step 1 to Step 8, then an explicit "this works now". Read only this chapter to install. |
| [3. The CI sync button](#3-the-ci-sync-button) | Someone who wants re-vendoring to happen from a button in GitLab instead of a local command. One optional capability; skippable in full. |
| [4. What now happens by itself](#4-what-now-happens-by-itself) | Someone who has installed it and wants to know what the machinery will do unprompted — the red pipeline that is a feature, the stale-pin warning, the refused second role. Nothing to set up here. |
| [5. Reference](#5-reference) | Someone debugging, extending, or asking "which files are mine and which must I not touch". Points at the facts in `docs/vendoring/` (`VEN-BOOT-*`), where the `bootstrap.sh` invocation contract lives, and carries a [command index](#command-index) naming the vendored slash commands. **Nobody should need this chapter to install** — if you do, chapter 2 is at fault. |
| [6. Contribution rule](#6-contribution-rule) | Anyone who found a broken or ambiguous instruction while working in a consumer project. |
| [7. License](#7-license) | — |

**Chapters are numbered and never renumbered.** Other files in this repository reference these sections
by number; new material is appended inside a chapter, never inserted as a new chapter in the middle.

---

## 1. What this is and whether you need it

**GitLab and Claude Code are part of this methodology, not a pluggable layer you can swap out.** The
tracker (self-hosted GitLab, via the MCP tools under `tooling/mcp-gitlab/`) is the memory bus between the
stateless agent sessions this project dispatches — handoff signalling, the status lifecycle, merge-request
review threads and the execution report are exactly the state that has to survive a session ending, and
nothing about them is optional set-dressing on top of a tracker-agnostic core. Claude Code is the same
kind of dependency one layer down: its hooks are what makes a prohibition mechanically enforced rather than
prose a session might skip, its dispatch mechanic is what makes "fresh, memory-less session per round"
true rather than aspirational, and its one-role-per-session guard is what keeps a role's own authority
boundary from being unenforced self-discipline. If either is a non-starter for you — no GitLab instance
you control, no Claude Code — this is not the tool for you, and it is worth knowing that now rather than
partway through [chapter 2](#2-getting-to-a-working-setup)'s install steps. The full argument, and the two
alternatives considered and rejected (a GitLab-less trial mode, a pluggable-tracker abstraction), are in
[`docs/process/methodology-platform.md`](docs/process/methodology-platform.md) (PROC-PLATFORM-1 to PROC-PLATFORM-10).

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
  the dispatch loaders, the workflow methodology, the field notes, the
  fill-in templates, the human gate commands. Copied verbatim into every consumer.
* **`tooling/`** — the executable layer: the drift guard, the CI sync button and its slash-command
  counterpart, the tracker-label provisioner, the Claude Code hooks, the `agent-row` mod that draws
  the row of a subagent. Vendored unconditionally, like
  `core/`: the hooks are what mechanically enforce the contract `core/` writes down, and everything in
  chapters 3 and 4 assumes it.
* **`stack/<name>/`** — facts that are still project-agnostic but apply only to some projects: a stack
  (`stack/java`), the opt-in module lifecycle (`stack/modules`, for a project whose source tree has
  modules), the opt-in documentation contract (`stack/docs`, a checked fact format for `docs/` with a
  blocking CI job — selecting it means migrating `docs/` in the same merge request) or the opt-in UI
  design layers (`stack/ui`, the stack-neutral part; `stack/ui-web` and `stack/ui-react-native` sit on top of
  it and require it, so selecting either pulls `stack/ui` in automatically) or the opt-in Angular layer
  (`stack/angular`, the project structure and stack conventions of an Angular web frontend; it requires `stack/ui-web`,
  so selecting it pulls `stack/ui-web` and `stack/ui` in automatically, and it ships no role) or the opt-in React layer
  (`stack/react`, for a React web frontend built with Vite and React Router; it requires `stack/ui-web` and ships no role)
  or the opt-in requirements layer
  (`stack/requirements`, for a project whose requirements come from a product owner; it requires `stack/docs`, so
  selecting it pulls `stack/docs` in automatically, and it adds the Analyst layer role) or the opt-in container layer
  (`stack/container`, the documentation for a project that builds a container image of its own in CI with the hidden job
  `.container-image-build` a job extends and sets by variables only, on the osscontainertools kaniko fork, with no
  privileged mode and no Docker socket; the job itself is part of core, so every consumer has it, selected or not;
  it requires nothing and ships no role). The only layers there is anything to choose: `--layers` selects these and nothing else.
* **Never here:** anything true of one project only — your domain, your tracker id, your module map,
  your identities. Those live in files the consumer owns, described below and detailed in
  the layer-seam facts `VEN-SEAM-1` to `VEN-SEAM-14` (`docs/vendoring/`).

### What lands in your repository

After [chapter 2](#2-getting-to-a-working-setup), your repository contains three kinds of file:

| Kind | Where | Who owns it |
|---|---|---|
| **Vendored** — listed in `.claude/instructions.yml`, hash-checked, never hand-edited | `.claude/manifesto.md`, `.claude/workflow.md`, `.claude/skills/*/SKILL.md`, `.claude/agents/*.md`, `.claude/templates/**`, `.claude/tooling/**`, `.claude/skills/agent-row/**`, ... | agent-core; updates by re-vendoring |
| **Seeded once, then yours** — written by `bootstrap.sh` only when absent, never overwritten, never in the manifest | `.claude/AGENTS.md`, `CLAUDE.md`, `.worktreeinclude`, `.claude/workflow_overrides.md`, `.claude/project_params.md`, `.claude/module-lifecycle_overrides.md` (only with the `modules` layer), `.claude/docs-facts.json` (only with the `docs` layer), `.claude/skills/*/project_patterns.md` | you | <!-- check-references: allow -->
| **Yours from the start** — `bootstrap.sh` never creates or touches them | `.claude/agent_config.md`, `.claude/secrets/`, your own slash commands | you |

Two contracts ship as a **vendored half plus a project-owned half**, and it is worth learning the shape
once, because both halves are read as one document:

| | vendored (drift-guarded) | project-owned (seeded once, yours after that) |
|---|---|---|
| workflow methodology | `.claude/workflow.md` | `.claude/workflow_overrides.md` |
| module lifecycle (only with the `modules` layer) | `.claude/stack/modules/` role files, rules tagged §0-§5 | `.claude/module-lifecycle_overrides.md` | <!-- check-references: allow -->
| your coordinates | — | `.claude/project_params.md` |

**Precedence is absolute: the project-owned file always wins.** A plain `## N.` section replaces the
vendored section of the same number **wholesale** (the default); a section `## N. (amend)` changes only
the points it opens with `Replaces <name>:` or `Adds:`, every unstated point stays in force, and a
`Replaces` naming a point absent from the vendored section is a HALT. **Sections in an overrides file are numbered by the
vendored section they replace or amend**, never by their own sequence: an override of §4 is called `## 4.` even <!-- check-references: allow -->
if it is the only section in the file. The portable layer references those sections by number, so
numbering them 1, 2, 3 as they are added makes every such reference lie silently.

The third file is different in kind: `project_params.md` holds **no prose at all**, only values — which
host, which id, which command, which identity — and it is the one file that genuinely **must be
filled**. A role that needs a value still in `<...>` form HALTs rather than guessing. The two
`*_overrides.md` files ship **filled** with a working default and may be left exactly as they are.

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

**When none of this is needed at all.** Cloning a repository that *already* has agent-core vendored is
already a working setup — the committed `.claude/` **is** the installation, and Claude Code loads it the
moment it opens the repository. Nothing has to be installed, run or unpacked; the only pieces that are
not in the clone are the ones nobody commits (`.claude/secrets/`, Step 7, and the optional
`.claude/agent_config.md`, Step 6). `install.sh` and `bootstrap.sh` exist to **create** a consumer, or to
**move** an existing one to a newer tag — never as a step of ordinary day-to-day work.

**Prerequisites — mandatory, all of them, before Step 1:**

* A **GitLab** project acting as both your issue tracker and your git hosting — this toolchain
  (REST/`glab`, the CI jobs, the group access token in chapter 3) assumes GitLab specifically, not
  "some git host plus some tracker".
* `git` and `bash`.
* Coreutils, including `sha256sum` (the manifest and the drift guard are built on it).
* `node` — **required, unconditionally**. The `tooling` layer is always vendored, and `node` both wires
  its hooks into `.claude/settings.json` (a JSON merge, never `sed`) and runs them afterwards — the
  session-hygiene hook is the mechanical enforcement of "one session = one role".
* `curl` — **required** by `tooling/provision-tracker.sh` (Step 8) and `tooling/provision-identities.sh`
  (Step 7).
* Claude Code itself, obviously — this whole repository is instructions for it.
* `glab`, authenticated against your GitLab host — not used by Steps 1-8 themselves, and not what a
  dispatched agent runs on once the `tooling/mcp-gitlab/` server is adopted: agents use its MCP tools
  for every tracker mutation, label, MR thread and handoff mechanic instead (facts `MCP-*` under `docs/mcp/`).
  `glab` remains the escape hatch for a human at a terminal and for CI outside that
  infrastructure — install and authenticate it if you expect to operate
  outside the MCP path. It is also what drives the `/sync-instructions` slash command
  ([chapter 3](#3-the-ci-sync-button)).

Step 1's `install.sh` re-checks the tools the installation itself runs on — `git`, `bash`, coreutils and
`node` — before it clones or writes anything, and reports **every** missing one in a single pass; `curl`
is a warning rather than a stop, since the install itself never calls it. The other three prerequisites
it does **not** check and cannot: the GitLab project, Claude Code itself and `glab` are yours to have in
place.

**"Re-checks" is literal, and it matters for the by-hand route.** `bootstrap.sh` runs the identical
preflight before writing a byte into `--target` (full detail:
facts `VEN-BOOT-12` to `VEN-BOOT-14`), so the clone plus
`bootstrap.sh` path (the *Doing it by hand* note, Step 2) tells you exactly as much as the wrapper does,
in one run.

### Step 1 — Download `install.sh` from the release page

> * **Mandatory**
> * **Scope:** once per install (it is a release artifact, not a tool you keep installed)
> * **~1 min** · prerequisite: `curl`, or a browser
> * **You get:** one runnable file with the tag it vendors already baked into it

Agent-core attaches a generated `install.sh` to its releases. The **Assets** section of a release page is
the authority on whether a given tag carries one; for a tag that does not, use the *Doing it by hand*
note at the end of Step 2 — the same clone plus the same `bootstrap.sh` call, with an identical result.

The asset is neither a copy of `bootstrap.sh` nor a generic downloader: the release's **own tag** and
clone URL are baked into it when that release is published, so the file taken from the `vX.Y.Z` release
page vendors `vX.Y.Z` and can vendor nothing else. That is how "which version am I installing" answers
itself — a release artifact is pinned by construction, and vendoring is never done off a branch tip.

```sh
TAG=v2.71.0   # the release you are vendoring — the repository's Releases page lists them
curl -fLO "https://gitlab.com/kekrop-lab/agent-core/instructions/-/releases/$TAG/downloads/install.sh"
```

If you simply want the newest release, let GitLab resolve it — the downloaded file still carries that
release's tag baked in, so the result is exactly as pinned:

```sh
curl -fLO https://gitlab.com/kekrop-lab/agent-core/instructions/-/releases/permalink/latest/downloads/install.sh
```

Downloading it from the **Assets** section of the release page in a browser gives you the same file.

### Step 2 — Run `install.sh` from your repository

> * **Mandatory**
> * **Scope:** once per consumer project (and again on every re-vendor)
> * **~1 min** · prerequisites: Step 1; `git`, `bash`, coreutils and `node` on your PATH
> * **You get:** a populated `.claude/`, a checksum manifest, the three project-owned seam files, the
>   seven role `project_patterns.md` files, `.claude/AGENTS.md`, the root `.worktreeinclude` and `CLAUDE.md` all seeded, and
>   the CI job block and the hooks wired

From your consumer repository's working copy. This is the ordinary case and it runs exactly as printed —
nothing in it is a placeholder:

```sh
cd /path/to/your-consumer-repo
bash install.sh --target .
```

What that one command does, in order: verifies every prerequisite above and reports all missing ones at
once; clones agent-core at its baked-in tag into a private temporary directory it creates itself; runs
**that clone's** `bootstrap.sh` against `--target`; deletes the temporary clone; appends the three
`.gitignore` protection lines Step 3 is about, per line and only where they are missing; and prints what
was written plus the manual steps that follow (Steps 3-8). It holds no vendoring logic of its own — that
work is done by the `bootstrap.sh` *of the pinned tag*, which is why the wrapper cannot drift from the
release it came from, and why it is not a second place where updates are implemented.

Two variants modify that one command; neither is an extra run.

> * **Conditional — add your stack layer**
> * **Skip this if:** no `stack/<name>` layer matches your project. 
> * **What changes:** add `--layers stack/<name>`, i.e. `bash install.sh --target . --layers stack/<name>` —
>   one entry per stack your project actually uses. A stack layer adds stack-specific facts that every
>   role auto-reads via `stack/<name>/index.md`, so a role's `project_patterns.md` (Step 6) stays for
>   genuinely project-specific facts only.

> * **Conditional — point at your own agent-core with `--source-url`**
> * **Skip this if:** you vendor from the canonical
>   `https://gitlab.com/kekrop-lab/agent-core/instructions.git`.
> * **What changes:** append
>   `--source-url https://gitlab.example.com/your-group/agent-core.git` — the URL where **you** host or
>   fork agent-core; `install.sh` forwards it to `bootstrap.sh` unchanged and does not itself clone from it.
> * **Why:** it becomes the `# source:` pin the sync button, `/sync-instructions` and the stale-pin hook
>   all read the agent-core clone URL from later — the flag's full semantics are in
>   fact `VEN-BOOT-9`.

This is safe to run against a dirty working tree (the tag is never checked out over your files — only
file contents are read from it) and writes only under `.claude/`, plus the repository-root `.worktreeinclude` and `CLAUDE.md`
(seeded only when absent — Step 4), plus the managed block in `.gitlab-ci.yml`, the hook entries, the
two notification keys and the `model` key in `.claude/settings.json`, and the three missing-only lines it
appends to `.gitignore`. It does **not**
commit anything; that is Step 4. Re-running it at the same tag afterwards is a byte-identical no-op —
`.gitignore` included, since a line already present is never appended twice. The full flag reference and
mechanics are the `VEN-BOOT-*` facts.

**Doing it by hand.** `install.sh` is a convenience wrapper around a clone plus a `bootstrap.sh` call,
and running those two commands yourself gives the identical result. Do that when there is no release
artifact to download: an unreleased or dev tag, a fork whose releases you do not publish, or agent-core
re-vendoring its own `.claude/` (its dogfood re-vendor, `workflow_overrides.md#release-override`). Set `TAG` to the
tag you are vendoring — Step 1's variable, if you got that far — and run what the wrapper would have run
for you:

```sh
git clone --depth 1 --branch "$TAG" https://gitlab.com/kekrop-lab/agent-core/instructions.git /tmp/agent-core
/tmp/agent-core/bootstrap.sh --target . --tag "$TAG"
```

A shallow, single-tag clone is enough — but a clone it must be, and this is why the wrapper makes one
too: `bootstrap.sh` reads file contents **out of the tag's git objects** (`git ls-tree`, `git cat-file`), so it
needs a real git history next to it. Downloading that one script file cannot work, and neither can
copying a `.claude/` directory from another repository by hand — that produces no manifest, so the drift
guard has nothing to check and the central guarantee is simply absent.

The one thing this path does **not** give you is the `.gitignore` protection: `bootstrap.sh` never
touches that file (deliberately — it is also what the unattended CI sync job runs, and a `.gitignore`
mutation inside a sync commit would be a surprise), so on the hand path you add the three lines
yourself, **before** your first `git add .claude`:

```gitignore
/.claude/secrets/
/.claude/agent_config.md
temp_md/
```

Step 3 explains what each of the three is for, and how to check the protection actually holds.

### Step 3 — Verify the three protected paths are ignored

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~1 min** · prerequisite: Step 2
> * **You get:** confirmation that tokens and machine-local files stay out of the repository —
>   **before** the first `git add .claude`

Step 2's `install.sh` already put the three lines below into your `.gitignore`, creating the file if you
had none. It appends **per line and only where that line is missing** — never rewriting, reordering or
de-duplicating anything you already had — and names each line it appended in its output, so a re-run
appends nothing. There is nothing to type here; what is left is confirming the protection holds:

```sh
git check-ignore -v .claude/secrets/ .claude/agent_config.md temp_md/
```

Read the output as a checklist: one line per protected path, naming the file, line number and rule that
matched it — **all three paths must appear**. Ask git about the *rules* rather than about the working
tree, because at this moment none of the three paths exists yet: the secrets directory arrives in
Step 7, `agent_config.md` in Step 6's optional tail, and `temp_md/` the first time an Architect writes
durable run-state for a dispatch. Any check that inspects the working tree therefore has nothing to look
at and reports success just as happily on an empty `.gitignore` — it cannot fail, so it confirms nothing.
A path missing from the output has no rule behind it; if none of the three matched, the command prints
nothing at all and exits `1`.

What each line protects — worth knowing, because a line nobody can explain is a line somebody deletes:

* `/.claude/secrets/` — the agent PAT files (Step 7). Miss this line and you commit live tokens the
  first time you stage `.claude`.
* `/.claude/agent_config.md` — machine-local preferences (Step 6's optional tail); every machine has
  its own.
* `temp_md/` — the git-ignored scratch area for a dispatch run's durable state (the graph, the current
  round, each Task's stage), re-read after compaction (`workflow.md#creating-work-items`, `workflow.md#orchestrated-dispatch`).

**If you vendored by hand** — the clone + `bootstrap.sh` path in Step 2 — then nothing added anything:
`bootstrap.sh` never touches `.gitignore`, deliberately. Add the three lines yourself (that note prints
them ready to paste), then run the check above.

### Step 4 — Review and commit the vendored diff

> * **Mandatory**
> * **Scope:** once per consumer project (and again on every re-vendor)
> * **~5 min** · prerequisites: Steps 2 and 3
> * **You get:** the vendored state committed and pushed, so drift is measurable from here on

What `bootstrap.sh` wrote is exactly four things, and it is worth knowing their names before you look:

1. **`.claude/`** — the vendored files themselves plus `.claude/instructions.yml` (the checksum
   manifest: `# source:`/`# tag:`/`# layers:` header, then one `sha256  path` line per vendored file),
   plus the eleven seeded project-owned files that live under `.claude/` (the full list is fact
   `VEN-SEED-2`) —
   each reported by name in the script's output as "seeded" or "left untouched".
2. **`.worktreeinclude` and `CLAUDE.md`** — the two seeded project-owned files that are NOT under `.claude/`:
   `.worktreeinclude` (repository root) lists the git-ignored files this consumer keeps, and is never edited by
   the script (seeded once when absent, yours after that); `CLAUDE.md` is the two-line root import
   (`# <project> — Project Memory` + `@.claude/AGENTS.md`) that is what actually makes Claude Code load
   `AGENTS.md` every session. Same never-overwrite contract as the eleven files above; an already-existing
   `.worktreeinclude` or `CLAUDE.md` is left byte-for-byte alone and the script prints a reminder to add the
   `AGENTS.md` import by hand to `CLAUDE.md` if it already existed.
3. **`.gitlab-ci.yml`** — the agent-core **managed block**, delimited by
   `# >>> agent-core managed block …` / `# <<< …`, carrying the `instructions-drift` job, the manual
   `sync-instructions` job, the opt-in [`tooling-weakened-tests`](#the-weakened-tests-check) job, and — if you selected a layer that ships one — that layer's own CI job
   fragment(s) (`<layer>/ci/*.yml`, spliced in verbatim; see
   facts `VEN-WIRE-2` and `VEN-WIRE-3`). Your own jobs are
   outside it and untouched.
4. **`.claude/settings.json`** — the hook entries (the two GitLab fences only where `.mcp.json` is committed) pointing at the vendored `.claude/tooling/hooks/`
   scripts, plus the two notification keys, `agentPushNotifEnabled` and `inputNeededNotifEnabled`, set to
   `true`, and the `model` key set to `"opus"`, each only when the key was absent. A `subagentStatusLine`
   key is removed only when its command is exactly the one agent-core used to ship. Every other key in
   that file survives: the merge is done with a JSON parser, not `sed`.

A fifth file is changed, and `bootstrap.sh` is not what changed it: **`.gitignore`** — the three lines
`install.sh` appended after the vendoring run, or that you added by hand on the no-installer path
(Step 3). Commit it in the same commit — left behind, the `.claude/secrets/` protection exists only in
your working copy and never reaches anyone else who clones the repository.

```sh
git status   # everything new/changed should be under .claude/, plus .worktreeinclude, CLAUDE.md, .gitlab-ci.yml, .gitignore
git add .gitignore .claude .worktreeinclude CLAUDE.md .gitlab-ci.yml
git commit -m "chore: vendor agent-core instructions (core,tooling) @ $TAG"
git push
```

Step 5 fills `.claude/project_params.md` in, Step 6 fills `.claude/AGENTS.md` and the seven
`project_patterns.md` files in — all of them already seeded and already part of the commit above — and
Step 7 adds `.claude/secrets/` (git-ignored, never committed). Commit each edit the same way as you fill
it in.

### Step 5 — Fill in `.claude/project_params.md`

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~15 min** · prerequisite: Step 2 seeded the file
> * **You get:** the coordinates every role reads — without them, roles HALT instead of working

**Shortcut: `/onboard`.** Steps 5 and 6 together are the bulk of this chapter's manual effort — mostly
transcription of facts already visible in the repository and its git remote. Open a Claude Code session
and run `/onboard` (an Architect command, vendored with `core`) before doing either step by hand: it
reads the repository, infers what it safely can, asks only the handful of questions no repository can
answer on its own (domain, identity mode, communication language, release convention), and writes the
rest — never inventing a value it cannot infer or ask. It ends with an honest list of whatever is still
`<...>`; the rest of Steps 5 and 6 below is that fallback list, and the reference for what each field
means. Skip it entirely and answer every file by hand if you prefer — nothing below assumes you ran it.

This is the one file that ships as questions. Every `<...>` is an unanswered one, and an unanswered one
is a hard fail-stop: a role that needs a value still in `<...>` form halts with
`project parameters not configured: <which value>` rather than guess. A guessed host or project id
produces confident, wrong, hard-to-undo actions against a real tracker.

**Merge-gate settings (`project_params.md#merge-strategy`).** Wherever the host can block a merge on a gate leg by
configuration, turn it on — a leg left to a human remembering is the unmeasurable gate `workflow.md#commit-discipline`
warns against. The two project settings are `only_allow_merge_if_pipeline_succeeds` and
`only_allow_merge_if_all_discussions_are_resolved` (the precondition for an MR's own
`blocking_discussions_resolved` field to be truthful at all — with it off that field always reads `true`,
so the `mr_discussions`/`mr_merge` tools count threads directly instead of trusting it). **Recommended
default: both ON** — the accepted cost is that a single unresolved thread blocks the merge outright, and a
sub-session that ends its turn without resolving its own thread leaves a merge the Architect must clear
deliberately. Every leg ends in one of three recorded states in project_params.md#merge-strategy: **host-enforced**, **not enforceable,
hence checked by hand**, or **deliberately off, with its reason** — a project leaving either setting off
records that deviation and its reason there. `/onboard` reads the live settings and asks you to confirm;
re-check them against what the host actually answers at every release cut (`workflow.md#release-and-versioning`) — a stale
"on" is worse than no record. The merge method (merge commit vs. squash) and whether GitLab deletes the
source branch on merge are the same section's other two facts.

Not everything is due at once — the file states a deadline per section:

| Section | Due |
|---|---|
| project_params.md#tracker-coordinates tracker & repository coordinates (host, full path, numeric id, default branch) | **before you dispatch any role** |
| project_params.md#agent-identities agent identities (the table every `agents/<role>.md` loader names for the commit identity pair) | **before you dispatch any role** |
| project_params.md#document-set-of-record document set of record | before the first planning pass |
| project_params.md#quality-gate-commands quality gate commands | before the first commit ("this project has no gate" is a legitimate answer; an invented command is not) |
| project_params.md#release-and-versioning release & versioning | before the first release |
| project_params.md#branching-and-concurrency, project_params.md#merge-strategy, project_params.md#project-hooks | ship fully answered — change only if your project differs |
| project_params.md#label-vocabulary label vocabulary | ships as what Step 8 provisions, with three per-project slots |

**Filling project_params.md#tracker-coordinates has a second effect, and it is not automatic.** `bootstrap.sh`'s own step 6 reads these
same two rows (GitLab host, Numeric project id) to generate `<target>/.mcp.json` — one
`mcp-gitlab-<role>` server entry per role — but only on a run that starts *after* they are saved; the
very run that first seeds this file leaves them as `<...>`, so it generates nothing here, honestly,
rather than guess past an unanswered file. Once project_params.md#tracker-coordinates is filled, re-run Step 2's command (`bash install.sh
--target .`, or the by-hand `bootstrap.sh` call) to generate `.mcp.json`, commit it the same way as
Step 4, then run the identical command **once more** (or press `/sync-instructions`): the two hooks
this arms, `gitlab-fence.cjs` and `gitlab-secrets-file-fence.cjs`, read `.mcp.json` from git HEAD, never
the working tree the first re-run just wrote, so a generated-but-uncommitted copy arms neither. Skip
the second re-run and both hooks simply stay unwired — silently, with nothing on the console pointing
back here. Full mechanics: MCP-REG-10 (`docs/mcp/registration.md`).

Solo mode — one GitLab user and one `agent.pat` shared by every role — is a permanent, legitimate
choice for the project_params.md#agent-identities row above: fill a single row now and see Step 7 for provisioning.

Delete nothing: an empty section reads as "unanswered".

Its two companions need no work unless your project genuinely deviates. `.claude/workflow_overrides.md`
ships filled with "no deviations"; `.claude/module-lifecycle_overrides.md` exists only when you selected
the opt-in `modules` layer (Step 6 below) and ships filled with "no deviations" too. When
you do write an override, number its section by the vendored section it replaces, and say *why*: a
deviation without a reason is indistinguishable from a mistake, and the next reader will "fix" it.

### Step 6 — Answer `AGENTS.md`; fill in the seven `project_patterns.md`

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~30 min** · prerequisite: Step 2 seeded `.claude/AGENTS.md`, the root `CLAUDE.md` and the seven
>   role files
> * **You get:** a loadable always-on contract, and seven roles that will actually start work

**Ran `/onboard` in Step 5 already?** It filled this chapter's inferable facts too (stack, and every
role's build/test/gate commands, kept consistent across files) and asked its one open question here
(domain). What follows is the field-by-field reference, and the fallback for whatever it left `<...>`.

**`.claude/AGENTS.md`, the root `CLAUDE.md` and the seven `.claude/skills/<role>/project_patterns.md`
files are all already in place — there is nothing to copy or write for any of them.** Step 2's seeding
wrote every one from `.claude/templates/`, with the VENDORED header and (for `AGENTS.md` and the role
files) the whole fill-in preamble already stripped, so what you have is the file agents actually read,
not the template; `CLAUDE.md` has no template at all and was written directly, since its two lines are
fixed. What is left is answering what each one asks.

On `.claude/AGENTS.md`, there is one obligation left, and the script's own "seeded" message names it:
**answer AGENTS.md#global-directives** (domain, stack) — nothing else can write that for you. Everything else in Part 2
ships filled with the answer that is correct by default, and Part 1 is the vendored contract,
not yours to touch. No fail-stop guards this file — an unanswered AGENTS.md#global-directives stops nothing and silently lets
every role guess your domain, which is worse than a halt. Answer it before you dispatch anything.

**If your project has modules** — parts of the source tree built, tested, reviewed and declared done as a
whole — select the opt-in `modules` layer: add `stack/modules` to `--layers` (`--layers
core,tooling,stack/modules`). Its role files reach exactly the roles that need them, nothing in
`.claude/AGENTS.md` changes, and the sync seeds `.claude/module-lifecycle_overrides.md` (see
`stack/modules/README.md` in the agent-core source). **If it has none,** select nothing: no module,
freeze or review-closure text reaches any session. Declare `"noModules": true` in
`.claude/mcp-gitlab-config.json`, so `label_create` refuses a `module::*` label.

**If your `docs/` is written for agents and you want it checked mechanically** — kept as small,
ID-addressed facts with dependencies, requirement-to-test coverage and an exact list of what a change
affects — select the opt-in `docs` layer. If not, select nothing: no file, hook, CI job or config from
it reaches you. The normative contract is `stack/docs/docs-facts.md` (vendored to
`.claude/stack/docs/docs-facts.md`); this section says how to adopt the layer, not what the format is.

* **Selecting it, and what must land in the same merge request.** Add `stack/docs` to `--layers`
  (`--layers core,tooling,stack/docs`, plus any layer you already select) and sync. **The CI check is
  blocking from the first pipeline — there is no report-only mode — so one merge request carries all of
  this:** the layer itself; your existing `docs/` migrated into the fact format (a Tech-Writer pass
  guided by the contract); `testPaths` set in `.claude/docs-facts.json` to where your tests live (empty <!-- check-references: allow -->
  by default on purpose, since the layer guesses no test layout); and the first lock, written by
  `node .claude/stack/docs/tooling/docs-facts.cjs init`, then `check` run until it is clean. A pipeline
  of a project that selected the layer without migrating is red by design. Your `.gitlab-ci.yml` must
  have a `verify` stage, because the job runs there.
* **What appears in your repository.** (1) The contract, the checker script and the hook, vendored under
  `.claude/stack/docs/` (drift-guarded, never hand-edited). (2) A blocking CI job `docs-facts-check`
  in the managed block of `.gitlab-ci.yml`, which runs `check` on every pipeline; it is regenerated by
  every sync and gone when the layer is deselected. (3) A `PostToolUse` impact hook on
  `Edit`/`Write`/`MultiEdit`, wired into `.claude/settings.json`: after an agent edits a governed docs
  file it delivers the `impact` parcel (what is now stale, with before and after text); it never blocks.
  (4) `.claude/docs-facts.json`, the project config — **seeded once with the contract defaults, yours <!-- check-references: allow -->
  after that**, never overwritten by a later sync. The lock `docs/facts.lock` is written by the script <!-- check-references: allow -->
  only, never by hand.
* **The script commands.** Run from the repository root:
  `node .claude/stack/docs/tooling/docs-facts.cjs <command>`; exit 0 on success, 1 on findings or a
  refusal, 2 on a usage error.
  * `check` — the whole corpus, blocking, changes nothing: this is what CI runs.
  * `impact` — prints the parcel of everything stale or orphaned and what the edit changed; changes nothing.
  * `accept <ID...>` — after you reviewed the listed items, re-records them in the lock.
  * `init` — writes the first lock from the corpus as it stands; run once, at adoption.
  * `scopes` — lists the consistency-check scopes (folder, file, fact and pack counts).
  * `pack <scope> [--part N]` — prints one consistency pack: the scope's facts plus the facts around them.
  * `translate-plan <lang>` — lists the facts to translate and the translated ones to drop or move; changes nothing.
  * `translate-apply <lang> <file>` — records a translated batch (JSON) into the generated translation tree; never touches the lock.
* **The working loop** (docs-facts.md#working-loop): edit the docs, read the parcel the hook delivers, review each
  listed item, `accept` the reviewed IDs, repeat until `impact` is empty.
* **Two optional, on-demand steps** — neither gates a pipeline, and the layer never forces either into
  your release plan; adding them there is your own choice. **Consistency check** (docs-facts.md#consistency-check): the
  Architect runs `scopes`, dispatches one Reviewer per scope and part, each reads one `pack` and posts
  contradictions as comments on a carrier Task; run any subset, or every scope before a release.
  **Translation** (docs-facts.md#translation): a generated copy of the facts in another language, for humans only,
  refreshed incrementally by the Tech-Writer with `translate-plan` and `translate-apply`; `check` and
  the hook ignore the translation tree.
* **The honest limits.** `check` guarantees no dependent is skipped, not that an `accept` was a genuine
  review — every accept is a lock-file diff, reviewed in the merge request like any other change. The
  consistency check compares only facts within one scope or linked by a `depends` path (and only the
  capped context around a pack), so a contradiction between unrelated scopes is not found; it is
  advisory. The translation is for humans only: agents never read it as a source, hand edits to it are
  overwritten, and an error in it is fixed in the English fact. Full details: `stack/docs/README.md`
  and `stack/docs/docs-facts.md` in the agent-core source.

The root `CLAUDE.md` needs no answer at all: it is the fixed two-line import (`# <project> — Project
Memory` + `@.claude/AGENTS.md`, the project name taken from your target directory) that is what actually
makes Claude Code load `.claude/AGENTS.md` every session — without it, everything else in this chapter is
inert. **If you already had a `CLAUDE.md` before Step 2**, seeding left it byte-for-byte alone and printed
a reminder instead: add `@.claude/AGENTS.md` to it by hand — merging into your existing memory file is
your call, never the script's.

Open each role's `project_patterns.md` file directly and answer what it asks — the full seeding
mechanic (what got stripped, from which template) is facts `VEN-SEED-1` to `VEN-SEED-6`. If a dispatched
role hits an unanswered `<...>` in its own file, it HALTs and returns the question instead of guessing —
fill the value in and re-dispatch it, the same fail-stop shape `project_params.md` already uses
(Step 5).

**`.claude/skills/<role>/project_patterns.md`** — one per vendored role (`architect`, `coder`, `devops`,
`qa`, `reviewer`, `runner`, `tech-writer`): the stack- and project-specific facts that role's generic
`SKILL.md` deliberately leaves out. **This is mandatory, not optional:** every `SKILL.md` fail-stops —
halts and refuses to work — the moment its own `project_patterns.md` is absent or empty, and equally the
moment a value it actually needs from that file is still in `<...>` placeholder form.

*Worked example 1 — an ordinary role on an ordinary project* fills every seeded section with real
values (language/toolchain, style/idiom, exception idiom, test stack, gate command) instead of leaving
`<...>` in place. Those sections are already sitting in the seeded file, sourced from
`.claude/templates/project_patterns/<role>.md`; there is no separate worked copy in this README, to
avoid drifting from the template that generates them.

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
Machine-local, never committed (Step 3's `.gitignore` protection covers it), copied from
`.claude/templates/agent_config.md` and holding one key read by `manifesto.md#communication-language`:

```
communication_language: en
```

An absent file, a missing key or an unrecognized value all default to English — the designed default,
not a failure. It never affects the project language contract: code, identifiers, commit messages and
branch names stay English whatever this says.

### Step 7 — Provision the agent identities

> * **Mandatory**
> * **Scope:** once per consumer project (per GitLab instance in practice)
> * **~2 min** (`provision-identities.sh`, admin token) to ~30 min (fully by hand) ·
>   prerequisites: Step 3's `.gitignore` line, Step 5's project_params.md#agent-identities table, `curl`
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
  `.claude/project_params.md`** (project_params.md#agent-identities), so nothing here imposes a naming scheme on your GitLab instance.

Either way, provisioning is yours:

* one GitLab user per identity — name them however you like, then record username + commit email per
  role in that project_params.md#agent-identities table;
* one personal access token per user, scopes `api` + `write_repository`;
* each token saved to `.claude/secrets/gitlab/<role>.pat` (`coder.pat`, `reviewer.pat`, `qa.pat`,
  `devops.pat`, `runner.pat`, `tech-writer.pat` — the file name is the *role* name, and it is the one
  piece of this the loaders hardcode), with a trailing newline and nothing else;
* the project role each user needs (and any token expiry policy) recorded in `project_params.md#agent-identities`.

**The real fork here is admin, not solo-vs-per-role.** Creating another GitLab user and minting a
personal access token *for* that user are both admin-only GitLab operations, on any edition — nothing
weaker than instance-admin can do either one. On a self-hosted instance where you hold (or can obtain) an
administrator token, `tooling/provision-identities.sh` does the whole per-role table above for you,
end to end, once Step 5's project_params.md#agent-identities table is filled in:

```sh
GITLAB_ADMIN_TOKEN=<admin-pat> .claude/tooling/provision-identities.sh \
  --project <id-or-encoded-path> --host <your-gitlab-base-url> --dry-run
```

Review the printed plan, then drop `--dry-run` to create for real. It is idempotent **per user, not per
token** — a personal access token is shown by the API exactly once and can never be read back, so a user
whose `.pat` file is missing gets a fresh token minted (never a failure), while a user whose `.pat` file
already exists is left untouched. Before writing the first token it verifies `/.claude/secrets/` is
actually git-ignored and refuses outright if not (a warning would not be enough — the next `git add
.claude` is what leaks a live token). On an instance where you have no admin rights at all — the common
case on gitlab.com — the script proves that up front and prints the identical per-identity recipe by
hand instead of failing partway through; see its own header for the full account.

**Why only DevOps gets a higher project role.** Managing a project's CI/CD variables sits above a
Developer's project role, whatever its token scope. GitLab CE has no "manage CI/CD variables" permission
separable from Maintainer, which also grants push/merge to protected branches. So exactly one execution role,
DevOps, is provisioned as a project Maintainer, for project-level CI/CD variables: it lists and sets them and
never reads a value (masking only affects job-log output, not API reads, so the value-read tool stays the
Architect's). The precondition: the default branch's protected rule allows push to **No one**, so a
Maintainer token used outside the MCP server cannot reach it directly. Every other execution role stays
Developer, which keeps the merge-gate leg they cannot cross platform-enforced; group-level operations stay
the Architect's. Record the project role each user actually has in `project_params.md#agent-identities`.

**Seats are the practical argument for starting solo.** On a hosted GitLab.com free-tier group every
member counts against the plan's seat limit, so six per-role bot users spend six seats before a line of
code is written. Start solo; move to per-role when the project's usage and seat budget justify it.

A dispatched role whose own PAT file **and** the shared `agent.pat` fallback are **both** missing or
empty HALTs with "agent identity not configured" rather than falling back further, to the ambient `glab`
config — that config is shared, user-global machine state, so a silent fallback would run the whole
dispatch under whatever identity happens to be logged in and misattribute everything it writes.

**Push remotes, once per clone.** A role pushes with a plain `git push <role> HEAD:<branch>` to a push-only
remote named for its PAT file's stem (`coder` for `coder.pat`), whose credential routing lives in the
repository-local `.git/config`. After the identities exist, run `sh .claude/tooling/provision-push-remotes.sh`
once in the main checkout of every clone, before the first dispatch (a re-run converges; a dispatched role
never runs it, and the push guard's refusal says so). A consumer that scripted the old
`-c credential.helper` push recipe must switch to this form; see `adoption/v2.25.0.md`.

### Step 8 — Provision the tracker label taxonomy

> * **Mandatory**
> * **Scope:** once per consumer project
> * **~5 min** · prerequisites: `curl`, a PAT with `api` scope, Step 5's project_params.md#tracker-coordinates coordinates, and Step 2's
>   vendored `.claude/tooling/`
> * **You get:** the exact label spellings the whole status lifecycle is built on

The vendored instructions assume a fixed label taxonomy on your GitLab project, and the spellings are a
contract the roles depend on — not decoration. One script creates whatever is missing, idempotently. It
is the copy Step 2 vendored into your own repository, so nothing has to be kept around from the install:

```sh
GITLAB_TOKEN=<your-pat> .claude/tooling/provision-tracker.sh \
  --project <id-or-encoded-path> --host <your-gitlab-base-url> --dry-run
```

Review the printed delta, then drop `--dry-run` to create the missing labels. The set is `kind::chore`,
`kind::feature`, `kind::bug`, `kind::change`; `status::backlog|planning|ready|impl|tests|review|verify|awaiting-answer`;
`issue::backlog|planned|resolved`; and the signalling labels `handoff::done`, `handoff::answered`,
`handoff::question`, `qa::passed`, `review::approved`, `blocked`, `follow-up`.

**Steps 7 and 8 stop being two separate commands once Steps 5-6 are done.** `install.sh` calls both
provisioners itself, best-effort, at the end of its own run — harmless on a first-time bootstrap (nothing
in `project_params.md#tracker-coordinates` / `project_params.md#agent-identities` is filled in yet, so it no-ops there and these two steps stay manual, above),
but on a RE-RUN, against a target whose `project_params.md#tracker-coordinates` is already filled in, it reads the host and
project id back from there and calls both scripts automatically: export `GITLAB_TOKEN` /
`GITLAB_ADMIN_TOKEN` first and re-run the same `install.sh` command from Step 1/2 — the installer that
vendored the project now also provisions it.

It only ever **creates** an absent label — never edits or deletes one — so re-running it later, or after
a partial first run, is always safe. It deliberately does **not** create `module::*` labels (those
appear organically, one per module, as the Architect records them) or `repo::*` labels (group-level,
shared across every project in the group). Closing is a *state* of the work item, not a label, so there
is no `status::closed` in the set.

### This works now

With Steps 1-8 done you have a working setup: the vendored contract in place and verified, a filled
parameter set, seven roles that will start work, provisioned identities, and a tracker whose labels
match what the instructions assume. Open a Claude Code session and dispatch — one Task at a time with
`/dispatch`, then `/close` once you have reviewed the result, or a whole already-agreed round in one
unpaused step with `/turnkey`. The [command index](#command-index) in chapter 5 lists what you can
actually run.

**Nothing below this line is required to start.** Chapter 3 adds one optional capability, chapter 4
describes what the machinery already does on its own, and chapter 5 points at the reference material
(the `VEN-*` facts in `docs/vendoring/`) for when something surprises you.

---

## 3. The CI sync button

Optional in full. It buys you one thing: re-vendoring at a newer agent-core tag becomes a ▶ button on a
GitLab pipeline — no local checkout, no tag bookkeeping — which opens a bump-MR you review and merge.
Without it you re-vendor by repeating Steps 1-2 with the newer release's `install.sh` (the tag is baked
into that file, so it is the newer release's copy you need), or with the `/sync-instructions` slash
command described at the end of this chapter, which needs no CI at all.

The job itself was already wired into `.gitlab-ci.yml` by Step 2. What is missing is a credential,
because `CI_JOB_TOKEN` cannot push a branch or open a merge request.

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

**How much access this token needs depends on where agent-core itself lives**, decided by host, not by
group: the token is sent only to your own consumer instance (Developer on the owning group is enough),
never to a different host. A same-instance agent-core fork (via `--source-url`) also receives it and
needs read access there too. A private fork on a **foreign** host does not work with the sync button as
shipped, however much access you grant it there — either host the fork on the same instance, or make its
clone URL publicly readable.

Because you checked **Protect variable**, GitLab injects `AGENT_CORE_SYNC_TOKEN` only into pipelines on
a **protected** ref. Press the manual `sync-instructions` button on a pipeline of your default
(protected) branch — pressing it on an unprotected branch's pipeline fails with
`ERROR: AGENT_CORE_SYNC_TOKEN is not set`, which reads like the variable was never provisioned even
though it was.

### The tool images the CI jobs run on

Every job agent-core ships runs on a prebuilt image and installs no tool while it runs; the only install left is
your own dependencies from your lockfile. **Your own pipeline builds those images into your own project's Container
Registry**, so you set up nothing: no variable, no job token allowlist, no access to any other GitLab host.

The images are `agent-core-base` (the two generated jobs and the layer jobs that need only Node, bash, git, coreutils
and curl), `agent-core-ui-web` and `agent-core-ui-react-native` (Playwright, axe and the pinned linters of the layer;
Storybook and react-native-web are your own dependencies). Your pipeline builds and pulls the base image and the images
of the layers you selected, and no other: a project that selected no UI layer never builds or pulls a UI image.

* **The build jobs.** `agent-core-base-image-build` is in the managed block of your `.gitlab-ci.yml` always;
  `ui-web-image-build` and `ui-react-native-image-build` come with their layer. They build the Dockerfile vendored with
  the layer into `$CI_REGISTRY_IMAGE/<image>:<tag>` on the hidden job `.container-image-build` (core), which every
  consumer receives whether or not it selected `stack/container`. The builder is unprivileged and needs no Docker socket.
* **Only when missing.** A build job first asks your registry whether `<image>:<tag>` is there. Present, it ends in
  seconds without building; absent (the first pipeline after a sync that raised a tag, or a tag your own cleanup policy
  removed), it builds and pushes. The first pipeline after such a sync therefore runs a few minutes longer. Two pipelines
  may both build the same missing tag; the content is the same, so nothing is locked. Every job on an image lists its
  build job in `needs:`, so that first pipeline is green without a retry.
* **The variables.** Each image is named by one variable with an exact tag as its default: `AGENT_CORE_BASE_IMAGE`,
  `UI_WEB_IMAGE`, `UI_RN_IMAGE`. The default is `$CI_REGISTRY_IMAGE/<image>:<tag>`, the image in your own project's
  registry. A group or project CI/CD variable wins over the default, so a project that already points a variable at an
  image of its own keeps working unchanged; one that did so only to reach a mirror of the images can drop the variable.
* **The one precondition.** The Container Registry of your project is enabled, which GitLab does by default. With it
  disabled the build job fails with one line that says to enable it in the project settings; there is no fallback to
  another registry.
* **Your cleanup policy** may remove a tag; the next pipeline builds it again.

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

**Why this cannot be autodetected — do not repeat the experiment.** Every predefined CI variable that
names a coordinator address (`CI_SERVER_URL`, `CI_SERVER_HOST`, `CI_SERVER_FQDN`, `CI_API_V4_URL`,
`CI_PROJECT_URL`, `CI_REPOSITORY_URL`) is always built from `external_url`, and the runner's own working
clone address is never passed to the job, so the override variable above is structurally unavoidable, not
an unimplemented convenience.

### Pressing it, and the local counterpart

Press ▶ on the `sync-instructions` job of a protected-branch pipeline. It resolves the tag to sync to
(the `AGENT_CORE_TAG` pipeline variable if set, else agent-core's latest tag), re-vendors, pushes
`chore/agent-core-<tag>`, and opens a bump-MR. Review the diff under `.claude/` and merge. If the
consumer is already at that tag it exits cleanly with "already up to date" rather than failing on an
empty diff; pressing it again before the first MR is merged continues from the existing branch instead
of creating a second, divergent commit.

The same capability exists locally as the **`/sync-instructions`** slash command — useful from an open
Claude Code session with no pipeline in the loop, optionally with a tag argument
(`/sync-instructions <tag>`) to pin a specific tag instead of resolving the latest. It runs the very
same vendored script; its preconditions are: (a) a personal token with `api` + `write_repository`
scopes, discovered from an exported `AGENT_CORE_SYNC_TOKEN`/`GITLAB_TOKEN` or via
`glab auth status --show-token`; (b) `glab` authenticated against this project's GitLab host; (c)
`git config user.name`/`user.email` set in this working copy; (d) a clean working tree — the command
refuses a dirty one, and on success leaves you switched to `chore/agent-core-<tag>`.

A turnkey variant, **`/sync-instructions-turnkey`**, runs the same sync and then merges the resulting
bump-MR itself — no review pause — and returns the working copy to the default branch afterwards. It
composes `/sync-instructions` by pointer rather than duplicating its script; see
fact `VEN-SYNC-15` for what that pause buys you and
what you give up skipping it.

Mechanics of all three are in facts `VEN-SYNC-1` to `VEN-SYNC-15`.

---

## 4. What now happens by itself

Nothing in this chapter needs setting up. It is what the installed machinery does on its own, and each
item is a behavior people mistake for a breakage the first time they meet it.

### The drift guard going red is the feature

`instructions-drift` runs on every pipeline (wired by Step 2) and fails the build the instant a vendored
file under `.claude/` is hand-edited or missing, or an extra vendored file appears that the manifest
does not list. The guard identifies vendored files by an **exclusion**: it walks every file under
`.claude/` via `git ls-files`, then removes the project-owned paths (seeded configuration files, your
own local secrets, your own slash commands), leaving only what must be vendored. That set is then
reconciled against the manifest — any mismatch fails the pipeline. Anything untracked in git is outside
the guard's concern by construction. One exception: `.claude/commands/` is a shared namespace where
your own commands live at the same path shape as vendored ones, so the guard still enumerates the
currently-shipped vendored command file names by hand there — adding a new vendored command file
requires updating that list.

**Your own files under `.claude/` sit outside that check by design** and never trip this guard, even
though they too live under `.claude/`: `.claude/agent_config.md`, `.claude/secrets/`, your own slash
commands under `.claude/commands/`, and — the sharpest case — the eleven seeded project-owned
files (the full list is fact
`VEN-SEED-2`). The other two,
the root `CLAUDE.md` and `.worktreeinclude`, sit outside `.claude/` altogether, so they were never in scope for this guard to begin
with. You are *expected* to edit all thirteen; guarding them would turn every honest answer into a red
pipeline.

**The guard requires `git` on the path and a working git checkout.** It uses `git ls-files` to enumerate
the `.claude/` tree; if git is missing or the checkout is broken, the guard fails loudly with an error
message naming what it could not do — never silently, never by falling back to a filesystem walk.

So a red `instructions-drift` says one of exactly two things: someone edited a vendored file in place
(fix it upstream instead — [chapter 6](#6-contribution-rule)), or your `.claude/` tree is out of sync
with its own manifest (re-run the sync).

### The weakened-tests check

Off until you switch it on. Commit `.claude/weakened-tests.json` and every merge request pipeline gets the job <!-- check-references: allow -->
`tooling-weakened-tests`, which compares the tests with the merge base and fails on a removed test, a test that
lost assertions, a new `skip`/`only`/`todo`/`fixme`/`fail` mark (as a modifier, a call, an annotation or a key of an
options object such as `{ skip: true }`), a removed test file or a test file it cannot read. A moved or
renamed test is no finding. A mark on a condition (`test.skip(isMobile, 'why')`, `skipIf`, `DisabledOnOs`) counts only
when a test that was there before comes under it, and a test added under a mark that was there already is none. The file needs `testFiles` alone:

```json
{ "testFiles": ["src/**/*.spec.ts", "**/*Test.java"] }
```

`testCalls`, `suiteCalls`, `testAnnotations`, `assertions` and `marks` each replace a default when set;
Playwright's `test.describe` and `fixme` are among the defaults. Add the names of your own assertion helpers to
`assertions`, or a test whose checks moved into one reads as weakened.

**To settle a finding** you made on purpose, paste the line the job prints into the merge request description, with
the reason filled in, and start a new pipeline:

```
test-reason: gone Cart > rejects an empty order -- the rule was dropped
```

A `test.skip()` that stands outside every suite marks its whole file, and the finding names the path:
`test-reason: mark e2e/cart.spec.ts -- <reason>`.

Before a push, run the vendored `weakened-tests.cjs` under `.claude/tooling/` with `--base <ref>` and
`--description <file>`. It reads text, so it does not see every way a test gets weaker (a removed table row, an
exact comparison made truthy, an `.expect()` removed from the chain of one request, a new test behind a condition
that always holds, `this.skip()` or `ctx.skip()`). It never hangs: a test file that takes too much work to read is
a finding, and in a change too large to compare throughout, the cases it did not get to count as removed.

### The stale-pin warning

A SessionStart hook (`version-check.cjs`) compares the manifest's pinned tag against agent-core's latest
release tag and prints a warning when you are behind. It **never blocks** and never syncs anything —
acting on it is your call, via chapter 3's button or command.

The live lookup (`git ls-remote`, capped at 5s) is normally the session's *coldest* network call, so it
can time out at exactly the moment it should warn. To keep a timeout from reading as silent "you're
current": a successful lookup is cached at `.claude/version-check-cache.json` inside your own checkout
(git-ignored, never committed — see the managed `.gitignore` block above); when the live lookup fails, the
hook warns from that cache instead, clearly marked `(cached, checked <date>)`, and kicks off a detached
background refresh (bounded, `node`-only, no visible console window) so the cache is fresh again before
your *next* session even if this one could not confirm it live. The one honest gap left: the very first
run on a fresh checkout, with no cache yet and a slow network, is still silent — from the next session on,
it reports correctly.

### A session is named after its project and topic

A `UserPromptSubmit` hook (`session-name.cjs`) renames a session to `<project> · <topic>`: the folder name of
the repository's main checkout, then the title Claude Code made for the session. It acts from the first prompt
after that title exists. A name you gave (`--name`, `/rename`) is never changed.

### A second role in one chat is refused

A `PreToolUse` hook (`session-hygiene.cjs`, matched on the `Skill` tool) **denies the tool call
outright** — not a warning — the moment a session already carrying one role's banner is asked to act as
a different role. One session = one role (`manifesto.md#single-role-per-session`); role handoff goes through a tracker Task,
never by switching role mid-chat. The default interactive role (Architect) is not a hook: it is the output style
`architect`, part of the main session's system prompt.

### A tokenless `glab` call is blocked

A `PreToolUse` hook (`glab-identity.cjs`, matched on the `Bash` tool) **denies the tool call outright**
— not a warning — when the command genuinely invokes `glab` but carries no inline `GITLAB_TOKEN` in the
same command string. Every role is required to export the token inline, in the same shell invocation as
the call (env vars do not persist across separate tool calls) — without this guard a forgotten export
still succeeds, silently, under the ambient shared `glab` config, misattributing the mutation to whoever
that config belongs to instead of the acting role. Local-inspection forms that never reach the API
(`glab --version`, `glab --help`/`-h`, `glab config get ...`) are allowed with no token; everything else
needs one.

### An unscoped `find /` is blocked

A `PreToolUse` hook (`bash-host-guard.cjs`, matched on the `Bash` tool, **Windows-only**) **denies the
tool call outright** — not a warning — when the command performs an unscoped walk of the MSYS root:
`find /`, `find /proc` (including `/proc/registry*`), or the indirect `cd / && find .` shape. On
Git-for-Windows, `/proc/registry*` maps onto the live Windows registry, so an unscoped walk from `/` runs
for a very long time, pins a CPU core, and can be left running as an orphaned process after the session
ends. The guard only ever fires on `process.platform === 'win32'`; on a POSIX host it exits clean
immediately and never denies anything. There is no deny-without-a-replacement: the denial message points
at a scoped path (`find /c/dev/<project> -name "*.md"`) or at `rg --files` / the Glob and Grep tools,
none of which touch the registry mapping.

### Direct GitLab access is blocked

A `PreToolUse` hook (`gitlab-fence.cjs`, matched on the `Bash` tool) **denies the tool call outright** —
not a warning — for three things, in every session, the interactive one included: a `glab` invocation, a
`curl`/`wget` call reaching the project's GitLab host directly (discovered from `.mcp.json`'s own
`MCP_GITLAB_HOST` values — see MCP-FENCE-4 and MCP-FENCE-5 (`docs/mcp/fence.md`) if you vendored the `mcp-gitlab`
server), and a command that reads a PAT file under the secrets directory. Each refusal names the
`mcp__mcp-gitlab-<role>__*` tool to use instead. The only carve-out is `git` itself — the MCP does not
cover a real working tree, and the credential half of that is `tooling/git-credential-agent.sh`'s job, not
this hook's. There is no session-type exemption, on purpose: a `PreToolUse` hook's payload carries no
field identifying a sub-session in the first place, so there was nothing to carve an interactive session
out with even if that were wanted. This hook, and its sibling script-execution guard, catch confusion and
drift — not a session that deliberately works around them, which no heuristic over shell text can catch;
the boundary that actually holds is the credential a script authenticates with (see
MCP-FENCE-1 and MCP-FENCE-14 (`docs/mcp/fence.md`) for the full threat model). The only
AGENT-COMPOSED bypass is a human running the command by hand, in a genuinely external terminal — pasting
it back into the session with `!` still goes through the Bash tool and is still denied.

### The human gates are already there

Four vendored slash commands, shipped with the always-selected `core` layer, are the only path to
dispatching or closing anything — the Architect will not act without invoking one first:

* **`/dispatch`** — authorize this round's already-agreed work to start. Choose it when you want to see
  the result and decide separately whether to close it.
* **`/close`** — authorize closing one Task the Architect has reported ready. Choose it once you have
  reviewed the result of a `/dispatch`.
* **`/turnkey`** — `/dispatch` and `/close` together, in one unpaused round. Choose it once the plan is
  agreed and you are comfortable authorizing the close in advance — a predictable Task, or several in a
  row, where you do not need to inspect the result before it merges.
* **`/release-turnkey vX.Y.Z`** — a milestone's remaining open work plus the release checklist, in one
  authorization. Choose it when you want a whole milestone driven to a tag without a pause on every
  Task along the way.

See the [command index](#command-index) for exactly what each one authorizes.

Making the gates commands rather than magic phrases is deliberate. A gate keyed on a literal phrase is a
gate only its author can open, and — being a literal — it cannot be translated without silently becoming
a different gate. A command file states **what it authorizes**, so the semantics are written down once,
in English, and a user asking for the same thing unambiguously in any language opens the same gate;
anything short of unambiguous does not, and the Architect asks instead.

### Notification keys and the default model are already set

Step 2 sets Claude Code's `agentPushNotifEnabled` and `inputNeededNotifEnabled` to `true`, and the
top-level `model` key to `"opus"`, in your project's `.claude/settings.json`, but only when a key is
absent — an existing value, including an explicit `false` or a non-opus model, is left exactly as you
set it. The practical effect of the two notification keys: a push arrives when a Task parks on a
question and at merge/done, never on a red pipeline (`core/workflow.md#orchestrated-dispatch`, "Notification duty"). The
`model` key sets the default model of your **interactive** session only — which defaults to the
Architect role; the dispatched execution roles are unaffected, since their models stay pinned in
`.claude/agents/<role>.md`.

### A closed Task carries an execution report

Closing a Task leaves an execution report as a comment on it, with no setup. The optional
[dashboard](https://gitlab.com/kekrop-lab/agent-core/dashboard) shows those reports as charts: it is a separate
project that you set up on its own, and nothing in agent-core depends on it.

---

## 5. Reference

Everything that used to live here explains *why* the steps above work, and has moved to
the fact corpus in `docs/vendoring/` so this README fits a single Read call. **None of it is
required reading to install** — if you needed it for that, chapter 2 is at fault and that is a defect
worth reporting.

* The layer seam: which files are mine — `VEN-SEAM-1` to `VEN-SEAM-14`
* `bootstrap.sh` flags and mechanics — `VEN-BOOT-1` to `VEN-BOOT-17`, `VEN-SEED-*`, `VEN-WIRE-*`
* The `tooling` layer — mechanics — `VEN-SYNC-*`, `VEN-PROV-*`

### Application sources in a subfolder

The application may live in a subfolder of the repository. The project-owned file `.claude/project-layout.json` <!-- check-references: allow -->
names it, for example `{ "appRoot": "app" }`. It is the only key; without the file, without the key or with `"."`
the application root is the repository root and nothing changes. The layers then read sources and run their jobs
there, and the sync records the value so that the drift guard fails when the file and the last sync disagree.

| where | what |
|---|---|
| inside the application root | the sources, `design/`, the package manifest or root `pom.xml`, the lockfile, `.storybook`, the tool configurations |
| outside, in the repository root | `.claude/`, `docs/`, `.gitlab-ci.yml`, any folder that is not part of the application |

| kind of path | relative to |
|---|---|
| paths in `.claude/ui-*.json`; whole-command CI variables | the application root |
| paths of `.claude/docs-facts.json` and `.claude/mcp-gitlab-config.json`; input CI variables; file options of `MAVEN_CLI_OPTS` | the repository root |

**A project that already runs an earlier version** moves in one merge request:

1. Move the application into the folder.
2. Write `.claude/project-layout.json`. <!-- check-references: allow -->
3. Sync the instructions to a release that supports `appRoot` (v2.65.0 or later), for example with `/sync-instructions`. A sync at an earlier release changes nothing.
4. Drop the folder prefix from paths in `.claude/ui-*.json` and from whole-command CI variables. Input CI variables keep it, or gain it.
5. Update the paths in `.claude/docs-facts.json` and `.claude/mcp-gitlab-config.json`.
6. Change every relative path into `.claude/`, wherever the file lies: `extends`, `require` and `import` paths of the tool configurations and of `.storybook/`, and package scripts. Each folder level adds one `../`: in a file of `app/`, `./.claude/` becomes `../.claude/`; from `.storybook/` inside `app/` the path is `../../.claude/`.
7. Moved test files make the test references of `docs/facts.lock` stale: accept them again with `docs-facts.cjs accept`.
8. Commit all of it in that one merge request.

### Command index

The eight vendored slash commands you can run. Six come from the always-selected `core` layer (four
dispatch/close gates, the onboarding interview and `/neighbour`); the two sync commands come from the optional
`tooling` layer (a consumer that did not select `tooling` has only the six):

* **`/onboard`** — interview a freshly-bootstrapped consumer and fill `project_params.md`, the seven
  `project_patterns.md` files and `AGENTS.md#global-directives` (README chapter 2, Steps 5-6): infers what it
  safely can, asks only what no repository can answer on its own, never invents a value.
* **`/neighbour`** — ask, tell or request something of a neighbouring project; the Architect also takes it up by
  itself from plain words. It needs the `tooling` layer. Sessions in different permission modes hold each other's
  messages for approval; the setting is `crossSessionInbound`.
* **`/dispatch`** — authorize a dispatch round over already-agreed work.
* **`/close`** — authorize closing a Task after it is complete.
* **`/turnkey`** — combine dispatch and close into one round, removing the human pause between dispatch and close.
* **`/release-turnkey vX.Y.Z`** — run a milestone's remaining open work to completion, then drive the release checklist and cut the tag, unless anything is left parked (stop) or a follow-up surfaced mid-run (ask).
* **`/sync-instructions`** — re-vendor this project's agent-core instructions at a newer tag, opening a bump merge request.
* **`/sync-instructions-turnkey`** — sync instructions and merge the bump MR automatically, returning the working copy to the default branch.

Each of the four dispatch/close commands is a written gate — its file states what it authorizes.
`/onboard` is not a gate in that sense (nothing is dispatched or closed); it is a one-time interview.
Details on usage and preconditions live in each command file itself.

---

<!-- id: contribution-rule -->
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

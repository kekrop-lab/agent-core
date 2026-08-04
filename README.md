# agent-core/instructions

Portable, layered instructions for AI coding agents (Architect / Coder / QA / Reviewer / Runner /
Tech-Writer / DevOps). This repository is the **single source**; consumer project repos hold a
**synced copy**, never a hand-edited fork.

This document is organized in two parts. First, **the onboarding path**: the exact steps a stranger
with zero tribal knowledge of this project follows, starting from nothing, to bring a consumer
repository to a fully working setup — green drift check, a visible CI sync button, a working local
sync command, and a provisioned issue tracker. Then, **below the fold**, the repo-internals reference
(the layer seam, `bootstrap.sh`/`tooling/apply.sh` mechanics, the contribution rule) for
whoever wants to understand *why* the onboarding steps work, not just run them.

Throughout this README, `https://gitlab.com/kekrop-lab/agent-core/instructions.git` is the real,
canonical clone URL of **this** repository (agent-core itself) — used, unchanged, in step 1 below to
fetch `bootstrap.sh`. It is a fact, not an example: substitute it only if you host your own fork of
agent-core somewhere else (then pass `--source-url` in step 2, see below).

`http://localhost:8929/kekrop-lab/agent-core/instructions.git`, the bare group name `kekrop-lab`, and
`http://localhost:8929` on their own, wherever else they appear below (the group-access-token
walkthrough, the in-network-override worked example), denote this project's **own reference/dogfood
deployment** — a self-hosted GitLab CE instance used while building agent-core itself. Those remain
examples, not facts about your setup: substitute your own GitLab host and the path where you host your
consumer project wherever they appear.

## Bringing a consumer repository to green (the onboarding path)

The scenario this section is written for is deliberately the hard one: **someone deletes every
agent-related file in a consumer repository — all of `.claude/`, the agent-core block in
`.gitlab-ci.yml` — and has nothing but this README open.** A first-time bootstrap of a brand-new
repository follows the exact same seven steps; there is no separate "first time" procedure.

**What's automated vs. what stays manual, at a glance** (detail follows the table):

| Step | The tooling does this for you | You do this by hand |
|---|---|---|
| 1. Get `bootstrap.sh` | — | clone agent-core at a pinned tag |
| 2. Pick layers | — | decide the `--layers` value for your project |
| 3. Commit the diff | copying, hashing, writing the manifest | review the diff, `git commit`, `git push` |
| 4. CI sync-button credential | — (nothing can be automated here) | create a group access token + a masked/protected CI/CD variable |
| 5. Tracker labels | `tooling/provision-tracker.sh` creates every missing label | run the script with your token |
| 6. Project-specific stubs | vendors fill-in templates to `.claude/templates/` | copy each template into place and fill it in: `AGENTS.md` Part 2, `module-lifecycle.md`, every role's `project_patterns.md`, `docs/repo_rules.md`, `agent_config.md`; set up GitLab users/PATs (solo: one shared `agent.pat`, or per-role: one PAT per role) |
| 7. Living with it | drift guard, sync button, `/sync-instructions`, SessionStart hooks | review and merge each bump-MR |

No script can create a GitLab access token, decide your project's domain, or write your team's
review-closure policy — steps 4 and 6 are manual **by design**, not by an omission the tooling will
one day close.

**Prerequisites** (all of the below, before step 1):

* A GitLab project to act as both your issue tracker and your git hosting — this whole toolchain
  (REST/`glab`, the CI jobs, the group access token in step 4) assumes GitLab specifically, not "some
  git host plus some tracker".
* `git` and `bash`.
* Coreutils, including `sha256sum` (the drift guard and the manifest are built on it).
* `node` — **required** the moment you select the `tooling` layer (step 2): without it,
  `bootstrap.sh` fails preflight with `ERROR: node is required to wire .claude/settings.json`, before
  writing anything.
* `curl` — **required** by `tooling/provision-tracker.sh` (step 5), which talks to the GitLab REST
  API with it.
* `glab`, authenticated against your GitLab host — needed for the `/sync-instructions` slash command
  (step 7).
* Claude Code itself, obviously — this whole repository is instructions for it.

### 1. Get `bootstrap.sh` (manual, one-time per machine)

`bootstrap.sh` needs a real git history to read from (it runs `git show <tag>:<path>` internally), so
"getting" it means cloning agent-core at the tag you intend to vendor — a shallow, single-tag clone is
enough. To find the current latest release tag, list tags sorted by version and take the highest
`vX.Y.Z` (or check the **Tags** page of wherever you host/fork agent-core) — vendoring is always pinned
to a tag, never a branch tip:

```sh
git ls-remote --tags --sort='-v:refname' https://gitlab.com/kekrop-lab/agent-core/instructions.git \
  | grep -oE 'v[0-9]+\.[0-9]+\.[0-9]+$' | head -n1
```

```sh
TAG=v1.6.0   # the tag you are vendoring, from the command above
git clone --depth 1 --branch "$TAG" https://gitlab.com/kekrop-lab/agent-core/instructions.git /tmp/agent-core
```

`/tmp/agent-core/bootstrap.sh` is now the tool you run against your consumer repository in step 2.

### 2. Pick your layers (manual decision)

`--layers` is a comma-separated list of top-level directories of agent-core to vendor:

* **`core`** — always select this. The seven roles' behavioral contracts, the manifesto, the field
  notes, and the task-close procedure. Nothing here is stack- or project-specific.
* **`tooling`** — select this to get the drift guard, the CI sync button, the `/sync-instructions`
  command, and the Claude Code hooks wired automatically (steps 4 and 7 below assume it). The layer
  itself is available from tag `v1.3.0` on; vendoring it from an earlier tag fails with an explicit
  `ERROR: layer 'tooling' is empty (or does not exist) at tag …`. The `/sync-instructions` command file
  and the `version-check.cjs` SessionStart hook are newer additions within `tooling` and only exist from
  tag `v1.3.2` on — use `v1.3.2` or later if you want either of those two pieces.
* **`stack/<name>`** — one per stack your project actually uses (`stack/java` today). Adds
  stack-specific facts (build tool conventions, etc.) that a role's `project_patterns.md` (step 6)
  then plugs into the generic `SKILL.md`.

From your consumer repository's working copy:

```sh
cd /path/to/your-consumer-repo
/tmp/agent-core/bootstrap.sh --target . --layers core,tooling,stack/java --tag "$TAG" \
  --source-url <the URL where you host/forked agent-core, e.g. https://gitlab.example.com/your-group/agent-core.git>
```

**Pass `--source-url` only if you host or fork agent-core somewhere other than its canonical
`https://gitlab.com/kekrop-lab/agent-core/instructions.git`.** Without it, `bootstrap.sh` writes that
canonical URL onto the `# source:` line of `.claude/instructions.yml` regardless of where you actually
cloned it from in step 1 — and that line is the single pin the sync button, `/sync-instructions`, and
the `version-check.cjs` hook (step 7) all read the agent-core clone URL from later. Get it wrong here and
the sync button fails cloning agent-core on a repository it can never reach.

This is safe to run against a dirty working tree (it never checks out the tag itself — only reads
file contents from it) and writes only under `.claude/` plus, when `tooling` is selected, the managed
block in `.gitlab-ci.yml` and the hook entries in `.claude/settings.json`. It does **not** commit
anything — that is step 3.

### 3. Commit the vendored diff (manual)

```sh
git status   # review: everything new/changed should be under .claude/, plus .gitlab-ci.yml
git add .claude .gitlab-ci.yml
git commit -m "chore: vendor agent-core instructions (core,tooling,stack/java) @ $TAG"
git push
```

Re-running `bootstrap.sh` at the same tag afterwards is a byte-identical no-op — nothing to commit,
nothing to review twice.

### 4. Set up the group access token for the CI sync button (manual, one-time per GitLab group)

The `sync-instructions` CI job (wired into `.gitlab-ci.yml` by step 2, "the button", see below the
fold) needs its own credential — `CI_JOB_TOKEN` cannot push a branch or open a merge request. This is
a one-time setup per GitLab **group** (every consumer project in that group shares it), and no script
performs it — a token is a credential only a human with group-owner rights can mint. Exact click-path:

1. Open the GitLab **group** that owns your consumer project (in this reference deployment,
   `kekrop-lab`).
2. Left sidebar → **Settings → Access Tokens** → **Add new token**.
3. Give it a name (e.g. `agent-core-sync`), an expiry date, role **Developer**, and scopes **`api`**
   and **`write_repository`**.
4. Create it and copy the value immediately — GitLab shows it exactly once.
5. Still under the group: **Settings → CI/CD → Variables** → **Add variable**.
6. Key: `AGENT_CORE_SYNC_TOKEN`. Value: the token from step 4. Check **Protect variable** and
   **Mask variable**. Save.

This token's job-side scope depends on **where agent-core itself lives**, and that is decided by host,
not by group. `sync-instructions.sh` sends `AGENT_CORE_SYNC_TOKEN` to the agent-core clone URL (read
from `.claude/instructions.yml`'s `# source:` line, step 2's `--source-url`) only when that URL's host
matches your own CI host (`CI_SERVER_URL`) exactly; every other host is cloned anonymously. With the
canonical default from step 1 (`https://gitlab.com/kekrop-lab/agent-core/instructions.git`), that never
matches your own GitLab instance, so this token has to read only **one** repository — your own consumer
project, to push the sync branch and call the MR REST API — and a Developer role on the group that owns
it is enough on its own.

The two-repository case still exists, but only when you self-host or fork agent-core onto **the same
GitLab instance** as your consumer project (via `--source-url` in step 2): then the token is sent to
that clone too, and needs read access there as well, same group or not. A fork on a **different** host
is not reachable by this token however much access you grant it there — the same host check that keeps
the token off the public canonical repository keeps it off any other foreign host too, so that clone
stays anonymous and fails against a private fork with a 401/404. That configuration — a private
agent-core fork on a host other than your consumer project's own GitLab instance — does not work with
the sync button as shipped; either host the fork on this same instance, or make its clone URL publicly
readable.

Because you checked **Protect variable** in step 6 above, GitLab only injects `AGENT_CORE_SYNC_TOKEN`
into pipelines run on a **protected** ref. Press the manual `sync-instructions` button on a pipeline of
your project's default (protected) branch — pressing it on an unprotected branch's pipeline instead
fails with `ERROR: AGENT_CORE_SYNC_TOKEN is not set`, which reads like the variable was never
provisioned even though it was.

**Optional — only if your GitLab's own `external_url` is unreachable from inside your own CI job
containers.** This reference deployment's `external_url` is `http://localhost:8929`, which inside a
job's docker container resolves to the container itself, not the coordinator — every network call the
sync job makes would fail with "Failed to connect to localhost port 8929". If (and only if) you hit
the same shape of problem, add a second group CI/CD variable `AGENT_CORE_CI_SERVER_URL` set to the
in-network base URL your runners actually use to reach the coordinator (`http://gitlab:8929` on this
lab's docker-network alias, purely as an illustration of the shape). A normal deployment whose
`external_url` is already reachable from its own job containers needs no such variable.

### 5. Provision the tracker label taxonomy (mostly automated — run the script)

The vendored instructions assume a fixed label taxonomy (`kind::*`, `status::*`, `issue::*`,
`handoff::done`, `qa::passed`, `review::approved`, `blocked`) on your GitLab project. One script
creates whatever is missing, idempotently:

```sh
GITLAB_TOKEN=<your-pat> /tmp/agent-core/tooling/provision-tracker.sh \
  --project <id-or-encoded-path> --host <your-gitlab-base-url> --dry-run
```

Review the printed delta, then drop `--dry-run` to actually create the missing labels. It only ever
**creates** an absent label — never edits or deletes one — so re-running it later, or after a partial
first run, is always safe. It deliberately does **not** create `module::*` labels (those appear
organically as the agents do real work) or `repo::*` labels (group-level, shared across every project
in the group).

### 6. Fill in the project-specific stubs (manual — no script can know your project)

Five files are the designed reuse seam between the portable instructions and your actual project.
None of them is vendored — filling them in is the one part of onboarding that is inherently manual,
because their whole content is "what is true about *this* project". What *is* vendored is a set of
empty skeletons for them.

**Start from the shipped templates.** The `core` layer vendors fill-in skeletons to
`.claude/templates/`; **copy** each into its destination and replace the `<...>` placeholders. Never
edit the copy under `.claude/templates/` — it is vendored and under the drift guard, so your edits
would fail CI and be reverted by the next sync:

```sh
mkdir -p docs
cp .claude/templates/repo_rules.md docs/repo_rules.md
for r in architect coder devops qa reviewer runner tech-writer; do
  cp ".claude/templates/project_patterns/$r.md" ".claude/skills/$r/project_patterns.md"
done
```

There is no template for `AGENTS.md`, `module-lifecycle.md` or `agent_config.md`: the first two are
structural files whose whole content is your project (this repository's own copies, described at the
end of this step, are the worked example), and the third is a two-line machine-local config shown
below. The files themselves, in detail:

* **`.claude/AGENTS.md`** — your own file (bootstrap never creates or touches it). It imports the
  vendored `@manifesto.md` as Part 1, carries your project's own context (domain, stack, tracker
  host/project id, which roles you actually use) as Part 2, and imports `@module-lifecycle.md` as
  Part 3.
* **`.claude/module-lifecycle.md`** — your project's own Active/Frozen review-closure model (Part 3).
  If your project genuinely has no notion of a module lifecycle (e.g. a docs-only repo), write an
  explicit stub saying so rather than leaving the import unresolved.
* **`.claude/skills/<role>/project_patterns.md`** — one per vendored role (`architect`, `coder`,
  `devops`, `qa`, `reviewer`, `runner`, `tech-writer`): the stack- and project-specific facts that
  role's generic `SKILL.md` deliberately leaves out (build tool, defect vocabulary, execution oracle,
  release recipe, and so on). Template: `.claude/templates/project_patterns/<role>.md`. **This is
  mandatory, not optional:** every `SKILL.md` fail-stops — halts and refuses to work — the moment its
  own `project_patterns.md` is absent or empty. A role your project genuinely does not use still needs
  an explicit one-line stub ("role not used in this project") — a missing file is indistinguishable
  from a forgotten one, and the fail-stop cannot tell the two apart.
* **`docs/repo_rules.md`** — your own file, not vendored, and the single most-referenced document
  across the whole `core/` layer: every role's `SKILL.md` "Repository Workflow" section and every
  `core/agents/<role>.md` step 1 tell the role to read it before doing anything, and several `core/`
  files point at specific sections of it BY NUMBER — the handoff/status-ownership rules at its own §3,
  the proof-of-work discipline at its own §5, the Draft-MR/merge gate and role sign-off labels at its
  own §6, the session-hygiene hook at its own §10, the sub-session dispatch contract at its own §11,
  and the release checklist at its own §12. Template: `.claude/templates/repo_rules.md` — it ships
  those section numbers already in place, with `<...>` placeholders for the project facts (taxonomy,
  `status::*` lifecycle, branch-per-task ownership, the `temp_md/` creation gate, **and the "Agent
  identities" table every `core/agents/<role>.md` reads**, see just below). Fill it in before
  dispatching any role: until you do, every dispatched sub-session inherits a reference to sections
  that do not exist yet.
* **`.claude/agent_config.md`** — machine-local, and must never be committed. Add
  `/.claude/agent_config.md` to your `.gitignore` **before** your first `git add .claude` (step 3) —
  `bootstrap.sh` never touches `.gitignore` itself, so nothing does this for you. Holds machine-local
  preferences read by `manifesto.md` §0, currently just one key:

  ```
  communication_language: en
  ```

  Absent file, missing key, or an unrecognized value all default to English.

**Prerequisite: your consumer project has to live in a GitLab group, not a personal namespace.**
Step 4 above ("the group access token for the CI sync button") is only reachable when your consumer
project sits inside a GitLab **group** — a personal namespace has no **Settings → Access Tokens** entry
at all, so that step is simply impossible to complete there. If you're only trying agent-core out and
have nothing but a personal namespace so far, create a group first (or move the project into one)
before you get to step 4. The same group requirement is also the practical argument for which agent
identity mode (below) to start with: on a hosted GitLab.com free-tier group, every member counts against
that plan's seat limit, and six per-role bot users spend six of those seats before a single line of code
is written. That is reason enough to start in **solo** mode and move to **per-role** mode only once the
project's usage — and its seat budget — justify it.

**Agent identities — required setup, not a stub file.** Each vendored `core/agents/<role>.md` reads
`.claude/secrets/gitlab/<role>.pat` as its very first action, to authenticate as a dedicated GitLab user
so that role's commits and MR threads are attributed correctly rather than to whoever happens to run
Claude Code — and, if that file is absent or empty, falls back to one shared
`.claude/secrets/gitlab/agent.pat` instead of halting outright. That single file-presence fallback is
the whole mechanism behind two distinct, equally legitimate ways to provision identities:

* **Solo mode** — provision exactly one GitLab user and one token, saved to
  `.claude/secrets/gitlab/agent.pat`. Every role falls back to it and authenticates as that same user:
  commits, MR threads and label changes all attribute to one identity, trading away role-level
  attribution for a single seat and a single token to manage. Every other mechanic — the fail-stop,
  additive-only labels, the Draft-MR handoff — behaves exactly as it does in per-role mode. This is the
  cheapest shape to provision and the sensible starting point for a first attempt or a small/free-tier
  group.
* **Per-role mode** — one GitLab user and one token **per role**, so each role's `.claude/secrets/gitlab/<role>.pat`
  is present and the shared fallback is never reached. The loaders hardcode **only that path
  convention** — the usernames and commit emails themselves are project facts they read from the
  **"Agent identities" section of your `docs/repo_rules.md`** (§9 of the shipped template), so nothing
  here imposes a naming scheme on your GitLab instance. Provisioning is on you, same as the stub files
  above:

  * one GitLab user per role you actually dispatch as a sub-session — name them however you like, then
    record username + commit email per role in that "Agent identities" table;
  * a personal access token per user, scopes `api` + `write_repository`;
  * each token saved to `.claude/secrets/gitlab/<role>.pat` (`coder.pat`, `reviewer.pat`, `qa.pat`,
    `devops.pat`, `runner.pat`, `tech-writer.pat` — the file name is the role name, and it is the one
    piece of this the loaders hardcode).

Either way, `/.claude/secrets/` MUST be added to `.gitignore` **before** step 3's `git add .claude` —
otherwise these tokens (one file or six) are committed straight into the repository the first time you
vendor.

A dispatched role whose own PAT file **and** the shared `agent.pat` fallback are **both missing or
empty HALTs** with "agent identity not configured" rather than falling back further, to the ambient
`glab` config — that config is shared, user-global machine state, so a silent fallback would run the
whole dispatch under whatever identity happens to be logged in and misattribute every commit and thread
it writes.

This repository is its own first consumer (it dogfoods itself, see "Repo internals" below) — its own
`.claude/AGENTS.md`, `.claude/module-lifecycle.md`, and every `.claude/skills/<role>/project_patterns.md`
in this same source tree are a live, filled-in example of three of the stubs above (except
`agent_config.md`, which is git-ignored everywhere by construction, including here). This repository
also has its own **`docs/repo_rules.md`**, written from `core/templates/repo_rules.md` — including the
"Agent identities" table the role loaders read — so that template too has a worked example right next
to it, answering the awkward questions (a project with no compiler, no test framework and no module
map) rather than the easy ones. Read the filled-in files for the concrete shape, not just this
description.

### 7. Living with it: the drift guard, the sync button, `/sync-instructions`, and the hooks

From here on, most of what keeps your vendored copy honest and current runs itself:

* **`instructions-drift`** runs on every pipeline (wired by step 2) and fails the build the instant any
  vendored file under `.claude/` is hand-edited, missing, or an extra file shows up **inside the fixed
  vendored path set** (`.claude/manifesto.md`, `.claude/field-notes.md`, `.claude/task-close.md`,
  `.claude/commands/dispatch.md`, `.claude/commands/close.md`, `.claude/commands/sync-instructions.md`,
  `.claude/skills/*/SKILL.md`, `.claude/agents/*.md`, `.claude/stack/**`, `.claude/tooling/**`,
  `.claude/templates/**`) that the manifest does not list. Read the three `.claude/commands/` entries
  literally: the guard covers **exactly those three file names, never that directory** — unlike
  `.claude/tooling/**` and `.claude/templates/**`, which are vendored-only and guarded whole,
  `.claude/commands/` is a shared namespace, so any other command file you keep there stays yours. Your
  own files under `.claude/` — `AGENTS.md`, `module-lifecycle.md`, every role's `project_patterns.md`,
  `agent_config.md`, your own slash commands — sit outside that set by design and never trip this check,
  even though they too live under `.claude/`.
* **`sync-instructions`** (the manual CI "button") and its local counterpart, the **`/sync-instructions`**
  slash command (run from an open Claude Code session in your consumer repo, optionally with a tag
  argument, e.g. `/sync-instructions v1.3.3`, to pin a specific tag instead of resolving the latest),
  both resolve the latest agent-core tag (or one you pin via `AGENT_CORE_TAG`), re-vendor, and open a
  bump-MR — review its diff under `.claude/`, then merge. Neither ever hand-edits a vendored file; a bad
  instruction is fixed upstream in agent-core and reaches you through the next bump-MR (see
  "Contribution rule" below). **`/sync-instructions` preconditions** (the CI button's own throwaway
  container satisfies its counterparts of these automatically, so they only matter for the local
  command): (a) a personal token with `api` + `write_repository` scopes, discovered from an exported
  `AGENT_CORE_SYNC_TOKEN`/`GITLAB_TOKEN` or via `glab auth status --show-token`; (b) `glab` already
  authenticated against this project's GitLab host; (c) `git config user.name`/`user.email` already set
  in this working copy; (d) a clean working tree — the command refuses a dirty one, and on success
  leaves you switched to `chore/agent-core-<tag>`.
* **`/dispatch` and `/close`** — the two human gates of the orchestrated-dispatch flow, vendored as
  slash commands alongside `/sync-instructions`. Nothing is dispatched to an execution sub-session
  until you run `/dispatch`, and no Task is closed until you run `/close`; each command file states
  exactly what it authorizes. See "The gate commands" below the fold.
* Three Claude Code hooks were wired into `.claude/settings.json` by step 2: two **SessionStart** hooks
  (one prints the default-interactive-role banner; the other, `version-check.cjs`, silently warns —
  never blocks — when your pinned tag is behind agent-core's latest release tag) and one **PreToolUse**
  guard (`session-hygiene.cjs`, matched on the `Skill` tool) that actively **blocks** — denies the tool
  call outright, not just a warning — the moment a session already carrying one role's banner is asked
  to act as a different role (`manifesto.md` §8, one-role-per-session).

**One trap worth calling out explicitly, because missing it produces a red pipeline with no obvious
cause:** the drift check's expected-file enumeration includes `.claude/field-notes.md`, added to the
`core` layer in agent-core `v1.1.0`. If your consumer was vendored before `v1.1.0` and you re-sync onto
`v1.1.0` or later through the normal path above (`bootstrap.sh` / `tooling/apply.sh` / the sync
button / `/sync-instructions`), the file is added automatically and nothing further is needed. But if
your `.claude/` tree was ever hand-maintained or partially copied outside that normal path, the first
re-vendor onto `>= v1.1.0` will fail the drift check on a genuinely missing file, not a hash mismatch —
re-running the sync (never a hand-added file) is the fix.

---

## Repo internals (reference — read on demand)

Everything below explains *why* the steps above work: the layer seam, the exact mechanics of
`bootstrap.sh` and `tooling/apply.sh`, and the policies (contribution rule, tag pinning) that govern
this repository itself. None of it is required reading to complete the onboarding path above.

### The layer seam

* **`core/`** — project-agnostic, stack-agnostic behavioral contract. Copied **verbatim** into every
  consumer repo:
  * `core/manifesto.md` — the portable AI-behavior core (role routing, subordination, zero-hallucination,
    commit/push discipline, single-role-per-session).
  * `core/skills/<role>/SKILL.md` — the behavioral contract for each of the seven roles (`architect`,
    `coder`, `devops`, `qa`, `reviewer`, `runner`, `tech-writer`): *how* the role behaves, never *what*
    stack or project it works on.
  * `core/agents/<role>.md` — thin per-role dispatch loaders (model, tool allowlist, the
    role-load/auth boilerplate for a dispatched sub-session). The Architect is never dispatched as a
    sub-agent, so there is no `architect.md` here.
  * `core/field-notes.md` — portable GitLab CE + `glab` CLI + Claude Code operating mechanics (silent
    API no-ops, shell-quoting/encoding traps, shared-credential and git-identity clobbering, CI-wait
    discipline): the field notes any consumer of this exact toolchain would otherwise re-learn per
    project. `manifesto.md` §9 makes reading it a mandatory gate before any tracker mutation or git/glab
    CLI work.
  * `core/templates/` — fill-in skeletons for the project-specific files the portable layer references
    but can never ship filled in: `core/templates/repo_rules.md` (→ your `docs/repo_rules.md`, section
    numbers already matching every by-number reference in `core/`, including the "Agent identities"
    table the `agents/*.md` loaders read) and `core/templates/project_patterns/<role>.md` (→ each
    `.claude/skills/<role>/project_patterns.md`). They are vendored like any other `core/` file — so
    they land under `.claude/templates/` and are drift-guarded — and are meant to be **copied out and
    filled in**, never edited in place (onboarding step 6).
  * `core/task-close.md` — portable Task-close procedure and structured execution report schema
    (`kekrop-task-report/1`): raw-first data principles, mined-at-close fields (review/QA threads,
    pipelines, code diff), recorded-live dispatch entries, and the blocked-label sweep. Project-specific
    bindings (tracker host/project id, route/status taxonomy) live in the consumer's `docs/repo_rules.md`,
    while severity thread-tag conventions live in `project_patterns.md`.
  * `core/commands/dispatch.md` and `core/commands/close.md` — the two human gates of the
    orchestrated-dispatch contract (see "The gate commands" below). They ship with the
    always-selected `core` layer — not the optional `tooling` layer — because the two gates the
    portable `manifesto.md` §1/§9 texts point at must exist in every consumer regardless of which
    optional layers it vendors (#18). Landing at `.claude/commands/` uses the ordinary `core/*`
    prefix-strip destination mapping, the same one every other `core/` file uses — no separate
    carve-out is needed for these two, unlike `tooling/commands/sync-instructions.md` below.
* **`tooling/`** — the executable layer: the machinery a consumer needs to *keep* its vendored
  instructions honest and in sync. Unlike `core/` and `stack/<name>/` it ships scripts, not prose, but
  it is vendored exactly like them (into `.claude/tooling/`, under the same manifest and the same
  drift guard), so the tooling can no longer drift per consumer either. Today it holds
  `tooling/apply.sh` (the sync entry point every consumer trampoline calls),
  `tooling/instructions-drift.sh` (the CI drift guard), `tooling/sync-instructions.sh` (the CI "sync
  button", #5), `tooling/commands/sync-instructions.md` (its local, slash-command counterpart, #6 —
  the one destination-mapping carve-out described below), `tooling/provision-tracker.sh` (one-shot tracker
  label provisioning) and `tooling/hooks/` (the `session-hygiene.cjs` PreToolUse guard, the
  `architect-default.txt` SessionStart text, and the `version-check.cjs` SessionStart pin-vs-latest
  warning, previously hand-copied into each consumer). See "The `tooling` layer" below.
* **`stack/<stack>/`** — stack-specific instruction facts, still project-agnostic. `stack/java/` today
  (Maven/JUnit5/AssertJ conventions); `stack/ts/` or others land later, as new stacks are onboarded.
  A consumer vendors `stack/<stack>/` as its own selected layer, chosen in its sync manifest (`core`,
  `stack/java`, ...), not by a pointer from a core `SKILL.md`:
  `core/` is copied verbatim into every consumer, so it cannot carry a consumer-specific reference
  without drifting. Stack-layer facts reach a role through that consumer's own `project_patterns.md`
  (see above), which stays per-project.
* **What never lives here (by design).** Anything project-specific — the project-context part of a
  consumer's `AGENTS.md`, its `module-lifecycle.md`, each role's `project_patterns.md`, and the
  git-ignored `agent_config.md` — stays **per-project**. This repository has no opinion on a specific
  project's module map, tracker host, or release mechanics; it only carries what is true across every
  consumer.

### Bootstrap script — flag reference

`bootstrap.sh` (repo root, bash) is the "reuse by instruction" entry point: it vendors the selected
layers from a pinned tag of THIS repository into a consumer's `.claude/`, stamping every vendored file
with the VENDORED header — except the `.txt` hook payloads, see below — and writing a checksum manifest
the consumer's own CI can verify without ever talking to this repository (see `instructions-drift`
below).

```sh
./bootstrap.sh --target <path-to-consumer-repo> --layers core,tooling,stack/java --tag <tag>
```

`<tag>` must be a tag that actually carries every selected layer: `tooling/` ships from `v1.3.0`
on, so vendoring it from an earlier tag (`v1.2.0` or older) fails
with `ERROR: layer 'tooling' is empty (or does not exist) at tag …`.

* `--target` — the consumer repository's working copy; its `.claude/` directory is created/updated in
  place.
* `--layers` — comma-separated layer list. `core` is (almost) always selected; `tooling` is added by
  any consumer that wants the sync/drift/hook machinery; `stack/<name>` is added per the consumer's
  stack (`stack/java` today). **Required on a first run only** — on a re-sync it is read back from the
  target's existing `.claude/instructions.yml` (`# layers:`), so a trampoline needs nothing but
  `--target` and `--tag`. Passing it explicitly on a re-sync is how a layer is added or dropped.
* `--tag` — the pinned tag to vendor from. Vendoring is **never** done off a branch tip — always a tag,
  so what a consumer runs under is explicit and only ever changes by a deliberate re-run, not silently
  under a running task.
* `--source` (optional) — this repository's own working copy, if `bootstrap.sh` is not being run from
  inside it (defaults to its own directory).
* `--source-url` (optional) — the URL recorded on the manifest's `source:` line. Defaults to this
  repository's canonical clean URL and never trusts a working copy's `origin` remote for this purpose:
  an `origin` remote can carry a live embedded credential, or (under an in-network CI rewrite) a host
  alias that only resolves from inside a job container — neither belongs in a file a consumer commits.
  Whatever ends up recorded here — the default or an explicit override — has any `user[:pass]@`
  userinfo stripped before it is ever written, so the manifest's `source:` line always stays the real,
  externally-usable clone URL.

What it does, mechanically: reads every file of the selected layers at the pinned tag (via `git show`,
never checking out the tag as a working tree — safe to run from any branch, including a dirty one),
copies each to its mapped destination under `<target>/.claude/` with the VENDORED header inserted (after
the closing `---` for a frontmatter file, else as line 1; a `.txt` hook payload gets no header at all —
see below). Destination mapping is `.claude/<layer-path>`
verbatim, with two carve-outs: the `core/` prefix is stripped (its content lands directly under
`.claude/`), and `tooling/commands/*` also drops its layer prefix, landing at the fixed
`.claude/commands/` path Claude Code itself requires for slash-command discovery (a product constraint,
not a project choice) rather than under `.claude/tooling/commands/` like the rest of the `tooling` layer
(#6). `bootstrap.sh` computes the sha256 of each vendored file **as
it lies on disk** (header included), and (re)writes `<target>/.claude/instructions.yml` — a
`sha256sum(1)`-compatible manifest (`#`-prefixed lines are a comment header carrying the source repo,
the pinned tag and the layer set; every other line is `sha256  path`, verifiable directly with
`sha256sum -c --strict .claude/instructions.yml`, no `yq`/`python` needed anywhere, including in CI).

It also **prunes**: any path listed in the consumer's previous `instructions.yml` that the new
vendored set no longer contains (a file dropped or renamed in a layer between tags, or a whole layer
removed from `--layers`) is deleted and reported. The candidate set is exactly the old manifest's path
list — never a walk of `.claude/` — so nothing the consumer owns can be caught by it, and the sync
leaves a tree that matches the new manifest exactly.

The VENDORED header is written in each file's own comment syntax — an HTML comment for markdown,
`#` for shell, `//` for JavaScript — and is placed after a shebang line or a markdown
frontmatter block when there is one, so a vendored script stays executable and a vendored `SKILL.md`
keeps its frontmatter first. One carve-out: a `.txt` hook payload (e.g.
`tooling/hooks/architect-default.txt`) gets no header at all, because that file is read verbatim into a
live session's stdout (a SessionStart hook) and there is no plain-text comment syntax that would stay
invisible there — it is still hashed as-is into the manifest and stays covered by the drift guard, so
nothing is lost, the header was informational only.

**Wiring (only when the `tooling` layer is selected).** After vendoring, `bootstrap.sh` also connects
the layer to the consumer, idempotently:
* `.gitlab-ci.yml` — an agent-core **managed block**, delimited by `# >>> agent-core managed block ...`
  / `# <<< agent-core managed block ...`, carrying **two** jobs:
  * `instructions-drift`, which runs `sh .claude/tooling/instructions-drift.sh`;
  * `sync-instructions` (`when: manual` — the "sync button", #5), which runs
    `bash .claude/tooling/sync-instructions.sh`. See "The sync button" below for what it does.

  A re-run replaces only the block and never touches the consumer's own jobs; the file is created if
  absent. Both jobs' stage is picked from the consumer's own `stages:` list (`verify` if present, else
  `test`, else the first stage; `test` when no `stages:` key exists at all — it is part of GitLab's
  default stage list). Marker matching tolerates a CRLF-stored file, so a Windows-edited consumer does
  not accumulate a second block per sync. If the consumer already defines its **own** top-level
  `instructions-drift:` or `sync-instructions:` job outside the block (a consumer predating the
  relevant layer/job may have one), the sync **stops with an error** rather than appending a second definition:
  GitLab accepts the duplicate silently and keeps only the last one, which would delete the consumer's
  job unnoticed. Removing or renaming that legacy job is part of the consumer's bump MR. No
  `include: project: … ref:` is ever emitted for `instructions-drift`: that would be a **second pin**
  drifting away from the manifest, and the drift guard is deliberately self-contained (it reads only
  files already in the repo, no network at CI time). `sync-instructions` is the one deliberate exception
  — pressing that manual button does talk to the network, by design.
* `.claude/settings.json` — three hook entries (PreToolUse `session-hygiene.cjs` on the `Skill`
  matcher, SessionStart `architect-default.txt` with no matcher, SessionStart `version-check.cjs` on
  the `startup` matcher — #7, warns when the manifest's pinned tag is behind agent-core's latest
  release tag, silent/never-blocking otherwise)
  pointing at the vendored `.claude/tooling/hooks/` paths. The merge is done with `node` (a JSON
  parser, not sed) so every other key survives; an older hand-copied entry pointing at
  `.claude/hooks/…` is migrated in place rather than duplicated. The file is created if absent.

Both writers rewrite a file only when the result actually differs, so **a re-run at the same tag is a
byte-identical no-op**.

`bootstrap.sh` itself is **not** vendored into a consumer — the vendored *content* always comes from
the pinned tag, and so does `tooling/apply.sh`, which the consumer's trampoline runs out of a fresh
clone of this repository at that tag (see below).

### The `tooling` layer — mechanics reference

`bootstrap.sh` is the low-level vendoring engine. What a consumer actually invokes is
`tooling/apply.sh`, run **from a clone of this repository checked out at the tag being applied**:

```sh
# The whole of a consumer-side entry point (CI "sync button" job, slash command):
git clone --depth 1 --branch "$TAG" https://gitlab.com/kekrop-lab/agent-core/instructions.git /tmp/agent-core
/tmp/agent-core/tooling/apply.sh --target "$PWD" --tag "$TAG"
```

**The trampoline contract.** A consumer never carries sync logic of its own — its entry points are
3–5-line trampolines that clone this repository at the target tag and hand over to the `apply.sh`
*of that tag*. The logic for tag X therefore always ships with tag X: no self-update problem, no
manifest-format migration to negotiate, and no logic fork between the CI job and the slash command.

`tooling/apply.sh --target <repo> --tag <tag> [--layers …] [--source …] [--source-url …]`:

1. resolves the layer set (`--layers`, else the target manifest's `# layers:` line);
2. switches the target repo to branch `chore/agent-core-<tag>` (created off the current HEAD if
   absent) — the target's working tree must be clean, so the resulting commit is the sync and nothing
   else;
3. delegates the vendoring and the CI/settings wiring to `bootstrap.sh` (it never re-implements them);
4. self-checks the result by running the freshly vendored drift guard;
5. commits, with an English message recording the pin bump and the layer set.

It deliberately does **not** push and does **not** open a merge request: those belong to the entry
points that own the credentials and the review flow (tracked as this repo's #5 / #6). Running it
locally has no side effect outside the target working copy.

**Drift guard.** `tooling/instructions-drift.sh` is the CI-side enforcement of "instructions are never
edited in place": it verifies every manifest hash (`sha256sum -c --strict`) *and* diffs the vendored
file set on disk against the manifest's file list, so an orphan or a hand-edited file fails the
pipeline. Every consumer — including this repository itself, which dogfoods the same wiring — runs
the vendored copy (`sh .claude/tooling/instructions-drift.sh`), wired by the managed block in
`.gitlab-ci.yml`.

**The sync button (`sync-instructions`, #5).** A `when: manual` CI job wired into the same managed
block as `instructions-drift`, running the vendored `tooling/sync-instructions.sh`. Pressing it is the
whole point: the operator presses ▶, reviews the resulting bump-MR's diff, and merges — no local
checkout, no manual tag bookkeeping. What it does, on top of the `apply.sh` trampoline contract above:
1. resolves the tag to sync to — the `AGENT_CORE_TAG` pipeline variable if set, else the **latest** tag
   of agent-core (`git ls-remote --tags` + version sort);
2. reads the agent-core URL from the consumer's own `.claude/instructions.yml` `# source:` line (the
   single pin — no second hardcoded URL in the job);
3. clones agent-core at that tag and runs *that clone's* `tooling/apply.sh --target "$PWD" --tag <tag>`,
   exactly per the trampoline contract — no sync logic of its own;
4. if `apply.sh` produced no commit (the consumer is already at that tag), exits `0` with an explicit
   "already up to date" message rather than failing on an empty diff;
5. otherwise pushes the result branch (`chore/agent-core-<tag>`) back to the consumer and opens a
   bump-MR via the REST API, **skipping MR creation gracefully** if one is already open for that branch
   — a re-press before the first MR is merged fetches the existing branch first, so `apply.sh` continues
   from it (finds no drift, commits nothing) instead of creating a second, divergent commit that a plain
   push would reject.

**Credentials.** The job needs a **masked, protected, group-level** CI/CD variable
`AGENT_CORE_SYNC_TOKEN` (Developer role, scopes `api` + `write_repository`) on the group that owns the
consumer project — `CI_JOB_TOKEN` cannot push. It always pushes the result branch and calls the MR REST
API, both against this consumer's own instance. Cloning agent-core is credentialed with the same token
**only when** the agent-core source host (the manifest's `# source:` line) matches this consumer's own
CI host (`CI_SERVER_URL`) — compared on the raw, **pre-rewrite** values of both, before any
`AGENT_CORE_CI_SERVER_URL` override below is applied to either side. Comparing the post-rewrite values
instead would be a tautology the moment that override is set, since the override always retargets this
consumer's own CI host onto its in-network alias, which would make the two sides equal by construction
no matter where agent-core actually lives. On the raw, pre-rewrite comparison: a match is the
self-hosted-on-the-same-instance case; any other host (a public, credential-free agent-core repository
being the common one) is cloned anonymously instead, so a token scoped to this consumer's instance is
never sent to a host it was never provisioned for, which would otherwise get a 401 instead of the
anonymous 200 an unauthenticated clone gets. The job fails fast with a clear message if the variable is
unset, before touching anything. See "Set up the group access token" in the onboarding path above for
the exact click-path to provision it.

**In-network URL override (optional).** On this self-hosted lab instance GitLab's own `external_url` is
`http://localhost:8929`, which inside a job's docker container resolves to the container itself, not the
coordinator — every network endpoint `sync-instructions.sh` would otherwise dial (the agent-core
clone/ls-remote URL read from the consumer's `# source:` line, the consumer push URL built from
`CI_SERVER_URL`, and the MR REST base built from `CI_API_V4_URL`) fails with "Failed to connect to
localhost port 8929" from inside a job. The coordinator is reachable in-network as `http://gitlab:8929`
(the docker-network alias, the same host the runner itself clones from). The optional group-level CI/CD
variable `AGENT_CORE_CI_SERVER_URL` — set to `http://gitlab:8929` on this lab instance — makes
`sync-instructions.sh` rewrite the scheme+host+port of this consumer's own two endpoints — the push URL
built from `CI_SERVER_URL` and the MR REST base built from `CI_API_V4_URL` — to it unconditionally,
keeping each URL's own path part. The agent-core source endpoint is rewritten too, but only when it
already names this consumer's own CI host on the same pre-rewrite comparison the credential decision
above uses: a genuinely foreign agent-core source (the public canonical repository being the common
case) is left untouched rather than retargeted onto the in-network alias, which would otherwise clone
the wrong repository entirely. A real deployment whose `external_url` is already reachable from inside
its own job containers needs no override. This mirrors how the consumer this pattern was extracted from solves the
identical problem with its own analogous CI variable. Not provisioned by `bootstrap.sh` — set at group
level alongside `AGENT_CORE_SYNC_TOKEN`.

**Git identity.** The Runner configures push credentials (`credential.helper` / `http.extraheader`) but
never a `user.name`/`user.email` — a bare CI image has neither, and `apply.sh`'s own commit step would
fail on it. `sync-instructions.sh` sets a local (non-`--global`) identity on the target checkout before
delegating to `apply.sh`, from the predefined `GITLAB_USER_NAME` / `GITLAB_USER_EMAIL` job variables
(falling back to a generic `agent-core sync` identity if those are ever absent), so the resulting commit
is attributed to whoever pressed the button.

**Image.** `alpine:3.20` with `bash git coreutils diffutils nodejs curl` installed via `apk` (mirrors
the `instructions-drift` job's style) — `node` because `apply.sh`/`bootstrap.sh` need it whenever the
`tooling` layer is selected (the settings.json merge), which it always is here by construction.

**The sync command (`/sync-instructions`, #6).** The local, working-copy counterpart of the sync
button above — useful from an open Claude Code session, with no pipeline/runner in the loop.
Vendored as `tooling/commands/sync-instructions.md` → `.claude/commands/sync-instructions.md` (the
one destination-mapping carve-out described above). **Zero logic fork with the button:** the command
synthesizes the same CI-shaped environment (`CI_SERVER_URL`, `CI_API_V4_URL`, `CI_PROJECT_ID`,
`CI_PROJECT_PATH`, `CI_DEFAULT_BRANCH`, `GITLAB_USER_NAME`/`GITLAB_USER_EMAIL`) from the working
copy's own git remote and `glab`, then runs the **same, unchanged** vendored
`.claude/tooling/sync-instructions.sh` — the env-shim approach decided in agent-core#6, option 1.
Differences from the button, all three by design:
* **Credential.** The button's `AGENT_CORE_SYNC_TOKEN` is a CI-only group variable; the command instead
  reads the *current user's own* personal token (an already-exported `AGENT_CORE_SYNC_TOKEN` or
  `GITLAB_TOKEN`, else `glab auth status --show-token`) — needs the same `api` + `write_repository`
  scopes, but is never the shared group secret.
* **No in-network URL override.** The button's `AGENT_CORE_CI_SERVER_URL` rewrite exists only because a
  CI job runs inside a docker container that cannot reach GitLab's own `external_url`; a local session
  talks to the real, externally-reachable host directly (the same one `glab api projects/:id` already
  resolves against), so no rewrite is needed or applied.
* **Requires the working tree to be clean before it runs** (`apply.sh`'s own precondition) and **leaves
  the working copy switched to `chore/agent-core-<tag>`** when it produces a sync — the same branch
  switch the button does inside its own throwaway CI checkout, but visible here since this working copy
  is the one being synced. It never merges the resulting bump-MR; review its diff first, same as the
  button.

**The gate commands (`/dispatch`, `/close`).** Two vendored slash commands
(`core/commands/dispatch.md`, `core/commands/close.md` → `.claude/commands/`, via the ordinary
`core/*` destination mapping — the always-selected `core` layer, not the `tooling/commands/*`
carve-out `/sync-instructions` uses (#18)). They carry no mechanics of their own: each one **is
the human authorization** for one step of the orchestrated-dispatch contract — `/dispatch` authorizes
dispatching the plan already agreed in the session, `/close` authorizes the final close of a Task that
has been reported ready. The Architect stays in "Analysis and Plan" mode until `/dispatch`, and never
self-closes a Task without `/close`.

Making the gates commands rather than magic phrases is deliberate. A gate keyed on a literal phrase is
a gate only its author can open, and — being a literal — it cannot be translated without silently
becoming a different gate. A command file states **what it authorizes**, so the semantics are written
down once, in English, and a user asking for the same thing unambiguously in any language opens the
same gate; anything short of unambiguous does not, and the Architect asks instead. Neither gate is
sticky: it authorizes that one dispatch round, or that one close.

**Tracker provisioning (onboarding, one-shot).** `tooling/provision-tracker.sh` creates the workflow
label taxonomy the vendored instructions assume — `kind::*`, `status::*`, `issue::*`, `handoff::done`,
`qa::passed`, `review::approved`, `blocked` — in the consumer's GitLab project, with the colors and
descriptions baked in:

```sh
GITLAB_TOKEN=<pat> tooling/provision-tracker.sh --project <id-or-encoded-path> --host <base-url> [--dry-run]
```

It only ever creates labels that are absent (never edits or deletes), so re-running it is a no-op, and
`--dry-run` prints the exact delta without a single write call. `module::*` labels are **not**
provisioned — agents create them during real work, as modules actually appear — and neither are the
group-level `repo::*` labels shared across the group.

## Contribution rule (instructions are never edited in place)

Instructions are **never edited inside a consumer repo**. If an agent finds a broken or ambiguous
instruction while executing a task in a consumer project, it does **not** patch it locally: it
**pauses that task** (`status::awaiting-answer`, escalated to the user per that project's workflow
rules) and the fix becomes a **Task in this repository's own tracker**. Once merged here, the fix
reaches every consumer through the sync mechanism above — never by a one-off local edit that then
has to be reconciled later.

A consumer's local `.claude/` copy of `core/` and any selected `stack/<name>/` converges with this
repository via `bootstrap.sh` re-runs at a pinned tag — never by hand-copying files after the fact.
This repository carries no list of who currently consumes it: that information lives in each
consumer's own docs, never here.

## License

MIT — see [`LICENSE`](LICENSE).

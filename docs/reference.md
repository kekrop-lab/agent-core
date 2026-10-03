# Reference — agent-core / instructions

The reference companion of [`README.md`](../README.md), cut from its chapter 5. **None of it is
required reading to install** — that is [chapter 2](../README.md#2-getting-to-a-working-setup)'s job;
if you needed this to install, chapter 2 is at fault and that is a defect worth reporting.
[`docs/internals.md`](internals.md) holds the maintainer-grade depth below this file — detail nobody
needs to install or operate a consumer, only to change `bootstrap.sh` itself.

## The layer seam: which files are mine

* **`core/`** — project-agnostic, stack-agnostic behavioral contract, copied **verbatim** into every
  consumer:
  * `core/manifesto.md` — the portable AI-behavior core (role routing, subordination,
    zero-hallucination, commit/push discipline, single-role-per-session).
  * `core/skills/<role>/SKILL.md` — the behavioral contract for each of the seven roles (`architect`,
    `coder`, `devops`, `qa`, `reviewer`, `runner`, `tech-writer`): *how* the role behaves, never *what*
    stack or project it works on.
  * `core/agents/<role>.md` — per-role dispatch definitions (model, tool allowlist, the auth
    boilerplate for a dispatched sub-session) **with the role's own contract assembled into the body**
    (see "Assembled role cores" below) — a generated file, never hand-edited. The Architect is never
    dispatched as a sub-agent, so there is no `architect.md` here; its contract arrives as the output
    style `core/output-styles/architect.md` (vendored to `.claude/output-styles/architect.md`), generated
    the same way.
  * `core/field-notes.md` — portable GitLab + git + Claude Code operating mechanics: git-identity and
    workdir isolation across parallel/dispatched sessions, commit-message mechanics, CI-wait discipline,
    a Windows `find`-walk trap, plus the durable GitLab knowledge no MCP tool can ever close (a label's
    history is anonymized by deletion, not merely by a call) and general Windows/shell/encoding traps
    that are not GitLab-specific. The retired `glab`-CLI-era mechanics (GraphQL argument encoding, the
    MR-thread byte-safe shell recipe, merge/closing shell mechanics) moved to
    `docs/gitlab-field-lessons.md` — a human/CI escape hatch, not agent-loaded. `manifesto.md` §9 makes
    reading `field-notes.md` a mandatory gate before any tracker mutation or git operation.
  * `core/workflow.md` — the portable **workflow methodology** §1-§12 (work-item taxonomy, status
    lifecycle and handoff, branch-per-task, commit discipline and proof of work, the MR/merge gate, the
    scratch-file gate, durable documentation, agent identities, hooks, orchestrated dispatch, the
    release checklist). Vendored to `.claude/workflow.md`, so a consumer's workflow contract updates by
    re-vendoring instead of fossilizing at whatever was hand-written on day one. It carries no project
    facts: those live in `workflow_overrides.md` and `project_params.md`.
  * `core/templates/` — skeletons for the project-specific files the portable layer references but can
    never ship filled in: `workflow_overrides.md`, `project_params.md`,
    `project_patterns/<role>.md` and `AGENTS.md` (→ **seeded** by `bootstrap.sh`, see below), plus
    `agent_config.md` (→ **copied by hand**, README Step 6's optional tail). They are vendored like any other
    `core/` file — so they land under `.claude/templates/` and are drift-guarded — and are meant to be
    copied/seeded out and filled in, never edited in place.
  * (no `core/task-close.md` any more: the close is carried by the tools — `report_finalize` derives and
    mines, `item_close` closes, each result names the next step; the execution-report schema
    (`kekrop-task-report/1`) and its data principles are tool documentation, `docs/task-report.md`, never
    vendored.) Project-specific
    bindings (tracker host/project id in `.claude/project_params.md`, route/status taxonomy in
    `.claude/workflow.md` §3 plus any `workflow_overrides.md` delta, close values in the config file's
    `reworkCap`/`testsAdded`/`closeSteps`) live in the consumer, while
    severity thread-tag conventions live in `project_patterns.md`.
  * `core/commands/dispatch.md`, `core/commands/close.md`, `core/commands/turnkey.md`, and
    `core/commands/release-turnkey.md` — the four human gates of the orchestrated-dispatch contract
    (README chapter 4). Each is a short pointer: what a gate authorizes lives once, in the Architect core
    (`core/skills/architect/SKILL.md`, delivered at session start), since a user asks in plain words and
    never types the command. They ship with `core`, not with the executable `tooling` layer, because they are
    portable prose, not machinery. Landing at `.claude/commands/` uses the
    ordinary `core/*` prefix-strip mapping, the same one every other `core/` file uses — no separate
    carve-out is needed for these, unlike `tooling/commands/sync-instructions.md` and
    `tooling/commands/sync-instructions-turnkey.md` below.
  * `core/commands/onboard.md` — the fifth `core` command, and the odd one out of the five: not a
    dispatch/close gate at all, but a one-time interview (README chapter 2, Steps 5-6) that infers and
    fills `project_params.md`, the seven `project_patterns.md` files and `AGENTS.md` Part 2 §1. It ships
    with `core` for the identical reason the four gates do — portable prose about a behavior, run by the
    Architect, never machinery — and lands at `.claude/commands/onboard.md` the same ordinary way.
* **`tooling/`** — the executable layer, vendored unconditionally alongside `core/`: the machinery a
  consumer needs to *keep* its vendored instructions honest and in sync, plus the hooks that enforce the
  contract `core/` states. Unlike `core/` and `stack/<name>/` it ships scripts, not prose, but it
  is vendored exactly like them (into `.claude/tooling/`, under the same manifest and the same drift
  guard), so the tooling cannot drift per consumer either. Today: `tooling/apply.sh` (the sync entry
  point every consumer trampoline calls), `tooling/instructions-drift.sh` (the CI drift guard),
  `tooling/sync-instructions.sh` (the CI sync button), `tooling/commands/sync-instructions.md` (its
  local slash-command counterpart — the one destination-mapping carve-out described below),
  `tooling/commands/sync-instructions-turnkey.md` (the turnkey variant that also merges the resulting
  bump-MR and returns the working copy to the default branch — same destination-mapping carve-out,
  composes the sync command by pointer rather than duplicating its script),
  `tooling/provision-tracker.sh` (one-shot tracker label provisioning),
  `tooling/provision-identities.sh` (its symmetric counterpart: one-shot GitLab user/membership/PAT
  provisioning for the per-role identity table, admin-token-gated — README Step 7),
  `tooling/milestone-reconcile.sh` (the release checklist's milestone-reconciliation step — diffs a
  version milestone's Task-type items against git truth in both directions, see `workflow.md` §12),
  `tooling/closing-keyword-guard.sh` (the merge gate's mechanical pre-merge scan — reads every commit
  message a branch adds over the default branch, and optionally the MR's own title/description via the
  API, and reports any closing keyword left next to an item reference, which would auto-close that item
  on merge, see `workflow.md` §6),
  `tooling/post-mr-note.sh` (sh + curl poster for a GitLab MR discussion note — plain, inline DiffNote, or a
  reply into an existing discussion — with mandatory byte-for-byte post-verify, implementing the proven
  recipe `docs/gitlab-field-lessons.md` documents; the MCP tool `mr_thread_create` applies the same
  invariants for a dispatched agent) and
  `tooling/hooks/` (the
  `session-hygiene.cjs` PreToolUse guard, the `glab-identity.cjs` PreToolUse guard (denies a `glab`
  invocation with no inline `GITLAB_TOKEN` in the same command string), the `bash-host-guard.cjs`
  PreToolUse guard (Windows-only: denies an unscoped `find` walk of the MSYS root, e.g. `find /` or
  `find /proc`), the `gitlab-fence.cjs` PreToolUse guard (denies a `glab` invocation outright, a
  `curl`/`wget` call reaching the project's GitLab host directly, and a command referencing a path under
  the secrets directory — session-type-blind by design, the only carve-out is `git` itself; see
  `docs/mcp-gitlab.md`), its file-tool sibling `gitlab-secrets-file-fence.cjs` (#273 — PreToolUse on
  `Read`/`Write`/`Edit`/`Glob`/`Grep`, closing the same secrets-path property on the tools
  `gitlab-fence.cjs`'s own `Bash` matcher cannot see, wired on the same adopted-`tooling/mcp-gitlab/`
  condition), the `version-check.cjs` SessionStart pin-vs-latest warning, the `parked-tasks.cjs`
  SessionStart list of parked Tasks (answered first; read-only, through the Architect MCP client, fails open), and
  `subagent-status-line.cjs`, the `subagentStatusLine` renderer — role/model/effort/colored context-fill
  per dispatched subagent, zero LLM-token cost).
* **`stack/<stack>/`** — stack-specific instruction facts, still project-agnostic. `stack/java/` today
  (Maven/JUnit5/AssertJ conventions); other stacks land as they are onboarded. `stack/modules/` is the
  same shape but not a stack: the opt-in module lifecycle (one change = one module, Active/Frozen,
  Bucket A / Bucket B review closure), one file per role plus a project-owned override file that always
  wins; a project without modules never selects it and receives no module text at all. `stack/docs/` is
  the opt-in documentation contract (a fixed fact format for `docs/`, a checker script, an impact hook,
  and a blocking `docs-facts-check` CI job): selecting it vendors those files, wires the hook into
  `.claude/settings.json`, seeds the project-owned `.claude/docs-facts.json` once, and adds the CI job
  to the managed block; deselecting it removes all of that except the seeded config. A consumer vendors
  `stack/<stack>/` as its own selected layer, chosen in `--layers`, not by a pointer from a core
  `SKILL.md`: `core/` is copied verbatim into every consumer, so it cannot carry a consumer-specific
  reference without drifting. Stack-layer facts reach a role through the plug-in convention instead —
  each stack ships a machine-facing `index.md` (a bare role → file routing table) that every role's
  `SKILL.md` auto-reads, generically, naming no stack — plus a human-facing `README.md` (prerequisites,
  contents) that is never auto-read. A role's own `project_patterns.md` stays per-project, for facts
  the stack layer genuinely cannot know.
* **The report-publishing host is not a layer at all, unlike everything above.** It used to be —
  `reports-host/`, vendored once per GitLab instance rather than into a project repository — but that
  shape forced a question with no good answer (which repository owns infrastructure vendored nowhere in
  particular), and was retired (Task #140): a report host is now documented as an **instance
  prerequisite**, the same category as the runner's own `config.toml`, never vendored anywhere — see
  [`docs/reports-host.md`](reports-host.md) for the host contract, a self-contained compose block and
  verification steps. One mechanical trace of the deleted layer survives on purpose, unrelated to its
  removal: `bootstrap.sh`'s `header_for()` still carries the `*.conf` VENDORED-header case the layer's
  `nginx.conf` needed (nginx has no `<!-- -->` comment syntax) — see
  [`docs/internals.md`](internals.md#vendoring-mechanics); that fix is generic and correct independently
  of the layer that prompted it.
* **Any layer's own CI jobs — `<layer>/ci/*.yml`.** A layer that has something executable to *run* in
  CI (not just instructions to read) ships it as one or more top-level files directly under its own
  `ci/` directory — `core/ci/*.yml`, `tooling/ci/*.yml`, `stack/<name>/ci/*.yml` are all the same
  convention, just at a different layer. These files are copied like every other file of that layer (so
  the source of truth lands under `.claude/<layer>/ci/`, covered by the manifest and the drift guard
  like anything else), and `bootstrap.sh` additionally **splices their content, verbatim, into the same
  agent-core managed block** it already wires in `.gitlab-ci.yml` — see "Wiring" below. No layer name is
  hardcoded in `bootstrap.sh` for this: the mechanism walks whichever layers `--layers` selects. Every
  top-level job a fragment defines must be namespaced `<layer-basename>-` (`stack/java/ci/verify.yml`
  defining `java-verify`, for instance) — `bootstrap.sh` rejects a fragment that violates this, in the
  preflight, before writing anything.
* **A fragment's job may `extends:` a project-owned hook — `.<job>-project` (Task #120).** A job-level
  `variables:` default (the only parameterization channel a spliced fragment otherwise has, since the
  managed block regenerates the fragment verbatim on every sync) cannot express a `services:` entry, an
  extra `rules:`/`tags:` list, or anything else that is not a plain string. The layer contract's answer is
  GitLab's own `extends:` keyword: a fragment's job extends a hook named `.<job>-project` for its own job
  `<job>` — a hidden job (GitLab never runs a dot-prefixed key on its own) that lives **outside** the
  managed block, in the consumer's own part of `.gitlab-ci.yml`, where it is genuinely theirs to fill in.
  `bootstrap.sh` seeds that hook — as a `.<job>-project:` / `  variables: {}` stub, the minimal value
  confirmed live to lint clean AND merge as a genuine no-op (a bare `.<job>-project: {}` is REJECTED by
  this GitLab CE's CI Lint, "config can't be blank", even though the hook is never run standalone) — the
  first time a selected layer's fragment references one, and **never again**: seeding is "only when
  absent", exactly like the project-owned seam files below, so a repeat run never duplicates it and a
  hand-filled hook survives verbatim. The hook name is read back out of whatever the fragment's own
  `extends:` line actually names (recognizing only the dot-prefixed `-project` suffix shape — no layer or
  job name is ever hardcoded for this either), and presence is checked **only in the consumer's own
  `.gitlab-ci.yml`**, deliberately never
  resolving an `include:` chain: a consumer who moves the hook into an included file gets re-seeded, and
  the resulting duplicate top-level key is a loud GitLab CI lint failure — accepted on purpose rather than
  this script (or the drift guard) having to keep resolving an include chain forever. The mechanics —
  discovery, the awk-based `extends:` parsing, exactly where in `wire_gitlab_ci()` the seed happens relative
  to stage detection — are maintainer-grade detail: see
  [`docs/internals.md`](internals.md#project-owned-ci-hooks-job-project). Renaming a hook later is a breaking
  change to the layer's own contract: it silently detaches every consumer's already-filled-in hook, and the
  failure GitLab then reports (an unresolved `extends:` target) is loud, not silent — acceptable, but only
  because it is written down here. `stack/java/ci/java-verify.yml` is this mechanic's first consumer
  (Task #121): its `java-verify` job extends `.java-verify-project` as its own project-owned hook.
* **`adoption/` — not a layer, deliberately never vendored (#115, parent Issue #114).** One file per
  release that actually asks something of a consumer, `adoption/v<X.Y.Z>.md`, named for the release
  tag it belongs to; a missing file means that release asks nothing of a consumer, and is the normal
  case. `adoption/README.md` is the format spec (one section per item: what appeared, who it concerns —
  which layer, so a reader can skip what they have not vendored — what to decide, and what happens if
  it is ignored). It sits at the **repository root**, outside every layer's own tree (`core/`,
  `tooling/`, `stack/<name>/`) — deliberately: `bootstrap.sh`'s copy loop maps every file of a selected
  layer to `.claude/<layer-path>` unconditionally, with no path-level exclusion, so a directory placed
  *under* any layer would be vendored into every consumer's `.claude/`, entered into
  `instructions.yml` and drift-guarded regardless of intent — the opposite of what this directory is
  for. Living outside every layer is what makes "not vendored" true **by construction** rather than a
  promise the script has to keep on request: the copy loop never walks this directory at all, so there
  is nothing to exclude and `bootstrap.sh` needed no change to keep the property. It is read directly
  from the tag's own tree instead, which the sync path already has on disk before it does anything
  else — the trampoline (or `sync-instructions.sh`, which performs the actual
  `git clone --depth 1 --branch <tag> …`, see "The `tooling` layer — mechanics" below) clones this
  repository at the target tag before handing off to `apply.sh`, which in turn delegates to
  `bootstrap.sh`. A vendored copy would only accumulate a duplicate under every consumer's
  `.claude/adoption/` and sit in the drift guard for no gain, since the same content already exists,
  unrequested, in the clone the sync step made anyway. **Collecting the range and printing it (#116)
  is implemented in `apply.sh` itself** — every `adoption/vX.Y.Z.md` strictly newer than the target's
  previous pin and up to and including the tag being applied, oldest first, between the stable
  `ADOPTION_NOTES_BEGIN_MARKER`/`ADOPTION_NOTES_END_MARKER` delimiters, printed to stdout only once
  there is something to commit (a first vendor with no previous pin, and an idempotent re-press where
  the pin already equals the tag, both stay silent by construction). `sync-instructions.sh` scrapes
  that exact output and splices it into the bump-MR description under its own heading, since the
  CI-button path is the one place nothing else surfaces it — the range/selection logic lives once, in
  `apply.sh`, per the trampoline contract. This repository only defines the format and ships the files
  (`adoption/v1.15.0.md` the first of them); nothing under `adoption/` is ever vendored, or read except
  from the tag's own tree as above.
* **What never lives here (by design).** Anything project-specific — the project-context part of a
  consumer's `AGENTS.md`, its `workflow_overrides.md`, `project_params.md`,
  `module-lifecycle_overrides.md` (only with the `modules` layer) and each role's `project_patterns.md` (all seeded once from the
  templates here, then owned by the consumer), the consumer's root `CLAUDE.md` (seeded too, but written
  directly — there is no `core/` template for two fixed lines), and the git-ignored `agent_config.md` —
  stays **per-project**. This repository has no opinion on a specific project's module map, tracker
  host, or release mechanics; it carries only what is true across every consumer.

## Assembled role cores (#713)

* **What is delivered.** Each execution role's start text — `core/agents/<role>.md`, vendored to
  `.claude/agents/<role>.md` — already contains that role's contract (its `SKILL.md` text), so the
  dispatched sub-session reads no role file and no `AGENTS.md` (that one arrives through `CLAUDE.md`).
  The Architect's contract is delivered as the output style `architect` (`core/output-styles/architect.md`,
  vendored to `.claude/output-styles/architect.md`, selected by `"outputStyle": "architect"` in the
  consumer's `.claude/settings.json`) — see "The Architect output style" below. Measured basis: text
  inlined in an agent-def body is delivered intact (an `@path` line there is not expanded).
* **Sources and assembly.** Role text: `core/skills/<role>/SKILL.md` (frontmatter dropped). Loader
  (frontmatter + identity steps): `scripts/agent-heads/<role>.md`, with one `<!-- ASSEMBLE:ROLE_CORE -->`
  line where the role text goes; the Architect's head (output-style frontmatter plus its preface) is `scripts/agent-heads/architect-output-style.md`.
  `node scripts/assemble-cores.cjs` rewrites the outputs; `--check` rewrites nothing and exits 1 naming
  every stale output. Assembly happens **in this repository, before a release**; the result is committed
  and vendored like any other file (drift guard and `instructions.yml` unchanged in kind). The
  `assemble-cores` CI job runs `--check` on every MR pipeline, so a source edit without reassembly is red,
  and the release checklist's verification step is the same command (`.claude/project_params.md` §9).
* **Still read at runtime, for now.** The workflow trio (`workflow.md`, `workflow_overrides.md`,
  `project_params.md`), `field-notes.md`, and the role's own `project_patterns.md`; the cores Tasks of
  Issue #712 remove the first two once their rules live in the cores.
* **Adoption note — the accepted consumer-overrides risk.** A consumer's project-owned text
  (`project_patterns.md`, `workflow_overrides.md`, `project_params.md`) is deliberately **not** assembled
  into the core: it stays a read step. Consequences a consumer accepts: a vendored rule in the core is
  applied from the first token even where the project's own overrides replace it (the override is only
  seen once the role reads it), and a consumer who grows those project-owned files pays that cost in
  their own sessions — agent-core does not measure or bound it. Where a consumer's overrides contradict
  a core rule, the role is still told to prefer the override once it has read it.

## The Architect output style

The Architect core is an **output style**, not a hook payload. Measured on Claude Code 2.1.287: a style
with `keep-coding-instructions: true` is appended to the default system prompt (the default prompt is
kept); it has no size cap (a hook command's output is capped at 10 000 characters, above which only a
preview reaches the context); a spawned sub-agent does not see it; it is still in the system prompt
after a compaction, so nothing re-injects it.

* **Delivery.** `core/output-styles/architect.md` (assembled, see above) is vendored to
  `.claude/output-styles/architect.md`. `bootstrap.sh` sets `"outputStyle": "architect"` in the
  consumer's `.claude/settings.json` **only when the key is absent**; an existing `"architect"` and any
  other value are left untouched.
* **One style at a time.** A consumer that already selects a different style keeps it, and then the
  Architect core is not active in their project. Every `bootstrap.sh` run (so also `sync-instructions` and
  its turnkey variant) ends with a warning naming the value found and the two ways out: switch to
  `architect`, or merge their style's text with the body of `architect.md` into a project-owned style and
  keep selecting that one.
* **Retired hook.** A SessionStart entry that still prints the old payload file, or one that prints the
  style source (`.../output-styles/architect.md`, a stand-in a project may keep until it can vendor the
  style), is removed from `settings.json` on re-sync; every other SessionStart entry stays.
* **Restart.** The style is part of the system prompt, built once at session start, so a sync that
  changes it prints the restart notice like a hook or settings change.

## `bootstrap.sh` — flag reference and mechanics

`bootstrap.sh` (repo root, bash) is the "reuse by instruction" entry point: it vendors the selected
layers from a pinned tag of THIS repository into a consumer's `.claude/`, stamping every vendored file
with the VENDORED header (except `.txt` hook payloads, see below) and writing a checksum manifest the
consumer's own CI can verify without ever talking to this repository.

```sh
./bootstrap.sh --target <path-to-consumer-repo> --tag <tag> [--layers stack/java]
```

**This flag set is part of this repository's public API**, together with the manifest format and the
vendored destination paths: an incompatible change to any of them — one that makes an existing
consumer's re-vendor fail — is a **major** version bump, never a quiet one.

* `--target` — the consumer repository's working copy; its `.claude/` directory is created/updated in
  place. Required.
* `--layers` — comma-separated layer list, **optional everywhere**, first run included. `core` and
  `tooling` are vendored unconditionally, so this flag only ever **adds `stack/<name>` layers**. Naming
  `core` and/or `tooling` explicitly stays accepted and is deduplicated — an invocation, or a manifest
  `# layers:` line, written for an earlier version keeps working unchanged — which is what the
  public-API criterion stated above asks of this flag: no existing invocation and no existing manifest
  `# layers:` line stops working. Omitted, the stack selection is read back from the target's existing
  `.claude/instructions.yml` (`# layers:`), so a trampoline needs nothing but `--target` and `--tag`.
  Passing the flag explicitly on a re-sync is how a stack layer is **added**, and equally how one is
  **dropped**: the value is the set you want, so a layer left out of it is pruned. Dropping the *last*
  stack layer needs the one spelling that is easy to miss — an omitted **or empty** `--layers` means
  "read the set from the manifest", never "the empty set", so the only way to say "no stack layers any
  more" is to name the implicit pair itself: `--layers core,tooling` (`--layers core` is the same thing
  after deduplication). That rewrites `# layers:` back to `core,tooling` and removes the dropped layer's
  vendored files. The manifest keeps recording the full **effective** set, the two implicit layers
  included, so nothing that reads that line sees a format change. One consequence of the implicit `tooling`: the
  layer-existence preflight below now covers it on every run, so a tag predating that layer is rejected
  rather than silently producing a consumer with no drift guard and no hooks. This drop-by-omission
  mechanism is a general property of the flag, not limited to `stack/<name>` layers: naming any
  currently-vendored layer out of a re-run's `--layers` value prunes it, whatever top-level directory it
  is.
* `--tag` — the pinned tag to vendor from. Required. Vendoring is **never** done off a branch tip —
  always a tag, so what a consumer runs under is explicit and changes only by a deliberate re-run, never
  silently under a running task. The tag must exist in `--source`'s history and must actually carry every
  selected layer, or vendoring fails with an explicit
  `ERROR: layer '<layer>' is empty (or does not exist) at tag …`.
* `--source` (optional) — this repository's own working copy, if `bootstrap.sh` is not being run from
  inside it (defaults to the directory containing the script). Used only to read the pinned tag's file
  contents.
* `--source-url` (optional) — the URL recorded on the manifest's `# source:` line. Defaults to this
  repository's canonical clean URL and never trusts a working copy's `origin` remote for this purpose: an
  `origin` remote can carry a live embedded credential, or (under an in-network CI rewrite) a host alias
  that only resolves from inside a job container — neither belongs in a file a consumer commits. Whatever
  ends up recorded — the default or an explicit override — has any `user[:pass]@` userinfo stripped
  before it is written, so that line always stays the real, externally-usable clone URL.
* `--mcp-host` / `--mcp-project-id` (optional, only together) — explicit GitLab host and numeric project id
  for `.mcp.json` generation in step 6, taking precedence over `project_params.md` §1. Passing exactly one
  of the pair is a usage error — a mismatched-coordinate guess is exactly what this step rules out.
  Neither given: falls back to `project_params.md` §1, skipping generation (with explanation) when that
  file is absent or its values still in `<...>` placeholder form.
* `--mcp-repo-label` (optional) — sets `MCP_GITLAB_REPO_LABEL` on every generated server entry
  (e.g. `repo::your-repo`). Omitted: left as-is on existing entries, unset on new ones; the key is
  optional in `tooling/mcp-gitlab/context.cjs`.
* `--mcp-secrets-dir` (optional) — sets `MCP_GITLAB_SECRETS_DIR` on every generated server entry, overriding
  the default each server resolves (`.claude/secrets/gitlab`, relative to the launching session's project
  root — see `docs/mcp-gitlab.md`). Omitted: key is never set or touched; the default resolves correctly for
  the ordinary layout in the main checkout and worktrees alike.
* `--mcp-server-path` (optional) — the `args[0]` path baked into a **newly created** `.mcp.json` entry only —
  never rewritten on an entry that already exists. Defaults to `.claude/tooling/mcp-gitlab/supervisor.cjs`,
  the supervising wrapper every ordinary consumer's vendored copy lives at (Task #498) — it launches the
  real `server.cjs` sitting next to it, capturing its stderr and exit code/signal; see `docs/mcp-gitlab.md`'s
  "Diagnostics" section.
* `-h` / `--help` — print the usage block and exit.

**Preflight, before the first byte is written.** The external toolchain comes first, checked in **one
pass** so that a machine missing two tools learns about both from a single run instead of an
install → re-run → next-error loop: `git`, `bash`, `sha256sum` and `node` must all be on `PATH`
(`node` unconditionally — the `tooling` layer whose hooks it wires and runs is always vendored), each
missing one reported on its own line with what it is needed for, and the run then exits once, at the
end. `curl` is probed too but only warned about: nothing in `bootstrap.sh` calls it — it is
`provision-tracker.sh`, later, that does. Missing tools are never installed: per-OS package managers
under sudo are the wrong trust boundary for a script whose mandate is to write inside `--target` and
nothing else. Then the state checks, each a hard stop of its own: every selected layer must exist and be
non-empty at the tag; the target's `.gitlab-ci.yml` must not have a begin marker without an end marker;
it must not define its own top-level `instructions-drift:` or `sync-instructions:` job outside the
managed block; every selected layer's CI job fragments (`<layer>/ci/*.yml`, see above) must have every
**runnable** job namespaced `<layer-basename>-` (dot-prefixed hidden/template jobs, `.foo:`, and GitLab's
five global keywords — `variables`, `default`, `workflow`, `include`, `stages` — are exempt from the
namespace requirement, as they are never jobs GitLab runs), with no two fragments (in the same layer or
across layers) defining the same top-level key **regardless of whether it is a job, hidden job, or global
keyword** — duplicates of any class are refused because the splice is verbatim concatenation, never a
YAML-mapping merge, so a second occurrence of the same key silently replaces the first once parsed; and
none of those fragment job names may collide with a job the target already defines outside the managed
block either — the same same-name-job hard stop extended from the two fixed job names to every fragment
top-level key. Every one of these leaves the target untouched — a check that fired later would leave a
half-wired repository behind.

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

The exact comment syntax the VENDORED header is written in per file type, how the executable bit is
carried across into the target's git index, and the prune step's candidate-set mechanics are
maintainer-grade detail, not needed to install or operate a consumer: see
[`docs/internals.md`](internals.md#vendoring-mechanics).

**Seeding (post-vendoring, runs regardless of `--layers`).** It writes **thirteen** project-owned files.
Twelve are copied from the `.claude/templates/` versions it has just vendored, with the VENDORED header
stripped — the seeded copy belongs to the consumer, so a "do not edit here" banner on it would say the
exact opposite of what it is for: the three seam files, `.worktreeinclude` (root, not under `.claude/` —
see below), `.claude/AGENTS.md` (its whole fill-in
preamble — everything above the first standalone `---` line — additionally stripped, since that prose is
filling instructions for the template, not content for the consumer's file, per the template's own
"Delete this preamble in your copy" instruction), and one `project_patterns.md` per vendored role (seven
files, each with its own fill-in preamble — everything between its H1 and the first `##` heading —
stripped the same way, and the ` (TEMPLATE)` suffix dropped from that H1). The thirteenth, the root
`CLAUDE.md`, has no template to copy from at all: it is written directly, as the fixed two-line
import the rest of this contract depends on:

| Seeded to | From | What the script tells you |
|---|---|---|
| `.claude/workflow_overrides.md` | `.claude/templates/workflow_overrides.md` | ships filled with "no deviations" — edit only where this project genuinely differs |
| `.claude/project_params.md` | `.claude/templates/project_params.md` | **open it and fill it in** (a role HALTs on a value still in `<...>` form) |
| `.claude/module-lifecycle_overrides.md` | `.claude/stack/modules/templates/module-lifecycle_overrides.md` | seeded only when the `stack/modules` layer is selected; ships filled with "no deviations" — edit only where this project genuinely differs |
| `.claude/docs-facts.json` | `.claude/stack/docs/templates/docs-facts.json` | seeded only when the `stack/docs` layer is selected, with the contract defaults — set `testPaths` and migrate `docs/` in the same merge request, since the `docs-facts-check` CI job is blocking from the first pipeline |
| `.worktreeinclude` (repository root, not under `.claude/`) | `.claude/templates/.worktreeinclude` | ships listing `.claude/agent_config.md` — add any other git-ignored project file this consumer keeps; never `.claude/secrets/` (see the seeded file's own header comment for why) |
| `.claude/AGENTS.md` | `.claude/templates/AGENTS.md` | answer Part 2 §1 (domain, stack) — nothing else can write that for you |
| `.claude/skills/<role>/project_patterns.md` (seven files) | `.claude/templates/project_patterns/<role>.md` | answer what it asks (fill every `<...>` placeholder, or take one of the two whole-file stock answers named in the preamble of the template) |
| `CLAUDE.md` (repository root, not under `.claude/`) | — written directly, no template | the two-line import that loads `.claude/AGENTS.md` into every session |

The seven seeding messages above are genuinely different, which is why the script reports each in the
sentence that fits rather than one blanket "fill it in". Seeding happens **only when the destination does
not exist**: an existing file is reported and left byte-for-byte alone, never overwritten, because a
consumer's filled-in tracker id, agent identities and recorded deviations (or, for `CLAUDE.md`, whatever
memory content the consumer already had) are irreplaceable by anything this script knows — for the one
file with no template, "already exists" additionally prints a reminder to add the `@.claude/AGENTS.md`
import by hand, since merging into an existing memory file is the consumer's call, never the script's.
None of the thirteen is listed in `instructions.yml`, so all thirteen are deliberately outside the drift
guard — editing them is what they are for. When a template is absent (the layer carrying it was not
selected, or the pinned tag predates it) that file is silently skipped, which is not an error; a
role-patterns or `AGENTS.md` template that is present but missing its expected preamble-boundary shape
(H1 + `##` for a role file, a standalone `---` line for `AGENTS.md`) is likewise skipped, with a warning,
rather than seeding a broken file that the never-overwrite rule would then lock in place.

That never-overwrite rule protects only these destinations. **A consumer synced before the module lifecycle
became the opt-in `stack/modules` layer** has its vendored `.claude/module-lifecycle.md` pruned as stale, so
the `@module-lifecycle.md` import in its own `.claude/AGENTS.md` dangles and loads nothing; the module-lifecycle
state check at the end of `bootstrap.sh` warns about that import, and about a project that shows signs of
modules while the layer is not selected (an override file with no active `## 0.` section, or a filled
`## Module map` in the Architect's `project_patterns.md`, with `"noModules": true` not declared).

**`.worktreeinclude` (#400).** A worktree gets no git-ignored files from `git worktree add` (tracked
content only), so a role dispatched into one loses `.claude/agent_config.md` and silently falls back to
English (`workflow.md` §11) unless something tells the harness to copy it in — this repository's own
`.worktreeinclude` (root, not under `.claude/`; format below) is that
file, and a consumer needs the identical one. **`bootstrap.sh` seeds it — nobody writes it by hand.** It is seeded via the same `seed_project_file()`
never-overwrite mechanism as the three seam files above — reusing it required generalizing its header
strip to recognize either comment form `header_for()` can stamp a template with (the `<!-- -->`
HTML-comment the three `.md` seam files get, or the `# ` form `.worktreeinclude` gets instead, added to
`header_for()`'s own case list so its "never let a new extension fall through to the HTML-comment
default" rule holds for a file whose own convention is `#`-comments, not HTML). Deliberately **not** a
continuously-regenerated managed block like the `.gitattributes` block Task #398 added, because a
`.worktreeinclude`'s content (which git-ignored files a project keeps) is project-owned data a consumer
edits over time, not vendored-tree metadata agent-core needs to keep resynced across releases. Left
unimplemented for one release deliberately (#393 scoped the empirical verification and this repository's
own file, not the consumer-facing seed; #398 was concurrently changing `bootstrap.sh` and this was not
its Task) — closed by #400.

**`.worktreeinclude` format and mechanics** (verified empirically by creating a worktree and inspecting
it, not read from the harness's own thin documentation). A plain path list at the repository ROOT,
copied into every worktree the harness creates. Syntax matches `.gitignore`: a `#`-prefixed line is a
comment, a blank line is skipped, a bare glob (`*.log`) matches by name anywhere, a path ending in `/`
copies that directory and everything under it, and a plain relative path (nesting included, e.g.
`sub/dir/file.md`) copies that one file, creating any missing intermediate directories at the
destination. The list is read live from the CURRENT contents of the main working tree at
worktree-creation time — an uncommitted edit takes effect immediately, and the files it names need not
be tracked (the point is copying git-ignored content, which has no committed version). The copy of
`.worktreeinclude` that lands INSIDE the new worktree is an ordinary tracked file reflecting whatever
commit the worktree is based on; it can differ from the uncommitted version read from the main tree and
need not match it. A symlink entry, and an entry whose destination would escape the worktree through a
committed symlink, are silently skipped. Never list the secrets directory here — a role resolves its own
PAT from the main checkout through `git`, never through a worktree-local copy. A project without one
must copy the git-ignored files its dispatched roles read into each worktree before dispatching.

**Wiring (always, the `tooling` layer being unconditional).** After vendoring, `bootstrap.sh` connects
the layer to the consumer, idempotently:

* `.gitlab-ci.yml` — an agent-core **managed block**, delimited by `# >>> agent-core managed block …` /
  `# <<< agent-core managed block …`, carrying **two fixed jobs plus, after them, every selected layer's
  own CI job fragments**:
  * `instructions-drift`, which runs `sh .claude/tooling/instructions-drift.sh`;
  * `sync-instructions` (`when: manual` — the button), which runs `bash .claude/tooling/sync-instructions.sh`;
  * then, one section per fragment found at `<layer>/ci/*.yml` across the selected layers (see "The
    layer seam" above), each preceded by a one-line `# --- CI fragment from layer '<layer>': <path>
    (spliced verbatim) ---` comment and otherwise emitted **byte-for-byte as the fragment's own
    content** — no reformatting, no re-indentation. Order is deterministic: layer order (the same order
    `# layers:` records), then file name within a layer, so the block is stable across runs regardless of
    how `--layers` was spelled. A layer selected with no `ci/` directory (or an empty one) simply
    contributes no section; dropping a layer from `--layers` drops its section on the very next run — the
    block is regenerated wholesale every time, so nothing needs pruning inside `.gitlab-ci.yml` itself.
    The layer's vendored `ci/*.yml` files themselves are pruned too, but by the ordinary stale-file
    removal that already runs for any dropped layer's files (see [`internals.md`](internals.md)) —
    `ci/*.yml` is not a special case there.

  A re-run replaces only the block and never touches the consumer's own jobs; the file is created if
  absent. All jobs in the block — the two fixed ones and every fragment's — share the same stage, picked
  from the consumer's own `stages:` list (`verify` if present, else `test`, else the first stage; `test`
  when there is no `stages:` key at all — it is part of GitLab's default stage list); a fragment's own
  `stage:` line, if it sets one, is part of its verbatim content and is left as the fragment wrote it,
  independent of that detection. When there is no consumer YAML to pick from — the file was absent, or
  holds nothing but comments, the ordinary case for a new consumer — nothing is detected at all: the stage
  is `verify` and the managed block declares that `stages:` list itself. Marker matching tolerates a
  CRLF-stored file, so a Windows-edited consumer does not accumulate a second block per sync. No
  `include: project: … ref:` is ever emitted for
  `instructions-drift`, nor for any layer's CI fragments: that would be a **second pin** drifting away
  from the manifest, and, for a fragment, would also mean a second top-level `include:` key — a
  duplicate YAML key the moment a consumer already has one of its own — so a fragment's content is always
  spliced in rather than referenced. The drift guard is deliberately self-contained (it reads only files
  already in the repo, no network at CI time).
  `sync-instructions` is the one deliberate exception — pressing that manual button does talk to the
  network, by design.
  * **Outside the managed block, in the consumer's own part of the file:** any project-owned hook a
    spliced fragment's `extends:` references (see "the layer seam" above) is seeded there, once, as a
    `.<job>-project:` / `  variables: {}` stub with a `# project-owned - edit freely; agent-core never
    regenerates this` comment — and only when that exact key is not already present. That specific value
    (not a bare `{}`) is deliberate: confirmed live via this GitLab CE's CI Lint API, a dot-prefixed
    hidden job whose value is a bare empty mapping is REJECTED ("config can't be blank") even though the
    hook itself is never run standalone, while `variables: {}` lints clean and merges as a genuine no-op.
    Nothing here is ever regenerated on a later sync: a hand-filled hook, and a stub this same step
    seeded on an earlier run,
    both survive byte-for-byte.
* `.gitattributes` (Task #398) — the same agent-core **managed block** convention as `.gitlab-ci.yml`
  above, reusing its exact marker text (`# >>> agent-core managed block (bootstrap.sh) — do not edit
  inside >>>` / `# <<< agent-core managed block (bootstrap.sh) <<<`) and, more than the text, its
  underlying mechanism: both files' wiring calls the same shared `strip_managed_block()` helper
  (`ci_strip_managed_block()` for `.gitlab-ci.yml` is now a thin wrapper over it) to locate and remove a
  stale block by marker, never by guessing at content — one stripping mechanism, not one per file.
  Nothing declares a repository's own line endings by default, so a single committed CRLF blob (a
  `.sh` checked out CRLF on Windows, say) breaks a Linux-image CI job outright rather than merely
  looking odd in a diff; this block exists so every consumer declares that up front instead of
  depending on whichever git configuration happened to be set on whoever's machine last committed.
  * **Block content:** `* text=auto eol=lf` (normalize every text file to LF in the repository
    regardless of the committing platform) and `*.sh text eol=lf` (additionally force LF on checkout
    too, so a shell script never comes back CRLF on a Windows checkout even under
    `core.autocrlf=true`); a third line, `*.bat text eol=crlf`, is added **only when the target tree
    itself contains at least one `.bat` file** (`target_has_bat_files()`, case-insensitive, `.git`
    pruned so a `.bat` blob sitting only in history — not checked out — never counts) — a rule for a
    pattern that matches nothing in a given consumer is not seeded there.
  * **The byte-for-byte guarantee:** the one property that matters more than the block's own content —
    a consumer's own `.gitattributes` rules, above the block, below it, or both at once, survive
    **byte-for-byte**, line endings included. `wire_gitattributes()` never reads, interprets or
    reorders consumer content; it only strips its own previously-written block out by marker and
    re-appends a freshly generated one, exactly like the `.gitlab-ci.yml` wiring does. On Windows
    Git-Bash gawk specifically (the PC port's default text-translation file mode), every `awk`
    invocation this wiring uses on foreign content — inside `strip_managed_block()` itself, and the
    separate blank-line-collapsing `awk` in `wire_gitattributes()` that normalizes the spacing before
    the block — passes `-v BINMODE=3`, forcing binary I/O so a foreign CRLF-terminated line survives
    intact instead of being silently rewritten to LF; confirmed a no-op on Linux (busybox `awk` ignores
    the unrecognized `-v` variable; real gawk's `BINMODE` only affects the DOS/Windows port). Marker
    matching itself tolerates a CRLF-stored file the same way the `.gitlab-ci.yml` block's matching
    does, so a Windows-edited consumer does not accumulate a second block per sync.
* `.gitignore` (Task #616, Issue #615 half 1) — the identical agent-core **managed block** convention
  again, a THIRD file reusing the exact same marker text and the exact same `strip_managed_block()`
  mechanism `.gitattributes` above already reuses from `.gitlab-ci.yml` — one stripping mechanism, not
  one per file. `wire_gitignore()` gives `bootstrap.sh` `.gitignore` handling it previously had none of
  at all.
  * **Block content:** six entries. `.claude/worktrees/` — the Claude Code harness materializes one
    linked git worktree there per dispatched sub-session, under `isolation: "worktree"` (`workflow.md`
    §11's isolation default; `field-notes.md` §7 has the underlying mechanics), and it is per-checkout,
    throwaway sub-session state that must never be committed. Issue #615 measured the actual gap this
    closes: absent a tracked `.gitignore` entry, the only thing keeping that directory out of a
    consumer's own `git add`/status is `.git/info/exclude` — written by the harness itself,
    per-checkout, untracked, and therefore absent from a fresh clone and from CI
    (`tooling/check-shared-checkout.sh`, Issue #615's other half, is red without a tracked entry for
    exactly this reason). `.claude/version-check-cache.json` (Task #637, Issue #635) — the
    `version-check.cjs` SessionStart hook's own per-checkout cache of the last successful agent-core
    latest-tag lookup, used to warn from cache when the live lookup itself times out; likewise
    per-checkout, throwaway, and never committed. `temp_md/`, `.claude/secrets/` and
    `.claude/agent_config.md` (Task #685, Issue #682) — the three paths the instructions forbid
    committing (agent scratch/run state, the per-role PAT files, the machine-local agent
    configuration); seeding them here is what makes that rule true in a consumer.
  * **The byte-for-byte guarantee** holds identically to `.gitattributes` above: a consumer's own
    `.gitignore` entries, above the block, below it, or both at once, survive byte-for-byte —
    `wire_gitignore()` never reads, interprets or reorders consumer content, only strips its own
    previously-written block out by marker and re-appends a freshly generated one. The same
    `-v BINMODE=3` discipline applies to its own blank-line-collapsing `awk` pass, for the identical
    Windows Git-Bash gawk reason `.gitattributes` above already documents.
* `.claude/settings.json` — seventeen hook entries (PreToolUse `session-hygiene.cjs` on the `Skill` matcher;
  PreToolUse `glab-identity.cjs` on the `Bash` matcher; PreToolUse `bash-host-guard.cjs` on the `Bash`
  matcher; PreToolUse `commit-message-guard.cjs` (#276) on the `Bash` matcher — denies a `git commit`
  whose message carries a closing keyword; PreToolUse `commit-identity-guard.cjs` (#376) on the `Bash`
  matcher — denies a `git commit` whose author/committer identity does not match `project_params.md`
  §7's own table; PreToolUse `worktree-isolation-guard.cjs` (Task #356) on the
  `Bash` matcher — **withdrawn, unconditionally allows.** It originally identified the acting role via
  the last `[Claude Log | <Role>]` transcript banner (`active-role.cjs`'s resolver); that resolution was
  removed at Task #456 once it was measured to resolve to the orchestrating Architect from inside every
  dispatched sub-session, never the dispatched role's own identity — the same defect class
  `push-credential-guard.cjs`'s own PAT-ownership leg was removed for at #455 (below). It then gated on
  `CLAUDE_CODE_CHILD_SESSION` in the process environment instead, on the belief that the variable at least
  told a dispatched sub-session apart from the Architect's own interactive one; Task #465 measured that
  belief false too (the variable is set in the top-level interactive session's own environment as well),
  found no replacement signal anywhere a `PreToolUse` hook can read (environment or payload), and withdrew
  the check entirely rather than leave a guard that denies the one caller it was built to exempt; PreToolUse
  `gitlab-fence.cjs` on the `Bash` matcher; PreToolUse `gitlab-secrets-file-fence.cjs`
  (#273) on the `Read|Write|Edit|Glob|Grep` matcher — the file-tool sibling of `gitlab-fence.cjs`'s own
  secrets-path leg, wired on the identical condition; PreToolUse `git-bans-guard.cjs` on the `Bash`
  matcher — denies repointing the push remote, credential-shaped arguments, force-push, and `--no-verify`;
  PreToolUse `vendored-file-write-fence.cjs` on the `Write|Edit` matcher — denies hand edits to
  vendored files; PreToolUse `script-allowlist-guard.cjs` on the `Bash` matcher — denies running a
  `tooling/`/`.claude/tooling/` script whose header lacks a `Classified agent-facing`/`Classified
  hybrid` marker, and (Task #547) conditionally permits a `Classified architect-only` script based on
  the Bash call's own cwd rather than identity — denied from inside a linked worktree, permitted from
  the main checkout; PreToolUse `push-credential-guard.cjs` (#449) on the `Bash` matcher — denies a `git
  push` whose command line does not carry both halves of the read-only credential-helper recipe (a
  leading `-c credential.helper=` reset, then a `-c credential.helper='!...'` entry). It originally
  also denied a recipe naming a PAT file other than the resolved acting role's own; that second leg
  was removed at Task #455 — a dispatched sub-session's own banner never lands in the transcript as
  an `assistant` entry while that sub-session is itself running (it only appears afterward, quoted
  inside the orchestrating Architect's own completion-summary entry), so role resolution inside a
  dispatched sub-session always resolved to the Architect and denied every correctly-configured push
  a dispatched role made, and whose deny message is the one home of the push recipes (#698); PostToolUse
  and PostToolUseFailure `after-command-hints.cjs` (#698) on the `Bash|PowerShell` matcher — the one shared
  after-command hint hook, a table of pattern/hint rows (a failed push's "Access denied" causes; stop and
  report after any failed commit or push; the Windows shell traps: Out-File BOM, curl-into-python codepage, python -c backticks, whole-string mojibake repair) that hands a matching row's hint to the agent and says nothing
  otherwise; a later hint is one more table row, never a new entry here; SessionStart
  `version-check.cjs` on the `startup` matcher; SessionStart `parked-tasks.cjs` on `startup|clear`) pointing at the vendored `.claude/tooling/hooks/`
  paths, PLUS the top-level `subagentStatusLine`
  key (a single scalar, not a hooks array), always canonicalized to the vendored `subagent-status-line.cjs`
  renderer unless it already points at a consumer's own, unrelated command — same marker-based
  canonicalize-in-place contract as the seventeen hook entries, just on one key instead of an array. The merge
  is done with `node` (a JSON parser, not `sed`) so every other key survives; an older hand-copied entry
  pointing at `.claude/hooks/…` is migrated in place rather than duplicated. The file is created if absent.
  The same writer also sets the two Claude Code notification keys, `agentPushNotifEnabled` and
  `inputNeededNotifEnabled`, to `true`, and the top-level `model` key to `"opus"` — but **only when a key
  is absent**; an existing value, including an explicit `false` or a non-opus model, is left untouched.
  The absent-key default pins the interactive (Architect-by-default) session to `opus` as the stack's
  cost/capability default; an explicit consumer value or a per-session `/model` override always wins.
  It sets the top-level `outputStyle` key to `"architect"` under the same absent-key-only rule (see "The
  Architect output style" below) and removes the SessionStart entry that used to print the Architect core
  from any settings.json that still carries it.

Both wiring writers rewrite a file only when the result actually differs, and the seeding step writes
nothing at all once all thirteen project-owned files exist, so **a re-run at the same tag is a
byte-identical no-op**.

`bootstrap.sh` itself is **not** vendored into a consumer — the vendored *content* always comes from the
pinned tag, and so does `tooling/apply.sh`, which the consumer's trampoline runs out of a fresh clone of
this repository at that tag.

**`install.sh`, the release artifact ([chapter 2](../README.md#step-1--download-installsh-from-the-release-page)),
is a generated wrapper around exactly the invocation above** — not a third implementation of anything.
`scripts/publish-release.sh` renders it from `scripts/install.sh.in` while publishing a release, baking
that release's tag and clone URL in, and attaches it to the GitLab Release as a permanent-link asset
(`…/-/releases/<tag>/downloads/install.sh`). What the rendered file does is preflight the prerequisites,
clone this repository at the baked-in tag into a private temporary directory, run **that clone's**
`bootstrap.sh` with `--target` (plus `--layers` / `--source-url` when given — or, on a repository that is
already a consumer, `--source-url` as read back from its own manifest), delete the clone, append the
three `.gitignore` protection lines that are missing from the target (README chapter 2, Step 3 — the one piece
of work it does *itself*, because those three paths are the same in every consumer and forgetting one
costs a committed token; `bootstrap.sh` stays out of `.gitignore`, since the unattended CI sync job runs
it too), and print the remaining manual steps. It is the same trampoline contract `apply.sh` follows —
the logic for tag X ships with tag X — and it is deliberately not a sync path: updating an
already-vendored consumer stays the sync button, `/sync-instructions`, or a newer release's
`install.sh`, all of which end in this same `bootstrap.sh`.

## The `tooling` layer — mechanics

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
(README chapter 4 lists the path set it walks). It is self-contained — `sh` + coreutils + `awk` + `git`,
no network, no `yq`/`python`; `git` is a hard dependency of the file-list check (it enumerates the
vendored set via `git ls-files`, never a filesystem walk), and the guard refuses loudly, up front, if
`git` is missing or the working directory is not a git checkout. Two call sites, one file: a consumer runs the vendored copy
(`sh .claude/tooling/instructions-drift.sh`, wired by the managed block), while agent-core itself runs it
from source (`sh tooling/instructions-drift.sh`), its own `.claude/` being vendored from an older pinned
tag.

**Why `instructions-drift` installs a package at runtime instead of using a pre-built image (Task #298,
a decision, not an oversight).** Measured on this project's own pipeline: the `apk add` step costs about
2.1 s against about 0.026 s for the guard itself — the rest of the job is image pull and job setup, which
no different base image removes. A pre-built/pinned image would trade that ~2 s for a dependency on a
container registry, which a consumer may not have or may not be able to publish to; breaking installation
for such a consumer costs far more than the seconds it would save, and an optional image-override knob
was weighed and dropped as not earning its own surface at this size of win. Only `coreutils` is
installed. A clean run of the guard cannot show whether `diffutils` is needed for its one `diff -u`
call — with no drift to report, `diff -u` prints nothing and returns 0 either way. Task #298 tested the
case that actually exercises it: with an orphan file added under `.claude/tooling/` (present on disk,
absent from the manifest) and `diffutils` NOT installed, busybox's own `diff` applet produced a correct
unified diff and a non-zero exit, so `diffutils` bought nothing and is dropped. Busybox's own
`sha256sum` applet, by contrast, genuinely lacks `-c --strict` (confirmed: it fails immediately with
"unrecognized option: strict"), so `coreutils` — which provides GNU `sha256sum` — is the one dependency
this job actually needs.

**The sync button (`sync-instructions`).** A `when: manual` CI job in the same managed block, running the
vendored `tooling/sync-instructions.sh`. On top of the `apply.sh` trampoline contract it:

1. resolves the tag to sync to — the `AGENT_CORE_TAG` pipeline variable if set, else the **latest** tag of
   agent-core (`git ls-remote --tags` + version sort); the optional `AGENT_CORE_LAYERS` pipeline variable
   is the full layer set to vendor (same syntax as `bootstrap.sh --layers`; absent = the manifest's
   current `# layers:` set). It is refused, before anything is written, when it drops a vendored layer or
   names a layer the tag does not ship, and is passed to `apply.sh` as `--layers`, so a newly adopted layer
   lands in the same bump commit. The local `--layers <set>` argument takes precedence over the variable. The variable also works on the
   very first sync to the release that introduced it, even though the consumer's vendored script is
   still the old copy that ignores it: that script runs the target tag's `apply.sh`, which reads
   `AGENT_CORE_LAYERS` itself (with the same refusals) when `--layers` is not given; the `--layers`
   argument works from the next sync on;
2. reads the agent-core URL from the consumer's own `.claude/instructions.yml` `# source:` line (the
   single pin — no second hardcoded URL in the job);
3. clones agent-core at that tag and runs *that clone's* `tooling/apply.sh --target "$PWD" --tag <tag>` (plus `--layers <set>` when one was given),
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

**In-network URL override.** The optional group-level `AGENT_CORE_CI_SERVER_URL` (README chapter 3) makes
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

**Image.** `alpine:3.20` with `bash git coreutils nodejs curl` installed via `apk` at runtime — same
decision and the same dropped `diffutils` as the `instructions-drift` job above (see "Why
`instructions-drift` installs a package at runtime" above; this job never calls the standalone `diff`
binary either, only `git diff`, which needs no `diffutils`) — `node` because `apply.sh`/`bootstrap.sh`
need it to wire the `tooling` layer's hooks, which they do on every run.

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

**The turnkey sync command (`/sync-instructions-turnkey`).** Composes `/sync-instructions` by pointer —
reads `.claude/commands/sync-instructions.md` and runs its bash block exactly as written, never a
copied duplicate, a step defined once and referenced, never copied — then
merges the resulting bump-MR and returns the working copy to the default branch. Three deltas from the
plain sync command, all by design:

* **The review pause is gone.** `/sync-instructions` stops at the bump-MR precisely so its `.claude/`
  diff can be looked at before it lands; this command merges it unreviewed. Legitimate only because the
  diff is a mechanical, tag-pinned vendor of a tag the operator already chose — a project where a sync
  can change agent behaviour in a way worth a human look should use the plain command instead.
* **All three of the sync script's exit paths are handled**, because two of them say nothing about an
  MR: a freshly opened MR, an already-open MR from an idempotent re-press, and "already up to date" —
  which exits *before* any MR lookup, yet an MR from an earlier press may still be open, so this command
  looks one up regardless.
* **The merge itself needs the MR's own `sha`** — this GitLab CE rejects a merge call without an
  explicit, full 40-character `sha=` (`docs/gitlab-field-lessons.md`; the `mr_merge` MCP tool reads it
  off the MR itself) — and tolerates a brief delay before
  `head_pipeline` appears, since GitLab creates the MR pipeline asynchronously; a consumer with no
  runner at all falls back to a plain merge instead of waiting on a pipeline that will never exist.

**Tracker provisioning.** `tooling/provision-tracker.sh` creates the label taxonomy the vendored
instructions assume (README Step 8), with colors and descriptions baked in:

```sh
GITLAB_TOKEN=<pat> tooling/provision-tracker.sh --project <id-or-encoded-path> --host <base-url> [--dry-run]
```

It only ever creates absent labels (never edits or deletes), so re-running it is a no-op, and `--dry-run`
prints the exact delta without a single write call. `module::*` labels are **not** provisioned — agents
record them during real work, as modules actually appear — and neither are the group-level `repo::*`
labels shared across the group.

**Identity provisioning.** `tooling/provision-identities.sh` reads the per-role table from
`project_params.md` §7 and creates whatever is missing — a GitLab user, its project membership, a
personal access token written to `.claude/secrets/gitlab/<role>.pat` (README Step 7):

```sh
GITLAB_ADMIN_TOKEN=<admin-pat> tooling/provision-identities.sh --project <id-or-encoded-path> --host <base-url> [--dry-run]
```

Creating another GitLab user and minting a token for them are both admin-only operations, on any
edition — without a genuine instance-administrator token this prints the identical per-identity recipe
by hand instead of failing partway through. It is idempotent per USER, never per token (a personal access
token is shown once and can never be read back): a user whose `.pat` file is missing gets a fresh token
minted, a user whose `.pat` file already exists is left untouched. Before writing the first token it
refuses outright unless `/.claude/secrets/` is already git-ignored.

**Milestone reconciliation.** `tooling/milestone-reconcile.sh` is the mechanical confirmation of the
release checklist's milestone-reconciliation step (`workflow.md` §12): it diffs a version
milestone's Task-type items against git truth and exits non-zero while any of three blocking
lists is non-empty (see below). A fourth, NEVER-blocking list — **no-diff decisions** — reports the
"milestoned but not merged" items that shipped a decision instead of a diff (a real Task that
investigated, concluded, and correctly wrote no code, e.g. a disproved hypothesis), classified against
each Task's own finalized execution report by `tooling/milestone-reconcile-outcome.cjs`'s four rules
(the release plan's milestone-reconciled step, the report's `outcome` field (`docs/task-report.md`) — since `kekrop-lab/agent-core/
instructions`'s own Task #347):

```sh
GITLAB_TOKEN=<pat> tooling/milestone-reconcile.sh \
    --host <base-url> --project <graphql-full-path> \
    --milestone <vX.Y.Z> --previous-tag <vX.Y.Z> \
    [--release-ref <git-ref>] [--repo <path>] [--task-branch-regex <ERE>] \
    [--exclude-branch-regex <ERE>] [--target-branch <branch>] \
    [--release-branch <branch>]
```

It queries the milestone's Task-type items over GraphQL — deliberately not the REST milestone-issues
endpoint, whose response nests a full `milestone` object inside every issue and would make a
grep/sed extraction ambiguous without a real JSON parser — validating that every paginated page actually
carries the `hasNextPage` field it queried for, rather than treating an unexpectedly shaped 200 response
as "no more pages". Git truth, by contrast, is read from the GitLab REST merge-request list endpoint, not
from merge-commit subject lines: it enumerates the project's merged MRs targeting the default branch
(`--target-branch`, or the project's actual default branch when omitted) **and** the release branch this
release was cut on (`--release-branch`, defaulting to `chore/release-<--milestone>`, `workflow.md` §4's
pattern) — the second enumeration exists because the release plan's expensive-tier step's "fix now" bucket prescribes
fixing a release-checkpoint finding on a branch merged back into the release branch, never the default
branch: without it, such a Task's landing commit is invisible to this script and it misreports the Task as
"milestoned but not merged" on every release that fixed anything (pass `--release-branch ""` on a project
that never cuts release branches, to skip this second, always-empty enumeration). Both enumerations
validate that each paginated
page's body actually starts with `[` (a JSON array) and follow GitLab's own `X-Next-Page` response
header to decide when pagination ends — never inferring "end of results" from an empty parse, since a
malformed-but-HTTP-200 page parses just as empty as a genuinely last page and must not be read as one — and
decide range membership by commit ancestry of each MR's landing commit — its `merge_commit_sha`, or
`squash_commit_sha` where the project squashed — against `<previous-tag>` and `<release-ref>`
(`--release-ref` defaults to `--milestone`'s value, since a milestone's title always matches its release
tag). This holds under any merge strategy a project uses (merge commit, squash, or fast-forward), unlike
scanning `git log --merges`, which finds nothing on a project that squashes or fast-forwards.

Every in-range MR from either enumeration is then sorted into exactly one of three buckets by its source
branch alone — there is
no fallback to a `#<iid>` reference in the MR's description text, since a description routinely names
other Tasks in prose, or an unrelated section-number cross-reference that happens to match the same
shape, and a fallback that reads the first such number risks a silent, wrong attribution (confirmed on
this project's own history): **attributed** (the branch matches `--task-branch-regex`, defaulting to
`workflow.md` §4's own `task/<iid>-...` pattern — the iid it extracts is the MR's Task attribution),
**excluded** (not attributed, but the branch matches `--exclude-branch-regex`, defaulting to `workflow.md`
§4's release-branch pattern, `^chore/release-v<X.Y.Z>$` — these legitimately carry no Task and no
milestone, and are counted and listed but never block), or **unattributable** (neither regex matched, or
the landing commit itself could not be pinned down with confidence) — reported in the third list, never
silently dropped, so an API/parse gap or an unrecognized branch pattern can never read as a clean, empty
diff. Both regexes, and the release-branch name itself, are parameters, same portability stance as every
other value here: a project whose
`project_params.md` records different branch-naming patterns (e.g. this project's own extra
`chore/agent-core-v<X.Y.Z>` self-re-vendor branch — `project_params.md` §3) overrides them via
`--task-branch-regex` / `--exclude-branch-regex` / `--release-branch`. Scope is Task-type items only — an Issue inherits its
milestone from its last Task rather than from a branch merge of its own (§12), so it has no git-truth
counterpart to diff against. No project fact is hardcoded: host, project, milestone and previous tag are
all parameters, same portability stance as every other file under `tooling/`.

